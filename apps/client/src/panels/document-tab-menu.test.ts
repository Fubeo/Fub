// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FakeHost } from "../host/fake";
import { waiter } from "../test-wait";

vi.setConfig({ testTimeout: 20_000 });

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
  const { openDocument } = await import("./document");
  await openDocument(doc);
  await settle();
}

const { createFakeHost } = await import("../host/fake");
const rawHtml = (await import("../../index.html?raw")).default;

/// Il menu di una scheda e la domanda «Nuova pila» restano aperti quanto si
/// vuole: intanto una sincronizzazione può togliere o spostare una scheda, e la
/// voce scelta deve agire su quella del menu, non su chi ne ha preso il posto.
describe("il menu di una scheda, quando le schede cambiano sotto", () => {
  beforeEach(() => {
    activeStop?.();
    activeStop = null;
    document.body.innerHTML = "";
    localStorage.clear();
  });

  afterEach(async () => {
    (await import("../ui/menu")).closeContextMenu();
    activeStop?.();
    activeStop = null;
  });

  const NOTES = ["Uno.md", "Due.md", "Tre.md", "Quattro.md"];

  /// Quattro schede aperte, col menu di `doc` a schermo.
  async function menuOf(doc: string) {
    await start(Object.fromEntries(NOTES.map((each) => [each, `# ${each}\n`])));
    const layout = await import("../state/layout");
    const { synchronize } = await import("../state/document-controller");
    const pane = layout.layout.focus;
    for (const each of NOTES) await open(each);
    const docs = () => layout.layout.panes[pane]!.tabs.map((tab) => (tab.k === "doc" ? tab.doc : tab.k));
    for (let at = docs().length - 1; at >= 0; at -= 1) if (!NOTES.includes(docs()[at]!)) layout.closeTab(pane, at);
    await synchronize();
    await settle();
    expect(docs()).toEqual(NOTES);
    const tab = [...document.querySelectorAll<HTMLElement>('[role="tab"][data-index]')][NOTES.indexOf(doc)]!;
    tab.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    const { t } = await import("../i18n/strings");
    const pick = async (label: string): Promise<void> => {
      const item = [...document.querySelectorAll<HTMLButtonElement>("#context-menu button")]
        .find((each) => each.querySelector(".menu-label")?.textContent === label);
      expect(item, label).toBeDefined();
      item!.click();
      await settle();
    };
    return { layout, pane, docs, pick, t };
  }

  it("«Chiudi» chiude la sua, non quella che ne ha preso il posto", async () => {
    const { layout, pane, docs, pick, t } = await menuOf("Due.md");
    layout.closeTab(pane, 0);
    await pick(t("tabmenu.close"));
    await waitFor("la scheda chiusa", () => docs().length === 2);
    expect(docs()).toEqual(["Tre.md", "Quattro.md"]);
  });

  it("«Chiudi le altre» tiene la sua", async () => {
    const { layout, pane, docs, pick, t } = await menuOf("Due.md");
    layout.closeTab(pane, 0);
    await pick(t("tabmenu.close_others"));
    await waitFor("le altre chiuse", () => docs().length === 1);
    expect(docs()).toEqual(["Due.md"]);
  });

  it("«Appuntata» appunta la sua", async () => {
    const { layout, pane, pick, t } = await menuOf("Tre.md");
    layout.closeTab(pane, 0);
    await pick(t("tabmenu.pinned"));
    expect(layout.layout.panes[pane]!.tabs.filter((tab) => tab.pinned)).toEqual([{ k: "doc", doc: "Tre.md", pinned: true }]);
  });

  it("se la sua non c'è più, non tocca le altre", async () => {
    const { layout, pane, docs, pick, t } = await menuOf("Due.md");
    layout.closeTab(pane, 1);
    await pick(t("tabmenu.close"));
    await settle();
    expect(docs()).toEqual(["Uno.md", "Tre.md", "Quattro.md"]);
  });

  it("se la sua non c'è più, «Dividi a destra» e «Copia il percorso» non fanno niente", async () => {
    const { layout, pane, pick, t } = await menuOf("Due.md");
    const clipboard = await import("../platform/clipboard");
    const copied = vi.spyOn(clipboard, "writeClipboardText").mockResolvedValue(undefined);
    layout.closeTab(pane, 1);
    await pick(t("tabmenu.split_right"));
    expect(Object.keys(layout.layout.panes)).toEqual([pane]);
    const tab = [...document.querySelectorAll<HTMLElement>('[role="tab"][data-index]')][2]!;
    tab.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    layout.closeTab(pane, 2);
    await pick(t("tabmenu.copy_path"));
    expect(copied).not.toHaveBeenCalled();
  });
});
