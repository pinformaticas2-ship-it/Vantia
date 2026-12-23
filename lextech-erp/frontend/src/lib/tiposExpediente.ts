// Tipos de expediente (23/12/2026): los de serie, con las curatelas y demás
// medidas de apoyo, y los que cada despacho oculta o añade
// (Configuración → Mi Despacho → Tipos de expediente).
//
// TIPOS es el mismo objeto en toda la app (etiquetas, colores, filtros): al
// cargar la configuración del despacho se le añaden sus tipos propios, así que
// cualquier pantalla que mire TIPOS[exp.tipo] ve también los nuevos.
import { useEffect, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { apiFetch, getActiveOrganizacionId } from "./api";

export type InfoTipo = { label: string; short: string; color: string; propio?: boolean };

export const TIPOS: Record<string, InfoTipo> = {
  judicial:              { label: "Expediente Judicial",         short: "JUDICIAL",      color: "bg-blue-100 text-blue-700" },
  extrajudicial:         { label: "Expediente Extrajudicial",    short: "EXTRAJUDICIAL", color: "bg-indigo-100 text-indigo-700" },
  curatela:              { label: "Curatela / medidas de apoyo", short: "CURATELA",      color: "bg-violet-100 text-violet-700" },
  guarda_hecho:          { label: "Guarda de hecho",             short: "GUARDA HECHO",  color: "bg-violet-100 text-violet-700" },
  defensor_judicial:     { label: "Defensor judicial",           short: "DEFENSOR JUD.", color: "bg-violet-100 text-violet-700" },
  autorizacion_judicial: { label: "Autorización judicial",       short: "AUTORIZACIÓN",  color: "bg-fuchsia-100 text-fuchsia-700" },
  rendicion_cuentas:     { label: "Rendición de cuentas",        short: "REND. CUENTAS", color: "bg-fuchsia-100 text-fuchsia-700" },
  familia:               { label: "Familia",                     short: "FAMILIA",       color: "bg-pink-100 text-pink-700" },
  sucesiones:            { label: "Herencias y sucesiones",      short: "SUCESIONES",    color: "bg-lime-100 text-lime-700" },
  civil:                 { label: "Civil",                       short: "CIVIL",         color: "bg-sky-100 text-sky-700" },
  monitorio:             { label: "Monitorio",                   short: "MONITORIO",     color: "bg-amber-100 text-amber-700" },
  obligacion_hacer:      { label: "Obligación de Hacer",         short: "OBLIG. HACER",  color: "bg-orange-100 text-orange-700" },
  ejecucion:             { label: "Ejecución",                   short: "EJECUCIÓN",     color: "bg-yellow-100 text-yellow-700" },
  mercantil:             { label: "Mercantil",                   short: "MERCANTIL",     color: "bg-emerald-100 text-emerald-700" },
  prejudicial:           { label: "Prejudicial",                 short: "PREJUDICIAL",   color: "bg-purple-100 text-purple-700" },
  diligencias:           { label: "Diligencias Previas",         short: "DILIGENCIAS",   color: "bg-rose-100 text-rose-700" },
  penal:                 { label: "Penal",                       short: "PENAL",         color: "bg-red-100 text-red-700" },
  laboral:               { label: "Laboral",                     short: "LABORAL",       color: "bg-teal-100 text-teal-700" },
  contencioso:           { label: "Contencioso-Administrativo",  short: "CONTENCIOSO",   color: "bg-cyan-100 text-cyan-700" },
  otro:                  { label: "Otro",                        short: "OTRO",          color: "bg-slate-100 text-slate-500" },
};
export const CLAVES_DE_SERIE = Object.keys(TIPOS);
/** Estos dos no se pueden ocultar: son los de por defecto y el comodín. */
export const NO_OCULTABLES = new Set(["judicial", "otro"]);

export type ConfigTipos = {
  ocultos: string[];
  propios: { clave: string; label: string }[];
  version: string | null;
  puedeEditar: boolean;
};

let config: ConfigTipos = { ocultos: [], propios: [], version: null, puedeEditar: false };
let deOrg: string | null = null;
let cargando: Promise<void> | null = null;
const avisar = new Set<() => void>();

const corto = (label: string) => label.toUpperCase().slice(0, 14);

/** Aplica la configuración: tipos propios dentro de TIPOS y avisa a las pantallas. */
export function aplicarConfigTipos(c: Partial<ConfigTipos>, org = getActiveOrganizacionId()) {
  for (const k of Object.keys(TIPOS)) if (TIPOS[k].propio) delete TIPOS[k];
  config = {
    ocultos: Array.isArray(c.ocultos) ? c.ocultos : [],
    propios: Array.isArray(c.propios) ? c.propios : [],
    version: c.version ?? null,
    puedeEditar: Boolean(c.puedeEditar),
  };
  for (const p of config.propios) {
    if (!TIPOS[p.clave]) TIPOS[p.clave] = { label: p.label, short: corto(p.label), color: "bg-slate-100 text-slate-700", propio: true };
  }
  deOrg = org;
  avisar.forEach((f) => f());
}

export function cargarTiposExpediente(getToken: () => Promise<string | null>, forzar = false): Promise<void> {
  const org = getActiveOrganizacionId();
  if (!forzar && deOrg === org && deOrg) return Promise.resolve();
  if (cargando && !forzar) return cargando;
  cargando = apiFetch("/api/organizacion/tipos-expediente", { getToken })
    .then((r) => { if (r?.success) aplicarConfigTipos(r.data, org); })
    .catch(() => {})
    .finally(() => { cargando = null; });
  return cargando;
}

export const configTipos = () => config;

/** Datos de un tipo para pintarlo; si no se conoce (un tipo propio borrado),
 *  su propio nombre en vez de «Otro». */
export function infoTipo(tipo: string | null | undefined): InfoTipo {
  if (!tipo) return TIPOS.otro;
  return TIPOS[tipo] || { label: tipo, short: corto(tipo), color: "bg-slate-100 text-slate-700" };
}

/** Lo que se ofrece al elegir: de serie sin los ocultos + los propios. Si el
 *  expediente ya tiene un tipo oculto (o uno que ya no existe), se mantiene. */
export function tiposParaElegir(actual?: string | null): [string, InfoTipo][] {
  const ocultos = new Set(config.ocultos);
  const lista = Object.entries(TIPOS).filter(([k]) => !ocultos.has(k) || k === actual);
  // «Otro» siempre al final
  lista.sort(([a], [b]) => (a === "otro" ? 1 : 0) - (b === "otro" ? 1 : 0));
  if (actual && !TIPOS[actual]) lista.unshift([actual, { label: actual, short: corto(actual), color: "bg-slate-100 text-slate-700" }]);
  return lista;
}

/** Carga los tipos del despacho (una vez por despacho) y vuelve a pintar al cambiar. */
export function useTiposExpediente(): ConfigTipos {
  const { getToken } = useAuth();
  const [, setN] = useState(0);
  useEffect(() => {
    const f = () => setN((n) => n + 1);
    avisar.add(f);
    void cargarTiposExpediente(getToken);
    return () => { avisar.delete(f); };
  }, [getToken]);
  return config;
}
