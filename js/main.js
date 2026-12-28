// Punto de entrada: inicio de sesión, menú, rutas y suscripciones a la base.
import { FIREBASE_CONFIG, DOMINIO, EMPRESA } from "./config.js";
import { S, $, esc, can, ROLES, nowIso, toast, aniosDisponibles, setAnio } from "./core.js";
import { viewControl, viewAvance, viewCampanas, viewInventario, viewUsuarios, closeDrawer, drawerOpenWithFocus } from "./views.js";
import { viewCargaCampana, viewCargaInventario, viewHistorial, pendingCount } from "./cargas.js";
import { viewCargaPpt } from "./carga-ppt.js";

const app = $("#app");
// Logo Beeyond (palabra con esquinas), toma el color del texto donde se coloca
const LOGO = `<svg class="logo" viewBox="0 0 210 58" role="img" aria-label="Beeyond"><path d="M3 38v15h14" fill="none" stroke="currentColor" stroke-width="5"/><text x="20" y="44" font-family="Rubik,Arial,sans-serif" font-weight="600" font-size="44" textLength="166" lengthAdjust="spacingAndGlyphs" fill="currentColor">Beeyond</text><path d="M193 5h14v15" fill="none" stroke="currentColor" stroke-width="5"/></svg>`;
const tema = () => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");
function toggleTema() {
  const t = tema() === "dark" ? "light" : "dark";
  if (t === "dark") document.documentElement.dataset.theme = "dark"; else delete document.documentElement.dataset.theme;
  try { localStorage.setItem("bym-tema", t); } catch (e) {}
  document.querySelectorAll("[data-tema]").forEach((b) => (b.textContent = temaLabel()));
  // Las secciones Comprobación y Validador (iframes) cambian de tema al mismo tiempo.
  document.querySelectorAll("#frames iframe").forEach((f) => { try { f.contentDocument.documentElement.dataset.theme = t; } catch (e) {} });
}
const temaLabel = () => (tema() === "dark" ? "☀ Modo claro" : "☾ Modo oscuro");
const FRAME_V = Date.now().toString(36);
const ROUTES = {
  control: { t: "Control", v: viewControl, live: true }, avance: { t: "Avance", v: viewAvance, live: true },
  campanas: { t: "Campañas", v: viewCampanas, live: true }, inventario: { t: "Inventario", v: viewInventario, live: true },
  "carga-campana": { t: "Nueva campaña", v: viewCargaCampana, min: "verificador" },
  "carga-inventario": { t: "Carga de inventario", v: viewCargaInventario, min: "verificador" },
  "carga-ppt": { t: "PPT de comprobación", v: viewCargaPpt, min: "verificador" },
  cargas: { t: "Historial de cargas", v: viewHistorial, live: true }, usuarios: { t: "Usuarios", v: viewUsuarios, min: "admin", live: true },
  // Secciones que antes eran apps aparte. Se abren en un iframe que se conserva al cambiar de sección,
  // para no perder el trabajo (archivos cargados, fotos elegidas, artes revisados).
  testigos: { t: "Testigos", frame: "testigos/index.html" },
  validador: { t: "Revisar artes", frame: "validador/index.html", sub: "revisar" },
  "validador-soportes": { t: "Soportes de proveedores", frame: "validador/index.html", sub: "soportes" },
};
// Menú izquierdo: tres botones; cada uno despliega su submenú.
const MODULOS = [
  { id: "control", t: "Control", rutas: ["avance", "control", "campanas", "carga-ppt", "carga-campana", "carga-inventario", "cargas", "inventario", "usuarios"] },
  { id: "comprobacion", t: "Comprobación", rutas: ["testigos"] },
  { id: "validador", t: "Validador de artes", rutas: ["validador", "validador-soportes"] },
];
const moduloDe = (r) => MODULOS.find((m) => m.rutas.includes(r)) || MODULOS[0];
let abierto = "";
let route = "", redraw = null, unsubs = [];

async function boot() {
  const demo = new URLSearchParams(location.search).has("demo") || !FIREBASE_CONFIG.apiKey;
  if (demo) { const m = await import("./backend-demo.js"); S.be = await m.createDemoBackend(); }
  else { const m = await import("./backend-firebase.js"); S.be = await m.createFirebaseBackend(FIREBASE_CONFIG); }
  S.be.onAuth(onAuth);
}

function onAuth(u) {
  unsubs.forEach((f) => f && f()); unsubs = [];
  S.auth = u; S.perfil = null; S.loaded.clear();
  if (!u) return showLogin();
  app.innerHTML = `<div class="empty">Cargando…</div>`;
  unsubs.push(S.be.watchDoc("users/" + u.uid, (p) => {
    const first = !S.perfil;
    S.perfil = p;
    if (!p || !p.activo) return showNoAccess(p);
    if (first) startData(); else renderSide();
  }, () => showNoAccess(null)));
}

function startData() {
  const sub = (col, fn) => unsubs.push(S.be.watchCol(col, (docs) => { fn(docs); S.loaded.add(col); refresh(); }, (e) => { console.error(col, e); toast("Se perdió la conexión con la base. Recarga la página."); }));
  sub("users", (d) => { S.users = new Map(d.map((x) => [x.id, x])); });
  sub("catalogo", (d) => {
    S.catalogo = new Map(); S.ciudadesDoc = new Set();
    for (const doc of d) { S.ciudadesDoc.add(doc.id); for (const [id, s] of Object.entries(doc.sitios || {})) S.catalogo.set(id, { ...s, ciudad: s.ciudad || doc.id }); }
  });
  sub("campanas", (d) => { S.campanas = d; });
  sub("periodos", (d) => { S.periodos = d; });
  sub("cargas", (d) => { S.cargas = d; });
  shell();
}

// Selector de año (2027 · 2026 · Todos): los años que tienen campañas, más el actual.
function renderAnios() {
  const box = $("#anioBox"); if (!box) return;
  const html = `<span>Año de trabajo</span><div class="seg" role="group" aria-label="Año de trabajo">${[...aniosDisponibles(), "todos"].map((a) => `<button type="button" data-anio="${a}" aria-pressed="${S.anio === a}">${a === "todos" ? "Todos" : a}</button>`).join("")}</div>`;
  if (box.innerHTML === html) return;
  box.innerHTML = html;
  box.querySelectorAll("[data-anio]").forEach((b) => (b.onclick = () => { setAnio(b.dataset.anio); renderAnios(); go(); }));
}
function refresh() {
  if (!S.perfil || !$("#main")) return;
  renderAnios();
  const b = $("#navBadge"); if (b) { const n = pendingCount(); b.textContent = n; b.hidden = !n; }
  if (S.loaded.size < 5) return;
  if ($("#mainLoading")) return go();
  const ae = document.activeElement, typing = $("#main").contains(ae) && /INPUT|TEXTAREA|SELECT/.test(ae?.tagName || "");
  const soft = route === "control" || route === "avance" || route === "inventario";
  if (ROUTES[route]?.live && redraw && !drawerOpenWithFocus() && (soft || !typing)) redraw(true);
}

function shell() {
  app.innerHTML = `${S.be.mode === "demo" ? `<div class="demo"><b>Modo demostración:</b> los datos viven solo en este navegador. <button class="btn small" type="button" id="resetDemo">Reiniciar demo</button></div>` : ""}
  <div class="shell"><aside class="side" id="side"></aside><div class="mainwrap"><main class="main" id="main"><div class="empty" id="mainLoading">Cargando datos…</div></main><div class="frames" id="frames" hidden></div></div></div>`;
  if ($("#resetDemo")) $("#resetDemo").onclick = () => S.be.resetDemo();
  route = "";
  renderSide();
}

// Barra lateral. Se vuelve a pintar sola (sin tocar el área de trabajo) si cambia el perfil.
function renderSide() {
  const side = $("#side"); if (!side) return;
  const nav = (id, label, extra = "") => `<a href="#${id}" data-r="${id}">${label}${extra}</a>`;
  const grupo = (label, links) => links ? `<nav class="navgroup" aria-label="${label}"><span>${label}</span>${links}</nav>` : "";
  const sub = {
    control: grupo("Operación", nav("avance", "Avance") + nav("control", "Control") + nav("campanas", "Campañas"))
      + grupo("Cargas", (can("verificador") ? nav("carga-ppt", "PPT de comprobación") + nav("carga-campana", "Nueva campaña") + nav("carga-inventario", "Carga de inventario") : "") + nav("cargas", "Historial", ` <span class="badge" id="navBadge" hidden></span>`))
      + grupo("Catálogo", nav("inventario", "Inventario") + (can("admin") ? nav("usuarios", "Usuarios") : "")),
    comprobacion: grupo("Testigos", nav("testigos", "Campaña")),
    validador: grupo("Operación", nav("validador", "Revisar artes") + nav("validador-soportes", "Soportes de proveedores")),
  };
  side.innerHTML = `<div class="brand">${LOGO}<b>Comprobación fotográfica</b></div>
    <div class="anio" id="anioBox"></div>
    <div class="modulos">${MODULOS.map((m) => `<div class="modulo" data-mod="${m.id}">
      <button class="modbtn" type="button" aria-expanded="false" aria-controls="sub-${m.id}"><span>${m.t}</span><span class="chev" aria-hidden="true"></span></button>
      <div class="sub" id="sub-${m.id}" hidden>${sub[m.id]}</div></div>`).join("")}</div>
    <div class="me"><div><b>${esc(S.perfil.nombre || S.auth.email)}</b><div class="note">${esc(ROLES[S.perfil.rol] || S.perfil.rol)} · ${esc(S.auth.email)}</div></div><div class="row2"><button class="btn small themebtn" type="button" data-tema>${temaLabel()}</button><button class="btn small" type="button" id="logout">Salir</button></div></div>`;
  $("#logout").onclick = () => S.be.signOut();
  renderAnios();
  document.querySelectorAll("[data-tema]").forEach((b) => (b.onclick = toggleTema));
  side.querySelectorAll(".modbtn").forEach((b) => (b.onclick = () => {
    const m = MODULOS.find((x) => x.id === b.parentElement.dataset.mod);
    // El botón de la sección actual solo abre o cierra su submenú; otro botón abre su primera sección.
    if (moduloDe(route).id === m.id) return abrir(abierto === m.id ? "" : m.id);
    abrir(m.id);
    location.hash = m.rutas.find((r) => !ROUTES[r].min || can(ROUTES[r].min));
  }));
  abrir(route ? moduloDe(route).id : (abierto || moduloDe(location.hash.slice(1)).id));
  marcar();
  refresh();
}
function abrir(id) {
  abierto = id;
  document.querySelectorAll(".modulo").forEach((m) => {
    const on = m.dataset.mod === id;
    m.classList.toggle("on", on); m.querySelector(".modbtn").setAttribute("aria-expanded", on);
    m.querySelector(".sub").hidden = !on;
  });
}
function marcar() {
  document.querySelectorAll("[data-r]").forEach((a) => { if (a.dataset.r === route) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
  document.querySelectorAll(".modulo").forEach((m) => m.classList.toggle("actual", m.dataset.mod === moduloDe(route).id));
}

// Muestra la sección en su iframe; lo crea la primera vez y después solo cambia de pestaña interna.
function showFrame(r) {
  const R = ROUTES[r], box = $("#frames");
  box.hidden = false; $("#main").hidden = true;
  let f = [...box.querySelectorAll("iframe")].find((x) => x.dataset.src === R.frame);
  if (!f) {
    f = document.createElement("iframe");
    f.dataset.src = R.frame; f.title = R.t;
    // ?v= distinto en cada carga de la página: el navegador no usa una copia vieja de la sección (al publicar cambios se ven al recargar)
    f.src = R.frame + "?v=" + FRAME_V + (S.be.mode === "demo" ? "&demo" : "") + (R.sub ? "#" + R.sub : "");
    f.addEventListener("load", () => { try { f.contentDocument.documentElement.dataset.theme = tema(); } catch (e) {} });
    box.append(f);
  } else if (R.sub) {
    try { if (f.contentWindow.location.hash !== "#" + R.sub) f.contentWindow.location.hash = R.sub; } catch (e) {}
  }
  box.querySelectorAll("iframe").forEach((x) => (x.hidden = x !== f));
}

function go() {
  if (!S.perfil || !$("#main")) return;
  let r = location.hash.slice(1) || "avance";
  if (!ROUTES[r] || (ROUTES[r].min && !can(ROUTES[r].min))) r = "avance";
  route = r; closeDrawer();
  abrir(moduloDe(r).id); marcar();
  document.title = ROUTES[r].t + " · " + moduloDe(r).t + " · Beeyond";
  if (ROUTES[r].frame) { redraw = null; return showFrame(r); }
  $("#frames").hidden = true;
  const main = $("#main"); main.hidden = false; main.onclick = null; main.onchange = null; main.scrollTop = 0;
  redraw = ROUTES[r].v(main) || null;
  refresh();
}
window.addEventListener("hashchange", go);

function showLogin(msg) {
  app.innerHTML = `<div class="login">${LOGO}<form id="lf" autocomplete="on">
    <h1>Comprobación fotográfica</h1><p>Control, testigos y validador de artes. Entra con tu correo @${esc(DOMINIO)}</p>
    ${S.be.mode === "demo" ? `<div class="msg warn">Modo demostración. Usuarios: admin@, aprobador@, verificador@ o consulta@${esc(DOMINIO)} · contraseña demo1234</div>` : ""}
    <label class="field"><span>Correo</span><input type="email" id="le" required autocomplete="username"></label>
    <label class="field"><span>Contraseña</span><input type="password" id="lp" required autocomplete="current-password"></label>
    <button class="btn primary" type="submit" id="lb">Entrar</button>
    <button class="btn" type="button" id="lr">Olvidé mi contraseña</button>
    <div id="lm" ${msg ? "" : "hidden"} class="msg err">${esc(msg || "")}</div>
    <button class="btn small" type="button" data-tema style="align-self:center">${temaLabel()}</button></form></div>`;
  document.querySelectorAll("[data-tema]").forEach((b) => (b.onclick = toggleTema));
  const m = $("#lm");
  $("#lf").onsubmit = async (e) => {
    e.preventDefault(); $("#lb").disabled = true; m.hidden = true;
    try { await S.be.signIn($("#le").value.trim(), $("#lp").value); }
    catch (err) { m.hidden = false; m.className = "msg err"; m.textContent = /invalid|wrong|user-not-found|credential/.test(err.code || "") ? "Correo o contraseña incorrectos." : err.code === "auth/too-many-requests" ? "Demasiados intentos. Espera unos minutos." : "No se pudo entrar. Revisa tu conexión."; $("#lb").disabled = false; }
  };
  $("#lr").onclick = async () => {
    const e = $("#le").value.trim(); m.hidden = false;
    if (!e) { m.className = "msg err"; m.textContent = "Escribe tu correo y vuelve a presionar."; return; }
    try { await S.be.resetPassword(e); m.className = "msg ok"; m.textContent = "Si el correo tiene cuenta, te llegará un enlace para crear una contraseña nueva."; }
    catch (err) { m.className = "msg err"; m.textContent = "No se pudo enviar el correo."; }
  };
}

async function showNoAccess(p) {
  // Configuración inicial: la primera persona del dominio se convierte en administradora.
  let setup = null;
  try { setup = await S.be.getDoc("config/setup"); } catch (e) { setup = { listo: true }; }
  const email = S.auth?.email || "";
  const okDomain = email.endsWith("@" + DOMINIO);
  app.innerHTML = `<div class="login"><form id="na"><h1>${!setup && !p ? "Configuración inicial" : "Sin acceso"}</h1>
    ${!setup && !p && okDomain ? `<p>Todavía no hay administradores. Como primera persona en entrar, puedes convertirte en administradora de la app.</p>
      <label class="field"><span>Tu nombre</span><input type="text" id="nn" required></label><button class="btn primary" type="submit">Ser administradora</button>`
      : `<p>${p && !p.activo ? "Tu usuario está desactivado." : "Tu cuenta todavía no tiene permisos en la app."} Pide a un administrador que te dé de alta.</p>`}
    <button class="btn" type="button" id="out">Salir</button></form></div>`;
  $("#out").onclick = () => S.be.signOut();
  $("#na").onsubmit = async (e) => {
    e.preventDefault();
    try {
      await S.be.batch([{ op: "set", path: "users/" + S.auth.uid, data: { email, nombre: $("#nn").value.trim(), rol: "admin", activo: true, creado: nowIso() } },
        { op: "set", path: "config/setup", data: { listo: true, creado: nowIso(), por: S.auth.uid } }]);
    } catch (err) { toast("No se pudo completar la configuración inicial."); }
  };
}

boot().catch((e) => { console.error(e); app.innerHTML = `<div class="empty">No se pudo iniciar la app. Revisa tu conexión.</div>`; });
