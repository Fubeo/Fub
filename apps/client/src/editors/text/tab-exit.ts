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
import { EditorView, keymap } from "@codemirror/view";
import { t } from "../../i18n/strings";
import { concentrating } from "../../state/concentration";
import { TAB_EXIT_MS } from "../core/tab-exit";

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
export const tabExitOnEscape: Extension = Prec.lowest(
  keymap.of([
    {
      key: "Escape",
      run: (view) => {
        if (!concentrating()) armTabExit(view);
        return false;
      },
    },
  ]),
);
