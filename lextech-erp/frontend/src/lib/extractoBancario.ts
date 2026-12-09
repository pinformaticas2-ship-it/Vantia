// ── Extractos bancarios en Excel/CSV (09/12/2026) ───────────────────────────
// Cada banco exporta sus movimientos con columnas distintas. Aquí se lee la
// hoja, se busca la fila de cabecera y se adivinan las columnas (fecha,
// concepto, importe o cargo/abono, saldo); la persona puede corregirlas antes
// de importar. Norma 43 no pasa por aquí: lo lee el servidor tal cual.

export type CampoExtracto = "fecha" | "fechaValor" | "concepto" | "importe" | "cargo" | "abono" | "saldo";
export type Mapeo = Partial<Record<CampoExtracto, number>>;

export interface TablaExtracto { cabecera: string[]; filas: any[][]; filaCabecera: number }
export interface FilaImportable { fecha: string; fechaValor?: string | null; concepto: string; importe: number; saldo: number | null }

const sinTildes = (s: string) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

const PISTAS: Record<CampoExtracto, RegExp> = {
  fechaValor: /\bvalor\b|f\.?\s*valor/,
  fecha: /fecha|f\.?\s*oper|date|^dia$/,
  concepto: /concepto|descripcion|detalle|movimiento|observaciones|beneficiario|ordenante|^texto/,
  cargo: /cargo|debe|salida|retirada|pagos?$/,
  abono: /abono|haber|entrada|ingreso|cobros?$/,
  importe: /importe|cantidad|amount|^euros?$|^eur$/,
  saldo: /saldo|balance|disponible/,
};

/** Detecta si un archivo de texto es Norma 43 (empieza por un registro 11). */
export function pareceNorma43(texto: string): boolean {
  const primera = texto.replace(/^﻿/, "").split(/\r?\n/).find((l) => l.trim()) || "";
  return /^11\d{18}\d{12}[12]\d{14}/.test(primera);
}

/** Lee el archivo como texto en la codificación habitual de los bancos (Windows-1252). */
export async function leerTexto(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const utf8 = new TextDecoder("utf-8", { fatal: false }).decode(buf);
  // Si en UTF-8 salen caracteres de sustitución, es Latin-1/Windows-1252.
  return utf8.includes("�") ? new TextDecoder("windows-1252").decode(buf) : utf8;
}

export async function leerTabla(file: File): Promise<TablaExtracto> {
  const XLSX = await import("xlsx");
  const esTexto = /\.(csv|txt)$/i.test(file.name);
  const wb = esTexto
    ? XLSX.read(await leerTexto(file), { type: "string", cellDates: true, raw: false })
    : XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
  const hoja = wb.Sheets[wb.SheetNames[0]];
  const filas: any[][] = XLSX.utils.sheet_to_json(hoja, { header: 1, raw: true, defval: "" });
  // La cabecera es la primera fila (de las 30 primeras) con al menos una
  // fecha y un importe/cargo/abono reconocibles: los bancos ponen antes el
  // titular, el IBAN, el periodo…
  let filaCabecera = -1;
  for (let i = 0; i < Math.min(filas.length, 30); i++) {
    const m = adivinarMapeo(filas[i].map(String));
    if (m.fecha !== undefined && (m.importe !== undefined || m.cargo !== undefined || m.abono !== undefined)) { filaCabecera = i; break; }
  }
  if (filaCabecera < 0) filaCabecera = 0;
  const cabecera = (filas[filaCabecera] || []).map((c, i) => String(c || "").trim() || `Columna ${i + 1}`);
  const datos = filas.slice(filaCabecera + 1).filter((f) => f.some((c) => String(c ?? "").trim() !== ""));
  return { cabecera, filas: datos, filaCabecera };
}

export function adivinarMapeo(cabecera: string[]): Mapeo {
  const m: Mapeo = {};
  const usadas = new Set<number>();
  // Orden: fechaValor antes que fecha (las dos dicen «fecha»).
  for (const campo of ["fechaValor", "fecha", "saldo", "cargo", "abono", "importe", "concepto"] as CampoExtracto[]) {
    const i = cabecera.findIndex((c, idx) => !usadas.has(idx) && PISTAS[campo].test(sinTildes(c)));
    if (i >= 0) { m[campo] = i; usadas.add(i); }
  }
  return m;
}

/** «1.234,56», «-1,234.56», «1.234,56 €», «(12,00)», número de Excel… */
export function leerImporte(v: any): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let s = String(v ?? "").trim();
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  s = s.replace(/[€\s]|EUR/gi, "");
  if (s.endsWith("-")) { neg = true; s = s.slice(0, -1); }
  if (s.startsWith("-")) { neg = !neg; s = s.slice(1); } else if (s.startsWith("+")) s = s.slice(1);
  const coma = s.lastIndexOf(","), punto = s.lastIndexOf(".");
  if (coma >= 0 && punto >= 0) s = coma > punto ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else if (coma >= 0) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const n = Number(s);
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}

const dos = (n: number) => String(n).padStart(2, "0");
/** Fecha a AAAA-MM-DD: Date, número de serie de Excel, dd/mm/aaaa, dd-mm-aa, aaaa-mm-dd. */
export function leerFecha(v: any): string | null {
  if (v instanceof Date && !isNaN(v.getTime())) {
    // xlsx crea la fecha a medianoche local; se redondea por si hay desfase horario.
    const d = new Date(v.getTime() + 12 * 3600 * 1000);
    return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
  }
  if (typeof v === "number" && v > 20000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    return `${d.getUTCFullYear()}-${dos(d.getUTCMonth() + 1)}-${dos(d.getUTCDate())}`;
  }
  const s = String(v ?? "").trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (m) return valida(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(s);
  if (m) return valida(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  return null;
}
function valida(a: number, mes: number, d: number): string | null {
  if (mes < 1 || mes > 12 || d < 1 || d > 31 || a < 1990 || a > 2100) return null;
  return `${a}-${dos(mes)}-${dos(d)}`;
}

/** Aplica el mapeo. Devuelve las filas válidas y cuántas se descartan (totales, líneas vacías…). */
export function filasImportables(t: TablaExtracto, m: Mapeo): { filas: FilaImportable[]; descartadas: number } {
  const filas: FilaImportable[] = [];
  let descartadas = 0;
  for (const f of t.filas) {
    const fecha = m.fecha !== undefined ? leerFecha(f[m.fecha]) : null;
    let importe: number | null = null;
    if (m.importe !== undefined) importe = leerImporte(f[m.importe]);
    else {
      const cargo = m.cargo !== undefined ? leerImporte(f[m.cargo]) : null;
      const abono = m.abono !== undefined ? leerImporte(f[m.abono]) : null;
      if (cargo !== null || abono !== null) importe = (abono ? Math.abs(abono) : 0) - (cargo ? Math.abs(cargo) : 0);
    }
    if (!fecha || importe === null || importe === 0) { descartadas++; continue; }
    filas.push({
      fecha,
      fechaValor: m.fechaValor !== undefined ? leerFecha(f[m.fechaValor]) : null,
      concepto: m.concepto !== undefined ? String(f[m.concepto] ?? "").replace(/\s+/g, " ").trim() : "",
      importe: Math.round(importe * 100) / 100,
      saldo: m.saldo !== undefined ? leerImporte(f[m.saldo]) : null,
    });
  }
  return { filas, descartadas };
}

export const CAMPOS_EXTRACTO: { k: CampoExtracto; l: string; obligatorio?: boolean }[] = [
  { k: "fecha", l: "Fecha", obligatorio: true },
  { k: "concepto", l: "Concepto" },
  { k: "importe", l: "Importe (con signo)" },
  { k: "cargo", l: "Cargo / salida" },
  { k: "abono", l: "Abono / entrada" },
  { k: "saldo", l: "Saldo" },
  { k: "fechaValor", l: "Fecha valor" },
];
