import { Router } from 'express';
import multer from 'multer';
import { requireAuth } from '../middleware/auth';
import { requireAdmin } from '../middleware/requireAdmin';
import { importarPaquete, listarLotes, verLote, deshacerLote } from '../controllers/migracionController';

// Migraciones desde otro programa (MN Program…), 11/12/2026. Solo
// administradores del despacho: crean clientes, expedientes y facturas de golpe.
const router = Router();
const subida = multer({ storage: multer.memoryStorage(), limits: { fileSize: 500 * 1024 * 1024 } });

router.use(requireAuth, requireAdmin);
router.post('/importar',            subida.single('paquete'), importarPaquete);
router.get('/lotes',                listarLotes);
router.get('/lotes/:id',            verLote);
router.post('/lotes/:id/deshacer',  deshacerLote);

export default router;
