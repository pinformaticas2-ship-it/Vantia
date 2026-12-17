// Primero las traducciones (hay textos que se calculan al cargar cada módulo),
// y solo si la app está en inglés: antes se descargaban siempre (unos 800 KB),
// también para quien la usa en español (17/12/2026).
import { idioma } from './lib/i18n';

(async () => {
  if (idioma() === 'en') await import('./i18n/en');
  await import('./arranque');
})();
