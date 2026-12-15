// Il testo, le voci e le coordinate ricavati solo dove il testo cambia
// devono essere quelli che si ricavano da capo: dopo ogni operazione, anche
// a caso e con gli undo, con a capo `\r\n`, caratteri non ASCII e coppie
// surrogate.

import { describe, expect, it } from "vitest";
import { commonEnds } from "../../core/text-operation";
import { SceneEngine } from "./engine";
import { apply, applied, E1, END, END_G, L1, L2, PAPER, R2, R3, ROOT } from "./engine/test-support";
import type { Op } from "./ops";
import { materialize } from "./model";
import { readScene } from "./read";
import { SourceText } from "./text";

/// Un generatore ripetibile.
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

describe("le coordinate riprese da un testo che somiglia", () => {
  const PIECES = ["a", "b", " ", "\t", "\n", "\r", "\r\n", "é", "€", "😀", "\ud83d", "\ude00", "<g>", "  "];

  it("danno gli stessi byte, offset a LF e rientri di quelle fatte da capo", () => {
    const next = random(7);
    const piece = (): string => PIECES[Math.floor(next() * PIECES.length)]!;
    for (let round = 0; round < 1500; round++) {
      let text = "";
      const size = 1 + Math.floor(next() * 40);
      if (next() < 0.3) text += "﻿";
      for (let i = 0; i < size; i++) text += piece();
      const before = new SourceText(text);
      if (next() < 0.7) before.indent(text.length);
      // Una modifica in un punto qualunque, anche sul bordo di un `\r\n` o in
      // mezzo a una coppia.
      const at = Math.floor(next() * (text.length + 1));
      const cut = at + Math.floor(next() * Math.min(4, text.length - at + 1));
      let inserted = "";
      for (let i = Math.floor(next() * 3); i > 0; i--) inserted += piece();
      const after = text.slice(0, at) + inserted + text.slice(cut);
      const [prefix, suffix] = commonEnds(text, after);
      // Si può sapere meno di quanto resta uguale, mai di più, in testa e in
      // coda.
      const kept = next() < 0.5 ? prefix : Math.floor(next() * (prefix + 1));
      const keptEnd = next() < 0.5 ? suffix : Math.floor(next() * (suffix + 1));
      const reused = new SourceText(after, before, kept, keptEnd);
      const fresh = new SourceText(after);
      const label = JSON.stringify([text, after, kept, keptEnd]);
      expect(reused.byteLength, label).toBe(fresh.byteLength);
      for (let i = 0; i <= after.length; i++) {
        expect(reused.byteOf(i), `${label} byte ${i}`).toBe(fresh.byteOf(i));
        expect(reused.lfOffset(i), `${label} lf ${i}`).toBe(fresh.lfOffset(i));
        expect(reused.indent(i), `${label} rientro ${i}`).toBe(fresh.indent(i));
      }
      for (let o = 0; o <= fresh.lfOffset(after.length); o++) expect(reused.rawOf(o), `${label} raw ${o}`).toBe(fresh.rawOf(o));
    }
  });
});

describe("le voci riprese dalla derivazione di prima", () => {
  const G = '    <g id="o7g8h9i0j">';
  const G_TITLE = "      <title>Gruppo è 😀</title>";
  const G_RECT = '      <rect id="o8h9i0j1k" x="1" y="2" width="3" height="4"/>';
  const DOC = [ROOT, "  <title>Città</title>", PAPER, L1, E1, G, G_TITLE, G_RECT, "    </g>", R2, END_G, L2, R3, END_G, END];
  /// Abbastanza forme nel primo livello perché i suoi figli si riprendano in
  /// blocco (`BULK_PARTS`).
  const MANY = Array.from({ length: 300 }, (_, i) => `    <rect id="p${i.toString(36).padStart(4, "0")}zzzz" x="${i}" y="1" width="2" height="2"/>`);
  const BIG = [ROOT, "  <title>Città</title>", PAPER, L1, E1, ...MANY, G, G_TITLE, G_RECT, "    </g>", R2, END_G, L2, R3, END_G, END];

  for (const [name, doc] of [["piccolo", DOC], ["coi figli in blocco", BIG]] as const)
  for (const eol of ["\n", "\r\n"]) {
    it(`sono quelle ricavate da capo dopo operazioni a caso e undo (${name}, ${JSON.stringify(eol)})`, () => {
      const engine = SceneEngine.open(doc.join(eol) + eol);
      const next = random(eol.length);
      const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
      const undos = [];
      let fresh = 0;
      let done = 0;
      const id = (): string => `o${(fresh++).toString(36).padStart(4, "0")}zzzz`;
      engine.scene();
      for (let step = 0; step < 120; step++) {
        const objects = readScene(engine.text).items.filter((item) => item.kind === "element" && item.id?.startsWith("o")).map((item) => (item.kind === "element" ? item.id! : ""));
        const roll = next();
        let op: Op;
        if (roll < 0.35 || objects.length === 0) {
          const title = pick(["", "è", "😀", "a"]);
          op = {
            op: "add",
            parent: pick(["l3f8a0c2d", "l9k8j7h6g"]),
            pos: next() < 0.6 ? { last: true } : { first: true },
            elem: { tag: "rect", attrs: { id: id(), x: "1", y: "1", width: "2", height: "2" }, ...(title === "" ? {} : { children: [{ tag: "title", attrs: {}, text: title }] }) },
          } as Op;
        } else if (roll < 0.5) {
          op = { op: "remove", target: pick(objects) } as Op;
        } else if (roll < 0.7) {
          op = { op: "set", id: pick(objects), attrs: { fill: pick(["#e69f00", "#009e73", "#ffffff"]) } } as Op;
        } else if (roll < 0.8) {
          op = { op: "move", target: pick(objects), parent: pick(["l3f8a0c2d", "l9k8j7h6g"]), pos: pick([{ last: true }, { first: true }]) } as Op;
        } else {
          const undo = undos.pop();
          if (undo === undefined) continue;
          applied(engine.undo(undo));
          expect(engine.text, `passo ${step}: undo`).toBe(materialize(engine.model!));
          expect(engine.scene(), `passo ${step}: undo`).toEqual(readScene(engine.text).items);
          continue;
        }
        const out = engine.apply(op);
        if (out.outcome !== "applied") continue;
        undos.push(out.undo);
        done++;
        // Il testo ricomposto riprendendo i contenitori che non cambiano è
        // quello ricomposto da capo.
        expect(engine.text, `passo ${step}: ${JSON.stringify(op)}`).toBe(materialize(engine.model!));
        // A volte due operazioni di fila prima di chiedere la scena.
        if (next() < 0.2) continue;
        expect(engine.scene(), `passo ${step}: ${JSON.stringify(op)}`).toEqual(readScene(engine.text).items);
      }
      expect(done).toBeGreaterThan(50);
    });
  }

  it("un gruppo ripreso in blocco tiene i suoi figli anche al passo dopo", () => {
    const G_RECT2 = '      <rect id="o9h9i0j1k" x="5" y="2" width="3" height="4"/>';
    const engine = SceneEngine.open([ROOT, PAPER, L1, ...MANY, G, G_RECT, G_RECT2, "    </g>", R2, END_G, END].join("\n") + "\n");
    engine.scene();
    // Un passo dopo il gruppo, nello stesso livello: il gruppo sta fra i
    // figli ripresi in blocco. Il colore è nuovo: il testo cambia davvero.
    const changed = engine.text;
    apply(engine, { op: "set", id: "o2b3c4d5e", attrs: { fill: "#0072b2" } } as Op);
    expect(engine.text).not.toBe(changed);
    const before = engine.scene();
    // Poi uno dentro il gruppo, sulla sua seconda forma: la prima resta.
    apply(engine, { op: "set", id: "o9h9i0j1k", attrs: { fill: "#009e73" } } as Op);
    const after = engine.scene();
    expect(after).toEqual(readScene(engine.text).items);
    const at = before.findIndex((item) => item.kind === "element" && item.id === "o8h9i0j1k");
    expect(after[at]).toBe(before[at]);
  });

  it("restano gli stessi oggetti prima del punto che cambia", () => {
    const engine = SceneEngine.open(DOC.join("\n") + "\n");
    const before = engine.scene();
    apply(engine, { op: "add", parent: "l9k8j7h6g", pos: { last: true }, elem: { tag: "rect", attrs: { id: "o9z9z9z9z", x: "1", y: "1", width: "2", height: "2" } } } as Op);
    const after = engine.scene();
    // Il primo livello e tutto ciò che contiene stanno prima del tratto
    // nuovo; la radice e il secondo livello lo contengono.
    const first = before.findIndex((item) => item.kind === "element" && item.id === "l3f8a0c2d");
    const second = before.findIndex((item) => item.kind === "element" && item.id === "l9k8j7h6g");
    for (let i = first; i < second; i++) expect(after[i]).toBe(before[i]);
    expect(after[0]).not.toBe(before[0]);
    expect(after[second]).not.toBe(before[second]);
  });
});
