// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listenerLedger, press, WEBKIT_COMPOSING } from "../../../kit/testing";
import { trapFocus } from "../../../ui/a11y";
import { activeMotions, createManualDriver, setMotionDriver, setMotionPreference } from "../../../moto";
import { currentHints, resetHintSources } from "../../../editors/core/hints";
import {
  allCommands,
  registerShellCommand,
  resetShellCommands,
  type CommandEntry,
  type ShellCommand,
} from "../../../ui/commands";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { closeContextMenu, menuFind, showContextMenu } from "../../../ui/menu";
import { setSearchPort } from "../../../state/search-port";
import { emit, state } from "../../../state/store";
import type { Listing, Row } from "./sources";

type Answer = Listing | Promise<Listing>;

const world = vi.hoisted(() => ({
  answer: null as unknown as (mode: string, text: string) => unknown,
  asked: [] as [string, string][],
  log: [] as string[],
  notices: [] as { text: string; tone: string }[],
  split: "p1" as string | null,
  created: "Nuova.md" as string | null,
  /// Le note che il nome cercato trova: un nome già preso.
  named: [] as string[],
  /// Che cosa si è chiesto all'indice dei nomi.
  namedAsked: [] as string[],
  openFails: false,
  languageListeners: new Set<() => void>(),
  render: null as unknown as (doc: string) => Promise<{ html: string; parts: [] }>,
  rendered: [] as string[],
  /// L'ultima modifica di una nota, come la dà l'anagrafe.
  modified: null as unknown as (doc: string) => Promise<number | null>,
  /// Le note di cui si è chiesta la data, in ordine.
  dated: [] as string[],
  /// Quante volte il lanciatore ha dimenticato i file letti (e li rilegge).
  forgot: 0,
  /// Quante volte li ha riletti tenendo quelli di prima.
  reread: 0,
}));

vi.mock("./sources", () => ({
  TEMPLATE_COMMAND: "note.from_template",
  answersAtOnce: (mode: string) => mode === "commands" || mode === "line" || mode === "blocks" || mode === "help",
  selectable: (row: { kind: string }) => row.kind !== "group",
  prefetchFiles: () => {
    world.forgot += 1;
  },
  rereadFiles: () => {
    world.reread += 1;
  },
  listing: (mode: string, text: string) => {
    world.asked.push([mode, text]);
    return world.answer(mode, text);
  },
}));
// Le parole sono le chiavi, con gli argomenti accanto.
vi.mock("../../../i18n/strings", () => ({
  t: (key: string, args?: Record<string, unknown>) => (args ? `${key} ${JSON.stringify(args)}` : key),
  plural: (count: number, one: string, other: string, args: Record<string, unknown> = {}) =>
    `${count === 1 ? one : other} ${JSON.stringify({ count, n: count, ...args })}`,
  onLanguage: (listener: () => void) => {
    world.languageListeners.add(listener);
    return () => world.languageListeners.delete(listener);
  },
}));
vi.mock("../../../ui/icons", () => ({
  iconEl: (name: string) => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.dataset.icon = name;
    return svg;
  },
}));
vi.mock("../../../ui/notify", () => ({
  notify: (text: string, tone = "info") => world.notices.push({ text, tone }),
}));
// La resa dell'anteprima: la decide il test, nota per nota.
vi.mock("../../../host/query", () => ({
  renderPreview: (doc: string) => {
    world.rendered.push(doc);
    return world.render(doc);
  },
  notesByName: async (text: string) => {
    world.namedAsked.push(text);
    return world.named;
  },
}));
// La data dell'anteprima: anche questa la decide il test.
vi.mock("../../../state/note-facts", () => ({
  modifiedFromEntries: (doc: string) => {
    world.dated.push(doc);
    return world.modified(doc);
  },
}));
vi.mock("../../../ui/when", () => ({
  relativeTime: (when: number) => `alle ${when}`,
}));
vi.mock("../../../host/ipc", () => ({
  api: {
    invokeCommand: async (id: string, args: unknown) => {
      world.log.push(`invoke ${id} ${JSON.stringify(args)}`);
      return { notify: "fatto", effect: { kind: "navigate", doc: "Da modello.md" }, undo: null };
    },
  },
}));
vi.mock("../../../state/document-controller", () => ({
  openDocument: async (doc: string) => {
    if (world.openFails) throw new Error("disco pieno");
    world.log.push(`open ${doc}`);
  },
  reveal: async (doc: string, location: { span: { start: number; end: number } }) => {
    world.log.push(`reveal ${doc} ${location.span.start}`);
  },
  focusEditor: () => world.log.push("focus editor"),
  copyNoteLinks: async (docs: string[]) => {
    world.log.push(`copy links ${docs.join(",")}`);
  },
  peekDocument: async (doc: string) => {
    world.log.push(`peek ${doc}`);
  },
}));
vi.mock("../../../state/organization", () => ({
  setPinned: async (doc: string, pinned: boolean) => {
    world.log.push(`pin ${doc} ${pinned}`);
  },
}));
// «Sposta in…» delle azioni: lo stesso selettore delle cartelle dell'albero.
vi.mock("../../../panels/explorer-rows", () => ({
  pickMoveFolders: async (docs: string[]) => {
    world.log.push(`move ${docs.join(",")}`);
    return true;
  },
}));
vi.mock("../../../state/people", () => ({
  createPerson: async (name: string) => {
    world.log.push(`person ${name}`);
    return world.created;
  },
}));
vi.mock("../../../state/document-windows", () => ({
  openCurrentInNewWindow: async (doc: string) => {
    world.log.push(`window ${doc}`);
  },
}));
vi.mock("../../../state/layout", () => ({
  layout: { focus: "p0" },
  split: (id: string, direction: string) => {
    world.log.push(`split ${id} ${direction}`);
    return world.split;
  },
  closePane: (id: string) => world.log.push(`close pane ${id}`),
}));
vi.mock("../../../state/palette-host", () => ({
  paletteHost: {
    notify: (text: string) => world.log.push(`host notify ${text}`),
    onEffect: async (effect: { kind: string }) => {
      world.log.push(`effect ${effect.kind}`);
    },
  },
}));
vi.mock("../../../state/recent", () => ({
  rememberSearch: (text: string) => world.log.push(`remember search ${text}`),
}));
vi.mock("../../../state/vault", () => ({
  createNote: async (name?: string, folder?: string) => {
    world.log.push(`create ${name} in ${folder ?? "-"}`);
    return world.created;
  },
}));
vi.mock("../../../ui/palette", () => ({
  // Un comando che parte a lanciatore ancora aperto lo dice: la domanda che
  // apre (il tipo della nota nuova, un modulo) non avrebbe il fuoco.
  startCommand: (entry: { id: string }) => world.log.push(`start ${entry.id}${document.querySelector(".launcher") ? " (lanciatore aperto)" : ""}`),
  rememberCommand: (id: string) => world.log.push(`remember command ${id}`),
  scopeLabel: () => "legge · una nota",
}));

import { ASK_DELAY_MS, SLOW_AFTER_MS, mountLauncher, type Launcher } from "./launcher";
import { PREVIEW_DELAY_MS, PREVIEW_SLOW_MS } from "./preview";

const nothing = (note: string | null = null): Listing => ({ rows: [], note, total: null });
/// Una risposta senza righe che offre di creare la nota `name`.
const offer = (name: string, note = `launcher.note.all.none ${JSON.stringify({ query: name })}`): Listing => ({ ...nothing(note), suggest: true, create: name });
const listed = (rows: Row[], total: number | null = null): Listing => ({ rows, note: null, total });
const note = (doc: string, extra: Partial<Extract<Row, { kind: "note" }>> = {}): Row => ({
  kind: "note",
  key: `n:${doc}`,
  doc,
  hit: "name",
  at: null,
  snippet: null,
  ...extra,
});
function command(id: string, binding: string | null, run: (() => void) | null = () => {}): CommandEntry {
  return { id, title: `Titolo ${id}`, description: `Descrizione ${id}`, layer: "global", binding, declared: binding, spec: null, run };
}

/// Una risposta che arriva quando lo dice il test.
function pending(): { promise: Promise<Listing>; land(value: Listing): void; fail(error: unknown): void } {
  let land!: (value: Listing) => void;
  let fail!: (error: unknown) => void;
  const promise = new Promise<Listing>((resolve, reject) => {
    land = resolve;
    fail = reject;
  });
  return { promise, land, fail };
}

/// Lascia arrivare ciò che è già deciso.
async function settle(): Promise<void> {
  for (let turn = 0; turn < 6; turn++) await Promise.resolve();
}

const surface = (): HTMLElement | null => document.querySelector(".launcher");
const field = (): HTMLInputElement => document.querySelector(".launcher-input") as HTMLInputElement;
const veil = (): HTMLElement => document.querySelector(".launcher-veil") as HTMLElement;
const titles = (): string[] => [...document.querySelectorAll(".launcher-row-title")].map((each) => each.textContent ?? "");
/// Il titolo della riga attiva, quella che Invio sceglie.
const activeTitle = (): string | null => {
  const id = field().getAttribute("aria-activedescendant");
  return id ? (document.getElementById(id)?.querySelector(".launcher-row-title")?.textContent ?? null) : null;
};
const selectedMode = (): string | null =>
  document.querySelector('.launcher-modes [role="tab"][aria-selected="true"]')?.textContent ?? null;
const said = (): string => document.querySelector(".launcher-note")?.textContent ?? "";
/// Ciò che la banda di stato direbbe adesso: i tasti del lanciatore stanno lì,
/// pubblicati sulla porta dei suggerimenti, non nel pannello.
const bandSays = (): string => {
  const context = currentHints();
  if (context?.id !== "launcher") return "";
  return context.items.map((item) => `${"keys" in item ? item.keys.join("+") : item.command} ${item.say}`).join(" · ");
};
const counted = (): string => document.querySelector(".launcher-status")?.textContent ?? "";
const pane = (): HTMLElement => document.querySelector(".launcher-preview") as HTMLElement;
const page = (): HTMLElement => document.querySelector(".launcher-preview-page") as HTMLElement;
const paneSays = (): string => {
  const words = document.querySelector(".launcher-preview-note") as HTMLElement;
  return words.hidden ? "" : (words.textContent ?? "");
};
// Il bottone delle azioni (per il telefono) e «Crea la nota» portano la stessa
// classe: qui sono esclusi.
const toPanel = (): HTMLButtonElement => document.querySelector(".launcher-panel:not(.launcher-actions):not(.launcher-create)") as HTMLButtonElement;
const toCreate = (): HTMLButtonElement => document.querySelector(".launcher-create") as HTMLButtonElement;

/// La finestra, con le misure che happy-dom non cambia da sé.
function resizeTo(width: number, height: number): void {
  Object.defineProperty(window, "innerWidth", { value: width, configurable: true, writable: true });
  Object.defineProperty(window, "innerHeight", { value: height, configurable: true, writable: true });
  window.dispatchEvent(new Event("resize"));
}

function type(text: string): void {
  field().value = text;
  field().dispatchEvent(new Event("input", { bubbles: true }));
}

/// La linguetta del modo che sta in quella posizione della fila.
const tabAt = (index: number): HTMLElement => document.querySelectorAll<HTMLElement>('.launcher-modes [role="tab"]')[index]!;

/// Scrive e lascia passare la pausa dopo la quale si chiede la risposta.
function typed(text: string): void {
  vi.useFakeTimers();
  type(text);
  vi.advanceTimersByTime(ASK_DELAY_MS);
  vi.useRealTimers();
}

function run(id: string): void {
  void allCommands().find((entry) => entry.id === id)!.run!();
}

/// I due comandi come li dichiara la shell comune, prima che lo Scrittoio monti.
const common = { switcher: vi.fn(), palette: vi.fn() };
function declareCommon(): void {
  const declare = (id: ShellCommand["id"], title: ShellCommand["title"], runIt: () => void): void =>
    registerShellCommand({ id, title, description: title, layer: "global", run: runIt });
  declare("shell.switcher", "commands.switcher", common.switcher);
  declare("shell.palette", "commands.palette", common.palette);
}

let lifetime: Lifetime;
let launcher: Launcher;
let vaultBefore = "";

beforeEach(() => {
  resetShellCommands();
  resetHintSources();
  world.asked.length = 0;
  world.log.length = 0;
  world.notices.length = 0;
  world.split = "p1";
  vaultBefore = state.vaultRoot;
  // Un vault aperto: Maiusc-Invio crea solo dove ce n'è uno.
  state.vaultRoot = "/vault";
  world.created = "Nuova.md";
  world.named = [];
  world.namedAsked.length = 0;
  world.openFails = false;
  world.answer = () => nothing("niente");
  world.rendered.length = 0;
  world.dated.length = 0;
  world.modified = async () => null;
  world.render = async (doc) => ({ html: `<p>Resa di ${doc}</p>`, parts: [] });
  world.forgot = 0;
  world.reread = 0;
  resizeTo(1280, 800);
  common.switcher.mockClear();
  common.palette.mockClear();
  document.body.innerHTML = '<button id="pill" type="button">Apri</button><button id="altrove" type="button">Altrove</button>';
  declareCommon();
  // Il fuoco è di qualcuno, come nella shell: è a lui che torna.
  document.getElementById("altrove")!.focus();
  lifetime = openLifetime();
  launcher = mountLauncher(lifetime);
});

afterEach(() => {
  lifetime.close();
  vi.useRealTimers();
  setMotionDriver(null);
  setMotionPreference("system");
  expect(world.languageListeners.size).toBe(0);
  document.body.replaceChildren();
  state.vaultRoot = vaultBefore;
});

describe("i comandi che lo aprono", () => {
  it("`shell.switcher` lo apre sui file e `shell.palette` sui comandi, senza chiamare i vecchi", () => {
    run("shell.switcher");
    expect(surface()).not.toBeNull();
    expect(selectedMode()).toBe("launcher.mode.all");
    expect(world.asked).toEqual([["all",""]]);

    launcher.close();
    run("shell.palette");
    expect(selectedMode()).toContain("launcher.mode.commands");
    expect(common.switcher).not.toHaveBeenCalled();
    expect(common.palette).not.toHaveBeenCalled();
  });

  it("apre chiudendo il menu aperto, e il primo Esc rende il fuoco a chi aveva aperto il menu (IMP-015)", () => {
    const trigger = document.createElement("button");
    document.body.append(trigger);
    trigger.focus();
    const chosen = vi.fn();
    showContextMenu(trigger, [{ label: "Nota B", run: chosen }]);
    const inMenu = (): boolean => document.querySelector("#context-menu")?.contains(document.activeElement) ?? false;
    expect(inMenu()).toBe(true);
    run("shell.switcher");
    expect(surface()).not.toBeNull();
    expect(inMenu()).toBe(false);
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(launcher.isOpen).toBe(false);
    expect(document.activeElement).toBe(trigger);
    expect(chosen).not.toHaveBeenCalled();
    trigger.remove();
  });

  it("dai menu contestuali «Cerca fra tutti i comandi» apre i comandi con ciò che si è scritto, e smontato non risponde più", () => {
    showContextMenu(new MouseEvent("contextmenu", { clientX: 10, clientY: 10 }), [{ label: "Apri", run: () => {} }], { pointer: false });
    for (const ch of "zz") document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: ch, bubbles: true, cancelable: true }));
    const offer = document.querySelector<HTMLButtonElement>("#context-menu .menu-items [role=menuitem]")!;
    // Nel menu i tasti si scrivono come nel prototipo, separati da uno spazio
    // (il nome di Maiusc è la sua chiave, perché `t` è finta).
    expect(offer.querySelector(".menu-hint")?.textContent).toBe("Ctrl context.key.shift P");
    offer.click();
    expect(selectedMode()).toContain("launcher.mode.commands");
    expect(world.asked[world.asked.length - 1]).toEqual(["commands", "zz"]);
    launcher.close();
    lifetime.close();
    showContextMenu(new MouseEvent("contextmenu", { clientX: 10, clientY: 10 }), [{ label: "Apri", run: () => {} }], { pointer: false });
    for (const ch of "zz") document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: ch, bubbles: true, cancelable: true }));
    expect(document.querySelector("#context-menu .menu-items [role=menuitem]")).toBeNull();
    closeContextMenu();
    lifetime = openLifetime();
  });

  it("dai menu contestuali «Cerca nel vault» e i tag aprono la ricerca e i tag con il testo", () => {
    expect(menuFind("vault", "statistica")).toBe(true);
    expect(world.asked[world.asked.length - 1]).toEqual(["all", "statistica"]);
    expect(menuFind("tags", "esame")).toBe(true);
    expect(world.asked[world.asked.length - 1]).toEqual(["tags", "esame"]);
    launcher.close();
  });

  it("ognuno dei suoi apre il suo modo: ricerca e titoli stanno in Tutto, etichette e riga hanno il loro", () => {
    const modes = { search: "all", headings: "all", tags: "tags", line: "line" };
    for (const [name, mode] of Object.entries(modes)) {
      world.asked.length = 0;
      run(`shell.launcher.${name}`);
      expect(world.asked[0]![0]).toBe(mode);
      launcher.close();
    }
  });

  it("«Nuova nota da un modello» lancia il comando del kernel, senza aprire un modo", () => {
    const before = state.commandSpecs;
    state.commandSpecs = [{ id: "note.from_template", title: "Nuova nota da un modello", description: "", scope: { reach: "vault" }, keybinding: null } as never];
    try {
      run("shell.launcher.templates");
      expect(world.log).toEqual(["start note.from_template"]);
      expect(surface()).toBeNull();
    } finally {
      state.commandSpecs = before;
    }
  });

  it("senza il comando del kernel «Nuova nota da un modello» apre i comandi, che lo dicono", () => {
    const before = state.commandSpecs;
    state.commandSpecs = [];
    try {
      run("shell.launcher.templates");
      expect(selectedMode()).toContain("launcher.mode.commands");
    } finally {
      state.commandSpecs = before;
    }
  });

  it("un comando arrivato a lanciatore aperto cambia modo: la superficie resta una", () => {
    run("shell.switcher");
    const first = surface();
    run("shell.palette");
    expect(document.querySelectorAll(".launcher")).toHaveLength(1);
    expect(surface()).toBe(first);
    expect(selectedMode()).toContain("launcher.mode.commands");
    expect(document.activeElement).toBe(field());
  });

  it("i suoi comandi non hanno accordo, i due ridichiarati tengono quello di prima", () => {
    const entries = allCommands();
    for (const name of ["search", "headings", "tags", "line", "templates"]) {
      // Ricerca, titoli e modelli non hanno più un modo: l'accordo resta nessuno.
      expect(entries.find((entry) => entry.id === `shell.launcher.${name}`)!.binding).toBeNull();
    }
    expect(entries.find((entry) => entry.id === "shell.switcher")!.binding).toBe("Mod-o");
    expect(entries.find((entry) => entry.id === "shell.palette")!.title).toBe("commands.palette");
  });
});

describe("il campo è un combobox, l'elenco un listbox", () => {
  it("dichiara chi controlla, se è aperto e qual è la riga attiva", () => {
    world.answer = () => listed([note("a/Uno.md"), note("Due.md")]);
    launcher.open("commands");
    const input = field();
    const list = document.querySelector(".launcher-list") as HTMLElement;
    expect(input.getAttribute("role")).toBe("combobox");
    expect(input.getAttribute("aria-autocomplete")).toBe("list");
    expect(input.getAttribute("aria-label")).toBe("launcher.field");
    expect(list.getAttribute("role")).toBe("listbox");
    expect(input.getAttribute("aria-controls")).toBe(list.id);
    expect(input.getAttribute("aria-expanded")).toBe("true");
    const options = [...list.querySelectorAll('[role="option"]')];
    expect(options).toHaveLength(2);
    expect(input.getAttribute("aria-activedescendant")).toBe(options[0]!.id);
    expect(options[0]!.getAttribute("aria-selected")).toBe("true");

    press(input, "ArrowDown");
    expect(input.getAttribute("aria-activedescendant")).toBe(options[1]!.id);
    expect(document.activeElement).toBe(input);
  });

  it("un'intestazione di gruppo non è un'opzione: la prima opzione è il primo risultato", () => {
    world.answer = () => listed([
      { kind: "group", key: "g:files", title: "Note" },
      note("Guida/Uno.md"),
      { kind: "group", key: "g:text", title: "Nel testo" },
      note("Due.md", { hit: "text", at: 3, snippet: { text: "un banco", highlights: [] } }),
    ]);
    launcher.open("all");
    const head = document.querySelector(".launcher-group") as HTMLElement;
    expect(head.textContent).toBe("Note");
    expect(head.getAttribute("role")).toBe("presentation");
    expect(head.hasAttribute("aria-selected")).toBe(false);
    expect(head.hasAttribute("aria-disabled")).toBe(false);
    // Il primo `option` del campo è il primo risultato, non l'intestazione.
    const first = document.querySelector('.launcher-list [role="option"]') as HTMLElement;
    expect(first.textContent).toContain("Uno");
    expect(field().getAttribute("aria-activedescendant")).toBe(first.id);
    expect(document.querySelectorAll('.launcher-list [role="option"]')).toHaveLength(2);
  });

  it("senza righe non è aperto, e la frase del vuoto è detta in una regione viva", () => {
    world.answer = () => nothing("launcher.note.commands.none");
    launcher.open("commands");
    expect(field().getAttribute("aria-expanded")).toBe("false");
    expect(field().hasAttribute("aria-activedescendant")).toBe(false);
    const empty = document.querySelector(".launcher-note") as HTMLElement;
    expect(empty.getAttribute("role")).toBe("status");
    expect(empty.hidden).toBe(false);
    expect(said()).toBe("launcher.note.commands.none");
    expect(counted()).toBe("");
  });

  it("il conto si dice: uno, tanti, una parte del totale", () => {
    world.answer = () => listed([note("Uno.md")]);
    launcher.open("commands");
    expect(counted()).toBe("launcher.status.one");
    expect((document.querySelector(".launcher-status") as HTMLElement).getAttribute("role")).toBe("status");

    world.answer = () => listed([note("Uno.md"), note("Due.md")]);
    type("x");
    expect(counted()).toBe('launcher.status.count {"count":2}');

    world.answer = () => listed([note("Uno.md"), note("Due.md")], 40);
    type("xy");
    expect(counted()).toBe('launcher.status.count_of {"count":2,"total":40}');
    expect(said()).toBe("");
  });

  it("aprendosi mette il fuoco nel campo una volta sola", () => {
    // In WebKit ogni `focus()` ricalcola lo stile e la ricerca del primo
    // elemento raggiungibile (`offsetParent`) forza il layout: la trappola li
    // faceva entrambi prima che il campo prendesse il fuoco per conto suo.
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    try {
      launcher.open("all");
      expect(document.activeElement).toBe(field());
      expect(focus.mock.contexts).toEqual([field()]);
    } finally {
      focus.mockRestore();
      launcher.close();
    }
  });

  it("la superficie è un dialogo con un nome, e la pillola dice che è aperto", () => {
    launcher.open("all");
    expect(surface()!.getAttribute("role")).toBe("dialog");
    expect(surface()!.getAttribute("aria-modal")).toBe("true");
    expect(surface()!.getAttribute("aria-label")).toBe("launcher.label");
    expect(document.getElementById("pill")!.getAttribute("aria-expanded")).toBe("true");
    launcher.close();
    expect(document.getElementById("pill")!.hasAttribute("aria-expanded")).toBe(false);
  });
});

describe("i modi", () => {
  it("il prefisso in testa cambia modo e non resta nella domanda", () => {
    launcher.open("all");
    type(">apri");
    expect(selectedMode()).toContain("launcher.mode.commands");
    expect(field().value).toBe("apri");
    expect(world.asked[world.asked.length - 1]).toEqual(["commands", "apri"]);

    type("@Anna");
    expect(selectedMode()).toContain("launcher.mode.people");
    expect(field().value).toBe("Anna");
    expect(world.asked[world.asked.length - 1]).toEqual(["people", "Anna"]);
  });

  it("Tab non cambia modo: mostra le azioni, e il fuoco resta nel campo", () => {
    world.answer = () => listed([note("Guida/Uno.md")]);
    launcher.open("all");
    const before = selectedMode();
    const forward = press(field(), "Tab");
    expect(forward.defaultPrevented).toBe(true);
    expect(selectedMode()).toBe(before);
    expect(document.activeElement).toBe(field());
  });

  it("il prefisso sta in un quadratino davanti al nome; «Tutto» porta la lente", () => {
    launcher.open("all");
    const tabs = [...document.querySelectorAll<HTMLElement>('.launcher-modes [role="tab"]')];
    for (const tab of tabs) {
      const tile = tab.firstElementChild as HTMLElement;
      expect(tile.classList.contains("launcher-mode-tile")).toBe(true);
      expect(tile.getAttribute("aria-hidden")).toBe("true");
    }
    expect(tabs[0]!.querySelector<SVGElement>(".launcher-mode-tile svg")?.dataset.icon).toBe("search");
    expect(tabs.slice(1).every((tab) => tab.querySelector(".launcher-mode-tile svg") === null)).toBe(true);
    // La lente del campo è una sola: non cambia col modo.
    const lens = (): string | undefined => document.querySelector<SVGElement>(".launcher-lens svg")?.dataset.icon;
    expect(lens()).toBe("search");
    launcher.open("commands");
    expect(lens()).toBe("search");
    expect(document.querySelectorAll(".launcher-lens svg")).toHaveLength(1);
  });

  it("la fila è cliccabile, e porta scritto il prefisso di ogni modo", () => {
    launcher.open("all");
    const tabs = [...document.querySelectorAll<HTMLElement>('.launcher-modes [role="tab"]')];
    expect(tabs).toHaveLength(7);
    expect(tabs.map((tab) => tab.querySelector(".launcher-mode-tile")?.textContent ?? "")).toEqual(["", ">", "#", "@", "/", "?", ":"]);
    tabs[2]!.click();
    expect(selectedMode()).toContain("launcher.mode.tags");
    expect(world.asked[world.asked.length - 1]![0]).toBe("tags");
    expect(document.activeElement).toBe(field());
  });

  it("nessuna linguetta è una fermata del Tab, nemmeno dopo un Tab o un clic sulla fila", () => {
    launcher.open("all");
    const stops = (): number[] => [...document.querySelectorAll<HTMLElement>('.launcher-modes [role="tab"]')].map((tab) => tab.tabIndex);
    expect(stops()).toEqual([-1, -1, -1, -1, -1, -1, -1]);
    press(field(), "Tab");
    expect(stops()).toEqual([-1, -1, -1, -1, -1, -1, -1]);
    (document.querySelectorAll<HTMLElement>('.launcher-modes [role="tab"]')[3] as HTMLElement).click();
    expect(stops()).toEqual([-1, -1, -1, -1, -1, -1, -1]);
  });

  it("il modo si dice: letto col campo, annunciato quando cambia", () => {
    launcher.open("all");
    const said = document.getElementById(field().getAttribute("aria-describedby") ?? "") as HTMLElement;
    expect(said.getAttribute("role")).toBe("status");
    expect(said.classList.contains("sr-only")).toBe(true);
    expect(said.textContent).toBe("launcher.mode.all");
    type(">");
    expect(said.textContent).toBe("launcher.mode.commands");
    type("?banco");
    expect(said.textContent).toBe("launcher.mode.help");
  });

  it("ogni modo ricorda la sua domanda, anche dopo una chiusura", () => {
    launcher.open("all");
    type("nota");
    (document.querySelectorAll<HTMLElement>('.launcher-modes [role="tab"]')[1] as HTMLElement).click();
    expect(field().value).toBe("");
    type("apri");
    (document.querySelectorAll<HTMLElement>('.launcher-modes [role="tab"]')[0] as HTMLElement).click();
    expect(field().value).toBe("nota");
    // La domanda ritrovata è scelta tutta: scrivere la sostituisce.
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, 4]);

    launcher.close();
    launcher.open("commands");
    expect(field().value).toBe("apri");
    expect(world.asked[world.asked.length - 1]).toEqual(["commands", "apri"]);
  });

  it("aprire con un testo chiede quello, e lo ricorda", () => {
    launcher.open("all", "banco");
    expect(field().value).toBe("banco");
    launcher.close();
    launcher.open("all");
    expect(field().value).toBe("banco");
  });

  it("cancellare a campo vuoto riporta a Tutto; con del testo cancella e basta", () => {
    launcher.open("commands");
    type("a");
    expect(press(field(), "Backspace").defaultPrevented).toBe(false);
    expect(selectedMode()).toContain("launcher.mode.commands");
    type("");
    expect(press(field(), "Backspace").defaultPrevented).toBe(true);
    expect(selectedMode()).toBe("launcher.mode.all");
  });

});

describe("scegliere una riga", () => {
  beforeEach(() => {
    world.answer = () => listed([note("Guida/Uno.md"), note("Due.md")]);
  });

  it("un PDF e un'immagine trovati per nome portano l'icona della specie, e Invio li apre", async () => {
    world.answer = () => listed([note("R1/Stampa.pdf"), note("R1/Immagine.png"), note("Relazione.docx"), note("Due.md")]);
    launcher.open("all");
    const icons = [...document.querySelectorAll<HTMLElement>(".launcher-row")].map(
      (row) => row.querySelector<SVGElement>(".launcher-row-icon svg")?.dataset.icon ?? null,
    );
    expect(icons).toEqual(["book", "image", "format-word", "notes"]);
    expect(document.querySelector(".launcher-row-title")?.textContent).toBe("Stampa");
    press(field(), "Enter");
    await settle();
    expect(world.log).toEqual(["open R1/Stampa.pdf"]);
  });

  it("ogni apertura dimentica i file letti l'altra volta", () => {
    launcher.open("all");
    expect(world.forgot).toBe(1);
    // Passare a un altro modo non è una nuova apertura.
    launcher.open("commands");
    expect(world.forgot).toBe(1);
    launcher.close();
    launcher.open("all");
    expect(world.forgot).toBe(2);
  });

  it("Invio apre la riga attiva e chiude", async () => {
    launcher.open("commands");
    press(field(), "ArrowDown");
    press(field(), "Enter");
    await settle();
    expect(surface()).toBeNull();
    expect(world.log).toEqual(["open Due.md"]);
  });

  it("Mod-Invio divide il foglio a fuoco e apre lì", async () => {
    launcher.open("commands");
    press(field(), "Enter", { ctrlKey: true });
    await settle();
    expect(world.log).toEqual(["split p0 row", "open Guida/Uno.md"]);
  });

  it("una divisione che non apre richiude il riquadro, e il guasto si dice", async () => {
    world.openFails = true;
    launcher.open("commands");
    press(field(), "Enter", { metaKey: true });
    await settle();
    expect(world.log).toEqual(["split p0 row", "close pane p1"]);
    expect(world.notices).toEqual([{ text: 'launcher.failed {"reason":"disco pieno"}', tone: "guasto" }]);
  });

  it("Maiusc-Invio apre in una linguetta, senza dividere", async () => {
    launcher.open("commands");
    press(field(), "Enter", { shiftKey: true });
    await settle();
    expect(world.log).toEqual(["open Guida/Uno.md"]);
  });

  it("Alt-Invio sbircia una nota, e non apre più finestre", async () => {
    launcher.open("commands");
    press(field(), "Enter", { altKey: true });
    await settle();
    expect(world.log).toEqual(["peek Guida/Uno.md"]);
    expect(world.log.some((line) => line.startsWith("window"))).toBe(false);
  });

  it("Alt-Invio su un file che non è una nota lo apre a lato", async () => {
    world.answer = () => listed([note("Carte/Pianta.pdf")]);
    launcher.open("all");
    press(field(), "Enter", { altKey: true });
    await settle();
    expect(world.log).toEqual(["split p0 row", "open Carte/Pianta.pdf"]);
  });

  it("un clic sulla riga la sceglie", async () => {
    launcher.open("commands");
    (document.querySelectorAll(".launcher-row")[1] as HTMLElement).click();
    await settle();
    expect(world.log).toEqual(["open Due.md"]);
    expect(surface()).toBeNull();
  });

  it("un risultato di ricerca si apre sul punto trovato, e la ricerca si ricorda", async () => {
    world.answer = () => listed([note("Uno.md", { hit: "text", at: 42, snippet: { text: "il banco vede", highlights: [{ start: 3, end: 8 }] } })]);
    launcher.open("all");
    typed("banco ");
    expect(document.querySelector(".launcher-row-meta[data-snippet] mark")!.textContent).toBe("banco");
    press(field(), "Enter");
    await settle();
    expect(world.log).toEqual(["remember search banco ", "open Uno.md", "reveal Uno.md 42"]);
  });

  it("una nota trovata per nome non conclude una ricerca: non si ricorda", async () => {
    world.answer = () => listed([note("Uno.md")]);
    launcher.open("all");
    typed("uno");
    press(field(), "Enter");
    await settle();
    expect(world.log).toEqual(["open Uno.md"]);
  });

  it("«?» apre l'aiuto, che non ha nulla da aprire: Invio lascia il lanciatore dov'è", () => {
    world.answer = () => listed([note("Uno.md")]);
    launcher.open("all");
    type("?");
    expect(selectedMode()).toContain("launcher.mode.help");
    expect(field().value).toBe("");
  });

  it("Maiusc-Invio su una ricerca senza risultati crea la nota col nome scritto, apre e porta il fuoco nell'editor", async () => {
    world.answer = () => offer("Idea nuova");
    launcher.open("all");
    typed("Idea nuova");
    // La frase in grassetto, e sotto i tasti nei loro riquadri (prototipo, `.k-none`).
    expect(document.querySelector(".launcher-note b")?.textContent).toBe('launcher.note.all.none {"query":"Idea nuova"}');
    expect([...document.querySelectorAll(".launcher-note kbd.launcher-note-key")].map((key) => key.textContent)).toEqual(["Shift+Enter", ">"]);
    expect(said()).toBe('launcher.note.all.none {"query":"Idea nuova"}launcher.note.suggest.create {"key":"Shift+Enter","name":"Idea nuova","commands":">"}');
    press(field(), "Enter", { shiftKey: true });
    await settle();
    expect(world.log).toEqual(["create Idea nuova in -", "open Nuova.md", "focus editor"]);
    expect(surface()).toBeNull();
  });

  it("Invio, Maiusc-Invio ed Esc che chiudono una composizione (WebKit: codice 229) non scelgono, non creano e non chiudono", async () => {
    world.answer = () => offer("Idea nuova");
    launcher.open("all");
    typed("Idea nuova");
    press(field(), "Enter", { ...WEBKIT_COMPOSING, shiftKey: true });
    press(field(), "Enter", WEBKIT_COMPOSING);
    press(field(), "Escape", WEBKIT_COMPOSING);
    await settle();
    expect(world.log).toEqual([]);
    expect(surface()).not.toBeNull();
    press(field(), "Enter", { shiftKey: true });
    await settle();
    expect(world.log).toEqual(["create Idea nuova in -", "open Nuova.md", "focus editor"]);
  });

  it("una creazione rifiutata non apre niente", async () => {
    world.created = null;
    world.answer = () => offer("Idea");
    launcher.open("all");
    typed("Idea");
    press(field(), "Enter", { shiftKey: true });
    await settle();
    expect(world.log).toEqual(["create Idea in -"]);
  });

  it("Maiusc-Invio con righe sul video apre la riga attiva, e non crea", async () => {
    launcher.open("all");
    typed("Uno");
    press(field(), "Enter", { shiftKey: true });
    await settle();
    expect(world.log).toEqual(["open Guida/Uno.md"]);
  });

  it("Maiusc-Invio mentre la risposta arriva non crea niente, e a risposta arrivata sì", async () => {
    const coming = pending();
    world.answer = () => coming.promise;
    launcher.open("all");
    typed("Idea");
    press(field(), "Enter", { shiftKey: true });
    await settle();
    expect(world.log).toEqual([]);
    expect(surface()).not.toBeNull();
    coming.land(offer("Idea"));
    await settle();
    press(field(), "Enter", { shiftKey: true });
    await settle();
    expect(world.log).toEqual(["create Idea in -", "open Nuova.md", "focus editor"]);
  });

  it("un testo che non può essere un nome non crea niente, e il lanciatore resta aperto", () => {
    world.answer = () => nothing('launcher.note.all.none {"query":"///"}');
    launcher.open("all");
    typed("///");
    press(field(), "Enter", { shiftKey: true });
    expect(world.log).toEqual([]);
    expect(surface()).not.toBeNull();
  });

  it("un nome già preso apre la nota che c'è, e lo dice", async () => {
    world.named = ["Idea.md"];
    world.answer = () => offer("Idea");
    launcher.open("all");
    typed("Idea");
    press(field(), "Enter", { shiftKey: true });
    await settle();
    expect(world.log).toEqual(["open Idea.md"]);
    expect(world.notices).toEqual([{ text: 'launcher.create.taken {"name":"Idea"}', tone: "info" }]);
  });

  // IMP-6200: un percorso scritto crea la nota in quella cartella (le cartelle
  // che mancano le crea il kernel con la nota), e una nota che c'è già in quel
  // percorso si apre invece di nascere due volte.
  it("un percorso crea la nota lì: il nome arriva al kernel con le sue cartelle", async () => {
    world.created = "Aree/Eventi/prova caccia.md";
    world.answer = () => offer("Aree/Eventi/prova caccia");
    launcher.open("all");
    typed("Aree/Eventi/prova caccia");
    toCreate().click();
    await settle();
    expect(world.namedAsked).toEqual(["prova caccia"]);
    expect(world.log).toEqual(["create Aree/Eventi/prova caccia in -", "open Aree/Eventi/prova caccia.md", "focus editor"]);
  });

  it("una nota che c'è già in quel percorso si apre, e lo dice", async () => {
    world.named = ["Altrove/prova caccia.md", "aree/eventi/Prova caccia.md"];
    world.answer = () => offer("Aree/Eventi/prova caccia");
    launcher.open("all");
    typed("Aree/Eventi/prova caccia");
    press(field(), "Enter", { shiftKey: true });
    await settle();
    expect(world.log).toEqual(["open aree/eventi/Prova caccia.md"]);
    expect(world.notices).toEqual([{ text: 'launcher.create.taken {"name":"Aree/Eventi/prova caccia"}', tone: "info" }]);
  });

  it("una nota con lo stesso nome in un'altra cartella non ferma il percorso", async () => {
    world.named = ["Altrove/prova caccia.md", "Aree/prova caccia.md"];
    world.answer = () => offer("Aree/Eventi/prova caccia");
    launcher.open("all");
    typed("Aree/Eventi/prova caccia");
    press(field(), "Enter", { shiftKey: true });
    await settle();
    expect(world.log).toEqual(["create Aree/Eventi/prova caccia in -", "open Nuova.md", "focus editor"]);
  });

  it("«Nuova nota» parte a lanciatore chiuso e col fuoco restituito: la domanda del tipo che apre resta sua", async () => {
    const elsewhere = document.getElementById("altrove")!;
    elsewhere.focus();
    const shell = command("shell.note.new", "Mod-N");
    world.answer = () => listed([{ kind: "command", key: "c:1", entry: shell }]);
    launcher.open("commands");
    typed("nuova nota");
    press(field(), "Enter");
    expect(world.log).toEqual(["remember command shell.note.new", "start shell.note.new"]);
    expect(surface()).toBeNull();
    // Il fuoco è tornato prima che il comando partisse: un menu aperto da lui
    // lo prende e nessuno glielo toglie dopo.
    expect(document.activeElement).toBe(elsewhere);
  });

  it("un comando si avvia col modulo che esiste già; uno di shell si ricorda", async () => {
    const shell = command("shell.note.new", "Mod-N");
    const kernel = command("note.rename", null, null);
    kernel.spec = { id: "note.rename", scope: { reach: "document", writes: false, reversible: true } } as CommandEntry["spec"];
    world.answer = () => listed([{ kind: "command", key: "c:1", entry: shell }, { kind: "command", key: "c:2", entry: kernel }]);
    launcher.open("commands");
    const rows = [...document.querySelectorAll<HTMLElement>(".launcher-row")];
    expect(rows[0]!.querySelector(".launcher-row-title")!.textContent).toBe("Titolo shell.note.new");
    expect(rows[0]!.querySelector(".launcher-row-main .sr-only")!.textContent).toBe(", Descrizione shell.note.new");
    expect(rows[0]!.querySelector(".launcher-row-meta[data-mono]")!.textContent).toBe("Ctrl+N");
    // Il raggio di un comando del nucleo sta nell'anteprima: la riga resta una.
    expect(rows[1]!.querySelector(".launcher-row-meta")).toBeNull();
    press(field(), "ArrowDown");
    expect(document.querySelector(".launcher-preview-card + .launcher-preview-meta")!.textContent).toBe("legge · una nota");
    press(field(), "ArrowUp");

    press(field(), "Enter");
    expect(surface()).toBeNull();
    expect(world.log).toEqual(["remember command shell.note.new", "start shell.note.new"]);

    world.log.length = 0;
    launcher.open("commands");
    press(field(), "ArrowDown");
    press(field(), "Enter");
    expect(world.log).toEqual(["start note.rename"]);
  });

  it("ogni riga porta davanti l'icona della sua specie, fuori dal titolo", () => {
    world.answer = () =>
      listed([
        note("Uno.md"),
        { kind: "person", key: "p:Ada", doc: "Persone/Ada.md" },
        { kind: "command", key: "c:x", entry: command("x", null) },
        { kind: "heading", key: "h:3", doc: "Uno.md", level: 2, text: "Capitolo", at: 3 },
        { kind: "tag", key: "t:tema", name: "tema", count: 2 },
      ]);
    launcher.open("all");
    const rows = [...document.querySelectorAll<HTMLElement>(".launcher-row")];
    for (const row of rows) {
      expect(row.firstElementChild?.classList.contains("launcher-row-icon")).toBe(true);
      expect(row.querySelector(".launcher-row-title svg")).toBeNull();
    }
    const marks = rows.map((row) => {
      const mark = row.querySelector<HTMLElement>(".launcher-row-icon")!;
      return mark.querySelector<SVGElement>("svg")?.dataset.icon ?? mark.textContent;
    });
    expect(marks).toEqual(["notes", "people", "palette", "#", "#"]);
    expect(titles()).toEqual(["Uno", "Ada", "Titolo x", "Capitolo", "#tema"]);
  });

  it("un'etichetta porta alle sue note in Tutto, con la ricerca sul tag: si resta aperti", () => {
    world.answer = () => listed([{ kind: "tag", key: "t:tema", name: "tema", count: 12 }]);
    launcher.open("tags");
    expect(titles()).toEqual(["#tema"]);
    press(field(), "Enter");
    expect(surface()).not.toBeNull();
    expect(selectedMode()).toContain("launcher.mode.all");
    expect(field().value).toBe("tag:#tema");
  });

  it("un'intestazione e una riga portano il cursore nel punto", async () => {
    world.answer = () => listed([{ kind: "heading", key: "h:30", doc: "Uno.md", level: 3, text: "Riferimenti", at: 30 }]);
    launcher.open("commands");
    expect((document.querySelector(".launcher-row") as HTMLElement).style.getPropertyValue("--launcher-indent")).toBe("2");
    expect(document.querySelector(".launcher-row-meta")!.textContent).toBe("H3");
    press(field(), "Enter");
    await settle();
    expect(world.log).toEqual(["reveal Uno.md 30"]);

    world.log.length = 0;
    world.answer = () => listed([{ kind: "line", key: "line", doc: "Uno.md", line: 12, column: 5, lines: 67, at: 240 }]);
    launcher.open("line");
    expect(titles()).toEqual(['launcher.row.line_column {"line":12,"column":5}']);
    press(field(), "Enter");
    await settle();
    expect(world.log).toEqual(["reveal Uno.md 240"]);
  });

  it("una persona si apre come una nota, e una persona che non c'è si crea e si apre", async () => {
    world.answer = () => listed([{ kind: "person", key: "p:Persone/Anna.md", doc: "Persone/Anna.md" }]);
    launcher.open("people");
    expect(titles()).toEqual(["Anna"]);
    press(field(), "Enter");
    await settle();
    expect(world.log).toEqual(["open Persone/Anna.md"]);

    world.log.length = 0;
    world.answer = () => listed([{ kind: "create-person", key: "P:Luca", name: "Luca" }]);
    launcher.open("people");
    expect(titles()).toEqual(['launcher.row.create_person {"name":"Luca"}']);
    press(field(), "Enter");
    await settle();
    expect(world.log).toEqual(["person Luca", "open Nuova.md", "focus editor"]);
  });

  it("un blocco avvia il comando dell'editor, come la palette, e chiude", async () => {
    world.answer = () => listed([{ kind: "block", key: "b:markdown.table", entry: command("markdown.table", null) }]);
    launcher.open("blocks");
    expect(titles()).toEqual(["Titolo markdown.table"]);
    press(field(), "Enter");
    await settle();
    expect(world.log).toEqual(["start markdown.table"]);
    expect(surface()).toBeNull();
  });

  it("una riga d'aiuto mostra il suo tasto, e Invio non fa niente", async () => {
    world.answer = () => listed([{ kind: "help", key: "k:shell.switcher", entry: command("shell.switcher", "Mod-o") }]);
    launcher.open("help");
    expect(document.querySelector(".launcher-row-meta[data-mono]")!.textContent).toBe("Ctrl+O");
    press(field(), "Enter");
    await settle();
    expect(surface()).not.toBeNull();
    expect(world.log).toEqual([]);
  });
});

describe("le azioni di una riga (Tab)", () => {
  beforeEach(() => {
    world.answer = () => listed([note("Guida/Uno.md"), note("Due.md")]);
  });

  /// Le righe dell'elenco, come le vede chi usa lo schermo.
  // Le righe vere: l'evidenziatore dell'elenco è un elemento a parte, senza testo.
  const rowsShown = (): string[] => [...document.querySelectorAll(".launcher-list > .launcher-row, .launcher-list > .launcher-group")].map((row) => row.textContent ?? "");

  it("Tab mostra le azioni della nota attiva, sotto il nome del gruppo", () => {
    launcher.open("all");
    press(field(), "Tab");
    const shown = rowsShown();
    expect(shown[0]).toBe('launcher.group.actions {"name":"Uno"}');
    expect(shown).toHaveLength(8);
    // Rinomina e Sposta in… sono due voci, come nel prototipo.
    expect(titles()).toEqual(["launcher.action.open", "launcher.action.split", "launcher.action.peek", "launcher.action.rename", "launcher.action.move", "launcher.action.copy_link", "launcher.action.pin"]);
    expect(bandSays()).toContain("launcher.hint.back");
    // Con le azioni aperte la domanda non si porta al pannello: il controllo sparisce.
    expect(toPanel().hidden).toBe(true);
  });

  it("Sbircia, fra le azioni, apre la nota nella sbirciata", async () => {
    launcher.open("all");
    press(field(), "Tab");
    for (let step = 0; step < 2; step++) press(field(), "ArrowDown");
    press(field(), "Enter");
    await settle();
    expect(world.log).toEqual(["peek Guida/Uno.md"]);
  });

  it("Esc torna dall'elenco di prima, e non chiude il lanciatore", () => {
    launcher.open("all");
    press(field(), "Tab");
    press(document.activeElement as HTMLElement, "Escape");
    expect(surface()).not.toBeNull();
    expect(titles()).toEqual(["Uno", "Due"]);
  });

  it("Tab di nuovo torna dall'elenco delle azioni, e Esc poi chiude", () => {
    launcher.open("all");
    press(field(), "Tab");
    press(field(), "Tab");
    expect(titles()).toEqual(["Uno", "Due"]);
    press(document.activeElement as HTMLElement, "Escape");
    expect(surface()).toBeNull();
  });

  it("scrivere lascia le azioni: la domanda nuova ha il suo elenco", () => {
    launcher.open("all");
    press(field(), "Tab");
    typed("a");
    expect(document.querySelector(".launcher-group")).toBeNull();
    expect(titles()).toEqual(["Uno", "Due"]);
  });

  it("una riga che non è una nota non ha azioni: Tab non fa niente", () => {
    world.answer = () => listed([{ kind: "tag", key: "t:tema", name: "tema", count: 12 }]);
    launcher.open("tags");
    press(field(), "Tab");
    expect(titles()).toEqual(["#tema"]);
  });

  it("il bottone delle azioni le mostra a chi non ha la tastiera, e si vede solo con una nota attiva", () => {
    launcher.open("all");
    const button = document.querySelector<HTMLButtonElement>(".launcher-actions")!;
    expect(button.hidden).toBe(false);
    button.click();
    expect(titles()).toContain("launcher.action.open");
    expect(button.hidden).toBe(true);
    // Il tocco non lascia il fuoco sul bottone: torna al campo.
    expect(document.activeElement).toBe(field());
  });

  it("Apri qui e Apri a lato aprono la nota e chiudono", async () => {
    launcher.open("all");
    press(field(), "Tab");
    press(field(), "Enter");
    await settle();
    expect(world.log).toEqual(["open Guida/Uno.md"]);
    expect(surface()).toBeNull();

    launcher.open("all");
    press(field(), "ArrowDown");
    press(field(), "Tab");
    press(field(), "ArrowDown");
    press(field(), "Enter", { ctrlKey: true });
    await settle();
    expect(world.log.slice(-2)).toEqual(["split p0 row", "open Due.md"]);
  });

  it("Copia il link copia il link della nota, e Appunta la appunta o la toglie", async () => {
    launcher.open("all");
    press(field(), "Tab");
    // Dalla prima azione (Apri qui): cinque giù, a Copia il link.
    for (let step = 0; step < 5; step++) press(field(), "ArrowDown");
    press(field(), "Enter");
    await settle();
    expect(world.log).toEqual(["copy links Guida/Uno.md"]);
  });

  it("Appunta scrive l'appunto della nota, e la voce dice se è già appuntata", async () => {
    launcher.open("all");
    press(field(), "Tab");
    for (let step = 0; step < 6; step++) press(field(), "ArrowDown");
    press(field(), "Enter");
    await settle();
    expect(world.log).toEqual(["pin Guida/Uno.md true"]);
  });

  it("Sposta in… apre il selettore delle cartelle per la nota, senza rinominarla", async () => {
    launcher.open("all");
    press(field(), "Tab");
    for (let step = 0; step < 4; step++) press(field(), "ArrowDown");
    press(field(), "Enter");
    await settle();
    expect(world.log).toEqual(["move Guida/Uno.md"]);
    expect(surface()).toBeNull();
  });

  it("Rinomina lancia il comando di rinominare con la nota già scritta", async () => {
    const before = state.commandSpecs;
    state.commandSpecs = [{ id: "note.rename", title: "Rinomina", description: "", scope: { reach: "document" }, keybinding: null } as never];
    try {
      launcher.open("all");
      press(field(), "Tab");
      for (let step = 0; step < 3; step++) press(field(), "ArrowDown");
      press(field(), "Enter");
      await settle();
      expect(world.log).toEqual(["start note.rename"]);
      expect(surface()).toBeNull();
    } finally {
      state.commandSpecs = before;
    }
  });
});

describe("chiudere", () => {
  it("Esc chiude e restituisce il fuoco a chi l'aveva", () => {
    const elsewhere = document.getElementById("altrove")!;
    elsewhere.focus();
    launcher.open("all");
    expect(document.activeElement).toBe(field());
    const escape = press(field(), "Escape");
    expect(escape.defaultPrevented).toBe(true);
    expect(surface()).toBeNull();
    expect(document.querySelector(".launcher-layer")).toBeNull();
    expect(document.activeElement).toBe(elsewhere);
    expect(launcher.isOpen).toBe(false);
  });

  it("il segno «Esc» in fondo al campo chiude col puntatore, e non è una fermata del Tab", () => {
    const elsewhere = document.getElementById("altrove")!;
    elsewhere.focus();
    launcher.open("all");
    const chip = document.querySelector<HTMLButtonElement>(".launcher-head > .launcher-close")!;
    expect(chip.textContent).toBe("Esc");
    expect(chip.getAttribute("aria-label")).toBe("launcher.close");
    expect(chip.tabIndex).toBe(-1);
    chip.click();
    expect(surface()).toBeNull();
    expect(document.activeElement).toBe(elsewhere);
  });

  it("senza nessuno a cui tornare il fuoco va all'editor", () => {
    (document.activeElement as HTMLElement | null)?.blur();
    launcher.open("all");
    press(field(), "Escape");
    expect(world.log).toEqual(["focus editor"]);
  });

  it("un Tab partito da fuori rientra nel campo, e non cambia modo", () => {
    launcher.open("all");
    const elsewhere = document.getElementById("altrove")!;
    elsewhere.focus();
    const tab = press(elsewhere, "Tab");
    expect(tab.defaultPrevented).toBe(true);
    expect(document.querySelector(".launcher")!.contains(document.activeElement)).toBe(true);
    expect(selectedMode()).toBe("launcher.mode.all");
  });

  it("Esc è di chi sta in cima: con una superficie sopra, il lanciatore resta", () => {
    launcher.open("all");
    const above = document.createElement("div");
    above.tabIndex = -1;
    document.body.append(above);
    const closeAbove = vi.fn();
    const release = trapFocus(above, closeAbove);
    press(above, "Escape");
    expect(closeAbove).toHaveBeenCalledTimes(1);
    expect(surface()).not.toBeNull();
    release();
    above.remove();
    press(field(), "Escape");
    expect(surface()).toBeNull();
  });

  it("un clic sul velo chiude; uno dentro la superficie no", () => {
    launcher.open("all");
    (document.querySelector(".launcher-foot") as HTMLElement).click();
    expect(surface()).not.toBeNull();
    veil().click();
    expect(surface()).toBeNull();
  });

  it("premere dentro la superficie non toglie il fuoco al campo", () => {
    launcher.open("all");
    const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    document.querySelector(".launcher-foot")!.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    const inField = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    field().dispatchEvent(inField);
    expect(inField.defaultPrevented).toBe(false);
  });

  it("una lingua che cambia lo chiude: riaperto parla quella nuova", () => {
    launcher.open("all");
    for (const listener of [...world.languageListeners]) listener();
    expect(surface()).toBeNull();
    expect(world.languageListeners.size).toBe(0);
  });
});

describe("le risposte che arrivano tardi", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it("le battute si trattengono: una domanda sola per la parola finita", () => {
    launcher.open("all");
    world.asked.length = 0;
    type("n");
    type("no");
    type("not");
    expect(world.asked).toEqual([]);
    vi.advanceTimersByTime(ASK_DELAY_MS);
    expect(world.asked).toEqual([["all","not"]]);
  });

  it("chi risponde subito non aspetta", () => {
    launcher.open("commands");
    world.asked.length = 0;
    type("a");
    expect(world.asked).toEqual([["commands", "a"]]);
  });

  it("una risposta vecchia non scrive sopra una più nuova", async () => {
    const first = pending();
    const second = pending();
    const answers: Answer[] = [nothing(), first.promise, second.promise];
    world.answer = () => answers.shift()!;
    launcher.open("all");
    type("a");
    vi.advanceTimersByTime(ASK_DELAY_MS);
    type("ab");
    vi.advanceTimersByTime(ASK_DELAY_MS);
    expect(world.asked).toEqual([["all",""], ["all","a"], ["all","ab"]]);

    second.land(listed([note("Nuova risposta.md")]));
    await settle();
    expect(titles()).toEqual(["Nuova risposta"]);
    first.land(listed([note("Vecchia risposta.md")]));
    await settle();
    expect(titles()).toEqual(["Nuova risposta"]);
  });

  it("una risposta che arriva dopo la chiusura non tocca niente", async () => {
    const late = pending();
    world.answer = () => late.promise;
    launcher.open("all");
    launcher.close();
    late.land(listed([note("Tardi.md")]));
    await settle();
    expect(document.querySelector(".launcher-row")).toBeNull();
  });

  it("una sorgente lenta lo dice, senza cambiare ciò che c'è", async () => {
    const slow = pending();
    const answers: Answer[] = [listed([note("Prima.md")]), slow.promise];
    world.answer = () => answers.shift()!;
    launcher.open("all");
    await settle();
    expect(titles()).toEqual(["Prima"]);
    const wait = document.querySelector(".launcher-wait") as HTMLElement;
    expect(wait).not.toBeNull();
    expect(surface()!.hasAttribute("data-busy")).toBe(false);

    type("p");
    vi.advanceTimersByTime(ASK_DELAY_MS + SLOW_AFTER_MS - 1);
    expect(surface()!.hasAttribute("data-busy")).toBe(false);
    vi.advanceTimersByTime(1);
    expect(surface()!.hasAttribute("data-busy")).toBe(true);
    expect(counted()).toBe("launcher.status.waiting");
    // Le righe di prima restano dove sono finché arriva la risposta.
    expect(titles()).toEqual(["Prima"]);
    expect(document.querySelector(".launcher-wait")).toBe(wait);
    // Un elenco pieno non lascia il posto alla sagoma.
    expect(document.querySelector(".launcher-results .skeleton")).toBeNull();

    slow.land(listed([note("Poi.md"), note("Poi ancora.md")]));
    await settle();
    expect(surface()!.hasAttribute("data-busy")).toBe(false);
    expect(titles()).toEqual(["Poi", "Poi ancora"]);
    expect(counted()).toBe('launcher.status.count {"count":2}');
  });

  it("una prima risposta lenta mostra la sagoma delle righe, e la toglie quando arriva", async () => {
    const slow = pending();
    world.answer = () => slow.promise;
    launcher.open("all");
    await settle();
    expect(document.querySelector(".launcher-results .skeleton")).toBeNull();
    vi.advanceTimersByTime(ASK_DELAY_MS + SLOW_AFTER_MS);
    const shape = document.querySelector(".launcher-results .skeleton");
    expect(shape).not.toBeNull();
    expect(shape!.getAttribute("aria-hidden")).toBe("true");

    slow.land(listed([note("Poi.md")]));
    await settle();
    expect(document.querySelector(".launcher-results .skeleton")).toBeNull();
    expect(titles()).toEqual(["Poi"]);
  });

  it("una sorgente che fallisce lo dice al posto delle righe", async () => {
    const broken = pending();
    const answers: Answer[] = [listed([note("Prima.md")]), broken.promise];
    world.answer = () => answers.shift()!;
    launcher.open("all");
    await settle();
    type("x");
    vi.advanceTimersByTime(ASK_DELAY_MS);
    broken.fail(new Error("indice chiuso"));
    await settle();
    expect(titles()).toEqual([]);
    expect(said()).toBe('launcher.failed {"reason":"indice chiuso"}');
    expect(document.querySelector(".launcher-note")!.hasAttribute("data-failed")).toBe(true);
    expect(field().getAttribute("aria-expanded")).toBe("false");
  });

  it("un Invio dato prima della risposta apre la prima riga giusta, non quella vecchia", async () => {
    const coming = pending();
    const answers: Answer[] = [listed([note("Vecchia.md")]), coming.promise];
    world.answer = () => answers.shift()!;
    launcher.open("all");
    await settle();
    type("nuo");
    press(field(), "Enter", { ctrlKey: true });
    // L'Invio non aspetta il ritardo delle battute: la domanda parte subito.
    expect(world.asked[world.asked.length - 1]).toEqual(["all","nuo"]);
    expect(world.log).toEqual([]);
    coming.land(listed([note("Nuova.md"), note("Altra.md")]));
    await settle();
    expect(world.log).toEqual(["split p0 row", "open Nuova.md"]);
    expect(surface()).toBeNull();
  });

  it("una ricerca senza risultati si rifà quando i documenti cambiano: la nota arrivata nell'indice si vede", () => {
    world.answer = () => offer("Stampa");
    launcher.open("all");
    typed("Stampa");
    expect(said()).toBe('launcher.note.all.none {"query":"Stampa"}launcher.note.suggest.create {"key":"Shift+Enter","name":"Stampa","commands":">"}');
    world.answer = () => listed([note("R1/Stampa.pdf")]);
    emit("documents");
    expect(titles()).toEqual(["Stampa"]);
    expect(said()).toBe("");
  });

  it("una nota cancellata o rinominata a lanciatore aperto esce dall'elenco, e la scelta mossa resta sulla sua riga", () => {
    world.answer = () => listed([note("Uno.md"), note("Due.md"), note("Tre.md")]);
    launcher.open("all");
    typed("o");
    press(field(), "ArrowDown");
    press(field(), "ArrowDown");
    expect(activeTitle()).toBe("Tre");
    // «Uno» è stato cancellato, «Due» rinominato: i documenti cambiano.
    world.answer = () => listed([note("Altro.md"), note("Tre.md")]);
    world.asked.length = 0;
    emit("documents");
    expect(world.asked).toEqual([["all", "o"]]);
    expect(world.reread).toBe(1);
    expect(titles()).toEqual(["Altro", "Tre"]);
    expect(activeTitle()).toBe("Tre");
    press(field(), "Enter");
    expect(world.log).toEqual(["open Tre.md"]);
  });

  it("senza una scelta mossa, l'elenco rifatto sceglie la sua prima riga", () => {
    world.answer = () => listed([note("Uno.md"), note("Due.md")]);
    launcher.open("all");
    typed("o");
    world.answer = () => listed([note("Due.md")]);
    emit("documents");
    expect(titles()).toEqual(["Due"]);
    expect(activeTitle()).toBe("Due");
  });

  it("un Invio dato mentre l'elenco si rifà vale per la riga scelta, se c'è ancora; se è sparita non apre niente", async () => {
    world.answer = () => listed([note("Uno.md"), note("Due.md")]);
    launcher.open("all");
    typed("o");
    press(field(), "ArrowDown");
    let coming = pending();
    world.answer = () => coming.promise;
    emit("documents");
    press(field(), "Enter");
    expect(world.log).toEqual([]);
    coming.land(listed([note("Nuova.md"), note("Uno.md"), note("Due.md")]));
    await settle();
    expect(world.log).toEqual(["open Due.md"]);

    launcher.open("all");
    world.answer = () => listed([note("Uno.md"), note("Due.md")]);
    typed("e");
    press(field(), "ArrowDown");
    coming = pending();
    world.answer = () => coming.promise;
    world.log.length = 0;
    emit("documents");
    press(field(), "Enter");
    coming.land(listed([note("Uno.md")]));
    await settle();
    expect(world.log).toEqual([]);
    expect(surface()).not.toBeNull();
  });

  it("le azioni aperte e i modi senza note non si rifanno quando i documenti cambiano", () => {
    world.answer = () => listed([note("Uno.md")]);
    launcher.open("all");
    typed("uno");
    press(field(), "Tab");
    world.asked.length = 0;
    emit("documents");
    expect(world.asked).toEqual([]);
    launcher.open("tags");
    world.asked.length = 0;
    emit("documents");
    expect(world.asked).toEqual([]);
  });

  it("ciò che arriva dopo (i file ancora in lettura) si aggiunge: senza una scelta mossa sceglie la prima riga, con una scelta la tiene", async () => {
    let later = pending();
    world.answer = () => ({ ...listed([note("Uno.md"), note("Due.md")]), more: later.promise });
    launcher.open("all");
    typed("stampa");
    await settle();
    expect(titles()).toEqual(["Uno", "Due"]);
    later.land(listed([note("Stampa.pdf"), note("Uno.md"), note("Due.md")]));
    await settle();
    expect(titles()).toEqual(["Stampa", "Uno", "Due"]);
    expect(activeTitle()).toBe("Stampa");

    later = pending();
    typed("stampe");
    await settle();
    press(field(), "ArrowDown");
    expect(activeTitle()).toBe("Due");
    later.land(listed([note("Stampa.pdf"), note("Uno.md"), note("Due.md")]));
    await settle();
    expect(titles()).toEqual(["Stampa", "Uno", "Due"]);
    expect(activeTitle()).toBe("Due");
  });

  it("ciò che arriva dopo per una domanda vecchia non scrive sopra la risposta nuova", async () => {
    const later = pending();
    const answers: Answer[] = [{ ...listed([note("Uno.md")]), more: later.promise }, listed([note("Nuova.md")])];
    world.answer = () => answers.shift() ?? listed([]);
    launcher.open("all");
    await settle();
    typed("nuova");
    await settle();
    expect(titles()).toEqual(["Nuova"]);
    later.land(listed([note("Stampa.pdf"), note("Uno.md")]));
    await settle();
    expect(titles()).toEqual(["Nuova"]);
  });

  it("con l'indice in corso Maiusc-Invio non crea, e «Crea la nota» non c'è", () => {
    world.answer = () => nothing("launcher.note.all.indexing");
    launcher.open("all");
    typed("Idea");
    press(field(), "Enter", { shiftKey: true });
    expect(world.log).toEqual([]);
    expect(surface()).not.toBeNull();
    expect(toCreate().hidden).toBe(true);
  });

  it("mentre arriva la risposta rifatta (i documenti sono cambiati) Maiusc-Invio non crea", async () => {
    world.answer = () => offer("Idea");
    launcher.open("all");
    typed("Idea");
    const coming = pending();
    world.answer = () => coming.promise;
    emit("documents");
    press(field(), "Enter", { shiftKey: true });
    toCreate().click();
    await settle();
    expect(world.log).toEqual([]);
    // L'indice ha trovato la nota: niente doppione.
    coming.land(listed([note("Idea.md")]));
    await settle();
    expect(world.log).toEqual([]);
    expect(titles()).toEqual(["Idea"]);
    expect(toCreate().hidden).toBe(true);
  });

  it("un Invio dato alla cieca non apre né crea niente; Maiusc-Invio crea solo a risposta vista", async () => {
    const coming = pending();
    const answers: Answer[] = [listed([note("Vecchia.md")]), coming.promise];
    world.answer = () => answers.shift()!;
    launcher.open("all");
    await settle();
    type("idea");
    press(field(), "Enter", { shiftKey: true });
    coming.land(offer("idea"));
    await settle();
    expect(world.log).toEqual([]);
    expect(surface()).not.toBeNull();
    // Vista la risposta senza righe, Maiusc-Invio crea la nota.
    press(field(), "Enter", { shiftKey: true });
    await settle();
    expect(world.log[0]).toBe("create idea in -");
  });
});

describe("la corsa dalla pillola", () => {
  const PILL = { left: 430, top: 6, width: 420, height: 28 };
  const PLACE = { left: 320, top: 48, width: 640, height: 452 };

  function fakeBoxes(): void {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const box = this.id === "pill" ? PILL : this.classList.contains("launcher") ? PLACE : { left: 0, top: 0, width: 1280, height: 800 };
      return { ...box, x: box.left, y: box.top, right: box.left + box.width, bottom: box.top + box.height, toJSON: () => box } as DOMRect;
    });
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /// Le due scale di ogni fotogramma di una corsa: una sola misura per i due
  /// assi vuol dire che niente, lì dentro, si vede schiacciato.
  function scales(keyframes: readonly Keyframe[]): [number, number][] {
    return keyframes.flatMap((frame) => {
      const found = /scale\(([\d.]+), ([\d.]+)\)/.exec(String(frame.transform ?? ""));
      return found ? [[Number(found[1]), Number(found[2])] as [number, number]] : [];
    });
  }

  it("esce dalla pillola intera: larga quanto lei, e mai schiacciata", () => {
    const driver = createManualDriver();
    setMotionDriver(driver);
    setMotionPreference("system");
    fakeBoxes();
    launcher.open("commands");
    const grown = driver.plays.find((play) => play.el === surface())!;
    const first = grown.keyframes[0]!;
    // Con l'origine nell'angolo comincia dove comincia la pillola, larga
    // quanto lei, ed è ancora trasparente.
    expect(String(first.transform)).toContain(`translate(${PILL.left - PLACE.left}px, ${PILL.top - PLACE.top}px)`);
    expect(first.opacity).toBe(0);
    const all = scales(grown.keyframes);
    // Il moto scrive le scale con quattro decimali.
    expect(all[0]![0]).toBeCloseTo(PILL.width / PLACE.width, 3);
    expect(all.length).toBeGreaterThan(4);
    for (const [wide, tall] of all) expect(tall).toBe(wide);
    // Ciò che sta dentro non ha una corsa sua: si muove con la superficie.
    expect(driver.plays.every((play) => play.el === surface() || play.el === veil())).toBe(true);
    expect(driver.plays.some((play) => play.el === veil())).toBe(true);

    driver.advance(2000);
    expect(activeMotions()).toBe(0);
    expect(surface()!.getAttribute("style")).toBeNull();
    expect(veil().getAttribute("style")).toBeNull();
  });

  it("chiudendo torna alla pillola un'immagine: la superficie vera è già via", () => {
    const driver = createManualDriver();
    setMotionDriver(driver);
    setMotionPreference("system");
    fakeBoxes();
    launcher.open("all");
    driver.advance(2000);
    const before = driver.plays.length;
    launcher.close();
    expect(document.querySelector(".launcher-layer")).toBeNull();
    const ghost = document.querySelector("body > .launcher") as HTMLElement;
    expect(ghost).not.toBeNull();
    expect(ghost.hasAttribute("inert")).toBe(true);
    expect(ghost.querySelector("[id]")).toBeNull();
    const leaving = driver.plays.slice(before).find((play) => play.el === ghost)!;
    const end = String(leaving.keyframes[leaving.keyframes.length - 1]!.transform);
    expect(end).toContain(`translate(${PILL.left - PLACE.left}px, ${PILL.top - PLACE.top}px)`);
    // Anche tornando la misura è una sola: l'immagine rimpicciolisce intera.
    const all = scales(leaving.keyframes);
    expect(all[all.length - 1]![0]).toBeCloseTo(PILL.width / PLACE.width, 3);
    for (const [wide, tall] of all) expect(tall).toBe(wide);

    driver.advance(2000);
    expect(document.querySelector(".launcher")).toBeNull();
    expect(document.querySelector(".launcher-veil")).toBeNull();
    expect(activeMotions()).toBe(0);
  });

  it("si vede subito: l'opacità arriva prima della misura", () => {
    const driver = createManualDriver();
    setMotionDriver(driver);
    setMotionPreference("system");
    fakeBoxes();
    launcher.open("commands");
    const grown = driver.plays.find((play) => play.el === surface())!;
    // A un decimo di secondo (sei campioni) la superficie è quasi piena,
    // mentre la scala è ancora in viaggio.
    const early = grown.keyframes[6]!;
    expect(Number(early.opacity)).toBeGreaterThan(0.8);
    expect(scales([early])[0]![0]).toBeLessThan(0.9);
  });

  it("riaperto a metà dell'uscita non resta niente di troppo", () => {
    const driver = createManualDriver();
    setMotionDriver(driver);
    setMotionPreference("system");
    fakeBoxes();
    launcher.open("all");
    launcher.close();
    launcher.open("commands");
    driver.advance(2000);
    expect(document.querySelectorAll(".launcher")).toHaveLength(1);
    expect(document.querySelectorAll(".launcher-veil")).toHaveLength(1);
    expect(surface()!.closest(".launcher-layer")).not.toBeNull();
  });

  it("col moto ridotto c'è e basta, e lo stato finale è lo stesso", () => {
    const driver = createManualDriver();
    setMotionDriver(driver);
    setMotionPreference("reduced");
    fakeBoxes();
    launcher.open("all");
    // Né la scatola né il velo si muovono, come nel prototipo (riga 1237).
    expect(driver.plays).toHaveLength(0);
    driver.advance(2000);
    expect(surface()!.getAttribute("style")).toBeNull();
    launcher.close();
    expect(document.querySelector(".launcher")).toBeNull();
    expect(document.querySelector(".launcher-veil")).toBeNull();
  });

  it("senza una pillola da cui partire entra lo stesso", () => {
    const driver = createManualDriver();
    setMotionDriver(driver);
    setMotionPreference("system");
    document.getElementById("pill")!.remove();
    launcher.open("all");
    expect(surface()).not.toBeNull();
    driver.advance(2000);
    launcher.close();
    driver.advance(2000);
    expect(document.querySelector(".launcher")).toBeNull();
  });
});

describe("l'anteprima accanto all'elenco", () => {
  it("con le azioni aperte l'anteprima resta sulla nota che si agisce, e torna alla riga quando si esce", async () => {
    launcher.open("all");
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    await settle();
    expect(page().textContent).toBe("Resa di a/Uno.md");
    press(field(), "Tab");
    // La riga attiva è ora un'azione: l'anteprima non cambia documento.
    vi.advanceTimersByTime(PREVIEW_DELAY_MS * 3);
    await settle();
    expect(world.rendered).toEqual(["a/Uno.md"]);
    expect(page().textContent).toBe("Resa di a/Uno.md");
    press(field(), "Escape");
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    await settle();
    expect(world.rendered).toEqual(["a/Uno.md"]);
    expect(page().textContent).toBe("Resa di a/Uno.md");
  });

  /// Una resa che arriva quando lo dice il test.
  function rendering(): { promise: Promise<{ html: string; parts: [] }>; land(html: string): void; fail(): void } {
    let land!: (html: string) => void;
    let fail!: () => void;
    const promise = new Promise<{ html: string; parts: [] }>((resolve, reject) => {
      land = (html) => resolve({ html, parts: [] });
      fail = () => reject(new Error("provider caduto"));
    });
    return { promise, land, fail };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    world.answer = () => listed([note("a/Uno.md"), note("Due.md")]);
  });

  it("sotto il foglio la cartella della nota attiva, con l'icona; in cima al vault niente", async () => {
    world.answer = () => listed([note("Progetti/Mostra/Uno.md"), note("Due.md")]);
    launcher.open("all");
    const meta = document.querySelector<HTMLElement>(".launcher-preview > .launcher-preview-meta")!;
    expect(meta.previousElementSibling?.classList.contains("launcher-preview-note")).toBe(true);
    expect(meta.hidden).toBe(false);
    expect(meta.querySelector(".launcher-preview-fact > span")?.textContent).toBe("Progetti › Mostra");
    expect(meta.querySelector<SVGElement>(".launcher-preview-fact > svg")?.dataset.icon).toBe("folder");
    press(field(), "ArrowDown");
    expect(meta.hidden).toBe(true);
    // Una riga passata senza fermarsi non chiede niente: né resa né data.
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    await settle();
    expect(world.rendered).toEqual(["Due.md"]);
    expect(world.dated).toEqual(["Due.md"]);
  });

  const facts = (): HTMLElement[] =>
    [...document.querySelectorAll<HTMLElement>(".launcher-preview-meta > .launcher-preview-fact")];
  const shownFacts = (): string[] =>
    facts().filter((row) => !row.hidden).map((row) => `${row.querySelector<SVGElement>("svg")?.dataset.icon} ${row.textContent}`);

  it("sotto la cartella la data dell'ultima modifica, chiesta con la resa e una volta per nota", async () => {
    world.answer = () => listed([note("Progetti/Mostra/Uno.md"), note("Due.md")]);
    world.modified = async (doc) => (doc === "Due.md" ? 2000 : 1000);
    launcher.open("all");
    expect(shownFacts()).toEqual(["folder Progetti › Mostra"]);
    expect(world.dated).toEqual([]);
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    // La data parte insieme alla resa, non dopo.
    expect(world.dated).toEqual(["Progetti/Mostra/Uno.md"]);
    expect(world.rendered).toEqual(["Progetti/Mostra/Uno.md"]);
    await settle();
    expect(shownFacts()).toEqual([
      "folder Progetti › Mostra",
      'clock launcher.preview.modified {"when":"alle 1000"}',
    ]);
    // In cima al vault c'è soltanto la data.
    press(field(), "ArrowDown");
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    await settle();
    expect(shownFacts()).toEqual(['clock launcher.preview.modified {"when":"alle 2000"}']);
    // Tornando su una nota già vista, la data c'è subito e non si richiede.
    press(field(), "ArrowUp");
    expect(shownFacts()).toEqual([
      "folder Progetti › Mostra",
      'clock launcher.preview.modified {"when":"alle 1000"}',
    ]);
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    await settle();
    expect(world.dated).toEqual(["Progetti/Mostra/Uno.md", "Due.md"]);
    expect(world.rendered).toEqual(["Progetti/Mostra/Uno.md", "Due.md", "Progetti/Mostra/Uno.md"]);
  });

  it("una data che non arriva lascia la sola cartella, e si richiede la volta dopo", async () => {
    world.answer = () => listed([note("Progetti/Uno.md"), note("Due.md")]);
    world.modified = () => Promise.reject(new Error("anagrafe caduta"));
    launcher.open("all");
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    await settle();
    expect(shownFacts()).toEqual(["folder Progetti"]);
    expect(page().textContent).toBe("Resa di Progetti/Uno.md");
    expect(world.notices).toEqual([]);
    // Una nota che l'anagrafe non conosce non ha data, come un guasto.
    world.modified = async () => null;
    press(field(), "ArrowDown");
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    await settle();
    expect(document.querySelector<HTMLElement>(".launcher-preview-meta")?.hidden).toBe(true);
    // Il guasto non è stato ricordato: tornando su, si richiede.
    world.modified = async () => 5000;
    press(field(), "ArrowUp");
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    await settle();
    expect(world.dated).toEqual(["Progetti/Uno.md", "Due.md", "Progetti/Uno.md"]);
    expect(shownFacts()).toEqual(["folder Progetti", 'clock launcher.preview.modified {"when":"alle 5000"}']);
  });

  it("una data superata da una riga più nuova non si scrive", async () => {
    let landFirst: (value: number) => void = () => {};
    let landSecond: (value: number) => void = () => {};
    world.answer = () => listed([note("a/Uno.md"), note("b/Due.md")]);
    world.modified = (doc) => new Promise((resolve) => {
      if (doc === "a/Uno.md") landFirst = resolve;
      else landSecond = resolve;
    });
    launcher.open("all");
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    press(field(), "ArrowDown");
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    expect(world.dated).toEqual(["a/Uno.md", "b/Due.md"]);
    landSecond(2000);
    await settle();
    expect(shownFacts()).toEqual(["folder b", 'clock launcher.preview.modified {"when":"alle 2000"}']);
    landFirst(1000);
    await settle();
    expect(shownFacts()).toEqual(["folder b", 'clock launcher.preview.modified {"when":"alle 2000"}']);
    // Nemmeno se la riga vecchia arriva mentre si aspetta quella nuova.
    press(field(), "ArrowUp");
    expect(shownFacts()).toEqual(["folder a"]);
  });

  it("un file che non è un documento non chiede una resa: il riquadro lo dice", async () => {
    world.answer = () => listed([note("R1/Stampa.pdf"), note("Due.md")]);
    launcher.open("all");
    vi.advanceTimersByTime(PREVIEW_DELAY_MS * 3);
    await settle();
    expect(world.rendered).toEqual([]);
    expect(page().childElementCount).toBe(0);
    expect(paneSays()).toBe("launcher.preview.file");
    press(field(), "ArrowDown");
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    await settle();
    expect(world.rendered).toEqual(["Due.md"]);
    expect(page().textContent).toBe("Resa di Due.md");
    expect(paneSays()).toBe("");
  });

  it("nel modo dei file mostra la nota della riga attiva, dopo un momento", async () => {
    launcher.open("all");
    expect(surface()!.hasAttribute("data-preview")).toBe(true);
    expect(pane().hidden).toBe(false);
    vi.advanceTimersByTime(PREVIEW_DELAY_MS - 1);
    expect(world.rendered).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(world.rendered).toEqual(["a/Uno.md"]);
    await settle();
    expect(page().textContent).toBe("Resa di a/Uno.md");
    expect(paneSays()).toBe("");

    press(field(), "ArrowDown");
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    await settle();
    expect(world.rendered).toEqual(["a/Uno.md", "Due.md"]);
    expect(page().textContent).toBe("Resa di Due.md");
  });

  it("chi scorre in fretta non fa partire una resa per riga", async () => {
    world.answer = () => listed([note("Uno.md"), note("Due.md"), note("Tre.md")]);
    launcher.open("all");
    press(field(), "ArrowDown");
    vi.advanceTimersByTime(PREVIEW_DELAY_MS - 10);
    press(field(), "ArrowDown");
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    await settle();
    expect(world.rendered).toEqual(["Tre.md"]);
    expect(page().textContent).toBe("Resa di Tre.md");
  });

  it("una resa superata da una riga più nuova non si disegna", async () => {
    const first = rendering();
    const second = rendering();
    world.render = (doc) => (doc === "a/Uno.md" ? first.promise : second.promise);
    launcher.open("all");
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    press(field(), "ArrowDown");
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    expect(world.rendered).toEqual(["a/Uno.md", "Due.md"]);

    second.land("<p>La seconda</p>");
    await settle();
    expect(page().textContent).toBe("La seconda");
    first.land("<p>La prima, in ritardo</p>");
    await settle();
    expect(page().textContent).toBe("La seconda");
  });

  it("finché la resa nuova non arriva resta quella di prima, e se tarda si attenua", async () => {
    const slow = rendering();
    world.render = async (doc) => (doc === "Due.md" ? slow.promise : { html: "<p>Subito</p>", parts: [] });
    launcher.open("all");
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    await settle();
    expect(page().textContent).toBe("Subito");

    press(field(), "ArrowDown");
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    await settle();
    expect(page().textContent).toBe("Subito");
    expect(pane().hasAttribute("data-waiting")).toBe(false);
    vi.advanceTimersByTime(PREVIEW_SLOW_MS);
    expect(pane().hasAttribute("data-waiting")).toBe(true);

    slow.land("<p>Infine</p>");
    await settle();
    expect(page().textContent).toBe("Infine");
    expect(pane().hasAttribute("data-waiting")).toBe(false);
  });

  it("la prima resa che tarda mostra lo scheletro di una pagina, e lo toglie quando arriva", async () => {
    const slow = rendering();
    world.render = async () => slow.promise;
    launcher.open("all");
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    await settle();
    expect(page().querySelector(".skeleton")).toBeNull();
    vi.advanceTimersByTime(PREVIEW_SLOW_MS);
    expect(page().querySelector(".skeleton")).not.toBeNull();
    expect(pane().hasAttribute("data-waiting")).toBe(true);

    slow.land("<p>Infine</p>");
    await settle();
    expect(page().querySelector(".skeleton")).toBeNull();
    expect(page().textContent).toBe("Infine");
  });

  it("una resa che non riesce è una frase nel riquadro, non un avviso", async () => {
    world.render = () => Promise.reject(new Error("provider caduto"));
    launcher.open("all");
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    await settle();
    expect(page().childNodes).toHaveLength(0);
    expect(paneSays()).toBe("launcher.preview.failed");
    expect(world.notices).toEqual([]);
    expect(surface()).not.toBeNull();

    // La riga dopo si rende, e la frase se ne va.
    world.render = async () => ({ html: "<p>Questa sì</p>", parts: [] });
    press(field(), "ArrowDown");
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    await settle();
    expect(page().textContent).toBe("Questa sì");
    expect(paneSays()).toBe("");
  });

  it("il foglio senza niente dentro porta `data-empty`, scritto solo quando cambia", async () => {
    // Lo legge `launcher.css` per nascondere il foglio, al posto di un
    // `:has(> .launcher-preview-page:empty)` (`theme/structure.test.ts`).
    const slow = rendering();
    const answers: Record<string, string> = { "Tre.md": "", "Quattro.md": "<p></p>" };
    world.answer = () => listed(["Uno.md", "R1/Stampa.pdf", "Due.md", "Tre.md", "Quattro.md"].map((doc) => note(doc)));
    world.render = async (doc) => {
      if (doc === "Uno.md") return slow.promise;
      if (doc === "Due.md") throw new Error("provider caduto");
      return { html: answers[doc] ?? "", parts: [] };
    };
    launcher.open("all");
    const sheet = document.querySelector<HTMLElement>(".launcher-preview-sheet")!;
    const bare = (): boolean => sheet.hasAttribute("data-empty");
    const writes: string[] = [];
    const watch = new MutationObserver((records) => writes.push(...records.map(() => (bare() ? "vuoto" : "pieno"))));
    watch.observe(sheet, { attributes: true, attributeFilter: ["data-empty"] });
    const next = async (): Promise<void> => {
      press(field(), "ArrowDown");
      vi.advanceTimersByTime(PREVIEW_DELAY_MS);
      await settle();
    };

    // Prima di ogni resa il foglio è vuoto; lo scheletro lo riempie.
    expect(bare()).toBe(true);
    vi.advanceTimersByTime(PREVIEW_DELAY_MS + PREVIEW_SLOW_MS);
    expect(page().querySelector(".skeleton")).not.toBeNull();
    expect(bare()).toBe(false);
    slow.land("<p>Piena</p>");
    await settle();
    expect(page().textContent).toBe("Piena");
    expect(bare()).toBe(false);
    // Un file che non è un documento svuota la pagina, e così un guasto.
    await next();
    expect(paneSays()).toBe("launcher.preview.file");
    expect(bare()).toBe(true);
    await next();
    expect(paneSays()).toBe("launcher.preview.failed");
    expect(bare()).toBe(true);
    // Una resa senza nodi è vuota; `<p></p>` no, come per `:empty`, anche se
    // la frase dice che la nota è vuota.
    await next();
    expect(page().childNodes).toHaveLength(0);
    expect(bare()).toBe(true);
    await next();
    expect(paneSays()).toBe("launcher.preview.empty");
    expect(bare()).toBe(false);
    // Lo stesso stato di fila non riscrive l'attributo.
    await settle();
    watch.disconnect();
    expect(writes).toEqual(["pieno", "vuoto", "pieno"]);
  });

  it("una nota senza niente dentro lo dice", async () => {
    world.render = async () => ({ html: "<p> </p>", parts: [] });
    launcher.open("all");
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    await settle();
    expect(paneSays()).toBe("launcher.preview.empty");
  });

  it("ciò che arriva passa dal varco dell'HTML", async () => {
    world.render = async () => ({ html: '<p onclick="x()">Testo</p><script>window.rotto = true</script>', parts: [] });
    launcher.open("all");
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    await settle();
    expect(page().querySelector("script")).toBeNull();
    expect(page().querySelector("p")!.hasAttribute("onclick")).toBe(false);
    expect(page().textContent).toBe("Testo");
  });

  it("è uno sguardo: inerte, fuori dall'albero, e il fuoco resta nel campo", async () => {
    world.render = async () => ({ html: '<p><a href="#altrove">Un collegamento</a></p>', parts: [] });
    launcher.open("all");
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    await settle();
    expect(pane().getAttribute("aria-hidden")).toBe("true");
    expect(pane().hasAttribute("inert")).toBe(true);
    expect(pane().hasAttribute("tabindex")).toBe(false);
    expect(document.activeElement).toBe(field());
    // Tab mostra le azioni, non cambia modo e non entra nel riquadro.
    press(field(), "Tab");
    expect(selectedMode()).toContain("launcher.mode.all");
    expect(document.activeElement).toBe(field());
  });

  it("una risposta senza note non ha una nota da mostrare: il riquadro resta, vuoto", async () => {
    launcher.open("all");
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    await settle();
    expect(page().textContent).toBe("Resa di a/Uno.md");

    world.answer = () => nothing("launcher.note.all.create");
    type("Nuova");
    vi.advanceTimersByTime(ASK_DELAY_MS);
    await settle();
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    expect(world.rendered).toEqual(["a/Uno.md"]);
    expect(page().childNodes).toHaveLength(0);
    expect(surface()!.hasAttribute("data-preview")).toBe(true);
    expect(pane().hidden).toBe(false);
  });

  it("dentro il modo la superficie non cambia misura, con esiti o senza", async () => {
    launcher.open("all");
    const wide = (): boolean => surface()!.hasAttribute("data-preview");
    expect(wide()).toBe(true);
    world.answer = () => nothing("niente");
    type("zzz");
    vi.advanceTimersByTime(ASK_DELAY_MS);
    await settle();
    expect(wide()).toBe(true);
    world.answer = () => listed([note("Zeta.md")]);
    type("zeta");
    vi.advanceTimersByTime(ASK_DELAY_MS);
    await settle();
    expect(wide()).toBe(true);
  });

  it("il riquadro c'è in ogni modo che ha una riga da mostrare; non in Riga", async () => {
    for (const mode of ["commands", "tags", "people", "blocks", "help"] as const) {
      launcher.open(mode);
      expect(surface()!.hasAttribute("data-preview")).toBe(true);
      expect(pane().hidden).toBe(false);
    }
    launcher.open("line");
    expect(surface()!.hasAttribute("data-preview")).toBe(false);
    expect(pane().hidden).toBe(true);
  });

  it("passando a un altro modo e tornando, riparte dalla riga attiva", async () => {
    launcher.open("all");
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    await settle();
    tabAt(6).click();
    expect(pane().hidden).toBe(true);
    expect(page().childNodes).toHaveLength(0);
    tabAt(0).click();
    expect(pane().hidden).toBe(false);
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    await settle();
    expect(world.rendered).toEqual(["a/Uno.md", "a/Uno.md"]);
    expect(page().textContent).toBe("Resa di a/Uno.md");
  });

  it("in una finestra stretta non c'è, e torna quando la finestra si allarga", async () => {
    resizeTo(800, 500);
    launcher.open("all");
    expect(surface()!.hasAttribute("data-preview")).toBe(false);
    expect(pane().hidden).toBe(true);
    vi.advanceTimersByTime(PREVIEW_DELAY_MS + PREVIEW_SLOW_MS);
    expect(world.rendered).toEqual([]);

    resizeTo(1280, 800);
    expect(surface()!.hasAttribute("data-preview")).toBe(true);
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    await settle();
    expect(page().textContent).toBe("Resa di a/Uno.md");

    resizeTo(800, 500);
    expect(pane().hidden).toBe(true);
    expect(page().childNodes).toHaveLength(0);
  });

  it("chiuso, una resa ancora in arrivo non tocca più niente", async () => {
    const late = rendering();
    world.render = () => late.promise;
    launcher.open("all");
    vi.advanceTimersByTime(PREVIEW_DELAY_MS);
    const kept = page();
    launcher.close();
    late.land("<p>Troppo tardi</p>");
    await settle();
    expect(kept.childNodes).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("«Crea la nota», da toccare", () => {
  it("c'è solo quando la risposta offre di creare, dice solo la parola, e toccato crea e apre", async () => {
    world.answer = () => listed([note("Uno.md")]);
    launcher.open("all");
    typed("Uno");
    expect(toCreate().hidden).toBe(true);
    world.answer = () => nothing('launcher.note.all.none {"query":"..."}');
    typed("...");
    expect(toCreate().hidden).toBe(true);
    world.answer = () => offer("Idea nuova");
    typed("Idea nuova");
    expect(toCreate().hidden).toBe(false);
    expect(toCreate().tabIndex).toBe(-1);
    expect(toCreate().firstChild?.textContent).toBe("launcher.create.offer");
    expect(toCreate().querySelector("kbd")).toBeNull();
    expect(toCreate().getAttribute("aria-keyshortcuts")).toBe("Shift+Enter");
    toCreate().click();
    await settle();
    expect(world.log).toEqual(["create Idea nuova in -", "open Nuova.md", "focus editor"]);
    expect(surface()).toBeNull();
  });

  it("mentre si scrive resta al suo posto ma non crea; in un altro modo non c'è", async () => {
    world.answer = () => offer("Idea");
    launcher.open("all");
    typed("Idea");
    expect(toCreate().hidden).toBe(false);
    type("Idea b");
    expect(toCreate().hidden).toBe(false);
    toCreate().click();
    await settle();
    expect(world.log).toEqual([]);
    expect(document.activeElement).toBe(field());
    launcher.open("tags");
    expect(toCreate().hidden).toBe(true);
  });
});

describe("«Apri nel pannello», dal modo Cerca", () => {
  const carried: string[] = [];
  let withdraw: () => void;

  /// La shell comune come la vede il lanciatore: la porta della ricerca, che
  /// riempie la casella, e il comando che mostra il pannello e ci porta il fuoco.
  function declarePanel(): void {
    registerShellCommand({
      id: "shell.panel.search",
      title: "commands.panel.search",
      description: "commands.panel.search.desc",
      layer: "global",
      run: () => {
        world.log.push("show panel");
        const input = document.getElementById("search-input") as HTMLInputElement;
        input.focus();
        input.select();
      },
    });
  }

  beforeEach(() => {
    carried.length = 0;
    state.vaultRoot = "/vault";
    const input = document.createElement("input");
    input.id = "search-input";
    document.body.append(input);
    withdraw = setSearchPort({
      searchFor: (query) => {
        carried.push(query);
        input.value = query;
      },
    });
    declarePanel();
    world.answer = (mode) => (mode === "all" ? listed([note("Mele.md", { at: 12 })]) : listed([note("Uno.md")]));
  });

  afterEach(() => {
    withdraw();
    state.vaultRoot = "";
  });

  it("il controllo c'è solo in Tutto con una domanda, e il suo accordo si dice per lo schermo", () => {
    launcher.open("all");
    expect(toPanel().hidden).toBe(false);
    expect(toPanel().disabled).toBe(true);
    tabAt(1).click();
    expect(toPanel().hidden).toBe(true);
    launcher.open("all", "mela");
    const button = toPanel();
    expect(button.hidden).toBe(false);
    expect(button.disabled).toBe(false);
    expect(button.closest(".launcher-foot")).not.toBeNull();
    expect(button.textContent).toBe("launcher.panel");
    // Il suo accordo lo dice la banda, non il bottone.
    expect(button.querySelector("kbd")).toBeNull();
    expect(button.getAttribute("aria-keyshortcuts")).toMatch(/^(Control|Meta)\+Shift\+Enter$/);
    // Tab qui mostra le azioni: il controllo non è una sua fermata.
    expect(button.tabIndex).toBe(-1);
  });

  it("senza una domanda è spento ma resta al suo posto", () => {
    launcher.open("all");
    expect(toPanel().hidden).toBe(false);
    expect(toPanel().disabled).toBe(true);
    type("mela");
    expect(toPanel().disabled).toBe(false);
    type("   ");
    expect(toPanel().disabled).toBe(true);
    expect(toPanel().hidden).toBe(false);
  });

  it("premuto porta la domanda nella casella del pannello, chiude e lascia lì il fuoco", async () => {
    launcher.open("all", "  mela verde ");
    toPanel().click();
    await settle();
    expect(surface()).toBeNull();
    expect(carried).toEqual(["mela verde"]);
    const input = document.getElementById("search-input") as HTMLInputElement;
    expect(input.value).toBe("mela verde");
    expect(document.activeElement).toBe(input);
    expect(world.log).toEqual(["show panel"]);
    expect(world.notices).toEqual([]);
  });

  it("l'accordo fa lo stesso, e non sceglie la riga attiva", async () => {
    launcher.open("all", "mela");
    await settle();
    expect(titles()).toEqual(["Mele"]);
    const pressed = press(field(), "Enter", { ctrlKey: true, shiftKey: true });
    await settle();
    expect(pressed.defaultPrevented).toBe(true);
    expect(surface()).toBeNull();
    expect(carried).toEqual(["mela"]);
    expect(document.activeElement).toBe(document.getElementById("search-input"));
    // Nessuna nota aperta, nessun riquadro diviso.
    expect(world.log).toEqual(["show panel"]);
  });

  it("senza una domanda l'accordo non fa niente: né porta, né apre", async () => {
    world.answer = () => listed([note("Pere.md")]);
    launcher.open("all");
    await settle();
    const pressed = press(field(), "Enter", { ctrlKey: true, shiftKey: true });
    await settle();
    expect(pressed.defaultPrevented).toBe(true);
    expect(surface()).not.toBeNull();
    expect(carried).toEqual([]);
    expect(world.log).toEqual([]);
    expect(field().value).toBe("");
  });

  it("fuori da Tutto lo stesso accordo resta quello di sempre", async () => {
    launcher.open("commands");
    await settle();
    press(field(), "Enter", { ctrlKey: true, shiftKey: true });
    await settle();
    expect(carried).toEqual([]);
    expect(world.log).toEqual(["split p0 row", "open Uno.md"]);
  });

  it("senza un vault, o senza il comando del pannello, è spento e l'accordo non porta niente", async () => {
    state.vaultRoot = "";
    launcher.open("all", "mela");
    expect(toPanel().disabled).toBe(true);
    launcher.close();

    state.vaultRoot = "/vault";
    resetShellCommands();
    lifetime.close();
    lifetime = openLifetime();
    launcher = mountLauncher(lifetime);
    launcher.open("all", "mela");
    expect(toPanel().disabled).toBe(true);
    press(field(), "Enter", { ctrlKey: true, shiftKey: true });
    await settle();
    expect(surface()).not.toBeNull();
    expect(carried).toEqual([]);
  });

  it("se il pannello non si apre lo dice un avviso, e il lanciatore è già chiuso", async () => {
    registerShellCommand({
      id: "shell.panel.search",
      title: "commands.panel.search",
      description: "commands.panel.search.desc",
      layer: "global",
      run: () => {
        throw new Error("pannello smontato");
      },
    });
    launcher.open("all", "mela");
    toPanel().click();
    await settle();
    expect(surface()).toBeNull();
    expect(world.notices).toHaveLength(1);
    expect(world.notices[0]!.tone).toBe("guasto");
  });
});

describe("smontato", () => {
  it("aperto o chiuso non lascia nodi né ascoltatori", () => {
    lifetime.close();
    resetShellCommands();
    declareCommon();
    const live = listenerLedger(document, window, document.body);
    lifetime = openLifetime();
    launcher = mountLauncher(lifetime);
    launcher.open("all");
    launcher.close();
    launcher.open("commands");
    expect(surface()).not.toBeNull();

    lifetime.close();
    expect(document.querySelector(".launcher-layer")).toBeNull();
    expect(document.querySelector(".launcher")).toBeNull();
    expect(document.querySelector(".launcher-veil")).toBeNull();
    expect(live()).toBe(0);
    expect(world.languageListeners.size).toBe(0);
    expect(document.getElementById("pill")!.hasAttribute("aria-expanded")).toBe(false);
    expect(launcher.isOpen).toBe(false);
  });

  it("non lascia un'immagine a metà corsa", () => {
    const driver = createManualDriver();
    setMotionDriver(driver);
    setMotionPreference("system");
    launcher.open("all");
    lifetime.close();
    expect(document.querySelector(".launcher")).toBeNull();
    expect(activeMotions()).toBe(0);
  });

  it("ritira i suoi comandi e rimette quelli della shell comune", () => {
    lifetime.close();
    const ids = allCommands().map((entry) => entry.id);
    expect(ids.filter((id) => id.startsWith("shell.launcher."))).toEqual([]);
    expect(ids).toEqual(["shell.switcher", "shell.palette"]);

    run("shell.switcher");
    run("shell.palette");
    expect(common.switcher).toHaveBeenCalledTimes(1);
    expect(common.palette).toHaveBeenCalledTimes(1);
    expect(surface()).toBeNull();
    const palette = allCommands().find((entry) => entry.id === "shell.palette")!;
    expect(palette.title).toBe("commands.palette");
    expect(palette.layer).toBe("global");
  });

  it("dove la shell comune non li aveva dichiarati non ne lascia", () => {
    lifetime.close();
    resetShellCommands();
    lifetime = openLifetime();
    launcher = mountLauncher(lifetime);
    expect(allCommands().map((entry) => entry.id)).toContain("shell.switcher");
    lifetime.close();
    expect(allCommands()).toEqual([]);
  });

  it("una dichiarazione arrivata dopo la sua resta dov'è", () => {
    const newer = vi.fn();
    registerShellCommand({ id: "shell.switcher", title: "commands.switcher", description: "commands.switcher.desc", layer: "global", run: newer });
    lifetime.close();
    run("shell.switcher");
    expect(newer).toHaveBeenCalledTimes(1);
    expect(common.switcher).not.toHaveBeenCalled();
  });

  it("dopo lo smontaggio non si apre più", () => {
    lifetime.close();
    launcher.open("all");
    expect(surface()).toBeNull();
  });
});

describe("i tasti nella banda di stato", () => {
  beforeEach(() => {
    document.body.insertAdjacentHTML("beforeend", '<footer id="status-band"><div id="status-hints" class="status-hints"></div></footer>');
  });

  /// I tasti che il pannello scrive da sé, fuori dal quadro di un comando
  /// (dove la scorciatoia è un dato, come nel prototipo): nessuno.
  const panelKeys = (): number =>
    surface()!.querySelectorAll(".launcher-hints, .launcher-hint, .launcher-key, .launcher-head kbd, .launcher-results kbd, .launcher-foot kbd").length;

  it("aperto, il lanciatore dice i suoi tasti alla banda e non nel pannello", () => {
    world.answer = () => listed([note("Uno.md")]);
    launcher.open("all");
    const context = currentHints();
    expect(context?.id).toBe("launcher");
    expect(context?.items[0]).toEqual({ keys: ["Enter"], say: "launcher.hint.open" });
    expect(bandSays()).toContain("Mod-Enter launcher.hint.split");
    expect(bandSays()).toContain("Tab launcher.hint.actions");
    expect(bandSays()).toContain("Escape launcher.hint.close");
    expect(panelKeys()).toBe(0);
    // La banda si alza sopra il velo finché il lanciatore è aperto.
    expect(document.getElementById("status-band")!.hasAttribute("data-launcher")).toBe(true);
  });

  it("i tasti cambiano con la riga attiva", () => {
    world.answer = () => listed([note("Uno.md"), { kind: "command", key: "c:1", entry: command("shell.note.new", "Mod-N") }]);
    launcher.open("all");
    expect(bandSays()).toContain("Enter launcher.hint.open");
    press(field(), "ArrowDown");
    expect(bandSays()).toContain("Enter launcher.hint.run");
    expect(bandSays()).not.toContain("launcher.hint.split");
    expect(bandSays()).toContain("> launcher.hint.commands");
    expect(panelKeys()).toBe(0);
  });

  it("senza una riga da scegliere la banda non dice che cosa fa Invio", () => {
    world.answer = () => offer("zzz");
    launcher.open("all", "zzz");
    expect(bandSays()).not.toContain("Enter launcher.hint.open");
    expect(bandSays()).toContain("Shift-Enter launcher.hint.create");
  });

  it("col modo cambia anche il tasto di Invio", () => {
    world.answer = () => listed([note("Uno.md")]);
    launcher.open("all");
    world.answer = () => listed([{ kind: "command", key: "c:1", entry: command("shell.note.new", "Mod-N") }]);
    tabAt(1).click();
    expect(field().placeholder).toBe("launcher.placeholder.commands");
    expect(bandSays()).toContain("Enter launcher.hint.run");
  });

  it("chiuso, la banda torna a chi c'era prima e si riabbassa", () => {
    launcher.open("all");
    press(field(), "Escape");
    expect(currentHints()).toBeNull();
    expect(document.getElementById("status-band")!.hasAttribute("data-launcher")).toBe(false);
  });
});

describe("l'anteprima secondo la specie della riga", () => {
  const card = (): HTMLElement => document.querySelector(".launcher-preview-card") as HTMLElement;
  const cardTitle = (): string => card().querySelector(".launcher-preview-title")?.textContent ?? "";

  it("un comando dice che cosa fa e la sua scorciatoia, senza il foglio", () => {
    world.answer = () => listed([{ kind: "command", key: "c:1", entry: command("shell.note.new", "Mod-N") }]);
    launcher.open("commands");
    expect(card().hidden).toBe(false);
    expect(cardTitle()).toBe("Titolo shell.note.new");
    expect(card().querySelector(".launcher-preview-text")!.textContent).toBe("Descrizione shell.note.new");
    expect(document.querySelector(".launcher-preview-card + .launcher-preview-meta .launcher-preview-key")!.textContent).toBe("Ctrl+N");
    expect(document.querySelector(".launcher-preview-sheet")!.hasAttribute("data-empty")).toBe(true);
  });

  it("un blocco mostra la sua icona e la sintassi", () => {
    world.answer = () => listed([{ kind: "block", key: "b:markdown.table", entry: command("markdown.table", null) }]);
    launcher.open("blocks");
    expect(cardTitle()).toBe("Titolo markdown.table");
    expect(card().querySelector(".launcher-preview-tile svg")).not.toBeNull();
    expect(document.querySelector(".launcher-preview-card + .launcher-preview-meta .launcher-preview-key")!.textContent).toBe("|");
    expect(document.querySelector(".launcher-row-meta[data-mono]")!.textContent).toBe("|");
  });

  it("una nota torna al foglio, e il quadro sparisce", () => {
    world.answer = () => listed([{ kind: "command", key: "c:1", entry: command("shell.note.new", "Mod-N") }, note("Uno.md")]);
    launcher.open("all");
    expect(card().hidden).toBe(false);
    press(field(), "ArrowDown");
    expect(card().hidden).toBe(true);
  });

  it("a 700 px non c'è anteprima, né foglio né quadro", () => {
    resizeTo(700, 800);
    world.answer = () => listed([{ kind: "command", key: "c:1", entry: command("shell.note.new", "Mod-N") }]);
    launcher.open("commands");
    expect(pane().hidden).toBe(true);
  });
});
