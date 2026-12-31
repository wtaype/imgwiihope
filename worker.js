// worker.js — Cloudflare Worker Edge API para ImgWii
// Auth RS256 Firebase + verificación rol 'smile' & estado 'activo' en Firestore + R2 Binding MEDIA_PUB

const AUTH_JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const APPCHECK_JWKS_URL = 'https://firebaseappcheck.googleapis.com/v1beta/jwks';
const MEDIA_CACHE_CC = 'public, max-age=31536000, immutable';
const MAX_FILE_BYTES = 95 * 1024 * 1024; // margen seguro bajo tope de 100 MB de Worker

const MIME_OK = new Set([
  'image/webp', 'image/jpeg', 'image/png', 'image/avif', 'image/gif', 'image/svg+xml',
  'video/mp4', 'video/webm',
  'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/ogg',
  'application/pdf'
]);

const EXT_FROM_MIME = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/avif': 'avif',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/mp4': 'm4a',
  'audio/m4a': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/ogg': 'ogg',
  'application/pdf': 'pdf'
};

const _jwksStores = new Map();
const _smileCache = new Map();

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });

const b64uToBytes = (str = '') => {
  const pad = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  return Uint8Array.from(atob(pad), (c) => c.charCodeAt(0));
};

const cleanPath = (raw = '') =>
  String(raw || '')
    .replace(/\\+/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.\.+/g, '')
    .replace(/[^a-zA-Z0-9/_.-]/g, '_')
    .replace(/\/+/g, '/')
    .slice(0, 160);

const slugBase = (raw = '') =>
  String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64) || 'archivo';

const detectType = (mime = '', key = '') => {
  const m = String(mime || '').toLowerCase();
  const k = String(key || '').toLowerCase();
  if (m.startsWith('image/') || /\.(webp|jpe?g|png|avif|gif|svg)$/.test(k)) return 'image';
  if (m.startsWith('video/') || /\.(mp4|webm)$/.test(k)) return 'video';
  if (m.startsWith('audio/') || /\.(mp3|wav|m4a|ogg)$/.test(k)) return 'audio';
  return 'doc';
};

const idFromKey = (key = '') => {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `k_${(h >>> 0).toString(36)}`;
};

const buildItem = (obj, baseUrl) => {
  const key = obj.key;
  const parts = key.split('/');
  const name = parts.pop() || key;
  const folder = parts.join('/') || 'general';
  const meta = obj.customMetadata || {};
  const mime = obj.httpMetadata?.contentType || '';
  const uploadedIso = obj.uploaded instanceof Date
    ? obj.uploaded.toISOString()
    : String(obj.uploaded || new Date().toISOString());

  return {
    id: meta.id || idFromKey(key),
    uid: meta.uid || '',
    key,
    name,
    folder,
    type: meta.type || detectType(mime, key),
    url: `${baseUrl}/${key.split('/').map(encodeURIComponent).join('/')}`,
    size: Number(obj.size || 0),
    w: Number(meta.w || 0) || 0,
    h: Number(meta.h || 0) || 0,
    date: uploadedIso.slice(0, 10)
  };
};

async function getJwkKey(jwksUrl, kid) {
  const now = Date.now();
  let store = _jwksStores.get(jwksUrl);
  if (!store) {
    store = { exp: 0, keys: [], crypto: new Map() };
    _jwksStores.set(jwksUrl, store);
  }
  const hit = store.crypto.get(kid);
  if (hit && now < hit.exp) return hit.key;

  if (!store.keys.length || now >= store.exp) {
    const res = await fetch(jwksUrl);
    if (!res.ok) throw new Error('No se pudo obtener JWKS');
    const maxAge = Number(res.headers.get('cache-control')?.match(/max-age=(\d+)/)?.[1] || 300);
    const body = await res.json();
    store.keys = body.keys || [];
    store.exp = now + maxAge * 1000;
  }

  const jwk = store.keys.find((k) => k.kid === kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  store.crypto.set(kid, { key, exp: store.exp });
  return key;
}

async function verificarJwtRS256(token, jwksUrl, validarClaims) {
  const partes = String(token || '').split('.');
  if (partes.length !== 3) return null;
  const [hB64, pB64, sB64] = partes;
  const header = JSON.parse(new TextDecoder().decode(b64uToBytes(hB64)));
  const payload = JSON.parse(new TextDecoder().decode(b64uToBytes(pB64)));
  const nowSec = Math.floor(Date.now() / 1000);
  if (header.alg !== 'RS256' || !header.kid || Number(payload.exp || 0) <= nowSec) return null;
  if (!validarClaims(payload)) return null;

  const pubKey = await getJwkKey(jwksUrl, header.kid);
  if (!pubKey) return null;
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', pubKey, b64uToBytes(sB64), new TextEncoder().encode(`${hB64}.${pB64}`));
  return ok ? payload : null;
}

async function verificarSmileActivo(request, env) {
  const projectId = env.FIREBASE_PROJECT_ID || 'imgwiihope';
  const projectNumber = String(env.FIREBASE_PROJECT_NUMBER || '704987034590').trim();
  const authHdr = request.headers.get('Authorization') || '';
  const token = authHdr.startsWith('Bearer ') ? authHdr.slice(7).trim() : '';
  if (!token) return { error: 'No autorizado', status: 401 };

  const payload = await verificarJwtRS256(token, AUTH_JWKS_URL, (p) =>
    p.aud === projectId && p.iss === `https://securetoken.google.com/${projectId}` && Boolean(p.sub)
  ).catch(() => null);
  if (!payload) return { error: 'Sesión inválida o expirada', status: 401 };

  const acHdr = (request.headers.get('X-Firebase-AppCheck') || '').trim();
  if (acHdr) {
    const acOk = await verificarJwtRS256(acHdr, APPCHECK_JWKS_URL, (p) => {
      const aud = Array.isArray(p.aud) ? p.aud : [p.aud];
      return aud.includes(`projects/${projectNumber}`) && String(p.iss || '').endsWith(`/${projectNumber}`);
    }).catch(() => null);
    if (!acOk) return { error: 'App Check inválido', status: 403 };
  } else if (String(env.APP_CHECK_ENFORCED || '') === 'true') {
    return { error: 'Falta cabecera X-Firebase-AppCheck', status: 403 };
  }

  const now = Date.now();
  const hit = _smileCache.get(payload.sub);
  if (hit && now < hit.exp) {
    return hit.ok ? { uid: payload.sub } : { error: 'Cuenta pendiente de activación', status: 403 };
  }

  const fsUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/smiles/${encodeURIComponent(payload.sub)}`;
  const fsRes = await fetch(fsUrl, {
    headers: { Authorization: `Bearer ${token}`, ...(acHdr ? { 'X-Firebase-AppCheck': acHdr } : {}) }
  });
  if (!fsRes.ok) return { error: 'No se pudo verificar estado en Firestore', status: 401 };

  const doc = await fsRes.json();
  const rol = String(doc?.fields?.rol?.stringValue || '').toLowerCase();
  const estado = String(doc?.fields?.estado?.stringValue || '').toLowerCase();
  const ok = rol === 'smile' && estado === 'activo';

  if (_smileCache.size > 100) _smileCache.clear();
  _smileCache.set(payload.sub, { ok, exp: now + 60_000 });
  return ok ? { uid: payload.sub } : { error: 'Cuenta pendiente de activación', status: 403 };
}

async function resolverKeyUnica(bucket, folder, baseName, ext) {
  let key = `${folder}/${baseName}.${ext}`;
  const exists = await bucket.head(key);
  if (!exists) return key;
  const suf = `${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 4)}`;
  return `${folder}/${baseName}_${suf}.${ext}`;
}

async function handleMedia(request, env, url) {
  if (!env.MEDIA_PUB) return json({ ok: false, error: 'Bucket R2 MEDIA_PUB no configurado' }, 500);

  const auth = await verificarSmileActivo(request, env);
  if (auth.error) return json({ ok: false, error: auth.error }, auth.status);

  const baseUrl = String(env.MEDIA_PUBLIC_URL || 'https://media.wiihope.com').replace(/\/+$/, '');

  if (request.method === 'GET') {
    const prefix = cleanPath(url.searchParams.get('prefix') || '');
    const cursor = url.searchParams.get('cursor') || undefined;
    const list = await env.MEDIA_PUB.list({
      prefix,
      cursor,
      limit: 500,
      include: ['httpMetadata', 'customMetadata']
    });
    const objetos = (list.objects || []).map((o) => buildItem(o, baseUrl));
    return json({ ok: true, objetos, truncated: Boolean(list.truncated), cursor: list.cursor || null });
  }

  if (request.method === 'POST') {
    const form = await request.formData().catch(() => null);
    const file = form?.get('file');
    if (!(file instanceof Blob) || file.size <= 0) return json({ ok: false, error: 'Archivo requerido' }, 400);
    if (file.size > MAX_FILE_BYTES) return json({ ok: false, error: 'Tamaño máximo permitido: 95 MB' }, 400);

    const mime = String(file.type || '').toLowerCase();
    if (!MIME_OK.has(mime)) return json({ ok: false, error: `Formato no permitido (${mime || 'desconocido'})` }, 400);

    const folder = cleanPath(form?.get('carpeta') || 'general') || 'general';
    const rawName = String(form?.get('nombre') || file.name || 'archivo');
    const ext = EXT_FROM_MIME[mime] || rawName.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
    const baseName = slugBase(rawName);
    const key = await resolverKeyUnica(env.MEDIA_PUB, folder, baseName, ext);
    const w = String(Math.max(0, Number(form?.get('w') || 0)) || '');
    const h = String(Math.max(0, Number(form?.get('h') || 0)) || '');
    const type = detectType(mime, key);
    const id = idFromKey(key);

    const putRes = await env.MEDIA_PUB.put(key, file.stream(), {
      httpMetadata: { contentType: mime, cacheControl: MEDIA_CACHE_CC },
      customMetadata: { id, uid: auth.uid, type, ...(w ? { w } : {}), ...(h ? { h } : {}) }
    });

    const item = buildItem(
      { key, size: file.size, uploaded: putRes?.uploaded || new Date(), httpMetadata: { contentType: mime }, customMetadata: { id, uid: auth.uid, type, w, h } },
      baseUrl
    );
    return json({ ok: true, item }, 201);
  }

  if (request.method === 'PATCH') {
    const body = await request.json().catch(() => null);
    const oldKey = cleanPath(body?.oldKey || '');
    const newFolder = cleanPath(body?.newFolder || '') || oldKey.split('/').slice(0, -1).join('/') || 'general';
    const rawNewName = String(body?.newName || '').trim();
    if (!oldKey || !rawNewName) return json({ ok: false, error: 'Parámetros inválidos' }, 400);

    const oldObj = await env.MEDIA_PUB.get(oldKey);
    if (!oldObj) return json({ ok: false, error: 'Archivo no encontrado en R2' }, 404);

    const ext = (rawNewName.includes('.') ? rawNewName.split('.').pop() : oldKey.split('.').pop())?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
    const baseName = slugBase(rawNewName);
    const targetKey = `${newFolder}/${baseName}.${ext}`;
    if (targetKey === oldKey) {
      return json({ ok: true, oldKey, item: buildItem(oldObj, baseUrl) });
    }

    const newKey = await resolverKeyUnica(env.MEDIA_PUB, newFolder, baseName, ext);
    const mime = oldObj.httpMetadata?.contentType || 'application/octet-stream';
    const prevMeta = oldObj.customMetadata || {};
    const type = prevMeta.type || detectType(mime, newKey);
    const id = prevMeta.id || idFromKey(newKey);
    const meta = { ...prevMeta, id, type, uid: prevMeta.uid || auth.uid };

    await env.MEDIA_PUB.put(newKey, oldObj.body, {
      httpMetadata: { contentType: mime, cacheControl: MEDIA_CACHE_CC },
      customMetadata: meta
    });
    await env.MEDIA_PUB.delete(oldKey);

    const item = buildItem(
      { key: newKey, size: oldObj.size, uploaded: new Date(), httpMetadata: { contentType: mime }, customMetadata: meta },
      baseUrl
    );
    return json({ ok: true, oldKey, item });
  }

  if (request.method === 'DELETE') {
    let keys = [];
    const qKey = url.searchParams.get('key');
    if (qKey) {
      keys = [cleanPath(qKey)].filter(Boolean);
    } else {
      const body = await request.json().catch(() => null);
      if (Array.isArray(body?.keys)) keys = body.keys.map((k) => cleanPath(k)).filter(Boolean);
    }
    if (!keys.length) return json({ ok: false, error: 'Se requiere al menos una clave' }, 400);

    for (let i = 0; i < keys.length; i += 1000) {
      await env.MEDIA_PUB.delete(keys.slice(i, i + 1000));
    }
    return json({ ok: true, deleted: keys });
  }

  return json({ ok: false, error: 'Método no permitido' }, 405);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/media') {
      try {
        return await handleMedia(request, env, url);
      } catch (err) {
        console.error('[worker /api/media]', err);
        return json({ ok: false, error: 'Error interno en almacenamiento R2' }, 500);
      }
    }
    return env.ASSETS.fetch(request);
  }
};
