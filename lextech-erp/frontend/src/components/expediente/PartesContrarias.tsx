import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { Check, Loader2, Plus, Trash2, Users } from "lucide-react";
import { apiFetch } from "../../lib/api";
import { aviso, confirmar } from "../../lib/avisos";
import { t } from "../../lib/i18n";
import { ProfesionalInput, useProfesionalesOptions } from "../ProfesionalInput";
import { ConflictoAviso } from "./PartesExtras";
import { ContactoDirectorio, useProfesionalesExpediente } from "./ContactoDirectorio";

// ── Partes contrarias (15/12/2026) ──────────────────────────────────────────
// Antes había un solo contrario (un campo de texto). Ahora una lista, cada una
// con su NIF, su papel en el procedimiento y su abogado y procurador. El
// servidor mantiene al día los campos de siempre del expediente (los que leen
// plantillas, Vistas y la IA): los nombres juntos y los datos de la primera.

export const ROLES_CONTRARIO: { k: string; l: string }[] = [
  { k: "demandado", l: "Demandado" },
  { k: "codemandado", l: "Codemandado" },
  { k: "demandante", l: "Demandante" },
  { k: "interesado", l: "Interesado" },
  { k: "tercero", l: "Tercero" },
  { k: "otro", l: "Otro" },
];
const nombreRol = (k?: string | null) => ROLES_CONTRARIO.find((r) => r.k === k)?.l || "";

type Contrario = { id?: string; nombre: string; nif: string; rol: string; abogado: string; procurador: string; notas: string };
const vacio = (): Contrario => ({ nombre: "", nif: "", rol: "demandado", abogado: "", procurador: "", notas: "" });
const deServidor = (c: any): Contrario => ({
  id: c.id, nombre: c.nombre === "—" ? "" : c.nombre || "", nif: c.nif || "", rol: c.rol || "", abogado: c.abogado || "", procurador: c.procurador || "", notas: c.notas || "",
});

export default function PartesContrarias({ expedienteId, locked, actualizado, onGuardado }: {
  expedienteId: string;
  locked: boolean;
  /** updated_at del expediente: si cambia (p. ej. desde «Editar»), se vuelve a leer la lista. */
  actualizado?: string | null;
  onGuardado: () => void;
}) {
  const { getToken } = useAuth();
  const profOpts = useProfesionalesOptions();
  const [lista, setLista] = useState<Contrario[] | null>(null);
  const [borrador, setBorrador] = useState<Contrario[] | null>(null);
  const [guardando, setGuardando] = useState(false);
  const prof = useProfesionalesExpediente(expedienteId, `${actualizado || ""}|${lista?.length ?? ""}`);

  const cargar = useCallback(async () => {
    const r = await apiFetch(`/api/expedientes/${expedienteId}/contrarios`, { getToken }).catch(() => null);
    setLista(Array.isArray(r?.data) ? r.data.map(deServidor) : []);
  }, [expedienteId, getToken]);
  useEffect(() => { if (!borrador) void cargar(); }, [cargar, actualizado]); // eslint-disable-line react-hooks/exhaustive-deps

  const editar = () => setBorrador((lista && lista.length ? lista : [vacio()]).map((c) => ({ ...c })));
  const cambiar = (i: number, campo: keyof Contrario, v: string) =>
    setBorrador((b) => (b ? b.map((c, k) => (k === i ? { ...c, [campo]: v } : c)) : b));
  const mover = (i: number, d: -1 | 1) => setBorrador((b) => {
    if (!b) return b;
    const j = i + d;
    if (j < 0 || j >= b.length) return b;
    const n = [...b];
    [n[i], n[j]] = [n[j], n[i]];
    return n;
  });

  const guardar = async () => {
    if (!borrador) return;
    const limpios = borrador.filter((c) => c.nombre.trim());
    if (borrador.some((c) => !c.nombre.trim() && (c.nif.trim() || c.abogado.trim() || c.procurador.trim()))) {
      aviso.error(t("Falta el nombre de alguna parte contraria."));
      return;
    }
    setGuardando(true);
    try {
      const r = await apiFetch(`/api/expedientes/${expedienteId}/contrarios`, {
        method: "PUT", getToken, body: JSON.stringify({ contrarios: limpios }),
      });
      setLista((r?.data || []).map(deServidor));
      setBorrador(null);
      onGuardado();
    } catch (e: any) {
      aviso.error(e?.message || t("No se pudieron guardar las partes contrarias."));
    } finally {
      setGuardando(false);
    }
  };

  const quitarTodas = async () => {
    const ok = await confirmar({ titulo: t("¿Quitar todas las partes contrarias del expediente?"), confirmar: t("Quitar"), peligro: true });
    if (!ok) return;
    setBorrador([]);
    setGuardando(true);
    try {
      await apiFetch(`/api/expedientes/${expedienteId}/contrarios`, { method: "PUT", getToken, body: JSON.stringify({ contrarios: [] }) });
      setLista([]);
      setBorrador(null);
      onGuardado();
    } catch (e: any) {
      aviso.error(e?.message || t("No se pudieron guardar las partes contrarias."));
      setBorrador(null);
    } finally {
      setGuardando(false);
    }
  };

  const etiqueta = "block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1";
  const campo = "w-full text-sm border border-slate-200 rounded-xl px-3 py-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-red-400";

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-5 py-3 bg-slate-50 border-b border-slate-100 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Users size={14} className="text-slate-400" />
          <h3 className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">{t("Partes contrarias")}</h3>
          {!!lista?.length && <span className="rounded-full bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">{lista.length}</span>}
        </div>
        {!locked && !borrador && (
          <div className="flex items-center gap-3">
            <button type="button" onClick={editar} className="text-xs font-bold text-red-600 hover:underline">
              {lista?.length ? t("Editar") : t("Añadir parte contraria")}
            </button>
            {!!lista?.length && <button type="button" onClick={quitarTodas} disabled={guardando} className="text-xs font-bold text-slate-400 hover:text-slate-600 disabled:opacity-50">{t("Limpiar")}</button>}
          </div>
        )}
      </div>

      <div className="p-5">
        {lista === null ? (
          <div className="flex justify-center py-6"><Loader2 size={16} className="animate-spin text-slate-300" /></div>
        ) : borrador ? (
          <div className="space-y-4">
            {borrador.map((c, i) => (
              <div key={i} className="rounded-xl border border-slate-200 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    {i === 0 ? t("Parte contraria principal") : t("Parte contraria {n}", { n: i + 1 })}
                  </span>
                  <div className="flex items-center gap-1">
                    {borrador.length > 1 && (
                      <>
                        <button type="button" onClick={() => mover(i, -1)} disabled={i === 0} title={t("Subir")} className="rounded-lg px-2 py-1 text-xs text-slate-400 hover:bg-slate-100 disabled:opacity-30">↑</button>
                        <button type="button" onClick={() => mover(i, 1)} disabled={i === borrador.length - 1} title={t("Bajar")} className="rounded-lg px-2 py-1 text-xs text-slate-400 hover:bg-slate-100 disabled:opacity-30">↓</button>
                      </>
                    )}
                    <button type="button" onClick={() => setBorrador((b) => (b ? b.filter((_, k) => k !== i) : b))} title={t("Quitar")}
                      className="peligro rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 size={13} /></button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                  <div className="sm:col-span-2">
                    <label className={etiqueta}>{t("Nombre o razón social")}</label>
                    <input value={c.nombre} autoFocus={i === borrador.length - 1 && !c.nombre} onChange={(e) => cambiar(i, "nombre", e.target.value)} className={campo} placeholder={t("Nombre o razón social...")} />
                  </div>
                  <div>
                    <label className={etiqueta}>{t("NIF / CIF")}</label>
                    <input value={c.nif} onChange={(e) => cambiar(i, "nif", e.target.value)} className={`${campo} font-mono`} placeholder="B12345678" />
                  </div>
                  <div>
                    <label className={etiqueta}>{t("Papel")}</label>
                    <select value={c.rol} onChange={(e) => cambiar(i, "rol", e.target.value)} className={campo}>
                      <option value="">—</option>
                      {ROLES_CONTRARIO.map((r) => <option key={r.k} value={r.k}>{t(r.l)}</option>)}
                    </select>
                  </div>
                  <div className="sm:col-span-1 xl:col-span-2">
                    <label className={etiqueta}>{t("Abogado contrario")}</label>
                    <ProfesionalInput tipo="ABOGADO" value={c.abogado} onChange={(v) => cambiar(i, "abogado", v)}
                      options={profOpts.abogados} onCreated={profOpts.addAbogado} placeholder={t("Nombre del abogado...")} />
                  </div>
                  <div className="sm:col-span-1 xl:col-span-2">
                    <label className={etiqueta}>{t("Procurador contrario")}</label>
                    <ProfesionalInput tipo="PROCURADOR" value={c.procurador} onChange={(v) => cambiar(i, "procurador", v)}
                      options={profOpts.procuradores} onCreated={profOpts.addProcurador} placeholder={t("Nombre del procurador...")} />
                  </div>
                  <div className="sm:col-span-2 xl:col-span-4">
                    <label className={etiqueta}>{t("Notas")}</label>
                    <input value={c.notas} onChange={(e) => cambiar(i, "notas", e.target.value)} className={campo} placeholder={t("De dónde sale el dato, domicilio, observaciones…")} />
                  </div>
                </div>
                <ConflictoAviso nombre={c.nombre} nif={c.nif} expedienteId={expedienteId} />
              </div>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" onClick={() => setBorrador((b) => [...(b || []), vacio()])}
                className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-slate-300 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50">
                <Plus size={13} />{t("Añadir otra parte contraria")}
              </button>
              <div className="flex gap-2">
                <button type="button" onClick={() => setBorrador(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50">{t("Cancelar")}</button>
                <button type="button" onClick={guardar} disabled={guardando}
                  className="px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-bold hover:bg-red-700 disabled:opacity-50 flex items-center gap-2">
                  {guardando ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}{t("Guardar")}
                </button>
              </div>
            </div>
          </div>
        ) : lista.length ? (
          <div className="space-y-3">
            {lista.map((c, i) => (
              <div key={c.id || i} className="rounded-xl border border-slate-100 bg-slate-50/50 px-4 py-3">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span className="text-sm font-semibold text-slate-800">{c.nombre || t("(sin nombre)")}</span>
                  {c.rol && <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-slate-500 ring-1 ring-slate-200">{t(nombreRol(c.rol) || c.rol)}</span>}
                  {c.nif && <span className="font-mono text-xs text-slate-500">{c.nif}</span>}
                  {i === 0 && lista.length > 1 && <span className="text-[10px] font-semibold text-slate-400">{t("principal")}</span>}
                </div>
                <ContactoDirectorio ficha={prof?.contrarios[i]?.ficha} tipo="CONTRARIO" puedeVer={prof?.puedeVerDirectorio} compacto />
                {(c.abogado || c.procurador || c.notas) && (
                  <div className="mt-1.5 grid gap-x-6 gap-y-1 text-xs text-slate-500 sm:grid-cols-2">
                    {c.abogado && <div>{t("Abogado:")} <span className="text-slate-700">{c.abogado}</span>
                      <ContactoDirectorio ficha={prof?.contrarios[i]?.abogado?.ficha} tipo="ABOGADO" puedeVer={prof?.puedeVerDirectorio} compacto /></div>}
                    {c.procurador && <div>{t("Procurador:")} <span className="text-slate-700">{c.procurador}</span>
                      <ContactoDirectorio ficha={prof?.contrarios[i]?.procurador?.ficha} tipo="PROCURADOR" puedeVer={prof?.puedeVerDirectorio} compacto /></div>}
                    {c.notas && <span className="sm:col-span-2 italic">{c.notas}</span>}
                  </div>
                )}
                <ConflictoAviso nombre={c.nombre} nif={c.nif} expedienteId={expedienteId} />
              </div>
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-10 gap-2 text-slate-300">
            <Users size={28} className="opacity-30" />
            <p className="text-sm font-medium">{t("Sin parte contraria registrada")}</p>
            {!locked && <button type="button" onClick={editar} className="mt-1 text-xs font-bold text-red-500 hover:underline">{t("Añadir parte contraria")}</button>}
          </div>
        )}
      </div>
    </div>
  );
}
