import React from "react";
import { Users, Trash2 } from "lucide-react";
import { Modal } from "./Modal";
import { t, locale } from "../lib/i18n";

// Aviso de choque al guardar una ficha que otra persona ha cambiado mientras
// se editaba (el servidor responde 409 con la ficha actual y quién la cambió).
// En vez de pisar en silencio el trabajo del otro, se ofrece:
//  · juntar los dos cambios (lo suyo en los campos que yo no toqué y lo mío en
//    los que sí) — si los dos tocamos el mismo campo, elegir qué valor gana;
//  · o quedarse solo con lo suyo (se descarta lo mío).

export type Valores = Record<string, string>;
export interface Choque {
  current: any;
  quien: string | null;
  cuando: string | null;
  papelera?: boolean;
}

const norm = (v: unknown) => (v == null ? "" : String(v).trim());

/** Diferencias entre lo que se cargó (base), lo que tengo (mios) y lo que hay ahora (suyos). */
export function diferencias(base: Valores, mios: Valores, suyos: Valores) {
  const claves = [...new Set([...Object.keys(base), ...Object.keys(mios), ...Object.keys(suyos)])];
  const cambiaronEllos = claves.filter((k) => norm(suyos[k]) !== norm(base[k]));
  const cambieYo = claves.filter((k) => norm(mios[k]) !== norm(base[k]));
  const losDos = cambiaronEllos.filter((k) => cambieYo.includes(k) && norm(mios[k]) !== norm(suyos[k]));
  return { cambiaronEllos, cambieYo, losDos };
}

/** Junta los dos cambios; en los campos que tocaron los dos, gana «ganan». */
export function juntar(base: Valores, mios: Valores, suyos: Valores, ganan: "mios" | "suyos"): Valores {
  const { cambieYo, losDos } = diferencias(base, mios, suyos);
  const r: Valores = { ...suyos };
  for (const k of cambieYo) if (!losDos.includes(k) || ganan === "mios") r[k] = mios[k];
  return r;
}

export function AvisoChoqueFicha({ choque, base, mios, suyos, etiqueta, onJuntar, onVerSuyos, onCerrar }: {
  choque: Choque;
  base: Valores;
  mios: Valores;
  suyos: Valores;
  etiqueta: (clave: string) => string;
  onJuntar: (ganan: "mios" | "suyos") => void;
  onVerSuyos: () => void;
  onCerrar: () => void;
}) {
  const quien = choque.quien || t("Otra persona");
  const cuando = choque.cuando
    ? new Date(choque.cuando).toLocaleString(locale(), { dateStyle: "short", timeStyle: "short" })
    : "";

  if (choque.papelera) {
    return (
      <Modal open onClose={onCerrar} maxWidth="max-w-md" icon={<Trash2 size={18} />} iconTone="danger"
        title={t("Esta ficha está en la papelera")}
        footer={<button type="button" onClick={onCerrar} className="ml-auto rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700">{t("Entendido")}</button>}>
        <p className="text-sm text-slate-600">
          {t("{quien} la mandó a la papelera ({cuando}) mientras la editabas. Tus cambios no se han guardado; puedes recuperarla desde «Base de datos → Papelera de reciclaje» y volver a editarla.", { quien, cuando })}
        </p>
      </Modal>
    );
  }

  const { cambiaronEllos, cambieYo, losDos } = diferencias(base, mios, suyos);
  const valor = (v: string | undefined) => (norm(v) ? norm(v) : t("(vacío)"));

  return (
    <Modal open onClose={onCerrar} maxWidth="max-w-lg" icon={<Users size={18} />}
      title={t("Otra persona ha cambiado esta ficha")}
      footer={(
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          <button type="button" onClick={onVerSuyos} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50">
            {t("Descartar lo mío y ver lo suyo")}
          </button>
          {losDos.length > 0 ? (
            <>
              <button type="button" onClick={() => onJuntar("suyos")} className="rounded-lg border border-red-200 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-50">
                {t("Juntar: en lo común, lo suyo")}
              </button>
              <button type="button" onClick={() => onJuntar("mios")} className="rounded-lg bg-red-600 px-3 py-2 text-xs font-bold text-white hover:bg-red-700">
                {t("Juntar: en lo común, lo mío")}
              </button>
            </>
          ) : (
            <button type="button" onClick={() => onJuntar("mios")} className="rounded-lg bg-red-600 px-3 py-2 text-xs font-bold text-white hover:bg-red-700">
              {t("Guardar juntando los dos cambios")}
            </button>
          )}
        </div>
      )}>
      <div className="space-y-4 text-sm">
        <p className="text-slate-600">{t("{quien} guardó cambios ({cuando}) mientras la editabas.", { quien, cuando })}</p>
        {cambiaronEllos.length > 0 && (
          <div>
            <p className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">{t("Lo que cambió {quien}", { quien })}</p>
            <ul className="space-y-1">
              {cambiaronEllos.map((k) => (
                <li key={k} className="flex flex-wrap gap-x-1.5 text-slate-700">
                  <span className="font-semibold">{etiqueta(k)}:</span>
                  <span className="text-slate-400 line-through">{valor(base[k])}</span>
                  <span>→ {valor(suyos[k])}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {cambieYo.length > 0 && (
          <div>
            <p className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">{t("Lo que cambiaste tú")}</p>
            <ul className="space-y-1">
              {cambieYo.map((k) => (
                <li key={k} className="flex flex-wrap gap-x-1.5 text-slate-700">
                  <span className="font-semibold">{etiqueta(k)}:</span>
                  <span>{valor(mios[k])}</span>
                  {losDos.includes(k) && <span className="rounded bg-amber-100 px-1.5 text-[11px] font-bold text-amber-800">{t("también lo cambió {quien}", { quien })}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="text-xs text-slate-500">
          {losDos.length > 0
            ? t("Los dos habéis cambiado algún campo. Elige qué valor se queda en esos campos; el resto se junta.")
            : t("No habéis tocado los mismos campos: se pueden guardar los dos cambios a la vez sin perder nada.")}
        </p>
      </div>
    </Modal>
  );
}

// ── Para fichas con valores de cualquier tipo (clientes, expedientes) ───────
// Fechas ISO y del formulario, importes «1500.00» y «1500», listas… se
// comparan por su texto normalizado para no dar choques falsos.
export function texto(v: unknown): string {
  if (v == null) return "";
  if (Array.isArray(v)) return v.map((x) => (x && typeof x === "object" ? Object.values(x).filter(Boolean).join(" ") : String(x ?? ""))).filter(Boolean).join(", ");
  if (typeof v === "object") return JSON.stringify(v);
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return s.slice(0, 10);
  // Importes («1500.00» = «1500»); no códigos largos como el NIG, que perderían cifras
  if (/^-?\d{1,12}(\.\d+)?$/.test(s)) return String(Number(s));
  return s;
}
export const aTexto = (o: Record<string, any> | null | undefined, claves: string[]): Valores =>
  Object.fromEntries(claves.map((k) => [k, texto(o?.[k])]));

/** Como juntar(), pero conservando los valores originales (listas, números…). */
export function juntarObjetos(base: Record<string, any>, mios: Record<string, any>, suyos: Record<string, any>, claves: string[], ganan: "mios" | "suyos") {
  const tb = aTexto(base, claves), tm = aTexto(mios, claves), ts = aTexto(suyos, claves);
  const r: Record<string, any> = {};
  for (const k of claves) {
    const yo = tm[k] !== tb[k], ellos = ts[k] !== tb[k];
    r[k] = yo && (!ellos || ganan === "mios" || tm[k] === ts[k]) ? mios[k] : suyos[k];
  }
  return r;
}

/** Hay choque de verdad (y no solo un updated_at distinto) si el otro tocó algo que yo también miro. */
export const hayCambiosAjenos = (base: Record<string, any>, suyos: Record<string, any>, claves: string[]) => {
  const tb = aTexto(base, claves), ts = aTexto(suyos, claves);
  return claves.some((k) => tb[k] !== ts[k]);
};
