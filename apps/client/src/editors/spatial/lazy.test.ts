// @vitest-environment happy-dom
// La superficie del disegno caricata quando serve: ciò che la shell dice prima
// che il codice arrivi raggiunge la superficie vera, e un caricamento fallito
// lascia il testo alla sessione e lo dice.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorSurface } from "../core/registry";
import { createFakeHost, type FakeHost } from "../../host/fake";
import { notify } from "../../ui/notify";
import { mountDrawingSurface, mountPdfSurfaceLazily, mountVectorSurfaceLazily } from "./lazy";
import { doc } from "./scene/test-support";
import { LAYER } from "./tools/test-support";

vi.mock("../../ui/notify", () => ({ notify: vi.fn() }));

// La superficie vera chiede all'host il livello e la griglia: risponde il finto.
const box = vi.hoisted(() => ({ host: null as FakeHost | null }));

vi.mock("../../host/ipc", () => {
  const now = () => {
    if (!box.host) throw new Error("l'host finto non è stato montato");
    return box.host.module;
  };
  return {
    api: new Proxy(
      {},
      {
        get: (_t, name: string) => (...args: unknown[]) =>
          (now().api as unknown as Record<string, (...a: unknown[]) => unknown>)[name](...args),
      },
    ),
    onKernelEvent: (handler: (n: unknown) => void) => now().onKernelEvent(handler as never),
  };
});

type SurfaceModule = typeof import("./surface");

const SOURCE = doc(
  `<title>Casa</title>${LAYER}<rect id="o1a2b3c4d" x="60" y="60" width="20" height="20" fill="none" stroke="#000000" stroke-width="2"/></g>`,
);
const FOREIGN = SOURCE.replace(' fub:version="1"', "");

let parent: HTMLElement;
let surface: EditorSurface | null;
let loader: { resolve(module: SurfaceModule): void; reject(error: unknown): void };

function mount(compact = false): EditorSurface {
  const promise = new Promise<SurfaceModule>((resolve, reject) => {
    loader = { resolve, reject };
  });
  surface = mountVectorSurfaceLazily(
    { paneId: "p1", documentId: "disegni/casa.svg", parent, ...(compact ? { compact: true } : {}) },
    { onChange: () => {}, onSelectionChange: () => {} },
    () => promise,
  );
  return surface;
}

/// Il codice arriva, e la superficie si monta.
async function arrive(): Promise<void> {
  loader.resolve(await import("./surface"));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

async function fail(error: unknown): Promise<void> {
  loader.reject(error);
  await new Promise((resolve) => setTimeout(resolve, 0));
}

const at = (text: string, marker: string): number => new TextEncoder().encode(text.slice(0, text.indexOf(marker))).length + 1;

beforeEach(() => {
  box.host = createFakeHost();
  parent = document.createElement("div");
  document.body.append(parent);
  surface = null;
  vi.mocked(notify).mockClear();
});

afterEach(() => {
  surface?.destroy();
  parent.remove();
});

describe("prima che il codice arrivi", () => {
  it("il riquadro aspetta, e tiene il testo della sessione", () => {
    const lazy = mount();
    // In un riquadro c'è anche «Sorgente», il testo del file.
    expect(lazy.modes.map((mode) => mode.id)).toEqual(["read", "draw", "svg-source"]);
    expect(lazy.defaultMode).toBe("read");
    // Gli export del profilo ci sono già: il menu del riquadro non aspetta il
    // codice del disegno.
    expect(lazy.exports?.map((offered) => offered.target)).toEqual(["draw.png", "draw.pdf"]);
    lazy.buffer!.setDoc(SOURCE);
    const pending = parent.querySelector<HTMLElement>(".vector-pending")!;
    expect(pending.getAttribute("aria-busy")).toBe("true");
    expect(pending.querySelector<HTMLElement>(".vector-notice")!.hidden).toBe(true);
    expect(lazy.buffer!.getDoc()).toBe(SOURCE);
    lazy.buffer!.syncDoc(FOREIGN);
    expect(lazy.buffer!.getDoc()).toBe(FOREIGN);
    expect(lazy.selections!()).toBeUndefined();
    expect(lazy.selectedText!()).toBeNull();
    lazy.focus!();
    expect(document.activeElement).toBe(pending);
    expect(() => lazy.setMode("source")).toThrow(RangeError);
  });

  it("modalità, sola lettura e fuoco passano alla superficie vera", async () => {
    const lazy = mount();
    lazy.buffer!.setDoc(FOREIGN);
    lazy.setMode("read");
    lazy.setReadOnly!(true);
    lazy.focus!();
    await arrive();
    expect(parent.querySelector(".vector-pending")).toBeNull();
    const root = parent.querySelector<HTMLElement>(".vector-surface")!;
    expect(root.dataset.mode).toBe("read");
    expect(lazy.buffer!.getDoc()).toBe(FOREIGN);
    // Il fuoco era nel segnaposto: passa alla parte che si vede, il palco.
    expect(root.querySelector(".vector-read")!.contains(document.activeElement)).toBe(true);
    lazy.setMode("draw");
    // In sola lettura un SVG estraneo non offre «Modifica».
    expect(root.querySelector<HTMLElement>(".vector-notice-action")!.hidden).toBe(true);
  });

  it("in una scheda (T46) «A tutta pagina» aspetta la superficie e le passa", async () => {
    expect(mount().setFullPage).toBeUndefined();
    surface!.destroy();
    const lazy = mount(true);
    // Una scheda non ha «Sorgente»: il testo si cambia dal riquadro.
    expect(lazy.modes.map((mode) => mode.id)).toEqual(["read", "draw"]);
    expect(() => lazy.setMode("svg-source")).toThrow(RangeError);
    lazy.buffer!.setDoc(SOURCE);
    lazy.setFullPage!(true);
    await arrive();
    const editor = parent.querySelector<HTMLElement>(".draw-editor")!;
    expect(editor.dataset.compact).toBe("");
    expect(editor.dataset.workspace).toBe("full");
    lazy.setFullPage!(false);
    expect(editor.dataset.workspace).toBe("simple");
  });

  it("un rimando aspetta la scena, e la sceglie", async () => {
    const lazy = mount();
    lazy.buffer!.setDoc(SOURCE);
    const point = at(SOURCE, "<rect");
    expect(lazy.reveal!({ span: { start: point, end: point } })).toBe(true);
    await arrive();
    expect(lazy.selectedText!()!.primary).toMatch(/^<rect id="o1a2b3c4d"/);
    expect(notify).not.toHaveBeenCalled();
  });

  it("un rimando che la scena non raggiunge lo dice con le parole della shell", async () => {
    const lazy = mount();
    lazy.buffer!.setDoc(SOURCE);
    const point = at(SOURCE, "<title>");
    expect(lazy.reveal!({ span: { start: point, end: point } })).toBe(true);
    await arrive();
    expect(notify).toHaveBeenCalledWith("Questa vista di casa non sa portare a quel punto.", "info");
  });

  it("chiuso prima, non monta niente", async () => {
    const lazy = mount();
    lazy.buffer!.setDoc(SOURCE);
    lazy.destroy();
    surface = null;
    await arrive();
    expect(parent.childElementCount).toBe(0);
  });
});

describe("dopo", () => {
  it("le schede dell'ispettore arrivano con la superficie, e chi le seguiva lo sa", async () => {
    const lazy = mount();
    lazy.buffer!.setDoc(SOURCE);
    let told = 0;
    lazy.panels!.subscribe(() => (told += 1));
    expect(lazy.panels!.list()).toEqual([]);
    expect(lazy.panels!.covers).toBeUndefined();
    await arrive();
    expect(told).toBeGreaterThan(0);
    expect(lazy.panels!.list().map((tab) => tab.id)).toContain("draw.layers");
    expect(lazy.panels!.covers).toEqual(["outline", "footnotes", "properties"]);
  });

  it("la banda di stato arriva con la superficie: prima non dice niente e non toglie le parole", async () => {
    const lazy = mount();
    lazy.buffer!.setDoc(SOURCE);
    let told = 0;
    lazy.status!.subscribe(() => (told += 1));
    expect(lazy.status!.counts).toBe(false);
    expect(lazy.status!.items()).toEqual([]);
    await arrive();
    expect(told).toBeGreaterThan(0);
    expect(lazy.status!.counts).toBe(true);
    // Lo zoom lo dice la banda in fondo al foglio, non la riga della finestra.
    expect(document.querySelector('.draw-banda:not([hidden]) [data-banda="zoom"]')?.textContent).toMatch(/\d+ %/);
  });

  it("il chip dello stato arriva con la superficie: prima non dice niente, e chi lo seguiva lo sa", async () => {
    const lazy = mount();
    lazy.buffer!.setDoc(SOURCE);
    let told = 0;
    lazy.standing!.subscribe(() => (told += 1));
    expect(lazy.standing!.current()).toBeNull();
    await arrive();
    expect(told).toBeGreaterThan(0);
    // Senza la sessione del documento il motore non si apre: le parti non si
    // sanno, e il chip non c'è.
    expect(lazy.standing!.current()).toBeNull();
    const before = told;
    lazy.setMode("read");
    expect(told).toBeGreaterThan(before);
  });

  it("tutto passa alla superficie vera", async () => {
    const lazy = mount();
    await arrive();
    lazy.buffer!.setDoc(SOURCE);
    expect(parent.querySelectorAll(".vector-surface")).toHaveLength(1);
    expect(parent.querySelector(".draw-surface [data-scene-id='o1a2b3c4d']")).not.toBeNull();
    lazy.buffer!.syncDoc(SOURCE.replace('x="60"', 'x="70"'));
    expect(lazy.buffer!.getDoc()).toContain('x="70"');
    lazy.focus!();
    expect(document.activeElement).toBe(parent.querySelector(".draw-surface"));
    lazy.destroy();
    surface = null;
    expect(parent.childElementCount).toBe(0);
  });

  it("un caricamento fallito lo dice, e il testo resta della sessione", async () => {
    const lazy = mount();
    lazy.buffer!.setDoc(SOURCE);
    await fail(new Error("rete assente"));
    const pending = parent.querySelector<HTMLElement>(".vector-pending")!;
    expect(pending.hasAttribute("aria-busy")).toBe(false);
    expect(pending.querySelector<HTMLElement>(".vector-notice")!.hidden).toBe(false);
    expect(pending.querySelector(".vector-notice-text")!.textContent).toBe(
      "L’editor del disegno non si è caricato: rete assente. «Apri come sorgente» ne mostra il testo.",
    );
    expect(notify).toHaveBeenCalledWith("rete assente", "guasto");
    lazy.buffer!.syncDoc(FOREIGN);
    expect(lazy.buffer!.getDoc()).toBe(FOREIGN);
  });
});

describe("la finestra «Esporta»", () => {
  it("prima che il codice arrivi non si apre; dopo è quella della superficie vera", async () => {
    box.host = createFakeHost();
    const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
    const lazy = mount();
    lazy.buffer!.setDoc(SOURCE);
    expect(lazy.exportWindow!.available()).toBe(false);
    expect(await lazy.exportWindow!.open()).toBeNull();
    await arrive();
    await settle();
    expect(lazy.exportWindow!.available()).toBe(true);
    const opening = lazy.exportWindow!.open();
    await settle();
    const modal = document.querySelector<HTMLElement>(".modale .draw-export")!;
    expect(modal.querySelector("h2")!.textContent).toBe("Esporta «Casa»");
    [...modal.querySelectorAll("button")].find((button) => button.textContent === "Annulla")!.click();
    expect(await opening).toBeNull();
    for (const each of document.querySelectorAll(".modale")) each.remove();
  });
});

describe("il file che cambia nome", () => {
  it("prima che il codice arrivi: la superficie nasce col nome nuovo", async () => {
    const lazy = mount();
    lazy.buffer!.setDoc(SOURCE);
    lazy.followRename!("altrove/villa.svg");
    const nomi: string[] = [];
    const vero = await import("./surface");
    loader.resolve({ ...vero, mountVectorSurface: (context, options) => {
      nomi.push(context.documentId);
      return vero.mountVectorSurface(context, options);
    } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(nomi).toEqual(["altrove/villa.svg"]);
  });

  it("dopo: resta montata, e le immagini si cercano dal nome nuovo", async () => {
    const url = vi.fn(async (_path: string, _from: string) => null);
    surface = mountDrawingSurface(
      "vector",
      { paneId: "p1", documentId: "disegni/casa.svg", parent },
      { onChange: () => {}, onSelectionChange: () => {}, drawingImages: { url, read: vi.fn() } } as never,
    );
    const con = (name: string): string => SOURCE.replace("</g>", `<image id="o5a5a5a5a" x="0" y="0" width="9" height="9" href="${name}"/></g>`);
    surface.buffer!.setDoc(con("uno.png"));
    await vi.waitFor(() => expect(url).toHaveBeenCalled(), 20_000);
    expect(url.mock.lastCall!.slice(0, 2)).toEqual(["uno.png", "disegni/casa.svg"]);
    const root = parent.querySelector(".vector-surface");
    surface.followRename!("altrove/villa.svg");
    url.mockClear();
    surface.buffer!.syncDoc(con("due.png"));
    await vi.waitFor(() => expect(url).toHaveBeenCalled(), 5_000);
    expect(url.mock.lastCall!.slice(0, 2)).toEqual(["due.png", "altrove/villa.svg"]);
    expect(parent.querySelector(".vector-surface")).toBe(root);
  }, 30_000);

  it("le annotazioni di un PDF non lo seguono: la shell le rimonta", () => {
    surface = mountPdfSurfaceLazily(
      { paneId: "p1", documentId: "carte/atto.pdf", parent },
      { onChange: () => {}, onSelectionChange: () => {} } as never,
      () => new Promise(() => {}),
    );
    expect(surface.followRename).toBeUndefined();
  });
});
