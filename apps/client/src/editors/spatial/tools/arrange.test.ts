// Disporre gli oggetti: le operazioni di ogni comando, che il motore le
// accetta così come sono, che ciò che si vede resta dove era e che un
// annulla riporta il testo identico.

import { describe, expect, it } from "vitest";
import { doc, HEAD } from "../scene/test-support";
import type { Op } from "../scene/ops";
import { elementChildren, rawOf, type ContainerNode } from "../scene/model";
import { alignOps, boundsOf, distributeOps, duplicateOps, elemOf, groupOps, isLink, linkOps, linkTarget, nodeOf, orderOps, relinkOps, ungroupOps, unlinkOps, unwrappable, type Arranged } from "./arrange";
import { gesture, NewIds } from "./edit";
import type { SceneIndex, Unit } from "./hit";
import { LAYER, open, type Opened } from "./test-support";
import { attrOf } from "./tip-support";

const ids = (opened: Opened): NewIds => new NewIds((id) => opened.engine.holder(id) !== null);

/// Applica `arranged` e verifica che un annulla riporti il testo di prima.
function applied(opened: Opened, arranged: Arranged): SceneIndex {
  const before = opened.engine.text;
  const outcome = opened.engine.apply(gesture(arranged.ops)!);
  if (outcome.outcome !== "applied") throw new Error(`rifiutato: ${outcome.detail}`);
  const after = opened.engine.text;
  const back = opened.engine.undo(outcome.undo);
  expect(back.outcome).toBe("applied");
  expect(opened.engine.text).toBe(before);
  const redo = opened.engine.apply(gesture(arranged.ops)!);
  expect(redo.outcome).toBe("applied");
  expect(opened.engine.text).toBe(after);
  return opened.reindex();
}

const keys = (index: SceneIndex): string[] => index.units.map((unit) => unit.key);
const units = (opened: Opened, ...wanted: string[]): Unit[] => opened.index.units.filter((unit) => wanted.includes(unit.key));

const RECT = (id: string, x: number, y = 0, extra = ""): string => `<rect id="${id}" x="${x}" y="${y}" width="10" height="10"${extra}/>`;

describe("duplicare", () => {
  it("mette la copia sopra l'originale, spostata, con un id nuovo", () => {
    const opened = open(doc(`${LAYER}${RECT("oaaaaaaaa", 0)}${RECT("obbbbbbbb", 20)}</g>`));
    const arranged = duplicateOps(opened.engine.model!, units(opened, "oaaaaaaaa"), 16, 16, ids(opened))!;
    const [copy] = arranged.keys;
    expect(copy).toMatch(/^o[a-z0-9]{8}$/);
    expect(arranged.ops).toEqual([
      {
        op: "add",
        parent: "l1",
        pos: { after: "oaaaaaaaa" },
        elem: { tag: "rect", attrs: { id: copy, x: "0", y: "0", width: "10", height: "10", transform: "matrix(1 0 0 1 16 16)" } },
      },
    ]);
    const index = applied(opened, arranged);
    expect(keys(index)).toEqual(["oaaaaaaaa", copy, "obbbbbbbb"]);
    expect(index.get(copy!)!.bounds).toEqual({ min: [16, 16], max: [26, 26] });
  });

  it("mette le copie in blocco sopra l'originale più in alto del livello, nell'ordine degli originali", () => {
    const opened = open(doc(`${LAYER}${RECT("oaaaaaaaa", 0)}${RECT("oxxxxxxxx", 20)}${RECT("obbbbbbbb", 40)}</g>`));
    const arranged = duplicateOps(opened.engine.model!, units(opened, "oaaaaaaaa", "obbbbbbbb"), 5, 0, ids(opened))!;
    const index = applied(opened, arranged);
    expect(keys(index)).toEqual(["oaaaaaaaa", "oxxxxxxxx", "obbbbbbbb", ...arranged.keys]);
    expect(arranged.keys.map((key) => index.get(key)!.bounds!.min[0])).toEqual([5, 45]);
  });

  it("dà id nuovi a tutto il gruppo copiato, e un id all'originale che non l'aveva", () => {
    const opened = open(doc(`${LAYER}<g><title>Casa</title>${RECT("oaaaaaaaa", 0)}<rect x="20" y="0" width="5" height="5"/></g></g>`));
    const arranged = duplicateOps(opened.engine.model!, opened.index.units, 0, 10, ids(opened))!;
    expect(arranged.ops[0]).toMatchObject({ op: "ident", path: [0, 0], tag: "g" });
    const index = applied(opened, arranged);
    expect(index.units).toHaveLength(2);
    const text = opened.engine.text;
    expect(text.match(/id="oaaaaaaaa"/g)).toHaveLength(1);
    expect(text.match(/<title>Casa<\/title>/g)).toHaveLength(2);
    // Il motore vuole un id su ogni elemento aggiunto: il figlio che non ne
    // aveva lo riceve nella copia, non nell'originale.
    expect(text.match(/<rect x="20"/g)).toHaveLength(1);
    expect(text).toMatch(/<rect id="o[a-z0-9]{8}" x="20"/);
  });

  it("copia un tratto, un testo con le sue righe e un collegamento con i loro attributi", () => {
    const opened = open(doc(
      `${LAYER}<text id="otttttttt" x="0" y="20" font-size="12"><tspan x="0" dy="0">Uno &amp; due</tspan><tspan x="0" dy="14">tre</tspan></text>`
        + `<a id="olllllllll" href="Nota.md">${RECT("oaaaaaaaa", 0)}</a></g>`,
    ));
    const model = opened.engine.model!;
    expect(elemOf(nodeOf(model, opened.index.get("otttttttt")!))).toEqual({
      tag: "text",
      attrs: { id: "otttttttt", x: "0", y: "20", "font-size": "12" },
      children: [
        { tag: "tspan", attrs: { x: "0", dy: "0" }, text: "Uno & due" },
        { tag: "tspan", attrs: { x: "0", dy: "14" }, text: "tre" },
      ],
    });
    const arranged = duplicateOps(model, opened.index.units, 0, 30, ids(opened))!;
    applied(opened, arranged);
    expect(opened.engine.text.match(/Uno &amp; due/g)).toHaveLength(2);
    expect(opened.engine.text.match(/href="Nota.md"/g)).toHaveLength(2);
  });

  it("copia una riga coi suoi pezzi", () => {
    const opened = open(doc(
      `${LAYER}<text id="otttttttt" x="0" y="20"><tspan x="0" dy="0">Uno <tspan font-weight="bold" font-style="italic">&amp;</tspan> due</tspan></text></g>`,
    ));
    const model = opened.engine.model!;
    expect(elemOf(nodeOf(model, opened.index.get("otttttttt")!))).toEqual({
      tag: "text",
      attrs: { id: "otttttttt", x: "0", y: "20" },
      children: [{ tag: "tspan", attrs: { x: "0", dy: "0" }, runs: ["Uno ", { text: "&", attrs: { "font-weight": "bold", "font-style": "italic" } }, " due"] }],
    });
    applied(opened, duplicateOps(model, opened.index.units, 0, 30, ids(opened))!);
    expect(opened.engine.text.match(/<tspan x="0" dy="0">Uno <tspan font-weight="bold" font-style="italic">&amp;<\/tspan> due<\/tspan>/g)).toHaveLength(2);
  });

  it("non copia un oggetto con parti estranee", () => {
    const opened = open(doc(`${LAYER}<g id="ogggggggg">${RECT("oaaaaaaaa", 0)}<use href="#oaaaaaaaa"/></g></g>`));
    expect(duplicateOps(opened.engine.model!, opened.index.units, 0, 10, ids(opened))).toBeNull();
  });
});

describe("duplicare con le risorse", () => {
  const STOP = '<stop offset="0" stop-color="#ffffff"/>';

  it("copia le risorse private una volta sola, e condivide le altre", () => {
    const opened = open(
      doc(
        `<defs id="fub-defs"><linearGradient id="rgggggggg" fub:role="private">${STOP}</linearGradient>` +
          `<linearGradient id="rhhhhhhhh" fub:role="shared">${STOP}</linearGradient>` +
          '<clipPath id="rcccccccc" fub:role="private"><circle cx="5" cy="5" r="5"/></clipPath></defs>' +
          `${LAYER}${RECT("oaaaaaaaa", 0, 0, ' fill="url(#rgggggggg)" stroke="url(#rhhhhhhhh)"')}` +
          `<g id="ogggggggg" clip-path="url(#rcccccccc)">${RECT("obbbbbbbb", 20, 0, ' fill="url(#rgggggggg)"')}</g></g>`,
      ),
    );
    const arranged = duplicateOps(opened.engine.model!, opened.index.units, 0, 30, ids(opened))!;
    applied(opened, arranged);
    const resources = elementChildren(opened.engine.holder("fub-defs") as ContainerNode);
    expect(resources.map((resource) => resource.facts.local)).toEqual(["linearGradient", "linearGradient", "clipPath", "linearGradient", "clipPath"]);
    const [gradient, clip] = resources.slice(3).map((resource) => resource.facts.id!);
    expect(gradient).toMatch(/^r[a-z0-9]{8}$/);
    // La copia è scritta come la scrive il motore, nella forma canonica.
    expect(rawOf(resources[3]!)).toBe(`<linearGradient id="${gradient}" fub:role="private">\n  ${STOP}\n</linearGradient>`);
    const [rect, group] = arranged.keys.map((key) => rawOf(opened.engine.holder(key)!));
    expect(rect).toContain(`fill="url(#${gradient})"`);
    expect(rect).toContain('stroke="url(#rhhhhhhhh)"');
    expect(group).toContain(`clip-path="url(#${clip})"`);
    expect(group).toContain(`fill="url(#${gradient})"`);
  });

  it("copia il tracciato privato di un testo su tracciato, e il textPath lo segue", () => {
    const opened = open(
      doc(
        '<defs id="fub-defs"><path id="rpppppppp" fub:role="private" d="M 0 50 L 100 50"/><path id="rqqqqqqqq" d="M 0 80 L 100 80"/></defs>' +
          `${LAYER}<text id="otttttttt"><textPath startOffset="10" href="#rpppppppp">Sul colle</textPath></text>` +
          '<text id="ouuuuuuuu"><textPath xlink:href="#rqqqqqqqq">Al mare</textPath></text></g>',
      ),
    );
    const arranged = duplicateOps(opened.engine.model!, opened.index.units, 0, 30, ids(opened))!;
    applied(opened, arranged);
    const resources = elementChildren(opened.engine.holder("fub-defs") as ContainerNode);
    expect(resources).toHaveLength(3);
    const copy = resources[2]!.facts.id!;
    expect(rawOf(resources[2]!)).toBe(`<path id="${copy}" fub:role="private" d="M 0 50 L 100 50"/>`);
    const [first, second] = arranged.keys.map((key) => rawOf(opened.engine.holder(key)!));
    expect(first).toContain(`<textPath startOffset="10" href="#${copy}">Sul colle</textPath>`);
    // Un tracciato che non è privato resta lo stesso.
    expect(second).toContain('<textPath xlink:href="#rqqqqqqqq">Al mare</textPath>');
  });

  it("crea la defs di FubDraw se il disegno non ha una defs con un id", () => {
    const opened = open(doc(`<defs><linearGradient id="rgggggggg" fub:role="private">${STOP}</linearGradient></defs>${LAYER}${RECT("oaaaaaaaa", 0, 0, ' fill="url(#rgggggggg)"')}</g>`));
    const arranged = duplicateOps(opened.engine.model!, opened.index.units, 0, 30, ids(opened))!;
    applied(opened, arranged);
    const [copy] = elementChildren(opened.engine.holder("fub-defs") as ContainerNode);
    expect(rawOf(opened.engine.holder(arranged.keys[0]!)!)).toContain(`fill="url(#${copy!.facts.id!})"`);
    expect(opened.engine.text.indexOf('<defs id="fub-defs">')).toBeLessThan(opened.engine.text.indexOf(LAYER));
  });
});

describe("l'ordine", () => {
  const SOURCE = doc(`${LAYER}${RECT("oaaaaaaaa", 0)}${RECT("obbbbbbbb", 1)}${RECT("occcccccc", 2)}${RECT("odddddddd", 3)}</g>`);

  const reordered = (order: Parameters<typeof orderOps>[3], ...chosen: string[]): string[] => {
    const opened = open(SOURCE);
    const arranged = orderOps(opened.engine.model!, opened.index, units(opened, ...chosen), order, ids(opened));
    return keys(applied(opened, arranged));
  };

  it("porta in primo piano, avanti, indietro e in fondo", () => {
    expect(reordered("front", "obbbbbbbb")).toEqual(["oaaaaaaaa", "occcccccc", "odddddddd", "obbbbbbbb"]);
    expect(reordered("forward", "obbbbbbbb")).toEqual(["oaaaaaaaa", "occcccccc", "obbbbbbbb", "odddddddd"]);
    expect(reordered("backward", "occcccccc")).toEqual(["oaaaaaaaa", "occcccccc", "obbbbbbbb", "odddddddd"]);
    expect(reordered("back", "occcccccc")).toEqual(["occcccccc", "oaaaaaaaa", "obbbbbbbb", "odddddddd"]);
  });

  it("muove più oggetti insieme, e un blocco sale di un posto intero", () => {
    expect(reordered("forward", "obbbbbbbb", "occcccccc")).toEqual(["oaaaaaaaa", "odddddddd", "obbbbbbbb", "occcccccc"]);
    expect(reordered("forward", "oaaaaaaaa", "occcccccc")).toEqual(["obbbbbbbb", "oaaaaaaaa", "odddddddd", "occcccccc"]);
    expect(reordered("back", "obbbbbbbb", "odddddddd")).toEqual(["obbbbbbbb", "odddddddd", "oaaaaaaaa", "occcccccc"]);
  });

  it("non scrive niente se l'ordine resta quello", () => {
    const opened = open(SOURCE);
    expect(orderOps(opened.engine.model!, opened.index, units(opened, "odddddddd"), "front", ids(opened)).ops).toEqual([]);
    expect(orderOps(opened.engine.model!, opened.index, units(opened, "oaaaaaaaa", "obbbbbbbb"), "backward", ids(opened)).ops).toEqual([]);
  });

  it("dà un id a chi non l'ha, e la selezione lo segue", () => {
    const opened = open(doc(`${LAYER}<rect x="0" y="0" width="5" height="5"/>${RECT("obbbbbbbb", 1)}</g>`));
    const arranged = orderOps(opened.engine.model!, opened.index, [opened.index.units[0]!], "front", ids(opened));
    const index = applied(opened, arranged);
    expect(arranged.keys[0]).toMatch(/^o[a-z0-9]{8}$/);
    expect(keys(index)).toEqual(["obbbbbbbb", arranged.keys[0]]);
  });

  it("dà un id anche a un oggetto scelto che resta fermo", () => {
    const opened = open(doc(`${LAYER}${RECT("oaaaaaaaa", 0)}<rect x="1" y="0" width="5" height="5"/>${RECT("occcccccc", 2)}</g>`));
    const chosen = [opened.index.units[0]!, opened.index.units[1]!];
    const arranged = orderOps(opened.engine.model!, opened.index, chosen, "front", ids(opened));
    const index = applied(opened, arranged);
    expect(keys(index)).toEqual(["occcccccc", ...arranged.keys]);
    expect(arranged.keys[0]).toBe("oaaaaaaaa");
    expect(index.get(arranged.keys[1]!)!.bounds).toEqual({ min: [1, 0], max: [6, 5] });
  });

  it("in un disegno senza livelli, in fondo vuol dire sopra il titolo e la carta", () => {
    const opened = open(doc(`<title>Prova</title><rect fub:role="paper" width="100" height="100" fill="#ffffff"/>${RECT("oaaaaaaaa", 0)}${RECT("obbbbbbbb", 1)}`));
    const arranged = orderOps(opened.engine.model!, opened.index, units(opened, "obbbbbbbb"), "back", ids(opened));
    expect(keys(applied(opened, arranged))).toEqual(["obbbbbbbb", "oaaaaaaaa"]);
    expect(opened.engine.text).toMatch(/<title>Prova<\/title><rect fub:role="paper"[^>]*\/>\s*<rect id="obbbbbbbb"/);
  });

  it("tiene ogni oggetto nel suo livello", () => {
    const opened = open(doc(`${LAYER}${RECT("oaaaaaaaa", 0)}${RECT("obbbbbbbb", 1)}</g><g id="l2" fub:layer="Due">${RECT("occcccccc", 2)}${RECT("odddddddd", 3)}</g>`));
    const arranged = orderOps(opened.engine.model!, opened.index, units(opened, "oaaaaaaaa", "occcccccc"), "front", ids(opened));
    expect(keys(applied(opened, arranged))).toEqual(["obbbbbbbb", "oaaaaaaaa", "odddddddd", "occcccccc"]);
  });

  it("dentro un gruppo, ordina fra i figli: il gruppo resta al suo posto", () => {
    const opened = open(doc(`${LAYER}${RECT("oxxxxxxxx", 9)}<g id="ogggggggg">${RECT("oaaaaaaaa", 0)}<rect x="1" y="0" width="5" height="5"/>${RECT("occcccccc", 2)}</g></g>`));
    const nested = [opened.index.get("oaaaaaaaa")!];
    const arranged = orderOps(opened.engine.model!, opened.index, nested, "front", ids(opened));
    const index = applied(opened, arranged);
    expect(keys(index)).toEqual(["oxxxxxxxx", "ogggggggg"]);
    expect(index.children(index.get("ogggggggg")!).map((unit) => unit.key)).toEqual(["@0.1.0", "occcccccc", "oaaaaaaaa"]);
    // In fondo, fra i figli: chi non ha id non ne riceve, perché nessuno lo
    // sposta, e nemmeno il gruppo.
    const back = orderOps(opened.engine.model!, index, [index.get("oaaaaaaaa")!], "back", ids(opened));
    expect(back.ops).toEqual([{ op: "move", target: "oaaaaaaaa", parent: "ogggggggg", pos: { first: true } }]);
  });
});

describe("raggruppare", () => {
  it("mette gli oggetti in un gruppo nuovo, al posto del più alto", () => {
    const opened = open(doc(`${LAYER}${RECT("oaaaaaaaa", 0)}${RECT("oxxxxxxxx", 20)}${RECT("obbbbbbbb", 40)}</g>`));
    const arranged = groupOps(opened.engine.model!, units(opened, "oaaaaaaaa", "obbbbbbbb"), ids(opened))!;
    const [group] = arranged.keys;
    const index = applied(opened, arranged);
    expect(keys(index)).toEqual(["oxxxxxxxx", group]);
    expect(index.get(group!)!.role).toBe("group");
    expect(index.get(group!)!.bounds).toEqual({ min: [0, 0], max: [50, 10] });
    expect(opened.engine.text).toMatch(new RegExp(`<g id="${group}">\\s*<rect id="oaaaaaaaa"[^>]*/>\\s*<rect id="obbbbbbbb"[^>]*/>\\s*</g>`));
  });

  it("rientra gli oggetti nel gruppo come il resto del file", () => {
    const opened = open(`${HEAD}\n  ${LAYER}\n    ${RECT("oaaaaaaaa", 0)}\n    ${RECT("obbbbbbbb", 40)}\n  </g>\n</svg>\n`);
    const arranged = groupOps(opened.engine.model!, opened.index.units, ids(opened))!;
    applied(opened, arranged);
    expect(opened.engine.text).toBe(
      `${HEAD}\n  ${LAYER}\n    <g id="${arranged.keys[0]}">\n      ${RECT("oaaaaaaaa", 0)}\n      ${RECT("obbbbbbbb", 40)}\n    </g>\n  </g>\n</svg>\n`,
    );
    const back = ungroupOps(opened.engine.model!, opened.reindex().units, ids(opened));
    applied(opened, back);
    expect(opened.engine.text).toBe(`${HEAD}\n  ${LAYER}\n    ${RECT("oaaaaaaaa", 0)}\n    ${RECT("obbbbbbbb", 40)}\n  </g>\n</svg>\n`);
  });

  it("lascia dov'è un oggetto che viene da un livello trasformato", () => {
    const opened = open(doc(`<g id="l1" fub:layer="Doppio" transform="scale(2)">${RECT("oaaaaaaaa", 5, 5)}</g><g id="l2" fub:layer="Due">${RECT("obbbbbbbb", 40)}</g>`));
    const before = opened.index.get("oaaaaaaaa")!.bounds;
    const arranged = groupOps(opened.engine.model!, opened.index.units, ids(opened))!;
    const index = applied(opened, arranged);
    expect(index.units).toHaveLength(1);
    expect(index.get(arranged.keys[0]!)!.bounds).toEqual({ min: [10, 0], max: [50, 30] });
    expect(before).toEqual({ min: [10, 10], max: [30, 30] });
    expect(opened.engine.text).toContain('<rect id="oaaaaaaaa" x="5" y="5" width="10" height="10" transform="matrix(2 0 0 2 0 0)"/>');
  });
});

describe("separare", () => {
  it("porta i figli al posto del gruppo, con la sua trasformazione e lo stile che ereditavano", () => {
    const opened = open(doc(
      `${LAYER}${RECT("oxxxxxxxx", 90)}<g id="ogggggggg" transform="translate(10 20)" fill="#d55e00" stroke-width="2"><title>Coppia</title>`
        + `${RECT("oaaaaaaaa", 0)}${RECT("obbbbbbbb", 20, 0, ' fill="#0072b2" transform="translate(1 1)"')}</g>${RECT("oyyyyyyyy", 90)}</g>`,
    ));
    const arranged = ungroupOps(opened.engine.model!, units(opened, "ogggggggg"), ids(opened));
    const index = applied(opened, arranged);
    expect(keys(index)).toEqual(["oxxxxxxxx", "oaaaaaaaa", "obbbbbbbb", "oyyyyyyyy"]);
    expect(new Set(arranged.keys)).toEqual(new Set(["oaaaaaaaa", "obbbbbbbb"]));
    expect(index.get("oaaaaaaaa")!.bounds).toEqual({ min: [10, 20], max: [20, 30] });
    expect(index.get("obbbbbbbb")!.bounds).toEqual({ min: [31, 21], max: [41, 31] });
    const text = opened.engine.text;
    expect(text).not.toContain("Coppia");
    expect(text).toContain('<rect id="oaaaaaaaa" x="0" y="0" width="10" height="10" fill="#d55e00" stroke-width="2" transform="matrix(1 0 0 1 10 20)"/>');
    expect(text).toContain('<rect id="obbbbbbbb" x="20" y="0" width="10" height="10" fill="#0072b2" stroke-width="2" transform="matrix(1 0 0 1 11 21)"/>');
  });

  it("moltiplica l'opacità del gruppo in quella dei figli", () => {
    const opened = open(doc(`${LAYER}<g id="ogggggggg" opacity="0.5">${RECT("oaaaaaaaa", 0, 0, ' opacity="0.4"')}${RECT("obbbbbbbb", 20)}</g></g>`));
    const arranged = ungroupOps(opened.engine.model!, opened.index.units, ids(opened));
    applied(opened, arranged);
    expect(opened.engine.text).toContain('<rect id="oaaaaaaaa" x="0" y="0" width="10" height="10" opacity="0.2"/>');
    expect(opened.engine.text).toContain('<rect id="obbbbbbbb" x="20" y="0" width="10" height="10" opacity="0.5"/>');
  });

  it("porta fuori anche una parte estranea, se il gruppo non ha niente da darle", () => {
    const opened = open(doc(`${LAYER}<g id="ogggggggg">${RECT("oaaaaaaaa", 0)}<use href="#oaaaaaaaa"/><rect x="30" y="0" width="5" height="5"/></g></g>`));
    const arranged = ungroupOps(opened.engine.model!, opened.index.units, ids(opened));
    const index = applied(opened, arranged);
    expect(opened.engine.text).not.toContain("ogggggggg");
    expect(opened.engine.text).toMatch(/<rect id="oaaaaaaaa"[^>]*\/>\s*<use href="#oaaaaaaaa"\/>\s*<rect id="o[a-z0-9]{8}" x="30"/);
    expect(index.units).toHaveLength(2);
  });

  it("porta fuori com'è una parte estranea anche da un gruppo trasformato: ciò che le serve per restare dov'era lo aggiunge l'editor", () => {
    const opened = open(doc(`${LAYER}<g id="ogggggggg" transform="translate(5 0)">${RECT("oaaaaaaaa", 0)}<use href="#oaaaaaaaa"/></g></g>`));
    applied(opened, ungroupOps(opened.engine.model!, opened.index.units, ids(opened)));
    expect(opened.engine.text).toContain(`${RECT("oaaaaaaaa", 0, 0, ' transform="matrix(1 0 0 1 5 0)"')}\n<use href="#oaaaaaaaa"/></g>`);
  });

  it("dà un id a un oggetto scelto senza, che i figli portati fuori spostano", () => {
    const opened = open(doc(`${LAYER}<g id="ogggggggg">${RECT("oaaaaaaaa", 0)}${RECT("obbbbbbbb", 20)}</g><rect x="50" y="0" width="5" height="5"/></g>`));
    const arranged = ungroupOps(opened.engine.model!, opened.index.units, ids(opened));
    const index = applied(opened, arranged);
    const named = arranged.keys.find((key) => key !== "oaaaaaaaa" && key !== "obbbbbbbb")!;
    expect(index.get(named)!.bounds).toEqual({ min: [50, 0], max: [55, 5] });
  });

  it("separa più gruppi in un passo, e lascia scelti gli altri oggetti", () => {
    const opened = open(doc(`${LAYER}<g id="og1111111">${RECT("oaaaaaaaa", 0)}</g>${RECT("oxxxxxxxx", 50)}<g id="og2222222">${RECT("obbbbbbbb", 20)}${RECT("occcccccc", 30)}</g></g>`));
    const arranged = ungroupOps(opened.engine.model!, opened.index.units, ids(opened));
    const index = applied(opened, arranged);
    expect(keys(index)).toEqual(["oaaaaaaaa", "oxxxxxxxx", "obbbbbbbb", "occcccccc"]);
    expect(new Set(arranged.keys)).toEqual(new Set(keys(index)));
  });
});

describe("separare con le risorse", () => {
  const DEFS =
    '<defs id="fub-defs"><clipPath id="rcccccccc"><circle cx="5" cy="5" r="5"/></clipPath>' +
    '<mask id="rmmmmmmmm"><rect x="0" y="0" width="1" height="1" fill="#ffffff"/></mask></defs>';

  it("lascia interi i gruppi con un ritaglio, una maschera o un filtro", () => {
    const opened = open(doc(`${DEFS}${LAYER}<g id="ogggggggg" clip-path="url(#rcccccccc)">${RECT("oaaaaaaaa", 0)}</g><g id="ohhhhhhhh">${RECT("obbbbbbbb", 20)}</g></g>`));
    const arranged = ungroupOps(opened.engine.model!, opened.index.units, ids(opened));
    applied(opened, arranged);
    expect(opened.engine.holder("ogggggggg")).not.toBeNull();
    expect(opened.engine.holder("ohhhhhhhh")).toBeNull();
    expect(unwrappable(opened.engine.model!, opened.reindex().get("ogggggggg")!)).toBe(false);
  });

  it.each(["mix-blend-mode:multiply", "isolation:isolate", "mix-blend-mode:screen;isolation:isolate"])("lascia intero un gruppo con %s, che vale per lui intero", (style) => {
    const opened = open(doc(`${LAYER}<g id="ogggggggg" style="${style}">${RECT("oaaaaaaaa", 0)}</g><g id="ohhhhhhhh">${RECT("obbbbbbbb", 20)}</g></g>`));
    applied(opened, ungroupOps(opened.engine.model!, opened.index.units, ids(opened)));
    expect(opened.engine.holder("ogggggggg")).not.toBeNull();
    expect(opened.engine.holder("ohhhhhhhh")).toBeNull();
  });

  it("separa un gruppo la cui fusione non fa niente", () => {
    const opened = open(doc(`${LAYER}<g id="ogggggggg" style="mix-blend-mode:normal;isolation:auto">${RECT("oaaaaaaaa", 0)}</g></g>`));
    applied(opened, ungroupOps(opened.engine.model!, opened.index.units, ids(opened)));
    expect(opened.engine.holder("ogggggggg")).toBeNull();
  });

  it("non toglie un collegamento con una maschera", () => {
    const opened = open(doc(`${DEFS}${LAYER}<a id="oaaaaaaaa" href="nota.md" mask="url(#rmmmmmmmm)">${RECT("obbbbbbbb", 0)}</a></g>`));
    expect(unlinkOps(opened.engine.model!, opened.index.units, ids(opened)).ops).toEqual([]);
  });
});

describe("collegare a una nota", () => {
  it("mette gli oggetti in un collegamento nuovo, al posto del più alto", () => {
    const opened = open(doc(`${LAYER}${RECT("oaaaaaaaa", 0)}${RECT("oxxxxxxxx", 20)}${RECT("obbbbbbbb", 40)}</g>`));
    const arranged = linkOps(opened.engine.model!, units(opened, "oaaaaaaaa", "obbbbbbbb"), "Note/Ciclo%20dell'acqua.md", ids(opened));
    if (arranged === null || arranged === "nested") throw new Error("rifiutato");
    const [link] = arranged.keys;
    const index = applied(opened, arranged);
    expect(keys(index)).toEqual(["oxxxxxxxx", link]);
    expect(isLink(index.get(link!)!)).toBe(true);
    expect(index.get(link!)!.bounds).toEqual({ min: [0, 0], max: [50, 10] });
    expect(opened.engine.text).toMatch(new RegExp(`<a id="${link}" href="Note/Ciclo%20dell'acqua.md">\\s*<rect id="oaaaaaaaa"[^>]*/>\\s*<rect id="obbbbbbbb"[^>]*/>\\s*</a>`));
    expect(linkTarget(nodeOf(opened.engine.model!, index.get(link!)!))).toBe("Note/Ciclo%20dell'acqua.md");
  });

  it("non mette un collegamento dentro un altro", () => {
    const opened = open(doc(`${LAYER}<a id="ollllllll" href="a.md">${RECT("oaaaaaaaa", 0)}</a><g id="ogggggggg"><a href="b.md">${RECT("obbbbbbbb", 20)}</a></g>${RECT("occcccccc", 40)}</g>`));
    const model = opened.engine.model!;
    expect(linkOps(model, units(opened, "ollllllll", "occcccccc"), "c.md", ids(opened))).toBe("nested");
    expect(linkOps(model, units(opened, "ogggggggg"), "c.md", ids(opened))).toBe("nested");
    expect(linkOps(model, units(opened, "occcccccc"), "c.md", ids(opened))).not.toBe("nested");
  });

  it("cambia la nota di un collegamento, e un xlink:href accanto con lei", () => {
    const opened = open(doc(`${LAYER}<a id="ollllllll" href="a.md">${RECT("oaaaaaaaa", 0)}</a></g>`));
    const arranged = relinkOps(opened.engine.model!, opened.index.units[0]!, "b.md", ids(opened));
    expect(arranged.ops).toEqual([{ op: "set", id: "ollllllll", attrs: { href: "b.md" } }]);
    applied(opened, arranged);
    expect(opened.engine.text).toContain('<a id="ollllllll" href="b.md">');
    expect(relinkOps(opened.engine.model!, opened.reindex().units[0]!, "b.md", ids(opened)).ops).toEqual([]);

    const both = open(doc(`${LAYER}<a id="ollllllll" href="a.md" xlink:href="a.md">${RECT("oaaaaaaaa", 0)}</a></g>`));
    applied(both, relinkOps(both.engine.model!, both.index.units[0]!, "b.md", ids(both)));
    expect(both.engine.text).toContain('<a id="ollllllll" href="b.md" xlink:href="b.md">');

    const old = open(doc(`${LAYER}<a xlink:href="a.md">${RECT("oaaaaaaaa", 0)}</a></g>`));
    const named = relinkOps(old.engine.model!, old.index.units[0]!, "b.md", ids(old));
    applied(old, named);
    expect(old.engine.text).toContain(`<a id="${named.keys[0]}" xlink:href="b.md">`);
    expect(linkTarget(nodeOf(old.engine.model!, old.reindex().units[0]!))).toBe("b.md");

    const bare = open(doc(`${LAYER}<a id="ollllllll">${RECT("oaaaaaaaa", 0)}</a></g>`));
    expect(linkTarget(nodeOf(bare.engine.model!, bare.index.units[0]!))).toBeNull();
    applied(bare, relinkOps(bare.engine.model!, bare.index.units[0]!, "b.md", ids(bare)));
    expect(bare.engine.text).toContain('<a id="ollllllll" href="b.md">');
  });

  it("legge la nota come SVG 2: href prima di xlink:href, e solo un percorso del vault", () => {
    const opened = open(doc(
      `${LAYER}<a id="o11111111" xlink:href="vecchia.md" href=" /Note/nuova.md ">${RECT("oaaaaaaaa", 0)}</a>`
        + `<a id="o22222222" href="https://example.org">${RECT("obbbbbbbb", 20)}</a></g>`,
    ));
    const model = opened.engine.model!;
    expect(linkTarget(nodeOf(model, opened.index.get("o11111111")!))).toBe("/Note/nuova.md");
    expect(opened.index.get("o22222222")).toBeNull();
  });

  it("toglie il collegamento e lascia gli oggetti dov'erano, con ciò che ereditavano", () => {
    const opened = open(doc(`${LAYER}${RECT("oxxxxxxxx", 90)}<a id="ollllllll" href="a.md" transform="translate(10 0)" fill="#0072b2"><title>Vedi</title>${RECT("oaaaaaaaa", 0)}${RECT("obbbbbbbb", 20)}</a></g>`));
    const arranged = unlinkOps(opened.engine.model!, opened.index.units, ids(opened));
    const index = applied(opened, arranged);
    expect(keys(index)).toEqual(["oxxxxxxxx", "oaaaaaaaa", "obbbbbbbb"]);
    expect(new Set(arranged.keys)).toEqual(new Set(keys(index)));
    expect(opened.engine.text).not.toContain("<a");
    expect(opened.engine.text).not.toContain("Vedi");
    expect(opened.engine.text).toContain('<rect id="oaaaaaaaa" x="0" y="0" width="10" height="10" fill="#0072b2" transform="matrix(1 0 0 1 10 0)"/>');
  });

  it("toglie solo i collegamenti, e separa solo i gruppi", () => {
    const opened = open(doc(`${LAYER}<a id="ollllllll" href="a.md">${RECT("oaaaaaaaa", 0)}</a><g id="ogggggggg">${RECT("obbbbbbbb", 20)}</g></g>`));
    const unlinked = unlinkOps(opened.engine.model!, opened.index.units, ids(opened));
    expect(keys(applied(opened, unlinked))).toEqual(["oaaaaaaaa", "ogggggggg"]);
    const again = open(doc(`${LAYER}<a id="ollllllll" href="a.md">${RECT("oaaaaaaaa", 0)}</a><g id="ogggggggg">${RECT("obbbbbbbb", 20)}</g></g>`));
    const ungrouped = ungroupOps(again.engine.model!, again.index.units, ids(again));
    expect(keys(applied(again, ungrouped))).toEqual(["ollllllll", "obbbbbbbb"]);
  });
});

describe("allineare e distribuire", () => {
  const SOURCE = doc(`${LAYER}${RECT("oaaaaaaaa", 0, 0)}<rect id="obbbbbbbb" x="30" y="40" width="20" height="20"/>${RECT("occcccccc", 15, 80)}</g>`);

  it("allinea ai bordi e ai centri del riquadro di riferimento", () => {
    const cases: Array<[Parameters<typeof alignOps>[1], number[][]]> = [
      ["left", [[0, 0], [0, 40], [0, 80]]],
      ["center", [[20, 0], [15, 40], [20, 80]]],
      ["right", [[40, 0], [30, 40], [40, 80]]],
      ["top", [[0, 0], [30, 0], [15, 0]]],
      ["middle", [[0, 40], [30, 35], [15, 40]]],
      ["bottom", [[0, 80], [30, 70], [15, 80]]],
    ];
    for (const [edge, mins] of cases) {
      const opened = open(SOURCE);
      const arranged = alignOps(opened.index.units, edge, boundsOf(opened.index.units)!, ids(opened));
      const index = applied(opened, arranged);
      expect(index.units.map((unit) => unit.bounds!.min), edge).toEqual(mins);
    }
  });

  it("non tocca un oggetto già al suo posto", () => {
    const opened = open(SOURCE);
    const arranged = alignOps(opened.index.units, "left", boundsOf(opened.index.units)!, ids(opened));
    expect(arranged.ops.map((op: Op) => (op.op === "set" ? op.id : op.op))).toEqual(["obbbbbbbb", "occcccccc"]);
    expect(arranged.keys).toEqual(["oaaaaaaaa", "obbbbbbbb", "occcccccc"]);
  });

  it("distribuisce lo spazio fra gli oggetti, coi due estremi fermi", () => {
    const opened = open(doc(`${LAYER}${RECT("oaaaaaaaa", 0)}${RECT("obbbbbbbb", 15)}<rect id="occcccccc" x="100" y="0" width="20" height="10"/>${RECT("odddddddd", 70)}</g>`));
    const arranged = distributeOps(opened.index.units, "x", ids(opened));
    const index = applied(opened, arranged);
    // Fra 10 e 100 restano 70 unità dopo i due oggetti in mezzo: 70 / 3.
    const mins = index.units.map((unit) => unit.bounds!.min[0]);
    expect(mins[0]).toBe(0);
    expect(mins[2]).toBe(100);
    expect(mins[1]).toBeCloseTo(10 + 70 / 3, 1);
    expect(mins[3]).toBeCloseTo(10 + (2 * 70) / 3 + 10, 1);
  });

  it("con meno di tre oggetti non distribuisce", () => {
    const opened = open(SOURCE);
    expect(distributeOps(opened.index.units.slice(0, 2), "y", ids(opened)).ops).toEqual([]);
  });
});

describe("duplicare i connettori", () => {
  const ENDS = ' fub:from="oaaaaaaaa right" fub:to="obbbbbbbb left"';
  /// Un connettore dritto fra due rettangoli messi l'uno accanto all'altro.
  const CONNECTOR = (id: string, ends = ENDS): string =>
    `<path id="${id}" fub:shape="connector" fub:geom="straight 10 5 40 5"${ends} d="M10 5 L40 5" fill="none" stroke="#000000" stroke-width="2"/>`;
  /// Un'etichetta del connettore `occcccccc`, a metà della linea.
  const LABEL = (id: string, along = "occcccccc 0.5000 4.00"): string =>
    `<text id="${id}" fub:along="${along}" x="0" y="0" text-anchor="middle" transform="matrix(1 0 0 1 25 1)"><tspan x="0" dy="0">sì</tspan></text>`;
  const PAIR = `${RECT("oaaaaaaaa", 0)}${RECT("obbbbbbbb", 40)}`;
  const source = (...parts: string[]): Opened => open(doc(`${LAYER}${PAIR}${parts.join("")}</g>`));

  /// Duplica gli oggetti `wanted`, e dà gli id delle copie nell'ordine del disegno.
  function duplicated(opened: Opened, ...wanted: string[]): string[] {
    const arranged = duplicateOps(opened.engine.model!, units(opened, ...wanted), 24, 24, ids(opened))!;
    applied(opened, arranged);
    return [...arranged.keys];
  }

  it("il connettore copiato con i suoi due oggetti punta alle copie, e tiene i punti d'aggancio", () => {
    const opened = source(CONNECTOR("occcccccc"));
    const [a, b, c] = duplicated(opened, "oaaaaaaaa", "obbbbbbbb", "occcccccc") as [string, string, string];
    expect(attrOf(opened, c, "fub:from")).toBe(`${a} right`);
    expect(attrOf(opened, c, "fub:to")).toBe(`${b} left`);
    // La geometria resta quella dell'originale: la ricalcola il seguito dei connettori.
    expect(attrOf(opened, c, "fub:geom")).toBe("straight 10 5 40 5");
    expect(attrOf(opened, c, "d")).toBe("M10 5 L40 5");
    expect(attrOf(opened, c, "transform")).toBe("matrix(1 0 0 1 24 24)");
    // L'originale non cambia.
    expect(attrOf(opened, "occcccccc", "fub:from")).toBe("oaaaaaaaa right");
    expect(attrOf(opened, "occcccccc", "fub:to")).toBe("obbbbbbbb left");
  });

  it("con un solo dei due oggetti, un capo è alla copia e l'altro è libero", () => {
    const opened = source(CONNECTOR("occcccccc"));
    const [a, c] = duplicated(opened, "oaaaaaaaa", "occcccccc") as [string, string];
    expect(attrOf(opened, c, "fub:from")).toBe(`${a} right`);
    expect(attrOf(opened, c, "fub:to")).toBeNull();
    const second = source(CONNECTOR("occcccccc"));
    const [b, d] = duplicated(second, "obbbbbbbb", "occcccccc") as [string, string];
    expect(attrOf(second, d, "fub:from")).toBeNull();
    expect(attrOf(second, d, "fub:to")).toBe(`${b} left`);
    // Le copie restano connettori: la forma e la geometria ci sono ancora.
    expect(attrOf(second, d, "fub:shape")).toBe("connector");
    expect(attrOf(second, d, "fub:geom")).toBe("straight 10 5 40 5");
  });

  it("il connettore da solo ha i due capi liberi, e l'originale resta agganciato", () => {
    const opened = source(CONNECTOR("occcccccc"));
    const [c] = duplicated(opened, "occcccccc") as [string];
    expect(attrOf(opened, c, "fub:from")).toBeNull();
    expect(attrOf(opened, c, "fub:to")).toBeNull();
    expect(attrOf(opened, c, "fub:shape")).toBe("connector");
    expect(attrOf(opened, "occcccccc", "fub:from")).toBe("oaaaaaaaa right");
    expect(opened.engine.text.match(/fub:from="/g)).toHaveLength(1);
  });

  it("copiando gli oggetti senza il connettore, quello che c'è resta agganciato agli originali", () => {
    const opened = source(CONNECTOR("occcccccc"));
    duplicated(opened, "oaaaaaaaa", "obbbbbbbb");
    expect(opened.engine.text.match(/fub:from="oaaaaaaaa right"/g)).toHaveLength(1);
    expect(opened.engine.text.match(/fub:to="obbbbbbbb left"/g)).toHaveLength(1);
  });

  it("un gruppo copiato porta i suoi oggetti e il connettore che li unisce", () => {
    const opened = open(doc(`${LAYER}<g id="ogggggggg">${PAIR}${CONNECTOR("occcccccc")}${LABEL("odddddddd")}</g></g>`));
    const [group] = duplicated(opened, "ogggggggg") as [string];
    const text = rawOf(opened.engine.holder(group)!);
    const found = [...text.matchAll(/<(rect|path|text) id="([^"]+)"/g)].map((match) => match[2]!);
    const [a, b, c, label] = found as [string, string, string, string];
    expect(new Set([a, b, c, label, "oaaaaaaaa", "obbbbbbbb", "occcccccc", "odddddddd"]).size).toBe(8);
    expect(attrOf(opened, c, "fub:from")).toBe(`${a} right`);
    expect(attrOf(opened, c, "fub:to")).toBe(`${b} left`);
    expect(attrOf(opened, label, "fub:along")).toBe(`${c} 0.5000 4.00`);
  });

  it("un connettore in un gruppo, con gli oggetti fuori, segue le copie se si copia tutto", () => {
    const opened = open(doc(`${LAYER}${PAIR}<g id="ogggggggg">${CONNECTOR("occcccccc")}</g></g>`));
    const [a, b, group] = duplicated(opened, "oaaaaaaaa", "obbbbbbbb", "ogggggggg") as [string, string, string];
    const connector = /<path id="([^"]+)"/.exec(rawOf(opened.engine.holder(group)!))![1]!;
    expect(connector).not.toBe("occcccccc");
    expect(attrOf(opened, connector, "fub:from")).toBe(`${a} right`);
    expect(attrOf(opened, connector, "fub:to")).toBe(`${b} left`);
    // Il gruppo copiato da solo libera i capi: gli oggetti non sono copiati.
    const alone = open(doc(`${LAYER}${PAIR}<g id="ogggggggg">${CONNECTOR("occcccccc")}</g></g>`));
    const [only] = duplicated(alone, "ogggggggg") as [string];
    const free = /<path id="([^"]+)"/.exec(rawOf(alone.engine.holder(only)!))![1]!;
    expect(attrOf(alone, free, "fub:from")).toBeNull();
    expect(attrOf(alone, free, "fub:to")).toBeNull();
  });

  it("l'etichetta copiata con il suo connettore lo nomina, e tiene `t` e la distanza com'erano scritti", () => {
    const opened = source(CONNECTOR("occcccccc"), LABEL("odddddddd"));
    const [, , c, label] = duplicated(opened, "oaaaaaaaa", "obbbbbbbb", "occcccccc", "odddddddd") as [string, string, string, string];
    expect(attrOf(opened, label, "fub:along")).toBe(`${c} 0.5000 4.00`);
    expect(attrOf(opened, "odddddddd", "fub:along")).toBe("occcccccc 0.5000 4.00");
  });

  it("l'etichetta copiata senza il suo connettore è un testo qualunque, col suo posto", () => {
    const opened = source(CONNECTOR("occcccccc"), LABEL("odddddddd"));
    const [label] = duplicated(opened, "odddddddd") as [string];
    expect(attrOf(opened, label, "fub:along")).toBeNull();
    expect(attrOf(opened, label, "transform")).toBe("matrix(1 0 0 1 49 25)");
    expect(attrOf(opened, "odddddddd", "fub:along")).toBe("occcccccc 0.5000 4.00");
  });

  it("un valore fuori grammatica resta com'è", () => {
    const opened = source(
      CONNECTOR("occcccccc", ' fub:from="oaaaaaaaa sopra" fub:to="obbbbbbbb"'),
      LABEL("odddddddd", "occcccccc 2 4"),
    );
    const [, , c, label] = duplicated(opened, "oaaaaaaaa", "obbbbbbbb", "occcccccc", "odddddddd") as [string, string, string, string];
    expect(attrOf(opened, c, "fub:from")).toBe("oaaaaaaaa sopra");
    expect(attrOf(opened, c, "fub:to")).toBe("obbbbbbbb");
    expect(attrOf(opened, label, "fub:along")).toBe("occcccccc 2 4");
  });

  it("l'id nominato che l'oggetto non ha non diventa quello di una copia", () => {
    const opened = source(CONNECTOR("occcccccc", ' fub:from="onessuno1 top" fub:to="obbbbbbbb left"'));
    const [, c] = duplicated(opened, "obbbbbbbb", "occcccccc") as [string, string];
    expect(attrOf(opened, c, "fub:from")).toBeNull();
  });
});

describe("duplicare le etichette nelle forme", () => {
  /// Un rettangolo con la sua etichetta, nel loro gruppo.
  const LABELLED =
    '<g id="ogggggggg"><rect id="oaaaaaaaa" x="0" y="0" width="40" height="20"/>' +
    '<text id="odddddddd" fub:inside="oaaaaaaaa" fub:wrap="28" x="0" y="0" text-anchor="middle" transform="matrix(1 0 0 1 20 14)"><tspan x="0" dy="0">sì</tspan></text></g>';

  it("il gruppo copiato porta l'etichetta, che nomina la forma copiata", () => {
    const opened = open(doc(`${LAYER}${LABELLED}</g>`));
    const arranged = duplicateOps(opened.engine.model!, units(opened, "ogggggggg"), 24, 24, ids(opened))!;
    applied(opened, arranged);
    const [group] = arranged.keys as [string];
    const [shape, label] = [...rawOf(opened.engine.holder(group)!).matchAll(/<(?:rect|text) id="([^"]+)"/g)].map((match) => match[1]!) as [string, string];
    expect(shape).not.toBe("oaaaaaaaa");
    expect(attrOf(opened, label, "fub:inside")).toBe(shape);
    expect(attrOf(opened, "odddddddd", "fub:inside")).toBe("oaaaaaaaa");
  });
});
