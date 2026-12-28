import { describe, expect, it } from "vitest";
import { col, exvAway, exvBounds, exvParts, num } from "./exv-render";
import type { ExvScene } from "./exv-scene";

const labels = { frame: "Cornice", image: "Immagine", embed: "Pagina incorporata" };
const hand = { hand: true, key: "d1" };
const clean = { hand: false, key: "d1" };

const scene: ExvScene = {
  elements: [
    { id: "r1", type: "rectangle", x: 0, y: 0, width: 100, height: 40, seed: 7, roughness: 1, backgroundColor: "#ffc9c9", fillStyle: "hachure", boundElements: [{ type: "text", id: "t1" }] },
    { id: "t1", type: "text", x: 10, y: 10, width: 80, height: 20, text: "Dentro <b>", containerId: "r1", verticalAlign: "middle", textAlign: "center" },
    { id: "a1", type: "arrow", x: 0, y: 60, points: [[0, 0], [80, 0]], endArrowhead: "arrow" },
    { id: "f1", type: "freedraw", x: 0, y: 90, points: [[0, 0], [5, 5], [10, 0], [15, 5]] },
    { id: "x1", type: "ellipse", x: 0, y: 0, width: 10, height: 10, isDeleted: true },
    { id: "t2", type: "text", x: 200, y: 0, width: 50, height: 20, text: "Solo" },
  ],
};

describe("exv-render", () => {
  it("un gruppo per ogni elemento vivo; il testo contenuto si disegna con la sua forma", () => {
    const { parts } = exvParts(scene, hand, labels);
    expect(parts.map(([id]) => id)).toEqual(["r1", "a1", "f1", "t2"]);
    const rect = parts[0]![1];
    expect(rect).toContain("Dentro &lt;b&gt;");
    expect(rect).not.toContain("<b>");
    expect(parts[1]![1]).toMatch(/<path d="M[^"]+" fill="none"/);
  });

  it("il tratto a mano è fisso per seme, e il tratteggio entra nelle defs", () => {
    const a = exvParts(scene, hand, labels);
    const b = exvParts(scene, hand, labels);
    expect(a.parts[0]![1]).toBe(b.parts[0]![1]);
    expect(a.defs).toContain('id="d1-hachureffc9c9"');
    expect(a.parts[0]![1]).toContain("url(#d1-hachureffc9c9)");
    const c = exvParts(scene, clean, labels);
    expect(c.defs).toBe("");
    expect(c.parts[0]![1]).toContain('fill="#ffc9c9"');
  });

  it("un valore ostile del file non esce dall'attributo", () => {
    expect(col('red" onload="x')).toBe("#1e1e1e");
    expect(num("1e3")).toBe(1000);
    expect(num("x", 5)).toBe(5);
    const bad: ExvScene = { elements: [{ id: "q", type: "rectangle", x: '1" onclick="y', y: 0, width: 5, height: 5, strokeColor: "url(javascript:1)" }] };
    const html = exvParts(bad, clean, labels).parts[0]![1];
    expect(html).not.toContain("onclick");
    expect(html).not.toContain("javascript");
  });

  it("il riquadro conta la rotazione e ignora una scena vuota", () => {
    expect(exvBounds([])).toBeNull();
    const b = exvBounds([{ id: "r", type: "rectangle", x: 0, y: 0, width: 10, height: 10, angle: Math.PI / 4 }])!;
    expect(b[0]).toBeCloseTo(5 - Math.SQRT2 * 5);
    expect(b[2]).toBeCloseTo(5 + Math.SQRT2 * 5);
  });

  it("l'opacità si vede anche in un testo, una cornice e un'immagine", () => {
    const half = (id: string, type: string, extra = {}) => ({ id, type, x: 0, y: 0, width: 50, height: 20, opacity: 40, ...extra });
    const { parts } = exvParts({ elements: [half("t", "text", { text: "a" }), half("f", "frame"), half("i", "image"), half("r", "rectangle"), half("p", "text", { text: "b", opacity: 100 })] }, clean, labels);
    expect(parts.map(([id, html]) => [id, (html.match(/ opacity="0.4"/g) ?? []).length])).toEqual([["t", 1], ["f", 1], ["i", 1], ["r", 1], ["p", 0]]);
  });

  it("nascosta una forma, se ne va anche il testo che porta", () => {
    const hidden = new Set(["r1"]);
    expect(scene.elements.filter((e) => exvAway(e, hidden)).map((e) => e.id)).toEqual(["r1", "t1"]);
  });
});
