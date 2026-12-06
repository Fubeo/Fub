// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import type { ResourceTransport } from "../media/resource-port";
import { mountPdfSurface, PDF_MODES } from "./surface";

function hangingTransport(): ResourceTransport {
  return {
    open: () => new Promise(() => {}),
    read_chunk: () => new Promise(() => {}),
    close: async () => {},
  };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("editors/pdf/surface", () => {
  it("espone sempre entrambe le modalità 'view' ed 'edit' senza flag di sviluppo (T25)", () => {
    expect(PDF_MODES.map((m) => m.id)).toEqual(["view", "edit"]);
  });

  it("si smonta in modo pulito anche mentre i byte del PDF si stanno ancora leggendo", () => {
    const parent = document.createElement("div");
    document.body.append(parent);

    const surface = mountPdfSurface(
      {
        paneId: "p1",
        documentId: "Libri/manuale.pdf#page=5",
        formatId: "pdf",
        parent,
      },
      {
        transport: hangingTransport(),
        assetUrl: (h) => h,
      },
    );

    expect(surface.profile).toBe("media-pdf");
    expect(surface.pages.total()).toBe(0);
    expect(surface.find?.()).toBe(false);

    surface.setMode("edit");
    surface.showPage(12);
    surface.destroy();
    surface.destroy(); // idempotente
    expect(parent.children.length).toBe(0);
  });
});
