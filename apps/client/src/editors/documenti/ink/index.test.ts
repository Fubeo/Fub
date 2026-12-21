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
import type { DocCommandState } from "../engine/protocol";
import { DocEngine } from "../engine/shared";
import { createDocFontRegistry, type FontFaceLike } from "../fonts/faces";
import { mount as mountInput } from "../input";
import { createFakeCanvas, fakePath } from "../paint/fake-canvas";
import { mountDocumentiSurface } from "../surface";
import { mount as mountInk } from "./index";
import { docInkText } from "./strings";

const meta = { v: 1, format: "docx", readonly: null, missing: [], lang: "it-IT", body_only: false, size: 0 } as unknown as ReadPackage["meta"];

// Le superfici si chiudono alla fine di ogni prova: una scrittura che arriva dopo (l'albero per i lettori di schermo)
// la ferma il loro `signal`, e non tocca un `document` che l'ambiente ha già tolto.
const surfaces: { destroy(): void }[] = [];

async function bench(ink = { any: true, hidden: false }) {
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
    expect(b.ctx.state.get().tool).toBe("riquadro");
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
    const b = await bench({ any: true, hidden: true });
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

  it("la gomma toglie i tratti che tocca in un passo solo; un punto vuoto non è un guasto; Esc li rimette", async () => {
    const b = await bench();
    b.ctx.state.set({ tab: "draw" });
    b.key("e");
    let n = 0;
    b.cmd.mockImplementation(async (name) => {
      if (name === "draw.erase" && n++ === 0) throw new DocWorkerCallError({ code: "failed", message: "no ink stroke there" });
      return { result: null } as never;
    });
    const undo = vi.spyOn(b.ctx.doc, "undo").mockResolvedValue({ result: null } as never);
    b.fire("pointerdown", 100, 100);
    b.fire("pointermove", 130, 100, { buttons: 1 });
    b.fire("pointermove", 160, 100, { buttons: 1 });
    b.fire("pointerup", 160, 100);
    await vi.waitFor(() => expect(b.calls("draw.erase")).toHaveLength(3));
    expect(b.calls("draw.erase").map(([, extra]) => extra)).toEqual([{}, {}, { join: true }]);
    expect(b.notify).not.toHaveBeenCalled();
    expect(undo).not.toHaveBeenCalled();

    b.fire("pointerdown", 100, 200);
    b.fire("pointermove", 130, 200, { buttons: 1 });
    b.key("Escape");
    await vi.waitFor(() => expect(undo).toHaveBeenCalledWith(-1));
    expect(b.ctx.state.get().tool).toBe("eraser");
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
