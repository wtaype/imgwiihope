// @ts-check
import fs from 'node:fs';
import { defineConfig, passthroughImageService } from 'astro/config';
import { linkweb } from './src/wii.js';

function readLocalEnv() {
  /** @type {Record<string, string>} */
  const out = {};
  try {
    if (!fs.existsSync('.env')) return out;
    for (const line of fs.readFileSync('.env', 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      let val = m[2].trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      out[m[1]] = val;
    }
  } catch {}
  return out;
}

/** @returns {any} */
function wiCloudflareLocalDev() {
  /** @type {Promise<any> | null} */
  let platformPromise = null;

  const getPlatform = () => {
    if (!platformPromise) {
      const localEnv = readLocalEnv();
      // Inyecta credenciales locales de .env a process.env para remote:true sin usar 'wrangler login'
      if (localEnv.CLOUDFLARE_ACCOUNT_ID && !process.env.CLOUDFLARE_ACCOUNT_ID) {
        process.env.CLOUDFLARE_ACCOUNT_ID = localEnv.CLOUDFLARE_ACCOUNT_ID;
      }
      if (localEnv.CLOUDFLARE_API_TOKEN && !process.env.CLOUDFLARE_API_TOKEN) {
        process.env.CLOUDFLARE_API_TOKEN = localEnv.CLOUDFLARE_API_TOKEN;
      }
      platformPromise = import('wrangler')
        .then(({ getPlatformProxy }) => getPlatformProxy({ configPath: './wrangler.jsonc', persist: true }))
        .catch((/** @type {any} */ err) => {
          console.warn('[wiCloudflareLocalDev]', err?.message || err);
          return null;
        });
    }
    return platformPromise;
  };

  return {
    name: 'wi-cloudflare-local-dev',
    apply: 'serve',
    /** @param {any} server */
    configureServer(server) {
      server.httpServer?.once('close', () => platformPromise?.then((p) => p?.dispose?.()).catch(() => {}));
      server.middlewares.use(async (/** @type {any} */ req, /** @type {any} */ res, /** @type {any} */ next) => {
        const rawUrl = req.url || '';
        if (!rawUrl.startsWith('/api/') && rawUrl !== '/api') return next();
        try {
          if (!fs.existsSync('worker.js')) {
            res.statusCode = 503;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            return res.end(JSON.stringify({ ok: false, error: 'worker.js aún no creado (Fase 4).' }));
          }
          const platform = await getPlatform();
          const headers = new Headers();
          for (const [k, v] of Object.entries(req.headers)) {
            if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : String(v));
          }
          const method = (req.method || 'GET').toUpperCase();
          const chunks = method !== 'GET' && method !== 'HEAD'
            ? await (async () => { /** @type {Buffer[]} */ const a = []; for await (const c of req) a.push(c); return a; })()
            : [];
          const webReq = new Request(`http://${req.headers.host || 'localhost:4321'}${rawUrl}`, {
            method,
            headers,
            ...(chunks.length ? { body: Buffer.concat(chunks) } : {})
          });
          const mod = await server.ssrLoadModule('/worker.js');
          const waitUntil = (/** @type {Promise<unknown>} */ p) => Promise.resolve(p).catch(() => {});
          /** @type {Response} */
          const webRes = await mod.default.fetch(
            webReq,
            { ...readLocalEnv(), ...(platform?.env || {}) },
            platform?.ctx || { waitUntil }
          );
          res.statusCode = webRes.status;
          webRes.headers.forEach((v, k) => {
            if (!['content-encoding', 'transfer-encoding'].includes(k.toLowerCase())) {
              res.setHeader(k, v);
            }
          });
          res.end(Buffer.from(await webRes.arrayBuffer()));
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          console.warn('[wiCloudflareLocalDev]', msg);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ ok: false, error: msg }));
          }
        }
      });
    }
  };
}

export default defineConfig({
  site: linkweb,
  base: '/',
  compressHTML: true,
  devToolbar: { enabled: false },

  prefetch: {
    prefetchAll: true,
    defaultStrategy: 'hover'
  },

  build: {
    inlineStylesheets: 'auto'
  },

  image: {
    service: passthroughImageService()
  },

  vite: {
    plugins: [wiCloudflareLocalDev()],
    optimizeDeps: {
      include: ['firebase/app', 'firebase/auth', 'firebase/firestore/lite']
    },
    build: {
      target: 'esnext',
      minify: true,
      cssMinify: true,
      cssCodeSplit: true,
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks(id) {
            const norm = id.replace(/\\/g, '/');
            if (norm.includes('firebase/firestore') || norm.includes('@firebase/firestore')) return 'vendor-firebase-db';
            if (norm.includes('node_modules/firebase') || norm.includes('node_modules/@firebase')) return 'vendor-firebase-auth';
          }
        }
      }
    }
  }
});
