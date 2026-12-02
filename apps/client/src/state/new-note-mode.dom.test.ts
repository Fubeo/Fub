// @vitest-environment happy-dom
//
// La nota nuova nella modalità di serie (UX-4802), sulla shell vera contro
// l'host finto: Ctrl+N (`shell.note.new`) da un riquadro rimasto in Sorgente
// apre la nota in Scrittura, col campo del titolo, come «Nota» del «+».
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeHost } from "../host/fake";
import type { SettingEntry } from "../host/contract";
import { waiter } from "../test-wait";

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

const FILES: Record<string, string> = { "Benvenuto.md": "# Benvenuto\n" };

async function settle(rounds = 6): Promise<void> {
  for (let i = 0; i < rounds; i += 1) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
}

async function quiet(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await settle();
}

const waitFor = waiter(5000);

async function start(settings: SettingEntry[] = []): Promise<void> {
  vi.resetModules();
  box.host = createFakeHost({ file: FILES, settings });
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

/// Apre la nota di prova, fa partire Ctrl+N e aspetta la nota nuova.
async function newNoteFrom(mode: string | null): Promise<void> {
  const { state } = await import("./store");
  const { openDocument, setMode } = await import("./document-controller");
  const registry = await import("../ui/commands");
  await openDocument("Benvenuto.md");
  await quiet();
  if (mode !== null) {
    await setMode(mode);
    await quiet();
  }
  void registry.allCommands().find((entry) => entry.id === "shell.note.new")!.run!();
  await waitFor("la nota nuova si apre", () => state.currentDoc !== null && state.currentDoc !== "Benvenuto.md");
  await quiet();
}

describe("la nota nuova", () => {
  it("Ctrl+N da un riquadro in Sorgente apre la nota in Scrittura, col titolo", async () => {
    await start();
    const { openDocument, setMode } = await import("./document-controller");
    await openDocument("Benvenuto.md");
    await quiet();
    await setMode("source");
    await quiet();
    expect(shownMode()).toBe("source");
    expect(document.querySelector(".cm-fub-page-title")).toBeNull();

    await newNoteFrom(null);
    await waitFor("la Scrittura si monta", () => shownMode() === "live_preview");
    await waitFor("il campo del titolo c'è", () => document.querySelector(".cm-fub-page-title") !== null);
  });

  it("con la Sorgente scelta per i riquadri nuovi, la nota nuova resta in Sorgente", async () => {
    await start([{
      spec: {
        key: "editor.default-mode",
        label: "Modalità",
        description: "",
        group: "",
        scope: "machine",
        kind: { kind: "text", default: "live_preview" },
        program_writable: false,
      },
      value: "source",
      source: "machine",
    } as SettingEntry]);
    await newNoteFrom("live_preview");
    expect(shownMode()).toBe("source");
  });
});
