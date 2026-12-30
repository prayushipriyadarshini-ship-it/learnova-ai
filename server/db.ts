import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { OFFICIAL_CERTIFICATIONS } from '../src/shared/catalog.ts';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'learnova.db');
export const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

function ensureColumn(table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function ensureDatabaseReady(): void {
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    firebase_uid TEXT UNIQUE,
    display_name TEXT NOT NULL,
    normalized_name TEXT NOT NULL UNIQUE,
    email TEXT,
    photo_url TEXT,
    learner_type TEXT NOT NULL DEFAULT 'other' CHECK (learner_type IN ('college', 'other')),
    setup_complete INTEGER NOT NULL DEFAULT 0 CHECK (setup_complete IN (0, 1)),
    course TEXT,
    branch TEXT,
    semester TEXT,
    points INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS materials (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    source_type TEXT NOT NULL CHECK (source_type IN ('pdf', 'txt', 'image', 'notes')),
    original_filename TEXT,
    file_size INTEGER NOT NULL DEFAULT 0,
    content TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    topics_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS quizzes (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    material_id TEXT,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    difficulty TEXT NOT NULL CHECK (difficulty IN ('easy', 'medium', 'hard')),
    practice_mode TEXT NOT NULL DEFAULT 'concept',
    skill_id TEXT,
    week_key TEXT,
    branch TEXT,
    semester TEXT,
    is_weekly INTEGER NOT NULL DEFAULT 0,
    is_readiness INTEGER NOT NULL DEFAULT 0,
    question_count INTEGER NOT NULL,
    questions_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS attempts (
    id TEXT PRIMARY KEY,
    quiz_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    is_first_attempt INTEGER NOT NULL CHECK (is_first_attempt IN (0, 1)),
    answers_json TEXT NOT NULL,
    score INTEGER NOT NULL,
    total INTEGER NOT NULL,
    points_awarded INTEGER NOT NULL,
    results_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS topic_results (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    material_id TEXT,
    quiz_id TEXT NOT NULL,
    attempt_id TEXT NOT NULL,
    topic TEXT NOT NULL,
    correct INTEGER NOT NULL,
    total INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE,
    FOREIGN KEY (attempt_id) REFERENCES attempts(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS flashcard_sets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    material_id TEXT NOT NULL,
    cards_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (user_id, material_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (material_id) REFERENCES materials(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS mind_maps (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    material_id TEXT NOT NULL,
    tree_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (user_id, material_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (material_id) REFERENCES materials(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS doubt_messages (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    material_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    meta_json TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (material_id) REFERENCES materials(id) ON DELETE CASCADE
  );

  DROP TABLE IF EXISTS revision_plans;
  DROP TABLE IF EXISTS material_revision_plans;

  CREATE TABLE IF NOT EXISTS progress_plans (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL UNIQUE,
    signature TEXT NOT NULL,
    plan_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS quiz_sessions (
    id TEXT PRIMARY KEY,
    quiz_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    answers_json TEXT NOT NULL DEFAULT '{}',
    results_json TEXT NOT NULL DEFAULT '{}',
    score INTEGER NOT NULL DEFAULT 0,
    streak INTEGER NOT NULL DEFAULT 0,
    max_streak INTEGER NOT NULL DEFAULT 0,
    completed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS course_spaces (
    user_id TEXT PRIMARY KEY,
    course TEXT NOT NULL,
    branch TEXT NOT NULL,
    semester TEXT NOT NULL,
    subjects_json TEXT NOT NULL DEFAULT '[]',
    syllabus_filename TEXT,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS skill_progress (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    skill_id TEXT NOT NULL,
    level TEXT NOT NULL CHECK (level IN ('beginner', 'intermediate', 'advanced')),
    best_score INTEGER NOT NULL DEFAULT 0,
    total_questions INTEGER NOT NULL DEFAULT 0,
    skill_points INTEGER NOT NULL DEFAULT 0,
    diagnostic_taken INTEGER NOT NULL DEFAULT 0,
    recommendations_json TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL,
    UNIQUE (user_id, skill_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS exam_plans (
    user_id TEXT PRIMARY KEY,
    exam_name TEXT NOT NULL,
    exam_date TEXT NOT NULL,
    paper_filename TEXT,
    paper_topics_json TEXT NOT NULL DEFAULT '[]',
    plan_json TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS readiness_records (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    target_semester TEXT NOT NULL,
    score INTEGER NOT NULL,
    total INTEGER NOT NULL,
    readiness_label TEXT NOT NULL,
    plan_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (user_id, target_semester),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS skill_diagnostics (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    skill_id TEXT NOT NULL,
    questions_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS subject_modules (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    subject_id TEXT NOT NULL,
    module_number INTEGER NOT NULL,
    name TEXT NOT NULL,
    subtopics_json TEXT NOT NULL DEFAULT '[]',
    subtopics_source TEXT NOT NULL DEFAULT 'none' CHECK (subtopics_source IN ('syllabus', 'notes', 'none')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS module_files (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    subject_id TEXT NOT NULL,
    module_id TEXT NOT NULL,
    file_role TEXT NOT NULL CHECK (file_role IN ('syllabus', 'notes', 'question_bank')),
    source_type TEXT NOT NULL CHECK (source_type IN ('pdf', 'txt', 'image', 'notes')),
    original_filename TEXT NOT NULL,
    file_size INTEGER NOT NULL DEFAULT 0,
    content TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (user_id, module_id, file_role),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (module_id) REFERENCES subject_modules(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS subject_previous_papers (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    subject_id TEXT NOT NULL,
    original_filename TEXT NOT NULL,
    source_type TEXT NOT NULL CHECK (source_type IN ('pdf', 'txt', 'image', 'notes')),
    file_size INTEGER NOT NULL DEFAULT 0,
    content TEXT NOT NULL,
    matched_questions_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS module_study_results (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    subject_id TEXT NOT NULL,
    subject_name TEXT NOT NULL,
    module_id TEXT NOT NULL,
    module_name TEXT NOT NULL,
    subtopic TEXT NOT NULL,
    tool_type TEXT NOT NULL CHECK (tool_type IN ('quiz', 'flashcards', 'mindmap')),
    score INTEGER,
    total INTEGER,
    mastery_count INTEGER,
    payload_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS youtube_cache (
    skill_id TEXT PRIMARY KEY,
    query TEXT NOT NULL,
    items_json TEXT NOT NULL DEFAULT '[]',
    fetched_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS skill_certifications (
    id TEXT PRIMARY KEY,
    skill_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    title TEXT NOT NULL,
    official_url TEXT NOT NULL,
    level TEXT NOT NULL CHECK (level IN ('beginner', 'intermediate', 'advanced')),
    cost_note TEXT,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS official_certifications_catalog (
    id TEXT PRIMARY KEY,
    skill_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    title TEXT NOT NULL,
    official_url TEXT NOT NULL,
    level TEXT NOT NULL CHECK (level IN ('beginner', 'intermediate', 'advanced')),
    pricing_tier TEXT NOT NULL CHECK (pricing_tier IN ('free', 'paid')),
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS placement_practice_sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    skill_id TEXT NOT NULL,
    level TEXT NOT NULL CHECK (level IN ('easy', 'medium', 'hard')),
    seconds_per_question INTEGER NOT NULL DEFAULT 60,
    questions_json TEXT NOT NULL,
    answers_json TEXT NOT NULL DEFAULT '{}',
    started_at TEXT NOT NULL,
    completed_at TEXT,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS placement_question_history (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    skill_id TEXT NOT NULL,
    question_hash TEXT NOT NULL,
    question_stem TEXT NOT NULL,
    level TEXT NOT NULL CHECK (level IN ('easy', 'medium', 'hard')),
    answered_at TEXT NOT NULL,
    UNIQUE (user_id, skill_id, question_hash),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS placement_practice_results (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    skill_id TEXT NOT NULL,
    skill_title TEXT NOT NULL,
    level TEXT NOT NULL CHECK (level IN ('easy', 'medium', 'hard')),
    score INTEGER NOT NULL,
    total INTEGER NOT NULL,
    accuracy INTEGER NOT NULL,
    time_spent_seconds INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS subject_syllabi (
    user_id TEXT NOT NULL,
    subject_id TEXT NOT NULL,
    source_type TEXT NOT NULL CHECK (source_type IN ('pdf', 'txt', 'image', 'notes')),
    original_filename TEXT NOT NULL,
    file_size INTEGER NOT NULL DEFAULT 0,
    storage_path TEXT,
    mime_type TEXT,
    gemini_file_name TEXT,
    gemini_file_uri TEXT,
    gemini_expires_at TEXT,
    content TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, subject_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  `);

  // Safe additive migrations for pre-existing databases
  ensureColumn('users', 'firebase_uid', 'TEXT');
  ensureColumn('users', 'email', 'TEXT');
  ensureColumn('users', 'photo_url', 'TEXT');
  ensureColumn('users', 'learner_type', "TEXT NOT NULL DEFAULT 'other'");
  ensureColumn('users', 'setup_complete', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('users', 'course', 'TEXT');
  ensureColumn('users', 'branch', 'TEXT');
  ensureColumn('users', 'semester', 'TEXT');

  ensureColumn('materials', 'storage_path', 'TEXT');
  ensureColumn('materials', 'mime_type', 'TEXT');
  ensureColumn('materials', 'gemini_file_name', 'TEXT');
  ensureColumn('materials', 'gemini_file_uri', 'TEXT');
  ensureColumn('materials', 'gemini_expires_at', 'TEXT');

  ensureColumn('subject_modules', 'subtopics_edited', 'INTEGER NOT NULL DEFAULT 0');

  ensureColumn('module_files', 'storage_path', 'TEXT');
  ensureColumn('module_files', 'mime_type', 'TEXT');
  ensureColumn('module_files', 'gemini_file_name', 'TEXT');
  ensureColumn('module_files', 'gemini_file_uri', 'TEXT');

  ensureColumn('skill_certifications', 'pricing_tier', "TEXT NOT NULL DEFAULT 'paid'");
  ensureColumn('module_files', 'gemini_expires_at', 'TEXT');

  ensureColumn('subject_previous_papers', 'storage_path', 'TEXT');
  ensureColumn('subject_previous_papers', 'mime_type', 'TEXT');
  ensureColumn('subject_previous_papers', 'gemini_file_name', 'TEXT');
  ensureColumn('subject_previous_papers', 'gemini_file_uri', 'TEXT');
  ensureColumn('subject_previous_papers', 'gemini_expires_at', 'TEXT');

  ensureColumn('quizzes', 'practice_mode', "TEXT NOT NULL DEFAULT 'concept'");
  ensureColumn('quizzes', 'skill_id', 'TEXT');
  ensureColumn('quizzes', 'week_key', 'TEXT');
  ensureColumn('quizzes', 'branch', 'TEXT');
  ensureColumn('quizzes', 'semester', 'TEXT');
  ensureColumn('quizzes', 'is_weekly', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('quizzes', 'is_readiness', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('quizzes', 'subject_id', 'TEXT');
  ensureColumn('quizzes', 'subject_name', 'TEXT');
  ensureColumn('quizzes', 'module_id', 'TEXT');
  ensureColumn('quizzes', 'module_name', 'TEXT');
  ensureColumn('quizzes', 'subtopic', 'TEXT');

  ensureColumn('topic_results', 'subject_id', 'TEXT');
  ensureColumn('topic_results', 'module_id', 'TEXT');
  ensureColumn('topic_results', 'subtopic', 'TEXT');

  // Safely relax NOT NULL constraint on material_id in legacy databases for weekly/readiness quizzes
  const quizzesCols = db.prepare('PRAGMA table_info(quizzes)').all() as Array<{ name: string; notnull: number }>;
  const topicCols = db.prepare('PRAGMA table_info(topic_results)').all() as Array<{ name: string; notnull: number }>;
  const needsQuizzesRebuild = quizzesCols.some((c) => c.name === 'material_id' && c.notnull === 1);
  const needsTopicsRebuild = topicCols.some((c) => c.name === 'material_id' && c.notnull === 1);

  if (needsQuizzesRebuild || needsTopicsRebuild) {
    db.pragma('foreign_keys = OFF');
    try {
      const migrateTx = db.transaction(() => {
        if (needsQuizzesRebuild) {
          db.exec(`
            CREATE TABLE quizzes_new (
              id TEXT PRIMARY KEY,
              code TEXT NOT NULL UNIQUE,
              material_id TEXT,
              user_id TEXT NOT NULL,
              title TEXT NOT NULL,
              difficulty TEXT NOT NULL CHECK (difficulty IN ('easy', 'medium', 'hard')),
              practice_mode TEXT NOT NULL DEFAULT 'concept',
              skill_id TEXT,
              week_key TEXT,
              branch TEXT,
              semester TEXT,
              is_weekly INTEGER NOT NULL DEFAULT 0,
              is_readiness INTEGER NOT NULL DEFAULT 0,
              question_count INTEGER NOT NULL,
              questions_json TEXT NOT NULL,
              created_at TEXT NOT NULL,
              FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );
            INSERT INTO quizzes_new (
              id, code, material_id, user_id, title, difficulty, practice_mode,
              skill_id, week_key, branch, semester, is_weekly, is_readiness,
              question_count, questions_json, created_at
            )
            SELECT
              id, code, material_id, user_id, title, difficulty, practice_mode,
              skill_id, week_key, branch, semester, is_weekly, is_readiness,
              question_count, questions_json, created_at
            FROM quizzes;
            DROP TABLE quizzes;
            ALTER TABLE quizzes_new RENAME TO quizzes;
          `);
        }
        if (needsTopicsRebuild) {
          db.exec(`
            CREATE TABLE topic_results_new (
              id TEXT PRIMARY KEY,
              user_id TEXT NOT NULL,
              material_id TEXT,
              quiz_id TEXT NOT NULL,
              attempt_id TEXT NOT NULL,
              topic TEXT NOT NULL,
              correct INTEGER NOT NULL,
              total INTEGER NOT NULL,
              created_at TEXT NOT NULL,
              FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
              FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE,
              FOREIGN KEY (attempt_id) REFERENCES attempts(id) ON DELETE CASCADE
            );
            INSERT INTO topic_results_new (
              id, user_id, material_id, quiz_id, attempt_id, topic, correct, total, created_at
            )
            SELECT
              id, user_id, material_id, quiz_id, attempt_id, topic, correct, total, created_at
            FROM topic_results;
            DROP TABLE topic_results;
            ALTER TABLE topic_results_new RENAME TO topic_results;
          `);
        }
      });
      migrateTx();
    } finally {
      db.pragma('foreign_keys = ON');
    }
  }

  db.exec(`
  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_firebase_uid ON users(firebase_uid) WHERE firebase_uid IS NOT NULL;
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_materials_user ON materials(user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_quizzes_code ON quizzes(code);
  CREATE INDEX IF NOT EXISTS idx_quizzes_user ON quizzes(user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_quizzes_weekly ON quizzes(week_key, branch, semester, is_weekly);
  CREATE INDEX IF NOT EXISTS idx_attempts_quiz_user ON attempts(quiz_id, user_id);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_attempts_unique_first ON attempts(quiz_id, user_id) WHERE is_first_attempt = 1;
  CREATE INDEX IF NOT EXISTS idx_quiz_sessions_user ON quiz_sessions(quiz_id, user_id);
  CREATE INDEX IF NOT EXISTS idx_topic_results_user ON topic_results(user_id);
  CREATE INDEX IF NOT EXISTS idx_doubt_user_material ON doubt_messages(user_id, material_id, created_at ASC);
  CREATE INDEX IF NOT EXISTS idx_skill_progress_user ON skill_progress(user_id);
  CREATE INDEX IF NOT EXISTS idx_subject_modules_lookup ON subject_modules(user_id, subject_id, module_number);
  CREATE INDEX IF NOT EXISTS idx_module_files_lookup ON module_files(user_id, subject_id, module_id);
  CREATE INDEX IF NOT EXISTS idx_prev_papers_lookup ON subject_previous_papers(user_id, subject_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_module_results_lookup ON module_study_results(user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_skill_certs_lookup ON skill_certifications(skill_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_official_certs_lookup ON official_certifications_catalog(skill_id, pricing_tier);
  CREATE INDEX IF NOT EXISTS idx_placement_sessions_user ON placement_practice_sessions(user_id, skill_id);
  CREATE INDEX IF NOT EXISTS idx_placement_history_lookup ON placement_question_history(user_id, skill_id, answered_at DESC);
  CREATE INDEX IF NOT EXISTS idx_placement_results_user ON placement_practice_results(user_id, created_at DESC);
  `);

  // Idempotently seed the verified Free and Paid official certifications provided by the user.
  const upsertCert = db.prepare(`
    INSERT INTO official_certifications_catalog (
      id, skill_id, provider, title, official_url, level, pricing_tier, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      skill_id = excluded.skill_id,
      provider = excluded.provider,
      title = excluded.title,
      official_url = excluded.official_url,
      level = excluded.level,
      pricing_tier = excluded.pricing_tier
  `);
  const seedNow = '2026-01-01T00:00:00.000Z';
  const seedTx = db.transaction(() => {
    for (const c of OFFICIAL_CERTIFICATIONS) {
      upsertCert.run(c.id, c.skillId, c.provider, c.title, c.officialUrl, c.level, c.pricingTier, seedNow);
    }
  });
  seedTx();
}

ensureDatabaseReady();

export interface UserRow {
  id: string;
  firebase_uid: string | null;
  display_name: string;
  normalized_name: string;
  email: string | null;
  photo_url: string | null;
  learner_type: 'college' | 'other';
  setup_complete: number;
  course: string | null;
  branch: string | null;
  semester: string | null;
  points: number;
  created_at: string;
}

export interface StoredQuizQuestion {
  id: string;
  topic: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  level?: 'beginner' | 'intermediate' | 'advanced';
}
