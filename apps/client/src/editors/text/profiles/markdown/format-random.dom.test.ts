// @vitest-environment happy-dom
import { afterAll, describe, expect, it } from "vitest";
import { deleteCharBackward, redo, undo } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { EditorSelection, EditorState, Prec, type SelectionRange } from "@codemirror/state";
import { runScopeHandlers } from "@codemirror/view";
import { spans } from "../../../../rules/syntax";
import { createTextEngine } from "../../engine";
import { liveReveal, type RevealPolicy } from "../../live-reveal";
import { toggleBold, toggleHighlight, toggleItalic, toggleStrikethrough, toggleSubscript, toggleSuperscript, toggleUnderline } from "./commands";
import { emptyPairsOf } from "./empty-pair";
import { markdownGrammar } from "./grammar";
import { livePreview } from "./livepreview";
import { parsedView } from "./test-support";

// Formati e tagli a caso, con semi fissi: una nota di uno o più paragrafi con
// degli elementi dentro, uno o più cursori e scelte. Lo stesso formato due
// volte rende la nota di prima, byte per byte; né lui né un taglio lasciano un
// segno senza il suo compagno, e il testo che si legge è quello del gesto.

/// Quanti gesti per prova. `FUB_GESTI` ne prova di più a mano.
const CASES = Number((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env["FUB_GESTI"] ?? 130);

function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const done: (() => void)[] = [];
afterAll(() => { for (const close of done) close(); });

function bench(policy: RevealPolicy) {
  const parent = document.createElement("div");
  document.body.append(parent);
  const engine = createTextEngine(parent, {
    onChange() {}, onSelectionChange() {},
    extensions: () => [markdown({ base: markdownGrammar }), Prec.highest(liveReveal.of(policy)), EditorState.allowMultipleSelections.of(true), livePreview({ openWikilink() {}, searchTag() {} })],
  });
  done.push(() => { engine.destroy(); parent.remove(); });
  let opened = 0;
  return {
    get view() { return parsedView(parent); },
    load(doc: string, selection: EditorSelection) {
      engine.setDoc(`${opened++}`);
      engine.setDoc(doc);
      parsedView(parent).dispatch({ selection });
    },
  };
}
type Bench = ReturnType<typeof bench>;

const SIGNS = ["**", "*", "~~", "==", "^", "~", "<u>"] as const;
const closing = (sign: string) => (sign === "<u>" ? "</u>" : sign);
const words = ["abc", "de", "fgh", "i", "jkl", "mno", "p", "qrs"];

/// Una nota, e i posti dove un cursore può stare: non dentro un segno.
function noteOf(next: () => number): { doc: string; spots: number[] } {
  const pick = <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)]!;
  let doc = "";
  const inside = new Set<number>();
  const sign = (text: string) => {
    for (let at = doc.length + 1; at < doc.length + text.length; at++) inside.add(at);
    doc += text;
  };
  const paragraphs = 1 + Math.floor(next() * 3);
  for (let p = 0; p < paragraphs; p++) {
    if (p) doc += next() < 0.3 ? "\n" : "\n\n";
    if (next() < 0.2) sign(pick(["- ", "# ", "> "]));
    const pieces = 1 + Math.floor(next() * 3);
    for (let i = 0; i < pieces; i++) {
      if (i) doc += " ";
      if (next() < 0.5) { doc += pick(words); continue; }
      const mark = pick(SIGNS);
      sign(mark);
      doc += mark === "^" || mark === "~" || next() < 0.5 ? pick(words) : `${pick(words)} ${pick(words)}`;
      sign(closing(mark));
    }
  }
  const spots: number[] = [];
  for (let at = 0; at <= doc.length; at++) if (!inside.has(at)) spots.push(at);
  return { doc, spots };
}

function selectionOf(next: () => number, spots: readonly number[], most: number): EditorSelection {
  const spot = () => spots[Math.floor(next() * spots.length)]!;
  const ranges: SelectionRange[] = Array.from({ length: next() < 0.6 ? 1 : 2 + Math.floor(next() * (most - 1)) }, () => {
    const at = spot();
    return next() < 0.4 ? EditorSelection.cursor(at) : EditorSelection.range(at, spot());
  });
  return EditorSelection.create(ranges);
}

const show = (doc: string, selection: EditorSelection) => `${JSON.stringify(doc)} @ ${selection.ranges.map((range) => `${range.anchor}-${range.head}`).join(" ")}`;

/// I segni che restano a vista, senza un compagno. Quelli di una coppia vuota
/// aspettano la prima lettera.
function strays(state: EditorState): string[] {
  const out: string[] = [];
  const waiting = emptyPairsOf(state);
  let from = 0;
  for (const block of state.doc.toString().split(/\n\n+/)) {
    const start = state.doc.toString().indexOf(block, from);
    from = start + block.length;
    const held = (at: number) => waiting.some((pair) => pair.from <= at + start && at + start < pair.from + pair.open + pair.close);
    const text = [...block].map((char, at) => (held(at) ? "" : char)).join("");
    const signs = new Set<number>();
    const opened: string[] = [];
    markdownGrammar.parser.parse(text).iterate({ enter: (node) => {
      if (node.name.endsWith("Mark")) for (let at = node.from; at < node.to; at++) signs.add(at);
      if (node.name !== "HTMLTag") return;
      const tag = text.slice(node.from, node.to);
      if (!tag.startsWith("</")) opened.push(tag.slice(1, -1));
      else if (opened[opened.length - 1] === tag.slice(2, -1)) opened.pop();
      else out.push(tag);
    } });
    out.push(...opened.map((tag) => `<${tag}>`));
    for (const row of text.split("\n")) {
      const rest = spans(row).filter((span) => span.name.endsWith(":highlight")).reverse().reduce((left, span) => left.slice(0, span.from) + left.slice(span.to), row);
      if (rest.includes("==")) out.push("==");
    }
    [...text].forEach((char, at) => { if ("*~^".includes(char) && !signs.has(at)) out.push(char); });
  }
  return out;
}

const letters = (text: string) => text.replace(/<\/?[a-z]+>/g, "").replace(/[*~^=\s#>-]/g, "");

const TOGGLES = [["grassetto", toggleBold], ["corsivo", toggleItalic], ["barrato", toggleStrikethrough], ["evidenziato", toggleHighlight], ["sottolineato", toggleUnderline], ["apice", toggleSuperscript], ["pedice", toggleSubscript]] as const;

function twice(seed: number, bank: Bench, breaks: string): void {
  const next = random(seed);
  const { doc, spots } = noteOf(next);
  const selection = selectionOf(next, spots, 3);
  const [name, toggle] = TOGGLES[Math.floor(next() * TOGGLES.length)]!;
  bank.load(doc.split("\n").join(breaks), selection);
  const before = bank.view.state.selection;
  toggle(bank.view);
  const once = bank.view.state.doc.toString();
  const label = `seme ${seed}, ${name}, ${show(doc, selection)}\n→ ${JSON.stringify(once)}`;
  expect(letters(once), label).toBe(letters(doc));
  const left = strays(bank.view.state);
  if (left.length && !strays(EditorState.create({ doc })).length) expect.fail(`resta ${left.join(" ")}: ${label}`);
  toggle(bank.view);
  expect(bank.view.state.doc.toString(), label).toBe(doc);
  expect(bank.view.state.selection.eq(before), `selezione: ${label}`).toBe(true);
}

function cut(seed: number, bank: Bench, breaks: string): void {
  const next = random(seed);
  const { doc, spots } = noteOf(next);
  const selection = selectionOf(next, spots, 3);
  const text = ["", "", "Z", "Q\n\nW", "Q\nW"][Math.floor(next() * 5)]!;
  bank.load(doc.split("\n").join(breaks), selection);
  const { view } = bank;
  if (text) view.dispatch(view.state.update({ ...view.state.replaceSelection(text), userEvent: text.length > 1 ? "input.paste" : "input.type" }));
  else if (!runScopeHandlers(view, new KeyboardEvent("keydown", { key: "Backspace" }), "editor")) deleteCharBackward(view);
  const result = view.state.doc.toString();
  const label = `seme ${seed}, ${JSON.stringify(text) || "Backspace"}, ${show(doc, selection)}\n→ ${JSON.stringify(result)}`;
  if (selection.ranges.every((range) => !range.empty)) {
    const plain = EditorState.create({ doc, selection, extensions: EditorState.allowMultipleSelections.of(true) });
    expect(letters(result), label).toBe(letters(plain.update(plain.replaceSelection(text)).state.doc.toString()));
  }
  const left = strays(view.state);
  if (left.length && !strays(EditorState.create({ doc })).length) expect.fail(`resta ${left.join(" ")}: ${label}`);
  if (result === doc) return;
  undo(view);
  expect(view.state.doc.toString(), `annulla: ${label}`).toBe(doc);
  redo(view);
  expect(view.state.doc.toString(), `ripeti: ${label}`).toBe(result);
}

function every(act: (seed: number) => void): void {
  const failures: string[] = [];
  for (let seed = 1; seed <= CASES; seed++) {
    try { act(seed); } catch (error) { failures.push(`${seed}: ${String(error instanceof Error ? error.message : error)}`); }
  }
  expect(failures.slice(0, 12).join("\n\n"), `${failures.length} su ${CASES}`).toBe("");
}

describe("formati e tagli a caso", () => {
  it.each([["mai", "\n"], ["elemento", "\n"], ["mai", "\r\n"]] as const)("lo stesso formato due volte rende la nota di prima, con `%s`", (policy, breaks) => {
    const bank = bench(policy);
    every((seed) => twice(seed, bank, breaks));
  }, 600_000);

  it.each(["\n", "\r\n"])("coi segni nascosti un taglio non ne lascia di spaiati (%j)", (breaks) => {
    const bank = bench("mai");
    every((seed) => cut(seed, bank, breaks));
  }, 600_000);
});
