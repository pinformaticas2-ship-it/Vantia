import React, { createContext, useContext, useEffect, useRef, useState, useMemo, useCallback } from "react";
import { useAuth } from "@clerk/clerk-react";
import { iniciarTiempoReal, suscribirTiempoReal } from "../lib/realtime";
import { sonarAviso, AVISOS_CAMBIADOS } from "../lib/sonido";

// ── Tipos ────────────────────────────────────────────────────────────────────
interface ChatUnreadCtx {
  totalUnread: number;
  unreadByCanal: Record<string, number>;
  /** Mapa directo: user_id del otro usuario DM → cantidad de no-leídos */
  unreadDMs: Record<string, number>;
  unreadLoaded: boolean;
  refreshUnread: () => Promise<void>;
  clearUnread: (canalId: string, dmTargetUserId?: string | null) => void;
}

const ChatUnreadContext = createContext<ChatUnreadCtx>({
  totalUnread: 0,
  unreadByCanal: {},
  unreadDMs: {},
  unreadLoaded: false,
  refreshUnread: async () => {},
  clearUnread: () => {},
});

// ── Tipo de respuesta del endpoint /api/chat/unread ─────────────────────────
interface UnreadRow {
  canal_id: string;
  tipo: string;
  no_leidos: number;
  dm_target_user_id: string | null;
  /** Canal silenciado por mí: no cuenta en el total ni suena. */
  silenciado?: boolean;
}

// ── Provider ─────────────────────────────────────────────────────────────────
export function ChatUnreadProvider({ children }: { children: React.ReactNode }) {
  const { getToken, isLoaded } = useAuth();
  const [unreadByCanal, setUnreadByCanal] = useState<Record<string, number>>({});
  const [unreadDMs, setUnreadDMs]         = useState<Record<string, number>>({});
  const [unreadLoaded, setUnreadLoaded]   = useState(false);
  // Canales silenciados (no cuentan en el total) y lo último visto de cada
  // canal, para el sonido al llegar un mensaje (12/11/2026).
  const [silenciados, setSilenciados]     = useState<Set<string>>(new Set());
  const anteriorRef = useRef<Record<string, number> | null>(null);
  const avisosRef = useRef<{ sonido: boolean; chatModo: "todo" | "menciones"; tipoChat: boolean }>({ sonido: false, chatModo: "todo", tipoChat: true });

  const getTokenRef = useRef(getToken);
  const isLoadedRef = useRef(isLoaded);
  const busyRef     = useRef(false);
  const timerRef    = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => { getTokenRef.current = getToken; },   [getToken]);
  useEffect(() => { isLoadedRef.current = isLoaded; },   [isLoaded]);

  const doFetch = useCallback(async () => {
    if (!isLoadedRef.current) return;
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      const token = await getTokenRef.current();
      if (!token) return;
      const res = await fetch("/api/chat/unread", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const d = await res.json();
      const items: UnreadRow[] = d.data ?? [];

      const nextByCanal: Record<string, number> = {};
      const nextDMs: Record<string, number> = {};
      const nextSilenciados = new Set(items.filter((it) => it.silenciado).map((it) => it.canal_id));
      setSilenciados((prev) => (prev.size === nextSilenciados.size && [...prev].every((id) => nextSilenciados.has(id)) ? prev : nextSilenciados));
      // Sonido: algún canal (no silenciado) con más sin leer que antes. Con
      // "solo menciones", solo los directos.
      const antes = anteriorRef.current;
      if (antes && avisosRef.current.sonido && avisosRef.current.tipoChat) {
        // La conversación que estás mirando no suena.
        const mirando = document.visibilityState === "visible" ? (window as any).__vantiaCanalActivo : null;
        const suena = items.some((it) => !it.silenciado && it.canal_id !== mirando && it.no_leidos > (antes[it.canal_id] ?? 0)
          && (avisosRef.current.chatModo === "todo" || it.tipo === "directo"));
        if (suena) sonarAviso();
      }
      anteriorRef.current = Object.fromEntries(items.map((it) => [it.canal_id, it.no_leidos]));
      for (const it of items) {
        if (it.no_leidos > 0) {
          nextByCanal[it.canal_id] = it.no_leidos;
          if (it.tipo === "directo" && it.dm_target_user_id) {
            nextDMs[it.dm_target_user_id] = it.no_leidos;
          }
        }
      }

      // Actualizar unreadByCanal solo si cambió
      setUnreadByCanal(prev => {
        const keys = new Set([...Object.keys(prev), ...Object.keys(nextByCanal)]);
        for (const k of keys) {
          if ((prev[k] ?? 0) !== (nextByCanal[k] ?? 0)) return nextByCanal;
        }
        return prev;
      });

      // Actualizar unreadDMs solo si cambió
      setUnreadDMs(prev => {
        const keys = new Set([...Object.keys(prev), ...Object.keys(nextDMs)]);
        for (const k of keys) {
          if ((prev[k] ?? 0) !== (nextDMs[k] ?? 0)) return nextDMs;
        }
        return prev;
      });

      setUnreadLoaded(true);
    } catch { /* silencioso */ }
    finally { busyRef.current = false; }
  }, []);

  // Ref siempre actualizado para usarlo en el intervalo
  const doFetchRef = useRef(doFetch);
  useEffect(() => { doFetchRef.current = doFetch; }, [doFetch]);

  // Tiempo real: la conexión de eventos (una para toda la app) arranca aquí, y
  // los no leídos se actualizan en cuanto llega un mensaje (el sondeo de 8s
  // queda de respaldo). Ver lib/realtime.ts y backend utils/chatRealtime.ts.
  useEffect(() => {
    if (!isLoaded) return;
    iniciarTiempoReal(() => getTokenRef.current());
    let t: number | null = null;
    const off = suscribirTiempoReal((ev) => {
      if (ev?.type !== "chat" || ev.kind === "typing" || ev.kind === "presencia") return;
      if (t) clearTimeout(t);
      // Pequeño margen para agrupar varios avisos seguidos; si había una consulta
      // en curso, se repite al terminar.
      t = window.setTimeout(() => { t = null; if (busyRef.current) window.setTimeout(() => void doFetchRef.current(), 400); else void doFetchRef.current(); }, 200);
    });
    return () => { off(); if (t) clearTimeout(t); };
  }, [isLoaded]);

  const startPolling = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    const isVisible = typeof document === "undefined" || document.visibilityState === "visible";
    // Este contador va montado en toda la app (no solo en la pantalla de
    // Chat), así que corría cada 1.2s en TODA página para todo el mundo --
    // desde el badge del sidebar hasta Correo, sin que nadie estuviera
    // mirando el chat. Es solo un contador de no-leídos, no hace falta que
    // sea instantáneo: 8s/20s es el mismo orden que EmailUnreadContext (12s)
    // y WhatsAppUnreadContext (10s), y quita de encima una carga constante
    // a la BD que no aportaba nada a cambio.
    timerRef.current = setInterval(() => doFetchRef.current(), isVisible ? 8_000 : 20_000);
  };

  // ── Presencia (conectado/ausente/desconectado) ──────────────────────────────
  // "Sigo aquí": mientras la pestaña está visible, se manda un latido cada 20s
  // (el servidor solo guarda cuándo fue el último). En segundo plano se para
  // del todo a propósito -- así, con el tiempo, la persona pasa sola a
  // "ausente" y luego a "desconectado" en el cálculo que hace cada cliente al
  // leer /api/chat/presence, sin que nadie tenga que marcarlo a mano.
  const heartbeatTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // 09/10/2026: en segundo plano ya no se para del todo -- manda cada minuto
  // un latido "oculto" que solo dice "tengo la app abierta". Así quien tiene
  // Dominica en otra pestaña sale como "ausente", y "desconectado" queda para
  // quien de verdad la cerró.
  const sendHeartbeat = useCallback(async (oculto = false) => {
    if (!isLoadedRef.current) return;
    try {
      const token = await getTokenRef.current();
      if (!token) return;
      await fetch("/api/chat/me/heartbeat", {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ oculto }),
      });
    } catch { /* silencioso */ }
  }, []);
  const sendHeartbeatRef = useRef(sendHeartbeat);
  useEffect(() => { sendHeartbeatRef.current = sendHeartbeat; }, [sendHeartbeat]);

  const startHeartbeat = () => {
    if (heartbeatTimerRef.current) { clearInterval(heartbeatTimerRef.current); heartbeatTimerRef.current = null; }
    const isVisible = typeof document === "undefined" || document.visibilityState === "visible";
    const oculto = !isVisible;
    void sendHeartbeatRef.current(oculto);
    heartbeatTimerRef.current = setInterval(() => sendHeartbeatRef.current(oculto), oculto ? 60_000 : 20_000);
  };

  // Montar intervalo UNA sola vez — estable
  useEffect(() => {
    doFetchRef.current();
    startPolling();
    startHeartbeat();
    const handleVisibility = () => {
      void doFetchRef.current();
      startPolling();
      startHeartbeat();
    };
    window.addEventListener("focus", handleVisibility);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (heartbeatTimerRef.current) clearInterval(heartbeatTimerRef.current);
      window.removeEventListener("focus", handleVisibility);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const refreshUnread = useCallback(async () => { await doFetch(); }, [doFetch]);

  const clearUnread = useCallback((canalId: string, dmTargetUserId?: string | null) => {
    setUnreadByCanal(prev => {
      if (!prev[canalId]) return prev;
      const next = { ...prev };
      delete next[canalId];
      return next;
    });
    if (dmTargetUserId) {
      setUnreadDMs(prev => {
        if (!prev[dmTargetUserId]) return prev;
        const next = { ...prev };
        delete next[dmTargetUserId];
        return next;
      });
    }
  }, []);

  // Preferencias de avisos (sonido y "solo menciones"): al entrar y cada vez
  // que se cambian en Ajustes → Notificaciones.
  useEffect(() => {
    if (!isLoaded) return;
    const cargar = async () => {
      try {
        const token = await getTokenRef.current();
        if (!token) return;
        const res = await fetch("/api/push/preferencias", { headers: { Authorization: `Bearer ${token}` } });
        const d = await res.json().catch(() => null);
        const p = d?.data?.prefs;
        if (p) avisosRef.current = { sonido: p.sonido === true, chatModo: p.chatModo === "menciones" ? "menciones" : "todo", tipoChat: p.tipos?.chat !== false };
      } catch { /* sin preferencias: sin sonido */ }
    };
    void cargar();
    window.addEventListener(AVISOS_CAMBIADOS, cargar);
    return () => window.removeEventListener(AVISOS_CAMBIADOS, cargar);
  }, [isLoaded]);

  const totalUnread = useMemo(
    () => Object.entries(unreadByCanal).reduce((a, [id, n]) => a + (silenciados.has(id) ? 0 : n), 0),
    [unreadByCanal, silenciados],
  );

  return (
    <ChatUnreadContext.Provider value={{ totalUnread, unreadByCanal, unreadDMs, unreadLoaded, refreshUnread, clearUnread }}>
      {children}
    </ChatUnreadContext.Provider>
  );
}

// ── Hook ─────────────────────────────────────────────────────────────────────
export const useChatUnread = () => useContext(ChatUnreadContext);
