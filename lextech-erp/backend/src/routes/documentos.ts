import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { requireModulePermission } from '../middleware/requireModulePermission';
import { costlyActionLimiter } from '../middleware/rateLimits';
import { traducirDocumentoEditor } from '../controllers/traduccionesController';
import {
  listarDocumentos, verDocumento, crearDocumento, actualizarDocumento, borrarDocumento,
  exportarDocx, guardarEnExpediente, generarConIa, listarFuentes,
} from '../controllers/documentosController';

// Documentos (editor de texto de Dominica). Mismo permiso que el módulo
// Documental: ver = lectura, crear/editar = edición.
const router = Router();
router.use(requireAuth, requireModulePermission('documental'));

router.get('/', listarDocumentos);
// Catálogo de fuentes del editor (antes de /:id, que lo tomaría por un id).
router.get('/fuentes', listarFuentes);
router.post('/', crearDocumento);
router.post('/generar', costlyActionLimiter, generarConIa);
router.get('/:id', verDocumento);
router.put('/:id', actualizarDocumento);
router.delete('/:id', borrarDocumento);
router.get('/:id/docx', exportarDocx);
router.post('/:id/guardar-en-expediente', guardarEnExpediente);
router.post('/:id/traducir', costlyActionLimiter, traducirDocumentoEditor);

export default router;
