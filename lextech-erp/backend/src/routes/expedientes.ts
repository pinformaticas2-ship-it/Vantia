import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import {
  getExpedientes,
  getStats,
  getContrarioSuggestions,
  getImportHistory,
  getImportBatchDetail,
  getExpediente,
  getRelatedExpedientes,
  addRelatedExpediente,
  removeRelatedExpediente,
  createImportBatch,
  createExpediente,
  updateImportBatch,
  updateExpediente,
  linkExpedienteCliente,
  deleteExpediente,
  getExpedienteHistorial,
  getCounterConfig,
  getCounterConfigYear,
  setCounterConfig,
  verContrarios,
  guardarListaContrarios,
  verIndicadoresLista,
  listarVistasGuardadas,
  crearVistaGuardada,
  borrarVistaGuardada,
  verProfesionalesExpediente,
  verCronologia,
} from '../controllers/expedientesController';
import {
  listNotificaciones,
  listNotificacionesPendientes,
  createNotificacion,
  updateNotificacion,
  deleteNotificacion,
} from '../controllers/notificacionesController';
import {
  listApuntes,
  createApunte,
  updateApunte,
  deleteApunte,
} from '../controllers/apuntesController';
import { getEmailsByExpediente } from '../controllers/emailController';
import { getConversacionesExpediente } from '../controllers/chatController';
import noteRoutes from './noteRoutes';
import { getDosierClaude, descargarDosierClaude } from '../controllers/dosierClaudeController';
import { listarClientesVinculados, vincularCliente, desvincularCliente } from '../controllers/correosAdjuntosController';
import { requireModulePermission } from '../middleware/requireModulePermission';
import multer from 'multer';
import { calcularPlazo, verConfigPlazos, guardarConfigPlazos } from '../controllers/notificacionesController';
import {
  verEtapas, guardarEtapasYPlantillas, patchEtapa, patchRuta, verRutas, crearRutaCtrl, actualizarRutaCtrl, archivarRutaCtrl, verAsignacionCtrl, guardarAsignacionCtrl, aplicarAsignacionCtrl, sugerencias, verConflicto, verEconomico, verResumen,
  antesDeCerrar, verCorreosJuzgado, leerNotificacion,
} from '../controllers/expedienteFlujoController';
import { crearFirma, listarFirmas, anularFirma } from '../controllers/firmasController';
import {
  personasEfectivo, guardarPlantillaEfectivo, listarRecibosEfectivo, crearReciboEfectivo, pdfReciboEfectivo, anularReciboEfectivo,
} from '../controllers/efectivoController';

import { expedienteDelDespacho } from '../middleware/expedienteDelDespacho';
const leerUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });


const router = Router();
router.use(requireModulePermission('expedientes'));

router.get('/stats',  requireAuth, getStats);
router.get('/contrarios', requireAuth, getContrarioSuggestions);
router.get('/indicadores', requireAuth, verIndicadoresLista);
router.get('/vistas-guardadas', requireAuth, listarVistasGuardadas);
router.post('/vistas-guardadas', requireAuth, crearVistaGuardada);
router.delete('/vistas-guardadas/:vistaId', requireAuth, borrarVistaGuardada);
router.get('/counter-config',        requireAuth, getCounterConfig);
router.get('/counter-config/:anio',  requireAuth, getCounterConfigYear);
router.post('/counter-config',       requireAuth, setCounterConfig);
router.get('/imports', requireAuth, getImportHistory);
router.get('/imports/:id', requireAuth, getImportBatchDetail);
router.get('/notificaciones/pendientes', requireAuth, listNotificacionesPendientes);
router.get('/plazos/calcular', requireAuth, calcularPlazo);
router.get('/plazos/config',   requireAuth, verConfigPlazos);
router.put('/plazos/config',   requireAuth, guardarConfigPlazos);
router.get('/etapas',          requireAuth, verEtapas);
router.put('/etapas',          requireAuth, guardarEtapasYPlantillas);
router.get('/rutas',           requireAuth, verRutas);
router.get('/rutas/asignacion',          requireAuth, verAsignacionCtrl);
router.put('/rutas/asignacion',          requireAuth, guardarAsignacionCtrl);
router.post('/rutas/asignacion/aplicar', requireAuth, aplicarAsignacionCtrl);
router.post('/rutas',          requireAuth, crearRutaCtrl);
router.put('/rutas/:rutaId',   requireAuth, actualizarRutaCtrl);
router.delete('/rutas/:rutaId', requireAuth, archivarRutaCtrl);
router.get('/sugerencias',     requireAuth, sugerencias);
router.get('/conflicto',       requireAuth, verConflicto);
router.use('/:id/notes', requireAuth, expedienteDelDespacho);
router.use('/:id/notes', noteRoutes);
router.get('/:id/resumen',          requireAuth, expedienteDelDespacho, verResumen);
router.get('/:id/economico',        requireAuth, expedienteDelDespacho, verEconomico);
router.get('/:id/antes-de-cerrar',  requireAuth, expedienteDelDespacho, antesDeCerrar);
router.get('/:id/correos-juzgado',  requireAuth, expedienteDelDespacho, verCorreosJuzgado);
router.patch('/:id/etapa',          requireAuth, expedienteDelDespacho, patchEtapa);
router.patch('/:id/ruta',           requireAuth, expedienteDelDespacho, patchRuta);
router.post('/:id/notificaciones/leer', requireAuth, expedienteDelDespacho, expedienteDelDespacho, leerUpload.single('archivo'), leerNotificacion);
router.get('/:id/firmas',           requireAuth, expedienteDelDespacho, listarFirmas);
router.post('/:id/firmas',          requireAuth, expedienteDelDespacho, crearFirma);
router.delete('/:id/firmas/:firmaId', requireAuth, expedienteDelDespacho, anularFirma);
// Pagos y cobros en efectivo con recibo firmado (03/12/2026)
router.get('/:id/efectivo/personas',          requireAuth, expedienteDelDespacho, personasEfectivo);
router.put('/:id/efectivo/plantilla',         requireAuth, expedienteDelDespacho, guardarPlantillaEfectivo);
router.get('/:id/efectivo',                   requireAuth, expedienteDelDespacho, listarRecibosEfectivo);
router.post('/:id/efectivo',                  requireAuth, expedienteDelDespacho, crearReciboEfectivo);
router.get('/:id/efectivo/:reciboId/pdf',     requireAuth, expedienteDelDespacho, pdfReciboEfectivo);
router.delete('/:id/efectivo/:reciboId',      requireAuth, expedienteDelDespacho, anularReciboEfectivo);
// Partes contrarias (15/12/2026)
router.get('/:id/cronologia',                     requireAuth, expedienteDelDespacho, verCronologia);
router.get('/:id/profesionales',                   requireAuth, expedienteDelDespacho, verProfesionalesExpediente);
router.get('/:id/contrarios',                     requireAuth, expedienteDelDespacho, verContrarios);
router.put('/:id/contrarios',                     requireAuth, expedienteDelDespacho, guardarListaContrarios);
// Otros clientes del despacho que intervienen en el expediente (11/12/2026)
router.get('/:id/clientes-vinculados',              requireAuth, expedienteDelDespacho, listarClientesVinculados);
router.post('/:id/clientes-vinculados',             requireAuth, expedienteDelDespacho, vincularCliente);
router.delete('/:id/clientes-vinculados/:clienteId', requireAuth, expedienteDelDespacho, desvincularCliente);
router.get('/:id/related', requireAuth, getRelatedExpedientes);
router.post('/:id/related', requireAuth, addRelatedExpediente);
router.delete('/:id/related/:relatedId', requireAuth, removeRelatedExpediente);
router.get('/',       requireAuth, getExpedientes);
router.post('/imports', requireAuth, createImportBatch);
router.patch('/imports/:id', requireAuth, updateImportBatch);
router.post('/',      requireAuth, createExpediente);
router.get('/:id/historial', requireAuth, getExpedienteHistorial);
router.get('/:id/dosier-claude', requireAuth, getDosierClaude);
router.get('/:id/dosier-claude/descargar', requireAuth, descargarDosierClaude);
router.get('/:id',    requireAuth, getExpediente);
router.put('/:id',    requireAuth, updateExpediente);
router.patch('/:id/cliente', requireAuth, linkExpedienteCliente);
router.delete('/:id', requireAuth, deleteExpediente);

router.get('/:id/notificaciones',          requireAuth, expedienteDelDespacho, listNotificaciones);
router.post('/:id/notificaciones',         requireAuth, expedienteDelDespacho, createNotificacion);
router.put('/:id/notificaciones/:nid',     requireAuth, expedienteDelDespacho, updateNotificacion);
router.delete('/:id/notificaciones/:nid',  requireAuth, expedienteDelDespacho, deleteNotificacion);

router.get('/:id/emails',                 requireAuth, expedienteDelDespacho, getEmailsByExpediente);
router.get('/:id/conversaciones',         requireAuth, expedienteDelDespacho, getConversacionesExpediente);
router.get('/:id/apuntes',                requireAuth, expedienteDelDespacho, listApuntes);
router.post('/:id/apuntes',               requireAuth, expedienteDelDespacho, createApunte);
router.put('/:id/apuntes/:apunteId',      requireAuth, expedienteDelDespacho, updateApunte);
router.delete('/:id/apuntes/:apunteId',   requireAuth, expedienteDelDespacho, deleteApunte);

export default router;
