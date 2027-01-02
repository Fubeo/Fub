import { describe, expect, it } from "vitest";
import { history, undo } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { syntaxTree } from "@codemirror/language";
import { EditorState, type Extension, type Transaction, type TransactionSpec } from "@codemirror/state";
import { smartLists } from "../../../smart-lists";
import { parsed } from "../test-support";
import { markdownGrammar } from "../grammar";
import { type Block, blockModel } from "./model";
import { type BlockRun, moveSiblings, nestRun, outdentRun, siblingsOf } from "./move";
import { renumberLists } from "../renumber";
import { cutRun, deleteRun, duplicateRun } from "./selection";
import { transformTo, type TransformTarget } from "./transform";

// Il testo di una voce che non è di nessun blocco dell'elenco (un paragrafo, un
// codice, una citazione fra due sottovoci): un gesto sulle sottovoci lo lascia
// dov'è. Prima gli esempi, poi elenchi annidati a caso con semi fissi.

const renumbers: Extension = [smartLists.of(false), renumberLists];

function stateOf(doc: string, extra: Extension = []): EditorState {
  return parsed(EditorState.create({ doc, extensions: [markdown({ base: markdownGrammar }), blockModel, history(), extra] }));
}
const blocksOf = (state: EditorState) => state.field(blockModel).blocks;
const indexAt = (state: EditorState, text: string) => blocksOf(state).findIndex((block) => state.sliceDoc(block.from, block.to).trimStart().startsWith(text));
const runOf = (state: EditorState, first: string, last = first): BlockRun => ({ first: indexAt(state, first), last: indexAt(state, last) });

const NOTE = "- a\n  - b\n\n  Paragrafo di a.\n\n  - c\n  - d\n\n  Coda di a.\n- e";

describe("il testo fra due sottovoci resta dov'è", () => {
  const after = (doc: string, make: (state: EditorState) => TransactionSpec | null): string => {
    const state = stateOf(doc);
    return state.update(make(state)!).state.doc.toString();
  };

  it("eliminare la voce sopra, quella sotto, tutte", () => {
    expect(after(NOTE, (s) => deleteRun(s, blocksOf(s), runOf(s, "- b")))).toBe("- a\n\n  Paragrafo di a.\n\n  - c\n  - d\n\n  Coda di a.\n- e");
    expect(after(NOTE, (s) => deleteRun(s, blocksOf(s), runOf(s, "- d")))).toBe("- a\n  - b\n\n  Paragrafo di a.\n\n  - c\n\n  Coda di a.\n- e");
    expect(after(NOTE, (s) => deleteRun(s, blocksOf(s), runOf(s, "- b", "- d")))).toBe("- a\n\n  Paragrafo di a.\n\n  Coda di a.\n- e");
  });

  it("spostare una voce le fa passare davanti il paragrafo, che resta", () => {
    const moved = after(NOTE, (s) => moveSiblings(s, blocksOf(s), indexAt(s, "- b"), indexAt(s, "- b"), -1));
    expect(moved).toBe("- a\n\n  Paragrafo di a.\n\n  - c\n  - d\n  - b\n\n  Coda di a.\n- e");
  });

  it("portare fuori una voce non porta fuori il paragrafo", () => {
    const out = after(NOTE, (s) => outdentRun(s, blocksOf(s), runOf(s, "- b", "- c")));
    expect(out).toBe("- a\n\n  Paragrafo di a.\n\n  - d\n\n  Coda di a.\n- b\n- c\n- e");
  });

  it("duplicare una tratta non raddoppia il paragrafo", () => {
    const twice = after(NOTE, (s) => duplicateRun(s, blocksOf(s), runOf(s, "- b", "- c")));
    expect(twice.split("Paragrafo di a.")).toHaveLength(2);
    expect(twice).toBe("- a\n  - b\n\n  Paragrafo di a.\n\n  - c\n  - b\n  - c\n  - d\n\n  Coda di a.\n- e");
  });
});

describe("elenchi a caso", () => {
  /// Quante note. `FUB_GESTI` ne prova di più a mano.
  const CASES = Number((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env["FUB_GESTI"] ?? 150);

  function random(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /// Un elenco annidato: ogni riga di testo ha una parola che c'è una volta sola.
  function noteOf(next: () => number): string {
    let words = 0;
    const lines: string[] = [];
    const word = () => `w${words++}w`;
    const blank = () => { if (lines.length > 0 && lines[lines.length - 1] !== "") lines.push(""); };
    const items = (indent: string, depth: number) => {
      const loose = next() < 0.25;
      const count = 1 + Math.floor(next() * 3);
      for (let k = 0; k < count; k++) {
        if (loose && k > 0) blank();
        lines.push(`${indent}- ${next() < 0.2 ? "[ ] " : ""}${word()}`);
        if (next() < 0.15) lines.push(`${indent}  ${word()}`);
        for (let part = Math.floor(next() * (depth < 2 ? 5 : 2)); part > 0; part--) {
          const kind = next();
          if (kind < 0.5 && depth < 2) items(`${indent}  `, depth + 1);
          else if (kind < 0.7) { blank(); lines.push(`${indent}  ${word()}`); blank(); }
          else if (kind < 0.85) { if (next() < 0.5) blank(); lines.push(`${indent}  \`\`\``, `${indent}  ${word()}`, "", `${indent}  ${word()}`, `${indent}  \`\`\``); if (next() < 0.5) blank(); }
          else { if (next() < 0.5) blank(); lines.push(`${indent}  > ${word()}`); blank(); }
        }
      }
    };
    if (next() < 0.3) { lines.push(word()); blank(); }
    items("", 0);
    if (next() < 0.5) { blank(); lines.push(word()); }
    return lines.join("\n").replace(/\n+$/, "");
  }

  /// Dove sta ogni parola: le voci che la contengono e il suo tipo di blocco.
  function homes(state: EditorState): Map<string, string> {
    const out = new Map<string, string>();
    const text = state.doc.toString();
    for (const found of text.matchAll(/w\d+w/g)) {
      const chain: string[] = [];
      for (let node = syntaxTree(state).resolveInner(found.index, 1); node.parent; node = node.parent) {
        if (node.name === "ListItem") {
          const own = /w\d+w/.exec(text.slice(node.from))![0];
          chain.push(own === found[0] ? "sé" : own);
        } else if (/^(?:FencedCode|Blockquote|Paragraph|Task|BulletList|OrderedList|(?:ATX|Setext)Heading\d|HTMLBlock)$/.test(node.name)) chain.push(node.name);
      }
      out.set(found[0], chain.join(" < "));
    }
    return out;
  }

  const full = (text: string) => text.split("\n").filter((line) => line.trim() !== "");
  const wordsIn = (text: string) => text.match(/w\d+w/g) ?? [];

  /// Una tratta di fratelli, più spesso di sottovoci che ne hanno altre dopo.
  function pickRun(blocks: readonly Block[], next: () => number): BlockRun {
    let first = 0;
    for (let tries = 0; tries < 6; tries++) {
      first = Math.floor(next() * blocks.length);
      if (blocks[first]!.parent >= 0 && siblingsOf(blocks, first).slice(-1)[0] !== first) break;
    }
    const sibs = siblingsOf(blocks, first);
    return { first, last: sibs[Math.min(sibs.length - 1, sibs.indexOf(first) + Math.floor(next() * 4))]! };
  }

  /// Il testo dei blocchi scelti, e nient'altro.
  function chosenWords(state: EditorState, run: BlockRun): Set<string> {
    const blocks = blocksOf(state);
    return new Set(siblingsOf(blocks, run.first).filter((k) => k >= run.first && k <= run.last)
      .flatMap((k) => wordsIn(state.sliceDoc(blocks[k]!.from, blocks[k]!.to))));
  }

  it("eliminare, tagliare, spostare, annidare, portare fuori: ogni altra riga resta una volta, in ordine e dov'era", () => {
    let split = 0;
    for (let seed = 1; seed <= CASES; seed++) {
      const next = random(seed);
      const state = stateOf(noteOf(next));
      const before = state.doc.toString();
      const blocks = blocksOf(state);
      const run = pickRun(blocks, next);
      const sibs = siblingsOf(blocks, run.first);
      const chosen = chosenWords(state, run);
      if (wordsIn(state.sliceDoc(blocks[run.first]!.from, blocks[run.last]!.to)).length > chosen.size) split++;
      const place = Math.floor(next() * (sibs.length + 1));
      const under = sibs[Math.floor(next() * sibs.length)]!;
      const old = homes(state);
      const lines = (text: string, mine: boolean) => full(text)
        .filter((line) => { const word = wordsIn(line)[0]; return word !== undefined && chosen.has(word) === mine; });
      const gestures: [string, TransactionSpec | null, "via" | "resta" | "altrove"][] = [
        ["elimina", deleteRun(state, blocks, run), "via"],
        ["taglia", cutRun(state, blocks, run), "via"],
        ["sposta", moveSiblings(state, blocks, run.first, run.last, place === sibs.length ? -1 : sibs[place]!), "resta"],
        ["annida", nestRun(state, blocks, run, under), "altrove"],
        ["porta fuori", outdentRun(state, blocks, run), "altrove"],
      ];
      for (const [name, spec, fate] of gestures) {
        if (!spec) continue;
        const done = parsed(state.update(spec).state);
        const after = done.doc.toString();
        const say = `seme ${seed}, ${name} ${[...chosen].join(" ")}\n${before}\n=====>\n${after}`;
        expect(lines(after, false), say).toEqual(lines(before, false));
        expect(lines(after, true).map((line) => line.trim()), say).toEqual(fate === "via" ? [] : lines(before, true).map((line) => line.trim()));
        const now = homes(done);
        for (const [word, home] of old) {
          if (chosen.has(word) ? fate === "resta" : true) expect(`${word}: ${now.get(word)}`, say).toBe(`${word}: ${home}`);
        }
        let back = done;
        undo({ state: done, dispatch: (tr) => { back = tr.state; } });
        expect(back.doc.toString(), say).toBe(before);
      }
    }
    // Il generatore prova davvero il caso: tratte col testo di nessuno in mezzo.
    expect(split).toBeGreaterThan(CASES / 40);
  });

  it("duplicare: la copia ha i soli blocchi scelti, e il resto non cambia", () => {
    for (let seed = 1; seed <= CASES; seed++) {
      const next = random(seed);
      const state = stateOf(noteOf(next));
      const blocks = blocksOf(state);
      const run = pickRun(blocks, next);
      const chosen = chosenWords(state, run);
      const done = parsed(state.update(duplicateRun(state, blocks, run)).state);
      const say = `seme ${seed}, ${[...chosen].join(" ")}\n${state.doc}\n=====>\n${done.doc}`;
      const count = new Map<string, number>();
      for (const word of wordsIn(done.doc.toString())) count.set(word, (count.get(word) ?? 0) + 1);
      for (const word of wordsIn(state.doc.toString())) expect(`${word} ${count.get(word)}`, say).toBe(`${word} ${chosen.has(word) ? 2 : 1}`);
    }
  });

  /// Una nota di blocchi diversi attaccati l'uno all'altro, com'è un file
  /// scritto altrove: chi toglie o cambia quello in mezzo fa toccare i vicini.
  function tightNote(next: () => number): string {
    let words = 0;
    const word = () => `w${words++}w`;
    const lines: string[] = [];
    const some = (max: number) => 1 + Math.floor(next() * max);
    let last = "";
    for (let part = 3 + Math.floor(next() * 5); part > 0; part--) {
      const kind = ["titolo", "sottolineato", "testo", "punti", "asterischi", "numeri", "citazione", "codice"][Math.floor(next() * 8)]!;
      const blank = next() < 0.3 || (kind === last)
        // Qui i due sarebbero già un blocco solo.
        || ((kind === "testo" || kind === "sottolineato") && /testo|punti|asterischi|numeri|citazione/.test(last)) || (kind === "numeri" && last === "testo");
      if (blank && lines.length > 0) lines.push("");
      last = kind;
      if (kind === "titolo") lines.push(`${"#".repeat(some(3))} ${word()}`);
      else if (kind === "sottolineato") lines.push(word(), "===");
      else if (kind === "testo") for (let n = some(2); n > 0; n--) lines.push(word());
      else if (kind === "citazione") for (let n = some(2); n > 0; n--) lines.push(`> ${word()}`);
      else if (kind === "codice") lines.push("```", word(), "```");
      else for (let n = 1, all = some(3); n <= all; n++) {
        const mark = kind === "numeri" ? `${n}.` : kind === "punti" ? "-" : "*";
        lines.push(`${mark} ${word()}`);
        if (next() < 0.25) lines.push(`${" ".repeat(mark.length + 1)}- ${word()}`);
      }
    }
    return lines.join("\n");
  }

  const TARGETS: readonly TransformTarget[] = ["paragraph", "heading1", "heading3", "bullet", "ordered", "task", "quote", "callout", "code", "details"];

  it("note attaccate: i blocchi non toccati tengono specie, testo e posto, anche trasformando", () => {
    let added = 0;
    const wrong: string[] = [];
    for (let seed = 1; seed <= CASES * 2; seed++) {
      const next = random(seed * 7919);
      const state = stateOf(tightNote(next), renumbers);
      const before = state.doc.toString();
      const blocks = blocksOf(state);
      const run = pickRun(blocks, next);
      const sibs = siblingsOf(blocks, run.first);
      const chosen = chosenWords(state, run);
      const mine = sibs.filter((k) => k >= run.first && k <= run.last);
      const place = Math.floor(next() * (sibs.length + 1));
      const under = sibs[Math.floor(next() * sibs.length)]!;
      const target = TARGETS[Math.floor(next() * TARGETS.length)]!;
      const old = homes(state);
      const gestures: [string, (dispatch: (tr: Transaction) => void) => void, number][] = [
        ["elimina", (go) => go(state.update(deleteRun(state, blocks, run))), 0],
        ["duplica", (go) => go(state.update(duplicateRun(state, blocks, run))), 2],
        ["sposta", (go) => { const spec = moveSiblings(state, blocks, run.first, run.last, place === sibs.length ? -1 : sibs[place]!); if (spec) go(state.update(spec)); }, 1],
        ["annida", (go) => { const spec = nestRun(state, blocks, run, under); if (spec) go(state.update(spec)); }, 1],
        ["porta fuori", (go) => { const spec = outdentRun(state, blocks, run); if (spec) go(state.update(spec)); }, 1],
        [`trasforma in ${target}`, (go) => { transformTo(target, mine)({ state, dispatch: go }); }, 1],
      ];
      for (const [name, act, times] of gestures) {
        let done: EditorState | null = null;
        act((tr) => { done = parsed(tr.state); });
        if (!done) continue;
        const ended = done as EditorState;
        const after = ended.doc.toString();
        const say = `seme ${seed}, ${name} ${[...chosen].join(" ")}\n${before}\n=====>\n${after}`;
        const now = homes(ended);
        const all = wordsIn(after);
        const bad = [...old].filter(([word, home]) => {
          const seen = all.filter((each) => each === word).length;
          return seen !== (chosen.has(word) ? times : 1) || ((!chosen.has(word) || name === "sposta") && now.get(word) !== home);
        }).map(([word, home]) => `${word}: ${home} -> ${now.get(word)}`);
        if (bad.length > 0) wrong.push(`${say}\n!! ${bad.join("; ")}`);
        if (after.split("\n\n").length > before.split("\n\n").length) added++;
        let back = ended;
        undo({ state: ended, dispatch: (tr) => { back = tr.state; } });
        expect(back.doc.toString(), say).toBe(before);
      }
    }
    expect(wrong, `${wrong.length} casi\n${wrong.slice(0, 6).join("\n\n")}`).toEqual([]);
    expect(added).toBeGreaterThan(0);
  });
});
