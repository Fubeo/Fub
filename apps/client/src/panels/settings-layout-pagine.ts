// Le pagine della mappa delle impostazioni (`piano/cornice-impostazioni`, T1).
// Solo dati: i tipi e le funzioni di ricerca stanno in `settings-layout.ts`.
import type { LayoutPage } from "./settings-layout";

export const SETTINGS_PAGES: readonly LayoutPage[] = [
  {
    id: "temi",
    group: "tema",
    title: "settings.page.temi.title",
    icon: "impostazioni-temi",
    lead: "settings.page.temi.lead",
    sections: [
      {
        id: "installed",
        title: "settings.section.temi.installed.title",
        hint: "settings.section.temi.installed.hint",
        lay: "bare",
        items: [{ key: "appearance.theme-id", form: "theme", live: true }],
      },
      {
        id: "layers",
        title: "settings.section.temi.layers.title",
        hint: "settings.section.temi.layers.hint",
        custom: "layers",
        items: [],
      },
      {
        id: "snippets",
        title: "settings.section.temi.snippets.title",
        hint: "settings.section.temi.snippets.hint",
        lay: "bare",
        items: [{ key: "appearance.css-snippets", form: "snippets", scene: "none" }],
      },
    ],
  },
  {
    id: "colore",
    group: "tema",
    title: "settings.page.colore.title",
    icon: "impostazioni-colore",
    lead: "settings.page.colore.lead",
    scene: "win",
    strip: true,
    sections: [
      {
        id: "light",
        items: [
          { key: "appearance.theme", form: "cards", art: "win", live: true },
          { key: "appearance.accent", form: "hue", live: true, hl: ".pw-side .pw-on, .pw-page .pw-lk, .pw-tabs .pw-on" },
          { key: "appearance.contrast", form: "cards", art: "win", live: true },
        ],
      },
      {
        id: "diagrams",
        title: "settings.section.colore.diagrams.title",
        items: [
          { key: "appearance.diagram-style", form: "cards", art: "diagram", scene: "none", w: 118 },
          { key: "appearance.content-look", form: "cards", art: "doc", scene: "none", w: 118 },
        ],
      },
    ],
  },
  {
    id: "testo",
    group: "tema",
    title: "settings.page.testo.title",
    icon: "impostazioni-testo",
    lead: "settings.page.testo.lead",
    scene: "foglio",
    strip: true,
    sections: [
      {
        id: "fonts",
        title: "settings.section.testo.fonts.title",
        items: [
          { key: "appearance.font", form: "cards", art: "tx", face: "read", live: true, w: 112 },
          { key: "appearance.font-ui", form: "cards", art: "tx", face: "ui", live: true, w: 112, hl: ".pf-ui" },
          { key: "appearance.font-mono", form: "cards", art: "tx", face: "mono", live: true, w: 112, hl: ".pf-paper pre" },
        ],
      },
      {
        id: "rhythm",
        title: "settings.section.testo.rhythm.title",
        items: [
          { key: "appearance.body", form: "step", unit: " px", live: true },
          { key: "appearance.line-height", form: "step", step: 0.05, live: true },
          { key: "appearance.measure", form: "step", unit: " caratteri", live: true, hl: ".pf-ruler" },
        ],
      },
    ],
  },
  {
    id: "spazio",
    group: "tema",
    title: "settings.page.spazio.title",
    icon: "impostazioni-spazio",
    lead: "settings.page.spazio.lead",
    scene: "win",
    strip: true,
    sections: [
      {
        id: "bars",
        items: [{ key: "appearance.bars", form: "cards", art: "win", hl: ".pw-tray, .pw-rail" }],
      },
      {
        id: "space",
        title: "settings.section.spazio.space.title",
        hint: "settings.section.spazio.space.hint",
        items: [
          { key: "appearance.density", form: "segmented", hl: ".pw-side", glyph: "dens" },
          { key: "chrome.compactness", form: "step", hl: ".pw-rail, .pw-side, .pw-insp" },
        ],
      },
      {
        id: "motion",
        title: "settings.section.spazio.motion.title",
        items: [{ key: "appearance.motion", form: "segmented", live: true, play: true }],
      },
    ],
  },
  {
    id: "editor",
    group: "scrittura",
    title: "settings.page.editor.title",
    icon: "impostazioni-editor",
    lead: "settings.page.editor.lead",
    scene: "scrittura",
    sections: [
      {
        id: "sheet",
        title: "settings.section.editor.sheet.title",
        items: [
          { key: "editor.default-mode", form: "cards", art: "tx", face: "mode" },
          { key: "editor.live-reveal", form: "cards", art: "tx", face: "reveal" },
          { key: "editor.properties", form: "cards", art: "props", hl: ".pe-props, .pe-yaml" },
        ],
      },
      {
        id: "bars",
        title: "settings.section.editor.bars.title",
        items: [
          { key: "editor.toolbar", form: "cards", art: "bar", live: true, hl: ".pe-bar" },
          { key: "editor.minibar", form: "pick", hl: ".pe-mini" },
          { key: "editor.slash", form: "switch", hl: ".pe-slash" },
          { key: "editor.slash.sections", form: "list", order: true, hl: ".pe-slash", dep: ["editor.slash", true] },
          { key: "editor.slash.hidden", form: "list", hl: ".pe-slash", dep: ["editor.slash", true] },
          { key: "editor.hints", form: "switch", live: true, hl: ".pe-hint" },
        ],
      },
      {
        id: "blocks",
        title: "settings.section.editor.blocks.title",
        items: [
          { key: "editor.blocks", form: "switch", live: true, hl: ".pe-h" },
          { key: "editor.link-click", form: "cards", art: "peek", hl: ".pe-peek, .pe-doc a" },
          { key: "editor.preview-modifier", form: "switch", hl: ".pe-card" },
          { key: "editor.rich-comment-margin", form: "switch" },
        ],
      },
    ],
  },
  {
    id: "scrivi",
    group: "scrittura",
    title: "settings.page.scrivi.title",
    icon: "impostazioni-scrivi",
    lead: "settings.page.scrivi.lead",
    scene: "scrittura",
    sections: [
      {
        id: "aids",
        title: "settings.section.scrivi.aids.title",
        lay: "togs",
        items: [
          { key: "editor.live-guide", form: "switch", hl: ".pe-ghost" },
          { key: "editor.typography", form: "switch", ex: ['"ciao" -- e...', "«ciao» — e…"] },
          { key: "editor.smart-lists", form: "switch", ex: ["- pane ↵", "- pane\n- ▏"], exOff: "- pane\n▏" },
          { key: "editor.close-brackets", form: "switch", ex: ["(", "(▏)"], exOff: "(▏" },
          { key: "editor.paste-html", form: "switch", ex: ["incolli  grassetto", "**grassetto**"], exOff: "grassetto" },
          { key: "editor.spellcheck", form: "switch", hl: ".pe-doc .pe-sp" },
        ],
      },
      {
        id: "lines",
        title: "settings.section.scrivi.lines.title",
        lay: "togs",
        items: [
          { key: "editor.line-wrap", form: "switch", hl: ".pe-long" },
          { key: "editor.strict-line-breaks", form: "switch" },
          { key: "editor.rtl", form: "switch", hl: ".pe-doc" },
          { key: "editor.typewriter", form: "switch", hl: ".pe-cur" },
          { key: "editor.cursor-blink", form: "switch", hl: ".pe-caret" },
          { key: "editor.soft-cursor", form: "switch", hl: ".pe-caret" },
          { key: "editor.tab-focus", form: "switch" },
        ],
      },
      {
        id: "source",
        title: "settings.section.scrivi.source.title",
        lay: "togs",
        items: [
          { key: "editor.line-numbers", form: "switch", src: true, hl: ".pe-src .pe-sl-n" },
          { key: "editor.indent-guides", form: "switch", src: true, hl: ".pe-src .pe-sl-ig" },
          { key: "editor.fold-gutter", form: "switch", src: true, hl: ".pe-src .pe-sl-fd" },
          { key: "editor.vim", form: "switch", src: true, hl: ".pe-vim" },
        ],
      },
      {
        id: "indent",
        items: [{ key: "editor.indent", form: "segmented", src: true, hl: ".pe-src .pe-sl-in" }],
      },
      {
        id: "math",
        title: "settings.section.scrivi.math.title",
        items: [
          { key: "editor.math.source", form: "switch", scene: "formula" },
          { key: "editor.math.help", form: "segmented", scene: "formula", dep: ["editor.math.source", true] },
          { key: "editor.math.dollar", form: "switch", scene: "formula" },
        ],
      },
      {
        id: "grid",
        title: "settings.section.scrivi.grid.title",
        items: [
          { key: "editor.grid.copy-mark", form: "segmented", scene: "griglia", stack: true },
          { key: "editor.grid.selection-speed", form: "segmented", scene: "griglia", stack: true },
        ],
      },
    ],
  },
  {
    id: "scorciatoie",
    group: "scrittura",
    title: "settings.page.scorciatoie.title",
    icon: "impostazioni-scorciatoie",
    lead: "settings.page.scorciatoie.lead",
    custom: "keys",
    sections: [],
  },
  {
    id: "file",
    group: "vault",
    title: "settings.page.file.title",
    icon: "impostazioni-file",
    lead: "settings.page.file.lead",
    scene: "vault",
    sections: [
      {
        id: "startup",
        title: "settings.section.file.startup.title",
        items: [
          { key: "files.startup", form: "cards", art: "win", scene: "win", hl: ".pw-tabs", w: 132 },
          { key: "files.startup-note", form: "text", mono: true, dep: ["files.startup", "note"], scene: "win" },
        ],
      },
      {
        id: "new",
        title: "settings.section.file.new.title",
        items: [
          { key: "files.new-note-folder", form: "text", mono: true, hl: ".pt-new" },
          { key: "files.new-note-extension", form: "text", mono: true, short: true, hl: ".pt-new" },
          { key: "files.attachment-folder", form: "text", mono: true, hl: ".pt-att" },
          { key: "files.people-folder", form: "text", mono: true, hl: ".pt-ppl" },
          { key: "files.types-folder", form: "text", mono: true, hl: ".pt-typ" },
        ],
      },
      {
        id: "links",
        title: "settings.section.file.links.title",
        items: [
          { key: "files.link-style", form: "cards", art: "tx", face: "link", hl: ".pt-link" },
          { key: "files.link-format", form: "cards", art: "tx", face: "path", hl: ".pt-link" },
        ],
      },
      {
        id: "explorer",
        title: "settings.section.file.explorer.title",
        items: [{ key: "files.trash", form: "segmented", hl: ".pt-trash" }],
      },
      {
        id: "explorer-togs",
        lay: "togs",
        items: [
          { key: "files.confirm-trash", form: "switch", hl: ".pt-trash" },
          { key: "files.auto-reveal", form: "switch", hl: ".pt-open" },
          { key: "files.show-hidden", form: "switch", hl: ".pt-dot" },
          { key: "files.legacy-folder-pages", form: "switch", hl: ".pt-idx" },
          { key: "files.tree-show-annotations", form: "switch" },
          { key: "craft.tree-thumbnails", form: "switch", hl: ".pt-thumb" },
          { key: "craft.tree-show-xmp", form: "switch", hl: ".pt-xmp" },
        ],
      },
      {
        id: "excluded",
        items: [{ key: "files.excluded-folders", form: "list", hl: ".pt-exc" }],
      },
      {
        id: "properties",
        title: "settings.section.file.properties.title",
        items: [
          { key: "properties.date-format", form: "cards", art: "tx", face: "date", scene: "data", w: 124 },
          { key: "insert.date-format", form: "text", mono: true },
          { key: "insert.hour-cycle", form: "text", mono: true, short: true },
        ],
      },
    ],
  },
  {
    id: "copie",
    group: "vault",
    title: "settings.page.copie.title",
    icon: "impostazioni-copie",
    lead: "settings.page.copie.lead",
    sections: [
      {
        id: "versions",
        title: "settings.section.copie.versions.title",
        items: [
          { key: "versioning.enabled", form: "switch" },
          { key: "versioning.interval", form: "step", unit: " minuti", dep: ["versioning.enabled", true] },
          { key: "versioning.retention", form: "step", unit: " giorni", dep: ["versioning.enabled", true] },
        ],
      },
      {
        id: "backup",
        title: "settings.section.copie.backup.title",
        items: [
          { key: "backup.keep", form: "step" },
          { key: "backup.attachments", form: "switch" },
        ],
      },
      {
        id: "sync",
        title: "settings.section.copie.sync.title",
        items: [
          { key: "sync.server_url", form: "text", mono: true },
          { key: "sync.paused", form: "switch" },
          { key: "sync.exclude", form: "list" },
        ],
      },
      {
        id: "publish",
        title: "settings.section.copie.publish.title",
        items: [
          { key: "publish.server_url", form: "text", mono: true },
          { key: "map.tile-hosts", form: "list" },
        ],
      },
    ],
  },
  {
    id: "componenti",
    group: "vault",
    title: "settings.page.componenti.title",
    icon: "impostazioni-componenti",
    lead: "settings.page.componenti.lead",
    custom: "components",
    sections: [
      {
        id: "apps",
        title: "settings.section.componenti.apps.title",
        hint: "settings.section.componenti.apps.hint",
        items: [
          { key: "craft.cli-previews", form: "segmented" },
          { key: "craft.preview-max-mib", form: "step", unit: " MiB" },
          { key: "craft.editor-paths", form: "list", mono: true },
        ],
      },
      {
        id: "comp-template",
        component: "fub.template",
        items: [
          { key: "daily.folder", form: "text", mono: true },
          { key: "daily.template", form: "text", mono: true },
          { key: "daily.format", form: "text", mono: true, short: true },
          { key: "unique.prefix-format", form: "text", mono: true, short: true },
          { key: "template.folder", form: "text", mono: true },
          { key: "template.marks", form: "text", mono: true },
        ],
      },
      {
        id: "comp-proof",
        component: "fub.proof",
        items: [
          { key: "proof.language", form: "pick" },
          { key: "proof.grammar", form: "switch" },
          { key: "proof.ignore-uppercase", form: "switch" },
          { key: "proof.ignore-numbers", form: "switch" },
          { key: "proof.words", form: "list" },
        ],
      },
      {
        id: "comp-draw",
        component: "fub.draw",
        items: [
          { key: "draw.templates", form: "text", mono: true },
          { key: "draw.suggestions", form: "switch" },
          { key: "draw.toolbar", form: "list" },
        ],
      },
      {
        id: "comp-search",
        component: "fub.search",
        items: [
          { key: "search.boost.name", form: "step", step: 0.5 },
          { key: "search.boost.heading", form: "step", step: 0.5 },
          { key: "search.boost.body", form: "step", step: 0.5 },
          { key: "search.boost.tags", form: "step", step: 0.5 },
        ],
      },
      // «Da Obsidian» del simulatore (`settings-data.js:368-374`): come Fub
      // legge i file dei plugin. Per ora c'è il tratto dei disegni di
      // Excalidraw; le altre quattro righe del simulatore (data dei compiti,
      // date di Dataview, Esc di Templater, parole delle bacheche) aspettano
      // il comportamento che regolano.
      {
        id: "obsidian",
        title: "settings.section.componenti.obsidian.title",
        hint: "settings.section.componenti.obsidian.hint",
        items: [{ key: "draw.excalidraw-stroke", form: "segmented", live: true }],
      },
      {
        id: "comp-desk",
        component: "fub.dashboard",
        items: [
          { key: "desk.tiles", form: "list", order: true },
          { key: "desk.base", form: "text", mono: true },
        ],
      },
      {
        id: "comp-tasks",
        component: "fub.tasks",
        items: [{ key: "tasks.startup_rung", form: "switch" }],
      },
      {
        id: "comp-canvas",
        component: "fub.lavagna",
        items: [
          { key: "canvas.workspace", form: "segmented" },
          { key: "canvas.grid", form: "switch" },
          { key: "canvas.snap", form: "switch" },
          { key: "canvas.snap_step", form: "pick" },
          { key: "canvas.drag_empty", form: "pick" },
          { key: "canvas.wheel", form: "pick" },
          { key: "canvas.drop_folder", form: "pick" },
          { key: "canvas.drop_folder_path", form: "text", mono: true },
          { key: "canvas.finger_moves_card", form: "switch" },
          { key: "canvas.finger_writes", form: "switch" },
          { key: "canvas.ink_mouse_remember", form: "switch" },
          { key: "canvas.parts_picker", form: "switch" },
          { key: "canvas.pen_button", form: "pick" },
          { key: "canvas.toolbar", form: "list" },
        ],
      },
    ],
  },
  {
    id: "generali",
    group: "app",
    title: "settings.page.generali.title",
    icon: "impostazioni-generali",
    lead: "settings.page.generali.lead",
    scene: "data",
    sections: [
      {
        id: "profile",
        title: "settings.section.generali.profile.title",
        items: [
          { key: "profile.name", form: "text", scene: "firma" },
          { key: "comments.author", form: "segmented", scene: "firma" },
        ],
      },
      {
        id: "locale",
        title: "settings.section.generali.locale.title",
        items: [
          { key: "locale.language", form: "pick" },
          { key: "locale.timezone", form: "text", mono: true },
          { key: "locale.first-day-of-week", form: "cards", art: "week", w: 112, hl: ".pd-cal" },
          { key: "locale.hour-cycle", form: "cards", art: "tx", face: "clock", w: 112, hl: ".pd-clock" },
        ],
      },
      {
        id: "privacy",
        title: "settings.section.generali.privacy.title",
        items: [
          { key: "history.enabled", form: "switch", scene: "none" },
          { key: "journal.retention.days", form: "step", unit: " giorni", scene: "none" },
        ],
      },
      {
        id: "viewer",
        title: "settings.section.generali.viewer.title",
        items: [
          { key: "viewer.links", form: "switch", scene: "none" },
          { key: "viewer.hosts", form: "list", scene: "none" },
        ],
      },
    ],
  },
  {
    id: "vault",
    group: "app",
    title: "settings.page.vault.title",
    icon: "impostazioni-vault",
    lead: "settings.page.vault.lead",
    sections: [{ id: "vault-main", custom: "vault", items: [] }],
  },
  {
    id: "finestra",
    group: "app",
    title: "settings.page.finestra.title",
    icon: "impostazioni-finestra",
    lead: "settings.page.finestra.lead",
    scene: "win",
    sections: [
      {
        id: "visible",
        title: "settings.section.finestra.visible.title",
        lay: "togs",
        items: [
          { key: "chrome.rail.visible", form: "switch", hl: ".pw-rail" },
          { key: "chrome.sidebar.visible", form: "switch", hl: ".pw-side" },
          { key: "chrome.inspector.visible", form: "switch", hl: ".pw-insp" },
          { key: "chrome.toolbar.visible", form: "switch", hl: ".pw-tools" },
          { key: "chrome.status.visible", form: "switch", hl: ".pw-status" },
        ],
      },
      {
        id: "tabs",
        title: "settings.section.finestra.tabs.title",
        items: [{ key: "chrome.tabs", form: "segmented", live: true }],
      },
      {
        id: "panes",
        title: "settings.section.finestra.panes.title",
        items: [
          { key: "chrome.panes.max", form: "step", live: true },
          { key: "panes.link", form: "segmented", live: true },
          { key: "files.resume", form: "segmented", live: true },
          { key: "files.resume-note", form: "switch", live: true },
          { key: "files.read-progress", form: "switch", live: true },
        ],
      },
      {
        id: "keys",
        title: "settings.section.finestra.keys.title",
        items: [{ key: "chrome.keys", form: "segmented", live: true }],
      },
      {
        id: "window",
        title: "settings.section.finestra.window.title",
        items: [
          { key: "appearance.zoom", form: "step", scale: 100, unit: "%" },
          { key: "chrome.frame", form: "cards", art: "win", hl: ".pw-sys, .pw-tabs" },
        ],
      },
    ],
  },
  {
    id: "avanzate",
    group: "app",
    title: "settings.page.avanzate.title",
    icon: "impostazioni-avanzate",
    lead: "settings.page.avanzate.lead",
    sections: [
      {
        id: "perf",
        title: "settings.section.avanzate.perf.title",
        items: [
          { key: "appearance.rendering", form: "segmented", restart: true },
          { key: "appearance.frame-rate", form: "pick" },
        ],
      },
      {
        id: "external",
        title: "settings.section.avanzate.external.title",
        items: [
          { key: "uri.allowed", form: "list" },
          { key: "live.port", form: "number", num: true },
        ],
      },
      {
        id: "diag",
        title: "settings.section.avanzate.diag.title",
        items: [
          { key: "log.level", form: "pick" },
          { key: "log.verbose", form: "list", mono: true },
          { key: "perf.probe", form: "switch" },
          { key: "log.client-errors", form: "switch" },
        ],
      },
      {
        id: "dev",
        title: "settings.section.avanzate.dev.title",
        items: [{ key: "developer.mode", form: "switch" }],
      },
      {
        id: "profiles",
        title: "settings.section.avanzate.profiles.title",
        hint: "settings.section.avanzate.profiles.hint",
        custom: "profiles",
        items: [],
      },
    ],
  },
  {
    id: "info",
    group: "app",
    title: "settings.page.info.title",
    icon: "impostazioni-info",
    custom: "about",
    sections: [],
  },
];
