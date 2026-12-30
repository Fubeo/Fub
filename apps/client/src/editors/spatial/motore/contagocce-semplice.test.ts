import { describe, expect, it, vi } from "vitest";
import { open } from "../tools/test-support";
import { applyEyedropperSample, normalizeEyedropperPaint, readEyedropperSample, unitInsideSelection } from "./contagocce-semplice";

function buildScene(body: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" width="200" height="200">${body}</svg>`;
  const opened = open(svg);
  return { model: opened.engine.model!, index: opened.index };
}

describe("motore/contagocce-semplice (Piano 8 T4)", () => {
  it("legge riempimento, contorno, spessore, currentColor e oggetto più in alto dentro un gruppo; salta bloccati, nascosti e immagini", () => {
    const { model, index } = buildScene(`
      <g id="l1" fub:layer="Livello 1">
        <g id="grp">
          <rect id="r0" x="10" y="10" width="50" height="50" fill="#111111" stroke="#222222" stroke-width="2" />
          <rect id="r1" x="10" y="10" width="50" height="50" fill="#2255aa" stroke="#cc3300" stroke-width="4" />
          <rect id="hidden" x="10" y="10" width="50" height="50" fill="#00ff00" display="none" />
          <rect id="locked" x="10" y="10" width="50" height="50" fill="#ffff00" fub:locked="true" />
        </g>
        <image id="img" x="100" y="10" width="40" height="40" href="data:image/png;base64," />
      </g>
    `);

    const picked = readEyedropperSample(model, index, [10, 25], 4, "#2255aa");
    expect(picked).not.toBeNull();
    expect(picked?.unit.key).toBe("r1");
    expect(picked?.fill).toBe("#2255aa");
    expect(picked?.stroke).toBe("#cc3300");
    expect(picked?.strokeWidth).toBe(4);
    expect(normalizeEyedropperPaint("currentColor", picked!.unit.node, "#336699")).toBe("#336699");

    // Clic sul vuoto o su un'immagine: nessun campione.
    expect(readEyedropperSample(model, index, [190, 190], 4)).toBeNull();
    expect(readEyedropperSample(model, index, [120, 25], 4)).toBeNull();
  });

  it("applica alla selezione se il clic cade fuori, aggiorna lo stile se cade dentro o senza selezione, e annuncia sul vuoto", () => {
    const { model, index } = buildScene(`
      <rect id="a" x="10" y="10" width="40" height="40" fill="none" stroke="#114488" stroke-width="3" />
      <rect id="b" x="80" y="10" width="40" height="40" fill="#dd4422" stroke="none" />
    `);
    const sampleA = readEyedropperSample(model, index, [10, 20], 4)!;
    const sampleB = readEyedropperSample(model, index, [95, 20], 4)!;

    // 1. Vuoto -> avviso esatto del prototipo.
    const announceEmpty = vi.fn();
    expect(applyEyedropperSample({
      selection: [],
      isInsideSelection: () => false,
      applyToSelection: vi.fn(),
      applyToDrawingStyle: vi.fn(),
      announce: announceEmpty,
    }, null)).toBe("empty");
    expect(announceEmpty).toHaveBeenCalledWith("Niente sotto il contagocce: tocca una forma colorata.");

    // 2. Selezione su `a`, clic fuori su `b` -> applica a selezione.
    const applyToSelection = vi.fn();
    const applyToStyle = vi.fn();
    expect(applyEyedropperSample({
      selection: ["a"],
      isInsideSelection: (u) => unitInsideSelection(u, ["a"]),
      applyToSelection,
      applyToDrawingStyle: applyToStyle,
      announce: vi.fn(),
    }, sampleB)).toBe("applied-to-selection");
    expect(applyToSelection).toHaveBeenCalledWith(sampleB);
    expect(applyToStyle).not.toHaveBeenCalled();

    // 3. Selezione su `a`, clic DENTRO `a` -> aggiorna lo stile di disegno (vuoto perché fill === "none").
    const applyToStyleInside = vi.fn();
    expect(applyEyedropperSample({
      selection: ["a"],
      isInsideSelection: (u) => unitInsideSelection(u, ["a"]),
      applyToSelection: vi.fn(),
      applyToDrawingStyle: applyToStyleInside,
      announce: vi.fn(),
    }, sampleA)).toBe("picked-for-style");
    expect(applyToStyleInside).toHaveBeenCalledWith({
      color: "#114488",
      fillMode: "empty",
      strokeWidth: 3,
    });

    // 4. Nessuna selezione, clic su `b` (forma riempita) -> fillMode "solid".
    const applyToStyleFilled = vi.fn();
    expect(applyEyedropperSample({
      selection: [],
      isInsideSelection: () => false,
      applyToSelection: vi.fn(),
      applyToDrawingStyle: applyToStyleFilled,
      announce: vi.fn(),
    }, sampleB)).toBe("picked-for-style");
    expect(applyToStyleFilled).toHaveBeenCalledWith({
      color: "#dd4422",
      fillMode: "solid",
      strokeWidth: null,
    });
  });

  it("di una sfumatura e di un campione prende il colore, anche se l'id somiglia a un colore", () => {
    const { model, index } = buildScene(`<defs id="fub-defs">
        <linearGradient id="fab123"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></linearGradient>
        <linearGradient id="cade12" fub:role="swatch" fub:name="Mare" gradientUnits="userSpaceOnUse"><stop stop-color="#009e73"/></linearGradient>
      </defs><g id="l1" fub:layer="Livello 1">
        <rect id="a" x="10" y="10" width="40" height="40" fill="url(#fab123)" stroke="none" />
        <rect id="b" x="80" y="10" width="40" height="40" fill="url(#cade12) #111111" stroke="none" />
        <rect id="c" x="150" y="10" width="40" height="40" fill="url(#fab123) #abcdef" stroke="none" /></g>`);
    const at = (x: number) => readEyedropperSample(model, index, [x, 25], 4)!;
    expect(at(25).fill).toBe("#800080");
    expect(at(25).paint.fill).toBe("url(#fab123)");
    expect(at(95).fill).toBe("#009e73");
    expect(at(165).fill).toBe("#abcdef");
    expect(at(165).paint.fill).toBe("url(#fab123) #abcdef");
  });
});
