// Ejecutar con: TEST_DATABASE_URL=postgres://... npm test   (desde lextech-erp/backend)
//
// Alta con enlace (28/12/2026): lo que envía el cliente queda por revisar; el
// despacho lo acepta (crea el cliente, con correcciones) o lo descarta. Sin
// dobles envíos ni dobles altas, y cada despacho ve solo lo suyo.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = !TEST_DB && 'TEST_DATABASE_URL no definida (base de datos de pruebas desechable)';
if (TEST_DB) {
  process.env.DATABASE_URL = TEST_DB;
  process.env.PGSSL = process.env.PGSSL || 'false';
}

let pool: any;
let inv: any;
let org: string;
let otraOrg: string;

function call(handler: any, opts: { params?: any; body?: any; org?: string } = {}): Promise<{ status: number; body: any }> {
  return new Promise((resolve) => {
    let status = 200;
    const res: any = {
      status(s: number) { status = s; return res; },
      json(b: any) { resolve({ status, body: b }); return res; },
    };
    Promise.resolve(handler({
      headers: {}, query: {}, params: opts.params || {}, body: opts.body ?? {},
      auth: { userId: 'alta_ana', firstName: 'Ana' }, organizacionId: opts.org ?? org,
    }, res));
  });
}

before(async () => {
  if (skip) return;
  ({ default: pool } = await import('../src/config/database'));
  const { runMigrations } = await import('../src/config/migrations');
  await runMigrations();
  org = (await pool.query(`INSERT INTO organizaciones (nombre) VALUES ('Alta despacho') RETURNING id`)).rows[0].id;
  otraOrg = (await pool.query(`INSERT INTO organizaciones (nombre) VALUES ('Alta otro') RETURNING id`)).rows[0].id;
  inv = await import('../src/controllers/clientInviteController');
});

after(async () => { if (pool) await pool.end(); });

const nuevoEnlace = async () => (await call(inv.createInvite, { body: { label: 'Prueba' } })).body.data.token as string;
const solicitud = async (token: string) => (await call(inv.listInvites)).body.data.find((l: any) => l.token === token);

test('alta con enlace: el envío queda por revisar y no crea el cliente', { skip }, async () => {
  const token = await nuevoEnlace();
  const antes = (await pool.query(`SELECT COUNT(*)::int n FROM entities WHERE organizacion_id=$1`, [org])).rows[0].n;
  const [a, b] = await Promise.all([
    call(inv.submitPublicForm, { params: { token }, body: { first_name: 'Lucía', last_name: 'Pérez', nif_cif: '12345678Z', email: 'lucia@example.com' } }),
    call(inv.submitPublicForm, { params: { token }, body: { first_name: 'Duplicado' } }),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [200, 410], 'dos envíos a la vez: solo uno cuenta');
  const s = await solicitud(token);
  assert.equal(s.status, 'recibido');
  assert.ok(['Lucía', 'Duplicado'].includes(s.datos.first_name));
  assert.equal((await pool.query(`SELECT COUNT(*)::int n FROM entities WHERE organizacion_id=$1`, [org])).rows[0].n, antes, 'aún no hay cliente');
  assert.equal((await call(inv.getPublicForm, { params: { token } })).status, 410, 'el enlace ya no vale');
});

test('alta con enlace: aceptar crea el cliente con los datos corregidos, una sola vez', { skip }, async () => {
  const token = await nuevoEnlace();
  await call(inv.submitPublicForm, { params: { token }, body: { first_name: 'Marcos', last_name: 'Gil', telefono: '600000000', observaciones: 'Herencia de su padre' } });
  const s = await solicitud(token);
  assert.equal((await call(inv.aceptarSolicitud, { params: { id: s.id }, org: otraOrg })).status, 404, 'otro despacho no la ve');
  const [a, b] = await Promise.all([
    call(inv.aceptarSolicitud, { params: { id: s.id }, body: { last_name: 'Gil Sanz' } }),
    call(inv.aceptarSolicitud, { params: { id: s.id }, body: {} }),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409], 'dos personas aceptando a la vez: un solo cliente');
  const ok = a.status === 200 ? a : b;
  const cli = (await pool.query(`SELECT first_name, last_name, phone_1, organizacion_id FROM entities WHERE id=$1`, [ok.body.data.client_id])).rows[0];
  assert.equal(cli.first_name, 'Marcos');
  assert.equal(cli.organizacion_id, org);
  assert.equal(cli.phone_1, '600000000');
  assert.equal((await pool.query(`SELECT COUNT(*)::int n FROM notes WHERE client_id=$1`, [ok.body.data.client_id])).rows[0].n, 1, 'las observaciones, como nota');
  assert.equal((await solicitud(token)).status, 'completado');
});

test('alta con enlace: NIF repetido no crea nada y la solicitud sigue por revisar; descartar', { skip }, async () => {
  await pool.query(`INSERT INTO entities (first_name, nif_cif, type, created_by, organizacion_id) VALUES ('Ya', '99999999R', 'CLIENTE', 'x', $1)`, [org]);
  const token = await nuevoEnlace();
  await call(inv.submitPublicForm, { params: { token }, body: { first_name: 'Repe', nif_cif: '99999999R' } });
  const s = await solicitud(token);
  const r = await call(inv.aceptarSolicitud, { params: { id: s.id } });
  assert.equal(r.status, 409);
  assert.match(r.body.error, /99999999R/);
  assert.equal((await solicitud(token)).status, 'recibido', 'se puede corregir y volver a intentar');
  assert.equal((await call(inv.descartarSolicitud, { params: { id: s.id } })).status, 200);
  assert.equal((await solicitud(token)).status, 'descartado');
  assert.equal((await call(inv.aceptarSolicitud, { params: { id: s.id } })).status, 409, 'descartada no se acepta');
});
