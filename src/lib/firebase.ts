import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, type User } from 'firebase/auth';
import {
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(firebaseApp);

function createFirestoreInstance(): Firestore {
  try {
    return initializeFirestore(
      firebaseApp,
      { experimentalForceLongPolling: true },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createFirestoreInstance();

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

async function testConnection(retried = false) {
  if (typeof window === 'undefined') return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    window.addEventListener(
      'online',
      () => {
        void testConnection(true);
      },
      { once: true }
    );
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      if (!retried) {
        window.setTimeout(() => {
          void testConnection(true);
        }, 1500);
        return;
      }
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('User must be signed in.');
  }
  const token = await user.getIdToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_\-]+$/;

export async function syncFirebaseUserProfile(user: User): Promise<void> {
  if (!user.uid || !user.email || !user.emailVerified || !VALID_ID_REGEX.test(user.uid)) {
    return;
  }
  const path = `users/${user.uid}`;
  const docRef = doc(db, 'users', user.uid);
  const displayName = (user.displayName || user.email.split('@')[0] || 'User').slice(0, 120);
  const email = user.email.slice(0, 254);
  const photoUrl = (user.photoURL || '').slice(0, 500);

  try {
    const existingSnap = await getDoc(docRef);
    if (!existingSnap.exists()) {
      await setDoc(docRef, {
        uid: user.uid,
        email,
        displayName,
        photoUrl,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(docRef, {
        email,
        displayName,
        photoUrl,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface FirestoreCloudSummary {
  ownerId: string;
  accountId: string;
  businessName: string;
  partiesCount: number;
  invoicesCount: number;
  updatedAtIso: string | null;
}

export async function getFirestoreCloudSummary(): Promise<FirestoreCloudSummary | null> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user || !user.emailVerified || !VALID_ID_REGEX.test(user.uid)) {
    return null;
  }
  const backupId = 'primary';
  const path = `users/${user.uid}/backups/${backupId}`;
  const docRef = doc(db, 'users', user.uid, 'backups', backupId);
  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    const updatedRaw = data.updatedAt as { toDate?: () => Date } | undefined;
    return {
      ownerId: String(data.ownerId || user.uid),
      accountId: String(data.accountId || ''),
      businessName: String(data.businessName || ''),
      partiesCount: Number(data.partiesCount || 0),
      invoicesCount: Number(data.invoicesCount || 0),
      updatedAtIso:
        updatedRaw && typeof updatedRaw.toDate === 'function'
          ? updatedRaw.toDate().toISOString()
          : null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveFirestoreCloudSummary(params: {
  accountId: string;
  businessName: string;
  partiesCount: number;
  invoicesCount: number;
}): Promise<boolean> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user || !user.emailVerified || !VALID_ID_REGEX.test(user.uid)) {
    return false;
  }
  const cleanAccountId = params.accountId.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 128);
  if (!cleanAccountId || !VALID_ID_REGEX.test(cleanAccountId)) {
    return false;
  }

  const backupId = 'primary';
  const path = `users/${user.uid}/backups/${backupId}`;
  const docRef = doc(db, 'users', user.uid, 'backups', backupId);
  const businessName = (params.businessName || 'الفريداوي للحديد والصلب').slice(0, 160);
  const partiesCount = Math.max(0, Math.min(1000000, Math.round(params.partiesCount)));
  const invoicesCount = Math.max(0, Math.min(1000000, Math.round(params.invoicesCount)));

  try {
    await syncFirebaseUserProfile(user);
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      await setDoc(docRef, {
        ownerId: user.uid,
        accountId: cleanAccountId,
        businessName,
        partiesCount,
        invoicesCount,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(docRef, {
        accountId: cleanAccountId,
        businessName,
        partiesCount,
        invoicesCount,
        updatedAt: serverTimestamp(),
      });
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteFirestoreCloudSummary(): Promise<void> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user || !user.emailVerified || !VALID_ID_REGEX.test(user.uid)) {
    return;
  }
  const backupId = 'primary';
  const path = `users/${user.uid}/backups/${backupId}`;
  const docRef = doc(db, 'users', user.uid, 'backups', backupId);
  try {
    await deleteDoc(docRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
