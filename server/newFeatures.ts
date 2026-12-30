import type { Express, NextFunction, Response } from 'express';
import type { Multer } from 'multer';
import crypto from 'node:crypto';
import path from 'node:path';
import { db, ensureDatabaseReady, type StoredQuizQuestion, type UserRow } from './db.ts';
import { requireFirebaseAuth, type AuthenticatedRequest } from './firebaseAuth.ts';
import {
  extractBinaryMaterial,
  extractModuleSubtopics,
  extractUnitsFromSubjectSyllabus,
  GeminiRequestError,
  generateModuleFlashcards,
  generateModuleMindMap,
  generateModuleQuiz,
  generateSkillPlacementQuiz,
  hashPlacementQuestion,
  matchPreviousPaperToModules,
  type PlacementQuestionItem,
} from './gemini.ts';
import {
  extractBearerToken,
  extractFromStoredFile,
  parseStoragePayload,
} from './storagePipeline.ts';
import {
  isMedicalCourse,
  OFFICIAL_CERTIFICATIONS,
  SKILL_TRACKS,
  SKILL_WATCH_LINKS,
} from '../src/shared/catalog.ts';
import {
  APPROVED_CERT_PROVIDERS,
  type ApprovedCertProvider,
  type CourseSubject,
  type FlashcardItem,
  type GradedQuestionResult,
  type MatchedPaperQuestion,
  type MaterialSourceType,
  type ModuleFileInfo,
  type ModuleFileRole,
  type ModuleProgressEntry,
  type PlacementAnswerCheck,
  type PlacementLevel,
  type PlacementPracticeResult,
  type PlacementSkillLevelSummary,
  type PracticeMode,
  type QuizDifficulty,
  type SkillCertification,
  type SkillLevel,
  type SkillWatchResponse,
  type SubjectModule,
  type SubjectPreviousPaper,
  type SubjectSyllabusInfo,
} from '../src/shared/types.ts';

type DetectFileTypeFn = (
  buffer: Buffer,
  mimeType: string,
  originalName: string
) => { sourceType: MaterialSourceType; normalizedMime: string } | { error: string };

interface RegisterDeps {
  upload: Multer;
  detectFileType: DetectFileTypeFn;
  generateChallengeCode: () => string;
  countWords: (text: string) => number;
  refreshUserRow: (userId: string) => UserRow;
}

const VALID_ROLES = new Set<ModuleFileRole>(['syllabus', 'notes', 'question_bank']);
const UNIT_UPLOAD_ROLES = new Set<ModuleFileRole>(['notes', 'question_bank']);
const APPROVED_PROVIDER_SET = new Set<string>(APPROVED_CERT_PROVIDERS);
const CURATED_CERT_LINK_TYPE = new Map(
  OFFICIAL_CERTIFICATIONS.map((c) => [c.id, c.linkType === 'browse' ? 'browse' : 'direct'] as const)
);

function getUserSubjects(userId: string): CourseSubject[] {
  const row = db
    .prepare('SELECT subjects_json FROM course_spaces WHERE user_id = ?')
    .get(userId) as { subjects_json: string } | undefined;
  if (!row?.subjects_json) return [];
  try {
    const parsed = JSON.parse(row.subjects_json);
    return Array.isArray(parsed) ? (parsed as CourseSubject[]) : [];
  } catch {
    return [];
  }
}

function findSubjectName(userId: string, subjectId: string): string | null {
  const subjects = getUserSubjects(userId);
  const found = subjects.find((s) => s.id === subjectId);
  return found ? found.name : null;
}

function parseSubtopics(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((x) => String(x)).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function parseMatchedQuestions(raw: string): MatchedPaperQuestion[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MatchedPaperQuestion[]) : [];
  } catch {
    return [];
  }
}

function loadSubjectModules(
  userId: string,
  subjectId: string,
  countWords: (text: string) => number
): SubjectModule[] {
  const modRows = db
    .prepare(
      `SELECT id, subject_id, module_number, name, subtopics_json, subtopics_source,
              COALESCE(subtopics_edited, 0) AS subtopics_edited, created_at, updated_at
       FROM subject_modules
       WHERE user_id = ? AND subject_id = ?
       ORDER BY module_number ASC, created_at ASC`
    )
    .all(userId, subjectId) as Array<{
    id: string;
    subject_id: string;
    module_number: number;
    name: string;
    subtopics_json: string;
    subtopics_source: 'syllabus' | 'notes' | 'none';
    subtopics_edited: number;
    created_at: string;
    updated_at: string;
  }>;

  if (modRows.length === 0) return [];

  const fileRows = db
    .prepare(
      `SELECT id, module_id, file_role, source_type, original_filename, file_size, content, storage_path, updated_at
       FROM module_files
       WHERE user_id = ? AND subject_id = ?`
    )
    .all(userId, subjectId) as Array<{
    id: string;
    module_id: string;
    file_role: ModuleFileRole;
    source_type: MaterialSourceType;
    original_filename: string;
    file_size: number;
    content: string;
    storage_path: string | null;
    updated_at: string;
  }>;

  const fileMap = new Map<string, Partial<Record<ModuleFileRole, ModuleFileInfo>>>();
  for (const f of fileRows) {
    if (!fileMap.has(f.module_id)) fileMap.set(f.module_id, {});
    fileMap.get(f.module_id)![f.file_role] = {
      id: f.id,
      role: f.file_role,
      sourceType: f.source_type,
      originalFilename: f.original_filename,
      fileSize: Number(f.file_size),
      wordCount: countWords(f.content || ''),
      storagePath: f.storage_path,
      updatedAt: f.updated_at,
    };
  }

  return modRows.map((m) => {
    const fObj = fileMap.get(m.id) || {};
    return {
      id: m.id,
      subjectId: m.subject_id,
      moduleNumber: Number(m.module_number),
      name: m.name,
      subtopics: parseSubtopics(m.subtopics_json),
      subtopicsSource: m.subtopics_edited === 1 ? 'manual' : m.subtopics_source,
      files: {
        syllabus: fObj.syllabus ?? null,
        notes: fObj.notes ?? null,
        question_bank: fObj.question_bank ?? null,
      },
      createdAt: m.created_at,
      updatedAt: m.updated_at,
    };
  });
}

function loadSubjectSyllabus(
  userId: string,
  subjectId: string,
  countWords: (text: string) => number
): SubjectSyllabusInfo | null {
  const row = db
    .prepare(
      `SELECT source_type, original_filename, file_size, content, storage_path, updated_at
       FROM subject_syllabi
       WHERE user_id = ? AND subject_id = ?`
    )
    .get(userId, subjectId) as
    | {
        source_type: MaterialSourceType;
        original_filename: string;
        file_size: number;
        content: string;
        storage_path: string | null;
        updated_at: string;
      }
    | undefined;
  if (!row) return null;
  return {
    sourceType: row.source_type,
    originalFilename: row.original_filename,
    fileSize: Number(row.file_size),
    wordCount: countWords(row.content || ''),
    storagePath: row.storage_path,
    updatedAt: row.updated_at,
  };
}

/**
 * Merges extracted units from a subject syllabus into existing subject_modules
 * WITHOUT deleting any existing units or their uploaded Notes / Question bank files.
 */
function mergeUnitsFromSyllabus(
  userId: string,
  subjectId: string,
  extractedUnits: Array<{ unitNumber: number; name: string; subtopics: string[] }>
): { unitsCreated: number; unitsUpdated: number } {
  const existingRows = db
    .prepare(
      `SELECT id, module_number, name, subtopics_json, subtopics_source, COALESCE(subtopics_edited, 0) AS subtopics_edited
       FROM subject_modules
       WHERE user_id = ? AND subject_id = ?
       ORDER BY module_number ASC, created_at ASC`
    )
    .all(userId, subjectId) as Array<{
    id: string;
    module_number: number;
    name: string;
    subtopics_json: string;
    subtopics_source: 'syllabus' | 'notes' | 'none';
    subtopics_edited: number;
  }>;

  const byName = new Map<string, (typeof existingRows)[number]>();
  const byNum = new Map<number, (typeof existingRows)[number]>();
  let maxNum = 0;
  for (const row of existingRows) {
    byName.set(row.name.trim().toLowerCase(), row);
    byNum.set(Number(row.module_number), row);
    if (Number(row.module_number) > maxNum) maxNum = Number(row.module_number);
  }

  let unitsCreated = 0;
  let unitsUpdated = 0;
  const now = new Date().toISOString();

  const tx = db.transaction(() => {
    for (const u of extractedUnits) {
      const cleanName = u.name.trim().slice(0, 90);
      if (!cleanName) continue;
      const matched = byName.get(cleanName.toLowerCase()) || byNum.get(u.unitNumber);

      if (matched) {
        // Keep existing unit ID & ALL its Notes/Question bank files untouched
        const existingSubs = parseSubtopics(matched.subtopics_json);
        let nextSubs = existingSubs;
        if (matched.subtopics_edited === 0 && u.subtopics.length > 0) {
          const seen = new Set<string>();
          const merged: string[] = [];
          for (const s of [...u.subtopics, ...existingSubs]) {
            const clean = String(s).trim().slice(0, 80);
            const k = clean.toLowerCase();
            if (clean && !seen.has(k)) {
              seen.add(k);
              merged.push(clean);
            }
            if (merged.length >= 20) break;
          }
          nextSubs = merged;
        }
        db.prepare(
          `UPDATE subject_modules
           SET subtopics_json = ?, subtopics_source = ?, updated_at = ?
           WHERE id = ? AND user_id = ? AND subject_id = ?`
        ).run(
          JSON.stringify(nextSubs),
          matched.subtopics_edited === 1 ? matched.subtopics_source : 'syllabus',
          now,
          matched.id,
          userId,
          subjectId
        );
        unitsUpdated++;
      } else {
        const nextUnitNum = !byNum.has(u.unitNumber) ? u.unitNumber : ++maxNum;
        if (nextUnitNum > maxNum) maxNum = nextUnitNum;
        const newId = crypto.randomUUID();
        db.prepare(
          `INSERT INTO subject_modules (
            id, user_id, subject_id, module_number, name, subtopics_json, subtopics_source, subtopics_edited, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'syllabus', 0, ?, ?)`
        ).run(newId, userId, subjectId, nextUnitNum, cleanName, JSON.stringify(u.subtopics), now, now);

        const createdRow = {
          id: newId,
          module_number: nextUnitNum,
          name: cleanName,
          subtopics_json: JSON.stringify(u.subtopics),
          subtopics_source: 'syllabus' as const,
          subtopics_edited: 0,
        };
        byName.set(cleanName.toLowerCase(), createdRow);
        byNum.set(nextUnitNum, createdRow);
        unitsCreated++;
      }
    }
  });
  tx.immediate();

  return { unitsCreated, unitsUpdated };
}

function loadPreviousPapers(userId: string, subjectId: string): SubjectPreviousPaper[] {
  const rows = db
    .prepare(
      `SELECT id, subject_id, original_filename, source_type, file_size, storage_path, matched_questions_json, created_at
       FROM subject_previous_papers
       WHERE user_id = ? AND subject_id = ?
       ORDER BY created_at DESC`
    )
    .all(userId, subjectId) as Array<{
    id: string;
    subject_id: string;
    original_filename: string;
    source_type: MaterialSourceType;
    file_size: number;
    storage_path: string | null;
    matched_questions_json: string;
    created_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    subjectId: r.subject_id,
    originalFilename: r.original_filename,
    sourceType: r.source_type,
    fileSize: Number(r.file_size),
    storagePath: r.storage_path,
    matchedQuestions: parseMatchedQuestions(r.matched_questions_json),
    createdAt: r.created_at,
  }));
}

async function extractTextFromUploadedFile(params: {
  file: Express.Multer.File;
  detectFileType: DetectFileTypeFn;
  titleHint?: string;
}): Promise<{
  sourceType: MaterialSourceType;
  originalFilename: string;
  fileSize: number;
  content: string;
}> {
  const originalFilename = path.basename(params.file.originalname || 'file').slice(0, 180);
  if (params.file.size === 0) {
    throw new GeminiRequestError('The uploaded file is empty.', 400);
  }
  const detected = params.detectFileType(params.file.buffer, params.file.mimetype, originalFilename);
  if ('error' in detected) {
    throw new GeminiRequestError(detected.error, 400);
  }
  if (detected.sourceType === 'txt') {
    const text = params.file.buffer.toString('utf8').trim();
    if (text.length < 20) {
      throw new GeminiRequestError(
        'This text file is too short. Please include at least 20 characters.',
        400
      );
    }
    return {
      sourceType: 'txt',
      originalFilename,
      fileSize: params.file.size,
      content: text,
    };
  }

  const extracted = await extractBinaryMaterial({
    buffer: params.file.buffer,
    mimeType: detected.normalizedMime,
    filename: originalFilename,
    titleHint: params.titleHint,
    isPdf: detected.sourceType === 'pdf',
  });
  const text = (extracted.extractedText || '').trim();
  if (text.length < 20) {
    throw new GeminiRequestError(
      'Could not read enough text from this file. Please try a clearer scan or paste text in a .txt file.',
      400
    );
  }
  return {
    sourceType: detected.sourceType,
    originalFilename,
    fileSize: params.file.size,
    content: text,
  };
}

function handleUploadMiddleware(upload: Multer, label: string) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.is('multipart/form-data')) {
      next();
      return;
    }
    upload.single('file')(req, res, (err: unknown) => {
      if (err) {
        const anyErr = err as { code?: string; message?: string };
        if (anyErr.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({ error: `${label} file is too large. Max size is 100 MB (please upload directly via Firebase Storage).` });
          return;
        }
        res.status(400).json({ error: anyErr.message || `Could not read ${label} file.` });
        return;
      }
      next();
    });
  };
}

function recomputeSubtopicsForModule(
  userId: string,
  subjectId: string,
  moduleId: string
): Promise<{ subtopics: string[]; source: 'syllabus' | 'notes' | 'none' }> {
  return (async () => {
    const mod = db
      .prepare('SELECT id, name FROM subject_modules WHERE id = ? AND user_id = ? AND subject_id = ?')
      .get(moduleId, userId, subjectId) as { id: string; name: string } | undefined;
    if (!mod) return { subtopics: [], source: 'none' };

    const syllabusFile = db
      .prepare(
        `SELECT content FROM module_files
         WHERE user_id = ? AND subject_id = ? AND module_id = ? AND file_role = 'syllabus'`
      )
      .get(userId, subjectId, moduleId) as { content: string } | undefined;

    if (syllabusFile && syllabusFile.content.trim().length >= 20) {
      const subtopics = await extractModuleSubtopics({
        moduleName: mod.name,
        content: syllabusFile.content,
        sourceRole: 'syllabus',
      });
      return { subtopics, source: 'syllabus' };
    }

    const notesFile = db
      .prepare(
        `SELECT content FROM module_files
         WHERE user_id = ? AND subject_id = ? AND module_id = ? AND file_role = 'notes'`
      )
      .get(userId, subjectId, moduleId) as { content: string } | undefined;

    if (notesFile && notesFile.content.trim().length >= 20) {
      const subtopics = await extractModuleSubtopics({
        moduleName: mod.name,
        content: notesFile.content,
        sourceRole: 'notes',
      });
      return { subtopics, source: 'notes' };
    }

    return { subtopics: [], source: 'none' };
  })();
}

function getModuleNotesAndQuestionBank(userId: string, subjectId: string, moduleId: string) {
  const rows = db
    .prepare(
      `SELECT file_role, content
       FROM module_files
       WHERE user_id = ? AND subject_id = ? AND module_id = ? AND file_role IN ('notes', 'question_bank')`
    )
    .all(userId, subjectId, moduleId) as Array<{ file_role: ModuleFileRole; content: string }>;

  let notesContent = '';
  let questionBankContent = '';
  for (const r of rows) {
    if (r.file_role === 'notes') notesContent = r.content || '';
    if (r.file_role === 'question_bank') questionBankContent = r.content || '';
  }
  return { notesContent, questionBankContent };
}

function validateHttpsUrl(raw: string): string | null {
  try {
    const trimmed = raw.trim();
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || !parsed.hostname || !parsed.hostname.includes('.')) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function saveUserSubjects(userId: string, subjects: CourseSubject[]): void {
  const existing = db
    .prepare('SELECT user_id FROM course_spaces WHERE user_id = ?')
    .get(userId) as { user_id: string } | undefined;
  const now = new Date().toISOString();
  if (existing) {
    db.prepare('UPDATE course_spaces SET subjects_json = ?, updated_at = ? WHERE user_id = ?').run(
      JSON.stringify(subjects),
      now,
      userId
    );
  } else {
    const userRow = db
      .prepare('SELECT course, branch, semester FROM users WHERE id = ?')
      .get(userId) as { course: string | null; branch: string | null; semester: string | null } | undefined;
    db.prepare(
      `INSERT INTO course_spaces (user_id, course, branch, semester, subjects_json, syllabus_filename, updated_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?)`
    ).run(
      userId,
      userRow?.course || 'General',
      userRow?.branch || 'General',
      userRow?.semester || 'Self-paced',
      JSON.stringify(subjects),
      now
    );
  }
}

function migrateExistingMaterialsToUnsorted(userId: string): void {
  const mats = db
    .prepare(
      `SELECT id, title, source_type, original_filename, file_size, content, topics_json, created_at
       FROM materials WHERE user_id = ? ORDER BY created_at ASC`
    )
    .all(userId) as Array<{
    id: string;
    title: string;
    source_type: MaterialSourceType;
    original_filename: string | null;
    file_size: number;
    content: string;
    topics_json: string;
    created_at: string;
  }>;

  if (mats.length === 0) return;

  const existingLegacyFileIds = new Set(
    (
      db
        .prepare("SELECT id FROM module_files WHERE user_id = ? AND id LIKE 'legacy-file-%'")
        .all(userId) as Array<{ id: string }>
    ).map((r) => r.id)
  );

  const pending = mats.filter((m) => !existingLegacyFileIds.has(`legacy-file-${m.id}`));
  if (pending.length === 0) return;

  const subjects = getUserSubjects(userId);
  let unsortedSubject = subjects.find((s) => s.name.trim().toLowerCase() === 'unsorted');
  if (!unsortedSubject) {
    unsortedSubject = {
      id: `unsorted-${userId.slice(0, 12)}`,
      name: 'Unsorted',
      source: 'manual',
      focusArea: 'Previously uploaded study materials kept safe here.',
    };
    saveUserSubjects(userId, [...subjects, unsortedSubject]);
  }

  const maxRow = db
    .prepare(
      'SELECT COALESCE(MAX(module_number), 0) AS maxNum FROM subject_modules WHERE user_id = ? AND subject_id = ?'
    )
    .get(userId, unsortedSubject.id) as { maxNum: number };
  let nextNum = Number(maxRow?.maxNum ?? 0) + 1;

  const tx = db.transaction(() => {
    for (const m of pending) {
      const modId = `legacy-mod-${m.id}`;
      const fileId = `legacy-file-${m.id}`;
      const topics = parseSubtopics(m.topics_json);
      const subSource: 'notes' | 'none' = topics.length > 0 ? 'notes' : 'none';
      db.prepare(
        `INSERT OR IGNORE INTO subject_modules (
          id, user_id, subject_id, module_number, name, subtopics_json, subtopics_source, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        modId,
        userId,
        unsortedSubject!.id,
        nextNum++,
        m.title.slice(0, 90),
        JSON.stringify(topics),
        subSource,
        m.created_at,
        m.created_at
      );
      db.prepare(
        `INSERT OR IGNORE INTO module_files (
          id, user_id, subject_id, module_id, file_role, source_type, original_filename, file_size, content, updated_at
        ) VALUES (?, ?, ?, ?, 'notes', ?, ?, ?, ?, ?)`
      ).run(
        fileId,
        userId,
        unsortedSubject!.id,
        modId,
        m.source_type,
        m.original_filename || `${m.title}.txt`,
        Number(m.file_size || 0),
        m.content || '',
        m.created_at
      );
    }
  });
  tx.immediate();
}

export function registerNewFeatureRoutes(app: Express, deps: RegisterDeps): void {
  const { upload, detectFileType, generateChallengeCode, countWords, refreshUserRow } = deps;

  // ---------- 1. MY SUBJECTS, SUBJECT SYLLABUS, UNIT UPLOADS & PREVIOUS PAPERS ----------

  app.get('/api/subjects/modules-overview', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    ensureDatabaseReady();
    const userId = req.user!.id;
    migrateExistingMaterialsToUnsorted(userId);
    const subjects = getUserSubjects(userId);
    const items = subjects.map((subject) => ({
      subject,
      syllabus: loadSubjectSyllabus(userId, subject.id, countWords),
      modules: loadSubjectModules(userId, subject.id, countWords),
    }));
    res.json({ subjects: items });
  });

  app.post('/api/subjects', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    ensureDatabaseReady();
    const userId = req.user!.id;
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 90) : '';
    const focusArea = typeof req.body?.focusArea === 'string' ? req.body.focusArea.trim().slice(0, 140) : '';
    if (!name) {
      res.status(400).json({ error: 'Please enter a subject name.' });
      return;
    }
    const subjects = getUserSubjects(userId);
    const subject: CourseSubject = {
      id: crypto.randomUUID(),
      name,
      source: 'manual',
      focusArea: focusArea || undefined,
    };
    const next = [...subjects, subject];
    saveUserSubjects(userId, next);
    res.status(201).json({ subject, subjects: next });
  });

  app.patch('/api/subjects/:subjectId', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    ensureDatabaseReady();
    const userId = req.user!.id;
    const subjectId = String(req.params.subjectId || '').trim();
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 90) : '';
    const focusArea = typeof req.body?.focusArea === 'string' ? req.body.focusArea.trim().slice(0, 140) : '';
    if (!name) {
      res.status(400).json({ error: 'Subject name cannot be empty.' });
      return;
    }
    const subjects = getUserSubjects(userId);
    const next = subjects.map((s) =>
      s.id === subjectId ? { ...s, name, focusArea: focusArea || undefined, source: 'manual' as const } : s
    );
    saveUserSubjects(userId, next);
    res.json({ subjects: next });
  });

  app.delete('/api/subjects/:subjectId', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    ensureDatabaseReady();
    const userId = req.user!.id;
    const subjectId = String(req.params.subjectId || '').trim();
    const subjects = getUserSubjects(userId);
    const next = subjects.filter((s) => s.id !== subjectId);
    saveUserSubjects(userId, next);
    db.prepare('DELETE FROM module_files WHERE user_id = ? AND subject_id = ?').run(userId, subjectId);
    db.prepare('DELETE FROM subject_modules WHERE user_id = ? AND subject_id = ?').run(userId, subjectId);
    db.prepare('DELETE FROM subject_previous_papers WHERE user_id = ? AND subject_id = ?').run(userId, subjectId);
    db.prepare('DELETE FROM subject_syllabi WHERE user_id = ? AND subject_id = ?').run(userId, subjectId);
    res.json({ subjects: next });
  });

  app.get('/api/subjects/:subjectId/modules', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    ensureDatabaseReady();
    const userId = req.user!.id;
    migrateExistingMaterialsToUnsorted(userId);
    const subjectId = String(req.params.subjectId || '').trim();
    if (!subjectId) {
      res.status(400).json({ error: 'Subject ID is required.' });
      return;
    }
    const syllabus = loadSubjectSyllabus(userId, subjectId, countWords);
    const modules = loadSubjectModules(userId, subjectId, countWords);
    const previousPapers = loadPreviousPapers(userId, subjectId);
    res.json({
      subjectId,
      syllabus,
      modules,
      previousPapers,
    });
  });

  // ---------- Subject-Level Syllabus (auto-creates units & subtopics non-destructively) ----------

  app.post(
    '/api/subjects/:subjectId/syllabus',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        ensureDatabaseReady();
        const userId = req.user!.id;
        const subjectId = String(req.params.subjectId || '').trim();
        if (!subjectId) {
          res.status(400).json({ error: 'Subject ID is required.' });
          return;
        }
        const storagePayload = parseStoragePayload(req.body);
        const idToken = extractBearerToken(req.headers.authorization);
        const firebaseUid = req.user!.firebase_uid;
        if (!storagePayload || !idToken || !firebaseUid) {
          res.status(400).json({
            error: 'Please upload the syllabus file directly to Firebase Storage first.',
          });
          return;
        }

        const subjectName = findSubjectName(userId, subjectId) || 'Subject';
        const existingSyllabus = db
          .prepare(
            `SELECT gemini_file_name, gemini_file_uri, gemini_expires_at
             FROM subject_syllabi WHERE user_id = ? AND subject_id = ?`
          )
          .get(userId, subjectId) as
          | { gemini_file_name: string | null; gemini_file_uri: string | null; gemini_expires_at: string | null }
          | undefined;

        const extracted = await extractFromStoredFile({
          storage: storagePayload,
          idToken,
          expectedFirebaseUid: firebaseUid,
          titleHint: `${subjectName} syllabus`,
          cachedGemini: existingSyllabus
            ? {
                geminiFileName: existingSyllabus.gemini_file_name,
                geminiFileUri: existingSyllabus.gemini_file_uri,
                geminiExpiresAt: existingSyllabus.gemini_expires_at,
              }
            : null,
        });

        const now = new Date().toISOString();
        db.prepare(
          `INSERT INTO subject_syllabi (
            user_id, subject_id, source_type, original_filename, file_size,
            storage_path, mime_type, gemini_file_name, gemini_file_uri, gemini_expires_at, content, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(user_id, subject_id) DO UPDATE SET
            source_type = excluded.source_type,
            original_filename = excluded.original_filename,
            file_size = excluded.file_size,
            storage_path = excluded.storage_path,
            mime_type = excluded.mime_type,
            gemini_file_name = excluded.gemini_file_name,
            gemini_file_uri = excluded.gemini_file_uri,
            gemini_expires_at = excluded.gemini_expires_at,
            content = excluded.content,
            updated_at = excluded.updated_at`
        ).run(
          userId,
          subjectId,
          extracted.sourceType,
          extracted.originalFilename,
          extracted.fileSize,
          extracted.storagePath,
          extracted.normalizedMime,
          extracted.geminiFileName,
          extracted.geminiFileUri,
          extracted.geminiExpiresAt,
          extracted.content,
          now
        );

        let unitsCreated = 0;
        let unitsUpdated = 0;
        try {
          const parsedUnits = await extractUnitsFromSubjectSyllabus({
            subjectName,
            content: extracted.content,
          });
          if (parsedUnits.length > 0) {
            const merged = mergeUnitsFromSyllabus(userId, subjectId, parsedUnits);
            unitsCreated = merged.unitsCreated;
            unitsUpdated = merged.unitsUpdated;
          }
        } catch (unitErr) {
          console.warn('[Syllabus Unit Extraction Warning]', unitErr);
        }

        res.json({
          syllabus: loadSubjectSyllabus(userId, subjectId, countWords),
          modules: loadSubjectModules(userId, subjectId, countWords),
          unitsCreated,
          unitsUpdated,
          partsProcessed: extracted.partsProcessed,
        });
      } catch (err) {
        console.error('[Subject Syllabus Upload Error]', err);
        const status = err instanceof GeminiRequestError ? err.status : 500;
        const message = err instanceof Error ? err.message : 'Failed to process subject syllabus.';
        res.status(status).json({ error: message });
      }
    }
  );

  app.delete(
    '/api/subjects/:subjectId/syllabus',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      ensureDatabaseReady();
      const userId = req.user!.id;
      const subjectId = String(req.params.subjectId || '').trim();
      db.prepare('DELETE FROM subject_syllabi WHERE user_id = ? AND subject_id = ?').run(userId, subjectId);
      res.json({
        syllabus: null,
        modules: loadSubjectModules(userId, subjectId, countWords),
      });
    }
  );

  // ---------- Editable unit subtopics ----------

  const handleUpdateUnitSubtopics = (req: AuthenticatedRequest, res: Response) => {
    ensureDatabaseReady();
    const userId = req.user!.id;
    const subjectId = String(req.params.subjectId || '').trim();
    const unitId = String(req.params.unitId || req.params.moduleId || '').trim();
    const rawList = Array.isArray(req.body?.subtopics) ? req.body.subtopics : null;

    if (!rawList) {
      res.status(400).json({ error: 'Please send subtopics as a list.' });
      return;
    }

    const seen = new Set<string>();
    const cleanList: string[] = [];
    for (const item of rawList) {
      const clean = String(item ?? '').trim().slice(0, 80);
      const key = clean.toLowerCase();
      if (clean && !seen.has(key)) {
        seen.add(key);
        cleanList.push(clean);
      }
      if (cleanList.length >= 30) break;
    }

    const result = db
      .prepare(
        `UPDATE subject_modules
         SET subtopics_json = ?, subtopics_edited = 1, updated_at = ?
         WHERE id = ? AND user_id = ? AND subject_id = ?`
      )
      .run(JSON.stringify(cleanList), new Date().toISOString(), unitId, userId, subjectId);

    if (result.changes === 0) {
      res.status(404).json({ error: 'Unit not found for this subject.' });
      return;
    }
    res.json({ modules: loadSubjectModules(userId, subjectId, countWords) });
  };

  app.put('/api/subjects/:subjectId/units/:unitId/subtopics', requireFirebaseAuth, handleUpdateUnitSubtopics);
  app.put('/api/subjects/:subjectId/modules/:moduleId/subtopics', requireFirebaseAuth, handleUpdateUnitSubtopics);

  app.post('/api/subjects/:subjectId/modules', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    ensureDatabaseReady();
    const userId = req.user!.id;
    const subjectId = String(req.params.subjectId || '').trim();
    if (!subjectId) {
      res.status(400).json({ error: 'Subject ID is required.' });
      return;
    }

    const existingCountRow = db
      .prepare('SELECT COALESCE(MAX(module_number), 0) AS maxNum FROM subject_modules WHERE user_id = ? AND subject_id = ?')
      .get(userId, subjectId) as { maxNum: number };
    const nextNumber = Number(existingCountRow?.maxNum ?? 0) + 1;

    const rawName = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 90) : '';
    const finalName = rawName || `Unit ${nextNumber}`;
    const now = new Date().toISOString();
    const id = crypto.randomUUID();

    db.prepare(
      `INSERT INTO subject_modules (id, user_id, subject_id, module_number, name, subtopics_json, subtopics_source, subtopics_edited, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, '[]', 'none', 0, ?, ?)`
    ).run(id, userId, subjectId, nextNumber, finalName, now, now);

    res.status(201).json({
      modules: loadSubjectModules(userId, subjectId, countWords),
    });
  });

  app.patch('/api/subjects/:subjectId/modules/:moduleId', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    ensureDatabaseReady();
    const userId = req.user!.id;
    const subjectId = String(req.params.subjectId || '').trim();
    const moduleId = String(req.params.moduleId || '').trim();
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 90) : '';
    if (!name) {
      res.status(400).json({ error: 'Unit name cannot be empty.' });
      return;
    }

    const result = db
      .prepare(
        `UPDATE subject_modules
         SET name = ?, updated_at = ?
         WHERE id = ? AND user_id = ? AND subject_id = ?`
      )
      .run(name, new Date().toISOString(), moduleId, userId, subjectId);

    if (result.changes === 0) {
      res.status(404).json({ error: 'Unit not found for this subject.' });
      return;
    }
    res.json({ modules: loadSubjectModules(userId, subjectId, countWords) });
  });

  app.delete('/api/subjects/:subjectId/modules/:moduleId', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    ensureDatabaseReady();
    const userId = req.user!.id;
    const subjectId = String(req.params.subjectId || '').trim();
    const moduleId = String(req.params.moduleId || '').trim();

    db.prepare('DELETE FROM module_files WHERE user_id = ? AND subject_id = ? AND module_id = ?').run(
      userId,
      subjectId,
      moduleId
    );
    const result = db
      .prepare('DELETE FROM subject_modules WHERE id = ? AND user_id = ? AND subject_id = ?')
      .run(moduleId, userId, subjectId);

    if (result.changes === 0) {
      res.status(404).json({ error: 'Unit not found.' });
      return;
    }
    res.json({ modules: loadSubjectModules(userId, subjectId, countWords) });
  });

  app.post(
    '/api/subjects/:subjectId/modules/:moduleId/files/:role',
    requireFirebaseAuth,
    handleUploadMiddleware(upload, 'Unit'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        ensureDatabaseReady();
        const userId = req.user!.id;
        const subjectId = String(req.params.subjectId || '').trim();
        const moduleId = String(req.params.moduleId || '').trim();
        const role = String(req.params.role || '').trim() as ModuleFileRole;

        if (!UNIT_UPLOAD_ROLES.has(role)) {
          res.status(400).json({
            error:
              role === 'syllabus'
                ? 'Please upload the syllabus once at subject level under Subject overview. Each unit holds Notes and Question bank only.'
                : 'Invalid upload box. Choose notes or question_bank.',
          });
          return;
        }

        const mod = db
          .prepare('SELECT id, name, subtopics_source, COALESCE(subtopics_edited, 0) AS subtopics_edited FROM subject_modules WHERE id = ? AND user_id = ? AND subject_id = ?')
          .get(moduleId, userId, subjectId) as
          | { id: string; name: string; subtopics_source: string; subtopics_edited: number }
          | undefined;

        if (!mod) {
          res.status(404).json({ error: 'Unit not found for this subject.' });
          return;
        }

        let extracted: {
          sourceType: MaterialSourceType;
          normalizedMime?: string;
          originalFilename: string;
          fileSize: number;
          content: string;
          storagePath?: string | null;
          geminiFileName?: string | null;
          geminiFileUri?: string | null;
          geminiExpiresAt?: string | null;
          partsProcessed?: number;
        };

        const storagePayload = parseStoragePayload(req.body);
        if (storagePayload) {
          const idToken = extractBearerToken(req.headers.authorization);
          const firebaseUid = req.user!.firebase_uid;
          if (!idToken || !firebaseUid) {
            res.status(401).json({ error: 'Please sign in with Google to continue.' });
            return;
          }
          const existing = db
            .prepare(
              `SELECT gemini_file_name, gemini_file_uri, gemini_expires_at
               FROM module_files WHERE user_id = ? AND module_id = ? AND file_role = ?`
            )
            .get(userId, moduleId, role) as
            | { gemini_file_name: string | null; gemini_file_uri: string | null; gemini_expires_at: string | null }
            | undefined;

          extracted = await extractFromStoredFile({
            storage: storagePayload,
            idToken,
            expectedFirebaseUid: firebaseUid,
            titleHint: `${mod.name} ${role}`,
            cachedGemini: existing
              ? {
                  geminiFileName: existing.gemini_file_name,
                  geminiFileUri: existing.gemini_file_uri,
                  geminiExpiresAt: existing.gemini_expires_at,
                }
              : null,
          });
        } else if (req.file) {
          const legacy = await extractTextFromUploadedFile({
            file: req.file,
            detectFileType,
            titleHint: `${mod.name} ${role}`,
          });
          extracted = {
            ...legacy,
            normalizedMime: req.file.mimetype,
            storagePath: null,
            geminiFileName: null,
            geminiFileUri: null,
            geminiExpiresAt: null,
            partsProcessed: 1,
          };
        } else {
          res.status(400).json({ error: 'Please select a PDF, TXT, Markdown, or image file (max 100 MB).' });
          return;
        }

        const now = new Date().toISOString();
        const fileId = crypto.randomUUID();
        db.prepare(
          `INSERT INTO module_files (
            id, user_id, subject_id, module_id, file_role, source_type, original_filename, file_size,
            storage_path, mime_type, gemini_file_name, gemini_file_uri, gemini_expires_at, content, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(user_id, module_id, file_role) DO UPDATE SET
            source_type = excluded.source_type,
            original_filename = excluded.original_filename,
            file_size = excluded.file_size,
            storage_path = excluded.storage_path,
            mime_type = excluded.mime_type,
            gemini_file_name = excluded.gemini_file_name,
            gemini_file_uri = excluded.gemini_file_uri,
            gemini_expires_at = excluded.gemini_expires_at,
            content = excluded.content,
            updated_at = excluded.updated_at`
        ).run(
          fileId,
          userId,
          subjectId,
          moduleId,
          role,
          extracted.sourceType,
          extracted.originalFilename,
          extracted.fileSize,
          extracted.storagePath ?? null,
          extracted.normalizedMime ?? null,
          extracted.geminiFileName ?? null,
          extracted.geminiFileUri ?? null,
          extracted.geminiExpiresAt ?? null,
          extracted.content,
          now
        );

        // Extract subtopics from notes ONLY when no syllabus or manual edits exist
        if (role === 'notes' && mod.subtopics_edited === 0 && mod.subtopics_source !== 'syllabus') {
          try {
            const subtopics = await extractModuleSubtopics({
              moduleName: mod.name,
              content: extracted.content,
              sourceRole: 'notes',
            });
            if (subtopics.length > 0) {
              db.prepare(
                `UPDATE subject_modules
                 SET subtopics_json = ?, subtopics_source = 'notes', updated_at = ?
                 WHERE id = ? AND user_id = ? AND subject_id = ?`
              ).run(JSON.stringify(subtopics), now, moduleId, userId, subjectId);
            }
          } catch (subErr) {
            console.warn('[Unit Subtopics Extract Warning]', subErr);
          }
        }

        res.json({
          modules: loadSubjectModules(userId, subjectId, countWords),
          partsProcessed: extracted.partsProcessed ?? 1,
        });
      } catch (err) {
        console.error('[Unit File Upload Error]', err);
        const status = err instanceof GeminiRequestError ? err.status : 500;
        const message = err instanceof Error ? err.message : 'Failed to upload unit file.';
        res.status(status).json({ error: message });
      }
    }
  );

  app.delete(
    '/api/subjects/:subjectId/modules/:moduleId/files/:role',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        ensureDatabaseReady();
        const userId = req.user!.id;
        const subjectId = String(req.params.subjectId || '').trim();
        const moduleId = String(req.params.moduleId || '').trim();
        const role = String(req.params.role || '').trim() as ModuleFileRole;

        if (!VALID_ROLES.has(role)) {
          res.status(400).json({ error: 'Invalid file box.' });
          return;
        }

        db.prepare(
          `DELETE FROM module_files
           WHERE user_id = ? AND subject_id = ? AND module_id = ? AND file_role = ?`
        ).run(userId, subjectId, moduleId, role);

        // Keep syllabus or manually-edited subtopics intact on delete
        if (role === 'notes') {
          const mod = db
            .prepare('SELECT subtopics_source, COALESCE(subtopics_edited, 0) AS subtopics_edited FROM subject_modules WHERE id = ? AND user_id = ? AND subject_id = ?')
            .get(moduleId, userId, subjectId) as { subtopics_source: string; subtopics_edited: number } | undefined;
          if (mod && mod.subtopics_edited === 0 && mod.subtopics_source === 'notes') {
            try {
              const recomputed = await recomputeSubtopicsForModule(userId, subjectId, moduleId);
              db.prepare(
                `UPDATE subject_modules
                 SET subtopics_json = ?, subtopics_source = ?, updated_at = ?
                 WHERE id = ? AND user_id = ? AND subject_id = ?`
              ).run(
                JSON.stringify(recomputed.subtopics),
                recomputed.source,
                new Date().toISOString(),
                moduleId,
                userId,
                subjectId
              );
            } catch (err) {
              console.warn('[Unit Subtopics Recompute Warning]', err);
            }
          }
        }

        res.json({
          modules: loadSubjectModules(userId, subjectId, countWords),
        });
      } catch (err) {
        console.error('[Unit File Delete Error]', err);
        res.status(500).json({ error: 'Could not delete unit file.' });
      }
    }
  );

  app.post(
    '/api/subjects/:subjectId/previous-papers',
    requireFirebaseAuth,
    handleUploadMiddleware(upload, 'Previous paper'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        ensureDatabaseReady();
        const userId = req.user!.id;
        const subjectId = String(req.params.subjectId || '').trim();
        const subjectName = findSubjectName(userId, subjectId) || 'Subject';

        let extracted: {
          sourceType: MaterialSourceType;
          normalizedMime?: string;
          originalFilename: string;
          fileSize: number;
          content: string;
          storagePath?: string | null;
          geminiFileName?: string | null;
          geminiFileUri?: string | null;
          geminiExpiresAt?: string | null;
          partsProcessed?: number;
        };

        const storagePayload = parseStoragePayload(req.body);
        if (storagePayload) {
          const idToken = extractBearerToken(req.headers.authorization);
          const firebaseUid = req.user!.firebase_uid;
          if (!idToken || !firebaseUid) {
            res.status(401).json({ error: 'Please sign in with Google to continue.' });
            return;
          }
          extracted = await extractFromStoredFile({
            storage: storagePayload,
            idToken,
            expectedFirebaseUid: firebaseUid,
            titleHint: `${subjectName} previous paper`,
          });
        } else if (req.file) {
          const legacy = await extractTextFromUploadedFile({
            file: req.file,
            detectFileType,
            titleHint: `${subjectName} previous paper`,
          });
          extracted = {
            ...legacy,
            normalizedMime: req.file.mimetype,
            storagePath: null,
            geminiFileName: null,
            geminiFileUri: null,
            geminiExpiresAt: null,
            partsProcessed: 1,
          };
        } else {
          res.status(400).json({ error: 'Please select a PDF, TXT, Markdown, or image file (max 100 MB).' });
          return;
        }

        const modules = loadSubjectModules(userId, subjectId, countWords);
        const matched = await matchPreviousPaperToModules({
          paperText: extracted.content,
          subjectName,
          modules: modules.map((m) => ({
            id: m.id,
            moduleNumber: m.moduleNumber,
            name: m.name,
            subtopics: m.subtopics,
          })),
        });

        const id = crypto.randomUUID();
        const now = new Date().toISOString();
        db.prepare(
          `INSERT INTO subject_previous_papers (
            id, user_id, subject_id, original_filename, source_type, file_size,
            storage_path, mime_type, gemini_file_name, gemini_file_uri, gemini_expires_at,
            content, matched_questions_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          id,
          userId,
          subjectId,
          extracted.originalFilename,
          extracted.sourceType,
          extracted.fileSize,
          extracted.storagePath ?? null,
          extracted.normalizedMime ?? null,
          extracted.geminiFileName ?? null,
          extracted.geminiFileUri ?? null,
          extracted.geminiExpiresAt ?? null,
          extracted.content,
          JSON.stringify(matched),
          now
        );

        res.status(201).json({
          previousPapers: loadPreviousPapers(userId, subjectId),
          partsProcessed: extracted.partsProcessed ?? 1,
        });
      } catch (err) {
        console.error('[Previous Paper Upload Error]', err);
        const status = err instanceof GeminiRequestError ? err.status : 500;
        const message = err instanceof Error ? err.message : 'Failed to match previous paper.';
        res.status(status).json({ error: message });
      }
    }
  );

  app.post(
    '/api/subjects/:subjectId/previous-papers/:paperId/rematch',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        ensureDatabaseReady();
        const userId = req.user!.id;
        const subjectId = String(req.params.subjectId || '').trim();
        const paperId = String(req.params.paperId || '').trim();

        const paper = db
          .prepare(
            `SELECT id, content FROM subject_previous_papers WHERE id = ? AND user_id = ? AND subject_id = ?`
          )
          .get(paperId, userId, subjectId) as { id: string; content: string } | undefined;
        if (!paper) {
          res.status(404).json({ error: 'Previous paper not found.' });
          return;
        }

        const subjectName = findSubjectName(userId, subjectId) || 'Subject';
        const modules = loadSubjectModules(userId, subjectId, countWords);
        const matched = await matchPreviousPaperToModules({
          paperText: paper.content,
          subjectName,
          modules: modules.map((m) => ({
            id: m.id,
            moduleNumber: m.moduleNumber,
            name: m.name,
            subtopics: m.subtopics,
          })),
        });

        db.prepare(
          `UPDATE subject_previous_papers SET matched_questions_json = ? WHERE id = ? AND user_id = ? AND subject_id = ?`
        ).run(JSON.stringify(matched), paperId, userId, subjectId);

        res.json({
          previousPapers: loadPreviousPapers(userId, subjectId),
        });
      } catch (err) {
        console.error('[Previous Paper Rematch Error]', err);
        const status = err instanceof GeminiRequestError ? err.status : 500;
        const message = err instanceof Error ? err.message : 'Failed to re-match paper questions.';
        res.status(status).json({ error: message });
      }
    }
  );

  app.delete(
    '/api/subjects/:subjectId/previous-papers/:paperId',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      ensureDatabaseReady();
      const userId = req.user!.id;
      const subjectId = String(req.params.subjectId || '').trim();
      const paperId = String(req.params.paperId || '').trim();
      db.prepare(
        'DELETE FROM subject_previous_papers WHERE id = ? AND user_id = ? AND subject_id = ?'
      ).run(paperId, userId, subjectId);
      res.json({ previousPapers: loadPreviousPapers(userId, subjectId) });
    }
  );

  // ---------- 2. UNIT-SCOPED STUDY TOOLS & PROGRESS ----------

  app.post('/api/study-tools/quiz', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      ensureDatabaseReady();
      const user = refreshUserRow(req.user!.id);
      const subjectId = typeof req.body?.subjectId === 'string' ? req.body.subjectId.trim() : '';
      const moduleId = typeof req.body?.moduleId === 'string' ? req.body.moduleId.trim() : '';
      const rawSubtopic = typeof req.body?.subtopic === 'string' ? req.body.subtopic.trim() : '';
      const isWholeUnit =
        !rawSubtopic ||
        rawSubtopic.toLowerCase() === 'whole unit' ||
        rawSubtopic.toLowerCase() === 'whole module';
      const subtopic = isWholeUnit ? null : rawSubtopic.slice(0, 100);
      const difficultyRaw = req.body?.difficulty;
      const difficulty: QuizDifficulty =
        difficultyRaw === 'easy' || difficultyRaw === 'hard' ? difficultyRaw : 'medium';
      const practiceModeRaw = req.body?.practiceMode;
      const practiceMode: PracticeMode =
        practiceModeRaw === 'numerical' || practiceModeRaw === 'coding' || practiceModeRaw === 'case'
          ? practiceModeRaw
          : 'concept';
      const questionCount = Math.max(3, Math.min(10, Number(req.body?.questionCount) || 5));

      if (!subjectId || !moduleId) {
        res.status(400).json({ error: 'Please select both a subject and a unit.' });
        return;
      }

      const mod = db
        .prepare('SELECT id, name FROM subject_modules WHERE id = ? AND user_id = ? AND subject_id = ?')
        .get(moduleId, user.id, subjectId) as { id: string; name: string } | undefined;
      if (!mod) {
        res.status(404).json({ error: 'Unit not found for the selected subject.' });
        return;
      }

      const { notesContent, questionBankContent } = getModuleNotesAndQuestionBank(user.id, subjectId, moduleId);
      if (!notesContent.trim() && !questionBankContent.trim()) {
        res.status(400).json({
          error: `Please upload Notes or a Question bank for "${mod.name}" first. Study tools only use that unit's notes and question bank.`,
        });
        return;
      }

      const subjectName = findSubjectName(user.id, subjectId) || 'Subject';
      const isMed = isMedicalCourse(user.course);

      const generated = await generateModuleQuiz({
        subjectName,
        moduleName: mod.name,
        subtopic,
        notesContent,
        questionBankContent,
        difficulty,
        questionCount,
        practiceMode,
        isMedical: isMed,
      });

      if (!generated.covered || !generated.questions || generated.questions.length === 0) {
        res.json({
          covered: false,
          coverageMessage:
            generated.coverageMessage ||
            `This unit's uploaded notes and question bank do not cover "${subtopic || mod.name}".`,
        });
        return;
      }

      const quizId = crypto.randomUUID();
      const code = generateChallengeCode();
      const now = new Date().toISOString();
      const subtopicLabel = subtopic || 'Whole unit';
      const title = generated.title || `${mod.name} — ${subtopicLabel} (AI practice)`;

      db.prepare(
        `INSERT INTO quizzes (
          id, code, material_id, user_id, title, difficulty, practice_mode,
          subject_id, subject_name, module_id, module_name, subtopic,
          is_weekly, is_readiness, question_count, questions_json, created_at
        ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?)`
      ).run(
        quizId,
        code,
        user.id,
        title,
        difficulty,
        practiceMode,
        subjectId,
        subjectName,
        moduleId,
        mod.name,
        subtopicLabel,
        generated.questions.length,
        JSON.stringify(generated.questions),
        now
      );

      res.status(201).json({
        covered: true,
        quiz: {
          id: quizId,
          code,
          materialId: null,
          materialTitle: `${subjectName} · ${mod.name}`,
          creatorName: user.display_name,
          title,
          difficulty,
          practiceMode,
          isMedical: isMed,
          questionCount: generated.questions.length,
          createdAt: now,
          questions: generated.questions.map((q) => ({
            id: q.id,
            topic: q.topic,
            question: q.question,
            options: q.options,
          })),
          alreadyAttempted: false,
          previousAttemptCount: 0,
          firstScore: null,
          bestScore: null,
          subjectId,
          subjectName,
          moduleId,
          moduleName: mod.name,
          subtopic: subtopicLabel,
        },
      });
    } catch (err) {
      console.error('[Unit Quiz Error]', err);
      const status = err instanceof GeminiRequestError ? err.status : 500;
      const message = err instanceof Error ? err.message : 'Failed to generate unit quiz.';
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/study-tools/flashcards', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      ensureDatabaseReady();
      const userId = req.user!.id;
      const subjectId = typeof req.body?.subjectId === 'string' ? req.body.subjectId.trim() : '';
      const moduleId = typeof req.body?.moduleId === 'string' ? req.body.moduleId.trim() : '';
      const rawSubtopic = typeof req.body?.subtopic === 'string' ? req.body.subtopic.trim() : '';
      const isWholeUnit =
        !rawSubtopic ||
        rawSubtopic.toLowerCase() === 'whole unit' ||
        rawSubtopic.toLowerCase() === 'whole module';
      const subtopic = isWholeUnit ? null : rawSubtopic.slice(0, 100);

      if (!subjectId || !moduleId) {
        res.status(400).json({ error: 'Please select both a subject and a unit.' });
        return;
      }

      const mod = db
        .prepare('SELECT id, name FROM subject_modules WHERE id = ? AND user_id = ? AND subject_id = ?')
        .get(moduleId, userId, subjectId) as { id: string; name: string } | undefined;
      if (!mod) {
        res.status(404).json({ error: 'Unit not found for the selected subject.' });
        return;
      }

      const { notesContent, questionBankContent } = getModuleNotesAndQuestionBank(userId, subjectId, moduleId);
      if (!notesContent.trim() && !questionBankContent.trim()) {
        res.status(400).json({
          error: `Please upload Notes or a Question bank for "${mod.name}" first. Flashcards only use that unit's notes and question bank.`,
        });
        return;
      }

      const subjectName = findSubjectName(userId, subjectId) || 'Subject';
      const generated = await generateModuleFlashcards({
        subjectName,
        moduleName: mod.name,
        subtopic,
        notesContent,
        questionBankContent,
      });

      const subtopicLabel = subtopic || 'Whole unit';
      if (!generated.covered || !generated.cards || generated.cards.length === 0) {
        res.json({
          covered: false,
          coverageMessage:
            generated.coverageMessage ||
            `This unit's uploaded notes and question bank do not cover "${subtopicLabel}".`,
          subjectId,
          subjectName,
          moduleId,
          moduleName: mod.name,
          subtopic: subtopicLabel,
          cards: [],
          updatedAt: null,
        });
        return;
      }

      const resultId = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO module_study_results (
          id, user_id, subject_id, subject_name, module_id, module_name, subtopic,
          tool_type, score, total, mastery_count, payload_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'flashcards', 0, ?, 0, ?, ?)`
      ).run(
        resultId,
        userId,
        subjectId,
        subjectName,
        moduleId,
        mod.name,
        subtopicLabel,
        generated.cards.length,
        JSON.stringify({ cards: generated.cards }),
        now
      );

      res.status(201).json({
        covered: true,
        resultId,
        subjectId,
        subjectName,
        moduleId,
        moduleName: mod.name,
        subtopic: subtopicLabel,
        cards: generated.cards,
        updatedAt: now,
      });
    } catch (err) {
      console.error('[Unit Flashcards Error]', err);
      const status = err instanceof GeminiRequestError ? err.status : 500;
      const message = err instanceof Error ? err.message : 'Failed to generate unit flashcards.';
      res.status(status).json({ error: message });
    }
  });

  app.patch(
    '/api/study-tools/flashcards/:resultId/:cardId',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      ensureDatabaseReady();
      const userId = req.user!.id;
      const resultId = String(req.params.resultId || '');
      const cardId = String(req.params.cardId || '');
      const statusRaw = req.body?.status;
      if (statusRaw !== 'new' && statusRaw !== 'got_it' && statusRaw !== 'revise') {
        res.status(400).json({ error: 'Invalid flashcard status.' });
        return;
      }

      const row = db
        .prepare(
          `SELECT id, payload_json FROM module_study_results WHERE id = ? AND user_id = ? AND tool_type = 'flashcards'`
        )
        .get(resultId, userId) as { id: string; payload_json: string } | undefined;
      if (!row) {
        res.status(404).json({ error: 'Flashcard set not found.' });
        return;
      }

      const parsed = JSON.parse(row.payload_json) as { cards?: FlashcardItem[] };
      const cards = Array.isArray(parsed.cards) ? parsed.cards : [];
      const updatedCards = cards.map((c) => (c.id === cardId ? { ...c, status: statusRaw } : c));
      const masteryCount = updatedCards.filter((c) => c.status === 'got_it').length;

      db.prepare(
        `UPDATE module_study_results SET payload_json = ?, score = ?, mastery_count = ?, total = ? WHERE id = ? AND user_id = ?`
      ).run(JSON.stringify({ cards: updatedCards }), masteryCount, masteryCount, updatedCards.length, resultId, userId);

      res.json({ cards: updatedCards, masteryCount });
    }
  );

  app.post('/api/study-tools/mindmap', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      ensureDatabaseReady();
      const userId = req.user!.id;
      const subjectId = typeof req.body?.subjectId === 'string' ? req.body.subjectId.trim() : '';
      const moduleId = typeof req.body?.moduleId === 'string' ? req.body.moduleId.trim() : '';
      const rawSubtopic = typeof req.body?.subtopic === 'string' ? req.body.subtopic.trim() : '';
      const isWholeUnit =
        !rawSubtopic ||
        rawSubtopic.toLowerCase() === 'whole unit' ||
        rawSubtopic.toLowerCase() === 'whole module';
      const subtopic = isWholeUnit ? null : rawSubtopic.slice(0, 100);

      if (!subjectId || !moduleId) {
        res.status(400).json({ error: 'Please select both a subject and a unit.' });
        return;
      }

      const mod = db
        .prepare('SELECT id, name FROM subject_modules WHERE id = ? AND user_id = ? AND subject_id = ?')
        .get(moduleId, userId, subjectId) as { id: string; name: string } | undefined;
      if (!mod) {
        res.status(404).json({ error: 'Unit not found for the selected subject.' });
        return;
      }

      const { notesContent, questionBankContent } = getModuleNotesAndQuestionBank(userId, subjectId, moduleId);
      if (!notesContent.trim() && !questionBankContent.trim()) {
        res.status(400).json({
          error: `Please upload Notes or a Question bank for "${mod.name}" first. Mind maps only use that unit's notes and question bank.`,
        });
        return;
      }

      const subjectName = findSubjectName(userId, subjectId) || 'Subject';
      const generated = await generateModuleMindMap({
        subjectName,
        moduleName: mod.name,
        subtopic,
        notesContent,
        questionBankContent,
      });

      const subtopicLabel = subtopic || 'Whole unit';
      if (!generated.covered || !generated.tree) {
        res.json({
          covered: false,
          coverageMessage:
            generated.coverageMessage ||
            `This unit's uploaded notes and question bank do not cover "${subtopicLabel}".`,
          subjectId,
          subjectName,
          moduleId,
          moduleName: mod.name,
          subtopic: subtopicLabel,
          tree: null,
          createdAt: null,
        });
        return;
      }

      const resultId = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO module_study_results (
          id, user_id, subject_id, subject_name, module_id, module_name, subtopic,
          tool_type, score, total, mastery_count, payload_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'mindmap', NULL, NULL, NULL, ?, ?)`
      ).run(
        resultId,
        userId,
        subjectId,
        subjectName,
        moduleId,
        mod.name,
        subtopicLabel,
        JSON.stringify({ tree: generated.tree }),
        now
      );

      res.status(201).json({
        covered: true,
        resultId,
        subjectId,
        subjectName,
        moduleId,
        moduleName: mod.name,
        subtopic: subtopicLabel,
        tree: generated.tree,
        createdAt: now,
      });
    } catch (err) {
      console.error('[Unit Mind Map Error]', err);
      const status = err instanceof GeminiRequestError ? err.status : 500;
      const message = err instanceof Error ? err.message : 'Failed to generate unit mind map.';
      res.status(status).json({ error: message });
    }
  });

  app.get('/api/progress/modules', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    ensureDatabaseReady();
    const userId = req.user!.id;

    // 1. Quiz attempts tied to a subject & unit
    const quizRows = db
      .prepare(
        `SELECT a.id, q.subject_id, q.subject_name, q.module_id, q.module_name, q.subtopic,
                a.score, a.total, a.created_at
         FROM attempts a
         JOIN quizzes q ON q.id = a.quiz_id
         WHERE a.user_id = ? AND q.module_id IS NOT NULL AND q.subject_id IS NOT NULL
         ORDER BY a.created_at DESC
         LIMIT 60`
      )
      .all(userId) as Array<{
      id: string;
      subject_id: string;
      subject_name: string | null;
      module_id: string;
      module_name: string | null;
      subtopic: string | null;
      score: number;
      total: number;
      created_at: string;
    }>;

    // 2. Flashcard & Mind map study results tied to a subject & unit
    const toolRows = db
      .prepare(
        `SELECT id, subject_id, subject_name, module_id, module_name, subtopic, tool_type,
                score, total, mastery_count, created_at
         FROM module_study_results
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT 60`
      )
      .all(userId) as Array<{
      id: string;
      subject_id: string;
      subject_name: string;
      module_id: string;
      module_name: string;
      subtopic: string;
      tool_type: 'flashcards' | 'mindmap';
      score: number | null;
      total: number | null;
      mastery_count: number | null;
      created_at: string;
    }>;

    const entries: ModuleProgressEntry[] = [
      ...quizRows.map((q) => ({
        id: `quiz-${q.id}`,
        subjectId: q.subject_id,
        subjectName: q.subject_name || 'Subject',
        moduleId: q.module_id,
        moduleName: q.module_name || 'Unit',
        subtopic: q.subtopic === 'Whole module' ? 'Whole unit' : q.subtopic || 'Whole unit',
        toolType: 'quiz' as const,
        score: Number(q.score),
        total: Number(q.total),
        accuracy: q.total > 0 ? Math.round((q.score / q.total) * 100) : 0,
        masteryCount: null,
        createdAt: q.created_at,
      })),
      ...toolRows.map((t) => ({
        id: t.id,
        subjectId: t.subject_id,
        subjectName: t.subject_name,
        moduleId: t.module_id,
        moduleName: t.module_name,
        subtopic: t.subtopic === 'Whole module' ? 'Whole unit' : t.subtopic,
        toolType: t.tool_type,
        score: t.score !== null ? Number(t.score) : null,
        total: t.total !== null ? Number(t.total) : null,
        accuracy:
          t.tool_type === 'flashcards' && t.total && t.total > 0
            ? Math.round(((t.mastery_count ?? 0) / t.total) * 100)
            : null,
        masteryCount: t.mastery_count !== null ? Number(t.mastery_count) : null,
        createdAt: t.created_at,
      })),
    ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    res.json({ entries });
  });

  // ---------- 3. SKILL UP: PLACEMENT PRACTICE (EASY / MEDIUM / HARD, NON-REPEATING) ----------

  const PLACEMENT_SECONDS_PER_Q: Record<PlacementLevel, number> = {
    easy: 45,
    medium: 60,
    hard: 90,
  };

  app.get('/api/skills/placement/progress', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    ensureDatabaseReady();
    const rows = db
      .prepare(
        `SELECT id, skill_id, skill_title, level, score, total, accuracy, time_spent_seconds, created_at
         FROM placement_practice_results
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT 100`
      )
      .all(req.user!.id) as Array<{
      id: string;
      skill_id: string;
      skill_title: string;
      level: PlacementLevel;
      score: number;
      total: number;
      accuracy: number;
      time_spent_seconds: number;
      created_at: string;
    }>;

    const entries: PlacementPracticeResult[] = rows.map((r) => ({
      id: r.id,
      skillId: r.skill_id,
      skillTitle: r.skill_title,
      level: r.level,
      score: Number(r.score),
      total: Number(r.total),
      accuracy: Number(r.accuracy),
      timeSpentSeconds: Number(r.time_spent_seconds || 0),
      createdAt: r.created_at,
    }));

    const summaryMap = new Map<string, PlacementSkillLevelSummary>();
    for (const e of entries) {
      const key = `${e.skillId}::${e.level}`;
      const existing = summaryMap.get(key);
      if (!existing) {
        summaryMap.set(key, {
          skillId: e.skillId,
          skillTitle: e.skillTitle,
          level: e.level,
          attempts: 1,
          bestScore: e.score,
          bestAccuracy: e.accuracy,
          total: e.total,
          lastAttemptAt: e.createdAt,
        });
      } else {
        existing.attempts += 1;
        if (e.accuracy > existing.bestAccuracy || (e.accuracy === existing.bestAccuracy && e.score > existing.bestScore)) {
          existing.bestScore = e.score;
          existing.bestAccuracy = e.accuracy;
          existing.total = e.total;
        }
        if (e.createdAt > existing.lastAttemptAt) {
          existing.lastAttemptAt = e.createdAt;
        }
      }
    }

    const levelOrder: Record<PlacementLevel, number> = { easy: 0, medium: 1, hard: 2 };
    const bySkillLevel = Array.from(summaryMap.values()).sort((a, b) => {
      const byName = a.skillTitle.localeCompare(b.skillTitle);
      if (byName !== 0) return byName;
      return levelOrder[a.level] - levelOrder[b.level];
    });

    res.json({ entries, bySkillLevel });
  });

  app.post('/api/skills/:skillId/placement/start', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      ensureDatabaseReady();
      const track = SKILL_TRACKS.find((t) => t.id === req.params.skillId);
      if (!track) {
        res.status(404).json({ error: 'Skill track not found.' });
        return;
      }

      const rawLevel = String(req.body?.level || '').toLowerCase();
      if (rawLevel !== 'easy' && rawLevel !== 'medium' && rawLevel !== 'hard') {
        res.status(400).json({ error: 'Choose Easy, Medium, or Hard level.' });
        return;
      }
      const level = rawLevel as PlacementLevel;

      // Load all previously answered question hashes & recent stems for this user + skill
      const historyRows = db
        .prepare(
          `SELECT question_hash, question_stem
           FROM placement_question_history
           WHERE user_id = ? AND skill_id = ?
           ORDER BY answered_at DESC`
        )
        .all(req.user!.id, track.id) as Array<{ question_hash: string; question_stem: string }>;

      const excludedHashes = new Set<string>();
      const excludedQuestions: string[] = [];
      for (const h of historyRows) {
        excludedHashes.add(h.question_hash);
        if (h.question_stem && excludedQuestions.length < 60) {
          excludedQuestions.push(h.question_stem);
        }
      }

      const questions = await generateSkillPlacementQuiz({
        skillId: track.id,
        skillTitle: track.title,
        tagline: track.tagline,
        level,
        questionCount: 10,
        excludedQuestions,
        excludedHashes,
      });

      const sessionId = crypto.randomUUID();
      const secondsPerQuestion = PLACEMENT_SECONDS_PER_Q[level];
      const now = new Date().toISOString();

      db.prepare(
        `INSERT INTO placement_practice_sessions (
          id, user_id, skill_id, level, seconds_per_question, questions_json, answers_json, started_at
        ) VALUES (?, ?, ?, ?, ?, ?, '{}', ?)`
      ).run(sessionId, req.user!.id, track.id, level, secondsPerQuestion, JSON.stringify(questions), now);

      res.status(201).json({
        session: {
          sessionId,
          skillId: track.id,
          skillTitle: track.title,
          level,
          secondsPerQuestion,
          questions: questions.map((q) => ({
            id: q.id,
            topic: q.topic,
            level,
            question: q.question,
            ...(q.codeSnippet ? { codeSnippet: q.codeSnippet } : {}),
            options: q.options,
          })),
        },
      });
    } catch (err) {
      console.error('[Placement Practice Start Error]', err);
      const status = err instanceof GeminiRequestError ? err.status : 500;
      const message = err instanceof Error ? err.message : 'Failed to start Placement Practice quiz.';
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/skills/:skillId/placement/answer', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    ensureDatabaseReady();
    const track = SKILL_TRACKS.find((t) => t.id === req.params.skillId);
    if (!track) {
      res.status(404).json({ error: 'Skill track not found.' });
      return;
    }

    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : '';
    const questionIndex = Number(req.body?.questionIndex);
    const timedOut = Boolean(req.body?.timedOut);
    const rawSelected = Number(req.body?.selectedIndex);

    if (!sessionId || !Number.isInteger(questionIndex) || questionIndex < 0) {
      res.status(400).json({ error: 'Session ID and valid question index are required.' });
      return;
    }

    const row = db
      .prepare(
        `SELECT id, level, questions_json, answers_json, completed_at
         FROM placement_practice_sessions
         WHERE id = ? AND user_id = ? AND skill_id = ?`
      )
      .get(sessionId, req.user!.id, track.id) as
      | {
          id: string;
          level: PlacementLevel;
          questions_json: string;
          answers_json: string;
          completed_at: string | null;
        }
      | undefined;

    if (!row) {
      res.status(404).json({ error: 'Placement Practice session not found.' });
      return;
    }

    const questions = JSON.parse(row.questions_json) as PlacementQuestionItem[];
    if (questionIndex >= questions.length) {
      res.status(400).json({ error: 'Question index out of range.' });
      return;
    }

    const answersMap = JSON.parse(row.answers_json || '{}') as Record<
      string,
      { selectedIndex: number; timedOut: boolean; isCorrect: boolean }
    >;

    const q = questions[questionIndex];
    const existing = answersMap[String(questionIndex)];
    const selectedIndex = existing
      ? existing.selectedIndex
      : !timedOut && Number.isInteger(rawSelected) && rawSelected >= 0 && rawSelected <= 3
      ? rawSelected
      : -1;
    const isTimedOut = existing ? existing.timedOut : timedOut || selectedIndex === -1;
    const isCorrect = existing ? existing.isCorrect : !isTimedOut && selectedIndex === q.correctIndex;

    if (!existing) {
      const now = new Date().toISOString();
      answersMap[String(questionIndex)] = { selectedIndex, timedOut: isTimedOut, isCorrect };
      const fingerprint = q.codeSnippet ? `${q.question}\n${q.codeSnippet}` : q.question;
      const hashFull = hashPlacementQuestion(fingerprint);
      const hashText = hashPlacementQuestion(q.question);

      const tx = db.transaction(() => {
        db.prepare(
          'UPDATE placement_practice_sessions SET answers_json = ? WHERE id = ? AND user_id = ?'
        ).run(JSON.stringify(answersMap), row.id, req.user!.id);

        const insertHistory = db.prepare(
          `INSERT OR IGNORE INTO placement_question_history (
            id, user_id, skill_id, question_hash, question_stem, level, answered_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`
        );
        insertHistory.run(crypto.randomUUID(), req.user!.id, track.id, hashFull, q.question.slice(0, 200), row.level, now);
        if (hashText !== hashFull) {
          insertHistory.run(crypto.randomUUID(), req.user!.id, track.id, hashText, q.question.slice(0, 200), row.level, now);
        }
      });
      tx.immediate();
    }

    const check: PlacementAnswerCheck = {
      id: q.id,
      topic: q.topic,
      question: q.question,
      ...(q.codeSnippet ? { codeSnippet: q.codeSnippet } : {}),
      options: q.options,
      selectedIndex,
      correctIndex: q.correctIndex,
      isCorrect,
      timedOut: isTimedOut,
      explanation: q.explanation,
    };
    res.json({ check });
  });

  app.post('/api/skills/:skillId/placement/complete', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    ensureDatabaseReady();
    const track = SKILL_TRACKS.find((t) => t.id === req.params.skillId);
    if (!track) {
      res.status(404).json({ error: 'Skill track not found.' });
      return;
    }

    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : '';
    const timeSpentRaw = Number(req.body?.timeSpentSeconds);
    const timeSpentSeconds = Number.isFinite(timeSpentRaw) && timeSpentRaw >= 0 ? Math.min(7200, Math.round(timeSpentRaw)) : 0;

    if (!sessionId) {
      res.status(400).json({ error: 'Session ID is required.' });
      return;
    }

    const row = db
      .prepare(
        `SELECT id, level, questions_json, answers_json, completed_at
         FROM placement_practice_sessions
         WHERE id = ? AND user_id = ? AND skill_id = ?`
      )
      .get(sessionId, req.user!.id, track.id) as
      | {
          id: string;
          level: PlacementLevel;
          questions_json: string;
          answers_json: string;
          completed_at: string | null;
        }
      | undefined;

    if (!row) {
      res.status(404).json({ error: 'Placement Practice session not found.' });
      return;
    }

    const questions = JSON.parse(row.questions_json) as PlacementQuestionItem[];
    const answersMap = JSON.parse(row.answers_json || '{}') as Record<
      string,
      { selectedIndex: number; timedOut: boolean; isCorrect: boolean }
    >;

    let score = 0;
    const answers: PlacementAnswerCheck[] = questions.map((q, i) => {
      const a = answersMap[String(i)];
      const selectedIndex = a ? a.selectedIndex : -1;
      const timedOut = a ? a.timedOut : true;
      const isCorrect = a ? a.isCorrect : false;
      if (isCorrect) score++;
      return {
        id: q.id,
        topic: q.topic,
        question: q.question,
        ...(q.codeSnippet ? { codeSnippet: q.codeSnippet } : {}),
        options: q.options,
        selectedIndex,
        correctIndex: q.correctIndex,
        isCorrect,
        timedOut,
        explanation: q.explanation,
      };
    });

    const total = questions.length;
    const accuracy = total > 0 ? Math.round((score / total) * 100) : 0;
    const now = new Date().toISOString();
    const resultId = row.id;

    const tx = db.transaction(() => {
      if (!row.completed_at) {
        db.prepare(
          'UPDATE placement_practice_sessions SET completed_at = ? WHERE id = ? AND user_id = ?'
        ).run(now, row.id, req.user!.id);

        db.prepare(
          `INSERT INTO placement_practice_results (
            id, user_id, skill_id, skill_title, level, score, total, accuracy, time_spent_seconds, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(resultId, req.user!.id, track.id, track.title, row.level, score, total, accuracy, timeSpentSeconds, now);
      }
    });
    tx.immediate();

    const savedRow = db
      .prepare(
        `SELECT id, skill_id, skill_title, level, score, total, accuracy, time_spent_seconds, created_at
         FROM placement_practice_results
         WHERE id = ? AND user_id = ?`
      )
      .get(resultId, req.user!.id) as {
      id: string;
      skill_id: string;
      skill_title: string;
      level: PlacementLevel;
      score: number;
      total: number;
      accuracy: number;
      time_spent_seconds: number;
      created_at: string;
    };

    const result: PlacementPracticeResult = {
      id: savedRow.id,
      skillId: savedRow.skill_id,
      skillTitle: savedRow.skill_title,
      level: savedRow.level,
      score: Number(savedRow.score),
      total: Number(savedRow.total),
      accuracy: Number(savedRow.accuracy),
      timeSpentSeconds: Number(savedRow.time_spent_seconds),
      createdAt: savedRow.created_at,
    };

    res.json({ result, answers });
  });

  app.get('/api/skills/:skillId/videos', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    const track = SKILL_TRACKS.find((t) => t.id === req.params.skillId);
    if (!track) {
      res.status(404).json({ error: 'Skill track not found.' });
      return;
    }

    const items = SKILL_WATCH_LINKS.filter((link) => link.skillId === track.id);
    const payload: SkillWatchResponse = {
      skillId: track.id,
      items,
    };
    res.json(payload);
  });

  app.get('/api/skills/:skillId/certifications', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    ensureDatabaseReady();
    const skillId = String(req.params.skillId || '').trim();

    const curatedRows = db
      .prepare(
        `SELECT id, skill_id, provider, title, official_url, level, pricing_tier, created_at
         FROM official_certifications_catalog
         WHERE skill_id = ?
         ORDER BY CASE pricing_tier WHEN 'free' THEN 0 ELSE 1 END, rowid ASC`
      )
      .all(skillId) as Array<{
      id: string;
      skill_id: string;
      provider: ApprovedCertProvider;
      title: string;
      official_url: string;
      level: SkillLevel;
      pricing_tier: 'free' | 'paid';
      created_at: string;
    }>;

    const userRows = db
      .prepare(
        `SELECT id, skill_id, provider, title, official_url, level, pricing_tier, cost_note, created_at
         FROM skill_certifications
         WHERE skill_id = ? AND created_by = ?
         ORDER BY created_at DESC`
      )
      .all(skillId, req.user!.id) as Array<{
      id: string;
      skill_id: string;
      provider: ApprovedCertProvider;
      title: string;
      official_url: string;
      level: SkillLevel;
      pricing_tier: 'free' | 'paid' | null;
      cost_note: string | null;
      created_at: string;
    }>;

    const curated: SkillCertification[] = curatedRows.map((r) => ({
      id: r.id,
      skillId: r.skill_id,
      provider: r.provider,
      title: r.title,
      officialUrl: r.official_url,
      level: r.level,
      pricingTier: r.pricing_tier === 'free' ? 'free' : 'paid',
      linkType: CURATED_CERT_LINK_TYPE.get(r.id) || 'direct',
      isCurated: true,
      costNote: null,
      createdAt: r.created_at,
    }));

    const userAdded: SkillCertification[] = userRows.map((r) => ({
      id: r.id,
      skillId: r.skill_id,
      provider: r.provider,
      title: r.title,
      officialUrl: r.official_url,
      level: r.level,
      pricingTier: r.pricing_tier === 'free' ? 'free' : 'paid',
      isCurated: false,
      costNote: r.cost_note,
      createdAt: r.created_at,
    }));

    res.json({ certifications: [...curated, ...userAdded] });
  });

  app.post('/api/skills/:skillId/certifications', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    ensureDatabaseReady();
    const track = SKILL_TRACKS.find((t) => t.id === req.params.skillId);
    if (!track) {
      res.status(404).json({ error: 'Skill track not found.' });
      return;
    }

    const provider = typeof req.body?.provider === 'string' ? req.body.provider.trim() : '';
    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 140) : '';
    const officialUrlRaw = typeof req.body?.officialUrl === 'string' ? req.body.officialUrl.trim() : '';
    const levelRaw = req.body?.level;
    const level: SkillLevel =
      levelRaw === 'intermediate' || levelRaw === 'advanced' ? levelRaw : 'beginner';
    const pricingTierRaw = req.body?.pricingTier;
    const pricingTier: 'free' | 'paid' = pricingTierRaw === 'free' ? 'free' : 'paid';
    const costNoteRaw = typeof req.body?.costNote === 'string' ? req.body.costNote.trim().slice(0, 80) : '';

    if (!APPROVED_PROVIDER_SET.has(provider)) {
      res.status(400).json({
        error: `Provider must be one of the approved organisations: ${APPROVED_CERT_PROVIDERS.join(', ')}.`,
      });
      return;
    }
    if (title.length < 3) {
      res.status(400).json({ error: 'Please enter the official certification title.' });
      return;
    }
    const safeUrl = validateHttpsUrl(officialUrlRaw);
    if (!safeUrl) {
      res.status(400).json({ error: 'Please enter a valid official https:// link.' });
      return;
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO skill_certifications (id, skill_id, provider, title, official_url, level, pricing_tier, cost_note, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, track.id, provider, title, safeUrl, level, pricingTier, costNoteRaw || null, req.user!.id, now);

    const certification: SkillCertification = {
      id,
      skillId: track.id,
      provider: provider as ApprovedCertProvider,
      title,
      officialUrl: safeUrl,
      level,
      pricingTier,
      isCurated: false,
      costNote: costNoteRaw || null,
      createdAt: now,
    };

    res.status(201).json({ certification });
  });

  app.delete('/api/skills/certifications/:certId', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    ensureDatabaseReady();
    const certId = String(req.params.certId || '').trim();
    const result = db
      .prepare('DELETE FROM skill_certifications WHERE id = ? AND created_by = ?')
      .run(certId, req.user!.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Certification not found.' });
      return;
    }
    res.json({ ok: true });
  });
}
