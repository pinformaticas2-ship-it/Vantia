import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@clerk/clerk-react";
import { ChevronRight, HeartHandshake } from "lucide-react";
import { apiFetch } from "../lib/api";
import { t } from "../lib/i18n";

// Ficha del cliente → de qué oportunidad del CRM salió (01/12/2026). Antes, al
// convertir una oportunidad en cliente, desde la ficha no había forma de volver
// a su historial de llamadas, notas y cuestionario. Si no hay ninguna (o no se
// tiene permiso), no se muestra nada.

interface Op {
  id: string; nombre: string; estado: "abierta" | "ganada" | "perdida" | "abandonada";
  etapa_nombre: string | null; valor_estimado: string | null; created_at: string; origen: string;
}
const ESTADO: Record<Op["estado"], { label: string; cls: string }> = {
  abierta: { label: "Abierta", cls: "bg-sky-50 text-sky-700" },
  ganada: { label: "Ganada", cls: "bg-emerald-50 text-emerald-700" },
  perdida: { label: "Perdida", cls: "bg-rose-50 text-rose-700" },
  abandonada: { label: "Abandonada", cls: "bg-slate-100 text-slate-600" },
};

export default function OportunidadesCliente({ clientId }: { clientId: string }) {
  const { getToken } = useAuth();
  const [lista, setLista] = useState<Op[]>([]);
  useEffect(() => {
    let vivo = true;
    apiFetch(`/api/crm/oportunidades?cliente=${encodeURIComponent(clientId)}&estado=todas`, { getToken })
      .then((r) => { if (vivo && Array.isArray(r?.data)) setLista(r.data); })
      .catch(() => {});
    return () => { vivo = false; };
  }, [clientId, getToken]);
  if (!lista.length) return null;
  return (
    <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50 px-5 py-3">
        <HeartHandshake size={14} className="text-slate-400" />
        <h3 className="text-[11px] font-bold uppercase tracking-widest text-slate-500">{t("En el CRM")}</h3>
      </div>
      <ul className="divide-y divide-slate-100">
        {lista.map((o) => (
          <li key={o.id}>
            <Link to={`/dashboard/crm?o=${o.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-slate-50">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-slate-800">{o.nombre}</p>
                <p className="text-xs text-slate-500">
                  {o.etapa_nombre ? `${t(o.etapa_nombre)} · ` : ""}{t("desde el {fecha}", { fecha: new Date(o.created_at).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" }) })}
                  {o.valor_estimado != null && Number(o.valor_estimado) > 0 ? ` · ${Number(o.valor_estimado).toLocaleString("es-ES", { style: "currency", currency: "EUR" })}` : ""}
                </p>
              </div>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${ESTADO[o.estado]?.cls || ""}`}>{t(ESTADO[o.estado]?.label || o.estado)}</span>
              <ChevronRight size={15} className="shrink-0 text-slate-300" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
