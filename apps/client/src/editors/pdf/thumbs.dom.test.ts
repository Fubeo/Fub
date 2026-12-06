// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../ui/lifetime";
import type { PdfDoc, PdfTileHandle, PdfTilePriority, PdfTileRequest } from "./doc";
import { PDV } from "./layout";
import {
  computeThumbSlots,
  THUMB_MAX_RATIO,
  THUMB_PRIORITY,
  wireThumbs,
} from "./thumbs";
import { mountPdfView } from "./view";

function make240Doc(onTile: (req: PdfTileRequest, prio?: PdfTilePriority) => PdfTileHandle): PdfDoc {
  const pages: [number, number][] = Array.from({ length: 240 }, (_, i) =>
    i === 5 ? [200, 1000] : [595, 842],
  );
  return {
    key: "thumbs.pdf",
    state: "ready",
    error: "",
    pageCount: 240,
    pages,
    maxW: 595,
    outline: async () => [],
    text: async () => [],
    tile: onTile,
    subscribe: () => () => {},
    release: () => {},
  };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("editors/pdf/thumbs", () => {
  it("clampa il rapporto altezza/larghezza a THUMB_MAX_RATIO (1.6)", () => {
    const { slots } = computeThumbSlots([[200, 1000], [595, 842]]);
    expect(slots[0]!.height).toBe(Math.round(PDV.THUMB * THUMB_MAX_RATIO));
    expect(slots[1]!.width).toBeLessThanOrEqual(PDV.THUMB);
  });

  it("virtualizza 240 pagine (<= 30 nodi DOM), usa priorità 2, annulla alla chiusura e rinnova su tone", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const cancels: ReturnType<typeof vi.fn>[] = [];
    const prios: (PdfTilePriority | undefined)[] = [];

    const doc = make240Doc((_req, prio) => {
      prios.push(prio);
      const cancel = vi.fn();
      cancels.push(cancel);
      return { promise: new Promise(() => {}), cancel };
    });

    const view = mountPdfView(host, {
      title: "thumbs.pdf",
      documentId: "Libri/thumbs.pdf",
      doc,
      annotations: null,
      openExternal: null,
      retry: () => {},
    });
    const life = openLifetime();
    const handle = wireThumbs(view.state, life);

    prios.length = 0;
    cancels.length = 0;
    handle.setOpen(true);
    expect(handle.isOpen()).toBe(true);
    const domThumbs = host.querySelectorAll(".pdv-th");
    expect(domThumbs.length).toBeGreaterThan(0);
    expect(domThumbs.length).toBeLessThanOrEqual(30);
    expect(prios.every((p) => p === THUMB_PRIORITY)).toBe(true);
    expect(host.querySelector('.pdv-th[aria-current="true"]')?.getAttribute("data-pdv-go")).toBe("0");

    // Cambio tono carta: cancella le vecchie richieste e ne avvia di nuove
    const beforeTone = cancels.length;
    view.state.tone = { night: { paper: [27, 36, 30], ink: [228, 233, 230] }, key: "n" };
    view.state.emit("tone", view.state.tone);
    expect(cancels.length).toBeGreaterThan(beforeTone);
    expect(cancels[0]).toHaveBeenCalled();

    // Chiusura: tutte le richieste in volo annullate e 0 nodi DOM
    handle.setOpen(false);
    expect(host.querySelectorAll(".pdv-th").length).toBe(0);
    expect(cancels[cancels.length - 1]).toHaveBeenCalled();

    life.close();
    view.destroy();
  });
});
