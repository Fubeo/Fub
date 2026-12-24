// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EditorChange } from "../core/text-operation";
import { t } from "../../i18n/strings";
import { ExvHistory, replay } from "./exv-history";
import { exvParse, type ExvElement } from "./exv-scene";
import { mountExvSurface } from "./exv-surface";

vi.mock("../../ui/web-viewer", () => ({ openWebLink: vi.fn() }));

const PAD = 28;
const R1 = { id: "r1", type: "rectangle", x: 10, y: 20, width: 100, height: 50, version: 3 };
const R2 = { id: "r2", type: "rectangle", x: 300, y: 20, width: 60, height: 60, backgroundColor: "#ffc9c9", version: 1 };
const T1 = { id: "t1", type: "text", x: 10, y: 200, width: 77, height: 25, text: "Vecchio", originalText: "Vecchio", fontSize: 20, version: 1 };
const file = (elements: unknown[] = [R1, R2], over: Record<string, unknown> = {}) =>
  `---\n\nexcalidraw-plugin: parsed\n\n---\n# Excalidraw Data\n\n%%\n## Drawing\n\`\`\`json\n${JSON.stringify({ type: "excalidraw", version: 2, elements, appState: {}, files: {}, ...over }, null, "\t")}\n\`\`\`\n%%\n`;
const elements = (text: string): ExvElement[] => {
  const f = exvParse(text);
  if (!f.ok) throw new Error("il file non si legge");
  return f.scene.elements;
};
const el = (text: string, id: string) => elements(text).find((e) => e.id === id);
const ids = (text: string) => elements(text).map((e) => e.id).join(" ");

function mount(text = file()) {
  const parent = document.createElement("div");
  document.body.append(parent);
  const changes: EditorChange[] = [];
  const surface = mountExvSurface({ paneId: "p1", documentId: "Prova.excalidraw.md", formatId: "markdown", parent } as never, null, {
    edit: true,
    onChange: (change) => changes.push(change),
  });
  surface.buffer!.setDoc(text);
  surface.setMode("draw");
  const root = parent.querySelector<HTMLElement>(".exv")!;
  const stage = root.querySelector<HTMLElement>(".exv-stage")!;
  const ta = root.querySelector<HTMLTextAreaElement>(".exv-type")!;
  const now = () => surface.buffer!.getDoc();
  /** Un'altra app, o un altro riquadro, riscrive il file. */
  const outside = (els: unknown[]) => void surface.buffer!.syncDoc(file(els));
  const said = () => root.querySelector(".svv-what")!.textContent;
  const panel = (id: string): HTMLElement => {
    const host = document.createElement("div");
    document.body.append(host);
    surface.panels!.list().find((x) => x.id === `ex.${id}`)!.mount(host);
    return host.querySelector<HTMLElement>(".exv-side")!;
  };
  return { surface, root, stage, ta, changes, now, outside, said, panel };
}
const pointer = (stage: HTMLElement, type: string, x: number, y: number) =>
  stage.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, buttons: 1, pointerId: 1, isPrimary: true, clientX: PAD + x, clientY: PAD + y }));
const drag = (stage: HTMLElement, from: [number, number], to: [number, number]) => {
  pointer(stage, "pointerdown", ...from);
  pointer(stage, "pointermove", ...to);
  pointer(stage, "pointerup", ...to);
};
const dbl = (stage: HTMLElement, x: number, y: number) =>
  stage.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: PAD + x, clientY: PAD + y }));
const key = (root: HTMLElement, k: string, init: KeyboardEventInit = {}) =>
  root.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init }));
const type = (ta: HTMLTextAreaElement, value: string) => {
  ta.value = value;
  ta.dispatchEvent(new Event("input", { bubbles: true }));
};

afterEach(() => {
  document.body.replaceChildren();
});

describe("exv-history: annullare con il file cambiato altrove", () => {
  it("Ctrl Z annulla il suo passo e lascia ciò che è cambiato altrove; Ctrl Y lo rifà", () => {
    const { root, stage, now, outside } = mount();
    drag(stage, [10, 45], [40, 75]);
    const mine = elements(now());
    outside([mine[0], { ...R2, x: 500 }, { ...R2, id: "r3", x: 700 }]);
    key(root, "z", { ctrlKey: true });
    expect(ids(now())).toBe("r1 r2 r3");
    expect(el(now(), "r1")).toEqual(R1);
    expect(el(now(), "r2")).toMatchObject({ x: 500 });
    key(root, "y", { ctrlKey: true });
    expect(el(now(), "r1")).toEqual(mine[0]);
    expect(el(now(), "r2")).toMatchObject({ x: 500 });
    expect(ids(now())).toBe("r1 r2 r3");
  });

  it("se è cambiato proprio ciò che il passo toccava, non si annulla: il file resta com'è e lo si dice", () => {
    const { root, stage, changes, now, outside, said } = mount();
    drag(stage, [10, 45], [40, 75]);
    outside([{ ...R1, x: 90 }, R2]);
    const text = now();
    key(root, "z", { ctrlKey: true });
    expect(now()).toBe(text);
    expect(changes).toHaveLength(1);
    expect(said()).toContain("non si annulla più");
    // la cronologia non lo offre più
    key(root, "z", { ctrlKey: true });
    expect(now()).toBe(text);
  });

  it("la Cronologia torna indietro fin dove può, senza togliere i cambiamenti altrui", () => {
    const { stage, now, outside, panel } = mount();
    drag(stage, [10, 45], [40, 75]);
    drag(stage, [330, 50], [340, 60]);
    const mine = elements(now());
    outside([...mine, { ...R2, id: "r3", x: 700 }]);
    panel("history").querySelector<HTMLElement>('[data-exh="o"]')!.click();
    expect(elements(now())).toEqual([R1, R2, { ...R2, id: "r3", x: 700 }]);
  });

  it("i tasti vicini non fanno un passo solo se in mezzo il file è cambiato altrove", () => {
    const { root, stage, now, outside } = mount();
    drag(stage, [330, 50], [330, 50]);
    key(root, "ArrowRight");
    outside([{ ...R1, x: 90 }, elements(now())[1]]);
    key(root, "ArrowRight");
    key(root, "z", { ctrlKey: true });
    expect(el(now(), "r1")).toMatchObject({ x: 90 });
    expect(el(now(), "r2")).toMatchObject({ x: 301 });
  });

  it("in sola lettura non si annulla", () => {
    const { surface, root, stage, now } = mount();
    drag(stage, [10, 45], [40, 75]);
    const text = now();
    surface.setReadOnly!(true);
    key(root, "z", { ctrlKey: true });
    expect(now()).toBe(text);
  });

  it("replay: aggiunte, tolte, ordine e chiavi della scena", () => {
    const X = { ...R2, id: "x" };
    // Annullare un'aggiunta toglie solo quella.
    expect(ids(replay(file([R1, X, R2]), file([R1, R2]), file([R1]))!)).toBe("r1 x");
    // Rimettere un elemento tolto: torna dopo il vicino di prima.
    expect(ids(replay(file([X, R1]), file([R1]), file([R1, R2]))!)).toBe("x r1 r2");
    // Il plugin toglie dal file gli eliminati: annullare la cancellazione li rimette.
    expect(ids(replay(file([X, R1]), file([R1, { ...R2, isDeleted: true }]), file([R1, R2]))!)).toBe("x r1 r2");
    // Un ordine nuovo tiene gli elementi altrui accanto a chi li precedeva.
    expect(ids(replay(file([R1, X, R2]), file([R1, R2]), file([R2, R1]))!)).toBe("r2 r1 x");
    expect(replay(file([R2, X, R1]), file([R1, R2]), file([R2, R1]))).toBeNull();
    // Le chiavi della scena, come gli elementi.
    const grid = (n: number, els = [R1]) => file(els, { appState: { gridSize: n } });
    expect(replay(grid(2, [R1, R2]), grid(2), grid(1))).toBe(grid(1, [R1, R2]));
    expect(replay(grid(3), grid(2), grid(1))).toBeNull();
    // Un file che non si legge non si tocca.
    expect(replay("rotto", file([R1]), file([R2]))).toBeNull();
  });

  it("al passo che non si può più fare si ferma: quelli già rifatti restano, quelli dietro cadono", () => {
    const at = (x: number, y: number) => file([{ ...R1, x }, { ...R2, y }]);
    const h = new ExvHistory();
    h.record("uno", 0, at(1, 1), at(2, 1), null);
    h.record("due", 5000, at(2, 1), at(2, 2), null);
    const out = h.go(-2, at(9, 2));
    expect([out.done?.label, out.stale?.label]).toEqual(["due", "uno"]);
    expect(out.text).toBe(at(9, 1));
    expect(h.undo).toHaveLength(0);
    expect(h.redo.map((s) => s.label)).toEqual(["due"]);
    expect(h.cut).toBe(true);
  });
});

describe("exv-history: molti passi in un colpo", () => {
  const boxes = (xs: number[]) => xs.map((x, i) => ({ id: `r${i}`, type: "rectangle", x, y: 0, width: 10, height: 10 }));
  /** Una cronologia che sposta un rettangolo per passo, e il file di adesso con uno in più. */
  const moved = (n: number) => {
    const h = new ExvHistory();
    const xs = Array.from({ length: n }, () => 0);
    const at = [file(boxes(xs))];
    for (let i = 0; i < n; i++) {
      xs[i] = 50;
      at.push(file(boxes(xs)));
      h.record(`s${i}`, i * 9999, at[i]!, at[i + 1]!, null);
    }
    return { h, first: at[0]!, last: at[n]!, foreign: file([...boxes(xs), { ...R2, id: "altrui" }]) };
  };

  it("con il file cambiato altrove si scrive una volta sola, e la scena è quella dei passi uno per uno", () => {
    const { h, foreign } = moved(10);
    const one = moved(10);
    let text = one.foreign;
    for (let i = 0; i < 10; i++) text = one.h.go(-1, text).text!;
    const spy = vi.spyOn(JSON, "stringify");
    const parses = vi.spyOn(JSON, "parse");
    const all = h.go(-10, foreign);
    const [writes, reads] = [spy.mock.calls.filter(([v]) => typeof v === "object" && v !== null && "elements" in v).length, parses.mock.calls.length];
    spy.mockRestore();
    parses.mockRestore();
    expect(all.text).toBe(text);
    expect(all.stale).toBeNull();
    expect(h.redo).toHaveLength(10);
    expect(writes).toBe(1);
    // Ogni testo una volta: quello di adesso, gli undici dei passi, e ciò che chiede la scrittura.
    expect(reads).toBeLessThanOrEqual(14);
    expect(ids(h.go(10, all.text!).text!)).toContain("altrui");
  });

  it("un passo che non si può fare ferma lì, e quelli prima restano fatti", () => {
    const { h } = moved(5);
    const now = boxes([50, 50, 51, 50, 50]);
    const { text, done, stale } = h.go(-5, file(now));
    expect(stale!.label).toBe("s2");
    expect(done!.label).toBe("s3");
    expect(elements(text!).map((e) => e["x"])).toEqual([50, 50, 51, 0, 0]);
    expect(h.undo).toHaveLength(0);
    expect(h.redo.map((s) => s.label)).toEqual(["s4", "s3"]);
  });

  it("se il risultato non si può scrivere si ferma all'ultimo passo che ci riesce", () => {
    const { h, foreign } = moved(4);
    const codec = { decompress: (d: string) => atob(d), compress: (j: string) => btoa(j.includes('"x": 50,') ? j : "{}") };
    const pack = (text: string) => text.replace(/```json\n([\s\S]*?)\n```/, (_m, j: string) => `\`\`\`compressed-json\n${btoa(j)}\n\`\`\``);
    for (const step of h.undo) Object.assign(step, { a: pack(step.a), b: pack(step.b) });
    const { text, done, stale } = h.go(-4, pack(foreign), codec);
    expect(stale!.label).toBe("s0");
    expect(done!.label).toBe("s1");
    const f = exvParse(text!, codec);
    expect(f.ok && f.scene.elements.map((e) => e["x"])).toEqual([50, 0, 0, 0, R2.x]);
  });

  it("ciò che un altro ha legato a un elemento tolto resta, senza puntare a lui", () => {
    const frame = { id: "f1", type: "frame", x: 0, y: 0, width: 300, height: 200 };
    const h = new ExvHistory();
    h.record("cornice", 0, file([R1]), file([R1, frame, R2]), null);
    const arrow = { id: "a1", type: "arrow", x: 0, y: 0, points: [[0, 0], [5, 5]], startBinding: { elementId: "r2" }, endBinding: { elementId: "r1" }, frameId: null };
    const label = { ...T1, containerId: "r2" };
    const { text } = h.go(-1, file([{ ...R1, frameId: "f1", boundElements: [{ id: "a1", type: "arrow" }] }, frame, R2, arrow, label]));
    expect(ids(text!)).toBe("r1 a1 t1");
    expect(el(text!, "r1")).toMatchObject({ frameId: null, boundElements: [{ id: "a1" }] });
    expect(el(text!, "a1")).toMatchObject({ startBinding: null, endBinding: { elementId: "r1" } });
    expect(el(text!, "t1")).toMatchObject({ containerId: null });
  });
});

describe("exv-edit: il file che cambia altrove mentre si lavora", () => {
  it("a metà di un gesto: il gesto si ferma e il cambiamento altrui resta", () => {
    const { stage, changes, now, outside } = mount();
    pointer(stage, "pointerdown", 10, 45);
    pointer(stage, "pointermove", 40, 75);
    outside([R1, { ...R2, x: 500 }]);
    pointer(stage, "pointermove", 60, 95);
    pointer(stage, "pointerup", 60, 95);
    expect(changes).toHaveLength(0);
    expect(elements(now())).toEqual([R1, { ...R2, x: 500 }]);
    // e il gesto dopo funziona (la forma è scelta: sul lato a metà c'è una maniglia)
    drag(stage, [30, 20], [60, 50]);
    expect(el(now(), "r1")).toMatchObject({ x: 40, y: 50 });
  });

  it("un tratto a mano a metà continua e si scrive accanto al cambiamento altrui", () => {
    const { root, stage, changes, now, outside } = mount();
    key(root, "p");
    expect(stage.dataset.tool).toBe("freedraw");
    pointer(stage, "pointerdown", 200, 200);
    pointer(stage, "pointermove", 220, 210);
    outside([R1, { ...R2, x: 500 }]);
    pointer(stage, "pointermove", 240, 230);
    pointer(stage, "pointerup", 240, 230);
    expect(changes).toHaveLength(1);
    expect(el(now(), "r2")).toMatchObject({ x: 500 });
    expect(elements(now()).find((e) => e.type === "freedraw")!["points"]).toEqual([[0, 0], [20, 10], [40, 30]]);
  });

  it("un testo che si batte resta nel campo e si scrive nell'elemento com'è adesso", () => {
    const { stage, ta, changes, now, outside } = mount(file([R1, T1]));
    dbl(stage, 20, 210);
    type(ta, "Nuovo");
    outside([{ ...R1, x: 90 }, { ...T1, x: 50 }]);
    expect(ta.hidden).toBe(false);
    expect(ta.value).toBe("Nuovo");
    ta.blur();
    expect(changes).toHaveLength(1);
    expect(el(now(), "t1")).toMatchObject({ originalText: "Nuovo", x: 50 });
    expect(el(now(), "r1")).toMatchObject({ x: 90 });
  });

  it("un testo battuto in un elemento, o in una forma, tolti altrove non si perde", () => {
    const a = mount(file([R1, T1]));
    dbl(a.stage, 20, 210);
    type(a.ta, "Nuovo");
    a.outside([R1]);
    a.ta.blur();
    expect(elements(a.now()).filter((e) => e.type === "text")).toMatchObject([{ originalText: "Nuovo" }]);
    const b = mount();
    dbl(b.stage, 330, 50);
    type(b.ta, "dentro");
    b.outside([R1]);
    b.ta.blur();
    expect(elements(b.now()).filter((e) => e.type === "text")).toMatchObject([{ originalText: "dentro", containerId: null }]);
  });

  it("un campo aperto e non toccato segue il testo nuovo, e non lo riscrive", () => {
    const { stage, ta, changes, now, outside } = mount(file([R1, T1]));
    dbl(stage, 20, 210);
    outside([R1, { ...T1, text: "Altrove", originalText: "Altrove" }]);
    expect(ta.value).toBe("Altrove");
    ta.blur();
    expect(changes).toHaveLength(0);
    expect(el(now(), "t1")).toMatchObject({ originalText: "Altrove" });
  });
});

describe("exv-edit: un salvataggio che rovinerebbe il disegno", () => {
  // A questa distanza la somma esce dai numeri: nel file finirebbe `null`.
  const FAR = 1e307;

  it("non si scrive: il file resta com'era, il disegno torna come il file, e lo si dice", () => {
    const { root, changes, now, said, outside } = mount(file([{ ...R1, x: FAR }]));
    const text = now();
    key(root, "a", { ctrlKey: true });
    key(root, "ArrowRight");
    expect(changes).toHaveLength(0);
    expect(now()).toBe(text);
    expect(said()).toContain("Non ho salvato");
    // niente di ciò che non è stato scritto torna col passo dopo
    outside([{ ...R1, x: 0 }]);
    key(root, "ArrowRight");
    expect(el(now(), "r1")).toMatchObject({ x: 1 });
  });

  it("un testo battuto resta nel suo campo", () => {
    const { root, ta, changes, said, surface } = mount(file([{ ...R1, x: FAR }]));
    key(root, "a", { ctrlKey: true });
    key(root, "Enter");
    type(ta, "scritto a lungo");
    expect(surface.buffer!.pendingText!()).toBeNull();
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(changes).toHaveLength(0);
    expect(ta.hidden).toBe(false);
    expect(ta.value).toBe("scritto a lungo");
    expect(said()).toContain(t("exv.act.textIn", { what: "" }).split("«")[0].trim().slice(0, 5));
  });
});
