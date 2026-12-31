// src/semillas/configurar.js
// Fuente única de verdad: rutas, metadatos, claves localStorage, roles y límites de R2
import wii from '../wii.js';

export const MEDIA_URL = 'https://media.wiihope.com';

export const RUTAS = {
  auth: '/',
  panel: '/panel',
  terminos: '/terminos',
  privacidad: '/privacidad',
  notFound: '/404'
};

export const TITULOS_PAGINA = {
  auth: 'Iniciar sesión',
  panel: 'Archivos',
  terminos: 'Términos',
  privacidad: 'Privacidad',
  '404': 'No encontrado'
};

export const DESCRIPCIONES_PAGINA = {
  auth: 'Accede a ImgWii para subir archivos y copiar enlaces públicos de media.wiihope.com.',
  panel: 'Gestor limpio full width para subir archivos y copiar enlaces de media.wiihope.com.',
  terminos: 'Términos y condiciones de uso de ImgWii.',
  privacidad: 'Política de privacidad de ImgWii.',
  '404': 'La página que buscas no existe en ImgWii.'
};

export const STORAGE_KEYS = {
  tema: 'witema',
  sesion: 'wismile',
  alias: 'iw_alias',
  carpetasExtra: 'iw_carpetas_v1',
  demoItems: 'iw_demo_items_v1',
  demoFmt: 'iw_copy_fmt_v1'
};

export const TEMA_COLORES = {
  luz: '#f6f7fb',
  noche: '#0c0f15'
};

export const COL_FIRESTORE = {
  usuarios: 'smiles',
  archivos: 'archivos'
};

export const AUTH_CFG = {
  rolDefecto: 'smile',
  estadoPendiente: 'pendiente',
  estadoActivo: 'activo',
  horasSesionCorta: 12,
  keepKeys: [STORAGE_KEYS.tema, STORAGE_KEYS.alias, STORAGE_KEYS.carpetasExtra, STORAGE_KEYS.demoFmt]
};

export const MEDIA_CFG = {
  bucketName: 'media-wiihope',
  publicUrl: MEDIA_URL,
  cuotaGratisBytes: 10 * 1024 * 1024 * 1024, // 10 GB R2 free tier
  maxFileBytes: 95 * 1024 * 1024, // margen seguro bajo tope de 100 MB de Worker
  maxWebpAncho: 1920,
  webpCalidad: 0.85,
  mimePermitidos: [
    'image/webp', 'image/jpeg', 'image/png', 'image/avif', 'image/gif', 'image/svg+xml',
    'video/mp4', 'video/webm',
    'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/mp4', 'audio/m4a', 'audio/x-m4a',
    'application/pdf'
  ],
  carpetasBase: [
    'kidwii/musica',
    'kidwii/videos',
    'kidwii/recursos',
    'tourswii/tours',
    'tourswii/marca',
    'wiihope/marca'
  ]
};

export const NAVEGACION_PANEL = [
  { id: 'panel', href: RUTAS.panel, label: 'Archivos', icono: 'fa-solid fa-layer-group' }
];

export const normalizarRuta = (path = '/') => {
  const clean = String(path || '/').split('?')[0].split('#')[0].replace(/\/+$/, '');
  return clean || '/';
};

export const configurar = {
  ...wii,
  mediaUrl: MEDIA_URL,
  anio: '2026',
  temaDefecto: 'noche',
  mostrarSidebar: false, // Full-width en v1; activa true cuando sumes más módulos
  coloresTema: TEMA_COLORES,
  rutas: RUTAS,
  storageKeys: STORAGE_KEYS
};

export default configurar;
