import AdmZip from 'adm-zip';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { pathToFileURL } from 'url';
import { tieneLlaves, estructuraLlaves, marcarLlaves, resolverLlaves, nombresDeLlaves, devolverLlaves } from './plantillasLlaves';

// ── Plantillas Word con campos de MN Program (15/10/2026) ───────────────────
// Las plantillas del despacho (DocPlant) vienen de MN Program y marcan los
// datos como texto entre comillas angulares: «Contrarios_Nombre»,
// «Datos_del_Expediente_Ref._Expediente», «WIZINK_TAE_DEL_CONTRATO»...
// (unas pocas usan además campos MERGEFIELD de Word con esos mismos nombres).
// Aquí se buscan y se sustituyen directamente en el XML del .docx.
//
// Word suele partir un marcador en varios trozos de texto ("runs") por la
// ortografía o el formato: se reconstruye el texto de cada párrafo, se
// localizan los marcadores y se reescriben los trozos afectados, dejando el
// valor en el formato del primer trozo.

/** Un marcador es un nombre de campo de MN: sin espacios y con "_" (Grupo_Campo).
 *  «deudor cautivo», «BOE» y otras citas del propio texto legal se dejan. */
export const RE_MARCADOR = /«([^«»\s_]{1,60}_[^«»\s]{1,80})»/g;

/** Clave canónica: sin tildes, en mayúsculas y con "_" como único separador
 *  ("Ref._Expediente" y "Ref__Expediente" son el mismo campo). */
export function claveCanonica(nombre: string): string {
  return nombre
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

export const PARTES = /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/;

export const desescapar = (s: string) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
export const escapar = (s: string) => s
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export interface NodoTexto { ini: number; fin: number; abre: string; texto: string }

/** Nodos <w:t> de un fragmento de XML, agrupados por párrafo. */
export function nodosPorParrafo(xml: string): NodoTexto[][] {
  const grupos: NodoTexto[][] = [[]];
  const re = /<w:t(\s[^>]*)?>([^<]*)<\/w:t>|<\/w:p>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    if (m[0] === '</w:p>') { grupos.push([]); continue; }
    grupos[grupos.length - 1].push({ ini: m.index, fin: m.index + m[0].length, abre: `<w:t${m[1] || ''}>`, texto: desescapar(m[2]) });
  }
  return grupos.filter((g) => g.length);
}

/** Nombres de los campos que usa una parte del documento (en su forma original). */
function marcadoresDeXml(xml: string, out: Set<string>) {
  for (const grupo of nodosPorParrafo(xml)) {
    const texto = grupo.map((n) => n.texto).join('');
    for (const m of texto.matchAll(RE_MARCADOR)) out.add(m[1]);
  }
  for (const m of xml.matchAll(/MERGEFIELD\s+(?:&quot;)?([^\s\\<&"]+)/g)) out.add(m[1]);
}

/** Valor en XML de un run. Cada salto de línea deja una marca (SALTO) que
 *  luego pasa a ser un párrafo nuevo con el mismo formato (ver partirParrafos). */
function textoRun(valor: string) {
  // Imagen: "\u0001rId\u0001" → se cierra el texto, va el dibujo y se reabre.
  const img = valor.match(/^\u0001([^\u0001]+)\u0001$/);
  if (img) return `</w:t></w:r><w:r>${DIBUJOS.get(img[1]) || ''}</w:r><w:r><w:t xml:space="preserve">`;
  return valor.split(/\r?\n/).map(escapar).join(`</w:t>${SALTO}<w:t xml:space="preserve">`);
}

const SALTO = '\u0002';
// Lo que puede envolver un run dentro de un párrafo: si alguno queda abierto
// antes del salto, partir el párrafo lo rompería (entonces va un <w:br/>).
const CONTENEDORES = /<(\/?)w:(hyperlink|smartTag|sdt|sdtContent|fldSimple|ins|del|moveFrom|moveTo|customXml)\b[^>]*?(\/?)>/g;

/**
 * Un valor de varias líneas va en varios párrafos, con el formato del párrafo y
 * del texto donde estaba la variable (con <w:br/> Word estira las líneas de un
 * párrafo justificado). En listas numeradas, con salto de sección o dentro de
 * un enlace o un campo se deja el salto de línea.
 */
function partirParrafos(xml: string): string {
  let i: number;
  while ((i = xml.indexOf(SALTO)) >= 0) {
    const pIni = Math.max(xml.lastIndexOf('<w:p>', i), xml.lastIndexOf('<w:p ', i));
    const rIni = Math.max(xml.lastIndexOf('<w:r>', i), xml.lastIndexOf('<w:r ', i));
    let seguro = pIni >= 0 && rIni > pIni;
    let abreP = '', pPr = '', abreR = '', rPr = '';
    if (seguro) {
      const finAbreP = xml.indexOf('>', pIni) + 1;
      abreP = xml.slice(pIni, finAbreP).replace(/\s+w14:(paraId|textId)="[^"]*"/g, '');
      const tras = xml.slice(finAbreP, rIni);
      if (tras.startsWith('<w:pPr/>')) pPr = '<w:pPr/>';
      else if (/^<w:pPr[\s>]/.test(tras)) pPr = tras.slice(0, tras.indexOf('</w:pPr>') + 8);
      if (/<w:sectPr|<w:numPr/.test(pPr)) seguro = false;
      // Nada abierto entre el principio del párrafo y el run (enlaces, campos...).
      let abiertos = 0;
      for (const m of tras.slice(pPr.length).matchAll(CONTENEDORES)) if (!m[3]) abiertos += m[1] ? -1 : 1;
      const antes = xml.slice(pIni, i);
      const n = (re: RegExp) => (antes.match(re) || []).length;
      if (abiertos !== 0 || n(/w:fldCharType="begin"/g) !== n(/w:fldCharType="end"/g)) seguro = false;
      const finAbreR = xml.indexOf('>', rIni) + 1;
      abreR = xml.slice(rIni, finAbreR);
      rPr = xml.slice(finAbreR, i).match(/^<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] || '';
    }
    const nuevo = seguro ? `</w:r></w:p>${abreP}${pPr}${abreR}${rPr}` : '<w:br/>';
    xml = xml.slice(0, i) + nuevo + xml.slice(i + 1);
  }
  return xml;
}

// ── Imágenes (logo del despacho) ─────────────────────────────────────────────
export interface ImagenPlantilla { buffer: Buffer; mime: string }
const DIBUJOS = new Map<string, string>(); // rId → XML del dibujo (solo durante un relleno)
const EMU_PX = 9525;                       // 96 ppp
const MAX_ANCHO = 5 * 360000, MAX_ALTO = 2.5 * 360000; // 5 x 2,5 cm

/** Tamaño en píxeles de PNG, JPEG o GIF (lo que entiende cualquier Word). */
export function medidasImagen(b: Buffer): { w: number; h: number; ext: 'png' | 'jpeg' | 'gif' } | null {
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), ext: 'png' };
  if (b.length > 10 && b.toString('ascii', 0, 3) === 'GIF') return { w: b.readUInt16LE(6), h: b.readUInt16LE(8), ext: 'gif' };
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xc3) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7), ext: 'jpeg' };
      i += 2 + b.readUInt16BE(i + 2);
    }
  }
  return null;
}

function xmlDibujo(rId: string, cx: number, cy: number, id: number) {
  return `<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">`
    + `<wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Logo ${id}"/>`
    + `<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>`
    + `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">`
    + `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="logo"/><pic:cNvPicPr/></pic:nvPicPr>`
    + `<pic:blipFill><a:blip r:embed="${rId}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
    + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>`
    + `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`;
}

function sustituirEnXml(xml: string, valores: Map<string, string>): string {
  // 1) Campos MERGEFIELD de Word: se quita el código del campo y se deja solo
  //    su resultado (que suele ser el propio «Campo», que se sustituye luego).
  //    Así Word no vuelve a poner el nombre del campo al actualizar campos.
  xml = xml.replace(/<w:fldSimple\b[^>]*w:instr="\s*MERGEFIELD[^"]*"[^>]*>([\s\S]*?)<\/w:fldSimple>/g, '$1');
  const runs = /<w:r(?:\s[^>]*)?>(?:(?!<w:r[\s>])[\s\S])*?<\/w:r>/g;
  const lista: { ini: number; fin: number; xml: string }[] = [];
  let r: RegExpExecArray | null;
  while ((r = runs.exec(xml))) lista.push({ ini: r.index, fin: r.index + r[0].length, xml: r[0] });
  const ediciones: { ini: number; fin: number; nuevo: string }[] = [];
  for (let i = 0; i < lista.length; i++) {
    if (!/w:fldCharType="begin"/.test(lista[i].xml)) continue;
    // Instrucción del campo: lo que hay hasta "separate" (o "end").
    let j = i + 1, instr = '';
    while (j < lista.length && !/w:fldCharType="(separate|end)"/.test(lista[j].xml)) {
      instr += (lista[j].xml.match(/<w:instrText[^>]*>([^<]*)<\/w:instrText>/g) || []).map((s) => s.replace(/<[^>]+>/g, '')).join('');
      j++;
    }
    if (j >= lista.length || !/^\s*MERGEFIELD\b/.test(instr)) continue;
    if (/w:fldCharType="separate"/.test(lista[j].xml)) {
      // Fuera el código (begin..separate) y el cierre; el resultado se queda.
      let k = j + 1;
      while (k < lista.length && !/w:fldCharType="end"/.test(lista[k].xml)) k++;
      for (let x = i; x <= j; x++) ediciones.push({ ini: lista[x].ini, fin: lista[x].fin, nuevo: '' });
      if (k < lista.length) ediciones.push({ ini: lista[k].ini, fin: lista[k].fin, nuevo: '' });
      i = k;
    } else {
      // Campo sin resultado visible: se cambia por el marcador «Campo».
      const nombre = instr.replace(/^\s*MERGEFIELD\s+/, '').split('\\')[0].replace(/"/g, '').trim();
      ediciones.push({ ini: lista[i].ini, fin: lista[i].fin, nuevo: `<w:r><w:t xml:space="preserve">«${escapar(nombre)}»</w:t></w:r>` });
      for (let x = i + 1; x <= j; x++) ediciones.push({ ini: lista[x].ini, fin: lista[x].fin, nuevo: '' });
      i = j;
    }
  }
  for (const ed of ediciones.sort((a, c) => c.ini - a.ini)) xml = xml.slice(0, ed.ini) + ed.nuevo + xml.slice(ed.fin);

  // 2) Marcadores «Campo» repartidos entre varios trozos de texto.
  const cambios: { ini: number; fin: number; nuevo: string }[] = [];
  for (const grupo of nodosPorParrafo(xml)) {
    const textos = grupo.map((n) => n.texto);
    const completo = textos.join('');
    const hits = [...completo.matchAll(RE_MARCADOR)].filter((m) => valores.has(claveCanonica(m[1])));
    if (!hits.length) continue;
    // Posición de cada nodo dentro del texto del párrafo.
    const desde: number[] = []; let acc = 0;
    for (const t of textos) { desde.push(acc); acc += t.length; }
    const nuevos = [...textos];
    const conSalto = new Set<number>();
    // De atrás hacia delante para no mover las posiciones pendientes.
    for (const m of hits.reverse()) {
      const a = m.index!, b = a + m[0].length;
      const valor = valores.get(claveCanonica(m[1])) ?? '';
      const na = desde.findIndex((d, k) => a >= d && a < d + textos[k].length);
      const nb = desde.findIndex((d, k) => b - 1 >= d && b - 1 < d + textos[k].length);
      if (na < 0 || nb < 0) continue;
      // Lo anterior a cada marcador no ha cambiado todavía (se va de atrás a
      // delante), así que las posiciones originales siguen valiendo.
      const antes = nuevos[na].slice(0, a - desde[na]);
      if (na === nb) {
        nuevos[na] = antes + '\u0000' + valor + '\u0000' + nuevos[na].slice(b - desde[na]);
      } else {
        nuevos[na] = antes + '\u0000' + valor + '\u0000';
        for (let k = na + 1; k < nb; k++) nuevos[k] = '';
        nuevos[nb] = nuevos[nb].slice(b - desde[nb]);
      }
      if (/\n/.test(valor)) conSalto.add(na);
    }
    grupo.forEach((n, k) => {
      if (nuevos[k] === textos[k]) return;
      // \u0000 delimita el valor ya insertado (no se escapa dos veces el resto)
      const cuerpo = nuevos[k].split('\u0000').map((trozo, idx) => (idx % 2 === 1 ? textoRun(trozo) : escapar(trozo))).join('');
      cambios.push({ ini: n.ini, fin: n.fin, nuevo: `<w:t xml:space="preserve">${cuerpo}</w:t>` });
    });
  }
  for (const c of cambios.sort((a, b) => b.ini - a.ini)) xml = xml.slice(0, c.ini) + c.nuevo + xml.slice(c.fin);
  return xml.includes(SALTO) ? partirParrafos(xml) : xml;
}

/** Campos que usa una plantilla .docx (nombres tal cual aparecen, sin repetir). */
export function camposDePlantilla(docx: Buffer): string[] {
  // Plantillas con {{llaves}}: los datos, más los que deciden qué trozos salen
  // y las listas; las columnas de una lista no se preguntan sueltas.
  const llaves = tieneLlaves(docx) ? estructuraLlaves(docx) : null;
  const zip = new AdmZip(llaves ? marcarLlaves(docx) : docx);
  const out = new Set<string>();
  if (llaves) {
    for (const c of llaves.condiciones.values()) out.add(c.nombre);
    for (const l of llaves.listas.values()) out.add(l.nombre);
  }
  for (const e of zip.getEntries()) if (PARTES.test(e.entryName)) marcadoresDeXml(e.getData().toString('utf-8'), out);
  if (llaves) for (const n of [...out]) if (llaves.deLista.has(claveCanonica(n))) out.delete(n);
  // Mismo campo escrito de dos formas (Ref._Expediente / Ref__Expediente): uno solo.
  const vistos = new Map<string, string>();
  for (const n of out) if (!vistos.has(claveCanonica(n))) vistos.set(claveCanonica(n), n);
  return [...vistos.values()];
}

/** Rellena la plantilla. `valores` va por clave canónica; lo que no esté se
 *  deja tal cual estaba («Campo» o {{Campo}}). `imagenes` (p. ej. el logo) se
 *  insertan como dibujo. Solo cambia el texto de las variables: el valor lleva
 *  el formato (letra, negrita, párrafo) que tenía la variable en la plantilla. */
export function rellenarPlantilla(docx: Buffer, valores: Record<string, string>, imagenes: Record<string, ImagenPlantilla> = {}): Buffer {
  const mapa = new Map(Object.entries(valores).map(([k, v]) => [claveCanonica(k), String(v ?? '')]));
  // {{#si}} / {{#cada}}: primero se decide qué trozos salen y se repiten las listas.
  const conLlaves = tieneLlaves(docx);
  const llaves = conLlaves ? nombresDeLlaves(docx) : new Set<string>();
  if (conLlaves) docx = resolverLlaves(docx, mapa);
  const zip = new AdmZip(docx);
  // Imágenes válidas, con su tamaño ajustado (sin deformar)
  const imgs = new Map<string, { img: ImagenPlantilla; ext: string; cx: number; cy: number; media: string }>();
  let n = 0;
  for (const [k, img] of Object.entries(imagenes)) {
    const m = medidasImagen(img.buffer);
    if (!m || !m.w || !m.h) continue;
    const escala = Math.min(1, MAX_ANCHO / (m.w * EMU_PX), MAX_ALTO / (m.h * EMU_PX));
    imgs.set(claveCanonica(k), { img, ext: m.ext, cx: Math.round(m.w * EMU_PX * escala), cy: Math.round(m.h * EMU_PX * escala), media: `vantia_img${++n}.${m.ext === 'jpeg' ? 'jpg' : m.ext}` });
  }
  let usadas = false;
  for (const e of zip.getEntries()) {
    if (!PARTES.test(e.entryName)) continue;
    const xml = e.getData().toString('utf-8');
    // Para cada parte que tenga el marcador de una imagen: su relación (rId) y su dibujo
    const mapaParte = new Map(mapa);
    const rels: { rId: string; media: string }[] = [];
    for (const [clave, d] of imgs) {
      const rId = `rIdVantia${rels.length + 1}`;
      DIBUJOS.set(rId, xmlDibujo(rId, d.cx, d.cy, 9000 + rels.length + 1 + Math.floor(Math.random() * 1000)));
      mapaParte.set(clave, `\u0001${rId}\u0001`);
      rels.push({ rId, media: d.media });
    }
    // Lo que no se ha rellenado vuelve a salir como estaba ({{Campo}}).
    const nuevo = devolverLlaves(sustituirEnXml(xml, mapaParte), llaves);
    DIBUJOS.clear();
    if (nuevo === xml) continue;
    zip.updateFile(e.entryName, Buffer.from(nuevo, 'utf-8'));
    // Relaciones de la parte (word/_rels/<parte>.xml.rels), solo de las imágenes usadas
    const usadasAqui = rels.filter((r) => nuevo.includes(`r:embed="${r.rId}"`));
    if (!usadasAqui.length) continue;
    usadas = true;
    const relsPath = e.entryName.replace(/^word\/(.+)$/, 'word/_rels/$1.rels');
    let relsXml = zip.getEntry(relsPath)?.getData().toString('utf-8')
      || '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
    for (const r of usadasAqui) {
      relsXml = relsXml.replace('</Relationships>', `<Relationship Id="${r.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${r.media}"/></Relationships>`);
    }
    if (zip.getEntry(relsPath)) zip.updateFile(relsPath, Buffer.from(relsXml, 'utf-8'));
    else zip.addFile(relsPath, Buffer.from(relsXml, 'utf-8'));
  }
  if (usadas) {
    for (const d of imgs.values()) if (!zip.getEntry(`word/media/${d.media}`)) zip.addFile(`word/media/${d.media}`, d.img.buffer);
    // Tipos de contenido de las imágenes
    const ct = zip.getEntry('[Content_Types].xml');
    if (ct) {
      let x = ct.getData().toString('utf-8');
      x = x.replace(/<Types([^>]*)\/>\s*$/, '<Types$1></Types>');
      for (const [ext, mime] of [['png', 'image/png'], ['jpg', 'image/jpeg'], ['gif', 'image/gif']]) {
        if (![...imgs.values()].some((d) => d.media.endsWith('.' + ext))) continue;
        if (!new RegExp(`Extension="${ext}"`, 'i').test(x)) x = x.replace('</Types>', `<Default Extension="${ext}" ContentType="${mime}"/></Types>`);
      }
      zip.updateFile('[Content_Types].xml', Buffer.from(x, 'utf-8'));
    }
  }
  return zip.toBuffer();
}

// ── .doc antiguos: se convierten a .docx con LibreOffice (instalado en el
// servidor, ver Dockerfile) y se guardan en caché mientras no cambie el original.
const CACHE = path.join(os.tmpdir(), 'vantia-plantillas-docx');

function soffice(): string[] {
  return process.platform === 'win32'
    ? ['C:\\Program Files\\LibreOffice\\program\\soffice.exe', 'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe', 'soffice']
    : ['soffice', '/usr/bin/soffice', '/usr/lib/libreoffice/program/soffice'];
}

export async function leerComoDocx(ruta: string): Promise<Buffer> {
  if (ruta.toLowerCase().endsWith('.docx')) return fs.promises.readFile(ruta);
  const st = await fs.promises.stat(ruta);
  const hash = crypto.createHash('sha1').update(`${ruta}|${st.mtimeMs}|${st.size}`).digest('hex');
  const destino = path.join(CACHE, `${hash}.docx`);
  if (fs.existsSync(destino)) return fs.promises.readFile(destino);
  const trabajo = path.join(CACHE, hash);
  await fs.promises.mkdir(trabajo, { recursive: true });
  const origen = path.join(trabajo, 'plantilla.doc');
  await fs.promises.copyFile(ruta, origen);
  let ultimoError: any = null;
  // Perfil propio por conversión (23/10/2026): con el perfil compartido, una
  // conversión colgada dejaba bloqueadas todas las siguientes.
  const perfil = `-env:UserInstallation=${pathToFileURL(path.join(trabajo, 'perfil')).href}`;
  for (const bin of soffice()) {
    try {
      await new Promise<void>((ok, ko) => execFile(bin, [perfil, '--headless', '--norestore', '--convert-to', 'docx', '--outdir', trabajo, origen],
        { timeout: 90_000, env: { ...process.env, HOME: process.env.HOME || os.tmpdir() } }, (err) => (err ? ko(err) : ok())));
      const convertido = path.join(trabajo, 'plantilla.docx');
      if (fs.existsSync(convertido)) {
        await fs.promises.rename(convertido, destino);
        fs.promises.rm(trabajo, { recursive: true, force: true }).catch(() => {});
        return fs.promises.readFile(destino);
      }
    } catch (e) { ultimoError = e; }
  }
  fs.promises.rm(trabajo, { recursive: true, force: true }).catch(() => {});
  throw new Error(`No se pudo convertir la plantilla .doc a .docx (LibreOffice: ${ultimoError?.code || ultimoError?.message || 'no disponible'}).`);
}

// ── Editor de plantillas (Ajustes → Plantillas del despacho, 25/11/2026) ─────
// El despacho ve el texto de una plantilla, selecciona un trozo y lo convierte
// en una variable «Grupo_Campo» (o al revés: quita una variable y deja texto).

export interface ParrafoPlantilla { parte: string; i: number; texto: string }

const ORDEN_PARTE = (p: string) => (p === 'word/document.xml' ? 0 : /header/.test(p) ? 1 : 2);

/** El texto de cada párrafo (cuerpo, luego encabezados y pies), sin los vacíos. */
export function parrafosDePlantilla(docx: Buffer): ParrafoPlantilla[] {
  const zip = new AdmZip(docx);
  const partes = zip.getEntries().filter((e) => PARTES.test(e.entryName))
    .sort((a, b) => ORDEN_PARTE(a.entryName) - ORDEN_PARTE(b.entryName) || a.entryName.localeCompare(b.entryName));
  const out: ParrafoPlantilla[] = [];
  for (const e of partes) {
    nodosPorParrafo(e.getData().toString('utf-8')).forEach((g, i) => {
      const texto = g.map((n) => n.texto).join('');
      if (texto.trim()) out.push({ parte: e.entryName, i, texto });
    });
  }
  return out;
}

/** ¿Es un nombre de variable que las plantillas reconocen? («Grupo_Campo») */
export const esNombreMarcador = (nombre: string) => new RegExp(`^${RE_MARCADOR.source}$`).test(`«${nombre}»`);

/** Cambia los trozos [desde, hasta) del texto de un párrafo por otro texto,
 *  tocando solo los nodos <w:t> afectados (el formato del primero se queda). */
export function reemplazarEnParrafo(xml: string, grupo: NodoTexto[], rangos: { desde: number; hasta: number; nuevo: string }[]): string {
  const textos = grupo.map((n) => n.texto);
  const desdeN: number[] = []; let acc = 0;
  for (const t of textos) { desdeN.push(acc); acc += t.length; }
  const nuevos = [...textos];
  for (const r of [...rangos].sort((a, b) => b.desde - a.desde)) {
    const na = desdeN.findIndex((d, k) => r.desde >= d && r.desde < d + textos[k].length);
    const nb = desdeN.findIndex((d, k) => r.hasta - 1 >= d && r.hasta - 1 < d + textos[k].length);
    if (na < 0 || nb < 0) continue;
    if (na === nb) {
      nuevos[na] = nuevos[na].slice(0, r.desde - desdeN[na]) + r.nuevo + nuevos[na].slice(r.hasta - desdeN[na]);
    } else {
      nuevos[na] = nuevos[na].slice(0, r.desde - desdeN[na]) + r.nuevo;
      for (let k = na + 1; k < nb; k++) nuevos[k] = '';
      nuevos[nb] = nuevos[nb].slice(r.hasta - desdeN[nb]);
    }
  }
  const cambios = grupo.map((n, k) => ({ n, k })).filter(({ k }) => nuevos[k] !== textos[k]);
  for (const { n, k } of cambios.reverse()) {
    xml = xml.slice(0, n.ini) + `<w:t xml:space="preserve">${escapar(nuevos[k])}</w:t>` + xml.slice(n.fin);
  }
  return xml;
}

/**
 * Sustituye un trozo de texto de la plantilla. Con `todas`, también las demás
 * veces que aparece ese mismo texto (entero dentro de un párrafo).
 * Si el texto del párrafo ya no es el que se vio, falla (alguien lo cambió).
 */
export function reemplazarTextoPlantilla(docx: Buffer, op: {
  parte: string; parrafo: number; desde: number; hasta: number; esperado: string; nuevo: string; todas?: boolean;
}): { docx: Buffer; cambios: number } {
  if (!PARTES.test(op.parte)) throw new Error('Parte del documento no válida.');
  if (!op.esperado || op.hasta <= op.desde) throw new Error('Selecciona un texto.');
  const zip = new AdmZip(docx);
  let cambios = 0;
  const entradas = op.todas ? zip.getEntries().filter((e) => PARTES.test(e.entryName)) : [zip.getEntry(op.parte)].filter(Boolean) as AdmZip.IZipEntry[];
  if (!entradas.length) throw new Error('Parte del documento no encontrada.');
  // El trozo elegido tiene que seguir ahí, tal cual.
  const grupos0 = nodosPorParrafo(zip.getEntry(op.parte)?.getData().toString('utf-8') || '');
  const texto0 = grupos0[op.parrafo]?.map((n) => n.texto).join('') ?? '';
  if (texto0.slice(op.desde, op.hasta) !== op.esperado) throw new Error('La plantilla ha cambiado mientras la editabas. Vuelve a abrirla.');
  for (const e of entradas) {
    let xml = e.getData().toString('utf-8');
    const grupos = nodosPorParrafo(xml);
    let aqui = 0;
    // De atrás hacia delante: cada edición no mueve las posiciones de las anteriores.
    for (let gi = grupos.length - 1; gi >= 0; gi--) {
      const texto = grupos[gi].map((n) => n.texto).join('');
      const rangos: { desde: number; hasta: number; nuevo: string }[] = [];
      if (op.todas) {
        let p = texto.indexOf(op.esperado);
        while (p >= 0) {
          // No se toca lo que ya está dentro de otra variable «...».
          const antes = texto.slice(0, p);
          const dentro = antes.lastIndexOf('«') > antes.lastIndexOf('»');
          if (!dentro) rangos.push({ desde: p, hasta: p + op.esperado.length, nuevo: op.nuevo });
          p = texto.indexOf(op.esperado, p + op.esperado.length);
        }
      } else if (e.entryName === op.parte && gi === op.parrafo) {
        rangos.push({ desde: op.desde, hasta: op.hasta, nuevo: op.nuevo });
      }
      if (!rangos.length) continue;
      xml = reemplazarEnParrafo(xml, grupos[gi], rangos);
      aqui += rangos.length;
    }
    cambios += aqui;
    if (aqui) zip.updateFile(e.entryName, Buffer.from(xml, 'utf-8'));
  }
  return { docx: zip.toBuffer(), cambios };
}
