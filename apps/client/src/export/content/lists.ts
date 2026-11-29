// I segni degli elenchi sulla carta (IMP-619; il prototipo `.pli > i`).
//
// Nella Lettura il punto e il numero di una voce li disegna il browser
// (`::marker`), ma il PDF si scrive da ciò che la sonda legge nel DOM
// (`export/probe.ts`: testi, fondi, bordi, SVG): un segno disegnato dal CSS
// non c'è, e le voci uscivano senza punti. Qui ogni voce riceve il suo segno
// come elemento vero: il pallino dell'accento come piccolo SVG (un fondo con
// gli angoli tondi la sonda lo scriverebbe quadrato), il numero come testo.
// I compiti hanno già la loro casella, l'indice dei titoli non ha segni: una
// voce senza segno nel CSS resta senza.

import type { ContentChanges } from "./changes";

const SVG = "http://www.w3.org/2000/svg";

/// L'attributo delle voci segnate: il CSS della stampa toglie loro il segno
/// del browser e mette il nostro al suo posto (`export-pagina.css`).
export const PRINT_MARK = "data-print-mark";

/// Dà a ogni voce di elenco della resa il suo segno. Le voci nascoste (un
/// compito fatto tolto) non contano nella numerazione. Torna quante voci ha
/// segnato.
export function applyListMarks(page: HTMLElement, changes: ContentChanges): number {
  let marked = 0;
  for (const list of page.querySelectorAll<HTMLUListElement | HTMLOListElement>(".markdown-rendered :is(ul, ol)")) {
    if (list.closest("svg, [hidden]")) continue;
    const ordered = list instanceof HTMLOListElement;
    let next = ordered ? list.start : 1;
    for (const item of list.children) {
      if (!(item instanceof HTMLLIElement) || item.hidden) continue;
      if (ordered && item.hasAttribute("value")) next = item.value;
      const number = next++;
      if (item.classList.contains("task") || getComputedStyle(item).listStyleType === "none") continue;
      const mark = ordered ? numberMark(number) : bulletMark();
      item.prepend(mark);
      changes.add(mark);
      changes.attribute(item, PRINT_MARK, ordered ? "numero" : "punto");
      marked++;
    }
  }
  return marked;
}

function bulletMark(): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "print-mark");
  svg.setAttribute("viewBox", "0 0 2 2");
  svg.setAttribute("aria-hidden", "true");
  const dot = document.createElementNS(SVG, "circle");
  dot.setAttribute("cx", "1");
  dot.setAttribute("cy", "1");
  dot.setAttribute("r", "1");
  svg.append(dot);
  return svg;
}

function numberMark(number: number): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = "print-mark";
  span.textContent = `${number}.`;
  return span;
}
