import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import {
  getProfesionales,
  getProfesionalById,
  createProfesional,
  updateProfesional,
  deleteProfesional,
  resumenBaseDatos,
  buscarFicha,
  listarPapelera,
  restaurarFicha,
  borrarDefinitivo,
  importarFichas,
} from '../controllers/directorioController';
import { usoDirectorio, expedientesDeFicha, cambiarEstadoFicha } from '../controllers/directorioUsoController';
import { requireModulePermission } from '../middleware/requireModulePermission';

const router = Router();
router.use(requireModulePermission('directorio'));

router.get('/',       requireAuth, getProfesionales);
router.post('/',      requireAuth, createProfesional);
// Base de datos (03/12/2026): antes de /:id para que no se confundan con un id.
router.get('/resumen',   requireAuth, resumenBaseDatos);
router.get('/buscar',    requireAuth, buscarFicha);
router.get('/papelera',  requireAuth, listarPapelera);
router.get('/uso',       requireAuth, usoDirectorio);
router.post('/importar', requireAuth, importarFichas);
router.get('/:id',    requireAuth, getProfesionalById);
router.put('/:id',    requireAuth, updateProfesional);
router.delete('/:id', requireAuth, deleteProfesional);
router.get('/:id/expedientes', requireAuth, expedientesDeFicha);
router.put('/:id/estado',     requireAuth, cambiarEstadoFicha);
router.post('/:id/restaurar',     requireAuth, restaurarFicha);
router.delete('/:id/definitivo',  requireAuth, borrarDefinitivo);

export default router;
