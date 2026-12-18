// ── Pantalla de la tableta Wacom STU con botones (16/12/2026) ───────────────
// Dibuja lo que se ve en la tableta mientras se firma: un texto arriba, la
// línea de firma y, abajo, los botones (Borrar · Cancelar · Aceptar), igual
// que la franja de botones del SDK de Wacom (el último séptimo de la altura).
// Devuelve la imagen en 1 bit para la STU-430 y dónde está cada botón, en
// proporciones (0–1) para comprobar dónde toca el lápiz.

export type BotonStu = "borrar" | "cancelar" | "aceptar";
export interface ZonaBoton { id: BotonStu; x0: number; x1: number }
export interface PantallaStu { bits: Uint8Array; yBotones: number; botones: ZonaBoton[] }

const ETIQUETA: Record<BotonStu, string> = { borrar: "Borrar", cancelar: "Cancelar", aceptar: "Aceptar" };

export function pantallaConBotones(ancho: number, alto: number, o: { titulo?: string; subtitulo?: string; fechaHora?: string; botones: BotonStu[]; invertir?: boolean }): PantallaStu {
  const c = document.createElement("canvas");
  c.width = ancho; c.height = alto;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, ancho, alto);
  ctx.fillStyle = "#000";
  ctx.strokeStyle = "#000";
  ctx.textBaseline = "middle";

  // Título
  const titulo = (o.titulo || "Firme dentro del recuadro").slice(0, 60);
  ctx.font = `bold ${Math.round(alto * 0.065)}px Arial, sans-serif`;
  ctx.textAlign = "left";
  ctx.fillText(titulo, Math.round(ancho * 0.03), Math.round(alto * 0.07), ancho * 0.94);
  // Subtítulo (18/12/2026: p. ej. el nombre de quien firma) y fecha y hora (17/12/2026)
  ctx.font = `${Math.round(alto * 0.06)}px Arial, sans-serif`;
  let yTexto = 0.15;
  for (const linea of [o.subtitulo, o.fechaHora]) {
    if (!linea) continue;
    ctx.fillText(linea.slice(0, 70), Math.round(ancho * 0.03), Math.round(alto * yTexto), ancho * 0.94);
    yTexto += 0.075;
  }

  // Línea de firma con su «X»
  const yBotones = Math.floor((alto * 6) / 7);
  const yLinea = Math.round(yBotones - alto * 0.14);
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(Math.round(ancho * 0.08), yLinea + 0.5); ctx.lineTo(Math.round(ancho * 0.92), yLinea + 0.5); ctx.stroke();
  ctx.font = `bold ${Math.round(alto * 0.08)}px Arial, sans-serif`;
  ctx.fillText("X", Math.round(ancho * 0.04), yLinea - Math.round(alto * 0.04));

  // Botones, repartidos a lo ancho
  const n = o.botones.length;
  const botones: ZonaBoton[] = [];
  ctx.font = `bold ${Math.round(alto * 0.075)}px Arial, sans-serif`;
  ctx.textAlign = "center";
  o.botones.forEach((id, i) => {
    const x0 = Math.round((ancho * i) / n), x1 = Math.round((ancho * (i + 1)) / n);
    ctx.strokeRect(x0 + 1.5, yBotones + 1.5, x1 - x0 - 3, alto - yBotones - 3);
    ctx.fillText(ETIQUETA[id], (x0 + x1) / 2, (yBotones + alto) / 2 + 1, x1 - x0 - 6);
    botones.push({ id, x0: x0 / ancho, x1: x1 / ancho });
  });

  // A 1 bit, el bit más alto de cada byte es el píxel de la izquierda. En la
  // STU-430 un bit a 1 es BLANCO (comprobado en la tableta el 17/12/2026);
  // «invertir» queda por si otro modelo lo hace al revés.
  const px = ctx.getImageData(0, 0, ancho, alto).data;
  const porFila = Math.ceil(ancho / 8);
  const bits = new Uint8Array(porFila * alto);
  for (let y = 0; y < alto; y++) {
    for (let x = 0; x < ancho; x++) {
      const i = (y * ancho + x) * 4;
      const negro = px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114 < 150;
      if (negro === Boolean(o.invertir)) bits[y * porFila + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return { bits, yBotones: yBotones / alto, botones };
}
