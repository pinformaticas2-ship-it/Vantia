// ── Tabletas de firma Wacom STU (STU-430, 530, 540…) por WebHID (03/12/2026) ──
// Sin instalar nada: Chrome y Edge hablan con la tableta directamente por USB
// (WebHID). La primera vez el navegador pregunta qué dispositivo usar; después
// se reconecta sola mientras siga enchufada.
//
// Protocolo STU (informes HID «feature» e «input», números en big-endian):
//   0x09 Capability  → maxX, maxY, maxPresión, ancho y alto de su pantalla
//   0x20 ClearScreen → borra la pantalla de la tableta
//   0x21 InkingMode  → 1: la tableta pinta la tinta en su pantalla al firmar
//   0x01 PenData     → [rdy|sw|presión(12 bits)] [presión] [x hi] [x lo] [y hi] [y lo]
//   (0x30 y 0x34 son variantes del mismo PenData con más datos detrás.)
//
// Requisitos: Chrome o Edge en escritorio, página en https (o localhost) y
// que ningún otro programa (p. ej. el software de firma de Wacom) tenga la
// tableta abierta en ese momento.

export const WACOM_VENDOR_ID = 0x056a;

const RID = { PEN_DATA: 0x01, PEN_DATA_OPTION: 0x30, PEN_DATA_TIME_COUNT: 0x34, CAPABILITY: 0x09, CLEAR_SCREEN: 0x20, INKING_MODE: 0x21 };

// Valores de fábrica por si la tableta no responde al informe de capacidad.
const POR_DEFECTO: Record<number, Capacidad> = {
  0x00a4: { maxX: 9600, maxY: 6000, maxPresion: 1023, pantallaAncho: 320, pantallaAlto: 200 }, // STU-430
  0x00a1: { maxX: 10000, maxY: 7500, maxPresion: 1023, pantallaAncho: 640, pantallaAlto: 480 }, // STU-500
  0x00a2: { maxX: 9600, maxY: 7200, maxPresion: 1023, pantallaAncho: 320, pantallaAlto: 240 }, // STU-520
  0x00a3: { maxX: 10000, maxY: 7500, maxPresion: 1023, pantallaAncho: 640, pantallaAlto: 480 }, // STU-530
  0x00a8: { maxX: 10000, maxY: 7500, maxPresion: 1023, pantallaAncho: 640, pantallaAlto: 480 }, // STU-540
};
const GENERICA: Capacidad = POR_DEFECTO[0x00a4];

export interface Capacidad { maxX: number; maxY: number; maxPresion: number; pantallaAncho: number; pantallaAlto: number }
/** Punto normalizado: x e y entre 0 y 1, presión entre 0 y 1. */
export interface PuntoStu { x: number; y: number; presion: number; abajo: boolean }

// WebHID todavía no viene en los tipos de TypeScript de la DOM.
type HIDDevice = any;
const hid = (): any => (typeof navigator !== 'undefined' ? (navigator as any).hid : undefined);

/** ¿Este navegador puede hablar con la tableta? (Chrome/Edge de escritorio, https). */
export function webHidDisponible(): boolean {
  return Boolean(hid()) && (typeof window === 'undefined' || window.isSecureContext);
}

function esStu(d: HIDDevice): boolean {
  if (d?.vendorId !== WACOM_VENDOR_ID) return false;
  if (/stu/i.test(d.productName || '')) return true;
  if (POR_DEFECTO[d.productId]) return true;
  // Las STU exponen una colección de uso propio de Wacom (0xFF00).
  return (d.collections || []).some((c: any) => c.usagePage === 0xff00);
}

/** Una tableta ya autorizada en este navegador (no pregunta nada). */
export async function tabletaAutorizada(): Promise<HIDDevice | null> {
  if (!webHidDisponible()) return null;
  try {
    const ds: HIDDevice[] = await hid().getDevices();
    return ds.find(esStu) || null;
  } catch { return null; }
}

/** Pide al usuario que elija la tableta (tiene que ir tras un clic). */
export async function elegirTableta(): Promise<HIDDevice | null> {
  if (!webHidDisponible()) return null;
  const ds: HIDDevice[] = await hid().requestDevice({ filters: [{ vendorId: WACOM_VENDOR_ID }] });
  return ds.find(esStu) || ds[0] || null;
}

export class TabletaStu {
  readonly device: HIDDevice;
  capacidad: Capacidad = GENERICA;
  private onPunto: (p: PuntoStu) => void;
  private handler = (e: any) => this.alRecibir(e);
  private desconexion = (e: any) => { if (e.device === this.device) this.onDesconectada?.(); };
  onDesconectada?: () => void;

  constructor(device: HIDDevice, onPunto: (p: PuntoStu) => void) {
    this.device = device;
    this.onPunto = onPunto;
  }

  get nombre(): string { return this.device?.productName || 'Wacom STU'; }

  async abrir(tinta = true): Promise<void> {
    if (!this.device.opened) await this.device.open();
    this.capacidad = await this.leerCapacidad();
    this.device.addEventListener('inputreport', this.handler);
    hid()?.addEventListener?.('disconnect', this.desconexion);
    await this.borrarPantalla();
    await this.tinta(tinta);
  }

  /** Con la tinta apagada la tableta no pinta nada en su pantalla. */
  async tinta(on: boolean): Promise<void> {
    await this.feature(RID.INKING_MODE, [on ? 1 : 0]);
  }

  /** Borra la tinta de la pantalla de la tableta. */
  async borrarPantalla(): Promise<void> {
    await this.feature(RID.CLEAR_SCREEN, [0]);
  }

  async cerrar(): Promise<void> {
    this.device.removeEventListener('inputreport', this.handler);
    hid()?.removeEventListener?.('disconnect', this.desconexion);
    try { await this.feature(RID.INKING_MODE, [0]); } catch { /* ya desconectada */ }
    try { await this.borrarPantalla(); } catch { /* idem */ }
    try { if (this.device.opened) await this.device.close(); } catch { /* idem */ }
  }

  private async feature(id: number, datos: number[]): Promise<void> {
    await this.device.sendFeatureReport(id, new Uint8Array(datos));
  }

  private async leerCapacidad(): Promise<Capacidad> {
    const def = POR_DEFECTO[this.device.productId] || GENERICA;
    try {
      const dv: DataView = await this.device.receiveFeatureReport(RID.CAPABILITY);
      // Chrome incluye el número de informe como primer byte.
      const o = dv.byteLength >= 11 && dv.getUint8(0) === RID.CAPABILITY ? 1 : 0;
      const c: Capacidad = {
        maxX: dv.getUint16(o, false), maxY: dv.getUint16(o + 2, false), maxPresion: dv.getUint16(o + 4, false),
        pantallaAncho: dv.getUint16(o + 6, false), pantallaAlto: dv.getUint16(o + 8, false),
      };
      const razonable = c.maxX > 1000 && c.maxX < 65000 && c.maxY > 1000 && c.maxY < 65000 && c.maxPresion > 100 && c.maxPresion < 4096;
      return razonable ? c : def;
    } catch {
      return def;
    }
  }

  private alRecibir(e: any) {
    if (e.reportId !== RID.PEN_DATA && e.reportId !== RID.PEN_DATA_OPTION && e.reportId !== RID.PEN_DATA_TIME_COUNT) return;
    const dv: DataView = e.data;
    if (dv.byteLength < 6) return;
    const b0 = dv.getUint8(0);
    const presionCruda = ((b0 & 0x0f) << 8) | dv.getUint8(1);
    const x = dv.getUint16(2, false);
    const y = dv.getUint16(4, false);
    const { maxX, maxY, maxPresion } = this.capacidad;
    const presion = Math.min(1, presionCruda / maxPresion);
    // Toca la pantalla si hay algo de presión (más de un 1 %, para no pintar
    // al pasar el lápiz cerca sin apoyarlo).
    const abajo = presion > 0.01;
    this.onPunto({ x: Math.min(1, x / maxX), y: Math.min(1, y / maxY), presion, abajo });
  }
}
