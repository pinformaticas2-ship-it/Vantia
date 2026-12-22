import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { SignedIn, SignedOut } from "@clerk/clerk-react";
import { ChatUnreadProvider } from './contexts/ChatUnreadContext';
import { EmailUnreadProvider } from './contexts/EmailUnreadContext';
import { WhatsAppUnreadProvider } from './contexts/WhatsAppUnreadContext';
import { DocumentProcessingProvider } from './contexts/DocumentProcessingContext';
import { ThemeProvider } from './lib/ThemeContext';
import { PreferenciasProvider } from './lib/preferencias';
import AtajosTeclado, { InicioPreferido } from './components/AtajosTeclado';
import { soltarPushDeEsteNavegador } from './lib/usePushNotifications';
import { AvisosHost } from './lib/avisos';
import { ChoquesHost } from "./lib/guardarSinPisar";
import { Spinner } from './components/Spinner';

// Layouts
import DashboardLayout from './layouts/DashboardLayout';
import { ConDespacho } from './components/SinDespacho';

// Pages
import PublicLanding from './pages/PublicLanding';
import { useOrganizacion, Modulo } from './lib/useOrganizacion';
import { t } from './lib/i18n';

// Tras publicar una versión nueva, quien tenía Dominica abierto pediría los
// trozos de la versión anterior (ya no existen): se recarga una vez sola.
function pantalla<T extends React.ComponentType<any>>(cargar: () => Promise<{ default: T }>) {
  return React.lazy(() => cargar().then((m) => {
    try { sessionStorage.removeItem('vantia.recarga-version'); } catch { /* sin almacenamiento */ }
    return m;
  }, (e) => {
    let ya = false;
    try { ya = !!sessionStorage.getItem('vantia.recarga-version'); sessionStorage.setItem('vantia.recarga-version', '1'); } catch { /* sin almacenamiento */ }
    if (!ya) { window.location.reload(); return new Promise<{ default: T }>(() => {}); }
    throw e;
  }));
}

// Cada pantalla se descarga al abrirla (17/12/2026). Antes TODA la app
// (5,4 MB) se descargaba y procesaba al entrar en cualquier página.
const Calculadora = pantalla(() => import('./pages/Calculadora'));
const DashboardHome = pantalla(() => import('./pages/DashboardHome'));
const ClientList = pantalla(() => import('./pages/ClientList'));
const ClientForm = pantalla(() => import('./pages/ClientForm'));
const ClientDetail = pantalla(() => import('./pages/ClientDetail'));
const ClientCsvImport = pantalla(() => import('./pages/ClientCsvImport'));
const BaseDatos = pantalla(() => import('./pages/BaseDatos'));
const ExpedienteList = pantalla(() => import('./pages/ExpedienteList'));
const ExpedienteDetail = pantalla(() => import('./pages/ExpedienteDetail'));
const Agenda = pantalla(() => import('./pages/Agenda'));
const Tareas = pantalla(() => import('./pages/Tareas'));
const Crm = pantalla(() => import('./pages/Crm'));
const Chat = pantalla(() => import('./pages/Chat'));
const Email = pantalla(() => import('./pages/Email'));
const Vistas = pantalla(() => import('./pages/Vistas'));
const Documental = pantalla(() => import('./pages/Documental'));
const Documentos = pantalla(() => import('./pages/Documentos'));
const WhatsApp = pantalla(() => import('./pages/WhatsApp'));
const AltaConEnlace = pantalla(() => import('./pages/AltaConEnlace'));
const FormularioCliente = pantalla(() => import('./pages/FormularioCliente'));
const AgendaBookingPublic = pantalla(() => import('./pages/AgendaBookingPublic'));
const FirmarDocumento = pantalla(() => import('./pages/FirmarDocumento'));
const Facturacion = pantalla(() => import('./pages/Facturacion'));
const Configuracion = pantalla(() => import('./pages/Configuracion'));
const Soporte = pantalla(() => import('./pages/Soporte'));
const ChatIA = pantalla(() => import('./pages/ChatIA'));
const DirectorioProfesionales = pantalla(() => import('./pages/DirectorioProfesionales'));
const DirectorioProfesionalForm = pantalla(() => import('./pages/DirectorioProfesionalForm'));
const DropboxOAuthCallback = pantalla(() => import('./pages/DropboxOAuthCallback'));
const Terminos = pantalla(() => import('./pages/Legal').then((m) => ({ default: m.Terminos })));
const Privacidad = pantalla(() => import('./pages/Legal').then((m) => ({ default: m.Privacidad })));
const DemoInstagram = pantalla(() => import('./pages/DemoInstagram'));

// Sin sesión (se cerró desde el menú de usuario, caducó...), este navegador
// no debe seguir recibiendo los avisos push de nadie.
function SoltarPushSinSesion() {
  React.useEffect(() => { void soltarPushDeEsteNavegador(); }, []);
  return null;
}

function CargandoPantalla() {
  return <div className="flex min-h-[40vh] items-center justify-center"><Spinner /></div>;
}

export default function App() {
  return (
    <ThemeProvider>
      <PreferenciasProvider>
      <>
      <AvisosHost />
      <ChoquesHost />
      <SignedIn>
        <AtajosTeclado />
        <InicioPreferido />
        <ChatUnreadProvider>
        <EmailUnreadProvider>
        <WhatsAppUnreadProvider>
        <DocumentProcessingProvider>
        <React.Suspense fallback={<CargandoPantalla />}>
        <Routes>
          {/* Redirigir raíz al dashboard */}
          <Route path="/" element={<Navigate to="/dashboard" replace />} />

          {/* Dashboard con layout compartido */}
          <Route path="/dashboard" element={<ConDespacho><DashboardLayout /></ConDespacho>}>
            <Route index element={<DashboardHome />} />
            <Route path="clientes" element={<RequireModuleAccess modulo="clientes"><ClientList /></RequireModuleAccess>} />
            <Route path="clientes/invitar" element={<RequireModuleAccess modulo="clientes"><AltaConEnlace /></RequireModuleAccess>} />
            <Route path="clientes/importar-csv" element={<RequireModuleAccess modulo="clientes"><ClientCsvImport /></RequireModuleAccess>} />
            <Route path="clientes/new" element={<RequireModuleAccess modulo="clientes"><ClientForm /></RequireModuleAccess>} />
            <Route path="clientes/:id/edit" element={<RequireModuleAccess modulo="clientes"><ClientForm /></RequireModuleAccess>} />
            <Route path="clientes/:id" element={<RequireModuleAccess modulo="clientes"><ClientDetail /></RequireModuleAccess>} />
            <Route path="base-datos" element={<RequireModuleAccess modulo="directorio"><BaseDatos /></RequireModuleAccess>} />
            <Route path="procuradores" element={<RequireModuleAccess modulo="directorio"><DirectorioProfesionales tipo="PROCURADOR" title={t("Procuradores")} singular={t("Procurador")} desc={t("procuradores")} /></RequireModuleAccess>} />
            <Route path="procuradores/new" element={<RequireModuleAccess modulo="directorio"><DirectorioProfesionalForm tipo="PROCURADOR" singular={t("Procurador")} /></RequireModuleAccess>} />
            <Route path="procuradores/:id/edit" element={<RequireModuleAccess modulo="directorio"><DirectorioProfesionalForm tipo="PROCURADOR" singular={t("Procurador")} /></RequireModuleAccess>} />
            <Route path="abogados" element={<RequireModuleAccess modulo="directorio"><DirectorioProfesionales tipo="ABOGADO" title={t("Abogados")} singular={t("Abogado")} desc={t("abogados")} /></RequireModuleAccess>} />
            <Route path="abogados/new" element={<RequireModuleAccess modulo="directorio"><DirectorioProfesionalForm tipo="ABOGADO" singular={t("Abogado")} /></RequireModuleAccess>} />
            <Route path="abogados/:id/edit" element={<RequireModuleAccess modulo="directorio"><DirectorioProfesionalForm tipo="ABOGADO" singular={t("Abogado")} /></RequireModuleAccess>} />
            <Route path="contrarios" element={<RequireModuleAccess modulo="directorio"><DirectorioProfesionales tipo="CONTRARIO" title={t("Partes contrarias")} singular={t("Parte contraria")} desc={t("partes contrarias")} /></RequireModuleAccess>} />
            <Route path="contrarios/new" element={<RequireModuleAccess modulo="directorio"><DirectorioProfesionalForm tipo="CONTRARIO" singular={t("Parte contraria")} /></RequireModuleAccess>} />
            <Route path="contrarios/:id/edit" element={<RequireModuleAccess modulo="directorio"><DirectorioProfesionalForm tipo="CONTRARIO" singular={t("Parte contraria")} /></RequireModuleAccess>} />
            <Route path="expedientes" element={<RequireModuleAccess modulo="expedientes"><ExpedienteList /></RequireModuleAccess>} />
            <Route path="expedientes/:id" element={<RequireModuleAccess modulo="expedientes"><ExpedienteDetail /></RequireModuleAccess>} />
            {/* Trazabilidad vive en Configuración (14/10/2026); los enlaces antiguos siguen valiendo. */}
            <Route path="trazabilidad" element={<Navigate to="/dashboard/config?section=trazabilidad" replace />} />
            <Route path="agenda" element={<RequireModuleAccess modulo="agenda"><Agenda /></RequireModuleAccess>} />
            <Route path="tareas" element={<RequireModuleAccess modulo="tareas"><Tareas /></RequireModuleAccess>} />
            <Route path="crm" element={<RequireModuleAccess modulo="clientes"><Crm /></RequireModuleAccess>} />
            <Route path="chat"   element={<RequireModuleAccess modulo="chat"><Chat /></RequireModuleAccess>} />
            <Route path="whatsapp" element={<RequireModuleAccess modulo="whatsapp"><WhatsApp /></RequireModuleAccess>} />
            <Route path="correo" element={<RequireModuleAccess modulo="correo"><Email /></RequireModuleAccess>} />
            <Route path="vistas" element={<Vistas />} />
            <Route path="documental" element={<RequireModuleAccess modulo="documental"><Documental /></RequireModuleAccess>} />
            {/* Una sola ruta con :id opcional: así la página no se monta de nuevo al abrir un documento. */}
            <Route path="documentos/:id?" element={<RequireModuleAccess modulo="documental"><Documentos /></RequireModuleAccess>} />
            <Route path="calculadora" element={<Calculadora />} />
            <Route path="facturacion" element={<RequireModuleAccess modulo="facturacion"><Facturacion /></RequireModuleAccess>} />
            <Route path="facturacion/facturas/nueva" element={<RequireModuleAccess modulo="facturacion"><Facturacion /></RequireModuleAccess>} />
            <Route path="facturacion/facturas/:facturaId/editar" element={<RequireModuleAccess modulo="facturacion"><Facturacion /></RequireModuleAccess>} />
            <Route path="chat-ia" element={<ChatIA />} />
            <Route path="soporte" element={<Soporte />} />
            <Route path="config" element={<Configuracion />} />
          </Route>

          {/* Formulario público de alta (accesible también si el usuario está logueado) */}
          <Route path="/formulario-cliente/:token" element={<FormularioCliente />} />
          {/* Página pública de reservas (Agenda de citas) */}
          <Route path="/reservar/:token" element={<AgendaBookingPublic />} />
          {/* Firma de un documento con el enlace personal (01/12/2026) */}
          <Route path="/firmar/:token" element={<FirmarDocumento />} />
          {/* Aterrizaje del popup de OAuth de Dropbox -- no necesita layout ni sesión propia */}
          <Route path="/dropbox-oauth-callback" element={<DropboxOAuthCallback />} />
          {/* Términos y privacidad públicos (los exige TikTok para conectar cuentas) */}
          <Route path="/terminos" element={<Terminos />} />
          <Route path="/privacidad" element={<Privacidad />} />
          <Route path="/demo/instagram" element={<DemoInstagram />} />

          {/* Capturar rutas desconocidas */}
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
        </React.Suspense>
        </DocumentProcessingProvider>
        </WhatsAppUnreadProvider>
        </EmailUnreadProvider>
        </ChatUnreadProvider>
      </SignedIn>

      <SignedOut>
        <SoltarPushSinSesion />
        <React.Suspense fallback={<CargandoPantalla />}>
        <Routes>
          <Route path="/formulario-cliente/:token" element={<FormularioCliente />} />
          <Route path="/reservar/:token" element={<AgendaBookingPublic />} />
          <Route path="/firmar/:token" element={<FirmarDocumento />} />
          <Route path="/dropbox-oauth-callback" element={<DropboxOAuthCallback />} />
          <Route path="/terminos" element={<Terminos />} />
          <Route path="/privacidad" element={<Privacidad />} />
          <Route path="/demo/instagram" element={<DemoInstagram />} />
          <Route path="*" element={<PublicLanding />} />
        </Routes>
        </React.Suspense>
      </SignedOut>
      </>
      </PreferenciasProvider>
    </ThemeProvider>
  );
}

// Bloquea el acceso a un módulo según la matriz de permisos rol × módulo
// (Configuración → Gestión de usuarios → Roles y permisos). Solo la barrera
// de UI -- el backend vuelve a comprobarlo en cada request
// (requireModulePermission, montado en la ruta correspondiente).
function RequireModuleAccess({ modulo, children }: { modulo: Modulo; children: React.ReactNode }) {
  const { puede, isLoaded } = useOrganizacion();
  if (!isLoaded) return null;
  if (!puede(modulo)) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}
