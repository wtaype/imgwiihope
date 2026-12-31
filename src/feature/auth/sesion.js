// src/feature/auth/sesion.js
// Gestor de sesión local ('wismile') + perfil único en Firestore ('smiles/{uid}')

import { configurar, AUTH_CFG, COL_FIRESTORE, RUTAS } from '@semillas';
import { getls, savels, removels } from '@widev/storage.js';
import { Mensaje } from '@widev/mensajes.js';
import { avatar as calcIniciales } from '@widev/nombre.js';
import { loadAuth, loadDb } from '@servicios/firebase.js';

export const COLECCION_USUARIOS = COL_FIRESTORE.usuarios;
export const COLECCION_ARCHIVOS = COL_FIRESTORE.archivos;
const SESION_KEY = configurar.storageKeys.sesion;
const ALIAS_KEY = configurar.storageKeys.alias;

export const estaAutorizado = (wi) =>
  String(wi?.rol || '').toLowerCase() === AUTH_CFG.rolDefecto
  && String(wi?.estado || '').toLowerCase() === AUTH_CFG.estadoActivo;

export const leerAliasLocal = (usuario) => {
  if (!usuario) return '';
  const map = getls(ALIAS_KEY);
  return map && typeof map === 'object' ? (map[usuario] || '') : '';
};

export const guardarAliasLocal = (usuario, email) => {
  if (!usuario || !email) return;
  const prev = getls(ALIAS_KEY);
  const next = prev && typeof prev === 'object' ? { ...prev } : {};
  if (next[usuario] === email) return;
  next[usuario] = email;
  savels(ALIAS_KEY, next, null);
};

export const limpiarAliasLocal = (usuario) => {
  if (!usuario) return;
  const prev = getls(ALIAS_KEY);
  if (!prev || typeof prev !== 'object' || !(usuario in prev)) return;
  const next = { ...prev };
  delete next[usuario];
  savels(ALIAS_KEY, next, null);
};

export const wiAuth = {
  get user() {
    return getls(SESION_KEY);
  },

  login(wi, horas = AUTH_CFG.horasSesionCorta) {
    removels.except(AUTH_CFG.keepKeys);
    savels(SESION_KEY, wi, horas);
    guardarAliasLocal(wi?.usuario, wi?.email);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('wi-auth-cambio', { detail: wi }));
    }
  },

  logout() {
    removels.except(AUTH_CFG.keepKeys);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('wi-auth-cambio', { detail: null }));
    }
  }
};

export function buildSmileProfile(user, extra = {}) {
  const email = (user?.email || extra.email || '').toLowerCase();
  const emailPrefix = email ? email.split('@')[0] : 'usuario';
  const partes = (user?.displayName || '').trim().split(/\s+/).filter(Boolean);
  const nombre = extra.nombre || partes[0] || emailPrefix;
  const apellidos = extra.apellidos || partes.slice(1).join(' ');
  const usuario = (extra.usuario || emailPrefix).toLowerCase().replace(/[^a-z0-9_-]/g, '');

  return {
    uid: user?.uid || '',
    email,
    usuario,
    nombre,
    apellidos,
    avatar: user?.photoURL || extra.avatar || '',
    iniciales: extra.iniciales || calcIniciales(`${nombre} ${apellidos}`.trim() || usuario),
    rol: AUTH_CFG.rolDefecto,
    estado: extra.estado || AUTH_CFG.estadoPendiente,
    origen: extra.origen || 'correo',
    terminos: true
  };
}

/** Busca un perfil por @usuario directo en smiles (limit 1, patrón tourswii-web). */
export async function buscarSmilePorUsuario(usuarioRaw) {
  const usuario = String(usuarioRaw || '').toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9_-]/g, '').trim();
  if (usuario.length < 3) return null;
  const { db, query, collection, where, limit, getDocs } = await loadDb();
  const snap = await getDocs(
    query(collection(db, COLECCION_USUARIOS), where('usuario', '==', usuario), limit(1))
  );
  if (snap.empty) return null;
  const docSnap = snap.docs[0];
  return { _docId: docSnap.id, ...docSnap.data() };
}

/** Guarda smiles/{uid} (siempre rol 'smile' y estado 'pendiente'; se activa en Console). */
export async function guardarPerfilNuevo(user, profile) {
  const { db, doc, setDoc, serverTimestamp } = await loadDb();
  await setDoc(doc(db, COLECCION_USUARIOS, user.uid), {
    ...profile,
    uid: user.uid,
    rol: AUTH_CFG.rolDefecto,
    estado: AUTH_CFG.estadoPendiente,
    terminosFecha: serverTimestamp(),
    creado: serverTimestamp(),
    actualizado: serverTimestamp()
  });
}

function actualizarTimestamp(uid) {
  if (!uid) return;
  loadDb()
    .then(({ db, doc, updateDoc, serverTimestamp }) =>
      updateDoc(doc(db, COLECCION_USUARIOS, uid), { actualizado: serverTimestamp() }).catch(() => {})
    )
    .catch(() => {});
}

export const entrar = (wi, recordar = true, saludo = '', onPendiente = null) => {
  const horas = recordar === true || recordar === 'true' ? null : AUTH_CFG.horasSesionCorta;
  wiAuth.login(wi, horas);
  actualizarTimestamp(wi?.uid);

  if (estaAutorizado(wi)) {
    if (saludo) Mensaje(`${saludo} ${wi?.nombre || wi?.usuario || ''}`.trim(), 'success');
    setTimeout(() => {
      window.location.replace(RUTAS.panel);
    }, 140);
    return;
  }

  if (typeof onPendiente === 'function') {
    onPendiente(wi);
  }
};

export const salir = async () => {
  try {
    const { auth, signOut } = await loadAuth();
    await signOut(auth);
  } catch (err) {
    console.warn('[auth salir]', err);
  }
  wiAuth.logout();
  window.location.replace(RUTAS.auth);
};
