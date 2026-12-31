// src/feature/archivos/archivos.js
// Orquestador del panel /panel conectado a R2 real (/api/media -> MEDIA_PUB) + mapa Firestore archivos/{uid}

import { STORAGE_KEYS, MEDIA_CFG } from '@semillas';
import { getls, savels } from '@widev/storage.js';
import { Mensaje } from '@widev/mensajes.js';
import { wiConfirmar } from '@widev/confirmar.js';
import { wiAtajo } from '@widev/atajos.js';
import { wicopy } from '@widev/copy.js';
import { cerrarMenuUsuario } from '@layouts/principal.js';
import {
  eliminarArchivosR2,
  eliminarItemsFirestore,
  guardarCarpetasFirestore,
  guardarItemFirestore,
  leerIndiceFirestore,
  listarArchivosR2,
  renombrarArchivoR2,
  subirArchivoR2
} from '@servicios/r2Storage.js';
import { TYPE_ICO, TYPE_LBL, esc, filtrarYOrdenar, fmtBytes, fmtDate, slugFolder, slugName } from './lib/filtros.js';
import { copiarConFeedback, getPublicUrl, makeSnippet } from './lib/smartCopy.js';
import { closeMobileSheet, isMobileSplit, launchGaleria, openMobileSheet, placeInspector, renderInspector, syncInspectorSnippet } from './lib/vistaPrevia.js';

const $ = (id) => document.getElementById(id);

const normalizarItem = (it) => ({
  ...it,
  src: it.url || it.src || getPublicUrl(it)
});
const sinSrc = ({ src, ...rest }) => rest;

export function init() {
  if (!$('iwTbody')) return;

  const sesion = getls(STORAGE_KEYS.sesion);
  const uid = sesion?.uid || '';

  const savedFolders = getls(STORAGE_KEYS.carpetasExtra);
  let folders = Array.isArray(savedFolders) && savedFolders.length ? [...savedFolders] : [...MEDIA_CFG.carpetasBase];
  let items = [];
  let copyFmt = getls(STORAGE_KEYS.demoFmt) || 'url';

  let fltFolder = 'all';
  let fltType = 'all';
  let qTxt = '';
  let sortCol = 'date';
  let sortDir = -1;
  let viewMode = 'table';
  const selected = new Set();
  let openId = null;
  let inFmt = 'url';
  let subiendo = false;

  const setStatusPill = (modo = 'ok', texto = '') => {
    const pill = document.querySelector('.iw-status-pill');
    const lbl = $('iwHdrStats');
    pill?.classList.toggle('is-sync', modo === 'sync');
    if (lbl && texto) lbl.textContent = texto;
  };

  const setUploadProgress = (visible, lbl = 'Subiendo…', pct = 0) => {
    const box = $('iwUpProg');
    if (!box) return;
    box.classList.toggle('is-hidden', !visible);
    if ($('iwUpProgLbl')) $('iwUpProgLbl').textContent = lbl;
    if ($('iwUpProgPct')) $('iwUpProgPct').textContent = `${pct}%`;
    if ($('iwUpProgBar')) $('iwUpProgBar').style.setProperty('--pct', `${Math.max(4, Math.min(100, pct))}%`);
  };

  const mergeFolders = (...listas) => {
    const set = new Set(MEDIA_CFG.carpetasBase);
    for (const l of listas) {
      if (Array.isArray(l)) l.forEach((f) => { const clean = slugFolder(f); if (clean) set.add(clean); });
    }
    folders = [...set];
    savels(STORAGE_KEYS.carpetasExtra, folders, 24 * 365);
  };

  const handleAuthError = async (err) => {
    if (err?.status === 401 || err?.status === 403) {
      Mensaje(err.message || 'Sesión no autorizada', 'error');
      const { salir } = await import('@feature/auth/sesion.js');
      setTimeout(() => salir(), 900);
      return true;
    }
    return false;
  };

  const getList = () => filtrarYOrdenar(items, { fltFolder, fltType, qTxt, sortCol, sortDir });

  const syncSelects = () => {
    const opts = folders.map((f) => `<option value="${esc(f)}">${esc(f)}</option>`).join('');
    const s1 = $('iwUpDest');
    if (s1) {
      const prev = s1.value;
      s1.innerHTML = opts;
      s1.value = folders.includes(prev) ? prev : folders[0];
    }
    const s2 = $('iwEdFolder');
    if (s2) s2.innerHTML = opts;
    const selFmt = $('iwSelCopyFmt');
    if (selFmt) selFmt.value = copyFmt;
  };

  const renderTabs = () => {
    const box = $('iwFolderTabs');
    if (!box) return;
    const roots = ['all', ...folders];
    box.innerHTML = roots.map((f) => {
      const cnt = f === 'all' ? items.length : items.filter((x) => x.folder === f).length;
      return `<button type="button" class="iw-ftab${fltFolder === f ? ' is-active' : ''}" data-ftab="${esc(f)}" role="tab" aria-selected="${fltFolder === f}">${esc(f === 'all' ? 'Todo' : f)} <b>${cnt}</b></button>`;
    }).join('');
    box.querySelectorAll('[data-ftab]').forEach((b) => b.addEventListener('click', () => {
      fltFolder = b.getAttribute('data-ftab') || 'all';
      render();
    }));
  };

  const renderStats = () => {
    const total = items.reduce((a, b) => a + (b.size || 0), 0);
    const nImg = items.filter((x) => x.type === 'image').length;
    const nVid = items.filter((x) => x.type === 'video').length;
    const nAud = items.filter((x) => x.type === 'audio').length;
    const nDoc = items.filter((x) => x.type === 'doc').length;

    if ($('iwStBytes')) $('iwStBytes').textContent = `${fmtBytes(total)} / 10 GB`;
    setStatusPill('ok', `${items.length} ${items.length === 1 ? 'archivo' : 'archivos'} · ${fmtBytes(total)}`);
    if ($('iwTabsInfo')) $('iwTabsInfo').textContent = `${folders.length} ${folders.length === 1 ? 'carpeta' : 'carpetas'}`;
    if ($('iwStMeterBar')) $('iwStMeterBar').style.setProperty('--pct', `${Math.max(total > 0 ? 3 : 0, Math.min(100, (total / MEDIA_CFG.cuotaGratisBytes) * 100))}%`);
    const mini = $('iwStMini');
    if (mini) {
      mini.innerHTML = [['Img', nImg], ['Vid', nVid], ['Aud', nAud], ['PDF', nDoc]]
        .map(([l, n]) => `<div class="iw-qchip"><b>${n}</b>${l}</div>`).join('');
    }

    const base = fltFolder === 'all' ? items : items.filter((x) => x.folder === fltFolder);
    if ($('iwCAll')) $('iwCAll').textContent = String(base.length);
    if ($('iwCImg')) $('iwCImg').textContent = String(base.filter((x) => x.type === 'image').length);
    if ($('iwCVid')) $('iwCVid').textContent = String(base.filter((x) => x.type === 'video').length);
    if ($('iwCAud')) $('iwCAud').textContent = String(base.filter((x) => x.type === 'audio').length);
    if ($('iwCDoc')) $('iwCDoc').textContent = String(base.filter((x) => x.type === 'doc').length);
  };

  const thumbHtml = (it, cls = 'iw-mini-thumb') => {
    if (it.type === 'image' && it.src) {
      const contain = /svg|logo/i.test(it.name) ? ' is-contain' : '';
      return `<span class="${cls}${contain}"><img class="iw-gal-img" src="${esc(it.src)}" alt="${esc(it.name)}" data-gid="${esc(it.id)}" loading="lazy" /></span>`;
    }
    return `<span class="${cls} is-${it.type}"><i class="${TYPE_ICO[it.type] || TYPE_ICO.doc}" aria-hidden="true"></i></span>`;
  };

  const refreshInspector = () => {
    const it = items.find((x) => x.id === openId) || null;
    renderInspector(it, { inFmt, syncSelects });
  };

  const openItem = (id) => {
    openId = id;
    refreshInspector();
    if (isMobileSplit()) openMobileSheet();
    render();
  };

  const render = () => {
    renderTabs();
    renderStats();
    const list = getList();
    const tb = $('iwTbody');
    const gr = $('iwGrid');
    const tw = $('iwTableWrap');
    const em = $('iwEmpty');
    if (!tb || !gr || !tw || !em) return;

    if ($('iwFootCount')) $('iwFootCount').textContent = `${list.length} de ${items.length} ${items.length === 1 ? 'archivo' : 'archivos'}`;
    document.querySelectorAll('.iw-sort').forEach((b) => b.classList.toggle('is-active', b.getAttribute('data-sort') === sortCol));

    tw.classList.toggle('is-hidden', viewMode !== 'table' || !list.length);
    gr.classList.toggle('is-hidden', viewMode !== 'grid' || !list.length);
    em.classList.toggle('is-hidden', Boolean(list.length));

    if (list.length) {
      tb.innerHTML = list.map((it) => {
        const sel = selected.has(it.id);
        const act = openId === it.id;
        return `<tr class="iw-row${sel ? ' is-selected' : ''}${act ? ' is-open' : ''}" data-open="${esc(it.id)}">
          <td class="col-chk iw-td-chk"><input type="checkbox" class="iw-chk" data-chk="${esc(it.id)}" ${sel ? 'checked' : ''} aria-label="Seleccionar ${esc(it.name)}" /></td>
          <td>
            <div class="iw-file-cell">
              ${thumbHtml(it)}
              <div class="iw-file-txt">
                <strong>${esc(it.name)}</strong>
                <small class="iw-desk-sub">${it.w ? `${it.w}×${it.h} px` : TYPE_LBL[it.type]}</small>
                <small class="iw-mob-sub">${esc(it.folder)} · ${fmtBytes(it.size)}</small>
              </div>
            </div>
          </td>
          <td class="iw-td-link">
            <div class="iw-link-box" data-copy-box="${esc(it.id)}" title="Clic para copiar (${esc(copyFmt.toUpperCase())})">
              <input type="text" class="iw-link-inp" readonly value="${esc(it.src)}" aria-label="Enlace de ${esc(it.name)}" />
              <button type="button" class="iw-link-ico" data-copy="${esc(it.id)}" aria-label="Copiar enlace">
                <i class="fa-regular fa-copy" aria-hidden="true"></i>
              </button>
            </div>
          </td>
          <td class="iw-td-type"><span class="iw-badge is-${it.type}">${TYPE_LBL[it.type]}</span></td>
          <td class="iw-td-size">${fmtBytes(it.size)}</td>
          <td class="iw-td-date">${fmtDate(it.date)}</td>
          <td class="iw-td-acts">
            <div class="iw-td-acts-in">
              <button type="button" class="iw-copy-chip iw-copy-mob" data-copy="${esc(it.id)}" aria-label="Copiar enlace">
                <i class="fa-regular fa-copy" aria-hidden="true"></i>
                <span>Copiar</span>
              </button>
              <a href="${esc(it.src)}" target="_blank" rel="noopener" class="iw-row-act" title="Abrir archivo" aria-label="Abrir archivo">
                <i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i>
              </a>
              <button type="button" class="iw-row-del" data-del="${esc(it.id)}" title="Eliminar" aria-label="Eliminar">
                <i class="fa-regular fa-trash-can" aria-hidden="true"></i>
              </button>
            </div>
          </td>
        </tr>`;
      }).join('');

      gr.innerHTML = list.map((it) => `
        <article class="iw-gcard${openId === it.id ? ' is-open' : ''}" data-open="${esc(it.id)}">
          ${thumbHtml(it, 'iw-gcard-img')}
          <div class="iw-gcard-body">
            <strong>${esc(it.name)}</strong>
            <div class="iw-gcard-foot">
              <small>${fmtBytes(it.size)}</small>
              <button type="button" class="iw-copy-chip" data-copy="${esc(it.id)}" aria-label="Copiar enlace">
                <i class="fa-regular fa-copy" aria-hidden="true"></i>
                <span>Copiar</span>
              </button>
            </div>
          </div>
        </article>`).join('');

      const bind = (root) => {
        root.querySelectorAll('[data-open]').forEach((el) => el.addEventListener('click', (e) => {
          if (e.target instanceof Element && e.target.closest('input, a, [data-copy], [data-copy-box], [data-del]')) return;
          openItem(el.getAttribute('data-open'));
        }));
        root.querySelectorAll('[data-chk]').forEach((chk) => chk.addEventListener('change', (e) => {
          e.stopPropagation();
          const id = chk.getAttribute('data-chk');
          if (chk.checked) selected.add(id);
          else selected.delete(id);
          render();
        }));
        root.querySelectorAll('[data-copy-box]').forEach((box) => box.addEventListener('click', (e) => {
          e.stopPropagation();
          const it = items.find((x) => x.id === box.getAttribute('data-copy-box'));
          if (!it) return;
          copiarConFeedback({
            texto: makeSnippet(it, copyFmt),
            boxEl: box,
            inpEl: box.querySelector('input'),
            icoEl: box.querySelector('i'),
            fmt: copyFmt
          });
        }));
        root.querySelectorAll('[data-copy]').forEach((btn) => btn.addEventListener('click', (e) => {
          if (btn.closest('[data-copy-box]')) return;
          e.stopPropagation();
          const it = items.find((x) => x.id === btn.getAttribute('data-copy'));
          if (!it) return;
          copiarConFeedback({
            texto: makeSnippet(it, copyFmt),
            btnEl: btn,
            icoEl: btn.querySelector('i'),
            lblEl: btn.querySelector('span'),
            fmt: copyFmt
          });
        }));
        root.querySelectorAll('[data-del]').forEach((btn) => btn.addEventListener('click', (e) => {
          e.stopPropagation();
          askDelete(btn.getAttribute('data-del'));
        }));
      };
      bind(tb);
      bind(gr);
    }

    const chkAll = $('iwChkAll');
    if (chkAll) chkAll.checked = list.length > 0 && list.every((x) => selected.has(x.id));
    $('iwBulkBar')?.classList.toggle('is-hidden', selected.size === 0);
    document.body.classList.toggle('has-bulk', selected.size > 0);
    if ($('iwBulkCnt')) $('iwBulkCnt').textContent = String(selected.size);
  };

  const cargarDatos = async (mostrarAviso = false) => {
    cerrarMenuUsuario();
    setStatusPill('sync', 'Sincronizando R2…');
    try {
      const [r2Items, fsIndex] = await Promise.all([
        listarArchivosR2(),
        leerIndiceFirestore(uid).catch(() => ({ carpetas: [], items: {} }))
      ]);
      const r2Folders = r2Items.map((x) => x.folder).filter(Boolean);
      mergeFolders(folders, fsIndex.carpetas, r2Folders);

      items = r2Items.map((it) => {
        const metaFs = fsIndex.items?.[it.id] || {};
        return normalizarItem({
          ...it,
          w: it.w || metaFs.w || 0,
          h: it.h || metaFs.h || 0
        });
      });

      if (!items.some((x) => x.id === openId)) openId = items[0]?.id || null;
      selected.clear();
      syncSelects();
      refreshInspector();
      render();
      if (mostrarAviso) Mensaje(`Sincronizado (${items.length} archivos)`, 'success');
    } catch (err) {
      console.error('[archivos cargar]', err);
      const redir = await handleAuthError(err);
      if (!redir) {
        setStatusPill('sync', 'Sin conexión R2');
        Mensaje(err?.message || 'No se pudo cargar R2', 'error');
      }
      render();
    }
  };

  const askDelete = async (id) => {
    const it = items.find((x) => x.id === id);
    if (!it) return;
    const ok = await wiConfirmar(`Se eliminará físicamente "${esc(it.name)}" de R2.`, {
      titulo: '¿Eliminar archivo?',
      tipo: 'danger',
      siTexto: 'Eliminar',
      noTexto: 'Cancelar'
    });
    if (!ok) return;

    try {
      await eliminarArchivosR2([it.key]);
      eliminarItemsFirestore(uid, [it.id]);
      items = items.filter((x) => x.id !== id);
      selected.delete(id);
      if (openId === id) {
        if (isMobileSplit()) closeMobileSheet();
        openId = items[0]?.id || null;
        refreshInspector();
      }
      render();
      Mensaje('Archivo eliminado de R2', 'info');
    } catch (err) {
      if (!(await handleAuthError(err))) Mensaje(err?.message || 'No se pudo eliminar', 'error');
    }
  };

  const addFiles = async (fileList) => {
    const files = [...fileList].filter(Boolean);
    if (!files.length || subiendo) return;
    subiendo = true;
    const folder = $('iwUpDest')?.value || folders[0];
    let ultimo = null;
    let subidos = 0;

    try {
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const label = files.length > 1 ? `(${i + 1}/${files.length}) ${f.name}` : f.name;
        setUploadProgress(true, label, 5);
        const item = await subirArchivoR2(f, folder, {
          autoWebP: true,
          onProgress: (pct) => setUploadProgress(true, label, pct)
        });
        const normItem = normalizarItem(item);
        items.unshift(normItem);
        guardarItemFirestore(uid, sinSrc(normItem));
        ultimo = normItem;
        subidos++;
      }
      mergeFolders(folders, [folder]);
      guardarCarpetasFirestore(uid, folders);
      if (ultimo) openItem(ultimo.id);
      else render();
      Mensaje(subidos === 1 ? 'Archivo subido a R2' : `${subidos} archivos subidos a R2`, 'success');
    } catch (err) {
      console.error('[archivos subir]', err);
      if (!(await handleAuthError(err))) Mensaje(err?.message || 'Error al subir archivo', 'error');
    } finally {
      subiendo = false;
      setTimeout(() => setUploadProgress(false), 600);
    }
  };

  const stepItem = (dir) => {
    const list = getList();
    if (!list.length) return;
    const idx = list.findIndex((x) => x.id === openId);
    const nxt = list[(idx + dir + list.length) % list.length];
    if (nxt) {
      openId = nxt.id;
      refreshInspector();
      render();
    }
  };

  const onResize = () => {
    if (!isMobileSplit()) {
      $('iwSheetBg')?.classList.add('is-hidden');
      $('iwSheet')?.classList.add('is-hidden');
      placeInspector(false);
    }
  };
  const onPaste = (e) => {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName || '')) return;
    const files = [...(e.clipboardData?.files || [])];
    if (files.length) addFiles(files);
  };
  const onKeyEsc = (e) => {
    if (e.key !== 'Escape') return;
    if (!$('iwMFolder')?.classList.contains('is-hidden')) $('iwMFolder')?.classList.add('is-hidden');
    else if (!$('iwSheet')?.classList.contains('is-hidden')) closeMobileSheet();
  };

  window.addEventListener('resize', onResize);
  document.addEventListener('paste', onPaste);
  document.addEventListener('keydown', onKeyEsc);

  $('iwBtnBrand')?.addEventListener('click', (e) => {
    e.preventDefault();
    fltFolder = 'all'; fltType = 'all'; qTxt = '';
    if ($('iwInpQ')) $('iwInpQ').value = '';
    $('iwBtnQX')?.classList.add('is-hidden');
    render();
  });
  $('iwBtnSyncPop')?.addEventListener('click', () => cargarDatos(true));
  $('iwBtnFootSync')?.addEventListener('click', () => cargarDatos(true));

  $('iwInpQ')?.addEventListener('input', (e) => {
    qTxt = e.target.value;
    $('iwBtnQX')?.classList.toggle('is-hidden', !qTxt);
    render();
  });
  $('iwBtnQX')?.addEventListener('click', () => {
    qTxt = '';
    if ($('iwInpQ')) $('iwInpQ').value = '';
    $('iwBtnQX')?.classList.add('is-hidden');
    render();
  });
  document.querySelectorAll('[data-type]').forEach((b) => b.addEventListener('click', () => {
    fltType = b.getAttribute('data-type') || 'all';
    document.querySelectorAll('[data-type]').forEach((x) => x.classList.toggle('is-active', x === b));
    render();
  }));
  document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => {
    viewMode = b.getAttribute('data-view') || 'table';
    document.querySelectorAll('[data-view]').forEach((x) => x.classList.toggle('is-active', x === b));
    render();
  }));
  document.querySelectorAll('.iw-sort').forEach((b) => b.addEventListener('click', () => {
    const col = b.getAttribute('data-sort') || 'date';
    if (sortCol === col) sortDir *= -1;
    else { sortCol = col; sortDir = col === 'name' ? 1 : -1; }
    render();
  }));
  $('iwSelCopyFmt')?.addEventListener('change', (e) => {
    copyFmt = e.target.value;
    savels(STORAGE_KEYS.demoFmt, copyFmt, 24 * 365);
    Mensaje(`Copiar: ${copyFmt.toUpperCase()}`, 'info');
  });
  $('iwChkAll')?.addEventListener('change', (e) => {
    getList().forEach((x) => (e.target.checked ? selected.add(x.id) : selected.delete(x.id)));
    render();
  });
  $('iwBtnReset')?.addEventListener('click', () => {
    fltFolder = 'all'; fltType = 'all'; qTxt = '';
    if ($('iwInpQ')) $('iwInpQ').value = '';
    $('iwBtnQX')?.classList.add('is-hidden');
    document.querySelectorAll('[data-type]').forEach((x) => x.classList.toggle('is-active', x.getAttribute('data-type') === 'all'));
    render();
  });

  // Subida
  const dz = $('iwDropzone');
  $('iwBtnUpTop')?.addEventListener('click', () => $('iwInpFile')?.click());
  $('iwBtnPick')?.addEventListener('click', (e) => { e.stopPropagation(); $('iwInpFile')?.click(); });
  dz?.addEventListener('click', (e) => {
    if (e.target instanceof Element && !e.target.closest('select, button')) $('iwInpFile')?.click();
  });
  ['dragenter', 'dragover'].forEach((ev) => dz?.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('is-drag'); }));
  ['dragleave', 'drop'].forEach((ev) => dz?.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('is-drag'); }));
  dz?.addEventListener('drop', (e) => addFiles(e.dataTransfer?.files || []));
  $('iwInpFile')?.addEventListener('change', (e) => {
    addFiles(e.target.files || []);
    e.target.value = '';
  });

  // Selección masiva
  $('iwBtnBulkOff')?.addEventListener('click', () => { selected.clear(); render(); });
  $('iwBtnBulkUrls')?.addEventListener('click', () => {
    wicopy(items.filter((x) => selected.has(x.id)).map((x) => x.src).join('\n'), $('iwBtnBulkUrls'), '¡Links copiados!');
    Mensaje(`${selected.size} links copiados`, 'success');
  });
  $('iwBtnBulkMd')?.addEventListener('click', () => {
    wicopy(items.filter((x) => selected.has(x.id)).map((x) => makeSnippet(x, 'md')).join('\n'), $('iwBtnBulkMd'), '¡MD copiado!');
    Mensaje(`${selected.size} links MD copiados`, 'success');
  });
  $('iwBtnBulkDel')?.addEventListener('click', async () => {
    const lista = items.filter((x) => selected.has(x.id));
    if (!lista.length) return;
    const ok = await wiConfirmar(`Se eliminarán <strong>${lista.length} archivos</strong> de R2.`, {
      titulo: `¿Eliminar ${lista.length} archivos?`,
      tipo: 'danger',
      siTexto: 'Eliminar',
      noTexto: 'Cancelar'
    });
    if (!ok) return;

    try {
      await eliminarArchivosR2(lista.map((x) => x.key));
      eliminarItemsFirestore(uid, lista.map((x) => x.id));
      items = items.filter((x) => !selected.has(x.id));
      if (openId && selected.has(openId)) {
        openId = items[0]?.id || null;
        refreshInspector();
      }
      selected.clear();
      render();
      Mensaje(`${lista.length} archivos eliminados de R2`, 'info');
    } catch (err) {
      if (!(await handleAuthError(err))) Mensaje(err?.message || 'Error al eliminar lote', 'error');
    }
  });

  // Inspector
  $('iwSheetBg')?.addEventListener('click', closeMobileSheet);
  $('iwBtnSheetClose')?.addEventListener('click', closeMobileSheet);
  $('iwBtnInZoom')?.addEventListener('click', () => openId && launchGaleria(openId));
  $('iwBtnInPrev')?.addEventListener('click', () => stepItem(-1));
  $('iwBtnInNext')?.addEventListener('click', () => stepItem(1));
  document.querySelectorAll('[data-pbg]').forEach((b) => b.addEventListener('click', () => {
    const box = $('iwInPrevBox');
    if (!box) return;
    box.classList.remove('is-soft', 'is-checker', 'is-dark');
    box.classList.add(`is-${b.getAttribute('data-pbg')}`);
    document.querySelectorAll('[data-pbg]').forEach((x) => x.classList.toggle('is-active', x === b));
  }));
  document.querySelectorAll('[data-dfmt]').forEach((b) => b.addEventListener('click', () => {
    inFmt = b.getAttribute('data-dfmt') || 'url';
    syncInspectorSnippet(items.find((x) => x.id === openId), inFmt);
  }));
  const copyInspector = (el) => {
    const inp = $('iwInUrlInp');
    const btn = $('iwBtnInCopy');
    copiarConFeedback({
      texto: inp?.value || '',
      boxEl: el,
      inpEl: inp,
      btnEl: btn,
      icoEl: btn?.querySelector('i'),
      fmt: inFmt
    });
  };
  $('iwBtnInCopy')?.addEventListener('click', () => copyInspector($('iwBtnInCopy')));
  $('iwInUrlInp')?.addEventListener('click', () => copyInspector($('iwInUrlInp')));
  $('iwFrmEdit')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const it = items.find((x) => x.id === openId);
    if (!it) return;
    const newName = slugName($('iwEdName')?.value || it.name);
    const newFolder = $('iwEdFolder')?.value || it.folder;
    try {
      const updated = normalizarItem(await renombrarArchivoR2(it.key, newName, newFolder));
      const idx = items.findIndex((x) => x.id === it.id);
      if (idx >= 0) items[idx] = updated;
      openId = updated.id;
      if (it.id !== updated.id) eliminarItemsFirestore(uid, [it.id]);
      guardarItemFirestore(uid, sinSrc(updated));
      syncInspectorSnippet(updated, inFmt);
      refreshInspector();
      render();
      Mensaje('Archivo actualizado en R2', 'success');
    } catch (err) {
      if (!(await handleAuthError(err))) Mensaje(err?.message || 'Error al renombrar', 'error');
    }
  });
  $('iwBtnInDel')?.addEventListener('click', () => openId && askDelete(openId));

  // Modal nueva carpeta
  $('iwBtnNewFolder')?.addEventListener('click', () => {
    if ($('iwInpNewF')) $('iwInpNewF').value = '';
    if ($('iwFUrlPrev')) $('iwFUrlPrev').textContent = '...';
    $('iwMFolder')?.classList.remove('is-hidden');
    setTimeout(() => $('iwInpNewF')?.focus(), 50);
  });
  $('iwInpNewF')?.addEventListener('input', (e) => {
    if ($('iwFUrlPrev')) $('iwFUrlPrev').textContent = slugFolder(e.target.value) || '...';
  });
  document.querySelectorAll('[data-close-m]').forEach((el) => el.addEventListener('click', () => $('iwMFolder')?.classList.add('is-hidden')));
  $('iwFrmFolder')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = slugFolder($('iwInpNewF')?.value || '');
    if (!f) return Mensaje('Escribe una ruta válida', 'warning');
    if (!folders.includes(f)) {
      folders.push(f);
      savels(STORAGE_KEYS.carpetasExtra, folders, 24 * 365);
      guardarCarpetasFirestore(uid, folders);
    }
    fltFolder = f;
    syncSelects();
    render();
    $('iwMFolder')?.classList.add('is-hidden');
    Mensaje(`Carpeta "${f}" creada`, 'success');
  });

  // Atajos
  wiAtajo('/', () => $('iwInpQ')?.focus());
  wiAtajo('u', () => $('iwInpFile')?.click());
  wiAtajo('arrowdown', () => {
    if (!$('wi_img_modal')?.classList.contains('active') && $('iwTbody')) stepItem(1);
  });
  wiAtajo('arrowup', () => {
    if (!$('wi_img_modal')?.classList.contains('active') && $('iwTbody')) stepItem(-1);
  });

  syncSelects();
  refreshInspector();
  render();
  cargarDatos(false);

  return () => {
    window.removeEventListener('resize', onResize);
    document.removeEventListener('paste', onPaste);
    document.removeEventListener('keydown', onKeyEsc);
  };
}

export default { init };
