import { Response } from 'express';
import pool from '../config/database';
import { logActivityForReq } from './activityController';

// Procuradores, abogados y partes contrarias en los expedientes (22/12/2026).
// Los expedientes guardan el nombre como texto (lo eligen del Directorio o lo
// escriben a mano), así que la ficha se relaciona con sus expedientes por el
// nombre: sin tildes, sin mayúsculas, sin espacios dobles y sin «D.», «Dña.»…
// delante. Así la lista dice en cuántos expedientes actúa cada uno, la ficha
// enseña cuáles y con qué papel, y se ven los nombres que están en
// expedientes pero no tienen ficha (para darlos de alta de un clic).

const pgErr = (e: any) => `${e?.message || String(e)}${e?.code ? ' | code: ' + e.code : ''}`;

type TipoUso = 'PROCURADOR' | 'ABOGADO' | 'CONTRARIO';
const TIPOS_USO: TipoUso[] = ['PROCURADOR', 'ABOGADO', 'CONTRARIO'];

// Qué campos del expediente corresponden a cada tipo y con qué papel
const CAMPOS: Record<TipoUso, { campo: string; rol: string }[]> = {
  PROCURADOR: [
    { campo: 'e.procurador', rol: 'Procurador del despacho' },
    { campo: 'e.procurador_demandante', rol: 'Procurador de la parte demandante' },
    { campo: 'e.procurador_demandado', rol: 'Procurador de la parte demandada' },
    { campo: 'e.procurador_contrario', rol: 'Procurador de la parte contraria' },
  ],
  ABOGADO: [
    { campo: 'e.abogado_propio', rol: 'Abogado del despacho' },
    { campo: 'e.abogado_contrario', rol: 'Abogado de la parte contraria' },
  ],
  CONTRARIO: [
    { campo: 'e.contrario', rol: 'Parte contraria' },
  ],
};
// Varias partes contrarias por expediente (expediente_contrarios)
const CAMPO_CONTRARIOS: Record<TipoUso, { campo: string; rol: string }> = {
  PROCURADOR: { campo: 'procurador', rol: 'Procurador de la parte contraria' },
  ABOGADO: { campo: 'abogado', rol: 'Abogado de la parte contraria' },
  CONTRARIO: { campo: 'nombre', rol: 'Parte contraria' },
};

export function normalizarNombre(v: any): string {
  return String(v ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[.,;]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(d|dna|dña|don|dona|doña|sr|sra|srta|el|la)\s+/, '')
    .trim();
}

function tipoValido(raw: any): TipoUso | null {
  const t = String(raw || '').trim().toUpperCase() as TipoUso;
  return TIPOS_USO.includes(t) ? t : null;
}

interface Aparicion { expediente_id: string; nombre: string; rol: string }

/** Todas las veces que aparece un nombre de este tipo en los expedientes de la organización. */
async function apariciones(org: string, tipo: TipoUso): Promise<Aparicion[]> {
  const partes = CAMPOS[tipo].map(c =>
    `SELECT e.id::text AS expediente_id, ${c.campo} AS nombre, '${c.rol}' AS rol
       FROM expedientes e WHERE e.organizacion_id = $1 AND NULLIF(TRIM(${c.campo}), '') IS NOT NULL`);
  const ec = CAMPO_CONTRARIOS[tipo];
  partes.push(
    `SELECT ec.expediente_id::text, ec.${ec.campo}, '${ec.rol}'
       FROM expediente_contrarios ec JOIN expedientes e ON e.id = ec.expediente_id AND e.organizacion_id = $1
      WHERE ec.organizacion_id = $1 AND NULLIF(TRIM(ec.${ec.campo}), '') IS NOT NULL`);
  const { rows } = await pool.query(partes.join(' UNION ALL '), [org]);
  return rows;
}

async function fichas(org: string, tipo: TipoUso) {
  const { rows } = await pool.query(
    `SELECT id::text, first_name, last_name, nif_cif FROM directorio_profesionales
      WHERE organizacion_id = $1 AND tipo = $2 AND deleted_at IS NULL`, [org, tipo]);
  return rows.map(r => ({ id: r.id as string, clave: normalizarNombre(`${r.first_name || ''} ${r.last_name || ''}`), nif: limpiarNif(r.nif_cif) }));
}

const limpiarNif = (v: any) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Clientes del despacho por NIF y por nombre: una parte contraria que también
 *  es cliente puede ser un conflicto de intereses y conviene verlo enseguida. */
async function clientesDelDespacho(org: string) {
  const { rows } = await pool.query(
    `SELECT id::text, first_name, last_name, commercial_name, nif_cif, internal_number FROM entities WHERE organizacion_id = $1`, [org]);
  const porNif = new Map<string, any>(); const porNombre = new Map<string, any>();
  for (const c of rows) {
    const n = limpiarNif(c.nif_cif);
    const ref = { id: c.id, nombre: `${c.first_name || ''} ${c.last_name || ''}`.trim() || c.commercial_name, numero: c.internal_number };
    if (n.length >= 5 && !porNif.has(n)) porNif.set(n, ref);
    for (const k of [normalizarNombre(`${c.first_name || ''} ${c.last_name || ''}`), normalizarNombre(c.commercial_name)]) {
      if (k && k.length > 3 && !porNombre.has(k)) porNombre.set(k, ref);
    }
  }
  return { porNif, porNombre };
}

// GET /api/directorio/uso?tipo=PROCURADOR
// → { porFicha: { [id]: { abiertos, total } }, sinFicha: [{ nombre, expedientes, roles }] }
export const usoDirectorio = async (req: any, res: Response) => {
  const tipo = tipoValido(req.query.tipo);
  if (!tipo) return res.status(400).json({ success: false, error: 'Tipo de ficha no válido.' });
  const org = req.organizacionId;
  try {
    const [aps, fs, est, clientes] = await Promise.all([
      apariciones(org, tipo),
      fichas(org, tipo),
      pool.query(`SELECT id::text, estado FROM expedientes WHERE organizacion_id = $1`, [org]),
      tipo === 'CONTRARIO' ? clientesDelDespacho(org) : Promise.resolve(null),
    ]);
    const abierto = new Map<string, boolean>(est.rows.map(r => [r.id, r.estado === 'abierto']));
    const idPorClave = new Map<string, string[]>();
    for (const f of fs) if (f.clave) idPorClave.set(f.clave, [...(idPorClave.get(f.clave) || []), f.id]);

    const expsPorFicha = new Map<string, Set<string>>();
    const sinFicha = new Map<string, { nombre: string; exps: Set<string>; roles: Set<string> }>();
    for (const a of aps) {
      const clave = normalizarNombre(a.nombre);
      if (!clave) continue;
      const ids = idPorClave.get(clave);
      if (ids) {
        for (const id of ids) {
          if (!expsPorFicha.has(id)) expsPorFicha.set(id, new Set());
          expsPorFicha.get(id)!.add(a.expediente_id);
        }
      } else {
        const s = sinFicha.get(clave) || { nombre: String(a.nombre).trim().replace(/\s+/g, ' '), exps: new Set<string>(), roles: new Set<string>() };
        s.exps.add(a.expediente_id); s.roles.add(a.rol);
        sinFicha.set(clave, s);
      }
    }
    const porFicha: Record<string, { abiertos: number; total: number }> = {};
    for (const [id, exps] of expsPorFicha) {
      porFicha[id] = { total: exps.size, abiertos: [...exps].filter(e => abierto.get(e)).length };
    }
    // Partes contrarias que también son clientes (por NIF o, si no, por nombre)
    const tambienCliente: Record<string, { id: string; nombre: string; numero: number | null; por: 'nif' | 'nombre' }> = {};
    if (clientes) {
      for (const f of fs) {
        const c = (f.nif.length >= 5 && clientes.porNif.get(f.nif)) || null;
        if (c) tambienCliente[f.id] = { ...c, por: 'nif' };
        else if (clientes.porNombre.get(f.clave)) tambienCliente[f.id] = { ...clientes.porNombre.get(f.clave), por: 'nombre' };
      }
    }
    res.json({
      success: true,
      porFicha,
      tambienCliente,
      sinFicha: [...sinFicha.entries()]
        .map(([k, s]) => ({ nombre: s.nombre, expedientes: s.exps.size, roles: [...s.roles], ...(clientes?.porNombre.get(k) ? { tambienCliente: clientes.porNombre.get(k) } : {}) }))
        .sort((a, b) => b.expedientes - a.expedientes || a.nombre.localeCompare(b.nombre, 'es')),
    });
  } catch (e: any) {
    res.status(500).json({ success: false, error: pgErr(e) });
  }
};

// GET /api/directorio/:id/expedientes → expedientes en los que aparece la ficha y con qué papel
export const expedientesDeFicha = async (req: any, res: Response) => {
  const org = req.organizacionId;
  try {
    const { rows: f } = await pool.query(
      `SELECT tipo, first_name, last_name FROM directorio_profesionales WHERE id = $1 AND organizacion_id = $2`,
      [req.params.id, org]);
    if (!f.length) return res.status(404).json({ success: false, error: 'No encontrado' });
    const tipo = tipoValido(f[0].tipo);
    if (!tipo) return res.json({ success: true, data: [] });
    const clave = normalizarNombre(`${f[0].first_name || ''} ${f[0].last_name || ''}`);
    const roles = new Map<string, Set<string>>();
    // Parte contraria: quién la defendía en cada expediente
    const defensa = new Map<string, { abogado?: string; procurador?: string }>();
    if (tipo === 'CONTRARIO') {
      const { rows: ec } = await pool.query(
        `SELECT ec.expediente_id::text, ec.nombre, ec.abogado, ec.procurador FROM expediente_contrarios ec
          JOIN expedientes e ON e.id = ec.expediente_id AND e.organizacion_id = $1 WHERE ec.organizacion_id = $1`, [org]);
      for (const r of ec) if (normalizarNombre(r.nombre) === clave && (r.abogado || r.procurador)) defensa.set(r.expediente_id, { abogado: r.abogado || undefined, procurador: r.procurador || undefined });
    }
    for (const a of await apariciones(org, tipo)) {
      if (clave && normalizarNombre(a.nombre) === clave) {
        if (!roles.has(a.expediente_id)) roles.set(a.expediente_id, new Set());
        roles.get(a.expediente_id)!.add(a.rol);
      }
    }
    if (!roles.size) return res.json({ success: true, data: [] });
    const { rows } = await pool.query(
      `SELECT e.id::text, e.anio, e.num_exp, e.ref_expediente, e.ref_propia, e.descripcion, e.estado,
              e.cliente_nombre, e.juzgado, e.updated_at, e.abogado_contrario, e.procurador_contrario
         FROM expedientes e
        WHERE e.organizacion_id = $1 AND e.id::text = ANY($2::text[])
        ORDER BY (e.estado = 'abierto') DESC, e.anio DESC, e.num_exp DESC`,
      [org, [...roles.keys()]]);
    res.json({ success: true, data: rows.map(({ abogado_contrario, procurador_contrario, ...r }) => {
      const d = defensa.get(r.id) || (tipo === 'CONTRARIO' ? { abogado: abogado_contrario || undefined, procurador: procurador_contrario || undefined } : {});
      return { ...r, roles: [...(roles.get(r.id) || [])], ...(d.abogado ? { abogado: d.abogado } : {}), ...(d.procurador ? { procurador: d.procurador } : {}) };
    }) });
  } catch (e: any) {
    res.status(500).json({ success: false, error: pgErr(e) });
  }
};

// PUT /api/directorio/:id/estado { estado: 'Alta' | 'Baja' } → dar de baja o reactivar sin borrar
export const cambiarEstadoFicha = async (req: any, res: Response) => {
  const estado = String(req.body?.estado || '').trim();
  if (estado !== 'Alta' && estado !== 'Baja') return res.status(400).json({ success: false, error: 'Estado no válido' });
  try {
    const { rows } = await pool.query(
      `UPDATE directorio_profesionales SET estado = $3, updated_at = NOW()
        WHERE id = $1 AND organizacion_id = $2 AND deleted_at IS NULL RETURNING *`,
      [req.params.id, req.organizacionId, estado]);
    if (!rows.length) return res.status(404).json({ success: false, error: 'No encontrado' });
    const p = rows[0];
    logActivityForReq(req, `${p.first_name} ${p.last_name || ''}`.trim() + (estado === 'Baja' ? ' dado de baja' : ' reactivado'), 'DIRECTORIO', p.id, undefined, 'UPDATE');
    res.json({ success: true, data: p });
  } catch (e: any) {
    res.status(500).json({ success: false, error: pgErr(e) });
  }
};
