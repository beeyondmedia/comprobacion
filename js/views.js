// Vistas de operación: Control, Avance, Campañas, Inventario y Usuarios.
import { S, $, $$, esc, opt, pct, fecha, nowIso, nombreDe, pillCls, toast, can, saveF, ESTATUS, ROLES,
  allRows, stOf, filtered, counts, stackBar, summaryHTML, periodosActivos, enAnio, periodosPorCarga, site, matchQuery, fold, porNombre, cleanSite, nextSiteIds, parseFechas, rangoPeriodo, enRango, fechaCorta } from "./core.js";
import { downloadXlsx } from "./excel.js";
import { DOMINIO } from "./config.js";

// ================================================================ filtros
export function filtersHTML({ status = true, exportBtn = true } = {}) {
  const per = periodosActivos();
  const camps = [...new Set(per.map((p) => p.campana))].sort(porNombre);
  const sites = [...S.catalogo.values()];
  const F = S.F;
  if (F.camp && !camps.includes(F.camp)) F.camp = "";
  return `<div class="toolbar" id="filters">
    <label>Campaña<select data-f="camp">${opt("", "Todas")}${camps.map((c) => opt(c, c, F.camp === c)).join("")}</select></label>
    <label>Periodo<div class="seg" data-seg="per">${[["", "Todos"], ["Previa", "Previa"], ["Durante", "Durante"], ["Única", "Única"]].map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${F.per === v}">${l}</button>`).join("")}</div></label>
    <label class="hide-sm">Ciudad<select data-f="city">${opt("", "Todas")}${[...new Set(sites.map((s) => s.ciudad))].filter(Boolean).sort().map((c) => opt(c, c, F.city === c)).join("")}</select></label>
    <label>Media owner<select data-f="owner">${opt("", "Todos")}${[...new Set(sites.map((s) => s.owner))].filter(Boolean).sort().map((c) => opt(c, c, F.owner === c)).join("")}</select></label>
    <label class="hide-sm">Espacio<select data-f="esp">${opt("", "Todos")}${["CENTRO COMERCIAL", "AEROPUERTO", "CALLE"].map((c) => opt(c, c, F.esp === c)).join("")}</select></label>
    ${status ? `<label>Estatus<select data-f="st">${opt("", "Todos")}${ESTATUS.map((c) => opt(c, c, F.st === c)).join("")}</select></label>` : ""}
    <label>Fechas<div class="daterange"><input type="date" data-fd="desde" value="${esc(F.desde)}" aria-label="Desde" title="Desde"><span>a</span><input type="date" data-fd="hasta" value="${esc(F.hasta)}" min="${esc(F.desde)}" aria-label="Hasta" title="Hasta"></div></label>
    <label class="grow">Buscar<input type="search" data-f="q" value="${esc(F.q)}" placeholder="Ubicación, soporte o ID"></label>
    ${Object.entries(F).some(([k, v]) => v && (status || k !== "st")) ? `<button class="btn" type="button" id="clearF">Quitar filtros</button>` : ""}
    ${exportBtn ? `<button class="btn" type="button" id="exportBtn">Exportar a Excel</button>` : ""}
  </div>`;
}
export function bindFilters(root, rerender) {
  $$("select[data-f]", root).forEach((el) => el.addEventListener("change", () => { S.F[el.dataset.f] = el.value; saveF(); rerender(); }));
  const q = $("input[data-f=q]", root);
  if (q) q.addEventListener("input", () => { S.F.q = q.value; saveF(); rerender(true); });
  $$("input[data-fd]", root).forEach((el) => el.addEventListener("change", () => {
    S.F[el.dataset.fd] = el.value;
    if (S.F.desde && S.F.hasta && S.F.hasta < S.F.desde) { if (el.dataset.fd === "desde") S.F.hasta = S.F.desde; else S.F.desde = S.F.hasta; }
    saveF(); rerender();
  }));
  $$("[data-seg=per] button", root).forEach((b) => b.addEventListener("click", () => { S.F.per = b.dataset.v; saveF(); rerender(); }));
  const cf = $("#clearF", root); if (cf) cf.addEventListener("click", () => { for (const k of Object.keys(S.F)) S.F[k] = ""; saveF(); rerender(); });
  const ex = $("#exportBtn", root); if (ex) ex.addEventListener("click", () => exportControl(!$("select[data-f=st]", root)));
}
function exportControl(noStatus = false) {
  const rows = filtered(allRows(), { noStatus }).map((r) => ({
    "ID COMPROBACIÓN": r.cid, "CAMPAÑA": r.p.campana, "VERSIÓN": S.campanas.find((c) => c.id === r.p.campanaId)?.version || "", "PERIODO": r.p.periodo, "FECHAS": r.p.fechas || "", "ID SOPORTE": r.s.id,
    "TIPO DE ESPACIO": r.s.esp, "VENUE TYPE": r.s.sop, "UBICACIÓN": r.s.ub, "DETALLE / POSICIÓN": r.s.det, "CIUDAD": r.s.ciudad,
    "MEDIA OWNER": r.s.owner, "FOTOS": fotosN(r.st), "EN DRIVE": r.st.drive ? "Sí" : "No", "EN PPT": r.st.ppt ? "Sí" : "No",
    "ESTATUS": stOf(r), "VERIFICÓ": nombreDe(r.st.verificadoPor), "FECHA VERIFICACIÓN": fecha(r.st.fechaVerif),
    "LINK DRIVE": r.st.link || "", "COMENTARIOS": r.st.comentarios || "", "LAT": r.s.lat, "LONG": r.s.lon }));
  downloadXlsx(`Comprobacion_Beeyond_${new Date().toISOString().slice(0, 10)}.xlsx`, [["Comprobaciones", rows]]);
}

// ================================================================ ATAJOS
// Clic en un porcentaje, tarjeta o fila del resumen → Control con ese filtro.
export function goControl(patch) {
  Object.assign(S.F, { st: "" }, patch); saveF();
  if (location.hash === "#control") window.dispatchEvent(new HashChangeEvent("hashchange")); else location.hash = "control";
}
function bindShortcuts(root, onSame) {
  const act = (el) => {
    if (el.dataset.gotoSt !== undefined) {
      if (onSame) { S.F.st = S.F.st === el.dataset.gotoSt ? "" : el.dataset.gotoSt; saveF(); onSame(); }
      else goControl({ st: el.dataset.gotoSt });
    } else if (el.dataset.gotoCamp !== undefined) goControl({ camp: el.dataset.gotoCamp, per: el.dataset.gotoPer });
    else if (el.dataset.gotoKey) goControl({ [el.dataset.gotoKey]: el.dataset.gotoVal });
  };
  root.addEventListener("click", (e) => { const el = e.target.closest("[data-goto-st],[data-goto-camp],[data-goto-key]"); if (el && root.contains(el)) act(el); });
  root.addEventListener("keydown", (e) => { if (e.key !== "Enter" && e.key !== " ") return; const el = e.target.closest("[data-goto-st],[data-goto-camp],[data-goto-key]"); if (el) { e.preventDefault(); act(el); } });
}

// Con filtro de fechas, los periodos cuyo texto de fechas no se entiende quedan fuera: se avisan aparte.
export function sinFechasHTML() {
  if (!S.F.desde && !S.F.hasta) return "";
  const lst = periodosActivos().filter((p) => (!S.F.camp || p.campana === S.F.camp) && (!S.F.per || p.periodo === S.F.per) && enRango(p, S.F.desde, S.F.hasta) === null);
  if (!lst.length) return "";
  const ap = can("aprobador");
  return `<details class="sec" id="sinF"><summary>Sin fechas reconocibles <span class="pill p-dudoso">${lst.length} periodo${lst.length === 1 ? "" : "s"}</span> <span class="note">no entran en el filtro de fechas</span></summary><div class="in">
    <div class="note" style="margin-bottom:8px">${ap ? "Ponles inicio y fin con el calendario en Editar." : "Pide a un aprobador que les ponga inicio y fin en Campañas › Editar."}</div>
    <div class="tablebox"><table><tbody>${lst.map((p) => `<tr><td><b>${esc(p.campana)}</b> · ${esc(p.periodo)}</td><td>${esc(p.fechas || "(sin fechas)")}</td><td class="num">${(p.sitios || []).length} soportes</td>
    <td>${ap ? `<button class="btn small" type="button" data-fix-fechas="${esc(p.campanaId)}">Editar fechas</button>` : ""}</td></tr>`).join("")}</tbody></table></div></div></details>`;
}
function bindSinFechas(root) {
  root.addEventListener("click", (e) => { const b = e.target.closest("[data-fix-fechas]"); if (b) openCampaignEditor(b.dataset.fixFechas); });
}

// ================================================================ CONTROL
// Número de fotos recibidas (sin tope). Los datos anteriores guardaban 5 casillas (fotosSel):
// si no hay número, se cuentan las casillas marcadas.
export const fotosN = (st) => {
  if (typeof st?.fotos === "number" && st.fotos >= 0) return Math.round(st.fotos);
  return Array.isArray(st?.fotosSel) ? st.fotosSel.filter(Boolean).length : 0;
};
function setFotos(r, n) {
  n = Math.max(0, Math.min(9999, Math.round(+n || 0)));
  if (n === fotosN(r.st)) return;
  // fotosSel se sigue escribiendo (hasta 5) para que las versiones anteriores de la app lo lean igual.
  writeEstado(r, { fotos: n, fotosSel: [1, 2, 3, 4, 5].map((x) => x <= n), ...(r.st.estatus ? {} : { estatus: "En revisión" }) }, `${n === 1 ? "1 foto" : n + " fotos"} recibidas`);
}
const fotosCtl = (n, write, id = "") => `<div class="fotosn"${id ? ` id="${id}"` : ""}><button type="button" data-act="fmenos" aria-label="Una foto menos" ${write && n > 0 ? "" : "disabled"}>−</button><input type="number" data-act="fnum" min="0" step="1" value="${n}" aria-label="Número de fotos recibidas" ${write ? "" : "disabled"}><button type="button" data-act="fmas" aria-label="Una foto más" ${write ? "" : "disabled"}>+</button></div>`;
let shown = 150, openCid = null;
export function viewControl(main) {
  const draw = (keepFocus) => {
    const all = allRows();
    const rows = filtered(all);
    const write = can("verificador");
    if (!keepFocus) main.innerHTML = `<div class="pagehead"><h1>Control de comprobación</h1></div>${filtersHTML()}<div id="sinFbox"></div><div class="summary" id="summary"></div>
      <div class="tablebox"><table><thead><tr><th title="Comprobado">✔</th><th>Ubicación</th><th class="hide-sm">ID</th><th>Owner</th><th class="hide-sm">Ciudad</th><th>Campaña · periodo</th><th>Fotos</th><th class="hide-sm">Drive</th><th class="hide-sm">PPT</th><th>Estatus</th><th class="hide-sm">Verificó</th></tr></thead><tbody id="rows"></tbody></table>
      <div class="empty" id="noRows" hidden></div><div class="more" id="moreBox" hidden><button class="btn" id="moreBtn" type="button"></button></div></div>`;
    if (!keepFocus) { bindFilters(main, draw); bindShortcuts($("#summary"), () => { shown = 150; draw(); }); bindSinFechas($("#sinFbox")); }
    { const open = $("#sinF")?.open; $("#sinFbox").innerHTML = sinFechasHTML(); if (open && $("#sinF")) $("#sinF").open = true; }
    $("#summary").innerHTML = summaryHTML(counts(filtered(all, { noStatus: true })), S.F.st);
    $("#rows").innerHTML = rows.slice(0, shown).map((r) => {
      const st = stOf(r), f = fotosN(r.st);
      return `<tr class="click" data-cid="${esc(r.cid)}">
        <td><button type="button" class="chk" data-act="check" aria-pressed="${st === "Comprobado"}" aria-label="Marcar comprobado" ${write ? "" : "disabled"}>✓</button></td>
        <td class="ub">${esc(r.s.ub)}<small>${esc(r.s.sop)}${r.s.det ? " · " + esc(r.s.det) : ""}</small></td>
        <td class="mono hide-sm">${esc(r.s.id)}</td><td>${esc(r.s.owner)}</td><td class="hide-sm">${esc(r.s.ciudad)}</td>
        <td>${esc(r.p.campana)}<span class="sub">${esc(r.p.periodo)}${r.p.fechas ? " · " + esc(r.p.fechas) : ""}</span></td>
        <td>${fotosCtl(f, write)}</td>
        <td class="hide-sm"><span class="yn ${r.st.drive ? "y" : "n"}">${r.st.drive ? "Sí" : "No"}</span></td>
        <td class="hide-sm"><span class="yn ${r.st.ppt ? "y" : "n"}">${r.st.ppt ? "Sí" : "No"}</span></td>
        <td><span class="pill ${pillCls(st)}">${st}</span></td><td class="hide-sm">${esc(nombreDe(r.st.verificadoPor))}</td></tr>`;
    }).join("");
    const nr = $("#noRows"); nr.hidden = rows.length > 0;
    nr.textContent = S.periodos.length ? "No hay soportes con estos filtros." : "Todavía no hay campañas cargadas. Ve a Cargas › Nueva campaña para subir la primera.";
    $("#moreBox").hidden = rows.length <= shown;
    $("#moreBtn").textContent = `Mostrar más (${rows.length - shown} restantes)`;
    $("#moreBtn").onclick = () => { shown += 300; draw(true); };
    $("#rows").onclick = onRowClick;
    $("#rows").onchange = (e) => {
      if (e.target.dataset.act !== "fnum" || !can("verificador")) return;
      const tr = e.target.closest("tr[data-cid]"), r = tr && findRow(tr.dataset.cid);
      if (r) setFotos(r, e.target.value);
    };
    if (openCid) openDrawer(openCid);
  };
  shown = 150; draw();
  return draw;
}
function findRow(cid) { return allRows().find((r) => r.cid === cid); }
async function writeEstado(r, patch, msg) {
  const next = { ...r.st, ...patch, actualizadoPor: S.auth.uid, actualizado: nowIso() };
  for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
  try {
    await S.be.batch([{ op: "update", path: "periodos/" + r.p.id, fields: [[["estado", r.s.id], next]] }]);
    if (msg) toast(msg);
  } catch (e) { console.error(e); toast("No se pudo guardar. Revisa tu conexión o tus permisos."); }
}
function onRowClick(e) {
  if (e.target.closest("input[data-act]")) { e.stopPropagation(); return; }   // escribir el número no abre el detalle
  const tr = e.target.closest("tr[data-cid]"); if (!tr) return;
  const r = findRow(tr.dataset.cid); if (!r) return;
  const b = e.target.closest("button[data-act]");
  if (b) {
    e.stopPropagation(); if (!can("verificador")) return;
    if (b.dataset.act === "check") {
      const done = stOf(r) === "Comprobado";
      writeEstado(r, done ? { estatus: "En revisión" } : { estatus: "Comprobado", drive: true, ppt: true, verificadoPor: S.auth.uid, fechaVerif: nowIso() }, done ? "Se quitó el ✔" : "Marcado como comprobado");
    } else if (b.dataset.act === "fmas" || b.dataset.act === "fmenos") {
      setFotos(r, fotosN(r.st) + (b.dataset.act === "fmas" ? 1 : -1));
    }
    return;
  }
  openDrawer(r.cid);
}
function openDrawer(cid) {
  const r = findRow(cid); const dr = $("#drawer");
  if (!r) { closeDrawer(); return; }
  const keep = openCid === cid && $("#dLink") ? { l: $("#dLink").value, c: $("#dCom").value, focus: document.activeElement?.id } : null;
  openCid = cid;
  const st = stOf(r), d = r.st, w = can("verificador");
  const maps = r.s.lat != null ? `<a href="https://www.google.com/maps?q=${r.s.lat},${r.s.lon}" target="_blank" rel="noopener">Ver en Google Maps</a>` : "Sin coordenadas";
  dr.innerHTML = `<header><div style="flex:1;min-width:0"><div class="mono">${esc(r.cid)}</div><h2>${esc(r.s.ub)}</h2><div class="note">${esc(r.s.sop)}${r.s.det ? " · " + esc(r.s.det) : ""}</div></div><button class="btn" type="button" id="dClose">Cerrar</button></header>
  <div class="body">
    <dl class="meta"><dt>Campaña</dt><dd>${esc(r.p.campana)} · ${esc(r.p.periodo)}${r.p.fechas ? " (" + esc(r.p.fechas) + ")" : ""}</dd><dt>Owner</dt><dd>${esc(r.s.owner)}</dd><dt>Ciudad</dt><dd>${esc(r.s.ciudad)} · ${esc(r.s.esp)}</dd><dt>Mapa</dt><dd>${maps}</dd>
    ${d.verificadoPor ? `<dt>Verificó</dt><dd>${esc(nombreDe(d.verificadoPor))} · ${fecha(d.fechaVerif)}</dd>` : ""}${d.actualizadoPor ? `<dt>Último cambio</dt><dd>${esc(nombreDe(d.actualizadoPor))} · ${fecha(d.actualizado)}</dd>` : ""}</dl>
    <div class="field"><span>Estatus</span><div class="stsel" id="dSt">${ESTATUS.map((s) => `<button type="button" class="${pillCls(s)}" data-s="${s}" aria-pressed="${s === st}">${s}</button>`).join("")}</div></div>
    <div class="field"><span>Fotos recibidas</span>${fotosCtl(fotosN(d), can("verificador"), "dFotos")}</div>
    <div class="toggles"><label class="toggle"><input type="checkbox" id="dDrive" ${d.drive ? "checked" : ""}> Cargadas en Drive</label><label class="toggle"><input type="checkbox" id="dPpt" ${d.ppt ? "checked" : ""}> Cargadas en PPT</label></div>
    <label class="field"><span>Link de la carpeta en Drive</span><input type="url" id="dLink" value="${esc(d.link || "")}" placeholder="https://drive.google.com/…"></label>
    ${d.link ? `<a href="${esc(d.link)}" target="_blank" rel="noopener">Abrir carpeta</a>` : ""}
    <label class="field"><span>Comentarios</span><textarea id="dCom" rows="4">${esc(d.comentarios || "")}</textarea></label>
    <div class="field"><span>Arte de referencia · ${esc(r.p.periodo)}</span>${refsBlock(r.p)}</div>
  </div>
  <footer>${can("aprobador") ? `<button class="btn" type="button" id="dEditSite">Editar soporte</button><button class="btn" type="button" id="dEditPer" style="margin-right:auto">Sustituir o dar de baja</button>` : ""}<button class="btn" type="button" id="dSave">Guardar link y comentarios</button><button class="btn primary" type="button" id="dOk">${st === "Comprobado" ? "Comprobado ✔" : "Marcar comprobado ✔"}</button></footer>`;
  dr.hidden = false; $("#scrim").hidden = false;
  if (keep) { $("#dLink").value = keep.l; $("#dCom").value = keep.c; if (keep.focus) document.getElementById(keep.focus)?.focus(); }
  $("#dClose").onclick = closeDrawer;
  if ($("#dEditSite")) $("#dEditSite").onclick = () => { const id = r.s.id; closeDrawer(); openSiteEditor(id); };
  if ($("#dEditPer")) $("#dEditPer").onclick = () => { const pid = r.p.id, sid = r.s.id; closeDrawer(); openPeriodEditor(pid, sid); };
  if (!w) { $$(".body button,.body input,.body textarea,footer button", dr).forEach((x) => (x.disabled = true)); return; }
  $("#dSt").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; const s = b.dataset.s;
    writeEstado(r, s === "Comprobado" ? { estatus: s, verificadoPor: S.auth.uid, fechaVerif: nowIso() } : { estatus: s }, "Estatus: " + s); };
  $("#dFotos").onclick = (e) => { const b = e.target.closest("button[data-act]"); if (b) setFotos(r, fotosN(r.st) + (b.dataset.act === "fmas" ? 1 : -1)); };
  $("#dFotos").onchange = (e) => { if (e.target.dataset.act === "fnum") setFotos(r, e.target.value); };
  $("#dDrive").onchange = (e) => writeEstado(r, { drive: e.target.checked }, "En Drive: " + (e.target.checked ? "Sí" : "No"));
  // si está en la PPT también está en Drive y queda comprobado (salvo que tenga observaciones)
  $("#dPpt").onchange = (e) => {
    if (!e.target.checked) return writeEstado(r, { ppt: false }, "En PPT: No");
    const obs = r.st.estatus === "Con observaciones";
    writeEstado(r, { ppt: true, drive: true, ...(obs || r.st.estatus === "Comprobado" ? {} : { estatus: "Comprobado", verificadoPor: S.auth.uid, fechaVerif: nowIso() }) },
      obs ? "En PPT y Drive: Sí (sigue con observaciones)" : "En PPT y Drive: Sí · Comprobado");
  };
  $("#dSave").onclick = () => writeEstado(r, { link: $("#dLink").value.trim(), comentarios: $("#dCom").value.trim() }, "Guardado");
  $("#dOk").onclick = () => { if (stOf(r) !== "Comprobado") writeEstado(r, { estatus: "Comprobado", drive: true, ppt: true, verificadoPor: S.auth.uid, fechaVerif: nowIso() }, "Marcado como comprobado"); };
}
// ================================================================ EDITAR SOPORTE
export function openSiteEditor(id) {
  const nuevo = !id;
  const cur = nuevo ? { esp: "CALLE", ciudad: "CDMX", activo: true, alias: [] } : S.catalogo.get(id); const dr = $("#drawer");
  if (!cur) { toast("Ese soporte no está en el inventario"); return; }
  const ed = can("aprobador");
  if (nuevo && !ed) return;
  const ciudades = [...new Set(["CDMX", "GDL", "MTY", ...S.ciudadesDoc, ...[...S.catalogo.values()].map((x) => x.ciudad)].filter(Boolean))].sort();
  const f = (k, label, v, type = "text") => `<label class="field"><span>${label}</span><input type="${type}" id="se-${k}" value="${esc(v ?? "")}" ${ed ? "" : "disabled"} ${type === "number" ? 'step="any"' : ""}></label>`;
  const req = (t) => nuevo ? t + " *" : t;
  dr.innerHTML = `<header><div style="flex:1;min-width:0"><div class="mono">${nuevo ? "ID automático" : esc(id)}</div><h2>${nuevo ? "Nuevo soporte" : ed ? "Editar soporte" : "Datos del soporte"}</h2>${nuevo ? "" : `<div class="note">${esc(cur.ciudad)}</div>`}</div><button class="btn" type="button" id="seClose">Cerrar</button></header>
  <div class="body">
    ${nuevo ? `<label class="field"><span>Ciudad *</span><select id="se-ciudad">${ciudades.map((c) => opt(c, c, c === "CDMX")).join("")}${opt("__otra", "Otra ciudad…")}</select></label>
    <label class="field" id="se-ciudad2w" hidden><span>Clave de la ciudad nueva (ej. PUE, QRO)</span><input type="text" id="se-ciudad2" maxlength="8"></label>` : ""}
    <label class="field"><span>Tipo de espacio</span><select id="se-esp" ${ed ? "" : "disabled"}>${["CALLE", "CENTRO COMERCIAL", "AEROPUERTO"].map((e) => opt(e, e, cur.esp === e)).join("")}</select></label>
    ${f("sop", req("Venue type"), cur.sop)}${f("ub", req("Ubicación"), cur.ub)}${f("det", "Detalle / posición", cur.det)}${f("owner", req("Media owner"), cur.owner)}
    <div class="grid2f">${f("network", "Network", cur.network)}${f("idprov", "ID proveedor", cur.idprov)}</div>
    ${f("medidas", "Medidas", cur.medidas)}
    <div class="grid2f">${f("lat", "Latitud", cur.lat, "number")}${f("lon", "Longitud", cur.lon, "number")}</div>
    ${nuevo ? "" : `<label class="toggle"><input type="checkbox" id="se-activo" ${cur.activo !== false ? "checked" : ""} ${ed ? "" : "disabled"}> Soporte activo</label>`}
    ${(cur.alias || []).length ? `<div class="field"><span>Nombres originales con los que se ha recibido</span><div class="note">${(cur.alias || []).map(esc).join("<br>")}</div></div>` : ""}
    ${cur.editadoPor ? `<p class="note">Última edición: ${esc(nombreDe(cur.editadoPor))} · ${fecha(cur.editado)}</p>` : ""}
    <p class="note">${nuevo ? "* Obligatorio. El ID BYM se asigna solo con el siguiente número de su ciudad." : ed ? "El nombre anterior se guarda como nombre original, así los planes que lo traigan escrito igual se siguen reconociendo. El ID y la ciudad no se cambian aquí: usa la Carga de inventario." : "Solo un aprobador o administrador puede editar el inventario."}</p>
  </div>
  <footer>${ed ? `<button class="btn primary" type="button" id="seSave">${nuevo ? "Dar de alta" : "Guardar cambios"}</button>` : ""}</footer>`;
  dr.hidden = false; $("#scrim").hidden = false;
  $("#seClose").onclick = closeDrawer;
  if (!ed) return;
  if (nuevo) {
    // venue y owner: sugerir los que ya existen para no crear variantes
    const dl = (k, vals) => { const l = document.createElement("datalist"); l.id = "dl-" + k; l.innerHTML = [...new Set(vals.filter(Boolean))].sort().map((v) => `<option value="${esc(v)}">`).join(""); dr.appendChild(l); $("#se-" + k).setAttribute("list", l.id); };
    dl("sop", [...S.catalogo.values()].map((x) => x.sop)); dl("owner", [...S.catalogo.values()].map((x) => x.owner));
    $("#se-ciudad").onchange = (e) => { $("#se-ciudad2w").hidden = e.target.value !== "__otra"; };
    $("#se-ub").focus();
    $("#seSave").onclick = async () => {
      const up = (k) => $("#se-" + k).value.trim().toUpperCase();
      const n = (k) => { const v = parseFloat($("#se-" + k).value); return isFinite(v) ? v : null; };
      let ciudad = $("#se-ciudad").value;
      if (ciudad === "__otra") { ciudad = fold($("#se-ciudad2").value).replace(/ /g, ""); if (!/^[A-Z]{2,8}$/.test(ciudad)) { toast("Escribe la clave de la ciudad (solo letras, ej. PUE)"); return; } }
      const d = cleanSite({ esp: $("#se-esp").value, sop: up("sop"), ub: up("ub"), det: up("det"), owner: up("owner"), network: up("network"), ciudad,
        idprov: $("#se-idprov").value.trim(), medidas: $("#se-medidas").value.trim(), lat: n("lat"), lon: n("lon"), activo: true });
      if (!d.ub || !d.sop || !d.owner) { toast("Llena ubicación, venue type y media owner"); return; }
      const igual = [...S.catalogo.entries()].find(([, x]) => x.ciudad === ciudad && fold(x.ub) === fold(d.ub) && fold(x.det) === fold(d.det) && fold(x.sop) === fold(d.sop));
      if (igual && !$("#seSave").dataset.ok) { $("#seSave").dataset.ok = "1"; $("#seSave").textContent = "Dar de alta de todos modos"; toast(`Ya existe uno igual: ${igual[0]}. Presiona otra vez si de verdad es otro.`); return; }
      const [nid] = nextSiteIds(ciudad, 1);
      const data = { ...d, creado: nowIso(), creadoPor: S.auth.uid, origen: "Alta manual" };
      $("#seSave").disabled = true;
      try {
        await S.be.batch([S.ciudadesDoc.has(ciudad) ? { op: "update", path: "catalogo/" + ciudad, fields: [[["sitios", nid], data]] } : { op: "set", path: "catalogo/" + ciudad, data: { sitios: { [nid]: data } } }]);
        toast(`Soporte ${nid} dado de alta`); closeDrawer();
      } catch (e) { console.error(e); $("#seSave").disabled = false; toast("No se pudo guardar. Revisa tus permisos."); }
    };
    return;
  }
  $("#seSave").onclick = async () => {
    const up = (k) => $("#se-" + k).value.trim().toUpperCase();
    const n = (k) => { const v = parseFloat($("#se-" + k).value); return isFinite(v) ? v : null; };
    const next = cleanSite({ ...cur, esp: $("#se-esp").value, sop: up("sop"), ub: up("ub"), det: up("det"), owner: up("owner"), network: up("network"),
      idprov: $("#se-idprov").value.trim(), medidas: $("#se-medidas").value.trim(), lat: n("lat"), lon: n("lon"), activo: $("#se-activo").checked });
    if (!next.ub) { toast("La ubicación no puede quedar vacía"); return; }
    const alias = new Set(cur.alias || []);
    if (next.ub !== cur.ub || next.det !== cur.det) alias.add(cur.ub + (cur.det ? " - " + cur.det : ""));
    next.alias = [...alias];
    const data = { ...next, editadoPor: S.auth.uid, editado: nowIso() };
    $("#seSave").disabled = true;
    try { await S.be.batch([{ op: "update", path: "catalogo/" + cur.ciudad, fields: [[["sitios", id], data]] }]); toast("Soporte actualizado"); closeDrawer(); }
    catch (e) { console.error(e); $("#seSave").disabled = false; toast("No se pudo guardar. Revisa tus permisos."); }
  };
}

export function closeDrawer() { openCid = null; const d = $("#drawer"); d.hidden = true; d.onclick = null; $("#scrim").hidden = true; }
export const drawerOpenWithFocus = () => openCid && $("#drawer").contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName) && document.activeElement.type !== "checkbox";

// ================================================================ AVANCE
function groupBy(rows, fn) { const m = new Map(); for (const r of rows) { const k = fn(r) || "—"; if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; }
function rowbars(groups, byPending, fkey) {
  const arr = [...groups].map(([name, rows]) => ({ name, k: counts(rows) }));
  arr.sort(byPending ? (a, b) => (b.k.total - b.k.Comprobado) - (a.k.total - a.k.Comprobado) || a.name.localeCompare(b.name) : (a, b) => b.k.total - a.k.total);
  return arr.map(({ name, k }) => `<div class="rowbar click" role="button" tabindex="0" data-goto-key="${fkey}" data-goto-val="${esc(name)}" title="Ver en Control"><span class="name" title="${esc(name)}">${esc(name)}</span>${stackBar(k)}<span class="n">${k.Comprobado}/${k.total}</span><span class="pct">${pct(k.pct)}</span></div>`).join("") || `<div class="note">Sin datos.</div>`;
}
export function viewAvance(main) {
  const draw = (keep) => {
    if (!keep) {
      main.innerHTML = `<div class="pagehead"><h1>Avance</h1><span class="note">Da clic en cualquier porcentaje, campaña o fila para ver esos soportes en Control.</span></div>${filtersHTML({ status: false })}<div id="sinFbox"></div><div class="summary" id="sum"></div>
      <div class="legend"><span><b style="background:var(--ok)"></b>Comprobado</span><span><b style="background:var(--warn)"></b>En revisión</span><span><b style="background:var(--bad)"></b>Con observaciones</span><span><b style="background:var(--idle-soft);border:1px solid var(--line)"></b>Pendiente</span></div>
      <div class="cards" id="cards"></div>
      <div class="grid2"><div class="panel"><h3>Por media owner</h3><p class="note" style="margin:-6px 0 10px">Ordenado por pendientes: a quién pedir fotos primero.</p><div id="byOwner"></div></div>
      <div class="panel"><h3>Por ciudad</h3><div id="byCity"></div><h3 style="margin-top:18px">Por tipo de espacio</h3><div id="byEsp"></div><h3 style="margin-top:18px">Por venue type</h3><div id="byVenue"></div></div></div>`;
      bindFilters(main, draw); bindShortcuts(main); bindSinFechas($("#sinFbox"));
    }
    { const open = $("#sinF")?.open; $("#sinFbox").innerHTML = sinFechasHTML(); if (open && $("#sinF")) $("#sinF").open = true; }
    const all = allRows(), rows = filtered(all, { noStatus: true });
    $("#sum").innerHTML = summaryHTML(counts(rows));
    // fotos procesadas: suma de las fotos registradas de cada soporte (PPT o a mano)
    const nFotos = (rs) => rs.reduce((a, r) => a + fotosN(r.st), 0);
    const fmt = (n) => n.toLocaleString("es-MX") + (n === 1 ? " foto" : " fotos");
    { const m = $("#sum .kpi.main"); if (m) m.insertAdjacentHTML("beforeend", `<div class="note fotos-tot">📷 <b>${fmt(nFotos(rows))}</b> procesadas</div>`); }
    $("#cards").innerHTML = periodosPorCarga().map((p) => {
      const rs = rows.filter((r) => r.p.id === p.id); if (!rs.length) return "";
      const k = counts(rs);
      return `<div class="card click" role="button" tabindex="0" data-goto-camp="${esc(p.campana)}" data-goto-per="${esc(p.periodo)}" title="Ver en Control"><div><div class="t">${esc(p.campana)}</div><div class="note">${esc(p.periodo)}${p.fechas ? " · " + esc(p.fechas) : (() => { const r = rangoPeriodo(p); return r ? " · " + fechaCorta(r.ini) + " – " + fechaCorta(r.fin) : ""; })()}</div></div><div class="big">${pct(k.pct)}</div>${stackBar(k)}<div class="note">${k.Comprobado} de ${k.total} comprobados · ${k.Pendiente} pendientes</div><div class="note fotos-tot">📷 <b>${fmt(nFotos(rs))}</b> procesadas</div></div>`;
    }).join("") || `<div class="empty">No hay campañas con estos filtros.</div>`;
    $("#byOwner").innerHTML = rowbars(groupBy(rows, (r) => r.s.owner), true, "owner");
    $("#byCity").innerHTML = rowbars(groupBy(rows, (r) => r.s.ciudad), false, "city");
    $("#byEsp").innerHTML = rowbars(groupBy(rows, (r) => r.s.esp), false, "esp");
    $("#byVenue").innerHTML = rowbars(groupBy(rows, (r) => r.s.sop), false, "q");
  };
  draw(); return draw;
}

// ================================================================ CAMPAÑAS
export function viewCampanas(main) {
  const draw = () => {
    const all = allRows(S.periodos);
    const ap = can("aprobador");
    const camps = S.campanas.filter(enAnio).sort((a, b) => porNombre(a.nombre, b.nombre));
    main.innerHTML = `<div class="pagehead"><h1>Campañas</h1>${can("verificador") ? `<a class="btn primary" href="#carga-campana">Subir campaña nueva</a>` : ""}</div>
    ${camps.length ? "" : `<div class="panel empty">Aún no hay campañas. ${can("verificador") ? `<a href="#carga-campana">Sube la primera</a>.` : ""}</div>`}
    <div class="stack">${camps.map((c) => {
      const pers = S.periodos.filter((p) => p.campanaId === c.id).sort((a, b) => (a.orden || "").localeCompare(b.orden || ""));
      return `<div class="panel"><div class="row" style="justify-content:space-between;align-items:center"><div><h3 style="margin:0">${esc(c.nombre)} ${c.version ? `<span class="pill p-Pendiente" title="Versión">${esc(c.version)}</span>` : ""} ${c.activo === false ? `<span class="pill p-cancelada">Archivada</span>` : ""}</h3><span class="note">${esc(c.cliente || "")} · <span class="mono">${esc(c.id)}</span> · creada ${fecha(c.creado)}</span></div>
        ${ap ? `<div class="row"><button class="btn small" type="button" data-camp-edit="${esc(c.id)}">Editar</button><button class="btn small" type="button" data-camp-dup="${esc(c.id)}">Duplicar</button>${can("admin") ? `<button class="btn small danger" type="button" data-camp-del="${esc(c.id)}">Eliminar</button>` : ""}<button class="btn small" type="button" data-camp-act="${esc(c.id)}">${c.activo === false ? "Reactivar" : "Archivar"}</button></div>` : ""}</div>
        <div class="tablebox" style="margin-top:10px"><table><thead><tr><th>Periodo</th><th>Fechas</th><th>Soportes</th><th>Comprobados</th><th style="min-width:160px">Avance</th><th>Arte</th>${ap ? "<th></th>" : ""}</tr></thead><tbody>
        ${pers.map((p) => { const k = counts(all.filter((r) => r.p.id === p.id)); return `<tr><td><b>${esc(p.periodo)}</b> <span class="mono">${esc(p.id)}</span> ${p.activo === false ? `<span class="pill p-cancelada">Archivado</span>` : ""}</td><td>${esc(p.fechas || "")}</td><td class="num">${k.total}</td><td class="num">${k.Comprobado}</td><td>${stackBar(k)}<span class="note">${pct(k.pct)}</span></td><td><div class="row" style="flex-wrap:nowrap">${(p.refs || []).length ? `<button class="btn small" type="button" data-ref-view="${esc(p.id)}">Ver (${(p.refs || []).length})</button>` : `<span class="note">Sin arte</span>`}${can("verificador") ? `<button class="btn small" type="button" data-ref-edit="${esc(p.id)}">${(p.refs || []).length ? "Cambiar" : "Agregar"}</button>` : ""}</div></td>${ap ? `<td><div class="row" style="flex-wrap:nowrap"><button class="btn small primary" type="button" data-per-edit="${esc(p.id)}">Editar soportes</button><button class="btn small" type="button" data-per-act="${esc(p.id)}">${p.activo === false ? "Reactivar" : "Archivar"}</button></div></td>` : ""}</tr>`; }).join("")}
        </tbody></table></div></div>`;
    }).join("")}</div>`;
    main.onclick = async (e) => {
      const rf = e.target.closest("[data-ref-edit],[data-ref-view]");
      if (rf) { if (rf.dataset.refEdit) openRefsEditor(rf.dataset.refEdit); else openRefsViewer(rf.dataset.refView); return; }
      const du = e.target.closest("[data-camp-dup]"); if (du) { openCampaignDuplicate(du.dataset.campDup); return; }
      const dl = e.target.closest("[data-camp-del]"); if (dl) { openCampaignDelete(dl.dataset.campDel); return; }
      const ed = e.target.closest("[data-per-edit],[data-camp-edit]");
      if (ed) { if (ed.dataset.perEdit) openPeriodEditor(ed.dataset.perEdit); else openCampaignEditor(ed.dataset.campEdit); return; }
      const b = e.target.closest("[data-camp-act],[data-per-act]"); if (!b) return;
      const isCamp = !!b.dataset.campAct, id = b.dataset.campAct || b.dataset.perAct;
      const cur = isCamp ? S.campanas.find((c) => c.id === id) : S.periodos.find((p) => p.id === id);
      try { await S.be.batch([{ op: "update", path: (isCamp ? "campanas/" : "periodos/") + id, fields: [[["activo"], cur.activo === false]] }]); toast(cur.activo === false ? "Reactivado" : "Archivado: ya no aparece en Control ni en Avance"); }
      catch (err) { toast("No se pudo cambiar"); }
    };
  };
  draw(); return draw;
}

// ================================================================ ARTE DE REFERENCIA (links de Google Drive)
// Reconoce los distintos formatos de link de Google Drive / Docs (archivo, carpeta, "open?id=", "uc?id=", /u/0/…)
function driveRef(u) {
  u = String(u || "").trim();
  if (!/google\.com|googleusercontent\.com/i.test(u)) return null;
  let m = u.match(/\/folders\/([\w-]{10,})/);
  if (m) return { tipo: "carpeta", id: m[1] };
  m = u.match(/docs\.google\.com\/(presentation|document|spreadsheets)\/(?:u\/\d+\/)?d\/([\w-]{10,})/);
  if (m) return { tipo: "doc", id: m[2], app: m[1] };
  m = u.match(/\/d\/([\w-]{10,})/) || u.match(/[?&]id=([\w-]{10,})/);
  if (m) return { tipo: "archivo", id: m[1] };
  if (/googleusercontent\.com/i.test(u)) return { tipo: "imagen" };
  return null;
}
export function refPreview(ref) {
  const u = String(ref.url || "").trim(); if (!u) return "";
  const t = esc(ref.titulo || "Arte de referencia");
  const d = driveRef(u);
  if (d && d.tipo === "archivo") return `<iframe class="ref-frame" src="https://drive.google.com/file/d/${esc(d.id)}/preview" allow="autoplay; fullscreen" loading="lazy" title="${t}"></iframe>`;
  if (d && d.tipo === "carpeta") return `<iframe class="ref-frame" src="https://drive.google.com/embeddedfolderview?id=${esc(d.id)}#grid" loading="lazy" title="${t}"></iframe>`;
  if (d && d.tipo === "doc") return `<iframe class="ref-frame" src="https://docs.google.com/${d.app}/d/${esc(d.id)}/preview" loading="lazy" title="${t}"></iframe>`;
  if ((d && d.tipo === "imagen") || /\.(png|jpe?g|gif|webp)(\?|#|$)/i.test(u)) return `<img class="ref-frame" src="${esc(u)}" alt="${t}">`;
  if (/\.(mp4|webm|mov)(\?|#|$)/i.test(u)) return `<video class="ref-frame" src="${esc(u)}" controls preload="metadata"></video>`;
  return `<div class="ref-frame ref-none">No reconozco este link como archivo de Google Drive. Usa en Drive el botón Compartir › Copiar vínculo del archivo (o de la carpeta).</div>`;
}
export function refsBlock(p, compact = false) {
  const refs = (p.refs || []).filter((r) => r && r.url);
  if (!refs.length) return compact ? "" : `<div class="note">Este periodo todavía no tiene arte de referencia.${can("verificador") ? " Agrégalo en Campañas, columna Arte." : ""}</div>`;
  return `<div class="refs">${refs.map((r, i) => `<figure class="ref">${refPreview(r)}<figcaption><span>${esc(r.titulo || "Referencia " + (i + 1))}</span><a href="${esc(r.url)}" target="_blank" rel="noopener">Abrir en Drive</a></figcaption></figure>`).join("")}</div>`;
}
function openRefsViewer(pid) {
  const p = S.periodos.find((x) => x.id === pid); if (!p) return;
  const dr = $("#drawer");
  dr.innerHTML = `<header><div style="flex:1;min-width:0"><div class="mono">${esc(p.id)}</div><h2>Arte de referencia</h2><div class="note">${esc(p.campana)} · ${esc(p.periodo)}</div></div><button class="btn" type="button" id="rvClose">Cerrar</button></header><div class="body">${refsBlock(p)}</div>`;
  dr.hidden = false; $("#scrim").hidden = false; $("#rvClose").onclick = closeDrawer;
}
export function openRefsEditor(pid) {
  const p = S.periodos.find((x) => x.id === pid); if (!p) return;
  const dr = $("#drawer");
  const refs = [0, 1].map((i) => ({ url: "", titulo: "", ...((p.refs || [])[i] || {}) }));
  dr.innerHTML = `<header><div style="flex:1;min-width:0"><div class="mono">${esc(p.id)}</div><h2>Arte de referencia</h2><div class="note">${esc(p.campana)} · ${esc(p.periodo)}${p.fechas ? " · " + esc(p.fechas) : ""}</div></div><button class="btn" type="button" id="reClose">Cerrar</button></header>
  <div class="body">
    <p class="note">Pega el link de Google Drive de la imagen o el video (botón Compartir › Copiar vínculo). El archivo debe estar compartido con Beeyond Media o con cualquier persona que tenga el vínculo.</p>
    ${refs.map((r, i) => `<div class="panel stack" style="padding:12px"><b>Referencia ${i + 1}</b>
      <label class="field"><span>Título (opcional)</span><input type="text" id="re-t${i}" value="${esc(r.titulo)}" placeholder="Ej. Arte horizontal 1920x1080"></label>
      <label class="field"><span>Link de Google Drive</span><input type="url" id="re-u${i}" value="${esc(r.url)}" placeholder="https://drive.google.com/file/d/…/view"></label>
      <div id="re-p${i}">${refPreview(r)}</div></div>`).join("")}
  </div><footer><button class="btn primary" type="button" id="reSave">Guardar referencias</button></footer>`;
  dr.hidden = false; $("#scrim").hidden = false;
  $("#reClose").onclick = closeDrawer;
  [0, 1].forEach((i) => { let t; $("#re-u" + i).oninput = (e) => { clearTimeout(t); t = setTimeout(() => ($("#re-p" + i).innerHTML = refPreview({ url: e.target.value })), 500); }; });
  $("#reSave").onclick = async () => {
    const out = [0, 1].map((i) => ({ url: $("#re-u" + i).value.trim(), titulo: $("#re-t" + i).value.trim() })).filter((r) => r.url);
    if (out.some((r) => !/^https?:\/\//i.test(r.url))) { toast("Revisa los links: deben empezar con https://"); return; }
    try { await S.be.batch([{ op: "update", path: "periodos/" + pid, fields: [[["refs"], out]] }]); toast("Arte de referencia guardado"); closeDrawer(); }
    catch (e) { toast("No se pudo guardar. Revisa tus permisos."); }
  };
}

// ================================================================ EDITAR CAMPAÑA Y PERIODOS
export function openCampaignEditor(cid) {
  const c = S.campanas.find((x) => x.id === cid); if (!c) return;
  const dr = $("#drawer");
  dr.innerHTML = `<header><div style="flex:1"><div class="mono">${esc(cid)}</div><h2>Editar campaña</h2></div><button class="btn" type="button" id="ceClose">Cerrar</button></header>
  <div class="body"><label class="field"><span>Nombre</span><input type="text" id="ce-n" value="${esc(c.nombre)}"></label>
  <label class="field"><span>Cliente</span><input type="text" id="ce-c" value="${esc(c.cliente || "")}"></label>
  <label class="field"><span>Versión</span><input type="text" id="ce-v" value="${esc(c.version || "")}" placeholder="Ej. V2 · 10 nov"></label>
  ${S.periodos.filter((p) => p.campanaId === cid).map((p) => { const r = rangoPeriodo(p) || {}; return `<div class="panel stack" style="padding:10px"><b>${esc(p.periodo)}</b>
    <label class="field"><span>Fechas (como se muestran)</span><input type="text" data-fp="${esc(p.id)}" value="${esc(p.fechas || "")}" placeholder="2 al 12 nov 2026"></label>
    <div class="grid2f"><label class="field"><span>Inicio</span><input type="date" data-fi="${esc(p.id)}" value="${esc(r.ini || "")}"></label><label class="field"><span>Fin</span><input type="date" data-ff="${esc(p.id)}" value="${esc(r.fin || "")}"></label></div>
    <div class="note" data-fn="${esc(p.id)}">${r.ini ? (r.manual ? "Fechas puestas con calendario." : "Leídas del texto; corrígelas si no son correctas.") : "No pude leer el texto: pon inicio y fin para que entre en el filtro de fechas."}</div></div>`; }).join("")}</div>
  <footer><button class="btn primary" type="button" id="ceSave">Guardar</button></footer>`;
  dr.hidden = false; $("#scrim").hidden = false;
  $("#ceClose").onclick = closeDrawer;
  // al cambiar el texto, se vuelven a leer inicio y fin (si no se habían puesto a mano)
  dr.querySelectorAll("[data-fp]").forEach((el) => el.addEventListener("input", () => {
    const id = el.dataset.fp, p = S.periodos.find((x) => x.id === id), r = parseFechas(el.value, p.creado ? new Date(p.creado).getFullYear() : undefined);
    if (r && !dr.querySelector(`[data-fi="${id}"]`).dataset.mano) { dr.querySelector(`[data-fi="${id}"]`).value = r.ini; dr.querySelector(`[data-ff="${id}"]`).value = r.fin; }
  }));
  dr.querySelectorAll("[data-fi],[data-ff]").forEach((el) => el.addEventListener("change", () => { const id = el.dataset.fi || el.dataset.ff; dr.querySelector(`[data-fi="${id}"]`).dataset.mano = "1"; }));
  $("#ceSave").onclick = async () => {
    const nombre = $("#ce-n").value.trim(); if (!nombre) { toast("El nombre no puede quedar vacío"); return; }
    if (S.campanas.some((x) => x.id !== cid && fold(x.nombre) === fold(nombre))) { toast("Ya existe otra campaña con ese nombre"); return; }
    const ops = [{ op: "update", path: "campanas/" + cid, fields: [[["nombre"], nombre], [["cliente"], $("#ce-c").value.trim()], [["version"], $("#ce-v").value.trim()]] }];
    for (const p of S.periodos.filter((x) => x.campanaId === cid)) {
      const txt = $(`[data-fp="${p.id}"]`).value.trim(), ini = $(`[data-fi="${p.id}"]`).value, fin = $(`[data-ff="${p.id}"]`).value;
      if ((ini && !fin) || (!ini && fin)) { toast(`${p.periodo}: pon inicio y fin, o deja los dos vacíos`); return; }
      if (ini && fin && fin < ini) { toast(`${p.periodo}: el fin es antes del inicio`); return; }
      // si coinciden con lo que se lee del texto no se guardan aparte (así siguen al texto si después lo cambias)
      const leido = parseFechas(txt, p.creado ? new Date(p.creado).getFullYear() : undefined);
      const mano = ini && fin && !(leido && leido.ini === ini && leido.fin === fin);
      ops.push({ op: "update", path: "periodos/" + p.id, fields: [[["campana"], nombre], [["fechas"], txt], [["inicio"], mano ? ini : ""], [["fin"], mano ? fin : ""]] });
    }
    try { await S.be.batch(ops); toast("Campaña actualizada"); closeDrawer(); } catch (e) { toast("No se pudo guardar"); }
  };
}

// Eliminar (solo admin): borra la campaña y sus periodos con sus comprobaciones. No se puede deshacer.
export function openCampaignDelete(cid) {
  const c = S.campanas.find((x) => x.id === cid); if (!c || !can("admin")) return;
  const pers = S.periodos.filter((p) => p.campanaId === cid);
  const nSop = pers.reduce((a, p) => a + (p.sitios || []).length, 0);
  const nCom = pers.reduce((a, p) => a + Object.keys(p.estado || {}).length, 0);
  const dr = $("#drawer");
  dr.innerHTML = `<header><div style="flex:1"><div class="mono">${esc(cid)}</div><h2>¿Seguro que quieres eliminar esta campaña?</h2></div><button class="btn" type="button" id="cxClose">Cancelar</button></header>
  <div class="body"><p><b>${esc(c.nombre)}</b>${c.version ? " · " + esc(c.version) : ""}</p>
  <div class="msg err">Se borran ${pers.length} periodo${pers.length === 1 ? "" : "s"} (${pers.map((p) => esc(p.periodo)).join(", ") || "ninguno"}), ${nSop} soportes asignados y ${nCom} registro${nCom === 1 ? "" : "s"} de comprobación. <b>No se puede deshacer.</b></div>
  <div class="note">El inventario y el historial de cargas no se tocan. Si solo quieres que deje de verse en Control y Avance, usa Archivar.</div></div>
  <footer><button class="btn" type="button" id="cxNo">Cancelar</button><button class="btn danger" type="button" id="cxYes">Sí, eliminar</button></footer>`;
  dr.hidden = false; $("#scrim").hidden = false;
  $("#cxClose").onclick = $("#cxNo").onclick = closeDrawer;
  $("#cxYes").onclick = async () => {
    $("#cxYes").disabled = true;
    try {
      await S.be.batch([...pers.map((p) => ({ op: "delete", path: "periodos/" + p.id })), { op: "delete", path: "campanas/" + cid }]);
      if (S.F.camp === c.nombre) { S.F.camp = ""; S.F.per = ""; saveF(); }
      toast(`Campaña "${c.nombre}" eliminada`); closeDrawer();
    } catch (e) { console.error(e); $("#cxYes").disabled = false; toast("No se pudo eliminar. Revisa que las reglas de Firebase estén actualizadas."); }
  };
}

// Duplicar: nueva campaña con los mismos periodos y soportes activos (sin bajas). Fotos, checks y arte empiezan en cero.
export function openCampaignDuplicate(cid) {
  const c = S.campanas.find((x) => x.id === cid); if (!c) return;
  const pers = S.periodos.filter((p) => p.campanaId === cid).sort((a, b) => (a.orden || "").localeCompare(b.orden || ""));
  const activos = (p) => (p.sitios || []).filter((sid) => !(p.bajas || {})[sid]);
  const dr = $("#drawer");
  dr.innerHTML = `<header><div style="flex:1"><div class="mono">Copia de ${esc(cid)}</div><h2>Duplicar campaña</h2></div><button class="btn" type="button" id="cdClose">Cerrar</button></header>
  <div class="body"><div class="note">Se crea una campaña nueva con los mismos periodos y soportes (sin los dados de baja). Las fotos, los checks y el arte de referencia empiezan en cero. Después puedes editar cada periodo.</div>
  <label class="field"><span>Nombre de la campaña nueva</span><input type="text" id="cd-n" value="${esc(c.nombre + " (copia)")}"></label>
  <label class="field"><span>Cliente</span><input type="text" id="cd-c" value="${esc(c.cliente || "")}"></label>
  <label class="field"><span>Versión</span><input type="text" id="cd-v" value="" placeholder="Ej. V2 · 10 nov"></label>
  ${pers.map((p) => `<div class="panel stack" style="padding:10px"><label class="toggle"><input type="checkbox" data-cdp="${esc(p.id)}" checked> <b>${esc(p.periodo)}</b> · ${activos(p).length} soportes</label>
    <label class="field"><span>Fechas · ${esc(p.periodo)}</span><input type="text" data-cdf="${esc(p.id)}" value="${esc(p.fechas || "")}"></label></div>`).join("")}</div>
  <footer><button class="btn primary" type="button" id="cdSave">Crear copia</button></footer>`;
  dr.hidden = false; $("#scrim").hidden = false;
  $("#cdClose").onclick = closeDrawer;
  $("#cdSave").onclick = async () => {
    const nombre = $("#cd-n").value.trim();
    if (!nombre) { toast("Escribe el nombre de la campaña nueva"); return; }
    if (S.campanas.some((x) => fold(x.nombre) === fold(nombre))) { toast("Ya existe una campaña con ese nombre; usa otro"); return; }
    const elegidos = pers.filter((p) => $(`[data-cdp="${p.id}"]`).checked);
    if (!elegidos.length) { toast("Elige al menos un periodo"); return; }
    const max = Math.max(0, ...S.campanas.map((x) => parseInt(String(x.id).replace(/\D/g, ""), 10) || 0));
    const nid = "C" + String(max + 1).padStart(2, "0"), now = nowIso();
    const ops = [{ op: "set", path: "campanas/" + nid, data: { nombre, cliente: $("#cd-c").value.trim(), version: $("#cd-v").value.trim(), activo: true, creado: now, creadoPor: S.auth.uid, duplicadaDe: cid } }];
    for (const p of elegidos) {
      const code = p.id.slice(cid.length + 1);
      ops.push({ op: "set", path: `periodos/${nid}-${code}`, data: { campanaId: nid, campana: nombre, periodo: p.periodo, fechas: $(`[data-cdf="${p.id}"]`).value.trim(),
        sitios: activos(p), estado: {}, refs: [], bajas: {}, activo: true, orden: (p.orden || "").replace(cid, nid) || `${nid}-9`, creado: now, duplicadoDe: p.id } });
    }
    $("#cdSave").disabled = true;
    try { await S.be.batch(ops); toast(`Campaña ${nid} creada`); closeDrawer(); }
    catch (e) { console.error(e); $("#cdSave").disabled = false; toast("No se pudo duplicar. Revisa tus permisos."); }
  };
}

// Sustituir, dar de baja o agregar soportes en un periodo. Las bajas quedan registradas con su motivo.
export function openPeriodEditor(pid, focusSid = "") {
  const dr = $("#drawer");
  let q = "", addQ = "", accion = null; // accion: {tipo:'baja'|'sust', sid}
  if (focusSid) q = focusSid;
  const render = () => {
    const p = S.periodos.find((x) => x.id === pid); if (!p) { closeDrawer(); return; }
    const est = p.estado || {}, bajas = p.bajas || {};
    const lista = (p.sitios || []).filter((sid) => { const s = site(sid) || {}; return matchQuery(q, sid, s.ub, s.sop, s.det, s.owner, s.alias || []); });
    const resultados = (txt, excluir) => !txt.trim() ? [] : [...S.catalogo.entries()].filter(([id, s]) => !excluir.has(id) && s.activo !== false && matchQuery(txt, id, s.ub, s.sop, s.det, s.owner, s.alias || [])).slice(0, 8);
    const enPeriodo = new Set(p.sitios || []);
    const row = (sid) => { const s = site(sid) || { ub: sid }; const st = (est[sid] || {}).estatus || "Pendiente";
      const open = accion && accion.sid === sid;
      return `<div class="pe-row"><div style="min-width:0;flex:1"><b>${esc(s.ub)}</b><span class="sub">${esc(sid)} · ${esc(s.sop || "")} · ${esc(s.owner || "")}</span></div><span class="pill ${pillCls(st)}">${st}</span>
        <div class="row" style="flex-wrap:nowrap"><button class="btn small" type="button" data-sust="${esc(sid)}">Sustituir</button><button class="btn small danger" type="button" data-baja="${esc(sid)}">Dar de baja</button></div>
        ${open ? `<div class="pe-act"><label class="field"><span>Motivo</span><input type="text" id="pe-mot" placeholder="Ej. sitio no disponible, fallas técnicas" value="${esc(accion.motivo || "")}"></label>
          ${accion.tipo === "sust" ? `<label class="field"><span>Buscar el soporte que lo reemplaza</span><input type="search" id="pe-sq" value="${esc(accion.q || "")}" placeholder="Ubicación, owner o ID"></label>
            <div class="pe-res">${resultados(accion.q || "", enPeriodo).map(([id, x]) => `<button class="btn small" type="button" data-con="${esc(id)}">Sustituir por ${esc(id)} · ${esc(x.ub)} · ${esc(x.owner)}</button>`).join("") || `<span class="note">${accion.q ? "Sin resultados. Si el soporte es nuevo, primero dalo de alta en Carga de inventario." : "Escribe para buscar."}</span>`}</div>`
          : `<div class="row"><button class="btn small danger" type="button" data-confirma-baja="${esc(sid)}">Confirmar baja</button><button class="btn small" type="button" data-cancel>Cancelar</button></div>`}</div>` : ""}</div>`; };
    const keepFocus = document.activeElement && dr.contains(document.activeElement) ? { id: document.activeElement.id, pos: document.activeElement.selectionStart } : null;
    dr.innerHTML = `<header><div style="flex:1;min-width:0"><div class="mono">${esc(p.id)}</div><h2>${esc(p.campana)} · ${esc(p.periodo)}</h2><div class="note">${(p.sitios || []).length} soportes${p.fechas ? " · " + esc(p.fechas) : ""}</div></div><button class="btn" type="button" id="peClose">Cerrar</button></header>
    <div class="body">
      <div class="panel" style="padding:12px"><label class="field"><span>Agregar un soporte a este periodo</span><input type="search" id="pe-add" value="${esc(addQ)}" placeholder="Ubicación, owner o ID"></label>
        <div class="pe-res">${resultados(addQ, enPeriodo).map(([id, x]) => `<button class="btn small" type="button" data-add="${esc(id)}">Agregar ${esc(id)} · ${esc(x.ub)} · ${esc(x.owner)}</button>`).join("")}</div></div>
      <label class="field"><span>Soportes del periodo</span><input type="search" id="pe-q" value="${esc(q)}" placeholder="Filtrar por ubicación, owner o ID"></label>
      <div class="pe-list">${lista.map(row).join("") || `<span class="note">Ningún soporte coincide.</span>`}</div>
      ${Object.keys(bajas).length ? `<details class="sec"><summary>Dados de baja (${Object.keys(bajas).length})</summary><div class="in pe-list">${Object.entries(bajas).map(([sid, b]) => { const s = site(sid) || { ub: sid };
        return `<div class="pe-row"><div style="min-width:0;flex:1"><b>${esc(s.ub)}</b><span class="sub">${esc(sid)} · ${fecha(b.fecha)} · ${esc(nombreDe(b.por))}${b.motivo ? " · " + esc(b.motivo) : ""}${b.sustituidoPor ? " · sustituido por " + esc(b.sustituidoPor) : ""}</span></div>${enPeriodo.has(sid) ? "" : `<button class="btn small" type="button" data-react="${esc(sid)}">Reactivar</button>`}</div>`; }).join("")}</div></details>` : ""}
    </div>`;
    dr.hidden = false; $("#scrim").hidden = false;
    if (keepFocus && keepFocus.id && document.getElementById(keepFocus.id)) { const el = document.getElementById(keepFocus.id); el.focus(); try { el.setSelectionRange(keepFocus.pos, keepFocus.pos); } catch (e) {} }
    $("#peClose").onclick = closeDrawer;
    $("#pe-q").oninput = (e) => { q = e.target.value; render(); };
    $("#pe-add").oninput = (e) => { addQ = e.target.value; render(); };
    if ($("#pe-sq")) $("#pe-sq").oninput = (e) => { accion.q = e.target.value; accion.motivo = $("#pe-mot").value; render(); };
    if ($("#pe-mot")) $("#pe-mot").oninput = (e) => { accion.motivo = e.target.value; };
  };
  const write = async (fields, msg) => {
    try { await S.be.batch([{ op: "update", path: "periodos/" + pid, fields }]); toast(msg); accion = null; render(); }
    catch (e) { console.error(e); toast("No se pudo guardar. Revisa tus permisos."); }
  };
  dr.onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const p = S.periodos.find((x) => x.id === pid); const sitios = [...(p.sitios || [])];
    const motivo = () => ($("#pe-mot") ? $("#pe-mot").value.trim() : "");
    if (b.dataset.baja) { accion = { tipo: "baja", sid: b.dataset.baja }; render(); }
    else if (b.dataset.sust) { accion = { tipo: "sust", sid: b.dataset.sust, q: "" }; render(); }
    else if (b.dataset.cancel !== undefined) { accion = null; render(); }
    else if (b.dataset.confirmaBaja) {
      const sid = b.dataset.confirmaBaja;
      write([[["sitios"], sitios.filter((x) => x !== sid)], [["bajas", sid], { fecha: nowIso(), por: S.auth.uid, motivo: motivo() }]], "Soporte dado de baja del periodo");
    } else if (b.dataset.con) {
      const old = accion.sid, nu = b.dataset.con;
      const i = sitios.indexOf(old); if (i >= 0) sitios[i] = nu; else sitios.push(nu);
      const f = [[["sitios"], sitios], [["bajas", old], { fecha: nowIso(), por: S.auth.uid, motivo: motivo(), sustituidoPor: nu }]];
      if ((p.bajas || {})[nu]) f.push([["bajas", nu], S.be.DEL]);
      write(f, `Sustituido por ${nu}`);
    } else if (b.dataset.add || b.dataset.react) {
      const sid = b.dataset.add || b.dataset.react;
      if (!sitios.includes(sid)) sitios.push(sid);
      const f = [[["sitios"], sitios]]; if ((p.bajas || {})[sid]) f.push([["bajas", sid], S.be.DEL]);
      addQ = ""; write(f, b.dataset.react ? "Soporte reactivado" : "Soporte agregado al periodo");
    }
  };
  render();
}

// ================================================================ INVENTARIO
let invShown = 200;
export function viewInventario(main) {
  let q = "", city = "", soloActivos = true;
  const nPer = new Map(); for (const p of S.periodos) for (const s of p.sitios || []) nPer.set(s, (nPer.get(s) || 0) + 1);
  const draw = (keep) => {
    const list = [...S.catalogo.entries()].map(([id, s]) => ({ id, ...s }))
      .filter((s) => (!soloActivos || s.activo !== false) && (!city || s.ciudad === city) && matchQuery(q, s.id, s.ub, s.sop, s.det, s.owner, s.idprov, s.alias || []))
      .sort((a, b) => a.id.localeCompare(b.id));
    if (!keep) {
      main.innerHTML = `<div class="pagehead"><h1>Inventario de soportes</h1>${can("aprobador") ? `<button class="btn primary" type="button" id="invNew">+ Nuevo soporte</button>` : ""}<button class="btn" type="button" id="invExp">Descargar inventario (Excel)</button>${can("verificador") ? `<a class="btn" href="#carga-inventario">Cargar cambios de inventario</a>` : ""}</div>
      <div class="toolbar"><label class="grow">Buscar<input type="search" id="iq" placeholder="ID, ubicación, owner o nombre original"></label><label>Ciudad<select id="ic">${opt("", "Todas")}${[...new Set([...S.catalogo.values()].map((s) => s.ciudad))].filter(Boolean).sort().map((c) => opt(c)).join("")}</select></label>
      <label class="toggle" style="flex:0 0 auto;text-transform:none;letter-spacing:0;font-size:13px;color:var(--fg)"><input type="checkbox" id="ia" checked> Solo activos</label></div>
      <p class="note" id="icount"></p>${can("aprobador") ? `<p class="note">Da clic en un soporte para corregir su nombre u otros datos.</p>` : ""}<div class="tablebox"><table><thead><tr><th>ID</th><th>Espacio</th><th>Venue type</th><th>Ubicación</th><th>Ciudad</th><th>Owner</th><th class="hide-sm">Medidas</th><th class="hide-sm">Campañas</th><th>Mapa</th></tr></thead><tbody id="irows"></tbody></table>
      <div class="empty" id="iempty" hidden></div><div class="more" id="imore" hidden><button class="btn" type="button" id="imoreb">Mostrar más</button></div></div>`;
      $("#iq").oninput = (e) => { q = e.target.value; invShown = 200; draw(true); };
      if ($("#invNew")) $("#invNew").onclick = () => openSiteEditor(null);
      $("#ic").onchange = (e) => { city = e.target.value; invShown = 200; draw(true); };
      $("#ia").onchange = (e) => { soloActivos = e.target.checked; draw(true); };
      $("#invExp").onclick = exportInventario;
      $("#imoreb").onclick = () => { invShown += 400; draw(true); };
      $("#irows").onclick = (e) => { if (e.target.closest("a")) return; const tr = e.target.closest("tr[data-sid]"); if (tr) openSiteEditor(tr.dataset.sid); };
    }
    $("#icount").textContent = `${list.length} soportes`;
    $("#irows").innerHTML = list.slice(0, invShown).map((s) => `<tr class="click" data-sid="${esc(s.id)}" title="${can("aprobador") ? "Editar soporte" : "Ver soporte"}"><td class="mono">${esc(s.id)}</td><td>${esc(s.esp)}</td><td>${esc(s.sop)}</td><td class="ub">${esc(s.ub)}${s.det ? `<small>${esc(s.det)}</small>` : ""}${s.activo === false ? ` <span class="pill p-cancelada">Inactivo</span>` : ""}</td><td>${esc(s.ciudad)}</td><td>${esc(s.owner)}</td><td class="hide-sm">${esc(s.medidas || "")}</td><td class="hide-sm num">${nPer.get(s.id) || 0}</td><td>${s.lat != null ? `<a href="https://www.google.com/maps?q=${s.lat},${s.lon}" target="_blank" rel="noopener">Maps</a>` : "—"}</td></tr>`).join("");
    $("#iempty").hidden = list.length > 0;
    $("#iempty").textContent = S.catalogo.size ? "Ningún soporte coincide." : "El inventario está vacío. Un aprobador o administrador debe hacer la primera carga de inventario.";
    $("#imore").hidden = list.length <= invShown;
  };
  draw(); return draw;
}
export function inventarioRows() {
  return [...S.catalogo.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([id, s]) => ({
    "ID ANTERIOR": "", "ID": id, "TIPO DE ESPACIO": s.esp, "VENUE TYPE": s.sop, "UBICACIÓN": s.ub, "DETALLE / POSICIÓN": s.det || "",
    "CIUDAD": s.ciudad, "NETWORK": s.network || "", "MEDIA OWNER": s.owner, "ID PROVEEDOR": s.idprov || "", "MEDIDAS": s.medidas || "",
    "LAT": s.lat, "LONG": s.lon, "ACTIVO": s.activo === false ? "No" : "Sí", "NOMBRE(S) ORIGINAL(ES)": (s.alias || []).join(" || ") }));
}
function exportInventario() {
  const rows = inventarioRows();
  if (!rows.length) rows.push({ "ID ANTERIOR": "", "ID": "BYM-CDMX-0001", "TIPO DE ESPACIO": "CALLE", "VENUE TYPE": "CARTELERA DIGITAL", "UBICACIÓN": "EJEMPLO: AV. INSURGENTES SUR 1000", "DETALLE / POSICIÓN": "", "CIUDAD": "CDMX", "NETWORK": "OUTDOOR", "MEDIA OWNER": "EJEMPLO", "ID PROVEEDOR": "", "MEDIDAS": "1920x1080", "LAT": 19.39, "LONG": -99.17, "ACTIVO": "Sí", "NOMBRE(S) ORIGINAL(ES)": "" });
  downloadXlsx(`Inventario_Beeyond_${new Date().toISOString().slice(0, 10)}.xlsx`, [["Inventario", rows]]);
}

// ================================================================ USUARIOS
export function viewUsuarios(main) {
  const table = () => {
    const users = [...S.users.entries()].sort((a, b) => (a[1].nombre || "").localeCompare(b[1].nombre || ""));
    $("#uTable").innerHTML = `<table><thead><tr><th>Nombre</th><th>Correo</th><th>Rol</th><th>Activo</th><th></th></tr></thead><tbody>
    ${users.map(([uid, u]) => { const self = uid === S.auth.uid; return `<tr><td><b>${esc(u.nombre || "")}</b>${self ? ` <span class="note">(tú)</span>` : ""}</td><td>${esc(u.email)}</td>
      <td><select data-rol="${esc(uid)}" ${self ? "disabled" : ""}>${Object.entries(ROLES).map(([k, v]) => opt(k, v, u.rol === k)).join("")}</select></td>
      <td><label class="toggle" style="padding:4px 8px"><input type="checkbox" data-act="${esc(uid)}" ${u.activo ? "checked" : ""} ${self ? "disabled" : ""}> ${u.activo ? "Activo" : "Inactivo"}</label></td>
      <td><button class="btn small" type="button" data-reset="${esc(u.email)}">Enviar correo para cambiar contraseña</button></td></tr>`; }).join("")}
    </tbody></table>`;
  };
  const draw = () => {
    main.innerHTML = `<div class="pagehead"><h1>Usuarios</h1></div>
    <div class="grid2" style="margin-top:0"><form class="panel stack" id="newUser" autocomplete="off">
      <h3>Agregar usuario</h3>
      <div class="grid2f"><label class="field"><span>Nombre</span><input type="text" id="nuName" required></label>
      <label class="field"><span>Correo</span><input type="email" id="nuEmail" required placeholder="nombre@${esc(DOMINIO)}"></label></div>
      <div class="grid2f"><label class="field"><span>Rol</span><select id="nuRol">${Object.entries(ROLES).map(([k, v]) => opt(k, v, k === "verificador")).join("")}</select></label>
      <label class="field"><span>Contraseña temporal</span><input type="text" id="nuPw" required minlength="8"></label></div>
      <p class="note">Comparte la contraseña temporal con la persona. Después puede cambiarla con "Olvidé mi contraseña" en la pantalla de inicio.</p>
      <div><button class="btn primary" type="submit">Crear usuario</button></div><div id="nuMsg" hidden></div></form>
      <div class="panel"><h3>Qué puede hacer cada rol</h3><dl class="meta">
        <dt><b>Consulta</b></dt><dd>Ve el control, el avance, las campañas y el inventario, y exporta a Excel.</dd>
        <dt><b>Verificador</b></dt><dd>Lo anterior, más marcar comprobaciones y cargar campañas e inventario por Excel (sin aprobación; queda registrado quién lo hizo).</dd>
        <dt><b>Aprobador</b></dt><dd>Lo anterior, más aprobar o rechazar cargas de otras personas y archivar campañas.</dd>
        <dt><b>Administrador</b></dt><dd>Todo, más dar de alta usuarios y cambiar roles. Puede aprobar sus propias cargas.</dd></dl></div></div>
    <div class="tablebox" style="margin-top:14px" id="uTable"></div>`;
    table();
    $("#nuPw").value = Math.random().toString(36).slice(2, 8) + "Bym" + Math.floor(Math.random() * 90 + 10);
    $("#newUser").onsubmit = async (e) => {
      e.preventDefault(); const m = $("#nuMsg"); m.hidden = false;
      const email = $("#nuEmail").value.trim().toLowerCase(), nombre = $("#nuName").value.trim(), rol = $("#nuRol").value, pw = $("#nuPw").value;
      if (!email.endsWith("@" + DOMINIO)) { m.className = "msg err"; m.textContent = `Solo se pueden dar de alta correos @${DOMINIO}.`; return; }
      m.className = "msg warn"; m.textContent = "Creando…";
      try {
        const uid = await S.be.createUser(email, pw);
        await S.be.batch([{ op: "set", path: "users/" + uid, data: { email, nombre, rol, activo: true, creado: nowIso(), creadoPor: S.auth.uid } }]);
        m.className = "msg ok"; m.textContent = `Listo: ${nombre} puede entrar con ${email} y la contraseña ${pw}`;
      } catch (err) {
        m.className = "msg err";
        m.textContent = err.code === "auth/email-already-in-use" ? "Ese correo ya tiene cuenta. Si no aparece en la lista, pide ayuda al administrador de Firebase." : err.code === "auth/weak-password" ? "La contraseña debe tener al menos 6 caracteres." : "No se pudo crear el usuario.";
      }
    };
    main.onchange = async (e) => {
      const r = e.target.closest("[data-rol]"), a = e.target.closest("[data-act]");
      try {
        if (r) { await S.be.batch([{ op: "update", path: "users/" + r.dataset.rol, fields: [[["rol"], r.value]] }]); toast("Rol actualizado"); }
        if (a) { await S.be.batch([{ op: "update", path: "users/" + a.dataset.act, fields: [[["activo"], a.checked]] }]); toast(a.checked ? "Usuario activado" : "Usuario desactivado: ya no puede entrar"); }
      } catch (err) { toast("No se pudo guardar"); }
    };
    main.onclick = async (e) => {
      const b = e.target.closest("[data-reset]"); if (!b) return;
      try { await S.be.resetPassword(b.dataset.reset); toast("Correo enviado a " + b.dataset.reset); } catch (err) { toast("No se pudo enviar el correo"); }
    };
  };
  draw(); return () => table();
}
