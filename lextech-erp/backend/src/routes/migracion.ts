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
// Errores de la subida con su motivo (antes salía «Error interno del servidor»).
const recibirPaquete = (req: any, res: any, next: any) => subida.single('paquete')(req, res, (err: any) => {
  if (!err) return next();
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ success: false, error: 'El paquete pasa de 500 MB: divídelo en paquetes más pequeños.' });
  return res.status(400).json({ success: false, error: `La subida del paquete se ha cortado antes de terminar (${err.message || err}). Vuelve a intentarlo; si la conexión es lenta, usa paquetes más pequeños.` });
});
router.post('/importar',            recibirPaquete, importarPaquete);
router.get('/lotes',                listarLotes);
router.get('/lotes/:id',            verLote);
router.post('/lotes/:id/deshacer',  deshacerLote);

export default router;
