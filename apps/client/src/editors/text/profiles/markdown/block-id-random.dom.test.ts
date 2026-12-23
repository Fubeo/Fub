// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { deleteCharBackward, deleteCharForward, insertNewlineAndIndent, isolateHistory, redo, undo } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { Prec } from "@codemirror/state";
import { type EditorView, runScopeHandlers } from "@codemirror/view";
import { createTextEngine } from "../../engine";
import { liveReveal } from "../../live-reveal";
import { blockIdMarks } from "./block-id";
import { markdownGrammar } from "./grammar";
import { livePreview } from "./livepreview";
import { parsedView } from "./test-support";

// Gesti a caso, in fila, coi segni nascosti. Il giudice non sa come fa il
// filtro: confronta la nota con la stessa scritta senza indirizzi, dove si fa
// lo stesso gesto. Ogni blocco ha una lettera sua, e gli indirizzi hanno nomi
// che nel testo non compaiono (`^r1`, `^p1`, `^t1`); quelli nel codice e nelle
// formule (`^u1`) sono testo. `FUB_GESTI=<n>` prova più sequenze, `FUB_SEME=<n>`
// comincia da un'altra.

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const CASES = Number(env["FUB_GESTI"] ?? 500);
const FIRST = Number(env["FUB_SEME"] ?? 1);
const STEPS = 3;

const done: (() => void)[] = [];
afterEach(() => { for (const close of done.splice(0)) close(); });

function bench() {
  const parent = document.createElement("div");
  document.body.append(parent);
  const engine = createTextEngine(parent, {
    onChange() {}, onSelectionChange() {},
    extensions: () => [markdown({ base: markdownGrammar }), Prec.highest(liveReveal.of("mai")), livePreview({ openWikilink() {}, searchTag() {} }), blockIdMarks],
  });
  done.push(() => { engine.destroy(); parent.remove(); });
  let opened = 0;
  return {
    get view() { return parsedView(parent); },
    load(doc: string, anchor = 0, head = anchor) {
      // Una nota diversa ogni volta: la cronologia ricomincia.
      engine.setDoc(`${opened++}`);
      engine.setDoc(doc);
      parsedView(parent).dispatch({ selection: { anchor, head }, filter: false });
    },
  };
}
type Bench = ReturnType<typeof bench>;

function random(seed: number): () => number {
  let state = seed * 2654435761 >>> 0;
  return () => {
    state = state + 0x6d2b79f5 >>> 0;
    let t = state;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/// Un indirizzo della nota: con lo spazio, o con la riga vuota, che lo stacca.
const SIGN = /(?:\n\n\^[rptu]\d+(?=\n|$)|[ \t]\^[rptu]\d+(?=\n|$))/g;
/// Il testo senza nessun nome di indirizzo, dovunque sia.
const strip = (text: string) => text.replace(/(?:\n\n|[ \t])?\^[rptu]\d+/g, "");
const signsOf = (text: string): string[] => text.match(/\^[rptu]\d+/g) ?? [];
const count = (text: string, sign: string) => signsOf(text).filter((each) => each === sign).length;
/// Le righe vuote che un indirizzo su una riga sua vuole attorno non contano.
const loose = (text: string, alone: boolean) => text.replace(/[ \t]*\n[ \t]*/g, "\n").replace(/\n{2,}/g, alone ? "\n" : "\n\n").trim();

const LETTERS = "abcdefghjklm";
function noteOf(next: () => number): string {
  const blocks = 2 + Math.floor(next() * 3);
  const out: string[] = [];
  for (let k = 0; k < blocks; k++) {
    const word = (n: number) => LETTERS[k]!.repeat(n);
    const text = `${word(3)} ${word(2)}`;
    const id = next() < 0.75 ? `^r${k + 1}` : "";
    const tail = id && ` ${id}`;
    const lone = id && `\n\n${id}`;
    const kind = next();
    out.push(kind < 0.3 ? text + tail
      : kind < 0.4 ? `${text}\n${word(4)}${tail}`
        : kind < 0.5 ? `- ${text}${tail}`
          : kind < 0.58 ? `> ${text}${tail}`
            : kind < 0.64 ? `# ${text}${tail}`
              : kind < 0.72 ? text + lone
                : kind < 0.82 ? `| ${word(2)} | ${word(3)} |\n| --- | --- |\n| ${word(1)} | ${word(2)} |${lone}`
                  : kind < 0.92 ? `\`\`\`\n${word(3)} = ${word(1)} ^u${k + 1}\n\`\`\`${lone}`
                    : `$$\n${word(2)} ^u${k + 1}\n$$${lone}`);
  }
  return out.join("\n\n");
}

/// I tratti che non si vedono, e dove finisce il testo del loro blocco.
interface Hidden { readonly cut: number; readonly to: number; readonly lone: boolean; readonly sign: string }
function hiddenOf(doc: string): Hidden[] {
  const tree = markdownGrammar.parser.parse(doc);
  const text = (at: number) => {
    for (let node = tree.resolveInner(at, 1); ; node = node.parent) {
      if (/Code|HTML|Comment/.test(node.name)) return true;
      if (node.name === "Paragraph") return doc.slice(node.from, at).split("$$").length % 2 === 0 && doc.slice(at, node.to).includes("$$");
      if (!node.parent) return false;
    }
  };
  return [...doc.matchAll(SIGN)].filter((found) => !text(found.index + found[0].indexOf("^")))
    .map((found) => ({ cut: found.index, to: found.index + found[0].length, lone: found[0].startsWith("\n"), sign: found[0].trim() }));
}

const PASTES = ["Q", "Q ^p1", "Q\nW", "Q\n\nW ^p2", "Q ^p1\n\nW", "```\nQ ^p7\n```", "x = Q ^p8", "| Q | W |\n| --- | --- |\n| W | Q |\n\n^p3"];
type Kind = "scrive" | "indirizzo" | "Backspace" | "Canc" | "Invio" | "incolla" | "taglia" | "trascina";
const KINDS: readonly Kind[] = ["scrive", "scrive", "indirizzo", "Backspace", "Backspace", "Canc", "Canc", "Invio", "incolla", "incolla", "incolla", "taglia", "trascina"];

function write(view: EditorView, text: string, userEvent: string): void {
  view.dispatch(view.state.update({ ...view.state.replaceSelection(view.state.toText(text)), userEvent }));
}

function perform(bank: Bench, kind: Kind, text: string, drop: number): void {
  const { view } = bank;
  const { main } = view.state.selection;
  if (kind === "scrive") write(view, text, "input.type");
  else if (kind === "indirizzo") for (const char of text) write(bank.view, char, "input.type");
  else if (kind === "incolla") write(view, text, "input.paste");
  else if (kind === "Invio") insertNewlineAndIndent(view);
  else if (kind === "taglia") { if (!main.empty) view.dispatch(view.state.update({ ...view.state.replaceSelection(""), userEvent: "delete.cut" })); }
  else if (kind === "trascina") {
    const moved = view.state.doc.slice(main.from, main.to);
    const changes = view.state.changes([{ from: main.from, to: main.to }, { from: drop, insert: moved }]);
    view.dispatch({ changes, selection: { anchor: changes.mapPos(drop, -1), head: changes.mapPos(drop, 1) }, userEvent: "move.drop" });
  } else if (!runScopeHandlers(view, new KeyboardEvent("keydown", { key: kind === "Canc" ? "Delete" : kind }), "editor")) (kind === "Canc" ? deleteCharForward : deleteCharBackward)(view);
}

/// Il blocco di `pos` in `doc`, con l'indirizzo su una riga sua che lo segue.
function blockAt(doc: string, pos: number): string {
  let node = markdownGrammar.parser.parse(doc).resolveInner(pos, -1);
  while (node.parent && !/^(?:Paragraph|(?:ATX|Setext)Heading\d|FencedCode|CodeBlock|Table|HTMLBlock)$/.test(node.name)) node = node.parent;
  const [from, to] = node.parent ? [node.from, node.to] : [doc.lastIndexOf("\n", pos - 1) + 1, `${doc}\n`.indexOf("\n", pos)];
  return doc.slice(from, to) + (/^[ \t]*\n\s*\n\^[rptu]\d+(?=\n|$)/.exec(doc.slice(to))?.[0] ?? "");
}

const broken = (doc: string) => /^(?!\$\$$).*\$|^(?!```$).*`|\^(?![rptu]\d+(?:\s|$))|\^\S+[ \t]+\^|^[ \t]+\^/m.test(doc);

function sequence(seed: number, bank: Bench, bare: Bench, breaks: string): void {
  const next = random(seed);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)]!;
  bank.load(noteOf(next).split("\n").join(breaks));
  const known = new Set(signsOf(bank.view.state.doc.toString()));
  let story = "";
  for (let step = 1; step <= STEPS; step++) {
    const doc = bank.view.state.doc.toString();
    const hidden = hiddenOf(doc);
    // Con due indirizzi uguali, o uno guastato da un gesto fatto dove è testo,
    // non si sa più di chi si parla. Lo stesso con un recinto a metà di una riga.
    if (broken(doc) || new Set(signsOf(doc)).size !== signsOf(doc).length) return;
    const plain = hidden.reduceRight((text, { cut, to }) => text.slice(0, cut) + text.slice(to), doc);
    const toPlain = (pos: number) => pos - hidden.reduce((sum, { cut, to }) => sum + Math.max(0, Math.min(pos, to) - cut), 0);
    // Il cursore non si ferma dentro un tratto nascosto.
    const spot = () => {
      const near = hidden.length && next() < 0.5 ? pick(hidden) : null;
      const pos = near ? pick([near.cut, near.cut, near.to, near.to + 1, near.to + 2, near.cut - 1]) : Math.floor(next() * (doc.length + 1));
      const at = Math.min(doc.length, Math.max(0, pos));
      const inside = hidden.find(({ cut, to, lone }) => cut < at && (at < to || (lone && at === to)));
      return inside ? inside.cut : at;
    };
    const kind = pick(KINDS);
    // Metà dei tasti dove il gesto di prima ha lasciato il cursore.
    const here = step > 1 && next() < 0.5 && kind !== "taglia" && kind !== "trascina";
    if (!here) {
      const first = spot();
      bank.view.dispatch({ selection: { anchor: first, head: kind === "taglia" || kind === "trascina" || next() < 0.35 ? spot() : first } });
    }
    const { anchor, head } = bank.view.state.selection.main;
    const [from, to] = [Math.min(anchor, head), Math.max(anchor, head)];
    const drop = spot();
    let text = kind === "scrive" ? "Z" : kind === "indirizzo" ? ` ^t${step}` : kind === "incolla" ? pick([...PASTES, doc, doc.slice(from, to)]) : kind === "trascina" ? doc.slice(from, to) : "";
    if (kind === "trascina" && ((from <= drop && drop <= to) || !strip(text).trim() || toPlain(from) === toPlain(to))) return;
    if ((kind === "Backspace" || kind === "Canc") && from !== to && toPlain(from) === toPlain(to)) return;
    if (kind === "trascina" && broken(text)) return;
    if ((kind === "taglia" && from === to) || (kind === "incolla" && !text)) return;
    const label = `seme ${seed}, passo ${step}: ${kind} ${JSON.stringify(text)}, ${JSON.stringify(doc)} @ ${anchor}-${head}${kind === "trascina" ? ` in ${drop}` : ""}`;
    story += `\n${label}`;

    bank.view.dispatch({ annotations: isolateHistory.of("full") });
    perform(bank, kind, text, drop);
    const result = bank.view.state.doc.toString();
    const say = (what: string) => `${what}:${story}\n→ ${JSON.stringify(result)}`;

    // a, b) Il testo che si vede è quello dello stesso gesto senza indirizzi, e
    // ciò che si scrive c'è tutto. L'indirizzo in coda a ciò che si incolla può
    // cedere il posto al testo, o all'indirizzo, che gli viene dopo.
    const after = (insert: string) => {
      bare.load(plain.split("\n").join(breaks), toPlain(anchor), toPlain(head));
      if (kind === "trascina") {
        const changes = bare.view.state.changes([{ from: toPlain(from), to: toPlain(to) }, { from: toPlain(drop), insert: bare.view.state.toText(insert) }]);
        bare.view.dispatch({ changes, filter: false });
      } else perform(bare, kind, insert, toPlain(drop));
      return bare.view.state.doc.toString();
    };
    const inserted: string = kind === "incolla" || kind === "trascina" || kind === "indirizzo" ? text : "";
    const mine = new Set(signsOf(inserted));
    const others = (text: string) => text.replace(/(?:\n\n|[ \t])?\^[rptu]\d+/g, (found) => (mine.has(found.trim()) ? found : ""));
    let expected = after(text);
    const tail = /(?:\n\n|[ \t])\^[rptu]\d+$/.exec(inserted);
    const at = kind === "trascina" ? toPlain(drop) : toPlain(from);
    let arrived = inserted;
    if (tail && kind !== "indirizzo" && inserted.slice(0, tail.index).trim() && !count(result, tail[0].trim()) && !result.includes(inserted)) {
      const rest = /^[^\n]*/.exec(plain.slice(kind === "trascina" ? at : toPlain(to)))![0].trim();
      const signed = hidden.some(({ sign }) => ["\n\n", " "].some((gap) => result.replace(/[ \t]+\^/g, " ^").replace(/[ \t]+\n/g, "\n").includes(inserted.slice(0, tail.index).trimEnd() + gap + sign)));
      if (rest || signed) { arrived = inserted.slice(0, tail.index); expected = after(arrived); }
    }
    // Un tasto che riunirebbe due blocchi con un indirizzo per uno non fa niente.
    const refused = result === doc && (signsOf(doc).length > 1 || hidden.some(({ lone }) => lone)) && (kind === "Backspace" || kind === "Canc" || kind === "taglia")
      && (anchor === head ? plain.length - expected.length <= 4 : !plain.slice(toPlain(from), toPlain(to)).trim());
    // Tagliato a metà un recinto, che cosa ne resta lo decide chi ne chiude i segni.
    const cutFence = kind !== "incolla" && (broken(result) || broken(expected));
    if (!refused && !cutFence) {
      // Il cursore può restare sulla riga nascosta di un indirizzo, dopo di lui:
      // lì si scrive il paragrafo dopo.
      const under = hidden.some(({ to: end, lone }) => lone && [from, drop].includes(end));
      const alone = /\n\^[rptu]\d+(?=\n|$)/.test(result);
      if ((under ? strip(result).replace(/\n/g, "") !== strip(expected).replace(/\n/g, "") : loose(strip(result), alone) !== loose(strip(expected), alone))) expect.fail(`${say("il testo")}\n≠ ${JSON.stringify(expected)}`);
      if (arrived && !(kind === "incolla" && result === doc && arrived === doc.slice(from, to)) && !others(result).includes(arrived) && !loose(strip(result), alone).includes(loose(strip(arrived), alone))) expect.fail(say("ciò che si scrive"));
      for (const sign of kind === "indirizzo" || result.includes(arrived) ? [] : new Set(signsOf(arrived))) if (count(result, sign) < count(arrived, sign)) expect.fail(say(`perso l'incollato ${sign}`));
    }
    for (const sign of signsOf(kind === "indirizzo" ? result : arrived)) known.add(sign);

    // c) Nessun indirizzo in più.
    for (const sign of new Set(signsOf(result))) {
      if (![...known].some((each) => sign.startsWith(each))) expect.fail(say(`nato ${sign}`));
      const most = Math.max(1, count(doc, sign) - (kind === "trascina" ? count(inserted, sign) : 0)) + (kind === "trascina" ? 0 : count(inserted, sign));
      if (count(result, sign) > most) expect.fail(say(`doppio ${sign}`));
    }
    // d) Nessuno se ne va se il suo blocco ha ancora testo, a meno che si sia
    // riunito a un altro; e resta col suo.
    for (const { sign, cut } of refused ? [] : hidden) {
      // L'ultima lettera del suo blocco che altrove non c'è.
      const own = blockAt(doc, cut);
      const elsewhere = doc.replace(own, "");
      const letter = [...own.slice(0, own.indexOf(sign)).replace(/[^a-m]/g, "")].reverse().find((each) => !elsewhere.includes(each));
      // Una battuta e un a capo non ne perdono nessuno.
      if ((kind === "scrive" || kind === "indirizzo" || kind === "Invio") && from === to && !result.includes(sign)) expect.fail(say(`perso ${sign}`));
      if (!letter || signsOf(inserted).includes(sign) || inserted.includes(letter)) continue;
      const last = result.lastIndexOf(letter);
      if (last < 0) continue;
      const block = blockAt(result, last + 1);
      // Un incollato con più paragrafi in mezzo a lui: resta con la sua coda.
      const end = /[^a-m\s]?$/.exec(own.slice(0, own.indexOf(sign)).trimEnd())![0];
      if (end && ["\n\n", " "].some((gap) => result.includes(end + gap + "^"))) continue;
      if (!block.includes(sign) && !signsOf(block).length) expect.fail(say(result.includes(sign) ? `${sign} con un altro blocco` : `perso ${sign}`));
    }

    // e) Annulla e Ripeti esatti.
    if (result !== doc && next() < 0.35) {
      let steps = 0;
      while (bank.view.state.doc.toString() !== doc && steps < 8) { undo(bank.view); steps++; }
      expect(bank.view.state.doc.toString(), say("annulla")).toBe(doc);
      while (steps--) redo(bank.view);
      expect(bank.view.state.doc.toString(), say("ripeti")).toBe(result);
    }
    // Il cursore lascia la riga di un indirizzo appena scritto: è un indirizzo.
    if (kind === "indirizzo") { bank.view.dispatch({ selection: { anchor: 0 } }); if (/^[^\n]*\^t\d/.test(result)) return; }
  }
}

describe("gesti a caso accanto agli indirizzi nascosti", () => {
  it.each([["LF", "\n"], ["CRLF", "\r\n"]])("in una nota %s", async (_name, breaks) => {
    const bank = bench();
    const bare = bench();
    const failures: string[] = [];
    for (let seed = FIRST; seed < FIRST + CASES; seed++) {
      // Una pausa ogni tanto, o la pagina finta tiene in memoria ogni tabella vista.
      if (seed % 100 === 0) await new Promise((next) => setTimeout(next));
      try { sequence(seed, bank, bare, breaks); } catch (error) { failures.push(String(error instanceof Error ? error.message : error)); }
    }
    expect(failures.slice(0, 12).join("\n\n"), `${failures.length} su ${CASES}`).toBe("");
  }, 600_000);
});
