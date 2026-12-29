// @vitest-environment happy-dom

// Il testo che un campo tiene e non ha ancora scritto, dalla parte di chi porta
// via la pagina. Dove serve un gesto (Invio, un pulsante) la chiusura si ferma e
// la ricarica chiede; dove un clic fuori scrive, si scrive.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({ close: null as null | (() => Promise<boolean>) }));

vi.mock("../host/ipc", () => ({
  api: {},
  onClose: (handler: () => Promise<boolean>) => {
    world.close = handler;
    return Promise.resolve(() => {});
  },
}));
vi.mock("./document-controller", () => ({
  freezeDocumentSurfaces: () => {},
  showHeldDocuments: () => Promise.resolve(),
}));
vi.mock("./document-windows", () => ({ drainDocumentWindows: () => Promise.resolve(true) }));
vi.mock("./resume", () => ({ captureOpenSpots: () => {}, flushSpots: () => Promise.resolve() }));
vi.mock("../ui/read-progress", () => ({ flushReadProgress: () => Promise.resolve() }));

import { openBandForm } from "../editors/documenti/bar/running-form";
import { openStyleForm } from "../editors/documenti/bar/style-form";
import { apriFinestraDatiGrafico } from "../editors/spatial/completo/grafico-dati-finestra";
import { mountFooter } from "../editors/grid/piede";
import { openAddPropertyMenu } from "../editors/text/profiles/markdown/page/properties/add-menu";
import { openDialog } from "../kit/dialog";
import { openFrame, pickFromList, promptText } from "../ui/dialogs";
import { openLifetime, type Lifetime } from "../ui/lifetime";
import { vaultNameEditor } from "../panels/vault-rename";
import { mountCloseGuard } from "./close-guard";
import { documentSessions } from "./document-session";
import { HELD_WAIT_MS, LEAVE_WAIT_MS } from "./document-session-held";
import { declareField } from "./open-fields";

const notices: string[] = [];
let life: Lifetime;
let unmount: () => void;

beforeEach(() => {
  notices.length = 0;
  life = openLifetime();
  unmount = mountCloseGuard({ notify: (message) => void notices.push(message) });
});
afterEach(() => {
  vi.restoreAllMocks();
  life.close();
  unmount();
  document.body.replaceChildren();
});

const type = (field: HTMLInputElement | HTMLTextAreaElement, text: string): void => {
  field.focus();
  field.value = text;
  field.dispatchEvent(new Event("input", { bubbles: true }));
};
const escape = (field: HTMLElement): void => {
  field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
};
const reloadAsks = (): boolean => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
const button = (): HTMLButtonElement => {
  const el = document.createElement("button");
  document.body.append(el);
  return el;
};
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const answers = vi.fn();
/// Un modulo che scrive solo con un gesto: come si apre, il suo campo, e il
/// testo che ha già.
const WAITING: readonly (readonly [string, () => void, string, string])[] = [
  ["una finestra di dialogo del kit", () => {
    const body = document.createElement("input");
    body.id = "campo";
    void openDialog({ title: "Tavola nuova", body, actions: [{ id: "ok", label: "Crea", value: "ok" }], dismissValue: "no", lifetime: life }).result.then(answers);
  }, "#campo", "Tavola nuova"],
  ["la domanda di un nome", () => { void promptText({ title: "Nuova tavola", label: "Nome", value: "Pianta" }).then(answers); }, ".shell-dialog input", "Nuova tavola"],
  ["il nome di uno stile", () => openStyleForm(button(), null, {
    styles: [], current: null, under: {}, editable: true, host: document.body, apply() {}, save: answers, back() {},
  }), ".dx-stf-pop input", "Nuovo stile"],
  ["una proprietà nuova", () => {
    openAddPropertyMenu(button(), { types: new Map(), current: () => undefined, declares: true, choose: answers, editing() {} } as unknown as Parameters<typeof openAddPropertyMenu>[1], life);
  }, ".cm-fub-prop-search input", ""],
  ["il nome del vault", () => {
    const { label, rename } = vaultNameEditor({ name: "Lavoro", icon: null } as unknown as Parameters<typeof vaultNameEditor>[0], "lavoro", "nome", answers);
    document.body.append(label, rename);
    rename.click();
  }, "#nome", "Lavoro"],
];

describe("un campo che aspetta un gesto", () => {
  for (const [what, open, selector, name] of WAITING) {
    it(`${what}: ci si ferma col testo e il fuoco, Esc lo lascia`, async () => {
      answers.mockClear();
      open();
      const field = document.querySelector<HTMLInputElement>(selector)!;
      // Aperto e immutato non ferma niente.
      field.focus();
      expect(reloadAsks()).toBe(false);
      if (!field.isConnected) open();
      const at = document.querySelector<HTMLInputElement>(selector)!;
      type(at, "Scritto a metà");
      expect(reloadAsks()).toBe(true);
      expect(await world.close!()).toBe(false);
      expect(notices).toHaveLength(1);
      expect(notices[0]).toContain(`${name}: il testo non è ancora confermato`.replace(/^: /, ""));
      expect(at.isConnected).toBe(true);
      expect(at.value).toBe("Scritto a metà");
      expect(document.activeElement).toBe(at);
      expect(answers).not.toHaveBeenCalled();
      escape(at);
      expect(reloadAsks()).toBe(false);
      expect(await world.close!()).toBe(true);
      expect(answers).not.toHaveBeenCalledWith("Scritto a metà");
    });
  }

  it("immutato, tornato com'era, o cercato in un elenco: si chiude", async () => {
    void promptText({ title: "Nome", label: "Nome", value: "Pianta" });
    const field = document.querySelector<HTMLInputElement>(".shell-dialog input")!;
    expect(await world.close!()).toBe(true);
    type(field, "Altro");
    type(field, "Pianta ");
    expect(await world.close!()).toBe(true);
    escape(field);
    void pickFromList({ title: "Cartella", placeholder: "Cerca", items: [{ label: "Uno", value: 1 }] });
    type(document.querySelector<HTMLInputElement>(".shell-dialog .palette-input")!, "un");
    expect(await world.close!()).toBe(true);
    expect(notices).toEqual([]);
  });

  it("un campo tolto da un ridisegno conta ancora; ciò che è preso no", async () => {
    const frame = openFrame("Esporta", () => {});
    const first = document.createElement("input");
    const second = document.createElement("input");
    frame.box.append(first);
    type(first, "Relazione");
    first.replaceWith(second);
    expect(await world.close!()).toBe(false);
    expect(document.activeElement).toBe(second);
    frame.taken();
    expect(await world.close!()).toBe(true);
    frame.close();
  });

  it("un campo rifatto mentre si scrive prende il posto del suo: rimesso com'era non ferma", async () => {
    const frame = openFrame("Regola", () => {});
    const make = (value: string): HTMLInputElement => {
      const input = document.createElement("input");
      input.setAttribute("aria-label", "Soglia");
      input.value = value;
      return input;
    };
    const first = make("10");
    frame.box.append(first);
    type(first, "20");
    const second = make("20");
    first.replaceWith(second);
    expect(await world.close!()).toBe(false);
    expect(document.activeElement).toBe(second);
    type(second, "10");
    expect(await world.close!()).toBe(true);
    // Rifatto già col valore di prima, senza che nessuno lo tocchi.
    type(second, "30");
    second.replaceWith(make("10"));
    expect(await world.close!()).toBe(true);
    frame.close();
  });

  it("i dati di un grafico: scritti si fermano, applicati no", async () => {
    const porta = {
      leggi: () => Promise.resolve({ dati: { serie: ["Mele"], categorie: ["2024"], righe: [[3]] }, tipo: "bar" }),
      manda: vi.fn(() => Promise.resolve({ rifiuto: null })),
    } as unknown as Parameters<typeof apriFinestraDatiGrafico>[0];
    apriFinestraDatiGrafico(porta, (chiave) => chiave, life);
    await settle();
    expect(await world.close!()).toBe(true);
    const cells = (): HTMLInputElement[] => [...document.querySelectorAll<HTMLInputElement>(".draw-graph-data-cell")];
    type(cells()[2]!, "7");
    expect(reloadAsks()).toBe(true);
    type(cells()[2]!, "3");
    expect(reloadAsks()).toBe(false);
    type(cells()[2]!, "7");
    document.querySelectorAll<HTMLButtonElement>(".draw-graph-data-tools button")[0]!.click();
    expect(await world.close!()).toBe(false);
    expect(document.activeElement?.className).toContain("draw-graph-data-cell");
    document.querySelector<HTMLButtonElement>('[data-action="apply"]')!.click();
    await settle();
    expect(await world.close!()).toBe(true);
  });
});

describe("un campo che scrive quando perde il fuoco", () => {
  /// L'ispettore, il titolo, le proprietà: al fuoco che se ne va il testo passa
  /// alla sessione, che da lì lo protegge.
  const inspector = (): { field: HTMLInputElement; written: string[] } => {
    const written: string[] = [];
    const field = document.createElement("input");
    field.addEventListener("blur", () => { if (field.value !== "Prima") written.push(field.value); });
    field.value = "Prima";
    document.body.append(field);
    vi.spyOn(documentSessions, "protectNow").mockImplementation(() => (written.length > 0 ? ["Lavagna.canvas"] : []));
    return { field, written };
  };

  it("ricaricando scrive, si chiede, e il fuoco torna", () => {
    const { field, written } = inspector();
    type(field, "Dopo");
    expect(reloadAsks()).toBe(true);
    expect(written).toEqual(["Dopo"]);
    expect(document.activeElement).toBe(field);
  });

  it("immutato non scrive e la ricarica passa", () => {
    const { field, written } = inspector();
    field.focus();
    expect(reloadAsks()).toBe(false);
    expect(written).toEqual([]);
    expect(document.activeElement).toBe(field);
  });

  it("la cella di un foglio, già nella bozza, resta aperta", () => {
    const { field, written } = inspector();
    vi.spyOn(documentSessions, "holdsText").mockReturnValue(true);
    type(field, "Dopo");
    expect(reloadAsks()).toBe(false);
    expect(written).toEqual([]);
  });

  it("il nome di un foglio si scrive chiudendo; rifiutato, si resta nel campo", async () => {
    let taken = false;
    const onRenameSheet = vi.fn(async () => taken);
    const host = document.createElement("div");
    document.body.append(host);
    mountFooter(host, { lifetime: life, onSelect() {}, onRenameSheet }).setSheets([{ id: "s1", name: "Ricavi" }], "s1");
    host.querySelector(".xl-st")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const field = host.querySelector<HTMLInputElement>(".xl-st input")!;
    expect(field).not.toBeNull();
    type(field, "Entrate");
    expect(reloadAsks()).toBe(true);
    expect(await world.close!()).toBe(false);
    expect(onRenameSheet).toHaveBeenCalledWith("s1", "Entrate");
    expect(notices[0]).toContain("Nome del foglio");
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe("Entrate");
    taken = true;
    expect(await world.close!()).toBe(true);
  });

  it("il nome di un foglio che l'host non accetta né rifiuta: la seconda chiusura esce", async () => {
    vi.useFakeTimers();
    try {
      const host = document.createElement("div");
      document.body.append(host);
      mountFooter(host, { lifetime: life, onSelect() {}, onRenameSheet: () => new Promise(() => {}) }).setSheets([{ id: "s1", name: "Ricavi" }], "s1");
      host.querySelector(".xl-st")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      type(host.querySelector<HTMLInputElement>(".xl-st input")!, "Entrate");
      const first = world.close!();
      await vi.advanceTimersByTimeAsync(HELD_WAIT_MS);
      expect(await first).toBe(false);
      expect(notices[0]).toContain("Chiudendo di nuovo si esce lo stesso");
      const second = world.close!();
      await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS + 100);
      expect(await Promise.race([second, Promise.resolve("ferma")])).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  it("un campo che dopo un silenzio ha risposto si aspetta di nuovo per intero, anche con lo stesso testo", async () => {
    vi.useFakeTimers();
    try {
      let answer: () => Promise<void> = () => new Promise(() => {});
      let open = true;
      const stop = declareField({ name: () => "Campo", holds: () => open, text: () => "x", commit: () => answer() });
      life.add(stop);
      const first = world.close!();
      await vi.advanceTimersByTimeAsync(HELD_WAIT_MS);
      expect(await first).toBe(false);
      answer = async () => { open = false; };
      expect(await world.close!()).toBe(true);
      open = true;
      answer = () => new Promise(() => {});
      const third = world.close!();
      await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS + 100);
      expect(await Promise.race([third, Promise.resolve("aspetta")])).toBe("aspetta");
      await vi.advanceTimersByTimeAsync(HELD_WAIT_MS);
      expect(await third).toBe(false);
    } finally { vi.useRealTimers(); }
  });

  it("un campo che dopo un silenzio rifiuta si aspetta di nuovo per intero", async () => {
    vi.useFakeTimers();
    try {
      let answer: () => Promise<void> = () => new Promise(() => {});
      life.add(declareField({ name: () => "Campo", holds: () => true, text: () => "x", commit: () => answer() }));
      const first = world.close!();
      await vi.advanceTimersByTimeAsync(HELD_WAIT_MS);
      expect(await first).toBe(false);
      answer = () => Promise.reject(new Error("nome già preso"));
      expect(await world.close!()).toBe(false);
      answer = () => new Promise(() => {});
      const third = world.close!();
      await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS + 100);
      expect(await Promise.race([third, Promise.resolve("aspetta")])).toBe("aspetta");
      await vi.advanceTimersByTimeAsync(HELD_WAIT_MS);
      expect(await third).toBe(false);
    } finally { vi.useRealTimers(); }
  });

  // Il primo campo se ne va scrivendo, o resta aperto con lo stesso nome del secondo.
  it.each([["Entrate", "Spese", true], ["Nome del foglio", "Nome del foglio", false]] as const)(
    "un altro campo con lo stesso testo si scrive anche se tiene dopo (%s, %s)", async (one, two, leaves) => {
      let first = true;
      let second = false;
      const wrote = vi.fn(async () => { second = false; });
      life.add(declareField({ name: () => two, holds: () => second, text: () => "Bozza", commit: wrote }));
      const stop = declareField({ name: () => one, holds: () => first, text: () => "Bozza", commit: async () => {
        first = false;
        second = true;
        if (leaves) stop();
      } });
      life.add(stop);
      expect(await world.close!()).toBe(true);
      expect(wrote).toHaveBeenCalledTimes(1);
    });

  it("l'intestazione di pagina ancora nella pausa di chi scrive parte subito", async () => {
    const write = vi.fn();
    openBandForm(button(), { which: "head", band: { text: "Bozza" }, sections: 1, paged: true, host: document.body, toggle() {}, write, page() {}, back() {} } as unknown as Parameters<typeof openBandForm>[1]);
    const field = document.querySelector<HTMLInputElement>(".of-pop input")!;
    expect(reloadAsks()).toBe(false);
    type(field, "Relazione");
    expect(reloadAsks()).toBe(true);
    expect(await world.close!()).toBe(true);
    expect(write).toHaveBeenCalledWith("Relazione", false);
  });
});
