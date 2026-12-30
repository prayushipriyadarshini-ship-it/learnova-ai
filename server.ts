import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { db, ensureDatabaseReady, type StoredQuizQuestion, type UserRow } from './server/db.ts';
import {
  getNormalizedNameForUpdate,
  requireFirebaseAuth,
  type AuthenticatedRequest,
} from './server/firebaseAuth.ts';
import {
  analyzeTextMaterial,
  answerDoubtFromMaterial,
  extractBinaryMaterial,
  extractSubjectsFromSyllabus,
  GeminiRequestError,
  generateFlashcardsFromMaterial,
  generateLearnAheadPlan,
  generateMindMapFromMaterial,
  generateProgressPlan,
  generateQuizFromMaterial,
  generateWeeklyChallengeQuiz,
  suggestSubjectsForCourse,
  type GeneratedProgressTopic,
} from './server/gemini.ts';
import {
  extractBearerToken,
  extractFromStoredFile,
  parseStoragePayload,
} from './server/storagePipeline.ts';
import { registerNewFeatureRoutes } from './server/newFeatures.ts';
import { isMedicalCourse, SKILL_TRACKS } from './src/shared/catalog.ts';
import type {
  CourseSpace,
  CourseSubject,
  DashboardData,
  DoubtMessage,
  FlashcardItem,
  FlashcardStatus,
  GradedQuestionResult,
  LeaderboardEntry,
  LeaderboardResponse,
  LearnerType,
  MaterialSourceType,
  MaterialSummary,
  MindMapNode,
  PracticeMode,
  ProgressPriority,
  ProgressResponse,
  ProgressTopic,
  QuizDifficulty,
  QuizSummary,
  RecentChallenge,
  SkillLevel,
  SkillTrackStatus,
  UserProfile,
  WeakTopicStat,
  WeeklyChallengeSummary,
} from './src/shared/types.ts';

const PORT = Number(process.env.PORT) || 3000;
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB (uploads go directly to Firebase Storage)
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const app = express();
app.set('trust proxy', 1);

app.use(express.json({ limit: '2mb' }));
app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (err && req.path.startsWith('/api')) {
    console.error('[API JSON Parse Error]', err);
    const anyErr = err as { status?: number; type?: string; message?: string };
    if (anyErr.type === 'entity.too.large') {
      res.status(413).json({ error: 'Request body is too large. Please upload files directly via Firebase Storage (max 100 MB).' });
      return;
    }
    res.status(anyErr.status && anyErr.status >= 400 ? anyErr.status : 400).json({
      error: 'Invalid JSON request body.',
    });
    return;
  }
  next(err);
});

// File upload configuration (in-memory, strictly validated)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
  },
});

const ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.txt',
  '.md',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
]);

function detectFileType(
  buffer: Buffer,
  mimeType: string,
  originalName: string
): { sourceType: MaterialSourceType; normalizedMime: string } | { error: string } {
  const ext = path.extname(originalName || '').toLowerCase();
  const mime = (mimeType || '').toLowerCase();

  if (!ALLOWED_EXTENSIONS.has(ext) && !['application/pdf', 'text/plain', 'text/markdown'].includes(mime) && !mime.startsWith('image/')) {
    return {
      error: 'Unsupported file type. Please upload a PDF, TXT, Markdown, PNG, JPG, WEBP, or GIF file.',
    };
  }

  // PDF magic bytes: %PDF
  const isPdfMagic =
    buffer.length >= 4 &&
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46;

  if (ext === '.pdf' || mime === 'application/pdf') {
    if (!isPdfMagic) {
      return { error: 'This file is not a valid PDF document or is damaged. Please upload a valid PDF.' };
    }
    const pdfLatin1 = buffer.toString('latin1');
    const isEncrypted =
      /\/Encrypt\s+\d+\s+\d+\s+R/.test(pdfLatin1) || /\/Encrypt\s*<</.test(pdfLatin1);
    if (isEncrypted) {
      return {
        error: 'This PDF is password-protected. Please remove the password and upload it again.',
      };
    }
    if (buffer.length < 100 || !pdfLatin1.includes('%%EOF')) {
      return {
        error: 'This PDF appears to be incomplete or damaged. Please re-export the PDF and try again.',
      };
    }
    return { sourceType: 'pdf', normalizedMime: 'application/pdf' };
  }

  // Image magic bytes
  const isPng =
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47;
  const isJpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isGif =
    buffer.length >= 6 &&
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38;
  const isWebp =
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP';

  if (mime.startsWith('image/') || ['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext)) {
    if (isPng) return { sourceType: 'image', normalizedMime: 'image/png' };
    if (isJpeg) return { sourceType: 'image', normalizedMime: 'image/jpeg' };
    if (isWebp) return { sourceType: 'image', normalizedMime: 'image/webp' };
    if (isGif) return { sourceType: 'image', normalizedMime: 'image/gif' };
    return { error: 'This image file is corrupted or unsupported. Please upload a PNG, JPG, WEBP, or GIF image.' };
  }

  if (ext === '.txt' || ext === '.md' || mime === 'text/plain' || mime === 'text/markdown') {
    // Reject obvious binary data disguised as .txt
    const sampleLen = Math.min(buffer.length, 4096);
    for (let i = 0; i < sampleLen; i++) {
      if (buffer[i] === 0) {
        return { error: 'This text file appears to contain binary data. Please upload plain text (.txt) notes.' };
      }
    }
    return { sourceType: 'txt', normalizedMime: 'text/plain' };
  }

  return {
    error: 'Unsupported file format. Gemini supports PDF, TXT, Markdown, PNG, JPG, WEBP, and GIF up to 100 MB.',
  };
}

function generateChallengeCode(): string {
  for (let attempt = 0; attempt < 25; attempt++) {
    let code = '';
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i++) {
      code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    }
    const existing = db.prepare('SELECT 1 FROM quizzes WHERE code = ?').get(code);
    if (!existing) return code;
  }
  return crypto.randomBytes(4).toString('hex').toUpperCase();
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function getCurrentWeekKey(): string {
  const now = new Date();
  const target = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((target.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${target.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function mapUser(row: UserRow, includePrivateEmail = true): UserProfile {
  const course = row.course || null;
  const learnerType: LearnerType = row.learner_type === 'college' ? 'college' : 'other';
  return {
    id: row.id,
    displayName: row.display_name,
    ...(includePrivateEmail ? { email: row.email || null } : {}),
    photoUrl: row.photo_url || null,
    learnerType,
    setupComplete: row.setup_complete === 1,
    course,
    branch: row.branch || null,
    semester: row.semester || null,
    isMedical: learnerType === 'college' && isMedicalCourse(course),
    points: row.points,
    rank: getUserRank(row.id),
    createdAt: row.created_at,
  };
}

function getCourseSpace(user: UserRow): CourseSpace | null {
  const row = db
    .prepare(
      'SELECT user_id, course, branch, semester, subjects_json, syllabus_filename, updated_at FROM course_spaces WHERE user_id = ?'
    )
    .get(user.id) as
    | {
        user_id: string;
        course: string;
        branch: string;
        semester: string;
        subjects_json: string;
        syllabus_filename: string | null;
        updated_at: string;
      }
    | undefined;

  if (!row) {
    if (!user.course) return null;
    return {
      course: user.course,
      branch: user.branch || 'General',
      semester: user.semester || 'Year 1 / Semester 1',
      subjects: [],
      syllabusFilename: null,
      updatedAt: null,
      isMedical: isMedicalCourse(user.course),
    };
  }

  let subjects: CourseSubject[] = [];
  try {
    const parsed = JSON.parse(row.subjects_json);
    if (Array.isArray(parsed)) subjects = parsed as CourseSubject[];
  } catch {
    subjects = [];
  }

  return {
    course: row.course,
    branch: row.branch,
    semester: row.semester,
    subjects,
    syllabusFilename: row.syllabus_filename,
    updatedAt: row.updated_at,
    isMedical: isMedicalCourse(row.course),
  };
}

function getUserMaterials(userId: string): MaterialSummary[] {
  const rows = db
    .prepare(
      `SELECT
        m.id,
        m.title,
        m.source_type,
        m.original_filename,
        m.file_size,
        m.summary,
        m.topics_json,
        m.created_at,
        m.content,
        (SELECT COUNT(*) FROM quizzes q WHERE q.material_id = m.id) AS quiz_count,
        (SELECT COUNT(*) FROM flashcard_sets f WHERE f.material_id = m.id AND f.user_id = m.user_id) AS has_flashcards,
        (SELECT COUNT(*) FROM mind_maps mm WHERE mm.material_id = m.id AND mm.user_id = m.user_id) AS has_mindmap
       FROM materials m
       WHERE m.user_id = ?
       ORDER BY m.created_at DESC`
    )
    .all(userId) as Array<{
    id: string;
    title: string;
    source_type: MaterialSourceType;
    original_filename: string | null;
    file_size: number;
    summary: string;
    topics_json: string;
    created_at: string;
    content: string;
    quiz_count: number;
    has_flashcards: number;
    has_mindmap: number;
  }>;

  return rows.map((r) => {
    let topics: string[] = [];
    try {
      const parsed = JSON.parse(r.topics_json);
      if (Array.isArray(parsed)) topics = parsed;
    } catch {
      topics = [];
    }
    return {
      id: r.id,
      title: r.title,
      sourceType: r.source_type,
      originalFilename: r.original_filename,
      fileSize: r.file_size,
      summary: r.summary,
      topics,
      createdAt: r.created_at,
      wordCount: countWords(r.content),
      quizCount: Number(r.quiz_count),
      hasFlashcards: r.has_flashcards > 0,
      hasMindMap: r.has_mindmap > 0,
    };
  });
}

function getUserWeakTopics(userId: string): WeakTopicStat[] {
  const rows = db
    .prepare(
      `SELECT
        tr.topic,
        SUM(tr.correct) AS correct_sum,
        SUM(tr.total) AS total_sum,
        COUNT(DISTINCT tr.attempt_id) AS attempts_count,
        GROUP_CONCAT(DISTINCT m.title) AS material_titles
       FROM topic_results tr
       LEFT JOIN materials m ON m.id = tr.material_id
       WHERE tr.user_id = ?
       GROUP BY LOWER(TRIM(tr.topic))
       ORDER BY (CAST(SUM(tr.correct) AS REAL) / MAX(SUM(tr.total), 1)) ASC, SUM(tr.total) DESC`
    )
    .all(userId) as Array<{
    topic: string;
    correct_sum: number;
    total_sum: number;
    attempts_count: number;
    material_titles: string | null;
  }>;

  return rows.map((r) => {
    const correct = Number(r.correct_sum);
    const total = Number(r.total_sum);
    const accuracy = total > 0 ? Math.round((correct / total) * 100) : 0;
    const materialTitles = r.material_titles
      ? r.material_titles.split(',').map((s) => s.trim()).filter(Boolean)
      : [];
    return {
      topic: r.topic,
      correct,
      total,
      accuracy,
      attemptsCount: Number(r.attempts_count),
      materialTitles,
    };
  });
}

function getUserQuizzes(userId: string): QuizSummary[] {
  const rows = db
    .prepare(
      `SELECT
        q.id,
        q.code,
        q.material_id,
        COALESCE(m.title, CASE WHEN q.is_weekly = 1 THEN 'Weekly Challenge' ELSE 'General Practice' END) AS material_title,
        q.title,
        q.difficulty,
        q.practice_mode,
        q.is_weekly,
        q.question_count,
        q.created_at,
        (SELECT COUNT(*) FROM attempts a WHERE a.quiz_id = q.id AND a.user_id = ?) AS my_attempts,
        (SELECT a.score FROM attempts a WHERE a.quiz_id = q.id AND a.user_id = ? AND a.is_first_attempt = 1 LIMIT 1) AS my_first_score
       FROM quizzes q
       LEFT JOIN materials m ON m.id = q.material_id
       WHERE q.user_id = ?
       ORDER BY q.created_at DESC`
    )
    .all(userId, userId, userId) as Array<{
    id: string;
    code: string;
    material_id: string | null;
    material_title: string;
    title: string;
    difficulty: QuizDifficulty;
    practice_mode: PracticeMode | null;
    is_weekly: number | null;
    question_count: number;
    created_at: string;
    my_attempts: number;
    my_first_score: number | null;
  }>;

  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    materialId: r.material_id,
    materialTitle: r.material_title,
    title: r.title,
    difficulty: r.difficulty,
    practiceMode: r.practice_mode || 'concept',
    questionCount: r.question_count,
    createdAt: r.created_at,
    attemptedByMe: r.my_attempts > 0,
    myFirstScore: r.my_first_score,
    myTotalAttempts: r.my_attempts,
    isWeekly: r.is_weekly === 1,
  }));
}

function computeRankedUsers(filter?: { branch?: string | null; learnerType?: LearnerType }) {
  const params: string[] = [];
  let where = 'WHERE u.points > 0';
  if (filter?.learnerType) {
    where += ' AND u.learner_type = ?';
    params.push(filter.learnerType);
  }
  if (filter?.branch) {
    where += ' AND LOWER(TRIM(COALESCE(u.branch, \'\'))) = LOWER(TRIM(?))';
    params.push(filter.branch);
  }

  const allRows = db
    .prepare(
      `SELECT
        u.id,
        u.display_name,
        u.branch,
        u.semester,
        u.points,
        u.created_at,
        (SELECT COUNT(DISTINCT a.quiz_id) FROM attempts a WHERE a.user_id = u.id AND a.is_first_attempt = 1) AS quizzes_completed,
        (SELECT COALESCE(SUM(a.score), 0) FROM attempts a WHERE a.user_id = u.id AND a.is_first_attempt = 1) AS total_correct,
        (SELECT COALESCE(SUM(a.total), 0) FROM attempts a WHERE a.user_id = u.id AND a.is_first_attempt = 1) AS total_questions
       FROM users u
       ${where}
       ORDER BY u.points DESC, u.created_at ASC`
    )
    .all(...params) as Array<{
    id: string;
    display_name: string;
    branch: string | null;
    semester: string | null;
    points: number;
    created_at: string;
    quizzes_completed: number;
    total_correct: number;
    total_questions: number;
  }>;

  let currentRank = 0;
  let lastPoints: number | null = null;

  return allRows.map((row, idx) => {
    const pts = Number(row.points);
    if (lastPoints === null || pts < lastPoints) {
      currentRank = idx + 1;
      lastPoints = pts;
    }
    return {
      ...row,
      rank: currentRank,
      points: pts,
    };
  });
}

function getUserRank(userId: string): number | null {
  const ranked = computeRankedUsers();
  const match = ranked.find((r) => r.id === userId);
  return match ? match.rank : null;
}

function buildDashboardData(user: UserRow): DashboardData {
  const materials = getUserMaterials(user.id);
  const weakTopics = getUserWeakTopics(user.id);
  const recentQuizzes = getUserQuizzes(user.id).slice(0, 6);

  const attemptAgg = db
    .prepare(
      `SELECT
        COUNT(DISTINCT quiz_id) AS quizzes_completed,
        COALESCE(SUM(score), 0) AS total_correct,
        COALESCE(SUM(total), 0) AS total_questions
       FROM attempts
       WHERE user_id = ? AND is_first_attempt = 1`
    )
    .get(user.id) as {
    quizzes_completed: number;
    total_correct: number;
    total_questions: number;
  };

  const flashcardRows = db
    .prepare('SELECT cards_json FROM flashcard_sets WHERE user_id = ?')
    .all(user.id) as Array<{ cards_json: string }>;

  let flashcardsMastered = 0;
  let flashcardsTotal = 0;
  for (const row of flashcardRows) {
    try {
      const cards = JSON.parse(row.cards_json) as FlashcardItem[];
      flashcardsTotal += cards.length;
      flashcardsMastered += cards.filter((c) => c.status === 'got_it').length;
    } catch {
      // ignore corrupted set
    }
  }

  const avgAccuracy =
    attemptAgg.total_questions > 0
      ? Math.round((attemptAgg.total_correct / attemptAgg.total_questions) * 100)
      : 0;

  return {
    user: mapUser(user),
    stats: {
      materialsCount: materials.length,
      points: user.points,
      quizzesCompleted: Number(attemptAgg.quizzes_completed),
      averageAccuracy: avgAccuracy,
      flashcardsMastered,
      flashcardsTotal,
      rank: getUserRank(user.id),
    },
    recentMaterials: materials.slice(0, 5),
    weakTopics: weakTopics.slice(0, 5),
    recentQuizzes,
  };
}

// ---------- AUTH & PROFILE ROUTES (FIREBASE ID TOKEN VERIFIED) ----------

function refreshUserRow(userId: string): UserRow {
  return db
    .prepare(
      `SELECT id, firebase_uid, display_name, normalized_name, email, photo_url,
              learner_type, setup_complete, course, branch, semester, points, created_at
       FROM users WHERE id = ?`
    )
    .get(userId) as UserRow;
}

app.get('/api/auth/me', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json(buildDashboardData(refreshUserRow(req.user!.id)));
});

app.get('/api/dashboard', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json(buildDashboardData(refreshUserRow(req.user!.id)));
});

app.get('/api/profile', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = refreshUserRow(req.user!.id);
  res.json({
    user: mapUser(user, true),
    courseSpace: getCourseSpace(user),
  });
});

app.put('/api/profile', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  ensureDatabaseReady();
  const userId = req.user!.id;
  const current = refreshUserRow(userId);

  const rawNickname =
    typeof req.body?.displayName === 'string' ? req.body.displayName : current.display_name;
  const displayName = rawNickname.replace(/\s+/g, ' ').trim();
  if (displayName.length < 2 || displayName.length > 40) {
    res.status(400).json({ error: 'Nickname must be between 2 and 40 characters.' });
    return;
  }

  const learnerType: LearnerType = req.body?.learnerType === 'college' ? 'college' : 'other';
  const setupComplete =
    typeof req.body?.setupComplete === 'boolean' ? (req.body.setupComplete ? 1 : 0) : 1;

  let course: string | null = current.course;
  let branch: string | null = current.branch;
  let semester: string | null = current.semester;

  if (learnerType === 'college') {
    course = typeof req.body?.course === 'string' ? req.body.course.trim().slice(0, 80) : current.course;
    branch = typeof req.body?.branch === 'string' ? req.body.branch.trim().slice(0, 80) : current.branch;
    semester =
      typeof req.body?.semester === 'string' ? req.body.semester.trim().slice(0, 60) : current.semester;

    if (!course) {
      res.status(400).json({ error: 'Please choose or enter your course.' });
      return;
    }
    if (!branch) {
      branch = 'General';
    }
    if (!semester) {
      semester = 'Year 1 / Semester 1';
    }
  } else {
    course = null;
    branch = null;
    semester = null;
  }

  const normalizedName = getNormalizedNameForUpdate(userId, displayName);
  db.prepare(
    `UPDATE users
     SET display_name = ?, normalized_name = ?, learner_type = ?, setup_complete = ?,
         course = ?, branch = ?, semester = ?
     WHERE id = ?`
  ).run(displayName, normalizedName, learnerType, setupComplete, course, branch, semester, userId);

  if (learnerType === 'college' && course && branch && semester) {
    const existingSpace = db
      .prepare('SELECT subjects_json, syllabus_filename FROM course_spaces WHERE user_id = ?')
      .get(userId) as { subjects_json: string; syllabus_filename: string | null } | undefined;
    const now = new Date().toISOString();
    const subjectsJson = Array.isArray(req.body?.subjects)
      ? JSON.stringify(
          (req.body.subjects as CourseSubject[]).slice(0, 14).map((s) => ({
            id: String(s.id || crypto.randomUUID()),
            name: String(s.name || '').trim().slice(0, 75),
            source: s.source === 'syllabus' || s.source === 'manual' ? s.source : 'ai-suggested',
            focusArea: s.focusArea ? String(s.focusArea).trim().slice(0, 140) : undefined,
          })).filter((s) => s.name.length > 0)
        )
      : existingSpace?.subjects_json || '[]';

    db.prepare(
      `INSERT INTO course_spaces (user_id, course, branch, semester, subjects_json, syllabus_filename, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         course = excluded.course,
         branch = excluded.branch,
         semester = excluded.semester,
         subjects_json = excluded.subjects_json,
         updated_at = excluded.updated_at`
    ).run(userId, course, branch, semester, subjectsJson, existingSpace?.syllabus_filename ?? null, now);
  }

  const updated = refreshUserRow(userId);
  res.json({
    user: mapUser(updated, true),
    courseSpace: getCourseSpace(updated),
    dashboard: buildDashboardData(updated),
  });
});

// ---------- COLLEGE COURSE SPACES ----------

app.get('/api/course', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = refreshUserRow(req.user!.id);
  res.json({ courseSpace: getCourseSpace(user) });
});

app.put('/api/course', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = refreshUserRow(req.user!.id);
  const course = typeof req.body?.course === 'string' && req.body.course.trim()
    ? req.body.course.trim().slice(0, 80)
    : user.course || 'General';
  const branch = typeof req.body?.branch === 'string' && req.body.branch.trim()
    ? req.body.branch.trim().slice(0, 80)
    : user.branch || 'General';
  const semester = typeof req.body?.semester === 'string' && req.body.semester.trim()
    ? req.body.semester.trim().slice(0, 60)
    : user.semester || 'Year 1 / Semester 1';

  const rawSubjects = Array.isArray(req.body?.subjects) ? req.body.subjects : [];
  const cleanSubjects: CourseSubject[] = rawSubjects
    .map((s: Partial<CourseSubject>) => ({
      id: typeof s.id === 'string' && s.id.trim() ? s.id.trim() : crypto.randomUUID(),
      name: String(s.name || '').trim().slice(0, 75),
      source:
        s.source === 'syllabus' || s.source === 'ai-suggested' ? s.source : 'manual',
      focusArea: s.focusArea ? String(s.focusArea).trim().slice(0, 140) : undefined,
    }))
    .filter((s: CourseSubject) => s.name.length > 0)
    .slice(0, 16);

  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO course_spaces (user_id, course, branch, semester, subjects_json, syllabus_filename, updated_at)
     VALUES (?, ?, ?, ?, ?, NULL, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       course = excluded.course,
       branch = excluded.branch,
       semester = excluded.semester,
       subjects_json = excluded.subjects_json,
       updated_at = excluded.updated_at`
  ).run(user.id, course, branch, semester, JSON.stringify(cleanSubjects), now);

  db.prepare(
    'UPDATE users SET course = ?, branch = ?, semester = ?, learner_type = ? WHERE id = ?'
  ).run(course, branch, semester, 'college', user.id);

  res.json({ courseSpace: getCourseSpace(refreshUserRow(user.id)) });
});

app.post('/api/course/suggest', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = refreshUserRow(req.user!.id);
    const course =
      typeof req.body?.course === 'string' && req.body.course.trim()
        ? req.body.course.trim()
        : user.course || '';
    const branch =
      typeof req.body?.branch === 'string' && req.body.branch.trim()
        ? req.body.branch.trim()
        : user.branch || 'General';
    const semester =
      typeof req.body?.semester === 'string' && req.body.semester.trim()
        ? req.body.semester.trim()
        : user.semester || 'Year 1 / Semester 1';

    if (!course) {
      res.status(400).json({ error: 'Please select or enter your course first.' });
      return;
    }

    const suggestions = await suggestSubjectsForCourse({ course, branch, semester });
    const subjects: CourseSubject[] = suggestions.map((s) => ({
      id: crypto.randomUUID(),
      name: s.name,
      source: 'ai-suggested',
      focusArea: s.focusArea,
    }));

    const save = req.body?.save !== false;
    if (save) {
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO course_spaces (user_id, course, branch, semester, subjects_json, syllabus_filename, updated_at)
         VALUES (?, ?, ?, ?, ?, NULL, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           course = excluded.course,
           branch = excluded.branch,
           semester = excluded.semester,
           subjects_json = excluded.subjects_json,
           updated_at = excluded.updated_at`
      ).run(user.id, course, branch, semester, JSON.stringify(subjects), now);
    }

    res.json({
      subjects,
      courseSpace: save ? getCourseSpace(refreshUserRow(user.id)) : null,
    });
  } catch (err) {
    console.error('[Course Suggest Error]', err);
    const status = err instanceof GeminiRequestError ? err.status : 500;
    const message = err instanceof Error ? err.message : 'Failed to suggest subjects.';
    res.status(status).json({ error: message });
  }
});

app.post(
  '/api/course/syllabus',
  requireFirebaseAuth,
  (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.is('multipart/form-data')) {
      next();
      return;
    }
    upload.single('file')(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({ error: 'Syllabus file is too large. Max size is 100 MB.' });
          return;
        }
        res.status(400).json({ error: `Upload error: ${err.message}` });
        return;
      }
      if (err) {
        res.status(400).json({ error: 'Failed to read syllabus file.' });
        return;
      }
      next();
    });
  },
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = refreshUserRow(req.user!.id);
      const semesterHint =
        typeof req.body?.semester === 'string' && req.body.semester.trim()
          ? req.body.semester.trim()
          : user.semester || undefined;

      let originalName = 'syllabus';
      let extracted: Array<{ name: string; focusArea: string }>;

      const storagePayload = parseStoragePayload(req.body);
      if (storagePayload) {
        const idToken = extractBearerToken(req.headers.authorization);
        const firebaseUid = req.user!.firebase_uid;
        if (!idToken || !firebaseUid) {
          res.status(401).json({ error: 'Please sign in with Google to continue.' });
          return;
        }
        originalName = storagePayload.filename;
        const processed = await extractFromStoredFile({
          storage: storagePayload,
          idToken,
          expectedFirebaseUid: firebaseUid,
          titleHint: 'Course syllabus',
        });
        extracted = await extractSubjectsFromSyllabus({
          text: processed.content,
          semesterHint,
        });
      } else if (req.file) {
        originalName = path.basename(req.file.originalname || 'syllabus').slice(0, 160);
        const detected = detectFileType(req.file.buffer, req.file.mimetype, originalName);
        if ('error' in detected) {
          res.status(400).json({ error: detected.error });
          return;
        }
        extracted =
          detected.sourceType === 'txt'
            ? await extractSubjectsFromSyllabus({
                text: req.file.buffer.toString('utf8'),
                semesterHint,
              })
            : await extractSubjectsFromSyllabus({
                buffer: req.file.buffer,
                mimeType: detected.normalizedMime,
                filename: originalName,
                isPdf: detected.sourceType === 'pdf',
                semesterHint,
              });
      } else {
        res.status(400).json({ error: 'Please choose a PDF, TXT, Markdown, or image syllabus file (max 100 MB).' });
        return;
      }

      const subjects: CourseSubject[] = extracted.map((s) => ({
        id: crypto.randomUUID(),
        name: s.name,
        source: 'syllabus',
        focusArea: s.focusArea,
      }));

      const course =
        typeof req.body?.course === 'string' && req.body.course.trim()
          ? req.body.course.trim()
          : user.course || 'General';
      const branch =
        typeof req.body?.branch === 'string' && req.body.branch.trim()
          ? req.body.branch.trim()
          : user.branch || 'General';
      const semester = semesterHint || 'Year 1 / Semester 1';
      const now = new Date().toISOString();

      db.prepare(
        `INSERT INTO course_spaces (user_id, course, branch, semester, subjects_json, syllabus_filename, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           course = excluded.course,
           branch = excluded.branch,
           semester = excluded.semester,
           subjects_json = excluded.subjects_json,
           syllabus_filename = excluded.syllabus_filename,
           updated_at = excluded.updated_at`
      ).run(user.id, course, branch, semester, JSON.stringify(subjects), originalName, now);

      res.json({
        subjects,
        courseSpace: getCourseSpace(refreshUserRow(user.id)),
      });
    } catch (err) {
      console.error('[Syllabus Upload Error]', err);
      const status = err instanceof GeminiRequestError ? err.status : 500;
      const message = err instanceof Error ? err.message : 'Failed to extract syllabus subjects.';
      res.status(status).json({ error: message });
    }
  }
);

// ---------- SKILL UP (OPEN TO EVERY BRANCH) ----------

app.get('/api/skills', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  const resultRows = db
    .prepare(
      `SELECT skill_id, level, score, total, accuracy, created_at
       FROM placement_practice_results
       WHERE user_id = ?
       ORDER BY created_at DESC`
    )
    .all(req.user!.id) as Array<{
    skill_id: string;
    level: 'easy' | 'medium' | 'hard';
    score: number;
    total: number;
    accuracy: number;
    created_at: string;
  }>;

  const statsMap = new Map<
    string,
    Partial<Record<'easy' | 'medium' | 'hard', { bestScore: number; total: number; accuracy: number; attempts: number; lastAttemptAt: string }>>
  >();
  const lastUpdatedMap = new Map<string, string>();

  for (const r of resultRows) {
    if (!lastUpdatedMap.has(r.skill_id)) {
      lastUpdatedMap.set(r.skill_id, r.created_at);
    }
    if (!statsMap.has(r.skill_id)) statsMap.set(r.skill_id, {});
    const bucket = statsMap.get(r.skill_id)!;
    const prev = bucket[r.level];
    if (!prev) {
      bucket[r.level] = {
        bestScore: Number(r.score),
        total: Number(r.total),
        accuracy: Number(r.accuracy),
        attempts: 1,
        lastAttemptAt: r.created_at,
      };
    } else {
      prev.attempts += 1;
      if (Number(r.accuracy) > prev.accuracy || (Number(r.accuracy) === prev.accuracy && Number(r.score) > prev.bestScore)) {
        prev.bestScore = Number(r.score);
        prev.total = Number(r.total);
        prev.accuracy = Number(r.accuracy);
      }
      if (r.created_at > prev.lastAttemptAt) prev.lastAttemptAt = r.created_at;
    }
  }

  const ACCENT_HEX: Record<string, string> = {
    cobalt: '#2b3cff',
    emerald: '#00a878',
    raspberry: '#e8366f',
    tangerine: '#ff6a2b',
  };

  const tracks: SkillTrackStatus[] = SKILL_TRACKS.map((track) => ({
    id: track.id,
    categoryId: track.categoryId,
    title: track.title,
    tagline: track.tagline,
    color: ACCENT_HEX[track.accent] ?? '#2b3cff',
    milestones: [
      { level: 'beginner' as SkillLevel, title: 'Beginner Foundations', goals: track.levels.beginner },
      { level: 'intermediate' as SkillLevel, title: 'Intermediate Fluency', goals: track.levels.intermediate },
      { level: 'advanced' as SkillLevel, title: 'Advanced Mastery', goals: track.levels.advanced },
    ],
    placementStats: statsMap.get(track.id) ?? {},
    updatedAt: lastUpdatedMap.get(track.id) ?? null,
  }));

  res.json({ tracks });
});

// ---------- LEARN AHEAD (NEVER BLOCKING) ----------

app.post('/api/learn-ahead/plan', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = refreshUserRow(req.user!.id);
    const targetSemester =
      typeof req.body?.targetSemester === 'string' ? req.body.targetSemester.trim().slice(0, 60) : '';
    if (!targetSemester) {
      res.status(400).json({ error: 'Please select a later semester to explore.' });
      return;
    }

    const space = getCourseSpace(user);
    const generated = await generateLearnAheadPlan({
      course: user.course || 'College Program',
      branch: user.branch || 'General',
      currentSemester: user.semester || 'Current Semester',
      targetSemester,
      subjects: space?.subjects.map((s) => s.name) || [],
      isMedical: isMedicalCourse(user.course),
    });

    const now = new Date().toISOString();
    const quizCode = generateChallengeCode();
    const quizId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO quizzes (
        id, code, material_id, user_id, title, difficulty, practice_mode,
        branch, semester, is_weekly, is_readiness, question_count, questions_json, created_at
      ) VALUES (?, ?, NULL, ?, ?, 'medium', 'concept', ?, ?, 0, 1, ?, ?, ?)`
    ).run(
      quizId,
      quizCode,
      user.id,
      `${targetSemester} Readiness Check`,
      user.branch || 'General',
      targetSemester,
      generated.readinessQuiz.length,
      JSON.stringify(generated.readinessQuiz),
      now
    );

    const existingRecord = db
      .prepare('SELECT score, total, readiness_label, updated_at FROM readiness_records WHERE user_id = ? AND target_semester = ?')
      .get(user.id, targetSemester) as
      | { score: number; total: number; readiness_label: string; updated_at: string }
      | undefined;

    const publicQuiz = generated.readinessQuiz.map((q) => ({
      id: q.id,
      topic: q.topic,
      question: q.question,
      options: q.options,
    }));

    res.json({
      plan: {
        targetSemester,
        overview: generated.overview,
        prerequisites: generated.prerequisites,
        coreTopics: generated.coreTopics,
        starterTip: generated.starterTip,
        readinessQuiz: publicQuiz,
        readinessQuizCode: quizCode,
        readinessResult: existingRecord
          ? {
              score: Number(existingRecord.score),
              total: Number(existingRecord.total),
              label: existingRecord.readiness_label,
              updatedAt: existingRecord.updated_at,
            }
          : null,
      },
    });
  } catch (err) {
    console.error('[Learn Ahead Error]', err);
    const status = err instanceof GeminiRequestError ? err.status : 500;
    const message = err instanceof Error ? err.message : 'Failed to build learn-ahead preview.';
    res.status(status).json({ error: message });
  }
});

app.post('/api/learn-ahead/readiness-submit', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  const quizCode = typeof req.body?.quizCode === 'string' ? req.body.quizCode.trim().toUpperCase() : '';
  const targetSemester =
    typeof req.body?.targetSemester === 'string' ? req.body.targetSemester.trim() : '';
  const answersRaw = req.body?.answers;

  if (!quizCode || !Array.isArray(answersRaw)) {
    res.status(400).json({ error: 'Quiz code and answers are required.' });
    return;
  }

  const quiz = db
    .prepare('SELECT id, questions_json, semester FROM quizzes WHERE code = ? AND user_id = ? AND is_readiness = 1')
    .get(quizCode, req.user!.id) as { id: string; questions_json: string; semester: string } | undefined;

  if (!quiz) {
    res.status(404).json({ error: 'Readiness quiz not found.' });
    return;
  }

  const questions = JSON.parse(quiz.questions_json) as StoredQuizQuestion[];
  if (answersRaw.length !== questions.length) {
    res.status(400).json({ error: 'Please answer all readiness questions.' });
    return;
  }

  let score = 0;
  const results: GradedQuestionResult[] = questions.map((q, i) => {
    const sel = Number(answersRaw[i]);
    const selectedIndex = Number.isInteger(sel) && sel >= 0 && sel <= 3 ? sel : -1;
    const isCorrect = selectedIndex === q.correctIndex;
    if (isCorrect) score++;
    return {
      id: q.id,
      topic: q.topic,
      question: q.question,
      options: q.options,
      selectedIndex,
      correctIndex: q.correctIndex,
      isCorrect,
      explanation: q.explanation,
    };
  });

  const ratio = questions.length > 0 ? score / questions.length : 0;
  const label =
    ratio >= 0.8
      ? 'Ready to jump ahead'
      : ratio >= 0.45
      ? 'Mostly ready — quick warm-up suggested'
      : 'Start with the prerequisites first (you are never blocked)';

  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO readiness_records (id, user_id, target_semester, score, total, readiness_label, plan_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, '{}', ?)
     ON CONFLICT(user_id, target_semester) DO UPDATE SET
       score = excluded.score,
       total = excluded.total,
       readiness_label = excluded.readiness_label,
       updated_at = excluded.updated_at`
  ).run(crypto.randomUUID(), req.user!.id, targetSemester || quiz.semester, score, questions.length, label, now);

  res.json({
    readiness: {
      score,
      total: questions.length,
      label,
      results,
      updatedAt: now,
    },
  });
});

// ---------- MATERIAL ROUTES ----------

app.post(
  '/api/materials/upload',
  requireFirebaseAuth,
  (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (req.is('multipart/form-data')) {
      upload.single('file')(req, res, (err: unknown) => {
        if (err instanceof multer.MulterError) {
          console.error('[Upload MulterError]', { code: err.code, field: err.field, message: err.message });
          if (err.code === 'LIMIT_FILE_SIZE') {
            res.status(413).json({
              error: 'File is too large. The maximum allowed size is 100 MB.',
            });
            return;
          }
          if (err.code === 'LIMIT_UNEXPECTED_FILE') {
            res.status(400).json({
              error: 'Unexpected upload field name. Please upload the file using the "file" field.',
            });
            return;
          }
          res.status(400).json({ error: `Upload error: ${err.message}` });
          return;
        }
        if (err) {
          console.error('[Upload Read Error]', err);
          res.status(400).json({ error: 'Failed to read uploaded file. Please try again.' });
          return;
        }
        next();
      });
    } else {
      next();
    }
  },
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.user!.id;
      const titleHint = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 120) : '';

      let sourceType: MaterialSourceType = 'notes';
      let originalFilename: string | null = null;
      let fileSize = 0;
      let finalTitle = titleHint || 'Untitled Study Notes';
      let summary = '';
      let topics: string[] = [];
      let content = '';
      let storagePath: string | null = null;
      let normalizedMime: string | null = null;
      let geminiFileName: string | null = null;
      let geminiFileUri: string | null = null;
      let geminiExpiresAt: string | null = null;

      const storagePayload = parseStoragePayload(req.body);
      if (storagePayload) {
        const idToken = extractBearerToken(req.headers.authorization);
        const firebaseUid = req.user!.firebase_uid;
        if (!idToken || !firebaseUid) {
          res.status(401).json({ error: 'Please sign in with Google to continue.' });
          return;
        }
        const extracted = await extractFromStoredFile({
          storage: storagePayload,
          idToken,
          expectedFirebaseUid: firebaseUid,
          titleHint: titleHint || undefined,
        });
        sourceType = extracted.sourceType;
        originalFilename = extracted.originalFilename;
        fileSize = extracted.fileSize;
        content = extracted.content;
        storagePath = extracted.storagePath;
        normalizedMime = extracted.normalizedMime;
        geminiFileName = extracted.geminiFileName;
        geminiFileUri = extracted.geminiFileUri;
        geminiExpiresAt = extracted.geminiExpiresAt;
        if (sourceType === 'txt') {
          const analyzed = await analyzeTextMaterial({
            title: titleHint || originalFilename.replace(/\.(txt|md)$/i, ''),
            content,
          });
          finalTitle = analyzed.title;
          summary = analyzed.summary;
          topics = analyzed.topics;
        } else {
          finalTitle = extracted.title;
          summary = extracted.summary;
          topics = extracted.topics;
        }
      } else if (req.file) {
        originalFilename = path.basename(req.file.originalname || 'upload').slice(0, 180);
        fileSize = req.file.size;

        if (fileSize === 0) {
          res.status(400).json({ error: 'The uploaded file is empty.' });
          return;
        }

        const detected = detectFileType(req.file.buffer, req.file.mimetype, originalFilename);
        if ('error' in detected) {
          res.status(400).json({ error: detected.error });
          return;
        }

        sourceType = detected.sourceType;
        normalizedMime = detected.normalizedMime;

        if (sourceType === 'txt') {
          content = req.file.buffer.toString('utf8').trim();
          if (content.length < 30) {
            res.status(400).json({
              error: 'This text file is too short. Please include at least 30 characters of notes.',
            });
            return;
          }
          const analyzed = await analyzeTextMaterial({
            title: titleHint || originalFilename.replace(/\.(txt|md)$/i, ''),
            content,
          });
          finalTitle = analyzed.title;
          summary = analyzed.summary;
          topics = analyzed.topics;
        } else {
          const extracted = await extractBinaryMaterial({
            buffer: req.file.buffer,
            mimeType: detected.normalizedMime,
            filename: originalFilename,
            titleHint: titleHint || undefined,
            isPdf: sourceType === 'pdf',
          });
          finalTitle = extracted.title;
          summary = extracted.summary;
          topics = extracted.topics;
          content = extracted.extractedText;
        }
      } else {
        const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
        if (notes.length < 30) {
          res.status(400).json({
            error: 'Please paste at least 30 characters of study notes, or upload a PDF, TXT, or image file.',
          });
          return;
        }
        if (notes.length > 250000) {
          res.status(400).json({
            error: 'Pasted notes are too long. Please keep them under 250,000 characters.',
          });
          return;
        }
        sourceType = 'notes';
        content = notes;
        fileSize = Buffer.byteLength(notes, 'utf8');

        const analyzed = await analyzeTextMaterial({
          title: titleHint || undefined,
          content,
        });
        finalTitle = analyzed.title;
        summary = analyzed.summary;
        topics = analyzed.topics;
      }

      ensureDatabaseReady();
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO materials (
          id, user_id, title, source_type, original_filename, file_size,
          storage_path, mime_type, gemini_file_name, gemini_file_uri, gemini_expires_at,
          content, summary, topics_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        userId,
        finalTitle,
        sourceType,
        originalFilename,
        fileSize,
        storagePath,
        normalizedMime,
        geminiFileName,
        geminiFileUri,
        geminiExpiresAt,
        content,
        summary,
        JSON.stringify(topics),
        now
      );

      const saved: MaterialSummary = {
        id,
        title: finalTitle,
        sourceType,
        originalFilename,
        fileSize,
        summary,
        topics,
        createdAt: now,
        wordCount: countWords(content),
        quizCount: 0,
        hasFlashcards: false,
        hasMindMap: false,
      };

      res.status(201).json({ material: saved });
    } catch (err) {
      console.error('[Upload Route Error]', err);
      const status = err instanceof GeminiRequestError ? err.status : 500;
      const message = err instanceof Error ? err.message : 'Failed to process material.';
      res.status(status).json({ error: message });
    }
  }
);

app.get('/api/materials', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ materials: getUserMaterials(req.user!.id) });
});

app.get('/api/materials/:id', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  const row = db
    .prepare(
      `SELECT id, title, source_type, original_filename, file_size, content, summary, topics_json, created_at
       FROM materials WHERE id = ? AND user_id = ?`
    )
    .get(req.params.id, req.user!.id) as
    | {
        id: string;
        title: string;
        source_type: MaterialSourceType;
        original_filename: string | null;
        file_size: number;
        content: string;
        summary: string;
        topics_json: string;
        created_at: string;
      }
    | undefined;

  if (!row) {
    res.status(404).json({ error: 'Study material not found.' });
    return;
  }

  let topics: string[] = [];
  try {
    topics = JSON.parse(row.topics_json);
  } catch {
    topics = [];
  }

  res.json({
    material: {
      id: row.id,
      title: row.title,
      sourceType: row.source_type,
      originalFilename: row.original_filename,
      fileSize: row.file_size,
      content: row.content,
      summary: row.summary,
      topics,
      createdAt: row.created_at,
      wordCount: countWords(row.content),
    },
  });
});

app.delete('/api/materials/:id', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  const result = db
    .prepare('DELETE FROM materials WHERE id = ? AND user_id = ?')
    .run(req.params.id, req.user!.id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Study material not found.' });
    return;
  }
  res.json({ ok: true });
});

// ---------- QUIZ ROUTES ----------

function sanitizeQuestionsForClient(questions: StoredQuizQuestion[]) {
  return questions.map((q) => ({
    id: q.id,
    topic: q.topic,
    question: q.question,
    options: q.options,
  }));
}

app.get('/api/quizzes', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ quizzes: getUserQuizzes(req.user!.id) });
});

app.post('/api/quizzes/generate', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = refreshUserRow(req.user!.id);
    const materialId = typeof req.body?.materialId === 'string' ? req.body.materialId : '';
    const difficultyRaw = typeof req.body?.difficulty === 'string' ? req.body.difficulty : 'medium';
    const difficulty: QuizDifficulty =
      difficultyRaw === 'easy' || difficultyRaw === 'hard' ? difficultyRaw : 'medium';
    const practiceModeRaw = typeof req.body?.practiceMode === 'string' ? req.body.practiceMode : 'concept';
    const practiceMode: PracticeMode =
      practiceModeRaw === 'numerical' || practiceModeRaw === 'coding' || practiceModeRaw === 'case'
        ? practiceModeRaw
        : 'concept';
    const questionCountRaw = Number(req.body?.questionCount ?? 5);
    const questionCount = Number.isFinite(questionCountRaw)
      ? Math.min(20, Math.max(3, Math.round(questionCountRaw)))
      : 5;

    const material = db
      .prepare('SELECT id, title, content FROM materials WHERE id = ? AND user_id = ?')
      .get(materialId, user.id) as { id: string; title: string; content: string } | undefined;

    if (!material) {
      res.status(404).json({ error: 'Please select a valid study material first.' });
      return;
    }

    const medical = user.learner_type === 'college' && isMedicalCourse(user.course);
    const generated = await generateQuizFromMaterial({
      title: material.title,
      content: material.content,
      difficulty,
      questionCount,
      practiceMode,
      isMedical: medical,
    });

    const id = crypto.randomUUID();
    const code = generateChallengeCode();
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO quizzes (id, code, material_id, user_id, title, difficulty, practice_mode, question_count, questions_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      code,
      material.id,
      user.id,
      generated.title,
      difficulty,
      practiceMode,
      generated.questions.length,
      JSON.stringify(generated.questions),
      now
    );

    res.status(201).json({
      quiz: {
        id,
        code,
        materialId: material.id,
        materialTitle: material.title,
        creatorName: user.display_name,
        title: generated.title,
        difficulty,
        practiceMode,
        isMedical: medical,
        questionCount: generated.questions.length,
        createdAt: now,
        questions: sanitizeQuestionsForClient(generated.questions),
        alreadyAttempted: false,
        previousAttemptCount: 0,
        firstScore: null,
        bestScore: null,
      },
    });
  } catch (err) {
    console.error('[Quiz Generate Error]', err);
    const status = err instanceof GeminiRequestError ? err.status : 500;
    const message = err instanceof Error ? err.message : 'Failed to generate quiz.';
    res.status(status).json({ error: message });
  }
});

app.get('/api/quizzes/code/:code', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  const code = String(req.params.code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length < 4 || code.length > 10) {
    res.status(400).json({ error: 'Please enter a valid challenge code.' });
    return;
  }

  const quiz = db
    .prepare(
      `SELECT
        q.id,
        q.code,
        q.material_id,
        COALESCE(m.title, CASE WHEN q.is_weekly = 1 THEN 'Weekly Branch Challenge' ELSE 'Practice Quiz' END) AS material_title,
        u.display_name AS creator_name,
        q.title,
        q.difficulty,
        q.practice_mode,
        q.is_weekly,
        q.question_count,
        q.questions_json,
        q.created_at
       FROM quizzes q
       LEFT JOIN materials m ON m.id = q.material_id
       JOIN users u ON u.id = q.user_id
       WHERE q.code = ?`
    )
    .get(code) as
    | {
        id: string;
        code: string;
        material_id: string | null;
        material_title: string;
        creator_name: string;
        title: string;
        difficulty: QuizDifficulty;
        practice_mode: PracticeMode | null;
        is_weekly: number | null;
        question_count: number;
        questions_json: string;
        created_at: string;
      }
    | undefined;

  if (!quiz) {
    res.status(404).json({ error: `No quiz found with challenge code "${code}".` });
    return;
  }

  const questions = JSON.parse(quiz.questions_json) as StoredQuizQuestion[];
  const user = refreshUserRow(req.user!.id);

  const attemptStats = db
    .prepare(
      `SELECT
        COUNT(*) AS cnt,
        MAX(score) AS best_score,
        (SELECT score FROM attempts WHERE quiz_id = ? AND user_id = ? AND is_first_attempt = 1 LIMIT 1) AS first_score
       FROM attempts
       WHERE quiz_id = ? AND user_id = ?`
    )
    .get(quiz.id, user.id, quiz.id, user.id) as {
    cnt: number;
    best_score: number | null;
    first_score: number | null;
  };

  res.json({
    quiz: {
      id: quiz.id,
      code: quiz.code,
      materialId: quiz.material_id,
      materialTitle: quiz.material_title,
      creatorName: quiz.creator_name,
      title: quiz.title,
      difficulty: quiz.difficulty,
      practiceMode: quiz.practice_mode || 'concept',
      isWeekly: quiz.is_weekly === 1,
      isMedical: user.learner_type === 'college' && isMedicalCourse(user.course),
      questionCount: quiz.question_count,
      createdAt: quiz.created_at,
      // Explicitly omit correctIndex & explanation before submission!
      questions: sanitizeQuestionsForClient(questions),
      alreadyAttempted: attemptStats.cnt > 0,
      previousAttemptCount: Number(attemptStats.cnt),
      firstScore: attemptStats.first_score,
      bestScore: attemptStats.best_score,
    },
  });
});

app.post('/api/quizzes/:code/start', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  ensureDatabaseReady();
  const code = String(req.params.code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const quiz = db
    .prepare('SELECT id, question_count FROM quizzes WHERE code = ?')
    .get(code) as { id: string; question_count: number } | undefined;

  if (!quiz) {
    res.status(404).json({ error: `Quiz with code "${code}" not found.` });
    return;
  }

  const prevAttempts = db
    .prepare('SELECT COUNT(*) AS cnt FROM attempts WHERE quiz_id = ? AND user_id = ?')
    .get(quiz.id, req.user!.id) as { cnt: number };

  const sessionId = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO quiz_sessions (id, quiz_id, user_id, answers_json, results_json, score, streak, max_streak, completed, created_at, updated_at)
     VALUES (?, ?, ?, '{}', '{}', 0, 0, 0, 0, ?, ?)`
  ).run(sessionId, quiz.id, req.user!.id, now, now);

  res.status(201).json({
    sessionId,
    isFirstAttempt: prevAttempts.cnt === 0,
    score: 0,
    streak: 0,
    maxStreak: 0,
    answeredCount: 0,
    total: quiz.question_count,
  });
});

app.post('/api/quizzes/:code/answer', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  ensureDatabaseReady();
  const code = String(req.params.code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : '';
  const questionIndex = Number(req.body?.questionIndex);
  const selectedIndex = Number(req.body?.selectedIndex);

  if (!sessionId) {
    res.status(400).json({ error: 'Quiz session ID is missing. Please restart the quiz.' });
    return;
  }
  if (!Number.isInteger(questionIndex) || questionIndex < 0) {
    res.status(400).json({ error: 'Invalid question index.' });
    return;
  }
  if (!Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex > 3) {
    res.status(400).json({ error: 'Please select a valid option (A, B, C, or D).' });
    return;
  }

  const quiz = db
    .prepare('SELECT id, code, material_id, subject_id, module_id, subtopic, title, questions_json FROM quizzes WHERE code = ?')
    .get(code) as
    | {
        id: string;
        code: string;
        material_id: string | null;
        subject_id: string | null;
        module_id: string | null;
        subtopic: string | null;
        title: string;
        questions_json: string;
      }
    | undefined;

  if (!quiz) {
    res.status(404).json({ error: `Quiz with code "${code}" not found.` });
    return;
  }

  const questions = JSON.parse(quiz.questions_json) as StoredQuizQuestion[];
  if (questionIndex >= questions.length) {
    res.status(400).json({ error: 'Question index out of range.' });
    return;
  }

  const userId = req.user!.id;

  const answerTx = db.transaction(() => {
    const session = db
      .prepare(
        `SELECT id, answers_json, results_json, score, streak, max_streak, completed
         FROM quiz_sessions
         WHERE id = ? AND quiz_id = ? AND user_id = ?`
      )
      .get(sessionId, quiz.id, userId) as
      | {
          id: string;
          answers_json: string;
          results_json: string;
          score: number;
          streak: number;
          max_streak: number;
          completed: number;
        }
      | undefined;

    if (!session) {
      return { error: 'Quiz session not found. Please start the quiz again.', status: 404 as const };
    }

    const answersMap = JSON.parse(session.answers_json) as Record<string, number>;
    const resultsMap = JSON.parse(session.results_json) as Record<string, GradedQuestionResult>;
    const qKey = String(questionIndex);

    // Locked answer — return existing graded result without altering score/streak
    if (resultsMap[qKey]) {
      const answeredCount = Object.keys(resultsMap).length;
      return {
        status: 200 as const,
        payload: {
          questionIndex,
          questionResult: resultsMap[qKey],
          score: session.score,
          streak: session.streak,
          maxStreak: session.max_streak,
          answeredCount,
          total: questions.length,
          completed: session.completed === 1,
          finalSummary: null,
        },
      };
    }

    const q = questions[questionIndex];
    const isCorrect = selectedIndex === q.correctIndex;
    const questionResult: GradedQuestionResult = {
      id: q.id,
      topic: q.topic,
      question: q.question,
      options: q.options,
      selectedIndex,
      correctIndex: q.correctIndex,
      isCorrect,
      explanation: q.explanation,
    };

    answersMap[qKey] = selectedIndex;
    resultsMap[qKey] = questionResult;

    const newScore = session.score + (isCorrect ? 1 : 0);
    const newStreak = isCorrect ? session.streak + 1 : 0;
    const newMaxStreak = Math.max(session.max_streak, newStreak);
    const answeredCount = Object.keys(resultsMap).length;
    const completed = answeredCount === questions.length;
    const now = new Date().toISOString();

    db.prepare(
      `UPDATE quiz_sessions
       SET answers_json = ?, results_json = ?, score = ?, streak = ?, max_streak = ?, completed = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      JSON.stringify(answersMap),
      JSON.stringify(resultsMap),
      newScore,
      newStreak,
      newMaxStreak,
      completed ? 1 : 0,
      now,
      session.id
    );

    let finalSummary = null;
    if (completed) {
      const orderedResults = questions.map((_, idx) => resultsMap[String(idx)]);
      const orderedAnswers = questions.map((_, idx) => answersMap[String(idx)]);

      const prevAttempt = db
        .prepare('SELECT COUNT(*) AS cnt FROM attempts WHERE quiz_id = ? AND user_id = ?')
        .get(quiz.id, userId) as { cnt: number };

      const isFirstAttempt = prevAttempt.cnt === 0;
      const pointsAwarded = isFirstAttempt ? newScore * 10 : 0;
      const attemptId = crypto.randomUUID();

      db.prepare(
        `INSERT INTO attempts (id, quiz_id, user_id, is_first_attempt, answers_json, score, total, points_awarded, results_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        attemptId,
        quiz.id,
        userId,
        isFirstAttempt ? 1 : 0,
        JSON.stringify(orderedAnswers),
        newScore,
        questions.length,
        pointsAwarded,
        JSON.stringify(orderedResults),
        now
      );

      const topicTallies = new Map<string, { topic: string; correct: number; total: number }>();
      for (const r of orderedResults) {
        const key = r.topic.trim().toLowerCase();
        const existing = topicTallies.get(key) ?? { topic: r.topic, correct: 0, total: 0 };
        existing.total += 1;
        if (r.isCorrect) existing.correct += 1;
        topicTallies.set(key, existing);
      }

      const insertTopic = db.prepare(
        `INSERT INTO topic_results (id, user_id, material_id, subject_id, module_id, subtopic, quiz_id, attempt_id, topic, correct, total, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const tally of topicTallies.values()) {
        insertTopic.run(
          crypto.randomUUID(),
          userId,
          quiz.material_id,
          quiz.subject_id,
          quiz.module_id,
          quiz.subtopic,
          quiz.id,
          attemptId,
          tally.topic,
          tally.correct,
          tally.total,
          now
        );
      }

      if (pointsAwarded > 0) {
        db.prepare('UPDATE users SET points = points + ? WHERE id = ?').run(pointsAwarded, userId);
      }

      const updatedUser = db
        .prepare('SELECT points FROM users WHERE id = ?')
        .get(userId) as { points: number };

      finalSummary = {
        attemptId,
        quizCode: quiz.code,
        quizTitle: quiz.title,
        score: newScore,
        total: questions.length,
        accuracy: Math.round((newScore / questions.length) * 100),
        isFirstAttempt,
        pointsAwarded,
        totalUserPoints: updatedUser.points,
        maxStreak: newMaxStreak,
        results: orderedResults,
      };
    }

    return {
      status: 200 as const,
      payload: {
        questionIndex,
        questionResult,
        score: newScore,
        streak: newStreak,
        maxStreak: newMaxStreak,
        answeredCount,
        total: questions.length,
        completed,
        finalSummary,
      },
    };
  });

  const outcome = answerTx.immediate();
  if ('error' in outcome) {
    res.status(outcome.status).json({ error: outcome.error });
    return;
  }
  res.json(outcome.payload);
});

app.post('/api/quizzes/:code/submit', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  const code = String(req.params.code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const answersRaw = req.body?.answers;

  if (!Array.isArray(answersRaw)) {
    res.status(400).json({ error: 'Answers must be submitted as an array.' });
    return;
  }

  const quiz = db
    .prepare(
      `SELECT id, code, material_id, subject_id, module_id, subtopic, title, questions_json
       FROM quizzes WHERE code = ?`
    )
    .get(code) as
    | {
        id: string;
        code: string;
        material_id: string | null;
        subject_id: string | null;
        module_id: string | null;
        subtopic: string | null;
        title: string;
        questions_json: string;
      }
    | undefined;

  if (!quiz) {
    res.status(404).json({ error: `Quiz with code "${code}" not found.` });
    return;
  }

  const questions = JSON.parse(quiz.questions_json) as StoredQuizQuestion[];
  if (answersRaw.length !== questions.length) {
    res.status(400).json({ error: 'Please answer every question before submitting.' });
    return;
  }

  const normalizedAnswers: number[] = answersRaw.map((val) => {
    const n = Number(val);
    return Number.isInteger(n) && n >= 0 && n <= 3 ? n : -1;
  });

  if (normalizedAnswers.some((idx) => idx === -1)) {
    res.status(400).json({ error: 'Please select an option for every question before submitting.' });
    return;
  }

  let score = 0;
  const topicTallies = new Map<string, { topic: string; correct: number; total: number }>();

  const results: GradedQuestionResult[] = questions.map((q, i) => {
    const selectedIndex = normalizedAnswers[i];
    const isCorrect = selectedIndex === q.correctIndex;
    if (isCorrect) score++;

    const topicKey = q.topic.trim().toLowerCase();
    const existing = topicTallies.get(topicKey) ?? { topic: q.topic, correct: 0, total: 0 };
    existing.total += 1;
    if (isCorrect) existing.correct += 1;
    topicTallies.set(topicKey, existing);

    return {
      id: q.id,
      topic: q.topic,
      question: q.question,
      options: q.options,
      selectedIndex,
      correctIndex: q.correctIndex,
      isCorrect,
      explanation: q.explanation,
    };
  });

  const userId = req.user!.id;
  const now = new Date().toISOString();
  const attemptId = crypto.randomUUID();

  const submitTx = db.transaction(() => {
    const prev = db
      .prepare('SELECT COUNT(*) AS cnt FROM attempts WHERE quiz_id = ? AND user_id = ?')
      .get(quiz.id, userId) as { cnt: number };

    const isFirstAttempt = prev.cnt === 0;
    const pointsAwarded = isFirstAttempt ? score * 10 : 0;

    db.prepare(
      `INSERT INTO attempts (id, quiz_id, user_id, is_first_attempt, answers_json, score, total, points_awarded, results_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      attemptId,
      quiz.id,
      userId,
      isFirstAttempt ? 1 : 0,
      JSON.stringify(normalizedAnswers),
      score,
      questions.length,
      pointsAwarded,
      JSON.stringify(results),
      now
    );

    const insertTopic = db.prepare(
      `INSERT INTO topic_results (id, user_id, material_id, subject_id, module_id, subtopic, quiz_id, attempt_id, topic, correct, total, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const tally of topicTallies.values()) {
      insertTopic.run(
        crypto.randomUUID(),
        userId,
        quiz.material_id,
        quiz.subject_id,
        quiz.module_id,
        quiz.subtopic,
        quiz.id,
        attemptId,
        tally.topic,
        tally.correct,
        tally.total,
        now
      );
    }

    if (pointsAwarded > 0) {
      db.prepare('UPDATE users SET points = points + ? WHERE id = ?').run(pointsAwarded, userId);
    }

    const updatedUser = db
      .prepare('SELECT points FROM users WHERE id = ?')
      .get(userId) as { points: number };

    return {
      isFirstAttempt,
      pointsAwarded,
      totalUserPoints: updatedUser.points,
    };
  });

  const outcome = submitTx.immediate();

  res.json({
    attemptId,
    quizCode: quiz.code,
    quizTitle: quiz.title,
    score,
    total: questions.length,
    accuracy: Math.round((score / questions.length) * 100),
    isFirstAttempt: outcome.isFirstAttempt,
    pointsAwarded: outcome.pointsAwarded,
    totalUserPoints: outcome.totalUserPoints,
    results,
  });
});

// ---------- FLASHCARD ROUTES ----------

app.get('/api/flashcards/:materialId', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  ensureDatabaseReady();
  const material = db
    .prepare('SELECT id, title FROM materials WHERE id = ? AND user_id = ?')
    .get(req.params.materialId, req.user!.id) as { id: string; title: string } | undefined;

  if (!material) {
    res.status(404).type('application/json').json({ error: 'Study material not found.' });
    return;
  }

  const row = db
    .prepare('SELECT cards_json, updated_at FROM flashcard_sets WHERE user_id = ? AND material_id = ?')
    .get(req.user!.id, material.id) as { cards_json: string; updated_at: string } | undefined;

  if (!row) {
    res.json({
      materialId: material.id,
      materialTitle: material.title,
      updatedAt: null,
      cards: [],
    });
    return;
  }

  let cards: FlashcardItem[] = [];
  try {
    const parsed = JSON.parse(row.cards_json);
    cards = Array.isArray(parsed) ? (parsed as FlashcardItem[]) : [];
  } catch (err) {
    console.error('[Flashcards Read Parse Error]', err);
    res.status(500).type('application/json').json({
      error: 'Saved flashcards data appears corrupted. Please regenerate the deck.',
    });
    return;
  }

  res.json({
    materialId: material.id,
    materialTitle: material.title,
    updatedAt: row.updated_at,
    cards,
  });
});

app.post('/api/flashcards/generate', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    ensureDatabaseReady();
    const materialId = typeof req.body?.materialId === 'string' ? req.body.materialId.trim() : '';
    if (!materialId) {
      res.status(400).type('application/json').json({ error: 'Please select a study material first.' });
      return;
    }

    const material = db
      .prepare('SELECT id, title, source_type, original_filename, content FROM materials WHERE id = ? AND user_id = ?')
      .get(materialId, req.user!.id) as
      | { id: string; title: string; source_type: MaterialSourceType; original_filename: string | null; content: string }
      | undefined;

    if (!material) {
      res.status(404).type('application/json').json({ error: 'Study material not found. Please select a valid uploaded file or note.' });
      return;
    }

    if (!material.content || material.content.trim().length < 20) {
      const kind = material.source_type === 'pdf' ? 'PDF' : 'study material';
      res.status(400).type('application/json').json({
        error: `This ${kind} has no readable text saved to generate flashcards from. Please re-upload it or paste your notes directly.`,
      });
      return;
    }

    const cards = await generateFlashcardsFromMaterial({
      title: material.title,
      content: material.content,
      sourceType: material.source_type,
    });

    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO flashcard_sets (id, user_id, material_id, cards_json, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, material_id) DO UPDATE SET cards_json = excluded.cards_json, updated_at = excluded.updated_at`
    ).run(id, req.user!.id, material.id, JSON.stringify(cards), now);

    res.status(201).type('application/json').json({
      materialId: material.id,
      materialTitle: material.title,
      updatedAt: now,
      cards,
    });
  } catch (err) {
    console.error('[Flashcards Generate Error]', err);
    const status = err instanceof GeminiRequestError ? err.status : 500;
    const message = err instanceof Error ? err.message : 'Failed to generate flashcards.';
    res.status(status).type('application/json').json({ error: message });
  }
});

app.patch('/api/flashcards/:materialId/:cardId', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  ensureDatabaseReady();
  const statusRaw = req.body?.status;
  if (statusRaw !== 'new' && statusRaw !== 'got_it' && statusRaw !== 'revise') {
    res.status(400).type('application/json').json({ error: 'Invalid flashcard status.' });
    return;
  }
  const status: FlashcardStatus = statusRaw;

  const row = db
    .prepare('SELECT id, cards_json FROM flashcard_sets WHERE user_id = ? AND material_id = ?')
    .get(req.user!.id, req.params.materialId) as { id: string; cards_json: string } | undefined;

  if (!row) {
    res.status(404).type('application/json').json({ error: 'Flashcard set not found.' });
    return;
  }

  let cards: FlashcardItem[];
  try {
    const parsed = JSON.parse(row.cards_json);
    if (!Array.isArray(parsed)) throw new Error('Stored flashcards are not an array.');
    cards = parsed as FlashcardItem[];
  } catch (err) {
    console.error('[Flashcards Patch Parse Error]', err);
    res.status(500).type('application/json').json({
      error: 'Saved flashcards data appears corrupted. Please regenerate the deck.',
    });
    return;
  }

  const idx = cards.findIndex((c) => c.id === req.params.cardId);
  if (idx === -1) {
    res.status(404).type('application/json').json({ error: 'Flashcard not found.' });
    return;
  }

  cards[idx].status = status;
  const now = new Date().toISOString();
  db.prepare('UPDATE flashcard_sets SET cards_json = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(cards),
    now,
    row.id
  );

  res.json({ cards, updatedAt: now });
});

// ---------- DOUBT SOLVER ROUTES ----------

function mapDoubtRows(
  rows: Array<{
    id: string;
    role: 'user' | 'assistant';
    content: string;
    meta_json: string | null;
    created_at: string;
  }>
): DoubtMessage[] {
  return rows.map((r) => {
    let meta: { steps?: Array<{ heading: string; explanation: string }>; materialReference?: string; quickTip?: string } = {};
    if (r.meta_json) {
      try {
        meta = JSON.parse(r.meta_json);
      } catch {
        meta = {};
      }
    }
    return {
      id: r.id,
      role: r.role,
      content: r.content,
      steps: meta.steps,
      materialReference: meta.materialReference,
      quickTip: meta.quickTip,
      createdAt: r.created_at,
    };
  });
}

app.get('/api/doubt/:materialId', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  const material = db
    .prepare('SELECT id, title FROM materials WHERE id = ? AND user_id = ?')
    .get(req.params.materialId, req.user!.id) as { id: string; title: string } | undefined;

  if (!material) {
    res.status(404).json({ error: 'Study material not found.' });
    return;
  }

  const rows = db
    .prepare(
      `SELECT id, role, content, meta_json, created_at
       FROM doubt_messages
       WHERE user_id = ? AND material_id = ?
       ORDER BY created_at ASC`
    )
    .all(req.user!.id, material.id) as Array<{
    id: string;
    role: 'user' | 'assistant';
    content: string;
    meta_json: string | null;
    created_at: string;
  }>;

  res.json({
    materialId: material.id,
    materialTitle: material.title,
    messages: mapDoubtRows(rows),
  });
});

app.post('/api/doubt', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const materialId = typeof req.body?.materialId === 'string' ? req.body.materialId : '';
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';

    if (question.length < 3 || question.length > 1500) {
      res.status(400).json({ error: 'Please enter a question between 3 and 1,500 characters.' });
      return;
    }

    const material = db
      .prepare('SELECT id, title, content FROM materials WHERE id = ? AND user_id = ?')
      .get(materialId, req.user!.id) as { id: string; title: string; content: string } | undefined;

    if (!material) {
      res.status(404).json({ error: 'Please select a valid study material first.' });
      return;
    }

    const historyRows = db
      .prepare(
        `SELECT id, role, content, meta_json, created_at
         FROM doubt_messages
         WHERE user_id = ? AND material_id = ?
         ORDER BY created_at ASC`
      )
      .all(req.user!.id, material.id) as Array<{
      id: string;
      role: 'user' | 'assistant';
      content: string;
      meta_json: string | null;
      created_at: string;
    }>;

    const history = mapDoubtRows(historyRows);
    const currentUser = refreshUserRow(req.user!.id);
    const answer = await answerDoubtFromMaterial({
      title: material.title,
      content: material.content,
      question,
      history,
      isMedical: currentUser.learner_type === 'college' && isMedicalCourse(currentUser.course),
    });

    const userMsgId = crypto.randomUUID();
    const userTime = new Date().toISOString();
    const aiMsgId = crypto.randomUUID();
    const aiTime = new Date(Date.now() + 1).toISOString();

    const meta = {
      steps: answer.steps,
      materialReference: answer.materialReference,
      quickTip: answer.quickTip,
    };

    db.prepare(
      'INSERT INTO doubt_messages (id, user_id, material_id, role, content, meta_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(userMsgId, req.user!.id, material.id, 'user', question, null, userTime);

    db.prepare(
      'INSERT INTO doubt_messages (id, user_id, material_id, role, content, meta_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(
      aiMsgId,
      req.user!.id,
      material.id,
      'assistant',
      answer.summary,
      JSON.stringify(meta),
      aiTime
    );

    const userMessage: DoubtMessage = {
      id: userMsgId,
      role: 'user',
      content: question,
      createdAt: userTime,
    };
    const assistantMessage: DoubtMessage = {
      id: aiMsgId,
      role: 'assistant',
      content: answer.summary,
      steps: answer.steps,
      materialReference: answer.materialReference,
      quickTip: answer.quickTip,
      createdAt: aiTime,
    };

    res.json({ userMessage, assistantMessage });
  } catch (err) {
    console.error('[Doubt Solver Error]', err);
    const status = err instanceof GeminiRequestError ? err.status : 500;
    const message = err instanceof Error ? err.message : 'Failed to answer your question.';
    res.status(status).json({ error: message });
  }
});

app.delete('/api/doubt/:materialId', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  db.prepare('DELETE FROM doubt_messages WHERE user_id = ? AND material_id = ?').run(
    req.user!.id,
    req.params.materialId
  );
  res.json({ ok: true });
});

// ---------- MIND MAP ROUTES ----------

app.get('/api/mindmap/:materialId', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  const material = db
    .prepare('SELECT id, title FROM materials WHERE id = ? AND user_id = ?')
    .get(req.params.materialId, req.user!.id) as { id: string; title: string } | undefined;

  if (!material) {
    res.status(404).json({ error: 'Study material not found.' });
    return;
  }

  const row = db
    .prepare('SELECT tree_json, created_at FROM mind_maps WHERE user_id = ? AND material_id = ?')
    .get(req.user!.id, material.id) as { tree_json: string; created_at: string } | undefined;

  if (!row) {
    res.json({ mindMap: null });
    return;
  }

  res.json({
    mindMap: {
      materialId: material.id,
      materialTitle: material.title,
      createdAt: row.created_at,
      tree: JSON.parse(row.tree_json) as MindMapNode,
    },
  });
});

app.post('/api/mindmap/generate', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const materialId = typeof req.body?.materialId === 'string' ? req.body.materialId : '';
    const material = db
      .prepare('SELECT id, title, content FROM materials WHERE id = ? AND user_id = ?')
      .get(materialId, req.user!.id) as { id: string; title: string; content: string } | undefined;

    if (!material) {
      res.status(404).json({ error: 'Please select a valid study material first.' });
      return;
    }

    const tree = await generateMindMapFromMaterial({
      title: material.title,
      content: material.content,
    });

    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO mind_maps (id, user_id, material_id, tree_json, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, material_id) DO UPDATE SET tree_json = excluded.tree_json, created_at = excluded.created_at`
    ).run(crypto.randomUUID(), req.user!.id, material.id, JSON.stringify(tree), now);

    res.status(201).json({
      mindMap: {
        materialId: material.id,
        materialTitle: material.title,
        createdAt: now,
        tree,
      },
    });
  } catch (err) {
    console.error('[Mind Map Generate Error]', err);
    const status = err instanceof GeminiRequestError ? err.status : 500;
    const message = err instanceof Error ? err.message : 'Failed to generate mind map.';
    res.status(status).json({ error: message });
  }
});

// ---------- MY PROGRESS (UNIFIED TOPICS + REVISION PLAN) ----------

function formatStudyTime(minutes: number): string {
  const rounded = Math.max(5, Math.round(minutes / 5) * 5);
  if (rounded < 60) return `${rounded} min`;
  const hrs = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return rem === 0 ? `${hrs} hr` : `${hrs} hr ${rem} min`;
}

function normalizeTopicKey(topic: string): string {
  return topic.trim().toLowerCase().replace(/\s+/g, ' ');
}

function defaultPriorityForAccuracy(accuracy: number | null): ProgressPriority {
  if (accuracy === null) return 'medium';
  if (accuracy < 50) return 'high';
  if (accuracy <= 75) return 'medium';
  return 'low';
}

function defaultMinutesForPriority(priority: ProgressPriority): number {
  if (priority === 'high') return 30;
  if (priority === 'medium') return 20;
  return 10;
}

function defaultStepsForTopic(topic: string): string[] {
  return [
    `Review the core concepts and definitions for ${topic} in your notes.`,
    `Explain ${topic} in your own words without looking, then fill any gaps.`,
    `Practice a few questions focused on ${topic} to lock it in.`,
  ];
}

function priorityRank(priority: ProgressPriority): number {
  if (priority === 'high') return 0;
  if (priority === 'medium') return 1;
  return 2;
}

function computeProgressSignature(
  materialRows: Array<{ id: string; created_at: string }>,
  quizTopics: WeakTopicStat[]
): string {
  const matPart = materialRows.map((m) => `${m.id}:${m.created_at}`).join('|');
  const quizPart = quizTopics
    .map((t) => `${normalizeTopicKey(t.topic)}:${t.correct}/${t.total}`)
    .sort()
    .join('|');
  return crypto.createHash('sha256').update(`${matPart}##${quizPart}`).digest('hex').slice(0, 24);
}

function findMatchingQuizTopic(
  aiTopic: string,
  quizTopics: WeakTopicStat[],
  usedKeys: Set<string>
): WeakTopicStat | null {
  const key = normalizeTopicKey(aiTopic);
  // 1. Exact match
  for (const qt of quizTopics) {
    const qk = normalizeTopicKey(qt.topic);
    if (!usedKeys.has(qk) && qk === key) return qt;
  }
  // 2. Substring match
  for (const qt of quizTopics) {
    const qk = normalizeTopicKey(qt.topic);
    if (!usedKeys.has(qk) && (qk.includes(key) || key.includes(qk))) return qt;
  }
  // 3. Significant word overlap
  const aiWords = new Set(key.split(/[^a-z0-9]+/).filter((w) => w.length >= 4));
  if (aiWords.size > 0) {
    for (const qt of quizTopics) {
      const qk = normalizeTopicKey(qt.topic);
      if (usedKeys.has(qk)) continue;
      const qWords = qk.split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
      const overlap = qWords.filter((w) => aiWords.has(w)).length;
      if (overlap >= 1 && overlap >= Math.min(aiWords.size, qWords.length) * 0.5) {
        return qt;
      }
    }
  }
  return null;
}

function buildProgressResponse(userId: string): ProgressResponse {
  ensureDatabaseReady();
  const quizTopics = getUserWeakTopics(userId);
  const materialRows = db
    .prepare('SELECT id, created_at FROM materials WHERE user_id = ? ORDER BY created_at DESC')
    .all(userId) as Array<{ id: string; created_at: string }>;

  const hasMaterials = materialRows.length > 0;
  const hasQuizData = quizTopics.length > 0;
  const currentSignature = computeProgressSignature(materialRows, quizTopics);

  let totalCorrect = 0;
  let totalAttempted = 0;
  for (const t of quizTopics) {
    totalCorrect += t.correct;
    totalAttempted += t.total;
  }
  const totalWrong = Math.max(0, totalAttempted - totalCorrect);

  const weakestTopic =
    quizTopics.length > 0
      ? { topic: quizTopics[0].topic, accuracy: quizTopics[0].accuracy }
      : null;

  const strongest =
    quizTopics.length > 0
      ? [...quizTopics].sort((a, b) => b.accuracy - a.accuracy || b.total - a.total)[0]
      : null;

  const strongestTopic = strongest
    ? { topic: strongest.topic, accuracy: strongest.accuracy }
    : null;

  const cachedRow = db
    .prepare('SELECT signature, plan_json, updated_at FROM progress_plans WHERE user_id = ?')
    .get(userId) as { signature: string; plan_json: string; updated_at: string } | undefined;

  let cachedTopics: GeneratedProgressTopic[] = [];
  if (cachedRow) {
    try {
      const parsed = JSON.parse(cachedRow.plan_json) as { topics?: GeneratedProgressTopic[] };
      if (Array.isArray(parsed.topics)) {
        cachedTopics = parsed.topics;
      }
    } catch {
      cachedTopics = [];
    }
  }

  const usedQuizKeys = new Set<string>();
  const seenKeys = new Set<string>();
  const mergedTopics: ProgressTopic[] = [];

  for (const item of cachedTopics) {
    const matchedQuiz = findMatchingQuizTopic(item.topic, quizTopics, usedQuizKeys);
    const displayTopic = matchedQuiz ? matchedQuiz.topic : item.topic.trim();
    const dedupeKey = normalizeTopicKey(displayTopic);
    if (!displayTopic || seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);
    if (matchedQuiz) {
      usedQuizKeys.add(normalizeTopicKey(matchedQuiz.topic));
    }

    const accuracy = matchedQuiz ? matchedQuiz.accuracy : null;
    const priority: ProgressPriority =
      item.priority === 'high' || item.priority === 'medium' || item.priority === 'low'
        ? item.priority
        : defaultPriorityForAccuracy(accuracy);
    const suggestedMinutes = Number.isFinite(item.suggestedMinutes)
      ? Math.max(10, Math.min(90, Math.round(item.suggestedMinutes / 5) * 5))
      : defaultMinutesForPriority(priority);
    const steps =
      Array.isArray(item.steps) && item.steps.length > 0
        ? item.steps.slice(0, 3)
        : defaultStepsForTopic(displayTopic);

    mergedTopics.push({
      id: dedupeKey,
      topic: displayTopic,
      accuracy,
      correct: matchedQuiz ? matchedQuiz.correct : 0,
      total: matchedQuiz ? matchedQuiz.total : 0,
      priority,
      suggestedMinutes,
      suggestedTime: formatStudyTime(suggestedMinutes),
      steps,
    });
  }

  // Ensure every real tested topic appears even if not present in the cached AI list
  for (const qt of quizTopics) {
    const qk = normalizeTopicKey(qt.topic);
    if (usedQuizKeys.has(qk) || seenKeys.has(qk)) continue;
    seenKeys.add(qk);
    const priority = defaultPriorityForAccuracy(qt.accuracy);
    const suggestedMinutes = defaultMinutesForPriority(priority);
    mergedTopics.push({
      id: qk,
      topic: qt.topic,
      accuracy: qt.accuracy,
      correct: qt.correct,
      total: qt.total,
      priority,
      suggestedMinutes,
      suggestedTime: formatStudyTime(suggestedMinutes),
      steps: defaultStepsForTopic(qt.topic),
    });
  }

  // Highest priority first; within same priority, lower accuracy first (tested before untested), then longer study time
  mergedTopics.sort((a, b) => {
    const pDiff = priorityRank(a.priority) - priorityRank(b.priority);
    if (pDiff !== 0) return pDiff;
    if (a.accuracy !== null && b.accuracy !== null && a.accuracy !== b.accuracy) {
      return a.accuracy - b.accuracy;
    }
    if (a.accuracy !== null && b.accuracy === null) return -1;
    if (a.accuracy === null && b.accuracy !== null) return 1;
    return b.suggestedMinutes - a.suggestedMinutes;
  });

  const needsRefresh =
    (hasMaterials || hasQuizData) && (!cachedRow || cachedRow.signature !== currentSignature);

  return {
    summary: {
      totalCorrect,
      totalWrong,
      totalAttempted,
      weakestTopic,
      strongestTopic,
    },
    topics: mergedTopics,
    hasMaterials,
    hasQuizData,
    needsRefresh,
    updatedAt: cachedRow?.updated_at ?? null,
  };
}

app.get('/api/progress', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json(buildProgressResponse(req.user!.id));
});

app.post('/api/progress/refresh', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    ensureDatabaseReady();
    const userId = req.user!.id;
    const quizTopics = getUserWeakTopics(userId);
    const materialRows = db
      .prepare('SELECT id, title, content, created_at FROM materials WHERE user_id = ? ORDER BY created_at DESC LIMIT 8')
      .all(userId) as Array<{ id: string; title: string; content: string; created_at: string }>;

    if (materialRows.length === 0 && quizTopics.length === 0) {
      res.json(buildProgressResponse(userId));
      return;
    }

    const generatedTopics = await generateProgressPlan({
      displayName: req.user!.display_name,
      materials: materialRows.map((m) => ({ title: m.title, content: m.content })),
      weakTopics: quizTopics,
    });

    const allMatMeta = db
      .prepare('SELECT id, created_at FROM materials WHERE user_id = ? ORDER BY created_at DESC')
      .all(userId) as Array<{ id: string; created_at: string }>;
    const signature = computeProgressSignature(allMatMeta, quizTopics);
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO progress_plans (id, user_id, signature, plan_json, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET signature = excluded.signature, plan_json = excluded.plan_json, updated_at = excluded.updated_at`
    ).run(crypto.randomUUID(), userId, signature, JSON.stringify({ topics: generatedTopics }), now);

    res.json(buildProgressResponse(userId));
  } catch (err) {
    console.error('[Progress Refresh Error]', err);
    const status = err instanceof GeminiRequestError ? err.status : 500;
    const message = err instanceof Error ? err.message : 'Failed to update progress plan.';
    res.status(status).json({ error: message });
  }
});


// ---------- LEADERBOARD & WEEKLY CHALLENGES ROUTES (NICKNAMES ONLY, NEVER EMAIL) ----------

function computeSkillLeaderboard(currentUserId: string) {
  const rows = db
    .prepare(
      `SELECT
        u.id,
        u.display_name,
        u.branch,
        u.semester,
        COALESCE(SUM(sp.skill_points), 0) AS total_skill_points,
        COUNT(CASE WHEN sp.diagnostic_taken = 1 THEN 1 END) AS tracks_tested,
        COALESCE(SUM(sp.best_score), 0) AS total_correct,
        COALESCE(SUM(sp.total_questions), 0) AS total_questions
       FROM users u
       JOIN skill_progress sp ON sp.user_id = u.id
       GROUP BY u.id
       HAVING total_skill_points > 0
       ORDER BY total_skill_points DESC, u.created_at ASC`
    )
    .all() as Array<{
    id: string;
    display_name: string;
    branch: string | null;
    semester: string | null;
    total_skill_points: number;
    tracks_tested: number;
    total_correct: number;
    total_questions: number;
  }>;

  let currentRank = 0;
  let lastPts: number | null = null;
  return rows.map((row, idx): LeaderboardEntry => {
    const pts = Number(row.total_skill_points);
    if (lastPts === null || pts < lastPts) {
      currentRank = idx + 1;
      lastPts = pts;
    }
    return {
      rank: currentRank,
      userId: row.id,
      displayName: row.display_name,
      branch: row.branch,
      semester: row.semester,
      points: pts,
      quizzesCompleted: Number(row.tracks_tested),
      averageAccuracy:
        row.total_questions > 0
          ? Math.round((Number(row.total_correct) / Number(row.total_questions)) * 100)
          : 0,
      isCurrentUser: row.id === currentUserId,
    };
  });
}

function getWeeklyChallengeSummary(user: UserRow): WeeklyChallengeSummary | null {
  if (user.learner_type !== 'college' || !user.branch || !user.semester) return null;
  const weekKey = getCurrentWeekKey();

  const weeklyQuiz = db
    .prepare(
      `SELECT id, code, title, question_count
       FROM quizzes
       WHERE is_weekly = 1 AND week_key = ?
         AND LOWER(TRIM(branch)) = LOWER(TRIM(?))
         AND LOWER(TRIM(semester)) = LOWER(TRIM(?))
       ORDER BY created_at ASC
       LIMIT 1`
    )
    .get(weekKey, user.branch, user.semester) as
    | { id: string; code: string; title: string; question_count: number }
    | undefined;

  if (!weeklyQuiz) {
    return {
      weekKey,
      branch: user.branch,
      semester: user.semester,
      code: null,
      title: null,
      questionCount: 8,
      attemptedByMe: false,
      myFirstScore: null,
      topPlayers: [],
    };
  }

  const myAttempt = db
    .prepare('SELECT score FROM attempts WHERE quiz_id = ? AND user_id = ? AND is_first_attempt = 1 LIMIT 1')
    .get(weeklyQuiz.id, user.id) as { score: number } | undefined;

  const boardRows = db
    .prepare(
      `SELECT u.id, u.display_name, u.branch, u.semester, a.points_awarded, a.score, a.total
       FROM attempts a
       JOIN users u ON u.id = a.user_id
       WHERE a.quiz_id = ? AND a.is_first_attempt = 1
       ORDER BY a.score DESC, a.created_at ASC
       LIMIT 10`
    )
    .all(weeklyQuiz.id) as Array<{
    id: string;
    display_name: string;
    branch: string | null;
    semester: string | null;
    points_awarded: number;
    score: number;
    total: number;
  }>;

  const topPlayers: LeaderboardEntry[] = boardRows.map((r, idx) => ({
    rank: idx + 1,
    userId: r.id,
    displayName: r.display_name,
    branch: r.branch,
    semester: r.semester,
    points: Number(r.points_awarded),
    quizzesCompleted: 1,
    averageAccuracy: r.total > 0 ? Math.round((Number(r.score) / Number(r.total)) * 100) : 0,
    isCurrentUser: r.id === user.id,
  }));

  return {
    weekKey,
    branch: user.branch,
    semester: user.semester,
    code: weeklyQuiz.code,
    title: weeklyQuiz.title,
    questionCount: Number(weeklyQuiz.question_count),
    attemptedByMe: Boolean(myAttempt),
    myFirstScore: myAttempt ? Number(myAttempt.score) : null,
    topPlayers,
  };
}

app.post('/api/leaderboard/weekly-challenge', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = refreshUserRow(req.user!.id);
    if (user.learner_type !== 'college' || !user.branch || !user.semester) {
      res.status(400).json({ error: 'Switch to a College student profile in Profile to join weekly branch challenges.' });
      return;
    }

    const weekKey = getCurrentWeekKey();
    const existing = db
      .prepare(
        `SELECT code FROM quizzes
         WHERE is_weekly = 1 AND week_key = ?
           AND LOWER(TRIM(branch)) = LOWER(TRIM(?))
           AND LOWER(TRIM(semester)) = LOWER(TRIM(?))
         LIMIT 1`
      )
      .get(weekKey, user.branch, user.semester) as { code: string } | undefined;

    if (existing) {
      res.json({ code: existing.code, weeklyChallenge: getWeeklyChallengeSummary(user) });
      return;
    }

    const space = getCourseSpace(user);
    const generated = await generateWeeklyChallengeQuiz({
      branch: user.branch,
      semester: user.semester,
      weekKey,
      subjects: space?.subjects.map((s) => s.name) || [],
      isMedical: isMedicalCourse(user.course),
    });

    const id = crypto.randomUUID();
    const code = generateChallengeCode();
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO quizzes (
        id, code, material_id, user_id, title, difficulty, practice_mode,
        week_key, branch, semester, is_weekly, is_readiness, question_count, questions_json, created_at
      ) VALUES (?, ?, NULL, ?, ?, 'medium', 'concept', ?, ?, ?, 1, 0, ?, ?, ?)`
    ).run(
      id,
      code,
      user.id,
      generated.title,
      weekKey,
      user.branch,
      user.semester,
      generated.questions.length,
      JSON.stringify(generated.questions),
      now
    );

    res.status(201).json({
      code,
      weeklyChallenge: getWeeklyChallengeSummary(user),
    });
  } catch (err) {
    console.error('[Weekly Challenge Error]', err);
    const status = err instanceof GeminiRequestError ? err.status : 500;
    const message = err instanceof Error ? err.message : 'Failed to create weekly challenge.';
    res.status(status).json({ error: message });
  }
});

app.get('/api/leaderboard', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = refreshUserRow(req.user!.id);
  const rankedRows = computeRankedUsers();

  const ranked: LeaderboardEntry[] = rankedRows.map((row) => ({
    rank: row.rank,
    userId: row.id,
    displayName: row.display_name,
    branch: row.branch,
    semester: row.semester,
    points: row.points,
    quizzesCompleted: Number(row.quizzes_completed),
    averageAccuracy:
      row.total_questions > 0
        ? Math.round((Number(row.total_correct) / Number(row.total_questions)) * 100)
        : 0,
    isCurrentUser: row.id === user.id,
  }));

  const topPlayers = ranked.slice(0, 10);
  const currentUserRank = ranked.find((r) => r.isCurrentUser) ?? null;

  let branchPlayers: LeaderboardEntry[] = [];
  let currentUserBranchRank: LeaderboardEntry | null = null;
  if (user.learner_type === 'college' && user.branch) {
    const branchRows = computeRankedUsers({ learnerType: 'college', branch: user.branch });
    branchPlayers = branchRows.slice(0, 10).map((row) => ({
      rank: row.rank,
      userId: row.id,
      displayName: row.display_name,
      branch: row.branch,
      semester: row.semester,
      points: row.points,
      quizzesCompleted: Number(row.quizzes_completed),
      averageAccuracy:
        row.total_questions > 0
          ? Math.round((Number(row.total_correct) / Number(row.total_questions)) * 100)
          : 0,
      isCurrentUser: row.id === user.id,
    }));
    currentUserBranchRank = branchPlayers.find((r) => r.isCurrentUser) ?? null;
  }

  const allSkillPlayers = computeSkillLeaderboard(user.id);
  const skillPlayers = allSkillPlayers.slice(0, 10);
  const currentUserSkillRank = allSkillPlayers.find((r) => r.isCurrentUser) ?? null;

  const challengeRows = db
    .prepare(
      `SELECT
        q.code,
        q.title,
        COALESCE(m.title, CASE WHEN q.is_weekly = 1 THEN 'Weekly Branch Challenge' ELSE 'Practice Quiz' END) AS material_title,
        u.display_name AS creator_name,
        q.difficulty,
        q.is_weekly,
        q.question_count,
        q.created_at,
        (SELECT COUNT(*) FROM attempts a WHERE a.quiz_id = q.id AND a.user_id = ?) AS attempted
       FROM quizzes q
       LEFT JOIN materials m ON m.id = q.material_id
       JOIN users u ON u.id = q.user_id
       WHERE q.is_readiness = 0
       ORDER BY q.created_at DESC
       LIMIT 12`
    )
    .all(user.id) as Array<{
    code: string;
    title: string;
    material_title: string;
    creator_name: string;
    difficulty: QuizDifficulty;
    is_weekly: number | null;
    question_count: number;
    created_at: string;
    attempted: number;
  }>;

  const recentChallenges: RecentChallenge[] = challengeRows.map((r) => ({
    code: r.code,
    title: r.title,
    materialTitle: r.material_title,
    creatorName: r.creator_name,
    difficulty: r.difficulty,
    questionCount: Number(r.question_count),
    createdAt: r.created_at,
    attemptedByMe: r.attempted > 0,
    isWeekly: r.is_weekly === 1,
  }));

  const payload: LeaderboardResponse = {
    topPlayers,
    currentUserRank,
    recentChallenges,
    branchPlayers,
    currentUserBranchRank,
    skillPlayers,
    currentUserSkillRank,
    weeklyChallenge: getWeeklyChallengeSummary(user),
  };

  res.json(payload);
});

registerNewFeatureRoutes(app, {
  upload,
  detectFileType,
  generateChallengeCode,
  countWords,
  refreshUserRow,
});

// Unknown API routes always return JSON
app.use('/api/*', (_req: Request, res: Response) => {
  res.status(404).type('application/json').json({ error: 'API endpoint not found.' });
});

// Dedicated JSON error handler for all /api routes (registered BEFORE Vite middleware)
app.use('/api', (err: unknown, req: Request, res: Response, _next: NextFunction) => {
  console.error('[API Unhandled Error]', req.method, req.originalUrl, err);
  const status =
    err instanceof GeminiRequestError
      ? err.status
      : typeof (err as { status?: number })?.status === 'number'
      ? (err as { status: number }).status
      : 500;
  const message = err instanceof Error ? err.message : 'An unexpected server error occurred.';
  res.status(status).type('application/json').json({ error: message });
});

async function startServer() {
  ensureDatabaseReady();
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Global fallback error handler (returns JSON for /api)
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    console.error('[Server Error]', req.method, req.originalUrl, err);
    const message = err instanceof Error ? err.message : 'An unexpected server error occurred.';
    if (req.path.startsWith('/api')) {
      res.status(500).type('application/json').json({ error: message });
      return;
    }
    res.status(500).type('application/json').json({ error: message });
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Learnova AI server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
