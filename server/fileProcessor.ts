import { GoogleGenAI } from '@google/genai';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { PDFDocument } from 'pdf-lib';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };
import type { MaterialSourceType } from '../src/shared/types.ts';
import { GeminiRequestError } from './gemini.ts';

export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB
export const GEMINI_PDF_LIMIT_BYTES = 50 * 1024 * 1024; // Gemini Files API PDF hard limit
export const PDF_SPLIT_TRIGGER_BYTES = 48 * 1024 * 1024; // Split conservatively before 50 MB
export const PDF_CHUNK_TARGET_BYTES = 44 * 1024 * 1024; // Keep every part safely under 50 MB

const GEMINI_EXPIRY_SAFETY_MS = 5 * 60 * 1000; // Re-upload if <5 min remaining
const FILES_POLL_INTERVAL_MS = 1500;
const FILES_POLL_MAX_MS = 90000;

export const ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.txt',
  '.md',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
]);

export const SUPPORTED_MIME_SET = new Set([
  'application/pdf',
  'text/plain',
  'text/markdown',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

export interface GeminiFileCache {
  geminiFileName?: string | null;
  geminiFileUri?: string | null;
  geminiExpiresAt?: string | null;
}

export interface UploadedGeminiFileMeta {
  name: string;
  uri: string;
  expiresAt: string;
  reused: boolean;
}

export interface SplitPdfPart {
  partNumber: number;
  startPage: number; // 1-indexed
  endPage: number; // 1-indexed
  localPath: string;
  sizeBytes: number;
  isTempFile: boolean;
}

export interface SplitPdfResult {
  parts: SplitPdfPart[];
  totalPages: number;
  wasSplit: boolean;
  cleanup: () => Promise<void>;
}

export function getSupportedTypeInfo(
  mimeType: string,
  originalName: string
): { sourceType: MaterialSourceType; normalizedMime: string } | { error: string } {
  const ext = path.extname(originalName || '').toLowerCase();
  const mime = (mimeType || '').toLowerCase().trim();

  if (!ALLOWED_EXTENSIONS.has(ext) && !SUPPORTED_MIME_SET.has(mime)) {
    return {
      error:
        'Unsupported file type. Gemini supports PDF (.pdf), plain text (.txt, .md), and images (.png, .jpg, .jpeg, .webp, .gif) up to 100 MB.',
    };
  }

  if (ext === '.pdf' || mime === 'application/pdf') {
    return { sourceType: 'pdf', normalizedMime: 'application/pdf' };
  }
  if (ext === '.txt' || ext === '.md' || mime === 'text/plain' || mime === 'text/markdown') {
    return { sourceType: 'txt', normalizedMime: ext === '.md' || mime === 'text/markdown' ? 'text/markdown' : 'text/plain' };
  }
  if (ext === '.png' || mime === 'image/png') {
    return { sourceType: 'image', normalizedMime: 'image/png' };
  }
  if (ext === '.jpg' || ext === '.jpeg' || mime === 'image/jpeg') {
    return { sourceType: 'image', normalizedMime: 'image/jpeg' };
  }
  if (ext === '.webp' || mime === 'image/webp') {
    return { sourceType: 'image', normalizedMime: 'image/webp' };
  }
  if (ext === '.gif' || mime === 'image/gif') {
    return { sourceType: 'image', normalizedMime: 'image/gif' };
  }

  return {
    error:
      'Unsupported file type. Gemini supports PDF (.pdf), plain text (.txt, .md), and images (.png, .jpg, .jpeg, .webp, .gif) up to 100 MB.',
  };
}

export function validateStoragePathForUser(storagePath: string, expectedFirebaseUid: string): string {
  const trimmed = String(storagePath || '').trim();
  if (!trimmed || !expectedFirebaseUid) {
    throw new GeminiRequestError('Missing uploaded file reference.', 400);
  }
  if (trimmed.includes('..') || trimmed.startsWith('/') || trimmed.includes('\\')) {
    throw new GeminiRequestError('Invalid storage file path.', 400);
  }
  const requiredPrefix = `users/${expectedFirebaseUid}/`;
  if (!trimmed.startsWith(requiredPrefix)) {
    throw new GeminiRequestError('You do not have permission to access this file.', 403);
  }
  return trimmed;
}

export async function downloadStorageFileToTemp(params: {
  storagePath: string;
  idToken: string;
  expectedFirebaseUid: string;
  mimeType: string;
  filename: string;
}): Promise<{
  localPath: string;
  fileSize: number;
  sourceType: MaterialSourceType;
  normalizedMime: string;
  cleanup: () => Promise<void>;
}> {
  const safePath = validateStoragePathForUser(params.storagePath, params.expectedFirebaseUid);
  const typeInfo = getSupportedTypeInfo(params.mimeType, params.filename);
  if ('error' in typeInfo) {
    throw new GeminiRequestError(typeInfo.error, 400);
  }

  const bucket = firebaseConfig.storageBucket;
  if (!bucket) {
    throw new GeminiRequestError('Firebase Storage bucket is not configured.', 500);
  }

  const encoded = encodeURIComponent(safePath);
  const url = `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encoded}?alt=media`;

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${params.idToken}`,
    },
  });

  if (!response.ok || !response.body) {
    if (response.status === 404) {
      throw new GeminiRequestError('Uploaded file was not found in Firebase Storage. Please upload it again.', 404);
    }
    if (response.status === 401 || response.status === 403) {
      throw new GeminiRequestError(
        'Access denied when reading your uploaded file from Firebase Storage. Please ensure storage.rules are deployed and you are signed in.',
        403
      );
    }
    throw new GeminiRequestError(`Could not download uploaded file from storage (HTTP ${response.status}).`, 502);
  }

  const ext = path.extname(params.filename || '').toLowerCase() || '.bin';
  const tempPath = path.join(os.tmpdir(), `learnova-${crypto.randomUUID()}${ext}`);
  const cleanup = async () => {
    await fs.promises.unlink(tempPath).catch(() => {});
  };

  try {
    const contentLengthHeader = Number(response.headers.get('content-length') || 0);
    if (contentLengthHeader > MAX_UPLOAD_BYTES) {
      throw new GeminiRequestError('File is too large. The maximum allowed size is 100 MB.', 413);
    }

    const writeStream = fs.createWriteStream(tempPath);
    const nodeStream = Readable.fromWeb(response.body as unknown as import('node:stream/web').ReadableStream);
    let bytesWritten = 0;
    nodeStream.on('data', (chunk: Buffer) => {
      bytesWritten += chunk.length;
      if (bytesWritten > MAX_UPLOAD_BYTES) {
        nodeStream.destroy(new GeminiRequestError('File exceeds the 100 MB limit.', 413));
      }
    });
    await pipeline(nodeStream, writeStream);

    const stat = await fs.promises.stat(tempPath);
    if (stat.size === 0) {
      throw new GeminiRequestError('The uploaded file is empty.', 400);
    }
    if (stat.size > MAX_UPLOAD_BYTES) {
      throw new GeminiRequestError('File is too large. The maximum allowed size is 100 MB.', 413);
    }

    // Validate header magic bytes for PDFs & images without loading 100 MB into RAM
    const fd = await fs.promises.open(tempPath, 'r');
    const head = Buffer.alloc(16);
    try {
      await fd.read(head, 0, 16, 0);
    } finally {
      await fd.close();
    }

    if (typeInfo.sourceType === 'pdf') {
      const isPdfMagic = head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46;
      if (!isPdfMagic) {
        throw new GeminiRequestError('This file is not a valid PDF document or is damaged.', 400);
      }
    } else if (typeInfo.sourceType === 'image') {
      const isPng = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
      const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
      const isGif = head[0] === 0x47 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x38;
      const isWebp =
        head.toString('ascii', 0, 4) === 'RIFF' && head.toString('ascii', 8, 12) === 'WEBP';
      if (!isPng && !isJpeg && !isGif && !isWebp) {
        throw new GeminiRequestError('This image file is corrupted or unsupported. Please upload a PNG, JPG, WEBP, or GIF.', 400);
      }
    }

    return {
      localPath: tempPath,
      fileSize: stat.size,
      sourceType: typeInfo.sourceType,
      normalizedMime: typeInfo.normalizedMime,
      cleanup,
    };
  } catch (err) {
    await cleanup();
    throw err;
  }
}

async function buildPdfChunkBytes(
  srcDoc: PDFDocument,
  startIdx: number,
  endIdxExclusive: number
): Promise<Uint8Array> {
  const chunkDoc = await PDFDocument.create();
  const indices: number[] = [];
  for (let i = startIdx; i < endIdxExclusive; i++) indices.push(i);
  const copied = await chunkDoc.copyPages(srcDoc, indices);
  for (const p of copied) chunkDoc.addPage(p);
  return chunkDoc.save({ useObjectStreams: true });
}

/**
 * Splits a PDF file into parts that each stay strictly below Gemini's 50 MB PDF limit.
 * Files at or under PDF_SPLIT_TRIGGER_BYTES (48 MB) are returned intact as a single part.
 */
export async function splitPdfIntoParts(
  inputPath: string,
  options?: { triggerBytes?: number; targetChunkBytes?: number }
): Promise<SplitPdfResult> {
  const triggerBytes = options?.triggerBytes ?? PDF_SPLIT_TRIGGER_BYTES;
  const targetChunkBytes = options?.targetChunkBytes ?? PDF_CHUNK_TARGET_BYTES;
  const stat = await fs.promises.stat(inputPath);

  if (stat.size <= triggerBytes) {
    let totalPages = 1;
    try {
      const bytes = await fs.promises.readFile(inputPath);
      const doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
      totalPages = Math.max(1, doc.getPageCount());
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (msg.includes('encrypt') || msg.includes('password')) {
        throw new GeminiRequestError(
          'This PDF is password-protected. Please remove the password and upload it again.',
          400
        );
      }
      throw new GeminiRequestError(
        'This PDF could not be read or appears damaged. Please re-export it and try again.',
        400
      );
    }

    return {
      parts: [
        {
          partNumber: 1,
          startPage: 1,
          endPage: totalPages,
          localPath: inputPath,
          sizeBytes: stat.size,
          isTempFile: false,
        },
      ],
      totalPages,
      wasSplit: false,
      cleanup: async () => {},
    };
  }

  let srcDoc: PDFDocument;
  try {
    const rawBytes = await fs.promises.readFile(inputPath);
    srcDoc = await PDFDocument.load(rawBytes, { ignoreEncryption: false });
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : '';
    if (msg.includes('encrypt') || msg.includes('password')) {
      throw new GeminiRequestError(
        'This PDF is password-protected. Please remove the password and upload it again.',
        400
      );
    }
    throw new GeminiRequestError(
      'This large PDF could not be parsed for splitting. Please re-export it and try again.',
      400
    );
  }

  const totalPages = srcDoc.getPageCount();
  if (totalPages === 0) {
    throw new GeminiRequestError('This PDF has no pages.', 400);
  }

  const createdTempFiles: string[] = [];
  const cleanup = async () => {
    await Promise.all(createdTempFiles.map((f) => fs.promises.unlink(f).catch(() => {})));
  };

  try {
    const parts: SplitPdfPart[] = [];
    const avgBytesPerPage = Math.max(1, stat.size / totalPages);
    const initialSpan = Math.max(1, Math.floor((targetChunkBytes * 0.85) / avgBytesPerPage));

    let cursor = 0;
    while (cursor < totalPages) {
      let span = Math.min(totalPages - cursor, Math.max(1, initialSpan));
      let chunkBytes = await buildPdfChunkBytes(srcDoc, cursor, cursor + span);

      // Shrink span if this batch of pages is heavier than targetChunkBytes
      while (chunkBytes.byteLength > targetChunkBytes && span > 1) {
        const ratio = targetChunkBytes / chunkBytes.byteLength;
        span = Math.max(1, Math.floor(span * Math.min(0.85, ratio * 0.92)));
        chunkBytes = await buildPdfChunkBytes(srcDoc, cursor, cursor + span);
      }

      // If still bigger than Gemini's strict 50 MB limit on a single page, report clearly
      if (chunkBytes.byteLength >= GEMINI_PDF_LIMIT_BYTES) {
        throw new GeminiRequestError(
          `Page ${cursor + 1} alone exceeds Gemini's 50 MB PDF limit (${(chunkBytes.byteLength / (1024 * 1024)).toFixed(1)} MB). Please compress that page and re-upload.`,
          400
        );
      }

      // Gently expand if well below target to minimize number of Gemini parts
      while (cursor + span < totalPages && chunkBytes.byteLength < targetChunkBytes * 0.65) {
        const headroom = targetChunkBytes - chunkBytes.byteLength;
        const estExtra = Math.max(1, Math.floor((headroom * 0.7) / Math.max(1, chunkBytes.byteLength / span)));
        const nextSpan = Math.min(totalPages - cursor, span + estExtra);
        if (nextSpan <= span) break;
        const trialBytes = await buildPdfChunkBytes(srcDoc, cursor, cursor + nextSpan);
        if (trialBytes.byteLength <= targetChunkBytes && trialBytes.byteLength < GEMINI_PDF_LIMIT_BYTES) {
          span = nextSpan;
          chunkBytes = trialBytes;
        } else {
          break;
        }
      }

      const partPath = path.join(
        os.tmpdir(),
        `learnova-part-${crypto.randomUUID()}-${parts.length + 1}.pdf`
      );
      await fs.promises.writeFile(partPath, chunkBytes);
      createdTempFiles.push(partPath);

      parts.push({
        partNumber: parts.length + 1,
        startPage: cursor + 1,
        endPage: cursor + span,
        localPath: partPath,
        sizeBytes: chunkBytes.byteLength,
        isTempFile: true,
      });

      cursor += span;
    }

    return {
      parts,
      totalPages,
      wasSplit: parts.length > 1,
      cleanup,
    };
  } catch (err) {
    await cleanup();
    throw err;
  }
}

export function isGeminiFileExpiredError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  const status = (err as { status?: number })?.status;
  return (
    status === 404 ||
    (status === 403 && msg.includes('file')) ||
    msg.includes('file not found') ||
    msg.includes('expired') ||
    msg.includes('no longer exists') ||
    msg.includes('cannot access file') ||
    msg.includes('permission denied on file')
  );
}

export function isCachedGeminiFileFresh(cached?: GeminiFileCache | null): boolean {
  if (!cached?.geminiFileName || !cached?.geminiFileUri || !cached?.geminiExpiresAt) {
    return false;
  }
  const expiresMs = new Date(cached.geminiExpiresAt).getTime();
  if (!Number.isFinite(expiresMs)) return false;
  return expiresMs - Date.now() > GEMINI_EXPIRY_SAFETY_MS;
}

export async function uploadLocalFileToGeminiFilesApi(params: {
  ai: GoogleGenAI;
  localPath: string;
  mimeType: string;
  displayName: string;
}): Promise<UploadedGeminiFileMeta> {
  const uploaded = await params.ai.files.upload({
    file: params.localPath,
    config: {
      mimeType: params.mimeType,
      displayName: params.displayName.slice(0, 120),
    },
  });

  if (!uploaded.name) {
    throw new GeminiRequestError('Gemini Files API did not return a file reference.', 502);
  }

  let current = uploaded;
  const started = Date.now();
  while (current.state === 'PROCESSING') {
    if (Date.now() - started > FILES_POLL_MAX_MS) {
      throw new GeminiRequestError(
        'Gemini took too long to process this large file. Please try again in a moment.',
        504
      );
    }
    await new Promise((resolve) => setTimeout(resolve, FILES_POLL_INTERVAL_MS));
    current = await params.ai.files.get({ name: uploaded.name });
  }

  if (current.state === 'FAILED') {
    throw new GeminiRequestError(
      'Gemini could not process this file. Please ensure it is a valid, unencrypted file and try again.',
      400
    );
  }
  if (!current.uri) {
    throw new GeminiRequestError('Gemini Files API returned a file without a usable URI.', 502);
  }

  const expiresAt =
    current.expirationTime || new Date(Date.now() + 47 * 60 * 60 * 1000).toISOString();

  return {
    name: current.name || uploaded.name,
    uri: current.uri,
    expiresAt,
    reused: false,
  };
}

export async function ensureGeminiFileUri(params: {
  ai: GoogleGenAI;
  localPath: string;
  mimeType: string;
  displayName: string;
  cached?: GeminiFileCache | null;
  forceReupload?: boolean;
}): Promise<UploadedGeminiFileMeta> {
  if (!params.forceReupload && isCachedGeminiFileFresh(params.cached)) {
    try {
      const existing = await params.ai.files.get({ name: params.cached!.geminiFileName! });
      if (existing.state === 'ACTIVE' && existing.uri) {
        return {
          name: existing.name || params.cached!.geminiFileName!,
          uri: existing.uri,
          expiresAt: existing.expirationTime || params.cached!.geminiExpiresAt!,
          reused: true,
        };
      }
    } catch {
      // Cached Gemini file expired or missing — re-upload below
    }
  }

  return uploadLocalFileToGeminiFilesApi({
    ai: params.ai,
    localPath: params.localPath,
    mimeType: params.mimeType,
    displayName: params.displayName,
  });
}

/**
 * Deletes a temporary Gemini file copy best-effort (used for split PDF parts).
 */
export async function deleteGeminiFileQuietly(ai: GoogleGenAI, fileName?: string | null): Promise<void> {
  if (!fileName) return;
  try {
    await ai.files.delete({ name: fileName });
  } catch {
    // Ignore cleanup errors
  }
}

export async function readTextFileUtf8(localPath: string): Promise<string> {
  const buf = await fs.promises.readFile(localPath);
  const sampleLen = Math.min(buf.length, 4096);
  for (let i = 0; i < sampleLen; i++) {
    if (buf[i] === 0) {
      throw new GeminiRequestError(
        'This text file appears to contain binary data. Please upload a plain text (.txt or .md) file.',
        400
      );
    }
  }
  return buf.toString('utf8').trim();
}
