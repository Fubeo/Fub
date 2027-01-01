// @vitest-environment happy-dom
// Gli appunti com'escono davvero dagli altri programmi.
import { describe, expect, it } from "vitest";
import { EditorView } from "@codemirror/view";
import { createTextEngine } from "../../engine";
import { createMarkdownProfile } from "./profile";
import { markdownFromClipboard } from "./paste";

const clipboard = (html: string, plain = "x", vscode = "") => ({
  types: ["text/html", "text/plain"],
  files: [],
  items: [],
  getData: (type: string) =>
    type === "text/html" ? html : type === "text/plain" ? plain : type === "vscode-editor-data" ? vscode : "",
}) as unknown as DataTransfer;
const read = (html: string) => markdownFromClipboard(clipboard(html));

const word = (level: number, mark: string, text: string, list = "l0") =>
  `<p class=MsoListParagraph style='mso-list:${list} level${level} lfo1'><![if !supportLists]><span style='mso-list:Ignore'>${mark}<span>&nbsp;&nbsp; </span></span><![endif]>${text}<o:p></o:p></p>`;

describe("incollare da Google Docs", () => {
  it("tiene i formati che Docs scrive nello stile", async () => {
    expect(await read(`<b style="font-weight:normal;" id="docs-internal-guid-1"><p><span style="font-weight:400;font-style:normal;text-decoration:none">uno </span><span style="font-weight:700">for</span><span style="font-weight:700">te</span><span style="font-weight:400"> e </span><span style="font-style:italic">corsivo</span><span> </span><span style="text-decoration:line-through">via</span></p></b>`))
      .toBe("uno **forte** e *corsivo* ~~via~~");
  });

  it("non mette il grassetto in un titolo né la sottolineatura a un link", async () => {
    expect(await read(`<h2><span style="font-weight:700">Due</span></h2><p><a href="https://x.it"><span style="text-decoration:underline">l</span></a></p>`))
      .toBe("## Due\n\n[l](https://x.it)");
  });

  it("tiene i livelli e i numeri degli elenchi", async () => {
    expect(await read("<ol><li><p>a</p></li><ol><li><p>a1</p></li></ol><li><p>b</p></li><li><p>c</p></li></ol>"))
      .toBe("1. a\n   1. a1\n2. b\n3. c");
  });

  it("tiene le caselle degli elenchi di controllo", async () => {
    const box = `<img src="data:image/png;base64,AAAA" alt="x" aria-roledescription="checkbox">`;
    expect(await read(`<ul><li role="checkbox" aria-checked="false">${box}<p>fare</p></li><li role="checkbox" aria-checked="true">${box}<p>fatto</p></li></ul>`))
      .toBe("- [ ] fare\n- [x] fatto");
  });

  it("una riga vuota fra due paragrafi non lascia spazi", async () => {
    expect(await read("<p>uno</p><br><br><p>due</p>")).toBe("uno\n\ndue");
  });
});

describe("incollare da Word", () => {
  it("rifà gli elenchi coi loro livelli", async () => {
    expect(await read(`<p class=MsoNormal>Testo</p>${word(1, "·", "Uno")}${word(2, "o", "Dentro")}${word(1, "·", "Due")}<p class=MsoNormal>Poi</p>${word(1, "3.", "Tre", "l1")}${word(1, "4.", "Quattro", "l1")}`))
      .toBe("Testo\n\n- Uno\n  - Dentro\n- Due\n\nPoi\n\n3. Tre\n4. Quattro");
  });

  it("non porta gli indirizzi delle immagini del computer di partenza", async () => {
    expect(await read(`<p>a<img src="file:///C:/Users/x/clip.png" alt="f"></p>`)).toBe("a");
  });
});

describe("incollare codice", () => {
  const code = `<div style="font-family:Consolas;white-space: pre;"><div><span>if a:</span></div><div><span>    b()</span></div><br><div><span>c()</span></div></div>`;

  it("da VS Code tiene rientri, righe vuote e lingua", async () => {
    expect(await markdownFromClipboard(clipboard(code, "if a:\n    b()\n\nc()", '{"version":1,"mode":"python"}')))
      .toBe("```python\nif a:\n    b()\n\nc()\n```");
  });

  it("da VS Code un file di testo, di Markdown o una riga sola restano testo", async () => {
    expect(await markdownFromClipboard(clipboard(code, "# a\nb", '{"mode":"markdown"}'))).toBeNull();
    expect(await markdownFromClipboard(clipboard(code, "a\nb", '{"mode":"plaintext"}'))).toBeNull();
    expect(await markdownFromClipboard(clipboard(code, "c()", '{"mode":"python"}'))).toBeNull();
  });

  it("un riquadro di codice tiene righe e lingua anche senza <code>", async () => {
    expect(await read(`<div class="highlight highlight-source-rust"><pre><span>fn</span> a() {\n  b\n}</pre></div>`)).toBe("```rust\nfn a() {\n  b\n}\n```");
    expect(await read(`<pre class="language-js"><code>a<br>  b</code></pre>`)).toBe("```js\na\n  b\n```");
  });
});

describe("incollare da una pagina web", () => {
  it("tiene sottolineato, apice, pedice ed evidenziato", async () => {
    expect(await read("<p><u>sotto</u> H<sub>2</sub>O x<sup>2</sup> y<sup>a b</sup> <mark>evid</mark></p>"))
      .toBe("<u>sotto</u> H~2~O x^2^ y<sup>a b</sup> ==evid==");
  });

  it("una formula resa torna il suo TeX", async () => {
    const katex = (tex: string) => `<span class="katex"><span class="katex-mathml"><math><semantics><mi>a</mi><annotation encoding="application/x-tex">${tex}</annotation></semantics></math></span><span class="katex-html"><span>a2</span></span></span>`;
    expect(await read(`<p>x ${katex("a^2")} y</p>`)).toBe("x $a^2$ y");
    expect(await read(`<p>x</p><span class="katex-display">${katex("a_1*b")}</span><p>y</p>`)).toBe("x\n\n$$\na_1*b\n$$\n\ny");
  });

  it("un'immagine resta il suo indirizzo, un pixel di tracciamento no", async () => {
    expect(await read(`<p><img src="https://x.it/a b.png" alt="A"> e <img src="https://t.it/p.gif" width="1" height="1"><img src="data:image/png;base64,AAAA">fine</p>`))
      .toMatch(/^!\[A\]\(<?https:\/\/x\.it\/a(?: |%20)b\.png>?\) e fine$/);
  });
});

describe("un blocco incollato in mezzo al testo", () => {
  function pasted(doc: string, at: number, html: string): string {
    const host = document.createElement("div");
    document.body.append(host);
    const profile = createMarkdownProfile({
      callbacks: { openWikilink: () => {}, searchTag: () => {} },
      completions: { searchNotes: async () => [], listTags: async () => [] },
    });
    const engine = createTextEngine(host, { onChange: () => {}, onSelectionChange: () => {}, extensions: () => profile.extensions() });
    const view = EditorView.findFromDOM(host)!;
    engine.setDoc(doc);
    view.dispatch({ selection: { anchor: at } });
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: clipboard(html) });
    view.contentDOM.dispatchEvent(event);
    const out = view.state.doc.toString();
    engine.destroy();
    host.remove();
    return out;
  }
  const list = "<ul><li>x</li><li>y</li></ul>";

  it("si stacca dalla riga, e fra due voci resta nell'elenco", async () => {
    await read("<b>carica il convertitore</b>");
    expect(pasted("testo", 5, list)).toBe("testo\n\n- x\n- y");
    expect(pasted("- a\n\n- b", 4, list)).toBe("- a\n- x\n- y\n- b");
    expect(pasted("prima\n\ndopo", 6, list)).toBe("prima\n- x\n- y\n\ndopo");
    expect(pasted("uno due", 4, "<b>x</b>")).toBe("uno **x**due");
  });
});
