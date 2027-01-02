// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { Compartment, EditorState, Prec, StateEffect } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { markdownGrammar } from "./grammar";
import { livePreview } from "./livepreview";
import { liveReveal, type RevealPolicy } from "../../live-reveal";
import { codeBodyText, codeFenceAt, languageName, removeEmptyBlock, setLanguage } from "./code-block";
import { insideCard } from "./card-rows";
import { parsed, parsedView } from "./test-support";

const clipboard = vi.hoisted(() => ({ text: [] as string[] }));
const drawn = vi.hoisted(() => [] as string[]);
vi.mock("mermaid", () => ({
  default: {
    initialize() {},
    render: async (_id: string, source: string) => {
      drawn.push(source);
      return { svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>' };
    },
  },
}));
vi.mock("../../../../platform/clipboard", async (original) => ({
  ...(await original<typeof import("../../../../platform/clipboard")>()),
  writeClipboardText: async (text: string) => { clipboard.text.push(text); },
}));

// Il blocco di codice in Live (C1–C3): la testata al posto del recinto, la
// chiusura che non si vede, la lingua dal menu, «A capo» della superficie.

const views: EditorView[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
  clipboard.text.length = 0;
});

function mount(doc: string, anchor: number, policy: RevealPolicy = "mai", card = false): EditorView {
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      selection: { anchor },
      extensions: [markdown({ base: markdownGrammar }), livePreview({ openWikilink() {}, searchTag() {} }), Prec.highest(liveReveal.of(policy)), insideCard.of(card)],
    }),
  });
  parsedView(view);
  views.push(view);
  return view;
}
const press = (view: EditorView, key: string) => runScopeHandlers(view, new KeyboardEvent("keydown", { key }), "editor");
const text = () => document.querySelector(".cm-content")!.textContent;

const SOURCE = "Prima\n\n```rust\nfn main() {}\nlet x = 1;\n```\n\nDopo";

describe("le regole del blocco", () => {
  it("la lingua si legge col suo nome, e senza lingua è testo", () => {
    expect(languageName("rust")).toBe("Rust");
    expect(languageName("ts {title=a}")).toBe("TypeScript");
    expect(languageName("")).toBe("Testo");
    expect(languageName("zig")).toBe("zig");
  });

  it("cambiare lingua riscrive soltanto l'info string", () => {
    const state = parsed(EditorState.create({ doc: SOURCE, extensions: markdown({ base: markdownGrammar }) }));
    const fence = codeFenceAt(state, SOURCE.indexOf("fn"))!;
    expect(codeBodyText(state, fence)).toBe("fn main() {}\nlet x = 1;");
    expect(state.update(setLanguage(state, fence, "python")).state.doc.toString()).toBe(SOURCE.replace("rust", "python"));
    const bare = parsed(EditorState.create({ doc: "```\nx\n```", extensions: markdown({ base: markdownGrammar }) }));
    expect(bare.update(setLanguage(bare, codeFenceAt(bare, 4)!, "sql")).state.doc.toString()).toBe("```sql\nx\n```");
    const rich = parsed(EditorState.create({ doc: '```js title="a b" {1,3}\nx\n```', extensions: markdown({ base: markdownGrammar }) }));
    expect(rich.update(setLanguage(rich, codeFenceAt(rich, 26)!, "typescript")).state.doc.toString()).toBe('```typescript title="a b" {1,3}\nx\n```');
  });
});

describe("in Live con `mai`", () => {
  it("la testata sta al posto del recinto, e la chiusura non si vede", () => {
    mount(SOURCE, SOURCE.indexOf("fn"));
    expect(document.querySelector(".cm-fub-code-lang")?.textContent).toBe("Rust ▾");
    expect(text()).not.toContain("```");
    expect(document.querySelector(".cm-fub-fence-close-line")).not.toBeNull();
  });

  it("i pulsanti della testata sono alti 24 px, come `.codeb-h button` del prototipo", () => {
    // UX-017: a 18 px «Copia» era sotto il bersaglio minimo.
    mount(SOURCE, SOURCE.indexOf("Dopo"));
    const buttons = [...document.querySelectorAll<HTMLElement>(".cm-fub-code-header button")];
    expect(buttons.length).toBeGreaterThanOrEqual(3);
    for (const button of buttons) {
      const style = getComputedStyle(button);
      expect([style.height, style.paddingLeft, style.paddingRight, style.borderRadius, style.fontSize]).toEqual(["24px", "8px", "8px", "6px", "12px"]);
    }
  });

  it("il cursore non si posa sui recinti: dalla testata va nel corpo", () => {
    const view = mount(SOURCE, 0);
    view.dispatch({ selection: { anchor: SOURCE.indexOf("```rust") + 2 } });
    expect(view.state.selection.main.head).toBe(SOURCE.indexOf("fn"));
    view.dispatch({ selection: { anchor: SOURCE.lastIndexOf("```") + 1 } });
    expect(view.state.selection.main.head).toBe(SOURCE.indexOf("1;") + 2);
  });

  it("chi scrive ```js resta sulla riga d'apertura", () => {
    const view = mount("Prima\n\n\nDopo.", 7);
    view.dispatch({ changes: { from: 7, insert: "```" }, selection: { anchor: 10 }, userEvent: "input.type" });
    view.dispatch({ changes: { from: 10, insert: "js" }, selection: { anchor: 12 }, userEvent: "input.type" });
    expect(view.state.doc.toString()).toBe("Prima\n\n```js\nDopo.");
    expect(view.state.selection.main.head).toBe(12);
  });

  it("↑ dalla prima riga e ↓ dall'ultima escono dal blocco", () => {
    const view = mount(SOURCE, SOURCE.indexOf("fn") + 1);
    expect(press(view, "ArrowUp")).toBe(true);
    expect(view.state.doc.lineAt(view.state.selection.main.head).number).toBe(2);
    view.dispatch({ selection: { anchor: SOURCE.indexOf("let") } });
    expect(press(view, "ArrowDown")).toBe(true);
    expect(view.state.doc.lineAt(view.state.selection.main.head).number).toBe(7);
  });

  it("Backspace in un blocco vuoto lo toglie", () => {
    const doc = "a\n\n```js\n\n```\n";
    const view = mount(doc, doc.indexOf("```js") + 6);
    expect(removeEmptyBlock(view.state)).not.toBeNull();
    expect(press(view, "Backspace")).toBe(true);
    expect(view.state.doc.toString()).toBe("a\n\n\n");
  });

  it("«Copia» porta il corpo senza recinti", async () => {
    mount(SOURCE, SOURCE.indexOf("fn"));
    document.querySelector<HTMLButtonElement>(".cm-fub-code-copy")!.click();
    await Promise.resolve();
    expect(clipboard.text).toEqual(["fn main() {}\nlet x = 1;"]);
  });

  it("la lingua si sceglie dal menu, col filtro", () => {
    const view = mount(SOURCE, SOURCE.indexOf("fn"));
    document.querySelector<HTMLButtonElement>(".cm-fub-code-lang")!.click();
    const field = document.querySelector<HTMLInputElement>(".cm-fub-code-languages input")!;
    expect(document.querySelector('.cm-fub-code-languages [data-selected]')?.textContent).toBe("Rust");
    field.value = "pyt";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    const rows = [...document.querySelectorAll('.cm-fub-code-languages [role="option"]')].map((row) => row.textContent);
    expect(rows).toEqual(["Python"]);
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(view.state.doc.toString()).toBe(SOURCE.replace("rust", "python"));
  });

  it("tolto il blocco, il suo menu aperto non cambia la lingua a quello dopo", () => {
    const two = "```rust\nuno\n```\n\n```js\ndue\n```\n";
    const view = mount(two, two.indexOf("uno"));
    document.querySelector<HTMLButtonElement>(".cm-fub-code-lang")!.click();
    const field = document.querySelector<HTMLInputElement>(".cm-fub-code-languages input")!;
    field.value = "pyt";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    view.dispatch({ changes: { from: 0, to: two.indexOf("```js") } });
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(view.state.doc.toString()).toBe("```js\ndue\n```\n");
  });

  it("«A capo» spento non scrive nel file", () => {
    const view = mount(SOURCE, SOURCE.indexOf("fn"));
    const wrap = () => document.querySelector<HTMLButtonElement>(".cm-fub-code-wrap")!;
    expect(wrap().getAttribute("aria-pressed")).toBe("true");
    wrap().click();
    expect(wrap().getAttribute("aria-pressed")).toBe("false");
    expect(document.querySelectorAll(".cm-fub-code-nowrap")).toHaveLength(2);
    for (const line of document.querySelectorAll(".cm-fub-code-nowrap")) expect(line.getAttribute("tabindex")).toBe("-1");
    expect(view.state.doc.toString()).toBe(SOURCE);
    wrap().click();
    expect(document.querySelectorAll(".cm-fub-code-nowrap")).toHaveLength(0);
  });
});

describe("in una scheda della lavagna", () => {
  it("il codice non va a capo finché non lo si chiede, blocco per blocco", () => {
    const doc = "```js\nuno\n```\n\n```js\ndue\n```\n\n    tre\n";
    const view = mount(doc, doc.indexOf("uno"), "mai", true);
    const rows = () => [...document.querySelectorAll(".cm-fub-code-nowrap")].map((line) => line.textContent).filter((text) => /^ *(uno|due|tre)$/.test(text!));
    expect(rows()).toEqual(["uno", "due", "    tre"]);
    const wrap = () => document.querySelector<HTMLButtonElement>(".cm-fub-code-wrap")!;
    expect(wrap().getAttribute("aria-pressed")).toBe("false");
    wrap().click();
    expect(wrap().getAttribute("aria-pressed")).toBe("true");
    expect(rows()).toEqual(["due", "    tre"]);
    expect(view.state.doc.toString()).toBe(doc);
  });
});

describe("«A capo» segue il suo blocco", () => {
  const two = "```rust\nuno\n```\n\n```js\ndue\n```\n";
  const pressed = () => [...document.querySelectorAll(".cm-fub-code-wrap")].map((button) => button.getAttribute("aria-pressed"));

  it("un blocco tolto non lascia il suo a quello che prende il posto", () => {
    const view = mount(two, two.indexOf("uno"));
    document.querySelector<HTMLButtonElement>(".cm-fub-code-wrap")!.click();
    expect(pressed()).toEqual(["false", "true"]);
    view.dispatch({ changes: { from: 0, to: two.indexOf("```js") } });
    expect(pressed()).toEqual(["true"]);
    expect(document.querySelectorAll(".cm-fub-code-nowrap")).toHaveLength(0);
  });

  it("scrivere prima del blocco o nella sua lingua non lo cambia", () => {
    const view = mount(two, two.indexOf("uno"));
    document.querySelector<HTMLButtonElement>(".cm-fub-code-wrap")!.click();
    view.dispatch({ changes: { from: 0, insert: "Prima\n\n" } });
    expect(pressed()).toEqual(["false", "true"]);
    view.dispatch(setLanguage(view.state, codeFenceAt(view.state, view.state.doc.toString().indexOf("uno"))!, "python"));
    expect(pressed()).toEqual(["false", "true"]);
  });
});

describe("il diagramma che si scrive (C5)", () => {
  it("col cursore dentro il sorgente sta sotto la testata, e il disegno sotto", () => {
    const doc = "Prima\n\n```mermaid\ngraph TD\nA-->B\n```\n\nDopo";
    const view = mount(doc, 0);
    expect(document.querySelector(".cm-fub-diagram-live")).toBeNull();
    view.dispatch({ selection: { anchor: doc.indexOf("A-->") } });
    expect(document.querySelector(".cm-fub-code-lang")?.textContent).toBe("Mermaid ▾");
    expect(document.querySelector(".cm-fub-diagram-live")).not.toBeNull();
    expect(text()).toContain("A-->B");
    view.dispatch({ selection: { anchor: doc.length } });
    expect(document.querySelector(".cm-fub-diagram-live")).toBeNull();
  });

  it("il sorgente va a capo come il codice; «A capo» lo fa scorrere, fuori dal giro del Tab", () => {
    // `.dg-src` del prototipo scorre di lato, ma in CodeMirror scorrerebbe
    // ogni riga da sola, una zona senza fuoco per ciascuna (axe).
    const doc = "Prima\n\n```mermaid\ngraph TD\nA-->B\n```\n\nDopo";
    const view = mount(doc, doc.indexOf("A-->"));
    const wrap = () => document.querySelector<HTMLButtonElement>(".cm-fub-code-wrap")!;
    const scrolling = () => [...document.querySelectorAll(".cm-line.cm-fub-diagram-src.cm-fub-code-nowrap")];
    expect(document.querySelectorAll(".cm-line.cm-fub-diagram-src").length).toBeGreaterThan(0);
    expect(wrap().getAttribute("aria-pressed")).toBe("true");
    expect(scrolling()).toHaveLength(0);
    wrap().click();
    expect(wrap().getAttribute("aria-pressed")).toBe("false");
    expect(scrolling()).toHaveLength(2);
    for (const line of scrolling()) expect(line.getAttribute("tabindex")).toBe("-1");
    expect(view.state.doc.toString()).toBe(doc);
    wrap().click();
    expect(wrap().getAttribute("aria-pressed")).toBe("true");
    expect(scrolling()).toHaveLength(0);
  });

  it("scrivere nel sorgente e premere «Fatto» non perde testo, e il disegno si rifà", async () => {
    const doc = "Prima\n\n```mermaid\ngraph TD\nA-->B\n```\n\nDopo";
    const view = mount(doc, doc.indexOf("A-->B") + 5);
    drawn.length = 0;
    view.dispatch({ changes: { from: doc.indexOf("A-->B") + 5, insert: "\nB-->C" }, userEvent: "input.type" });
    const typed = "Prima\n\n```mermaid\ngraph TD\nA-->B\nB-->C\n```\n\nDopo";
    expect(view.state.doc.toString()).toBe(typed);
    await vi.waitFor(() => expect(drawn.some((source) => source.includes("B-->C"))).toBe(true), { timeout: 3000 });
    document.querySelector<HTMLButtonElement>(".cm-fub-code-done")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(view.state.doc.toString()).toBe(typed);
    expect(document.querySelector(".cm-fub-diagram-live")).toBeNull();
    expect(view.state.selection.main.head).toBeGreaterThan(typed.indexOf("```\n\nDopo"));
  });
});

describe("con le altre politiche", () => {
  it("`elemento` mostra i recinti col cursore nel blocco, e la testata fuori", () => {
    const view = mount(SOURCE, SOURCE.indexOf("fn"), "elemento");
    expect(text()).toContain("```rust");
    view.dispatch({ selection: { anchor: 0 } });
    expect(text()).not.toContain("```");
    expect(document.querySelector(".cm-fub-code-header")).not.toBeNull();
  });

  it("`riga` li mostra sempre, come prima", () => {
    mount(SOURCE, 0, "riga");
    expect(text()).toContain("```rust");
    expect(document.querySelector(".cm-fub-code-header")).toBeNull();
  });
});

describe("l'elenco dei linguaggi mentre la nota cambia", () => {
  const openList = (view: EditorView) => {
    view.dom.querySelector<HTMLElement>(".cm-fub-code-lang")!.click();
    const rows = [...document.querySelectorAll<HTMLElement>("[role=option]")];
    return rows.find((row) => row.textContent?.includes("Python"))!;
  };

  it("scrive nel suo blocco anche se il testo prima è cresciuto", () => {
    const view = mount(`${SOURCE}\n\n\`\`\`js\nb\n\`\`\``, SOURCE.indexOf("fn"));
    const python = openList(view);
    view.dispatch({ changes: { from: 0, insert: "Una riga arrivata da un altro riquadro\n\n" } });
    python.click();
    expect(view.state.doc.toString()).toContain("```python\nfn main() {}");
    expect(view.state.doc.toString()).toContain("```js\nb");
  });

  it("in sola lettura non scrive", () => {
    const lock = new Compartment();
    const view = mount(SOURCE, SOURCE.indexOf("fn"));
    view.dispatch({ effects: StateEffect.appendConfig.of(lock.of([])) });
    const python = openList(view);
    view.dispatch({ effects: lock.reconfigure(EditorState.readOnly.of(true)) });
    python.click();
    expect(view.state.doc.toString()).toBe(SOURCE);
  });
});
