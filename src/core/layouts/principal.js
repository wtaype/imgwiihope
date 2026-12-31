// src/core/layouts/principal.js
// Lógica global compartida del shell ImgWii: tema Luz/Noche, sync wismile, dropdown usuario y Salir

import { configurar } from '@semillas';
import { getls } from '@widev/storage.js';
import { obtenerTema, syncTemaDOM, alternarTema, escucharTemaSistema } from '@widev/tema.js';
import { wiConfirmar } from '@widev/confirmar.js';
import { Saludar } from '@widev/saludo.js';

export function syncTemaIconos(tema = obtenerTema()) {
  const esNoche = tema === 'noche';
  document.querySelectorAll('[data-tema-ico]').forEach((ico) => {
    ico.classList.toggle('fa-sun', esNoche);
    ico.classList.toggle('fa-moon', !esNoche);
  });
  document.querySelectorAll('[data-tema-lbl]').forEach((el) => {
    el.textContent = esNoche ? 'Luz' : 'Noche';
  });
  const m = document.querySelector('meta[name="theme-color"]');
  if (m) {
    m.setAttribute('content', esNoche ? configurar.coloresTema.noche : configurar.coloresTema.luz);
  }
}

export function syncUsuarioUI() {
  const u = getls(configurar.storageKeys.sesion);
  if (!u) return;

  const nombreCorto = u.nombre || u.usuario || 'Amigo';
  const nombreFull = [u.nombre, u.apellidos].filter(Boolean).join(' ') || nombreCorto;
  const ini = (u.iniciales || nombreCorto.slice(0, 2)).toUpperCase();

  document.querySelectorAll('[data-user-nombre]').forEach((el) => {
    el.textContent = nombreCorto;
  });
  document.querySelectorAll('[data-user-full]').forEach((el) => {
    el.textContent = nombreFull;
  });
  document.querySelectorAll('[data-user-meta]').forEach((el) => {
    el.textContent = `@${u.usuario || 'usuario'} · ${u.estado || 'pendiente'}`;
  });
  document.querySelectorAll('[data-user-saludo]').forEach((el) => {
    el.textContent = Saludar(nombreCorto);
  });
  document.querySelectorAll('[data-user-ava]').forEach((avaEl) => {
    const src = typeof u.avatar === 'string' ? u.avatar.trim() : '';
    if (src && /^(https?:\/\/|\/(?!\/))/i.test(src)) {
      const img = document.createElement('img');
      img.src = src;
      img.alt = nombreCorto;
      img.referrerPolicy = 'no-referrer';
      img.onerror = () => { avaEl.textContent = ini; };
      avaEl.replaceChildren(img);
    } else {
      avaEl.textContent = ini;
    }
  });
}

export function cerrarMenuUsuario() {
  document.getElementById('iwUserPop')?.classList.add('is-hidden');
  document.getElementById('iwBtnUser')?.setAttribute('aria-expanded', 'false');
}

function initShell() {
  const tema = obtenerTema();
  syncTemaDOM(tema);
  syncTemaIconos(tema);
  syncUsuarioUI();
  cerrarMenuUsuario();
}

if (typeof window !== 'undefined' && !window.__iwPrincipalReady) {
  window.__iwPrincipalReady = true;

  escucharTemaSistema((t) => syncTemaIconos(t));
  window.addEventListener('wi-auth-cambio', syncUsuarioUI);

  document.addEventListener('click', async (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;

    if (target.closest('#iwBtnUser')) {
      e.stopPropagation();
      const pop = document.getElementById('iwUserPop');
      const show = pop?.classList.contains('is-hidden');
      pop?.classList.toggle('is-hidden', !show);
      document.getElementById('iwBtnUser')?.setAttribute('aria-expanded', String(Boolean(show)));
      return;
    }

    if (!target.closest('.iw-user-wrap')) {
      cerrarMenuUsuario();
    }

    if (target.closest('[data-act="tema"]')) {
      const next = alternarTema();
      syncTemaIconos(next);
      return;
    }

    if (target.closest('[data-act="salir"]')) {
      cerrarMenuUsuario();
      const ok = await wiConfirmar('¿Deseas cerrar tu sesión en ImgWii?', {
        titulo: 'Cerrar sesión',
        tipo: 'danger',
        siTexto: 'Sí, salir',
        noTexto: 'Cancelar'
      });
      if (ok) {
        const { salir } = await import('@feature/auth/sesion.js');
        await salir();
      }
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') cerrarMenuUsuario();
  });

  document.addEventListener('astro:after-swap', initShell);
  document.addEventListener('astro:page-load', initShell);
}
