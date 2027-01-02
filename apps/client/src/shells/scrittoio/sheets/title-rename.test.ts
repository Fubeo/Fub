// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listenerLedger, press } from "../../../kit/testing";
import { activeMotions, createManualDriver, setMotionDriver, setMotionPreference, type ManualDriver } from "../../../moto";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";

type RenameOutcome = { kind: "renamed" | "already-renamed" | "missing" | "collision"; from: string; to: string };

/// Lo stato finto della shell: ciò che i moduli veri direbbero.
const world = vi.hoisted(() => ({
  docs: {} as Record<string, string | null>,
  flush: null as null | (() => Promise<string[]>),
  rename: null as null | ((from: string, to: string) => Promise<RenameOutcome>),
  notices: [] as { message: string; tone: string }[],
  tips: new Map<Element, string>(),
  languages: new Set<() => void>(),
}));

vi.mock("../../../state/layout", () => ({
  activeDoc: (pane: string) => world.docs[pane] ?? null,
}));
vi.mock("../../../state/document-session", () => ({
  flushPendingSave: () => world.flush!(),
  renameKeepingBuffer: (from: string, to: string) => world.rename!(from, to),
}));
vi.mock("../../../ui/notify", () => ({
  notify: (message: string, tone: string) => void world.notices.push({ message, tone }),
}));
vi.mock("../../../i18n/strings", () => ({
  t: (key: string, args?: Record<string, string>) => (args ? `${key} ${Object.values(args).join(" | ")}` : key),
  languageCurrent: () => "it",
  catalogFor: () => ({}),
  onLanguage: (listener: () => void) => {
    world.languages.add(listener);
    return () => void world.languages.delete(listener);
  },
}));
vi.mock("../../../ui/tooltip", () => ({
  setTooltip: (el: HTMLElement, text: string) => void world.tips.set(el, text),
  attachTooltip: () => () => {},
}));
vi.mock("../../../ui/icons", () => ({ iconEl: () => null }));

import { mountTitleRename, proposedName } from "./title-rename";
import { commitFields, fieldsHold } from "../../../state/open-fields";
import { openTitleRename, titleRenameOffered } from "../../../state/title-rename";
import { keepTitle } from "../../../editors/text/profiles/markdown/page/title";

let driver: ManualDriver;
let lifetime: Lifetime;
let panes: HTMLElement;

/// Le briciole come le scrive `drawCrumbs` della vista: il vault, le cartelle
/// (`data-folder`), i segni fra i pezzi e il nome in `.crumb-name`, col
/// percorso intero in `data-path`. Una vista resta il suo nome, in testo.
function crumbs(crumb: HTMLElement, path: string, doc: boolean): void {
  if (!doc) {
    delete crumb.dataset.path;
    crumb.textContent = path;
    return;
  }
  // Come la vista, che a percorso uguale non riscrive niente.
  if (crumb.dataset.path === path) return;
  crumb.dataset.path = path;
  const sep = (): HTMLElement => {
    const el = document.createElement("span");
    el.className = "crumb-sep";
    el.setAttribute("aria-hidden", "true");
    el.textContent = "/";
    return el;
  };
  const vault = document.createElement("span");
  vault.dataset.folder = "";
  vault.textContent = "Vault";
  const pieces: Node[] = [vault, sep()];
  const parts = path.split("/");
  parts.forEach((part, i) => {
    const el = document.createElement("span");
    el.textContent = part;
    if (i === parts.length - 1) el.className = "crumb-name";
    else el.dataset.folder = parts.slice(0, i + 1).join("/");
    pieces.push(el);
    if (i < parts.length - 1) pieces.push(sep());
  });
  crumb.replaceChildren(...pieces);
}

/// Una testata com'è scritta dalla vista: percorso, stato, menu.
function pane(id: string, doc: string | null, text = doc ?? ""): HTMLElement {
  world.docs[id] = doc;
  const root = document.createElement("section");
  root.className = "pane";
  root.dataset.pane = id;
  const bar = document.createElement("div");
  bar.className = "pane-toolbar";
  bar.setAttribute("role", "toolbar");
  const crumb = document.createElement("span");
  crumb.className = "muted";
  crumbs(crumb, text, doc !== null);
  const menu = document.createElement("button");
  menu.dataset.paneMenu = "";
  bar.append(crumb, menu);
  root.append(bar);
  panes.append(root);
  return bar;
}

/// Ciò che fa `drawToolbar` della vista col titolo: riscrive le briciole.
function redraw(bar: HTMLElement, path: string, doc = true): void {
  crumbs(crumbOf(bar), path, doc);
}

const crumbOf = (bar: HTMLElement): HTMLElement => bar.querySelector<HTMLElement>(":scope > .muted")!;
const inputOf = (bar: HTMLElement): HTMLInputElement | null => bar.querySelector<HTMLInputElement>(".sheet-title-edit input");
const note = (): HTMLElement | null => document.querySelector<HTMLElement>(".kit-popover .sheet-title-error");

/// Gli osservatori consegnano a fine giro; le promesse pure.
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function dblclick(target: HTMLElement): void {
  target.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, detail: 2 }));
}

function type(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

/// Una tastiera: ogni battuta va all'elemento col fuoco in quel momento, e
/// dove nessuno la prende un campo la scrive al posto della selezione, come fa
/// il browser. Un bottone non scrive niente.
function keyboard(text: string): void {
  for (const key of text) {
    const target = (document.activeElement ?? document.body) as HTMLElement;
    const event = press(target, key);
    if (event.defaultPrevented || !(target instanceof HTMLInputElement) || target.readOnly) continue;
    const start = target.selectionStart ?? target.value.length;
    const end = target.selectionEnd ?? start;
    target.value = target.value.slice(0, start) + key + target.value.slice(end);
    target.setSelectionRange(start + key.length, start + key.length);
    target.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

/// Una promessa che si scioglie quando lo dice il banco.
function deferred<T>(): { promise: Promise<T>; resolve(value: T): void; reject(error: unknown): void } {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

let renames: { from: string; to: string }[];
let flushes: number;

beforeEach(() => {
  driver = createManualDriver();
  setMotionDriver(driver);
  world.docs = {};
  world.notices = [];
  world.tips = new Map();
  renames = [];
  flushes = 0;
  world.flush = () => {
    flushes += 1;
    return Promise.resolve([]);
  };
  world.rename = (from, to) => {
    renames.push({ from, to });
    return Promise.resolve({ kind: "renamed", from, to });
  };
  document.body.innerHTML = '<div id="panes"></div>';
  panes = document.getElementById("panes")!;
  lifetime = openLifetime();
});

afterEach(() => {
  lifetime.close();
  driver.advance(5000);
  expect(activeMotions()).toBe(0);
  setMotionDriver(null);
  setMotionPreference("system");
  document.body.innerHTML = "";
});

describe("il titolo che si può premere", () => {
  it("il titolo di un documento prende ruolo, fuoco e nome; quello di una vista resta testo", () => {
    const doc = pane("main", "Guida/Nota.md");
    const view = pane("side", null, "Grafo");
    const empty = pane("empty", null);
    mountTitleRename(lifetime);
    const title = crumbOf(doc);
    expect(title.getAttribute("role")).toBe("button");
    expect(title.tabIndex).toBe(0);
    expect(title.getAttribute("aria-label")).toBe("sheet.title.button Guida/Nota.md");
    expect(world.tips.get(title)).toBe("sheet.title.hint Guida/Nota.md");
    for (const other of [view, empty]) {
      expect(crumbOf(other).hasAttribute("role")).toBe(false);
      expect(crumbOf(other).hasAttribute("tabindex")).toBe(false);
    }
  });

  it("segue la vista quando il foglio passa a un altro documento, o a una vista", async () => {
    const bar = pane("main", "Guida/Nota.md");
    mountTitleRename(lifetime);
    world.docs.main = "Altra.md";
    redraw(bar, "Altra.md");
    await settled();
    expect(crumbOf(bar).getAttribute("aria-label")).toBe("sheet.title.button Altra.md");
    world.docs.main = null;
    redraw(bar, "Grafo");
    await settled();
    expect(crumbOf(bar).hasAttribute("role")).toBe(false);
    expect(crumbOf(bar).hasAttribute("aria-label")).toBe(false);
    expect(world.tips.get(crumbOf(bar))).toBe("Grafo");
  });

  it("veste anche la testata di un foglio nato dopo", async () => {
    mountTitleRename(lifetime);
    const bar = pane("main", "Guida/Nota.md");
    await settled();
    expect(crumbOf(bar).getAttribute("role")).toBe("button");
  });

  it("non riscrive ciò che non è cambiato", async () => {
    const bar = pane("main", "Guida/Nota.md");
    mountTitleRename(lifetime);
    const seen: MutationRecord[] = [];
    const watch = new MutationObserver((records) => seen.push(...records));
    watch.observe(crumbOf(bar), { attributes: true });
    redraw(bar, "Guida/Nota.md");
    await settled();
    await settled();
    watch.disconnect();
    expect(seen).toEqual([]);
  });
});

describe("«Rinomina» dal menu del riquadro (UX-2802)", () => {
  it("apre lo stesso campo del titolo, nel riquadro chiesto; si ritira con la cornice", async () => {
    const main = pane("main", "Guida/Nota.md");
    const side = pane("side", "Altra.md");
    const view = pane("graph", null, "Grafo");
    expect(titleRenameOffered()).toBe(false);
    mountTitleRename(lifetime);
    expect(titleRenameOffered()).toBe(true);
    expect(openTitleRename("side")).toBe(true);
    expect(inputOf(main)).toBeNull();
    const input = inputOf(side)!;
    expect(input.value).toBe("Altra");
    expect(document.activeElement).toBe(input);
    // Il nome nuovo segue la strada del titolo: la stessa rinomina.
    type(input, "Nuova");
    press(input, "Enter");
    await settled();
    expect(renames).toEqual([{ from: "Altra.md", to: "Nuova.md" }]);
    // Una vista non ha un nome da cambiare, e un riquadro che non c'è nemmeno.
    expect(openTitleRename("graph")).toBe(false);
    expect(inputOf(view)).toBeNull();
    expect(openTitleRename("nessuno")).toBe(false);
    lifetime.close();
    expect(titleRenameOffered()).toBe(false);
    lifetime = openLifetime();
  });
});

describe("le briciole", () => {
  it("il doppio clic sul nome rinomina; sul vault, su una cartella o su un segno no", () => {
    const bar = pane("main", "Guida/Nota.md");
    mountTitleRename(lifetime);
    const title = crumbOf(bar);
    for (const piece of [
      title.querySelector<HTMLElement>("[data-folder='']")!,
      title.querySelector<HTMLElement>("[data-folder='Guida']")!,
      title.querySelector<HTMLElement>(".crumb-sep")!,
    ]) {
      dblclick(piece);
      expect(inputOf(bar)).toBeNull();
    }
    dblclick(title.querySelector<HTMLElement>(".crumb-name")!);
    expect(inputOf(bar)!.value).toBe("Nota");
  });

  it("il suggerimento del titolo smontato è il percorso, non il testo delle briciole", () => {
    const bar = pane("main", "Guida/Nota.md");
    mountTitleRename(lifetime);
    expect(crumbOf(bar).textContent).toBe("Vault/Guida/Nota.md");
    lifetime.close();
    expect(world.tips.get(crumbOf(bar))).toBe("Guida/Nota.md");
  });
});

describe("aprire il campo", () => {
  it("il doppio clic mette al posto del titolo un campo col nome della pagina, selezionato", () => {
    const bar = pane("main", "Guida/Nota.md");
    mountTitleRename(lifetime);
    dblclick(crumbOf(bar));
    const input = inputOf(bar)!;
    expect(input.value).toBe("Nota");
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(4);
    expect(crumbOf(bar).hidden).toBe(true);
    expect(crumbOf(bar).nextElementSibling!.className).toBe("sheet-title-edit");
    const label = bar.querySelector<HTMLLabelElement>(`label[for="${input.id}"]`)!;
    expect(label.textContent).toBe("sheet.title.field Nota");
  });

  it("il campo tiene la larghezza del nome letto, così i vicini non si spostano", () => {
    const bar = pane("main", "Guida/Nota.md");
    mountTitleRename(lifetime);
    crumbOf(bar).getBoundingClientRect = () => new DOMRect(320, 32, 61.5, 19);
    dblclick(crumbOf(bar));
    expect(bar.querySelector<HTMLElement>(".sheet-title-edit")!.style.getPropertyValue("--title-w")).toBe("61.5px");
  });

  it("F2 col fuoco sul titolo apre il campo; F2 altrove no", () => {
    const bar = pane("main", "Guida/Nota.md");
    mountTitleRename(lifetime);
    press(bar.querySelector("button")!, "F2");
    expect(inputOf(bar)).toBeNull();
    crumbOf(bar).focus();
    const event = press(crumbOf(bar), "F2");
    expect(event.defaultPrevented).toBe(true);
    expect(inputOf(bar)).not.toBeNull();
  });

  it("Invio e Spazio premono il titolo: un clic ciascuno, e il campo si apre", () => {
    const bar = pane("main", "Guida/Nota.md");
    mountTitleRename(lifetime);
    for (const key of ["Enter", " "]) {
      let clicks = 0;
      const count = (): void => void (clicks += 1);
      document.addEventListener("click", count, true);
      crumbOf(bar).focus();
      press(crumbOf(bar), key);
      document.removeEventListener("click", count, true);
      expect(clicks).toBe(1);
      expect(inputOf(bar)).not.toBeNull();
      press(inputOf(bar)!, "Escape");
      expect(inputOf(bar)).toBeNull();
    }
  });

  it("un clic del puntatore non rinomina, e il titolo di una vista non si apre", () => {
    const bar = pane("main", "Guida/Nota.md");
    const view = pane("side", null, "Grafo");
    mountTitleRename(lifetime);
    crumbOf(bar).dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    expect(inputOf(bar)).toBeNull();
    dblclick(crumbOf(view));
    press(crumbOf(view), "F2");
    expect(inputOf(view)).toBeNull();
  });

  // IMP-3806: un clic sul titolo e poi il nome scritto di getto. Le lettere
  // prima del primo spazio cadevano sul bottone, lo Spazio apriva il campo col
  // nome selezionato e il resto lo sostituiva: «Progetto scorte» diventava
  // «scorte». Ogni battuta va al nome, la prima compresa.
  it("dopo un clic sul titolo, scrivere apre il campo e nessuna lettera va persa", async () => {
    const bar = pane("main", "Progetto Gestione Scorte.md");
    mountTitleRename(lifetime);
    const title = crumbOf(bar);
    title.focus();
    title.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    expect(inputOf(bar)).toBeNull();
    keyboard("Progetto scorte Ferramenta Bosco");
    const input = inputOf(bar)!;
    expect(input.value).toBe("Progetto scorte Ferramenta Bosco");
    expect(document.activeElement).toBe(input);
    press(input, "Enter");
    await settled();
    expect(renames).toEqual([{ from: "Progetto Gestione Scorte.md", to: "Progetto scorte Ferramenta Bosco.md" }]);
  });

  it("un nome con gli spazi agli estremi, aperto e confermato senza scrivere, non trattiene niente e non rinomina", async () => {
    const bar = pane("main", "Guida/ Appunti .md");
    mountTitleRename(lifetime);
    dblclick(crumbOf(bar));
    const input = inputOf(bar)!;
    expect(input.value).toBe(" Appunti ");
    expect(fieldsHold()).toBe(false);
    press(input, "Enter");
    await settled();
    expect(renames).toEqual([]);
    expect(flushes).toBe(0);
  });

  it("le scorciatoie e i tasti che non scrivono, col fuoco sul titolo, non aprono il campo", () => {
    const bar = pane("main", "Guida/Nota.md");
    mountTitleRename(lifetime);
    crumbOf(bar).focus();
    for (const [key, init] of [["a", { ctrlKey: true }], ["k", { metaKey: true }], ["x", { altKey: true }], ["Shift", {}], ["Tab", {}], ["Dead", {}]] as const) {
      const event = press(crumbOf(bar), key, init);
      expect(event.defaultPrevented).toBe(false);
      expect(inputOf(bar)).toBeNull();
    }
  });

  it("un campo solo alla volta", () => {
    const first = pane("main", "Guida/Nota.md");
    const second = pane("side", "Altra.md");
    mountTitleRename(lifetime);
    dblclick(crumbOf(first));
    dblclick(crumbOf(second));
    expect(inputOf(first)).toBeNull();
    expect(crumbOf(first).hidden).toBe(false);
    expect(inputOf(second)!.value).toBe("Altra");
  });
});

describe("rinominare", () => {
  it("Invio mette in salvo il testo e rinomina per la strada della sessione: stessa cartella, stessa estensione", async () => {
    const bar = pane("main", "Guida/Nota.md");
    mountTitleRename(lifetime);
    dblclick(crumbOf(bar));
    type(inputOf(bar)!, "  Appunti  ");
    press(inputOf(bar)!, "Enter");
    await settled();
    expect(flushes).toBe(1);
    expect(renames).toEqual([{ from: "Guida/Nota.md", to: "Guida/Appunti.md" }]);
    expect(inputOf(bar)).toBeNull();
    expect(crumbOf(bar).hidden).toBe(false);
    expect(document.activeElement).toBe(crumbOf(bar));
    expect(world.notices).toEqual([]);
  });

  it("Esc annulla senza chiamare nessuno, e il fuoco torna al titolo", async () => {
    const bar = pane("main", "Guida/Nota.md");
    mountTitleRename(lifetime);
    dblclick(crumbOf(bar));
    type(inputOf(bar)!, "Appunti");
    const event = press(inputOf(bar)!, "Escape");
    await settled();
    expect(event.defaultPrevented).toBe(true);
    expect(inputOf(bar)).toBeNull();
    expect(crumbOf(bar).hidden).toBe(false);
    expect(document.activeElement).toBe(crumbOf(bar));
    expect(flushes).toBe(0);
    expect(renames).toEqual([]);
  });

  it("la perdita del fuoco annulla senza chiamare nessuno", async () => {
    const bar = pane("main", "Guida/Nota.md");
    mountTitleRename(lifetime);
    dblclick(crumbOf(bar));
    type(inputOf(bar)!, "Appunti");
    bar.querySelector<HTMLElement>("button")!.focus();
    await settled();
    expect(inputOf(bar)).toBeNull();
    expect(crumbOf(bar).hidden).toBe(false);
    expect(flushes).toBe(0);
    expect(renames).toEqual([]);
  });

  it("un nome vuoto o uguale non fa nessuna chiamata", async () => {
    const bar = pane("main", "Guida/Nota.md");
    mountTitleRename(lifetime);
    for (const name of ["", "   ", "Nota", " Nota "]) {
      dblclick(crumbOf(bar));
      type(inputOf(bar)!, name);
      press(inputOf(bar)!, "Enter");
      await settled();
      expect(inputOf(bar)).toBeNull();
    }
    expect(flushes).toBe(0);
    expect(renames).toEqual([]);
  });

  it("un nome che non si può usare resta nel campo, col perché sotto e legato al campo", async () => {
    const bar = pane("main", "Guida/Nota.md");
    mountTitleRename(lifetime);
    dblclick(crumbOf(bar));
    type(inputOf(bar)!, "Che: cosa?");
    press(inputOf(bar)!, "Enter");
    await settled();
    const input = inputOf(bar)!;
    expect(input.value).toBe("Che: cosa?");
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(note()!.textContent).toBe("explorer.bad_name Che: cosa? | name_fault.reserved");
    expect(input.getAttribute("aria-describedby")).toBe(note()!.id);
    expect(note()!.closest(".kit-popover")!.getAttribute("role")).toBe("alert");
    expect(flushes).toBe(0);
    expect(renames).toEqual([]);
    // Si corregge: il messaggio se ne va, e il nome buono passa.
    type(input, "Che cosa");
    expect(note()).toBeNull();
    expect(input.hasAttribute("aria-invalid")).toBe(false);
    expect(input.hasAttribute("aria-describedby")).toBe(false);
    press(input, "Enter");
    await settled();
    expect(renames).toEqual([{ from: "Guida/Nota.md", to: "Guida/Che cosa.md" }]);
  });

  it("propone il nome pulito solo quando la regola del kernel lo accetta", () => {
    expect(proposedName("Guida/Nota.md", "Che: cosa?")).toBe("Che cosa");
    expect(proposedName("Guida/Nota.md", "a/b")).toBe("a b");
    // Niente da proporre: già buono, uguale al nome di adesso, vuoto, nascosto,
    // o un nome che la regola rifiuta per altro (un device di Windows).
    expect(proposedName("Guida/Nota.md", "Che cosa")).toBeNull();
    expect(proposedName("Guida/Nota.md", "Nota?")).toBeNull();
    expect(proposedName("Guida/Nota.md", "???")).toBeNull();
    expect(proposedName("Guida/Nota.md", ".nascosta")).toBeNull();
    expect(proposedName("Guida/Nota.md", "CON:")).toBeNull();
  });

  it("il nome proposto si usa col bottone, dal puntatore o da Tab", async () => {
    const bar = pane("main", "Guida/Nota.md");
    mountTitleRename(lifetime);
    dblclick(crumbOf(bar));
    type(inputOf(bar)!, "Che: cosa?");
    press(inputOf(bar)!, "Enter");
    await settled();
    const input = inputOf(bar)!;
    const use = document.querySelector<HTMLButtonElement>(".kit-popover .sheet-title-proposal")!;
    expect(use.textContent).toBe("sheet.title.use Che cosa");
    // Tab porta al bottone e il campo resta aperto; Esc riporta al campo.
    expect(press(input, "Tab").defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(use);
    expect(inputOf(bar)).toBe(input);
    press(use, "Escape");
    expect(document.activeElement).toBe(input);
    expect(inputOf(bar)).toBe(input);
    use.click();
    await settled();
    expect(renames).toEqual([{ from: "Guida/Nota.md", to: "Guida/Che cosa.md" }]);
    expect(inputOf(bar)).toBeNull();
  });

  it("senza un nome da proporre Tab esce dal campo come sempre", async () => {
    const bar = pane("main", "Guida/Nota.md");
    mountTitleRename(lifetime);
    dblclick(crumbOf(bar));
    type(inputOf(bar)!, "???");
    press(inputOf(bar)!, "Enter");
    await settled();
    expect(note()).not.toBeNull();
    expect(document.querySelector(".sheet-title-proposal")).toBeNull();
    expect(press(inputOf(bar)!, "Tab").defaultPrevented).toBe(false);
  });

  it("un rifiuto del kernel lascia il campo aperto col testo scritto e il motivo sotto", async () => {
    const bar = pane("main", "Guida/Nota.md");
    world.rename = () => Promise.reject(new Error("esiste già"));
    mountTitleRename(lifetime);
    dblclick(crumbOf(bar));
    type(inputOf(bar)!, "Appunti");
    press(inputOf(bar)!, "Enter");
    await settled();
    const input = inputOf(bar)!;
    expect(input.value).toBe("Appunti");
    expect(input.readOnly).toBe(false);
    expect(note()!.textContent).toBe("explorer.rename_failed Guida/Nota.md | Guida/Appunti.md | esiste già");
    expect(input.getAttribute("aria-describedby")).toBe(note()!.id);
    expect(world.notices).toEqual([]);
  });

  it("una collisione con un documento aperto è un esito, e si dice sotto il campo", async () => {
    const bar = pane("main", "Guida/Nota.md");
    world.rename = (from, to) => Promise.resolve({ kind: "collision", from, to });
    mountTitleRename(lifetime);
    dblclick(crumbOf(bar));
    type(inputOf(bar)!, "Appunti");
    press(inputOf(bar)!, "Enter");
    await settled();
    expect(inputOf(bar)).not.toBeNull();
    expect(note()!.textContent).toBe(
      "explorer.rename_failed Guida/Nota.md | Guida/Appunti.md | explorer.destination_open",
    );
  });

  it("col testo che non si riesce a mettere in salvo la rinomina non parte", async () => {
    const bar = pane("main", "Guida/Nota.md");
    world.flush = () => Promise.resolve(["Guida/Nota.md"]);
    mountTitleRename(lifetime);
    dblclick(crumbOf(bar));
    type(inputOf(bar)!, "Appunti");
    press(inputOf(bar)!, "Enter");
    await settled();
    expect(renames).toEqual([]);
    expect(note()!.textContent).toBe("document.unsaved_blocks Guida/Nota.md");
    expect(inputOf(bar)!.value).toBe("Appunti");
  });
});

describe("il primo H1 ripiegato nel titolo (T7)", () => {
  /// Una superficie Markdown del riquadro, come la registra `surface.ts`.
  function keeper(bar: HTMLElement, doc = "Guida/Nota.md"): { calls: [string, string][]; stop: () => void } {
    const root = document.createElement("div");
    bar.closest("[data-pane]")!.append(root);
    const calls: [string, string][] = [];
    const stop = keepTitle({ root, documentId: () => doc, retitle: (before, after) => void calls.push([before, after]) });
    return { calls, stop };
  }

  it("rinominata la nota, le superfici del riquadro riscrivono l'H1 col nome nuovo", async () => {
    const bar = pane("main", "Guida/Nota.md");
    const other = pane("side", "Guida/Nota.md");
    const mine = keeper(bar);
    const beside = keeper(other);
    mountTitleRename(lifetime);
    dblclick(crumbOf(bar));
    type(inputOf(bar)!, "Appunti");
    press(inputOf(bar)!, "Enter");
    await settled();
    expect(renames).toEqual([{ from: "Guida/Nota.md", to: "Guida/Appunti.md" }]);
    expect(mine.calls).toEqual([["Nota", "Appunti"]]);
    // Il buffer è uno: l'altro riquadro lo vede arrivare, non lo riscrive.
    expect(beside.calls).toEqual([]);
    mine.stop();
    beside.stop();
  });

  it("un titolo con «/» sposta il file: l'H1 prende il nome della pagina, non il percorso", async () => {
    const bar = pane("main", "Guida/Nota.md");
    const mine = keeper(bar);
    mountTitleRename(lifetime);
    dblclick(crumbOf(bar));
    type(inputOf(bar)!, "Archivio/Nuova");
    press(inputOf(bar)!, "Enter");
    await settled();
    expect(renames).toEqual([{ from: "Guida/Nota.md", to: "Guida/Archivio/Nuova.md" }]);
    expect(mine.calls).toEqual([["Nota", "Nuova"]]);
    mine.stop();
  });

  it("una superficie di un altro documento nello stesso riquadro non riscrive niente", async () => {
    const bar = pane("main", "Guida/Nota.md");
    const card = keeper(bar, "Guida/Riunioni.md");
    mountTitleRename(lifetime);
    dblclick(crumbOf(bar));
    type(inputOf(bar)!, "Appunti");
    press(inputOf(bar)!, "Enter");
    await settled();
    expect(card.calls).toEqual([]);
    card.stop();
  });

  it("una rinomina che non riesce non tocca l'H1", async () => {
    const bar = pane("main", "Guida/Nota.md");
    const mine = keeper(bar);
    world.rename = (from, to) => Promise.resolve({ kind: "collision", from, to });
    mountTitleRename(lifetime);
    dblclick(crumbOf(bar));
    type(inputOf(bar)!, "Appunti");
    press(inputOf(bar)!, "Enter");
    await settled();
    world.rename = () => Promise.reject(new Error("no"));
    type(inputOf(bar)!, "Altro");
    press(inputOf(bar)!, "Enter");
    await settled();
    // Un nome rifiutato dalla regola non parte nemmeno.
    type(inputOf(bar)!, "a/../b");
    press(inputOf(bar)!, "Enter");
    await settled();
    expect(mine.calls).toEqual([]);
    mine.stop();
  });
});

describe("le corse", () => {
  it("la vista ridisegna la testata a metà: il campo tiene testo e fuoco, e rinomina il suo documento", async () => {
    const bar = pane("main", "Guida/Nota.md");
    mountTitleRename(lifetime);
    dblclick(crumbOf(bar));
    const input = inputOf(bar)!;
    type(input, "Appu");
    redraw(bar, "Guida/Nota.md");
    await settled();
    expect(inputOf(bar)).toBe(input);
    expect(input.value).toBe("Appu");
    expect(document.activeElement).toBe(input);
    expect(crumbOf(bar).hidden).toBe(true);
    type(input, "Appunti");
    press(input, "Enter");
    await settled();
    expect(renames).toEqual([{ from: "Guida/Nota.md", to: "Guida/Appunti.md" }]);
  });

  it("il foglio passa a un altro documento sotto il campo: si chiude, e non rinomina nessuno", async () => {
    const bar = pane("main", "Guida/Nota.md");
    mountTitleRename(lifetime);
    dblclick(crumbOf(bar));
    type(inputOf(bar)!, "Appunti");
    world.docs.main = "Altra.md";
    redraw(bar, "Altra.md");
    await settled();
    expect(inputOf(bar)).toBeNull();
    expect(crumbOf(bar).hidden).toBe(false);
    expect(renames).toEqual([]);
  });

  it("l'identità è quella dell'apertura: Invio premuto prima del ridisegno rinomina il documento di prima", async () => {
    const bar = pane("main", "Guida/Nota.md");
    mountTitleRename(lifetime);
    dblclick(crumbOf(bar));
    type(inputOf(bar)!, "Appunti");
    // Il layout ha già un altro documento, la testata non è ancora ridisegnata.
    world.docs.main = "Altra.md";
    press(inputOf(bar)!, "Enter");
    await settled();
    expect(renames).toEqual([{ from: "Guida/Nota.md", to: "Guida/Appunti.md" }]);
  });

  it("due Invio di fila fanno una rinomina sola, ed Esc non annulla una rinomina partita", async () => {
    const bar = pane("main", "Guida/Nota.md");
    const answer = deferred<RenameOutcome>();
    world.rename = (from, to) => {
      renames.push({ from, to });
      return answer.promise;
    };
    mountTitleRename(lifetime);
    dblclick(crumbOf(bar));
    const input = inputOf(bar)!;
    type(input, "Appunti");
    press(input, "Enter");
    press(input, "Enter");
    await settled();
    expect(input.readOnly).toBe(true);
    expect(input.closest(".sheet-title-edit")!.getAttribute("aria-busy")).toBe("true");
    press(input, "Enter");
    press(input, "Escape");
    expect(inputOf(bar)).toBe(input);
    answer.resolve({ kind: "renamed", from: "Guida/Nota.md", to: "Guida/Appunti.md" });
    await settled();
    expect(flushes).toBe(1);
    expect(renames).toHaveLength(1);
    expect(inputOf(bar)).toBeNull();
  });

  it("la vista ridisegna col nome nuovo prima che la risposta torni: il campo si chiude una volta sola", async () => {
    const bar = pane("main", "Guida/Nota.md");
    const answer = deferred<RenameOutcome>();
    world.rename = () => answer.promise;
    mountTitleRename(lifetime);
    dblclick(crumbOf(bar));
    type(inputOf(bar)!, "Appunti");
    press(inputOf(bar)!, "Enter");
    await settled();
    world.docs.main = "Guida/Appunti.md";
    redraw(bar, "Guida/Appunti.md");
    await settled();
    expect(inputOf(bar)).toBeNull();
    answer.resolve({ kind: "renamed", from: "Guida/Nota.md", to: "Guida/Appunti.md" });
    await settled();
    expect(inputOf(bar)).toBeNull();
    expect(crumbOf(bar).getAttribute("aria-label")).toBe("sheet.title.button Guida/Appunti.md");
    expect(world.notices).toEqual([]);
  });

  it("un rifiuto che arriva a campo chiuso non riapre niente e non tocca il campo nuovo: si dice con un avviso", async () => {
    const bar = pane("main", "Guida/Nota.md");
    const other = pane("side", "Altra.md");
    const answer = deferred<RenameOutcome>();
    world.rename = () => answer.promise;
    mountTitleRename(lifetime);
    dblclick(crumbOf(bar));
    type(inputOf(bar)!, "Appunti");
    press(inputOf(bar)!, "Enter");
    await settled();
    // Si va altrove mentre la rinomina è in volo, e si apre un altro campo.
    dblclick(crumbOf(other));
    const fresh = inputOf(other)!;
    type(fresh, "Bozza");
    answer.reject(new Error("disco pieno"));
    await settled();
    expect(inputOf(bar)).toBeNull();
    expect(inputOf(other)).toBe(fresh);
    expect(fresh.value).toBe("Bozza");
    expect(fresh.hasAttribute("aria-invalid")).toBe(false);
    expect(note()).toBeNull();
    expect(world.notices).toEqual([
      { message: "explorer.rename_failed Guida/Nota.md | Guida/Appunti.md | disco pieno", tone: "guasto" },
    ]);
  });

  it("il foglio sparisce col campo aperto: niente resta appeso", async () => {
    const bar = pane("main", "Guida/Nota.md");
    mountTitleRename(lifetime);
    dblclick(crumbOf(bar));
    type(inputOf(bar)!, "Appunti");
    press(inputOf(bar)!, "Enter");
    panes.replaceChildren();
    await settled();
    // Un campo nuovo altrove funziona: quello di prima non occupa più il posto.
    const other = pane("side", "Altra.md");
    await settled();
    dblclick(crumbOf(other));
    expect(inputOf(other)!.value).toBe("Altra");
  });
});

describe("lo smontaggio", () => {
  it("toglie campo, messaggio, ruolo e ascolti, e rende il titolo alla vista", async () => {
    const bar = pane("main", "Guida/Nota.md");
    const listening = listenerLedger(document, window, panes);
    mountTitleRename(lifetime);
    dblclick(crumbOf(bar));
    type(inputOf(bar)!, "Che: cosa?");
    press(inputOf(bar)!, "Enter");
    await settled();
    expect(note()).not.toBeNull();
    lifetime.close();
    driver.advance(5000);
    expect(inputOf(bar)).toBeNull();
    expect(note()).toBeNull();
    const title = crumbOf(bar);
    expect(title.hidden).toBe(false);
    expect(title.className).toBe("muted");
    expect(title.hasAttribute("role")).toBe(false);
    expect(title.hasAttribute("tabindex")).toBe(false);
    expect(title.hasAttribute("aria-label")).toBe(false);
    expect(world.tips.get(title)).toBe("Guida/Nota.md");
    expect(listening()).toBe(0);
    expect(world.languages.size).toBe(0);
    vi.restoreAllMocks();
    // Dopo lo smontaggio la vista ridisegna e nessuno risponde più.
    redraw(bar, "Altra.md");
    dblclick(title);
    await settled();
    expect(title.hasAttribute("role")).toBe(false);
    expect(inputOf(bar)).toBeNull();
  });

  it("chi chiude Fub si ferma sul nome scritto; immutato o lasciato con Esc no", async () => {
    const bar = pane("p1", "Note/Piano.md");
    mountTitleRename(lifetime);
    await settled();
    dblclick(crumbOf(bar));
    const input = inputOf(bar)!;
    expect(fieldsHold()).toBe(false);
    type(input, "Piano nuovo");
    expect(await commitFields()).toHaveLength(1);
    expect(renames).toEqual([]);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("Piano nuovo");
    press(input, "Escape");
    expect(fieldsHold()).toBe(false);
  });

  it("chi chiude Fub aspetta la rinomina già mandata, anche a campo chiuso, e si ferma se è rifiutata", async () => {
    const answers = [deferred<RenameOutcome>(), deferred<RenameOutcome>()];
    const [done, denied] = answers;
    world.rename = () => answers.shift()!.promise;
    const bar = pane("p1", "Note/Piano.md");
    mountTitleRename(lifetime);
    await settled();
    dblclick(crumbOf(bar));
    type(inputOf(bar)!, "Piano nuovo");
    press(inputOf(bar)!, "Enter");
    await settled();
    // La vista passa a un altro documento: il campo si chiude, la rinomina no.
    world.docs.p1 = "Altra.md";
    redraw(bar, "Altra.md");
    await settled();
    expect(inputOf(bar)).toBeNull();
    expect(fieldsHold()).toBe(true);
    const closing = commitFields();
    done.resolve({ kind: "renamed", from: "Note/Piano.md", to: "Note/Piano nuovo.md" });
    expect(await closing).toEqual([]);
    expect(fieldsHold()).toBe(false);

    dblclick(crumbOf(bar));
    type(inputOf(bar)!, "Terza");
    press(inputOf(bar)!, "Enter");
    await settled();
    const stopped = commitFields();
    denied.reject(new Error("disco pieno"));
    expect((await stopped).map(({ reason }) => reason).join()).toContain("disco pieno");
  });

  it("senza i fogli non monta niente", () => {
    document.body.innerHTML = "";
    mountTitleRename(lifetime);
    expect(world.languages.size).toBe(0);
  });
});
