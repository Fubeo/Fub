// @vitest-environment happy-dom
// Gli oggetti (T26) nel riquadro vero, col motore finto: un gesto dà un comando, e la cornice lo segue.
import { afterEach, describe, expect, it, vi, type MockInstance } from "vitest";
import type { ReadPackage } from "../../../host/contract-documents";
import { PackageSessions } from "../../../state/document-session-package";
import { RICH_PROFILE } from "../../core/component-surfaces";
import type { DxPartContext } from "../context";
import type { FakeObject } from "../engine/fake-objects";
import { createFakeDocWorker } from "../engine/fake-worker";
import { DocEngine } from "../engine/shared";
import { createDocFontRegistry, type FontFaceLike } from "../fonts/faces";
import { mount as mountInput } from "../input";
import { createFakeCanvas, fakePath } from "../paint/fake-canvas";
import { mountDocumentiSurface } from "../surface";
import { LASSO_TOOL, mount as mountObjects } from "./index";

const M = "\ufffc";
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40"></svg>';
const meta = { v: 1, format: "docx", readonly: null, missing: [], lang: "it-IT", body_only: false, size: 0 } as unknown as ReadPackage["meta"];
const floating = (x: number, y: number, more: FakeObject = {}): FakeObject => ({ x, y, wrap: "square", ...more });

async function bench(text: string, objects: FakeObject[], drawings: Record<string, string> = {}) {
  const worker = createFakeDocWorker({ objects, drawings });
  const createFace = (name: string): FontFaceLike => {
    const face: FontFaceLike = { family: name, load: async () => face };
    return face;
  };
  const sessions = new PackageSessions<DocEngine>({
    port: {
      readPackage: async () => ({ meta, bytes: new TextEncoder().encode(text), revision: "1" }),
      writePackage: async () => ({ revision: "2" }),
      saveDraft: async () => {},
      readDraftPackage: async () => null,
      discardDraft: async () => {},
      documentClosed: async () => {},
    },
    vault: () => null,
    openKey: () => "chiave",
    engine: ({ crashed }) => new DocEngine({
      port: () => worker,
      crashed,
      fonts: { twins: async () => [], registry: createDocFontRegistry({ createFace, fontSet: null, digest: async (b) => [...b].join(".") }) },
      system: async () => [],
    }),
  });
  const parent = document.createElement("div");
  document.body.append(parent);
  const notify = vi.fn();
  const askAlt = vi.fn(async (): Promise<string | null> => "Il molo");
  const editor = { svg: SVG, text: (): string => editor.svg, focus: vi.fn(), fit: vi.fn() };
  let ctx!: DxPartContext;
  let asked!: MockInstance;
  const surface = mountDocumentiSurface(RICH_PROFILE, { paneId: "pane:1", documentId: "Lettera.docx", parent }, {
    sessions,
    paintContext: () => createFakeCanvas().ctx,
    paintPath: fakePath,
    frame: (run) => {
      let live = true;
      queueMicrotask(() => live && run());
      return () => {
        live = false;
      };
    },
    observeSize: () => () => {},
    parts: [
      { name: "input", mount: mountInput },
      { name: "objects", mount: (c) => ((ctx = c), (asked = vi.spyOn(c.doc, "objects")), mountObjects(c, { notify, askAlt, rasterize: async () => "UE5H", openEditor: async () => editor })) },
    ],
  });
  const root = parent.querySelector<HTMLElement>(".dx")!;
  await vi.waitFor(() => expect(root.hasAttribute("data-loading")).toBe(false));
  // Il foglio finto: la carta è larga 595 punti.
  const stage = root.querySelector<HTMLElement>(".dx-stage")!;
  const u = ctx.pane.view().u;
  Object.defineProperty(stage, "clientWidth", { value: 595 * u });
  const cmd = vi.spyOn(ctx.doc, "cmd");
  const fire = (type: string, x: number, y: number, init: PointerEventInit = {}, target: Element = stage) =>
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", button: 0, clientX: x * u, clientY: y * u, ...init }));
  const gesture = (from: readonly [number, number], to: readonly [number, number], init: PointerEventInit = {}, target?: Element) => {
    fire("pointerdown", ...from, init, target);
    fire("pointermove", ...to, { ...init, buttons: 1 });
    fire("pointerup", ...to, init);
  };
  const click = (x: number, y: number, init: PointerEventInit = {}) => {
    const taken = !fire("pointerdown", x, y, init);
    fire("pointerup", x, y, init);
    return taken;
  };
  const key = (name: string, init: KeyboardEventInit = {}) => ctx.layers.ime.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init }));
  // Il passaggio del puntatore chiede gli oggetti della pagina.
  fire("pointermove", 1, 1);
  await vi.waitFor(() => {
    fire("pointermove", 1, 1);
    expect(asked).toHaveBeenCalled();
  });
  await new Promise((r) => setTimeout(r, 5));
  const calls = () => cmd.mock.calls.map(([name, params]) => [name, params]);
  const chosen = () => (ctx.state.get().selectedObject === null ? 0 : 1 + ctx.pane.also().length);
  return { surface, root, stage, ctx, cmd, calls, notify, askAlt, editor, fire, gesture, click, key, chosen, frame: () => root.querySelector<HTMLElement>(".dx-frame"), several: () => root.querySelector<HTMLElement>(".dx-lsel") };
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("gli oggetti nel documento nuovo", () => {
  it("un clic sceglie, con la cornice; Esc lascia e il cursore resta dopo", async () => {
    const b = await bench(`Cara ${M} Anna`, [floating(200, 300)]);
    expect(b.click(220, 320)).toBe(true);
    expect(b.frame()?.dataset.k).toBe("img");
    expect(b.frame()?.querySelectorAll("i")).toHaveLength(8);
    expect(b.ctx.pane.selection()?.anchor.off).toBe(5);
    b.key("Escape");
    expect(b.frame()).toBeNull();
    expect(b.chosen()).toBe(0);
    const { anchor, focus } = b.ctx.pane.selection()!;
    expect(anchor).toEqual(focus);
  });

  it("in una casella stretta un clic la prende, il doppio ci scrive", async () => {
    const b = await bench(`Cara ${M} Anna`, [floating(200, 300, { w: 120, h: 14, kind: "text", textBox: true })]);
    expect(b.click(220, 307)).toBe(true);
    expect(b.chosen()).toBe(1);
    const asked = vi.spyOn(b.ctx.doc, "hit");
    b.click(220, 307);
    await vi.waitFor(() => expect(asked).toHaveBeenCalled());
    await vi.waitFor(() => expect(b.chosen()).toBe(0));
  });

  it("il puntatore fermo su un oggetto diventa la mano quando il motore risponde, anche se intanto il documento è cambiato", async () => {
    const b = await bench(`Cara ${M} Anna`, [floating(200, 300)]);
    const hand = () => b.stage.dataset.cur;
    vi.mocked(b.ctx.doc.objects).mockRestore();
    const real = b.ctx.doc.objects.bind(b.ctx.doc);
    let answer!: () => void;
    let late: Promise<void> | null = new Promise((resolve) => (answer = resolve));
    vi.spyOn(b.ctx.doc, "objects").mockImplementation(async (q) => {
      const reply = await real(q);
      await late;
      return reply;
    });
    // Un cambio: ciò che si sapeva della pagina non vale più, e il motore tarda a dire com'è adesso.
    await b.ctx.doc.cmd("text.insert", { text: "a" });
    b.fire("pointermove", 220, 320);
    // Un altro cambio mentre sta ancora rispondendo: quella risposta non basta. Passa anche il giro che
    // richiede le pagine ferme, che la trova già in attesa.
    await b.ctx.doc.cmd("text.insert", { text: "b" });
    await new Promise((r) => setTimeout(r, 350));
    b.stage.dataset.cur = "text";
    late = null;
    answer();
    await vi.waitFor(() => expect(hand()).toBe("move"));
  });

  it("fuori dagli oggetti il clic resta del testo, e lascia la scelta", async () => {
    const b = await bench(`Cara ${M} Anna`, [floating(200, 300)]);
    b.click(220, 320);
    b.click(80, 80);
    await vi.waitFor(() => expect(b.frame()).toBeNull());
  });

  it("trascinato dà un solo spostamento; sotto la soglia è un clic", async () => {
    const b = await bench(`Cara ${M} Anna`, [floating(200, 300)]);
    b.gesture([220, 320], [221, 320]);
    expect(b.calls()).toEqual([]);
    b.gesture([220, 320], [250, 340]);
    expect(b.calls()).toEqual([["arrange.bounds", { page: 0, x: 230, y: 320 }]]);
    await vi.waitFor(() => expect(b.frame()?.style.getPropertyValue("--x")).toBe("230.00"));
  });

  it("Esc durante il trascinamento lo annulla", async () => {
    const b = await bench(`Cara ${M} Anna`, [floating(200, 300)]);
    b.fire("pointerdown", 220, 320);
    b.fire("pointermove", 260, 340, { buttons: 1 });
    expect(b.root.hasAttribute("data-drag")).toBe(true);
    b.key("Escape");
    b.fire("pointerup", 260, 340);
    expect(b.calls()).toEqual([]);
    expect(b.root.hasAttribute("data-drag")).toBe(false);
    expect(b.frame()?.style.getPropertyValue("--x")).toBe("200.00");
  });

  it("una maniglia cambia la misura; nella riga l'oggetto non si sposta con la mano", async () => {
    const b = await bench(`Cara ${M} Anna`, [{}]);
    b.gesture([110, 90], [160, 120]);
    expect(b.chosen()).toBe(1);
    expect(b.calls()).toEqual([]);
    b.gesture([162, 115], [192, 135], {}, b.frame()!.querySelector('[data-h="se"]')!);
    expect(b.calls()).toEqual([["arrange.bounds", { width: 90, height: 60 }]]);
  });

  it("le frecce spostano, ravvicinate in un passo solo; nella riga restano del testo", async () => {
    const b = await bench(`Cara ${M} Anna`, [floating(200, 300)]);
    b.click(220, 320);
    b.key("ArrowRight");
    b.key("ArrowDown", { shiftKey: true });
    expect(b.cmd.mock.calls.filter(([name]) => name.startsWith("arrange"))).toMatchObject([
      ["arrange.nudge", { dx: 1, dy: 0 }, { join: false }],
      ["arrange.nudge", { dx: 0, dy: 10 }, { join: true }],
    ]);
    const inline = await bench(`Cara ${M} Anna`, [{}]);
    inline.click(120, 90);
    inline.key("ArrowRight");
    expect(inline.calls().filter(([name]) => String(name).startsWith("arrange"))).toEqual([]);
  });

  it("Canc toglie; una lettera va dopo l'oggetto e non al suo posto", async () => {
    const b = await bench(`Cara ${M} Anna`, [floating(200, 300)]);
    b.click(220, 320);
    b.ctx.layers.ime.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data: "x", bubbles: true, cancelable: true }));
    expect(b.chosen()).toBe(0);
    const { anchor, focus } = b.ctx.pane.selection()!;
    expect(anchor.off).toBe(focus.off);
    expect(anchor.off).toBeGreaterThan(5);
    await new Promise((r) => setTimeout(r, 10));
    b.fire("pointermove", 220, 320);
    await new Promise((r) => setTimeout(r, 10));
    b.cmd.mockClear();
    b.click(220, 320);
    b.key("Delete");
    expect(b.calls()).toEqual([["text.delete", {}]]);
    await vi.waitFor(() => expect(b.frame()).toBeNull());
  });

  it("i tasti premuti sui comandi del vassoio restano dei comandi, con un oggetto scelto", async () => {
    const b = await bench(`Ecco ${M} qui`, [floating(60, 20)]);
    b.click(80, 40);
    expect(b.chosen()).toBe(1);
    const command = document.createElement("button");
    b.ctx.layers.root.append(command);
    for (const name of ["Enter", "Delete", "ArrowRight", "Tab"]) {
      const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true });
      command.dispatchEvent(event);
      expect(event.defaultPrevented, name).toBe(false);
    }
    expect(b.chosen()).toBe(1);
    expect(b.calls()).toEqual([]);
  });

  it("Maiusc sceglie più oggetti: una cornice sola, si muovono e si tolgono insieme", async () => {
    const b = await bench(`${M} Cara ${M} Anna`, [floating(100, 300), floating(300, 300)]);
    b.click(120, 320);
    b.click(320, 320, { shiftKey: true });
    expect(b.chosen()).toBe(2);
    expect(b.frame()).toBeNull();
    expect(b.several()).not.toBeNull();
    b.gesture([200, 320], [210, 330], {}, b.several()!);
    expect(b.calls()).toEqual([["arrange.nudge", { dx: 10, dy: 10 }]]);
    await new Promise((r) => setTimeout(r, 20));
    expect(b.chosen()).toBe(2);
    b.cmd.mockClear();
    b.key("Delete");
    expect(b.cmd.mock.calls.map(([name, , extra]) => [name, extra?.join ?? false])).toEqual([["text.delete", false], ["text.delete", true]]);
    expect(new TextDecoder().decode((await b.ctx.doc.state([]), await b.ctx.file.bytes()))).toBe(" Cara  Anna");
    await vi.waitFor(() => expect(b.chosen()).toBe(0));
  });

  it("il lazo sceglie ciò che gira, poi l'attrezzo si posa; Esc lo posa senza lasciare la scelta", async () => {
    const b = await bench(`${M} Cara ${M} Anna`, [floating(100, 300), floating(300, 300)]);
    b.ctx.state.set({ tool: LASSO_TOOL });
    expect(b.root.dataset.tool).toBe(LASSO_TOOL);
    b.fire("pointerdown", 90, 290);
    for (const [x, y] of [[380, 290], [380, 360], [90, 360]] as const) b.fire("pointermove", x, y, { buttons: 1 });
    expect(b.root.querySelector(".dx-lasso .ink-loop")?.getAttribute("d")).toBe("M90.00 290.00L380.00 290.00L380.00 360.00L90.00 360.00Z");
    b.fire("pointerup", 90, 360);
    expect(b.root.querySelector(".dx-lasso")).toBeNull();
    expect(b.root.hasAttribute("data-tool")).toBe(false);
    await vi.waitFor(() => expect(b.chosen()).toBe(2));
    b.ctx.state.set({ tool: LASSO_TOOL });
    b.key("Escape");
    expect(b.ctx.state.get().tool).toBeNull();
    expect(b.chosen()).toBe(2);
  });

  it("in Lettura non si sceglie, e chi era scelto si lascia", async () => {
    const b = await bench(`Cara ${M} Anna`, [floating(200, 300)]);
    b.click(220, 320);
    b.ctx.state.set({ mode: "lettura" });
    expect(b.frame()).toBeNull();
    b.click(220, 320);
    expect(b.chosen()).toBe(0);
  });

  it("in sola lettura si sceglie ma non si cambia, e la maniglia lo dice", async () => {
    const b = await bench(`Cara ${M} Anna`, [floating(200, 300)]);
    b.ctx.state.set({ readonly: true });
    b.click(220, 320);
    b.gesture([260, 340], [290, 360], {}, b.frame()!.querySelector('[data-h="se"]')!);
    b.gesture([220, 320], [250, 340]);
    b.key("Delete");
    expect(b.calls()).toEqual([]);
    expect(b.notify).toHaveBeenCalledWith("Il documento è in sola lettura: l'oggetto resta com'è.");
  });

  it("il menu dice che oggetto è e tiene il testo intorno; fuori dall'oggetto tace", async () => {
    const b = await bench(`Cara ${M} Anna`, [floating(200, 300, { alt: "Il porto" })]);
    const u = b.ctx.pane.view().u;
    expect(b.click(220, 320, { button: 2 })).toBe(true);
    const menu = b.surface.contextMenu!({ x: 220 * u, y: 320 * u } as never)!;
    expect(menu.target).toMatchObject({ kind: "image", name: "Il porto" });
    const items = menu.context!.filter((e): e is Extract<typeof e, { id: string }> => typeof e === "object" && "id" in e);
    expect(items.map((e) => e.id).slice(0, 7)).toEqual(["object.wrap", "object.rotate", "object.alt", "object.forward", "object.backward", "object.remove", "object.several"]);
    const wraps = items[0]!.items as unknown as { id: string; checked?: boolean; run(): void }[];
    expect(wraps.filter((e) => e.checked).map((e) => e.id)).toEqual(["object.wrap.square"]);
    wraps[4]!.run();
    items[2]!.run!();
    await vi.waitFor(() => expect(b.calls()).toEqual([["arrange.wrap", { wrap: "behindText" }], ["object.altText", { text: "Il molo" }]]));
    expect(b.surface.contextMenu!({ x: 80 * u, y: 500 * u } as never)?.context?.some((e) => "id" in (e as object) && (e as { id: string }).id.startsWith("object."))).not.toBe(true);
  });

  it("il vassoio dice che oggetto è scelto; i suoi comandi chiedono il testo alternativo e tolgono", async () => {
    const b = await bench(`Cara ${M} Anna`, [floating(200, 300, { alt: "Il porto" })]);
    b.ctx.bus.emit("object:alt");
    expect(b.calls()).toEqual([]);
    b.click(220, 320);
    expect(b.ctx.state.get().chosen).toEqual({ kind: "image", wrap: "square", drawing: false, count: 1 });
    b.cmd.mockClear();
    b.ctx.bus.emit("object:alt");
    await vi.waitFor(() => expect(b.calls()).toEqual([["object.altText", { text: "Il molo" }]]));
    b.cmd.mockClear();
    b.ctx.bus.emit("object:remove");
    await vi.waitFor(() => expect(b.calls()).toEqual([["text.delete", {}]]));
    await vi.waitFor(() => expect(b.ctx.state.get().chosen).toBeNull());
  });

  it("con più oggetti scelti il testo alternativo e «Modifica» del vassoio lo dicono, e non prendono il primo", async () => {
    const b = await bench(`${M} Cara ${M} Anna`, [floating(100, 300, { svg: "0" }), floating(300, 300)]);
    b.click(120, 320);
    const id = b.ctx.state.get().selectedObject!;
    b.click(320, 320, { shiftKey: true });
    expect(b.chosen()).toBe(2);
    b.cmd.mockClear();
    b.ctx.bus.emit("object:alt");
    b.ctx.bus.emit("drawing:open", { id });
    await new Promise((r) => setTimeout(r, 5));
    expect(b.askAlt).not.toHaveBeenCalled();
    expect(b.editor.focus).not.toHaveBeenCalled();
    expect(b.calls()).toEqual([]);
    expect(b.notify.mock.calls).toEqual(Array(2).fill(["Questa voce vale per un oggetto alla volta: scegline uno solo."]));
  });

  it("una formula si sceglie da sola, senza maniglie, e si può solo togliere", async () => {
    const b = await bench(`Cara ${M} Anna`, [{ kind: "equation", movable: false, resizable: false }]);
    b.click(120, 90);
    expect(b.frame()?.dataset.k).toBe("eq");
    expect(b.frame()?.querySelectorAll("i")).toHaveLength(0);
  });

  it("Invio o il doppio clic su una formula aprono il suo modulo nel vassoio, senza comandi al motore", async () => {
    const b = await bench(`Cara ${M} Anna`, [{ kind: "equation", movable: false, resizable: false }]);
    const open = vi.fn();
    b.ctx.bus.on("equation:open", open);
    b.click(120, 90);
    b.key("Enter");
    expect(open).toHaveBeenCalledTimes(1);
    b.click(120, 90);
    b.click(120, 90);
    await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(2));
    expect(b.calls()).toEqual([]);
  });

  it("un disegno si apre col doppio clic; «Fine» lo scrive in un passo, invariato non scrive", async () => {
    const b = await bench(`Cara ${M} Anna`, [floating(200, 300, { svg: "a.svg" })], { "a.svg": SVG });
    const set = vi.spyOn(b.ctx.doc, "setDrawing");
    const open = async () => {
      b.click(220, 320);
      b.click(220, 320);
      await vi.waitFor(() => expect(b.editor.focus).toHaveBeenCalled());
      b.editor.focus.mockClear();
    };
    await open();
    expect(b.root.querySelector(".rich-drawing-editor")?.getAttribute("role")).toBe("dialog");
    b.key("Escape");
    expect(b.root.querySelector(".rich-drawing-editor")).toBeNull();
    expect(set).not.toHaveBeenCalled();
    await open();
    b.editor.svg = SVG.replace("60", "61");
    b.key("Escape");
    await vi.waitFor(() => expect(b.root.querySelector(".rich-drawing-editor")).toBeNull());
    expect(set).toHaveBeenCalledTimes(1);
    expect(await set.mock.calls[0]![0]).toMatchObject({ svg: b.editor.svg, png: "UE5H", of: { svg: "a.svg" } });
    await vi.waitFor(() => expect(b.chosen()).toBe(1));
  });

  it("un disegno tolto intanto rientra come nuovo, e lo si dice; se non entra, l'editor resta aperto", async () => {
    const b = await bench(`Cara ${M} Anna`, [floating(200, 300, { svg: "a.svg" })], { "a.svg": SVG });
    b.click(220, 320);
    b.click(220, 320);
    await vi.waitFor(() => expect(b.editor.focus).toHaveBeenCalled());
    b.editor.svg = "rotto";
    b.key("Escape");
    await vi.waitFor(() => expect(b.notify).toHaveBeenCalledWith(expect.any(String), "guasto"));
    expect(b.root.querySelector(".rich-drawing-editor")).not.toBeNull();
    const all = { ...b.ctx.pane.selection()!.anchor, off: 0 };
    await b.ctx.doc.cmd("text.delete", {}, { selection: { anchor: all, focus: { ...all, off: 6 } } });
    b.editor.svg = SVG.replace("60", "62");
    b.key("Escape");
    await vi.waitFor(() => expect(b.root.querySelector(".rich-drawing-editor")).toBeNull());
    expect(b.notify).toHaveBeenLastCalledWith(expect.stringMatching(/copia|nuovo|rimess/i));
    await vi.waitFor(() => expect(b.chosen()).toBe(1));
  });

  it("«Disegno nuovo» mette una lavagna vuota e la apre", async () => {
    const b = await bench("Cara Anna", []);
    b.ctx.bus.emit("drawing:new");
    await vi.waitFor(() => expect(b.editor.focus).toHaveBeenCalled());
    expect(b.root.querySelector(".rich-drawing-editor")).not.toBeNull();
  });

  it("chiuso, il riquadro non lascia niente sulla carta", async () => {
    const b = await bench(`Cara ${M} Anna`, [floating(200, 300)]);
    b.click(220, 320);
    b.surface.destroy();
    expect(b.frame()).toBeNull();
  });
});
