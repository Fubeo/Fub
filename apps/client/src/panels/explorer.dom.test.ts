// @vitest-environment happy-dom
//
// **Il cassetto delle note** sulla shell vera contro l'host finto: il conto
// di ogni cartella, «Tutte le note N» sopra l'albero e il bottone che ordina.
//
// I numeri vengono dal kernel e non da ciò che è disegnato: una cartella dice
// le sue voci dirette anche chiusa (`VaultFolder.entries`), e il totale è
// quello di tutto ciò che si vede, a ogni profondità. Nessuno dei due entra nel
// nome di una riga o di un titolo per chi ascolta più di quanto serva.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeHost } from "../host/fake";
import type { CommandSpec, SettingEntry } from "../host/contract";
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
const { t } = await import("../i18n/strings");
const rawHtml = (await import("../../index.html?raw")).default;

const BYTES = { bytes: new Uint8Array([0x7b, 0x7d]), mime: "application/octet-stream" };

/// Il vault di prova: quattro note e un'immagine, su tre cartelle.
const FILES: Record<string, string> = {
  "Benvenuto.md": "# Benvenuto\n",
  "Guida/Sintassi.md": "# Sintassi\n",
  "Guida/Tasti.md": "# Tasti\n",
  "Progetti/Banco.md": "# Banco\n",
  "Progetti/Archivio/Vecchio.md": "# Vecchio\n",
};
const RESOURCES = { "Guida/schema.png": BYTES };

async function settle(rounds = 6): Promise<void> {
  for (let i = 0; i < rounds; i += 1) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
}

async function quiet(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await settle();
}

const waitFor = waiter(3000);

interface Start {
  file?: Record<string, string>;
  resources?: Record<string, typeof BYTES>;
  settings?: SettingEntry[];
  commands?: CommandSpec[];
}

async function start(options: Start = {}): Promise<FakeHost> {
  vi.resetModules();
  const host: FakeHost = createFakeHost({
    file: options.file ?? FILES,
    resources: options.resources ?? RESOURCES,
    settings: options.settings ?? [],
    ...(options.commands ? { commands: options.commands } : {}),
  });
  box.host = host;
  const body = /<body[^>]*>([\s\S]*)<\/body>/.exec(rawHtml);
  if (!body) throw new Error("index.html non ha un body");
  document.body.innerHTML = body[1].replace(/<script[\s\S]*?<\/script>/g, "");
  const main = await import("../main");
  activeStop = await main.startup;
  await quiet();
  return host;
}

const row = (path: string) => document.querySelector<HTMLElement>(`#file-list li[data-path="${CSS.escape(path)}"] > .tree-row`);
const countOf = (path: string) => row(path)?.querySelector<HTMLElement>(":scope > .row-count") ?? null;
const allTitle = () => document.getElementById("files-title")!;
const allCount = () => document.getElementById("all-count")!;
/// Il nome accessibile di un `treeitem`: lo dà l'elemento che `aria-labelledby` indica.
const treeitemName = (path: string): string => {
  const li = document.querySelector<HTMLElement>(`#file-list li[data-path="${CSS.escape(path)}"]`)!;
  return document.getElementById(li.getAttribute("aria-labelledby")!)!.textContent ?? "";
};

beforeEach(() => {
  activeStop?.();
  activeStop = null;
  document.body.innerHTML = "";
  localStorage.clear();
});

afterEach(() => {
  activeStop?.();
  activeStop = null;
  document.querySelector(".context-menu")?.remove();
  vi.restoreAllMocks();
});

describe("i conti delle cartelle", () => {
  it("ogni cartella dice le sue voci dirette, fuori dal nome della riga", async () => {
    await start();
    // Guida: due note e un'immagine. Progetti: una nota e una cartella, che
    // non è una voce.
    expect(countOf("Guida")?.textContent).toBe("3");
    expect(countOf("Progetti")?.textContent).toBe("1");
    expect(countOf("Guida")!.getAttribute("aria-hidden")).toBe("true");
    expect(treeitemName("Guida")).toBe("Guida");
    // Il numero sta dopo il nome: un nome lungo si tronca lui, il numero resta.
    expect(countOf("Guida")!.previousElementSibling?.classList.contains("row-name")).toBe(true);
  });

  it("lo zero non si scrive: una cartella vuota non ha numero", async () => {
    const host = await start();
    await host.module.api.invokeCommand("folder.create", { path: "Vuota" });
    await waitFor("la cartella nuova nell'albero", () => row("Vuota") !== null);
    expect(countOf("Vuota")).toBeNull();
    // Una cartella con dentro soltanto un'altra cartella non ha voci dirette.
    await host.module.api.invokeCommand("folder.create", { path: "Solo cartelle/Dentro" });
    await waitFor("la cartella che ne contiene un'altra", () => row("Solo cartelle") !== null);
    expect(countOf("Solo cartelle")).toBeNull();
  });

  it("mille voci si scrivono come sono", async () => {
    const many = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`Molte/voce-${String(i).padStart(4, "0")}.bin`, BYTES]));
    await start({ resources: many });
    expect(countOf("Molte")?.textContent).toBe("1000");
    expect(allCount().textContent).toBe(String(1000 + Object.keys(FILES).length));
  });
});

describe("un documento col nome della sua cartella (UX-1809)", () => {
  it("la Base «Progetti» dentro la cartella «Progetti» si legge con l'estensione, la cartella no", async () => {
    await start({ file: { ...FILES, "Progetti/Progetti.base": "views:\n  - type: table\n    name: Tabella\n" } });
    row("Progetti")!.click();
    await waitFor("Progetti aperta", () => row("Progetti/Progetti.base") !== null);
    const base = row("Progetti/Progetti.base")!;
    expect(base.querySelector(".row-name")!.textContent, "il testo della riga").toBe("Progetti.base");
    expect(base.querySelector(".row-ext")!.textContent).toBe(".base");
    expect(treeitemName("Progetti/Progetti.base"), "il nome accessibile").toBe("Progetti.base");
    expect(treeitemName("Progetti"), "la cartella resta col suo nome").toBe("Progetti");
    // Una nota accanto, senza omonimi, resta col nome nudo.
    expect(treeitemName("Progetti/Banco.md")).toBe("Banco");
  });
});

describe("«Note» sopra l'albero", () => {
  it("dice il totale del vault, a ogni profondità, e il titolo lo legge con il numero", async () => {
    await start();
    expect(allTitle().hidden).toBe(false);
    expect(allTitle().getAttribute("role")).toBe("heading");
    expect(allTitle().textContent?.replace(/\s+/g, " ").trim()).toBe("Note 6");
    expect(allCount().hidden).toBe(false);
    // Sta subito sopra l'albero, dopo appuntate e tipi; la testa del pannello
    // ha gli spazi, «Filtra le note» e «Nuovo…».
    expect(allTitle().nextElementSibling?.id).toBe("file-list");
    expect([...document.querySelectorAll("#files-head button[id]")].map((b) => b.id)).toEqual(["explorer-filter-toggle", "new-note"]);
  });

  it("dentro uno spazio il totale è quello dello spazio", async () => {
    await start();
    const { setSpace } = await import("../state/organization");
    await setSpace("Progetti", true);
    await quiet();
    const chip = document.querySelector<HTMLButtonElement>('#space-strip .space-chip[aria-label="Progetti"]');
    expect(chip).not.toBeNull();
    chip!.click();
    await waitFor("lo spazio acceso", () => allCount().textContent === "2");
    // La striscia: un pozzetto con gli spazi, senza «+»; il nome si vede
    // soltanto sull'acceso, e per chi ascolta resta l'etichetta.
    const lit = document.querySelector<HTMLButtonElement>('#space-strip > .space-well > .space-chip[aria-label="Progetti"]');
    expect(lit).not.toBeNull();
    expect(lit!.getAttribute("aria-pressed")).toBe("true");
    expect(lit!.querySelector(".space-chip-name")!.getAttribute("aria-hidden")).toBe("true");
    expect(lit!.querySelector(".space-chip-name")!.textContent).toBe("Progetti");
    expect(document.querySelector("#space-strip .space-chip.add")).toBeNull();
  });

  it("il cursore degli spazi legge il layout solo quando si muove, e la prima volta al fotogramma", async () => {
    await start();
    const { setSpace } = await import("../state/organization");
    await setSpace("Progetti", true);
    await quiet();
    const { renderSpaceStrip } = await import("./explorer-spaces");
    const { state } = await import("../state/store");
    // Il cursore misura col layout: lo stile calcolato della pastiglia e del
    // bersaglio.
    const measured: Element[] = [];
    const real = window.getComputedStyle.bind(window);
    const spy = vi.spyOn(window, "getComputedStyle").mockImplementation((el: Element, pseudo?: string | null) => {
      if (el.closest(".space-well")) measured.push(el);
      return real(el, pseudo);
    });
    try {
      // Lo stesso spazio, la stessa striscia: niente da misurare.
      renderSpaceStrip();
      renderSpaceStrip();
      expect(measured).toEqual([]);
      // Un altro spazio acceso: la pastiglia ci va, e lo misura.
      state.activeSpace = "Progetti";
      renderSpaceStrip();
      expect(measured.length).toBeGreaterThan(0);
      measured.length = 0;
      // Una striscia nuova (un'icona cambiata) si posa al fotogramma dopo,
      // non mentre la pagina si sta ancora costruendo.
      state.meta.icons = { ...state.meta.icons, Progetti: "star" };
      renderSpaceStrip();
      expect(measured).toEqual([]);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      expect(measured.length).toBeGreaterThan(0);
    } finally {
      spy.mockRestore();
    }
  });

  it("col filtro aperto il titolo va con l'albero, e torna coi conti veri", async () => {
    await start();
    document.getElementById("explorer-filter-toggle")!.click();
    const input = document.querySelector<HTMLInputElement>(".explorer-filter input")!;
    input.value = "guida";
    input.dispatchEvent(new Event("input"));
    await waitFor("l'elenco filtrato", () => document.getElementById("file-list")!.hidden);
    expect(allTitle().hidden).toBe(true);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await waitFor("l'albero di nuovo", () => !document.getElementById("file-list")!.hidden);
    expect(allTitle().hidden).toBe(false);
    expect(allCount().textContent).toBe("6");
    expect(countOf("Guida")?.textContent).toBe("3");
  });

  it("un file nuovo scritto da fuori entra nell'albero e nel totale, senza riaprire (IMP-6501)", async () => {
    const host = await start();
    expect(allCount().textContent).toBe("6");
    // Il lotto del rilevatore, come lo consegna il ponte vero: il documento
    // nuovo e poi `index_updated` (fuori da un lotto non arriva `batch_ended`).
    host.writeFromOutside("Nuova fuori.md", "# Nuova fuori\n");
    host.emit({ type: "index_updated" });
    await waitFor("la riga nuova", () => row("Nuova fuori.md") !== null);
    expect(allCount().textContent).toBe("7");
    // Anche dentro una cartella aperta che ancora non c'era.
    host.writeFromOutside("Cartella fuori/Dentro.md", "# Dentro\n");
    host.emit({ type: "index_updated" });
    await waitFor("la cartella nuova", () => row("Cartella fuori") !== null);
    expect(allCount().textContent).toBe("8");
  });

  it("un vault senza note: il titolo c'è, il numero no", async () => {
    await start({ file: {}, resources: {} });
    await waitFor("l'albero vuoto", () => document.querySelector("#file-list .tree-empty") !== null);
    expect(allTitle().hidden).toBe(false);
    expect(allCount().hidden).toBe(true);
    expect(allCount().textContent).toBe("");
  });
});

describe("l'albero e ciò che gli sta attorno", () => {
  it("«Espandi tutto» non segna aperta una cartella vuota", async () => {
    const host = await start();
    await host.module.api.invokeCommand("folder.create", { path: "Vuota" });
    await waitFor("la cartella nuova nell'albero", () => row("Vuota") !== null);
    const { state } = await import("../state/store");
    const { expandAll } = await import("./explorer-spaces");
    await expandAll();
    await quiet();
    expect([...state.expanded].sort()).toEqual(["Guida", "Progetti", "Progetti/Archivio"]);
    // Segnata aperta da chi la porta in vista, resta una foglia senza elenco.
    state.expanded.add("Vuota");
    await host.module.api.invokeCommand("folder.create", { path: "Altra" });
    await waitFor("un ridisegno", () => row("Altra") !== null);
    expect(row("Vuota")!.closest("li")!.querySelector("ul")).toBeNull();
  });

  it("il segno di rilascio sul titolo resta passando sui suoi figli", async () => {
    await start();
    const title = allTitle();
    title.classList.add("drop-into");
    const leave = (to: Element) => {
      const event = new Event("dragleave", { bubbles: true });
      Object.defineProperty(event, "relatedTarget", { value: to });
      title.dispatchEvent(event);
    };
    leave(allCount());
    expect(title.classList.contains("drop-into")).toBe(true);
    leave(document.body);
    expect(title.classList.contains("drop-into")).toBe(false);
  });
});

describe("fra un vault e l'altro", () => {
  it("un clic su una cartella del vault di prima non la ricorda in quello nuovo", async () => {
    await start();
    const { enterVaultVisit, state } = await import("../state/store");
    enterVaultVisit("/altro");
    row("Guida")!.click();
    expect([...state.expanded]).toEqual([]);
    await quiet();
    // L'elenco del vault nuovo è arrivato: qui il clic conta.
    row("Guida")!.click();
    await quiet();
    expect([...state.expanded]).toEqual(["Guida"]);
  });

  it("una cartella del vault di prima non diventa uno spazio di quello nuovo", async () => {
    await start();
    const { enterVaultVisit, state } = await import("../state/store");
    const { addSpace } = await import("./explorer-spaces");
    enterVaultVisit("/altro");
    addSpace("Guida");
    await quiet();
    expect(state.meta.spaces).toEqual([]);
    expect(state.activeSpace).toBeNull();
    addSpace("Guida");
    await quiet();
    expect(state.meta.spaces).toEqual(["Guida"]);
  });

  it("uno spazio del vault di prima, tolto dal suo menu, non si toglie da quello nuovo", async () => {
    await start();
    const { emit, enterVaultVisit, state } = await import("../state/store");
    const { setSpace } = await import("../state/organization");
    await setSpace("Guida", true);
    emit("organization");
    await quiet();
    const chip = [...document.querySelectorAll<HTMLElement>(".space-chip")].find((one) => one.textContent?.includes("Guida"))!;
    chip.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 }));
    const remove = [...document.querySelectorAll<HTMLElement>('#context-menu [role="menuitem"]')]
      .find((entry) => entry.querySelector(".menu-label")?.textContent === t("explorer.not_a_space"))!;
    enterVaultVisit("/altro");
    remove.click();
    await quiet();
    expect(state.meta.spaces).toEqual(["Guida"]);
  });

  it("«Espandi tutto» sull'albero di prima non apre le cartelle di quello nuovo", async () => {
    await start();
    const { enterVaultVisit, state } = await import("../state/store");
    const { expandAll } = await import("./explorer-spaces");
    enterVaultVisit("/altro");
    await expandAll();
    expect([...state.expanded]).toEqual([]);
  });

  it("uno spazio non si toglie perché l'organizzazione non si è letta", async () => {
    const host = await start();
    const { emit, state } = await import("../state/store");
    const { loadOrganization, setSpace } = await import("../state/organization");
    await setSpace("Guida", true);
    state.activeSpace = "Guida";
    vi.spyOn(host.module.api, "queryIndex").mockImplementation(async () => { throw new Error("illeggibile"); });
    await loadOrganization();
    vi.restoreAllMocks();
    emit("documents");
    await quiet();
    expect(state.activeSpace).toBe("Guida");
  });
});

describe("i tasti del mouse sulle righe", () => {
  /// Un clic vero: la pressione col suo tasto, poi il `click`. WebKitGTK manda
  /// il `click` anche dopo il centrale, col `button` del sinistro.
  const press = (target: HTMLElement, button: number): void => {
    target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button }));
    target.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true, button }));
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, detail: 1 }));
  };
  const expanded = (path: string) =>
    document.querySelector(`#file-list li[data-path="${CSS.escape(path)}"]`)!.getAttribute("aria-expanded");

  it("il tasto centrale non apre né chiude una cartella; il sinistro sì (IMP-002)", async () => {
    await start();
    expect(expanded("Guida")).toBe("false");
    press(row("Guida")!.querySelector<HTMLElement>(".row-name")!, 1);
    await quiet();
    expect(expanded("Guida")).toBe("false");
    press(row("Guida")!.querySelector<HTMLElement>(".row-name")!, 0);
    await waitFor("la cartella aperta", () => expanded("Guida") === "true");
    // Dopo un centrale, Invio sulla riga (un clic senza tasti) la chiude ancora.
    press(row("Guida")!.querySelector<HTMLElement>(".row-name")!, 1);
    row("Guida")!.click();
    await waitFor("la cartella chiusa", () => expanded("Guida") === "false");
  });
});

describe("il contestuale di una voce dell'albero", () => {
  /// Un contestuale con le coordinate di un puntatore, su `target`.
  const contextOn = (target: Element): void => {
    const box = target.getBoundingClientRect();
    target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: box.left + 10, clientY: box.top + 5 }));
  };
  const item = (path: string) => document.querySelector<HTMLElement>(`#file-list li[data-path="${CSS.escape(path)}"]`)!;
  const labels = (): string[] =>
    [...document.querySelectorAll<HTMLElement>('#context-menu [role="menuitem"]')].map((entry) => entry.querySelector(".menu-label")?.textContent ?? "");
  const choose = (label: string): void =>
    [...document.querySelectorAll<HTMLElement>('#context-menu [role="menuitem"]')].find((entry) => entry.querySelector(".menu-label")?.textContent === label)!.click();
  /// La cartella di ogni `note.create` chiesto al kernel.
  const createdIn = (host: FakeHost): unknown[] =>
    host.calls.filter((call) => call.gate === "invokeCommand" && call.args[0] === "note.create")
      .map((call) => (call.args[1] as Record<string, string> | undefined)?.folder);

  // Il contestuale che arriva sul `treeitem` e non sulla sua riga (il tasto
  // Menu della tastiera lo manda alla voce a fuoco, un clic sul margine della
  // voce pure) è quello della voce, non quello della radice (IMP-144).
  it("sulla voce di una cartella apre il menu della cartella, e «Nuova nota qui» nasce lì", async () => {
    const host = await start();
    contextOn(item("Guida"));
    await quiet();
    expect(labels()).toContain("Nuova nota qui");
    expect(labels()).not.toContain("Comprimi tutto");
    choose("Nuova nota qui");
    await waitFor("la nota nuova si chiede", () => createdIn(host).length === 1);
    expect(createdIn(host)).toEqual(["Guida"]);
  });

  // UX-1803: tutto da tastiera. Shift+F10 sulla cartella a fuoco apre il suo
  // menu col fuoco sulla prima voce, «Nuova nota qui», e Invio (il pulsante
  // a fuoco) la sceglie.
  it("da tastiera: Shift+F10 sulla cartella mette a fuoco «Nuova nota qui»", async () => {
    const host = await start();
    const folder = item("Guida");
    folder.focus();
    folder.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true }));
    await quiet();
    const focused = document.activeElement as HTMLElement | null;
    expect(focused?.closest("#context-menu")).not.toBeNull();
    expect(focused?.querySelector(".menu-label")?.textContent).toBe("Nuova nota qui");
    // È un <button> vero: Invio lo attiva nel browser, che happy-dom non imita.
    expect(focused?.tagName).toBe("BUTTON");
    focused!.click();
    await waitFor("la nota nuova si chiede", () => createdIn(host).length === 1);
    expect(createdIn(host)).toEqual(["Guida"]);
  });

  it("sulla riga di una cartella, come col puntatore, la nota nasce nella cartella", async () => {
    const host = await start();
    contextOn(row("Progetti")!.querySelector(".row-name")!);
    await quiet();
    choose("Nuova nota qui");
    await waitFor("la nota nuova si chiede", () => createdIn(host).length === 1);
    expect(createdIn(host)).toEqual(["Progetti"]);
  });

  it("sulla voce di una nota apre il menu della nota, con «Sposta in…»", async () => {
    await start();
    contextOn(item("Benvenuto.md"));
    await quiet();
    expect(labels()).toContain("Sposta in…");
    expect(labels()).toContain("Rinomina");
    expect(labels()).not.toContain("Comprimi tutto");
  });

  /// Le etichette del sottomenu «Organizza» del menu già aperto.
  const organize = async (): Promise<string[]> => {
    choose("Organizza");
    await quiet();
    return [...document.querySelectorAll<HTMLElement>(".context-submenu [role=\"menuitem\"]")]
      .map((entry) => entry.querySelector(".menu-label")?.textContent ?? "");
  };

  // Una voce che sul telefono non può fare niente non si offre: la finestra
  // in più e il file manager ci sono solo sul desktop.
  it("sul desktop la nota offre la finestra nuova e la cartella del sistema", async () => {
    await start();
    contextOn(item("Benvenuto.md"));
    await quiet();
    expect(labels()).toContain("Apri in una nuova finestra");
    expect(await organize()).toContain("Mostra nella cartella del sistema");
  });

  it("sul telefono la nota non offre né la finestra nuova né la cartella del sistema", async () => {
    await start();
    const { activeShell, declareShell } = await import("../platform/capabilities");
    const { MOBILE_SHELL } = await import("../shells/mobile");
    const desktop = activeShell();
    declareShell(MOBILE_SHELL);
    try {
      contextOn(item("Benvenuto.md"));
      await quiet();
      expect(labels()).toContain("Apri accanto");
      expect(labels()).not.toContain("Apri in una nuova finestra");
      const inside = await organize();
      expect(inside).toContain("Apri con un'altra app");
      expect(inside).not.toContain("Mostra nella cartella del sistema");
    } finally {
      declareShell(desktop);
    }
  });

  it("sul telefono la cartella non offre la cartella del sistema", async () => {
    await start();
    const { activeShell, declareShell } = await import("../platform/capabilities");
    const { MOBILE_SHELL } = await import("../shells/mobile");
    const desktop = activeShell();
    declareShell(MOBILE_SHELL);
    try {
      contextOn(item("Guida"));
      await quiet();
      const inside = await organize();
      expect(inside).toContain("Copia il percorso");
      expect(inside).not.toContain("Mostra nella cartella del sistema");
    } finally {
      declareShell(desktop);
    }
  });

  it("sotto l'ultima voce resta il menu della radice", async () => {
    await start();
    document.getElementById("file-list")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
    await quiet();
    expect(labels()).toContain("Comprimi tutto");
    expect(labels()).not.toContain("Nuova nota qui");
  });
});

describe("le appuntate", () => {
  it("una nota appuntata dal menu compare subito fra le appuntate (IMP-009)", async () => {
    await start();
    const pinnedList = document.getElementById("pinned-list")!;
    expect(pinnedList.hidden).toBe(true);
    const { setPinned } = await import("../state/organization");
    await setPinned("Benvenuto.md", true);
    await waitFor("l'appuntata nella lista", () => pinnedList.querySelector('.tree-row[data-path="Benvenuto.md"]') !== null);
    expect(pinnedList.hidden).toBe(false);
    expect(document.getElementById("pinned-title")!.hidden).toBe(false);
  });

  it("una nota appuntata e rinominata resta fra le appuntate, col nome nuovo", async () => {
    await start();
    const pinnedRow = (path: string) =>
      document.querySelector<HTMLElement>(`#pinned-list .tree-row[data-path="${CSS.escape(path)}"]`);
    const { setPinned } = await import("../state/organization");
    const { renameNote } = await import("../state/vault");
    await setPinned("Benvenuto.md", true);
    await waitFor("l'appuntata nella lista", () => pinnedRow("Benvenuto.md") !== null);

    await renameNote("Benvenuto.md", "Ingresso.md");

    await waitFor("l'appuntata col nome nuovo", () => pinnedRow("Ingresso.md") !== null);
    expect(pinnedRow("Benvenuto.md")).toBeNull();
    expect(document.getElementById("pinned-list")!.hidden).toBe(false);
  });
});

describe("le azioni del titolo", () => {
  it("«nuovo» è una figura col suo nome, che apre un menu", async () => {
    await start();
    const button = document.getElementById("new-note")!;
    expect(button.classList.contains("icon-button")).toBe(true);
    expect(button.querySelector("svg")).not.toBeNull();
    // Il menu si chiama «Nuovo», e dentro la nota è «Nota»: il «+» non dice
    // «file», che nessun'altra porta dice (UX-007).
    expect(button.getAttribute("aria-label")).toBe("Nuovo…");
    expect(button.getAttribute("aria-haspopup")).toBe("menu");
    expect(button.textContent?.trim()).toBe("");
  });

  it("il «+» apre «Nuovo» sotto di sé dalla tastiera, col fuoco sulla Nota, ed Esc torna al «+»", async () => {
    await start();
    const button = document.getElementById("new-note") as HTMLButtonElement;
    const items = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('#context-menu [role="menuitem"]')];
    // Invio e Spazio su un pulsante sono un clic senza puntatore (detail 0).
    button.focus();
    button.click();
    expect(button.getAttribute("aria-expanded")).toBe("true");
    const menu = document.getElementById("context-menu")!;
    expect(menu.getAttribute("aria-label")).toBe("Nuovo");
    const names = items().map((item) => item.querySelector(".menu-label")?.textContent ?? item.textContent);
    expect(names[0]).toBe("Nota");
    expect(names[names.length - 1]).toBe("Cartella");
    expect(items()[0]!.getAttribute("aria-keyshortcuts")).not.toBeNull();
    expect(document.activeElement).toBe(items()[0]);
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await quiet();
    expect(document.getElementById("context-menu")).toBeNull();
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(button);
  });

  it("«Cartella» del «+» apre il campo del nome in cima all'albero", async () => {
    await start();
    document.getElementById("new-note")!.click();
    const folder = [...document.querySelectorAll<HTMLElement>('#context-menu [role="menuitem"]')].find((item) => item.textContent?.includes("Cartella"))!;
    folder.click();
    await quiet();
    expect(document.getElementById("context-menu")).toBeNull();
    const field = document.querySelector<HTMLInputElement>("#file-list > input.new-folder");
    expect(field).not.toBeNull();
    expect(document.activeElement).toBe(field);
  });

  it("il «+» è un interruttore: il secondo clic chiude il menu e lo dice", async () => {
    await start();
    const button = document.getElementById("new-note") as HTMLButtonElement;
    button.click();
    expect(document.getElementById("context-menu")).not.toBeNull();
    expect(button.getAttribute("aria-expanded")).toBe("true");
    button.click();
    await quiet();
    expect(document.getElementById("context-menu")).toBeNull();
    expect(button.getAttribute("aria-expanded")).toBe("false");
    // E il terzo lo riapre.
    button.click();
    expect(document.getElementById("context-menu")).not.toBeNull();
    expect(button.getAttribute("aria-expanded")).toBe("true");
  });

  it("anche «Ordina» è un interruttore", async () => {
    await start();
    const sort = document.getElementById("explorer-sort") as HTMLButtonElement;
    sort.click();
    expect(sort.getAttribute("aria-expanded")).toBe("true");
    sort.click();
    await quiet();
    expect(document.getElementById("context-menu")).toBeNull();
    expect(sort.getAttribute("aria-expanded")).toBe("false");
  });

  it("«Nota» del «+» nasce dove nasce Ctrl+N: con «./» accanto alla nota aperta, anche dentro uno spazio", async () => {
    const host = await start({
      settings: [{
        spec: {
          key: "files.new-note-folder",
          label: "Cartella delle nuove note",
          description: "",
          group: "",
          scope: "vault",
          kind: { kind: "text", default: "" },
          program_writable: false,
        },
        value: "./",
        source: "vault",
      } as SettingEntry],
    });
    const { state } = await import("../state/store");
    const { openDocument } = await import("../state/document-controller");
    const registry = await import("../ui/commands");
    // Uno spazio vero: una cartella che non è fra gli spazi non resta attiva.
    state.meta.spaces = [...state.meta.spaces, "Progetti"];
    state.activeSpace = "Progetti";
    const opened = "Progetti/Archivio/Vecchio.md";

    /// Gli argomenti di ogni `note.create` chiesto al kernel.
    const creations = (): unknown[] =>
      host.calls.filter((call) => call.gate === "invokeCommand" && call.args[0] === "note.create").map((call) => call.args[1]);

    /// Apre la nota, fa partire `create` e restituisce la cartella chiesta al
    /// kernel per la nota nuova (il finto la crea sempre alla radice).
    async function bornFrom(create: () => void): Promise<unknown> {
      await openDocument(opened);
      await quiet();
      expect(state.currentDoc).toBe(opened);
      expect(state.activeSpace).toBe("Progetti");
      const before = creations().length;
      create();
      await waitFor("la nota nuova si chiede", () => creations().length > before);
      const all = creations();
      return (all[all.length - 1] as Record<string, string> | undefined)?.folder;
    }

    const byKeys = await bornFrom(() => void registry.allCommands().find((entry) => entry.id === "shell.note.new")!.run!());
    expect(byKeys).toBe("Progetti/Archivio");
    const byMenu = await bornFrom(() => {
      document.getElementById("new-note")!.click();
      [...document.querySelectorAll<HTMLElement>('#context-menu [role="menuitem"]')].find((item) => item.querySelector(".menu-label")?.textContent === "Nota")!.click();
    });
    expect(byMenu).toBe(byKeys);
  });

  it("«Nuovo ▸ Cartella» col pannello su Cerca e chiuso riporta l'albero e ci mette il campo", async () => {
    await start();
    const { showPanel } = await import("./sidebar");
    const panels = await import("../ui/side-panels");
    showPanel("search");
    if (panels.sidePanelVisible("sidebar")) panels.toggleSidePanel("sidebar");
    expect(panels.sidePanelVisible("sidebar")).toBe(false);
    expect(document.getElementById("files-panel")!.hidden).toBe(true);
    const registry = await import("../ui/commands");
    // È la voce del menu File: lo stesso elenco, senza cartella scelta.
    registry.newEntries().find((entry) => entry.kind === "folder")!.run();
    await quiet();
    expect(panels.sidePanelVisible("sidebar")).toBe(true);
    expect(document.getElementById("files-panel")!.hidden).toBe(false);
    const field = document.querySelector<HTMLInputElement>("#file-list > input.new-folder");
    expect(field).not.toBeNull();
    expect(document.activeElement).toBe(field);
  });

  it("«ordina» apre le stesse scelte del contestuale e cambia l'ordine dell'albero", async () => {
    await start();
    const { state } = await import("../state/store");
    const sort = document.getElementById("explorer-sort")!;
    expect(sort.getAttribute("aria-haspopup")).toBe("menu");
    expect(sort.getAttribute("aria-label")).toBe("Ordina");
    expect(sort.querySelector("svg")).not.toBeNull();
    expect(state.explorerSort).toBe("manual");

    sort.click();
    expect(sort.getAttribute("aria-expanded")).toBe("true");
    const radios = [...document.querySelectorAll<HTMLElement>('.context-menu [role="menuitemradio"]')];
    expect(radios.map((r) => r.textContent?.replace("✓", "").trim())).toEqual([
      "Ordine a mano",
      "Nome (A–Z)",
      "Nome (Z–A)",
      expect.any(String),
      expect.any(String),
    ]);
    expect(radios[0]!.getAttribute("aria-checked")).toBe("true");

    radios[2]!.click();
    await quiet();
    expect(state.explorerSort).toBe("name-desc");
    expect(sort.getAttribute("aria-expanded")).toBe("false");
    // L'albero segue: le cartelle in ordine inverso.
    const top = [...document.querySelectorAll<HTMLElement>("#file-list > li[data-path]")].map((li) => li.dataset.path);
    expect(top.indexOf("Progetti")).toBeLessThan(top.indexOf("Guida"));

    // Il secondo clic sul pulsante chiude il menu che il primo ha aperto
    // (IMP-006), e lo stato dice ciò che si vede.
    sort.click();
    await quiet();
    expect(document.querySelectorAll('.context-menu [role="menuitemradio"]').length).toBe(5);
    expect(sort.getAttribute("aria-expanded")).toBe("true");
    sort.click();
    await quiet();
    expect(document.querySelectorAll('.context-menu [role="menuitemradio"]').length).toBe(0);
    expect(sort.getAttribute("aria-expanded")).toBe("false");
    sort.click();
    await quiet();
    expect(sort.getAttribute("aria-expanded")).toBe("true");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await quiet();

    // Il contestuale della radice ha le stesse voci, con la scelta nuova.
    document.getElementById("files-title")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
    await quiet();
    const submenu = [...document.querySelectorAll<HTMLElement>('.context-menu [role="menuitem"]')].find((b) => b.textContent?.includes("Ordina"));
    expect(submenu).toBeDefined();
  });
});

describe("«Sposta in…» con molte note scelte", () => {
  /// Le sessanta schede della tester (ne arrivavano 14, IMP-3804) alla radice,
  /// e la cartella che le aspetta.
  const NAMES = Array.from({ length: 60 }, (_, i) => `Cliente ${String(i + 1).padStart(2, "0")}.md`);
  const many = (): Record<string, string> => {
    const files: Record<string, string> = { "Clienti/Indice.md": "# Indice\n" };
    for (const name of NAMES) files[name] = `# ${name}\n`;
    return files;
  };
  const ctrlClick = (path: string): void => {
    row(path)!.querySelector<HTMLElement>(".row-name")!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ctrlKey: true, detail: 1 }),
    );
  };
  const picker = () => document.querySelector<HTMLInputElement>('.shell-dialog input[role="combobox"]');
  /// Gli avvisi detti finora, dal più vecchio.
  const notices = async (): Promise<string[]> => (await import("../ui/notify")).recentNotices().map((n) => n.text).reverse();

  async function moveAllInto(folder: string): Promise<void> {
    for (const name of NAMES) ctrlClick(name);
    await quiet();
    expect(document.querySelector(".tree-selection-count")!.textContent).toContain("60");
    document.querySelector<HTMLElement>(".tree-selection-move")!.click();
    await waitFor("il selettore della cartella", () => picker() !== null);
    picker()!.value = folder;
    picker()!.dispatchEvent(new Event("input"));
    picker()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  }

  /// Le invocazioni di un comando, con i loro argomenti.
  const invoked = (host: FakeHost, id: string) =>
    host.calls.filter((call) => call.gate === "invokeCommand" && call.args[0] === id).map((call) => call.args[1]);

  it("le sposta tutte con un comando solo, e alla fine lo dice una volta", async () => {
    const host = await start({ file: many(), resources: {} });
    await moveAllInto("Clienti");
    await waitFor("il racconto finale", () => document.body.textContent!.includes("60 note spostate in Clienti"), 15_000);
    expect(NAMES.filter((name) => !(`Clienti/${name}` in host.files()))).toEqual([]);
    expect(Object.keys(host.files()).filter((path) => !path.includes("/"))).toEqual([]);
    // Un lotto solo, non sessanta rinomine che si rincorrono.
    expect(invoked(host, "note.rename")).toEqual([]);
    expect(invoked(host, "note.move")).toEqual([{ docs: NAMES, folder: "Clienti" }]);
    const said = await notices();
    expect(said.filter((text) => text.startsWith("Sposto 60 note"))).toHaveLength(1);
    expect(said.filter((text) => text.includes("note spostate"))).toEqual(["60 note spostate in Clienti"]);
    await quiet();
    expect(document.querySelector<HTMLElement>(".tree-selection")!.hidden, "la scelta non resta sui percorsi vecchi").toBe(true);
  });

  it("una nota che non si sposta resta dov'è, intera, e si dice col suo nome", async () => {
    const files = many();
    // La destinazione di una è già occupata: quella non può arrivare.
    files["Clienti/Cliente 07.md"] = "# Un'altra scheda\n";
    const host = await start({ file: files, resources: {} });
    await moveAllInto("Clienti");
    await waitFor("il racconto finale", () => document.body.textContent!.includes("59 note su 60 spostate in Clienti"), 15_000);
    expect(host.files()["Cliente 07.md"]).toBe("# Cliente 07.md\n");
    expect(host.files()["Clienti/Cliente 07.md"]).toBe("# Un'altra scheda\n");
    expect(NAMES.filter((name) => name !== "Cliente 07.md" && !(`Clienti/${name}` in host.files()))).toEqual([]);
    // Un avviso solo, che dice quante, quale e perché.
    const said = await notices();
    expect(said.filter((text) => text.includes("spostate in Clienti"))).toEqual([
      "59 note su 60 spostate in Clienti. Restano dove sono: Cliente 07.md: esiste già qualcosa con lo stesso nome",
    ]);
  });
});

describe("la scelta dopo uno spostamento (IMP-1803)", () => {
  /// Il vault della tester: quattordici progetti alla radice, la cartella
  /// Progetti che ha già una nota, e una nota sola da archiviare.
  const PROJECTS = Array.from({ length: 14 }, (_, i) => `Progetto ${String(i + 1).padStart(2, "0")}.md`);
  const vault = (): Record<string, string> => {
    const files: Record<string, string> = { "Progetti/Magazzino ricambi 2025.md": "# Magazzino\n", "Home.md": "# Home\n" };
    for (const name of PROJECTS) files[name] = `# ${name}\n`;
    return files;
  };
  const clickRow = (path: string, init: MouseEventInit = {}): void => {
    row(path)!.querySelector<HTMLElement>(".row-name")!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, detail: 1, ...init }),
    );
  };
  const picker = () => document.querySelector<HTMLInputElement>('.shell-dialog input[role="combobox"]');
  const prompt = () => document.querySelector<HTMLInputElement>('.shell-dialog input[type="text"]');
  const count = () => document.querySelector<HTMLElement>(".tree-selection-count")!;
  const bar = () => document.querySelector<HTMLElement>(".tree-selection")!;

  async function moveVia(folder: string): Promise<void> {
    document.querySelector<HTMLElement>(".tree-selection-move")!.click();
    await waitFor("il selettore della cartella", () => picker() !== null);
    picker()!.value = folder;
    picker()!.dispatchEvent(new Event("input"));
    picker()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  }

  async function groupVia(name: string, where = "Nuova cartella in Progetti"): Promise<void> {
    document.querySelector<HTMLElement>(".tree-selection-group")!.click();
    await waitFor("il nome della cartella nuova", () => prompt() !== null);
    expect(prompt()!.closest("label")!.textContent, "il dialogo dice dove nasce la cartella").toBe(where);
    prompt()!.value = name;
    prompt()!.form!.requestSubmit();
  }

  /// Ciò che la tester ha fatto: clic sulla nota (la apre), Ctrl-clic (la sceglie).
  async function pickAlone(path: string): Promise<void> {
    await waitFor(`la riga di ${path}`, () => row(path) !== null);
    clickRow(path);
    await quiet();
    clickRow(path, { ctrlKey: true });
    await quiet();
  }

  it("il primo clic sceglie la nota che apre: Ctrl-clic su un'altra ne sceglie due (UX-1807)", async () => {
    const host = await start({ file: vault(), resources: {} });
    const [first, second] = PROJECTS as [string, string];
    clickRow(first);
    await waitFor("la nota aperta", () => row(first)!.closest("li")!.getAttribute("aria-selected") === "true");
    expect(bar().hidden, "aprire una nota non mostra la barra").toBe(true);
    clickRow(second, { ctrlKey: true });
    await quiet();
    expect(bar().hidden).toBe(false);
    expect(count().textContent).toBe("2 scelte");
    await moveVia("Progetti");
    await waitFor("le due note in Progetti", () => `Progetti/${first}` in host.files() && `Progetti/${second}` in host.files());
  });

  it("dopo «Sposta in…» la cartella nuova nasce accanto alla nota scelta e prende solo lei", async () => {
    const host = await start({ file: vault(), resources: {} });
    for (const name of PROJECTS) clickRow(name, { ctrlKey: true });
    await quiet();
    expect(count().textContent).toBe("14 scelte");
    await moveVia("Progetti");
    await waitFor("il racconto finale", () => document.body.textContent!.includes("14 note spostate in Progetti"), 15_000);
    await quiet();
    expect(bar().hidden, "le note spostate non restano scelte").toBe(true);

    await pickAlone("Progetti/Magazzino ricambi 2025.md");
    expect(count().textContent).toBe("1 scelte");
    await groupVia("Archivio");
    await waitFor("la nota nella cartella nuova", () => "Progetti/Archivio/Magazzino ricambi 2025.md" in host.files());
    await quiet();
    const files = host.files();
    expect(Object.keys(files).filter((path) => path.startsWith("Progetti/Archivio/"))).toEqual(["Progetti/Archivio/Magazzino ricambi 2025.md"]);
    expect(PROJECTS.filter((name) => !(`Progetti/${name}` in files)), "i progetti restano dove li ha messi il primo spostamento").toEqual([]);
  });

  it("uno spostamento lento non cancella la scelta fatta mentre va, e non la mescola con la sua", async () => {
    const host = await start({ file: vault(), resources: {} });
    // Progetti aperta: la nota da archiviare si vede mentre i progetti viaggiano.
    clickRow("Progetti");
    await quiet();
    for (const name of PROJECTS) clickRow(name, { ctrlKey: true });
    await quiet();
    const release = host.throttle("invokeCommand");
    await moveVia("Progetti");
    await waitFor("lo spostamento è partito", () => host.atGate("invokeCommand").length > 0);
    await quiet();
    // Il comando ha preso le sue note: la barra non le offre a un secondo gesto.
    expect(bar().hidden, "le note in viaggio non restano nella scelta").toBe(true);

    await pickAlone("Progetti/Magazzino ricambi 2025.md");
    expect(count().textContent).toBe("1 scelte");
    release();
    await waitFor("il racconto finale", () => document.body.textContent!.includes("14 note spostate in Progetti"), 15_000);
    await quiet();
    expect(bar().hidden, "la scelta nuova sopravvive alla fine del primo spostamento").toBe(false);
    expect(count().textContent).toBe("1 scelte");

    await groupVia("Archivio");
    await waitFor("la nota nella cartella nuova", () => "Progetti/Archivio/Magazzino ricambi 2025.md" in host.files());
    await quiet();
    const files = host.files();
    expect(Object.keys(files).filter((path) => path.startsWith("Progetti/Archivio/"))).toEqual(["Progetti/Archivio/Magazzino ricambi 2025.md"]);
    expect(PROJECTS.filter((name) => !(`Progetti/${name}` in files))).toEqual([]);
  });

  it("la scelta non tiene percorsi spariti: spostata, rinominata o cestinata, una nota ne esce subito", async () => {
    const host = await start({ file: vault(), resources: {} });
    const [moved, renamed, trashed, kept] = PROJECTS as [string, string, string, string];
    for (const name of [moved, renamed, trashed, kept]) clickRow(name, { ctrlKey: true });
    await quiet();
    expect(count().textContent).toBe("4 scelte");

    // Spostata e rinominata da un altro programma: la scelta lo sa quando il
    // kernel lo dice, prima che l'albero si ridisegni.
    host.renameFromOutside(moved, `Progetti/${moved}`);
    expect(count().textContent, "spostata").toBe("3 scelte");
    host.renameFromOutside(renamed, "Nome nuovo.md");
    expect(count().textContent, "rinominata").toBe("2 scelte");
    await quiet();

    // Cestinata con Canc dalla sua riga: il gesto di una nota sola.
    const li = document.querySelector<HTMLElement>(`#file-list li[data-path="${CSS.escape(trashed)}"]`)!;
    li.focus();
    li.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
    await waitFor("la nota nel cestino", () => !(trashed in host.files()));
    await quiet();

    expect(count().textContent).toBe("1 scelte");
    // Ciò che resta nella scelta esiste: «Sposta in…» porta solo quella.
    await moveVia("Progetti");
    await waitFor("la nota rimasta scelta in Progetti", () => `Progetti/${kept}` in host.files());
    await quiet();
    const files = host.files();
    expect(files["Nome nuovo.md"], "la rinominata resta dov'è").toBeDefined();
    expect(files[`Progetti/${moved}`]).toBeDefined();
    expect(Object.keys(files).filter((path) => path.startsWith("Progetti/Progetti/")), "niente si sposta due volte").toEqual([]);
  });
});

describe("F2 mette il nome dove lo mette il titolo (IMP-2800)", () => {
  /// Rinomina con F2 la voce `path` (dentro una cartella aperta) in `typed`.
  const renameWithF2 = async (path: string, typed: string): Promise<void> => {
    const li = document.querySelector<HTMLElement>(`#file-list li[data-path="${CSS.escape(path)}"]`)!;
    li.focus();
    li.dispatchEvent(new KeyboardEvent("keydown", { key: "F2", bubbles: true, cancelable: true }));
    const input = row(path)!.querySelector<HTMLInputElement>("input")!;
    input.value = typed;
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  };
  const open = async (folder: string): Promise<void> => {
    row(folder)!.click();
    await waitFor(`${folder} aperta`, () => row(`${folder}/Sintassi.md`) !== null || row(`${folder}/Banco.md`) !== null);
  };

  it("la cartella scritta in testa è quella di partenza, non una dentro", async () => {
    const host = await start();
    await open("Guida");
    await renameWithF2("Guida/Sintassi.md", "Guida/Regole");
    await waitFor("la nota rinominata in Guida", () => "Guida/Regole.md" in host.files());
    expect(Object.keys(host.files()).filter((path) => path.startsWith("Guida/Guida/"))).toEqual([]);
  });

  it("il campo mostra l'estensione fissa, e scriverla non la raddoppia (UX-3804)", async () => {
    const host = await start();
    await open("Guida");
    const li = document.querySelector<HTMLElement>('#file-list li[data-path="Guida/Sintassi.md"]')!;
    li.focus();
    li.dispatchEvent(new KeyboardEvent("keydown", { key: "F2", bubbles: true, cancelable: true }));
    const input = row("Guida/Sintassi.md")!.querySelector<HTMLInputElement>("input")!;
    expect(input.value, "il campo ha il nome senza estensione").toBe("Sintassi");
    const suffix = input.nextElementSibling as HTMLElement;
    expect(suffix.className).toBe("tree-rename-ext");
    expect(suffix.textContent).toBe(".md");
    expect(input.getAttribute("aria-describedby")).toBe(suffix.id);
    input.value = "Regole.MD";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await waitFor("la nota rinominata in Guida", () => "Guida/Regole.md" in host.files());
    expect(Object.keys(host.files()).filter((path) => path.includes(".md.") || path.endsWith(".MD"))).toEqual([]);
  });

  it("dopo la rinomina il suggerimento della riga dice il percorso nuovo", async () => {
    const host = await start();
    await open("Guida");
    const tip = () => document.getElementById("fub-tooltip");
    const hover = async (target: HTMLElement, at: number) => {
      target.dispatchEvent(new MouseEvent("mouseenter", { clientX: at, clientY: at }));
      await new Promise((r) => setTimeout(r, 600));
    };
    // Il puntatore sulla riga mostra il percorso di prima, e ci resta durante la rinomina.
    await hover(row("Guida/Sintassi.md")!, 5);
    expect(tip()?.hidden, "il suggerimento di prima si vede").toBe(false);
    expect(tip()?.textContent).toBe("Guida/Sintassi.md");
    await renameWithF2("Guida/Sintassi.md", "Regole");
    await waitFor("la nota rinominata in Guida", () => "Guida/Regole.md" in host.files());
    await waitFor("la riga nuova", () => row("Guida/Regole.md") !== null);
    await quiet();
    // La riga vecchia non c'è più: il suo suggerimento non resta a dire un percorso sparito.
    expect(tip()?.hidden ?? true, "nessun suggerimento del percorso vecchio").toBe(true);
    await hover(row("Guida/Regole.md")!, 9);
    expect(tip()?.hidden).toBe(false);
    expect(tip()?.textContent).toBe("Guida/Regole.md");
  });

  it("uno «/» in testa parte dalla radice", async () => {
    const host = await start();
    await open("Progetti");
    await renameWithF2("Progetti/Banco.md", "/Banco radice");
    await waitFor("la nota alla radice", () => "Banco radice.md" in host.files());
  });
});

describe("Invio durante la composizione (IME) non conferma i campi dell'albero", () => {
  const enter = (field: HTMLElement, init: KeyboardEventInit = {}) =>
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...init }));

  it("la cartella nuova aspetta la fine della composizione", async () => {
    const host = await start();
    const registry = await import("../ui/commands");
    registry.newEntries().find((entry) => entry.kind === "folder")!.run();
    await quiet();
    const field = document.querySelector<HTMLInputElement>("#file-list > input.new-folder")!;
    field.value = "日本";
    enter(field, { isComposing: true });
    // WebKit chiude la composizione prima del keydown di Invio, che arriva col
    // codice 229 e `isComposing` falso.
    enter(field, { keyCode: 229 });
    await quiet();
    expect(field.isConnected).toBe(true);
    expect(field.disabled).toBe(false);
    expect(Object.keys(host.files()).some((path) => path.startsWith("日本"))).toBe(false);

    enter(field);
    await waitFor("il campo chiuso dopo l'Invio vero", () => !field.isConnected);
  });

  it("la rinomina in posto aspetta la fine della composizione", async () => {
    const host = await start();
    const li = document.querySelector<HTMLElement>('#file-list li[data-path="Benvenuto.md"]')!;
    li.focus();
    li.dispatchEvent(new KeyboardEvent("keydown", { key: "F2", bubbles: true, cancelable: true }));
    const input = row("Benvenuto.md")!.querySelector<HTMLInputElement>("input")!;
    expect(input).not.toBeNull();
    input.value = "日本語";
    enter(input, { isComposing: true });
    enter(input, { keyCode: 229 });
    await quiet();
    expect(input.isConnected).toBe(true);
    expect(input.disabled).toBe(false);
    expect("Benvenuto.md" in host.files()).toBe(true);

    enter(input);
    await waitFor("la nota rinominata", () => "日本語.md" in host.files());
  });
});

describe("dove nasce un file nuovo: la cartella scelta nell'albero", () => {
  /// Gli argomenti dei comandi `id` chiesti al kernel.
  const asked = (host: FakeHost, id: string): Record<string, string>[] =>
    host.calls
      .filter((call) => call.gate === "invokeCommand" && call.args[0] === id)
      .map((call) => (call.args[1] ?? {}) as Record<string, string>);
  const pick = (label: string) =>
    [...document.querySelectorAll<HTMLElement>('#context-menu [role="menuitem"]')].find((item) => item.querySelector(".menu-label")?.textContent === label)!;
  const li = (path: string) => document.querySelector<HTMLElement>(`#file-list li[data-path="${CSS.escape(path)}"]`)!;
  const confirmField = (name: string): void => {
    const field = document.querySelector<HTMLInputElement>("#file-list input.new-folder")!;
    field.value = name;
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  };

  it("«Nota» e «Cartella» del «+» nascono nella cartella cliccata, e Ctrl+N anche", async () => {
    const host = await start();
    row("Progetti")!.click();
    await quiet();
    expect(li("Progetti").hasAttribute("data-chosen")).toBe(true);

    document.getElementById("new-note")!.click();
    pick("Nota").click();
    await waitFor("la nota nuova si chiede", () => asked(host, "note.create").length === 1);
    expect(asked(host, "note.create")[0]!.folder).toBe("Progetti");
    // La nota appena nata si apre: la scelta cade, e il prossimo file non
    // nasce più nella cartella di prima senza che si veda.
    await quiet();
    expect(document.querySelector("#file-list li[data-chosen]")).toBeNull();

    row("Progetti")!.click();
    await quiet();
    const registry = await import("../ui/commands");
    void registry.allCommands().find((entry) => entry.id === "shell.note.new")!.run!();
    await waitFor("la nota di Ctrl+N si chiede", () => asked(host, "note.create").length === 2);
    expect(asked(host, "note.create")[1]!.folder).toBe("Progetti");

    row("Progetti")!.click();
    await quiet();
    document.getElementById("new-note")!.click();
    pick("Cartella").click();
    await quiet();
    // Il campo del nome sta sotto la riga della cartella, non in cima.
    expect(document.querySelector("#file-list input.new-folder")!.previousElementSibling).toBe(row("Progetti"));
    confirmField("Nuova");
    await waitFor("la cartella nata in Progetti", () =>
      asked(host, "folder.create").some((args) => args.path === "Progetti/Nuova"));
  });

  it("aprire una nota toglie la scelta; aprire la pagina della cartella no", async () => {
    const host = await start({ file: { ...FILES, "Guida/_index.md": "# Guida\n" } });
    const { state } = await import("../state/store");
    row("Guida")!.click();
    await waitFor("la pagina della cartella aperta", () => state.currentDoc === "Guida/_index.md");
    await quiet();
    expect(li("Guida").hasAttribute("data-chosen")).toBe(true);

    row("Benvenuto.md")!.click();
    await waitFor("la nota aperta", () => state.currentDoc === "Benvenuto.md");
    await quiet();
    expect(document.querySelector("#file-list li[data-chosen]")).toBeNull();
    document.getElementById("new-note")!.click();
    pick("Nota").click();
    await waitFor("la nota nuova si chiede", () => asked(host, "note.create").length === 1);
    expect(asked(host, "note.create")[0]!.folder).not.toBe("Guida");
  });

  /// Le forme dei due comandi come le dichiarano il kernel (`folder_create_spec`
  /// di `fub-host`) e le funzioni del core (`note.create` di `fub-features`).
  const text = (name: string, required = false) => ({ name, title: name, description: "", kind: { kind: "text" as const }, required });
  const KERNEL: CommandSpec[] = [
    {
      id: "folder.create", title: "Nuova cartella", description: "", keybinding: null, params: [text("path", true)],
      scope: { writes: true, reach: "vault", reversible: true }, surfaces: [],
    },
    {
      id: "note.create", title: "Nuova nota", description: "", keybinding: null,
      params: [text("name"), text("properties"), text("folder")],
      scope: { writes: true, reach: "document", reversible: true }, surfaces: [],
    },
  ];
  const submitOf = (): string =>
    document.querySelector<HTMLButtonElement>("#command-palette form button[type=submit], #command-palette form button.primary")?.textContent ?? "";

  it("«Nuova cartella» della palette è il campo dell'albero, senza anteprima; «Nuova nota» parte in un passo", async () => {
    const host = await start({ commands: KERNEL });
    const registry = await import("../ui/commands");
    const { startCommand, closeCommandPalette } = await import("../ui/palette");
    const paletteHost = { notify: () => {} } as never;
    const entryOf = (id: string) => registry.allCommands().find((each) => each.id === id)!;

    // «Nuova nota»: il modulo della palette, con «Esegui» e non «Anteprima…».
    startCommand(entryOf("note.create"), paletteHost);
    await quiet();
    expect(document.querySelector("#command-palette form")).not.toBeNull();
    expect(submitOf()).not.toMatch(/Anteprima/);
    closeCommandPalette();
    await quiet();

    row("Progetti")!.click();
    await quiet();
    startCommand(entryOf("folder.create"), paletteHost);
    await quiet();
    // Nessun modulo della palette e nessun «Anteprima…»: il nome si scrive
    // dove la cartella nascerà, e Invio la crea.
    expect(document.querySelector("#command-palette form")).toBeNull();
    expect([...document.querySelectorAll("#command-palette button")].some((button) => button.textContent?.includes("Anteprima"))).toBe(false);
    const field = document.querySelector<HTMLInputElement>("#file-list input.new-folder")!;
    expect(document.activeElement).toBe(field);
    expect(field.previousElementSibling).toBe(row("Progetti"));
    confirmField("Bozze");
    await waitFor("la cartella creata in un passo", () =>
      asked(host, "folder.create").some((args) => args.path === "Progetti/Bozze"));
  });
});

describe("la pagina di una cartella si chiama come la cartella, mai «_index»", () => {
  it("linguetta, briciole e albero dicono il nome della cartella", async () => {
    await start({ file: { ...FILES, "Progetti/_index.md": "# Progetti\n", "Ricordi/Progetti/_index.md": "# Vecchi\n" } });
    const { openDocument } = await import("./document");
    const tabOf = (doc: string) => [...document.querySelectorAll<HTMLElement>(".pane .tab")].find((tab) => tab.dataset.key?.includes(`"${doc}"`))!;
    const crumbs = () =>
      (document.querySelector<HTMLElement>(".pane .pane-toolbar > .muted") ??
        document.querySelector<HTMLElement>("footer.pane-status .crumbs") ??
        document.querySelector<HTMLElement>(".pane .pane-head .ph-doc"))!;
    const folders = () => [...crumbs().querySelectorAll<HTMLElement>("[data-folder]")].map((f) => f.dataset.folder);
    await openDocument("Progetti/_index.md");
    await quiet();
    expect(tabOf("Progetti/_index.md").getAttribute("aria-label")).toBe("Progetti");
    expect(tabOf("Progetti/_index.md").querySelector(".tab-name")!.textContent).toBe("Progetti");
    // Sul computer il titolo sta in `.pane-head .ph-name` (senza briciole `.crumb-name`).
    if (crumbs().querySelector(".crumb-name")) {
      expect(folders()).toEqual([""]);
      expect(crumbs().lastElementChild!.className).toBe("crumb-name");
      expect(crumbs().lastElementChild!.textContent).toBe("Progetti");
    } else {
      expect(document.querySelector(".pane .pane-head .ph-name")?.textContent).toBe("Progetti");
    }
    expect(treeitemName("Progetti")).toBe("Progetti");
    // Due cartelle omonime: la linguetta dice la cartella che contiene la
    // pagina, non quella che la pagina è.
    await openDocument("Ricordi/Progetti/_index.md");
    await quiet();
    expect(tabOf("Ricordi/Progetti/_index.md").getAttribute("aria-label")).toBe("Progetti · Ricordi");
    expect(tabOf("Progetti/_index.md").getAttribute("aria-label")).toBe("Progetti · /");
    if (crumbs().querySelector(".crumb-name")) {
      expect(folders()).toEqual(["", "Ricordi"]);
      expect(crumbs().lastElementChild!.textContent).toBe("Progetti");
    } else {
      expect(document.querySelector(".pane .pane-head .ph-name")?.textContent).toBe("Progetti");
    }
    expect(document.querySelector(".pane")!.textContent).not.toContain("_index");
  });
});

describe("la riga cliccata si accende al clic", () => {
  it("la nota scelta è segnata mentre il suo testo arriva ancora", async () => {
    await start({ file: { "Uno.md": "# Uno\n", "Due.md": "# Due\n" }, resources: {} });
    const { openDocument } = await import("../state/document-controller");
    const { markedDoc, state } = await import("../state/store");
    await openDocument("Uno.md");
    await quiet();
    await waitFor("la riga di Due", () => row("Due.md") !== null);
    // Senza attese: tutto quello che segue avviene nello stesso giro del
    // gesto, prima di qualunque lettura del testo.
    const opening = openDocument("Due.md", { gesture: true });
    expect(state.currentDoc, "il testo non è ancora arrivato").toBe("Uno.md");
    expect(markedDoc()).toBe("Due.md");
    expect(row("Due.md")!.closest("li")!.getAttribute("aria-selected"), "la riga si accende subito").toBe("true");
    expect(row("Uno.md")!.closest("li")!.getAttribute("aria-selected"), "e la vecchia si spegne").toBeNull();
    await opening;
    await quiet();
    expect(state.currentDoc).toBe("Due.md");
    expect(markedDoc()).toBe("Due.md");
    expect(row("Due.md")!.closest("li")!.getAttribute("aria-selected")).toBe("true");
  });
});

describe("un nome a metà nell'albero e la chiusura di Fub", () => {
  const newFolder = async (): Promise<HTMLInputElement> => {
    (await import("../ui/commands")).newEntries().find((entry) => entry.kind === "folder")!.run();
    await quiet();
    return document.querySelector<HTMLInputElement>("#file-list input.new-folder")!;
  };
  const created = (host: FakeHost): unknown[] => host.calls
    .filter((call) => call.gate === "invokeCommand" && call.args[0] === "folder.create")
    .map((call) => (call.args[1] as Record<string, string>).path);
  const typeIn = (field: HTMLInputElement, text: string): void => {
    field.value = text;
    field.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const f2 = (path: string): HTMLInputElement => {
    const li = document.querySelector<HTMLElement>(`#file-list li[data-path="${CSS.escape(path)}"]`)!;
    li.focus();
    li.dispatchEvent(new KeyboardEvent("keydown", { key: "F2", bubbles: true, cancelable: true }));
    return row(path)!.querySelector<HTMLInputElement>("input")!;
  };

  it("la cartella nuova si scrive; un nome rifiutato resta nel campo, vuota non ferma, ed Esc la lascia", async () => {
    const host = await start();
    const { commitFields, fieldsHold } = await import("../state/open-fields");
    const field = await newFolder();
    expect(fieldsHold()).toBe(false);
    typeIn(field, "Progetti");
    expect(await commitFields()).toEqual([{ doc: "Nuova cartella", reason: expect.stringContaining("Progetti") }]);
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe("Progetti");
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(fieldsHold()).toBe(false);
    expect(created(host)).toEqual(["Progetti"]);

    const again = await newFolder();
    typeIn(again, "Viaggi");
    expect(fieldsHold()).toBe(true);
    expect(await commitFields()).toEqual([]);
    expect(created(host)).toEqual(["Progetti", "Viaggi"]);
    expect(again.isConnected).toBe(false);
    expect(fieldsHold()).toBe(false);
  });

  it("la cartella nuova si crea anche con un clic altrove, come la rinomina; vuota si lascia", async () => {
    const host = await start();
    const elsewhere = document.getElementById("explorer-sort")!;
    const field = await newFolder();
    typeIn(field, "Viaggi");
    elsewhere.focus();
    await waitFor("la cartella creata", () => created(host).length === 1);
    await quiet();
    expect(created(host)).toEqual(["Viaggi"]);
    expect(field.isConnected).toBe(false);
    expect(document.activeElement).toBe(elsewhere);

    const empty = await newFolder();
    elsewhere.focus();
    expect(empty.isConnected).toBe(false);

    const refused = await newFolder();
    typeIn(refused, "Progetti");
    elsewhere.focus();
    await waitFor("la ragione sotto il campo", () => document.querySelector(".tree-rename-problem") !== null);
    expect(refused.value).toBe("Progetti");
    // Chiederne un'altra torna su quella da correggere.
    expect(await newFolder()).toBe(refused);
    expect(document.activeElement).toBe(refused);
    refused.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(refused.isConnected).toBe(false);
    expect(created(host)).toEqual(["Viaggi", "Progetti"]);
  });

  const redraw = async (): Promise<void> => {
    await (await import("./explorer")).refreshFromKernel(true);
    await quiet();
  };
  const said = async (): Promise<string[]> => (await import("../ui/notify")).recentNotices().map((each) => each.text);
  const picked = (field: HTMLInputElement): unknown[] => [field.isConnected, document.activeElement === field, field.value, field.selectionStart, field.selectionEnd];

  it.each([
    ["la cartella nuova", async () => { row("Progetti")!.click(); await quiet(); return newFolder(); }],
    ["la rinomina di una nota", async () => f2("Benvenuto.md")],
    ["la rinomina di una cartella", async () => f2("Progetti")],
  ])("un ridisegno dell'albero mentre si scrive: %s resta, con testo, scelta e fuoco", async (_, begin) => {
    const host = await start();
    const field = await begin();
    typeIn(field, "Viaggi");
    field.setSelectionRange(1, 3);
    const before = field.previousElementSibling?.className;
    await redraw();
    expect(picked(field)).toEqual([true, true, "Viaggi", 1, 3]);
    expect(field.previousElementSibling?.className).toBe(before);
    expect(created(host)).toEqual([]);
    expect(document.querySelectorAll("#file-list input:not([type])")).toHaveLength(1);
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await quiet();
    expect(field.isConnected).toBe(false);
    expect(document.querySelector('#file-list li[data-path*="Viaggi"]')).not.toBeNull();
  });

  it("il nome rifiutato, e la sua ragione, restano dopo un ridisegno", async () => {
    await start();
    const field = await newFolder();
    typeIn(field, "Progetti");
    document.getElementById("explorer-sort")!.focus();
    await waitFor("la ragione sotto il campo", () => document.querySelector(".tree-rename-problem") !== null);
    await redraw();
    expect(field.isConnected).toBe(true);
    expect(field.nextElementSibling?.className).toBe("tree-rename-problem");
    expect(document.activeElement).not.toBe(field);

    const bad = f2("Benvenuto.md");
    typeIn(bad, "Che: cosa?");
    bad.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await quiet();
    const again = row("Benvenuto.md")!.querySelector<HTMLInputElement>("input")!;
    await redraw();
    expect(picked(again).slice(0, 3)).toEqual([true, true, "Che: cosa?"]);
    expect(document.querySelectorAll(".tree-rename-problem")).toHaveLength(2);
  });

  it("due cartelle nuove di fila: la risposta alla prima lascia il campo della seconda", async () => {
    const host = await start();
    const first = await newFolder();
    typeIn(first, "Viaggi");
    // Il pulsante si prende il fuoco: la prima parte, e intanto nasce la seconda.
    document.getElementById("explorer-sort")!.focus();
    (await import("../ui/commands")).newEntries().find((entry) => entry.kind === "folder")!.run();
    const second = [...document.querySelectorAll<HTMLInputElement>("#file-list input.new-folder")].find((each) => each !== first)!;
    typeIn(second, "Lav");
    await waitFor("la prima cartella", () => row("Viaggi") !== null);
    await quiet();
    expect(created(host)).toEqual(["Viaggi"]);
    expect(first.isConnected).toBe(false);
    expect(picked(second).slice(0, 3)).toEqual([true, true, "Lav"]);
  });

  it("passare a un'altra finestra non scrive il nome a metà", async () => {
    const host = await start();
    const away = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    const field = await newFolder();
    typeIn(field, "Via");
    field.dispatchEvent(new FocusEvent("blur"));
    await quiet();
    expect([created(host), field.isConnected]).toEqual([[], true]);
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    const name = f2("Benvenuto.md");
    typeIn(name, "Ingr");
    name.dispatchEvent(new FocusEvent("blur"));
    await quiet();
    expect(name.isConnected).toBe(true);
    expect("Benvenuto.md" in host.files()).toBe(true);
    away.mockRestore();
  });

  it("la cartella che conteneva il campo sparisce: il nome scritto si dice", async () => {
    await start();
    const { state } = await import("../state/store");
    row("Progetti")!.click();
    await quiet();
    const field = await newFolder();
    typeIn(field, "Viaggi");
    // Un altro spazio aperto: la riga di «Progetti» non c'è più.
    state.meta.spaces.push("Guida");
    state.activeSpace = "Guida";
    await redraw();
    expect(field.isConnected).toBe(false);
    expect((await said())[0]).toBe("«Progetti/Viaggi» non è stata creata: la cartella che doveva contenerla non è più nell'elenco");
    expect((await import("../state/open-fields")).fieldsHold()).toBe(false);
  });

  it("la rinomina si scrive, e si aspetta; un nome rifiutato resta nel campo con la ragione", async () => {
    const host = await start();
    const { commitFields, fieldsHold } = await import("../state/open-fields");
    const field = f2("Benvenuto.md");
    expect(fieldsHold()).toBe(false);
    typeIn(field, "Che: cosa?");
    const refused = await commitFields();
    expect(refused).toEqual([{ doc: "Benvenuto", reason: expect.stringContaining("Che: cosa?") }]);
    const again = row("Benvenuto.md")!.querySelector<HTMLInputElement>("input")!;
    expect(again.value).toBe("Che: cosa?");
    expect(document.activeElement).toBe(again);
    typeIn(again, "Ingresso");
    expect(fieldsHold()).toBe(true);
    expect(await commitFields()).toEqual([]);
    expect("Ingresso.md" in host.files()).toBe(true);
    await quiet();
    expect(fieldsHold()).toBe(false);
  });

  it("un host che tace: la prima chiusura lo dice, la seconda esce", async () => {
    await start();
    const { commitFields, fieldsHold } = await import("../state/open-fields");
    const { Closing } = await import("../state/document-session-held");
    const session = await import("../state/document-session");
    const silent = vi.spyOn(session, "renameKeepingBuffer").mockReturnValue(new Promise(() => {}));
    typeIn(f2("Benvenuto.md"), "Ingresso");
    expect(await commitFields(20, new Set(), new Closing())).toEqual([{ doc: "Benvenuto", reason: expect.stringContaining("Chiudendo di nuovo si esce lo stesso") }]);
    const closing = new Closing();
    expect(await commitFields(20, new Set(), closing)).toEqual([]);
    expect(fieldsHold(closing)).toBe(false);
    // Restando aperti la scrittura c'è ancora: chi ricarica lo sente.
    expect(fieldsHold()).toBe(true);
    expect(silent).toHaveBeenCalledTimes(1);
    silent.mockRestore();
  });
});
