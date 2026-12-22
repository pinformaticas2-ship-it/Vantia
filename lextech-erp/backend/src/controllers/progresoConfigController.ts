import { Response } from 'express';
import pool from '../config/database';

// Ajustes → barra «Configuración completada» (22/12/2026). Cada paso se
// comprueba con datos reales (no con «has abierto esa pantalla»), así que la
// barra solo avanza cuando de verdad está hecho. Los pasos del despacho solo
// los ve quien puede hacerlos (propietario/admin); los de la cuenta, todos.
// La foto y la verificación en dos pasos se miran en el navegador (Clerk).

const pgErr = (e: any) => `${e?.message || String(e)}${e?.code ? ' | code: ' + e.code : ''}`;
const lleno = (v: any) => String(v ?? '').trim().length > 0;

export const progresoConfiguracion = async (req: any, res: Response) => {
  const org = req.organizacionId;
  const userId = req.auth?.userId;
  const rol = req.organizacionRol;
  const esGestor = rol === 'propietario' || rol === 'admin';
  try {
    const [o, miembros, clientes, correo, push] = await Promise.all([
      pool.query(
        `SELECT nombre, nif_cif, direccion_fiscal, telefono, email_contacto, logo_url,
                google_drive_refresh_token_enc IS NOT NULL AS drive, dropbox_refresh_token_enc IS NOT NULL AS dropbox
           FROM organizaciones WHERE id = $1`, [org]),
      pool.query(`SELECT COUNT(*)::int AS n FROM organizacion_miembros WHERE organizacion_id = $1`, [org]),
      pool.query(`SELECT EXISTS (SELECT 1 FROM entities WHERE organizacion_id = $1) AS hay`, [org]),
      pool.query(
        `SELECT (EXISTS (SELECT 1 FROM email_accounts WHERE user_id = $1 AND organizacion_id = $2 AND active IS NOT FALSE)
              OR EXISTS (SELECT 1 FROM email_oauth_profiles WHERE user_id = $1 AND organizacion_id = $2 AND refresh_token_enc IS NOT NULL)) AS hay`,
        [userId, org]),
      pool.query(`SELECT EXISTS (SELECT 1 FROM push_subscriptions WHERE user_id = $1) AS hay`, [userId]),
    ]);
    const d = o.rows[0] || {};
    const pasos: { clave: string; grupo: 'despacho' | 'cuenta'; titulo: string; detalle: string; hecho: boolean; ir: string }[] = [];
    if (esGestor) {
      pasos.push(
        { clave: 'datos_despacho', grupo: 'despacho', titulo: 'Datos del despacho', detalle: 'NIF, dirección fiscal y un teléfono o correo de contacto: salen en facturas y documentos.',
          hecho: lleno(d.nif_cif) && lleno(d.direccion_fiscal) && (lleno(d.telefono) || lleno(d.email_contacto)), ir: '/dashboard/config?section=despacho' },
        { clave: 'logo', grupo: 'despacho', titulo: 'Logo del despacho', detalle: 'Para las facturas, los escritos y la cabecera de la app.',
          hecho: lleno(d.logo_url), ir: '/dashboard/config?section=despacho' },
        { clave: 'nube', grupo: 'despacho', titulo: 'Nube de documentos', detalle: 'Google Drive o Dropbox, para que cada expediente tenga su carpeta.',
          hecho: !!(d.drive || d.dropbox), ir: '/dashboard/config?section=integraciones' },
        { clave: 'equipo', grupo: 'despacho', titulo: 'Invitar al equipo', detalle: 'Da acceso a tus compañeros para repartir expedientes y tareas.',
          hecho: (miembros.rows[0]?.n || 0) > 1, ir: '/dashboard/config?section=usuarios' },
        { clave: 'clientes', grupo: 'despacho', titulo: 'Tus clientes', detalle: 'Impórtalos desde otro programa o da de alta el primero.',
          hecho: !!clientes.rows[0]?.hay, ir: '/dashboard/clientes' },
      );
    }
    pasos.push(
      { clave: 'correo', grupo: 'cuenta', titulo: 'Conectar tu correo', detalle: 'Para leer y enviar desde Dominica y que cada correo llegue a su expediente.',
        hecho: !!correo.rows[0]?.hay, ir: '/dashboard/correo' },
      { clave: 'avisos', grupo: 'cuenta', titulo: 'Avisos en tu dispositivo', detalle: 'Que te avise de plazos y mensajes aunque no tengas Dominica abierta.',
        hecho: !!push.rows[0]?.hay, ir: '/dashboard/config?section=notificaciones' },
    );
    res.json({ success: true, data: pasos });
  } catch (e: any) {
    res.status(500).json({ success: false, error: pgErr(e) });
  }
};
