// @vitest-environment happy-dom
//
// **Le modalità per ruolo e la vista sorgente di una scheda**, sulla shell vera.
//
// Due promesse del registro delle superfici, guardate dal lato di chi usa la
// shell. I comandi `shell.mode.*` trovano la modalità di una superficie dal
// ruolo che dichiara (`contextMode`), non dall'id, e ci sono soltanto dove
// porterebbero a qualcosa. Una scheda può mostrare il suo documento nella vista
// sorgente che la superficie dichiara (ADR 0203), sulla stessa sessione: niente
// rilettura dal disco, niente modifiche perse, il fuoco sulla superficie nuova.
//
// Il cablaggio è quello delle prove `shell-*.e2e.test.ts` — `main.ts` sulla scocca vera,
// contro l'host finto — con una cosa in più: una famiglia finta, «draw», che
// chiama «draw» e «read» le sue due modalità e dichiara come vista sorgente il
// profilo `svg` della famiglia `text`. La famiglia finta prova il meccanismo
// da solo, senza dipendere da come il disegno vero si monta: quello lo prova
// `drawing.e2e.test.ts`.
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeHost } from "./host/fake";
import type { SettingEntry } from "./host/contract";
import type { EditorSurface, SurfaceRegistration } from "./editors/core/registry";
import { mountedTextEditors, undoDepth } from "./editors/text/test-support";
import { FIRST_IMPORT_MS, waiter } from "./test-wait";

vi.setConfig({ testTimeout: 20_000 });

interface FakeDraw {
  readonly root: HTMLElement;
  readonly paneId: string;
  text: string;
  mode: string;
  destroyed: boolean;
}

const box = vi.hoisted(() => ({
  host: null as FakeHost | null,
  /// Il modulo vero di `bootstrap`, caricato a ogni montaggio dopo
  /// `vi.resetModules`: il mock qui sotto è uno per tutto il file e delega a
  /// questo, come l'IPC delega all'host di adesso.
  bootstrap: null as typeof import("./editors/core/bootstrap") | null,
  draws: [] as FakeDraw[],
}));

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

// Il registro vero, con in più la famiglia finta: registrata come la
// registrerebbe un altro owner, sopra le famiglie della shell.
vi.mock("./editors/core/bootstrap", () => ({
  createDocumentSurfaceRegistry: (
    ...args: Parameters<typeof import("./editors/core/bootstrap").createDocumentSurfaceRegistry>
  ) => {
    if (!box.bootstrap) throw new Error("il bootstrap vero non è stato caricato");
    const registry = box.bootstrap.createDocumentSurfaceRegistry(...args);
    registry.register(drawRegistration());
    return registry;
  },
  // I componenti accesi registrano i loro editor col bootstrap vero.
  setComponentEditors: (
    ...args: Parameters<typeof import("./editors/core/bootstrap").setComponentEditors>
  ) => {
    if (!box.bootstrap) throw new Error("il bootstrap vero non è stato caricato");
    box.bootstrap.setComponentEditors(...args);
  },
  // Chi legge le forme sintattiche lo dice il bootstrap vero.
  readsSyntaxForms: (doc: string) => {
    if (!box.bootstrap) throw new Error("il bootstrap vero non è stato caricato");
    return box.bootstrap.readsSyntaxForms(doc);
  },
}));

/// La famiglia finta: due modalità con id suoi, il testo tenuto com'è, e
/// l'SVG come vista sorgente del suo profilo.
function drawRegistration(): SurfaceRegistration {
  return {
    owner: "test.draw",
    family: "draw",
    defaultProfile: "vector",
    formats: { "test.draw": "vector" },
    sourceViews: { vector: { family: "text", profile: "svg" } },
    factory: {
      mount(profile, context): EditorSurface {
        const root = document.createElement("div");
        root.className = "fake-draw";
        root.tabIndex = -1;
        context.parent.append(root);
        const draw: FakeDraw = { root, paneId: context.paneId, text: "", mode: "draw", destroyed: false };
        box.draws.push(draw);
        return {
          family: "draw",
          profile,
          surfaceId: `draw:${context.paneId}:${box.draws.length}`,
          modes: [
            { id: "draw", label: () => "Disegno", presentation: "surface", contextMode: "live_preview", looks: ["file", "adattato"] },
            { id: "read", label: () => "Guarda", presentation: "rendered", contextMode: "reading", looks: ["file"] },
          ],
          defaultMode: "draw",
          setMode(mode) {
            draw.mode = mode;
          },
          buffer: {
            setDoc(text) {
              draw.text = text;
            },
            syncDoc(update) {
              draw.text = typeof update === "string" ? update : update.text;
            },
            getDoc: () => draw.text,
          },
          focus() {
            root.focus();
          },
          destroy() {
            draw.destroyed = true;
            root.remove();
          },
        };
      },
    },
  };
}

const { createFakeHost } = await import("./host/fake");
const rawHtml = (await import("../index.html?raw")).default;

const DRAWING = '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>\n';
const BOARD = JSON.stringify({
  nodes: [{ id: "prima", type: "text", text: "prima", x: 0, y: 0, width: 10, height: 10 }],
  edges: [],
});
const VAULT = {
  "Benvenuto.md": "# Benvenuto\n",
  "Plain.txt": "solo testo\n",
  "logo.svg": DRAWING,
  "schizzo.draw": DRAWING,
  "lavagna.canvas": BOARD,
  "rotta.canvas": "{",
  "foto.png": "png",
};

/// Monta la shell vera sul vault finto e aspetta l'avvio. I file `.draw`
/// arrivano col formato della famiglia finta: è il backend a dire il formato,
/// e l'host finto ne conosce soltanto quattro. `settings` sono le righe che il
/// backend serve, come le ha scritte la persona.
async function start(file: Record<string, string> = VAULT, settings: SettingEntry[] = []): Promise<FakeHost> {
  vi.resetModules();
  box.draws = [];
  const host = createFakeHost({ file, settings });
  const api = host.module.api as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
  // La lettura semplice e quella sotto la chiave di una sessione.
  for (const port of ["readDocument", "openDocument"] as const) {
    const read = api[port]!;
    api[port] = async (...args: unknown[]) => {
      const source = (await read(...args)) as Record<string, unknown>;
      return String(args[0]).endsWith(".draw") ? { ...source, format_id: "test.draw" } : source;
    };
  }
  box.host = host;
  const body = /<body[^>]*>([\s\S]*)<\/body>/.exec(rawHtml);
  if (!body) throw new Error("index.html non ha un body");
  document.body.innerHTML = body[1].replace(/<script[\s\S]*?<\/script>/g, "");
  box.bootstrap = await vi.importActual<typeof import("./editors/core/bootstrap")>("./editors/core/bootstrap");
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

async function open(doc: string): Promise<void> {
  const { openDocument } = await import("./panels/document");
  await openDocument(doc);
  await settle();
  // Il codice di un editor di un componente (la lavagna) arriva con un
  // `import()` la prima volta: si aspetta che il riquadro abbia la sua
  // modalità.
  await waitFor(`${doc} montato`, () => paneMode() !== undefined, FIRST_IMPORT_MS);
}

const MODE_COMMANDS = ["shell.mode.reading", "shell.mode.live", "shell.mode.source"];

/// Una scorciatoia cambiata dalla persona, come la serve il backend: le chiavi
/// `keys.shell.*` sono di macchina.
function keyRow(key: string, value: string): SettingEntry {
  return {
    spec: { key, label: key, description: "", group: "", scope: "machine", kind: { kind: "text", default: "" }, program_writable: false },
    value,
    source: "machine",
  } as SettingEntry;
}

/// `editor.default-mode` com'è dichiarata in `crates/fub-host/src/settings.rs`.
function initialModeRow(value: string): SettingEntry {
  const options = [
    { value: "live_preview", label: "Scrittura" },
    { value: "source", label: "Sorgente" },
    { value: "reading", label: "Lettura" },
    { value: "blocks", label: "Scrittura" },
  ];
  return {
    spec: {
      key: "editor.default-mode", label: "Modalità iniziale", description: "", group: "Editor", scope: "machine",
      kind: { kind: "choice", default: "live_preview", options }, program_writable: false,
    },
    value,
    source: "machine",
  } as SettingEntry;
}
const SOURCE_COMMANDS = ["shell.doc.source.open", "shell.doc.source.side", "shell.doc.source.close"];

/// I comandi fra `ids` che la palette e la tastiera offrono adesso.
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

function press(init: KeyboardEventInit): void {
  (document.activeElement ?? document.body).dispatchEvent(
    new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }),
  );
}

function pressModE(): void {
  (document.activeElement ?? document.body).dispatchEvent(
    new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "e", ctrlKey: true }),
  );
}

const focusedPane = () => document.querySelector<HTMLElement>(".pane.focus")!;
const paneMode = () => focusedPane().dataset.mode;
const liveDraws = () => box.draws.filter((draw) => !draw.destroyed);

async function activeTab() {
  const layout = await import("./state/layout");
  return layout.activeTab();
}

// L'ultima shell si chiude prima che l'ambiente se ne vada (vedi live.e2e.test.ts).
afterAll(() => {
  activeStop?.();
  activeStop = null;
  document.body.innerHTML = "";
});

beforeEach(() => {
  activeStop?.();
  activeStop = null;
  document.body.innerHTML = "";
  localStorage.clear();
});

describe("i comandi delle modalità seguono il ruolo dichiarato", () => {
  // Cosa offriva la shell prima, famiglia per famiglia, e cosa offre adesso.
  // Le sole differenze sono due e volute: il testo semplice non offre più
  // «Passa a Sorgente», che non portava da nessuna parte, e la tela offre
  // «Passa a Scrittura», che dal suo JSON torna alle carte.
  it("ogni famiglia offre soltanto i comandi che la cambierebbero", async () => {
    await start();
    const cases: [string, string[]][] = [
      ["Benvenuto.md", ["shell.mode.reading", "shell.mode.live", "shell.mode.source"]],
      ["logo.svg", ["shell.mode.reading", "shell.mode.live", "shell.mode.source"]],
      ["Plain.txt", []],
      // Ctrl+E alterna Modifica e Sorgente nella lavagna, come `toggleMode` del simulatore.
      ["lavagna.canvas", ["shell.mode.reading", "shell.mode.live", "shell.mode.source"]],
      ["foto.png", []],
      ["rotta.canvas", []],
      ["schizzo.draw", ["shell.mode.reading", "shell.mode.live"]],
    ];
    for (const [doc, expected] of cases) {
      await open(doc);
      // Senza parser TypeScript il testo rotto lo dice il nucleo, appena è caricato.
      if (doc === "rotta.canvas") await waitFor("la superficie d'errore della tela rotta", () => paneMode() === "error");
      expect(await offered(MODE_COMMANDS), doc).toEqual(expected);
    }
    expect(paneMode(), "la superficie finta è montata").toBe("draw");
    await open("rotta.canvas");
    expect(paneMode(), "la tela rotta mostra la superficie d'errore").toBe("error");
  });

  it("Mod-e e Live raggiungono le modalità di una superficie che le chiama altrimenti", async () => {
    await start();
    await open("schizzo.draw");
    expect(paneMode()).toBe("draw");

    pressModE();
    await settle();
    expect(paneMode()).toBe("read");
    expect(liveDraws()[0]!.mode).toBe("read");
    pressModE();
    await settle();
    expect(paneMode(), "Mod-e torna alla scrittura di prima").toBe("draw");

    await run("shell.mode.reading");
    await run("shell.mode.live");
    expect(paneMode(), "Live porta alla modalità che si scrive sulla resa").toBe("draw");
  });

  it("dalla Lettura il ritorno è la scrittura di quella famiglia, non di un'altra", async () => {
    await start();
    await open("Benvenuto.md");
    await run("shell.mode.source");
    pressModE();
    await settle();
    expect(paneMode()).toBe("reading");

    // La stessa scheda di riquadro passa a un disegno, lo legge e torna: il
    // «source» ricordato è del testo, e il disegno torna al suo «draw».
    await open("schizzo.draw");
    pressModE();
    await settle();
    expect(paneMode()).toBe("read");
    pressModE();
    await settle();
    expect(paneMode()).toBe("draw");

    await open("Benvenuto.md");
    expect(paneMode()).toBe("reading");
    pressModE();
    await settle();
    expect(paneMode(), "la nota ritrova la sua Sorgente").toBe("source");
  });

  it("il comando dei Blocchi porta a Scrittura, soltanto nelle note, e Mod-e ne torna (T3)", async () => {
    await start();
    await open("lavagna.canvas");
    expect(await offered(["shell.mode.blocks"]), "la tela non ha Blocchi").toEqual([]);
    await open("Benvenuto.md");
    await run("shell.mode.source");
    expect(await offered(["shell.mode.blocks"])).toEqual(["shell.mode.blocks"]);
    await run("shell.mode.blocks");
    expect(paneMode(), "i Blocchi sono dentro Scrittura").toBe("live_preview");
    expect(focusedPane().querySelector(".cm-fub-block-handles"), "Scrittura monta le maniglie dei blocchi").not.toBeNull();
    pressModE();
    await settle();
    expect(paneMode()).toBe("reading");
    pressModE();
    await settle();
    expect(paneMode(), "Mod-e torna a Scrittura").toBe("live_preview");
    await run("shell.mode.source");
    await run("shell.mode.live");
    expect(paneMode()).toBe("live_preview");
  });

  it("un riquadro salvato nei Blocchi si apre in Scrittura (T3)", async () => {
    await start({ ...VAULT, "Altra.md": "# Altra\n" });
    const layout = await import("./state/layout");
    // Il riquadro ricorda `blocks`, come l'ha salvato un Fub di prima.
    layout.setMode(layout.layout.focus, "text", "blocks");
    await open("Altra.md");
    expect(paneMode()).toBe("live_preview");
    expect(focusedPane().querySelector(".cm-fub-block-handles")).not.toBeNull();
    // Il layout non si riscrive: un Fub di prima ritrova i suoi Blocchi.
    expect(layout.layout.panes[layout.layout.focus]!.modes["text"]).toBe("blocks");
  });

  it("Scrittura e il comando dei Blocchi si chiamano col nome nuovo e portano tutti e due a Scrittura (T4)", async () => {
    await start();
    await open("Benvenuto.md");
    const { allCommands } = await import("./ui/commands");
    const title = (id: string) => allCommands().find((entry) => entry.id === id)?.title;
    expect(title("shell.mode.live")).toBe("Passa a Scrittura");
    expect(title("shell.mode.blocks")).toBe("Passa a Scrittura (era Blocchi)");
    for (const id of ["shell.mode.live", "shell.mode.blocks"]) {
      await run("shell.mode.source");
      expect(paneMode()).toBe("source");
      // Chi esegue un comando per id — la palette, un bottone di una barra, un
      // menu — passa da qui: l'id vecchio vale quanto il nuovo.
      await run(id);
      expect(paneMode(), id).toBe("live_preview");
    }
  });

  it("la scorciatoia di fabbrica dei Blocchi porta a Scrittura (T4)", async () => {
    await start();
    await open("Benvenuto.md");
    await run("shell.mode.source");
    press({ key: "B", ctrlKey: true, shiftKey: true });
    await settle();
    expect(paneMode(), "Mod-Shift-b, la scorciatoia di sempre").toBe("live_preview");
  });

  it("la scorciatoia che la persona aveva dato ai Blocchi resta sua e porta a Scrittura (T4)", async () => {
    await start(VAULT, [keyRow("keys.shell.mode.blocks", "Mod-Alt-k")]);
    await open("Benvenuto.md");
    const { allCommands } = await import("./ui/commands");
    expect(allCommands().find((entry) => entry.id === "shell.mode.blocks")?.binding).toBe("Mod-Alt-k");
    await run("shell.mode.source");
    press({ key: "k", ctrlKey: true, altKey: true });
    await settle();
    expect(paneMode(), "la scorciatoia della persona").toBe("live_preview");
  });

  it("una modalità iniziale scritta come Blocchi apre le note in Scrittura (T4)", async () => {
    await start({ ...VAULT, "Altra.md": "# Altra\n" }, [initialModeRow("blocks")]);
    const layout = await import("./state/layout");
    expect(layout.layout.panes[layout.layout.focus]!.modes["text"], "il valore passa com'è").toBe("blocks");
    await open("Altra.md");
    expect(paneMode()).toBe("live_preview");
    expect(focusedPane().querySelector(".cm-fub-block-handles")).not.toBeNull();
  });

  it("sulla tela Live torna dal JSON alle carte", async () => {
    await start();
    await open("lavagna.canvas");
    await run("shell.mode.source");
    expect(paneMode()).toBe("source");
    await run("shell.mode.live");
    expect(paneMode()).toBe("canvas");
  });
});

describe("l'aspetto del contenuto", () => {
  const looks = () => [...focusedPane().querySelector<HTMLElement>(".pane-editor")!.classList].filter((name) => name.startsWith("look-"));

  it("la modalità offre due aspetti, la scelta resta alla famiglia e ritorna dopo un nuovo montaggio", async () => {
    await start();
    const { setLook } = await import("./panels/document");
    await open("Benvenuto.md");
    expect(looks(), "una nota è vestita dal tema").toEqual(["look-tema"]);
    await open("schizzo.draw");
    expect(looks(), "il predefinito della modalità").toEqual(["look-file"]);
    setLook("adattato");
    expect(looks()).toEqual(["look-adattato"]);
    setLook("tema");
    expect(looks(), "un aspetto che la modalità non offre non si prende").toEqual(["look-adattato"]);

    pressModE();
    await settle();
    expect(paneMode()).toBe("read");
    expect(looks(), "la Lettura non offre l'adattato: torna al suo predefinito").toEqual(["look-file"]);
    pressModE();
    await settle();
    expect(looks(), "tornando, la scelta c'è ancora").toEqual(["look-adattato"]);

    await open("Benvenuto.md");
    expect(looks(), "la scelta è della famiglia, non del riquadro intero").toEqual(["look-tema"]);
    await open("schizzo.draw");
    expect(looks(), "una superficie montata da capo ritrova la scelta").toEqual(["look-adattato"]);
    const state = await import("./state/layout");
    expect(state.pane(state.layout.focus)?.looks, "e il layout la ricorda").toEqual({ draw: "adattato" });
  });

  it("senza una scelta decide l'impostazione, e un valore sconosciuto vale auto", async () => {
    await start();
    const { setContentLookPreference } = await import("./theme/content-look");
    await open("schizzo.draw");
    setContentLookPreference("adattato", false);
    expect(looks()).toEqual(["look-adattato"]);
    setContentLookPreference("ignoto", false);
    expect(looks(), "auto: la pagina del file").toEqual(["look-file"]);
    setContentLookPreference("auto", true);
    expect(looks(), "auto con il contrasto alto: la pagina adattata").toEqual(["look-adattato"]);
    await open("Benvenuto.md");
    expect(looks(), "una modalità che offre solo il tema resta al tema").toEqual(["look-tema"]);
  });
});

describe("la vista sorgente di una scheda", () => {
  it("si offre soltanto dove la superficie la dichiara", async () => {
    await start();
    for (const doc of ["Benvenuto.md", "logo.svg", "Plain.txt", "lavagna.canvas", "foto.png"]) {
      await open(doc);
      expect(await offered(SOURCE_COMMANDS), doc).toEqual([]);
    }
    await open("schizzo.draw");
    expect(await offered(SOURCE_COMMANDS)).toEqual(["shell.doc.source.open", "shell.doc.source.side"]);
  });

  it("apre il testo sulla stessa sessione, col fuoco, e torna senza perdere niente", async () => {
    const host = await start();
    await open("schizzo.draw");
    const reads = host.atGate("openDocument").filter((call) => call.args[0] === "schizzo.draw").length;
    expect(reads).toBe(1);

    await run("shell.doc.source.open");
    expect(await activeTab()).toEqual({ k: "doc", doc: "schizzo.draw", override: { family: "text", profile: "svg" } });
    expect(liveDraws(), "la superficie del disegno è smontata").toHaveLength(0);
    const [editor] = mountedTextEditors();
    expect(editor?.state.doc.toString()).toBe(DRAWING);
    expect(focusedPane().contains(document.activeElement), "il fuoco è nella superficie nuova").toBe(true);
    expect(await offered(SOURCE_COMMANDS)).toEqual(["shell.doc.source.close"]);
    // La scheda dice che cosa mostra, a vista e al lettore di schermo.
    const tab = focusedPane().querySelector<HTMLElement>(".tab[aria-selected='true']")!;
    expect(tab.getAttribute("aria-label")).toContain("vista sorgente");
    expect(tab.textContent).toContain("vista sorgente");

    // Una modifica non ancora salvata attraversa il cambio di superficie.
    editor!.dispatch({ changes: { from: 0, insert: "<!-- a mano -->" } });
    await settle();
    await run("shell.doc.source.close");
    expect(await activeTab()).toEqual({ k: "doc", doc: "schizzo.draw" });
    expect(mountedTextEditors()).toHaveLength(0);
    const [draw] = liveDraws();
    expect(draw?.text).toBe(`<!-- a mano -->${DRAWING}`);
    expect(document.activeElement).toBe(draw?.root);
    expect(
      host.atGate("openDocument").filter((call) => call.args[0] === "schizzo.draw"),
      "nessuna rilettura dal disco",
    ).toHaveLength(reads);
    await waitFor("la modifica arriva al disco", () =>
      host.atGate("writeDocument").some((call) => String(call.args[1]).startsWith("<!-- a mano -->")));
  });

  it("non tocca la cronologia di un altro riquadro sullo stesso documento", async () => {
    await start();
    await open("schizzo.draw");
    await run("shell.doc.source.open");
    const { allCommands } = await import("./ui/commands");
    await allCommands().find((entry) => entry.id === "shell.pane.split.right")!.run!();
    await waitFor("il secondo riquadro mostra il disegno", () => liveDraws().length === 1);
    await settle();
    // Il riquadro nuovo apre il documento sulla sua superficie: a sinistra il
    // testo, a destra il disegno.
    const [left] = mountedTextEditors();
    left!.dispatch({ changes: { from: 0, insert: "<!-- uno -->" } });
    left!.dispatch({ changes: { from: 0, insert: "<!-- due -->" } });
    await settle();
    const depth = undoDepth(left!.state);
    expect(depth).toBeGreaterThan(0);

    await run("shell.doc.source.open");
    expect(mountedTextEditors()).toHaveLength(2);
    await run("shell.doc.source.close");
    expect(mountedTextEditors()).toEqual([left]);
    expect(undoDepth(left!.state), "la cronologia dell'altro riquadro resta").toBe(depth);
    expect(liveDraws()[0]!.text).toBe(`<!-- due --><!-- uno -->${DRAWING}`);
  });

  it("dalla Lettura ricordata apre il testo da scrivere, non un'altra resa", async () => {
    await start();
    await open("logo.svg");
    await run("shell.mode.reading");
    expect(paneMode()).toBe("reading");
    await open("schizzo.draw");
    await run("shell.doc.source.open");
    expect(paneMode()).toBe("live_preview");
    expect(focusedPane().contains(document.activeElement)).toBe(true);
  });

  it("il menu del riquadro la apre e la chiude", async () => {
    await start();
    await open("schizzo.draw");
    // Aprire e chiudere la sorgente si trova scrivendo nel menu; «Sorgente
    // accanto» è una voce.
    const choose = async (label: string, typed = "") => {
      focusedPane().querySelector<HTMLButtonElement>("[data-pane-menu]")!.click();
      await settle();
      for (const ch of typed) {
        (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: ch, bubbles: true, cancelable: true }));
      }
      await settle();
      const entry = [...document.querySelectorAll<HTMLButtonElement>("#context-menu button")]
        .find((button) => button.querySelector(".menu-label")?.textContent === label);
      if (!entry) throw new Error(`nel menu del riquadro non c'è «${label}»`);
      entry.click();
      await settle();
      await settle();
    };
    await choose("Apri come sorgente", "apri come");
    expect(mountedTextEditors()).toHaveLength(1);
    await choose("Chiudi la vista sorgente", "chiudi la vista");
    expect(mountedTextEditors()).toHaveLength(0);
    expect(liveDraws()).toHaveLength(1);
    await choose("Sorgente accanto");
    expect(mountedTextEditors()).toHaveLength(1);
    expect(liveDraws()).toHaveLength(1);
    expect(document.querySelectorAll(".pane")).toHaveLength(2);
  });

  it("accanto apre il testo in un riquadro nuovo a destra, senza resa e col fuoco, e la superficie resta", async () => {
    const host = await start();
    const layout = await import("./state/layout");
    await open("schizzo.draw");
    const origin = layout.layout.focus;
    const reads = host.atGate("openDocument").filter((call) => call.args[0] === "schizzo.draw").length;

    await run("shell.doc.source.side");
    const [left, right] = layout.panes();
    expect(left).toBe(origin);
    expect(layout.layout.focus).toBe(right);
    expect(layout.layout.tree).toMatchObject({ k: "split", dir: "row", children: [{ pane: left }, { pane: right }] });
    expect(layout.activeTab(left)).toEqual({ k: "doc", doc: "schizzo.draw" });
    expect(layout.activeTab(right)).toEqual({ k: "doc", doc: "schizzo.draw", override: { family: "text", profile: "svg" } });
    // Il disegno accanto è già la resa: il testo si apre senza anteprima.
    expect(paneMode()).toBe("source");
    expect(focusedPane().contains(document.activeElement), "il fuoco è nel testo").toBe(true);
    expect(liveDraws(), "il disegno resta montato").toHaveLength(1);
    expect(await offered(SOURCE_COMMANDS)).toEqual(["shell.doc.source.close"]);

    const [editor] = mountedTextEditors();
    editor!.dispatch({ changes: { from: 0, insert: "<!-- accanto -->" } });
    await settle();
    expect(liveDraws()[0]!.text).toBe(`<!-- accanto -->${DRAWING}`);
    expect(
      host.atGate("openDocument").filter((call) => call.args[0] === "schizzo.draw"),
      "nessuna rilettura dal disco",
    ).toHaveLength(reads);
  });

  it("accanto, ripetuto, torna al testo che c'è già invece di aprirne un altro", async () => {
    await start();
    const layout = await import("./state/layout");
    const { synchronize } = await import("./panels/document");
    await open("schizzo.draw");
    const origin = layout.layout.focus;
    await run("shell.doc.source.side");
    const beside = layout.layout.focus;

    layout.focusPane(origin);
    await synchronize();
    await run("shell.doc.source.side");
    expect(layout.panes()).toEqual([origin, beside]);
    expect(layout.layout.focus).toBe(beside);
    expect(mountedTextEditors()).toHaveLength(1);

    // Anche quando il testo sta dietro un'altra linguetta di quel riquadro.
    await open("Benvenuto.md");
    layout.focusPane(origin);
    await synchronize();
    await run("shell.doc.source.side");
    expect(layout.panes()).toEqual([origin, beside]);
    expect(layout.layout.focus).toBe(beside);
    expect(layout.activeTab(beside)).toEqual({ k: "doc", doc: "schizzo.draw", override: { family: "text", profile: "svg" } });
    expect(focusedPane().contains(document.activeElement)).toBe(true);
  });

  it("accanto preferisce il riquadro dove il testo si vede già", async () => {
    await start();
    const layout = await import("./state/layout");
    const { synchronize } = await import("./panels/document");
    await open("schizzo.draw");
    const origin = layout.layout.focus;
    await run("shell.doc.source.side");
    const hidden = layout.layout.focus;
    await open("Benvenuto.md");
    // Un terzo riquadro, dopo, con il testo in vista.
    const shown = layout.split(hidden, "row")!;
    await synchronize();
    await open("schizzo.draw");
    await run("shell.doc.source.open");
    expect(layout.panes()).toEqual([origin, hidden, shown]);

    layout.focusPane(origin);
    await synchronize();
    await run("shell.doc.source.side");
    expect(layout.layout.focus).toBe(shown);
    expect(layout.activeTab(hidden)).toEqual({ k: "doc", doc: "Benvenuto.md" });
  });

  it("una scelta che la superficie non offre più si scarta, senza la superficie d'errore", async () => {
    const host = await start();
    const layout = await import("./state/layout");
    const { synchronize } = await import("./panels/document");

    // Una nota non dichiara una vista sorgente: la scelta scritta a mano cade.
    await open("Benvenuto.md");
    layout.setTabOverride(layout.layout.focus, layout.activePane().active, { family: "text", profile: "svg" });
    await synchronize();
    await settle();
    expect(await activeTab()).toEqual({ k: "doc", doc: "Benvenuto.md" });
    expect(paneMode()).not.toBe("error");
    expect(focusedPane().querySelector(".cm-editor")).not.toBeNull();

    // Un disegno ne dichiara una, ma non questa.
    await open("schizzo.draw");
    layout.setTabOverride(layout.layout.focus, layout.activePane().active, { family: "grid" });
    await synchronize();
    await settle();
    expect(await activeTab()).toEqual({ k: "doc", doc: "schizzo.draw" });
    expect(paneMode()).toBe("draw");
    expect(liveDraws()).toHaveLength(1);
    expect(host.atGate("openDocument").filter((call) => call.args[0] === "schizzo.draw")).toHaveLength(1);

    // Un'immagine si mostra dai byte: niente testo, niente vista sorgente.
    await open("foto.png");
    layout.setTabOverride(layout.layout.focus, layout.activePane().active, { family: "text", profile: "svg" });
    await synchronize();
    await settle();
    expect(await activeTab()).toEqual({ k: "doc", doc: "foto.png" });
    expect(paneMode()).toBe("view");
  });

  it("una scelta che risolve a un altro profilo della stessa famiglia cade", async () => {
    await start();
    const layout = await import("./state/layout");
    const { synchronize } = await import("./panels/document");
    await open("schizzo.draw");
    // La scelta si confronta risolta: senza profilo porta alla predefinita
    // del testo, il testo semplice, che non è la vista dichiarata (`svg`).
    layout.setTabOverride(layout.layout.focus, layout.activePane().active, { family: "text" });
    await synchronize();
    await settle();
    expect(await activeTab()).toEqual({ k: "doc", doc: "schizzo.draw" });
  });
});

// Sul computer la modalità si sceglie dalla figura in alto a destra del foglio,
// come nel prototipo (`sheet.js` 190–224): dice la modalità del riquadro a
// fuoco e apre lo stesso menu del tondo del telefono.
describe("la modalità si sceglie dalla testata del foglio", () => {
  const button = () => focusedPane().querySelector<HTMLButtonElement>(".mode-btn")!;
  const name = () => /^Modalità: (.*)\. Cambia modalità$/.exec(button().getAttribute("aria-label") ?? "")?.[1];
  const radios = () => [...document.querySelectorAll<HTMLElement>("#context-menu [role=menuitemradio]")];
  const labelOf = (item: Element) => item.querySelector(".menu-label")?.textContent;

  it("dice la modalità a fuoco e la cambia dal menu; la superficie nuova prende il fuoco", async () => {
    await start();
    await open("Benvenuto.md");
    expect(button().hidden).toBe(false);
    expect(name()).toBe("Scrittura");
    button().focus();
    button().click();
    await settle();
    expect(button().getAttribute("aria-expanded")).toBe("true");
    expect(radios().map(labelOf)).toEqual(["Scrittura", "Sorgente", "Lettura"]);
    radios().find((item) => labelOf(item) === "Sorgente")!.click();
    await settle();
    expect(paneMode()).toBe("source");
    expect(name()).toBe("Sorgente");
    expect(button().getAttribute("aria-expanded")).toBe("false");
    // Il menu rende il fuoco al bottone, poi la modalità scelta si monta e lo
    // prende, come col comando: si sceglie Sorgente per scriverci.
    expect(focusedPane().querySelector(".cm-editor")!.contains(document.activeElement)).toBe(true);
  });

  it("su una versione di prima la figura dice la Lettura e si spegne, poi torna com'era", async () => {
    // Prototipo, `sheet.js` 216–218: una versione di prima si legge soltanto.
    await start();
    await open("Benvenuto.md");
    const { versionPreviewPort } = await import("./state/document-controller-ports");
    const preview = versionPreviewPort();
    preview.show(
      {
        ts: Date.UTC(2026, 11, 6, 10, 30),
        kind: "text",
        text: "Vecchio",
        current: "Nuovo",
        words: 1,
        compare: false,
        added: 0,
        removed: 0,
        close: { action: "history.close", payload: {} },
        toggle: { action: "history.toggle", payload: {} },
        restore: { action: "history.restore", payload: { ts: 1 } },
        copy: { action: "history.copy", payload: { ts: 1 } },
      },
      "Benvenuto.md",
      () => {},
    );
    await settle();
    expect(button().disabled).toBe(true);
    // Il nome resta quello della modalità (prototipo, `sheet.js` 218); il
    // suggerimento dice perché il bottone è spento.
    expect(button().getAttribute("aria-label")).toBe("Modalità: Lettura. Cambia modalità");
    expect(button().dataset.icon, "il gufo della Lettura").toBe("owl");
    preview.dispose();
    await settle();
    expect(button().disabled).toBe(false);
    expect(name()).toBe("Scrittura");
  });

  it("Esc chiude il menu e il fuoco torna al bottone; ↓ lo apre", async () => {
    await start();
    await open("schizzo.draw");
    expect(name()).toBe("Disegno");
    button().focus();
    button().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    await settle();
    expect(radios().map(labelOf)).toEqual(["Disegno", "Guarda"]);
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await settle();
    expect(document.querySelector("#context-menu [role=menuitemradio]")).toBeNull();
    expect(button().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(button());
    expect(paneMode()).toBe("draw");
  });

  it("col cassetto aperto la figura sta sotto il velo: prenderla chiude il cassetto", async () => {
    // La finestra minima: l'albero è un cassetto sopra il foglio. La figura è
    // nella testata del foglio coperto, non più nella banda sopra il velo: chi
    // ci arriva (il Tab che esce dal cassetto) chiude il cassetto, come per
    // ogni altra cosa del foglio, e il menu si apre sul foglio scoperto.
    const saved = Object.getOwnPropertyDescriptor(window, "innerWidth");
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 800 });
    try {
      await start();
      await open("Benvenuto.md");
      const layout = document.getElementById("layout")!;
      await run("shell.sidebar.toggle");
      expect(layout.classList.contains("drawer-sidebar-open")).toBe(true);
      button().focus();
      await settle();
      expect(layout.classList.contains("drawer-sidebar-open")).toBe(false);
      button().click();
      await settle();
      expect(radios().map(labelOf)).toEqual(["Scrittura", "Sorgente", "Lettura"]);
    } finally {
      if (saved) Object.defineProperty(window, "innerWidth", saved);
      else delete (window as { innerWidth?: number }).innerWidth;
    }
  });

  it("la finestra che si allarga chiude il cassetto: un pannello scelto chiuso non resta in vista", async () => {
    const saved = Object.getOwnPropertyDescriptor(window, "innerWidth");
    const width = (value: number): void => {
      Object.defineProperty(window, "innerWidth", { configurable: true, value });
      window.dispatchEvent(new Event("resize"));
    };
    try {
      width(1400);
      await start();
      const layout = document.getElementById("layout")!;
      const sidebar = document.getElementById("sidebar")!;
      await run("shell.sidebar.toggle");
      expect(sidebar.hidden).toBe(true);
      width(800);
      await run("shell.sidebar.toggle");
      expect(layout.classList.contains("drawer-sidebar-open")).toBe(true);
      width(1400);
      expect(layout.classList.contains("drawer-sidebar-open")).toBe(false);
      expect(sidebar.hidden).toBe(true);
    } finally {
      if (saved) Object.defineProperty(window, "innerWidth", saved);
      else delete (window as { innerWidth?: number }).innerWidth;
    }
  });

  it("in concentrazione chi chiede un pannello esce dalla concentrazione", async () => {
    // Il binario resta in concentrazione, come nel prototipo: un pannello
    // chiesto da lui o da un comando non si apre sotto un `display: none`.
    await start();
    await open("Benvenuto.md");
    const app = document.getElementById("app")!;
    const sidebar = document.getElementById("sidebar")!;
    expect(sidebar.hidden).toBe(false);
    await run("shell.focus.toggle");
    expect(app.hasAttribute("data-focus-mode")).toBe(true);
    await run("shell.sidebar.toggle");
    await settle();
    expect(app.hasAttribute("data-focus-mode")).toBe(false);
    expect(sidebar.hidden).toBe(false);
  });

  it("una superficie con una modalità sola non la dice", async () => {
    await start();
    await open("foto.png");
    expect(button().hidden).toBe(true);
    await open("Benvenuto.md");
    expect(button().hidden).toBe(false);
  });
});

describe("i blocchi come preferenza dal menu del riquadro (T5)", () => {
  const BLOCKS = "Blocchi: maniglie e selezione";
  const blocksRow = (value: boolean): SettingEntry => ({
    spec: {
      key: "editor.blocks",
      label: BLOCKS,
      description: "",
      group: "Editor",
      scope: "machine",
      kind: { kind: "toggle", default: true },
      program_writable: false,
    },
    value,
    source: "machine",
  });
  const entry = async (): Promise<HTMLButtonElement | undefined> => {
    focusedPane().querySelector<HTMLButtonElement>("[data-pane-menu]")!.click();
    await settle();
    return [...document.querySelectorAll<HTMLButtonElement>("#context-menu button")]
      .find((button) => button.querySelector(".menu-label")?.textContent === BLOCKS);
  };
  const handles = () => focusedPane().querySelector(".cm-fub-block-handles") !== null;
  const toasts = () => [...document.querySelectorAll(".toast-text")].map((toast) => toast.textContent ?? "").join("\n");

  it("in una nota la voce spegne e riaccende i blocchi senza riaprire la nota", async () => {
    await start(VAULT, [blocksRow(true)]);
    await open("Benvenuto.md");
    const [view] = mountedTextEditors();
    expect(handles()).toBe(true);
    const on = await entry();
    expect(on?.getAttribute("aria-checked")).toBe("true");
    on!.click();
    await waitFor("i blocchi spenti", () => !handles());
    expect(mountedTextEditors()).toEqual([view]);
    expect(toasts()).toContain("Blocchi spenti");
    const off = await entry();
    expect(off?.getAttribute("aria-checked")).toBe("false");
    off!.click();
    await waitFor("i blocchi accesi", () => handles());
    expect(mountedTextEditors()).toEqual([view]);
    expect(toasts()).toContain("Blocchi accesi");
  });

  it("una scrittura che non riesce lascia la spunta e le maniglie come prima, e lo dice", async () => {
    const host = await start(VAULT, [blocksRow(true)]);
    // Il backend vero non persiste e non annuncia una scrittura rifiutata. Il
    // `fault` del finto scrive il valore prima di rifiutare (lo dice la
    // skill del banco): qui la porta rifiuta e basta, come l'host.
    const api = host.module.api as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
    api.setSetting = () => Promise.reject({ kind: "io", message: "disco pieno" });
    await open("Benvenuto.md");
    expect(handles()).toBe(true);
    (await entry())!.click();
    await waitFor("l'avviso del guasto", () => toasts().includes("disco pieno"));
    expect(handles()).toBe(true);
    expect((await entry())?.getAttribute("aria-checked")).toBe("true");
  });

  it("fuori da una nota la voce non c'è", async () => {
    await start(VAULT, [blocksRow(true)]);
    await open("schizzo.draw");
    expect(await entry()).toBeUndefined();
  });
});
