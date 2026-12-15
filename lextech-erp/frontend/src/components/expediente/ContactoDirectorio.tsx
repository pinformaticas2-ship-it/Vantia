import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@clerk/clerk-react";
import { Mail, Phone, Smartphone, BookUser } from "lucide-react";
import { apiFetch } from "../../lib/api";
import { t } from "../../lib/i18n";

// ── Abogado y procurador enlazados al Directorio (15/12/2026) ───────────────
// Debajo de cada nombre del expediente, su contacto si está en el Directorio
// (mismo nombre, sin tildes ni mayúsculas): teléfono, móvil y correo a un clic,
// y enlace a su ficha. Si no está, un enlace para darlo de alta.

export type FichaDirectorio = {
  id: string; tipo: string; colegio?: string | null; num_colegiado?: string | null; despacho?: string | null;
  email?: string | null; phone_1?: string | null; mobile?: string | null;
} | null;
export type ProfesionalesExpediente = {
  abogado: { nombre: string | null; ficha: FichaDirectorio };
  procurador: { nombre: string | null; ficha: FichaDirectorio };
  contrarios: { id: string; nombre: string; ficha: FichaDirectorio;
    abogado: { nombre: string; ficha: FichaDirectorio } | null; procurador: { nombre: string; ficha: FichaDirectorio } | null }[];
  puedeVerDirectorio: boolean;
};

/** Contactos del Directorio de las personas del expediente; se vuelve a leer cuando cambia `version`. */
export function useProfesionalesExpediente(expedienteId: string, version?: string | null) {
  const { getToken } = useAuth();
  const [datos, setDatos] = useState<ProfesionalesExpediente | null>(null);
  useEffect(() => {
    let vivo = true;
    apiFetch(`/api/expedientes/${expedienteId}/profesionales`, { getToken })
      .then((r) => { if (vivo) setDatos(r?.data || null); })
      .catch(() => {});
    return () => { vivo = false; };
  }, [expedienteId, version, getToken]);
  return datos;
}

const RUTA: Record<string, string> = { ABOGADO: "abogados", PROCURADOR: "procuradores", CONTRARIO: "contrarios" };

export function ContactoDirectorio({ ficha, tipo, puedeVer, compacto }: {
  ficha: FichaDirectorio | undefined; tipo: "ABOGADO" | "PROCURADOR" | "CONTRARIO"; puedeVer?: boolean; compacto?: boolean;
}) {
  if (!puedeVer) return null;
  if (!ficha) {
    if (compacto) return null;
    return (
      <Link to={`/dashboard/${RUTA[tipo]}/new`} className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 hover:text-red-600">
        <BookUser size={11} />{t("No está en el Directorio · añadir")}
      </Link>
    );
  }
  const tel = (n?: string | null) => String(n || "").replace(/[^\d+]/g, "");
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
      {ficha.num_colegiado && <span>{t("Col. nº {n}", { n: ficha.num_colegiado })}{ficha.colegio ? ` · ${ficha.colegio}` : ""}</span>}
      {ficha.phone_1 && <a href={`tel:${tel(ficha.phone_1)}`} className="inline-flex items-center gap-1 hover:text-red-600"><Phone size={11} />{ficha.phone_1}</a>}
      {ficha.mobile && <a href={`tel:${tel(ficha.mobile)}`} className="inline-flex items-center gap-1 hover:text-red-600"><Smartphone size={11} />{ficha.mobile}</a>}
      {ficha.email && <a href={`mailto:${ficha.email}`} className="inline-flex items-center gap-1 hover:text-red-600"><Mail size={11} />{ficha.email}</a>}
      <Link to={`/dashboard/${RUTA[tipo]}/${ficha.id}/edit`} className="inline-flex items-center gap-1 font-semibold text-slate-400 hover:text-red-600">
        <BookUser size={11} />{t("Ficha del Directorio")}
      </Link>
    </div>
  );
}
