// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { EditorState, Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdownGrammar } from "./grammar";
import { livePreview } from "./livepreview";
import { liveReveal, type RevealPolicy } from "../../live-reveal";
import { calloutHead, CALLOUT_HEAD } from "./callout-head";
import { setCalloutType, toggleCalloutFold } from "./callout";
import { parsedView } from "./test-support";

// Il callout resta un riquadro col cursore dentro (D1).

const views: EditorView[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
});

function mount(doc: string, anchor: number, policy: RevealPolicy = "mai"): EditorView {
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc, selection: { anchor },
      extensions: [markdown({ base: markdownGrammar }), livePreview({ openWikilink() {}, searchTag() {} }), Prec.highest(liveReveal.of(policy))],
    }),
  });
  parsedView(view);
  views.push(view);
  return view;
}
const SOURCE = "Prima\n\n> [!tip]- Consiglio\n> Il tram 28.\n\nDopo";

describe("la testata", () => {
  it("una sola espressione per Lettura e Live", () => {
    expect(CALLOUT_HEAD.exec("[!tip]- Consiglio")?.slice(1)).toEqual(["tip", "-", "Consiglio"]);
    const head = calloutHead("> [!Warning]+ Attento")!;
    expect(head.type).toBe("warning");
    expect(head.fold).toBe("+");
    expect("> [!Warning]+ Attento".slice(head.title.from, head.title.to)).toBe("Attento");
  });

  it("il tipo e la ripiegatura cambiano soltanto i loro byte", () => {
    const state = EditorState.create({ doc: SOURCE });
    const at = SOURCE.indexOf("[!");
    expect(state.update(setCalloutType(state, at, "warning")!).state.doc.toString()).toBe(SOURCE.replace("[!tip]", "[!warning]"));
    expect(state.update(toggleCalloutFold(state, at)!).state.doc.toString()).toBe(SOURCE.replace("]-", "]+"));
  });
});

describe("in Live", () => {
  it("con `mai` le righe hanno il riquadro del tipo, l'icona è il pulsante dei tipi e il titolo si legge una volta", () => {
    mount(SOURCE, SOURCE.indexOf("tram"));
    const lines = [...document.querySelectorAll(".cm-fub-callout-line")];
    expect(lines).toHaveLength(2);
    expect(lines.every((line) => line.getAttribute("data-callout") === "tip")).toBe(true);
    expect(lines.map((line) => line.classList.contains("cm-fub-callout-head-line"))).toEqual([true, false]);
    expect(document.querySelector(".cm-fub-callout-type")?.getAttribute("aria-label")).toBe("Riquadro Consiglio, cambia tipo");
    expect(lines[0]!.textContent).toBe("▸Consiglio");
    expect(document.querySelector(".cm-fub-callout-fold")?.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector(".cm-fub-callout-title")?.textContent).toBe("Consiglio");
    expect(document.querySelector(".cm-content")!.textContent).not.toContain("[!tip]");
  });

  it("senza titolo si legge il nome del tipo, come nella resa", () => {
    const doc = "Prima\n\n> [!tip]\n> Il tram 28.";
    mount(doc, doc.indexOf("tram"));
    expect(document.querySelector(".cm-fub-callout-head-line")!.textContent).toBe("Tip");
  });

  it("col cursore fra `[!` e `]` il tipo si sta scrivendo e resta sorgente (IMP-6108)", () => {
    const doc = "Prima\n\n> [!t]";
    mount(doc, doc.length - 1);
    expect(document.querySelector(".cm-content")!.textContent).toContain("[!t]");
  });

  it("il menu dei tipi riscrive il tipo, e la freccia la ripiegatura", () => {
    const view = mount(SOURCE, SOURCE.indexOf("tram"));
    document.querySelector<HTMLButtonElement>(".cm-fub-callout-type")!.click();
    const items = [...document.querySelectorAll<HTMLElement>('.cm-fub-callout-menu [role="menuitemradio"]')];
    // I cinque tipi del prototipo, coi nomi in italiano (#136).
    expect(items.map((item) => item.textContent)).toEqual(["Consiglio", "Nota", "Attenzione", "Domanda", "Fatto"]);
    items.find((item) => item.textContent === "Attenzione")!.click();
    expect(view.state.doc.toString()).toBe(SOURCE.replace("[!tip]", "[!warning]"));
    document.querySelector<HTMLButtonElement>(".cm-fub-callout-fold")!.click();
    expect(view.state.doc.toString()).toContain("[!warning]+ Consiglio");
  });

  it("un tipo di Obsidian fuori dai cinque si legge in italiano e resta in cima al menu (#136)", () => {
    const doc = "Prima\n\n> [!BUG] Guasto\n> testo";
    mount(doc, doc.indexOf("testo"));
    expect(document.querySelector(".cm-fub-callout-type")?.getAttribute("aria-label")).toBe("Riquadro Errore, cambia tipo");
    document.querySelector<HTMLButtonElement>(".cm-fub-callout-type")!.click();
    const items = [...document.querySelectorAll<HTMLElement>('.cm-fub-callout-menu [role="menuitemradio"]')];
    expect(items.map((item) => item.textContent)).toEqual(["Errore", "Consiglio", "Nota", "Attenzione", "Domanda", "Fatto"]);
    expect(items[0]!.getAttribute("aria-checked")).toBe("true");
  });

  it("con `elemento` `> [!tip]` torna sulla riga del titolo, e l'icona resta dov'è", () => {
    const view = mount(SOURCE, SOURCE.indexOf("tram"), "elemento");
    const head = () => document.querySelector(".cm-fub-callout-head-line")!.textContent;
    expect(head()).toBe("▸Consiglio");
    view.dispatch({ selection: { anchor: SOURCE.indexOf("[!") + 2 } });
    expect(head()).toBe("▸> [!tip]- Consiglio");
    expect(document.querySelector(".cm-fub-callout-type")).not.toBeNull();
  });

  it("un riquadro di sole righe è di righe anche a riposo: il clic cade sulla lettera", () => {
    const text = "Prima\n\n> [!tip] Titolo\n> - uno\n>\n> ```js\n> let a;\n> ```\n\nDopo";
    for (const policy of ["elemento", "mai"] as const) {
      const view = mount(text, text.length, policy);
      const rows = () => [...view.contentDOM.querySelectorAll(".cm-fub-callout-line")].map((row) => row.textContent);
      expect(view.dom.querySelector(".callout")).toBeNull();
      expect(rows()).toHaveLength(6);
      // Il `>` non si vede, neanche fra le righe del codice.
      expect(rows().join("")).not.toContain(">");
      const at = rows();
      expect(view.dom.querySelector("button.cm-fub-callout-type")).toBeNull();
      view.dispatch({ selection: { anchor: text.indexOf("uno") + 1 } });
      expect(rows().map((row) => row!.replace(/^> /, ""))).toEqual(at);
      // Col cursore in una qualunque delle sue righe l'icona si preme.
      expect(view.dom.querySelector("button.cm-fub-callout-type")).not.toBeNull();
    }
  });

  it("chi ha dentro una tabella, un'immagine o una formula, le colonne e chi si ripiega restano resi", () => {
    for (const body of ["[!tip]+ T\n> x", "[!tip] T\n>\n> | a |\n> | --- |\n> | b |", "[!tip] T\n> ![x](y.png)", "[!tip] T\n>\n> $$x$$", "[!tip] T\n> > sotto"]) {
      const text = `Prima\n\n> ${body}\n\nDopo`;
      expect(mount(text, 0, "elemento").dom.querySelector(".callout"), body).not.toBeNull();
    }
  });
});
