import { Router } from 'express';
import multer from 'multer';
import { requireAuth } from '../middleware/auth';
import {
  listarCorreosAdjuntos, verCorreoAdjunto, subirCorreoEml, borrarCorreoAdjunto,
} from '../controllers/correosAdjuntosController';

// Correos adjuntos de clientes y expedientes (11/12/2026). Cada endpoint
// comprueba que el cliente / expediente es del despacho y el permiso del
// módulo que corresponde ('clientes' o 'expedientes').
const router = Router();
const subida = multer({ storage: multer.memoryStorage(), limits: { fileSize: 40 * 1024 * 1024 } });

router.get('/',        requireAuth, listarCorreosAdjuntos);
router.post('/eml',    requireAuth, subida.single('archivo'), subirCorreoEml);
router.get('/:id',     requireAuth, verCorreoAdjunto);
router.delete('/:id',  requireAuth, borrarCorreoAdjunto);

export default router;
