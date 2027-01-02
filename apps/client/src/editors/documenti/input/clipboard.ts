// Copiare, tagliare e incollare dal campo nascosto (T24, da `dxClip` e `dxPaste` del prototipo). Il
// documento sta nel motore: copiare gli chiede il testo e il suo vestito (`edit.copy`), e gli appunti si
// scrivono subito, dentro il gesto, con promesse che il motore riempie. Incollare gli manda ciò che arriva;
// se il testo è quello copiato qui, `privateClipboard` gli dice di usare il suo vestito intero. Gli stessi
// gesti arrivano dal menu del tasto destro (`clipboard:run` sul bus), che gli appunti li legge da sé.
import { clipboardSupports, readClipboard, writeClipboardData, writeClipboardText, type ClipboardEntry } from "../../../platform/clipboard";
import { notify } from "../../../ui/notify";
import { formatBytes } from "../../media/media-types";
import type { Disposer, DxPartContext } from "../context";
import type { DocCommandOutcome } from "../engine/client";
import { isCollapsed } from "./selection";
import { inputText } from "./strings";
import { placeLost, skipped } from "../engine/client";

/** Il testo più lungo che si incolla: oltre, il motore e la memoria della pagina soffrono. */
export const PASTE_TEXT_MAX = 16 * 1024 * 1024;
/** L'immagine più grande che si incolla. */
export const PASTE_PICTURE_MAX = 96 * 1024 * 1024;

/**
 * Quanto l'incolla del menu tiene il suo posto mentre gli appunti si leggono. Oltre (il sistema chiede il
 * permesso, e nessuno risponde) la fila riparte, e ciò che arriva si incolla dove si è allora.
 */
export const PASTE_WAIT_MS = 2000;
/** Quanto «Taglia» aspetta che gli appunti prendano la copia. Oltre la fila riparte, e niente si toglie. */
export const CUT_WAIT_MS = 2000;

interface CopyResult {
  readonly text: string;
  readonly html: string | null;
}

/**
 * Ciò che si incolla: un'immagine sola, o il testo col suo vestito (`html`, se c'è). `plain`: solo testo;
 * `altriFile`: negli appunti ci sono file che non sono immagini, quindi il testo vuoto non è una nostra immagine.
 */
interface Pasted {
  readonly picture?: Blob | undefined;
  readonly text: string;
  readonly html?: string | undefined;
  readonly plain?: boolean | undefined;
  readonly altriFile?: boolean | undefined;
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

/** Il testo dell'ultima copia fatta qui, uno per documento: se torna uguale, il motore incolla dal suo. */
const lastCopies = new WeakMap<object, string>();

export function mountClipboard(ctx: DxPartContext, edited: () => void): Disposer {
  const ime = ctx.layers.ime;
  const shared = ctx.doc.shared;
  /** La copia che non è ancora arrivata negli appunti: un incolla dato adesso prende lei; `null` se non c'era niente di scelto. */
  let copying: Promise<CopyResult | null> | null = null;
  const editable = (): boolean => {
    const s = ctx.state.get();
    return !s.readonly && s.mode !== "lettura";
  };

  /** Scrive la scelta negli appunti; con `cut` il motore poi la toglie, solo se gli appunti l'hanno presa. */
  const copy = (cut: boolean): void => {
    // Al turno senza niente di scelto non si copia e l'ultima copia resta com'era; altrimenti si azzera qui
    // e si riscrive alla risposta: la fila dei comandi tiene l'ordine fra copie e incolla.
    const decide = (): null | undefined => {
      if (isCollapsed(ctx.pane.selection())) return null;
      lastCopies.delete(shared);
      return undefined;
    };
    // Gli appunti possono rifiutare con un errore loro: il perché lo dice il motore.
    let said = false;
    const reply = ctx.doc.cmd("edit.copy", undefined, { decide }).then(
      (outcome) => {
        const r = copyResult(outcome.result);
        lastCopies.set(shared, r.text);
        return r;
      },
      (error: unknown) => {
        const isSkipped = skipped(error);
        if (!isSkipped) lastCopies.delete(shared);
        said = placeLost(error) !== null || isSkipped;
        throw error;
      },
    );
    const mine = reply.catch(() => null);
    copying = mine;
    const written = (): void => {
      if (copying === mine) copying = null;
    };
    const failed = (error: unknown): void => {
      if (said) return;
      said = true;
      console.warn(cut ? "documenti: il taglio non è riuscito" : "documenti: la copia non è riuscita", error);
      notify(inputText(cut ? "cutFailed" : "copyFailed"), "guasto");
    };
    /** Con `cut`: prende subito il posto dopo la copia, prima di ciò che si batte intanto, e aspetta gli appunti. */
    const removeWhen = (taken: Promise<void>): void => {
      let clock: ReturnType<typeof setTimeout> | undefined;
      const late = reply.then(() => new Promise<never>((_, reject) => {
        clock = setTimeout(() => reject(new Error("the clipboard does not answer")), CUT_WAIT_MS);
      }));
      const ready = Promise.race([taken, late]).then(() => true, (error: unknown) => (failed(error), false)).finally(() => clearTimeout(clock));
      void ctx.doc.cmd("edit.cut", undefined, { decide: async () => ((await ready) ? undefined : null) }).then(edited, (error: unknown) => {
        if (!skipped(error) && !placeLost(error)) failed(error);
      });
    };
    // Gli appunti si scrivono dentro il gesto (alcuni motori lo negano dopo): con i tipi che il motore
    // riempie quando risponde.
    let taken: Promise<void>;
    if (clipboardSupports("text/html")) {
      const blob = (pick: (r: CopyResult) => string, type: string): Promise<Blob> => {
        const made = reply.then((r) => new Blob([pick(r)], { type }));
        // Fallito il primo tipo, gli appunti possono non guardare il secondo.
        made.catch(() => {});
        return made;
      };
      taken = writeClipboardData({
        "text/plain": blob((r) => r.text, "text/plain"),
        "text/html": blob((r) => r.html ?? plainHtml(r.text), "text/html"),
      });
    } else taken = reply.then((r) => writeClipboardText(r.text));
    if (cut) removeWhen(taken);
    taken.catch(failed).finally(written);
  };

  const pasteFailed = (error: unknown): void => {
    if (skipped(error)) return;
    console.warn("documenti: l'incolla non è riuscito", error);
    if (!placeLost(error)) notify(inputText("pasteFailed"), "guasto");
  };
  /** Il comando che incolla ciò che è arrivato, coi suoi parametri; `null` se non c'è niente o è troppo. */
  const pasting = ({ picture, text: raw, html: given, plain, altriFile }: Pasted): { readonly command: "insert.picture" | "edit.paste"; readonly params: () => unknown } | null => {
    const text = raw.replace(/\r\n?/g, "\n");
    if (!plain && picture && !text) {
      if (picture.size > PASTE_PICTURE_MAX) {
        notify(inputText("pictureTooBig", { size: formatBytes(picture.size), max: formatBytes(PASTE_PICTURE_MAX) }), "guasto");
        return null;
      }
      const data = dataOf(picture);
      data.catch(() => {});
      return { command: "insert.picture", params: async () => ({ data: await data }) };
    }
    // Un'immagine copiata da sola non ha testo: se non è «solo testo» e non ci sono altri file, il motore incolla la sua copia intera.
    if (!text) return !plain && !altriFile && lastCopies.get(shared) === "" ? { command: "edit.paste", params: () => ({ privateClipboard: true }) } : null;
    if (text.length > PASTE_TEXT_MAX) {
      notify(inputText("pasteTooBig", { size: formatBytes(text.length), max: formatBytes(PASTE_TEXT_MAX) }), "guasto");
      return null;
    }
    let html = plain ? undefined : given || undefined;
    if (html !== undefined && html.length > PASTE_TEXT_MAX) {
      notify(inputText("pastePlain", { size: formatBytes(html.length) }));
      html = undefined;
    }
    const params = { text, ...(html === undefined ? {} : { html }), privateClipboard: !plain && text === lastCopies.get(shared) };
    return { command: "edit.paste", params: () => params };
  };
  const paste = (pasted: Pasted): void => {
    if (!editable()) return;
    const made = pasting(pasted);
    if (!made) return;
    // Un'immagine tiene il suo posto mentre si legge: va dove si è incollata, non dove si è arrivati dopo.
    const sent = made.command === "edit.paste" ? ctx.doc.cmd(made.command, made.params()) : ctx.doc.cmd(made.command, undefined, { decide: made.params });
    void sent.then(edited, pasteFailed);
  };
  /**
   * Come `paste`, di ciò che si sta ancora leggendo: prende subito il suo posto nella fila. Se è un'immagine o
   * del testo si sa solo alla fine, e i posti sono due: parte quello giusto. `limited`: al più `PASTE_WAIT_MS`.
   */
  const pasteLater = (coming: Promise<Pasted | null>, limited: boolean): void => {
    if (!editable()) return;
    let late = false;
    let clock: ReturnType<typeof setTimeout> | undefined;
    const waited = new Promise<null>((resolve) => {
      if (limited) clock = setTimeout(() => {
        late = true;
        resolve(null);
      }, PASTE_WAIT_MS);
    });
    const made = Promise.race([coming, waited]).then((pasted) => pasted && pasting(pasted)).finally(() => clearTimeout(clock));
    const sent = (["edit.paste", "insert.picture"] as const).map((command): Promise<DocCommandOutcome> =>
      ctx.doc.cmd(command, undefined, {
        async decide() {
          const ready = await made.catch(() => null);
          return ready?.command === command ? ready.params() : null;
        },
      }));
    for (const one of sent) one.then(edited, pasteFailed);
    coming.then(
      (pasted) => {
        if (late && pasted && !ctx.signal.aborted) paste(pasted);
      },
      pasteFailed,
    );
  };
  /** La copia in volo al posto degli appunti, che hanno ancora ciò che c'era prima; `null` se non ce n'è una. */
  const justCopied = (plain: boolean, before: () => Pasted | Promise<Pasted | null>): Promise<Pasted | null> | null =>
    copying && copying.then((r) => (r ? { text: r.text, ...(plain ? { plain: true } : { html: r.html ?? plainHtml(r.text) }) } : before()));

  const onCopy = (e: ClipboardEvent, cut: boolean): void => {
    if (isCollapsed(ctx.pane.selection()) && !ctx.doc.busy()) return;
    e.preventDefault();
    copy(cut);
  };
  const onPaste = (e: ClipboardEvent): void => {
    e.preventDefault();
    const data = e.clipboardData;
    if (!data) return;
    const files = Array.from(data.files);
    const picture = files.find((f) => f.type.startsWith("image/"));
    const read: Pasted = {
      picture,
      text: data.getData("text/plain"),
      html: data.getData("text/html"),
      ...(files.length > 0 && !picture ? { altriFile: true } : {}),
    };
    const own = justCopied(false, () => read);
    if (own) pasteLater(own, false);
    else paste(read);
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
    // Subito, dentro il gesto: dopo, alcuni sistemi lo negano.
    const reading = readClipboard().then(async (entries): Promise<Pasted> => {
      const textBlob = typed(entries, (type) => type === "text/plain");
      const text = textBlob ? await (await textBlob).text() : "";
      const pictureBlob = !text && !plain ? await typed(entries, (type) => type.startsWith("image/")) : null;
      const htmlBlob = plain ? null : typed(entries, (type) => type === "text/html");
      return { picture: pictureBlob ?? undefined, text, html: htmlBlob ? await (await htmlBlob).text() : undefined, ...(plain ? { plain: true } : {}) };
    });
    reading.catch(() => {});
    pasteLater(justCopied(plain, () => reading) ?? reading, true);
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
