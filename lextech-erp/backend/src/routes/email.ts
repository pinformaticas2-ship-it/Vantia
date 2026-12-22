import { Router, Request, Response } from 'express';
import { requireAuth } from '../middleware/auth';
import { requireModulePermission } from '../middleware/requireModulePermission';
import { costlyActionLimiter } from '../middleware/rateLimits';
import { verifyToken } from '@clerk/backend';
import { addSSEClient } from '../utils/emailSSE';
import { idiomasDestinatarios, traducirTexto } from '../controllers/idiomaController';
import {
  getAccounts,
  getOAuthProfiles,
  upsertOAuthProfile,
  deleteOAuthProfile,
  exchangeGoogleAuthCode,
  createAccount,
  updateAccount,
  deleteAccount,
  getAccountFolders,
  createAccountFolder,
  syncAccount,
  syncGmailProfile,
  getMessages,
  getMessage,
  markRead,
  toggleStar,
  deleteMessage,
  sendMail,
  saveDraft,
  getDrafts,
  getStats, getFolderCounts,
  getRecipientSuggestions,
  logGmailSent,
  linkEmailToExpediente,
  emptyTrash,
  probeAccount,
  getAccountProbe,
  getMessageBodyFromEngine,
  downloadMessageAttachment,
  saveAttachmentToExpediente,
  renovarTokenGmail,
  impactoQuitarCuenta,
  autoconfigCorreo,
} from '../controllers/emailController';
import {
  listarEtiquetas, crearEtiqueta, editarEtiqueta, borrarEtiqueta, etiquetasDeCorreos, ponerEtiquetasCorreo,
} from '../controllers/correoEtiquetasController';

const router = Router();

// ── SSE: real-time email notifications (auth via ?token= since EventSource can't send headers) ──
router.get('/events', async (req: Request, res: Response) => {
  const token = req.query.token as string;
  if (!token) { res.status(401).json({ error: 'Unauthorized' }); return; }

  try {
    const payload = await verifyToken(token, { secretKey: process.env.CLERK_SECRET_KEY! });
    const userId = payload.sub;

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    res.write('data: {"type":"connected"}\n\n');

    const cleanup = addSSEClient(userId, res);
    const keepAlive = setInterval(() => { try { res.write('data: {"type":"ping"}\n\n'); } catch { /**/ } }, 25_000);

    // res (no req): 'close' de req puede saltar al terminar de leer la
    // petición, no cuando el navegador se desconecta.
    res.on('close', () => { cleanup(); clearInterval(keepAlive); });
  } catch {
    if (!res.headersSent) res.status(401).json({ error: 'Invalid token' });
  }
});

router.use(requireAuth);
router.use(requireModulePermission('correo'));

// ── Correo bilingüe: idioma preferido de los destinatarios y traducción ──
router.get('/idiomas-destinatarios', idiomasDestinatarios);
router.post('/traducir', costlyActionLimiter, traducirTexto);

// ── Cuentas ──────────────────────────────────────────────────────────────────
router.get('/accounts',           getAccounts);
router.get('/profiles',           getOAuthProfiles);
router.post('/profiles',          upsertOAuthProfile);
router.delete('/profiles/:id',    deleteOAuthProfile);
router.post('/profiles/google/exchange-code', exchangeGoogleAuthCode);
router.post('/profiles/:id/token', renovarTokenGmail);
router.get('/profiles/:id/impacto', impactoQuitarCuenta);
router.get('/accounts/:id/impacto', impactoQuitarCuenta);
router.post('/autoconfig',        costlyActionLimiter, autoconfigCorreo);
router.post('/accounts',          createAccount);
router.put('/accounts/:id',       updateAccount);
router.delete('/accounts/:id',    deleteAccount);
router.get('/accounts/:id/folders', getAccountFolders);
router.post('/accounts/:id/folders', createAccountFolder);
router.post('/accounts/:id/sync', syncAccount);
router.get('/accounts/:id/probe',  getAccountProbe);
router.post('/accounts/:id/probe', costlyActionLimiter, probeAccount);
router.post('/gmail/profiles/:profileId/sync', syncGmailProfile);

// ── Mensajes ─────────────────────────────────────────────────────────────────
router.get('/messages',           getMessages);
router.get('/messages/:id',       getMessage);
router.patch('/messages/:id/read',   markRead);
router.patch('/messages/:id/star',   toggleStar);
router.delete('/messages/:id',    deleteMessage);
router.get('/contacts/suggestions', getRecipientSuggestions);

// ── Envío y borradores ───────────────────────────────────────────────────────
router.post('/send',              costlyActionLimiter, sendMail);
router.post('/gmail/log-sent',    logGmailSent);
router.post('/drafts',            saveDraft);
router.get('/drafts',             getDrafts);

// ── Stats ────────────────────────────────────────────────────────────────────
router.get('/stats',              getStats);
router.get('/folder-counts',      getFolderCounts);
// Etiquetas de Dominica (27/11/2026), iguales para Gmail e IMAP.
router.get('/etiquetas',                    listarEtiquetas);
router.get('/etiquetas/asignadas',          etiquetasDeCorreos);
router.post('/etiquetas',                   crearEtiqueta);
router.patch('/etiquetas/:id',              editarEtiqueta);
router.delete('/etiquetas/:id',             borrarEtiqueta);
router.put('/etiquetas/correo/:emailId',    ponerEtiquetasCorreo);

// ── Papelera ──────────────────────────────────────────────────────────────────
router.delete('/trash',           emptyTrash);

// ── Asociar email a expediente ───────────────────────────────────────────────
router.patch('/messages/:id/link', linkEmailToExpediente);

// ── EmailEngine: body cache (fallback, normalmente sin usar) ─────────────────
router.get('/messages/:id/body',                        getMessageBodyFromEngine);
// ── Adjuntos: descarga real (IMAP/Gmail), con fallback a EmailEngine si aplica ──
router.get('/messages/:id/attachments/:attachmentId',   downloadMessageAttachment);
// ── Adjuntos: guardar directamente en los documentos de un expediente ────────
router.post('/messages/:id/attachments/:attachmentId/save-to-expediente', saveAttachmentToExpediente);

export default router;
