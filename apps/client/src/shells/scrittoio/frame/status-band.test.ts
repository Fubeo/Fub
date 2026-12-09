// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emit, on, state } from "../../../state/store";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { activeMotions, createManualDriver, setMotionDriver } from "../../../moto";

type Status = { indexing: string; watching: boolean } | null;

const world = vi.hoisted(() => ({
  status: (): Promise<unknown> => Promise.resolve({ indexing: "idle", watching: true }),
  statusAsked: 0,
  settings: (): Promise<unknown> => Promise.resolve([]),
  settingsAsked: 0,
  summary: { state: "salvato", count: 0 } as { state: string; count: number },
  sessionListeners: new Set<() => void>(),
  settingListeners: new Set<(event: { key: string }) => void>(),
  languageListeners: new Set<() => void>(),
  language: "it",
  tab: null as { k: string } | null,
  pane: undefined as unknown,
  /// I riquadri per id, quando il test ne apre più d'uno.
  panes: null as Map<string, unknown> | null,
  layout: { focus: "p1" },
  zoomed: [] as number[],
  tooltips: new Map<Element, string>(),
  /// Il menu che la banda ha aperto per ultimo, e le modalità scelte.
  menu: null as null | {
    anchor: HTMLElement;
    items: { label: string; icon?: string; checked?: boolean; run?: () => void }[];
    onClose?: () => void;
  },
  menusClosed: 0,
  focused: [] as string[],
  modesSet: [] as string[],
}));

vi.mock("../../../host/query", () => ({
  vaultStatus: () => {
    world.statusAsked += 1;
    return world.status();
  },
  settings: () => {
    world.settingsAsked += 1;
    return world.settings();
  },
}));
vi.mock("../../../i18n/strings", () => ({
  t: (key: string, args?: Record<string, unknown>) =>
    [key, args ? JSON.stringify(args) : "", world.language === "it" ? "" : `(${world.language})`].filter(Boolean).join(" "),
  onLanguage: (listener: () => void) => {
    world.languageListeners.add(listener);
    return () => world.languageListeners.delete(listener);
  },
}));
vi.mock("../../../state/document-controller", () => ({
  paneOf: (id: string) => (world.panes ? world.panes.get(id) : world.pane),
  selectedMode: (pane: { mode?: { label(): string } } | undefined) => pane?.mode,
  setMode: (id: string) => {
    world.modesSet.push(id);
    return Promise.resolve();
  },
}));
vi.mock("../../../ui/commands", () => ({
  allCommands: () => [],
  displayBinding: (binding: string | null) => (binding ?? "").replace("Mod-", "Ctrl+"),
  // La riga dei suggerimenti (`hints-row.ts`), che la banda monta.
  foldedChord: (binding: string) => (binding.includes("-") ? binding.toLowerCase() : null),
  keyboardPlatform: () => "other",
  keyName: (key: string) => key,
  modifierName: () => null,
  onKeyOverridesLoaded: () => () => {},
  parseChords: (binding: string) => (binding.includes("-") ? [] : null),
}));
vi.mock("../../../ui/menu", () => ({
  showContextMenu: (anchor: HTMLElement, items: NonNullable<typeof world.menu>["items"], options: { onClose?: () => void } = {}) => {
    world.menu = { anchor, items, onClose: options.onClose };
  },
  closeContextMenu: () => {
    const open = world.menu;
    if (!open) return;
    world.menu = null;
    world.menusClosed += 1;
    open.onClose?.();
  },
}));
vi.mock("../../../state/document-session", () => ({
  documentSessions: {
    saveSummary: () => world.summary,
    subscribe: (listener: () => void) => {
      world.sessionListeners.add(listener);
      return () => world.sessionListeners.delete(listener);
    },
  },
}));
vi.mock("../../../state/kernel", () => ({
  onEvent: (_type: string, listener: (event: { key: string }) => void) => {
    world.settingListeners.add(listener);
    return () => world.settingListeners.delete(listener);
  },
}));
vi.mock("../../../state/layout", () => ({
  activeTab: () => world.tab,
  layout: world.layout,
  pane: (id: string) => (world.panes ? world.panes.get(id) : world.pane) ? { id } : undefined,
  focusPane: (id: string) => {
    world.focused.push(id);
    world.layout.focus = id;
  },
}));
vi.mock("../../../state/zoom", () => ({
  zoomBy: (delta: number) => {
    world.zoomed.push(delta);
    return Promise.resolve();
  },
}));
vi.mock("../../../ui/tooltip", () => ({
  setTooltip: (el: Element, text: string) => world.tooltips.set(el, text),
}));

import { openHintSource, resetHintSources } from "../../../editors/core/hints";
import { HINTS_PAUSE_MS } from "./hints-row";
import { realClick } from "../../../kit/testing";
import { mountStatusBand } from "./status-band";

let life: Lifetime;

const el = (id: string): HTMLElement => document.getElementById(id)!;
/// Lascia arrivare le letture e gli osservatori.
const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 6; turn++) await Promise.resolve();
  await new Promise((done) => setTimeout(done, 0));
};

function deferred<T>(): { promise: Promise<T>; resolve(value: T): void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/// Il ruolo di una modalità dal suo nome, come lo dichiarano le superfici vere.
const ROLE: Record<string, string> = { Lettura: "reading", Sorgente: "source" };

/// Un riquadro con `modes` modalità: la prima è quella accesa, col nome dato.
function surface(modes: number, label = "Live"): unknown {
  const active = { id: "m0", contextMode: ROLE[label] ?? "live_preview", label: () => label };
  const others = Array.from({ length: Math.max(0, modes - 1) }, (_, i) => ({
    id: `m${i + 1}`,
    contextMode: "live_preview",
    label: () => `Altra ${i + 1}`,
  }));
  return { surface: { modes: [active, ...others] }, mode: active };
}

beforeEach(() => {
  document.body.innerHTML = `
    <span id="vault-path">Vault del banco</span>
    <div id="panes"><div class="pane" id="p1"></div></div>
    <footer id="status-band">
      <span id="status-index" hidden></span>
      <span id="status-saving" hidden></span>
      <div id="status-end">
        <button type="button" id="status-mode" class="status-mode" aria-haspopup="menu" aria-expanded="false" hidden></button>
      </div>
      <button id="status-fit-width" hidden></button>
      <button id="status-fit-page" hidden></button>
      <button id="status-zoom" hidden></button>
    </footer>`;
  world.status = () => Promise.resolve({ indexing: "idle", watching: true } satisfies Status);
  world.settings = () => Promise.resolve([]);
  world.statusAsked = 0;
  world.settingsAsked = 0;
  world.summary = { state: "salvato", count: 0 };
  world.sessionListeners.clear();
  world.settingListeners.clear();
  world.languageListeners.clear();
  world.language = "it";
  world.tab = null;
  world.pane = undefined;
  world.panes = null;
  world.layout.focus = "p1";
  world.zoomed = [];
  world.tooltips.clear();
  world.menu = null;
  world.menusClosed = 0;
  world.focused = [];
  world.modesSet = [];
  state.vaultRoot = "/casa/vault";
  life = openLifetime();
});

afterEach(() => {
  life.close();
  state.vaultRoot = "";
  document.body.replaceChildren();
});

describe("il vault", () => {
  it("non ripete il nome che il chip dice già", () => {
    mountStatusBand(life);
    expect(document.getElementById("status-band")!.textContent).not.toContain("Vault del banco");
  });

  it("senza un vault non dice niente", () => {
    state.vaultRoot = "";
    mountStatusBand(life);
    for (const id of ["status-index", "status-saving", "status-mode"]) {
      expect(el(id).hidden, id).toBe(true);
    }
    expect(world.statusAsked).toBe(0);
  });
});

describe("l'indice", () => {
  it("a posto non dice niente", async () => {
    mountStatusBand(life);
    await settle();
    expect(el("status-index").hidden).toBe(true);
  });

  it("dice che sta indicizzando", async () => {
    world.status = () => Promise.resolve({ indexing: "running", watching: true });
    mountStatusBand(life);
    await settle();
    expect(el("status-index").textContent).toBe("frame.status.indexing");
    expect(el("status-index").dataset.tone).toBe("busy");
  });

  it("dice che il disco non è sorvegliato", async () => {
    world.status = () => Promise.resolve({ indexing: "idle", watching: false });
    mountStatusBand(life);
    await settle();
    expect(el("status-index").textContent).toBe("frame.status.unwatched");
    expect(el("status-index").dataset.tone).toBe("warn");
  });

  it("una lettura fallita non lascia una frase vecchia", async () => {
    world.status = () => Promise.resolve({ indexing: "running", watching: true });
    mountStatusBand(life);
    await settle();
    world.status = () => Promise.reject(new Error("giù"));
    emit("documents");
    await settle();
    expect(el("status-index").hidden).toBe(true);
  });

  it("rilegge quando cambiano i documenti", async () => {
    mountStatusBand(life);
    await settle();
    const before = world.statusAsked;
    emit("documents");
    await settle();
    expect(world.statusAsked).toBe(before + 1);
  });

  it("la risposta di un vault già chiuso non scrive", async () => {
    const slow = deferred<Status>();
    world.status = () => slow.promise;
    mountStatusBand(life);
    state.vaultRoot = "";
    emit("vault", "");
    slow.resolve({ indexing: "running", watching: true });
    await settle();
    expect(el("status-index").hidden).toBe(true);
    expect(el("status-index").textContent).toBe("");
  });

  it("di due letture vale l'ultima partita", async () => {
    const first = deferred<Status>();
    world.status = () => first.promise;
    mountStatusBand(life);
    world.status = () => Promise.resolve({ indexing: "idle", watching: false });
    emit("documents");
    await settle();
    first.resolve({ indexing: "running", watching: true });
    await settle();
    expect(el("status-index").textContent).toBe("frame.status.unwatched");
  });
});

describe("il salvataggio", () => {
  it("dice che è tutto salvato", () => {
    mountStatusBand(life);
    expect(el("status-saving").textContent).toBe("frame.status.saved");
    expect(el("status-saving").dataset.tone).toBe("ok");
  });

  const tell = (state: string, count: number): void => {
    world.summary = { state, count };
    for (const listener of world.sessionListeners) listener();
  };

  it("un documento da salvare si dice con la parola della testata (UX-022)", () => {
    mountStatusBand(life);
    tell("non_salvato", 1);
    // La testata dice `save.unsaved` («Non salvato»): la banda lo stesso, non
    // un secondo nome («Da salvare: 1») per la stessa cosa.
    expect(el("status-saving").textContent).toBe("save.unsaved");
    expect(el("status-saving").dataset.tone).toBe("busy");
    tell("in_corso", 1);
    expect(el("status-saving").textContent).toBe("save.saving");
    tell("salvato", 0);
    expect(el("status-saving").textContent).toBe("frame.status.saved");
    expect(el("status-saving").dataset.tone).toBe("ok");
  });

  it("un salvataggio fallito si dice come in testata, col tono d'avviso (UX-041)", () => {
    mountStatusBand(life);
    tell("fallito", 1);
    expect(el("status-saving").textContent).toBe("save.failed");
    expect(el("status-saving").dataset.tone).toBe("warn");
    tell("conflitto", 1);
    expect(el("status-saving").textContent).toBe("save.conflitto");
    expect(el("status-saving").dataset.tone).toBe("warn");
  });

  it("conta ciò che è aperto, non solo il foglio a fuoco, con la stessa parola", () => {
    mountStatusBand(life);
    tell("non_salvato", 2);
    expect(el("status-saving").textContent).toBe('frame.status.many {"state":"save.unsaved","count":2}');
    tell("salvato", 0);
    expect(el("status-saving").textContent).toBe("frame.status.saved");
  });

  it("un evento che non cambia il conto non tocca la voce (T20e)", async () => {
    mountStatusBand(life);
    world.summary = { state: "non_salvato", count: 1 };
    for (const listener of world.sessionListeners) listener();
    const records: MutationRecord[] = [];
    const watch = new MutationObserver((found) => records.push(...found));
    watch.observe(el("status-saving"), { attributes: true, childList: true, characterData: true, subtree: true });
    // Ogni tratto della penna è un evento della sessione, e il conto resta uno.
    for (let k = 0; k < 3; k += 1) for (const listener of world.sessionListeners) listener();
    await Promise.resolve();
    records.push(...watch.takeRecords());
    expect(records).toEqual([]);
    world.summary = { state: "salvato", count: 0 };
    for (const listener of world.sessionListeners) listener();
    await Promise.resolve();
    records.push(...watch.takeRecords());
    watch.disconnect();
    expect(records.length).toBeGreaterThan(0);
    expect(el("status-saving").textContent).toBe("frame.status.saved");
    expect(el("status-saving").dataset.tone).toBe("ok");
  });
});

describe("la modalità", () => {
  it("si dice solo se la superficie ne ha più d'una", () => {
    world.tab = { k: "doc" };
    world.pane = surface(3, "Lettura");
    mountStatusBand(life);
    expect(el("status-mode").textContent).toBe("Lettura");
    world.pane = surface(1);
    emit("layout");
    expect(el("status-mode").hidden).toBe(true);
  });

  it("una linguetta che non è un documento non ha modalità", () => {
    world.tab = { k: "view" };
    world.pane = surface(3);
    mountStatusBand(life);
    expect(el("status-mode").hidden).toBe(true);
  });

  it("rilegge quando il controllore scrive la modalità sul riquadro", async () => {
    world.tab = { k: "doc" };
    world.pane = surface(3, "Live");
    mountStatusBand(life);
    world.pane = surface(3, "Sorgente");
    el("p1").dataset.mode = "source";
    await settle();
    expect(el("status-mode").textContent).toBe("Sorgente");
  });

  it("con due riquadri dice quella del riquadro a fuoco, e cambia quando il fuoco passa", () => {
    world.tab = { k: "doc" };
    world.panes = new Map([
      ["p1", surface(4, "Live")],
      ["p2", surface(3, "Sorgente")],
    ]);
    mountStatusBand(life);
    expect(el("status-mode").textContent).toBe("Live");
    world.layout.focus = "p2";
    emit("layout");
    expect(el("status-mode").textContent).toBe("Sorgente");
    world.layout.focus = "p1";
    emit("layout");
    expect(el("status-mode").textContent).toBe("Live");
  });

  it("una superficie con una modalità sola, come un'immagine, non la dice", () => {
    world.tab = { k: "doc" };
    world.panes = new Map([
      ["p1", surface(4, "Live")],
      ["p2", surface(1, "Immagine")],
    ]);
    mountStatusBand(life);
    expect(el("status-mode").hidden).toBe(false);
    world.layout.focus = "p2";
    emit("layout");
    expect(el("status-mode").hidden).toBe(true);
    expect(el("status-mode").textContent).toBe("");
  });

  it("è un bottone con la figura, il nome e la freccia della modalità del riquadro a fuoco (T3)", () => {
    world.tab = { k: "doc" };
    world.panes = new Map([
      ["p1", surface(4, "Live")],
      ["p2", surface(3, "Sorgente")],
    ]);
    mountStatusBand(life);
    const button = el("status-mode");
    const figure = () => button.querySelector(":scope > svg")?.getAttribute("data-icon");
    const name = () => button.querySelector(":scope > .status-mode-name")?.textContent;
    expect(button.tagName).toBe("BUTTON");
    expect(figure()).toBe("pen");
    expect(name()).toBe("Live");
    const arrow = button.querySelector<HTMLElement>(":scope > .status-mode-arrow")!;
    expect(arrow.getAttribute("aria-hidden")).toBe("true");
    expect(arrow.querySelector("svg")?.getAttribute("data-icon")).toBe("chevron-up");
    expect(button.lastElementChild).toBe(arrow);
    expect(button.getAttribute("aria-label")).toBe('document.toolbar.mode_current {"mode":"Live"}');
    // Lo stesso giro senza cambiare modalità non riscrive la figura.
    const svg = button.querySelector(":scope > svg");
    emit("layout");
    expect(button.querySelector(":scope > svg")).toBe(svg);
    world.layout.focus = "p2";
    emit("layout");
    expect(figure()).toBe("code");
    expect(name()).toBe("Sorgente");
    expect(button.getAttribute("aria-label")).toBe('document.toolbar.mode_current {"mode":"Sorgente"}');
  });

  it("la figura che l'editor registra col motore arriva quando la superficie si fa sentire", async () => {
    const { registerIcon } = await import("../../../ui/icons");
    const listeners = new Set<() => void>();
    const status = {
      items: () => [],
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const active = { id: "page", contextMode: "live_preview", icon: "t3-figura-tarda", label: () => "Pagina" };
    world.tab = { k: "doc" };
    world.pane = { surface: { modes: [active, { id: "read", contextMode: "reading", label: () => "Lettura" }], status }, mode: active };
    mountStatusBand(life);
    const figure = () => el("status-mode").querySelector(":scope > svg")?.getAttribute("data-icon");
    // Finché nessuno la disegna vale quella del ruolo.
    expect(figure()).toBe("pen");
    const release = registerIcon("t3-figura-tarda", ["M4 4h16"]);
    try {
      for (const listener of listeners) listener();
      expect(figure()).toBe("t3-figura-tarda");
    } finally {
      release();
    }
  });

  it("il clic apre il menu del riquadro a fuoco, e la voce cambia la modalità di quel riquadro", () => {
    world.tab = { k: "doc" };
    world.panes = new Map([
      ["p1", surface(4, "Live")],
      ["p2", surface(3, "Sorgente")],
    ]);
    world.layout.focus = "p2";
    mountStatusBand(life);
    const button = el("status-mode");
    button.click();
    expect(world.menu?.anchor).toBe(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(world.menu!.items.map((item) => item.label)).toEqual(["Sorgente", "Altra 1", "Altra 2"]);
    expect(world.menu!.items.filter((item) => item.checked).map((item) => item.label)).toEqual(["Sorgente"]);
    // Il menu, chiudendosi, renderebbe il fuoco all'editor dell'altro riquadro:
    // la voce sceglie lo stesso per il suo.
    world.layout.focus = "p1";
    world.menu!.items[1]!.run!();
    expect(world.focused[world.focused.length - 1]).toBe("p2");
    expect(world.layout.focus).toBe("p2");
    expect(world.modesSet).toEqual(["m1"]);
  });

  it("↑ apre il menu, e alla chiusura il fuoco torna al bottone", () => {
    world.tab = { k: "doc" };
    world.pane = surface(3, "Live");
    mountStatusBand(life);
    const button = el("status-mode") as HTMLButtonElement;
    const other = document.createElement("button");
    document.body.append(other);
    other.focus();
    button.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(world.menu).toBeNull();
    button.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }));
    expect(world.menu?.anchor).toBe(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    // Esc o un clic fuori: il menu si chiude e il fuoco torna qui, anche se il
    // clic non gliel'aveva dato.
    world.menu!.onClose!();
    world.menu = null;
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(button);
  });

  it("una superficie con una modalità sola non apre niente", () => {
    world.tab = { k: "doc" };
    world.pane = surface(1, "Immagine");
    mountStatusBand(life);
    el("status-mode").click();
    expect(world.menu).toBeNull();
  });

  it("il riquadro si chiude col menu aperto: il menu si chiude", () => {
    world.tab = { k: "doc" };
    world.panes = new Map([
      ["p1", surface(4, "Live")],
      ["p2", surface(3, "Sorgente")],
    ]);
    world.layout.focus = "p2";
    mountStatusBand(life);
    el("status-mode").click();
    expect(world.menu).not.toBeNull();
    // Il fuoco che passa all'altro riquadro non chiude niente: il menu è del
    // riquadro per cui si è aperto.
    world.layout.focus = "p1";
    emit("layout");
    expect(world.menusClosed).toBe(0);
    world.panes.delete("p2");
    emit("layout");
    expect(world.menusClosed).toBe(1);
    expect(el("status-mode").getAttribute("aria-expanded")).toBe("false");
  });

  it("smontata col menu aperto lo chiude, e il bottone non apre più", () => {
    world.tab = { k: "doc" };
    world.pane = surface(3, "Live");
    mountStatusBand(life);
    el("status-mode").click();
    life.close();
    expect(world.menusClosed).toBe(1);
    el("status-mode").click();
    expect(world.menu).toBeNull();
  });

  it("il fuoco su un riquadro vuoto non dice niente, e tornato sulla nota la ridice", () => {
    world.tab = { k: "doc" };
    world.panes = new Map([["p1", surface(4, "Live")], ["p2", { surface: null }]]);
    mountStatusBand(life);
    expect(el("status-mode").textContent).toBe("Live");
    world.layout.focus = "p2";
    world.tab = null;
    emit("layout");
    expect(el("status-mode").hidden).toBe(true);
    world.layout.focus = "p1";
    world.tab = { k: "doc" };
    emit("layout");
    expect(el("status-mode").hidden).toBe(false);
    expect(el("status-mode").textContent).toBe("Live");
  });
});

describe("la carta adattata alla vista", () => {
  /// Una superficie che offre gli adattamenti finché è in Pagina; `changed`
  /// è ciò che dice quando le offerte cambiano.
  function paperPane(inPage: { value: boolean }) {
    let fit: "width" | "page" | null = null;
    const asked: ("width" | "page" | null)[] = [];
    const listeners = new Set<() => void>();
    const changed = () => {
      for (const listener of listeners) listener();
    };
    const pane = {
      surface: {
        modes: [{ id: "document" }, { id: "writing" }],
        paperFit: {
          offers: () => (inPage.value ? (["width", "page"] as const) : []),
          current: () => fit,
          set: (next: "width" | "page" | null) => {
            fit = next;
            asked.push(next);
          },
          subscribe: (listener: () => void) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
          },
        },
      },
      mode: { label: () => "Pagina" },
    };
    return { pane, asked, changed, listeners };
  }

  it("si offre soltanto dove la superficie lo offre, e un altro clic torna alla carta vera", async () => {
    const inPage = { value: true };
    const { pane, asked, changed } = paperPane(inPage);
    world.tab = { k: "doc" };
    world.pane = pane;
    mountStatusBand(life);
    await settle();
    const width = el("status-fit-width");
    const whole = el("status-fit-page");
    expect([width.hidden, whole.hidden]).toEqual([false, false]);
    expect(width.textContent).toBe("frame.status.fit.width");
    expect(width.getAttribute("aria-pressed")).toBe("false");
    width.click();
    expect(width.getAttribute("aria-pressed")).toBe("true");
    whole.click();
    expect([width.getAttribute("aria-pressed"), whole.getAttribute("aria-pressed")]).toEqual(["false", "true"]);
    whole.click();
    expect(asked).toEqual(["width", "page", null]);
    // Fuori da Pagina, e senza la capacità, non si vede.
    inPage.value = false;
    changed();
    expect([width.hidden, whole.hidden]).toEqual([true, true]);
    world.pane = surface(3);
    for (const listener of world.languageListeners) listener();
    expect(width.hidden).toBe(true);
  });

  it("si accende quando la pagina arriva dopo il riquadro, e lascia la superficie che non è più a fuoco", async () => {
    const inPage = { value: false };
    const { pane, changed, listeners } = paperPane(inPage);
    world.tab = { k: "doc" };
    world.pane = pane;
    mountStatusBand(life);
    await settle();
    expect(el("status-fit-width").hidden).toBe(true);
    // Il motore è pronto: la superficie lo dice, senza un evento della shell.
    inPage.value = true;
    changed();
    expect(el("status-fit-width").hidden).toBe(false);
    world.pane = surface(3);
    for (const listener of world.languageListeners) listener();
    expect(listeners.size).toBe(0);
  });

  it("chiusa la banda, non ascolta più la superficie", async () => {
    const { pane, listeners } = paperPane({ value: true });
    world.tab = { k: "doc" };
    world.pane = pane;
    mountStatusBand(life);
    await settle();
    expect(listeners.size).toBe(1);
    life.close();
    expect(listeners.size).toBe(0);
  });
});

describe("la somma delle celle scelte (T55)", () => {
  /// Un riquadro che dà le celle scelte, come una tabella della nota o una
  /// Base: `chosen` è ciò che la superficie mostra adesso.
  function cellsPane(chosen: { values: (string | number)[] | null }) {
    const listeners = new Set<() => void>();
    let reads = 0;
    const pane = {
      surface: {
        modes: [{ id: "a" }],
        cellSelection: {
          read: () => {
            reads++;
            return chosen.values ? { locale: "it", values: () => chosen.values! } : null;
          },
          subscribe(listener: () => void) {
            listeners.add(listener);
            return () => listeners.delete(listener);
          },
        },
      },
    };
    const changed = () => {
      for (const listener of [...listeners]) listener();
    };
    return { pane, changed, listeners, reads: () => reads };
  }
  const sumEl = () => document.getElementById("status-sum");
  const values = () => [...sumEl()!.querySelectorAll("button[data-stat]:not([hidden]) .status-sum-value")].map((each) => each.textContent);

  it("chi non vede la banda sente la somma, a voce bassa, quando la scelta cambia", () => {
    const chosen = { values: null as (string | number)[] | null };
    const { pane, changed } = cellsPane(chosen);
    world.tab = { k: "doc" };
    world.pane = pane;
    mountStatusBand(life);
    const voice = document.getElementById("status-sum-voice")!;
    expect(voice.getAttribute("role")).toBe("status");
    expect(voice.getAttribute("aria-live")).toBe("polite");
    expect(voice.classList.contains("sr-only")).toBe(true);
    // Fuori dalla voce che si nasconde: una regione nascosta non parla.
    expect(voice.closest("[hidden]")).toBeNull();
    expect(voice.textContent).toBe("");
    chosen.values = ["1.240", "860", "420"];
    changed();
    // Le parole vere le prova `selection-sum.test.ts`; qui le stringhe sono
    // finte, e conta che i numeri ci siano.
    expect(voice.textContent).toContain('"value":"2.520"');
    expect(voice.textContent).toContain('"value":"840"');
    chosen.values = null;
    changed();
    expect(voice.textContent).toBe("");
  });

  it("con due celle numeriche dice somma, media e conteggio, e le parole si fanno da parte", () => {
    const chosen = { values: null as (string | number)[] | null };
    const { pane, changed } = cellsPane(chosen);
    world.tab = { k: "doc" };
    world.pane = pane;
    mountStatusBand(life);
    expect(sumEl()?.hidden).toBe(true);
    expect(el("status-band").hasAttribute("data-selection-sum")).toBe(false);
    chosen.values = ["1.240", "860", "Trasporti", "", "420"];
    changed();
    expect(sumEl()?.hidden).toBe(false);
    expect(values()).toEqual(["2.520", "840", "3"]);
    expect(el("status-band").hasAttribute("data-selection-sum")).toBe(true);
    // Una cella numerica sola: torna il conto delle parole.
    chosen.values = ["12", "testo"];
    changed();
    expect(sumEl()?.hidden).toBe(true);
    expect(el("status-band").hasAttribute("data-selection-sum")).toBe(false);
  });

  it("legge le celle una volta per avviso della superficie, non per ogni evento della shell", () => {
    const chosen = { values: ["1", "2"] as (string | number)[] | null };
    const { pane, changed, reads } = cellsPane(chosen);
    world.tab = { k: "doc" };
    world.pane = pane;
    mountStatusBand(life);
    const before = reads();
    changed();
    expect(reads()).toBe(before + 1);
  });

  it("segue il riquadro a fuoco: un altro riquadro la spegne e smette di ascoltare", () => {
    const { pane, listeners } = cellsPane({ values: ["1", "2"] });
    world.tab = { k: "doc" };
    world.pane = pane;
    mountStatusBand(life);
    expect(sumEl()?.hidden).toBe(false);
    expect(listeners.size).toBe(1);
    world.pane = surface(2);
    emit("layout");
    expect(sumEl()?.hidden).toBe(true);
    expect(listeners.size).toBe(0);
    expect(el("status-band").hasAttribute("data-selection-sum")).toBe(false);
  });

  it("chiusa la banda, la voce se ne va e la superficie non è più ascoltata", () => {
    const { pane, listeners } = cellsPane({ values: ["1", "2"] });
    world.tab = { k: "doc" };
    world.pane = pane;
    mountStatusBand(life);
    life.close();
    expect(sumEl()).toBeNull();
    expect(listeners.size).toBe(0);
    expect(el("status-band").hasAttribute("data-selection-sum")).toBe(false);
  });
});

describe("la riga dei suggerimenti (T14)", () => {
  /// Le view di stato al loro posto, come in `index.html`: la somma va subito
  /// dopo di loro, la riga dopo la somma, il lato destro in fondo.
  const withViews = (): void => {
    const views = document.createElement("div");
    views.id = "views-status";
    el("status-end").before(views);
  };
  const pause = () => new Promise((done) => setTimeout(done, HINTS_PAUSE_MS + 20));

  // Spenta di serie (`editor.hints`): questi casi parlano della riga accesa.
  beforeEach(() => {
    world.settings = () => Promise.resolve([{ spec: { key: "editor.hints" }, value: true }]);
  });
  afterEach(() => resetHintSources());

  it("sta al centro, dopo la somma e prima del lato destro, nascosta ai lettori di schermo", () => {
    withViews();
    mountStatusBand(life);
    const row = el("status-hints");
    expect(row.getAttribute("aria-hidden")).toBe("true");
    expect(row.nextElementSibling).toBe(el("status-end"));
    expect(el("views-status").nextElementSibling).toBe(document.getElementById("status-sum"));
    expect([...el("status-band").children].indexOf(row)).toBeGreaterThan([...el("status-band").children].indexOf(document.getElementById("status-sum")!));
    life.close();
    expect(document.getElementById("status-hints")).toBeNull();
  });

  it("senza niente da dire resta al suo posto, vuota: la banda non salta", async () => {
    withViews();
    mountStatusBand(life);
    const hints = openHintSource(() => ({ id: "vuoto", items: [] }));
    hints.changed(true);
    await pause();
    const row = el("status-hints");
    expect(row.hidden).toBe(false);
    expect(row.childElementCount).toBe(0);
    expect(row.nextElementSibling).toBe(el("status-end"));
  });

  it("la somma delle celle prende il posto: la riga cede voci intere, mai metà", async () => {
    withViews();
    const listeners = new Set<() => void>();
    let chosen: string[] | null = null;
    world.tab = { k: "doc" };
    world.pane = {
      surface: {
        modes: [{ id: "a" }],
        cellSelection: {
          read: () => (chosen ? { locale: "it", values: () => chosen! } : null),
          subscribe(listener: () => void) {
            listeners.add(listener);
            return () => listeners.delete(listener);
          },
        },
      },
    };
    // La riga rifà la misura quando la sua larghezza cambia: l'osservatore
    // lo chiama il test, happy-dom non impagina.
    const resized: (() => void)[] = [];
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: () => void) {
        resized.push(callback);
      }
      observe() {}
      disconnect() {}
    });
    mountStatusBand(life);
    vi.unstubAllGlobals();
    const row = el("status-hints");
    // Lo spazio della riga: 200 px liberi, che la somma accorcia a 90; ogni
    // voce ne vuole 70.
    let room = 200;
    Object.defineProperty(row, "clientWidth", { configurable: true, get: () => room });
    Object.defineProperty(row, "scrollWidth", { configurable: true, get: () => row.querySelectorAll(".status-hints-item").length * 70 });
    const hints = openHintSource(() => ({
      id: "tabella",
      items: [
        { keys: ["Enter"], say: "modifica" },
        { keys: ["Tab"], say: "avanti" },
        { keys: ["Escape"], say: "esce" },
      ],
    }));
    hints.changed(true);
    await pause();
    expect(row.querySelectorAll(".status-hints-item")).toHaveLength(2);
    expect(row.lastElementChild?.classList.contains("status-hints-item")).toBe(true);
    chosen = ["1.240", "860"];
    room = 90;
    for (const listener of [...listeners]) listener();
    expect(document.getElementById("status-sum")?.hidden).toBe(false);
    for (const callback of resized) callback();
    // Con la somma: una voce intera, senza il punto rimasto in fondo.
    expect(row.querySelectorAll(".status-hints-item")).toHaveLength(1);
    expect(row.querySelector(".status-hints-dot")).toBeNull();
    // Invio si legge col nome del catalogo, qui la chiave di `t` finta.
    expect(row.textContent).toBe("context.key.enter modifica");
  });
});

describe("le voci della superficie", () => {
  function statusPane() {
    const listeners = new Set<() => void>();
    const said = { items: [] as { id: string; text: string; hint?: string; open?: () => void }[] };
    const pane = {
      surface: {
        modes: [{ id: "a" }, { id: "b" }],
        status: {
          counts: true,
          items: () => said.items,
          subscribe(listener: () => void) {
            listeners.add(listener);
            return () => listeners.delete(listener);
          },
        },
      },
      mode: { label: () => "Pagina" },
    };
    const changed = () => {
      for (const listener of [...listeners]) listener();
    };
    return { pane, said, changed, listeners };
  }
  // «Si scrive» porta anche lui `data-surface-item`, ma non è una voce della
  // superficie: ha la sua parte, più sotto.
  const items = () => [...document.querySelectorAll<HTMLElement>("[data-surface-item]:not(#status-standing)")];

  it("stanno prima della modalità, un clic apre, e il conteggio dichiarato si fa da parte", async () => {
    const { pane, said, changed } = statusPane();
    const opened: string[] = [];
    said.items = [
      { id: "page", text: "Pagina 1 di 2" },
      { id: "words", text: "418 parole", hint: "Apri il conteggio", open: () => opened.push("words") },
    ];
    world.tab = { k: "doc" };
    world.pane = pane;
    mountStatusBand(life);
    await settle();
    expect(items().map((each) => [each.tagName, each.textContent])).toEqual([
      ["SPAN", "Pagina 1 di 2"],
      ["BUTTON", "418 parole"],
    ]);
    // Prima di «Si scrive», che sta subito prima della modalità.
    expect(items()[1]!.nextElementSibling).toBe(el("status-standing"));
    expect(el("status-standing").nextElementSibling).toBe(el("status-mode"));
    expect(world.tooltips.get(items()[1]!)).toBe("Apri il conteggio");
    expect(el("status-band").hasAttribute("data-surface-counts")).toBe(true);
    items()[1]!.click();
    expect(opened).toEqual(["words"]);
    // Una selezione cambia il numero: lo stesso pulsante, che tiene il fuoco.
    const words = items()[1]!;
    words.focus();
    said.items = [said.items[0]!, { ...said.items[1]!, text: "12 di 418 parole" }, { id: "tracking", text: "Registra" }];
    changed();
    expect(items()[1]).toBe(words);
    expect(document.activeElement).toBe(words);
    expect(items().map((each) => each.textContent)).toEqual(["Pagina 1 di 2", "12 di 418 parole", "Registra"]);
    // Scrittura: niente fogli.
    said.items = said.items.slice(1);
    changed();
    expect(items().map((each) => each.dataset.surfaceItem)).toEqual(["words", "tracking"]);
  });

  it("una superficie senza voci, o fuori fuoco, non lascia niente e non è più ascoltata", async () => {
    const { pane, said, listeners } = statusPane();
    said.items = [{ id: "words", text: "3 parole" }];
    world.tab = { k: "doc" };
    world.pane = pane;
    mountStatusBand(life);
    await settle();
    expect(items()).toHaveLength(1);
    world.pane = surface(3);
    for (const listener of world.languageListeners) listener();
    expect(items()).toHaveLength(0);
    expect(listeners.size).toBe(0);
    expect(el("status-band").hasAttribute("data-surface-counts")).toBe(false);
    world.pane = pane;
    for (const listener of world.languageListeners) listener();
    expect(listeners.size).toBe(1);
    life.close();
    expect(listeners.size).toBe(0);
    expect(items()).toHaveLength(0);
  });
});

describe("«Si scrive»", () => {
  type Kind = "writes" | "closed" | "body" | "readonly";
  const TEXT: Record<Kind, string> = { writes: "Si scrive", closed: "2 parti chiuse", body: "Solo il testo", readonly: "Sola lettura" };
  /// Una superficie con lo stato del documento, che si può cambiare.
  function standingPane(first: Kind | null) {
    let kind = first;
    const listeners = new Set<() => void>();
    const pane = {
      surface: {
        modes: [{ id: "a" }, { id: "b" }],
        standing: {
          current: () => (kind ? { kind, text: TEXT[kind], title: `${TEXT[kind]}, per esteso`, body: "", recording: false } : null),
          subscribe(listener: () => void) {
            listeners.add(listener);
            return () => listeners.delete(listener);
          },
        },
      },
      mode: { label: () => "Pagina" },
    };
    return {
      pane,
      listeners,
      set(next: Kind | null) {
        kind = next;
        for (const listener of [...listeners]) listener();
      },
    };
  }
  const button = () => el("status-standing") as HTMLButtonElement;

  it("nasce in JS prima della modalità, e si vede solo quando il documento si scrive tutto", () => {
    const doc = standingPane("writes");
    world.tab = { k: "doc" };
    world.pane = doc.pane;
    mountStatusBand(life);
    const standing = button();
    expect(standing.tagName).toBe("BUTTON");
    expect([...standing.classList]).toEqual(["status-item", "status-item--button", "status-standing"]);
    expect(standing.dataset.surfaceItem).toBe("standing");
    expect(standing.getAttribute("aria-haspopup")).toBe("dialog");
    expect(standing.nextElementSibling).toBe(el("status-mode"));
    expect(standing.hidden).toBe(false);
    expect(standing.textContent).toBe("Si scrive");
    expect(standing.querySelector(".status-standing-mark")!.getAttribute("aria-hidden")).toBe("true");
    expect(standing.getAttribute("aria-label")).toBe('document.standing.label {"state":"Si scrive"}');
    expect(world.tooltips.get(standing)).toBe("Si scrive, per esteso");
    // Gli altri stati restano nel chip della testata: la banda si spegne.
    for (const kind of ["closed", "body", "readonly"] as const) {
      doc.set(kind);
      expect(standing.hidden, kind).toBe(true);
    }
    doc.set("writes");
    expect(standing.hidden).toBe(false);
    doc.set(null);
    expect(standing.hidden).toBe(true);
  });

  it("premuto, chiede la spiegazione con sé come ancora", () => {
    world.tab = { k: "doc" };
    world.pane = standingPane("writes").pane;
    mountStatusBand(life);
    const anchors: HTMLElement[] = [];
    life.add(on("standing-open", (anchor) => anchors.push(anchor)));
    button().click();
    expect(anchors).toEqual([button()]);
  });

  it("segue il riquadro a fuoco, e un riquadro vuoto o una vista non lo accendono", () => {
    const writes = standingPane("writes");
    const readonly = standingPane("readonly");
    world.tab = { k: "doc" };
    world.panes = new Map<string, unknown>([
      ["p1", writes.pane],
      ["p2", readonly.pane],
      ["p3", {}],
    ]);
    mountStatusBand(life);
    expect(button().hidden).toBe(false);
    world.layout.focus = "p2";
    emit("layout");
    expect(button().hidden).toBe(true);
    // Ascolta solo il riquadro a fuoco.
    expect(writes.listeners.size).toBe(0);
    expect(readonly.listeners.size).toBe(1);
    world.layout.focus = "p3";
    emit("layout");
    expect(button().hidden).toBe(true);
    expect(readonly.listeners.size).toBe(0);
    world.layout.focus = "p1";
    emit("layout");
    expect(button().hidden).toBe(false);
    world.tab = { k: "view" };
    emit("active-doc", null);
    expect(button().hidden).toBe(true);
    expect(writes.listeners.size).toBe(0);
  });

  it("smontata, il bottone se ne va e lo stato non è più ascoltato", () => {
    const doc = standingPane("writes");
    world.tab = { k: "doc" };
    world.pane = doc.pane;
    mountStatusBand(life);
    expect(doc.listeners.size).toBe(1);
    life.close();
    expect(document.getElementById("status-standing")).toBeNull();
    expect(doc.listeners.size).toBe(0);
  });
});

describe("il segno che si accende", () => {
  it("«Registra» batte una volta quando si accende, non quando si torna al documento", async () => {
    const driver = createManualDriver();
    setMotionDriver(driver);
    try {
      const listeners = new Set<() => void>();
      const said = { items: [{ id: "words", text: "3 parole" }] as { id: string; text: string; beat?: boolean }[] };
      const status = {
        counts: true,
        items: () => said.items,
        subscribe(listener: () => void) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      };
      const pane = { surface: { modes: [{ id: "a" }], status }, mode: { label: () => "Pagina" } };
      world.tab = { k: "doc" };
      world.pane = pane;
      mountStatusBand(life);
      await settle();
      expect(driver.plays).toHaveLength(0);
      // Si accende: un battito, sulla scala, con la molla.
      said.items = [...said.items, { id: "tracking", text: "Registra", beat: true }];
      for (const listener of [...listeners]) listener();
      const sign = document.querySelector<HTMLElement>('[data-surface-item="tracking"]')!;
      expect(driver.plays.map((play) => play.el)).toEqual([sign]);
      expect(driver.plays[0]!.keyframes.every((frame) => frame.opacity === undefined)).toBe(true);
      // Ridisegnare non batte di nuovo.
      for (const listener of [...listeners]) listener();
      expect(driver.plays).toHaveLength(1);
      driver.advance(2000);
      expect(activeMotions()).toBe(0);
      // Un altro foglio, poi di nuovo il documento che registra già: niente.
      world.pane = surface(3);
      for (const listener of world.languageListeners) listener();
      world.pane = pane;
      for (const listener of world.languageListeners) listener();
      expect(document.querySelector('[data-surface-item="tracking"]')).not.toBeNull();
      expect(driver.plays).toHaveLength(1);
    } finally {
      setMotionDriver(null);
    }
  });
});

describe("lo zoom", () => {
  const zoomAt = (value: unknown) => () => Promise.resolve([{ spec: { key: "appearance.zoom" }, value }]);

  it("al cento per cento non si vede", async () => {
    world.settings = zoomAt(1);
    mountStatusBand(life);
    await settle();
    expect(el("status-zoom").hidden).toBe(true);
  });

  it("fuori dal cento si vede, con la percentuale, e un clic lo riporta", async () => {
    world.settings = zoomAt(1.25);
    mountStatusBand(life);
    await settle();
    const zoom = el("status-zoom");
    expect(zoom.hidden).toBe(false);
    expect(zoom.textContent).toBe("125%");
    expect(zoom.getAttribute("aria-label")).toBe('frame.status.zoom {"percent":125}');
    zoom.click();
    expect(world.zoomed).toEqual([0]);
  });

  it("rilegge quando cambia lo zoom, non per un'altra impostazione", async () => {
    world.settings = zoomAt(1);
    mountStatusBand(life);
    await settle();
    const before = world.settingsAsked;
    for (const listener of world.settingListeners) listener({ key: "appearance.font" });
    await settle();
    expect(world.settingsAsked).toBe(before);
    world.settings = zoomAt(0.9);
    for (const listener of world.settingListeners) listener({ key: "appearance.zoom" });
    await settle();
    expect(el("status-zoom").textContent).toBe("90%");
  });

  it("una lettura fallita lascia ciò che c'era", async () => {
    world.settings = zoomAt(1.5);
    mountStatusBand(life);
    await settle();
    world.settings = () => Promise.reject(new Error("giù"));
    for (const listener of world.settingListeners) listener({ key: "appearance.zoom" });
    await settle();
    expect(el("status-zoom").textContent).toBe("150%");
  });
});

describe("il fuoco di chi scrive (IMP-6401)", () => {
  /// Il documento che ha il fuoco: un campo basta, conta solo dove va il fuoco.
  function writer(): HTMLTextAreaElement {
    const note = document.createElement("textarea");
    document.body.append(note);
    note.focus();
    return note;
  }

  it("lo zoom al 100% e la carta adattata sono comandi sul posto: il clic lascia il fuoco al documento", async () => {
    world.settings = () => Promise.resolve([{ spec: { key: "appearance.zoom" }, value: 1.25 }]);
    world.tab = { k: "doc" };
    world.pane = {
      surface: {
        modes: [{ id: "document" }, { id: "writing" }],
        paperFit: { offers: () => ["width", "page"], current: () => null, set: () => {}, subscribe: () => () => {} },
      },
      mode: { label: () => "Pagina" },
    };
    mountStatusBand(life);
    await settle();
    const note = writer();
    realClick(el("status-zoom"));
    expect(world.zoomed).toEqual([0]);
    expect(document.activeElement).toBe(note);
    realClick(el("status-fit-width"));
    expect(document.activeElement).toBe(note);
    realClick(el("status-fit-page"));
    expect(document.activeElement).toBe(note);
    // Con la tastiera il bottone prende il fuoco e lo tiene.
    el("status-zoom").focus();
    el("status-zoom").click();
    expect(document.activeElement).toBe(el("status-zoom"));
  });

  it("una voce della superficie lascia il fuoco solo se agisce sul posto; quella che apre lo prende", async () => {
    const done: string[] = [];
    world.tab = { k: "doc" };
    world.pane = {
      surface: {
        modes: [{ id: "a" }, { id: "b" }],
        status: {
          counts: false,
          items: () => [
            { id: "zoom", text: "100%", open: () => done.push("zoom"), inPlace: true },
            { id: "words", text: "3 parole", open: () => done.push("words") },
          ],
          subscribe: () => () => {},
        },
      },
      mode: { label: () => "Pagina" },
    };
    mountStatusBand(life);
    await settle();
    const button = (id: string) => document.querySelector<HTMLElement>(`[data-surface-item="${id}"]`)!;
    const note = writer();
    realClick(button("zoom"));
    expect(document.activeElement).toBe(note);
    realClick(button("words"));
    expect(document.activeElement).toBe(button("words"));
    expect(done).toEqual(["zoom", "words"]);
  });

  it("la modalità apre un menu: il clic dà il fuoco al bottone, e il menu lo prende da lì", async () => {
    world.tab = { k: "doc" };
    world.pane = surface(2);
    mountStatusBand(life);
    await settle();
    writer();
    realClick(el("status-mode"));
    expect(document.activeElement).toBe(el("status-mode"));
  });
});

describe("la lingua e lo smontaggio", () => {
  it("al cambio di lingua riscrive le frasi", () => {
    mountStatusBand(life);
    world.language = "en";
    for (const listener of world.languageListeners) listener();
    expect(el("status-saving").textContent).toBe("frame.status.saved (en)");
  });

  it("smontata non ascolta più e non scrive più", async () => {
    mountStatusBand(life);
    await settle();
    life.close();
    expect(world.sessionListeners.size).toBe(0);
    expect(world.settingListeners.size).toBe(0);
    expect(world.languageListeners.size).toBe(0);
    world.summary = { state: "non_salvato", count: 1 };
    emit("layout");
    emit("vault", "/altro");
    el("vault-path").textContent = "Altro";
    await settle();
    expect(el("status-saving").textContent).toBe("frame.status.saved");
  });

  it("senza la banda nel markup non fa niente", () => {
    el("status-band").remove();
    mountStatusBand(life);
    expect(world.sessionListeners.size).toBe(0);
  });
});
