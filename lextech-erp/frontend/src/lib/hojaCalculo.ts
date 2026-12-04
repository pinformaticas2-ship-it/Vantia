// ── Leer el archivo de una importación masiva (04/12/2026) ──────────────────
// Clientes y expedientes se importan desde una tabla: CSV o Excel (.xlsx,
// .xls, .ods). Aquí se lee igual para los dos y se devuelven las columnas y
// las filas. Lo que se arregla respecto al lector anterior (uno por página):
//   · Excel directamente, sin «Guardar como CSV»;
//   · CSV guardado por Excel en Windows (ANSI / Windows-1252): las tildes y la
//     «ñ» ya no salen como «�»;
//   · celdas con saltos de línea entre comillas (no parten la fila);
//   · separador «;», «,» o tabulador;
//   · filas vacías (las «;;;;» que deja Excel) fuera;
//   · dos columnas con el mismo título ya no se pisan («Teléfono», «Teléfono (2)»).

export type FilaTabla = Record<string, string>;

/** Para el atributo accept de los <input type="file"> de importación. */
export const ACEPTA_HOJAS = '.csv,.txt,.xlsx,.xls,.ods,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/vnd.oasis.opendocument.spreadsheet';

const esHojaCalculo = (nombre: string) => /\.(xlsx|xlsm|xls|ods)$/i.test(nombre);

/** Texto del CSV: UTF-8 si lo es; si no, Windows-1252 (lo que guarda Excel en español). */
async function textoDeCsv(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return new TextDecoder('windows-1252').decode(bytes); }
}

/** El separador más frecuente fuera de comillas en la primera línea. */
function separador(texto: string): string {
  const cuenta: Record<string, number> = { ';': 0, ',': 0, '\t': 0 };
  let comillas = false;
  for (const ch of texto) {
    if (ch === '"') comillas = !comillas;
    else if (!comillas && (ch === '\n' || ch === '\r')) break;
    else if (!comillas && ch in cuenta) cuenta[ch]++;
  }
  const [mejor, veces] = Object.entries(cuenta).sort((a, b) => b[1] - a[1])[0];
  return veces ? mejor : ';';
}

/** CSV completo a filas de celdas (respeta comillas, "" y saltos de línea dentro de comillas). */
export function filasDeCsv(texto: string): string[][] {
  texto = texto.replace(/^﻿/, '');
  const sep = separador(texto);
  const filas: string[][] = [];
  let fila: string[] = [], celda = '', comillas = false;
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i];
    if (comillas) {
      if (ch === '"' && texto[i + 1] === '"') { celda += '"'; i++; }
      else if (ch === '"') comillas = false;
      else celda += ch;
      continue;
    }
    if (ch === '"') comillas = true;
    else if (ch === sep) { fila.push(celda); celda = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && texto[i + 1] === '\n') i++;
      fila.push(celda); filas.push(fila); fila = []; celda = '';
    } else celda += ch;
  }
  if (celda !== '' || fila.length) { fila.push(celda); filas.push(fila); }
  return filas;
}

/** Filas de la primera hoja con datos de un Excel / OpenOffice. */
async function filasDeExcel(file: File): Promise<string[][]> {
  const XLSX = await import('xlsx');
  const libro = XLSX.read(await file.arrayBuffer(), { type: 'array', cellNF: true });
  const dos = (n: number) => String(n).padStart(2, '0');
  for (const nombre of libro.SheetNames) {
    const hoja = libro.Sheets[nombre];
    if (!hoja['!ref']) continue;
    const rango = XLSX.utils.decode_range(hoja['!ref']);
    const filas: string[][] = [];
    for (let r = rango.s.r; r <= rango.e.r; r++) {
      const fila: string[] = [];
      for (let c = rango.s.c; c <= rango.e.c; c++) {
        const cel: any = hoja[XLSX.utils.encode_cell({ r, c })];
        if (!cel) { fila.push(''); continue; }
        // Fechas: del número de serie, siempre dd/mm/aaaa (el texto con formato
        // de Excel podía venir en formato americano, «3/4/24»).
        if (cel.t === 'n' && cel.z && XLSX.SSF.is_date(cel.z)) {
          const f = XLSX.SSF.parse_date_code(cel.v);
          fila.push(f ? `${dos(f.d)}/${dos(f.m)}/${f.y}` : String(cel.w ?? cel.v));
        } else if (cel.t === 'n') {
          // Números tal cual (sin «6E+08» ni separadores de miles): teléfonos, DNI, importes.
          fila.push(Number.isInteger(cel.v) ? String(cel.v) : String(cel.v).replace('.', ','));
        } else fila.push(String(cel.w ?? cel.v ?? ''));
      }
      filas.push(fila);
    }
    if (filas.some((f) => f.some((x) => x.trim()))) return filas;
  }
  return [];
}

/** Columnas y filas del archivo (CSV o Excel). La primera fila con datos son los títulos. */
export async function leerTabla(file: File): Promise<{ headers: string[]; rows: FilaTabla[] }> {
  const crudas = (esHojaCalculo(file.name) ? await filasDeExcel(file) : filasDeCsv(await textoDeCsv(file)))
    .map((f) => f.map((c) => c.replace(/\s+/g, (m) => (/\n/.test(m) ? ' ' : m)).trim()))
    .filter((f) => f.some((c) => c));
  if (!crudas.length) return { headers: [], rows: [] };
  const vistos = new Map<string, number>();
  const headers = crudas[0].map((h, i) => {
    const base = h || `Columna ${i + 1}`;
    const n = (vistos.get(base) || 0) + 1;
    vistos.set(base, n);
    return n > 1 ? `${base} (${n})` : base;
  });
  const rows = crudas.slice(1).map((f) => headers.reduce<FilaTabla>((acc, h, i) => { acc[h] = f[i] ?? ''; return acc; }, {}));
  return { headers, rows };
}
