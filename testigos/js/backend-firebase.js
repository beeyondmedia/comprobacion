// Backend real: el mismo Firebase de la app (correo y contraseña) + Cloud Firestore.
// El inicio de sesión lo hace la página principal; esta sección solo usa la sesión abierta.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth, signOut, onAuthStateChanged, initializeAuth, inMemoryPersistence, browserPopupRedirectResolver, GoogleAuthProvider, signInWithPopup } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import { getFirestore, doc, getDoc, getDocs, collection, runTransaction, serverTimestamp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { FIREBASE_CONFIG, COLECCION, DOMINIO } from './config.js';
import { SCOPES } from './drive.js';

const app = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db = getFirestore(app);
const email = () => (auth.currentUser?.email || '').toLowerCase();
const CAMPOS = ['equivalencias', 'numeracion', 'seleccion', 'loteFirma'];

export const name = 'firebase';

export function init(onUser) {
  onAuthStateChanged(auth, user => onUser(user ? { uid: user.uid, email: (user.email || '').toLowerCase(), name: user.email } : null));
}

export const logOut = () => { driveToken = null; return signOut(auth); };

// ---------- permiso para leer Google Drive (fotos de la campaña)
// La app se usa con correo y contraseña; el permiso de Drive se pide con Google en una sesión aparte, solo en memoria,
// que no cambia la sesión de la app. Google da el permiso por una hora.
let driveToken = null, driveAuth = null;
export const tokenDrive = () => driveToken && driveToken.exp > Date.now() ? driveToken.t : null;
export async function conectarDrive() {
  if (!driveAuth) driveAuth = initializeAuth(initializeApp(FIREBASE_CONFIG, 'drive'), { persistence: inMemoryPersistence, popupRedirectResolver: browserPopupRedirectResolver });
  const p = new GoogleAuthProvider();
  for (const sc of SCOPES) p.addScope(sc);
  p.setCustomParameters({ hd: DOMINIO, ...(email() ? { login_hint: email() } : { prompt: 'select_account' }) });
  let t = null;
  try { t = GoogleAuthProvider.credentialFromResult(await signInWithPopup(driveAuth, p))?.accessToken; }
  catch (e) {
    // Si ya existe una cuenta con ese correo (la de correo y contraseña), Google igual da el permiso de Drive.
    t = GoogleAuthProvider.credentialFromError(e)?.accessToken;
    if (!t) {
      if (e.code === 'auth/popup-blocked') throw new Error('El navegador bloqueó la ventana de Google. Permite ventanas emergentes para esta página y presiona Revisar otra vez.');
      if (e.code === 'auth/popup-closed-by-user' || e.code === 'auth/cancelled-popup-request') throw new Error('Se cerró la ventana de Google sin dar permiso para leer Drive.');
      if (e.code === 'auth/operation-not-allowed') throw new Error('Falta activar el acceso con Google en Firebase (ver README, "Fotos desde Google Drive").');
      throw e;
    }
  }
  signOut(driveAuth).catch(() => {});
  if (!t) throw new Error('Google no dio permiso para leer Drive.');
  driveToken = { t, exp: Date.now() + 55 * 60000 };
  return t;
}

// Devuelve el perfil del usuario ({nombre, rol, activo}) de users/{uid}, o null.
export async function getAccess() {
  const uid = auth.currentUser?.uid;
  if (!uid) return null;
  try { const snap = await getDoc(doc(db, 'users', uid)); return snap.exists() ? snap.data() : null; }
  catch (e) { if (e.code === 'permission-denied') return null; throw e; }
}

export async function listCampaigns() {
  const snap = await getDocs(collection(db, COLECCION));
  // [{ id, anio }]: el año guardado, el que trae el identificador (…-2026) o el de la última actualización
  return snap.docs.map(d => { const x = d.data(), t = x.actualizado?.toDate?.(); return { id: d.id, anio: String(x.anio || (d.id.match(/20\d\d/) || [''])[0] || (t ? t.getFullYear() : '')) }; }).sort((a, b) => a.id.localeCompare(b.id));
}

export async function loadCampaign(cid) {
  const snap = await getDoc(doc(db, COLECCION, cid));
  return snap.exists() ? snap.data() : {};
}

// fn(datosActuales) -> { next, value }. Se ejecuta en transacción: si otra persona guardó
// al mismo tiempo, Firestore reintenta con los datos más recientes (no se pierde numeración).
export async function updateCampaign(cid, fn) {
  return runTransaction(db, async tx => {
    const ref = doc(db, COLECCION, cid);
    const snap = await tx.get(ref);
    const { next, value } = fn(snap.exists() ? snap.data() : {});
    const data = Object.fromEntries(CAMPOS.map(k => [k, next[k] ?? (k === 'loteFirma' ? '' : [])]));
    if (JSON.stringify(data).length > 950000) throw new Error('La campaña supera el tamaño máximo de Firestore (1 MB). Usa un identificador de campaña nuevo para el siguiente plan.');
    tx.set(ref, { ...data, actualizado: serverTimestamp(), actualizadoPor: email() });
    return value;
  });
}
