// Il campione di una penna salvata (`inkSwatch` del prototipo, `PLAN-ui/src/ink-core.js` 357-362):
// la figura della penna, il suo spessore e il suo colore in un quadratino di 22 px. Il tratto lo
// disegna la catena dell'inchiostro dell'app (`penBrush`, `inkPath`), come l'anteprima delle penne
// dei disegni, non `ink-core.js`: il campione somiglia al tratto che la penna fa davvero.
import { inkPath } from "../../ink/outline";
import { penBrush, penLook, type PenId } from "../../ink/pens";
import { quantizeInk } from "../../ink/sample";

const SVG_NS = "http://www.w3.org/2000/svg";

/// I punti del prototipo, nel quadratino 22 × 22.
const POINTS: readonly (readonly [number, number])[] = [
  [3, 15],
  [7, 11.5],
  [11, 13.5],
  [15, 9],
  [19, 10.5],
];
/// La pressione lungo il campione delle penne che la sentono (stilografica e pennello): il
/// prototipo allarga il tratto di 0,6 … 1,3 volte, qui la pressione sale e scende allo stesso modo.
const PRESSURE = [0.45, 0.85, 1, 0.75, 0.5];
/// Quanti punti fra due del prototipo: la curva passa per tutti, senza spigoli.
const STEPS = 4;

/// I punti del campione, lisciati con Catmull-Rom, e la loro pressione.
function samples(presses: boolean): { x: number; y: number; p: number; t: number }[] {
  const out: { x: number; y: number; p: number; t: number }[] = [];
  const at = (i: number): readonly [number, number] => POINTS[Math.max(0, Math.min(POINTS.length - 1, i))]!;
  for (let i = 0; i < POINTS.length - 1; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < STEPS; k++) {
      const u = k / STEPS;
      const u2 = u * u;
      const u3 = u2 * u;
      const x = 0.5 * (2 * p1[0] + (p2[0] - p0[0]) * u + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * u2 + (3 * p1[0] - p0[0] - 3 * p2[0] + p3[0]) * u3);
      const y = 0.5 * (2 * p1[1] + (p2[1] - p0[1]) * u + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * u2 + (3 * p1[1] - p0[1] - 3 * p2[1] + p3[1]) * u3);
      const p = presses ? PRESSURE[i]! + (PRESSURE[i + 1]! - PRESSURE[i]!) * u : 0.5;
      out.push({ x, y, p, t: out.length * 16 });
    }
  }
  const [lx, ly] = POINTS[POINTS.length - 1]!;
  out.push({ x: lx, y: ly, p: presses ? PRESSURE[PRESSURE.length - 1]! : 0.5, t: out.length * 16 });
  return out;
}

/// Il campione di `pen` (`highlighter` per l'evidenziatore), spesso `size` punti, del colore
/// `color` come sta sulla carta. Lo spessore si stringe come nel prototipo: l'evidenziatore a
/// 0,42, il pennello a 0,55, sempre fra 1 e 6 px, così ogni penna si legge nel quadratino.
export function penSwatch(pen: PenId, size: number, color: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "ink-sw");
  svg.dataset.pen = pen;
  svg.setAttribute("viewBox", "0 0 22 22");
  svg.setAttribute("width", "22");
  svg.setAttribute("height", "22");
  svg.setAttribute("aria-hidden", "true");
  const factor = pen === "highlighter" ? 0.42 : pen === "brush" ? 0.55 : 1;
  const width = Math.min(6, Math.max(1, size * factor));
  const presses = pen === "fountain" || pen === "brush";
  const path = document.createElementNS(SVG_NS, "path");
  const brush = penBrush(pen, width, presses);
  path.setAttribute("d", inkPath(quantizeInk(samples(presses), 100), brush));
  path.setAttribute("fill", color);
  // La trasparenza della penna, come il suo tratto sulla carta (l'evidenziatore, il pennarello).
  const covers = penLook(brush, pen === "highlighter" ? "highlighter" : "pen").opacity;
  if (covers < 1) path.setAttribute("fill-opacity", String(covers));
  svg.append(path);
  return svg;
}
