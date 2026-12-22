import fs from 'fs';
import path from 'path';
import pool from '../config/database';
import { UPLOADS_CLIENTS_ROOT } from '../config/paths';
import { getExpedienteDriveContext, resolveUploadProvider } from '../controllers/filesController';
import {
  ensureExpedienteFolder as carpetaDrive, uploadFileToDrive, downloadDriveFile, updateDriveFileContent, deleteDriveFile,
} from '../utils/googleDrive';
import {
  ensureExpedienteFolder as carpetaDropbox, uploadFileToDropbox, downloadDropboxFile, updateDropboxFileContent, deleteDropboxFile,
} from '../utils/dropboxStorage';

// ── Archivos de las tareas también en la nube del despacho (16/12/2026) ─────
// Los adjuntos de las tareas y actuaciones solo vivían en el disco del
// servidor, que en Railway se borra en cada despliegue. Ahora, igual que los
// documentos del expediente: si la tarea es de un expediente y el despacho tiene
// Drive o Dropbox, se sube a la carpeta de ese expediente; cada versión nueva
// (Office, editor de PDF) actualiza el mismo archivo; y si en el disco ya no
// está, se vuelve a bajar antes de servirlo. Sin expediente o sin nube conectada,
// todo sigue como antes (solo disco).

// Mismo sitio que TASK_FILES_ROOT de tasksController (no se importa de allí
// para no crear una dependencia circular).
const RAIZ = path.join(UPLOADS_CLIENTS_ROOT, '..', 'task-files');

async function filaConContexto(taskId: string, storedName: string) {
  const { rows } = await pool.query(
    `SELECT tf.id, tf.original_name, tf.mimetype, tf.storage_provider, tf.drive_file_id, tf.dropbox_file_id, t.expediente_id
       FROM task_files tf JOIN client_tasks t ON t.id = tf.task_id
      WHERE tf.task_id = $1 AND tf.stored_name = $2 LIMIT 1`,
    [taskId, storedName],
  ).catch(() => ({ rows: [] as any[] }));
  return rows[0] || null;
}

/** Ruta del archivo en disco; si no está pero vive en la nube, se baja primero. */
export async function asegurarArchivoTareaEnDisco(taskId: string, storedName: string): Promise<string> {
  const ruta = path.join(RAIZ, taskId, storedName);
  if (fs.existsSync(ruta)) return ruta;
  const f = await filaConContexto(taskId, storedName);
  if (!f || !f.expediente_id || (f.storage_provider !== 'drive' && f.storage_provider !== 'dropbox')) return ruta;
  const ctx = await getExpedienteDriveContext(f.expediente_id);
  if (!ctx) return ruta;
  try {
    const { buffer } = f.storage_provider === 'drive' && f.drive_file_id
      ? await downloadDriveFile(ctx.organizacionId, f.drive_file_id)
      : f.storage_provider === 'dropbox' && f.dropbox_file_id
        ? await downloadDropboxFile(ctx.organizacionId, f.dropbox_file_id)
        : { buffer: null as any };
    if (buffer) {
      fs.mkdirSync(path.dirname(ruta), { recursive: true });
      fs.writeFileSync(ruta, buffer);
    }
  } catch (e: any) {
    console.warn('[tareas-nube] no se pudo recuperar', storedName, e?.message || e);
  }
  return ruta;
}

// Una subida a la vez por archivo: dos guardados seguidos desde Office no deben
// crear dos copias en la nube.
const enCurso = new Map<string, Promise<void>>();

/** Sube (o actualiza) en la nube del despacho la versión que hay en disco. No lanza. */
export function subirArchivoTareaANube(taskId: string, storedName: string): Promise<void> {
  const clave = `${taskId}/${storedName}`;
  const anterior = enCurso.get(clave) || Promise.resolve();
  const p = anterior.then(() => subir(taskId, storedName)).catch((e) => console.warn('[tareas-nube] subir', storedName, e?.message || e))
    .finally(() => { if (enCurso.get(clave) === p) enCurso.delete(clave); });
  enCurso.set(clave, p);
  return p;
}

async function subir(taskId: string, storedName: string): Promise<void> {
  const ruta = path.join(RAIZ, taskId, storedName);
  if (!fs.existsSync(ruta)) return;
  const f = await filaConContexto(taskId, storedName);
  if (!f || !f.expediente_id) return; // tareas sin expediente: sin carpeta en la nube
  const ctx = await getExpedienteDriveContext(f.expediente_id);
  if (!ctx) return;
  const buffer = fs.readFileSync(ruta);
  const mime = f.mimetype || 'application/octet-stream';
  if (f.storage_provider === 'drive' && f.drive_file_id) { await updateDriveFileContent(ctx.organizacionId, f.drive_file_id, buffer, mime); return; }
  if (f.storage_provider === 'dropbox' && f.dropbox_file_id) { await updateDropboxFileContent(ctx.organizacionId, f.dropbox_file_id, buffer); return; }
  const proveedor = await resolveUploadProvider(ctx.organizacionId, null);
  if (proveedor === 'drive') {
    const carpeta = await carpetaDrive(ctx.organizacionId, f.expediente_id, ctx.expedienteName);
    const up = await uploadFileToDrive(ctx.organizacionId, carpeta, f.original_name, buffer, mime);
    await pool.query(`UPDATE task_files SET storage_provider = 'drive', drive_file_id = $1 WHERE id = $2`, [up.id, f.id]);
  } else if (proveedor === 'dropbox') {
    const carpeta = await carpetaDropbox(ctx.organizacionId, f.expediente_id, ctx.expedienteName);
    const up = await uploadFileToDropbox(ctx.organizacionId, carpeta, f.original_name, buffer, mime);
    await pool.query(`UPDATE task_files SET storage_provider = 'dropbox', dropbox_file_id = $1 WHERE id = $2`, [up.id, f.id]);
  }
}

/** Al borrar el adjunto en Dominica, también su copia de la nube (sin esperar). */
export function borrarArchivoTareaDeNube(fila: { storage_provider?: string | null; drive_file_id?: string | null; dropbox_file_id?: string | null }, expedienteId: string | null) {
  if (!expedienteId || !((fila.storage_provider === 'drive' && fila.drive_file_id) || (fila.storage_provider === 'dropbox' && fila.dropbox_file_id))) return;
  void (async () => {
    const ctx = await getExpedienteDriveContext(expedienteId);
    if (!ctx) return;
    if (fila.storage_provider === 'drive') await deleteDriveFile(ctx.organizacionId, fila.drive_file_id!).catch(() => {});
    else await deleteDropboxFile(ctx.organizacionId, fila.dropbox_file_id!).catch(() => {});
  })().catch(() => {});
}

// ── Los que ya estaban solo en disco ────────────────────────────────────────
// Al arrancar, los adjuntos de tareas con expediente que aún no están en la nube
// y siguen en el disco se suben poco a poco (con turno: una sola instancia).
export async function subirPendientesTareas(): Promise<void> {
  const { tomarTurno } = await import('../utils/turnos');
  if (!(await tomarTurno('tareas-nube-pendientes', 30 * 60_000).catch(() => false))) return;
  const { rows } = await pool.query(
    `SELECT tf.task_id, tf.stored_name FROM task_files tf JOIN client_tasks t ON t.id = tf.task_id
      WHERE tf.storage_provider IS NULL AND t.expediente_id IS NOT NULL
      ORDER BY tf.created_at DESC LIMIT 500`,
  ).catch(() => ({ rows: [] as any[] }));
  for (const r of rows) {
    if (!fs.existsSync(path.join(RAIZ, r.task_id, r.stored_name))) continue;
    await subirArchivoTareaANube(r.task_id, r.stored_name);
  }
}

export function startSubidaPendientesTareas(): void {
  setTimeout(() => void subirPendientesTareas().catch(() => {}), 3 * 60_000);
}
