import pool from '../config/database';

// IBAN del despacho (16/12/2026): su cuenta de Facturación (Tesorería → Cuentas)
// o, si no tiene, la de Quipu. Lo usan las plantillas de escritos y la nota de
// pago de las facturas nuevas; antes Facturación ponía un IBAN fijo, el mismo
// para todas las organizaciones.
export async function ibanDespacho(organizacionId: string): Promise<string> {
  const de = (sql: string) => pool.query(sql, [organizacionId]).then((r) => String(r.rows[0]?.iban || '').trim()).catch(() => '');
  return (await de(`SELECT iban FROM billing_bank_accounts
        WHERE organizacion_id = $1 AND COALESCE(iban, '') <> '' ORDER BY created_at LIMIT 1`))
    || (await de(`SELECT q.iban FROM quipu_bank_accounts q JOIN quipu_settings s ON s.id = q.quipu_setting_id
        WHERE s.organizacion_id = $1 AND COALESCE(q.iban, '') <> '' ORDER BY q.created_at LIMIT 1`));
}
