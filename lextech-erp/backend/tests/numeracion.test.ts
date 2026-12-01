// Ejecutar con: TEST_DATABASE_URL=postgres://... npm test   (desde lextech-erp/backend)
//
// Numeración de clientes y expedientes por despacho (01/12/2026). Antes la
// configuración era una sola para todos: el «siguiente número» que fijaba un
// despacho lo gastaba otro. Y dos altas de cliente a la vez podían salir con
// el mismo número.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = !TEST_DB && 'TEST_DATABASE_URL no definida (base de datos de pruebas desechable)';
if (TEST_DB) {
  process.env.DATABASE_URL = TEST_DB;
  process.env.PGSSL = process.env.PGSSL || 'false';
}

let pool: any;
let orgA: string;
let orgB: string;
let ent: any;
let exp: any;

function call(handler: any, org: string, extra: any = {}): Promise<{ status: number; body: any }> {
  return new Promise((resolve) => {
    let status = 200;
    const res: any = { status(s: number) { status = s; return res; }, json(b: any) { resolve({ status, body: b }); return res; } };
    Promise.resolve(handler({ headers: {}, socket: {}, query: {}, params: {}, body: {}, auth: { userId: 'num_u1' }, organizacionId: org, organizacionRol: 'propietario', ...extra }, res));
  });
}
const nuevoCliente = (org: string, nombre: string) => ent.conNumeroDeCliente(org, (db: any, numero: number) =>
  db.query(`INSERT INTO entities (type, first_name, organizacion_id, internal_number) VALUES ('CLIENTE',$1,$2,$3) RETURNING internal_number`, [nombre, org, numero])
    .then((r: any) => r.rows[0].internal_number));

before(async () => {
  if (skip) return;
  ({ default: pool } = await import('../src/config/database'));
  const { runMigrations } = await import('../src/config/migrations');
  await runMigrations();
  orgA = (await pool.query(`INSERT INTO organizaciones (nombre) VALUES ('Num A') RETURNING id`)).rows[0].id;
  orgB = (await pool.query(`INSERT INTO organizaciones (nombre) VALUES ('Num B') RETURNING id`)).rows[0].id;
  ent = await import('../src/controllers/entities');
  exp = await import('../src/controllers/expedientesController');
});

after(async () => { if (pool) await pool.end(); });

test('clientes: el «siguiente número» de un despacho no lo gasta otro', { skip }, async () => {
  assert.equal((await call(ent.setEntitiesCounterConfig, orgA, { body: { min_num: 1, auto_fill: true, override_next: 500 } })).status, 200);
  assert.equal(await nuevoCliente(orgB, 'De B'), 1, 'B sigue con su numeración');
  assert.equal((await call(ent.getEntitiesCounterConfig, orgB)).body.data.override_next, null);
  assert.equal((await call(ent.getEntitiesCounterConfig, orgA)).body.data.next_num, 500);
  assert.equal(await nuevoCliente(orgA, 'De A'), 500, 'A usa el que fijó');
  assert.equal(await nuevoCliente(orgA, 'De A 2'), 1, 'y vuelve al modo normal');
  // Mínimo propio
  await call(ent.setEntitiesCounterConfig, orgB, { body: { min_num: 100, auto_fill: false } });
  assert.equal(await nuevoCliente(orgB, 'De B 2'), 100);
  assert.equal(await nuevoCliente(orgA, 'De A 3'), 2, 'el mínimo de B no afecta a A');
});

test('clientes: un número fijado que ya está cogido no se repite', { skip }, async () => {
  await call(ent.setEntitiesCounterConfig, orgA, { body: { min_num: 1, auto_fill: true, override_next: 500 } });
  const n = await nuevoCliente(orgA, 'Otro');
  assert.notEqual(n, 500);
});

test('clientes: muchas altas a la vez, todas con número distinto', { skip }, async () => {
  const numeros = await Promise.all(Array.from({ length: 12 }, (_, i) => nuevoCliente(orgA, `Simultáneo ${i}`)));
  assert.equal(new Set(numeros).size, numeros.length, JSON.stringify(numeros));
  const { rows } = await pool.query(
    `SELECT internal_number, COUNT(*)::int AS n FROM entities WHERE organizacion_id = $1 GROUP BY 1 HAVING COUNT(*) > 1`, [orgA]);
  assert.deepEqual(rows, []);
});

test('expedientes: la configuración de numeración es de cada despacho', { skip }, async () => {
  const anio = 2031;
  assert.equal((await call(exp.setCounterConfig, orgA, { body: { anio, min_num: 1, auto_fill: true, override_next: 77 } })).status, 200);
  const crear = (org: string) => call(exp.createExpediente, org, { body: { anio, descripcion: 'Prueba numeración', tipo: 'judicial' } });
  const b = await crear(orgB);
  assert.equal(b.status, 201, JSON.stringify(b.body));
  assert.equal(b.body.data.num_exp, 1, 'B no gasta el 77 de A');
  assert.equal((await call(exp.getCounterConfigYear, orgB, { params: { anio: String(anio) } })).body.data.override_next, null);
  assert.equal((await crear(orgA)).body.data.num_exp, 77);
  assert.equal((await crear(orgA)).body.data.num_exp, 1);
  // Un año que solo ha configurado A: A lo ve en su lista; B no
  await call(exp.setCounterConfig, orgA, { body: { anio: 2032, min_num: 10, auto_fill: true } });
  assert.ok((await call(exp.getCounterConfig, orgA)).body.data.includes(2032));
  assert.ok(!(await call(exp.getCounterConfig, orgB)).body.data.includes(2032));
  await new Promise((r) => setTimeout(r, 300)); // deja terminar la trazabilidad en segundo plano
});
