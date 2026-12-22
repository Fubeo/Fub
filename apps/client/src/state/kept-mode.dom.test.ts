// @vitest-environment happy-dom
//
// Una superficie che non prende la modalità chiesta (il foglio con una formula
// rifiutata) lo dice, anche tardi: la shell vera, contro l'host finto, rimette
// il pulsante e la modalità ricordata.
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

const FILES: Record<string, string> = { "Uno.md": "# Uno\n", "Due.md": "# Due\n" };

async function settle(rounds = 6): Promise<void> {
  for (let i = 0; i < rounds; i += 1) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
}

async function quiet(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await settle();
}

async function start(): Promise<void> {
  vi.resetModules();
  box.host = createFakeHost({ file: FILES });
  const body = /<body[^>]*>([\s\S]*)<\/body>/.exec(rawHtml);
  if (!body) throw new Error("index.html non ha un body");
  document.body.innerHTML = body[1].replace(/<script[\s\S]*?<\/script>/g, "");
  const main = await import("../main");
  activeStop = await main.startup;
  await quiet();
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

/// La modalità montata nel riquadro col fuoco.
const shownMode = () => document.querySelector<HTMLElement>("[data-mode]")?.dataset.mode;

/// Due note, `Uno.md` a fuoco in Scrittura, con la sua superficie che tiene da
/// parte le risposte invece di cambiare.
async function opened() {
  await start();
  const { openDocument, setMode } = await import("./document-controller");
  const { panes } = await import("./document-controller-state");
  const { layout } = await import("./layout");
  await openDocument("Uno.md");
  await quiet();
  const pane = panes.get(layout.focus)!;
  const surface = pane.surface!;
  const asked: { mode: string; kept: (mode: string) => void }[] = [];
  vi.spyOn(surface, "setMode").mockImplementation((mode, kept) => { asked.push({ mode, kept: kept! }); });
  const { selectedMode, toggleReading } = await import("./document-controller-modes");
  return { openDocument, setMode, toggleReading, pane, asked, remembered: () => selectedMode(pane)?.id };
}

describe("la superficie tiene la modalità di prima", () => {
  it("il riquadro torna a dirla, la ricorda, e il primo Mod+E chiede di nuovo la lettura", async () => {
    const { setMode, toggleReading, asked, remembered } = await opened();
    await setMode("reading");
    expect(shownMode()).toBe("reading");
    asked[0]!.kept("live_preview");
    await quiet();
    expect(shownMode()).toBe("live_preview");
    expect(remembered()).toBe("live_preview");
    await toggleReading();
    expect(asked.map(({ mode }) => mode)).toEqual(["reading", "reading"]);
    expect(shownMode()).toBe("reading");
  });

  it("detta tardi, dopo un'altra scelta, non cambia niente", async () => {
    const { setMode, asked, remembered } = await opened();
    await setMode("reading");
    await setMode("source");
    asked[0]!.kept("live_preview");
    await quiet();
    expect(shownMode()).toBe("source");
    // Anche se la scelta di adesso è la stessa di allora.
    await setMode("reading");
    asked[0]!.kept("live_preview");
    await quiet();
    expect(shownMode()).toBe("reading");
    expect(remembered()).toBe("reading");
  });

  it("detta tardi, col riquadro su un altro documento, non cambia niente", async () => {
    const { openDocument, setMode, asked, remembered } = await opened();
    await setMode("reading");
    await openDocument("Due.md");
    await quiet();
    const before = shownMode();
    asked[0]!.kept("live_preview");
    await quiet();
    expect(shownMode()).toBe(before);
    expect(remembered()).toBe("reading");
  });

  it("una modalità che la superficie non ha non si prende", async () => {
    const { setMode, asked } = await opened();
    await setMode("reading");
    asked[0]!.kept("nessuna");
    await quiet();
    expect(shownMode()).toBe("reading");
  });
});
