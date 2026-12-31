// src/feature/auth/vistas/login.js
// Vista Login + Google SSO + Completar usuario Google + Cuenta pendiente

import { wiSpin } from '@widev/spin.js';
import { Mensaje } from '@widev/mensajes.js';
import { wiTip } from '@widev/witip.js';
import { loadAuth, loadDb } from '@servicios/firebase.js';
import { TXT } from '../mensajes.js';
import {
  COLECCION_USUARIOS,
  buildSmileProfile,
  buscarSmilePorUsuario,
  entrar,
  estaAutorizado,
  guardarPerfilNuevo,
  leerAliasLocal,
  limpiarAliasLocal
} from '../sesion.js';

export const GOOGLE_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"/><path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"/></svg>`;

export const mapearErrorAuth = (e) => {
  const map = {
    'auth/invalid-credential': TXT.err_invalid_credential,
    'auth/wrong-password': TXT.err_wrong_password,
    'auth/user-not-found': TXT.err_user_not_found,
    'auth/email-already-in-use': TXT.err_email_in_use,
    'auth/weak-password': TXT.err_weak_password,
    'auth/invalid-email': TXT.err_invalid_email,
    'auth/too-many-requests': TXT.err_too_many,
    'auth/popup-closed-by-user': TXT.err_popup_closed,
    'auth/network-request-failed': TXT.err_network
  };
  return map[e?.code || ''] || TXT.err_unexpected;
};

export const campo = (ico, tipo, id, place, ojo = false, col = 'half', extra = {}) => {
  const name = extra.name || id;
  const ac = extra.ac || 'off';
  const im = extra.inputmode ? ` inputmode="${extra.inputmode}"` : '';
  const val = extra.value ? ` value="${extra.value}"` : '';
  return `
  <div class="wilg_grupo ${col === 'full' ? 'wilg_col_full' : ''}">
    <i class="fa-solid fa-${ico}" aria-hidden="true"></i>
    <input type="${tipo}" id="${id}" name="${name}" placeholder="${place}" autocomplete="${ac}"${im}${val}>
    ${ojo ? '<i class="fa-solid fa-eye wilg_ojo" role="button" tabindex="0" aria-label="Mostrar u ocultar contraseña"></i>' : ''}
  </div>`;
};

export const authHeaderHtml = (titulo, sub) => `
  <div class="wilg_head">
    <h2>${titulo}</h2>
    <p>${sub}</p>
  </div>`;

let pendingGoogleUser = null;

export const tplLogin = () => `
  ${authHeaderHtml(TXT.bienvenido_titulo, TXT.bienvenido_sub)}
  <button type="button" class="wilg_btn_google" id="btnGoogle">
    ${GOOGLE_SVG} <span>${TXT.btn_google}</span>
  </button>
  <div class="wilg_or"><span>${TXT.o_usa_email}</span></div>
  ${campo('envelope', 'text', 'email', TXT.usuario_o_correo_ph, false, 'full', { name: 'email', ac: 'username', inputmode: 'text' })}
  ${campo('lock', 'password', 'password', TXT.pass_ph, true, 'full', { name: 'password', ac: 'current-password' })}
  <label class="wilg_recordar_check">
    <input type="checkbox" id="checkRecordarSesion" checked>
    <span>${TXT.recordar_sesion}</span>
  </label>
  <button type="button" id="Login" class="wilg_btn inactivo" disabled>
    <i class="fa-solid fa-right-to-bracket" aria-hidden="true"></i> ${TXT.btn_login}
  </button>
  <div class="wilg_links_col">
    <p class="wilg_foot_row">
      <span>${TXT.no_tienes_cuenta}</span>
      <span class="wilg_reg">${TXT.crear_cuenta_gratis}</span>
    </p>
    <span class="wilg_rec"><i class="fa-solid fa-key" aria-hidden="true"></i> ${TXT.link_olvidaste}</span>
  </div>`;

export const tplUsername = () => {
  const u = pendingGoogleUser;
  const sugerencia = (u?.email?.split('@')[0] || 'usuario').toLowerCase().replace(/[^a-z0-9_-]/g, '');
  return `
  ${authHeaderHtml(TXT.casi_listo, TXT.casi_listo_sub)}
  ${u ? `
  <div class="wilg_user_preview">
    <strong>${u.displayName || 'Usuario'}</strong>
    <small>${u.email}</small>
  </div>` : ''}
  ${campo('at', 'text', 'regUsuarioGoogle', TXT.usuario_ph_google, false, 'full', { name: 'nickname', ac: 'nickname', value: sugerencia })}
  <label class="wilg_terminos_check">
    <input type="checkbox" id="checkTerminosGoogle">
    <span>${TXT.acepto_terminos_1} <a href="/terminos" target="_blank" rel="noopener noreferrer">${TXT.acepto_terminos_link}</a> ${TXT.acepto_terminos_2}</span>
  </label>
  <button type="button" id="CompletarGoogle" class="wilg_btn inactivo" disabled>
    <i class="fa-solid fa-rocket" aria-hidden="true"></i> ${TXT.completar_registro}
  </button>`;
};

export const tplPendiente = (perfil) => `
  ${authHeaderHtml(TXT.pendiente_titulo, TXT.pendiente_sub)}
  ${perfil ? `
  <div class="wilg_user_preview">
    <strong>${perfil.nombre || perfil.usuario || 'Usuario'}</strong>
    <small>${perfil.email || ''} · estado: ${perfil.estado || 'pendiente'}</small>
  </div>` : ''}
  <button type="button" id="btnRevisarAcceso" class="wilg_btn">
    <i class="fa-solid fa-rotate-right" aria-hidden="true"></i> ${TXT.btn_revisar}
  </button>
  <button type="button" class="wilg_btn_google" data-act="salir">
    <i class="fa-solid fa-right-from-bracket" aria-hidden="true"></i> ${TXT.btn_salir}
  </button>`;

export const checkLoginBtn = () => {
  const btn = document.getElementById('Login');
  if (!btn) return;
  const ok = (document.getElementById('email')?.value.trim().length || 0) > 0
    && (document.getElementById('password')?.value.length || 0) >= 6;
  btn.classList.toggle('inactivo', !ok);
  btn.disabled = !ok;
};

export const checkGoogleBtn = () => {
  const btn = document.getElementById('CompletarGoogle');
  if (!btn) return;
  const userInput = document.getElementById('regUsuarioGoogle')?.value.trim() || '';
  const terminos = document.getElementById('checkTerminosGoogle')?.checked || false;
  const ok = userInput.length >= 3 && terminos;
  btn.classList.toggle('inactivo', !ok);
  btn.disabled = !ok;
};

export const iniciarSesion = async (btn, onPendiente) => {
  const raw = document.getElementById('email')?.value.trim() || '';
  const pass = document.getElementById('password')?.value || '';
  if (!raw || pass.length < 6) return;

  wiSpin(btn, true, TXT.signing_in);
  try {
    const { auth, hasFirebaseConfig, signInWithEmailAndPassword } = await loadAuth();
    if (!hasFirebaseConfig()) return Mensaje(TXT.err_config, 'error');

    const esEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(raw);
    const userKey = esEmail ? '' : raw.toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9_-]/g, '').trim();
    let email = esEmail ? raw.toLowerCase() : leerAliasLocal(userKey);
    const vieneDeCache = Boolean(!esEmail && email);
    let smilePreleido = null;

    if (!email) {
      smilePreleido = await buscarSmilePorUsuario(userKey);
      if (!smilePreleido?.email) throw { code: 'auth/user-not-found' };
      email = smilePreleido.email;
    }

    let userCred;
    try {
      userCred = await signInWithEmailAndPassword(auth, email, pass);
    } catch (authErr) {
      if (!vieneDeCache || authErr?.code !== 'auth/user-not-found') throw authErr;
      limpiarAliasLocal(userKey);
      smilePreleido = await buscarSmilePorUsuario(userKey);
      if (!smilePreleido?.email || smilePreleido.email === email) throw authErr;
      email = smilePreleido.email;
      userCred = await signInWithEmailAndPassword(auth, email, pass);
    }

    const { user } = userCred;
    let profile;
    if (smilePreleido && (smilePreleido.uid === user.uid || smilePreleido._docId === user.uid)) {
      const { _docId, ...limpio } = smilePreleido;
      profile = limpio;
    } else {
      const { db, doc, getDoc } = await loadDb();
      const docSnap = await getDoc(doc(db, COLECCION_USUARIOS, user.uid));
      if (docSnap.exists()) {
        profile = docSnap.data();
      } else {
        profile = buildSmileProfile(user, { email, origen: 'correo' });
        await guardarPerfilNuevo(user, profile);
      }
    }

    const recordar = document.getElementById('checkRecordarSesion')?.checked ?? true;
    entrar(profile, recordar, TXT.saludo_bienvenido, onPendiente);
  } catch (e) {
    console.error('[auth login]', e);
    Mensaje(mapearErrorAuth(e), 'error');
  } finally {
    wiSpin(btn, false);
  }
};

export const iniciarGoogleSSO = async (btn, onSwap, onPendiente) => {
  wiSpin(btn, true, TXT.connecting);
  try {
    const { auth, googleProvider, hasFirebaseConfig, signInWithPopup } = await loadAuth();
    if (!hasFirebaseConfig()) return Mensaje(TXT.err_config, 'error');

    const res = await signInWithPopup(auth, googleProvider);
    const user = res.user;

    const { db, doc, getDoc } = await loadDb();
    const docSnap = await getDoc(doc(db, COLECCION_USUARIOS, user.uid));

    if (docSnap.exists()) {
      const recordar = document.getElementById('checkRecordarSesion')?.checked ?? true;
      entrar(docSnap.data(), recordar, TXT.saludo_bienvenido, onPendiente);
    } else {
      pendingGoogleUser = user;
      onSwap('username');
    }
  } catch (e) {
    if (e?.code !== 'auth/popup-closed-by-user') {
      console.error('[auth google]', e);
      Mensaje(mapearErrorAuth(e), 'error');
    }
  } finally {
    wiSpin(btn, false);
  }
};

export const completarRegistroGoogle = async (btn, onPendiente) => {
  const { auth } = await loadAuth();
  const user = pendingGoogleUser || auth?.currentUser;
  if (!user) return Mensaje(TXT.err_unexpected, 'error');

  const userEl = document.getElementById('regUsuarioGoogle');
  const userInput = userEl?.value.trim() || '';
  const terminos = document.getElementById('checkTerminosGoogle')?.checked || false;

  if (userInput.length < 3) return wiTip(userEl, TXT.val_min3, 'error', 2500);
  if (!terminos) {
    const termEl = document.getElementById('checkTerminosGoogle');
    return termEl ? wiTip(termEl, TXT.val_terminos_requeridos, 'error', 2500) : Mensaje(TXT.val_terminos_requeridos, 'error');
  }

  wiSpin(btn, true, `${TXT.completar_registro}...`);
  try {
    const usernameLimpio = userInput.toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const existente = await buscarSmilePorUsuario(usernameLimpio);
    if (existente && existente._docId !== user.uid) {
      return wiTip(userEl, TXT.tip_user_exists, 'error', 2500);
    }

    const profile = buildSmileProfile(user, { usuario: usernameLimpio, origen: 'google' });
    await guardarPerfilNuevo(user, profile);
    pendingGoogleUser = null;
    entrar(profile, true, TXT.saludo_bienvenido, onPendiente);
  } catch (e) {
    console.error('[auth google complete]', e);
    Mensaje(mapearErrorAuth(e), 'error');
  } finally {
    wiSpin(btn, false);
  }
};

export const comprobarAccesoPendiente = async (btn, onPendiente) => {
  wiSpin(btn, true, TXT.revisando);
  try {
    const { auth } = await loadAuth();
    await auth.authStateReady?.().catch(() => {});
    const user = auth.currentUser;
    if (!user) {
      Mensaje('Vuelve a iniciar sesión para comprobar tu acceso.', 'warning');
      return false;
    }
    const { db, doc, getDoc } = await loadDb();
    const snap = await getDoc(doc(db, COLECCION_USUARIOS, user.uid));
    if (!snap.exists()) {
      Mensaje(TXT.aun_pendiente, 'warning');
      return true;
    }
    const perfil = snap.data();
    if (estaAutorizado(perfil)) {
      entrar(perfil, true, TXT.acceso_aprobado, onPendiente);
      return true;
    }
    entrar(perfil, true, '', onPendiente);
    Mensaje(TXT.aun_pendiente, 'info');
    return true;
  } catch (e) {
    console.error('[auth check]', e);
    Mensaje(TXT.err_unexpected, 'error');
    return true;
  } finally {
    wiSpin(btn, false);
  }
};
