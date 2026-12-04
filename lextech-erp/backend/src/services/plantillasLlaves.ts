import AdmZip from 'adm-zip';
import { PARTES, nodosPorParrafo, reemplazarEnParrafo, escapar, desescapar, claveCanonica } from './plantillasWord';

// ── Plantillas con llaves {{ }} (03/12/2026) ────────────────────────────────
// Además de los «Campo» de MN, hay plantillas escritas con llaves, como la
// «Solicitud de medidas de apoyo»:
//   {{Clientes_Nombre}}                     → un dato (igual que «Clientes_Nombre»)
//   {{#si Tipo_Solicitud="REVISION|ADAPTACION"}} … {{/si}}
//                                           → ese trozo sale solo si el dato es
//                                             una de esas opciones (sin tildes ni
//                                             mayúsculas; "Sí" = "SI")
//   {{#cada Actos_Apoyo}} … {{/cada}}       → se repite por cada línea de la lista
//                                             (fila de tabla, párrafo o bloque);
//                                             columnas separadas por " | "
//   {{texto con espacios}}                  → no es un dato: es una cita, sale «texto»
//
// Un {{#si}} o {{#cada}} solo en su párrafo quita/repite párrafos enteros; si
// empieza y acaba en la misma fila de una tabla, la fila; si va dentro de una
// frase, solo ese trozo. Lo que no se ha elegido cuenta como "no".
//
// Se resuelve antes del relleno normal: los datos pasan a «Campo» y los rellena
// rellenarPlantilla como siempre (camposDePlantilla y rellenarPlantilla llaman aquí).

const RE_LLAVE = /\{\{([^{}<]*)\}\}/g;
const RE_CONTROL = /\{\{(#si|#cada|\/si|\/cada)\b\s*([^{}<]*)\}\}/g;
const RE_DATO = /^[^\s{}«»"]+_[^\s{}«»"]+$/;
// Marcadores «Campo» ya convertidos (en un solo nodo de texto).
const RE_MARCA = /«([^«»<\s_]{1,60}_[^«»<\s]{1,80})»/g;

/** Columnas que se numeran solas (Doc_Numero, Acto_Num…). */
const esAutonumero = (nombre: string) => /(^|_)(NUMERO|NUM|NO|N)$/.test(claveCanonica(nombre));

export function tieneLlaves(docx: Buffer | AdmZip): boolean {
  const zip = docx instanceof AdmZip ? docx : new AdmZip(docx);
  return zip.getEntries().some((e) => PARTES.test(e.entryName) && /\{\{/.test(e.getData().toString('utf-8')) && /\{\{[^{}]*\}\}/.test(textoPlano(e.getData().toString('utf-8'))));
}

const textoPlano = (xml: string) => nodosPorParrafo(xml).map((g) => g.map((n) => n.texto).join('')).join('\n');

/** 1) Cada {{…}} en un solo nodo de texto; datos y citas pasan a «…». */
function prepararXml(xml: string): string {
  const grupos = nodosPorParrafo(xml);
  for (let gi = grupos.length - 1; gi >= 0; gi--) {
    const texto = grupos[gi].map((n) => n.texto).join('');
    if (!texto.includes('{{')) continue;
    const rangos: { desde: number; hasta: number; nuevo: string }[] = [];
    for (const m of texto.matchAll(/\{\{([^{}]*)\}\}/g)) {
      const dentro = m[1].trim();
      let nuevo: string;
      // (con sus comillas “” tal cual: si no se decide, se ve como se escribió)
      if (/^(#si|#cada|\/si|\/cada)\b/.test(dentro)) nuevo = `{{${dentro}}}`;
      else if (RE_DATO.test(dentro)) nuevo = `«${dentro}»`;
      else nuevo = `«${dentro}»`; // cita del texto legal
      rangos.push({ desde: m.index!, hasta: m.index! + m[0].length, nuevo });
    }
    if (rangos.length) xml = reemplazarEnParrafo(xml, grupos[gi], rangos);
  }
  return xml;
}

const comillasRectas = (s: string) => s.replace(/[“”„″]/g, '"').replace(/[‘’]/g, "'");

interface Control { tipo: 'si' | 'cada' | 'fin'; ini: number; fin: number; variable: string; opciones: string[] }

function controles(xml: string): Control[] {
  const out: Control[] = [];
  for (const m of xml.matchAll(RE_CONTROL)) {
    const arg = comillasRectas(desescapar(m[2])).trim();
    if (m[1] === '/si' || m[1] === '/cada') { out.push({ tipo: 'fin', ini: m.index!, fin: m.index! + m[0].length, variable: '', opciones: [] }); continue; }
    if (m[1] === '#cada') { out.push({ tipo: 'cada', ini: m.index!, fin: m.index! + m[0].length, variable: arg, opciones: [] }); continue; }
    const c = arg.match(/^([^\s=]+)\s*(?:=\s*["']?([^"']*)["']?)?$/);
    const variable = c?.[1] || arg;
    const opciones = c?.[2] !== undefined ? c[2].split('|').map((o) => claveCanonica(o)).filter(Boolean) : [];
    out.push({ tipo: 'si', ini: m.index!, fin: m.index! + m[0].length, variable, opciones });
  }
  return out;
}

/** Pares apertura/cierre del nivel más externo. */
function primerPar(cs: Control[]): [Control, Control] | null {
  let prof = 0, abre: Control | null = null;
  for (const c of cs) {
    if (c.tipo !== 'fin') { if (prof === 0) abre = c; prof++; continue; }
    if (prof === 0) continue; // cierre suelto
    prof--;
    if (prof === 0 && abre) return [abre, c];
  }
  return null;
}

function ultimoAntes(xml: string, re: RegExp, pos: number): number {
  let ultimo = -1;
  const r = new RegExp(re.source, 'g');
  let m: RegExpExecArray | null;
  while ((m = r.exec(xml)) && m.index < pos) ultimo = m.index;
  return ultimo;
}
const iniParrafo = (xml: string, pos: number) => ultimoAntes(xml, /<w:p(?=[\s>])/, pos);
const finParrafo = (xml: string, pos: number) => { const i = xml.indexOf('</w:p>', pos); return i < 0 ? -1 : i + 6; };
const textoDe = (xmlTrozo: string) => desescapar(xmlTrozo.replace(/<w:tab\/>/g, ' ').replace(/<[^>]+>/g, '')).trim();
function fila(xml: string, pos: number): [number, number] | null {
  const ini = ultimoAntes(xml, /<w:tr(?=[\s>])/, pos);
  if (ini < 0 || xml.lastIndexOf('</w:tr>', pos) > ini) return null;
  const fin = xml.indexOf('</w:tr>', pos);
  return fin < 0 ? null : [ini, fin + 7];
}

type Modo = { modo: 'fila' | 'parrafo' | 'bloque' | 'linea'; ini: number; fin: number };
function modoDe(xml: string, a: Control, b: Control): Modo {
  const fa = fila(xml, a.ini), fb = fila(xml, b.ini);
  if (fa && fb && fa[0] === fb[0] && iniParrafo(xml, a.ini) !== iniParrafo(xml, b.ini)) return { modo: 'fila', ini: fa[0], fin: fa[1] };
  const pa = iniParrafo(xml, a.ini), pb = iniParrafo(xml, b.ini);
  const fpa = finParrafo(xml, a.ini), fpb = finParrafo(xml, b.ini);
  if (pa >= 0 && pa === pb) {
    const t = textoDe(xml.slice(pa, fpa));
    const ta = textoDe(xml.slice(a.ini, a.fin)), tb = textoDe(xml.slice(b.ini, b.fin));
    if (t.startsWith(ta) && t.endsWith(tb)) return { modo: 'parrafo', ini: pa, fin: fpa };
    return { modo: 'linea', ini: a.ini, fin: b.fin };
  }
  const soloA = pa >= 0 && textoDe(xml.slice(pa, fpa)) === textoDe(xml.slice(a.ini, a.fin));
  const soloB = pb >= 0 && textoDe(xml.slice(pb, fpb)) === textoDe(xml.slice(b.ini, b.fin));
  if (soloA && soloB && !xml.slice(pa, fpa).includes('<w:sectPr') && !xml.slice(pb, fpb).includes('<w:sectPr')) return { modo: 'bloque', ini: pa, fin: fpb };
  return { modo: 'linea', ini: a.ini, fin: b.fin };
}

/** ¿Se cumple {{#si Variable="A|B"}}? Sin opciones: que tenga algo (y no sea "no").
 *  null: no se ha elegido nada (el trozo se deja tal cual, con sus marcas). */
function cumple(c: Control, valores: Map<string, string>): boolean | null {
  const bruto = valores.get(claveCanonica(c.variable));
  if (bruto === undefined) return null;
  const v = claveCanonica(bruto);
  if (!c.opciones.length) return !!v && v !== 'NO';
  return c.opciones.includes(v);
}

// Marcas de un {{#si}} sin decidir: se protegen para no volver a resolverlas
// y al final vuelven a ser {{ }} (el documento las enseña tal cual).
const PROT_A = '', PROT_B = '';
const proteger = (s: string) => s.replace(/\{\{/g, PROT_A).replace(/\}\}/g, PROT_B);
const desproteger = (s: string) => s.split(PROT_A).join('{{').split(PROT_B).join('}}');

/** Líneas de una lista → celdas por columna (las autonuméricas, solas). */
function filasDeLista(valor: string, columnas: string[]): Record<string, string>[] {
  const manuales = columnas.filter((c) => !esAutonumero(c));
  return valor.split(/\r?\n/).filter((l) => l.trim()).map((linea, i) => {
    const celdas = manuales.length > 1 ? linea.split('|').map((s) => s.trim()) : [linea.trim()];
    const fila: Record<string, string> = {};
    for (const c of columnas) fila[claveCanonica(c)] = esAutonumero(c) ? String(i + 1) : '';
    manuales.forEach((c, k) => { fila[claveCanonica(c)] = celdas[k] ?? ''; });
    return fila;
  });
}

function marcasDe(xmlTrozo: string): string[] {
  return [...new Set([...xmlTrozo.matchAll(RE_MARCA)].map((m) => desescapar(m[1])))];
}

/** 2) Resuelve los {{#si}} y {{#cada}} con los valores (por clave canónica). */
function resolverXml(xml: string, valores: Map<string, string>, columnasDe: Map<string, string[]>): string {
  for (let vuelta = 0; vuelta < 5000; vuelta++) {
    const par = primerPar(controles(xml));
    if (!par) break;
    const [a, b] = par;
    const m = modoDe(xml, a, b);
    const quitarMarcas = (s: string, base: number) => s.slice(0, a.ini - base) + s.slice(a.fin - base, b.ini - base) + s.slice(b.fin - base);
    let nuevo: string;
    if (a.tipo === 'si') {
      const ok = cumple(a, valores);
      if (ok === null) {
        // Sin elegir: todo se queda como estaba en la plantilla.
        xml = xml.slice(0, a.ini) + proteger(xml.slice(a.ini, a.fin)) + xml.slice(a.fin, b.ini) + proteger(xml.slice(b.ini, b.fin)) + xml.slice(b.fin);
        continue;
      }
      if (m.modo === 'linea') nuevo = ok ? xml.slice(a.fin, b.ini) : '';
      else if (m.modo === 'bloque') nuevo = ok ? xml.slice(finParrafo(xml, a.ini), iniParrafo(xml, b.ini)) : '';
      else nuevo = ok ? quitarMarcas(xml.slice(m.ini, m.fin), m.ini) : '';
    } else {
      // Lo que se repite, sin las marcas de la lista.
      let molde: string;
      if (m.modo === 'linea') molde = xml.slice(a.fin, b.ini);
      else if (m.modo === 'bloque') molde = xml.slice(finParrafo(xml, a.ini), iniParrafo(xml, b.ini));
      else molde = quitarMarcas(xml.slice(m.ini, m.fin), m.ini);
      const clave = claveCanonica(a.variable);
      const columnas = columnasDe.get(clave) || marcasDe(molde);
      const valor = valores.get(clave);
      if (valor === undefined) {
        // Sin dato: una copia con los «Campo» a la vista para completarla en Word.
        nuevo = molde;
      } else {
        nuevo = filasDeLista(valor, columnas).map((f) => molde.replace(RE_MARCA, (todo, n) => {
          const k = claveCanonica(desescapar(n));
          // Celda sin escribir: la variable se queda a la vista.
          return f[k] ? escapar(f[k]) : todo;
        })).join(m.modo === 'linea' ? ', ' : '');
      }
    }
    xml = xml.slice(0, m.ini) + nuevo + xml.slice(m.fin);
  }
  // Cierres sueltos que hayan quedado: fuera. Los {{#si}} sin decidir, de vuelta.
  xml = desproteger(xml.replace(RE_CONTROL, ''));
  // Una celda de tabla necesita al menos un párrafo.
  xml = xml.replace(/(<w:tc(?:\s[^>]*)?>)((?:(?!<\/w:tc>)[\s\S])*?)(<\/w:tc>)/g, (t, ab, cuerpo, ci) => (/<w:p[\s>/]/.test(cuerpo) ? t : `${ab}${cuerpo}<w:p/>${ci}`));
  return xml;
}

// ── Lo que hay que preguntar al rellenar ────────────────────────────────────
export interface Condicion { clave: string; opciones: string[] }
export interface EstructuraLlaves {
  /** Datos que deciden qué trozos salen, con sus opciones (tal cual se escriben). */
  condiciones: Map<string, { nombre: string; opciones: string[] }>;
  /** Listas que se repiten y sus columnas (sin las que se numeran solas). */
  listas: Map<string, { nombre: string; columnas: string[] }>;
  /** Campos (clave) que forman parte de una lista: no se preguntan sueltos. */
  deLista: Set<string>;
  /** Cuándo sale cada dato: alguna de las cadenas de condiciones (todas a la vez).
   *  Si no está, sale siempre. */
  visibleSi: Map<string, Condicion[][]>;
}

function columnasPorLista(xmls: string[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const xml of xmls) {
    const cs = controles(xml);
    const pila: Control[] = [];
    for (const c of cs) {
      if (c.tipo !== 'fin') { pila.push(c); continue; }
      const abre = pila.pop();
      if (abre?.tipo !== 'cada') continue;
      const clave = claveCanonica(abre.variable);
      const cols = out.get(clave) || [];
      for (const n of marcasDe(xml.slice(abre.fin, c.ini))) if (!cols.some((x) => claveCanonica(x) === claveCanonica(n))) cols.push(n);
      out.set(clave, cols);
    }
  }
  return out;
}

export function estructuraLlaves(docx: Buffer): EstructuraLlaves {
  const zip = new AdmZip(docx);
  const xmls = zip.getEntries().filter((e) => PARTES.test(e.entryName)).map((e) => prepararXml(e.getData().toString('utf-8')));
  const condiciones = new Map<string, { nombre: string; opciones: string[] }>();
  const listas = new Map<string, { nombre: string; columnas: string[] }>();
  const cols = columnasPorLista(xmls);
  // Columnas: lo que solo aparece dentro de su lista.
  const fuera = new Set<string>();
  const visibleSi = new Map<string, Condicion[][]>();
  const siempre = new Set<string>();
  const anotar = (clave: string, cadena: Condicion[]) => {
    if (siempre.has(clave)) return;
    if (!cadena.length) { siempre.add(clave); visibleSi.delete(clave); return; }
    const l = visibleSi.get(clave) || [];
    const firma = JSON.stringify(cadena);
    if (!l.some((x) => JSON.stringify(x) === firma)) l.push(cadena);
    visibleSi.set(clave, l);
  };
  for (const xml of xmls) {
    const pila: Control[] = [];
    const re = new RegExp(`${RE_CONTROL.source}|${RE_MARCA.source}`, 'g');
    for (const m of xml.matchAll(re)) {
      const cadena = (): Condicion[] => pila.filter((p) => p.tipo === 'si').map((p) => ({ clave: claveCanonica(p.variable), opciones: p.opciones }));
      if (m[1]) {
        const c = controles(m[0])[0];
        if (!c) continue;
        if (c.tipo === 'fin') { pila.pop(); continue; }
        const clave = claveCanonica(c.variable);
        anotar(clave, cadena());
        if (c.tipo === 'si') {
          const actual = condiciones.get(clave) || { nombre: c.variable, opciones: [] };
          // Las opciones tal cual están escritas en la plantilla.
          const escritas = (comillasRectas(desescapar(m[2])).match(/=\s*["']?([^"']*)/)?.[1] || '').split('|').map((s) => s.trim()).filter(Boolean);
          for (const o of escritas) if (!actual.opciones.some((x) => claveCanonica(x) === claveCanonica(o))) actual.opciones.push(o);
          condiciones.set(clave, actual);
        } else {
          listas.set(clave, { nombre: c.variable, columnas: (cols.get(clave) || []).filter((n) => !esAutonumero(n)) });
        }
        pila.push(c);
        continue;
      }
      const nombre = desescapar(m[3]);
      const clave = claveCanonica(nombre);
      if (!pila.some((p) => p.tipo === 'cada')) fuera.add(clave);
      anotar(clave, cadena());
    }
  }
  const deLista = new Set<string>();
  for (const l of cols.values()) for (const n of l) if (!fuera.has(claveCanonica(n))) deLista.add(claveCanonica(n));
  return { condiciones, listas, deLista, visibleSi };
}

/** Cómo se pide un dato de una plantilla con llaves: Sí/No u opciones (los que
 *  deciden qué trozos salen) o una lista con sus columnas. null: texto normal. */
export function formatoLlave(e: EstructuraLlaves | null, clave: string): { tipo: 'si_no' } | { tipo: 'opciones'; opciones: string[] } | { tipo: 'lista'; columnas: string[] } | null {
  if (!e) return null;
  const cond = e.condiciones.get(clave);
  if (cond) return cond.opciones.every((o) => ['SI', 'NO'].includes(claveCanonica(o))) ? { tipo: 'si_no' } : { tipo: 'opciones', opciones: cond.opciones };
  const lista = e.listas.get(clave);
  return lista ? { tipo: 'lista', columnas: lista.columnas } : null;
}

/** La plantilla con los datos como «Campo» (para listar sus campos). */
export function marcarLlaves(docx: Buffer): Buffer {
  const zip = new AdmZip(docx);
  for (const e of zip.getEntries()) {
    if (!PARTES.test(e.entryName)) continue;
    const xml = e.getData().toString('utf-8');
    if (!xml.includes('{{')) continue;
    zip.updateFile(e.entryName, Buffer.from(prepararXml(xml), 'utf-8'));
  }
  return zip.toBuffer();
}

/** La plantilla con los {{#si}} y {{#cada}} resueltos y los datos como «Campo». */
export function resolverLlaves(docx: Buffer, valores: Map<string, string>): Buffer {
  const zip = new AdmZip(docx);
  const entradas = zip.getEntries().filter((e) => PARTES.test(e.entryName));
  const xmls = entradas.map((e) => prepararXml(e.getData().toString('utf-8')));
  const cols = columnasPorLista(xmls);
  entradas.forEach((e, i) => {
    const original = e.getData().toString('utf-8');
    const nuevo = resolverXml(xmls[i], valores, cols);
    if (nuevo !== original) zip.updateFile(e.entryName, Buffer.from(nuevo, 'utf-8'));
  });
  return zip.toBuffer();
}

/** Los datos escritos con llaves ({{Clientes_Nombre}}), tal cual: lo que no se
 *  rellene vuelve a salir así en el documento, no como «Clientes_Nombre». */
export function nombresDeLlaves(docx: Buffer | AdmZip): Set<string> {
  const zip = docx instanceof AdmZip ? docx : new AdmZip(docx);
  const out = new Set<string>();
  for (const e of zip.getEntries()) {
    if (!PARTES.test(e.entryName)) continue;
    for (const m of textoPlano(e.getData().toString('utf-8')).matchAll(/\{\{([^{}]*)\}\}/g)) {
      const n = m[1].trim();
      if (RE_DATO.test(n)) out.add(n);
    }
  }
  return out;
}

/** «Dato» que se ha quedado sin rellenar → {{Dato}}, como estaba en la plantilla. */
export function devolverLlaves(xml: string, nombres: Set<string>): string {
  if (!nombres.size) return xml;
  return xml.replace(/«([^«»<]{1,160})»/g, (todo, n) => (nombres.has(desescapar(n)) ? `{{${n}}}` : todo));
}

/** Valor de una lista a partir de filas (para el frontend y las pruebas). */
export const lineaDeLista = (celdas: string[]) => celdas.map((c) => c.replace(/[|\r\n]+/g, ' ').trim()).join(' | ');
// (RE_LLAVE se deja exportable por si se quiere detectar en el editor)
export { RE_LLAVE };
