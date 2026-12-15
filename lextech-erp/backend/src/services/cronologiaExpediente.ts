import pool from '../config/database';

// Cronología única del expediente (15/12/2026): todo lo que ha pasado en una
// sola línea de tiempo. Cada fila dice a qué apartado de la ficha lleva.
// Los correos del buzón son solo los de quien mira (como en el resto de la
// app); lo demás es del expediente, de cualquiera del despacho.

export type TipoCrono = 'actuacion' | 'tarea' | 'notificacion' | 'cita' | 'correo' | 'documento' | 'apunte' | 'nota' | 'firma';

/** Trozo del detalle: texto del usuario tal cual, o frase fija que traduce la pantalla. */
export type Parte = string | { t: string; v?: Record<string, string> };

export interface ItemCrono {
  tipo: TipoCrono;
  id: string;
  fecha: string;          // ISO
  titulo: string;
  partes: Parte[];
  autor: string | null;
  tab: string;            // apartado de la ficha
  sub?: string | null;    // pestaña interna
}

const recorta = (s: any, n = 220) => {
  // Sin etiquetas HTML (algunas descripciones migradas traen <br>) ni espacios de más.
  const t = String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  return t ? (t.length > n ? t.slice(0, n - 1) + '…' : t) : null;
};
const iso = (v: any) => (v instanceof Date ? v.toISOString() : String(v || ''));
const dma = (ymd?: string | null) => (ymd ? ymd.split('-').reverse().join('/') : '');
const limpias = (xs: (Parte | null | undefined | false)[]): Parte[] => xs.filter((x): x is Parte => !!x);

export async function cronologiaExpediente(organizacionId: string, expedienteId: string, userId: string, limite = 1500): Promise<ItemCrono[]> {
  const q = (sql: string, p: any[]) => pool.query(sql, p).then((r) => r.rows).catch(() => [] as any[]);
  const [tareas, notifs, citas, correos, adjCorreos, docs, apuntes, notas, firmas] = await Promise.all([
    q(`SELECT id, titulo, descripcion, tipo, estado, created_by, created_at, updated_at,
              -- las actuaciones van por su fecha (las migradas conservan la suya)
              CASE WHEN tipo = 'actuacion' THEN COALESCE(plazo::timestamp AT TIME ZONE 'Europe/Madrid', created_at) ELSE created_at END AS fecha,
              to_char(plazo, 'YYYY-MM-DD') AS plazo
         FROM client_tasks WHERE expediente_id = $1 AND organizacion_id = $2`, [expedienteId, organizacionId]),
    q(`SELECT id, titulo, tipo, descripcion, estado, created_by, created_at,
              (fecha_recepcion::timestamp AT TIME ZONE 'Europe/Madrid') AS fecha, to_char(fecha_limite, 'YYYY-MM-DD') AS limite
         FROM exp_notificaciones WHERE expediente_id = $1`, [expedienteId]),
    q(`SELECT id, title, type, status, location, start_at, user_name FROM agenda_events
        WHERE expediente_id = $1 AND organizacion_id = $2 AND task_id IS NULL`, [expedienteId, organizacionId]),
    q(`SELECT id, subject, from_name, from_email, sent_at, folder FROM emails
        WHERE expediente_id = $1 AND user_id = $2 AND is_draft = false`, [expedienteId, userId]),
    q(`SELECT id, asunto, de, direccion, fecha, created_by_nombre FROM correos_adjuntos
        WHERE expediente_id = $1 AND organizacion_id = $2`, [expedienteId, organizacionId]),
    q(`SELECT id, original_name, document_name, attachment_type, created_by, created_at FROM client_files WHERE client_id = $1`, [expedienteId]),
    q(`SELECT id, concepto, tipo, importe, categoria, notas, created_by, (fecha::timestamp AT TIME ZONE 'Europe/Madrid') AS fecha FROM expediente_apuntes WHERE expediente_id = $1`, [expedienteId]),
    q(`SELECT id, content, created_by, created_at FROM notes WHERE expediente_id = $1`, [expedienteId]),
    q(`SELECT id, documento, estado, firmante_nombre, firmado_at, created_by, created_at FROM firmas_documentos
        WHERE expediente_id = $1 AND organizacion_id = $2`, [expedienteId, organizacionId]),
  ]);

  const out: ItemCrono[] = [];
  for (const t of tareas) {
    if (t.tipo === 'actuacion') {
      out.push({ tipo: 'actuacion', id: t.id, fecha: iso(t.fecha), titulo: t.titulo || 'Actuación', partes: limpias([recorta(t.descripcion)]), autor: t.created_by || null, tab: 'actuacion' });
    } else {
      const hecha = t.estado === 'completada';
      out.push({
        tipo: 'tarea', id: t.id, fecha: iso(hecha ? t.updated_at : t.created_at),
        titulo: t.titulo || 'Tarea',
        partes: limpias([hecha ? 'Completada' : 'Creada', t.plazo && { t: 'vence {f}', v: { f: dma(t.plazo) } }, recorta(t.descripcion, 140)]),
        autor: t.created_by || null, tab: 'plazos', sub: 'tareas',
      });
    }
  }
  for (const n of notifs) {
    out.push({
      tipo: 'notificacion', id: n.id, fecha: iso(n.fecha || n.created_at), titulo: n.titulo || n.tipo || 'Notificación',
      partes: limpias([n.tipo, n.limite && { t: 'plazo hasta {f}', v: { f: dma(n.limite) } }, n.estado]),
      autor: n.created_by || null, tab: 'notificaciones',
    });
  }
  for (const c of citas) {
    out.push({ tipo: 'cita', id: c.id, fecha: iso(c.start_at), titulo: c.title || 'Cita de agenda', partes: limpias([c.type, c.location, c.status]), autor: c.user_name || null, tab: 'plazos', sub: 'agenda' });
  }
  for (const m of correos) {
    out.push({ tipo: 'correo', id: m.id, fecha: iso(m.sent_at), titulo: m.subject || '(sin asunto)', partes: limpias([m.from_name || m.from_email]), autor: null, tab: 'comunicaciones', sub: 'correo' });
  }
  for (const m of adjCorreos) {
    out.push({ tipo: 'correo', id: m.id, fecha: iso(m.fecha), titulo: m.asunto || '(sin asunto)', partes: limpias([m.direccion === 'enviado' ? 'Enviado' : 'Recibido', m.de]), autor: m.created_by_nombre || null, tab: 'correos' });
  }
  for (const d of docs) {
    out.push({ tipo: 'documento', id: d.id, fecha: iso(d.created_at), titulo: d.document_name || d.original_name || 'Documento', partes: limpias([String(d.original_name || '').replace(/\.[^.]+$/, '') !== String(d.document_name || '').replace(/\.[^.]+$/, '') && d.original_name, d.attachment_type]), autor: d.created_by || null, tab: 'documentos', sub: 'adjuntos' });
  }
  for (const a of apuntes) {
    const imp = Number(a.importe || 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    out.push({ tipo: 'apunte', id: a.id, fecha: iso(a.fecha), titulo: a.concepto || 'Apunte', partes: limpias([`${a.tipo === 'abono' ? '+' : '−'}${imp} €`, a.categoria && { t: `apunte.${a.categoria}` }]), autor: a.created_by || null, tab: 'economico' });
  }
  for (const n of notas) {
    out.push({ tipo: 'nota', id: n.id, fecha: iso(n.created_at), titulo: recorta(n.content, 90) || 'Nota', partes: [], autor: n.created_by || null, tab: 'comunicaciones', sub: 'notas' });
  }
  for (const f of firmas) {
    out.push({ tipo: 'firma', id: f.id, fecha: iso(f.firmado_at || f.created_at), titulo: f.documento || 'Firma', partes: limpias([f.estado === 'firmado' ? 'Firmado' : 'Enviado a firmar', f.firmante_nombre]), autor: f.created_by || null, tab: 'documentos', sub: 'generados' });
  }
  return out
    .filter((x) => x.fecha && !Number.isNaN(Date.parse(x.fecha)))
    .sort((a, b) => Date.parse(b.fecha) - Date.parse(a.fecha))
    .slice(0, limite);
}
