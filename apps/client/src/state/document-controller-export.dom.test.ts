// @vitest-environment happy-dom
//
// Stampa ed esportazione leggono la nota dal disco: con un salvataggio
// fallito il PDF uscirebbe col testo di prima, e chi lo riceve non lo sa.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FakeHost } from "../host/fake";
import { appendToTextEditor, mountedTextEditors } from "../editors/text/test-support";
import { waiter } from "../test-wait";

vi.setConfig({ testTimeout: 60_000 });

const box = vi.hoisted(() => ({
  host: null as FakeHost | null,
}));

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
          (now().api as unknown as Record<string, (...a: unknown[]) => unknown>)[name]!(...args),
      },
    ),
    onKernelEvent: (handler: Parameters<FakeHost["module"]["onKernelEvent"]>[0]) =>
      now().onKernelEvent(handler),
    onClose: (first: () => Promise<boolean>, onFailure: (reason: unknown) => void) =>
      now().onClose(first, onFailure),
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

let activeStop: (() => void) | null = null;

async function settle(rounds = 6): Promise<void> {
  for (let i = 0; i < rounds; i += 1) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
}

const waitFor = waiter(3000);

async function start(notes: Record<string, string> = {}): Promise<FakeHost> {
  vi.resetModules();
  const host = createFakeHost({
    file: { "Benvenuto.md": "# Benvenuto\n", "Altra.md": "# Altra\n", ...notes },
  });
  box.host = host;
  const body = /<body[^>]*>([\s\S]*)<\/body>/.exec(rawHtml);
  if (!body) throw new Error("index.html non ha un body");
  document.body.innerHTML = body[1]!.replace(/<script[\s\S]*?<\/script>/g, "");
  const main = await import("../main");
  activeStop = await main.startup;
  await settle();
  return host;
}

async function open(doc: string): Promise<void> {
  const { openDocument } = await import("../panels/document");
  await openDocument(doc);
  await settle();
}

const { createFakeHost } = await import("../host/fake");
const rawHtml = (await import("../../index.html?raw")).default;

const NOTE = "Benvenuto.md";

describe("una nota che non si salva non si stampa e non si esporta", () => {
  let repairWrite: (() => void) | null = null;

  beforeEach(() => {
    document.body.innerHTML = "";
    localStorage.clear();
  });

  afterEach(async () => {
    repairWrite?.();
    repairWrite = null;
    (await import("./document-session")).documentSessions.closeAll();
    activeStop?.();
    activeStop = null;
  });

  /// La nota aperta, con testo battuto che il disco rifiuta.
  async function unsavedNote() {
    const host = await start();
    await open(NOTE);
    const { documentSessions: sessions } = await import("./document-session");
    await waitFor("l'editor della nota", () => mountedTextEditors().length > 0);
    repairWrite = host.fault("writeDocument", "disco pieno");
    appendToTextEditor("\ntesto non salvato");
    await waitFor("il testo nella sessione", () => sessions.isDirty(NOTE));
    const parts = await import("./document-controller-export");
    const printed = () => JSON.stringify(host.calls).includes("render_print");
    return { parts, printed };
  }

  const told = () => document.body.textContent?.includes("«Benvenuto» non si è salvato") === true;

  it("lo spazio «Esporta in PDF» non si apre, e l'avviso nomina la nota", async () => {
    const { parts, printed } = await unsavedNote();
    const { layout } = await import("./layout");
    const { panes } = await import("./document-controller-state");
    await parts.presentExport(panes.get(layout.focus)!, NOTE);
    await waitFor("l'avviso", told);
    expect(parts.openExport).toBeNull();
    expect(printed()).toBe(false);
  });

  it("su più note basta una che non si salva", async () => {
    const { parts, printed } = await unsavedNote();
    await parts.presentBookExport(["Altra.md", NOTE], "Scelta");
    await waitFor("l'avviso", told);
    expect(printed()).toBe(false);
  });

  it("la stampa non parte", async () => {
    const { printed } = await unsavedNote();
    const { layout } = await import("./layout");
    const { panes } = await import("./document-controller-state");
    const { presentPrint } = await import("./document-controller-modes");
    await presentPrint(panes.get(layout.focus)!, NOTE);
    await waitFor("l'avviso", told);
    expect(printed()).toBe(false);
  });

  it("chi segue la nota o la esporta da fuori riceve il motivo", async () => {
    const { parts } = await unsavedNote();
    await expect(parts.saveForPrint([NOTE])).rejects.toThrow("«Benvenuto» non si è salvato");
    repairWrite?.();
    repairWrite = null;
    await expect(parts.saveForPrint([NOTE])).resolves.toBeUndefined();
  });
});

describe("lo spazio «Esporta in PDF» e il predefinito", () => {
  afterEach(async () => {
    (await import("./document-controller-export")).closeExportSpaces();
    (await import("./document-session")).documentSessions.closeAll();
    activeStop?.();
    activeStop = null;
  });

  it("un predefinito che non si legge si dice aprendo lo spazio, col profilo che vale al suo posto", async () => {
    const host = await start();
    await open(NOTE);
    const api = host.module.api;
    const invoke = api.invokeCommand.bind(api);
    vi.spyOn(api, "invokeCommand").mockImplementation(async (command, ...rest) => {
      if (command !== "pdf.profiles") return invoke(command, ...rest);
      const payload = { profiles: [], vault_default: null, type_default: null, note_type: null, effective: { id: "", from: "default" }, default_unreadable: ["vault"] };
      return { notify: null, effect: { kind: "custom", ns: "fub.pdf.profiles", payload }, undo: null } as never;
    });
    const parts = await import("./document-controller-export");
    const { layout } = await import("./layout");
    const { panes } = await import("./document-controller-state");
    await parts.presentExport(panes.get(layout.focus)!, NOTE);
    expect(parts.openExport).not.toBeNull();
    await waitFor("l'avviso", () => document.body.textContent?.includes("La nota si apre con «Di serie»: il profilo predefinito non si legge") === true);
  });
});
