import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { CheckCircle2, Eraser, FileSignature, Loader2, ShieldCheck } from "lucide-react";
import { t } from "../lib/i18n";

// ── Página pública para firmar un documento (01/12/2026) ────────────────────
// Se abre con el enlace personal que manda el despacho. Muestra el documento
// (con pdf.js, para que se vea también en el móvil), pide confirmar que se ha
// leído y una firma dibujada con el dedo o el ratón.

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

function LienzoFirma({ onCambio }: { onCambio: (png: string | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const dibujando = useRef(false);
  const trazos = useRef(0);
  useEffect(() => {
    const c = ref.current!;
    const ajustar = () => {
      const r = c.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      c.width = r.width * dpr; c.height = r.height * dpr;
      const ctx = c.getContext("2d")!;
      ctx.scale(dpr, dpr); ctx.lineWidth = 2.2; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#0f172a";
      trazos.current = 0; onCambio(null);
    };
    ajustar();
    window.addEventListener("resize", ajustar);
    return () => window.removeEventListener("resize", ajustar);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const pos = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const down = (e: React.PointerEvent) => {
    e.preventDefault(); ref.current!.setPointerCapture(e.pointerId); dibujando.current = true;
    const ctx = ref.current!.getContext("2d")!; const p = pos(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + 0.1, p.y + 0.1); ctx.stroke();
  };
  const move = (e: React.PointerEvent) => { if (!dibujando.current) return; const ctx = ref.current!.getContext("2d")!; const p = pos(e); ctx.lineTo(p.x, p.y); ctx.stroke(); };
  const up = () => {
    if (!dibujando.current) return;
    dibujando.current = false; trazos.current++;
    onCambio(trazos.current >= 1 ? ref.current!.toDataURL("image/png") : null);
  };
  const borrar = () => { const c = ref.current!; c.getContext("2d")!.clearRect(0, 0, c.width, c.height); trazos.current = 0; onCambio(null); };
  return (
    <div>
      <canvas ref={ref} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={up}
        aria-label={t("Zona para firmar")} role="img"
        className="w-full h-44 rounded-xl border-2 border-dashed border-slate-300 bg-white touch-none cursor-crosshair" />
      <button type="button" onClick={borrar} className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800"><Eraser size={12} />{t("Borrar y repetir")}</button>
    </div>
  );
}

export default function FirmarDocumento() {
  const { token } = useParams<{ token: string }>();
  const [info, setInfo] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [firma, setFirma] = useState<string | null>(null);
  const [acepto, setAcepto] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [firmado, setFirmado] = useState(false);

  useEffect(() => {
    fetch(`/api/public/firma/${token}`).then((r) => r.json()).then((d) => {
      if (d?.success) setInfo(d.data); else setError(t(d?.error || "Enlace no válido."));
    }).catch(() => setError(t("No se pudo conectar con el servidor.")));
  }, [token]);

  const enviar = async () => {
    if (!firma || !acepto) return;
    setEnviando(true); setError(null);
    try {
      const r = await fetch(`/api/public/firma/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ firma, acepto: true }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d?.success) throw new Error(t(d?.error || "No se pudo guardar la firma. Inténtalo de nuevo."));
      setFirmado(true);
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
          </div>
        ) : info && info.estado !== "pendiente" ? (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{info.estado === "caducado" ? t("Este enlace ha caducado. Pide al despacho uno nuevo.") : t("Este enlace ya no está activo.")}</p>
        ) : info ? (
          <>
            <p className="text-sm text-slate-700">{t("Hola, {n}. Lee el documento y, si estás de acuerdo, fírmalo al final.", { n: info.firmante })}</p>
            <PaginasPdf url={`/api/public/firma/${token}/pdf`} />
            <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
              <h2 className="text-sm font-bold text-slate-900">{t("Tu firma")}</h2>
              <LienzoFirma onCambio={setFirma} />
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={acepto} onChange={(e) => setAcepto(e.target.checked)} className="mt-1 accent-red-600" />
                <span>{t("He leído el documento y lo firmo como {n}{nif}.", { n: info.firmante, nif: info.nif ? ` (${info.nif})` : "" })}</span>
              </label>
              {error && <p className="text-sm text-red-700">{error}</p>}
              <button type="button" onClick={() => void enviar()} disabled={!firma || !acepto || enviando}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50">
                {enviando ? <Loader2 size={16} className="animate-spin" /> : <FileSignature size={16} />}{t("Firmar")}
              </button>
              <p className="flex items-start gap-1.5 text-[11px] text-slate-500"><ShieldCheck size={13} className="shrink-0 mt-px" />
                {t("Se guardan contigo la fecha y hora, tu dirección IP y la huella del documento, para que quede constancia de la firma.")}</p>
            </section>
          </>
        ) : null}
      </main>
    </div>
  );
}
