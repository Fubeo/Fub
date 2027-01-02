import { describe, expect, it } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { type ChangeSpec, EditorState } from "@codemirror/state";
import { parsed } from "../test-support";
import { markdownGrammar } from "../grammar";
import { blockModel } from "./model";
import { dropGaps, moveSiblings, nestRun, siblingsOf } from "./move";
import { dropSlots } from "./slots";
import { BORN } from "../block-gesture";
import { heldHeight, type PlaceGeometry, shownTop, slotTop, tailShift } from "./place";

// Il posto che si apre durante il trascinamento è alto quanto lo spazio che
// il rilascio lascia davvero (analisi 1.1): righe di 20 px, una riga vuota
// alta quanto una riga.

const LINE = 20;

function stateOf(doc: string): EditorState {
  return parsed(EditorState.create({ doc, extensions: [markdown({ base: markdownGrammar }), blockModel] }));
}

const lineTop = (state: EditorState, pos: number) => (state.doc.lineAt(pos).number - 1) * LINE;

/// La geometria della presa del blocco che comincia con `text`, come la
/// misura `measure` ma con le righe al posto dei px.
function grab(state: EditorState, text: string) {
  const blocks = state.field(blockModel).blocks;
  const first = blocks.findIndex((block) => state.sliceDoc(block.from, block.to).startsWith(text));
  const sibs = siblingsOf(blocks, first);
  const a = sibs.indexOf(first);
  const drops = dropGaps(state, blocks, sibs, a, a);
  const top = (k: number) => lineTop(state, blocks[sibs[k]!]!.from);
  const bottom = (k: number) => lineTop(state, blocks[sibs[k]!]!.to) + LINE;
  const { gap, slots } = dropSlots({ count: sibs.length, a, b: a, top, bottom, blankPx: LINE, between: drops.between, hole: drops.hole, at: drops.at });
  const height = bottom(a) - top(a);
  const neighbours = sibs.flatMap((_, k) => (k === a ? [] : [{ top: top(k) - (k > a ? height + gap : 0), height: bottom(k) - top(k) }]));
  const geo: PlaceGeometry = { neighbours, origin: a, top: top(a), height, gap, slots, floor: 0 };
  return { blocks, sibs, a, first, geo };
}

/// Per ogni posto: il blocco rilasciato comincia dove comincia il posto, e
/// la nota sotto scivola di quanto cambia davvero.
function expectTrueSlots(doc: string, text: string): void {
  const state = stateOf(doc);
  const { blocks, sibs, a, first, geo } = grab(state, text);
  expect(heldHeight(geo.height)).toBe(geo.height);
  for (let s = 0; s <= geo.neighbours.length; s++) {
    if (s === a) continue;
    const p = s < a ? s : s + 1;
    const spec = moveSiblings(state, blocks, first, first, p < sibs.length ? sibs[p]! : -1)!;
    const next = state.update({ changes: spec.changes }).state;
    const where = `${JSON.stringify(doc)}, ${text} al posto ${s}`;
    expect(slotTop(geo, s), where).toBe(lineTop(next, spec.moved.from));
    expect(tailShift(geo, s), where).toBe((next.doc.lines - state.doc.lines) * LINE);
    // I vicini sotto il posto scendono dove li mette il rilascio.
    geo.neighbours.forEach((_, k) => {
      const i = sibs[k < a ? k : k + 1]!;
      const shown = shownTop(geo, k, s);
      const real = realTop(state, next, spec, blocks[i]!.from);
      if (real !== null) expect(shown, `${where}, vicino ${k}`).toBe(real);
    });
  }
}

/// Dove sta, nel documento nuovo, la riga che cominciava in `pos`.
function realTop(state: EditorState, next: EditorState, spec: { changes?: unknown; origin(pos: number): number | null }, pos: number): number | null {
  // La finestra riscritta, con le righe vuote delle giunture.
  let from = state.doc.length;
  let to = 0;
  state.changes(spec.changes as ChangeSpec).iterChangedRanges((fromA, toA) => {
    from = Math.min(from, fromA);
    to = Math.max(to, toA);
  });
  if (pos < from) return lineTop(next, pos);
  if (pos > to) return lineTop(next, pos + (next.doc.length - state.doc.length));
  for (let at = from; at <= from + (next.doc.length - state.doc.length) + (to - from); at++) {
    if (spec.origin(at) === pos && (at === 0 || next.doc.sliceString(at - 1, at) === "\n")) return lineTop(next, at);
  }
  return null;
}

describe("il posto alto quanto il rilascio", () => {
  it("l'ultima voce di un elenco, con una riga vuota sotto, entra stretta in mezzo all'elenco", () => {
    const doc = "- Uno\n- Due\n- Tre\n\nDopo";
    const { geo } = grab(stateOf(doc), "- Tre");
    // Davanti a «Due»: nessuna riga vuota in più.
    expect(tailShift(geo, 1)).toBe(0);
    expectTrueSlots(doc, "- Tre");
  });

  it("una voce in mezzo portata fra due paragrafi si porta dietro una riga vuota", () => {
    expectTrueSlots("- Uno\n- Due\n- Tre\n\nPrima\n\nDopo", "- Due");
  });

  it("paragrafi, titoli ed elenchi misti", () => {
    const doc = "# Titolo\n- Uno\n- [ ] Compito\n\nParagrafo\n\n1. Primo\n2. Secondo\n\nFine";
    for (const text of ["- Uno", "- [ ] Compito", "Paragrafo", "1. Primo", "Fine"]) {
      const state = stateOf(doc);
      const { blocks, first } = grab(state, text);
      // Soltanto i fratelli di primo livello: le voci si muovono nel loro elenco.
      if (blocks[first]!.parent < 0) expectTrueSlots(doc, text);
    }
  });

  it("conta la riga vuota che tiene staccati due vicini, intorno al blocco e nel buco", () => {
    // Un elenco numerato che arriva sotto un punto, un titolo che se ne va da
    // in mezzo a due paragrafi, un titolo sottolineato sotto del testo.
    expectTrueSlots("- x\n- y\n1. a\n2. b", "- x");
    expectTrueSlots("Uno\n# T\nDue\n\nFine", "# T");
    expectTrueSlots("# T\nSotto\n\n- x\n1. a", "- x");
    expectTrueSlots("Uno\n# T\nDue\n===\n\nFine", "# T");
    // Il buco si vede già alla presa: i due paragrafi restano due.
    const { geo } = grab(stateOf("Uno\n# T\nDue\n\nFine"), "# T");
    expect(geo.gap).toBe(-LINE);
  });
});

describe("le righe vuote nate dallo spostamento", () => {
  it("non vengono dalle righe del blocco dopo (analisi 1.3)", () => {
    const state = stateOf("# Titolo\n- Uno\n- [ ] Compito");
    const blocks = state.field(blockModel).blocks;
    const spec = moveSiblings(state, blocks, 1, 1, 0)!;
    const next = state.update({ changes: spec.changes }).state;
    expect(next.doc.toString()).toBe("- Uno\n\n# Titolo\n- [ ] Compito");
    // La riga vuota nuova è nata ora; il titolo e il compito vengono da sé.
    expect(spec.origin(next.doc.line(2).from)).toBe(BORN);
    expect(spec.origin(next.doc.line(3).from)).toBe(state.doc.line(1).from);
    expect(spec.origin(next.doc.line(4).from)).toBe(state.doc.line(3).from);
  });
});

describe("da dove vengono le righe di un annidamento", () => {
  it("ogni riga della finestra riscritta viene da sé, non dalla riga allo stesso numero (analisi 1.4)", () => {
    const state = stateOf("- uno\n- due\n  - figlio\n- tre\n- quattro");
    const blocks = state.field(blockModel).blocks;
    const uno = blocks.findIndex((b) => state.doc.sliceString(b.from, b.from + 5) === "- uno");
    const tre = blocks.findIndex((b) => state.doc.sliceString(b.from, b.from + 5) === "- tre");
    const spec = nestRun(state, blocks, { first: uno, last: uno }, tre)!;
    const next = state.update(spec).state;
    expect(next.doc.toString()).toBe("- due\n  - figlio\n- tre\n  - uno\n- quattro");
    const from = (text: string) => spec.origin(next.doc.toString().indexOf(text));
    const old = (text: string) => state.doc.toString().indexOf(text);
    for (const text of ["- due", "  - figlio", "- tre", "- quattro"]) {
      const got = from(text);
      // Fuori dalla finestra il moto riporta la posizione da sé.
      if (got !== null) expect(got, text).toBe(old(text));
    }
    expect(from("  - uno")).toBe(old("- uno"));
    expect(from("- due")).toBe(old("- due"));
    expect(from("- tre")).toBe(old("- tre"));
  });
});
