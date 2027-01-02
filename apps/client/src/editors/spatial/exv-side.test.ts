// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EditorChange } from "../core/text-operation";
import { mountExvSurface } from "./exv-surface";
import { exvParse, type ExvElement } from "./exv-scene";
import { icon } from "../../ui/icons";
import { exvNum, exvParse as parseField } from "./exv-side-ops";

vi.mock("../../ui/web-viewer", () => ({ openWebLink: vi.fn() }));

const HEAD = "---\n\nexcalidraw-plugin: parsed\n\n---\n";
const ELEMENTS = [
  { id: "r1", type: "rectangle", x: 10, y: 20, width: 100, height: 50, strokeColor: "#1e1e1e", opacity: 100, version: 3, fubCampo: { a: 1 } },
  { id: "r2", type: "rectangle", x: 300, y: 20, width: 60, height: 60, backgroundColor: "#ffc9c9", opacity: 100, version: 1, locked: true },
];
const file = (elements: unknown[] = ELEMENTS) =>
  `${HEAD}# Excalidraw Data\n\n%%\n## Drawing\n\`\`\`json\n${JSON.stringify({ type: "excalidraw", version: 2, elements, appState: {}, files: {} }, null, "\t")}\n\`\`\`\n%%\n`;

function mount(text = file()) {
  const parent = document.createElement("div");
  document.body.append(parent);
  const changes: EditorChange[] = [];
  const surface = mountExvSurface({ paneId: "p1", documentId: "Disegni/Prova.excalidraw.md", formatId: "markdown", parent } as never, null, {
    edit: true,
    onChange: (change) => changes.push(change),
  });
  surface.buffer!.setDoc(text);
  surface.setMode("draw");
  const stage = parent.querySelector<HTMLElement>(".exv-stage")!;
  const panel = (id: string): HTMLElement => {
    const p = surface.panels!.list().find((x) => x.id === `ex.${id}`)!;
    const host = document.createElement("div");
    document.body.append(host);
    p.mount(host);
    return host.querySelector<HTMLElement>(".exv-side")!;
  };
  return { surface, stage, changes, panel };
}

const elements = (text: string): ExvElement[] => {
  const f = exvParse(text);
  if (!f.ok) throw new Error("il file non si legge");
  return f.scene.elements;
};
const el = (text: string, id: string) => elements(text).find((e) => e.id === id)!;
const last = (changes: EditorChange[]) => changes[changes.length - 1].text;
const enter = (input: HTMLInputElement, value: string) => {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
};

afterEach(() => {
  document.body.replaceChildren();
});

describe("exv-side: Livelli, Design e Cronologia", () => {
  it("offre le tre schede, e i Livelli elencano dall'alto", () => {
    const { surface, panel } = mount();
    expect(surface.panels!.list().map((p) => p.id).sort()).toEqual(["ex.design", "ex.history", "ex.layers"]);
    const rows = [...panel("layers").querySelectorAll<HTMLElement>("[data-exl]")].map((r) => r.dataset.exl);
    expect(rows).toEqual(["r2", "r1"]);
    // ogni icona ha la sua figura, nessun segnaposto vuoto
    const missing = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>("span.ico[data-ico]")].map((e) => e.dataset.ico);
    const layers = panel("layers");
    const design = panel("design");
    layers.querySelector<HTMLElement>('[data-exl="r1"]')!.click();
    expect([...missing(layers), ...missing(design)]).toEqual([]);
    expect(surface.panels!.list().map((p) => icon(p.icon)).every(Boolean)).toBe(true);
  });

  it("l'occhio nasconde alla vista senza scrivere nel file", () => {
    const { stage, changes, panel } = mount();
    const layers = panel("layers");
    const before = stage.innerHTML;
    layers.querySelector<HTMLElement>("#exl-eye-r1")!.click();
    expect(changes).toHaveLength(0);
    expect(stage.innerHTML).not.toBe(before);
    expect(layers.querySelector<HTMLElement>('[data-exl="r1"]')!.hasAttribute("data-hid")).toBe(true);
    layers.querySelector<HTMLElement>("#exl-eye-r1")!.click();
    expect(stage.innerHTML).toBe(before);
  });

  it("il lucchetto scrive nel file e lascia i campi sconosciuti", () => {
    const { changes, panel } = mount();
    panel("layers").querySelector<HTMLElement>("#exl-lock-r1")!.click();
    expect(changes).toHaveLength(1);
    expect(el(last(changes), "r1")).toMatchObject({ locked: true, fubCampo: { a: 1 } });
  });

  it("il Design sposta, stira e cambia l'opacità della scelta", () => {
    const { changes, panel } = mount();
    const layers = panel("layers");
    const design = panel("design");
    expect(design.querySelector('[data-k="design-0"]')).not.toBeNull();
    layers.querySelector<HTMLElement>('[data-exl="r1"]')!.click();
    enter(design.querySelector<HTMLInputElement>("#exdf-x")!, "50");
    expect(el(last(changes), "r1")).toMatchObject({ x: 50, y: 20 });
    enter(design.querySelector<HTMLInputElement>("#exdf-w")!, "200");
    expect(el(last(changes), "r1")).toMatchObject({ x: 50, width: 200, height: 50 });
    // l'opacità arriva al più a 100: il più è spento
    expect(design.querySelector<HTMLButtonElement>('[data-exd="op"] [data-exd-b="1"]')!.disabled).toBe(true);
    design.querySelector<HTMLButtonElement>('[data-exd="op"] [data-exd-b="-1"]')!.click();
    expect(el(last(changes), "r1")["opacity"]).toBe(90);
    // un campo che non è un numero si segna e non scrive
    const n = changes.length;
    enter(design.querySelector<HTMLInputElement>("#exdf-y")!, "abc");
    expect(changes).toHaveLength(n);
    expect(design.querySelector('[data-exd="y"]')!.hasAttribute("data-bad")).toBe(true);
  });

  it("una forma bloccata non si sposta dal Design, e il colore salta le bloccate", () => {
    const { changes, panel } = mount();
    const layers = panel("layers");
    const design = panel("design");
    layers.querySelector<HTMLElement>('[data-exl="r2"]')!.click();
    expect(design.querySelector<HTMLInputElement>("#exdf-x")!.disabled).toBe(true);
    layers.querySelector<HTMLElement>('[data-exl="r1"]')!.dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true }));
    design.querySelector<HTMLElement>("#exd-stroke-e03131")!.click();
    expect(el(last(changes), "r1")["strokeColor"]).toBe("#e03131");
    expect(el(last(changes), "r2")["strokeColor"]).toBeUndefined();
  });

  it("un valore scritto in un campo vale per la sua scelta anche se si preme altrove sul disegno", () => {
    const { stage, changes, panel } = mount(file([ELEMENTS[0], { ...ELEMENTS[1], locked: false }]));
    panel("layers").querySelector<HTMLElement>('[data-exl="r1"]')!.click();
    const input = panel("design").querySelector<HTMLInputElement>("#exdf-x")!;
    input.focus();
    input.value = "77";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const at = { bubbles: true, button: 0, buttons: 1, pointerId: 1, isPrimary: true, clientX: 28 + 330, clientY: 28 + 50 };
    stage.dispatchEvent(new PointerEvent("pointerdown", at));
    stage.dispatchEvent(new PointerEvent("pointerup", at));
    expect(changes).toHaveLength(1);
    expect(el(last(changes), "r1")["x"]).toBe(77);
    expect(el(last(changes), "r2")["x"]).toBe(300);
  });

  it("la Cronologia torna all'origine con una scrittura sola", () => {
    const { changes, panel } = mount();
    const before = file();
    panel("layers").querySelector<HTMLElement>("#exl-lock-r1")!.click();
    const history = panel("history");
    expect(history.querySelector('[data-exh="u0"]')!.getAttribute("aria-current")).toBe("step");
    history.querySelector<HTMLElement>('[data-exh="o"]')!.click();
    expect(changes).toHaveLength(2);
    expect(last(changes)).toBe(before);
  });
});

describe("exv-side-ops: i numeri dei campi", () => {
  it("scrive con la virgola e legge unità e segni", () => {
    expect(exvNum(12.345)).toBe("12,35");
    expect(exvNum(-0.001)).toBe("0");
    expect(parseField("12,5 %")).toBe(12.5);
    expect(parseField(" -3° ")).toBe(-3);
    expect(parseField("1,2,3")).toBeNull();
  });

  it("una forma girata non si stira dal Design, come con le maniglie", () => {
    const { panel } = mount(file([{ ...ELEMENTS[0], angle: Math.PI / 2 }]));
    const design = panel("design");
    panel("layers").querySelector<HTMLElement>('[data-exl="r1"]')!.click();
    expect(["w", "h", "x", "a"].map((k) => design.querySelector<HTMLInputElement>(`#exdf-${k}`)!.disabled)).toEqual([true, true, false, false]);
  });

  it("la dimensione di un testo a larghezza fissa lo rimanda a capo e tiene la larghezza", () => {
    const { changes, panel } = mount(file([
      { id: "t1", type: "text", x: 10, y: 20, width: 100, height: 25, text: "uno due", originalText: "uno due", fontSize: 20, lineHeight: 1.25, autoResize: false },
    ]));
    const design = panel("design");
    panel("layers").querySelector<HTMLElement>('[data-exl="t1"]')!.click();
    enter(design.querySelector<HTMLInputElement>("#exdf-fs")!, "40");
    const t1 = el(last(changes), "t1");
    expect([t1["fontSize"], t1["width"], t1["text"], t1["height"]]).toEqual([40, 100, "uno\ndue", 100]);
  });

  it("il testo di una forma nascosta non si cancella con la gomma", () => {
    const { surface, stage, changes, panel } = mount(file([
      { ...ELEMENTS[0], boundElements: [{ id: "t1", type: "text" }] },
      { id: "t1", type: "text", x: 30, y: 35, width: 60, height: 20, text: "Ciao", fontSize: 16, containerId: "r1" },
    ]));
    panel("layers").querySelector<HTMLElement>("#exl-eye-r1")!.click();
    surface.setMode("draw");
    const punta = (type: string, x: number, y: number): void => {
      stage.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, buttons: 1, pointerId: 1, isPrimary: true, clientX: 28 + x, clientY: 28 + y }));
    };
    stage.closest(".exv")!.dispatchEvent(new KeyboardEvent("keydown", { key: "e", bubbles: true, cancelable: true }));
    punta("pointerdown", 40, 45);
    punta("pointermove", 60, 45);
    punta("pointermove", 80, 45);
    punta("pointerup", 80, 45);
    expect(changes).toHaveLength(0);
  });

  it("il più dello spessore «Misto» parte dalla prima forma che ha un tratto", () => {
    const { stage, changes, panel } = mount(file([
      { id: "t1", type: "text", x: 10, y: 200, width: 60, height: 20, text: "Ciao", fontSize: 16, strokeWidth: 9 },
      { ...ELEMENTS[0], strokeWidth: 2 },
      { id: "r3", type: "rectangle", x: 200, y: 20, width: 60, height: 60, strokeWidth: 4 },
    ]));
    stage.closest(".exv")!.dispatchEvent(new KeyboardEvent("keydown", { key: "a", ctrlKey: true, bubbles: true, cancelable: true }));
    panel("design").querySelector<HTMLButtonElement>('[data-exd="sw"] [data-exd-b="1"]')!.click();
    expect([el(last(changes), "r1")["strokeWidth"], el(last(changes), "r3")["strokeWidth"]]).toEqual([3, 3]);
  });

  it("il più della dimensione «Misto» parte dal primo testo, anche se la prima forma non ne ha", () => {
    const text = (id: string, x: number, fontSize: number) => ({ id, type: "text", x, y: 200, width: 60, height: 25, text: "a", originalText: "a", fontSize });
    const { changes, panel } = mount(file([ELEMENTS[0], text("t1", 10, 20), text("t2", 100, 30)]));
    const design = panel("design");
    panel("layers").querySelector<HTMLElement>('[data-exl="r1"]')!.click();
    document.querySelector<HTMLElement>(".exv")!.dispatchEvent(new KeyboardEvent("keydown", { key: "a", ctrlKey: true, bubbles: true, cancelable: true }));
    return new Promise((done) => requestAnimationFrame(done)).then(() => {
      design.querySelector<HTMLButtonElement>('[data-exd="fs"] [data-exd-b="1"]')!.click();
      const size = el(last(changes), "t1")["fontSize"];
      expect(size).toBeGreaterThan(20);
      expect(el(last(changes), "t2")["fontSize"]).toBe(size);
    });
  });
});
