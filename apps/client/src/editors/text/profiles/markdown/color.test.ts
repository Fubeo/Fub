import { describe, expect, it } from "vitest";
import { EditorSelection, EditorState, type TransactionSpec } from "@codemirror/state";
import { colorsAt, setContentColor, type ColorKind, type ContentColor } from "./color";
import { colorClasses, renderInline } from "./render-inline";
import { MARKDOWN_ACTIONS } from "./actions";
import { markdown } from "@codemirror/lang-markdown";
import { markdownGrammar } from "./grammar";

// I colori del contenuto (K1): classi fisse, un tag che avvolge, una classe
// che cambia al posto di un secondo tag.

const at = (doc: string, anchor: number, head = anchor) =>
  EditorState.create({ doc, selection: EditorSelection.single(anchor, head) });

const color = (state: EditorState, kind: ColorKind, value: ContentColor | null, range?: { from: number; to: number }) => {
  let next: EditorState | null = null;
  const ran = setContentColor(kind, value, range)({ state, dispatch: (tr) => void (next = tr.state) });
  return { ran, state: next as EditorState | null, doc: (next as EditorState | null)?.doc.toString() ?? null };
};

describe("le classi ammesse", () => {
  it("al più un colore del testo e uno del fondo, dei nove nomi", () => {
    expect(colorClasses("fub-color-red")).toBe("fub-color-red");
    expect(colorClasses(" fub-bg-blue  fub-color-gray ")).toBe("fub-color-gray fub-bg-blue");
    expect(colorClasses("fub-color-red fub-color-blue")).toBeNull();
    expect(colorClasses("fub-color-teal")).toBeNull();
    expect(colorClasses("fub-color-red altro")).toBeNull();
    expect(colorClasses("")).toBeNull();
  });

  it("la resa porta il tag con le sue classi, e ignora le altre", () => {
    const render = (source: string) => renderInline({ source, references: new Map(), footnotes: new Map() }, 0, source.length);
    expect(render('a <span class="fub-color-red">b</span> c')).toContain('<span class="fub-color-red"');
    expect(render('<mark class="fub-bg-yellow">b</mark>')).toContain('<mark class="fub-bg-yellow"');
    expect(render('<span class="evil">b</span>')).not.toContain('class="evil"');
  });
});

describe("dare un colore", () => {
  it("avvolge la selezione e la tiene sul testo", () => {
    const result = color(at("uno due tre", 4, 7), "text", "red");
    expect(result.doc).toBe('uno <span class="fub-color-red">due</span> tre');
    const main = result.state!.selection.main;
    expect(result.state!.sliceDoc(main.from, main.to)).toBe("due");
  });

  it("senza selezione colora la riga dopo i segni del blocco", () => {
    expect(color(at("## Titolo", 5), "fill", "yellow").doc).toBe('## <mark class="fub-bg-yellow">Titolo</mark>');
    expect(color(at("- [ ] fare", 8), "text", "blue").doc).toBe('- [ ] <span class="fub-color-blue">fare</span>');
    expect(color(at("> citato", 4), "text", "gray").doc).toBe('> <span class="fub-color-gray">citato</span>');
  });

  it("cambia la classe del tag che c'è già, anche aggiungendo il fondo", () => {
    const doc = 'a <span class="fub-color-red">due</span> b';
    const inside = doc.indexOf("due");
    const blue = color(at(doc, inside, inside + 3), "text", "blue");
    expect(blue.doc).toBe('a <span class="fub-color-blue">due</span> b');
    expect(color(at(doc, inside, inside + 3), "fill", "green").doc).toBe('a <span class="fub-color-red fub-bg-green">due</span> b');
    expect(colorsAt(at(doc, inside, inside + 3))).toEqual({ text: "red", fill: null });
    // Lo stesso colore non cambia niente.
    expect(color(at(doc, inside, inside + 3), "text", "red").ran).toBe(false);
  });

  it("senza selezione, il tag che avvolge tutta la riga cambia classe invece di annidarsi", () => {
    const line = '- <span class="fub-color-yellow">uova</span>';
    expect(color(at(line, line.indexOf("uova") + 2), "text", "gray").doc).toBe('- <span class="fub-color-gray">uova</span>');
    // Anche la coppia ancora vuota di un «/Colore» di prima, col cursore dentro.
    const empty = color(at('<span class="fub-color-yellow"></span>', '<span class="fub-color-yellow">'.length), "text", "gray");
    expect(empty.doc).toBe('<span class="fub-color-gray"></span>');
    expect(empty.state!.selection.main.head).toBe('<span class="fub-color-gray">'.length);
    // Due tag nella stessa riga non sono un tag solo: la riga si avvolge.
    const two = '<span class="fub-color-red">a</span> e <span class="fub-color-red">b</span>';
    expect(color(at(two, 0), "text", "blue").doc).toBe(`<span class="fub-color-blue">${two}</span>`);
  });

  it("«Predefinito» toglie la classe, e con l'ultima il tag", () => {
    const doc = 'a <span class="fub-color-red">due</span> b';
    const inside = doc.indexOf("due");
    expect(color(at(doc, inside, inside + 3), "text", null).doc).toBe("a due b");
    const both = '<mark class="fub-color-red fub-bg-green">x</mark>';
    expect(color(at(both, both.indexOf("x"), both.indexOf("x") + 1), "fill", null).doc).toBe('<mark class="fub-color-red">x</mark>');
    expect(color(at("niente", 0, 6), "text", null).ran).toBe(false);
  });

  it("in una nota CRLF il tag andato a capo si toglie intero, come in LF (#394)", () => {
    for (const nl of ["\n", "\r\n"]) {
      const doc = `a <span${nl}class="fub-color-red">due</span> b`;
      const state = EditorState.create({ doc, extensions: nl === "\n" ? [] : [EditorState.lineSeparator.of(nl)] });
      // Posizioni del documento: l'a capo vale una posizione.
      const inside = doc.replace(/\r\n/g, "\n").indexOf("due");
      expect(color(state, "text", null, { from: inside, to: inside + 3 }).doc, JSON.stringify(nl)).toBe("a due b");
    }
  });

  it("una riga vuota dentro un commento, un <pre> o un recinto non prende colore", () => {
    for (const [before, after] of [["a\n\n<!--\n", "\n-->\n\nb"], ["<pre>\na\n", "\nb\n</pre>"], ["```\na\n", "\nb\n```"]] as const) {
      const state = EditorState.create({ doc: before + after, selection: EditorSelection.cursor(before.length), extensions: [markdown({ base: markdownGrammar })] });
      expect(color(state, "text", "red").doc, before).toBeNull();
    }
  });

  it("in una riga vuota scrive la coppia vuota col cursore dentro", () => {
    const result = color(at("", 0), "text", "purple");
    expect(result.doc).toBe('<span class="fub-color-purple"></span>');
    expect(result.state!.selection.main.head).toBe('<span class="fub-color-purple">'.length);
    expect(color(at("", 0), "text", null).ran).toBe(false);
  });

  it("il menu del blocco sceglie il tratto e lascia il cursore", () => {
    const doc = "uno\ndue";
    const result = color(at(doc, 1), "fill", "pink", { from: 4, to: 7 });
    expect(result.doc).toBe('uno\n<mark class="fub-bg-pink">due</mark>');
    expect(result.state!.selection.main.head).toBe(1);
  });

  it("una nota di sola lettura non cambia", () => {
    const state = EditorState.create({ doc: "x", extensions: EditorState.readOnly.of(true), selection: EditorSelection.single(0, 1) });
    expect(color(state, "text", "red").ran).toBe(false);
  });
});

describe("se il colore agirebbe", () => {
  // La barra chiede per ogni colore se è acceso, a ogni movimento del cursore
  // e a ogni cambio di scheda: la risposta è quella del comando, ma senza
  // costruire la transazione.
  const cases: [string, EditorState][] = [
    ["selezione", at("uno due tre", 4, 7)],
    ["già rosso", at('uno <span class="fub-color-red">due</span> tre', 32, 35)],
    ["riga del cursore", at("- [ ] da fare", 8)],
    ["riga vuota", at("", 0)],
    ["sola lettura", EditorState.create({ doc: "uno", extensions: EditorState.readOnly.of(true) })],
  ];
  const kinds: ColorKind[] = ["text", "fill"];
  const values: (ContentColor | null)[] = [null, "red", "blue"];

  it("dice sì esattamente quando il comando agirebbe, e non costruisce transazioni", () => {
    for (const [name, state] of cases) {
      for (const kind of kinds) {
        for (const value of values) {
          const expected = color(state, kind, value).ran;
          const action = MARKDOWN_ACTIONS.get(`markdown.${kind === "text" ? "color" : "background"}.${value ?? "default"}`)!;
          let built = 0;
          const update = state.update.bind(state);
          Object.defineProperty(state, "update", { configurable: true, value: (...specs: TransactionSpec[]) => (built++, update(...specs)) });
          expect(action.applicable!(state), `${name} ${kind} ${value}`).toBe(expected);
          expect(built, `${name} ${kind} ${value}`).toBe(0);
          delete (state as unknown as { update?: unknown }).update;
        }
      }
    }
  });
});

describe("«Predefinito» coi tag intorno", () => {
  it("col cursore dopo l'ultima chiusura della nota toglie il colore, e il cursore resta in fondo", () => {
    const doc = '<span class="fub-color-red">due</span>';
    const result = color(at(doc, doc.length), "text", null);
    expect(result.doc).toBe("due");
    expect(result.state!.selection.main.head).toBe(3);
  });

  it("il cursore resta sulla sua riga", () => {
    const line = '<span class="fub-color-red">due</span>';
    const result = color(at(`${line}\ntre`, line.length), "text", null);
    expect(result.doc).toBe("due\ntre");
    expect(result.state!.selection.main.head).toBe(3);
  });

  it("da un tratto colorato a un altro i tag restano appaiati", () => {
    const doc = '<span class="fub-color-red">foo</span> bar <span class="fub-color-blue">baz</span>';
    const pairs = (text: string) => {
      let depth = 0;
      for (const [tag] of text.matchAll(/<\/?span[^>]*>/g)) {
        depth += tag.startsWith("</") ? -1 : 1;
        if (depth < 0) return false;
      }
      return depth === 0;
    };
    const from = doc.indexOf("foo");
    const to = doc.indexOf("baz") + 3;
    const cleared = color(at(doc, from, to), "text", null);
    expect(pairs(cleared.doc ?? doc), cleared.doc ?? "").toBe(true);
    const green = color(at(doc, from, to), "text", "green");
    expect(green.doc).toBe(`<span class="fub-color-green">${doc}</span>`);
  });
});

describe("una scelta che comincia o finisce dentro un tratto colorato", () => {
  const run = (state: EditorState, value: ContentColor | null) => {
    let next = state;
    const ran = MARKDOWN_ACTIONS.get(`markdown.color.${value ?? "default"}`)!.run!({ state, dispatch: (tr) => { next = tr.state; } });
    return { ran, next, doc: next.doc.toString() };
  };
  const tag = (name: string, text: string) => `<span class="fub-color-${name}">${text}</span>`;
  const ORANGE = `uno ${tag("orange", "bello due")} tre`;

  it.each([
    ["comincia", ORANGE.indexOf("due"), ORANGE.length, `uno ${tag("orange", `bello ${tag("brown", "due")}`)}${tag("brown", " tre")}`],
    ["finisce", 0, ORANGE.indexOf("bello") + 5, `${tag("brown", "uno ")}${tag("orange", `${tag("brown", "bello")} due`)} tre`],
  ])("%s: ogni parte prende il suo colore, e i tag non si incrociano", (_name, from, to, wanted) => {
    const brown = run(at(ORANGE, from, to), "brown");
    expect(brown.doc).toBe(wanted);
    // Un altro colore sulla stessa scelta cambia quello, e «Predefinito» lo toglie.
    expect(run(brown.next, "red").doc).toBe(wanted.replaceAll("brown", "red"));
    expect(run(brown.next, "brown").ran).toBe(false);
    expect(run(brown.next, null).doc).toBe(ORANGE);
  });

  it("senza testo da colorare fra i tag non fa niente", () => {
    const doc = '- <mark class="fub-bg-red"> m</mark>';
    for (const to of [doc.indexOf(" m") + 1, doc.indexOf(" m")]) {
      const spaces = run(at(doc, 1, to), "brown");
      expect(spaces.doc).toBe(doc);
      expect(spaces.ran).toBe(false);
      expect(MARKDOWN_ACTIONS.get("markdown.color.brown")!.applicable!(at(doc, 1, to))).toBe(false);
    }
  });
});

describe("il colore di una riga che non è solo testo", () => {
  const line = (marked: string) => {
    const head = marked.indexOf("|>");
    const doc = marked.replace("|>", "");
    return color(EditorState.create({ doc, selection: EditorSelection.cursor(head), extensions: [markdown({ base: markdownGrammar })] }), "text", "red");
  };
  const red = (text: string) => `<span class="fub-color-red">${text}</span>`;

  it("di un richiamo colora il titolo, non il suo segno", () => {
    expect(line("> [!note] Tito|>lo\n> testo").doc).toBe(`> [!note] ${red("Titolo")}\n> testo`);
    expect(line("> [!note]- Tito|>lo").doc).toBe(`> [!note]- ${red("Titolo")}`);
  });

  it("di un compito colora il testo, non la casella, in qualunque stato", () => {
    for (const box of ["[ ]", "[x]", "[/]", "[>]"]) expect(line(`- ${box} fa|>re`).doc).toBe(`- ${box} ${red("fare")}`);
  });

  it("di una tabella colora la cella del cursore, non le barre", () => {
    expect(line("| a | b |\n|---|---|\n| uno | d|>ue |").doc).toBe(`| a | b |\n|---|---|\n| uno | ${red("due")} |`);
    expect(line("| a | b |\n|--|>-|---|\n| uno | due |").ran).toBe(false);
  });

  it("proprietà, codice e formule restano come sono", () => {
    for (const marked of ["---\ntito|>lo: x\n---\ntesto", "---\na: x\n|>\n---\ntesto", "```\nx|> = 1\n```", "$$\nx|>\n$$", "```\n|>\n```"]) {
      expect(line(marked).ran, marked).toBe(false);
    }
  });

  it("un paragrafo, una voce vuota e una riga vuota come prima", () => {
    expect(line("- u|>no").doc).toBe(`- ${red("uno")}`);
    expect(line("- |>").doc).toBe(`- ${red("")}`);
    expect(line("uno\n\n|>").doc).toBe(`uno\n\n${red("")}`);
  });
});
