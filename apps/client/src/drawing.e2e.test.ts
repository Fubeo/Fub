// @vitest-environment happy-dom
//
// **Il disegno nella shell**, sulla shell vera (ADR 0203).
//
// Con la feature `draw` dell'host un `.svg` ha il formato `svg` e si apre sul
// profilo `vector` della famiglia `canvas`: si disegna, si legge, si guarda
// come testo con «Apri come sorgente» sulla stessa sessione e si torna. Il
// cablaggio è quello di `surface-modes.e2e.test.ts` — `main.ts` sulla scocca
// vera, contro l'host finto — con il registro vero e nessuna famiglia finta.
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CommandSpec, DrawingOutcome, SettingEntry } from "./host/contract";
import type { DrawingFake, FakeHost } from "./host/fake";
import { checkAccessibility, formatIssues } from "./ui/a11y-check";
import { mountedTextEditors } from "./editors/text/test-support";
import { DEFAULT_CURVE } from "./ink/input/pressure";
import { clearPage } from "./test-page";
import { FIRST_IMPORT_MS, waiter } from "./test-wait";
import { NOTE_TYPE_READS } from "./state/note-type-commands";

vi.setConfig({ testTimeout: 20_000 });

const box = vi.hoisted(() => ({ host: null as FakeHost | null }));

let activeStop: (() => void) | null = null;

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

vi.mock("./host/dialog", () => ({
  confirm: () => Promise.resolve(true),
  pickFolder: () => Promise.resolve("/vault"),
  pickFile: () => Promise.resolve(null),
}));

const { createFakeHost } = await import("./host/fake");
const rawHtml = (await import("../index.html?raw")).default;

const HEAD =
  '<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 400 300">';
const HOUSE =
  `${HEAD}\n  <title>Casa</title>\n  <g id="l1" fub:layer="Livello 1">\n    <rect id="o1a2b3c4d" x="60" y="60" width="80" height="60" fill="none" stroke="#000000" stroke-width="4"/>\n  </g>\n</svg>\n`;
const TREE = HOUSE.replace("Casa", "Albero");
const FOREIGN = '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><circle cx="4" cy="4" r="3"/></svg>\n';
const BOARD = JSON.stringify({
  nodes: [{ id: "prima", type: "text", text: "prima", x: 0, y: 0, width: 10, height: 10 }],
  edges: [],
});
const VAULT = {
  "Benvenuto.md": "# Benvenuto\n",
  "Plain.txt": "solo testo\n",
  "casa.svg": HOUSE,
  "albero.svg": TREE,
  "logo.svg": FOREIGN,
  "lavagna.canvas": BOARD,
  "foto.png": "png",
};

/// Monta la shell vera e aspetta l'avvio. Con `host` riparte sullo stesso
/// host: lo stato salvato (il layout) è quello che la shell di prima ha
/// scritto, come dopo un riavvio dell'app.
async function start(host: FakeHost = createFakeHost({ file: VAULT, draw: true })): Promise<FakeHost> {
  vi.resetModules();
  box.host = host;
  const body = /<body[^>]*>([\s\S]*)<\/body>/.exec(rawHtml);
  if (!body) throw new Error("index.html non ha un body");
  document.body.innerHTML = body[1].replace(/<script[\s\S]*?<\/script>/g, "");
  const main = await import("./main");
  const stop = await main.startup;
  activeStop = stop;
  await settle();
  return host;
}

async function settle(rounds = 6): Promise<void> {
  for (let i = 0; i < rounds; i += 1) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
}

const waitFor = waiter(2000);

/// Apre il documento com'è: un disegno si apre in Visualizzazione, come nel
/// simulatore.
async function openAsIs(doc: string): Promise<void> {
  const { openDocument } = await import("./panels/document");
  await openDocument(doc);
  await settle();
  await loaded();
}

/// Apre il documento per lavorarci: un disegno aperto in Visualizzazione passa
/// in Modifica con Mod-E, come farebbe chi vuole disegnare. Le prove che
/// guardano l'apertura usano `openAsIs`.
async function open(doc: string): Promise<void> {
  await openAsIs(doc);
  if (paneMode() !== "read") return;
  pressModE();
  await settle();
  await waitFor("il disegno in Modifica", () => paneMode() === "draw");
  await loaded();
}

/// Il codice del disegno arriva dopo il montaggio: si aspetta che arrivi
/// (vedi [`FIRST_IMPORT_MS`]).
async function loaded(): Promise<void> {
  await waitFor("il disegno si carica", () => document.querySelector(".vector-pending") === null, FIRST_IMPORT_MS);
}

const MODE_COMMANDS = ["shell.mode.reading", "shell.mode.live", "shell.mode.source"];
const SOURCE_COMMANDS = ["shell.doc.source.open", "shell.doc.source.side", "shell.doc.source.close"];
const EXPORT_COMMANDS = ["shell.doc.export"];

/// La spec di `export.run` come la dichiarano i trasferimenti del kernel.
const EXPORT_RUN: CommandSpec = {
  id: "export.run",
  title: "Esporta documenti",
  description: "",
  keybinding: null,
  params: [{ name: "request_json", title: "Richiesta (ExportRequest in JSON)", description: "", kind: { kind: "text" }, required: true }] as never,
  scope: { writes: false, reach: "session", reversible: true },
  surfaces: [],
};

async function offered(ids: readonly string[]): Promise<string[]> {
  const { allCommands } = await import("./ui/commands");
  return allCommands().map((entry) => entry.id).filter((id) => ids.includes(id));
}

async function run(id: string): Promise<void> {
  const { allCommands } = await import("./ui/commands");
  const entry = allCommands().find((candidate) => candidate.id === id);
  if (!entry) throw new Error(`il comando ${id} non è disponibile`);
  await entry.run?.();
  await settle();
}

function pressModE(): void {
  (document.activeElement ?? document.body).dispatchEvent(
    new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "e", ctrlKey: true }),
  );
}

const panes = () => [...document.querySelectorAll<HTMLElement>(".pane")];
const focusedPane = () => document.querySelector<HTMLElement>(".pane.focus")!;
const paneMode = () => focusedPane().dataset.mode;

async function activeTab() {
  const layout = await import("./state/layout");
  return layout.activeTab();
}

let clock = 100;

/// Un rettangolo disegnato col mouse sul foglio del riquadro `pane`.
function drawRect(pane: HTMLElement = focusedPane()): void {
  pane.querySelector<HTMLButtonElement>('.draw-tool[data-tool="rect"]')!.click();
  const sheet = pane.querySelector<HTMLElement>(".draw-surface")!;
  const event = (type: string, x: number, y: number, buttons: number): PointerEvent => {
    const e = new PointerEvent(type, {
      bubbles: true, cancelable: true, composed: true, isPrimary: true, pointerId: 1, pointerType: "mouse",
      button: type === "pointermove" ? -1 : 0, buttons, pressure: buttons ? 0.5 : 0, clientX: x, clientY: y,
    });
    Object.defineProperty(e, "timeStamp", { value: (clock += 8) });
    return e;
  };
  sheet.dispatchEvent(event("pointerdown", 200, 150, 1));
  sheet.dispatchEvent(event("pointermove", 260, 200, 1));
  sheet.dispatchEvent(event("pointerup", 260, 200, 0));
}

function undo(pane: HTMLElement = focusedPane()): void {
  pane.querySelector<HTMLElement>(".draw-surface")!.dispatchEvent(
    new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "z", ctrlKey: true }),
  );
}

/// Gli id degli oggetti che il foglio di `pane` disegna, livello escluso.
const painted = (pane: HTMLElement = focusedPane()): string[] =>
  [...pane.querySelectorAll<SVGElement>(".draw-surface [data-scene-id]")]
    .map((el) => el.getAttribute("data-scene-id")!)
    .filter((id) => id !== "l1");

const last = <T>(items: readonly T[]): T | undefined => items[items.length - 1];

const written = (host: FakeHost, doc: string): string[] =>
  host.atGate("writeDocument").filter((call) => call.args[0] === doc).map((call) => String(call.args[1]));

/// Lo spazio di lavoro come lo dichiara il bundle `fub.draw`, col valore
/// `value`; `source` dice se qualcuno l'ha scelto.
function drawWorkspace(value: string, source: "default" | "vault" = "vault"): SettingEntry {
  return {
    spec: {
      key: "draw.workspace",
      label: "Spazio di lavoro",
      description: "",
      group: "Disegni",
      scope: "vault",
      kind: {
        kind: "choice",
        default: "full",
        options: [
          { value: "full", label: "Completo" },
          { value: "simple", label: "Semplice" },
        ],
      },
      program_writable: false,
    },
    value,
    source,
  };
}

/// Gli strumenti della colonna del Semplice, coi primi delle tendine: la
/// colonna di serie.
/// Il contagocce sta con la mano: sono del gruppo «prendi» (Piano 8 T4).
const COLUMN_TOOLS = ["select", "hand", "eyedropper", "pen", "eraser", "rect", "text"];
/// La colonna del Completo col motore acceso: solo gli strumenti di
/// VectorCraft, i primi di ogni casella, e «Tutti gli strumenti» in fondo.
const COLUMN_TOOLS_COMPLETO = ["motore:selection", "motore:directSelection", "motore:lasso", "motore:pen", "motore:pencil", "motore:eraser", "motore:rectangle", "motore:type", "motore:rotate", "motore:width", "motore:shapeBuilder", "motore:gradient", "motore:eyedropper", "motore:hand", "all"];
/// La colonna del Completo col motore spento: gli strumenti di Fub, che
/// funzionano anche senza.
const COLUMN_TOOLS_COMPLETO_SENZA_MOTORE = ["select", "pen", "eraser", "rect", "text", "hand", "all"];

/// Lo spazio di lavoro del disegno nel riquadro attivo.
const workspace = (): string | undefined => focusedPane().querySelector<HTMLElement>(".draw-editor")?.dataset.workspace;

/// Gli strumenti che la colonna del riquadro attivo tiene. Con la barra
/// fluttuante (`.pdk`, `chrome/barra-fluttuante.ts`) la colonna resta montata
/// e aggiornata ma nascosta: la barra la sostituisce, quindi il suo `hidden`
/// non conta; contano solo le caselle nascoste dentro di lei.
const tools = (): string[] =>
  [...focusedPane().querySelectorAll<HTMLElement>(".draw-tool")]
    .filter((control) => {
      const hidden = control.closest("[hidden]");
      return hidden === null || (hidden.classList.contains("draw-rail") && focusedPane().querySelector(".pdk") !== null);
    })
    .map((control) => control.dataset.tool ?? "");

/// Se il disegno che si vede nel riquadro attivo mostra la griglia.
const gridShown = (): boolean =>
  [...focusedPane().querySelectorAll<HTMLElement>(".draw-grid")].some(
    (mark) => mark.closest("[hidden]") === null && mark.style.display !== "none",
  );

/// Un tasto premuto dove sta il fuoco.
function press(key: string, init: KeyboardEventInit = {}): void {
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key, ...init }));
}

// L'ultima shell si chiude prima che l'ambiente se ne vada (vedi live.e2e.test.ts).
afterAll(() => {
  activeStop?.();
  activeStop = null;
  clearPage();
});

beforeEach(() => {
  activeStop?.();
  activeStop = null;
  clearPage();
  localStorage.clear();
});

describe("un .svg è un disegno", () => {
  it("si apre sul profilo vector, in Visualizzazione, e offre la vista sorgente", async () => {
    await start();
    await openAsIs("casa.svg");
    expect(paneMode()).toBe("read");
    pressModE();
    await settle();
    await waitFor("in Modifica", () => paneMode() === "draw");
    expect(focusedPane().querySelector(".vector-surface .draw-editor")).not.toBeNull();
    expect(mountedTextEditors()).toHaveLength(0);
    expect(await offered(MODE_COMMANDS)).toEqual(["shell.mode.reading", "shell.mode.live", "shell.mode.source"]);
    expect(await offered(SOURCE_COMMANDS)).toEqual(["shell.doc.source.open", "shell.doc.source.side"]);
  });

  it("senza la feature `draw` resta testo con l'anteprima accanto", async () => {
    await start(createFakeHost({ file: VAULT }));
    await open("casa.svg");
    expect(focusedPane().querySelector(".vector-surface")).toBeNull();
    expect(mountedTextEditors()).toHaveLength(1);
    expect(await offered(SOURCE_COMMANDS)).toEqual([]);
  });

  it("le altre famiglie offrono gli stessi comandi di prima", async () => {
    await start();
    const cases: [string, string[]][] = [
      ["Benvenuto.md", ["shell.mode.reading", "shell.mode.live", "shell.mode.source"]],
      ["Plain.txt", []],
      // Ctrl+E alterna Modifica e Sorgente nella lavagna, come `toggleMode` del simulatore.
      ["lavagna.canvas", ["shell.mode.reading", "shell.mode.live", "shell.mode.source"]],
      ["foto.png", []],
    ];
    for (const [doc, expected] of cases) {
      await open(doc);
      expect(await offered(MODE_COMMANDS), doc).toEqual(expected);
      expect(await offered(SOURCE_COMMANDS), doc).toEqual([]);
    }
  });

  it("un gesto arriva al disco come documento del formato svg, e si annulla", async () => {
    const host = await start();
    await open("casa.svg");
    drawRect();
    await waitFor("il rettangolo arriva al disco", () => written(host, "casa.svg").length === 1);
    const [saved] = written(host, "casa.svg");
    expect(saved!.match(/<rect /g)).toHaveLength(2);
    // Le righe di prima restano com'erano: il gesto ha aggiunto e basta.
    expect(saved!.startsWith(HOUSE.slice(0, HOUSE.indexOf("  </g>")))).toBe(true);
    expect(saved!.endsWith("  </g>\n</svg>\n")).toBe(true);
    undo();
    await waitFor("l'annulla arriva al disco", () => last(written(host, "casa.svg")) === HOUSE);
    expect(host.atGate("resourceWrite")).toEqual([]);
  });

  it("si disegna da sola tastiera, e le scorciatoie della shell restano", async () => {
    const host = await start();
    await open("casa.svg");
    const sheet = focusedPane().querySelector<HTMLElement>(".draw-surface")!;
    sheet.focus();
    press("r");
    press(" ");
    press("ArrowRight", { shiftKey: true });
    press("ArrowDown", { shiftKey: true });
    press(" ");
    await waitFor("il rettangolo da tastiera arriva al disco", () => written(host, "casa.svg").length === 1);
    expect(written(host, "casa.svg")[0]!.match(/<rect /g)).toHaveLength(2);
    expect(document.activeElement).toBe(sheet);
    expect(formatIssues(checkAccessibility(focusedPane()))).toBe("");
    pressModE();
    await settle();
    expect(paneMode()).toBe("read");
  });

  it("Mod-e porta alla Lettura, il documento intero come immagine, e torna", async () => {
    await start();
    await open("casa.svg");
    pressModE();
    await settle();
    expect(paneMode()).toBe("read");
    expect(focusedPane().querySelector<HTMLImageElement>(".vector-read img")!.alt).toBe("Il disegno «Casa»");
    expect(focusedPane().querySelector<HTMLElement>(".vector-draw")!.hidden).toBe(true);
    pressModE();
    await settle();
    expect(paneMode()).toBe("draw");
  });

  it("un SVG estraneo è un'immagine, e «Modifica» lo adotta", async () => {
    const host = await start();
    await open("logo.svg");
    expect(paneMode()).toBe("draw");
    expect(focusedPane().querySelector<HTMLElement>(".vector-draw")!.hidden).toBe(true);
    expect(focusedPane().querySelector<HTMLElement>(".vector-read")!.hidden).toBe(false);
    const action = focusedPane().querySelector<HTMLButtonElement>(".vector-notice-action")!;
    expect(action.hidden).toBe(false);
    action.click();
    await waitFor("l'adozione arriva al disco", () => written(host, "logo.svg").length === 1);
    expect(written(host, "logo.svg")[0]).toContain('fub:version="1"');
    expect(focusedPane().querySelector<HTMLElement>(".vector-notice")!.hidden).toBe(true);
    expect(focusedPane().querySelector<HTMLElement>(".vector-draw")!.hidden).toBe(false);
  });
});

// Un cambio di scheda da tastiera porta il fuoco nella superficie della scheda
// nuova anche quando non è testo: nel foglio del disegno, che si rimonta e si
// carica dopo il giro di disegno (IMP-048, IMP-049).
describe("il fuoco dopo un cambio di scheda da tastiera", () => {
  const sheetFocused = () => {
    const focused = document.activeElement;
    return focused instanceof HTMLElement && focused.matches(".draw-surface") && focused.closest("[hidden]") === null
      && focusedPane().contains(focused);
  };
  const noteFocused = () => {
    const focused = document.activeElement;
    const note = mountedTextEditors().find((view) => view.state.doc.toString().includes("# Benvenuto"));
    return focused instanceof HTMLElement && note?.contentDOM === focused && focused.closest(".pane-editor") !== null
      && focused.closest("[hidden]") === null;
  };
  const pressCtrl = (key: string) => {
    press(key, { ctrlKey: true });
    document.dispatchEvent(new KeyboardEvent("keyup", { key: "Control", bubbles: true }));
  };

  it("Ctrl+Tab porta il fuoco nel foglio del disegno, e di nuovo nel testo della nota", async () => {
    await start();
    await open("Benvenuto.md");
    await open("casa.svg");
    focusedPane().querySelector<HTMLElement>(".draw-surface")!.focus();
    expect(sheetFocused()).toBe(true);
    pressCtrl("Tab");
    await waitFor("il fuoco è nel testo della nota", noteFocused);
    pressCtrl("Tab");
    await loaded();
    await waitFor("il fuoco è nel foglio del disegno", sheetFocused, FIRST_IMPORT_MS);
  });

  it("Ctrl+W su una nota porta il fuoco nel foglio del disegno accanto", async () => {
    await start();
    await open("casa.svg");
    await open("Benvenuto.md");
    mountedTextEditors().find((view) => view.state.doc.toString().includes("Benvenuto"))!.focus();
    expect(noteFocused()).toBe(true);
    pressCtrl("w");
    await loaded();
    await waitFor("il fuoco è nel foglio del disegno", sheetFocused, FIRST_IMPORT_MS);
  });
});

describe("due riquadri sullo stesso disegno", () => {
  it("si allineano, e ciascuno annulla soltanto i suoi gesti", async () => {
    const host = await start();
    await open("casa.svg");
    await run("shell.pane.split.right");
    await waitFor("due fogli", () => document.querySelectorAll(".draw-surface").length === 2);
    const [left, right] = panes();
    drawRect(left);
    await settle();
    expect(painted(right!)).toEqual(painted(left!));
    expect(painted(right!)).toHaveLength(2);
    // Il riquadro di destra non ha niente da annullare.
    undo(right);
    await settle();
    expect(painted(left!)).toHaveLength(2);
    undo(left);
    await settle();
    expect(painted(right!)).toEqual(["o1a2b3c4d"]);
    await waitFor("il disco torna com'era", () => last(written(host, "casa.svg")) === HOUSE);
  });
});

describe("la modalità Sorgente di un disegno", () => {
  it("mostra il testo nel riquadro, e ciò che si scrive arriva al disegno e al disco", async () => {
    const host = await start();
    await open("casa.svg");
    await run("shell.mode.source");
    expect(paneMode()).toBe("svg-source");
    await waitFor("l'editor del testo", () => mountedTextEditors().length === 1);
    const [editor] = mountedTextEditors();
    expect(editor!.state.doc.toString()).toBe(HOUSE);
    expect(focusedPane().querySelector<HTMLElement>(".vector-host")!.hidden).toBe(true);
    const at = editor!.state.doc.toString().indexOf("  </g>");
    editor!.dispatch({ changes: { from: at, insert: '    <ellipse id="o5e6f7a8b" cx="300" cy="200" rx="20" ry="10"/>\n' } });
    await waitFor("la battuta arriva al disco", () => (last(written(host, "casa.svg")) ?? "").includes("o5e6f7a8b"));
    await run("shell.mode.live");
    await settle();
    expect(paneMode()).toBe("draw");
    expect(painted()).toEqual(["o1a2b3c4d", "o5e6f7a8b"]);
  });

  it("Ctrl Z nella Sorgente percorre una cronologia sola: prima ciò che si è scritto, poi il gesto sul foglio", async () => {
    const host = await start();
    await open("casa.svg");
    await run("shell.mode.live");
    await settle();
    drawRect();
    await settle();
    await run("shell.mode.source");
    await waitFor("l'editor del testo", () => mountedTextEditors().length === 1);
    const [editor] = mountedTextEditors();
    const drawn = editor!.state.doc.toString();
    expect(drawn.match(/<rect /g)).toHaveLength(2);
    const at = drawn.indexOf("  </g>");
    editor!.dispatch({ changes: { from: at, insert: '    <ellipse id="o5e6f7a8b" cx="300" cy="200" rx="20" ry="10"/>\n' } });
    await waitFor("la battuta arriva al disco", () => (last(written(host, "casa.svg")) ?? "").includes("o5e6f7a8b"));
    const undo = (): void => {
      editor!.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "z", ctrlKey: true }));
    };
    undo();
    await settle();
    expect(editor!.state.doc.toString()).toBe(drawn);
    undo();
    await settle();
    expect(editor!.state.doc.toString().match(/<rect /g)).toHaveLength(1);
    await waitFor("il disco torna alla casa", () => !(last(written(host, "casa.svg")) ?? "").includes("o5e6f7a8b") && (last(written(host, "casa.svg")) ?? "").match(/<rect /g)?.length === 1);
    await run("shell.mode.live");
    await settle();
    expect(painted()).toEqual(["o1a2b3c4d"]);
  });

  it("un testo rotto lascia il disegno all'ultima versione buona, con la riga", async () => {
    await start();
    await open("casa.svg");
    drawRect();
    await settle();
    await run("shell.mode.source");
    await waitFor("l'editor del testo", () => mountedTextEditors().length === 1);
    const [editor] = mountedTextEditors();
    const at = editor!.state.doc.toString().indexOf("  </g>");
    editor!.dispatch({ changes: { from: at, insert: "    <rect\n" } });
    await run("shell.mode.live");
    await settle();
    const notice = focusedPane().querySelector<HTMLElement>(".vector-notice")!;
    expect(notice.hidden).toBe(false);
    expect(notice.textContent).toMatch(/Il sorgente ha un errore alla riga \d+\. Il disegno resta all'ultima versione buona\./);
    expect(focusedPane().querySelector(".draw-editor")).not.toBeNull();
    expect(focusedPane().querySelector<HTMLElement>(".vector-read")!.hidden).toBe(false);
    // «Mostra» riporta al testo.
    [...notice.querySelectorAll<HTMLButtonElement>(".vector-notice-action")].find((button) => !button.hidden)!.click();
    await settle();
    expect(paneMode()).toBe("svg-source");
  });

  it("Ctrl E dalla Sorgente porta a Modifica, come nel simulatore", async () => {
    await start();
    await open("casa.svg");
    await run("shell.mode.source");
    await waitFor("l'editor del testo", () => mountedTextEditors().length === 1);
    pressModE();
    await settle();
    expect(paneMode()).toBe("draw");
  });
});

describe("«Apri come sorgente» su un disegno", () => {
  it("mostra il testo, e una modifica lì il disegno la mostra senza rileggere", async () => {
    const host = await start();
    await open("casa.svg");
    const reads = host.atGate("readDocument").filter((call) => call.args[0] === "casa.svg").length;
    await run("shell.pane.split.right");
    await waitFor("due fogli", () => document.querySelectorAll(".draw-surface").length === 2);
    // A destra il testo, a sinistra il disegno.
    await run("shell.doc.source.open");
    expect(await activeTab()).toEqual({ k: "doc", doc: "casa.svg", override: { family: "text", profile: "svg" } });
    const [editor] = mountedTextEditors();
    expect(editor!.state.doc.toString()).toBe(HOUSE);
    const at = editor!.state.doc.toString().indexOf("  </g>");
    editor!.dispatch({ changes: { from: at, insert: '    <ellipse id="o5e6f7a8b" cx="300" cy="200" rx="20" ry="10"/>\n' } });
    await settle();
    const [drawing] = panes().filter((pane) => pane.querySelector(".draw-surface"));
    expect(painted(drawing!)).toEqual(["o1a2b3c4d", "o5e6f7a8b"]);

    // Il ritorno: il disegno c'è già, sulla stessa sessione.
    await run("shell.doc.source.close");
    await loaded();
    expect(await activeTab()).toEqual({ k: "doc", doc: "casa.svg" });
    expect(painted(focusedPane())).toEqual(["o1a2b3c4d", "o5e6f7a8b"]);
    expect(host.atGate("readDocument").filter((call) => call.args[0] === "casa.svg")).toHaveLength(reads);
    await waitFor("la modifica arriva al disco", () => (last(written(host, "casa.svg")) ?? "").includes("o5e6f7a8b"));
  });

  it("la scelta resta dopo un riavvio, e non passa alle altre linguette", async () => {
    const host = await start();
    await open("casa.svg");
    await run("shell.doc.source.open");
    await open("albero.svg");
    expect(paneMode(), "l'altro disegno si apre come disegno").toBe("draw");
    await open("Benvenuto.md");
    await waitFor("il layout si salva", () =>
      JSON.stringify(last(host.atGate("setViewState"))?.args ?? []).includes("Benvenuto.md"));

    activeStop?.();
    activeStop = null;
    await start(host);
    const layout = await import("./state/layout");
    const tabs = layout.activePane().tabs;
    // La nota di benvenuto è la linguetta che la shell apre all'avvio.
    expect(tabs).toEqual([
      { k: "doc", doc: "Benvenuto.md" },
      { k: "doc", doc: "casa.svg", override: { family: "text", profile: "svg" } },
      { k: "doc", doc: "albero.svg" },
    ]);
    await open("casa.svg");
    expect(focusedPane().querySelector(".vector-surface")).toBeNull();
    expect(mountedTextEditors()[0]!.state.doc.toString()).toBe(HOUSE);
    await open("albero.svg");
    expect(focusedPane().querySelector(".vector-surface")).not.toBeNull();
  });
});

describe("la modalità di un disegno", () => {
  // Come `MODE[id] || 'visualizzazione'` del simulatore (`svg-view.js` 530):
  // la scelta è di quel disegno, gli altri si aprono in Visualizzazione.
  it("Mod-E porta in Modifica solo quel disegno, e il disegno la ritrova", async () => {
    await start();
    await openAsIs("casa.svg");
    expect(paneMode()).toBe("read");
    pressModE();
    await settle();
    await waitFor("casa in Modifica", () => paneMode() === "draw");
    await openAsIs("albero.svg");
    expect(paneMode(), "un altro disegno si apre in Visualizzazione").toBe("read");
    await openAsIs("casa.svg");
    expect(paneMode(), "casa ritrova la sua Modifica").toBe("draw");
  });

  it("aprire un disegno dopo averne creato uno lo dà in Visualizzazione", async () => {
    await start();
    const { api } = await import("./host/ipc");
    const { deliverOutcome } = await import("./ui/palette");
    const { paletteHost } = await import("./state/palette-host");
    const outcome = await api.invokeCommand("drawing.create", { name: "Nuovo" }, "apply");
    expect(outcome.undo, "la creazione si disfa, come nel kernel").not.toBeNull();
    await deliverOutcome(outcome, paletteHost, "drawing.create");
    await settle();
    await loaded();
    await waitFor("il disegno nuovo in Modifica", () => paneMode() === "draw");
    await openAsIs("casa.svg");
    expect(paneMode()).toBe("read");
  });

  it("dopo un riavvio un disegno lasciato in Modifica si riapre in Visualizzazione", async () => {
    const host = await start();
    await open("casa.svg");
    expect(paneMode()).toBe("draw");
    await openAsIs("Benvenuto.md");
    await waitFor("il layout si salva", () =>
      JSON.stringify(last(host.atGate("setViewState"))?.args ?? []).includes("Benvenuto.md"));
    activeStop?.();
    activeStop = null;
    await start(host);
    await openAsIs("casa.svg");
    expect(paneMode()).toBe("read");
  });
});

describe("«Apri come sorgente accanto» su un disegno", () => {
  it("il disegno resta a sinistra, il testo si apre a destra, e ogni gesto si legge nel testo", async () => {
    const host = await start();
    await open("casa.svg");
    const reads = host.atGate("readDocument").filter((call) => call.args[0] === "casa.svg").length;
    await run("shell.doc.source.side");
    const [left, right] = panes();
    expect(left!.querySelector(".draw-surface")).not.toBeNull();
    expect(right!.querySelector(".draw-surface")).toBeNull();
    expect(right!.classList.contains("focus")).toBe(true);
    expect(right!.dataset.mode, "il testo senza anteprima: la resa è il disegno accanto").toBe("source");
    expect(right!.contains(document.activeElement)).toBe(true);
    const [editor] = mountedTextEditors();
    expect(editor!.state.doc.toString()).toBe(HOUSE);

    drawRect(left);
    await settle();
    expect(editor!.state.doc.toString().match(/<rect /g)).toHaveLength(2);
    await waitFor("il rettangolo arriva al disco", () => written(host, "casa.svg").length === 1);
    undo(left);
    await settle();
    expect(editor!.state.doc.toString()).toBe(HOUSE);
    await waitFor("il disco torna com'era", () => last(written(host, "casa.svg")) === HOUSE);
    expect(host.atGate("readDocument").filter((call) => call.args[0] === "casa.svg")).toHaveLength(reads);
  });

  it("rotto il testo a destra, «Sorgente» a sinistra dice che il disegno resta all'ultima versione buona", async () => {
    const host = await start();
    await open("casa.svg");
    await run("shell.doc.source.side");
    const [left] = panes();
    const [editor] = mountedTextEditors();
    const at = editor!.state.doc.toString().indexOf("  </g>");
    editor!.dispatch({ changes: { from: at, insert: "    <rect\n" } });
    await settle();
    [...left!.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Sorgente")!.click();
    const said = (): string => left!.querySelector(".vector-source-error-text")?.textContent ?? "";
    await waitFor("la riga dell'errore", () => said() !== "");
    expect(said()).toMatch(/^Riga \d+: .+\. Il disegno resta all'ultima versione buona\.$/);
    // Il salvataggio in attesa finirebbe nell'host della prova dopo.
    await waitFor("il testo scritto arriva al disco", () => (last(written(host, "casa.svg")) ?? "").includes("    <rect\n"));
  });
});

// Le risposte del motore alla copia, come nel banco delle righe per un disegno in
// sola lettura (`tests/famiglie/nucleo/sola-lettura.svg`): la copia non cambia il
// file, e le letture degli appunti passano. Nell'app un disegno in sola lettura
// si apre come immagine inerte (`surface.ts`), senza il Completo: qui il Completo è
// su un disegno modificabile, con le risposte che il motore dà alla copia.
const SVG_COPIA =
  '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50" viewBox="0 0 100 50">\n  <rect x="0" y="0" width="100" height="50" fill="#000000"/>\n</svg>\n';
const PNG_COPIA = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
const COPIA_IN_SOLA_LETTURA: DrawingFake = {
  comando: (request, copia) => {
    const esito = (extra: Partial<DrawingOutcome>): DrawingOutcome => ({
      revision: copia.revision,
      preview: null,
      ops: null,
      selection: [...request.selection],
      losses: [],
      refused: null,
      frame: null,
      ...extra,
    });
    switch (request.id) {
      case "disegno.famiglia.prepara":
        return esito({ reading: { stato: "pronta" } });
      // Ctrl+A col motore è il suo «Seleziona tutto», come in VectorCraft.
      case "disegno.select.all":
        return esito({ selection: ["o1a2b3c4d"] });
      case "disegno.edit.copy":
        return esito({ refused: "empty" });
      case "disegno.clipboard.flavours":
        return esito({ reading: { flavours: ["text/plain", "image/svg+xml", "image/png"] } });
      case "disegno.clipboard.exportSvg":
        return esito({ reading: { svg: SVG_COPIA } });
      case "disegno.clipboard.exportPng":
        return esito({ reading: { dataBase64: PNG_COPIA, width: 100, height: 50, warnings: [] } });
      case "disegno.clipboard.exportText":
        return esito({ reading: { text: null } });
      default:
        return esito({ refused: "unsupported" });
    }
  },
};

describe("gli appunti del Completo con Ctrl+C", () => {
  it("Ctrl+C copia: SVG, PNG e testo del motore arrivano agli appunti di sistema", async () => {
    // Lo spazio è il Completo, come nei casi del Completo qui sopra.
    await start(createFakeHost({ file: VAULT, draw: true, settings: [drawWorkspace("full", "default")], drawing: COPIA_IN_SOLA_LETTURA }));
    await open("casa.svg");
    // La colonna del Completo c'è solo quando il suo modulo è montato, e con lui gli appunti del motore.
    await waitFor("la colonna del Completo", () => tools().join(",") === COLUMN_TOOLS_COMPLETO.join(","));
    // Dopo l'avvio, così il modulo degli appunti è quello dell'app.
    const { declareClipboard } = await import("./platform/clipboard");
    const scritti: Record<string, Blob>[] = [];
    const ritira = declareClipboard(() => Promise.resolve(), {
      write: (contenuto) => {
        scritti.push({ ...contenuto } as Record<string, Blob>);
        return Promise.resolve();
      },
      read: () => Promise.resolve([]),
      supports: (tipo) => tipo === "text/plain" || tipo === "image/svg+xml" || tipo === "image/png",
    });
    try {
      focusedPane().querySelector<HTMLElement>(".draw-surface")!.focus();
      press("a", { ctrlKey: true });
      await settle();
      // Ctrl+C: il browser manda l'evento di copia sulla superficie.
      focusedPane()
        .querySelector<HTMLElement>(".draw-surface")!
        .dispatchEvent(new ClipboardEvent("copy", { bubbles: true, cancelable: true, clipboardData: new DataTransfer() }));
      await waitFor("la copia arriva agli appunti di sistema", () => scritti.length === 1);
      expect(await scritti[0]!["image/svg+xml"]!.text()).toBe(SVG_COPIA);
      expect(await scritti[0]!["text/plain"]!.text()).toBe(SVG_COPIA);
      expect(scritti[0]!["image/png"]!.type).toBe("image/png");
    } finally {
      ritira();
    }
  });
});

describe("uno screenshot incollato", () => {
  it("si annota, e il file su disco resta uno, con l'immagine dentro", async () => {
    // happy-dom non decodifica immagini: il browser dice soltanto le misure.
    vi.stubGlobal("createImageBitmap", async () => ({ width: 120, height: 80, close() {} }));
    try {
      // Lo screenshot entra nel Semplice, dove l'immagine si incolla da sé. Nel
      // Completo l'incolla passa dal motore (K6 T11), e il banco finto non ha
      // ancora `clipboard.importImage`: lì la prova è `appunti.test.ts`.
      const host = await start(createFakeHost({ file: VAULT, draw: true, settings: [drawWorkspace("simple")] }));
      await open("casa.svg");
      expect(workspace()).toBe("simple");
      const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
      const data = new DataTransfer();
      data.items.add(new File([png], "schermata.png", { type: "image/png" }));
      const paste = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data });
      focusedPane().querySelector<HTMLElement>(".draw-surface")!.dispatchEvent(paste);
      expect(paste.defaultPrevented).toBe(true);
      await waitFor("l'immagine arriva al disco", () => written(host, "casa.svg").length === 1);
      const [pasted] = written(host, "casa.svg");
      expect(pasted).toMatch(/<image id="[^"]+" x="[^"]+" y="[^"]+" width="120" height="80" href="data:image\/png;base64,iVBORw0KGgoAAAAN"\/>/);
      // Sopra l'immagine si disegna: il rettangolo viene dopo.
      drawRect();
      await waitFor("l'annotazione arriva al disco", () => written(host, "casa.svg").length === 2);
      const annotated = last(written(host, "casa.svg"))!;
      expect(annotated.indexOf("<image ")).toBeGreaterThan(-1);
      expect(annotated.lastIndexOf("<rect ")).toBeGreaterThan(annotated.indexOf("<image "));
      // Nessun allegato accanto: l'immagine è nel file.
      expect(host.atGate("resourceWrite")).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("lo spazio e la griglia del disegno", () => {
  it("lo spazio di lavoro si sceglie nelle impostazioni del vault, e vale subito nel disegno aperto", async () => {
    const host = await start(createFakeHost({ file: VAULT, draw: true, settings: [drawWorkspace("full", "default")] }));
    await open("casa.svg");
    const editor = focusedPane().querySelector(".draw-editor");
    // La colonna del Completo c'è quando il suo modulo è montato: prima c'è quella semplice.
    // Qui il motore non c'è: restano gli strumenti di Fub.
    await waitFor("la colonna del Completo", () => tools().join(",") === COLUMN_TOOLS_COMPLETO_SENZA_MOTORE.join(","));

    await host.module.api.setSetting("draw.workspace", "simple");
    await waitFor("il Semplice", () => workspace() === "simple");
    expect(tools()).toEqual(COLUMN_TOOLS);
    expect(focusedPane().querySelector(".draw-editor"), "lo stesso editor, non uno nuovo").toBe(editor);

    await host.module.api.setSetting("draw.workspace", "full");
    await waitFor("il Completo", () => workspace() === "full");
    // Lo spazio cambia gli strumenti, non il disegno.
    expect(written(host, "casa.svg")).toEqual([]);
    expect(host.files()["casa.svg"]).toBe(HOUSE);
  });

  it("dal Completo, Ctrl+K collega l'oggetto scelto a una nota del vault, e Alt+Invio la apre", async () => {
    const host = await start(createFakeHost({ file: VAULT, draw: true, settings: [drawWorkspace("full", "default")] }));
    await open("casa.svg");
    await waitFor("il Completo", () => workspace() === "full");
    const sheet = focusedPane().querySelector<HTMLElement>(".draw-surface")!;
    sheet.focus();
    press("a", { ctrlKey: true });
    press("k", { ctrlKey: true });

    await waitFor("l'elenco delle note", () => document.querySelector('.shell-dialog input[role="combobox"]') !== null);
    const filter = document.querySelector<HTMLInputElement>('.shell-dialog input[role="combobox"]')!;
    const offeredNotes = [...document.querySelectorAll('.shell-dialog [role="option"]')].map((option) => option.textContent ?? "");
    expect(offeredNotes.some((option) => option.includes("Benvenuto.md"))).toBe(true);
    expect(offeredNotes.some((option) => option.includes("casa.svg")), "il disegno stesso non c'è").toBe(false);
    filter.value = "Benvenuto";
    filter.dispatchEvent(new Event("input"));
    press("Enter");

    await waitFor("il collegamento arriva al disco", () => written(host, "casa.svg").length === 1);
    expect(written(host, "casa.svg")[0]).toMatch(/<a [^>]*href="Benvenuto\.md"[^>]*>\s*<rect id="o1a2b3c4d"/);
    await waitFor("il fuoco torna al foglio", () => document.activeElement === sheet);
    press("Enter", { altKey: true });
    await waitFor("la nota si apre", () => focusedPane().querySelector(".vector-surface") === null);
    expect(await activeTab()).toMatchObject({ k: "doc", doc: "Benvenuto.md" });
  });

  it("la griglia scelta resta per i disegni aperti dopo, anche dopo un riavvio, e non entra nel vault", async () => {
    const host = await start(createFakeHost({ file: VAULT, draw: true, settings: [drawWorkspace("full", "default")] }));
    await open("casa.svg");
    await waitFor("il Completo", () => workspace() === "full");
    focusedPane().querySelector<HTMLElement>(".draw-surface")!.focus();
    expect(gridShown()).toBe(false);
    press("#");
    expect(gridShown()).toBe(true);
    await waitFor("la griglia si ricorda", () => host.atGate("setViewState").some((call) => call.args[0] === "draw.grid"));
    expect(await host.module.api.viewState("draw.grid")).toEqual({ shown: true, snap: false, step: 20, steps: {}, panel: null, bar: true, shapes: true, closed: [], twist: true, taps: true, pen: DEFAULT_CURVE });

    await open("albero.svg");
    expect(await activeTab()).toMatchObject({ k: "doc", doc: "albero.svg" });
    expect(gridShown(), "il disegno aperto dopo").toBe(true);
    // Né i disegni né le impostazioni del vault cambiano.
    expect(host.atGate("setSetting")).toEqual([]);
    expect(written(host, "casa.svg")).toEqual([]);
    expect(written(host, "albero.svg")).toEqual([]);

    activeStop?.();
    activeStop = null;
    await start(host);
    await open("albero.svg");
    await waitFor("la griglia ricordata dopo il riavvio", () => gridShown());
  });
});

describe("le immagini del vault nel disegno", () => {
  it("dal Completo, Ctrl+I ne sceglie una con la miniatura, il disegno la scrive per riferimento e la Lettura la mostra", async () => {
    // happy-dom non decodifica immagini e non dice che cosa si vede.
    vi.stubGlobal("createImageBitmap", async () => ({ width: 64, height: 48, close() {} }));
    vi.stubGlobal("IntersectionObserver", undefined);
    const created = vi.spyOn(URL, "createObjectURL");
    try {
      const host = await start(createFakeHost({ file: { ...VAULT, "immagini/gatto.jpg": "jpg" }, draw: true, settings: [drawWorkspace("full", "default")] }));
      await open("casa.svg");
      await waitFor("il Completo", () => workspace() === "full");
      const sheet = focusedPane().querySelector<HTMLElement>(".draw-surface")!;
      sheet.focus();
      press("i", { ctrlKey: true });

      await waitFor("l'elenco delle immagini", () => document.querySelector('.shell-dialog input[role="combobox"]') !== null);
      // Le immagini e basta: né i disegni, né le note, né gli altri file.
      const options = [...document.querySelectorAll('.shell-dialog [role="option"]')];
      expect(options.map((option) => [option.querySelector(".palette-title")!.textContent, option.querySelector(".palette-scope")!.textContent])).toEqual([
        ["foto", "foto.png"],
        ["gatto", "immagini/gatto.jpg"],
      ]);
      await waitFor("le miniature", () => [...document.querySelectorAll<HTMLImageElement>(".shell-dialog .palette-thumb")].every((thumb) => thumb.getAttribute("src")));
      expect(formatIssues(checkAccessibility(document.querySelector<HTMLElement>(".shell-dialog")!))).toBe("");
      const filter = document.querySelector<HTMLInputElement>('.shell-dialog input[role="combobox"]')!;
      filter.value = "gatto";
      filter.dispatchEvent(new Event("input"));
      press("Enter");

      await waitFor("l'immagine arriva al disco", () => written(host, "casa.svg").length === 1);
      expect(written(host, "casa.svg")[0]).toMatch(/<image id="[^"]+" x="[^"]+" y="[^"]+" width="64" height="48" href="immagini\/gatto\.jpg"\/>/);
      // Il vault non cambia: l'immagine c'era già.
      expect(host.atGate("resourceWrite")).toEqual([]);
      // Entrata, l'immagine chiede che cosa mostra, col fuoco nel campo: Invio
      // scrive la descrizione in un passo suo, e il fuoco torna al foglio.
      await waitFor("la barra chiede la descrizione", () => document.activeElement?.classList.contains("draw-describe-input") === true);
      (document.activeElement as HTMLInputElement).value = "Un gatto sul divano";
      press("Enter");
      await waitFor("la descrizione arriva al disco", () => written(host, "casa.svg").length === 2);
      expect(written(host, "casa.svg")[1]).toMatch(/<image [^>]*href="immagini\/gatto\.jpg"[^>]*>\s*<title>Un gatto sul divano<\/title>\s*<\/image>/);
      await waitFor("il fuoco torna al foglio", () => document.activeElement === sheet);
      // Il foglio la mostra dal vault.
      await waitFor("il foglio apre l'immagine", () => {
        const image = focusedPane().querySelector(".draw-surface image[data-scene-id]");
        return image !== null && host.atGate("resourceOpen").some((call) => call.args[0] === "immagini/gatto.jpg") && !image.getAttribute("href")!.startsWith("data:");
      });

      pressModE();
      await waitFor("la Lettura", () => paneMode() === "read");
      const shownSvg = async (): Promise<string[]> =>
        Promise.all(created.mock.calls.map(([blob]) => blob as Blob).filter((blob) => blob.type === "image/svg+xml").map((blob) => blob.text()));
      let texts: string[] = [];
      await waitFor("la Lettura mostra i byte dell'immagine", () => {
        void shownSvg().then((all) => (texts = all));
        return texts.some((text) => text.includes(`href="data:image/jpeg;base64,${btoa("jpg")}"`));
      });
      // Il file resta per riferimento.
      expect(host.files()["casa.svg"]).toContain('href="immagini/gatto.jpg"');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("«Esporta…» su un disegno", () => {
  const withExport = () => createFakeHost({ file: VAULT, draw: true, commands: [EXPORT_RUN] });
  /// Le voci di «Esporta ▸» nel menu del riquadro a fuoco, coi loro bottoni.
  const exportEntries = async (): Promise<{ labels: string[]; entries: HTMLButtonElement[] }> => {
    const { t } = await import("./i18n/strings");
    focusedPane().querySelector<HTMLButtonElement>("[data-pane-menu]")!.click();
    await settle();
    const top = [...document.querySelectorAll<HTMLButtonElement>("#context-menu button")];
    top.find((button) => button.querySelector(".menu-label")?.textContent === t("pane.menu.export"))!.click();
    await settle();
    const entries = [...document.querySelectorAll<HTMLButtonElement>(".context-submenu button")];
    return { labels: entries.map((button) => button.querySelector(".menu-label")?.textContent ?? ""), entries };
  };
  const choices = () => [...document.querySelectorAll<HTMLElement>(".shell-dialog [role=option]")];
  const requests = (host: FakeHost) => host.atGate("invokeCommand")
    .filter((call) => call.args[0] === "export.run")
    .map((call) => JSON.parse(String((call.args[1] as { request_json: string }).request_json)) as unknown);

  it("c'è sui disegni, anche su quelli che si guardano soltanto, e altrove no", async () => {
    await start(withExport());
    await open("casa.svg");
    expect(await offered(EXPORT_COMMANDS)).toEqual(EXPORT_COMMANDS);
    await open("logo.svg");
    expect(await offered(EXPORT_COMMANDS), "un SVG estraneo").toEqual(EXPORT_COMMANDS);
    for (const doc of ["lavagna.canvas", "foto.png"]) {
      await open(doc);
      expect(await offered(EXPORT_COMMANDS), doc).toEqual([]);
    }
  });

  it("in fondo al menu del riquadro: «Affianca la Lettura» spenta col motivo, e «Collega il riquadro»", async () => {
    await start(withExport());
    const { t } = await import("./i18n/strings");
    await open("casa.svg");
    focusedPane().querySelector<HTMLButtonElement>("[data-pane-menu]")!.click();
    await settle();
    const buttons = [...document.querySelectorAll<HTMLButtonElement>("#context-menu button")];
    const labelOf = (button: HTMLButtonElement) => button.querySelector(".menu-label")?.textContent ?? "";
    const beside = buttons.find((button) => labelOf(button) === t("commands.pane.reading_beside"))!;
    expect(beside, "Affianca la Lettura").toBeDefined();
    expect(beside.disabled || beside.getAttribute("aria-disabled") === "true").toBe(true);
    expect(beside.querySelector(".menu-description")?.textContent).toBe(t("pane.menu.reading_beside_off"));
    expect(buttons.some((button) => labelOf(button) === t("commands.pane.link"))).toBe(true);
  });

  /// Le voci della nota stanno in cima al menu del riquadro, una per il PDF e
  /// una per gli altri formati (UX-210): niente sottomenu «Esporta ▸».
  const noteEntry = async (label: string): Promise<HTMLButtonElement> => {
    focusedPane().querySelector<HTMLButtonElement>("[data-pane-menu]")!.click();
    await settle();
    return [...document.querySelectorAll<HTMLButtonElement>("#context-menu button")]
      .find((button) => button.querySelector(".menu-label")?.textContent === label)!;
  };

  it("una nota offre l'HTML da «Esporta…» e il PDF una volta sola, dal menu del riquadro", async () => {
    const host = await start(withExport());
    const { t } = await import("./i18n/strings");
    await open("Benvenuto.md");
    expect(await offered(EXPORT_COMMANDS)).toEqual(EXPORT_COMMANDS);
    const other = await noteEntry(t("pane.menu.export_more"));
    expect(other.querySelector(".menu-description")?.textContent)
      .toBe(`${t("markdown.export.html")}, ${t("markdown.export.html_comments")}`);
    const pdf = [...document.querySelectorAll("#context-menu .menu-label")].filter((label) => /PDF/.test(label.textContent ?? ""));
    expect(pdf.map((label) => label.textContent)).toEqual([t("pane.export_pdf")]);
    other.click();
    // I puntini promettono una domanda: anche con un formato solo si sceglie,
    // e il PDF, che nel menu ha la sua voce, qui non si ripete (UX-617).
    await waitFor("la scelta del formato si apre", () => choices().length > 0);
    expect(requests(host)).toEqual([]);
    expect(choices().map((li) => li.querySelector(".palette-title")?.textContent)).toEqual([
      t("markdown.export.html"),
      t("markdown.export.html_comments"),
    ]);
    choices()[0]!.click();
    await waitFor("l'export è chiesto", () => requests(host).length === 1);
    expect(requests(host)).toEqual([
      { target: "importers.html", selection: { kind: "documents", value: ["Benvenuto.md"] }, options: {} },
    ]);
  });

  it("«Esporta…» dalla palette chiede il formato fra PDF e HTML, e la volta dopo parte dall'ultimo scelto (UX-617)", async () => {
    const host = await start(withExport());
    const { t } = await import("./i18n/strings");
    await open("Benvenuto.md");
    await run("shell.doc.export");
    await waitFor("la scelta del formato si apre", () => choices().length > 0);
    expect(requests(host), "niente export prima della scelta").toEqual([]);
    expect(document.querySelector(".shell-dialog")?.textContent).toContain(t("document.export.title", { doc: "Benvenuto" }));
    const titles = () => choices().map((li) => li.querySelector(".palette-title")?.textContent);
    const selected = () => choices().find((li) => li.getAttribute("aria-selected") === "true")?.querySelector(".palette-title")?.textContent;
    expect(titles()).toEqual([
      t("document.export.pdf"),
      t("markdown.export.html"),
      t("markdown.export.html_comments"),
    ]);
    expect(selected(), "la prima volta il PDF, come nel menu").toBe(t("document.export.pdf"));
    choices()[1]!.click();
    await waitFor("l'export è chiesto", () => requests(host).length === 1);
    expect(requests(host)).toEqual([
      { target: "importers.html", selection: { kind: "documents", value: ["Benvenuto.md"] }, options: {} },
    ]);
    await run("shell.doc.export");
    await waitFor("la scelta si riapre", () => choices().length > 0);
    expect(selected(), "l'ultimo formato usato").toBe(t("markdown.export.html"));
    choices()[2]!.click();
    await waitFor("l'export con i commenti è chiesto", () => requests(host).length === 2);
    expect(requests(host)[1]).toMatchObject({ target: "importers.html", options: { comments: true } });
    await run("shell.doc.export");
    await waitFor("la scelta si riapre ancora", () => choices().length > 0);
    expect(selected(), "lo stesso target con altre opzioni è un'altra voce").toBe(t("markdown.export.html_comments"));
    // Esc: nessun export in più.
    document.querySelector<HTMLElement>(".shell-dialog .palette-input")!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await settle();
    expect(choices()).toEqual([]);
    expect(requests(host)).toHaveLength(2);
  });

  it("«Esporta…» dalla palette, scelto il PDF, apre lo spazio «Esporta in PDF» senza un secondo dialogo (UX-617)", async () => {
    const host = await start(withExport());
    await open("Benvenuto.md");
    await run("shell.doc.export");
    await waitFor("la scelta del formato si apre", () => choices().length > 0);
    choices()[0]!.click();
    await waitFor("lo spazio si apre", () => document.querySelector(".export-space") !== null);
    expect(document.querySelector(".shell-dialog")).toBeNull();
    expect(requests(host)).toEqual([]);
    document.querySelector<HTMLButtonElement>(".export-back")!.click();
  });

  it("«Esporta in PDF…» di una nota apre lo spazio «Esporta in PDF», non il vecchio PDF di solo testo", async () => {
    const host = await start(withExport());
    const { t } = await import("./i18n/strings");
    await open("Benvenuto.md");
    (await noteEntry(t("pane.export_pdf"))).click();
    await waitFor("lo spazio si apre", () => document.querySelector(".export-space") !== null);
    expect(requests(host)).toEqual([]);
    document.querySelector<HTMLButtonElement>(".export-back")!.click();
    expect(document.querySelector(".export-space")).toBeNull();
  });

  it("senza `export.run` nel kernel non c'è", async () => {
    await start();
    await open("casa.svg");
    expect(await offered(EXPORT_COMMANDS)).toEqual([]);
  });

  it("dalla finestra, salva prima l'ultimo gesto e apre il centro attività", async () => {
    const host = await start(withExport());
    await open("casa.svg");
    drawRect();
    // Il salvataggio aspetta il suo debounce: l'export non lo aspetta, lo fa
    // partire.
    expect(written(host, "casa.svg")).toEqual([]);
    expect(document.getElementById("activity-panel")!.hidden).toBe(true);
    await run("shell.doc.export");
    await waitFor("la finestra si apre", () => document.querySelector(".draw-export form") !== null);
    document.querySelector<HTMLFormElement>(".draw-export form")!.requestSubmit();
    await waitFor("l'export è chiesto", () => requests(host).length === 1);
    expect(requests(host)).toEqual([
      { target: "draw.png", selection: { kind: "documents", value: ["casa.svg"] }, options: { background: "paper", scope: "drawing", scale: 2 } },
    ]);
    const saved = host.calls.findIndex((call) => call.gate === "writeDocument" && call.args[0] === "casa.svg");
    const asked = host.calls.findIndex((call) => call.gate === "invokeCommand" && !NOTE_TYPE_READS.has(String(call.args[0])));
    expect(saved).toBeGreaterThanOrEqual(0);
    expect(asked).toBeGreaterThan(saved);
    expect(written(host, "casa.svg")[0]!.match(/<rect /g)).toHaveLength(2);
    await waitFor("il centro attività si apre", () => !document.getElementById("activity-panel")!.hidden);
    // Il fuoco resta sul disegno.
    expect(focusedPane().contains(document.activeElement)).toBe(true);
  });

  it("dal menu del riquadro ogni formato è una voce di «Esporta ▸»", async () => {
    const host = await start(withExport());
    const { t } = await import("./i18n/strings");
    await open("casa.svg");
    const { labels, entries } = await exportEntries();
    expect(labels.slice(0, 2)).toEqual([t("pane.menu.export_as", { what: "PNG" }), t("pane.menu.export_as", { what: "PDF" })]);
    entries[0]!.click();
    await waitFor("l'export è chiesto", () => requests(host).length === 1);
    expect(requests(host)).toEqual([
      { target: "draw.png", selection: { kind: "documents", value: ["casa.svg"] }, options: {} },
    ]);
  });

  it("dal Completo apre la finestra «Esporta», e manda le sue scelte", async () => {
    const host = await start(createFakeHost({ file: VAULT, draw: true, commands: [EXPORT_RUN], settings: [drawWorkspace("full", "default")] }));
    const { t } = await import("./i18n/strings");
    await open("casa.svg");
    await waitFor("il Completo", () => workspace() === "full");
    await run("shell.doc.export");
    await waitFor("la finestra si apre", () => document.querySelector(".draw-export form") !== null);
    expect(choices(), "non la scelta del formato").toEqual([]);
    const option = (label: string): HTMLInputElement =>
      [...document.querySelectorAll<HTMLLabelElement>(".draw-export label.draw-export-option")].find((each) => each.textContent === label)!.querySelector("input")!;
    option("PDF").checked = true;
    option("PDF").dispatchEvent(new Event("change", { bubbles: true }));
    document.querySelector<HTMLFormElement>(".draw-export form")!.requestSubmit();
    await waitFor("l'export è chiesto", () => requests(host).length === 1);
    expect(requests(host)).toEqual([
      { target: "draw.pdf", selection: { kind: "documents", value: ["casa.svg"] }, options: { background: "paper", scope: "drawing" } },
    ]);
    // «Esporta ▸» ha i formati e, dopo, la finestra.
    const { labels } = await exportEntries();
    expect(labels).toEqual([t("pane.menu.export_as", { what: "PNG" }), t("pane.menu.export_as", { what: "PDF" }), t("pane.menu.export_other")]);
  });
});


// La scheda Livelli del Completo (K6 T15, giro 4): l'albero è quello nativo, e occhio, lucchetto e
// rinomina passano dal motore coi numeri che `document.inspect` dà ai livelli. Il motore finto
// conosce il livello `l1` della casa col numero 3, e risponde alle proprietà con le operazioni che
// il motore vero scrive (`crates/fub-disegno/src/famiglie/livelli.rs`).
function livelliFinti(bloccato: boolean): { fake: DrawingFake; chiamate: { id: string; value: unknown }[] } {
  const chiamate: { id: string; value: unknown }[] = [];
  const fake: DrawingFake = {
    comando: (request, copia) => {
      chiamate.push({ id: request.id, value: request.value });
      const esito = (extra: Partial<DrawingOutcome>): DrawingOutcome => ({
        revision: copia.revision,
        preview: null,
        ops: null,
        selection: [...request.selection],
        losses: [],
        refused: null,
        frame: null,
        ...extra,
      });
      switch (request.id) {
        case "disegno.famiglia.prepara":
          return esito({ reading: { stato: "pronta" } });
        case "disegno.document.inspect":
          return esito({ reading: { layers: [{ id: 3, name: "l1", kind: "Layer", visible: true, locked: bloccato, children: [] }] } });
        case "disegno.layer.setProps": {
          const value = request.value as { visible?: boolean; locked?: boolean; name?: string };
          const attrs: Record<string, string | null> = {};
          if (value.visible !== undefined) attrs.display = value.visible ? null : "none";
          if (value.locked !== undefined) attrs["fub:locked"] = value.locked ? "true" : null;
          if (value.name !== undefined) attrs["fub:layer"] = value.name;
          return esito({ ops: JSON.stringify([{ op: "set", id: "l1", attrs }]) });
        }
        case "disegno.layer.duplicate":
          return esito({
            ops: JSON.stringify([
              {
                op: "batch",
                ops: [
                  { op: "add", parent: "#root", pos: { after: "l1" }, elem: { tag: "g", attrs: { id: "l00000000", "fub:layer": "Livello 1 copia" }, children: [] } },
                  { op: "add", parent: "l00000000", pos: { last: true }, elem: { tag: "path", attrs: { d: "M60 60 L140 60 L140 120 L60 120 Z", id: "o00000001" } } },
                ],
              },
            ]),
          });
        case "disegno.layer.clippingMask.toggle":
          return esito({
            ops: JSON.stringify([
              {
                op: "batch",
                ops: [
                  {
                    op: "add",
                    parent: "#root",
                    pos: { first: true },
                    elem: {
                      tag: "defs",
                      attrs: { id: "fub-defs" },
                      children: [
                        {
                          tag: "clipPath",
                          attrs: { id: "r00000000", "fub:role": "private", clipPathUnits: "userSpaceOnUse" },
                          children: [{ tag: "path", attrs: { d: "M60 60 L140 60 L140 120 L60 120 Z", fill: "#000000", id: "r00000001" } }],
                        },
                      ],
                    },
                  },
                  { op: "remove", target: "o1a2b3c4d" },
                  { op: "set", id: "l1", attrs: { "clip-path": "url(#r00000000)" } },
                ],
              },
            ]),
          });
        case "disegno.layer.newSublayer":
          return esito({
            ops: JSON.stringify([{ op: "add", parent: "l1", pos: { last: true }, elem: { tag: "g", attrs: { id: "l00000000", "fub:layer": "Livello 2" }, children: [] } }]),
          });
        default:
          return esito({ refused: "unsupported" });
      }
    },
  };
  return { fake, chiamate };
}

/// La riga del livello `l1` nella scheda Livelli dell'ispettore.
const rigaLivello = (): HTMLElement | null => document.querySelector<HTMLElement>('.draw-object[data-key="l1"]');

/// Apre la scheda Livelli e aspetta la riga del livello `l1`.
async function schedaLivelli(): Promise<HTMLElement> {
  const { selectInspectorTab } = await import("./ui/views");
  await waitFor("la scheda Livelli", () => selectInspectorTab("draw.layers"));
  await waitFor("la riga del livello", () => rigaLivello() !== null);
  return rigaLivello()!;
}

describe("la scheda Livelli del Completo", () => {
  it("l'occhio di un livello passa dal motore col suo numero, e il file lo scrive", async () => {
    const { fake, chiamate } = livelliFinti(false);
    const host = await start(createFakeHost({ file: VAULT, draw: true, settings: [drawWorkspace("full", "default")], drawing: fake }));
    await open("casa.svg");
    // La porta dei livelli c'è col Completo montato, come la sua colonna.
    await waitFor("la colonna del Completo", () => tools().join(",") === COLUMN_TOOLS_COMPLETO.join(","));
    await schedaLivelli();
    rigaLivello()!.querySelector<HTMLElement>('[data-sign="hide"]')!.click();
    await waitFor("il livello nascosto arriva al disco", () => written(host, "casa.svg").length === 1);
    expect(written(host, "casa.svg")[0]).toMatch(/<g id="l1" fub:layer="Livello 1" display="none">/);
    expect(chiamate.filter((c) => c.id === "disegno.layer.setProps")).toEqual([{ id: "disegno.layer.setProps", value: { ids: [3], visible: false } }]);
    expect(chiamate.map((c) => c.id)).toContain("disegno.document.inspect");
  });

  it("un livello bloccato non si rinomina nel Completo: il doppio clic non apre il nome", async () => {
    const bloccata = { ...VAULT, "casa.svg": HOUSE.replace('fub:layer="Livello 1"', 'fub:layer="Livello 1" fub:locked="true"') };
    const { fake, chiamate } = livelliFinti(true);
    const host = await start(createFakeHost({ file: bloccata, draw: true, settings: [drawWorkspace("full", "default")], drawing: fake }));
    await open("casa.svg");
    await waitFor("la colonna del Completo", () => tools().join(",") === COLUMN_TOOLS_COMPLETO.join(","));
    await schedaLivelli();
    rigaLivello()!.querySelector(".draw-object-label")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    await settle();
    expect(document.querySelector(".draw-object-rename")).toBeNull();
    expect(chiamate.filter((c) => c.id === "disegno.layer.setProps")).toEqual([]);
    expect(written(host, "casa.svg")).toEqual([]);
    // Il lucchetto si toglie anche bloccato, dal motore; poi il doppio clic apre il nome.
    rigaLivello()!.querySelector<HTMLElement>('[data-sign="lock"]')!.click();
    await waitFor("il livello sbloccato arriva al disco", () => written(host, "casa.svg").length === 1);
    expect(written(host, "casa.svg")[0]).toMatch(/<g id="l1" fub:layer="Livello 1">/);
    expect(chiamate.filter((c) => c.id === "disegno.layer.setProps")).toEqual([{ id: "disegno.layer.setProps", value: { ids: [3], locked: false } }]);
    rigaLivello()!.querySelector(".draw-object-label")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    await waitFor("il campo del nome", () => document.querySelector(".draw-object-rename") !== null);
  });

  it("Duplica nel menu dei livelli passa dal motore: la copia va sopra e si disegna lì", async () => {
    const { fake, chiamate } = livelliFinti(false);
    const host = await start(createFakeHost({ file: VAULT, draw: true, settings: [drawWorkspace("full", "default")], drawing: fake }));
    await open("casa.svg");
    await waitFor("la colonna del Completo", () => tools().join(",") === COLUMN_TOOLS_COMPLETO.join(","));
    const bottone = (): HTMLButtonElement | null => document.querySelector<HTMLButtonElement>(".draw-objects-menu:not([hidden])");
    await schedaLivelli();
    await waitFor("il bottone dei livelli", () => bottone() !== null);
    bottone()!.click();
    const voci = (): HTMLButtonElement[] => {
      const aperti = document.querySelectorAll<HTMLElement>(".context-menu");
      return aperti.length === 0 ? [] : [...aperti[aperti.length - 1]!.querySelectorAll<HTMLButtonElement>("button")];
    };
    const voce = (frase: string): HTMLButtonElement | undefined => voci().find((each) => each.querySelector(".menu-label")?.textContent === frase);
    await waitFor("la voce Duplica", () => voce("Duplica «Livello 1»") !== undefined);
    // Appiattisci c'è ma, con un livello solo, non serve.
    expect(voce("Appiattisci tutto in «Livello 1»")?.getAttribute("aria-disabled")).toBe("true");
    voce("Duplica «Livello 1»")!.click();
    await waitFor("la copia arriva al disco", () => written(host, "casa.svg").length === 1);
    expect(written(host, "casa.svg")[0]).toMatch(/<g id="l00000000" fub:layer="Livello 1 copia">\s*<path id="o00000001" d="M60 60 L140 60 L140 120 L60 120 Z"\/>/);
    expect(chiamate.filter((c) => c.id === "disegno.layer.duplicate")).toEqual([{ id: "disegno.layer.duplicate", value: { ids: [3] } }]);
    await waitFor("la riga della copia", () => document.querySelector('.draw-object[data-key="l00000000"]') !== null);
  });

  it("Nuovo sottolivello passa dal motore: il livello nuovo sta nel livello corrente, che resta lui", async () => {
    const { fake, chiamate } = livelliFinti(false);
    const host = await start(createFakeHost({ file: VAULT, draw: true, settings: [drawWorkspace("full", "default")], drawing: fake }));
    await open("casa.svg");
    await waitFor("la colonna del Completo", () => tools().join(",") === COLUMN_TOOLS_COMPLETO.join(","));
    const bottone = (): HTMLButtonElement | null => document.querySelector<HTMLButtonElement>(".draw-objects-menu:not([hidden])");
    await schedaLivelli();
    await waitFor("il bottone dei livelli", () => bottone() !== null);
    const voci = (): HTMLButtonElement[] => {
      const aperti = document.querySelectorAll<HTMLElement>(".context-menu");
      return aperti.length === 0 ? [] : [...aperti[aperti.length - 1]!.querySelectorAll<HTMLButtonElement>("button")];
    };
    const voce = (frase: string): HTMLButtonElement | undefined => voci().find((each) => each.querySelector(".menu-label")?.textContent === frase);
    bottone()!.click();
    await waitFor("la voce Nuovo sottolivello", () => voce("Nuovo sottolivello in «Livello 1»") !== undefined);
    // Senza oggetti scelti non c'è niente da raccogliere.
    expect(voce("Raccogli in un nuovo livello")?.getAttribute("aria-disabled")).toBe("true");
    voce("Nuovo sottolivello in «Livello 1»")!.click();
    await waitFor("il sottolivello arriva al disco", () => written(host, "casa.svg").length === 1);
    expect(written(host, "casa.svg")[0]).toMatch(/<g id="l1" fub:layer="Livello 1">[\s\S]*<g id="l00000000" fub:layer="Livello 2">\s*<\/g>\s*<\/g>/);
    expect(chiamate.filter((c) => c.id === "disegno.layer.newSublayer")).toEqual([{ id: "disegno.layer.newSublayer", value: { parent: 3 } }]);
    await waitFor("la riga del sottolivello", () => document.querySelector('.draw-object[data-key="l00000000"]') !== null);
    // Il livello corrente resta quello della radice: il menu elenca i livelli della radice soli.
    bottone()!.click();
    await waitFor("il menu dei livelli", () => voce("Nuovo sottolivello in «Livello 1»") !== undefined);
    expect(voci().filter((each) => each.getAttribute("role") === "menuitemradio").map((each) => each.querySelector(".menu-label")?.textContent)).toEqual(["Livello 1"]);
  });

  it("la maschera di ritaglio del livello passa dal motore; poi la voce dice Rilascia, e su un livello vuoto è spenta", async () => {
    const { fake, chiamate } = livelliFinti(false);
    const host = await start(createFakeHost({ file: VAULT, draw: true, settings: [drawWorkspace("full", "default")], drawing: fake }));
    await open("casa.svg");
    await waitFor("la colonna del Completo", () => tools().join(",") === COLUMN_TOOLS_COMPLETO.join(","));
    const bottone = (): HTMLButtonElement | null => document.querySelector<HTMLButtonElement>(".draw-objects-menu:not([hidden])");
    await schedaLivelli();
    await waitFor("il bottone dei livelli", () => bottone() !== null);
    const voci = (): HTMLButtonElement[] => {
      const aperti = document.querySelectorAll<HTMLElement>(".context-menu");
      return aperti.length === 0 ? [] : [...aperti[aperti.length - 1]!.querySelectorAll<HTMLButtonElement>("button")];
    };
    const voce = (frase: string): HTMLButtonElement | undefined => voci().find((each) => each.querySelector(".menu-label")?.textContent === frase);
    bottone()!.click();
    await waitFor("la voce Crea maschera", () => voce("Crea maschera di ritaglio del livello «Livello 1»") !== undefined);
    expect(voce("Crea maschera di ritaglio del livello «Livello 1»")!.getAttribute("aria-disabled")).not.toBe("true");
    voce("Crea maschera di ritaglio del livello «Livello 1»")!.click();
    await waitFor("il ritaglio arriva al disco", () => written(host, "casa.svg").length === 1);
    const scritto = written(host, "casa.svg")[0]!;
    expect(scritto).toMatch(/<clipPath id="r00000000" fub:role="private" clipPathUnits="userSpaceOnUse">/);
    expect(scritto).toMatch(/<g id="l1" fub:layer="Livello 1" clip-path="url\(#r00000000\)">/);
    expect(scritto).not.toContain('id="o1a2b3c4d"');
    expect(chiamate.filter((c) => c.id === "disegno.layer.clippingMask.toggle")).toEqual([{ id: "disegno.layer.clippingMask.toggle", value: { id: 3 } }]);
    // Ora il livello ritaglia: la stessa voce lo rilascia, anche se il livello non ha più oggetti.
    bottone()!.click();
    await waitFor("la voce Rilascia maschera", () => voce("Rilascia maschera di ritaglio del livello «Livello 1»") !== undefined);
    expect(voce("Rilascia maschera di ritaglio del livello «Livello 1»")!.getAttribute("aria-disabled")).not.toBe("true");
  });

  it("con un gruppo scelto da solo la voce ritaglia il gruppo, non il livello, come in VectorCraft", async () => {
    const conGruppo = {
      ...VAULT,
      "casa.svg": HOUSE.replace(/\n    (<rect[^\n]*)/, '\n    <g id="og1a1a1a1">\n      $1\n    </g>'),
    };
    const { fake, chiamate } = livelliFinti(false);
    const host = await start(createFakeHost({ file: conGruppo, draw: true, settings: [drawWorkspace("full", "default")], drawing: fake }));
    await open("casa.svg");
    await waitFor("la colonna del Completo", () => tools().join(",") === COLUMN_TOOLS_COMPLETO.join(","));
    const bottone = (): HTMLButtonElement | null => document.querySelector<HTMLButtonElement>(".draw-objects-menu:not([hidden])");
    await schedaLivelli();
    const rigaGruppo = (): HTMLElement | null => document.querySelector<HTMLElement>('.draw-object[data-key="og1a1a1a1"]');
    if (rigaGruppo() === null) rigaLivello()!.querySelector<HTMLElement>(".draw-object-twisty")?.click();
    await waitFor("la riga del gruppo", () => rigaGruppo() !== null);
    rigaGruppo()!.querySelector<HTMLElement>(".draw-object-label")!.click();
    await waitFor("il gruppo scelto", () => rigaGruppo()!.getAttribute("aria-selected") === "true");
    const voci = (): HTMLButtonElement[] => {
      const aperti = document.querySelectorAll<HTMLElement>(".context-menu");
      return aperti.length === 0 ? [] : [...aperti[aperti.length - 1]!.querySelectorAll<HTMLButtonElement>("button")];
    };
    const voce = (frase: string): HTMLButtonElement | undefined => voci().find((each) => each.querySelector(".menu-label")?.textContent === frase);
    bottone()!.click();
    await waitFor("la voce del gruppo", () => voce("Crea maschera di ritaglio del gruppo scelto") !== undefined);
    expect(voce("Crea maschera di ritaglio del livello «Livello 1»")).toBeUndefined();
    voce("Crea maschera di ritaglio del gruppo scelto")!.click();
    await waitFor("il comando del gruppo", () => chiamate.some((c) => c.id === "disegno.layer.clippingMask.toggle"));
    expect(chiamate.filter((c) => c.id === "disegno.layer.clippingMask.toggle")).toEqual([{ id: "disegno.layer.clippingMask.toggle", value: {} }]);
    await waitFor("il ritaglio arriva al disco", () => written(host, "casa.svg").length === 1);
  });

  it("su un livello vuoto Crea maschera di ritaglio è spenta e dice perché", async () => {
    const vuota = { ...VAULT, "casa.svg": HOUSE.replace(/\n    <rect[^\n]*/, "") };
    const { fake } = livelliFinti(false);
    await start(createFakeHost({ file: vuota, draw: true, settings: [drawWorkspace("full", "default")], drawing: fake }));
    await open("casa.svg");
    await waitFor("la colonna del Completo", () => tools().join(",") === COLUMN_TOOLS_COMPLETO.join(","));
    const bottone = (): HTMLButtonElement | null => document.querySelector<HTMLButtonElement>(".draw-objects-menu:not([hidden])");
    await schedaLivelli();
    await waitFor("il bottone dei livelli", () => bottone() !== null);
    bottone()!.click();
    const voce = (): HTMLButtonElement | undefined =>
      [...document.querySelectorAll<HTMLButtonElement>(".context-menu button")].find(
        (each) => each.querySelector(".menu-label")?.textContent === "Crea maschera di ritaglio del livello «Livello 1»",
      );
    await waitFor("la voce Crea maschera", () => voce() !== undefined);
    expect(voce()!.getAttribute("aria-disabled")).toBe("true");
    expect(voce()!.textContent).toContain("Il livello è vuoto");
  });

  it("nel Semplice l'albero resta com'era: i livelli non si cambiano, e il motore non sente niente", async () => {
    const { fake, chiamate } = livelliFinti(false);
    const host = await start(createFakeHost({ file: VAULT, draw: true, settings: [drawWorkspace("simple")], drawing: fake }));
    await open("casa.svg");
    await waitFor("il Semplice", () => workspace() === "simple");
    await schedaLivelli();
    // Il Semplice non ha i livelli fra le sue funzioni: la riga si guarda, non si tocca.
    expect(rigaLivello()!.hasAttribute("data-toggles")).toBe(false);
    rigaLivello()!.querySelector<HTMLElement>('[data-sign="hide"]')!.click();
    rigaLivello()!.querySelector(".draw-object-label")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    await settle();
    expect(document.querySelector(".draw-object-rename")).toBeNull();
    expect(written(host, "casa.svg")).toEqual([]);
    expect(chiamate.filter((c) => c.id.startsWith("disegno.layer.") || c.id === "disegno.document.inspect")).toEqual([]);
  });
});
