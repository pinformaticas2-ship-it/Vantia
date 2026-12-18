import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { CheckCircle2, Clock, FileSignature, Loader2, ShieldCheck } from "lucide-react";
import PanelFirma, { type PanelFirmaRef } from "../components/PanelFirma";
import { t } from "../lib/i18n";

// ── Página pública para firmar un documento (01/12/2026) ────────────────────
// Se abre con el enlace personal que manda el despacho. Muestra el documento
// (con pdf.js, para que se vea también en el móvil), pide confirmar que se ha
// leído y una firma: con el dedo o el ratón, o con una tableta Wacom STU si
// quien firma está en un ordenador con ella (por ejemplo, en el despacho).

let pdfjsPromise: Promise<any> | null = null;
function cargarPdfjs() {
  pdfjsPromise ??= Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]).then(([pdfjs, worker]) => {
    pdfjs.GlobalWorkerOptions.workerSrc = (worker as any).default;
    return pdfjs;
  });
  return pdfjsPromise;
}

function PaginasPdf({ url }: { url: string }) {
  const caja = useRef<HTMLDivElement>(null);
  const [estado, setEstado] = useState<"cargando" | "ok" | "error">("cargando");
  useEffect(() => {
    let cancelado = false;
    (async () => {
      try {
        const pdfjs = await cargarPdfjs();
        const doc = await pdfjs.getDocument({ url }).promise;
        const el = caja.current;
        if (!el || cancelado) return;
        el.innerHTML = "";
        const ancho = Math.min(el.clientWidth || 800, 900);
        for (let i = 1; i <= doc.numPages && !cancelado; i++) {
          const page = await doc.getPage(i);
          const v1 = page.getViewport({ scale: 1 });
          const escala = (ancho / v1.width) * (window.devicePixelRatio || 1);
          const vp = page.getViewport({ scale: escala });
          const c = document.createElement("canvas");
          c.width = vp.width; c.height = vp.height;
          c.style.width = "100%"; c.style.height = "auto";
          c.className = "block bg-white shadow-sm border border-slate-200 rounded mb-3";
          c.setAttribute("aria-label", t("Página {n}", { n: i }));
          el.appendChild(c);
          await page.render({ canvasContext: c.getContext("2d")!, viewport: vp }).promise;
        }
        if (!cancelado) setEstado("ok");
      } catch { if (!cancelado) setEstado("error"); }
    })();
    return () => { cancelado = true; };
  }, [url]);
  return (
    <div>
      {estado === "cargando" && <div className="flex justify-center py-10"><Loader2 className="animate-spin text-slate-300" /></div>}
      {estado === "error" && <p className="text-sm text-red-700">{t("No se pudo mostrar el documento.")} <a className="underline" href={url} target="_blank" rel="noopener noreferrer">{t("Abrirlo")}</a></p>}
      <div ref={caja} />
    </div>
  );
}

/** Varios firmantes (18/12/2026): quiénes firman y cómo va, sin datos de contacto. */
function Firmantes({ lista, enOrden }: { lista: any[]; enOrden: boolean }) {
  if (!lista?.length) return null;
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4">
      <p className="text-xs font-bold text-slate-500 mb-2">{enOrden ? t("Firman, en este orden:") : t("Firman este documento:")}</p>
      <ul className="space-y-1">
        {lista.map((f) => (
          <li key={`${f.orden}-${f.nombre}`} className="flex items-center gap-2 text-sm">
            {f.estado === "firmado" ? <CheckCircle2 size={14} className="text-emerald-600 shrink-0" /> : <Clock size={14} className="text-slate-400 shrink-0" />}
            <span className={f.tu ? "font-bold text-slate-900" : "text-slate-700"}>{enOrden ? `${f.orden}. ` : ""}{f.nombre}{f.tu ? ` (${t("tú")})` : ""}</span>
            <span className="text-xs text-slate-400">{f.estado === "firmado" ? t("firmado") : t("pendiente")}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function FirmarDocumento() {
  const { token } = useParams<{ token: string }>();
  const [info, setInfo] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [hayFirma, setHayFirma] = useState(false);
  const panel = useRef<PanelFirmaRef>(null);
  const [acepto, setAcepto] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [firmado, setFirmado] = useState(false);
  const [resultado, setResultado] = useState<{ firmados: number; total: number; completo: boolean } | null>(null);

  useEffect(() => {
    fetch(`/api/public/firma/${token}`).then((r) => r.json()).then((d) => {
      if (d?.success) setInfo(d.data); else setError(t(d?.error || "Enlace no válido."));
    }).catch(() => setError(t("No se pudo conectar con el servidor.")));
  }, [token]);

  // aceptado: al pulsar «Aceptar» en la tableta, donde se ve la declaración
  // «He leído el documento y lo firmo», cuenta como marcar la casilla.
  const enviar = async (aceptado = acepto) => {
    const firma = panel.current?.png();
    if (!firma || !aceptado) return;
    setEnviando(true); setError(null);
    try {
      const r = await fetch(`/api/public/firma/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ firma, acepto: true }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d?.success) throw new Error(t(d?.error || "No se pudo guardar la firma. Inténtalo de nuevo."));
      setFirmado(true);
      if (d?.data?.total > 1) setResultado(d.data);
    } catch (e: any) { setError(e?.message); } finally { setEnviando(false); }
  };

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="bg-white border-b border-slate-200">
        <div className="mx-auto max-w-3xl px-4 py-4 flex items-center gap-3">
          <span className="h-10 w-10 rounded-xl bg-red-600 text-white flex items-center justify-center"><FileSignature size={20} /></span>
          <div className="min-w-0">
            <h1 className="text-base font-bold text-slate-900 truncate">{info?.documento || t("Firma de documento")}</h1>
            {info?.despacho && <p className="text-xs text-slate-500">{t("Enviado por {d}", { d: info.despacho })}</p>}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-5 space-y-4">
        {!info && !error && <div className="flex justify-center py-16"><Loader2 className="animate-spin text-slate-300" /></div>}
        {error && !info && <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
        {info && (firmado || info.estado === "firmado") ? (
          <div className="rounded-2xl border border-emerald-200 bg-white p-6 text-center space-y-2">
            <CheckCircle2 size={36} className="mx-auto text-emerald-600" />
            <p className="text-lg font-bold text-slate-900">{t("Documento firmado")}</p>
            <p className="text-sm text-slate-600">{t("Gracias, {n}. El despacho ya tiene tu firma; puedes cerrar esta página.", { n: info.firmante })}</p>
            {resultado && (
              <p className="text-sm text-slate-500">{resultado.completo
                ? t("Ya han firmado todos: el despacho tiene el documento completo.")
                : t("Han firmado {a} de {b}. Cuando firmen todos, el despacho tendrá el documento completo.", { a: resultado.firmados, b: resultado.total })}</p>
            )}
          </div>
        ) : info && info.estado !== "pendiente" ? (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{info.estado === "caducado" ? t("Este enlace ha caducado. Pide al despacho uno nuevo.") : t("Este enlace ya no está activo.")}</p>
        ) : info ? (
          <>
            <p className="text-sm text-slate-700">{t("Hola, {n}. Lee el documento y, si estás de acuerdo, fírmalo al final.", { n: info.firmante })}</p>
            <Firmantes lista={info.firmantes} enOrden={info.enOrden} />
            <PaginasPdf url={`/api/public/firma/${token}/pdf`} />
            {info.esperaA?.length ? (
              <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                <Clock size={16} className="shrink-0 mt-0.5" />
                {t("Todavía no te toca firmar: antes tiene que firmar {n}. Puedes leer el documento; vuelve a este enlace cuando te avisen.", { n: info.esperaA.join(", ") })}
              </p>
            ) : (
            <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
              <h2 className="text-sm font-bold text-slate-900">{t("Tu firma")}</h2>
              <PanelFirma ref={panel} deshabilitado={enviando} onCambio={(hay) => setHayFirma(hay)}
                enTableta={{
                  titulo: t("He leído el documento y lo firmo"),
                  subtitulo: `${info.firmante}${info.nif ? ` (${info.nif})` : ""}`,
                  onAceptar: () => {
                    if (enviando) return;
                    if (!panel.current?.png()) { setError(t("Firma en la tableta y luego pulsa Aceptar.")); return; }
                    setAcepto(true);
                    void enviar(true);
                  },
                }} />
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={acepto} onChange={(e) => setAcepto(e.target.checked)} className="mt-1 accent-red-600" />
                <span>{t("He leído el documento y lo firmo como {n}{nif}.", { n: info.firmante, nif: info.nif ? ` (${info.nif})` : "" })}</span>
              </label>
              {error && <p className="text-sm text-red-700">{error}</p>}
              <button type="button" onClick={() => void enviar(acepto)} disabled={!hayFirma || !acepto || enviando}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50">
                {enviando ? <Loader2 size={16} className="animate-spin" /> : <FileSignature size={16} />}{t("Firmar")}
              </button>
              <p className="flex items-start gap-1.5 text-[11px] text-slate-500"><ShieldCheck size={13} className="shrink-0 mt-px" />
                {t("Se guardan contigo la fecha y hora, tu dirección IP y la huella del documento, para que quede constancia de la firma.")}</p>
            </section>
            )}
          </>
        ) : null}
      </main>
    </div>
  );
}
