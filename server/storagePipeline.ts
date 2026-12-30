import path from 'node:path';
import type { MaterialSourceType } from '../src/shared/types.ts';
import {
  deleteGeminiFileQuietly,
  downloadStorageFileToTemp,
  ensureGeminiFileUri,
  isGeminiFileExpiredError,
  readTextFileUtf8,
  splitPdfIntoParts,
  type GeminiFileCache,
} from './fileProcessor.ts';
import {
  extractBinaryMaterialFromUri,
  GeminiRequestError,
  getAiClient,
} from './gemini.ts';

export interface StoragePayloadInput {
  storagePath: string;
  filename: string;
  mimeType: string;
  fileSize?: number;
}

export interface ExtractedStoredFileResult {
  sourceType: MaterialSourceType;
  normalizedMime: string;
  originalFilename: string;
  fileSize: number;
  storagePath: string;
  title: string;
  summary: string;
  topics: string[];
  content: string;
  partsProcessed: number;
  geminiFileName: string | null;
  geminiFileUri: string | null;
  geminiExpiresAt: string | null;
}

export function extractBearerToken(authHeader?: string): string | null {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export function parseStoragePayload(body: unknown): StoragePayloadInput | null {
  if (!body || typeof body !== 'object') return null;
  const obj = body as Record<string, unknown>;
  const storagePath = typeof obj.storagePath === 'string' ? obj.storagePath.trim() : '';
  const filename = typeof obj.filename === 'string' ? path.basename(obj.filename.trim()).slice(0, 180) : '';
  const mimeType = typeof obj.mimeType === 'string' ? obj.mimeType.trim() : '';
  const fileSize = Number.isFinite(Number(obj.fileSize)) ? Number(obj.fileSize) : undefined;
  if (!storagePath || !filename) return null;
  return { storagePath, filename, mimeType, fileSize };
}

/**
 * Downloads a user's file from Firebase Storage (owner-only), extracts content using
 * Gemini Files API (re-uploading automatically if expired), and splits PDFs > 48 MB
 * into parts strictly under Gemini's 50 MB PDF limit before combining the results.
 */
export async function extractFromStoredFile(params: {
  storage: StoragePayloadInput;
  idToken: string;
  expectedFirebaseUid: string;
  titleHint?: string;
  cachedGemini?: GeminiFileCache | null;
}): Promise<ExtractedStoredFileResult> {
  const downloaded = await downloadStorageFileToTemp({
    storagePath: params.storage.storagePath,
    idToken: params.idToken,
    expectedFirebaseUid: params.expectedFirebaseUid,
    mimeType: params.storage.mimeType,
    filename: params.storage.filename,
  });

  try {
    if (downloaded.sourceType === 'txt') {
      const content = await readTextFileUtf8(downloaded.localPath);
      if (content.length < 20) {
        throw new GeminiRequestError(
          'This text file is too short. Please include at least 20 characters.',
          400
        );
      }
      return {
        sourceType: 'txt',
        normalizedMime: downloaded.normalizedMime,
        originalFilename: params.storage.filename,
        fileSize: downloaded.fileSize,
        storagePath: params.storage.storagePath,
        title: params.titleHint?.trim() || params.storage.filename.replace(/\.(txt|md)$/i, ''),
        summary: '',
        topics: [],
        content,
        partsProcessed: 1,
        geminiFileName: null,
        geminiFileUri: null,
        geminiExpiresAt: null,
      };
    }

    const ai = getAiClient();

    if (downloaded.sourceType === 'image') {
      const runWithGemini = async (forceReupload: boolean) => {
        const uploaded = await ensureGeminiFileUri({
          ai,
          localPath: downloaded.localPath,
          mimeType: downloaded.normalizedMime,
          displayName: params.storage.filename,
          cached: params.cachedGemini,
          forceReupload,
        });
        const extracted = await extractBinaryMaterialFromUri({
          fileUri: uploaded.uri,
          mimeType: downloaded.normalizedMime,
          filename: params.storage.filename,
          titleHint: params.titleHint,
          isPdf: false,
        });
        return { uploaded, extracted };
      };

      let result;
      try {
        result = await runWithGemini(false);
      } catch (err) {
        if (params.cachedGemini?.geminiFileUri && isGeminiFileExpiredError(err)) {
          result = await runWithGemini(true);
        } else {
          throw err;
        }
      }

      const content = result.extracted.extractedText.trim();
      if (content.length < 20) {
        throw new GeminiRequestError(
          'Could not read enough text from this image. Please try a clearer image or upload a .txt file.',
          400
        );
      }

      return {
        sourceType: 'image',
        normalizedMime: downloaded.normalizedMime,
        originalFilename: params.storage.filename,
        fileSize: downloaded.fileSize,
        storagePath: params.storage.storagePath,
        title: result.extracted.title,
        summary: result.extracted.summary,
        topics: result.extracted.topics,
        content,
        partsProcessed: 1,
        geminiFileName: result.uploaded.name,
        geminiFileUri: result.uploaded.uri,
        geminiExpiresAt: result.uploaded.expiresAt,
      };
    }

    // PDF: automatically split if larger than 48 MB (Gemini PDF limit is 50 MB)
    const split = await splitPdfIntoParts(downloaded.localPath);
    try {
      if (!split.wasSplit && split.parts.length === 1) {
        const part = split.parts[0];
        const runSingle = async (forceReupload: boolean) => {
          const uploaded = await ensureGeminiFileUri({
            ai,
            localPath: part.localPath,
            mimeType: 'application/pdf',
            displayName: params.storage.filename,
            cached: params.cachedGemini,
            forceReupload,
          });
          const extracted = await extractBinaryMaterialFromUri({
            fileUri: uploaded.uri,
            mimeType: 'application/pdf',
            filename: params.storage.filename,
            titleHint: params.titleHint,
            isPdf: true,
          });
          return { uploaded, extracted };
        };

        let single;
        try {
          single = await runSingle(false);
        } catch (err) {
          if (params.cachedGemini?.geminiFileUri && isGeminiFileExpiredError(err)) {
            single = await runSingle(true);
          } else {
            throw err;
          }
        }

        const content = single.extracted.extractedText.trim();
        if (content.length < 20) {
          throw new GeminiRequestError(
            'Could not read enough text from this PDF. Please try a clearer scan or a .txt file.',
            400
          );
        }

        return {
          sourceType: 'pdf',
          normalizedMime: 'application/pdf',
          originalFilename: params.storage.filename,
          fileSize: downloaded.fileSize,
          storagePath: params.storage.storagePath,
          title: single.extracted.title,
          summary: single.extracted.summary,
          topics: single.extracted.topics,
          content,
          partsProcessed: 1,
          geminiFileName: single.uploaded.name,
          geminiFileUri: single.uploaded.uri,
          geminiExpiresAt: single.uploaded.expiresAt,
        };
      }

      // Multi-part PDF (> 50 MB split automatically into <= 44 MB parts)
      const partTexts: string[] = [];
      const seenTopics = new Set<string>();
      const combinedTopics: string[] = [];
      let combinedSummary = '';
      let combinedTitle = params.titleHint?.trim() || params.storage.filename.replace(/\.pdf$/i, '');

      for (const part of split.parts) {
        const uploaded = await ensureGeminiFileUri({
          ai,
          localPath: part.localPath,
          mimeType: 'application/pdf',
          displayName: `${params.storage.filename} (part ${part.partNumber}/${split.parts.length})`,
          forceReupload: true,
        });
        try {
          const partLabel = `Part ${part.partNumber} of ${split.parts.length}, pages ${part.startPage}-${part.endPage}`;
          const extracted = await extractBinaryMaterialFromUri({
            fileUri: uploaded.uri,
            mimeType: 'application/pdf',
            filename: params.storage.filename,
            titleHint: params.titleHint,
            isPdf: true,
            partLabel,
          });
          if (part.partNumber === 1) {
            if (!params.titleHint?.trim() && extracted.title) combinedTitle = extracted.title;
            combinedSummary = extracted.summary || '';
          }
          for (const t of extracted.topics) {
            const k = t.toLowerCase();
            if (!seenTopics.has(k) && combinedTopics.length < 12) {
              seenTopics.add(k);
              combinedTopics.push(t);
            }
          }
          if (extracted.extractedText.trim()) {
            partTexts.push(`--- ${partLabel} ---\n${extracted.extractedText.trim()}`);
          }
        } finally {
          await deleteGeminiFileQuietly(ai, uploaded.name);
        }
      }

      const combinedContent = partTexts.join('\n\n').trim();
      if (combinedContent.length < 20) {
        throw new GeminiRequestError(
          'Could not read enough text from the split PDF parts. Please check that the PDF contains readable text or clear scans.',
          400
        );
      }

      return {
        sourceType: 'pdf',
        normalizedMime: 'application/pdf',
        originalFilename: params.storage.filename,
        fileSize: downloaded.fileSize,
        storagePath: params.storage.storagePath,
        title: combinedTitle,
        summary: combinedSummary,
        topics: combinedTopics,
        content: combinedContent,
        partsProcessed: split.parts.length,
        // Split PDFs don't hold a single Gemini URI since parts are cleaned up after combining
        geminiFileName: null,
        geminiFileUri: null,
        geminiExpiresAt: null,
      };
    } finally {
      await split.cleanup();
    }
  } finally {
    await downloaded.cleanup();
  }
}

/**
 * Helper to ensure a cached Gemini file URI for an already-stored file is still fresh,
 * re-uploading from Firebase Storage automatically if expired.
 */
export async function refreshGeminiFileCopyIfExpired(params: {
  storagePath: string;
  idToken: string;
  expectedFirebaseUid: string;
  mimeType: string;
  filename: string;
  cached?: GeminiFileCache | null;
}): Promise<{ geminiFileName: string; geminiFileUri: string; geminiExpiresAt: string; reuploaded: boolean } | null> {
  if (!params.storagePath) return null;
  const downloaded = await downloadStorageFileToTemp({
    storagePath: params.storagePath,
    idToken: params.idToken,
    expectedFirebaseUid: params.expectedFirebaseUid,
    mimeType: params.mimeType,
    filename: params.filename,
  });
  try {
    if (downloaded.sourceType === 'pdf' && downloaded.fileSize > 48 * 1024 * 1024) {
      return null; // Oversized PDFs are always processed via split parts
    }
    const ai = getAiClient();
    const uploaded = await ensureGeminiFileUri({
      ai,
      localPath: downloaded.localPath,
      mimeType: downloaded.normalizedMime,
      displayName: params.filename,
      cached: params.cached,
    });
    return {
      geminiFileName: uploaded.name,
      geminiFileUri: uploaded.uri,
      geminiExpiresAt: uploaded.expiresAt,
      reuploaded: !uploaded.reused,
    };
  } finally {
    await downloaded.cleanup();
  }
}
