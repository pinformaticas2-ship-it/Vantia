// Tipos de expediente (23/12/2026): los de serie (los más usados por los
// despachos, con las curatelas y demás medidas de apoyo) y, por despacho,
// cuáles se ocultan al elegir y cuáles propios se añaden. Se guarda en
// organizaciones.tipos_expediente_config = { ocultos: [clave], propios: [{ clave, label }] }.
// Un tipo propio usa su nombre como clave: así, donde no se conozca la lista
// (plantillas, exportaciones), se ve el nombre tal cual.
import pool from '../config/database';

export const TIPOS_DE_SERIE: { clave: string; label: string }[] = [
  { clave: 'judicial', label: 'Expediente Judicial' },
  { clave: 'extrajudicial', label: 'Expediente Extrajudicial' },
  { clave: 'curatela', label: 'Curatela / medidas de apoyo' },
  { clave: 'guarda_hecho', label: 'Guarda de hecho' },
  { clave: 'defensor_judicial', label: 'Defensor judicial' },
  { clave: 'autorizacion_judicial', label: 'Autorización judicial' },
  { clave: 'rendicion_cuentas', label: 'Rendición de cuentas' },
  { clave: 'familia', label: 'Familia' },
  { clave: 'sucesiones', label: 'Herencias y sucesiones' },
  { clave: 'civil', label: 'Civil' },
  { clave: 'monitorio', label: 'Monitorio' },
  { clave: 'obligacion_hacer', label: 'Obligación de Hacer' },
  { clave: 'ejecucion', label: 'Ejecución' },
  { clave: 'mercantil', label: 'Mercantil' },
  { clave: 'prejudicial', label: 'Prejudicial' },
  { clave: 'diligencias', label: 'Diligencias Previas' },
  { clave: 'penal', label: 'Penal' },
  { clave: 'laboral', label: 'Laboral' },
  { clave: 'contencioso', label: 'Contencioso-Administrativo' },
  { clave: 'otro', label: 'Otro' },
];
const DE_SERIE = new Set(TIPOS_DE_SERIE.map((x) => x.clave));
export const MAX_PROPIOS = 60;

export type ConfigTipos = { ocultos: string[]; propios: { clave: string; label: string }[] };

const limpiarNombre = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
const sinAcentos = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Deja la configuración en un estado válido (lo que llegue del navegador o de la BD). */
export function normalizarConfigTipos(raw: any): ConfigTipos {
  const ocultos = [...new Set((Array.isArray(raw?.ocultos) ? raw.ocultos : []).map((x: any) => String(x)).filter((x: string) => DE_SERIE.has(x) && x !== 'judicial' && x !== 'otro'))] as string[];
  const vistos = new Set(TIPOS_DE_SERIE.map((x) => sinAcentos(x.label)).concat([...DE_SERIE]));
  const propios: { clave: string; label: string }[] = [];
  for (const p of Array.isArray(raw?.propios) ? raw.propios : []) {
    const label = limpiarNombre(typeof p === 'string' ? p : p?.label);
    if (!label || vistos.has(sinAcentos(label))) continue;
    vistos.add(sinAcentos(label));
    // La clave se conserva (aunque se renombre, los expedientes siguen enlazados).
    const clave = limpiarNombre(typeof p === 'object' && p?.clave ? p.clave : label);
    propios.push({ clave: clave || label, label });
    if (propios.length >= MAX_PROPIOS) break;
  }
  return { ocultos: ocultos as string[], propios };
}

export async function leerConfigTipos(organizacionId: string): Promise<ConfigTipos> {
  const { rows } = await pool.query(`SELECT tipos_expediente_config FROM organizaciones WHERE id = $1`, [organizacionId]);
  return normalizarConfigTipos(rows[0]?.tipos_expediente_config || {});
}

/** Nombre a mostrar de un tipo (de serie o propio del despacho). */
export function nombreTipo(tipo: string | null | undefined, config?: ConfigTipos | null): string {
  if (!tipo) return '';
  return TIPOS_DE_SERIE.find((x) => x.clave === tipo)?.label
    || config?.propios.find((x) => x.clave === tipo)?.label
    || tipo;
}
