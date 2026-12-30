// Configuración → Mi Despacho → Normas del despacho (30/12/2026).
// Normas internas que Dominica vigila sola (ver backend services/normasExpedientes.ts).
// Antes de activar una que crea tareas, se avisa de cuántas va a crear.
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { ListChecks } from "lucide-react";
import { apiFetch } from "../lib/api";
import { aviso, confirmar } from "../lib/avisos";
import { t } from "../lib/i18n";

type Clave = "siempre_pendiente" | "revision_trimestral" | "nombres_mayusculas";
interface Normas {
  siempre_pendiente: boolean; revision_trimestral: boolean; nombres_mayusculas: boolean;
  previa?: { abiertos: number; sin_pendiente: number; trimestral: number };
  puedeEditar?: boolean;
}

const NORMAS: { clave: Clave; titulo: string; texto: string }[] = [
  {
    clave: "siempre_pendiente",
    titulo: "Siempre una actuación pendiente",
    texto: "Si un expediente abierto se queda sin ninguna tarea pendiente ni cita por venir, se crea «Revisar el expediente» para su abogado responsable.",
  },
  {
    clave: "revision_trimestral",
    titulo: "Revisión cada 3 meses",
    texto: "Cada 3 meses, en cada expediente abierto: «Informar al cliente del estado del expediente» (correo o WhatsApp) e «Impulso procesal o revisión del expediente».",
  },
  {
    clave: "nombres_mayusculas",
    titulo: "Nombres de clientes en mayúsculas",
    texto: "Cuando el cliente rellena su ficha con el alta por enlace, su nombre y apellidos se guardan en mayúsculas.",
  },
];

export function NormasExpedientesPanel() {
  const { getToken } = useAuth();
  const [normas, setNormas] = useState<Normas | null>(null);
  const [guardando, setGuardando] = useState<Clave | null>(null);

  const cargar = useCallback(async () => {
    const r = await apiFetch("/api/organizacion/normas-expedientes", { getToken });
    if (r?.success) setNormas(r.data);
  }, [getToken]);
  useEffect(() => { void cargar(); }, [cargar]);

  if (!normas) return null;
  const editable = !!normas.puedeEditar;

  const alternar = async (clave: Clave) => {
    if (guardando) return;
    const activar = !normas[clave];
    if (activar && clave !== "nombres_mayusculas") {
      const n = clave === "siempre_pendiente" ? normas.previa?.sin_pendiente ?? 0 : (normas.previa?.trimestral ?? 0) * 2;
      const mensaje = clave === "siempre_pendiente"
        ? t("Ahora mismo hay {n} expedientes abiertos sin nada pendiente: se creará «Revisar el expediente» en cada uno, con plazo de 7 días.", { n })
        : t("Se crearán {n} tareas (dos por expediente abierto). La primera vez se reparten en los próximos dos meses para no llenar la agenda de golpe.", { n });
      const ok = await confirmar({ titulo: t("¿Activar «{norma}»?", { norma: t(NORMAS.find((x) => x.clave === clave)!.titulo) }), mensaje, confirmar: t("Activar") });
      if (!ok) return;
    }
    setGuardando(clave);
    try {
      const siguiente = { siempre_pendiente: normas.siempre_pendiente, revision_trimestral: normas.revision_trimestral, nombres_mayusculas: normas.nombres_mayusculas, [clave]: activar };
      const r = await apiFetch("/api/organizacion/normas-expedientes", { getToken, method: "PUT", body: JSON.stringify(siguiente) });
      if (!r?.success) { aviso.error(r?.error || t("No se pudo guardar.")); return; }
      if (r.data?.creadas) aviso.ok(t("Norma activada: {n} tareas creadas", { n: r.data.creadas }));
      else aviso.ok(activar ? t("Norma activada") : t("Norma desactivada"));
      await cargar();
    } finally {
      setGuardando(null);
    }
  };

  return (
    <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600"><ListChecks size={17} /></span>
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-slate-800">{t("Normas del despacho")}</h3>
          <p className="mt-0.5 text-xs text-slate-500">{t("Normas internas que Dominica vigila sola en todos los expedientes. Las tareas van al abogado responsable de cada expediente.")}</p>
        </div>
      </div>
      {!editable && <p className="mt-3 text-xs text-amber-700">{t("Solo el propietario o un administrador pueden cambiarlas.")}</p>}
      <div className="mt-4 space-y-2">
        {NORMAS.map((n) => {
          const activa = normas[n.clave];
          return (
            <label key={n.clave} className={`flex items-start gap-3 rounded-lg border px-3 py-2.5 ${activa ? "border-red-200 bg-red-50/40" : "border-slate-200"} ${editable ? "cursor-pointer" : ""}`}>
              <input type="checkbox" checked={activa} disabled={!editable || guardando !== null}
                onChange={() => void alternar(n.clave)} className="mt-0.5" />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-slate-800">{t(n.titulo)}</span>
                <span className="mt-0.5 block text-xs text-slate-500">{t(n.texto)}</span>
              </span>
            </label>
          );
        })}
      </div>
    </section>
  );
}
