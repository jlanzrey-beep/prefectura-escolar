import QRCode from "qrcode";
import * as XLSX from "xlsx";

// Las rutas de interfaz se sirven aquí para que una edición directa del Worker
// conserve la misma pantalla publicada junto con la lógica de datos.
const APP_JS =
  "const app=document.querySelector('#app');\nconst state={token:localStorage.peToken||'',user:JSON.parse(localStorage.peUser||'null'),students:[],groups:[],page:'inicio',pendingQr:new URLSearchParams(location.search).get('qr')||'',offline:!navigator.onLine,selectedStudent:null};\nconst database=await new Promise((ok,no)=>{const r=indexedDB.open('prefectura-escolar',1);r.onupgradeneeded=()=>{r.result.createObjectStore('reports',{keyPath:'clientOperationId'});r.result.createObjectStore('students',{keyPath:'key'});};r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});\nconst q=s=>document.querySelector(s);const esc=s=>String(s??'').replace(/[&<>\"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',\"'\":'&#39;'}[x]));const uid=()=>crypto.randomUUID();\nconst store=(name,mode='readonly')=>database.transaction(name,mode).objectStore(name);const req=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});const all=name=>req(store(name).getAll());const put=(name,value)=>req(store(name,'readwrite').put(value));const remove=(name,key)=>req(store(name,'readwrite').delete(key));\nasync function api(url,options={}){if(!navigator.onLine)throw new Error('Sin conexión');const response=await fetch(url,{...options,headers:{...options.headers,'Content-Type':'application/json',Authorization:`Bearer ${state.token}`}});const body=await response.json().catch(()=>({}));if(!response.ok)throw new Error(body.error||'No se pudo completar la operación.');return body;}\nasync function apiFile(url,form){if(!navigator.onLine)throw new Error('Sin conexión');const response=await fetch(url,{method:'POST',headers:{Authorization:`Bearer ${state.token}`},body:form});const body=await response.json().catch(()=>({}));if(!response.ok)throw new Error(body.error||'No se pudo importar el archivo.');return body;}\nfunction nav(){const items=[['inicio','🏠','Inicio'],['grupos','👥','Grupos'],['escanear','📷','Escanear QR'],['alumnos','🎓','Alumnos'],['reportes','📋','Reportes'],['papelera','🗑️','Papelera']];if(state.user?.role==='admin')items.push(['prefectos','🛡️','Prefectos']);return items.map(([id,icon,label])=>`<button data-page=\"${id}\" class=\"${state.page===id?'active':''}\"><span class=\"nav-emoji\">${icon}</span>${label}</button>`).join('');}\nfunction layout(content){return `<header class=\"neso-header\"><div class=\"mark neso-mark\">✓</div><div class=\"brand-copy\"><strong>Prefectura Escolar</strong><small>NESO · Aplicaciones y plataformas digitales</small><em>${state.user?.name||''} · ${state.offline?'Sin conexión':'En línea'}</em></div><button id=\"logout\" class=\"ghost\">Salir</button></header><section class=\"shell\"><nav>${nav()}</nav><article class=\"content\">${content}</article></section>`;}\nfunction login(message=''){app.innerHTML=`<section class=\"login\"><form id=\"login\" class=\"card\"><div class=\"brand\"><div class=\"mark\">✓</div><div><h1>Prefectura Escolar</h1><p>Control interno de una institución</p></div></div><label>Correo<input name=\"email\" type=\"email\" required autocomplete=\"email\"></label><label>Contraseña <button type=\"button\" class=\"ghost\" id=\"show-login\">Ver</button><input name=\"password\" type=\"password\" required autocomplete=\"current-password\"></label><p class=\"error\">${esc(message)}</p><button>Ingresar</button></form></section>`;q('#show-login').onclick=()=>{const p=q('[name=password]');p.type=p.type==='password'?'text':'password';q('#show-login').textContent=p.type==='password'?'Ver':'Ocultar';};q('#login').onsubmit=async e=>{e.preventDefault();try{const data=Object.fromEntries(new FormData(e.target));const r=await api('/api/login',{method:'POST',body:JSON.stringify(data)});state.token=r.token;state.user=r.user;localStorage.peToken=r.token;localStorage.peUser=JSON.stringify(r.user);await load();if(state.pendingQr){await fromQr(state.pendingQr);return;}render();}catch(error){q('.error').textContent=error.message;}};}\nasync function load(){try{[state.students,state.groups]=await Promise.all([api('/api/students'),api('/api/groups')]);await put('students',{key:'cache',value:state.students});state.offline=false;}catch(_){state.offline=true;state.students=(await req(store('students').get('cache')))?.value||[];state.groups=[];}}\nfunction counts(){const alert=state.students.filter(s=>s.alert_color!=='verde').length;return `<div class=\"stats\"><div class=\"card\"><small>Estudiantes</small><b>${state.students.length} / 1,000</b></div><div class=\"card\"><small>Grupos</small><b>${state.groups.length||new Set(state.students.map(s=>s.grade+' '+s.group_name)).size}</b></div><div class=\"card\"><small>Con seguimiento</small><b>${alert}</b></div></div>`;}\nfunction start(){return `${counts()}<div class=\"card\"><h2>Jornada escolar</h2><p>Los QR abren el expediente correcto desde cualquier teléfono de prefectura. Si el equipo no tiene sesión, solicita las credenciales antes de mostrar información.</p><button data-page=\"escanear\">Escanear un QR</button></div>`;}\nfunction groupPage(){const groups=state.groups.length?state.groups:[...new Set(state.students.map(s=>s.grade+' '+s.group_name))].map(name=>({name,student_count:state.students.filter(s=>`${s.grade} ${s.group_name}`===name).length}));return `<div class=\"toolbar\"><h2>Grupos</h2><span>${state.user.role==='admin'?'<a class=\"backup\" href=\"/api/import/template\" download>Descargar formato</a> <button class=\"ghost\" id=\"import-from-groups\">Importar Excel</button> ':''}<button data-page=\"alumnos\">Ver alumnado</button></span></div><p class=\"hint\">Cada hoja del Excel crea o actualiza automáticamente un grupo con su grado y grupo.</p><div class=\"group-grid\">${groups.map(g=>`<button class=\"group-card\" data-group=\"${esc(g.name)}\"><strong>${esc(g.name)}</strong><span>${g.student_count} estudiantes</span></button>`).join('')||'<p>Sin grupos registrados.</p>'}</div>`;}\nfunction studentDetailPage(){const s=state.selectedStudent;if(!s)return '<p>No se encontró el expediente.</p>';const reports=(s.reports||[]).map(r=>{const canDelete=state.user?.role==='admin'||r.author_id===state.user?.id;return `<article class=\"report-item\"><span class=\"report-dot\"></span><div><b>${esc(r.type)}</b><small>${new Date(r.created_at).toLocaleString('es-MX',{dateStyle:'medium',timeStyle:'short'})}</small><em>Registró: ${esc(r.author_name)}</em>${canDelete?`<button class=\"report-delete\" data-report-delete=\"${r.id}\">Retirar</button>`:''}</div></article>`}).join('')||'<p class=\"empty-state\">Sin reportes registrados.</p>';const contacts=(s.tutor_phones||[]).map((n,i)=>`<div class=\"contact-entry\"><b>Teléfono ${i+1}</b><span>${esc(n)}</span><a class=\"whatsapp-button\" target=\"_blank\" rel=\"noopener\" href=\"https://wa.me/${String(n).replace(/[^0-9]/g,'')}\">💬 Abrir WhatsApp</a></div>`).join('')||'<p class=\"empty-state\">No hay teléfonos de tutor registrados.</p>';return `<section class=\"student-record\"><div class=\"student-heading\"><div><p class=\"eyebrow\">Expediente del alumno</p><h2>${esc(s.full_name)}</h2></div>${alertTag(s)}</div><div class=\"record-grid\"><div class=\"record-column\"><section class=\"record-card\"><h3>👤 Información personal</h3><div class=\"personal-grid\"><div><p><b>Nombre:</b> ${esc(s.full_name)}</p><p><b>Grado y grupo:</b> ${esc(s.grade)} ${esc(s.group_name)}</p><p><b>Edad:</b> ${esc(s.age)} años</p><p><b>Nivel educativo:</b> ${esc(s.educational_level||'Secundaria')}</p><p><b>Turno:</b> ${esc(s.shift||'Matutino')}</p><p><b>Docente asesor:</b> ${esc(s.advisor_name)}</p><p><b>Tipo de sangre:</b> ${esc(s.blood_type)}</p></div><a class=\"qr-preview\" target=\"_blank\" href=\"/api/students/${s.id}/qr.svg\"><img src=\"/api/students/${s.id}/qr.svg\" alt=\"QR de ${esc(s.full_name)}\"><small>Ver QR</small></a></div></section><section class=\"record-card\"><h3>💬 Contacto de tutor</h3><p class=\"contact-note\">Los números visibles permiten confirmar el contacto antes de abrir WhatsApp.</p><div class=\"contact-list\">${contacts}</div></section></div><section class=\"record-card report-history\"><h3>📋 Historial de reportes</h3><div class=\"report-list\">${reports}</div><button id=\"new-report\" class=\"report-action\">＋ Registrar reporte</button><section class=\"export-panel\"><h4>Exportar historial</h4><p>Selecciona manualmente el periodo que deseas incluir.</p><div class=\"export-fields\"><label>Desde<input id=\"export-from\" type=\"date\" required></label><label>Hasta<input id=\"export-to\" type=\"date\" required></label><label>Formato<select id=\"export-format\"><option value=\"pdf\">PDF</option><option value=\"word\">Word</option><option value=\"excel\">Excel</option></select></label></div><button id=\"export-history\" class=\"ghost\">Descargar historial</button></section></section></div></section>`;}\nfunction alertTag(s){return `<span class=\"alert ${s.alert_color}\">${s.report_count||0} reportes</span>`;}\nfunction studentRows(list=state.students){return `<table><thead><tr><th>Grupo</th><th>Estudiante</th><th>Seguimiento</th><th></th></tr></thead><tbody>${list.map(s=>`<tr><td>${esc(s.grade)} ${esc(s.group_name)}</td><td>${esc(s.full_name)}</td><td>${alertTag(s)}</td><td><button class=\"ghost\" data-student=\"${s.id}\">Abrir</button></td></tr>`).join('')||'<tr><td colspan=\"4\">No hay estudiantes.</td></tr>'}</tbody></table>`;}\nfunction studentsPage(){return `<div class=\"toolbar\"><h2>Expedientes</h2>${state.user.role==='admin'?'<span><a class=\"backup\" href=\"/api/import/template\" download>Descargar formato</a> <button class=\"ghost\" id=\"import-students\">Importar</button> <a class=\"backup\" href=\"/api/backup/students\" download>Respaldo</a> <button id=\"new-student\">Registrar estudiante</button></span>':''}</div><p class=\"hint\">Excel: una hoja por grupo, con columna <b>Nombre completo</b> o <b>Nombre</b>. También acepta respaldos <b>.aulaqr</b> y conserva sus QR existentes.</p><label>Buscar nombre o QR<input id=\"search\" placeholder=\"Escribe o escanea el QR\"></label><div id=\"rows\">${studentRows()}</div>`;}\nfunction reportsPage(){const list=state.students.filter(s=>s.report_count>0).sort((a,b)=>b.report_count-a.report_count);return `<h2>Seguimiento de reportes</h2><p>Amarillo: 1–2 · Naranja: 3–4 · Rojo: 5 o más.</p>${studentRows(list)}`;}\nfunction scanPage(){return `<h2>Escanear QR</h2><p>Permite el uso de la cámara. Si tu navegador no ofrece lectura QR, escribe la clave del estudiante.</p><video id=\"camera\" autoplay playsinline></video><div class=\"toolbar\"><button id=\"camera-start\">Abrir cámara</button><button class=\"ghost\" id=\"camera-stop\">Cerrar cámara</button></div><label>Clave QR<input id=\"qr-input\" placeholder=\"Pega o escribe el QR\"></label><button id=\"qr-open\">Abrir expediente</button><p id=\"scan-message\" class=\"error\"></p>`;}\nfunction prefectsPage(){return `<div class=\"toolbar\"><h2>Prefectos activos</h2><button id=\"new-prefect\">Registrar prefecto</button></div><p>Máximo 10 prefectos activos.</p><div id=\"prefect-list\">Cargando…</div>`;}\nfunction trashPage(){return `${state.user?.role==='admin'?'<h2>Papelera</h2><h3>Papelera de grupos</h3><p class=\"hint\">Restaurar devuelve los expedientes y QR. Eliminar permanentemente borra grupo, expedientes y reportes.</p><div id=\"trash-list\">Cargando…</div>':''}<h3>Reportes retirados</h3><p class=\"hint\">Los prefectos sólo ven y restauran sus propios reportes. El administrador puede gestionar todos.</p><div id=\"report-trash-list\">Cargando…</div>`;}\nfunction render(){if(!state.token)return login();let body=state.page==='inicio'?start():state.page==='grupos'?groupPage():state.page==='escanear'?scanPage():state.page==='alumnos'?studentsPage():state.page==='reportes'?reportsPage():state.page==='prefectos'?prefectsPage():state.page==='expediente'?studentDetailPage():trashPage();app.innerHTML=layout(body);if(state.page!=='inicio'){const back=document.createElement('button');back.className='ghost';back.textContent='← Regresar';back.onclick=()=>{state.page=state.previous||'inicio';render()};q('.content').prepend(back)}bind();}\nfunction popup(title,body,onSave){const box=document.createElement('div');box.className='modal';box.innerHTML=`<form class=\"card\"><h2>${title}</h2>${body}<p class=\"error\"></p><button type=\"button\" class=\"ghost modal-cancel\">Cancelar</button> <button>Guardar</button></form>`;document.body.append(box);box.querySelector('.modal-cancel').onclick=()=>box.remove();box.addEventListener('click',e=>{if(e.target===box)box.remove()});box.querySelectorAll('[data-toggle-password]').forEach(b=>b.onclick=()=>{const p=b.parentElement.querySelector('input[type=password],input[type=text]');p.type=p.type==='password'?'text':'password';b.textContent=p.type==='password'?'Ver':'Ocultar'});box.querySelector('form').onsubmit=async e=>{e.preventDefault();try{await onSave(Object.fromEntries(new FormData(e.target)));box.remove();await load();render();}catch(error){box.querySelector('.error').textContent=error.message;}};}\nfunction studentForm(s={}){const phones=Array.isArray(s.tutor_phones)?s.tutor_phones:[];popup(s.id?'Editar estudiante':'Registrar estudiante',`<label>QR / identificador<input name=\"qrId\" required value=\"${esc(s.qr_id||'')}\"></label><label>Nombre completo<input name=\"fullName\" required value=\"${esc(s.full_name||'')}\"></label><div class=\"two\"><label>Grado<input name=\"grade\" required value=\"${esc(s.grade||'')}\"></label><label>Grupo<input name=\"groupName\" required value=\"${esc(s.group_name||'')}\"></label></div><div class=\"two\"><label>Edad<input name=\"age\" type=\"number\" min=\"3\" max=\"30\" required value=\"${esc(s.age||'')}\"></label><label>Tipo de sangre<input name=\"bloodType\" required value=\"${esc(s.blood_type||'')}\"></label></div><div class=\"two\"><label>Nivel educativo<input name=\"educationalLevel\" required value=\"${esc(s.educational_level||'Secundaria')}\"></label><label>Turno<input name=\"shift\" required value=\"${esc(s.shift||'Matutino')}\"></label></div><label>Docente asesor<input name=\"advisorName\" required value=\"${esc(s.advisor_name||'')}\"></label><label>Números del tutor (1 a 5, separados por coma)<input name=\"phones\" required value=\"${esc(phones.join(', '))}\"></label>`,async data=>{data.tutorPhones=data.phones.split(',').map(x=>x.trim());await api(s.id?`/api/students/${s.id}`:'/api/students',{method:s.id?'PUT':'POST',body:JSON.stringify(data)});});}\nfunction importForm(){popup('Importar Excel o AULA QR',`<p>Cada hoja válida de Excel crea o actualiza un grupo según <b>Grado</b> y <b>Grupo</b>; también puede obtenerlos del nombre de hoja, por ejemplo <b>1 A</b>. La hoja debe incluir <b>Nombre completo</b> o <b>Nombre</b>.</p><p>Para QR ya impresos de AULA QR, selecciona su respaldo <b>.aulaqr</b>.</p><label>Archivo <input name=\"file\" type=\"file\" accept=\".xlsx,.xls,.aulaqr,.json\" required></label>`,async()=>{const file=document.querySelector('.modal input[type=file]').files[0];const form=new FormData();form.append('file',file);const result=await apiFile('/api/import/students',form);alert(`Importación terminada: ${result.inserted} nuevos, ${result.updated} actualizados. ${result.missingContacts} requieren teléfono de tutor.`);});}\nasync function openStudent(id){try{state.selectedStudent=await api(`/api/students/${id}`);state.previous=state.page;state.page='expediente';render();}catch(error){alert(error.message);}}\nasync function fromQr(raw){try{let code=raw;try{const u=new URL(raw);code=u.searchParams.get('qr')||raw;}catch(_){}const s=await api(`/api/qr/${encodeURIComponent(code)}`);state.pendingQr='';history.replaceState({},'',location.pathname);await openStudent(s.id);}catch(error){state.page='escanear';render();q('#scan-message').textContent=error.message;}}\nasync function queueReport(report){const item={...report,clientOperationId:uid()};await put('reports',item);await syncReports();}\nasync function syncReports(){for(const item of await all('reports')){try{await api('/api/reports',{method:'POST',body:JSON.stringify(item)});await remove('reports',item.clientOperationId);}catch(_){state.offline=true;return;}}state.offline=false;}\nasync function loadTrash(){try{const calls=[api('/api/reports/trash')];if(state.user?.role==='admin')calls.unshift(api('/api/trash/groups'));const results=await Promise.all(calls),reports=results.pop(),list=results[0]||[],box=q('#trash-list'),reportBox=q('#report-trash-list');if(box){box.innerHTML=list.length?list.map(g=>'<p><b>'+esc(g.grade)+' '+esc(g.group_name)+'</b> · '+g.student_count+' expedientes <button class=\"ghost\" data-restore=\"'+g.id+'\">Restaurar</button> <button class=\"ghost\" data-permanent=\"'+g.id+'\">Eliminar permanente</button></p>').join(''):'<p>La papelera de grupos está vacía.</p>';document.querySelectorAll('[data-restore]').forEach(b=>b.onclick=async()=>{await api('/api/trash/groups/'+b.dataset.restore+'/restore',{method:'POST'});await load();render()});document.querySelectorAll('[data-permanent]').forEach(b=>b.onclick=async()=>{if(!confirm('Esta acción elimina permanentemente el grupo, expedientes y reportes. ¿Continuar?'))return;await api('/api/trash/groups/'+b.dataset.permanent,{method:'DELETE'});loadTrash()});}reportBox.innerHTML=reports.length?reports.map(r=>`<article class=\"trash-report\"><b>${esc(r.full_name)}</b><span>${esc(r.type)}</span><small>${new Date(r.created_at).toLocaleString('es-MX')} · ${esc(r.author_name)}</small><div><button class=\"ghost\" data-report-restore=\"${r.id}\">Restaurar</button> <button class=\"ghost\" data-report-permanent=\"${r.id}\">Eliminar permanente</button></div></article>`).join(''):'<p>La papelera de reportes está vacía.</p>';document.querySelectorAll('[data-report-restore]').forEach(b=>b.onclick=async()=>{await api('/api/reports/'+b.dataset.reportRestore+'/restore',{method:'POST'});loadTrash()});document.querySelectorAll('[data-report-permanent]').forEach(b=>b.onclick=async()=>{if(!confirm('Esta acción elimina permanentemente el reporte. ¿Continuar?'))return;await api('/api/reports/'+b.dataset.reportPermanent+'?permanent=1',{method:'DELETE'});loadTrash()});}catch(error){const box=q('#trash-list')||q('#report-trash-list');if(box)box.textContent=error.message;}}\nasync function downloadReportHistory(){const from=q('#export-from')?.value,to=q('#export-to')?.value,format=q('#export-format')?.value;if(!from||!to||from>to){alert('Selecciona una fecha inicial y final válidas antes de exportar.');return;}const response=await fetch(`/api/students/${state.selectedStudent.id}/reports/export?format=${encodeURIComponent(format)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,{headers:{Authorization:`Bearer ${state.token}`}});if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||'No se pudo exportar el historial.');}const extensions={pdf:'pdf',word:'doc',excel:'xlsx'},link=document.createElement('a');link.href=URL.createObjectURL(await response.blob());link.download=`Historial_${state.selectedStudent.full_name.replace(/[^a-z0-9]+/gi,'_')}.${extensions[format]}`;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);}\nfunction groupControls(){if(state.user?.role!=='admin')return;document.querySelectorAll('[data-group]').forEach(b=>{const del=document.createElement('button'),tile=document.createElement('div');tile.className='group-tile';del.className='ghost group-delete-mini';del.textContent='×';del.title='Eliminar grupo';del.setAttribute('aria-label','Eliminar grupo');del.onclick=async()=>{const parts=b.dataset.group.split(' '),grade=parts.shift(),groupName=parts.join(' ');if(!confirm('El grupo se moverá a la Papelera con todos sus expedientes. ¿Continuar?'))return;await api('/api/groups/delete',{method:'POST',body:JSON.stringify({grade,groupName})});await load();render()};b.before(tile);tile.append(b,del)})}\nasync function loadPrefects(){try{const users=await api('/api/users');q('#prefect-list').innerHTML=`<table><thead><tr><th>Nombre</th><th>Correo</th><th>Estado</th></tr></thead><tbody>${users.map(u=>`<tr><td>${esc(u.name)}</td><td>${esc(u.email)}</td><td><button class=\"ghost\" data-toggle=\"${u.id}\" data-active=\"${u.active}\">${u.active?'Activo':'Suspendido'}</button></td></tr>`).join('')}</tbody></table>`;document.querySelectorAll('[data-toggle]').forEach(b=>b.onclick=async()=>{await api(`/api/users/${b.dataset.toggle}`,{method:'PATCH',body:JSON.stringify({active:b.dataset.active!=='true'})});loadPrefects();});}catch(error){q('#prefect-list').textContent=error.message;}}\nfunction bind(){document.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>{state.previous=state.page;state.page=b.dataset.page;render();});q('#logout').onclick=()=>{localStorage.removeItem('peToken');localStorage.removeItem('peUser');state.token='';state.user=null;login();};q('#new-report')?.addEventListener('click',()=>popup('Registrar reporte',`<label>Tipo de reporte<select name=\"type\"><option>⏰ Retardo</option><option>🚪 No entró a clase</option><option>🤝 Agresión a un compañero</option><option>👕 Uniforme</option><option>✂️ Corte de cabello</option><option>⚠️ Indisciplina en clase</option><option>💬 Agresión verbal</option><option>✏️ Otro</option></select></label><p class=\"hint\">La fecha, la hora y la persona que registra el reporte se guardan automáticamente.</p>`,async data=>{await queueReport({studentId:state.selectedStudent.id,type:data.type});await load();state.selectedStudent=await api(`/api/students/${state.selectedStudent.id}`);state.page='expediente';}));q('#export-history')?.addEventListener('click',async()=>{try{await downloadReportHistory()}catch(error){alert(error.message)}});document.querySelectorAll('[data-report-delete]').forEach(b=>b.onclick=async()=>{if(!confirm('El reporte se moverá a la Papelera. ¿Continuar?'))return;try{await api('/api/reports/'+b.dataset.reportDelete,{method:'DELETE'});await load();state.selectedStudent=await api(`/api/students/${state.selectedStudent.id}`);render();}catch(error){alert(error.message)}});q('#new-student')?.addEventListener('click',()=>studentForm());q('#import-students')?.addEventListener('click',importForm);q('#import-from-groups')?.addEventListener('click',importForm);q('#search')?.addEventListener('input',e=>q('#rows').innerHTML=studentRows(state.students.filter(s=>`${s.full_name} ${s.qr_id}`.toLowerCase().includes(e.target.value.toLowerCase()))));document.querySelectorAll('[data-student]').forEach(b=>b.onclick=()=>openStudent(b.dataset.student));document.querySelectorAll('[data-group]').forEach(b=>b.onclick=()=>{state.previous=state.page;state.page='alumnos';render();setTimeout(()=>{q('#search').value=b.dataset.group;q('#rows').innerHTML=studentRows(state.students.filter(s=>`${s.grade} ${s.group_name}`===b.dataset.group));},0);});q('#qr-open')?.addEventListener('click',()=>fromQr(q('#qr-input').value));q('#camera-start')?.addEventListener('click',startCamera);q('#camera-stop')?.addEventListener('click',stopCamera);q('#new-prefect')?.addEventListener('click',()=>popup('Registrar prefecto',`<label>Nombre<input name=\"name\" required></label><label>Correo<input name=\"email\" type=\"email\" required></label><label>Contraseña temporal <button type=\"button\" class=\"ghost\" data-toggle-password>Ver</button><input name=\"password\" type=\"password\" minlength=\"10\" required></label>`,async data=>{await api('/api/users',{method:'POST',body:JSON.stringify(data)});}));if(state.page==='prefectos')loadPrefects();if(state.page==='grupos')groupControls();if(state.page==='papelera')loadTrash();}\nlet stream;async function startCamera(){try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'}});q('#camera').srcObject=stream;if(!('BarcodeDetector'in window)){q('#scan-message').textContent='Este navegador no permite lectura automática; escribe la clave QR.';return;}const detector=new BarcodeDetector({formats:['qr_code']});const loop=async()=>{if(!stream)return;const codes=await detector.detect(q('#camera')).catch(()=>[]);if(codes[0]){stopCamera();fromQr(codes[0].rawValue);return;}requestAnimationFrame(loop);};loop();}catch(error){q('#scan-message').textContent='No se pudo abrir la cámara. Revisa el permiso e intenta de nuevo.';}}\nfunction stopCamera(){stream?.getTracks().forEach(t=>t.stop());stream=null;}\nwindow.addEventListener('online',async()=>{state.offline=false;await syncReports();await load();render();});window.addEventListener('offline',()=>{state.offline=true;render();});if('serviceWorker'in navigator)navigator.serviceWorker.register('/sw.js');if(state.token){load().then(async()=>{await syncReports();if(state.pendingQr)fromQr(state.pendingQr);else render();});}else login();\n";
const OVERRIDES_CSS =
  ".group-tile{position:relative;min-width:0}\n.group-tile .group-card{width:100%;height:100%;padding-right:48px}\n.group-delete-mini{position:absolute;top:10px;right:10px;z-index:2;width:28px;height:28px;padding:0;border:0!important;border-radius:50%;background:#fde7e7!important;color:#a42d2d!important;font-size:0;line-height:1;cursor:pointer}\n.group-delete-mini::before{content:'🗑';font-size:14px;line-height:28px}\n.group-delete-mini:hover,.group-delete-mini:focus-visible{background:#f8cfcf!important;outline:2px solid #a42d2d;outline-offset:2px}\n.modal .modal-cancel{cursor:pointer}\n.neso-header{background:#003541!important;border-bottom:2px solid #cba65a}\n.neso-header .neso-mark{background:#cba65a;color:#003541;box-shadow:0 0 0 2px #f6f0df}\n.neso-header .brand-copy strong{font-size:1.05rem;letter-spacing:.02em;color:#f7f1e3}\n.neso-header .brand-copy small{color:#d9bd7f}\n.neso-header .brand-copy em{display:block;font-size:.72rem;font-style:normal;color:#c8ddd8}\nbody{background:#faf7ef!important;color:#092f38!important}\nnav{background:#f8f4e9;border-right-color:#dfd5bc!important}\nnav button{color:#174b55!important;border-radius:9px}\nnav button.active{background:#e3d6b9!important;color:#003541!important}\n.nav-emoji{display:inline-block;width:28px;font-size:1rem}\n.content{max-width:1220px}\n.student-record{max-width:1120px}\n.student-heading{display:flex;align-items:center;justify-content:space-between;gap:16px;margin:8px 0 18px}\n.student-heading h2{margin:0;color:#003541;font-size:clamp(1.45rem,3vw,2.2rem)}\n.eyebrow{margin:0 0 4px;color:#88703a;font-weight:800;text-transform:uppercase;letter-spacing:.08em;font-size:.73rem}\n.student-heading .alert{font-size:.9rem;padding:8px 13px;background:#f5d184;color:#563d00}\n.record-grid{display:grid;grid-template-columns:minmax(300px,.9fr) minmax(380px,1.1fr);gap:20px;align-items:start}\n.record-column{display:grid;gap:18px}\n.record-card{background:#fff;border:1px solid #e6ddca;border-radius:16px;padding:20px;box-shadow:0 4px 14px #00354112}\n.record-card h3{margin:0 0 16px;color:#003541;font-size:1.2rem}\n.personal-grid{display:grid;grid-template-columns:1fr 128px;gap:14px;align-items:center}\n.personal-grid p{margin:0 0 10px;color:#244950}\n.qr-preview{display:grid;place-items:center;gap:6px;text-decoration:none;color:#765d22;font-weight:800}\n.qr-preview img{width:108px;height:108px;padding:7px;background:#fff;border:1px solid #ded4bd;border-radius:50%}\n.contact-note{color:#617076;font-size:.9rem;margin-bottom:12px}\n.contact-list{display:grid;gap:10px}\n.contact-entry{display:grid;grid-template-columns:1fr auto;gap:4px 12px;align-items:center;padding:11px 12px;border:1px solid #ebe4d6;border-radius:10px;background:#fffcf6}\n.contact-entry b{font-size:.78rem;color:#78663a;text-transform:uppercase;letter-spacing:.04em}\n.contact-entry span{font-weight:800;color:#173f48}\n.whatsapp-button{grid-column:2;grid-row:1/3;align-self:center;background:#17863f;color:#fff!important;padding:9px 11px;border-radius:9px;text-decoration:none;font-weight:800;font-size:.88rem}\n.report-history{min-height:100%}\n.report-list{display:grid;gap:10px}\n.report-item{display:grid;grid-template-columns:13px 1fr;gap:12px;padding:13px 12px;border:1px solid #e9e3d6;border-radius:11px;background:#fffdfa}\n.report-dot{width:12px;height:12px;border-radius:50%;margin-top:5px;background:#cb4141}\n.report-item.seguimiento .report-dot{background:#2f9552}\n.report-item b{color:#153f48}\n.report-item small{margin-left:7px;color:#69787b}\n.report-item p{margin:5px 0;color:#263d42}\n.report-item em{font-size:.76rem;color:#778487;font-style:normal}\n.report-delete{float:right;margin-left:12px;border:0;background:transparent;color:#a42d2d;font-size:.78rem;text-decoration:underline;cursor:pointer}\n.export-panel{margin-top:18px;padding-top:16px;border-top:1px solid #e9e1d1}\n.export-panel h4{margin:0;color:#003541}\n.export-panel p{margin:5px 0 12px;color:#657378;font-size:.86rem}\n.export-fields{display:grid;grid-template-columns:repeat(3,minmax(130px,1fr));gap:10px;margin-bottom:12px}\n.export-fields label{font-size:.78rem;font-weight:800;color:#5b633c}\n.export-fields input,.export-fields select{width:100%;box-sizing:border-box;margin-top:4px}\n.trash-report{display:grid;grid-template-columns:1.2fr 1.4fr auto;gap:7px 12px;align-items:center;padding:13px 0;border-bottom:1px solid #e6ddca}\n.trash-report small{color:#708085}\n.trash-report div{grid-column:1/-1}\n.report-action{display:block;margin:18px 0 0 auto;background:#003541!important}\n.empty-state{color:#68777a;font-style:italic}\n@media(max-width:760px){.record-grid{grid-template-columns:1fr}.personal-grid{grid-template-columns:1fr 100px}.qr-preview img{width:86px;height:86px}.contact-entry{grid-template-columns:1fr}.whatsapp-button{grid-column:1;grid-row:auto;width:max-content}.student-heading{align-items:flex-start;flex-direction:column}.record-card{padding:16px}.export-fields{grid-template-columns:1fr}.trash-report{grid-template-columns:1fr}}\n";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();
const text = (v) => String(v ?? "").trim();
const json = (v) => {
  try {
    return JSON.parse(v || "[]");
  } catch {
    return [];
  }
};
const response = (data, status = 200, headers = {}) => {
  if (data?.error && /users\.email.*(?:unique|constraint)/i.test(data.error))
    data = {
      ...data,
      error:
        "Ese correo ya está registrado. Usa un correo distinto para el prefecto.",
    };
  return new Response(typeof data === "string" ? data : JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
};
const bad = (message, status = 400) =>
  Object.assign(new Error(message), { status });

async function hash(
  password,
  salt = crypto.getRandomValues(new Uint8Array(16)),
) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" },
    key,
    256,
  );
  return `pbkdf2:${btoa(String.fromCharCode(...salt))}:${btoa(String.fromCharCode(...new Uint8Array(bits)))}`;
}
async function verify(password, stored) {
  const [, salt, expected] = String(stored).split(":");
  if (!salt || !expected) return false;
  return (
    (
      await hash(
        password,
        Uint8Array.from(atob(salt), (c) => c.charCodeAt(0)),
      )
    ).split(":")[2] === expected
  );
}
const b64 = (v) =>
  btoa(String.fromCharCode(...encoder.encode(JSON.stringify(v))))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const unb64 = (v) =>
  JSON.parse(
    decoder.decode(
      Uint8Array.from(
        atob(
          v.replace(/-/g, "+").replace(/_/g, "/") +
            "===".slice((v.length + 3) % 4),
        ),
        (c) => c.charCodeAt(0),
      ),
    ),
  );
async function token(payload, secret) {
  const head = b64({ alg: "HS256", typ: "JWT" }),
    body = b64({ ...payload, exp: Math.floor(Date.now() / 1000) + 43200 });
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`${head}.${body}`),
  );
  return `${head}.${body}.${btoa(String.fromCharCode(...new Uint8Array(sig)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "")}`;
}
async function readToken(req, secret) {
  const raw = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!raw) throw bad("Inicia sesión para continuar.", 401);
  const [a, b, c] = raw.split(".");
  if (!a || !b || !c) throw bad("Inicia sesión para continuar.", 401);
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const sig = Uint8Array.from(
    atob(
      c.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((c.length + 3) % 4),
    ),
    (x) => x.charCodeAt(0),
  );
  if (
    !(await crypto.subtle.verify("HMAC", key, sig, encoder.encode(`${a}.${b}`)))
  )
    throw bad("Inicia sesión para continuar.", 401);
  const p = unb64(b);
  if (p.exp < Math.floor(Date.now() / 1000)) throw bad("Sesión vencida.", 401);
  return p;
}
async function setup(env) {
  if (false && env.ASSETS && !env.__prefecturaStaticOverride) {
    const assetsFetch = env.ASSETS.fetch.bind(env.ASSETS);
    env.ASSETS.fetch = (req) => {
      const pathname = new URL(req.url).pathname;
      if (pathname === "/app.js" && APP_JS)
        return new Response(APP_JS, {
          headers: {
            "content-type": "application/javascript; charset=utf-8",
            "cache-control": "no-store",
          },
        });
      if (pathname === "/overrides.css" && OVERRIDES_CSS)
        return new Response(OVERRIDES_CSS, {
          headers: {
            "content-type": "text/css; charset=utf-8",
            "cache-control": "no-store",
          },
        });
      return assetsFetch(req);
    };
    env.__prefecturaStaticOverride = true;
  }
  await env.DB.batch([
    env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS school_settings (id INTEGER PRIMARY KEY CHECK(id=1), school_name TEXT NOT NULL DEFAULT 'Mi escuela', updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
    ),
    env.DB.prepare("INSERT OR IGNORE INTO school_settings(id) VALUES(1)"),
    env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY,name TEXT NOT NULL,email TEXT NOT NULL UNIQUE,password_hash TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN('admin','prefect')),active INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
    ),
    env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS students (id TEXT PRIMARY KEY,qr_id TEXT NOT NULL UNIQUE,full_name TEXT NOT NULL,grade TEXT NOT NULL,group_name TEXT NOT NULL,age INTEGER,advisor_name TEXT NOT NULL DEFAULT 'Pendiente de registrar',educational_level TEXT NOT NULL DEFAULT 'Secundaria',shift TEXT NOT NULL DEFAULT 'Matutino',blood_type TEXT NOT NULL DEFAULT 'No especificado',tutor_phones TEXT NOT NULL DEFAULT '[]',import_key TEXT UNIQUE,active INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
    ),
    env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS reports (id TEXT PRIMARY KEY,student_id TEXT NOT NULL,author_id TEXT NOT NULL,type TEXT NOT NULL DEFAULT 'Incidencia',note TEXT NOT NULL DEFAULT '',active INTEGER NOT NULL DEFAULT 1,deleted_at TEXT,deleted_by TEXT,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
    ),
    env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS sync_receipts (client_operation_id TEXT PRIMARY KEY,result TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
    ),
    env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS deleted_groups (id TEXT PRIMARY KEY,grade TEXT NOT NULL,group_name TEXT NOT NULL,deleted_at TEXT NOT NULL,deleted_by TEXT NOT NULL)",
    ),
    env.DB.prepare(
      `CREATE TRIGGER IF NOT EXISTS prefect_limit_insert BEFORE INSERT ON users WHEN NEW.role='prefect' AND NEW.active=1 AND (SELECT count(*) FROM users WHERE role='prefect' AND active=1)>=10 BEGIN SELECT RAISE(ABORT,'La escuela ya tiene el máximo de 10 prefectos activos.'); END`,
    ),
    env.DB.prepare(
      `CREATE TRIGGER IF NOT EXISTS prefect_limit_update BEFORE UPDATE OF active ON users WHEN NEW.role='prefect' AND NEW.active=1 AND OLD.active=0 AND (SELECT count(*) FROM users WHERE role='prefect' AND active=1)>=10 BEGIN SELECT RAISE(ABORT,'La escuela ya tiene el máximo de 10 prefectos activos.'); END`,
    ),
    env.DB.prepare(
      `CREATE TRIGGER IF NOT EXISTS student_limit BEFORE INSERT ON students WHEN NEW.active=1 AND (SELECT count(*) FROM students WHERE active=1)>=1000 BEGIN SELECT RAISE(ABORT,'La escuela llegó al máximo de 1,000 estudiantes activos.'); END`,
    ),
  ]);
  for (const sql of [
    "ALTER TABLE students ADD COLUMN deleted_group_id TEXT",
    'ALTER TABLE students ADD COLUMN educational_level TEXT NOT NULL DEFAULT "Secundaria"',
    'ALTER TABLE students ADD COLUMN shift TEXT NOT NULL DEFAULT "Matutino"',
    "ALTER TABLE reports ADD COLUMN active INTEGER NOT NULL DEFAULT 1",
    "ALTER TABLE reports ADD COLUMN deleted_at TEXT",
    "ALTER TABLE reports ADD COLUMN deleted_by TEXT",
    "ALTER TABLE reports ADD COLUMN imported_author_name TEXT",
  ]) {
    try {
      await env.DB.prepare(sql).run();
    } catch (_) {}
  }
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS report_import_receipts (source_key TEXT PRIMARY KEY,report_id TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
  ).run();
  const admin = await env.DB.prepare(
    "SELECT id FROM users WHERE role='admin' LIMIT 1",
  ).first();
  if (!admin) {
    await env.DB.prepare(
      "INSERT INTO users(id,name,email,password_hash,role) VALUES(?,?,?,?,?)",
    )
      .bind(
        id(),
        "Administrador de prueba",
        "admin@prefectura.prueba",
        await hash("PrefecturaPrueba2026!"),
        "admin",
      )
      .run();
    const rows = [
      ["Ana López", "1", "A", 13, "PE|PRUEBA-ANA"],
      ["Bruno García", "1", "A", 13, "PE|PRUEBA-BRUNO"],
      ["Camila Torres", "1", "B", 14, "PE|PRUEBA-CAMILA"],
      ["Diego Ruiz", "2", "A", 14, "PE|PRUEBA-DIEGO"],
    ];
    await env.DB.batch(
      rows.map((r) =>
        env.DB.prepare(
          "INSERT INTO students(id,qr_id,full_name,grade,group_name,age,advisor_name,educational_level,shift,blood_type,tutor_phones,import_key) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
        ).bind(
          id(),
          r[4],
          r[0],
          r[1],
          r[2],
          r[3],
          "Docente de prueba",
          "Secundaria",
          "Matutino",
          "No especificado",
          '["2220000000"]',
          `demo:${r[4]}`,
        ),
      ),
    );
  }
}
function phones(v, required = true) {
  const x = (Array.isArray(v) ? v : [])
    .map((x) => String(x).replace(/[^0-9+]/g, ""))
    .filter((x) => x.length >= 8)
    .slice(0, 5);
  if (required && !x.length) throw bad("Registra de 1 a 5 números de tutor.");
  return x;
}
function student(body) {
  const out = {
    qrId: text(body.qrId),
    fullName: text(body.fullName),
    grade: text(body.grade),
    groupName: text(body.groupName),
    age: Number(body.age),
    advisorName: text(body.advisorName),
    educationalLevel: text(body.educationalLevel) || "Secundaria",
    shift: text(body.shift) || "Matutino",
    bloodType: text(body.bloodType),
    phones: phones(body.tutorPhones),
  };
  if (
    !out.qrId ||
    !out.fullName ||
    !out.grade ||
    !out.groupName ||
    !out.advisorName ||
    !out.bloodType ||
    !Number.isInteger(out.age) ||
    out.age < 3 ||
    out.age > 30
  )
    throw bad("Completa todos los datos requeridos del estudiante.");
  return out;
}
function mapStudent(s) {
  if (!s) return s;
  return {
    ...s,
    tutor_phones: json(s.tutor_phones),
    report_count: Number(s.report_count || 0),
    alert_color:
      Number(s.report_count || 0) >= 5
        ? "rojo"
        : Number(s.report_count || 0) >= 3
          ? "naranja"
          : Number(s.report_count || 0) >= 1
            ? "amarillo"
            : "verde",
  };
}
const select = `SELECT s.*,count(r.id) report_count FROM students s LEFT JOIN reports r ON r.student_id=s.id AND r.active=1`;
async function students(env, where = "s.active=1", bind = []) {
  const q = `${select} WHERE ${where} GROUP BY s.id`;
  const r = await env.DB.prepare(q)
    .bind(...bind)
    .all();
  return r.results.map(mapStudent);
}
function plain(v) {
  return text(v)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ");
}
function headings(row) {
  const x = {};
  row.forEach((v, i) => {
    const h = plain(v);
    if (
      h === "nombre" ||
      h === "nombre completo" ||
      h.includes("nombre del alumno")
    )
      x.name = i;
    if (h === "nia" || h.includes("identificacion")) x.nia = i;
    if (h.includes("curp")) x.curp = i;
    if (h.includes("telefono") || h.includes("celular")) x.phone = i;
    if (h === "edad") x.age = i;
    if (h.includes("sangre")) x.blood = i;
    if (
      h.includes("docente") ||
      h.includes("profesor") ||
      h.includes("maestro")
    )
      x.advisor = i;
    if (h === "grado") x.grade = i;
    if (h === "grupo") x.group = i;
    if (h.includes("nivel")) x.level = i;
    if (h === "turno" || h.includes("jornada")) x.shift = i;
  });
  return x;
}
const cell = (r, i) => (i === undefined ? "" : text(r[i]));
async function digest(value) {
  const b = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return [...new Uint8Array(b)]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 20)
    .toUpperCase();
}
async function importRows(file, name) {
  if (name.endsWith(".aulaqr") || name.endsWith(".json")) {
    const data = JSON.parse(await file.text());
    if (data?.format !== "AULA_QR_BACKUP" || !Array.isArray(data.groups))
      throw bad("El archivo no es un respaldo válido de AULA QR.");
    return data.groups
      .flatMap((g) =>
        (g.students || [])
          .filter((s) => s?.isActive !== false)
          .map((s) => ({
            key: `aulaqr:${g.id}|${s.id}`,
            qr: `AULAQR|${g.id}|${s.id}`,
            name: text(s.name),
            grade: text(g.grade),
            group: text(g.group),
            age: null,
            advisor: text(g.teacher) || "Pendiente de registrar",
            level: "Secundaria",
            shift: "Matutino",
            blood: "No especificado",
            phones: [],
          })),
      )
      .filter((s) => s.name && s.grade && s.group);
  }
  const bytes = await file.arrayBuffer(),
    book = XLSX.read(bytes, { type: "array", raw: false }),
    out = [];
  for (const sheetName of book.SheetNames) {
    if (plain(sheetName) === "instrucciones") continue;
    const rows = XLSX.utils.sheet_to_json(book.Sheets[sheetName], {
      header: 1,
      defval: "",
      raw: false,
    });
    const at = rows
      .slice(0, 30)
      .findIndex((r) =>
        r.some((v) => ["nombre", "nombre completo"].includes(plain(v))),
      );
    if (at < 0) continue;
    const h = headings(rows[at]);
    const m = sheetName.match(/(\d+)\s*([a-z])/i),
      fallback = m ? [m[1], m[2].toUpperCase()] : ["", ""];
    for (const row of rows.slice(at + 1)) {
      const n = cell(row, h.name);
      if (!n) continue;
      const grade = cell(row, h.grade) || fallback[0],
        group = cell(row, h.group) || fallback[1];
      if (!grade || !group) continue;
      const key = `excel:${cell(row, h.nia) || cell(row, h.curp) || `${plain(n)}|${grade}|${group}`}`;
      out.push({
        key,
        qr: `PE|${await digest(key)}`,
        name: n,
        grade,
        group,
        age: Number(cell(row, h.age)) || null,
        advisor: cell(row, h.advisor) || "Pendiente de registrar",
        level: cell(row, h.level) || "Secundaria",
        shift: cell(row, h.shift) || "Matutino",
        blood: cell(row, h.blood) || "No especificado",
        phones: phones(cell(row, h.phone).split(/[,;/|]/), false),
      });
    }
  }
  if (!out.length)
    throw bad(
      "No se encontraron alumnos válidos. Usa una hoja por grupo con la columna Nombre completo o Nombre.",
    );
  return out;
}
async function importStudents(env, records) {
  const unique = new Map(records.map((x) => [x.key, x]));
  let inserted = 0,
    updated = 0,
    missingContacts = 0;
  for (const s of unique.values()) {
    const old = await env.DB.prepare(
      "SELECT id FROM students WHERE import_key=?",
    )
      .bind(s.key)
      .first();
    if (!s.phones.length) missingContacts++;
    if (old) {
      await env.DB.prepare(
        "UPDATE students SET full_name=?,grade=?,group_name=?,age=COALESCE(?,age),advisor_name=?,educational_level=?,shift=?,blood_type=?,tutor_phones=CASE WHEN ?='[]' THEN tutor_phones ELSE ? END,updated_at=CURRENT_TIMESTAMP WHERE id=?",
      )
        .bind(
          s.name,
          s.grade,
          s.group,
          s.age,
          s.advisor,
          s.level,
          s.shift,
          s.blood,
          JSON.stringify(s.phones),
          JSON.stringify(s.phones),
          old.id,
        )
        .run();
      updated++;
    } else {
      await env.DB.prepare(
        "INSERT INTO students(id,qr_id,full_name,grade,group_name,age,advisor_name,educational_level,shift,blood_type,tutor_phones,import_key) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
      )
        .bind(
          id(),
          s.qr,
          s.name,
          s.grade,
          s.group,
          s.age,
          s.advisor,
          s.level,
          s.shift,
          s.blood,
          JSON.stringify(s.phones),
          s.key,
        )
        .run();
      inserted++;
    }
  }
  return { inserted, updated, total: unique.size, missingContacts };
}
const reportTypes = [
  "⏰ Retardo",
  "🚪 No entró a clase",
  "🤝 Agresión a un compañero",
  "👕 Uniforme",
  "✂️ Corte de cabello",
  "⚠️ Indisciplina en clase",
  "💬 Agresión verbal",
  "✏️ Otro",
];
function reportPeriod(url) {
  const from = text(url.searchParams.get("from")),
    to = text(url.searchParams.get("to"));
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(from) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(to) ||
    from > to
  )
    throw bad("Selecciona un periodo válido para exportar.");
  return {
    from,
    to,
    start: from + "T00:00:00.000Z",
    end: to + "T23:59:59.999Z",
  };
}
function exportRows(s, reports, period) {
  return [
    ["PREFECTURA ESCOLAR"],
    ["NESO · Aplicaciones y plataformas digitales"],
    ["HISTORIAL DE REPORTES"],
    [],
    ["Alumno", s.full_name],
    ["Grado y grupo", s.grade + " " + s.group_name],
    ["Edad", String(s.age || "")],
    ["Nivel educativo", s.educational_level || "Secundaria"],
    ["Turno", s.shift || "Matutino"],
    ["Periodo", period.from + " al " + period.to],
    [],
    ["Fecha y hora", "Reporte", "Registró"],
    ...reports.map((r) => [
      new Date(r.created_at).toLocaleString("es-MX"),
      r.type,
      r.author_name,
    ]),
  ];
}
function wordExport(s, reports, period) {
  const e = (v) =>
    String(v ?? "").replace(
      /[&<>"]/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
    );
  const rows =
    reports
      .map(
        (r) =>
          "<tr><td>" +
          e(new Date(r.created_at).toLocaleString("es-MX")) +
          "</td><td>" +
          e(r.type) +
          "</td><td>" +
          e(r.author_name) +
          "</td></tr>",
      )
      .join("") ||
    '<tr><td colspan="3">Sin reportes en el periodo seleccionado.</td></tr>';
  return (
    '<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:Arial;color:#003541}h1{background:#003541;color:#fff;padding:18px}table{width:100%;border-collapse:collapse;margin-top:18px}td,th{border:1px solid #bbb;padding:8px;text-align:left}th{background:#003541;color:#fff}.info td:first-child{font-weight:bold;width:180px}</style></head><body><h1>PREFECTURA ESCOLAR<br><small>NESO · Aplicaciones y plataformas digitales</small></h1><h2>Historial de reportes</h2><table class="info"><tr><td>Alumno</td><td>' +
    e(s.full_name) +
    "</td></tr><tr><td>Grado y grupo</td><td>" +
    e(s.grade + " " + s.group_name) +
    "</td></tr><tr><td>Edad</td><td>" +
    e(s.age) +
    " años</td></tr><tr><td>Nivel educativo</td><td>" +
    e(s.educational_level || "Secundaria") +
    "</td></tr><tr><td>Turno</td><td>" +
    e(s.shift || "Matutino") +
    "</td></tr><tr><td>Periodo</td><td>" +
    e(period.from + " al " + period.to) +
    "</td></tr></table><table><thead><tr><th>Fecha y hora</th><th>Reporte</th><th>Registró</th></tr></thead><tbody>" +
    rows +
    "</tbody></table></body></html>"
  );
}
function pdfDocument(s, reports, period) {
  const safe = (v) =>
    String(v ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[\\()]/g, "\\$&")
      .replace(/[^\x20-\xFF]/g, "");
  const lines = [
    "PREFECTURA ESCOLAR",
    "NESO - Aplicaciones y plataformas digitales",
    "HISTORIAL DE REPORTES",
    "Alumno: " + s.full_name,
    "Grado y grupo: " + s.grade + " " + s.group_name,
    "Edad: " + s.age + " anos",
    "Nivel educativo: " + (s.educational_level || "Secundaria"),
    "Turno: " + (s.shift || "Matutino"),
    "Periodo: " + period.from + " al " + period.to,
    "",
    "Fecha y hora | Reporte | Registro",
    ...reports.flatMap((r) => [
      new Date(r.created_at).toLocaleString("es-MX") +
        " | " +
        r.type +
        " | " +
        r.author_name,
      r.note ? "  " + r.note : "",
    ]),
  ];
  const chunks = [];
  for (let i = 0; i < lines.length; i += 38)
    chunks.push(lines.slice(i, i + 38));
  const n = chunks.length || 1,
    font = 3 + n * 2,
    objs = new Array(font + 1);
  objs[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objs[2] =
    "<< /Type /Pages /Kids [" +
    chunks.map((_, i) => 3 + i * 2 + " 0 R").join(" ") +
    "] /Count " +
    n +
    " >>";
  chunks.forEach((chunk, i) => {
    const page = 3 + i * 2,
      stream = page + 1;
    const cmds = chunk
      .map(
        (line, j) =>
          "BT /F1 " +
          (j < 3 ? "15" : "9") +
          " Tf 45 " +
          (800 - j * 19) +
          " Td (" +
          safe(line) +
          ") Tj ET",
      )
      .join("\n");
    objs[page] =
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 " +
      font +
      " 0 R >> >> /Contents " +
      stream +
      " 0 R >>";
    objs[stream] =
      "<< /Length " + cmds.length + " >>\nstream\n" + cmds + "\nendstream";
  });
  objs[font] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  let out = "%PDF-1.4\n",
    offset = [0];
  for (let i = 1; i < objs.length; i++) {
    offset[i] = out.length;
    out += i + " 0 obj\n" + objs[i] + "\nendobj\n";
  }
  const x = out.length;
  out +=
    "xref\n0 " +
    objs.length +
    "\n0000000000 65535 f \n" +
    offset
      .slice(1)
      .map((v) => String(v).padStart(10, "0") + " 00000 n \n")
      .join("") +
    "trailer\n<< /Size " +
    objs.length +
    " /Root 1 0 R >>\nstartxref\n" +
    x +
    "\n%%EOF";
  return new Uint8Array([...out].map((c) => c.charCodeAt(0) & 255));
}
function reportExport(s, reports, period, format) {
  if (format === "excel") {
    const wb = XLSX.utils.book_new(),
      sheet = XLSX.utils.aoa_to_sheet(exportRows(s, reports, period));
    sheet["!cols"] = [{ wch: 22 }, { wch: 34 }, { wch: 25 }];
    XLSX.utils.book_append_sheet(wb, sheet, "Historial");
    return new Response(XLSX.write(wb, { type: "array", bookType: "xlsx" }), {
      headers: {
        "content-type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": 'attachment; filename="Historial_reportes.xlsx"',
      },
    });
  }
  if (format === "word")
    return new Response(wordExport(s, reports, period), {
      headers: {
        "content-type": "application/msword; charset=utf-8",
        "content-disposition": 'attachment; filename="Historial_reportes.doc"',
      },
    });
  return new Response(pdfDocument(s, reports, period), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": 'attachment; filename="Historial_reportes.pdf"',
    },
  });
}

const wordEscape = (v) =>
  String(v ?? "").replace(
    /[&<>\"]/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
      })[c],
  );
function wordResponse(body, filename) {
  return new Response(body, {
    headers: {
      "content-type": "application/msword; charset=utf-8",
      "content-disposition": `attachment; filename="${filename}"`,
    },
  });
}
async function qrWordExport(records, base) {
  const cards = await Promise.all(
    records.map(async (s) => {
      const qr = await QRCode.toDataURL(
        `${base}/?qr=${encodeURIComponent(s.qr_id)}`,
        { margin: 1, width: 260 },
      );
      return `<section class="card"><img src="${qr}" alt="QR"><h2>${wordEscape(s.full_name)}</h2><p>Grado: ${wordEscape(s.grade)} · Grupo: ${wordEscape(s.group_name)}</p></section>`;
    }),
  );
  const pages = [];
  for (let i = 0; i < cards.length; i += 4)
    pages.push(
      `<section class="page">${cards.slice(i, i + 4).join("")}</section>`,
    );
  return `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4;margin:12mm}body{font-family:Arial;color:#003541}.page{height:270mm;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;gap:8mm;page-break-after:always}.card{border:1px solid #cba65a;text-align:center;padding:7mm;display:flex;flex-direction:column;align-items:center;justify-content:center}.card img{width:42mm;height:42mm}.card h2{font-size:14pt;margin:5mm 0 2mm}.card p{font-size:11pt;margin:0}</style></head><body>${pages.join("")}</body></html>`;
}
function recordTemplate() {
  const wb = XLSX.utils.book_new();
  const instructions = XLSX.utils.aoa_to_sheet([
    ["EXPEDIENTES Y REPORTES · PREFECTURA ESCOLAR"],
    ["Este formato también se genera al exportar un expediente o grupo."],
    [
      "Conserva los encabezados y el QR / identificador para mantener los QR impresos.",
    ],
    [
      "Al importar, se actualiza grado y grupo del alumno y no se duplican reportes ya trasladados.",
    ],
  ]);
  const studentSheet = XLSX.utils.aoa_to_sheet([
    [
      "Identificador de alumno",
      "QR / identificador",
      "Nombre completo",
      "Grado",
      "Grupo",
      "Edad",
      "Nivel educativo",
      "Turno",
      "Docente asesor",
      "Tipo de sangre",
      "Teléfonos tutor",
    ],
  ]);
  const reportSheet = XLSX.utils.aoa_to_sheet([
    [
      "Identificador de reporte",
      "QR / identificador",
      "Fecha y hora",
      "Tipo de reporte",
      "Registrado por",
    ],
  ]);
  XLSX.utils.book_append_sheet(wb, instructions, "Instrucciones");
  XLSX.utils.book_append_sheet(wb, studentSheet, "Expedientes");
  XLSX.utils.book_append_sheet(wb, reportSheet, "Reportes");
  return XLSX.write(wb, { type: "array", bookType: "xlsx" });
}
function recordExport(records, reports, period) {
  const wb = XLSX.utils.book_new();
  const studentRows = [
    [
      "Identificador de alumno",
      "QR / identificador",
      "Nombre completo",
      "Grado",
      "Grupo",
      "Edad",
      "Nivel educativo",
      "Turno",
      "Docente asesor",
      "Tipo de sangre",
      "Teléfonos tutor",
    ],
    ...records.map((s) => [
      s.qr_id,
      s.qr_id,
      s.full_name,
      s.grade,
      s.group_name,
      s.age,
      s.educational_level,
      s.shift,
      s.advisor_name,
      s.blood_type,
      (json(s.tutor_phones) || []).join(", "),
    ]),
  ];
  const reportRows = [
    [
      "Identificador de reporte",
      "QR / identificador",
      "Fecha y hora",
      "Tipo de reporte",
      "Registrado por",
    ],
    ...reports.map((r) => [r.id, r.qr_id, r.created_at, r.type, r.author_name]),
  ];
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet(studentRows),
    "Expedientes",
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet(reportRows),
    "Reportes",
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([["Periodo", `${period.from} al ${period.to}`]]),
    "Información",
  );
  return new Response(XLSX.write(wb, { type: "array", bookType: "xlsx" }), {
    headers: {
      "content-type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition":
        'attachment; filename="Expedientes_y_reportes.xlsx"',
    },
  });
}
function recordHeadings(row) {
  const out = {};
  row.forEach((v, i) => {
    const h = plain(v);
    if (h.includes("identificador de alumno")) out.studentKey = i;
    if (h.includes("identificador de reporte")) out.reportKey = i;
    if (h.includes("qr")) out.qr = i;
    if (h === "nombre completo") out.name = i;
    if (h === "grado") out.grade = i;
    if (h === "grupo") out.group = i;
    if (h === "edad") out.age = i;
    if (h.includes("nivel")) out.level = i;
    if (h === "turno") out.shift = i;
    if (h.includes("docente")) out.advisor = i;
    if (h.includes("sangre")) out.blood = i;
    if (h.includes("telefon")) out.phones = i;
    if (h.includes("fecha")) out.date = i;
    if (h.includes("tipo de reporte")) out.type = i;
    if (h.includes("registrado por")) out.author = i;
  });
  return out;
}
async function importRecords(env, file, actor) {
  const book = XLSX.read(await file.arrayBuffer(), {
    type: "array",
    raw: false,
  });
  const find = (name) => book.SheetNames.find((s) => plain(s) === name);
  const studentName = find("expedientes"),
    reportName = find("reportes");
  if (!studentName)
    throw bad("El archivo debe incluir la hoja Expedientes de la plantilla.");
  const rows = XLSX.utils.sheet_to_json(book.Sheets[studentName], {
    header: 1,
    defval: "",
    raw: false,
  });
  const h = recordHeadings(rows[0] || []);
  if ([h.qr, h.name, h.grade, h.group].some((x) => x === undefined))
    throw bad("La hoja Expedientes no coincide con la plantilla.");
  let inserted = 0,
    updated = 0,
    reportsImported = 0,
    reportsSkipped = 0;
  for (const row of rows.slice(1)) {
    const qr = cell(row, h.qr),
      name = cell(row, h.name),
      grade = cell(row, h.grade),
      group = cell(row, h.group);
    if (!qr || !name || !grade || !group) continue;
    const existing = await env.DB.prepare(
      "SELECT id FROM students WHERE qr_id=?",
    )
      .bind(qr)
      .first();
    const values = [
      name,
      grade,
      group,
      Number(cell(row, h.age)) || null,
      cell(row, h.advisor) || "Pendiente de registrar",
      cell(row, h.level) || "Secundaria",
      cell(row, h.shift) || "Matutino",
      cell(row, h.blood) || "No especificado",
      JSON.stringify(phones(cell(row, h.phones).split(/[,;/|]/), false)),
    ];
    if (existing) {
      await env.DB.prepare(
        "UPDATE students SET full_name=?,grade=?,group_name=?,age=COALESCE(?,age),advisor_name=?,educational_level=?,shift=?,blood_type=?,tutor_phones=CASE WHEN ?='[]' THEN tutor_phones ELSE ? END,active=1,updated_at=CURRENT_TIMESTAMP WHERE id=?",
      )
        .bind(...values, values[8], existing.id)
        .run();
      updated++;
    } else {
      await env.DB.prepare(
        "INSERT INTO students(id,qr_id,full_name,grade,group_name,age,advisor_name,educational_level,shift,blood_type,tutor_phones,import_key) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
      )
        .bind(id(), qr, ...values, `history:${qr}`)
        .run();
      inserted++;
    }
  }
  if (reportName) {
    const reportRows = XLSX.utils.sheet_to_json(book.Sheets[reportName], {
        header: 1,
        defval: "",
        raw: false,
      }),
      rh = recordHeadings(reportRows[0] || []);
    if ([rh.reportKey, rh.qr, rh.date, rh.type].some((x) => x === undefined))
      throw bad("La hoja Reportes no coincide con la plantilla.");
    for (const row of reportRows.slice(1)) {
      const sourceId = cell(row, rh.reportKey),
        qr = cell(row, rh.qr),
        type = reportTypes.includes(cell(row, rh.type))
          ? cell(row, rh.type)
          : "✏️ Otro";
      if (!sourceId || !qr) continue;
      const key = `history:${qr}|${sourceId}`,
        seen = await env.DB.prepare(
          "SELECT source_key FROM report_import_receipts WHERE source_key=?",
        )
          .bind(key)
          .first();
      if (seen) {
        reportsSkipped++;
        continue;
      }
      const s = await env.DB.prepare(
        "SELECT id FROM students WHERE qr_id=? AND active=1",
      )
        .bind(qr)
        .first();
      if (!s) {
        reportsSkipped++;
        continue;
      }
      const parsed = new Date(cell(row, rh.date)),
        createdAt = Number.isNaN(parsed.getTime())
          ? now()
          : parsed.toISOString(),
        reportId = id();
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO reports(id,student_id,author_id,type,note,imported_author_name,created_at) VALUES(?,?,?,?,?,?,?)",
        ).bind(
          reportId,
          s.id,
          actor.id,
          type,
          "",
          cell(row, rh.author) || "Historial importado",
          createdAt,
        ),
        env.DB.prepare(
          "INSERT INTO report_import_receipts(source_key,report_id) VALUES(?,?)",
        ).bind(key, reportId),
      ]);
      reportsImported++;
    }
  }
  return { inserted, updated, reportsImported, reportsSkipped };
}

async function requireUser(req, env, admin = false) {
  const u = await readToken(
    req,
    env.JWT_SECRET || "prueba-no-usar-datos-reales",
  );
  if (admin && u.role !== "admin")
    throw bad("No tienes permiso para esta acción.", 403);
  return u;
}
function template() {
  const wb = XLSX.utils.book_new(),
    i = XLSX.utils.aoa_to_sheet([
      ["Plantilla Prefectura Escolar"],
      ["Una hoja por grupo: nómbrala como 1 A, 2 B, etc."],
      ["No modifiques encabezados; captura una fila por estudiante."],
      ["NIA o CURP mantiene el QR si importas de nuevo."],
    ]),
    g = XLSX.utils.aoa_to_sheet([
      [
        "Nombre completo",
        "NIA",
        "Edad",
        "Teléfono",
        "Docente asesor",
        "Nivel educativo",
        "Turno",
        "Tipo de sangre",
        "Grado",
        "Grupo",
      ],
    ]);
  XLSX.utils.book_append_sheet(wb, i, "Instrucciones");
  XLSX.utils.book_append_sheet(wb, g, "1 A");
  return XLSX.write(wb, { type: "array", bookType: "xlsx" });
}
export default {
  async fetch(req, env) {
    try {
      await setup(env);
      const url = new URL(req.url),
        path = url.pathname,
        method = req.method;
      if (path === "/health")
        return response({ ok: true, platform: "cloudflare-d1" });
      if (path === "/api/import/template" && method === "GET")
        return new Response(template(), {
          headers: {
            "content-type":
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "content-disposition":
              'attachment; filename="Plantilla_Prefectura_Escolar.xlsx"',
          },
        });
      if (path === "/api/records/template" && method === "GET")
        return new Response(recordTemplate(), {
          headers: {
            "content-type":
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "content-disposition":
              'attachment; filename="Plantilla_expedientes_y_reportes.xlsx"',
          },
        });
      if (path === "/api/login" && method === "POST") {
        const { email, password } = await req.json(),
          u = await env.DB.prepare(
            "SELECT * FROM users WHERE email=? AND active=1",
          )
            .bind(text(email).toLowerCase())
            .first();
        if (!u || !(await verify(String(password || ""), u.password_hash)))
          throw bad("Correo o contraseña incorrectos.", 401);
        return response({
          token: await token(
            { id: u.id, role: u.role },
            env.JWT_SECRET || "prueba-no-usar-datos-reales",
          ),
          user: { id: u.id, name: u.name, role: u.role },
        });
      }
      if (!path.startsWith("/api/")) return env.ASSETS.fetch(req);
      const publicQr = path.match(/^\/api\/students\/([^/]+)\/qr\.svg$/);
      if (publicQr && method === "GET") {
        const s = (
          await students(env, "s.id=? AND s.active=1", [publicQr[1]])
        )[0];
        if (!s) throw bad("Estudiante no encontrado.", 404);
        const base = `${url.protocol}//${url.host}`;
        return new Response(
          await QRCode.toString(`${base}/?qr=${encodeURIComponent(s.qr_id)}`, {
            type: "svg",
            margin: 1,
            width: 280,
          }),
          {
            headers: {
              "content-type": "image/svg+xml",
              "cache-control": "private, max-age=300",
            },
          },
        );
      }
      const user = await requireUser(req, env);
      if (path === "/api/me")
        return response({
          id: user.id,
          name: (
            await env.DB.prepare("SELECT name FROM users WHERE id=?")
              .bind(user.id)
              .first()
          ).name,
          role: user.role,
        });
      if (path === "/api/settings") {
        if (method === "GET")
          return response(
            await env.DB.prepare(
              "SELECT school_name FROM school_settings WHERE id=1",
            ).first(),
          );
        const b = await req.json();
        await requireUser(req, env, true);
        if (!text(b.schoolName)) throw bad("Indica el nombre de la escuela.");
        await env.DB.prepare(
          "UPDATE school_settings SET school_name=?,updated_at=CURRENT_TIMESTAMP WHERE id=1",
        )
          .bind(text(b.schoolName))
          .run();
        return response({ school_name: text(b.schoolName) });
      }
      if (path === "/api/groups" && method === "GET")
        return response(
          (
            await env.DB.prepare(
              "SELECT grade||' '||group_name name,grade,group_name,count(*) student_count FROM students WHERE active=1 GROUP BY grade,group_name ORDER BY grade,group_name",
            ).all()
          ).results,
        );
      if (path === "/api/groups/delete" && method === "POST") {
        await requireUser(req, env, true);
        const b = await req.json(),
          grade = text(b.grade),
          group = text(b.groupName),
          count = await env.DB.prepare(
            "SELECT count(*) total FROM students WHERE active=1 AND grade=? AND group_name=?",
          )
            .bind(grade, group)
            .first();
        if (!grade || !group || !Number(count.total))
          throw bad("Grupo no encontrado.", 404);
        const groupId = id();
        await env.DB.batch([
          env.DB.prepare(
            "INSERT INTO deleted_groups(id,grade,group_name,deleted_at,deleted_by) VALUES(?,?,?,?,?)",
          ).bind(groupId, grade, group, now(), user.id),
          env.DB.prepare(
            "UPDATE students SET active=0,deleted_group_id=?,updated_at=CURRENT_TIMESTAMP WHERE active=1 AND grade=? AND group_name=?",
          ).bind(groupId, grade, group),
        ]);
        return response({ ok: true, students: Number(count.total) });
      }
      if (path === "/api/trash/groups" && method === "GET") {
        await requireUser(req, env, true);
        return response(
          (
            await env.DB.prepare(
              "SELECT g.*,count(s.id) student_count FROM deleted_groups g LEFT JOIN students s ON s.deleted_group_id=g.id AND s.active=0 GROUP BY g.id ORDER BY g.deleted_at DESC",
            ).all()
          ).results,
        );
      }
      const trash = path.match(
        /^\/api\/trash\/groups\/([^/]+)(?:\/(restore))?$/,
      );
      if (trash) {
        await requireUser(req, env, true);
        const g = await env.DB.prepare(
          "SELECT * FROM deleted_groups WHERE id=?",
        )
          .bind(trash[1])
          .first();
        if (!g) throw bad("Grupo no encontrado en la papelera.", 404);
        if (method === "POST" && trash[2]) {
          const n = await env.DB.prepare(
              "SELECT count(*) total FROM students WHERE deleted_group_id=? AND active=0",
            )
              .bind(g.id)
              .first(),
            a = await env.DB.prepare(
              "SELECT count(*) total FROM students WHERE active=1",
            ).first();
          if (Number(a.total) + Number(n.total) > 1000)
            throw bad(
              "No es posible restaurar: se superaría el máximo de 1,000 estudiantes activos.",
              409,
            );
          await env.DB.batch([
            env.DB.prepare(
              "UPDATE students SET active=1,deleted_group_id=NULL,updated_at=CURRENT_TIMESTAMP WHERE deleted_group_id=?",
            ).bind(g.id),
            env.DB.prepare("DELETE FROM deleted_groups WHERE id=?").bind(g.id),
          ]);
          return response({ ok: true });
        }
        if (method === "DELETE") {
          await env.DB.batch([
            env.DB.prepare(
              "DELETE FROM reports WHERE student_id IN (SELECT id FROM students WHERE deleted_group_id=?)",
            ).bind(g.id),
            env.DB.prepare(
              "DELETE FROM students WHERE deleted_group_id=?",
            ).bind(g.id),
            env.DB.prepare("DELETE FROM deleted_groups WHERE id=?").bind(g.id),
          ]);
          return response({ ok: true, permanent: true });
        }
      }
      if (path === "/api/students" && method === "GET") {
        const q = text(url.searchParams.get("q")).toLowerCase(),
          group = text(url.searchParams.get("group"));
        return response(
          (
            await students(
              env,
              "s.active=1 AND (?='' OR lower(s.full_name) LIKE '%'||?||'%' OR s.qr_id=?) AND (?='' OR s.grade||' '||s.group_name=?)",
              [q, q, q, group, group],
            )
          ).sort((a, b) =>
            `${a.grade} ${a.group_name} ${a.full_name}`.localeCompare(
              `${b.grade} ${b.group_name} ${b.full_name}`,
            ),
          ),
        );
      }
      if (path === "/api/users") {
        await requireUser(req, env, true);
        if (method === "GET")
          return response(
            (
              await env.DB.prepare(
                "SELECT id,name,email,role,active,created_at FROM users WHERE role='prefect' ORDER BY name",
              ).all()
            ).results,
          );
        const b = await req.json();
        if (
          !text(b.name) ||
          !text(b.email) ||
          String(b.password || "").length < 10
        )
          throw bad(
            "Nombre, correo y contraseña temporal de al menos 10 caracteres son obligatorios.",
          );
        const out = {
          id: id(),
          name: text(b.name),
          email: text(b.email).toLowerCase(),
          role: "prefect",
          active: 1,
        };
        await env.DB.prepare(
          "INSERT INTO users(id,name,email,password_hash,role) VALUES(?,?,?,?,?)",
        )
          .bind(out.id, out.name, out.email, await hash(b.password), "prefect")
          .run();
        return response(out, 201);
      }
      if (path === "/api/import/students" && method === "POST") {
        await requireUser(req, env, true);
        const form = await req.formData(),
          file = form.get("file");
        if (!(file instanceof File)) throw bad("Selecciona un archivo válido.");
        return response(
          await importStudents(
            env,
            await importRows(file, file.name.toLowerCase()),
          ),
          201,
        );
      }
      if (path === "/api/import/records" && method === "POST") {
        await requireUser(req, env, true);
        const form = await req.formData(),
          file = form.get("file");
        if (!(file instanceof File)) throw bad("Selecciona un archivo válido.");
        return response(await importRecords(env, file, user), 201);
      }
      if (path === "/api/backup/students") {
        await requireUser(req, env, true);
        const r = await env.DB.prepare(
          "SELECT qr_id,import_key,full_name,grade,group_name,age,advisor_name,educational_level,shift,blood_type,tutor_phones,active,created_at,updated_at FROM students ORDER BY grade,group_name,full_name",
        ).all();
        return response(
          {
            format: "PREFECTURA_ESCOLAR_BACKUP",
            version: 1,
            createdAt: now(),
            students: r.results.map(mapStudent),
          },
          {
            headers: {
              "content-disposition":
                'attachment; filename="Prefectura_Escolar_respaldo.json"',
            },
          },
        );
      }
      if (path === "/api/reports" && method === "POST") {
        const b = await req.json();
        if (!b.studentId || !b.clientOperationId)
          throw bad("Datos de reporte incompletos.");
        const previous = await env.DB.prepare(
          "SELECT result FROM sync_receipts WHERE client_operation_id=?",
        )
          .bind(b.clientOperationId)
          .first();
        if (previous) return response(JSON.parse(previous.result));
        const type = reportTypes.includes(text(b.type))
            ? text(b.type)
            : "✏️ Otro",
          report = {
            id: id(),
            student_id: b.studentId,
            author_id: user.id,
            type,
            note: "",
            created_at: now(),
          };
        await env.DB.batch([
          env.DB.prepare(
            "INSERT INTO reports(id,student_id,author_id,type,note,created_at) VALUES(?,?,?,?,?,?)",
          ).bind(
            report.id,
            report.student_id,
            report.author_id,
            report.type,
            report.note,
            report.created_at,
          ),
          env.DB.prepare(
            "INSERT INTO sync_receipts(client_operation_id,result) VALUES(?,?)",
          ).bind(
            b.clientOperationId,
            JSON.stringify({
              id: b.clientOperationId,
              status: "applied",
              report,
            }),
          ),
        ]);
        return response(
          { id: b.clientOperationId, status: "applied", report },
          201,
        );
      }
      if (path === "/api/reports/trash" && method === "GET") {
        const filter =
            user.role === "admin"
              ? ""
              : " AND (r.author_id=? OR r.deleted_by=?)",
          args = user.role === "admin" ? [] : [user.id, user.id],
          r = await env.DB.prepare(
            "SELECT r.*,s.full_name,COALESCE(NULLIF(r.imported_author_name,''),u.name) author_name FROM reports r JOIN students s ON s.id=r.student_id JOIN users u ON u.id=r.author_id WHERE r.active=0" +
              filter +
              " ORDER BY r.deleted_at DESC",
          )
            .bind(...args)
            .all();
        return response(r.results);
      }
      const exportMatch = path.match(
        /^\/api\/students\/([^/]+)\/reports\/export$/,
      );
      const qrWordMatch = path.match(
        /^\/api\/students\/([^/]+)\/qr-export\.doc$/,
      );
      if (qrWordMatch && method === "GET") {
        const s = (
          await students(env, "s.id=? AND s.active=1", [qrWordMatch[1]])
        )[0];
        if (!s) throw bad("Estudiante no encontrado.", 404);
        const base = `${url.protocol}//${url.host}`;
        return wordResponse(await qrWordExport([s], base), "QR_alumno.doc");
      }
      if (path === "/api/groups/qr-export.doc" && method === "GET") {
        const grade = text(url.searchParams.get("grade")),
          group = text(url.searchParams.get("group"));
        if (!grade || !group)
          throw bad("Indica el grupo para exportar sus QR.");
        const list = await students(
          env,
          "s.active=1 AND s.grade=? AND s.group_name=?",
          [grade, group],
        );
        if (!list.length) throw bad("Grupo no encontrado.", 404);
        const base = `${url.protocol}//${url.host}`;
        return wordResponse(await qrWordExport(list, base), "QR_grupo.doc");
      }
      const recordStudentMatch = path.match(
        /^\/api\/students\/([^/]+)\/records\/export$/,
      );
      if (recordStudentMatch && method === "GET") {
        const s = (
          await students(env, "s.id=? AND s.active=1", [recordStudentMatch[1]])
        )[0];
        if (!s) throw bad("Estudiante no encontrado.", 404);
        const period = reportPeriod(url);
        const r = await env.DB.prepare(
          "SELECT r.*,s.qr_id,COALESCE(NULLIF(r.imported_author_name,''),u.name) author_name FROM reports r JOIN students s ON s.id=r.student_id JOIN users u ON u.id=r.author_id WHERE r.student_id=? AND r.active=1 AND r.created_at>=? AND r.created_at<=? ORDER BY r.created_at DESC",
        )
          .bind(s.id, period.start, period.end)
          .all();
        return recordExport([s], r.results, period);
      }
      if (path === "/api/groups/records/export" && method === "GET") {
        const grade = text(url.searchParams.get("grade")),
          group = text(url.searchParams.get("group")),
          period = reportPeriod(url);
        if (!grade || !group)
          throw bad("Indica el grupo para exportar su historial.");
        const list = await students(
          env,
          "s.active=1 AND s.grade=? AND s.group_name=?",
          [grade, group],
        );
        if (!list.length) throw bad("Grupo no encontrado.", 404);
        const r = await env.DB.prepare(
          "SELECT r.*,s.qr_id,COALESCE(NULLIF(r.imported_author_name,''),u.name) author_name FROM reports r JOIN students s ON s.id=r.student_id JOIN users u ON u.id=r.author_id WHERE s.active=1 AND s.grade=? AND s.group_name=? AND r.active=1 AND r.created_at>=? AND r.created_at<=? ORDER BY r.created_at DESC",
        )
          .bind(grade, group, period.start, period.end)
          .all();
        return recordExport(list, r.results, period);
      }
      if (exportMatch && method === "GET") {
        const s = (
          await students(env, "s.id=? AND s.active=1", [exportMatch[1]])
        )[0];
        if (!s) throw bad("Estudiante no encontrado.", 404);
        const period = reportPeriod(url),
          format = text(url.searchParams.get("format")).toLowerCase();
        if (!["pdf", "word", "excel"].includes(format))
          throw bad("Selecciona el formato de exportación.");
        const r = await env.DB.prepare(
          "SELECT r.*,COALESCE(NULLIF(r.imported_author_name,''),u.name) author_name FROM reports r JOIN users u ON u.id=r.author_id WHERE r.student_id=? AND r.active=1 AND r.created_at>=? AND r.created_at<=? ORDER BY r.created_at DESC",
        )
          .bind(s.id, period.start, period.end)
          .all();
        return reportExport(s, r.results, period, format);
      }
      const reportRoute = path.match(
        /^\/api\/reports\/([^/]+)(?:\/(restore))?$/,
      );
      if (reportRoute) {
        const r = await env.DB.prepare("SELECT * FROM reports WHERE id=?")
          .bind(reportRoute[1])
          .first();
        if (!r) throw bad("Reporte no encontrado.", 404);
        if (user.role !== "admin" && r.author_id !== user.id)
          throw bad("Sólo puedes retirar tus propios reportes.", 403);
        if (method === "POST" && reportRoute[2]) {
          await env.DB.prepare(
            "UPDATE reports SET active=1,deleted_at=NULL,deleted_by=NULL WHERE id=?",
          )
            .bind(r.id)
            .run();
          return response({ ok: true });
        }
        if (method === "DELETE") {
          if (url.searchParams.get("permanent") === "1") {
            await env.DB.prepare("DELETE FROM reports WHERE id=?")
              .bind(r.id)
              .run();
            return response({ ok: true, permanent: true });
          }
          await env.DB.prepare(
            "UPDATE reports SET active=0,deleted_at=?,deleted_by=? WHERE id=?",
          )
            .bind(now(), user.id, r.id)
            .run();
          return response({ ok: true, trashed: true });
        }
      }
      const parts = path.split("/").filter(Boolean),
        sid = parts[2];
      if (parts[1] === "qr" && method === "GET") {
        const list = await students(env, "s.qr_id=?", [
          decodeURIComponent(sid),
        ]);
        if (!list[0])
          throw bad("QR no corresponde a un estudiante activo.", 404);
        return response(list[0]);
      }
      if (parts[1] === "students" && sid) {
        const s = (await students(env, "s.id=?", [sid]))[0];
        if (!s) throw bad("Estudiante no encontrado.", 404);
        if (parts[3] === "qr.svg") {
          const base = `${url.protocol}//${url.host}`;
          return new Response(
            await QRCode.toString(
              `${base}/?qr=${encodeURIComponent(s.qr_id)}`,
              { type: "svg", margin: 1, width: 280 },
            ),
            { headers: { "content-type": "image/svg+xml" } },
          );
        }
        if (method === "GET") {
          const r = await env.DB.prepare(
            "SELECT r.*,COALESCE(NULLIF(r.imported_author_name,''),u.name) author_name FROM reports r JOIN users u ON u.id=r.author_id WHERE r.student_id=? AND r.active=1 ORDER BY r.created_at DESC",
          )
            .bind(sid)
            .all();
          return response({ ...s, reports: r.results });
        }
        await requireUser(req, env, true);
        if (method === "PUT") {
          const b = student(await req.json());
          await env.DB.prepare(
            "UPDATE students SET qr_id=?,full_name=?,grade=?,group_name=?,age=?,advisor_name=?,educational_level=?,shift=?,blood_type=?,tutor_phones=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
          )
            .bind(
              b.qrId,
              b.fullName,
              b.grade,
              b.groupName,
              b.age,
              b.advisorName,
              b.educationalLevel,
              b.shift,
              b.bloodType,
              JSON.stringify(b.phones),
              sid,
            )
            .run();
          return response({ ok: true });
        }
      }
      if (parts[1] === "users" && sid && method === "PATCH") {
        await requireUser(req, env, true);
        const b = await req.json();
        await env.DB.prepare(
          "UPDATE users SET active=? WHERE id=? AND role='prefect'",
        )
          .bind(b.active ? 1 : 0, sid)
          .run();
        return response({ ok: true });
      }
      if (path === "/api/students" && method === "POST") {
        await requireUser(req, env, true);
        const b = student(await req.json());
        const out = { id: id(), ...b };
        await env.DB.prepare(
          "INSERT INTO students(id,qr_id,full_name,grade,group_name,age,advisor_name,educational_level,shift,blood_type,tutor_phones) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        )
          .bind(
            out.id,
            b.qrId,
            b.fullName,
            b.grade,
            b.groupName,
            b.age,
            b.advisorName,
            b.educationalLevel,
            b.shift,
            b.bloodType,
            JSON.stringify(b.phones),
          )
          .run();
        return response(out, 201);
      }
      throw bad("Ruta no encontrada.", 404);
    } catch (e) {
      console.error(e);
      return response(
        { error: e.message || "No se pudo completar la operación." },
        e.status || (/unique|constraint/i.test(e.message) ? 409 : 400),
      );
    }
  },
};
