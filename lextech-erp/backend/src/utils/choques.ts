import { Response } from 'express';
import pool from '../config/database';

// ── Ediciones que se pisaban (17/12/2026) ────────────────────────────────────
// Dos personas abren la misma ficha; la segunda que guarda borraba sin saberlo
// lo que había guardado la primera. La pantalla manda `expectedUpdatedAt` (el
// updated_at que tenía cargado). Si ya no coincide, 409 con la versión actual y
// quién la cambió, para que la pantalla ofrezca recargar o guardar encima.

/** Versión que trae la petición (o null si no la trae: se comporta como antes). */
export function versionEsperada(body: any): string | null {
  const v = body?.expectedUpdatedAt;
  if (!v || isNaN(Date.parse(String(v)))) return null;
  return new Date(String(v)).toISOString();
}

/** ¿Ha cambiado desde que se cargó? (milisegundos: el navegador no ve microsegundos) */
export function haCambiado(esperada: string | null, actual: any): boolean {
  if (!esperada || !actual) return false;
  return Math.abs(new Date(esperada).getTime() - new Date(actual).getTime()) >= 1;
}

/** Condición SQL para el UPDATE: solo guarda si sigue siendo la versión esperada. */
export function condicionVersion(param: number): string {
  return `($${param}::timestamptz IS NULL OR ABS(EXTRACT(EPOCH FROM (updated_at - $${param}::timestamptz))) < 0.001)`;
}

export async function responderChoque(res: Response, opts: { tipo: string; id: string; actual: any; mensaje: string }) {
  const q = await pool.query(
    `SELECT user_name FROM activity_log WHERE entity_id = $1 AND entity_type = $2 ORDER BY created_at DESC LIMIT 1`,
    [String(opts.id), opts.tipo],
  ).catch(() => ({ rows: [] as any[] }));
  return res.status(409).json({
    success: false,
    conflict: true,
    error: opts.mensaje,
    current: opts.actual,
    quien: q.rows[0]?.user_name || null,
    cuando: opts.actual?.updated_at || null,
  });
}
