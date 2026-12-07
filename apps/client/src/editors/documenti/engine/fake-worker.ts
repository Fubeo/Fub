// Worker finto in memoria per prove e banco del motore documenti (Piano 7 T17).
// Rispetta lo stesso protocollo tipato del worker vero con un documento a 2 pagine.

import { openLifetime } from "../../../ui/lifetime";
import type {
  DocFontNeed,
  DocWorkerEnvelope,
  DocWorkerPort,
  DocWorkerReply,
  DocWorkerRequest,
  DocWorkerResult,
} from "./protocol";

interface FakeDoc {
  text: string;
  pageCount: number;
  bold: boolean;
}

export interface FakeDocWorker extends DocWorkerPort {
  readonly openDocIds: () => number[];
  readonly loadedFonts: () => string[];
  readonly simulateCrash: (message?: string) => void;
}

const KNOWN_COMMANDS = new Set(["edit.insertText", "format.bold", "format.italic", "edit.undo", "edit.redo"]);

export function createFakeDocWorker(opts?: { readonly delayMs?: number }): FakeDocWorker {
  const docs = new Map<number, FakeDoc>();
  const fonts = new Set<string>();
  const msgHandlers = new Set<(reply: DocWorkerReply) => void>();
  const errHandlers = new Set<(err: Error) => void>();
  let nextDocId = 1;
  let dead = false;
  const delayMs = opts?.delayMs ?? 0;
  const life = openLifetime();

  const emitReply = (reply: DocWorkerReply) => {
    const deliver = () => {
      if (dead) return;
      for (const fn of [...msgHandlers]) fn(reply);
    };
    if (delayMs > 0) {
      const timer = setTimeout(deliver, delayMs);
      life.add(() => clearTimeout(timer));
    } else queueMicrotask(deliver);
  };

  const handle = (req: DocWorkerRequest): DocWorkerResult | { error: { code: "unknown_command" | "closed" | "invalid_doc"; message: string } } => {
    switch (req.type) {
      case "open": {
        const docId = nextDocId++;
        const decoded = new TextDecoder().decode(req.bytes);
        const text = decoded || "Pagina 1\n\nPagina 2";
        docs.set(docId, { text, pageCount: 2, bold: false });
        return { type: "open", docId, pageCount: 2, textLength: text.length };
      }
      case "addFont": {
        fonts.add(`${req.family}:${req.bold ? 1 : 0}:${req.italic ? 1 : 0}`);
        return { type: "addFont", accepted: true };
      }
      case "cmd": {
        const doc = docs.get(req.docId);
        if (!doc) return { error: { code: "closed", message: `document ${req.docId} is closed` } };
        if (!KNOWN_COMMANDS.has(req.command)) {
          return { error: { code: "unknown_command", message: `unknown command: ${req.command}` } };
        }
        if (req.command === "edit.insertText" && typeof req.args === "string") {
          const at = Math.max(0, Math.min(req.selection.head, doc.text.length));
          doc.text = `${doc.text.slice(0, at)}${req.args}${doc.text.slice(at)}`;
          const nextPos = at + req.args.length;
          return {
            type: "cmd",
            pageCount: doc.pageCount,
            selection: { anchor: nextPos, head: nextPos },
            dirtyPages: [0],
          };
        }
        if (req.command === "format.bold") doc.bold = !doc.bold;
        return { type: "cmd", pageCount: doc.pageCount, selection: req.selection, dirtyPages: [0] };
      }
      case "display": {
        const doc = docs.get(req.docId);
        if (!doc) return { error: { code: "closed", message: `document ${req.docId} is closed` } };
        if (req.page < 0 || req.page >= doc.pageCount) {
          return { error: { code: "invalid_doc", message: `page ${req.page} out of range` } };
        }
        return {
          type: "display",
          list: {
            page: req.page,
            widthPt: 595,
            heightPt: 842,
            ops: [{ kind: "text", x: 72, y: 72, text: req.page === 0 ? doc.text : `Pagina ${req.page + 1}` }],
          },
        };
      }
      case "hit": {
        const doc = docs.get(req.docId);
        if (!doc) return { error: { code: "closed", message: `document ${req.docId} is closed` } };
        const pos = Math.max(0, Math.min(Math.round(req.x / 8), doc.text.length));
        return { type: "hit", hit: { pos, line: Math.max(0, Math.floor(req.y / 16)) } };
      }
      case "caret": {
        const doc = docs.get(req.docId);
        if (!doc) return { error: { code: "closed", message: `document ${req.docId} is closed` } };
        return { type: "caret", rect: { page: 0, x: 72 + req.pos * 8, y: 72, height: 14 } };
      }
      case "serialize": {
        const doc = docs.get(req.docId);
        if (!doc) return { error: { code: "closed", message: `document ${req.docId} is closed` } };
        return { type: "serialize", bytes: new TextEncoder().encode(doc.text), elapsedMs: 1 };
      }
      case "fontsNeeded": {
        const doc = docs.get(req.docId);
        if (!doc) return { error: { code: "closed", message: `document ${req.docId} is closed` } };
        const needed: DocFontNeed[] = [{ family: "Carlito", bold: false, italic: false }];
        return { type: "fontsNeeded", fonts: needed };
      }
      case "close": {
        const closed = docs.delete(req.docId);
        return { type: "close", closed };
      }
    }
  };

  return {
    post(envelope: DocWorkerEnvelope) {
      if (dead) return;
      const out = handle(envelope.request);
      if ("error" in out) {
        emitReply({ id: envelope.id, seq: envelope.seq, ok: false, error: out.error });
      } else {
        emitReply({ id: envelope.id, seq: envelope.seq, ok: true, result: out });
      }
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
      msgHandlers.clear();
      errHandlers.clear();
    },
    openDocIds: () => [...docs.keys()],
    loadedFonts: () => [...fonts],
    simulateCrash(message = "wasm unreachable") {
      dead = true;
      life.close();
      const err = new Error(message);
      for (const fn of [...errHandlers]) fn(err);
    },
  };
}
