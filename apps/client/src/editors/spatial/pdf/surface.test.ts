// @vitest-environment happy-dom
// La superficie delle annotazioni: il PDF sotto, una pagina alla volta, il
// legame con la versione del PDF scritto dal primo gesto, gli avvisi quando
// il PDF è cambiato o non c'è, e la Lettura con l'elenco.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorSurface } from "../../core/registry";
import type { EditorChange } from "../../core/text-operation";
import type { PdfEngine, PdfEngineLoader } from "../../media/pdf-engine";
import type { ResourceTransport } from "../../media/resource-port";
import structure from "../../../theme/scrittoio/structure.css?raw";
import { decodeInk, inkLength, inkPoint } from "../ink/codec";
import { PDF_MODES } from "../modes";
import { mountPdfSurface, type PdfPorts } from "./surface";
import { WEBKIT_COMPOSING } from "../../../kit/testing";

const bando = Object.values(
  import.meta.glob("../../../__fixtures__/annotations/bando.fubann", { query: "?raw", import: "default", eager: true }) as Record<string, string>,
)[0]!;

/// `sha256("test")`, l'impronta che `bando.fubann` porta.
const TEST_DIGEST = "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08";

/// Ciò che l'avviso dice quando la pagina non ha una misura vera (#321).
const SIZE_UNKNOWN = "Su questa pagina non si scrive finché non se ne conosce la misura: senza il PDF i segni potrebbero finire fuori dalla pagina vera.";

const NEW = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" fub:annotates="Bando.pdf">\n  <title>Bando.pdf</title>\n</svg>\n';

const MOUSE = { pointerId: 1, pointerType: "mouse" } as const;

/// Il vault: i byte dei PDF per id.
function transportOf(files: Record<string, string>): ResourceTransport {
  const open = new Map<string, Uint8Array>();
  return {
    open: async (id) => {
      const text = files[id];
      if (text === undefined) throw { kind: "not_found", message: `«${id}» non c'è` };
      const bytes = new TextEncoder().encode(text);
      const handle = `h${open.size + 1}`;
      open.set(handle, bytes);
      return { handle, id, len: bytes.byteLength, mime: "application/pdf", kind: "pdf", revision: null } as never;
    },
    read_chunk: async (handle, offset, len) => {
      const bytes = open.get(handle)!.slice(offset, offset + len);
      return bytes.buffer;
    },
    close: async (handle) => {
      open.delete(handle);
    },
  };
}

/// pdf.js finto: tante pagine, tutte di 600 × 800 punti.
function loaderOf(pageCount: number, shown: number[] = []): PdfEngineLoader {
  return async () =>
    ({
      pageCount,
      search: async () => [],
      renderPage: async () => {},
      pageSize: async () => [600, 800],
      renderArea: async (index: number) => {
        shown.push(index);
        return true;
      },
      destroy: () => {},
    }) satisfies PdfEngine;
}

let parent: HTMLElement;
let mounted: EditorSurface[];

interface Mounted {
  readonly surface: EditorSurface;
  readonly changes: EditorChange[];
}

function mount(text: string, documentId: string, pdf?: PdfPorts): Mounted {
  const changes: EditorChange[] = [];
  const surface = mountPdfSurface({ paneId: "p1", documentId, parent }, { onChange: (change) => changes.push(change), onSelectionChange: () => {}, pdf });
  surface.buffer!.setDoc(text);
  mounted.push(surface);
  return { surface, changes };
}

const sheet = (): HTMLElement => parent.querySelector<HTMLElement>(".draw-surface")!;
const field = (): HTMLInputElement => parent.querySelector<HTMLInputElement>(".pdf-page-input")!;
const notices = (): string[] =>
  parent.querySelector<HTMLElement>(".vector-notice")!.hidden ? [] : [...parent.querySelectorAll(".pdf-notice-messages p")].map((p) => p.textContent ?? "");
const confirmButton = (): HTMLButtonElement =>
  [...parent.querySelectorAll<HTMLButtonElement>(".vector-notice-action")].find((button) => button.textContent === "Conferma questa versione")!;

/// Aspetta il PDF letto e la sua pagina disegnata, con `count` pagine.
async function loaded(count: string): Promise<void> {
  await vi.waitFor(() => expect(parent.querySelector(".pdf-canvas")).not.toBeNull());
  expect(parent.querySelector(".pdf-page-count")!.textContent).toBe(count);
}

let clock = 100;

function drag(points: readonly (readonly [number, number])[]): void {
  const target = sheet();
  const event = (type: string, [x, y]: readonly [number, number], buttons: number): PointerEvent => {
    const e = new PointerEvent(type, { ...MOUSE, bubbles: true, cancelable: true, isPrimary: true, button: type === "pointermove" ? -1 : 0, buttons, pressure: buttons ? 0.5 : 0, clientX: x, clientY: y });
    Object.defineProperty(e, "timeStamp", { value: (clock += 8) });
    return e;
  };
  target.dispatchEvent(event("pointerdown", points[0]!, 1));
  for (const point of points.slice(1)) target.dispatchEvent(event("pointermove", point, 1));
  target.dispatchEvent(event("pointerup", points[points.length - 1]!, 0));
}

function key(key: string, init: KeyboardEventInit = {}, target: HTMLElement = sheet()): void {
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));
}

beforeEach(() => {
  parent = document.createElement("div");
  document.body.append(parent);
  mounted = [];
});

afterEach(() => {
  for (const surface of mounted) surface.destroy();
  parent.remove();
  for (const dialog of document.querySelectorAll(".shell-dialog")) dialog.remove();
  vi.restoreAllMocks();
});

describe("la superficie", () => {
  it("dichiara Visualizzazione e Modifica, con gli id del disegno", () => {
    const { surface } = mount(NEW, "Bando.pdf.fubann");
    expect([surface.family, surface.profile, surface.defaultMode]).toEqual(["canvas", "pdf", "read"]);
    expect(PDF_MODES.map((mode) => [mode.id, mode.presentation, mode.contextMode, mode.label()])).toEqual([
      ["read", "rendered", "reading", "Visualizzazione"],
      ["draw", "surface", "live_preview", "Modifica"],
    ]);
    expect(() => surface.setMode!("source")).toThrow(RangeError);
  });

  it("legge il PDF accanto e mostra la sua prima pagina, con la barra delle pagine", async () => {
    const shown: number[] = [];
    mount(NEW, "bandi/Bando.pdf.fubann", { transport: transportOf({ "bandi/Bando.pdf": "test" }), loader: loaderOf(3, shown) });
    await loaded("di 3");
    expect(field().value).toBe("1");
    expect(field().getAttribute("aria-label")).toBe("Pagina");
    expect(parent.querySelector(".pdf-pages")!.getAttribute("aria-label")).toBe("Pagine");
    expect(parent.querySelector<HTMLButtonElement>(".pdf-page-previous")!.disabled).toBe(true);
    expect(parent.querySelector<HTMLButtonElement>(".pdf-page-next")!.getAttribute("aria-label")).toBe("Pagina successiva");
    expect(sheet().getAttribute("aria-label")).toBe("Annotazioni di «Bando.pdf», pagina 1 di 3");
    expect(parent.querySelector(".draw-page .pdf-background")).not.toBeNull();
    await vi.waitFor(() => expect(shown).toContain(0));
    expect(notices()).toEqual([]);
    // L'evidenziatore è lo strumento di partenza, con le note e la copertura.
    const tools = [...parent.querySelectorAll<HTMLButtonElement>(".draw-tool")].flatMap((button) => button.dataset.tools!.split(" "));
    expect(tools).toEqual(["select", "hand", "zoom", "pen", "highlighter", "eraser", "note", "rect", "ellipse", "line", "arrow", "cover"]);
    expect(parent.querySelector('.draw-tool[aria-pressed="true"]')!.getAttribute("data-tool")).toBe("highlighter");
  });

  it("aprire non scrive niente", async () => {
    const { changes } = mount(NEW, "Bando.pdf.fubann", { transport: transportOf({ "Bando.pdf": "test" }), loader: loaderOf(3) });
    await loaded("di 3");
    expect(changes).toEqual([]);
  });
});

describe("il primo gesto", () => {
  it("fa nascere il gruppo della pagina e scrive il legame col PDF, in un passo solo", async () => {
    const { surface, changes } = mount(NEW, "Bando.pdf.fubann", { transport: transportOf({ "Bando.pdf": "test" }), loader: loaderOf(3) });
    await loaded("di 3");
    key("PageDown");
    await vi.waitFor(() => expect(field().value).toBe("2"));
    expect(sheet().getAttribute("aria-label")).toBe("Annotazioni di «Bando.pdf», pagina 2 di 3");
    drag([[10, 10], [60, 10], [110, 12]]);
    expect(changes).toHaveLength(1);
    const text = surface.buffer!.getDoc();
    expect(text).toContain(`fub:digest="${TEST_DIGEST}" fub:pages="3"`);
    expect(text).toMatch(/<g id="p0002" fub:page="2" fub:page-size="600 800">\n {4}<path id="o[a-z0-9]{8}" fub:tool="highlighter" fub:at="[^"]+" fub:brush="pf1 size=16 thinning=0 [^"]*" d="[^"]+" fill="#f0e442" fill-opacity="0.5" style="mix-blend-mode: multiply"/);
    // Annullare toglie tutto il passo: il gruppo e il legame.
    key("z", { ctrlKey: true });
    expect(surface.buffer!.getDoc()).toBe(NEW);
  });

  it("su un'altra pagina finisce nel suo gruppo, e la pagina di prima non si vede", async () => {
    const { surface } = mount(NEW, "Bando.pdf.fubann", { transport: transportOf({ "Bando.pdf": "test" }), loader: loaderOf(3) });
    await loaded("di 3");
    drag([[10, 10], [60, 10], [110, 12]]);
    key("PageDown");
    await vi.waitFor(() => expect(field().value).toBe("2"));
    expect(parent.querySelectorAll(".painter-root path, svg path[fub\\:tool]").length).toBe(0);
    drag([[10, 30], [60, 30], [110, 32]]);
    const text = surface.buffer!.getDoc();
    expect(text.indexOf('<g id="p0001"')).toBeLessThan(text.indexOf('<g id="p0002"'));
    expect(text.match(/fub:digest=/g)).toHaveLength(1);
  });

  it("scrive solo la parte del legame che manca", async () => {
    const half = NEW.replace('fub:annotates="Bando.pdf"', 'fub:annotates="Bando.pdf" fub:pages="3"');
    const { surface } = mount(half, "Bando.pdf.fubann", { transport: transportOf({ "Bando.pdf": "test" }), loader: loaderOf(3) });
    await loaded("di 3");
    expect(notices()).toEqual([]);
    drag([[10, 10], [60, 10], [110, 12]]);
    expect(surface.buffer!.getDoc()).toContain(`fub:annotates="Bando.pdf" fub:pages="3" fub:digest="${TEST_DIGEST}">`);
  });
});

describe("il PDF cambiato", () => {
  it("lo dice, non scrive il legame da sé, e «Conferma questa versione» lo scrive in un passo", async () => {
    const { surface, changes } = mount(bando, "bandi/Bando di gara.pdf.fubann", {
      transport: transportOf({ "bandi/Bando di gara.pdf": "un altro PDF" }),
      loader: loaderOf(10),
    });
    await vi.waitFor(() => expect(notices()).toHaveLength(1));
    expect(notices()[0]).toBe(
      "Il PDF è cambiato da quando è stato annotato: le annotazioni restano dove sono, controlla che corrispondano ancora. Aveva 12 pagine, ora 10.",
    );
    expect(confirmButton().hidden).toBe(false);
    // Le pagine sono quelle del PDF di adesso; le annotazioni restano.
    expect(parent.querySelector(".pdf-page-count")!.textContent).toBe("di 10");
    drag([[10, 10], [60, 10], [110, 12]]);
    expect(changes).toHaveLength(1);
    expect(surface.buffer!.getDoc()).toContain(`fub:digest="${TEST_DIGEST}" fub:pages="12"`);
    confirmButton().click();
    expect(changes).toHaveLength(2);
    const text = surface.buffer!.getDoc();
    expect(text).not.toContain(TEST_DIGEST);
    expect(text).toMatch(/fub:digest="sha256:[0-9a-f]{64}" fub:pages="10"/);
    expect(notices()).toEqual([]);
    expect(parent.querySelector(".pdf-surface > .sr-only")!.textContent!.trim()).toBe("Le annotazioni ora valgono per questa versione del PDF.");
    key("z", { ctrlKey: true });
    expect(surface.buffer!.getDoc()).toContain(TEST_DIGEST);
  });

  it("la stessa versione non dice niente", async () => {
    const { surface } = mount(bando, "bandi/Bando di gara.pdf.fubann", {
      transport: transportOf({ "bandi/Bando di gara.pdf": "test" }),
      loader: loaderOf(12),
    });
    await loaded("di 12");
    expect(notices()).toEqual([]);
    expect(confirmButton().hidden).toBe(true);
    expect(surface.buffer!.getDoc()).toBe(bando);
  });
});

describe("senza il PDF", () => {
  it("un PDF che non c'è: pagine bianche della misura scritta, e si annota senza legame", async () => {
    const { surface } = mount(bando, "bandi/Bando di gara.pdf.fubann", { transport: transportOf({}), loader: loaderOf(3) });
    await vi.waitFor(() => expect(notices()).toEqual(["Il PDF «Bando di gara.pdf» non c’è: le annotazioni si vedono su pagine bianche."]));
    // Senza PDF le pagine sono quelle che il file dice.
    expect(parent.querySelector(".pdf-page-count")!.textContent).toBe("di 12");
    drag([[10, 10], [60, 10], [110, 12]]);
    expect(surface.buffer!.getDoc()).toContain(`fub:digest="${TEST_DIGEST}" fub:pages="12"`);
  });

  it("senza pdf.js lo dice, e un file che non nomina un PDF anche", async () => {
    mount(NEW, "Bando.pdf.fubann", { transport: transportOf({ "Bando.pdf": "test" }) });
    await vi.waitFor(() => expect(notices()).toEqual([
      "Il PDF «Bando.pdf» non si legge (Motore PDF non caricato.): le annotazioni si vedono su pagine bianche.",
      SIZE_UNKNOWN,
    ]));
    mounted.pop()!.destroy();
    mount(NEW.replace(' fub:annotates="Bando.pdf"', ' fub:annotates="https://example.org/a.pdf"'), "Bando.pdf.fubann");
    await vi.waitFor(() => expect(notices()).toEqual(["Queste annotazioni non nominano un PDF del vault: si vedono su pagine bianche.", SIZE_UNKNOWN]));
  });

  it("un file di annotazioni che non si legge lo dice allo stato", () => {
    const { surface } = mount("<svg><g></svg>", "Bando.pdf.fubann");
    expect(surface.status!.unreadable!()).toBe(true);
    surface.buffer!.syncDoc(NEW);
    expect(surface.status!.unreadable!()).toBe(false);
  });

  // #321: le annotazioni scritte sulla A4 di ripiego cadevano fuori dalla
  // pagina quando poi il PDF si leggeva, più piccolo. Finché la misura vera
  // non è nota il foglio non scrive, e lo dice.
  it("senza la misura vera della pagina non si scrive, e l'avviso dice perché", async () => {
    const { surface, changes } = mount(NEW, "Bando.pdf.fubann", { transport: transportOf({ "Bando.pdf": "test" }) });
    await vi.waitFor(() => expect(notices()).toContain(SIZE_UNKNOWN));
    for (const tool of ["p", "r", "c", "n"]) {
      key(tool);
      drag([[100, 100], [200, 120], [300, 140]]);
    }
    expect(changes).toEqual([]);
    expect(surface.buffer!.getDoc()).toBe(NEW);
    // Gli strumenti che scrivono sono spenti, non soltanto muti.
    expect(parent.querySelector("[data-readonly]")).not.toBeNull();
  });

  it("mentre il PDF si legge non si scrive; letto, il segno nasce sulla pagina vera", async () => {
    let ready!: () => void;
    const waiting = new Promise<void>((resolve) => (ready = resolve));
    const slow: PdfEngineLoader = async (bytes) => {
      await waiting;
      return loaderOf(1)(bytes);
    };
    const { surface, changes } = mount(NEW, "Bando.pdf.fubann", { transport: transportOf({ "Bando.pdf": "test" }), loader: slow });
    key("p");
    drag([[100, 100], [200, 120], [300, 140]]);
    expect(changes).toEqual([]);
    // Mentre aspetta non dice niente: non è un errore.
    expect(notices()).toEqual([]);
    ready();
    await loaded("di 1");
    await vi.waitFor(() => expect(parent.querySelector("[data-readonly]")).toBeNull());
    key("p");
    drag([[100, 100], [200, 120], [300, 140]]);
    expect(changes).toHaveLength(1);
    expect(surface.buffer!.getDoc()).toContain('fub:page-size="600 800"');
  });

  it("senza il PDF si scrive sulle pagine di cui il file dice la misura, non sulle altre", async () => {
    const { surface, changes } = mount(bando, "bandi/Bando di gara.pdf.fubann", { transport: transportOf({}), loader: loaderOf(3) });
    await vi.waitFor(() => expect(notices()).toEqual(["Il PDF «Bando di gara.pdf» non c’è: le annotazioni si vedono su pagine bianche."]));
    // La pagina 2 non ha un gruppo, e la sua misura nessuno la sa.
    key("PageDown");
    await vi.waitFor(() => expect(field().value).toBe("2"));
    await vi.waitFor(() => expect(notices()).toContain(SIZE_UNKNOWN));
    key("p");
    drag([[100, 100], [200, 120], [300, 140]]);
    expect(changes).toEqual([]);
    expect(surface.buffer!.getDoc()).not.toContain('fub:page="2"');
    // La 3 ce l'ha: lì si scrive.
    key("PageDown");
    await vi.waitFor(() => expect(field().value).toBe("3"));
    await vi.waitFor(() => expect(notices()).not.toContain(SIZE_UNKNOWN));
    key("p");
    drag([[100, 100], [200, 120], [300, 140]]);
    expect(changes).toHaveLength(1);
  });

  // #321: la nota d'errore, con un perché lungo, era alta ~220 px: ogni riga
  // dell'avviso prendeva 16rem di altezza nella colonna dei messaggi.
  it("ogni riga dell'avviso sta su una riga: accorciata, col testo intero nel suggerimento", async () => {
    const reason = "Invalid PDF structure. ".repeat(12).trim();
    const broken: PdfEngineLoader = async () => {
      throw new Error(reason);
    };
    mount(NEW, "Bando.pdf.fubann", { transport: transportOf({ "Bando.pdf": "test" }), loader: broken });
    await vi.waitFor(() => expect(notices()[0]).toContain(reason));
    for (const line of parent.querySelectorAll<HTMLElement>(".pdf-notice-messages p")) expect(line.title).toBe(line.textContent);
    const rule = /\.pdf-notice-messages > \.vector-notice-text \{([^}]*)\}/.exec(structure)?.[1] ?? "";
    expect(rule).toMatch(/flex: none;/);
    expect(rule).toMatch(/white-space: nowrap;/);
    expect(rule).toMatch(/overflow: hidden;/);
    expect(rule).toMatch(/text-overflow: ellipsis;/);
  });

  it("ciò che sta fuori dalle pagine si conta", () => {
    mount(NEW.replace("</svg>", '  <rect x="0" y="0" width="1" height="1"/>\n</svg>'), "x.fubann");
    expect(notices()).toContain("1 elemento sta fuori dalle pagine: qui non si vede, nella sorgente sì.");
  });
});

describe("le pagine", () => {
  it("il numero scritto porta alla pagina, e i suoi tasti non sono comandi dell'editor", async () => {
    mount(NEW, "Bando.pdf.fubann", { transport: transportOf({ "Bando.pdf": "test" }), loader: loaderOf(3) });
    await loaded("di 3");
    const zoom = parent.querySelector(".draw-zoom-level")!.textContent;
    field().focus();
    field().value = "3";
    key("0", {}, field());
    expect(parent.querySelector(".draw-zoom-level")!.textContent).toBe(zoom);
    // Invio a metà di una composizione (le cifre larghe di un metodo
    // d'immissione) conferma il candidato, non porta alla pagina; Esc non
    // rimette il numero di prima.
    key("Enter", WEBKIT_COMPOSING, field());
    key("Escape", WEBKIT_COMPOSING, field());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sheet().getAttribute("aria-label")).toBe("Annotazioni di «Bando.pdf», pagina 1 di 3");
    expect(field().value).toBe("3");
    key("Enter", {}, field());
    await vi.waitFor(() => expect(sheet().getAttribute("aria-label")).toBe("Annotazioni di «Bando.pdf», pagina 3 di 3"));
    expect(parent.querySelector<HTMLButtonElement>(".pdf-page-next")!.disabled).toBe(true);
    field().value = "abc";
    field().dispatchEvent(new Event("change"));
    expect(field().value).toBe("3");
  });
});

describe("le note", () => {
  it("Invio con lo strumento Nota la chiede in un dialogo e la mette al centro della vista, dentro la pagina", async () => {
    const { surface } = mount(NEW, "Bando.pdf.fubann", { transport: transportOf({ "Bando.pdf": "test" }), loader: loaderOf(3) });
    await loaded("di 3");
    key("n");
    key("Enter");
    const dialog = document.querySelector<HTMLElement>(".shell-dialog")!;
    dialog.querySelector("textarea")!.value = "Chiedere all'ufficio gare.";
    dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await vi.waitFor(() => expect(surface.buffer!.getDoc()).toContain('fub:note="Chiedere all\'ufficio gare."'));
    // La vista di prova è vuota: il suo centro sta nell'angolo, e la nota
    // comincia dentro la pagina, a mezza misura dai bordi.
    expect(surface.buffer!.getDoc()).toMatch(/<g id="p0001" fub:page="1" fub:page-size="600 800">\n {4}<text id="o[a-z0-9]{8}" x="48" y="60"/);
  });

  /// Un tocco senza movimento come lo manda il motore, con gli eventi del
  /// mouse di compatibilità. Mouse e penna: `mousedown` subito dopo
  /// `pointerdown`, sul foglio. Dito: `mousedown`, `mouseup` e `click` solo
  /// dopo che il dito si è alzato, su ciò che sta sotto il punto in quel
  /// momento: il dialogo, se il tocco l'ha appena aperto.
  function tap(pointerType: "mouse" | "touch" | "pen", [x, y]: readonly [number, number]): void {
    const target = sheet();
    const init = { pointerId: pointerType === "touch" ? 2 : 1, pointerType, bubbles: true, cancelable: true, isPrimary: true, button: 0, clientX: x, clientY: y };
    const pointer = (type: string, buttons: number): PointerEvent => {
      const e = new PointerEvent(type, { ...init, buttons, pressure: buttons ? (pointerType === "pen" ? 0.5 : 1) : 0, width: pointerType === "touch" ? 2 : 1, height: pointerType === "touch" ? 2 : 1 });
      Object.defineProperty(e, "timeStamp", { value: (clock += 8) });
      return e;
    };
    const mouse = (type: string, at: EventTarget, buttons: number): void => {
      at.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons, clientX: x, clientY: y }));
    };
    /// Ciò che sta sotto il punto adesso: happy-dom non ha impaginazione, e
    /// il dialogo copre tutta la finestra.
    const under = (): EventTarget => document.querySelector(".shell-dialog") ?? target;
    target.dispatchEvent(pointer("pointerdown", 1));
    if (pointerType !== "touch") mouse("mousedown", target, 1);
    target.dispatchEvent(pointer("pointerup", 0));
    if (pointerType === "touch") {
      mouse("mousemove", under(), 0);
      mouse("mousedown", under(), 1);
    }
    mouse("mouseup", under(), 0);
    mouse("click", pointerType === "touch" ? under() : document.body, 0);
  }

  for (const pointer of ["mouse", "touch", "pen"] as const) {
    it(`toccare la pagina con lo strumento Nota (${pointer}) apre il dialogo e la nota nasce lì (IMP-3807)`, async () => {
      const { surface } = mount(NEW, "Bando.pdf.fubann", { transport: transportOf({ "Bando.pdf": "test" }), loader: loaderOf(3) });
      await loaded("di 3");
      key("n");
      tap(pointer, [120, 200]);
      const dialog = await vi.waitFor(() => {
        const found = document.querySelector<HTMLElement>(".shell-dialog");
        expect(found).not.toBeNull();
        return found!;
      });
      expect(dialog.querySelector("h2")!.textContent).toBe("Nuova nota");
      expect(document.activeElement).toBe(dialog.querySelector("textarea"));
      dialog.querySelector("textarea")!.value = "Verificare l'acconto.";
      dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
      await vi.waitFor(() => expect(surface.buffer!.getDoc()).toContain('fub:note="Verificare l\'acconto."'));
      // La riga della nota comincia nel punto toccato, nelle coordinate della pagina.
      expect(surface.buffer!.getDoc()).toMatch(/<text id="o[a-z0-9]{8}" x="120" y="2\d\d(\.\d+)?"/);
    });

    it(`toccare fuori dalla pagina con lo strumento Nota (${pointer}) non apre il dialogo e non scrive niente`, async () => {
      const { surface, changes } = mount(NEW, "Bando.pdf.fubann", { transport: transportOf({ "Bando.pdf": "test" }), loader: loaderOf(3) });
      await loaded("di 3");
      key("n");
      // La pagina è 600 × 800 punti, dall'angolo in alto a sinistra.
      tap(pointer, [650, 200]);
      tap(pointer, [120, -30]);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(document.querySelector(".shell-dialog")).toBeNull();
      expect(changes).toEqual([]);
      expect(surface.buffer!.getDoc()).toBe(NEW);
    });
  }
});

describe("gli strumenti delle annotazioni", () => {
  /// Il pozzo del colore della barra, col nome del colore.
  const color = (): string | null => parent.querySelector(".draw-toolbar .kit-color-well-button")?.getAttribute("aria-label") ?? null;
  it("la copertura è un rettangolo pieno del suo colore, e lo spessore non vale", async () => {
    const { surface } = mount(NEW, "Bando.pdf.fubann", { transport: transportOf({ "Bando.pdf": "test" }), loader: loaderOf(3) });
    await loaded("di 3");
    key("c");
    const widths = [...parent.querySelectorAll<HTMLButtonElement>(".draw-width")];
    expect(widths.every((button) => button.disabled)).toBe(true);
    expect(color()).toBe("Colore: Nero");
    drag([[20, 20], [120, 40], [220, 60]]);
    expect(surface.buffer!.getDoc()).toMatch(/<rect id="o[a-z0-9]{8}" x="20" y="20" width="200" height="40" fill="#000000"\/>/);
    // Ogni famiglia ricorda il suo colore: l'evidenziatore resta giallo.
    key("P", { shiftKey: true });
    expect(color()).toBe("Colore: Giallo");
    expect(widths.some((button) => !button.disabled)).toBe(true);
  });

  it("Invio su una nota scelta la cambia, e l'etichetta che segue il corpo continua a seguirlo", async () => {
    const { surface } = mount(bando, "bandi/Bando di gara.pdf.fubann", {
      transport: transportOf({ "bandi/Bando di gara.pdf": "test" }),
      loader: loaderOf(12),
    });
    await loaded("di 12");
    key("v");
    const start = new TextEncoder().encode(bando.slice(0, bando.indexOf('<text id="o4d5e6f7g"'))).byteLength;
    expect(surface.reveal!({ span: { start, end: start + 1 } } as never)).toBe(true);
    await vi.waitFor(() => expect(surface.selectedText!()?.primary).toMatch(/^<text id="o4d5e6f7g"/));
    key("Enter");
    const dialog = document.querySelector<HTMLElement>(".shell-dialog")!;
    expect(dialog.querySelector("h2")!.textContent).toBe("Modifica la nota");
    const body = dialog.querySelector("textarea")!;
    expect(body.value).toBe("Manca la firma del RUP: vedi l'allegato B.");
    expect(dialog.querySelector<HTMLInputElement>('input[type="text"]')!.value).toBe("");
    body.value = "Firma arrivata.";
    dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await vi.waitFor(() => expect(surface.buffer!.getDoc()).toContain('fub:note="Firma arrivata."'));
    expect(surface.buffer!.getDoc()).toMatch(/<text id="o4d5e6f7g" [^>]*fub:note="Firma arrivata\.">\n\s*<tspan[^>]*>Firma arrivata\.<\/tspan>/);
  });
});

describe("il doppio clic su una nota", () => {
  it("con la Selezione apre il dialogo della nota, come Invio (IMP-121)", async () => {
    mount(bando, "bandi/Bando di gara.pdf.fubann", {
      transport: transportOf({ "bandi/Bando di gara.pdf": "test" }),
      loader: loaderOf(12),
    });
    await loaded("di 12");
    key("v");
    // Al centro del testo «Importo da rivedere», due clic vicini.
    drag([[380, 146]]);
    drag([[380, 146]]);
    const dialog = document.querySelector<HTMLElement>(".shell-dialog");
    expect(dialog?.querySelector("h2")?.textContent).toBe("Modifica la nota");
    expect(dialog!.querySelector("textarea")!.value).toBe("L'importo a base d'asta è cambiato.\n\nChiedere conferma all'ufficio gare.");
  });
});

describe("la Lettura", () => {
  it("elenca le note pagina per pagina, porta alla pagina, e non si scrive", async () => {
    const { surface, changes } = mount(bando, "bandi/Bando di gara.pdf.fubann", {
      transport: transportOf({ "bandi/Bando di gara.pdf": "test" }),
      loader: loaderOf(12),
    });
    await loaded("di 12");
    const list = parent.querySelector<HTMLElement>(".pdf-list")!;
    expect(list.hidden).toBe(true);
    surface.setMode!("read");
    expect(parent.querySelector(".pdf-surface")!.getAttribute("data-mode")).toBe("read");
    expect(list.hidden).toBe(false);
    expect(list.querySelector("h2")!.textContent).toBe("Annotazioni");
    const pages = [...list.querySelectorAll<HTMLButtonElement>(".pdf-list-page")];
    expect(pages.map((button) => button.textContent)).toEqual(["Pagina 1", "Pagina 3"]);
    expect(pages[0]!.getAttribute("aria-current")).toBe("page");
    expect([...list.querySelectorAll(".pdf-list-note strong")].map((label) => label.textContent)).toEqual([
      "Importo da rivedere",
      "Manca la firma del RUP: vedi l'allegato B.",
    ]);
    expect([...list.querySelectorAll(".pdf-list-marks")].map((marks) => marks.textContent)).toEqual(["1 altro segno", "1 altro segno"]);
    pages[1]!.click();
    await vi.waitFor(() => expect(pages[1]!.getAttribute("aria-current")).toBe("page"));
    expect(field().value).toBe("3");
    drag([[10, 10], [60, 10], [110, 12]]);
    expect(changes).toEqual([]);
    expect(surface.selections!()).toBeUndefined();
  });
  it("reinquadra la pagina nello spazio che l'elenco le lascia, e al ritorno in Annota (UX-6300)", async () => {
    const { surface } = mount(bando, "bandi/Bando di gara.pdf.fubann", {
      transport: transportOf({ "bandi/Bando di gara.pdf": "test" }),
      loader: loaderOf(12),
    });
    await loaded("di 12");
    // happy-dom non impagina: la misura del foglio la dà il test. In Annota il
    // foglio è largo; in Lettura l'elenco accanto se ne prende una parte.
    let width = 1400;
    Object.defineProperty(sheet(), "clientWidth", { configurable: true, get: () => width });
    Object.defineProperty(sheet(), "clientHeight", { configurable: true, get: () => 900 });
    const page = parent.querySelector<HTMLElement>(".draw-page")!;
    /// Il bordo destro della pagina sullo schermo, in px del foglio.
    const right = (): number => {
      const [, left] = /translate\(([-\d.]+)px/.exec(page.style.transform) ?? [];
      return Number(left) + Number.parseFloat(page.style.width);
    };
    surface.setMode!("read");
    surface.setMode!("draw");
    // L'inquadratura di Annota, sul foglio largo.
    expect(right()).toBeGreaterThan(400);
    width = 400;
    surface.setMode!("read");
    expect(right()).toBeLessThanOrEqual(400);
    expect(Number(/translate\(([-\d.]+)px/.exec(page.style.transform)![1])).toBeGreaterThanOrEqual(0);
    width = 1400;
    surface.setMode!("draw");
    expect(right()).toBeGreaterThan(400);
  });
  it("nasconde gli strumenti: la colonna non resta sotto la pagina (IMP-122)", async () => {
    const style = document.createElement("style");
    style.textContent = structure;
    document.head.append(style);
    // happy-dom tiene lo stile calcolato anche quando cambia un attributo di
    // un antenato: due superfici, una per modalità, lette una volta sola.
    const files = { transport: transportOf({ "bandi/Bando di gara.pdf": "test" }), loader: loaderOf(12) };
    try {
      const reading = mount(bando, "bandi/Bando di gara.pdf.fubann", files);
      mount(bando, "bandi/Bando di gara.pdf.fubann", files);
      await vi.waitFor(() => expect(parent.querySelectorAll(".pdf-canvas")).toHaveLength(2));
      reading.surface.setMode!("read");
      const [read, draw] = [...parent.querySelectorAll<HTMLElement>(".pdf-surface")];
      expect(read!.dataset.mode).toBe("read");
      expect(getComputedStyle(read!.querySelector(".draw-rail")!).display).toBe("none");
      expect(getComputedStyle(read!.querySelector(".pdf-pages")!).display).not.toBe("none");
      expect(draw!.dataset.mode).toBe("draw");
      expect(getComputedStyle(draw!.querySelector(".draw-rail")!).display).not.toBe("none");
    } finally {
      style.remove();
    }
  });
});

describe("fuori dalla pagina", () => {
  /// I punti del tratto scritto, nelle coordinate della pagina.
  const inkPoints = (text: string): (readonly [number, number])[] => {
    const ink = decodeInk(/fub:ink="([^"]+)"/.exec(text)![1]!);
    return Array.from({ length: inkLength(ink) }, (_, i) => inkPoint(ink, i));
  };

  it("un tratto che comincia fuori non scrive niente, con ogni strumento che scrive", async () => {
    const { surface, changes } = mount(NEW, "Bando.pdf.fubann", { transport: transportOf({ "Bando.pdf": "test" }), loader: loaderOf(3) });
    await loaded("di 3");
    // Sopra la pagina, come il tester nel margine grigio (IMP-4802), e a destra.
    for (const tool of [() => key("P", { shiftKey: true }), () => key("p"), () => key("r"), () => key("l"), () => key("c")]) {
      tool();
      drag([[75, -84], [120, 40], [300, 60]]);
      drag([[650, 100], [400, 100], [200, 110]]);
    }
    expect(changes).toEqual([]);
    expect(surface.buffer!.getDoc()).toBe(NEW);
    // Dentro la pagina si scrive come prima.
    key("p");
    drag([[100, 100], [200, 100], [300, 110]]);
    expect(changes).toHaveLength(1);
  });

  it("un tratto che esce si ferma al bordo della pagina", async () => {
    const { surface } = mount(NEW, "Bando.pdf.fubann", { transport: transportOf({ "Bando.pdf": "test" }), loader: loaderOf(3) });
    await loaded("di 3");
    key("p");
    drag([[500, 100], [560, 100], [640, 100], [700, 100]]);
    const points = inkPoints(surface.buffer!.getDoc());
    expect(points[0]).toEqual([500, 100]);
    expect(points[points.length - 1]).toEqual([600, 100]);
    expect(Math.max(...points.map(([x]) => x))).toBe(600);
  });

  it("una forma che esce si ferma al bordo, e tenuta con Maiusc resta quadrata", async () => {
    const { surface } = mount(NEW, "Bando.pdf.fubann", { transport: transportOf({ "Bando.pdf": "test" }), loader: loaderOf(3) });
    await loaded("di 3");
    key("c");
    drag([[20, 20], [400, 400], [700, 900]]);
    expect(surface.buffer!.getDoc()).toMatch(/<rect id="o[a-z0-9]{8}" x="20" y="20" width="580" height="780" fill="#000000"\/>/);
    key("r");
    const target = sheet();
    target.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift", shiftKey: true, bubbles: true }));
    const shifted = (type: string, [x, y]: readonly [number, number], buttons: number): PointerEvent => {
      const e = new PointerEvent(type, { ...MOUSE, bubbles: true, cancelable: true, isPrimary: true, button: type === "pointermove" ? -1 : 0, buttons, pressure: buttons ? 0.5 : 0, clientX: x, clientY: y, shiftKey: true });
      Object.defineProperty(e, "timeStamp", { value: (clock += 8) });
      return e;
    };
    target.dispatchEvent(shifted("pointerdown", [500, 600], 1));
    target.dispatchEvent(shifted("pointermove", [650, 900], 1));
    target.dispatchEvent(shifted("pointerup", [650, 900], 0));
    expect(surface.buffer!.getDoc()).toMatch(/<rect id="o[a-z0-9]{8}" x="500" y="600" width="100" height="100"/);
  });

  it("fuori dalla pagina gli strumenti che scrivono lasciano la mira per il cursore normale", async () => {
    mount(NEW, "Bando.pdf.fubann", { transport: transportOf({ "Bando.pdf": "test" }), loader: loaderOf(3) });
    await loaded("di 3");
    const hover = ([x, y]: readonly [number, number]): void => {
      sheet().dispatchEvent(new PointerEvent("pointermove", { ...MOUSE, bubbles: true, button: -1, buttons: 0, clientX: x, clientY: y }));
    };
    hover([650, 100]);
    expect(sheet().hasAttribute("data-off-page")).toBe(true);
    // La punta dell'evidenziatore non si vede lì.
    expect(sheet().hasAttribute("data-nib")).toBe(false);
    hover([300, 100]);
    expect(sheet().hasAttribute("data-off-page")).toBe(false);
    expect(sheet().hasAttribute("data-nib")).toBe(true);
    hover([300, -20]);
    sheet().dispatchEvent(new PointerEvent("pointerleave", { ...MOUSE }));
    expect(sheet().hasAttribute("data-off-page")).toBe(false);
    expect(structure).toMatch(/\.draw-surface\[data-off-page\]:is\([^)]*\[data-tool="highlighter"\][^)]*\) \{\n {2}cursor: default;/);
  });

  it("un file con segni già fuori dalla pagina si apre com'era: niente si sposta e niente si scrive", async () => {
    const old = NEW.replace(
      "</svg>",
      '  <g id="p0001" fub:page="1" fub:page-size="600 800">\n    <rect id="oaaaaaaaa" x="75" y="-84" width="100" height="10" fill="#000000"/>\n  </g>\n</svg>',
    );
    const { surface, changes } = mount(old, "Bando.pdf.fubann", { transport: transportOf({ "Bando.pdf": "test" }), loader: loaderOf(3) });
    await loaded("di 3");
    expect(notices()).toEqual([]);
    expect(changes).toEqual([]);
    expect(surface.buffer!.getDoc()).toBe(old);
    // Si sceglie ancora, e un tratto nuovo sulla pagina lo lascia dov'è.
    key("v");
    drag([[60, -100], [200, -60]]);
    expect(surface.selectedText!()?.primary).toMatch(/^<rect id="oaaaaaaaa" x="75" y="-84"/);
    key("p");
    drag([[100, 100], [200, 100], [300, 110]]);
    expect(surface.buffer!.getDoc()).toContain('<rect id="oaaaaaaaa" x="75" y="-84" width="100" height="10" fill="#000000"/>');
  });
});

describe("i rimandi", () => {
  it("portano alla pagina dell'oggetto e lo scelgono", async () => {
    const { surface } = mount(bando, "bandi/Bando di gara.pdf.fubann", {
      transport: transportOf({ "bandi/Bando di gara.pdf": "test" }),
      loader: loaderOf(12),
    });
    await loaded("di 12");
    const start = new TextEncoder().encode(bando.slice(0, bando.indexOf('<rect id="o1a2b3c4d"'))).byteLength;
    expect(surface.reveal!({ span: { start, end: start + 1 } } as never)).toBe(true);
    await vi.waitFor(() => expect(field().value).toBe("3"));
    await vi.waitFor(() => expect(surface.selectedText!()?.primary).toMatch(/^<rect id="o1a2b3c4d"/));
    const outside = new TextEncoder().encode(bando.slice(0, bando.indexOf("<title>"))).byteLength;
    expect(surface.reveal!({ span: { start: outside, end: outside + 1 } } as never)).toBe(false);
  });
});
