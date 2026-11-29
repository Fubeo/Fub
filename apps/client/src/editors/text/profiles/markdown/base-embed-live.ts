// La Base incorporata in Scrittura (UX-513): `![[Clienti.base#Tabella]]` da
// solo in un paragrafo si vede come la Base viva, e un clic sulla sua cornice
// (la testata «Clienti.base › Tabella», il bordo, i margini) non la scambia col
// riferimento grezzo. È la regola del disegno di un diagramma (`diagram-live.ts`)
// e della scheda viva (`live-cards.ts`):
//
// - un clic dentro la Base (la tabella, la sua barra) è della Base: la resa
//   sta in `[data-ui-slot]`, che l'editor non prende (`interactiveTarget`);
// - un clic sulla cornice sceglie il blocco coi Blocchi, e scelta la Base
//   resta Base (`decide` in `livepreview.ts`); senza Blocchi il clic non fa
//   niente, e il cursore resta dov'era;
// - il riferimento si scrive con un gesto esplicito: il doppio clic sulla
//   cornice, Invio sul blocco scelto, o il cursore che entra nella riga da
//   tastiera. Mod-, Maiusc- e Alt-clic restano quelli della Scrittura.
import type { EditorState, Extension } from "@codemirror/state";
import { EditorSelection, Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { parseWikilinkInner } from "../../../../rules/syntax";
import { innermostAt } from "./blocks/model";
import { blockSelection, selectBlocks, setBlockSelection, vimOn } from "./blocks/selection";
import { modelOf } from "./blocks/transform";

/// Un paragrafo che è soltanto un `![[…]]`.
const EMBED_PARAGRAPH = /^\s*!\[\[([^\]\n]+)\]\]\s*$/;

/// Vero se il testo di un blocco è soltanto l'embed di un file `.base`
/// (`![[Clienti.base]]`, `![[Liste/Clienti.base#Tabella]]`): la Base viva.
export function isBaseEmbedSource(source: string): boolean {
  if (source.length > 2048) return false;
  const match = EMBED_PARAGRAPH.exec(source);
  if (!match) return false;
  const link = parseWikilinkInner(match[1]!);
  if (link.block !== null) return false;
  const name = link.page.slice(link.page.lastIndexOf("/") + 1);
  const point = name.lastIndexOf(".");
  return point > 0 && name.slice(point + 1).toLowerCase() === "base";
}

/// Ciò che dentro la cornice ha un gesto suo: la Base stessa, un pulsante,
/// un link della testata.
const OWN_GESTURE = ".base-surface, [data-ui-slot], button, a[href], input, select, textarea, [role=button], [role=menuitem], [contenteditable=true]";

/// Il blocco della Base incorporata sotto il clic sulla sua cornice, o `null`
/// se il clic non è lì, o è un clic che la Scrittura tiene per sé.
function pointerBase(event: MouseEvent, view: EditorView): { index: number; from: number; to: number } | null {
  if (event.button !== 0 || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return null;
  if (vimOn(view)) return null;
  const target = event.target instanceof Element ? event.target : null;
  const root = target?.closest<HTMLElement>(".cm-markdown-block");
  if (!target || !root) return null;
  // Dentro la cornice soltanto: la riga della Scrittura è `contenteditable`.
  const own = target.closest(OWN_GESTURE);
  if (own && root.contains(own)) return null;
  let at: number;
  try { at = view.posAtDOM(root); } catch { return null; }
  return baseBlockAt(view.state, at);
}

/// Il blocco che è una Base incorporata e che comincia sulla riga di `pos`.
function baseBlockAt(state: EditorState, pos: number): { index: number; from: number; to: number } | null {
  const blocks = modelOf(state);
  const line = state.doc.lineAt(Math.min(pos, state.doc.length));
  const index = innermostAt(blocks, Math.min(line.to, Math.max(line.from, pos)));
  const block = index >= 0 ? blocks[index]! : null;
  if (!block || !isBaseEmbedSource(state.doc.sliceString(block.from, block.to))) return null;
  return { index, from: block.from, to: block.to };
}

const basePointer = EditorView.domEventHandlers({
  mousedown(event, view) {
    const base = pointerBase(event, view);
    if (!base) return false;
    event.preventDefault();
    if (!view.hasFocus) view.focus();
    if (event.detail >= 2) {
      // Il gesto esplicito: il cursore alla fine del riferimento, che si scrive.
      const effects = view.state.field(blockSelection, false) ? [setBlockSelection.of(null)] : [];
      view.dispatch({ selection: EditorSelection.cursor(base.to), effects, userEvent: "select.pointer", scrollIntoView: true });
    } else if (!view.state.readOnly && view.state.field(blockSelection, false) !== undefined) {
      view.dispatch({ ...selectBlocks(view.state, modelOf(view.state), base.index, base.index), userEvent: "select.pointer" });
    }
    return true;
  },
});

/// Il clic sulla cornice della Base incorporata: sopra il clic della Live,
/// che porterebbe il cursore nel riferimento.
export const baseEmbedPointer: Extension = Prec.highest(basePointer);
