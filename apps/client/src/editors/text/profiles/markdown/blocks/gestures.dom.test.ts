// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { history, undo } from "@codemirror/commands";
import { EditorState, Prec, type Extension } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { markdownGrammar } from "../grammar";
import { livePreview } from "../livepreview";
import { liveReveal } from "../../../live-reveal";
import { blockIdMarks } from "../block-id";
import { blocksMode, type BlocksOptions } from "./index";
import { blockSelection, selectBlocks } from "./selection";
import { addAbove } from "./add";
import { handlesView } from "./handles";
import { blockModel } from "./model";
import { closeContextMenu } from "../../../../../ui/menu";
import { openSlashMenu, slashMenuExtension, type SlashMenuSource } from "../slash";
import { parsedView } from "../test-support";

// I gesti dei blocchi riallineati al prototipo (`docs/misure/gesti-editor/
// blocchi.md`, righe 6, 7, 23, 25, 37, 38).

const views: EditorView[] = [];
afterEach(() => {
  closeContextMenu();
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
});

function mount(doc: string, anchor = 0, options: BlocksOptions = {}, extra: Extension = []): EditorView {
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      selection: { anchor },
      extensions: [
        history(),
        markdown({ base: markdownGrammar }),
        livePreview({ openWikilink() {}, searchTag() {} }),
        Prec.highest(liveReveal.of("mai")),
        blockIdMarks,
        blocksMode({ page: () => "Nota", notify: vi.fn(), ...options }),
        extra,
      ],
    }),
  });
  parsedView(view);
  views.push(view);
  return view;
}

/// La maniglia e il «+» sul blocco `at`.
function show(view: EditorView, at: number) {
  const handles = view.plugin(handlesView)!;
  const block = view.state.field(blockModel).blocks[at]!;
  handles.shown = { from: block.from, depth: block.depth };
  return handles;
}

const labels = () => [...document.querySelectorAll<HTMLElement>("#context-menu [role^=menuitem] .menu-label")].map((label) => label.textContent);
const item = (label: string) =>
  [...document.querySelectorAll<HTMLElement>("#context-menu [role^=menuitem]")].find((each) => each.querySelector(".menu-label")?.textContent === label)!;

describe("Alt clic sul «+»: il blocco nuovo sopra (gesti 6)", () => {
  it("un paragrafo vuoto sopra, staccato dai vicini; una voce sorella sopra una voce", () => {
    const state = mount("Uno\n\nDue\n\n- a\n- b\n\n1. x\n2. y").state;
    const blocks = state.field(blockModel).blocks;
    const at = (text: string) => blocks.findIndex((block) => state.sliceDoc(block.from, block.to).startsWith(text));
    // Il primo blocco: niente riga vuota davanti.
    expect(addAbove(state, blocks, at("Uno"))).toEqual({ changes: { from: 0, insert: "\n\n" }, cursor: 0 });
    // Sotto una riga vuota: il paragrafo nuovo e la sua riga vuota.
    expect(addAbove(state, blocks, at("Due"))).toEqual({ changes: { from: 5, insert: "\n\n" }, cursor: 5 });
    // Una voce attaccata alla sorella: una voce nuova col suo segno.
    const b = state.doc.toString().indexOf("- b");
    expect(addAbove(state, blocks, at("- b"))).toEqual({ changes: { from: b, insert: "- \n" }, cursor: b + 2 });
    const y = state.doc.toString().indexOf("2. y");
    expect(addAbove(state, blocks, at("2. y"))).toEqual({ changes: { from: y, insert: "2. \n" }, cursor: y + 3 });
  });

  it("il clic con Alt mette il blocco sopra e ci apre il «/»; senza Alt sotto", () => {
    const source: SlashMenuSource = {
      enabled: () => true,
      panel: () => ({ dom: document.createElement("div"), listId: "lista", update() {}, key: () => false, placed() {}, close() {} }),
      choose() {},
    };
    const view = mount("Uno\n\nDue", 0, {}, slashMenuExtension(source));
    show(view, 1);
    const add = view.dom.querySelector<HTMLElement>(".cm-fub-block-add")!;
    add.dispatchEvent(new MouseEvent("click", { bubbles: true, altKey: true }));
    expect(view.state.doc.toString()).toBe("Uno\n\n/\n\nDue");
    expect(openSlashMenu(view.state)).toMatchObject({ from: 5, query: "" });
    expect(view.state.selection.main.head).toBe(6);
  });
});

describe("il menu della maniglia (gesti 7, 23, 25, 37)", () => {
  it("aprirlo non tocca il testo: il cursore resta dov'era e niente si seleziona (gesti 7)", () => {
    const view = mount("Uno\n\nDue parole", 8);
    const handles = show(view, 1);
    const spy = vi.spyOn(view, "dispatch");
    handles.openMenu(true);
    expect(spy, "nessuna transazione all'apertura").not.toHaveBeenCalled();
    spy.mockRestore();
    expect(document.querySelector("#context-menu")).not.toBeNull();
    expect(view.state.selection.main.empty).toBe(true);
    expect(view.state.selection.main.head).toBe(8);
    expect(view.state.field(blockSelection)).toBeNull();
    closeContextMenu();
    expect(view.state.selection.main.head, "chiuso, il cursore è ancora lì").toBe(8);
  });

  it("le voci agiscono sul blocco della maniglia anche senza selezionarlo", () => {
    const view = mount("Uno\n\nDue\n\nTre", 0);
    show(view, 1).openMenu(true);
    item("Elimina").click();
    expect(view.state.doc.toString()).toBe("Uno\n\nTre");
  });

  it("«Commenta» porta il cursore nel blocco e chiama il comando dei commenti (gesti 23)", () => {
    const seen: number[] = [];
    let view!: EditorView;
    const comment = vi.fn(() => () => void seen.push(view.state.selection.main.head));
    view = mount("Uno\n\n## Due titolo\n\nTre", 0, { comment });
    view.dispatch({ selection: { anchor: 0, head: 3 } });
    show(view, 1).openMenu(true);
    expect(labels()).toContain("Commenta");
    expect(item("Commenta").querySelector(".menu-hint")?.textContent).toBe("Ctrl Alt M");
    item("Commenta").click();
    // Dopo i cancelletti, senza testo scelto: il comando prende il blocco.
    expect(seen).toEqual([8]);
    expect(view.state.selection.main.empty).toBe(true);
    // Un cursore già nel blocco resta dov'è.
    view.dispatch({ selection: { anchor: 12 } });
    show(view, 1).openMenu(true);
    item("Commenta").click();
    expect(seen).toEqual([8, 12]);
  });

  it("«Commenta» non c'è dove i commenti non si possono fare, né su un blocco di codice", () => {
    const off = mount("Uno\n\nDue", 0, { comment: () => null });
    show(off, 1).openMenu(true);
    expect(labels()).not.toContain("Commenta");
    closeContextMenu();
    const code = mount("Uno\n\n```\nx\n```", 0, { comment: () => () => {} });
    show(code, 1).openMenu(true);
    expect(labels()).not.toContain("Commenta");
  });

  it("«Mostra come» di una scheda la cambia in link, come la barra della scheda (gesti 25)", () => {
    const doc = "Uno\n\n![[Conti.xlsx]]";
    const view = mount(doc, 0);
    const handles = show(view, 1);
    const entry = handles.mainItems(handles.shown!, (run) => run).find((each) => each.label === "Mostra come")!;
    const choices = entry.items as { label: string; checked?: boolean; run: () => void }[];
    expect(choices.map((each) => each.label)).toEqual(["Scheda", "Link", "Riga"]);
    expect(choices[0]!.checked, "adesso è una scheda").toBe(true);
    choices[1]!.run();
    expect(view.state.doc.toString()).not.toBe(doc);
    expect(view.state.doc.toString()).not.toContain("![[Conti.xlsx]]");
  });

  it("un paragrafo di testo non ha «Mostra come»", () => {
    const view = mount("Uno\n\nDue", 0);
    show(view, 1).openMenu(true);
    expect(labels()).not.toContain("Mostra come");
  });

  it("due blocchi scelti: il nome del blocco della maniglia, le azioni di gruppo, il link (gesti 37)", () => {
    const view = mount("Uno\n\nDue\n\nTre", 0);
    const handles = show(view, 0);
    view.dispatch(selectBlocks(view.state, view.state.field(blockModel).blocks, 0, 1));
    handles.openMenu(true);
    const menu = document.querySelector<HTMLElement>("#context-menu")!;
    expect(menu.querySelector(".menu-title")?.textContent, "come il prototipo: niente conteggio nel titolo").toBe("Testo");
    expect(menu.getAttribute("aria-label"), "il conteggio resta per il lettore di schermo").toBe("Blocco · Testo · 2 blocchi");
    expect(labels()).toEqual(["Trasforma in", "Colore", "Duplica", "Copia il link al blocco", "Elimina"]);
    // Elimina è ancora un'azione di gruppo: vanno via i due blocchi scelti.
    item("Elimina").click();
    expect(view.state.doc.toString()).toBe("Tre");
  });
});

describe("Esc: il blocco scelto, non il suo testo (gesti 38)", () => {
  it("Esc sceglie il blocco; il campo dice la selezione di blocchi", () => {
    const view = mount("Uno due\n\nTre", 2);
    expect(runScopeHandlers(view, new KeyboardEvent("keydown", { key: "Escape" }), "editor")).toBe(true);
    expect(view.state.field(blockSelection)).not.toBeNull();
    expect(view.dom.classList.contains("cm-fub-blocks-selecting") || view.dom.querySelector(".cm-fub-blocks-selecting") !== null).toBe(true);
  });
});

describe("un clic fuori dai blocchi toglie la selezione (gesti 58)", () => {
  const click = (target: Element) => {
    target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    target.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  };

  it("sulla barra in alto la selezione si toglie dopo il gesto del pulsante; nel menu resta", () => {
    const bar = document.createElement("button");
    document.body.prepend(bar);
    const view = mount("Uno due\n\nTre", 2);
    runScopeHandlers(view, new KeyboardEvent("keydown", { key: "Escape" }), "editor");
    let seen: unknown = undefined;
    bar.addEventListener("click", () => (seen = view.state.field(blockSelection)));
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    const entry = document.createElement("button");
    menu.append(entry);
    document.body.append(menu);
    click(entry);
    expect(view.state.field(blockSelection), "un clic nel menu la tiene").not.toBeNull();
    click(bar);
    expect(seen, "il pulsante agisce ancora sui blocchi scelti").not.toBeNull();
    expect(view.state.field(blockSelection)).toBeNull();
    expect(view.state.selection.main.empty).toBe(true);
    expect(view.state.selection.main.head, "il cursore in fondo al blocco").toBe(7);
  });

  it("un trascinamento cominciato nel testo e finito fuori non la toglie", () => {
    const view = mount("Uno due\n\nTre", 2);
    runScopeHandlers(view, new KeyboardEvent("keydown", { key: "Escape" }), "editor");
    view.contentDOM.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(view.state.field(blockSelection)).not.toBeNull();
  });
});

describe("«Sposta in…» col testo di nessuno in mezzo", () => {
  it("non si offre per due voci con un paragrafo fra loro; per una sola sì", () => {
    const doc = "- Genitore\n\n  - A\n\n  Testo in mezzo.\n\n  - B\n";
    const view = mount(doc, 0, { move: {} as NonNullable<BlocksOptions["move"]> });
    const blocks = view.state.field(blockModel).blocks;
    const at = (text: string) => blocks.findIndex((block) => view.state.sliceDoc(block.from, block.to).trimStart().startsWith(text));
    const offered = () => show(view, at("- A")).mainItems(view.plugin(handlesView)!.shown!, (run) => run).some((entry) => entry.label === "Sposta in…");
    expect(offered()).toBe(true);
    view.dispatch(selectBlocks(view.state, blocks, at("- A"), at("- B")));
    expect(offered()).toBe(false);
  });
});

describe("«Colore» su più blocchi scelti", () => {
  it("li colora in una modifica sola: un Annulla li riprende tutti", () => {
    const doc = "Uno\n\nDue\n\nTre";
    const view = mount(doc);
    view.dispatch(selectBlocks(view.state, view.state.field(blockModel).blocks, 0, 2));
    const handles = show(view, 0);
    const color = handles.mainItems(handles.shown!, (run) => run).find((item) => item.label === "Colore")!;
    const text = (color.items as unknown as { items: { label: string; run: () => void }[] }[])[0]!;
    text.items.find((item) => item.label === "Rosso")!.run();
    const red = (word: string) => `<span class="fub-color-red">${word}</span>`;
    expect(view.state.doc.toString()).toBe([red("Uno"), red("Due"), red("Tre")].join("\n\n"));
    undo(view);
    expect(view.state.doc.toString()).toBe(doc);
  });
});
