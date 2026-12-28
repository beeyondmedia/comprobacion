import { FIREBASE_CONFIG } from './config.js';
import { recordsFromSheets, planFromSheets, indexArchive, reconcile, exportList, ledgerToList, ledgerFromList, mappingsFromList, suffix, siteStatus, suggest } from './core.js';
import { openZip, readEntry, buildZip } from './zip.js';
import * as Drive from './drive.js';
import { readXlsx } from './xlsx.js';
import { buildPpt, buildBlankPpt, slideTexts, zetabeTitle, photoLayout, slideContent, chunks, MAX_FOTOS, STATUS_COLORS, statusBox, PLANTILLAS } from './ppt.js';
import { analyzePpt, matchSites, pptStatus as pptStatusRaw, planUpdate, updatePpt, faltantes, totalFotos } from './pptmerge.js';

const $ = id => document.getElementById(id);
const perSlide = () => Number($('layout').value);
const pptStatus = (site, slide) => pptStatusRaw(site, slide, perSlide());
const pptSlide = site => state.pptMatch.get(site.title) || [];   // diapositivas de la ubicación en la PPT cargada
const DEMO = new URLSearchParams(location.search).has('demo') || !FIREBASE_CONFIG.apiKey;
// Dentro de la app principal (iframe) no se muestra la barra lateral propia.
const embebido = window.top !== window.self;
const KINDS = ['plan', 'report', 'photos'];
let backend;

const state = {
  user: null, access: null,
  files: {}, parsed: {}, sheets: {}, // archivos, su lectura en caché (por firma) y la hoja usada
  zip: null, entryByName: new Map(),
  ppt: null, pptMatch: new Map(),  // PPT ya hecha (opcional) y su relación con las ubicaciones
  result: null, current: 0, filter: 'todas',
  selected: new Map(), groups: new Map(),
  urls: new Map(),
};

// ---------------------------------------------------------------- utilidades de interfaz
function node(tag, text, cls) { const el = document.createElement(tag); if (text !== undefined && text !== null) el.textContent = text; if (cls) el.className = cls; return el; }
function setMsg(el, text, kind = '') { el.textContent = text; el.className = 'msg' + (kind ? ' ' + kind : ''); el.hidden = !text; }
const message = (text, kind = '') => setMsg($('message'), text, kind === true ? 'err' : kind);
function show(screen) {
  for (const id of ['screen-loading', 'screen-denied', 'shell']) $(id).hidden = id !== screen;
}
function view(name) {
  $('view-app').hidden = name !== 'app';
  $('nav-app').setAttribute('aria-current', 'page');
}
function steps(n) { [...$('steps').children].forEach((s, i) => s.classList.toggle('on', i < n)); }
// "MERCADO LIBRE BUEN FIN Previa" -> "mercado-libre-buen-fin-previa"
const slug = v => String(v).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70).replace(/-+$/, '');
function cid() {
  const value = slug($('campaign').value);
  if (!value) throw Error('Escribe el nombre de la campaña.');
  if ($('campaign').value !== value) $('campaign').value = value;
  return value;
}
function explain(e) {
  if (e?.code === 'permission-denied') return 'Firestore rechazó la operación: tu usuario no tiene permiso (para guardar se necesita rol Verificador o superior) o las reglas no están publicadas.';
  if (e?.code === 'unavailable') return 'Sin conexión con Firebase. Revisa tu internet e inténtalo de nuevo.';
  return e?.message || String(e);
}
const fileSig = f => `${f.name}:${f.size}:${f.lastModified}`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
function showFileName(kind) {
  const f = state.files[kind], el = $(kind + '-name');
  el.replaceChildren();
  if (!f) return;
  el.append(f.name + ' · ' + (f.size / 1048576).toFixed(1) + ' MB');
  if (kind === 'ppt') {
    const x = node('button', 'Quitar', 'btn small'); x.type = 'button'; x.style.marginLeft = '6px';
    x.onclick = e => { e.preventDefault(); state.files.ppt = null; state.ppt = null; $('ppt').value = ''; showFileName('ppt'); if (state.result) render(state.result, null, true); };
    el.append(x);
  }
}

// ---------------------------------------------------------------- fotos (miniaturas desde el ZIP local)
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };
function readError(e) {
  if (['NotReadableError', 'NotFoundError', 'SecurityError'].includes(e?.name)) {
    return 'El navegador ya no puede leer el ZIP: se movió, se renombró, cambió o se está sincronizando (OneDrive / Drive) después de elegirlo. Vuelve a elegir el ZIP (de preferencia copiado en Descargas o Escritorio) y presiona Revisar.';
  }
  return e?.message || String(e);
}
function photoUrl(photo) {
  if (!state.urls.has(photo.code)) {
    const entry = state.entryByName.get(photo.member);
    const p = entry
      ? readEntry(state.zip, entry, MIME[suffix(photo.member)] || '').then(b => URL.createObjectURL(b))
      : Promise.reject(new Error('La foto no está en el ZIP cargado. Vuelve a elegir el ZIP y presiona Revisar.'));
    state.urls.set(photo.code, p);
    p.catch(e => { console.error(photo.member, e); if (!state.readWarned) { state.readWarned = true; message(readError(e), 'err'); } });
  }
  return state.urls.get(photo.code);
}
function picture(photo) {
  const img = node('img'); img.alt = 'Evidencia ' + photo.code; img.decoding = 'async';
  const entry = state.entryByName.get(photo.member);
  // Foto de Drive: primero la miniatura de Google (no baja la foto completa); si no se deja ver, la foto completa.
  if (entry?.thumb && !entry._blob) {
    img.referrerPolicy = 'no-referrer'; img.loading = 'lazy';
    img.onerror = () => { img.onerror = null; photoUrl(photo).then(u => { img.src = u; }, () => { img.alt = 'No se pudo leer ' + photo.code; }); };
    img.src = entry.thumb.replace(/=s\d+$/, '=s480');
    return img;
  }
  photoUrl(photo).then(u => { img.src = u; }, () => { img.alt = 'No se pudo leer ' + photo.code; img.title = 'Revisa el aviso de arriba'; });
  return img;
}
function resetPhotos() { for (const p of state.urls.values()) p.then(u => URL.revokeObjectURL(u), () => {}); state.urls.clear(); state.readWarned = false; }

// ---------------------------------------------------------------- procesamiento
async function parse(kind, file) {
  const cache = state.parsed[kind];
  if (cache && cache.sig === fileSig(file)) return cache.value;
  let value;
  if (kind === 'plan') { message('Leyendo plan ' + file.name + '…'); const r = await planFromSheets(await readXlsx(file)); value = r.rows; state.sheets.plan = r.sheet + (r.sinCrudos ? ' (sin columna Nombre Crudos: se usó la Dirección como nombre)' : ''); }
  if (kind === 'report') { message('Leyendo reporte ' + file.name + '…'); const r = await recordsFromSheets(await readXlsx(file), ['DIRECCION', 'FOTOCODIGOS'], 'el reporte'); value = r.rows; state.sheets.report = r.sheet; }
  if (kind === 'photos') {
    message('Leyendo índice de ' + file.name + '…');
    const zip = await openZip(file);
    value = { zip, archives: indexArchive(zip.entries.map(e => e.name)) };
  }
  if (kind === 'ppt') { message('Leyendo diapositivas de ' + file.name + '…'); value = await analyzePpt(file); }
  state.parsed[kind] = { sig: fileSig(file), value };
  return value;
}

// Fotos desde una carpeta de Google Drive. Se arma lo mismo que con el ZIP: un "ZIP virtual" (cada foto se baja
// de Drive solo cuando se necesita) y, si no hay reporte, un renglón de reporte por carpeta o por sitio del nombre.
async function parseDrive(link) {
  const fid = Drive.idCarpeta(link);
  message('Leyendo la carpeta de Drive…');
  const r = backend.driveDemo ? demoCarpeta(state.parsed.plan.value)
    : await Drive.leerCarpeta(fid, backend.tokenDrive(), p => message(`Leyendo Drive: ${plural(p.carpetas, 'carpeta', 'carpetas')}, ${plural(p.fotos, 'foto', 'fotos')}…`));
  if (!r.fotos) throw Error(`La carpeta "${r.nombre}" de Drive no tiene fotos JPG o PNG.`);
  const token = () => { const t = backend.tokenDrive(); if (!t) throw Error('La conexión con Drive caducó (dura una hora). Presiona Revisar otra vez para reconectar.'); return t; };
  const entries = [], archives = new Map(), rows = [], conReporte = !!state.files.report;
  const ext = f => /\.(jpe?g|png)$/i.test(f.nombre) ? '' : f.mime === 'image/png' ? '.png' : '.jpg';
  const mkEntry = (name, f) => { const e = { name, thumb: f.thumb, fetch: f.fetch || (async () => Drive.bajar(f.id, token())) }; entries.push(e); return e; };
  if (conReporte) {
    // Con el reporte de Media Nitro: las fotos se reconocen por su código (nombre del archivo), como en el ZIP.
    const all = r.grupos.flatMap(g => g.fotos);
    for (const f of all) mkEntry(f.nombre + ext(f), f);
    for (const [k, v] of indexArchive(entries.map(e => e.name))) archives.set(k, v);
  } else {
    for (const u of Drive.gruposAUbicaciones(r.grupos)) {
      const codes = u.fotos.map(f => {
        let code = 'D' + f.id.toUpperCase(); while (archives.has(code)) code += 'X';
        const name = f.id + '/' + f.nombre + ext(f); mkEntry(name, f); archives.set(code, name); return code;
      });
      rows.push({ DIRECCION: u.direccion, CIUDAD: u.ciudad, FOTOCODIGOS: codes.join(',') });
    }
    state.parsed.report = { sig: 'drive:' + fid, value: rows };
  }
  const n = r.fotos;
  state.parsed.photos = { sig: 'drive:' + fid, value: { zip: { drive: fid, entries }, archives, firma: fid + ':' + n,
    resumen: `${plural(n, 'foto', 'fotos')} en ${plural(r.grupos.length, 'carpeta', 'carpetas')} de Drive ("${r.nombre}")` } };
  return state.parsed.photos.value;
}
// Demostración: carpeta de ejemplo con dos fotos dibujadas para algunas ubicaciones del plan.
function demoCarpeta(plan) {
  const lugares = plan.map(p => p.UBICACION || p.DIRECCION).filter(Boolean).slice(0, 6);
  const foto = (txt, i) => async () => { const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const g = c.getContext('2d');
    g.fillStyle = ['#2d6a8f', '#8f2d4a', '#3f8f2d'][i % 3]; g.fillRect(0, 0, 1200, 900); g.fillStyle = '#fff'; g.font = '48px sans-serif'; g.fillText(txt.slice(0, 40), 40, 450);
    return new Promise(res => c.toBlob(res, 'image/jpeg', 0.9)); };
  const grupos = lugares.map((l, k) => ({ nombre: l, ruta: ['CDMX', l], fotos: [1, 2].map(i => ({ id: `demo${k}x${i}`, nombre: `IMG_${k}${i}.jpg`, mime: 'image/jpeg', fetch: foto(l + ' · ' + i, k + i) })) }));
  return { nombre: 'Fotos de ejemplo', grupos, fotos: grupos.length * 2, carpetas: grupos.length };
}

function apply(data, firma) {
  const result = reconcile(state.parsed.report.value, state.parsed.plan.value, state.parsed.photos.value.archives,
    mappingsFromList(data.equivalencias), ledgerFromList(data.numeracion));
  const sameLot = !firma || data.loteFirma === firma;
  const seleccion = sameLot ? (data.seleccion || []) : [];
  const next = { ...data, numeracion: ledgerToList(result.ledger), seleccion, loteFirma: firma || data.loteFirma || '' };
  return { next, value: { result, seleccion, cleared: !sameLot && (data.seleccion || []).length > 0 } };
}

async function load() {
  const button = $('load'); button.disabled = true;
  try {
    const id = cid();
    const link = $('drive').value.trim(), conDrive = !!link && !state.files.photos;
    // Con Drive: primero el permiso de Google (la ventana tiene que abrirse justo al presionar Revisar)
    if (conDrive) { if (!Drive.idCarpeta(link)) throw Error('Ese no parece el link de una carpeta de Drive (…/drive/folders/…).'); if (!backend.tokenDrive()) { message('Pidiendo permiso a Google para leer Drive…'); await backend.conectarDrive(); } }
    for (const kind of KINDS) {
      if (conDrive && kind !== 'plan') continue;
      if (!state.files[kind]) throw Error('Falta elegir: ' + { plan: 'plan XLSX', report: 'reporte XLSX (o pega el link de Drive con las fotos)', photos: 'ZIP de fotografías (o pega el link de la carpeta de Drive)' }[kind]);
    }
    for (const kind of KINDS) if (!conDrive || kind === 'plan' || (kind === 'report' && state.files.report)) await parse(kind, state.files[kind]);
    if (conDrive) await parseDrive(link);
    // Siempre sincroniza el ZIP leído con el que usan miniaturas y descargas
    // (antes, si algo fallaba después de leerlo, el siguiente intento quedaba sin fotos).
    if (state.zip !== state.parsed.photos.value.zip) {
      resetPhotos();
      state.zip = state.parsed.photos.value.zip;
      state.entryByName = new Map(state.zip.entries.map(e => [e.name, e]));
    }
    state.ppt = state.files.ppt ? await parse('ppt', state.files.ppt) : null;
    if (state.ppt) setTemplate(state.ppt.template, false);   // la vista previa sigue a la plantilla de la PPT cargada
    else setTemplate(savedTemplate(), false);
    message('Conciliando y guardando numeración de la campaña…');
    const firma = conDrive ? ['drive', state.parsed.photos.value.firma, state.files.report ? fileSig(state.files.report) : ''].join('|') : KINDS.map(k => fileSig(state.files[k])).join('|');
    const out = await backend.updateCampaign(id, data => apply(data, firma));
    render(out.result, out.seleccion);
    const pend = new Set(out.result.unresolved.map(r => r.key)).size;
    const hojas = ` Plan: hoja ${state.sheets.plan}. ` + (conDrive ? `Fotos: ${state.parsed.photos.value.resumen}.` : `Reporte: hoja ${state.sheets.report}.`) +
      (out.result.skipped?.length ? ` Se omitieron ${plural(out.result.skipped.length, 'renglón', 'renglones')} del plan sin Nombre Crudos propio (${[...new Set(out.result.skipped)].join(', ')}).` : '');
    message('Lote listo' + (out.cleared ? ' (lote nuevo: se limpió la selección anterior)' : '') + '.' +
      (pend ? ` Confirma ${plural(pend, 'dirección', 'direcciones')} en el paso 2.` : '') +
      (state.ppt ? ` PPT cargada: ${plural(state.ppt.slides.length, 'diapositiva', 'diapositivas')}.` : '') + hojas, 'ok');
    refreshCampaigns();
  } catch (e) { console.error(e); message(readError(e) === (e?.message || String(e)) ? explain(e) : readError(e), 'err'); }
  finally { button.disabled = false; }
}

// ---------------------------------------------------------------- render
function kpi(n, label, main = false) { const d = node('div', undefined, 'kpi' + (main ? ' main' : '')); d.append(node('div', n, 'n'), node('div', label, 'l')); return d; }

function render(result, seleccion, keepSelection = false) {
  state.result = result; state.current = Math.min(state.current, Math.max(0, result.sites.length - 1));
  if (!keepSelection) {
    state.selected.clear(); state.groups.clear();
    const valid = new Map(result.sites.map(s => [s.title, new Set(s.photos.map(p => p.code))]));
    for (const s of seleccion || []) {
      if (!valid.has(s.title)) continue;
      state.selected.set(s.title, s.codes.filter(c => valid.get(s.title).has(c)));
      state.groups.set(s.title, s.group || '');
    }
  }
  state.pptMatch = state.ppt ? matchSites(state.ppt, result.sites) : new Map();
  if (!state.ppt && state.filter === 'ppt') state.filter = 'todas';
  for (const id of ['review', 'editor', 'delivery']) $(id).hidden = false;
  steps(4);
  const c = result.counts;
  const withPhotos = result.sites.filter(s => s.photos.length).length;
  $('summary').replaceChildren(
    kpi(result.sites.length, 'ubicaciones en el plan', true),
    kpi(withPhotos, 'con fotos'),
    kpi(result.sites.length - withPhotos, 'sin fotos'),
    kpi(c.linked, 'fotos vinculadas'),
    kpi(`${c.present}/${c.referenced}`, 'códigos del reporte en el ZIP'),
    kpi(c.extra, 'fotos sin referencia'),
  );
  $('extras').textContent = result.extra.join(', ') || 'Ninguno';
  $('extra-label').textContent = 'Fotos del ZIP sin referencia en el reporte (' + result.extra.length + ')';
  $('issues').textContent = 'Faltantes: ' + (result.missing.join(', ') || 'ninguno') + '\nConflictos: ' + (result.conflicts.join(', ') || 'ninguno');
  const list = $('unresolved'); list.replaceChildren();
  const unique = new Map(result.unresolved.map(r => [r.key, r]));
  for (const row of unique.values()) {
    const line = node('div', undefined, 'review-row');
    const label = node('div'); label.append(node('b', row.address || '(sin dirección)'), node('span', [row.provider, plural(row.codes.length, 'foto', 'fotos')].filter(Boolean).join(' · '), 'sub'));
    const select = node('select'); select.setAttribute('aria-label', 'Nombre Crudos para ' + row.address);
    const blank = node('option', 'Elegir Nombre Crudos…'); blank.value = ''; select.append(blank);
    // Primero las más parecidas (la mejor ya seleccionada; solo se guarda al confirmar).
    const sug = suggest(result.sites, row);
    if (sug.length) {
      const g = node('optgroup'); g.label = 'Más parecidas';
      for (const { site } of sug) { const o = node('option', site.title + ' · ' + site.location); o.value = site.title; g.append(o); }
      select.append(g);
      // Solo se preselecciona si es claramente la mejor (muy parecida y sin otra cerca).
      if (sug[0].score >= 0.75 && (sug.length < 2 || sug[0].score - sug[1].score >= 0.2)) { select.value = sug[0].site.title; line.classList.add('suggested'); }
    }
    const all = node('optgroup'); all.label = 'Todas las ubicaciones del plan';
    for (const site of result.sites) { const o = node('option', site.title); o.value = site.title; all.append(o); }
    select.append(all);
    const button = node('button', 'Confirmar', 'btn primary'); button.type = 'button';
    button.onclick = async () => {
      if (!select.value) return;
      button.disabled = true;
      try {
        const out = await backend.updateCampaign(cid(), data => {
          const eq = (data.equivalencias || []).filter(x => x.key !== row.key);
          eq.push({ key: row.key, title: select.value });
          return apply({ ...data, equivalencias: eq }, null);
        });
        render(out.result, out.seleccion);
        message('Equivalencia guardada para toda la campaña.', 'ok');
      } catch (e) { message(explain(e), 'err'); button.disabled = false; }
    };
    if (select.value) label.append(node('span', 'Sugerencia: revisa que sea la correcta y confirma.', 'sub sug'));
    else if (sug.length) label.append(node('span', 'Las más parecidas están al inicio de la lista.', 'sub'));
    line.append(label, select, button); list.append(line);
  }
  if (!unique.size) list.append(node('div', 'Todas las direcciones del reporte tienen una ubicación del plan.', 'msg ok'));
  drawFilters(); drawSites(); drawEditor(); drawDelivery();
  $('export').disabled = !c.linked || !!result.conflicts.length;
  $('export-ppt').disabled = !result.sites.length;
  if (!$('ppt-title').value) $('ppt-title').value = defaultTitle();
}

// ---------------------------------------------------------------- paso 3: filtros y lista
const FILTERS = [
  ['todas', 'Todas', () => true],
  ['con', 'Con fotos', s => s.photos.length > 0],
  ['sin', 'Pendientes (sin fotos)', s => !s.photos.length],
  ['elegir', 'Con fotos sin elegir', s => s.photos.length > 0 && !(state.selected.get(s.title) || []).length],
  ['coment', 'Con comentarios del reporte', s => ['Con observaciones', 'En revisión'].includes(siteStatus(s)?.estatus)],
  ['parcial', 'Incompletas en PPT', s => pptStatus(s, pptSlide(s)) === 'parcial'],
  ['ppt', 'Por agregar o completar en PPT', s => ['falta', 'completar', 'parcial'].includes(pptStatus(s, pptSlide(s)))],
];
const activeFilters = () => FILTERS.filter(([id]) => !['ppt', 'parcial'].includes(id) || state.ppt);
function visibleSites() {
  const test = FILTERS.find(f => f[0] === state.filter)?.[2] || (() => true);
  const q = $('site-filter').value.trim().toLowerCase();
  return state.result.sites.map((site, index) => ({ site, index }))
    .filter(({ site }) => test(site) && (!q || (site.location + ' ' + site.title).toLowerCase().includes(q)));
}
function drawFilters() {
  const seg = $('filters'); seg.replaceChildren();
  for (const [id, label, test] of activeFilters()) {
    const b = node('button'); b.type = 'button';
    b.append(label, node('b', state.result.sites.filter(test).length));
    b.setAttribute('aria-pressed', String(state.filter === id));
    b.onclick = () => { state.filter = id; drawFilters(); drawSites(true); };
    seg.append(b);
  }
}
const PPT_PILL = { ok: ['En PPT', 'p-ok'], falta: ['Falta en PPT', 'p-new'], completar: ['Sin fotos en PPT · elige fotos', 'p-warn'], pendiente: ['Pendiente en PPT', 'p-idle'], parcial: ['Incompleta en PPT', 'p-warn'] };
const pptPill = site => {
  const st = pptStatus(site, pptSlide(site));
  const sl = pptSlide(site), d = sl.length > 1 ? ` (${sl.length} diap.)` : '';
  if (st === 'ok') return [`En PPT · ${plural(totalFotos(sl), 'foto', 'fotos')}${d}`, 'p-ok'];
  if (st !== 'parcial') return PPT_PILL[st];
  return [`En PPT · ${plural(totalFotos(sl), 'foto', 'fotos')}${d} · caben ${faltantes(sl, perSlide())} más`, 'p-warn'];
};
function drawSites(jump = false) {
  const target = $('sites'); target.replaceChildren();
  const list = visibleSites();
  if (jump && list.length && !list.some(x => x.index === state.current)) { state.current = list[0].index; drawEditor(); }
  for (const { site, index } of list) {
    const button = node('button'); button.type = 'button';
    button.append(node('span', site.location || site.title, 't'));
    const tags = node('span', undefined, 'tags');
    const picked = (state.selected.get(site.title) || []).length;
    tags.append(site.photos.length ? node('span', plural(site.photos.length, 'foto', 'fotos'), 'pill p-ok') : node('span', 'Sin fotos', 'pill p-idle'));
    if (picked) tags.append(node('span', plural(picked, 'elegida', 'elegidas'), 'pill p-new'));
    const stt = siteStatus(site); if (stt && stt.estatus !== 'Pendiente') { const pl = node('span', stt.estatus, 'pill ' + STATUS_PILL[stt.estatus]); pl.title = stt.comentario; tags.append(pl); }
    if (state.ppt) { const [t, cls] = pptPill(site); tags.append(node('span', t, 'pill ' + cls)); }
    button.append(tags);
    button.className = index === state.current ? 'active' : '';
    button.onclick = () => { state.current = index; state.page = 0; drawSites(); drawEditor(); };
    target.append(button);
  }
  if (!list.length) target.append(node('div', 'Ninguna ubicación con este filtro.', 'empty'));
}


function drawSlide() {
  const site = state.result.sites[state.current]; if (!site) return;
  const t = slideTexts(site), tpl = previewTemplate();
  $('slide').classList.toggle('zb', tpl === 'zetabe');
  $('slide-zbar-text').textContent = zetabeTitle(site);
  $('slide-campaign').textContent = $('ppt-title').value.trim() || defaultTitle();
  $('slide-location').textContent = t.location; $('slide-format').textContent = t.format; $('slide-city').textContent = t.city;
  const grid = $('slide-grid'); grid.replaceChildren();
  const n = Math.min(6, perSlide());
  // En una PPT ya hecha con espacio en su última diapositiva, esas fotos van primero.
  const parcial = isParcial(site), lleno = state.ppt && ['ok'].includes(pptStatus(site, pptSlide(site)));
  const prev = parcial ? pptSlide(site)[pptSlide(site).length - 1].photos : 0;
  const photos = slideContent(site, state.selected.get(site.title)).photos;
  const items = [...Array(prev).fill(null), ...photos];
  const pages = chunks(items.length, n);
  state.page = Math.min(state.page || 0, pages.length - 1);
  const [a, b] = pages[state.page];
  const part = items.slice(a, b);
  const status = siteStatus(site);
  const place = (slot, bx) => Object.assign(slot.style, { left: bx.x / 10 * 100 + '%', top: bx.y / 5.625 * 100 + '%', width: bx.w / 10 * 100 + '%', height: bx.h / 5.625 * 100 + '%' });
  // Acomodo de "Fotos por diapositiva"; los espacios sin foto quedan vacíos (en PowerPoint se llenan con un clic).
  const boxes = photoLayout(n, tpl);
  part.forEach((photo, i) => {
    const slot = node('div', photo ? undefined : 'Foto que ya está en tu PPT', 'slot'); place(slot, boxes[i]);
    if (photo) slot.append(picture(photo)); grid.append(slot);
  });
  for (let i = part.length; i < n; i++) { const slot = node('div', `Foto ${a + i + 1} · espacio vacío`, 'slot empty'); place(slot, boxes[i]); grid.append(slot); }
  if (status && state.page === 0 && !lleno && !(parcial && pptSlide(site).length > 1)) {
    const card = node('div', undefined, 'slot card'); place(card, statusBox(tpl));
    card.style.borderColor = '#' + STATUS_COLORS[status.estatus];
    const h = node('b', status.estatus.toUpperCase()); h.style.color = '#' + STATUS_COLORS[status.estatus];
    card.append(h, node('span', status.comentario)); grid.append(card);
  }
  // Páginas: la ubicación ocupa varias diapositivas si lleva más fotos que "Fotos por diapositiva".
  const pager = $('slide-pager'); pager.replaceChildren();
  pager.hidden = pages.length < 2;
  if (pages.length > 1) {
    const prevB = node('button', '‹', 'btn small'), nextB = node('button', '›', 'btn small');
    prevB.type = nextB.type = 'button'; prevB.disabled = state.page === 0; nextB.disabled = state.page === pages.length - 1;
    prevB.onclick = () => { state.page--; drawSlide(); }; nextB.onclick = () => { state.page++; drawSlide(); };
    pager.append(prevB, node('span', `Diapositiva ${state.page + 1} de ${pages.length} de esta ubicación` + (lleno ? ' nueva' : ''), 'note'), nextB);
  }
}

const STATUS_PILL = { 'Con observaciones': 'p-bad', 'En revisión': 'p-warn', 'Pendiente': 'p-idle' };
const isParcial = site => state.ppt && pptStatus(site, pptSlide(site)) === 'parcial';
const maxPhotos = () => MAX_FOTOS;

function drawEditor() {
  const site = state.result.sites[state.current];
  const grid = $('photos-grid'); grid.replaceChildren();
  if (!site) return;
  $('site-name').textContent = site.title;
  const st = state.ppt ? ' · ' + pptPill(site)[0] : '';
  $('site-sub').textContent = [site.location, site.provider, site.city].filter(Boolean).join(' · ') + st;
  const stt = siteStatus(site);
  $('site-status').hidden = !stt || stt.estatus === 'Pendiente';
  if (stt) $('site-status').textContent = `Reporte: ${stt.estatus} — ${stt.comentario}. Va en un recuadro en el panel coral de la diapositiva y la app de Comprobación lo registra como estatus y comentario.`;
  const pst = state.ppt ? pptStatus(site, pptSlide(site)) : '';
  if (pst === 'parcial' || pst === 'ok') {
    const sl = pptSlide(site), n = totalFotos(sl), f = faltantes(sl, perSlide());
    $('site-status').hidden = false;
    $('site-status').textContent = `Tu PPT ya tiene ${plural(n, 'foto', 'fotos')} de esta ubicación${sl.length > 1 ? ` en ${sl.length} diapositivas` : ''}. ` +
      (pst === 'parcial' ? `Las que elijas (por ejemplo, otra versión) se agregan primero en ${f === 1 ? 'el espacio libre' : `los ${f} espacios libres`} de su última diapositiva y, si no caben, en diapositivas nuevas justo después.` : 'Sus diapositivas están llenas: las que elijas (por ejemplo, otra versión) van en diapositivas nuevas justo después.') +
      ' Si no eliges, se queda igual. Si aparecen marcadas fotos que ya están en tu PPT, desmárcalas para no repetirlas.' + (stt && stt.estatus !== 'Pendiente' ? ` Reporte: ${stt.estatus} — ${stt.comentario}.` : '');
  }
  const codes = state.selected.get(site.title) || [];
  for (const photo of site.photos) {
    const card = node('div', undefined, 'photo' + (codes.includes(photo.code) ? ' on' : ''));
    card.append(picture(photo));
    const label = node('label');
    const checkbox = node('input'); checkbox.type = 'checkbox'; checkbox.checked = codes.includes(photo.code);
    checkbox.onchange = () => {
      let picked = state.selected.get(site.title) || [];
      if (checkbox.checked) {
        if (picked.length >= maxPhotos(site)) { checkbox.checked = false; message(`Elige como máximo ${maxPhotos(site)} fotos por ubicación.`, 'warn'); return; }
        picked = [...picked, photo.code];
      } else picked = picked.filter(c => c !== photo.code);
      state.selected.set(site.title, picked);
      card.classList.toggle('on', checkbox.checked);
      const pages = chunks(picked.length, perSlide()).length; state.page = Math.max(0, pages - 1);
      drawSlide(); drawSites(); if (state.ppt) drawDelivery();
    };
    card.onclick = e => { if (e.target !== checkbox && e.target.tagName !== 'LABEL') { checkbox.checked = !checkbox.checked; checkbox.onchange(); } };
    label.append(checkbox, node('span', photo.code));
    card.append(label, node('code', photo.filename));
    grid.append(card);
  }
  if (!site.photos.length) grid.append(node('div', 'Pendiente: no hay fotos vinculadas para esta ubicación en este lote.', 'nofotos'));
  drawSlide();
}

async function saveSelection() {
  const button = $('save'); button.disabled = true;
  try {
    const site = state.result.sites[state.current];
    const codes = state.selected.get(site.title) || [];
    const group = state.groups.get(site.title) || '';
    const validCodes = new Set(site.photos.map(p => p.code));
    if (codes.length > 4 || new Set(codes).size !== codes.length) throw Error('Elige hasta cuatro fotos diferentes.');
    if (!codes.every(c => validCodes.has(c))) throw Error('Foto no válida para la ubicación.');
    await backend.updateCampaign(cid(), data => {
      const seleccion = (data.seleccion || []).filter(s => s.title !== site.title);
      if (codes.length || group) seleccion.push({ title: site.title, codes, group });
      return { next: { ...data, seleccion }, value: null };
    });
    drawFilters(); drawSites(); drawDelivery();
    message('Selección guardada para ' + (site.location || site.title) + '.', 'ok');
  } catch (e) { message(explain(e), 'err'); }
  finally { button.disabled = false; }
}

// ---------------------------------------------------------------- paso 4
function drawDelivery() {
  const box = $('ppt-plan');
  $('update-ppt').hidden = !state.ppt;
  $('export-ppt').textContent = state.ppt ? 'Descargar PPT completa nueva' : 'Descargar PPT';
  if (!state.ppt) { box.hidden = true; return; }
  const { actions, incompletas } = planUpdate(state.ppt, state.result.sites, { perSlide: perSlide(), selected: state.selected });
  const add = actions.filter(a => a.type === 'add').length, rep = actions.filter(a => a.type === 'replace').length, fill = actions.filter(a => a.type === 'fill').length, app = actions.filter(a => a.type === 'append').length;
  const pend = state.result.sites.filter(s => pptStatus(s, state.pptMatch.get(s.title)) === 'pendiente').length;
  setMsg(box, `PPT cargada: ${state.ppt.name} (${plural(state.ppt.slides.length, 'diapositiva', 'diapositivas')}).\n` +
    (actions.length ? 'Al actualizar: ' + [add && `se agregarán ${plural(add, 'ubicación que falta', 'ubicaciones que faltan')}`, rep && `${rep === 1 ? 'se completará 1 pendiente' : `se completarán ${rep} pendientes`} con fotos nuevas`, fill && `se agregarán las fotos elegidas a ${plural(fill, 'ubicación incompleta', 'ubicaciones incompletas')} (en su última diapositiva y, si no caben, en otra a continuación)`, app && `${plural(app, 'ubicación ya llena tendrá', 'ubicaciones ya llenas tendrán')} diapositivas nuevas con las fotos elegidas, justo después de las suyas`].filter(Boolean).join(', ') + '. Lo demás queda igual.' : 'La PPT ya tiene todas las ubicaciones; no hay nada por agregar ni completar.') +
    (pend ? ` ${plural(pend, 'ubicación sigue', 'ubicaciones siguen')} como Pendiente porque no tienen fotos en este lote.` : '') +
    (incompletas.length ? `\n${plural(incompletas.length, 'diapositiva incompleta o sin fotos', 'diapositivas incompletas o sin fotos')} de tu PPT sin fotos elegidas: ${incompletas.length === 1 ? 'se queda' : 'se quedan'} igual. Para completarlas, usa el filtro "Por agregar o completar en PPT" del paso 3 y elige las fotos.` : ''),
  actions.length ? 'warn' : 'ok');
  $('update-ppt').disabled = !actions.length;
  $('update-ppt').textContent = actions.length ? `Actualizar PPT cargada (${plural(actions.length, 'cambio', 'cambios')})` : 'Actualizar PPT cargada';
}

async function exportZip() {
  const button = $('export'); button.disabled = true;
  try {
    message('Armando ZIP…');
    const items = exportList(state.result).map(p => ({ name: p.filename, zip: state.zip, entry: state.entryByName.get(p.member) }));
    const blob = await buildZip(items);
    const a = node('a'); a.href = URL.createObjectURL(blob); a.download = 'fotos-renombradas-' + cid() + '.zip';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    message(`ZIP listo: ${plural(items.length, 'foto renombrada', 'fotos renombradas')}.`, 'ok');
  } catch (e) { message(readError(e), 'err'); }
  finally { button.disabled = false; }
}

const titleKey = id => 'beeyond-ppt-title:' + id;
// Plantilla de la PPT (Beeyond o Zetabé): se recuerda por campaña en este navegador.
const templateKey = id => 'beeyond-ppt-plantilla:' + id;
function savedTemplate() {
  let v = null;
  try { v = localStorage.getItem(templateKey(cid())); } catch { /* sin almacenamiento o sin campaña */ }
  return PLANTILLAS[v] ? v : 'beeyond';
}
function setTemplate(v, remember = true) {
  v = PLANTILLAS[v] ? v : 'beeyond';
  $('ppt-template').value = v; $('blank-template').value = v;
  if (remember) { try { localStorage.setItem(templateKey(cid()), v); } catch { /* sin almacenamiento o sin campaña */ } }
  if (state.result) drawSlide();
}
const pptTemplate = () => $('ppt-template').value;
// Vista previa: con PPT cargada se ve como quedarán las diapositivas que se agreguen (plantilla de esa PPT).
const previewTemplate = () => pptTemplate();
function defaultTitle() {
  let saved = null;
  try { saved = localStorage.getItem(titleKey(cid())); } catch { /* sin almacenamiento */ }
  return saved || $('campaign').value.replaceAll('-', ' ').toUpperCase();
}
function pptTitle() {
  const title = $('ppt-title').value.trim() || defaultTitle();
  try { localStorage.setItem(titleKey(cid()), title); } catch { /* sin almacenamiento */ }
  return title;
}
const safeFile = s => s.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-');
const pptOpts = title => ({
  title, sites: state.result.sites, selected: state.selected,
  perSlide: Number($('layout').value), zip: state.zip, entryByName: state.entryByName, quality: $('ppt-quality').value, template: pptTemplate(),
  onProgress: (n, total) => message(typeof n === 'string' ? n : `Armando diapositivas… ${n} de ${total}`),
});

async function exportPpt() {
  const button = $('export-ppt'); button.disabled = true;
  try {
    const title = pptTitle();
    message('Armando PPT…');
    const out = await buildPpt({ ...pptOpts(title), fileName: safeFile(title) + '.pptx' });
    message(`PPT ${PLANTILLAS[pptTemplate()]} lista: ${plural(out.slides, 'diapositiva', 'diapositivas')} de ${plural(state.result.sites.length, 'ubicación', 'ubicaciones')} (${out.withPhotos} con fotos, ${out.pending} sin fotos elegidas).`, 'ok');
  } catch (e) { console.error(e); message(readError(e), 'err'); }
  finally { button.disabled = false; }
}

// PPT en blanco: solo con el plan, sin reporte ni fotos.
async function exportBlank() {
  const button = $('blank-ppt'); button.disabled = true;
  try {
    if (!state.files.plan) throw Error('Elige primero el plan de campaña (XLSX).');
    const plan = await parse('plan', state.files.plan);
    const { sites, skipped } = reconcile([], plan, new Map());
    if (!sites.length) throw Error('El plan no tiene ubicaciones con Nombre Crudos.');
    const title = $('blank-title').value.trim() || defaultTitle();
    $('blank-title').value = title;
    try { localStorage.setItem(titleKey(cid()), title); } catch { /* sin almacenamiento */ }
    const slots = Number($('blank-slots').value);
    message('Armando PPT en blanco…');
    const template = $('blank-template').value; setTemplate(template);
    await buildBlankPpt({ title, sites, slots, template, fileName: safeFile(title) + ' (en blanco).pptx', onProgress: (n, t) => message(`Armando diapositivas… ${n} de ${t}`) });
    message(`PPT en blanco lista: ${plural(sites.length, 'diapositiva', 'diapositivas')} con ${plural(slots, 'espacio', 'espacios')} para fotos (plan: hoja ${state.sheets.plan})${skipped.length ? `; se omitieron ${plural(skipped.length, 'renglón', 'renglones')} sin Nombre Crudos propio (${[...new Set(skipped)].join(', ')})` : ''}. En PowerPoint, haz clic en el ícono de imagen de cada espacio para insertar la foto.`, 'ok');
  } catch (e) { console.error(e); message(explain(e), 'err'); }
  finally { button.disabled = false; }
}

async function exportUpdate() {
  const button = $('update-ppt'); button.disabled = true;
  try {
    const title = pptTitle();
    message('Actualizando PPT…');
    const base = state.ppt.name.replace(/\.pptx$/i, '');
    const out = await updatePpt({ ...pptOpts(title), analysis: state.ppt, fileName: safeFile(base) + ' (actualizada).pptx' });
    message('PPT actualizada: ' + [out.added && plural(out.added, 'ubicación agregada', 'ubicaciones agregadas'), out.replaced && plural(out.replaced, 'pendiente completada', 'pendientes completadas'), out.filled && plural(out.filled, 'incompleta completada', 'incompletas completadas'), out.appended && plural(out.appended, 'ubicación con fotos extra', 'ubicaciones con fotos extra')].filter(Boolean).join(', ') + `. Ahora tiene ${plural(out.total, 'diapositiva', 'diapositivas')}; el resto quedó igual.`, 'ok');
  } catch (e) { console.error(e); message(explain(e), 'err'); }
  finally { button.disabled = false; }
}

// Cuando cambias el año en la barra de la izquierda, la lista se actualiza sola
window.addEventListener('storage', e => { if (e.key === 'bym-anio') refreshCampaigns(); });
async function refreshCampaigns() {
  try {
    // Solo las campañas del año de trabajo elegido en la barra de la izquierda (las que no tienen año salen siempre)
    let anio = ''; try { anio = localStorage.getItem('bym-anio') || ''; } catch { /* sin almacenamiento */ }
    const list = (await backend.listCampaigns()).filter(c => !anio || anio === 'todos' || !c.anio || c.anio === anio);
    $('campaign-list').replaceChildren(...list.map(c => { const o = node('option'); o.value = c.id; return o; }));
    const n = $('campaign-anio');
    if (n) {
      n.replaceChildren(document.createTextNode(anio && anio !== 'todos' ? `Campañas de ${anio}: ` : 'Todas las campañas: '));
      if (!list.length) n.append('ninguna todavía');
      for (const c of list) { const b = node('button'); b.type = 'button'; b.className = 'chipbtn'; b.textContent = c.id; b.onclick = () => { $('campaign').value = c.id; $('campaign').dispatchEvent(new Event('change', { bubbles: true })); }; n.append(b); }
    }
  } catch (e) { console.warn(e); }
}

// ---------------------------------------------------------------- arranque
function denied(text) { $('denied-msg').textContent = text; show('screen-denied'); }
async function onUser(user) {
  state.user = user;
  // El inicio de sesión se hace en la página principal (Control · Comprobación · Validador de artes).
  if (!user) return denied('Tu sesión se cerró. Vuelve a entrar desde la página principal.');
  try { state.access = await backend.getAccess(); }
  catch (e) { return denied(explain(e)); }
  if (!state.access?.activo) return denied(`Tu cuenta ${user.email} no tiene alta activa. Pide a un administrador que te dé de alta en Control › Usuarios.`);
  show('shell'); view('app');
  refreshCampaigns();
}

function themeLabel() { $('btn-theme').textContent = document.documentElement.dataset.theme === 'dark' ? 'Tema claro' : 'Tema oscuro'; }

async function start() {
  try { backend = await import(DEMO ? './backend-demo.js' : './backend-firebase.js'); }
  catch (e) {
    console.error(e);
    document.querySelector('#screen-loading .loading-msg').textContent = 'No se pudo cargar Firebase. Revisa tu conexión a internet o si la red de la oficina bloquea www.gstatic.com.';
    return;
  }
  $('demo-banner').hidden = !DEMO;
  $('btn-logout').onclick = () => backend.logOut();
  $('btn-logout-2').onclick = () => { (embebido ? window.top : window).location.href = new URL('../', location.href).href; };
  $('nav-app').onclick = e => { e.preventDefault(); view('app'); };
  themeLabel();
  $('btn-theme').onclick = () => {
    const dark = document.documentElement.dataset.theme !== 'dark';
    if (dark) document.documentElement.dataset.theme = 'dark'; else delete document.documentElement.dataset.theme;
    try { localStorage.setItem('bym-tema', dark ? 'dark' : 'light'); } catch { /* sin almacenamiento */ }
    themeLabel();
  };
  for (const kind of [...KINDS, 'ppt']) $(kind).onchange = () => { const f = $(kind).files[0]; if (f) { state.files[kind] = f; showFileName(kind); } };
  $('load').onclick = load;
  $('save').onclick = saveSelection;
  const pickAll = all => {
    if (!state.result) return;
    const site = state.result.sites[state.current];
    state.selected.set(site.title, all ? site.photos.map(p => p.code).slice(0, MAX_FOTOS) : []);
    state.page = 0; drawEditor(); drawSites(); if (state.ppt) drawDelivery();
    const k = (state.selected.get(site.title) || []).length, d = chunks(k, perSlide()).length;
    message(all ? `${plural(k, 'foto elegida', 'fotos elegidas')}: ${plural(d, 'diapositiva', 'diapositivas')} de ${perSlide()} fotos. Presiona Guardar selección.` : 'Sin fotos elegidas. Presiona Guardar selección.', 'ok');
  };
  $('pick-all').onclick = () => pickAll(true);
  $('pick-none').onclick = () => pickAll(false);
  $('export').onclick = exportZip;
  $('export-ppt').onclick = exportPpt;
  $('update-ppt').onclick = exportUpdate;
  $('blank-ppt').onclick = exportBlank;
  $('blank-box').ontoggle = () => { if ($('blank-box').open && !$('blank-title').value) { try { $('blank-title').value = defaultTitle(); } catch { /* sin campaña */ } } };
  $('site-filter').oninput = () => state.result && drawSites(true);
  $('ppt-title').oninput = () => state.result && drawSlide();
  $('ppt-template').onchange = () => setTemplate($('ppt-template').value);
  $('blank-template').onchange = () => setTemplate($('blank-template').value);
  $('layout').onchange = () => {
    if (!state.result) return;
    const site = state.result.sites[state.current];
    state.selected.set(site.title, (state.selected.get(site.title) || []).slice(0, Number($('layout').value)));
    drawFilters(); drawSites(); drawEditor(); drawDelivery();
  };
  $('campaign').onchange = () => { const v = slug($('campaign').value); if (v) $('campaign').value = v; setTemplate(savedTemplate(), false); };
  $('campaign').oninput = () => {
    state.result = null; state.selected.clear(); $('ppt-title').value = '';
    for (const id of ['review', 'editor', 'delivery']) $(id).hidden = true;
    steps(1);
    message('Presiona Revisar para cargar esta campaña con los archivos elegidos.');
  };
  backend.init(onUser);
}

start();
