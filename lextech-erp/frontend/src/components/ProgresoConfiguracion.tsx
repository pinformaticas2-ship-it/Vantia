import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth, useUser } from "@clerk/clerk-react";
import { Check, ChevronDown, ChevronRight } from "lucide-react";
import { apiFetch } from "../lib/api";
import { t } from "../lib/i18n";

interface Paso { clave: string; grupo: "despacho" | "cuenta"; titulo: string; detalle: string; hecho: boolean; ir: string }

/**
 * Barra «Configuración completada» de Ajustes (22/12/2026). Los pasos vienen
 * del servidor, comprobados con datos reales; la foto y la verificación en dos
 * pasos se miran aquí (son de Clerk). Se vuelve a calcular al cambiar de sección.
 */
export default function ProgresoConfiguracion({ refrescar }: { refrescar: string }) {
  const { getToken } = useAuth();
  const { user } = useUser();
  const navigate = useNavigate();
  const [pasosServidor, setPasosServidor] = useState<Paso[] | null>(null);
  const [abierto, setAbierto] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const r = await apiFetch("/api/organizacion/progreso-configuracion", { getToken });
      if (r?.data) setPasosServidor(r.data);
    } catch { /* sin barra si falla */ }
  }, [getToken]);
  useEffect(() => { void cargar(); }, [cargar, refrescar]);

  if (!pasosServidor) return null;
  const pasos: Paso[] = [
    ...pasosServidor,
    { clave: "foto", grupo: "cuenta", titulo: "Foto de perfil", detalle: "Para que tu equipo te reconozca en tareas, chat y expedientes.",
      hecho: !!user?.hasImage, ir: "/dashboard/config?section=perfil" },
    { clave: "2fa", grupo: "cuenta", titulo: "Verificación en dos pasos", detalle: "Un código además de la contraseña: protege los datos de tus clientes.",
      hecho: !!user?.twoFactorEnabled, ir: "/dashboard/config?section=seguridad" },
  ];
  const hechos = pasos.filter((p) => p.hecho).length;
  const pct = Math.round((hechos / pasos.length) * 100);
  const completo = hechos === pasos.length;
  const siguiente = pasos.find((p) => !p.hecho);

  return (
    <div className="mx-3 mb-2 mt-3 rounded-xl border border-slate-200 bg-white p-3 md:mx-3">
      <button type="button" onClick={() => setAbierto((v) => !v)} aria-expanded={abierto} className="w-full text-left">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-700">{completo ? t("Configuración completa") : t("Configuración completada")}</span>
          <span className="flex items-center gap-1 text-xs font-bold text-slate-800">{pct}%
            <ChevronDown size={13} className={`text-slate-400 transition-transform ${abierto ? "rotate-180" : ""}`} />
          </span>
        </div>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}
          aria-label={t("Configuración completada")}>
          <div className={`h-full rounded-full transition-all duration-500 ${completo ? "bg-emerald-500" : "bg-red-500"}`} style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-1.5 text-[11px] text-slate-500">
          {completo ? t("Todo listo.") : t("{h} de {n} pasos", { h: hechos, n: pasos.length })}
          {!abierto && siguiente && <> · {t("Siguiente:")} <span className="font-semibold text-slate-700">{t(siguiente.titulo)}</span></>}
        </p>
      </button>
      {abierto && (
        <ul className="mt-2 flex flex-col gap-0.5 border-t border-slate-100 pt-2">
          {(["despacho", "cuenta"] as const).map((g) => {
            const delGrupo = pasos.filter((p) => p.grupo === g);
            if (!delGrupo.length) return null;
            return (
              <li key={g}>
                <p className="px-1 pb-0.5 pt-1 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">{g === "despacho" ? t("Despacho") : t("Mi cuenta")}</p>
                <ul>
                  {delGrupo.map((p) => (
                    <li key={p.clave}>
                      <button type="button" onClick={() => navigate(p.ir)} title={t(p.detalle)}
                        className="group flex w-full items-start gap-2 rounded-lg px-1 py-1.5 text-left hover:bg-slate-50">
                        <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${p.hecho ? "border-emerald-500 bg-emerald-500 text-white" : "border-slate-300 bg-white"}`}>
                          {p.hecho && <Check size={10} strokeWidth={3} />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className={`block text-xs ${p.hecho ? "text-slate-400 line-through decoration-slate-300" : "font-medium text-slate-700"}`}>{t(p.titulo)}</span>
                          {!p.hecho && <span className="block text-[11px] leading-snug text-slate-500">{t(p.detalle)}</span>}
                        </span>
                        {!p.hecho && <ChevronRight size={13} className="mt-0.5 shrink-0 text-slate-300 group-hover:text-red-500" />}
                      </button>
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
