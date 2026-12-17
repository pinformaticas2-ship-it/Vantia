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

const RID = {
  PEN_DATA: 0x01, PEN_DATA_OPTION: 0x30, PEN_DATA_TIME_COUNT: 0x34, STATUS: 0x03, CAPABILITY: 0x09, CLEAR_SCREEN: 0x20, INKING_MODE: 0x21,
  START_IMAGE: 0x25, IMAGE_BLOCK: 0x26, END_IMAGE: 0x27,
};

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

  private async feature(id: number, datos: number[] | Uint8Array): Promise<void> {
    await this.device.sendFeatureReport(id, datos instanceof Uint8Array ? datos : new Uint8Array(datos));
  }

  // ── Imagen en la pantalla de la tableta (16/12/2026) ──────────────────────
  // Para poner los botones Aceptar / Borrar / Cancelar en la propia tableta,
  // como hacen otros programas. Wacom no publica este protocolo; se sigue el
  // conocido por la comunidad y se comprueba el estado de la tableta en cada
  // paso: si algo no cuadra se abandona y se sigue sin botones en la tableta.
  //   0x03 Status          → [estado, último resultado, …] (0 = lista / 0 = sin error)
  //   0x25 StartImageData  → [modo de codificación] (0x00 = 1 bit sin comprimir)
  //   0x26 ImageDataBlock  → [longitud (2 bytes)] [datos…] (relleno hasta el tamaño del informe)
  //   0x27 EndImageData    → [0x00 = mostrar | 0x01 = descartar]
  // Las trazas salen en la consola con el prefijo [STU].

  /** ¿Pantalla monocromo? (STU-300/430/500): es en la que se envía imagen de 1 bit. */
  get monocromo(): boolean {
    const { pantallaAncho: w, pantallaAlto: h } = this.capacidad;
    return [0x00a1, 0x00a4].includes(this.device.productId) || (w === 320 && h === 200) || (w === 640 && h === 480 && this.device.productId === 0x00a1);
  }

  /**
   * Bytes útiles de un informe según el descriptor HID. La STU-430 declara
   * todos sus informes con 2560 bytes: los datos de verdad son el primer
   * campo (con usage; en 0x26, 8 bits × 255 = 2 de longitud + 253 de datos) y
   * el resto es un relleno sin usage que no hay que contar (17/12/2026:
   * contarlo mandaba bloques de 2558 bytes y la imagen salía troceada).
   */
  private tamInforme(id: number): number {
    const buscar = (cols: any[]): number | null => {
      for (const c of cols || []) {
        for (const r of c.featureReports || []) {
          if (r.reportId !== id) continue;
          const utiles = (r.items || []).filter((it: any) => !it.isArray && (it.usages?.length || 0) > 0);
          const bits = utiles.reduce((s: number, it: any) => s + (it.reportSize || 0) * (it.reportCount || 0), 0);
          return bits ? bits / 8 : null;
        }
        const h = buscar(c.children);
        if (h) return h;
      }
      return null;
    };
    const n = buscar(this.device.collections);
    // Por encima de 1 KB no es un bloque de imagen real: se usa el de la STU-430.
    return Math.round(n && n <= 1024 ? n : 255);
  }

  private async estado(): Promise<{ estado: number; resultado: number } | null> {
    try {
      const dv: DataView = await this.device.receiveFeatureReport(RID.STATUS);
      const o = dv.byteLength >= 3 && dv.getUint8(0) === RID.STATUS ? 1 : 0;
      return { estado: dv.getUint8(o), resultado: dv.getUint8(o + 1) };
    } catch { return null; }
  }

  /** Espera a que la tableta esté en `estado` sin error (o hasta `ms`). */
  private async esperar(estados: number[], ms: number): Promise<{ estado: number; resultado: number } | null> {
    const fin = Date.now() + ms;
    let s = await this.estado();
    while (s && (s.resultado !== 0 || !estados.includes(s.estado)) && Date.now() < fin) {
      if (s.resultado !== 0) return s; // error: no tiene sentido seguir esperando
      await new Promise((r) => setTimeout(r, 15));
      s = await this.estado();
    }
    return s;
  }

  /**
   * Envía una imagen de 1 bit (filas de izquierda a derecha, bit más alto
   * primero, ancho/8 bytes por fila) a la pantalla. Devuelve false si la
   * tableta no la acepta; en ese caso la deja como estaba (limpia y con tinta).
   */
  async mostrarImagen1Bit(bits: Uint8Array): Promise<boolean> {
    const log = (...a: any[]) => console.info('[STU]', ...a);
    const tamDatos = this.tamInforme(RID.IMAGE_BLOCK) - 2;
    log('subir imagen', { bytes: bits.length, tamDatos, producto: this.device.productId.toString(16), capacidad: this.capacidad });
    try {
      await this.tinta(false);
      const listo = await this.esperar([0], 1000);
      log('estado antes', listo);
      await this.feature(RID.START_IMAGE, [0x00]);
      let s = await this.esperar([1, 0], 1000);
      log('tras StartImageData', s);
      if (s && s.resultado !== 0) throw new Error(`StartImageData rechazado (${s.resultado})`);
      for (let i = 0; i < bits.length; i += tamDatos) {
        const trozo = bits.subarray(i, i + tamDatos);
        const bloque = new Uint8Array(tamDatos + 2);
        bloque[0] = trozo.length & 0xff;         // longitud: byte bajo primero
        bloque[1] = (trozo.length >> 8) & 0xff;
        bloque.set(trozo, 2);
        await this.feature(RID.IMAGE_BLOCK, bloque);
        s = await this.esperar([1, 0], 1000);
        if (s && s.resultado !== 0) throw new Error(`bloque ${i / tamDatos} rechazado (estado ${s.estado}, resultado ${s.resultado})`);
      }
      await this.feature(RID.END_IMAGE, [0x00]);
      s = await this.esperar([0], 3000);
      log('tras EndImageData', s);
      if (s && s.resultado !== 0) throw new Error(`EndImageData rechazado (${s.resultado})`);
      await this.tinta(true);
      return true;
    } catch (e: any) {
      console.warn('[STU] la tableta no acepta la imagen; se sigue sin botones en ella:', e?.message || e);
      try { await this.feature(RID.END_IMAGE, [0x01]); } catch { /* nada */ }
      try { await this.borrarPantalla(); await this.tinta(true); } catch { /* nada */ }
      return false;
    }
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
