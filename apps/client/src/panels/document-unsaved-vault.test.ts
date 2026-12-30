// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FakeHost } from "../host/fake";
import { appendToTextEditor, mountedTextEditors } from "../editors/text/test-support";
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

describe("«Modifiche non salvate» ritirata al cambio vault o allo smontaggio", () => {
  type Sessions = typeof import("../state/document-session").documentSessions;
  const BENVENUTO = "Benvenuto.md";
  const TYPED = "testo non salvato";
  let repairWrite: (() => void) | null = null;
  let repairDraft: (() => void) | null = null;

  beforeEach(() => {
    activeStop?.();
    activeStop = null;
    document.body.innerHTML = "";
    localStorage.clear();
  });

  afterEach(async () => {
    repairWrite?.();
    repairDraft?.();
    repairWrite = repairDraft = null;
    (await import("../state/document-session")).documentSessions.closeAll();
    activeStop?.();
    activeStop = null;
  });

  const shows = (text: string) => mountedTextEditors().some((view) => view.state.doc.toString().includes(text));

  /// La shell con «Benvenuto.md» aperta, testo battuto, e salvataggio e bozza guasti.
  async function unsavedNote(): Promise<{ host: FakeHost; sessions: Sessions }> {
    const host = await start();
    await open(BENVENUTO);
    const { documentSessions: sessions } = await import("../state/document-session");
    await waitFor("l'editor della nota", () => mountedTextEditors().length > 0);
    repairWrite = host.fault("writeDocument", "disco pieno");
    repairDraft = host.fault("saveDraft", "disco pieno");
    appendToTextEditor(`\n${TYPED}`);
    await waitFor("il testo nella sessione", () => sessions.isDirty(BENVENUTO));
    return { host, sessions };
  }

  /// Le finestre «Modifiche non salvate» a schermo.
  async function closeQuestions(): Promise<() => HTMLElement[]> {
    const { t } = await import("../i18n/strings");
    const title = t("document.close_unsaved.title");
    return () => [...document.querySelectorAll<HTMLElement>("dialog, [role=dialog], [role=alertdialog]")]
      .filter((el) => el.isConnected && (el.textContent ?? "").includes(title));
  }

  /// Chiude la linguetta di «Benvenuto.md» e aspetta che la finestra chieda.
  async function closeAndAsk(): Promise<{ closing: Promise<void>; paneId: string; asking: () => HTMLElement[] }> {
    const layouts = await import("../state/layout");
    const controller = await import("../state/document-controller");
    const asking = await closeQuestions();
    const paneId = layouts.layout.focus;
    const index = layouts.pane(paneId)!.tabs.findIndex((tab) => tab.k === "doc" && tab.doc === BENVENUTO);
    const shown = asking().length;
    const closing = controller.closeTabAt(paneId, index);
    await waitFor("la finestra «Modifiche non salvate»", () => asking().length === shown + 1 || (shown > 0 && asking().length === shown));
    return { closing, paneId, asking };
  }

  it("resetDocumentsForVault ritira la domanda e lascia intatta la nota omonima del nuovo vault", async () => {
    const { host, sessions } = await unsavedNote();
    const controller = await import("../state/document-controller");
    const layouts = await import("../state/layout");
    const store = await import("../state/store");
    const { closing, asking } = await closeAndAsk();
    expect(asking()).toHaveLength(1);

    const discardsBefore = host.atGate("discardDraft").length;
    const dirty = await controller.resetDocumentsForVault();
    expect(dirty).toEqual([BENVENUTO]);
    await waitFor("la finestra chiusa dal cambio vault", () => asking().length === 0);
    await closing;
    await settle();

    // Il nuovo vault ha la sua «Benvenuto.md», aperta e con testo non salvato.
    store.enterVaultVisit("/vault-b");
    layouts.removeEverywhere(BENVENUTO);
    host.writeFromOutside(BENVENUTO, "# Benvenuto nel vault B\n");
    await open(BENVENUTO);
    await waitFor("l'editor della nota del nuovo vault", () => mountedTextEditors().length > 0);
    const NEW_VAULT_TEXT = "testo del nuovo vault";
    appendToTextEditor(`\n${NEW_VAULT_TEXT}`);
    await waitFor("il testo del nuovo vault nella sessione", () =>
      sessions.isDirty(BENVENUTO) && (sessions.text(BENVENUTO) ?? "").includes(NEW_VAULT_TEXT),
    );
    await settle();

    expect(asking()).toHaveLength(0);
    expect(layouts.panesWithDoc(BENVENUTO)).toHaveLength(1);
    expect(sessions.inspect(BENVENUTO)).toMatchObject({ dirty: true });
    expect(sessions.text(BENVENUTO)).toContain(NEW_VAULT_TEXT);
    expect(sessions.text(BENVENUTO)).not.toContain(TYPED);
    const discards = host.atGate("discardDraft").slice(discardsBefore).filter((call) => call.args[0] === BENVENUTO);
    expect(discards).toEqual([]);
  });

  it("se la permanenza cambia mentre leavesFocused aspetta, non si apre nessuna finestra e non si scarta niente", async () => {
    const { host, sessions } = await unsavedNote();
    const layouts = await import("../state/layout");
    const store = await import("../state/store");
    const { declareField } = await import("../state/open-fields");
    const { keepOrDiscardUnsaved } = await import("../state/document-controller-save");
    const asking = await closeQuestions();
    const paneId = layouts.layout.focus;
    const paneEl = document.querySelector<HTMLElement>(".pane")!;

    let held = true;
    let commitStarted = false;
    let releaseCommit: () => void = () => {};
    const input = document.createElement("input");
    paneEl.append(input);
    input.focus();
    const stopField = declareField({
      name: () => "campo",
      holds: () => held,
      text: () => null,
      at: () => input,
      commit: () => {
        commitStarted = true;
        held = false;
        return new Promise<void>((resolve) => {
          releaseCommit = resolve;
        });
      },
    });
    const discardsBefore = host.atGate("discardDraft").length;
    try {
      const pending = keepOrDiscardUnsaved(BENVENUTO, paneId);
      await waitFor("leavesFocused in attesa", () => commitStarted);
      expect(asking()).toHaveLength(0);

      // La permanenza cambia mentre il campo sta ancora registrando.
      store.leaveVaultVisit();
      store.enterVaultVisit("/vault-b");
      releaseCommit();
      await settle();

      expect(asking()).toHaveLength(0);
      await pending;
      await settle();

      expect(asking()).toHaveLength(0);
      expect(sessions.inspect(BENVENUTO)).toMatchObject({ dirty: true });
      expect(sessions.text(BENVENUTO)).toContain(TYPED);
      const discards = host.atGate("discardDraft").slice(discardsBefore).filter((call) => call.args[0] === BENVENUTO);
      expect(discards).toEqual([]);
    } finally {
      releaseCommit();
      stopField();
      input.remove();
    }
  });

  it("nello stesso vault «Tienila aperta» tiene la nota e «Scarta» la scarta", async () => {
    const { host, sessions } = await unsavedNote();
    const layouts = await import("../state/layout");

    const first = await closeAndAsk();
    first.asking()[0]!.querySelector<HTMLButtonElement>('button[data-action="cancel"]')!.click();
    await first.closing;
    await settle();
    expect(first.asking()).toHaveLength(0);
    expect(layouts.panesWithDoc(BENVENUTO)).toEqual([first.paneId]);
    expect(shows(TYPED)).toBe(true);
    expect(sessions.inspect(BENVENUTO)).toMatchObject({ dirty: true });
    expect(sessions.text(BENVENUTO)).toContain(TYPED);

    const discardsBefore = host.atGate("discardDraft").length;
    const second = await closeAndAsk();
    second.asking()[0]!.querySelector<HTMLButtonElement>('button[data-action="confirm"]')!.click();
    await second.closing;
    await settle();
    expect(second.asking()).toHaveLength(0);
    expect(layouts.panesWithDoc(BENVENUTO)).toEqual([]);
    expect(sessions.inspect(BENVENUTO)).toBeUndefined();
    await waitFor("lo scarto della bozza", () =>
      host.atGate("discardDraft").slice(discardsBefore).some((call) => call.args[0] === BENVENUTO),
    );
  });

  it("dopo lo smontaggio del controller nessuna domanda resta sullo schermo", async () => {
    const { sessions } = await unsavedNote();
    const { closing, asking } = await closeAndAsk();
    expect(asking()).toHaveLength(1);

    // Smonta il controller (`desktop-shell`) lasciando vivo il presentatore dei
    // dialoghi della cornice: il ritiro deve arrivare dal teardown del controller.
    const shell = await import("../desktop-shell");
    (await shell.startup)();
    await settle();

    expect(asking()).toHaveLength(0);
    await closing;
    await settle();
    expect(sessions.inspect(BENVENUTO)).toMatchObject({ dirty: true });
  });

  /// Due note con del testo che non si salva, nello stesso riquadro.
  async function twoUnsaved(): Promise<{ paneId: string; asking: () => HTMLElement[] }> {
    const { host, sessions } = await unsavedNote();
    void host;
    await open("Altra.md");
    await waitFor("l'editor dell'altra", () => shows("Altra"));
    appendToTextEditor(`\n${TYPED}`);
    await waitFor("il testo nell'altra", () => sessions.isDirty("Altra.md") && sessions.isDirty(BENVENUTO));
    const layouts = await import("../state/layout");
    return { paneId: layouts.layout.focus, asking: await closeQuestions() };
  }

  it.each(["tutte le schede", "il riquadro"])("chiudendo %s, smontato il controller la domanda non torna per la nota dopo", async (what) => {
    const { paneId, asking } = await twoUnsaved();
    const layouts = await import("../state/layout");
    const controller = await import("../state/document-controller");
    if (what === "il riquadro") {
      layouts.split(paneId, "row");
      layouts.layout.focus = paneId;
      const { allCommands } = await import("../ui/commands");
      void allCommands().find((command) => command.id === "shell.pane.close")!.run!();
    } else void controller.closeAllAndRelease(paneId);
    await waitFor("la prima domanda", () => asking().length === 1);

    const shell = await import("../desktop-shell");
    (await shell.startup)();
    for (let i = 0; i < 6; i += 1) {
      await settle();
      expect(asking()).toHaveLength(0);
    }
  });
});
