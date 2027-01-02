// I tasti e le intenzioni del campo nascosto tradotti in comandi del motore (T24, da `dxImeWire` e `dxNav`
// del prototipo). Funzioni pure: un tasto dà al più un'azione, e le prove le controllano una per una.

import { isTab } from "../../../kit/sign-key";

/** Ciò che serve di un tasto premuto: `KeyboardEvent` lo è, e le prove ne danno uno finto. */
export interface KeyLike {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  /** Il tasto fisico: serve dove Opzione cambia la lettera (macOS). */
  readonly code?: string;
}

export type InputAction =
  /** Un comando del motore; `edit` se cambia il documento (spento in sola lettura e in Lettura). */
  | {
      readonly kind: "cmd";
      readonly command: string;
      readonly params?: Readonly<Record<string, unknown>>;
      readonly edit: boolean;
      /** Parte solo se dà vero, al suo posto nella fila (`DxCommandExtra.onlyIf`). */
      readonly onlyIf?: Promise<boolean>;
    }
  | { readonly kind: "undo"; readonly step: -1 | 1 }
  /** Un commento sul testo scelto (Ctrl Alt M). */
  | { readonly kind: "comment" }
  /** In Lettura non c'è cursore: le frecce e lo spazio fanno scorrere (di `by` px, o fino in cima/in fondo). */
  | { readonly kind: "scroll"; readonly by?: number; readonly to?: "start" | "end" };

const cmd = (command: string, edit: boolean, params?: Readonly<Record<string, unknown>>): InputAction =>
  params ? { kind: "cmd", command, params, edit } : { kind: "cmd", command, edit };

/** Le frecce e i loro compagni: col Ctrl saltano a parole, paragrafi, inizio e fine. */
const NAV: Readonly<Record<string, readonly [string, string]>> = {
  ArrowLeft: ["caret.left", "caret.wordLeft"],
  ArrowRight: ["caret.right", "caret.wordRight"],
  ArrowUp: ["caret.up", "caret.paraUp"],
  ArrowDown: ["caret.down", "caret.paraDown"],
  Home: ["caret.home", "caret.docStart"],
  End: ["caret.end", "caret.docEnd"],
  PageUp: ["caret.pageUp", "caret.pageUp"],
  PageDown: ["caret.pageDown", "caret.pageDown"],
};

/**
 * Il tasto, nel modo `reading` (Lettura) o no, con `page` px di una pagina
 * di scorrimento. `null`: il tasto non è del testo (lo prendono altri, o il
 * browser).
 */
export function keyAction(e: KeyLike, reading: boolean, page: number): InputAction | null {
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key;
  const kl = k.toLowerCase();
  if (mod && !e.altKey && (kl === "z" || kl === "y")) return { kind: "undo", step: kl === "y" || e.shiftKey ? 1 : -1 };
  if (mod && !e.altKey && !e.shiftKey && kl === "a") return cmd("select.all", false);
  if (reading) {
    const by: Readonly<Record<string, number>> = { ArrowDown: 48, ArrowUp: -48, PageDown: page, PageUp: -page, " ": e.shiftKey ? -page : page };
    if (by[k] !== undefined && !mod && !e.altKey) return { kind: "scroll", by: by[k] };
    if ((k === "Home" || k === "End") && !e.altKey) return { kind: "scroll", to: k === "Home" ? "start" : "end" };
    return null;
  }
  // Il tasto si guarda per lettera: dove AltGr+M scrive un segno («µ») quel segno resta del testo.
  if (mod && e.altKey && !e.shiftKey && (kl === "m" || (e.metaKey && e.code === "KeyM"))) return { kind: "comment" };
  if (e.altKey) return null;
  const nav = NAV[k];
  if (nav) return cmd(mod ? nav[1] : nav[0], false, { extend: e.shiftKey });
  if (mod) {
    if (k === "Backspace") return cmd("text.deleteWordBack", true);
    if (k === "Delete") return cmd("text.deleteWordForward", true);
    return null;
  }
  if (k === "Enter") return cmd(e.shiftKey ? "text.lineBreak" : "text.newParagraph", true);
  if (isTab(e)) return cmd(e.shiftKey ? "text.backTab" : "text.tab", true);
  if (k === "Backspace") return cmd("text.backspace", true);
  if (k === "Delete") return cmd("text.delete", true);
  return null;
}

/**
 * L'intenzione di un `beforeinput`: lettere, dettatura, tastiere a schermo.
 * `undefined`: l'evento va lasciato al browser (la composizione dell'IME,
 * che si mostra in `.dx-pre` e si scrive alla fine); `null`: si ferma e non
 * fa niente (l'incolla arriva dall'evento `paste`).
 */
export function inputAction(inputType: string, data: string | null): InputAction | null | undefined {
  if (inputType === "insertCompositionText") return undefined;
  if (inputType === "insertText" || inputType === "insertReplacementText" || inputType === "insertFromDrop") {
    const text = (data ?? "").replace(/\r\n?/g, "\n");
    return text ? cmd("text.insert", true, { text }) : null;
  }
  if (inputType === "insertParagraph") return cmd("text.newParagraph", true);
  if (inputType === "insertLineBreak") return cmd("text.lineBreak", true);
  if (inputType === "historyUndo") return { kind: "undo", step: -1 };
  if (inputType === "historyRedo") return { kind: "undo", step: 1 };
  if (inputType.startsWith("delete")) {
    const back = inputType.includes("Backward");
    if (inputType.includes("Word")) return cmd(back ? "text.deleteWordBack" : "text.deleteWordForward", true);
    return cmd(back ? "text.backspace" : "text.delete", true);
  }
  return null;
}
