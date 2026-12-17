import { useState, useCallback, useRef, useEffect } from "react";
import { aviso } from "./avisos";
import { t } from "./i18n";

// ── Borrar con «Deshacer» sin que lo borrado vuelva a aparecer (17/12/2026) ──
// El borrado real se hace a los 15 s para poder deshacerlo. Antes:
//  - si se salía de la pantalla en esos 15 s, NO se borraba nunca;
//  - si se borraba otra cosa en esos 15 s, la primera se cancelaba;
//  - el refresco automático (cada 30 s) volvía a pintar lo que se acababa de
//    quitar, porque en el servidor aún existía;
//  - si el servidor decía que no (p. ej. un cliente con expedientes), se
//    ignoraba: desaparecía de la pantalla y volvía al recargar.
// Ahora salir, borrar otra cosa o cerrar el aviso ejecuta el borrado al
// momento; lo pendiente se oculta de cualquier lista que pase por
// `sinBorrandose`, y si el servidor lo rechaza se avisa y vuelve a la lista.

interface Borrado { ids: string[]; ejecutar: () => Promise<void> }

/** Ids que se están borrando (o se acaban de borrar) en cualquier pantalla. */
const ocultos = new Map<string, number>();
/** Borrados en espera, para ejecutarlos si se cierra la pestaña. */
const enEspera = new Set<Borrado>();

/** Tras borrar, una respuesta de lista que salió antes puede traerlo aún: se
 *  sigue ocultando un rato. */
const MARGEN_TRAS_BORRAR_MS = 20_000;

function ocultar(ids: string[]) {
  for (const id of ids) ocultos.set(id, Number.POSITIVE_INFINITY);
}
function mostrarDeNuevo(ids: string[]) {
  for (const id of ids) ocultos.delete(id);
}
function ocultarUnRato(ids: string[]) {
  const hasta = Date.now() + MARGEN_TRAS_BORRAR_MS;
  for (const id of ids) ocultos.set(id, hasta);
}

export function seEstaBorrando(id: unknown): boolean {
  if (id == null) return false;
  const hasta = ocultos.get(String(id));
  if (hasta === undefined) return false;
  if (hasta < Date.now()) { ocultos.delete(String(id)); return false; }
  return true;
}

/** Quita de una lista recién cargada lo que se está borrando. */
export function sinBorrandose<T>(lista: T[], idDe: (x: T) => unknown = (x: any) => x?.id): T[] {
  if (!ocultos.size || !Array.isArray(lista)) return lista;
  return lista.filter((x) => !seEstaBorrando(idDe(x)));
}

/** Para los onDelete hechos con fetch: el servidor dijo que no → error con su motivo. */
export async function comprobarBorrado(res: Response): Promise<void> {
  // 404: ya no existe (lo borró otra persona): para quien borra, hecho.
  if (res.ok || res.status === 404) return;
  const datos = await res.json().catch(() => null);
  throw new Error(datos?.error || t("No se pudo eliminar (error {status}).", { status: res.status }));
}

/** Para los onDelete hechos con apiFetch (devuelve el JSON aunque falle). */
export function comprobarRespuesta(r: any): void {
  if (r && r.success === false) throw new Error(r.error || t("No se pudo eliminar."));
}

if (typeof window !== "undefined") {
  // Cerrar o recargar la pestaña con un borrado en espera: se lanza ya y el
  // navegador pregunta antes de salir, para que dé tiempo a que llegue.
  window.addEventListener("beforeunload", (e) => {
    if (!enEspera.size) return;
    for (const b of Array.from(enEspera)) void b.ejecutar();
    e.preventDefault();
    e.returnValue = "";
  });
}

export interface PendingDelete<T> {
  id: string;
  item: T;
  startedAt: number;
}

interface UseUndoDeleteOptions<T> {
  onDelete: (id: string) => Promise<void>;
  undoDuration?: number;
  /** Si el servidor no lo borra: para volver a ponerlo en la lista. */
  onError?: (id: string, item: T, error: Error) => void;
  /** false si lo «borrado» sigue existiendo (p. ej. archivar): no se oculta
   *  después, para que se vea en «archivados». */
  ocultarDespues?: boolean;
}

export function useUndoDelete<T>({
  onDelete,
  undoDuration = 15000,
  onError,
  ocultarDespues = true,
}: UseUndoDeleteOptions<T>) {
  const [pending, setPending] = useState<PendingDelete<T> | null>(null);
  const actual = useRef<{ p: PendingDelete<T>; timer: ReturnType<typeof setTimeout>; borrado: Borrado } | null>(null);
  const montado = useRef(true);
  const onDeleteRef = useRef(onDelete);
  const onErrorRef = useRef(onError);
  onDeleteRef.current = onDelete;
  onErrorRef.current = onError;
  const ocultarDespuesRef = useRef(ocultarDespues);
  ocultarDespuesRef.current = ocultarDespues;

  /** Ejecuta ya el borrado en espera (si lo hay). */
  const lanzar = useCallback(() => {
    const a = actual.current;
    if (!a) return;
    actual.current = null;
    clearTimeout(a.timer);
    if (montado.current) setPending(null);
    void a.borrado.ejecutar();
  }, []);

  const startDelete = useCallback(
    (id: string, item: T) => {
      // Lo anterior que estuviera esperando se borra ya (antes se cancelaba).
      lanzar();
      const p: PendingDelete<T> = { id, item, startedAt: Date.now() };
      const ids = String(id).split(",").filter(Boolean);
      ocultar(ids);
      let hecho = false;
      const borrado: Borrado = {
        ids,
        ejecutar: async () => {
          if (hecho) return;
          hecho = true;
          enEspera.delete(borrado);
          try {
            await onDeleteRef.current(id);
            if (ocultarDespuesRef.current) ocultarUnRato(ids); else mostrarDeNuevo(ids);
          } catch (e: any) {
            mostrarDeNuevo(ids);
            const error = e instanceof Error ? e : new Error(String(e?.message || e));
            console.error("[useUndoDelete] Error al eliminar:", error);
            aviso.error(error.message || t("No se pudo eliminar."));
            onErrorRef.current?.(id, item, error);
          }
        },
      };
      enEspera.add(borrado);
      const timer = setTimeout(() => {
        if (actual.current?.borrado === borrado) lanzar();
      }, undoDuration);
      actual.current = { p, timer, borrado };
      setPending(p);
    },
    [lanzar, undoDuration]
  );

  const undo = useCallback((): T | null => {
    const a = actual.current;
    if (!a) return null;
    actual.current = null;
    clearTimeout(a.timer);
    enEspera.delete(a.borrado);
    mostrarDeNuevo(a.borrado.ids);
    setPending(null);
    return a.p.item;
  }, []);

  /** Cerrar el aviso = ya no se quiere deshacer: se borra ahora. */
  const dismiss = useCallback(() => {
    lanzar();
  }, [lanzar]);

  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
      // Salir de la pantalla ya no cancela el borrado: se hace al momento.
      lanzar();
    };
  }, [lanzar]);

  return { pending, startDelete, undo, dismiss };
}
