// src/feature/archivos/lib/vistaPrevia.js
// Inspector sticky (PC) + bottom-sheet móvil (<= 1020px) + lightbox wiGaleria

import { abrirGaleria } from '@widev/galeria.js';
import { TYPE_LBL, esc, fmtBytes, fmtDate } from './filtros.js';
import { makeSnippet } from './smartCopy.js';

const $ = (id) => document.getElementById(id);

export const isMobileSplit = () => window.matchMedia('(max-width: 1020px)').matches;

export function launchGaleria(id) {
  const imgEl = document.querySelector(`.iw-gal-img[data-gid="${CSS.escape(String(id))}"]`);
  if (imgEl) abrirGaleria(imgEl, '.iw-gal-img', 'Imagen');
}

export function syncInspectorSnippet(it, inFmt) {
  if (!it) return;
  const inp = $('iwInUrlInp');
  if (inp) inp.value = makeSnippet(it, inFmt);
  document.querySelectorAll('[data-dfmt]').forEach((b) => {
    b.classList.toggle('is-active', b.getAttribute('data-dfmt') === inFmt);
  });
}

export function renderInspector(it, { inFmt, syncSelects }) {
  $('iwInspEmpty')?.classList.toggle('is-hidden', Boolean(it));
  $('iwInspBody')?.classList.toggle('is-hidden', !it);
  if (!it) return;

  const badge = $('iwInBadge');
  if (badge) {
    badge.className = `iw-badge is-${it.type}`;
    badge.textContent = TYPE_LBL[it.type] || 'Archivo';
  }
  $('iwBtnInZoom')?.classList.toggle('is-hidden', it.type !== 'image' || !it.src);

  const media = $('iwInMedia');
  if (media && media.getAttribute('data-cur-id') !== it.id) {
    media.setAttribute('data-cur-id', it.id);
    if (it.type === 'image' && it.src) {
      media.innerHTML = `<img src="${esc(it.src)}" alt="${esc(it.name)}" title="Clic para ampliar en galería" />`;
      media.querySelector('img')?.addEventListener('click', () => launchGaleria(it.id));
      $('iwInBgSwitch')?.classList.remove('is-hidden');
    } else if (it.type === 'video' && it.src) {
      media.innerHTML = `<video src="${esc(it.src)}" controls playsinline></video>`;
      $('iwInBgSwitch')?.classList.add('is-hidden');
    } else if (it.type === 'audio' && it.src) {
      media.innerHTML = `<div class="iw-aud-box"><i class="fa-solid fa-music" aria-hidden="true"></i><audio src="${esc(it.src)}" controls></audio></div>`;
      $('iwInBgSwitch')?.classList.add('is-hidden');
    } else {
      const ico = it.type === 'video' ? 'fa-solid fa-film' : it.type === 'audio' ? 'fa-solid fa-music' : 'fa-regular fa-file-pdf';
      const txt = it.src ? '' : 'Vista previa disponible con R2 (Fase 4)';
      media.innerHTML = `<div class="iw-aud-box is-placeholder"><i class="${ico}" aria-hidden="true"></i>${txt ? `<small>${txt}</small>` : ''}</div>`;
      $('iwInBgSwitch')?.classList.add('is-hidden');
    }
  }

  const edName = $('iwEdName');
  if (edName) edName.value = it.name;
  syncSelects();
  const edFolder = $('iwEdFolder');
  if (edFolder) edFolder.value = it.folder;

  const meta = $('iwInMeta');
  if (meta) {
    meta.innerHTML = [
      fmtBytes(it.size),
      ...(it.w ? [`${it.w}×${it.h}`] : []),
      fmtDate(it.date)
    ].map((x) => `<span>${esc(x)}</span>`).join('');
  }

  const btnOpen = $('iwBtnInOpen');
  const btnDl = $('iwBtnInDl');
  const href = it.src || '#';
  if (btnOpen) {
    btnOpen.href = href;
    btnOpen.classList.toggle('is-disabled', !it.src);
  }
  if (btnDl) {
    btnDl.href = href;
    btnDl.setAttribute('download', it.name);
    btnDl.classList.toggle('is-disabled', !it.src);
  }
  syncInspectorSnippet(it, inFmt);
}

export function placeInspector(toSheet) {
  const body = $('iwInspBody');
  const card = $('iwInspCard');
  const slot = $('iwSheetSlot');
  if (!body || !card || !slot) return;
  if (toSheet && !slot.contains(body)) slot.appendChild(body);
  else if (!toSheet && !card.contains(body)) card.appendChild(body);
}

export function openMobileSheet() {
  placeInspector(true);
  $('iwSheetBg')?.classList.remove('is-hidden');
  $('iwSheet')?.classList.remove('is-hidden');
}

export function closeMobileSheet() {
  $('iwSheetBg')?.classList.add('is-hidden');
  $('iwSheet')?.classList.add('is-hidden');
  const media = $('iwInMedia');
  if (media) {
    media.innerHTML = '';
    media.removeAttribute('data-cur-id');
  }
  placeInspector(false);
}
