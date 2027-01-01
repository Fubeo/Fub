// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { markdown } from "@codemirror/lang-markdown";
import { markdownGrammar } from "./grammar";
import { chosenTarget, isAddress, linkAt, linkDialog, linkSyntax } from "./link-dialog";
import { markdownEditingExtensions } from "./commands";
import { parsed } from "./test-support";
import { commitFields, fieldsHold } from "../../../../state/open-fields";

function stateOf(doc: string) {
  const state = parsed(EditorState.create({ doc, extensions: markdown({ base: markdownGrammar }) }));
  return state;
}

describe("che cosa scrive il riquadro", () => {
  it("una nota diventa wikilink, un indirizzo un link Markdown", () => {
    expect(linkSyntax("", "Viaggio")).toBe("[[Viaggio]]");
    expect(linkSyntax("Viaggio", "Viaggio")).toBe("[[Viaggio]]");
    expect(linkSyntax("il viaggio", "Viaggio")).toBe("[[Viaggio|il viaggio]]");
    expect(linkSyntax("sito", "https://esempio.it")).toBe("[sito](https://esempio.it)");
    expect(linkSyntax("", "www.esempio.it")).toBe("[www.esempio.it](https://www.esempio.it)");
    expect(linkSyntax("a [b]", "https://x.it/a b")).toBe("[a \\[b\\]](https://x.it/a%20b)");
    expect(isAddress("mailto:a@b.it")).toBe(true);
    expect(isAddress("Diario/Oggi")).toBe(false);
  });

  it("trova il collegamento sotto il cursore, link o wikilink", () => {
    const doc = "a [testo](https://x.it) b [[Nota|alias]] c ![[foto.png]]";
    expect(linkAt(stateOf(doc), { from: 4, to: 4 })).toEqual({ from: 2, to: 23, kind: "markdown", text: "testo", target: "https://x.it", destination: { from: 10, to: 22 } });
    expect(linkAt(stateOf(doc), { from: 30, to: 30 })).toEqual({ from: 26, to: 40, kind: "wikilink", text: "alias", target: "Nota" });
    expect(linkAt(stateOf(doc), { from: 50, to: 50 })).toBeNull();
    expect(linkAt(stateOf(doc), { from: 0, to: 0 })).toBeNull();
  });
});

describe("il riquadro «Collegamento»", () => {
  const views: EditorView[] = [];
  afterEach(() => {
    for (const view of views.splice(0)) view.destroy();
    document.body.replaceChildren();
  });

  function mount(doc: string, anchor: number, head = anchor, lineBreak = "\n") {
    const view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc,
        selection: { anchor, head },
        extensions: [
          markdown({ base: markdownGrammar }),
          linkDialog(async (prefix) => ["Viaggio", "Viaggio a Lisbona"].filter((n) => n.startsWith(prefix))),
          markdownEditingExtensions(),
          ...(lineBreak === "\n" ? [] : [EditorState.lineSeparator.of(lineBreak)]),
        ],
      }),
    });
    views.push(view);
    const pressK = () => runScopeHandlers(view, new KeyboardEvent("keydown", { key: "k", ctrlKey: true }), "editor");
    return { view, pressK };
  }
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
  const field = (index: number) => dialog().querySelectorAll<HTMLInputElement>("input")[index]!;
  const action = (id: string) => dialog().querySelector<HTMLButtonElement>(`[data-action="${id}"]`)!;
  const settle = () => new Promise((done) => setTimeout(done, 0));

  it("sulla selezione: il testo c'è, si scrive la nota, si applica un wikilink", async () => {
    const { view, pressK } = mount("vai al viaggio oggi", 7, 14);
    expect(pressK()).toBe(true);
    expect(field(0).value).toBe("viaggio");
    field(1).value = "Viaggio";
    field(1).dispatchEvent(new Event("input"));
    expect(dialog().querySelector("code")?.textContent).toBe("[[Viaggio|viaggio]]");
    action("apply").click();
    await settle();
    expect(view.state.doc.toString()).toBe("vai al [[Viaggio|viaggio]] oggi");
  });

  it("un indirizzo diventa un link Markdown", async () => {
    const { view, pressK } = mount("vedi sito qui", 5, 9);
    pressK();
    field(1).value = "https://esempio.it";
    field(1).dispatchEvent(new Event("input"));
    action("apply").click();
    await settle();
    expect(view.state.doc.toString()).toBe("vedi [sito](https://esempio.it) qui");
  });

  it("su un collegamento lo modifica, o lo toglie lasciando il testo", async () => {
    const first = mount("a [testo](https://x.it) b", 4);
    first.pressK();
    expect(field(1).value).toBe("https://x.it");
    field(1).value = "https://y.it";
    field(1).dispatchEvent(new Event("input"));
    action("apply").click();
    await settle();
    expect(first.view.state.doc.toString()).toBe("a [testo](https://y.it) b");

    const second = mount("a [[Nota|alias]] b", 6);
    second.pressK();
    action("remove").click();
    await settle();
    expect(second.view.state.doc.toString()).toBe("a alias b");
  });

  it("modificando un link resta ciò che non si è toccato: titolo, percorso, immagine, a capo", async () => {
    const edit = async (doc: string, text: string | null, target: string | null) => {
      const { view, pressK } = mount(doc, 2);
      pressK();
      for (const [index, value] of [text, target].entries()) {
        if (value === null) continue;
        field(index).value = value;
        field(index).dispatchEvent(new Event("input"));
      }
      action("apply").click();
      await settle();
      await settle();
      const out = view.state.sliceDoc();
      view.destroy();
      return out;
    };
    expect(await edit('[sito](https://x.it "Titolo")', "pagina", null)).toBe('[pagina](https://x.it "Titolo")');
    expect(await edit('[sito](https://x.it "Titolo")', null, "https://y.it/a b")).toBe('[sito](https://y.it/a%20b "Titolo")');
    expect(await edit("[foto](foto%20mia.pdf)", "scatto", null)).toBe("[scatto](foto%20mia.pdf)");
    expect(await edit("[a \\[b\\]](https://x.it)", null, "https://y.it")).toBe("[a \\[b\\]](https://y.it)");
    expect(await edit("[![logo](l.png) qui](https://x.it)", "![logo](l.png) là", null)).toBe("[![logo](l.png) là](https://x.it)");
    expect(await edit("[uno\ndue](https://x.it)", null, "https://y.it")).toBe("[uno\ndue](https://y.it)");
  });

  it("una selezione su due righe non attacca le parole", async () => {
    const { view, pressK } = mount("uno\ndue", 0, 7);
    pressK();
    expect(field(0).value).toBe("uno due");
    field(1).value = "https://x.it";
    field(1).dispatchEvent(new Event("input"));
    action("apply").click();
    await settle();
    expect(view.state.sliceDoc()).toBe("[uno due](https://x.it)");
  });

  it("in una nota CRLF togliere un link su due righe lascia il testo e il cursore dopo, come in LF (#394)", async () => {
    for (const nl of ["\n", "\r\n"]) {
      const { view, pressK } = mount(`a [uno${nl}due](https://x.it)`, 4, 4, nl);
      expect(pressK()).toBe(true);
      action("remove").click();
      await settle();
      expect(view.state.sliceDoc(), JSON.stringify(nl)).toBe(`a uno${nl}due`);
      expect(view.state.selection.main.head, JSON.stringify(nl)).toBe("a uno\ndue".length);
    }
  });

  it("le note che corrispondono si propongono, e una scelta riempie il campo", async () => {
    const { pressK } = mount("x", 1);
    pressK();
    field(1).value = "Viag";
    field(1).dispatchEvent(new Event("input"));
    await settle();
    const notes = Array.from(dialog().querySelectorAll<HTMLButtonElement>(".md-link-dialog-note"), (b) => b.textContent);
    expect(notes).toEqual(["Viaggio", "Viaggio a Lisbona", "Crea «Viag»"]);
    dialog().querySelector<HTMLButtonElement>(".md-link-dialog-note")!.click();
    expect(field(1).value).toBe("Viaggio");
  });

  it("Invio prima di scegliere scrive la prima nota proposta, non il nome a metà (#83b)", async () => {
    const { view, pressK } = mount("vai al viaggio", 7, 14);
    pressK();
    field(1).value = "Viag";
    field(1).dispatchEvent(new Event("input"));
    action("apply").click();
    await settle();
    await settle();
    expect(view.state.doc.toString()).toBe("vai al [[Viaggio|viaggio]]");
  });

  it("«Crea» tiene il nome battuto, e un nome già intero non lo propone (#83b)", async () => {
    const { view, pressK } = mount("vai al viaggio", 7, 14);
    pressK();
    field(1).value = "Viag";
    field(1).dispatchEvent(new Event("input"));
    await settle();
    dialog().querySelector<HTMLButtonElement>(".md-link-dialog-note[data-create]")!.click();
    expect(dialog().querySelector("code")?.textContent).toBe("[[Viag|viaggio]]");
    action("apply").click();
    await settle();
    expect(view.state.doc.toString()).toBe("vai al [[Viag|viaggio]]");

    expect(chosenTarget("viaggio", ["Viaggio a Lisbona", "Viaggio"], false)).toBe("Viaggio");
    expect(chosenTarget("Viaggio", ["Viaggio.md"], false)).toBe("Viaggio.md");
    expect(chosenTarget("https://x.it", ["Viaggio"], false)).toBe("https://x.it");
    expect(chosenTarget("Nuova", [], false)).toBe("Nuova");
  });

  it("Annulla non tocca il testo, e il riquadro si chiude con la vista", async () => {
    const { view, pressK } = mount("abc", 1);
    pressK();
    action("cancel").click();
    await settle();
    expect(view.state.doc.toString()).toBe("abc");
    pressK();
    expect(dialog()).not.toBeNull();
    view.destroy();
    views.length = 0;
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("chi chiude Fub si ferma su un collegamento a metà; Annulla lo lascia", async () => {
    const { pressK } = mount("vedi sito qui", 5, 9);
    pressK();
    expect(fieldsHold()).toBe(false);
    field(1).value = "https://esempio.it";
    field(1).dispatchEvent(new Event("input"));
    field(0).focus();
    expect(await commitFields()).toEqual([{ doc: "Inserisci un link", reason: expect.stringContaining("non è ancora confermato") }]);
    expect(field(1).value).toBe("https://esempio.it");
    expect(document.activeElement).toBe(field(1));
    field(1).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await settle();
    expect(dialog()).toBeNull();
    expect(fieldsHold()).toBe(false);
  });
});
