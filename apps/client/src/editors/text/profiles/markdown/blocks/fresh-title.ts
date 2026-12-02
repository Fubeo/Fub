// La nota appena nata col nome di serie (UX-412): il cursore va nel titolo
// della testata, col nome scelto, così ciò che si scrive per primo è il nome.
// Il nome si applica con la rinomina della testata, la stessa del titolo
// scritto a mano; Invio o Tab portano al testo, Esc lascia il nome di serie
// (`../page/header.ts`).
//
// Il segno lo mette chi crea la nota quando l'ha aperta e le ha dato il fuoco
// (`state/fresh-title.ts`), e vale una volta sola: l'editor che la mostra col
// fuoco nel testo lo raccoglie subito; se il fuoco non c'è, alla prima volta
// che il testo lo prende. Aprire una nota che c'è già non porta mai il cursore
// nel titolo.
import { ViewPlugin, type EditorView } from "@codemirror/view";
import { openLifetime } from "../../../../../ui/lifetime";
import { onFreshTitle, takeFreshTitle } from "../../../../../state/fresh-title";
import { focusTitleForNaming } from "../page/header";
import { blocksOptions } from "./handles";

const documentOf = (view: EditorView): string | undefined => view.state.facet(blocksOptions).document?.()?.documentId;

/// Porta il cursore nel titolo della nota appena nata che `view` mostra.
/// Torna `false` se la nota non è segnata, o se il titolo non si scrive.
export function claimFreshTitle(view: EditorView): boolean {
  const doc = documentOf(view);
  if (!doc || !takeFreshTitle(doc)) return false;
  const header = view.dom.querySelector(".cm-fub-page");
  return header !== null && focusTitleForNaming(header);
}

export const freshTitle = ViewPlugin.fromClass(class {
  readonly life = openLifetime();
  constructor(readonly view: EditorView) {
    // Il fuoco si ascolta su `view.dom`: arriva al testo (`contentDOM`) da
    // `view.focus()`.
    this.life.listen(view.dom, "focusin", (event: FocusEvent) => {
      if (event.target === view.contentDOM) this.claimSoon();
    });
    // La nota segnata mentre questo testo ha già il fuoco: nessun `focusin`
    // arriverà, il titolo si prende adesso.
    this.life.add(onFreshTitle((doc) => {
      if (doc === documentOf(view) && view.root.activeElement === view.contentDOM) this.claimSoon();
    }));
  }
  /// Il passaggio al titolo aspetta che CodeMirror finisca il suo `focus` (che
  /// rimette la selezione del testo), se no gliela ridà.
  claimSoon(): void {
    queueMicrotask(() => {
      if (this.life.closed || this.view.root.activeElement !== this.view.contentDOM) return;
      claimFreshTitle(this.view);
    });
  }
  destroy(): void {
    this.life.close();
  }
});
