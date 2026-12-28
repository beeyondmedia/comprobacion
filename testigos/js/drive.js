// Google Drive (API v3): lee la carpeta de fotos de la campaña, a cualquier profundidad (Ciudad / Ubicación / fotos,
// o fotos sueltas con el nombre del sitio). Solo lee: nunca cambia ni borra nada en Drive.
// Basado en el lector de Drive de la app de comprobación de cuentas.
const API = 'https://www.googleapis.com/drive/v3/files', DIR = 'application/vnd.google-apps.folder', ATAJO = 'application/vnd.google-apps.shortcut';
export const SCOPES = ['https://www.googleapis.com/auth/drive.readonly'];

export class ErrorDrive extends Error { constructor(m, status) { super(m); this.status = status; } }
export function idCarpeta(txt) {
  const t = String(txt || '').trim(), m = t.match(/\/folders\/([\w-]{10,})/) || t.match(/[?&]id=([\w-]{10,})/) || t.match(/^([\w-]{15,})$/);
  return m ? m[1] : '';
}
const espera = n => new Promise(r => setTimeout(r, 400 * 2 ** n + Math.random() * 200));
async function pedir(url, token, intento = 0) {
  let r;
  try { r = await fetch(url, { headers: { Authorization: 'Bearer ' + token } }); }
  catch { if (intento < 3) { await espera(intento); return pedir(url, token, intento + 1); } throw new ErrorDrive('No hay conexión con Google Drive.', 0); }
  if (r.ok) return r;
  let msg = '', razon = ''; try { const j = await r.json(); msg = j.error?.message || ''; razon = j.error?.errors?.[0]?.reason || ''; } catch { /* sin detalle */ }
  if ((r.status === 429 || r.status >= 500 || /rateLimit/i.test(razon)) && intento < 4) { await espera(intento); return pedir(url, token, intento + 1); }
  throw new ErrorDrive(r.status === 401 ? 'La conexión con Drive caducó. Presiona Revisar otra vez para reconectar.'
    : r.status === 404 ? 'No encontré esa carpeta de Drive o tu cuenta no tiene acceso a ella.'
    : /has not been used|disabled|accessNotConfigured/i.test(msg + razon) ? 'Falta habilitar la API de Google Drive en el proyecto de Firebase (ver README, "Fotos desde Google Drive").'
    : `Drive respondió ${r.status}: ${msg}`, r.status);
}
const TODOS = 'supportsAllDrives=true';
async function hijos(id, token) {
  const out = []; let page = '';
  do {
    const p = new URLSearchParams({ q: `'${id}' in parents and trashed = false`, pageSize: '1000', orderBy: 'name_natural', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true',
      fields: 'nextPageToken,files(id,name,mimeType,size,thumbnailLink,shortcutDetails)', ...(page ? { pageToken: page } : {}) });
    const j = await (await pedir(API + '?' + p, token)).json();
    out.push(...(j.files || [])); page = j.nextPageToken || '';
  } while (page);
  return out;
}
// -> { nombre, grupos: [{ nombre, ruta: [carpetas desde la raíz], fotos: [{ id, nombre, size, thumb }] }], fotos, carpetas }
export async function leerCarpeta(id, token, onProgress) {
  const raiz = await (await pedir(`${API}/${id}?fields=id,name,mimeType&${TODOS}`, token)).json();
  if (raiz.mimeType !== DIR) throw new ErrorDrive('Ese link es de un archivo; necesito el link de la carpeta.', 400);
  const nodos = new Map([[id, { nombre: raiz.name, ruta: [] }]]), grupos = new Map();
  let nivel = [id], nFotos = 0;
  while (nivel.length) {
    const sig = [];
    for (let i = 0; i < nivel.length; i += 8) await Promise.all(nivel.slice(i, i + 8).map(async padre => {
      for (const f of await hijos(padre, token)) {
        const mime = f.mimeType === ATAJO ? f.shortcutDetails?.targetMimeType : f.mimeType, fid = f.mimeType === ATAJO ? f.shortcutDetails?.targetId : f.id;
        const p = nodos.get(padre);
        if (mime === DIR) { if (!nodos.has(fid)) { nodos.set(fid, { nombre: f.name, ruta: [...p.ruta, f.name] }); sig.push(fid); } continue; }
        if (!/^image\/(jpeg|png)$/.test(mime || '')) continue;
        if (!grupos.has(padre)) grupos.set(padre, { nombre: p.nombre, ruta: p.ruta, fotos: [] });
        grupos.get(padre).fotos.push({ id: fid, nombre: f.name, size: +f.size || 0, thumb: f.thumbnailLink || '', mime });
        nFotos++;
      }
      onProgress?.({ carpetas: nodos.size - 1, fotos: nFotos });
    }));
    nivel = sig;
  }
  return { nombre: raiz.name, grupos: [...grupos.values()], fotos: nFotos, carpetas: nodos.size - 1 };
}
export const bajar = async (fileId, token) => (await pedir(`${API}/${fileId}?alt=media&${TODOS}`, token)).blob();

// ---------- de carpetas a "renglones de reporte" (Dirección + FotoCódigos), para conciliar como siempre
// "Reforma 222_01.jpg", "Reforma 222 (2).jpg", "Reforma 222 - 3.jpg" -> "Reforma 222"
const COLA = [/\s*\(\d{1,3}\)$/, /\s*[-_–]+\s*\d{1,3}$/, /\s+\d{1,2}$/, /[\s_-]+(?:foto|photo|img|imagen|toma)[\s_.#-]*\d{0,5}$/i];
export function sitioDeArchivo(nombre) {
  let t = String(nombre).replace(/\.[a-z0-9]{2,5}$/i, '').replace(/^(?:copia de|copy of)\s+/i, '').trim();
  for (let i = 0; i < 3; i++) { const x = COLA.reduce((s, r) => s.replace(r, '').trim(), t); if (x === t || !x) break; t = x; }
  return t;
}
const CAMARA = /^(?:(?:IMG|DSCN?|DSCF|PXL|MVIMG|DJI|GOPR|PHOTO|IMAGE|WHATSAPP IMAGE|WHATSAPP|WA|VID|SCREENSHOT|CAPTURA DE PANTALLA)(?![A-Za-z])|[\W_\d]*$)/i;
// Una carpeta = una ubicación (su nombre). Si sus fotos traen el nombre del sitio ("Reforma 222_1.jpg") y no son
// todas del mismo, se separan por ese nombre. Las fotos con nombre de cámara ("IMG_2034") se quedan con la carpeta.
export function gruposAUbicaciones(grupos) {
  const out = [];
  for (const g of grupos) {
    const porSitio = new Map(), deCarpeta = [];
    for (const f of g.fotos) { const s = sitioDeArchivo(f.nombre); if (!s || CAMARA.test(s)) deCarpeta.push(f); else (porSitio.get(s) || porSitio.set(s, []).get(s)).push(f); }
    const ciudad = g.ruta.length >= 2 ? g.ruta[g.ruta.length - 2] : '';
    // Todas con el mismo nombre (o casi todas de cámara): es la carpeta de una ubicación.
    if (porSitio.size <= 1 && g.ruta.length) { out.push({ direccion: g.nombre, ciudad, fotos: g.fotos }); continue; }
    for (const [s, fs] of porSitio) out.push({ direccion: s, ciudad: g.ruta.length ? g.nombre : '', fotos: fs });
    if (deCarpeta.length) out.push({ direccion: g.nombre, ciudad, fotos: deCarpeta });
  }
  return out;
}
