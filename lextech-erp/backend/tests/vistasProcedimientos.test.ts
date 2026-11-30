// Ejecutar con: npm test  (desde lextech-erp/backend)
//
// Correos de un procedimiento ya conocido (05/10/2026): "ASIGNO VISTA ...
// AUTOS 000945/2023" y después "REMITO INSTRUCTA" del mismo procedimiento se
// trataban como dos vistas nuevas, y "000945/2023" no se reconocía como
// "945/2023". Estas pruebas fijan la normalización y la clasificación.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeAutos, normalizeNig, extractProcedureRefs, clasificarSolicitud, Relacion } from '../src/services/vistasAutomation';

test('mismos autos escritos de formas distintas', () => {
  assert.equal(normalizeAutos('000945/2023'), '945/2023');
  assert.equal(normalizeAutos('945 / 2023'), '945/2023');
  assert.equal(normalizeAutos('Autos 945/23'), '945/2023');
  assert.equal(normalizeAutos('sin número'), null);
  assert.equal(normalizeNig('NIG 3003042120230012345'), '3003042120230012345');
});

test('extrae autos y NIG de un texto sin confundirlos con fechas', () => {
  const r = extractProcedureRefs('ASIGNO VISTA 06/10/2026 9:50 PLAZA 16 MURCIA AUTOS 000945/2023. NIG: 3003042120230012345');
  assert.deepEqual(r.autos, ['945/2023'], 'la fecha 06/10/2026 no es un número de autos');
  assert.ok(r.nigs.includes('3003042120230012345'));
});

const rel = (vistaFecha?: string): Relacion => ({
  autos: '945/2023', nig: null,
  expediente: { id: 'e1', anio: 2026, num_exp: 3, descripcion: null, num_autos: '000945/2023', cliente_nombre: null },
  vista: vistaFecha ? { id: 'v1', fecha_vista: vistaFecha, agenda_event_id: 'a1', juzgado: null } : null,
});

test('clasificación de los correos', () => {
  const d = new Date('2026-10-06T07:50:00Z');
  assert.equal(clasificarSolicitud(true, d, null), 'vista', 'señalamiento de un procedimiento desconocido: vista nueva');
  assert.equal(clasificarSolicitud(true, d, rel()), 'vista', 'expediente existente sin vista aceptada: vista nueva de ese expediente');
  assert.equal(clasificarSolicitud(true, d, rel('2026-10-06T07:50:00Z')), 'documentacion', 'mismo señalamiento repetido (p.ej. remisión): documentación');
  assert.equal(clasificarSolicitud(true, d, rel('2026-09-30T08:00:00Z')), 'cambio', 'mismos autos, otra fecha: cambio de la vista');
  assert.equal(clasificarSolicitud(false, null, rel()), 'documentacion', 'correo sin señalamiento de un procedimiento conocido: documentación');
  assert.equal(clasificarSolicitud(false, null, null), null, 'correo sin relación ni vista: nada que hacer');
});

// Regla del 06/10/2026: solo se avisa de una vista si el correo contiene la
// palabra "vista" Y un número de autos.
import { cumpleReglaVista } from '../src/services/vistasAutomation';

test('regla vista + autos', () => {
  assert.equal(cumpleReglaVista('ASIGNO VISTA 06/10/2026 9:50 PLAZA 16 MURCIA AUTOS 000945/2023').ok, true, 'señalamiento real');
  assert.equal(cumpleReglaVista('Nos vemos en la vista del 20/11/2026 a las 11:00').ok, false, 'habla de una vista pero sin autos');
  assert.equal(cumpleReglaVista('Apartamento con vista al mar, oferta hasta el 20/11/2026').ok, false, 'publicidad');
  assert.equal(cumpleReglaVista('Remito instructa de los autos 945/2023').ok, false, 'tiene autos pero no dice vista');
  assert.equal(cumpleReglaVista('Se señala vista para el 20/11/2026 a las 11:00 en el Juzgado nº 3', '512/2026').ok, true, 'autos leídos por la IA (p.ej. del PDF)');
  assert.equal(cumpleReglaVista('Entrevista el 20/11/2026, expediente 512/2026').ok, false, '"entrevista" no es "vista"');
  assert.equal(cumpleReglaVista('Revista jurídica nº 945/2023').ok, false, '"revista" no es "vista"');
});

// 08/10/2026: detectar mejor dónde se celebra y las cancelaciones.
import { extraerLugar, provinciaPorNig, localidadDeJuzgado, esTextoDeCancelacion, cancelaVista, extractWithPatterns } from '../src/services/vistasAutomation';

test('dónde se celebra: juzgado, sede y localidad', () => {
  assert.equal(extraerLugar('ASIGNO VISTA 06/10/2026 9:50 PLAZA 16 MURCIA AUTOS 000945/2023').juzgado, 'Tribunal de Instancia de Murcia, Plaza nº 16');
  const ti = extraerLugar('TRIBUNAL DE INSTANCIA DE ORIHUELA, Sección Civil, Plaza nº 2\nCédula de citación');
  assert.equal(ti.juzgado, 'Tribunal de Instancia de Orihuela, Sección Civil, Plaza nº 2');
  assert.equal(ti.localidad, 'Orihuela');
  const jpi = extraerLugar('JUZGADO DE PRIMERA INSTANCIA Nº 3 DE MURCIA\nCiudad de la Justicia, Avda. Ronda de Garay, 5, 30003 Murcia');
  assert.equal(jpi.juzgado, 'JUZGADO DE PRIMERA INSTANCIA Nº 3 DE MURCIA');
  assert.equal(jpi.localidad, 'Murcia');
  assert.match(jpi.direccion || '', /Ciudad de la Justicia/);
  assert.match(jpi.direccion || '', /Ronda de Garay, 5/);
  assert.equal(extraerLugar('Señalamiento JPI 4 de Cartagena, autos 12/2026').juzgado, 'Juzgado de Primera Instancia nº 4 de Cartagena');
  assert.equal(extraerLugar('Audiencia Provincial de Alicante, Sección 9ª, rollo 55/2026').juzgado, 'Audiencia Provincial de Alicante, Sección 9ª');
  assert.equal(extraerLugar('Domicilio: C/ Mayor 4, 03300 ORIHUELA').localidad, 'Orihuela');
  assert.equal(localidadDeJuzgado('Juzgado de Primera Instancia e Instrucción nº 2 de Orihuela'), 'Orihuela');
  assert.equal(localidadDeJuzgado('Juzgado de Primera Instancia e Instrucción'), null);
  assert.equal(provinciaPorNig('3003042120230012345'), 'Provincia de Murcia (según el NIG)');
  assert.equal(provinciaPorNig('0309942120230012345'), 'Provincia de Alicante (según el NIG)');
  // Sin IA: los patrones devuelven ya juzgado y localidad.
  const p = extractWithPatterns('VISTA 20/11/2027 10:00 PLAZA 3 ORIHUELA', 'Autos 77/2027');
  assert.equal(p.juzgado, 'Tribunal de Instancia de Orihuela, Plaza nº 3');
  assert.equal(p.localidad, 'Orihuela');
});

test('cancelaciones: suspensión de la misma vista sí; cambio de fecha no', () => {
  assert.equal(esTextoDeCancelacion('Se suspende la vista señalada para el día 12/10/2026 en los autos 945/2023'), true);
  assert.equal(esTextoDeCancelacion('El señalamiento del juicio queda sin efecto.'), true);
  assert.equal(esTextoDeCancelacion('SUSPENSIÓN VISTA AUTOS 945/2023'), true);
  assert.equal(esTextoDeCancelacion('Se suspende la vista y se señala nuevamente para el 20/11/2026'), false);
  assert.equal(esTextoDeCancelacion('Se aplaza la vista del 12/10/2026 al 20/11/2026'), false);
  assert.equal(esTextoDeCancelacion('Le recordamos la vista del 12/10/2026'), false);
  assert.equal(esTextoDeCancelacion('Cancelamos la suscripción a la revista'), false, 'sin acto procesal cerca');

  const vista = { fecha_vista: '2026-10-12T10:00:00Z' };
  const base = { es_vista: false, cancelada: false, fecha_vista: null } as any;
  assert.equal(cancelaVista({ ...base, fecha_vista: '2026-10-12' }, 'Se suspende la vista', vista), true, 'mismo día');
  assert.equal(cancelaVista({ ...base }, 'Se suspende la vista', vista), true, 'sin fecha en el correo: la vista de esos autos');
  assert.equal(cancelaVista({ ...base, fecha_vista: '2026-10-19' }, 'Se suspende la vista', vista), false, 'otro día: no es esa vista');
  assert.equal(cancelaVista({ ...base, cancelada: true, fecha_vista: '2026-10-12' }, 'Diligencia', vista), true, 'la IA lo detecta');
  assert.equal(cancelaVista({ ...base }, 'Se suspende la vista', null), false, 'sin vista aceptada no hay nada que cancelar');
});

// 08/10/2026: "Cambiamos de fecha la vista del 3 de nov con autos 901/25" se
// tomó por una cancelación.
import { esTextoDeCambioFecha } from '../src/services/vistasAutomation';

test('cambio de fecha sin fecha nueva NO es una cancelación', () => {
  const cambio = 'Cambiamos de fecha la vista del 3 de nov con autos 901/25';
  assert.equal(esTextoDeCambioFecha(cambio), true);
  assert.equal(esTextoDeCancelacion(cambio), false);
  const vista = { fecha_vista: '2026-11-03T09:00:00Z' };
  // Aunque la IA diga "cancelada", si habla de cambiar la fecha es un cambio.
  assert.equal(cancelaVista({ cancelada: true, cambio_fecha: false, fecha_vista: '2026-11-03' } as any, cambio, vista), false);
  assert.equal(cancelaVista({ cancelada: false, cambio_fecha: true, fecha_vista: null } as any, 'Le comunicamos la nueva fecha', vista), false);
  for (const t of ['Se aplaza la vista', 'Se traslada la vista al día 5', 'Reprogramación del señalamiento', 'Se modifica la hora de la vista', 'nuevo señalamiento para el juicio']) {
    assert.equal(esTextoDeCambioFecha(t), true, t);
  }
  // Cancelación real (texto del correo de prueba, con su errata).
  const canc = 'LAMENTAMOS INFORMAR QUE CANCELASMPS LA VISTA DE 1 DE NOV CON AUTOS 901/25';
  assert.equal(esTextoDeCambioFecha(canc), false);
  assert.equal(esTextoDeCancelacion(canc), true);
  assert.equal(cancelaVista({ cancelada: true, cambio_fecha: false, fecha_vista: '2026-11-01' } as any, canc, { fecha_vista: '2026-11-01T09:00:00Z' }), true);
});

// 08/10/2026: buscador del módulo Vistas.
import { coincideBusqueda } from '../src/services/vistasAutomation';

test('buscador de vistas', () => {
  const row = {
    subject: 'ASIGNO VISTA PLAZA 16 MURCIA', from_email: 'procurador@ejemplo.es', from_name: 'Procuradora García',
    expediente_ref: '2026/3', fecha_vista: '2026-11-01T09:00:00Z', decidido_por_nombre: 'Aimar',
    datos: { num_autos: '000945/2023', nig: 'NIG 3003042120230012345', juzgado: 'Tribunal de Instancia de Murcia, Plaza nº 16', localidad: 'Murcia', cliente: 'Pérez López' },
  };
  const si = (q: string) => assert.equal(coincideBusqueda(row, q), true, q);
  const no = (q: string) => assert.equal(coincideBusqueda(row, q), false, q);
  si('945/23'); si('945/2023'); si('000945/2023');
  si('3003042120230012345');
  si('murcia'); si('MURCIA plaza 16'); si('perez'); si('garcía'); si('2026/3'); si('procurador@ejemplo');
  si('1 de noviembre'); si('01/11/2026'); si('domingo');
  si('');
  no('946/2023'); no('cartagena'); no('murcia cartagena');
});

// 08/10/2026: mismo procedimiento/vista sin adjuntos → ni se muestra. Los logos
// de las firmas (image001.png...) no cuentan como adjuntos.
import { adjuntosReales } from '../src/services/vistasAutomation';

test('adjuntos reales: documentos sí, logos de firma no', () => {
  const row = (adj: any[]) => ({ attachments_json: JSON.stringify(adj) });
  assert.equal(adjuntosReales(row([])).length, 0);
  assert.equal(adjuntosReales(row([{ filename: 'image001.png', contentType: 'image/png', size: 4000 }])).length, 0, 'logo de Outlook');
  assert.equal(adjuntosReales(row([{ filename: 'Outlook-abc123.png', contentType: 'image/png', size: 300000 }])).length, 0, 'logo de Outlook grande');
  assert.equal(adjuntosReales(row([{ filename: 'icono.gif', contentType: 'image/gif', size: 2000 }])).length, 0, 'icono pequeño');
  assert.equal(adjuntosReales(row([{ filename: 'Diligencia ordenacion.pdf', contentType: 'application/pdf', size: 80000 }])).length, 1);
  assert.equal(adjuntosReales(row([{ filename: 'escrito.docx', contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 20000 }])).length, 1);
  assert.equal(adjuntosReales(row([{ filename: 'foto_contrato.jpg', contentType: 'image/jpeg', size: 900000 }])).length, 1, 'escaneo o foto');
  assert.equal(adjuntosReales(row([
    { filename: 'image001.png', contentType: 'image/png', size: 4000 },
    { filename: 'Auto.pdf', contentType: 'application/pdf', size: 120000 },
  ])).length, 1);
});

// 08/10/2026: "Del dia 3 de nov al 4 a la misma hora" (sin IA) se quedaba sin fecha.
import { extraerNuevaFecha } from '../src/services/vistasAutomation';

test('fecha nueva de un cambio, aunque venga incompleta', () => {
  const anterior = new Date('2026-11-03T09:00:00Z'); // 3 nov 2026, 10:00 en Madrid
  const t = (s: string) => extraerNuevaFecha(s, anterior);
  assert.deepEqual(t('Buenas le comentamos que hay un cambio de fechas para la vista con autos 901/25. Del dia 3 de nov al 4 a la misma hora'), { ymd: '2026-11-04', hm: '10:00' });
  assert.deepEqual(t('Se aplaza la vista del 03/11/2026 al 05/11/2026 a las 12:30'), { ymd: '2026-11-05', hm: '12:30' });
  assert.deepEqual(t('del 3/11 al 6/11'), { ymd: '2026-11-06', hm: '10:00' }, 'sin hora: la de la vista');
  assert.deepEqual(t('Se traslada la vista al día 10 de diciembre a las 9:15'), { ymd: '2026-12-10', hm: '09:15' });
  assert.deepEqual(t('la vista pasa al 7 de noviembre'), { ymd: '2026-11-07', hm: '10:00' });
  assert.deepEqual(extraerNuevaFecha('del 30 de diciembre al 2', new Date('2026-12-30T09:00:00Z')), { ymd: '2027-01-02', hm: '10:00' }, 'cambia de mes');
  assert.equal(t('Le recordamos la vista de los autos 901/25'), null);
});

test('correos de ChatGPT y otras IA no son vistas (30/11/2026)', async () => {
  const { esRemitenteIA } = await import('../src/services/vistasAutomation');
  assert.equal(esRemitenteIA('noreply@tm.openai.com', 'ChatGPT'), true);
  assert.equal(esRemitenteIA('no-reply@chatgpt.com', null), true);
  assert.equal(esRemitenteIA('noreply@sendgrid.net', 'ChatGPT'), true, 'nombre de IA desde un noreply');
  assert.equal(esRemitenteIA('claude.garcia@despacho.es', 'Claude García'), false, 'una persona que se llama Claude');
  assert.equal(esRemitenteIA('lexnet@justicia.es', 'LexNET'), false);
  // Sin IA: autos y fecha no bastan si no hay juzgado ni NIG (un resumen de ChatGPT).
  const resumen = extractWithPatterns('Resumen del caso', 'Preparar la vista de los autos 123/2027 el 15/12/2027 a las 10:00. Revisar la demanda.');
  assert.equal(resumen.es_vista, false);
  const cedula = extractWithPatterns('VISTA 20/11/2027 10:00 PLAZA 3 ORIHUELA', 'Autos 77/2027');
  assert.equal(cedula.es_vista, true);
});
