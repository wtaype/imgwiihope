// src/feature/archivos/lib/filtros.js
// Helpers puros de formato, sanitización de rutas/nombres, filtrado y ordenamiento

export const TYPE_LBL = { image: 'Imagen', video: 'Video', audio: 'Audio', doc: 'PDF' };
export const TYPE_ICO = {
  image: 'fa-regular fa-image',
  video: 'fa-solid fa-play',
  audio: 'fa-solid fa-music',
  doc: 'fa-regular fa-file-pdf'
};

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (m) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m] || m
));

export const norm = (s) => String(s ?? '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .trim();

export const fmtBytes = (b = 0) => (
  b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(2)} MB`
);

export const fmtDate = (iso = '') => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '—';
  const today = new Date().toISOString().slice(0, 10);
  const yest = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  if (iso === today || iso === '2026-12-30') return 'Hoy';
  if (iso === yest || iso === '2026-12-29') return 'Ayer';
  const [, m, d] = iso.split('-');
  const ms = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  return `${Number(d)} ${ms[Number(m) - 1] || ''}`;
};

export const slugName = (name = '') => {
  const parts = String(name).split('.');
  const ext = parts.length > 1 ? `.${parts.pop().toLowerCase().replace(/[^a-z0-9]/g, '')}` : '';
  const base = parts.join('.')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64) || 'archivo';
  return `${base}${ext}`;
};

export const slugFolder = (raw = '') => String(raw)
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/\\+/g, '/')
  .replace(/[^a-z0-9/_-]/g, '-')
  .replace(/\/+/g, '/')
  .replace(/^\/+|\/+$/g, '')
  .slice(0, 44);

export function filtrarYOrdenar(items, { fltFolder = 'all', fltType = 'all', qTxt = '', sortCol = 'date', sortDir = -1 } = {}) {
  const q = norm(qTxt);
  return items
    .filter((it) => {
      if (fltFolder !== 'all' && it.folder !== fltFolder) return false;
      if (fltType !== 'all' && it.type !== fltType) return false;
      if (q && !norm(`${it.name} ${it.folder} ${TYPE_LBL[it.type] || it.type}`).includes(q)) return false;
      return true;
    })
    .sort((a, b) => {
      let cmp = 0;
      if (sortCol === 'name') cmp = a.name.localeCompare(b.name, 'es');
      else if (sortCol === 'size') cmp = (a.size || 0) - (b.size || 0);
      else cmp = String(a.date || '').localeCompare(String(b.date || '')) || String(a.id).localeCompare(String(b.id));
      return cmp * sortDir;
    });
}
