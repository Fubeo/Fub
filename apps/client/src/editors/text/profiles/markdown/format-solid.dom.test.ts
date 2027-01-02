// @vitest-environment happy-dom
//
// Un formato non entra in un nome, in un indirizzo, in una formula o nel
// codice: in Live i segni non si vedono, e il collegamento punterebbe a una
// nota che non c'è. `|` è il cursore, `⟦…⟧` una scelta.
import { describe, expect, it } from "vitest";
import { EditorSelection, EditorState, type StateCommand, type Transaction } from "@codemirror/state";
import { markdown } from "@codemirror/lang-markdown";
import { setContentColor } from "./color";
import { toggleBold, toggleHighlight, toggleItalic, toggleSubscript, toggleSuperscript, toggleUnderline } from "./commands";
import { markdownGrammar } from "./grammar";
import { parsed } from "./test-support";

function mk(spec: string): EditorState {
  // `¦` è il cursore dove le barre sono di una tabella.
  const from = [..."⟦¦|"].map((mark) => spec.indexOf(mark)).find((at) => at >= 0)!;
  const cursor = spec[from] !== "⟦";
  const doc = cursor ? spec.slice(0, from) + spec.slice(from + 1) : spec.replace("⟦", "").replace("⟧", "");
  const to = cursor ? from : spec.indexOf("⟧") - 1;
  return parsed(EditorState.create({ doc, selection: EditorSelection.single(from, to), extensions: [markdown({ base: markdownGrammar })] }));
}

function run(command: StateCommand, spec: string): string {
  let state = mk(spec);
  command({ state, dispatch: (tr: Transaction) => { state = parsed(tr.state); } });
  return state.doc.toString();
}

describe("un formato avvolge l'elemento intero", () => {
  it.each([
    ["vedi [[No|ta]] ora", "vedi **[[Nota]]** ora"],
    ["un [[No⟦ta]] e altro⟧", "un **[[Nota]] e altro**"],
    ["la ![[fo|to.png]] ora", "la **![[foto.png]]** ora"],
    ["un [[Nota#Ti|tolo]] ora", "un **[[Nota#Titolo]]** ora"],
    ["un [[Le| mie note]] ora", "un **[[Le mie note]]** ora"],
    ["[testo](http://a.it/pa|gina)", "**[testo](http://a.it/pagina)**"],
    ["a [te⟦sto](http://a.it) e⟧ b", "a **[testo](http://a.it) e** b"],
    ["[testo][ri|f]\n\n[rif]: http://a.it", "**[testo][rif]**\n\n[rif]: http://a.it"],
    ["la ![alt](fo|to.png) ora", "la **![alt](foto.png)** ora"],
    ["un #ta|gx ora", "un **#tagx** ora"],
    ["nota[^no|ta] ora\n\n[^nota]: x", "nota<strong>[^nota]</strong> ora\n\n[^nota]: x"],
    ["la $a|bc$ ora", "la **$abc$** ora"],
    ["la $a⟦bc$ ora⟧", "la **$abc$ ora**"],
    ["la `co⟦de` ora⟧", "la **`code` ora**"],
    ["vedi http://a.it/pa|gina ora", "vedi **http://a.it/pagina** ora"],
    ["vedi <http://a.it/pa|gina> ora", "vedi **<http://a.it/pagina>** ora"],
  ])("%j", (spec, bold) => {
    expect(run(toggleBold, spec)).toBe(bold);
  });

  it("nel testo di un link e nell'alias i segni entrano", () => {
    expect(run(toggleBold, "a [te|sto](http://a.it)")).toBe("a [**testo**](http://a.it)");
    expect(run(toggleBold, "a [due ⟦parole⟧](http://a.it)")).toBe("a [due **parole**](http://a.it)");
    expect(run(toggleBold, "a [[Nota|due ⟦parole⟧]]")).toBe("a [[Nota|due **parole**]]");
  });

  it("lo stesso gesto di nuovo toglie il formato", () => {
    expect(run(toggleBold, "vedi **[[No|ta]]** ora")).toBe("vedi [[Nota]] ora");
    expect(run(toggleBold, "vedi **#ta|gx** ora")).toBe("vedi #tagx ora");
    expect(run(toggleItalic, "la *$a|bc$* ora")).toBe("la $abc$ ora");
  });

  it("il formato attorno si divide fuori dall'elemento", () => {
    expect(run(toggleBold, "**uno [[No⟦ta]] due⟧ tre**")).toBe("**uno** [[Nota]] due **tre**");
  });

  it("ciò che somiglia a un formato dentro un elemento resta com'è", () => {
    expect(run(toggleItalic, "la $a*b|*c$ ora")).toBe("la <em>$a*b*c$</em> ora");
    expect(run(toggleItalic, "⟦la $a*b*c$ ora⟧")).toBe("<em>la $a*b*c$ ora</em>");
    expect(run(toggleBold, "⟦un [[a **b** c]] ora⟧")).toBe("**un [[a **b** c]] ora**");
  });

  it("gli altri formati, coi segni o coi tag", () => {
    expect(run(toggleUnderline, "vedi [[No|ta]] ora")).toBe("vedi <u>[[Nota]]</u> ora");
    expect(run(toggleSuperscript, "nota[^no|ta] ora\n\n[^nota]: x")).toBe("nota<sup>[^nota]</sup> ora\n\n[^nota]: x");
    expect(run(toggleSubscript, "la $a|bc$ ora")).toBe("la <sub>$abc$</sub> ora");
    // Un indirizzo nudo si mangerebbe gli `==` di chiusura.
    expect(run(toggleHighlight, "vedi http://a.it/pa|gina ora")).toBe("vedi <mark>http://a.it/pagina</mark> ora");
  });

  it("il colore di una scelta che taglia un collegamento lo prende intero", () => {
    expect(run(setContentColor("text", "red"), "un [[No⟦ta]] ora⟧")).toBe("un <span class=\"fub-color-red\">[[Nota]] ora</span>");
  });
});

describe("fuori dalla prosa", () => {
  it("nelle proprietà un formato non scrive niente", () => {
    expect(run(toggleBold, "---\ntitolo: pro|va\n---\ntesto")).toBe("---\ntitolo: prova\n---\ntesto");
    expect(run(toggleBold, "---\ntitolo: ⟦prova⟧\n---\ntesto")).toBe("---\ntitolo: prova\n---\ntesto");
  });

  it.each([
    "![[fo|to.png]]", "⟦![[foto.png]]⟧", "- ![alt](fo|to.png)", "$$a|b$$", "$$\n⟦ab⟧\n$$", "testo ^i|d",
    "```\na⟦b⟧c\n```", "[rif]: http://a⟦.it⟧", "| a | b |\n| ⟦--⟧ | - |\n| c | d |",
  ])("resta com'è: %j", (spec) => {
    expect(run(toggleBold, spec)).toBe(mk(spec).doc.toString());
  });

  it("una scelta fra due celle dà a ognuna i suoi segni", () => {
    expect(run(toggleBold, "| a | b |\n| - | - |\n| u⟦no | du⟧e |")).toBe("| a | b |\n| - | - |\n| u**no** | **du**e |");
  });

  it.each([
    "---\nt|itolo: x\n---\ntesto", "```\nco|dice\n```", "![[fo|to.png]]", "$$\na|b\n$$", "> [!no|te]",
    "[rif]: http://a|.it",
  ])("«Colore» senza una scelta non tocca %j", (spec) => {
    expect(run(setContentColor("text", "red"), spec)).toBe(mk(spec).doc.toString());
  });

  it("il titolo di un callout prende il colore dopo il suo tipo", () => {
    expect(run(setContentColor("text", "red"), "> [!note] Ti|tolo")).toBe('> [!note] <span class="fub-color-red">Titolo</span>');
  });
});
