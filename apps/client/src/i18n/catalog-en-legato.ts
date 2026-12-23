// Le stringhe inglesi della catena di scorrimento legato e della pillola di ripresa
// (`piano/cornice-margine`, T14).

import type { IT_LEGATO } from "./catalog-it-legato";

export const EN_LEGATO: Record<keyof typeof IT_LEGATO, string> = {
  "legato.chain.linked": "Scrolling together · click to separate",
  "legato.chain.pane_linked": "Linked pane: follows openings of other linked panes · click to unlink",
  "legato.chain.unlinked": "Scroll panes of this file together",
  "legato.chain.linked_state": "Panes of this file scroll together",
  "legato.chain.pane_linked_state": "Linked pane",
  "legato.resume.page": "Resumed at page {n}",
  "legato.resume.spot": "Resumed where you left off",
  "legato.resume.top": "From the top",
  "legato.read.label": "{title}, {pct}% read. Switch to another open file",
  "legato.read.tip": "{pct}% read · switch to another open file",
  "legato.read.pages": "{count} pages",
  "legato.read.page_one": "1 page",
  "legato.read.switcher": "{pct}% read",
};
