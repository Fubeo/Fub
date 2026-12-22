// Copiare, tagliare e incollare dal campo nascosto (T24, da `dxClip` e `dxPaste` del prototipo). Il
// documento sta nel motore: copiare gli chiede il testo e il suo vestito (`edit.copy`), e gli appunti si
// scrivono subito, dentro il gesto, con promesse che il motore riempie. Incollare gli manda ciò che arriva;
// se il testo è quello copiato qui, `privateClipboard` gli dice di usare il suo vestito intero. Gli stessi
// gesti arrivano dal menu del tasto destro (`clipboard:run` sul bus), che gli appunti li legge da sé.
import { clipboardSupports, readClipboard, writeClipboardData, writeClipboardText, type ClipboardEntry } from "../../../platform/clipboard";
import { notify } from "../../../ui/notify";
import { formatBytes } from "../../media/media-types";
import type { Disposer, DxPartContext } from "../context";
import { isCollapsed } from "./selection";
import { inputText } from "./strings";
import { cellsLost } from "../engine/client";

/** Il testo più lungo che si incolla: oltre, il motore e la memoria della pagina soffrono. */
export const PASTE_TEXT_MAX = 16 * 1024 * 1024;
/** L'immagine più grande che si incolla. */
export const PASTE_PICTURE_MAX = 96 * 1024 * 1024;

interface CopyResult {
  readonly text: string;
  readonly html: string | null;
}

const escapeHtml = (s: string): string => s.replace(/[&<>"]/g, (c) => `&${({ "&": "amp", "<": "lt", ">": "gt", '"': "quot" } as const)[c as "&"]};`);

/** Ciò che il motore torna da `edit.copy` / `edit.cut`; il vestito, se non c'è, è il testo in paragrafi. */
export function copyResult(result: unknown): CopyResult {
  const r = (result ?? {}) as { text?: unknown; html?: unknown };
  const text = typeof r.text === "string" ? r.text.replace(/￼/g, "") : "";
  const html = typeof r.html === "string" && r.html ? r.html : null;
  return { text, html };
}

const plainHtml = (text: string): string =>
  text
    .split("\n")
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join("");

/** I dati di un file in base64, senza copiarli in una stringa intermedia di byte. */
export function dataOf(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result);
      resolve(url.slice(url.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function mountClipboard(ctx: DxPartContext, edited: () => void): Disposer {
  const ime = ctx.layers.ime;
  /** Il testo dell'ultima copia fatta qui: se torna uguale, il motore incolla dal suo. */
  let lastCopied: string | null = null;
  const editable = (): boolean => {
    const s = ctx.state.get();
    return !s.readonly && s.mode !== "lettura";
  };

  /** Scrive la scelta negli appunti; con `cut` il motore la toglie. */
  const copy = (cut: boolean): void => {
    const reply = ctx.doc.cmd(cut ? "edit.cut" : "edit.copy").then((outcome) => {
      if (cut) edited();
      const r = copyResult(outcome.result);
      lastCopied = r.text;
      return r;
    });
    const failed = (error: unknown): void => {
      console.warn("documenti: la copia non è riuscita", error);
      if (!cellsLost(error)) notify(inputText("copyFailed"), "guasto");
    };
    // Gli appunti si scrivono dentro il gesto (alcuni motori lo negano dopo): con i tipi che il motore
    // riempie quando risponde.
    if (clipboardSupports("text/html")) {
      const blob = (pick: (r: CopyResult) => string, type: string): Promise<Blob> => reply.then((r) => new Blob([pick(r)], { type }));
      writeClipboardData({
        "text/plain": blob((r) => r.text, "text/plain"),
        "text/html": blob((r) => r.html ?? plainHtml(r.text), "text/html"),
      }).catch(failed);
    } else reply.then((r) => writeClipboardText(r.text)).catch(failed);
  };

  /** Ciò che arriva dagli appunti: un'immagine sola, o il testo col suo vestito (`html`, se c'è). */
  const paste = (picture: Blob | undefined, raw: string, htmlIn: string | undefined): void => {
    if (!editable()) return;
    const text = raw.replace(/\r\n?/g, "\n");
    const failed = (error: unknown): void => {
      console.warn("documenti: l'incolla non è riuscito", error);
      if (!cellsLost(error)) notify(inputText("pasteFailed"), "guasto");
    };
    if (picture && !text) {
      if (picture.size > PASTE_PICTURE_MAX) {
        notify(inputText("pictureTooBig", { size: formatBytes(picture.size), max: formatBytes(PASTE_PICTURE_MAX) }), "guasto");
        return;
      }
      void dataOf(picture)
        .then((b64) => ctx.doc.cmd("insert.picture", { data: b64 }))
        .then(edited, failed);
      return;
    }
    if (!text) return;
    if (text.length > PASTE_TEXT_MAX) {
      notify(inputText("pasteTooBig", { size: formatBytes(text.length), max: formatBytes(PASTE_TEXT_MAX) }), "guasto");
      return;
    }
    let html = htmlIn || undefined;
    if (html !== undefined && html.length > PASTE_TEXT_MAX) {
      notify(inputText("pastePlain", { size: formatBytes(html.length) }));
      html = undefined;
    }
    const params = html === undefined ? { text, privateClipboard: text === lastCopied } : { text, html, privateClipboard: text === lastCopied };
    void ctx.doc.cmd("edit.paste", params).then(edited, failed);
  };

  const onCopy = (e: ClipboardEvent, cut: boolean): void => {
    if (isCollapsed(ctx.pane.selection())) return;
    e.preventDefault();
    copy(cut);
  };
  const onPaste = (e: ClipboardEvent): void => {
    e.preventDefault();
    const data = e.clipboardData;
    if (!data) return;
    paste(Array.from(data.files).find((f) => f.type.startsWith("image/")), data.getData("text/plain"), data.getData("text/html"));
  };

  /** Dal menu: gli appunti si leggono qui, senza l'evento del browser. */
  const pasteRead = (plain: boolean): void => {
    if (!editable()) return;
    const typed = (entries: readonly ClipboardEntry[], type: (t: string) => boolean): Promise<Blob> | null => {
      for (const entry of entries) {
        const found = entry.types.find(type);
        if (found) return entry.getType(found);
      }
      return null;
    };
    void readClipboard()
      .then(async (entries) => {
        const text = typed(entries, (type) => type === "text/plain");
        const html = plain ? null : typed(entries, (type) => type === "text/html");
        const picture = text ? null : typed(entries, (type) => type.startsWith("image/"));
        if (ctx.signal.aborted) return;
        paste((await picture) ?? undefined, text ? await (await text).text() : "", html ? await (await html).text() : undefined);
      })
      .catch((error: unknown) => {
        console.warn("documenti: gli appunti non si leggono", error);
        notify(inputText("pasteFailed"), "guasto");
      });
  };

  const menu = ctx.bus.on("clipboard:run", ({ op }) => {
    if (op === "select-all") {
      void ctx.doc.cmd("select.all").catch((error: unknown) => console.warn("documenti: «Seleziona tutto» non è riuscito", error));
      ctx.layers.ime.focus({ preventScroll: true });
    } else if (op === "paste" || op === "paste-plain") pasteRead(op === "paste-plain");
    // Il menu offre copia e taglia solo con una scelta (`selection` dello stato del motore).
    else copy(op === "cut" && editable());
  });
  const copyEvent = (e: ClipboardEvent): void => onCopy(e, false);
  const cutEvent = (e: ClipboardEvent): void => onCopy(e, editable());
  ime.addEventListener("copy", copyEvent);
  ime.addEventListener("cut", cutEvent);
  ime.addEventListener("paste", onPaste);
  return () => {
    menu();
    ime.removeEventListener("copy", copyEvent);
    ime.removeEventListener("cut", cutEvent);
    ime.removeEventListener("paste", onPaste);
  };
}
