// L'uscita da tastiera dal testo di una nota (UX-205): la regola è in
// `../core/tab-exit.ts`; qui la parte di CodeMirror.
//
// CodeMirror ha già il modo «Tab sposta il fuoco» (`setTabFocusMode`): finché
// è acceso, il suo ascoltatore lascia passare Tab e Maiusc+Tab prima di ogni
// tasto, e il browser sposta il fuoco. Da solo lo accende un Esc che nessun
// tasto ha preso; ma nel testo di una nota Esc è quasi sempre preso (seleziona
// il blocco del cursore), e l'uscita non arrivava mai. Lo accende quindi chi
// prende Esc nel testo, con `armTabExit`, e lo dice al lettore di schermo.
import { Facet, Prec, type Extension } from "@codemirror/state";
import { EditorView, ViewPlugin, keymap } from "@codemirror/view";
import { t } from "../../i18n/strings";
import { concentrating } from "../../state/concentration";
import { composingKey } from "../../kit/ime";
import { focusableElements } from "../../ui/a11y";
import { TAB_EXIT_MS } from "../core/tab-exit";
import { isTab } from "../../kit/sign-key";

/// L'impostazione `editor.tab-focus` vista dalla superficie: accesa, Tab e
/// Maiusc+Tab spostano sempre il fuoco, ed Esc non ha niente da concedere.
export const tabMovesFocus = Facet.define<boolean, boolean>({ combine: (values) => values.some(Boolean) });

/// Con Vim acceso Esc è di Vim, che lo dà a ogni cambio di modo, e Tab è il
/// suo Ctrl-I: Esc non concede l'uscita (resta F6, o l'impostazione).
export const vimOwnsEscape = Facet.define<boolean, boolean>({ combine: (values) => values.some(Boolean) });

/// Esc nel testo: per due secondi Tab e Maiusc+Tab escono dal testo invece di
/// rientrare, e il lettore di schermo lo dice. Qualunque altro tasto lo spegne
/// (CodeMirror, `InputState.keydown`).
export function armTabExit(view: EditorView): void {
  if (view.state.facet(tabMovesFocus) || view.state.facet(vimOwnsEscape)) return;
  view.setTabFocusMode(TAB_EXIT_MS);
  sayTabExit(view);
}

/// La frase va nella regione viva di CodeMirror (`.cm-announced`) come una
/// riga in più, non con `EditorView.announce`: una transazione nuova
/// svuoterebbe ciò che lo stesso Esc ha appena detto («Blocco selezionato»).
/// La riga di un Esc prima si toglie, così ogni Esc la dice di nuovo e le
/// righe non si accumulano; il prossimo annuncio di CodeMirror le toglie tutte.
function sayTabExit(view: EditorView): void {
  const live = view.dom.querySelector(":scope > .cm-announced");
  if (!live) return;
  live.querySelector(":scope > .cm-fub-tab-exit")?.remove();
  const line = document.createElement("div");
  line.className = "cm-fub-tab-exit";
  line.textContent = t("editor.tab_exit");
  live.append(line);
}

/// Un Esc che nessun altro ha preso nel testo (un profilo senza la selezione
/// dei blocchi, la Sorgente) concede l'uscita lo stesso, e lo dice; il tasto
/// resta libero per chi ospita l'editor. In concentrazione Esc è della shell,
/// che ne esce: niente da dire.
/// Con lui va `leaveText`, che dice dove va il fuoco quando il Tab esce.
export const tabExitOnEscape: Extension = [
  Prec.lowest(
    keymap.of([
      {
        key: "Escape",
        run: (view) => {
          if (!concentrating()) armTabExit(view);
          return false;
        },
      },
    ]),
  ),
  ViewPlugin.define((view) => {
    const onKey = (event: KeyboardEvent) => leaveText(view, event);
    view.dom.addEventListener("keydown", onKey);
    return { destroy: () => view.dom.removeEventListener("keydown", onKey) };
  }),
];

/// Ciò che dentro l'editor viene prima del testo: la testata della pagina
/// (`profiles/markdown/blocks/page.ts`), con l'icona, gli strumenti, il
/// titolo e le proprietà. Sta dentro il contenuto di CodeMirror, ma per chi
/// usa il Tab è la parte prima del testo.
export const textLeadIn = Facet.define<(view: EditorView) => HTMLElement | null>();

/// Dove va il fuoco quando Tab (o Maiusc+Tab) esce dal testo.
///
/// Lasciato al browser, il Tab che esce va al primo controllo *dentro* il
/// contenuto, perché la testata è un widget di CodeMirror: in avanti finiva su
/// «Aggiungi un'icona», sopra il titolo, e all'indietro saltava la testata.
/// Qui l'ordine è quello che si vede: Tab va al primo controllo dopo l'editor
/// (la regione dopo della finestra), Maiusc+Tab all'ultimo controllo della
/// testata, e da lì all'indietro il titolo e gli strumenti.
///
/// Gira dopo l'ascoltatore di CodeMirror, sul contenitore: un Tab che il testo
/// ha preso (il rientro) è già `defaultPrevented`, e qui non si tocca.
function leaveText(view: EditorView, event: KeyboardEvent): void {
  if (!isTab(event) || event.defaultPrevented || event.target !== view.contentDOM) return;
  if (event.ctrlKey || event.altKey || event.metaKey || composingKey(event)) return;
  const target = event.shiftKey ? beforeText(view) : afterEditor(view);
  if (!target) return;
  event.preventDefault();
  target.focus();
}

/// I controlli che il Tab raggiunge in `root`: non quelli di una parte inerte
/// (un cassetto chiuso, il fondo sotto una finestra).
function tabbable(root: HTMLElement): HTMLElement[] {
  return focusableElements(root).filter((element) => !element.closest("[inert]"));
}

/// L'ultimo controllo prima del testo: della testata, se ne ha. Senza, il
/// browser fa già la cosa giusta (il controllo prima dell'editor).
function beforeText(view: EditorView): HTMLElement | null {
  for (const lead of view.state.facet(textLeadIn)) {
    const root = lead(view);
    if (!root || !view.dom.contains(root)) continue;
    const stops = tabbable(root);
    if (stops.length > 0) return stops[stops.length - 1]!;
  }
  return null;
}

/// Il primo controllo dopo l'editor nel documento; dopo l'ultimo si riparte
/// dal primo della finestra, come fa il browser, ma mai dentro l'editor.
function afterEditor(view: EditorView): HTMLElement | null {
  const outside = tabbable(view.dom.ownerDocument.body).filter((element) => !view.dom.contains(element));
  const after = outside.find((element) => (view.dom.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
  return after ?? outside[0] ?? null;
}
