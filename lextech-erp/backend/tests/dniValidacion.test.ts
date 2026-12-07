// Lectura fiable del DNI (07/12/2026): MRZ con dígitos de control, letra,
// código postal ↔ provincia, nacionalidad y conciliación de lecturas.
// No necesita base de datos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leerMrz, digitoControl, nifValido, conciliar, nacionalidad, cpCuadraConProvincia, fechaMrz } from '../src/services/dniValidacion';

// MRZ del DNI de muestra que publica la Policía (Carmen Española Española).
const l2sinGlobal = '8001014F2501017ESP<<<<<<<<<<<';
const l1 = 'IDESPBAA000589599999999R<<<<<<';
const global = digitoControl(l1.slice(5, 30) + l2sinGlobal.slice(0, 7) + l2sinGlobal.slice(8, 15) + l2sinGlobal.slice(18, 29));
const MUESTRA = [l1, l2sinGlobal + global, 'ESPANOLA<ESPANOLA<<CARMEN<<<<<'];

test('dígito de control ICAO', () => {
  assert.equal(digitoControl('BAA000589'), 5);
  assert.equal(digitoControl('800101'), 4);
  assert.equal(digitoControl('250101'), 7);
});

test('MRZ del DNI: verificada, con fechas AAMMDD bien leídas', () => {
  const m = leerMrz(MUESTRA)!;
  assert.ok(m.verificada);
  assert.equal(m.nif, '99999999R');
  assert.equal(m.nacimiento, '1980-01-01');
  assert.equal(m.caducidad, '2025-01-01');
  assert.equal(m.sexo, 'F');
  assert.equal(m.nacionalidad, 'ESP');
  assert.equal(m.apellidos, 'ESPANOLA ESPANOLA');
  assert.equal(m.nombre, 'CARMEN');
  assert.equal(m.tipo, 'DNI');
});

test('MRZ con confusiones del OCR (O por 0) y espacios: se corrige y sigue cuadrando', () => {
  const m = leerMrz([MUESTRA[0], MUESTRA[1].replace('800101', '8OO1O1').replace(/</g, '< '), MUESTRA[2]])!;
  assert.ok(m.verificada);
  assert.equal(m.nacimiento, '1980-01-01');
});

test('MRZ con un dígito mal leído: no se da por verificada', () => {
  const m = leerMrz([MUESTRA[0], MUESTRA[1].replace('8001014', '8001024'), MUESTRA[2]])!;
  assert.equal(m.verificada, false);
  assert.equal(m.controles.nacimiento, false);
});

test('letra del DNI y NIE', () => {
  assert.equal(nifValido('00000000t'), '00000000T');
  assert.equal(nifValido('00000000A'), null);
  assert.equal(nifValido('X1234567L'), 'X1234567L');
});

test('nacionalidad: ESP → Española', () => {
  assert.equal(nacionalidad('Esp'), 'Española');
  assert.equal(nacionalidad('ESPAÑOLA'), 'Española');
  assert.equal(nacionalidad('MAR'), 'Marroquí');
});

test('código postal: tiene que existir y cuadrar con la provincia', () => {
  assert.ok(cpCuadraConProvincia('03300', 'ALICANTE'));
  assert.ok(cpCuadraConProvincia('03300', 'Alacant'));
  assert.ok(cpCuadraConProvincia('15001', 'A Coruña'));
  assert.equal(cpCuadraConProvincia('28001', 'Alicante'), false);
});

test('conciliar: la MRZ manda, la IA pone las tildes y el CP inventado se descarta', () => {
  const r = conciliar([
    { origen: 'Gemini vision', datos: { first_name: 'Carmen', last_name: 'Española Española', nif_cif: '99999999R', nationality: 'Esp', address_town: 'Madrid', address_province: 'MADRID', address_cp: '00000', gender: 'F' } },
    { origen: 'OCR', datos: { first_name: 'CARMFN', birth_date: '1908-01-01', address_cp: '03300' } },
  ], leerMrz(MUESTRA));
  assert.equal(r.datos.first_name, 'Carmen');
  assert.equal(r.datos.last_name, 'Española Española');
  assert.equal(r.fuentes.nif_cif, 'MRZ verificada');
  assert.equal(r.datos.birth_date, '1980-01-01');
  assert.equal(r.datos.nationality, 'Española');
  assert.equal(r.datos.address_province, 'Madrid');
  assert.equal(r.datos.address_cp, null, 'ni 00000 ni un CP de Alicante para Madrid');
  assert.ok(r.comprobaciones.find((c) => c.clave === 'mrz')?.ok);
  assert.equal(r.comprobaciones.find((c) => c.clave === 'vigente')?.ok, false, 'la muestra caducó en 2025');
});

test('conciliar: si la IA lee mal el nombre, manda la MRZ', () => {
  const r = conciliar([{ origen: 'Gemini vision', datos: { first_name: 'Carmela', last_name: 'Española' } }], leerMrz(MUESTRA));
  assert.equal(r.datos.first_name, 'Carmen');
  assert.equal(r.datos.last_name, 'Espanola Espanola');
});

test('conciliar sin MRZ: CP válido de la provincia se queda y da la provincia si falta', () => {
  const r = conciliar([{ origen: 'Gemini vision', datos: { nif_cif: '00000000T', address_cp: '03300', address_town: 'Orihuela' } }], null);
  assert.equal(r.datos.address_cp, '03300');
  assert.equal(r.datos.address_province, 'Alicante');
  assert.equal(fechaMrz('991231'), '1999-12-31');
});

test('MRZ copiada por la IA con un «<» de más y la línea de nombres cortada: se verifica igual', () => {
  // Salida real de Gemini con un DNI inventado (07/12/2026).
  const m = leerMrz(['IDESPAAA000001100000000T<<<<<<', '8503150F3101012ESP<<<<<<<<<<<<1', 'EJEMPLO'])!;
  assert.ok(m.verificada, JSON.stringify(m.controles));
  assert.equal(m.nif, '00000000T');
  assert.equal(m.nacimiento, '1985-03-15');
  assert.equal(m.nombre, null);
});
