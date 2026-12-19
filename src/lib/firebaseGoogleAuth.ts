import {
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import { auth, syncFirebaseUserProfile } from './firebase';

export const SCOPES = [
  'https://mail.google.com/',
  'https://www.googleapis.com/auth/gmail.addons.current.action.compose',
  'https://www.googleapis.com/auth/gmail.addons.current.message.action',
  'https://www.googleapis.com/auth/gmail.addons.current.message.metadata',
  'https://www.googleapis.com/auth/gmail.addons.current.message.readonly',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/gmail.insert',
  'https://www.googleapis.com/auth/gmail.labels',
  'https://www.googleapis.com/auth/gmail.metadata',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.settings.basic',
  'https://www.googleapis.com/auth/gmail.settings.sharing',
] as const;

function buildGoogleProvider(
  promptMode: string = 'consent select_account',
  includeGmailScopes: boolean = true
): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  if (includeGmailScopes) {
    for (const scope of SCOPES) {
      provider.addScope(scope);
    }
  } else {
    provider.addScope('email');
    provider.addScope('profile');
  }
  provider.setCustomParameters({ prompt: promptMode });
  return provider;
}

let isSigningIn = false;
// Store OAuth access tokens strictly in memory (never in localStorage or sessionStorage).
let cachedAccessToken: string | null = null;
let cachedUser: User | null = null;

export function getCachedAccessToken(): string | null {
  return cachedAccessToken;
}

export function getCachedGoogleUser(): User | null {
  return cachedUser;
}

export async function getFreshFirebaseIdToken(): Promise<string | null> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) return null;
  return user.getIdToken();
}

export function isRunningInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function initAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
): () => void {
  void getRedirectResult(auth)
    .then((result) => {
      if (!result) return;
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (credential?.accessToken) {
        cachedAccessToken = credential.accessToken;
        cachedUser = result.user;
        void syncFirebaseUserProfile(result.user).catch(() => {});
        onAuthSuccess?.(result.user, cachedAccessToken);
      }
    })
    .catch(() => {
      // Ignore stale redirect errors on initial load
    });

  return onAuthStateChanged(auth, (user) => {
    if (user) {
      cachedUser = user;
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedUser = null;
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
}

export interface GoogleSignInResult {
  user: User;
  accessToken: string;
  idToken?: string;
  firebaseIdToken?: string;
  redirecting?: boolean;
}

export interface GoogleSignInOptions {
  includeGmailScopes?: boolean;
}

export async function consumeGoogleRedirectResult(): Promise<GoogleSignInResult | null> {
  try {
    const result = await getRedirectResult(auth);
    if (!result) return null;
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const firebaseIdToken = await result.user.getIdToken().catch(() => undefined);
    if (credential?.accessToken) {
      cachedAccessToken = credential.accessToken;
    }
    cachedUser = result.user;
    void syncFirebaseUserProfile(result.user).catch(() => {});
    if (!credential?.accessToken && !credential?.idToken && !firebaseIdToken) {
      return null;
    }
    return {
      user: result.user,
      accessToken: credential?.accessToken ?? '',
      idToken: credential?.idToken ?? undefined,
      firebaseIdToken,
    };
  } catch {
    return null;
  }
}

export async function googleSignIn(
  promptMode: string = 'consent select_account',
  options?: GoogleSignInOptions
): Promise<GoogleSignInResult | null> {
  const includeGmailScopes = options?.includeGmailScopes ?? true;
  isSigningIn = true;
  const provider = buildGoogleProvider(promptMode, includeGmailScopes);
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const firebaseIdToken = await result.user.getIdToken().catch(() => undefined);
    if (includeGmailScopes && !credential?.accessToken) {
      throw new Error('لم يتم استلام تصريح الوصول من حساب Google.');
    }
    if (!credential?.accessToken && !credential?.idToken && !firebaseIdToken) {
      throw new Error('لم يتم استلام تصريح التحقق من حساب Google.');
    }
    if (credential?.accessToken) {
      cachedAccessToken = credential.accessToken;
    }
    cachedUser = result.user;
    void syncFirebaseUserProfile(result.user).catch(() => {});
    return {
      user: result.user,
      accessToken: credential?.accessToken ?? '',
      idToken: credential?.idToken ?? undefined,
      firebaseIdToken,
    };
  } catch (error: unknown) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code || '')
        : '';

    if (code === 'auth/popup-blocked') {
      if (!isRunningInIframe()) {
        await signInWithRedirect(auth, provider);
        return null;
      }
      const wrapped = new Error(
        'حظر المتصفح النافذة المنبثقة داخل إطار المعاينة. اضغط "فتح التطبيق في متصفح مباشر" أدناه لإتمام موافقة Google.'
      ) as Error & { code?: string };
      wrapped.code = 'POPUP_BLOCKED_IN_IFRAME';
      throw wrapped;
    }

    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      const wrapped = new Error('تم إغلاق نافذة موافقة Google قبل الإتمام.') as Error & {
        code?: string;
      };
      wrapped.code = 'POPUP_CLOSED';
      throw wrapped;
    }

    throw error;
  } finally {
    isSigningIn = false;
  }
}

export async function googleLogout(): Promise<void> {
  cachedAccessToken = null;
  cachedUser = null;
  await signOut(auth);
}
