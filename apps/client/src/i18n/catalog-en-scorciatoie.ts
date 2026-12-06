// Le stringhe inglesi della pagina Scorciatoie e di Salta (`piano/cornice-impostazioni`, T5/T10).

import type { IT_SCORCIATOIE } from "./catalog-it-scorciatoie";

export const EN_SCORCIATOIE: Record<keyof typeof IT_SCORCIATOIE, string> = {
  "commands.jump.title": "Jump to what you see",
  "commands.jump.description": "Show a letter on every visible control in the window to reach it from the keyboard.",
  "jump.empty": "Nothing to jump to here.",
  "jump.hint.type": "Type the letter to jump",
  "jump.hint.close": "close",
  "settings.shortcuts.fixed.title": "Fixed keys",
  "settings.shortcuts.fixed.hint": "Built-in application shortcuts that cannot be changed.",
  "settings.shortcuts.fixed.open_link": "Open the link under the cursor",
  "settings.shortcuts.fixed.rename_tree": "Rename in the file tree",
  "settings.shortcuts.fixed.delete_tree": "Delete in the file tree",
  "settings.shortcuts.fixed.escape": "Close open menus, dialogs, and modes",
};
