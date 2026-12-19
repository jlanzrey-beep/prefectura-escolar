const app = document.querySelector("#app");
const state = {
  token: localStorage.peToken || "",
  user: JSON.parse(localStorage.peUser || "null"),
  students: [],
  groups: [],
  page: "inicio",
  pendingQr: new URLSearchParams(location.search).get("qr") || "",
  offline: !navigator.onLine,
  selectedStudent: null,
};
const database = await new Promise((ok, no) => {
  const r = indexedDB.open("prefectura-escolar", 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore("reports", { keyPath: "clientOperationId" });
    r.result.createObjectStore("students", { keyPath: "key" });
  };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
const q = (s) => document.querySelector(s);
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (x) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        x
      ],
  );
const uid = () => crypto.randomUUID();
const store = (name, mode = "readonly") =>
  database.transaction(name, mode).objectStore(name);
const req = (r) =>
  new Promise((ok, no) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
const all = (name) => req(store(name).getAll());
const put = (name, value) => req(store(name, "readwrite").put(value));
const remove = (name, key) => req(store(name, "readwrite").delete(key));
async function api(url, options = {}) {
  if (!navigator.onLine) throw new Error("Sin conexión");
  const response = await fetch(url, {
    ...options,
    headers: {
      ...options.headers,
      "Content-Type": "application/json",
      Authorization: `Bearer ${state.token}`,
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(body.error || "No se pudo completar la operación.");
  return body;
}
async function apiFile(url, form) {
  if (!navigator.onLine) throw new Error("Sin conexión");
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${state.token}` },
    body: form,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(body.error || "No se pudo importar el archivo.");
  return body;
}
function nav() {
  const items = [
    ["inicio", "🏠", "Inicio"],
    ["grupos", "👥", "Grupos"],
    ["escanear", "📷", "Escanear QR"],
    ["alumnos", "🎓", "Alumnos"],
    ["reportes", "📋", "Reportes"],
    ["papelera", "🗑️", "Papelera"],
  ];
  if (state.user?.role === "admin")
    items.push(["prefectos", "🛡️", "Prefectos"]);
  return items
    .map(
      ([id, icon, label]) =>
        `<button data-page="${id}" class="${state.page === id ? "active" : ""}"><span class="nav-emoji">${icon}</span>${label}</button>`,
    )
    .join("");
}
function layout(content) {
  return `<header class="neso-header"><div class="mark neso-mark">✓</div><div class="brand-copy"><strong>Prefectura Escolar</strong><small>NESO · Aplicaciones y plataformas digitales</small><em>${state.user?.name || ""} · ${state.offline ? "Sin conexión" : "En línea"}</em></div><button id="logout" class="ghost">Salir</button></header><section class="shell"><nav>${nav()}</nav><article class="content">${content}</article></section>`;
}
function login(message = "") {
  app.innerHTML = `<section class="login"><form id="login" class="card"><div class="brand"><div class="mark">✓</div><div><h1>Prefectura Escolar</h1><p>Control interno de una institución</p></div></div><label>Correo<input name="email" type="email" required autocomplete="email"></label><label>Contraseña <button type="button" class="ghost" id="show-login">Ver</button><input name="password" type="password" required autocomplete="current-password"></label><p class="error">${esc(message)}</p><button>Ingresar</button></form></section>`;
  q("#show-login").onclick = () => {
    const p = q("[name=password]");
    p.type = p.type === "password" ? "text" : "password";
    q("#show-login").textContent = p.type === "password" ? "Ver" : "Ocultar";
  };
  q("#login").onsubmit = async (e) => {
    e.preventDefault();
    try {
      const data = Object.fromEntries(new FormData(e.target));
      const r = await api("/api/login", {
        method: "POST",
        body: JSON.stringify(data),
      });
      state.token = r.token;
      state.user = r.user;
      localStorage.peToken = r.token;
      localStorage.peUser = JSON.stringify(r.user);
      await load();
      if (state.pendingQr) {
        await fromQr(state.pendingQr);
        return;
      }
      render();
    } catch (error) {
      q(".error").textContent = error.message;
    }
  };
}
async function load() {
  try {
    [state.students, state.groups] = await Promise.all([
      api("/api/students"),
      api("/api/groups"),
    ]);
    await put("students", { key: "cache", value: state.students });
    state.offline = false;
  } catch (_) {
    state.offline = true;
    state.students = (await req(store("students").get("cache")))?.value || [];
    state.groups = [];
  }
}
function counts() {
  const alert = state.students.filter((s) => s.alert_color !== "verde").length;
  return `<div class="stats"><div class="card"><small>Estudiantes</small><b>${state.students.length} / 1,000</b></div><div class="card"><small>Grupos</small><b>${state.groups.length || new Set(state.students.map((s) => s.grade + " " + s.group_name)).size}</b></div><div class="card"><small>Con seguimiento</small><b>${alert}</b></div></div>`;
}
function start() {
  return `${counts()}<div class="card"><h2>Jornada escolar</h2><p>Los QR abren el expediente correcto desde cualquier teléfono de prefectura. Si el equipo no tiene sesión, solicita las credenciales antes de mostrar información.</p><button data-page="escanear">Escanear un QR</button></div>`;
}
function groupPage() {
  const groups = state.groups.length
    ? state.groups
    : [...new Set(state.students.map((s) => s.grade + " " + s.group_name))].map(
        (name) => ({
          name,
          student_count: state.students.filter(
            (s) => `${s.grade} ${s.group_name}` === name,
          ).length,
        }),
      );
  return `<div class="toolbar"><h2>Grupos</h2><span>${state.user.role === "admin" ? '<a class="backup" href="/api/import/template" download>Formato de alumnos</a> <button class="ghost" id="import-from-groups">Importar alumnos</button> <a class="backup" href="/api/records/template" download>Plantilla de expedientes</a> <button class="ghost" id="import-records">Importar expedientes</button> ' : ""}<button data-page="alumnos">Ver alumnado</button></span></div><p class="hint">Cada grupo incluye acciones compactas para sus QR y para trasladar expedientes con reportes al siguiente ciclo.</p><div class="group-grid">${groups.map((g) => `<button class="group-card" data-group="${esc(g.name)}"><strong>${esc(g.name)}</strong><span>${g.student_count} estudiantes</span></button>`).join("") || "<p>Sin grupos registrados.</p>"}</div>`;
}
function studentDetailPage() {
  const s = state.selectedStudent;
  if (!s) return "<p>No se encontró el expediente.</p>";
  const reports =
    (s.reports || [])
      .map((r) => {
        const canDelete =
          state.user?.role === "admin" || r.author_id === state.user?.id;
        return `<article class="report-item"><span class="report-dot"></span><div><b>${esc(r.type)}</b><small>${new Date(r.created_at).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" })}</small><em>Registró: ${esc(r.author_name)}</em>${canDelete ? `<button class="report-delete" data-report-delete="${r.id}">Retirar</button>` : ""}</div></article>`;
      })
      .join("") || '<p class="empty-state">Sin reportes registrados.</p>';
  const contacts =
    (s.tutor_phones || [])
      .map(
        (n, i) =>
          `<div class="contact-entry"><b>Teléfono ${i + 1}</b><span>${esc(n)}</span><a class="whatsapp-button" target="_blank" rel="noopener" href="https://wa.me/${String(n).replace(/[^0-9]/g, "")}">💬 Abrir WhatsApp</a></div>`,
      )
      .join("") ||
    '<p class="empty-state">No hay teléfonos de tutor registrados.</p>';
  return `<section class="student-record"><div class="student-heading"><div><p class="eyebrow">Expediente del alumno</p><h2>${esc(s.full_name)}</h2></div>${alertTag(s)}</div><div class="record-grid"><div class="record-column"><section class="record-card"><h3>👤 Información personal</h3><div class="personal-grid"><div><p><b>Nombre:</b> ${esc(s.full_name)}</p><p><b>Grado y grupo:</b> ${esc(s.grade)} ${esc(s.group_name)}</p><p><b>Edad:</b> ${esc(s.age)} años</p><p><b>Nivel educativo:</b> ${esc(s.educational_level || "Secundaria")}</p><p><b>Turno:</b> ${esc(s.shift || "Matutino")}</p><p><b>Docente asesor:</b> ${esc(s.advisor_name)}</p><p><b>Tipo de sangre:</b> ${esc(s.blood_type)}</p></div><div class="qr-preview"><a target="_blank" href="/api/students/${s.id}/qr.svg"><img src="/api/students/${s.id}/qr.svg" alt="QR de ${esc(s.full_name)}"><small>Ver QR</small></a><button class="ghost qr-word" id="student-qr-word">Word</button></div></div></section><section class="record-card"><h3>💬 Contacto de tutor</h3><p class="contact-note">Los números visibles permiten confirmar el contacto antes de abrir WhatsApp.</p><div class="contact-list">${contacts}</div></section></div><section class="record-card report-history"><h3>📋 Historial de reportes</h3><div class="report-list">${reports}</div><button id="new-report" class="report-action">＋ Registrar reporte</button><section class="export-panel"><h4>Exportar historial</h4><p>Selecciona manualmente el periodo que deseas incluir.</p><div class="export-fields"><label>Desde<input id="export-from" type="date" required></label><label>Hasta<input id="export-to" type="date" required></label><label>Formato<select id="export-format"><option value="pdf">PDF</option><option value="word">Word</option><option value="excel">Excel</option></select></label></div><button id="export-history" class="ghost">Descargar historial</button> <button id="export-record" class="ghost">Exportar expediente compatible</button></section></section></div></section>`;
}
function alertTag(s) {
  return `<span class="alert ${s.alert_color}">${s.report_count || 0} reportes</span>`;
}
function studentRows(list = state.students) {
  return `<table><thead><tr><th>Grupo</th><th>Estudiante</th><th>Seguimiento</th><th></th></tr></thead><tbody>${list.map((s) => `<tr><td>${esc(s.grade)} ${esc(s.group_name)}</td><td>${esc(s.full_name)}</td><td>${alertTag(s)}</td><td><button class="ghost" data-student="${s.id}">Abrir</button></td></tr>`).join("") || '<tr><td colspan="4">No hay estudiantes.</td></tr>'}</tbody></table>`;
}
function studentsPage() {
  return `<div class="toolbar"><h2>Expedientes</h2>${state.user.role === "admin" ? '<span><a class="backup" href="/api/import/template" download>Descargar formato</a> <button class="ghost" id="import-students">Importar</button> <a class="backup" href="/api/backup/students" download>Respaldo</a> <button id="new-student">Registrar estudiante</button></span>' : ""}</div><p class="hint">Excel: una hoja por grupo, con columna <b>Nombre completo</b> o <b>Nombre</b>. También acepta respaldos <b>.aulaqr</b> y conserva sus QR existentes.</p><label>Buscar nombre o QR<input id="search" placeholder="Escribe o escanea el QR"></label><div id="rows">${studentRows()}</div>`;
}
function reportsPage() {
  const list = state.students
    .filter((s) => s.report_count > 0)
    .sort((a, b) => b.report_count - a.report_count);
  return `<h2>Seguimiento de reportes</h2><p>Amarillo: 1–2 · Naranja: 3–4 · Rojo: 5 o más.</p>${studentRows(list)}`;
}
function scanPage() {
  return `<h2>Escanear QR</h2><p>Permite el uso de la cámara. Si tu navegador no ofrece lectura QR, escribe la clave del estudiante.</p><video id="camera" autoplay playsinline></video><div class="toolbar"><button id="camera-start">Abrir cámara</button><button class="ghost" id="camera-stop">Cerrar cámara</button></div><label>Clave QR<input id="qr-input" placeholder="Pega o escribe el QR"></label><button id="qr-open">Abrir expediente</button><p id="scan-message" class="error"></p>`;
}
function prefectsPage() {
  return `<div class="toolbar"><h2>Prefectos activos</h2><button id="new-prefect">Registrar prefecto</button></div><p>Máximo 10 prefectos activos.</p><div id="prefect-list">Cargando…</div>`;
}
function trashPage() {
  return `${state.user?.role === "admin" ? '<h2>Papelera</h2><h3>Papelera de grupos</h3><p class="hint">Restaurar devuelve los expedientes y QR. Eliminar permanentemente borra grupo, expedientes y reportes.</p><div id="trash-list">Cargando…</div>' : ""}<h3>Reportes retirados</h3><p class="hint">Los prefectos sólo ven y restauran sus propios reportes. El administrador puede gestionar todos.</p><div id="report-trash-list">Cargando…</div>`;
}
function render() {
  if (!state.token) return login();
  let body =
    state.page === "inicio"
      ? start()
      : state.page === "grupos"
        ? groupPage()
        : state.page === "escanear"
          ? scanPage()
          : state.page === "alumnos"
            ? studentsPage()
            : state.page === "reportes"
              ? reportsPage()
              : state.page === "prefectos"
                ? prefectsPage()
                : state.page === "expediente"
                  ? studentDetailPage()
                  : trashPage();
  app.innerHTML = layout(body);
  if (state.page !== "inicio") {
    const back = document.createElement("button");
    back.className = "ghost";
    back.textContent = "← Regresar";
    back.onclick = () => {
      state.page = state.previous || "inicio";
      render();
    };
    q(".content").prepend(back);
  }
  bind();
}
function popup(title, body, onSave) {
  const box = document.createElement("div");
  box.className = "modal";
  box.innerHTML = `<form class="card"><h2>${title}</h2>${body}<p class="error"></p><button type="button" class="ghost modal-cancel">Cancelar</button> <button>Guardar</button></form>`;
  document.body.append(box);
  box.querySelector(".modal-cancel").onclick = () => box.remove();
  box.addEventListener("click", (e) => {
    if (e.target === box) box.remove();
  });
  box.querySelectorAll("[data-toggle-password]").forEach(
    (b) =>
      (b.onclick = () => {
        const p = b.parentElement.querySelector(
          "input[type=password],input[type=text]",
        );
        p.type = p.type === "password" ? "text" : "password";
        b.textContent = p.type === "password" ? "Ver" : "Ocultar";
      }),
  );
  box.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    try {
      await onSave(Object.fromEntries(new FormData(e.target)));
      box.remove();
      await load();
      render();
    } catch (error) {
      box.querySelector(".error").textContent = error.message;
    }
  };
}
function studentForm(s = {}) {
  const phones = Array.isArray(s.tutor_phones) ? s.tutor_phones : [];
  popup(
    s.id ? "Editar estudiante" : "Registrar estudiante",
    `<label>QR / identificador<input name="qrId" required value="${esc(s.qr_id || "")}"></label><label>Nombre completo<input name="fullName" required value="${esc(s.full_name || "")}"></label><div class="two"><label>Grado<input name="grade" required value="${esc(s.grade || "")}"></label><label>Grupo<input name="groupName" required value="${esc(s.group_name || "")}"></label></div><div class="two"><label>Edad<input name="age" type="number" min="3" max="30" required value="${esc(s.age || "")}"></label><label>Tipo de sangre<input name="bloodType" required value="${esc(s.blood_type || "")}"></label></div><div class="two"><label>Nivel educativo<input name="educationalLevel" required value="${esc(s.educational_level || "Secundaria")}"></label><label>Turno<input name="shift" required value="${esc(s.shift || "Matutino")}"></label></div><label>Docente asesor<input name="advisorName" required value="${esc(s.advisor_name || "")}"></label><label>Números del tutor (1 a 5, separados por coma)<input name="phones" required value="${esc(phones.join(", "))}"></label>`,
    async (data) => {
      data.tutorPhones = data.phones.split(",").map((x) => x.trim());
      await api(s.id ? `/api/students/${s.id}` : "/api/students", {
        method: s.id ? "PUT" : "POST",
        body: JSON.stringify(data),
      });
    },
  );
}
function importForm() {
  popup(
    "Importar Excel o AULA QR",
    `<p>Cada hoja válida de Excel crea o actualiza un grupo según <b>Grado</b> y <b>Grupo</b>; también puede obtenerlos del nombre de hoja, por ejemplo <b>1 A</b>. La hoja debe incluir <b>Nombre completo</b> o <b>Nombre</b>.</p><p>Para QR ya impresos de AULA QR, selecciona su respaldo <b>.aulaqr</b>.</p><label>Archivo <input name="file" type="file" accept=".xlsx,.xls,.aulaqr,.json" required></label>`,
    async () => {
      const file = document.querySelector(".modal input[type=file]").files[0];
      const form = new FormData();
      form.append("file", file);
      const result = await apiFile("/api/import/students", form);
      alert(
        `Importación terminada: ${result.inserted} nuevos, ${result.updated} actualizados. ${result.missingContacts} requieren teléfono de tutor.`,
      );
    },
  );
}
function recordImportForm() {
  popup(
    "Importar expedientes y reportes",
    `<p>Usa la plantilla de expedientes o un archivo exportado desde esta plataforma. Se conserva el QR; grado y grupo se actualizan para el nuevo ciclo. Los reportes que ya se hayan importado no se duplican.</p><label>Archivo <input name="file" type="file" accept=".xlsx,.xls" required></label>`,
    async () => {
      const file = document.querySelector(".modal input[type=file]").files[0];
      const form = new FormData();
      form.append("file", file);
      const result = await apiFile("/api/import/records", form);
      alert(
        `Importación terminada: ${result.inserted} nuevos, ${result.updated} actualizados; ${result.reportsImported} reportes importados y ${result.reportsSkipped} omitidos por estar repetidos.`,
      );
    },
  );
}
async function openStudent(id) {
  try {
    state.selectedStudent = await api(`/api/students/${id}`);
    state.previous = state.page;
    state.page = "expediente";
    render();
  } catch (error) {
    alert(error.message);
  }
}
async function fromQr(raw) {
  try {
    let code = raw;
    try {
      const u = new URL(raw);
      code = u.searchParams.get("qr") || raw;
    } catch (_) {}
    const s = await api(`/api/qr/${encodeURIComponent(code)}`);
    state.pendingQr = "";
    history.replaceState({}, "", location.pathname);
    await openStudent(s.id);
  } catch (error) {
    state.page = "escanear";
    render();
    q("#scan-message").textContent = error.message;
  }
}
async function queueReport(report) {
  const item = { ...report, clientOperationId: uid() };
  await put("reports", item);
  await syncReports();
}
async function syncReports() {
  for (const item of await all("reports")) {
    try {
      await api("/api/reports", { method: "POST", body: JSON.stringify(item) });
      await remove("reports", item.clientOperationId);
    } catch (_) {
      state.offline = true;
      return;
    }
  }
  state.offline = false;
}
async function loadTrash() {
  try {
    const calls = [api("/api/reports/trash")];
    if (state.user?.role === "admin") calls.unshift(api("/api/trash/groups"));
    const results = await Promise.all(calls),
      reports = results.pop(),
      list = results[0] || [],
      box = q("#trash-list"),
      reportBox = q("#report-trash-list");
    if (box) {
      box.innerHTML = list.length
        ? list
            .map(
              (g) =>
                "<p><b>" +
                esc(g.grade) +
                " " +
                esc(g.group_name) +
                "</b> · " +
                g.student_count +
                ' expedientes <button class="ghost" data-restore="' +
                g.id +
                '">Restaurar</button> <button class="ghost" data-permanent="' +
                g.id +
                '">Eliminar permanente</button></p>',
            )
            .join("")
        : "<p>La papelera de grupos está vacía.</p>";
      document.querySelectorAll("[data-restore]").forEach(
        (b) =>
          (b.onclick = async () => {
            await api("/api/trash/groups/" + b.dataset.restore + "/restore", {
              method: "POST",
            });
            await load();
            render();
          }),
      );
      document.querySelectorAll("[data-permanent]").forEach(
        (b) =>
          (b.onclick = async () => {
            if (
              !confirm(
                "Esta acción elimina permanentemente el grupo, expedientes y reportes. ¿Continuar?",
              )
            )
              return;
            await api("/api/trash/groups/" + b.dataset.permanent, {
              method: "DELETE",
            });
            loadTrash();
          }),
      );
    }
    reportBox.innerHTML = reports.length
      ? reports
          .map(
            (r) =>
              `<article class="trash-report"><b>${esc(r.full_name)}</b><span>${esc(r.type)}</span><small>${new Date(r.created_at).toLocaleString("es-MX")} · ${esc(r.author_name)}</small><div><button class="ghost" data-report-restore="${r.id}">Restaurar</button> <button class="ghost" data-report-permanent="${r.id}">Eliminar permanente</button></div></article>`,
          )
          .join("")
      : "<p>La papelera de reportes está vacía.</p>";
    document.querySelectorAll("[data-report-restore]").forEach(
      (b) =>
        (b.onclick = async () => {
          await api("/api/reports/" + b.dataset.reportRestore + "/restore", {
            method: "POST",
          });
          loadTrash();
        }),
    );
    document.querySelectorAll("[data-report-permanent]").forEach(
      (b) =>
        (b.onclick = async () => {
          if (
            !confirm(
              "Esta acción elimina permanentemente el reporte. ¿Continuar?",
            )
          )
            return;
          await api(
            "/api/reports/" + b.dataset.reportPermanent + "?permanent=1",
            { method: "DELETE" },
          );
          loadTrash();
        }),
    );
  } catch (error) {
    const box = q("#trash-list") || q("#report-trash-list");
    if (box) box.textContent = error.message;
  }
}
async function downloadReportHistory() {
  const from = q("#export-from")?.value,
    to = q("#export-to")?.value,
    format = q("#export-format")?.value;
  if (!from || !to || from > to) {
    alert("Selecciona una fecha inicial y final válidas antes de exportar.");
    return;
  }
  const response = await fetch(
    `/api/students/${state.selectedStudent.id}/reports/export?format=${encodeURIComponent(format)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    { headers: { Authorization: `Bearer ${state.token}` } },
  );
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || "No se pudo exportar el historial.");
  }
  const extensions = { pdf: "pdf", word: "doc", excel: "xlsx" },
    link = document.createElement("a");
  link.href = URL.createObjectURL(await response.blob());
  link.download = `Historial_${state.selectedStudent.full_name.replace(/[^a-z0-9]+/gi, "_")}.${extensions[format]}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
async function secureDownload(url, filename) {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${state.token}` },
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || "No se pudo preparar el archivo.");
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(await response.blob());
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
function groupExportForm(grade, group) {
  popup(
    `Exportar ${grade} ${group}`,
    `<p>Selecciona el periodo del historial que se trasladará al siguiente ciclo.</p><div class="two"><label>Desde<input name="from" type="date" required></label><label>Hasta<input name="to" type="date" required></label></div>`,
    async (data) => {
      if (data.from > data.to) throw new Error("Selecciona un periodo válido.");
      await secureDownload(
        `/api/groups/records/export?grade=${encodeURIComponent(grade)}&group=${encodeURIComponent(group)}&from=${encodeURIComponent(data.from)}&to=${encodeURIComponent(data.to)}`,
        `Expedientes_${grade}_${group}.xlsx`,
      );
    },
  );
}
function groupControls() {
  document.querySelectorAll("[data-group]").forEach((b) => {
    const del = document.createElement("button"),
      qr = document.createElement("button"),
      history = document.createElement("button"),
      tile = document.createElement("div");
    tile.className = "group-tile";
    qr.className = "ghost group-action-mini group-qr-action";
    history.className = "ghost group-action-mini group-history-action";
    qr.textContent = "QR Word";
    history.textContent = "Expediente";
    qr.onclick = async (event) => {
      event.stopPropagation();
      const [grade, ...rest] = b.dataset.group.split(" "),
        group = rest.join(" ");
      try {
        await secureDownload(
          `/api/groups/qr-export.doc?grade=${encodeURIComponent(grade)}&group=${encodeURIComponent(group)}`,
          `QR_${grade}_${group}.doc`,
        );
      } catch (error) {
        alert(error.message);
      }
    };
    history.onclick = (event) => {
      event.stopPropagation();
      const [grade, ...rest] = b.dataset.group.split(" ");
      groupExportForm(grade, rest.join(" "));
    };
    del.className = "ghost group-delete-mini";
    del.textContent = "×";
    del.title = "Eliminar grupo";
    del.setAttribute("aria-label", "Eliminar grupo");
    del.onclick = async (event) => {
      event.stopPropagation();
      const parts = b.dataset.group.split(" "),
        grade = parts.shift(),
        groupName = parts.join(" ");
      if (
        !confirm(
          "El grupo se moverá a la Papelera con todos sus expedientes. ¿Continuar?",
        )
      )
        return;
      await api("/api/groups/delete", {
        method: "POST",
        body: JSON.stringify({ grade, groupName }),
      });
      await load();
      render();
    };
    b.before(tile);
    tile.append(b, qr, history);
    if (state.user?.role === "admin") tile.append(del);
  });
}
async function loadPrefects() {
  try {
    const users = await api("/api/users");
    q("#prefect-list").innerHTML =
      `<table><thead><tr><th>Nombre</th><th>Correo</th><th>Estado</th></tr></thead><tbody>${users.map((u) => `<tr><td>${esc(u.name)}</td><td>${esc(u.email)}</td><td><button class="ghost" data-toggle="${u.id}" data-active="${u.active}">${u.active ? "Activo" : "Suspendido"}</button></td></tr>`).join("")}</tbody></table>`;
    document.querySelectorAll("[data-toggle]").forEach(
      (b) =>
        (b.onclick = async () => {
          await api(`/api/users/${b.dataset.toggle}`, {
            method: "PATCH",
            body: JSON.stringify({ active: b.dataset.active !== "true" }),
          });
          loadPrefects();
        }),
    );
  } catch (error) {
    q("#prefect-list").textContent = error.message;
  }
}
function bind() {
  document.querySelectorAll("[data-page]").forEach(
    (b) =>
      (b.onclick = () => {
        state.previous = state.page;
        state.page = b.dataset.page;
        render();
      }),
  );
  q("#logout").onclick = () => {
    localStorage.removeItem("peToken");
    localStorage.removeItem("peUser");
    state.token = "";
    state.user = null;
    login();
  };
  q("#new-report")?.addEventListener("click", () =>
    popup(
      "Registrar reporte",
      `<label>Tipo de reporte<select name="type"><option>⏰ Retardo</option><option>🚪 No entró a clase</option><option>🤝 Agresión a un compañero</option><option>👕 Uniforme</option><option>✂️ Corte de cabello</option><option>⚠️ Indisciplina en clase</option><option>💬 Agresión verbal</option><option>✏️ Otro</option></select></label><p class="hint">La fecha, la hora y la persona que registra el reporte se guardan automáticamente.</p>`,
      async (data) => {
        await queueReport({
          studentId: state.selectedStudent.id,
          type: data.type,
        });
        await load();
        state.selectedStudent = await api(
          `/api/students/${state.selectedStudent.id}`,
        );
        state.page = "expediente";
      },
    ),
  );
  q("#export-history")?.addEventListener("click", async () => {
    try {
      await downloadReportHistory();
    } catch (error) {
      alert(error.message);
    }
  });
  q("#student-qr-word")?.addEventListener("click", async () => {
    try {
      await secureDownload(
        `/api/students/${state.selectedStudent.id}/qr-export.doc`,
        `QR_${state.selectedStudent.full_name.replace(/[^a-z0-9]+/gi, "_")}.doc`,
      );
    } catch (error) {
      alert(error.message);
    }
  });
  q("#export-record")?.addEventListener("click", async () => {
    const from = q("#export-from")?.value,
      to = q("#export-to")?.value;
    if (!from || !to || from > to) {
      alert("Selecciona una fecha inicial y final válidas antes de exportar.");
      return;
    }
    try {
      await secureDownload(
        `/api/students/${state.selectedStudent.id}/records/export?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
        `Expediente_${state.selectedStudent.full_name.replace(/[^a-z0-9]+/gi, "_")}.xlsx`,
      );
    } catch (error) {
      alert(error.message);
    }
  });
  document.querySelectorAll("[data-report-delete]").forEach(
    (b) =>
      (b.onclick = async () => {
        if (!confirm("El reporte se moverá a la Papelera. ¿Continuar?")) return;
        try {
          await api("/api/reports/" + b.dataset.reportDelete, {
            method: "DELETE",
          });
          await load();
          state.selectedStudent = await api(
            `/api/students/${state.selectedStudent.id}`,
          );
          render();
        } catch (error) {
          alert(error.message);
        }
      }),
  );
  q("#new-student")?.addEventListener("click", () => studentForm());
  q("#import-students")?.addEventListener("click", importForm);
  q("#import-from-groups")?.addEventListener("click", importForm);
  q("#import-records")?.addEventListener("click", recordImportForm);
  q("#search")?.addEventListener(
    "input",
    (e) =>
      (q("#rows").innerHTML = studentRows(
        state.students.filter((s) =>
          `${s.full_name} ${s.qr_id}`
            .toLowerCase()
            .includes(e.target.value.toLowerCase()),
        ),
      )),
  );
  document
    .querySelectorAll("[data-student]")
    .forEach((b) => (b.onclick = () => openStudent(b.dataset.student)));
  document.querySelectorAll("[data-group]").forEach(
    (b) =>
      (b.onclick = () => {
        state.previous = state.page;
        state.page = "alumnos";
        render();
        setTimeout(() => {
          q("#search").value = b.dataset.group;
          q("#rows").innerHTML = studentRows(
            state.students.filter(
              (s) => `${s.grade} ${s.group_name}` === b.dataset.group,
            ),
          );
        }, 0);
      }),
  );
  q("#qr-open")?.addEventListener("click", () => fromQr(q("#qr-input").value));
  q("#camera-start")?.addEventListener("click", startCamera);
  q("#camera-stop")?.addEventListener("click", stopCamera);
  q("#new-prefect")?.addEventListener("click", () =>
    popup(
      "Registrar prefecto",
      `<label>Nombre<input name="name" required></label><label>Correo<input name="email" type="email" required></label><label>Contraseña temporal <button type="button" class="ghost" data-toggle-password>Ver</button><input name="password" type="password" minlength="10" required></label>`,
      async (data) => {
        await api("/api/users", { method: "POST", body: JSON.stringify(data) });
      },
    ),
  );
  if (state.page === "prefectos") loadPrefects();
  if (state.page === "grupos") groupControls();
  if (state.page === "papelera") loadTrash();
}
let stream;
async function startCamera() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" },
    });
    q("#camera").srcObject = stream;
    if (!("BarcodeDetector" in window)) {
      q("#scan-message").textContent =
        "Este navegador no permite lectura automática; escribe la clave QR.";
      return;
    }
    const detector = new BarcodeDetector({ formats: ["qr_code"] });
    const loop = async () => {
      if (!stream) return;
      const codes = await detector.detect(q("#camera")).catch(() => []);
      if (codes[0]) {
        stopCamera();
        fromQr(codes[0].rawValue);
        return;
      }
      requestAnimationFrame(loop);
    };
    loop();
  } catch (error) {
    q("#scan-message").textContent =
      "No se pudo abrir la cámara. Revisa el permiso e intenta de nuevo.";
  }
}
function stopCamera() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
}
window.addEventListener("online", async () => {
  state.offline = false;
  await syncReports();
  await load();
  render();
});
window.addEventListener("offline", () => {
  state.offline = true;
  render();
});
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");
if (state.token) {
  load().then(async () => {
    await syncReports();
    if (state.pendingQr) fromQr(state.pendingQr);
    else render();
  });
} else login();
