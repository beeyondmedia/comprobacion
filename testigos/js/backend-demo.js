// Modo demostración (?demo): mismo comportamiento sin Firebase, guardado solo en este navegador.
const KEY = 'beeyond-testigos-demo';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || { campanas: {} }; } catch { return { campanas: {} }; } };
const write = s => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* sin almacenamiento */ } };
let state = read();

export const name = 'demo';
export function init(onUser) { onUser({ uid: 'demo', email: 'demo@beeyondmedia.com', name: 'Demostración' }); }
export async function logOut() {}
export async function getAccess() { return { rol: 'admin', activo: true }; }
export async function listCampaigns() { return Object.keys(state.campanas).sort(); }
export async function loadCampaign(cid) { return structuredClone(state.campanas[cid] || {}); }
export async function updateCampaign(cid, fn) {
  const { next, value } = fn(structuredClone(state.campanas[cid] || {}));
  state.campanas[cid] = { equivalencias: next.equivalencias || [], numeracion: next.numeracion || [], seleccion: next.seleccion || [], loteFirma: next.loteFirma || '' };
  write(state);
  return value;
}
