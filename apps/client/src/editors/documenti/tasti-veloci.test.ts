// @vitest-environment happy-dom
// Tasti e gesti più svelti del motore: ogni comando agisce su ciò che hanno scelto quelli dati prima. La
// superficie e le sue parti sono quelle vere; il worker finto risponde in ritardo.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReadPackage } from "../../host/contract-documents";
import { PackageSessions } from "../../state/document-session-package";
import { declareClipboard, type RichClipboard } from "../../platform/clipboard";
import { officePopNow, officePopOff } from "../../kit/office-bar/popover";
import { clearHistory, recentNotices } from "../../ui/notify";
import { RICH_PROFILE } from "../core/component-surfaces";
import { mount as mountBar } from "./bar";
import type { DxPartContext } from "./context";
import type { FakeObject } from "./engine/fake-objects";
import { createFakeDocWorker, FAKE_COMMENT, type FakeDocWorker } from "./engine/fake-worker";
import type { DocPos, DocWorkerRequest } from "./engine/protocol";
import { DocEngine } from "./engine/shared";
import { createDocFontRegistry, type FontFaceLike } from "./fonts/faces";
import { mount as mountInput } from "./input";
import { RICH_WRITING_MODE } from "./modes";
import { mount as mountObjects } from "./objects";
import { createFakeCanvas, fakePath } from "./paint/fake-canvas";
import type { ProofIssue } from "../core/proof";
import { createDocProof } from "./proof/proof";
import { mount as mountSide } from "./side";
import { mountDocumentiSurface } from "./surface";

const meta = { v: 1, format: "docx", readonly: null, missing: [], lang: "it-IT", body_only: false, size: 0 } as unknown as ReadPackage["meta"];
const TEXT = "Prima voce e poi il resto";
const at = (off: number): DocPos => ({ story: "body", path: [0], off });

type Sent = Extract<DocWorkerRequest, { type: "cmd" }>;

/**
 * Il worker finto, lento, con ciò che gli manca: il sottolineato, e un elenco
 * puntato nelle prime 10 lettere del testo (`para.list` dello stato).
 */
function slowWorker(sent: Sent[], objects: FakeObject[], onPost?: (request: DocWorkerRequest, worker: FakeDocWorker) => void): FakeDocWorker {
  const real = createFakeDocWorker({ delayMs: 3, objects });
  const inList = new Map<number, boolean>();
  const worker: FakeDocWorker = {
    ...real,
    post(envelope, transfer) {
      const { request } = envelope;
      if (request.type === "cmd") sent.push(request);
      if (request.type === "state") inList.set(envelope.id, (request.selection?.focus.off ?? 0) < 10);
      const known = request.type === "cmd" && /^(format\.underline|para\.bullets)$/.test(request.command);
      real.post(known ? { ...envelope, request: { ...request, command: "format.bold" } } : envelope, transfer);
      onPost?.(request, worker);
    },
    onMessage: (handler) =>
      real.onMessage((reply) => {
        if (!reply.ok || reply.result.type !== "state") return handler(reply);
        const { state } = reply.result;
        const list = inList.get(reply.id) ? ("bullet" as const) : null;
        handler({ ...reply, result: { ...reply.result, state: { ...state, disabled: [], para: state.para && { ...state.para, list } } } });
      }),
  };
  return worker;
}

const closing: (() => void)[] = [];

const M = "\ufffc";
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** Gli appunti dell'app, finti; `read` è ciò che il menu «Incolla» legge. */
const clipboard = (written: string[], read?: () => Promise<string>): void => {
  const rich = {
    supports: () => true,
    write: async (data: Readonly<Record<string, Promise<Blob>>>) => void written.push(await (await data["text/plain"]!).text()),
    read: async () => [{ types: ["text/plain"], getType: async () => new Blob([await read!()], { type: "text/plain" }) }],
  } as unknown as RichClipboard;
  closing.push(declareClipboard(async (text) => void written.push(text), rich));
};

async function bench(objects: FakeObject[] = [], text = TEXT, onPost?: (request: DocWorkerRequest, worker: FakeDocWorker) => void) {
  const sent: Sent[] = [];
  const saved: string[] = [];
  const workers: FakeDocWorker[] = [];
  const createFace = (name: string): FontFaceLike => {
    const face: FontFaceLike = { family: name, load: async () => face };
    return face;
  };
  const sessions = new PackageSessions<DocEngine>({
    port: {
      readPackage: async () => ({ meta, bytes: new TextEncoder().encode(text), revision: "1" }),
      writePackage: async (...given: unknown[]) => {
        const bytes = given.find((one) => one instanceof Uint8Array) ?? (given.find((one) => typeof one === "object" && one !== null && "bytes" in one) as { bytes: Uint8Array } | undefined)?.bytes;
        saved.push(new TextDecoder().decode(bytes as Uint8Array));
        return { revision: "2" };
      },
      saveDraft: async () => {},
      readDraftPackage: async () => null,
      discardDraft: async () => {},
      documentClosed: async () => {},
    },
    vault: () => null,
    openKey: () => "chiave",
    engine: ({ crashed }) => new DocEngine({
      port: () => {
        const worker = slowWorker(sent, objects, onPost);
        workers.push(worker);
        return worker;
      },
      crashed,
      fonts: { twins: async () => [], registry: createDocFontRegistry({ createFace, fontSet: null, digest: async (b) => [...b].join(".") }) },
      system: async () => [],
    }),
  });
  const open = async (paneId: string) => {
    const parent = document.createElement("div");
    document.body.append(parent);
    let ctx!: DxPartContext;
    const surface = mountDocumentiSurface(RICH_PROFILE, { paneId, documentId: "Lettera.docx", parent }, {
      sessions,
      paintContext: () => createFakeCanvas().ctx,
      paintPath: fakePath,
      observeSize: () => () => {},
      parts: [
        { name: "input", mount: mountInput },
        { name: "objects", mount: (c) => mountObjects(c, { notify: () => {} } as unknown as Parameters<typeof mountObjects>[1]) },
        { name: "bar", mount: mountBar },
        { name: "side", mount: (c) => mountSide(c) },
        { name: "prova", mount: (c) => ((ctx = c), () => {}) },
      ],
    });
    closing.push(() => surface.destroy());
    const root = parent.querySelector<HTMLElement>(".dx")!;
    const stage = root.querySelector<HTMLElement>(".dx-stage")!;
    const ime = root.querySelector<HTMLTextAreaElement>(".dx-ime")!;
    await vi.waitFor(() => expect(root.hasAttribute("data-loading")).toBe(false));
    await vi.waitFor(() => expect(surface.editorActions?.state("markdown.bold").enabled).toBe(true));
    ime.focus();
    /** Fermi: comandi finiti, e lo stato del vassoio riletto. */
    const quiet = async (): Promise<void> => {
      for (let i = 0; i < 3; i++) {
        await ctx.doc.state([]);
        await new Promise((r) => setTimeout(r, 40));
      }
    };
    await quiet();
    const u = ctx.pane.view().u;
    sent.length = 0;
    return {
      ctx,
      surface,
      stage,
      sent,
      saved,
      workers,
      ime,
      open,
      /** Chiude il riquadro (l'ultimo) e dà ciò che è finito nel file. */
      closed: async (): Promise<string | undefined> => {
        surface.destroy();
        await wait(250);
        return saved.slice(-1)[0];
      },
      quiet,
      press: (key: string, init: KeyboardEventInit = {}) => void ime.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init })),
      type: (data: string) => void ime.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data, bubbles: true, cancelable: true })),
      mouse: (type: string, off: number) =>
        void stage.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", button: 0, clientX: (72 + off * 6) * u, clientY: 80 * u })),
      /** Un clic in un punto della carta. */
      click: (x: number, y: number, init: PointerEventInit = {}): void => {
        for (const type of ["pointerdown", "pointerup"]) stage.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", button: 0, clientX: x * u, clientY: y * u, ...init }));
      },
      /** Su che cosa ha agito l'ultimo `command`: gli estremi della selezione che portava. */
      on: (command: string): readonly number[] | null => {
        const last = sent.filter((one) => one.command === command).pop();
        return last?.selection ? [last.selection.anchor.off, last.selection.focus.off] : null;
      },
      text: async () => new TextDecoder().decode(await ctx.file.bytes()),
    };
  };
  return open("pane:1");
}

/** Le pagine si sono lette: un clic sa che cosa ha sotto. */
const known = async (b: { readonly stage: HTMLElement; quiet(): Promise<void> }): Promise<void> => {
  b.stage.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: 1, clientY: 1 }));
  await b.quiet();
  await wait(400);
};

afterEach(() => {
  officePopOff();
  for (const close of closing.splice(0)) close();
  document.body.replaceChildren();
  clearHistory();
  vi.restoreAllMocks();
});

describe("tasti più svelti del motore", () => {
  // Passava anche prima della correzione: tiene fermo il comportamento, non prova la correzione.
  it("Ctrl+U subito dopo Maiusc+Fine sottolinea ciò che si è scelto", async () => {
    const b = await bench();
    b.press("Home");
    b.press("End", { shiftKey: true });
    b.press("u", { ctrlKey: true });
    await b.quiet();
    expect(b.on("format.underline")).toEqual([0, TEXT.length]);
  });

  it("Canc e le lettere subito dopo una scelta la sostituiscono", async () => {
    const b = await bench();
    b.press("End", { shiftKey: true });
    b.press("Delete");
    b.type("Ciao");
    await b.quiet();
    expect(await b.text()).toBe("Ciao");
  });

  it("l'elenco si accende o si spegne secondo dov'è arrivato il cursore, non dov'era", async () => {
    const b = await bench();
    const lists = () => b.sent.filter((one) => one.command === "para.bullets").map((one) => one.params ?? {});
    // Dall'elenco al testo: si accende.
    b.press("End");
    b.press("8", { ctrlKey: true, shiftKey: true });
    await b.quiet();
    expect(lists()).toEqual([{}]);
    // E dal testo all'elenco: si spegne.
    b.press("Home");
    b.press("8", { ctrlKey: true, shiftKey: true });
    await b.quiet();
    expect(lists()).toEqual([{}, { off: true }]);
  });

  it("tagliare subito dopo una scelta la toglie; copiare senza una scelta lascia gli appunti com'erano", async () => {
    const written: string[] = [];
    const rich = {
      supports: () => true,
      write: async (data: Readonly<Record<string, Promise<Blob> | Blob | string>>) => {
        const blob = await data["text/plain"];
        written.push(typeof blob === "string" ? blob : await blob!.text());
      },
    } as unknown as RichClipboard;
    closing.push(declareClipboard(async (text) => void written.push(text), rich));
    const b = await bench();
    b.press("End", { shiftKey: true });
    b.ime.dispatchEvent(new ClipboardEvent("cut", { bubbles: true, cancelable: true }));
    await b.quiet();
    expect(b.on("edit.cut")).toEqual([0, TEXT.length]);
    expect(await b.text()).toBe("");
    expect(written).toEqual([TEXT]);
    b.press("Home");
    b.ime.dispatchEvent(new ClipboardEvent("copy", { bubbles: true, cancelable: true }));
    await b.quiet();
    expect(written).toEqual([TEXT]);
    expect(recentNotices()).toEqual([]);
  });

  it("un commento chiesto subito dopo una scelta si apre", async () => {
    const b = await bench();
    b.press("End", { shiftKey: true });
    b.press("m", { ctrlKey: true, altKey: true });
    await b.quiet();
    expect(recentNotices()).toEqual([]);
    expect(officePopNow()).not.toBeNull();
  });
});

describe("il mouse e poi i tasti, più svelti del motore", () => {
  it("dopo un clic si scrive dove si è cliccato", async () => {
    const b = await bench();
    b.mouse("pointerdown", 10);
    b.mouse("pointerup", 10);
    b.type("X");
    await b.quiet();
    expect(await b.text()).toBe("Prima voceX e poi il resto");
  });

  it("dopo un doppio clic il comando prende la parola", async () => {
    const b = await bench();
    for (let i = 0; i < 2; i++) {
      b.mouse("pointerdown", 7);
      b.mouse("pointerup", 7);
    }
    b.press("b", { ctrlKey: true });
    await b.quiet();
    expect(b.on("format.bold")).toEqual([6, 10]);
  });

  it("dopo un trascinamento il comando prende tutto il tratto", async () => {
    const b = await bench();
    b.mouse("pointerdown", 6);
    b.mouse("pointermove", 8);
    await new Promise((r) => setTimeout(r, 18));
    b.mouse("pointermove", 10);
    b.mouse("pointerup", 10);
    b.press("b", { ctrlKey: true });
    await b.quiet();
    expect(b.on("format.bold")).toEqual([6, 10]);
  });
});

describe("una scelta messa da altri mentre si scrive (Trova, un oggetto, una revisione)", () => {
  it("vale per i comandi dopo di lei, non per le lettere di prima", async () => {
    const b = await bench();
    b.press("End");
    for (const letter of "abc") b.type(letter);
    b.ctx.pane.setSelection({ anchor: at(0), focus: at(5) });
    b.press("b", { ctrlKey: true });
    await b.quiet();
    expect(await b.text()).toBe(`${TEXT}abc`);
    expect(b.on("format.bold")).toEqual([0, 5]);
  });
});

describe("via da un oggetto scelto, e subito un tasto", () => {
  const chosen = async () => {
    const b = await bench([{ x: 72, y: 75, wrap: "inline" }], `${M}uno due`);
    b.ctx.pane.setSelection({ anchor: at(0), focus: at(1) });
    await vi.waitFor(() => expect(b.ctx.state.get().selectedObject).not.toBeNull());
    await b.quiet();
    return b;
  };

  it("Canc toglie la lettera dopo il cursore, non l'oggetto", async () => {
    const b = await chosen();
    b.press("Home");
    b.press("ArrowRight");
    b.press("Delete");
    await b.quiet();
    expect(await b.text()).toBe(`${M}no due`);
  });

  it("una lettera va al cursore, non dopo l'oggetto", async () => {
    const b = await chosen();
    b.press("End");
    b.type("X");
    await b.quiet();
    expect(await b.text()).toBe(`${M}uno dueX`);
  });
});

describe("chiudere il riquadro coi tasti ancora in fila", () => {
  it("le lettere arrivano nel file nell'ordine in cui si sono scritte", async () => {
    const b = await bench();
    b.press("End");
    for (const letter of "abcd") b.type(letter);
    expect(await b.closed()).toBe(`${TEXT}abcd`);
  });

  it("una scelta e Canc tolgono ciò che si era scelto", async () => {
    const b = await bench();
    b.press("End", { shiftKey: true });
    b.press("Delete");
    b.type("Ciao");
    expect(await b.closed()).toBe("Ciao");
  });

  it("vale anche per una scelta messa da altri, un posto cercato al turno e un comando dato alla fine di un altro", async () => {
    const b = await bench();
    b.type("x");
    b.ctx.pane.setSelection({ anchor: at(1), focus: at(6) });
    void b.ctx.doc.cmd("text.insert", undefined, { decide: async (turn) => ({ text: (await turn.state([])).selected === "Prima" ? "Una" : "?" }) });
    void b.ctx.doc.cmd("caret.set", undefined, { decide: async () => ({ pos: await b.ctx.doc.hit(0, 72 + 6 * 7, 80) }) }).then(() => b.ctx.doc.cmd("text.insert", { text: "!" }));
    expect(await b.closed()).toBe("xUna vo!ce e poi il resto");
  });

  it("a motore chiuso le domande rifiutano, non lanciano", async () => {
    const b = await bench();
    await b.closed();
    for (const ask of [() => b.ctx.doc.hit(0, 1, 1), () => b.ctx.doc.find("a", null), () => b.ctx.doc.proofText(0), () => b.ctx.doc.display(0)]) await expect(ask()).rejects.toThrow();
  });
});

describe("un oggetto scelto mentre i tasti sono in fila", () => {
  const image = { x: 200, y: 300, wrap: "square" } as const;
  const objects = async (list: FakeObject[], text: string) => {
    const b = await bench(list, text);
    await known(b);
    return b;
  };

  it("lettere, clic sull'immagine e Canc: va via l'immagine, il testo resta", async () => {
    const b = await objects([image], `uno ${M} due`);
    b.press("Home");
    for (const letter of "abc") b.type(letter);
    b.click(220, 320);
    b.press("Delete");
    await b.quiet();
    expect(await b.text()).toBe("abcuno  due");
  });

  it("fra due immagini uguali non si indovina: non si toglie niente, e lo si dice", async () => {
    const b = await objects([image, { ...image, y: 400 }], `uno ${M} due ${M}`);
    b.press("Home");
    b.type("a");
    b.click(220, 320);
    b.press("Delete");
    await b.quiet();
    expect(await b.text()).toBe(`auno ${M} due ${M}`);
    expect(recentNotices().map((one) => one.text)).toEqual(["Ciò che hai scelto si è spostato mentre scrivevi: sceglilo di nuovo."]);
    // Da qui si riprende.
    b.type("b");
    await b.quiet();
    expect(await b.text()).toBe(`abuno ${M} due ${M}`);
  });

  it("l'immagine tolta dai tasti di prima non si porta via un'altra lettera", async () => {
    const b = await objects([image], `${M}uno`);
    b.press("Home");
    b.press("Delete");
    b.click(220, 320);
    b.press("Delete");
    await b.quiet();
    expect(await b.text()).toBe("uno");
  });

  it("più oggetti, Canc e subito delle lettere: niente passa in mezzo, in un passo di Annulla", async () => {
    const b = await objects([image, { ...image, y: 400, w: 61 }, { ...image, y: 500, w: 62 }], `a${M}b${M}c${M}d`);
    b.click(220, 320);
    b.click(220, 420, { shiftKey: true });
    b.click(220, 520, { shiftKey: true });
    await b.quiet();
    b.sent.length = 0;
    b.press("Delete");
    b.type("X");
    await b.quiet();
    expect(b.sent.filter((one) => one.command.startsWith("text.")).map((one) => [one.command, one.join ?? false])).toEqual([["text.delete", false], ["text.delete", true], ["text.delete", true], ["text.insert", false]]);
    expect(await b.text()).toBe("aXbcd");
  });

  it.each(["svelto", "con una pausa"])("Maiusc e freccia su un'immagine e poi una lettera, %s: la lettera va dopo", async (how) => {
    const b = await objects([image], `${M}uno`);
    b.press("Home");
    b.press("ArrowRight", { shiftKey: true });
    if (how !== "svelto") await b.quiet();
    b.type("X");
    await b.quiet();
    expect(await b.text()).toBe(`${M}Xuno`);
  });

  it("Invio non sostituisce l'immagine appena scelta, e va a capo appena si è tornati al testo", async () => {
    const b = await objects([image], `uno ${M} due`);
    b.click(220, 320);
    b.press("Enter");
    await b.quiet();
    expect(await b.text()).toBe(`uno ${M} due`);
    b.press("End");
    b.press("Enter");
    await b.quiet();
    expect(await b.text()).toBe(`uno ${M} due\n`);
  });

  it("le frecce spostano l'immagine finché è scelta, e muovono il cursore appena si è tornati al testo", async () => {
    const b = await objects([image], `uno ${M} due`);
    b.click(220, 320);
    for (let i = 0; i < 3; i++) b.press("ArrowDown");
    await b.quiet();
    expect((await b.ctx.doc.objects({ page: 0 })).objects[0]?.y).toBe(303);
    b.press("Home");
    b.press("ArrowRight");
    b.type("X");
    await b.quiet();
    expect(await b.text()).toBe(`uXno ${M} due`);
  });
});

describe("via dalla scelta, coi tasti in fila", () => {
  const image = { x: 200, y: 300, wrap: "square" } as const;
  const two = [image, { ...image, y: 400, w: 61 }];

  it.each([
    ["Delete", 1, `bcdef${M}gh${M}i`],
    ["Delete", 3, `def${M}gh${M}i`],
    ["Backspace", 1, `bcdef${M}gh${M}i`],
  ])("due immagini scelte, poi Home, Maiusc+freccia e %s: vanno via %i lettere, non un carattere lungo quanto un oggetto", async (key, letters, left) => {
    for (const first of ["a", "é"]) {
      const b = await bench(two, `${first}bcdef${M}gh${M}i`);
      await known(b);
      b.click(220, 320);
      b.click(220, 420, { shiftKey: true });
      await b.quiet();
      expect(b.ctx.pane.also()).toHaveLength(1);
      b.press("Home");
      for (let i = 0; i < letters; i++) b.press("ArrowRight", { shiftKey: true });
      b.press(key);
      await b.quiet();
      expect(await b.text()).toBe(left);
    }
  });

  it.each([0, 30, 120])("Maiusc+clic sull'immagine appena scelta la lascia, dopo %i ms: Canc non tocca né lei né il testo prima", async (ms) => {
    const b = await bench([image], `uno ${M}`);
    await known(b);
    b.press("Home");
    for (const letter of "abc") b.type(letter);
    b.click(220, 320);
    if (ms) await wait(ms);
    b.click(220, 320, { shiftKey: true });
    await b.quiet();
    expect(b.ctx.pane.also()).toEqual([]);
    expect(b.ctx.state.get().chosen).toBeNull();
    b.press("Delete");
    await b.quiet();
    expect(await b.text()).toBe(`abcuno ${M}`);
  });

  it("Maiusc+clic su un'altra immagine la aggiunge al turno, ognuna una volta sola", async () => {
    const b = await bench(two, `uno ${M} due ${M}`);
    await known(b);
    b.press("Home");
    b.type("a");
    b.click(220, 320);
    b.click(220, 420, { shiftKey: true });
    await b.quiet();
    expect([b.ctx.pane.selection()?.anchor.off, b.ctx.pane.also().map((pos) => pos.off)]).toEqual([5, [11]]);
    b.press("Delete");
    await b.quiet();
    expect(await b.text()).toBe("auno  due ");
  });

  it("Esc lascia l'immagine cliccata prima, e Canc dopo non la toglie", async () => {
    const b = await bench([image], `uno ${M}`);
    await known(b);
    b.press("Home");
    for (const letter of "abc") b.type(letter);
    b.click(220, 320);
    b.press("Escape");
    await b.quiet();
    expect(b.ctx.state.get().selectedObject).toBeNull();
    b.press("Delete");
    await b.quiet();
    expect(await b.text()).toBe(`abcuno ${M}`);
  });

  it("Esc subito dopo che i tasti hanno preso un'immagine la lascia, come con una pausa", async () => {
    const b = await bench([image], M);
    await known(b);
    b.press("Home");
    b.press("ArrowRight", { shiftKey: true });
    b.press("Escape");
    b.press("Delete");
    await b.quiet();
    expect(await b.text()).toBe(M);
  });
});

describe("una scelta che non si ritrova", () => {
  const twins = [{ x: 200, y: 300, wrap: "square" }, { x: 200, y: 400, wrap: "square" }] as const;
  const lost = async () => {
    const b = await bench([...twins], `uno ${M} due ${M}`);
    await known(b);
    b.press("Home");
    b.type("a");
    b.click(220, 320);
    b.type("?");
    return b;
  };

  it("ferma ciò che è dato per lei, non ciò che si scrive dopo un clic nuovo", async () => {
    const b = await lost();
    b.mouse("pointerdown", 3);
    b.mouse("pointerup", 3);
    for (const letter of "XYZ") b.type(letter);
    await b.quiet();
    expect(await b.text()).toBe(`aunXYZo ${M} due ${M}`);
    expect(recentNotices()).toHaveLength(1);
  });

  it("vale anche dopo un'altra scelta ritrovata, e una messa da altri", async () => {
    const b = await lost();
    void b.ctx.pane.seek(async () => ({ selection: { anchor: at(0), focus: at(1) } }));
    b.type("X");
    await b.quiet();
    expect(await b.text()).toBe(`Xuno ${M} due ${M}`);
    b.type("b");
    b.click(220, 320);
    b.ctx.pane.setSelection({ anchor: at(0), focus: at(1) });
    b.type("Y");
    await b.quiet();
    expect(await b.text()).toBe(`Ybuno ${M} due ${M}`);
  });

  it("chi parte da ciò che è scelto non la rimette in moto: una freccia, Maiusc+clic, Esc", async () => {
    const b = await lost();
    b.press("ArrowRight");
    b.click(220, 420, { shiftKey: true });
    b.press("Escape");
    b.type("X");
    b.press("Delete");
    await b.quiet();
    expect(await b.text()).toBe(`auno ${M} due ${M}`);
  });

  it("vale anche per le celle perse", async () => {
    const b = await bench();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    b.press("Home");
    // Il motore rifiuta le celle che non conosce.
    b.ctx.pane.setSelection({ anchor: at(0), focus: at(5), cells: "9" } as never);
    b.type("?");
    b.type("!");
    b.mouse("pointerdown", 3);
    b.mouse("pointerup", 3);
    b.type("X");
    await b.quiet();
    expect(await b.text()).toBe(`PriX${TEXT.slice(3)}`);
  });
});

describe("il commento, più svelto del motore", () => {
  const comment = async () => {
    const b = await bench();
    b.press("Home");
    for (let i = 0; i < 5; i++) b.press("ArrowRight", { shiftKey: true });
    b.press("m", { ctrlKey: true, altKey: true });
    return b;
  };

  it("ciò che si scrive dopo «Commenta» va dopo il testo commentato, e il commento prende quello", async () => {
    const b = await comment();
    await b.quiet();
    officePopNow()!.querySelector("textarea")!.value = "nota";
    officePopNow()!.querySelector<HTMLElement>('[data-x="ok"]')!.click();
    for (const letter of "XYZ") b.type(letter);
    await b.quiet();
    expect(await b.text()).toBe(`${FAKE_COMMENT.join("Prima")}XYZ${TEXT.slice(5)}`);
    expect(b.on("review.newComment")).toEqual([0, 5]);
  });

  it("chiudendo subito il riquadro il commento c'è lo stesso", async () => {
    const b = await comment();
    await b.quiet();
    officePopNow()!.querySelector("textarea")!.value = "nota";
    officePopNow()!.querySelector<HTMLElement>('[data-x="ok"]')!.click();
    b.type("X");
    expect(await b.closed()).toBe(`${FAKE_COMMENT.join("Prima")}X${TEXT.slice(5)}`);
    expect(b.on("review.newComment")).toEqual([0, 5]);
  });

  it("le lettere battute prima che il modulo si apra vanno nel modulo", async () => {
    const b = await comment();
    for (const letter of "note") b.type(letter);
    b.press("Backspace");
    b.press("Delete");
    b.press("Enter");
    b.type("a");
    await b.quiet();
    expect(await b.text()).toBe(TEXT);
    expect(officePopNow()!.querySelector("textarea")!.value).toBe("nota");
  });

  it("Esc prima che si apra lo annulla, e poi si torna a scrivere", async () => {
    const b = await comment();
    b.type("n");
    b.press("Escape");
    await b.quiet();
    expect(officePopNow()).toBeNull();
    expect(await b.text()).toBe(TEXT);
    b.press("End");
    b.type("X");
    await b.quiet();
    expect(await b.text()).toBe(`${TEXT}X`);
  });

  it("senza niente di scelto lo si dice, e le lettere restano del testo", async () => {
    const b = await bench();
    b.press("Home");
    b.press("m", { ctrlKey: true, altKey: true });
    b.type("X");
    await b.quiet();
    expect(officePopNow()).toBeNull();
    expect(await b.text()).toBe(`X${TEXT}`);
  });

  it("anche l'indirizzo di un link scritto prima che il suo modulo si apra", async () => {
    const b = await bench();
    b.press("Home");
    b.press("ArrowRight", { shiftKey: true });
    b.press("k", { ctrlKey: true });
    for (const letter of "sito.it") b.type(letter);
    await b.quiet();
    expect(await b.text()).toBe(TEXT);
    expect(officePopNow()!.querySelector("input")!.value).toBe("sito.it");
  });
});

describe("gli appunti, più svelti del motore", () => {
  const paste = (b: { readonly ime: HTMLElement }, text: string): void => {
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: { files: [], getData: (type: string) => (type === "text/plain" ? text : "") } });
    b.ime.dispatchEvent(event);
  };

  it("Ctrl+C e subito Ctrl+V incolla ciò che si è appena copiato", async () => {
    clipboard([]);
    const b = await bench();
    b.press("Home");
    b.press("End", { shiftKey: true });
    b.ime.dispatchEvent(new ClipboardEvent("copy", { bubbles: true, cancelable: true }));
    b.press("End");
    paste(b, "vecchio");
    await b.quiet();
    expect(await b.text()).toBe(TEXT + TEXT);
    // Senza una scelta la copia non conta, e gli appunti restano quelli.
    b.ime.dispatchEvent(new ClipboardEvent("copy", { bubbles: true, cancelable: true }));
    paste(b, "vecchio");
    await b.quiet();
    expect(await b.text()).toBe(`${TEXT}${TEXT}vecchio`);
  });

  it("«Incolla» dal menu tiene il suo posto mentre gli appunti si leggono", async () => {
    clipboard([], async () => (await wait(40), "[qui]"));
    const b = await bench();
    b.press("Home");
    b.ctx.bus.emit("clipboard:run", { op: "paste" });
    b.press("End");
    b.type("!");
    await b.quiet();
    expect(await b.text()).toBe(`[qui]${TEXT}!`);
  });

  it("appunti che non rispondono non fermano chi scrive, e non si perdono", async () => {
    let answer!: (text: string) => void;
    clipboard([], () => new Promise((resolve) => (answer = resolve)));
    const b = await bench();
    b.press("Home");
    b.ctx.bus.emit("clipboard:run", { op: "paste" });
    b.press("End");
    b.type("!");
    await wait(2100);
    await b.quiet();
    expect(await b.text()).toBe(`${TEXT}!`);
    answer("[qui]");
    await wait(20);
    await b.quiet();
    expect(await b.text()).toBe(`${TEXT}![qui]`);
  });
});

describe("il correttore e Trova con le lettere in fila", () => {
  it("la correzione vale al suo turno: se la parola si è spostata non scrive", async () => {
    const b = await bench([], "errrore qui");
    const issue = { start: 0, end: 7, kind: "spelling", message: "", suggestions: [] } as unknown as ProofIssue;
    const proof = createDocProof(b.ctx, { check: async () => null, addWord: async () => null, onChange: () => () => {} }, () => {});
    closing.push(() => proof.dispose());
    const mark = { page: 0, path: [0], start: 0, end: 7, text: "errrore", issue, rects: [] };
    b.press("Home");
    for (const letter of "abc") b.type(letter);
    const moved = proof.replace(mark, "errore");
    await b.quiet();
    expect(await moved).toBe(false);
    expect(await b.text()).toBe("abcerrrore qui");
    b.press("End");
    b.type("!");
    expect(await proof.replace({ ...mark, start: 3, end: 10 }, "errore")).toBe(true);
    b.type("?");
    await b.quiet();
    expect(await b.text()).toBe("abcerrore? qui!");
  });
});

describe("due riquadri, e il motore che cade", () => {
  it("con la fila piena in tutti e due ognuno agisce sulla sua scelta", async () => {
    const a = await bench();
    const b = await a.open("pane:2");
    a.press("End");
    for (const letter of "abcd") a.type(letter);
    b.press("Home");
    for (let i = 0; i < 5; i++) b.press("ArrowRight", { shiftKey: true });
    b.press("b", { ctrlKey: true });
    await a.quiet();
    await b.quiet();
    expect(a.on("format.bold")).toEqual([0, 5]);
    expect(await a.text()).toBe(`${TEXT}abcd`);
    // E chiudendoli insieme: l'ultimo salva ciò che hanno scritto entrambi.
    a.press("End");
    for (const letter of "ef") a.type(letter);
    b.press("b", { ctrlKey: true });
    b.surface.destroy();
    expect(await a.closed()).toBe(`${TEXT}abcdef`);
  });

  it("caduto e non tornato tutto, ogni riquadro riparte dall'inizio, col cursore in vista: mai da un posto di prima", async () => {
    const a = await bench();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const b = await a.open("pane:2");
    for (let i = 0; i < 9; i++) b.press("ArrowRight");
    await b.quiet();
    a.press("Home");
    for (let i = 0; i < 5; i++) a.press("ArrowRight");
    // Il formato non si ridà, e nemmeno ciò che lo segue.
    a.press("b", { ctrlKey: true });
    for (const letter of "ab") a.type(letter);
    await a.quiet();
    a.workers.slice(-1)[0]!.simulateCrash();
    await wait(80);
    await a.quiet();
    expect(await a.text()).toBe(TEXT);
    expect(a.ctx.pane.caret()?.selection).toEqual({ anchor: at(0), focus: at(0) });
    expect(a.stage.querySelector<HTMLElement>(".dx-r.dx-caret")?.hidden).toBe(false);
    for (const letter of "XY") a.type(letter);
    await a.quiet();
    expect(await a.text()).toBe(`XY${TEXT}`);
    b.type("Z");
    await b.quiet();
    expect(await a.text()).toBe(`ZXY${TEXT}`);
  });

  it("in Scrittura, continuando a battere mentre il motore si riapre: niente finisce nel posto di prima", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
    const a = await bench();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    a.surface.setMode?.(RICH_WRITING_MODE);
    await a.quiet();
    a.sent.length = 0;
    a.press("Home");
    a.press("b", { ctrlKey: true });
    for (const letter of "ab") a.type(letter);
    a.press("End");
    await a.quiet();
    a.workers.slice(-1)[0]!.simulateCrash();
    for (let i = 0; i < 60; i++) {
      a.type(String.fromCharCode(65 + (i % 26)));
      await wait(1);
    }
    await a.quiet();
    expect(a.sent.some((one) => one.command === "view.webLayout")).toBe(true);
    // Le lettere arrivate col documento pronto stanno in testa, in fila; le altre hanno rifiutato.
    const now = await a.text();
    expect(now.endsWith(TEXT)).toBe(true);
    const typed = now.slice(0, -TEXT.length);
    expect(typed).not.toBe("");
    const all = Array.from({ length: 60 }, (_, i) => String.fromCharCode(65 + (i % 26))).join("");
    expect(all).toContain(typed);
    expect(all.endsWith(typed)).toBe(true);
  });

  it("caduto e tornato tutto, si continua da dov'era", async () => {
    const b = await bench();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    b.press("Home");
    for (let i = 0; i < 5; i++) b.press("ArrowRight");
    for (const letter of "ab") b.type(letter);
    await b.quiet();
    b.workers.slice(-1)[0]!.simulateCrash();
    await wait(80);
    b.type("c");
    await b.quiet();
    expect(await b.text()).toBe(`${TEXT.slice(0, 5)}abc${TEXT.slice(5)}`);
  });

  it("caduto a metà fila, i comandi rimasti non finiscono in un altro punto, e si riprende a scrivere", async () => {
    let letters = 0;
    let crashed!: () => void;
    const fell = new Promise<void>((resolve) => (crashed = resolve));
    const b = await bench([], TEXT, (request, worker) => {
      if (letters >= 3 || request.type !== "cmd" || request.command !== "text.insert") return;
      if (++letters === 3) {
        queueMicrotask(() => {
          worker.simulateCrash();
          crashed();
        });
      }
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    // Il guasto segue l'invio della terza lettera (non l'orologio): con il
    // worker finto a timer le prime due hanno già avuto risposta, la terza no.
    b.press("End");
    for (const letter of "abcdef") b.type(letter);
    await fell;
    await wait(400);
    await b.quiet();
    const now = await b.text();
    // Il motore ripreso riparte dal file com'era e ritrova le lettere che quello
    // di prima aveva già scritto; quella senza risposta e le altre in fila no.
    expect(now).toBe(`${TEXT}ab`);
    b.press("End");
    b.type("Z");
    await b.quiet();
    expect(await b.closed()).toBe(`${now}Z`);
  });
});
