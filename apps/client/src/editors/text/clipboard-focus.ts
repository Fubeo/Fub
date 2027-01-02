// Un taglia o un incolla è dell'editor che ha il fuoco. Il browser manda
// l'evento alla selezione di testo della pagina, che può essere rimasta in un
// editor nascosto o di un altro riquadro mentre il fuoco è su un disegno o una
// lavagna: CodeMirror lo prenderebbe lo stesso, e scriverebbe lì.

import { Prec, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

/// Se `event` è arrivato a `view` mentre il fuoco è di qualcun altro. Un evento
/// fatto dall'app («Incolla» dal menu) è per l'editor a cui lo si manda.
function meantForAnother(view: EditorView, event: ClipboardEvent): boolean {
  if (!event.isTrusted) return false;
  const active = view.dom.ownerDocument.activeElement;
  return active !== null && active !== view.dom.ownerDocument.body && active !== view.dom.ownerDocument.documentElement
    && !view.dom.contains(active);
}

/// Ferma qui il taglia e l'incolla di un altro. L'evento sale comunque alla
/// pagina, dove lo prende chi ha il fuoco. La copia non cambia il testo, e resta.
export function clipboardNeedsFocus(): Extension {
  const stop = (event: ClipboardEvent, view: EditorView): boolean => meantForAnother(view, event);
  return Prec.highest(EditorView.domEventHandlers({ cut: stop, paste: stop }));
}
