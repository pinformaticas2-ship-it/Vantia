import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@clerk/clerk-react";
import { FolderOpen, Loader2 } from "lucide-react";
import { safeJson } from "../../lib/api";
import { t } from "../../lib/i18n";

export interface ExpedienteDeFicha {
  id: string;
  anio: number;
  num_exp: number;
  ref_expediente: string | null;
  ref_propia: string | null;
  descripcion: string | null;
  estado: string;
  cliente_nombre: string | null;
  juzgado: string | null;
  roles: string[];
}

const ESTADO: Record<string, string> = { abierto: "Abierto", cerrado: "Cerrado", suspendido: "Suspendido", archivado: "Archivado" };

/** Expedientes en los que aparece una ficha del Directorio (por su nombre) y con qué papel. */
export default function ExpedientesDeFicha({ fichaId, compacto, onCargados }: {
  fichaId: string;
  compacto?: boolean;
  onCargados?: (n: number) => void;
}) {
  const { getToken } = useAuth();
  const navigate = useNavigate();
  const [lista, setLista] = useState<ExpedienteDeFicha[] | null>(null);
  const [error, setError] = useState("");
  const [verCerrados, setVerCerrados] = useState(false);

  useEffect(() => {
    let cancelado = false;
    setLista(null); setError("");
    (async () => {
      try {
        const token = await getToken({ skipCache: true });
        const res = await fetch(`/api/directorio/${fichaId}/expedientes`, { headers: { Authorization: `Bearer ${token}` } });
        const d = await safeJson(res);
        if (!res.ok) throw new Error(d.error || t("No se pudieron cargar los expedientes"));
        if (!cancelado) { setLista(d.data || []); onCargados?.((d.data || []).length); }
      } catch (e: any) {
        if (!cancelado) setError(e.message || t("No se pudieron cargar los expedientes"));
      }
    })();
    return () => { cancelado = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fichaId, getToken]);

  if (error) return <p className="text-xs text-red-600">{error}</p>;
  if (!lista) return <p className="flex items-center gap-1.5 text-xs text-slate-400"><Loader2 size={12} className="animate-spin" />{t("Buscando sus expedientes…")}</p>;
  if (!lista.length) return (
    <p className="text-xs text-slate-400 leading-relaxed">
      {t("No aparece en ningún expediente. Se relaciona por el nombre: si en un expediente está escrito de otra forma, no saldrá aquí.")}
    </p>
  );

  const abiertos = lista.filter(e => e.estado === "abierto");
  const resto = lista.filter(e => e.estado !== "abierto");
  const visibles = verCerrados || !abiertos.length ? lista : abiertos;

  return (
    <div className="flex flex-col gap-1.5">
      <ul className={`flex flex-col divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden ${compacto ? "" : "bg-white"}`}>
        {visibles.map(e => {
          const ref = e.ref_expediente || e.ref_propia || `${e.num_exp}/${e.anio}`;
          return (
            <li key={e.id}>
              <button type="button" onClick={() => navigate(`/dashboard/expedientes/${e.id}`)}
                className="w-full text-left px-3 py-2 hover:bg-slate-50 transition-colors flex items-start gap-2.5">
                <FolderOpen size={14} className="text-slate-400 mt-0.5 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="font-mono text-[11px] font-semibold text-slate-700">{ref}</span>
                    {e.estado !== "abierto" && <span className="text-[10px] text-slate-400">{t(ESTADO[e.estado] || e.estado)}</span>}
                  </span>
                  <span className="block text-xs text-slate-700 truncate">{e.cliente_nombre || e.descripcion || "—"}</span>
                  <span className="block text-[11px] text-slate-400 truncate">
                    {e.roles.map(r => t(r)).join(" · ")}{e.juzgado ? ` · ${e.juzgado}` : ""}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {abiertos.length > 0 && resto.length > 0 && (
        <button type="button" onClick={() => setVerCerrados(v => !v)} className="self-start text-[11px] font-semibold text-slate-500 hover:text-red-600">
          {verCerrados ? t("Ver solo los abiertos") : t("Ver también {n} cerrados o archivados", { n: resto.length })}
        </button>
      )}
    </div>
  );
}
