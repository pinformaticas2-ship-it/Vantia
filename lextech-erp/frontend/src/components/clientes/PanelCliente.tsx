import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@clerk/clerk-react";
import { X, Mail, Phone, MapPin, Globe, Landmark, FileText, FolderOpen, AlertTriangle, Copy, ExternalLink, Loader2, Copy as CopyIcon } from "lucide-react";
import { safeJson } from "../../lib/api";
import { t } from "../../lib/i18n";
import { aviso } from "../../lib/avisos";
import { formatearIban, ibanValido } from "../../lib/iban";

const nombreCliente = (c: any) => `${c?.first_name || ""} ${c?.last_name || ""}`.trim() || c?.commercial_name || "";
const direccionCliente = (c: any) => [
  c?.address_street,
  [c?.address_cp, c?.address_town].filter(Boolean).join(" "),
  c?.address_province && c.address_province !== c.address_town ? c.address_province : "",
].filter(Boolean).join(", ");
export const telefonoCliente = (c: any) => c?.phone_mobile || c?.phone_1 || c?.phone_2 || c?.phone_3 || "";
const telHref = (v: string) => `tel:${String(v).replace(/[^\d+]/g, "")}`;

/** Texto con los datos del cliente para pegar en un escrito, un correo o un WhatsApp. */
export function datosClienteParaCopiar(c: any): string {
  return [
    nombreCliente(c),
    c?.commercial_name && nombreCliente(c) !== c.commercial_name ? c.commercial_name : "",
    c?.nif_cif ? `${t("NIF / CIF")}: ${c.nif_cif}` : "",
    direccionCliente(c),
    [c?.phone_mobile, c?.phone_1].filter(Boolean).join(" · "),
    c?.email || "",
  ].filter(Boolean).join("\n");
}

export async function copiarDatosCliente(id: string, getToken: (o?: any) => Promise<string | null>) {
  try {
    const token = await getToken({ skipCache: true });
    const res = await fetch(`/api/entities/${id}`, { headers: { Authorization: `Bearer ${token}` } });
    const d = await safeJson(res);
    if (!res.ok) throw new Error(d?.error || t("No se pudo copiar"));
    await navigator.clipboard.writeText(datosClienteParaCopiar(d.data));
    aviso.ok(t("Datos copiados"));
  } catch (e: any) {
    aviso.error(e?.message || t("No se pudo copiar"));
  }
}

const ESTADO_EXP: Record<string, string> = { abierto: "Abierto", cerrado: "Cerrado", suspendido: "Suspendido", archivado: "Archivado" };

/** Ficha resumida del cliente elegido en la lista: contacto, datos y sus expedientes. */
export default function PanelCliente({ id, onCerrar, onCorreo }: { id: string; onCerrar: () => void; onCorreo: () => void }) {
  const { getToken } = useAuth();
  const navigate = useNavigate();
  const [c, setC] = useState<any | null>(null);
  const [exps, setExps] = useState<any[] | null>(null);
  const [error, setError] = useState("");
  const [verCerrados, setVerCerrados] = useState(false);

  useEffect(() => {
    let cancelado = false;
    setC(null); setExps(null); setError(""); setVerCerrados(false);
    (async () => {
      try {
        const token = await getToken({ skipCache: true });
        const h = { headers: { Authorization: `Bearer ${token}` } };
        const [rc, re] = await Promise.all([fetch(`/api/entities/${id}`, h), fetch(`/api/expedientes?clienteId=${id}&limit=100`, h)]);
        const dc = await safeJson(rc); const de = await safeJson(re);
        if (!rc.ok) throw new Error(dc?.error || t("No se pudo cargar el cliente"));
        if (cancelado) return;
        setC(dc.data);
        const lista = (de?.data || []).slice().sort((a: any, b: any) => (a.estado === "abierto" ? 0 : 1) - (b.estado === "abierto" ? 0 : 1));
        setExps(re.ok ? lista : []);
      } catch (e: any) {
        if (!cancelado) setError(e?.message || t("No se pudo cargar el cliente"));
      }
    })();
    return () => { cancelado = true; };
  }, [id, getToken]);

  const Fila = ({ icon: I, children }: { icon: any; children: React.ReactNode }) => (
    <div className="flex items-start gap-2.5 text-xs text-slate-700"><I size={13} className="text-slate-400 mt-0.5 shrink-0" /><div className="min-w-0 flex-1 break-words">{children}</div></div>
  );

  const abiertos = (exps || []).filter(e => e.estado === "abierto");
  const visibles = verCerrados || !abiertos.length ? (exps || []) : abiertos;
  const dir = c ? direccionCliente(c) : "";
  const web = c?.website ? (/^https?:\/\//i.test(c.website) ? c.website : `https://${c.website}`) : "";
  const ibanOk = c?.iban ? ibanValido(c.iban) : null;

  return (
    <aside className="w-[340px] shrink-0 border-l border-slate-200 bg-slate-50/50 flex flex-col min-h-0 animate-card-in" aria-label={t("Ficha")}>
      {!c ? (
        <div className="flex-1 flex items-center justify-center text-xs text-slate-400 gap-2 p-6">
          {error ? <span className="text-red-600">{error}</span> : <><Loader2 size={13} className="animate-spin" />{t("Cargando...")}</>}
        </div>
      ) : (
        <>
          <div className="px-4 py-3 border-b border-slate-200 bg-white flex items-start gap-3">
            {c.photo_url
              ? <img src={c.photo_url} alt="" className="h-10 w-10 rounded-lg object-cover border border-slate-100" />
              : <div className="h-10 w-10 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center text-sm font-bold shrink-0">{((c.first_name || "?")[0] || "?").toUpperCase()}</div>}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-slate-900 leading-tight break-words">{nombreCliente(c)}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                #{c.internal_number || "—"}{c.type ? ` · ${c.type}` : ""}
                {c.client_status === "Baja" && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-red-50 text-red-600 text-[10px] font-bold">{t("Baja")}</span>}
              </p>
            </div>
            <button type="button" onClick={onCerrar} title={t("Cerrar")} className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100"><X size={14} /></button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 flex flex-col gap-5">
            <section className="flex flex-col gap-2">
              {c.nif_cif
                ? <Fila icon={FileText}><span className="text-slate-400">{t("NIF / CIF")}:</span> {c.nif_cif}</Fila>
                : <p className="text-xs text-amber-700 flex items-center gap-1.5"><AlertTriangle size={12} />{t("Sin NIF")}</p>}
              {c.commercial_name && nombreCliente(c) !== c.commercial_name && <Fila icon={Landmark}>{c.commercial_name}</Fila>}
            </section>

            <section className="flex flex-col gap-2">
              <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t("Contacto")}</h4>
              {c.email && <Fila icon={Mail}><button type="button" onClick={onCorreo} className="text-left hover:text-red-600 hover:underline break-all" title={t("Escribirle desde el correo de Dominica")}>{c.email}</button></Fila>}
              {([["phone_mobile", "Móvil"], ["phone_1", "Teléfono"], ["phone_2", "Teléfono 2"], ["phone_3", "Teléfono 3"]] as const).filter(([k]) => c[k]).map(([k, et]) => (
                <Fila key={k} icon={Phone}><a href={telHref(c[k])} className="hover:text-red-600 hover:underline">{c[k]}</a> <span className="text-slate-400">· {t(et)}</span></Fila>
              ))}
              {web && <Fila icon={Globe}><a href={web} target="_blank" rel="noopener noreferrer" className="hover:text-red-600 hover:underline break-all">{c.website}</a></Fila>}
              {dir && (
                <Fila icon={MapPin}>{dir}{" "}
                  <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(dir)}`} target="_blank" rel="noopener noreferrer" className="text-[11px] text-slate-400 hover:text-red-600 hover:underline whitespace-nowrap">{t("Ver en el mapa")}</a>
                </Fila>
              )}
              {!c.email && !telefonoCliente(c) && (
                <p className="text-xs text-amber-700 flex items-center gap-1.5"><AlertTriangle size={12} />{t("No tiene correo ni teléfono.")}{" "}
                  <button type="button" onClick={() => navigate(`/dashboard/clientes/${id}?edit=1`)} className="font-semibold underline">{t("Completar")}</button></p>
              )}
            </section>

            {c.iban && (
              <section className="flex flex-col gap-2">
                <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t("IBAN")}</h4>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs text-slate-800">{formatearIban(c.iban)}</span>
                  <button type="button" title={t("Copiar")} onClick={() => navigator.clipboard.writeText(formatearIban(c.iban)).then(() => aviso.ok(t("Cuenta copiada")), () => aviso.error(t("No se pudo copiar")))}
                    className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-white"><CopyIcon size={12} /></button>
                </div>
                {ibanOk === false && <p className="text-[11px] text-amber-700 flex items-center gap-1"><AlertTriangle size={11} />{t("El IBAN no parece correcto: revisa los dígitos.")}</p>}
              </section>
            )}

            <section className="flex flex-col gap-2">
              <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1">
                <FolderOpen size={11} />{t("Expedientes")}
                {exps && exps.length > 0 && <span className="normal-case tracking-normal font-semibold text-slate-500">· {t("{a} abiertos de {n}", { a: abiertos.length, n: exps.length })}</span>}
              </h4>
              {!exps ? <p className="flex items-center gap-1.5 text-xs text-slate-400"><Loader2 size={12} className="animate-spin" />{t("Buscando sus expedientes…")}</p>
                : !exps.length ? <p className="text-xs text-slate-400">{t("Todavía no tiene expedientes.")}</p>
                : (
                  <>
                    <ul className="flex flex-col divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden bg-white">
                      {visibles.map(e => (
                        <li key={e.id}>
                          <button type="button" onClick={() => navigate(`/dashboard/expedientes/${e.id}`)} className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-start gap-2.5">
                            <FolderOpen size={14} className="text-slate-400 mt-0.5 shrink-0" />
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center gap-2">
                                <span className="font-mono text-[11px] font-semibold text-slate-700">{e.ref_expediente || e.ref_propia || `${e.num_exp}/${e.anio}`}</span>
                                {e.estado !== "abierto" && <span className="text-[10px] text-slate-400">{t(ESTADO_EXP[e.estado] || e.estado)}</span>}
                              </span>
                              <span className="block text-xs text-slate-700 truncate">{e.descripcion || "—"}</span>
                              {e.vinculo_rol && <span className="block text-[11px] text-slate-400 truncate">{t(e.vinculo_rol)}</span>}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                    {abiertos.length > 0 && abiertos.length < exps.length && (
                      <button type="button" onClick={() => setVerCerrados(v => !v)} className="self-start text-[11px] font-semibold text-slate-500 hover:text-red-600">
                        {verCerrados ? t("Ver solo los abiertos") : t("Ver también {n} cerrados o archivados", { n: exps.length - abiertos.length })}
                      </button>
                    )}
                  </>
                )}
            </section>
          </div>

          <div className="px-4 py-3 border-t border-slate-200 bg-white flex items-center gap-2">
            <button type="button" onClick={() => navigate(`/dashboard/clientes/${id}`)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700"><ExternalLink size={12} />{t("Abrir ficha")}</button>
            <button type="button" onClick={() => navigator.clipboard.writeText(datosClienteParaCopiar(c)).then(() => aviso.ok(t("Datos copiados")), () => aviso.error(t("No se pudo copiar")))}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-600 text-xs font-semibold hover:bg-slate-50"><Copy size={12} />{t("Copiar datos")}</button>
          </div>
        </>
      )}
    </aside>
  );
}
