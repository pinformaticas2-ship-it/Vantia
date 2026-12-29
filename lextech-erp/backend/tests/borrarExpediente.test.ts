// Ejecutar con: TEST_DATABASE_URL=postgres://... npm test   (desde lextech-erp/backend)
//
// Borrar un expediente (29/12/2026): sus tareas y actuaciones (y la cita de
// agenda de cada tarea) se van con él; lo que tiene vida propia (correos,
// citas sueltas) se conserva sin enlace. Otro despacho no puede borrarlo.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = !TEST_DB && 'TEST_DATABASE_URL no definida (base de datos de pruebas desechable)';
if (TEST_DB) {
  process.env.DATABASE_URL = TEST_DB;
  process.env.PGSSL = process.env.PGSSL || 'false';
}

let pool: any;
let ctrl: any;
let org: string;
let otraOrg: string;

function call(handler: any, opts: { params?: any; org?: string } = {}): Promise<{ status: number; body: any }> {
  return new Promise((resolve) => {
    let status = 200;
    const res: any = {
      status(s: number) { status = s; return res; },
      json(b: any) { resolve({ status, body: b }); return res; },
    };
    Promise.resolve(handler({ headers: {}, query: {}, params: opts.params || {}, body: {}, auth: { userId: 'borra_ana' }, organizacionId: opts.org ?? org }, res));
  });
}

before(async () => {
  if (skip) return;
  ({ default: pool } = await import('../src/config/database'));
  const { runMigrations } = await import('../src/config/migrations');
  await runMigrations();
  org = (await pool.query(`INSERT INTO organizaciones (nombre) VALUES ('Borrar despacho') RETURNING id`)).rows[0].id;
  otraOrg = (await pool.query(`INSERT INTO organizaciones (nombre) VALUES ('Borrar otro') RETURNING id`)).rows[0].id;
  ctrl = await import('../src/controllers/expedientesController');
});

after(async () => { if (pool) await pool.end(); });

const n = async (sql: string, p: any[]) => (await pool.query(sql, p)).rows[0].n as number;

test('borrar un expediente se lleva sus tareas y deja los correos y citas sueltas', { skip }, async () => {
  const exp = (await pool.query(`INSERT INTO expedientes (organizacion_id, anio, num_exp, descripcion) VALUES ($1, 2026, 901, 'Prueba borrar') RETURNING id`, [org])).rows[0].id;
  const citaTarea = (await pool.query(`INSERT INTO agenda_events (organizacion_id, user_id, title, start_at) VALUES ($1, 'borra_ana', 'Cita de la tarea', NOW()) RETURNING id`, [org])).rows[0].id;
  await pool.query(`INSERT INTO client_tasks (organizacion_id, titulo, expediente_id, agenda_event_id) VALUES ($1, 'Presentar escrito', $2, $3)`, [org, exp, citaTarea]);
  await pool.query(`INSERT INTO client_tasks (organizacion_id, titulo, expediente_id, tipo) VALUES ($1, 'Actuación importada', $2, 'actuacion')`, [org, exp]);
  const cita = (await pool.query(`INSERT INTO agenda_events (organizacion_id, user_id, title, start_at, expediente_id) VALUES ($1, 'borra_ana', 'Reunión con el cliente', NOW(), $2) RETURNING id`, [org, exp])).rows[0].id;
  const correo = (await pool.query(`INSERT INTO emails (user_id, subject, expediente_id) VALUES ('borra_ana', 'Correo del juzgado', $1) RETURNING id`, [exp])).rows[0].id;

  assert.equal((await call(ctrl.deleteExpediente, { params: { id: exp }, org: otraOrg })).status, 404, 'otro despacho no lo borra');
  assert.equal(await n(`SELECT COUNT(*)::int n FROM client_tasks WHERE expediente_id=$1`, [exp]), 2, 'y no toca sus tareas');

  assert.equal((await call(ctrl.deleteExpediente, { params: { id: exp } })).status, 200);
  assert.equal(await n(`SELECT COUNT(*)::int n FROM expedientes WHERE id=$1`, [exp]), 0);
  assert.equal(await n(`SELECT COUNT(*)::int n FROM client_tasks WHERE expediente_id=$1`, [exp]), 0, 'tareas y actuaciones borradas');
  assert.equal(await n(`SELECT COUNT(*)::int n FROM agenda_events WHERE id=$1`, [citaTarea]), 0, 'la cita de la tarea, también');
  const r = (await pool.query(`SELECT expediente_id FROM agenda_events WHERE id=$1`, [cita])).rows[0];
  assert.ok(r && r.expediente_id === null, 'la cita suelta se conserva, sin expediente');
  const m = (await pool.query(`SELECT expediente_id FROM emails WHERE id=$1`, [correo])).rows[0];
  assert.ok(m && m.expediente_id === null, 'el correo se conserva, sin expediente');
});
