import React, { useSyncExternalStore } from "react";
import { AvisoChoqueFicha, aTexto, diferencias, juntarObjetos, type Choque } from "../components/AvisoChoqueFicha";
import { aviso } from "./avisos";
import { t } from "./i18n";

// ── Guardar sin pisar lo que otra persona acaba de guardar (17/12/2026) ──────
// Se manda la versión que se tenía cargada (expectedUpdatedAt). Si el servidor
// responde 409 (alguien guardó entre medias), se enseña el aviso común de
// choque: juntar los dos cambios —eligiendo quién gana en los campos que
// tocaron los dos— o quedarse con lo del otro. Se usa desde cualquier pantalla
// sin montar nada en ella: <ChoquesHost /> está en App.

type Eleccion = "mios" | "suyos" | "ver" | null;
interface Pregunta { choque: Choque; base: any; mios: any; claves: string[]; etiqueta: (k: string) => string; resolver: (e: Eleccion) => void }

let actual: Pregunta | null = null;
const oyentes = new Set<() => void>();
const emitir = () => oyentes.forEach((f) => f());

function preguntar(p: Omit<Pregunta, "resolver">): Promise<Eleccion> {
  return new Promise((resolver) => { actual = { ...p, resolver }; emitir(); });
}
function responder(e: Eleccion) {
  const p = actual;
  actual = null;
  emitir();
  p?.resolver(e);
}

export function ChoquesHost() {
  const p = useSyncExternalStore((f) => { oyentes.add(f); return () => { oyentes.delete(f); }; }, () => actual);
  if (!p) return null;
  return (
    <AvisoChoqueFicha
      choque={p.choque}
      base={aTexto(p.base, p.claves)}
      mios={aTexto(p.mios, p.claves)}
      suyos={aTexto(p.choque.current, p.claves)}
      etiqueta={p.etiqueta}
      onJuntar={(g) => responder(g)}
      onVerSuyos={() => responder("ver")}
      onCerrar={() => responder(null)}
    />
  );
}

export interface ResultadoGuardar<T = any> {
  /** Guardado (con mis cambios, o juntados). */
  ok: boolean;
  /** Se eligió quedarse con lo del otro: no se guardó nada, hay que recargar. */
  suyos?: boolean;
  /** Se cerró el aviso sin elegir. */
  cancelado?: boolean;
  /** Respuesta del servidor del último intento. */
  data?: T;
  error?: string;
}

/**
 * enviar(payload, version) hace el PUT con `expectedUpdatedAt: version` y
 * devuelve { status, data }. base = la ficha tal como se cargó (con updated_at).
 */
export async function guardarSinPisar<T = any>(opts: {
  base: Record<string, any>;
  mios: Record<string, any>;
  claves?: string[];
  etiquetas?: Record<string, string>;
  enviar: (payload: Record<string, any>, version: string | null) => Promise<{ status: number; data: any }>;
}): Promise<ResultadoGuardar<T>> {
  let base = opts.base || {};
  let payload = opts.mios;
  const claves = opts.claves || Object.keys(opts.mios).filter((k) => !["id", "updated_at", "created_at", "expectedUpdatedAt"].includes(k));
  for (let intento = 0; intento < 4; intento++) {
    const r = await opts.enviar(payload, base.updated_at ? String(base.updated_at) : null);
    if (r.status !== 409 || !r.data?.conflict) {
      const ok = r.status >= 200 && r.status < 300 && r.data?.success !== false;
      return { ok, data: r.data, error: ok ? undefined : (r.data?.error || t("No se pudo guardar.")) };
    }
    const suyo = r.data.current || {};
    // Si cada uno tocó campos distintos, se juntan sin preguntar.
    const { losDos } = diferencias(aTexto(base, claves), aTexto(payload, claves), aTexto(suyo, claves));
    if (!losDos.length) {
      aviso.info(t("{quien} también había cambiado esta ficha: se han juntado sus cambios y los tuyos.", { quien: r.data.quien || t("Otra persona") }));
      payload = { ...payload, ...juntarObjetos(base, payload, suyo, claves, "mios") };
      base = suyo;
      continue;
    }
    const eleccion = await preguntar({
      choque: { current: suyo, quien: r.data.quien || null, cuando: r.data.cuando || suyo.updated_at || null },
      base, mios: payload, claves,
      etiqueta: (k) => t(opts.etiquetas?.[k] || k),
    });
    if (eleccion === null) return { ok: false, cancelado: true, data: r.data };
    if (eleccion === "ver") return { ok: false, suyos: true, data: r.data };
    payload = { ...payload, ...juntarObjetos(base, payload, suyo, claves, eleccion) };
    base = suyo;
  }
  return { ok: false, error: t("No se pudo guardar.") };
}

/** enviar() típico: PUT JSON con expectedUpdatedAt y el token de Clerk. */
export function enviarConVersion(url: string, getToken: (o?: { skipCache?: boolean }) => Promise<string | null>, method = "PUT") {
  return async (payload: Record<string, any>, version: string | null) => {
    const token = await getToken({ skipCache: true });
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ...payload, ...(version ? { expectedUpdatedAt: version } : {}) }),
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  };
}
