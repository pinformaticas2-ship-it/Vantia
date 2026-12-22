// IBAN: comprobación del dígito de control (ISO 13616, módulo 97) y formato en grupos de 4.

export const limpiarIban = (v: string) => String(v || "").replace(/[\s-]/g, "").toUpperCase();

/** true si el IBAN es válido; null si está vacío (no hay nada que comprobar). */
export function ibanValido(v: string): boolean | null {
  const s = limpiarIban(v);
  if (!s) return null;
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  if (s.startsWith("ES") && s.length !== 24) return false;
  const reordenado = s.slice(4) + s.slice(0, 4);
  let resto = 0;
  for (const ch of reordenado) {
    const n = /\d/.test(ch) ? ch : String(ch.charCodeAt(0) - 55);
    for (const d of n) resto = (resto * 10 + Number(d)) % 97;
  }
  return resto === 1;
}

export const formatearIban = (v: string) => limpiarIban(v).replace(/(.{4})/g, "$1 ").trim();
