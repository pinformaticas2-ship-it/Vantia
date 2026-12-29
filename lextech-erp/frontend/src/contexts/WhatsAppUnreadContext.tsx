import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { suscribirTiempoReal } from "../lib/realtime";

export const WA_LAST_SEEN_KEY = "lextech-wa-lastseen-v1";

export interface WaToastItem {
  contactId: string;
  name: string;
  message: string;
  created_at: string;
}

interface WhatsAppUnreadCtx {
  unreadCount: number;
  /** Mensajes de Instagram sin leer en el despacho (la bandeja es compartida). */
  instagramUnread: number;
  refrescarInstagram: () => void;
  latestToast: WaToastItem | null;
  clearToast: () => void;
  markSeen: (contactId: string) => void;
  markAllSeen: (contactIds: string[]) => void;
}

const WhatsAppUnreadContext = createContext<WhatsAppUnreadCtx>({
  unreadCount: 0,
  instagramUnread: 0,
  refrescarInstagram: () => {},
  latestToast: null,
  clearToast: () => {},
  markSeen: () => {},
  markAllSeen: () => {},
});

function getLastSeenKey(userId: string): string {
  return `${WA_LAST_SEEN_KEY}-${userId}`;
}

function loadLastSeen(userId?: string): Record<string, string> {
  const key = userId ? getLastSeenKey(userId) : WA_LAST_SEEN_KEY;
  try { return JSON.parse(localStorage.getItem(key) || "{}"); } catch { return {}; }
}

function saveLastSeen(data: Record<string, string>, userId?: string): void {
  const key = userId ? getLastSeenKey(userId) : WA_LAST_SEEN_KEY;
  try { localStorage.setItem(key, JSON.stringify(data)); } catch {}
}

export function WhatsAppUnreadProvider({ children }: { children: React.ReactNode }) {
  const { getToken, isLoaded, userId } = useAuth();
  const [unreadCount, setUnreadCount] = useState(0);
  const [instagramUnread, setInstagramUnread] = useState(0);
  const igBusyRef = useRef(false);
  const [latestToast, setLatestToast] = useState<WaToastItem | null>(null);

  const lastSeenRef     = useRef<Record<string, string>>({});
  const bootstrappedRef = useRef(false);
  const busyRef         = useRef(false);
  const timerRef        = useRef<ReturnType<typeof setInterval> | null>(null);
  const getTokenRef     = useRef(getToken);
  const userIdRef       = useRef(userId);

  useEffect(() => { getTokenRef.current = getToken; }, [getToken]);
  useEffect(() => { userIdRef.current = userId; }, [userId]);

  // Cargar lastSeen desde localStorage cuando el userId esté disponible
  useEffect(() => {
    if (!userId) return;
    const stored = loadLastSeen(userId);
    lastSeenRef.current = stored;
    bootstrappedRef.current = Object.keys(stored).length > 0;
  }, [userId]);

  const markSeen = useCallback((contactId: string) => {
    lastSeenRef.current[contactId] = new Date().toISOString();
    saveLastSeen(lastSeenRef.current, userIdRef.current ?? undefined);
    setUnreadCount(prev => Math.max(0, prev - 1));
  }, []);

  const markAllSeen = useCallback((contactIds: string[]) => {
    const now = new Date().toISOString();
    for (const id of contactIds) lastSeenRef.current[id] = now;
    saveLastSeen(lastSeenRef.current, userIdRef.current ?? undefined);
    setUnreadCount(0);
    setLatestToast(null);
  }, []);

  const doFetch = useCallback(async () => {
    if (!isLoaded || busyRef.current) return;
    busyRef.current = true;
    try {
      const token = await getTokenRef.current();
      if (!token) return;
      const res = await fetch("/api/whatsapp/contacts", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data = await res.json();
      const contacts: any[] = Array.isArray(data?.data) ? data.data : [];

      if (!bootstrappedRef.current) {
        for (const c of contacts) {
          if (c.last_message_direction === "inbound" && c.last_message_at && c.id) {
            lastSeenRef.current[c.id] = c.last_message_at;
          }
        }
        saveLastSeen(lastSeenRef.current, userIdRef.current ?? undefined);
        bootstrappedRef.current = true;
        setUnreadCount(0);
        return;
      }

      const lastSeen = lastSeenRef.current;
      let newCount = 0;
      let newestToast: WaToastItem | null = null;
      let newestTime = 0;

      for (const c of contacts) {
        if (c.last_message_direction !== "inbound" || !c.last_message_at || !c.id) continue;
        const msgTime = new Date(c.last_message_at).getTime();
        // Skip messages older than 48h
        if (Date.now() - msgTime > 48 * 60 * 60 * 1000) continue;
        const seenAt = lastSeen[c.id];
        if (seenAt && msgTime <= new Date(seenAt).getTime()) continue;

        newCount++;
        if (msgTime > newestTime) {
          newestTime = msgTime;
          const name = c.commercial_name || `${c.first_name || ""} ${c.last_name || ""}`.trim() || "WhatsApp";
          newestToast = { contactId: c.id, name, message: c.last_message_body || "Nuevo mensaje de WhatsApp", created_at: c.last_message_at };
        }
      }

      setUnreadCount(newCount);
      if (newestToast) {
        setLatestToast(prev =>
          prev?.contactId === newestToast!.contactId && prev?.created_at === newestToast!.created_at
            ? prev
            : newestToast
        );
      }
    } catch { /* silencioso */ }
    finally { busyRef.current = false; }
  }, [isLoaded]);

  // Instagram: solo el número (consulta ligera, sin llamar a Meta). Sin
  // Instagram conectado o sin permiso, cero.
  const fetchInstagram = useCallback(async () => {
    if (!isLoaded || igBusyRef.current) return;
    igBusyRef.current = true;
    try {
      const token = await getTokenRef.current();
      if (!token) return;
      const res = await fetch("/api/instagram/no-leidos", { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) { if (res.status === 403 || res.status === 404) setInstagramUnread(0); return; }
      const data = await res.json().catch(() => null);
      setInstagramUnread(Number(data?.data?.n) || 0);
    } catch { /* silencioso */ }
    finally { igBusyRef.current = false; }
  }, [isLoaded]);
  const fetchInstagramRef = useRef(fetchInstagram);
  useEffect(() => { fetchInstagramRef.current = fetchInstagram; }, [fetchInstagram]);
  // En cuanto entra un mensaje o alguien lo lee, el servidor avisa.
  useEffect(() => suscribirTiempoReal((ev) => { if (ev?.type === "instagram") void fetchInstagramRef.current(); }), []);

  const doFetchRef = useRef(doFetch);
  useEffect(() => { doFetchRef.current = doFetch; }, [doFetch]);

  useEffect(() => {
    if (!isLoaded) return;
    void doFetchRef.current();
    void fetchInstagramRef.current();
    const start = () => {
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = setInterval(
        () => { void doFetchRef.current(); void fetchInstagramRef.current(); },
        document.visibilityState === "visible" ? 10_000 : 25_000,
      );
    };
    start();
    const onVis = () => { void doFetchRef.current(); void fetchInstagramRef.current(); start(); };
    window.addEventListener("focus", onVis);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      window.removeEventListener("focus", onVis);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [isLoaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const refrescarInstagram = useCallback(() => { void fetchInstagramRef.current(); }, []);
  const value = useMemo(() => ({
    unreadCount,
    instagramUnread,
    refrescarInstagram,
    latestToast,
    clearToast: () => setLatestToast(null),
    markSeen,
    markAllSeen,
  }), [unreadCount, instagramUnread, refrescarInstagram, latestToast, markSeen, markAllSeen]);

  return (
    <WhatsAppUnreadContext.Provider value={value}>
      {children}
    </WhatsAppUnreadContext.Provider>
  );
}

export const useWhatsAppUnread = () => useContext(WhatsAppUnreadContext);
