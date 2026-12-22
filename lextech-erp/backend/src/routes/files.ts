import express, { Router } from 'express';
import pool from '../config/database';
import multer from 'multer';
import path from 'path';
import crypto from 'crypto';
import fs from 'fs';
const uuidv4 = () => crypto.randomUUID();
import { requireAuth } from '../middleware/auth';
import { requireFilesPermission } from '../middleware/requireFilesPermission';
import { emitirDavCliente } from '../services/officeDav';
import { editarPdfCliente } from '../services/pdfEditor';
import { listFiles, uploadFiles, downloadFile, deleteFile, UPLOADS_ROOT, listTemplates, downloadTemplate, downloadMergedTemplate, downloadBlank, createBlankDocument, updateFileMetadata, openFileLocally, previewDocxAsHtml, previewExcelAsHtml, previewTemplateAsHtml, testPreviewImages, previewWordAsPdf, previewTemplateAsPdf, createTempToken, downloadByToken, launchWithOffice, officeBridgePage, syncClientFileByToken } from '../controllers/filesController';
import { getFileAsPdf, runPdfTool } from '../controllers/pdfToolController';
import { traducirArchivo } from '../controllers/traduccionesController';
import { costlyActionLimiter } from '../middleware/rateLimits';
import { camposPlantilla, generarPlantilla, rellenarConIA } from '../controllers/plantillasController';
import { onlyofficeStatus, getEditorConfig, editorCallback } from '../controllers/onlyofficeController';
const router = Router();
const rawBinary = express.raw({ type: 'application/octet-stream', limit: '100mb' });

// Multer: guarda en uploads/clients/:clientId/ con nombre único
const storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const clientId = req.params.clientId;
    const dir = path.join(UPLOADS_ROOT, clientId);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${uuidv4()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB max por archivo
});

// ── Token temporal de descarga (sin auth, para apps nativas) ────
router.get('/dl/:token/launch',       launchWithOffice);
router.get('/dl/:token/bridge',       officeBridgePage);
router.get('/dl/:token',              downloadByToken);
router.put('/dl/:token/sync',         rawBinary, syncClientFileByToken);

// ── Editor ONLYOFFICE (controllers/onlyofficeController.ts) ──────
// El callback lo llama el Document Server: se autentica con su JWT, no con Clerk.
router.post('/onlyoffice/callback/:clientId/:fileId', editorCallback);
router.get('/onlyoffice/status',      requireAuth, onlyofficeStatus);

// ── Rutas de plantillas (ANTES de las rutas dinámicas) ──────────
router.get('/templates',              requireAuth, listTemplates);
router.get('/templates/preview-pdf',  requireAuth, previewTemplateAsPdf);
router.get('/templates/preview',      requireAuth, previewTemplateAsHtml);
router.get('/templates/download',     requireAuth, downloadTemplate);
router.get('/templates/merge',        requireAuth, downloadMergedTemplate);
router.get('/templates/campos',       requireAuth, camposPlantilla);
router.post('/templates/generar',     requireAuth, express.json({ limit: '1mb' }), generarPlantilla);
router.post('/templates/ia',          requireAuth, costlyActionLimiter, express.json({ limit: '1mb' }), rellenarConIA);
router.get('/templates/blank.docx',   requireAuth, downloadBlank);
router.get('/test-preview',           requireAuth, testPreviewImages);

// ── Rutas de archivos del cliente / expediente ───────────────
// requireFilesPermission: comprueba que la entidad (:clientId puede ser un
// cliente O un expediente) es de la organización activa y que quien pide
// tiene permiso en el módulo correspondiente ('clientes' o 'expedientes').
// Antes, estas rutas solo tenían requireAuth -- cualquiera podía listar/
// subir/descargar/borrar archivos de cualquier cliente o expediente de
// cualquier organización con solo saber el id.
const filesGate = [requireAuth, requireFilesPermission];

// Aislamiento (09/12/2026): un archivo solo se toca a través de SU cliente o
// expediente. filesGate comprueba que el :clientId es del despacho; esto, que
// el :fileId es de ese :clientId. Antes, con el id de un archivo de otro
// despacho y un cliente propio se podía pedir su enlace temporal y descargarlo.
router.param('fileId', async (req, res, next, fileId) => {
  const clientId = (req.params as any).clientId;
  if (!clientId) return next();
  try {
    const { rows } = await pool.query('SELECT 1 FROM client_files WHERE id::text = $1 AND client_id::text = $2 LIMIT 1', [String(fileId), String(clientId)]);
    if (!rows.length) return res.status(404).json({ success: false, error: 'Archivo no encontrado.' });
    next();
  } catch (e) { next(e); }
});

router.post('/:clientId/create-blank',              ...filesGate, createBlankDocument);
// Herramienta PDF: fusionar y retocar páginas (controllers/pdfToolController.ts)
router.post('/:clientId/pdf-tool',                  ...filesGate, runPdfTool);
// Traducir un documento (Word, PDF, escaneado): trabajo en segundo plano, el
// resultado se adjunta junto al original. Estado en GET /api/traducciones/:id.
router.post('/:clientId/:fileId/traducir',        ...filesGate, costlyActionLimiter, express.json({ limit: '10kb' }), traducirArchivo);
router.get('/:clientId/:fileId/as-pdf',             ...filesGate, getFileAsPdf);
router.get('/:clientId/:fileId/onlyoffice',         ...filesGate, getEditorConfig);
router.get('/:clientId',                            ...filesGate, listFiles);
router.post('/:clientId',                           ...filesGate, upload.array('files', 50), uploadFiles);
router.put('/:clientId/:fileId',                    ...filesGate, updateFileMetadata);
router.post('/:clientId/:fileId/open-local',        ...filesGate, openFileLocally);
router.get('/:clientId/:fileId/preview-pdf',        ...filesGate, previewWordAsPdf);
router.get('/:clientId/:fileId/preview-html',       ...filesGate, previewDocxAsHtml);
router.get('/:clientId/:fileId/preview-excel',      ...filesGate, previewExcelAsHtml);
router.get('/:clientId/:fileId/download',           ...filesGate, downloadFile);
router.post('/:clientId/:fileId/temp-token',        ...filesGate, createTempToken);
// Abrir en Word/Excel/PowerPoint de escritorio sin instalar nada (WebDAV, services/officeDav).
router.post('/:clientId/:fileId/office',            ...filesGate, emitirDavCliente);
// Editor de PDF dentro de Dominica (services/pdfEditor).
router.post('/:clientId/:fileId/pdf-editar',        ...filesGate, editarPdfCliente);
router.delete('/:clientId/:fileId',                 ...filesGate, deleteFile);

export default router;
