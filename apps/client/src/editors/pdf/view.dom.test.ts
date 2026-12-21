// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../ui/lifetime";
import { mountFrameIcons } from "../../shells/scrittoio/icons";
import { createAnnotationSession } from "./annotation-session";
import type { PdfDoc, PdfDocEvent, PdfDocState, PdfTileHandle } from "./doc";
import { mountPdfView } from "./view";

function makeFakeDoc(initial: PdfDocState = "loading"): {
  doc: PdfDoc;
  setState(next: PdfDocState, error?: string): void;
  setPages(pages: readonly (readonly [number, number])[]): void;
  listenersCount(): number;
} {
  let state: PdfDocState = initial;
  let error = "";
  let pages: readonly (readonly [number, number])[] =
    initial === "ready" ? [[595, 842], [595, 842]] : [];
  const subs = new Set<(ev: PdfDocEvent) => void>();

  const doc: PdfDoc = {
    key: "test.pdf",
    get state() {
      return state;
    },
    get error() {
      return error;
    },
    get pageCount() {
      return pages.length;
    },
    get pages() {
      return pages;
    },
    get maxW() {
      return pages.reduce((m, [w]) => Math.max(m, w), 0);
    },
    outline: async () => [],
    text: async () => [],
    tile(): PdfTileHandle {
      return { promise: Promise.resolve(null), cancel: () => {} };
    },
    subscribe(listener) {
      subs.add(listener);
      return () => {
        subs.delete(listener);
      };
    },
    release() {},
  };

  return {
    doc,
    setState(next, err = "") {
      state = next;
      error = err;
      if (next === "ready" && pages.length === 0) pages = [[595, 842], [595, 842]];
      for (const s of [...subs]) s("state");
    },
    setPages(next) {
      pages = next;
      for (const s of [...subs]) s("sizes");
    },
    listenersCount: () => subs.size,
  };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("editors/pdf/view", () => {
  it("mostra gli stati loading, failed (con/senza openExternal), password senza campo, e ready", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const fake = makeFakeDoc("loading");
    const retry = vi.fn();
    const openExternal = vi.fn();

    const handle = mountPdfView(host, {
      title: "manuale.pdf",
      documentId: "Libri/manuale.pdf",
      doc: fake.doc,
      annotations: null,
      openExternal,
      retry,
    });

    expect(host.querySelector(".pdv-wait")).not.toBeNull();
    expect(host.querySelector<HTMLButtonElement>(".pdv-bar button")?.disabled).toBe(true);

    // Failed con openExternal
    fake.setState("failed", "File danneggiato");
    expect(host.querySelector(".pdv-fail b")).not.toBeNull();
    const retryBtn = host.querySelector<HTMLButtonElement>('[data-pdv="retry"]');
    const extBtn = host.querySelector<HTMLButtonElement>('[data-pdv="external"]');
    expect(retryBtn).not.toBeNull();
    expect(extBtn).not.toBeNull();
    retryBtn!.click();
    extBtn!.click();
    expect(retry).toHaveBeenCalledTimes(1);
    expect(openExternal).toHaveBeenCalledTimes(1);

    // Password: senza campo input, con openExternal
    fake.setState("password");
    expect(host.querySelector(".pdv-fail input")).toBeNull();
    expect(host.querySelector('[data-pdv="external"]')).not.toBeNull();

    // Ready: vassoio abilitato e stato nascosto
    fake.setState("ready");
    expect(host.querySelector<HTMLElement>(".pdv-state")?.hidden).toBe(true);
    expect(host.querySelector<HTMLButtonElement>(".pdv-bar button")?.disabled).toBe(false);
    expect(host.querySelector(".pdv-pg span")?.textContent).toBe("/ 2");

    handle.destroy();
    expect(fake.listenersCount()).toBe(0);
    expect(host.querySelector(".pdv")).toBeNull();
  });

  it("nasconde 'Apri con un'altra app' quando openExternal è null", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const fake = makeFakeDoc("failed");

    const handle = mountPdfView(host, {
      title: "manuale.pdf",
      documentId: "Libri/manuale.pdf",
      doc: fake.doc,
      annotations: null,
      openExternal: null,
      retry: () => {},
    });

    expect(host.querySelector('[data-pdv="retry"]')).not.toBeNull();
    expect(host.querySelector('[data-pdv="external"]')).toBeNull();

    fake.setState("password");
    expect(host.querySelector('[data-pdv="external"]')).toBeNull();
    handle.destroy();
  });

  it("Spazio su un pulsante della barra lo preme, altrove scorre, sulle pagine resta al browser", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const fake = makeFakeDoc("ready");
    const handle = mountPdfView(host, {
      title: "manuale.pdf",
      documentId: "Libri/manuale.pdf",
      doc: fake.doc,
      annotations: null,
      openExternal: null,
      retry: () => {},
    });
    const scroll = host.querySelector<HTMLElement>(".pdv-scroll")!;
    expect(scroll.getAttribute("role")).toBe("region");
    const scrollBy = vi.fn();
    scroll.scrollBy = scrollBy as unknown as typeof scroll.scrollBy;

    const button = host.querySelector<HTMLButtonElement>(".pdv-bar button")!;
    const onButton = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
    button.dispatchEvent(onButton);
    expect(onButton.defaultPrevented).toBe(false);
    expect(scrollBy).not.toHaveBeenCalled();

    const onStage = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
    host.querySelector<HTMLElement>(".pdv-bar")!.dispatchEvent(onStage);
    expect(onStage.defaultPrevented).toBe(true);
    expect(scrollBy).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(scroll);

    const onPages = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
    scroll.dispatchEvent(onPages);
    expect(onPages.defaultPrevented).toBe(false);
    expect(scrollBy).toHaveBeenCalledTimes(1);
    handle.destroy();
  });

  it("disegna le annotazioni di un .fubann sulla pagina giusta", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const fake = makeFakeDoc("ready");
    const fubann = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" fub:annotates="manuale.pdf">
      <g fub:kind="pdf-page" fub:page="1" transform="translate(0 0)">
        <rect id="r1" x="10" y="20" width="80" height="40" fill="none" stroke="#d2332b" stroke-width="2" />
      </g>
    </svg>`;
    const session = createAnnotationSession({
      pdfId: "Libri/manuale.pdf",
      initialSource: fubann,
    });

    const handle = mountPdfView(host, {
      title: "manuale.pdf",
      documentId: "Libri/manuale.pdf",
      doc: fake.doc,
      annotations: session,
      openExternal: null,
      retry: () => {},
    });

    const page1 = host.querySelector('.pdv-page[data-n="1"]');
    expect(page1).not.toBeNull();
    expect(page1?.querySelector(".pdv-ann rect")).not.toBeNull();

    handle.destroy();
    session.dispose();
  });

  it("mostra lo sfondo sicuro .fubann con blob: URL revocato allo smontaggio e disegna le icone della ricerca", () => {
    const life = openLifetime();
    mountFrameIcons(life);
    const revokeSpy = vi.spyOn(URL, "revokeObjectURL");
    const host = document.createElement("div");
    document.body.append(host);
    const fake = makeFakeDoc("ready");
    const fubann = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" fub:annotates="manuale.pdf">
      <g id="p0001" fub:page="1" fub:page-size="595 842">
        <path id="evidenziato" fub:tool="highlighter" d="M60 88 L332 88 L332 118 L60 118 Z" fill="#f0e442" fill-opacity="0.4"/>
      </g>
    </svg>`;
    const session = createAnnotationSession({
      pdfId: "Libri/manuale.pdf",
      initialSource: fubann,
    });

    const handle = mountPdfView(host, {
      title: "manuale.pdf",
      documentId: "Libri/manuale.pdf",
      doc: fake.doc,
      annotations: session,
      openExternal: null,
      retry: () => {},
    });

    const backdrop = host.querySelector<HTMLImageElement>('.pdv-page[data-n="1"] img.pdv-backdrop');
    expect(backdrop).not.toBeNull();
    expect(backdrop!.src).toMatch(/^blob:/);
    expect(backdrop!.src).not.toContain("<svg");

    expect(host.querySelector('[data-pdv="prev"] svg')?.getAttribute("data-icon")).toBe("pdf-caret-up");
    expect(host.querySelector('[data-pdv="next"] svg')?.getAttribute("data-icon")).toBe("caret-down");

    const blobUrl = backdrop!.src;
    handle.destroy();
    expect(revokeSpy).toHaveBeenCalledWith(blobUrl);
    revokeSpy.mockRestore();
    session.dispose();
    life.close();
  });
});
