import express from 'express';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import QRCode from 'qrcode';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here=path.dirname(fileURLToPath(import.meta.url));
const app=express();
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,ssl:process.env.DATABASE_URL?{rejectUnauthorized:false}:undefined});
const secret=process.env.JWT_SECRET||'solo-desarrollo';
const port=Number(process.env.PORT||10000);
app.use(express.json({limit:'1mb'}));
app.use(express.static(path.join(here,'public')));
const query=(sql,params=[])=>pool.query(sql,params);

async function migrate(){
  await query(await fs.readFile(path.join(here,'schema.sql'),'utf8'));
  if(process.env.ADMIN_EMAIL&&process.env.ADMIN_PASSWORD){
    const exists=await query("SELECT 1 FROM users WHERE role='admin' LIMIT 1");
    if(!exists.rowCount) await query('INSERT INTO users(name,email,password_hash,role) VALUES($1,$2,$3,$4)',['Administrador escolar',process.env.ADMIN_EMAIL.toLowerCase(),await bcrypt.hash(process.env.ADMIN_PASSWORD,12),'admin']);
  }
}
function sign(user){return jwt.sign({id:user.id,role:user.role},secret,{expiresIn:'12h'});}
function auth(req,res,next){try{req.user=jwt.verify((req.headers.authorization||'').replace(/^Bearer /i,''),secret);next();}catch{res.status(401).json({error:'Inicia sesión para continuar.'});}}
function allow(...roles){return(req,res,next)=>roles.includes(req.user.role)?next():res.status(403).json({error:'No tienes permiso para esta acción.'});}
function phones(value){const clean=(Array.isArray(value)?value:[]).map(x=>String(x).replace(/[^0-9+]/g,'')).filter(x=>x.length>=8).slice(0,5);if(!clean.length)throw Object.assign(new Error('Registra de 1 a 5 números de tutor.'),{status:400});return clean;}
function studentFields(body){
  const s={qrId:String(body.qrId||'').trim(),fullName:String(body.fullName||'').trim(),grade:String(body.grade||'').trim(),groupName:String(body.groupName||'').trim(),age:Number(body.age),advisorName:String(body.advisorName||'').trim(),bloodType:String(body.bloodType||'').trim(),phones:phones(body.tutorPhones)};
  if(!s.qrId||!s.fullName||!s.grade||!s.groupName||!s.advisorName||!s.bloodType||!Number.isInteger(s.age)||s.age<3||s.age>30)throw Object.assign(new Error('Completa todos los datos requeridos del estudiante.'),{status:400});return s;
}
function studentSelect(where='s.active=true') {return `SELECT s.*,count(r.id)::int AS report_count,CASE WHEN count(r.id)>=5 THEN 'rojo' WHEN count(r.id)>=3 THEN 'naranja' WHEN count(r.id)>=1 THEN 'amarillo' ELSE 'verde' END AS alert_color FROM students s LEFT JOIN reports r ON r.student_id=s.id WHERE ${where} GROUP BY s.id`;}

app.get('/health',(_req,res)=>res.json({ok:true}));
app.post('/api/login',async(req,res,next)=>{try{const email=String(req.body.email||'').toLowerCase().trim();const user=(await query('SELECT * FROM users WHERE email=$1 AND active=true',[email])).rows[0];if(!user||!(await bcrypt.compare(String(req.body.password||''),user.password_hash)))return res.status(401).json({error:'Correo o contraseña incorrectos.'});res.json({token:sign(user),user:{id:user.id,name:user.name,role:user.role}});}catch(e){next(e);}});
app.get('/api/me',auth,async(req,res,next)=>{try{res.json((await query('SELECT id,name,email,role FROM users WHERE id=$1 AND active=true',[req.user.id])).rows[0]);}catch(e){next(e);}});
app.get('/api/settings',auth,async(_req,res,next)=>{try{res.json((await query('SELECT school_name FROM school_settings WHERE id=1')).rows[0]);}catch(e){next(e);}});
app.patch('/api/settings',auth,allow('admin'),async(req,res,next)=>{try{const name=String(req.body.schoolName||'').trim();if(!name)return res.status(400).json({error:'Indica el nombre de la escuela.'});res.json((await query('UPDATE school_settings SET school_name=$1,updated_at=now() WHERE id=1 RETURNING school_name',[name])).rows[0]);}catch(e){next(e);}});
app.get('/api/users',auth,allow('admin'),async(_req,res,next)=>{try{res.json((await query("SELECT id,name,email,role,active,created_at FROM users WHERE role='prefect' ORDER BY name")).rows);}catch(e){next(e);}});
app.post('/api/users',auth,allow('admin'),async(req,res,next)=>{try{const {name,email,password}=req.body;if(!name||!email||String(password).length<10)return res.status(400).json({error:'Nombre, correo y contraseña temporal de al menos 10 caracteres son obligatorios.'});res.status(201).json((await query("INSERT INTO users(name,email,password_hash,role) VALUES($1,$2,$3,'prefect') RETURNING id,name,email,role,active",[String(name).trim(),String(email).toLowerCase().trim(),await bcrypt.hash(String(password),12)])).rows[0]);}catch(e){next(e);}});
app.patch('/api/users/:id',auth,allow('admin'),async(req,res,next)=>{try{const active=req.body.active===true;const row=await query("UPDATE users SET active=$1 WHERE id=$2 AND role='prefect' RETURNING id,name,email,active",[active,req.params.id]);if(!row.rowCount)return res.status(404).json({error:'Prefecto no encontrado.'});res.json(row.rows[0]);}catch(e){next(e);}});
app.get('/api/students',auth,async(req,res,next)=>{try{const q=String(req.query.q||'').trim();const group=String(req.query.group||'').trim();const rows=await query(`${studentSelect("s.active=true AND ($1='' OR s.full_name ILIKE '%'||$1||'%' OR s.qr_id=$1) AND ($2='' OR s.grade||' '||s.group_name=$2)")} ORDER BY s.grade,s.group_name,s.full_name LIMIT 1000`,[q,group]);res.json(rows.rows);}catch(e){next(e);}});
app.get('/api/groups',auth,async(_req,res,next)=>{try{res.json((await query("SELECT grade||' '||group_name AS name,count(*)::int AS student_count FROM students WHERE active GROUP BY grade,group_name ORDER BY grade,group_name")).rows);}catch(e){next(e);}});
app.get('/api/students/:id',auth,async(req,res,next)=>{try{const s=await query(`${studentSelect('s.id=$1')} ORDER BY s.full_name`,[req.params.id]);if(!s.rowCount)return res.status(404).json({error:'Estudiante no encontrado.'});const reports=await query('SELECT r.*,u.name AS author_name FROM reports r JOIN users u ON u.id=r.author_id WHERE r.student_id=$1 ORDER BY r.created_at DESC',[req.params.id]);res.json({...s.rows[0],reports:reports.rows});}catch(e){next(e);}});
app.get('/api/qr/:code',auth,async(req,res,next)=>{try{const out=await query(`${studentSelect('s.qr_id=$1')} ORDER BY s.full_name`,[req.params.code]);if(!out.rowCount)return res.status(404).json({error:'QR no corresponde a un estudiante activo.'});res.json(out.rows[0]);}catch(e){next(e);}});
app.get('/api/students/:id/qr.svg',auth,async(req,res,next)=>{try{const s=(await query('SELECT qr_id FROM students WHERE id=$1',[req.params.id])).rows[0];if(!s)return res.status(404).end();const base=`${req.protocol}://${req.get('host')}`;const svg=await QRCode.toString(`${base}/?qr=${encodeURIComponent(s.qr_id)}`,{type:'svg',margin:1,width:280});res.type('image/svg+xml').send(svg);}catch(e){next(e);}});
app.post('/api/students',auth,allow('admin'),async(req,res,next)=>{try{const s=studentFields(req.body);const out=await query('INSERT INTO students(qr_id,full_name,grade,group_name,age,advisor_name,blood_type,tutor_phones) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',[s.qrId,s.fullName,s.grade,s.groupName,s.age,s.advisorName,s.bloodType,JSON.stringify(s.phones)]);res.status(201).json(out.rows[0]);}catch(e){next(e);}});
app.put('/api/students/:id',auth,allow('admin'),async(req,res,next)=>{try{const s=studentFields(req.body);const out=await query('UPDATE students SET qr_id=$1,full_name=$2,grade=$3,group_name=$4,age=$5,advisor_name=$6,blood_type=$7,tutor_phones=$8,updated_at=now() WHERE id=$9 RETURNING *',[s.qrId,s.fullName,s.grade,s.groupName,s.age,s.advisorName,s.bloodType,JSON.stringify(s.phones),req.params.id]);if(!out.rowCount)return res.status(404).json({error:'Estudiante no encontrado.'});res.json(out.rows[0]);}catch(e){next(e);}});
app.post('/api/reports',auth,async(req,res,next)=>{try{const {studentId,type,note,clientOperationId}=req.body;if(!studentId||!clientOperationId)return res.status(400).json({error:'Datos de reporte incompletos.'});const prior=await query('SELECT result FROM sync_receipts WHERE client_operation_id=$1',[clientOperationId]);if(prior.rowCount)return res.json(prior.rows[0].result);const report=(await query('INSERT INTO reports(student_id,author_id,type,note) VALUES($1,$2,$3,$4) RETURNING *',[studentId,req.user.id,String(type||'Incidencia').slice(0,80),String(note||'').slice(0,600)])).rows[0];const result={id:clientOperationId,status:'applied',report};await query('INSERT INTO sync_receipts(client_operation_id,result) VALUES($1,$2)',[clientOperationId,result]);res.status(201).json(result);}catch(e){next(e);}});
app.get('*',(_req,res)=>res.sendFile(path.join(here,'public','index.html')));
app.use((err,_req,res,_next)=>{console.error(err);const status=err.status||(/duplicate|unique/i.test(err.message)?409:400);res.status(status).json({error:status>=500?'No se pudo completar la operación.':err.message});});
migrate().then(()=>app.listen(port,'0.0.0.0',()=>console.log(`Prefectura escolar en ${port}`))).catch(err=>{console.error(err);process.exit(1);});
