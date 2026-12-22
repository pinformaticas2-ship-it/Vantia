import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@clerk/clerk-react";
import { X, Link2, Loader2, Check, FolderOpen } from "lucide-react";
import { safeJson } from "../../lib/api";
import { t } from "../../lib/i18n";
import { aviso } from "../../lib/avisos";

export interface GrupoSinCliente {
  nombre: string;
  expedientes: { id: string; ref: string; descripcion: string | null; estado: string }[];
  candidatos: { id: string; nombre: string; nif_cif: string | null; estado: string | null }[];
}

/** Expedientes con el nombre del cliente escrito pero sin enlazar a su ficha. */
export default function ExpedientesSinCliente({ grupos, onCerrar, onEnlazados }: {
  grupos: GrupoSinCliente[]; onCerrar: () => void; onEnlazados: () => void;
}) {
  const { getToken } = useAuth();
  const navigate = useNavigate();
  const [enlazando, setEnlazando] = useState<string | null>(null);
  const [hechos, setHechos] = useState<Record<string, string>>({});

  const enlazar = async (g: GrupoSinCliente, clienteId: string, nombreCliente: string) => {
    setEnlazando(g.nombre);
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/entities/${clienteId}/enlazar-expedientes`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ expedienteIds: g.expedientes.map(e => e.id) }),
      });
      const d = await safeJson(res);
      if (!res.ok) throw new Error(d?.error || t("No se pudieron enlazar"));
      setHechos(h => ({ ...h, [g.nombre]: nombreCliente }));
      if (d.saltados) aviso.info(t("{n} ya los había enlazado otra persona a otro cliente; esos no se han tocado.", { n: d.saltados }));
      else aviso.ok(t("Expedientes enlazados"));
      onEnlazados();
    } catch (e: any) {
      aviso.error(e?.message || t("No se pudieron enlazar"));
    } finally {
      setEnlazando(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/40 backdrop-blur-sm px-4" onClick={onCerrar}>
      <div className="w-full max-w-xl max-h-[80vh] flex flex-col rounded-2xl bg-white border border-slate-200 shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="px-5 py-4 border-b border-slate-100 flex items-start gap-3">
          <div className="flex-1">
            <h3 className="text-base font-bold text-slate-900">{t("Expedientes sin cliente enlazado")}</h3>
            <p className="text-xs text-slate-500 mt-1">{t("Tienen el nombre del cliente escrito, pero no están unidos a su ficha: por eso no salen en la ficha del cliente ni en su cuenta. Si hay un cliente con ese nombre, enlázalos con un clic.")}</p>
          </div>
          <button type="button" onClick={onCerrar} className="p-1 rounded text-slate-400 hover:text-slate-700"><X size={15} /></button>
        </div>
        <ul className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100">
          {grupos.map(g => (
            <li key={g.nombre} className="px-5 py-3 flex flex-col gap-1.5">
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-800 truncate">{g.nombre}</p>
                  <p className="text-[11px] text-slate-400">{g.expedientes.length === 1 ? t("1 expediente") : t("{n} expedientes", { n: g.expedientes.length })}</p>
                </div>
                {hechos[g.nombre] ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700"><Check size={12} />{t("Enlazados a {n}", { n: hechos[g.nombre] })}</span>
                ) : g.candidatos.length > 0 ? (
                  <div className="flex flex-col items-end gap-1">
                    {g.candidatos.slice(0, 3).map(c => (
                      <button key={c.id} type="button" disabled={!!enlazando} onClick={() => void enlazar(g, c.id, c.nombre)}
                        title={t("Enlazar estos expedientes a este cliente")}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                        {enlazando === g.nombre ? <Loader2 size={12} className="animate-spin" /> : <Link2 size={12} />}
                        {t("Enlazar a {n}", { n: c.nombre })}{c.nif_cif ? ` · ${c.nif_cif}` : ""}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="text-[11px] text-slate-400 text-right max-w-[180px]">{t("No hay ningún cliente con este nombre. Ábrelo y elige el cliente, o dalo de alta.")}</span>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {g.expedientes.slice(0, 6).map(e => (
                  <button key={e.id} type="button" onClick={() => navigate(`/dashboard/expedientes/${e.id}`)}
                    title={e.descripcion || ""}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 text-[11px] text-slate-600 hover:border-red-300 hover:text-red-700">
                    <FolderOpen size={10} />{e.ref}
                  </button>
                ))}
                {g.expedientes.length > 6 && <span className="text-[11px] text-slate-400">+{g.expedientes.length - 6}</span>}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
