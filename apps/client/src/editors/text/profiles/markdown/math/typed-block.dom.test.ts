// @vitest-environment happy-dom
// Un blocco `$$` scritto a mano nella nota, carattere per carattere, dove la
// tastiera manda davvero i tasti: all'elemento che ha il fuoco. Se a metà la
// formula da toccare si apre e prende il fuoco, i tasti dopo diventano
// scrittura di formule (`x^{2}`, `\$`, l'Invio che apre un `aligned`) e il
// testo dell'utente cambia senza che l'abbia chiesto (IMP-719, il seguito).
// Le prove del profilo (`typed-shortcuts.dom.test.ts`) scrivono sempre nella
// nota, qualunque cosa abbia il fuoco: questa no.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import type { SettingEntry } from "../../../../../host/contract";
import { settings } from "../../../../../host/query";
import { mountMarkdownSurface, type MarkdownSurface } from "../surface";
import { MATH_READY_MS, mathReady } from "./test-drawn";

vi.mock("../../../../../host/query", () => ({ settings: vi.fn() }));

// KaTeX e il riquadro della formula già caricati, come dopo il riscaldamento:
// il riquadro, se si apre, si apre subito col fuoco.
beforeAll(mathReady, MATH_READY_MS);

// KaTeX non disegna in quirks mode, e happy-dom non dice il suo modo.
beforeEach(() => {
  Object.defineProperty(document, "compatMode", { configurable: true, value: "CSS1Compat" });
});

function toggle(key: string, value: boolean): SettingEntry {
  return {
    spec: { key, label: key, description: "", group: "Editor", scope: "machine", kind: { kind: "toggle", default: true }, program_writable: false },
    value,
    source: "machine",
  };
}

const mounted: { ed: MarkdownSurface; parent: HTMLElement }[] = [];
afterEach(() => {
  for (const note of mounted.splice(0)) {
    note.ed.destroy();
    note.parent.remove();
  }
  vi.mocked(settings).mockReset();
  document.body.replaceChildren();
  Reflect.deleteProperty(document, "compatMode");
});

/// Il tempo di un fotogramma: le decorazioni, il riquadro che si monta e il
/// fuoco che gli passa in un microtask.
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

async function note(doc: string, blocks: boolean): Promise<EditorView> {
  vi.mocked(settings).mockResolvedValue([toggle("editor.blocks", blocks), toggle("editor.vim", false)]);
  const parent = document.createElement("div");
  document.body.append(parent);
  const ed = mountMarkdownSurface({ paneId: "riquadro", documentId: "Prova formula.md", parent }, {
    onChange: () => {},
    onSelectionChange: () => {},
    onOpenWikilink: () => {},
    onOpenPath: () => {},
    onSearchTag: () => {},
    completions: { searchNotes: async () => [], listTags: async () => [] },
  });
  mounted.push({ ed, parent });
  ed.buffer.setDoc(doc);
  await settle();
  await settle();
  const view = EditorView.findFromDOM(parent)!;
  view.focus();
  view.dispatch({ selection: { anchor: doc.length } });
  await settle();
  return view;
}

/// Un tasto alla volta, all'elemento che ha il fuoco. Nel campo del riquadro
/// della formula come il navigatore: keydown, e il testo nel campo se il tasto
/// non è stato preso. Nella nota come CodeMirror: la mappa dei tasti, le
/// regole d'ingresso, poi il testo.
async function type(view: EditorView, text: string): Promise<void> {
  for (const ch of text) {
    const key = ch === "\n" ? "Enter" : ch;
    const target = document.activeElement;
    if (target instanceof HTMLTextAreaElement && target.closest(".cm-fub-mx") !== null) {
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      if (!event.defaultPrevented && key !== "Enter") {
        target.value += ch;
        target.dispatchEvent(new InputEvent("input", { data: ch, inputType: "insertText", bubbles: true }));
      }
    } else if (!runScopeHandlers(view, new KeyboardEvent("keydown", { key }), "editor")) {
      const { from, to } = view.state.selection.main;
      const insert = () => view.state.update(view.state.replaceSelection(ch), { userEvent: "input.type", scrollIntoView: true });
      if (!view.state.facet(EditorView.inputHandler).some((handler) => handler(view, from, to, ch, insert))) view.dispatch(insert());
    }
    await settle();
  }
}

const CASES: readonly { name: string; start: string; typed: string }[] = [
  { name: "in una nota nuova", start: "", typed: "$$x^2 + y^2 = r^2$$" },
  { name: "in fondo a una nota che c'è già", start: "# Specifica Checkout v1\n\nIl tasso di conversione:\n\n", typed: "$$c = \\frac{ordini}{visite}$$" },
];

for (const blocks of [false, true]) {
  describe(blocks ? "coi Blocchi" : "nella Live", () => {
    for (const { name, start, typed } of CASES) {
      it(`${name}: resta il testo scritto, e con Invio la formula si disegna`, async () => {
        const view = await note(start, blocks);
        await type(view, typed);
        // Mentre si scrive il riquadro della formula non si apre e non prende
        // il fuoco: i tasti restano nella nota.
        expect(document.querySelector(".cm-fub-mx-block")).toBeNull();
        expect(document.activeElement?.closest(".cm-fub-mx")).toBeNull();
        expect(view.hasFocus).toBe(true);
        await type(view, "\n");
        expect(view.state.doc.toString()).toBe(`${start}${typed}\n`);
        // Il cursore è uscito: la formula si disegna, come blocco.
        await vi.waitFor(() => expect(view.dom.querySelector(".katex-display")).not.toBeNull());
        expect(document.querySelector(".cm-fub-mx-block")).toBeNull();
      });
    }
  });
}
