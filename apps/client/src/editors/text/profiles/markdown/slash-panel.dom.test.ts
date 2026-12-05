// @vitest-environment happy-dom
//
// Il menu «/» vero dentro l'editor vero, con le battute di una persona: ogni
// voce si scrive per intero lettera per lettera dopo una riga di testo, poi
// Invio subito o dopo una pausa. La voce si applica, oppure apre il suo
// passo (il riquadro, il linguaggio, la nota, la data…), che un secondo
// Invio applica; in nessun caso il «/Nome» resta nel testo e la riga resta
// vuota senza che sia successo niente (IMP-6103, IMP-6104).
import { afterEach, describe, expect, it } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { completionStatus } from "@codemirror/autocomplete";
import type { SlashPanelEvents } from "../../../core/editor-menu";
import { createTextEngine } from "../../engine";
import { dailyLink, markdownCompletions, type DateSource } from "./completions";
import { markdownGrammar } from "./grammar";
import { runSlashAction, type SlashMenuSource } from "./slash";
import { MARKDOWN_ACTIONS, markdownActionState } from "./actions";
import { slashCatalog, slashMenuEntries } from "../../../../panels/slash/entries";
import { ALL, FORMATTING, SPECS } from "../../../../panels/slash/fixture.test-data";
import { createSlashPanel, type SlashPanelDeps } from "../../../../panels/slash/panel";
import type { NoteChoice } from "../../../../panels/slash/pickers";

const today = new Date(2026, 10, 19);
const use = { recent: [], favorites: [], chord: () => null, today };
const NOTE: NoteChoice = { label: "Ricette", detail: "", target: "Ricette" };
const DATES: DateSource = { dailyPath: (iso) => `Giornaliere/${iso}`, firstDay: () => 1, today: () => today };

/// `real`: le voci disponibili come nell'app, secondo lo stato dell'editor
/// (un colore che il testo ha già non si sceglie); altrimenti tutte.
function editor(real = false) {
  const parent = document.createElement("div");
  document.body.append(parent);
  let open: HTMLElement | null = null;
  let view!: EditorView;
  const has = (id: string) => {
    const action = MARKDOWN_ACTIONS.get(id);
    return !real || !action ? ALL(id) : markdownActionState(action, view.state).enabled;
  };
  const deps: SlashPanelDeps = {
    entries: (query, place) => slashMenuEntries(SPECS, query, has, place, { ...use, hidden: [] }),
    favorite: () => false,
    toggleFavorite: () => false,
    today: () => today,
    colors: () => {
      const { colors } = slashCatalog(SPECS, has, use);
      return { text: colors.filter((each) => each.id.startsWith("markdown.color.")), fill: colors.filter((each) => each.id.startsWith("markdown.background.")) };
    },
    notes: async () => [NOTE],
    headings: async () => [],
  };
  const menu: SlashMenuSource = {
    enabled: () => true,
    panel(events) {
      const full: SlashPanelEvents = { ...events, outline: () => [], palette: () => {} };
      const made = createSlashPanel(full, deps);
      open = made.dom;
      return made;
    },
    // Come la superficie (`surface.ts`): un'azione dell'editor si esegue
    // al posto del «/query», il resto toglie soltanto la query; il giorno
    // scelto nel passo «Data» diventa il link alla giornaliera.
    choose(view, choice, from, to) {
      const iso = choice.params["date"];
      const params = choice.entry.id === "markdown.date" && typeof iso === "string" ? dailyLink(iso, DATES) : choice.params;
      if (choice.entry.action) runSlashAction(view, choice.entry.id, from, to, params, choice.below);
      else view.dispatch({ changes: { from, to }, userEvent: "input.complete" });
    },
  };
  const engine = createTextEngine(parent, {
    onChange() {},
    onSelectionChange() {},
    extensions: () => [
      markdown({ base: markdownGrammar }),
      markdownCompletions({ searchNotes: async () => [], listTags: async () => [], slash: menu }),
    ],
  });
  view = EditorView.findFromDOM(parent)!;
  const type = (text: string) => {
    for (const char of text) {
      const at = view.state.selection.main.head;
      view.dispatch({ changes: { from: at, insert: char }, selection: EditorSelection.cursor(at + 1), userEvent: "input.type" });
    }
  };
  const key = (name: string) => view.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }));
  const inStep = () => open?.classList.contains("is-step") === true && open.isConnected;
  /// La voce accesa del pannello, quella che Invio sceglie.
  const lit = () => open?.querySelector('[aria-selected="true"]')?.textContent ?? null;
  const destroy = () => {
    engine.destroy();
    parent.remove();
  };
  return { engine, view, type, key, inStep, lit, destroy };
}

afterEach(() => document.body.replaceChildren());

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Le voci che lavorano su una selezione (colori, sottolineato, link,
// commento) o fuori dal testo (l'immagine chiede un file): qui non c'è niente
// da scegliere, e la loro prova sta nei loro test.
const SELECTION_ONLY = /^markdown\.(?:color|background)\.|^markdown\.(?:underline|link|comment|image)$/;
const ENTRIES = FORMATTING.filter(([id]) => !SELECTION_ONLY.test(id));

describe("il menu «/» con le battute vere", () => {
  for (const wait of [0, 120]) {
    for (const [id, label] of ENTRIES) {
      it(`«${label}» scritta per intero dopo una riga si applica con Invio ${wait ? "dopo una pausa" : "subito"}`, async () => {
        const { engine, view, type, key, inStep, destroy } = editor();
        try {
          engine.setDoc("Riga di prova.\n");
          view.dispatch({ selection: EditorSelection.cursor(engine.getDoc().length) });
          type(`/${label}`);
          if (wait) await pause(wait);
          key("Enter");
          // Un passo aperto (riquadro, linguaggio, nota, data, diagramma…)
          // si conferma con un secondo Invio, come fa una persona.
          for (let n = 0; n < 2 && inStep(); n++) {
            await pause(10);
            key("Enter");
          }
          const doc = engine.getDoc();
          expect(doc).not.toContain(`/${label}`);
          // «Testo» su una riga vuota non ha niente da cambiare.
          if (id !== "markdown.paragraph") expect(doc).not.toBe("Riga di prova.\n");
        } finally {
          destroy();
        }
      });
    }
  }

  it("«Elenco puntato» ed «Elenco numerato» sulla riga vuota fanno l'elenco, col cursore dopo il segno", () => {
    for (const [label, mark] of [["Elenco puntato", "- "], ["Elenco numerato", "1. "], ["Punti", "- "]] as const) {
      const { engine, view, type, key, destroy } = editor();
      try {
        engine.setDoc("Riga di prova.\n");
        view.dispatch({ selection: EditorSelection.cursor(engine.getDoc().length) });
        type(`/${label}`);
        key("Enter");
        expect(engine.getDoc()).toBe(`Riga di prova.\n${mark}`);
        expect(view.state.selection.main.head).toBe(engine.getDoc().length);
        type("uova");
        expect(engine.getDoc()).toBe(`Riga di prova.\n${mark}uova`);
      } finally {
        destroy();
      }
    }
  });

  it("«Link a una nota» scrive «[[]]» col cursore dentro e apre le note, come «[[» nel prototipo", () => {
    const { engine, view, type, key, inStep, destroy } = editor();
    try {
      engine.setDoc("Vedi ");
      view.dispatch({ selection: EditorSelection.cursor(engine.getDoc().length) });
      type("/Link a una nota");
      key("Enter");
      expect(inStep()).toBe(false);
      expect(engine.getDoc()).toBe("Vedi [[]]");
      expect(view.state.selection.main.head).toBe("Vedi [[".length);
      expect(completionStatus(view.state)).not.toBeNull();
    } finally {
      destroy();
    }
  });

  it("un secondo «/Colore» dentro il testo colorato apre il menu e cambia il colore, senza annidarlo", () => {
    const { engine, view, type, key, destroy } = editor(true);
    try {
      engine.setDoc("Riga di prova.\n");
      view.dispatch({ selection: EditorSelection.cursor(engine.getDoc().length) });
      type("/Colore");
      key("Enter");
      for (const name of ["ArrowRight", "ArrowRight", "ArrowRight", "Enter"]) key(name);
      expect(engine.getDoc()).toBe('Riga di prova.\n<span class="fub-color-yellow"></span>');
      // Subito, nella coppia ancora vuota: il «/» dopo il tag apre il menu,
      // e Invio dà il primo colore, non quello che c'è già né «Predefinito».
      type("/Colore");
      key("Enter");
      key("Enter");
      expect(engine.getDoc()).toBe('Riga di prova.\n<span class="fub-color-gray"></span>');
      type("uova ");
      // Dopo un po' di testo: il colore del tag cambia, non se ne apre un altro dentro.
      type("/Colore");
      key("Enter");
      key("Enter");
      expect(engine.getDoc()).toBe('Riga di prova.\n<span class="fub-color-brown">uova </span>');
    } finally {
      destroy();
    }
  });
});

// UX-610: «tabella» scritta nel «/» e Invio. Invio sceglie la voce accesa,
// che apre il passo della griglia (3 × 3 di partenza, come il prototipo); il
// secondo Invio mette la tabella. Con la query le tessere non ci sono; senza,
// la Tabella è la quarta tessera.
describe("la tabella dal «/» con Invio (UX-610)", () => {
  const rows = (doc: string) => doc.split("\n").filter((line) => line.startsWith("|"));

  for (const query of ["tabella", "tab", "table", "Tabella"]) {
    it(`«/${query}», Invio, Invio: la tabella 3 × 3 al posto della query`, () => {
      const { engine, view, type, key, inStep, lit, destroy } = editor();
      try {
        engine.setDoc("Riga di prova.\n");
        view.dispatch({ selection: EditorSelection.cursor(engine.getDoc().length) });
        type(`/${query}`);
        expect(lit()).toContain("Tabella");
        key("Enter");
        expect(inStep()).toBe(true);
        key("Enter");
        expect(inStep()).toBe(false);
        const doc = engine.getDoc();
        expect(doc).not.toContain(`/${query}`);
        // L'intestazione, la riga dei trattini e due righe di celle.
        expect(rows(doc)).toHaveLength(4);
        expect(rows(doc)[0]!.split("|").length - 2).toBe(3);
      } finally {
        destroy();
      }
    });
  }

  it("dalle tessere in cima: tre frecce a destra accendono la Tabella, e Invio, Invio la mettono", () => {
    const { engine, view, type, key, inStep, lit, destroy } = editor();
    try {
      engine.setDoc("Riga di prova.\n");
      view.dispatch({ selection: EditorSelection.cursor(engine.getDoc().length) });
      type("/");
      for (let n = 0; n < 3; n++) key("ArrowRight");
      expect(lit()).toContain("Tabella");
      key("Enter");
      expect(inStep()).toBe(true);
      key("Enter");
      expect(rows(engine.getDoc())).toHaveLength(4);
      expect(engine.getDoc()).not.toContain("/");
    } finally {
      destroy();
    }
  });
});
