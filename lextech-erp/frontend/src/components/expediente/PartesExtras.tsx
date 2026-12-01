import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@clerk/clerk-react";
import { AlertTriangle, FileText, FolderOpen, Mail, MessageCircle, Phone } from "lucide-react";
import { apiFetch } from "../../lib/api";
import { t } from "../../lib/i18n";

// ── Partes del expediente (01/12/2026) ──────────────────────────────────────

const soloDigitos = (s: string) => String(s || "").replace(/\D/g, "");
export function enlaceWhatsApp(tel: string) {
  let d = soloDigitos(tel);
  if (d.length === 9) d = `34${d}`;
  return d.length >= 10 ? `https://wa.me/${d}` : null;
}

/**
 * Conflicto de intereses: avisa si la parte contraria (por nombre o NIF) es
 * cliente del despacho o lo es en otro expediente.
 */
export function ConflictoAviso({ nombre, nif, expedienteId }: { nombre: string; nif?: string | null; expedienteId: string }) {
  const { getToken } = useAuth();
  const [r, setR] = useState<{ clientes: any[]; expedientes: any[] } | null>(null);
  useEffect(() => {
    if (String(nombre || "").trim().length < 4 && String(nif || "").trim().length < 8) { setR(null); return; }
    const tmr = setTimeout(() => {
      apiFetch(`/api/expedientes/conflicto?nombre=${encodeURIComponent(nombre || "")}&nif=${encodeURIComponent(nif || "")}&expediente=${expedienteId}`, { getToken })
        .then((x) => setR(x?.data || null)).catch(() => setR(null));
    }, 400);
    return () => clearTimeout(tmr);
  }, [nombre, nif, expedienteId, getToken]);
  if (!r || (!r.clientes.length && !r.expedientes.length)) return null;
  return (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
      <p className="font-bold flex items-center gap-1.5"><AlertTriangle size={15} />{t("Posible conflicto de intereses")}</p>
      <p className="text-xs mt-0.5">{t("La parte contraria coincide con alguien del despacho. Compruébalo antes de seguir.")}</p>
      <ul className="mt-1.5 space-y-0.5 text-xs">
        {r.clientes.map((c) => (
          <li key={c.id}>· {t("Es cliente:")} <Link className="font-semibold underline" to={`/dashboard/clientes/${c.id}`}>{c.nombre}</Link>{c.nif_cif ? ` (${c.nif_cif})` : ""}</li>
        ))}
        {r.expedientes.map((e) => (
          <li key={e.id}>· {t("Cliente en el expediente")} <Link className="font-semibold underline" to={`/dashboard/expedientes/${e.id}`}>{e.anio}/{e.num_exp}</Link>{e.descripcion ? ` — ${e.descripcion}` : ""}</li>
        ))}
      </ul>
    </div>
  );
}

/** Contacto rápido con el cliente y lo demás que tiene en el despacho. */
export function ClienteRapido({ cliente, expedienteId }: { cliente: any; expedienteId: string }) {
  const { getToken } = useAuth();
  const [otros, setOtros] = useState<any[] | null>(null);
  useEffect(() => {
    if (!cliente?.id) return;
    apiFetch(`/api/expedientes?clienteId=${cliente.id}&limit=20`, { getToken })
      .then((r) => setOtros((r?.data || []).filter((e: any) => e.id !== expedienteId))).catch(() => setOtros([]));
  }, [cliente?.id, expedienteId, getToken]);
  if (!cliente) return null;
  const tel = cliente.phone_mobile || cliente.phone_1 || cliente.phone_2 || "";
  const wa = tel ? enlaceWhatsApp(tel) : null;
  const btn = "inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50";
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {tel && <a className={btn} href={`tel:${soloDigitos(tel)}`}><Phone size={12} />{t("Llamar")}</a>}
        {wa && <a className={btn} href={wa} target="_blank" rel="noopener noreferrer"><MessageCircle size={12} className="text-emerald-600" />WhatsApp</a>}
        {cliente.email && <a className={btn} href={`mailto:${cliente.email}`}><Mail size={12} />{t("Correo")}</a>}
        <Link className={btn} to={`/dashboard/clientes/${cliente.id}`}><FileText size={12} />{t("Ficha del cliente")}</Link>
      </div>
      {otros && otros.length > 0 && (
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">{t("Otros expedientes del cliente")} · {otros.length}</p>
          <ul className="space-y-1">
            {otros.slice(0, 6).map((e) => (
              <li key={e.id}>
                <Link to={`/dashboard/expedientes/${e.id}`} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50">
                  <FolderOpen size={13} className="text-slate-400 shrink-0" />
                  <span className="font-mono text-xs text-slate-500">{e.anio}/{e.num_exp}</span>
                  <span className="truncate text-slate-700">{e.descripcion || "—"}</span>
                  <span className="ml-auto text-[10px] font-bold uppercase text-slate-400">{t(e.estado === "abierto" ? "Abierto" : e.estado === "cerrado" ? "Cerrado" : e.estado === "archivado" ? "Archivado" : e.estado === "suspendido" ? "Suspendido" : e.estado || "")}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
