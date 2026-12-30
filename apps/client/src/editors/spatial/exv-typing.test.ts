// @vitest-environment happy-dom
//
// Il testo che si batte su un Excalidraw quando il file cambia sotto, non si
// legge più, o non lo può prendere: non si perde e non copre quello di altri.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EditorChange } from "../core/text-operation";
import { t } from "../../i18n/strings";
import { KEPT_HISTORY, pressFieldHistory } from "../../ui/field-history-test-support";
import type { RefusedText } from "../../state/document-session-contract";
import { Leaving } from "../../state/document-session-held";
import { exvParse, type ExvElement } from "./exv-scene";
import { mountExvSurface } from "./exv-surface";

vi.mock("../../ui/web-viewer", () => ({ openWebLink: vi.fn() }));
const notify = vi.hoisted(() => vi.fn());
vi.mock("../../ui/notify", async (real) => ({ ...(await real<object>()), notify }));

const PAD = 28;
const R1 = { id: "r1", type: "rectangle", x: 10, y: 20, width: 100, height: 50, backgroundColor: "#ffc9c9", version: 3 };
const T1 = { id: "t1", type: "text", x: 10, y: 200, width: 77, height: 25, text: "uno", originalText: "uno", fontSize: 20, version: 1 };
const said1 = (words: string) => ({ ...T1, text: words, originalText: words });
const file = (elements: unknown[]) =>
  `---\n\nexcalidraw-plugin: parsed\n\n---\n# Excalidraw Data\n\n%%\n## Drawing\n\`\`\`json\n${JSON.stringify({ type: "excalidraw", elements }, null, "\t")}\n\`\`\`\n%%\n`;
const elements = (text: string): ExvElement[] => {
  const f = exvParse(text);
  if (!f.ok) throw new Error("il file non si legge");
  return f.scene.elements;
};

function mount(els: unknown[] = [R1, T1]) {
  const parent = document.createElement("div");
  document.body.append(parent);
  const changes: EditorChange[] = [];
  const surface = mountExvSurface({ paneId: "p1", documentId: "Prova.excalidraw.md", formatId: "markdown", parent } as never, null, {
    edit: true,
    onChange: (change) => changes.push(change),
  });
  surface.buffer!.setDoc(file(els));
  surface.setMode("draw");
  const root = parent.querySelector<HTMLElement>(".exv")!;
  const stage = root.querySelector<HTMLElement>(".exv-stage")!;
  const ta = root.querySelector<HTMLTextAreaElement>(".exv-type")!;
  const at = (x: number, y: number) => ({ bubbles: true, cancelable: true, clientX: PAD + x, clientY: PAD + y });
  const pointer = (type: string, x: number, y: number) => stage.dispatchEvent(new PointerEvent(type, { ...at(x, y), button: 0, buttons: 1, pointerId: 1, isPrimary: true }));
  return {
    surface, root, ta, changes, pointer,
    buffer: surface.buffer!,
    words: () => elements(surface.buffer!.getDoc()).filter((e) => e.type === "text").map((e) => e.originalText),
    open: () => void stage.dispatchEvent(new MouseEvent("dblclick", at(20, 210))),
    type(value: string) {
      ta.value = value;
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    },
    esc: () => void ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })),
    said: () => root.querySelector(".svv-what")!.textContent!,
  };
}
// A questa distanza la somma esce dai numeri: riletto, il disegno sarebbe diverso.
const FAR = { ...R1, x: 1e307 };
const EXIT = t("document.held_exit", { reason: "" }).slice(2);

afterEach(() => {
  notify.mockClear();
  document.body.replaceChildren();
});

it("Ctrl+Z e Ctrl+Maiusc+Z nel testo che si batte muovono la sua pila, non il disegno", () => {
  const m = mount();
  m.open();
  m.type("uno mio");
  expect(pressFieldHistory(m.ta)).toEqual(KEPT_HISTORY);
  expect(m.ta.value).toBe("uno mio");
  m.esc();
});

describe("exv-edit: lo stesso testo cambiato altrove mentre si batte", () => {
  it("restano tutti e due, e il cursore resta fra le sue lettere", () => {
    const m = mount();
    m.open();
    m.type("uno mio");
    m.ta.setSelectionRange(7, 7);
    m.buffer.syncDoc(file([R1, said1("uno ALTRUI")]));
    expect(m.ta.value).toContain("ALTRUI");
    expect(m.ta.value).toContain("mio");
    expect(m.ta.value.slice(0, m.ta.selectionStart).endsWith("mio")).toBe(true);
    m.esc();
    expect(m.words()).toHaveLength(1);
    expect(m.words()[0]).toMatch(/^uno.*ALTRUI.*mio$/s);
  });

  it("due modifiche in posti diversi valgono entrambe", () => {
    const m = mount([R1, said1("uno due tre")]);
    m.open();
    m.type("uno due tre quattro");
    m.buffer.syncDoc(file([R1, said1("zero uno due tre")]));
    m.esc();
    expect(m.words()).toEqual(["zero uno due tre quattro"]);
  });

  it("sotto una composizione il campo non si tocca: il testo passa quando finisce", () => {
    for (const end of ["compositionend", "blur"]) {
      const m = mount();
      m.open();
      m.ta.dispatchEvent(new Event("compositionstart"));
      m.type("uno mio");
      m.buffer.syncDoc(file([R1, said1("zero uno")]));
      expect(m.ta.value).toBe("uno mio");
      m.ta.dispatchEvent(new Event(end));
      m.esc();
      expect(m.words(), end).toEqual(["zero uno mio"]);
    }
  });
});

describe("exv-edit: un testo che il file non può prendere", () => {
  const broken = (m: ReturnType<typeof mount>) => m.buffer.syncDoc("rotto");

  it("col file che non si legge più resta nel campo, si dice, ed Esc una seconda volta lo lascia", () => {
    const m = mount();
    m.open();
    m.type("uno mio");
    broken(m);
    m.esc();
    expect(m.ta.hidden).toBe(false);
    expect(m.ta.value).toBe("uno mio");
    expect(m.said()).toContain(EXIT);
    // In Modifica la barra mostra gli attrezzi al posto delle parole: si vede l'avviso, uno solo.
    expect(notify.mock.calls.map(([text]) => String(text).includes(EXIT))).toEqual([true]);
    m.esc();
    expect(m.ta.hidden).toBe(true);
    expect(m.changes).toHaveLength(0);
    expect(m.buffer.openText!()).toBeNull();
  });

  it("già detto, cambiare modalità, fermare la scrittura o chiudere non lo ripete", () => {
    const m = mount();
    m.open();
    m.type("uno mio");
    broken(m);
    m.esc();
    m.surface.setMode("read");
    m.surface.setReadOnly!(true);
    expect(m.buffer.openText!()).toBe("uno mio");
    m.surface.destroy();
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("se poi il file torna a leggersi il testo si scrive", () => {
    const m = mount();
    m.open();
    m.type("uno mio");
    broken(m);
    m.esc();
    m.buffer.syncDoc(file([R1, T1]));
    m.esc();
    expect(m.words()).toEqual(["uno mio"]);
  });

  it("un file passato al formato vecchio non butta ciò che si batte", () => {
    const m = mount();
    m.open();
    m.type("uno mio");
    m.buffer.syncDoc(file([R1, T1]).replace("# Excalidraw Data\n\n", "").replace("## Drawing", "# Drawing"));
    m.ta.blur();
    expect(m.ta.hidden).toBe(false);
    expect(m.buffer.openText!()).toBe("uno mio");
  });

  it("chi porta via la superficie riceve il testo e la ragione", async () => {
    for (const how of ["illeggibile", "rifiutato"]) {
      const m = mount(how === "rifiutato" ? [FAR] : [R1, T1]);
      if (how === "rifiutato") {
        m.root.dispatchEvent(new KeyboardEvent("keydown", { key: "a", ctrlKey: true, bubbles: true }));
        m.root.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      } else m.open();
      m.type("uno mio");
      if (how === "illeggibile") broken(m);
      expect(() => m.buffer.commitPending!(), how).toThrow();
      expect(m.buffer.openText!(), how).toBe("uno mio");
      const pending: boolean[] = [];
      m.buffer.watchPending!((on) => pending.push(on))();
      expect(pending, how).toEqual([true]);
      const told: RefusedText[] = [];
      const errors = vi.spyOn(console, "error").mockImplementation(() => {});
      const leaving = new Leaving(m.buffer, () => new Promise<void>(() => {}), (each) => told.push(each), () => {});
      await leaving.answered;
      await Promise.resolve();
      errors.mockRestore();
      expect(leaving.refused, how).toMatchObject({ text: "uno mio" });
      expect(leaving.refused!.reason, how).not.toMatch(/\.$/);
    }
  });

  it("un salvataggio rifiutato: Esc lo dice, di nuovo Esc lascia, scrivere ancora riprova", () => {
    const m = mount([FAR]);
    m.root.dispatchEvent(new KeyboardEvent("keydown", { key: "a", ctrlKey: true, bubbles: true }));
    m.root.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    m.type("lungo");
    m.esc();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(m.said()).toContain(EXIT);
    m.type("lungo e più");
    m.esc();
    expect(m.ta.hidden).toBe(false);
    m.esc();
    expect(m.ta.hidden).toBe(true);
    expect(m.changes).toHaveLength(0);
    expect(() => m.buffer.commitPending!()).not.toThrow();
  });
});

describe("exv-edit: un gesto fermato da un cambiamento altrove", () => {
  it("si dice, e la banda no", () => {
    const m = mount();
    m.pointer("pointerdown", 60, 45);
    m.pointer("pointermove", 90, 45);
    m.buffer.syncDoc(file([{ ...R1, y: 21 }, T1]));
    expect(m.said()).toBe(t("exv.drag.outside"));
    m.pointer("pointerup", 90, 45);
    expect(m.changes).toHaveLength(0);
    const b = mount();
    b.pointer("pointerdown", 400, 400);
    b.pointer("pointermove", 500, 500);
    b.buffer.syncDoc(file([{ ...R1, y: 21 }, T1]));
    expect(b.said()).not.toBe(t("exv.drag.outside"));
  });
});
