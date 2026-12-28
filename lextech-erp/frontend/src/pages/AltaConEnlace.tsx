import React, { useEffect, useState, useCallback } from "react";
import { Spinner } from "../components/Spinner";
import { useAuth } from "@clerk/clerk-react";
import { Link2, Plus, Trash2, Copy, Check, Loader2, AlertCircle, RefreshCw, Clock, User, Tag, AlertTriangle, Inbox, UserPlus, X } from "lucide-react";
import { Link as RouterLink } from "react-router-dom";
import { safeJson } from "../lib/api";
import { UndoToast } from "../components/UndoToast";
import { useUndoDelete, sinBorrandose, comprobarBorrado } from "../lib/useUndoDelete";
import { t } from '../lib/i18n';

interface InviteLink {
  id: string;
  token: string;
  label: string;
  status: "pendiente" | "recibido" | "completado" | "descartado" | "expirado";
  client_id?: string | null;
  datos?: DatosCliente | null;
  creator_name: string;
  client_name: string | null;
  created_at: string;
  expires_at: string;
  used_at: string | null;
}

type DatosCliente = { first_name?: string | null; last_name?: string | null; email?: string | null; telefono?: string | null; nif_cif?: string | null; observaciones?: string | null; dni_image_url?: string | null };

const CAMPOS: [keyof DatosCliente, string][] = [
  ["first_name", "Nombre"], ["last_name", "Apellidos"], ["nif_cif", "DNI / NIF"],
  ["telefono", "Teléfono"], ["email", "Email"], ["observaciones", "Observaciones"],
];

/** Lo que mandó el cliente, para revisarlo y corregirlo antes de crear la ficha. */
function RevisarSolicitud({ link, onHecho }: { link: InviteLink; onHecho: () => void }) {
  const { getToken } = useAuth();
  const [d, setD] = useState<DatosCliente>({ ...(link.datos || {}) });
  const [ocupado, setOcupado] = useState<"" | "aceptar" | "descartar">("");
  const [error, setError] = useState<string | null>(null);
  const [creado, setCreado] = useState<string | null>(null);
  const enviar = async (accion: "aceptar" | "descartar") => {
    setOcupado(accion); setError(null);
    try {
      const token = await getToken();
      const res = await fetch(`/api/clientes/invites/${link.id}/${accion}`, {
        method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(accion === "aceptar" ? d : {}),
      });
      const r = await safeJson(res);
      if (!res.ok) throw new Error(t(r?.error || "No se pudo guardar."));
      if (accion === "aceptar") setCreado(r.data?.client_id || null);
      else onHecho();
    } catch (e: any) {
      setError(e.message);
      if (/Otra persona|ya se ha/.test(e.message || "")) onHecho();
    } finally {
      setOcupado("");
    }
  };
  if (creado) return (
    <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
      <Check className="h-4 w-4" />{t("Cliente creado.")}
      <RouterLink to={`/dashboard/clientes/${creado}`} className="font-bold underline">{t("Abrir su ficha")}</RouterLink>
      <button type="button" onClick={onHecho} className="ml-auto font-semibold text-emerald-700 hover:underline">{t("Hecho")}</button>
    </div>
  );
  return (
    <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/60 p-3">
      <p className="mb-2 text-xs font-semibold text-amber-800">{t("Revisa los datos que ha enviado. Puedes corregirlos antes de crear el cliente.")}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {CAMPOS.map(([k, l]) => (
          <label key={k} className={k === "observaciones" ? "sm:col-span-2" : ""}>
            <span className="text-[11px] font-bold text-slate-500">{t(l)}</span>
            {k === "observaciones"
              ? <textarea value={d[k] || ""} rows={2} onChange={(e) => setD({ ...d, [k]: e.target.value })} className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-700" />
              : <input value={d[k] || ""} onChange={(e) => setD({ ...d, [k]: e.target.value })} className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-700" />}
          </label>
        ))}
      </div>
      {link.datos?.dni_image_url && (
        <a href={link.datos.dni_image_url} target="_blank" rel="noreferrer" className="mt-2 inline-block text-xs font-semibold text-blue-600 hover:underline">{t("Ver la foto del DNI que ha adjuntado")}</a>
      )}
      {error && <p className="peligro mt-2 text-xs text-red-600">{error}</p>}
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <button type="button" disabled={!!ocupado} onClick={() => void enviar("descartar")}
          className="peligro inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-white disabled:opacity-50">
          {ocupado === "descartar" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <X className="h-3.5 w-3.5" />}{t("Descartar")}
        </button>
        <button type="button" disabled={!!ocupado || !String(d.first_name || "").trim()} onClick={() => void enviar("aceptar")}
          className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50">
          {ocupado === "aceptar" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />}{t("Crear cliente")}
        </button>
      </div>
    </div>
  );
}

function fmtDate(d: string | null) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("es-ES", {
    day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

function baseUrl() {
  return window.location.origin;
}

const STATUS_BADGE: Record<string, string> = {
  pendiente:  "bg-slate-100 text-slate-600",
  recibido:   "bg-amber-100 text-amber-700",
  completado: "bg-emerald-100 text-emerald-700",
  descartado: "bg-slate-100 text-slate-400",
  expirado:   "bg-slate-100 text-slate-500",
};
const STATUS_TEXTO: Record<string, string> = {
  pendiente: "Esperando al cliente", recibido: "Por revisar", completado: "Cliente creado",
  descartado: "Descartado", expirado: "Caducado",
};

export default function AltaConEnlace() {
  const { getToken } = useAuth();
  const [links, setLinks] = useState<InviteLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [label, setLabel] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const { pending: pendingLinkDelete, startDelete: startLinkDelete, undo: undoLinkDelete, dismiss: dismissLinkDelete } = useUndoDelete<InviteLink>({
    onDelete: async (id: string) => {
      const token = await getToken();
      await comprobarBorrado(await fetch(`/api/clientes/invites/${id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      }));
    },
    onError: () => { void fetchLinks(); },
  });

  const fetchLinks = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const token = await getToken();
      const res = await fetch("/api/clientes/invites", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const d = await safeJson(res);
      if (res.ok) setLinks(sinBorrandose(d.data || []));
      else throw new Error(d.error || t("Error al cargar los enlaces"));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => { fetchLinks(); }, [fetchLinks]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setCreating(true);
      const token = await getToken();
      const res = await fetch("/api/clientes/invites", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ label: label.trim() }),
      });
      const d = await safeJson(res);
      if (!res.ok) throw new Error(d.error || t("Error al crear el enlace"));
      setLabel("");
      await fetchLinks();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = (id: string) => {
    const link = links.find(l => l.id === id);
    if (!link) return;
    setConfirmDeleteId(null);
    setLinks(prev => prev.filter(l => l.id !== id));
    startLinkDelete(id, link);
  };

  const handleUndoLink = () => {
    const item = undoLinkDelete();
    if (item) setLinks(prev => [...prev, item]);
  };

  const porRevisar = links.filter((l) => l.status === "recibido").length;

  const handleCopy = (token: string) => {
    const url = `${baseUrl()}/formulario-cliente/${token}`;
    navigator.clipboard.writeText(url).then(() => {
      setCopied(token);
      setTimeout(() => setCopied(null), 2000);
    });
  };

  return (
    <div className="p-6 max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex items-center gap-3 mb-6">
        <div className="p-2.5 bg-blue-50 rounded-xl">
          <Link2 className="w-6 h-6 text-blue-600" />
        </div>
        <div>
          <h1 className="text-xl font-semibold text-slate-800">{t("Alta con enlace")}</h1>
          <p className="text-sm text-slate-500">{t("Genera un enlace único para que el cliente rellene sus datos. Antes de crear su ficha, los revisas aquí.")}</p>
        </div>
      </div>

      {/* Formulario nuevo enlace */}
      <form onSubmit={handleCreate} className="bg-white border border-slate-200 rounded-xl p-5 mb-6 shadow-sm">
        <h2 className="text-sm font-semibold text-slate-700 mb-3">{t("Nuevo enlace de alta")}</h2>
        <div className="flex gap-3">
          <div className="flex-1">
            <input
              type="text"
              value={label}
              onChange={e => setLabel(e.target.value)}
              placeholder={t("Etiqueta opcional (ej: Juan García - Divorcio)")}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              maxLength={100}
            />
          </div>
          <button
            type="submit"
            disabled={creating}
            className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors"
          >
            {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}{t("Generar enlace")}</button>
        </div>
        <p className="text-xs text-slate-400 mt-2">{t("El enlace estará activo durante 30 días y solo puede usarse una vez.")}</p>
      </form>

      {porRevisar > 0 && (
        <div className="flex items-center gap-2 p-3 mb-4 rounded-lg border border-amber-200 bg-amber-50 text-sm text-amber-800">
          <Inbox className="w-4 h-4 shrink-0" />
          {porRevisar === 1 ? t("Un cliente ha enviado sus datos. Revísalos abajo para crear su ficha.") : t("{n} clientes han enviado sus datos. Revísalos abajo para crear sus fichas.", { n: porRevisar })}
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="peligro flex items-center gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700 mb-4">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}

      {/* Lista */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100">
          <h2 className="text-sm font-semibold text-slate-700">
            {loading ? t("Cargando...") : t("{length} enlace{v}", { length: links.length, v: links.length !== 1 ? "s" : "" })}
          </h2>
          <button
            onClick={fetchLinks}
            disabled={loading}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>

        {loading ? (
          <div className="flex flex-col items-center justify-center py-12">
            <Spinner size="md" label={t("Cargando enlaces...")} />
          </div>
        ) : links.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-slate-400">
            <Link2 className="w-8 h-8 mb-2 opacity-30" />
            <p className="text-sm">{t("No hay enlaces generados aún.")}</p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {links.map(link => {
              const url = `${baseUrl()}/formulario-cliente/${link.token}`;
              const isExpired = link.status === "pendiente" && new Date(link.expires_at) < new Date();
              const effectiveStatus = isExpired ? "expirado" : link.status;
              return (
                <li key={link.id} className="px-5 py-4 hover:bg-slate-50 transition-colors">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1 min-w-0">
                      {/* Etiqueta y estado */}
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        {link.label ? (
                          <span className="flex items-center gap-1 text-sm font-medium text-slate-800">
                            <Tag className="w-3.5 h-3.5 text-slate-400" />
                            {link.label}
                          </span>
                        ) : (
                          <span className="text-sm text-slate-400 italic">{t("Sin etiqueta")}</span>
                        )}
                        <span className={`px-2 py-0.5 text-xs font-medium rounded-full ${STATUS_BADGE[effectiveStatus]}`}>
                          {t(STATUS_TEXTO[effectiveStatus] || effectiveStatus)}
                        </span>
                      </div>

                      {/* URL */}
                      {link.status === "pendiente" && !isExpired && (
                        <p className="text-xs font-mono text-slate-500 truncate mb-2">{url}</p>
                      )}

                      {link.status === "recibido" && (
                        <p className="flex items-center gap-1 text-xs text-amber-700 mb-1">
                          <User className="w-3.5 h-3.5" />{t("Enviado por:")}{" "}<strong>{[link.datos?.first_name, link.datos?.last_name].filter(Boolean).join(" ")}</strong>
                          {link.used_at && ` · ${fmtDate(link.used_at)}`}
                        </p>
                      )}
                      {/* Info de uso */}
                      {link.status === "completado" && link.client_name && (
                        <p className="flex items-center gap-1 text-xs text-emerald-600 mb-1">
                          <User className="w-3.5 h-3.5" />{t("Cliente:")}{" "}{link.client_id ? <RouterLink to={`/dashboard/clientes/${link.client_id}`} className="font-bold hover:underline">{link.client_name}</RouterLink> : <strong>{link.client_name}</strong>}
                          {link.used_at && ` · ${fmtDate(link.used_at)}`}
                        </p>
                      )}

                      {/* Fechas */}
                      <div className="flex items-center gap-3 text-xs text-slate-400">
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3" />{t("Creado")}{" "}{fmtDate(link.created_at)}
                        </span>
                        {link.status === "pendiente" && !isExpired && (
                          <span>{t("Expira")}{" "}{fmtDate(link.expires_at)}</span>
                        )}
                      </div>
                    </div>

                    {/* Acciones */}
                    <div className="flex items-center gap-1 shrink-0">
                      {link.status === "pendiente" && !isExpired && (
                        <button
                          onClick={() => handleCopy(link.token)}
                          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-600 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors"
                        >
                          {copied === link.token ? (
                            <><Check className="w-3.5 h-3.5" />{" "}{t("Copiado")}</>
                          ) : (
                            <><Copy className="w-3.5 h-3.5" />{" "}{t("Copiar enlace")}</>
                          )}
                        </button>
                      )}
                      <button
                        onClick={() => setConfirmDeleteId(link.id)}
                        className="peligro p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  {link.status === "recibido" && <RevisarSolicitud link={link} onHecho={() => void fetchLinks()} />}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {confirmDeleteId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-sm mx-4 p-6">
            <div className="flex items-start gap-3 mb-4">
              <div className="p-2 bg-red-100 rounded-xl shrink-0">
                <AlertTriangle size={18} className="peligro text-red-600" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-sm">{t("¿Eliminar este enlace?")}</h3>
                <p className="text-xs text-slate-500 mt-1">{t("Si el cliente aún no lo ha usado, quedará invalidado. Tendrás 15 segundos para deshacer.")}</p>
              </div>
            </div>
            <div className="flex gap-2 justify-end">
              <button onClick={() => setConfirmDeleteId(null)} className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg">{t("Cancelar")}</button>
              <button onClick={() => handleDelete(confirmDeleteId!)} className="peligro px-4 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg active:scale-95">{t("Eliminar")}</button>
            </div>
          </div>
        </div>
      )}

      {pendingLinkDelete && (
        <UndoToast
          message="Enlace eliminado"
          startedAt={pendingLinkDelete.startedAt}
          onUndo={handleUndoLink}
          onDismiss={dismissLinkDelete}
        />
      )}
    </div>
  );
}
