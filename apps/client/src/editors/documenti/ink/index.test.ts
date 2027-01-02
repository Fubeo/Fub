// @vitest-environment happy-dom
// L'inchiostro nel documento (T30) nel riquadro vero, col motore finto: l'astuccio c'è con la sezione Disegna,
// i tasti cambiano attrezzo, un tratto e la gomma danno i comandi del motore, «Nascondi» passa dal bus.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReadPackage } from "../../../host/contract-documents";
import { PackageSessions } from "../../../state/document-session-package";
import { RICH_PROFILE } from "../../core/component-surfaces";
import { PDF_HAND } from "../../pdf/hand";
import type { DxPartContext } from "../context";
import { DocWorkerCallError } from "../engine/client";
import { createFakeDocWorker } from "../engine/fake-worker";
import type { DocCommandState, DocObject, DocObjectsAsk } from "../engine/protocol";
import { DocEngine } from "../engine/shared";
import { createDocFontRegistry, type FontFaceLike } from "../fonts/faces";
import { mount as mountInput } from "../input";
import { createFakeCanvas, fakePath } from "../paint/fake-canvas";
import { mountDocumentiSurface } from "../surface";
import { paintedAs } from "./erase";
import { mount as mountInk } from "./index";
import { docInkText } from "./strings";
import { t } from "../../../i18n/strings";
import { currentSavedPens, saveSavedPens } from "../../../state/saved-pens";

const heard = vi.hoisted(() => new Set<() => void>());
vi.mock("../../../i18n/strings", async (real) => ({
  ...(await real<typeof import("../../../i18n/strings")>()),
  onLanguage: (listener: () => void) => {
    heard.add(listener);
    return () => heard.delete(listener);
  },
}));

const meta = { v: 1, format: "docx", readonly: null, missing: [], lang: "it-IT", body_only: false, size: 0 } as unknown as ReadPackage["meta"];

// Le superfici si chiudono alla fine di ogni prova: una scrittura che arriva dopo (l'albero per i lettori di schermo)
// la ferma il loro `signal`, e non tocca un `document` che l'ambiente ha già tolto.
const surfaces: { destroy(): void }[] = [];

async function bench(ink = { any: true, hidden: false, auto: false }) {
  const worker = createFakeDocWorker({});
  const createFace = (name: string): FontFaceLike => {
    const face: FontFaceLike = { family: name, load: async () => face };
    return face;
  };
  const sessions = new PackageSessions<DocEngine>({
    port: {
      readPackage: async () => ({ meta, bytes: new TextEncoder().encode("Cara Anna"), revision: "1" }),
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
  let ctx!: DxPartContext;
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
      {
        name: "ink",
        mount: (c) => {
          ctx = c;
          const state = c.doc.state.bind(c.doc);
          vi.spyOn(c.doc, "state").mockImplementation(async (ids) => ({ ...(await state(ids)), ink: { ...ink } }) as DocCommandState);
          return mountInk(c, { notify });
        },
      },
    ],
  });
  surfaces.push(surface);
  const root = parent.querySelector<HTMLElement>(".dx")!;
  await vi.waitFor(() => expect(root.hasAttribute("data-loading")).toBe(false));
  const stage = root.querySelector<HTMLElement>(".dx-stage")!;
  const u = ctx.pane.view().u;
  const cmd = vi.spyOn(ctx.doc, "cmd");
  const fire = (type: string, x: number, y: number, init: PointerEventInit = {}) =>
    stage.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", button: 0, isPrimary: true, clientX: x * u, clientY: y * u, ...init }));
  const key = (name: string, init: KeyboardEventInit = {}, target: Element = ctx.layers.ime) =>
    target.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init }));
  const calls = (name: string) => cmd.mock.calls.filter(([n]) => n === name).map(([, params, extra]) => [params, extra]);
  const strip = () => root.querySelector<HTMLElement>(".dxk");
  return { surface, root, stage, ctx, cmd, calls, notify, fire, key, strip, ink };
}

afterEach(() => {
  for (const surface of surfaces.splice(0)) surface.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("l'inchiostro nel documento", () => {
  it("l'astuccio aperto cambia parole con la lingua e tiene l'attrezzo", async () => {
    const b = await bench();
    b.ctx.state.set({ tab: "draw" });
    b.ctx.state.set({ tool: "eraser" });
    const labels = () => [...b.strip()!.querySelectorAll("[aria-label]")].map((node) => node.getAttribute("aria-label"));
    expect(b.strip()?.getAttribute("aria-label")).toBe(docInkText("toolbar"));
    expect(labels()).toContain(docInkText("eraser"));
    const before = docInkText("eraser");

    vi.stubGlobal("navigator", { language: "en-US" });
    for (const listener of [...heard]) listener();
    const words = [docInkText("toolbar"), docInkText("eraser")];
    vi.unstubAllGlobals();

    expect(words[1]).not.toBe(before);
    expect(b.strip()?.getAttribute("aria-label")).toBe(words[0]);
    expect(labels()).toContain(words[1]);
    expect(labels()).not.toContain(before);
    expect(b.ctx.state.get().tool).toBe("eraser");
  });

  it("l'astuccio c'è con la sezione Disegna, prende la penna e la posa uscendo; non in Lettura né in sola lettura", async () => {
    const b = await bench();
    expect(b.ctx.state.get().tool).toBeNull();
    b.ctx.state.set({ tab: "draw" });
    expect(b.strip()?.classList.contains("dxk")).toBe(true);
    expect(b.ctx.state.get().tool).toBe("pen");
    expect(b.root.dataset.dxk).toBe(PDF_HAND.side);
    expect(b.root.dataset.tool).toBe("pen");
    expect(b.ctx.state.get().dock).toBe(PDF_HAND.side);
    b.ctx.state.set({ tab: "home" });
    expect(b.ctx.state.get().tool).toBeNull();
    expect(b.root.dataset.dxk).toBeUndefined();
    expect(b.root.dataset.tool).toBeUndefined();
    b.ctx.state.set({ mode: "lettura", tab: "draw" });
    expect(b.ctx.state.get().tool).toBeNull();
    b.ctx.state.set({ mode: "pagina", readonly: true });
    expect(b.ctx.state.get().tool).toBeNull();
    b.ctx.state.set({ readonly: false });
    expect(b.ctx.state.get().tool).toBe("pen");
  });

  it("riaprendo riprende l'ultimo attrezzo; i tasti V P E cambiano attrezzo, Esc lo posa", async () => {
    const b = await bench();
    b.ctx.state.set({ tab: "draw" });
    b.key("e");
    expect(b.ctx.state.get().tool).toBe("eraser");
    b.key("P", { shiftKey: true });
    expect(b.ctx.state.get().tool).toBe("hi");
    b.ctx.state.set({ tab: "home" });
    b.ctx.state.set({ tab: "draw" });
    expect(b.ctx.state.get().tool).toBe("hi");
    // Con Ctrl il tasto è di chi lo chiede (Ctrl+P stampa), non dell'astuccio.
    b.key("p", { ctrlKey: true });
    expect(b.ctx.state.get().tool).toBe("hi");
    b.key("V", { shiftKey: true });
    expect(b.ctx.state.get().tool).toBe("lasso");
    b.key("p");
    expect(b.ctx.state.get().tool).toBe("pen");
    b.key("Escape");
    expect(b.ctx.state.get().tool).toBeNull();
    // Senza attrezzo in mano le lettere si scrivono: l'astuccio non le prende.
    b.key("e");
    expect(b.ctx.state.get().tool).toBeNull();
    b.key("v");
    expect(b.ctx.state.get().tool).toBeNull();
  });

  it("un tratto con la penna diventa `draw.stroke` sulla pagina dove comincia; il dito scorre e non scrive", async () => {
    const b = await bench();
    b.ctx.state.set({ tab: "draw" });
    b.fire("pointerdown", 100, 100);
    b.fire("pointermove", 120, 110, { buttons: 1 });
    b.fire("pointermove", 140, 130, { buttons: 1 });
    b.fire("pointerup", 140, 130);
    await vi.waitFor(() => expect(b.calls("draw.stroke")).toHaveLength(1));
    const [params] = b.calls("draw.stroke")[0]!;
    expect(params).toMatchObject({ page: 0, tool: "pen", color: PDF_HAND.style.pen.c.slice(1), width: PDF_HAND.style.pen.s });
    const points = (params as { points: [number, number][] }).points;
    expect(points).toHaveLength(3);
    expect(points[0]![0]).toBeCloseTo(100);
    expect(points[2]![1]).toBeCloseTo(130);

    b.key("P", { shiftKey: true });
    b.fire("pointerdown", 100, 100, { pointerType: "touch" });
    b.fire("pointermove", 100, 60, { pointerType: "touch", buttons: 1 });
    expect(b.root.dataset.drag).toBe("pan");
    b.fire("pointerup", 100, 60, { pointerType: "touch" });
    expect(b.root.dataset.drag).toBeUndefined();
    b.fire("pointerdown", 100, 100);
    b.fire("pointerup", 100, 100);
    await vi.waitFor(() => expect(b.calls("draw.stroke")).toHaveLength(2));
    expect(b.calls("draw.stroke")[1]![0]).toMatchObject({ tool: "highlighter", points: [[expect.any(Number), expect.any(Number)]] });
  });

  it("Esc a metà tratto lo annulla; con l'inchiostro nascosto il segno nuovo lo riaccende", async () => {
    const b = await bench({ any: true, hidden: true, auto: false });
    b.ctx.state.set({ tab: "draw" });
    await vi.waitFor(() => expect(b.ctx.doc.state).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 5));
    b.fire("pointerdown", 100, 100);
    b.key("Escape");
    b.fire("pointerup", 100, 100);
    expect(b.ctx.state.get().tool).toBe("pen");
    await new Promise((r) => setTimeout(r, 5));
    expect(b.calls("draw.stroke")).toHaveLength(0);
    b.fire("pointerdown", 100, 100);
    b.fire("pointerup", 100, 100);
    await vi.waitFor(() => expect(b.calls("draw.stroke")).toHaveLength(1));
    expect(b.calls("review.hideInk")).toEqual([[{ value: false }, undefined]]);
    expect(b.notify).toHaveBeenCalledWith(docInkText("shownAgain"));
  });

  it("una pagina piena dice perché il segno non entra", async () => {
    const b = await bench();
    b.ctx.state.set({ tab: "draw" });
    b.cmd.mockImplementation(async (name) => {
      if (name === "draw.stroke") throw new DocWorkerCallError({ code: "failed", message: "page 0 already has 2000 ink strokes" });
      return { result: null } as never;
    });
    b.fire("pointerdown", 100, 100);
    b.fire("pointerup", 100, 100);
    await vi.waitFor(() => expect(b.notify).toHaveBeenCalledWith(docInkText("pageFull"), "guasto"));
  });

  it("la gomma attenua i tratti che tocca e alzandola li toglie in un comando solo; Esc li rimette", async () => {
    const b = await bench();
    engineLasso(b);
    const fade = vi.spyOn(b.ctx.painter, "fadeInk");
    b.ctx.state.set({ tab: "draw" });
    b.key("e");
    // Un punto lontano da ogni tratto non toglie niente e non è un guasto.
    b.fire("pointerdown", 300, 300);
    b.fire("pointerup", 300, 300);
    // Un passo lungo che scavalca il tratto lo prende lo stesso.
    b.fire("pointerdown", 120, 60);
    b.fire("pointermove", 120, 160, { buttons: 1 });
    await vi.waitFor(() => expect(fade).toHaveBeenCalled());
    const faded = fade.mock.lastCall![0]!;
    expect(faded({ k: "i", p: STROKE.ink!.paths[0]!, w: 2, c: "#d2332b", a: 1 })).toBe(true);
    expect(faded({ k: "i", p: [[10, 10], [20, 20], [30, 30]], w: 2, c: "#d2332b", a: 1 })).toBe(false);
    expect(b.calls("draw.erase")).toHaveLength(0);
    b.key("Escape");
    expect(fade).toHaveBeenLastCalledWith(null);
    expect(b.ctx.state.get().tool).toBe("eraser");
    b.fire("pointerup", 120, 160);

    b.fire("pointerdown", 120, 110);
    b.fire("pointerup", 120, 110);
    await vi.waitFor(() => expect(b.calls("draw.erase")).toEqual([[{ items: [POS] }, undefined]]));
    await vi.waitFor(() => expect(fade).toHaveBeenLastCalledWith(null));
    expect(b.notify).not.toHaveBeenCalled();
  });

  it("se il documento cambia durante la passata la gomma toglie il tratto dov'è adesso", async () => {
    const b = await bench();
    engineLasso(b);
    const moved = { ...STROKE, pos: { ...POS, off: 9 } } as DocObject;
    let asks = 0;
    vi.spyOn(b.ctx.doc, "objects").mockImplementation(async () => (asks++ === 0 ? { objects: [STROKE], revision: 1 } : { objects: [moved], revision: 2 }));
    b.ctx.state.set({ tab: "draw" });
    b.key("e");
    b.fire("pointerdown", 120, 110);
    b.fire("pointerup", 120, 110);
    await vi.waitFor(() => expect(b.calls("draw.erase")).toEqual([[{ items: [moved.pos] }, undefined]]));
  });

  it("un tratto girato si riconosce fra le voci diritte della lista", () => {
    const turned = { ...STROKE, x: 90, y: 90, w: 20, h: 20, deg: 90, ink: { ...STROKE.ink!, paths: [[[100, 90], [100, 100], [100, 110]]] } } as unknown as Parameters<typeof paintedAs>[0];
    expect(paintedAs(turned)({ k: "i", p: [[90, 100], [100, 100], [110, 100]], w: 2, c: "#d2332b", a: 1 })).toBe(true);
    expect(paintedAs(turned)({ k: "i", p: [[100, 90], [100, 100], [100, 110]], w: 2, c: "#d2332b", a: 1 })).toBe(false);
  });

  it("le penne salvate dell'app stanno nel riquadro dello stile: si salva quella in mano e si riprende con un clic", async () => {
    const b = await bench();
    saveSavedPens([{ name: "Giallo", pen: "highlighter", size: 18, color: "#a8ee9a", opacity: 1 }]);
    const before = { ...PDF_HAND.style.hi };
    try {
      b.ctx.state.set({ tab: "draw" });
      const strip = b.strip()!;
      const pop = (): HTMLElement => b.root.querySelector<HTMLElement>('.pdk-pop[data-kind="style"]')!;
      strip.querySelector<HTMLElement>('[data-pdk="style"]')!.click();
      expect(pop().querySelectorAll("[data-saved]")).toHaveLength(1);
      pop().querySelector<HTMLElement>("[data-save]")!.click();
      expect(currentSavedPens()).toHaveLength(2);
      expect(currentSavedPens()[1]).toMatchObject({ pen: PDF_HAND.penKind, color: PDF_HAND.style.pen.c, size: PDF_HAND.style.pen.s });
      pop().querySelector<HTMLElement>('[data-saved="0"]')!.click();
      expect(b.ctx.state.get().tool).toBe("hi");
      expect(PDF_HAND.style.hi).toEqual({ c: "#a8ee9a", s: 18 });
    } finally {
      PDF_HAND.style.hi = before;
      saveSavedPens([]);
    }
  });

  it("«Nascondi l'inchiostro» dal vassoio arriva col bus e lo dice", async () => {
    const b = await bench();
    await vi.waitFor(() => expect(b.ctx.doc.state).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 5));
    b.ctx.bus.emit("ink:hide");
    await vi.waitFor(() => expect(b.notify).toHaveBeenCalledWith(docInkText("hidden")));
    expect(b.calls("review.hideInk")).toEqual([[{ value: true }, undefined]]);
  });
});

const POS = { story: "body", path: [0], off: 3 };
const STROKE = {
  page: 0, x: 95, y: 95, w: 50, h: 40, deg: 0, flipH: false, flipV: false, pos: POS, wrap: "front", kind: "shape",
  movable: true, resizable: true, min: 1, textBox: false, boxes: [], parts: [], hf: false, svg: null, alt: "",
  ink: { order: 1, tool: "pen", color: "d2332b", width: 2, paths: [[[100, 100], [120, 110], [140, 130]]] },
} as unknown as DocObject;

/** Il motore finto non ha il lazo: i comandi e gli oggetti li dà la prova. */
function engineLasso(b: Awaited<ReturnType<typeof bench>>, extra: Record<string, unknown> = {}) {
  b.cmd.mockImplementation(async (name, params) => {
    if (name in extra) return { result: extra[name] } as never;
    if (name === "draw.lasso") {
      const ask = params as { clear?: boolean; page?: number };
      // I segni stanno sulla prima pagina: le altre non ne prendono.
      const result = ask.clear ? { selected: [], count: 0 } : ask.page === 0 ? { page: 0, selected: [POS], count: 1 } : { page: ask.page, selected: [], count: 0 };
      return { result } as never;
    }
    return { result: null } as never;
  });
  const objects = vi.spyOn(b.ctx.doc, "objects").mockImplementation(async (ask: DocObjectsAsk) => {
    if ("pos" in ask) return { objects: ask.pos.map(() => STROKE), revision: 1 };
    if ("at" in ask) return { objects: [STROKE], revision: 1 };
    return { objects: ask.page === 0 ? [STROKE] : [], revision: 1 };
  });
  return objects;
}

async function lassoed(b: Awaited<ReturnType<typeof bench>>) {
  b.ctx.state.set({ tab: "draw" });
  b.key("V", { shiftKey: true });
  b.fire("pointerdown", 80, 80);
  b.fire("pointermove", 160, 80, { buttons: 1 });
  b.fire("pointermove", 160, 160, { buttons: 1 });
  b.fire("pointermove", 80, 160, { buttons: 1 });
  b.fire("pointerup", 80, 160);
  await vi.waitFor(() => expect(b.root.querySelector(".ink-sel")).not.toBeNull());
  return b.root.querySelector<HTMLElement>(".ink-sel")!;
}

describe("il lazo dei segni e i comandi di Disegna", () => {
  it("un giro prende i segni col motore: il riquadro, la barretta e Elimina", async () => {
    const b = await bench();
    engineLasso(b);
    const bar = await lassoed(b);
    const [params] = b.calls("draw.lasso")[0]!;
    expect((params as { page: number; points: unknown[] }).page).toBe(0);
    expect((params as { points: unknown[] }).points.length).toBeGreaterThanOrEqual(4);
    expect(bar.querySelector(".ink-sel-n")?.textContent).toBe(t("pen_case.lasso.count_one"));
    expect(b.root.querySelector(".dx-lsel")).not.toBeNull();
    expect([...bar.querySelectorAll<HTMLButtonElement>("[data-ink]")].map((x) => [x.dataset.ink, x.disabled])).toEqual([
      ["color", false],
      ["shape", false],
      ["play", false],
      ["del", false],
    ]);
    bar.querySelector<HTMLButtonElement>('[data-ink="del"]')!.click();
    await vi.waitFor(() => expect(b.root.querySelector(".ink-sel")).toBeNull());
    expect(b.calls("draw.lassoDelete")).toHaveLength(1);
    expect(b.root.querySelector(".dx-lsel")).toBeNull();
  });

  it("un clic prende il segno sotto il puntatore; Esc lascia i segni e poi l'attrezzo", async () => {
    const b = await bench();
    const objects = engineLasso(b);
    b.ctx.state.set({ tab: "draw" });
    b.key("V", { shiftKey: true });
    b.fire("pointerdown", 120, 110);
    b.fire("pointerup", 120, 110);
    await vi.waitFor(() => expect(b.root.querySelector(".ink-sel")).not.toBeNull());
    expect(objects.mock.calls[0]![0]).toMatchObject({ at: { page: 0, x: expect.any(Number), y: expect.any(Number) } });
    expect(b.calls("draw.lasso")).toHaveLength(1);
    b.key("Escape");
    expect(b.root.querySelector(".ink-sel")).toBeNull();
    expect(b.calls("draw.lasso").slice(-1)[0]![0]).toEqual({ clear: true });
    expect(b.ctx.state.get().tool).toBe("lasso");
    b.key("Escape");
    expect(b.ctx.state.get().tool).toBeNull();
  });

  it("trascinando il riquadro i segni si spostano in un comando solo; il colore passa dal menu", async () => {
    const b = await bench();
    engineLasso(b);
    const bar = await lassoed(b);
    b.fire("pointerdown", 120, 110);
    b.fire("pointermove", 125, 115, { buttons: 1 });
    b.fire("pointermove", 130, 125, { buttons: 1 });
    b.fire("pointerup", 130, 125);
    await vi.waitFor(() => expect(b.calls("draw.lassoMove")).toHaveLength(1));
    const [move] = b.calls("draw.lassoMove")[0]!;
    expect((move as { dx: number }).dx).toBeCloseTo(10);
    expect((move as { dy: number }).dy).toBeCloseTo(15);
    expect(b.calls("draw.lasso")).toHaveLength(1);
    bar.querySelector<HTMLButtonElement>('[data-ink="color"]')!.click();
    const options = [...document.querySelectorAll<HTMLElement>(".of-opt.dx-ink-c")];
    expect(options).toHaveLength(6);
    expect(options[1]!.getAttribute("aria-selected")).toBe("true");
    options[2]!.click();
    await vi.waitFor(() => expect(b.calls("draw.lassoColor")).toEqual([[{ color: "1f6fd0" }, undefined]]));
  });

  it("Riproduci nasconde l'inchiostro mentre lo riscrive e lo rimostra; di nuovo il comando lo ferma", async () => {
    const b = await bench();
    engineLasso(b);
    b.ctx.bus.emit("ink:replay");
    await vi.waitFor(() => expect(b.ctx.state.get().inkPlay).toBe(true));
    await vi.waitFor(() => expect(b.calls("review.hideInk")).toEqual([[{ value: true }, undefined]]));
    b.ctx.bus.emit("ink:replay");
    expect(b.ctx.state.get().inkPlay).toBe(false);
    expect(b.calls("review.hideInk").slice(-1)[0]).toEqual([{ value: false }, undefined]);
  });

  it("Trasforma in forma senza segni presi passa tutte le pagine e dice la forma", async () => {
    const b = await bench();
    engineLasso(b, { "draw.convertInk": { count: 1, converted: [{ pos: POS, shape: "square" }] } });
    b.ctx.bus.emit("ink:shapes");
    await vi.waitFor(() => expect(b.notify).toHaveBeenCalledWith(t("pen_case.shape.became_one", { shape: docInkText("square") })));
    expect(b.calls("draw.convertInk")).toEqual([[{}, undefined]]);
    expect(b.calls("draw.lasso").slice(-1)[0]![0]).toEqual({ clear: true });
  });

  it("Forma automatica si accende col motore e lo dice; un rifiuto lo dice senza parlare del tratto", async () => {
    const b = await bench();
    engineLasso(b);
    await vi.waitFor(() => expect(b.ctx.doc.state).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 5));
    b.ctx.bus.emit("ink:auto");
    expect(b.calls("draw.inkToShape")).toEqual([[{ value: true }, undefined]]);
    await vi.waitFor(() => expect(b.notify).toHaveBeenCalledWith(docInkText("autoOn")));
    b.cmd.mockRejectedValue(new DocWorkerCallError({ code: "failed", message: "no" }));
    b.ctx.bus.emit("ink:auto");
    await vi.waitFor(() => expect(b.notify).toHaveBeenCalledWith(docInkText("autoFailed"), "guasto"));
  });
});
