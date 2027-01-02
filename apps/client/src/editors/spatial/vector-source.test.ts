// @vitest-environment happy-dom
// «Sorgente» di un disegno: il testo passa fra il disegno e l'editor SVG solo
// al cambio di modalità, una sola superficie ha il testo di adesso, e un
// caricamento lento o fallito non lascia niente a metà.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorSurface, SurfaceMountContext } from "../core/registry";
import type { EditorChange } from "../core/text-operation";
import { notify } from "../../ui/notify";
import { VECTOR_MODES } from "./modes";
import { byteOfLine, withSourceMode, type DrawingLink, type SvgSourceModule } from "./vector-source";

vi.mock("../../ui/notify", () => ({ notify: vi.fn() }));

/// Chi ascolta la lingua: il test la cambia chiamandoli.
const languageListeners: Array<() => void> = [];
vi.mock("../../i18n/strings", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../i18n/strings")>();
  return {
    ...real,
    onLanguage: (listener: () => void) => {
      languageListeners.push(listener);
      return () => {
        const at = languageListeners.indexOf(listener);
        if (at >= 0) languageListeners.splice(at, 1);
      };
    },
  };
});

type Log = string[];

/// Una superficie finta che scrive nel registro ciò che le si chiede.
function fakeSurface(name: string, log: Log, modes = VECTOR_MODES, extra: Partial<EditorSurface> = {}): EditorSurface & { text: string; readOnly: boolean; covers: string[] | undefined } {
  const self: { text: string; readOnly: boolean; [key: string]: unknown } = {
    text: "",
    readOnly: false,
    covers: undefined as string[] | undefined,
    family: "canvas" as const,
    profile: name,
    surfaceId: "p1",
    modes,
    defaultMode: "draw",
    setMode: (mode: string) => void log.push(`${name}.setMode(${mode})`),
    buffer: {
      setDoc: (text: string) => {
        log.push(`${name}.setDoc`);
        self.text = text;
      },
      syncDoc: (update: string | EditorChange) => {
        log.push(`${name}.syncDoc`);
        self.text = typeof update === "string" ? update : update.text;
      },
      getDoc: () => self.text,
    },
    focus: () => void log.push(`${name}.focus`),
    setReadOnly: (value: boolean) => {
      self.readOnly = value;
    },
    selections: () => ({ main: 0, ranges: [{ anchor: name.length, head: name.length }] }) as never,
    destroy: () => void log.push(`${name}.destroy`),
    ...extra,
  };
  return self as never;
}

let parent: HTMLElement;
let log: Log;
let inner: ReturnType<typeof fakeSurface>;
let source: ReturnType<typeof fakeSurface> | null;
let sourceOptions: { onChange(change: EditorChange): void; history?(step: "undo" | "redo"): boolean } | null;
let loader: { resolve(module: SvgSourceModule): void; reject(error: unknown): void; calls: number };
let changes: EditorChange[];
/// Le righe accese con `markError`, a parte da `log`: alcuni test lo confrontano intero.
let marks: (number | null)[];

function module(): SvgSourceModule {
  return {
    // Il ritardo vero è una costante; qui ne basta uno corto.
    SVG_PREVIEW_MS: 5 as never,
    mountSvgSurface: (context: SurfaceMountContext, options) => {
      source = fakeSurface("source", log, [], { markError: (line: number | null) => void marks.push(line) } as never);
      sourceOptions = options;
      context.parent.append(Object.assign(document.createElement("div"), { className: "cm-editor" }));
      return source as never;
    },
    checkSvg: (text: string) => (text.includes("ROTTO") ? { ok: false, problem: { kind: "parse", line: 2, column: 3, reason: "x" } } : { ok: true, size: null }) as never,
    problemText: () => "SVG non valido alla riga 2, colonna 3: x",
  };
}

function mount(drawing?: DrawingLink, extra: Partial<EditorSurface> = {}): EditorSurface {
  const promise = new Promise<SvgSourceModule>((resolve, reject) => {
    loader = { resolve, reject, calls: 0 };
  });
  return withSourceMode(
    { paneId: "p1", documentId: "disegni/casa.svg", parent },
    (context) => {
      inner = fakeSurface("inner", log, VECTOR_MODES, extra);
      context.parent.append(Object.assign(document.createElement("div"), { className: "vector-surface" }));
      return inner;
    },
    { onChange: (change) => changes.push(change), onSelectionChange: () => log.push("selection"), ...(drawing === undefined ? {} : { drawing }) },
    () => {
      loader.calls++;
      return promise;
    },
  );
}

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 4; tick++) await Promise.resolve();
};

const arrive = async (): Promise<void> => {
  loader.resolve(module());
  await settle();
};

const hosts = () => ({
  vector: !parent.querySelector<HTMLElement>(".vector-host")!.hidden,
  source: !parent.querySelector<HTMLElement>(".vector-source")!.hidden,
});

beforeEach(() => {
  parent = document.createElement("div");
  document.body.append(parent);
  log = [];
  marks = [];
  source = null;
  sourceOptions = null;
  changes = [];
  vi.mocked(notify).mockClear();
});

afterEach(() => {
  parent.remove();
});

describe("la terza modalità", () => {
  it("si aggiunge a quelle del disegno, con un id suo", () => {
    const surface = mount();
    expect(surface.modes.map((mode) => mode.id)).toEqual(["read", "draw", "svg-source"]);
    expect(surface.defaultMode).toBe("draw");
    expect(() => surface.setMode("source")).toThrow(RangeError);
    expect(parent.querySelector(".vector-host .vector-surface")).not.toBeNull();
  });

  it("all'ingresso spegne il disegno, carica l'editor una volta e gli dà il testo dopo la modalità", async () => {
    const surface = mount();
    surface.buffer!.setDoc("<svg>uno</svg>");
    surface.focus!();
    log.length = 0;
    surface.setMode("svg-source");
    expect(log).toContain("inner.setMode(read)");
    expect(hosts()).toEqual({ vector: false, source: true });
    expect(loader.calls).toBe(1);
    // Prima che arrivi, il testo è ancora quello del disegno.
    expect(surface.buffer!.getDoc()).toBe("<svg>uno</svg>");
    surface.focus!();
    await arrive();
    expect(log.indexOf("source.setMode(source)")).toBeLessThan(log.indexOf("source.setDoc"));
    expect(source!.text).toBe("<svg>uno</svg>");
    // Chi aveva chiesto il fuoco prima dell'arrivo lo riceve.
    expect(log).toContain("source.focus");
    surface.setMode("draw");
    surface.setMode("svg-source");
    expect(loader.calls).toBe(1);
  });

  it("uscendo non lascia la selezione di testo nella sorgente nascosta, dove andrebbe l'incolla", async () => {
    const surface = mount();
    surface.buffer!.setDoc("<svg>uno</svg>");
    surface.setMode("svg-source");
    await arrive();
    document.getSelection()!.selectAllChildren(parent.querySelector(".vector-source")!);
    surface.setMode("draw");
    expect(document.getSelection()!.rangeCount).toBe(0);
    // Una selezione altrove nella pagina resta.
    surface.setMode("svg-source");
    document.getSelection()!.selectAllChildren(document.body);
    surface.setMode("draw");
    expect(document.getSelection()!.rangeCount).toBe(1);
  });

  it("un testo buono arriva al disegno dopo la pausa, uno rotto no", async () => {
    vi.useFakeTimers();
    try {
      const surface = mount();
      surface.buffer!.setDoc("<svg>uno</svg>");
      surface.setMode("svg-source");
      loader.resolve(module());
      await vi.advanceTimersByTimeAsync(0);
      source!.text = "<svg>due</svg>";
      sourceOptions!.onChange({ text: source!.text, operation: null } as unknown as EditorChange);
      expect(inner.text).toBe("<svg>uno</svg>");
      await vi.advanceTimersByTimeAsync(10);
      expect(inner.text).toBe("<svg>due</svg>");
      source!.text = "<svg>ROTTO";
      sourceOptions!.onChange({ text: source!.text, operation: null } as unknown as EditorChange);
      await vi.advanceTimersByTimeAsync(10);
      expect(inner.text).toBe("<svg>due</svg>");
    } finally {
      vi.useRealTimers();
    }
  });

  it("cambiare lingua fuori da Sorgente non riporta nel disegno il testo vecchio", async () => {
    const surface = mount();
    surface.buffer!.setDoc("<svg>uno</svg>");
    surface.setMode("svg-source");
    await arrive();
    surface.setMode("draw");
    // Si disegna dopo essere usciti da Sorgente.
    inner.text = "<svg>disegnato dopo</svg>";
    log.length = 0;
    for (const listener of [...languageListeners]) listener();
    expect(inner.text).toBe("<svg>disegnato dopo</svg>");
    expect(log).not.toContain("inner.syncDoc");
  });

  it("ciò che si scrive arriva alla sessione, e al disegno non a ogni battuta", async () => {
    const surface = mount();
    surface.buffer!.setDoc("<svg>uno</svg>");
    surface.setMode("svg-source");
    await arrive();
    source!.text = "<svg>due</svg>";
    sourceOptions!.onChange({ text: "<svg>due</svg>", operation: null } as unknown as EditorChange);
    expect(changes).toHaveLength(1);
    expect(surface.buffer!.getDoc()).toBe("<svg>due</svg>");
    expect(inner.text).toBe("<svg>uno</svg>");
    // Un testo da fuori va solo alla superficie che si vede.
    log.length = 0;
    surface.buffer!.syncDoc("<svg>tre</svg>");
    expect(log).toEqual(["source.syncDoc"]);
    log.length = 0;
    surface.setMode("draw");
    expect(log).toEqual(["inner.syncDoc", "inner.setMode(draw)"]);
    expect(inner.text).toBe("<svg>tre</svg>");
    expect(hosts()).toEqual({ vector: true, source: false });
    // Il disegno cambiato si riporta nella sorgente al rientro.
    inner.text = "<svg>quattro</svg>";
    surface.setMode("svg-source");
    expect(source!.text).toBe("<svg>quattro</svg>");
  });

  it("un testo che non si legge si dice sotto, con la riga", async () => {
    vi.useFakeTimers();
    try {
      const surface = mount();
      surface.buffer!.setDoc("<svg/>\n<g>\n</svg>");
      surface.setMode("svg-source");
      loader.resolve(module());
      await vi.advanceTimersByTimeAsync(0);
      const bar = parent.querySelector<HTMLElement>(".vector-source-error")!;
      expect(bar.hidden).toBe(true);
      source!.text = "<svg/>\nROTTO\n</svg>";
      sourceOptions!.onChange({ text: source!.text, operation: null } as unknown as EditorChange);
      await vi.advanceTimersByTimeAsync(10);
      expect(bar.hidden).toBe(false);
      expect(bar.querySelector(".vector-source-error-text")!.textContent).toBe(
        "Riga 2: x. Il disegno resta all'ultima versione buona.",
      );
      const go = bar.querySelector<HTMLButtonElement>("button")!;
      expect(go.textContent).toBe("Vai alla riga");
      const reveal = vi.fn(() => true);
      source!.reveal = reveal;
      go.click();
      expect(reveal).toHaveBeenCalledWith({ span: { start: 9, end: 9 } });
      // Tornati al disegno col testo rotto, rientrare porta sull'errore.
      reveal.mockClear();
      surface.setMode("draw");
      inner.text = source!.text;
      surface.setMode("svg-source");
      expect(reveal).toHaveBeenCalledWith({ span: { start: 9, end: 9 } });
    } finally {
      vi.useRealTimers();
    }
  });

  it("la riga che non si legge si accende nell'editor e si spegne quando si legge", async () => {
    vi.useFakeTimers();
    try {
      const surface = mount();
      surface.buffer!.setDoc("<svg/>\n<g>\n</svg>");
      surface.setMode("svg-source");
      loader.resolve(module());
      await vi.advanceTimersByTimeAsync(0);
      expect(marks).toEqual([null]);
      source!.text = "<svg/>\nROTTO\n</svg>";
      sourceOptions!.onChange({ text: source!.text, operation: null } as unknown as EditorChange);
      await vi.advanceTimersByTimeAsync(10);
      expect(marks).toEqual([null, 2]);
      source!.text = "<svg/>\n<g/>\n</svg>";
      sourceOptions!.onChange({ text: source!.text, operation: null } as unknown as EditorChange);
      await vi.advanceTimersByTimeAsync(10);
      expect(marks).toEqual([null, 2, null]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("senza un'ultima versione buona dice solo «Riga N: motivo.»", async () => {
    vi.useFakeTimers();
    try {
      const surface = mount();
      surface.buffer!.setDoc("<svg/>\nROTTO\n</svg>");
      surface.setMode("svg-source");
      loader.resolve(module());
      await vi.advanceTimersByTimeAsync(0);
      expect(parent.querySelector(".vector-source-error-text")!.textContent).toBe("Riga 2: x.");
    } finally {
      vi.useRealTimers();
    }
  });

  it("un disegno che non si legge si legge in Sorgente, e lo stato lo sa", async () => {
    const status = { counts: true, items: () => [], subscribe: () => () => {}, unreadable: () => true };
    const surface = mount(undefined, { status });
    expect(surface.status!.unreadable!()).toBe(true);
    surface.setMode("svg-source");
    loader.resolve(module());
    await vi.waitFor(() => expect(source).not.toBeNull());
    expect(surface.status!.unreadable!()).toBe(false);
    surface.setMode("draw");
    expect(surface.status!.unreadable!()).toBe(true);
  });

  it("un caricamento fallito lo dice, e le altre modalità restano", async () => {
    const surface = mount();
    surface.setMode("svg-source");
    loader.reject(new Error("rete"));
    await settle();
    expect(parent.querySelector(".vector-source .vector-notice")!.textContent).toBe("Il testo del disegno non si è potuto aprire.");
    expect(notify).toHaveBeenCalledWith(expect.any(String), "guasto");
    surface.setMode("draw");
    expect(hosts()).toEqual({ vector: true, source: false });
    // Al prossimo ingresso si riprova.
    surface.setMode("svg-source");
    expect(loader.calls).toBe(2);
  });

  it("dopo un caricamento fallito, il nuovo tentativo riuscito toglie l'avviso", async () => {
    let attempt = 0;
    const surface = withSourceMode(
      { paneId: "p1", documentId: "disegni/casa.svg", parent },
      () => (inner = fakeSurface("inner", log)),
      { onChange: () => {}, onSelectionChange: () => {} },
      () => (attempt++ === 0 ? Promise.reject(new Error("rete")) : Promise.resolve(module())),
    );
    surface.setMode("svg-source");
    await settle();
    expect(parent.querySelector(".vector-source .vector-notice")).not.toBeNull();
    surface.setMode("draw");
    surface.setMode("svg-source");
    await settle();
    expect(parent.querySelector(".vector-source .cm-editor")).not.toBeNull();
    expect(parent.querySelector(".vector-source .vector-notice")).toBeNull();
  });

  it("un rimando promesso durante il caricamento, uscendo prima che arrivi, va al disegno", async () => {
    const surface = mount();
    const innerReveal = vi.fn(() => true);
    inner.reveal = innerReveal;
    surface.setMode("svg-source");
    expect(surface.reveal!({ span: { start: 4, end: 4 } })).toBe(true);
    surface.setMode("draw");
    expect(innerReveal).toHaveBeenCalledWith({ span: { start: 4, end: 4 } });
    expect(notify).not.toHaveBeenCalled();
    await arrive();
    expect(innerReveal).toHaveBeenCalledTimes(1);
  });

  it("un rimando che il disegno non raggiunge, uscendo prima del caricamento, lo dice", async () => {
    const surface = mount();
    inner.reveal = () => false;
    surface.setMode("svg-source");
    surface.reveal!({ span: { start: 4, end: 4 } });
    surface.setMode("draw");
    expect(notify).toHaveBeenCalledWith(expect.any(String), "info");
  });

  it("la finestra «Esporta» vede ciò che si è appena scritto, senza aspettare la pausa", async () => {
    const seen: string[] = [];
    const surface = withSourceMode(
      { paneId: "p1", documentId: "disegni/casa.svg", parent },
      () => (inner = fakeSurface("inner", log, VECTOR_MODES, {
        exportWindow: { available: () => true, open: async () => (seen.push(inner.text), null) },
      })),
      { onChange: () => {}, onSelectionChange: () => {} },
      () => Promise.resolve(module()),
    );
    surface.buffer!.setDoc("<svg>uno</svg>");
    surface.setMode("svg-source");
    await settle();
    source!.text = "<svg>due</svg>";
    sourceOptions!.onChange({ text: source!.text, operation: null } as unknown as EditorChange);
    await surface.exportWindow!.open();
    expect(seen).toEqual(["<svg>due</svg>"]);
    surface.destroy();
  });

  it("un errore nel montaggio distrugge l'editor a metà e lo dice", async () => {
    const surface = mount();
    surface.setMode("svg-source");
    const broken = module();
    broken.mountSvgSurface = (context, options) => {
      const mounted = module().mountSvgSurface(context, options);
      mounted.setMode = () => {
        throw new Error("rotto");
      };
      return mounted;
    };
    loader.resolve(broken);
    await settle();
    expect(log).toContain("source.destroy");
    expect(notify).toHaveBeenCalledWith(expect.any(String), "guasto");
    expect(surface.buffer!.getDoc()).toBe(inner.text);
  });

  it("un rimando arrivato durante il caricamento va al testo, non al disegno nascosto", async () => {
    const surface = mount();
    const innerReveal = vi.fn(() => false);
    inner.reveal = innerReveal;
    surface.setMode("svg-source");
    expect(surface.reveal!({ span: { start: 4, end: 4 } })).toBe(true);
    const sourceReveal = vi.fn(() => true);
    const loaded = module();
    const mountSvg = loaded.mountSvgSurface;
    loaded.mountSvgSurface = (context, options) => Object.assign(mountSvg(context, options), { reveal: sourceReveal });
    loader.resolve(loaded);
    await settle();
    expect(innerReveal).not.toHaveBeenCalled();
    expect(sourceReveal).toHaveBeenCalledWith({ span: { start: 4, end: 4 } });
    expect(notify).not.toHaveBeenCalled();
  });

  it("chiuso durante il caricamento, non monta niente", async () => {
    const surface = mount();
    surface.setMode("svg-source");
    surface.destroy();
    await arrive();
    expect(source).toBeNull();
    expect(parent.children).toHaveLength(0);
    expect(log).toContain("inner.destroy");
  });

  it("la sola lettura chiesta prima dell'arrivo raggiunge l'editor", async () => {
    const surface = mount();
    surface.setReadOnly!(true);
    surface.setMode("svg-source");
    await arrive();
    expect(source!.readOnly).toBe(true);
    expect(inner.readOnly).toBe(true);
  });

  it("chiusa, distrugge entrambe e toglie gli host", async () => {
    const surface = mount();
    surface.setMode("svg-source");
    await arrive();
    surface.destroy();
    expect(log).toEqual(expect.arrayContaining(["source.destroy", "inner.destroy"]));
    expect(parent.children).toHaveLength(0);
  });

  it("lo spazio di lavoro e le schede restano quelli vivi del disegno", () => {
    let workspace: unknown = undefined;
    const surface = withSourceMode(
      { paneId: "p1", documentId: "d.svg", parent },
      () => {
        const made = fakeSurface("inner", log);
        Object.defineProperty(made, "workspace", { get: () => workspace });
        return made;
      },
      { onChange: () => {}, onSelectionChange: () => {} },
      () => new Promise(() => {}),
    );
    expect(surface.workspace).toBeUndefined();
    workspace = { current: "simple" };
    expect(surface.workspace).toBe(workspace);
  });
});

describe("byteOfLine", () => {
  it("conta i byte fino alla colonna della riga", () => {
    expect(byteOfLine("ab\ncd", 2, 1)).toBe(3);
    expect(byteOfLine("à\nxy", 2, 2)).toBe(4);
    expect(byteOfLine("a", 9, 9)).toBe(1);
  });
});

describe("la cronologia del disegno in Sorgente", () => {
  /// Un disegno finto con la sua pila: ciò che si scrive è un passo.
  const link = (editable = true, keeps = false) => {
    const calls: string[] = [];
    const past: string[] = [];
    const future: string[] = [];
    const drawing: DrawingLink = {
      write: (text) => {
        calls.push(`write:${text}`);
        past.push(inner.text);
        inner.text = text;
        future.length = 0;
        return true;
      },
      history: (step) => {
        const [from, to] = step === "undo" ? [past, future] : [future, past];
        const back = from.pop();
        if (back === undefined) return false;
        calls.push(step);
        to.push(inner.text);
        inner.text = back;
        return true;
      },
      good: () => inner.text,
      keeps: () => keeps,
      editable: () => editable,
    };
    return { calls, drawing };
  };
  const write = (text: string) => {
    source!.text = text;
    sourceOptions!.onChange({ text, operation: null as never, origin: "input" });
  };
  afterEach(() => vi.useRealTimers());

  it("ciò che si scrive arriva al disegno come suo passo, non come testo da fuori", async () => {
    vi.useFakeTimers();
    const { calls, drawing } = link();
    const surface = mount(drawing);
    surface.buffer!.setDoc("A");
    surface.setMode("svg-source");
    await arrive();
    log.length = 0;
    write("B");
    vi.advanceTimersByTime(10);
    expect(calls).toEqual(["write:B"]);
    expect(log).not.toContain("inner.syncDoc");
  });

  it("un testo da fuori in Sorgente va al disegno senza passo", async () => {
    vi.useFakeTimers();
    const { calls, drawing } = link();
    const surface = mount(drawing);
    surface.buffer!.setDoc("A");
    surface.setMode("svg-source");
    await arrive();
    surface.buffer!.syncDoc("C");
    vi.advanceTimersByTime(10);
    expect(calls).toEqual([]);
    expect(inner.text).toBe("C");
  });

  it("Ctrl Z in Sorgente scrive prima ciò che aspetta, poi annulla nel disegno e riporta il testo", async () => {
    vi.useFakeTimers();
    const { calls, drawing } = link();
    const surface = mount(drawing);
    surface.buffer!.setDoc("A");
    surface.setMode("svg-source");
    await arrive();
    write("B");
    expect(sourceOptions!.history!("undo")).toBe(true);
    expect(calls).toEqual(["write:B", "undo"]);
    expect(source!.text).toBe("A");
    sourceOptions!.history!("redo");
    expect(source!.text).toBe("B");
  });

  it("entrando col testo già rotto, dice che il disegno resta all'ultima versione buona solo se ne tiene una", async () => {
    vi.useFakeTimers();
    for (const [keeps, said] of [[true, "Riga 2: x. Il disegno resta all'ultima versione buona."], [false, "Riga 2: x."]] as const) {
      const surface = mount(link(true, keeps).drawing);
      surface.buffer!.setDoc("<svg/>\nROTTO\n</svg>");
      surface.setMode("svg-source");
      await arrive();
      expect([...parent.querySelectorAll(".vector-source-error-text")].pop()!.textContent).toBe(said);
    }
  });

  it("con un testo rotto Ctrl Z riporta l'ultima versione buona, Ctrl Shift Z il testo rotto", async () => {
    vi.useFakeTimers();
    const { calls, drawing } = link();
    const surface = mount(drawing);
    surface.buffer!.setDoc("A");
    surface.setMode("svg-source");
    await arrive();
    write("ROTTO");
    sourceOptions!.history!("undo");
    expect(calls).toEqual([]);
    expect(source!.text).toBe("A");
    expect(changes[changes.length - 1]).toMatchObject({ text: "A", origin: "undo" });
    sourceOptions!.history!("redo");
    expect(source!.text).toBe("ROTTO");
    expect(changes[changes.length - 1]).toMatchObject({ text: "ROTTO", origin: "redo" });
  });

  it("con un testo rotto Ctrl Shift Z non ripete il disegno sotto il testo", async () => {
    vi.useFakeTimers();
    const { calls, drawing } = link();
    const surface = mount(drawing);
    surface.buffer!.setDoc("A");
    surface.setMode("svg-source");
    await arrive();
    write("B");
    sourceOptions!.history!("undo");
    write("ROTTO");
    calls.length = 0;
    expect(sourceOptions!.history!("redo")).toBe(true);
    expect(calls).toEqual([]);
    expect(source!.text).toBe("ROTTO");
  });

  it("un disegno senza cronologia sua lascia Ctrl Z al testo", async () => {
    vi.useFakeTimers();
    const { calls, drawing } = link(false);
    const surface = mount(drawing);
    surface.buffer!.setDoc("A");
    surface.setMode("svg-source");
    await arrive();
    expect(sourceOptions!.history!("undo")).toBe(false);
    expect(calls).toEqual([]);
  });

  it("in sola lettura Ctrl Z in Sorgente non fa niente", async () => {
    const { calls, drawing } = link();
    const surface = mount(drawing);
    surface.buffer!.setDoc("A");
    surface.setReadOnly!(true);
    surface.setMode("svg-source");
    await arrive();
    expect(sourceOptions!.history!("undo")).toBe(true);
    expect(calls).toEqual([]);
  });
});
