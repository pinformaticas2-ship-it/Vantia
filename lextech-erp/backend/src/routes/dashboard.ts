import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { verHoy } from '../controllers/dashboardController';

// Dashboard: plazos, tareas, pendientes de revisar e indicadores (15/12/2026).
const router = Router();
router.get('/hoy', requireAuth, verHoy);
export default router;
