// L'inglese della parte `catalog-it-finestra.ts`: le stesse chiavi, nello
// stesso ordine (`piano/cornice-finestra`, una sezione per compito T1–T19).
// `catalog-en.ts` monta le parti in `EN`. L'import è di soli tipi.

import type { IT_FINESTRA } from "./catalog-it-finestra";

export const EN_FINESTRA: Record<keyof typeof IT_FINESTRA, string> = {
  // T1 · Token e misure
  // fine T1

  // T2 · Dividere il pannello dei documenti
  // fine T2

  // T3 · Impostazioni della cornice
  // fine T3

  // T4 · Pezzi comuni della cornice
  // fine T4

  // T5 · Lanciatore su tutta la finestra
  "finestra.launcher.mode.settings": "Settings",
  "finestra.launcher.placeholder.settings": "Search a setting…",
  "finestra.launcher.group.settings": "Settings",
  "finestra.launcher.settings.none": "No setting matching “{query}”.",
  "finestra.launcher.settings.empty": "No settings available.",
  "finestra.launcher.setting.on": "On",
  "finestra.launcher.setting.off": "Off",
  "finestra.launcher.setting.locked": "Locked by policy",
  "finestra.launcher.setting.now": "now: {value}",
  "finestra.launcher.setting.where": "Settings › {group}",
  "finestra.launcher.hint.setting_open": "opens in Settings",
  "finestra.launcher.hint.setting_toggle": "toggles here",
  "finestra.launcher.preview.setting_toggle": "{key} toggles immediately",
  // fine T5

  // T6 · Pannelli divisori e scorrimento
  "finestra.panes.max_reached": "At most {max} panes: change it in Settings",
  // fine T6

  // T7 · Barra in alto e menu di Fub
  "finestra.brand.search": "Search or run…",
  "finestra.brand.help": "Help and shortcuts",
  "finestra.brand.new_drawing": "New drawing",
  "finestra.brand.graph": "Open graph",
  // fine T7

  // T8 · Cassetto albero e velo
  "finestra.tree.open_hidden": "Open, not in view",
  "finestra.tree.open_visible": "Open: currently in view",
  // fine T8

  // T9 · Testata del riquadro
  "finestra.head.switch_tip": "Switch to another open file",
  "finestra.head.switch_label": "{name}. Switch to another open file",
  "finestra.head.tabs_label": "Open files in this pane",
  "finestra.head.count_label": "{count} open files in this pane",
  "finestra.head.split": "Split right",
  "finestra.head.split_tip": "Split right · with Shift: down",
  "finestra.head.menu": "Pane and page",
  "finestra.head.close_pane": "Close pane",
  "finestra.head.close_file": "Close file",
  // fine T9

  // T10 · Pillole e linguette
  "finestra.pills.show": "{count} open files in this pane: show them",
  "finestra.pills.hide": "Hide pills",
  // fine T10

  // T11 · Riga di stato del riquadro
  "finestra.status.label": "Focused pane status",
  "finestra.status.crumbs": "Path",
  "finestra.status.reveal_folder": "Show “{name}” in tree",
  "finestra.status.reveal_note": "Show in tree",
  "finestra.status.save_tip": "Saves automatically",
  "finestra.status.saved": "Saved",
  "finestra.status.saving": "Saving…",
  "finestra.status.failed": "Not saved",
  "finestra.status.focus_exit": "Exit focus mode",
  "finestra.status.page_menu": "Page",
  // fine T11

  // T12 · Binario
  "finestra.rail.more": "More views",
  // fine T12

  // T13 · Campanella e avvisi
  "finestra.bell.running": "In progress",
  "finestra.bell.watcher_off": "The folder is no longer watched: external changes won't arrive automatically.",
  // fine T13

  // T14 · Levitazione
  // fine T14

  // T15 · Posa dei riquadri e Apri accanto
  "finestra.drag.swap": "Swap the two panes",
  "finestra.drag.move_left": "Move left",
  "finestra.drag.move_right": "Move right",
  "finestra.drag.move_top": "Move up",
  "finestra.drag.move_bottom": "Move down",
  "finestra.drag.move_left_span": "Move left, full height",
  "finestra.drag.move_right_span": "Move right, full height",
  "finestra.drag.move_top_span": "Move up, full width",
  "finestra.drag.move_bottom_span": "Move down, full width",
  // fine T15

  // T16 · Commutatore dei file aperti
  "finestra.switcher.title": "Open files",
  "finestra.switcher.placeholder": "Filter open files",
  "finestra.switcher.list_label": "Open files, most recent first",
  "finestra.switcher.empty": "No open files.",
  "finestra.switcher.none": "No open file matches “{query}”.",
  "finestra.switcher.vault": "Vault",
  "finestra.switcher.words": "{count} words",
  "finestra.switcher.other_pane": "visible in another pane",
  "finestra.switcher.view_note": "This is a view, not a file: there is only one per window.",
  "finestra.switcher.count_one": "1 open",
  "finestra.switcher.count_many": "{count} open",
  "finestra.switcher.count_filtered": "{shown} of {total}",
  "finestra.switcher.foot_open": "open",
  "finestra.switcher.foot_aside": "open beside",
  "finestra.switcher.foot_next": "next",
  "finestra.switcher.foot_close": "close",
  // fine T16

  // T17 · Workspace nel lanciatore
  "finestra.launcher.mode.workspaces": "Workspaces",
  "finestra.launcher.placeholder.workspaces": "Search or save a workspace…",
  "finestra.launcher.group.workspaces": "Workspaces",
  "finestra.workspaces.save_current": "Save current layout",
  "finestra.workspaces.current": "current",
  "finestra.workspaces.loaded": "Workspace “{name}” loaded.",
  "finestra.workspaces.loaded_missing": "Workspace “{name}” loaded ({count} missing files).",
  "finestra.workspaces.undo": "Undo",
  "finestra.workspaces.hint_load": "load workspace",
  "finestra.workspaces.hint_save": "save current layout",
  // fine T17

  // T18 · Chiusura e verifica
  // fine T18

  // T19 · Linguetta della shell
  "finestra.shell_tab.missing": "This page is no longer available",
  // fine T19
};
