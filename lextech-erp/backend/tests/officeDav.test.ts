// Ejecutar con: TEST_DATABASE_URL=postgres://... npm test   (desde lextech-erp/backend)
//
// Abrir y guardar en Office de escritorio sin instalar nada (09/12/2026):
// enlace firmado para el WebDAV (services/officeDav) y esquema según la extensión.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = !TEST_DB && 'TEST_DATABASE_URL no definida (base de datos de pruebas desechable)';
if (TEST_DB) {
  process.env.DATABASE_URL = TEST_DB;
  process.env.PGSSL = process.env.PGSSL || 'false';
  process.env.OFFICE_DAV_SECRET = 'secreto-de-prueba';
}

test('enlace firmado: se lee, no se puede manipular y caduca', { skip }, async () => {
  const { firmarDav, leerDav } = await import('../src/services/officeDav');
  const t = firmarDav({ k: 'c', f: 'archivo-1', p: 'expediente-1', u: 'user_a', o: 'org-1' });
  const o = leerDav(t)!;
  assert.equal(o.f, 'archivo-1');
  assert.equal(o.u, 'user_a');
  assert.ok(o.e > Date.now() + 23 * 3600 * 1000, 'vale ~24 h (Word puede estar abierto todo el día)');
  // Cambiar el archivo, el despacho o la firma invalida el enlace.
  const [datos, firma] = t.split('.');
  const otro = Buffer.from(JSON.stringify({ ...o, f: 'archivo-de-otro' })).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  assert.equal(leerDav(`${otro}.${firma}`), null);
  assert.equal(leerDav(`${datos}.${firma.slice(1)}x`), null);
  assert.equal(leerDav('basura'), null);
  // Caducado.
  const viejo = Buffer.from(JSON.stringify({ ...o, e: Date.now() - 1000 })).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const crypto = await import('crypto');
  const clave = crypto.createHash('sha256').update('vantia-office-dav:secreto-de-prueba').digest('hex');
  const firmaVieja = crypto.createHmac('sha256', clave).update(viejo).digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  assert.equal(leerDav(`${viejo}.${firmaVieja}`), null);
  // El nombre de quien lo abre no viaja en el enlace.
  assert.equal(JSON.parse(Buffer.from(datos, 'base64').toString()).n, undefined);
});

test('esquema de Office según la extensión', { skip }, async () => {
  const { esquemaOffice } = await import('../src/services/officeDav');
  assert.equal(esquemaOffice('Demanda.DOCX'), 'ms-word');
  assert.equal(esquemaOffice('cuentas.xlsx'), 'ms-excel');
  assert.equal(esquemaOffice('vista.pptx'), 'ms-powerpoint');
  assert.equal(esquemaOffice('escrito.pdf'), null);
  assert.equal(esquemaOffice('foto.jpg'), null);
});
