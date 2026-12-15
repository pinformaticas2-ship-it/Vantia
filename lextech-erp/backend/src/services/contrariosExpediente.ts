import { PoolClient } from 'pg';
import pool from '../config/database';

// Partes contrarias de un expediente (15/12/2026). Antes había un solo campo de
// texto (expedientes.contrario) y una sola persona. Ahora es una lista, pero los
// campos de siempre se mantienen al día desde aquí porque los leen plantillas,
// Vistas, la IA, la búsqueda de la lista y la migración:
//   contrario            → todos los nombres separados por « | » (como ya hacía
//                          la importación de documentos con varios demandados)
//   contrario_nif, abogado_contrario, procurador_contrario → los de la primera.
// Y al revés: si algo escribe esos campos directamente (formulario «Editar»,
// importación, Vistas…), la lista se rehace a partir de ellos.

export const ROLES_CONTRARIO = ['demandado', 'codemandado', 'demandante', 'interesado', 'tercero', 'otro'] as const;

export interface Contrario {
  id?: string;
  nombre: string;
  nif?: string | null;
  rol?: string | null;
  abogado?: string | null;
  procurador?: string | null;
  notas?: string | null;
}

const SEP = ' | ';
const txt = (v: any, max: number) => {
  const s = String(v ?? '').trim();
  return s ? s.slice(0, max) : null;
};
const nifLimpio = (v: any) => {
  const s = String(v ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  return s ? s.slice(0, 30) : null;
};
const norm = (s: any) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
/** Separa el texto antiguo en nombres: « | », «;» o saltos de línea. */
export const nombresDeTexto = (s: any) =>
  String(s ?? '').split(/\s*\|\s*|\s*;\s*|\n+/).map((x) => x.trim()).filter(Boolean).slice(0, 50);

function limpiar(c: any): Contrario | null {
  const nombre = txt(c?.nombre, 300);
  if (!nombre) return null;
  const rol = txt(c?.rol, 40);
  return {
    nombre,
    nif: nifLimpio(c?.nif),
    rol: rol && (ROLES_CONTRARIO as readonly string[]).includes(rol) ? rol : rol ? 'otro' : null,
    abogado: txt(c?.abogado, 200),
    procurador: txt(c?.procurador, 200),
    notas: txt(c?.notas, 2000),
  };
}

async function bloquear(db: PoolClient, expedienteId: string) {
  await db.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`exp-contrarios:${expedienteId}`]);
}

async function filas(db: PoolClient | typeof pool, organizacionId: string, expedienteId: string) {
  const { rows } = await db.query(
    `SELECT id, nombre, nif, rol, abogado, procurador, notas FROM expediente_contrarios
      WHERE expediente_id = $1 AND organizacion_id = $2 ORDER BY orden, created_at`,
    [expedienteId, organizacionId],
  );
  return rows as Contrario[];
}

/** Escribe los campos de siempre a partir de la lista. */
async function volcarACampos(db: PoolClient, organizacionId: string, expedienteId: string, lista: Contrario[]) {
  const p = lista[0];
  await db.query(
    `UPDATE expedientes SET contrario = $3, contrario_nif = $4, abogado_contrario = $5, procurador_contrario = $6, updated_at = NOW()
      WHERE id = $1 AND organizacion_id = $2
        AND (contrario, contrario_nif, abogado_contrario, procurador_contrario) IS DISTINCT FROM ($3, $4, $5, $6)`,
    [expedienteId, organizacionId,
      lista.filter((c) => c.nombre !== '—').length ? lista.filter((c) => c.nombre !== '—').map((c) => c.nombre).join(SEP).slice(0, 1000) : null,
      p?.nif || null, p?.abogado || null, p?.procurador || null],
  );
}

async function reemplazar(db: PoolClient, organizacionId: string, expedienteId: string, lista: Contrario[]) {
  await db.query(`DELETE FROM expediente_contrarios WHERE expediente_id = $1 AND organizacion_id = $2`, [expedienteId, organizacionId]);
  let orden = 0;
  for (const c of lista) {
    await db.query(
      `INSERT INTO expediente_contrarios (organizacion_id, expediente_id, orden, nombre, nif, rol, abogado, procurador, notas)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [organizacionId, expedienteId, orden++, c.nombre, c.nif || null, c.rol || null, c.abogado || null, c.procurador || null, c.notas || null],
    );
  }
}

/** La lista a partir de los campos de siempre, conservando lo que ya se sabía de cada nombre. */
function listaDesdeCampos(exp: any, actuales: Contrario[]): Contrario[] {
  const porNombre = new Map(actuales.map((c) => [norm(c.nombre), c]));
  const nombres = nombresDeTexto(exp.contrario);
  // Hay datos de la contraria pero sin nombre (solo NIF, abogado o procurador).
  if (!nombres.length && (exp.contrario_nif || exp.abogado_contrario || exp.procurador_contrario)) nombres.push('—');
  return nombres.map((nombre, i) => {
    const prev = porNombre.get(norm(nombre));
    const base: Contrario = { nombre, nif: prev?.nif || null, rol: prev?.rol || null, abogado: prev?.abogado || null, procurador: prev?.procurador || null, notas: prev?.notas || null };
    if (i === 0) {
      base.nif = nifLimpio(exp.contrario_nif) || null;
      base.abogado = txt(exp.abogado_contrario, 200);
      base.procurador = txt(exp.procurador_contrario, 200);
    }
    return base;
  });
}

/** Lista de partes contrarias. Si todavía no hay (expedientes anteriores), se crea desde los campos de siempre. */
export async function listarContrarios(organizacionId: string, expedienteId: string): Promise<Contrario[]> {
  const ya = await filas(pool, organizacionId, expedienteId);
  if (ya.length) return ya;
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await bloquear(db, expedienteId);
    const otra = await filas(db, organizacionId, expedienteId); // otra petición pudo crearla mientras esperábamos
    if (otra.length) { await db.query('COMMIT'); return otra; }
    const { rows: [exp] } = await db.query(
      `SELECT contrario, contrario_nif, abogado_contrario, procurador_contrario FROM expedientes WHERE id = $1 AND organizacion_id = $2`,
      [expedienteId, organizacionId],
    );
    const lista = exp ? listaDesdeCampos(exp, []) : [];
    if (lista.length) await reemplazar(db, organizacionId, expedienteId, lista);
    await db.query('COMMIT');
    return lista.length ? await filas(pool, organizacionId, expedienteId) : [];
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { db.release(); }
}

/** Guarda la lista entera (lo que se ve en la ficha) y pone al día los campos de siempre. */
export async function guardarContrarios(organizacionId: string, expedienteId: string, entrada: any[]): Promise<Contrario[]> {
  const lista = (Array.isArray(entrada) ? entrada : []).map(limpiar).filter(Boolean).slice(0, 50) as Contrario[];
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await bloquear(db, expedienteId);
    await reemplazar(db, organizacionId, expedienteId, lista);
    await volcarACampos(db, organizacionId, expedienteId, lista);
    await db.query('COMMIT');
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { db.release(); }
  return filas(pool, organizacionId, expedienteId);
}

/**
 * Después de que algo haya escrito los campos de siempre directamente (el
 * formulario «Editar» del expediente, por ejemplo): se rehace la lista para que
 * coincida, conservando NIF, papel y notas de los nombres que siguen.
 */
export async function rehacerDesdeCampos(organizacionId: string, expedienteId: string): Promise<void> {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await bloquear(db, expedienteId);
    const { rows: [exp] } = await db.query(
      `SELECT contrario, contrario_nif, abogado_contrario, procurador_contrario FROM expedientes WHERE id = $1 AND organizacion_id = $2`,
      [expedienteId, organizacionId],
    );
    if (exp) {
      const actuales = await filas(db, organizacionId, expedienteId);
      await reemplazar(db, organizacionId, expedienteId, listaDesdeCampos(exp, actuales));
    }
    await db.query('COMMIT');
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    console.warn('[contrarios] rehacer', expedienteId, (e as any)?.message || e);
  } finally { db.release(); }
}
