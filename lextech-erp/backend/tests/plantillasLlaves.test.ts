// Ejecutar con: TEST_DATABASE_URL=postgres://... npm test   (desde lextech-erp/backend)
//
// Plantillas con {{llaves}} (03/12/2026): datos, {{#si}} (en línea, en bloque
// y anidados), {{#cada}} (fila de tabla y párrafo) y citas; y plantillas
// añadidas por el despacho (solo las ve ese despacho).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import AdmZip from 'adm-zip';

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = !TEST_DB && 'TEST_DATABASE_URL no definida (base de datos de pruebas desechable)';
if (TEST_DB) {
  process.env.DATABASE_URL = TEST_DB;
  process.env.PGSSL = process.env.PGSSL || 'false';
}

// Un párrafo; "¦" parte el texto en varios trozos (runs), como hace Word.
const p = (texto: string) => `<w:p>${texto.split('¦').map((t) => `<w:r><w:t xml:space="preserve">${t.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</w:t></w:r>`).join('')}</w:p>`;
const celda = (texto: string) => `<w:tc>${p(texto)}</w:tc>`;

function docx(cuerpo: string): Buffer {
  const zip = new AdmZip();
  zip.addFile('[Content_Types].xml', Buffer.from('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'));
  zip.addFile('word/document.xml', Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="w"><w:body>${cuerpo}<w:sectPr/></w:body></w:document>`, 'utf-8'));
  return zip.toBuffer();
}
const texto = (b: Buffer) => new AdmZip(b).getEntry('word/document.xml')!.getData().toString('utf-8')
  .split('</w:p>').map((x) => x.replace(/<[^>]+>/g, '')).filter((x) => x.trim()).map((x) => x.replace(/&amp;/g, '&'));

const PLANTILLA = docx([
  p('A LA {{Organo_¦Judicial}}{{#si Tipo="ADOPCION"}} QUE POR TURNO CORRESPONDA{{/si}}'),
  p('{{#si Tipo="REVISION|ADAPTACION"}}'),
  p('N.I.G.: {{General_Expedientes_NIG}}'),
  p('{{#si Plural="SI"}}'),
  p('Curatela plural: {{Funcionamiento_Plural}}'),
  p('{{/si}}'),
  p('{{/si}}'),
  p('Cliente: {{Clientes_Nombre}}, con cita {{traje a medida}}.'),
  `<w:tbl><w:tr>${celda('Acto')}${celda('Tipo')}</w:tr><w:tr>${celda('{{#cada Actos_Apoyo}}{{Acto_Descripcion}}')}${celda('{{Acto_Tipo}}{{/cada}}')}</w:tr></w:tbl>`,
  p('{{#cada Documentos}}DOCUMENTO Nº {{Doc_Numero}}.- {{Doc_Descripcion}}{{/cada}}'),
  p('Fdo. abogado{{#si Procurador=“SI”}} y procurador{{/si}}'),
].join(''));

test('llaves: los campos que se preguntan, con sus opciones y cuándo hacen falta', async () => {
  const { camposDePlantilla } = await import('../src/services/plantillasWord');
  const { estructuraLlaves } = await import('../src/services/plantillasLlaves');
  const campos = camposDePlantilla(PLANTILLA);
  for (const c of ['Tipo', 'Plural', 'Procurador', 'Actos_Apoyo', 'Documentos', 'Organo_Judicial', 'General_Expedientes_NIG', 'Clientes_Nombre', 'Funcionamiento_Plural']) assert.ok(campos.includes(c), c);
  for (const c of ['Acto_Descripcion', 'Acto_Tipo', 'Doc_Numero', 'Doc_Descripcion']) assert.ok(!campos.includes(c), `${c} va dentro de su lista`);
  assert.ok(!campos.some((c) => /traje/.test(c)), 'una cita no es un campo');
  const e = estructuraLlaves(PLANTILLA);
  assert.deepEqual(e.condiciones.get('TIPO')!.opciones, ['ADOPCION', 'REVISION', 'ADAPTACION']);
  assert.deepEqual(e.listas.get('ACTOS_APOYO')!.columnas, ['Acto_Descripcion', 'Acto_Tipo']);
  assert.deepEqual(e.listas.get('DOCUMENTOS')!.columnas, ['Doc_Descripcion'], 'el número sale solo');
  assert.equal(e.visibleSi.get('CLIENTES_NOMBRE'), undefined, 'sale siempre');
  assert.deepEqual(e.visibleSi.get('FUNCIONAMIENTO_PLURAL'), [[{ clave: 'TIPO', opciones: ['REVISION', 'ADAPTACION'] }, { clave: 'PLURAL', opciones: ['SI'] }]]);
});

test('llaves: se resuelven los bloques, las listas y los datos', async () => {
  const { rellenarPlantilla } = await import('../src/services/plantillasWord');
  const adopcion = texto(rellenarPlantilla(PLANTILLA, {
    Tipo: 'Adopción', Organo_Judicial: 'SECCIÓN CIVIL', Clientes_Nombre: 'Ana & Luis', Procurador: 'Sí', Plural: 'Sí',
    Actos_Apoyo: 'Banco | Asistencia\nVenta | Representación', Documentos: 'Poder\nDNI',
  }));
  assert.deepEqual(adopcion, [
    'A LA SECCIÓN CIVIL QUE POR TURNO CORRESPONDA',
    'Cliente: Ana & Luis, con cita «traje a medida».',
    'Acto', 'Tipo', 'Banco', 'Asistencia', 'Venta', 'Representación',
    'DOCUMENTO Nº 1.- Poder', 'DOCUMENTO Nº 2.- DNI',
    'Fdo. abogado y procurador',
  ]);
  const revision = texto(rellenarPlantilla(PLANTILLA, { Tipo: 'REVISION', Plural: 'No', General_Expedientes_NIG: '123', Procurador: 'NO', Actos_Apoyo: '', Documentos: '' }));
  assert.ok(revision.includes('N.I.G.: 123'));
  assert.ok(!revision.some((x) => /Curatela plural|TURNO|procurador|DOCUMENTO/.test(x)), revision.join(' / '));
  assert.ok(!revision.some((x) => /\{\{[#/]/.test(x)), 'no quedan {{#si}} decididos');
  // Lo que no se ha rellenado sale tal cual estaba en la plantilla, no un hueco.
  assert.ok(revision.includes('A LA {{Organo_Judicial}}'), revision.join(' / '));
  assert.ok(revision.includes('Cliente: {{Clientes_Nombre}}, con cita «traje a medida».'));
  // Sin lista: queda una fila con sus {{Campo}} para completarla en Word.
  const sinLista = texto(rellenarPlantilla(PLANTILLA, { Tipo: 'ADOPCION' }));
  assert.ok(sinLista.includes('{{Acto_Descripcion}}') && sinLista.some((x) => x.includes('{{Doc_Descripcion}}')), sinLista.join(' / '));
  // Una opción sin elegir no cuenta como «No»: su trozo se queda con sus marcas, como se escribió.
  assert.ok(sinLista.includes('Fdo. abogado{{#si Procurador=“SI”}} y procurador{{/si}}'), sinLista.join(' / '));
  // Una fila con una celda sin escribir: esa variable se queda a la vista.
  const celdaVacia = texto(rellenarPlantilla(PLANTILLA, { Tipo: 'ADOPCION', Actos_Apoyo: 'Banco | ' }));
  assert.ok(celdaVacia.includes('Banco') && celdaVacia.includes('{{Acto_Tipo}}'), celdaVacia.join(' / '));
  // Sin nada elegido, todo el escrito se queda como la plantilla (no desaparece).
  const nada = texto(rellenarPlantilla(PLANTILLA, {}));
  assert.ok(nada.includes('{{#si Tipo="REVISION|ADAPTACION"}}') && nada.includes('Curatela plural: {{Funcionamiento_Plural}}'), nada.join(' / '));
  // El resultado sigue siendo un XML bien formado (mismas etiquetas abiertas que cerradas).
  const xml = new AdmZip(rellenarPlantilla(PLANTILLA, { Tipo: 'ADAPTACION', Plural: 'SI' })).getEntry('word/document.xml')!.getData().toString('utf-8');
  for (const tag of ['w:p', 'w:r', 'w:t', 'w:tr', 'w:tc', 'w:tbl']) {
    const abre = (xml.match(new RegExp(`<${tag}[ >]`, 'g')) || []).length, cierra = (xml.match(new RegExp(`</${tag}>`, 'g')) || []).length;
    assert.equal(abre, cierra, tag);
  }
});

test('relleno: no cambia el formato y lo que falta se queda como estaba', async () => {
  const { rellenarPlantilla } = await import('../src/services/plantillasWord');
  const PPR = '<w:pPr><w:jc w:val="both"/><w:ind w:firstLine="709"/></w:pPr>';
  const RPR = '<w:rPr><w:b/><w:sz w:val="26"/></w:rPr>';
  const intacto = `<w:p>${PPR}<w:r>${RPR}<w:t>Párrafo sin variables.</w:t></w:r></w:p>`;
  const MN = docx([
    intacto,
    `<w:p w14:paraId="1A2B3C4D">${PPR}<w:r><w:t xml:space="preserve">HECHOS: </w:t></w:r><w:r>${RPR}<w:t>«Hechos_Texto»</w:t></w:r><w:r><w:t xml:space="preserve"> fin.</w:t></w:r></w:p>`,
    `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>«Lista_Texto»</w:t></w:r></w:p>`,
    p('NIF: «Clientes_NIF» y nombre «Clientes_Nombre».'),
  ].join(''));
  const salida = rellenarPlantilla(MN, { Hechos_Texto: 'Uno.\nDos.\n\nTres.', Lista_Texto: 'a\nb', Clientes_Nombre: 'Ana' });
  const xml = new AdmZip(salida).getEntry('word/document.xml')!.getData().toString('utf-8');
  // Lo que no tenía variables no se toca ni un carácter.
  assert.ok(xml.includes(intacto));
  // Varias líneas → varios párrafos, cada uno con el mismo párrafo (justificado,
  // sangría) y la misma letra (negrita, tamaño); sin <w:br/> que estire las líneas.
  const parrafos = xml.split('</w:p>');
  for (const linea of ['Uno.', 'Dos.', 'Tres.']) {
    const par = parrafos.find((x) => x.includes(`>${linea}<`))!;
    assert.ok(par.includes(PPR) && par.includes(`${RPR}<w:t xml:space="preserve">${linea}`), linea);
  }
  assert.equal((xml.match(/w14:paraId=/g) || []).length, 1, 'los párrafos nuevos no repiten el id');
  assert.ok(texto(salida).includes('HECHOS: Uno.') && texto(salida).includes('Tres. fin.'));
  // En una lista numerada no se crean puntos nuevos: salto de línea.
  assert.ok(/>a<\/w:t><w:br\/><w:t xml:space="preserve">b</.test(xml));
  // Sin valor: la variable tal cual, no un hueco.
  assert.ok(texto(salida).includes('NIF: «Clientes_NIF» y nombre Ana.'));
  // Mismas etiquetas abiertas que cerradas.
  for (const tag of ['w:p', 'w:r', 'w:t']) {
    assert.equal((xml.match(new RegExp(`<${tag}[ >]`, 'g')) || []).length, (xml.match(new RegExp(`</${tag}>`, 'g')) || []).length, tag);
  }
});

let pool: any;
let org: string;
let otraOrg: string;

before(async () => {
  if (skip) return;
  ({ default: pool } = await import('../src/config/database'));
  const { runMigrations } = await import('../src/config/migrations');
  await runMigrations();
  org = (await pool.query(`INSERT INTO organizaciones (nombre) VALUES ('Plantillas A') RETURNING id`)).rows[0].id;
  otraOrg = (await pool.query(`INSERT INTO organizaciones (nombre) VALUES ('Plantillas B') RETURNING id`)).rows[0].id;
});
after(async () => { if (pool) await pool.end(); });

test('plantillas añadidas: solo para su despacho, se sustituyen por nombre y se rellenan', { skip }, async () => {
  const pr = await import('../src/services/plantillasPropias');
  const files = await import('../src/controllers/filesController');
  const a = await pr.guardarPropia(org, 'Medidas de apoyo.docx', PLANTILLA, '', 'u1');
  assert.match(a.ref, /^propia:\d+$/);
  // Mismo nombre otra vez (o dos a la vez): se sustituye, no se duplica.
  await Promise.all([pr.guardarPropia(org, 'Medidas de apoyo.docx', PLANTILLA, '', 'u2'), pr.guardarPropia(org, 'Medidas de apoyo.docx', PLANTILLA, '', 'u3')]);
  assert.equal((await pr.listarPropias(org)).length, 1);
  await assert.rejects(pr.guardarPropia(org, 'virus.exe', Buffer.from('MZ'), '', 'u1'), /Word/);
  await assert.rejects(pr.guardarPropia(org, 'falso.docx', Buffer.from('no soy un zip'), '', 'u1'), /válido/);
  await assert.rejects(pr.guardarPropia(org, 'vacio.docx', Buffer.alloc(0), '', 'u1'), /vacío/);
  // Rutas raras en la carpeta: se limpian.
  assert.equal(pr.carpetaSegura('../../etc//Civil/./Familia'), 'etc/Civil/Familia');

  // Otro despacho no la ve ni la puede abrir con su ref.
  assert.equal((await pr.listarPropias(otraOrg)).length, 0);
  assert.equal(await files.rutaPlantillaOrg(otraOrg, a.ref), null);
  assert.equal(await pr.borrarPropia(otraOrg, a.ref), false);
  const ruta = await files.rutaPlantillaOrg(org, a.ref);
  assert.ok(ruta && ruta.endsWith('.docx'));
  assert.equal(await files.nombrePlantillaOrg(org, a.ref), 'Medidas de apoyo.docx');

  // Se rellena como cualquier otra: los campos llevan sus opciones y cuándo salen.
  const { camposPlantilla } = await import('../src/controllers/plantillasController');
  const r: any = await new Promise((resolve) => {
    const res: any = { status() { return res; }, json(b: any) { resolve(b); return res; } };
    camposPlantilla({ query: { path: a.ref }, organizacionId: org, organizacionRol: 'propietario', auth: { userId: 'u1' } }, res);
  });
  assert.equal(r.success, true, JSON.stringify(r));
  const tipo = r.data.campos.find((c: any) => c.nombre === 'Tipo');
  assert.equal(tipo.grupo, 'Opciones del escrito');
  assert.deepEqual(tipo.formato, { tipo: 'opciones', opciones: ['ADOPCION', 'REVISION', 'ADAPTACION'] });
  assert.equal(r.data.campos[0].decide, true, 'lo que decide va primero');
  assert.deepEqual(r.data.campos.find((c: any) => c.nombre === 'Plural').formato, { tipo: 'si_no' });
  assert.deepEqual(r.data.campos.find((c: any) => c.nombre === 'Actos_Apoyo').formato, { tipo: 'lista', columnas: ['Acto_Descripcion', 'Acto_Tipo'] });

  assert.equal(await pr.borrarPropia(org, a.ref), true);
  assert.equal(await files.rutaPlantillaOrg(org, a.ref), null);
});
