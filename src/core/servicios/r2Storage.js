// src/core/servicios/r2Storage.js
// Conector R2 nativo (/api/media -> binding MEDIA_PUB) + índice map en Firestore (archivos/{uid})

import { COL_FIRESTORE, MEDIA_CFG } from '@semillas';
import { loadDb, obtenerHeadersAuth } from './firebase.js';

const ENDPOINT = '/api/media';

async function parseJsonOrThrow(res, fallbackMsg) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    const err = new Error(data?.error || fallbackMsg);
    err.status = res.status;
    throw err;
  }
  return data;
}

/** Obtiene ancho y alto real de una imagen sin modificarla. */
export function leerDimensionesImagen(file) {
  if (!file?.type?.startsWith('image/')) return Promise.resolve({ w: 0, h: 0 });
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ w: img.naturalWidth || 0, h: img.naturalHeight || 0 });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({ w: 0, h: 0 });
    };
    img.src = url;
  });
}

/** Convierte imágenes raster (no SVG/GIF) a WebP manteniendo proporción hasta maxAncho (1920px). */
export function convertirAWebP(file, maxAncho = MEDIA_CFG.maxWebpAncho, calidad = MEDIA_CFG.webpCalidad) {
  if (!file?.type?.startsWith('image/') || /svg|gif/i.test(file.type)) {
    return leerDimensionesImagen(file).then((dim) => ({ file, ...dim }));
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      let w = img.naturalWidth || img.width;
      let h = img.naturalHeight || img.height;
      if (w > maxAncho) {
        h = Math.round((h * maxAncho) / w);
        w = maxAncho;
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);
      }
      canvas.toBlob(
        (blob) => {
          if (!blob) return reject(new Error('No se pudo convertir a WebP'));
          const base = (file.name || 'imagen').replace(/\.[^/.]+$/, '');
          resolve({ file: new File([blob], `${base}.webp`, { type: 'image/webp' }), w, h });
        },
        'image/webp',
        calidad
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No se pudo leer la imagen'));
    };
    img.src = url;
  });
}

/** Lista todos los archivos reales del bucket R2 (paginando automáticamente si > 500). */
export async function listarArchivosR2(prefix = '') {
  const headers = await obtenerHeadersAuth(false);
  if (!headers) {
    const err = new Error('Inicia sesión para ver tus archivos');
    err.status = 401;
    throw err;
  }

  const todos = [];
  let cursor = null;
  do {
    const qs = new URLSearchParams();
    if (prefix) qs.set('prefix', prefix);
    if (cursor) qs.set('cursor', cursor);
    const res = await fetch(`${ENDPOINT}${qs.toString() ? `?${qs}` : ''}`, { headers });
    const data = await parseJsonOrThrow(res, `Error al listar R2 (${res.status})`);
    todos.push(...(data.objetos || []));
    cursor = data.truncated ? data.cursor : null;
  } while (cursor);

  return todos;
}

/** Sube un archivo al Worker (/api/media -> R2) con barra de progreso real vía XHR. */
export async function subirArchivoR2(file, carpeta = 'general', { autoWebP = true, onProgress } = {}) {
  if (!file) throw new Error('Archivo requerido');
  if (file.size > MEDIA_CFG.maxFileBytes) throw new Error('Tamaño máximo permitido: 95 MB');

  let finalFile = file;
  let w = 0;
  let h = 0;
  if (file.type?.startsWith('image/')) {
    try {
      const conv = autoWebP && !/svg|gif/i.test(file.type)
        ? await convertirAWebP(file)
        : { file, ...(await leerDimensionesImagen(file)) };
      finalFile = conv.file;
      w = conv.w || 0;
      h = conv.h || 0;
    } catch {}
  }

  const headers = await obtenerHeadersAuth(false);
  if (!headers) {
    const err = new Error('Sesión expirada. Vuelve a iniciar sesión.');
    err.status = 401;
    throw err;
  }

  const form = new FormData();
  form.append('file', finalFile);
  form.append('carpeta', carpeta);
  form.append('nombre', finalFile.name || 'archivo');
  if (w) form.append('w', String(w));
  if (h) form.append('h', String(h));

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', ENDPOINT, true);
    Object.entries(headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && typeof onProgress === 'function') {
        onProgress(Math.round((ev.loaded / ev.total) * 100));
      }
    };
    xhr.onload = () => {
      const data = (() => { try { return JSON.parse(xhr.responseText || '{}'); } catch { return {}; } })();
      if (xhr.status >= 200 && xhr.status < 300 && data?.ok) {
        resolve(data.item);
      } else {
        const err = new Error(data?.error || `Error subiendo archivo (${xhr.status})`);
        err.status = xhr.status;
        reject(err);
      }
    };
    xhr.onerror = () => reject(new Error('Error de red al subir a R2'));
    xhr.send(form);
  });
}

/** Renombra o mueve un archivo en R2. */
export async function renombrarArchivoR2(oldKey, newName, newFolder) {
  const headers = await obtenerHeadersAuth(true);
  if (!headers) throw new Error('Sesión expirada');
  const res = await fetch(ENDPOINT, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ oldKey, newName, newFolder })
  });
  const data = await parseJsonOrThrow(res, 'No se pudo actualizar el archivo');
  return data.item;
}

/** Elimina uno o varios archivos físicos de R2. */
export async function eliminarArchivosR2(keysInput) {
  const keys = Array.isArray(keysInput) ? keysInput.filter(Boolean) : [keysInput].filter(Boolean);
  if (!keys.length) return [];
  const headers = await obtenerHeadersAuth(true);
  if (!headers) throw new Error('Sesión expirada');
  const res = await fetch(ENDPOINT, {
    method: 'DELETE',
    headers,
    body: JSON.stringify({ keys })
  });
  const data = await parseJsonOrThrow(res, 'No se pudo eliminar de R2');
  return data.deleted || keys;
}

// ── Índice Map en Firestore: archivos/{uid} (1 lectura, ~3,000 archivos máx) ──
export async function leerIndiceFirestore(uid) {
  if (!uid) return { carpetas: [], items: {} };
  const { db, doc, getDoc } = await loadDb();
  const snap = await getDoc(doc(db, COL_FIRESTORE.archivos, uid));
  if (!snap.exists()) return { carpetas: [], items: {} };
  const d = snap.data() || {};
  return {
    carpetas: Array.isArray(d.carpetas) ? d.carpetas : [],
    items: d.items && typeof d.items === 'object' ? d.items : {}
  };
}

export async function guardarCarpetasFirestore(uid, carpetas) {
  if (!uid) return;
  const { db, doc, setDoc, serverTimestamp } = await loadDb();
  await setDoc(
    doc(db, COL_FIRESTORE.archivos, uid),
    { uid, carpetas, actualizado: serverTimestamp() },
    { merge: true }
  ).catch(() => {});
}

export async function guardarItemFirestore(uid, item) {
  if (!uid || !item?.id) return;
  const { db, doc, setDoc, serverTimestamp } = await loadDb();
  await setDoc(
    doc(db, COL_FIRESTORE.archivos, uid),
    { uid, items: { [item.id]: { ...item, uid } }, actualizado: serverTimestamp() },
    { merge: true }
  ).catch(() => {});
}

export async function eliminarItemsFirestore(uid, ids) {
  const lista = Array.isArray(ids) ? ids.filter(Boolean) : [ids].filter(Boolean);
  if (!uid || !lista.length) return;
  const { db, doc, updateDoc, deleteField, serverTimestamp } = await loadDb();
  const patch = { actualizado: serverTimestamp() };
  for (const id of lista) patch[`items.${id}`] = deleteField();
  await updateDoc(doc(db, COL_FIRESTORE.archivos, uid), patch).catch(() => {});
}
