// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EditorChange } from "../core/text-operation";
import { mountExvSurface } from "./exv-surface";
import { exvParse, type ExvElement } from "./exv-scene";
import { t } from "../../i18n/strings";

vi.mock("../../ui/web-viewer", () => ({ openWebLink: vi.fn() }));

// La camera di una tela senza misura: zoom 1, l'origine a 28 px dal bordo.
const PAD = 28;
const HEAD = "---\n\nexcalidraw-plugin: parsed\n\n---\n";
const ELEMENTS = [
  // `fubCampo` è un campo che Fub non conosce: deve restare com'è.
  { id: "r1", type: "rectangle", x: 10, y: 20, width: 100, height: 50, version: 3, fubCampo: { a: 1 } },
  { id: "r2", type: "rectangle", x: 300, y: 20, width: 60, height: 60, backgroundColor: "#ffc9c9", version: 1 },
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
  const root = parent.querySelector<HTMLElement>(".exv")!;
  const stage = root.querySelector<HTMLElement>(".exv-stage")!;
  return { surface, root, stage, changes };
}

const pointer = (stage: HTMLElement, type: string, x: number, y: number, extra: PointerEventInit = {}) =>
  stage.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, buttons: 1, pointerId: 1, isPrimary: true, clientX: PAD + x, clientY: PAD + y, ...extra }));
const drag = (stage: HTMLElement, from: [number, number], to: [number, number], extra: PointerEventInit = {}) => {
  pointer(stage, "pointerdown", from[0], from[1], extra);
  pointer(stage, "pointermove", (from[0] + to[0]) / 2, (from[1] + to[1]) / 2, extra);
  pointer(stage, "pointermove", to[0], to[1], extra);
  pointer(stage, "pointerup", to[0], to[1], extra);
};
const key = (root: HTMLElement, k: string, init: KeyboardEventInit = {}) =>
  root.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init }));
const elements = (text: string): ExvElement[] => {
  const f = exvParse(text);
  if (!f.ok) throw new Error("il file non si legge");
  return f.scene.elements;
};
const el = (text: string, id: string) => elements(text).find((e) => e.id === id)!;

afterEach(() => {
  document.body.replaceChildren();
});

describe("exv-edit: la Modifica dei disegni", () => {
  it("con gli strumenti offre la Modifica", () => {
    const { surface } = mount();
    expect(surface.modes?.map((m) => m.id)).toContain("draw");
  });

  it("spostare una forma scrive un solo cambiamento e tiene i campi sconosciuti", () => {
    const { stage, changes } = mount();
    drag(stage, [10, 45], [40, 75]);
    expect(changes).toHaveLength(1);
    expect(changes[0].origin).toBe("input");
    const r1 = el(changes[0].text, "r1");
    expect([r1["x"], r1["y"]]).toEqual([40, 50]);
    expect(r1["fubCampo"]).toEqual({ a: 1 });
    expect(r1["version"]).toBe(4);
    // l'altra forma non si tocca
    expect(el(changes[0].text, "r2")["version"]).toBe(1);
  });

  it("un disegno nel formato vecchio si guarda: niente si scrive, e l'avviso dice perché", () => {
    const old = file().replace("# Excalidraw Data\n\n%%\n## Drawing", "# Text Elements\n\n%%\n# Drawing");
    const { root, stage, changes } = mount(old);
    expect(root.querySelector(".exv-cam")).not.toBeNull();
    drag(stage, [10, 45], [40, 75]);
    key(root, "Delete");
    expect(changes).toHaveLength(0);
    expect(root.textContent).toContain(t("exv.legacy"));
  });

  it("dentro una forma vuota non la prende: si prende dal bordo", () => {
    const { stage, changes } = mount();
    drag(stage, [60, 45], [90, 75]);
    expect(changes).toHaveLength(0);
  });

  it("Ctrl Z annulla il passo e Ctrl Y lo rifà, con la loro origine", () => {
    const { root, stage, changes } = mount();
    const before = file();
    drag(stage, [10, 45], [40, 75]);
    key(root, "z", { ctrlKey: true });
    expect(changes[1].origin).toBe("undo");
    expect(changes[1].text).toBe(before);
    key(root, "y", { ctrlKey: true });
    expect(changes[2].origin).toBe("redo");
    expect(changes[2].text).toBe(changes[0].text);
    expect(root.querySelector(".svv-what")!.textContent).toContain("Rifatto");
  });

  it("Esc a metà gesto rimette tutto com'era e non scrive", () => {
    const { root, stage, changes } = mount();
    pointer(stage, "pointerdown", 10, 45);
    pointer(stage, "pointermove", 60, 90);
    key(root, "Escape");
    pointer(stage, "pointerup", 60, 90);
    expect(changes).toHaveLength(0);
    // il disegno è tornato al posto di prima
    expect(root.querySelector(".exv-cam")!.innerHTML).not.toContain("translate(60");
  });

  it("in sola lettura nessun gesto scrive", () => {
    const { surface, root, stage, changes } = mount();
    surface.setReadOnly!(true);
    drag(stage, [10, 45], [40, 75]);
    key(root, "r");
    drag(stage, [200, 200], [260, 240]);
    expect(changes).toHaveLength(0);
  });

  it("il rettangolo si disegna con il suo strumento e resta scelto", () => {
    const { root, stage, changes } = mount();
    key(root, "r");
    drag(stage, [200, 200], [260, 240]);
    expect(changes).toHaveLength(1);
    const added = elements(changes[0].text).filter((e) => e.id !== "r1" && e.id !== "r2");
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ type: "rectangle", x: 200, y: 200, width: 60, height: 40 });
    expect(root.querySelectorAll(".exv-ov .svv-sel")).toHaveLength(1);
    // finita la forma, lo strumento torna alla scelta
    expect(stage.dataset.tool).toBe("select");
  });

  it("una forma troppo piccola non resta", () => {
    const { root, stage, changes } = mount();
    key(root, "r");
    drag(stage, [200, 200], [201, 230]);
    expect(changes).toHaveLength(0);
    expect(root.querySelectorAll(".exv-cam > *").length).toBe(2);
  });

  it("una freccia fra due forme si aggancia a entrambe", () => {
    const { root, stage, changes } = mount();
    key(root, "a");
    drag(stage, [105, 45], [305, 50]);
    expect(changes).toHaveLength(1);
    const arrow = elements(changes[0].text).find((e) => e.type === "arrow")!;
    expect((arrow["startBinding"] as { elementId: string }).elementId).toBe("r1");
    expect((arrow["endBinding"] as { elementId: string }).elementId).toBe("r2");
    const bound = (id: string) => (el(changes[0].text, id)["boundElements"] as Array<{ id: string }>).map((b) => b.id);
    expect(bound("r1")).toContain(arrow.id);
    expect(bound("r2")).toContain(arrow.id);
  });

  it("Canc elimina la scelta; la gomma cancella ciò che tocca", () => {
    const { root, stage, changes } = mount();
    pointer(stage, "pointerdown", 330, 50);
    pointer(stage, "pointerup", 330, 50);
    key(root, "Delete");
    expect(changes).toHaveLength(1);
    expect(el(changes[0].text, "r2").isDeleted).toBe(true);
    key(root, "e");
    drag(stage, [10, 45], [10, 50]);
    expect(changes).toHaveLength(2);
    expect(el(changes[1].text, "r1").isDeleted).toBe(true);
  });

  it("la banda sceglie ciò che contiene tutto", () => {
    const { root, stage } = mount();
    drag(stage, [0, 0], [200, 100]);
    expect(root.querySelectorAll(".exv-ov .svv-sel")).toHaveLength(1);
    drag(stage, [-5, -5], [400, 100]);
    expect(root.querySelectorAll(".exv-ov .svv-sel")).toHaveLength(2);
    expect(root.querySelector(".exv-ov .svv-box")).not.toBeNull();
  });

  it("la maniglia d'angolo stira la forma dal lato opposto", () => {
    const { root, stage, changes } = mount();
    pointer(stage, "pointerdown", 10, 45);
    pointer(stage, "pointerup", 10, 45);
    const se = root.querySelector<SVGRectElement>('.exv-ov .svv-h[data-h="se"]')!;
    expect(se).not.toBeNull();
    // l'angolo sta 4 px fuori dalla scatola: la forma arriva dove sta il puntatore, come nel simulatore
    drag(stage, [114, 74], [164, 99]);
    expect(changes).toHaveLength(1);
    const r1 = el(changes[0].text, "r1");
    expect([r1["x"], r1["y"], r1["width"], r1["height"]]).toEqual([10, 20, 154, 79]);
    expect(r1["fubCampo"]).toEqual({ a: 1 });
    key(root, "z", { ctrlKey: true });
    expect(root.querySelector(".svv-what")!.textContent).toContain("Ridimensionato");
  });

  it("lo strumento testo scrive dove si clicca; Esc lo chiude e lo tiene", () => {
    const { root, stage, changes } = mount();
    key(root, "t");
    pointer(stage, "pointerdown", 200, 220);
    const ta = root.querySelector<HTMLTextAreaElement>(".exv-type")!;
    expect(ta.hidden).toBe(false);
    expect(document.activeElement).toBe(ta);
    ta.value = "Ciao\nmondo  ";
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(ta.hidden).toBe(true);
    expect(changes).toHaveLength(1);
    const added = elements(changes[0].text).find((e) => e.type === "text")!;
    expect(added).toMatchObject({ text: "Ciao\nmondo", originalText: "Ciao\nmondo", x: 200 });
    expect(root.querySelector(".svv-what")!.textContent).toContain("Ciao");
    expect(stage.dataset.tool).toBe("select");
  });

  it("il testo che si batte si dice, sta nella bozza, e la sola lettura lo scrive prima di fermare", () => {
    const { surface, root, stage, changes } = mount();
    const held: boolean[] = [];
    surface.buffer!.watchPending!((on) => held.push(on));
    key(root, "t");
    pointer(stage, "pointerdown", 200, 220);
    const ta = root.querySelector<HTMLTextAreaElement>(".exv-type")!;
    expect(held).toEqual([]);
    ta.value = "Ciao";
    ta.dispatchEvent(new Event("input"));
    expect(held).toEqual([true]);
    // La bozza ha il testo dentro, e il disegno aperto non si tocca.
    const draft = surface.buffer!.pendingText!()!;
    expect(elements(draft).find((e) => e.type === "text")).toMatchObject({ originalText: "Ciao" });
    expect(ta.hidden).toBe(false);
    expect(changes).toHaveLength(0);
    surface.setReadOnly!(true);
    expect(changes).toHaveLength(1);
    expect(elements(changes[0].text).find((e) => e.type === "text")).toMatchObject({ originalText: "Ciao" });
    expect(held).toEqual([true, false]);
    expect(surface.buffer!.pendingText!()).toBeNull();
  });

  it("commitPending scrive il testo dentro una forma, com'era nella bozza", () => {
    const { surface, root, stage, changes } = mount();
    stage.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: PAD + 330, clientY: PAD + 50 }));
    const ta = root.querySelector<HTMLTextAreaElement>(".exv-type")!;
    ta.value = "dentro";
    ta.dispatchEvent(new Event("input"));
    const drafted = el(surface.buffer!.pendingText!()!, "r2");
    void surface.buffer!.commitPending!();
    expect(changes).toHaveLength(1);
    expect(el(changes[0].text, "r2")["boundElements"]).toEqual(drafted["boundElements"]);
    expect(elements(changes[0].text).filter((e) => e.type === "text")).toHaveLength(1);
  });

  it("un testo nuovo lasciato vuoto non scrive niente", () => {
    const { root, stage, changes } = mount();
    key(root, "t");
    pointer(stage, "pointerdown", 200, 220);
    root.querySelector<HTMLTextAreaElement>(".exv-type")!.blur();
    expect(changes).toHaveLength(0);
  });

  it("il doppio clic su una forma piena scrive dentro, a capo sulla sua larghezza", () => {
    const { root, stage, changes } = mount();
    stage.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: PAD + 330, clientY: PAD + 50 }));
    const ta = root.querySelector<HTMLTextAreaElement>(".exv-type")!;
    expect(ta.hidden).toBe(false);
    ta.value = "uno due tre quattro";
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true }));
    expect(changes).toHaveLength(1);
    const els = elements(changes[0].text);
    const inner = els.find((e) => e.type === "text")!;
    expect(inner["containerId"]).toBe("r2");
    expect(String(inner["text"])).toContain("\n");
    expect(el(changes[0].text, "r2")["boundElements"]).toEqual([{ type: "text", id: inner.id }]);
    // annullare toglie il testo e la forma torna com'era
    key(root, "z", { ctrlKey: true });
    expect(changes[1].text).toBe(file());
  });

  it("il doppio clic su un testo mette il cursore sulla lettera, anche su una riga andata a capo o girata; Invio sceglie tutto", () => {
    const words = { type: "text", fontSize: 20, version: 1 };
    const text = file([
      { id: "t1", ...words, x: 10, y: 200, width: 77, height: 25, text: "Vecchio", originalText: "Vecchio" },
      { id: "t2", ...words, x: 10, y: 300, width: 77, height: 50, text: "uno\ndue tre", originalText: "uno\ndue tre", angle: Math.PI },
    ]);
    const { root, stage } = mount(text);
    const ta = root.querySelector<HTMLTextAreaElement>(".exv-type")!;
    const open = (x: number, y: number): number[] => {
      stage.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: PAD + x, clientY: PAD + y }));
      const at = [ta.selectionStart, ta.selectionEnd];
      ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      return at;
    };
    // Senza tela ogni lettera è larga 11: a 24 px dal bordo è la seconda.
    expect(open(10 + 24, 212)).toEqual([2, 2]);
    // Girato di mezzo giro: la seconda riga sta sopra, e si legge da destra.
    expect(open(87 - 45, 312)).toEqual([8, 8]);
    expect(ta.style.transform).toContain("rotate");
    drag(stage, [15, 212], [15, 212]);
    key(root, "Enter");
    expect([ta.selectionStart, ta.selectionEnd]).toEqual([0, 7]);
  });

  it("un testo libero a larghezza fissa si scrive sulle sue righe, col cursore sulla lettera, e tiene la larghezza", () => {
    const text = file([{ id: "t1", type: "text", fontSize: 20, version: 1, autoResize: false, x: 10, y: 200, width: 90, height: 50, text: "uno due\ntre", originalText: "uno due tre" }]);
    const { root, stage, changes } = mount(text);
    const ta = root.querySelector<HTMLTextAreaElement>(".exv-type")!;
    // La seconda riga, dopo «tr»: senza tela ogni lettera è larga 11.
    stage.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: PAD + 10 + 24, clientY: PAD + 237 }));
    expect([ta.selectionStart, ta.selectionEnd]).toEqual([10, 10]);
    expect(ta.style.whiteSpace).toBe("pre-wrap");
    expect(parseFloat(ta.style.height)).toBe(54);
    expect(parseFloat(ta.style.width)).toBe(90);
    ta.value = "uno due tre quattro";
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    expect(parseFloat(ta.style.height)).toBe(79);
    ta.blur();
    expect(el(changes[0].text, "t1")).toMatchObject({ text: "uno due\ntre\nquattro", originalText: "uno due tre quattro", width: 90, height: 75, x: 10 });
  });

  it("un testo svuotato si toglie, e la tela non lo disegna mentre lo si batte", () => {
    const text = file([...ELEMENTS, { id: "t1", type: "text", x: 10, y: 200, width: 60, height: 25, text: "Vecchio", originalText: "Vecchio", fontSize: 20, version: 1 }]);
    const { root, stage, changes } = mount(text);
    stage.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: PAD + 20, clientY: PAD + 210 }));
    const ta = root.querySelector<HTMLTextAreaElement>(".exv-type")!;
    expect(ta.value).toBe("Vecchio");
    // mentre si batte, la tela non disegna il testo vecchio
    expect(root.querySelector(".exv-cam")!.innerHTML).not.toContain("Vecchio");
    ta.value = "";
    ta.blur();
    expect(changes).toHaveLength(1);
    expect(el(changes[0].text, "t1").isDeleted).toBe(true);
    key(root, "z", { ctrlKey: true });
    expect(root.querySelector(".svv-what")!.textContent).toContain("Tolto il testo");
  });

  it("Ctrl D duplica di lato, con id e chiavi d'ordine nuovi; Ctrl C e Ctrl V incollano dove si è cliccato", () => {
    const { root, stage, changes } = mount();
    drag(stage, [330, 50], [330, 50]);
    key(root, "d", { ctrlKey: true });
    expect(changes).toHaveLength(1);
    const after = elements(changes[0].text);
    expect(after).toHaveLength(3);
    const copy = after[2];
    expect(copy.id).not.toBe("r2");
    expect(copy).toMatchObject({ type: "rectangle", x: 310, y: 30, version: 2, backgroundColor: "#ffc9c9" });
    expect(String(copy["index"]) > String(after[1]["index"] ?? "")).toBe(true);
    key(root, "c", { ctrlKey: true });
    expect(root.querySelector(".svv-what")!.textContent).toContain("Copiato");
    pointer(stage, "pointerdown", 600, 400);
    pointer(stage, "pointerup", 600, 400);
    key(root, "v", { ctrlKey: true });
    const pasted = elements(changes[changes.length - 1].text).slice(-1)[0];
    expect(pasted).toMatchObject({ x: 570, y: 370, width: 60 });
  });

  it("Ctrl G raggruppa, Ctrl Maiusc G separa; Ctrl Maiusc [ porta in fondo", () => {
    const { root, stage, changes } = mount();
    key(root, "a", { ctrlKey: true });
    key(root, "g", { ctrlKey: true });
    const g = elements(changes[0].text).map((e) => e["groupIds"] as string[]);
    expect(g[0]).toHaveLength(1);
    expect(g[1]).toEqual(g[0]);
    key(root, "g", { ctrlKey: true, shiftKey: true });
    expect(elements(changes[1].text).map((e) => e["groupIds"])).toEqual([[], []]);
    key(root, "Escape");
    drag(stage, [330, 50], [330, 50]);
    key(root, "[", { ctrlKey: true, shiftKey: true, code: "BracketLeft" });
    expect(elements(changes[2].text).map((e) => e.id)).toEqual(["r2", "r1"]);
    // ancora in fondo: niente da scrivere
    key(root, "[", { ctrlKey: true, shiftKey: true, code: "BracketLeft" });
    expect(changes).toHaveLength(3);
  });

  it("frecce, Maiusc H, Ctrl Maiusc ← e il lucchetto", () => {
    const { root, stage, changes } = mount();
    drag(stage, [330, 50], [330, 50]);
    key(root, "ArrowRight", { shiftKey: true });
    expect(el(changes[0].text, "r2")).toMatchObject({ x: 305, y: 20 });
    key(root, "ArrowDown");
    // i passi vicini fanno un passo solo nella cronologia, ma il file si riscrive ogni volta
    expect(el(changes[1].text, "r2")).toMatchObject({ x: 305, y: 21 });
    key(root, "a", { ctrlKey: true });
    key(root, "ArrowLeft", { ctrlKey: true, shiftKey: true });
    expect(el(changes[2].text, "r2")).toMatchObject({ x: 10 });
    key(root, "H", { shiftKey: true });
    // capovolti attorno al centro della scelta: r1 va a destra, r2 a sinistra
    expect(el(changes[3].text, "r1")).toMatchObject({ x: 10 - 50 + 100 - 100 + 50 - 40 + 40 });
    key(root, "L", { ctrlKey: true, shiftKey: true });
    const locked = elements(changes[4].text);
    expect(locked.every((e) => e["locked"] === true)).toBe(true);
    expect(root.querySelector(".svv-what")!.textContent).toContain("bloccato");
    // chiusi: le frecce non li spostano e il clic non li prende
    drag(stage, [60, 40], [60, 40]);
    key(root, "ArrowRight");
    expect(changes).toHaveLength(5);
  });

  it("Ctrl Alt C e Ctrl Alt V copiano lo stile dove serve", () => {
    const { root, stage, changes } = mount();
    drag(stage, [330, 50], [330, 50]);
    key(root, "c", { ctrlKey: true, altKey: true, code: "KeyC" } as KeyboardEventInit);
    expect(changes).toHaveLength(0);
    drag(stage, [10, 40], [10, 40]); // r1 è vuoto: si prende dal bordo
    key(root, "v", { ctrlKey: true, altKey: true, code: "KeyV" } as KeyboardEventInit);
    expect(el(changes[0].text, "r1")).toMatchObject({ backgroundColor: "#ffc9c9" });
    // un campo che Fub non conosce resta
    expect(el(changes[0].text, "r1")["fubCampo"]).toEqual({ a: 1 });
  });

  it("il tasto destro sceglie ciò che sta sotto e apre le azioni; Invio scrive nella forma", () => {
    const { root, stage, changes } = mount();
    stage.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: PAD + 330, clientY: PAD + 50 }));
    const menu = document.querySelector<HTMLElement>("[role=menu]")!;
    expect(menu).not.toBeNull();
    const labels = [...menu.querySelectorAll("[role^=menuitem]")].map((b) => b.textContent ?? "");
    expect(labels.some((l) => l.includes("Duplica"))).toBe(true);
    expect(labels.some((l) => l.includes("Chiudi col lucchetto"))).toBe(true);
    expect(labels.slice(-1)[0]).toContain("Inquadra la scelta");
    [...menu.querySelectorAll<HTMLElement>("[role^=menuitem]")].find((b) => b.textContent?.includes("Duplica"))!.click();
    expect(elements(changes[0].text)).toHaveLength(3);
    key(root, "Escape");
    // sul vuoto: incolla, seleziona tutto, poi la camera
    stage.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: PAD + 200, clientY: PAD + 300 }));
    const empty = [...document.querySelectorAll<HTMLElement>("[role=menu]")].slice(-1)[0]!;
    const names = [...empty.querySelectorAll("[role^=menuitem]")].map((b) => b.textContent ?? "");
    expect(names[0]).toContain("Incolla");
    expect(names.some((l) => l.includes("Adatta"))).toBe(true);
    key(document.activeElement as HTMLElement ?? root, "Escape");
    drag(stage, [330, 50], [330, 50]);
    key(root, "Enter");
    const ta = root.querySelector<HTMLTextAreaElement>(".exv-type")!;
    expect(ta.hidden).toBe(false);
  });

  it("un file compresso senza decompressore non si modifica", () => {
    const COMPRESSED = `${HEAD}# Excalidraw Data\n\n%%\n## Drawing\n\`\`\`compressed-json\nN4Ig\n\`\`\`\n%%\n`;
    const { root, stage, changes } = mount(COMPRESSED);
    key(root, "r");
    drag(stage, [200, 200], [260, 240]);
    expect(changes).toHaveLength(0);
  });

  // ——— ciò che non si vede, i lucchetti, le frecce e le cornici ———
  const LOCKED = { ...ELEMENTS[1], locked: true };
  const arrow = (over: Record<string, unknown> = {}) => ({
    id: "a1", type: "arrow", x: 114, y: 45, width: 182, height: 5, points: [[0, 0], [182, 5]], version: 1,
    startBinding: { elementId: "r1", focus: 0, gap: 4 }, endBinding: { elementId: "r2", focus: 0, gap: 4 }, ...over,
  });
  const linked = () => [
    { ...ELEMENTS[0], boundElements: [{ id: "a1", type: "arrow" }] },
    { ...ELEMENTS[1], boundElements: [{ id: "a1", type: "arrow" }] },
    arrow(),
  ];
  const panel = (surface: ReturnType<typeof mount>["surface"], id: string): HTMLElement => {
    const host = document.createElement("div");
    document.body.append(host);
    surface.panels!.list().find((x) => x.id === `ex.${id}`)!.mount(host);
    return host.querySelector<HTMLElement>(".exv-side")!;
  };
  const menuItems = (stage: HTMLElement, x: number, y: number): HTMLElement[] => {
    stage.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: PAD + x, clientY: PAD + y }));
    return [...[...document.querySelectorAll<HTMLElement>("[role=menu]")].slice(-1)[0]!.querySelectorAll<HTMLElement>("[role^=menuitem]")];
  };

  it("Seleziona tutto, dai tasti e dal menu, non prende ciò che l'occhio nasconde", () => {
    const { surface, root, stage, changes } = mount();
    panel(surface, "layers").querySelector<HTMLElement>("#exl-eye-r1")!.click();
    key(root, "a", { ctrlKey: true });
    expect(root.querySelectorAll(".exv-ov .svv-sel")).toHaveLength(1);
    key(root, "Escape");
    menuItems(stage, 200, 300).find((b) => b.textContent?.includes("Seleziona tutto"))!.click();
    key(root, "Delete");
    expect(el(changes[0].text, "r1").isDeleted).toBeFalsy();
    expect(el(changes[0].text, "r2").isDeleted).toBe(true);
  });

  it("un elemento col lucchetto scelto dai Livelli non si elimina, non si taglia e non si allinea", () => {
    const { surface, root, stage, changes } = mount(file([ELEMENTS[0], LOCKED]));
    const layers = panel(surface, "layers");
    layers.querySelector<HTMLElement>('[data-exl="r2"]')!.click();
    expect(root.querySelectorAll(".exv-ov .svv-sel")).toHaveLength(1);
    key(root, "Delete");
    key(root, "x", { ctrlKey: true });
    layers.querySelector<HTMLElement>('[data-exl="r1"]')!.dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true }));
    expect(root.querySelectorAll(".exv-ov .svv-sel")).toHaveLength(2);
    key(root, "ArrowLeft", { ctrlKey: true, shiftKey: true });
    key(root, "Delete");
    expect(changes).toHaveLength(0);
    const off = menuItems(stage, 10, 45).filter((b) => /Elimina|Taglia|Allinea/.test(b.textContent ?? ""));
    expect(off).toHaveLength(3);
    for (const item of off) expect(item.matches(":disabled, [aria-disabled=true]")).toBe(true);
  });

  it("tagliando una cornice una forma col lucchetto resta col suo testo", () => {
    const frame = { id: "f1", type: "frame", x: -20, y: -20, width: 600, height: 400, version: 1 };
    const label = { id: "t9", type: "text", x: 210, y: 40, width: 40, height: 25, text: "dentro", originalText: "dentro", containerId: "r2", frameId: "f1", version: 1 };
    const { surface, root, changes } = mount(file([{ ...ELEMENTS[0], frameId: "f1" }, { ...LOCKED, frameId: "f1", boundElements: [{ id: "t9", type: "text" }] }, label, frame]));
    panel(surface, "layers").querySelector<HTMLElement>('[data-exl="f1"]')!.click();
    key(root, "x", { ctrlKey: true });
    expect(el(changes[0].text, "r1").isDeleted).toBe(true);
    expect(el(changes[0].text, "r2").isDeleted).toBeFalsy();
    expect(el(changes[0].text, "t9").isDeleted).toBeFalsy();
  });

  it("la gomma lascia un elemento col lucchetto anche se è in un gruppo", () => {
    const { root, stage, changes } = mount(file([{ ...ELEMENTS[0], groupIds: ["g"] }, { ...LOCKED, groupIds: ["g"] }]));
    key(root, "e");
    drag(stage, [10, 45], [10, 50]);
    expect(el(changes[0].text, "r1").isDeleted).toBe(true);
    expect(el(changes[0].text, "r2").isDeleted).toBeFalsy();
  });

  it("un clic sul punto di una freccia non la stacca e non scrive", () => {
    const { root, stage, changes } = mount(file(linked()));
    drag(stage, [200, 47], [200, 47]);
    expect(root.querySelectorAll(".exv-ov .exv-pt")).toHaveLength(2);
    drag(stage, [114, 45], [114, 45]);
    expect(changes).toHaveLength(0);
  });

  it("un capo trascinato sulla forma dell'altro capo non ci si aggancia", () => {
    const { stage, changes } = mount(file(linked()));
    drag(stage, [200, 47], [200, 47]);
    drag(stage, [296, 50], [60, 45]);
    const a = el(changes[0].text, "a1");
    expect(a["endBinding"]).toBeNull();
    expect((a["startBinding"] as { elementId: string }).elementId).toBe("r1");
    expect(el(changes[0].text, "r2")["boundElements"]).toEqual([]);
  });

  it("togliere una cornice libera ciò che teneva; tagliarla porta via ciò che ha copiato", () => {
    const FRAME = { id: "f1", type: "frame", x: 200, y: 0, width: 300, height: 200, name: "Cornice", version: 1 };
    const inFrame = file([ELEMENTS[0], { ...ELEMENTS[1], frameId: "f1" }, FRAME]);
    const a = mount(inFrame);
    drag(a.stage, [200, 100], [200, 100]);
    key(a.root, "Delete");
    expect(el(a.changes[0].text, "f1").isDeleted).toBe(true);
    expect(el(a.changes[0].text, "r2")).toMatchObject({ frameId: null, version: 2 });
    expect(el(a.changes[0].text, "r2").isDeleted).toBeFalsy();
    const b = mount(inFrame);
    drag(b.stage, [200, 100], [200, 100]);
    key(b.root, "x", { ctrlKey: true });
    expect(elements(b.changes[0].text).filter((e) => e.isDeleted).map((e) => e.id)).toEqual(["r2", "f1"]);
  });

  it("una freccia spostata coi tasti o dal Design si stacca dalle forme ferme, come trascinandola", () => {
    const a = mount(file(linked()));
    drag(a.stage, [200, 47], [200, 47]);
    key(a.root, "ArrowDown", { shiftKey: true });
    expect(el(a.changes[0].text, "a1")).toMatchObject({ y: 50, startBinding: null, endBinding: null });
    expect(el(a.changes[0].text, "r1")["boundElements"]).toEqual([]);
    const b = mount(file(linked()));
    drag(b.stage, [200, 47], [200, 47]);
    const input = panel(b.surface, "design").querySelector<HTMLInputElement>("#exdf-y")!;
    input.value = "80";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(el(b.changes[0].text, "a1")).toMatchObject({ y: 80, startBinding: null, endBinding: null });
    expect(el(b.changes[0].text, "r2")["boundElements"]).toEqual([]);
  });

  it("allineando una cornice e ciò che contiene con altro, il contenuto si muove una volta sola", () => {
    const { root, changes } = mount(file([
      { id: "f1", type: "frame", x: 100, y: 0, width: 100, height: 100 },
      { id: "in", type: "rectangle", x: 120, y: 20, width: 20, height: 20, frameId: "f1" },
      { id: "r1", type: "rectangle", x: 10, y: 200, width: 30, height: 30 },
    ]));
    key(root, "a", { ctrlKey: true });
    key(root, "ArrowLeft", { ctrlKey: true, shiftKey: true });
    const text = changes[changes.length - 1].text;
    expect([el(text, "f1")["x"], el(text, "in")["x"], el(text, "r1")["x"]]).toEqual([10, 30, 10]);
  });

  it("Invio su un pulsante lo preme e non scrive nella forma scelta; Canc la elimina ancora", () => {
    const { root, stage, changes } = mount();
    pointer(stage, "pointerdown", 10, 45);
    pointer(stage, "pointerup", 10, 45);
    const button = document.createElement("button");
    root.append(button);
    expect(button.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))).toBe(true);
    expect(root.querySelector<HTMLTextAreaElement>("textarea.exv-type")!.hidden).toBe(true);
    button.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
    expect(el(changes[changes.length - 1].text, "r1")["isDeleted"]).toBe(true);
  });

  it("la barra spaziatrice rilasciata fuori dal riquadro, o lasciando la finestra, non resta premuta", () => {
    const { root, stage, changes } = mount();
    key(root, " ");
    document.body.dispatchEvent(new KeyboardEvent("keyup", { key: " ", bubbles: true }));
    drag(stage, [10, 45], [40, 75]);
    expect(changes).toHaveLength(1);
    key(root, " ");
    window.dispatchEvent(new Event("blur"));
    drag(stage, [40, 75], [70, 75]);
    expect(changes).toHaveLength(2);
  });
});
