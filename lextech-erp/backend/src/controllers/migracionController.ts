import { Response } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import AdmZip = require('adm-zip');
import pool from '../config/database';
import { resolveNextInternalNumber } from './entities';
import { logActivityForReq, resolveUserName } from './activityController';
import { rutaNuevoAdjunto, tramitarAdjuntosImportados, performDeleteFile } from './filesController';

// ─────────────────────────────────────────────────────────────────────────
// Migración desde otro programa (11/12/2026). Primer origen: MN Program.
//
// Recibe un paquete .zip con manifest.json + los archivos, ya preparado por
// el exportador (que lee la copia de la base de datos de MN). Aquí no se sabe
// nada de las tablas de MN: el manifiesto viene ya en «forma Dominica» y cada
// registro trae su origen (tabla, clave y la fila original completa), que se
// guarda en migracion_items para poder rastrear de dónde salió cada cosa.
//
// Reglas:
//  - Todo en UNA transacción: o entra el paquete entero o no entra nada.
//  - ?simular=1 hace lo mismo y deshace al final: dice qué crearía y qué choca.
//  - No se pisa nada que ya exista: un cliente con el mismo NIF o un
//    expediente con la misma referencia detienen la importación (salvo
//    usarExistentes=1 para clientes: entonces se enlaza al que ya hay, sin
//    tocarlo). Los procuradores/abogados del directorio sí se reutilizan si ya
//    están (mismo nº de colegiado o mismo nombre).
//  - No se disparan automatizaciones, plantillas de tareas ni documentos base:
//    son datos antiguos (no se avisa a nadie de un «expediente nuevo»).
//  - Números: los expedientes y clientes reciben el siguiente número del
//    despacho (orden de entrada en Dominica); el número antiguo queda en la
//    referencia y en el origen.
//  - Deshacer: borra exactamente lo que creó el lote (si después se ha
//    añadido algo a esos clientes/expedientes, avisa y pide confirmación).
// ─────────────────────────────────────────────────────────────────────────

type Origen = { tabla?: string; clave?: string; datos?: any } | undefined;

const MIME: Record<string, string> = {
  '.pdf': 'application/pdf', '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.tif': 'image/tiff', '.tiff': 'image/tiff',
  '.txt': 'text/plain', '.rtf': 'application/rtf', '.eml': 'message/rfc822', '.msg': 'application/vnd.ms-outlook',
  '.odt': 'application/vnd.oasis.opendocument.text', '.zip': 'application/zip',
};

const ENTIDAD_CAMPOS = [
  'first_name', 'last_name', 'commercial_name', 'nif_cif', 'document_type', 'email', 'phone_1', 'phone_2', 'phone_3',
  'phone_mobile', 'phone_fax', 'website', 'address_street', 'address_cp', 'address_town', 'address_province',
  'address_country', 'birth_date', 'nationality', 'legal_nature', 'gender', 'date_alta', 'lopd', 'iban', 'bic',
  'referencia_cliente',
] as const;

const PROF_CAMPOS = [
  'first_name', 'last_name', 'colegio', 'num_colegiado', 'despacho', 'email', 'phone_1', 'phone_2', 'mobile', 'fax',
  'address_street', 'address_cp', 'address_town', 'address_province', 'address_country', 'nif_cif', 'website', 'notes',
] as const;

const EXP_CAMPOS = [
  'ref_propia', 'ref_expediente', 'descripcion', 'tipo', 'contrario', 'procurador', 'juzgado', 'tipo_proc', 'num_autos',
  'nig', 'estado', 'observaciones', 'fecha_inicio', 'fecha_cierre', 'etapa', 'tipos_asunto', 'abogado_propio',
  'procurador_contrario', 'abogado_contrario', 'cuantia_principal', 'persona_contacto',
] as const;

const txt = (v: any, max = 100000): string | null => {
  const s = String(v ?? '').trim();
  return s ? s.slice(0, max) : null;
};
const fecha = (v: any): string | null => {
  const s = String(v ?? '').trim();
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s : null;
};
const nifNorm = (v: any) => String(v ?? '').toUpperCase().replace(/[\s.-]/g, '');
const nombreNorm = (v: any) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();

function reqUserName(req: any): string {
  const c = req.auth?.sessionClaims;
  if (!c) return req.auth?.userId || 'Sistema';
  return c.name || c.full_name
    || [c.first_name, c.last_name].filter(Boolean).join(' ')
    || c.email || req.auth?.userId || 'Sistema';
}

class Conflicto extends Error {}

/** Siguiente número de expediente del despacho para ese año (misma regla que el alta normal). */
async function siguienteNumExpediente(db: any, org: string, anio: number): Promise<number> {
  const cfgR = await db.query(
    `SELECT min_num, auto_fill, override_next FROM expediente_counter_config_org WHERE organizacion_id = $1 AND anio = $2`, [org, anio]);
  const cfg = cfgR.rows[0] || {};
  const minNum: number = cfg.min_num ?? 1;
  if (cfg.override_next != null) {
    const libre = await db.query(`SELECT 1 FROM expedientes WHERE organizacion_id = $1 AND anio = $2 AND num_exp = $3`, [org, anio, cfg.override_next]);
    await db.query(`UPDATE expediente_counter_config_org SET override_next = NULL WHERE organizacion_id = $1 AND anio = $2`, [org, anio]);
    if (!libre.rows.length) return cfg.override_next;
  }
  if (cfg.auto_fill !== false) {
    const r = await db.query(
      `WITH bounds AS (SELECT GREATEST(COALESCE(MAX(num_exp), 0), $2 - 1) + 1 AS top_n FROM expedientes WHERE anio = $1 AND organizacion_id = $3),
            seq AS (SELECT generate_series($2, (SELECT top_n FROM bounds)) AS n)
       SELECT MIN(s.n) AS next FROM seq s WHERE s.n NOT IN (SELECT num_exp FROM expedientes WHERE anio = $1 AND organizacion_id = $3)`,
      [anio, minNum, org]);
    return r.rows[0]?.next ?? minNum;
  }
  const r = await db.query(
    `SELECT GREATEST(COALESCE(MAX(num_exp), 0), $2 - 1) + 1 AS next FROM expedientes WHERE anio = $1 AND organizacion_id = $3`, [anio, minNum, org]);
  return r.rows[0]?.next ?? minNum;
}

/** Lee y valida el paquete. Devuelve el manifiesto y un lector de archivos del zip. */
function abrirPaquete(buffer: Buffer) {
  let zip: AdmZip;
  try { zip = new AdmZip(buffer); } catch { throw new Conflicto('El paquete no es un .zip válido.'); }
  const entrada = zip.getEntry('manifest.json');
  if (!entrada) throw new Conflicto('Al paquete le falta manifest.json.');
  let m: any;
  try { m = JSON.parse(entrada.getData().toString('utf8')); } catch { throw new Conflicto('manifest.json no se puede leer.'); }
  if (m?.formato !== 'vantia-migracion' || m?.version !== 1) throw new Conflicto('El paquete no es de un formato de migración que Dominica conozca.');
  for (const k of ['clientes', 'profesionales', 'expedientes', 'archivos', 'actuaciones', 'apuntes', 'facturas', 'correos']) {
    if (m[k] == null) m[k] = [];
    if (!Array.isArray(m[k])) throw new Conflicto(`manifest.json: «${k}» debe ser una lista.`);
  }
  const leer = (ruta: string): Buffer => {
    const e = zip.getEntry(ruta);
    if (!e || e.isDirectory) throw new Conflicto(`Falta en el paquete el archivo «${ruta}».`);
    return e.getData();
  };
  return { m, leer };
}

async function importar(req: any, buffer: Buffer, simular: boolean, usarExistentes: boolean) {
  const org: string = req.organizacionId;
  const userId: string = req.auth?.userId || 'SYSTEM';
  const userName = (userId !== 'SYSTEM' ? await resolveUserName(userId).catch(() => null) : null) || reqUserName(req);
  const { m, leer } = abrirPaquete(buffer);

  const avisos: string[] = [];
  const resumen: Record<string, number> = {
    clientes_creados: 0, clientes_existentes: 0, profesionales_creados: 0, profesionales_existentes: 0,
    expedientes: 0, clientes_vinculados: 0, actuaciones: 0, apuntes: 0, facturas: 0, archivos: 0,
    correos: 0, adjuntos_de_correo_sin_archivo: 0, notas: 0,
  };
  const items: { tabla: string; id: string; origen: Origen }[] = [];
  const escritos: string[] = []; // archivos ya escritos en disco (para limpiarlos si se deshace)
  const archivosPorDueno = new Map<string, any[]>();
  const creados = { clientes: [] as { id: string; nombre: string }[], expedientes: [] as { id: string; ref: string }[] };

  const cliId = new Map<string, string>();
  const cliNombre = new Map<string, string>();
  const profId = new Map<string, { id: string; nombre: string }>();
  const expInfo = new Map<string, { id: string; ref: string; cliente_id: string | null; cliente_nombre: string | null; juzgado: string | null; num_autos: string | null }>();
  const archivoId = new Map<string, { id: string; dueno: string; nombre: string; tamano: number; mimetype: string }>();

  const db = await pool.connect();
  let loteId = '';
  try {
    await db.query('BEGIN');
    await db.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`entities-numero:${org}`]);

    const lote = await db.query(
      `INSERT INTO migracion_lotes (organizacion_id, origen, descripcion, estado, created_by, created_by_nombre)
       VALUES ($1, $2, $3, 'en_curso', $4, $5) RETURNING id`,
      [org, txt(m.origen?.programa, 60) || 'Desconocido', txt(m.descripcion, 2000), userId, userName]);
    loteId = lote.rows[0].id;
    const programa = txt(m.origen?.programa, 60) || 'otro programa';

    // ── 1. Clientes ────────────────────────────────────────────────────
    for (const c of m.clientes) {
      const d = c?.datos || {};
      if (!txt(c?.ref)) throw new Conflicto('Hay un cliente sin «ref» en el manifiesto.');
      if (!txt(d.first_name)) throw new Conflicto(`El cliente ${c.ref} no tiene nombre.`);
      const nif = nifNorm(d.nif_cif);
      const nombre = [d.first_name, d.last_name].filter(Boolean).join(' ').trim();
      // Sin NIF (18/12/2026): en otros programas hay familiares, personas
      // mayores o con discapacidad sin NIF anotado. Antes se rechazaba el
      // paquete entero; ahora se buscan por nombre completo entre los que
      // tampoco tienen NIF y, si no están, se crean avisando de completarlo.
      const ya = nif
        ? await db.query(
          `SELECT id, internal_number, TRIM(first_name || COALESCE(' ' || last_name, '')) AS nombre FROM entities
            WHERE organizacion_id = $1 AND UPPER(REGEXP_REPLACE(COALESCE(nif_cif, ''), '[\\s.-]', '', 'g')) = $2 LIMIT 1`, [org, nif])
        : await db.query(
          `SELECT id, internal_number, TRIM(first_name || COALESCE(' ' || last_name, '')) AS nombre FROM entities
            WHERE organizacion_id = $1 AND COALESCE(TRIM(nif_cif), '') = ''
              AND UPPER(unaccent(REGEXP_REPLACE(TRIM(first_name || COALESCE(' ' || last_name, '')), '\\s+', ' ', 'g'))) = UPPER(unaccent(REGEXP_REPLACE($2, '\\s+', ' ', 'g'))) LIMIT 1`, [org, nombre]);
      if (!nif) avisos.push(`El cliente «${nombre}» no tiene NIF: complétalo en su ficha.`);
      if (ya.rows.length) {
        if (!usarExistentes) throw new Conflicto(nif
          ? `Ya existe en Dominica el cliente «${ya.rows[0].nombre}» (nº ${ya.rows[0].internal_number ?? '—'}) con el NIF ${d.nif_cif}. No se ha importado nada.`
          : `Ya existe en Dominica el cliente «${ya.rows[0].nombre}» (nº ${ya.rows[0].internal_number ?? '—'}), sin NIF y con el mismo nombre. No se ha importado nada.`);
        cliId.set(c.ref, ya.rows[0].id); cliNombre.set(c.ref, ya.rows[0].nombre);
        resumen.clientes_existentes++;
        avisos.push(`El cliente «${ya.rows[0].nombre}» ya existía: se ha enlazado sin cambiar su ficha.`);
        continue;
      }
      const numero = await resolveNextInternalNumber(db, org);
      const cols = ENTIDAD_CAMPOS.filter((k) => d[k] != null && String(d[k]).trim() !== '');
      const vals = cols.map((k) => (k === 'birth_date' || k === 'date_alta') ? fecha(d[k]) : txt(d[k], 300));
      const r = await db.query(
        `INSERT INTO entities (type, client_status, ${cols.join(', ')}, created_by, organizacion_id, internal_number)
         VALUES ('CLIENTE', 'Alta', ${cols.map((_, i) => `$${i + 1}`).join(', ')}${cols.length ? ',' : ''} $${cols.length + 1}, $${cols.length + 2}, $${cols.length + 3})
         RETURNING id`,
        [...vals, userName, org, numero]);
      const id = r.rows[0].id;
      cliId.set(c.ref, id); cliNombre.set(c.ref, nombre);
      items.push({ tabla: 'entities', id, origen: c.origen });
      creados.clientes.push({ id, nombre });
      resumen.clientes_creados++;
      for (const n of Array.isArray(c.notas) ? c.notas : []) {
        if (!txt(n?.texto)) continue;
        const rn = await db.query(
          `INSERT INTO notes (client_id, content, category, priority, created_by, created_at, updated_at)
           VALUES ($1, $2, 'general', 'normal', $3, COALESCE($4::timestamptz, NOW()), NOW()) RETURNING id`,
          [id, txt(n.texto), userName, n.fecha || null]);
        items.push({ tabla: 'notes', id: rn.rows[0].id, origen: n.origen });
        resumen.notas++;
      }
    }

    // ── 2. Procuradores / abogados del directorio ──────────────────────
    for (const p of m.profesionales) {
      const d = p?.datos || {};
      const tipo = String(d.tipo || '').toUpperCase();
      if (!['PROCURADOR', 'ABOGADO'].includes(tipo)) throw new Conflicto(`Profesional ${p?.ref}: tipo «${d.tipo}» no válido.`);
      if (!txt(d.first_name)) throw new Conflicto(`Profesional ${p?.ref}: sin nombre.`);
      const nombre = [d.first_name, d.last_name].filter(Boolean).join(' ').trim();
      const ya = await db.query(
        `SELECT id, TRIM(first_name || COALESCE(' ' || last_name, '')) AS nombre FROM directorio_profesionales
          WHERE organizacion_id = $1 AND tipo = $2 AND deleted_at IS NULL
            AND ( ($3::text IS NOT NULL AND TRIM(COALESCE(num_colegiado, '')) = $3 AND $3 <> '')
               OR UPPER(unaccent(TRIM(first_name || COALESCE(' ' || last_name, '')))) = $4 )
          LIMIT 1`, [org, tipo, txt(d.num_colegiado), nombreNorm(nombre)]);
      if (ya.rows.length) {
        profId.set(p.ref, { id: ya.rows[0].id, nombre: ya.rows[0].nombre });
        resumen.profesionales_existentes++;
        avisos.push(`${tipo === 'PROCURADOR' ? 'El procurador' : 'El abogado'} «${ya.rows[0].nombre}» ya estaba en el directorio: se ha usado ese.`);
        continue;
      }
      const cols = PROF_CAMPOS.filter((k) => d[k] != null && String(d[k]).trim() !== '');
      const r = await db.query(
        `INSERT INTO directorio_profesionales (tipo, ${cols.join(', ')}, estado, origen, extra, created_by, organizacion_id)
         VALUES ($1, ${cols.map((_, i) => `$${i + 2}`).join(', ')}${cols.length ? ',' : ''} 'Alta', $${cols.length + 2}, $${cols.length + 3}::jsonb, $${cols.length + 4}, $${cols.length + 5})
         RETURNING id`,
        [tipo, ...cols.map((k) => txt(d[k], 300)), programa, JSON.stringify(d.extra || {}), userName, org]);
      profId.set(p.ref, { id: r.rows[0].id, nombre });
      items.push({ tabla: 'directorio_profesionales', id: r.rows[0].id, origen: p.origen });
      resumen.profesionales_creados++;
    }

    // ── 3. Expedientes ─────────────────────────────────────────────────
    for (const e of m.expedientes) {
      const d = e?.datos || {};
      if (!txt(e?.ref)) throw new Conflicto('Hay un expediente sin «ref» en el manifiesto.');
      const clienteId = e.cliente_ref ? cliId.get(e.cliente_ref) : null;
      if (e.cliente_ref && !clienteId) throw new Conflicto(`El expediente ${e.ref} apunta a un cliente que no está en el paquete (${e.cliente_ref}).`);
      if (txt(d.ref_propia)) {
        const ya = await db.query(
          `SELECT anio, num_exp FROM expedientes WHERE organizacion_id = $1 AND LOWER(TRIM(ref_propia)) = LOWER(TRIM($2)) LIMIT 1`, [org, d.ref_propia]);
        if (ya.rows.length) throw new Conflicto(`Ya existe el expediente ${ya.rows[0].anio}/${ya.rows[0].num_exp} con la referencia «${d.ref_propia}». No se ha importado nada.`);
      }
      const anio = Number(d.anio) > 1900 ? Number(d.anio) : new Date().getFullYear();
      await db.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`expedientes-numero:${org}:${anio}`]);
      const num = await siguienteNumExpediente(db, org, anio);
      const datos: Record<string, any> = { ...d };
      if (e.procurador_ref) {
        const p = profId.get(e.procurador_ref);
        if (!p) throw new Conflicto(`El expediente ${e.ref} apunta a un procurador que no está en el paquete.`);
        datos.procurador = p.nombre;
      }
      if (datos.estado && !['abierto', 'cerrado', 'suspendido', 'archivado'].includes(datos.estado)) {
        avisos.push(`Expediente ${e.ref}: estado «${datos.estado}» desconocido, se deja «abierto».`);
        datos.estado = 'abierto';
      }
      const cols = EXP_CAMPOS.filter((k) => datos[k] != null && String(datos[k]).trim() !== '');
      const vals = cols.map((k) => (k.startsWith('fecha_') ? fecha(datos[k]) : k === 'cuantia_principal' ? Number(datos[k]) : txt(datos[k])));
      const clienteNombre = clienteId ? cliNombre.get(e.cliente_ref) || null : txt(d.cliente_nombre);
      const r = await db.query(
        `INSERT INTO expedientes (anio, num_exp, cliente_id, cliente_nombre, ${cols.join(', ')}, created_by, organizacion_id)
         VALUES ($1, $2, $3, $4, ${cols.map((_, i) => `$${i + 5}`).join(', ')}${cols.length ? ',' : ''} $${cols.length + 5}, $${cols.length + 6})
         RETURNING id, anio, num_exp, juzgado, num_autos`,
        [anio, num, clienteId, clienteNombre, ...vals, userName, org]);
      const fila = r.rows[0];
      const ref = `${fila.anio}/${fila.num_exp}`;
      expInfo.set(e.ref, { id: fila.id, ref, cliente_id: clienteId, cliente_nombre: clienteNombre, juzgado: fila.juzgado, num_autos: fila.num_autos });
      items.push({ tabla: 'expedientes', id: fila.id, origen: e.origen });
      creados.expedientes.push({ id: fila.id, ref });
      resumen.expedientes++;
      for (const v of Array.isArray(e.vinculados) ? e.vinculados : []) {
        const vid = cliId.get(v?.cliente_ref);
        if (!vid) throw new Conflicto(`El expediente ${e.ref} vincula a un cliente que no está en el paquete (${v?.cliente_ref}).`);
        if (vid === clienteId) continue;
        await db.query(
          `INSERT INTO expediente_clientes (expediente_id, cliente_id, rol, created_by) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
          [fila.id, vid, txt(v.rol, 80), userName]);
        items.push({ tabla: 'expediente_clientes', id: `${fila.id}:${vid}`, origen: v.origen });
        resumen.clientes_vinculados++;
      }
    }

    const expDe = (ref: any, que: string) => {
      const x = expInfo.get(ref);
      if (!x) throw new Conflicto(`${que} apunta a un expediente que no está en el paquete (${ref}).`);
      return x;
    };

    // ── 4. Archivos (adjuntos de expediente o de cliente) ──────────────
    for (const a of m.archivos) {
      if (!txt(a?.ref) || !txt(a?.ruta)) throw new Conflicto('Hay un archivo sin «ref» o sin «ruta» en el manifiesto.');
      const dueno = a.expediente_ref ? expDe(a.expediente_ref, `El archivo «${a.nombre}»`).id : cliId.get(a.cliente_ref);
      if (!dueno) throw new Conflicto(`El archivo «${a.nombre}» no tiene expediente ni cliente del paquete.`);
      const contenido = leer(a.ruta);
      const nombre = txt(a.nombre, 300) || path.basename(a.ruta);
      const ext = path.extname(nombre).toLowerCase();
      const stored = `${crypto.randomUUID()}${ext}`;
      const destino = rutaNuevoAdjunto(dueno, stored);
      fs.writeFileSync(destino, contenido);
      escritos.push(destino);
      const mimetype = MIME[ext] || 'application/octet-stream';
      const r = await db.query(
        `INSERT INTO client_files (client_id, original_name, stored_name, mimetype, size_bytes, created_by, document_name, attachment_type, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9::timestamptz, NOW()), COALESCE($9::timestamptz, NOW())) RETURNING *`,
        [dueno, nombre, stored, mimetype, contenido.length, userId, txt(a.document_name, 300), txt(a.tipo_adjunto, 100) || 'Sin clasificar', a.fecha || null]);
      archivoId.set(a.ref, { id: r.rows[0].id, dueno, nombre, tamano: contenido.length, mimetype });
      if (!archivosPorDueno.has(dueno)) archivosPorDueno.set(dueno, []);
      archivosPorDueno.get(dueno)!.push(r.rows[0]);
      items.push({ tabla: 'client_files', id: r.rows[0].id, origen: a.origen });
      resumen.archivos++;
    }

    // ── 5. Actuaciones, tareas y plazos ────────────────────────────────
    for (const t of m.actuaciones) {
      const x = expDe(t?.expediente_ref, `La actuación «${t?.titulo}»`);
      if (!txt(t.titulo)) throw new Conflicto(`Una actuación de ${t.expediente_ref} no tiene título.`);
      const estado = ['pendiente', 'urgente', 'completada'].includes(t.estado) ? t.estado : 'completada';
      const r = await db.query(
        `INSERT INTO client_tasks
           (client_id, client_name, titulo, descripcion, plazo, estado, prioridad, expediente, expediente_id, tipo,
            juzgado, num_proc, importe, horas, notas, created_by, user_id, organizacion_id, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18, COALESCE($19::timestamptz, NOW()), NOW())
         RETURNING id`,
        [x.cliente_id, x.cliente_nombre, txt(t.titulo, 2000), txt(t.descripcion), fecha(t.fecha), estado,
         ['alta', 'media', 'baja'].includes(t.prioridad) ? t.prioridad : 'media', x.ref, x.id, txt(t.tipo, 50) || 'actuacion',
         x.juzgado, x.num_autos, t.importe != null ? Number(t.importe) : null, t.horas != null ? Number(t.horas) : null,
         txt(t.notas), userName, estado === 'completada' ? null : userId, org, t.creado || t.fecha || null]);
      items.push({ tabla: 'client_tasks', id: r.rows[0].id, origen: t.origen });
      resumen.actuaciones++;
    }

    // ── 6. Facturas ────────────────────────────────────────────────────
    const facturaId = new Map<string, string>();
    for (const f of m.facturas) {
      const x = f.expediente_ref ? expDe(f.expediente_ref, `La factura ${f.serie}/${f.num}`) : null;
      const clienteId = f.cliente_ref ? cliId.get(f.cliente_ref) : x?.cliente_id;
      if (!clienteId) throw new Conflicto(`La factura ${f.serie}/${f.num} no tiene cliente del paquete.`);
      if (!txt(f.num) || f.total == null) throw new Conflicto('Hay una factura sin número o sin total.');
      const serie = txt(f.serie, 30) || 'HON';
      const ya = await db.query(
        `SELECT 1 FROM facturacion_facturas WHERE organizacion_id = $1 AND LOWER(num) = LOWER($2) AND LOWER(COALESCE(serie, '')) = LOWER($3) LIMIT 1`,
        [org, f.num, serie]);
      if (ya.rows.length) throw new Conflicto(`Ya existe en Facturación la factura ${serie} ${f.num}. No se ha importado nada.`);
      const r = await db.query(
        `INSERT INTO facturacion_facturas
           (user_id, created_by, num, contacto, fecha, vencimiento, total, estado, area, responsable, forma_pago, serie, tipo_cliente,
            client_id, expediente_id, concepto, notas, base_unitaria, cantidad, descuento_pct, iva_pct, irpf_pct, organizacion_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23) RETURNING id`,
        [userId, userName, txt(f.num, 100), txt(f.contacto, 300) || cliNombre.get(f.cliente_ref) || x?.cliente_nombre || '—',
         fecha(f.fecha), fecha(f.vencimiento), Number(f.total),
         ['pendiente', 'enviada', 'vencida', 'cobrada'].includes(f.estado) ? f.estado : 'pendiente',
         txt(f.area, 30) || 'procesal', txt(f.responsable, 200), txt(f.forma_pago, 30) || 'transferencia', serie,
         txt(f.tipo_cliente, 30) || 'particular', clienteId, x?.id || null, txt(f.concepto, 300), txt(f.notas),
         f.base != null ? Number(f.base) : null, f.cantidad != null ? Number(f.cantidad) : 1, Number(f.descuento_pct || 0),
         f.iva_pct != null ? Number(f.iva_pct) : null, f.irpf_pct != null ? Number(f.irpf_pct) : null, org]);
      if (txt(f.ref)) facturaId.set(f.ref, r.rows[0].id);
      items.push({ tabla: 'facturacion_facturas', id: r.rows[0].id, origen: f.origen });
      resumen.facturas++;
    }

    // ── 7. Apuntes económicos ──────────────────────────────────────────
    for (const a of m.apuntes) {
      // Sin expediente pero con cliente: a la cuenta general del cliente
      // (21/12/2026). MN Program lleva la cuenta por cliente: antes se copiaba
      // en cada expediente suyo y contaba varias veces.
      if (!a?.expediente_ref && a?.cliente_ref) {
        const cid = cliId.get(a.cliente_ref);
        if (!cid) throw new Conflicto(`El apunte «${a?.concepto}» es de un cliente que no está en el paquete.`);
        const categoria = ['provision', 'gasto', 'honorario', 'otro'].includes(a.categoria) ? a.categoria : 'otro';
        const tipo = categoria === 'provision' ? 'abono' : (a.tipo === 'abono' ? 'abono' : 'cargo');
        const fid = a.factura_ref ? facturaId.get(a.factura_ref) : null;
        const r = await db.query(
          `INSERT INTO cliente_apuntes (organizacion_id, cliente_id, concepto, categoria, tipo, importe, fecha, notas, factura_id, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
          [org, cid, txt(a.concepto, 300) || '—', categoria, tipo, Number(a.importe || 0), fecha(a.fecha) || new Date().toISOString().slice(0, 10),
           txt(a.notas), fid || null, userName]);
        items.push({ tabla: 'cliente_apuntes', id: r.rows[0].id, origen: a.origen });
        resumen.apuntes++;
        continue;
      }
      const x = expDe(a?.expediente_ref, `El apunte «${a?.concepto}»`);
      const categoria = ['provision', 'gasto', 'honorario', 'otro'].includes(a.categoria) ? a.categoria : 'otro';
      const tipo = categoria === 'provision' ? 'abono' : (a.tipo === 'abono' ? 'abono' : 'cargo');
      const fid = a.factura_ref ? facturaId.get(a.factura_ref) : null;
      if (a.factura_ref && !fid) throw new Conflicto(`El apunte «${a.concepto}» apunta a una factura que no está en el paquete.`);
      const r = await db.query(
        `INSERT INTO expediente_apuntes (expediente_id, concepto, tipo, importe, fecha, notas, created_by, categoria, factura_id, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, NOW(), NOW()) RETURNING id`,
        [x.id, txt(a.concepto, 300) || '—', tipo, Number(a.importe || 0), fecha(a.fecha) || new Date().toISOString().slice(0, 10),
         txt(a.notas), userName, categoria, fid || null]);
      items.push({ tabla: 'expediente_apuntes', id: r.rows[0].id, origen: a.origen });
      resumen.apuntes++;
    }

    // ── 8. Correos ─────────────────────────────────────────────────────
    for (const c of m.correos) {
      const x = c.expediente_ref ? expDe(c.expediente_ref, `El correo «${c.asunto}»`) : null;
      const clienteId = !x && c.cliente_ref ? cliId.get(c.cliente_ref) : null;
      if (!x && !clienteId) throw new Conflicto(`El correo «${c.asunto}» no tiene expediente ni cliente del paquete.`);
      const adjuntos = (Array.isArray(c.adjuntos) ? c.adjuntos : []).map((a: any) => {
        const f = a?.archivo_ref ? archivoId.get(a.archivo_ref) : null;
        if (a?.archivo_ref && !f) throw new Conflicto(`El correo «${c.asunto}» apunta a un archivo que no está en el paquete.`);
        if (!f) resumen.adjuntos_de_correo_sin_archivo++;
        return f
          ? { nombre: txt(a.nombre, 300) || f.nombre, file_id: f.id, propietario_id: f.dueno, tamano: f.tamano, mimetype: f.mimetype, disponible: true }
          : { nombre: txt(a.nombre, 300) || 'adjunto', file_id: null, propietario_id: null, disponible: false, nota: txt(a.nota, 500) };
      });
      const r = await db.query(
        `INSERT INTO correos_adjuntos
           (organizacion_id, cliente_id, expediente_id, direccion, de, para, cc, cco, asunto, fecha, cuerpo_html, cuerpo_texto,
            message_id, adjuntos, origen, origen_ref, created_by, created_by_nombre)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16::jsonb,$17,$18) RETURNING id`,
        [org, clienteId, x?.id || null, ['recibido', 'enviado', 'otro'].includes(c.direccion) ? c.direccion : 'recibido',
         txt(c.de), txt(c.para), txt(c.cc), txt(c.cco), txt(c.asunto), c.fecha || null, txt(c.cuerpo_html), txt(c.cuerpo_texto),
         txt(c.message_id, 1000), JSON.stringify(adjuntos), programa === 'MN Program' ? 'mn' : 'migracion',
         JSON.stringify({ lote: loteId, tabla: c.origen?.tabla, clave: c.origen?.clave }), userId, userName]);
      items.push({ tabla: 'correos_adjuntos', id: r.rows[0].id, origen: c.origen });
      resumen.correos++;
    }

    // ── Rastro: qué se creó y de dónde venía ───────────────────────────
    for (let i = 0; i < items.length; i += 200) {
      const trozo = items.slice(i, i + 200);
      await db.query(
        `INSERT INTO migracion_items (lote_id, orden, tabla_destino, registro_id, origen_tabla, origen_clave, origen_datos)
         SELECT $1, x.orden, x.tabla, x.id, x.otabla, x.oclave, x.odatos
           FROM jsonb_to_recordset($2::jsonb) AS x(orden int, tabla text, id text, otabla text, oclave text, odatos jsonb)`,
        [loteId, JSON.stringify(trozo.map((it, k) => ({
          orden: i + k, tabla: it.tabla, id: it.id,
          otabla: it.origen?.tabla ?? null, oclave: it.origen?.clave ?? null, odatos: it.origen?.datos ?? null,
        })))]);
    }
    await db.query(
      `UPDATE migracion_lotes SET estado = 'completado', resumen = $2::jsonb, avisos = $3::jsonb WHERE id = $1`,
      [loteId, JSON.stringify(resumen), JSON.stringify(avisos)]);

    if (simular) {
      await db.query('ROLLBACK');
      for (const f of escritos) fs.promises.unlink(f).catch(() => {});
      return { simulado: true, resumen, avisos };
    }
    await db.query('COMMIT');
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    for (const f of escritos) fs.promises.unlink(f).catch(() => {});
    throw e;
  } finally {
    db.release();
  }

  // Ya confirmado: copia local y subida a la nube de los adjuntos, como una subida normal.
  for (const [dueno, filas] of archivosPorDueno) {
    try { await tramitarAdjuntosImportados(dueno, filas); } catch (e: any) { avisos.push(`Adjuntos de ${dueno}: no se pudieron subir a la nube (${e?.message || e}); quedan guardados en Dominica.`); }
  }
  const origenTxt = `${txt(m.origen?.programa, 60) || 'otro programa'}${m.origen?.base ? ` (${m.origen.base})` : ''}`;
  for (const c of creados.clientes) logActivityForReq(req, `Cliente migrado desde ${origenTxt}`, 'CLIENT', c.id, c.nombre);
  for (const x of creados.expedientes) logActivityForReq(req, `Expediente migrado desde ${origenTxt}`, 'EXPEDIENTE', x.id, x.ref);
  return { simulado: false, lote: loteId, resumen, avisos, expedientes: creados.expedientes, clientes: creados.clientes };
}

// POST /api/migracion/importar?simular=1&usarExistentes=1   (multipart: paquete=.zip)
export const importarPaquete = async (req: any, res: Response) => {
  const archivo = req.file;
  if (!archivo?.buffer?.length) return res.status(400).json({ success: false, error: 'Sube el paquete .zip de la migración.' });
  try {
    const r = await importar(req, archivo.buffer, String(req.query.simular || '') === '1', String(req.query.usarExistentes || '') === '1');
    res.status(r.simulado ? 200 : 201).json({ success: true, data: r });
  } catch (e: any) {
    if (e instanceof Conflicto) return res.status(409).json({ success: false, error: e.message });
    res.status(500).json({ success: false, error: e?.message || String(e) });
  }
};

// GET /api/migracion/lotes
export const listarLotes = async (req: any, res: Response) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, origen, descripcion, estado, resumen, avisos, created_by_nombre, created_at, deshecho_at, deshecho_por
         FROM migracion_lotes WHERE organizacion_id = $1 ORDER BY created_at DESC LIMIT 200`, [req.organizacionId]);
    res.json({ success: true, data: rows });
  } catch (e: any) {
    res.status(500).json({ success: false, error: e.message });
  }
};

// GET /api/migracion/lotes/:id — el lote con cada registro creado y su origen
export const verLote = async (req: any, res: Response) => {
  try {
    const l = await pool.query(`SELECT * FROM migracion_lotes WHERE id::text = $1 AND organizacion_id = $2`, [req.params.id, req.organizacionId]);
    if (!l.rows.length) return res.status(404).json({ success: false, error: 'Migración no encontrada.' });
    const it = await pool.query(
      `SELECT orden, tabla_destino, registro_id, origen_tabla, origen_clave${req.query.datos === '1' ? ', origen_datos' : ''}
         FROM migracion_items WHERE lote_id = $1 ORDER BY orden`, [l.rows[0].id]);
    res.json({ success: true, data: { ...l.rows[0], items: it.rows } });
  } catch (e: any) {
    res.status(500).json({ success: false, error: e.message });
  }
};

// Lo que se ha añadido después a los clientes/expedientes del lote (y que se
// perdería al deshacerlo).
async function anadidoDespues(loteId: string, org: string) {
  const { rows } = await pool.query(
    `WITH mios AS (SELECT tabla_destino, registro_id FROM migracion_items WHERE lote_id = $1),
          exps AS (SELECT registro_id::uuid AS id FROM mios WHERE tabla_destino = 'expedientes'),
          clis AS (SELECT registro_id::uuid AS id FROM mios WHERE tabla_destino = 'entities')
     SELECT
       (SELECT COUNT(*) FROM client_tasks t WHERE t.organizacion_id = $2 AND (t.expediente_id IN (SELECT id FROM exps) OR t.client_id IN (SELECT id FROM clis))
          AND t.id::text NOT IN (SELECT registro_id FROM mios WHERE tabla_destino = 'client_tasks'))::int AS tareas,
       (SELECT COUNT(*) FROM client_files f WHERE (f.client_id IN (SELECT id FROM exps) OR f.client_id IN (SELECT id FROM clis))
          AND f.id::text NOT IN (SELECT registro_id FROM mios WHERE tabla_destino = 'client_files'))::int AS archivos,
       (SELECT COUNT(*) FROM expediente_apuntes a WHERE a.expediente_id IN (SELECT id FROM exps)
          AND a.id::text NOT IN (SELECT registro_id FROM mios WHERE tabla_destino = 'expediente_apuntes'))::int AS apuntes,
       (SELECT COUNT(*) FROM facturacion_facturas f WHERE f.organizacion_id = $2 AND (f.expediente_id IN (SELECT id FROM exps) OR f.client_id IN (SELECT id FROM clis))
          AND f.id::text NOT IN (SELECT registro_id FROM mios WHERE tabla_destino = 'facturacion_facturas'))::int AS facturas,
       (SELECT COUNT(*) FROM correos_adjuntos c WHERE c.organizacion_id = $2 AND (c.expediente_id IN (SELECT id FROM exps) OR c.cliente_id IN (SELECT id FROM clis))
          AND c.id::text NOT IN (SELECT registro_id FROM mios WHERE tabla_destino = 'correos_adjuntos'))::int AS correos,
       (SELECT COUNT(*) FROM expedientes e WHERE e.organizacion_id = $2 AND e.cliente_id IN (SELECT id FROM clis)
          AND e.id NOT IN (SELECT id FROM exps))::int AS otros_expedientes`,
    [loteId, org]);
  return rows[0];
}

const ORDEN_BORRADO = ['correos_adjuntos', 'expediente_apuntes', 'cliente_apuntes', 'facturacion_facturas', 'client_tasks', 'notes',
  'expediente_clientes', 'expedientes', 'directorio_profesionales', 'entities'];

// POST /api/migracion/lotes/:id/deshacer   { forzar?: true }
export const deshacerLote = async (req: any, res: Response) => {
  const org = req.organizacionId;
  try {
    const l = await pool.query(`SELECT * FROM migracion_lotes WHERE id::text = $1 AND organizacion_id = $2`, [req.params.id, org]);
    const lote = l.rows[0];
    if (!lote) return res.status(404).json({ success: false, error: 'Migración no encontrada.' });
    if (lote.estado !== 'completado') return res.status(400).json({ success: false, error: 'Esta migración ya está deshecha.' });
    const extra = await anadidoDespues(lote.id, org);
    const hayExtra = Object.values(extra || {}).some((n: any) => Number(n) > 0);
    if (hayExtra && req.body?.forzar !== true) {
      return res.status(409).json({ success: false, error: 'Después de la migración se han añadido cosas a estos clientes o expedientes; al deshacerla se borrarían también.', anadido: extra });
    }
    const { rows: items } = await pool.query(`SELECT tabla_destino, registro_id FROM migracion_items WHERE lote_id = $1 ORDER BY orden DESC`, [lote.id]);

    // Primero los archivos (disco y nube), con la misma función que el botón «Borrar».
    for (const it of items.filter((x: any) => x.tabla_destino === 'client_files')) {
      const f = await pool.query(`SELECT client_id FROM client_files WHERE id::text = $1`, [it.registro_id]);
      if (f.rows[0]) await performDeleteFile(f.rows[0].client_id, it.registro_id);
    }
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      for (const tabla of ORDEN_BORRADO) {
        const ids = items.filter((x: any) => x.tabla_destino === tabla).map((x: any) => x.registro_id);
        if (!ids.length) continue;
        if (tabla === 'expediente_clientes') {
          for (const par of ids) {
            const [e, c] = String(par).split(':');
            await db.query(`DELETE FROM expediente_clientes WHERE expediente_id::text = $1 AND cliente_id::text = $2`, [e, c]);
          }
        } else if (tabla === 'notes' || tabla === 'expediente_apuntes') {
          await db.query(`DELETE FROM ${tabla} WHERE id::text = ANY($1::text[])`, [ids]);
        } else {
          await db.query(`DELETE FROM ${tabla} WHERE id::text = ANY($1::text[]) AND organizacion_id = $2`, [ids, org]);
        }
      }
      const quien = (req.auth?.userId ? await resolveUserName(req.auth.userId).catch(() => null) : null) || reqUserName(req);
      await db.query(`UPDATE migracion_lotes SET estado = 'deshecho', deshecho_at = NOW(), deshecho_por = $2 WHERE id = $1`, [lote.id, quien]);
      await db.query('COMMIT');
    } catch (e) {
      await db.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      db.release();
    }
    logActivityForReq(req, `Migración deshecha: ${lote.descripcion || lote.id}`, 'MIGRACION', lote.id);
    res.json({ success: true });
  } catch (e: any) {
    res.status(500).json({ success: false, error: e?.message || String(e) });
  }
};
