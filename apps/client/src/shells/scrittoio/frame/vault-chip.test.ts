// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { KnownVault } from "../../../host/contract";
import { state } from "../../../state/store";
import type { CommandEntry } from "../../../ui/commands";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { closeContextMenu } from "../../../ui/menu";

const world = vi.hoisted(() => ({
  commands: [] as unknown[],
  started: [] as string[],
  language: "it",
  languageListeners: new Set<() => void>(),
  knownVaults: (): Promise<unknown[]> => Promise.resolve([]),
  asked: 0,
  openVault: (_root: string): Promise<void> => Promise.resolve(),
  opened: [] as string[],
  notices: [] as { text: string; tone: string }[],
  gestures: [] as { label: string; icon?: string; run(): void }[],
  closed: 0,
  spaces: 0,
  renamed: 0,
  looks: [] as [string, string | null, string][],
  setLook: (_path: string, _icon: string | null, _name: string): Promise<void> => Promise.resolve(),
  answer: null as Record<string, string> | null,
  asks: [] as unknown[],
  noticeActions: [] as { label: string; run: () => unknown }[],
}));

vi.mock("../../../desktop-shell", () => ({
  openVault: (root: string) => {
    world.opened.push(root);
    return world.openVault(root);
  },
  closeVault: () => {
    world.closed += 1;
    return Promise.resolve();
  },
  refreshVaultName: () => {
    world.renamed += 1;
  },
}));
vi.mock("../../../ui/vault-gestures", () => ({ vaultGestures: () => world.gestures }));
vi.mock("../../../panels/explorer-spaces", () => ({
  pickNewSpace: () => {
    world.spaces += 1;
    return Promise.resolve();
  },
}));
vi.mock("../../../ui/form-dialog", () => ({
  promptForm: (options: unknown) => {
    world.asks.push(options);
    return Promise.resolve(world.answer);
  },
}));
vi.mock("../../../host/ipc", () => ({
  api: {
    knownVaults: () => {
      world.asked += 1;
      return world.knownVaults();
    },
    setVaultLook: (path: string, icon: string | null, name: string) => {
      world.looks.push([path, icon, name]);
      return world.setLook(path, icon, name);
    },
  },
}));
vi.mock("../../../ui/notify", () => ({
  notify: (text: string, tone = "info", action?: { label: string; run: () => unknown }) => {
    world.notices.push({ text, tone });
    if (action) world.noticeActions.push(action);
  },
}));
vi.mock("../../../ui/commands", async (original) => ({
  ...(await original<typeof import("../../../ui/commands")>()),
  allCommands: () => world.commands,
}));
vi.mock("../../../ui/palette", () => ({
  startCommand: (entry: { id: string }) => world.started.push(entry.id),
}));
vi.mock("../../../state/palette-host", () => ({ paletteHost: {} }));
vi.mock("../../../i18n/strings", () => ({
  t: (key: string, args?: Record<string, unknown>) =>
    [key, args ? JSON.stringify(args) : "", world.language === "it" ? "" : `(${world.language})`].filter(Boolean).join(" "),
  onLanguage: (listener: () => void) => {
    world.languageListeners.add(listener);
    return () => world.languageListeners.delete(listener);
  },
}));

import { listedVaults, mountVaultChip } from "./vault-chip";
import { mountFrameIcons } from "../icons";

const OPEN = "shell.vault.open";

function command(id: string): CommandEntry {
  return { id, title: id, description: "", layer: "global", binding: null, declared: null, spec: null, run: () => {} };
}

function vault(root: string, extra: Partial<KnownVault> = {}): KnownVault {
  return { root, name: "", icon: null, favorite: false, last_opened: 0, keys_seen: {}, keys_seen_profiles: {}, ...extra };
}

function changeLanguage(next: string): void {
  world.language = next;
  for (const listener of [...world.languageListeners]) listener();
}

/// Le promesse e gli osservatori consegnano a fine giro; il tempo è fermo,
/// quindi qui si aspettano i giri e non un timer. La finestrella e il menu
/// degli spazi arrivano con un `import()`: si aspetta anche quello.
async function settled(): Promise<void> {
  for (let turn = 0; turn < 8; turn++) await Promise.resolve();
  await vi.dynamicImportSettled();
  for (let turn = 0; turn < 8; turn++) await Promise.resolve();
}

/// Il chip com'è scritto in `index.html`.
function markup(): void {
  document.body.innerHTML = `
    <button id="vault-chip" type="button" aria-haspopup="menu" aria-expanded="false">
      <span id="vault-path"></span>
      <span id="vault-chip-none" hidden>Apri vault…</span>
    </button>`;
  chip().getBoundingClientRect = () => ({ left: 40, top: 6, right: 180, bottom: 30, width: 140, height: 24 }) as DOMRect;
}

const chip = (): HTMLButtonElement => document.getElementById("vault-chip") as HTMLButtonElement;
const name = (): HTMLElement => document.getElementById("vault-path")!;
const none = (): HTMLElement => document.getElementById("vault-chip-none")!;

/// Il menu aperto adesso: uno che sta uscendo non conta.
function menu(): HTMLElement | null {
  const shown = document.getElementById("context-menu");
  return shown && shown.dataset.shellMotion !== "exit" ? shown : null;
}

/// Le voci del menu come le legge chi lo guarda.
function entries(): { role: string | null; label: string; description: string; checked: string | null }[] {
  return [...menu()!.querySelectorAll("button")].map((item) => ({
    role: item.getAttribute("role"),
    label: item.querySelector(".menu-label")?.textContent ?? "",
    // La cartella a destra, nel posto delle scorciatoie: non è una scorciatoia.
    description: item.hasAttribute("aria-keyshortcuts") ? "scorciatoia!" : item.querySelector(".menu-hint")?.textContent ?? "",
    checked: item.getAttribute("aria-checked"),
  }));
}

function choose(label: string): void {
  const item = [...menu()!.querySelectorAll("button")].find(
    (candidate) => candidate.querySelector(".menu-label")?.textContent === label,
  );
  if (!item) throw new Error(`nessuna voce «${label}»`);
  item.click();
}

/// Apre il vault, scrive il suo nome come fa la shell comune, e preme il chip.
async function openChipMenu(): Promise<void> {
  chip().click();
  await settled();
}

let lifetime: Lifetime;

beforeEach(() => {
  vi.useFakeTimers();
  world.commands = [command(OPEN)];
  world.started.length = 0;
  world.language = "it";
  world.knownVaults = () => Promise.resolve([]);
  world.asked = 0;
  world.openVault = () => Promise.resolve();
  world.opened.length = 0;
  world.notices.length = 0;
  world.closed = 0;
  world.spaces = 0;
  world.renamed = 0;
  world.looks.length = 0;
  world.setLook = () => Promise.resolve();
  world.answer = null;
  world.asks.length = 0;
  world.noticeActions.length = 0;
  world.gestures = [];
  state.vaultRoot = "";
  markup();
  lifetime = openLifetime();
});

afterEach(() => {
  lifetime.close();
  closeContextMenu();
  vi.runAllTimers();
  vi.useRealTimers();
  expect(world.languageListeners.size).toBe(0);
  state.vaultRoot = "";
  document.body.replaceChildren();
});

describe("listedVaults", () => {
  it("mette i preferiti in testa, e dentro ogni gruppo i più recenti", () => {
    const known = [
      vault("/vecchio", { last_opened: 1 }),
      vault("/preferito-vecchio", { favorite: true, last_opened: 2 }),
      vault("/recente", { last_opened: 9 }),
      vault("/preferito-recente", { favorite: true, last_opened: 5 }),
    ];
    expect(listedVaults(known).map((entry) => entry.root)).toEqual([
      "/preferito-recente",
      "/preferito-vecchio",
      "/recente",
      "/vecchio",
    ]);
  });

  it("ne propone al più otto, e sono i primi di quell'ordine", () => {
    const known = Array.from({ length: 12 }, (_, index) => vault(`/v${index}`, { last_opened: index }));
    known[0] = vault("/v0", { favorite: true, last_opened: 0 });
    const listed = listedVaults(known).map((entry) => entry.root);
    expect(listed).toEqual(["/v0", "/v11", "/v10", "/v9", "/v8", "/v7", "/v6", "/v5"]);
  });

  it("non riordina l'elenco che riceve", () => {
    const known = [vault("/a", { last_opened: 1 }), vault("/b", { last_opened: 2 })];
    listedVaults(known);
    expect(known.map((entry) => entry.root)).toEqual(["/a", "/b"]);
  });
});

describe("il nome del chip", () => {
  it("senza un vault invita ad aprirne uno", () => {
    mountVaultChip(lifetime);
    expect(chip().hasAttribute("data-empty")).toBe(true);
    expect(none().hidden).toBe(false);
    expect(chip().getAttribute("aria-label")).toBe("frame.vault_chip");
  });

  it("montato con un nome già scritto lo porta nel nome accessibile", () => {
    name().textContent = "  Appunti  ";
    mountVaultChip(lifetime);
    expect(chip().hasAttribute("data-empty")).toBe(false);
    expect(none().hidden).toBe(true);
    expect(chip().getAttribute("aria-label")).toBe('frame.vault_chip.named {"name":"Appunti"}');
  });

  it("segue il nome che la shell comune scrive in `#vault-path`", async () => {
    mountVaultChip(lifetime);
    name().textContent = "Appunti";
    await settled();
    expect(chip().hasAttribute("data-empty")).toBe(false);
    expect(none().hidden).toBe(true);
    expect(chip().getAttribute("aria-label")).toBe('frame.vault_chip.named {"name":"Appunti"}');

    name().textContent = "";
    await settled();
    expect(chip().hasAttribute("data-empty")).toBe(true);
    expect(none().hidden).toBe(false);
    expect(chip().getAttribute("aria-label")).toBe("frame.vault_chip");
  });

  it("si rinomina quando cambia la lingua", () => {
    mountVaultChip(lifetime);
    changeLanguage("en");
    expect(chip().getAttribute("aria-label")).toBe("frame.vault_chip (en)");
  });

  it("dice se la barra sinistra è chiusa, ma non quando è il cassetto della finestra stretta", async () => {
    document.body.insertAdjacentHTML("beforeend", `<div id="layout"><aside id="sidebar"></aside></div>`);
    const sidebar = document.getElementById("sidebar")!;
    const layout = document.getElementById("layout")!;
    mountVaultChip(lifetime);
    expect(chip().hasAttribute("data-bar-closed")).toBe(false);

    sidebar.hidden = true;
    await settled();
    expect(chip().hasAttribute("data-bar-closed")).toBe(true);

    layout.classList.add("layout-compact");
    await settled();
    expect(chip().hasAttribute("data-bar-closed")).toBe(false);

    layout.classList.remove("layout-compact");
    sidebar.hidden = false;
    await settled();
    expect(chip().hasAttribute("data-bar-closed")).toBe(false);
  });

  it("senza `#vault-chip-none` il nome e lo stato vuoto restano", () => {
    none().remove();
    expect(() => mountVaultChip(lifetime)).not.toThrow();
    expect(chip().hasAttribute("data-empty")).toBe(true);
    expect(chip().getAttribute("aria-label")).toBe("frame.vault_chip");
  });
});

describe("il chip premuto senza un vault", () => {
  it("apre una cartella, senza menu e senza chiedere l'elenco", async () => {
    mountVaultChip(lifetime);
    await openChipMenu();
    expect(world.started).toEqual([OPEN]);
    expect(world.asked).toBe(0);
    expect(menu()).toBeNull();
    expect(chip().getAttribute("aria-expanded")).toBe("false");
  });

  it("se il comando non c'è non succede niente", async () => {
    world.commands = [];
    mountVaultChip(lifetime);
    await openChipMenu();
    expect(world.started).toEqual([]);
    expect(menu()).toBeNull();
  });
});

describe("il chip premuto con un vault aperto", () => {
  beforeEach(() => {
    state.vaultRoot = "/home/io/Appunti";
    name().textContent = "Appunti";
    world.knownVaults = () =>
      Promise.resolve([
        vault("/home/io/Appunti", { last_opened: 3 }),
        vault("/home/io/Lavoro", { name: "Ufficio", icon: "💼", favorite: true, last_opened: 1 }),
        vault("C:\\Users\\io\\Diario", { last_opened: 2 }),
      ]);
  });

  it("propone i vault conosciuti, poi i gesti nell'ordine del simulatore", async () => {
    mountFrameIcons(lifetime);
    mountVaultChip(lifetime);
    await openChipMenu();
    expect(world.asked).toBe(1);
    expect(entries()).toEqual([
      // Il preferito in testa, con la sua icona e il nome che gli è stato dato.
      { role: "menuitemradio", label: "💼 Ufficio", description: "/Lavoro", checked: "false" },
      // Senza nome vale quello della cartella; quello aperto è il segnato.
      { role: "menuitemradio", label: "Appunti", description: "/Appunti", checked: "true" },
      // Anche per un path scritto alla maniera di Windows.
      { role: "menuitemradio", label: "Diario", description: "/Diario", checked: "false" },
      { role: "menuitem", label: "frame.vault.new_space", description: "", checked: null },
      { role: "menuitem", label: "app.open_vault", description: "", checked: null },
      { role: "menuitem", label: "frame.vault.rename", description: "", checked: null },
      { role: "menuitem", label: "frame.vault.close", description: "", checked: null },
    ]);
    // Le icone del simulatore (`menus.js` 5).
    expect([...menu()!.querySelectorAll('[role="menuitem"] svg')].map((svg) => svg.getAttribute("data-icon"))).toEqual(
      ["plus", "folder", "pencil", "close"],
    );
    // Una riga separa i vault da dove se ne apre un altro.
    const separator = menu()!.querySelector('[role="separator"]')!;
    expect(separator.nextElementSibling).toBe(menu()!.querySelector('[role="menuitem"]'));
  });

  it("si dichiara aperto, e il menu è il suo: legato al chip, sotto di lui, col fuoco sul vault aperto", async () => {
    mountVaultChip(lifetime);
    await openChipMenu();
    expect(chip().getAttribute("aria-expanded")).toBe("true");
    expect(menu()!.getAttribute("aria-labelledby")).toBe("vault-chip");
    expect(menu()!.style.left).toBe("40px");
    expect(menu()!.style.top).toBe("34px");
    expect(document.activeElement?.querySelector(".menu-label")?.textContent).toBe("Appunti");
  });

  it("un altro vault scelto si apre, e il chip torna chiuso", async () => {
    mountVaultChip(lifetime);
    await openChipMenu();
    choose("💼 Ufficio");
    expect(world.opened).toEqual(["/home/io/Lavoro"]);
    expect(chip().getAttribute("aria-expanded")).toBe("false");
    expect(menu()).toBeNull();
  });

  it("scegliere quello già aperto non riapre niente", async () => {
    mountVaultChip(lifetime);
    await openChipMenu();
    choose("Appunti");
    expect(world.opened).toEqual([]);
    expect(chip().getAttribute("aria-expanded")).toBe("false");
  });

  it("un vault che non si apre lo dice, come guasto", async () => {
    world.openVault = () => Promise.reject(new Error("cartella sparita"));
    mountVaultChip(lifetime);
    await openChipMenu();
    choose("Diario");
    await settled();
    expect(world.opened).toEqual(["C:\\Users\\io\\Diario"]);
    expect(world.notices).toEqual([{ text: "cartella sparita", tone: "guasto" }]);
  });

  it("«Apri vault…» apre una cartella", async () => {
    mountVaultChip(lifetime);
    await openChipMenu();
    choose("app.open_vault");
    expect(world.started).toEqual([OPEN]);
    expect(world.opened).toEqual([]);
    expect(chip().getAttribute("aria-expanded")).toBe("false");
  });

  it("fra la rinomina e la chiusura vengono i gesti sul vault intero", async () => {
    const run: string[] = [];
    world.gestures = [
      { label: "Snapshot", icon: "archive", run: () => run.push("crea") },
      { label: "Ripristino", icon: "history", run: () => run.push("ripristina") },
    ];
    mountVaultChip(lifetime);
    await openChipMenu();
    const items = [...document.querySelectorAll<HTMLElement>('[role^="menuitem"]')].map((item) => item.textContent ?? "");
    const open = items.findIndex((label) => label.includes("app.open_vault") || label.includes("Apri vault"));
    expect(items.slice(open + 1).map((label) => label.trim())).toEqual(["frame.vault.rename", "Snapshot", "Ripristino", "frame.vault.close"]);
    [...document.querySelectorAll<HTMLElement>('[role^="menuitem"]')].find((item) => item.textContent?.includes("Ripristino"))!.click();
    expect(run).toEqual(["ripristina"]);
    world.gestures = [];
  });

  it("«Nuovo spazio…» apre la scelta della cartella, «Chiudi il vault» chiude", async () => {
    mountVaultChip(lifetime);
    await openChipMenu();
    choose("frame.vault.new_space");
    await settled();
    expect(world.spaces).toBe(1);
    await openChipMenu();
    choose("frame.vault.close");
    expect(world.closed).toBe(1);
    expect(world.opened).toEqual([]);
  });

  it("«Rinomina il vault…» chiede il nome, lo scrive nel registro e offre di tornare indietro", async () => {
    world.answer = { name: "  Quaderno  " };
    mountVaultChip(lifetime);
    await openChipMenu();
    choose("frame.vault.rename");
    await settled();
    const ask = world.asks[0] as { title: string; fields: { value: string; maxLength: number; help: string }[]; okLabel: string };
    expect(ask.title).toBe("vault.rename.title");
    expect(ask.okLabel).toBe("vault.rename.ok");
    // Senza un nome scelto vale quello della cartella.
    expect(ask.fields[0]).toMatchObject({ value: "Appunti", maxLength: 120, help: 'vault.rename.help {"folder":"Appunti"}' });
    // L'icona resta quella che era: si cambia solo il nome.
    expect(world.looks).toEqual([["/home/io/Appunti", null, "Quaderno"]]);
    expect(world.renamed).toBe(1);
    expect(world.notices).toEqual([{ text: 'vault.rename.done {"name":"Quaderno"}', tone: "info" }]);
    await world.noticeActions[0]!.run();
    // Tornare al nome della cartella è il nome vuoto del registro.
    expect(world.looks[1]).toEqual(["/home/io/Appunti", null, ""]);
  });

  it("rinominare un vault con un'icona tiene l'icona; il nome vuoto è quello della cartella", async () => {
    state.vaultRoot = "/home/io/Lavoro";
    world.answer = { name: "   " };
    mountVaultChip(lifetime);
    await openChipMenu();
    choose("frame.vault.rename");
    await settled();
    expect(world.looks).toEqual([["/home/io/Lavoro", "💼", ""]]);
  });

  it("annullare la rinomina tiene l'icona scelta intanto", async () => {
    state.vaultRoot = "/home/io/Lavoro";
    world.answer = { name: "Studio" };
    mountVaultChip(lifetime);
    await openChipMenu();
    choose("frame.vault.rename");
    await settled();
    const before = await world.knownVaults() as KnownVault[];
    world.knownVaults = () => Promise.resolve(before.map((known) => ({ ...known, icon: "🧭" })));
    await world.noticeActions[0]!.run();
    expect(world.looks[1]?.[1]).toBe("🧭");
  });

  it("annullata, o con lo stesso nome, la rinomina non scrive niente", async () => {
    mountVaultChip(lifetime);
    await openChipMenu();
    choose("frame.vault.rename");
    await settled();
    world.answer = { name: "Appunti" };
    await openChipMenu();
    choose("frame.vault.rename");
    await settled();
    expect(world.asks).toHaveLength(2);
    expect(world.looks).toEqual([]);
    expect(world.notices).toEqual([]);
  });

  it("una rinomina che il registro rifiuta lo dice, e non offre di annullare", async () => {
    world.answer = { name: "Quaderno" };
    world.setLook = () => Promise.reject(new Error("registro in sola lettura"));
    mountVaultChip(lifetime);
    await openChipMenu();
    choose("frame.vault.rename");
    await settled();
    expect(world.renamed).toBe(0);
    expect(world.notices).toEqual([{ text: 'settings.registry_failed {"reason":"registro in sola lettura"}', tone: "guasto" }]);
    expect(world.noticeActions).toEqual([]);
  });

  it("Escape lo richiude, e il chip lo sa", async () => {
    mountVaultChip(lifetime);
    await openChipMenu();
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(menu()).toBeNull();
    expect(chip().getAttribute("aria-expanded")).toBe("false");
    expect(world.opened).toEqual([]);
    expect(world.started).toEqual([]);
  });

  it("se il registro non risponde restano i gesti, senza l'elenco dei vault", async () => {
    world.knownVaults = () => Promise.reject(new Error("registro illeggibile"));
    mountVaultChip(lifetime);
    await openChipMenu();
    expect(entries().map((entry) => entry.label)).toEqual(["frame.vault.new_space", "app.open_vault", "frame.vault.rename", "frame.vault.close"]);
    // Nessuna riga in testa: sopra «Nuovo spazio…» non c'è niente da separare.
    expect(menu()!.querySelector('[role^="menuitem"], [role="separator"]')?.getAttribute("role")).toBe("menuitem");
    expect(chip().getAttribute("aria-expanded")).toBe("true");
    expect(world.notices).toEqual([]);
    choose("app.open_vault");
    expect(world.started).toEqual([OPEN]);
  });

  it("un registro vuoto dà lo stesso menu", async () => {
    world.knownVaults = () => Promise.resolve([]);
    mountVaultChip(lifetime);
    await openChipMenu();
    expect(entries().map((entry) => entry.label)).toEqual(["frame.vault.new_space", "app.open_vault", "frame.vault.rename", "frame.vault.close"]);
    expect(menu()!.querySelector('[role^="menuitem"], [role="separator"]')?.getAttribute("role")).toBe("menuitem");
  });

  it("rilegge il registro a ogni apertura", async () => {
    mountVaultChip(lifetime);
    await openChipMenu();
    closeContextMenu();
    world.knownVaults = () => Promise.resolve([vault("/home/io/Nuovo", { last_opened: 9 })]);
    await openChipMenu();
    expect(world.asked).toBe(2);
    expect(entries().map((entry) => entry.label)).toEqual(["Nuovo", "frame.vault.new_space", "app.open_vault", "frame.vault.rename", "frame.vault.close"]);
  });

  it("il clic resta suo: non arriva a chi ascolta il documento", async () => {
    const witness = openLifetime();
    const outside = vi.fn();
    witness.listen(document, "click", outside);
    mountVaultChip(lifetime);
    await openChipMenu();
    witness.close();
    expect(outside).not.toHaveBeenCalled();
  });

  // DIFETTO (vault-chip.ts:72-76). `aria-expanded="true"` è scritto prima di
  // `showContextMenu`, che per prima cosa chiude il menu precedente e ne chiama
  // `onClose`: quello riscrive `"false"`. Un secondo clic a menu aperto lascia
  // quindi un menu aperto dichiarato chiuso. `ui/app-menu.ts` si protegge con
  // una generazione nel suo `onClose`; qui non c'è. La prova chiede solo che
  // ciò che il chip dichiara sia ciò che si vede: vale sia che il secondo clic
  // riapra il menu, sia che lo chiuda.
  it("premuto di nuovo a menu aperto, dichiara ancora ciò che si vede", async () => {
    mountVaultChip(lifetime);
    await openChipMenu();
    // Il menu ha già il suo ascolto sul documento: il secondo clic non lo
    // raggiunge, perché il chip lo ferma.
    vi.advanceTimersByTime(0);
    await openChipMenu();
    expect(chip().getAttribute("aria-expanded")).toBe(String(menu() !== null));
  });
});

describe("il chip smontato", () => {
  it("non apre più niente e non segue più il nome", async () => {
    state.vaultRoot = "/home/io/Appunti";
    mountVaultChip(lifetime);
    lifetime.close();

    await openChipMenu();
    expect(world.asked).toBe(0);
    expect(menu()).toBeNull();
    expect(chip().getAttribute("aria-expanded")).toBe("false");

    name().textContent = "Appunti";
    changeLanguage("en");
    await settled();
    expect(chip().hasAttribute("data-empty")).toBe(true);
    expect(chip().getAttribute("aria-label")).toBe("frame.vault_chip");
  });

  it("smontato mentre l'elenco è in viaggio, il menu non si apre", async () => {
    state.vaultRoot = "/home/io/Appunti";
    let arrive: (known: KnownVault[]) => void = () => {};
    world.knownVaults = () => new Promise<unknown[]>((resolve) => (arrive = resolve));
    mountVaultChip(lifetime);
    chip().click();
    await settled();
    expect(world.asked).toBe(1);

    lifetime.close();
    arrive([vault("/home/io/Lavoro")]);
    await settled();
    expect(menu()).toBeNull();
    expect(chip().getAttribute("aria-expanded")).toBe("false");
  });

  it("senza il chip o senza il suo nome non monta niente", async () => {
    name().remove();
    state.vaultRoot = "/home/io/Appunti";
    mountVaultChip(lifetime);
    expect(chip().hasAttribute("aria-label")).toBe(false);
    await openChipMenu();
    expect(world.asked).toBe(0);
    expect(world.languageListeners.size).toBe(0);
  });
});
