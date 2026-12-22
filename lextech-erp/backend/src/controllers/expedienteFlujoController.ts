// ── Ficha del expediente encadenada (01/12/2026) ─────────────────────────────
// Resumen y contadores, etapas y tareas de plantilla, sugerencias de juzgado /
// procurador, conflicto de intereses con la parte contraria, económico del
// expediente, comprobación antes de cerrar, lectura de una notificación con IA
// y correos del juzgado sin registrar.
//
// Todas las rutas con :id pasan antes por expedienteDelDespacho (routes/
// expedientes.ts): el expediente tiene que ser de la organización activa.
import { Request, Response } from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import pool from '../config/database';
import { calcularEconomico } from '../services/expedientesIndicadores';
import {
  etapasDe, guardarEtapas, plantillasDe, guardarPlantillas, cambiarEtapa, aplicarPlantillas, etapasDeExpediente, asignarRuta,
  ETAPAS_POR_TIPO, PLAZO_POR_TIPO, configPlazos, calcularVencimiento,
} from '../services/expedienteFlujo';
import { listarRutas, crearRuta, actualizarRuta, archivarRuta, sugerirRutas, ErrorRuta } from '../services/rutasExpediente';
import { rutaAutomatica, verAsignacion, guardarAsignacion, aplicarATodos } from '../services/rutasAutomaticas';
import { extractTextFromFile } from '../utils/docExtract';
import { lineaFechaIA } from '../utils/fechaIA';

const org = (req: Request) => (req as any).organizacionId as string;
const uid = (req: Request) => (req as any).auth?.userId || 'SYSTEM';
const esAdmin = (req: Request) => ['propietario', 'admin'].includes((req as any).organizacionRol);
const n = (v: any) => Number(v || 0);

// ── Etapas y tareas de plantilla ─────────────────────────────────────────────
export async function verEtapas(req: Request, res: Response) {
  const tipo = String(req.query.tipo || 'judicial');
  try {
    const [etapas, plantillas] = await Promise.all([etapasDe(org(req), tipo), plantillasDe(org(req), tipo)]);
    res.json({ success: true, data: { tipo, etapas, plantillas, porDefecto: ETAPAS_POR_TIPO[tipo] || ETAPAS_POR_TIPO.otro, puedeEditar: esAdmin(req) } });
  } catch (e: any) { res.status(500).json({ success: false, error: e.message }); }
}

export async function guardarEtapasYPlantillas(req: Request, res: Response) {
  if (!esAdmin(req)) return res.status(403).json({ success: false, error: 'Solo un administrador del despacho puede cambiar las etapas.' });
  const { tipo, etapas, plantillas } = req.body || {};
  if (!tipo || !ETAPAS_POR_TIPO[tipo]) return res.status(400).json({ success: false, error: 'Tipo de expediente no válido.' });
  try {
    const e = Array.isArray(etapas) ? await guardarEtapas(org(req), tipo, etapas) : await etapasDe(org(req), tipo);
    const p = Array.isArray(plantillas) ? await guardarPlantillas(org(req), tipo, plantillas) : await plantillasDe(org(req), tipo);
    res.json({ success: true, data: { tipo, etapas: e, plantillas: p, porDefecto: ETAPAS_POR_TIPO[tipo], puedeEditar: true } });
  } catch (e: any) { res.status(e.status || 500).json({ success: false, error: e.message }); }
}

// ── Rutas de tramitación (16/12/2026) ────────────────────────────────────────
const fallo = (res: Response, e: any) => res.status(e?.status || 500).json({ success: false, error: e?.message || 'Error', ...(e instanceof ErrorRuta ? e.extra : {}) });

// GET /api/expedientes/rutas[?expediente=id | ?tipo=&procedimiento=][&archivadas=1]
export async function verRutas(req: Request, res: Response) {
  try {
    const rutas = await listarRutas(org(req), req.query.archivadas === '1');
    const activas = rutas.filter((r) => !r.archivada);
    let sugeridas: string[] = [];
    if (req.query.expediente) {
      const { rows: [exp] } = await pool.query(
        `SELECT tipo, tipo_proc, descripcion, tipos_asunto FROM expedientes WHERE id = $1 AND organizacion_id = $2`, [String(req.query.expediente), org(req)]).catch(() => ({ rows: [] as any[] }));
      if (exp) {
        // La asignada a su tipo de asunto va la primera.
        const auto = await rutaAutomatica(org(req), exp).catch(() => null);
        sugeridas = [...new Set([...(auto ? [auto] : []), ...sugerirRutas(activas, exp)])].slice(0, 4);
      }
    } else if (req.query.tipo || req.query.procedimiento) {
      sugeridas = sugerirRutas(activas, { tipo: String(req.query.tipo || ''), tipo_proc: String(req.query.procedimiento || ''), descripcion: String(req.query.descripcion || '') });
    }
    // Ruta que se pondría sola con este tipo de asunto / expediente (formulario de alta).
    let automatica: string | null = null;
    if (req.query.asunto !== undefined || req.query.tipo) {
      automatica = await rutaAutomatica(org(req), { tipos_asunto: String(req.query.asunto || ''), tipo: String(req.query.tipo || '') }).catch(() => null);
    }
    res.json({ success: true, data: { rutas, sugeridas, automatica, puedeEditar: esAdmin(req) } });
  } catch (e: any) { fallo(res, e); }
}

const SOLO_ADMIN = 'Solo un administrador del despacho puede cambiar las rutas.';
export async function crearRutaCtrl(req: Request, res: Response) {
  if (!esAdmin(req)) return res.status(403).json({ success: false, error: SOLO_ADMIN });
  try { res.status(201).json({ success: true, data: await crearRuta(org(req), req.body, uid(req)) }); } catch (e: any) { fallo(res, e); }
}

export async function actualizarRutaCtrl(req: Request, res: Response) {
  if (!esAdmin(req)) return res.status(403).json({ success: false, error: SOLO_ADMIN });
  try { res.json({ success: true, data: await actualizarRuta(org(req), req.params.rutaId, req.body) }); } catch (e: any) { fallo(res, e); }
}

export async function archivarRutaCtrl(req: Request, res: Response) {
  if (!esAdmin(req)) return res.status(403).json({ success: false, error: SOLO_ADMIN });
  try { res.json({ success: true, data: await archivarRuta(org(req), req.params.rutaId) }); } catch (e: any) { fallo(res, e); }
}

// Ruta automática por tipo de asunto (17/12/2026)
export async function verAsignacionCtrl(req: Request, res: Response) {
  try { res.json({ success: true, data: { ...(await verAsignacion(org(req))), puedeEditar: esAdmin(req) } }); } catch (e: any) { fallo(res, e); }
}
export async function guardarAsignacionCtrl(req: Request, res: Response) {
  if (!esAdmin(req)) return res.status(403).json({ success: false, error: SOLO_ADMIN });
  try { res.json({ success: true, data: { ...(await guardarAsignacion(org(req), req.body?.items)), puedeEditar: true } }); } catch (e: any) { fallo(res, e); }
}
export async function aplicarAsignacionCtrl(req: Request, res: Response) {
  if (!esAdmin(req)) return res.status(403).json({ success: false, error: SOLO_ADMIN });
  try { res.json({ success: true, data: await aplicarATodos(org(req), uid(req)) }); } catch (e: any) { fallo(res, e); }
}

// PATCH /api/expedientes/:id/ruta  { ruta_id, etapa?, tareas_iniciales? }
export async function patchRuta(req: Request, res: Response) {
  try {
    const { rows } = await pool.query(`SELECT estado FROM expedientes WHERE id = $1 AND organizacion_id = $2`, [req.params.id, org(req)]);
    if (!rows.length) return res.status(404).json({ success: false, error: 'Expediente no encontrado' });
    if (['cerrado', 'archivado'].includes(rows[0]?.estado)) return res.status(409).json({ success: false, error: 'El expediente está cerrado.' });
    const b = req.body || {};
    const rutaId = b.ruta_id ? String(b.ruta_id) : null;
    const r = await asignarRuta(org(req), req.params.id, rutaId, uid(req), {
      ...('etapa' in b ? { etapa: b.etapa ?? null } : {}),
      tareasIniciales: b.tareas_iniciales === true,
    });
    if (!r) return res.status(404).json({ success: false, error: 'Expediente no encontrado' });
    res.json({ success: true, data: r });
  } catch (e: any) { fallo(res, e); }
}

// PATCH /api/expedientes/:id/etapa  { etapa }
export async function patchEtapa(req: Request, res: Response) {
  try {
    const { rows } = await pool.query(`SELECT estado FROM expedientes WHERE id = $1 AND organizacion_id = $2`, [req.params.id, org(req)]);
    if (['cerrado', 'archivado'].includes(rows[0]?.estado)) return res.status(409).json({ success: false, error: 'El expediente está cerrado.' });
    const r = await cambiarEtapa(org(req), req.params.id, req.body?.etapa ?? null, uid(req));
    if (!r) return res.status(404).json({ success: false, error: 'Expediente no encontrado' });
    res.json({ success: true, data: r });
  } catch (e: any) { res.status(500).json({ success: false, error: e.message }); }
}

/** Al crear un expediente: tareas «al abrir» de su tipo (sin esperar). */
export function plantillasAlAbrir(organizacionId: string, expedienteId: string, userId: string) {
  void aplicarPlantillas(organizacionId, expedienteId, null, userId).catch((e) => console.error('plantillas al abrir:', e?.message || e));
}

// ── Sugerencias para escribir siempre igual juzgados, procuradores… ──────────
const CAMPOS_SUGERENCIA: Record<string, string> = {
  juzgado: 'juzgado', procurador: 'procurador', tipo_proc: 'tipo_proc',
  abogado_contrario: 'abogado_contrario', procurador_contrario: 'procurador_contrario', centro: 'centro', tipos_asunto: 'tipos_asunto',
};
export async function sugerencias(req: Request, res: Response) {
  const col = CAMPOS_SUGERENCIA[String(req.query.campo || '')];
  if (!col) return res.status(400).json({ success: false, error: 'Campo no válido' });
  try {
    const { rows } = await pool.query(
      `SELECT MIN(TRIM(${col})) AS valor, COUNT(*)::int AS veces FROM expedientes
        WHERE organizacion_id = $1 AND NULLIF(TRIM(${col}), '') IS NOT NULL
        GROUP BY LOWER(TRIM(${col})) ORDER BY COUNT(*) DESC, MIN(TRIM(${col})) LIMIT 200`, [org(req)]);
    res.json({ success: true, data: rows });
  } catch (e: any) {
    // Columnas que no existan en instalaciones antiguas: lista vacía.
    res.json({ success: true, data: [] });
  }
}

// ── Conflicto de intereses ───────────────────────────────────────────────────
// ¿La parte contraria es (o fue) cliente del despacho, o es parte en otro
// expediente como cliente? Por NIF exacto o por nombre (sin mayúsculas ni
// acentos, con el nombre completo).
const norm = (s: string) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const SQL_NORM = (expr: string) =>
  `TRIM(REGEXP_REPLACE(REGEXP_REPLACE(TRANSLATE(LOWER(${expr}), 'áàäâéèëêíìïîóòöôúùüûçñ', 'aaaaeeeeiiiioooouuuucn'), '[^a-z0-9 ]', ' ', 'g'), '\\s+', ' ', 'g'))`;

export async function buscarConflicto(organizacionId: string, nombre: string, nif: string | null, excluirExp?: string | null) {
  const nombres = String(nombre || '').split('|').map(norm).filter((x) => x.length >= 4);
  const nifs = [nif].concat(String(nombre || '').match(/\b[0-9XYZ][0-9]{7}[A-Z]\b|\b[A-HJ-NP-SUVW][0-9]{7}[0-9A-J]\b/gi) || [])
    .map((x) => String(x || '').toUpperCase().replace(/[^0-9A-Z]/g, '')).filter((x) => x.length >= 8);
  if (!nombres.length && !nifs.length) return { clientes: [], expedientes: [] };
  const { rows: clientes } = await pool.query(
    `SELECT id, internal_number, type,
            COALESCE(NULLIF(commercial_name,''), TRIM(COALESCE(first_name,'') || ' ' || COALESCE(last_name,''))) AS nombre, nif_cif
       FROM entities
      WHERE organizacion_id = $1 AND (
        (cardinality($3::text[]) > 0 AND UPPER(REGEXP_REPLACE(COALESCE(nif_cif,''), '[^0-9A-Za-z]', '', 'g')) = ANY($3::text[]))
        OR ${SQL_NORM(`TRIM(COALESCE(first_name,'') || ' ' || COALESCE(last_name,''))`)} = ANY($2::text[])
        OR ${SQL_NORM(`COALESCE(commercial_name,'')`)} = ANY($2::text[])
      ) LIMIT 10`, [organizacionId, nombres, nifs]);
  const { rows: expedientes } = await pool.query(
    `SELECT id, anio, num_exp, descripcion, cliente_nombre, estado FROM expedientes
      WHERE organizacion_id = $1 AND ($4::uuid IS NULL OR id <> $4::uuid) AND (
        ${SQL_NORM(`COALESCE(cliente_nombre,'')`)} = ANY($2::text[])
        OR cliente_id = ANY($3::uuid[])
      ) ORDER BY created_at DESC LIMIT 10`,
    [organizacionId, nombres, clientes.map((c: any) => c.id), excluirExp || null]);
  return { clientes, expedientes };
}

// GET /api/expedientes/conflicto?nombre=&nif=&expediente=
export async function verConflicto(req: Request, res: Response) {
  try {
    const exp = String(req.query.expediente || '') || null;
    const r = await buscarConflicto(org(req), String(req.query.nombre || ''), String(req.query.nif || '') || null,
      exp && /^[0-9a-f-]{36}$/i.test(exp) ? exp : null);
    res.json({ success: true, data: r });
  } catch (e: any) { res.status(500).json({ success: false, error: e.message }); }
}

// ── Económico del expediente ─────────────────────────────────────────────────
export async function economicoDe(organizacionId: string, expedienteId: string) {
  const [ap, act, fac] = await Promise.all([
    pool.query(
      `SELECT categoria, tipo, COALESCE(SUM(importe),0)::float AS total,
              COALESCE(SUM(importe) FILTER (WHERE factura_id IS NULL),0)::float AS sin_facturar
         FROM expediente_apuntes WHERE expediente_id = $1 GROUP BY categoria, tipo`, [expedienteId]),
    pool.query(
      `SELECT COALESCE(SUM(importe),0)::float AS importe, COALESCE(SUM(horas),0)::float AS horas, COUNT(*)::int AS n,
              COALESCE(SUM(importe) FILTER (WHERE factura_id IS NULL),0)::float AS sin_facturar,
              COUNT(*) FILTER (WHERE factura_id IS NULL AND COALESCE(importe,0) > 0)::int AS n_sin_facturar
         FROM client_tasks WHERE expediente_id = $1 AND organizacion_id = $2 AND tipo = 'actuacion'`, [expedienteId, organizacionId]),
    pool.query(
      `SELECT COALESCE(SUM(total),0)::float AS facturado,
              COALESCE(SUM(total) FILTER (WHERE estado = 'cobrada'),0)::float AS cobrado, COUNT(*)::int AS n
         FROM facturacion_facturas WHERE expediente_id = $1 AND organizacion_id = $2`, [expedienteId, organizacionId]),
  ]);
  // La misma cuenta que las cifras de la lista y del Dashboard.
  return calcularEconomico(ap.rows, act.rows[0], fac.rows[0]);
}

export async function verEconomico(req: Request, res: Response) {
  try {
    const eco = await economicoDe(org(req), req.params.id);
    const { rows: pendientes } = await pool.query(
      `SELECT 'actuacion' AS origen, id, titulo AS concepto, importe::float AS importe, horas::float AS horas, to_char(COALESCE(plazo, created_at::date), 'YYYY-MM-DD') AS fecha
         FROM client_tasks WHERE expediente_id = $1 AND organizacion_id = $2 AND tipo = 'actuacion' AND factura_id IS NULL AND COALESCE(importe,0) > 0
       UNION ALL
       SELECT 'apunte', id, concepto, importe::float, NULL, to_char(fecha, 'YYYY-MM-DD') FROM expediente_apuntes
        WHERE expediente_id = $1 AND categoria = 'honorario' AND tipo = 'cargo' AND factura_id IS NULL AND importe > 0
       ORDER BY fecha`, [req.params.id, org(req)]);
    res.json({ success: true, data: { ...eco, pendientes } });
  } catch (e: any) { res.status(500).json({ success: false, error: e.message }); }
}

// ── Resumen y contadores (portada y menú) ────────────────────────────────────
export async function verResumen(req: Request, res: Response) {
  const id = req.params.id;
  const o = org(req);
  try {
    const q = (sql: string, p: any[]) => pool.query(sql, p).then((r) => r.rows).catch(() => [] as any[]);
    const [[exp], tareas, notifs, ult, docs, adj, notas, correos, firmas, rel, prox, eco] = await Promise.all([
      q(`SELECT id, tipo, etapa, estado, cliente_id, ruta_id FROM expedientes WHERE id = $1 AND organizacion_id = $2`, [id, o]),
      q(`SELECT COUNT(*) FILTER (WHERE estado <> 'completada' AND tipo <> 'actuacion')::int AS pendientes,
                COUNT(*) FILTER (WHERE estado <> 'completada' AND tipo <> 'actuacion' AND plazo < CURRENT_DATE)::int AS vencidas,
                COUNT(*) FILTER (WHERE estado = 'urgente')::int AS urgentes,
                COUNT(*) FILTER (WHERE tipo = 'actuacion')::int AS actuaciones
           FROM client_tasks WHERE expediente_id = $1 AND organizacion_id = $2`, [id, o]),
      q(`SELECT COUNT(*) FILTER (WHERE estado = 'pendiente')::int AS pendientes, COUNT(*)::int AS total FROM exp_notificaciones WHERE expediente_id = $1`, [id]),
      q(`SELECT id, titulo, to_char(COALESCE(plazo, created_at::date), 'YYYY-MM-DD') AS fecha, created_by FROM client_tasks
          WHERE expediente_id = $1 AND organizacion_id = $2 AND tipo = 'actuacion' ORDER BY created_at DESC LIMIT 1`, [id, o]),
      q(`SELECT COUNT(*) FILTER (WHERE COALESCE(pendientes,0) > 0 OR estado = 'error')::int AS por_completar FROM expediente_docs_base WHERE expediente_id = $1 AND organizacion_id = $2`, [id, o]),
      q(`SELECT COUNT(*)::int AS n FROM client_files WHERE client_id = $1`, [id]),
      q(`SELECT COUNT(*)::int AS n FROM notes WHERE expediente_id = $1`, [id]),
      q(`SELECT COUNT(*)::int AS n FROM emails WHERE expediente_id = $1 AND user_id = $2 AND is_draft = false`, [id, uid(req)]),
      q(`SELECT COUNT(*) FILTER (WHERE estado = 'pendiente' AND expires_at > NOW())::int AS pendientes, COUNT(*) FILTER (WHERE estado = 'firmado')::int AS firmados FROM firmas_documentos WHERE expediente_id = $1 AND organizacion_id = $2`, [id, o]),
      q(`SELECT COUNT(*)::int AS n FROM expediente_relations WHERE expediente_id = $1 OR related_expediente_id = $1`, [id]),
      q(`(SELECT 'tarea' AS origen, id, titulo, plazo::text AS fecha, tipo, estado FROM client_tasks
           WHERE expediente_id = $1 AND organizacion_id = $2 AND estado <> 'completada' AND tipo <> 'actuacion' AND plazo IS NOT NULL
           ORDER BY plazo LIMIT 5)
         UNION ALL
         (SELECT 'agenda', id, title, to_char(start_at AT TIME ZONE 'Europe/Madrid', 'YYYY-MM-DD HH24:MI') AS fecha, type, status FROM agenda_events
           WHERE expediente_id = $1 AND organizacion_id = $2 AND task_id IS NULL AND start_at >= NOW() - INTERVAL '12 hours' AND COALESCE(status,'') <> 'cancelado'
           ORDER BY start_at LIMIT 5)`, [id, o]),
      economicoDe(o, id).catch(() => null),
    ]);
    if (!exp) return res.status(404).json({ success: false, error: 'Expediente no encontrado' });
    const proximos = (prox as any[]).sort((a, b) => String(a.fecha).localeCompare(String(b.fecha))).slice(0, 5);
    const juzgado = await correosJuzgado(o, id, uid(req)).then((r) => r.length).catch(() => 0);
    const adjCorreos = await q(`SELECT COUNT(*)::int AS n FROM correos_adjuntos WHERE expediente_id = $1 AND organizacion_id = $2`, [id, o]);
    res.json({
      success: true,
      data: {
        etapa: exp.etapa || null,
        ...(await etapasDeExpediente(o, exp)),
        tareas: tareas[0] || {}, notificaciones: notifs[0] || {},
        ultimaActuacion: ult[0] || null,
        docsPorCompletar: docs[0]?.por_completar || 0,
        adjuntos: adj[0]?.n || 0, notas: notas[0]?.n || 0, correos: correos[0]?.n || 0,
        correosJuzgado: juzgado,
        correosAdjuntos: adjCorreos[0]?.n || 0,
        firmas: firmas[0] || { pendientes: 0, firmados: 0 },
        relacionados: rel[0]?.n || 0,
        proximos,
        economico: eco,
      },
    });
  } catch (e: any) { res.status(500).json({ success: false, error: e.message }); }
}

// ── Antes de cerrar ──────────────────────────────────────────────────────────
export async function antesDeCerrar(req: Request, res: Response) {
  const id = req.params.id;
  const o = org(req);
  try {
    const [tareas, notifs, docs, eco, firmas] = await Promise.all([
      pool.query(`SELECT id, titulo, to_char(plazo, 'YYYY-MM-DD') AS plazo, tipo FROM client_tasks WHERE expediente_id = $1 AND organizacion_id = $2 AND estado <> 'completada' AND tipo <> 'actuacion' ORDER BY plazo NULLS LAST LIMIT 20`, [id, o]),
      pool.query(`SELECT id, titulo, to_char(fecha_limite, 'YYYY-MM-DD') AS fecha_limite FROM exp_notificaciones WHERE expediente_id = $1 AND estado = 'pendiente' ORDER BY fecha_limite NULLS LAST LIMIT 20`, [id]),
      pool.query(`SELECT tipo, pendientes, estado FROM expediente_docs_base WHERE expediente_id = $1 AND organizacion_id = $2 AND (COALESCE(pendientes,0) > 0 OR estado = 'error')`, [id, o]).catch(() => ({ rows: [] as any[] })),
      economicoDe(o, id),
      pool.query(`SELECT documento, firmante_nombre FROM firmas_documentos WHERE expediente_id = $1 AND organizacion_id = $2 AND estado = 'pendiente' AND expires_at > NOW()`, [id, o]),
    ]);
    const pendienteCobro = Math.max(0, Math.round((eco.facturado - eco.cobrado) * 100) / 100);
    res.json({
      success: true,
      data: {
        tareas: tareas.rows, notificaciones: notifs.rows, documentos: docs.rows, firmas: firmas.rows,
        pendienteCobro, sinFacturar: eco.sinFacturar, saldo: eco.saldo,
        limpio: !tareas.rows.length && !notifs.rows.length && !docs.rows.length && !firmas.rows.length && pendienteCobro <= 0 && eco.sinFacturar <= 0,
      },
    });
  } catch (e: any) { res.status(500).json({ success: false, error: e.message }); }
}

// ── Correos del juzgado sin registrar ────────────────────────────────────────
// Correos de quien mira que vienen de LexNET / un juzgado y son de este
// expediente (enlazados a él, o que citan sus autos o su NIG) y que todavía
// no se han apuntado como notificación.
export const REMITENTE_JUZGADO = `(e.from_email ~* '(lexnet|justicia|juzgado|poderjudicial|mjusticia|\\.jus\\.|tribunal|audiencia|fiscal|xustiza|justizia|justicia\\.)' OR e.from_name ~* '(lexnet|juzgado|tribunal|audiencia|justicia|secretar[ií]a judicial|letrad[oa] de la administraci)' OR e.subject ~* '(lexnet|notificaci[oó]n judicial|c[eé]dula|emplazamiento)')`;
export async function correosJuzgado(organizacionId: string, expedienteId: string, userId: string) {
  const { rows: [exp] } = await pool.query(`SELECT num_autos, nig FROM expedientes WHERE id = $1 AND organizacion_id = $2`, [expedienteId, organizacionId]);
  if (!exp) return [];
  const autos = String(exp.num_autos || '').trim();
  const nig = String(exp.nig || '').replace(/\D/g, '');
  const { rows } = await pool.query(
    `SELECT e.id, e.from_email, e.from_name, e.subject, e.snippet, e.sent_at, e.has_attachments, e.attachments_json
       FROM emails e
      WHERE e.user_id = $1 AND e.is_draft = false AND ${REMITENTE_JUZGADO}
        AND (e.expediente_id = $2
             OR ($3 <> '' AND length($3) >= 5 AND (e.subject ILIKE '%' || $3 || '%' OR e.snippet ILIKE '%' || $3 || '%'))
             OR ($4 <> '' AND length($4) >= 10 AND (REGEXP_REPLACE(COALESCE(e.subject,'') || ' ' || COALESCE(e.snippet,''), '\\D', '', 'g') LIKE '%' || $4 || '%')))
        AND NOT EXISTS (SELECT 1 FROM exp_notificaciones nn WHERE nn.expediente_id = $2 AND nn.email_id = e.id)
        AND e.sent_at > NOW() - INTERVAL '180 days'
      ORDER BY e.sent_at DESC LIMIT 20`,
    [userId, expedienteId, autos, nig]);
  return rows.map((r: any) => {
    let adjuntos: any[] = [];
    try { adjuntos = (JSON.parse(r.attachments_json || '[]') || []).map((a: any, i: number) => ({ index: i, nombre: a.filename || `adjunto-${i + 1}`, tipo: a.contentType || '' })); } catch { /**/ }
    const { attachments_json, ...resto } = r;
    return { ...resto, adjuntos };
  });
}

export async function verCorreosJuzgado(req: Request, res: Response) {
  try {
    res.json({ success: true, data: await correosJuzgado(org(req), req.params.id, uid(req)) });
  } catch (e: any) { res.status(500).json({ success: false, error: e.message }); }
}

// ── Leer una notificación con IA ─────────────────────────────────────────────
const TIPOS_NOTIF = Object.keys(PLAZO_POR_TIPO);
const EXT_MIME: Record<string, string> = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

async function geminiJSON(prompt: string, inline?: { mime: string; data: Buffer } | null): Promise<any> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) throw Object.assign(new Error('La IA de Dominica no está configurada en el servidor.'), { status: 503 });
  const parts: any[] = [{ text: prompt }];
  if (inline) parts.push({ inline_data: { mime_type: inline.mime, data: inline.data.toString('base64') } });
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(90_000),
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      systemInstruction: { parts: [{ text: lineaFechaIA() }] },
      generationConfig: { temperature: 0.1, maxOutputTokens: 2048, responseMimeType: 'application/json' },
    }),
  });
  const data: any = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(r.status === 429 ? 'La IA ha llegado a su límite de uso; prueba más tarde.' : 'La IA no ha podido leer el documento.'), { status: 502 });
  const u = data?.usageMetadata;
  if (u) {
    pool.query(
      `INSERT INTO vantia_usage_daily (usage_date, requests, prompt_tokens, completion_tokens, total_tokens) VALUES (CURRENT_DATE, 1, $1, $2, $3)
       ON CONFLICT (usage_date) DO UPDATE SET requests = vantia_usage_daily.requests + 1, prompt_tokens = vantia_usage_daily.prompt_tokens + EXCLUDED.prompt_tokens,
         completion_tokens = vantia_usage_daily.completion_tokens + EXCLUDED.completion_tokens, total_tokens = vantia_usage_daily.total_tokens + EXCLUDED.total_tokens`,
      [u.promptTokenCount || 0, u.candidatesTokenCount || 0, u.totalTokenCount || 0]).catch(() => {});
  }
  const txt = (data?.candidates?.[0]?.content?.parts || []).map((p: any) => p.text || '').join('');
  try { return JSON.parse(txt.replace(/^```json\s*|```$/g, '')); } catch { throw Object.assign(new Error('La IA no ha devuelto un resultado válido.'), { status: 502 }); }
}

export function promptNotificacion(texto: string | null, exp: any) {
  return `Eres un abogado español experto en procedimiento. Lee esta resolución o notificación judicial y extrae los datos para registrarla en el expediente.
Datos que ya tiene el expediente (no los inventes si el documento no los trae): juzgado «${exp.juzgado || ''}», autos «${exp.num_autos || ''}», NIG «${exp.nig || ''}», procedimiento «${exp.tipo_proc || ''}».
Nuestro cliente (la parte a la que representa el despacho) es «${exp.cliente_nombre || 'desconocido'}»: «contrario» es la parte CONTRARIA a ese cliente, nunca el propio cliente; si no sabes cuál es nuestro cliente, deja contrario, procurador_contrario y abogado_contrario en null.

Devuelve SOLO un JSON con esta forma:
{
  "tipo": uno de ${JSON.stringify(TIPOS_NOTIF)},
  "titulo": "título corto, p. ej. «Sentencia nº 123/2026» o «Diligencia de ordenación: traslado de la contestación»",
  "resumen": "2-4 frases: qué acuerda y qué tenemos que hacer",
  "fecha_resolucion": "YYYY-MM-DD o null",
  "fecha_notificacion": "YYYY-MM-DD o null (la de notificación/recepción, p. ej. del justificante de LexNET o de un sello)",
  "plazo_dias": número de días del plazo que abre para nuestra parte, o null si no abre ninguno,
  "plazo_unidad": "habiles" o "naturales",
  "accion": "qué hay que hacer en ese plazo, p. ej. «Presentar recurso de apelación», o null",
  "senalamiento": { "fecha": "YYYY-MM-DD", "hora": "HH:MM", "que": "vista, audiencia previa, juicio…" } o null,
  "juzgado": "órgano judicial completo o null",
  "num_autos": "número de autos/procedimiento (NNNN/AAAA) o null",
  "nig": "NIG de 19 dígitos o null",
  "tipo_proc": "tipo de procedimiento o null",
  "contrario": "parte contraria o null",
  "procurador_contrario": null, "abogado_contrario": null
}
Si el documento no dice el plazo de forma expresa, pon el plazo legal habitual del recurso o trámite que corresponda y dilo en el resumen. No inventes nada que no esté.
${texto ? `\nTEXTO DEL DOCUMENTO:\n${texto.slice(0, 60_000)}` : '\nEl documento va adjunto.'}`;
}

function limpiarLectura(r: any) {
  const fecha = (v: any) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const s = (v: any, max = 300) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
  const dias = Number(r?.plazo_dias);
  const nig = s(r?.nig, 40)?.replace(/\s/g, '') || null;
  return {
    tipo: TIPOS_NOTIF.includes(r?.tipo) ? r.tipo : 'notificacion',
    titulo: s(r?.titulo) || 'Notificación',
    resumen: s(r?.resumen, 2000),
    fecha_resolucion: fecha(r?.fecha_resolucion),
    fecha_notificacion: fecha(r?.fecha_notificacion),
    plazo_dias: Number.isFinite(dias) && dias > 0 && dias < 400 ? Math.round(dias) : null,
    plazo_unidad: r?.plazo_unidad === 'naturales' ? 'naturales' : 'habiles',
    accion: s(r?.accion),
    senalamiento: r?.senalamiento && fecha(r.senalamiento.fecha) ? { fecha: fecha(r.senalamiento.fecha), hora: /^\d{1,2}:\d{2}$/.test(r.senalamiento.hora || '') ? r.senalamiento.hora : null, que: s(r.senalamiento.que, 120) } : null,
    datos: {
      juzgado: s(r?.juzgado, 200), num_autos: s(r?.num_autos, 100), nig, tipo_proc: s(r?.tipo_proc, 100),
      contrario: s(r?.contrario, 200), procurador_contrario: s(r?.procurador_contrario, 200), abogado_contrario: s(r?.abogado_contrario, 200),
    },
  };
}

// POST /api/expedientes/:id/notificaciones/leer   (multipart: archivo)
export async function leerNotificacion(req: Request, res: Response) {
  const file = (req as any).file as { originalname: string; buffer: Buffer; mimetype: string; size: number } | undefined;
  if (!file) return res.status(400).json({ success: false, error: 'Adjunta el documento.' });
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (!['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.docx', '.doc', '.txt'].includes(ext)) {
    return res.status(400).json({ success: false, error: 'Formato no admitido: sube un PDF, una imagen o un Word.' });
  }
  const tmp = path.join(os.tmpdir(), `notif-${crypto.randomBytes(8).toString('hex')}${ext}`);
  try {
    const { rows: [exp] } = await pool.query(`SELECT juzgado, num_autos, nig, tipo_proc, cliente_nombre FROM expedientes WHERE id = $1 AND organizacion_id = $2`, [req.params.id, org(req)]);
    fs.writeFileSync(tmp, file.buffer);
    let texto = '';
    try { texto = (await extractTextFromFile({ name: file.originalname, fullPath: tmp, ext, size: file.size })) || ''; } catch { texto = ''; }
    // Un PDF escaneado no trae texto: se le pasa el documento a la IA tal cual.
    const usarDocumento = texto.replace(/\s/g, '').length < 200 && EXT_MIME[ext] && file.size < 15 * 1024 * 1024;
    if (!usarDocumento && texto.replace(/\s/g, '').length < 40) {
      return res.status(422).json({ success: false, error: 'No se ha podido leer el texto del documento.' });
    }
    const crudo = await geminiJSON(promptNotificacion(usarDocumento ? null : texto, exp || {}), usarDocumento ? { mime: EXT_MIME[ext], data: file.buffer } : null);
    const lectura = limpiarLectura(crudo);
    // Vencimiento calculado aquí con los festivos del despacho (no el de la IA).
    const desde = lectura.fecha_notificacion || new Date().toISOString().slice(0, 10);
    const cfg = await configPlazos(org(req));
    const vence = lectura.plazo_dias ? calcularVencimiento(desde, lectura.plazo_dias, lectura.plazo_unidad as any, cfg) : null;
    res.json({ success: true, data: { ...lectura, vence, desde } });
  } catch (e: any) {
    res.status(e.status || 500).json({ success: false, error: e.status ? e.message : 'No se pudo leer el documento.' });
  } finally {
    fs.promises.unlink(tmp).catch(() => {});
  }
}
