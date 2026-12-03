// Ejecutar con: TEST_DATABASE_URL=postgres://... npm test   (desde lextech-erp/backend)
//
// Base de datos del despacho (03/12/2026): fichas de todos los tipos de MN
// Program, papelera, buscador e importación desde Excel sin duplicar.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = !TEST_DB && 'TEST_DATABASE_URL no definida (base de datos de pruebas desechable)';
if (TEST_DB) {
  process.env.DATABASE_URL = TEST_DB;
  process.env.PGSSL = process.env.PGSSL || 'false';
}

let pool: any;
let org: string;
let otraOrg: string;
let dir: any;

function call(handler: any, opts: { params?: any; body?: any; query?: any; org?: string } = {}): Promise<{ status: number; body: any }> {
  return new Promise((resolve) => {
    let status = 200;
    const res: any = {
      status(s: number) { status = s; return res; },
      json(b: any) { resolve({ status, body: b }); return res; },
    };
    Promise.resolve(handler({
      headers: {}, socket: {}, query: opts.query || {}, params: opts.params || {}, body: opts.body ?? {},
      auth: { userId: 'bd_ana' }, organizacionId: opts.org || org, organizacionRol: 'propietario',
    }, res));
  });
}

before(async () => {
  if (skip) return;
  ({ default: pool } = await import('../src/config/database'));
  const { runMigrations } = await import('../src/config/migrations');
  await runMigrations();
  org = (await pool.query(`INSERT INTO organizaciones (nombre) VALUES ('BD despacho') RETURNING id`)).rows[0].id;
  otraOrg = (await pool.query(`INSERT INTO organizaciones (nombre) VALUES ('BD otro') RETURNING id`)).rows[0].id;
  const act = await import('../src/controllers/activityController');
  (act.getClerk().users as any).getUser = async (id: string) => ({ id, firstName: 'Ana', lastName: 'Test', emailAddresses: [] });
  dir = await import('../src/controllers/directorioController');
});

after(async () => { if (pool) await pool.end(); });

test('base de datos: fichas de todos los tipos, papelera y aislamiento entre despachos', { skip }, async () => {
  // Un juzgado y un poder (con sus datos propios en «extra»).
  const j = await call(dir.createProfesional, { body: { tipo: 'JUZGADO', first_name: 'Juzgado de lo Social nº 2 de Murcia', address_town: 'Murcia', extra: { partido_judicial: 'Murcia', '<mal>': 'x' } } });
  assert.equal(j.status, 201, JSON.stringify(j.body));
  assert.deepEqual(j.body.data.extra, { partido_judicial: 'Murcia' }, 'solo claves válidas');
  const p = await call(dir.createProfesional, { body: { tipo: 'PODER', first_name: 'Inversiones Sol SL', extra: { notario: 'Luis Gómez', fecha: '2026-01-10', protocolo: '123' } } });
  assert.equal(p.status, 201);
  assert.equal((await call(dir.createProfesional, { body: { tipo: 'MARCIANO', first_name: 'x' } })).status, 400);
  for (const tipo of dir.TIPOS_DIRECTORIO) {
    assert.equal((await call(dir.createProfesional, { body: { tipo, first_name: `Ficha ${tipo}` } })).status, 201, tipo);
  }

  // Editar sin mandar «extra» (formularios antiguos) no lo borra.
  const ed = await call(dir.updateProfesional, { params: { id: p.body.data.id }, body: { first_name: 'Inversiones Sol, S.L.' } });
  assert.equal(ed.body.data.extra.notario, 'Luis Gómez');

  let resumen = (await call(dir.resumenBaseDatos)).body.data;
  assert.equal(resumen.tipos.JUZGADO, 2);
  assert.equal(resumen.tipos.NOTARIA, 1);

  // A la papelera: deja de salir en la lista (y al crear expedientes), pero se recupera.
  assert.equal((await call(dir.deleteProfesional, { params: { id: j.body.data.id } })).status, 200);
  let lista = (await call(dir.getProfesionales, { query: { tipo: 'JUZGADO' } })).body.data;
  assert.equal(lista.some((x: any) => x.id === j.body.data.id), false);
  assert.equal((await call(dir.listarPapelera)).body.data.length, 1);
  // Borrar del todo solo desde la papelera; y otro despacho no puede tocarla.
  assert.equal((await call(dir.borrarDefinitivo, { params: { id: p.body.data.id } })).status, 404, 'no está en la papelera');
  assert.equal((await call(dir.restaurarFicha, { params: { id: j.body.data.id }, org: otraOrg })).status, 404);
  assert.equal((await call(dir.restaurarFicha, { params: { id: j.body.data.id } })).status, 200);
  lista = (await call(dir.getProfesionales, { query: { tipo: 'JUZGADO' } })).body.data;
  assert.ok(lista.some((x: any) => x.id === j.body.data.id));
  await call(dir.deleteProfesional, { params: { id: j.body.data.id } });
  assert.equal((await call(dir.borrarDefinitivo, { params: { id: j.body.data.id } })).status, 200);
  assert.equal((await pool.query(`SELECT 1 FROM directorio_profesionales WHERE id=$1`, [j.body.data.id])).rowCount, 0);

  // Buscar ficha: en todos los tipos y en clientes, solo de este despacho.
  await pool.query(`INSERT INTO entities (first_name, last_name, nif_cif, organizacion_id) VALUES ('Marta', 'Coll Inversiones', 'BD-11111111H', $1)`, [org]);
  const encontrados = (await call(dir.buscarFicha, { query: { q: 'inversiones' } })).body.data;
  assert.ok(encontrados.some((x: any) => x.tipo === 'PODER'));
  assert.ok(encontrados.some((x: any) => x.tipo === 'CLIENTE'));
  assert.equal((await call(dir.buscarFicha, { query: { q: 'inversiones' }, org: otraOrg })).body.data.length, 0);
  resumen = (await call(dir.resumenBaseDatos, { org: otraOrg })).body.data;
  assert.equal(resumen.tipos.PODER, 0);
});

test('base de datos: importar desde Excel sin duplicar (NIF, nombre, dentro del archivo y a la vez)', { skip }, async () => {
  const filas = [
    { tipo: 'ABOGADO', first_name: 'Álvaro', last_name: 'Collado Pérez', num_colegiado: '1234' },
    { tipo: 'ABOGADO', first_name: 'ALVARO', last_name: 'COLLADO PEREZ' }, // el mismo, escrito distinto
    { tipo: 'CONTRARIO', first_name: 'COFIDIS SUCURSAL EN ESPAÑA', nif_cif: 'W0000001A' },
    { tipo: 'CONTRARIO', first_name: 'Cofidis', nif_cif: 'w0000001a' }, // mismo NIF
    { tipo: 'JUZGADO', first_name: 'TRIBUNAL DE INSTANCIA. SECCION CIVIL. PLAZA Nº 9 DE VIGO', address_town: 'VIGO' },
    { tipo: 'ABOGADO', first_name: '' }, // sin nombre → error de esa fila
    { tipo: 'NADA', first_name: 'x' },
  ];
  const r = await call(dir.importarFichas, { body: { filas } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.data.creadas, 3);
  assert.equal(r.body.data.omitidas, 2);
  assert.equal(r.body.data.totalErrores, 2);
  assert.deepEqual(r.body.data.porTipo, { ABOGADO: 1, CONTRARIO: 1, JUZGADO: 1 });

  // Otra vez el mismo archivo: no se duplica nada.
  assert.equal((await call(dir.importarFichas, { body: { filas } })).body.data.creadas, 0);

  // «Completar»: rellena lo que falta y no pisa lo que ya había.
  const c = await call(dir.importarFichas, { body: { duplicados: 'completar', filas: [
    { tipo: 'ABOGADO', first_name: 'Alvaro', last_name: 'Collado Perez', num_colegiado: '9999', email: 'alvaro@example.com' },
  ] } });
  assert.equal(c.body.data.completadas, 1);
  const { rows: [abogado] } = await pool.query(`SELECT num_colegiado, email, origen FROM directorio_profesionales WHERE organizacion_id=$1 AND tipo='ABOGADO' AND num_colegiado IS NOT NULL`, [org]);
  assert.deepEqual(abogado, { num_colegiado: '1234', email: 'alvaro@example.com', origen: 'importacion' });

  // Dos personas importando lo mismo a la vez: cada ficha una sola vez.
  const nuevas = Array.from({ length: 40 }, (_, i) => ({ tipo: 'PROCURADOR', first_name: `Procurador ${i}` }));
  const [a, b] = await Promise.all([call(dir.importarFichas, { body: { filas: nuevas } }), call(dir.importarFichas, { body: { filas: nuevas } })]);
  assert.equal(a.body.data.creadas + b.body.data.creadas, 40);
  assert.equal((await pool.query(`SELECT COUNT(*)::int AS n FROM directorio_profesionales WHERE organizacion_id=$1 AND tipo='PROCURADOR' AND first_name LIKE 'Procurador %'`, [org])).rows[0].n, 40);

  // Lo de otro despacho no cuenta como duplicado (y no se ve).
  const otro = await call(dir.importarFichas, { org: otraOrg, body: { filas: [{ tipo: 'ABOGADO', first_name: 'Álvaro', last_name: 'Collado Pérez' }] } });
  assert.equal(otro.body.data.creadas, 1);
  assert.equal((await call(dir.getProfesionales, { query: { tipo: 'ABOGADO' }, org: otraOrg })).body.data.length, 1);

  // Límites: sin filas o demasiadas.
  assert.equal((await call(dir.importarFichas, { body: { filas: [] } })).status, 400);
  assert.equal((await call(dir.importarFichas, { body: { filas: Array.from({ length: 10_001 }, () => ({})) } })).status, 400);
  // Textos demasiado largos se recortan en vez de romper la importación entera.
  const largo = await call(dir.importarFichas, { body: { filas: [{ tipo: 'CONTACTO', first_name: 'Nombre muy largo '.repeat(20), nif_cif: 'X'.repeat(40) }] } });
  assert.equal(largo.body.data.creadas, 1);
});
