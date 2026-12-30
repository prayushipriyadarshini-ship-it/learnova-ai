import { deleteObject, ref, uploadBytesResumable } from 'firebase/storage';
import { auth, storage } from './firebase';
import type { MaterialSourceType, StorageUploadMeta } from '../shared/types';

export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB
export const MAX_UPLOAD_LABEL = '100 MB';

export const ACCEPTED_FILE_EXTENSIONS = '.pdf,.txt,.md,.png,.jpg,.jpeg,.webp,.gif';

const EXT_TO_INFO: Record<string, { mimeType: string; sourceType: MaterialSourceType }> = {
  '.pdf': { mimeType: 'application/pdf', sourceType: 'pdf' },
  '.txt': { mimeType: 'text/plain', sourceType: 'txt' },
  '.md': { mimeType: 'text/markdown', sourceType: 'txt' },
  '.png': { mimeType: 'image/png', sourceType: 'image' },
  '.jpg': { mimeType: 'image/jpeg', sourceType: 'image' },
  '.jpeg': { mimeType: 'image/jpeg', sourceType: 'image' },
  '.webp': { mimeType: 'image/webp', sourceType: 'image' },
  '.gif': { mimeType: 'image/gif', sourceType: 'image' },
};

const MIME_TO_SOURCE: Record<string, MaterialSourceType> = {
  'application/pdf': 'pdf',
  'text/plain': 'txt',
  'text/markdown': 'txt',
  'image/png': 'image',
  'image/jpeg': 'image',
  'image/webp': 'image',
  'image/gif': 'image',
};

export const UNSUPPORTED_FILE_MESSAGE =
  'Unsupported file type. Gemini supports PDF (.pdf), plain text (.txt, .md), and images (.png, .jpg, .jpeg, .webp, .gif) up to 100 MB.';

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function validateUploadFile(
  file: File
): { mimeType: string; sourceType: MaterialSourceType } | { error: string } {
  if (!file) {
    return { error: 'Please choose a file to upload.' };
  }
  if (file.size === 0) {
    return { error: 'This file is empty. Please select a non-empty file.' };
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return {
      error: `File is too large (${formatFileSize(file.size)}). The maximum allowed size is ${MAX_UPLOAD_LABEL}.`,
    };
  }

  const name = file.name || '';
  const dotIdx = name.lastIndexOf('.');
  const ext = dotIdx >= 0 ? name.slice(dotIdx).toLowerCase() : '';
  const rawMime = (file.type || '').toLowerCase().trim();

  if (ext && EXT_TO_INFO[ext]) {
    return EXT_TO_INFO[ext];
  }
  if (rawMime && MIME_TO_SOURCE[rawMime]) {
    return { mimeType: rawMime, sourceType: MIME_TO_SOURCE[rawMime] };
  }

  return { error: UNSUPPORTED_FILE_MESSAGE };
}

function sanitizeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() || 'upload';
  return base.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 120) || 'upload';
}

export interface UploadProgressInfo {
  percent: number;
  bytesTransferred: number;
  totalBytes: number;
  stage: 'uploading' | 'processing';
}

export function uploadFileToFirebaseStorage(params: {
  file: File;
  category: 'syllabus' | 'unit-notes' | 'unit-question-bank' | 'previous-papers' | 'materials';
  onProgress?: (info: UploadProgressInfo) => void;
}): Promise<StorageUploadMeta> {
  const validation = validateUploadFile(params.file);
  if ('error' in validation) {
    return Promise.reject(new Error(validation.error));
  }

  const currentUser = auth.currentUser;
  if (!currentUser) {
    return Promise.reject(new Error('Please sign in with Google before uploading files.'));
  }

  const uid = currentUser.uid;
  const safeName = sanitizeFilename(params.file.name || 'file');
  const uniqueId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const storagePath = `users/${uid}/${params.category}/${uniqueId}-${safeName}`;
  const storageRef = ref(storage, storagePath);

  return new Promise<StorageUploadMeta>((resolve, reject) => {
    const task = uploadBytesResumable(storageRef, params.file, {
      contentType: validation.mimeType,
      customMetadata: {
        originalFilename: params.file.name.slice(0, 180),
        uploadedBy: uid,
      },
    });

    task.on(
      'state_changed',
      (snapshot) => {
        if (params.onProgress) {
          const total = snapshot.totalBytes || params.file.size || 1;
          const pct = Math.min(99, Math.round((snapshot.bytesTransferred / total) * 100));
          params.onProgress({
            percent: pct,
            bytesTransferred: snapshot.bytesTransferred,
            totalBytes: total,
            stage: 'uploading',
          });
        }
      },
      (err) => {
        const code = (err as { code?: string })?.code || '';
        if (code === 'storage/unauthorized') {
          reject(
            new Error(
              'Firebase Storage blocked this upload. Please ensure Firebase Storage is enabled and storage.rules are deployed for this project.'
            )
          );
          return;
        }
        if (code === 'storage/canceled') {
          reject(new Error('Upload was canceled.'));
          return;
        }
        if (code === 'storage/quota-exceeded') {
          reject(new Error('Firebase Storage quota exceeded. Please check your Firebase project storage quota.'));
          return;
        }
        if (code === 'storage/retry-limit-exceeded') {
          reject(new Error('Network connection interrupted during upload. Please try again.'));
          return;
        }
        reject(new Error(err?.message || 'Failed to upload file to Firebase Storage.'));
      },
      () => {
        if (params.onProgress) {
          params.onProgress({
            percent: 100,
            bytesTransferred: params.file.size,
            totalBytes: params.file.size,
            stage: 'processing',
          });
        }
        resolve({
          storagePath,
          filename: params.file.name.slice(0, 180),
          mimeType: validation.mimeType,
          fileSize: params.file.size,
          sourceType: validation.sourceType,
        });
      }
    );
  });
}

export async function deleteFileFromFirebaseStorage(storagePath?: string | null): Promise<void> {
  if (!storagePath || !auth.currentUser) return;
  if (!storagePath.startsWith(`users/${auth.currentUser.uid}/`)) return;
  try {
    await deleteObject(ref(storage, storagePath));
  } catch {
    // Best-effort cleanup; ignore missing objects
  }
}
