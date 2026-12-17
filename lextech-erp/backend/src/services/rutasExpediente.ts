// ── Rutas de tramitación del expediente (16/12/2026) ────────────────────────
// Una ruta es la lista ordenada de etapas de un procedimiento concreto
// (juicio ordinario, medidas de apoyo, despido…) con las tareas que se crean
// solas al abrir el expediente o al pasar a cada etapa. Cada expediente puede
// tener la suya (expedientes.ruta_id); si no tiene, sigue usando las etapas
// por tipo de expediente de antes (expediente_etapas / plantillas).
//
// Concurrencia: guardar una ruta lleva versión (updated_at) y devuelve 409 si
// otra persona la cambió mientras tanto; asignar la ruta bloquea la fila del
// expediente; las tareas no se duplican (plantilla_id + bloqueo por tarea).
import { randomUUID } from 'crypto';
import pool from '../config/database';
import { CATALOGO_RUTAS, TareaCat } from './rutasCatalogo';

export interface TareaRuta { id: string; titulo: string; tipo_tarea: string; dias: number | null; habiles: boolean; prioridad: string }
export interface EtapaRuta { nombre: string; tareas: TareaRuta[] }
export interface Ruta {
  id: string; clave: string | null; nombre: string; descripcion: string; tipo: string | null;
  palabras: string[]; etapas: EtapaRuta[]; al_abrir: TareaRuta[]; archivada: boolean; updated_at: string; expedientes?: number;
}

const TIPOS_TAREA = ['otro', 'plazo_procesal', 'escrito', 'gestion', 'reunion', 'vista_juicio', 'llamada', 'diligencia', 'pago'];
const PRIOS = ['alta', 'media', 'baja'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const esUuid = (s: any) => typeof s === 'string' && UUID.test(s);

export class ErrorRuta extends Error { constructor(msg: string, public status = 400, public extra: any = {}) { super(msg); } }

function tarea(it: any): TareaRuta | null {
  const titulo = String(it?.titulo || '').trim().slice(0, 300);
  if (!titulo) return null;
  const dias = it?.dias === '' || it?.dias == null ? null : Math.max(0, Math.min(3650, Math.round(Number(it.dias)) || 0));
  return {
    id: esUuid(it?.id) ? it.id : randomUUID(),
    titulo,
    tipo_tarea: TIPOS_TAREA.includes(it?.tipo_tarea) ? it.tipo_tarea : 'otro',
    dias,
    habiles: it?.habiles !== false,
    prioridad: PRIOS.includes(it?.prioridad) ? it.prioridad : 'media',
  };
}
const tareas = (arr: any): TareaRuta[] => (Array.isArray(arr) ? arr : []).slice(0, 30).map(tarea).filter(Boolean) as TareaRuta[];

/** Limpia y valida lo que llega del navegador (o del catálogo). */
export function normalizarRuta(b: any) {
  const nombre = String(b?.nombre || '').trim().slice(0, 200);
  if (!nombre) throw new ErrorRuta('Ponle un nombre a la ruta.');
  const vistos = new Set<string>();
  const etapas: EtapaRuta[] = [];
  const renombres: [string, string][] = [];
  for (const e of (Array.isArray(b?.etapas) ? b.etapas : []).slice(0, 40)) {
    const n = String(typeof e === 'string' ? e : e?.nombre || '').trim().slice(0, 200);
    if (!n || vistos.has(n.toLowerCase())) continue;
    vistos.add(n.toLowerCase());
    // «antes»: nombre que tenía la etapa al abrir el editor (para renombrarla en los expedientes).
    const antes = typeof e?.antes === 'string' ? e.antes.trim().slice(0, 200) : '';
    if (antes && antes !== n) renombres.push([antes, n]);
    etapas.push({ nombre: n, tareas: tareas(e?.tareas) });
  }
  if (!etapas.length) throw new ErrorRuta('Pon al menos una etapa.');
  // Un mismo id de tarea no puede repetirse (se usa para no duplicar tareas).
  const ids = new Set<string>();
  const unico = (t: TareaRuta) => { if (ids.has(t.id)) t.id = randomUUID(); ids.add(t.id); return t; };
  const alAbrir = tareas(b?.al_abrir).map(unico);
  for (const e of etapas) e.tareas = e.tareas.map(unico);
  const tipo = String(b?.tipo || '').trim().slice(0, 60) || null;
  const palabras = (Array.isArray(b?.palabras) ? b.palabras : String(b?.palabras || '').split(','))
    .map((p: any) => String(p || '').trim().toLowerCase().slice(0, 60)).filter(Boolean).slice(0, 20);
  return { nombre, descripcion: String(b?.descripcion || '').trim().slice(0, 600), tipo, palabras, etapas, al_abrir: alAbrir, renombres };
}

// ── Catálogo de serie: se copia a cada despacho la primera vez ──────────────
const sembradas = new Set<string>();
/** Tipo de asunto (o de expediente) que lleva cada ruta de serie desde el principio. */
const ASIGNACION_DE_SERIE: Record<string, string[]> = {
  medidas_apoyo: ['asunto:MEDIDAS DE APOYO A PERSONAS CON DISCAPACIDAD'],
  herencia: ['asunto:HERENCIA'],
  monitorio: ['tipo:monitorio'],
};
const sinEn = (t: TareaCat) => ({ titulo: t.titulo, tipo_tarea: t.tipo_tarea, dias: t.dias, habiles: t.habiles, prioridad: t.prioridad });

export async function asegurarCatalogo(organizacionId: string): Promise<void> {
  if (sembradas.has(organizacionId)) return;
  const filas = CATALOGO_RUTAS.map((r, i) => {
    const n = normalizarRuta({
      nombre: r.nombre, descripcion: r.descripcion, tipo: r.tipo, palabras: r.palabras,
      al_abrir: r.al_abrir.map(sinEn), etapas: r.etapas.map((e) => ({ nombre: e.nombre, tareas: e.tareas.map(sinEn) })),
    });
    return { clave: r.clave, orden: i, ...n };
  });
  // ON CONFLICT: si dos personas abren las rutas a la vez, solo entra una copia.
  await pool.query(
    `INSERT INTO expediente_rutas (organizacion_id, clave, nombre, descripcion, tipo, palabras, etapas, al_abrir, orden)
     SELECT $1, x.clave, x.nombre, x.descripcion, x.tipo, x.palabras, x.etapas, x.al_abrir, x.orden
       FROM jsonb_to_recordset($2::jsonb) AS x(clave text, nombre text, descripcion text, tipo text, palabras jsonb, etapas jsonb, al_abrir jsonb, orden int)
     ON CONFLICT (organizacion_id, clave) WHERE clave IS NOT NULL DO NOTHING`,
    [organizacionId, JSON.stringify(filas)]);
  // Asignación automática de serie (tipo de asunto → ruta), una sola vez por
  // despacho (marca en expediente_rutas_auto_inicio): si la quitan, no vuelve.
  try {
    const { rows: primera } = await pool.query(
      `INSERT INTO expediente_rutas_auto_inicio (organizacion_id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING organizacion_id`, [organizacionId]);
    if (primera.length) {
      const pares = Object.entries(ASIGNACION_DE_SERIE).flatMap(([clave, ks]) => ks.map((k) => [k, clave]));
      await pool.query(
        `INSERT INTO expediente_rutas_auto (organizacion_id, clave, ruta_id)
         SELECT $1, x->>0, r.id FROM jsonb_array_elements($2::jsonb) x
           JOIN expediente_rutas r ON r.organizacion_id = $1 AND r.clave = x->>1 AND r.archivada = false
         ON CONFLICT (organizacion_id, clave) DO NOTHING`, [organizacionId, JSON.stringify(pares)]);
    }
  } catch (e: any) { console.warn('[rutas] asignación de serie:', e?.message); }
  sembradas.add(organizacionId);
}

const COLS = `id, clave, nombre, descripcion, tipo, palabras, etapas, al_abrir, archivada, updated_at`;

export async function listarRutas(organizacionId: string, incluirArchivadas = false, reintento = false): Promise<Ruta[]> {
  await asegurarCatalogo(organizacionId);
  const { rows } = await pool.query(
    `SELECT ${COLS.split(', ').map((c) => 'r.' + c).join(', ')},
            (SELECT COUNT(*)::int FROM expedientes e WHERE e.organizacion_id = r.organizacion_id AND e.ruta_id = r.id) AS expedientes
       FROM expediente_rutas r
      WHERE r.organizacion_id = $1 ${incluirArchivadas ? '' : 'AND r.archivada = false'}
      ORDER BY r.archivada, r.orden, r.nombre`, [organizacionId]);
  // Sin ninguna ruta (ni archivada): el catálogo no llegó a copiarse; se copia otra vez.
  if (!rows.length && !reintento && !incluirArchivadas) {
    const { rows: [x] } = await pool.query(`SELECT EXISTS (SELECT 1 FROM expediente_rutas WHERE organizacion_id = $1) AS hay`, [organizacionId]);
    if (!x?.hay) { sembradas.delete(organizacionId); return listarRutas(organizacionId, false, true); }
  }
  return rows;
}

export async function rutaDe(organizacionId: string, id: string | null | undefined): Promise<Ruta | null> {
  if (!esUuid(id)) return null;
  const { rows } = await pool.query(`SELECT ${COLS} FROM expediente_rutas WHERE id = $1 AND organizacion_id = $2`, [id, organizacionId]);
  return rows[0] || null;
}

export async function crearRuta(organizacionId: string, body: any, userId: string): Promise<Ruta> {
  const n = normalizarRuta(body);
  // Una copia de otra ruta no puede reutilizar sus ids de tarea.
  for (const t of [...n.al_abrir, ...n.etapas.flatMap((e) => e.tareas)]) t.id = randomUUID();
  const { rows } = await pool.query(
    `INSERT INTO expediente_rutas (organizacion_id, nombre, descripcion, tipo, palabras, etapas, al_abrir, orden, created_by)
     VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,
             (SELECT COALESCE(MAX(orden), 0) + 1 FROM expediente_rutas WHERE organizacion_id = $1), $8)
     RETURNING ${COLS}`,
    [organizacionId, n.nombre, n.descripcion, n.tipo, JSON.stringify(n.palabras), JSON.stringify(n.etapas), JSON.stringify(n.al_abrir), userId]);
  return { ...rows[0], expedientes: 0 };
}

/** Guarda cambios solo si nadie la ha tocado desde `version` (si se envía). */
export async function actualizarRuta(organizacionId: string, id: string, body: any): Promise<Ruta> {
  if (!esUuid(id)) throw new ErrorRuta('Ruta no encontrada', 404);
  const n = normalizarRuta(body);
  const version = body?.version ? new Date(body.version) : null;
  if (version && Number.isNaN(version.getTime())) throw new ErrorRuta('Versión no válida');
  const { rows } = await pool.query(
    `UPDATE expediente_rutas SET nombre = $3, descripcion = $4, tipo = $5, palabras = $6::jsonb, etapas = $7::jsonb, al_abrir = $8::jsonb, updated_at = NOW()
      WHERE id = $1 AND organizacion_id = $2 AND archivada = false
        AND ($9::timestamptz IS NULL OR ABS(EXTRACT(EPOCH FROM (updated_at - $9::timestamptz))) < 0.001)
     RETURNING ${COLS}`,
    [id, organizacionId, n.nombre, n.descripcion, n.tipo, JSON.stringify(n.palabras), JSON.stringify(n.etapas), JSON.stringify(n.al_abrir), version ? version.toISOString() : null]);
  if (!rows.length) {
    const actual = await rutaDe(organizacionId, id);
    if (!actual || actual.archivada) throw new ErrorRuta('Ruta no encontrada', 404);
    throw new ErrorRuta('Otra persona ha cambiado esta ruta mientras la editabas.', 409, { conflicto: true });
  }
  // Etapas renombradas: los expedientes que estaban en ella siguen en ella.
  for (const [antes, nuevo] of n.renombres) {
    await pool.query(
      `UPDATE expedientes SET etapa = $4 WHERE organizacion_id = $1 AND ruta_id = $2 AND LOWER(etapa) = LOWER($3)`,
      [organizacionId, id, antes, nuevo]).catch((e) => console.warn('[rutas] renombrar etapa:', e?.message));
  }
  return rows[0];
}

/**
 * Se archiva, no se borra: los expedientes que ya la siguen conservan sus
 * etapas. Simplemente deja de ofrecerse para expedientes nuevos.
 */
export async function archivarRuta(organizacionId: string, id: string): Promise<{ expedientes: number }> {
  if (!esUuid(id)) throw new ErrorRuta('Ruta no encontrada', 404);
  const { rows } = await pool.query(
    `UPDATE expediente_rutas SET archivada = true, updated_at = NOW() WHERE id = $1 AND organizacion_id = $2 AND archivada = false
     RETURNING (SELECT COUNT(*)::int FROM expedientes e WHERE e.organizacion_id = $2 AND e.ruta_id = $1) AS expedientes`, [id, organizacionId]);
  if (!rows.length) throw new ErrorRuta('Ruta no encontrada', 404);
  return rows[0];
}

/** Rutas recomendadas para un expediente: primero las que encajan con lo que dice el procedimiento. */
export function sugerirRutas(rutas: Ruta[], exp: { tipo?: string | null; tipo_proc?: string | null; descripcion?: string | null; tipos_asunto?: string | null }): string[] {
  const texto = `${exp.tipo_proc || ''} ${exp.descripcion || ''} ${exp.tipos_asunto || ''}`.toLowerCase();
  return rutas
    .map((r) => {
      let p = 0;
      for (const w of r.palabras || []) if (w && texto.includes(w)) p += w.includes(' ') ? 3 : 2;
      if (r.tipo && r.tipo === exp.tipo) p += 1;
      return { id: r.id, p };
    })
    .filter((x) => x.p > 0)
    .sort((a, b) => b.p - a.p)
    .slice(0, 4)
    .map((x) => x.id);
}

/** Etapas que ve un expediente: las de su ruta, o las de su tipo si no tiene. */
export async function etapasDeRuta(organizacionId: string, rutaId: string | null | undefined): Promise<{ ruta: Ruta; etapas: string[] } | null> {
  const ruta = await rutaDe(organizacionId, rutaId);
  if (!ruta) return null;
  return { ruta, etapas: (ruta.etapas || []).map((e) => e.nombre) };
}

/** Tareas de la ruta para una etapa (null = «al abrir»). */
export function tareasDeRuta(ruta: Ruta, etapa: string | null): TareaRuta[] {
  if (etapa == null) return ruta.al_abrir || [];
  const e = (ruta.etapas || []).find((x) => x.nombre.toLowerCase() === etapa.toLowerCase());
  return e?.tareas || [];
}
