import type { NextFunction, Request, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { db, ensureDatabaseReady, type UserRow } from './db.ts';

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

function loadFirebaseProjectId(): string {
  const envId = process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT;
  if (envId && envId.trim()) return envId.trim();
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const raw = fs.readFileSync(cfgPath, 'utf8');
    const parsed = JSON.parse(raw) as FirebaseAppletConfig;
    if (parsed.projectId && parsed.projectId.trim()) {
      return parsed.projectId.trim();
    }
  } catch (err) {
    console.error('[Firebase Auth] Failed to read firebase-applet-config.json:', err);
  }
  throw new Error('Firebase projectId is missing. Please check firebase-applet-config.json.');
}

function getFirebaseAdminAuth() {
  if (getApps().length === 0) {
    const projectId = loadFirebaseProjectId();
    initializeApp({ projectId });
  }
  return getAuth();
}

export interface AuthenticatedRequest extends Request {
  firebaseToken?: DecodedIdToken;
  user?: UserRow;
}

function buildInitialNickname(decoded: DecodedIdToken): string {
  const base = (decoded.name || decoded.email?.split('@')[0] || 'Learner')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 32);
  return base.length >= 2 ? base : 'Learner';
}

function ensureUniqueNormalizedName(preferred: string, excludeUserId?: string): string {
  const baseNorm = preferred.toLowerCase().trim() || 'learner';
  let candidate = baseNorm;
  for (let i = 0; i < 20; i++) {
    const row = db
      .prepare('SELECT id FROM users WHERE normalized_name = ?')
      .get(candidate) as { id: string } | undefined;
    if (!row || (excludeUserId && row.id === excludeUserId)) {
      return candidate;
    }
    const suffix = `-${crypto.randomBytes(2).toString('hex')}`;
    candidate = `${baseNorm.slice(0, 34)}${suffix}`;
  }
  return `${baseNorm.slice(0, 28)}-${crypto.randomBytes(4).toString('hex')}`;
}

export function getOrProvisionUser(decoded: DecodedIdToken): UserRow {
  ensureDatabaseReady();
  const uid = decoded.uid;
  const email = typeof decoded.email === 'string' ? decoded.email.trim() : null;
  const photoUrl = typeof decoded.picture === 'string' ? decoded.picture.trim() : null;

  let row = db
    .prepare(
      `SELECT id, firebase_uid, display_name, normalized_name, email, photo_url,
              learner_type, setup_complete, course, branch, semester, points, created_at
       FROM users WHERE firebase_uid = ?`
    )
    .get(uid) as UserRow | undefined;

  if (row) {
    // Keep email/photo fresh without overwriting chosen nickname or setup fields
    if ((email && row.email !== email) || (photoUrl && row.photo_url !== photoUrl)) {
      db.prepare('UPDATE users SET email = COALESCE(?, email), photo_url = COALESCE(?, photo_url) WHERE id = ?').run(
        email,
        photoUrl,
        row.id
      );
      row = {
        ...row,
        email: email ?? row.email,
        photo_url: photoUrl ?? row.photo_url,
      };
    }
    return row;
  }

  const now = new Date().toISOString();
  const id = uid; // Key strictly by verified Firebase uid for clean consistency
  const displayName = buildInitialNickname(decoded);
  const normalizedName = ensureUniqueNormalizedName(displayName);

  // Check if a user row with this id already exists without firebase_uid
  const existingById = db
    .prepare('SELECT id FROM users WHERE id = ?')
    .get(id) as { id: string } | undefined;

  if (existingById) {
    db.prepare(
      'UPDATE users SET firebase_uid = ?, email = COALESCE(?, email), photo_url = COALESCE(?, photo_url) WHERE id = ?'
    ).run(uid, email, photoUrl, id);
    return db
      .prepare(
        `SELECT id, firebase_uid, display_name, normalized_name, email, photo_url,
                learner_type, setup_complete, course, branch, semester, points, created_at
         FROM users WHERE id = ?`
      )
      .get(id) as UserRow;
  }

  db.prepare(
    `INSERT INTO users (
      id, firebase_uid, display_name, normalized_name, email, photo_url,
      learner_type, setup_complete, course, branch, semester, points, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'other', 0, NULL, NULL, NULL, 0, ?)`
  ).run(id, uid, displayName, normalizedName, email, photoUrl, now);

  return {
    id,
    firebase_uid: uid,
    display_name: displayName,
    normalized_name: normalizedName,
    email,
    photo_url: photoUrl,
    learner_type: 'other',
    setup_complete: 0,
    course: null,
    branch: null,
    semester: null,
    points: 0,
    created_at: now,
  };
}

export async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).type('application/json').json({
        error: 'Authentication required. Please continue with Google to sign in.',
      });
      return;
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      res.status(401).type('application/json').json({
        error: 'Missing authentication token. Please sign in again.',
      });
      return;
    }

    const decoded = await getFirebaseAdminAuth().verifyIdToken(token);
    req.firebaseToken = decoded;
    req.user = getOrProvisionUser(decoded);
    next();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('[Firebase Auth] Token verification failed:', msg);
    if (msg.toLowerCase().includes('expired')) {
      res.status(401).type('application/json').json({
        error: 'Your sign-in session expired. Please sign in again.',
      });
      return;
    }
    res.status(401).type('application/json').json({
      error: 'Invalid sign-in token. Please continue with Google again.',
    });
  }
}

export function getNormalizedNameForUpdate(userId: string, desiredName: string): string {
  return ensureUniqueNormalizedName(desiredName, userId);
}
