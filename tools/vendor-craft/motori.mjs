// I motori Craft vendorizzati: per ognuno, il repository dell'upstream e i
// percorsi che vengono da lì. Il resto della cartella `vendor/<motore>/`
// (`UPSTREAM.md`, `upstream.lock`, `patches/`, `Cargo.toml` e `Cargo.lock`)
// è di Fub.
//
// La cartella è `vendor/<motore>/`, i crate si chiamano `<motore>-<crate>` sia
// nel `Cargo.toml` di Fub sia in quello della cartella.
//
// `mirror` è la copia di Fub dell'upstream (`Fubeo/<motore>`): `update` lo
// scrive nel primo `upstream.lock`, e `verify-upstream` prova la revisione anche
// lì. Deve dire ciò che il lock dice già (`vendor.mjs self-test`).
//
// `gate` sono le prove di `vendor.mjs <motore> gate` dopo un aggiornamento:
// [etichetta, comando, argomenti…], eseguite dalla radice del repository.
//
// `osservati` sono file dell'upstream che Fub, li copi o no, rispecchia a mano
// nella shell: [percorso, che cosa li rispecchia]. `report` dice quando
// cambiano, perché chi aggiorna li rilegga.

export const MOTORI = {
  wordcraft: {
    nome: "WordCraft",
    repository: "https://github.com/storytold/wordcraft",
    mirror: "https://github.com/Fubeo/wordcraft",
    gestiti: [
      "crates/geom",
      "crates/doc",
      "crates/docx",
      "crates/docbin",
      "crates/formats",
      // Il motore del client (T7 di `cornice-office`): `engine`, `layout` e
      // `fonts`, con i caratteri inclusi che `fonts` incorpora (feature
      // `bundled`, spenta nel client).
      "crates/fonts",
      "crates/layout",
      "crates/engine",
      "assets/fonts",
      "LICENSE-MIT",
      "LICENSE-APACHE",
      "NOTICE",
      "rustfmt.toml",
    ],
    gate: [
      ["la copia è l'upstream più le patch", "node", "tools/vendor-craft/vendor.mjs", "wordcraft", "check"],
      ["i test di WordCraft", "cargo", "test", "--manifest-path", "vendor/wordcraft/Cargo.toml", "--workspace", "--locked", "--no-fail-fast"],
      ["l'adattatore dei documenti", "cargo", "test", "-p", "fub-format-rich", "--no-fail-fast"],
      ["il correttore", "cargo", "test", "-p", "fub-features", "--no-fail-fast"],
      ["soltanto gli adattatori nominano il motore", "node", ".github/scripts/check-engine-boundary.mjs"],
      ["licenze e avvisi", "cargo", "deny", "check"],
    ],
    osservati: [
      ["crates/engine/src/ribbon.rs", "la barra dei documenti, editors/documenti/bar/"],
      ["crates/ui-egui/src/ribbon.rs", "la barra dei documenti, editors/documenti/bar/"],
      ["crates/ui-egui/src/mini_toolbar.rs", "la mini-barra dei documenti"],
    ],
  },
  gridcraft: {
    nome: "GridCraft",
    repository: "https://github.com/storytold/gridcraft",
    mirror: "https://github.com/Fubeo/gridcraft",
    gestiti: [
      "crates/core",
      "crates/formula",
      "crates/functions",
      "crates/numfmt",
      "crates/model",
      "crates/calc",
      "crates/xlsx",
      "crates/chart",
      "crates/pdf",
      "crates/engine",
      "LICENSE-MIT",
      "LICENSE-APACHE",
      "NOTICE",
      "rustfmt.toml",
    ],
    // `fub-format-xlsx` porta il catalogo servito
    // (`tests/fixtures/catalogo-servito.tsv`), il mirror TypeScript, la
    // conservazione e il corpus (`tests/corpus.rs`, con `FUB_XLSX_CORPUS`
    // anche quello esterno).
    gate: [
      ["la copia è l'upstream più le patch", "node", "tools/vendor-craft/vendor.mjs", "gridcraft", "check"],
      ["i test di GridCraft", "cargo", "test", "--manifest-path", "vendor/gridcraft/Cargo.toml", "--workspace", "--locked", "--no-fail-fast"],
      ["l'adattatore, il catalogo servito, il mirror e il corpus", "cargo", "test", "-p", "fub-format-xlsx", "--no-fail-fast"],
      ["le cartelle nell'host", "cargo", "test", "-p", "fub-host", "--test", "tutti", "xlsx_workbooks", "--no-fail-fast"],
      ["soltanto gli adattatori nominano il motore", "node", ".github/scripts/check-engine-boundary.mjs"],
      ["i confini delle dipendenze", "cargo", "test", "-p", "fub-abi", "--test", "dependency_invariant"],
      ["licenze e avvisi", "cargo", "deny", "check"],
    ],
    osservati: [
      ["crates/ui-egui/src/ribbon.rs", "le schede dei comandi dei fogli, editors/grid/comandi/tabs.ts"],
      ["crates/ui-egui/src/dialogs.rs", "le finestre dei fogli, editors/grid/dialogs/"],
    ],
  },
  // Il motore del disegno. Fuori: l'interfaccia (`ui-egui`, salvo i file
  // che la mappa del disegno legge), il server MCP
  // (`mcp`), le app e `xtask` (tranne due file che i test includono); e il PDF
  // con l'EPS (`pdf`, `eps`), che vogliono `craft-pdf` di craft-libs: la patch
  // 0002 li toglie dal grafo di `engine`.
  vectorcraft: {
    nome: "VectorCraft",
    repository: "https://github.com/storytold/vectorcraft",
    mirror: "https://github.com/Fubeo/vectorcraft",
    gestiti: [
      "crates/geom",
      "crates/color",
      "crates/doc",
      "crates/pathops",
      "crates/brush",
      "crates/trace",
      "crates/text",
      "crates/effects",
      "crates/plugins",
      "crates/three-d",
      "crates/render",
      "crates/svg",
      "crates/format",
      "crates/cad",
      "crates/metafile",
      "crates/affinity",
      "crates/scriptcheck",
      "crates/tools",
      "crates/engine",
      "crates/testkit",
      // Le parti di `ui-egui` da cui `tools/disegno-mappa/estrai.mjs` legge la
      // mappa del disegno (i comandi dell'interfaccia, i pannelli, le
      // etichette italiane, gli spazi di lavoro e le scorciatoie). Sono testo
      // da leggere: senza il `Cargo.toml` del crate, che il workspace di
      // `vendor/vectorcraft` non nomina, non si compilano. I tre file di
      // `addons/` dichiarano le costanti con cui `UI_COMMANDS` nomina tre
      // comandi.
      "crates/ui-egui/src/menus/ui_commands.rs",
      "crates/ui-egui/src/addons/arrange.rs",
      "crates/ui-egui/src/addons/pathtools/corner.rs",
      "crates/ui-egui/src/addons/pathtools/shared_edge.rs",
      "crates/ui-egui/src/panels.rs",
      "crates/ui-egui/src/panels",
      "crates/ui-egui/src/i18n/it.tsv",
      "crates/ui-egui/src/workspaces.rs",
      "crates/ui-egui/src/shortcut_editor.rs",
      // I due file di `xtask` che i test di `affinity` ed `engine` includono
      // (la SHA-256 del corpus e il suo elenco); `xtask` non si copia né gira.
      "xtask/src/sha256.rs",
      "xtask/affinity-corpus.sha256",
      "assets/fonts",
      "LICENSE-MIT",
      "LICENSE-APACHE",
      "NOTICE",
      "ASSETS.md",
      // Lo stile dell'upstream: `cargo fmt --all` di Fub segue le dipendenze a
      // percorso e formatta i crate copiati con il `rustfmt.toml` più vicino.
      "rustfmt.toml",
    ],
    gate: [
      ["la copia è l'upstream più le patch", "node", "tools/vendor-craft/vendor.mjs", "vectorcraft", "check"],
      ["i test di VectorCraft", "cargo", "test", "--manifest-path", "vendor/vectorcraft/Cargo.toml", "--workspace", "--locked", "--no-fail-fast"],
      ["l'adattatore del disegno", "cargo", "test", "-p", "fub-disegno", "--no-fail-fast"],
      ["soltanto gli adattatori nominano il motore", "node", ".github/scripts/check-engine-boundary.mjs"],
      ["licenze e avvisi", "cargo", "deny", "check"],
    ],
  },
  // Due librerie di craft-libs che VectorCraft usa, ognuna alla sua revisione
  // e nella sua cartella: `vendor/vectorcraft/Cargo.toml` le prende per
  // percorso.
  "craft-docpath": {
    nome: "craft-docpath",
    repository: "https://github.com/storytold/craft-libs",
    mirror: "https://github.com/Fubeo/craft-libs",
    gestiti: ["crates/docpath", "LICENSE-MIT", "LICENSE-APACHE", "NOTICE", "rustfmt.toml"],
    gate: [["la copia è l'upstream più le patch", "node", "tools/vendor-craft/vendor.mjs", "craft-docpath", "check"]],
  },
  "craft-vectorcraft-format": {
    nome: "craft-vectorcraft-format",
    repository: "https://github.com/storytold/craft-libs",
    mirror: "https://github.com/Fubeo/craft-libs",
    gestiti: ["crates/vectorcraft-format", "LICENSE-MIT", "LICENSE-APACHE", "NOTICE", "rustfmt.toml"],
    gate: [["la copia è l'upstream più le patch", "node", "tools/vendor-craft/vendor.mjs", "craft-vectorcraft-format", "check"]],
  },
  // La chiusura di craft-libs che WordCraft 0.21.0 usa per i crate che Fub
  // compila (doc, docx, docbin, formats, geom, engine, layout, fonts e
  // craft-proof), alla revisione che il suo `Cargo.lock` fissa. L'elenco e il
  // perché di ogni crate escluso stanno in `vendor/craft-libs/UPSTREAM.md`.
  "craft-libs": {
    nome: "craft-libs",
    repository: "https://github.com/storytold/craft-libs",
    mirror: "https://github.com/Fubeo/craft-libs",
    gestiti: [
      "crates/cfb",
      "crates/codepage",
      "crates/dds",
      "crates/doc-binary",
      "crates/docx",
      "crates/drawingml",
      "crates/flow",
      "crates/html",
      "crates/image-codecs",
      "crates/jpeg",
      "crates/latex",
      "crates/markdown",
      "crates/math",
      "crates/metadata",
      "crates/metafile",
      "crates/mime",
      "crates/odf",
      "crates/ods",
      "crates/offcrypto",
      "crates/opc",
      "crates/proof",
      "crates/rtf",
      "crates/sheet",
      "crates/ssip",
      "crates/tiff",
      "crates/wordmodel",
      "crates/xls",
      "crates/xlsx",
      "crates/xml",
      "crates/zip",
      "crates/testkit",
      "crates/media-testkit",
      "licenses/jpeg-encoder-0.6.1",
      "LICENSE-MIT",
      "LICENSE-APACHE",
      "NOTICE",
      "ATTRIBUTION.md",
      "rustfmt.toml",
    ],
    gate: [
      ["la copia è l'upstream più le patch", "node", "tools/vendor-craft/vendor.mjs", "craft-libs", "check"],
      ["i test della copia", "cargo", "test", "--manifest-path", "vendor/craft-libs/Cargo.toml", "--workspace", "--locked", "--no-fail-fast"],
      ["licenze e avvisi", "cargo", "deny", "--manifest-path", "vendor/craft-libs/Cargo.toml", "check"],
    ],
  },
  // I dati delle lingue che il correttore di craft-libs (`craft-proof`)
  // incorpora quando si compila, da `CRAFT_I18N_DIR` (`.cargo/config.toml`):
  // soltanto i file che Fub portava già con WordCraft 0.10, alla revisione
  // che WordCraft v0.21.0 fissa in `craft-i18n.rev`. Niente codice.
  "craft-i18n": {
    nome: "craft-i18n (dati delle lingue)",
    repository: "https://github.com/storytold/craft-i18n",
    mirror: "https://github.com/Fubeo/craft-i18n",
    gestiti: [
      "language-data/README.md",
      "language-data/manifest.toml",
      "language-data/en-us/en-us.dic",
      "language-data/en-us/hyphenation.pat",
      "language-data/en-us/en-extra.txt",
      "language-data/en-us/en-variants.txt",
      "language-data/de/hyphenation.pat",
      "language-data/it/hyphenation.pat",
      "language-data/pl/hyphenation.pat",
      "language-data/pt/hyphenation.pat",
      "language-data/ru/ru-extra.txt",
      // SCOWL: il correttore inglese per regione (approvato dal manutentore il
      // 2026-12-14). Ogni cartella porta la sua licenza.
      ...["en-us", "en-gb", "en-ca", "en-au"].flatMap((r) => [
        `language-data/${r}/spelling.aff`,
        `language-data/${r}/spelling.dic`,
        `language-data/${r}/LICENCE-SCOWL.txt`,
      ]),
      "LICENSE-MIT",
      "LICENSE-APACHE",
      "ATTRIBUTION.md",
    ],
    gate: [
      ["la copia è l'upstream", "node", "tools/vendor-craft/vendor.mjs", "craft-i18n", "check"],
      ["il correttore", "cargo", "test", "-p", "fub-features", "--no-fail-fast"],
    ],
  },
};
