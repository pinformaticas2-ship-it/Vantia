import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import pool from '../config/database';

// ── Plantillas añadidas por el despacho (03/12/2026) ────────────────────────
// Desde Documentos («Usar plantilla» → Añadir plantilla) o desde Ajustes, el
// despacho sube sus propios Word. Si tiene carpeta en la nube van allí (ver
// plantillasNube); si no, se guardan en la tabla plantillas_despacho, solo
// para esa organización, y se ven junto a las integradas. Ref: "propia:<id>".

const CACHE = path.join(os.tmpdir(), 'vantia-plantillas-propias');
// (no «Plantillas del despacho»: así se llaman todas, y la carpeta se confundía con la ventana)
export const CARPETA_PROPIAS = 'Propias del despacho';
const MAX = 25 * 1024 * 1024;

export interface PlantillaPropia { ref: string; id: string; nombre: string; carpeta: string; ext: string; tamano: number; subidaPor: string | null; updatedAt: string }

const idDe = (ref: string) => (/^propia:(\d{1,18})$/.exec(ref || '') || [])[1] || null;
export const esRefPropia = (ref: string | undefined) => !!ref && !!idDe(ref);

/** Nombre de archivo limpio (sin rutas ni caracteres raros). */
export function nombreSeguro(nombre: string): string {
  return (nombre.split(/[\\/]/).pop() || '').replace(/[\u0000-\u001f<>:"|?*]/g, '').trim().slice(0, 200);
}
/** Subcarpeta limpia: "Civil/Familia" (sin .. ni barras sobrantes). */
export function carpetaSegura(c: string): string {
  return String(c || '').split(/[\\/]+/).map((x) => x.replace(/[\u0000-\u001f<>:"|?*]/g, '').trim()).filter((x) => x && x !== '.' && x !== '..').join('/').slice(0, 200);
}

export async function listarPropias(organizacionId: string): Promise<PlantillaPropia[]> {
  const { rows } = await pool.query(
    `SELECT id, nombre, carpeta, tamano, subida_por, updated_at FROM plantillas_despacho WHERE organizacion_id = $1 ORDER BY carpeta, nombre`,
    [organizacionId]);
  return rows.map((r: any) => ({
    ref: `propia:${r.id}`, id: String(r.id), nombre: r.nombre, carpeta: r.carpeta || '', ext: path.extname(r.nombre).toLowerCase(),
    tamano: r.tamano, subidaPor: r.subida_por, updatedAt: r.updated_at,
  }));
}

/** Guarda (o sustituye, si ya hay una con ese nombre en esa carpeta) una plantilla. */
export async function guardarPropia(organizacionId: string, nombre: string, contenido: Buffer, carpeta: string, userId: string): Promise<PlantillaPropia> {
  const n = nombreSeguro(nombre);
  if (!/\.docx?$/i.test(n) || n.startsWith('~$')) throw new Error('Solo se pueden añadir documentos de Word (.docx o .doc).');
  if (!contenido.length || contenido.length > MAX) throw new Error('El archivo está vacío o pasa de 25 MB.');
  // Un .docx es un zip; un .doc, un documento OLE. Lo demás no se acepta.
  const esDocx = contenido.slice(0, 4).toString('hex') === '504b0304';
  const esDoc = contenido.slice(0, 8).toString('hex') === 'd0cf11e0a1b11ae1';
  if (!(esDocx || esDoc)) throw new Error(`«${n}» no es un documento de Word válido.`);
  const { rows } = await pool.query(
    `INSERT INTO plantillas_despacho (organizacion_id, carpeta, nombre, contenido, tamano, subida_por)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (organizacion_id, carpeta, nombre)
     DO UPDATE SET contenido = EXCLUDED.contenido, tamano = EXCLUDED.tamano, subida_por = EXCLUDED.subida_por, updated_at = NOW()
     RETURNING id, nombre, carpeta, tamano, subida_por, updated_at`,
    [organizacionId, carpetaSegura(carpeta), n, contenido, contenido.length, userId || null]);
  const r = rows[0];
  return { ref: `propia:${r.id}`, id: String(r.id), nombre: r.nombre, carpeta: r.carpeta, ext: path.extname(r.nombre).toLowerCase(), tamano: r.tamano, subidaPor: r.subida_por, updatedAt: r.updated_at };
}

export async function borrarPropia(organizacionId: string, ref: string): Promise<boolean> {
  const id = idDe(ref);
  if (!id) return false;
  const r = await pool.query(`DELETE FROM plantillas_despacho WHERE id = $1 AND organizacion_id = $2`, [id, organizacionId]);
  return (r.rowCount || 0) > 0;
}

/** Ruta local (en caché) de una plantilla propia de esta organización, o null. */
export async function rutaPropia(organizacionId: string, ref: string): Promise<string | null> {
  const id = idDe(ref);
  if (!id) return null;
  const { rows } = await pool.query(`SELECT nombre, updated_at FROM plantillas_despacho WHERE id = $1 AND organizacion_id = $2`, [id, organizacionId]);
  if (!rows[0]) return null;
  const ext = path.extname(rows[0].nombre).toLowerCase() || '.docx';
  const clave = crypto.createHash('sha1').update(`${organizacionId}|${id}|${new Date(rows[0].updated_at).getTime()}`).digest('hex');
  const dir = path.join(CACHE, organizacionId);
  const destino = path.join(dir, `${clave}${ext}`);
  if (fs.existsSync(destino)) return destino;
  const c = await pool.query(`SELECT contenido FROM plantillas_despacho WHERE id = $1 AND organizacion_id = $2`, [id, organizacionId]);
  if (!c.rows[0]) return null;
  await fs.promises.mkdir(dir, { recursive: true });
  // Se escribe aparte y se renombra: dos peticiones a la vez no ven un archivo a medias.
  const tmp = `${destino}.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
  await fs.promises.writeFile(tmp, c.rows[0].contenido);
  await fs.promises.rename(tmp, destino).catch(async () => { await fs.promises.rm(tmp, { force: true }); });
  return destino;
}

export async function nombrePropia(organizacionId: string, ref: string): Promise<string | null> {
  const id = idDe(ref);
  if (!id) return null;
  const { rows } = await pool.query(`SELECT nombre FROM plantillas_despacho WHERE id = $1 AND organizacion_id = $2`, [id, organizacionId]);
  return rows[0]?.nombre || null;
}

/** Guarda una plantilla propia editada (editor de Ajustes). Un .doc pasa a .docx. */
export async function actualizarPropia(organizacionId: string, ref: string, docx: Buffer): Promise<string> {
  const id = idDe(ref);
  if (!id) throw new Error('Plantilla no encontrada.');
  const { rows } = await pool.query(`SELECT nombre FROM plantillas_despacho WHERE id = $1 AND organizacion_id = $2`, [id, organizacionId]);
  if (!rows[0]) throw new Error('Plantilla no encontrada.');
  const nombre = String(rows[0].nombre).replace(/\.doc$/i, '.docx');
  const r = await pool.query(
    `UPDATE plantillas_despacho SET contenido = $3, tamano = $4, nombre = $5, updated_at = NOW()
      WHERE id = $1 AND organizacion_id = $2 RETURNING id`,
    [id, organizacionId, docx, docx.length, nombre]).catch((e) => {
    if (e?.code === '23505') throw new Error(`Ya hay otra plantilla llamada «${nombre}» en esa carpeta.`);
    throw e;
  });
  if (!r.rowCount) throw new Error('Plantilla no encontrada.');
  return ref;
}
