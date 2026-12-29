// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { EditorSelection, Prec } from "@codemirror/state";
import { type EditorView } from "@codemirror/view";
import { createTextEngine } from "../../engine";
import { liveReveal } from "../../live-reveal";
import { toggleBold, toggleHighlight, toggleItalic, toggleSubscript, toggleSuperscript, toggleUnderline } from "./commands";
import { markdownGrammar } from "./grammar";
import { livePreview } from "./livepreview";
import { parsedView } from "./test-support";

// I segni di un formato non entrano nel nome di un collegamento, di un tag, di
// una nota a piè, in un codice né in una formula. `|` cursore, `⟦…⟧` scelta;
// `¦` è la barra di un alias o di una tabella.
const done: (() => void)[] = [];
afterEach(() => { for (const close of done.splice(0)) close(); });

function mount(spec: string): EditorView {
  const parent = document.createElement("div");
  document.body.append(parent);
  const engine = createTextEngine(parent, {
    onChange() {}, onSelectionChange() {},
    extensions: () => [markdown({ base: markdownGrammar }), Prec.highest(liveReveal.of("mai")), livePreview({ openWikilink() {}, searchTag() {} })],
  });
  done.push(() => { engine.destroy(); parent.remove(); });
  let from = 0, to = 0, doc = "";
  for (const letter of spec) {
    if (letter === "|") from = to = doc.length;
    else if (letter === "⟦") from = doc.length;
    else if (letter === "⟧") to = doc.length;
    else doc += letter === "¦" ? "|" : letter;
  }
  engine.setDoc(doc);
  const view = parsedView(parent);
  view.dispatch({ selection: EditorSelection.single(from, to) });
  return view;
}
type Toggle = (view: EditorView) => boolean;
function press(spec: string, ...toggles: readonly Toggle[]): string {
  const view = mount(spec);
  for (const toggle of toggles) { toggle(view); parsedView(view); }
  return view.state.doc.toString().replaceAll("|", "¦");
}

describe("un formato attorno a ciò che i segni spezzerebbero", () => {
  it.each<[string, Toggle, string]>([
    ["vedi [[No|ta]] qui", toggleBold, "vedi **[[Nota]]** qui"],
    ["un [[No⟦ta]] e altro⟧", toggleBold, "un **[[Nota]] e altro**"],
    ["un [[Nota#ca|po]]", toggleItalic, "un *[[Nota#capo]]*"],
    ["![[fo|to.png]] a", toggleItalic, "*![[foto.png]]* a"],
    ["![[foto.png¦30|0]] a", toggleItalic, "*![[foto.png¦300]]* a"],
    ["[testo](http://a.it/pa|gina)", toggleBold, "**[testo](http://a.it/pagina)**"],
    ["[testo][ri|f]\n\n[rif]: http://a.it", toggleBold, "**[testo][rif]**\n\n[rif]: http://a.it"],
    ["vai su http://a.it/pa|gina ora", toggleBold, "vai su **http://a.it/pagina** ora"],
    ["un #ta|gx qui", toggleBold, "un **#tagx** qui"],
    ["un #⟦tagx⟧ qui", toggleHighlight, "un ==#tagx== qui"],
    ["una[^no|ta] qui\n\n[^nota]: x", toggleBold, "una<strong>[^nota]</strong> qui\n\n[^nota]: x"],
    ["un `co|de` qui", toggleBold, "un **`code`** qui"],
    ["un `c⟦ode` q⟧ui", toggleUnderline, "un <u>`code` q</u>ui"],
    ["un $a|bc$ qui", toggleBold, "un **$abc$** qui"],
  ])("%s", (spec, toggle, out) => { expect(press(spec, toggle)).toBe(out); });

  it("lo stesso gesto due volte torna com'era", () => {
    for (const spec of ["vedi [[No|ta]] qui", "un #ta|gx qui", "un `co|de` qui", "[testo](http://a.it/pa|gina)", "un [[No⟦ta]] e altro⟧"]) {
      expect(press(spec, toggleBold, toggleBold), spec).toBe(spec.replace(/[|⟦⟧]/g, ""));
    }
  });

  it("apice e pedice si scambiano attorno al tratto", () => {
    expect(press("x[[No|ta]]", toggleSuperscript, toggleSubscript)).toBe("x<sub>[[Nota]]</sub>");
  });

  it("il testo di un link e il nome mostrato si formattano da dentro", () => {
    expect(press("[un te|sto](http://a.it)", toggleBold)).toBe("[un **testo**](http://a.it)");
    expect(press("[⟦un⟧ testo](http://a.it)", toggleBold)).toBe("[**un** testo](http://a.it)");
    expect(press("[[Nota¦un al|ias]]", toggleBold)).toBe("[[Nota¦un **alias**]]");
    expect(press("¦ a ¦ b ¦\n¦---¦---¦\n¦ [[Nota\\¦al|ias]] ¦ c ¦", toggleBold)).toBe("¦ a ¦ b ¦\n¦---¦---¦\n¦ [[Nota\\¦**alias**]] ¦ c ¦");
  });

  it("dove nessun segno regge non scrive niente", () => {
    for (const spec of ["Un testo ^i|d", "Un testo ^⟦id⟧", "[^no|ta]: testo", "[rif]: http://a.it/pa|gina", "$$x|y$$"]) {
      expect(press(spec, toggleBold), spec).toBe(spec.replace(/[|⟦⟧]/g, ""));
    }
  });

  it("una scelta che esce da ciò che non prende formati vale per il resto", () => {
    expect(press("⟦[^nota]: testo⟧", toggleBold)).toBe("[^nota]: **testo**");
    expect(press("[^no⟦ta]: te⟧sto", toggleBold)).toBe("[^nota]: **te**sto");
    expect(press("⟦[rif]: http://a.it⟧", toggleBold)).toBe("[rif]: http://a.it");
    expect(press("un $$x ⟦+ y$$ q⟧ui", toggleBold)).toBe("un $$x + y$$ **q**ui");
    expect(press("u⟦n $$x⟧ + y$$ qui", toggleBold)).toBe("u**n** $$x + y$$ qui");
    expect(press("un `uno\nd⟦ue` q⟧ui", toggleBold)).toBe("un `uno\ndue` **q**ui");
    expect(press("un ⟦$$x$$ qui⟧", toggleBold)).toBe("un **$$x$$ qui**");
  });

  it("un tratto tagliato non divide in due il formato del paragrafo", () => {
    expect(press("una `co⟦de`\nalt⟧ro", toggleBold)).toBe("una **`code`\nalt**ro");
  });

  it("due cursori nello stesso tratto lo formattano una volta", () => {
    for (const [doc, heads, out] of [
      ["vedi [[Nota#capo]] qui", [9, 14], "vedi **[[Nota#capo]]** qui"],
      ["un `uno due` qui", [6, 10], "un **`uno due`** qui"],
    ] as const) {
      const view = mount(doc);
      view.dispatch({ selection: EditorSelection.create(heads.map((head) => EditorSelection.cursor(head))) });
      toggleBold(view);
      expect(view.state.doc.toString()).toBe(out);
    }
  });

  it("accanto, e su più blocchi, resta come prima", () => {
    expect(press("[[Nota]] pa|rola", toggleBold)).toBe("[[Nota]] **parola**");
    expect(press("a [[No⟦ta]]\n\n#t⟧ag b", toggleBold)).toBe("a **[[Nota]]**\n\n**#tag** b");
    expect(press("⟦un [[Nota]] e #tag⟧", toggleBold)).toBe("**un [[Nota]] e #tag**");
  });
});
