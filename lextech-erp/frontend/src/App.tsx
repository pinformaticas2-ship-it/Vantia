import Calculadora from "./pages/Calculadora";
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

// Layouts
import DashboardLayout from './layouts/DashboardLayout';
import { ConDespacho } from './components/SinDespacho';

// Pages
import PublicLanding from './pages/PublicLanding';
import DashboardHome from './pages/DashboardHome';
import ClientList from './pages/ClientList';
import ClientForm from './pages/ClientForm';
import ClientDetail from './pages/ClientDetail';
import ClientCsvImport from './pages/ClientCsvImport';
import BaseDatos from './pages/BaseDatos';
import ExpedienteList from './pages/ExpedienteList';
import ExpedienteDetail from './pages/ExpedienteDetail';
import Agenda from './pages/Agenda';
import Tareas from './pages/Tareas';
import Crm from './pages/Crm';
import Chat   from './pages/Chat';
import Email  from './pages/Email';
import Vistas from './pages/Vistas';
import Documental from './pages/Documental';
import Documentos from './pages/Documentos';
import WhatsApp from './pages/WhatsApp';
import AltaConEnlace from './pages/AltaConEnlace';
import FormularioCliente from './pages/FormularioCliente';
import AgendaBookingPublic from './pages/AgendaBookingPublic';
import FirmarDocumento from './pages/FirmarDocumento';
import Facturacion from './pages/Facturacion';
import Configuracion from './pages/Configuracion';
import Soporte from './pages/Soporte';
import ChatIA from './pages/ChatIA';
import DirectorioProfesionales from './pages/DirectorioProfesionales';
import DirectorioProfesionalForm from './pages/DirectorioProfesionalForm';
import DropboxOAuthCallback from './pages/DropboxOAuthCallback';
import { Terminos, Privacidad } from './pages/Legal';
import DemoInstagram from './pages/DemoInstagram';
import { useOrganizacion, Modulo } from './lib/useOrganizacion';
import { t } from './lib/i18n';

// Sin sesión (se cerró desde el menú de usuario, caducó...), este navegador
// no debe seguir recibiendo los avisos push de nadie.
function SoltarPushSinSesion() {
  React.useEffect(() => { void soltarPushDeEsteNavegador(); }, []);
  return null;
}

export default function App() {
  return (
    <ThemeProvider>
      <PreferenciasProvider>
      <>
      <AvisosHost />
      <SignedIn>
        <AtajosTeclado />
        <InicioPreferido />
        <ChatUnreadProvider>
        <EmailUnreadProvider>
        <WhatsAppUnreadProvider>
        <DocumentProcessingProvider>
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
        </DocumentProcessingProvider>
        </WhatsAppUnreadProvider>
        </EmailUnreadProvider>
        </ChatUnreadProvider>
      </SignedIn>

      <SignedOut>
        <SoltarPushSinSesion />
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
