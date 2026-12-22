import pool from '../config/database';
import { getClerk } from '../controllers/activityController';
import { cuentaEnvioAvisos } from '../utils/avisoCorreo';
import { dispatchEmail } from '../utils/mailer';
import { idiomasDe } from '../utils/idiomaAviso';
import { tomarTurno } from '../utils/turnos';
import { indicadoresDeExpedientes } from './expedientesIndicadores';
import { madridYmd } from './vistasAutomation';

// ── Resumen semanal por correo (15/12/2026) ─────────────────────────────────
// Cada lunes por la mañana (hora de Madrid), a quien lo activa en Ajustes →
// Preferencias: sus tareas vencidas, sus plazos y citas de la semana y los
// expedientes parados de los que es abogado responsable, de cada despacho al
// que pertenece. Como los avisos por correo, sale de la cuenta de correo propia
// de la persona (nunca del buzón de un compañero) y va a su correo de acceso;
// sin cuenta conectada no se envía. Una vez por persona, despacho y semana
// (tabla resumen_semanal_envios): con varias instancias del backend, el turno
// y esa tabla impiden que salga dos veces.

const TURNO = 'resumen-semanal';
const DIAS_PARADO = 60;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const dma = (ymd: string) => ymd.split('-').reverse().join('/');

function urlApp(): string {
  const env = process.env.FRONTEND_URL || (process.env.CORS_ALLOWED_ORIGINS || '').split(',').map((o) => o.trim())
    .find((o) => o.startsWith('https://')) || '';
  return env.replace(/\/+$/, '');
}

const TX = {
  es: {
    asunto: (org: string) => `Dominica · Tu semana en ${org}`,
    hola: 'Esto es lo que tienes esta semana:',
    vencidas: 'Tareas vencidas', semana: 'Plazos y tareas de esta semana', citas: 'Citas y vistas de esta semana',
    parados: `Tus expedientes sin movimiento en ${DIAS_PARADO} días o más`, dias: (n: number) => `${n} días`,
    abrir: 'Abrir Dominica', motivo: 'Lo recibes porque activaste el resumen semanal en Ajustes → Preferencias.', cambiar: 'Cambiar',
  },
  en: {
    asunto: (org: string) => `Dominica · Your week at ${org}`,
    hola: 'Here is what you have this week:',
    vencidas: 'Overdue tasks', semana: "This week's deadlines and tasks", citas: "This week's appointments and hearings",
    parados: `Your cases with no activity for ${DIAS_PARADO} days or more`, dias: (n: number) => `${n} days`,
    abrir: 'Open Dominica', motivo: 'You receive this because you turned on the weekly summary in Settings → Preferences.', cambiar: 'Change',
  },
};

async function datosDe(org: string, uid: string, hoy: string, finSemana: string) {
  const q = (sql: string, p: any[]) => pool.query(sql, p).then((r) => r.rows).catch(() => [] as any[]);
  const REF = `COALESCE(NULLIF(x.ref_expediente, ''), x.anio::text || '/' || x.num_exp::text)`;
  const [vencidas, semana, citas, mios] = await Promise.all([
    q(`SELECT ct.titulo, to_char(ct.plazo, 'YYYY-MM-DD') AS plazo, ${REF} AS ref FROM client_tasks ct
         LEFT JOIN expedientes x ON x.id = ct.expediente_id
        WHERE ct.user_id = $1 AND ct.organizacion_id = $2 AND ct.estado <> 'completada' AND COALESCE(ct.tipo,'') <> 'actuacion'
          AND ct.plazo < $3::date ORDER BY ct.plazo LIMIT 15`, [uid, org, hoy]),
    q(`SELECT ct.titulo, to_char(ct.plazo, 'YYYY-MM-DD') AS plazo, ${REF} AS ref FROM client_tasks ct
         LEFT JOIN expedientes x ON x.id = ct.expediente_id
        WHERE ct.user_id = $1 AND ct.organizacion_id = $2 AND ct.estado <> 'completada' AND COALESCE(ct.tipo,'') <> 'actuacion'
          AND ct.plazo BETWEEN $3::date AND $4::date ORDER BY ct.plazo LIMIT 20`, [uid, org, hoy, finSemana]),
    q(`SELECT title, to_char(start_at AT TIME ZONE 'Europe/Madrid', 'YYYY-MM-DD') AS dia,
              CASE WHEN all_day THEN '' ELSE to_char(start_at AT TIME ZONE 'Europe/Madrid', 'HH24:MI') END AS hora, location
         FROM agenda_events
        WHERE user_id = $1 AND organizacion_id = $2 AND task_id IS NULL AND COALESCE(status,'') <> 'cancelado'
          AND (start_at AT TIME ZONE 'Europe/Madrid')::date BETWEEN $3::date AND $4::date
        ORDER BY start_at LIMIT 20`, [uid, org, hoy, finSemana]),
    q(`SELECT x.id, ${REF} AS ref, x.descripcion FROM expedientes x WHERE x.organizacion_id = $1 AND x.abogado_user_id = $2 AND x.estado = 'abierto'`, [org, uid]),
  ]);
  let parados: { ref: string; descripcion: string; dias: number }[] = [];
  if (mios.length) {
    const ind = await indicadoresDeExpedientes(org, mios.map((x: any) => x.id)).catch(() => new Map());
    parados = mios.map((x: any) => ({ ref: x.ref, descripcion: x.descripcion || '', dias: ind.get(String(x.id))?.dias_sin_movimiento ?? 0 }))
      .filter((x: any) => x.dias >= DIAS_PARADO).sort((a: any, b: any) => b.dias - a.dias).slice(0, 10);
  }
  return { vencidas, semana, citas, parados };
}

/** forzar: solo para pruebas (se salta el lunes de 8 a 14). */
export async function enviarResumenesSemanales(forzar = false): Promise<void> {
  const hoy = madridYmd(new Date());
  const ahora = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Madrid' }));
  // Lunes, de 8:00 a 14:00 (si el servidor estaba parado a las 8, sale en cuanto arranque).
  if (!forzar && (ahora.getDay() !== 1 || ahora.getHours() < 8 || ahora.getHours() >= 14)) return;
  if (!(await tomarTurno(TURNO, 10 * 60_000).catch(() => false))) return;
  const [y, m, d] = hoy.split('-').map(Number);
  const finSemana = new Date(Date.UTC(y, m - 1, d + 6)).toISOString().slice(0, 10);

  const { rows: quienes } = await pool.query(
    `SELECT p.user_id, mm.organizacion_id, o.nombre AS org_nombre
       FROM user_preferences p
       JOIN organizacion_miembros mm ON mm.user_id = p.user_id
       JOIN organizaciones o ON o.id = mm.organizacion_id
      WHERE COALESCE((p.extras->>'resumenSemanal')::boolean, false) = true`,
  ).catch(() => ({ rows: [] as any[] }));
  if (!quienes.length) return;
  const idiomas = await idiomasDe([...new Set(quienes.map((x: any) => x.user_id as string))]);
  const base = urlApp();

  for (const x of quienes) {
    // Se apunta ANTES de enviar: si otra instancia llega a la vez, solo una lo consigue.
    const { rows: nuevo } = await pool.query(
      `INSERT INTO resumen_semanal_envios (organizacion_id, user_id, semana) VALUES ($1, $2, $3::date) ON CONFLICT DO NOTHING RETURNING 1`,
      [x.organizacion_id, x.user_id, hoy],
    ).catch(() => ({ rows: [] as any[] }));
    if (!nuevo.length) continue;
    try {
      const datos = await datosDe(x.organizacion_id, x.user_id, hoy, finSemana);
      if (!datos.vencidas.length && !datos.semana.length && !datos.citas.length && !datos.parados.length) continue; // semana tranquila: nada que mandar
      const cuenta = await cuentaEnvioAvisos(x.user_id);
      if (!cuenta) continue;
      const user = await getClerk().users.getUser(x.user_id);
      const destino = user.primaryEmailAddress?.emailAddress || user.emailAddresses?.[0]?.emailAddress;
      if (!destino) continue;
      const tx = TX[idiomas.get(x.user_id) === 'en' ? 'en' : 'es'];
      const bloque = (titulo: string, filas: string[]) => filas.length
        ? `<p style="margin:18px 0 6px;font-size:12px;font-weight:bold;text-transform:uppercase;letter-spacing:.06em;color:#64748b">${esc(titulo)} · ${filas.length}</p><ul style="margin:0;padding-left:18px">${filas.map((f) => `<li style="margin:3px 0">${f}</li>`).join('')}</ul>`
        : '';
      const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1e293b;max-width:600px">
<p style="margin:0 0 4px">${esc(tx.hola)}</p>
${bloque(tx.vencidas, datos.vencidas.map((t: any) => `<b>${esc(dma(t.plazo))}</b> · ${esc(t.titulo)}${t.ref ? ` <span style="color:#94a3b8">(${esc(t.ref)})</span>` : ''}`))}
${bloque(tx.semana, datos.semana.map((t: any) => `<b>${esc(dma(t.plazo))}</b> · ${esc(t.titulo)}${t.ref ? ` <span style="color:#94a3b8">(${esc(t.ref)})</span>` : ''}`))}
${bloque(tx.citas, datos.citas.map((c: any) => `<b>${esc(dma(c.dia))}${c.hora ? ` ${esc(c.hora)}` : ''}</b> · ${esc(c.title)}${c.location ? ` <span style="color:#94a3b8">· ${esc(c.location)}</span>` : ''}`))}
${bloque(tx.parados, datos.parados.map((p) => `<b>${esc(p.ref)}</b> · ${esc(p.descripcion)} <span style="color:#94a3b8">(${esc(tx.dias(p.dias))})</span>`))}
${base ? `<p style="margin:22px 0"><a href="${esc(base)}/dashboard" style="background:#b91c1c;color:#fff;padding:9px 16px;border-radius:8px;text-decoration:none;font-weight:bold">${esc(tx.abrir)}</a></p>` : ''}
<p style="font-size:11px;color:#94a3b8;margin:16px 0 0">${esc(tx.motivo)}${base ? ` <a href="${esc(base)}/dashboard/config?section=preferencias" style="color:#94a3b8">${esc(tx.cambiar)}</a>.` : ''}</p>
</div>`;
      await dispatchEmail(cuenta.smtp, { from: cuenta.email, fromName: 'Dominica', to: [destino], subject: tx.asunto(x.org_nombre || 'Dominica'), html });
    } catch (e: any) {
      // No salió: se quita la marca para reintentarlo en la siguiente pasada (hasta las 14:00).
      await pool.query(`DELETE FROM resumen_semanal_envios WHERE organizacion_id = $1 AND user_id = $2 AND semana = $3::date`, [x.organizacion_id, x.user_id, hoy]).catch(() => {});
      console.error('[resumen-semanal]', x.user_id, e?.message || e);
    }
  }
}

export function startResumenSemanalScheduler(): void {
  setTimeout(() => {
    void enviarResumenesSemanales().catch(() => {});
    setInterval(() => void enviarResumenesSemanales().catch(() => {}), 10 * 60_000);
  }, 90_000);
}
