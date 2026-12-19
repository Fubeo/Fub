// Copiare, tagliare e incollare dal campo nascosto (T24, da `dxClip` e `dxPaste` del prototipo). Il
// documento sta nel motore: copiare gli chiede il testo e il suo vestito (`edit.copy`), e gli appunti si
// scrivono subito, dentro il gesto, con promesse che il motore riempie. Incollare gli manda ciò che arriva;
// se il testo è quello copiato qui, `privateClipboard` gli dice di usare il suo vestito intero.
import { clipboardSupports, writeClipboardData, writeClipboardText } from "../../../platform/clipboard";
import { notify } from "../../../ui/notify";
import { formatBytes } from "../../media/media-types";
import type { Disposer, DxPartContext } from "../context";
import { isCollapsed } from "./selection";
import { inputText } from "./strings";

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
function dataOf(file: Blob): Promise<string> {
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

  const copy = (e: ClipboardEvent, cut: boolean): void => {
    if (isCollapsed(ctx.pane.selection())) return;
    e.preventDefault();
    const reply = ctx.doc.cmd(cut ? "edit.cut" : "edit.copy").then((outcome) => {
      if (cut) edited();
      const r = copyResult(outcome.result);
      lastCopied = r.text;
      return r;
    });
    const failed = (error: unknown): void => {
      console.warn("documenti: la copia non è riuscita", error);
      notify(inputText("copyFailed"), "guasto");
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

  const paste = (e: ClipboardEvent): void => {
    e.preventDefault();
    if (!editable()) return;
    const data = e.clipboardData;
    if (!data) return;
    const picture = Array.from(data.files).find((f) => f.type.startsWith("image/"));
    const text = data.getData("text/plain").replace(/\r\n?/g, "\n");
    const failed = (error: unknown): void => {
      console.warn("documenti: l'incolla non è riuscito", error);
      notify(inputText("pasteFailed"), "guasto");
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
    let html: string | undefined = data.getData("text/html") || undefined;
    if (html !== undefined && html.length > PASTE_TEXT_MAX) {
      notify(inputText("pastePlain", { size: formatBytes(html.length) }));
      html = undefined;
    }
    const params = html === undefined ? { text, privateClipboard: text === lastCopied } : { text, html, privateClipboard: text === lastCopied };
    void ctx.doc.cmd("edit.paste", params).then(edited, failed);
  };

  const onCopy = (e: ClipboardEvent): void => copy(e, false);
  const onCut = (e: ClipboardEvent): void => copy(e, editable());
  ime.addEventListener("copy", onCopy);
  ime.addEventListener("cut", onCut);
  ime.addEventListener("paste", paste);
  return () => {
    ime.removeEventListener("copy", onCopy);
    ime.removeEventListener("cut", onCut);
    ime.removeEventListener("paste", paste);
  };
}
