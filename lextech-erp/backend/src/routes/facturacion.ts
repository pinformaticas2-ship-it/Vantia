import { Router } from 'express';
import { getPorFacturar } from '../controllers/porFacturarController';
import { listTarjetas, createTarjeta, updateTarjeta, deleteTarjeta, createCargo, updateCargo, deleteCargo } from '../controllers/tarjetasController';
import { requireAuth } from '../middleware/auth';
import { requireModulePermission } from '../middleware/requireModulePermission';
import { ibanDespacho } from '../utils/ibanDespacho';
import {
  createFactura,
  createGasto,
  createPresupuesto,
  deleteFactura,
  deleteGasto,
  solicitarReciboGasto,
  marcarReciboGasto,
  deletePresupuesto,
  getBillingBootstrap,
  updateFactura,
  updateGasto,
  updatePresupuesto,
  listBankAccounts,
  createBankAccount,
  updateBankAccount,
  deleteBankAccount,
} from '../controllers/facturacionController';

const router = Router();

// Tesorería está sujeta a la matriz de Roles y permisos (por defecto,
// propietario/admin; miembro y soporte "ninguno", igual que antes) -- se
// aplica a todas las rutas de este router, además del requireAuth que ya
// lleva cada una.
router.use(requireModulePermission('facturacion'));

router.get('/bootstrap', requireAuth, getBillingBootstrap);
router.get('/por-facturar', requireAuth, getPorFacturar);

// Tarjetas del despacho y sus cargos (21/12/2026)
router.get('/tarjetas', requireAuth, listTarjetas);
router.post('/tarjetas', requireAuth, createTarjeta);
router.put('/tarjetas/cargos/:cargoId', requireAuth, updateCargo);
router.delete('/tarjetas/cargos/:cargoId', requireAuth, deleteCargo);
router.put('/tarjetas/:id', requireAuth, updateTarjeta);
router.delete('/tarjetas/:id', requireAuth, deleteTarjeta);
router.post('/tarjetas/:id/cargos', requireAuth, createCargo);

router.post('/facturas', requireAuth, createFactura);
router.put('/facturas/:id', requireAuth, updateFactura);
router.delete('/facturas/:id', requireAuth, deleteFactura);

router.post('/gastos', requireAuth, createGasto);
router.put('/gastos/:id', requireAuth, updateGasto);
router.delete('/gastos/:id', requireAuth, deleteGasto);
router.post('/gastos/:id/solicitar-recibo', requireAuth, solicitarReciboGasto);
router.post('/gastos/:id/recibo', requireAuth, marcarReciboGasto);

router.post('/presupuestos', requireAuth, createPresupuesto);
router.put('/presupuestos/:id', requireAuth, updatePresupuesto);
router.delete('/presupuestos/:id', requireAuth, deletePresupuesto);

router.get('/bank-accounts', requireAuth, listBankAccounts);
// IBAN del despacho para la nota de pago de una factura nueva (16/12/2026)
router.get('/iban-despacho', requireAuth, async (req: any, res: any) => {
  try { res.json({ data: { iban: await ibanDespacho(req.organizacionId) } }); }
  catch (e: any) { res.status(500).json({ error: e.message }); }
});
router.post('/bank-accounts', requireAuth, createBankAccount);
router.put('/bank-accounts/:id', requireAuth, updateBankAccount);
router.delete('/bank-accounts/:id', requireAuth, deleteBankAccount);

export default router;
