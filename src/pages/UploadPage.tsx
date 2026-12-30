import {
  BookOpenCheck,
  FileText,
  Image as ImageIcon,
  Layers,
  Loader2,
  Network,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { useCallback, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { DarkLiquidHero } from '../components/DarkLiquidHero';
import { GlassButton } from '../components/GlassButton';
import { ScrollReveal } from '../components/ScrollReveal';
import {
  EmptyState,
  ErrorNotice,
  formatBytes,
  formatRelativeDate,
} from '../components/StateViews';
import { api } from '../lib/api';
import {
  ACCEPTED_FILE_EXTENSIONS,
  MAX_UPLOAD_LABEL,
  uploadFileToFirebaseStorage,
  validateUploadFile,
} from '../lib/storageUpload';
import type { MaterialSummary } from '../shared/types';

export function UploadPage({
  materials,
  onMaterialsChanged,
  onRunActionForMaterial,
}: {
  materials: MaterialSummary[];
  onMaterialsChanged: () => Promise<void>;
  onRunActionForMaterial: (action: 'quiz' | 'mindmap' | 'flashcards', materialId: string) => void;
}) {
  const [mode, setMode] = useState<'file' | 'notes'>('file');
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusLabel, setStatusLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [activeActionMaterial, setActiveActionMaterial] = useState<MaterialSummary | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const validateAndSetFile = useCallback((file: File) => {
    setError(null);
    setSuccessMsg(null);
    const result = validateUploadFile(file);
    if ('error' in result) {
      setError(result.error);
      return;
    }
    setSelectedFile(file);
  }, []);

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) validateAndSetFile(file);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (mode === 'file') {
      if (!selectedFile) {
        setError('Please select or drop a PDF, TXT, or image file first.');
        return;
      }
      setUploading(true);
      setProgress(8);
      setStatusLabel('Uploading file...');
      try {
        const uploaded = await uploadFileToFirebaseStorage({
          file: selectedFile,
          category: 'materials',
          onProgress: (info) => {
            setProgress(info.percent);
            setStatusLabel(
              info.stage === 'processing'
                ? 'Reading and indexing study notes...'
                : `Uploading (${info.percent}%)...`
            );
          },
        });
        const res = await api.uploadMaterialFromStorage(uploaded, title);
        setProgress(100);
        setStatusLabel('');
        setSuccessMsg(`Saved "${res.material.title}" to your library.`);
        setActiveActionMaterial(res.material);
        setSelectedFile(null);
        setTitle('');
        if (fileInputRef.current) fileInputRef.current.value = '';
        await onMaterialsChanged();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Upload failed. Please try again.');
      } finally {
        setUploading(false);
        setProgress(0);
        setStatusLabel('');
      }
    } else {
      const trimmedNotes = notes.trim();
      if (trimmedNotes.length < 30) {
        setError('Please paste at least 30 characters of study notes.');
        return;
      }
      setUploading(true);
      setProgress(45);
      setStatusLabel('Organizing topics and saving notes...');
      try {
        const res = await api.uploadNotes(title.trim(), trimmedNotes);
        setProgress(100);
        setSuccessMsg(`Saved "${res.material.title}" to your library.`);
        setActiveActionMaterial(res.material);
        setNotes('');
        setTitle('');
        await onMaterialsChanged();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not save notes. Please try again.');
      } finally {
        setUploading(false);
        setProgress(0);
        setStatusLabel('');
      }
    }
  };

  const handleDelete = async (mat: MaterialSummary) => {
    setDeletingId(mat.id);
    setError(null);
    try {
      await api.deleteMaterial(mat.id);
      if (activeActionMaterial?.id === mat.id) {
        setActiveActionMaterial(null);
      }
      await onMaterialsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete material.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-8">
      <DarkLiquidHero
        compact
        eyebrow="PDF · TXT · Image · Notes"
        titleSans="Upload"
        titleScript="notes"
        subtitle={`Drop a PDF, TXT, MD file, or image (max ${MAX_UPLOAD_LABEL}), or paste lecture text directly to unlock all study tools.`}
      />

      <section className="glass-panel rounded-2xl p-7 sm:p-9">
        <div
          role="tablist"
          aria-label="Input method"
          className="mb-6 inline-flex rounded-full border border-[#0e1030]/14 bg-[#f6f7fb] p-1"
        >
          <button
            role="tab"
            type="button"
            aria-selected={mode === 'file'}
            onClick={() => {
              setMode('file');
              setError(null);
            }}
            className={`rounded-full px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              mode === 'file'
                ? 'bg-[#0e1030] text-white'
                : 'text-[#545773] hover:text-[#0e1030]'
            }`}
          >
            Upload file
          </button>
          <button
            role="tab"
            type="button"
            aria-selected={mode === 'notes'}
            onClick={() => {
              setMode('notes');
              setError(null);
            }}
            className={`rounded-full px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              mode === 'notes'
                ? 'bg-[#0e1030] text-white'
                : 'text-[#545773] hover:text-[#0e1030]'
            }`}
          >
            Paste notes
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          <div>
            <label
              htmlFor="material-title"
              className="mb-1.5 block text-xs font-medium text-[#545773]"
            >
              Title (optional)
            </label>
            <input
              id="material-title"
              type="text"
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Operating Systems — Deadlocks & Scheduling"
              disabled={uploading}
              className="glass-input h-11 w-full rounded-xl px-4 text-sm"
            />
          </div>

          {mode === 'file' ? (
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPTED_FILE_EXTENSIONS}
                className="sr-only"
                id="material-file-input"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) validateAndSetFile(file);
                }}
              />
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onClick={() => !uploading && fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && !uploading) {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`flex min-h-[210px] cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-10 text-center transition-colors ${
                  isDragging
                    ? 'border-[#2b3cff] bg-[#2b3cff]/[0.05]'
                    : 'border-[#0e1030]/22 bg-[#f6f7fb] hover:border-[#2b3cff]'
                }`}
              >
                {selectedFile ? (
                  <div className="flex flex-col items-center gap-3">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#2b3cff] text-white">
                      {selectedFile.type.startsWith('image/') ? (
                        <ImageIcon className="h-5 w-5" />
                      ) : (
                        <FileText className="h-5 w-5" />
                      )}
                    </div>
                    <div>
                      <p className="text-base font-semibold text-[#0e1030]">{selectedFile.name}</p>
                      <p className="mt-1 text-xs text-[#545773] tabular-nums">
                        {formatBytes(selectedFile.size)}
                      </p>
                    </div>
                    {!uploading && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedFile(null);
                          if (fileInputRef.current) fileInputRef.current.value = '';
                        }}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#545773] hover:text-[#ff6a2b]"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>Remove file</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-[#0e1030]/14 bg-white text-[#2b3cff]">
                      <UploadCloud className="h-5 w-5" />
                    </div>
                    <p className="font-display text-lg font-semibold text-[#0e1030]">
                      Drop your PDF, TXT, or image here
                    </p>
                    <p className="mt-1.5 text-sm text-[#545773]">
                      or click to browse · Maximum {MAX_UPLOAD_LABEL}
                    </p>
                  </>
                )}
              </div>
            </div>
          ) : (
            <div>
              <label
                htmlFor="material-notes"
                className="mb-1.5 block text-xs font-medium text-[#545773]"
              >
                Lecture notes or textbook excerpt
              </label>
              <textarea
                id="material-notes"
                rows={9}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                disabled={uploading}
                placeholder="Paste your lecture summary, bullet points, formulas, or reading excerpt here..."
                className="glass-input w-full rounded-xl px-4 py-3 text-sm leading-relaxed"
              />
              <p className="mt-1.5 text-xs text-[#545773] tabular-nums">
                {notes.trim().length.toLocaleString()} characters
              </p>
            </div>
          )}

          {uploading && (
            <div className="space-y-2" aria-live="polite">
              <div className="flex items-center justify-between text-xs font-medium text-[#0e1030]">
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2b3cff]" />
                  <span>{statusLabel || 'Saving material...'}</span>
                </span>
                <span className="tabular-nums">{progress}%</span>
              </div>
              <div className="h-[4px] w-full overflow-hidden rounded-full bg-[#0e1030]/10">
                <div
                  className="liquid-bar-fill h-full rounded-full bg-[#2b3cff]"
                  style={{ width: `${Math.max(8, progress)}%` }}
                />
              </div>
            </div>
          )}

          {error && <ErrorNotice message={error} onDismiss={() => setError(null)} />}

          {successMsg && (
            <div
              role="status"
              className="rounded-xl border border-[#00a878]/35 bg-[#00a878]/[0.07] px-4 py-3 text-sm font-medium text-[#0e1030]"
            >
              {successMsg}
            </div>
          )}

          <div className="flex items-center justify-end">
            <GlassButton type="submit" variant="cobalt" size="lg" disabled={uploading}>
              {uploading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Processing...</span>
                </>
              ) : (
                <span>{mode === 'file' ? 'Upload & save material' : 'Save study notes'}</span>
              )}
            </GlassButton>
          </div>
        </form>
      </section>

      {activeActionMaterial && (
        <section
          aria-label="Study actions for selected material"
          className="rounded-2xl bg-[#2b3cff] p-7 text-white sm:p-9"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-white/75">Ready to study</p>
              <h2 className="mt-1 font-display text-2xl font-semibold text-white">
                {activeActionMaterial.title}
              </h2>
              <p className="mt-1 text-sm text-white/80">
                Choose what you want to generate from this material:
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveActionMaterial(null)}
              className="text-xs font-medium text-white/75 underline underline-offset-4 hover:text-white"
            >
              Close
            </button>
          </div>

          <div className="mt-7 grid grid-cols-1 gap-3.5 md:grid-cols-3">
            <GlassButton
              variant="lilac"
              size="lg"
              className="w-full"
              onClick={() => onRunActionForMaterial('quiz', activeActionMaterial.id)}
            >
              <BookOpenCheck className="h-4 w-4" />
              <span>Start quiz</span>
            </GlassButton>
            <GlassButton
              variant="emerald"
              size="lg"
              className="w-full"
              onClick={() => onRunActionForMaterial('mindmap', activeActionMaterial.id)}
            >
              <Network className="h-4 w-4" />
              <span>Generate mind map</span>
            </GlassButton>
            <GlassButton
              variant="raspberry"
              size="lg"
              className="w-full"
              onClick={() => onRunActionForMaterial('flashcards', activeActionMaterial.id)}
            >
              <Layers className="h-4 w-4" />
              <span>Generate flashcards</span>
            </GlassButton>
          </div>
        </section>
      )}

      <ScrollReveal className="space-y-4 border-t border-[#0e1030]/12 pt-10">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="font-display text-2xl font-semibold text-[#0e1030]">Saved materials</h2>
          <span className="text-xs text-[#545773] tabular-nums">
            {materials.length} {materials.length === 1 ? 'item' : 'items'}
          </span>
        </div>

        {materials.length === 0 ? (
          <EmptyState
            title="Your library is empty"
            description="Once you upload a file or paste notes above, it will appear here ready for quizzes, flashcards, doubt solving, and mind maps."
          />
        ) : (
          <div className="divide-y divide-[#0e1030]/10 border-t border-[#0e1030]/10">
            {materials.map((mat) => {
              const isOpened = activeActionMaterial?.id === mat.id;
              return (
                <article
                  key={mat.id}
                  className={`flex flex-col gap-4 py-6 transition-colors ${
                    isOpened ? 'bg-[#2b3cff]/[0.03] px-4 -mx-4 rounded-xl' : ''
                  }`}
                >
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <button
                      type="button"
                      onClick={() => setActiveActionMaterial(mat)}
                      className="min-w-0 flex-1 space-y-1.5 text-left"
                    >
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <h3 className="font-display text-lg font-semibold text-[#0e1030] hover:text-[#2b3cff]">
                          {mat.title}
                        </h3>
                        <span className="text-xs text-[#545773] uppercase tabular-nums">
                          {mat.sourceType} · {formatBytes(mat.fileSize)} ·{' '}
                          {mat.wordCount.toLocaleString()} words ·{' '}
                          {formatRelativeDate(mat.createdAt)}
                        </span>
                      </div>
                      {mat.summary && (
                        <p className="max-w-3xl text-sm leading-relaxed text-[#545773]">
                          {mat.summary}
                        </p>
                      )}
                      {mat.topics.length > 0 && (
                        <p className="text-xs font-medium text-[#2b3cff]">
                          {mat.topics.join(' · ')}
                        </p>
                      )}
                    </button>

                    <div className="flex shrink-0 items-center gap-2">
                      <GlassButton
                        variant={isOpened ? 'cobalt' : 'outline'}
                        size="sm"
                        onClick={() => setActiveActionMaterial(mat)}
                      >
                        {isOpened ? 'Opened' : 'Open options'}
                      </GlassButton>
                      <button
                        type="button"
                        disabled={deletingId === mat.id}
                        aria-label={`Delete ${mat.title}`}
                        onClick={() => void handleDelete(mat)}
                        className="flex h-9 w-9 items-center justify-center rounded-full border border-[#0e1030]/14 text-[#545773] transition-colors hover:border-[#e8366f] hover:text-[#e8366f] disabled:opacity-40"
                      >
                        {deletingId === mat.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Trash2 className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </ScrollReveal>
    </div>
  );
}
