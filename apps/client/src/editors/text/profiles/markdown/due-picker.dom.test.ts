// @vitest-environment happy-dom
//
// La scadenza di un compito dal calendario (#134): il pulsante «Scadenza» del
// gruppo «Compito» della barra apre il riquadro `.dp` del prototipo, che
// scrive `📅 AAAA-MM-GG` nel file, la cambia al suo posto, la toglie, dice ciò
// che non capisce e passa al promemoria con «Aggiungi l'ora».
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown } from "@codemirror/lang-markdown";
import { markdownGrammar } from "./grammar";
import { livePreview } from "./livepreview";
import { mountMarkdownSurface } from "./surface";
import { openDuePicker } from "./due-picker";
import { dueTaskAt, writeDue } from "./task-due-write";
import { state } from "../../../../state/store";
import { commitFields, fieldsHold } from "../../../../state/open-fields";

// Mercoledì 18 novembre 2026, alle dieci.
const NOW = new Date(2026, 10, 18, 10, 0);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  for (let i = 0; i < 3 && (picker() || reminder()); i++) {
    (picker() ?? reminder())!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  }
  vi.useRealTimers();
  document.body.replaceChildren();
});

function live(doc: string, cursor = 0) {
  const parent = document.createElement("div");
  document.body.append(parent);
  return new EditorView({
    parent,
    state: EditorState.create({
      doc,
      selection: { anchor: cursor },
      extensions: [markdown({ base: markdownGrammar }), livePreview({ openWikilink() {}, searchTag() {} })],
    }),
  });
}

const picker = () => document.querySelector<HTMLElement>(".cm-fub-due-picker");
const reminder = () => document.querySelector<HTMLElement>(".cm-fub-reminder-picker");
const button = (text: string) => [...picker()!.querySelectorAll<HTMLButtonElement>("button")].find((each) => each.textContent === text);
const enter = (input: HTMLInputElement) =>
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));

describe("la scrittura della scadenza", () => {
  const stateOf = (doc: string) => EditorState.create({ doc, extensions: [markdown({ base: markdownGrammar })] });
  const written = (doc: string, date: string | null) => {
    const start = stateOf(doc);
    const task = dueTaskAt(start, 0)!;
    const spec = writeDue(start, task, date);
    return spec ? start.update(spec).state.doc.toString() : doc;
  };

  it("va in fondo al testo del compito, e una che c'è si cambia al suo posto", () => {
    expect(written("- [ ] Pane  \n", "2026-11-20")).toBe("- [ ] Pane 📅 2026-11-20\n");
    expect(written("- [ ] Pane 📅 2026-11-01 #casa\n", "2026-11-20")).toBe("- [ ] Pane 📅 2026-11-20 #casa\n");
  });

  it("`null` la toglie con lo spazio davanti; senza scadenza non scrive niente", () => {
    expect(written("- [ ] Pane 📅 2026-11-01\n", null)).toBe("- [ ] Pane\n");
    expect(written("- [ ] Pane\n", null)).toBe("- [ ] Pane\n");
  });

  it("dentro un link, un codice o un evidenziato cambia lì, e non ne nasce una seconda", () => {
    const next = (doc: string) => written(doc, "2026-11-20");
    expect(next("- [ ] Pane 📅 [[2026-11-01]] poi\n")).toBe("- [ ] Pane 📅 [[2026-11-20]] poi\n");
    expect(next("- [ ] Pane 📅 `2026-11-01`\n")).toBe("- [ ] Pane 📅 `2026-11-20`\n");
    expect(next("- [ ] Pane 📅 ==2026-11-01==\n")).toBe("- [ ] Pane 📅 ==2026-11-20==\n");
    expect(next("- [ ] ==Pane 📅 2026-11-01==\n")).toBe("- [ ] ==Pane 📅 2026-11-20==\n");
    expect(next("- [ ] Pane 📅 2026-**11**-01 poi\n")).toBe("- [ ] Pane 📅 2026-11-20 poi\n");
    // Una data che non si può riscrivere al suo posto lascia il segno, che
    // passa in fondo.
    expect(next("- [ ] Pane 📅 **2026-11**-01 poi\n")).toBe("- [ ] Pane 📅 2026-11-20 poi\n");
    expect(next("- [ ] Pane 📅 2026-**11-01 poi**\n")).toBe("- [ ] Pane 2026-**11-01 poi** 📅 2026-11-20\n");
  });

  it("«Togli la data» toglie l'elemento che porta solo la data, e lascia gli altri", () => {
    const off = (doc: string) => written(doc, null);
    expect(off("- [ ] Pane 📅 [[2026-11-01]] poi\n")).toBe("- [ ] Pane poi\n");
    expect(off("- [ ] Pane 📅 `2026-11-01`\n")).toBe("- [ ] Pane\n");
    expect(off("- [ ] Pane ==📅 2026-11-01==\n")).toBe("- [ ] Pane\n");
    expect(off("- [ ] Pane **==📅 2026-11-01==**\n")).toBe("- [ ] Pane\n");
    expect(off("- [ ] ==Pane 📅 2026-11-01==\n")).toBe("- [ ] ==Pane==\n");
    // Un link che porta altrove, o parole attorno alla data, restano.
    expect(off("- [ ] Pane 📅 [2026-11-01](https://esempio.it)\n")).toBe("- [ ] Pane [2026-11-01](https://esempio.it)\n");
    expect(off("- [ ] Pane 📅 **2026-11-01 presto**\n")).toBe("- [ ] Pane **2026-11-01 presto**\n");
  });

  it("una riga che non è un compito non ha scadenza da scrivere", () => {
    expect(dueTaskAt(stateOf("- pane\n"), 0)).toBeNull();
    expect(dueTaskAt(stateOf("pane\n"), 0)).toBeNull();
  });
});

describe("il calendario della scadenza", () => {
  it("una scelta rapida scrive `📅` nel file, e il riquadro si chiude", () => {
    const view = live("- [ ] Manda il preventivo\n", 3);
    try {
      expect(openDuePicker(view, 0, view.contentDOM)).toBe(true);
      expect(picker()!.querySelector(".cm-fub-prop-date-grid")).not.toBeNull();
      expect(button("Togli la data")!.hidden).toBe(true);
      picker()!.querySelector<HTMLButtonElement>('[data-quick="2026-11-19"]')!.click();
      expect(view.state.doc.toString()).toBe("- [ ] Manda il preventivo 📅 2026-11-19\n");
      expect(picker()).toBeNull();
    } finally {
      view.destroy();
    }
  });

  it("il giorno del mese cambia la scadenza al suo posto; «Togli la data» la toglie", () => {
    const view = live("- [ ] Pane 📅 2026-11-16 #casa\n", 3);
    try {
      openDuePicker(view, 0, view.contentDOM);
      // Il riquadro si apre sulla scadenza che c'è, scelta nel suo mese.
      expect(picker()!.querySelector<HTMLElement>('[data-day="2026-11-16"]')!.hasAttribute("data-selected")).toBe(true);
      picker()!.querySelector<HTMLButtonElement>('[data-day="2026-11-25"]')!.click();
      expect(view.state.doc.toString()).toBe("- [ ] Pane 📅 2026-11-25 #casa\n");
      openDuePicker(view, 0, view.contentDOM);
      button("Togli la data")!.click();
      expect(view.state.doc.toString()).toBe("- [ ] Pane #casa\n");
    } finally {
      view.destroy();
    }
  });

  it("le parole scritte scrivono il giorno capito; ciò che non si capisce resta e lo dice", () => {
    const doc = "- [ ] Pane 📅 2026-11-16\n";
    const view = live(doc, 3);
    try {
      openDuePicker(view, 0, view.contentDOM);
      const input = picker()!.querySelector<HTMLInputElement>(".cm-fub-prop-date-field input")!;
      input.value = "quando capita";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      expect(input.hasAttribute("aria-invalid")).toBe(true);
      enter(input);
      expect(picker()!.querySelector('[role="alert"]')!.textContent).toMatch(/quando capita/);
      expect(view.state.doc.toString()).toBe(doc);
      input.value = "venerdì";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      enter(input);
      expect(view.state.doc.toString()).toBe("- [ ] Pane 📅 2026-11-20\n");
    } finally {
      view.destroy();
    }
  });

  it("«Aggiungi l'ora» passa al promemoria sullo stesso giorno", () => {
    const view = live("- [ ] Pane 📅 2026-11-16\n", 3);
    try {
      openDuePicker(view, 0, view.contentDOM);
      button("Aggiungi l'ora")!.click();
      expect(picker()).toBeNull();
      expect(reminder()!.querySelector<HTMLElement>('[data-day="2026-11-16"]')!.hasAttribute("data-selected")).toBe(true);
      reminder()!.querySelector<HTMLButtonElement>('[data-day="2026-11-16"]')!.click();
      expect(view.state.doc.toString()).toBe("- [ ] Pane 📅 2026-11-16 ⏰ 2026-11-16 09:00\n");
    } finally {
      view.destroy();
    }
  });

  it("non si apre fuori da un compito né in sola lettura", () => {
    const view = live("pane\n");
    const parent = document.createElement("div");
    document.body.append(parent);
    const locked = new EditorView({
      parent,
      state: EditorState.create({ doc: "- [ ] Pane\n", extensions: [markdown({ base: markdownGrammar }), EditorState.readOnly.of(true)] }),
    });
    try {
      expect(openDuePicker(view, 0, view.contentDOM)).toBe(false);
      expect(openDuePicker(locked, 0, locked.contentDOM)).toBe(false);
      expect(picker()).toBeNull();
    } finally {
      view.destroy();
      locked.destroy();
    }
  });

  it("dal gruppo «Compito» della barra: l'azione apre il calendario sul compito", async () => {
    const parent = document.createElement("div");
    document.body.append(parent);
    const previous = state.currentDoc;
    state.currentDoc = "notes/current.md";
    const ed = mountMarkdownSurface({ paneId: "riquadro", documentId: "notes/current.md", parent }, {
      onChange: () => {},
      onSelectionChange: () => {},
      onOpenWikilink: () => {},
      onOpenPath: () => {},
      onSearchTag: () => {},
      completions: { searchNotes: async () => [], listTags: async () => [] },
    });
    const view = EditorView.findFromDOM(parent)!;
    try {
      ed.buffer.setDoc("- [ ] Chiama\n");
      view.dispatch({ selection: { anchor: 12 } });
      expect(ed.editorActions?.has("markdown.due")).toBe(true);
      expect(ed.editorActions?.state("markdown.due").enabled).toBe(true);
      expect(ed.editorActions?.run("markdown.due")).toBe(true);
      await vi.waitFor(() => expect(picker()).not.toBeNull());
      picker()!.querySelector<HTMLButtonElement>('[data-quick="2026-11-18"]')!.click();
      expect(ed.buffer.getDoc()).toBe("- [ ] Chiama 📅 2026-11-18\n");
    } finally {
      ed.destroy();
      parent.remove();
      state.currentDoc = previous;
    }
  });
});

describe("chi chiude Fub con una scadenza a metà", () => {
  it("si ferma e la lascia scritta nel campo; Esc la lascia", async () => {
    const view = live("- [ ] Chiama\n");
    try {
      openDuePicker(view, 0, view.contentDOM);
      expect(fieldsHold()).toBe(false);
      const input = picker()!.querySelector<HTMLInputElement>(".cm-fub-prop-date-field input")!;
      input.value = "venerdì";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      expect(await commitFields()).toEqual([{ doc: "Scadenza del compito", reason: expect.stringContaining("non è ancora confermato") }]);
      expect(input.value).toBe("venerdì");
      expect(document.activeElement).toBe(input);
      expect(view.state.doc.toString()).toBe("- [ ] Chiama\n");
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      expect(picker()).toBeNull();
      expect(fieldsHold()).toBe(false);
    } finally {
      view.destroy();
    }
  });
});
