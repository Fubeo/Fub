// Il worker finto del motore dei documenti, in memoria, per le prove e per il
// banco (piano dell'editor Word, T17): lo stesso protocollo del worker vero
// (`protocol.ts`), con un documento finto di due pagine. Il testo sta tutto in
// un paragrafo del corpo; la prima pagina lo mostra, la seconda dice il suo
// numero.

import { openLifetime } from "../../../ui/lifetime";
import type { PageDisplay } from "./display";
import type {
  DocPos,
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
}

/** I comandi che il documento finto capisce, con i nomi del ponte. */
const KNOWN_COMMANDS = new Set(["text.insert", "caret.docStart", "caret.docEnd", "format.bold", "review.wordCount"]);

const PAGE_COUNT = 2;
/** La sola faccia del documento finto: i suoi «byte» non sono un carattere vero. */
export const FAKE_FACE = 1;
/** La sola immagine del documento finto: i suoi «byte» sono la firma di un PNG. */
export const FAKE_IMAGE = "image1.png";
const CHAR_WIDTH = 6;

const at = (off: number): DocPos => ({ story: "body", path: [0], off });
const caretAt = (off: number): DocSelection => ({ anchor: at(off), focus: at(off) });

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

export function createFakeDocWorker(opts?: { readonly delayMs?: number }): FakeDocWorker {
  const docs = new Map<number, FakeDoc>();
  let faces = 0;
  const msgHandlers = new Set<(reply: DocWorkerReply) => void>();
  const errHandlers = new Set<(err: Error) => void>();
  let nextDocId = 1;
  let dead = false;
  let trapped: string | null = null;
  let loadFailures = 0;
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
        docs.set(docId, { text, bold: false, revision: 0, selection: caretAt(0) });
        return { type: "open", docId, pageCount: PAGE_COUNT };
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
        if (req.selection) doc.selection = req.selection;
        const off = Math.min(doc.selection.focus.off, doc.text.length);
        let dirty: number[] = [];
        let result: unknown = null;
        if (req.command === "review.wordCount") {
          result = { pages: PAGE_COUNT, words: doc.text.split(/\s+/).filter(Boolean).length };
        } else if (req.command === "text.insert") {
          const params = req.params as { readonly text?: unknown } | undefined;
          if (typeof params?.text !== "string") return failure("params", "text.insert wants a text");
          doc.text = `${doc.text.slice(0, off)}${params.text}${doc.text.slice(off)}`;
          doc.selection = caretAt(off + params.text.length);
          doc.revision += 1;
          dirty = [0];
        } else if (req.command === "format.bold") {
          doc.bold = !doc.bold;
          doc.revision += 1;
          dirty = [0];
        } else if (req.command.startsWith("caret.")) {
          doc.selection = caretAt(req.command === "caret.docStart" ? 0 : doc.text.length);
        }
        return {
          type: "cmd",
          result,
          pageCount: PAGE_COUNT,
          dirtyPages: dirty,
          selection: doc.selection,
          caret: { page: 0, x: 72 + doc.selection.focus.off * CHAR_WIDTH, top: 75, height: 13, width: 1 },
          revision: doc.revision,
        };
      }
      case "display": {
        const doc = docOf(req.docId);
        if ("error" in doc) return doc;
        if (req.page < 0 || req.page >= PAGE_COUNT) return failure("page", `no page ${req.page}`);
        const text = req.page === 0 ? doc.text : `Pagina ${req.page + 1}`;
        return { type: "display", page: req.page, revision: doc.revision, list: page(text, doc.bold) };
      }
      case "pageSize": {
        const doc = docOf(req.docId);
        if ("error" in doc) return doc;
        if (req.page < 0 || req.page >= PAGE_COUNT) return failure("page", `no page ${req.page}`);
        return { type: "pageSize", widthPt: 595.3, heightPt: 841.9 };
      }
      case "hit": {
        const doc = docOf(req.docId);
        if ("error" in doc) return doc;
        if (req.page !== 0) return { type: "hit", pos: null };
        const off = Math.max(0, Math.min(Math.round((req.x - 72) / CHAR_WIDTH), doc.text.length));
        return { type: "hit", pos: at(off) };
      }
      case "caret": {
        const doc = docOf(req.docId);
        if ("error" in doc) return doc;
        const x = 72 + doc.selection.focus.off * CHAR_WIDTH;
        return { type: "caret", caret: { page: 0, x, top: 75, height: 13, width: 1 }, selection: doc.selection };
      }
      case "proofText": {
        const doc = docOf(req.docId);
        if ("error" in doc) return doc;
        if (req.page < 0 || req.page >= PAGE_COUNT) return failure("page", `no page ${req.page}`);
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
        if (req.page < 0 || req.page >= PAGE_COUNT) return failure("page", `no page ${req.page}`);
        // Le lettere del documento finto sono larghe uguali, uno scarto ciascuna.
        const rects = req.ranges.map(({ path, start, end }) =>
          req.page === 0 && path.length === 1 && path[0] === 0 && start < end && end <= doc.text.length
            ? [{ x: 72 + start * CHAR_WIDTH, y: 75, w: (end - start) * CHAR_WIDTH, h: 13 }]
            : [],
        );
        return { type: "proofRects", rects, revision: doc.revision };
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
        return { type: "relayout", pageCount: PAGE_COUNT, dirtyPages: [], revision: doc.revision };
      }
      case "face":
        if (req.faceId !== FAKE_FACE) return failure("request", `no list has named face ${req.faceId}`);
        return { type: "face", bytes: new Uint8Array([0, 1, 0, 0]) };
      case "media": {
        const doc = docOf(req.docId);
        if ("error" in doc) return doc;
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
  };
}
