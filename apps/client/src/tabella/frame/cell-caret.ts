// Dove va il cursore aprendo una cella col doppio clic: sulla lettera sotto il
// puntatore, come in un testo qualsiasi. La cella chiusa mostra il testo reso e
// aperta quello scritto, coi segni (`**`, `[[…|…]]`): il posto si traduce.

type CaretDocument = Document & {
  caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  caretRangeFromPoint?: (x: number, y: number) => Range | null;
};

/// Il posto in `source`, il testo scritto della cella, della lettera di `cell`
/// sotto il punto; `undefined` se lì non c'è testo suo.
export function sourceOffsetAt(cell: HTMLElement, source: string, x: number, y: number): number | undefined {
  const document = cell.ownerDocument as CaretDocument;
  const position = document.caretPositionFromPoint?.(x, y);
  const legacy = position ? null : document.caretRangeFromPoint?.(x, y);
  const node = position?.offsetNode ?? legacy?.startContainer;
  if (!node || !cell.contains(node)) return undefined;
  const offset = position?.offset ?? legacy!.startOffset;
  const run = node.nodeType === Node.TEXT_NODE ? node.textContent ?? "" : "";
  return offsetInSource(source, cell.textContent ?? "", textBefore(cell, node, offset), run, run ? offset : 0);
}

function textBefore(cell: HTMLElement, node: Node, offset: number): string {
  const before = cell.ownerDocument.createRange();
  before.selectNodeContents(cell);
  before.setEnd(node, offset);
  return before.toString();
}

/// Il posto in `source` dopo le lettere `before` di `shown`, il testo reso.
/// `run` è il tratto senza segni in mezzo dove sta il punto, `offset` lettere
/// dopo il suo inizio: di solito nella sorgente c'è tale e quale, e fra più
/// tratti uguali vale quello con lo stesso posto. Se no si contano le lettere
/// una per una: la sorgente le ha nello stesso ordine, coi segni in mezzo.
export function offsetInSource(written: string, shown: string, before: string, run: string, offset: number): number | undefined {
  const source = withoutHidden(written);
  if (before.length >= shown.length) return shown && source.endsWith(shown.slice(-1)) ? source.length : lettersAfter(source, before) ?? source.length;
  if (run) {
    let nth = 0;
    for (let at = shown.indexOf(run); at >= 0 && at < before.length - offset; at = shown.indexOf(run, at + 1)) nth++;
    let at = source.indexOf(run);
    while (at >= 0 && nth-- > 0) at = source.indexOf(run, at + 1);
    if (at >= 0) return at + offset;
  }
  return lettersAfter(source, before);
}

/// `source` con le destinazioni dei link, le immagini e i tag HTML, che la resa
/// non mostra, coperti da altrettanti caratteri che non sono di nessun testo: i
/// posti restano gli stessi, e il cursore non finisce mai dove chi scrive
/// cambierebbe il link. Il codice in riga si vede com'è scritto.
function withoutHidden(source: string): string {
  return source.replace(HIDDEN, (all, code?: string, open?: string) => code ? all : (open ?? "") + "\0".repeat(all.length - (open?.length ?? 0)));
}

const HIDDEN = /(`+)(?!`)[^\n]*?[^`]\1(?!`)|!\[\[[^[\]\n]*\]\]|(\[\[)[^[\]\n|]*\|(?=[^[\]\n]*\]\])|!\[[^[\]\n]*\]\((?:[^()\n]|\([^()\n]*\))*\)|(?<!\\)\]\((?:[^()\n]|\([^()\n]*\))*\)|<\/?[a-z][a-z0-9-]*(?=[\s/>])[^<>\n]*>/gi;

function lettersAfter(source: string, letters: string): number | undefined {
  let at = 0;
  for (const letter of letters) {
    const found = source.indexOf(letter, at);
    if (found < 0) return undefined;
    at = found + letter.length;
  }
  return at;
}
