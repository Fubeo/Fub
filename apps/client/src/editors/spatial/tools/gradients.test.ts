// Le sfumature degli oggetti: come si leggono nella scena, di chi sono, il
// riassunto per il pannello e il colore medio.

import { describe, expect, it } from "vitest";
import { FIDELITY } from "../../../../bench/fidelity-corpus";
import type { Point } from "../scene/matrix";
import { doc } from "../scene/test-support";
import { averageColor, defaultPlace, gradientSummary, paintedParts, placeAngle, type GradientPlace, type GradientStop, type PaintChannel, type Painted } from "./gradients";
import { LAYER, open, type Opened } from "./test-support";

const RECT = (id: string, extra = ' fill="#d55e00"'): string => `<rect id="${id}" x="10" y="20" width="40" height="20"${extra}/>`;
const DEFS = (inner: string): string => `<defs id="fub-defs">${inner}</defs>`;
const LINEAR = (id: string, extra = ' fub:role="private" gradientUnits="userSpaceOnUse" x1="10" y1="30" x2="50" y2="30"'): string =>
  `<linearGradient id="${id}"${extra}><stop offset="0" stop-color="#0072b2"/><stop offset="1" stop-color="#ffffff"/></linearGradient>`;

const near = (p: Point, q: Point, digits = 2): void => {
  expect(p[0]).toBeCloseTo(q[0], digits);
  expect(p[1]).toBeCloseTo(q[1], digits);
};

const nearPlace = (a: GradientPlace | null, b: GradientPlace | null): void => {
  expect(a).not.toBeNull();
  expect(b).not.toBeNull();
  expect(a!.kind).toBe(b!.kind);
  if (a!.kind === "linear" && b!.kind === "linear") {
    near(a!.start, b!.start);
    near(a!.end, b!.end);
    // La riga di uguale colore: la stessa direzione.
    const u = [a!.across[0] - a!.start[0], a!.across[1] - a!.start[1]];
    const v = [b!.across[0] - b!.start[0], b!.across[1] - b!.start[1]];
    expect(Math.abs(u[0]! * v[1]! - u[1]! * v[0]!) / (Math.hypot(u[0]!, u[1]!) * Math.hypot(v[0]!, v[1]!))).toBeLessThan(1e-3);
  } else if (a!.kind === "radial" && b!.kind === "radial") {
    near(a!.center, b!.center);
    near(a!.a, b!.a);
    near(a!.b, b!.b);
    near(a!.focus, b!.focus);
  }
};

/// Le parti del disegno che mostrano `channel`.
const painted = (opened: Opened, channel: PaintChannel = "fill"): Painted[] => paintedParts(opened.engine.model!, opened.reindex().units, channel);

describe("una sfumatura si legge", () => {
  it("lineare, coi punti, dove sta e di chi è", () => {
    const opened = open(doc(`${DEFS(LINEAR("rg"))}${LAYER}${RECT("oa", ' fill="url(#rg) #80b9d8"')}</g>`));
    const [part] = painted(opened);
    expect(part!.gradient).toMatchObject({
      id: "rg",
      own: true,
      look: {
        kind: "linear",
        spread: "pad",
        stops: [
          { offset: 0, color: "#0072b2", opacity: 1 },
          { offset: 1, color: "#ffffff", opacity: 1 },
        ],
      },
    });
    nearPlace(part!.gradient!.place, { kind: "linear", start: [10, 30], end: [50, 30], across: [10, 70] });
  });

  it("radiale, con una trasformazione che la schiaccia", () => {
    const radial = '<radialGradient id="rg" fub:role="private" gradientUnits="userSpaceOnUse" cx="30" cy="30" r="20" gradientTransform="matrix(1 0 0 0.5 0 15)"><stop offset="0" stop-color="#0072b2"/><stop offset="1" stop-color="#ffffff"/></radialGradient>';
    const opened = open(doc(`${DEFS(radial)}${LAYER}${RECT("oa", ' fill="url(#rg)"')}</g>`));
    nearPlace(painted(opened)[0]!.gradient!.place, { kind: "radial", center: [30, 30], a: [50, 30], b: [30, 40], focus: [30, 30] });
  });

  it("nelle coordinate dell'oggetto, che la porta con sé", () => {
    const opened = open(doc(`${DEFS(LINEAR("rg"))}${LAYER}${RECT("oa", ' fill="url(#rg)" transform="translate(5 5) rotate(30)"')}</g>`));
    const [part] = painted(opened);
    nearPlace(part!.gradient!.place, defaultPlace("linear", part!.matrix, part!.box));
  });

  it("nel contorno, senza che il riempimento la mostri", () => {
    const opened = open(doc(`${DEFS(LINEAR("rg"))}${LAYER}${RECT("oa", ' fill="#d55e00" stroke="url(#rg) #000000" stroke-width="2"')}</g>`));
    expect(painted(opened, "fill")[0]!.gradient).toBeNull();
    expect(painted(opened, "stroke")[0]!.gradient!.own).toBe(true);
  });
});

describe("una sfumatura che non è soltanto sua", () => {
  it("condivisa fra due oggetti", () => {
    const opened = open(doc(`${DEFS(LINEAR("rg", ' fub:role="shared" gradientUnits="userSpaceOnUse" x1="10" y1="30" x2="50" y2="30"'))}${LAYER}${RECT("oa", ' fill="url(#rg)"')}${RECT("ob", ' fill="url(#rg)"')}</g>`));
    expect(painted(opened).map((part) => part.gradient!.own)).toEqual([false, false]);
  });

  it("privata ma usata anche dall'altro colore, o ereditata", () => {
    const opened = open(doc(`${DEFS(LINEAR("rg"))}${LAYER}${RECT("oa", ' fill="url(#rg)" stroke="url(#rg)"')}</g>`));
    expect(painted(opened)[0]!.gradient!.own).toBe(false);
    const inherited = open(doc(`${DEFS(LINEAR("rg"))}${LAYER}<g id="og" fill="url(#rg)">${RECT("oa", "")}</g></g>`));
    expect(painted(inherited)[0]!.gradient!.own).toBe(false);
  });

  it("nelle unità del riquadro, si legge sul riquadro", () => {
    const opened = open(doc(`${DEFS('<linearGradient id="rg" x2="0" y2="1"><stop offset="0" stop-color="#0072b2"/><stop offset="100%" stop-color="#ffffff"/></linearGradient>')}${LAYER}${RECT("oa", ' fill="url(#rg)"')}</g>`));
    const [part] = painted(opened);
    expect(part!.gradient!.own).toBe(false);
    nearPlace(part!.gradient!.place, { kind: "linear", start: [10, 20], end: [10, 40], across: [-30, 20] });
  });
});

describe("il riassunto per la sezione Sfumatura", () => {
  it("dice tipo, punti e angolo comuni, e quante parti hanno una sfumatura", () => {
    const opened = open(doc(`${DEFS(LINEAR("rg"))}${LAYER}${RECT("oa", ' fill="url(#rg)"')}${RECT("ob")}</g>`));
    const summary = gradientSummary(painted(opened));
    expect(summary).toMatchObject({ count: 2, gradients: 1, kind: "linear", angle: 0 });
    expect(summary.stops).toEqual([
      { offset: 0, color: "#0072b2", opacity: 1 },
      { offset: 1, color: "#ffffff", opacity: 1 },
    ]);
  });

  it("punti, tipi e angoli diversi sono misti; senza sfumature non c'è niente", () => {
    const VERTICAL = ' fub:role="private" gradientUnits="userSpaceOnUse" x1="30" y1="20" x2="30" y2="40"';
    const other = `<linearGradient id="rh"${VERTICAL}><stop offset="0" stop-color="#000000"/><stop offset="1" stop-color="#ffffff"/></linearGradient>`;
    const opened = open(doc(`${DEFS(LINEAR("rg") + other)}${LAYER}${RECT("oa", ' fill="url(#rg)"')}${RECT("ob", ' fill="url(#rh)"')}</g>`));
    expect(gradientSummary(painted(opened))).toMatchObject({ count: 2, gradients: 2, kind: "linear", stops: null, angle: null });
    const solid = open(doc(`${LAYER}${RECT("oa")}</g>`));
    expect(gradientSummary(painted(solid))).toEqual({ count: 1, gradients: 0, kind: null, stops: null, angle: null });
  });
});

describe("dove sta", () => {
  const LINE: GradientPlace = { kind: "linear", start: [0, 0], end: [10, 0], across: [0, 10] };

  it("l'angolo", () => {
    expect(placeAngle(LINE)).toBe(0);
    expect(placeAngle({ ...LINE, end: [-10, 0] })).toBe(180);
    expect(placeAngle({ ...LINE, end: [0, -10] })).toBe(-90);
  });

  it("dove nasce, anche su un riquadro senza larghezza", () => {
    nearPlace(defaultPlace("linear", [1, 0, 0, 1, 0, 0], { min: [5, 0], max: [5, 10] }), { kind: "linear", start: [5, 0], end: [5, 10], across: [-5, 0] });
    nearPlace(defaultPlace("radial", [1, 0, 0, 1, 0, 0], { min: [5, 0], max: [5, 10] }), { kind: "radial", center: [5, 5], a: [10, 5], b: [5, 10], focus: [5, 5] });
    expect(defaultPlace("linear", [1, 0, 0, 1, 0, 0], { min: [5, 5], max: [5, 5] })).toBeNull();
    expect(defaultPlace("linear", [1, 0, 0, 1, 0, 0], null)).toBeNull();
  });
});

describe("i punti", () => {
  const TWO: GradientStop[] = [
    { offset: 0, color: "#000000", opacity: 1 },
    { offset: 1, color: "#ffffff", opacity: 0 },
  ];

  it("il ripiego è la media dei colori pesata sull'opacità", () => {
    expect(averageColor(TWO)).toBe("#555555");
    expect(averageColor([{ offset: 0, color: "#d55e00", opacity: 1 }, { offset: 1, color: "#d55e00", opacity: 0 }])).toBe("#d55e00");
    expect(averageColor([{ offset: 0.5, color: "#ffffff", opacity: 1 }])).toBe("#ffffff");
    expect(
      averageColor([
        { offset: 0, color: "#ff0000", opacity: 0 },
        { offset: 1, color: "#0000ff", opacity: 0 },
      ]),
    ).toBe("#800080");
    // I capi pieni contano.
    expect(
      averageColor([
        { offset: 0.5, color: "#000000", opacity: 1 },
        { offset: 0.5, color: "#ffffff", opacity: 1 },
      ]),
    ).toBe("#808080");
  });
});

describe("il banco di fedeltà", () => {
  it("ha le sfumature come le scrive l'editor: sue, che si leggono, col loro ripiego", () => {
    const opened = open(FIDELITY.find((scene) => scene.id === "sfumature")!.text);
    const parts = [...painted(opened), ...painted(opened, "stroke")].filter((part) => part.value.startsWith("url("));
    expect(parts.map((part) => part.gradient?.id).sort()).toEqual(["g1", "g2", "g3", "g4", "g5", "g6", "g7"]);
    for (const part of parts) {
      expect(part.gradient!.own).toBe(true);
      expect(part.gradient!.place).not.toBeNull();
      expect(part.value).toBe(`url(#${part.gradient!.id}) ${averageColor(part.gradient!.look.stops)}`);
    }
  });
});
