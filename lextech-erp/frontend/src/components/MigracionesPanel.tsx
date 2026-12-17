import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { CheckCircle2, FileArchive, Loader2, RotateCcw, Upload } from "lucide-react";
import { apiFetch } from "../lib/api";
import { aviso, confirmar } from "../lib/avisos";
import { t, locale } from "../lib/i18n";
import { CabeceraAjuste } from "./AjustesPaneles";

// ── Migraciones desde otro programa (11/12/2026) ───────────────────────────
// Solo propietario/administradores. Se sube el paquete .zip preparado a partir
// de la copia de MN Program: primero «Simular» (no guarda nada y dice qué
// crearía o qué choca), luego «Importar». Cada importación queda en la lista
// con lo que creó y se puede deshacer.

const ETIQUETAS: Record<string, string> = {
  clientes_creados: "Clientes nuevos", clientes_existentes: "Clientes que ya estaban", profesionales_creados: "Procuradores / abogados nuevos",
  profesionales_existentes: "Procuradores / abogados que ya estaban", expedientes: "Expedientes", clientes_vinculados: "Clientes vinculados",
  actuaciones: "Actuaciones, tareas y plazos", apuntes: "Apuntes económicos", facturas: "Facturas", archivos: "Documentos",
  correos: "Correos", adjuntos_de_correo_sin_archivo: "Adjuntos de correo que no venían en la copia", notas: "Notas de cliente",
};

function Resumen({ r }: { r: Record<string, number> | null }) {
  if (!r) return null;
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
      {Object.entries(r).filter(([, n]) => Number(n) > 0).map(([k, n]) => (
        <div key={k} className="flex justify-between gap-3 border-b border-slate-100 py-1">
          <dt className="text-slate-500">{t(ETIQUETAS[k] || k)}</dt><dd className="font-bold text-slate-800">{n}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function MigracionesPanel() {
  const { getToken } = useAuth();
  const [archivo, setArchivo] = useState<File | null>(null);
  const [usarExistentes, setUsarExistentes] = useState(false);
  const [trabajando, setTrabajando] = useState<"" | "simular" | "importar">("");
  const [simulacion, setSimulacion] = useState<any>(null);
  const [lotes, setLotes] = useState<any[] | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const cargar = useCallback(async () => {
    const r = await apiFetch(`/api/migracion/lotes`, { getToken }).catch(() => null);
    setLotes(r?.data || []);
  }, [getToken]);
  useEffect(() => { cargar(); }, [cargar]);

  const enviar = async (simular: boolean) => {
    if (!archivo) return;
    setTrabajando(simular ? "simular" : "importar");
    try {
      const fd = new FormData();
      fd.append("paquete", archivo);
      const token = await getToken({ skipCache: true });
      const qs = `${simular ? "simular=1" : ""}${usarExistentes ? `${simular ? "&" : ""}usarExistentes=1` : ""}`;
      const res = await fetch(`/api/migracion/importar${qs ? `?${qs}` : ""}`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: fd });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setSimulacion(null); aviso.error(j?.error || t("No se pudo importar el paquete.")); return; }
      if (simular) { setSimulacion(j.data); return; }
      aviso.ok(t("Migración importada."));
      setSimulacion(null); setArchivo(null);
      if (inputRef.current) inputRef.current.value = "";
      await cargar();
    } catch (e: any) {
      aviso.error(e?.message || t("No se pudo importar el paquete."));
    } finally {
      setTrabajando("");
    }
  };

  const deshacer = async (l: any, forzar = false) => {
    if (!forzar) {
      const ok = await confirmar({
        titulo: t("¿Deshacer esta migración?"),
        mensaje: t("Se borra todo lo que creó: clientes, expedientes, documentos, correos, facturas y apuntes. No se puede recuperar."),
        confirmar: t("Deshacer"), peligro: true,
      });
      if (!ok) return;
    }
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/migracion/lotes/${l.id}/deshacer`, {
        method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "x-sin-aviso": "1" }, body: JSON.stringify({ forzar }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.status === 409 && j?.anadido) {
        const partes = Object.entries(j.anadido).filter(([, n]) => Number(n) > 0).map(([k, n]) => `${n} ${t(k)}`).join(", ");
        const ok = await confirmar({
          titulo: t("Después se han añadido cosas"),
          mensaje: t("A estos clientes o expedientes se les ha añadido después: {p}. Si deshaces, también se borrarán.", { p: partes }),
          confirmar: t("Deshacer igualmente"), peligro: true,
        });
        if (ok) await deshacer(l, true);
        return;
      }
      if (!res.ok) throw new Error(j?.error || t("No se pudo deshacer."));
      aviso.ok(t("Migración deshecha."));
      await cargar();
    } catch (e: any) {
      aviso.error(e?.message || t("No se pudo deshacer."));
    }
  };

  return (
    <div className="space-y-6">
      <CabeceraAjuste icon={FileArchive} titulo={t("Migraciones")}
        descripcion={t("Trae clientes y expedientes de otro programa (MN Program) con sus documentos, correos, actuaciones y facturas.")} />

      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center gap-3">
          <input ref={inputRef} type="file" accept=".zip" className="hidden" onChange={(e) => { setArchivo(e.target.files?.[0] || null); setSimulacion(null); }} />
          <button type="button" onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700 hover:border-slate-300">
            <Upload size={14} />{" "}{archivo ? archivo.name : t("Elegir paquete .zip")}
          </button>
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input type="checkbox" checked={usarExistentes} onChange={(e) => { setUsarExistentes(e.target.checked); setSimulacion(null); }} />
            {t("Si un cliente ya existe (mismo NIF), enlazarlo sin cambiar su ficha")}
          </label>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" disabled={!archivo || !!trabajando} onClick={() => enviar(true)}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold text-slate-800 disabled:opacity-50">
            {trabajando === "simular" ? <Loader2 size={14} className="animate-spin" /> : null}{t("1. Simular (no guarda nada)")}
          </button>
          <button type="button" disabled={!simulacion || !!trabajando} onClick={() => enviar(false)}
            title={!simulacion ? t("Primero simula la importación") : undefined}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
            {trabajando === "importar" ? <Loader2 size={14} className="animate-spin" /> : null}{t("2. Importar")}
          </button>
        </div>
        {simulacion && (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
            <p className="mb-2 flex items-center gap-2 text-sm font-bold text-emerald-800"><CheckCircle2 size={15} />{" "}{t("Simulación correcta: esto es lo que se creará")}</p>
            <Resumen r={simulacion.resumen} />
            {!!simulacion.avisos?.length && <ul className="mt-2 list-disc pl-5 text-xs text-amber-800">{simulacion.avisos.map((a: string, i: number) => <li key={i}>{a}</li>)}</ul>}
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <h3 className="mb-3 text-sm font-bold text-slate-800">{t("Migraciones hechas")}</h3>
        {lotes === null ? <Loader2 size={14} className="animate-spin text-slate-400" /> : lotes.length === 0 ? (
          <p className="text-xs text-slate-400">{t("Todavía no se ha importado nada.")}</p>
        ) : (
          <ul className="space-y-3">
            {lotes.map((l) => (
              <li key={l.id} className="rounded-xl border border-slate-100 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-800">{l.descripcion || l.origen}</p>
                    <p className="text-xs text-slate-500">
                      {l.origen} · {new Date(l.created_at).toLocaleString(locale(), { dateStyle: "short", timeStyle: "short" })} · {l.created_by_nombre || "—"}
                      {l.estado === "deshecho" && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 font-bold text-slate-500">{t("Deshecha")} {l.deshecho_por ? `· ${l.deshecho_por}` : ""}</span>}
                    </p>
                  </div>
                  {l.estado === "completado" && (
                    <button type="button" onClick={() => deshacer(l)} className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold text-red-600 hover:bg-red-50">
                      <RotateCcw size={12} />{" "}{t("Deshacer")}
                    </button>
                  )}
                </div>
                <div className="mt-2"><Resumen r={l.resumen} /></div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
