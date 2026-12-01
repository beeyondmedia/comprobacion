// Genera el PPT de testigos en el navegador con PptxGenJS (copia local en js/vendor).
// Dos plantillas (se elige en la app):
// - Beeyond (ej. "MP BUEN FIN PREVIA"): panel coral a la izquierda con título, ubicación, tipo de medio
//   y ciudad; fotos a la derecha.
// - Zetabé ("TEMPLATE TESTIGOS ZETABE - INTERNO"): portada, separador DOOH, una barra amarilla arriba con
//   "Nº. CIUDAD FORMATO - UBICACIÓN", fotos a todo lo ancho debajo y cierre TKS. Lleva su letra
//   (Sofia Sans Extra Condensed) incrustada en el archivo.
// Una diapositiva por ubicación del plan, en el orden del plan.
import { readEntry, openZip, buildZip, newEntry } from './zip.js';
import { siteStatus, safeName } from './core.js';

const E = v => v / 914400;          // EMU -> pulgadas (medidas tomadas de la plantilla)
const FONT = 'Rubik';
const PHOTO_W = E(2715814), PHOTO_H = E(2036860);
const GRID = [   // 4 fotos: cuadrícula 2 × 2 de la plantilla
  { x: E(3492917), y: E(320937) }, { x: E(6281882), y: E(320937) },
  { x: E(3492917), y: E(2783874) }, { x: E(6281882), y: E(2783874) },
];
const CENTER_X = (GRID[0].x + GRID[1].x + PHOTO_W) / 2;   // centro horizontal del área de fotos

// Acomodo de fotos según cuántas lleva la diapositiva (pulgadas; todas 4:3 y centradas):
// 1 = una grande · 2 = una arriba de otra · 3 = dos arriba y una centrada abajo · 4 = cuadrícula.
export const MAX_POR_DIAP = 6;
export const PLANTILLAS = { beeyond: 'Beeyond', zetabe: 'Zetabé' };
const plantilla = t => (t === 'zetabe' ? 'zetabe' : 'beeyond');

// Zetabé: fotos debajo de la barra amarilla, a todo lo ancho; abajo queda una franja para el estatus
// (a la derecha va el logo ZB).
const ZB = { top: 1.17, bottom: 4.8, left: 0.4, right: 9.6, gap: 0.12, gapX: 0.15 };
function photoLayoutZetabe(n) {
  const H = ZB.bottom - ZB.top, W = ZB.right - ZB.left, cx = (ZB.left + ZB.right) / 2;
  const row = (k, h, y) => { const w = h * 4 / 3, x0 = cx - (k * w + (k - 1) * ZB.gapX) / 2; return Array.from({ length: k }, (_, i) => ({ x: x0 + i * (w + ZB.gapX), y, w, h })); };
  const fit = k => Math.min(H, ((W - (k - 1) * ZB.gapX) / k) * 3 / 4);   // alto de k fotos en una fila
  if (n <= 3) { const h = fit(Math.max(1, n)); return row(Math.max(1, n), h, ZB.top + (H - h) / 2).slice(0, Math.max(n, 0)); }
  const h = (H - ZB.gap) / 2, y2 = ZB.top + h + ZB.gap;
  if (n === 4) return [...row(2, h, ZB.top), ...row(2, h, y2)];
  return [...row(3, h, ZB.top), ...row(n - 3, h, y2)];
}

export function photoLayout(n, tpl) {
  if (plantilla(tpl) === 'zetabe') return photoLayoutZetabe(Math.min(MAX_POR_DIAP, n));
  if (n >= 5) {
    // 5 o 6: tres filas de 2 del mismo tamaño (4:3), a todo el alto del área de fotos y centradas;
    // con 5, la última fila lleva 1 centrada.
    const top = GRID[0].y, height = GRID[2].y + PHOTO_H - top, gap = 0.13, gapX = 0.15;
    const h = (height - 2 * gap) / 3, w = h * 4 / 3, x0 = CENTER_X - (2 * w + gapX) / 2;
    const out = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) out.push({ x: x0 + c * (w + gapX), y: top + r * (h + gap), w, h });
    if (n === 5) out.splice(4, 2, { x: CENTER_X - w / 2, y: top + 2 * (h + gap), w, h });
    return out;
  }
  if (n === 4) return GRID.map(g => ({ ...g, w: PHOTO_W, h: PHOTO_H }));
  if (n === 3) return [...GRID.slice(0, 2), { x: CENTER_X - PHOTO_W / 2, y: GRID[2].y }].map(g => ({ ...g, w: PHOTO_W, h: PHOTO_H }));
  if (n === 2) {
    const h = 2.42, w = h * 4 / 3, gap = 0.13, y = (5.625 - (2 * h + gap)) / 2;
    return [{ x: CENTER_X - w / 2, y, w, h }, { x: CENTER_X - w / 2, y: y + h + gap, w, h }];
  }
  if (n === 1) { const w = 5.7, h = 4.275; return [{ x: CENTER_X - w / 2, y: (5.625 - h) / 2, w, h }]; }
  return [];
}


let loading;
function loadLib() {
  if (window.PptxGenJS) return Promise.resolve();
  return loading ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL('./vendor/pptxgen.bundle.js', import.meta.url).href;
    s.onload = resolve;
    s.onerror = () => { loading = null; reject(new Error('No se pudo cargar el generador de PPT. Recarga la página e inténtalo de nuevo.')); };
    document.head.append(s);
  });
}

async function asset(name) {
  const blob = await (await fetch(new URL('../assets/ppt/' + name, import.meta.url))).blob();
  return new Promise(resolve => { const r = new FileReader(); r.onload = () => resolve(r.result); r.readAsDataURL(blob); });
}

// ---------------------------------------------------------------- fotos
// "original": la foto va tal cual (mismos bytes, sin reducir ni recomprimir) si ya es 4:3 y no viene girada;
// si no, se recorta al centro a 4:3 conservando su resolución (JPEG calidad 92).
// "ligera": se recorta a 4:3 y se reduce a 1400 px de ancho (archivo mucho más pequeño).
const MIME_EXT = { 'image/jpeg': 'jpeg', 'image/png': 'png' };
function sniff(h) {
  if (h[0] === 0xff && h[1] === 0xd8) return 'image/jpeg';
  if (h[0] === 0x89 && h[1] === 0x50 && h[2] === 0x4e && h[3] === 0x47) return 'image/png';
  return '';
}
// Orientación EXIF de un JPEG (1 = normal).
function jpegOrientation(b) {
  let p = 2;
  while (p + 4 < b.length && b[p] === 0xff) {
    const marker = b[p + 1], len = (b[p + 2] << 8) | b[p + 3];
    if (marker === 0xe1 && b[p + 4] === 0x45 && b[p + 5] === 0x78 && b[p + 6] === 0x69 && b[p + 7] === 0x66) {
      const t = p + 10, le = b[t] === 0x49;
      const u16 = o => le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1];
      const u32 = o => le ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0 : ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
      const ifd = t + u32(t + 4), n = u16(ifd);
      for (let k = 0; k < n; k++) { const e = ifd + 2 + k * 12; if (e + 10 > b.length) break; if (u16(e) === 0x0112) return u16(e + 8); }
      return 1;
    }
    if (marker === 0xda) break;
    p += 2 + len;
  }
  return 1;
}

// src: { zip, entry } (foto del ZIP o de una PPT ya hecha). Devuelve { mime, raw: {zip, entry} } o { mime, blob }.
async function preparePhoto(src, quality = 'original') {
  const blob = await readEntry(src.zip, src.entry);
  const head = new Uint8Array(await blob.slice(0, 131072).arrayBuffer());
  const mime = sniff(head);
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  try {
    const orient = mime === 'image/jpeg' ? jpegOrientation(head) : 1;
    const is43 = Math.abs(bmp.width / bmp.height - 4 / 3) < 0.01;
    if (quality === 'original' && mime && orient === 1 && is43) return { mime, raw: src };
    const target = 4 / 3;
    let sw = bmp.width, sh = bmp.height;
    if (sw / sh > target) sw = Math.round(sh * target); else sh = Math.round(sw / target);
    const sx = Math.round((bmp.width - sw) / 2), sy = Math.round((bmp.height - sh) / 2);
    const w = quality === 'original' ? sw : Math.min(1400, sw), h = Math.round(w * 3 / 4);
    const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
    canvas.getContext('2d').drawImage(bmp, sx, sy, sw, sh, 0, 0, w, h);
    const out = await new Promise(res => canvas.toBlob(res, 'image/jpeg', quality === 'original' ? 0.92 : 0.82));
    return { mime: 'image/jpeg', blob: out };
  } finally { bmp.close?.(); }
}

// Imagen mínima (1×1) que ocupa el lugar de cada foto mientras PptxGenJS arma el archivo;
// al empaquetar se cambia por la foto real (así no se cargan todas las fotos en memoria).
const tinyCache = {};
function tiny(mime) {
  if (!tinyCache[mime]) { const c = document.createElement('canvas'); c.width = c.height = 1; tinyCache[mime] = c.toDataURL(mime); }
  return tinyCache[mime];
}

// "29. CDMX_LANDMARK_Tamarindos" -> { number: '29', city: 'CDMX', format: 'LANDMARK' }
export function parseCrudos(title) {
  const m = String(title).match(/^\s*(\d+)\s*\.\s*(.*)$/);
  const rest = m ? m[2] : String(title);
  const parts = rest.split('_');
  return { number: m ? m[1] : '', city: parts.length > 1 ? parts[0].trim() : '', format: parts.length > 2 ? parts[1].trim() : '' };
}

export function slideTexts(site) {
  const p = parseCrudos(site.title);
  const place = String(site.location || site.title).trim().toUpperCase();
  return {
    location: (p.number ? p.number + '. ' : '') + place,
    format: String(site.format || p.format || '').trim().toUpperCase(),
    city: String(site.city || p.city || '').trim().toUpperCase(),
  };
}

// Texto de la barra amarilla de Zetabé: "29. CDMX CARTELERA DIGITAL - HAMBURGO 49".
export function zetabeTitle(site) {
  const p = parseCrudos(site.title), t = slideTexts(site);
  const place = String(site.location || site.title).trim().toUpperCase();
  const head = [t.city, t.format].filter(Boolean).join(' ');
  return (p.number ? p.number + '. ' : '') + (head ? head + ' - ' : '') + place;
}

// Fotos y recuadro de estatus de una diapositiva. Solo van las fotos que elegiste:
// sin selección, la diapositiva lleva espacios vacíos para insertarlas a mano.
// Si son más que "Fotos por diapositiva", la ubicación continúa en otra diapositiva igual.
export const MAX_FOTOS = 500;   // sin tope práctico: la ubicación sigue en las diapositivas que hagan falta
export function slideContent(site, selected) {
  const status = siteStatus(site);
  const chosen = (selected || []).filter(c => site.photos.some(p => p.code === c)).slice(0, MAX_FOTOS);
  return { photos: chosen.map(c => site.photos.find(p => p.code === c)), status };
}

// Reparte N fotos en diapositivas de "porDiapositiva" (mínimo una diapositiva).
export function chunks(total, perSlide) {
  const n = Math.min(MAX_POR_DIAP, Math.max(1, perSlide || 4)), out = [];
  for (let i = 0; i < Math.max(total, 1); i += n) out.push([i, Math.min(total, i + n)]);
  return out;
}

export const STATUS_COLORS = { 'Con observaciones': 'E63E5A', 'En revisión': 'B06D00', 'Pendiente': '7A7A7A' };

// Recuadro que lee la app de Comprobación: se llama "BT-ESTATUS"; 1er párrafo = estatus, 2º = comentario.
// Va en el panel coral, debajo de la ubicación, para no ocupar el lugar de una foto.
export const STATUS_BOX = { x: E(248351), y: 3.55, w: 2.92, h: 1.25 };
// En Zetabé va en la franja de abajo, debajo de las fotos.
const STATUS_BOX_ZB = { x: ZB.left, y: 4.9, w: 8.9, h: 0.55 };
export const statusBox = tpl => (plantilla(tpl) === 'zetabe' ? STATUS_BOX_ZB : STATUS_BOX);
function addStatusCard(slide, { estatus, comentario }, tpl) {
  const color = STATUS_COLORS[estatus] || '7A7A7A', b = statusBox(tpl), zb = plantilla(tpl) === 'zetabe';
  const small = zb ? (comentario.length > 200 ? 7 : 8) : (comentario.length > 140 ? 7 : comentario.length > 80 ? 8 : 9);
  slide.addText([
    { text: estatus.toUpperCase(), options: { bold: true, fontSize: zb ? 10 : 11, color, breakLine: true } },
    { text: comentario, options: { fontSize: small, color: '33414E' } },
  ], {
    shape: 'rect', x: b.x, y: b.y, w: b.w, h: b.h, objectName: 'BT-ESTATUS',
    fill: { color: 'FFFFFF' }, line: { color, width: 1.5 },
    align: 'left', valign: 'middle', fontFace: zb ? 'Arial' : FONT, margin: zb ? 4 : 6, paraSpaceAfter: zb ? 1 : 3, fit: 'shrink',
  });
}

/**
 * opts: { title, fileName, sites, selected: Map title->codes, perSlide, zip, entryByName, onProgress }
 */
const ASSETS = ['panel.png', 'header.png', 'header-icon.png', 'corner.png', 'pin.png', 'logo.png'];
const ASSETS_ZB = ['logo-portada.png', 'toro.png', 'zb.png', 'zb-negro.png', 'huella-1.png', 'huella-2.png', 'toro-blanco.png', 'logo-blanco.png'].map(n => 'zetabe/' + n);
const loadAssets = async tpl => {
  const list = plantilla(tpl) === 'zetabe' ? ASSETS_ZB : ASSETS;
  return Object.fromEntries((await Promise.all(list.map(asset))).map((d, i) => [list[i].replace(/^zetabe\//, ''), d]));
};
function newDeck(title) {
  const pptx = new window.PptxGenJS();
  pptx.layout = 'LAYOUT_16x9';      // 10 x 5.625 in, igual que la plantilla
  pptx.title = title;
  pptx.company = 'Beeyond Media';
  return pptx;
}

// Marco de la diapositiva: panel coral con título, ubicación, tipo de medio, ciudad y logo.
function drawFrame(slide, site, title, A, withMaps = false) {
  const white = { color: 'FFFFFF', fontFace: FONT, margin: 0, valign: 'top', align: 'left', isTextBox: true };
  const t = slideTexts(site);
  slide.background = { color: 'F6F6F6' };
  slide.addImage({ data: A['panel.png'], x: 0, y: E(7315), w: E(3334500), h: E(5151730) });
  slide.addImage({ data: A['header.png'], x: 0, y: E(300838), w: E(2999964), h: E(1176010) });
  slide.addImage({ data: A['header-icon.png'], x: E(310896), y: E(533644), w: E(246065), h: E(246065) });
  slide.addText(title, { ...white, x: E(433791), y: E(592440), w: E(2565989), h: E(677113), fontSize: 16 });
  slide.addImage({ data: A['corner.png'], x: E(2608143), y: E(1112002), w: E(441564), h: E(441564), rotate: 90 });
  // PptxGenJS escribe el link sin escapar en el XML: se escapa aquí (& < > ").
  const xmlUrl = u => String(u).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const link = withMaps && site.maps ? { url: xmlUrl(site.maps), tooltip: 'Abrir en Google Maps' } : null;
  slide.addImage({ data: A['pin.png'], x: E(248351), y: E(2212848), w: E(246065), h: E(246065), ...(link ? { hyperlink: link } : {}) });
  slide.addText([
    { text: t.location, options: { breakLine: true } },
    { text: '', options: { breakLine: true } },
    { text: ' ' + t.format + ' ' },
  ], { ...white, x: E(566928), y: E(2212848), w: E(2788920), h: E(992490), fontSize: 12 });
  slide.addText(t.city, { ...white, x: E(145390), y: E(4550969), w: link ? 1.6 : E(2854482), h: E(253746), fontSize: 12 });
  // Link a Google Maps (sale de las coordenadas del plan), abajo a la derecha del panel.
  if (link) slide.addText([{ text: 'Ver en Google Maps', options: { hyperlink: link, color: 'FFFFFF', underline: { style: 'sng', color: 'FFFFFF' } } }],
    { ...white, x: 1.78, y: E(4550969), w: 1.4, h: E(253746), fontSize: 10, align: 'right', objectName: 'BT-MAPS' });
  slide.addImage({ data: A['logo.png'], x: E(8712403), y: E(4673498), w: E(557601), h: E(124358), rotate: 270 });
}

// ---------------------------------------------------------------- Zetabé
const ZB_FONT = 'Sofia Sans Extra Condensed Black';
const ZB_YELLOW = 'F6BD29', ZB_INK = '231E1F';
// Tamaño de letra de la barra: 36 pt como la plantilla y más chico si el texto no cabe en 2 renglones.
export const zetabeFontSize = text => Math.max(16, Math.min(36, Math.floor(3000 / Math.max(1, String(text).length))));
function drawFrameZetabe(slide, site, A, withMaps = false) {
  const text = zetabeTitle(site);
  slide.background = { color: 'FFFFFF' };
  slide.addShape('rect', { x: 0, y: 0, w: 10, h: E(960600), fill: { color: ZB_YELLOW }, line: { type: 'none' }, objectName: 'ZB-BARRA' });
  slide.addText(text, {
    x: 0, y: 0, w: E(8286000), h: E(960600), objectName: 'ZB-UBICACION', isTextBox: true,
    fontFace: ZB_FONT, bold: true, fontSize: zetabeFontSize(text), color: ZB_INK, valign: 'middle', align: 'left',
    margin: [7, 7, 4, 4], lineSpacingMultiple: 0.8,
  });
  slide.addImage({ data: A['toro.png'], x: E(8286003), y: 0, w: E(804310), h: E(960601), objectName: 'ZB-TORO' });
  slide.addImage({ data: A['zb.png'], x: E(8659412), y: E(4590899), w: E(332188), h: E(400200), objectName: 'ZB-LOGO' });
  if (withMaps && site.maps) {
    const xmlUrl = u => String(u).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    slide.addText([{ text: 'Ver en Google Maps', options: { hyperlink: { url: xmlUrl(site.maps), tooltip: 'Abrir en Google Maps' }, color: '555555', underline: { style: 'sng', color: '555555' } } }],
      { x: ZB.left, y: 5.05, w: 2, h: 0.3, fontSize: 10, fontFace: 'Arial', margin: 0, objectName: 'BT-MAPS' });
  }
}
// Portada, separador y cierre (como la plantilla). Llevan nombre "ZB-…" para que Control las salte.
function zetabeCover(pptx, A) {
  const s = pptx.addSlide(); s.background = { color: 'FDC62B' };
  s.addImage({ data: A['logo-portada.png'], x: E(2816939), y: E(1199617), w: E(4070740), h: E(1821230), objectName: 'ZB-PORTADA' });
  s.addShape('line', { x: E(1399232), y: E(3449171), w: E(6025200), h: 0, line: { color: '000000', width: 0.75, transparency: 60 } });
}
function zetabeDivider(pptx, A, label = 'DOOH') {
  const s = pptx.addSlide(); s.background = { color: 'FDC62C' };
  s.addImage({ data: A['huella-1.png'], x: E(1255426), y: E(2434726), w: E(2351799), h: E(2223171), rotate: 5.65, objectName: 'ZB-SEPARADOR' });
  s.addImage({ data: A['huella-2.png'], x: E(5526292), y: E(-50475), w: E(2351800), h: E(2374873), objectName: 'ZB-HUELLA' });
  s.addText(label, { x: E(1663263), y: E(2285400), w: E(5812800), h: E(572700), fontFace: ZB_FONT, bold: true, fontSize: 36, color: ZB_INK, align: 'center', valign: 'middle', margin: 0 });
  s.addImage({ data: A['zb-negro.png'], x: E(8713475), y: E(4673201), w: E(269650), h: E(322949) });
}
function zetabeClosing(pptx, A) {
  const s = pptx.addSlide(); s.background = { color: '242021' };
  s.addText('TKS', { x: E(2983938), y: E(1632901), w: E(2176200), h: E(1877700), fontFace: ZB_FONT, bold: true, fontSize: 110, color: 'FFD200', align: 'center', valign: 'top', margin: 7, objectName: 'ZB-CIERRE' });
  s.addImage({ data: A['toro-blanco.png'], x: E(4885939), y: E(1781876), w: E(1274125), h: E(1323275) });
  s.addImage({ data: A['logo-blanco.png'], x: E(3983850), y: E(3785477), w: E(1176300), h: E(526697) });
}

// Diseños con N marcadores de imagen (1 a 6), acomodados como las fotos.
function defineFotoLayouts(pptx, tpl) {
  for (let n = 1; n <= MAX_POR_DIAP; n++) {
    pptx.defineSlideMaster({
      title: 'BT_FOTOS_' + n, background: { color: plantilla(tpl) === 'zetabe' ? 'FFFFFF' : 'F6F6F6' },
      objects: photoLayout(n, tpl).map((b, i) => ({ placeholder: { options: { name: `foto${n}_${i + 1}`, type: 'body', x: b.x, y: b.y, w: b.w, h: b.h }, text: 'Foto ' + (i + 1) } })),
    });
  }
}

/**
 * opts: { title, sites, selected: Map título -> códigos, perSlide, zip, entryByName, quality, onProgress, noStatus, maps (link a Google Maps; por ahora solo en la PPT en blanco) }
 * Cada sitio puede traer _existing (fotos {zip, entry} de una PPT ya hecha), _fillCodes (fotos a agregar)
 * y _noStatus (no repetir el recuadro de estatus en diapositivas de continuación).
 * Devuelve { blob, slides, withPhotos, pending, bySite: [[nº de diapositiva…] por sitio] }.
 */
export async function renderPpt(opts) {
  await loadLib();
  const tpl = plantilla(opts.template), zb = tpl === 'zetabe';
  const A = await loadAssets(tpl);
  const pptx = newDeck(opts.title);
  defineFotoLayouts(pptx, tpl);
  const n = Math.min(MAX_POR_DIAP, Math.max(1, opts.perSlide || 4));
  const slots = new Map();    // nº de diapositiva -> { n, from, base } para las que llevan espacios vacíos
  const photos = new Map();   // clave -> foto preparada (se cambia por la imagen mínima al empaquetar)
  const bySite = [];
  let slideNo = 0, done = 0, withPhotos = 0, key = 0;
  // Zetabé: portada y separador DOOH (no al actualizar una PPT ya hecha: ya los tiene).
  if (zb && !opts.noExtras) { zetabeCover(pptx, A); zetabeDivider(pptx, A); slideNo += 2; }
  for (const site of opts.sites) {
    // Fotos que ya tenía la diapositiva (PPT ya hecha) primero y luego las elegidas.
    const existing = (site._existing || []).map(src => ({ src }));
    const chosen = site._fillCodes
      ? site._fillCodes.map(c => site.photos.find(p => p.code === c)).filter(Boolean)
      : slideContent(site, opts.selected?.get(site.title)).photos;
    const items = [...existing, ...chosen.map(p => ({ src: { zip: opts.zip, entry: opts.entryByName.get(p.member) }, code: p.code }))];
    const status = siteStatus(site);
    if (items.length) withPhotos++;
    const nums = [];
    for (const [a, b] of chunks(items.length, n)) {
      const part = items.slice(a, b);
      const slide = part.length >= n ? pptx.addSlide() : pptx.addSlide({ masterName: 'BT_FOTOS_' + n });
      slideNo++; nums.push(slideNo);
      if (zb) drawFrameZetabe(slide, site, A, opts.maps); else drawFrame(slide, site, opts.title, A, opts.maps);
      // Los espacios sin foto quedan vacíos (marcadores de imagen) para insertarlas a mano.
      if (part.length < n) slots.set(slideNo, { n, from: part.length, base: safeName(site.title), offset: a + (site._offset || 0) });
      const boxes = photoLayout(n, tpl);
      for (let i = 0; i < part.length; i++) {
        const it = part[i];
        let prep;
        try { prep = await preparePhoto(it.src, opts.quality); }
        catch (e) { throw new Error(it.code ? `No pude leer la foto ${it.code} (${site.title}): ${e.message}` : `No pude leer una de las fotos que ya tiene tu PPT en la diapositiva de ${site.title}. Complétala a mano o quita esa selección.`); }
        const k = 'BT' + (++key);
        photos.set(k, { ...prep, code: it.code || '' });
        const bx = boxes[i];
        slide.addImage({ data: tiny(prep.mime), x: bx.x, y: bx.y, w: bx.w, h: bx.h, altText: k });
      }
      if (status && !opts.noStatus && !site._noStatus && nums.length === 1) addStatusCard(slide, status, tpl);
    }
    bySite.push(nums);
    opts.onProgress?.(++done, opts.sites.length);
  }
  if (zb && !opts.noExtras) { zetabeClosing(pptx, A); slideNo++; }
  const blob = await finishDeck(await pptx.write({ outputType: 'arraybuffer' }), slots, photos, tpl);
  return { blob, slides: slideNo, withPhotos, pending: opts.sites.length - withPhotos, bySite };
}

// Termina el paquete: fotos reales en lugar de las imágenes mínimas, marcadores de imagen (tipo "pic")
// en los diseños y en los espacios sin foto, y sin entradas de carpeta (algunas nubes fallan al abrirlas).
async function finishDeck(buffer, slots, photos = new Map(), tpl = 'beeyond') {
  const g = await openZip(new Blob([buffer]));
  const byName = new Map(g.entries.map(e => [e.name, e]));
  const text = async e => (await readEntry(g, e)).text();
  const layouts = new Map();   // archivo del diseño -> { n, idxs }
  for (const e of g.entries) {
    if (!/^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(e.name)) continue;
    const xml = await text(e), m = xml.match(/<p:cSld name="BT_FOTOS_(\d)">/);
    if (m) layouts.set(e.name, { n: +m[1], xml, idxs: [...xml.matchAll(/<p:ph\s+idx="(\d+)"/g)].map(x => x[1]) });
  }
  const byN = new Map([...layouts.entries()].map(([path, l]) => [l.n, { ...l, file: path.split('/').pop() }]));
  // Primera pasada: qué archivo de medios corresponde a cada foto.
  const media = new Map(), slideXml = new Map(), changed = new Set();
  for (const e of g.entries) {
    const m = e.name.match(/^ppt\/slides\/slide(\d+)\.xml$/);
    if (!m) continue;
    let xml = await text(e);
    if (!xml.includes('descr="BT')) { slideXml.set(e.name, xml); continue; }
    const relsXml = await text(byName.get(`ppt/slides/_rels/slide${m[1]}.xml.rels`));
    const relTarget = new Map([...relsXml.matchAll(/<Relationship\b[^>]*>/g)].map(r => [(r[0].match(/Id="([^"]+)"/) || [])[1], (r[0].match(/Target="([^"]+)"/) || [])[1]]));
    xml = xml.replace(/<p:pic>[\s\S]*?<\/p:pic>/g, pic => {
      const k = (pic.match(/descr="(BT\d+)"/) || [])[1];
      if (!k || !photos.has(k)) return pic;
      const rid = (pic.match(/r:embed="([^"]+)"/) || [])[1];
      const target = relTarget.get(rid);
      if (target) media.set('ppt/media/' + target.split('/').pop(), photos.get(k));
      return pic.replace(/descr="BT\d+"/, `descr="${xmlEsc(photos.get(k).code ? 'Foto ' + photos.get(k).code : 'Foto')}"`);
    });
    slideXml.set(e.name, xml); changed.add(e.name);
  }
  const items = [];
  for (const e of g.entries) {
    if (e.dir) continue;
    if (media.has(e.name)) {
      const ph = media.get(e.name);
      const name = e.name.replace(/\.[a-z]+$/, '.' + MIME_EXT[ph.mime]);
      if (name !== e.name) throw new Error('Tipo de imagen inesperado en ' + e.name);
      if (ph.raw) items.push({ name, zip: ph.raw.zip, entry: ph.raw.entry });                // mismos bytes, sin recomprimir
      else items.push(newEntry(name, new Uint8Array(await ph.blob.arrayBuffer())));
      continue;
    }
    if (layouts.has(e.name)) {
      // Tipo "pic", fondo gris claro y texto centrado.
      const xml = layouts.get(e.name).xml.replace(/<p:ph\s+idx="(\d+)"\s+hasCustomPrompt="1"\s*\/>/g, '<p:ph type="pic" idx="$1" hasCustomPrompt="1"/>')
        .replace(/<a:noFill\/><a:ln><\/a:ln><\/p:spPr><p:txBody><a:bodyPr wrap="square" rtlCol="0">/g,
          '<a:solidFill><a:srgbClr val="E6E6E6"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr wrap="square" rtlCol="0" anchor="ctr">')
        .replace(/<a:lvl1pPr indent="0" marL="0">/g, '<a:lvl1pPr indent="0" marL="0" algn="ctr">');
      items.push(newEntry(e.name, xml));
      continue;
    }
    const m = e.name.match(/^ppt\/slides\/slide(\d+)\.xml$/);
    if (m) {
      let xml = slideXml.get(e.name);
      const slot = slots.get(+m[1]);
      if (slot) {
        const l = byN.get(slot.n);
        // Cada marcador lleva su posición (así sirve aunque la diapositiva pase a otra presentación)
        // y se llama como el archivo esperado: Nombre Crudos_01, _02… (continúa en la siguiente diapositiva).
        const ph = photoLayout(slot.n, tpl).map((b, k) => k < slot.from ? '' : `<p:sp><p:nvSpPr><p:cNvPr id="${900 + k}" name="${xmlEsc(slot.base + '_' + String(slot.offset + k + 1).padStart(2, '0'))}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="pic" idx="${l.idxs[k]}"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="${Math.round(b.x * 914400)}" y="${Math.round(b.y * 914400)}"/><a:ext cx="${Math.round(b.w * 914400)}" cy="${Math.round(b.h * 914400)}"/></a:xfrm></p:spPr></p:sp>`).join('');
        // Quita los cuadros de texto que PptxGenJS copia del diseño y pone los marcadores de imagen.
        xml = xml.replace(/<p:sp>(?:(?!<\/p:sp>)[\s\S])*?<p:ph\b[\s\S]*?<\/p:sp>/g, '').replace('</p:spTree>', ph + '</p:spTree>');
      }
      if (slot || changed.has(e.name)) { items.push(newEntry(e.name, xml)); continue; }
    }
    items.push({ name: e.name, zip: g, entry: e });
  }
  if (plantilla(tpl) === 'zetabe') await embedZetabeFonts(items, byName, g);
  items.sort((x, y) => (y.name === '[Content_Types].xml') - (x.name === '[Content_Types].xml'));
  return buildZip(items);
}

// Incrusta la letra de Zetabé (Sofia Sans Extra Condensed, licencia OFL) como en la plantilla original,
// para que la PPT se vea igual en computadoras que no la tienen instalada.
const ZB_FONTS = [
  ['Sofia Sans Extra Condensed Black', [['bold', 'SofiaSansExtraCondensedBlack-bold'], ['boldItalic', 'SofiaSansExtraCondensedBlack-boldItalic']]],
  ['Sofia Sans Extra Condensed', [['regular', 'SofiaSansExtraCondensed-regular'], ['bold', 'SofiaSansExtraCondensed-bold'], ['italic', 'SofiaSansExtraCondensed-italic'], ['boldItalic', 'SofiaSansExtraCondensed-boldItalic']]],
];
async function embedZetabeFonts(items, byName, g) {
  const text = async n => (await readEntry(g, byName.get(n))).text();
  const swap = (name, xml) => { const i = items.findIndex(x => x.name === name); items.splice(i, 1, newEntry(name, xml)); };
  let pres = await text('ppt/presentation.xml');
  let rels = await text('ppt/_rels/presentation.xml.rels'), ct = await text('[Content_Types].xml');
  if (/<p:embeddedFontLst>/.test(pres)) return;
  let k = 0, list = '';
  for (const [face, variants] of ZB_FONTS) {
    list += `<p:embeddedFont><p:font typeface="${face}"/>`;
    for (const [style, file] of variants) {
      const id = 'rIdZbFont' + (++k);
      const bytes = new Uint8Array(await (await fetch(new URL('../assets/ppt/zetabe/fonts/' + file + '.fntdata', import.meta.url))).arrayBuffer());
      items.push(newEntry('ppt/fonts/' + file + '.fntdata', bytes));
      rels = rels.replace('</Relationships>', `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" Target="fonts/${file}.fntdata"/></Relationships>`);
      list += `<p:${style} r:id="${id}"/>`;
    }
    list += '</p:embeddedFont>';
  }
  // embeddedFontLst va después de notesSz (orden del esquema de PowerPoint).
  pres = pres.replace(/(<p:notesSz\b[^>]*\/>)/, `$1<p:embeddedFontLst>${list}</p:embeddedFontLst>`);
  if (!/<p:embeddedFontLst>/.test(pres)) return;
  pres = pres.replace(/<p:presentation\b([^>]*)>/, (m, a) => /embedTrueTypeFonts=/.test(a) ? m : `<p:presentation${a} embedTrueTypeFonts="1">`);
  if (!/Extension="fntdata"/.test(ct)) ct = ct.replace('</Types>', '<Default Extension="fntdata" ContentType="application/x-fontdata"/></Types>');
  swap('ppt/presentation.xml', pres); swap('ppt/_rels/presentation.xml.rels', rels); swap('[Content_Types].xml', ct);
}

export const PPTX_TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

export function download(blob, fileName) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = fileName;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

// PPT nuevo con todas las ubicaciones.
export async function buildPpt(opts) {
  const out = await renderPpt(opts);
  download(new Blob([out.blob], { type: PPTX_TYPE }), opts.fileName);
  return out;
}

// ---------------------------------------------------------------- PPT en blanco (solo con el plan)
// Una diapositiva por ubicación con el marco de Beeyond y N marcadores de imagen de PowerPoint
// (ícono para insertar la foto con un clic; se ajusta sola al espacio).
export async function buildBlankPpt({ title, sites, slots, fileName, onProgress, template }) {
  const out = await renderPpt({ title, sites, perSlide: slots, selected: new Map(), noStatus: true, maps: true, onProgress, template });
  download(new Blob([out.blob], { type: PPTX_TYPE }), fileName);
  return { slides: sites.length };
}
const xmlEsc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
