// @vitest-environment happy-dom
//
// Il «/» nel testo su un editor vero: il pannello si apre scrivendo e riceve
// ciò che si scrive, una scelta toglie la query e si annulla in un passo, Esc
// lascia il testo, e l'editor dice di avere un elenco finché il pannello è aperto.
import { describe, expect, it } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { EditorSelection, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { undo } from "@codemirror/commands";
import type { SlashChoice, SlashMenuEntry, SlashPanel, SlashPlace } from "../../../core/editor-menu";
import { createTextEngine } from "../../engine";
import { markdownEditingExtensions } from "./commands";
import { markdownCompletions } from "./completions";
import { markdownGrammar } from "./grammar";
import { openSlashAt, openSlashMenu, openSlashTransform, runSlashAction, type SlashMenuSource, type SlashPanelCore } from "./slash";

function entry(id: string, action = true): SlashMenuEntry {
  return { id, label: id, description: "", icon: "", hint: null, section: "text", action, picker: null, params: {}, quick: false, span: null, why: null };
}

/// Un pannello finto: ricorda ciò che riceve e lascia scegliere al test.
interface FakePanel {
  events: SlashPanelCore;
  transform: boolean;
  updates: { query: string; place: SlashPlace }[];
  keys: string[];
  closed: boolean;
}

function editor(extra: Extension = []) {
  const parent = document.createElement("div");
  document.body.append(parent);
  const panels: FakePanel[] = [];
  const chosen: { id: string; transform: boolean; params: Readonly<Record<string, unknown>> }[] = [];
  const menu: SlashMenuSource = {
    enabled: () => true,
    panel(events, transform): SlashPanel {
      const fake: FakePanel = { events, transform, updates: [], keys: [], closed: false };
      panels.push(fake);
      const dom = document.createElement("div");
      dom.className = "slash-finto";
      return {
        dom,
        listId: "lista-finta",
        update: (query, place) => void fake.updates.push({ query, place }),
        key: (event) => {
          fake.keys.push(event.key);
          return event.key === "ArrowDown" || (event.ctrlKey && event.key === "/");
        },
        placed: () => {},
        close: () => {
          fake.closed = true;
        },
      };
    },
    choose(view, choice, from, to, transform) {
      chosen.push({ id: choice.entry.id, transform, params: choice.params });
      // «Trasforma» lo esegue la superficie sulla selezione (`surface.ts`).
      if (transform) return;
      if (choice.entry.action) runSlashAction(view, choice.entry.id, from, to, choice.params, choice.below);
      else view.dispatch({ changes: { from, to }, userEvent: "input.complete" });
    },
  };
  const engine = createTextEngine(parent, {
    onChange() {},
    onSelectionChange() {},
    extensions: () => [
      markdown({ base: markdownGrammar }),
      extra,
      markdownCompletions({ searchNotes: async () => [], listTags: async () => [], slash: menu }),
    ],
  });
  const view = EditorView.findFromDOM(parent)!;
  const type = (text: string) => {
    for (const char of text) {
      const at = view.state.selection.main.head;
      view.dispatch({ changes: { from: at, insert: char }, selection: EditorSelection.cursor(at + 1), userEvent: "input.type" });
    }
  };
  const panel = () => panels[panels.length - 1]!;
  const pick = (id: string, action = true, params: Readonly<Record<string, unknown>> = {}, below = false) => {
    const choice: SlashChoice = { entry: entry(id, action), params, below };
    panel().events.choose(choice);
  };
  const key = (name: string) => view.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }));
  const destroy = () => {
    engine.destroy();
    parent.remove();
  };
  return { engine, view, type, panels, panel, pick, key, chosen, destroy };
}

describe("il menu «/» nel testo", () => {
  it("il fuoco torna alla nota prima della voce: chi apre un suo campo lo tiene", () => {
    const { view, type, pick, chosen, destroy } = editor();
    try {
      const order: string[] = [];
      const focus = view.focus.bind(view);
      view.focus = () => {
        order.push(`fuoco dopo ${chosen.length} voci`);
        focus();
      };
      type("/");
      pick("formula");
      expect(chosen).toHaveLength(1);
      expect(order).toEqual(["fuoco dopo 0 voci"]);
    } finally {
      destroy();
    }
  });

  it("si apre a inizio riga, riceve ciò che si scrive, e la scelta toglie la query in un solo passo", () => {
    const { engine, view, type, panel, pick, chosen, destroy } = editor();
    try {
      engine.setDoc("Riunione\n");
      view.dispatch({ selection: EditorSelection.cursor(engine.getDoc().length) });
      type("/");
      expect(openSlashMenu(view.state)).toMatchObject({ from: 9, query: "" });
      expect(view.contentDOM.getAttribute("aria-haspopup")).toBe("listbox");
      expect(view.contentDOM.getAttribute("aria-controls")).toBe("lista-finta");
      type("tit");
      expect(panel().updates.map((each) => each.query)).toEqual(["", "t", "ti", "tit"]);
      expect(panel().updates[0]!.place).toEqual({ line: "empty", above: "paragraph", inList: false });
      pick("markdown.heading.2");
      expect(engine.getDoc()).toBe("Riunione\n## ");
      expect(chosen.map((each) => each.id)).toEqual(["markdown.heading.2"]);
      expect(openSlashMenu(view.state)).toBeNull();
      expect(panel().closed).toBe(true);
      expect(view.contentDOM.hasAttribute("aria-haspopup")).toBe(false);
      expect(view.contentDOM.hasAttribute("aria-controls")).toBe(false);
      undo(view);
      expect(engine.getDoc()).toBe("Riunione\n/tit");
    } finally {
      destroy();
    }
  });

  it("col pannello aperto Ctrl+/ è suo anche sulla tastiera italiana, dove è Ctrl+Maiusc+7", () => {
    const { engine, view, type, panel, destroy } = editor(markdownEditingExtensions());
    try {
      type("/tit");
      const press = () => {
        const event = new KeyboardEvent("keydown", { key: "/", code: "Digit7", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true });
        Object.defineProperty(event, "keyCode", { value: 55 });
        view.contentDOM.dispatchEvent(event);
      };
      press();
      expect(panel().keys).toEqual(["/"]);
      expect(engine.getDoc()).toBe("/tit");
      // Chiuso il pannello, lo stesso tasto è l'elenco numerato.
      engine.setDoc("prova");
      press();
      expect(engine.getDoc()).toBe("1. prova");
    } finally {
      destroy();
    }
  });

  it("dopo del testo il blocco nasce sotto, e la riga resta com'era", () => {
    const { engine, view, type, panel, pick, destroy } = editor();
    try {
      engine.setDoc("Comprare il pane ");
      view.dispatch({ selection: EditorSelection.cursor(engine.getDoc().length) });
      type("/att");
      expect(panel().updates[panel().updates.length - 1]!.place.line).toBe("after-text");
      pick("markdown.list.task");
      expect(engine.getDoc()).toBe("Comprare il pane\n- [ ] ");
    } finally {
      destroy();
    }
  });

  it("in una nota CRLF il blocco nato sotto ha il cursore sulla riga nuova, come in LF (#394)", () => {
    for (const nl of ["\n", "\r\n"]) {
      const { engine, view, type, pick, destroy } = editor();
      try {
        engine.setDoc(`Prima${nl}Comprare il pane `);
        view.dispatch({ selection: EditorSelection.cursor(view.state.doc.length) });
        type("/att");
        pick("markdown.list.task");
        expect(engine.getDoc()).toBe(`Prima${nl}Comprare il pane${nl}- [ ] `);
        expect(view.state.selection.main.head).toBe(view.state.doc.length);
      } finally {
        destroy();
      }
    }
  });

  it("⇧↵ mette il blocco sotto anche su una riga vuota", () => {
    const { engine, type, pick, destroy } = editor();
    try {
      engine.setDoc("");
      type("/tit");
      pick("markdown.heading.2", true, {}, true);
      expect(engine.getDoc()).toBe("\n## ");
    } finally {
      destroy();
    }
  });

  it("gli argomenti del passo arrivano all'azione: la tabella 2 × 3", () => {
    const { engine, type, pick, destroy } = editor();
    try {
      engine.setDoc("");
      type("/tab");
      pick("markdown.table", true, { rows: 2, cols: 3 });
      expect(engine.getDoc().split("\n").filter((line) => line.startsWith("|"))).toHaveLength(3);
    } finally {
      destroy();
    }
  });

  it("un comando del vault toglie la query e passa alla shell", () => {
    const { engine, type, pick, chosen, destroy } = editor();
    try {
      engine.setDoc("");
      type("/nota");
      pick("note.daily", false);
      expect(engine.getDoc()).toBe("");
      expect(chosen).toEqual([{ id: "note.daily", transform: false, params: {} }]);
    } finally {
      destroy();
    }
  });

  it("i tasti vanno al pannello finché è aperto; quelli che non prende restano all'editor", () => {
    const { engine, type, panel, key, destroy } = editor();
    try {
      engine.setDoc("");
      type("/ti");
      expect(key("ArrowDown")).toBe(false);
      expect(key("x")).toBe(true);
      expect(panel().keys).toEqual(["ArrowDown", "x"]);
    } finally {
      destroy();
    }
  });

  it("Esc lascia il testo, e scrivendo dopo non si riapre", () => {
    const { engine, view, type, panel, panels, destroy } = editor();
    try {
      engine.setDoc("");
      type("/ti");
      panel().events.dismiss();
      expect(openSlashMenu(view.state)).toBeNull();
      type("t");
      expect(openSlashMenu(view.state)).toBeNull();
      expect(panels).toHaveLength(1);
      expect(engine.getDoc()).toBe("/tit");
    } finally {
      destroy();
    }
  });

  it("dopo Esc un altro «/» riapre il pannello sul «/» lasciato, senza scrivere «//»", () => {
    const { engine, view, type, panel, panels, destroy } = editor();
    try {
      engine.setDoc("Riga prima.\n");
      view.dispatch({ selection: EditorSelection.cursor(engine.getDoc().length) });
      type("/");
      panel().events.dismiss();
      expect(openSlashMenu(view.state)).toBeNull();
      expect(engine.getDoc()).toBe("Riga prima.\n/");
      type("/");
      expect(engine.getDoc()).toBe("Riga prima.\n/");
      expect(openSlashMenu(view.state)).toMatchObject({ from: 12, query: "" });
      expect(panels).toHaveLength(2);
      // Riaperto, il pannello riceve ciò che si scrive come la prima volta.
      type("ti");
      expect(openSlashMenu(view.state)).toMatchObject({ from: 12, query: "ti" });
      // Di nuovo Esc e «/»: si riapre ancora, il testo non cresce.
      panel().events.dismiss();
      view.dispatch({ changes: { from: 13, to: 15 }, selection: EditorSelection.cursor(13), userEvent: "delete.backward" });
      type("/");
      expect(engine.getDoc()).toBe("Riga prima.\n/");
      expect(openSlashMenu(view.state)).toMatchObject({ from: 12, query: "" });
      // Col pannello aperto il secondo «/» resta testo: «//» si scrive così.
      type("/");
      expect(engine.getDoc()).toBe("Riga prima.\n//");
      expect(openSlashMenu(view.state)).toBeNull();
    } finally {
      destroy();
    }
  });

  it("dentro una parola e nel codice resta testo", () => {
    const { engine, view, type, destroy } = editor();
    try {
      engine.setDoc("e");
      view.dispatch({ selection: EditorSelection.cursor(1) });
      type("/o");
      expect(openSlashMenu(view.state)).toBeNull();
      engine.setDoc("```\ncodice \n```");
      view.dispatch({ selection: EditorSelection.cursor(11) });
      type("/t");
      expect(openSlashMenu(view.state)).toBeNull();
    } finally {
      destroy();
    }
  });

  it("il «+» della maniglia apre il pannello sul «/» che ha scritto", () => {
    const { engine, view, panels, destroy } = editor();
    try {
      engine.setDoc("Uno\n/");
      view.dispatch({ selection: EditorSelection.cursor(5) });
      expect(openSlashMenu(view.state)).toBeNull();
      expect(openSlashAt(view, 4)).toBe(true);
      expect(panels).toHaveLength(1);
      expect(openSlashMenu(view.state)).toMatchObject({ from: 4, transform: false });
    } finally {
      destroy();
    }
  });

  it("il «/» su una selezione apre «Trasforma», che agisce sulla selezione", () => {
    const { engine, view, panel, pick, chosen, destroy } = editor();
    try {
      engine.setDoc("Primo\nSecondo");
      view.dispatch({ selection: EditorSelection.range(0, 13) });
      expect(openSlashTransform(view)).toBe(true);
      expect(panel().transform).toBe(true);
      pick("markdown.list.bullet");
      expect(chosen[0]).toMatchObject({ id: "markdown.list.bullet", transform: true });
      expect(engine.getDoc()).toBe("Primo\nSecondo");
      expect(openSlashMenu(view.state)).toBeNull();
    } finally {
      destroy();
    }
  });

  it("l'altezza del pannello resta la stessa da una misura all'altra, scrivendo, cancellando e scorrendo", () => {
    // L'altezza naturale del pannello la dà il suo CSS, come nella pelle.
    const sheet = document.createElement("style");
    sheet.textContent = ".cm-tooltip.slash-finto { height: 400px; }";
    document.head.append(sheet);
    const { engine, view, type, destroy } = editor();
    try {
      // Una finestra bassa: l'area del documento va da 154 a 526 e la riga
      // del «/» sta in fondo, da 480 a 500. Sotto non c'è il minimo, sopra ci
      // sono 310 px: il pannello si apre sopra, alto 310.
      let line = 480;
      const area = () => new DOMRect(0, 154, 700, 372);
      view.scrollDOM.getBoundingClientRect = area;
      view.dom.getBoundingClientRect = area;
      view.contentDOM.getBoundingClientRect = area;
      // Lo spazio dei tooltip di CodeMirror è la finestra, che qui misura 0.
      Object.defineProperty(document.documentElement, "clientHeight", { configurable: true, value: 560 });
      Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 700 });
      view.coordsAtPos = () => ({ left: 120, right: 120, top: line, bottom: line + 20 });
      const measure = () => (view as unknown as { measure(): void }).measure();
      const panel = () => document.querySelector<HTMLElement>(".slash-finto")!;
      engine.setDoc("Riunione\n");
      view.dispatch({ selection: EditorSelection.cursor(engine.getDoc().length) });
      type("/");
      // Il pannello sta dove dice il suo `style.top` (fixed, finestra senza
      // scala), alto quanto dice il suo stile; `lift` è l'entrata o l'uscita
      // a metà, che lo trasforma senza toccare il suo stile.
      let lift = 0;
      panel().getBoundingClientRect = () => {
        const style = panel().style;
        return new DOMRect(104, (parseFloat(style.top) || 0) + lift, 620, parseFloat(style.height) || 400);
      };
      const heights: string[] = [];
      const look = () => {
        measure();
        heights.push(`${panel().style.top} ${panel().style.height}`);
      };
      look();
      look();
      look();
      // Si scrive mentre il pannello è ancora a metà dell'entrata.
      lift = -6;
      type("d");
      look();
      type("a");
      look();
      lift = 0;
      for (let i = 0; i < 2; i++) {
        const at = view.state.selection.main.head;
        view.dispatch({ changes: { from: at - 1, to: at }, userEvent: "delete.backward" });
        look();
      }
      // Sopra la riga, attaccato (480 − 8 − 310 = 162), sempre uguale.
      expect(heights).toEqual(Array(heights.length).fill("162px 310px"));
      expect(panel().classList.contains("cm-tooltip-above")).toBe(true);
      // Il documento scorre e la riga sale di 40 px: il pannello la segue e
      // si accorcia (sopra restano 270 px), due misure di fila uguali.
      line = 440;
      view.scrollDOM.dispatchEvent(new Event("scroll"));
      look();
      look();
      expect(heights.slice(-2)).toEqual(["162px 270px", "162px 270px"]);
      // La riga esce dall'area: CodeMirror nasconde il pannello, e resta
      // nascosto.
      line = 600;
      view.scrollDOM.dispatchEvent(new Event("scroll"));
      look();
      expect(panel().style.top).toBe("-10000px");
    } finally {
      destroy();
      sheet.remove();
      Reflect.deleteProperty(document.documentElement, "clientHeight");
      Reflect.deleteProperty(document.documentElement, "clientWidth");
    }
  });
});
