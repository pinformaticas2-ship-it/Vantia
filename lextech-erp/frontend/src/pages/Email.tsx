/**
 * Módulo de Correo — Gmail-style (3 paneles)
 * OAuth Google para Gmail · IMAP para otras cuentas
 * El usuario autenticado (Clerk) se usa como identidad principal
 */
import { CorreoBilingue } from "../components/CorreoBilingue";
import { apiFetch } from "../lib/api";
import { IDIOMAS, nombreEspanol } from "../lib/idiomas";
import { Spinner } from "../components/Spinner";
import { useSidebar } from "../layouts/DashboardLayout";
import React, {
  useState, useEffect, useRef, useCallback, useMemo,
} from 'react';
import { createPortal } from 'react-dom';
import { Link, useSearchParams } from 'react-router-dom';
import { useOrganizacion } from '../lib/useOrganizacion';
import { useAuth, useUser } from '@clerk/clerk-react';
import {
  fetchSharedTemplates, createSharedTemplate as apiCreateTpl,
  updateSharedTemplate as apiUpdateTpl, deleteSharedTemplate as apiDeleteTpl,
  setDefaultSharedTemplate as apiSetDefault,
} from '../lib/sharedTemplates';
import {
  Inbox, Star, Send, FileText, Trash2, RefreshCw, Plus,
  Search, ChevronDown, X, Mail, MailOpen,
  Reply, ReplyAll, Forward, Paperclip, Loader2, CheckCircle2, Globe2,
  MoreVertical, AlertCircle, Eye, EyeOff,
  AlertTriangle, Stethoscope, ChevronLeft, ChevronRight, Edit3, Tag, Wifi, Zap, Pin, FolderPlus, RotateCcw, Folder, Archive,
  AtSign, Shield, Filter, LogIn, Maximize2, Minimize2, Bold, Italic, Underline,
  AlignLeft, AlignCenter, AlignRight, List, Pencil, Sun, Moon, Download, Briefcase, FolderTree, HeartHandshake, type LucideIcon,
} from 'lucide-react';
import MailboxProbeModal from '../components/MailboxProbeModal';
import CorreoArbol, { type CuentaArbol, type CarpetaImap } from '../components/CorreoArbol';
import { BotonEtiquetas, ChipsEtiquetas, SeccionEtiquetas, esCarpetaEtiqueta, useEtiquetasCorreo } from '../components/EtiquetasCorreo';
import { getActiveOrganizacionId } from '../lib/api';
import SignatureEditor from '../components/SignatureEditor';
import { getStoredGmailToken, saveGmailToken, clearGmailToken, getLastMailAccount, saveLastMailAccount, readDraftsRaw, writeDraftsRaw } from '../lib/mailLocalState';
import { aviso, confirmar } from "../lib/avisos";
import { confirmarAntesDeEnviar } from "../lib/preferencias";
import { t, locale as localeApp } from '../lib/i18n';
import { avisoSyncCorreo } from '../lib/avisoSyncCorreo';

// ─── Constants ────────────────────────────────────────────────────────────────

const GMAIL_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
const GMAIL_SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/gmail.labels',
].join(' ');
const MAIL_THEME_KEY = 'lextech-email-theme-v2';
type MailTheme = 'dark' | 'light';
// Key de pineados es por cuenta (evita que se mezclen Gmail e IMAP)
const pinnedKey = (accountKey: string) => `lextech-email-pinned-${accountKey}`;
const API = (() => {
  const raw = import.meta.env.VITE_API_BASE_URL?.trim();
  if (raw) {
    const base = /^https?:\/\//i.test(raw) ? raw : 'https://' + raw;
    return base.replace(/\/+$/, '') + '/api';
  }
  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0';
    if (!isLocal) return 'https://vantia.up.railway.app/api';
  }
  return 'http://localhost:4000/api';
})();

// Decoded Quoted-Printable encoding (e.g. =C3=A1 → á) used in email signatures
function decodeQP(input: string): string {
  return input
    .replace(/=\r?\n/g, '')
    .replace(/((?:=[0-9A-Fa-f]{2})+)/g, (match) => {
      const bytes = (match.match(/=[0-9A-Fa-f]{2}/g) || []).map(b => parseInt(b.slice(1), 16));
      try { return new TextDecoder('utf-8').decode(new Uint8Array(bytes)); } catch { return match; }
    });
}

// Extend Window for Gmail GIS (avoid conflict with Agenda's declaration)
interface GmailGIS {
  accounts: {
    oauth2: {
      initTokenClient: (cfg: {
        client_id: string;
        scope: string;
        login_hint?: string;
        callback: (resp: { access_token?: string; error?: string; expires_in?: number }) => void;
      }) => { requestAccessToken: () => void };
      // Flujo de código de autorización (access_type=offline) -- a diferencia
      // de initTokenClient, esto permite obtener un refresh_token para que el
      // backend pueda renovar el acceso a Gmail sin depender del navegador.
      initCodeClient: (cfg: {
        client_id: string;
        scope: string;
        login_hint?: string;
        ux_mode?: 'popup' | 'redirect';
        access_type?: 'offline' | 'online';
        prompt?: string;
        callback: (resp: { code?: string; error?: string }) => void;
      }) => { requestCode: () => void };
    };
  };
}

// ─── Types ────────────────────────────────────────────────────────────────────

interface ParsedEmail {
  id: string;
  threadId?: string;
  labelIds: string[];
  from: string;
  fromName: string;
  to: string;
  cc: string;
  subject: string;
  snippet: string;
  date: string;
  isRead: boolean;
  isStarred: boolean;
  bodyHtml: string;
  bodyText: string;
  hasAttachments: boolean;
  attachments?: EmailAttachmentMeta[];
  source: 'gmail' | 'imap' | 'draft';
  isPinned?: boolean;
  draftId?: string;
  expedienteId?: string | null;
  /** Cabeceras Message-ID / References (Gmail) para enlazar las respuestas. */
  messageId?: string;
  references?: string;
}

interface ExpedienteOption {
  id: string;
  label: string;
}

interface EmailAttachmentMeta {
  filename: string;
  contentType: string;
  size: number;
}

interface GmailLabel {
  id: string;
  name: string;
  type: string;
  messagesUnread?: number;
  messagesTotal?: number;
}

interface PendingDeleteLabel {
  id: string;
  name: string;
}

interface PendingDeleteAccount {
  id: string;
  name: string;
  email: string;
  /** imap: cuenta IMAP/POP3 · gmail: perfil conectado con Google */
  tipo: 'imap' | 'gmail';
  /** Qué se pierde y qué se conserva (null mientras se calcula). */
  impacto?: { total: number; vinculados: number; usadaEnVistas: boolean } | null;
  borrando?: boolean;
}

type ImapSystemFolderKey = 'INBOX' | 'SENT' | 'DRAFTS' | 'TRASH' | 'SPAM' | 'ARCHIVE';

interface ImapFolderInfo {
  path: string;
  name: string;
  specialUse?: string;
  flags: string[];
  delimiter?: string;
  /** Carpeta contenedor: solo agrupa subcarpetas, no se puede abrir. */
  noSelect?: boolean;
}

interface ImapAccount {
  id: string;
  label: string;
  email: string;
  imap_host: string;
  imap_port?: number;
  imap_secure?: boolean;
  smtp_host: string;
  smtp_port?: number;
  smtp_secure?: boolean;
  username?: string;
  protocol?: string;
  active: boolean;
  last_sync_at: string | null;
  /** Anomalía reciente de sincronización (ver recordSyncWarning en el backend). */
  sync_warning?: string | null;
  /** Lo enviado puede ir a spam: dominio sin verificar en Brevo (ver avisoEnvioDominio). */
  envio_warning?: string | null;
  /** El servidor rechaza la contraseña: Dominica deja de intentarlo hasta que se actualice. */
  auth_error?: string | null;
}

interface ComposeData {
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
  replyToId?: string;
  draftId?: string;
  /** Respuesta en Gmail: Message-ID, References e hilo del original. */
  replyMessageId?: string;
  replyReferences?: string;
  replyThreadId?: string;
}

interface RecipientSuggestion {
  email: string;
  name: string;
  source: string;
}

interface ComposeAttachment {
  name: string;
  type: string;
  size: number;
  dataBase64: string;
}

interface GmailProfile {
  emailAddress: string;
  messagesTotal?: number;
}

interface SavedOAuthProfile {
  id: string;
  provider: 'google' | string;
  email: string;
  display_name?: string | null;
  avatar_url?: string | null;
  external_id?: string | null;
  last_used_at?: string | null;
  /** Google retiró el permiso: hay que volver a conectar. */
  auth_error?: string | null;
  /** El servidor puede renovar el acceso solo (tiene refresh token). */
  renovable?: boolean;
}

interface LocalDraft {
  id: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
  updated_at: string;
}

interface ImapApiEmail {
  id: string;
  uid?: number | null;
  folder: string;
  from_email?: string | null;
  from_name?: string | null;
  to_emails?: string | null;
  cc_emails?: string | null;
  subject?: string | null;
  snippet?: string | null;
  body_html?: string | null;
  body_text?: string | null;
  is_read: boolean;
  is_starred: boolean;
  has_attachments?: boolean;
  attachments_json?: string | null;
  sent_at?: string | null;
  account_id?: string | null;
  account_label?: string | null;
  account_email?: string | null;
  expediente_id?: string | null;
}

// ─── Gmail Service ────────────────────────────────────────────────────────────

// Reparte `items` entre como mucho `limit` llamadas en paralelo -- lanzar
// decenas de peticiones individuales a la API de Gmail de golpe (p.ej. el
// detalle de cada correo de un lote de 72 mensajes nuevos) dispara su límite
// de "demasiadas peticiones" (429) y se pierden sin cargar.
async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return results;
}

class GmailService {
  private token: string;
  private base = 'https://gmail.googleapis.com/gmail/v1/users/me';

  constructor(token: string) { this.token = token; }

  private async req<T>(path: string, opts?: RequestInit, attempt = 0): Promise<T> {
    const res = await fetch(`${this.base}${path}`, {
      ...opts,
      headers: {
        Authorization: `Bearer ${this.token}`,
        ...(opts?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(opts?.headers || {}),
      },
    });
    // 429 (demasiadas peticiones) -- normalmente puntual, sobre todo cuando
    // hay un lote grande de correos nuevos que pedir de golpe. Se reintenta
    // con espera creciente (respetando Retry-After si Google lo manda) antes
    // de darlo por perdido, en vez de que ese correo concreto quede sin
    // cargar para siempre.
    if (res.status === 429 && attempt < 4) {
      const retryAfter = Number(res.headers.get('Retry-After'));
      const waitMs = retryAfter > 0 ? retryAfter * 1000 : Math.min(8000, 400 * 2 ** attempt) + Math.random() * 250;
      await new Promise((r) => setTimeout(r, waitMs));
      return this.req<T>(path, opts, attempt + 1);
    }
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      const code = body?.error?.code || res.status;
      const msg  = body?.error?.message || `Error ${res.status}`;
      throw Object.assign(new Error(msg), { code });
    }
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    if (!text) return undefined as T;
    return JSON.parse(text) as T;
  }

  async getProfile(): Promise<GmailProfile> { return this.req('/profile'); }
  async listLabels(): Promise<{ labels: GmailLabel[] }> { return this.req('/labels'); }

  async listMessages(labelIds: string[] = ['INBOX'], pageToken?: string, q?: string, max = 50) {
    const p = new URLSearchParams({ maxResults: String(max) });
    labelIds.forEach(id => p.append('labelIds', id));
    if (pageToken) p.set('pageToken', pageToken);
    if (q) p.set('q', q);
    return this.req<{ messages?: { id: string }[]; nextPageToken?: string }>(
      `/messages?${p}`,
    );
  }

  async getMessage(id: string, format = 'full'): Promise<any> {
    return this.req(`/messages/${id}?format=${format}`);
  }

  async sendMessage(raw: string, threadId?: string) {
    // Con threadId, Gmail la guarda en la misma conversación que el original.
    return this.req('/messages/send', { method: 'POST', body: JSON.stringify(threadId ? { raw, threadId } : { raw }) });
  }

  async modifyMessage(id: string, add: string[] = [], remove: string[] = []) {
    return this.req(`/messages/${id}/modify`, {
      method: 'POST',
      body: JSON.stringify({ addLabelIds: add, removeLabelIds: remove }),
    });
  }

  async markRead(id: string, read: boolean) {
    return this.modifyMessage(id, read ? [] : ['UNREAD'], read ? ['UNREAD'] : []);
  }

  async toggleStar(id: string, starred: boolean) {
    return this.modifyMessage(id, starred ? ['STARRED'] : [], starred ? [] : ['STARRED']);
  }

  async trash(id: string) { return this.req(`/messages/${id}/trash`, { method: 'POST' }); }
  async untrash(id: string) { return this.req(`/messages/${id}/untrash`, { method: 'POST' }); }
  async deleteLabel(id: string) { return this.req(`/labels/${id}`, { method: 'DELETE' }); }
  async createLabel(name: string) {
    return this.req('/labels', {
      method: 'POST',
      body: JSON.stringify({
        name,
        labelListVisibility: 'labelShow',
        messageListVisibility: 'show',
      }),
    });
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function b64d(str: string): string {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  try {
    return decodeURIComponent(
      atob(b64).split('').map(c => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')).join(''),
    );
  } catch { return atob(b64); }
}

function readLocalDrafts(): LocalDraft[] {
  try {
    // Por usuario y organización (ver lib/mailLocalState).
    const raw = JSON.parse(readDraftsRaw() || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function writeLocalDrafts(drafts: LocalDraft[]) {
  writeDraftsRaw(JSON.stringify(drafts));
}

function upsertLocalDraft(draft: LocalDraft) {
  const drafts = readLocalDrafts();
  const next = [draft, ...drafts.filter((item) => item.id !== draft.id)]
    .sort((a, b) => +new Date(b.updated_at) - +new Date(a.updated_at))
    .slice(0, 50);
  writeLocalDrafts(next);
  return next;
}

function removeLocalDraft(id?: string | null) {
  if (!id) return readLocalDrafts();
  const next = readLocalDrafts().filter((item) => item.id !== id);
  writeLocalDrafts(next);
  return next;
}

const GMAIL_LABEL_NAMES: Record<string, string> = {
  INBOX:                'Bandeja de entrada',
  STARRED:              'Destacados',
  IMPORTANT:            'Importantes',
  SENT:                 'Enviados',
  DRAFT:                'Borradores',
  SPAM:                 'Spam',
  TRASH:                'Papelera',
  UNREAD:               'No leídos',
  CHAT:                 'Chats',
  SNOOZED:              'En espera',
  CATEGORY_PERSONAL:    'Personal',
  CATEGORY_SOCIAL:      'Redes sociales',
  CATEGORY_PROMOTIONS:  'Promociones',
  CATEGORY_UPDATES:     'Actualizaciones',
  CATEGORY_FORUMS:      'Foros',
};

function normalizeLabelName(value: unknown, fallback = 'Carpeta sin nombre') {
  const raw = (() => {
    if (typeof value === 'string') return value.trim();
    if (value && typeof value === 'object') {
      const record = value as Record<string, unknown>;
      const nested = record.name ?? record.label ?? record.value ?? record.id;
      if (typeof nested === 'string') return nested.trim();
    }
    return '';
  })();
  if (!raw) return fallback;
  if (GMAIL_LABEL_NAMES[raw]) return GMAIL_LABEL_NAMES[raw];
  // Quitar prefijo "Label_XXXXXXXX/" o "CATEGORY_" si no está en el mapa
  return raw.replace(/^Label_[^/]+\//, '').replace(/^CATEGORY_/, '');
}

function readPinnedEmailIds(accountKey = 'default'): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(pinnedKey(accountKey)) || '[]');
    return Array.isArray(raw) ? raw.map(String) : [];
  } catch {
    return [];
  }
}

function writePinnedEmailIds(ids: string[], accountKey = 'default') {
  localStorage.setItem(pinnedKey(accountKey), JSON.stringify(Array.from(new Set(ids))));
}

function hdr(headers: { name: string; value: string }[], name: string) {
  return headers.find(h => h.name.toLowerCase() === name.toLowerCase())?.value || '';
}

function parseNameEmail(raw: string): { name: string; email: string } {
  const m = raw.match(/^(.*?)\s*<(.+?)>$/);
  if (m) return { name: m[1].trim().replace(/^"|"$/g, ''), email: m[2] };
  return { name: '', email: raw.trim() };
}

function extractBody(payload: any): { html: string; text: string } {
  let html = '', text = '';
  const walk = (p: any) => {
    if (!p) return;
    const mt = p.mimeType || '';
    if (mt === 'text/html' && p.body?.data && !html) html = b64d(p.body.data);
    else if (mt === 'text/plain' && p.body?.data && !text) text = b64d(p.body.data);
    if (p.parts) p.parts.forEach(walk);
  };
  walk(payload);
  return { html, text };
}

function parseGmailMessage(msg: any): ParsedEmail {
  const headers = msg.payload?.headers || [];
  const from = hdr(headers, 'From');
  const { name: fromName, email: fromEmail } = parseNameEmail(from);
  const { html, text } = extractBody(msg.payload || {});
  const dateRaw = hdr(headers, 'Date');
  const date = dateRaw
    ? new Date(dateRaw).toISOString()
    : new Date(Number(msg.internalDate || 0)).toISOString();
  const hasAtt = (function chk(parts: any[]): boolean {
    return (parts || []).some(p => (p.filename && p.filename.length > 0) || chk(p.parts || []));
  })(msg.payload?.parts || []);
  return {
    id: msg.id, threadId: msg.threadId, labelIds: msg.labelIds || [],
    from: fromEmail, fromName,
    to: hdr(headers, 'To'), cc: hdr(headers, 'Cc'),
    subject: hdr(headers, 'Subject') || '(Sin asunto)',
    snippet: msg.snippet || '', date,
    isRead: !(msg.labelIds || []).includes('UNREAD'),
    isStarred: (msg.labelIds || []).includes('STARRED'),
    bodyHtml: html, bodyText: text, hasAttachments: hasAtt,
    messageId: hdr(headers, 'Message-ID') || hdr(headers, 'Message-Id') || undefined,
    references: hdr(headers, 'References') || undefined,
    source: 'gmail',
    isPinned: readPinnedEmailIds().includes(String(msg.id)),
  };
}

function mapFolderToImapApi(
  folder: FolderKey,
  imapFolderMap?: Partial<Record<ImapSystemFolderKey, string>>,
): string {
  const fallback: Record<string, string> = {
    INBOX: 'INBOX',
    SENT: 'Sent',
    DRAFTS: 'Drafts',
    TRASH: 'Trash',
    SPAM: 'Spam',
    ARCHIVE: 'Archive',
  };
  return imapFolderMap?.[folder as ImapSystemFolderKey] || fallback[folder] || folder;
}

function parseImapEmail(row: ImapApiEmail): ParsedEmail {
  let attachments: EmailAttachmentMeta[] | undefined;
  if (row.attachments_json) {
    try { attachments = JSON.parse(row.attachments_json); } catch { attachments = undefined; }
  }
  return {
    id: row.id,
    labelIds: row.folder ? [row.folder] : [],
    from: row.from_email || '',
    fromName: row.from_name || '',
    to: row.to_emails || '',
    cc: row.cc_emails || '',
    subject: row.subject || '(Sin asunto)',
    snippet: decodeQP(row.snippet || ''),
    date: row.sent_at || new Date().toISOString(),
    isRead: Boolean(row.is_read),
    isStarred: Boolean(row.is_starred),
    bodyHtml: decodeQP(row.body_html || ''),
    bodyText: decodeQP(row.body_text || ''),
    hasAttachments: Boolean(row.has_attachments),
    attachments,
    source: 'imap',
    isPinned: readPinnedEmailIds().includes(String(row.id)),
    expedienteId: row.expediente_id || null,
  };
}

function fmtAttachmentSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

/** Nombre de una carpeta IMAP a partir de su ruta: «INBOX.GESTIONADO» → «GESTIONADO». */
function nombreCarpeta(ruta: string) {
  const partes = String(ruta || '').split(/[./]/).filter(Boolean);
  return partes[partes.length - 1] || ruta;
}

function fmtDate(d: string | null) {
  if (!d) return '';
  const dt = new Date(d), now = new Date();
  if (dt.toDateString() === now.toDateString())
    return dt.toLocaleTimeString(localeApp(), { hour: '2-digit', minute: '2-digit' });
  if (dt.getFullYear() === now.getFullYear())
    return dt.toLocaleDateString(localeApp(), { day: 'numeric', month: 'short' });
  return dt.toLocaleDateString(localeApp(), { day: '2-digit', month: '2-digit', year: '2-digit' });
}

function fmtFull(d: string | null) {
  if (!d) return '';
  return new Date(d).toLocaleString(localeApp(), {
    weekday: 'long', year: 'numeric', month: 'long',
    day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

function initials(name: string, email: string) {
  if (name?.trim()) {
    const p = name.trim().split(/\s+/);
    return (p.length > 1 ? p[0][0] + p[p.length - 1][0] : name.slice(0, 2)).toUpperCase();
  }
  return email.slice(0, 2).toUpperCase();
}

const AVATAR_COLORS = ['#4f46e5','#0891b2','#059669','#d97706','#dc2626','#7c3aed','#db2777'];
function avatarBg(str: string) {
  let h = 0;
  for (const c of str) h = (h * 31 + c.charCodeAt(0)) & 0xffff;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

function normalizeRecipients(value: string): string[] {
  return value
    .split(/[;,]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function replaceLastRecipient(value: string, nextValue: string): string {
  const parts = value.split(/[;,]/);
  if (parts.length <= 1) return `${nextValue}, `;
  parts[parts.length - 1] = ` ${nextValue}`;
  return `${parts.join(',').replace(/\s+/g, ' ').trim()}, `;
}

function buildRaw({ from, fromName, to, cc, bcc, subject, body, inReplyTo, references, attachments = [] }: {
  from: string; fromName?: string; to: string; cc?: string; bcc?: string;
  subject: string; body: string; inReplyTo?: string; references?: string;
  attachments?: ComposeAttachment[];
}): string {
  const boundaryMixed = `mix_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const boundaryAlt = `alt_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const lines = [
    `From: ${fromName ? `${fromName} <${from}>` : from}`,
    `To: ${to}`,
    ...(cc  ? [`Cc: ${cc}`]   : []),
    ...(bcc ? [`Bcc: ${bcc}`] : []),
    `Subject: =?UTF-8?B?${btoa(unescape(encodeURIComponent(subject)))}?=`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundaryMixed}"`,
    ...(inReplyTo ? [`In-Reply-To: ${inReplyTo}`, `References: ${[references, inReplyTo].filter(Boolean).join(' ')}`] : []),
    '',
    `--${boundaryMixed}`,
    `Content-Type: multipart/alternative; boundary="${boundaryAlt}"`,
    '',
    `--${boundaryAlt}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    btoa(unescape(encodeURIComponent(body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()))),
    '',
    `--${boundaryAlt}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    btoa(unescape(encodeURIComponent(body))),
    '',
    `--${boundaryAlt}--`,
    ...attachments.flatMap((attachment) => [
      '',
      `--${boundaryMixed}`,
      `Content-Type: ${attachment.type || 'application/octet-stream'}; name="${attachment.name.replace(/"/g, '')}"`,
      'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment; filename="${attachment.name.replace(/"/g, '')}"`,
      '',
      attachment.dataBase64,
    ]),
    '',
    `--${boundaryMixed}--`,
  ];
  return btoa(unescape(encodeURIComponent(lines.join('\r\n'))))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

// ─── Avatar Component ─────────────────────────────────────────────────────────

function Avatar({
  name, email, size = 36, src,
}: { name: string; email: string; size?: number; src?: string }) {
  if (src) {
    return (
      <img
        src={src}
        style={{
          width: size, height: size, borderRadius: '50%',
          objectFit: 'cover', flexShrink: 0,
        }}
        alt={name}
      />
    );
  }
  return (
    <div
      style={{
        width: size, height: size, background: avatarBg(email),
        borderRadius: '50%', display: 'flex', alignItems: 'center',
        justifyContent: 'center', flexShrink: 0,
        color: 'white', fontSize: size * 0.38, fontWeight: 700,
      }}>
      {initials(name, email)}
    </div>
  );
}

// ─── Compose Window ───────────────────────────────────────────────────────────

function ComposeWindow({
  data, fromEmail, fromName, gmail, accountId, getToken, onClose, onSent,
  autoOpenTemplates, autoOpenAttachments,
}: {
  data: ComposeData;
  fromEmail: string;
  fromName: string;
  gmail: GmailService | null;
  accountId?: string | null;
  getToken: () => Promise<string>;
  /** draft: se guarda como borrador. descartar: se cierra sin guardar y, si venía de Borradores, se quita de allí. */
  onClose: (draft?: ComposeData, opts?: { descartar?: boolean }) => void;
  onSent: (draftId?: string) => void;
  autoOpenTemplates?: boolean;
  autoOpenAttachments?: boolean;
}) {
  const [to, setTo]         = useState(data.to);
  const [cc, setCc]         = useState(data.cc);
  const [bcc, setBcc]       = useState(data.bcc);
  const [subject, setSubject] = useState(data.subject);
  const [showCc, setShowCc]   = useState(!!data.cc);
  const [showBcc, setShowBcc] = useState(!!data.bcc);
  const [minimized, setMinimized] = useState(false);
  // «Cancelar» con algo escrito: preguntar si se guarda como borrador o se descarta (27/11/2026).
  const [preguntaCerrar, setPreguntaCerrar] = useState(false);
  const { isCollapsed } = useSidebar();
  const [sending, setSending] = useState(false);
  const [sent, setSent]       = useState(false);
  const [error, setError]     = useState('');
  const [attachments, setAttachments] = useState<ComposeAttachment[]>([]);
  const [suggestions, setSuggestions] = useState<RecipientSuggestion[]>([]);
  const [recipientField, setRecipientField] = useState<'to' | 'cc' | 'bcc' | null>(null);
  const [showSigMenu, setShowSigMenu]  = useState(false);
  const [showTplMenu, setShowTplMenu]  = useState(false);
  const bodyRef      = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sigMenuRef   = useRef<HTMLDivElement>(null);
  const tplMenuRef   = useRef<HTMLDivElement>(null);

  // Firmas y plantillas desde la BD compartida
  const [signatures, setSignatures] = useState<EmailSignature[]>([]);
  const [templates,  setTemplates]  = useState<EmailTemplate[]>([]);

  useEffect(() => {
    fetchSharedTemplates('email_signature', getToken).then(rows =>
      setSignatures(rows.map(r => ({ id: r.id, name: r.name, html: decodeQP((r.data as any).html || ''), isDefault: r.is_default })))
    );
    fetchSharedTemplates('email_template', getToken).then(rows =>
      setTemplates(rows.map(r => ({ id: r.id, name: r.name, subject: (r.data as any).subject || '', html: (r.data as any).html || '' })))
    );
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Insertar firma en el cuerpo
  const insertSignature = (sig: EmailSignature) => {
    if (!bodyRef.current) return;
    const sep = '<br/><br/><hr style="border:none;border-top:1px solid #e5e7eb;margin:8px 0"/>';
    bodyRef.current.innerHTML = (bodyRef.current.innerHTML || '') + sep + sig.html;
    setShowSigMenu(false);
  };

  // Aplicar plantilla (reemplaza asunto y cuerpo)
  const applyTemplate = (tpl: EmailTemplate) => {
    if (tpl.subject) setSubject(tpl.subject);
    if (bodyRef.current && tpl.html) bodyRef.current.innerHTML = tpl.html;
    setShowTplMenu(false);
  };

  // Auto-insertar firma predeterminada al abrir (solo si no hay body previo).
  // Las firmas llegan del servidor después de montar: antes este efecto corría
  // con la lista vacía y la predeterminada no se ponía nunca.
  const defaultSigApplied = useRef(false);
  useEffect(() => {
    if (defaultSigApplied.current) return;
    const defaultSig = signatures.find(s => s.isDefault);
    if (!defaultSig || !bodyRef.current) return;
    defaultSigApplied.current = true;
    const vacio = !(bodyRef.current.textContent || '').trim() && !bodyRef.current.querySelector('img,table');
    if (!data.body && vacio) {
      const sep = '<br/><br/><hr style="border:none;border-top:1px solid #e5e7eb;margin:8px 0"/>';
      bodyRef.current.innerHTML = sep + defaultSig.html;
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signatures]);

  // Cerrar menús al hacer clic fuera
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (sigMenuRef.current && !sigMenuRef.current.contains(e.target as Node)) setShowSigMenu(false);
      if (tplMenuRef.current && !tplMenuRef.current.contains(e.target as Node)) setShowTplMenu(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Auto-abrir plantillas / adjuntos según los parámetros de navegación
  useEffect(() => {
    if (autoOpenTemplates) setTimeout(() => setShowTplMenu(true), 300);
    if (autoOpenAttachments) setTimeout(() => fileInputRef.current?.click(), 400);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const buildDraftPayload = useCallback((): ComposeData | null => {
    const body = bodyRef.current?.innerHTML || data.body || '';
    const hasContent = [to, cc, bcc, subject, body.replace(/<[^>]+>/g, '').trim()].some(Boolean);
    if (!hasContent) return null;
    return {
      draftId: data.draftId || `draft-${Date.now()}`,
      to,
      cc,
      bcc,
      subject,
      body,
      replyToId: data.replyToId,
    };
  }, [bcc, cc, data.body, data.draftId, data.replyToId, subject, to]);

  const cancelar = () => {
    if (!buildDraftPayload()) { onClose(undefined, { descartar: !!data.draftId }); return; }
    setPreguntaCerrar(true);
  };
  const borrar = async () => {
    if (buildDraftPayload() && !(await confirmar({
      titulo: t("¿Borrar este correo?"),
      mensaje: data.draftId ? t("Se quitará de Borradores y no se podrá recuperar.") : t("No se guardará como borrador y no se podrá recuperar."),
      confirmar: t("Borrar"),
      cancelar: t("Seguir escribiendo"),
      peligro: true,
    }))) return;
    onClose(undefined, { descartar: true });
  };

  // Initialize contenteditable body (body from data takes priority over auto-signature)
  useEffect(() => {
    if (bodyRef.current && data.body) {
      bodyRef.current.innerHTML = data.body;
      // En una respuesta/reenvío el cuerpo citado ya viene con un primer
      // párrafo vacío para que el usuario escriba -- coloca el cursor ahí
      // en vez de dejarlo al final (después de toda la cita), que es donde
      // el navegador lo pondría por defecto.
      if (data.replyToId || /^<p><br\/?><\/p>/.test(data.body)) {
        const el = bodyRef.current;
        const range = document.createRange();
        const sel = window.getSelection();
        const firstNode = el.firstChild;
        if (firstNode) {
          range.setStart(firstNode, 0);
          range.collapse(true);
          sel?.removeAllRanges();
          sel?.addRange(range);
        }
        el.focus();
      }
    }
  }, []); // eslint-disable-line

  const activeRecipientValue = recipientField === 'to'
    ? to
    : recipientField === 'cc'
      ? cc
      : recipientField === 'bcc'
        ? bcc
        : '';

  useEffect(() => {
    if (!recipientField) {
      setSuggestions([]);
      return;
    }

    const rawTerm = activeRecipientValue.split(/[;,]/).pop()?.trim() || '';
    const handle = window.setTimeout(async () => {
      try {
        const token = await getToken();
        const res = await fetch(`${API}/email/contacts/suggestions?q=${encodeURIComponent(rawTerm)}&limit=8`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const payload = await res.json();
        if (res.ok && payload?.success) setSuggestions(payload.data || []);
      } catch {
        setSuggestions([]);
      }
    }, 180);

    return () => window.clearTimeout(handle);
  }, [activeRecipientValue, getToken, recipientField]);

  const applySuggestion = (field: 'to' | 'cc' | 'bcc', suggestion: RecipientSuggestion) => {
    const nextValue = suggestion.name && suggestion.name !== suggestion.email
      ? `${suggestion.name} <${suggestion.email}>`
      : suggestion.email;

    if (field === 'to') setTo((prev) => replaceLastRecipient(prev, nextValue));
    if (field === 'cc') setCc((prev) => replaceLastRecipient(prev, nextValue));
    if (field === 'bcc') setBcc((prev) => replaceLastRecipient(prev, nextValue));
    setSuggestions([]);
    setRecipientField(null);
  };

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files?.length) return;

    const loaded = await Promise.all(
      Array.from(files).map((file) => new Promise<ComposeAttachment>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result || '');
          resolve({
            name: file.name,
            type: file.type || 'application/octet-stream',
            size: file.size,
            dataBase64: result.split(',')[1] || '',
          });
        };
        reader.onerror = () => reject(new Error(t("No se pudo leer {name}", { name: file.name })));
        reader.readAsDataURL(file);
      })),
    );

    setAttachments((prev) => [...prev, ...loaded]);
  };

  const handleSend = async () => {
    if (!to.trim())      { setError(t("Añade al menos un destinatario")); return; }
    if (!subject.trim()) { setError(t("El asunto está vacío")); return; }
    if (!gmail && !accountId) { setError(t("Selecciona o configura una cuenta IMAP/SMTP para enviar")); return; }
    if (attachments.reduce((t, a) => t + (a.size || 0), 0) > 25 * 1024 * 1024) {
      setError(t("Los adjuntos suman más de 25 MB: compártelos con un enlace o envíalos en varios correos."));
      return;
    }
    // Ajustes → Preferencias de trabajo → "Confirmar antes de enviar".
    if (confirmarAntesDeEnviar() && !(await confirmar({
      titulo: t("¿Enviar este correo?"),
      mensaje: t("Para: {trim}{v}\nAsunto: {trim2}", { trim: to.trim(), v: attachments.length ? ` · ${attachments.length} adjunto${attachments.length === 1 ? '' : 's'}` : '', trim2: subject.trim() }),
      confirmar: t("Enviar"),
    }))) return;
    setSending(true); setError('');
    try {
      const html = bodyRef.current?.innerHTML || '';
      if (gmail) {
        const raw = buildRaw({
          from: fromEmail, fromName, to, cc, bcc, subject, body: html,
          // Antes iba el id interno del correo, no su Message-ID: la respuesta
          // no quedaba enlazada con el original.
          inReplyTo: data.replyMessageId,
          references: data.replyReferences,
          attachments,
        });
        await gmail.sendMessage(raw, data.replyThreadId);
        // Registro del envío (contactos, trazabilidad): no hace falta esperarlo.
        void getToken().then((token) => fetch(`${API}/email/gmail/log-sent`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            to,
            cc,
            bcc,
            subject,
            snippet: html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220),
            has_attachments: attachments.length > 0,
          }),
        })).catch(() => {});
      } else {
        const token = await getToken();
        const res = await fetch(`${API}/email/send`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          // reply_to_id: el servidor enlaza la respuesta con el original.
          // attachments: antes no se mandaban con cuentas IMAP (se perdían).
          body: JSON.stringify({
            account_id: accountId, to, cc, bcc, subject, html,
            reply_to_id: data.replyToId || undefined,
            attachments: attachments.map((a) => ({ name: a.name, type: a.type, dataBase64: a.dataBase64 })),
          }),
        });
        if (!res.ok) throw new Error((await res.json()).error || t("Error al enviar"));
      }
      setSent(true);
      setTimeout(() => onSent(data.draftId), 800);
    } catch (e: any) { setError(e.message); }
    finally { setSending(false); }
  };

  if (sent) {
    return (
      <div className="fixed bottom-6 right-6 z-50 bg-white rounded-2xl shadow-2xl border border-gray-200 p-5 flex items-center gap-3">
        <CheckCircle2 className="text-green-500" size={22} />
        <span className="text-sm font-medium text-gray-700">{t("Mensaje enviado")}</span>
      </div>
    );
  }

  const isFullscreen = !minimized;

  return (
    <div className={`fixed z-50 bg-white shadow-2xl border border-gray-200 flex flex-col transition-all duration-200
      ${minimized
        ? 'bottom-0 right-6 w-80 h-12 rounded-t-2xl'
        // En móvil el sidebar va oculto (hidden md:flex en DashboardLayout), así
        // que solo desde md hace falta dejar hueco a su ancho real (w-16/w-64) --
        // antes esto se posicionaba con inset-4 relativo a toda la ventana, sin
        // contar con el sidebar, y el panel quedaba tapado/cortado por él.
        : `top-4 right-4 bottom-4 left-4 rounded-2xl ${isCollapsed ? 'md:left-20' : 'md:left-[17rem]'}`
      }`}>
      {/* Header */}
      <div
        className={`flex items-center justify-between px-4 py-3 select-none flex-shrink-0 ${minimized ? 'bg-gray-800 rounded-t-2xl cursor-pointer' : 'bg-gray-800 rounded-t-2xl'}`}
        onClick={() => minimized && setMinimized(false)}>
        <span className="text-white text-sm font-semibold truncate pr-2">
          {subject || t("Nuevo mensaje")}
        </span>
        <div className="flex items-center gap-2 text-gray-300">
          <button onClick={e => { e.stopPropagation(); setMinimized(m => !m); }}
            className="hover:text-white transition-colors p-0.5 rounded"
            title={minimized ? t("Expandir") : t("Minimizar")}>
            {minimized ? <Maximize2 size={14}/> : <Minimize2 size={14}/>}
          </button>
          <button
            onClick={e => { e.stopPropagation(); onClose(buildDraftPayload() || undefined); }}
            className="hover:text-white transition-colors p-0.5 rounded" title={t("Cerrar")}>
            <X size={16} />
          </button>
        </div>
      </div>

      {!minimized && preguntaCerrar && (
        <div className="absolute inset-0 z-[60] flex items-center justify-center rounded-2xl bg-slate-900/30 p-4" onClick={() => setPreguntaCerrar(false)}>
          <div role="dialog" aria-modal="true" className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h4 className="text-base font-bold text-gray-900">{t("¿Qué hacemos con este correo?")}</h4>
            <p className="mt-1 text-sm text-gray-500">{t("Puedes guardarlo en Borradores para terminarlo más tarde o descartarlo.")}</p>
            <div className="mt-4 flex flex-col gap-2">
              <button type="button" autoFocus onClick={() => { setPreguntaCerrar(false); onClose(buildDraftPayload() || undefined); }}
                className="w-full rounded-full bg-[#ab0433] px-4 py-2 text-sm font-semibold text-white hover:bg-[#8f022a]">{t("Guardar como borrador")}</button>
              <button type="button" onClick={() => { setPreguntaCerrar(false); onClose(undefined, { descartar: true }); }}
                className="peligro w-full rounded-full border border-red-200 px-4 py-2 text-sm font-semibold text-red-600 hover:bg-red-50">{data.draftId ? t("Borrar el borrador") : t("Descartar")}</button>
              <button type="button" onClick={() => setPreguntaCerrar(false)}
                className="w-full rounded-full px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100">{t("Seguir escribiendo")}</button>
            </div>
          </div>
        </div>
      )}

      {!minimized && (
        <div className="flex flex-col flex-1 min-h-0">
          {/* From */}
          <div className="border-b border-gray-100 px-4 py-1.5">
            <div className="flex items-center gap-2">
              <span className="text-xs text-gray-400 w-6 flex-shrink-0">{t("De")}</span>
              <span className="text-sm text-gray-700 truncate">
                {fromName ? `${fromName} <${fromEmail}>` : fromEmail}
              </span>
            </div>
          </div>
          {/* To */}
          <div className="border-b border-gray-100 px-4">
            <div className="flex items-center gap-2 py-1.5">
              <span className="text-xs text-gray-400 w-6 flex-shrink-0">{t("Para")}</span>
              <input
                value={to}
                onFocus={() => setRecipientField('to')}
                onChange={e => { setTo(e.target.value); setRecipientField('to'); }}
                placeholder={t("Destinatarios")}
                className="flex-1 text-sm outline-none placeholder-gray-300 min-w-0" />
              <button
                onClick={() => setShowCc(s => !s)}
                className="text-xs text-gray-400 hover:text-gray-600 flex-shrink-0">{t("Cc")}</button>
              <button
                onClick={() => setShowBcc(s => !s)}
                className="text-xs text-gray-400 hover:text-gray-600 flex-shrink-0">{t("Bcc")}</button>
            </div>
          </div>
          {recipientField && suggestions.length > 0 && (
            <div className="px-4 py-2 border-b border-gray-100 bg-white">
              <div className="rounded-xl border border-red-100 bg-red-50/70 overflow-hidden">
                {suggestions.map((suggestion) => (
                  <button
                    key={`${suggestion.email}-${suggestion.source}`}
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => applySuggestion(recipientField, suggestion)}
                    className="w-full px-3 py-2 text-left hover:bg-red-100 transition-colors border-b border-red-100 last:border-b-0">
                    <p className="text-sm font-medium text-gray-800">{suggestion.name || suggestion.email}</p>
                    <p className="text-xs text-gray-500">
                      {suggestion.email}
                      {suggestion.source ? ` · ${suggestion.source}` : ''}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}
          {showCc && (
            <div className="border-b border-gray-100 px-4">
              <div className="flex items-center gap-2 py-1.5">
                <span className="text-xs text-gray-400 w-6 flex-shrink-0">{t("Cc")}</span>
                <input value={cc} onFocus={() => setRecipientField('cc')} onChange={e => { setCc(e.target.value); setRecipientField('cc'); }} placeholder={t("Copias")}
                  className="flex-1 text-sm outline-none placeholder-gray-300" />
              </div>
            </div>
          )}
          {showBcc && (
            <div className="border-b border-gray-100 px-4">
              <div className="flex items-center gap-2 py-1.5">
                <span className="text-xs text-gray-400 w-6 flex-shrink-0">{t("Bcc")}</span>
                <input value={bcc} onFocus={() => setRecipientField('bcc')} onChange={e => { setBcc(e.target.value); setRecipientField('bcc'); }} placeholder={t("Copia oculta")}
                  className="flex-1 text-sm outline-none placeholder-gray-300" />
              </div>
            </div>
          )}
          <CorreoBilingue destinatarios={`${to},${cc},${bcc}`} getToken={getToken} bodyRef={bodyRef} subject={subject} setSubject={setSubject} />
          {/* Subject */}
          <div className="border-b border-gray-100 px-4">
            <input
              value={subject} onChange={e => setSubject(e.target.value)}
              placeholder={t("Asunto")}
              className="w-full text-sm outline-none py-2 placeholder-gray-300" />
          </div>

          {/* Formatting toolbar */}
          <div className="flex items-center gap-0.5 px-3 py-1.5 border-b border-gray-100 bg-gray-50 flex-wrap">
            {[
              { icon: <Bold size={13}/>,          cmd: 'bold',          title: 'Negrita (Ctrl+B)' },
              { icon: <Italic size={13}/>,        cmd: 'italic',        title: 'Cursiva (Ctrl+I)' },
              { icon: <Underline size={13}/>,     cmd: 'underline',     title: 'Subrayado (Ctrl+U)' },
            ].map(({ icon, cmd, title }) => (
              <button key={cmd} type="button" title={title} onMouseDown={e => { e.preventDefault(); document.execCommand(cmd); }}
                className="p-1.5 rounded hover:bg-gray-200 text-gray-600 transition-colors">{icon}</button>
            ))}
            <div className="w-px h-4 bg-gray-200 mx-1"/>
            {[
              { icon: <AlignLeft size={13}/>,   cmd: 'justifyLeft',   title: 'Alinear izquierda' },
              { icon: <AlignCenter size={13}/>, cmd: 'justifyCenter', title: 'Centrar' },
              { icon: <AlignRight size={13}/>,  cmd: 'justifyRight',  title: 'Alinear derecha' },
            ].map(({ icon, cmd, title }) => (
              <button key={cmd} type="button" title={title} onMouseDown={e => { e.preventDefault(); document.execCommand(cmd); }}
                className="p-1.5 rounded hover:bg-gray-200 text-gray-600 transition-colors">{icon}</button>
            ))}
            <div className="w-px h-4 bg-gray-200 mx-1"/>
            <button type="button" title={t("Lista")} onMouseDown={e => { e.preventDefault(); document.execCommand('insertUnorderedList'); }}
              className="p-1.5 rounded hover:bg-gray-200 text-gray-600 transition-colors"><List size={13}/></button>
            <div className="w-px h-4 bg-gray-200 mx-1"/>
            <select onMouseDown={e => e.stopPropagation()} onChange={e => document.execCommand('fontSize', false, e.target.value)}
              className="text-xs text-gray-600 bg-transparent border-0 outline-none cursor-pointer px-1">
              {[1,2,3,4,5,6].map(s => <option key={s} value={s}>{[8,10,12,14,16,18][s-1]}{t("pt")}</option>)}
            </select>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-auto px-5 py-3">
            <div
              ref={bodyRef}
              contentEditable
              suppressContentEditableWarning
              className="outline-none text-sm text-gray-800 leading-relaxed h-full"
              style={{ fontFamily: 'Arial, sans-serif', minHeight: 200 }}
            />
          </div>

          {attachments.length > 0 && (
            <div className="px-4 pb-2 flex flex-wrap gap-2">
              {attachments.map((attachment, index) => (
                <div
                  key={`${attachment.name}-${index}`}
                  className="inline-flex items-center gap-2 rounded-full border border-red-100 bg-red-50 px-3 py-1 text-xs text-gray-700">
                  <Paperclip size={12} className="text-[#ab0433]" />
                  <span>{attachment.name}</span>
                  <button
                    type="button"
                    onClick={() => setAttachments((prev) => prev.filter((_, itemIndex) => itemIndex !== index))}
                    className="peligro text-gray-400 hover:text-red-500">
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {error && (
            <div className="px-4 pb-2">
              <p className="peligro text-xs text-red-500 flex items-center gap-1">
                <AlertCircle size={12} /> {error}
              </p>
            </div>
          )}

          {/* Toolbar */}
          <div className="flex items-center gap-1 px-4 py-3 border-t border-gray-100 flex-wrap">
            <button
              onClick={handleSend} disabled={sending}
              className="flex items-center gap-2 bg-[#ab0433] hover:bg-[#8f022a] text-white text-sm font-medium px-4 py-2 rounded-full transition-colors disabled:opacity-60 mr-1">
              {sending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}{t("Enviar")}</button>
            <button type="button" onClick={cancelar} disabled={sending}
              className="mr-1 px-4 py-2 text-sm font-medium text-gray-600 border border-gray-200 rounded-full hover:bg-gray-50 hover:text-gray-800 transition-colors disabled:opacity-60">
              {t("Cancelar")}</button>

            {/* Adjuntar */}
            <input ref={fileInputRef} type="file" multiple className="hidden"
              onChange={(event) => { handleFilesSelected(event.target.files).catch((e: Error) => setError(e.message)); event.target.value = ''; }}
            />
            <button type="button" onClick={() => fileInputRef.current?.click()}
              title={t("Adjuntar archivo")}
              className="p-2 text-gray-400 hover:text-[#ab0433] hover:bg-red-50 rounded-full transition-colors">
              <Paperclip size={16} />
            </button>

            {/* Firma */}
            <div className="relative" ref={sigMenuRef}>
              <button
                type="button"
                title={t("Insertar firma")}
                onClick={() => { setShowSigMenu(v => !v); setShowTplMenu(false); }}
                className={`flex items-center gap-1 px-2 py-1.5 text-xs font-medium rounded-lg transition-colors ${showSigMenu ? 'bg-indigo-50 text-indigo-700' : 'text-gray-500 hover:bg-gray-100 hover:text-gray-700'}`}>
                <Edit3 size={14} />{" "}{t("Firma")}</button>
              {showSigMenu && (
                <div className="absolute bottom-full mb-1 left-0 bg-white border border-gray-200 rounded-xl shadow-xl z-50 min-w-[180px] overflow-hidden">
                  {signatures.length === 0 ? (
                    <p className="px-3 py-2.5 text-xs text-gray-400">{t("No hay firmas creadas.")}<br/>{t("Ve a Configuración → Firmas.")}</p>
                  ) : signatures.map(sig => (
                    <button key={sig.id} onClick={() => insertSignature(sig)}
                      className="w-full flex items-center gap-2 px-3 py-2.5 text-left text-xs hover:bg-indigo-50 transition-colors border-b border-gray-50 last:border-0">
                      <Edit3 size={12} className="text-indigo-400 shrink-0" />
                      <span className="truncate font-medium text-gray-700">{sig.name}</span>
                      {sig.isDefault && <span className="ml-auto text-[10px] text-indigo-500 shrink-0">{t("★ Por defecto")}</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Plantilla */}
            <div className="relative" ref={tplMenuRef}>
              <button
                type="button"
                title={t("Aplicar plantilla de correo")}
                onClick={() => { setShowTplMenu(v => !v); setShowSigMenu(false); }}
                className={`flex items-center gap-1 px-2 py-1.5 text-xs font-medium rounded-lg transition-colors ${showTplMenu ? 'bg-indigo-50 text-indigo-700' : 'text-gray-500 hover:bg-gray-100 hover:text-gray-700'}`}>
                <FileText size={14} />{" "}{t("Plantilla")}</button>
              {showTplMenu && (
                <div className="absolute bottom-full mb-1 left-0 bg-white border border-gray-200 rounded-xl shadow-xl z-50 min-w-[200px] overflow-hidden">
                  {templates.length === 0 ? (
                    <p className="px-3 py-2.5 text-xs text-gray-400">{t("No hay plantillas creadas.")}<br/>{t("Ve a Configuración → Plantillas.")}</p>
                  ) : templates.map(tpl => (
                    <button key={tpl.id} onClick={() => applyTemplate(tpl)}
                      className="w-full flex flex-col items-start px-3 py-2.5 text-left text-xs hover:bg-indigo-50 transition-colors border-b border-gray-50 last:border-0">
                      <span className="font-medium text-gray-700 truncate w-full">{tpl.name}</span>
                      {tpl.subject && <span className="text-gray-400 truncate w-full">{t("Asunto:")}{" "}{tpl.subject}</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex-1" />
            <button onClick={() => { void borrar(); }}
              title={t("Borrar este correo")}
              className="peligro p-2 text-gray-400 hover:text-red-500 hover:bg-gray-100 rounded-full transition-colors">
              <Trash2 size={16} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Sidebar ──────────────────────────────────────────────────────────────────

type FolderKey =
  | 'INBOX'
  | 'STARRED'
  | 'PINNED'
  | 'ALL'
  | 'SNOOZED'
  | 'IMPORTANT'
  | 'SENT'
  | 'DRAFTS'
  | 'SCHEDULED'
  | 'SPAM'
  | 'TRASH'
  | string;

/** Carpetas fijas del lateral, iguales para Gmail e IMAP (27/11/2026). */
const CARPETAS_COMUNES: FolderKey[] = ['INBOX', 'STARRED', 'PINNED', 'SENT', 'DRAFTS', 'SPAM', 'TRASH'];

const SYSTEM_FOLDERS: {
  key: FolderKey; label: string; icon: LucideIcon;
}[] = [
  { key: 'INBOX',   label: 'Recibidos',        icon: Inbox    },
  { key: 'STARRED', label: 'Destacados',       icon: Star     },
  { key: 'SNOOZED', label: 'Pospuestos',       icon: RotateCcw },
  { key: 'PINNED',  label: 'Pineados',         icon: Pin      },
  { key: 'IMPORTANT', label: 'Importantes',    icon: AlertCircle },
  { key: 'SENT',    label: 'Enviados',         icon: Send     },
  { key: 'DRAFTS',  label: 'Borradores',       icon: FileText },
  { key: 'SCHEDULED', label: 'Programados',    icon: Send     },
  { key: 'ALL',     label: 'Todos',            icon: Mail     },
  { key: 'SPAM',    label: 'Spam',             icon: Shield   },
  { key: 'TRASH',   label: 'Papelera',         icon: Trash2   },
  { key: 'ARCHIVE', label: 'Archivo',          icon: Archive  },
];

// ─── Connect Account Modal ────────────────────────────────────────────────────

function ConnectAccountModal({
  savedGmailProfiles, imapAccounts, onConnectNewGmail, onReconnectProfile, onAddImap,
  onEditImap, onDeleteImap, onClose,
}: {
  savedGmailProfiles: SavedOAuthProfile[];
  imapAccounts: ImapAccount[];
  onConnectNewGmail: () => void;
  onReconnectProfile: (profile: SavedOAuthProfile) => void;
  onAddImap: () => void;
  onEditImap: (acc: ImapAccount) => void;
  onDeleteImap: (id: string) => void;
  onClose: () => void;
}) {
  const GoogleIcon = () => (
    <svg width={18} height={18} viewBox="0 0 24 24" className="flex-shrink-0">
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
    </svg>
  );

  const hasExisting = savedGmailProfiles.length > 0 || imapAccounts.length > 0;

  const totalAccounts = savedGmailProfiles.length + imapAccounts.length;

  return (
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/20 backdrop-blur-sm" onClick={onClose}>
      <div
        className="bg-white w-full sm:max-w-lg sm:mx-4 sm:rounded-3xl rounded-t-3xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
        onClick={e => e.stopPropagation()}>

        {/* Header */}
        <div className="px-6 pt-6 pb-4 flex items-start justify-between gap-4 flex-shrink-0">
          <div>
            <h2 className="text-xl font-bold text-gray-900 tracking-tight">{t("Cuentas de correo")}</h2>
            <p className="text-sm text-gray-400 mt-0.5">
              {totalAccounts === 0 ? t("Conecta tu primera cuenta") : t("{totalAccounts} cuenta{v} configurada{v2}", { totalAccounts: totalAccounts, v: totalAccounts > 1 ? 's' : '', v2: totalAccounts > 1 ? 's' : '' })}
            </p>
          </div>
          <button onClick={onClose} className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-xl transition-colors mt-0.5 flex-shrink-0">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 pb-6 space-y-6">
          {/* Connected accounts */}
          {hasExisting && (
            <div className="space-y-2">
              <p className="text-[11px] font-bold text-gray-400 uppercase tracking-[0.12em]">{t("Conectadas")}</p>
              <div className="space-y-2">
                {savedGmailProfiles.map(profile => (
                  <div key={profile.id} className="flex items-center gap-3 p-3 rounded-2xl border border-gray-100 bg-gray-50/60 group hover:border-red-100 hover:bg-red-50/30 transition-all">
                    <div className="relative flex-shrink-0">
                      <div className="w-10 h-10 rounded-xl bg-white border border-gray-200 flex items-center justify-center shadow-sm">
                        <GoogleIcon />
                      </div>
                      <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 bg-green-400 border-2 border-white rounded-full" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-gray-800 truncate">{profile.display_name || profile.email}</p>
                      <p className="text-xs text-gray-400 truncate">{profile.email}{" "}{t("· Gmail")}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => { onReconnectProfile(profile); onClose(); }}
                      className="flex-shrink-0 flex items-center gap-1.5 text-xs font-medium text-gray-500 hover:text-[#ab0433] px-2.5 py-1.5 rounded-xl hover:bg-red-50 transition-colors opacity-0 group-hover:opacity-100">
                      <RotateCcw size={12} />{" "}{t("Reconectar")}</button>
                  </div>
                ))}
                {imapAccounts.map(acc => (
                  <div key={acc.id} className="flex items-center gap-3 p-3 rounded-2xl border border-gray-100 bg-gray-50/60 group hover:border-indigo-100 hover:bg-indigo-50/30 transition-all">
                    <div className="relative flex-shrink-0">
                      <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center">
                        <AtSign size={18} className="text-indigo-500" />
                      </div>
                      <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 bg-green-400 border-2 border-white rounded-full" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-gray-800 truncate">{acc.label || acc.email}</p>
                      <p className="text-xs text-gray-400 truncate">{acc.email}{" "}{t("· IMAP")}</p>
                    </div>
                    <div className="flex items-center gap-1 flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        type="button"
                        onClick={() => { onEditImap(acc); onClose(); }}
                        title={t("Editar")}
                        className="p-1.5 rounded-xl text-gray-400 hover:text-indigo-600 hover:bg-indigo-100 transition-colors">
                        <Pencil size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); onDeleteImap(acc.id); }}
                        title={t("Eliminar")}
                        className="peligro p-1.5 rounded-xl text-gray-400 hover:text-[#ab0433] hover:bg-red-50 transition-colors">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Add account */}
          <div className="space-y-2">
            <p className="text-[11px] font-bold text-gray-400 uppercase tracking-[0.12em]">{t("Añadir cuenta")}</p>
            <div className="grid gap-2">
              {GMAIL_CLIENT_ID && (
                <button
                  type="button"
                  onClick={() => { onConnectNewGmail(); onClose(); }}
                  className="flex items-center gap-4 p-4 rounded-2xl border-2 border-dashed border-gray-200 hover:border-red-300 hover:bg-red-50/40 transition-all text-left group">
                  <div className="w-10 h-10 rounded-xl bg-white border border-gray-200 flex items-center justify-center shadow-sm flex-shrink-0 group-hover:shadow-md transition-shadow">
                    <GoogleIcon />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-gray-800">{t("Google / Gmail")}</p>
                    <p className="text-xs text-gray-400 mt-0.5">{t("Conexión OAuth segura · sin contraseñas")}</p>
                  </div>
                  <div className="flex-shrink-0 flex items-center gap-1 text-xs font-medium text-yellow-600 bg-yellow-50 px-2 py-1 rounded-lg">
                    <Zap size={11} />{" "}{t("Rápido")}</div>
                </button>
              )}
              <button
                type="button"
                onClick={() => { onAddImap(); onClose(); }}
                className="flex items-center gap-4 p-4 rounded-2xl border-2 border-dashed border-gray-200 hover:border-indigo-300 hover:bg-indigo-50/40 transition-all text-left group">
                <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center flex-shrink-0 group-hover:shadow-md transition-shadow">
                  <AtSign size={18} className="text-indigo-500" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-gray-800">{t("IMAP / POP3")}</p>
                  <p className="text-xs text-gray-400 mt-0.5">{t("Outlook, corporativo, dominio propio...")}</p>
                </div>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Sidebar ──────────────────────────────────────────────────────────────────

// ── Árbol de carpetas IMAP (como Thunderbird) ────────────────────────────────
// El servidor da las carpetas como lista plana con la ruta completa
// ("Clientes/2025", "INBOX.Proveedores"...). Aquí se rehace la jerarquía con
// el separador de cada servidor, se ordena alfabéticamente en cada nivel y se
// permite plegar/desplegar. Las carpetas del sistema (Recibidos, Enviados...)
// ya salen arriba, así que solo aparecen aquí si tienen subcarpetas.

interface ImapFolderNode {
  path: string;
  name: string;
  selectable: boolean;
  children: ImapFolderNode[];
}

const IMAP_SYSTEM_LABELS: Record<ImapSystemFolderKey, string> = {
  INBOX: 'Recibidos', SENT: 'Enviados', DRAFTS: 'Borradores', TRASH: 'Papelera', SPAM: 'Spam', ARCHIVE: 'Archivo',
};

function buildImapFolderTree(folders: ImapFolderInfo[], systemLabels: Map<string, string>): ImapFolderNode[] {
  const nodes = new Map<string, ImapFolderNode>();
  const parentOf = new Map<string, string | null>();
  const ensure = (path: string, name: string, selectable: boolean) => {
    const existing = nodes.get(path);
    if (existing) { existing.selectable = existing.selectable || selectable; return existing; }
    const node: ImapFolderNode = { path, name: systemLabels.get(path.toLowerCase()) || name, selectable, children: [] };
    nodes.set(path, node);
    return node;
  };
  for (const f of folders) {
    const delim = f.delimiter || '/';
    ensure(f.path, f.name, !f.noSelect);
    // Crea también los padres que el servidor no haya listado (huecos).
    let child = f.path;
    let idx = child.lastIndexOf(delim);
    while (idx > 0) {
      const parent = child.slice(0, idx);
      if (!parentOf.has(child)) parentOf.set(child, parent);
      ensure(parent, parent.slice(parent.lastIndexOf(delim) + 1), false);
      child = parent;
      idx = child.lastIndexOf(delim);
    }
    if (!parentOf.has(child)) parentOf.set(child, null);
  }
  const roots: ImapFolderNode[] = [];
  for (const node of nodes.values()) {
    const parent = parentOf.get(node.path);
    if (parent && nodes.has(parent)) {
      const p = nodes.get(parent)!;
      if (!p.children.includes(node)) p.children.push(node);
    } else if (!roots.includes(node)) {
      roots.push(node);
    }
  }
  const byName = (a: ImapFolderNode, b: ImapFolderNode) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
  const prune = (list: ImapFolderNode[]): ImapFolderNode[] => list
    .map((n) => ({ ...n, children: prune(n.children) }))
    // Una carpeta del sistema ya está arriba en la lista fija: no se repite aquí;
    // sus subcarpetas (INBOX.GESTIONADO…) suben a «Carpetas» (27/11/2026, igual que Gmail).
    .flatMap((n) => (systemLabels.has(n.path.toLowerCase()) ? n.children : [n]))
    .sort(byName);
  return prune(roots);
}

function ImapFolderTree({
  folders, systemFolderMap, accountId, selectedFolder, onSelectFolder, disabled,
  activeItemCls, inactiveItemCls, activeIconCls, inactiveIconCls, emptyCls, noLeidosDe, onDelete,
}: {
  /** No leídos de una carpeta (por su ruta). */
  noLeidosDe?: (path: string) => number;
  /** Borrar la carpeta (solo las etiquetas de Gmail; IMAP no lo permite aún). */
  onDelete?: (path: string) => void;
  folders: ImapFolderInfo[];
  systemFolderMap: Partial<Record<ImapSystemFolderKey, string>>;
  accountId: string;
  selectedFolder: FolderKey;
  onSelectFolder: (f: FolderKey) => void;
  disabled: boolean;
  activeItemCls: string; inactiveItemCls: string; activeIconCls: string; inactiveIconCls: string; emptyCls: string;
}) {
  const storageKey = `vantia_imap_collapsed_${accountId}`;
  const [collapsed, setCollapsed] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem(storageKey) || '[]')); } catch { return new Set(); }
  });
  useEffect(() => {
    try { setCollapsed(new Set(JSON.parse(localStorage.getItem(storageKey) || '[]'))); } catch { setCollapsed(new Set()); }
  }, [storageKey]);
  const toggle = (path: string) => setCollapsed((prev) => {
    const next = new Set(prev);
    if (next.has(path)) next.delete(path); else next.add(path);
    try { localStorage.setItem(storageKey, JSON.stringify([...next])); } catch { /* noop */ }
    return next;
  });

  const tree = useMemo(() => {
    const systemLabels = new Map<string, string>();
    (Object.entries(systemFolderMap) as [ImapSystemFolderKey, string | undefined][]).forEach(([key, path]) => {
      if (path) systemLabels.set(path.toLowerCase(), IMAP_SYSTEM_LABELS[key]);
    });
    return buildImapFolderTree(folders, systemLabels);
  }, [folders, systemFolderMap]);

  if (!tree.length) return <div className={`px-4 py-2 text-xs ${emptyCls}`}>{t("No hay carpetas personalizadas en esta cuenta.")}</div>;

  const renderNode = (node: ImapFolderNode, depth: number): React.ReactNode => {
    const hasChildren = node.children.length > 0;
    const isOpen = hasChildren && !collapsed.has(node.path);
    const active = selectedFolder === node.path;
    return (
      <React.Fragment key={node.path}>
        <div
          className={`group mx-2 flex w-[calc(100%-16px)] items-center rounded-lg text-[13px] transition-colors ${active ? activeItemCls : inactiveItemCls} ${disabled ? 'opacity-40' : ''}`}
          style={{ paddingLeft: 4 + depth * 14 }}
        >
          <button
            type="button"
            onClick={() => hasChildren && toggle(node.path)}
            className={`shrink-0 flex h-6 w-5 items-center justify-center ${hasChildren ? '' : 'invisible'}`}
            title={isOpen ? t("Plegar") : t("Desplegar")}
            tabIndex={hasChildren ? 0 : -1}
          >
            {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => (node.selectable ? onSelectFolder(node.path) : hasChildren && toggle(node.path))}
            className="flex min-w-0 flex-1 items-center gap-2 py-2 pr-3 text-left disabled:cursor-not-allowed"
            title={node.path}
          >
            <Folder size={12} className={`shrink-0 ${active ? activeIconCls : inactiveIconCls}`} />
            <span className={`flex-1 truncate ${node.selectable ? '' : 'italic opacity-80'}`}>{node.name}</span>
            {(noLeidosDe?.(node.path) || 0) > 0 && <span className="shrink-0 text-[10px] font-semibold opacity-80">{noLeidosDe!(node.path)}</span>}
          </button>
          {onDelete && node.selectable && (
            <button type="button" disabled={disabled} onClick={() => onDelete(node.path)} title={t("Borrar carpeta")}
              className="mr-1 shrink-0 rounded-md p-1 opacity-0 transition-opacity hover:bg-black/5 group-hover:opacity-100 disabled:opacity-30">
              <Trash2 size={12} />
            </button>
          )}
        </div>
        {isOpen && node.children.map((c) => renderNode(c, depth + 1))}
      </React.Fragment>
    );
  };

  return <>{tree.map((n) => renderNode(n, 0))}</>;
}

function Sidebar({
  userEmail, userName, userAvatar, accountLoading, gmailProfile, gmailConnected, savedGmailProfiles, labels,
  selectedFolder, onSelectFolder, onCompose, onDisconnectGmail,
  onReconnectGoogleProfile, onDeleteGoogleProfile, onConnectAccount,
  onSync, syncing, unreadCount, draftCount, pinnedCount, imapAccounts, selectedImapAccountId,
  imapFolders, imapSystemFolderMap, onSelectGmail, onSelectImapAccount,
  onCreateLabel, onDeleteLabel,
  onCreateImapFolder, onProbeImap, onDeleteImapAccount, canUseMailbox, theme, noLeidosCarpetas,
}: {
  theme: MailTheme;
  userEmail: string; userName: string; userAvatar?: string;
  /** Las cuentas aún no han llegado: no mostrar ningún correo como activo. */
  accountLoading: boolean;
  gmailProfile: GmailProfile | null; gmailConnected: boolean;
  savedGmailProfiles: SavedOAuthProfile[];
  labels: GmailLabel[]; selectedFolder: FolderKey;
  onSelectFolder: (f: FolderKey) => void; onCompose: () => void;
  onDisconnectGmail: () => void;
  onReconnectGoogleProfile: (profile: SavedOAuthProfile) => void;
  onDeleteGoogleProfile: (profileId: string) => void;
  onConnectAccount: () => void;
  onSync: () => void; syncing: boolean;
  unreadCount: number; draftCount: number; pinnedCount: number;
  imapAccounts: ImapAccount[];
  selectedImapAccountId: string | null;
  imapFolders: ImapFolderInfo[];
  imapSystemFolderMap: Partial<Record<ImapSystemFolderKey, string>>;
  onSelectGmail: () => void;
  onSelectImapAccount: (accountId: string) => void;
  onCreateLabel: () => void;
  onDeleteLabel: (labelId: string) => void;
  onCreateImapFolder: () => void;
  onProbeImap: () => void;
  onDeleteImapAccount: (accountId: string) => void;
  canUseMailbox: boolean;
  /** No leídos por «idCuenta|carpeta» (GET /email/folder-counts). */
  noLeidosCarpetas: Map<string, number>;
}) {
  const userLabels = labels.filter(l => l.type === 'user');
  const categoryLabels = labels.filter((label) =>
    label.type === 'system' &&
    ['CATEGORY_SOCIAL', 'CATEGORY_UPDATES', 'CATEGORY_FORUMS', 'CATEGORY_PROMOTIONS', 'CATEGORY_PERSONAL'].includes(label.id),
  );
  const extraGmailSystemLabels = labels.filter((label) =>
    label.type === 'system' &&
    !['INBOX', 'STARRED', 'IMPORTANT', 'SENT', 'DRAFT', 'SPAM', 'TRASH', 'UNREAD', 'CHAT', 'SNOOZED', 'CATEGORY_SOCIAL', 'CATEGORY_UPDATES', 'CATEGORY_FORUMS', 'CATEGORY_PROMOTIONS', 'CATEGORY_PERSONAL'].includes(label.id),
  );
  const isImapActive = Boolean(selectedImapAccountId);
  const isGmailActive = gmailConnected && !isImapActive;
  // 27/11/2026: Gmail e IMAP con exactamente la misma estructura: estas
  // carpetas fijas, en este orden, y debajo «Carpetas» (las propias de IMAP o
  // las etiquetas de Gmail, en árbol). Lo que solo existía en Gmail
  // (Pospuestos, Importantes, Programados, Todos, Categorías) ya no se enseña.
  const visibleSystemFolders = CARPETAS_COMUNES
    .map((key) => SYSTEM_FOLDERS.find((f) => f.key === key))
    .filter((f): f is (typeof SYSTEM_FOLDERS)[number] => Boolean(f));
  // Gmail: las etiquetas propias como carpetas («Clientes/2026» → carpeta y subcarpeta).
  const carpetasGmail: ImapFolderInfo[] = userLabels.map((l) => ({ path: normalizeLabelName(l.name, l.id), name: normalizeLabelName(l.name, l.id).split('/').pop() || l.name, flags: [], delimiter: '/' }));
  const idEtiquetaPorRuta = new Map(userLabels.map((l) => [normalizeLabelName(l.name, l.id), l.id]));
  const rutaPorIdEtiqueta = new Map(userLabels.map((l) => [l.id, normalizeLabelName(l.name, l.id)]));
  const noLeidosEtiqueta = new Map(userLabels.map((l) => [normalizeLabelName(l.name, l.id), Number(l.messagesUnread || 0)]));
  // IMAP: el Archivo va con las demás carpetas (Gmail no tiene una carpeta Archivo).
  const mapaSistemaSinArchivo = { ...imapSystemFolderMap, ARCHIVE: undefined };
  const gmailBadgeByFolder = new Map(
    labels.map((label) => [label.id, Number(label.messagesUnread ?? label.messagesTotal ?? 0)]),
  );

  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const isLight = theme === 'light';
  const cx = (dark: string, light: string) => (isLight ? light : dark);
  const containerCls = cx(
    'bg-[linear-gradient(180deg,#0f172a_0%,#111827_100%)] text-slate-200',
    'erp-sidebar-glow-bg text-slate-600',
  );
  const sectionBorderCls = cx('border-white/10', 'border-slate-200');
  const sectionLabelCls = 'text-slate-500';
  const mutedTextCls = cx('text-slate-400', 'text-slate-500');
  const iconBtnCls = cx('text-slate-500 hover:text-red-300 hover:bg-white/6', 'text-slate-400 hover:text-red-600 hover:bg-slate-100');
  const activeItemCls = cx(
    'bg-red-600/20 text-white font-semibold',
    'bg-red-50 text-red-700 font-semibold',
  );
  const activeItemClsNoBold = cx(
    'bg-red-600/20 text-white',
    'bg-red-50 text-red-700',
  );
  const inactiveItemCls = cx('text-slate-300 hover:bg-white/6 hover:text-white', 'text-slate-600 hover:bg-slate-100 hover:text-slate-800');
  const activeIconCls = cx('text-red-400', 'text-red-600');
  const inactiveIconCls = cx('text-slate-500', 'text-slate-400');
  const badgeActiveCls = cx('bg-red-500/20 text-red-200', 'bg-red-100 text-red-700');
  const badgeInactiveCls = cx('bg-white/10 text-slate-300', 'bg-slate-200 text-slate-600');
  const nameActiveCls = cx('text-white', 'text-slate-800');

  return (
    <div className={`flex h-full min-h-0 flex-col ${containerCls}`}>
      {/* User info + Compose */}
      <div className={`flex-shrink-0 border-b px-3 pt-4 pb-3 flex flex-col gap-3 relative ${sectionBorderCls}`}>
        <button
          type="button"
          onClick={() => setAccountMenuOpen((o) => !o)}
          className={`flex items-center justify-between gap-2 p-2 rounded-lg border transition-colors text-left ${
            cx('border-white/10 bg-white/5 hover:border-white/20', 'border-slate-200 bg-white hover:border-slate-300')
          }`}>
          <div className="flex items-center gap-2.5 min-w-0 overflow-hidden">
            <Avatar name={userName} email={userEmail} src={userAvatar} size={30} />
            <div className="min-w-0 flex-1">
              <p className={`truncate text-xs font-semibold leading-tight ${nameActiveCls}`}>{userName}</p>
              <p className={`truncate text-[10.5px] leading-tight ${mutedTextCls}`}>
                {/* Nunca el correo de inicio de sesión del usuario: no tiene por
                    qué ser una cuenta de esta organización. */}
                {accountLoading
                  ? <span className="animate-pulse">{t("Cargando cuenta…")}</span>
                  : isImapActive
                    ? (imapAccounts.find(a => a.id === selectedImapAccountId)?.email || t("Ninguna cuenta seleccionada"))
                    : (gmailProfile?.emailAddress || t("Ninguna cuenta seleccionada"))}
              </p>
            </div>
          </div>
          <ChevronDown size={12} className={`flex-shrink-0 transition-transform ${mutedTextCls} ${accountMenuOpen ? 'rotate-180' : ''}`} />
        </button>

        {accountMenuOpen && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setAccountMenuOpen(false)} />
            <div className="absolute left-3 right-3 top-[calc(100%-8px)] z-50 rounded-xl border border-gray-200 bg-white shadow-xl overflow-hidden py-1.5 max-h-[60vh] overflow-y-auto">
              <p className="px-3 pt-1.5 pb-1 text-[10px] font-semibold text-gray-400 uppercase tracking-wider">{t("Cuentas conectadas")}</p>

              {savedGmailProfiles.map(profile => {
                const isActive = gmailConnected && gmailProfile?.emailAddress === profile.email && !selectedImapAccountId;
                // Dominica renueva el acceso sola: solo hace falta reconectar si
                // Google retiró el permiso o la cuenta se conectó sin renovación.
                const needsReauth = Boolean(profile.auth_error) || profile.renovable === false;
                return (
                  <div key={profile.id} className={`group mx-1.5 flex items-center gap-1 rounded-lg px-2 py-1.5 transition-colors ${isActive ? 'bg-red-50' : 'hover:bg-gray-50'}`}>
                    <button
                      type="button"
                      onClick={() => {
                        if (isActive) onSelectGmail(); else onReconnectGoogleProfile(profile);
                        setAccountMenuOpen(false);
                      }}
                      title={needsReauth ? t(profile.auth_error || "Hay que volver a conectar esta cuenta") : undefined}
                      className="flex flex-1 items-center gap-2 min-w-0 px-1 py-0.5 text-left">
                      <svg width={13} height={13} viewBox="0 0 24 24" className="flex-shrink-0">
                        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                        <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                        <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                      </svg>
                      <div className="min-w-0 flex-1">
                        <p className="text-[12px] font-medium truncate text-gray-800">{profile.display_name || profile.email}</p>
                        <p className="text-[10.5px] truncate text-gray-400">{profile.email}</p>
                      </div>
                      {isActive && <div className="w-1.5 h-1.5 rounded-full bg-green-400 flex-shrink-0" />}
                      {needsReauth && (
                        <span title={t("Hay que volver a conectar esta cuenta")} className="flex-shrink-0">
                          <AlertCircle size={11} className="text-orange-400" />
                        </span>
                      )}
                    </button>
                    {isActive ? (
                      <>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); onSync(); }}
                          disabled={syncing}
                          title={t("Sincronizar")}
                          className="opacity-0 group-hover:opacity-100 p-1 rounded-md text-gray-400 hover:text-[#ab0433] hover:bg-red-50 transition-all flex-shrink-0">
                          <RefreshCw size={12} className={syncing ? 'animate-spin' : ''} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); onDisconnectGmail(); setAccountMenuOpen(false); }}
                          title={t("Desconectar cuenta")}
                          className="peligro sm:opacity-0 sm:group-hover:opacity-100 p-1 rounded-md text-gray-400 hover:text-red-600 hover:bg-red-50 transition-all flex-shrink-0">
                          <LogIn size={12} className="rotate-180" />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); onDeleteGoogleProfile(profile.id); setAccountMenuOpen(false); }}
                        title={t("Desconectar cuenta")}
                        className="peligro sm:opacity-0 sm:group-hover:opacity-100 p-1 rounded-md text-gray-400 hover:text-red-600 hover:bg-red-50 transition-all flex-shrink-0">
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                );
              })}

              {imapAccounts.map(acc => (
                <div key={acc.id} className={`group mx-1.5 flex items-center gap-1 rounded-lg px-2 py-1.5 transition-colors ${
                  selectedImapAccountId === acc.id ? 'bg-red-50' : 'hover:bg-gray-50'
                }`}>
                  <button
                    type="button"
                    onClick={() => { onSelectImapAccount(acc.id); setAccountMenuOpen(false); }}
                    title={acc.auth_error ? t(acc.auth_error) : undefined}
                    className="flex flex-1 items-center gap-2 min-w-0 px-1 py-0.5 text-left">
                    <div className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${acc.auth_error ? 'bg-orange-400' : 'bg-green-400'}`} />
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] font-medium truncate text-gray-800">{acc.label || acc.email}</p>
                      <p className="text-[10.5px] truncate text-gray-400">{acc.email}</p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); onDeleteImapAccount(acc.id); setAccountMenuOpen(false); }}
                    title={t("Desconectar cuenta")}
                    className="peligro sm:opacity-0 sm:group-hover:opacity-100 p-1 rounded-md text-gray-400 hover:text-red-600 hover:bg-red-50 transition-all flex-shrink-0">
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}

              {savedGmailProfiles.length === 0 && imapAccounts.length === 0 && (
                <p className="px-3 py-2 text-[11.5px] text-gray-400">{t("Solo tienes esta cuenta conectada.")}</p>
              )}

              <div className="mt-1 pt-1 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => { onConnectAccount(); setAccountMenuOpen(false); }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-[12.5px] font-medium text-[#ab0433] hover:bg-red-50 transition-colors">
                  <Plus size={13} />{" "}{t("Conectar cuenta")}</button>
              </div>
            </div>
          </>
        )}

        {/* Compose */}
        <button
          onClick={onCompose}
          disabled={!canUseMailbox}
          className="w-full flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[#ab0433] to-[#cc184e] px-3 py-2.5 text-xs font-semibold text-white shadow-lg shadow-red-950/40 transition-all hover:from-[#c01040] hover:to-[#ab0433] disabled:cursor-not-allowed disabled:opacity-40">
          <Edit3 size={13} />{" "}{t("Redactar")}</button>
      </div>

      {/* Folder list */}
      <nav className="modules-scrollbar flex-1 overflow-y-auto py-2">
        {visibleSystemFolders.map(({ key, label, icon: Icon }) => {
          const active = selectedFolder === key;
          // Los mismos números para Gmail e IMAP.
          const badge = key === 'INBOX'
            ? unreadCount
            : key === 'DRAFTS'
              ? draftCount
              : key === 'PINNED'
                ? pinnedCount
                : 0;
          return (
            <button
              key={key}
              disabled={!canUseMailbox}
              onClick={() => onSelectFolder(key)}
              className={`mx-2 flex w-[calc(100%-16px)] items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] transition-colors ${
                active ? activeItemCls : inactiveItemCls
              } disabled:cursor-not-allowed disabled:opacity-40`}
              >
              <Icon size={14} className={active ? activeIconCls : inactiveIconCls} />
              <span className="flex-1 text-left">{t(label)}</span>
              {badge > 0 && (
                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                  active ? badgeActiveCls : badgeInactiveCls
                }`}>
                  {badge > 99 ? '99+' : badge}
                </span>
              )}
            </button>
          );
        })}

        {/* Etiquetas de Dominica: las mismas para Gmail e IMAP (27/11/2026) */}
        {(isGmailActive || selectedImapAccountId) && (
          <SeccionEtiquetas
            seleccionada={selectedFolder}
            onElegir={(c) => onSelectFolder(c as FolderKey)}
            disabled={!canUseMailbox}
            cls={{ borde: sectionBorderCls, titulo: sectionLabelCls, boton: iconBtnCls, activa: activeItemClsNoBold, inactiva: inactiveItemCls, apagado: mutedTextCls }}
          />
        )}

        {/* Carpetas propias: las mismas para Gmail (etiquetas) e IMAP */}
        {(isGmailActive || selectedImapAccountId) && (
          <div className={`mt-2 border-t pt-2 ${sectionBorderCls}`}>
            <div className="px-3 pb-1 flex items-center justify-between">
              <p className={`text-[10px] font-semibold uppercase tracking-wider ${sectionLabelCls}`}>{t("Carpetas")}</p>
              <div className="flex items-center">
                <button
                  type="button"
                  disabled={!canUseMailbox}
                  onClick={() => (selectedImapAccountId ? onCreateImapFolder() : onCreateLabel())}
                  className={`p-1 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${iconBtnCls}`}
                  title={t("Crear carpeta")}>
                  <FolderPlus size={12} />
                </button>
                {selectedImapAccountId && (
                  <button
                    type="button"
                    onClick={onProbeImap}
                    className={`p-1 rounded-full transition-colors ${iconBtnCls}`}
                    title={t("Diagnosticar buzón: revisa todas las carpetas del servidor y repara las atrasadas")}>
                    <Stethoscope size={12} />
                  </button>
                )}
              </div>
            </div>
            {selectedImapAccountId ? (
              <ImapFolderTree
                folders={imapFolders}
                systemFolderMap={mapaSistemaSinArchivo}
                accountId={selectedImapAccountId}
                selectedFolder={selectedFolder}
                onSelectFolder={onSelectFolder}
                disabled={!canUseMailbox}
                activeItemCls={activeItemClsNoBold}
                inactiveItemCls={inactiveItemCls}
                activeIconCls={activeIconCls}
                inactiveIconCls={inactiveIconCls}
                emptyCls={sectionLabelCls}
                noLeidosDe={(path) => noLeidosCarpetas.get(`${selectedImapAccountId}|${path}`) || 0}
              />
            ) : (
              <ImapFolderTree
                folders={carpetasGmail}
                systemFolderMap={{}}
                accountId={`gmail-${gmailProfile?.emailAddress || ''}`}
                selectedFolder={(rutaPorIdEtiqueta.get(selectedFolder) || selectedFolder) as FolderKey}
                onSelectFolder={(ruta) => onSelectFolder((idEtiquetaPorRuta.get(ruta) || ruta) as FolderKey)}
                disabled={!canUseMailbox}
                activeItemCls={activeItemClsNoBold}
                inactiveItemCls={inactiveItemCls}
                activeIconCls={activeIconCls}
                inactiveIconCls={inactiveIconCls}
                emptyCls={sectionLabelCls}
                noLeidosDe={(ruta) => noLeidosEtiqueta.get(ruta) || 0}
                onDelete={(ruta) => { const id = idEtiquetaPorRuta.get(ruta); if (id) onDeleteLabel(id); }}
              />
            )}
          </div>
        )}
      </nav>

      {/* Conectar cuenta */}
      <div className={`flex-shrink-0 border-t px-2 py-2 ${sectionBorderCls}`}>
        <button
          onClick={onConnectAccount}
          className={`w-full flex items-center gap-2 rounded-lg px-3 py-2 text-xs transition-colors ${iconBtnCls}`}>
          <Plus size={13} />{" "}{t("Conectar cuenta")}</button>
      </div>
    </div>
  );
}

// ─── Email List Item ──────────────────────────────────────────────────────────

function EmailItem({
  email, selected, onClick, onDoubleClick, onStar, sentFolder, compacta, onHover,
}: {
  email: ParsedEmail; selected: boolean;
  onClick: () => void;
  /** Precarga del cuerpo al pasar el ratón (solo correos ya leídos). */
  onHover?: () => void;
  onDoubleClick: () => void;
  onStar: (e: React.MouseEvent) => void;
  sentFolder?: boolean;
  /** Vista de árbol: tarjeta con «Nombre <correo>», fecha completa y asunto (27/11/2026). */
  compacta?: boolean;
}) {
  const [hovered, setHovered] = useState(false);
  if (compacta) {
    const unreadC = !email.isRead;
    const quien = sentFolder
      ? t("Para: {a}", { a: email.to || t('(sin destinatario)') })
      : email.fromName && email.from && email.fromName !== email.from ? `${email.fromName} <${email.from}>` : (email.fromName || email.from || '(desconocido)');
    const d = email.date ? new Date(email.date) : null;
    const fecha = !d ? '' : d.toDateString() === new Date().toDateString()
      ? d.toLocaleTimeString(localeApp(), { hour: '2-digit', minute: '2-digit' })
      : `${d.toLocaleDateString(localeApp(), { day: '2-digit', month: '2-digit', year: 'numeric' })}, ${d.toLocaleTimeString(localeApp(), { hour: '2-digit', minute: '2-digit' })}`;
    return (
      <a
        href={`/dashboard/correo?openEmail=${encodeURIComponent(email.id)}`}
        onClick={(e) => { e.preventDefault(); onClick(); }}
        onPointerEnter={onHover}
        onDoubleClick={(e) => { e.preventDefault(); onDoubleClick(); }}
        className={`group relative mx-2 my-1 block rounded-md border px-3 py-2 transition-colors ${
          selected ? 'border-red-300 bg-red-50/70' : unreadC ? 'border-slate-200 bg-white hover:border-slate-300' : 'border-slate-200 bg-white hover:bg-slate-50'
        }`}>
        {unreadC && !selected && <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r bg-red-400" />}
        <div className="flex items-baseline gap-2">
          <span className={`min-w-0 flex-1 truncate text-[12px] ${unreadC ? 'font-bold text-slate-900' : 'font-semibold text-slate-700'}`}>{quien}</span>
          <span className={`shrink-0 text-[11px] tabular-nums ${unreadC ? 'font-semibold text-slate-700' : 'text-slate-500'}`}>{fecha}</span>
        </div>
        <div className="mt-0.5 flex items-center gap-2">
          <span className={`min-w-0 flex-1 truncate text-[13px] ${unreadC ? 'font-semibold text-slate-800' : 'text-slate-700'}`}>
            {email.subject || <span className="italic opacity-50">{t("(sin asunto)")}</span>}
          </span>
          <ChipsEtiquetas emailId={email.id} />
          {email.hasAttachments && <Paperclip size={12} className="shrink-0 text-slate-400" />}
          <button onClick={onStar} title={email.isStarred ? t("Quitar estrella") : t("Marcar con estrella")}
            className={`shrink-0 rounded p-0.5 ${email.isStarred ? 'text-amber-400' : 'text-slate-300 hover:text-amber-400'}`}>
            <Star size={13} fill={email.isStarred ? 'currentColor' : 'none'} />
          </button>
        </div>
      </a>
    );
  }

  const displayName = sentFolder
    ? t("Para: {a}", { a: email.to || t('(sin destinatario)') })
    : (email.fromName || email.from || '(desconocido)');

  const unread = !email.isRead;

  return (
    <a
      href={`/dashboard/correo?openEmail=${encodeURIComponent(email.id)}`}
      onClick={(e) => { e.preventDefault(); onClick(); }}
      onDoubleClick={(e) => { e.preventDefault(); window.open(`/dashboard/correo?openEmail=${encodeURIComponent(email.id)}&solo=1`, '_blank'); }}
      onMouseEnter={() => { setHovered(true); onHover?.(); }}
      onMouseLeave={() => setHovered(false)}
      className={`relative flex items-start gap-3 border-b border-slate-100 px-4 py-3.5 cursor-pointer transition-colors duration-150 ${
        selected ? 'bg-red-50/60' : unread ? 'bg-white hover:bg-slate-50' : 'bg-slate-50/30 hover:bg-white'
      }`}>

      {/* Left indicator bar: rojo si está seleccionado, rojo más fino si solo no leído */}
      {selected && <span className="absolute left-0 top-0 bottom-0 w-1 bg-red-500" />}
      {!selected && unread && <span className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-8 rounded-r-md bg-red-400" />}

      {/* Avatar */}
      <div className="relative mt-0.5 flex-shrink-0">
        <Avatar name={email.fromName} email={email.from} size={34} />
      </div>

      {/* Content */}
      <div className="flex-1 min-w-0 overflow-hidden">

        {/* Row 1: name + date */}
        <div className="flex items-baseline justify-between gap-1.5 mb-0.5">
          <span className={`text-[13px] truncate leading-snug ${
            selected ? 'font-bold text-red-700' : unread ? 'font-bold text-slate-800' : 'font-semibold text-slate-700'
          }`}>
            {displayName}
          </span>
          <div className="flex items-center gap-1 flex-shrink-0">
            {/* Estrella en el flujo normal de la fila (no "absolute"), para
                que nunca se solape con la fecha -- antes vivía como botón
                flotante en la esquina y quedaba encima del texto. Se reserva
                el hueco siempre (invisible si no aplica) para que la fecha no
                salte de sitio al pasar el ratón. */}
            <button
              onClick={onStar}
              title={email.isStarred ? t("Quitar estrella") : t("Marcar con estrella")}
              className={`p-0.5 -m-0.5 rounded transition-colors ${
                email.isStarred
                  ? 'text-amber-400'
                  : hovered ? 'text-slate-400 hover:text-amber-400' : 'text-transparent'
              }`}
            >
              <Star size={11} fill={email.isStarred ? 'currentColor' : 'none'} />
            </button>
            <span className={`text-[11px] tabular-nums ${
              selected ? 'text-red-500' : unread ? 'font-semibold text-slate-600' : 'text-slate-400'
            }`}>
              {fmtDate(email.date)}
            </span>
          </div>
        </div>

        {/* Row 2: subject */}
        <div className={`text-[12.5px] truncate leading-snug mb-0.5 ${
          selected ? 'font-semibold text-slate-800' : unread ? 'font-semibold text-slate-700' : 'text-slate-600'
        }`}>
          {email.subject || <span className="italic opacity-50">{t("(sin asunto)")}</span>}
        </div>

        {/* Row 3: snippet + badges */}
        <div className="flex items-center gap-1.5">
          <p className="flex-1 text-[11.5px] truncate leading-snug text-slate-400">
            {email.snippet || <span className="italic">{t("Sin previsualización")}</span>}
          </p>
          <ChipsEtiquetas emailId={email.id} />
          <div className="flex items-center gap-1 flex-shrink-0">
            {email.isPinned && (
              <span title={t("Fijado")}>
                <Pin size={10} className="text-amber-500" />
              </span>
            )}
            {email.hasAttachments && (
              <span title={t("Tiene adjuntos")}>
                <Paperclip size={10} className="text-slate-400" />
              </span>
            )}
          </div>
        </div>

      </div>
    </a>
  );
}

// ─── Email Reader ─────────────────────────────────────────────────────────────

// Convierte URLs y direcciones de correo en enlaces clicables dentro de texto
// plano ya escapado (los emails de solo texto no traian ningun enlace activo).
function linkifyPlainText(escapedText: string): string {
  return escapedText
    .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/([\w.+-]+@[\w-]+\.[\w.-]+)(?![^<]*>)/g, '<a href="mailto:$1">$1</a>');
}

function buildEmailDoc(bodyHtml?: string | null, bodyText?: string | null): string {
  // Detect if bodyText is actually HTML (sometimes stored in wrong field)
  const looksLikeHtml = bodyText && /<[a-z][\s\S]*>/i.test(bodyText);
  const html = bodyHtml || (looksLikeHtml ? bodyText : null);
  const content = html
    || (bodyText
      ? `<pre style="font-family:inherit;white-space:pre-wrap;word-break:break-word;margin:0;padding:0">${linkifyPlainText(bodyText.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'))}</pre>`
      : '<p style="color:#9ca3af;font-style:italic;margin:0">Sin contenido</p>');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base target="_blank">
<style>
  html,body{margin:0;padding:0}
  body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;font-size:14.5px;color:#1f2937;line-height:1.75;background:#fff;word-break:break-word;overflow-wrap:break-word}
  a{color:#2563eb}a:hover{text-decoration:underline}
  img{max-width:100%!important;height:auto}
  *{box-sizing:border-box}
  blockquote{border-left:3px solid #e2e8f0;margin:8px 0;padding:4px 14px;color:#64748b}
  table{max-width:100%!important;border-collapse:collapse}
  pre{white-space:pre-wrap;word-break:break-word;font-family:inherit}
  p{margin:0 0 6px}
</style></head><body>${content}</body></html>`;
}

// ── Tarjeta de adjunto con miniatura de la primera página ─────────────────────
// Antes los adjuntos eran una "pastilla" plana con el nombre. Ahora cada uno es
// una tarjeta con vista previa: la imagen para adjuntos de imagen, la primera
// página incrustada para PDF, y un icono grande para el resto.
function attachmentKind(name: string, type?: string): 'image' | 'pdf' | 'word' | 'excel' | 'other' {
  const n = (name || '').toLowerCase();
  const t = (type || '').toLowerCase();
  if (t.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|svg)$/.test(n)) return 'image';
  if (t.includes('pdf') || n.endsWith('.pdf')) return 'pdf';
  if (t.includes('word') || t.includes('wordprocessingml') || /\.(docx?|odt|rtf)$/.test(n)) return 'word';
  if (t.includes('sheet') || t.includes('excel') || /\.(xlsx?|csv|ods)$/.test(n)) return 'excel';
  return 'other';
}

function EmailAttachmentCard({
  att, index, onDownload, onSaveToExpediente, loadPreviewUrl,
}: {
  att: { filename: string; contentType?: string; size: number };
  index: number;
  onDownload: () => void;
  onSaveToExpediente?: (rect: DOMRect) => void;
  loadPreviewUrl?: (index: number, contentType: string) => Promise<string | null>;
}) {
  const kind = attachmentKind(att.filename, att.contentType);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if ((kind !== 'image' && kind !== 'pdf') || !loadPreviewUrl) return;
    let cancelled = false;
    setLoadingPreview(true);
    loadPreviewUrl(index, att.contentType || (kind === 'pdf' ? 'application/pdf' : 'image/*'))
      .then((url) => { if (!cancelled) { setPreviewUrl(url); if (!url) setFailed(true); } })
      .catch(() => { if (!cancelled) setFailed(true); })
      .finally(() => { if (!cancelled) setLoadingPreview(false); });
    return () => { cancelled = true; };
  }, [kind, index, att.contentType, loadPreviewUrl]);

  const icon = kind === 'pdf' ? <FileText size={30} className="text-red-500" />
    : kind === 'word' ? <FileText size={30} className="text-blue-500" />
    : kind === 'excel' ? <FileText size={30} className="text-emerald-500" />
    : <Paperclip size={26} className="text-slate-400" />;

  return (
    <div className="group/att w-[170px] shrink-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition-shadow hover:shadow-md">
      <button
        type="button"
        onClick={onDownload}
        title={t("Descargar {filename}", { filename: att.filename })}
        className="block h-[150px] w-full overflow-hidden bg-slate-50">
        {kind === 'image' && previewUrl ? (
          <img src={previewUrl} alt={att.filename} className="h-full w-full object-cover" />
        ) : kind === 'pdf' && previewUrl && !failed ? (
          <div className="pointer-events-none h-full w-full overflow-hidden bg-white">
            <iframe
              src={`${previewUrl}#toolbar=0&navpanes=0&scrollbar=0&view=FitH`}
              title={att.filename}
              className="h-[420px] w-[170px] origin-top-left scale-[1.0] border-0"
              tabIndex={-1}
            />
          </div>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2">
            {loadingPreview ? <RefreshCw size={20} className="animate-spin text-slate-300" /> : icon}
          </div>
        )}
      </button>
      <div className="flex items-center gap-1 px-2 py-1.5">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[11px] font-semibold text-slate-700" title={att.filename}>{att.filename}</p>
          <p className="text-[10px] text-slate-400">{att.size > 0 ? fmtAttachmentSize(att.size) : ''}</p>
        </div>
        <button
          type="button"
          onClick={onDownload}
          title={t("Descargar")}
          className="shrink-0 rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-700">
          <Download size={13} />
        </button>
        {onSaveToExpediente && (
          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => onSaveToExpediente(e.currentTarget.getBoundingClientRect())}
            title={t("Guardar en un expediente")}
            className="shrink-0 rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-[#ab0433]">
            <FolderPlus size={13} />
          </button>
        )}
      </div>
    </div>
  );
}

function EmailReader({
  email, onReply, onReplyAll, onForward, onDelete, onStar, onBack,
  onPin, onRestore, onAssignLabel, onCreateLabel, userLabels, bodyLoading, theme,
  viewerName, viewerEmail, viewerAvatar, onDownloadAttachment, onLoadAttachmentPreview,
  expedienteOptions, onLinkExpediente, onCreateExpediente, linkingExpediente,
  onSaveAttachmentToExpediente, savingAttachmentIndex,
}: {
  email: ParsedEmail;
  onReply: () => void; onReplyAll: () => void; onForward: () => void;
  onDelete: () => void; onStar: () => void; onBack: () => void;
  onPin: () => void;
  onRestore?: () => void;
  onAssignLabel: (labelId: string) => void;
  onCreateLabel: () => void;
  userLabels: GmailLabel[];
  bodyLoading?: boolean;
  theme: MailTheme;
  viewerName: string;
  viewerEmail: string;
  viewerAvatar?: string;
  onDownloadAttachment?: (index: number) => void;
  onLoadAttachmentPreview?: (index: number, contentType: string) => Promise<string | null>;
  expedienteOptions?: ExpedienteOption[];
  onLinkExpediente?: (expedienteId: string | null) => void;
  onCreateExpediente?: (descripcion: string) => Promise<boolean>;
  linkingExpediente?: boolean;
  onSaveAttachmentToExpediente?: (index: number, expedienteId: string) => Promise<boolean>;
  savingAttachmentIndex?: number | null;
}) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  // «Añadir al CRM» (16/12/2026): abre el alta de oportunidad con el remitente.
  // Solo con permiso de edición en Clientes y si el correo no es de uno mismo.
  const { puede } = useOrganizacion();
  const enlaceCrm = useMemo(() => {
    const correo = String(email.from || '').trim();
    if (!puede('clientes', 'edicion') || !correo.includes('@')) return null;
    if (viewerEmail && correo.toLowerCase() === String(viewerEmail).toLowerCase()) return null;
    const p = new URLSearchParams({ nueva: '1', origen: 'correo', email: correo, nombre: email.fromName || correo.split('@')[0] });
    if (email.subject) p.set('asunto', String(email.subject).slice(0, 300));
    return `/dashboard/crm?${p}`;
  }, [email.from, email.fromName, email.subject, viewerEmail, puede]);
  const [iframeH, setIframeH] = useState(300);
  const [showRaw, setShowRaw] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [attachmentPickerIdx, setAttachmentPickerIdx] = useState<number | null>(null);
  const [attachmentTargetExp, setAttachmentTargetExp] = useState('');
  const [expLinkOpen, setExpLinkOpen] = useState(false);
  const [expLinkFilter, setExpLinkFilter] = useState('');
  const [expLinkMenuPos, setExpLinkMenuPos] = useState({ top: 0, left: 0 });
  const [creatingExp, setCreatingExp] = useState(false);
  const [newExpDesc, setNewExpDesc] = useState('');
  const expLinkBtnRef = useRef<HTMLButtonElement>(null);
  const expLinkMenuRef = useRef<HTMLDivElement>(null);

  const [attachmentMenuPos, setAttachmentMenuPos] = useState({ top: 0, left: 0 });
  const attachmentMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (attachmentPickerIdx === null) return;
    const handler = (e: MouseEvent) => {
      if (attachmentMenuRef.current && !attachmentMenuRef.current.contains(e.target as Node)) {
        setAttachmentPickerIdx(null);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [attachmentPickerIdx]);

  const openExpLinkMenu = useCallback(() => {
    if (!expLinkBtnRef.current) return;
    const r = expLinkBtnRef.current.getBoundingClientRect();
    setExpLinkMenuPos({ top: r.bottom + 6, left: r.left });
    setExpLinkFilter('');
    setCreatingExp(false);
    setNewExpDesc('');
    setExpLinkOpen((o) => !o);
  }, []);

  // La lista se porta fuera del panel del correo (que recorta su contenido
  // con overflow-hidden por las manchas decorativas de fondo), así que hay
  // que cerrarla a mano al hacer click fuera de ella.
  useEffect(() => {
    if (!expLinkOpen) return;
    const handler = (e: MouseEvent) => {
      if (
        expLinkBtnRef.current && !expLinkBtnRef.current.contains(e.target as Node) &&
        expLinkMenuRef.current && !expLinkMenuRef.current.contains(e.target as Node)
      ) setExpLinkOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [expLinkOpen]);

  // La lista puede traer el mismo expediente repetido (p.ej. si aparece
  // vinculado a más de un usuario en agenda) — se deduplica por id.
  const dedupedExpedienteOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: ExpedienteOption[] = [];
    for (const opt of expedienteOptions || []) {
      if (seen.has(opt.id)) continue;
      seen.add(opt.id);
      out.push(opt);
    }
    return out;
  }, [expedienteOptions]);

  const linkedExpedienteLabel = useMemo(
    () => dedupedExpedienteOptions.find((opt) => opt.id === email.expedienteId)?.label || '',
    [dedupedExpedienteOptions, email.expedienteId],
  );

  // ── Traducir al español un correo recibido en otro idioma ──
  const { getToken: getTokenTraduccion } = useAuth();
  // Idioma al que se traduce (por defecto español); se recuerda el último elegido.
  const [idiomaLectura, setIdiomaLectura] = useState<string>(() => {
    try { return localStorage.getItem('vantia.correo.idiomaTraduccion') || 'es'; } catch { return 'es'; }
  });
  const elegirIdiomaLectura = (codigo: string) => {
    setIdiomaLectura(codigo);
    try { localStorage.setItem('vantia.correo.idiomaTraduccion', codigo); } catch { /* sin almacenamiento */ }
  };
  const [traducciones, setTraducciones] = useState<Record<string, { html?: string; text?: string; asunto?: string }>>({});
  const [verTraduccion, setVerTraduccion] = useState(false);
  const [traduciendo, setTraduciendo] = useState(false);
  const [errorTraduccion, setErrorTraduccion] = useState('');
  useEffect(() => { setVerTraduccion(false); setErrorTraduccion(''); }, [email.id]);
  const traduccionActual = traducciones[`${email.id}|${idiomaLectura}`] || null;

  const traducirCorreo = async (idioma: string = idiomaLectura) => {
    const clave = `${email.id}|${idioma}`;
    if (traducciones[clave]) { setVerTraduccion(true); return; }
    // HTML si cabe (se conserva el formato); si no, el texto plano.
    const limpio = decodeQP(email.bodyHtml || '')
      .replace(/<head[\s\S]*?<\/head>/gi, '')
      .replace(/<(style|script)[\s\S]*?<\/\1>/gi, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .trim();
    const texto = decodeQP(email.bodyText || '') || limpio.replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ');
    const usarHtml = Boolean(limpio) && limpio.length <= 30000;
    const cuerpo = usarHtml ? limpio : texto.slice(0, 30000);
    if (!cuerpo.trim()) { setErrorTraduccion(t("Este correo no tiene texto que traducir.")); return; }
    setTraduciendo(true); setErrorTraduccion('');
    try {
      // Cuerpo y asunto en UNA sola petición a la IA (el cupo de Gemini va por peticiones).
      const rc = await apiFetch('/api/email/traducir', {
        getToken: getTokenTraduccion as any, method: 'POST',
        body: JSON.stringify({ texto: cuerpo, asunto: email.subject?.trim() || undefined, idioma, html: usarHtml, recibido: true }),
      });
      if (!rc?.success) throw new Error(rc?.error || t("No se pudo traducir."));
      setTraducciones((prev) => ({
        ...prev,
        [clave]: {
          ...(usarHtml ? { html: rc.data.traduccion } : { text: rc.data.traduccion }),
          asunto: rc.data.asunto || undefined,
        },
      }));
      setVerTraduccion(true);
    } catch (e: any) {
      setErrorTraduccion(e?.message || t("No se pudo traducir."));
    } finally {
      setTraduciendo(false);
    }
  };

  const srcDoc = useMemo(
    () => (verTraduccion && traduccionActual
      ? buildEmailDoc(traduccionActual.html || null, traduccionActual.text || null)
      : buildEmailDoc(decodeQP(email.bodyHtml || ''), decodeQP(email.bodyText || ''))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [email.id, email.bodyHtml, email.bodyText, verTraduccion, traduccionActual],
  );

  // Tope de altura del iframe: algunos correos (firmas con tablas/imágenes
  // espaciadoras, reenviados con HTML mal formado...) miden un scrollHeight
  // absurdamente grande aunque el contenido visible ocupe cuatro líneas --
  // sin este tope, ese hueco en blanco se traslada tal cual a toda la
  // página. Por encima del tope, el iframe hace scroll por dentro en vez de
  // seguir creciendo.
  const MAX_IFRAME_H = 1400;
  const handleIframeLoad = useCallback(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    const measure = () => {
      const doc = iframe.contentDocument;
      if (!doc) return;
      const h = Math.max(
        doc.body?.scrollHeight || 0,
        doc.documentElement?.scrollHeight || 0,
        100,
      );
      setIframeH(Math.min(h + 12, MAX_IFRAME_H));
    };
    measure();
    setTimeout(measure, 200);
    setTimeout(measure, 900); // wait for remote images
  }, []);

  const headerIsLight = theme === 'light';
  const headerCx = (dark: string, light: string) => (headerIsLight ? light : dark);

  const toolbarIconCls = headerCx('text-slate-400 hover:text-white', 'text-slate-500');
  const toolbarHoverCls = headerCx('hover:bg-white/10', 'hover:bg-slate-100');
  const dividerCls = headerCx('bg-white/10', 'bg-slate-200');
  const dropdownCls = headerCx('bg-[#141b2d] border-white/10', 'bg-white border-slate-200');
  const dropdownItemCls = headerCx('text-slate-200 hover:bg-white/5', 'text-slate-700 hover:bg-slate-50');

  return (
    <div className={`flex flex-col h-full min-h-0 ${headerCx('bg-[#0b1120]', 'bg-[#f0f4f8]')}`}>
      <div className={`flex items-center gap-1 px-4 py-3 border-b flex-shrink-0 ${headerCx('border-white/10 bg-[#0f172a]', 'border-slate-200 bg-white')}`}>
        <button
          onClick={onBack}
          className={`p-2 rounded-full transition-colors ${toolbarHoverCls} ${toolbarIconCls}`}>
          <ChevronLeft size={18} />
        </button>
        <div className={`h-6 w-px mx-1 hidden md:block ${dividerCls}`} />
        <button
          onClick={onReply}
          className={`p-2 rounded-full hover:bg-red-50 hover:text-[#ab0433] transition-colors ${headerCx('hover:bg-red-500/10 hover:text-red-300', 'hover:bg-red-50 hover:text-[#ab0433]')} ${toolbarIconCls}`}
          title={t("Responder")}>
          <Reply size={17} />
        </button>
        <button
          onClick={onReplyAll}
          className={`p-2 rounded-full transition-colors ${headerCx('hover:bg-red-500/10 hover:text-red-300', 'hover:bg-red-50 hover:text-[#ab0433]')} ${toolbarIconCls}`}
          title={t("Responder a todos")}>
          <ReplyAll size={17} />
        </button>
        <button
          onClick={onForward}
          className={`p-2 rounded-full transition-colors ${headerCx('hover:bg-red-500/10 hover:text-red-300', 'hover:bg-red-50 hover:text-[#ab0433]')} ${toolbarIconCls}`}
          title={t("Reenviar")}>
          <Forward size={17} />
        </button>
        <button
          onClick={onPin}
          className={`p-2 rounded-full transition-colors ${
            email.isPinned
              ? headerCx('bg-blue-500/20 text-blue-300 hover:bg-blue-500/30', 'bg-blue-50 text-blue-600 hover:bg-blue-100')
              : `${toolbarHoverCls} ${toolbarIconCls}`
          }`}
          title={email.isPinned ? t("Despinear") : t("Pinear")}>
          <Pin size={17} />
        </button>
        <BotonEtiquetas emailId={email.id} className={`p-2 rounded-full transition-colors ${toolbarHoverCls} ${toolbarIconCls}`} />
        <div className={`h-6 w-px mx-1 hidden md:block ${dividerCls}`} />
        <div className="flex-1" />
        <div className="flex items-center gap-1.5">
          <button
            onClick={onStar}
            className={`p-2 rounded-full hover:bg-amber-50 transition-colors ${
              email.isStarred ? 'text-amber-500' : `${toolbarIconCls} hover:text-amber-500`
            }`}>
            <Star size={17} fill={email.isStarred ? 'currentColor' : 'none'} />
          </button>
          <button
            onClick={onDelete}
            className={`peligro p-2 rounded-full transition-colors ${headerCx('hover:bg-red-500/10 hover:text-red-300', 'hover:bg-red-50 hover:text-[#ab0433]')} ${toolbarIconCls}`}>
            <Trash2 size={17} />
          </button>
          <div className="relative">
            <button
              onClick={() => setMoreOpen((m) => !m)}
              className={`p-2 rounded-full transition-colors ${toolbarHoverCls} ${toolbarIconCls}`}>
              <MoreVertical size={17} />
            </button>
            {moreOpen && (
              <div className={`absolute right-0 top-10 z-20 rounded-2xl shadow-xl border py-1.5 w-56 ${dropdownCls}`}>
                <button
                  onClick={() => { setShowRaw((r) => !r); setMoreOpen(false); }}
                  className={`w-full text-left px-4 py-2.5 text-sm ${dropdownItemCls}`}>
                  {showRaw ? t("Ver HTML renderizado") : t("Ver texto plano")}
                </button>
                <button
                  onClick={() => { onPin(); setMoreOpen(false); }}
                  className={`w-full text-left px-4 py-2.5 text-sm ${dropdownItemCls}`}>
                  {email.isPinned ? t("Despinear correo") : t("Pinear correo")}
                </button>
                {onRestore && (
                  <button
                    onClick={() => { onRestore(); setMoreOpen(false); }}
                    className={`w-full text-left px-4 py-2.5 text-sm ${dropdownItemCls}`}>{t("Restaurar desde papelera")}</button>
                )}
                {userLabels.length > 0 && (
                  <div className={`border-t mt-1 pt-1 ${headerCx('border-white/10', 'border-slate-100')}`}>
                    {userLabels.slice(0, 6).map((label) => (
                      <button
                        key={label.id}
                        onClick={() => { onAssignLabel(label.id); setMoreOpen(false); }}
                        className={`w-full text-left px-4 py-2.5 text-sm ${dropdownItemCls}`}>{t("Guardar en")}{" "}{label.name}
                      </button>
                    ))}
                  </div>
                )}
                <button
                  onClick={() => { onCreateLabel(); setMoreOpen(false); }}
                  className={`w-full text-left px-4 py-2.5 text-sm text-[#ab0433] ${headerCx('hover:bg-red-500/10', 'hover:bg-red-50')}`}>{t("Crear carpeta nueva")}</button>
                <button
                  onClick={() => { setMoreOpen(false); window.print(); }}
                  className={`w-full text-left px-4 py-2.5 text-sm ${dropdownItemCls}`}>{t("Imprimir")}</button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="max-w-[920px] mx-auto px-3 py-4 sm:px-6 sm:py-5">
          {/* Una sola hoja de lectura, blanca en los dos temas (los correos
              están pensados para fondo blanco): cabecera compacta y el cuerpo
              justo debajo, sin tarjetas anidadas ni adornos. */}
          <article className={`rounded-2xl border bg-white overflow-hidden ${headerCx('border-white/10 shadow-[0_10px_30px_rgba(0,0,0,0.35)]', 'border-slate-200 shadow-sm')}`}>
            <div className="px-5 sm:px-7 pt-6 pb-5 border-b border-slate-100">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <h1 className="text-xl font-semibold leading-snug tracking-[-0.01em] text-slate-900 break-words">
                    {email.subject || t("(Sin asunto)")}
                  </h1>
                  <div className="mt-1.5"><ChipsEtiquetas emailId={email.id} grande /></div>
                  {onLinkExpediente && (
                    <div className="mt-2 inline-block">
                      <button
                        ref={expLinkBtnRef}
                        type="button"
                        disabled={linkingExpediente}
                        onClick={openExpLinkMenu}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-60 ${
                          email.expedienteId ? 'border-red-100 bg-red-50 text-[#ab0433] hover:bg-red-100' : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                        }`}>
                        <Briefcase size={13} className="shrink-0 opacity-70" />
                        <span className="max-w-[240px] truncate">{linkedExpedienteLabel || t("Sin vincular a expediente")}</span>
                        <ChevronDown size={12} className={`shrink-0 transition-transform ${expLinkOpen ? 'rotate-180' : ''}`} />
                      </button>
                      {linkingExpediente && <span className="ml-2 text-xs text-slate-400">{t("Guardando…")}</span>}
                      {expLinkOpen && typeof document !== 'undefined' && createPortal(
                        <div
                          ref={expLinkMenuRef}
                          style={{ position: 'fixed', top: expLinkMenuPos.top, left: expLinkMenuPos.left, zIndex: 9999 }}
                          className="w-80 rounded-2xl border border-slate-200 bg-white p-2 shadow-2xl">
                          <input
                            type="text"
                            value={expLinkFilter}
                            onChange={(e) => setExpLinkFilter(e.target.value)}
                            placeholder={t("Buscar expediente…")}
                            autoFocus
                            className="w-full text-xs rounded-xl border border-slate-200 px-3 py-2 mb-1.5 text-slate-700 focus:border-red-400 focus:outline-none"
                          />
                          <div className="max-h-64 overflow-y-auto">
                            <button
                              type="button"
                              onClick={() => { onLinkExpediente(null); setExpLinkOpen(false); }}
                              className="w-full text-left px-3 py-2 rounded-lg text-xs text-slate-500 hover:bg-slate-50 transition-colors">{t("Sin vincular a expediente")}</button>
                            {dedupedExpedienteOptions
                              .filter((opt) => !expLinkFilter.trim() || opt.label.toLowerCase().includes(expLinkFilter.trim().toLowerCase()))
                              .map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => { onLinkExpediente(opt.id); setExpLinkOpen(false); }}
                                  className={`w-full text-left px-3 py-2 rounded-lg text-xs truncate transition-colors ${
                                    opt.id === email.expedienteId ? 'bg-red-50 text-[#ab0433] font-semibold' : 'text-slate-700 hover:bg-slate-50'
                                  }`}>
                                  {opt.label}
                                </button>
                              ))}
                            {dedupedExpedienteOptions.filter((opt) => !expLinkFilter.trim() || opt.label.toLowerCase().includes(expLinkFilter.trim().toLowerCase())).length === 0 && (
                              <p className="px-3 py-2 text-xs text-slate-400">{t("Sin resultados")}</p>
                            )}
                          </div>

                          {onCreateExpediente && (
                            <div className="mt-1.5 border-t border-slate-100 pt-1.5">
                              {!creatingExp ? (
                                <button
                                  type="button"
                                  onClick={() => { setNewExpDesc(expLinkFilter.trim() || email.subject || ''); setCreatingExp(true); }}
                                  className="w-full flex items-center gap-2 text-left px-3 py-2 rounded-lg text-xs font-semibold text-[#ab0433] hover:bg-red-50 transition-colors">
                                  <Plus size={13} className="shrink-0" />{" "}{t("Crear expediente nuevo")}</button>
                              ) : (
                                <div className="px-2 py-1.5 space-y-1.5">
                                  <input
                                    type="text"
                                    value={newExpDesc}
                                    onChange={(e) => setNewExpDesc(e.target.value)}
                                    onKeyDown={async (e) => {
                                      if (e.key === 'Enter' && newExpDesc.trim() && !linkingExpediente) {
                                        const ok = await onCreateExpediente(newExpDesc);
                                        if (ok) { setCreatingExp(false); setNewExpDesc(''); setExpLinkOpen(false); }
                                      }
                                      if (e.key === 'Escape') { setCreatingExp(false); setNewExpDesc(''); }
                                    }}
                                    placeholder={t("Descripción del expediente")}
                                    autoFocus
                                    className="w-full text-xs rounded-xl border border-slate-200 px-3 py-2 text-slate-700 focus:border-red-400 focus:outline-none"
                                  />
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={!newExpDesc.trim() || linkingExpediente}
                                      onClick={async () => {
                                        const ok = await onCreateExpediente(newExpDesc);
                                        if (ok) { setCreatingExp(false); setNewExpDesc(''); setExpLinkOpen(false); }
                                      }}
                                      className="flex-1 rounded-lg bg-[#ab0433] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#8a0329] disabled:opacity-50 transition-colors">
                                      {linkingExpediente ? t("Creando…") : t("Crear y vincular")}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => { setCreatingExp(false); setNewExpDesc(''); }}
                                      className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100 transition-colors">{t("Cancelar")}</button>
                                  </div>
                                  <p className="px-1 text-[10px] text-slate-400">{t("Se creará con la numeración automática. Podrás completar los demás datos en Expedientes.")}</p>
                                </div>
                              )}
                            </div>
                          )}
                        </div>,
                        document.body
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-4 flex items-start gap-3">
                <Avatar name={email.fromName} email={email.from} size={40} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-baseline justify-between gap-3">
                    <div className="min-w-0 flex items-baseline gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-slate-900">
                        {email.fromName || email.from}
                      </span>
                      {email.fromName && (
                        <span className="text-xs text-slate-400 truncate">{t("<")}{email.from}{t(">")}</span>
                      )}
                    </div>
                    <span className="flex-shrink-0 text-xs text-slate-400 whitespace-nowrap" title={fmtFull(email.date)}>{fmtFull(email.date)}</span>
                  </div>
                  <button
                    onClick={() => setDetailsOpen((d) => !d)}
                    className="mt-0.5 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700 transition-colors">
                    <span>{email.to ? t("para {trim}{v}", { trim: email.to.split(',')[0].trim(), v: email.to.includes(',') ? ' y otros' : '' }) : t("ver destinatarios")}</span>
                    <ChevronDown size={12} className={`transition-transform ${detailsOpen ? 'rotate-180' : ''}`} />
                  </button>
                  {detailsOpen && (
                    <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-600 space-y-1">
                      <p><span className="font-medium text-slate-500 mr-2">{t("De:")}</span>{email.fromName ? `${email.fromName} <${email.from}>` : email.from}</p>
                      {email.to && (
                        <p><span className="font-medium text-slate-500 mr-2">{t("Para:")}</span>{email.to}</p>
                      )}
                      {email.cc && (
                        <p><span className="font-medium text-slate-500 mr-2">{t("Cc:")}</span>{email.cc}</p>
                      )}
                      <p><span className="font-medium text-slate-500 mr-2">{t("Fecha:")}</span>{fmtFull(email.date)}</p>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div>
              <div>
                {email.hasAttachments && !email.attachments?.length && (
                  <div className="flex items-center gap-1.5 px-5 sm:px-7 pt-3 text-xs text-slate-500">
                    <Paperclip size={13} />
                    {bodyLoading ? t("Cargando adjuntos…") : t("Este correo trae adjuntos")}
                  </div>
                )}

                {!!email.attachments?.length && (
                  <div className="flex flex-nowrap gap-3 overflow-x-auto px-5 sm:px-7 py-3 border-b border-slate-100">
                    {email.attachments.map((att, idx) => (
                      <div key={`${att.filename}-${idx}`} className="relative">
                        <EmailAttachmentCard
                          att={att}
                          index={idx}
                          onDownload={() => onDownloadAttachment?.(idx)}
                          loadPreviewUrl={onLoadAttachmentPreview}
                          onSaveToExpediente={onSaveAttachmentToExpediente ? (rect) => {
                            setAttachmentMenuPos({ top: rect.bottom + 6, left: Math.max(12, rect.left - 200) });
                            setAttachmentTargetExp('');
                            setAttachmentPickerIdx((prev) => (prev === idx ? null : idx));
                          } : undefined}
                        />
                        {attachmentPickerIdx === idx && typeof document !== 'undefined' && createPortal(
                          <div
                            ref={attachmentMenuRef}
                            style={{ position: 'fixed', top: attachmentMenuPos.top, left: attachmentMenuPos.left, zIndex: 9999 }}
                            className="w-72 rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl">
                            <p className="text-[11px] font-semibold text-slate-500 mb-2">{t("Guardar adjunto en expediente")}</p>
                            <select
                              value={attachmentTargetExp}
                              onChange={(e) => setAttachmentTargetExp(e.target.value)}
                              className="w-full text-xs rounded-xl border border-slate-200 px-2 py-2 mb-2 focus:border-red-400 focus:outline-none">
                              <option value="">{t("Seleccionar expediente…")}</option>
                              {dedupedExpedienteOptions.map((opt) => (
                                <option key={opt.id} value={opt.id}>{opt.label}</option>
                              ))}
                            </select>
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setAttachmentPickerIdx(null)}
                                className="text-xs text-slate-500 px-2 py-1.5">{t("Cancelar")}</button>
                              <button
                                type="button"
                                disabled={!attachmentTargetExp || savingAttachmentIndex === idx}
                                onClick={async () => {
                                  const done = await onSaveAttachmentToExpediente?.(idx, attachmentTargetExp);
                                  if (done) setAttachmentPickerIdx(null);
                                }}
                                className="text-xs font-semibold text-white bg-[#ab0433] rounded-lg px-3 py-1.5 disabled:opacity-50">
                                {savingAttachmentIndex === idx ? t("Guardando…") : t("Guardar")}
                              </button>
                            </div>
                          </div>,
                          document.body
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {!bodyLoading && (
                  <div className="flex flex-wrap items-center justify-end gap-2 px-5 sm:px-7 pt-3 text-xs">
                    {enlaceCrm && (
                      <Link to={enlaceCrm} title={t("Crear una oportunidad en el CRM con el remitente de este correo")}
                        className="mr-auto inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 font-semibold text-slate-600 hover:bg-slate-50">
                        <HeartHandshake size={13} />{" "}{t("Añadir al CRM")}</Link>
                    )}
                    {verTraduccion && traduccionActual ? (
                      <>
                        <span className="inline-flex items-center gap-1.5 rounded-lg bg-sky-50 px-2.5 py-1 font-semibold text-sky-800">
                          <Globe2 size={13} />{" "}{t("Traducido al")}{" "}{nombreEspanol(idiomaLectura)}
                        </span>
                        <select value={idiomaLectura} disabled={traduciendo} title={t("Traducir a otro idioma")}
                          onChange={(e) => { elegirIdiomaLectura(e.target.value); void traducirCorreo(e.target.value); }}
                          className="rounded-lg border border-slate-200 bg-white px-1.5 py-1 text-xs text-slate-600 outline-none">
                          {IDIOMAS.map((i) => <option key={i.codigo} value={i.codigo}>{nombreEspanol(i.codigo)}</option>)}
                        </select>
                        {traduciendo && <Loader2 size={13} className="animate-spin text-slate-400" />}
                        {traduccionActual.asunto && <span className="min-w-0 truncate text-slate-500">{t("Asunto:")}{" "}<strong className="text-slate-700">{traduccionActual.asunto}</strong></span>}
                        <button type="button" onClick={() => setVerTraduccion(false)} className="ml-auto rounded-lg px-2.5 py-1 font-semibold text-slate-500 hover:bg-slate-100">{t("Ver original")}</button>
                      </>
                    ) : (
                      <div className="inline-flex items-center overflow-hidden rounded-lg border border-slate-200">
                        <button type="button" onClick={() => void traducirCorreo()} disabled={traduciendo}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-60">
                          {traduciendo ? <><Loader2 size={13} className="animate-spin" />{" "}{t("Traduciendo…")}</> : <><Globe2 size={13} /> {traduccionActual ? t("Ver traducción") : t("Traducir al")}</>}
                        </button>
                        <select value={idiomaLectura} disabled={traduciendo} title={t("Idioma de la traducción")}
                          onChange={(e) => elegirIdiomaLectura(e.target.value)}
                          className="border-l border-slate-200 bg-white py-1 pl-1.5 pr-1 text-xs font-semibold text-slate-600 outline-none">
                          {IDIOMAS.map((i) => <option key={i.codigo} value={i.codigo}>{nombreEspanol(i.codigo)}</option>)}
                        </select>
                      </div>
                    )}
                    {errorTraduccion && <span className="text-red-600">{errorTraduccion}</span>}
                  </div>
                )}
                <div className="px-5 sm:px-7 pt-3 pb-6">
                  {bodyLoading ? (
                    <div className="space-y-3 py-2 animate-pulse">
                      <div className="h-3 bg-slate-100 rounded-full w-3/4" />
                      <div className="h-3 bg-slate-100 rounded-full w-full" />
                      <div className="h-3 bg-slate-100 rounded-full w-5/6" />
                      <div className="h-3 bg-slate-100 rounded-full w-2/3 mt-4" />
                      <div className="h-3 bg-slate-100 rounded-full w-full" />
                      <div className="h-3 bg-slate-100 rounded-full w-4/5" />
                    </div>
                  ) : showRaw ? (
                    <pre className="text-sm text-slate-700 whitespace-pre-wrap font-mono leading-relaxed">
                      {email.bodyText || email.bodyHtml?.replace(/<[^>]+>/g, '') || '(Sin contenido)'}
                    </pre>
                  ) : (
                    <iframe
                      ref={iframeRef}
                      title={t("email-body")}
                      srcDoc={srcDoc}
                      onLoad={handleIframeLoad}
                      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
                      style={{
                        width: '100%', height: iframeH, border: 'none', display: 'block', background: 'white',
                        overflow: iframeH >= MAX_IFRAME_H ? 'auto' : 'hidden',
                      }}
                    />
                  )}
                </div>
              </div>
            </div>

            <div className="px-5 sm:px-7 py-4 border-t border-slate-100 flex items-center gap-2 flex-wrap">
              <button
                onClick={onReply}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-[#ab0433] hover:bg-[#8a0329] text-sm font-medium text-white rounded-lg transition-colors">
                <Reply size={15} />{" "}{t("Responder")}</button>
              <button
                onClick={onReplyAll}
                className="flex items-center gap-1.5 px-3.5 py-2 border border-slate-200 text-sm text-slate-600 rounded-lg hover:bg-slate-50 transition-colors">
                <ReplyAll size={15} />{" "}{t("Responder a todos")}</button>
              <button
                onClick={onForward}
                className="flex items-center gap-1.5 px-3.5 py-2 border border-slate-200 text-sm text-slate-600 rounded-lg hover:bg-slate-50 transition-colors">
                <Forward size={15} />{" "}{t("Reenviar")}</button>
            </div>
          </article>
        </div>
      </div>

      {/* Pie de respuesta rápida — abre el mismo compositor que el botón "Responder" */}
      <div className={`flex-shrink-0 border-t px-4 py-3 flex items-center gap-3 ${
        headerCx('border-white/10 bg-slate-900/40', 'border-slate-100 bg-slate-50')
      }`}>
        <Avatar name={viewerName} email={viewerEmail} src={viewerAvatar} size={32} />
        <button
          type="button"
          onClick={onReply}
          className={`flex-1 text-left rounded-full border px-4 py-2 text-sm transition-colors ${
            headerCx(
              'border-white/10 bg-white/5 text-slate-400 hover:bg-white/10',
              'border-slate-200 bg-white text-slate-400 hover:border-slate-300',
            )
          }`}>{t("Responder a")}{" "}{email.fromName || email.from}...
        </button>
      </div>
    </div>
  );
}

// ─── Connect Wizard ───────────────────────────────────────────────────────────

function ConnectWizard({
  onConnectGoogle, onConnectOutlook, googleClientId,
}: {
  onConnectGoogle: () => void;
  onConnectOutlook: () => void;
  googleClientId?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center h-full py-12 px-8">
      <div className="w-16 h-16 bg-red-50 border border-red-100 rounded-2xl flex items-center justify-center mb-6">
        <Mail size={32} className="text-red-500" strokeWidth={2.2} />
      </div>
      <h2 className="text-xl font-bold text-slate-800 mb-2">{t("Conecta tu correo")}</h2>
      <p className="text-sm text-slate-500 text-center mb-8 max-w-sm">{t("Conecta tu cuenta con un clic. Sin introducir contraseñas.")}</p>

      <div className="w-full max-w-sm space-y-3">
        {/* Gmail */}
        {googleClientId && (
          <button onClick={onConnectGoogle}
            className="w-full flex items-center gap-3 px-5 py-3.5 border border-slate-200 hover:border-blue-300 bg-white hover:bg-blue-50 rounded-xl transition-all shadow-sm">
            <svg width={22} height={22} viewBox="0 0 24 24">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
            </svg>
            <div className="text-left flex-1">
              <p className="text-sm font-semibold text-slate-700">{t("Conectar Gmail")}</p>
              <p className="text-xs text-slate-400">{t("OAuth seguro — sin contraseñas")}</p>
            </div>
            <Zap size={16} className="text-yellow-500" />
          </button>
        )}

        {/* IMAP / POP3 genérico */}
        <button onClick={onConnectOutlook}
          className="w-full flex items-center gap-3 px-5 py-3.5 border border-slate-200 hover:border-indigo-300 bg-white hover:bg-indigo-50 rounded-xl transition-all shadow-sm">
          <AtSign size={22} className="text-slate-400" />
          <div className="text-left flex-1">
            <p className="text-sm font-semibold text-slate-700">{t("Cuenta IMAP / POP3")}</p>
            <p className="text-xs text-slate-400">{t("Outlook, corporativo, dominio propio...")}</p>
          </div>
        </button>
      </div>

      <p className="text-xs text-slate-400 text-center mt-6 max-w-xs">{t("Tus credenciales se cifran con AES-256 y nunca se comparten.")}</p>
    </div>
  );
}

// ─── IMAP Account Form ────────────────────────────────────────────────────────

// Proveedores conocidos para autocompletado
const KNOWN_PROVIDERS: Record<string, { imap: string; pop3: string; smtp: string; inPortImap: number; inPortPop3: number; smtpPort: number }> = {
  'gmail.com':     { imap: 'imap.gmail.com',          pop3: 'pop.gmail.com',           smtp: 'smtp.gmail.com',           inPortImap: 993, inPortPop3: 995, smtpPort: 587 },
  'googlemail.com':{ imap: 'imap.gmail.com',          pop3: 'pop.gmail.com',           smtp: 'smtp.gmail.com',           inPortImap: 993, inPortPop3: 995, smtpPort: 587 },
  'outlook.com':   { imap: 'outlook.office365.com',   pop3: 'outlook.office365.com',   smtp: 'smtp-mail.outlook.com',    inPortImap: 993, inPortPop3: 995, smtpPort: 587 },
  'hotmail.com':   { imap: 'outlook.office365.com',   pop3: 'outlook.office365.com',   smtp: 'smtp-mail.outlook.com',    inPortImap: 993, inPortPop3: 995, smtpPort: 587 },
  'live.com':      { imap: 'outlook.office365.com',   pop3: 'outlook.office365.com',   smtp: 'smtp-mail.outlook.com',    inPortImap: 993, inPortPop3: 995, smtpPort: 587 },
  'yahoo.com':     { imap: 'imap.mail.yahoo.com',     pop3: 'pop.mail.yahoo.com',      smtp: 'smtp.mail.yahoo.com',      inPortImap: 993, inPortPop3: 995, smtpPort: 587 },
  'yahoo.es':      { imap: 'imap.mail.yahoo.com',     pop3: 'pop.mail.yahoo.com',      smtp: 'smtp.mail.yahoo.com',      inPortImap: 993, inPortPop3: 995, smtpPort: 587 },
  'icloud.com':    { imap: 'imap.mail.me.com',        pop3: 'pop.mail.me.com',         smtp: 'smtp.mail.me.com',         inPortImap: 993, inPortPop3: 995, smtpPort: 587 },
  'me.com':        { imap: 'imap.mail.me.com',        pop3: 'pop.mail.me.com',         smtp: 'smtp.mail.me.com',         inPortImap: 993, inPortPop3: 995, smtpPort: 587 },
};

function ImapForm({
  onClose, onSaved, getToken, defaultEmail, defaultName, preset, editAccountId,
}: {
  onClose: () => void; onSaved: (account: ImapAccount) => void | Promise<void>;
  getToken: () => Promise<string>;
  defaultEmail?: string; defaultName?: string;
  editAccountId?: string;
  preset?: Partial<{
    label: string; email: string; imap_host: string; imap_port: number;
    imap_secure: boolean; smtp_host: string; smtp_port: number; smtp_secure: boolean;
    username: string; protocol: 'imap' | 'pop3';
  }> | null;
}) {
  const isEdit = Boolean(editAccountId);
  const [step, setStep]       = useState(preset?.imap_host ? 2 : 1);
  const [protocol, setProtocol] = useState<'imap' | 'pop3'>(preset?.protocol === 'pop3' ? 'pop3' : 'imap');
  const [form, setForm] = useState({
    label:       preset?.label    || defaultName   || 'Mi cuenta',
    email:       preset?.email    || defaultEmail  || '',
    imap_host:   preset?.imap_host  || '',
    imap_port:   preset?.imap_port  ?? 993,
    imap_secure: preset?.imap_secure ?? true,
    smtp_host:   preset?.smtp_host  || '',
    smtp_port:   preset?.smtp_port  ?? 587,
    smtp_secure: preset?.smtp_secure ?? (preset?.smtp_port === 465),
    // El usuario real de la cuenta (no siempre es el email): antes al editar
    // se ponía el email y, al guardar, se cambiaba el usuario sin querer.
    username:    preset?.username || preset?.email || defaultEmail || '',
    password:    '',
  });
  const [showPass, setShowPass] = useState(false);
  const [saving, setSaving]     = useState(false);
  const [error, setError]       = useState('');
  // Servidores encontrados solos al pulsar "Siguiente" (ver mailAutoconfig en el backend).
  const [detectando, setDetectando] = useState(false);
  const [deteccion, setDeteccion] = useState<{ fuente: string; proveedor: string | null; aviso: string | null; comprobado: boolean } | null>(null);

  const set = (k: keyof typeof form, v: any) => setForm(f => ({ ...f, [k]: v }));

  const siguiente = async () => {
    const email = form.email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setStep(2); return; }
    setDetectando(true); setError('');
    try {
      const token = await getToken();
      const res = await fetch(`${API}/email/autoconfig`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success && data.data) {
        const c = data.data;
        setForm((f) => ({
          ...f,
          ...(protocol === 'imap' ? { imap_host: c.imap_host, imap_port: c.imap_port, imap_secure: c.imap_secure } : {}),
          smtp_host: c.smtp_host, smtp_port: c.smtp_port, smtp_secure: c.smtp_secure,
        }));
        setDeteccion({ fuente: c.fuente, proveedor: c.proveedor, aviso: c.aviso, comprobado: c.comprobado });
      }
    } catch { /* se queda la sugerencia de siempre */ }
    finally {
      setDetectando(false);
      setStep(2);
    }
  };

  // Cambia protocolo y ajusta puertos por defecto
  const switchProtocol = (proto: 'imap' | 'pop3') => {
    setProtocol(proto);
    const domain = form.email.split('@')[1] || '';
    const known  = KNOWN_PROVIDERS[domain.toLowerCase()];
    if (known) {
      set('imap_host', proto === 'pop3' ? known.pop3 : known.imap);
      set('imap_port', proto === 'pop3' ? known.inPortPop3 : known.inPortImap);
    } else {
      set('imap_port', proto === 'pop3' ? 995 : 993);
    }
  };

  const autoFill = (email: string) => {
    const domain = email.split('@')[1] || '';
    const known  = KNOWN_PROVIDERS[domain.toLowerCase()];
    if (known) {
      set('imap_host', protocol === 'pop3' ? known.pop3 : known.imap);
      set('imap_port', protocol === 'pop3' ? known.inPortPop3 : known.inPortImap);
      set('smtp_host', known.smtp);
      set('smtp_port', known.smtpPort);
      set('imap_secure', true);
    } else if (domain) {
      // Dominio personalizado: sugerir mail.DOMINIO o imap.DOMINIO
      const base = protocol === 'pop3' ? `pop3.${domain}` : `imap.${domain}`;
      set('imap_host', base);
      set('imap_port', protocol === 'pop3' ? 995 : 993);
      set('imap_secure', true);
      set('smtp_host', `smtp.${domain}`);
      set('smtp_port', 587);
    }
    set('username', email);
  };

  const handleSave = async () => {
    if (!form.email || !form.imap_host || !form.smtp_host || !form.username) {
      setError(t("Completa email, servidores y usuario antes de continuar."));
      return;
    }
    if (!isEdit && !form.password) {
      setError(t("La contraseña es obligatoria."));
      return;
    }
    setSaving(true); setError('');
    try {
      const token = await getToken();
      if (!token) throw new Error(t("Tu sesión ha caducado. Vuelve a iniciar sesión e inténtalo otra vez."));
      const url    = isEdit ? `${API}/email/accounts/${editAccountId}` : `${API}/email/accounts`;
      const method = isEdit ? 'PUT' : 'POST';
      const body   = { ...form, smtp_secure: form.smtp_port === 465, protocol };
      if (isEdit && !form.password) delete (body as any).password;
      const res = await fetch(url, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success || !data?.data) {
        throw new Error(data?.error || t("No se pudo guardar la cuenta de correo."));
      }
      if (data.data.smtp_warning) {
        setError(t("Cuenta guardada, pero hay un problema con el envío (SMTP): {smtp_warning} Podrás recibir correo, pero revisa la configuración SMTP para poder enviar.", { smtp_warning: data.data.smtp_warning }));
      }
      await onSaved(data.data as ImapAccount);
    } catch (e: any) { setError(e.message); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-transparent p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <div>
            <h3 className="font-semibold text-gray-900">{isEdit ? t("Editar cuenta de correo") : t("Añadir cuenta de correo")}</h3>
            <p className="text-xs text-gray-400 mt-0.5">{isEdit ? t("Actualiza los datos de tu cuenta") : t("Paso {step} de 2", { step: step })}</p>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-gray-100 rounded-full text-gray-400">
            <X size={18} />
          </button>
        </div>

        <div className="px-6 py-5 space-y-4">
          {step === 1 ? (
            <>
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">{t("Nombre de la cuenta")}</label>
                <input
                  value={form.label} onChange={e => set('label', e.target.value)}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">{t("Dirección de correo")}</label>
                <input
                  value={form.email}
                  onChange={e => { set('email', e.target.value); autoFill(e.target.value); }}
                  type="email" placeholder={t("tucorreo@dominio.com")}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
              </div>
              {form.email.toLowerCase().includes('gmail') && (
                <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-700">
                  <p className="font-semibold mb-1">{t("⚡ Gmail: usa \"Contraseña de aplicación\"")}</p>
                  <p>{t("Cuenta Google → Seguridad → Verificación en 2 pasos → Contraseñas de aplicación")}</p>
                </div>
              )}
              <button
                onClick={() => void siguiente()} disabled={!form.email || detectando}
                className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-medium py-2.5 rounded-lg text-sm disabled:opacity-50 transition-colors flex items-center justify-center gap-2">
                {detectando ? <><Loader2 size={15} className="animate-spin" />{t("Buscando la configuración de tu correo…")}</> : t("Siguiente")}
              </button>
            </>
          ) : (
            <>
              {/* ── Selector protocolo ─────────────────────────────── */}
              <div className="flex rounded-lg border border-gray-200 overflow-hidden">
                {(['imap', 'pop3'] as const).map(p => (
                  <button key={p} type="button"
                    onClick={() => switchProtocol(p)}
                    className={`flex-1 py-2 text-xs font-semibold transition-colors ${
                      protocol === p
                        ? 'bg-indigo-600 text-white'
                        : 'bg-white text-gray-500 hover:bg-gray-50'
                    }`}>
                    {p.toUpperCase()}
                    <span className="block text-[10px] font-normal opacity-70 mt-0.5">
                      {p === 'imap' ? t("Recomendado · sincroniza carpetas") : t("Descarga · sin carpetas")}
                    </span>
                  </button>
                ))}
              </div>

              {deteccion?.comprobado && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                  <p className="flex items-center gap-1.5 font-semibold"><CheckCircle2 size={13} />
                    {deteccion.proveedor ? t("Configuración encontrada: {p}", { p: deteccion.proveedor }) : t("Configuración encontrada")}
                  </p>
                  <p className="mt-0.5">{t("Comprueba los datos y escribe la contraseña del correo.")}</p>
                </div>
              )}
              {deteccion?.aviso && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">{t(deteccion.aviso)}</div>
              )}

              {/* Nota dominio propio */}
              {!deteccion?.comprobado && form.email && !KNOWN_PROVIDERS[form.email.split('@')[1]?.toLowerCase() || ''] && form.email.includes('@') && (
                <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-xs text-blue-700">
                  <p className="font-semibold mb-1">{t("🏢 Dominio corporativo detectado")}</p>
                  <p>{t("Los datos del servidor los proporciona tu proveedor de hosting. Comprueba en:")}</p>
                  <ul className="mt-1 space-y-0.5 pl-3 list-disc">
                    <li>{t("cPanel / Plesk / DirectAdmin →")}{" "}<strong>{t("Configuración de correo")}</strong></li>
                    <li>{t("OVH / Ionos / GoDaddy → panel de control del dominio")}</li>
                    <li>{t("Tu administrador de sistemas (si es empresa)")}</li>
                  </ul>
                  <p className="mt-1">{t("Los servidores sugeridos (")}<strong>{t("imap.")}{form.email.split('@')[1]}</strong>, <strong>{t("smtp.")}{form.email.split('@')[1]}</strong>{t(") son los más habituales pero pueden variar.")}</p>
                </div>
              )}

              {/* Servidor entrante */}
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2 sm:col-span-1">
                  <label className="block text-xs font-medium text-gray-500 mb-1">{t("Servidor")}{" "}{protocol.toUpperCase()}
                  </label>
                  <input value={form.imap_host} onChange={e => set('imap_host', e.target.value)}
                    placeholder={protocol === 'pop3' ? t("pop3.tudominio.es") : t("imap.tudominio.es")}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">{t("Puerto")}{" "}{form.imap_secure ? t("(SSL)") : t("(sin SSL)")}
                  </label>
                  <input value={form.imap_port} onChange={e => set('imap_port', Number(e.target.value))}
                    type="number"
                    className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
                </div>
                <div className="col-span-2 flex items-center gap-2">
                  <input type="checkbox" id="imap_secure"
                    checked={form.imap_secure} onChange={e => set('imap_secure', e.target.checked)}
                    className="w-4 h-4 accent-indigo-600" />
                  <label htmlFor="imap_secure" className="text-xs text-gray-600 cursor-pointer">{t("Usar SSL/TLS para conexión entrante")}</label>
                </div>

                {/* Servidor saliente SMTP */}
                <div className="col-span-2 sm:col-span-1">
                  <label className="block text-xs font-medium text-gray-500 mb-1">{t("Servidor SMTP (envío)")}</label>
                  <input value={form.smtp_host} onChange={e => set('smtp_host', e.target.value)}
                    placeholder={t("smtp.tudominio.es")}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">{t("Puerto SMTP")}</label>
                  <input value={form.smtp_port} onChange={e => {
                    const port = Number(e.target.value);
                    setForm(f => ({ ...f, smtp_port: port, smtp_secure: port === 465 }));
                  }}
                    type="number" placeholder="587"
                    className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
                </div>
              </div>

              {/* Credenciales */}
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">{t("Usuario / Email")}</label>
                <input value={form.username} onChange={e => set('username', e.target.value)}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">{t("Contraseña")}{isEdit && <span className="text-gray-400 font-normal">{" "}{t("— dejar vacío para no cambiar")}</span>}
                </label>
                <div className="relative">
                  <input value={form.password} onChange={e => set('password', e.target.value)}
                    type={showPass ? 'text' : 'password'}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300 pr-10" />
                  <button onClick={() => setShowPass(s => !s)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                    {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              {error && (
                <p className="peligro text-xs text-red-500 flex items-center gap-1">
                  <AlertCircle size={12} /> {error}
                </p>
              )}
              <div className="flex gap-2 pt-1">
                <button onClick={() => setStep(1)}
                  className="flex-1 border border-gray-200 text-gray-600 font-medium py-2.5 rounded-lg text-sm hover:bg-gray-50 transition-colors">{t("Atrás")}</button>
                <button onClick={handleSave} disabled={saving || (!isEdit && !form.password)}
                  className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white font-medium py-2.5 rounded-lg text-sm disabled:opacity-50 transition-colors flex items-center justify-center gap-2">
                  {saving ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
                  {isEdit ? t("Guardar cambios") : t("Guardar y probar")}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Empty State ──────────────────────────────────────────────────────────────

function EmptyState({ folder }: { folder: string }) {
  const MAP: Record<string, { icon: LucideIcon; title: string; desc: string }> = {
    INBOX:   { icon: Inbox,    title: 'Bandeja vacía',    desc: 'No tienes mensajes nuevos' },
    STARRED: { icon: Star,     title: 'Sin destacados',   desc: 'Marca mensajes con ⭐ para verlos aquí' },
    PINNED:  { icon: Pin,      title: 'Sin pineados',     desc: 'Fija correos importantes para localizarlos enseguida' },
    SENT:    { icon: Send,     title: 'Sin enviados',     desc: 'Los mensajes enviados aparecerán aquí' },
    DRAFTS:  { icon: FileText, title: 'Sin borradores',   desc: 'Tus borradores aparecerán aquí' },
    TRASH:   { icon: Trash2,   title: 'Papelera vacía',   desc: 'No hay mensajes eliminados' },
    SPAM:    { icon: Shield,   title: 'Sin spam',         desc: 'No hay mensajes de spam' },
  };
  const cfg = MAP[folder] || { icon: Mail, title: 'Sin mensajes', desc: '' };
  const Icon = cfg.icon;
  return (
    <div className="flex flex-col items-center justify-center h-full py-20 text-center px-6">
      <div className="w-14 h-14 bg-slate-100 rounded-2xl flex items-center justify-center mb-4">
        <Icon size={28} className="text-slate-400" />
      </div>
      <p className="text-base font-semibold text-slate-700">{cfg.title}</p>
      {cfg.desc && <p className="text-sm text-slate-400 mt-1">{cfg.desc}</p>}
    </div>
  );
}

function MailboxLockedState({
  hasConfiguredAccounts,
  onConnectAccount,
}: {
  hasConfiguredAccounts: boolean;
  onConnectAccount: () => void;
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 text-center">
      <Shield size={42} className="mb-4 text-slate-400" />
      <h3 className="text-lg font-semibold text-slate-700">
        {hasConfiguredAccounts ? t("Selecciona una cuenta de correo") : t("Conecta una cuenta de correo")}
      </h3>
      <p className="mt-2 max-w-md text-sm text-slate-500">
        {hasConfiguredAccounts
          ? t("Hay cuentas guardadas, pero no hay ninguna activa. Hasta seleccionarla o reconectarla no se podrá usar ninguna función del correo.")
          : t("No hay ninguna cuenta configurada. Conecta Gmail o una cuenta IMAP/POP3 para empezar a usar el módulo de correo.")}
      </p>
      <button
        type="button"
        onClick={onConnectAccount}
        className="mt-5 inline-flex items-center gap-2 rounded-full bg-[#ab0433] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#8f022a]">
        <Plus size={16} />
        {hasConfiguredAccounts ? t("Seleccionar o conectar cuenta") : t("Conectar cuenta")}
      </button>
    </div>
  );
}

// ─── Types ───────────────────────────────────────────────────────────────────

interface EmailSignature { id: string; name: string; html: string; isDefault?: boolean; design?: any; }
interface EmailTemplate  { id: string; name: string; subject: string; html: string; }
interface RecipientGroup { id: string; name: string; emails: string[]; }

const SIG_KEY   = 'lextech-email-signatures-v1';
const TPL_KEY   = 'lextech-email-templates-v1';
const GRP_KEY   = 'lextech-email-groups-v1';

const loadLS = <T,>(key: string, fallback: T): T => {
  try { return JSON.parse(localStorage.getItem(key) || '') || fallback; } catch { return fallback; }
};
const saveLS = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));

// ─── Ribbon Bar ───────────────────────────────────────────────────────────────

type RibbonTab = 'inicio' | 'herramientas' | 'configuracion';

interface RibbonBtn {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  title?: string;
  pill?: boolean;
}

const TAB_LABELS: Record<RibbonTab, string> = {
  inicio: 'Inicio',
  herramientas: 'Herramientas',
  configuracion: 'Configuración',
};

function RibbonButton({ icon, label, onClick, disabled, danger, pill }: RibbonBtn) {
  const isNuevo = label === 'Nuevo';
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={label}
      className={`group flex flex-col items-center justify-center gap-1 px-3 py-2 rounded-xl text-[11px] font-medium transition-all min-w-[58px] border
        ${pill ? 'mx-1' : ''}
        ${pill && !disabled ? 'border-slate-200 bg-slate-100 hover:bg-slate-200 shadow-sm' : 'border-transparent'}
        ${disabled
          ? 'opacity-30 cursor-not-allowed text-slate-400'
          : danger
            ? 'text-red-500 hover:bg-red-50 hover:text-red-600 active:scale-95'
            : pill
              ? 'text-slate-700 active:scale-95'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-800 active:scale-95'
        }`}
    >
      <span className={`flex-shrink-0 transition-transform rounded-lg p-1 ${disabled ? '' : 'group-hover:scale-105'} ${
        isNuevo && !disabled ? 'bg-red-50 text-red-600' : danger && !disabled ? '' : ''
      }`}>
        {icon}
      </span>
      <span className="leading-tight text-center whitespace-nowrap">{label}</span>
    </button>
  );
}

function RibbonSep() {
  return <div className="w-px bg-slate-200 mx-1.5 self-stretch my-2 rounded-full" />;
}

interface RibbonBarProps {
  activeTab: RibbonTab;
  onTabChange: (t: RibbonTab) => void;
  selectedEmail: unknown;
  hasActiveMailbox: boolean;
  selectedFolder: string;
  onCompose: () => void;
  onReply: () => void;
  onReplyAll: () => void;
  onForward: () => void;
  onDelete: () => void;
  onPrint: () => void;
  onSync: () => void;
  onSearch: () => void;
  onEmptyTrash: () => void;
  onShowAccounts: () => void;
  onShowSignatures: () => void;
  onShowTemplates: () => void;
  onShowGroups: () => void;
  mailTheme: MailTheme;
  onToggleTheme: () => void;
  vistaCorreo: 'actual' | 'arbol';
  onToggleVista: () => void;
}

function RibbonBar({
  activeTab, onTabChange, selectedEmail, hasActiveMailbox,
  onCompose, onReply, onReplyAll, onForward, onDelete, onPrint, onSync,
  onSearch, onEmptyTrash, onShowAccounts, onShowSignatures, onShowTemplates, onShowGroups,
  mailTheme, onToggleTheme, vistaCorreo, onToggleVista,
}: RibbonBarProps) {
  const hasEmail = !!selectedEmail;

  return (
    <div className="flex-shrink-0 border-b border-slate-200 bg-white/95 shadow-[0_10px_25px_rgba(15,23,42,0.04)] backdrop-blur select-none">
      {/* Tab strip */}
      <div className="flex items-end gap-0 border-b border-slate-100 px-4 pt-2">
        {(Object.keys(TAB_LABELS) as RibbonTab[]).map(tab => (
          <button
            key={tab}
            onClick={() => onTabChange(tab)}
            className={`relative px-4 py-1.5 text-[11px] font-semibold transition-all border-b-2
              ${activeTab === tab
                ? 'text-red-600 border-red-600'
                : 'text-slate-500 border-transparent hover:text-slate-700 hover:border-slate-300'}`}
          >
            {t(TAB_LABELS[tab])}
          </button>
        ))}
        <div className="flex-1 border-b-2 border-transparent self-end" />
      </div>

      {/* Button toolbar */}
      <div className="flex items-stretch gap-0 overflow-x-auto bg-[linear-gradient(180deg,#ffffff_0%,#f8fafc_100%)] px-4 py-2">
        {activeTab === 'inicio' && (<>
          <RibbonButton icon={<Edit3 size={17}/>}     label={t("Nuevo")}           onClick={onCompose}  disabled={!hasActiveMailbox}/>
          <RibbonSep/>
          <RibbonButton icon={<Trash2 size={17}/>}    label={t("Eliminar")}        onClick={onDelete}   disabled={!hasEmail} danger/>
          <RibbonSep/>
          <RibbonButton icon={<Reply size={17}/>}     label={t("Responder")}       onClick={onReply}    disabled={!hasEmail}/>
          <RibbonButton icon={<ReplyAll size={17}/>}  label={t("Resp. Todos")}     onClick={onReplyAll} disabled={!hasEmail}/>
          <RibbonButton icon={<Forward size={17}/>}   label={t("Reenviar")}        onClick={onForward}  disabled={!hasEmail}/>
          <RibbonSep/>
          <RibbonButton icon={<RefreshCw size={17}/>} label={t("Enviar y Recibir")} onClick={onSync}   disabled={!hasActiveMailbox} pill/>
          <RibbonSep/>
          <RibbonButton icon={<Search size={17}/>}    label={t("Buscador")}        onClick={onSearch}   disabled={!hasActiveMailbox}/>
          <RibbonButton icon={<Eye size={17}/>}       label={t("Vista Previa")}    onClick={() => {}}   disabled={!hasEmail}/>
          <RibbonButton icon={vistaCorreo === 'arbol' ? <Inbox size={17}/> : <FolderTree size={17}/>}
            label={vistaCorreo === 'arbol' ? t("Vista actual") : t("Vista árbol")} onClick={onToggleVista}/>
          <RibbonSep/>
          <RibbonButton icon={<Inbox size={17}/>}     label={t("Imprimir")}        onClick={onPrint}    disabled={!hasEmail}/>
        </>)}

        {activeTab === 'herramientas' && (<>
          <RibbonButton icon={<Plus size={17}/>}      label={t("Alta@@nuevo")}             onClick={onCompose}     disabled={!hasActiveMailbox}/>
          <RibbonSep/>
          <RibbonButton icon={<RefreshCw size={17}/>} label={t("Enviar y Recibir")} onClick={onSync}       disabled={!hasActiveMailbox} pill/>
          <RibbonSep/>
          <RibbonButton icon={<Trash2 size={17}/>}   label={t("Vaciar Eliminados")} onClick={onEmptyTrash} disabled={!hasActiveMailbox} danger/>
        </>)}

        {activeTab === 'configuracion' && (<>
          <RibbonButton icon={<AtSign size={17}/>}   label={t("Cuentas")}          onClick={onShowAccounts}/>
          <RibbonSep/>
          <RibbonButton icon={<FileText size={17}/>} label={t("Plantillas")}       onClick={onShowTemplates}/>
          <RibbonButton icon={<Edit3 size={17}/>}    label={t("Firmas")}           onClick={onShowSignatures}/>
          <RibbonSep/>
          <RibbonButton icon={<Filter size={17}/>}   label={t("Reglas")}           onClick={() => {}} disabled/>
          <RibbonSep/>
          <RibbonButton icon={<Tag size={17}/>}      label={t("Destinatarios")}    onClick={() => {}} disabled/>
          <RibbonButton icon={<Shield size={17}/>}   label={t("Grupos")}           onClick={onShowGroups}/>
          <RibbonSep/>
          <RibbonButton
            icon={mailTheme === 'dark' ? <Sun size={17}/> : <Moon size={17}/>}
            label={mailTheme === 'dark' ? t("Tema claro") : t("Tema oscuro")}
            onClick={onToggleTheme}/>
          <RibbonButton icon={vistaCorreo === 'arbol' ? <Inbox size={17}/> : <FolderTree size={17}/>}
            label={vistaCorreo === 'arbol' ? t("Vista actual") : t("Vista árbol")} onClick={onToggleVista}/>
        </>)}
      </div>
    </div>
  );
}

// ─── Signatures Panel ─────────────────────────────────────────────────────────

function SignaturesPanel({ onClose, onSelect, getToken }: { onClose: () => void; onSelect?: (sig: EmailSignature) => void; getToken: (o?: { skipCache?: boolean }) => Promise<string | null> }) {
  const [sigs, setSigs]     = useState<EmailSignature[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<EmailSignature | null>(null);

  useEffect(() => {
    fetchSharedTemplates('email_signature', getToken).then(rows => {
      setSigs(rows.map(r => ({ id: r.id, name: r.name, html: decodeQP((r.data as any).html || ''), isDefault: r.is_default, design: (r.data as any).design })));
      setLoading(false);
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (sig: EmailSignature) => {
    const data = { html: sig.html, ...(sig.design ? { design: sig.design } : {}) };
    if (sigs.some(s => s.id === sig.id)) {
      const updated = await apiUpdateTpl(sig.id, sig.name, data, getToken);
      if (updated) setSigs(prev => prev.map(s => s.id === sig.id ? { ...sig } : s));
    } else {
      const created = await apiCreateTpl('email_signature', sig.name, data, getToken);
      if (created) setSigs(prev => [...prev, { id: created.id, name: created.name, html: (created.data as any).html || '', isDefault: created.is_default, design: (created.data as any).design }]);
    }
    setEditing(null);
  };

  const del = async (id: string) => {
    await apiDeleteTpl(id, getToken);
    setSigs(prev => prev.filter(s => s.id !== id));
  };

  const setDefault = async (id: string) => {
    await apiSetDefault(id, getToken);
    setSigs(prev => prev.map(s => ({ ...s, isDefault: s.id === id })));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-transparent p-4">
      <div className={`w-full ${editing ? 'max-w-5xl' : 'max-w-2xl'} bg-white rounded-2xl shadow-2xl overflow-hidden flex flex-col`} style={{ maxHeight: '90vh' }}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <h3 className="font-semibold text-gray-900 flex items-center gap-2"><Edit3 size={18}/>{" "}{t("Firmas")}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700"><X size={20}/></button>
        </div>

        {editing ? (
          <SignatureEditor
            initial={editing}
            onSave={save}
            onCancel={() => setEditing(null)}
          />
        ) : (
          <div className="flex-1 overflow-y-auto p-6 space-y-3">
            {loading && <p className="text-sm text-gray-400 text-center py-8">{t("Cargando…")}</p>}
            {!loading && sigs.length === 0 && (
              <p className="text-sm text-gray-400 text-center py-8">{t("No hay firmas. Crea una nueva.")}</p>
            )}
            {sigs.map(sig => (
              <div key={sig.id} className="border border-gray-200 rounded-xl p-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="font-medium text-sm text-gray-800">{sig.name}</span>
                  <div className="flex items-center gap-2">
                    {sig.isDefault && <span className="text-xs bg-indigo-50 text-indigo-600 px-2 py-0.5 rounded-full">{t("Predeterminada")}</span>}
                    {!sig.isDefault && <button onClick={() => setDefault(sig.id)} className="text-xs text-gray-400 hover:text-indigo-600">{t("Usar por defecto")}</button>}
                    {onSelect && <button onClick={() => { onSelect(sig); onClose(); }} className="text-xs text-indigo-600 hover:underline">{t("Insertar")}</button>}
                    <button onClick={() => setEditing(sig)} className="text-gray-400 hover:text-gray-700"><Edit3 size={14}/></button>
                    <button onClick={() => del(sig.id)} className="peligro text-red-400 hover:text-red-600"><Trash2 size={14}/></button>
                  </div>
                </div>
                <div className="text-xs text-gray-500 border border-gray-100 rounded-lg p-2 max-h-20 overflow-hidden" dangerouslySetInnerHTML={{ __html: sig.html }}/>
              </div>
            ))}
          </div>
        )}

        {!editing && (
          <div className="px-6 py-4 border-t border-gray-100">
            <button
              onClick={() => setEditing({ id: crypto.randomUUID(), name: '', html: '' })}
              className="flex items-center gap-2 text-sm text-indigo-600 hover:text-indigo-800 font-medium"
            >
              <Plus size={16}/>{" "}{t("Nueva firma")}</button>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Templates Panel ──────────────────────────────────────────────────────────

function TemplatesPanel({ onClose, onApply, getToken }: { onClose: () => void; onApply?: (t: EmailTemplate) => void; getToken: (o?: { skipCache?: boolean }) => Promise<string | null> }) {
  const [tpls, setTpls]     = useState<EmailTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<EmailTemplate | null>(null);

  useEffect(() => {
    fetchSharedTemplates('email_template', getToken).then(rows => {
      setTpls(rows.map(r => ({ id: r.id, name: r.name, subject: (r.data as any).subject || '', html: (r.data as any).html || '' })));
      setLoading(false);
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (tpl: EmailTemplate) => {
    const data = { subject: tpl.subject, html: tpl.html };
    if (tpls.some(t => t.id === tpl.id)) {
      const updated = await apiUpdateTpl(tpl.id, tpl.name, data, getToken);
      if (updated) setTpls(prev => prev.map(t => t.id === tpl.id ? { ...tpl } : t));
    } else {
      const created = await apiCreateTpl('email_template', tpl.name, data, getToken);
      if (created) setTpls(prev => [...prev, { id: created.id, name: created.name, subject: (created.data as any).subject || '', html: (created.data as any).html || '' }]);
    }
    setEditing(null);
  };

  const del = async (id: string) => {
    await apiDeleteTpl(id, getToken);
    setTpls(prev => prev.filter(t => t.id !== id));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-transparent p-4">
      <div className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl overflow-hidden flex flex-col" style={{ maxHeight: '85vh' }}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <h3 className="font-semibold text-gray-900 flex items-center gap-2"><FileText size={18}/>{" "}{t("Plantillas de correo")}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700"><X size={20}/></button>
        </div>

        {editing ? (
          <TemplateEditor initial={editing} onSave={save} onCancel={() => setEditing(null)}/>
        ) : (
          <div className="flex-1 overflow-y-auto p-6 space-y-3">
            {loading && <p className="text-sm text-gray-400 text-center py-8">{t("Cargando…")}</p>}
            {!loading && tpls.length === 0 && (
              <p className="text-sm text-gray-400 text-center py-8">{t("No hay plantillas. Crea una nueva.")}</p>
            )}
            {tpls.map(tpl => (
              <div key={tpl.id} className="border border-gray-200 rounded-xl p-4">
                <div className="flex items-center justify-between mb-1">
                  <span className="font-medium text-sm text-gray-800">{tpl.name}</span>
                  <div className="flex items-center gap-2">
                    {onApply && (
                      <button onClick={() => { onApply(tpl); onClose(); }}
                        className="text-xs bg-indigo-50 text-indigo-600 px-3 py-1 rounded-full hover:bg-indigo-100">{t("Usar plantilla")}</button>
                    )}
                    <button onClick={() => setEditing(tpl)} className="text-gray-400 hover:text-gray-700"><Edit3 size={14}/></button>
                    <button onClick={() => del(tpl.id)} className="peligro text-red-400 hover:text-red-600"><Trash2 size={14}/></button>
                  </div>
                </div>
                <p className="text-xs text-gray-400 mb-2">{t("Asunto:")}{" "}{tpl.subject}</p>
                <div className="text-xs text-gray-500 border border-gray-100 rounded-lg p-2 max-h-16 overflow-hidden" dangerouslySetInnerHTML={{ __html: tpl.html }}/>
              </div>
            ))}
          </div>
        )}

        {!editing && (
          <div className="px-6 py-4 border-t border-gray-100">
            <button
              onClick={() => setEditing({ id: crypto.randomUUID(), name: '', subject: '', html: '' })}
              className="flex items-center gap-2 text-sm text-indigo-600 hover:text-indigo-800 font-medium"
            >
              <Plus size={16}/>{" "}{t("Nueva plantilla")}</button>
          </div>
        )}
      </div>
    </div>
  );
}

function TemplateEditor({ initial, onSave, onCancel }: { initial: EmailTemplate; onSave: (t: EmailTemplate) => void; onCancel: () => void }) {
  const [name, setName]       = useState(initial.name);
  const [subject, setSubject] = useState(initial.subject);
  const [html, setHtml]       = useState(initial.html);
  return (
    <div className="flex-1 p-6 flex flex-col gap-4 overflow-y-auto">
      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">{t("Nombre de la plantilla")}</label>
          <input value={name} onChange={e => setName(e.target.value)} placeholder={t("Ej. Primer contacto cliente")}
            className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"/>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">{t("Asunto predeterminado")}</label>
          <input value={subject} onChange={e => setSubject(e.target.value)} placeholder={t("Ej. Bienvenida al despacho")}
            className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"/>
        </div>
      </div>
      <div className="flex-1">
        <label className="block text-xs font-medium text-gray-500 mb-1">{t("Cuerpo del correo (HTML)")}</label>
        <textarea value={html} onChange={e => setHtml(e.target.value)} rows={10}
          placeholder={t("<p>Estimado/a cliente,</p><p>...</p>")}
          className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-300 resize-none"/>
      </div>
      <div className="flex gap-2 justify-end">
        <button onClick={onCancel} className="px-4 py-2 text-sm text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50">{t("Cancelar")}</button>
        <button onClick={() => onSave({ ...initial, name, subject, html })} disabled={!name.trim()}
          className="px-4 py-2 text-sm bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 disabled:opacity-50">{t("Guardar")}</button>
      </div>
    </div>
  );
}

// ─── Recipient Groups Panel ───────────────────────────────────────────────────

function RecipientGroupsPanel({ onClose, getToken }: { onClose: () => void; getToken: (o?: { skipCache?: boolean }) => Promise<string | null> }) {
  const [groups, setGroups] = useState<RecipientGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<RecipientGroup | null>(null);

  useEffect(() => {
    fetchSharedTemplates('email_group', getToken).then(rows => {
      setGroups(rows.map(r => ({ id: r.id, name: r.name, emails: (r.data as any).emails || [] })));
      setLoading(false);
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (grp: RecipientGroup) => {
    const data = { emails: grp.emails };
    if (groups.some(g => g.id === grp.id)) {
      const updated = await apiUpdateTpl(grp.id, grp.name, data, getToken);
      if (updated) setGroups(prev => prev.map(g => g.id === grp.id ? { ...grp } : g));
    } else {
      const created = await apiCreateTpl('email_group', grp.name, data, getToken);
      if (created) setGroups(prev => [...prev, { id: created.id, name: created.name, emails: (created.data as any).emails || [] }]);
    }
    setEditing(null);
  };

  const del = async (id: string) => {
    await apiDeleteTpl(id, getToken);
    setGroups(prev => prev.filter(g => g.id !== id));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-transparent p-4">
      <div className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl overflow-hidden flex flex-col" style={{ maxHeight: '85vh' }}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <h3 className="font-semibold text-gray-900 flex items-center gap-2"><Shield size={18}/>{" "}{t("Grupos de destinatarios")}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700"><X size={20}/></button>
        </div>

        {editing ? (
          <GroupEditor initial={editing} onSave={save} onCancel={() => setEditing(null)}/>
        ) : (
          <div className="flex-1 overflow-y-auto p-6 space-y-3">
            {loading && <p className="text-sm text-gray-400 text-center py-8">{t("Cargando…")}</p>}
            {!loading && groups.length === 0 && (
              <p className="text-sm text-gray-400 text-center py-8">{t("No hay grupos. Crea uno nuevo.")}</p>
            )}
            {groups.map(grp => (
              <div key={grp.id} className="border border-gray-200 rounded-xl p-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="font-medium text-sm text-gray-800">{grp.name}</span>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-gray-400">{grp.emails.length}{" "}{t("destinatario")}{grp.emails.length !== 1 ? 's' : ''}</span>
                    <button onClick={() => setEditing(grp)} className="text-gray-400 hover:text-gray-700"><Edit3 size={14}/></button>
                    <button onClick={() => del(grp.id)} className="peligro text-red-400 hover:text-red-600"><Trash2 size={14}/></button>
                  </div>
                </div>
                <p className="text-xs text-gray-400 truncate">{grp.emails.join(', ')}</p>
              </div>
            ))}
          </div>
        )}

        {!editing && (
          <div className="px-6 py-4 border-t border-gray-100">
            <button
              onClick={() => setEditing({ id: crypto.randomUUID(), name: '', emails: [] })}
              className="flex items-center gap-2 text-sm text-indigo-600 hover:text-indigo-800 font-medium"
            >
              <Plus size={16}/>{" "}{t("Nuevo grupo")}</button>
          </div>
        )}
      </div>
    </div>
  );
}

function GroupEditor({ initial, onSave, onCancel }: { initial: RecipientGroup; onSave: (g: RecipientGroup) => void; onCancel: () => void }) {
  const [name, setName]    = useState(initial.name);
  const [raw, setRaw]      = useState(initial.emails.join('\n'));
  return (
    <div className="flex-1 p-6 flex flex-col gap-4 overflow-y-auto">
      <div>
        <label className="block text-xs font-medium text-gray-500 mb-1">{t("Nombre del grupo")}</label>
        <input value={name} onChange={e => setName(e.target.value)} placeholder={t("Ej. Equipo jurídico")}
          className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"/>
      </div>
      <div className="flex-1">
        <label className="block text-xs font-medium text-gray-500 mb-1">{t("Emails (uno por línea)")}</label>
        <textarea value={raw} onChange={e => setRaw(e.target.value)} rows={10}
          placeholder={t("cliente@empresa.com\nsocio@despacho.es")}
          className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-300 resize-none"/>
        <p className="text-xs text-gray-400 mt-1">{raw.split('\n').filter(l => l.trim()).length}{" "}{t("dirección(es)")}</p>
      </div>
      <div className="flex gap-2 justify-end">
        <button onClick={onCancel} className="px-4 py-2 text-sm text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50">{t("Cancelar")}</button>
        <button
          onClick={() => onSave({ ...initial, name, emails: raw.split('\n').map(l => l.trim()).filter(Boolean) })}
          disabled={!name.trim()}
          className="px-4 py-2 text-sm bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 disabled:opacity-50"
        >{t("Guardar")}</button>
      </div>
    </div>
  );
}

// ─── Main Email Component ─────────────────────────────────────────────────────

// Última lista de cada buzón + carpeta, SOLO en memoria (se pierde al recargar
// la página o cambiar de organización, que recarga). Al volver al Correo o a
// una carpeta ya vista se pinta al instante y se actualiza por detrás, sin
// pantalla de "cargando".
const listaCorreoCache = new Map<string, ParsedEmail[]>();
// Solo con un buzón identificado (cuenta IMAP o perfil de Gmail guardado): una
// clave genérica podría coincidir entre dos usuarios del mismo navegador.
const claveListaCorreo = (imapId: string | undefined, gmailProfileId: string | undefined, carpeta: string): string | null =>
  imapId ? `imap:${imapId}|${carpeta}` : gmailProfileId ? `gmail:${gmailProfileId}|${carpeta}` : null;

// Cuentas IMAP ya cargadas, también solo en memoria y ligadas al usuario: al
// volver al Correo desde otro módulo se pinta la cuenta y su lista al instante
// (antes la lista desaparecía hasta volver a pedir las cuentas).
let cuentasImapCache: { userId: string; orgId: string | null; cuentas: ImapAccount[] } | null = null;
function cuentasEnCache(userId: string | null | undefined): ImapAccount[] | null {
  return cuentasImapCache && userId && cuentasImapCache.userId === userId && cuentasImapCache.orgId === getActiveOrganizacionId()
    ? cuentasImapCache.cuentas : null;
}
function cuentaInicial(cuentas: ImapAccount[] | null): string | null {
  if (!cuentas?.length) return null;
  const last = getLastMailAccount();
  if (last?.type === 'imap' && cuentas.some((a) => a.id === last.id)) return last.id;
  return last?.type === 'gmail' ? null : cuentas[0].id;
}

export default function Email() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { getToken, userId: authUserId } = useAuth();
  const { user }    = useUser();
  const [cuentasPrevias] = useState(() => cuentasEnCache(authUserId));

  const userEmail  = user?.primaryEmailAddress?.emailAddress || '';
  const userName   = user?.fullName || user?.firstName || userEmail.split('@')[0] || 'Usuario';
  const userAvatar = user?.imageUrl;

  const tokenGetter = useCallback(async () => {
    const t = await getToken();
    return t || '';
  }, [getToken]);

  // Fetch autenticado con reintento automático si el JWT de Clerk ha expirado
  const authFetch = useCallback(async (url: string, opts?: RequestInit): Promise<Response> => {
    const token = await getToken();
    const res = await fetch(url, {
      ...opts,
      headers: { Authorization: `Bearer ${token || ''}`, ...opts?.headers },
    });
    if (res.status !== 401) return res;
    // 401 → forzar renovación del token y reintentar una vez
    const fresh = await getToken({ skipCache: true });
    return fetch(url, {
      ...opts,
      headers: { Authorization: `Bearer ${fresh || ''}`, ...opts?.headers },
    });
  }, [getToken]);

  // ── Google Identity Services ──────────────────────────────────────────────
  const [gisLoaded, setGisLoaded]   = useState(false);
  const [gmailToken, setGmailToken] = useState<string>(() => {
    // Solo el acceso guardado para ESTA organización (ver lib/mailLocalState).
    return getStoredGmailToken()?.access_token || '';
  });
  const [gmailProfile, setGmailProfile] = useState<GmailProfile | null>(null);
  const [savedGmailProfiles, setSavedGmailProfiles] = useState<SavedOAuthProfile[]>([]);
  const [gmailLabels, setGmailLabels]   = useState<GmailLabel[]>([]);
  const [gmailExpired, setGmailExpired] = useState(false);
  const tokenClientRef = useRef<{ requestCode: () => void } | null>(null);

  const gmail = useMemo(() => gmailToken ? new GmailService(gmailToken) : null, [gmailToken]);

  // ── Acceso a Gmail renovado por el servidor ───────────────────────────────
  // El acceso de Google dura ~1 h. Antes, pasado ese rato, Correo enseñaba
  // "Sesión de Gmail expirada" y había que volver a pasar por la ventana de
  // Google; el servidor ya guarda con qué renovarlo, así que se le pide a él.
  const gmailProfileRef = useRef<GmailProfile | null>(null);
  const perfilesGmailRef = useRef<SavedOAuthProfile[]>([]);
  useEffect(() => { gmailProfileRef.current = gmailProfile; }, [gmailProfile]);
  useEffect(() => { perfilesGmailRef.current = savedGmailProfiles; }, [savedGmailProfiles]);
  const renovandoGmailRef = useRef<{ id: string; p: Promise<boolean> } | null>(null);
  const ultimaRenovacionForzadaRef = useRef(0);
  const perfilGmailActivoId = useCallback((): string | null => {
    const email = gmailProfileRef.current?.emailAddress;
    const perfiles = perfilesGmailRef.current;
    if (email) return perfiles.find((p) => p.email === email)?.id || null;
    const last = getLastMailAccount();
    if (last?.type === 'gmail') return perfiles.find((p) => p.email === last.id)?.id || null;
    return perfiles.length === 1 ? perfiles[0].id : null;
  }, []);
  const renovarAccesoGmail = useCallback(async (profileId: string, forzar = false): Promise<boolean> => {
    if (renovandoGmailRef.current?.id === profileId) return renovandoGmailRef.current.p;
    const p = (async () => {
      try {
        const res = await authFetch(`${API}/email/profiles/${profileId}/token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ forzar }),
        });
        const payload = await res.json().catch(() => null);
        if (!res.ok || !payload?.success) {
          if (payload?.reconectar) {
            setSavedGmailProfiles((prev) => prev.map((perfil) => perfil.id === profileId ? { ...perfil, auth_error: payload.error || t("Hay que volver a conectar esta cuenta") } : perfil));
          }
          return false;
        }
        const { access_token, expires_in } = payload.data as { access_token: string; expires_in: number };
        saveGmailToken(access_token, Date.now() + (expires_in || 3600) * 1000);
        setGmailToken(access_token);
        setGmailExpired(false);
        setSavedGmailProfiles((prev) => prev.map((perfil) => perfil.id === profileId && perfil.auth_error ? { ...perfil, auth_error: null } : perfil));
        return true;
      } catch {
        return false;
      } finally {
        if (renovandoGmailRef.current?.id === profileId) renovandoGmailRef.current = null;
      }
    })();
    renovandoGmailRef.current = { id: profileId, p };
    return p;
  }, [authFetch]);

  // ── UI state ──────────────────────────────────────────────────────────────
  const [selectedFolder, setSelectedFolder] = useState<FolderKey>('INBOX');
  const [emails, setEmails]             = useState<ParsedEmail[]>(() => {
    const clave = claveListaCorreo(cuentaInicial(cuentasPrevias) || undefined, undefined, 'INBOX');
    return (clave && listaCorreoCache.get(clave)) || [];
  });
  const [selectedEmail, setSelectedEmail] = useState<ParsedEmail | null>(null);
  const [fullscreenEmail, setFullscreenEmail] = useState<ParsedEmail | null>(null);
  // ── Vincular correos/adjuntos a un expediente ──────────────────────────────
  const [organizationExpedientes, setOrganizationExpedientes] = useState<ExpedienteOption[]>([]);
  const [linkingExpediente, setLinkingExpediente] = useState(false);
  const [savingAttachmentIndex, setSavingAttachmentIndex] = useState<number | null>(null);
  const [compose, setCompose]           = useState<ComposeData | null>(null);
  const [showImapForm, setShowImapForm] = useState(false);
  const [editImapId, setEditImapId] = useState<string | undefined>(undefined);
  const [imapPreset, setImapPreset] = useState<Partial<{
    label: string; email: string; imap_host: string; imap_port: number;
    imap_secure: boolean; smtp_host: string; smtp_port: number; smtp_secure: boolean;
    username: string; protocol: 'imap' | 'pop3';
  }> | null>(null);
  const [imapAccounts, setImapAccounts] = useState<ImapAccount[]>(() => cuentasPrevias || []);
  const [selectedImapAccountId, setSelectedImapAccountId] = useState<string | null>(() => cuentaInicial(cuentasPrevias));
  const [imapFolders, setImapFolders] = useState<ImapFolderInfo[]>([]);
  const [probeOpen, setProbeOpen] = useState(false);
  const [avisosCuentaAbiertos, setAvisosCuentaAbiertos] = useState(false);
  // Si ya han llegado las cuentas (aunque fallase la carga): hasta entonces la
  // tarjeta de cuenta dice "Cargando cuenta…" en vez de enseñar un correo que
  // no es el de la cuenta activa.
  const [imapAccountsLoaded, setImapAccountsLoaded] = useState(() => cuentasPrevias !== null);
  const [gmailProfilesLoaded, setGmailProfilesLoaded] = useState(false);
  const [loading, setLoading]           = useState(false);
  const [syncing, setSyncing]           = useState(false);
  const [searchQ, setSearchQ]           = useState('');
  const [nextPageToken, setNextPageToken] = useState<string | undefined>();
  const [unreadCount, setUnreadCount]   = useState(0);
  const [draftCount, setDraftCount]     = useState(0);
  const [error, setError]               = useState('');
  // pinnedIds se recarga cuando cambia el provider activo
  const [pinnedIds, setPinnedIds]       = useState<string[]>([]);
  const [labelModalOpen, setLabelModalOpen] = useState(false);
  const [newLabelName, setNewLabelName] = useState('');
  const [creatingLabel, setCreatingLabel] = useState(false);
  const [pendingDeleteLabel, setPendingDeleteLabel] = useState<PendingDeleteLabel | null>(null);
  const [deletingLabel, setDeletingLabel] = useState(false);
  const [pendingDeleteAccount, setPendingDeleteAccount] = useState<PendingDeleteAccount | null>(null);
  const [showConnectModal, setShowConnectModal] = useState(false);
  const [ribbonTab, setRibbonTab]               = useState<RibbonTab>('inicio');
  const [mailTheme, setMailTheme]                = useState<MailTheme>(
    () => (localStorage.getItem(MAIL_THEME_KEY) as MailTheme) || 'light',
  );
  useEffect(() => { localStorage.setItem(MAIL_THEME_KEY, mailTheme); }, [mailTheme]);
  // Vista del correo (27/11/2026): la de siempre o «árbol», con todos los buzones
  // y sus carpetas a la vez, al estilo MN Program. Se recuerda en este navegador.
  const [vistaCorreo, setVistaCorreo] = useState<'actual' | 'arbol'>(() => {
    try { return localStorage.getItem('vantia.correo.vista') === 'arbol' ? 'arbol' : 'actual'; } catch { return 'actual'; }
  });
  useEffect(() => { try { localStorage.setItem('vantia.correo.vista', vistaCorreo); } catch { /* noop */ } }, [vistaCorreo]);
  const [noLeidosCarpetas, setNoLeidosCarpetas] = useState<Map<string, number>>(new Map());
  const etiquetasCorreo = useEtiquetasCorreo();
  const cargarEtiquetasAsignadas = etiquetasCorreo.cargarAsignadas;
  const [showSignatures, setShowSignatures]     = useState(false);
  const [showTemplates, setShowTemplates]       = useState(false);
  const [showGroups, setShowGroups]             = useState(false);
  const pendingOpenEmailId    = searchParams.get('openEmail');
  const soloMode              = searchParams.get('solo') === '1';
  const pendingReply          = searchParams.get('reply');
  const pendingComposeTo      = searchParams.get('to');
  const pendingComposeSubj    = searchParams.get('subject');
  const pendingComposeBody    = searchParams.get('body');
  const pendingExpedienteId   = searchParams.get('expediente_id');
  const pendingOpenTemplates  = searchParams.get('open_templates') === '1';
  const pendingOpenAttachments= searchParams.get('open_attachments') === '1';
  const selectedEmailRef = useRef<ParsedEmail | null>(null);
  const emailRefreshRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const refreshInFlightRef = useRef(false);
  const triggerRefreshRef = useRef<(() => void) | null>(null);
  const loadEmailsGenRef = useRef(0);        // cancela respuestas de carpetas anteriores
  const bodyLoadingRef = useRef<string | null>(null); // id del correo cuyo body está cargando
  // Correos IMAP cuyo cuerpo ya está cargado (01/12/2026): al volver a uno se
  // ve al instante, sin volver a pedirlo ni enseñar la carga.
  const cuerposRef = useRef(new Map<string, ParsedEmail>());
  const precargaCorreoRef = useRef(new Set<string>());
  const [bodyLoadingId, setBodyLoadingId] = useState<string | null>(null);
  // Saved Gmail profile matching the active token — used for hybrid DB sync
  const currentGmailProfileRef = useRef<SavedOAuthProfile | null>(null);
  // Background refresh: new emails detected but not yet shown to user
  const [pendingNewEmails, setPendingNewEmails] = useState<ParsedEmail[]>([]);
  const [bgRefreshing, setBgRefreshing] = useState(false);
  const lastRefreshAtRef = useRef<number>(0);
  const emailIdsRef      = useRef<Set<string>>(new Set());
  const imapSyncInFlightRef = useRef(false); // evita solapar sincronizaciones IMAP reales
  const gmailSyncInFlightRef = useRef(false); // ídem para el perfil de Gmail "guardado" (sync backend)

  const currentImapAccount = useMemo(
    () => imapAccounts.find((account) => account.id === selectedImapAccountId) || null,
    [imapAccounts, selectedImapAccountId],
  );

  // Provider activo: IMAP tiene prioridad si hay una cuenta seleccionada
  const activeProvider: 'gmail' | 'imap' | 'none' = currentImapAccount
    ? 'imap'
    : gmail
      ? 'gmail'
      : 'none';

  // Clave de pineados por cuenta — evita mezclar Gmail con IMAP
  const activePinnedKey = activeProvider === 'gmail'
    ? (gmailProfile?.emailAddress || 'gmail')
    : activeProvider === 'imap'
      ? (currentImapAccount?.id || 'imap')
      : 'default';

  const imapSystemFolderMap = useMemo(() => {
    const selectable = imapFolders.filter((f) => !f.noSelect);
    const findBySpecialUse = (specialUse: string) =>
      selectable.find((f) => f.specialUse === specialUse)?.path;

    const findByRegex = (patterns: RegExp[]) =>
      selectable.find(({ path }) => {
        const norm = path.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        return patterns.some((p) => p.test(norm));
      })?.path;

    const map: Partial<Record<ImapSystemFolderKey, string>> = {
      INBOX: selectable.find((f) => f.path.toUpperCase() === 'INBOX')?.path || 'INBOX',
      SENT:    findBySpecialUse('\\Sent')    || findByRegex([/^sent$/, /^sent items$/, /^enviados?$/, /sent/, /enviad/]),
      DRAFTS:  findBySpecialUse('\\Drafts')  || findByRegex([/^drafts?$/, /^borradores?$/, /draft/, /borrad/]),
      TRASH:   findBySpecialUse('\\Trash')   || findByRegex([/^trash$/, /^papelera$/, /^deleted(?: items)?$/, /trash/, /papelera/, /deleted/, /eliminad/]),
      SPAM:    findBySpecialUse('\\Junk')    || findByRegex([/^spam$/, /^junk$/, /^correo no deseado$/, /spam/, /junk/, /no deseado/]),
      ARCHIVE: findBySpecialUse('\\Archive') || findByRegex([/^archive$/, /^archivo$/, /^all mail$/, /archiv/]),
    };

    return map;
  }, [imapFolders]);

  const cargarNoLeidosCarpetas = useCallback(async () => {
    const r = await authFetch(`${API}/email/folder-counts`).catch(() => null);
    const p = r ? await r.json().catch(() => null) : null;
    if (!r?.ok || !p?.success || !Array.isArray(p.data)) return;
    const m = new Map<string, number>();
    for (const row of p.data) {
      const id = row.account_id || row.gmail_profile_id;
      if (!id) continue;
      m.set(`${id}|${row.folder}`, (m.get(`${id}|${row.folder}`) || 0) + Number(row.unread || 0));
    }
    setNoLeidosCarpetas(m);
  }, [authFetch]);
  const carpetasDeCuenta = useCallback(async (cuentaId: string): Promise<CarpetaImap[]> => {
    if (cuentaId === selectedImapAccountId && imapFolders.length) return imapFolders;
    const r = await authFetch(`${API}/email/accounts/${cuentaId}/folders`);
    const p = await r.json().catch(() => null);
    if (!r.ok || !p?.success) throw new Error(p?.error || 'error');
    return (p.data || []).filter((f: any) => f && typeof f.path === 'string');
  }, [authFetch, imapFolders, selectedImapAccountId]);

  const normalizedLabelName = newLabelName.trim().replace(/\s+/g, ' ');
  const applyPinnedState = useCallback((items: ParsedEmail[]) => {
    const pinned = new Set(readPinnedEmailIds(activePinnedKey));
    return items.map((item) => ({ ...item, isPinned: pinned.has(item.id) }));
  }, [activePinnedKey]);

  useEffect(() => {
    selectedEmailRef.current = selectedEmail;
  }, [selectedEmail]);

  // ── Cargar Google Identity Services ──────────────────────────────────────
  useEffect(() => {
    // Si window.google ya está disponible (cargado por Agenda u otra página), listo
    if ((window as any).google?.accounts?.oauth2) {
      setGisLoaded(true);
      return;
    }
    // Si el script ya está en el DOM, esperar su load event
    const existing = document.querySelector('script[src*="accounts.google.com/gsi"]');
    if (existing) {
      const onLoad = () => setGisLoaded(true);
      existing.addEventListener('load', onLoad);
      // Comprobar si ya cargó (raza)
      if ((window as any).google?.accounts?.oauth2) setGisLoaded(true);
      return () => existing.removeEventListener('load', onLoad);
    }
    // Inyectar el script
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => setGisLoaded(true);
    document.body.appendChild(s);
  }, []);

  const reconnectGoogleProfile = useCallback((profile: SavedOAuthProfile) => {
    setSelectedImapAccountId(null);
    setSelectedFolder('INBOX');
    setSelectedEmail(null);
    setError('');
    setGmailExpired(false);

    // Si el token en memoria sigue activo para esta cuenta, volver sin OAuth
    if (gmailToken && gmailProfile?.emailAddress === profile.email) return;

    // El acceso guardado en el navegador es uno por organización (no por
    // cuenta): con dos Gmail podía abrirse la bandeja del otro. Se pide al
    // servidor el de ESTA cuenta (lo renueva solo si hace falta); solo si
    // Google ya no da permiso se enseña "volver a conectar".
    setEmails([]);
    setGmailProfile(null);
    setGmailToken('');
    if (profile.auth_error || profile.renovable === false) { setGmailExpired(true); return; }
    void renovarAccesoGmail(profile.id).then((ok) => { if (!ok) setGmailExpired(true); });
  }, [gmailToken, gmailProfile, renovarAccesoGmail]);

  // ── Desconectar Gmail ─────────────────────────────────────────────────────
  const disconnectGmail = useCallback(() => {
    setGmailToken('');
    setGmailProfile(null);
    setGmailLabels([]);
    setEmails([]);
    setSelectedEmail(null);
    setUnreadCount(0);
    setDraftCount(0);
    // También avisa a EmailUnreadContext para que limpie sus IDs.
    clearGmailToken();
  }, []);

  // ── Abrir formulario IMAP/POP3 genérico ──────────────────────────────────
  const connectOutlook = useCallback(() => {
    setImapPreset(null);   // sin preset → el formulario empieza en blanco (paso 1)
    setShowImapForm(true);
  }, []);

  // ── Handle Gmail API errors (token expiry) ────────────────────────────────
  const handleGmailError = useCallback((e: any) => {
    const code = (e as any).code;
    if (code === 401 || code === 403) {
      const perfilId = perfilGmailActivoId();
      // Una renovación forzada como mucho por minuto (si Google sigue
      // diciendo que no, no se entra en bucle).
      if (perfilId && Date.now() - ultimaRenovacionForzadaRef.current > 60_000) {
        ultimaRenovacionForzadaRef.current = Date.now();
        void renovarAccesoGmail(perfilId, true).then((ok) => {
          if (ok) return;
          setGmailToken('');
          clearGmailToken();
          setGmailExpired(true);
        });
        return;
      }
      setGmailToken('');
      clearGmailToken();
      setGmailExpired(true);
    }
  }, [perfilGmailActivoId, renovarAccesoGmail]);

  const refreshImapAccounts = useCallback(async () => {
    const response = await authFetch(`${API}/email/accounts`).catch(() => null);
    if (!response) { setImapAccountsLoaded(true); return; }
    const payload = await response.json().catch(() => null);
    setImapAccountsLoaded(true);
    if (!response.ok || !payload?.success) return;

    const accounts: ImapAccount[] = payload.data || [];
    setImapAccounts(accounts);
    if (authUserId) cuentasImapCache = { userId: authUserId, orgId: getActiveOrganizacionId(), cuentas: accounts };
    if (!selectedImapAccountId) {
      // Cuenta predeterminada al abrir Correo: la última usada en ESTA
      // organización; si no, la primera de la organización. Nunca una de otra.
      const last = getLastMailAccount();
      if (last?.type === 'imap' && accounts.some((a) => a.id === last.id)) {
        setSelectedImapAccountId(last.id);
      } else if ((!gmailToken || last?.type === 'imap') && accounts.length > 0) {
        setSelectedImapAccountId(accounts[0].id);
      }
    }
  }, [authFetch, gmailToken, selectedImapAccountId]);

  // Relee las cuentas cada minuto para que el aviso de "problema al actualizar"
  // (sync_warning) aparezca y desaparezca solo, sin recargar la página.
  useEffect(() => {
    if (!selectedImapAccountId) return;
    const t = window.setInterval(() => void refreshImapAccounts(), 60_000);
    return () => window.clearInterval(t);
  }, [selectedImapAccountId, refreshImapAccounts]);

  // Recordar la cuenta en uso como predeterminada de esta organización.
  useEffect(() => {
    if (selectedImapAccountId) saveLastMailAccount({ type: 'imap', id: selectedImapAccountId });
    else if (gmailProfile?.emailAddress) saveLastMailAccount({ type: 'gmail', id: gmailProfile.emailAddress });
  }, [selectedImapAccountId, gmailProfile?.emailAddress]);

  const refreshImapFolders = useCallback(async (accountId: string) => {
    if (!accountId) return;
    const response = await authFetch(`${API}/email/accounts/${accountId}/folders`).catch(() => null);
    if (!response) return;
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.success) {
      setImapFolders([]);
      return;
    }

    const folders: ImapFolderInfo[] = (payload.data || []).filter(
      (f: unknown): f is ImapFolderInfo =>
        f !== null && typeof f === 'object' && typeof (f as ImapFolderInfo).path === 'string',
    );

    setImapFolders(folders);
  }, [authFetch]);

  const refreshSavedGmailProfiles = useCallback(async () => {
    try {
      const response = await authFetch(`${API}/email/profiles?provider=google`).catch(() => null);
      if (!response) return;
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.success) return;
      setSavedGmailProfiles(Array.isArray(payload.data) ? payload.data : []);
    } finally {
      setGmailProfilesLoaded(true);
    }
  }, [authFetch]);

  // Al abrir Correo con un Gmail como última cuenta usada y el acceso del
  // navegador ya caducado: se recupera solo (antes se quedaba en "Selecciona
  // una cuenta" o en "Sesión expirada").
  const arranqueGmailHechoRef = useRef(false);
  useEffect(() => {
    if (arranqueGmailHechoRef.current || !gmailProfilesLoaded || !imapAccountsLoaded) return;
    arranqueGmailHechoRef.current = true;
    if (gmailToken || selectedImapAccountId) return;
    const last = getLastMailAccount();
    const perfil = last?.type === 'gmail'
      ? savedGmailProfiles.find((p) => p.email === last.id)
      : (imapAccounts.length === 0 && savedGmailProfiles.length === 1 ? savedGmailProfiles[0] : undefined);
    if (perfil && !perfil.auth_error) void renovarAccesoGmail(perfil.id);
  }, [gmailProfilesLoaded, imapAccountsLoaded, gmailToken, selectedImapAccountId, savedGmailProfiles, imapAccounts.length, renovarAccesoGmail]);

  // Renovar 5 min antes de que caduque, con la pestaña abierta.
  useEffect(() => {
    if (!gmailToken) return;
    const guardado = getStoredGmailToken();
    if (!guardado || guardado.access_token !== gmailToken) return;
    const espera = Math.max(10_000, guardado.expires_at - Date.now() - 5 * 60_000);
    const timer = window.setTimeout(() => {
      const id = perfilGmailActivoId();
      if (id) void renovarAccesoGmail(id);
    }, espera);
    return () => window.clearTimeout(timer);
  }, [gmailToken, perfilGmailActivoId, renovarAccesoGmail]);

  // Recibe el "code" de initCodeClient (access_type=offline) y lo canjea en
  // el backend por access_token + refresh_token -- este último es lo que
  // permite que el backend renueve el acceso a Gmail él solo, sin depender
  // de que el navegador tenga un token vivo (antes, pasada ~1h, el perfil
  // "con enlace" se quedaba muerto en silencio hasta que alguien recargara
  // la página). El access_token que devuelve se sigue guardando en el
  // navegador igual que antes, para las llamadas directas que ya existían
  // (p.ej. la carpeta de fijados).
  const gmailCodeCallback = useCallback((resp: { code?: string; error?: string }) => {
    if (!resp.code) {
      setError('Error al conectar con Google: ' + (resp.error || 'Desconocido'));
      return;
    }
    void (async () => {
      try {
        const res = await authFetch(`${API}/email/profiles/google/exchange-code`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          // El perfil de Gmail (users.getProfile) no trae nombre/foto -- se
          // manda el del usuario de Clerk que conecta la cuenta, igual que
          // ya hacía persistGoogleProfile.
          body: JSON.stringify({ code: resp.code, display_name: userName, avatar_url: userAvatar || null }),
        });
        const payload = await res.json().catch(() => null);
        if (!res.ok || !payload?.success) throw new Error(payload?.error || t("No se pudo conectar con Google"));
        const { access_token, expires_in } = payload.data as { access_token: string; expires_in: number };
        const expiresAt = Date.now() + (expires_in || 3600) * 1000;
        setGmailToken(access_token);
        setGmailExpired(false);
        setError('');
        saveGmailToken(access_token, expiresAt);
        await refreshSavedGmailProfiles().catch(() => undefined);
      } catch (e: any) {
        setError(e.message || t("No se pudo conectar con Google"));
      }
    })();
  }, [authFetch, refreshSavedGmailProfiles, userName, userAvatar]);

  const connectGoogle = useCallback((loginHint?: string) => {
    const goog = (window as any).google as GmailGIS | undefined;
    const currentOrigin = window.location.origin;
    const shouldNormalizeLocalOrigin =
      /^(http:\/\/127\.0\.0\.1:\d+|http:\/\/localhost:\d+)$/.test(currentOrigin) &&
      currentOrigin !== 'http://localhost:5173';

    if (shouldNormalizeLocalOrigin) {
      window.location.replace(
        `http://localhost:5173${window.location.pathname}${window.location.search}${window.location.hash}`,
      );
      return;
    }

    if (!GMAIL_CLIENT_ID) {
      setError(t("VITE_GOOGLE_CLIENT_ID no está configurado en .env"));
      return;
    }
    if (!goog?.accounts?.oauth2) {
      setError(t("Google Identity Services aún se está cargando. Espera un momento y vuelve a intentarlo."));
      return;
    }
    const clientConfig: any = {
      client_id: GMAIL_CLIENT_ID,
      scope: GMAIL_SCOPES,
      ux_mode: 'popup',
      access_type: 'offline',
      // 'consent' fuerza la pantalla de permisos SIEMPRE -- es lo único que
      // garantiza que Google mande un refresh_token también en reconexiones
      // (si no, solo lo manda la primerísima vez que se autoriza la app).
      prompt: 'consent',
      callback: gmailCodeCallback,
    };
    if (loginHint) clientConfig.login_hint = loginHint;
    tokenClientRef.current = goog.accounts.oauth2.initCodeClient(clientConfig);
    setSelectedImapAccountId(null);
    tokenClientRef.current.requestCode();
  }, [gmailCodeCallback]);

  // Abre la confirmación de "Desconectar cuenta" (Gmail o IMAP) y calcula en
  // segundo plano qué se borra y qué se conserva.
  const cargarImpactoCuenta = useCallback(async (tipo: 'imap' | 'gmail', id: string) => {
    const ruta = tipo === 'gmail' ? `profiles/${id}` : `accounts/${id}`;
    const res = await authFetch(`${API}/email/${ruta}/impacto`).catch(() => null);
    const payload = await res?.json().catch(() => null);
    setPendingDeleteAccount((prev) => prev && prev.id === id
      ? { ...prev, impacto: payload?.success ? payload.data : { total: 0, vinculados: 0, usadaEnVistas: false } }
      : prev);
  }, [authFetch]);

  const deleteSavedGmailProfile = useCallback((profileId: string) => {
    const perfil = savedGmailProfiles.find((p) => p.id === profileId);
    if (!perfil) return;
    setPendingDeleteAccount({ id: perfil.id, name: perfil.display_name || perfil.email, email: perfil.email, tipo: 'gmail', impacto: null });
    void cargarImpactoCuenta('gmail', perfil.id);
  }, [savedGmailProfiles, cargarImpactoCuenta]);

  const persistGoogleProfile = useCallback(async (profile: GmailProfile): Promise<SavedOAuthProfile | null> => {
    if (!profile?.emailAddress) return null;
    // Read token from localStorage to include it in the backend save
    let accessToken: string | undefined;
    let expiresIn: number | undefined;
    const stored = getStoredGmailToken();
    if (stored) {
      accessToken = stored.access_token;
      expiresIn = Math.floor((stored.expires_at - Date.now()) / 1000);
    }
    const res = await authFetch(`${API}/email/profiles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: 'google',
        email: profile.emailAddress,
        display_name: userName,
        avatar_url: userAvatar || null,
        ...(accessToken ? { access_token: accessToken, expires_in: expiresIn } : {}),
      }),
    }).catch(() => null);
    const payload = await res?.json().catch(() => null);
    if (res && !res.ok) {
      // La cuenta puede pertenecer a otra organización (correo aislado por
      // organización) -- avisar en vez de fallar en silencio.
      setError(payload?.error || t("No se pudo guardar la cuenta de Gmail"));
      if (res.status === 409) {
        // Ese Gmail es de otra organización: no se muestra su bandeja aquí.
        clearGmailToken();
        setGmailToken('');
        setGmailProfile(null);
        setEmails([]);
      }
    }
    await refreshSavedGmailProfiles().catch(() => undefined);
    return (payload?.success ? payload.data : null) as SavedOAuthProfile | null;
  }, [authFetch, refreshSavedGmailProfiles, userAvatar, userName]);

  // ── Load Gmail profile & labels ───────────────────────────────────────────
  useEffect(() => {
    if (!gmail) return;
    gmail.getProfile()
      .then(async (p) => {
        setGmailProfile(p);
        await persistGoogleProfile(p);
      })
      .catch(handleGmailError);
    gmail.listLabels()
      .then(({ labels }) => {
        setGmailLabels((labels || []).map((label: any) => ({
          ...label,
          name: normalizeLabelName(label?.name, label?.id || 'Carpeta sin nombre'),
        })));
        const inbox = labels.find(l => l.id === 'INBOX');
        if (inbox?.messagesUnread !== undefined) setUnreadCount(inbox.messagesUnread);
        const draft = labels.find(l => l.id === 'DRAFT');
        const localDraftCount = readLocalDrafts().length;
        if (draft?.messagesTotal !== undefined) setDraftCount(draft.messagesTotal + localDraftCount);
        else setDraftCount(localDraftCount);
      })
      .catch(handleGmailError);
  }, [gmail, handleGmailError, persistGoogleProfile]);

  // ── Load IMAP accounts desde backend ─────────────────────────────────────
  useEffect(() => {
    void refreshImapAccounts().catch(() => undefined);
  }, [refreshImapAccounts]);

  useEffect(() => {
    void refreshSavedGmailProfiles().catch(() => undefined);
  }, [refreshSavedGmailProfiles]);

  // Keep ref in sync with the active Gmail profile (avoids adding savedGmailProfiles to loadEmails deps)
  useEffect(() => {
    currentGmailProfileRef.current = savedGmailProfiles.find(
      p => p.email === gmailProfile?.emailAddress,
    ) || null;
  }, [savedGmailProfiles, gmailProfile]);

  // Track IDs of currently displayed emails so background refresh can detect new ones
  useEffect(() => {
    emailIdsRef.current = new Set(emails.map(e => e.id));
  }, [emails]);

  // Dismiss pending banner when the user changes folder or account
  useEffect(() => {
    setPendingNewEmails([]);
  }, [selectedFolder, selectedImapAccountId, gmailProfile?.emailAddress]);

  useEffect(() => {
    if (!selectedImapAccountId) {
      setImapFolders([]);
      return;
    }
    void refreshImapFolders(selectedImapAccountId).catch(() => setImapFolders([]));
  }, [refreshImapFolders, selectedImapAccountId]);

  // ── Map folder key to Gmail label IDs ────────────────────────────────────
  const folderToGmailIds = useCallback((folder: FolderKey): string[] => {
    const MAP: Record<string, string[]> = {
      INBOX: ['INBOX'],
      STARRED: ['STARRED'],
      ALL: [],
      SNOOZED: ['SNOOZED'],
      SENT: ['SENT'],
      IMPORTANT: ['IMPORTANT'],
      DRAFTS: ['DRAFT'],
      SCHEDULED: ['SCHEDULED'],
      SPAM: ['SPAM'],
      TRASH: ['TRASH'],
    };
    return MAP[folder] || [folder];
  }, []);

  // ── Load emails from Gmail ────────────────────────────────────────────────
  const loadEmails = useCallback(async (
    reset = true,
    token?: string,
    options?: { silent?: boolean; preserveSelection?: boolean },
  ) => {
    loadEmailsGenRef.current += 1;
    const gen = loadEmailsGenRef.current;
    const isStale = () => gen !== loadEmailsGenRef.current;

    const silent = Boolean(options?.silent);
    const preserveSelection = Boolean(options?.preserveSelection);
    const claveCache = searchQ.trim() ? null : claveListaCorreo(currentImapAccount?.id, currentGmailProfileRef.current?.id, selectedFolder);
    const previousSelectedId = preserveSelection ? selectedEmailRef.current?.id || null : null;
    // Guardar el body del email abierto para no perderlo al refrescar la lista
    const previousSelectedBody = preserveSelection ? {
      bodyHtml: selectedEmailRef.current?.bodyHtml || '',
      bodyText: selectedEmailRef.current?.bodyText || '',
      snippet:  selectedEmailRef.current?.snippet  || '',
    } : null;
    if (!silent) setLoading(true);
    setError('');
    if (reset && !silent && !preserveSelection) { setEmails([]); setSelectedEmail(null); }
    try {
      if (currentImapAccount) {
        const folder = mapFolderToImapApi(selectedFolder, imapSystemFolderMap);
        // Pineados: los que se han fijado en este navegador (igual que en Gmail).
        const pineados = selectedFolder === 'PINNED' ? `&ids=${encodeURIComponent(readPinnedEmailIds(activePinnedKey).join(','))}` : '';
        if (reset) setNextPageToken(undefined);

        // Mensajes y stats no dependen entre si — se piden en paralelo para no
        // pagar dos round trips seguidos en cada carga/refresco de carpeta.
        const [res, statsRes] = await Promise.all([
          authFetch(
            `${API}/email/messages?account_id=${encodeURIComponent(currentImapAccount.id)}&folder=${encodeURIComponent(folder)}${pineados}&q=${encodeURIComponent(searchQ.trim())}&limit=100`,
          ),
          authFetch(`${API}/email/stats?account_id=${encodeURIComponent(currentImapAccount.id)}`),
        ]);
        const payload = await res.json();
        if (!res.ok || !payload?.success) throw new Error(payload?.error || t("Error al cargar correos IMAP"));

        const nextEmails: ParsedEmail[] = (payload.data?.emails || []).map((row: ImapApiEmail) => parseImapEmail(row));
        if (isStale()) return;
        setEmails(nextEmails);
        if (claveCache) listaCorreoCache.set(claveCache, nextEmails);
        if (previousSelectedId && bodyLoadingRef.current !== previousSelectedId) {
          const nextSelected = nextEmails.find((item) => item.id === previousSelectedId) || null;
          if (nextSelected) setSelectedEmail(previousSelectedBody
            ? { ...nextSelected, bodyHtml: nextSelected.bodyHtml || previousSelectedBody.bodyHtml, bodyText: nextSelected.bodyText || previousSelectedBody.bodyText, snippet: nextSelected.snippet || previousSelectedBody.snippet }
            : nextSelected);
        }

        const statsPayload = await statsRes.json().catch(() => null);
        if (statsRes.ok && statsPayload?.success) {
          setUnreadCount(Number(statsPayload.data?.unread || 0));
          setDraftCount(Number(statsPayload.data?.drafts || 0));
        }
        return;
      }

      if (!gmail) return;

      // ── Hybrid path (perfil de Gmail guardado con token) ────────────────────
      // ANTES: se esperaba (await) a un sync completo contra la API de Gmail
      // ANTES de leer la lista de la BD -- cada cambio de carpeta o refresco
      // se quedaba varios segundos en blanco esperando a Google. Esta era la
      // causa principal de "el correo va lento".
      // AHORA: se lee la BD y se pinta la lista al instante; el sync va por
      // detrás y, cuando termina, vuelve a leer la BD y actualiza la lista.
      const savedProfile = currentGmailProfileRef.current;
      if (savedProfile && selectedFolder !== 'PINNED') {
        const qp = new URLSearchParams({ gmail_profile_id: savedProfile.id, limit: '100' });
        if (selectedFolder === 'STARRED') qp.set('starred', '1');
        else qp.set('folder', selectedFolder);
        if (searchQ.trim()) qp.set('q', searchQ.trim());

        const readDbAndApply = async (isBackground: boolean) => {
          // Mensajes y estadísticas son independientes (mismo perfil, datos
          // distintos) -- antes se esperaba uno y luego el otro, pagando dos
          // viajes en serie en cada carga. La rama IMAP de aquí abajo ya iba
          // en paralelo; esta rama de Gmail se había quedado sin el mismo arreglo.
          const [dbRes, stRes] = await Promise.all([
            authFetch(`${API}/email/messages?${qp}`),
            authFetch(`${API}/email/stats?gmail_profile_id=${encodeURIComponent(savedProfile.id)}`).catch(() => null),
          ]);
          const dbPayload = await dbRes.json().catch(() => null);
          if (!dbRes.ok || !dbPayload?.success) {
            if (isBackground) return;
            throw new Error(dbPayload?.error || t("Error al cargar correos"));
          }
          const nextEmails: ParsedEmail[] = (dbPayload.data?.emails || []).map((row: ImapApiEmail) => parseImapEmail(row));
          if (isStale()) return;
          if (reset || isBackground) {
            setEmails(nextEmails);
            if (claveCache) listaCorreoCache.set(claveCache, nextEmails);
            if (previousSelectedId && bodyLoadingRef.current !== previousSelectedId) {
              const nextSel = nextEmails.find(item => item.id === previousSelectedId) || null;
              if (nextSel) setSelectedEmail(previousSelectedBody
                ? { ...nextSel, bodyHtml: nextSel.bodyHtml || previousSelectedBody.bodyHtml, bodyText: nextSel.bodyText || previousSelectedBody.bodyText, snippet: nextSel.snippet || previousSelectedBody.snippet }
                : nextSel);
            }
          } else {
            setEmails(prev => [...prev, ...nextEmails]);
          }
          setNextPageToken(undefined);

          const stPayload = await stRes?.json().catch(() => null);
          if (stRes?.ok && stPayload?.success) {
            setUnreadCount(Number(stPayload.data?.unread || 0));
            setDraftCount(Number(stPayload.data?.drafts || 0) + readLocalDrafts().length);
          }
        };

        try {
          // 1. Pintar ya lo que hay en la BD
          await readDbAndApply(false);
          if (isStale()) return;

          // 2. Sincronizar con Gmail por detrás y refrescar la lista al acabar
          setBgRefreshing(true);
          void authFetch(
            `${API}/email/gmail/profiles/${savedProfile.id}/sync?folder=${encodeURIComponent(selectedFolder)}&limit=50`,
            { method: 'POST' },
          )
            .then(() => { if (!isStale()) return readDbAndApply(true); })
            .catch(() => { /* best effort */ })
            .finally(() => setBgRefreshing(false));
          return;
        } catch (e: any) {
          if (!isStale()) handleGmailError(e);
          return;
        }
      }

      if (esCarpetaEtiqueta(selectedFolder)) {
        // Sin perfil guardado los correos no están en Dominica: no hay etiquetados.
        setEmails([]);
        setNextPageToken(undefined);
        return;
      }

      if (selectedFolder === 'PINNED') {
        const pinned = readPinnedEmailIds(activePinnedKey);
        if (pinned.length === 0) {
          setEmails([]);
          setNextPageToken(undefined);
          return;
        }
        const metas = await mapWithConcurrency(pinned, 6, (id) => gmail.getMessage(id, 'metadata').catch(() => null));
        const parsedPinned = applyPinnedState(
          metas
            .filter(Boolean)
            .map((m: any) => {
              const headers = m.payload?.headers || [];
              const fromRaw = hdr(headers, 'From');
              const { name: fromName, email: fromEmail } = parseNameEmail(fromRaw);
              const dateRaw = hdr(headers, 'Date');
              const date = dateRaw
                ? new Date(dateRaw).toISOString()
                : new Date(Number(m.internalDate || 0)).toISOString();
              return {
                id: m.id,
                threadId: m.threadId,
                labelIds: m.labelIds || [],
                from: fromEmail,
                fromName,
                to: hdr(headers, 'To'),
                cc: hdr(headers, 'Cc'),
                subject: hdr(headers, 'Subject') || '(Sin asunto)',
                snippet: m.snippet || '',
                date,
                isRead: !(m.labelIds || []).includes('UNREAD'),
                isStarred: (m.labelIds || []).includes('STARRED'),
                bodyHtml: '',
                bodyText: '',
                hasAttachments: false,
                source: 'gmail' as const,
              };
            }),
        );
        if (isStale()) return;
        setEmails(parsedPinned);
        if (previousSelectedId && bodyLoadingRef.current !== previousSelectedId) {
          const nextSelected = parsedPinned.find((item) => item.id === previousSelectedId) || null;
          if (nextSelected) setSelectedEmail(previousSelectedBody
            ? { ...nextSelected, bodyHtml: nextSelected.bodyHtml || previousSelectedBody.bodyHtml, bodyText: nextSelected.bodyText || previousSelectedBody.bodyText, snippet: nextSelected.snippet || previousSelectedBody.snippet }
            : nextSelected);
        }
        setNextPageToken(undefined);
        return;
      }

      const labelIds = folderToGmailIds(selectedFolder);
      const q = searchQ.trim() || undefined;
      const listRes = await gmail.listMessages(labelIds, reset ? undefined : token, q, 50);
      const ids = listRes.messages?.map(m => m.id) || [];
      setNextPageToken(listRes.nextPageToken);

      const localDraftEmails: ParsedEmail[] = selectedFolder === 'DRAFTS'
        ? readLocalDrafts().map((draft) => ({
            id: `draft:${draft.id}`,
            draftId: draft.id,
            threadId: draft.id,
            labelIds: ['DRAFT'],
            from: userEmail,
            fromName: userName,
            to: draft.to,
            cc: draft.cc,
            subject: draft.subject || '(Borrador sin asunto)',
            snippet: draft.body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220),
            date: draft.updated_at,
            isRead: true,
            isStarred: false,
            bodyHtml: draft.body,
            bodyText: draft.body.replace(/<[^>]+>/g, ' '),
            hasAttachments: false,
            source: 'draft' as const,
            isPinned: false,
          }))
        : [];

      if (ids.length === 0) {
        if (reset) setEmails(localDraftEmails);
        return;
      }

      // Metadatos con un tope de peticiones en paralelo -- lanzarlas todas a
      // la vez (podían ser 50-100) disparaba el 429 de Gmail.
      const metas = await mapWithConcurrency(ids, 6, id => gmail.getMessage(id, 'metadata').catch(() => null));

      const parsed: ParsedEmail[] = metas
        .filter(Boolean)
        .map((m: any) => {
          const headers = m.payload?.headers || [];
          const fromRaw = hdr(headers, 'From');
          const { name: fromName, email: fromEmail } = parseNameEmail(fromRaw);
          const dateRaw = hdr(headers, 'Date');
          const date = dateRaw
            ? new Date(dateRaw).toISOString()
            : new Date(Number(m.internalDate || 0)).toISOString();
          return {
            id: m.id, threadId: m.threadId, labelIds: m.labelIds || [],
            from: fromEmail, fromName,
            to: hdr(headers, 'To'), cc: hdr(headers, 'Cc'),
            subject: hdr(headers, 'Subject') || '(Sin asunto)',
            snippet: m.snippet || '', date,
            isRead: !(m.labelIds || []).includes('UNREAD'),
            isStarred: (m.labelIds || []).includes('STARRED'),
            bodyHtml: '', bodyText: '', hasAttachments: false,
            source: 'gmail' as const,
          };
        });

      const nextEmails = applyPinnedState(parsed);
      if (isStale()) return;
      if (reset) {
        const mergedEmails = [...localDraftEmails, ...nextEmails];
        setEmails(mergedEmails);
        if (previousSelectedId && bodyLoadingRef.current !== previousSelectedId) {
          const nextSelected = mergedEmails.find((item) => item.id === previousSelectedId) || null;
          if (nextSelected) setSelectedEmail(previousSelectedBody
            ? { ...nextSelected, bodyHtml: nextSelected.bodyHtml || previousSelectedBody.bodyHtml, bodyText: nextSelected.bodyText || previousSelectedBody.bodyText, snippet: nextSelected.snippet || previousSelectedBody.snippet }
            : nextSelected);
        }
      }
      else setEmails(prev => [...prev, ...nextEmails]);
    } catch (e: any) {
      handleGmailError(e);
      setError(e.message || t("Error al cargar correos"));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [applyPinnedState, currentImapAccount, folderToGmailIds, gmail, handleGmailError, imapSystemFolderMap, searchQ, selectedFolder, tokenGetter, userEmail, userName]);

  // ── Recargar pinnedIds cuando cambia el provider activo ──────────────────
  useEffect(() => {
    setPinnedIds(readPinnedEmailIds(activePinnedKey));
  }, [activePinnedKey]);

  // ── Reload when folder / provider changes ─────────────────────────────────
  // Depende del ID de la cuenta, no del objeto: las cuentas se releen cada
  // minuto (aviso de "problema al actualizar") y cada lectura trae un objeto
  // nuevo de la MISMA cuenta. Con el objeto como dependencia, esto se tomaba
  // por un cambio de cuenta y cerraba el correo que se estaba leyendo.
  useEffect(() => {
    if (!gmail && !currentImapAccount) return;
    const clave = searchQ.trim() ? null : claveListaCorreo(currentImapAccount?.id, currentGmailProfileRef.current?.id, selectedFolder);
    const cached = clave ? listaCorreoCache.get(clave) : undefined;
    if (cached) {
      // Ya vista: se enseña al momento y se actualiza por detrás.
      setSelectedEmail(null);
      setEmails(cached);
      loadEmails(true, undefined, { silent: true });
    } else {
      loadEmails(true);
    }
  }, [gmail, currentImapAccount?.id, selectedFolder]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!gmail && !currentImapAccount) return;
    let cancelled = false;

    // ── Lee lo último de nuestra BD (rápido) y actualiza el estado ──────────
    // Antes vivía inline dentro de doRefresh, justo después de esperar al
    // sync IMAP. Se extrae aparte para poder llamarla también cuando el sync
    // en segundo plano termina (ver triggerImapSync), sin tener que relanzar
    // otro sync para conseguirlo.
    const readAndApply = async () => {
      const knownIds = emailIdsRef.current; // snapshot of what user currently sees
      let latestEmails: ParsedEmail[] | null = null;
      let imapStatsPromise: Promise<Response | null> | null = null;

      if (currentImapAccount) {
        const folderStr = mapFolderToImapApi(selectedFolder, imapSystemFolderMap);
        imapStatsPromise = authFetch(`${API}/email/stats?account_id=${encodeURIComponent(currentImapAccount.id)}`).catch(() => null);
        const res = await authFetch(
          `${API}/email/messages?account_id=${encodeURIComponent(currentImapAccount.id)}&folder=${encodeURIComponent(folderStr)}${selectedFolder === 'PINNED' ? `&ids=${encodeURIComponent(readPinnedEmailIds(activePinnedKey).join(','))}` : ''}&limit=50`,
        ).catch(() => null);
        if (res?.ok) {
          const payload = await res.json().catch(() => null);
          if (payload?.success) latestEmails = (payload.data?.emails || []).map((row: ImapApiEmail) => parseImapEmail(row));
        }
      } else {
        const savedProfile = currentGmailProfileRef.current;
        if (savedProfile && selectedFolder !== 'PINNED') {
          const qp = new URLSearchParams({ gmail_profile_id: savedProfile.id, limit: '50' });
          if (selectedFolder === 'STARRED') qp.set('starred', '1');
          else qp.set('folder', selectedFolder);
          const res = await authFetch(`${API}/email/messages?${qp}`).catch(() => null);
          if (res?.ok) {
            const payload = await res.json().catch(() => null);
            if (payload?.success) latestEmails = (payload.data?.emails || []).map((row: ImapApiEmail) => parseImapEmail(row));
          }
        } else if (selectedFolder !== 'PINNED') {
          // Direct Gmail API path — use existing loadEmails (no banner, simple refresh)
          await loadEmails(true, undefined, { silent: true, preserveSelection: true });
          return;
        }
      }

      if (cancelled || !latestEmails) return;

      // ── Detect new emails → show banner instead of replacing list ────
      const brandNew = latestEmails.filter(e => !knownIds.has(e.id));
      if (brandNew.length > 0 && knownIds.size > 0) {
        setPendingNewEmails(prev => {
          const existingIds = new Set(prev.map(p => p.id));
          const truly = brandNew.filter(e => !existingIds.has(e.id));
          return [...truly, ...prev];
        });
      }

      // ── Silently update is_read / is_starred for visible emails ──────
      setEmails(prev => prev.map(e => {
        const fresh = latestEmails!.find(f => f.id === e.id);
        if (!fresh) return e;
        if (fresh.isRead === e.isRead && fresh.isStarred === e.isStarred) return e;
        return { ...e, isRead: fresh.isRead, isStarred: fresh.isStarred };
      }));

      // ── Refresh unread count ─────────────────────────────────────────
      const stRes = imapStatsPromise
        ? await imapStatsPromise
        : currentGmailProfileRef.current
          ? await authFetch(`${API}/email/stats?gmail_profile_id=${encodeURIComponent(currentGmailProfileRef.current.id)}`).catch(() => null)
          : null;
      if (cancelled) return;
      if (stRes?.ok) {
        const sp = await stRes.json().catch(() => null);
        if (sp?.success) setUnreadCount(Number(sp.data?.unread || 0));
      }
    };

    // ── Dispara el sync real con el servidor IMAP en segundo plano ──────────
    // Es una conexión real (connect+login+select+search), puede tardar más
    // que el propio intervalo de refresco. Se lanza sin esperarla para no
    // congelar la UI, pero en cuanto termina se vuelve a leer la BD --si no
    // se hiciera esto, los correos que acaba de traer el sync no aparecerían
    // hasta el siguiente ciclo entero (o nunca, si el intervalo los pisara
    // con una lectura anterior a que el sync terminase de escribir en BD).
    const triggerImapSync = () => {
      if (!currentImapAccount || imapSyncInFlightRef.current) return;
      imapSyncInFlightRef.current = true;
      const folderStr = mapFolderToImapApi(selectedFolder, imapSystemFolderMap);

      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(safetyTimeout);
        imapSyncInFlightRef.current = false;
        if (!cancelled) void readAndApply();
      };
      // Red de seguridad: si la petición se queda colgada de verdad (no un
      // error normal, que ya cae en el .catch de abajo -- un problema de red
      // o un servidor IMAP que ni siquiera responde a nivel de conexión), sin
      // esto imapSyncInFlightRef se quedaría en true para siempre y el correo
      // dejaría de refrescarse del todo a partir de ahí ("funcionó un
      // momento y luego ya nada"). Con esto, como mucho se pierde un ciclo.
      const safetyTimeout = setTimeout(finish, 40_000);

      void authFetch(
        `${API}/email/accounts/${currentImapAccount.id}/sync?folder=${encodeURIComponent(folderStr)}&limit=20`,
        { method: 'POST' },
      )
        .catch(() => null)
        .then(finish);
    };

    // ── Lo mismo para una cuenta de Gmail conectada "con enlace" (perfil
    // guardado, sync vía backend) ────────────────────────────────────────
    // Antes esto SOLO se lanzaba dentro de loadEmails (al cambiar de carpeta
    // o al cargar la página) -- el refresco periódico de aquí nunca lo
    // disparaba, solo releía la misma BD una y otra vez. Si el usuario se
    // quedaba con la pestaña abierta sin tocar nada, jamás llegaba correo
    // nuevo aunque el token siguiera renovándose solo en segundo plano (por
    // eso "se quedaba" en una fecha fija). Mismo patrón que triggerImapSync.
    const triggerGmailProfileSync = () => {
      const savedProfile = currentGmailProfileRef.current;
      if (!savedProfile || selectedFolder === 'PINNED' || gmailSyncInFlightRef.current) return;
      gmailSyncInFlightRef.current = true;

      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(safetyTimeout);
        gmailSyncInFlightRef.current = false;
        if (!cancelled) void readAndApply();
      };
      const safetyTimeout = setTimeout(finish, 40_000);

      void authFetch(
        `${API}/email/gmail/profiles/${savedProfile.id}/sync?folder=${encodeURIComponent(selectedFolder)}&limit=50`,
        // Si falla, ya sale el aviso de volver a conectar Gmail.
        { method: 'POST', headers: { 'x-sin-aviso': '1' } },
      )
        .then((res) => {
          // El token que el backend tiene guardado para este perfil también
          // caduca (dura ~1h, igual que el del navegador) y antes esto fallaba
          // en silencio para siempre sin avisar -- exactamente el mismo tipo
          // de fallo mudo que "se queda en una fecha fija". Ahora, si el
          // backend devuelve 401, se muestra el mismo aviso de reconectar que
          // ya existía para el token del navegador, en vez de quedarse callado.
          if (res && !cancelled && (res.status === 409 || res.status === 401 || res.status === 403)) {
            setGmailExpired(true);
            void refreshSavedGmailProfiles();
          }
        })
        .catch(() => null)
        .then(finish);
    };

    const doRefresh = async (checkStructure = false, fromFocus = false) => {
      // Debounce focus-triggered refreshes: ignore if we refreshed < 30s ago
      if (fromFocus && Date.now() - lastRefreshAtRef.current < 30_000) return;
      if (refreshInFlightRef.current) return;
      refreshInFlightRef.current = true;
      lastRefreshAtRef.current = Date.now();
      setBgRefreshing(true);
      const safetyTimer = setTimeout(() => { refreshInFlightRef.current = false; setBgRefreshing(false); }, 45_000);

      try {
        if (currentImapAccount) {
          if (checkStructure) void refreshImapFolders(currentImapAccount.id).catch(() => undefined);
          triggerImapSync();
        } else {
          if (checkStructure && gmail) {
            gmail.listLabels().then(({ labels }) => {
              setGmailLabels((labels || []).map((label: any) => ({
                ...label,
                name: normalizeLabelName(label?.name, label?.id || 'Carpeta sin nombre'),
              })));
            }).catch(() => undefined);
          }
          triggerGmailProfileSync();
        }

        // Lectura inmediata de lo que ya hay en BD (rápida) -- el resultado
        // del sync en vivo, si trae algo nuevo, llega por separado arriba.
        await readAndApply();
      } finally {
        clearTimeout(safetyTimer);
        refreshInFlightRef.current = false;
        setBgRefreshing(false);
      }
    };

    triggerRefreshRef.current = () => void doRefresh(false, false);

    const getIntervalMs = () => document.visibilityState === 'visible'
      ? (currentImapAccount ? 30_000 : 60_000)
      : 180_000;

    if (emailRefreshRef.current) clearInterval(emailRefreshRef.current);
    emailRefreshRef.current = setInterval(() => void doRefresh(false, false), getIntervalMs());

    const onFocus = () => {
      void doRefresh(true, true);
      if (emailRefreshRef.current) clearInterval(emailRefreshRef.current);
      emailRefreshRef.current = setInterval(() => void doRefresh(false, false), getIntervalMs());
    };

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);

    return () => {
      cancelled = true;
      if (emailRefreshRef.current) clearInterval(emailRefreshRef.current);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [currentImapAccount, gmail, imapSystemFolderMap, loadEmails, mapFolderToImapApi, selectedFolder, tokenGetter]);

  // ── SSE: recepción inmediata via EmailEngine webhook ─────────────────────
  useEffect(() => {
    if (activeProvider === 'none') return;
    let es: EventSource | null = null;
    let closed = false;

    getToken().then(token => {
      if (!token || closed) return;
      es = new EventSource(`${API}/email/events?token=${encodeURIComponent(token)}`);

      es.onmessage = (e) => {
        try {
          const data = JSON.parse(e.data);
          if (data.type === 'messageNew') {
            triggerRefreshRef.current?.();
          }
        } catch { /**/ }
      };

      es.onerror = () => { es?.close(); };
    });

    return () => {
      closed = true;
      es?.close();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProvider]);

  // ── Open email (full body fetch) ──────────────────────────────────────────
  const openEmail = useCallback(async (email: ParsedEmail) => {
    if (email.source === 'draft') {
      setSelectedEmail(null);
      startCompose({
        draftId: email.draftId,
        to: email.to,
        cc: email.cc,
        bcc: '',
        subject: email.subject === '(Borrador sin asunto)' ? '' : email.subject,
        body: email.bodyHtml || email.bodyText,
      });
      return;
    }
    setSelectedEmail(email);
    // Optimistic mark read
    if (!email.isRead) {
      setEmails(prev => prev.map(e => e.id === email.id ? { ...e, isRead: true } : e));
      setUnreadCount(c => Math.max(0, c - 1));
    }
    if (email.source === 'imap') {
      const yaCargado = cuerposRef.current.get(email.id);
      if (yaCargado) {
        setSelectedEmail({ ...yaCargado, isRead: true, isStarred: email.isStarred });
        if (!email.isRead) {
          // Sigue marcándose como leído en el servidor (lo hace al pedirlo).
          void authFetch(`${API}/email/messages/${email.id}`).catch(() => {});
        }
        return;
      }
      bodyLoadingRef.current = email.id;
      setBodyLoadingId(email.id);
      try {
        const res = await authFetch(`${API}/email/messages/${email.id}`);
        const payload = await res.json();
        if (!res.ok || !payload?.success) throw new Error(payload?.error || t("No se pudo abrir el correo"));
        const parsed = parseImapEmail(payload.data as ImapApiEmail);
        cuerposRef.current.set(email.id, parsed);
        setSelectedEmail(prev => prev?.id === email.id ? parsed : prev);
        setEmails(prev => prev.map(e => e.id === email.id ? parsed : e));
      } catch (e: any) {
        setError(e.message || t("Error al abrir el correo"));
      } finally {
        bodyLoadingRef.current = null;
        setBodyLoadingId(null);
      }
      return;
    }
    // Full fetch if no body
    if (!email.bodyHtml && !email.bodyText && gmail) {
      try {
        const full = await gmail.getMessage(email.id, 'full');
        const parsed = parseGmailMessage(full);
        setSelectedEmail(prev => prev?.id === email.id ? { ...parsed, isRead: true } : prev);
        setEmails(prev => prev.map(e => e.id === email.id ? { ...parsed, isRead: true } : e));
        if (!email.isRead) gmail.markRead(email.id, true).catch(() => {});
      } catch (e: any) { handleGmailError(e); }
    } else if (!email.isRead && gmail) {
      gmail.markRead(email.id, true).catch(() => {});
    }
  }, [gmail, handleGmailError, tokenGetter]);

  /** Precarga el cuerpo de un correo YA LEÍDO al pasar el ratón (pedirlo lo marca como leído, así que los no leídos no). */
  const precargarCorreo = useCallback((email: ParsedEmail) => {
    if (email.source !== 'imap' || !email.isRead || cuerposRef.current.has(email.id) || precargaCorreoRef.current.has(email.id)) return;
    if (precargaCorreoRef.current.size > 40) return;
    precargaCorreoRef.current.add(email.id);
    void (async () => {
      try {
        const res = await authFetch(`${API}/email/messages/${email.id}`);
        const payload = await res.json();
        if (res.ok && payload?.success) cuerposRef.current.set(email.id, parseImapEmail(payload.data as ImapApiEmail));
      } catch { /* solo era una precarga */ } finally { precargaCorreoRef.current.delete(email.id); }
    })();
  }, [authFetch]);

  // ── Descargar un adjunto real del correo abierto ──────────────────────────
  const downloadAttachment = useCallback(async (email: ParsedEmail, index: number) => {
    const meta = email.attachments?.[index];
    try {
      const res = await authFetch(`${API}/email/messages/${email.id}/attachments/${index}`);
      if (!res.ok) throw new Error(t("No se pudo descargar el adjunto"));
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = meta?.filename || 'adjunto';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      setError(e.message || t("Error al descargar el adjunto"));
    }
  }, [authFetch]);

  // ── Blob URL de un adjunto para la miniatura de la tarjeta (imagen / PDF) ──
  const attachmentPreviewCacheRef = useRef<Map<string, string>>(new Map());
  useEffect(() => () => {
    for (const u of attachmentPreviewCacheRef.current.values()) { try { URL.revokeObjectURL(u); } catch { /**/ } }
    attachmentPreviewCacheRef.current.clear();
  }, []);
  const loadAttachmentPreview = useCallback(async (emailId: string, index: number, contentType: string): Promise<string | null> => {
    const key = `${emailId}:${index}`;
    const cached = attachmentPreviewCacheRef.current.get(key);
    if (cached) return cached;
    try {
      const res = await authFetch(`${API}/email/messages/${emailId}/attachments/${index}`);
      if (!res.ok) return null;
      const raw = await res.blob();
      // Forzar el content-type correcto para que <img>/<iframe> lo interpreten bien
      const blob = contentType && contentType !== '*/*' && raw.type !== contentType
        ? new Blob([raw], { type: contentType })
        : raw;
      const url = URL.createObjectURL(blob);
      attachmentPreviewCacheRef.current.set(key, url);
      return url;
    } catch { return null; }
  }, [authFetch]);

  // ── Expedientes de la organización, para vincular correos/adjuntos ────────
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await authFetch(`${API}/agenda/options`);
        if (!res.ok) return;
        const json = await res.json();
        if (cancelled) return;
        const list: ExpedienteOption[] = (json?.data?.expedientes || []).map((item: any) => {
          // Nunca mostrar el id (UUID) en crudo: si no hay referencia propia,
          // se cae al mismo "año/número" que usa el resto de la app.
          const ref = item.ref_expediente || item.ref_propia
            || (item.anio && item.num_exp ? `${item.anio}/${item.num_exp}` : null)
            || 'Expediente sin referencia';
          return {
            id: item.id,
            label: `${ref}${item.cliente_nombre ? ' · ' + item.cliente_nombre : ''}`,
          };
        });
        setOrganizationExpedientes(list);
      } catch { /* silencioso: la vinculación a expediente es opcional */ }
    })();
    return () => { cancelled = true; };
  }, [authFetch]);

  const updateEmailLocally = useCallback((id: string, patch: Partial<ParsedEmail>) => {
    setEmails(prev => prev.map(e => (e.id === id ? { ...e, ...patch } : e)));
    setSelectedEmail(prev => (prev && prev.id === id ? { ...prev, ...patch } : prev));
    setFullscreenEmail(prev => (prev && prev.id === id ? { ...prev, ...patch } : prev));
  }, []);

  // ── Vincular el correo abierto a un expediente (solo correos IMAP, guardados en BD) ──
  const linkExpedienteToEmail = useCallback(async (email: ParsedEmail, expedienteId: string | null) => {
    setLinkingExpediente(true);
    try {
      const res = await authFetch(`${API}/email/messages/${email.id}/link`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expediente_id: expedienteId }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({} as any))).error || t("No se pudo vincular el expediente"));
      updateEmailLocally(email.id, { expedienteId });
    } catch (e: any) {
      setError(e.message || t("Error al vincular el expediente"));
    } finally {
      setLinkingExpediente(false);
    }
  }, [authFetch, updateEmailLocally]);

  // ── Crear un expediente nuevo (mínimo) y vincularle este correo ──────────────
  const createExpedienteAndLink = useCallback(async (email: ParsedEmail, descripcion: string): Promise<boolean> => {
    if (!descripcion.trim()) return false;
    setLinkingExpediente(true);
    try {
      const res = await authFetch(`${API}/expedientes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ descripcion: descripcion.trim() }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.data?.id) throw new Error(json?.error || t("No se pudo crear el expediente"));
      const exp = json.data;
      const ref = exp.ref_expediente || exp.ref_propia
        || (exp.anio && exp.num_exp ? `${exp.anio}/${exp.num_exp}` : null)
        || 'Expediente sin referencia';
      const label = `${ref}${exp.cliente_nombre ? ' · ' + exp.cliente_nombre : ''}`;
      setOrganizationExpedientes(prev => [{ id: exp.id, label }, ...prev]);
      // Vincular el correo al expediente recién creado
      await authFetch(`${API}/email/messages/${email.id}/link`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expediente_id: exp.id }),
      }).catch(() => null);
      updateEmailLocally(email.id, { expedienteId: exp.id });
      return true;
    } catch (e: any) {
      setError(e.message || t("Error al crear el expediente"));
      return false;
    } finally {
      setLinkingExpediente(false);
    }
  }, [authFetch, updateEmailLocally]);

  // ── Guardar un adjunto del correo abierto directamente en un expediente ───
  const saveAttachmentToExpedienteHandler = useCallback(async (email: ParsedEmail, index: number, expedienteId: string): Promise<boolean> => {
    setSavingAttachmentIndex(index);
    try {
      const res = await authFetch(`${API}/email/messages/${email.id}/attachments/${index}/save-to-expediente`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expediente_id: expedienteId }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({} as any))).error || t("No se pudo guardar el adjunto en el expediente"));
      return true;
    } catch (e: any) {
      setError(e.message || t("Error al guardar el adjunto en el expediente"));
      return false;
    } finally {
      setSavingAttachmentIndex(null);
    }
  }, [authFetch]);

  useEffect(() => {
    if (!pendingOpenEmailId) return;

    // Si el email ya está en la lista (IMAP o Gmail), abrirlo directamente
    const existing = emails.find((email) => email.id === pendingOpenEmailId);
    if (existing) {
      void openEmail(existing).then(() => {
        if (pendingReply) replyTo(existing, false);
      });
      const next = new URLSearchParams(searchParams);
      next.delete('openEmail');
      next.delete('reply');
      setSearchParams(next, { replace: true });
      return;
    }

    // Fallback Gmail: obtener por ID si no está en la lista
    if (!gmail) return;

    let cancelled = false;
    (async () => {
      try {
        const full = await gmail.getMessage(pendingOpenEmailId, 'full');
        if (cancelled) return;
        const parsed = parseGmailMessage(full);
        setSelectedEmail(parsed);
        setEmails((prev) => {
          if (prev.some((email) => email.id === parsed.id)) return prev;
          return [parsed, ...prev];
        });
        const next = new URLSearchParams(searchParams);
        next.delete('openEmail');
        setSearchParams(next, { replace: true });
      } catch {
        // silencioso
      }
    })();

    return () => {
      cancelled = true;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emails, gmail, openEmail, pendingOpenEmailId, pendingReply, searchParams, setSearchParams]);

  // ── Star ──────────────────────────────────────────────────────────────────
  const toggleStar = useCallback((id: string, starred: boolean, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setEmails(prev => prev.map(em => em.id === id ? { ...em, isStarred: !starred } : em));
    setSelectedEmail(se => se?.id === id ? { ...se, isStarred: !starred } : se);
    if (selectedEmail?.source === 'imap' || emails.find((email) => email.id === id)?.source === 'imap') {
      authFetch(`${API}/email/messages/${id}/star`, { method: 'PATCH' }).catch(() => {});
      return;
    }
    if (gmail) gmail.toggleStar(id, !starred).catch(() => {});
  }, [authFetch, emails, gmail, selectedEmail?.source]);

  // ── Delete ────────────────────────────────────────────────────────────────
  const deleteEmail = useCallback((id: string) => {
    const antes = emails.find((e) => e.id === id) || (selectedEmail?.id === id ? selectedEmail : null);
    setEmails(prev => prev.filter(e => e.id !== id));
    setSelectedEmail(se => se?.id === id ? null : se);
    // Si el servidor de correo no lo borra, vuelve a la lista con el motivo
    // (antes desaparecía y volvía solo en la siguiente sincronización).
    const devolver = (motivo?: string) => {
      aviso.error(motivo || t("No se pudo borrar el correo."));
      if (antes) setEmails((prev) => (prev.some((e) => e.id === id) ? prev : [antes, ...prev]));
    };
    if (id.startsWith('draft:')) {
      const draftId = id.replace(/^draft:/, '');
      const nextDrafts = removeLocalDraft(draftId);
      setDraftCount((gmailLabels.find((label) => label.id === 'DRAFT')?.messagesTotal || 0) + nextDrafts.length);
      return;
    }
    if (selectedEmail?.source === 'imap' || emails.find((email) => email.id === id)?.source === 'imap') {
      authFetch(`${API}/email/messages/${id}`, { method: 'DELETE' })
        .then(async (r) => {
          if (r.ok || r.status === 404) return;
          const d = await r.json().catch(() => null);
          devolver(d?.error ? t(d.error) : undefined);
        })
        .catch(() => devolver(t("Sin conexión con el servidor.")));
      return;
    }
    if (gmail) gmail.trash(id).catch((e: any) => devolver(e?.message));
  }, [authFetch, emails, gmail, gmailLabels, selectedEmail]);

  const togglePinned = useCallback((email: ParsedEmail) => {
    if (email.source === 'draft') return;
    const current = readPinnedEmailIds(activePinnedKey);
    const exists = current.includes(email.id);
    const next = exists ? current.filter((id) => id !== email.id) : [email.id, ...current];
    writePinnedEmailIds(next, activePinnedKey);
    setPinnedIds(next);
    setEmails((prev) => prev.map((item) => item.id === email.id ? { ...item, isPinned: !exists } : item));
    setSelectedEmail((prev) => prev?.id === email.id ? { ...prev, isPinned: !exists } : prev);
    if (selectedFolder === 'PINNED' && exists) {
      setEmails((prev) => prev.filter((item) => item.id !== email.id));
      setSelectedEmail((prev) => prev?.id === email.id ? null : prev);
    }
  }, [activePinnedKey, selectedFolder]);

  const restoreEmail = useCallback((email: ParsedEmail) => {
    if (!gmail || email.source !== 'gmail') return;
    gmail.untrash(email.id).then(() => {
      setEmails((prev) => prev.filter((item) => item.id !== email.id));
      setSelectedEmail((prev) => prev?.id === email.id ? null : prev);
    }).catch(() => {});
  }, [gmail]);

  const emptyTrashAction = useCallback(async () => {
    if (activeProvider === 'none') return;
    if (activeProvider === 'gmail') {
      // Antes «vaciaba» mandando a la papelera lo que ya estaba en ella: no
      // hacía nada y todo volvía al recargar. Borrar para siempre en Gmail
      // necesita un permiso que Dominica no pide.
      aviso.info(t("Gmail vacía la papelera solo a los 30 días. Para vaciarla ya, hazlo desde Gmail."), { duracion: 9000 });
      return;
    }
    const confirmed = await confirmar({ titulo: t("¿Vaciar la papelera?"), mensaje: t("Se eliminarán para siempre todos los mensajes de la papelera."), confirmar: t("Vaciar papelera"), peligro: true });
    if (!confirmed) return;
    if (activeProvider === 'imap' && currentImapAccount) {
      const r = await authFetch(`${API}/email/trash?account_id=${currentImapAccount.id}`, { method: 'DELETE' }).catch(() => null);
      const d = r ? await r.json().catch(() => null) : null;
      if (!r || !r.ok || d?.success === false) {
        aviso.error(d?.error ? t(d.error) : t("No se pudo vaciar la papelera."));
        return;
      }
    }
    if (selectedFolder === 'TRASH') {
      setEmails([]);
      setSelectedEmail(null);
    }
  }, [activeProvider, authFetch, currentImapAccount, emails, gmail, selectedFolder]);

  const handleRibbonDelete   = useCallback(() => { if (selectedEmail) deleteEmail(selectedEmail.id); }, [deleteEmail, selectedEmail]);
  const handleRibbonPrint    = useCallback(() => { window.print(); }, []);

  const createUserLabel = useCallback(async (rawName?: string) => {
    if (!gmail) return;
    const name = typeof rawName === 'string' ? rawName.trim() : '';
    if (!name) {
      setLabelModalOpen(true);
      return;
    }
    setCreatingLabel(true);
    try {
      await gmail.createLabel(name);
      const { labels } = await gmail.listLabels();
      setGmailLabels((labels || []).map((label: any) => ({
        ...label,
        name: normalizeLabelName(label?.name, label?.id || 'Carpeta sin nombre'),
      })));
      setNewLabelName('');
      setLabelModalOpen(false);
    } catch (e: any) {
      setError(e.message || t("No se pudo crear la carpeta"));
    } finally {
      setCreatingLabel(false);
    }
  }, [gmail]);

  const createFolderForCurrentProvider = useCallback(async (rawName?: string) => {
    const name = String(rawName || newLabelName).trim().replace(/\s+/g, ' ');
    if (!name) {
      setLabelModalOpen(true);
      return;
    }

    if (currentImapAccount) {
      setCreatingLabel(true);
      try {
        const response = await authFetch(`${API}/email/accounts/${currentImapAccount.id}/folders`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name }),
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload?.success) {
          throw new Error(payload?.error || t("No se pudo crear la carpeta IMAP"));
        }
        await refreshImapFolders(currentImapAccount.id);
        setSelectedFolder(name);
        setNewLabelName('');
        setLabelModalOpen(false);
      } catch (e: any) {
        setError(e.message || t("No se pudo crear la carpeta IMAP"));
      } finally {
        setCreatingLabel(false);
      }
      return;
    }

    await createUserLabel(name);
  }, [authFetch, createUserLabel, currentImapAccount, newLabelName]);

  const requestDeleteUserLabel = useCallback((labelId: string) => {
    const label = gmailLabels.find((item) => item.id === labelId);
    setPendingDeleteLabel({
      id: labelId,
      name: normalizeLabelName(label?.name, label?.id || 'Carpeta sin nombre'),
    });
  }, [gmailLabels]);

  const deleteUserLabel = useCallback(async () => {
    if (!gmail || !pendingDeleteLabel) return;
    setDeletingLabel(true);
    try {
      await gmail.deleteLabel(pendingDeleteLabel.id);
      const { labels } = await gmail.listLabels();
      setGmailLabels((labels || []).map((label: any) => ({
        ...label,
        name: normalizeLabelName(label?.name, label?.id || 'Carpeta sin nombre'),
      })));
      if (selectedFolder === pendingDeleteLabel.id) {
        setSelectedFolder('INBOX');
      }
      setPendingDeleteLabel(null);
    } catch (e: any) {
      setError(e.message || t("No se pudo borrar la carpeta"));
    } finally {
      setDeletingLabel(false);
    }
  }, [gmail, pendingDeleteLabel, selectedFolder]);

  const abrirEditarImap = useCallback((acc: ImapAccount) => {
    setEditImapId(acc.id);
    setImapPreset({
      label: acc.label,
      email: acc.email,
      imap_host: acc.imap_host,
      imap_port: acc.imap_port,
      imap_secure: acc.imap_secure,
      smtp_host: acc.smtp_host,
      smtp_port: acc.smtp_port,
      smtp_secure: acc.smtp_secure,
      username: acc.username,
      protocol: acc.protocol === 'pop3' ? 'pop3' : 'imap',
    });
    setShowImapForm(true);
  }, []);

  const requestDeleteImapAccount = useCallback((accountId: string) => {
    const account = imapAccounts.find((item) => item.id === accountId);
    if (!account) return;
    setPendingDeleteAccount({
      id: account.id,
      name: account.label || account.email,
      email: account.email,
      tipo: 'imap',
      impacto: null,
    });
    void cargarImpactoCuenta('imap', account.id);
  }, [imapAccounts, cargarImpactoCuenta]);

  const deleteImapAccount = useCallback(async () => {
    if (!pendingDeleteAccount || pendingDeleteAccount.borrando) return;
    setPendingDeleteAccount((prev) => prev ? { ...prev, borrando: true } : prev);
    try {
      const ruta = pendingDeleteAccount.tipo === 'gmail' ? 'profiles' : 'accounts';
      const response = await authFetch(`${API}/email/${ruta}/${pendingDeleteAccount.id}`, {
        method: 'DELETE',
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.success) {
        throw new Error(payload?.error || t("No se pudo desconectar la cuenta"));
      }

      if (pendingDeleteAccount.tipo === 'gmail') {
        setSavedGmailProfiles((prev) => prev.filter((profile) => profile.id !== pendingDeleteAccount.id));
        // Si era la que estaba abierta, fuera también su acceso del navegador.
        if (gmailProfileRef.current?.emailAddress === pendingDeleteAccount.email || perfilGmailActivoId() === pendingDeleteAccount.id) {
          disconnectGmail();
          if (imapAccounts[0]) setSelectedImapAccountId(imapAccounts[0].id);
        }
        setPendingDeleteAccount(null);
        return;
      }

      const remainingAccounts = imapAccounts.filter((account) => account.id !== pendingDeleteAccount.id);
      setImapAccounts(remainingAccounts);
      if (selectedImapAccountId === pendingDeleteAccount.id) {
        setSelectedImapAccountId(remainingAccounts[0]?.id || null);
        setSelectedFolder('INBOX');
        setSelectedEmail(null);
        setImapFolders([]);
      }
      setPendingDeleteAccount(null);
    } catch (e: any) {
      setPendingDeleteAccount(null);
      setError(e.message || t("No se pudo desconectar la cuenta"));
    }
  }, [authFetch, imapAccounts, pendingDeleteAccount, selectedImapAccountId, disconnectGmail, perfilGmailActivoId]);

  const assignEmailToLabel = useCallback(async (email: ParsedEmail, labelId: string) => {
    if (!gmail || email.source !== 'gmail') return;
    try {
      await gmail.modifyMessage(email.id, [labelId], []);
      setSelectedEmail((prev) => prev?.id === email.id
        ? { ...prev, labelIds: Array.from(new Set([...(prev.labelIds || []), labelId])) }
        : prev);
    } catch (e: any) {
      setError(e.message || t("No se pudo guardar en la carpeta"));
    }
  }, [gmail]);

  // ── Compose ───────────────────────────────────────────────────────────────
  const startCompose = (data: Partial<ComposeData> = {}) => {
    if (activeProvider === 'none') {
      setError(t("Selecciona o conecta una cuenta de correo para poder redactar mensajes."));
      setShowConnectModal(true);
      return;
    }
    setCompose({ to: '', cc: '', bcc: '', subject: '', body: '', ...data });
  };

  // Abrir compose automáticamente si llegamos desde otro módulo con ?compose=1
  useEffect(() => {
    if (!searchParams.get('compose')) return;
    if (activeProvider === 'none') return; // esperar a que cargue una cuenta
    startCompose({
      to:      pendingComposeTo    ?? '',
      subject: pendingComposeSubj  ?? '',
      body:    pendingComposeBody  ? `<p>${pendingComposeBody}</p>` : '',
    });
    // Limpiar params de la URL sin recargar
    const next = new URLSearchParams(searchParams);
    ['compose', 'to', 'subject', 'body', 'expediente_id'].forEach(k => next.delete(k));
    setSearchParams(next, { replace: true });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProvider]);

  const handleCloseCompose = (draft?: ComposeData, opts?: { descartar?: boolean }) => {
    if (opts?.descartar && compose?.draftId) {
      const nextDrafts = removeLocalDraft(compose.draftId);
      setDraftCount((gmailLabels.find((label) => label.id === 'DRAFT')?.messagesTotal || 0) + nextDrafts.length);
      if (selectedFolder === 'DRAFTS') void refrescarSinParpadeo();
    } else if (draft) {
      const nextDrafts = upsertLocalDraft({
        id: draft.draftId || `draft-${Date.now()}`,
        to: draft.to,
        cc: draft.cc,
        bcc: draft.bcc,
        subject: draft.subject,
        body: draft.body,
        updated_at: new Date().toISOString(),
      });
      setDraftCount((gmailLabels.find((label) => label.id === 'DRAFT')?.messagesTotal || 0) + nextDrafts.length);
    }
    setCompose(null);
  };

  const handleComposeSent = (draftId?: string) => {
    const nextDrafts = removeLocalDraft(draftId);
    setDraftCount((gmailLabels.find((label) => label.id === 'DRAFT')?.messagesTotal || 0) + nextDrafts.length);
    setCompose(null);
    if (selectedFolder === 'SENT') {
      void refrescarSinParpadeo();
    } else {
      setSelectedFolder('SENT');
      // useEffect [selectedFolder] llamará loadEmails(true) automáticamente
    }
  };

  const replyTo = (email: ParsedEmail, all = false) => {
    // El párrafo vacío al principio es donde escribe el usuario -- sin él,
    // el editor se abre mostrando directamente el correo citado como único
    // contenido, y parece que estás "editando" el correo original en vez de
    // redactando una respuesta nueva encima.
    const quotedBody = `<p><br/></p><br/>
<blockquote style="border-left:3px solid #d1d5db;padding-left:12px;color:#6b7280;margin:8px 0">
<p style="margin:0 0 4px 0"><b>El ${fmtFull(email.date)}, ${email.fromName || email.from} escribió:</b></p>
${email.bodyHtml || `<pre>${email.bodyText}</pre>`}
</blockquote>`;
    startCompose({
      to: email.from,
      cc: all ? email.cc : '',
      subject: email.subject.startsWith('Re:') ? email.subject : `Re: ${email.subject}`,
      body: quotedBody,
      replyToId: email.id,
      replyMessageId: email.messageId,
      replyReferences: email.references,
      replyThreadId: email.source === 'gmail' ? email.threadId : undefined,
    });
  };

  const forwardEmail = (email: ParsedEmail) => {
    const fwdBody = `<p><br/></p><br/>
<p style="color:#9ca3af">---------- Mensaje reenviado ----------</p>
<p style="margin:2px 0"><b>De:</b> ${email.fromName || email.from} &lt;${email.from}&gt;</p>
<p style="margin:2px 0"><b>Fecha:</b> ${fmtFull(email.date)}</p>
<p style="margin:2px 0"><b>Asunto:</b> ${email.subject}</p><br/>
${email.bodyHtml || `<pre>${email.bodyText}</pre>`}`;
    startCompose({
      subject: email.subject.startsWith('Fwd:') ? email.subject : `Fwd: ${email.subject}`,
      body: fwdBody,
    });
  };

  // ── Sync ──────────────────────────────────────────────────────────────────
  const syncImapAccountFolders = useCallback(async (account: ImapAccount, preferredFolder?: string) => {
    const foldersToSync = new Set<string>();
    foldersToSync.add(imapSystemFolderMap.INBOX || 'INBOX');
    if (imapSystemFolderMap.SENT) foldersToSync.add(imapSystemFolderMap.SENT);
    if (imapSystemFolderMap.DRAFTS) foldersToSync.add(imapSystemFolderMap.DRAFTS);
    if (preferredFolder && preferredFolder !== 'PINNED' && preferredFolder !== 'STARRED') {
      foldersToSync.add(mapFolderToImapApi(preferredFolder, imapSystemFolderMap));
    }

    for (const folder of foldersToSync) {
      await authFetch(
        `${API}/email/accounts/${account.id}/sync?folder=${encodeURIComponent(folder)}&limit=${folder === 'INBOX' ? 100 : 40}`,
        { method: 'POST' },
      ).catch(() => null);
    }
  }, [authFetch, imapSystemFolderMap]);

  // Refresco "sin que se note": la lista y el correo abierto se quedan en
  // pantalla mientras llegan los datos nuevos (solo gira el icono). Antes
  // Recargar/Sincronizar vaciaban la lista y cerraban el correo abierto.
  const refrescarSinParpadeo = useCallback(async () => {
    setBgRefreshing(true);
    try { await loadEmails(true, undefined, { silent: true, preserveSelection: true }); }
    finally { setBgRefreshing(false); }
  }, [loadEmails]);

  const handleSync = async () => {
    setSyncing(true);
    try {
      if (currentImapAccount) {
        await refreshImapFolders(currentImapAccount.id);
        await syncImapAccountFolders(currentImapAccount, selectedFolder);
        await refrescarSinParpadeo();
      } else if (gmail) {
        const { labels } = await gmail.listLabels();
        setGmailLabels((labels || []).map((label: any) => ({
          ...label,
          name: normalizeLabelName(label?.name, label?.id || 'Carpeta sin nombre'),
        })));
        const inbox = labels.find(l => l.id === 'INBOX');
        if (inbox?.messagesUnread !== undefined) setUnreadCount(inbox.messagesUnread);
        await refrescarSinParpadeo();
      }
    } catch (e: any) {
      if (!currentImapAccount) handleGmailError(e);
      setError(e.message || t("No se pudo sincronizar"));
    }
    finally { setSyncing(false); }
  };

  const hasConfiguredAccounts = !!gmail || savedGmailProfiles.length > 0 || imapAccounts.length > 0;
  const hasActiveMailbox = activeProvider !== 'none';

  // ── Vista árbol (27/11/2026) ──
  const gmailActivaId = !selectedImapAccountId && gmail && gmailProfile?.emailAddress
    ? (savedGmailProfiles.find((p) => p.email === gmailProfile.emailAddress)?.id || 'gmail-activa')
    : null;
  const cuentasArbol = useMemo<CuentaArbol[]>(() => {
    const lista: CuentaArbol[] = imapAccounts.filter((a) => a.active !== false).map((a) => ({ tipo: 'imap', id: a.id, email: a.email }));
    for (const p of savedGmailProfiles) {
      lista.push({ tipo: 'gmail', id: p.id, email: p.email, sinSesion: !(gmail && gmailProfile?.emailAddress === p.email) });
    }
    if (gmail && gmailProfile?.emailAddress && !savedGmailProfiles.some((p) => p.email === gmailProfile.emailAddress)) {
      lista.push({ tipo: 'gmail', id: 'gmail-activa', email: gmailProfile.emailAddress });
    }
    return lista;
  }, [imapAccounts, savedGmailProfiles, gmail, gmailProfile?.emailAddress]);
  // La Gmail abierta cuenta sus no leídos con las etiquetas de Google (más al día que la base).
  const noLeidosArbol = useMemo(() => {
    if (!gmailActivaId) return noLeidosCarpetas;
    const m = new Map(noLeidosCarpetas);
    const inbox = gmailLabels.find((l) => l.id === 'INBOX');
    if (inbox) m.set(`${gmailActivaId}|INBOX`, Number(inbox.messagesUnread || 0));
    return m;
  }, [noLeidosCarpetas, gmailActivaId, gmailLabels]);
  useEffect(() => {
    if (!hasActiveMailbox) return;
    void cargarNoLeidosCarpetas();
    const h = window.setInterval(() => void cargarNoLeidosCarpetas(), 60_000);
    return () => window.clearInterval(h);
  }, [hasActiveMailbox, cargarNoLeidosCarpetas]);
  // Al leer o mover correos de la carpeta abierta, los números se ponen al día.
  useEffect(() => {
    if (!hasActiveMailbox) return;
    const h = window.setTimeout(() => void cargarNoLeidosCarpetas(), 1500);
    return () => window.clearTimeout(h);
  }, [hasActiveMailbox, emails, cargarNoLeidosCarpetas]);
  // Las etiquetas de los correos que se ven en la lista.
  useEffect(() => {
    if (!emails.length) return;
    const h = window.setTimeout(() => void cargarEtiquetasAsignadas(emails.map((e) => e.id)), 150);
    return () => window.clearTimeout(h);
  }, [emails, cargarEtiquetasAsignadas]);

  const elegirEnArbol = (cuenta: CuentaArbol, carpeta: string) => {
    setSelectedEmail(null);
    setSearchQ('');
    if (cuenta.tipo === 'imap') {
      if (selectedImapAccountId !== cuenta.id) setSelectedImapAccountId(cuenta.id);
      setSelectedFolder(carpeta as FolderKey);
      return;
    }
    // Gmail: si su sesión está abierta en este navegador, se cambia sin más;
    // si no, hay que volver a conectarla (se abre en Recibidos).
    if (gmail && gmailProfile?.emailAddress === cuenta.email) {
      setSelectedImapAccountId(null);
      setSelectedFolder(carpeta as FolderKey);
      return;
    }
    const perfil = savedGmailProfiles.find((p) => p.id === cuenta.id);
    if (perfil) reconnectGoogleProfile(perfil);
  };

  // ── Render ────────────────────────────────────────────────────────────────
  // ── Solo mode: full-window email reader (opened via double-click in new tab) ──
  if (soloMode) {
    if (!selectedEmail) {
      return (
        <div className="flex items-center justify-center h-screen bg-[#f0f4f8]">
          <Spinner size="lg" />
        </div>
      );
    }
    return (
      <div className="flex flex-col bg-[#f0f4f8] overflow-hidden" style={{ height: '100vh', fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif" }}>
        <EmailReader
          email={selectedEmail}
          onReply={() => replyTo(selectedEmail)}
          onReplyAll={() => replyTo(selectedEmail, true)}
          onForward={() => forwardEmail(selectedEmail)}
          onDelete={() => deleteEmail(selectedEmail.id)}
          onStar={() => toggleStar(selectedEmail.id, selectedEmail.isStarred)}
          onBack={() => window.close()}
          onPin={() => togglePinned(selectedEmail)}
          onRestore={selectedEmail.labelIds.includes('TRASH') ? () => restoreEmail(selectedEmail) : undefined}
          onAssignLabel={(labelId) => assignEmailToLabel(selectedEmail, labelId)}
          onCreateLabel={createUserLabel}
          userLabels={gmailLabels.filter((label) => label.type === 'user')}
          bodyLoading={bodyLoadingId === selectedEmail.id}
          theme={mailTheme}
          viewerName={userName}
          viewerEmail={userEmail}
          viewerAvatar={userAvatar}
          onDownloadAttachment={(index) => downloadAttachment(selectedEmail, index)}
          onLoadAttachmentPreview={(index, ct) => loadAttachmentPreview(selectedEmail.id, index, ct)}
          expedienteOptions={organizationExpedientes}
          onLinkExpediente={(expId) => linkExpedienteToEmail(selectedEmail, expId)}
          onCreateExpediente={(descripcion) => createExpedienteAndLink(selectedEmail, descripcion)}
          linkingExpediente={linkingExpediente}
          onSaveAttachmentToExpediente={(index, expId) => saveAttachmentToExpedienteHandler(selectedEmail, index, expId)}
          savingAttachmentIndex={savingAttachmentIndex}
        />
        {compose && (
          <ComposeWindow
            data={compose}
            fromEmail={activeProvider === 'imap' ? (currentImapAccount?.email || userEmail) : (gmailProfile?.emailAddress || userEmail)}
            fromName={userName}
            gmail={activeProvider === 'gmail' ? gmail : null}
            accountId={activeProvider === 'imap' ? (currentImapAccount?.id ?? null) : null}
            getToken={tokenGetter}
            onClose={handleCloseCompose}
            onSent={handleComposeSent}
            autoOpenTemplates={false}
            autoOpenAttachments={false}
          />
        )}
      </div>
    );
  }

  return (
    // 73px = dashboard header (h-18 = 72px + 1px border-b)
    <div
      className="flex flex-col overflow-hidden erp-glow-bg"
      style={{ fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif", height: 'calc(100vh - 73px)' }}>

      {/* ── Ribbon ── */}
      <RibbonBar
        activeTab={ribbonTab}
        onTabChange={setRibbonTab}
        selectedEmail={selectedEmail}
        hasActiveMailbox={hasActiveMailbox}
        selectedFolder={selectedFolder}
        onCompose={() => startCompose()}
        onReply={() => selectedEmail && replyTo(selectedEmail, false)}
        onReplyAll={() => selectedEmail && replyTo(selectedEmail, true)}
        onForward={() => selectedEmail && forwardEmail(selectedEmail)}
        onDelete={handleRibbonDelete}
        onPrint={handleRibbonPrint}
        onSync={handleSync}
        onSearch={() => { setRibbonTab('inicio'); document.querySelector<HTMLInputElement>('input[placeholder*="uscar"]')?.focus(); }}
        onEmptyTrash={emptyTrashAction}
        onShowAccounts={() => setShowConnectModal(true)}
        onShowSignatures={() => setShowSignatures(true)}
        onShowTemplates={() => setShowTemplates(true)}
        onShowGroups={() => setShowGroups(true)}
        mailTheme={mailTheme}
        onToggleTheme={() => setMailTheme(t => t === 'dark' ? 'light' : 'dark')}
        vistaCorreo={vistaCorreo}
        onToggleVista={() => setVistaCorreo((v) => (v === 'arbol' ? 'actual' : 'arbol'))}
      />

      {/* ── Three-panel layout ── */}
      <div className="flex flex-1 min-h-0 overflow-hidden">

      {/* ── Sidebar ── */}
      <div className={`hidden lg:flex h-full ${vistaCorreo === 'arbol' ? 'w-[300px]' : 'w-[250px]'} flex-shrink-0 flex-col overflow-hidden border-r ${
        mailTheme === 'dark' ? 'border-slate-800/80' : 'border-slate-200'
      }`}>
        <div className="flex-1 min-h-0 overflow-hidden">
          {vistaCorreo === 'arbol' ? (
            <CorreoArbol
              cuentas={cuentasArbol}
              activa={selectedImapAccountId ? { tipo: 'imap', id: selectedImapAccountId } : gmailActivaId ? { tipo: 'gmail', id: gmailActivaId } : null}
              carpetaSeleccionada={selectedFolder}
              carpetasDe={carpetasDeCuenta}
              noLeidos={noLeidosArbol}
              etiquetasGmail={gmailLabels.filter((l) => l.type === 'user').map((l) => ({ id: l.id, name: l.name, unread: Number(l.messagesUnread || 0) }))}
              oscuro={mailTheme === 'dark'}
              onElegir={elegirEnArbol}
              onRedactar={() => startCompose()}
              pie={hasActiveMailbox ? (
                <SeccionEtiquetas
                  seleccionada={selectedFolder}
                  onElegir={(c) => { setSelectedFolder(c as FolderKey); setSelectedEmail(null); setSearchQ(''); }}
                  cls={mailTheme === 'dark'
                    ? { borde: 'border-white/10', titulo: 'text-slate-500', boton: 'text-slate-500 hover:text-red-300 hover:bg-white/5', activa: 'bg-red-600/25 text-white', inactiva: 'text-slate-300 hover:bg-white/5', apagado: 'text-slate-400' }
                    : { borde: 'border-slate-200', titulo: 'text-slate-500', boton: 'text-slate-400 hover:text-red-600 hover:bg-slate-100', activa: 'bg-red-50 text-red-700 ring-1 ring-red-100', inactiva: 'text-slate-700 hover:bg-slate-100', apagado: 'text-slate-500' }}
                />
              ) : null}
            />
          ) : (
          <Sidebar
            userEmail={userEmail}
            userName={userName}
            accountLoading={!(currentImapAccount && imapAccountsLoaded) && (!imapAccountsLoaded || !gmailProfilesLoaded || (Boolean(gmail) && !gmailProfile && !selectedImapAccountId))}
            userAvatar={userAvatar}
            gmailProfile={gmailProfile}
            gmailConnected={!!gmail}
            savedGmailProfiles={savedGmailProfiles}
            labels={gmailLabels}
            selectedFolder={selectedFolder}
            onSelectFolder={(f) => {
              setSelectedFolder(f);
              setSelectedEmail(null);
              setSearchQ('');
            }}
            onCompose={() => startCompose()}
            onDisconnectGmail={() => { const id = perfilGmailActivoId(); if (id) deleteSavedGmailProfile(id); else disconnectGmail(); }}
            onReconnectGoogleProfile={reconnectGoogleProfile}
            onDeleteGoogleProfile={deleteSavedGmailProfile}
            onConnectAccount={() => setShowConnectModal(true)}
            onSync={handleSync}
            syncing={syncing}
            unreadCount={unreadCount}
            draftCount={draftCount}
            pinnedCount={pinnedIds.length}
            imapAccounts={imapAccounts}
            selectedImapAccountId={selectedImapAccountId}
            imapFolders={imapFolders}
            imapSystemFolderMap={imapSystemFolderMap}
            onSelectGmail={() => {
              // Al volver a Google desde una cuenta IMAP hay que resetear la
              // carpeta -- si no, se quedaba con la que tuviera seleccionada
              // esa cuenta IMAP (una carpeta propia suya, que no existe para
              // Gmail), y la bandeja de Google se quedaba vacía en silencio.
              // Mismo criterio que onSelectImapAccount y reconnectGoogleProfile.
              setSelectedImapAccountId(null);
              setSelectedFolder('INBOX');
              setSelectedEmail(null);
            }}
            onSelectImapAccount={(accountId) => {
              setSelectedImapAccountId(accountId);
              setSelectedFolder('INBOX');
              setSelectedEmail(null);
            }}
            onCreateLabel={() => { setNewLabelName(''); setLabelModalOpen(true); }}
            onDeleteLabel={requestDeleteUserLabel}
            onCreateImapFolder={() => { setNewLabelName(''); setLabelModalOpen(true); }}
            onProbeImap={() => setProbeOpen(true)}
            onDeleteImapAccount={requestDeleteImapAccount}
            canUseMailbox={hasActiveMailbox}
            theme={mailTheme}
            noLeidosCarpetas={noLeidosCarpetas}
          />
          )}
        </div>
      </div>

      {/* ── Center + Right ── */}
      <div className="flex h-full flex-1 min-w-0 overflow-hidden">

        {/* ── Email list panel: siempre 340px en desktop, full en móvil sin email ── */}
        <div
          className={`flex h-full flex-shrink-0 flex-col overflow-hidden border-r border-slate-200 bg-white ${
            selectedEmail
              ? `hidden lg:flex ${vistaCorreo === 'arbol' ? 'lg:w-[460px] bg-slate-50' : 'lg:w-[360px]'}`
              : `flex w-full ${vistaCorreo === 'arbol' ? 'lg:w-[460px] bg-slate-50' : 'lg:w-[360px]'}`
          }`}>

          {/* Mobile top: folder name */}
          <div className="flex items-center gap-2 px-4 py-2 bg-white border-b border-slate-100 lg:hidden">
            <span className="text-sm font-semibold text-slate-700 flex-1">
              {SYSTEM_FOLDERS.find(f => f.key === selectedFolder)?.label ? t(SYSTEM_FOLDERS.find(f => f.key === selectedFolder)!.label) : esCarpetaEtiqueta(selectedFolder) ? (etiquetasCorreo.etiquetas.find((e) => `ETQ:${e.id}` === selectedFolder)?.nombre || t("Etiqueta")) : nombreCarpeta(selectedFolder)}
            </span>
            <button
              onClick={() => startCompose()}
              disabled={!hasActiveMailbox}
              className="p-2 bg-[#ab0433] text-white rounded-full">
              <Edit3 size={15} />
            </button>
          </div>

          {/* Search bar */}
          <div className="border-b border-slate-100 bg-[linear-gradient(180deg,#ffffff_0%,#f8fafc_100%)] px-4 py-3">
            <div className="flex items-center justify-between mb-2.5 px-1">
              <h2 className="text-sm font-bold text-slate-800">
                {SYSTEM_FOLDERS.find(f => f.key === selectedFolder)?.label ? t(SYSTEM_FOLDERS.find(f => f.key === selectedFolder)!.label) : esCarpetaEtiqueta(selectedFolder) ? (etiquetasCorreo.etiquetas.find((e) => `ETQ:${e.id}` === selectedFolder)?.nombre || t("Etiqueta")) : nombreCarpeta(selectedFolder)}
              </h2>
              <button
                onClick={() => void refrescarSinParpadeo()} disabled={loading || bgRefreshing || !hasActiveMailbox}
                title={t("Recargar")}
                className="text-slate-400 hover:text-slate-700 transition-colors">
                <RefreshCw size={13} className={loading || bgRefreshing ? 'animate-spin' : ''} />
              </button>
            </div>
            <form
              onSubmit={e => { e.preventDefault(); loadEmails(true); }}
              className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <Search size={12} className="text-slate-400" />
              </div>
              <input
                value={searchQ}
                onChange={e => setSearchQ(e.target.value)}
                disabled={!hasActiveMailbox}
                placeholder={t("Buscar en correos...")}
                className="block w-full pl-8 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-400 transition-all shadow-sm" />
              {searchQ && (
                <button
                  type="button"
                  onClick={() => { setSearchQ(''); loadEmails(true); }}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center">
                  <X size={12} className="text-slate-400" />
                </button>
              )}
              {!searchQ && (
                <div className="absolute inset-y-0 right-0 pr-3 flex items-center">
                  <Filter size={11} className="text-slate-400" />
                </div>
              )}
              {unreadCount > 0 && selectedFolder === 'INBOX' && (
                <span className="absolute -top-2.5 right-1 text-[10px] bg-red-100 text-red-600 px-1.5 py-0.5 rounded-md font-bold">
                  {unreadCount}
                </span>
              )}
            </form>
          </div>

          {(() => {
            const perfilGmail = !currentImapAccount && gmailProfile ? savedGmailProfiles.find((p) => p.email === gmailProfile.emailAddress) : undefined;
            const texto = currentImapAccount?.auth_error || perfilGmail?.auth_error;
            if (!texto) return null;
            return (
              <div className="mx-3 mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-[11.5px] text-red-800">
                <AlertCircle size={13} className="shrink-0 text-red-600" />
                <span className="min-w-0 flex-1 basis-[13rem] leading-snug">{t(texto)}{currentImapAccount ? ` ${t("Dominica ha dejado de intentarlo para que el proveedor no bloquee la cuenta.")}` : ''}</span>
                <button type="button"
                  onClick={() => currentImapAccount ? abrirEditarImap(currentImapAccount) : connectGoogle(gmailProfile?.emailAddress)}
                  className="ml-auto shrink-0 rounded-full bg-[#ab0433] px-3 py-1 font-semibold text-white hover:bg-[#8f022a]">
                  {currentImapAccount ? t("Actualizar contraseña") : t("Volver a conectar")}
                </button>
              </div>
            );
          })()}

          {/* Avisos de la cuenta (problemas al sincronizar, envíos que pueden
              ir a spam): una sola línea discreta que se despliega al pulsarla,
              en vez de varias cajas amarillas encima de la lista. */}
          {(() => {
            const avisos = [
              currentImapAccount?.sync_warning ? { clave: 'sync', texto: t("Problema al actualizar el correo: {aviso}", { aviso: avisoSyncCorreo(currentImapAccount.sync_warning) }), diagnosticar: true } : null,
              currentImapAccount?.envio_warning ? { clave: 'envio', texto: currentImapAccount.envio_warning, diagnosticar: false } : null,
            ].filter(Boolean) as { clave: string; texto: string; diagnosticar: boolean }[];
            if (!avisos.length) return null;
            return (
              <div className="mx-3 mb-2 rounded-lg border border-amber-200/70 bg-amber-50/70 text-[11px] text-amber-900">
                <button type="button" onClick={() => setAvisosCuentaAbiertos((v) => !v)}
                  className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left">
                  <AlertTriangle size={12} className="shrink-0 text-amber-600" />
                  <span className="min-w-0 flex-1 truncate">
                    {avisos.length === 1 ? avisos[0].texto : t("{length} avisos sobre esta cuenta", { length: avisos.length })}
                  </span>
                  <ChevronDown size={12} className={`shrink-0 transition-transform ${avisosCuentaAbiertos ? 'rotate-180' : ''}`} />
                </button>
                {avisosCuentaAbiertos && (
                  <div className="space-y-2 border-t border-amber-200/70 px-2.5 py-2">
                    {avisos.map((a) => (
                      <div key={a.clave} className="flex items-start gap-2">
                        <span className="flex-1 leading-relaxed">{a.texto}</span>
                        {a.diagnosticar && (
                          <button type="button" onClick={() => setProbeOpen(true)} className="shrink-0 font-bold underline">{t("Diagnosticar")}</button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

          {/* List */}
          <div className="modules-scrollbar flex-1 overflow-y-auto bg-white pb-2">
            {!hasConfiguredAccounts ? (
              <ConnectWizard
                onConnectGoogle={connectGoogle}
                onConnectOutlook={connectOutlook}
                googleClientId={GMAIL_CLIENT_ID}
              />
            ) : gmailExpired && !currentImapAccount ? (
              // Solo si la cuenta activa es Gmail: el aviso se queda guardado
              // (p.ej. de antes de cambiar a una cuenta IMAP) y antes tapaba
              // también la bandeja IMAP con un "Reconectar Gmail" sin sentido.
              <div className="flex flex-col items-center justify-center h-full px-6 text-center gap-4">
                <svg width={44} height={44} viewBox="0 0 24 24" className="opacity-70">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                </svg>
                <div>
                  <p className="text-sm font-semibold text-slate-700">{t("Hay que volver a conectar Gmail")}</p>
                  <p className="mt-1 text-xs text-slate-500">{t("Google ya no da permiso a Dominica para leer esta cuenta (se retiró el acceso o cambió la contraseña). Vuelve a conectarla para seguir viendo tus correos.")}</p>
                </div>
                <button
                  onClick={() => connectGoogle()}
                  className="inline-flex items-center gap-2 rounded-full bg-[#ab0433] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#8f022a]">
                  <LogIn size={15} />{" "}{t("Reconectar Gmail")}</button>
              </div>
            ) : !hasActiveMailbox ? (
              <MailboxLockedState
                hasConfiguredAccounts={hasConfiguredAccounts}
                onConnectAccount={() => setShowConnectModal(true)}
              />
            ) : loading && emails.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 gap-3">
                <Spinner size="lg" />
                <span className="text-sm text-slate-500">{t("Cargando mensajes...")}</span>
              </div>
            ) : error ? (
              <div className="flex flex-col items-center justify-center py-16 px-6 text-center">
                <AlertCircle size={32} className="peligro text-red-500 mb-3" />
                <p className="text-sm text-rose-600 mb-4">{error}</p>
                {!gmail && (
                  <button
                    onClick={() => connectGoogle()}
                    className="flex items-center gap-2 text-sm text-red-600 hover:text-red-700 font-medium bg-red-50 border border-red-200 px-4 py-2 rounded-full">
                    <LogIn size={15} />{" "}{t("Reconectar Gmail")}</button>
                )}
              </div>
            ) : emails.length === 0 ? (
              <EmptyState folder={selectedFolder} />
            ) : (
              <>
                {pendingNewEmails.length > 0 && (
                  <div className="sticky top-0 z-10 mx-2 mt-1.5 mb-1">
                    <div className="flex items-center gap-2 rounded-xl bg-blue-600 pl-3 pr-2 py-2 shadow-lg shadow-blue-200 border border-blue-500">
                      <span className="relative flex-shrink-0">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-50" />
                        <Mail size={13} className="relative text-white" />
                      </span>
                      <button
                        className="flex-1 text-left text-[12.5px] font-semibold text-white hover:underline"
                        onClick={() => {
                          setEmails(prev => {
                            const existingIds = new Set(prev.map(e => e.id));
                            const toAdd = pendingNewEmails.filter(e => !existingIds.has(e.id));
                            return [...toAdd, ...prev];
                          });
                          setPendingNewEmails([]);
                        }}
                      >
                        {pendingNewEmails.length === 1
                          ? t("1 mensaje nuevo — mostrar")
                          : t("{length} mensajes nuevos — mostrar", { length: pendingNewEmails.length })}
                      </button>
                      <button
                        className="p-1 rounded-lg hover:bg-blue-700 text-blue-200 hover:text-white transition-colors flex-shrink-0"
                        onClick={() => setPendingNewEmails([])}
                        aria-label={t("Descartar")}
                      >
                        <X size={13} />
                      </button>
                    </div>
                  </div>
                )}
                {emails.map(email => (
                  <EmailItem
                    key={email.id}
                    email={email}
                    selected={selectedEmail?.id === email.id}
                    onClick={() => openEmail(email)}
                    onHover={() => precargarCorreo(email)}
                    onDoubleClick={() => { void openEmail(email); setFullscreenEmail(email); }}
                    onStar={e => toggleStar(email.id, email.isStarred, e)}
                    sentFolder={selectedFolder === 'SENT'}
                    compacta={vistaCorreo === 'arbol'}
                  />
                ))}
                {nextPageToken && (
                  <div className="py-4 flex justify-center border-t border-slate-100">
                    <button
                      onClick={() => loadEmails(false, nextPageToken)}
                      disabled={loading || !hasActiveMailbox}
                      className="text-sm text-red-600 hover:text-red-700 font-medium flex items-center gap-1.5 px-4 py-2 rounded-full hover:bg-red-50 transition-colors">
                      {loading
                        ? <Loader2 size={14} className="animate-spin" />
                        : <ChevronDown size={14} />}{t("Cargar más mensajes")}</button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* ── Email reader panel: siempre visible en desktop (flex-1), móvil solo si hay email ── */}
        <div className={`flex-1 min-w-0 h-full flex-col overflow-hidden bg-white ${
          selectedEmail ? 'flex' : 'hidden lg:flex'
        }`}>
          {selectedEmail && hasActiveMailbox ? (
            <EmailReader
              email={selectedEmail}
              onReply={() => replyTo(selectedEmail)}
              onReplyAll={() => replyTo(selectedEmail, true)}
              onForward={() => forwardEmail(selectedEmail)}
              onDelete={() => deleteEmail(selectedEmail.id)}
              onStar={() => toggleStar(selectedEmail.id, selectedEmail.isStarred)}
              onBack={() => setSelectedEmail(null)}
              onPin={() => togglePinned(selectedEmail)}
              onRestore={selectedEmail.labelIds.includes('TRASH') ? () => restoreEmail(selectedEmail) : undefined}
              onAssignLabel={(labelId) => assignEmailToLabel(selectedEmail, labelId)}
              onCreateLabel={createUserLabel}
              userLabels={gmailLabels.filter((label) => label.type === 'user')}
              bodyLoading={bodyLoadingId === selectedEmail.id}
              theme={mailTheme}
              viewerName={userName}
              viewerEmail={userEmail}
              viewerAvatar={userAvatar}
              onDownloadAttachment={(index) => downloadAttachment(selectedEmail, index)}
          onLoadAttachmentPreview={(index, ct) => loadAttachmentPreview(selectedEmail.id, index, ct)}
              expedienteOptions={organizationExpedientes}
              onLinkExpediente={(expId) => linkExpedienteToEmail(selectedEmail, expId)}
              onCreateExpediente={(descripcion) => createExpedienteAndLink(selectedEmail, descripcion)}
              linkingExpediente={linkingExpediente}
              onSaveAttachmentToExpediente={(index, expId) => saveAttachmentToExpedienteHandler(selectedEmail, index, expId)}
              savingAttachmentIndex={savingAttachmentIndex}
            />
          ) : hasActiveMailbox ? (
            <div className="flex flex-col items-center justify-center h-full select-none">
              <div className="w-16 h-16 bg-slate-100 rounded-2xl flex items-center justify-center mb-4">
                <MailOpen size={30} className="text-slate-300" />
              </div>
              <p className="text-slate-400 text-sm font-medium">{t("Selecciona un mensaje para leerlo")}</p>
            </div>
          ) : (
            <MailboxLockedState
              hasConfiguredAccounts={hasConfiguredAccounts}
              onConnectAccount={() => setShowConnectModal(true)}
            />
          )}
        </div>
      </div>

      {/* ── Fullscreen Email Viewer ── */}
      {fullscreenEmail && (
        <div className="fixed inset-0 z-50 bg-white flex flex-col">
          <div className="flex items-center justify-between px-4 py-2 border-b border-gray-200 bg-gray-50 flex-shrink-0">
            <span className="text-sm text-gray-500 truncate max-w-[calc(100%-3rem)]">{fullscreenEmail.subject}</span>
            <button
              onClick={() => setFullscreenEmail(null)}
              className="p-1.5 rounded hover:bg-gray-200 transition-colors text-gray-500 hover:text-gray-800 flex-shrink-0"
              title={t("Cerrar pantalla completa")}>
              <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
          <div className="flex-1 overflow-auto">
            <EmailReader
              email={fullscreenEmail}
              onReply={() => { replyTo(fullscreenEmail); setFullscreenEmail(null); }}
              onReplyAll={() => { replyTo(fullscreenEmail, true); setFullscreenEmail(null); }}
              onForward={() => { forwardEmail(fullscreenEmail); setFullscreenEmail(null); }}
              onDelete={() => { deleteEmail(fullscreenEmail.id); setFullscreenEmail(null); }}
              onStar={() => toggleStar(fullscreenEmail.id, fullscreenEmail.isStarred)}
              onBack={() => setFullscreenEmail(null)}
              onPin={() => togglePinned(fullscreenEmail)}
              onRestore={fullscreenEmail.labelIds.includes('TRASH') ? () => restoreEmail(fullscreenEmail) : undefined}
              onAssignLabel={(labelId) => assignEmailToLabel(fullscreenEmail, labelId)}
              onCreateLabel={createUserLabel}
              userLabels={gmailLabels.filter((label) => label.type === 'user')}
              theme={mailTheme}
              viewerName={userName}
              viewerEmail={userEmail}
              viewerAvatar={userAvatar}
              onDownloadAttachment={(index) => downloadAttachment(fullscreenEmail, index)}
              onLoadAttachmentPreview={(index, ct) => loadAttachmentPreview(fullscreenEmail.id, index, ct)}
              expedienteOptions={organizationExpedientes}
              onLinkExpediente={(expId) => linkExpedienteToEmail(fullscreenEmail, expId)}
              onCreateExpediente={(descripcion) => createExpedienteAndLink(fullscreenEmail, descripcion)}
              linkingExpediente={linkingExpediente}
              onSaveAttachmentToExpediente={(index, expId) => saveAttachmentToExpedienteHandler(fullscreenEmail, index, expId)}
              savingAttachmentIndex={savingAttachmentIndex}
            />
          </div>
        </div>
      )}

      {/* ── Compose Window ── */}
      {compose && (
        <ComposeWindow
          data={compose}
          fromEmail={
            activeProvider === 'imap'
              ? (currentImapAccount?.email || userEmail)
              : (gmailProfile?.emailAddress || userEmail)
          }
          fromName={userName}
          gmail={activeProvider === 'gmail' ? gmail : null}
          accountId={activeProvider === 'imap' ? (currentImapAccount?.id ?? null) : null}
          getToken={tokenGetter}
          onClose={handleCloseCompose}
          onSent={handleComposeSent}
          autoOpenTemplates={pendingOpenTemplates}
          autoOpenAttachments={pendingOpenAttachments}
        />
      )}

      {probeOpen && currentImapAccount && (
        <MailboxProbeModal
          accountId={currentImapAccount.id}
          accountEmail={currentImapAccount.email}
          onClose={() => setProbeOpen(false)}
          onRepaired={() => {
            void refreshImapFolders(currentImapAccount.id);
            void refreshImapAccounts();
            triggerRefreshRef.current?.();
          }}
        />
      )}

      {labelModalOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-transparent p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!normalizedLabelName || creatingLabel) return;
              void createFolderForCurrentProvider(normalizedLabelName);
            }}
            className="w-full max-w-md rounded-[30px] border border-slate-200 bg-white shadow-[0_40px_80px_rgba(15,23,42,0.22)] overflow-hidden">
            <div className="px-6 pt-6 pb-5 bg-gradient-to-br from-white via-white to-red-50/50 border-b border-slate-100">
              <div className="flex items-start gap-4">
                <div className="h-14 w-14 rounded-[20px] bg-red-50 text-[#ab0433] flex items-center justify-center shadow-inner shadow-red-100">
                  <FolderPlus size={24} />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-xl font-semibold text-slate-900">
                    {currentImapAccount ? t("Crear carpeta IMAP") : t("Crear carpeta personalizada")}
                  </h3>
                  <p className="text-sm text-slate-500 mt-1">
                    {currentImapAccount
                      ? t("Organiza mejor la cuenta {email} con una carpeta propia.", { email: currentImapAccount.email })
                      : t("Organiza tus correos con una carpeta propia dentro de Gmail y del ERP.")}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setLabelModalOpen(false)}
                  aria-label={t("Cerrar")}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-700"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="px-6 py-6 space-y-5">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">{t("Nombre de la carpeta")}</label>
                <input
                  autoFocus
                  value={newLabelName}
                  onChange={(e) => setNewLabelName(e.target.value)}
                  placeholder={t("Ej. Clientes VIP, Juicios, Pendientes...")}
                  className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm text-slate-800 outline-none focus:ring-4 focus:ring-red-500/10 focus:border-red-200"
                />
                <p className="mt-2 text-xs text-slate-500">{t("Usa un nombre claro y corto. Luego podrás guardar correos directamente dentro de esta carpeta.")}</p>
              </div>
            </div>

            <div className="px-6 pb-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  if (newLabelName.trim()) {
                    setNewLabelName('');
                    return;
                  }
                  setLabelModalOpen(false);
                }}
                className="px-5 py-2.5 rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200 transition-colors">{t("Borrar")}</button>
              <button
                type="submit"
                disabled={!normalizedLabelName || creatingLabel}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#ab0433] text-white hover:bg-[#8f022a] transition-colors disabled:opacity-60">
                {creatingLabel ? <Loader2 size={16} className="animate-spin" /> : <FolderPlus size={16} />}{t("Crear")}</button>
            </div>
          </form>
        </div>
      )}

      {pendingDeleteLabel && (
        <div className="fixed inset-0 z-[71] flex items-center justify-center bg-transparent p-4">
          <div className="w-full max-w-md rounded-[28px] border border-slate-200 bg-white shadow-[0_40px_80px_rgba(15,23,42,0.22)] overflow-hidden">
            <div className="px-6 pt-6 pb-4 bg-gradient-to-br from-white via-white to-red-50/40 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="h-12 w-12 rounded-2xl bg-red-50 text-[#ab0433] flex items-center justify-center">
                  <Trash2 size={20} />
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-slate-900">{t("Borrar carpeta")}</h3>
                  <p className="text-sm text-slate-500">{t("Confirma si quieres eliminar esta carpeta.")}</p>
                </div>
              </div>
            </div>

            <div className="px-6 py-5">
              <div className="rounded-2xl border border-red-100 bg-red-50 px-4 py-3">
                <p className="text-sm text-slate-700">{t("¿Quieres borrar la carpeta")}{" "}<span className="font-semibold text-[#ab0433]">{pendingDeleteLabel.name}</span>?
                </p>
              </div>
            </div>

            <div className="px-6 pb-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setPendingDeleteLabel(null)}
                className="px-5 py-2.5 rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200 transition-colors">{t("Cancelar")}</button>
              <button
                type="button"
                disabled={deletingLabel}
                onClick={() => void deleteUserLabel()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#ab0433] text-white hover:bg-[#8f022a] transition-colors disabled:opacity-60">
                {deletingLabel ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}{t("Borrar")}</button>
            </div>
          </div>
        </div>
      )}

      {pendingDeleteAccount && (
        <div className="fixed inset-0 z-[71] flex items-center justify-center bg-transparent p-4">
          <div className="w-full max-w-md rounded-[28px] border border-slate-200 bg-white shadow-[0_40px_80px_rgba(15,23,42,0.22)] overflow-hidden">
            <div className="px-6 pt-6 pb-4 bg-gradient-to-br from-white via-white to-red-50/40 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="h-12 w-12 rounded-2xl bg-red-50 text-[#ab0433] flex items-center justify-center">
                  <Trash2 size={20} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-lg font-semibold text-slate-900">{t("Desconectar cuenta de correo")}</h3>
                  <p className="text-sm text-slate-500">{t("Dominica dejará de leer y enviar con esta cuenta.")}</p>
                </div>
              </div>
            </div>

            <div className="px-6 py-5 space-y-3">
              <div className="rounded-2xl border border-red-100 bg-red-50 px-4 py-3">
                <p className="text-sm text-slate-700 break-words">{t("¿Desconectar")}{" "}<span className="font-semibold text-[#ab0433]">{pendingDeleteAccount.name}</span>?
                </p>
                <p className="mt-1 text-xs text-slate-500 break-all">{pendingDeleteAccount.email}{pendingDeleteAccount.tipo === 'gmail' ? ` · ${t("Gmail")}` : ''}</p>
              </div>
              {!pendingDeleteAccount.impacto ? (
                <p className="flex items-center gap-2 text-xs text-slate-500"><Loader2 size={12} className="animate-spin" />{t("Comprobando qué correos están vinculados…")}</p>
              ) : (
                <ul className="space-y-1.5 text-xs text-slate-600">
                  <li className="flex gap-2"><CheckCircle2 size={13} className="mt-px shrink-0 text-emerald-600" />
                    <span>{pendingDeleteAccount.impacto.vinculados > 0
                      ? t("Se conservan los {n} correos vinculados a expedientes, clientes o vistas, con su texto.", { n: pendingDeleteAccount.impacto.vinculados })
                      : t("No hay correos vinculados a expedientes ni a clientes.")}</span></li>
                  <li className="flex gap-2"><Trash2 size={13} className="mt-px shrink-0 text-slate-400" />
                    <span>{t("Se quita de Dominica la copia del resto ({n} correos). En el servidor de correo no se borra nada.", { n: Math.max(0, pendingDeleteAccount.impacto.total - pendingDeleteAccount.impacto.vinculados) })}</span></li>
                  {pendingDeleteAccount.tipo === 'gmail' && (
                    <li className="flex gap-2"><Shield size={13} className="mt-px shrink-0 text-slate-400" />
                      <span>{t("Se retira el permiso que diste a Dominica en tu cuenta de Google.")}</span></li>
                  )}
                  {pendingDeleteAccount.impacto.usadaEnVistas && (
                    <li className="flex gap-2 font-medium text-amber-700"><AlertTriangle size={13} className="mt-px shrink-0" />
                      <span>{t("Es el buzón que vigila la automatización de vistas: dejará de revisarse hasta que elijas otro.")}</span></li>
                  )}
                </ul>
              )}
            </div>

            <div className="px-6 pb-6 flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setPendingDeleteAccount(null)}
                disabled={pendingDeleteAccount.borrando}
                className="px-5 py-2.5 rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200 transition-colors disabled:opacity-50">{t("Cancelar")}</button>
              <button
                type="button"
                onClick={() => void deleteImapAccount()}
                disabled={pendingDeleteAccount.borrando || !pendingDeleteAccount.impacto}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#ab0433] text-white hover:bg-[#8f022a] transition-colors disabled:opacity-60">
                {pendingDeleteAccount.borrando ? <Loader2 size={16} className="animate-spin" /> : <LogIn size={16} className="rotate-180" />}
                {pendingDeleteAccount.borrando ? t("Desconectando…") : t("Desconectar")}</button>
            </div>
          </div>
        </div>
      )}

      </div>{/* end three-panel layout */}

      {/* ── Signatures Panel ── */}
      {showSignatures && <SignaturesPanel onClose={() => setShowSignatures(false)} getToken={getToken}/>}

      {/* ── Templates Panel ── */}
      {showTemplates && <TemplatesPanel onClose={() => setShowTemplates(false)} getToken={getToken}/>}

      {/* ── Recipient Groups Panel ── */}
      {showGroups && <RecipientGroupsPanel onClose={() => setShowGroups(false)} getToken={getToken}/>}

      {/* ── Connect Account Modal ── */}
      {showConnectModal && (
        <ConnectAccountModal
          savedGmailProfiles={savedGmailProfiles}
          imapAccounts={imapAccounts}
          onConnectNewGmail={() => { setShowConnectModal(false); connectGoogle(); }}
          onReconnectProfile={(profile) => { setShowConnectModal(false); reconnectGoogleProfile(profile); }}
          onAddImap={() => { setShowConnectModal(false); setEditImapId(undefined); setImapPreset(null); setShowImapForm(true); }}
          onEditImap={(acc) => {
            setShowConnectModal(false);
            abrirEditarImap(acc);
          }}
          onDeleteImap={(id) => { setShowConnectModal(false); requestDeleteImapAccount(id); }}
          onClose={() => setShowConnectModal(false)}
        />
      )}

      {/* ── IMAP form ── */}
      {showImapForm && (
        <ImapForm
          onClose={() => { setShowImapForm(false); setImapPreset(null); setEditImapId(undefined); }}
          onSaved={async (savedAccount) => {
            setError('');
            setImapAccounts((prev) => {
              const withoutCurrent = prev.filter((account) => account.id !== savedAccount.id);
              return [...withoutCurrent, savedAccount];
            });

            if (editImapId) {
              // Editing an existing account — just close, no need to re-sync
              setShowImapForm(false);
              setImapPreset(null);
              setEditImapId(undefined);
              return;
            }

            // New account — select it and run initial sync
            setSelectedImapAccountId(savedAccount.id);
            setSelectedFolder('INBOX');

            setSyncing(true);
            try {
              await refreshImapFolders(savedAccount.id);
              await syncImapAccountFolders(savedAccount, 'INBOX');
              const accountsResponse = await authFetch(`${API}/email/accounts`);
              const accountsPayload = await accountsResponse.json().catch(() => null);
              if (accountsResponse.ok && accountsPayload?.success) {
                setImapAccounts(accountsPayload.data || []);
              }
              setSelectedEmail(null);
              setShowImapForm(false);
              setImapPreset(null);
              setEditImapId(undefined);
            } catch (e: any) {
              setError(t("La cuenta se guardó, pero la primera sincronización falló: {v}", { v: e.message || 'error desconocido' }));
            }
            finally { setSyncing(false); }
          }}
          getToken={tokenGetter}
          defaultEmail={userEmail}
          preset={imapPreset}
          editAccountId={editImapId}
          defaultName={userName}
        />
      )}
    </div>
  );
}
