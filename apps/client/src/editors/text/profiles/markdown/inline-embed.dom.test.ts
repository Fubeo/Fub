// @vitest-environment happy-dom
// Un embed in mezzo al testo (UX-2805): si vede come embed (l'icona della
// specie e il nome nella pastiglia) e «Mostra come scheda» lo porta in un
// paragrafo suo, dove diventa la scheda.
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorSelection, EditorState, Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { markdownGrammar } from "./grammar";
import { livePreview } from "./livepreview";
import { liveReveal } from "../../live-reveal";
import { parsedView } from "./test-support";
import { aloneEmbedEdit } from "./inline-embed";
import { liveCardEmbed } from "./live-cards";
import { TOOLTIP_DELAY_MS } from "../../../../ui/tooltip";
import type { LivePreviewCallbacks } from "./livepreview-model";
import "../../../../i18n/strings";

vi.mock("mermaid", () => ({
  default: { initialize() {}, render: async () => ({ svg: "<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>" }) },
}));

const views: EditorView[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const view of views.splice(0)) view.destroy();
  document.body.innerHTML = "";
});

function liveView(doc: string, anchor = 0, more: Partial<LivePreviewCallbacks> = {}): EditorView {
  const parent = document.createElement("div");
  document.body.append(parent);
  const extensions = [markdown({ base: markdownGrammar }), Prec.highest(liveReveal.of("riga")), livePreview({ openWikilink() {}, searchTag() {}, ...more })];
  const view = new EditorView({ parent, state: EditorState.create({ doc, selection: EditorSelection.single(anchor), extensions }) });
  views.push(view);
  parsedView(view);
  return view;
}

function parsed(doc: string): EditorState {
  const state = EditorState.create({ doc, extensions: markdown({ base: markdownGrammar }) });
  ensureSyntaxTree(state, state.doc.length, 5000);
  return state;
}

/// Il documento dopo «Mostra come scheda» sull'embed `embed`, o `null`.
function shownAsCard(doc: string, embed: string): string | null {
  const state = parsed(doc);
  const from = doc.indexOf(embed);
  const page = /^!\[\[([^#|\]]+)/.exec(embed)![1]!;
  const edit = aloneEmbedEdit(state, from, from + embed.length, page);
  return edit ? state.update({ changes: edit }).state.doc.toString() : null;
}

describe("un embed in mezzo al testo", () => {
  it("si vede come embed: l'icona della specie e il nome nella pastiglia", () => {
    const view = liveView("frase\n![[Spese e voti.xlsx#Voti!A1:C12]]\n\nfine", 0);
    const chip = view.contentDOM.querySelector<HTMLElement>(".cm-fub-wikilink.cm-fub-embed");
    expect(chip).not.toBeNull();
    expect(chip!.dataset.wikilinkPage).toBe("Spese e voti.xlsx");
    expect(chip!.querySelector(".cm-fub-embed-icon svg")).not.toBeNull();
    expect(chip!.textContent).toBe("Spese e voti.xlsx#Voti!A1:C12");
    expect(view.contentDOM.textContent).not.toContain("![[");
  });

  it("al passaggio sull'icona dice la specie con le parole del menu del link", () => {
    vi.useFakeTimers();
    const targets: Record<string, string | null> = { "Bando.pdf": "allegati/Bando.pdf", "Scena.pdf": null };
    const view = liveView("frase\nvedi ![[Bando.pdf]] e ![[Scena.pdf]] e ![[Conti.xlsx]]\n\nfine", 0, { linkTarget: (page) => targets[page] });
    const icons = [...view.contentDOM.querySelectorAll<HTMLElement>(".cm-fub-embed-icon")];
    expect(icons.map((icon) => icon.dataset.linkKind)).toEqual(["pdf", "pdf", "sheet"]);
    expect(icons.map((icon) => icon.querySelector("svg")?.dataset.icon)).toEqual(["book", "book", "format-sheet"]);
    const said = icons.map((icon) => {
      expect(icon.hasAttribute("title")).toBe(false);
      icon.dispatchEvent(new MouseEvent("mouseenter", { clientX: 1, clientY: 1 }));
      vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
      const text = document.querySelector<HTMLElement>('[role="tooltip"]:not([hidden])')?.textContent;
      icon.dispatchEvent(new MouseEvent("mouseleave"));
      return text;
    });
    expect(said).toEqual(["PDF incorporato", "PDF che manca", "Foglio incorporato"]);
  });

  it("«Mostra come scheda» lo porta in un paragrafo suo, che diventa la scheda", () => {
    const embed = "![[Spese e voti.xlsx#Voti!A1:C12]]";
    // A capo nello stesso paragrafo, come l'ha scritto la persona.
    const below = shownAsCard(`frase\n${embed}`, embed);
    expect(below).toBe(`frase\n\n${embed}`);
    expect(liveCardEmbed(below!.split("\n\n")[1]!)).not.toBeNull();
    // In mezzo alla frase, testo prima e dopo.
    expect(shownAsCard(`prima ${embed} dopo`, embed)).toBe(`prima\n\n${embed}\n\ndopo`);
    // Con una riga sotto nello stesso paragrafo.
    expect(shownAsCard(`frase\n${embed}\naltro\n\nfine`, embed)).toBe(`frase\n\n${embed}\n\naltro\n\nfine`);
  });

  it("«Mostra come scheda» non c'è dove non serve o cambierebbe la struttura", () => {
    const embed = "![[Conti.xlsx]]";
    expect(shownAsCard(`testo\n\n${embed}\n\naltro`, embed)).toBeNull();
    expect(shownAsCard(`- voce ${embed}`, embed)).toBeNull();
    expect(shownAsCard(`> citata ${embed}`, embed)).toBeNull();
    // Una nota non diventa scheda.
    expect(shownAsCard("vedi ![[Nota]] qui", "![[Nota]]")).toBeNull();
    // Un posto che non è più un embed (il menu era aperto da prima).
    const state = parsed(`prima ${embed} dopo`);
    expect(aloneEmbedEdit(state, 0, embed.length, "Conti.xlsx")).toBeNull();
    expect(aloneEmbedEdit(state, 6, 6 + embed.length + 50, "Conti.xlsx")).toBeNull();
  });
});
