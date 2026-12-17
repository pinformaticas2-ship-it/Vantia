import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@clerk/clerk-react";
import { Loader2, Plus, UserPlus, Users, X } from "lucide-react";
import { apiFetch } from "../../lib/api";
import { aviso, confirmar } from "../../lib/avisos";
import { t } from "../../lib/i18n";
import { comprobarBorrado, comprobarRespuesta } from "../../lib/useUndoDelete";

// ── Otros clientes del expediente (11/12/2026) ─────────────────────────────
// Además del titular, otros clientes del despacho que intervienen (p. ej. dos
// familiares en unas medidas de apoyo). El expediente sale también en la
// pestaña «Expedientes» de su ficha, marcado como vinculado.

type Vinculado = { cliente_id: string; rol: string | null; nombre: string; nif_cif: string | null; internal_number: number | null };

export default function ClientesVinculados({ expedienteId, titularId, clientes, locked = false }: {
  expedienteId: string; titularId?: string | null; clientes: any[]; locked?: boolean;
}) {
  const { getToken } = useAuth();
  const [lista, setLista] = useState<Vinculado[] | null>(null);
  const [anadiendo, setAnadiendo] = useState(false);
  const [elegido, setElegido] = useState("");
  const [rol, setRol] = useState("");
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(async () => {
    const r = await apiFetch(`/api/expedientes/${expedienteId}/clientes-vinculados`, { getToken }).catch(() => null);
    setLista(r?.data || []);
  }, [expedienteId, getToken]);
  useEffect(() => { cargar(); }, [cargar]);

  const opciones = useMemo(() => {
    const ya = new Set([titularId, ...(lista || []).map((v) => v.cliente_id)]);
    return (clientes || [])
      .filter((c) => c?.id && !ya.has(c.id))
      .map((c) => ({ id: c.id, nombre: c.commercial_name || [c.first_name, c.last_name].filter(Boolean).join(" "), nif: c.nif_cif }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
  }, [clientes, lista, titularId]);

  const anadir = async () => {
    if (!elegido) return;
    setGuardando(true);
    try {
      await apiFetch(`/api/expedientes/${expedienteId}/clientes-vinculados`, {
        method: "POST", getToken, body: JSON.stringify({ cliente_id: elegido, rol: rol.trim() || null }),
      });
      setAnadiendo(false); setElegido(""); setRol("");
      await cargar();
    } catch (e: any) {
      aviso.error(e?.message || t("No se pudo vincular el cliente."));
    } finally {
      setGuardando(false);
    }
  };

  const quitar = async (v: Vinculado) => {
    const ok = await confirmar({ titulo: t("¿Desvincular a {n} del expediente?", { n: v.nombre }), confirmar: t("Desvincular"), peligro: true });
    if (!ok) return;
    try {
      comprobarRespuesta(await apiFetch(`/api/expedientes/${expedienteId}/clientes-vinculados/${v.cliente_id}`, { method: "DELETE", getToken }));
      await cargar();
    } catch (e: any) {
      aviso.error(e?.message || t("No se pudo desvincular."));
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="flex items-center gap-2 text-sm font-bold text-slate-800"><Users size={15} className="text-slate-400" />{" "}{t("Otros clientes del expediente")}</h3>
        {!locked && !anadiendo && (
          <button type="button" onClick={() => setAnadiendo(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:border-slate-300">
            <UserPlus size={12} />{" "}{t("Vincular cliente")}
          </button>
        )}
      </div>
      {lista === null ? (
        <div className="text-xs text-slate-400"><Loader2 size={12} className="inline animate-spin" />{" "}{t("Cargando…")}</div>
      ) : lista.length === 0 && !anadiendo ? (
        <p className="text-xs text-slate-400">{t("Solo interviene el cliente titular.")}</p>
      ) : (
        <ul className="space-y-2">
          {lista.map((v) => (
            <li key={v.cliente_id} className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2">
              <Link to={`/dashboard/clientes/${v.cliente_id}`} className="min-w-0 text-sm font-semibold text-slate-800 hover:underline">
                {v.nombre}
                <span className="ml-2 text-xs font-normal text-slate-500">
                  {[v.rol ? t(v.rol) : null, v.nif_cif, v.internal_number != null ? `nº ${v.internal_number}` : null].filter(Boolean).join(" · ")}
                </span>
              </Link>
              {!locked && (
                <button type="button" onClick={() => quitar(v)} title={t("Desvincular")} className="rounded-lg p-1 text-slate-400 hover:bg-red-50 hover:text-red-600">
                  <X size={14} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {anadiendo && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="min-w-[220px] flex-1 text-xs font-semibold text-slate-500">
            {t("Cliente")}
            <select value={elegido} onChange={(e) => setElegido(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800">
              <option value="">{t("Elige un cliente…")}</option>
              {opciones.map((o) => <option key={o.id} value={o.id}>{o.nombre}{o.nif ? ` · ${o.nif}` : ""}</option>)}
            </select>
          </label>
          <label className="w-48 text-xs font-semibold text-slate-500">
            {t("Papel (opcional)")}
            <input value={rol} onChange={(e) => setRol(e.target.value)} placeholder={t("Interviniente")} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-800" />
          </label>
          <button type="button" disabled={!elegido || guardando} onClick={anadir}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
            {guardando ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}{" "}{t("Vincular")}
          </button>
          <button type="button" onClick={() => { setAnadiendo(false); setElegido(""); setRol(""); }} className="rounded-xl px-3 py-2 text-xs font-bold text-slate-500 hover:bg-slate-50">{t("Cancelar")}</button>
        </div>
      )}
    </div>
  );
}
