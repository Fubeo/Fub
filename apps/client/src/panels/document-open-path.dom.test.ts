// @vitest-environment happy-dom
//
// `openPath`, il collegamento di una scheda della lavagna o di un disegno
// (`onOpenPath`), e il clic su un wikilink a un file che manca, sulla shell
// vera contro l'host finto.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeHost } from "../host/fake";

vi.setConfig({ testTimeout: 20_000 });

const box = vi.hoisted(() => ({ host: null as FakeHost | null }));

let activeStop: (() => void) | null = null;

vi.mock("../host/ipc", () => {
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
    onClose: (first: () => Promise<boolean>, onFailure: (reason: unknown) => void) => now().onClose(first, onFailure),
    window: {
      minimize: async () => {},
      toggleMaximize: async () => {},
      close: async () => {},
      isMaximized: async () => false,
      setTitle: async () => {},
      onResize: async () => async () => {},
    },
  };
});

vi.mock("../host/dialog", () => ({
  confirm: () => Promise.resolve(true),
  pickFolder: () => Promise.resolve("/vault"),
  pickFile: () => Promise.resolve(null),
}));

const { createFakeHost } = await import("../host/fake");
const rawHtml = (await import("../../index.html?raw")).default;

// pdf.js finto: una pagina che si rende senza disegnare niente.
vi.mock("pdfjs-dist/build/pdf.min.mjs", () => {
  const page = {
    getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }),
    render: () => ({ promise: Promise.resolve(), cancel: () => {} }),
    getTextContent: async () => ({ items: [] }),
  };
  return {
    version: "6.3.289",
    GlobalWorkerOptions: { workerSrc: "" },
    getDocument: () => ({
      promise: Promise.resolve({ numPages: 5, getPage: async () => page, destroy: async () => {} }),
      destroy: async () => {},
    }),
  };
});

const GUIDA = "Manuali/guida.pdf";
const ARCHIVIO = "Manuali/dati.zip";
const NOTA = "Nota.md";

async function settle(rounds = 6): Promise<void> {
  for (let i = 0; i < rounds; i += 1) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
}

async function quiet(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await settle();
}

async function start(): Promise<FakeHost> {
  vi.resetModules();
  const host: FakeHost = createFakeHost({
    file: { "Benvenuto.md": "# Benvenuto\n", [NOTA]: "# Nota\n\nVedi [[foto.png]].\n" },
    resources: {
      [GUIDA]: { bytes: new TextEncoder().encode("test"), mime: "application/pdf" },
      [ARCHIVIO]: { bytes: new TextEncoder().encode("test"), mime: "application/zip" },
    },
  });
  box.host = host;
  const body = /<body[^>]*>([\s\S]*)<\/body>/.exec(rawHtml);
  if (!body) throw new Error("index.html non ha un body");
  document.body.innerHTML = body[1].replace(/<script[\s\S]*?<\/script>/g, "");
  const main = await import("../main");
  activeStop = await main.startup;
  await quiet();
  return host;
}

beforeEach(() => {
  activeStop?.();
  activeStop = null;
  document.body.innerHTML = "";
  localStorage.clear();
});

afterEach(() => {
  activeStop?.();
  activeStop = null;
  vi.restoreAllMocks();
});

describe("il percorso di una scheda, col punto", () => {
  /// La pagina che il visore del PDF dice di mostrare.
  const page = () => document.querySelector<HTMLInputElement>(".pane.focus .pdv-pg input")?.value;

  it("un PDF con #page=3 si apre a quella pagina, e già aperto ci va", async () => {
    await start();
    const { openPath } = await import("../state/document-controller");
    await openPath(`/${GUIDA}#page=3`, "Benvenuto.md");
    const { activeDoc, panes } = await import("../state/layout");
    expect(activeDoc()).toBe(GUIDA);
    expect(panes()).toHaveLength(1);
    await vi.waitFor(() => expect(page()).toBe("3"), 3000);
    await openPath(`/${GUIDA}#page=4`, "Benvenuto.md");
    await vi.waitFor(() => expect(page()).toBe("4"), 3000);
  });

  it("un file senza visualizzatore lascia il riquadro com'è e lo dice, come dall'esploratore", async () => {
    await start();
    const { openPath, openPathBeside } = await import("../state/document-controller");
    const { activeDoc, panes } = await import("../state/layout");
    const before = activeDoc();
    for (const open of [openPath, openPathBeside]) {
      await open(`/${ARCHIVIO}`, "Benvenuto.md");
      await quiet();
      expect(activeDoc()).toBe(before);
      expect(panes()).toHaveLength(1);
      await vi.waitFor(() => expect(document.body.textContent).toContain("Fub non ha un visualizzatore per dati.zip"), 3000);
    }
  });
});

describe("un wikilink a un file che manca", () => {
  it("il clic non crea una nota, e lo dice", async () => {
    await start();
    await (await import("./document")).openDocument(NOTA);
    await quiet();
    const pane = document.querySelector<HTMLElement>(".pane:not([hidden])")!;
    pane.querySelector<HTMLButtonElement>(".mode-btn")!.click();
    await quiet();
    const modes = [...document.querySelectorAll<HTMLElement>("#context-menu [role=menuitemradio]")];
    modes.find((item) => item.querySelector(".menu-label")?.textContent === "Lettura")!.click();
    const link = () => document.querySelector<HTMLElement>("a.wikilink[data-wikilink-page='foto.png']");
    await vi.waitFor(() => expect(link()).not.toBeNull(), { timeout: 5000 });
    link()!.click();
    await vi.waitFor(() => expect(document.body.textContent).toContain("Il documento di destinazione non esiste"), { timeout: 5000 });
    await quiet();
    // La nota creata si aprirebbe qui.
    expect((await import("../state/layout")).activeDoc()).toBe(NOTA);
  });
});
