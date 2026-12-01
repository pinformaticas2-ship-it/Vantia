import pool from '../config/database';

// 01/12/2026: las rutas con :id de notificaciones, apuntes, notas, etc. no
// comprobaban que el expediente fuera del despacho activo (bastaba con
// conocer su UUID). Ahora todas pasan por aquí.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function expedienteDelDespacho(req: any, res: any, next: any) {
  const { id } = req.params;
  if (!UUID_RE.test(String(id || ''))) return res.status(400).json({ success: false, error: 'ID inválido.' });
  try {
    const r = await pool.query('SELECT 1 FROM expedientes WHERE id = $1 AND organizacion_id = $2', [id, req.organizacionId]);
    if (!r.rows.length) return res.status(404).json({ success: false, error: 'Expediente no encontrado' });
    next();
  } catch (e: any) { res.status(500).json({ success: false, error: e.message }); }
}
