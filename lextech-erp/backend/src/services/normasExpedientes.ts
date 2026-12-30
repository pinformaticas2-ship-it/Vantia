// ── Normas del despacho para expedientes (30/12/2026) ────────────────────────
// Algunas normas internas de los despachos se pueden vigilar solas:
//
//  · «Un expediente abierto siempre ha de tener una actuación pendiente»:
//    si un expediente abierto se queda sin ninguna tarea pendiente ni cita
//    futura, se crea «Revisar el expediente».
//  · «Informar al cliente cada 3 meses» y «Escrito de impulso procesal (o
//    revisión) cada 3 meses como máximo»: cada 90 días se crean las dos tareas.
//  · «Si el cliente rellena su ficha en minúsculas, el nombre en mayúsculas»:
//    al crear un cliente desde el alta con enlace (clientInviteController).
//
// Cada despacho elige cuáles quiere en Configuración (organizaciones.
// normas_expedientes); por defecto, ninguna. Las tareas van al abogado
// responsable del expediente y se reconocen por created_by = 'Normas del despacho'.
//
// Varias instancias del servidor a la vez: la pasada se hace por turnos
// (utils/turnos) y cada tarea se apunta antes en expediente_normas_marcas con
// clave única, así que aunque dos pasadas coincidan no se crea nada dos veces.
import pool from '../config/database';
import { tomarTurno, soltarTurno } from '../utils/turnos';
import { heartbeatStart, heartbeatEnd } from '../utils/heartbeat';
import { madridYmd } from './vistasAutomation';

export interface NormasConfig {
  /** nº3: siempre una actuación pendiente. */
  siempre_pendiente: boolean;
  /** nº4 y nº5: informar al cliente e impulso/revisión cada 3 meses. */
  revision_trimestral: boolean;
  /** nº13: nombre en mayúsculas en el alta con enlace. */
  nombres_mayusculas: boolean;
}

export const NORMAS_POR_DEFECTO: NormasConfig = { siempre_pendiente: false, revision_trimestral: false, nombres_mayusculas: false };
export const CREADO_POR = 'Normas del despacho';
const DIAS_TRIMESTRE = 90;

export function leerNormas(raw: any): NormasConfig {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    siempre_pendiente: r.siempre_pendiente === true,
    revision_trimestral: r.revision_trimestral === true,
    nombres_mayusculas: r.nombres_mayusculas === true,
  };
}

export async function normasDe(organizacionId: string): Promise<NormasConfig> {
  const { rows } = await pool.query(`SELECT normas_expedientes FROM organizaciones WHERE id = $1`, [organizacionId]);
  return leerNormas(rows[0]?.normas_expedientes);
}

export async function guardarNormas(organizacionId: string, body: any): Promise<NormasConfig> {
  const n = leerNormas(body);
  await pool.query(`UPDATE organizaciones SET normas_expedientes = $2::jsonb WHERE id = $1`, [organizacionId, JSON.stringify(n)]);
  return n;
}

/** Nombre en mayúsculas, respetando tildes y la ñ. */
export function enMayusculas(s: string | null | undefined): string | null {
  if (s == null) return null;
  return String(s).toLocaleUpperCase('es-ES');
}

function sumarDias(ymd: string, d: number): string {
  const [y, m, dd] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, dd + d)).toISOString().slice(0, 10);
}

/** Reparto estable entre 0 y n-1 a partir del id: la primera vez que se activa
 *  la norma trimestral, las tareas no caen todas el mismo día. */
function reparto(id: string, n: number): number {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % n;
}

// Expediente «abierto»: todo lo que no esté cerrado ni archivado.
const ABIERTO = `COALESCE(e.estado, 'abierto') NOT IN ('cerrado', 'archivado', 'baja')`;

// ¿Tiene algo pendiente? Una tarea sin completar o una cita de la agenda por venir.
const TIENE_PENDIENTE = `(
  EXISTS (SELECT 1 FROM client_tasks t WHERE t.expediente_id = e.id AND t.organizacion_id = e.organizacion_id
            AND t.estado <> 'completada' AND COALESCE(t.tipo, '') <> 'actuacion')
  OR EXISTS (SELECT 1 FROM agenda_events a WHERE a.expediente_id = e.id AND a.organizacion_id = e.organizacion_id
            AND a.start_at > NOW() AND COALESCE(a.status, '') NOT IN ('cancelado', 'cancelada', 'completado', 'completada'))
)`;

interface TareaNueva { titulo: string; descripcion: string; dias: number; prioridad: 'alta' | 'media' | 'baja'; tipo: string }

/** Crea las tareas de una norma para un expediente, solo si la marca
 *  (expediente, regla, periodo) es nueva. Todo en una transacción. */
async function crearConMarca(org: string, exp: any, regla: string, periodo: string, tareas: TareaNueva[], hoy: string): Promise<number> {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const { rowCount } = await db.query(
      `INSERT INTO expediente_normas_marcas (expediente_id, regla, periodo, organizacion_id) VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING`, [exp.id, regla, periodo, org]);
    if (!rowCount) { await db.query('ROLLBACK'); return 0; }
    for (const t of tareas) {
      await db.query(
        `INSERT INTO client_tasks (client_id, client_name, titulo, descripcion, plazo, estado, prioridad, tipo, expediente_id, expediente, created_by, user_id, organizacion_id)
         VALUES ($1, $2, $3, $4, $5, 'pendiente', $6, $7, $8, $9, $10, $11, $12)`,
        [exp.cliente_id || null, exp.cliente_nombre || null, t.titulo, t.descripcion, sumarDias(hoy, t.dias), t.prioridad, t.tipo,
          exp.id, exp.ref || null, CREADO_POR, exp.abogado_user_id || null, org]);
    }
    await db.query('COMMIT');
    return tareas.length;
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    db.release();
  }
}

const SEL_EXP = `SELECT e.id, e.cliente_id, e.cliente_nombre, e.abogado_user_id, e.anio || '/' || e.num_exp AS ref
  FROM expedientes e`;

/** Lo que haría ahora mismo una pasada en este despacho, sin crear nada
 *  (para enseñarlo en Configuración antes de activar). */
export async function vistaPrevia(org: string, n: NormasConfig): Promise<{ abiertos: number; sin_pendiente: number; trimestral: number }> {
  const { rows: [r] } = await pool.query(
    `SELECT COUNT(*)::int AS abiertos,
            COUNT(*) FILTER (WHERE NOT ${TIENE_PENDIENTE})::int AS sin_pendiente,
            COUNT(*) FILTER (WHERE NOT EXISTS (
              SELECT 1 FROM expediente_normas_marcas m WHERE m.expediente_id = e.id AND m.regla = 'trimestral'
                AND m.created_at > NOW() - INTERVAL '${DIAS_TRIMESTRE} days'))::int AS trimestral
       FROM expedientes e WHERE e.organizacion_id = $1 AND ${ABIERTO}`, [org]);
  return {
    abiertos: r.abiertos,
    sin_pendiente: n.siempre_pendiente ? r.sin_pendiente : 0,
    trimestral: n.revision_trimestral ? r.trimestral : 0,
  };
}

/** Una pasada por un despacho. Devuelve cuántas tareas ha creado. */
export async function aplicarNormas(org: string, n: NormasConfig, ahora = new Date()): Promise<number> {
  const hoy = madridYmd(ahora);
  let creadas = 0;

  // nº4 y nº5: cada 90 días desde la última vez (la primera, repartidas en los
  // próximos 60 días para no llenar la agenda de golpe).
  if (n.revision_trimestral) {
    const { rows } = await pool.query(
      `${SEL_EXP}
        LEFT JOIN LATERAL (SELECT MAX(m.created_at) AS ultima FROM expediente_normas_marcas m
                            WHERE m.expediente_id = e.id AND m.regla = 'trimestral') u ON true
        WHERE e.organizacion_id = $1 AND ${ABIERTO}
          AND (u.ultima IS NULL OR u.ultima <= NOW() - INTERVAL '${DIAS_TRIMESTRE} days')`, [org]);
    for (const exp of rows) {
      const primera = !(await pool.query(`SELECT 1 FROM expediente_normas_marcas WHERE expediente_id = $1 AND regla = 'trimestral' LIMIT 1`, [exp.id])).rowCount;
      const margen = primera ? 7 + reparto(exp.id, 60) : 7;
      creadas += await crearConMarca(org, exp, 'trimestral', hoy, [
        {
          titulo: 'Informar al cliente del estado del expediente',
          descripcion: 'Norma del despacho: cada 3 meses, por correo o por WhatsApp. Si no hay novedades, decirle que no las hay pero que seguimos atentos.',
          dias: margen, prioridad: 'media', tipo: 'llamada',
        },
        {
          titulo: 'Impulso procesal o revisión del expediente',
          descripcion: 'Norma del despacho: cada 3 meses como máximo. Si nos interesa, presentar escrito de impulso procesal; si no, revisar el expediente.',
          dias: margen, prioridad: 'media', tipo: 'escrito',
        },
      ], hoy);
    }
  }

  // nº3: siempre una actuación pendiente. Va después de la trimestral, que
  // muchas veces ya deja algo pendiente.
  if (n.siempre_pendiente) {
    const { rows } = await pool.query(
      `${SEL_EXP} WHERE e.organizacion_id = $1 AND ${ABIERTO} AND NOT ${TIENE_PENDIENTE}`, [org]);
    for (const exp of rows) {
      creadas += await crearConMarca(org, exp, 'pendiente', hoy, [{
        titulo: 'Revisar el expediente',
        descripcion: 'Norma del despacho: un expediente abierto siempre ha de tener una actuación pendiente (revisión, recordatorio al cliente, impulso procesal…). Este no tenía ninguna.',
        dias: 7, prioridad: 'media', tipo: 'otro',
      }], hoy);
    }
  }
  return creadas;
}

let enCurso = false;
export async function pasadaNormas(): Promise<void> {
  if (enCurso) return;
  enCurso = true;
  const TURNO = 'normas_expedientes';
  try {
    if (!(await tomarTurno(TURNO, 15 * 60_000))) return;
    await heartbeatStart(TURNO);
    let creadas = 0; let error: string | null = null;
    try {
      const { rows } = await pool.query(
        `SELECT id, normas_expedientes FROM organizaciones
          WHERE (normas_expedientes->>'siempre_pendiente')::boolean IS TRUE
             OR (normas_expedientes->>'revision_trimestral')::boolean IS TRUE`);
      for (const o of rows) {
        try { creadas += await aplicarNormas(o.id, leerNormas(o.normas_expedientes)); }
        catch (e: any) { error = e?.message || String(e); console.warn('[normas] despacho', o.id, error); }
      }
    } finally {
      await heartbeatEnd(TURNO, { creadas }, error);
      await soltarTurno(TURNO);
    }
  } catch (e: any) {
    console.warn('[normas] pasada:', e?.message || e);
  } finally {
    enCurso = false;
  }
}

export function startNormasExpedientes(): void {
  // Una vez por hora basta: lo que crea son tareas con días de margen.
  setTimeout(() => {
    void pasadaNormas();
    setInterval(() => void pasadaNormas(), 60 * 60_000);
  }, 3 * 60_000);
}
