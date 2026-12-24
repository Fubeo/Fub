// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

const notified = vi.hoisted(() => [] as Array<[string, string | undefined]>);
vi.mock("./notify", () => ({
  notify: (message: string, tone?: string) => notified.push([message, tone]),
}));
const editorRuns = vi.hoisted(() => ({ calls: [] as string[], outcome: "done" as "done" | "nothing" | "unavailable" }));
vi.mock("../state/document-controller-open", () => ({
  openDocument: vi.fn(async () => true),
  openFromView: vi.fn(),
}));
vi.mock("../state/document-controller-modes", () => ({
  reveal: vi.fn(),
  runEditorAction: (action: string) => {
    editorRuns.calls.push(action);
    return editorRuns.outcome;
  },
}));
vi.mock("../state/search-port", () => ({ searchFor: vi.fn() }));
const imported = vi.hoisted(() => ({ items: [] as unknown[], added: 0, opened: 0, refused: false, during: () => {}, further: [] as string[] }));
vi.mock("../state/obsidian-bookmarks", () => ({
  importObsidianBookmarks: async (items: unknown[]) => {
    imported.items.push(...items);
    imported.during();
    return { added: imported.added, same: 1, lost: ["graph"], refused: imported.refused };
  },
}));
vi.mock("../theme/snippets", () => ({
  importObsidianSnippets: async () => { imported.further.push("css"); return { added: 1, on: 0, same: 0, lost: [] }; },
}));
vi.mock("../state/obsidian-workspaces", () => ({
  importObsidianWorkspaces: async () => { imported.further.push("workspace"); return { added: 1, same: 0, lost: [], refused: false }; },
}));
vi.mock("../state/bookmarks-ui", () => ({ openBookmarksPanel: () => imported.opened++ }));
// L'ispettore vero si monta sulla pagina intera: qui conta solo quale scheda
// gli si chiede, e se ce l'ha.
const inspector = vi.hoisted(() => ({ asked: [] as string[], has: true, revealed: [] as string[] }));
vi.mock("./views", () => ({
  selectInspectorTab: (view: string) => {
    inspector.asked.push(view);
    return inspector.has;
  },
}));
vi.mock("./side-panels", () => ({ revealSidePanel: (side: string) => inspector.revealed.push(side) }));
// Le Impostazioni vere sono un pannello della pagina intera: qui conta su
// quale riga le si apre.
const settingsOpened = vi.hoisted(() => [] as string[]);
vi.mock("../panels/settings", () => ({
  openSettingsAt: async (key: string) => {
    settingsOpened.push(key);
  },
}));
// Il layout ricorda se stesso a ogni cambio: qui non c'è un backend a cui dirlo.
vi.mock("../host/ipc", () => ({ api: { setViewState: async () => {} } }));

import type { ViewSpec } from "../host/contract";
import { catalogFor, t } from "../i18n/strings";
import { activeTab, defaultLayout, layout, setLayout } from "../state/layout";
import {
  applyIntent,
  CLIPBOARD_TEXT_NS,
  INSPECTOR_TAB_NS,
  OBSIDIAN_IMPORTED_NS,
  SETTINGS_OPEN_NS,
  setReloaderForTests,
  takeNoticeAfterReload,
  VAULT_RESTORED_NS,
  WEB_OPEN_NS,
} from "./intents";
import { setPrimaryViews } from "./primary-views";
import { EDITOR_ACTION_NS } from "../editors/core/editor-actions";

function clipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
}

beforeEach(() => {
  notified.length = 0;
  editorRuns.calls.length = 0;
  editorRuns.outcome = "done";
});

describe("l'intento delle azioni dell'editor", () => {
  it("esegue l'azione nel riquadro col fuoco, senza dire niente se riesce", async () => {
    await applyIntent({ kind: "custom", ns: EDITOR_ACTION_NS, payload: { action: "markdown.bold" } });
    expect(editorRuns.calls).toEqual(["markdown.bold"]);
    expect(notified).toHaveLength(0);
  });

  it("senza una superficie che la sappia fare lo dice", async () => {
    editorRuns.outcome = "unavailable";
    await applyIntent({ kind: "custom", ns: EDITOR_ACTION_NS, payload: { action: "markdown.bold" } });
    expect(notified).toEqual([[t("format_bar.unavailable"), undefined]]);
  });

  it("un'azione che lì non ha niente da cambiare si dice col suo nome", async () => {
    editorRuns.outcome = "nothing";
    await applyIntent({ kind: "custom", ns: EDITOR_ACTION_NS, payload: { action: "markdown.table.row.after" } });
    expect(notified).toEqual([[t("format_bar.not_done", { action: "markdown.table.row.after" }), undefined]]);
  });

  it("un payload senza id non esegue niente", async () => {
    await applyIntent({ kind: "custom", ns: EDITOR_ACTION_NS, payload: { action: 3 } });
    expect(editorRuns.calls).toEqual([]);
    expect(notified).toHaveLength(0);
  });
});

describe("l'intento degli appunti", () => {
  it("mette il testo negli appunti e lo dice", async () => {
    const writeText = vi.fn(async () => {});
    clipboard(writeText);
    await applyIntent({ kind: "custom", ns: CLIPBOARD_TEXT_NS, payload: { text: "com'era\n" } });
    expect(writeText).toHaveBeenCalledWith("com'era\n");
    expect(notified).toHaveLength(1);
    expect(notified[0]![1]).toBeUndefined();
  });

  it("un rifiuto del sistema è un guasto detto, non una copia creduta", async () => {
    clipboard(async () => {
      throw new Error("negato");
    });
    await applyIntent({ kind: "custom", ns: CLIPBOARD_TEXT_NS, payload: { text: "x" } });
    expect(notified).toEqual([[expect.any(String), "guasto"]]);
  });

  it("un payload senza testo non scrive niente", async () => {
    const writeText = vi.fn(async () => {});
    clipboard(writeText);
    await applyIntent({ kind: "custom", ns: CLIPBOARD_TEXT_NS, payload: { text: 3 } });
    expect(writeText).not.toHaveBeenCalled();
    expect(notified).toHaveLength(0);
  });
});

describe("l'import da Obsidian", () => {
  it("porta i segnalibri, dice quanti e quali no, e mostra il pannello", async () => {
    imported.added = 2;
    const items = [{ type: "file", path: "Nota.md" }];
    await applyIntent({ kind: "custom", ns: OBSIDIAN_IMPORTED_NS, payload: { written: [], bookmarks: items } });
    expect(imported.items).toEqual(items);
    expect(notified).toEqual([[t("bookmarks.imported_lost", { added: 2, same: 1, lost: "graph" }), "info"]]);
    expect(imported.opened).toBe(1);
  });

  it("se l'elenco di Fub non si legge o non si salva dice solo quello", async () => {
    imported.refused = true;
    imported.opened = 0;
    await applyIntent({ kind: "custom", ns: OBSIDIAN_IMPORTED_NS, payload: { written: [], bookmarks: [{ type: "file", path: "Nota.md" }] } });
    imported.refused = false;
    expect(notified).toEqual([[t("bookmarks.import_failed"), "guasto"]]);
  });

  it("di un altro vault, ormai: non entrano in questo, e lo si dice", async () => {
    imported.items.length = 0;
    const { state } = await import("../state/store");
    state.vaultRoot = "/B";
    try {
      await applyIntent({ kind: "custom", ns: OBSIDIAN_IMPORTED_NS, payload: { written: [], bookmarks: [{ type: "file", path: "Nota.md" }] } }, "/A");
    } finally {
      state.vaultRoot = "";
    }
    expect(imported.items).toEqual([]);
    expect(notified).toEqual([[t("intent.import_stopped"), "guasto"]]);
  });

  it("un vault aperto a metà: ciò che resta non entra nell'altro, e lo si dice una volta", async () => {
    imported.items.length = 0;
    imported.opened = 0;
    const { state } = await import("../state/store");
    state.vaultRoot = "/A";
    imported.during = () => { state.vaultRoot = "/C"; };
    try {
      await applyIntent({ kind: "custom", ns: OBSIDIAN_IMPORTED_NS, payload: {
        written: [],
        bookmarks: [{ type: "file", path: "Nota.md" }],
        snippets: { files: [{ name: "larga", css: "p { color: #333; }" }], enabled: [] },
        workspaces: { Scrivere: { main: {} } },
      } }, "/A");
    } finally {
      imported.during = () => {};
      state.vaultRoot = "";
    }
    expect(imported.items).toHaveLength(1);
    expect(imported.further).toEqual([]);
    expect(imported.opened).toBe(0);
    expect(notified.filter(([text]) => text === t("intent.import_stopped"))).toHaveLength(1);
  });

  it("senza segnalibri non dice niente: l'avviso delle impostazioni c'è già", async () => {
    imported.items.length = 0;
    await applyIntent({ kind: "custom", ns: OBSIDIAN_IMPORTED_NS, payload: { written: [], bookmarks: [] } });
    expect(imported.items).toEqual([]);
    expect(notified).toHaveLength(0);
  });
});

describe("il vault ripristinato", () => {
  it("ricarica la finestra e lascia un avviso che si legge una volta sola", async () => {
    const reload = vi.fn();
    setReloaderForTests(reload);
    await applyIntent({ kind: "custom", ns: VAULT_RESTORED_NS, payload: { entries: 3 } });
    expect(reload).toHaveBeenCalledTimes(1);
    expect(takeNoticeAfterReload()).toContain("copia completa");
    expect(takeNoticeAfterReload()).toBeNull();
  });
});

function mainView(id: string): ViewSpec {
  return {
    id,
    title: id,
    surface: "main",
    refresh: { kinds: [], topics: [], subjects: [], changes: [] },
    follows: [],
    params: [{ name: "doc", title: "doc", description: "", kind: { kind: "document" }, required: true }],
    icon: null,
    order: 0,
    open_by_default: false,
    preferred_size: null,
    closable: true,
  };
}

describe("una view aperta da un comando (OpenView)", () => {
  beforeEach(() => {
    setLayout(defaultLayout());
    setPrimaryViews([mainView("links")]);
  });

  it("apre l'istanza nel riquadro col fuoco, con i suoi argomenti", async () => {
    await applyIntent({ kind: "open_view", view: "links", params: { doc: "a.md" } });
    expect(activeTab(layout.focus)).toEqual({ k: "view", view: "links", params: { doc: "a.md" } });
    expect(notified).toEqual([]);
  });

  // Prima di questo ramo l'effetto arrivava alla shell e finiva nel vuoto: il
  // comando diceva «fatto» e nessun riquadro cambiava.
  it("una view che nessun riquadro può ospitare si dice e non apre niente", async () => {
    await applyIntent({ kind: "open_view", view: "outline", params: null });
    expect(layout.panes[layout.focus]!.tabs).toEqual([]);
    expect(notified).toEqual([[t("views.open_unavailable", { view: "outline" }), "guasto"]]);
  });
});

describe("l'intento delle Impostazioni", () => {
  it("apre le Impostazioni sulla riga chiesta, e senza chiave non apre niente", async () => {
    settingsOpened.length = 0;
    await applyIntent({ kind: "custom", ns: SETTINGS_OPEN_NS, payload: { key: "versioning.enabled" } });
    expect(settingsOpened).toEqual(["versioning.enabled"]);
    await applyIntent({ kind: "custom", ns: SETTINGS_OPEN_NS, payload: {} });
    await applyIntent({ kind: "custom", ns: SETTINGS_OPEN_NS, payload: null });
    expect(settingsOpened).toEqual(["versioning.enabled"]);
    expect(notified).toEqual([]);
  });
});

describe("l'intento della scheda dell'ispettore (S2 T13)", () => {
  it("un pannello che non si vede: l'avviso vale se è spento e se manca un file che lo mostri", () => {
    for (const key of ["explorer.used_by_missing", "note_facts.history_missing"]) {
      expect(catalogFor("it")[key]).toMatch(/spento nelle funzioni, o .*file/);
      expect(catalogFor("en")[key]).toMatch(/turned off in the features, or .*file/);
    }
  });

  it("apre l'ispettore sulla scheda chiesta, e dice quando i Collegamenti non ci sono", async () => {
    inspector.asked.length = 0;
    inspector.revealed.length = 0;
    inspector.has = true;
    await applyIntent({ kind: "custom", ns: INSPECTOR_TAB_NS, payload: { view: "backlinks" } });
    expect(inspector.revealed).toEqual(["inspector"]);
    expect(inspector.asked).toEqual(["backlinks"]);
    expect(notified).toEqual([]);
    inspector.has = false;
    await applyIntent({ kind: "custom", ns: INSPECTOR_TAB_NS, payload: { view: "backlinks" } });
    expect(notified).toEqual([[t("explorer.used_by_missing"), "info"]]);
    // Un payload senza vista non apre niente.
    await applyIntent({ kind: "custom", ns: INSPECTOR_TAB_NS, payload: {} });
    expect(inspector.asked).toEqual(["backlinks", "backlinks"]);
  });
});

describe("l'intento della pagina web", () => {
  it("apre un indirizzo http(s) e rifiuta, dicendolo, ogni altro schema", async () => {
    const opened = vi.spyOn(window, "open").mockImplementation(() => null);
    await applyIntent({ kind: "custom", ns: WEB_OPEN_NS, payload: { url: "https://pub.example.org/s/blog/a.html" } });
    expect(opened).toHaveBeenCalledWith("https://pub.example.org/s/blog/a.html", "_blank", "noopener,noreferrer");
    await applyIntent({ kind: "custom", ns: WEB_OPEN_NS, payload: { url: "javascript:alert(1)" } });
    expect(opened).toHaveBeenCalledTimes(1);
    expect(notified).toEqual([[t("intent.web_open_refused"), "guasto"]]);
    opened.mockRestore();
  });
});
