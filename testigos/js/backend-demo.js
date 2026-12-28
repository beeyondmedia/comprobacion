// Modo demostración (?demo): mismo comportamiento sin Firebase, guardado solo en este navegador.
const KEY = 'beeyond-testigos-demo';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || { campanas: {} }; } catch { return { campanas: {} }; } };
const write = s => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* sin almacenamiento */ } };
let state = read();

export const name = 'demo';
export function init(onUser) { onUser({ uid: 'demo', email: 'demo@beeyondmedia.com', name: 'Demostración' }); }
export async function logOut() {}
// En la demostración no hay Drive: la app usa una carpeta de ejemplo hecha con el plan.
export const driveDemo = true;
export const tokenDrive = () => 'demo';
export async function conectarDrive() { return 'demo'; }
export async function getAccess() { return { rol: 'admin', activo: true }; }
// [{ id, anio }]: el año guardado, o el que trae el identificador (…-2026)
export async function listCampaigns() { return Object.keys(state.campanas).sort().map(id => ({ id, anio: String(state.campanas[id].anio || (id.match(/20\d\d/) || [''])[0]) })); }
export async function loadCampaign(cid) { return structuredClone(state.campanas[cid] || {}); }
export async function updateCampaign(cid, fn) {
  const { next, value } = fn(structuredClone(state.campanas[cid] || {}));
  state.campanas[cid] = { equivalencias: next.equivalencias || [], numeracion: next.numeracion || [], seleccion: next.seleccion || [], loteFirma: next.loteFirma || '' };
  write(state);
  return value;
}
