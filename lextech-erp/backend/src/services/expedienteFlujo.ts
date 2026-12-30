// ── Ficha del expediente encadenada (01/12/2026) ─────────────────────────────
// Cómputo de plazos, etapas del expediente y tareas de plantilla. Lo usan la
// cronología de notificaciones (notificación → plazo → tarea → agenda), el
// cambio de etapa y el alta del expediente.
//
// AVISO (igual que en el frontend, lib/businessDays.ts): es una AYUDA para
// calcular la fecha, no un cómputo oficial. Excluye sábados, domingos,
// festivos nacionales, agosto y del 24 de diciembre al 6 de enero (art. 183
// LOPJ tras la LO 1/2025) —estos dos últimos se pueden desactivar— y los
// festivos autonómicos/locales que el despacho añada. Siempre hay que
// comprobarlo contra el calendario del órgano judicial.
import pool from '../config/database';
import { crearTarea } from '../controllers/tasksController';
import { emitirConCliente } from './motorAutomatizaciones';
import { idiomasDe } from '../utils/idiomaAviso';
import { rutaDe, tareasDeRuta, esUuid, etapasDeRuta } from './rutasExpediente';
import { TRADUCCION_CATALOGO } from './rutasCatalogo';

const iso = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;

function domingoDePascua(y: number): Date {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(y, mes - 1, dia));
}

const cacheNacionales = new Map<number, Set<string>>();
export function festivosNacionales(y: number): Set<string> {
  let s = cacheNacionales.get(y);
  if (s) return s;
  s = new Set([[0, 1], [0, 6], [4, 1], [7, 15], [9, 12], [10, 1], [11, 6], [11, 8], [11, 25]].map(([m, d]) => iso(new Date(Date.UTC(y, m, d)))));
  const vs = domingoDePascua(y); vs.setUTCDate(vs.getUTCDate() - 2);
  s.add(iso(vs));
  cacheNacionales.set(y, s);
  return s;
}

export interface ConfigPlazos { excluirAgosto: boolean; excluirNavidad: boolean; festivos: Set<string> }

export async function configPlazos(organizacionId: string): Promise<ConfigPlazos> {
  const [cfg, fest] = await Promise.all([
    pool.query(`SELECT excluir_agosto, excluir_navidad FROM org_plazos_config WHERE organizacion_id = $1`, [organizacionId]),
    pool.query(`SELECT to_char(fecha, 'YYYY-MM-DD') AS f FROM org_festivos WHERE organizacion_id = $1`, [organizacionId]),
  ]);
  return {
    excluirAgosto: cfg.rows[0]?.excluir_agosto ?? true,
    excluirNavidad: cfg.rows[0]?.excluir_navidad ?? true,
    festivos: new Set(fest.rows.map((r: any) => r.f)),
  };
}

export function esHabil(d: Date, cfg: ConfigPlazos): boolean {
  const dow = d.getUTCDay();
  if (dow === 0 || dow === 6) return false;
  const m = d.getUTCMonth(), dia = d.getUTCDate();
  if (cfg.excluirAgosto && m === 7) return false;
  if (cfg.excluirNavidad && ((m === 11 && dia >= 24) || (m === 0 && dia <= 6))) return false;
  const k = iso(d);
  return !festivosNacionales(d.getUTCFullYear()).has(k) && !cfg.festivos.has(k);
}

/**
 * Fecha en que vence un plazo que empieza a contar el día siguiente a `desde`
 * (art. 133 LEC). En días hábiles se saltan los inhábiles; en naturales se
 * cuentan todos, pero si el último cae en inhábil pasa al siguiente hábil.
 */
export function calcularVencimiento(desde: string, dias: number, unidad: 'habiles' | 'naturales', cfg: ConfigPlazos): string | null {
  const base = new Date(`${String(desde).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(base.getTime()) || !Number.isFinite(dias) || dias < 0 || dias > 3650) return null;
  const d = new Date(base);
  if (unidad === 'naturales') {
    d.setUTCDate(d.getUTCDate() + dias);
    while (!esHabil(d, cfg)) d.setUTCDate(d.getUTCDate() + 1);
    return iso(d);
  }
  let quedan = Math.round(dias);
  while (quedan > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (esHabil(d, cfg)) quedan--;
  }
  return iso(d);
}

/** Un aviso `n` días hábiles antes del vencimiento (nunca en inhábil). */
export function avisoAntes(vence: string, n: number, cfg: ConfigPlazos): string {
  const d = new Date(`${vence}T00:00:00Z`);
  let quedan = n;
  while (quedan > 0) {
    d.setUTCDate(d.getUTCDate() - 1);
    if (esHabil(d, cfg)) quedan--;
  }
  return iso(d);
}

/** Plazo habitual que se propone según lo que se ha notificado (editable). */
export const PLAZO_POR_TIPO: Record<string, { dias: number; unidad: 'habiles' | 'naturales'; accion: string } | null> = {
  cedula_emplazamiento:  { dias: 20, unidad: 'habiles', accion: 'Contestar a la demanda' },
  sentencia:             { dias: 20, unidad: 'habiles', accion: 'Recurso de apelación' },
  auto:                  { dias: 5,  unidad: 'habiles', accion: 'Recurso de reposición' },
  providencia:           { dias: 5,  unidad: 'habiles', accion: 'Recurso de reposición' },
  diligencia_ordenacion: { dias: 5,  unidad: 'habiles', accion: 'Recurso de reposición' },
  decreto:               { dias: 5,  unidad: 'habiles', accion: 'Recurso de revisión' },
  requerimiento:         { dias: 10, unidad: 'habiles', accion: 'Atender el requerimiento' },
  citacion: null, notificacion: null, exhorto: null, otro: null,
};

// ── Etapas ───────────────────────────────────────────────────────────────────
const JUDICIAL = ['Estudio y encargo', 'Demanda / contestación', 'Audiencia previa', 'Juicio', 'Sentencia', 'Recurso', 'Ejecución', 'Archivo'];
export const ETAPAS_POR_TIPO: Record<string, string[]> = {
  judicial: JUDICIAL,
  monitorio: ['Estudio y encargo', 'Petición de monitorio', 'Requerimiento de pago', 'Oposición', 'Ejecución', 'Archivo'],
  extrajudicial: ['Estudio y encargo', 'Requerimiento', 'Negociación', 'Acuerdo', 'Archivo'],
  prejudicial: ['Estudio y encargo', 'Requerimiento', 'Negociación', 'Preparar demanda', 'Archivo'],
  penal: ['Estudio y encargo', 'Instrucción', 'Fase intermedia', 'Juicio oral', 'Sentencia', 'Recurso', 'Ejecutoria', 'Archivo'],
  diligencias: ['Estudio y encargo', 'Diligencias previas', 'Fase intermedia', 'Juicio oral', 'Archivo'],
  laboral: ['Estudio y encargo', 'Papeleta de conciliación', 'Conciliación (SMAC)', 'Demanda', 'Juicio', 'Sentencia', 'Recurso', 'Ejecución', 'Archivo'],
  contencioso: ['Estudio y encargo', 'Vía administrativa', 'Recurso contencioso', 'Demanda', 'Prueba', 'Sentencia', 'Recurso', 'Archivo'],
  obligacion_hacer: ['Estudio y encargo', 'Requerimiento', 'Ejecución', 'Archivo'],
  // Medidas de apoyo (30/12/2026): antes caían en «otro». Cubren el
  // procedimiento y también el ejercicio del cargo después del auto.
  curatela: ['Estudio y encargo', 'Documentación', 'Solicitud de medidas de apoyo', 'Comparecencia y entrevista', 'Auto de medidas de apoyo',
    'Aceptación del cargo', 'Inventario', 'Seguimiento', 'Rendición de cuentas anual', 'Revisión de las medidas', 'Archivo'],
  guarda_hecho: ['Estudio y encargo', 'Documentación', 'Solicitud de autorización judicial', 'Resolución', 'Seguimiento', 'Archivo'],
  defensor_judicial: ['Estudio y encargo', 'Solicitud de nombramiento', 'Aceptación del cargo', 'Actuación del defensor', 'Rendición de cuentas', 'Archivo'],
  autorizacion_judicial: ['Estudio y encargo', 'Documentación', 'Solicitud de autorización', 'Comparecencia', 'Auto de autorización', 'Realizar el acto autorizado', 'Archivo'],
  rendicion_cuentas: ['Recopilar movimientos y justificantes', 'Preparar el informe', 'Presentar en el juzgado', 'Aprobación', 'Archivo'],
  otro: ['Estudio y encargo', 'En curso', 'En espera', 'Archivo'],
};

export async function etapasDe(organizacionId: string, tipo: string): Promise<string[]> {
  const t = ETAPAS_POR_TIPO[tipo] ? tipo : 'otro';
  const { rows } = await pool.query(
    `SELECT nombre FROM expediente_etapas WHERE organizacion_id = $1 AND tipo = $2 ORDER BY orden, nombre`, [organizacionId, t]);
  return rows.length ? rows.map((r: any) => r.nombre) : ETAPAS_POR_TIPO[t];
}

/** Etapas de un expediente concreto: las de su ruta de tramitación o, si no tiene, las de su tipo. */
export async function etapasDeExpediente(organizacionId: string, exp: { tipo?: string | null; ruta_id?: string | null }): Promise<{ etapas: string[]; ruta: { id: string; nombre: string; archivada: boolean } | null }> {
  const r = exp.ruta_id ? await etapasDeRuta(organizacionId, exp.ruta_id) : null;
  if (r) return { etapas: r.etapas, ruta: { id: r.ruta.id, nombre: r.ruta.nombre, archivada: r.ruta.archivada } };
  return { etapas: await etapasDe(organizacionId, exp.tipo || 'otro'), ruta: null };
}

export async function guardarEtapas(organizacionId: string, tipo: string, nombres: string[]): Promise<string[]> {
  const t = ETAPAS_POR_TIPO[tipo] ? tipo : 'otro';
  const limpias = [...new Set(nombres.map((n) => String(n || '').trim().slice(0, 200)).filter(Boolean))].slice(0, 40);
  if (!limpias.length) throw Object.assign(new Error('Pon al menos una etapa.'), { status: 400 });
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query(`DELETE FROM expediente_etapas WHERE organizacion_id = $1 AND tipo = $2`, [organizacionId, t]);
    await db.query(
      `INSERT INTO expediente_etapas (organizacion_id, tipo, nombre, orden)
       SELECT $1, $2, n, o FROM unnest($3::text[]) WITH ORDINALITY AS x(n, o)`, [organizacionId, t, limpias]);
    await db.query('COMMIT');
  } catch (e) { await db.query('ROLLBACK').catch(() => {}); throw e; } finally { db.release(); }
  return limpias;
}

// ── Tareas de plantilla ──────────────────────────────────────────────────────
export interface PlantillaTarea { id?: string; etapa: string | null; titulo: string; tipo_tarea: string; dias: number | null; habiles: boolean; prioridad: string }

export async function plantillasDe(organizacionId: string, tipo: string): Promise<PlantillaTarea[]> {
  const { rows } = await pool.query(
    `SELECT id, etapa, titulo, tipo_tarea, dias, habiles, prioridad FROM expediente_plantillas_tareas
      WHERE organizacion_id = $1 AND tipo = $2 ORDER BY etapa NULLS FIRST, orden`, [organizacionId, tipo]);
  return rows;
}

export async function guardarPlantillas(organizacionId: string, tipo: string, items: any[]): Promise<PlantillaTarea[]> {
  const PRIOS = ['alta', 'media', 'baja'];
  const limpias = (Array.isArray(items) ? items : []).slice(0, 100).map((it, i) => ({
    etapa: String(it?.etapa || '').trim().slice(0, 200) || null,
    titulo: String(it?.titulo || '').trim().slice(0, 300),
    tipo_tarea: String(it?.tipo_tarea || 'otro').trim().slice(0, 50) || 'otro',
    dias: it?.dias === '' || it?.dias == null ? null : Math.max(0, Math.min(3650, Math.round(Number(it.dias)) || 0)),
    habiles: it?.habiles !== false,
    prioridad: PRIOS.includes(it?.prioridad) ? it.prioridad : 'media',
    orden: i,
  })).filter((x) => x.titulo);
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query(`DELETE FROM expediente_plantillas_tareas WHERE organizacion_id = $1 AND tipo = $2`, [organizacionId, tipo]);
    for (const p of limpias) {
      await db.query(
        `INSERT INTO expediente_plantillas_tareas (organizacion_id, tipo, etapa, titulo, tipo_tarea, dias, habiles, prioridad, orden)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [organizacionId, tipo, p.etapa, p.titulo, p.tipo_tarea, p.dias, p.habiles, p.prioridad, p.orden]);
    }
    await db.query('COMMIT');
  } catch (e) { await db.query('ROLLBACK').catch(() => {}); throw e; } finally { db.release(); }
  return plantillasDe(organizacionId, tipo);
}

/**
 * Crea las tareas de plantilla de una etapa (o las «al abrir», etapa = null).
 * No repite una plantilla que ya generó tarea en este expediente, así que
 * volver a una etapa o pulsar dos veces no duplica nada.
 */
export async function aplicarPlantillas(organizacionId: string, expedienteId: string, etapa: string | null, userId: string): Promise<any[]> {
  const { rows: [exp] } = await pool.query(
    `SELECT id, tipo, cliente_id, ruta_id FROM expedientes WHERE id = $1 AND organizacion_id = $2`, [expedienteId, organizacionId]);
  if (!exp) return [];
  // Con ruta de tramitación, las tareas salen de la ruta; sin ella, de las
  // plantillas por tipo de expediente de siempre.
  const ruta = exp.ruta_id ? await rutaDe(organizacionId, exp.ruta_id) : null;
  let plantillas: any[];
  if (ruta) {
    const lista = tareasDeRuta(ruta, etapa);
    const ids = lista.map((t) => t.id).filter(esUuid);
    // También las que se generaron y luego se borraron: borrar una tarea es
    // decir «esta no», no tiene que volver.
    const ya = ids.length
      ? new Set((await pool.query(
        `SELECT plantilla_id::text AS id FROM client_tasks WHERE expediente_id = $1 AND plantilla_id = ANY($2::uuid[])
         UNION SELECT plantilla_id::text FROM expediente_tareas_generadas WHERE expediente_id = $1 AND plantilla_id = ANY($2::uuid[])`,
        [expedienteId, ids])).rows.map((r: any) => r.id))
      : new Set<string>();
    // Al cambiar de ruta no se repite una tarea que otra ruta ya creó con el mismo título.
    const titulos = new Set((await pool.query(
      `SELECT LOWER(titulo) AS t FROM client_tasks WHERE expediente_id = $1 AND plantilla_id IS NOT NULL`, [expedienteId])).rows.map((r: any) => r.t));
    plantillas = lista.filter((t) => esUuid(t.id) && !ya.has(t.id) && !titulos.has(t.titulo.toLowerCase()) && !titulos.has((TRADUCCION_CATALOGO.get(t.titulo) || "").toLowerCase()));
  } else {
    plantillas = (await pool.query(
      `SELECT p.* FROM expediente_plantillas_tareas p
        WHERE p.organizacion_id = $1 AND p.tipo = $2 AND p.etapa IS NOT DISTINCT FROM $3
          AND NOT EXISTS (SELECT 1 FROM client_tasks ct WHERE ct.expediente_id = $4 AND ct.plantilla_id = p.id)
          AND NOT EXISTS (SELECT 1 FROM expediente_tareas_generadas g WHERE g.expediente_id = $4 AND g.plantilla_id = p.id)
        ORDER BY p.orden`,
      [organizacionId, exp.tipo, etapa, expedienteId])).rows;
  }
  if (!plantillas.length) return [];
  const cfg = await configPlazos(organizacionId);
  const hoy = new Date().toISOString().slice(0, 10);
  const creadas: any[] = [];
  const ingles = (await idiomasDe([userId]).catch(() => new Map())).get(userId) === 'en';
  // Las rutas de serie se guardan en español: quien usa Dominica en inglés recibe las tareas en inglés.
  const tr = (s: string) => (ingles ? TRADUCCION_CATALOGO.get(s) || s : s);
  for (const p of plantillas) {
    // Bloqueo por (expediente, plantilla) para que dos cambios de etapa a la
    // vez no creen la misma tarea dos veces.
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      await db.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`plantilla:${expedienteId}:${p.id}`]);
      const ya = await db.query(
        `SELECT 1 FROM client_tasks WHERE expediente_id = $1 AND plantilla_id = $2
         UNION ALL SELECT 1 FROM expediente_tareas_generadas WHERE expediente_id = $1 AND plantilla_id = $2`, [expedienteId, p.id]);
      if (ya.rows.length) { await db.query('COMMIT'); continue; }
      const plazo = p.dias == null ? null : calcularVencimiento(hoy, p.dias, p.habiles ? 'habiles' : 'naturales', cfg);
      const t = await crearTarea(organizacionId, userId, {
        titulo: tr(p.titulo), tipo: p.tipo_tarea, prioridad: p.prioridad, plazo, expediente_id: expedienteId,
        etapa: null, descripcion: etapa ? (ingles ? `Task for the «${tr(etapa)}» stage` : `Tarea de la etapa «${etapa}»`) : null,
      });
      await pool.query(`UPDATE client_tasks SET plantilla_id = $1 WHERE id = $2`, [p.id, t.id]);
      await pool.query(
        `INSERT INTO expediente_tareas_generadas (expediente_id, plantilla_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [expedienteId, p.id]).catch((e) => console.warn('tareas generadas:', e?.message));
      creadas.push(t);
      await db.query('COMMIT');
    } catch (e: any) {
      await db.query('ROLLBACK').catch(() => {});
      console.error('aplicarPlantillas:', e?.message || e);
    } finally { db.release(); }
  }
  return creadas;
}

/** Cambia la etapa, crea sus tareas de plantilla y avisa a las automatizaciones. */
export async function cambiarEtapa(organizacionId: string, expedienteId: string, etapa: string | null, userId: string) {
  const nueva = etapa ? String(etapa).trim().slice(0, 200) || null : null;
  const { rows } = await pool.query(
    `WITH antes AS (SELECT etapa FROM expedientes WHERE id = $1 AND organizacion_id = $2 FOR UPDATE)
     UPDATE expedientes e SET etapa = $3, updated_at = NOW() FROM antes
      WHERE e.id = $1 AND e.organizacion_id = $2
     RETURNING e.id, e.tipo, e.anio, e.num_exp, e.descripcion, e.cliente_id, antes.etapa AS anterior`,
    [expedienteId, organizacionId, nueva]);
  if (!rows.length) return null;
  const exp = rows[0];
  const cambio = (exp.anterior || null) !== nueva;
  const tareas = cambio && nueva ? await aplicarPlantillas(organizacionId, expedienteId, nueva, userId) : [];
  if (cambio && nueva) {
    emitirConCliente(organizacionId, 'expediente.etapa', {
      expediente: { id: exp.id, ref: `${exp.anio}/${exp.num_exp}`, descripcion: exp.descripcion || '', tipo: exp.tipo, etapa: nueva, etapa_anterior: exp.anterior || '' },
    }, { clienteId: exp.cliente_id, expedienteId: exp.id }, userId);
  }
  return { etapa: nueva, anterior: exp.anterior || null, tareas };
}

/**
 * Pone (o quita) la ruta de tramitación de un expediente y lo deja en la etapa
 * indicada (si no se indica: la etapa actual si existe en la ruta, si no la
 * primera). Con `tareasIniciales` crea además las tareas «al abrir» de la ruta.
 * Bloquea la fila: dos personas eligiendo ruta a la vez no se pisan a medias.
 */
export async function asignarRuta(organizacionId: string, expedienteId: string, rutaId: string | null, userId: string,
  opts: { etapa?: string | null; tareasIniciales?: boolean; mantenerEtapa?: boolean } = {}) {
  const ruta = rutaId ? await rutaDe(organizacionId, rutaId) : null;
  if (rutaId && (!ruta || ruta.archivada)) throw Object.assign(new Error('Esa ruta no existe o se ha archivado. Recarga y elige otra.'), { status: 409 });
  const db = await pool.connect();
  let anterior: { ruta_id: string | null; etapa: string | null; tipo: string | null };
  let destino: string | null;
  try {
    await db.query('BEGIN');
    const { rows } = await db.query(`SELECT ruta_id, etapa, tipo FROM expedientes WHERE id = $1 AND organizacion_id = $2 FOR UPDATE`, [expedienteId, organizacionId]);
    if (!rows.length) { await db.query('ROLLBACK'); return null; }
    anterior = rows[0];
    const nombres = ruta ? ruta.etapas.map((e) => e.nombre) : [];
    const buscar = (n: string | null | undefined) => (n ? nombres.find((x) => x.toLowerCase() === String(n).trim().toLowerCase()) || null : null);
    if (!ruta || opts.mantenerEtapa) destino = anterior.etapa;
    else if (opts.etapa !== undefined) {
      destino = opts.etapa == null ? null : buscar(opts.etapa);
      if (opts.etapa != null && !destino) throw Object.assign(new Error('Esa etapa no está en la ruta elegida.'), { status: 400 });
    } else destino = buscar(anterior.etapa) || nombres[0] || null;
    await db.query(`UPDATE expedientes SET ruta_id = $3, updated_at = NOW() WHERE id = $1 AND organizacion_id = $2`, [expedienteId, organizacionId, ruta?.id || null]);
    await db.query('COMMIT');
  } catch (e) { await db.query('ROLLBACK').catch(() => {}); throw e; } finally { db.release(); }
  const tareas: any[] = [];
  if (ruta && opts.tareasIniciales) tareas.push(...await aplicarPlantillas(organizacionId, expedienteId, null, userId));
  // El cambio de etapa va por el camino de siempre: crea las tareas de la
  // etapa y avisa a las automatizaciones «cambia de etapa».
  const cambio = (anterior.etapa || null) !== (destino || null) ? await cambiarEtapa(organizacionId, expedienteId, destino, userId) : null;
  if (cambio?.tareas) tareas.push(...cambio.tareas);
  const { etapas } = await etapasDeExpediente(organizacionId, { ruta_id: ruta?.id || null, tipo: anterior.tipo });
  return { ruta: ruta ? { id: ruta.id, nombre: ruta.nombre, archivada: false } : null, etapa: destino, etapas, tareas };
}
