// Backend real: el mismo Firebase de la app (correo y contraseña) + Cloud Firestore.
// El inicio de sesión lo hace la página principal; esta sección solo usa la sesión abierta.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth, signOut, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import { getFirestore, doc, getDoc, getDocs, collection, runTransaction, serverTimestamp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { FIREBASE_CONFIG, COLECCION } from './config.js';

const app = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db = getFirestore(app);
const email = () => (auth.currentUser?.email || '').toLowerCase();
const CAMPOS = ['equivalencias', 'numeracion', 'seleccion', 'loteFirma'];

export const name = 'firebase';

export function init(onUser) {
  onAuthStateChanged(auth, user => onUser(user ? { uid: user.uid, email: (user.email || '').toLowerCase(), name: user.email } : null));
}

export const logOut = () => signOut(auth);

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
