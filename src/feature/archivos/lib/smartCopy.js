// src/feature/archivos/lib/smartCopy.js
// Generación de URL / Markdown / HTML + copia inteligente con feedback visual verde

import { MEDIA_CFG } from '@semillas';
import { wicopy } from '@widev/copy.js';
import { Mensaje } from '@widev/mensajes.js';

export const getPublicUrl = (it) => `${MEDIA_CFG.publicUrl}/${it.folder}/${encodeURIComponent(it.name)}`;

export function makeSnippet(it, fmt = 'url') {
  const url = getPublicUrl(it);
  const alt = String(it.name || 'archivo').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
  if (fmt === 'md') return it.type === 'image' ? `![${alt}](${url})` : `[${alt}](${url})`;
  if (fmt === 'html') {
    if (it.type === 'image') return `<img src="${url}" alt="${alt}" loading="lazy" />`;
    if (it.type === 'video') return `<video src="${url}" controls playsinline></video>`;
    if (it.type === 'audio') return `<audio src="${url}" controls></audio>`;
    return `<a href="${url}" target="_blank" rel="noopener">${alt}</a>`;
  }
  return url;
}

export function copiarConFeedback({ texto, boxEl, inpEl, icoEl, btnEl, lblEl, fmt = 'url' }) {
  if (!texto) return;
  if (inpEl) {
    inpEl.focus();
    inpEl.select();
  }
  wicopy(texto, boxEl || btnEl || inpEl, '¡Copiado!');
  boxEl?.classList.add('is-ok');
  inpEl?.classList.add('is-ok');
  btnEl?.classList.add('is-ok');
  if (icoEl) icoEl.className = 'fa-solid fa-check';
  if (lblEl) lblEl.textContent = '¡Listo!';
  Mensaje(`Enlace (${String(fmt).toUpperCase()}) copiado`, 'success');

  setTimeout(() => {
    boxEl?.classList.remove('is-ok');
    inpEl?.classList.remove('is-ok');
    btnEl?.classList.remove('is-ok');
    if (icoEl) icoEl.className = 'fa-regular fa-copy';
    if (lblEl) lblEl.textContent = 'Copiar';
  }, 1300);
}
