// ── Ruta automática por tipo de asunto (17/12/2026) ─────────────────────────
// Cada despacho asigna una ruta de tramitación a cada tipo de asunto
// (Medidas de apoyo, Herencia, Familia…) y, como reserva, a cada tipo de
// expediente (Monitorio, Laboral…). Al crear un expediente o cambiarle el
// tipo, se le pone sola; los que ya existen se pasan de golpe con
// aplicarATodos. Claves en expediente_rutas_auto: «asunto:<NORMALIZADO>» o
// «tipo:<tipo>».
import pool from '../config/database';
import { TIPOS_DE_SERIE, leerConfigTipos } from './tiposExpediente';
import { asignarRuta } from './expedienteFlujo';
import { asegurarCatalogo, esUuid, rutaDe } from './rutasExpediente';

/** Los tipos de asunto que ofrece el formulario del expediente. */
export const ASUNTOS_CONOCIDOS = [
  'CIVIL', 'PENAL', 'SOCIAL', 'CONTENCIOSO - ADMINISTRATIVO', 'EXTRAJUDICIAL', 'DERECHO BANCARIO', 'FAMILIA',
  'VÍA ADMINISTRATIVA', 'HERENCIA', 'MENORES', 'VIOLENCIA DE GÉNERO', 'CONCURSAL', 'MERCANTIL',
  'MEDIDAS DE APOYO A PERSONAS CON DISCAPACIDAD', 'USURA Y TRANSPARENCIA - MICROCREDITOS',
  'FECHA_FIN_PLAZO_CONTESTAR_DEMANDA', 'CONTESTACIÓN A LA DEMANDA', 'PLAZO_APELACION', 'DEMANDA ODH', 'DEMANDA UT',
];
export const TIPOS_EXPEDIENTE = TIPOS_DE_SERIE.map((x) => x.clave);

/** «Vía administrativa», «VIA ADMINISTRATIVA » → «VIA ADMINISTRATIVA». */
export const normalizarAsunto = (s: any) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
const claveAsunto = (s: any) => (normalizarAsunto(s) ? `asunto:${normalizarAsunto(s)}` : '');
const claveTipo = (s: any) => (s ? `tipo:${String(s).trim()}` : '');

async function mapa(organizacionId: string): Promise<Map<string, string>> {
  const { rows } = await pool.query(
    `SELECT a.clave, a.ruta_id FROM expediente_rutas_auto a JOIN expediente_rutas r ON r.id = a.ruta_id AND r.archivada = false
      WHERE a.organizacion_id = $1`, [organizacionId]);
  return new Map(rows.map((r: any) => [r.clave, r.ruta_id]));
}
const elegir = (m: Map<string, string>, exp: { tipos_asunto?: any; tipo?: any }) =>
  m.get(claveAsunto(exp.tipos_asunto)) || m.get(claveTipo(exp.tipo)) || null;

/** Ruta que le toca a un expediente por su tipo de asunto (o de expediente). */
export async function rutaAutomatica(organizacionId: string, exp: { tipos_asunto?: any; tipo?: any }): Promise<string | null> {
  await asegurarCatalogo(organizacionId);
  return elegir(await mapa(organizacionId), exp);
}

/**
 * Tras editar el tipo de asunto/expediente. Cambia la ruta solo si el
 * expediente no tenía ruta o tenía justo la que correspondía a su tipo
 * anterior (es decir, puesta sola): una ruta elegida a mano no se toca.
 */
export async function alCambiarAsunto(organizacionId: string, antes: any, ahora: any, userId: string) {
  if (['cerrado', 'archivado'].includes(ahora.estado)) return null;
  const m = await mapa(organizacionId);
  const nueva = elegir(m, ahora);
  const vieja = elegir(m, antes);
  const actual = ahora.ruta_id || null;
  if (!nueva || nueva === actual) return null;
  if (actual && actual !== vieja) return null;
  // Expediente recién creado (menos de un día): también sus tareas «al abrir».
  const reciente = ahora.created_at && Date.now() - new Date(ahora.created_at).getTime() < 86400e3;
  return asignarRuta(organizacionId, ahora.id, nueva, userId, { tareasIniciales: Boolean(reciente) });
}

/** Para la pantalla de configuración: cada tipo con su ruta y cuántos expedientes abiertos la tomarían. */
export async function verAsignacion(organizacionId: string) {
  await asegurarCatalogo(organizacionId);
  const [{ rows: auto }, { rows: cuenta }] = await Promise.all([
    pool.query(`SELECT clave, ruta_id FROM expediente_rutas_auto WHERE organizacion_id = $1`, [organizacionId]),
    pool.query(
      `SELECT tipos_asunto, tipo, COUNT(*)::int AS total, COUNT(*) FILTER (WHERE ruta_id IS NULL)::int AS sin_ruta
         FROM expedientes WHERE organizacion_id = $1 AND COALESCE(estado, 'abierto') NOT IN ('cerrado', 'archivado')
        GROUP BY tipos_asunto, tipo`, [organizacionId]),
  ]);
  const rutaDeClave = new Map(auto.map((r: any) => [r.clave, r.ruta_id]));
  const asuntos = new Map<string, { clave: string; nombre: string; ruta_id: string | null; expedientes: number; sin_ruta: number }>();
  for (const a of ASUNTOS_CONOCIDOS) asuntos.set(claveAsunto(a), { clave: claveAsunto(a), nombre: a, ruta_id: null, expedientes: 0, sin_ruta: 0 });
  // De serie (menos los ocultos que no tengan expedientes) + los propios del despacho.
  const config = await leerConfigTipos(organizacionId);
  const tipos = new Map([...TIPOS_EXPEDIENTE, ...config.propios.map((p) => p.clave)].map((t) => [claveTipo(t), { clave: claveTipo(t), nombre: t, ruta_id: null as string | null, expedientes: 0, sin_ruta: 0 }]));
  for (const c of cuenta) {
    const k = claveAsunto(c.tipos_asunto);
    if (k) {
      if (!asuntos.has(k)) asuntos.set(k, { clave: k, nombre: String(c.tipos_asunto).trim(), ruta_id: null, expedientes: 0, sin_ruta: 0 });
      const x = asuntos.get(k)!; x.expedientes += c.total; x.sin_ruta += c.sin_ruta;
    }
    const kt = claveTipo(c.tipo || 'judicial');
    const y = tipos.get(kt);
    if (y) { y.expedientes += c.total; if (!k) y.sin_ruta += c.sin_ruta; }
  }
  for (const x of [...asuntos.values(), ...tipos.values()]) x.ruta_id = rutaDeClave.get(x.clave) || null;
  return { asuntos: [...asuntos.values()], tipos: [...tipos.values()] };
}

/** Guarda solo las claves que llegan (ruta_id null = quitar). */
export async function guardarAsignacion(organizacionId: string, items: any[]) {
  const lista = (Array.isArray(items) ? items : []).slice(0, 200)
    .map((x) => ({ clave: String(x?.clave || '').slice(0, 200), ruta_id: x?.ruta_id ? String(x.ruta_id) : null }))
    .filter((x) => /^(asunto|tipo):./.test(x.clave));
  for (const x of lista) {
    if (x.ruta_id && (!esUuid(x.ruta_id) || !(await rutaDe(organizacionId, x.ruta_id)))) {
      throw Object.assign(new Error('Una de las rutas elegidas ya no existe. Recarga y vuelve a intentarlo.'), { status: 409 });
    }
  }
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    for (const x of lista) {
      if (x.ruta_id) {
        await db.query(
          `INSERT INTO expediente_rutas_auto (organizacion_id, clave, ruta_id) VALUES ($1,$2,$3)
           ON CONFLICT (organizacion_id, clave) DO UPDATE SET ruta_id = EXCLUDED.ruta_id, updated_at = NOW()`, [organizacionId, x.clave, x.ruta_id]);
      } else {
        await db.query(`DELETE FROM expediente_rutas_auto WHERE organizacion_id = $1 AND clave = $2`, [organizacionId, x.clave]);
      }
    }
    await db.query('COMMIT');
  } catch (e) { await db.query('ROLLBACK').catch(() => {}); throw e; } finally { db.release(); }
  return verAsignacion(organizacionId);
}

/**
 * Pone su ruta a los expedientes abiertos que no tienen ninguna. No los mueve
 * de etapa ni crea tareas: son expedientes ya en marcha. Si su etapa no está
 * en la ruta, la ficha lo indica y se elige con un clic.
 * Un despacho no puede lanzarlo dos veces a la vez (bloqueo en la base de datos).
 */
export async function aplicarATodos(organizacionId: string, userId: string) {
  const db = await pool.connect();
  const llave = `rutas-auto:${organizacionId}`;
  try {
    const { rows: [l] } = await db.query(`SELECT pg_try_advisory_lock(hashtext($1)) AS ok`, [llave]);
    if (!l?.ok) throw Object.assign(new Error('Ya se están asignando las rutas en este despacho. Espera unos segundos.'), { status: 409 });
    try {
      const m = await mapa(organizacionId);
      const { rows } = await db.query(
        `SELECT id, tipo, tipos_asunto, etapa FROM expedientes
          WHERE organizacion_id = $1 AND ruta_id IS NULL AND COALESCE(estado, 'abierto') NOT IN ('cerrado', 'archivado')`, [organizacionId]);
      let hechos = 0;
      for (const e of rows) {
        const rutaId = elegir(m, e);
        if (!rutaId) continue;
        // Si alguien le puso ruta mientras tanto, se respeta.
        const { rows: [aun] } = await pool.query(`SELECT ruta_id FROM expedientes WHERE id = $1`, [e.id]);
        if (aun?.ruta_id) continue;
        const r = await asignarRuta(organizacionId, e.id, rutaId, userId, { mantenerEtapa: true }).catch(() => null);
        if (r) hechos++;
      }
      return { hechos };
    } finally {
      await db.query(`SELECT pg_advisory_unlock(hashtext($1))`, [llave]).catch(() => {});
    }
  } finally { db.release(); }
}
