// src/feature/auth/auth.js
// Orquestador lazy de Auth (Google + @usuario/email + Crear cuenta + Recuperar + Cuenta pendiente)

import { wiTip } from '@widev/witip.js';
import { RUTAS } from '@semillas';
import { estaAutorizado, wiAuth } from './sesion.js';
import {
  checkGoogleBtn,
  checkLoginBtn,
  completarRegistroGoogle,
  comprobarAccesoPendiente,
  iniciarGoogleSSO,
  iniciarSesion,
  tplLogin,
  tplPendiente,
  tplUsername
} from './vistas/login.js';
import {
  checkField,
  checkRegisterBtn,
  reglas,
  registrarUsuario,
  tplRegistrar
} from './vistas/registro.js';
import { enviarEnlaceRecuperacion, tplRestablecer } from './vistas/recuperar.js';

let vTimeout = null;
let listenersIniciados = false;

const tpls = {
  login: tplLogin,
  registrar: tplRegistrar,
  restablecer: tplRestablecer,
  username: tplUsername,
  pendiente: tplPendiente
};

function setupFormState(v) {
  const form = document.getElementById('liForm');
  if (!form) return;
  if (v !== 'pendiente') form.querySelector('input')?.focus();

  if (v === 'login') {
    requestAnimationFrame(checkLoginBtn);
    setTimeout(checkLoginBtn, 150);
  } else if (v === 'registrar') {
    requestAnimationFrame(checkRegisterBtn);
    setTimeout(checkRegisterBtn, 150);
  } else if (v === 'username') {
    requestAnimationFrame(checkGoogleBtn);
    setTimeout(checkGoogleBtn, 150);
  }
}

export const swap = (v, data = null) => {
  wiTip.ocultar();
  const form = document.getElementById('liForm');
  if (!form || !tpls[v]) return;
  form.innerHTML = v === 'pendiente' ? tpls.pendiente(data) : tpls[v]();
  form.setAttribute('data-vista', v);
  form.closest('.wilg_card')?.classList.toggle('modo-registro', v === 'registrar');
  setTimeout(() => setupFormState(v), 25);
};

const onPendiente = (perfil) => swap('pendiente', perfil);

function initListeners() {
  if (listenersIniciados || typeof window === 'undefined') return;
  listenersIniciados = true;

  document.addEventListener('submit', (e) => {
    if (e.target instanceof Element && e.target.closest('#liForm')) e.preventDefault();
  });

  document.addEventListener('click', (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;

    const ojo = target.closest('.wilg_ojo');
    if (ojo) {
      const input = ojo.previousElementSibling;
      if (input instanceof HTMLInputElement) {
        const esPass = input.type === 'password';
        input.type = esPass ? 'text' : 'password';
        ojo.classList.toggle('fa-eye', !esPass);
        ojo.classList.toggle('fa-eye-slash', esPass);
      }
      return;
    }

    if (target.closest('.wilg_reg')) { e.preventDefault(); return swap('registrar'); }
    if (target.closest('.wilg_rec')) { e.preventDefault(); return swap('restablecer'); }
    if (target.closest('.wilg_log')) { e.preventDefault(); return swap('login'); }

    const btnGoogle = target.closest('#btnGoogle');
    if (btnGoogle) { e.preventDefault(); return iniciarGoogleSSO(btnGoogle, swap, onPendiente); }

    const btnCompletar = target.closest('#CompletarGoogle');
    if (btnCompletar) { e.preventDefault(); return completarRegistroGoogle(btnCompletar, onPendiente); }

    const btnLogin = target.closest('#Login');
    if (btnLogin) { e.preventDefault(); return iniciarSesion(btnLogin, onPendiente); }

    const btnReg = target.closest('#Registrar');
    if (btnReg) { e.preventDefault(); return registrarUsuario(btnReg, onPendiente); }

    const btnRec = target.closest('#Recuperar');
    if (btnRec) { e.preventDefault(); return enviarEnlaceRecuperacion(btnRec); }

    const btnRev = target.closest('#btnRevisarAcceso');
    if (btnRev) {
      e.preventDefault();
      comprobarAccesoPendiente(btnRev, onPendiente).then((ok) => {
        if (!ok) swap('login');
      });
    }
  });

  document.addEventListener('keyup', (e) => {
    const t = e.target;
    if (e.key !== 'Enter' || !(t instanceof Element) || !t.closest('#liForm input')) return;
    if (t.id === 'password') document.getElementById('Login')?.click();
    if (t.id === 'regPassword1') document.getElementById('Registrar')?.click();
    if (t.id === 'recEmail') document.getElementById('Recuperar')?.click();
    if (t.id === 'regUsuarioGoogle') document.getElementById('CompletarGoogle')?.click();
  });

  document.addEventListener('input', (e) => {
    const t = e.target;
    if (!(t instanceof Element) || !t.closest('#liForm input')) return;
    if (t.id === 'email' || t.id === 'password') checkLoginBtn();
    if (t.id === 'regUsuarioGoogle') checkGoogleBtn();
    if (reglas[t.id]) {
      checkRegisterBtn();
      clearTimeout(vTimeout);
      vTimeout = setTimeout(() => checkField(t), 280);
    }
  });

  document.addEventListener('change', (e) => {
    const t = e.target;
    if (!(t instanceof Element) || !t.closest('#liForm')) return;
    if (t.id === 'email' || t.id === 'password') checkLoginBtn();
    if (t.id === 'checkTerminosRegistro' || reglas[t.id]) checkRegisterBtn();
    if (t.id === 'checkTerminosGoogle' || t.id === 'regUsuarioGoogle') checkGoogleBtn();
  });

  document.addEventListener('blur', (e) => {
    const t = e.target;
    if (t instanceof Element && t.closest('#liForm input') && reglas[t.id]) checkField(t, true);
  }, true);
}

export function init() {
  initListeners();
  const form = document.getElementById('liForm');
  if (!form) return;

  const wi = wiAuth.user;
  if (wi?.uid && estaAutorizado(wi)) {
    window.location.replace(RUTAS.panel);
    return;
  }
  if (wi?.uid && !estaAutorizado(wi)) {
    swap('pendiente', wi);
    return;
  }
  // Si el login ya vino pre-renderizado en SSR, no repintar innerHTML (0 flash en F5)
  if (form.dataset.vista === 'login' && form.children.length > 0) {
    setupFormState('login');
    return;
  }
  swap('login');
}

export default { init };
