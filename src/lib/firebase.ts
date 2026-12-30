import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import {
  doc,
  getDoc,
  getDocFromServer,
  serverTimestamp,
  setDoc,
  updateDoc,
  deleteDoc,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration (client appears offline).');
    }
  }
}

export async function syncUserProfileToFirestore(params: {
  uid: string;
  email: string;
  nickname: string;
  learnerType: 'college' | 'other';
  setupComplete: boolean;
  course?: string;
  branch?: string;
  semester?: string;
}): Promise<void> {
  const cleanNick = params.nickname.trim().slice(0, 40);
  if (cleanNick.length < 2) return;

  const privPath = `userProfilesPrivate/${params.uid}`;
  try {
    const privRef = doc(db, 'userProfilesPrivate', params.uid);
    const snap = await getDoc(privRef);
    if (snap.exists()) {
      await updateDoc(privRef, {
        email: params.email.slice(0, 180),
        nickname: cleanNick,
        learnerType: params.learnerType,
        setupComplete: params.setupComplete,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(privRef, {
        uid: params.uid,
        email: params.email.slice(0, 180),
        nickname: cleanNick,
        learnerType: params.learnerType,
        setupComplete: params.setupComplete,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    console.warn('Private profile sync warning:', err);
    handleFirestoreError(err, OperationType.WRITE, privPath);
  }

  const pubPath = `publicProfiles/${params.uid}`;
  try {
    const pubRef = doc(db, 'publicProfiles', params.uid);
    const payload: Record<string, unknown> = {
      uid: params.uid,
      nickname: cleanNick,
      learnerType: params.learnerType,
      updatedAt: serverTimestamp(),
    };
    if (params.learnerType === 'college') {
      if (params.course) payload.course = params.course.slice(0, 80);
      if (params.branch) payload.branch = params.branch.slice(0, 80);
      if (params.semester) payload.semester = params.semester.slice(0, 40);
    }
    await setDoc(pubRef, payload);
  } catch (err) {
    console.warn('Public profile sync warning:', err);
    handleFirestoreError(err, OperationType.WRITE, pubPath);
  }
}

export async function syncCourseSpaceToFirestore(params: {
  uid: string;
  course: string;
  branch: string;
  semester: string;
  syllabusSource?: string;
  subjects: Array<{ id: string; name: string; source: string; notes?: string }>;
}): Promise<void> {
  const path = `courseSpaces/${params.uid}`;
  try {
    const payload: Record<string, unknown> = {
      uid: params.uid,
      course: params.course.slice(0, 80),
      branch: params.branch.slice(0, 80),
      semester: params.semester.slice(0, 40),
      subjects: params.subjects.slice(0, 40).map((s) => ({
        id: String(s.id).slice(0, 64),
        name: String(s.name).slice(0, 120),
        source: String(s.source || 'ai_suggested').slice(0, 32),
      })),
      updatedAt: serverTimestamp(),
    };
    if (params.syllabusSource) {
      payload.syllabusSource = params.syllabusSource.slice(0, 160);
    }
    await setDoc(doc(db, 'courseSpaces', params.uid), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function syncMaterialMetaToFirestore(params: {
  uid: string;
  id: string;
  title: string;
  sourceType: 'pdf' | 'txt' | 'image' | 'notes';
  summary?: string;
  wordCount: number;
}): Promise<void> {
  const path = `userMaterials/${params.uid}/items/${params.id}`;
  try {
    await setDoc(doc(db, 'userMaterials', params.uid, 'items', params.id), {
      id: params.id,
      uid: params.uid,
      title: params.title.slice(0, 160),
      sourceType: params.sourceType,
      summary: (params.summary ?? '').slice(0, 1000),
      wordCount: Math.max(0, Math.min(500000, Math.round(params.wordCount))),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteMaterialMetaFromFirestore(uid: string, id: string): Promise<void> {
  const path = `userMaterials/${uid}/items/${id}`;
  try {
    await deleteDoc(doc(db, 'userMaterials', uid, 'items', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function syncSkillProgressToFirestore(params: {
  uid: string;
  skillId: string;
  skillTitle: string;
  level: 'beginner' | 'intermediate' | 'advanced';
  score: number;
  total: number;
}): Promise<void> {
  const path = `skillProgress/${params.uid}/tracks/${params.skillId}`;
  try {
    await setDoc(doc(db, 'skillProgress', params.uid, 'tracks', params.skillId), {
      uid: params.uid,
      skillId: params.skillId.slice(0, 64),
      skillTitle: params.skillTitle.slice(0, 100),
      level: params.level,
      score: Math.max(0, Math.min(100, Math.round(params.score))),
      total: Math.max(0, Math.min(100, Math.round(params.total))),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}
