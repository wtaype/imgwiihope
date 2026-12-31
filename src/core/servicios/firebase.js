// src/core/servicios/firebase.js
// Singleton 100% lazy de Firebase para ImgWii (estilo kidwii-web)
// 0 KB de Firebase bloqueando el primer render de /

import { configurar } from '@semillas';

export const firebaseConfig = {
  apiKey: import.meta.env.PUBLIC_FIREBASE_API_KEY || '',
  authDomain: import.meta.env.PUBLIC_FIREBASE_AUTH_DOMAIN || '',
  projectId: import.meta.env.PUBLIC_FIREBASE_PROJECT_ID || configurar.id || '',
  messagingSenderId: import.meta.env.PUBLIC_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: import.meta.env.PUBLIC_FIREBASE_APP_ID || ''
};

export const hasFirebaseConfig = () => Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);

let _app = null;
let _authKit = null;
let _dbKit = null;
let _appCheck = null;

async function ensureApp() {
  if (!hasFirebaseConfig()) {
    throw new Error('Faltan variables PUBLIC_FIREBASE_* en .env');
  }
  if (_app) return _app;
  const { initializeApp, getApps } = await import('firebase/app');
  _app = getApps()[0] || initializeApp(firebaseConfig);
  return _app;
}

async function initAppCheckOpcional(app) {
  if (_appCheck) return _appCheck;
  const siteKey = import.meta.env.PUBLIC_RECAPTCHA_WEB;
  if (typeof window === 'undefined' || !siteKey) return null;

  if (import.meta.env.DEV && ['localhost', '127.0.0.1'].includes(location.hostname)) {
    self.FIREBASE_APPCHECK_DEBUG_TOKEN = import.meta.env.PUBLIC_APPCHECK_DEBUG_TOKEN || true;
  }

  try {
    const { initializeAppCheck, ReCaptchaEnterpriseProvider } = await import('firebase/app-check');
    _appCheck = initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(siteKey),
      isTokenAutoRefreshEnabled: true
    });
  } catch (err) {
    console.warn('[Firebase AppCheck]', err?.message || err);
  }
  return _appCheck;
}

/** Carga diferida de Firebase Auth + GoogleAuthProvider. */
export function loadAuth() {
  if (_authKit) return Promise.resolve(_authKit);
  _authKit = (async () => {
    const [app, fbAuth] = await Promise.all([ensureApp(), import('firebase/auth')]);
    await initAppCheckOpcional(app);
    return {
      auth: fbAuth.getAuth(app),
      googleProvider: new fbAuth.GoogleAuthProvider(),
      hasFirebaseConfig,
      ...fbAuth
    };
  })().catch((err) => {
    _authKit = null;
    throw err;
  });
  return _authKit;
}

/** Carga diferida de Firestore Lite (súper ligero, ~71% menos JS). */
export function loadDb() {
  if (_dbKit) return Promise.resolve(_dbKit);
  _dbKit = (async () => {
    const [app, fbDb] = await Promise.all([ensureApp(), import('firebase/firestore/lite')]);
    await initAppCheckOpcional(app);
    return { db: fbDb.getFirestore(app), ...fbDb };
  })().catch((err) => {
    _dbKit = null;
    throw err;
  });
  return _dbKit;
}

/** Devuelve headers Authorization + X-Firebase-AppCheck (si existe) para /api/media. */
export async function obtenerHeadersAuth(conJson = false) {
  const { auth } = await loadAuth();
  await auth.authStateReady?.().catch(() => {});
  const token = await auth.currentUser?.getIdToken?.();
  if (!token) return null;

  const headers = { Authorization: `Bearer ${token}` };
  if (conJson) headers['Content-Type'] = 'application/json';

  if (_appCheck) {
    try {
      const { getToken } = await import('firebase/app-check');
      const ac = await getToken(_appCheck, false);
      if (ac?.token) headers['X-Firebase-AppCheck'] = ac.token;
    } catch {}
  }
  return headers;
}

export default ensureApp;
