// @vitest-environment happy-dom
//
// **La shell intera** (§17.2): il testo battuto e non confermato quando si
// chiude, o si copre, la scheda che lo tiene, e quando si preme fuori da una
// finestra col velo. La regola sta in `state/leave-pane.ts` e in
// `kit/held-outside.ts`, con le loro tabelle; qui si prova che ci passano tutti
// i gesti veri.
import { describe, expect, it, vi } from "vitest";
import type { FakeHost } from "./host/fake";
import type { KnownVault } from "./host/contract";
import { contextMenu, row, settle, start, testViewSpec, twoPanes, useShellHarness, VAULT } from "./shell-e2e-support";

vi.setConfig({ testTimeout: 20_000 });

// L'host finto sta in una scatola che `vi.mock` può vedere: il perché è in
// `shell-linguette-fuoco.e2e.test.ts`.
const box = vi.hoisted(() => ({
  host: null as FakeHost | null,
  /// Cosa si risponde a una conferma, che sia quella del sistema o quella che
  /// lo Scrittoio disegna dentro la finestra. Negli e2e è un `true`.
  confirm: true,
  /// Quante volte una conferma è stata chiesta.
  asked: 0,
  /// I vault che la macchina ricorda, per la schermata senza vault.
  known: [] as KnownVault[],
  /// Quante volte si è chiesto di chiudere la finestra di Fub.
  closed: 0,
}));

vi.mock("./host/ipc", () => {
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
    onKernelEvent: (handler: (n: unknown) => void) =>
      now().onKernelEvent(handler as never),
    onClose: (first: () => Promise<boolean>, onFailure: (reason: unknown) => void) => now().onClose(first, onFailure),
    window: {
      minimize: async () => {},
      toggleMaximize: async () => {},
      close: async () => void box.closed++,
      isMaximized: async () => false,
      setTitle: async () => {},
      onResize: async () => async () => {},
    },
  };
});

vi.mock("./host/dialog", () => ({
  confirm: () => {
    box.asked++;
    return Promise.resolve(box.confirm);
  },
  pickFolder: () => Promise.resolve("/vault"),
  pickFile: () => Promise.resolve(null),
}));

useShellHarness(box);

const tabs = (pane = 0): HTMLButtonElement[] => [
  ...document.querySelectorAll<HTMLElement>(".pane")[pane]!.querySelectorAll<HTMLButtonElement>(".tab"),
];
const names = (pane = 0): (string | null)[] => tabs(pane).map((tab) => tab.textContent);
const run = async (id: string): Promise<void> => {
  const { allCommands } = await import("./ui/commands");
  const command = allCommands().find((entry) => entry.id === id);
  if (!command) throw new Error(`manca il comando ${id}`);
  await command.run?.();
};
const said = async (): Promise<string[]> => (await import("./ui/notify")).recentNotices().map((each) => each.text);

/// Due schede, Benvenuto e Riunione, con la seconda mostrata.
async function twoTabs(): Promise<void> {
  await start(VAULT);
  const { openDocument } = await import("./panels/document");
  await openDocument("note/Riunione.md");
  await settle();
}

/// Un campo nel riquadro mostrato (il primo, o `pane`) con del testo che nessuno
/// ha preso, come una rinomina in fila o un commento a metà.
async function unsentField(pane = 0, holds = true): Promise<HTMLInputElement> {
  const { declareUnsent } = await import("./state/open-fields");
  const field = document.createElement("input");
  document.querySelectorAll<HTMLElement>(".pane")[pane]!.querySelector(".pane-editor")!.append(field);
  field.value = "a metà";
  declareUnsent({ name: () => "Risposta", field: () => field, holds: () => holds && field.isConnected && field.value !== "", gesture: "send" });
  return field;
}

/// Il titolo della scheda col fuoco, col nome nuovo a metà: perdendo il fuoco lo lascia.
async function halfTitle(): Promise<HTMLInputElement> {
  const { openTitleRename } = await import("./state/title-rename");
  const { layout } = await import("./state/layout");
  expect(openTitleRename(layout.focus)).toBe(true);
  const field = document.querySelector<HTMLInputElement>(".sheet-title-edit input")!;
  field.value = "Riunione di mar";
  field.dispatchEvent(new Event("input", { bubbles: true }));
  return field;
}

const KEPT = "La scheda resta com'è: Risposta: il testo non è ancora inviato. Invialo, oppure premi Esc nel campo per lasciarlo.";

describe("la scheda che si vede tiene del testo non confermato", () => {
  const gestures: readonly (readonly [string, () => unknown])[] = [
    ["la X della linguetta", () => document.querySelectorAll<HTMLButtonElement>(".pane .tab-close")[1]!.click()],
    ["Canc sulla linguetta", () => tabs()[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }))],
    ["il clic centrale", () => {
      const at = { button: 1, bubbles: true, cancelable: true };
      tabs()[1]!.dispatchEvent(new MouseEvent("mousedown", at));
      tabs()[1]!.dispatchEvent(new MouseEvent("mouseup", at));
      tabs()[1]!.dispatchEvent(new MouseEvent("auxclick", at));
    }],
    ["il comando di chiusura (Ctrl+W)", () => run("shell.tab.close")],
    ["«Chiudi» del menu", () => contextMenu(tabs()[1]!, "Chiudi")],
    ["«Chiudi le altre» da un'altra scheda", () => contextMenu(tabs()[0]!, "Chiudi le altre")],
    ["«Chiudi anche › Tutte»", () => contextMenu(tabs()[0]!, "Chiudi anche", "Tutte")],
    ["«Chiudi anche › Quelle a destra»", () => contextMenu(tabs()[0]!, "Chiudi anche", "Quelle a destra")],
    ["un altro documento aperto al suo posto", async () => (await import("./panels/document")).openDocument("note/Spesa.md")],
    ["il clic su un'altra linguetta", () => tabs()[0]!.click()],
    ["la scheda dopo, da tastiera", () => run("shell.tab.next")],
  ];

  it.each(gestures)("%s non lo butta: resta, col fuoco e l'avviso", async (_, gesture) => {
    await twoTabs();
    const field = await unsentField();
    const before = names();
    await gesture();
    await settle();
    expect(names()).toEqual(before);
    expect(field.isConnected).toBe(true);
    expect(document.activeElement).toBe(field);
    expect(await said()).toContain(KEPT);
  });

  it.each(gestures)("%s, lasciato il testo, fa ciò che faceva", async (_, gesture) => {
    await twoTabs();
    const field = await unsentField(0, false);
    await gesture();
    await settle();
    expect(field.closest(".pane")?.querySelector(".pane-editor")?.contains(field) ?? false).toBe(false);
    expect(await said()).not.toContain(KEPT);
  });

  it("chiudere l'altra scheda, che non si vede, non chiede niente", async () => {
    await twoTabs();
    const field = await unsentField();
    document.querySelectorAll<HTMLButtonElement>(".pane .tab-close")[0]!.click();
    await settle();
    expect(names()).toEqual(["Riunione"]);
    expect(field.isConnected).toBe(true);
    expect(await said()).not.toContain(KEPT);
  });

  it("chiudere il riquadro lo tiene, anche se il documento è aperto pure nell'altro; quello di fianco si chiude", async () => {
    await start(VAULT);
    await twoPanes();
    const { openDocument } = await import("./panels/document");
    await openDocument("Benvenuto.md");
    await settle();
    expect([...document.querySelectorAll('.pane .tab[aria-selected="true"]')].map((tab) => tab.textContent)).toEqual(["Benvenuto", "Benvenuto"]);
    const field = await unsentField(1);
    await run("shell.pane.close");
    await settle();
    expect(document.querySelectorAll(".pane")).toHaveLength(2);
    expect(document.activeElement).toBe(field);
    const { focusPane, layout } = await import("./state/layout");
    focusPane(Object.keys(layout.panes)[0]!);
    await run("shell.pane.close");
    await settle();
    expect(document.querySelectorAll(".pane")).toHaveLength(1);
    expect(field.isConnected).toBe(true);
  });
});

describe("la scheda che cambia non è quella col fuoco", () => {
  /// Due riquadri, col fuoco nel primo: il secondo mostra Riunione, con un campo
  /// a metà, e `behind` gli mette prima un'altra scheda dietro.
  const heldBeside = async (behind: () => Promise<unknown> = async () => {}): Promise<HTMLInputElement> => {
    await start(VAULT);
    await twoPanes();
    const { activateTab, focusPane, layout } = await import("./state/layout");
    const { synchronize } = await import("./state/document-controller");
    await behind();
    const [first, second] = Object.keys(layout.panes) as [string, string];
    activateTab(second, layout.panes[second]!.tabs.findIndex((tab) => tab.k === "doc" && tab.doc === "note/Riunione.md"));
    await synchronize();
    await settle();
    const field = await unsentField(1);
    focusPane(first);
    await settle();
    return field;
  };
  /// Una pagina della shell, che si apre una volta sola per finestra.
  const page = async (): Promise<void> => {
    const { openShellTab, registerShellTab, shellTabSpec } = await import("./state/shell-tabs");
    if (!shellTabSpec("prova")) registerShellTab("prova", { label: () => "Prova", icon: "file", mount: () => {} });
    openShellTab("prova");
  };
  const openView = async (): Promise<void> => {
    const { openPrimaryView, setPrimaryViews } = await import("./ui/primary-views");
    setPrimaryViews([testViewSpec("prova", "main")]);
    openPrimaryView("prova");
  };
  const stays = async (field: HTMLInputElement): Promise<void> => {
    await settle();
    expect(field.isConnected).toBe(true);
    expect(document.activeElement).toBe(field);
    expect(await said()).toContain(KEPT);
  };

  it("Ctrl+Maiusc+T riapre nell'altro riquadro", async () => {
    const field = await heldBeside(async () => {
      await (await import("./panels/document")).openDocument("note/Spesa.md");
      await settle();
      await run("shell.tab.close");
      await settle();
    });
    const before = names(1);
    await run("shell.tab.reopen");
    await stays(field);
    expect(names(1)).toEqual(before);
  });

  it("una vista già aperta lì", async () => {
    const field = await heldBeside(async () => { await openView(); await settle(); });
    await openView();
    await stays(field);
  });

  it("una pagina della shell già aperta lì", async () => {
    const field = await heldBeside(async () => { await page(); await settle(); });
    await page();
    await stays(field);
  });

  it("avanti nella cronologia, su una vista che intanto sta lì", async () => {
    const field = await heldBeside(async () => {
      const { focusPane, layout } = await import("./state/layout");
      const [first, second] = Object.keys(layout.panes) as [string, string];
      layout.panes[first]!.history = { past: [], future: [{ k: "view", view: "prova" }] };
      focusPane(second);
      await openView();
      await settle();
    });
    await run("shell.pane.forward");
    await stays(field);
  });

  it("il testo accanto, che è già aperto lì", async () => {
    const field = await heldBeside(async () => (await import("./panels/document")).openDocument("Benvenuto.md"));
    const { layout, setTabOverride } = await import("./state/layout");
    const [first, second] = Object.keys(layout.panes) as [string, string];
    const view = { family: "text", profile: "svg" };
    setTabOverride(second, layout.panes[second]!.tabs.findIndex((tab) => tab.k === "doc" && tab.doc === "Benvenuto.md"), view);
    (await import("./state/document-controller-state")).panes.get(first)!.sourceView = view;
    void (await import("./state/document-controller")).openSourceViewBeside(first);
    await stays(field);
    expect(document.querySelectorAll(".pane")).toHaveLength(2);
  });

  it("un riquadro collegato", async () => {
    const field = await heldBeside();
    const { layout, setPaneLink } = await import("./state/layout");
    for (const id of Object.keys(layout.panes)) setPaneLink(id, "studio");
    await (await import("./panels/document")).openDocument("note/Spesa.md");
    await stays(field);
    expect(names(1)).not.toContain("Spesa");
  });

  it("una disposizione caricata: resta tutto com'era", async () => {
    const field = await heldBeside();
    const { defaultLayout, layout } = await import("./state/layout");
    // Il fuoco che torna nel campo porta con sé quello del riquadro.
    const shape = (): string => JSON.stringify([layout.tree, layout.panes]);
    const before = shape();
    await (await import("./state/shell-layout")).applyShellLayout(defaultLayout());
    await stays(field);
    expect(shape()).toBe(before);
  });
});

describe("la scheda che si vede non cambia", () => {
  it("un comando a vuoto non chiede e non toglie il fuoco", async () => {
    await start(VAULT);
    const field = await unsentField();
    field.focus();
    for (const id of ["shell.tab.next", "shell.tab.previous", "shell.pane.forward", "shell.tab.reopen", "shell.pane.close"]) await run(id);
    await settle();
    expect(document.activeElement).toBe(field);
    expect(await said()).toEqual([]);
  });

  it("una scheda di sfondo si sposta in un altro riquadro", async () => {
    await twoTabs();
    const field = await unsentField();
    // Gli spostamenti si trovano cercandoli nel menu.
    tabs()[0]!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }));
    await settle();
    for (const key of "destra") {
      (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    }
    await settle();
    [...document.querySelectorAll<HTMLElement>('.context-menu [role^="menuitem"], .context-menu [role="option"]')].find((item) => item.textContent?.includes("Sposta in un nuovo riquadro a destra"))!.click();
    await settle();
    expect(names()).toEqual(["Riunione"]);
    expect(names(1)).toEqual(["Benvenuto"]);
    expect(field.isConnected).toBe(true);
    expect(await said()).not.toContain(KEPT);
  });
});

it("mentre un campo scrive le linguette cambiano posto: si va su quella premuta", async () => {
  await twoTabs();
  const { openDocument } = await import("./panels/document");
  await openDocument("note/Spesa.md");
  await settle();
  const { declareField } = await import("./state/open-fields");
  const field = document.createElement("input");
  document.querySelector(".pane .pane-editor")!.append(field);
  let done = (): void => {};
  let holds = true;
  declareField({
    name: () => "Titolo", at: () => field, text: () => "nuovo", holds: () => holds && field.isConnected,
    commit: () => new Promise<void>((resolve) => { done = () => { holds = false; resolve(); }; }),
  });
  tabs()[1]!.click();
  const { closeTab, layout } = await import("./state/layout");
  closeTab(layout.focus, 0);
  done();
  await settle();
  const active = layout.panes[layout.focus]!;
  expect(active.tabs[active.active]).toMatchObject({ doc: "note/Riunione.md" });
});

it("ciò che si scrive mentre l'apertura salva ferma l'apertura", async () => {
  await twoTabs();
  const { documentSessions } = await import("./state/document-session");
  const flush = vi.spyOn(documentSessions, "flushPendingSave");
  let field: HTMLInputElement | null = null;
  flush.mockImplementationOnce(async () => {
    field = await unsentField();
    return [];
  });
  await (await import("./panels/document")).openDocument("note/Spesa.md");
  await settle();
  flush.mockRestore();
  expect(names()).toEqual(["Benvenuto", "Riunione"]);
  expect(field!.isConnected).toBe(true);
  expect(await said()).toContain(KEPT);
});

it("il cambio di sorgente cercato nel menu del riquadro chiede", async () => {
  await twoTabs();
  const { layout } = await import("./state/layout");
  const { showSourceView } = await import("./state/document-controller");
  const field = await unsentField();
  await showSourceView(layout.focus, { family: "text", profile: "svg" });
  await settle();
  expect(field.isConnected).toBe(true);
  expect(await said()).toContain(KEPT);
});

describe("il titolo a metà, che perdendo il fuoco lascia il nome di prima", () => {
  /// Una pressione come la dà il browser, che sposta il fuoco se nessuno la ferma.
  const press = (on: HTMLElement, button = 0): void => {
    const at = { bubbles: true, cancelable: true, button, detail: 1 };
    if (on.dispatchEvent(new MouseEvent("mousedown", at))) on.focus();
    on.dispatchEvent(new MouseEvent("mouseup", at));
    if (button === 0) on.dispatchEvent(new MouseEvent("click", at));
  };
  const title = async (): Promise<HTMLInputElement> => {
    await twoTabs();
    return halfTitle();
  };
  const ways: readonly (readonly [string, () => unknown])[] = [
    ["la X", () => press(document.querySelectorAll<HTMLElement>(".pane .tab-close")[1]!)],
    ["un'altra linguetta", () => press(tabs()[0]!)],
    ["una nota dell'albero", () => press(row("Benvenuto"))],
    ["Ctrl+W", () => run("shell.tab.close")],
    ["un pulsante della cornice che nessun elenco conosce", async () => {
      const { frameOf } = await import("./panels/document-frames");
      const { panes } = await import("./state/document-controller-state");
      const button = document.createElement("button");
      frameOf([...panes.values()][0]!).toolbarEl.append(button);
      button.addEventListener("click", () => void run("shell.tab.next"));
      press(button);
    }],
    ["«Chiudi le altre» dal menu", async () => {
      press(tabs()[0]!, 2);
      await contextMenu(tabs()[0]!, "Chiudi le altre");
    }],
  ];
  it.each(ways)("%s lo tiene", async (_, way) => {
    const field = await title();
    await way();
    await settle();
    expect(names()).toEqual(["Benvenuto", "Riunione"]);
    expect(field.isConnected).toBe(true);
    expect(field.value).toBe("Riunione di mar");
    expect(document.activeElement).toBe(field);
    expect((await said())[0]).toContain("La scheda resta com'è: ");
  });

  it("Ctrl+W su una nota che non si apre, che ha solo la testata, lo tiene", async () => {
    await start(VAULT);
    await (await import("./panels/document")).openDocument("note/Sparita.md").catch(() => {});
    await settle();
    expect(names()).toEqual(["Benvenuto", "Sparita"]);
    const field = await halfTitle();
    await run("shell.tab.close");
    await settle();
    expect(names()).toEqual(["Benvenuto", "Sparita"]);
    expect(field.value).toBe("Riunione di mar");
    expect(document.activeElement).toBe(field);
  });

  it("la riga della nota che già si vede lo tiene, e lasciato il testo ci torna", async () => {
    await twoTabs();
    tabs()[0]!.click();
    await settle();
    const field = await halfTitle();
    press(row("Benvenuto"));
    await settle();
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe("Riunione di mar");
    expect((await said())[0]).toContain("La scheda resta com'è: ");
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    press(row("Benvenuto"));
    await settle();
    expect(document.querySelector(".pane .sheet-title-edit input")).toBeNull();
    expect(names()).toEqual(["Benvenuto", "Riunione"]);
  });
});

describe("la shell che porta altrove il fuoco o la scheda", () => {
  const open = async (doc: string): Promise<unknown> => (await import("./panels/document")).openDocument(doc);
  const notes = (): string[] => Object.keys(box.host!.files()).sort();
  const heldTitle = async (panes = 1): Promise<HTMLInputElement> => {
    await twoTabs();
    if (panes === 2) {
      await twoPanes();
      await open("Benvenuto.md");
      await settle();
    }
    return halfTitle();
  };
  const titleStays = async (field: HTMLInputElement): Promise<void> => {
    await settle();
    expect(field.isConnected).toBe(true);
    expect(field.value).toBe("Riunione di mar");
    expect(document.activeElement).toBe(field);
    expect((await said())[0]).toContain("La scheda resta com'è: ");
  };

  it("una nota nuova non nasce, anche chiesta due volte", async () => {
    const field = await heldTitle();
    const before = notes();
    await run("shell.note.new");
    await titleStays(field);
    await run("shell.note.new");
    await titleStays(field);
    expect(notes()).toEqual(before);
  });

  it("un disegno nuovo e una nota del giorno, chiesti da tastiera, non nascono", async () => {
    const field = await heldTitle();
    const before = notes();
    const { startCommand } = await import("./ui/palette");
    const { paletteHost } = await import("./state/palette-host");
    for (const id of ["drawing.create", "note.daily"]) {
      const spec = { id, title: id, description: "", keybinding: null, params: [], scope: { writes: true, reach: "document", reversible: true }, surfaces: [] } as const;
      startCommand({ id, title: id, description: "", category: "", keys: null, source: "", spec } as never, paletteHost);
      await titleStays(field);
    }
    expect(document.getElementById("command-palette")).toBeNull();
    expect(document.querySelector(".draw-new")).toBeNull();
    expect(notes()).toEqual(before);
  });

  it("le altre note che nascono da un gesto: dal lanciatore e da un link", async () => {
    const field = await heldTitle();
    const before = notes();
    await (await import("./shells/scrittoio/launcher/actions")).createNamed("Mai vista");
    await titleStays(field);
    await (await import("./state/document-controller")).openWikilink("Mai vista");
    await titleStays(field);
    expect(notes()).toEqual(before);
  });

  it.each([
    ["dividere", () => run("shell.pane.split.right")],
    ["aprire accanto", async () => (await import("./state/document-controller")).openDocumentAside("note/Spesa.md")],
    ["aprire in un riquadro nuovo", async () => (await import("./state/document-controller")).openDocumentBeside("note/Spesa.md", "row")],
  ] as const)("%s col titolo a metà lo tiene, e resta un riquadro", async (_, way) => {
    const field = await heldTitle();
    await way();
    await titleStays(field);
    expect(document.querySelectorAll(".pane")).toHaveLength(1);
  });

  it.each([
    ["aprire accanto", async () => (await import("./state/document-controller")).openDocumentAside("note/Spesa.md")],
    ["mostrare un punto della nota dell'altro riquadro", async () => {
      const { activeDoc, layout } = await import("./state/layout");
      const other = Object.keys(layout.panes).find((id) => id !== layout.focus)!;
      await (await import("./state/document-controller")).reveal(activeDoc(other)!, { span: { start: 0, end: 1 } });
    }],
    ["la zona dopo (F6)", async () => {
      const { stepZone } = await import("./shells/scrittoio/zones");
      for (let i = 0; i < 8; i++) stepZone(-1);
    }],
  ] as const)("%s, con due riquadri", async (_, way) => {
    const field = await heldTitle(2);
    const before = [names(0), names(1)];
    await way();
    await titleStays(field);
    expect([names(0), names(1)]).toEqual(before);
  });

  it("un documento da riaprire perché tiene del testo non copre quello davanti", async () => {
    await twoTabs();
    const field = await unsentField();
    const pane = [...(await import("./state/document-controller-state")).panes.values()][0]!;
    const parked = { leaving: { held: true, end: () => {} }, fate: "write", weight: 0, tab: { k: "doc", doc: "Benvenuto.md" } };
    pane.parked.push(parked as never);
    await (await import("./state/document-controller-surfaces")).showHeldDocuments(["Benvenuto.md"]);
    pane.parked.splice(pane.parked.indexOf(parked as never), 1);
    await settle();
    expect(tabs()[1]!.getAttribute("aria-selected")).toBe("true");
    expect((await import("./state/layout")).activeDoc()).toBe("note/Riunione.md");
    expect(field.isConnected).toBe(true);
  });

  it.each([[true, 0], [false, 1]] as const)("una nota che non si salva torna dietro; col fuoco nel campo (%s) non si chiede niente", async (focused, asked) => {
    await twoTabs();
    const field = await unsentField();
    if (focused) field.focus();
    const { closeTab, layout } = await import("./state/layout");
    const { synchronize } = await import("./state/document-controller");
    closeTab(layout.focus, 0);
    await synchronize();
    box.confirm = false;
    box.asked = 0;
    try {
      await (await import("./state/document-controller-save")).keepOrDiscardUnsaved("Benvenuto.md", layout.focus, { fromTab: true });
    } finally {
      box.confirm = true;
    }
    await settle();
    expect(names()).toEqual(["Benvenuto", "Riunione"]);
    expect(tabs()[1]!.getAttribute("aria-selected")).toBe("true");
    expect(field.isConnected).toBe(true);
    expect(box.asked).toBe(asked);
  });

  it("ciò che si batte mentre una disposizione si carica resta", async () => {
    await twoTabs();
    const { documentSessions } = await import("./state/document-session");
    const release = documentSessions.release.bind(documentSessions);
    let field: HTMLInputElement | null = null;
    vi.spyOn(documentSessions, "release").mockImplementation(async (id: string) => {
      field ??= await unsentField();
      return release(id);
    });
    const { defaultLayout, openIn } = await import("./state/layout");
    const next = defaultLayout();
    openIn(next.focus, "note/Spesa.md", next);
    expect(await (await import("./state/shell-layout")).applyShellLayout(next)).toBe(true);
    await settle();
    expect(names()).toEqual(["Spesa"]);
    expect(field!.isConnected).toBe(true);
  });
});

describe("il riquadro è quello del gesto", () => {
  const open = async (doc: string): Promise<unknown> => (await import("./panels/document")).openDocument(doc);
  /// Un campo che scrive da sé e aspetta: `done` fa rispondere l'host.
  const slow = async (pane: number): Promise<() => void> => {
    const { declareField } = await import("./state/open-fields");
    const field = document.createElement("input");
    document.querySelectorAll(".pane")[pane]!.querySelector(".pane-editor")!.append(field);
    let holds = true;
    let done = (): void => {};
    declareField({
      name: () => "Titolo", at: () => field, text: () => "nuovo", holds: () => holds && field.isConnected,
      commit: () => new Promise<void>((resolve) => { done = () => { holds = false; resolve(); }; }),
    });
    return () => done();
  };
  /// Due riquadri con le stesse tre schede, l'ultima davanti, e il fuoco nel primo.
  const both = async (): Promise<[string, string]> => {
    await start(VAULT);
    await twoPanes();
    const { focusPane, layout } = await import("./state/layout");
    const [a, b] = Object.keys(layout.panes) as [string, string];
    for (const pane of [a, b]) {
      focusPane(pane);
      for (const doc of ["Benvenuto.md", "note/Riunione.md", "note/Spesa.md"]) await open(doc);
    }
    focusPane(a);
    await settle();
    return [a, b];
  };
  const shown = async (pane: string): Promise<string | null> => (await import("./state/layout")).activeDoc(pane);

  it.each([
    ["shell.tab.next", "Benvenuto.md"], ["shell.tab.previous", "note/Riunione.md"], ["shell.tab.go.2", "note/Riunione.md"], ["shell.pane.back", "note/Riunione.md"],
  ])("%s, passando intanto all'altro riquadro", async (id, there) => {
    const [a, b] = await both();
    const done = await slow(0);
    await run(id);
    (await import("./state/layout")).focusPane(b);
    await settle();
    done();
    await settle();
    expect([await shown(a), await shown(b)]).toEqual([there, "note/Spesa.md"]);
  });

  it("un'apertura: va dov'è stata chiesta, senza riprendersi il fuoco; se quel riquadro non c'è più, in quello col fuoco", async () => {
    const [a, b] = await both();
    const { closePane, focusPane, layout } = await import("./state/layout");
    let done = await slow(0);
    let opening = open("Benvenuto.md");
    await settle();
    focusPane(b);
    done();
    expect(await opening).toBe(true);
    expect([await shown(a), await shown(b), layout.focus]).toEqual(["Benvenuto.md", "note/Spesa.md", b]);
    focusPane(a);
    await settle();
    done = await slow(0);
    opening = open("note/Riunione.md");
    await settle();
    closePane(a);
    done();
    expect(await opening).toBe(true);
    expect(await shown(b)).toBe("note/Riunione.md");
  });

  it("un campo che aspetta non ferma le aperture degli altri riquadri; nel suo restano in ordine", async () => {
    const [a, b] = await both();
    const { focusPane } = await import("./state/layout");
    const done = await slow(0);
    const ended: string[] = [];
    const first = open("Benvenuto.md").then(() => ended.push("prima"));
    const second = open("note/Riunione.md").then(() => ended.push("seconda"));
    await settle();
    focusPane(b);
    await open("Benvenuto.md");
    expect(ended).toEqual([]);
    expect([await shown(a), await shown(b)]).toEqual(["note/Spesa.md", "Benvenuto.md"]);
    done();
    await Promise.all([first, second]);
    expect(ended).toEqual(["prima", "seconda"]);
    expect(await shown(a)).toBe("note/Riunione.md");
  });
});

describe("un campo che scrive da sé", () => {
  const writer = async (commit: () => Promise<void>): Promise<HTMLInputElement> => {
    const { declareField } = await import("./state/open-fields");
    const field = document.createElement("input");
    document.querySelector(".pane .pane-editor")!.append(field);
    field.value = "Titolo nuovo";
    let done = false;
    declareField({
      name: () => "Titolo", at: () => field, text: () => field.value,
      holds: () => !done && field.isConnected,
      commit: () => commit().then(() => { done = true; }),
    });
    return field;
  };

  it("scrive, e la scheda si chiude", async () => {
    await twoTabs();
    const commit = vi.fn(async () => {});
    await writer(commit);
    await run("shell.tab.close");
    await settle();
    expect(commit).toHaveBeenCalledTimes(1);
    expect(names()).toEqual(["Benvenuto"]);
  });

  it("se l'host rifiuta la scheda resta, con la ragione", async () => {
    await twoTabs();
    const field = await writer(async () => { throw new Error("il file è di sola lettura"); });
    await run("shell.tab.close");
    await settle();
    expect(names()).toEqual(["Benvenuto", "Riunione"]);
    expect(document.activeElement).toBe(field);
    expect((await said())[0]).toContain("La scheda resta com'è: Titolo: il file è di sola lettura.");
  });
});

describe("un clic fuori da una finestra col velo", () => {
  /// Come lo manda il browser: premuto, rilasciato, cliccato.
  const click = (on: Element): void => {
    const at = { bubbles: true, cancelable: true, button: 0, detail: 1 };
    on.dispatchEvent(new PointerEvent("pointerdown", at));
    on.dispatchEvent(new MouseEvent("mousedown", at));
    on.dispatchEvent(new PointerEvent("pointerup", at));
    on.dispatchEvent(new MouseEvent("mouseup", at));
    on.dispatchEvent(new MouseEvent("click", at));
  };
  const veil = (): HTMLElement | null => document.querySelector<HTMLElement>(".shell-dialog:not([data-leaving])");
  const newStack = async (text: string): Promise<HTMLInputElement> => {
    await twoTabs();
    const { layout, setTabStack } = await import("./state/layout");
    // Le pile compaiono nel menu quando ce n'è una.
    setTabStack(layout.focus, 0, "Studio");
    await contextMenu(tabs()[1]!, "Pila", "Nuova pila…");
    const field = veil()!.querySelector("input")!;
    field.focus();
    field.value = text;
    field.dispatchEvent(new Event("input", { bubbles: true }));
    return field;
  };

  it("col nome a metà resta aperta; Esc la chiude subito", async () => {
    const field = await newStack("Lavo");
    click(veil()!);
    await settle();
    expect(veil()).not.toBeNull();
    expect(field.value).toBe("Lavo");
    expect(document.activeElement).toBe(field);
    expect((await said())[0]).toContain("il testo non è ancora confermato");
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await settle();
    expect(veil()).toBeNull();
  });

  it("senza niente di scritto si chiude come sempre", async () => {
    await newStack("");
    click(veil()!);
    await settle();
    expect(veil()).toBeNull();
  });

  it("la X di Fub che si vede sotto il velo chiede di chiudere Fub, e la finestra resta", async () => {
    await newStack("Lavo");
    const x = document.getElementById("win-close")!;
    x.getBoundingClientRect = () => new DOMRect(0, 0, 40, 30);
    const before = box.closed;
    click(veil()!);
    await settle();
    expect(box.closed).toBe(before + 1);
    expect(veil()).not.toBeNull();
  });
});
