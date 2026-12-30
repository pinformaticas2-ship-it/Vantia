import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { uploadOrgLogo } from '../middleware/upload';
import {
  getMyOrganizacion,
  updateMyOrganizacion,
  createOrganizacion,
  getOrganizacionMiembros,
  addOrganizacionMiembro,
  updateOrganizacionMiembroRol,
  removeOrganizacionMiembro,
  getOrganizacionDeletionImpact,
  deleteOrganizacionActiva,
  uploadOrganizacionLogo,
  deleteOrganizacionLogo,
  getPermisosMatrix,
  updatePermiso,
  getMemberPermisos,
  updateMemberPermiso,
  resetMemberPermisos,
  transferirPropiedad,
  exchangeGoogleDriveCode,
  disconnectGoogleDrive,
  exchangeDropboxCode,
  disconnectDropbox,
  updateDocumentStorageSettings,
  crearCodigoUnion,
  unirseConCodigo,
  getEscalaHonorarios,
  putEscalaHonorarios,
  getTiposExpediente,
  putTiposExpediente,
  getNormasExpedientes,
  putNormasExpedientes,
} from '../controllers/organizacionesController';
import { getPendientesOrgs } from '../controllers/pendientesOrgsController';
import { progresoConfiguracion } from '../controllers/progresoConfigController';

const router = Router();

// Cuánto hay pendiente en cada organización del usuario (selector de organización).
router.get('/pendientes', requireAuth, getPendientesOrgs);
router.get('/progreso-configuracion', requireAuth, progresoConfiguracion);

router.get('/', requireAuth, getMyOrganizacion);
router.put('/', requireAuth, updateMyOrganizacion);
router.post('/', requireAuth, createOrganizacion);
router.post('/codigos', requireAuth, crearCodigoUnion);
router.post('/unirse', requireAuth, unirseConCodigo);
router.get('/escala-honorarios', requireAuth, getEscalaHonorarios);
router.put('/escala-honorarios', requireAuth, putEscalaHonorarios);
router.get('/tipos-expediente', requireAuth, getTiposExpediente);
router.put('/tipos-expediente', requireAuth, putTiposExpediente);
router.get('/normas-expedientes', requireAuth, getNormasExpedientes);
router.put('/normas-expedientes', requireAuth, putNormasExpedientes);
router.post('/logo', requireAuth, uploadOrgLogo.single('logo'), uploadOrganizacionLogo);
router.delete('/logo', requireAuth, deleteOrganizacionLogo);
router.post('/drive/exchange-code', requireAuth, exchangeGoogleDriveCode);
router.delete('/drive', requireAuth, disconnectGoogleDrive);
router.post('/dropbox/exchange-code', requireAuth, exchangeDropboxCode);
router.delete('/dropbox', requireAuth, disconnectDropbox);
router.put('/document-storage-settings', requireAuth, updateDocumentStorageSettings);
router.get('/miembros', requireAuth, getOrganizacionMiembros);
router.post('/miembros', requireAuth, addOrganizacionMiembro);
router.patch('/miembros/:id', requireAuth, updateOrganizacionMiembroRol);
router.post('/transferir-propiedad', requireAuth, transferirPropiedad);
router.delete('/miembros/:id', requireAuth, removeOrganizacionMiembro);
router.get('/permisos', requireAuth, getPermisosMatrix);
router.put('/permisos', requireAuth, updatePermiso);
router.get('/miembros/:id/permisos', requireAuth, getMemberPermisos);
router.put('/miembros/:id/permisos', requireAuth, updateMemberPermiso);
router.delete('/miembros/:id/permisos', requireAuth, resetMemberPermisos);
router.get('/impacto-borrado', requireAuth, getOrganizacionDeletionImpact);
router.delete('/', requireAuth, deleteOrganizacionActiva);

export default router;
