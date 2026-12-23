// Configuración → Mi Despacho → Tipos de expediente (23/12/2026).
// Los de serie se pueden ocultar (no se borran: los expedientes que ya los
// tienen los siguen mostrando) y se pueden añadir tipos propios del despacho.
import { useEffect, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { Eye, EyeOff, FolderTree, Plus, Trash2 } from "lucide-react";
import { apiFetch } from "../lib/api";
import { aviso } from "../lib/avisos";
import { t } from "../lib/i18n";
import { CLAVES_DE_SERIE, NO_OCULTABLES, TIPOS, aplicarConfigTipos, cargarTiposExpediente, useTiposExpediente } from "../lib/tiposExpediente";

export function TiposExpedientePanel() {
  const { getToken } = useAuth();
  const config = useTiposExpediente();
  const [ocultos, setOcultos] = useState<Set<string>>(new Set(config.ocultos));
  const [propios, setPropios] = useState(config.propios);
  const [nuevo, setNuevo] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Al llegar la configuración del servidor (o al recargarla tras un choque)
  useEffect(() => { setOcultos(new Set(config.ocultos)); setPropios(config.propios); }, [config.version, config.ocultos, config.propios]);

  const editable = config.puedeEditar;
  const guardar = async (siguiente: { ocultos: Set<string>; propios: { clave: string; label: string }[] }) => {
    setGuardando(true); setError(null);
    try {
      const r = await apiFetch("/api/organizacion/tipos-expediente", {
        getToken, method: "PUT",
        body: JSON.stringify({ ocultos: [...siguiente.ocultos], propios: siguiente.propios, version: config.version }),
      });
      if (!r?.success) {
        setError(r?.error || t("No se pudo guardar."));
        if (r?.status === 409 || /Otra persona/.test(r?.error || "")) await cargarTiposExpediente(getToken, true);
        return false;
      }
      aplicarConfigTipos(r.data);
      return true;
    } catch (e: any) {
      setError(e?.message || t("No se pudo guardar."));
      return false;
    } finally {
      setGuardando(false);
    }
  };

  const alternar = async (clave: string) => {
    const n = new Set(ocultos);
    if (n.has(clave)) n.delete(clave); else n.add(clave);
    setOcultos(n);
    if (!(await guardar({ ocultos: n, propios }))) setOcultos(new Set(config.ocultos));
  };

  const anadir = async () => {
    const label = nuevo.replace(/\s+/g, " ").trim().slice(0, 60);
    if (!label) return;
    const sin = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    if (Object.values(TIPOS).some((x) => sin(x.label) === sin(label)) || propios.some((p) => sin(p.label) === sin(label))) {
      setError(t("Ya hay un tipo con ese nombre.")); return;
    }
    const lista = [...propios, { clave: label, label }];
    if (await guardar({ ocultos, propios: lista })) { setNuevo(""); aviso.ok(t("Tipo añadido para todo el despacho")); }
  };

  const quitar = async (clave: string) => {
    const lista = propios.filter((p) => p.clave !== clave);
    if (await guardar({ ocultos, propios: lista })) aviso.ok(t("Tipo quitado. Los expedientes que ya lo tenían lo conservan."));
  };

  return (
    <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600"><FolderTree size={17} /></span>
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-slate-800">{t("Tipos de expediente")}</h3>
          <p className="mt-0.5 text-xs text-slate-500">{t("Los que se ofrecen al crear o editar un expediente. Oculta los que el despacho no usa y añade los vuestros.")}</p>
        </div>
      </div>

      {!editable && <p className="mt-3 text-xs text-amber-700">{t("Solo el propietario o un administrador pueden cambiarlos.")}</p>}

      <div className="mt-4 grid gap-1.5 sm:grid-cols-2">
        {CLAVES_DE_SERIE.map((k) => {
          const oculto = ocultos.has(k);
          const fijo = NO_OCULTABLES.has(k);
          return (
            <div key={k} className={`flex items-center gap-2 rounded-lg border px-3 py-2 ${oculto ? "border-dashed border-slate-200 bg-slate-50" : "border-slate-200"}`}>
              <span className={`min-w-0 flex-1 truncate text-sm ${oculto ? "text-slate-400 line-through" : "text-slate-700"}`}>{t(TIPOS[k].label)}</span>
              {!fijo && editable && (
                <button type="button" disabled={guardando} onClick={() => void alternar(k)}
                  title={oculto ? t("Volver a ofrecerlo") : t("Ocultar")} aria-label={oculto ? t("Volver a ofrecerlo") : t("Ocultar")}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50">
                  {oculto ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              )}
            </div>
          );
        })}
      </div>

      <h4 className="mt-5 text-xs font-bold uppercase tracking-wide text-slate-500">{t("Tipos propios del despacho")}</h4>
      {propios.length === 0 && <p className="mt-1.5 text-xs text-slate-400">{t("Todavía no hay ninguno.")}</p>}
      <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
        {propios.map((p) => (
          <div key={p.clave} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2">
            <span className="min-w-0 flex-1 truncate text-sm text-slate-700">{p.label}</span>
            {editable && (
              <button type="button" disabled={guardando} onClick={() => void quitar(p.clave)} title={t("Quitar")} aria-label={t("Quitar")}
                className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50">
                <Trash2 size={14} />
              </button>
            )}
          </div>
        ))}
      </div>
      {editable && (
        <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); void anadir(); }}>
          <input value={nuevo} onChange={(e) => { setNuevo(e.target.value); setError(null); }} maxLength={60}
            placeholder={t("Ej.: Incapacidad permanente")}
            className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 focus:border-red-400 focus:outline-none focus:ring-2 focus:ring-red-100" />
          <button type="submit" disabled={guardando || !nuevo.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50">
            <Plus size={14} />{t("Añadir")}
          </button>
        </form>
      )}
      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
    </section>
  );
}
