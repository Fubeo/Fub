// @vitest-environment happy-dom
import { t } from "../../i18n/strings";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PdfEngine } from "../media/pdf-engine";
import type { ResourceTransport } from "../media/resource-port";
import { DocumentSessionCollection } from "../../state/document-session";
import { fakeApi } from "../../state/document-session-test-support";
import type { PdfAnnotationSession } from "./annotation-session";
import { createAnnotationStore } from "./annotations";
import * as notify from "../../ui/notify";
import { mountPdfSurface, PDF_MODES } from "./surface";

/// Le sessioni delle annotazioni che le superfici hanno aperto.
const sessions = vi.hoisted(() => [] as PdfAnnotationSession[]);
/// Ciò che la prossima sessione aspetta prima di aprirsi.
const beforeOpen = vi.hoisted(() => ({ wait: null as (() => Promise<void>) | null }));
vi.mock("./annotation-session", async (importOriginal) => {
  const real = await importOriginal<typeof import("./annotation-session")>();
  return {
    ...real,
    createAnnotationSession: (options: Parameters<typeof real.createAnnotationSession>[0]) => {
      const session = real.createAnnotationSession(options);
      sessions.push(session);
      const wait = beforeOpen.wait;
      if (!wait) return session;
      const open = session.open.bind(session);
      session.open = async () => { await wait(); return open(); };
      return session;
    },
  };
});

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
  it("un PDF che non si legge mostra l'errore con «Riprova», e «Riprova» lo rilegge davvero", async () => {
    const parent = document.createElement("div");
    document.body.append(parent);
    let fail = true;
    const bytes = new Uint8Array([37, 80, 68, 70]).buffer;
    const transport: ResourceTransport = {
      open: async () => {
        if (fail) throw new Error("disco staccato");
        return { id: "Libri/rotto.pdf", mime: "application/pdf", len: bytes.byteLength, handle: "h1", revision: "1" } as unknown as Awaited<ReturnType<ResourceTransport["open"]>>;
      },
      read_chunk: async () => bytes,
      close: async () => {},
    };
    const engine = {
      pageCount: 1,
      pageSize: async () => [595, 842] as const,
      destroy: () => {},
    } as unknown as PdfEngine;
    const loader = vi.fn(async () => engine);
    const surface = mountPdfSurface(
      { paneId: "p1", documentId: "Libri/rotto.pdf", formatId: "pdf", parent },
      { transport, assetUrl: (h) => h, pdfLoader: loader },
    );

    await vi.waitFor(() => expect(parent.querySelector(".pdv-fail")).not.toBeNull());
    expect(parent.querySelector(".pdv-fail")!.textContent).toContain(t("pdf.state.failed_hint"));
    // Il motivo del lettore è in inglese o tecnico: non si mostra.
    expect(parent.querySelector(".pdv-fail")!.textContent).not.toContain("disco staccato");
    expect(loader).not.toHaveBeenCalled();

    fail = false;
    parent.querySelector<HTMLButtonElement>('[data-pdv="retry"]')!.click();
    await vi.waitFor(() => expect(loader).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(parent.querySelector(".pdv-fail")).toBeNull());
    surface.destroy();
  });

  it("«Mostra le annotazioni» spento nasconde i segni anche sulle pagine montate dopo", async () => {
    const parent = document.createElement("div");
    document.body.append(parent);
    const bytes = new Uint8Array([37, 80, 68, 70]).buffer;
    const transport: ResourceTransport = {
      open: async () =>
        ({ id: "Libri/a.pdf", mime: "application/pdf", len: bytes.byteLength, handle: "h1", revision: "1" }) as unknown as Awaited<
          ReturnType<ResourceTransport["open"]>
        >,
      read_chunk: async () => bytes,
      close: async () => {},
    };
    const engine = { pageCount: 1, pageSize: async () => [595, 842] as const, destroy: () => {} } as unknown as PdfEngine;
    const surface = mountPdfSurface(
      { paneId: "p1", documentId: "Libri/a.pdf", formatId: "pdf", parent },
      { transport, assetUrl: (h) => h, pdfLoader: async () => engine },
    );
    await vi.waitFor(() => expect(parent.querySelector(".pdv-page")).not.toBeNull());
    const toggle = () => {
      const item = (surface.contextMenu!(null)?.context ?? []).find(
        (i) => typeof i !== "string" && i.id === "pdf.menu.show_annotations",
      ) as { run: () => void; checked?: boolean };
      item.run();
    };
    toggle();
    // L'attributo sta sul contenitore della vista: ogni pagina, anche futura, lo eredita.
    const holder = parent.querySelector<HTMLElement>(".pdv")!.parentElement!;
    expect(holder.dataset.segni).toBe("nascosti");
    toggle();
    expect(holder.dataset.segni).toBeUndefined();
    toggle();
    surface.setMode("edit");
    expect(holder.dataset.segni).toBeUndefined();
    surface.destroy();
  });

  it("il PDF che cambia sul disco si rilegge e resta alla pagina; se non si legge resta quello di prima", async () => {
    const parent = document.createElement("div");
    document.body.append(parent);
    let gone = false;
    const bytes = new Uint8Array([37, 80, 68, 70]).buffer;
    const transport: ResourceTransport = {
      open: async () => {
        if (gone) throw new Error("spostato");
        return { id: "Libri/vivo.pdf", mime: "application/pdf", len: bytes.byteLength, handle: "h1", revision: "1" } as unknown as Awaited<ReturnType<ResourceTransport["open"]>>;
      },
      read_chunk: async () => bytes,
      close: async () => {},
    };
    let pageCount = 12;
    const destroyed = vi.fn();
    const loader = vi.fn(
      async () => ({ pageCount, pageSize: async () => [595, 842] as const, destroy: destroyed }) as unknown as PdfEngine,
    );
    let changed = (): void => {};
    const stopWatch = vi.fn();
    const surface = mountPdfSurface(
      { paneId: "p1", documentId: "Libri/vivo.pdf", formatId: "pdf", parent },
      {
        transport,
        assetUrl: (h) => h,
        pdfLoader: loader,
        annotations: {
          available: () => false,
          read: async () => null,
          watch: (id, listener) => {
            if (id === "Libri/vivo.pdf") changed = listener;
            return stopWatch;
          },
        },
      },
    );
    await vi.waitFor(() => expect(surface.pages.total()).toBe(12));
    surface.showPage(8);
    expect(surface.pages.current()).toBe(8);
    // La più lontana è quella in vista adesso, non la più lontana di sempre:
    // chi la ricorda sa anche se ci si è fermati.
    expect(surface.pages.furthest()).toBeGreaterThanOrEqual(8);
    const moved = vi.fn();
    const stopPages = surface.pages.subscribe(moved);
    parent.querySelector(".pdv-scroll")!.dispatchEvent(new Event("scroll"));
    expect(moved).toHaveBeenCalled();
    stopPages();
    surface.showPage(2);
    expect(surface.pages.furthest()).toBeLessThan(8);
    surface.showPage(8);

    pageCount = 20;
    changed();
    changed();
    await vi.waitFor(() => expect(surface.pages.total()).toBe(20));
    expect(loader).toHaveBeenCalledTimes(2);
    expect(surface.pages.current()).toBe(8);
    expect(destroyed).toHaveBeenCalledOnce();

    gone = true;
    changed();
    await new Promise((r) => setTimeout(r, 400));
    expect(parent.querySelector(".pdv-fail")).toBeNull();
    expect(surface.pages.total()).toBe(20);
    expect(surface.pages.current()).toBe(8);

    surface.destroy();
    expect(stopWatch).toHaveBeenCalled();
    expect(destroyed).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["la prima lettura lo trova a metà", "prima"],
    ["cambia mentre la prima lettura è in corso", "durante"],
  ] as const)("un PDF scritto da un altro programma mentre si apre compare da sé: %s", async (_nome, quando) => {
    const parent = document.createElement("div");
    document.body.append(parent);
    let half = quando === "prima";
    // La prima lettura resta ferma finché il test non la lascia andare.
    let release = (): void => {};
    let gate: Promise<void> | null = quando === "durante" ? new Promise((resolve) => { release = resolve; }) : null;
    const id = `Libri/${quando}.pdf`;
    const transport: ResourceTransport = {
      open: async () => {
        const wait = gate;
        gate = null;
        await wait;
        return { id, mime: "application/pdf", len: 4, handle: "h1", revision: "1" } as unknown as Awaited<ReturnType<ResourceTransport["open"]>>;
      },
      read_chunk: async () => new Uint8Array(half ? [37, 80, 0, 0] : [37, 80, 68, 70]).buffer,
      close: async () => {},
    };
    const loader = vi.fn(async (bytes: ArrayBuffer | Uint8Array) => {
      if (new Uint8Array(bytes as ArrayBuffer)[2] === 0) throw new Error("troncato");
      return { pageCount: 3, pageSize: async () => [595, 842] as const, destroy: () => {} } as unknown as PdfEngine;
    });
    let changed = (): void => {};
    const surface = mountPdfSurface(
      { paneId: "p1", documentId: id, formatId: "pdf", parent },
      {
        transport,
        assetUrl: (h) => h,
        pdfLoader: loader as never,
        annotations: {
          available: () => false,
          read: async () => null,
          watch: (watched, listener) => {
            if (watched === id) changed = listener;
            return () => {};
          },
        },
      },
    );
    if (quando === "durante") {
      half = true;
      changed();
      // La lettura del cambio, a metà, finisce prima di quella d'apertura.
      await vi.waitFor(() => expect(loader).toHaveBeenCalledOnce());
      release();
    }
    await vi.waitFor(() => expect(parent.querySelector(".pdv-fail")).not.toBeNull());

    half = false;
    changed();
    await vi.waitFor(() => expect(surface.pages.total()).toBe(3));
    expect(parent.querySelector(".pdv-fail")).toBeNull();
    surface.destroy();
  });

  it("il primo segno di una scheda chiusa entra con la misura della sua pagina, e la scheda riaperta lo mostra", async () => {
    sessions.length = 0;
    const FUBANN = "Libri/quadrato.pdf.fubann";
    const files = new Map<string, string>();
    const api = fakeApi();
    api.readDocument = vi.fn(async (id: string) => {
      const text = files.get(id);
      if (text === undefined) throw { kind: "not_found", message: "non c'è" };
      return { text, revision: "1", format_id: "fubann", source_kind: "text" as const, text_kind: "source" as const };
    });
    const host = new DocumentSessionCollection(api, () => "casa");
    const bytes = new Uint8Array([37, 80, 68, 70]).buffer;
    const watched = new Set<() => void>();
    let create = (): void => {};
    const mount = (paneId: string) => {
      const parent = document.createElement("div");
      document.body.append(parent);
      return mountPdfSurface(
        { paneId, documentId: "Libri/quadrato.pdf", formatId: "pdf", parent },
        {
          transport: {
            open: async () =>
              ({ id: "Libri/quadrato.pdf", mime: "application/pdf", len: bytes.byteLength, handle: "h1", revision: "1" }) as unknown as Awaited<
                ReturnType<ResourceTransport["open"]>
              >,
            read_chunk: async () => bytes,
            close: async () => {},
          },
          assetUrl: (h) => h,
          pdfLoader: async () => ({ pageCount: 1, pageSize: async () => [300, 300] as const, destroy: () => {} }) as unknown as PdfEngine,
          annotationHost: host,
          annotate: {
            available: () => true,
            run: async () => {},
            create: () =>
              new Promise<void>((resolve) => {
                create = () => {
                  files.set(
                    FUBANN,
                    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" fub:annotates="quadrato.pdf"></svg>',
                  );
                  for (const changed of watched) changed();
                  resolve();
                };
              }),
          },
          annotations: {
            available: () => true,
            read: async () => files.get(FUBANN) ?? null,
            watch: (id, changed) => {
              if (id === FUBANN) watched.add(changed);
              return () => watched.delete(changed);
            },
          },
        },
      );
    };
    const closed = mount("p1");
    await vi.waitFor(() => expect(closed.pages.total()).toBe(1));
    void sessions[0]!.add(1, { k: "rect", c: "#111111", s: 2, x: 10, y: 10, w: 40, h: 30 });
    closed.destroy();
    const reopened = mount("p2");
    await vi.waitFor(() => expect(reopened.pages.total()).toBe(1));
    expect(sessions[1]!.store.count()).toBe(0);
    // «Apri nella lavagna» c'è solo col file: senza, lo creerebbe.
    const canvasItem = () => (reopened.contextMenu!(null)?.context ?? []).some((i) => typeof i !== "string" && i.id === "pdf.menu.open_in_canvas");
    expect(canvasItem()).toBe(false);

    create();
    await vi.waitFor(() => expect(sessions[1]!.store.count()).toBe(1));
    expect(canvasItem()).toBe(true);
    expect(host.text(FUBANN)).toMatch(/300[ "]/);
    expect(host.text(FUBANN)).not.toContain("595");
    reopened.destroy();
    expect(watched.size).toBe(0);
  });

  /// Un PDF di `pages` pagine con le annotazioni `source`, che si può rompere.
  function breakable(source: string, annotationHost?: DocumentSessionCollection) {
    const parent = document.createElement("div");
    document.body.append(parent);
    let bytes = new Uint8Array([37, 80, 68, 70]).buffer;
    const now = { read: true, engine: true, pages: 3 };
    const destroyed = vi.fn();
    let changed = (): void => {};
    const loader = vi.fn(async () => {
      if (!now.engine) throw new Error("Invalid PDF structure");
      return { pageCount: now.pages, pageSize: async () => [595, 842] as const, destroy: destroyed } as unknown as PdfEngine;
    });
    const mount = () =>
      mountPdfSurface(
        { paneId: "p1", documentId: "Libri/rotto2.pdf", formatId: "pdf", parent },
        {
          transport: {
            open: async () => {
              if (!now.read) throw new Error("disco staccato");
              return { id: "Libri/rotto2.pdf", mime: "application/pdf", len: bytes.byteLength, handle: "h1", revision: "1" } as unknown as Awaited<ReturnType<ResourceTransport["open"]>>;
            },
            read_chunk: async () => bytes,
            close: async () => {},
          },
          assetUrl: (h) => h,
          pdfLoader: loader,
          annotationHost,
          annotations: {
            available: () => true,
            read: async () => source,
            watch: (id, listener) => {
              if (id === "Libri/rotto2.pdf") changed = listener;
              return () => {};
            },
          },
        },
      );
    const rewrite = (): void => {
      bytes = new Uint8Array([37, 80, 68, 70, 45]).buffer;
      changed();
    };
    return { parent, now, destroyed, loader, mount, rewrite, change: () => changed() };
  }

  it("dopo «Riprova» il PDF mostra le sue annotazioni, nella modalità scelta, e ascolta una vista sola", async () => {
    const seed = createAnnotationStore({
      source:
        '<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" fub:annotates="rotto2.pdf"></svg>',
      fubannId: "Libri/rotto2.pdf.fubann",
      pdfId: "Libri/rotto2.pdf",
      writable: true,
    });
    seed.add(1, { k: "rect", c: "#111111", s: 2, x: 10, y: 10, w: 40, h: 30 });
    const pdf = breakable(seed.text());
    pdf.now.read = false;
    const surface = pdf.mount();
    surface.setMode("edit");
    await vi.waitFor(() => expect(pdf.parent.querySelector(".pdv-fail")).not.toBeNull());

    pdf.now.read = true;
    pdf.parent.querySelector<HTMLButtonElement>('[data-pdv="retry"]')!.click();
    await vi.waitFor(() => expect(pdf.parent.querySelector(".pdv-page [data-id]")).not.toBeNull());
    expect(pdf.parent.querySelectorAll(".pdv")).toHaveLength(1);
    expect(pdf.parent.querySelector<HTMLElement>(".pdv")!.dataset.mode).toBe("modifica");
    const moved = vi.fn();
    surface.pages.subscribe(moved);
    pdf.parent.querySelector(".pdv-scroll")!.dispatchEvent(new Event("scroll"));
    expect(moved).toHaveBeenCalledOnce();
    surface.destroy();
  });

  it("un avviso delle annotazioni si dice anche se il file cambia mentre si aprono", async () => {
    const pdf = breakable('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const notices = vi.spyOn(notify, "notify");
    let go!: () => void;
    const gate = new Promise<void>((resolve) => (go = resolve));
    beforeOpen.wait = () => gate;
    const opened = sessions.length;
    const surface = pdf.mount();
    try {
      await vi.waitFor(() => expect(sessions.length).toBe(opened + 1));
      pdf.change();
      await vi.waitFor(() => expect(pdf.loader).toHaveBeenCalledTimes(2));
      go();
      await vi.waitFor(() => expect(surface.pages.total()).toBe(3));
      expect(sessions[opened]!.store.notices().length).toBeGreaterThan(0);
      await vi.waitFor(() => expect(notices).toHaveBeenCalledTimes(sessions[opened]!.store.notices().length));
    } finally {
      beforeOpen.wait = null;
      notices.mockRestore();
      surface.destroy();
    }
  });

  it("un file scritto a metà lascia le pagine di prima, e quando è intero si rilegge", async () => {
    const pdf = breakable("");
    const surface = pdf.mount();
    await vi.waitFor(() => expect(surface.pages.total()).toBe(3));

    pdf.now.engine = false;
    pdf.change();
    await vi.waitFor(() => expect(pdf.loader).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 50));
    expect(pdf.parent.querySelector(".pdv-fail")).toBeNull();
    expect(surface.pages.total()).toBe(3);
    expect(pdf.destroyed).not.toHaveBeenCalled();

    Object.assign(pdf.now, { engine: true, pages: 5 });
    pdf.change();
    await vi.waitFor(() => expect(surface.pages.total()).toBe(5));
    expect(pdf.destroyed).toHaveBeenCalledOnce();
    surface.destroy();
    expect(pdf.destroyed).toHaveBeenCalledTimes(2);
  });

  it("i segni si legano alla versione del PDF, e un PDF cambiato si dice una volta sola", async () => {
    const text = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" fub:annotates="rotto2.pdf"></svg>';
    const api = fakeApi();
    api.readDocument = vi.fn(async () => ({ text, revision: "1", format_id: "fubann", source_kind: "text" as const, text_kind: "source" as const }));
    const pdf = breakable(text, new DocumentSessionCollection(api, () => "casa"));
    const notices = vi.spyOn(notify, "notify");
    const opened = sessions.length;
    const surface = pdf.mount();
    try {
      await vi.waitFor(() => expect(surface.pages.total()).toBe(3));
      const { store } = sessions[opened]!;
      expect(store.writable()).toBe(true);
      store.add(1, { k: "cover", c: "carta", x: 10, y: 10, w: 40, h: 30 });
      expect(store.text()).toMatch(/fub:digest="sha256:[0-9a-f]{64}"/);
      expect(store.text()).toContain('fub:pages="3"');
      expect(notices).not.toHaveBeenCalled();

      pdf.now.pages = 5;
      pdf.rewrite();
      const said = `${t("pdf.changed")} ${t("pdf.changed.pages", { before: 3, after: 5 })}`;
      await vi.waitFor(() => expect(notices).toHaveBeenCalledExactlyOnceWith(said, "info", undefined));
      store.add(1, { k: "rect", c: "#111111", s: 2, x: 10, y: 60, w: 40, h: 30 });
      expect(notices).toHaveBeenCalledOnce();
    } finally {
      notices.mockRestore();
      surface.destroy();
    }
  });
});
