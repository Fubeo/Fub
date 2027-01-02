// La gomma precisa fuori dal foglio: più tratti in un gesto solo, con
// operazioni che il motore accetta così come sono e che un annulla disfa al
// byte.

import { describe, expect, it } from "vitest";
import { quantizeInk, type InkSample } from "../../../ink/sample";
import { encodeInk, inkFromQuantized } from "../ink/codec";
import type { ContainerNode } from "../scene/model";
import { doc } from "../scene/test-support";
import { gesture, NewIds } from "./edit";
import { cutStroke, preciseEraseOps, type StrokeCut } from "./erase-precise";
import type { Unit } from "./hit";
import { LAYER, open, type Opened } from "./test-support";

const BRUSH = "pf1 size=2 thinning=0.5 smoothing=0.5 streamline=0.5 taperStart=0 taperEnd=0 capStart=1 capEnd=1 sim=0";

/// Un tratto orizzontale da 0 a 100, all'altezza `y`.
function stroke(y: number, attrs: string): string {
  const samples = Array.from({ length: 21 }, (_, i): InkSample => ({ x: i * 5, y, p: 0.5, t: i * 10 }));
  const ink = encodeInk(inkFromQuantized(quantizeInk(samples, 100)));
  return `<path ${attrs} fub:tool="pen" fub:brush="${BRUSH}" d="M0 ${y} L100 ${y + 1} Z" fill="#000000" fub:ink="${ink}"/>`;
}

/// Taglia a metà, con un cammino verticale, i tratti `keys` di `opened`.
function cut(opened: Opened, keys: readonly string[], whole: readonly Unit[] = []): { readonly text: string; readonly cut: number } {
  const { engine, index } = opened;
  const cuts = keys.map((key) => cutStroke(index.get(key)!, [[50, -10], [50, 200]], 5));
  expect(cuts.map((each) => (each === null || each === "whole" ? each : each.pieces.length))).toEqual(keys.map(() => 2));
  const planned = preciseEraseOps(engine.model!, cuts as StrokeCut[], whole, new NewIds((id) => engine.holder(id) !== null));
  const before = engine.text;
  const outcome = engine.apply(gesture(planned.ops)!);
  if (outcome.outcome !== "applied") throw new Error(`rifiutato: ${outcome.detail}`);
  const text = engine.text;
  expect(engine.undo(outcome.undo).outcome).toBe("applied");
  expect(engine.text).toBe(before);
  return { text, cut: planned.cut };
}

const RECT = '<rect x="0" y="0" width="1" height="1" fill="#123456"/>';

describe("la gomma precisa su più tratti", () => {
  it("un tratto che non si riscrive se ne va intero, e gli altri si tagliano al loro posto", () => {
    const foreign = 'xmlns:altro="urn:altro" altro:nota="1"';
    const opened = open(doc(`${LAYER}${stroke(10, foreign)}${RECT}${stroke(30, 'id="sb"')}${stroke(50, foreign)}${stroke(70, "")}${RECT}</g>`));
    const { text, cut: done } = cut(opened, ["@0.0", "sb", "@0.3", "@0.4"]);
    expect(done).toBe(2);
    expect(text).not.toContain("altro:nota");
    expect(text.match(/<path /g)).toHaveLength(4);
    expect(text.match(/fill="#123456"/g)).toHaveLength(2);
    expect(text).toContain('id="sb"');
  });

  it("le copie tolte con un originale contano nei percorsi", () => {
    const copy = '<use id="c1" href="#sa" transform="translate(0 100)"/>';
    const repeat = `<g id="r" fub:repeat="grid 1 2 0 100">${stroke(10, 'id="sa"')}${copy}${stroke(30, "")}</g>`;
    const opened = open(doc(`${LAYER}${repeat}${stroke(50, "")}</g>`));
    const units = opened.seen(new Set());
    const last = units.find((unit) => unit.node.facts.id === null)!;
    const { text } = cut(opened, [last.key], units.filter((unit) => unit.node.facts.id === "r"));
    expect(text).not.toContain('id="r"');
    expect(text.match(/<path /g)).toHaveLength(2);
  });

  it("dentro una ripetizione aperta la copia tolta con l'originale sposta ciò che viene dopo", () => {
    const copy = '<use id="c1" href="#sa" transform="translate(0 100)"/>';
    const opened = open(doc(`${LAYER}<g id="r" fub:repeat="grid 1 2 0 100">${stroke(10, 'id="sa"')}${copy}${stroke(30, 'id="sb"')}</g></g>`));
    const inside = opened.reindex(opened.engine.holder("r") as ContainerNode);
    const { text } = cut({ ...opened, index: inside }, ["sb"], [inside.get("sa")!]);
    expect(text).not.toContain('id="sa"');
    expect(text).not.toContain('id="c1"');
    expect(text.match(/<path /g)).toHaveLength(2);
  });

  it("un tratto dentro una ripetizione che se ne va non si taglia", () => {
    const copy = '<use id="c1" href="#sa" transform="translate(0 100)"/>';
    const opened = open(doc(`${LAYER}<g id="r" fub:repeat="grid 1 2 0 100">${stroke(10, 'id="sa"')}${copy}${stroke(30, "")}</g></g>`));
    const inside = opened.reindex(opened.engine.holder("r") as ContainerNode);
    const loose = inside.units.find((unit) => unit.node.facts.id === null && unit.node.kind === "leaf")!;
    const { text, cut: done } = cut({ ...opened, index: inside }, [loose.key], [inside.get("sa")!]);
    expect(done).toBe(0);
    expect(text).not.toContain("<path ");
  });

  it("un filtro che non si copia resta in comune, e il tratto si taglia lo stesso", () => {
    const defs = '<defs id="fub-defs"/><defs xmlns:altro="urn:altro"><filter altro:nota="1" id="rf000000" fub:role="private" x="0" y="0" width="100" height="100" filterUnits="userSpaceOnUse"><feGaussianBlur stdDeviation="2"/></filter></defs>';
    const opened = open(doc(`${defs}${LAYER}${stroke(10, 'id="sa" filter="url(#rf000000)"')}</g>`));
    const { text } = cut(opened, ["sa"]);
    expect(text.match(/<path /g)).toHaveLength(2);
    expect(text.match(/filter="url\(#rf000000\)"/g)).toHaveLength(2);
  });

  it("le parti con un id di un tratto si riscrivono in ogni pezzo", () => {
    const written = stroke(10, 'id="sa"').replace(/\/>$/, '><title id="ttitle00">Firma</title></path>');
    const { text } = cut(open(doc(`${LAYER}${written}</g>`)), ["sa"]);
    expect(text.match(/>Firma<\/title>/g)).toHaveLength(2);
    expect(text).not.toContain('id="ttitle00"');
  });

  it("ogni pezzo ha il suo effetto: la risorsa privata non resta in comune", () => {
    const filter = '<filter id="f1" fub:role="private" x="0" y="0" width="100" height="100" filterUnits="userSpaceOnUse"><feGaussianBlur stdDeviation="2"/></filter>';
    for (const defs of [' id="fub-defs"', ""]) {
      const opened = open(doc(`<defs${defs}>${filter}</defs>${LAYER}${stroke(10, 'id="sa" filter="url(#f1)"')}${stroke(30, 'filter="url(#f1)"')}</g>`));
      const plain = opened.seen().find((unit) => unit.node.facts.id === null)!;
      const { text } = cut(opened, ["sa", plain.key]);
      const used = [...text.matchAll(/filter="url\(#([^)]+)\)"/g)].map((found) => found[1]!);
      expect(used).toHaveLength(4);
      // I due tratti ne avevano già uno in comune: lo tengono i primi pezzi.
      expect(new Set(used).size).toBe(3);
      for (const id of used) expect(text).toContain(`<filter id="${id}"`);
    }
  });
});
