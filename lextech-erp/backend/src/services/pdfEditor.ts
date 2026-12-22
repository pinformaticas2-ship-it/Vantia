// ── Editor de PDF dentro de Dominica (09/12/2026) ─────────────────────────────
// Para los despachos externos: abrir un PDF, anotarlo, rellenar sus campos,
// firmarlo y girar/quitar páginas sin instalar nada (ningún navegador puede
// abrir PDF Studio o Acrobat por su cuenta). El frontend (EditorPdf.tsx) manda
// lo hecho ya en coordenadas del PDF (puntos, origen abajo a la izquierda) y
// aquí se escribe dentro del documento con pdf-lib:
//   · texto, resaltado, trazos a mano, marca ✓ e imágenes (firma) → se
//     incrustan en la página (quedan fijos, se ven en cualquier lector);
//   · campos de formulario → se rellenan y siguen siendo campos;
//   · páginas → girar y quitar.
// Se guarda encima (con historial) o como copia nueva en la misma ficha.
import { PDFDocument, StandardFonts, rgb, degrees, PDFTextField, PDFCheckBox, PDFDropdown, PDFRadioGroup, PDFOptionList, BlendMode, PDFFont } from 'pdf-lib';
import fs from 'fs';
import { Response } from 'express';
import { archivoDe, guardar, DavObjetivo } from './officeDav';
import { saveExpedienteAttachmentFromBuffer } from '../controllers/filesController';
import { logActivityForReq } from '../controllers/activityController';

type Punto = [number, number];
export type Anotacion =
  | { tipo: 'texto'; pagina: number; x: number; y: number; tam: number; texto: string; color?: string }
  | { tipo: 'resaltado'; pagina: number; x1: number; y1: number; x2: number; y2: number; color?: string }
  | { tipo: 'trazo'; pagina: number; puntos: Punto[]; grosor: number; color?: string }
  | { tipo: 'marca'; pagina: number; x: number; y: number; tam: number }
  | { tipo: 'imagen'; pagina: number; x: number; y: number; w: number; h: number; png: string };

export interface EdicionPdf {
  anotaciones?: Anotacion[];
  campos?: Record<string, string | boolean>;
  /** Grados a sumar a la rotación de cada página (índice desde 0). */
  rotar?: Record<string, number>;
  /** Páginas a quitar (índice desde 0). */
  quitar?: number[];
}

const color = (hex: string | undefined, def: [number, number, number]) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return rgb(...def);
  const n = parseInt(m[1], 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};
const num = (v: any) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** Lo que la fuente estándar no sabe escribir (emojis…) se cambia por «?» en vez de fallar. */
function escribible(font: PDFFont, texto: string): string {
  let out = '';
  for (const ch of texto) {
    try { font.encodeText(ch); out += ch; } catch { out += ch === '\t' ? '  ' : '?'; }
  }
  return out;
}

export async function aplicarEdicion(original: Buffer, e: EdicionPdf): Promise<Buffer> {
  const pdf = await PDFDocument.load(original, { ignoreEncryption: true, updateMetadata: false });
  const helv = await pdf.embedFont(StandardFonts.Helvetica);
  const zapf = await pdf.embedFont(StandardFonts.ZapfDingbats);
  const paginas = pdf.getPages();

  // 1. Campos del formulario (antes de tocar páginas).
  if (e.campos && Object.keys(e.campos).length) {
    const form = pdf.getForm();
    for (const [nombre, valor] of Object.entries(e.campos)) {
      try {
        const campo = form.getField(nombre);
        if (campo instanceof PDFTextField) campo.setText(escribible(helv, String(valor ?? '')));
        else if (campo instanceof PDFCheckBox) (valor === true || valor === 'true' || valor === 'Yes' || valor === 'On') ? campo.check() : campo.uncheck();
        else if (campo instanceof PDFDropdown) { if (valor) campo.select(String(valor)); else campo.clear(); }
        else if (campo instanceof PDFOptionList) { if (valor) campo.select(String(valor)); else campo.clear(); }
        else if (campo instanceof PDFRadioGroup) { if (valor) campo.select(String(valor)); else campo.clear(); }
      } catch { /* campo que pdf-lib no sabe tocar: se deja como estaba */ }
    }
    try { form.updateFieldAppearances(helv); } catch { /* algunos formularios traen apariencias propias */ }
  }

  // 2. Anotaciones, incrustadas en su página.
  for (const a of e.anotaciones || []) {
    const pag = paginas[num(a.pagina)];
    if (!pag) continue;
    const giro = degrees(pag.getRotation().angle || 0);
    switch (a.tipo) {
      case 'texto': {
        const t = escribible(helv, String(a.texto || '')).trim();
        if (t) pag.drawText(t, { x: num(a.x), y: num(a.y), size: Math.max(4, Math.min(96, num(a.tam) || 12)), font: helv, color: color(a.color, [0.06, 0.09, 0.16]), rotate: giro });
        break;
      }
      case 'resaltado': {
        const x = Math.min(num(a.x1), num(a.x2)), y = Math.min(num(a.y1), num(a.y2));
        pag.drawRectangle({ x, y, width: Math.abs(num(a.x2) - num(a.x1)), height: Math.abs(num(a.y2) - num(a.y1)), color: color(a.color, [1, 0.87, 0.2]), opacity: 0.38, blendMode: BlendMode.Multiply });
        break;
      }
      case 'trazo': {
        const pts = (a.puntos || []).filter((p) => Array.isArray(p) && p.length === 2);
        const grosor = Math.max(0.5, Math.min(20, num(a.grosor) || 1.5));
        for (let i = 1; i < pts.length; i++) {
          pag.drawLine({ start: { x: num(pts[i - 1][0]), y: num(pts[i - 1][1]) }, end: { x: num(pts[i][0]), y: num(pts[i][1]) }, thickness: grosor, color: color(a.color, [0.06, 0.09, 0.16]), lineCap: 1 as any });
        }
        break;
      }
      case 'marca':
        // Marca ✔ (fuente ZapfDingbats, la de los símbolos).
        pag.drawText('✔', { x: num(a.x), y: num(a.y), size: Math.max(6, Math.min(72, num(a.tam) || 14)), font: zapf, color: rgb(0.06, 0.09, 0.16), rotate: giro });
        break;
      case 'imagen': {
        const m = /^data:image\/png;base64,(.+)$/.exec(String(a.png || ''));
        if (!m) break;
        const img = await pdf.embedPng(Buffer.from(m[1], 'base64'));
        pag.drawImage(img, { x: num(a.x), y: num(a.y), width: Math.max(1, num(a.w)), height: Math.max(1, num(a.h)), rotate: giro });
        break;
      }
    }
  }

  // 3. Páginas: girar y, al final, quitar (de atrás adelante para no mover índices).
  for (const [i, g] of Object.entries(e.rotar || {})) {
    const pag = paginas[Number(i)];
    if (pag && num(g) % 90 === 0) pag.setRotation(degrees((((pag.getRotation().angle || 0) + num(g)) % 360 + 360) % 360));
  }
  const quitar = [...new Set((e.quitar || []).map(Number).filter((i) => i >= 0 && i < paginas.length))].sort((a, b) => b - a);
  if (quitar.length >= paginas.length) throw new Error('No se pueden quitar todas las páginas.');
  for (const i of quitar) pdf.removePage(i);

  return Buffer.from(await pdf.save());
}

// ── Rutas ───────────────────────────────────────────────────────────────────
async function editar(req: any, res: Response, k: 'c' | 't', padre: string, fileId: string) {
  try {
    const o: DavObjetivo = { k, f: String(fileId), p: String(padre), u: req.auth?.userId, o: req.organizacionId, e: Date.now() + 60_000 };
    const a = await archivoDe(o);
    if (!a) return res.status(404).json({ success: false, error: 'Archivo no encontrado.' });
    if (!/\.pdf$/i.test(a.nombre) && a.mime !== 'application/pdf') return res.status(400).json({ success: false, error: 'Solo se pueden editar PDF.' });
    const edicion = (req.body?.edicion || {}) as EdicionPdf;
    const nuevo = await aplicarEdicion(fs.readFileSync(a.ruta), edicion);

    if (req.body?.copia && k === 'c') {
      const nombre = a.nombre.replace(/(\.pdf)?$/i, ' (editado).pdf');
      const fila = await saveExpedienteAttachmentFromBuffer(o.p, nuevo, nombre, 'application/pdf', o.u);
      logActivityForReq(req, `PDF editado en Dominica (copia): ${nombre}`, 'CLIENT', o.p, nombre).catch(() => {});
      return res.json({ success: true, copia: fila });
    }
    const st = await guardar(o, nuevo, 'el editor de PDF de Dominica');
    if (st !== 200) return res.status(st).json({ success: false, error: 'No se pudo guardar el PDF.' });
    res.json({ success: true, size_bytes: nuevo.length });
  } catch (e: any) {
    const msg = String(e?.message || '');
    res.status(/encrypt/i.test(msg) ? 400 : 500).json({ success: false, error: /encrypt/i.test(msg) ? 'El PDF está protegido con contraseña y no se puede modificar.' : (msg || 'No se pudo editar el PDF.') });
  }
}
/** POST /api/files/:clientId/:fileId/pdf-editar  { edicion, copia? } */
export const editarPdfCliente = (req: any, res: Response) => editar(req, res, 'c', req.params.clientId, req.params.fileId);
/** POST /api/tasks/:id/files/:fileId/pdf-editar  { edicion } */
export const editarPdfTarea = (req: any, res: Response) => editar(req, res, 't', req.params.id, req.params.fileId);
