// Un embed in mezzo al testo (UX-2805). Da solo nel suo paragrafo, il file
// incorporato diventa una scheda (`live-cards.ts`), un'immagine o una nota
// riportata; in una frase resta un embed, ma si vede come tale: la pastiglia
// con l'icona della specie al posto di `![[` e il nome, e non come un
// collegamento qualunque. Un clic col tasto destro sulla pastiglia di un file
// che sa diventare scheda offre «Mostra come scheda»: l'embed va in un
// paragrafo suo, con un solo passo da annullare.
//
// Restano fuori le immagini (si vedono in riga, come in Lettura) e il valore
// di una cella (T53, `cell-value.ts`).
import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { WidgetType } from "@codemirror/view";
import { icon as iconMarkup } from "../../../../ui/icons";
import { attachTooltip } from "../../../../ui/tooltip";
import { isLiveCardFile } from "./live-cards";
import { LINK_TARGET_ICON, linkTargetKind, linkTargetWords } from "./link-target";
import type { LiveDeco } from "./livepreview-model";

/// L'inizio di un link resa: per un embed l'icona della specie al posto di
/// `![[` (e del `Pagina|` di un alias), col link che parte da lì così la
/// pastiglia tiene anche l'icona; per un wikilink il segno nascosto.
export function linkOpening(embed: boolean, page: string, from: number, to: number): { readonly opening: LiveDeco; readonly markFrom: number } {
  if (!embed) return { opening: { from, to, kind: "hide" }, markFrom: to };
  return { opening: { from, to, kind: "embed-icon", data: page }, markFrom: from };
}

/// Gli smontaggi delle didascalie delle icone, per `destroy`.
const tooltips = new WeakMap<HTMLElement, () => void>();

/// L'icona della specie del file incorporato `page`, la stessa della testata
/// della sua scheda. Per il lettore di schermo è decorativa, il nome accanto
/// dice già il file; al passaggio la didascalia dice la specie con le parole
/// del menu del link («PDF incorporato», «PDF che manca»). `target` è il
/// documento a cui l'indice ha risolto il nome (`null` manca, `undefined` non
/// si sa ancora).
export class EmbedIconWidget extends WidgetType {
  constructor(readonly page: string, readonly target: string | null | undefined = undefined) { super(); }
  eq(other: EmbedIconWidget): boolean { return other.page === this.page && other.target === this.target; }
  toDOM(): HTMLElement {
    const kind = linkTargetKind(this.page, this.target);
    const el = document.createElement("span");
    el.className = "cm-fub-embed-icon";
    el.dataset.linkKind = kind;
    el.setAttribute("aria-hidden", "true");
    el.innerHTML = iconMarkup(LINK_TARGET_ICON[kind]);
    tooltips.set(el, attachTooltip(el, linkTargetWords(kind, { embed: true, missing: this.target === null }).head));
    return el;
  }
  destroy(dom: HTMLElement): void {
    tooltips.get(dom)?.();
    tooltips.delete(dom);
  }
  ignoreEvent(): boolean { return false; }
}

/// La modifica che porta l'embed `[from, to)` in un paragrafo suo, perché
/// diventi la scheda del file: righe vuote prima e dopo, quanto serve. `null`
/// se il file non diventa scheda, se l'embed è già da solo, o se non sta in un
/// paragrafo semplice del documento (in una lista, una citazione, una tabella
/// spezzarlo cambierebbe la struttura: lì lo dice la guida).
export function aloneEmbedEdit(state: EditorState, from: number, to: number, page: string): { from: number; to: number; insert: string } | null {
  if (!isLiveCardFile(page)) return null;
  // Il posto viene da un menu aperto prima: se lì non c'è più un embed, niente.
  if (to > state.doc.length || !/^!\[\[[^\]\n]+\]\]$/.test(state.doc.sliceString(from, to))) return null;
  let paragraph = syntaxTree(state).resolveInner(from, 1);
  while (paragraph.name !== "Paragraph" && paragraph.parent) paragraph = paragraph.parent;
  if (paragraph.name !== "Paragraph" || paragraph.parent?.name !== "Document" || to > paragraph.to) return null;
  const doc = state.doc;
  if (doc.sliceString(paragraph.from, from).trim() === "" && doc.sliceString(to, paragraph.to).trim() === "") return null;
  let start = from;
  let before = "";
  const line = doc.lineAt(from);
  const lead = doc.sliceString(line.from, from);
  if (lead.trim() !== "") {
    start = from - (lead.length - lead.trimEnd().length);
    before = "\n\n";
  } else if (line.from > paragraph.from) {
    // A capo dentro il paragrafo: basta una riga vuota.
    start = line.from;
    before = "\n";
  }
  let end = to;
  let after = "";
  const last = doc.lineAt(to);
  const tail = doc.sliceString(to, last.to);
  if (tail.trim() !== "") {
    end = to + (tail.length - tail.trimStart().length);
    after = "\n\n";
  } else if (last.to < paragraph.to) {
    end = last.to;
    after = "\n";
  }
  return { from: start, to: end, insert: `${before}${doc.sliceString(from, to)}${after}` };
}
