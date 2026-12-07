// English catalog for the history tree and in-page version preview (T6).
import type { IT_CRONOLOGIA } from "./catalog-it-cronologia";

export const EN_CRONOLOGIA: Record<keyof typeof IT_CRONOLOGIA, string> = {
  "history.versionOf": "Version from {when}",
  "history.currentSuffix": ", current",
  "history.youAreHere": "you are here",
  "history.today": "today",
  "history.yesterday": "yesterday",
  "history.foldedRange": "{n} versions · {from} – {to}",
  "history.sinceThen": "since then +{add} −{del} words",
  "history.sinceThenAdded": "since then +{add} words",
  "history.sinceThenRemoved": "since then −{del} words",
  "history.nothingChanged": "nothing changed",
  "history.wordsReadOnly": "{n} words · read-only",
  "history.compareNow": "Compare with current",
  "history.restore": "Restore",
  "history.restoreVersionOf": "Restore version from {when}",
  "history.closePreview": "Close preview",
  "history.close": "Close",
  "history.restoredToast": "Restored version from {when}. What came after stays in its branch.",
  "history.undo": "Undo",
  "history.firstBranchToast": "You resumed from an earlier version: what came after stays in its own branch in History.",
  "history.show": "Show",
  "history.cannotShow": "This version cannot be shown here",
  "history.copyText": "Copy text",
};
