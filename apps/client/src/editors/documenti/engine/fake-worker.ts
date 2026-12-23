// Il worker finto del motore dei documenti, in memoria, per le prove e per il
// banco (piano dell'editor Word, T17): lo stesso protocollo del worker vero
// (`protocol.ts`), con un documento finto di due pagine. Il testo sta tutto in
// un paragrafo del corpo; la prima pagina lo mostra, la seconda dice il suo
// numero.

import { openLifetime } from "../../../ui/lifetime";
import type { PageDisplay } from "./display";
import { createFakeObjects, FAKE_MARK, FAKE_OBJECT_COMMANDS, type FakeObject, type FakeObjects } from "./fake-objects";
import type {
  DocHit,
  DocPageSize,
  DocPos,
  DocRect,
  DocSelection,
  DocWorkerEnvelope,
  DocWorkerError,
  DocWorkerPort,
  DocWorkerReply,
  DocWorkerRequest,
  DocWorkerResult,
} from "./protocol";

interface FakeDoc {
  text: string;
  bold: boolean;
  revision: number;
  selection: DocSelection;
  readonly objects: FakeObjects;
  /** I disegni di Fub, per chiave. */
  readonly drawings: Map<string, string>;
}

export interface FakeDocWorker extends DocWorkerPort {
  readonly openDocIds: () => number[];
  readonly loadedFonts: () => number;
  /** Quanti ascoltatori il client tiene sul worker. */
  readonly listenerCount: () => number;
  /** Il worker cade, come per un errore che il browser segnala. */
  readonly simulateCrash: (message?: string) => void;
  /** La prossima chiamata trova il modulo in trappola, come dopo un `panic`. */
  readonly simulateTrap: (message?: string) => void;
  /** Le prossime `count` chiamate trovano il modulo che non si scarica. */
  readonly failLoad: (count: number) => void;
  /** I nomi delle celle scelte non valgono più, come quando un altro riquadro toglie la tabella. */
  readonly forgetCells: () => void;
  /** Le caselle e le note non ci sono più, come quando un altro riquadro le toglie. */
  readonly dropStories: () => void;
  /** Le pagine hanno altre misure, e con `count` sono di più o di meno: il comando dopo ne riporta l'impronta. */
  readonly measure: (page: DocPageSize, stamp: string, count?: number) => void;
}

/** I comandi che il documento finto capisce, con i nomi del ponte. */
const KNOWN_COMMANDS = new Set([
  "text.insert",
  "text.backspace",
  "text.delete",
  "text.newParagraph",
  "text.lineBreak",
  "text.tab",
  "caret.docStart",
  "caret.docEnd",
  "caret.left",
  "caret.right",
  "caret.home",
  "caret.end",
  "caret.set",
  "select.all",
  "select.word",
  "select.paragraph",
  "select.dragUnit",
  "table.selectCell",
  "edit.copy",
  "edit.cut",
  "edit.paste",
  "insert.picture",
  "format.bold",
  "review.markup",
  "review.newComment",
  // L'inchiostro (T30): il documento finto non ha tratti, i comandi passano e non cambiano niente.
  "review.hideInk",
  "draw.stroke",
  "draw.erase",
  "view.printLayout",
  "view.webLayout",
  ...FAKE_OBJECT_COMMANDS,
]);

/** Dove finisce la parola che tiene `off` (gli spazi la chiudono). */
const wordAround = (text: string, off: number): [number, number] => {
  let a = off;
  let b = off;
  while (a > 0 && !/\s/.test(text[a - 1]!)) a--;
  while (b < text.length && !/\s/.test(text[b]!)) b++;
  return [a, b];
};

/** I posti di `what` nel testo, senza badare alle maiuscole. */
const foundIn = (text: string, what: string): DocHit[] => {
  const out: DocHit[] = [];
  const low = text.toLowerCase();
  const pos = (off: number): DocPos => ({ story: "body", path: [0], off });
  for (let at = what ? low.indexOf(what.toLowerCase()) : -1; at >= 0; at = low.indexOf(what.toLowerCase(), at + what.length)) {
    const selection = { anchor: pos(at), focus: pos(at + what.length) };
    out.push({ start: selection.anchor, end: selection.focus, rects: rectsOf(selection) });
  }
  return out;
};

/** Il testo scelto, se è corto come lo vuole lo stato. */
const chosenIn = (text: string, sel: DocSelection): string | null => {
  const chosen = text.slice(Math.min(sel.anchor.off, sel.focus.off), Math.max(sel.anchor.off, sel.focus.off));
  return chosen !== "" && chosen.length < 60 ? chosen : null;
};

const PAGE_COUNT = 2;
/** La sola faccia del documento finto: i suoi «byte» non sono un carattere vero. */
export const FAKE_FACE = 1;
/** La sola immagine del documento finto: i suoi «byte» sono la firma di un PNG. */
export const FAKE_IMAGE = "image1.png";
const CHAR_WIDTH = 6;
const FAKE_GEOMETRY = "00000000000000a4";
/** Le misure di ogni pagina del documento finto: A4 coi margini di Word, senza intestazione né piè di pagina. */
export const FAKE_PAGE: DocPageSize = {
  widthPt: 595.3,
  heightPt: 841.9,
  section: 0,
  margins: [72, 72, 72, 72],
  body: [72, 769.9],
  header: { story: null, y: [36, 50] },
  footer: { story: null, y: [791.9, 805.9] },
};
/** I segni di un commento nel testo finto: lunghi tre, come i byte di quelli del motore. */
export const FAKE_COMMENT = ["<<<", ">>>"] as const;
/** I comandi che cambiano il testo dove sta la selezione. */
const TYPING = new Set([
  "text.insert",
  "text.backspace",
  "text.delete",
  "text.newParagraph",
  "text.lineBreak",
  "text.tab",
  "edit.cut",
  "edit.paste",
  "insert.picture",
]);

const at = (off: number): DocPos => ({ story: "body", path: [0], off });
/** Come il motore: una selezione che esce dal testo si stringe dentro. */
const clampSel = (sel: DocSelection, text: string): DocSelection => {
  const inside = (off: number): DocPos => at(Math.max(0, Math.min(off, text.length)));
  const anchor = inside(sel.anchor.off);
  // Il posto del motore conta i byte, quello del documento finto le lettere:
  // un oggetto scelto, lungo 3 nel motore, qui è lungo 1.
  const whole = text[anchor.off] === FAKE_MARK && sel.focus.off === sel.anchor.off + 3;
  return { anchor, focus: inside(whole ? anchor.off + 1 : sel.focus.off) };
};
const caretAt = (off: number): DocSelection => ({ anchor: at(off), focus: at(off) });
/** Il rettangolo di una selezione sulla riga sola della prima pagina. */
const rectsOf = (sel: DocSelection): DocRect[] => {
  const [a, b] = [sel.anchor.off, sel.focus.off].sort((x, y) => x - y);
  return a === b ? [] : [{ page: 0, x: 72 + a * CHAR_WIDTH, y: 75, w: (b - a) * CHAR_WIDTH, h: 13 }];
};

function page(text: string, bold: boolean): PageDisplay {
  return {
    w: 595.3,
    h: 841.9,
    skip: 0,
    d: [
      {
        k: "g",
        fi: FAKE_FACE,
        f: "Carlito",
        w: bold ? 700 : 400,
        i: false,
        z: 11,
        c: "#000000",
        a: 1,
        cl: [...text].map((ch, i) => [72 + i * CHAR_WIDTH, 84, ch] as const),
      },
    ],
  };
}

export function createFakeDocWorker(opts?: { readonly delayMs?: number; readonly objects?: readonly FakeObject[]; readonly drawings?: Readonly<Record<string, string>> }): FakeDocWorker {
  const docs = new Map<number, FakeDoc>();
  let faces = 0;
  const msgHandlers = new Set<(reply: DocWorkerReply) => void>();
  const errHandlers = new Set<(err: Error) => void>();
  /** Le celle scelte per intero, coi nomi che il documento finto ha dato: qui sono tutto il testo. */
  const cells = new Set<string>();
  let lastCells = 0;
  let stories = true;
  const take = (sel: DocSelection, text: string): DocSelection => {
    if (sel.focus.story !== "body") return stories ? sel : caretAt(3);
    if (sel.cells === undefined) return clampSel(sel, text);
    const kept = clampSel(sel, text);
    return cells.has(sel.cells) ? { ...kept, cells: sel.cells } : { anchor: kept.anchor, focus: kept.anchor };
  };
  let nextDocId = 1;
  let dead = false;
  let trapped: string | null = null;
  let loadFailures = 0;
  let size = FAKE_PAGE;
  let pageCount = PAGE_COUNT;
  let geometry = FAKE_GEOMETRY;
  const delayMs = opts?.delayMs ?? 0;
  const life = openLifetime();

  /** Come il worker vero, risponde dopo: la richiesta si lavora quando arriva la risposta. */
  const answerLater = (envelope: DocWorkerEnvelope): void => {
    const deliver = (): void => {
      if (dead) return;
      const out = handle(envelope.request);
      const reply: DocWorkerReply =
        "error" in out
          ? { kind: "reply", id: envelope.id, ok: false, error: out.error }
          : { kind: "reply", id: envelope.id, ok: true, result: out };
      for (const fn of [...msgHandlers]) fn(reply);
    };
    if (delayMs > 0) {
      const timer = setTimeout(deliver, delayMs);
      life.add(() => clearTimeout(timer));
    } else queueMicrotask(deliver);
  };

  const failure = (code: DocWorkerError["code"], message: string): { error: DocWorkerError } => ({
    error: { code, message },
  });

  const docOf = (docId: number): FakeDoc | { error: DocWorkerError } =>
    docs.get(docId) ?? failure("handle", `no document with handle ${docId}`);

  const reply = (doc: FakeDoc, result: unknown, dirtyPages: number[], also: readonly DocPos[]): DocWorkerResult => ({
    type: "cmd",
    result,
    pageCount,
    dirtyPages,
    selection: doc.selection,
    caret: { page: 0, x: 72 + doc.selection.focus.off * CHAR_WIDTH, top: 75, height: 13, width: 1 },
    rects: rectsOf(doc.selection),
    also,
    revision: doc.revision,
    geometry,
  });

  const handle = (req: DocWorkerRequest): DocWorkerResult | { error: DocWorkerError } => {
    if (trapped !== null) return failure("trap", `the engine stopped: ${trapped}`);
    if (loadFailures > 0) {
      loadFailures -= 1;
      return failure("load_failed", "the module did not download");
    }
    switch (req.type) {
      case "open": {
        const docId = nextDocId++;
        const text = new TextDecoder().decode(req.bytes);
        docs.set(docId, {
          text, bold: false, revision: 0, selection: caretAt(0),
          objects: createFakeObjects(text, CHAR_WIDTH, opts?.objects),
          drawings: new Map(Object.entries(opts?.drawings ?? {})),
        });
        return { type: "open", docId, pageCount };
      }
      case "addFont":
        faces += 1;
        return { type: "addFont", faces: 1 };
      case "cmd": {
        const doc = docOf(req.docId);
        if ("error" in doc) return doc;
        if (!KNOWN_COMMANDS.has(req.command)) {
          return failure("command", `\`${req.command}\` is not a command of the bridge`);
        }
        if (req.selection) {
          doc.selection = take(req.selection, doc.text);
          const pure = /^(caret|select)\.|^edit\.copy$/.test(req.command);
          if (req.selection.focus.story !== "body" && doc.selection.focus.story === "body" && !pure) return failure("story", "the text of the caret is gone");
          if (req.selection.cells !== undefined && doc.selection.cells === undefined && !pure) return failure("cells", "the chosen cells have changed");
        }
        const off = Math.min(doc.selection.focus.off, doc.text.length);
        let dirty: number[] = [];
        let result: unknown = null;
        let also: readonly DocPos[] = [];
        if (TYPING.has(req.command)) {
          const params = (req.params ?? {}) as { readonly text?: unknown };
          const [a, b] = [doc.selection.anchor.off, doc.selection.focus.off].sort((x, y) => x - y) as [number, number];
          let text = "";
          let from = a;
          let to = b;
          if (req.command === "text.insert" || req.command === "edit.paste") {
            if (typeof params.text !== "string") return failure("params", `${req.command} wants a text`);
            text = params.text;
          } else if (req.command === "text.newParagraph" || req.command === "text.lineBreak") text = "\n";
          else if (req.command === "text.tab") text = "\t";
          else if (req.command === "insert.picture") text = "\ufffc";
          else if (a === b && req.command === "text.backspace") from = Math.max(0, a - 1);
          else if (a === b && req.command === "text.delete") to = Math.min(doc.text.length, b + 1);
          if (req.command === "edit.cut") result = { text: doc.text.slice(a, b) };
          doc.objects.splice(doc.text, from, to, text);
          doc.text = `${doc.text.slice(0, from)}${text}${doc.text.slice(to)}`;
          doc.selection = caretAt(from + text.length);
          doc.revision += 1;
          dirty = [0];
        } else if (FAKE_OBJECT_COMMANDS.includes(req.command)) {
          also = req.also ?? [];
          const ran = doc.objects.run(doc.text, [doc.selection.anchor.off, ...also.map((pos) => pos.off)], req.command, (req.params ?? {}) as Readonly<Record<string, unknown>>);
          if ("error" in ran) return ran;
          if (req.command === "arrange.bounds") result = { object: ran.object, pos: ran.object.pos };
          doc.revision += 1;
          dirty = [0];
        } else if (req.command === "edit.copy") {
          const [a, b] = [doc.selection.anchor.off, doc.selection.focus.off].sort((x, y) => x - y) as [number, number];
          result = { text: doc.text.slice(a, b), html: `<p>${doc.text.slice(a, b)}</p>` };
        } else if (req.command === "review.newComment") {
          // Come il motore: i segni entrano nel testo, e la selezione che torna è quella di prima.
          const [a, b] = [doc.selection.anchor.off, doc.selection.focus.off].sort((x, y) => x - y) as [number, number];
          for (const [where, mark] of [[b, FAKE_COMMENT[1]], [a, FAKE_COMMENT[0]]] as const) {
            doc.objects.splice(doc.text, where, where, mark);
            doc.text = `${doc.text.slice(0, where)}${mark}${doc.text.slice(where)}`;
          }
          result = { id: 1 };
          doc.revision += 1;
          dirty = [0];
        } else if (req.command === "format.bold") {
          doc.bold = !doc.bold;
          doc.revision += 1;
          dirty = [0];
        } else if (req.command === "caret.set") {
          const params = (req.params ?? {}) as { readonly pos?: DocPos; readonly x?: number; readonly extend?: boolean };
          const to = params.pos ? params.pos.off : Math.round(((params.x ?? 72) - 72) / CHAR_WIDTH);
          const focus = at(Math.max(0, Math.min(to, doc.text.length)));
          doc.selection = { anchor: params.extend ? doc.selection.anchor : focus, focus };
        } else if (req.command.startsWith("caret.")) {
          const extend = (req.params as { readonly extend?: boolean } | undefined)?.extend === true;
          const step: Readonly<Record<string, number>> = { "caret.left": off - 1, "caret.right": off + 1, "caret.home": 0, "caret.docStart": 0 };
          const focus = at(Math.max(0, Math.min(step[req.command] ?? doc.text.length, doc.text.length)));
          doc.selection = { anchor: extend ? doc.selection.anchor : focus, focus };
        } else if (req.command === "select.all" || req.command === "select.paragraph") {
          doc.selection = { anchor: at(0), focus: at(doc.text.length) };
        } else if (req.command === "table.selectCell") {
          const name = String((lastCells += 1));
          cells.add(name);
          doc.selection = { anchor: at(0), focus: at(doc.text.length), cells: name };
        } else if (req.command === "select.word") {
          const [a, b] = wordAround(doc.text, off);
          doc.selection = { anchor: at(a), focus: at(b) };
        } else if (req.command === "select.dragUnit") {
          const params = req.params as { readonly start: DocPos; readonly end: DocPos; readonly pos: DocPos };
          const [, b] = wordAround(doc.text, params.pos.off);
          doc.selection =
            params.pos.off >= params.start.off
              ? { anchor: params.start, focus: at(Math.max(b, params.end.off)) }
              : { anchor: params.end, focus: at(wordAround(doc.text, params.pos.off)[0]) };
        }
        return reply(doc, result, dirty, also);
      }
      case "objects": {
        const doc = docOf(req.docId);
        if ("error" in doc) return doc;
        return { type: "objects", objects: doc.objects.ask(doc.text, req.ask), revision: doc.revision };
      }
      case "setDrawing": {
        const doc = docOf(req.docId);
        if ("error" in doc) return doc;
        const { of, svg, w, h, alt } = req.drawing;
        if (!svg.includes("<svg")) return failure("params", "not an SVG");
        const key = `disegno${doc.drawings.size + 1}.svg`;
        let off: number;
        if (of) {
          const same = doc.objects.list(doc.text).filter((object) => object.svg === of.svg);
          const found = same.find((object) => object.pos.off === of.pos.off) ?? same[0];
          if (!found) return failure("failed", "the drawing is no longer in the document");
          off = found.pos.off;
          doc.objects.patch(doc.text, off, { svg: key });
        } else {
          if (req.selection) doc.selection = clampSel(req.selection, doc.text);
          const [a, b] = [doc.selection.anchor.off, doc.selection.focus.off].sort((x, y) => x - y) as [number, number];
          doc.objects.splice(doc.text, a, b, FAKE_MARK, [{ svg: key, ...(w ? { w } : {}), ...(h ? { h } : {}), ...(alt ? { alt } : {}) }]);
          doc.text = `${doc.text.slice(0, a)}${FAKE_MARK}${doc.text.slice(b)}`;
          off = a;
        }
        doc.drawings.set(key, svg);
        doc.selection = { anchor: at(off), focus: at(off + 1) };
        doc.revision += 1;
        return reply(doc, { pos: at(off) }, [0], []);
      }
      case "display": {
        const doc = docOf(req.docId);
        if ("error" in doc) return doc;
        if (req.page < 0 || req.page >= pageCount) return failure("page", `no page ${req.page}`);
        const text = req.page === 0 ? doc.text : `Pagina ${req.page + 1}`;
        return { type: "display", page: req.page, revision: doc.revision, list: page(text, doc.bold) };
      }
      case "pageSize": {
        const doc = docOf(req.docId);
        if ("error" in doc) return doc;
        if (req.page < 0 || req.page >= pageCount) return failure("page", `no page ${req.page}`);
        return { type: "pageSize", ...size };
      }
      case "hit": {
        const doc = docOf(req.docId);
        if ("error" in doc) return doc;
        if (req.page !== 0) return { type: "hit", pos: null };
        // Il testo finto è una riga sola.
        if (req.seen && (req.y < 70 || req.y > 93)) return { type: "hit", pos: null };
        const off = Math.max(0, Math.min(Math.round((req.x - 72) / CHAR_WIDTH), doc.text.length));
        return { type: "hit", pos: at(off) };
      }
      case "caret": {
        const doc = docOf(req.docId);
        if ("error" in doc) return doc;
        if (req.selection) doc.selection = take(req.selection, doc.text);
        const x = 72 + doc.selection.focus.off * CHAR_WIDTH;
        return {
          type: "caret",
          caret: { page: 0, x, top: 75, height: 13, width: 1 },
          rects: rectsOf(doc.selection),
          selection: doc.selection,
        };
      }
      case "state": {
        const doc = docOf(req.docId);
        if ("error" in doc) return doc;
        const sel = req.selection ?? doc.selection;
        return {
          type: "state",
          state: {
            format: { bold: doc.bold, italic: false, underline: false, strike: false, font: "Calibri", size: 11 },
            para: { align: "left", list: null, level: 0, indent: 0, lineSpacing: 1.15 },
            undo: doc.revision > 0,
            redo: false,
            track: false,
            table: false,
            cells: null,
            page: { paper: "A4", landscape: false, margins: "normal", header: null, footer: null, number: "none", sections: 1 },
            changes: 0,
            change: false,
            selection: sel.anchor.off !== sel.focus.off,
            selected: chosenIn(doc.text, sel),
            blank: sel.anchor.off === sel.focus.off,
            link: null,
            disabled: req.ids.filter((id) => !KNOWN_COMMANDS.has(id) || (id === "edit.undo" && doc.revision === 0)),
            ink: { any: false, hidden: false, auto: false },
            revision: doc.revision,
          },
        };
      }
      case "selectedText": {
        const doc = docOf(req.docId);
        if ("error" in doc) return doc;
        const [from, to] = [req.selection.anchor.off, req.selection.focus.off].sort((a, b) => a - b) as [number, number];
        return { type: "selectedText", text: doc.text.slice(from, to) || null, revision: doc.revision };
      }
      case "countWords": {
        const doc = docOf(req.docId);
        if ("error" in doc) return doc;
        const [from, to] = req.selection
          ? ([req.selection.anchor.off, req.selection.focus.off].sort((a, b) => a - b) as [number, number])
          : [0, doc.text.length];
        const words = doc.text.slice(from, to).split(/\s+/).filter(Boolean).length;
        return { type: "countWords", words, revision: doc.revision };
      }
      case "proofText": {
        const doc = docOf(req.docId);
        if ("error" in doc) return doc;
        if (req.page < 0 || req.page >= pageCount) return failure("page", `no page ${req.page}`);
        // Il testo sta tutto sulla prima pagina; la seconda ha solo il suo numero, fuori dal corpo.
        const paras =
          req.page === 0 && doc.text.trim() !== ""
            ? [{ path: [0], text: doc.text, lang: "it-IT", list: false, skip: [] }]
            : [];
        return { type: "proofText", paras, revision: doc.revision };
      }
      case "proofRects": {
        const doc = docOf(req.docId);
        if ("error" in doc) return doc;
        if (req.page < 0 || req.page >= pageCount) return failure("page", `no page ${req.page}`);
        // Le lettere del documento finto sono larghe uguali, uno scarto ciascuna.
        const rects = req.ranges.map(({ path, start, end }) =>
          req.page === 0 && path.length === 1 && path[0] === 0 && start < end && end <= doc.text.length
            ? [{ x: 72 + start * CHAR_WIDTH, y: 75, w: (end - start) * CHAR_WIDTH, h: 13 }]
            : [],
        );
        return { type: "proofRects", rects, revision: doc.revision };
      }
      case "find": {
        const doc = docOf(req.docId);
        if ("error" in doc) return doc;
        const all = foundIn(doc.text, req.text);
        const next = all.length === 0 ? null : Math.max(0, all.findIndex((hit) => hit.start.off >= (req.from?.off ?? 0)));
        return { type: "find", hits: all, total: all.length, next, revision: doc.revision };
      }
      case "serialize": {
        const doc = docOf(req.docId);
        if ("error" in doc) return doc;
        return { type: "serialize", bytes: new TextEncoder().encode(doc.text), elapsedMs: 1 };
      }
      case "fontsNeeded": {
        const doc = docOf(req.docId);
        if ("error" in doc) return doc;
        return { type: "fontsNeeded", fonts: [{ font: "Calibri", shownAs: ["Carlito"], metricCompatible: true }] };
      }
      case "relayout": {
        const doc = docOf(req.docId);
        if ("error" in doc) return doc;
        doc.revision += 1;
        return { type: "relayout", pageCount, dirtyPages: [], revision: doc.revision };
      }
      case "face":
        if (req.faceId !== FAKE_FACE) return failure("request", `no list has named face ${req.faceId}`);
        return { type: "face", bytes: new Uint8Array([0, 1, 0, 0]) };
      case "media": {
        const doc = docOf(req.docId);
        if ("error" in doc) return doc;
        const drawing = doc.drawings.get(req.key);
        if (drawing !== undefined) return { type: "media", bytes: new TextEncoder().encode(drawing) };
        if (req.key !== FAKE_IMAGE) return failure("request", `the document has no image ${req.key}`);
        return { type: "media", bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) };
      }
      case "close": {
        if (!docs.delete(req.docId)) return failure("handle", `no document with handle ${req.docId}`);
        return { type: "close", closed: true };
      }
    }
  };

  return {
    post(envelope: DocWorkerEnvelope) {
      if (!dead) answerLater(envelope);
    },
    onMessage(handler) {
      msgHandlers.add(handler);
      return () => msgHandlers.delete(handler);
    },
    onError(handler) {
      errHandlers.add(handler);
      return () => errHandlers.delete(handler);
    },
    terminate() {
      dead = true;
      life.close();
      docs.clear();
    },
    openDocIds: () => [...docs.keys()],
    loadedFonts: () => faces,
    forgetCells: () => cells.clear(),
    dropStories: () => void (stories = false),
    listenerCount: () => msgHandlers.size + errHandlers.size,
    simulateCrash(message = "the worker failed") {
      dead = true;
      life.close();
      const err = new Error(message);
      for (const fn of [...errHandlers]) fn(err);
    },
    simulateTrap(message = "unreachable") {
      trapped = message;
      docs.clear();
    },
    failLoad(count) {
      loadFailures = count;
    },
    measure(page, stamp, count) {
      size = page;
      geometry = stamp;
      if (count !== undefined) pageCount = count;
    },
  };
}
