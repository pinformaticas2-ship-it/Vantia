// ── Norma 43 (AEB, Cuaderno 43): extracto de movimientos bancarios ──────────
// El formato que descarga cualquier banco español en «Exportar movimientos →
// Norma 43 / Cuaderno 43 / AEB43». Registros de 80 caracteres:
//   11  cabecera de cuenta (entidad, oficina, cuenta, fechas, saldo inicial)
//   22  movimiento (fechas, concepto común, debe/haber, importe, referencias)
//   23  conceptos complementarios del movimiento anterior (hasta 5)
//   24  equivalencia de divisa (se ignora)
//   33  final de cuenta (totales y saldo final)
//   88  fin de fichero
// Posiciones 1-indexadas como en el cuaderno; aquí se usan con slice(0-indexed).

export interface MovimientoN43 {
  fecha: string;          // AAAA-MM-DD (operación)
  fechaValor: string | null;
  conceptoComun: string;  // 2 dígitos (01 talones, 02 abonarés, 03 domiciliados, 04 transferencias…)
  conceptoPropio: string;
  importe: number;        // con signo: + abono (entra), − cargo (sale)
  documento: string;
  referencia1: string;
  referencia2: string;
  concepto: string;       // complementarios (registros 23) o, si no hay, las referencias
  saldo: number | null;   // saldo tras el movimiento (calculado)
}

export interface CuentaN43 {
  entidad: string;
  oficina: string;
  cuenta: string;
  /** entidad + oficina + cuenta (18 dígitos) para reconocer la cuenta en otras importaciones. */
  clave: string;
  nombre: string;
  divisa: string;
  fechaInicial: string | null;
  fechaFinal: string | null;
  saldoInicial: number;
  saldoFinal: number | null;
  movimientos: MovimientoN43[];
  avisos: string[];
}

// Códigos de entidad más habituales (Banco de España).
export const ENTIDADES: Record<string, string> = {
  '0049': 'Banco Santander', '0182': 'BBVA', '2100': 'CaixaBank', '0081': 'Banco Sabadell', '0128': 'Bankinter',
  '2085': 'Ibercaja', '1465': 'ING', '0073': 'Openbank', '3058': 'Cajamar', '2080': 'Abanca', '2095': 'Kutxabank',
  '2103': 'Unicaja', '0061': 'Banca March', '3025': "Caixa d'Enginyers", '1491': 'Triodos Bank', '0019': 'Deutsche Bank',
  '0239': 'EVO Banco', '0186': 'Banco Mediolanum', '2038': 'Bankia', '0487': 'Banco Mare Nostrum', '3035': 'Caja Laboral',
};

const ISO_DIVISA: Record<string, string> = { '978': 'EUR', '840': 'USD', '826': 'GBP', '756': 'CHF' };

function fecha(aammdd: string): string | null {
  if (!/^\d{6}$/.test(aammdd)) return null;
  const aa = Number(aammdd.slice(0, 2)), mm = aammdd.slice(2, 4), dd = aammdd.slice(4, 6);
  if (mm === '00' || dd === '00') return null;
  // Los extractos son recientes: 00-69 → 20xx, 70-99 → 19xx.
  return `${aa < 70 ? 2000 + aa : 1900 + aa}-${mm}-${dd}`;
}
const cantidad = (s: string) => Number(s) / 100;
const limpio = (s: string) => s.replace(/\s+/g, ' ').trim();

export class ErrorNorma43 extends Error {}

/** ¿Este texto parece un fichero Norma 43? */
export function esNorma43(texto: string): boolean {
  const primera = texto.replace(/^﻿/, '').split(/\r?\n/).find((l) => l.trim()) || '';
  return /^11\d{18}\d{12}[12]\d{14}/.test(primera);
}

export function parseNorma43(texto: string): CuentaN43[] {
  const lineas = texto.replace(/^﻿/, '').split(/\r?\n/).map((l) => l.replace(/\s+$/, '')).filter((l) => l.length >= 2);
  if (!lineas.length || !lineas[0].startsWith('11')) throw new ErrorNorma43('El archivo no es un extracto Norma 43 (debe empezar por un registro 11).');
  const cuentas: CuentaN43[] = [];
  let c: CuentaN43 | null = null;
  let ultimo: MovimientoN43 | null = null;
  let complementos: string[] = [];
  let saldo = 0;

  const cerrarMovimiento = () => {
    if (ultimo && complementos.length) ultimo.concepto = limpio(complementos.join(' '));
    complementos = [];
  };

  lineas.forEach((l, i) => {
    const l80 = l.padEnd(80, ' ');
    const tipo = l80.slice(0, 2);
    if (tipo === '11') {
      cerrarMovimiento();
      const signo = l80[32] === '1' ? -1 : 1;
      saldo = signo * cantidad(l80.slice(33, 47));
      c = {
        entidad: l80.slice(2, 6), oficina: l80.slice(6, 10), cuenta: l80.slice(10, 20),
        clave: l80.slice(2, 20), nombre: limpio(l80.slice(51, 77)),
        divisa: ISO_DIVISA[l80.slice(47, 50)] || l80.slice(47, 50),
        fechaInicial: fecha(l80.slice(20, 26)), fechaFinal: fecha(l80.slice(26, 32)),
        saldoInicial: saldo, saldoFinal: null, movimientos: [], avisos: [],
      };
      cuentas.push(c);
      ultimo = null;
    } else if (tipo === '22') {
      if (!c) throw new ErrorNorma43(`Línea ${i + 1}: movimiento sin cabecera de cuenta.`);
      cerrarMovimiento();
      const signo = l80[27] === '1' ? -1 : 1; // 1 = debe (cargo), 2 = haber (abono)
      const importe = Math.round(signo * cantidad(l80.slice(28, 42)) * 100) / 100;
      saldo = Math.round((saldo + importe) * 100) / 100;
      const f = fecha(l80.slice(10, 16));
      if (!f) throw new ErrorNorma43(`Línea ${i + 1}: fecha de operación no válida.`);
      ultimo = {
        fecha: f, fechaValor: fecha(l80.slice(16, 22)), conceptoComun: l80.slice(22, 24), conceptoPropio: l80.slice(24, 27),
        importe, documento: limpio(l80.slice(42, 52)).replace(/^0+$/, ''), referencia1: limpio(l80.slice(52, 64)).replace(/^0+$/, ''),
        referencia2: limpio(l80.slice(64, 80)), concepto: '', saldo,
      };
      ultimo.concepto = limpio([ultimo.referencia2, ultimo.referencia1].filter(Boolean).join(' '));
      c.movimientos.push(ultimo);
    } else if (tipo === '23') {
      if (ultimo) complementos.push(l80.slice(4, 42), l80.slice(42, 80));
    } else if (tipo === '33') {
      cerrarMovimiento();
      if (c) {
        const signo = l80[58] === '1' ? -1 : 1;
        c.saldoFinal = signo * cantidad(l80.slice(59, 73));
        if (Math.abs(c.saldoFinal - saldo) > 0.005) {
          c.avisos.push(`El saldo final del banco (${c.saldoFinal.toFixed(2)}) no coincide con la suma de movimientos (${saldo.toFixed(2)}).`);
        }
      }
      ultimo = null;
    } else if (tipo === '88') {
      cerrarMovimiento();
    }
  });
  cerrarMovimiento();
  if (!cuentas.length) throw new ErrorNorma43('No se encontró ninguna cuenta en el archivo.');
  return cuentas;
}

/** Etiqueta del concepto común AEB (para mostrar y categorizar). */
export const CONCEPTOS_COMUNES: Record<string, string> = {
  '01': 'Talones / reintegros', '02': 'Abonarés / ingresos', '03': 'Domiciliaciones / recibos', '04': 'Transferencias',
  '05': 'Amortizaciones', '06': 'Remesas de efectos', '07': 'Suscripciones', '08': 'Dividendos', '09': 'Valores',
  '10': 'Cheques de gasolina', '11': 'Cajeros', '12': 'Tarjetas', '13': 'Operaciones en el extranjero', '14': 'Devoluciones e impagados',
  '15': 'Nóminas y seguros sociales', '16': 'Timbres / corretajes', '17': 'Intereses / comisiones', '98': 'Anulaciones', '99': 'Varios',
};
