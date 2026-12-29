import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Spinner } from "../components/Spinner";
import { ConnectionErrorBanner } from "../components/ConnectionErrorBanner";
import { useAuth } from "@clerk/clerk-react";
import { useWhatsAppUnread } from "../contexts/WhatsAppUnreadContext";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Instagram,
  Loader2,
  MessageCircle,
  Phone,
  RefreshCw,
  Search,
  Send,
  Settings2,
  UserRound,
} from "lucide-react";
import { safeJson } from "../lib/api";
import { useIsMobile } from "../lib/useIsMobile";
import TikTokPanel, { TikTokIcon } from "../components/TikTokPanel";
import InstagramPanel from "../components/InstagramPanel";
import { InstagramSimulado } from "./DemoInstagram";
import { t } from '../lib/i18n';

// TEMPORAL: mientras Instagram no esté conectado, su pestaña se enseña con datos
// de ejemplo (para probarlo y grabarlo). Poner a false para volver a lo normal.
const INSTAGRAM_DEMO = false;

interface WhatsAppContact {
  id: string;
  internal_number?: number | null;
  first_name?: string | null;
  last_name?: string | null;
  commercial_name?: string | null;
  phone_mobile?: string | null;
  phone_1?: string | null;
  email?: string | null;
  photo_url?: string | null;
  type?: string | null;
  last_message_body?: string | null;
  last_message_at?: string | null;
  last_message_status?: string | null;
  last_message_direction?: string | null;
  message_count?: number;
}

interface WhatsAppMessage {
  id: string;
  client_id?: string | null;
  direction: "outbound" | "inbound" | "system";
  message_type?: string | null;
  body?: string | null;
  status?: string | null;
  created_at: string;
  contact_name?: string | null;
  from_phone?: string | null;
  to_phone?: string | null;
  sent_by_user_name?: string | null;
}

interface WhatsAppStatus {
  configured: boolean;
  phoneNumberIdConfigured: boolean;
  accessTokenConfigured: boolean;
  verifyTokenConfigured: boolean;
  businessAccountIdConfigured?: boolean;
  webhookBaseUrlConfigured?: boolean;
  graphVersion?: string;
  configSource?: string;
  webhookUrl?: string;
  phoneNumberIdPreview?: string;
  verifyTokenPreview?: string;
  businessAccountIdPreview?: string;
  mode: string;
}


function normalizePhone(value?: string | null) {
  const digits = String(value || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("34") && digits.length >= 11) return digits;
  return digits.length === 9 ? `34${digits}` : digits;
}

function getClientLabel(client: WhatsAppContact) {
  const fullName = `${client.first_name || ""} ${client.last_name || ""}`.trim();
  return client.commercial_name || fullName || client.email || `Cliente ${client.internal_number || ""}`.trim();
}

function getClientPhone(client: WhatsAppContact) {
  return normalizePhone(client.phone_mobile || client.phone_1 || "");
}

function timeLabel(iso?: string | null) {
  if (!iso) return "Sin fecha";
  return new Date(iso).toLocaleString("es-ES", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function shortDateLabel(iso?: string | null) {
  if (!iso) return "";
  const date = new Date(iso);
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  if (sameDay) {
    return date.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  }
  return date.toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit" });
}

export default function WhatsApp() {
  const { getToken } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialClientId = searchParams.get("clientId") || "";

  const [status, setStatus] = useState<WhatsAppStatus | null>(null);
  const [contacts, setContacts] = useState<WhatsAppContact[]>([]);
  const [conversation, setConversation] = useState<WhatsAppMessage[]>([]);
  const [selectedClientId, setSelectedClientId] = useState(initialClientId);
  const isMobile = useIsMobile();
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingConversation, setLoadingConversation] = useState(false);
  // Canales ya abiertos en esta visita (se quedan montados, ver más abajo).
  const visitadosRef = useRef(new Set<string>());
  const [error, setError] = useState<string | null>(null);
  const [composer, setComposer] = useState("");
  const [sending, setSending] = useState(false);
  // Comunicación externa solo enseña los canales conectados (se conectan en
  // Configuración → Integraciones). Instagram y Facebook aún no se pueden conectar.
  // ?canal=tiktok abre directamente TikTok (así vuelve el backend tras conectar).
  const [channel, setChannel] = useState<"whatsapp" | "tiktok" | "instagram">(
    searchParams.get("canal") === "tiktok" ? "tiktok" : searchParams.get("canal") === "instagram" ? "instagram" : "whatsapp",
  );
  const [tiktokConectado, setTiktokConectado] = useState(false);
  const [instagramConectado, setInstagramConectado] = useState(false);
  // Burbuja de la pestaña: el mismo contador que el menú lateral (se actualiza solo).
  const { instagramUnread: instagramNoLeidos } = useWhatsAppUnread();
  // Al volver de TikTok o Instagram (?tiktok=ok|error, ?instagram=ok|error) se
  // enseña su pestaña aunque la conexión haya fallado, para que se vea el aviso
  // con el motivo. Se fija al entrar: el panel quita el parámetro de la URL.
  const [volviendoDeInstagram] = useState(() => searchParams.has("instagram"));
  const [volviendoDeTikTok] = useState(() => searchParams.has("tiktok"));

  const apiGet = useCallback(async (path: string) => {
    const token = await getToken({ skipCache: true });
    const response = await fetch(path, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = await safeJson(response);
    if (!response.ok) throw new Error(json.error || t("No se pudo cargar Comunicación Externa"));
    return json;
  }, [getToken]);

  const apiPost = useCallback(async (path: string, body: unknown) => {
    const token = await getToken({ skipCache: true });
    const response = await fetch(path, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    const json = await safeJson(response);
    if (!response.ok) throw new Error(json.error || t("No se pudo guardar el mensaje"));
    return json;
  }, [getToken]);

  const fetchShell = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const tiktok = apiGet("/api/tiktok/status")
        .then((res) => setTiktokConectado(Boolean(res.data?.connected)))
        .catch(() => setTiktokConectado(false));
      const instagram = apiGet("/api/instagram/status")
        .then((res) => { setInstagramConectado(Boolean(res.data?.connected)); })
        .catch(() => setInstagramConectado(false));
      const [statusRes, contactsRes] = await Promise.all([
        apiGet("/api/whatsapp/status"),
        apiGet("/api/whatsapp/contacts"),
        tiktok,
        instagram,
      ]);
      setStatus(statusRes.data || null);
      setContacts(contactsRes.data || []);
    } catch (err: any) {
      setError(err.message || t("No se pudo cargar Comunicación Externa"));
    } finally {
      setLoading(false);
    }
  }, [apiGet]);

  // Cambio de conversación fluido (01/12/2026): lo ya visto se pinta al
  // instante desde esta caché, ya abajo del todo, y se pone al día por detrás.
  // Una respuesta que llega tarde de otra conversación ya no pisa la abierta.
  const cacheConvRef = useRef(new Map<string, WhatsAppMessage[]>());
  const pedidaRef = useRef("");
  const listaRef = useRef<HTMLDivElement>(null);
  const bajarRef = useRef(false);
  const fetchConversation = useCallback(async (clientId: string) => {
    pedidaRef.current = clientId;
    if (!clientId) {
      setConversation([]);
      return;
    }
    const enCache = cacheConvRef.current.get(clientId);
    bajarRef.current = true;
    setConversation(enCache || []);
    try {
      setLoadingConversation(!enCache);
      const result = await apiGet(`/api/whatsapp/conversations/client/${clientId}`);
      if (pedidaRef.current !== clientId) return;
      const msgs: WhatsAppMessage[] = result.data?.messages || [];
      cacheConvRef.current.set(clientId, msgs);
      const el = listaRef.current;
      const abajo = !el || el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      if (abajo) bajarRef.current = true;
      setConversation(msgs);
    } catch (err: any) {
      if (pedidaRef.current === clientId) setError(err.message || t("No se pudo cargar la conversación"));
    } finally {
      if (pedidaRef.current === clientId) setLoadingConversation(false);
    }
  }, [apiGet]);
  useLayoutEffect(() => {
    if (!bajarRef.current) return;
    bajarRef.current = false;
    const el = listaRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [conversation, loadingConversation]);

  useEffect(() => {
    fetchShell();
  }, [fetchShell]);

  const filteredContacts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return contacts.filter((contact) => {
      if (!q) return true;
      return (
        getClientLabel(contact).toLowerCase().includes(q)
        || getClientPhone(contact).includes(q.replace(/\D/g, ""))
        || String(contact.internal_number || "").includes(q)
      );
    });
  }, [contacts, query]);

  const selectedClient = useMemo(
    () => contacts.find((contact) => contact.id === selectedClientId) || null,
    [contacts, selectedClientId],
  );

  const quickReplies = useMemo(() => {
    if (!selectedClient) return [];
    return [
      "He recibido la documentación. La revisamos ahora mismo.",
      "Te escribimos en cuanto tengamos validado el documento.",
      "Gracias. Si necesitas algo más, envíanoslo por este canal.",
    ];
  }, [selectedClient]);

  useEffect(() => {
    if (selectedClientId) void fetchConversation(selectedClientId);
  }, [fetchConversation, selectedClientId]);
  useEffect(() => {
    if (!selectedClientId && !isMobile && filteredContacts.length > 0) {
      setSelectedClientId(initialClientId || filteredContacts[0].id);
    }
  }, [filteredContacts, initialClientId, selectedClientId, isMobile]);

  const handleSend = async () => {
    if (!selectedClient || !composer.trim()) return;
    try {
      setSending(true);
      setError(null);
      const payload = {
        clientId: selectedClient.id,
        to: getClientPhone(selectedClient),
        body: composer.trim(),
      };
      const result = await apiPost("/api/whatsapp/messages", payload);
      bajarRef.current = true;
      setConversation((prev) => {
        const next = [...prev, result.data];
        cacheConvRef.current.set(selectedClient.id, next);
        return next;
      });
      setContacts((prev) => prev.map((item) => (
        item.id === selectedClient.id
          ? {
              ...item,
              last_message_body: result.data?.body,
              last_message_at: result.data?.created_at,
              message_count: (item.message_count || 0) + 1,
            }
          : item
      )));
      setComposer("");
    } catch (err: any) {
      setError(err.message || t("No se pudo enviar el mensaje"));
    } finally {
      setSending(false);
    }
  };

  const canales: ("whatsapp" | "tiktok" | "instagram")[] = [
    ...(status?.configured ? ["whatsapp" as const] : []),
    ...(instagramConectado || volviendoDeInstagram || INSTAGRAM_DEMO ? ["instagram" as const] : []),
    ...(tiktokConectado || volviendoDeTikTok ? ["tiktok" as const] : []),
  ];
  const canal = canales.includes(channel) ? channel : canales[0];
  if (canal) visitadosRef.current.add(canal);
  const visitados = [...visitadosRef.current];

  // Mientras se averigua qué canales hay conectados: la silueta de la bandeja,
  // sin texto ni nombre de canal (antes decía "WhatsApp Business" aunque el
  // despacho solo tuviera Instagram). Aparece con retraso para que en una
  // carga rápida no llegue a verse nada.
  if (loading) {
    return (
      <div className="flex h-full flex-col overflow-hidden bg-white anim-fade-in" style={{ animationDelay: "250ms" }} aria-busy="true">
        <div className="flex flex-shrink-0 items-center gap-2 border-b border-slate-200 px-4 py-2">
          <span className="h-7 w-24 animate-pulse rounded-full bg-slate-100" />
          <span className="h-7 w-24 animate-pulse rounded-full bg-slate-100" />
        </div>
        <div className="flex min-h-0 flex-1">
          <aside className="flex w-full shrink-0 flex-col gap-4 border-r border-slate-200 px-5 py-5 md:w-[320px]">
            <span className="h-9 w-full animate-pulse rounded-xl bg-slate-100" />
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-3">
                <span className="h-10 w-10 shrink-0 animate-pulse rounded-full bg-slate-100" />
                <div className="flex-1 space-y-2">
                  <span className="block h-3 w-2/3 animate-pulse rounded bg-slate-100" />
                  <span className="block h-2.5 w-1/2 animate-pulse rounded bg-slate-100" />
                </div>
              </div>
            ))}
          </aside>
          <div className="hidden flex-1 bg-slate-50/60 md:block" />
        </div>
      </div>
    );
  }

  if (error && contacts.length === 0 && !status && !tiktokConectado && !instagramConectado) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <ConnectionErrorBanner error={error} onRetry={fetchShell} title={t("No se pudo cargar Comunicación Externa")} />
      </div>
    );
  }

  if (!canal) {
    return <SinCanales onConfigurar={() => navigate("/dashboard/config?section=integraciones")} />;
  }

  return (
    <div className="flex h-full flex-col overflow-hidden bg-white">
      <div className="flex flex-shrink-0 items-center gap-2 border-b border-slate-200 bg-white px-4 py-2">
        {canales.includes("whatsapp") && (
          <button
            type="button"
            onClick={() => setChannel("whatsapp")}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
              canal === "whatsapp" ? "bg-[#25D366]/15 text-[#1a9e4f]" : "text-slate-400 hover:bg-slate-50 hover:text-slate-600"
            }`}
          >
            <MessageCircle size={13} />{" "}{t("WhatsApp")}</button>
        )}
        {canales.includes("instagram") && (
          <button
            type="button"
            onClick={() => { setChannel("instagram"); }}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
              canal === "instagram" ? "bg-gradient-to-r from-fuchsia-500 to-pink-500 text-white" : "text-slate-400 hover:bg-slate-50 hover:text-slate-600"
            }`}
          >
            <Instagram size={13} />{" "}{t("Instagram")}{canal !== "instagram" && instagramNoLeidos > 0 && <span className="rounded-full bg-pink-500 px-1.5 text-[10px] font-bold text-white">{instagramNoLeidos}</span>}
          </button>
        )}
        {canales.includes("tiktok") && (
          <button
            type="button"
            onClick={() => setChannel("tiktok")}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
              canal === "tiktok" ? "bg-slate-900 text-white" : "text-slate-400 hover:bg-slate-50 hover:text-slate-600"
            }`}
          >
            <TikTokIcon size={13} />{" "}{t("TikTok")}</button>
        )}
      </div>

      {/* Cada canal ya abierto se queda montado (oculto): volver a él es
          instantáneo, sin recargar ni perder la conversación abierta. */}
      {visitados.includes("tiktok") && (
        <div className={canal === "tiktok" ? "flex flex-1 min-h-0 flex-col" : "hidden"}><TikTokPanel /></div>
      )}
      {visitados.includes("instagram") && (
        <div className={canal === "instagram" ? "flex flex-1 min-h-0 flex-col" : "hidden"}>
          {INSTAGRAM_DEMO && !instagramConectado && !volviendoDeInstagram ? <InstagramSimulado /> : <InstagramPanel />}
        </div>
      )}
      {visitados.includes("whatsapp") && (
      <div className={canal === "whatsapp" ? "flex flex-1 min-h-0 overflow-hidden" : "hidden"}>
      <aside className={`${isMobile && selectedClientId ? "hidden" : "flex w-full"} md:flex md:w-[320px] shrink-0 flex-col bg-white border-r border-slate-200`}>
        <div className="border-b border-slate-100 px-5 py-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.28em] text-slate-400">{t("Bandeja del equipo")}</p>
              <h1 className="mt-1 text-base font-bold text-slate-900">{t("WhatsApp")}</h1>
            </div>
            <button
              type="button"
              onClick={() => navigate("/dashboard/config?section=integraciones")}
              className="inline-flex h-10 w-10 items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-400 transition hover:bg-slate-50 hover:text-slate-600"
              title={t("Configurar en Integraciones")}
            >
              <Settings2 size={16} />
            </button>
          </div>
          <div className="mt-4 rounded-2xl border border-emerald-100 bg-emerald-50/60 px-3 py-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />{t("Canal Business autenticado")}</div>
            <p className="mt-1 text-sm text-emerald-600/80">{status?.phoneNumberIdPreview || t("WhatsApp Business Cloud API")}</p>
          </div>
          <div className="mt-4 flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2.5">
            <Search size={15} className="text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("Buscar conversación...")}
              className="w-full bg-transparent text-sm text-slate-700 outline-none placeholder:text-slate-400"
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {filteredContacts.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 px-6 py-16 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100">
                <UserRound size={24} className="text-slate-300" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-600">{t("Sin conversaciones")}</p>
                <p className="mt-1 text-xs text-slate-400 max-w-[220px]">
                  {query.trim()
                    ? t("No hay ningún contacto que coincida con la búsqueda.")
                    : t("Los contactos con teléfono que escriban por WhatsApp aparecerán aquí.")}
                </p>
              </div>
            </div>
          ) : filteredContacts.map((contact) => {
            const isSelected = contact.id === selectedClientId;
            return (
              <button
                key={contact.id}
                type="button"
                onClick={() => setSelectedClientId(contact.id)}
                className={`relative flex w-full items-start gap-3 border-b border-slate-100 px-4 py-3.5 text-left transition-colors ${
                  isSelected ? "bg-red-50/60" : "bg-white hover:bg-slate-50"
                }`}
              >
                {isSelected && <span className="absolute left-0 top-0 bottom-0 w-1 bg-red-500" />}
                {contact.photo_url ? (
                  <img src={contact.photo_url} alt="" className="h-11 w-11 rounded-full object-cover shrink-0" />
                ) : (
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                    <UserRound size={18} />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className={`truncate text-sm ${isSelected ? "font-bold text-red-700" : "font-semibold text-slate-800"}`}>
                      {getClientLabel(contact)}
                    </p>
                    <span className={`text-[11px] shrink-0 ${isSelected ? "text-red-500" : "text-slate-400"}`}>
                      {shortDateLabel(contact.last_message_at)}
                    </span>
                  </div>
                  {contact.internal_number ? (
                    <p className={`mt-0.5 text-[11px] font-semibold ${isSelected ? "text-[#ab0433]" : "text-emerald-600"}`}>{t("EXP-")}{String(contact.internal_number).padStart(4, "0")}
                    </p>
                  ) : null}
                  <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-slate-500">
                    {contact.last_message_body || t("Sin conversación registrada todavía.")}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      <section className={`${isMobile && !selectedClientId ? "hidden" : "flex"} min-w-0 flex-1 flex-col bg-[#f6f8fc] md:flex`}>
        <div className="border-b border-slate-200 bg-white px-6 py-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => (isMobile ? setSelectedClientId("") : navigate("/dashboard/clientes"))}
                className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50"
                title={isMobile ? t("Volver a la lista") : t("Volver")}
              >
                <ArrowLeft size={17} />
              </button>
              {selectedClient ? (
                <>
                  {selectedClient.photo_url ? (
                    <img src={selectedClient.photo_url} alt="" className="h-12 w-12 rounded-2xl border border-slate-200 object-cover" />
                  ) : (
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-200 text-slate-500">
                      <UserRound size={20} />
                    </div>
                  )}
                  <div>
                    <h2 className="text-base font-bold text-slate-900">{getClientLabel(selectedClient)}</h2>
                    <div className="mt-1 flex items-center gap-2 text-sm text-slate-500">
                      <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />{t("WhatsApp Cloud API directa")}</div>
                  </div>
                </>
              ) : (
                <div>
                  <h2 className="text-base font-bold text-slate-900">{t("Panel de mensajería")}</h2>
                  <p className="mt-1 text-sm text-slate-500">{t("Selecciona una conversación para empezar.")}</p>
                </div>
              )}
            </div>

            <div className="flex items-center gap-3">
              {selectedClient?.internal_number ? (
                <div className="rounded-2xl border border-blue-200 bg-blue-50 px-4 py-2 text-right">
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-blue-400">{t("Expediente")}</p>
                  <p className="mt-1 text-sm font-bold text-blue-700">{t("EXP-")}{String(selectedClient.internal_number).padStart(4, "0")}</p>
                </div>
              ) : null}
              <button
                type="button"
                onClick={() => selectedClient && fetchConversation(selectedClient.id)}
                className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-50"
              >
                <RefreshCw size={15} />{t("Actualizar")}</button>
            </div>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col">
          <div ref={listaRef} className="min-h-0 flex-1 overflow-y-auto bg-[radial-gradient(circle_at_top,rgba(var(--accent-glow),0.06),transparent_26%),linear-gradient(180deg,#f8fafc_0%,#f3f6fb_100%)] px-6 py-5">
            {!selectedClient ? (
              <EmptyConversation />
            ) : loadingConversation && conversation.length === 0 ? (
              <div className="flex h-full flex-col justify-end gap-4" role="status" aria-label={t("Cargando mensajes…")}>
                {[58, 42, 66, 38].map((w, i) => (
                  <div key={i} className={`h-12 rounded-[24px] bg-slate-200/70 animate-pulse ${i % 2 ? "ml-auto" : ""}`} style={{ width: `${w}%` }} />
                ))}
              </div>
            ) : conversation.length === 0 ? (
              <div className="mx-auto flex max-w-xl flex-col items-center rounded-[28px] border border-dashed border-slate-200 bg-white px-8 py-10 text-center">
                <MessageCircle size={30} className="text-slate-300" />
                <p className="mt-4 text-base font-bold text-slate-700">{t("Todavía no hay mensajes")}</p>
                <p className="mt-2 text-sm leading-6 text-slate-400">{t("Cuando entren mensajes por el webhook o envíes uno desde el ERP, aparecerán aquí con el historial completo.")}</p>
              </div>
            ) : (
              <div className="space-y-4">
                {conversation.map((message) => {
                  const outbound = message.direction === "outbound";
                  return (
                    <div
                      key={message.id}
                      className={`max-w-[72%] rounded-[24px] px-4 py-3 shadow-sm ${
                        outbound
                          ? "ml-auto rounded-br-md bg-[linear-gradient(135deg,#ab0433_0%,#c8104e_100%)] text-white"
                          : "rounded-bl-md border border-slate-200 bg-white text-slate-700"
                      }`}
                    >
                      <p className="text-sm leading-6">{message.body || t("Mensaje sin texto")}</p>
                      <div className={`mt-2 flex items-center justify-between gap-3 text-[11px] ${
                        outbound ? "text-white/70" : "text-slate-400"
                      }`}>
                        <span>{outbound ? (message.status || t("enviado")) : (message.contact_name || t("entrante"))}</span>
                        <span>{timeLabel(message.created_at)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="border-t border-slate-200 bg-white px-6 py-4">
            {selectedClient ? (
              <>
                <div className="mb-3 flex flex-wrap gap-2">
                  {quickReplies.map((reply) => (
                    <button
                      key={reply}
                      type="button"
                      onClick={() => setComposer(reply)}
                      className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-600 transition hover:border-[#ab0433]/20 hover:bg-red-50 hover:text-[#ab0433]"
                    >
                      {reply}
                    </button>
                  ))}
                </div>
                <div className="flex items-end gap-3 rounded-[26px] border border-slate-200 bg-slate-50 px-3 py-3">
                  <button
                    type="button"
                    className="inline-flex h-11 w-11 items-center justify-center rounded-2xl text-slate-400 transition hover:bg-white hover:text-slate-600"
                    title={t("Teléfono")}
                  >
                    <Phone size={18} />
                  </button>
                  <textarea
                    value={composer}
                    onChange={(e) => setComposer(e.target.value)}
                    placeholder={t("Responder al cliente...")}
                    className="min-h-[44px] max-h-32 flex-1 resize-none bg-transparent px-1 py-2 text-sm text-slate-700 outline-none placeholder:text-slate-400"
                  />
                  <button
                    type="button"
                    onClick={handleSend}
                    disabled={!composer.trim() || sending || !status?.configured}
                    className={`inline-flex h-11 items-center gap-2 rounded-2xl px-4 text-sm font-semibold transition ${
                      !composer.trim() || sending || !status?.configured
                        ? "cursor-not-allowed bg-slate-200 text-slate-400"
                        : "bg-[#ab0433] text-white hover:bg-[#92042c]"
                    }`}
                  >
                    {sending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
                    {sending ? t("Enviando...") : t("Enviar")}
                  </button>
                </div>
              </>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-4 py-4 text-sm text-slate-400">{t("Selecciona una conversación para responder desde el ERP.")}</div>
            )}
          </div>
        </div>
      </section>
      </div>
      )}
    </div>
  );
}

function SinCanales({ onConfigurar }: { onConfigurar: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 bg-[#fafafa] px-6 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-slate-100">
        <MessageCircle size={28} className="text-slate-400" />
      </div>
      <div>
        <h2 className="text-base font-bold text-slate-800">{t("No hay ningún canal conectado")}</h2>
        <p className="mx-auto mt-2 max-w-sm text-sm text-slate-500">{t("Conecta WhatsApp, Instagram o TikTok en Integraciones y aparecerán aquí. Facebook se añadirá a esta misma bandeja cuando estén disponibles.")}</p>
      </div>
      <button
        type="button"
        onClick={onConfigurar}
        className="mt-1 inline-flex items-center gap-2 rounded-xl bg-[#ab0433] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#92042c]"
      >
        <Settings2 size={15} />{" "}{t("Ir a Integraciones")}</button>
    </div>
  );
}

function EmptyConversation() {
  return (
    <div className="flex h-full items-center justify-center">
      <div className="max-w-md rounded-[28px] border border-dashed border-slate-200 bg-white px-8 py-10 text-center">
        <MessageCircle size={28} className="mx-auto text-slate-300" />
        <p className="mt-4 text-base font-semibold text-slate-700">{t("Selecciona una conversación")}</p>
        <p className="mt-2 text-sm leading-6 text-slate-400">{t("Aquí verás el historial completo y podrás responder al cliente desde el ERP.")}</p>
      </div>
    </div>
  );
}

