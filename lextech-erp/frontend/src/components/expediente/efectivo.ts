// Recibos de pagos y cobros en efectivo (03/12/2026): variables y relleno del
// texto. El servidor (backend/src/controllers/efectivoController.ts) rellena
// el texto definitivo al firmar con estas mismas reglas; aquí es la vista previa.

export type TipoRecibo = "pago" | "cobro";

export const VARIABLES_RECIBO: { k: string; l: string }[] = [
  { k: "nombre", l: "Nombre de la persona" },
  { k: "tipo_documento", l: "DNI / NIE (según el documento)" },
  { k: "documento", l: "Número de DNI/NIE" },
  { k: "importe", l: "Importe (1.250,00 €)" },
  { k: "importe_letras", l: "Importe en letras" },
  { k: "concepto", l: "Concepto" },
  { k: "fecha", l: "Fecha de la firma (3 de diciembre de 2026)" },
  { k: "fecha_corta", l: "Fecha de la firma (03/12/2026)" },
  { k: "lugar", l: "Lugar" },
  { k: "despacho", l: "Nombre del despacho" },
  { k: "cif_despacho", l: "CIF del despacho" },
  { k: "expediente", l: "Referencia del expediente" },
  { k: "cliente", l: "Cliente del expediente" },
  { k: "numero", l: "Número de recibo" },
];

export function tipoDocumento(doc: string): string {
  const d = String(doc || "").toUpperCase().replace(/[\s.-]/g, "");
  if (/^[XYZ]\d{7}[A-Z]$/.test(d)) return "NIE";
  if (/^\d{8}[A-Z]$/.test(d)) return "DNI";
  if (/^[A-HJNP-SUVW]\d{7}[0-9A-J]$/.test(d)) return "CIF";
  return "DNI/NIE";
}

/** Comprueba la letra de control de un DNI o NIE. null si no lo parece. */
export function documentoValido(doc: string): boolean | null {
  const d = String(doc || "").toUpperCase().replace(/[\s.-]/g, "");
  const m = /^([XYZ]?)(\d{7,8})([A-Z])$/.exec(d);
  if (!m) return null;
  const num = Number((m[1] ? "XYZ".indexOf(m[1]) : "") + m[2]);
  return "TRWAGMYFPDXBNJZSQVHLCKE"[num % 23] === m[3];
}

export const importeTexto = (n: number) =>
  `${n.toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: true })} €`;

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export function fechaLarga(d = new Date()) { return `${d.getDate()} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`; }
export function fechaCorta(d = new Date()) { return d.toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" }); }

// ── Euros en letras (mismo criterio que plantillasFormulas.ts del servidor) ──
const UNIDADES = ["cero", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez",
  "once", "doce", "trece", "catorce", "quince", "dieciséis", "diecisiete", "dieciocho", "diecinueve", "veinte",
  "veintiuno", "veintidós", "veintitrés", "veinticuatro", "veinticinco", "veintiséis", "veintisiete", "veintiocho", "veintinueve"];
const DECENAS = ["", "", "", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"];
const CENTENAS = ["", "ciento", "doscientos", "trescientos", "cuatrocientos", "quinientos", "seiscientos", "setecientos", "ochocientos", "novecientos"];
function hasta999(n: number, apocope: boolean): string {
  if (n === 100) return "cien";
  const c = Math.floor(n / 100), r = n % 100;
  let txt = "";
  if (r < 30) txt = r ? UNIDADES[r] : "";
  else { const d = Math.floor(r / 10), u = r % 10; txt = DECENAS[d] + (u ? " y " + UNIDADES[u] : ""); }
  if (apocope) txt = txt.replace(/veintiuno$/, "veintiún").replace(/(^|\s)uno$/, "$1un");
  return [CENTENAS[c], txt].filter(Boolean).join(" ");
}
function enteroEnLetras(n: number, apocope = false): string {
  n = Math.floor(Math.abs(n));
  if (n === 0) return "cero";
  if (n >= 1e15) return String(n);
  const partes: string[] = [];
  const billones = Math.floor(n / 1e12), millones = Math.floor((n % 1e12) / 1e6), miles = Math.floor((n % 1e6) / 1e3), resto = n % 1e3;
  const grupo = (x: number, uno: string, varios: string) => { if (!x) return; partes.push(x === 1 ? "un " + uno : enteroEnLetras(x, true) + " " + varios); };
  grupo(billones, "billón", "billones");
  grupo(millones, "millón", "millones");
  if (miles) partes.push(miles === 1 ? "mil" : hasta999(miles, true) + " mil");
  if (resto) partes.push(hasta999(resto, apocope));
  return partes.join(" ");
}
export function eurosEnLetras(n: number): string {
  if (!Number.isFinite(n)) return "";
  let cents = Math.round(Math.abs(n) * 100);
  const ent = Math.floor(cents / 100); cents %= 100;
  const deEuros = ent >= 1e6 && ent % 1e6 === 0 ? "de euros" : ent === 1 ? "euro" : "euros";
  let txt = `${enteroEnLetras(ent, true)} ${deEuros}`;
  if (cents) txt += ` con ${enteroEnLetras(cents, true)} ${cents === 1 ? "céntimo" : "céntimos"}`;
  return (n < 0 ? "menos " : "") + txt;
}

/** Trozos del texto: literal o variable (para resaltar las variables en la vista previa). */
export function trozosPlantilla(texto: string, v: Record<string, string>): { t: string; variable?: string; vacia?: boolean }[] {
  const out: { t: string; variable?: string; vacia?: boolean }[] = [];
  let ultimo = 0;
  for (const m of String(texto || "").matchAll(/\{\{\s*([a-z_]+)\s*\}\}/gi)) {
    if (m.index! > ultimo) out.push({ t: texto.slice(ultimo, m.index) });
    const k = m[1].toLowerCase();
    if (k in v) out.push({ t: v[k] || `[${k}]`, variable: k, vacia: !v[k] });
    else out.push({ t: m[0] });
    ultimo = m.index! + m[0].length;
  }
  if (ultimo < texto.length) out.push({ t: texto.slice(ultimo) });
  return out;
}
