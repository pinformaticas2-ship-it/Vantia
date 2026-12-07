// Ejecutar con: TEST_DATABASE_URL=postgres://... npm test   (desde lextech-erp/backend)
//
// Plantillas integradas (DocPlant) (07/12/2026): un despacho nuevo empieza sin
// plantillas; solo los que ya existían (plantillas_config.integradas) las ven.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = !TEST_DB && 'TEST_DATABASE_URL no definida (base de datos de pruebas desechable)';
if (TEST_DB) {
  process.env.DATABASE_URL = TEST_DB;
  process.env.PGSSL = process.env.PGSSL || 'false';
}

let pool: any;
const LOPD = 'Clientes/Clientes/Documento LOPD.docx';

before(async () => {
  if (skip) return;
  ({ default: pool } = await import('../src/config/database'));
  const { runMigrations } = await import('../src/config/migrations');
  await runMigrations();
});
after(async () => { if (pool) await pool.end(); });

test('despacho nuevo: sin plantillas integradas; uno antiguo, con ellas', { skip }, async () => {
  const { rutaPlantillaOrg } = await import('../src/controllers/filesController');
  const { elegirPlantilla } = await import('../src/services/docsBaseExpediente');
  const { desconectarCarpeta, configPlantillas } = await import('../src/services/plantillasNube');
  const nuevo = (await pool.query(`INSERT INTO organizaciones (nombre) VALUES ('Despacho recién creado') RETURNING id`)).rows[0].id;
  const antiguo = (await pool.query(`INSERT INTO organizaciones (nombre, plantillas_config) VALUES ('Despacho de antes', '{"integradas": true}') RETURNING id`)).rows[0].id;

  assert.equal(await rutaPlantillaOrg(nuevo, LOPD), null, 'el nuevo no puede abrir una integrada');
  assert.ok(await rutaPlantillaOrg(antiguo, LOPD), 'el antiguo sí');
  assert.equal(await elegirPlantilla(nuevo, 'lopd', { descripcion: 'Civil' }), null, 'sin plantillas, no hay LOPD automática');
  assert.ok(await elegirPlantilla(antiguo, 'lopd', { descripcion: 'Civil' }));

  // Conectar y desconectar la carpeta de la nube no le quita las integradas al antiguo.
  await pool.query(`UPDATE organizaciones SET plantillas_config = plantillas_config || '{"proveedor":"dropbox","carpetaPath":"/Plantillas"}' WHERE id = $1`, [antiguo]);
  assert.equal(await rutaPlantillaOrg(antiguo, LOPD), null, 'con carpeta propia, solo las suyas');
  await desconectarCarpeta(antiguo);
  assert.deepEqual(await configPlantillas(antiguo), { integradas: true });
  await desconectarCarpeta(nuevo);
  assert.deepEqual(await configPlantillas(nuevo), {});
});

test('la migración marca a los despachos existentes una sola vez', { skip }, async () => {
  const { runMigrations } = await import('../src/config/migrations');
  // Ya se ejecutó: un despacho creado después no recibe las integradas.
  const despues = (await pool.query(`INSERT INTO organizaciones (nombre) VALUES ('Después de la migración') RETURNING id`)).rows[0].id;
  await runMigrations();
  const { rows } = await pool.query(`SELECT plantillas_config FROM organizaciones WHERE id = $1`, [despues]);
  assert.equal(rows[0].plantillas_config.integradas, undefined);
});
