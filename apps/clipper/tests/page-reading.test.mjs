// Lettura della pagina: indirizzo canonico relativo, copia limitata degli
// articoli lunghi in un documento inerte, avviso nel popup, entità negli
// attributi delle immagini e scalari YAML del frontmatter.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { runPopup } from "./popup-stub.mjs";

const require = createRequire(import.meta.url);
const Extract = require("../src/extract.js");
const Convert = require("../src/convert.js");
const I18n = require("../src/i18n.js");

function docWithCanonical(href, baseURI) {
  return {
    title: "Titolo",
    baseURI,
    querySelector(sel) {
      if (sel === 'link[rel="canonical"]' && href !== null) {
        return { getAttribute: (name) => (name === "href" ? href : null) };
      }
      return null;
    },
  };
}

class FakeText {
  constructor(data, ownerDocument) {
    this.nodeType = 3;
    this.nodeValue = String(data);
    this.ownerDocument = ownerDocument;
  }
  get textContent() { return this.nodeValue; }
  cloneNode() { return new FakeText(this.nodeValue, this.ownerDocument); }
}

class FakeElement {
  constructor(tag, ownerDocument) {
    this.nodeType = 1;
    this.tagName = tag.toUpperCase();
    this.ownerDocument = ownerDocument;
    this.childNodes = [];
  }
  appendChild(child) {
    this.childNodes.push(child);
    return child;
  }
  cloneNode(deep) {
    const copy = new FakeElement(this.tagName, this.ownerDocument);
    if (deep) {
      for (const c of this.childNodes) copy.appendChild(c.cloneNode(true));
    }
    return copy;
  }
  get textContent() {
    let out = "";
    const stack = [this];
    while (stack.length) {
      const cur = stack.pop();
      if (cur.nodeType === 3) out += cur.nodeValue;
      else if (cur.childNodes) {
        for (let i = cur.childNodes.length - 1; i >= 0; i--) stack.push(cur.childNodes[i]);
      }
    }
    return out;
  }
  get innerHTML() {
    const parts = [];
    const stack = [];
    for (let i = this.childNodes.length - 1; i >= 0; i--) stack.push({ n: this.childNodes[i], close: false });
    while (stack.length) {
      const item = stack.pop();
      if (item.close) {
        parts.push("</" + item.n.tagName.toLowerCase() + ">");
      } else if (item.n.nodeType === 3) {
        parts.push(item.n.nodeValue.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"));
      } else if (item.n.nodeType === 1) {
        const tag = item.n.tagName.toLowerCase();
        parts.push("<" + tag + ">");
        stack.push({ n: item.n, close: true });
        for (let i = item.n.childNodes.length - 1; i >= 0; i--) stack.push({ n: item.n.childNodes[i], close: false });
      }
    }
    return parts.join("");
  }
}

function makeFakeDoc(root) {
  const inertDocs = [];
  const doc = {
    title: "Articolo",
    baseURI: "https://example.com/articolo",
    body: root,
    documentElement: root,
    querySelector: () => null,
    querySelectorAll: (sel) => (sel === "article" ? [root] : []),
    createTreeWalker(start, whatToShow) {
      const list = [];
      const stack = [];
      for (let i = start.childNodes.length - 1; i >= 0; i--) stack.push(start.childNodes[i]);
      while (stack.length) {
        const cur = stack.pop();
        if (whatToShow === 1 && cur.nodeType === 1) list.push(cur);
        if (cur.childNodes) {
          for (let i = cur.childNodes.length - 1; i >= 0; i--) stack.push(cur.childNodes[i]);
        }
      }
      let idx = -1;
      return {
        get currentNode() { return idx < 0 ? start : (list[idx] || null); },
        nextNode() { idx++; return idx < list.length ? list[idx] : null; },
      };
    },
    implementation: {
      createHTMLDocument(title) {
        const inert = {
          title: title || "",
          importedCount: 0,
          importNode(node, deep) {
            assert.equal(deep, false);
            inert.importedCount++;
            if (node.nodeType === 3) return new FakeText(node.nodeValue, inert);
            if (node.nodeType === 1) return new FakeElement(node.tagName, inert);
            throw new Error("unexpected nodeType " + node.nodeType);
          },
        };
        inertDocs.push(inert);
        return inert;
      },
    },
  };
  return { doc, inertDocs };
}

function buildArticle(count) {
  const root = new FakeElement("article", null);
  const h2 = new FakeElement("h2", null);
  h2.appendChild(new FakeText("Intestazione", null));
  root.appendChild(h2);
  for (let i = 1; i < count; i++) {
    const p = new FakeElement("p", null);
    p.appendChild(new FakeText("Paragrafo " + i + " con a < b.", null));
    root.appendChild(p);
  }
  return root;
}

describe("extract: indirizzo canonico", () => {
  const pageUrl = "https://example.com/a/b?x=1";

  it("risolve un canonico relativo contro la pagina o baseURI e scarta quelli non validi", () => {
    assert.equal(
      Extract.getMetadata(docWithCanonical("/articolo"), { href: pageUrl }).url,
      "https://example.com/articolo"
    );
    assert.equal(
      Extract.getMetadata(docWithCanonical("scheda", "https://example.com/sezione/indice.html"), { href: pageUrl }).url,
      "https://example.com/sezione/scheda"
    );
    assert.equal(
      Extract.getMetadata(docWithCanonical("javascript:alert(1)"), { href: pageUrl }).url,
      pageUrl
    );
    assert.equal(
      Extract.getMetadata(docWithCanonical("http://["), { href: pageUrl }).url,
      pageUrl
    );
    assert.equal(
      Extract.getMetadata(docWithCanonical(""), { href: pageUrl }).url,
      pageUrl
    );
    assert.equal(
      Extract.getMetadata(docWithCanonical("https://example.com/" + "a".repeat(2040)), { href: pageUrl }).url,
      pageUrl
    );
  });
});

describe("extract: articoli lunghi", () => {
  it("sopra i 4000 elementi copia al più 4000 elementi in un documento inerte conservando l'HTML", () => {
    const root = buildArticle(5000);
    const { doc, inertDocs } = makeFakeDoc(root);
    const res = Extract.extractAll({
      document: doc,
      location: { href: "https://example.com/articolo" },
      getSelection: () => null,
    });
    assert.equal(res.truncated, true);
    assert.ok(res.articleHtml.startsWith("<h2>Intestazione</h2>"), res.articleHtml.slice(0, 80));
    assert.ok(res.articleHtml.includes("a &lt; b"), "il < nel testo resta testo, non tag");
    const openTags = res.articleHtml.match(/<[a-z][a-z0-9]*>/gi) || [];
    assert.ok(openTags.length <= 4000, "trovati " + openTags.length + " elementi");
    assert.equal(openTags.length, 4000);
    assert.equal(res.articleHtml.includes("Paragrafo 4999"), false);
    assert.equal(inertDocs.length, 1);
    assert.ok(inertDocs[0].importedCount > 0);
  });

  it("sotto il limite non tronca e restituisce lo stesso HTML di innerHTML", () => {
    const root = buildArticle(10);
    const { doc, inertDocs } = makeFakeDoc(root);
    const res = Extract.extractAll({
      document: doc,
      location: { href: "https://example.com/articolo" },
      getSelection: () => null,
    });
    assert.equal(res.truncated, false);
    assert.equal(res.articleHtml, root.innerHTML);
    assert.equal(inertDocs.length, 0);
  });

  it("segna truncated anche quando taglia il limite dei 2 MiB di HTML", () => {
    const root = new FakeElement("article", null);
    const p = new FakeElement("p", null);
    p.appendChild(new FakeText("x".repeat(2 * 1024 * 1024 + 32), null));
    root.appendChild(p);
    const { doc } = makeFakeDoc(root);
    const res = Extract.extractAll({
      document: doc,
      location: { href: "https://example.com/articolo" },
      getSelection: () => null,
    });
    assert.equal(res.truncated, true);
    assert.equal(res.articleHtml.length, 2 * 1024 * 1024);
  });

  it("taglia in byte UTF-8 senza spezzare caratteri, commenti, tag o entità", () => {
    assert.deepEqual(
      Extract.cutHtmlToBytes("<p>" + "è".repeat(10) + "</p>", 12),
      { html: "<p>" + "è".repeat(4), cut: true }
    );
    assert.deepEqual(
      Extract.cutHtmlToBytes("<p>ab</p>", 9),
      { html: "<p>ab</p>", cut: false }
    );
    assert.deepEqual(
      Extract.cutHtmlToBytes("abc😀d", 6),
      { html: "abc", cut: true }
    );
    assert.deepEqual(
      Extract.cutHtmlToBytes('<p>uno</p><a href="https://e.com/lungo">x</a>', 25),
      { html: "<p>uno</p>", cut: true }
    );
    assert.deepEqual(
      Extract.cutHtmlToBytes('<p>uno</p><a title="a > b e altro">x</a>', 25),
      { html: "<p>uno</p>", cut: true }
    );
    assert.deepEqual(
      Extract.cutHtmlToBytes("<p>uno</p><!-- nota <b>lunga</b> -->", 30),
      { html: "<p>uno</p>", cut: true }
    );
    assert.deepEqual(
      Extract.cutHtmlToBytes("<p>uno &amp; due</p>", 10),
      { html: "<p>uno ", cut: true }
    );
  });

  it("legge in avanti la fine tagliata rispettando virgolette negli attributi e commenti", () => {
    assert.deepEqual(
      Extract.cutHtmlToBytes('<p>ok</p><div data-x="<!--">important article text</div><span class="x">tail</span>', 64),
      { html: '<p>ok</p><div data-x="<!--">important article text</div>', cut: true }
    );
    assert.deepEqual(
      Extract.cutHtmlToBytes("<p>ok</p><!-- a > <!-- b -->tail", 24),
      { html: "<p>ok</p>", cut: true }
    );
    assert.deepEqual(
      Extract.cutHtmlToBytes('<p>keep</p><a title="x <b">hello world</a>', 38),
      { html: '<p>keep</p><a title="x <b">hello world', cut: true }
    );
    assert.deepEqual(
      Extract.cutHtmlToBytes('<p>ok</p><a title="a<b>c" href="https://example.com">x</a>', 32),
      { html: "<p>ok</p>", cut: true }
    );
    assert.deepEqual(
      Extract.cutHtmlToBytes("<p>ok</p><a title='a > b' href='https://x'>link</a>", 25),
      { html: "<p>ok</p>", cut: true }
    );
    assert.deepEqual(
      Extract.cutHtmlToBytes("<p>keep</p><img alt='5\"'>tail", 28),
      { html: "<p>keep</p><img alt='5\"'>tai", cut: true }
    );
    const plainLt = "<p>1 < 2 e poi ancora</p>";
    assert.deepEqual(
      Extract.cutHtmlToBytes(plainLt, 15),
      { html: plainLt.slice(0, 15), cut: true }
    );
    const plainQuotes = '<p>it\'s "ok" and more</p>';
    assert.deepEqual(
      Extract.cutHtmlToBytes(plainQuotes, 18),
      { html: plainQuotes.slice(0, 18), cut: true }
    );
  });

  it("taglia in byte un articolo di lettere accentate sotto i 2 MiB e lo passa a clipHtml", () => {
    const root = new FakeElement("article", null);
    const p = new FakeElement("p", null);
    p.appendChild(new FakeText("è".repeat(1_200_000), null));
    root.appendChild(p);
    const { doc } = makeFakeDoc(root);
    const res = Extract.extractAll({
      document: doc,
      location: { href: "https://example.com/articolo" },
      getSelection: () => null,
    });
    assert.equal(res.truncated, true);
    assert.ok(new TextEncoder().encode(res.articleHtml).length <= 2 * 1024 * 1024);
    assert.doesNotThrow(() => Convert.clipHtml(res.articleHtml, { title: "T" }));
  });
});

describe("popup: nota sulle pagine molto lunghe", () => {
  it("compare nelle note per l'articolo intero, non per selezione o evidenziazioni", async () => {
    const noteEn = I18n.STRINGS["popup.article.truncated"].en;
    assert.ok(I18n.STRINGS["popup.article.truncated"].it.length > 0);
    const { byId } = await runPopup({
      page: {
        articleHtml: "<p>Prima parte</p>",
        selection: { text: "Selezionato", html: "<p>Selezionato</p>" },
        highlights: [{ id: "h-1", text: "Evidenziato" }],
        truncated: true,
      },
    });
    assert.ok(byId("preview").textContent.includes(noteEn), byId("preview").textContent);

    byId("kind").value = "selection";
    byId("kind").fire("change");
    assert.ok(!byId("preview").textContent.includes(noteEn), byId("preview").textContent);

    byId("kind").value = "highlights";
    byId("kind").fire("change");
    assert.ok(!byId("preview").textContent.includes(noteEn), byId("preview").textContent);
  });

  it("compare anche con selezione o evidenziazioni quando mancano e si ricade sull'articolo", async () => {
    const noteEn = I18n.STRINGS["popup.article.truncated"].en;
    const { byId } = await runPopup({
      page: {
        articleHtml: "<p>Prima parte</p>",
        highlights: [],
        truncated: true,
      },
    });
    byId("kind").value = "selection";
    byId("kind").fire("change");
    assert.ok(byId("preview").textContent.includes(noteEn), byId("preview").textContent);

    byId("kind").value = "highlights";
    byId("kind").fire("change");
    assert.ok(byId("preview").textContent.includes(noteEn), byId("preview").textContent);
  });
});

describe("convert: entità negli attributi delle immagini", () => {
  it("decodifica orig_url e alt in un solo passaggio e lascia l'indirizzo con entità nel Markdown", () => {
    const r = Convert.clipHtml('<p><img src="https://e.com/i?a=1&amp;b=2" alt="A &amp; B"></p>', { title: "Img" });
    assert.equal(r.assets.length, 1);
    assert.equal(r.assets[0].orig_url, "https://e.com/i?a=1&b=2");
    assert.ok(r.markdown.includes("![A & B](https://e.com/i?a=1&amp;b=2)"), r.markdown);

    const onePass = Convert.clipHtml('<p><img src="https://e.com/i?x=&amp;lt;" alt="L"></p>', { title: "One" });
    assert.equal(onePass.assets.length, 1);
    assert.equal(onePass.assets[0].orig_url, "https://e.com/i?x=&lt;");
    assert.ok(onePass.markdown.includes("![L](https://e.com/i?x=&amp;lt;)"), onePass.markdown);

    const encoded = Convert.clipHtml('<p><img src="https://e.com/i?x=&lt;b c" alt="A"></p>', { title: "Encoded" });
    assert.equal(encoded.assets[0].orig_url, "https://e.com/i?x=%3Cb%20c");

    const rejected = Convert.clipHtml('<p><img src="blob:https://e.com/1" alt="A &amp; B"></p>', { title: "Bad" });
    assert.equal(rejected.assets.length, 0);
    assert.ok(rejected.notes.some((n) => n.entry === "img"));
    assert.ok(rejected.markdown.endsWith("\n\nA & B"), rejected.markdown);

    const entities = Convert.htmlToMarkdown('<img src="https://e.com/a.png" alt="a &lt; b &gt; c &quot;d&quot; &#39;e&#39; f&nbsp;g &#x41; &unknown;">', {}, [], []);
    assert.equal(entities, '![a &lt; b > c "d" \'e\' f\u00a0g A \\&unknown;](https://e.com/a.png)');
  });
});

describe("convert: scalari YAML del frontmatter", () => {
  function titleLine(title) {
    return Convert.clipHtml("<p>testo</p>", { title, clippedAt: "2026-01-01T00:00:00Z" }).markdown.split("\n")[1];
  }

  it("quota commenti, indicatori e parole booleane/null in ogni maiuscola, lascia nudi gli altri", () => {
    assert.equal(titleLine("C++ #1"), 'title: "C++ #1"');
    assert.equal(titleLine("- uno"), 'title: "- uno"');
    assert.equal(titleLine("? due"), 'title: "? due"');
    assert.equal(titleLine("-"), 'title: "-"');
    assert.equal(titleLine("?"), 'title: "?"');
    assert.equal(titleLine("---"), 'title: "---"');
    assert.equal(titleLine("..."), 'title: "..."');
    assert.equal(titleLine("No"), 'title: "No"');
    assert.equal(titleLine("yes"), 'title: "yes"');
    assert.equal(titleLine("ON"), 'title: "ON"');
    assert.equal(titleLine("Off"), 'title: "Off"');
    assert.equal(titleLine("True"), 'title: "True"');
    assert.equal(titleLine("FALSE"), 'title: "FALSE"');
    assert.equal(titleLine("Null"), 'title: "Null"');
    assert.equal(titleLine("C#"), "title: C#");
    assert.equal(titleLine("Uno due"), "title: Uno due");
  });

  it("quota indicatori con spazio o tab, numeri con segno/punto/base/underscore e inf/nan, lascia nudi i titoli", () => {
    assert.equal(titleLine("--- titolo"), 'title: "--- titolo"');
    assert.equal(titleLine("---\ttitolo"), 'title: "---\\ttitolo"');
    assert.equal(titleLine("... altro"), 'title: "... altro"');
    assert.equal(titleLine("...\taltro"), 'title: "...\\taltro"');
    assert.equal(titleLine("-\tuno"), 'title: "-\\tuno"');
    assert.equal(titleLine("?\tdue"), 'title: "?\\tdue"');
    assert.equal(titleLine("~"), 'title: "~"');
    assert.equal(titleLine("-42"), 'title: "-42"');
    assert.equal(titleLine("+1"), 'title: "+1"');
    assert.equal(titleLine(".5"), 'title: ".5"');
    assert.equal(titleLine("-.5"), 'title: "-.5"');
    assert.equal(titleLine("1e5"), 'title: "1e5"');
    assert.equal(titleLine("12:30"), 'title: "12:30"');
    assert.equal(titleLine(".inf"), 'title: ".inf"');
    assert.equal(titleLine("-.inf"), 'title: "-.inf"');
    assert.equal(titleLine("+.Inf"), 'title: "+.Inf"');
    assert.equal(titleLine(".nan"), 'title: ".nan"');
    assert.equal(titleLine(".NaN"), 'title: ".NaN"');
    assert.equal(titleLine("0x1a"), 'title: "0x1a"');
    assert.equal(titleLine("0o17"), 'title: "0o17"');
    assert.equal(titleLine("1_000"), 'title: "1_000"');
    assert.equal(titleLine("2026 in breve"), "title: 2026 in breve");
    assert.equal(titleLine("-ismo"), "title: -ismo");
    assert.equal(titleLine("3D"), "title: 3D");
    assert.equal(titleLine("+39 numero"), "title: +39 numero");
  });

  it("quota y/n, binari, 0x_1, =, << e caratteri di controllo o separatori di riga", () => {
    assert.equal(titleLine("y"), 'title: "y"');
    assert.equal(titleLine("Y"), 'title: "Y"');
    assert.equal(titleLine("n"), 'title: "n"');
    assert.equal(titleLine("N"), 'title: "N"');
    assert.equal(titleLine("0b1010"), 'title: "0b1010"');
    assert.equal(titleLine("+0b1"), 'title: "+0b1"');
    assert.equal(titleLine("0x_1"), 'title: "0x_1"');
    assert.equal(titleLine("="), 'title: "="');
    assert.equal(titleLine("<<"), 'title: "<<"');
    assert.equal(titleLine("a\u0000b"), 'title: "a\\u0000b"');
    assert.equal(titleLine("a\u001fb"), 'title: "a\\u001fb"');
    assert.equal(titleLine("a\u007fb"), 'title: "a\\u007fb"');
    assert.equal(titleLine("a\u0085b"), 'title: "a\\u0085b"');
    assert.equal(titleLine("a\u009fb"), 'title: "a\\u009fb"');
    assert.equal(titleLine("a\u2028b"), 'title: "a\\u2028b"');
    assert.equal(titleLine("a\u2029b"), 'title: "a\\u2029b"');
    assert.equal(titleLine("a: b\u2028c"), 'title: "a: b\\u2028c"');
    assert.equal(titleLine("Yolanda"), "title: Yolanda");
    assert.equal(titleLine("nota"), "title: nota");
    assert.equal(titleLine("a = b"), "title: a = b");
    assert.equal(titleLine("a << b"), "title: a << b");
  });
});

describe("convert: blocchi di codice senza tag né segni di Markdown", () => {
  it("raccoglie solo testo nei <pre>, gestisce a capo, entità, backtick e blocchi aperti o vuoti", () => {
    assert.equal(
      Convert.htmlToMarkdown('<pre><code class="language-js">a &lt; b\n  <span>c</span>\n</code></pre><p>x <code>y</code></p>', {}, [], []),
      "```js\na < b\n  c\n```\n\nx `y`"
    );

    assert.equal(
      Convert.htmlToMarkdown('<pre><b>uno</b> <a href="https://esempio.it">due</a> <mark>tre</mark></pre>', {}, [], []),
      "```\nuno due tre\n```"
    );

    const jsNotes = [];
    assert.equal(
      Convert.htmlToMarkdown('<pre><a href="javascript:x()">uno</a></pre><p><a href="https://esempio.it">due</a></p>', {}, [], jsNotes),
      "```\nuno\n```\n\n[due](https://esempio.it)"
    );
    assert.deepEqual(jsNotes, []);

    assert.equal(
      Convert.htmlToMarkdown("<pre><div>uno</div><div>due</div>tre<br>quattro</pre>", {}, [], []),
      "```\nuno\ndue\ntre\nquattro\n```"
    );

    assert.equal(
      Convert.htmlToMarkdown("<pre>&quot;a&quot; &#39;b&#39; &amp;lt;&nbsp;c</pre>", {}, [], []),
      "```\n\"a\" 'b' &lt; c\n```"
    );

    assert.equal(
      Convert.htmlToMarkdown("<pre>prima\n```\ndopo</pre>", {}, [], []),
      "````\nprima\n```\ndopo\n````"
    );

    assert.equal(
      Convert.htmlToMarkdown("<p>prima</p><pre>uno", {}, [], []),
      "prima\n\n```\nuno\n```"
    );

    assert.equal(
      Convert.htmlToMarkdown("<pre>\n</pre><p>dopo</p>", {}, [], []),
      "dopo"
    );

    const imgAssets = [];
    assert.equal(
      Convert.htmlToMarkdown('<pre><img src="https://esempio.it/a.png" alt="schema &amp; flusso"><img src="https://esempio.it/b.png" alt=""></pre>', {}, imgAssets, []),
      "```\nschema & flusso\n```"
    );
    assert.deepEqual(imgAssets, []);

    assert.equal(
      Convert.htmlToMarkdown("<pre>a<pre>b</pre>c</pre>", {}, [], []),
      "```\nabc\n```"
    );

    assert.equal(
      Convert.htmlToMarkdown("<pre>&apos;x&apos; &#x41;</pre></pre><p>solo</p>", {}, [], []),
      "```\n'x' A\n```\n\nsolo"
    );
  });
});

describe("extract: selezione ed evidenziazioni lunghe", () => {
  // Una pagina con `texts` evidenziate e `html` selezionato.
  const read = (texts, html = "", text = "") => {
    const { doc } = makeFakeDoc(buildArticle(1));
    const base = doc.querySelectorAll.bind(doc);
    doc.querySelectorAll = (selector) => selector === "mark[data-fub-highlight]"
      ? texts.map((t, i) => ({ getAttribute: () => "h-" + i, textContent: t }))
      : base(selector);
    doc.createElement = () => ({ appendChild() {}, innerHTML: html });
    const range = { cloneContents: () => null };
    return Extract.extractAll({
      document: doc,
      location: { href: "https://example.com/articolo" },
      getSelection: () => ({ rangeCount: 1, isCollapsed: false, toString: () => text, getRangeAt: () => range }),
    });
  };

  it("un'evidenziazione di un paragrafo lungo arriva intera", () => {
    const long = "parola ".repeat(1000).trim();
    const res = read([long]);
    assert.equal(res.highlights[0].text, long);
    assert.deepEqual(res.cut, { selection: false, highlights: false });
  });

  it("ciò che supera il tetto si taglia e si dice", () => {
    assert.equal(read(["x".repeat(20001)]).cut.highlights, true);
    assert.equal(read(["x".repeat(20001)]).highlights[0].text.length, 20000);
    const many = read(Array.from({ length: 201 }, (_, i) => "testo " + i));
    assert.equal(many.highlights.length, 200);
    assert.equal(many.cut.highlights, true);
    const sel = read([], "<p>" + "x".repeat(2 * 1024 * 1024) + "</p>", "x");
    assert.equal(sel.cut.selection, true);
    assert.ok(sel.selection.html.length <= 2 * 1024 * 1024);
    assert.equal(read([], "<p>x</p>", "x").cut.selection, false);
  });

  it("il popup lo scrive nelle note, per ciò che si sta ritagliando", async () => {
    const { byId } = await runPopup({
      page: {
        articleHtml: "<p>Articolo</p>",
        selection: { text: "Selezionato", html: "<p>Selezionato</p>" },
        highlights: [{ id: "h-1", text: "Evidenziato" }],
        cut: { selection: true, highlights: true },
        custom: [{ name: "voci", selector: "li", nodes: ["a"], cut: true }],
      },
    });
    const shows = (key) => byId("preview").textContent.includes(I18n.STRINGS[key].en);
    assert.ok(shows("popup.nodes.cut"), byId("preview").textContent);
    assert.ok(!shows("popup.selection.cut") && !shows("popup.highlights.cut"));
    byId("kind").value = "selection";
    byId("kind").fire("change");
    assert.ok(shows("popup.selection.cut") && !shows("popup.highlights.cut"));
    byId("kind").value = "highlights";
    byId("kind").fire("change");
    assert.ok(shows("popup.highlights.cut") && !shows("popup.selection.cut"));
  });
});

describe("popup: un modello che non prende tutto lo dice", () => {
  const template = {
    name: "Elenco", version: 1, target: { mode: "create" },
    variables: { voci: { for: "highlights", do: { var: "item.text" } } },
    body: "{{voci}}",
  };
  const marks = (n) => Array.from({ length: n }, (_, i) => ({ id: "h-" + i, text: "testo " + i }));
  const note = I18n.STRINGS["popup.template.cut"].en;
  const preview = async (n) => {
    const { byId } = await runPopup({
      local: { "fub-templates": [template] },
      page: { articleHtml: "<p>Articolo</p>", highlights: marks(n) },
    });
    byId("template").value = "Elenco";
    byId("template").fire("change");
    return byId("preview").textContent;
  };

  it("con 51 evidenziazioni in un elenco da 50, e non con 50", async () => {
    const over = await preview(51);
    assert.ok(over.includes("testo 49") && !over.includes("testo 50"), over);
    assert.ok(over.includes(note), over);
    const within = await preview(50);
    assert.ok(within.includes("testo 49") && !within.includes(note), within);
  });
});
