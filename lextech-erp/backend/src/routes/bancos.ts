import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { requireModulePermission } from '../middleware/requireModulePermission';
import {
  listarCuentas, listarMovimientos, importarExtracto, listarImportaciones, deshacerImportacion,
  sugerencias, buscarParaAsignar, gestionarMovimiento, borrarMovimiento,
} from '../controllers/bancosController';

// Movimientos bancarios (09/12/2026): mismo permiso que Tesorería.
const router = Router();
router.use(requireModulePermission('facturacion'));

router.get('/cuentas', requireAuth, listarCuentas);
router.get('/movimientos', requireAuth, listarMovimientos);
router.get('/buscar', requireAuth, buscarParaAsignar);
router.get('/movimientos/:id/sugerencias', requireAuth, sugerencias);
router.patch('/movimientos/:id', requireAuth, gestionarMovimiento);
router.delete('/movimientos/:id', requireAuth, borrarMovimiento);
router.post('/importar', requireAuth, importarExtracto); // límite de 35 MB en server.ts
router.get('/importaciones', requireAuth, listarImportaciones);
router.delete('/importaciones/:id', requireAuth, deshacerImportacion);

export default router;
