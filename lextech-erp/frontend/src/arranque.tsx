// Arranque de la app (lo carga main.tsx cuando ya están las traducciones).
import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import './index.css'
import './lib/temasExtra.css'
import './lib/temasOscuroColores.css'
import { ClerkProvider } from '@clerk/clerk-react'
import { clerkEs, clerkEn } from './lib/clerkEs'
import { idioma, t, instalarTraduccionEnPantalla } from './lib/i18n';
import { initClientIp, installBackendFetchShim, resolveApiUrl } from './lib/api'
import { AppSegura, instalarCapturaGlobal } from './lib/errores'
import { instalarPastillaDeslizante } from './lib/pastillaDeslizante'
import { instalarCierreSuave } from './lib/cierreSuave'
import { instalarControlesPropios } from './lib/controlesPropios'
import { instalarSombrasDesplazamiento } from './lib/sombrasDesplazamiento'

// Obtener IP pública lo antes posible — estará lista antes del primer login
installBackendFetchShim();
instalarCapturaGlobal();
instalarPastillaDeslizante();
instalarCierreSuave();
instalarControlesPropios();
instalarSombrasDesplazamiento();
initClientIp();

const PUBLISHABLE_KEY = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY

// Log para depuración en consola
console.log("LexTech Debugger: Verificando clave de Clerk...");

// Para comprobar de un vistazo si frontend (Vercel) y backend (Railway) están al día:
// abre la consola del navegador y compara ambos commits con `git log`.
console.log(`LexTech Version: frontend commit ${__APP_COMMIT__} (build ${__APP_BUILD_TIME__})`);
fetch(resolveApiUrl("/api/health/version"))
  .then((r) => r.json())
  .then((d) => console.log(`LexTech Version: backend commit ${d.commit} (deployed ${d.deployedAt})`))
  .catch(() => {});

if (!PUBLISHABLE_KEY) {
  throw new Error(t("❌ Error: No se encontró VITE_CLERK_PUBLISHABLE_KEY. Asegúrate de configurar el archivo .env."));
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {/* El Router DEBE estar fuera o dentro, pero solo uno. 
        Lo mantenemos aquí y lo quitamos de App.tsx obligatoriamente */}
    <BrowserRouter> 
      <ClerkProvider
        publishableKey={PUBLISHABLE_KEY}
        localization={idioma() === 'en' ? clerkEn : clerkEs}
        appearance={{
          variables: {
            colorPrimary: '#dc2626',
            colorPrimaryForeground: '#ffffff',
            colorForeground: '#111827',
            colorMutedForeground: '#475569',
            colorBackground: '#ffffff',
            colorInput: '#f8fafc',
            colorInputForeground: '#111827',
            colorNeutral: '#cbd5e1',
            colorBorder: '#cbd5e1',
            colorRing: '#ef4444',
            colorShadow: 'rgba(15, 23, 42, 0.16)',
            colorModalBackdrop: 'rgba(15, 23, 42, 0.72)',
            fontFamily: 'Inter, sans-serif',
            fontFamilyButtons: 'Inter, sans-serif',
            borderRadius: '1rem',
          },
          elements: {
            cardBox: {
              boxShadow: '0 24px 70px rgba(15, 23, 42, 0.22)',
              border: '1px solid #e5e7eb',
            },
            card: {
              boxShadow: 'none',
            },
            headerTitle: {
              color: '#111827',
              fontSize: '1.875rem',
              fontWeight: '800',
            },
            headerSubtitle: {
              color: '#475569',
            },
            socialButtonsBlockButton: {
              borderColor: '#cbd5e1',
              color: '#111827',
              backgroundColor: '#ffffff',
            },
            formFieldLabel: {
              color: '#111827',
              fontWeight: '700',
            },
            formFieldInput: {
              color: '#111827',
              backgroundColor: '#f8fafc',
              borderColor: '#94a3b8',
              boxShadow: 'none',
            },
            formFieldInputShowPasswordButton: {
              color: '#64748b',
            },
            identityPreviewText: {
              color: '#475569',
            },
            identityPreviewEditButton: {
              color: '#dc2626',
            },
            formButtonPrimary: {
              backgroundColor: '#dc2626',
              color: '#ffffff',
              boxShadow: '0 1px 2px rgba(15, 23, 42, 0.08)',
              '&:hover, &:focus, &:active': {
                backgroundColor: '#b91c1c',
              },
            },
            footerActionText: {
              color: '#475569',
            },
            footerActionLink: {
              color: '#dc2626',
              fontWeight: '700',
            },
            formResendCodeLink: {
              color: '#dc2626',
              fontWeight: '700',
            },
            otpCodeFieldInput: {
              color: '#111827',
              borderColor: '#94a3b8',
              backgroundColor: '#f8fafc',
            },
            alertText: {
              color: '#111827',
            },
            alertClerkError: {
              borderColor: '#fecaca',
              backgroundColor: '#fef2f2',
            },
            footer: {
              background: 'linear-gradient(180deg, #fffdf8 0%, #f5efe4 100%)',
            },
          },
          layout: {
            logoPlacement: 'inside',
            socialButtonsPlacement: 'bottom',
            socialButtonsVariant: 'iconButton',
          },
        }}
      >
        <AppSegura>
          <App />
        </AppSegura>
      </ClerkProvider>
    </BrowserRouter>
  </React.StrictMode>,
)

// Con la app en inglés: los textos que vienen de listas de datos también.
instalarTraduccionEnPantalla();
