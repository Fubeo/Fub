import { findNext, findPrevious, searchKeymap, searchPanelOpen } from "@codemirror/search";
import type { KeyBinding } from "@codemirror/view";

/// I tasti di ricerca di CodeMirror, con `Ctrl+Maiusc+G` lasciato alla shell
/// finché la barra di ricerca è chiusa: è l'accordo che apre il grafo, e qui
/// apriva la barra al suo posto. A barra aperta torna al risultato precedente,
/// accanto a `Ctrl+G`; `Maiusc+F3` lo fa sempre.
export const searchKeys: readonly KeyBinding[] = [
  ...searchKeymap.filter((binding) => binding.key !== "Mod-g"),
  { key: "Mod-g", run: findNext, scope: "editor search-panel", preventDefault: true },
  {
    key: "Mod-Shift-g",
    run: (view) => searchPanelOpen(view.state) && findPrevious(view),
    scope: "editor search-panel",
  },
];
