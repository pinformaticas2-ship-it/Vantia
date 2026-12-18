// Ejecutar con: TEST_DATABASE_URL=postgres://... npm test   (desde lextech-erp/backend)
//
// Ficha del expediente encadenada (01/12/2026): plazos en días hábiles,
// notificación → plazo → tarea → agenda, etapas con tareas de plantilla,
// conflicto de intereses, económico, firma de documentos y aislamiento entre
// despachos de las rutas con :id.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'os';
import path from 'path';
import fs from 'fs';

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = !TEST_DB && 'TEST_DATABASE_URL no definida (base de datos de pruebas desechable)';
if (TEST_DB) {
  process.env.DATABASE_URL = TEST_DB;
  process.env.PGSSL = process.env.PGSSL || 'false';
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vt-flujo-'));
  process.env.DATA_ROOT = tmp;
  process.env.UPLOADS_DIR = path.join(tmp, 'uploads');
  process.env.CLIENT_FILES_PATH = path.join(tmp, 'clientes');
  process.env.TEMP_DIR = path.join(tmp, 'temp');
}

let pool: any;
let orgA: string, orgB: string, expA: string, expB: string, clienteA: string;
let flujo: any, ctrl: any, notif: any, tasks: any, firmas: any, mw: any, files: any;

function call(handler: any, org: string, extra: any = {}, user = 'flujo_u1'): Promise<{ status: number; body: any }> {
  return new Promise((resolve) => {
    let status = 200;
    const res: any = {
      status(s: number) { status = s; return res; },
      json(b: any) { resolve({ status, body: b }); return res; },
      setHeader() { return res; }, send(b: any) { resolve({ status, body: b }); return res; }, end() { resolve({ status, body: null }); return res; },
    };
    Promise.resolve(handler({ headers: { 'user-agent': 'prueba' }, socket: {}, query: {}, params: {}, body: {}, auth: { userId: user }, organizacionId: org, organizacionRol: 'propietario', ...extra }, res));
  });
}
const pasa = (mwFn: any, org: string, id: string) => new Promise<boolean>((resolve) => {
  const res: any = { status() { return res; }, json() { resolve(false); return res; } };
  mwFn({ params: { id }, organizacionId: org }, res, () => resolve(true));
});

before(async () => {
  if (skip) return;
  ({ default: pool } = await import('../src/config/database'));
  const { runMigrations } = await import('../src/config/migrations');
  await runMigrations();
  orgA = (await pool.query(`INSERT INTO organizaciones (nombre) VALUES ('Flujo A') RETURNING id`)).rows[0].id;
  orgB = (await pool.query(`INSERT INTO organizaciones (nombre) VALUES ('Flujo B') RETURNING id`)).rows[0].id;
  await pool.query(`INSERT INTO organizacion_miembros (organizacion_id, user_id, rol) VALUES ($1,'flujo_u1','propietario'),($1,'flujo_u2','miembro')`, [orgA]);
  clienteA = (await pool.query(`INSERT INTO entities (type, first_name, last_name, nif_cif, organizacion_id, internal_number) VALUES ('CLIENTE','Lucía','Martínez Peña','12345678Z',$1, 1) RETURNING id`, [orgA])).rows[0].id;
  expA = (await pool.query(`INSERT INTO expedientes (anio, num_exp, descripcion, tipo, organizacion_id, cliente_id, num_autos, nig) VALUES (2026, 901, 'Reclamación', 'judicial', $1, $2, '1260/2026', '0309942120260005543') RETURNING id`, [orgA, clienteA])).rows[0].id;
  expB = (await pool.query(`INSERT INTO expedientes (anio, num_exp, descripcion, tipo, organizacion_id) VALUES (2026, 902, 'Otro despacho', 'judicial', $1) RETURNING id`, [orgB])).rows[0].id;
  flujo = await import('../src/services/expedienteFlujo');
  ctrl = await import('../src/controllers/expedienteFlujoController');
  notif = await import('../src/controllers/notificacionesController');
  tasks = await import('../src/controllers/tasksController');
  firmas = await import('../src/controllers/firmasController');
  mw = await import('../src/middleware/expedienteDelDespacho');
  files = await import('../src/controllers/filesController');
});

after(async () => { if (pool) { await new Promise((r) => setTimeout(r, 300)); await pool.end(); } });

test('plazos: hábiles sin fines de semana, festivos, agosto ni Navidad', { skip }, async () => {
  const cfg = { excluirAgosto: true, excluirNavidad: true, festivos: new Set<string>() };
  // Lunes 2 nov 2026 + 5 hábiles → lunes 9 nov
  assert.equal(flujo.calcularVencimiento('2026-11-02', 5, 'habiles', cfg), '2026-11-09');
  // 4 dic (viernes) + 3 hábiles: 7 lun, 8 festivo, 9 mié, 10 jue → 10
  assert.equal(flujo.calcularVencimiento('2026-12-04', 3, 'habiles', cfg), '2026-12-10');
  // 22 dic + 2 hábiles: 23 mié, (24 dic–6 ene inhábiles), 7 ene → 7 ene 2027
  assert.equal(flujo.calcularVencimiento('2026-12-22', 2, 'habiles', cfg), '2027-01-07');
  // Julio + agosto inhábil: 30 jul 2026 (jue) + 2 → 31 jul, 1 sep
  assert.equal(flujo.calcularVencimiento('2026-07-30', 2, 'habiles', cfg), '2026-09-01');
  // Sin excluir agosto
  assert.equal(flujo.calcularVencimiento('2026-07-30', 2, 'habiles', { ...cfg, excluirAgosto: false }), '2026-08-03');
  // Festivo local del despacho
  assert.equal(flujo.calcularVencimiento('2026-11-02', 1, 'habiles', { ...cfg, festivos: new Set(['2026-11-03']) }), '2026-11-04');
  // Naturales: si cae en inhábil, pasa al siguiente hábil (sábado 7 nov → lunes 9)
  assert.equal(flujo.calcularVencimiento('2026-11-02', 5, 'naturales', cfg), '2026-11-09');
});

test('rutas con :id: el expediente tiene que ser del despacho activo', { skip }, async () => {
  assert.equal(await pasa(mw.expedienteDelDespacho, orgA, expA), true);
  assert.equal(await pasa(mw.expedienteDelDespacho, orgB, expA), false, 'B no puede ver notificaciones/apuntes de A');
  assert.equal(await pasa(mw.expedienteDelDespacho, orgA, 'no-es-uuid'), false);
});

test('notificación con plazo → tarea de plazo con agenda; hecha la tarea → notificación respondida', { skip }, async () => {
  const r = await call(notif.createNotificacion, orgA, {
    params: { id: expA },
    body: { tipo: 'sentencia', titulo: 'Sentencia 1ª instancia', fecha_recepcion: '2026-11-02', plazo_dias: 20, plazo_unidad: 'habiles', accion: 'Recurso de apelación', responsable_id: 'flujo_u2' },
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const n = r.body.data;
  const { rows: [fl] } = await pool.query(`SELECT to_char(fecha_limite,'YYYY-MM-DD') AS f FROM exp_notificaciones WHERE id = $1`, [n.id]);
  assert.equal(fl.f, '2026-11-30', '2 nov + 20 días hábiles');
  assert.ok(n.task_id, 'crea la tarea del plazo');
  const { rows: [t] } = await pool.query(`SELECT * FROM client_tasks WHERE id = $1`, [n.task_id]);
  assert.equal(t.titulo, 'Recurso de apelación');
  assert.equal(t.user_id, 'flujo_u2', 'para el responsable elegido');
  assert.equal(t.expediente_id, expA);
  assert.equal(t.tipo, 'plazo_procesal');
  assert.ok(t.agenda_event_id, 'con su evento de Agenda');
  // La ve cualquiera del despacho en el expediente (no solo su responsable)
  const lista = await call(tasks.getExpedienteTasks, orgA, { params: { expedienteId: expA } }, 'flujo_u1');
  assert.ok(lista.body.data.some((x: any) => x.id === t.id));
  const deB = await call(tasks.getExpedienteTasks, orgB, { params: { expedienteId: expA } });
  assert.equal(deB.body.data.length, 0);
  // Completar la tarea → notificación respondida
  await call(tasks.patchTaskEstado, orgA, { params: { id: t.id }, body: { estado: 'completada' } });
  const { rows: [n2] } = await pool.query(`SELECT estado FROM exp_notificaciones WHERE id = $1`, [n.id]);
  assert.equal(n2.estado, 'respondida');
  // Y al revés: notificación pendiente otra vez → tarea pendiente
  await call(notif.updateNotificacion, orgA, { params: { id: expA, nid: n.id }, body: { ...n, fecha_limite: '2026-12-15', estado: 'pendiente' } });
  const { rows: [t2] } = await pool.query(`SELECT estado, to_char(plazo,'YYYY-MM-DD') AS plazo FROM client_tasks WHERE id = $1`, [t.id]);
  assert.equal(t2.estado, 'pendiente');
  assert.equal(t2.plazo, '2026-12-15');
});

test('tarea desde el expediente sin cliente; responsable de otro despacho no se acepta', { skip }, async () => {
  const r = await call(tasks.createExpedienteTask, orgA, { params: { expedienteId: expA }, body: { titulo: 'Llamar al perito', responsable_id: 'intruso' } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.data.user_id, 'flujo_u1');
  const otra = await call(tasks.createExpedienteTask, orgB, { params: { expedienteId: expA }, body: { titulo: 'X' } });
  assert.equal(otra.status, 404);
});

test('etapas: cambiar de etapa crea sus tareas de plantilla una sola vez (también a la vez)', { skip }, async () => {
  const g = await call(ctrl.guardarEtapasYPlantillas, orgA, { body: {
    tipo: 'judicial', etapas: ['Estudio', 'Juicio', 'Archivo'],
    plantillas: [{ etapa: 'Juicio', titulo: 'Preparar interrogatorio', dias: 5, habiles: true, prioridad: 'alta' }, { etapa: null, titulo: 'Pedir provisión de fondos', dias: 2 }],
  } });
  assert.equal(g.status, 200, JSON.stringify(g.body));
  const v = await call(ctrl.verEtapas, orgA, { query: { tipo: 'judicial' } });
  assert.deepEqual(v.body.data.etapas, ['Estudio', 'Juicio', 'Archivo']);
  const otras = await call(ctrl.verEtapas, orgB, { query: { tipo: 'judicial' } });
  assert.equal(otras.body.data.etapas[0], 'Estudio y encargo', 'B sigue con las de serie');
  const [a, b] = await Promise.all([
    call(ctrl.patchEtapa, orgA, { params: { id: expA }, body: { etapa: 'Juicio' } }),
    call(ctrl.patchEtapa, orgA, { params: { id: expA }, body: { etapa: 'Juicio' } }),
  ]);
  assert.equal(a.status, 200); assert.equal(b.status, 200);
  await call(ctrl.patchEtapa, orgA, { params: { id: expA }, body: { etapa: 'Estudio' } });
  await call(ctrl.patchEtapa, orgA, { params: { id: expA }, body: { etapa: 'Juicio' } });
  const { rows } = await pool.query(`SELECT COUNT(*)::int AS n FROM client_tasks WHERE expediente_id = $1 AND titulo = 'Preparar interrogatorio'`, [expA]);
  assert.equal(rows[0].n, 1);
  // Al abrir: la de etapa null
  const nuevo = (await pool.query(`INSERT INTO expedientes (anio, num_exp, descripcion, tipo, organizacion_id) VALUES (2026, 903, 'Nuevo', 'judicial', $1) RETURNING id`, [orgA])).rows[0].id;
  const creadas = await flujo.aplicarPlantillas(orgA, nuevo, null, 'flujo_u1');
  assert.deepEqual(creadas.map((x: any) => x.titulo), ['Pedir provisión de fondos']);
  // Etapa de otro despacho: 404
  const ajena = await call(ctrl.patchEtapa, orgB, { params: { id: expA }, body: { etapa: 'Juicio' } });
  assert.equal(ajena.status, 404);
});

test('conflicto de intereses: la parte contraria es cliente del despacho', { skip }, async () => {
  const r = await call(ctrl.verConflicto, orgA, { query: { nombre: 'LUCIA MARTINEZ PEÑA' } });
  assert.equal(r.body.data.clientes.length, 1);
  const porNif = await call(ctrl.verConflicto, orgA, { query: { nombre: 'Otra persona', nif: '12345678-z' } });
  assert.equal(porNif.body.data.clientes.length, 1);
  const enB = await call(ctrl.verConflicto, orgB, { query: { nombre: 'Lucía Martínez Peña' } });
  assert.equal(enB.body.data.clientes.length, 0, 'solo clientes del propio despacho');
});

test('económico: provisión, gastos, trabajo y aviso cuando se supera lo recibido', { skip }, async () => {
  const ap = await import('../src/controllers/apuntesController');
  await call(ap.createApunte, orgA, { params: { id: expA }, body: { concepto: 'Provisión', categoria: 'provision', importe: 300, tipo: 'cargo' } });
  await call(ap.createApunte, orgA, { params: { id: expA }, body: { concepto: 'Tasa', categoria: 'gasto', importe: 100 } });
  const act = await call(tasks.createExpedienteTask, orgA, { params: { expedienteId: expA }, body: { titulo: 'Redactar recurso', tipo: 'actuacion', importe: 250, horas: '2,5' } });
  assert.equal(Number(act.body.data.horas), 2.5);
  const e = await call(ctrl.verEconomico, orgA, { params: { id: expA } });
  const d = e.body.data;
  assert.equal(d.provision, 300);
  assert.equal(d.gastos, 100);
  assert.equal(d.trabajo, 250);
  assert.equal(d.saldo, -50);
  assert.equal(d.superaProvision, true);
  assert.equal(d.pendientes.length, 1);
  assert.equal(d.sinFacturar, 250);
});

test('firma: el cliente firma con su enlace, el PDF firmado va a Adjuntos y no se firma dos veces', { skip }, async () => {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create(); doc.addPage([300, 300]).drawText('Hoja de encargo');
  const original = Buffer.from(await doc.save());
  const archivo = await files.saveExpedienteAttachmentFromBuffer(expA, original, 'Hoja de encargo.pdf', 'application/pdf', 'prueba');
  const ajena = await call(firmas.crearFirma, orgB, { params: { id: expB }, body: { fileId: archivo.id, nombre: 'X' } });
  assert.equal(ajena.status, 404, 'un archivo de otro expediente no se puede mandar a firmar');
  const c = await call(firmas.crearFirma, orgA, { params: { id: expA }, body: { fileId: archivo.id, nombre: 'Lucía Martínez', nif: '12345678Z', enlaceBase: 'https://app.example.com' } });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  assert.match(c.body.data.enlace, /^https:\/\/app\.example\.com\/firmar\/[A-Za-z0-9_-]+$/);
  const token = c.body.data.token;
  const ver = await call(firmas.verFirmaPublica, orgA, { params: { token } });
  assert.equal(ver.body.data.estado, 'pendiente');
  // PNG de 1×1… demasiado pequeño: se rechaza
  const mini = await call(firmas.firmarPublico, orgA, { params: { token }, body: { firma: 'data:image/png;base64,iVBORw0KGgo=', acepto: true } });
  assert.equal(mini.status, 400);
  // Firma: un PNG de 60×30 hecho a mano (zlib).
  const zlib = await import('zlib');
  const w = 60, h = 30; const raw = Buffer.alloc((w * 4 + 1) * h, 0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * (w * 4 + 1) + 1 + x * 4; raw[i + 3] = (x + y) % 7 === 0 ? 255 : 0; }
  const crc = (b: Buffer) => { let c = ~0; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return (~c) >>> 0; };
  const chunk = (t: string, d: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const cc = Buffer.alloc(4); cc.writeUInt32BE(crc(td)); return Buffer.concat([l, td, cc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 0 })), chunk('IEND', Buffer.alloc(0))]);
  const firma = 'data:image/png;base64,' + png.toString('base64');
  const [f1, f2] = await Promise.all([
    call(firmas.firmarPublico, orgA, { params: { token }, body: { firma, acepto: true } }),
    call(firmas.firmarPublico, orgA, { params: { token }, body: { firma, acepto: true } }),
  ]);
  const estados = [f1.status, f2.status].sort();
  assert.deepEqual(estados, [200, 409], JSON.stringify([f1.body, f2.body]));
  const { rows: [fr] } = await pool.query(`SELECT * FROM firmas_documentos WHERE token = $1`, [token]);
  assert.equal(fr.estado, 'firmado');
  assert.ok(fr.signed_file_id);
  const { rows: [sf] } = await pool.query(`SELECT original_name FROM client_files WHERE id = $1 AND client_id = $2`, [fr.signed_file_id, expA]);
  assert.equal(sf.original_name, 'Hoja de encargo (firmado).pdf');
  const lista = await call(firmas.listarFirmas, orgA, { params: { id: expA } });
  assert.equal(lista.body.data[0].estado, 'firmado');
});

test('antes de cerrar: avisa de lo pendiente', { skip }, async () => {
  const r = await call(ctrl.antesDeCerrar, orgA, { params: { id: expA } });
  assert.equal(r.status, 200);
  assert.equal(r.body.data.limpio, false);
  assert.ok(r.body.data.tareas.length >= 1);
  const res = await call(ctrl.verResumen, orgA, { params: { id: expA } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.etapa, 'Juicio');
  assert.ok(res.body.data.tareas.pendientes >= 1);
  assert.equal(res.body.data.firmas.firmados, 1);
});

test('firma con varios firmantes en orden: cada uno espera su turno y al final sale un único PDF', { skip }, async () => {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create(); doc.addPage([300, 300]).drawText('Contrato');
  const archivo = await files.saveExpedienteAttachmentFromBuffer(expA, Buffer.from(await doc.save()), 'Contrato.pdf', 'application/pdf', 'prueba');
  const c = await call(firmas.crearFirma, orgA, { params: { id: expA }, body: {
    fileId: archivo.id, enOrden: true, enlaceBase: 'https://app.example.com',
    firmantes: [{ nombre: 'Ana' }, { nombre: 'Berta', nif: '12345678z' }, { nombre: 'Carlos' }],
  } });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  const [A, B, C] = c.body.data.firmantes;
  assert.deepEqual(c.body.data.firmantes.map((f: any) => f.orden), [1, 2, 3]);
  // PNG de 60×30 (el mismo truco que en el test de una firma).
  const zlib = await import('zlib');
  const w = 60, h = 30; const raw = Buffer.alloc((w * 4 + 1) * h, 0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * (w * 4 + 1) + 1 + x * 4; raw[i + 3] = (x + y) % 7 === 0 ? 255 : 0; }
  const crc = (b: Buffer) => { let k = ~0; for (const v of b) { k ^= v; for (let j = 0; j < 8; j++) k = (k >>> 1) ^ (0xedb88320 & -(k & 1)); } return (~k) >>> 0; };
  const chunk = (t: string, d: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const cc = Buffer.alloc(4); cc.writeUInt32BE(crc(td)); return Buffer.concat([l, td, cc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const firma = 'data:image/png;base64,' + Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 0 })), chunk('IEND', Buffer.alloc(0))]).toString('base64');

  const verB = await call(firmas.verFirmaPublica, orgA, { params: { token: B.token } });
  assert.deepEqual(verB.body.data.esperaA, ['Ana']);
  const pronto = await call(firmas.firmarPublico, orgA, { params: { token: B.token }, body: { firma, acepto: true } });
  assert.equal(pronto.status, 409, 'Berta no puede firmar antes que Ana');
  for (const [f, n] of [[A, 1], [B, 2]] as const) {
    const r = await call(firmas.firmarPublico, orgA, { params: { token: f.token }, body: { firma, acepto: true } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual([r.body.data.firmados, r.body.data.completo], [n, false]);
  }
  const ultimo = await call(firmas.firmarPublico, orgA, { params: { token: C.token }, body: { firma, acepto: true } });
  assert.equal(ultimo.body.data.completo, true);
  const { rows } = await pool.query(`SELECT DISTINCT signed_file_id FROM firmas_documentos WHERE grupo_id = $1`, [c.body.data.grupoId]);
  assert.equal(rows.length, 1, 'un único PDF para los tres');
  const { rows: [sf] } = await pool.query(`SELECT original_name FROM client_files WHERE id = $1`, [rows[0].signed_file_id]);
  assert.equal(sf.original_name, 'Contrato (firmado por todos).pdf');
});
