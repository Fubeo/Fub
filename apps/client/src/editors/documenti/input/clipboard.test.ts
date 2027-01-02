// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { declareClipboard, type ClipboardEntry, type RichClipboard } from "../../../platform/clipboard";
import { createPartContext, type DocumentHandle, type DxCommandExtra, type DxStateValue, type PaneState } from "../context";
import { DocCommandSkipped, type DocCommandOutcome } from "../engine/client";
import type { DocSelection } from "../engine/protocol";
import { CUT_WAIT_MS, mountClipboard } from "./clipboard";

const notify = vi.hoisted(() => vi.fn());
vi.mock("../../../ui/notify", () => ({ notify }));

const INITIAL: DxStateValue = {
  mode: "pagina",
  look: null,
  readonly: false,
  tab: null,
  hf: false,
  tool: null,
  dock: null,
  zoom: 1,
  zoomShown: 1,
  ink: "light",
  selectedObject: null,
  chosen: null,
  broken: false,
};

const sel = (from: number, to: number): DocSelection => ({
  anchor: { story: "body", path: [0], off: from },
  focus: { story: "body", path: [0], off: to },
});

function clipboard(entries: Record<string, string>, files: File[] = []): { clipboardData: Pick<DataTransfer, "files" | "getData"> } {
  return { clipboardData: { files: files as unknown as FileList, getData: (type: string) => entries[type] ?? "" } };
}

function event<T extends object>(type: string, fields: T): Event & T {
  return Object.assign(new Event(type, { bubbles: true, cancelable: true }), fields);
}

const entry = (items: Record<string, string>): ClipboardEntry => ({
  types: Object.keys(items),
  getType: async (type) => new Blob([items[type] ?? ""], { type }),
});

const flush = (ms = 0): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const close of cleanups.splice(0)) close();
  document.body.replaceChildren();
  notify.mockClear();
  vi.restoreAllMocks();
});

interface RecordedCmd {
  readonly command: string;
  readonly params?: unknown;
}

/** Gli appunti montati sopra un contesto finto che registra i comandi del motore. */
function setup(initialSelection: DocSelection | null = sel(0, 1), shared: object = {}) {
  let current = initialSelection;
  let currentEntries: readonly ClipboardEntry[] = [];
  let writes = 0;
  let write: () => Promise<void> = async () => {};
  let inFlight = 0;
  let queue: Promise<unknown> = Promise.resolve();
  let answer: (command: string, params?: unknown) => unknown | Promise<unknown> = () => null;
  const sent: RecordedCmd[] = [];
  const edited = vi.fn();

  const doc = {
    cmd: vi.fn((command: string, params?: unknown, extra?: DxCommandExtra): Promise<DocCommandOutcome> => {
      const run = async (): Promise<DocCommandOutcome> => {
        const decided = extra?.decide ? await extra.decide({} as never) : params;
        if (extra?.decide && decided === null) throw new DocCommandSkipped(command);
        sent.push({ command, ...(decided === undefined ? {} : { params: decided }) });
        const result = await answer(command, decided);
        return { result, pageCount: 1, dirtyPages: [], selection: current ?? sel(0, 0), also: [], caret: null, rects: [], revision: 2, geometry: "a" };
      };
      inFlight += 1;
      const next = queue.then(run);
      const done = (): void => {
        inFlight -= 1;
      };
      queue = next.then(done, done);
      return next;
    }),
    busy: () => inFlight > 0,
    shared,
  } as unknown as DocumentHandle;

  const root = document.createElement("div");
  const ime = document.createElement("textarea");
  root.append(ime);
  document.body.append(root);

  const pane: PaneState = {
    selection: () => current,
    also: () => [],
    setSelection: () => {},
    seek: async () => false,
    scroller: root,
    focused: () => true,
    caret: () => null,
    view: () => ({ u: 1, tops: [0], widths: [595], heights: [800] }),
    subscribe: () => () => {},
  };

  const handle = createPartContext({
    doc,
    file: { id: () => "Documenti/Lettera.docx" } as never,
    pane,
    painter: {} as never,
    layers: { root, content: root, marks: root, chrome: root, stage: root, ime } as never,
    shell: { requestMode: vi.fn(), requestLook: vi.fn(), showPanel: vi.fn() },
    initial: INITIAL,
    dev: true,
  });

  const rich: RichClipboard = {
    write: async (content) => {
      await Promise.all(Object.values(content));
      await write();
      writes += 1;
    },
    read: async () => currentEntries,
    supports: () => true,
  };
  const undeclare = declareClipboard(async () => {
    writes += 1;
  }, rich);

  const failures = handle.mountParts([{ name: "clipboard", mount: (ctx) => mountClipboard(ctx, edited) }]);
  expect(failures).toEqual([]);

  cleanups.push(() => {
    handle.close();
    undeclare();
    root.remove();
  });

  return {
    ctx: handle.context,
    ime,
    sent,
    edited,
    pastes: () => sent.filter((c) => c.command === "edit.paste" || c.command === "insert.picture"),
    writes: () => writes,
    setSelection(next: DocSelection | null) {
      current = next;
    },
    setEntries(next: readonly ClipboardEntry[]) {
      currentEntries = next;
    },
    onCmd(handler: (command: string, params?: unknown) => unknown | Promise<unknown>) {
      answer = handler;
    },
    onWrite(handler: () => Promise<void>) {
      write = handler;
    },
    async settled() {
      await queue;
      await flush(10);
      await queue;
    },
  };
}

describe("gli appunti del documento (immagine da sola)", () => {
  it("un'immagine tagliata da sola e incollata rimanda edit.paste solo con privateClipboard: true", async () => {
    const t = setup();
    t.onCmd((command) => (command === "edit.cut" ? { text: "\uFFFC", html: "<p><img></p>" } : null));

    t.ime.dispatchEvent(event("cut", {}));
    await vi.waitFor(() => expect(t.writes()).toBe(1));
    await flush();

    t.ime.dispatchEvent(event("paste", clipboard({ "text/plain": "", "text/html": "<p><img></p>" })));
    await t.settled();

    expect(t.pastes()).toEqual([{ command: "edit.paste", params: { privateClipboard: true } }]);
    expect(Object.keys(t.pastes()[0]!.params as object)).toEqual(["privateClipboard"]);
  });

  it("l'incolla dato prima che il taglio risponda incolla comunque l'immagine con privateClipboard: true", async () => {
    const t = setup();
    let resolveCut!: (value: unknown) => void;
    const cutReply = new Promise<unknown>((resolve) => {
      resolveCut = resolve;
    });
    t.onCmd((command) => (command === "edit.cut" ? cutReply : null));

    t.ime.dispatchEvent(event("cut", {}));
    t.ime.dispatchEvent(event("paste", clipboard({ "text/plain": "", "text/html": "<p><img></p>" })));
    resolveCut({ text: "\uFFFC", html: "<p><img></p>" });

    await vi.waitFor(() => expect(t.pastes()).toHaveLength(1));
    await t.settled();

    expect(t.pastes()).toEqual([{ command: "edit.paste", params: { privateClipboard: true } }]);
    expect(Object.keys(t.pastes()[0]!.params as object)).toEqual(["privateClipboard"]);
  });

  it("senza nessuna copia qui, un incolla vuoto non manda alcun comando", async () => {
    const t = setup();

    t.ime.dispatchEvent(event("paste", clipboard({ "text/plain": "", "text/html": "" })));
    await t.settled();

    expect(t.sent).toEqual([]);
  });

  it("dopo un taglio con testo, un incolla con testo vuoto non manda alcun comando", async () => {
    const t = setup();
    t.onCmd((command) => (command === "edit.copy" || command === "edit.cut" ? { text: "ciao" } : null));

    t.ime.dispatchEvent(event("cut", {}));
    await vi.waitFor(() => expect(t.writes()).toBe(1));
    await flush();

    t.ime.dispatchEvent(event("paste", clipboard({ "text/plain": "", "text/html": "" })));
    await t.settled();

    expect(t.pastes()).toEqual([]);
  });

  it("dopo la copia di un'immagine, un incolla con altro testo lo incolla con privateClipboard: false", async () => {
    const t = setup();
    t.onCmd((command) => (command === "edit.copy" ? { text: "\uFFFC", html: "<p><img></p>" } : null));

    t.ime.dispatchEvent(event("copy", {}));
    await vi.waitFor(() => expect(t.writes()).toBe(1));
    await flush();

    t.ime.dispatchEvent(event("paste", clipboard({ "text/plain": "altro" })));
    await t.settled();

    expect(t.pastes()).toEqual([{ command: "edit.paste", params: { text: "altro", privateClipboard: false } }]);
  });

  it("dopo la copia di un'immagine, incollare un file immagine manda insert.picture", async () => {
    const t = setup();
    t.onCmd((command) => (command === "edit.copy" ? { text: "\uFFFC", html: "<p><img></p>" } : null));

    t.ime.dispatchEvent(event("copy", {}));
    await vi.waitFor(() => expect(t.writes()).toBe(1));
    await flush();

    const file = new File([new Uint8Array([1, 2, 3])], "foto.png", { type: "image/png" });
    t.ime.dispatchEvent(event("paste", clipboard({}, [file])));
    await vi.waitFor(() => expect(t.pastes()).toHaveLength(1));
    await t.settled();

    expect(t.pastes()).toEqual([{ command: "insert.picture", params: { data: "AQID" } }]);
  });

  it("dopo la copia di un'immagine, una copia fallita azzera lo stato e l'incolla vuoto non fa nulla", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const t = setup();
    let calls = 0;
    t.onCmd((command) => {
      if (command !== "edit.copy") return null;
      calls += 1;
      if (calls === 1) return { text: "\uFFFC", html: "<p><img></p>" };
      throw new Error("motore fermo");
    });

    t.ime.dispatchEvent(event("copy", {}));
    await vi.waitFor(() => expect(t.writes()).toBe(1));
    await flush();

    t.ime.dispatchEvent(event("copy", {}));
    await t.settled();

    t.ime.dispatchEvent(event("paste", clipboard({ "text/plain": "", "text/html": "" })));
    await t.settled();

    expect(t.pastes()).toEqual([]);
  });

  it("copiare o tagliare senza selezione non lascia lastCopied a stringa vuota", async () => {
    const t = setup(sel(0, 0));

    t.ctx.bus.emit("clipboard:run", { op: "copy" });
    await t.settled();

    t.ime.dispatchEvent(event("paste", clipboard({ "text/plain": "", "text/html": "" })));
    await t.settled();

    expect(t.sent).toEqual([]);
  });

  it("dal menu: Incolla con appunti vuoti riprende l'immagine copiata, Incolla solo testo non fa nulla", async () => {
    const t = setup();
    t.onCmd((command) => (command === "edit.cut" ? { text: "\uFFFC", html: "<p><img></p>" } : null));

    t.ime.dispatchEvent(event("cut", {}));
    await vi.waitFor(() => expect(t.writes()).toBe(1));
    await flush();

    // Appunti vuoti: Incolla riprende la copia del motore.
    t.setEntries([]);
    t.ctx.bus.emit("clipboard:run", { op: "paste" });
    await vi.waitFor(() => expect(t.pastes()).toHaveLength(1));
    await t.settled();
    expect(t.pastes()).toEqual([{ command: "edit.paste", params: { privateClipboard: true } }]);

    // Appunti con testo vuoto e HTML: Incolla solo testo non manda nulla.
    t.setEntries([entry({ "text/plain": "", "text/html": "<p><img></p>" })]);
    t.ctx.bus.emit("clipboard:run", { op: "paste-plain" });
    await t.settled();
    expect(t.pastes()).toHaveLength(1);
  });

  it("dal menu: Incolla solo testo dato mentre la copia dell'immagine è in volo non fa nulla", async () => {
    const t = setup();
    let resolveCut!: (value: unknown) => void;
    const cutReply = new Promise<unknown>((resolve) => {
      resolveCut = resolve;
    });
    t.onCmd((command) => (command === "edit.cut" ? cutReply : null));

    t.ime.dispatchEvent(event("cut", {}));
    t.ctx.bus.emit("clipboard:run", { op: "paste-plain" });
    resolveCut({ text: "\uFFFC", html: "<p><img></p>" });

    await t.settled();

    expect(t.pastes()).toEqual([]);
  });

  it("una copia saltata per selezione collassata al suo turno non dimentica l'immagine tagliata prima", async () => {
    const t = setup();
    let releaseHold!: () => void;
    const hold = new Promise<void>((resolve) => {
      releaseHold = resolve;
    });
    t.onCmd((command) => (command === "edit.cut" ? { text: "\uFFFC", html: "<p><img></p>" } : command === "text.insert" ? hold : null));

    t.ime.dispatchEvent(event("cut", {}));
    await vi.waitFor(() => expect(t.writes()).toBe(1));
    await flush();

    // Un comando tiene occupata la fila: la copia arriva al suo turno quando la selezione è già collassata.
    void t.ctx.doc.cmd("text.insert", { text: "a" });
    t.ime.dispatchEvent(event("copy", {}));
    t.setSelection(sel(0, 0));
    releaseHold();
    await t.settled();

    t.ime.dispatchEvent(event("paste", clipboard({ "text/plain": "", "text/html": "" })));
    await t.settled();

    expect(t.pastes()).toEqual([{ command: "edit.paste", params: { privateClipboard: true } }]);
  });

  it("taglio, incolla e copia dati uno dietro l'altro senza aspettare incollano l'immagine del taglio", async () => {
    const t = setup();
    let resolveCut!: (value: unknown) => void;
    const cutReply = new Promise<unknown>((resolve) => {
      resolveCut = resolve;
    });
    // Il taglio copia, e poi toglie: la prima copia è la sua.
    let copies = 0;
    t.onCmd((command) => (command === "edit.cut" ? cutReply : command === "edit.copy" ? ((copies += 1) === 1 ? cutReply : { text: "dopo" }) : null));

    t.ime.dispatchEvent(event("cut", {}));
    t.ime.dispatchEvent(event("paste", clipboard({ "text/plain": "", "text/html": "<p><img></p>" })));
    t.ime.dispatchEvent(event("copy", {}));
    resolveCut({ text: "\uFFFC", html: "<p><img></p>" });

    await vi.waitFor(() => expect(t.pastes()).toHaveLength(1));
    await t.settled();

    expect(t.pastes()).toEqual([{ command: "edit.paste", params: { privateClipboard: true } }]);
  });

  it("dal menu: con text/plain vuoto e image/png negli appunti inserisce la nuova immagine", async () => {
    const t = setup();
    t.onCmd((command) => (command === "edit.copy" ? { text: "\uFFFC", html: "<p><img></p>" } : null));

    t.ime.dispatchEvent(event("copy", {}));
    await vi.waitFor(() => expect(t.writes()).toBe(1));
    await flush();

    // "PNG" in base64 è "UE5H".
    t.setEntries([entry({ "text/plain": "", "image/png": "PNG" })]);
    t.ctx.bus.emit("clipboard:run", { op: "paste" });
    await vi.waitFor(() => expect(t.pastes()).toHaveLength(1));
    await t.settled();

    expect(t.pastes()).toEqual([{ command: "insert.picture", params: { data: "UE5H" } }]);
  });

  it("dal menu: Incolla solo testo con solo un'immagine negli appunti non manda nulla", async () => {
    const t = setup();

    t.setEntries([entry({ "image/png": "PNG" })]);
    t.ctx.bus.emit("clipboard:run", { op: "paste-plain" });
    await t.settled();

    expect(t.sent).toEqual([]);
  });

  it("dal menu: Incolla solo testo del testo appena copiato qui manda privateClipboard: false e nessun html", async () => {
    const t = setup();
    t.onCmd((command) => (command === "edit.copy" ? { text: "ciao", html: "<p><b>ciao</b></p>" } : null));

    t.ime.dispatchEvent(event("copy", {}));
    await vi.waitFor(() => expect(t.writes()).toBe(1));
    await flush();

    t.setEntries([entry({ "text/plain": "ciao", "text/html": "<p><b>ciao</b></p>" })]);
    t.ctx.bus.emit("clipboard:run", { op: "paste-plain" });
    await vi.waitFor(() => expect(t.pastes()).toHaveLength(1));
    await t.settled();

    expect(t.pastes()).toEqual([{ command: "edit.paste", params: { text: "ciao", privateClipboard: false } }]);
    expect(Object.keys(t.pastes()[0]!.params as object)).toEqual(["text", "privateClipboard"]);
  });

  it("due riquadri sullo stesso documento condividono l'ultima copia", async () => {
    const shared = {};
    const first = setup(sel(0, 1), shared);
    const second = setup(sel(0, 1), shared);
    first.onCmd((command) => (command === "edit.copy" ? { text: "\uFFFC", html: "<p><img></p>" } : null));
    second.onCmd((command) => (command === "edit.copy" ? { text: "ciao" } : null));

    first.ime.dispatchEvent(event("copy", {}));
    await first.settled();

    second.ime.dispatchEvent(event("paste", clipboard({ "text/plain": "", "text/html": "<p><img></p>" })));
    await second.settled();
    expect(second.pastes()).toEqual([{ command: "edit.paste", params: { privateClipboard: true } }]);

    second.ime.dispatchEvent(event("copy", {}));
    await second.settled();

    first.ime.dispatchEvent(event("paste", clipboard({ "text/plain": "", "text/html": "" })));
    await first.settled();
    expect(first.pastes()).toEqual([]);
  });

  it("un file che non è un'immagine negli appunti con testo vuoto non incolla l'immagine copiata prima", async () => {
    const t = setup();
    t.onCmd((command) => (command === "edit.copy" ? { text: "\uFFFC", html: "<p><img></p>" } : null));

    t.ime.dispatchEvent(event("copy", {}));
    await vi.waitFor(() => expect(t.writes()).toBe(1));
    await flush();

    const pdf = new File([new Uint8Array([37, 80, 68, 70])], "documento.pdf", { type: "application/pdf" });
    t.ime.dispatchEvent(event("paste", clipboard({ "text/plain": "" }, [pdf])));
    await t.settled();

    expect(t.pastes()).toEqual([]);
  });
});

describe("tagliare toglie solo ciò che è arrivato negli appunti", () => {
  const word = (command: string): unknown => (command === "edit.copy" || command === "edit.cut" ? { text: "ciao", html: "<p>ciao</p>" } : null);
  const commands = (t: ReturnType<typeof setup>): string[] => t.sent.map((c) => c.command);

  for (const from of ["da tastiera", "dal menu"] as const) {
    const cut = (t: ReturnType<typeof setup>): void => {
      if (from === "dal menu") t.ctx.bus.emit("clipboard:run", { op: "cut" });
      else t.ime.dispatchEvent(event("cut", {}));
    };

    it(`${from}: gli appunti che rifiutano lasciano il testo nel documento, e si dice`, async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const t = setup();
      t.onCmd(word);
      t.onWrite(() => Promise.reject(new Error("negato")));

      cut(t);
      await t.settled();

      expect(commands(t)).toEqual(["edit.copy"]);
      expect(t.edited).not.toHaveBeenCalled();
      expect(notify.mock.calls).toEqual([["Non è stato possibile tagliare: ciò che hai scelto resta nel documento.", "guasto"]]);
    });

    it(`${from}: si toglie dopo averlo scritto, e prima di ciò che si batte intanto`, async () => {
      const t = setup();
      t.onCmd(word);
      let wrote!: () => void;
      t.onWrite(() => new Promise((resolve) => { wrote = resolve; }));

      cut(t);
      void t.ctx.doc.cmd("text.insert", { text: "a" });
      await vi.waitFor(() => expect(wrote).toBeDefined());
      await flush(10);
      expect(commands(t)).toEqual(["edit.copy"]);

      wrote();
      await t.settled();
      expect(commands(t)).toEqual(["edit.copy", "edit.cut", "text.insert"]);
      expect(t.edited).toHaveBeenCalledTimes(1);
      expect(notify).not.toHaveBeenCalled();
    });
  }

  it("gli appunti che non rispondono non fermano la fila: niente si toglie, e si dice una volta", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.useFakeTimers();
    try {
      const t = setup();
      t.onCmd(word);
      let refuse!: (error: Error) => void;
      t.onWrite(() => new Promise((_, reject) => { refuse = reject; }));

      t.ime.dispatchEvent(event("cut", {}));
      void t.ctx.doc.cmd("text.insert", { text: "a" });
      await vi.advanceTimersByTimeAsync(CUT_WAIT_MS + 100);
      expect(commands(t)).toEqual(["edit.copy", "text.insert"]);
      refuse(new Error("negato"));
      await vi.advanceTimersByTimeAsync(10);
      expect(notify).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
