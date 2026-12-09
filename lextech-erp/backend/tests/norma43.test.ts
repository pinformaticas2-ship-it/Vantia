// Ejecutar con: npm test   (desde lextech-erp/backend; no necesita base de datos)
//
// Extractos bancarios Norma 43 (09/12/2026): cabecera, movimientos con
// conceptos complementarios, signo debe/haber, saldo calculado y final.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNorma43, esNorma43, ErrorNorma43 } from '../src/services/norma43';

const pad = (s: string | number, n: number, ch = ' ', izq = false) => (izq ? String(s).padStart(n, ch) : String(s).padEnd(n, ch));
const cifra = (v: number, n: number) => pad(Math.round(Math.abs(v) * 100), n, '0', true);
const mov = (f: string, signo: '1' | '2', imp: number, cc: string, r1: string, r2: string) =>
  '22' + '    ' + '1234' + f + f + cc + '000' + signo + cifra(imp, 14) + pad('0', 10, '0') + pad(r1, 12) + pad(r2, 16);

const extracto = [
  '11' + '2100' + '1234' + '0200123456' + '261201' + '261208' + '2' + cifra(1000, 14) + '978' + '3' + pad('DESPACHO EJEMPLO', 26) + '   ',
  mov('261202', '2', 1210, '04', '', 'TRANSF J PEREZ'),
  '23' + '01' + pad('TRANSFERENCIA DE JUAN PEREZ', 38) + pad('FRA HON-2026/045', 38),
  mov('261203', '1', 302.5, '03', 'RECIBO', 'IBERDROLA'),
  mov('261205', '1', 302.5, '03', 'RECIBO', 'IBERDROLA'),
  '33' + '2100' + '1234' + '0200123456' + '00002' + cifra(605, 14) + '00001' + cifra(1210, 14) + '2' + cifra(1605, 14) + '978' + '    ',
  '88' + pad('9', 18, '9') + cifra(0, 6),
].join('\r\n');

test('reconoce un fichero Norma 43 y descarta lo que no lo es', () => {
  assert.equal(esNorma43(extracto), true);
  assert.equal(esNorma43('Fecha;Concepto;Importe\n01/12/2026;X;10'), false);
  assert.throws(() => parseNorma43('hola'), ErrorNorma43);
});

test('lee cuenta, movimientos, signos y saldos', () => {
  const [c] = parseNorma43(extracto);
  assert.equal(c.clave, '210012340200123456');
  assert.equal(c.divisa, 'EUR');
  assert.equal(c.saldoInicial, 1000);
  assert.equal(c.saldoFinal, 1605);
  assert.deepEqual(c.avisos, []);
  assert.equal(c.movimientos.length, 3);
  const [ingreso, cargo1, cargo2] = c.movimientos;
  assert.equal(ingreso.fecha, '2026-12-02');
  assert.equal(ingreso.importe, 1210);
  assert.equal(ingreso.saldo, 2210);
  assert.equal(ingreso.concepto, 'TRANSFERENCIA DE JUAN PEREZ FRA HON-2026/045');
  assert.equal(cargo1.importe, -302.5);
  assert.equal(cargo2.saldo, 1605);
});

test('avisa si el saldo final del banco no cuadra', () => {
  const descuadrado = extracto.replace('2' + cifra(1605, 14) + '978', '2' + cifra(1700, 14) + '978');
  const [c] = parseNorma43(descuadrado);
  assert.equal(c.avisos.length, 1);
});
