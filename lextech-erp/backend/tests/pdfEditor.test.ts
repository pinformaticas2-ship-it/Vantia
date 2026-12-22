// Ejecutar con: TEST_DATABASE_URL=postgres://... npm test   (desde lextech-erp/backend)
//
// Editor de PDF de Dominica (09/12/2026): anotaciones, formulario y páginas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from 'pdf-lib';

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = !TEST_DB && 'TEST_DATABASE_URL no definida (base de datos de pruebas desechable)';
if (TEST_DB) { process.env.DATABASE_URL = TEST_DB; process.env.PGSSL = process.env.PGSSL || 'false'; }

// PNG de 1×1 (una «firma» mínima).
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

async function pdfDePrueba() {
  const pdf = await PDFDocument.create();
  const f = await pdf.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < 3; i++) pdf.addPage([595, 842]).drawText(`Página ${i + 1}`, { x: 50, y: 800, font: f, size: 14 });
  const form = pdf.getForm();
  form.createTextField('nombre').addToPage(pdf.getPage(0), { x: 50, y: 700, width: 200, height: 20 });
  form.createCheckBox('acepto').addToPage(pdf.getPage(0), { x: 50, y: 650, width: 15, height: 15 });
  return Buffer.from(await pdf.save());
}

test('editor de PDF: anota, rellena, firma, gira y quita páginas', { skip }, async () => {
  const { aplicarEdicion } = await import('../src/services/pdfEditor');
  const salida = await aplicarEdicion(await pdfDePrueba(), {
    anotaciones: [
      { tipo: 'texto', pagina: 0, x: 60, y: 600, tam: 12, texto: 'Recibido el 9 de diciembre · Ñoño “ok” 😀' },
      { tipo: 'resaltado', pagina: 0, x1: 40, y1: 790, x2: 200, y2: 815 },
      { tipo: 'trazo', pagina: 1, puntos: [[50, 50], [80, 90], [120, 60]], grosor: 2 },
      { tipo: 'marca', pagina: 1, x: 300, y: 300, tam: 16 },
      { tipo: 'imagen', pagina: 2, x: 100, y: 100, w: 150, h: 50, png: PNG },
      { tipo: 'texto', pagina: 99, x: 0, y: 0, tam: 12, texto: 'página que no existe: se ignora' },
    ],
    campos: { nombre: 'Carmen Valero', acepto: true, 'no-existe': 'x' },
    rotar: { 1: 90 },
    quitar: [2],
  });
  const pdf = await PDFDocument.load(salida);
  assert.equal(pdf.getPageCount(), 2, 'se quitó la tercera');
  assert.equal(pdf.getPage(1).getRotation().angle, 90);
  const form = pdf.getForm();
  assert.equal(form.getTextField('nombre').getText(), 'Carmen Valero');
  assert.equal(form.getCheckBox('acepto').isChecked(), true);
  assert.ok(salida.length > 1000);
});

test('editor de PDF: no deja quitar todas las páginas', { skip }, async () => {
  const { aplicarEdicion } = await import('../src/services/pdfEditor');
  await assert.rejects(aplicarEdicion(await pdfDePrueba(), { quitar: [0, 1, 2] }), /todas las páginas/);
});
