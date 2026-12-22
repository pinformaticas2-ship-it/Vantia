import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { MonitorDown, Download, X, CheckCircle2 } from "lucide-react";
import { t } from "../lib/i18n";
import { resolveApiUrl } from "../lib/api";
import { EVENTO_FALTA_CONECTOR, EVENTO_CONECTOR_OK, URL_INSTALADOR_CONECTOR, marcarConector } from "../lib/abrirEnEscritorio";

// ── Aviso: falta el conector para abrir archivos en el equipo (09/12/2026) ──
// Sale cuando se pulsa «Abrir» (Word, Excel, PDF…) y el navegador no ha podido
// lanzar el conector de Dominica. Va montado una vez en el layout.

/** office: «Word», «Excel»… cuando lo que no se ha abierto es Office (no hace falta conector). */
interface Detalle { nombre: string; descargar?: () => void | Promise<void>; office?: string }

export default function AvisoConectorEscritorio() {
  const [detalle, setDetalle] = useState<Detalle | null>(null);
  useEffect(() => {
    const escuchar = (e: Event) => setDetalle((e as CustomEvent<Detalle>).detail);
    const cerrarSolo = () => setDetalle(null);
    window.addEventListener(EVENTO_FALTA_CONECTOR, escuchar);
    window.addEventListener(EVENTO_CONECTOR_OK, cerrarSolo);
    return () => { window.removeEventListener(EVENTO_FALTA_CONECTOR, escuchar); window.removeEventListener(EVENTO_CONECTOR_OK, cerrarSolo); };
  }, []);
  if (!detalle) return null;
  const cerrar = () => setDetalle(null);

  return createPortal(
    <div className="fixed inset-0 z-[10050] flex items-center justify-center bg-slate-900/40 p-4" onClick={cerrar}>
      <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600"><MonitorDown size={20} /></span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-slate-900">{detalle.office ? t("Abrir en {app}").replace("{app}", detalle.office) : t("Abrir en el programa del equipo")}</p>
            <p className="mt-0.5 truncate text-xs text-slate-500">{detalle.nombre}</p>
          </div>
          <button type="button" onClick={cerrar} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label={t("Cerrar")}><X size={16} /></button>
        </div>
        {detalle.office ? (
          <div className="space-y-3 px-5 py-4 text-sm text-slate-600">
            <p>{t("No se ha abierto {app}. No hace falta instalar nada de Dominica: basta con tener Microsoft Office en este equipo.").replace("{app}", detalle.office)}</p>
            <ul className="list-disc space-y-1.5 pl-5 text-[13px]">
              <li>{t("Si el navegador pregunta si abrir {app}, pulsa «Abrir» y marca «Permitir siempre».").replace("{app}", detalle.office)}</li>
              <li>{t("Si no tienes Office, descarga el archivo y ábrelo con tu programa.")}</li>
            </ul>
            <p className="text-xs text-slate-500">{t("Al pulsar Guardar en {app}, el documento se guarda directamente en Dominica.").replace("{app}", detalle.office)}</p>
          </div>
        ) : (
        <div className="space-y-3 px-5 py-4 text-sm text-slate-600">
          <p>{t("Para abrir los documentos con Word, Excel, PDF Studio o el programa que uséis, este equipo necesita el conector de Dominica. Se instala una sola vez y no pide permisos de administrador.")}</p>
          <ol className="space-y-1.5 text-[13px]">
            <li><b className="text-slate-800">1.</b>{" "}{t("Descarga el instalador.")}</li>
            <li><b className="text-slate-800">2.</b>{" "}{t("Haz clic derecho sobre él y elige «Ejecutar con PowerShell».")}</li>
            <li><b className="text-slate-800">3.</b>{" "}{t("Vuelve a pulsar «Abrir». La primera vez el navegador pregunta si abrir Dominica: marca «Permitir siempre».")}</li>
          </ol>
          <p className="text-xs text-slate-500">{t("Lo que guardes en el programa se sube solo a Dominica.")}</p>
        </div>
        )}
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">
          {!detalle.office && <a href={resolveApiUrl(URL_INSTALADOR_CONECTOR)} download="vantia-setup.ps1"
            className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700">
            <Download size={14} />{t("Descargar instalador")}</a>}
          {detalle.descargar && (
            <button type="button" onClick={() => { const d = detalle.descargar; cerrar(); void d?.(); }}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">
              {t("Descargar el archivo")}</button>
          )}
          {!detalle.office && <button type="button" onClick={() => { marcarConector(true); cerrar(); }}
            className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800">
            <CheckCircle2 size={13} />{t("Ya lo tengo instalado")}</button>}
        </div>
      </div>
    </div>,
    document.body,
  );
}
