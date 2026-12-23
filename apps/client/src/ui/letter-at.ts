// Quale lettera di un testo disegnato sta sotto un punto dello schermo: serve a
// chi apre un campo al posto di quel testo e ci mette il cursore dov'era il
// clic. Il punto si cerca fra le lettere e non col browser
// (`caretPositionFromPoint`), che un testo senza puntatore non lo vede.

/// Il posto del cursore in `el` (in unità UTF-16 del suo testo) più vicino a
/// `point`: prima o dopo la lettera secondo la metà in cui cade. `null` se il
/// testo non è impaginato.
export function letterAt(el: Element, point: { readonly x: number; readonly y: number }): number | null {
  const range = el.ownerDocument.createRange();
  if (typeof range.getClientRects !== "function") return null;
  const walk = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let best: { readonly at: number; readonly dy: number; readonly dx: number } | null = null;
  let before = 0;
  for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
    for (let i = 0; i < node.length;) {
      const step = (node.data.codePointAt(i) ?? 0) > 0xffff ? 2 : 1;
      range.setStart(node, i);
      range.setEnd(node, i + step);
      const box = range.getClientRects()[0];
      if (box) {
        const dy = Math.max(box.top - point.y, 0, point.y - box.bottom);
        const dx = Math.max(box.left - point.x, 0, point.x - box.right);
        if (!best || dy < best.dy || (dy === best.dy && dx < best.dx)) {
          best = { at: before + i + (point.x > (box.left + box.right) / 2 ? step : 0), dy, dx };
        }
      }
      i += step;
    }
    before += node.length;
  }
  return best?.at ?? null;
}

const GLYPHS = ["fontFamily", "fontSize", "fontWeight", "fontStyle", "fontVariantNumeric", "fontFeatureSettings", "letterSpacing"] as const;

/// Come `letterAt` per il testo su una riga che `input` mostra, alla ascissa
/// `x`: un campo non dice dove stanno le sue lettere, e il testo si rifà per un
/// momento accanto a lui, con lo stesso carattere e lo stesso allineamento.
export function fieldLetterAt(input: HTMLInputElement, x: number): number | null {
  const host = input.parentElement;
  if (!host) return null;
  const style = getComputedStyle(input);
  const size = (name: "borderLeftWidth" | "borderRightWidth" | "paddingLeft" | "paddingRight"): number => parseFloat(style[name]) || 0;
  const copy = input.ownerDocument.createElement("span");
  copy.setAttribute("aria-hidden", "true");
  for (const name of GLYPHS) copy.style[name] = style[name];
  Object.assign(copy.style, { position: "absolute", visibility: "hidden", whiteSpace: "pre" });
  copy.textContent = input.value;
  host.append(copy);
  try {
    const box = input.getBoundingClientRect();
    const text = copy.getBoundingClientRect();
    const left = box.left + size("borderLeftWidth") + size("paddingLeft");
    const spare = Math.max(0, box.right - size("borderRightWidth") - size("paddingRight") - left - text.width);
    const align = style.textAlign;
    const start = left - input.scrollLeft + (align === "right" || align === "end" ? spare : align === "center" ? spare / 2 : 0);
    return letterAt(copy, { x: x - start + text.left, y: (text.top + text.bottom) / 2 });
  } finally {
    copy.remove();
  }
}
