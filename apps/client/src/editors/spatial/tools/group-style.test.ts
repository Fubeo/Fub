// Un gruppo o un collegamento di cui un altro programma dice `opacity` e
// `display` nello `style`: il gruppo resta un gruppo, si vede con quei valori,
// e cambiarli da Fub dà il valore scelto.

import { describe, expect, it } from "vitest";
import { doc } from "../scene/test-support";
import type { ElementPart } from "../scene/model";
import type { Op } from "../scene/ops";
import { groupOps, ungroupOps, type Arranged } from "./arrange";
import { gesture, NewIds } from "./edit";
import { hideLayerOps } from "./layers";
import { lookOf, lookOps, type LookChange } from "./look";
import { estimate } from "./measure";
import { flagged, flagOps } from "./selecting";
import { keepLook, refused } from "./styled";
import { appearance, LAYER, open, type Opened } from "./test-support";

const RECT = (id: string, extra = ""): string => `<rect id="${id}" width="10" height="10"${extra}/>`;
const GROUP = (attrs: string, inner = RECT("oaaaaaaaa")): string => doc(`${LAYER}<g id="ogroup001"${attrs}>${inner}</g></g>`);

const ids = (opened: Opened): NewIds => new NewIds((id) => opened.engine.holder(id) !== null);

/// Applica `ops`, verifica che un annulla riporti i byte di prima, e torna il
/// testo di dopo.
function applied(opened: Opened, ops: readonly Op[]): string {
  const before = opened.engine.text;
  const outcome = opened.engine.apply(gesture(ops)!);
  if (outcome.outcome !== "applied") throw new Error(`rifiutato: ${outcome.detail}`);
  const after = opened.engine.text;
  expect(opened.engine.undo(outcome.undo).outcome).toBe("applied");
  expect(opened.engine.text).toBe(before);
  expect(opened.engine.apply(gesture(ops)!).outcome).toBe("applied");
  expect(opened.engine.text).toBe(after);
  return after;
}

const change = (opened: Opened, what: LookChange): string => applied(opened, lookOps(opened.engine.model!, opened.reindex().units, what, estimate, ids(opened)).ops);
const look = (opened: Opened): ReturnType<typeof lookOf> => lookOf(opened.engine.model!, opened.reindex().units);
const opsOf = (arranged: Arranged | "nested" | null): readonly Op[] => {
  if (arranged === null || arranged === "nested") throw new Error("comando rifiutato");
  return arranged.ops;
};
/// Gli oggetti che si vedono, per chiave.
const seen = (opened: Opened): string[] => opened.reindex().units.map((unit) => unit.key);

describe("l'opacità di un gruppo nel suo style", () => {
  it("si legge, e il file resta com'è", () => {
    const source = GROUP(' opacity="0.9" style="opacity:0.5"');
    const opened = open(source);
    expect(seen(opened)).toEqual(["ogroup001"]);
    expect(look(opened).opacity.value).toBe(0.5);
    expect(opened.engine.text).toBe(source);
  });

  it("cambiarla scrive l'attributo e toglie la dichiarazione, le altre restano", () => {
    const opened = open(GROUP(' style="opacity:0.5;mix-blend-mode:multiply"'));
    expect(change(opened, { opacity: 0.8 })).toContain('<g id="ogroup001" opacity="0.8" style="mix-blend-mode:multiply">');
    expect(look(opened).opacity.value).toBe(0.8);
    expect(look(opened).blend.value).toBe("multiply");
  });

  it("anche riportarla a intera", () => {
    for (const attrs of [' style="opacity:0.5"', ' opacity="0.9" style="opacity:0.5"']) {
      const opened = open(GROUP(attrs));
      expect(change(opened, { opacity: 1 })).toContain('<g id="ogroup001">');
      expect(look(opened).opacity.value).toBe(1);
    }
  });

  it("cambiare la fusione non la perde", () => {
    for (const what of [{ blend: "multiply" }, { isolate: true }] as const) {
      const opened = open(GROUP(' style="opacity:0.5;display:inline"'));
      change(opened, what);
      expect(look(opened).opacity.value).toBe(0.5);
    }
  });

  it("separare il gruppo la dà ai figli, anche a un gruppo che ha la sua nello style", () => {
    const inner = `${RECT("oaaaaaaaa", ' opacity="0.5"')}<g id="ogroup002" style="opacity:0.4;isolation:isolate">${RECT("obbbbbbbb")}</g>`;
    const opened = open(GROUP(' style="opacity:0.5"', inner));
    const after = applied(opened, opsOf(ungroupOps(opened.engine.model!, opened.index.units, ids(opened))));
    expect(after).toMatch(/<rect id="oaaaaaaaa"[^>]* opacity="0.25"/);
    expect(after).toContain('<g id="ogroup002" opacity="0.2" style="isolation:isolate">');
  });

  it("con un foglio di stile, un comando che tiene l'aspetto la tiene", () => {
    const opened = open(doc(`<style>#l1 > rect{fill:red}</style>${LAYER}<g id="ogroup001" style="opacity:0.5">${RECT("oaaaaaaaa")}</g>${RECT("obbbbbbbb")}</g>`));
    const before = opened.engine.text;
    const ops = opsOf(groupOps(opened.engine.model!, opened.index.units, ids(opened)));
    const kept = keepLook(before, opened.engine.model!, ops, { containers: "keep", taken: (id) => opened.engine.holder(id) !== null });
    if (refused(kept)) throw new Error(JSON.stringify(kept));
    const after = applied(opened, kept.ops);
    expect(appearance(after).sort()).toEqual(appearance(before).sort());
  });
});

describe("un gruppo nascosto dal suo style", () => {
  it("è nascosto, e mostrarlo toglie la dichiarazione", () => {
    const opened = open(GROUP(' style="display:none;opacity:0.5"'));
    expect(seen(opened)).toEqual([]);
    const hidden = flagged(opened.engine.model!, null, "hidden");
    expect(hidden.map((node) => node.facts.id)).toEqual(["ogroup001"]);
    const after = applied(opened, flagOps(hidden, "hidden", false, ids(opened)).ops);
    expect(after).toContain('<g id="ogroup001" style="opacity:0.5">');
    expect(seen(opened)).toEqual(["ogroup001"]);
  });

  it("così un livello, che si mostra dal suo pannello", () => {
    const opened = open(doc(`<g id="l1" fub:layer="Uno" display="none" style="display:none">${RECT("oaaaaaaaa")}</g>`));
    const layer = opened.index.layers[0]!;
    expect(layer.hidden).toBe(true);
    expect(applied(opened, hideLayerOps(opened.engine.model!, layer, false, ids(opened)).ops)).toContain('<g id="l1" fub:layer="Uno">');
    expect(opened.reindex().layers[0]!.hidden).toBe(false);
  });

  it("mostrato dallo style anche se l'attributo lo nasconde, si nasconde ancora", () => {
    const opened = open(GROUP(' display="none" style="display:inline"'));
    expect(seen(opened)).toEqual(["ogroup001"]);
    const group: ElementPart = opened.reindex().get("ogroup001")!.node;
    expect(applied(opened, flagOps([group], "hidden", true, ids(opened)).ops)).toContain('<g id="ogroup001" display="none">');
    expect(seen(opened)).toEqual([]);
  });
});
