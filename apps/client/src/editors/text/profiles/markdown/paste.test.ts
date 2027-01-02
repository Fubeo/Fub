// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { EditorSelection, Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createTextEngine } from "../../engine";
import { createMarkdownProfile } from "./profile";
import { FUB_SOURCE_TYPE } from "./comments/copy";
import { markdownFromClipboard, markdownPaste, pastePlainText } from "./paste";
import { declareClipboard } from "../../../../platform/clipboard";
import { pasteHtml } from "../../paste-html";
import { rememberCellsCopy } from "./cells-clipboard";

const DOC = "prima\r\nqui\r\nfine";
/// Come `DOC`, con una riga vuota al posto di «qui»: il cursore sta a 6.
const BLANK = "prima\r\n\r\nfine";

/// Un clic sul pulsante, come lo manda il puntatore.
function press(element: Element | null | undefined): void {
  element?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
}

/// Un tasto premuto su `target`, come lo manda il browser.
function key(target: EventTarget, name: string, modifiers: { shiftKey?: boolean } = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...modifiers });
  target.dispatchEvent(event);
  return event;
}

/// Il fuoco sta su una voce della scelta montata in `host`.
function focusInChoice(host: HTMLElement): boolean {
  return host.querySelector(".cm-fub-address-choice")?.contains(document.activeElement) ?? false;
}

function paste(
  html: string,
  plain: string,
  markdown = "",
  selection?: EditorSelection,
  dispatch = true,
  doc = DOC,
) {
  const host = document.createElement("div");
  document.body.append(host);
  const profile = createMarkdownProfile({
    callbacks: { openWikilink: () => {}, searchTag: () => {} },
    completions: { searchNotes: async () => [], listTags: async () => [] },
  });
  const changes: string[] = [];
  const engine = createTextEngine(host, {
    onChange: (change) => changes.push(change.text),
    onSelectionChange: () => {},
    extensions: () => profile.extensions(),
  });
  const view = EditorView.findFromDOM(host)!;
  engine.setDoc(doc);
  view.dispatch({ selection: selection ?? EditorSelection.range(6, 9) });
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: {
      getData(type: string) {
        return type === "text/html" ? html : type === "text/markdown" ? markdown : type === "text/plain" ? plain : "";
      },
    },
  });
  if (dispatch) view.contentDOM.dispatchEvent(event);
  return { engine, view, event, changes, host };
}

describe("Markdown clipboard paste", () => {
  // Turndown arriva in un chunk suo: lo si aspetta una volta, e gli incolla
  // qui sotto trovano il convertitore già pronto, come in un editor montato
  // da qualche istante.
  beforeAll(async () => {
    await markdownFromClipboard({ getData: (type: string) => (type === "text/html" ? "<b>x</b>" : "") } as DataTransfer);
  });

  it("un indirizzo incollato sul testo selezionato diventa un link", () => {
    const link = paste("", "https://example.org/a(b)");
    expect(link.event.defaultPrevented).toBe(true);
    expect(link.engine.getDoc()).toBe("prima\r\n[qui](https://example.org/a%28b%29)\r\nfine");
    link.engine.destroy();
    link.host.remove();
    // Senza selezione, o con del testo che non è un indirizzo, l'incolla resta il solito.
    const plain = paste("", "non è un link");
    expect(plain.engine.getDoc()).not.toContain("](");
    plain.engine.destroy();
    plain.host.remove();
    const empty = paste("", "https://example.org", "", EditorSelection.single(6));
    expect(empty.engine.getDoc()).not.toContain("](");
    empty.engine.destroy();
    empty.host.remove();
  });

  it("su una riga vuota un indirizzo diventa link, e la scelta Link o Scheda sta sotto", () => {
    const { engine, event, view, host } = paste("", "https://example.org/a", "", EditorSelection.single(6), true, BLANK);
    expect(event.defaultPrevented).toBe(true);
    expect(engine.getDoc()).toBe("prima\r\n[https://example.org/a](https://example.org/a)\r\nfine");
    // La scelta è una barra di due pulsanti: Link premuto, Scheda no.
    const choice = host.querySelector(".cm-fub-address-choice");
    expect(choice?.getAttribute("role")).toBe("toolbar");
    expect(choice?.getAttribute("aria-label")).toBe("Come scrivere l'indirizzo");
    const buttons = [...(choice?.querySelectorAll("button") ?? [])];
    expect(buttons.map((button) => button.textContent)).toEqual(["Link", "Scheda"]);
    expect(buttons.map((button) => button.getAttribute("aria-pressed"))).toEqual(["true", "false"]);
    // Il pulsante non prende il fuoco: il mousedown non esce dall'editor.
    const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    buttons[1]!.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    // Scheda scrive l'indirizzo da solo sulla riga: è la scheda del segnalibro.
    press(buttons[1]!);
    expect(engine.getDoc()).toBe("prima\r\nhttps://example.org/a\r\nfine");
    expect(host.querySelector(".cm-fub-address-choice")).toBeNull();
    expect(view.state.selection.main.head).toBe(6 + "https://example.org/a".length);
    engine.destroy();
    host.remove();
  });

  it("un sito dell'elenco chiuso offre anche Incorpora, che scrive `![](https://…)` senza tracciamento (T37)", () => {
    const address = "http://youtu.be/abc?si=TRACCIA";
    const { engine, view, host } = paste("", address, "", EditorSelection.single(6), true, BLANK);
    const buttons = [...host.querySelectorAll<HTMLElement>(".cm-fub-address-choice [data-choice]")];
    expect(buttons.map((button) => button.textContent)).toEqual(["Link", "Scheda", "Incorpora"]);
    expect(buttons.map((button) => button.tabIndex)).toEqual([0, -1, -1]);
    // Le frecce arrivano fino a Incorpora, e Invio la sceglie.
    expect(key(view.contentDOM, "Tab").defaultPrevented).toBe(true);
    key(buttons[0]!, "ArrowRight");
    key(buttons[1]!, "ArrowRight");
    expect(document.activeElement).toBe(buttons[2]);
    expect(key(buttons[2]!, "Enter").defaultPrevented).toBe(true);
    const embed = "![](https://youtu.be/abc)";
    expect(engine.getDoc()).toBe(`prima\r\n${embed}\r\nfine`);
    expect(host.querySelector(".cm-fub-address-choice")).toBeNull();
    expect(view.state.selection.main.head).toBe(6 + embed.length);
    engine.destroy();
    host.remove();
    // Un sito fuori dall'elenco resta Link o Scheda.
    const other = paste("", "https://example.org/video", "", EditorSelection.single(6), true, BLANK);
    expect([...other.host.querySelectorAll(".cm-fub-address-choice [data-choice]")].map((button) => button.textContent))
      .toEqual(["Link", "Scheda"]);
    other.engine.destroy();
    other.host.remove();
  });

  it("la scelta Link, Invio o un'altra battuta tengono il link, e il cursore che esce chiude la scelta", () => {
    const link = "[https://example.org/a](https://example.org/a)";
    // Link: il link resta, la scelta si chiude.
    const kept = paste("", "https://example.org/a", "", EditorSelection.single(6), true, BLANK);
    press(kept.host.querySelector('[data-choice="link"]'));
    expect(kept.engine.getDoc()).toBe(`prima\r\n${link}\r\nfine`);
    expect(kept.host.querySelector(".cm-fub-address-choice")).toBeNull();
    kept.engine.destroy();
    kept.host.remove();
    // Una battuta (Invio qui): il link resta, la scelta non torna.
    const typed = paste("", "https://example.org/a", "", EditorSelection.single(6), true, BLANK);
    const end = typed.view.state.selection.main.head;
    typed.view.dispatch({ changes: { from: end, insert: "\n" }, selection: { anchor: end + 1 }, userEvent: "input.type" });
    expect(typed.engine.getDoc()).toContain(link);
    expect(typed.host.querySelector(".cm-fub-address-choice")).toBeNull();
    typed.engine.destroy();
    typed.host.remove();
    // Il cursore che lascia la riga: la scelta si chiude, il testo resta.
    const left = paste("", "https://example.org/a", "", EditorSelection.single(6), true, BLANK);
    left.view.dispatch({ selection: { anchor: 0 } });
    expect(left.host.querySelector(".cm-fub-address-choice")).toBeNull();
    expect(left.engine.getDoc()).toContain(link);
    left.engine.destroy();
    left.host.remove();
  });

  it("da tastiera: Tab entra nella scelta, le frecce passano fra le voci, Invio su Scheda fa la scheda", () => {
    const { engine, view, host } = paste("", "https://example.org/a", "", EditorSelection.single(6), true, BLANK);
    const link = host.querySelector<HTMLElement>('[data-choice="link"]')!;
    const card = host.querySelector<HTMLElement>('[data-choice="card"]')!;
    // Tab dall'editor porta il fuoco sul Link, e la barra ha un solo punto di tabulazione.
    expect(key(view.contentDOM, "Tab").defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(link);
    expect([link.tabIndex, card.tabIndex]).toEqual([0, -1]);
    // Le frecce passano da una voce all'altra, e il punto di tabulazione le segue.
    key(link, "ArrowRight");
    expect(document.activeElement).toBe(card);
    expect([link.tabIndex, card.tabIndex]).toEqual([-1, 0]);
    key(card, "ArrowLeft");
    expect(document.activeElement).toBe(link);
    key(link, "ArrowRight");
    // Invio su Scheda: un solo clic, l'indirizzo da solo sulla riga, il fuoco nell'editor.
    let clicks = 0;
    card.addEventListener("click", () => clicks++);
    expect(key(card, "Enter").defaultPrevented).toBe(true);
    expect(clicks).toBe(1);
    expect(engine.getDoc()).toBe("prima\r\nhttps://example.org/a\r\nfine");
    expect(host.querySelector(".cm-fub-address-choice")).toBeNull();
    expect(focusInChoice(host)).toBe(false);
    engine.destroy();
    host.remove();
  });

  it("da tastiera: Spazio su Link lascia il link, Esc lo tiene e riporta il fuoco nell'editor", () => {
    const link = "[https://example.org/a](https://example.org/a)";
    const space = paste("", "https://example.org/a", "", EditorSelection.single(6), true, BLANK);
    key(space.view.contentDOM, "Tab");
    let clicks = 0;
    space.host.querySelector('[data-choice="link"]')!.addEventListener("click", () => clicks++);
    key(space.host.querySelector('[data-choice="link"]')!, " ");
    expect(clicks).toBe(1);
    expect(space.engine.getDoc()).toBe(`prima\r\n${link}\r\nfine`);
    expect(space.host.querySelector(".cm-fub-address-choice")).toBeNull();
    space.engine.destroy();
    space.host.remove();
    // Esc: il link resta, la scelta chiude, il fuoco torna nell'editor.
    const esc = paste("", "https://example.org/a", "", EditorSelection.single(6), true, BLANK);
    key(esc.view.contentDOM, "Tab");
    const escaped = key(esc.host.querySelector('[data-choice="link"]')!, "Escape");
    expect(escaped.defaultPrevented).toBe(true);
    expect(esc.engine.getDoc()).toBe(`prima\r\n${link}\r\nfine`);
    expect(esc.host.querySelector(".cm-fub-address-choice")).toBeNull();
    expect(focusInChoice(esc.host)).toBe(false);
    esc.engine.destroy();
    esc.host.remove();
  });

  it("da tastiera: un tasto che la scelta non prende tiene il Link e va all'editor; i modificatori da soli no", () => {
    const link = "[https://example.org/a](https://example.org/a)";
    const { engine, view, host } = paste("", "https://example.org/a", "", EditorSelection.single(6), true, BLANK);
    key(view.contentDOM, "Tab");
    const focused = host.querySelector<HTMLElement>('[data-choice="link"]')!;
    // Premere Shift da solo non chiude la scelta.
    key(focused, "Shift");
    expect(host.querySelector(".cm-fub-address-choice")).not.toBeNull();
    expect(document.activeElement).toBe(focused);
    // Una lettera chiude la scelta col Link e porta il fuoco nell'editor.
    key(focused, "x");
    expect(host.querySelector(".cm-fub-address-choice")).toBeNull();
    expect(focusInChoice(host)).toBe(false);
    expect(engine.getDoc()).toBe(`prima\r\n${link}\r\nfine`);
    engine.destroy();
    host.remove();
  });

  it("da tastiera: Shift-Tab dalla scelta torna all'editor col Link; Tab senza scelta resta quello dell'editor", () => {
    const { engine, view, host } = paste("", "https://example.org/a", "", EditorSelection.single(6), true, BLANK);
    key(view.contentDOM, "Tab");
    expect(key(document.activeElement as HTMLElement, "Tab", { shiftKey: true }).defaultPrevented).toBe(true);
    expect(host.querySelector(".cm-fub-address-choice")).toBeNull();
    expect(focusInChoice(host)).toBe(false);
    // Senza scelta, Tab indenta come sempre, e non porta il fuoco da nessuna parte.
    const plain = paste("", "", "", EditorSelection.single(7), false);
    const before = plain.engine.getDoc();
    expect(key(plain.view.contentDOM, "Tab").defaultPrevented).toBe(true);
    expect(plain.engine.getDoc()).not.toBe(before);
    expect(plain.host.querySelector(".cm-fub-address-choice")).toBeNull();
    expect(focusInChoice(plain.host)).toBe(false);
    plain.engine.destroy();
    plain.host.remove();
    engine.destroy();
    host.remove();
  });

  it("l'indirizzo incollato dentro un testo entra com'è, senza link né scelta", () => {
    const { engine, host } = paste("", "https://example.org/a", "", EditorSelection.single(7));
    expect(engine.getDoc()).toBe("prima\r\nqhttps://example.org/aui\r\nfine");
    expect(host.querySelector(".cm-fub-address-choice")).toBeNull();
    engine.destroy();
    host.remove();
  });

  it("su una riga vuota la scelta non parte per un indirizzo scritto a mano", () => {
    const { engine, view, host } = paste("", "", "", EditorSelection.single(6), false, BLANK);
    for (const char of "https://example.org") {
      const at = view.state.selection.main.head;
      view.dispatch({ changes: { from: at, insert: char }, selection: { anchor: at + 1 }, userEvent: "input.type" });
    }
    expect(engine.getDoc()).toBe("prima\r\nhttps://example.org\r\nfine");
    expect(host.querySelector(".cm-fub-address-choice")).toBeNull();
    engine.destroy();
    host.remove();
  });

  it("i casi dell'incolla: mailto, spazi, più righe, codice, IME, tabella e HTML", () => {
    // mailto: un link, senza Scheda, perché la scheda è per le pagine web.
    const mail = paste("", "mailto:a@example.org", "", EditorSelection.single(6), true, BLANK);
    expect(mail.engine.getDoc()).toBe("prima\r\n[mailto:a@example.org](mailto:a@example.org)\r\nfine");
    expect(mail.host.querySelector(".cm-fub-address-choice")).toBeNull();
    mail.engine.destroy();
    mail.host.remove();
    // Con spazi non è un indirizzo: entra com'è.
    const spaced = paste("", "https://example.org/a b", "", EditorSelection.single(6), true, BLANK);
    expect(spaced.engine.getDoc()).toBe("prima\r\nhttps://example.org/a b\r\nfine");
    spaced.engine.destroy();
    spaced.host.remove();
    // Più righe: non è un indirizzo solo, e nessun link.
    const lines = paste("", "https://example.org/a\nhttps://example.org/b", "", EditorSelection.single(6), true, BLANK);
    expect(lines.engine.getDoc()).not.toContain("](");
    expect(lines.host.querySelector(".cm-fub-address-choice")).toBeNull();
    lines.engine.destroy();
    lines.host.remove();
    // Dentro un blocco di codice l'indirizzo resta testo.
    const code = paste("", "https://example.org/a", "", EditorSelection.single(10), true, "prima\r\n```\r\n\r\n```\r\nfine");
    expect(code.engine.getDoc()).toBe("prima\r\n```\r\nhttps://example.org/a\r\n```\r\nfine");
    expect(code.host.querySelector(".cm-fub-address-choice")).toBeNull();
    code.engine.destroy();
    code.host.remove();
    // Dagli appunti con HTML il titolo del link vince, e nessuna scelta.
    const titled = paste('<a href="https://example.org/a">Titolo</a>', "https://example.org/a", "", EditorSelection.single(6), true, BLANK);
    expect(titled.engine.getDoc()).toBe("prima\r\n[Titolo](https://example.org/a)\r\nfine");
    expect(titled.host.querySelector(".cm-fub-address-choice")).toBeNull();
    titled.engine.destroy();
    titled.host.remove();
    // Durante una composizione (IME) l'incolla non diventa link: entra com'è.
    const ime = paste("", "", "", EditorSelection.single(6), false, BLANK);
    ime.view.contentDOM.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    const composed = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(composed, "clipboardData", {
      value: { getData: (type: string) => (type === "text/plain" ? "https://example.org/a" : "") },
    });
    ime.view.contentDOM.dispatchEvent(composed);
    expect(ime.engine.getDoc()).toBe("prima\r\nhttps://example.org/a\r\nfine");
    ime.engine.destroy();
    ime.host.remove();
  });

  it("in una cella di tabella il link non chiude la colonna", () => {
    // Il `|` dell'indirizzo si codifica, e il testo selezionato resta nella sua cella.
    const cell = paste("", "https://x.it/a|b", "", EditorSelection.single(6, 9), true, "| a | qui | b |");
    expect(cell.engine.getDoc()).toBe("| a | [qui](https://x.it/a%7Cb) | b |");
    cell.engine.destroy();
    cell.host.remove();
    // Una selezione che attraversa un `|` lo scrive escapato nel testo del link.
    const across = paste("", "https://x.it", "", EditorSelection.single(6, 13), true, "| a | qui | b |");
    expect(across.engine.getDoc()).toBe("| a | [qui \\| b](https://x.it) |");
    across.engine.destroy();
    across.host.remove();
  });

  it("Mod-Shift-v incolla il testo semplice, senza link e senza conversione", async () => {
    const entries = [{
      types: ["text/html", "text/plain"],
      getType: async (type: string) => new Blob([type === "text/html" ? "<b>https://example.org</b>" : "https://example.org"]),
    }];
    let read = async () => entries;
    const withdraw = declareClipboard(async () => {}, { write: async () => {}, read: () => read(), supports: () => true });
    try {
      const plain = paste("", "", "", undefined, false);
      expect(pastePlainText(plain.view)).toBe(true);
      await vi.waitFor(() => expect(plain.engine.getDoc()).toBe("prima\r\nhttps://example.org\r\nfine"));
      // Su una riga vuota è lo stesso: il testo com'è, senza link e senza scelta.
      const blankPlain = paste("", "", "", EditorSelection.single(6), false, BLANK);
      expect(pastePlainText(blankPlain.view)).toBe(true);
      await vi.waitFor(() => expect(blankPlain.engine.getDoc()).toBe("prima\r\nhttps://example.org\r\nfine"));
      expect(blankPlain.host.querySelector(".cm-fub-address-choice")).toBeNull();
      blankPlain.engine.destroy();
      blankPlain.host.remove();
      plain.engine.destroy();
      plain.host.remove();
      // Appunti negati: non entra niente, e niente salta.
      read = () => Promise.reject(new Error("negato"));
      const denied = paste("", "", "", undefined, false);
      pastePlainText(denied.view);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(denied.engine.getDoc()).toBe("prima\r\nqui\r\nfine");
      denied.engine.destroy();
      denied.host.remove();
    } finally {
      withdraw();
    }
  });

  it("con la conversione spenta lascia l'incolla a CodeMirror", () => {
    const incolla = (convert: boolean) => {
      const host = document.createElement("div");
      document.body.append(host);
      const view = new EditorView({ parent: host, doc: "", extensions: [Prec.highest(markdownPaste), pasteHtml.of(convert)] });
      const event = new Event("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "clipboardData", {
        value: { getData: (type: string) => (type === "text/html" ? '<a href="https://example.org/a">Link</a>' : type === "text/plain" ? "Link" : "") },
      });
      view.contentDOM.dispatchEvent(event);
      const doc = view.state.doc.toString();
      view.destroy();
      host.remove();
      return doc;
    };
    expect(incolla(true)).toContain("[Link](https://example.org/a)");
    expect(incolla(false)).toBe("Link");
  });

  it("converts lists, links, and fenced code without changing unrelated CRLF bytes", () => {
    const { engine, event, changes, host } = paste(
      '<ul><li><a href="https://example.org/a">Link</a></li><li><pre><code>let x = 1;</code></pre></li></ul>',
      "Link\nlet x = 1;",
    );
    expect(event.defaultPrevented).toBe(true);
    expect(engine.getDoc()).toContain("[Link](https://example.org/a)");
    expect(engine.getDoc()).toContain("let x = 1;");
    expect(engine.getDoc()).toMatch(/```/u);
    expect(engine.getDoc().startsWith("prima\r\n")).toBe(true);
    expect(engine.getDoc().endsWith("\r\nfine")).toBe(true);
    expect(changes).toHaveLength(1);
    expect(engine.undo()).toBe(true);
    expect(engine.getDoc()).toBe("prima\r\nqui\r\nfine");
    engine.destroy();
    host.remove();
  });

  it("in una nota CRLF ogni incolla su più righe entra a righe vere, come in LF (#394)", async () => {
    // HTML convertito, Markdown dichiarato con a capo LF, testo semplice
    // lasciato a CodeMirror, e Mod-Shift-v: in CRLF lo stesso testo che in
    // LF, il cursore allo stesso posto, e nessun a capo nudo nel file.
    const cases: Array<[string, string, string]> = [
      ["<table><tr><th>a</th><th>b</th></tr><tr><td>1</td><td>2</td></tr></table>", "a\tb\n1\t2", ""],
      ["<ul><li>uno</li><li>due</li></ul>", "uno\ndue", ""],
      ["<b>x</b>", "", "# Uno\n\ndue"],
      ["", "uno\ndue\r\ntre", ""],
    ];
    const run = (doc: string, [html, plain, markdown]: [string, string, string]) => {
      const pasted = paste(html, plain, markdown, undefined, true, doc);
      const out = { text: pasted.engine.getDoc(), head: pasted.view.state.selection.main.head };
      pasted.engine.destroy();
      pasted.host.remove();
      return out;
    };
    for (const each of cases) {
      const lf = run("prima\nqui\nfine", each);
      const crlf = run(DOC, each);
      expect(lf.text.split("\n").length, each[0] || each[1]).toBeGreaterThan(3);
      expect(crlf.text.replace(/\r\n/g, ""), each[0] || each[1]).not.toMatch(/[\r\n]/);
      expect(crlf.text).toBe(lf.text.replace(/\n/g, "\r\n"));
      expect(crlf.head).toBe(lf.head);
    }
    const entries = [{ types: ["text/plain"], getType: async () => new Blob(["uno\ndue"]) }];
    const withdraw = declareClipboard(async () => {}, { write: async () => {}, read: async () => entries, supports: () => true });
    try {
      for (const [doc, expected] of [["prima\nqui\nfine", "prima\nuno\ndue\nfine"], [DOC, "prima\r\nuno\r\ndue\r\nfine"]] as const) {
        const plain = paste("", "", "", undefined, false, doc);
        expect(pastePlainText(plain.view)).toBe(true);
        await vi.waitFor(() => expect(plain.engine.getDoc()).toBe(expected));
        expect(plain.view.state.selection.main.head).toBe("prima\nuno\ndue".length);
        plain.engine.destroy();
        plain.host.remove();
      }
    } finally {
      withdraw();
    }
  });

  it("replaces every selected range in one undoable paste", () => {
    const selection = EditorSelection.create([
      EditorSelection.range(0, 5), EditorSelection.range(6, 9),
    ], 1);
    const { engine, changes, host } = paste("<strong>ricevuto</strong>", "ricevuto", "", selection);
    expect(engine.getDoc()).toBe("**ricevuto**\r\n**ricevuto**\r\nfine");
    expect(changes).toHaveLength(1);
    expect(engine.undo()).toBe(true);
    expect(engine.getDoc()).toBe("prima\r\nqui\r\nfine");
    engine.destroy();
    host.remove();
  });

  it("drops hostile elements, event handlers, and unsafe link destinations", () => {
    const { engine, event, host } = paste(
      '<script>attack()</script><p onclick="attack()"><a href="java&#115;cript:attack()">Safe</a> <a href="#section">Jump</a> <strong onmouseover="attack()">bold</strong></p><iframe></iframe>',
      "Safe bold",
    );
    expect(event.defaultPrevented).toBe(true);
    expect(engine.getDoc()).toContain("Safe");
    expect(engine.getDoc()).toContain("**bold**");
    expect(engine.getDoc()).toContain("[Jump](#section)");
    expect(engine.getDoc()).not.toMatch(/attack|javascript:|iframe|onclick|onmouseover/u);
    engine.destroy();
    host.remove();
  });

  it("leaves authoritative Markdown and plain-text pastes to CodeMirror", async () => {
    for (const [html, plain, markdown] of [
      ["<b>plain</b>", "**already Markdown**", ""],
      ["<b>plain</b>", "plain", "# heading"],
      ["", "plain", ""],
    ]) {
      const data = {
        getData: (type: string) =>
          type === "text/html" ? html : type === "text/markdown" ? markdown : plain,
      } as DataTransfer;
      expect(await markdownFromClipboard(data)).toBeNull();
    }
  });

  it("un `_` dentro una parola o un indirizzo non fa del testo semplice un Markdown", async () => {
    const copied = (plain: string) => ({
      getData: (type: string) => type === "text/html" ? "<p>Vedi <strong>qui</strong>.</p>" : type === "text/plain" ? plain : "",
    }) as DataTransfer;
    for (const plain of ["nome_di_file e altro_nome_qui", "https://esempio.it/una_pagina_lunga", "https://esempio.it/_a_/b"]) {
      expect(await markdownFromClipboard(copied(plain)), plain).toContain("**qui**");
    }
    for (const plain of ["_già_ scritto", "(__forte__)", "è _corsivo_, sì"]) {
      expect(await markdownFromClipboard(copied(plain)), plain).toBeNull();
    }
  });

  it("un testo copiato da una nota torna com'è, coi link interni e senza segni di troppo", async () => {
    const copied = (plain: string, marked: boolean) => ({
      getData: (type: string) =>
        type === "text/html" ? "<p>Torna all'index.</p>" : type === "text/plain" ? plain : type === FUB_SOURCE_TYPE && marked ? "1" : "",
    }) as DataTransfer;
    // Da Mod-c col segno di Fub; dal menu, che non può metterlo, dal testo.
    expect(await markdownFromClipboard(copied("Torna all'[[index]].", true))).toBeNull();
    expect(await markdownFromClipboard(copied("Torna all'[[index]].", false))).toBeNull();
    expect(await markdownFromClipboard(copied("nome_di_file e ==questo==", true))).toBeNull();
  });

  it("keeps a pasted vault image as Markdown without fetching it", async () => {
    const data = {
      getData: (type: string) =>
        type === "text/html"
          ? '<p>vedi <img src="Risorse/logo [1].png" alt="logo [x]"> e <img src="https://remoto/x.png" alt="r"></p>'
          : type === "text/plain" ? "vedi e" : "",
    } as DataTransfer;
    expect(await markdownFromClipboard(data)).toBe("vedi ![logo \\[x\\]](<Risorse/logo [1].png>) e ![r](https://remoto/x.png)");
  });

  it("pastes GFM tables, strikethrough and tasks as GFM", async () => {
    const clipboard = (html: string) => ({
      getData: (type: string) => (type === "text/html" ? html : ""),
    }) as unknown as DataTransfer;
    const table = (await markdownFromClipboard(clipboard(
      '<table><thead><tr><th>Nome</th><th align="right">Voto</th></tr></thead>' +
      "<tbody><tr><td>Anna <b>B.</b></td><td>9</td></tr><tr><td>a|b</td><td>7</td></tr></tbody></table>",
    )))!;
    expect(table.trim().split("\n")).toEqual([
      "| Nome | Voto |",
      "| --- | ---: |",
      "| Anna **B.** | 9 |",
      "| a\\|b | 7 |",
    ]);
    expect(await markdownFromClipboard(clipboard("<p>era <del>vecchio</del> nuovo</p>"))).toBe("era ~~vecchio~~ nuovo");
    const tasks = (await markdownFromClipboard(clipboard(
      '<ul><li><input type="checkbox" checked> fatto</li><li><input type="checkbox"> da fare</li></ul>',
    )))!;
    expect(tasks).toContain("[x] fatto");
    expect(tasks).toContain("[ ] da fare");
    // Nel codice la barra rovesciata è un carattere: la `|` non va scoperta.
    const code = (await markdownFromClipboard(clipboard("<table><tr><th>a</th></tr><tr><td><code>a\\|b</code></td></tr></table>")))!;
    expect(code.trim().split("\n")[2]).toBe("| `a\\|b` |");
    // L'involucro di Google Docs non è un grassetto.
    expect(await markdownFromClipboard(clipboard(
      '<b style="font-weight:normal;" id="docs-internal-guid-1"><p>testo <b>forte</b></p></b>',
    ))).toBe("testo **forte**");
  });

  it("converts each table cell once, whatever the nesting and the raggedness", async () => {
    const clipboard = (html: string) => ({
      getData: (type: string) => (type === "text/html" ? html : ""),
    }) as unknown as DataTransfer;
    // Una tabella dentro una cella resta nella sua cella: le righe della
    // tabella esterna sono le sue, non anche quelle annidate.
    expect((await markdownFromClipboard(clipboard(
      "<table><tr><th>esterna</th></tr><tr><td><table><tr><th>a</th><th>b</th></tr></table></td></tr></table>",
    )))!.trim().split("\n")).toEqual([
      "| esterna |",
      "| --- |",
      "| \\| a \\| b \\| \\| --- \\| --- \\| |",
    ]);
    // Ogni livello riconvertiva le sue celle, e il lavoro raddoppiava: trenta
    // livelli erano un miliardo di conversioni.
    const depth = 30;
    const nested = (await markdownFromClipboard(clipboard(
      "<table><tr><td>".repeat(depth) + "fondo" + "</td></tr></table>".repeat(depth),
    )))!;
    expect(nested).toContain("fondo");
    // Una riga larga sopra molte righe corte: GFM completa da sé le righe
    // corte, e completarle costava righe × colonne.
    const cells = 2000;
    const ragged = (await markdownFromClipboard(clipboard(
      "<table><tr>" + "<th>h</th>".repeat(cells) + "</tr>" + "<tr><td>b</td></tr>".repeat(cells) + "</table>",
    )))!.trim().split("\n");
    expect(ragged[0]!.split("| h").length - 1).toBe(cells);
    expect(ragged[2]).toBe("| b |");
    expect(ragged).toHaveLength(cells + 2);
  });

  it("does not intercept HTML paste during composition", () => {
    const { engine, view, host } = paste("<b>bold</b>", "bold", "", undefined, false);
    view.contentDOM.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", {
      value: { getData: (type: string) => type === "text/html" ? "<b>bold</b>" : "bold" },
    });
    view.contentDOM.dispatchEvent(event);
    expect(engine.getDoc()).toBe("prima\r\nbold\r\nfine");
    engine.destroy();
    host.remove();
  });

  it("pastes before Turndown arrives, once, on the selection of that moment", async () => {
    // Un modulo nuovo, con Turndown ancora da caricare: l'incolla non può
    // aspettarlo dentro l'evento, e non deve cadere su CodeMirror.
    vi.resetModules();
    const { EditorView: View } = await import("@codemirror/view");
    const { markdownPaste } = await import("./paste");
    const view = new View({ doc: "prima qui", extensions: markdownPaste, parent: document.body });
    view.dispatch({ selection: { anchor: 6, head: 9 } });
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", {
      value: { getData: (type: string) => type === "text/html" ? "<b>forte</b>" : type === "text/plain" ? "forte" : "" },
    });
    view.contentDOM.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(view.state.doc.toString()).toBe("prima qui");
    await vi.waitFor(() => expect(view.state.doc.toString()).toBe("prima **forte**"));
    view.destroy();
  });
});

describe("celle incollate da un foglio (T52)", () => {
  const TSV = "Voce\tImporto\nLuce | gas\t98\n";
  const TABLE = "| Voce        | Importo |\r\n| ----------- | ------- |\r\n| Luce \\| gas | 98      |";

  it("il testo a tabulazioni diventa una tabella, staccata dal testo intorno", () => {
    const { engine, event, host } = paste("", TSV, "", EditorSelection.single(5));
    expect(event.defaultPrevented).toBe(true);
    expect(engine.getDoc()).toBe(`prima\r\n\r\n${TABLE}\r\n\r\nqui\r\nfine`);
    // Celle di un foglio che non è del vault: nessuna scelta.
    expect(host.querySelector(".cm-fub-address-choice")).toBeNull();
    engine.destroy();
    host.remove();
  });

  it("con più cursori le celle entrano in ognuno, come testo, e nessuno resta senza", () => {
    const two = EditorSelection.create([EditorSelection.cursor(5), EditorSelection.cursor(11)]);
    const { engine, event, host, view } = paste("", "a\tb", "", two, true, BLANK);
    // Il testo semplice lo scrive CodeMirror; qui conta che la tabella non vada in un cursore solo.
    const text = event.defaultPrevented ? engine.getDoc() : null;
    expect(text === null || text.split("a\tb").length === 3).toBe(true);
    expect(engine.getDoc()).not.toContain("| a");
    expect(view.state.selection.ranges).toHaveLength(2);
    engine.destroy();
    host.remove();
  });

  it("le celle di un foglio del vault offrono «Incolla come scheda», che scrive l'embed", () => {
    // Il foglio copia col formato di GridCraft: i numeri prendono i separatori della nota.
    const shown = "Voce\tImporto\nAffitto\t1,240.50 €\n";
    rememberCellsCopy(shown, { doc: "Conti.xlsx", sheet: "Foglio1", range: "A1:B2" });
    const { engine, host, view } = paste("", shown, "", EditorSelection.single(6), true, BLANK);
    expect(engine.getDoc()).toBe("prima\r\n\r\n| Voce    |    Importo |\r\n| ------- | ---------: |\r\n| Affitto | 1.240,50 € |\r\n\r\nfine");
    const choice = host.querySelector(".cm-fub-address-choice");
    expect(choice?.getAttribute("aria-label")).toBe("Come scrivere le celle");
    const buttons = [...host.querySelectorAll<HTMLElement>(".cm-fub-address-choice [data-choice]")];
    expect(buttons.map((button) => button.textContent)).toEqual(["Tabella", "Incolla come scheda"]);
    press(buttons[1]!);
    expect(engine.getDoc()).toBe("prima\r\n\r\n![[Conti.xlsx#Foglio1!A1:B2]]\r\n\r\nfine");
    expect(view.state.selection.main.head).toBe(7 + "![[Conti.xlsx#Foglio1!A1:B2]]".length);
    rememberCellsCopy("", { doc: "", sheet: "", range: "" });
    engine.destroy();
    host.remove();
  });

  it("le celle di un altro programma con l'HTML passano dalla conversione, il codice resta testo", () => {
    const other = paste("<table><tr><td>a</td><td>b</td></tr></table>", "a\tb", "", EditorSelection.single(6), true, BLANK);
    expect(other.host.querySelector(".cm-fub-address-choice")).toBeNull();
    other.engine.destroy();
    other.host.remove();
    const code = paste("", "a\tb", "", EditorSelection.single(8), true, "```\r\nx\r\n```");
    expect(code.engine.getDoc()).not.toContain("| a");
    code.engine.destroy();
    code.host.remove();
  });
});

describe("il testo degli appunti resta testo", () => {
  const converted = (html: string) =>
    markdownFromClipboard({ getData: (type: string) => (type === "text/html" ? html : "") } as unknown as DataTransfer);

  it("un tag o un'entità che si leggono non diventano HTML", async () => {
    expect(await converted('<p>uno &lt;img src="https://esempio.invalid/x.png"&gt; due</p>')).toBe('uno \\<img src="https://esempio.invalid/x.png"> due');
    expect(await converted("<p>si scrive &amp;lt; e a &lt; b &amp; c</p>")).toBe("si scrive \\&lt; e a < b & c");
    expect(await converted("<p><code>&lt;b&gt;</code></p>")).toBe("`<b>`");
  });

  it("il testo e il percorso di un'immagine non escono dal loro posto", async () => {
    expect(await converted('<p><img src="foto.png" alt="a\\](https://esempio.invalid) b"></p>')).toBe("![a\\\\\\](https://esempio.invalid) b](foto.png)");
    expect(await converted('<p><img src="foto.png" alt="riga&#10;&#10;# titolo"></p>')).toBe("![riga # titolo](foto.png)");
    expect(await converted('<p><img src="a&#10;b.png" alt="n"></p>')).toBe("![n](<a%0Ab.png>)");
  });
});
