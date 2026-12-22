# Ricerca: l'editor dei documenti di oggi (agente di sola lettura, 28/11, main 969b48510)

Percorsi relativi a un checkout di main; `src/` = `apps/client/src/`.

## Tre cose prima
- `.of-bar`, `.pdk`, `.dxk` NON esistono in main (né .ts/.css/.md/.html/.mjs né nella storia di apps/ o docs/): vengono
  dal simulatore della cornice. Oggi c'è il nastro del kit (`kit-ribbon-*`, ospite `.rich-ribbon-host`) e i controlli
  della penna nella scheda «Disegna» del nastro.
- WordCraft copiato solo in 6 crate (doc, geom, docx, docbin, formats, proof): niente impaginazione né motore di
  modifica; il motore in WASM vuol dire copiare altri crate.
- Oggi l'host converte: fub-format-rich trasforma i byte in una «proiezione» JSON; il client modifica il testo della
  proiezione; l'host la riscrive in byte.
- Da riusare: il worker `pdf-render-worker` (creato in editors/core/bootstrap.ts:404); il WASM nel client
  `editors/canvas/wasm` (globalSetup di Vitest `build/canvas-wasm.global-setup.mjs`).

## 1. src/editors/rich/ (35 file sorgente, 26 test)
- surface.ts: guscio leggero; mountRichSurface :193, RICH_MODES :45, id e tasti delle azioni :60/:126,
  RICH_REVIEW_FORMATS = solo docx :56; carica il motore pigro :281 (PM solo tipi).
- engine.ts: RichEngine :168, EditorView, proiezione↔doc, onChange :588; riesporta ribbon/side/status/standing :67-70.
- schema.ts (schema PM, toDoc/fromDoc, BlockWriter); projection.ts (specchio puro di fub-format-rich/src/projection.rs, v1-4);
  commands.ts (comandi e catalogo azioni).
- ribbon.ts: nastro Word sul nastro del kit; RICH_TABS :382 (home :384, insert :532, draw :585, layout :634,
  review :669, view :709, table, object :753); mountRichRibbon :835.
- panels.ts (popover colori/tabella/nota/link/spaziatura + barra di ricerca; mountRichPanels :158);
  side.ts (schede comments/revisions/properties :35-44; mountRichSide :129); properties.ts (mountProperties :71);
  status.ts (richStatus :16); standing.ts (richStanding :61); review.ts (cerca/sostituisci, countText :212);
  track.ts; comments.ts; authors.ts.
- ink.ts: scheda «Disegna», RichInk :83, attrezzi select/lasso/pen/highlighter/eraser :40; ink-shape.ts (geometria, no PM/DOM).
- drawing.ts / drawing-editor.ts (disegni FubDraw nel documento / editor sul posto pigro); page.ts; paper.generated.ts
  (formati carta WordCraft, generato); sheets.ts (SheetDesk per Pagina/Lettura); running.ts (intestazione/piè);
  rich-motion.ts (animazioni di modo, zoom, salto); tints.ts («Carta adattata»); cell-selection.ts, table-structure.ts;
  closed.ts (blocchi chiusi e solo corpo); paste.ts; proof.ts; breaks.ts, notes.ts, toc.ts; form.ts, icons.ts (rc-*, useRichIcons :99).
- Importano prosemirror-* (23): authors, breaks, cell-selection, closed, commands, comments, drawing, engine, ink, notes,
  page, paste, proof, properties, review, schema, sheets, standing, status, table-structure, tints, toc, track.
  Senza motore: projection, ink-shape, rich-motion, running, form, icons, paper.generated.
- apps/client/package.json:60-66: prosemirror-commands 1.7.2, -history 1.5.1, -keymap 1.2.3, -model 1.25.12,
  -state 1.4.4, -transform 1.12.2, -view 1.42.6.
- src/scrittura/ (marks, look, fonts, view) è ProseMirror; unico utente rich (schema.ts:25,27, ribbon.ts:46,
  commands.ts:38); view.ts createWritingView senza utenti.
- .github/scripts/check-prosemirror-boundary.mjs:18 ammette solo scrittura/ e editors/rich/; CI ci.yml:582-583.
- vite.config.ts:389 chunk proprio per scrittura+prosemirror; :53 tiene editors/rich fuori dall'avvio.

## 2. Registrazione, montaggio, apertura, salvataggio
- editors/core/component-surfaces.ts: UI_RICH :16; owner/family/profile fub.shell.rich/rich/document :33-35;
  RICH_FORMATS :38-43 (docx, odt, rtf, doc); tabella estensioni :65-69 (+ .dot).
- COMPONENT_EDITORS[UI_RICH] in editors/core/bootstrap.ts:1289-1316, import pigro ../rich/surface :1298;
  callback: onChange, onSelectionChange, images, shellCommand, requestMode/requestLook, proof.
- Contratto (editors/core/registry.ts): EditorSurface :658. Rich dichiara buffer (surface.ts:623), ownBar :648,
  paperFit :649, panels :663, status :676, standing :685, zone/find/contextMenu/miniBar.
- Apertura: il buffer è il TESTO della proiezione; DocumentSessionCollection lo legge con api.openDocument →
  read_document (host/ipc.ts:236-239); state/document-session.ts:2227-2240; DocumentSession :294, SessionPort :120-125.
  Riscaldamento api.warmEngine (ipc.ts:243, panels/engine-warmup.ts); chiusura documentClosed (ipc.ts:248).
- Salvataggio: onChange (engine.ts:588) → EditorChange → document-controller.ts:383 → written()
  (state/document-controller-save.ts:591) → documentSessions.acceptSurfaceChange; writeDocument → write_document
  (ipc.ts:347), SAVE_MS = 400 (document-session.ts:26); bozze saveDraft/discardDraft (ipc.ts:360-363), DRAFT_MS = 1000 (:32), #draftQueue.
- Host: crates/fub-host/src/rich.rs, crates/fub-format-rich (session.rs, projection.rs, unproject.rs).
- Schede dei documenti (editors/core/cards/kinds/document.ts) montano la superficie compatta via registro.

## 3. UI comune che resta
- Nastro: kit/ribbon/ribbon.ts mountRibbon :227, tipi kit/ribbon/types.ts; usato anche da editors/grid/ribbon/* e
  tabella/ribbon.ts (rich usa tableRibbonTab).
- Pannelli laterali: SurfacePanel/SurfacePanels (registry.ts:620/634), shells/scrittoio/frame/document-panels.ts
  mountDocumentPanels :45; il contenuto delle schede è in rich (side.ts, properties.ts).
- Modi: state/mode-menu.ts (modeIcon :36, orderedModes :42, modeMenuItems :66, openModeMenu :101); SurfaceMode
  (registry.ts:29), RICH_MODES; bottoni dei modi ribbon.ts:709-722.
- Zoom e adatta: shells/scrittoio/frame/status-band.ts mountStatusBand :116, zoom :122, «Adatta larghezza»/«Pagina
  intera» :123-125, :411-440 via paperFit.
- «Carta adattata»: RICH_ADAPTED_COMMAND ribbon.ts:106, bottone :730 → requestLook → state/document-controller.ts:558;
  theme/content-look.ts (LOOKS :18, adaptedPaper :78, shownLook :71).
- Parole: SurfaceStatus.counts (registry.ts:461); stato: panels/standing.ts.
- CSS: theme/scrittoio/structure/rich.css (485 righe), skin/rich.css (1056), structure/ribbons.css (494);
  structure.css e skin.css generati da `npm run theme:generate`.
- i18n: ~394 chiavi rich.* per lingua (i18n/catalog-it-cornice.ts, catalog-it-menu.ts, + gemelli en).

## 4. Inchiostro e PDF
- Nucleo comune src/ink/: pens.ts (PEN_IDS :16, PENS :66, penBrush :95), palette.ts (INK_PALETTE :29, larghezze
  :41/:49), tools/{pen,highlighter,eraser,split,stroke,sweep}.ts, dom/pointer-adapter.ts, pf1.ts, input/*.
- Rich usa (ink.ts:21-38) pointer-adapter, pf1, tools/pen, tools/highlighter, tools/stroke, palette, pens; gomma e lazo
  propri (ink-shape.ts). Menu penna e colori del nastro da PENS/INK_PALETTE (ribbon.ts:57-58, 585-631).
- Visore PDF (editors/media/pdf-view.ts:502-529, pdf-annotations.ts): mostra solo le sovrapposizioni .fubann.
- Modifica annotazioni PDF: editors/spatial/pdf/surface.ts (profilo pdf, famiglia canvas) con l'editor FubDraw
  (tools/editor), il binario (chrome/rail.ts), opzioni Penna/Gomma (chrome/pen-options.ts), tools/palette.ts.
  La lavagna: editors/canvas/pen-menu.ts. Nessun codice di UI in comune con l'inchiostro di rich: solo src/ink/*.
- crates/fub-ink: nucleo puro (PointerSample, ruoli/palmo, pressione, inclinazione, stabilizzatore, Session, inkml.rs);
  gemello TS in src/ink, tests/ts_mirror.rs → src/ink/__fixtures__/ink-samples.json; fub-format-rich lo usa per InkML
  (projection.rs:1408-1467, unproject.rs:625).
- crates/fub-ink-codec: codec delta fub:ink, grammatica fub:brush pf1/nib1, specchio penne/tavolozza
  (tests/pens_mirror.rs), gomma cut.rs (specchio di ink/tools/split.ts); usato da fub-scene e fub-canvas-core.

## 5. Test e banchi
- Vitest in rich (26 file, ~7,3k righe): authors, cell-selection, closed, comments, drawing, engine, file-look, fixture,
  ink, insert, look, page, paragraph, review, ribbon, rich-motion, running, sheets, side, standing, surface, surrogates,
  tints, toc, track, undo.
- Fuori da rich: ui/icon-names.test.ts:19,40; ui/icons.test.ts:99; state/mode-menu.test.ts:36-37;
  editors/core/component-editors.test.ts:36,79,134; ui/commands.test.ts:967; theme/scrittoio/file-paper.test.ts:71+;
  scrittura/fonts.test.ts; bench/motion.test.ts:44; bench/warmup.test.ts:21.
- Fixture src/__fixtures__/rich-{projection,edited,closed,bench,annulla,surrogato,senza-perdite}.json, scritte dagli
  specchi Rust crates/fub-format-rich/tests/{ts_projection,ts_bench,ts_paper}.rs con UPDATE_MIRROR=1.
- Scene: bench/scene/shell-scrittura.mjs:29-34 (document-docx, -docx-narrow, -odt, -objects, -readonly, -closed),
  :619-623 (scheda-documento-01…05); shell-cornice.mjs:240 (docx-due-righe); altre-pagine.mjs:310,373,522
  (mobile-document, mobile-document-panel, window-document). IPC finto bench/fake-ipc-documenti.ts:4-26.
- Baseline bench/baseline/{document-closed,document-docx,document-docx-narrow,document-objects,document-odt,
  document-readonly,docx-due-righe,mobile-document,mobile-document-panel,mobile-scheda-documento,scheda-documento-01…05,
  window-document}-{light,dark}.png.
- Movimento: bench/motion-rules.mjs:993-1102 (rich-mode, rich-reading, rich-zoom, rich-page-break, rich-goto,
  rich-review-list, rich-record, rich-header). a11y: bench/a11y.mjs su ogni SCENE. WebView: bench/webview/fixtures.mjs:42
  (stili-elenchi-tabelle.docx).
- Rust: crates/fub-format-rich/tests/ corpus.rs, roundtrip/*.rs (9), revisioni, preservation, graft, export, motore,
  odt, importers, opaque_schema; corpus tests/corpus/{docx(22),odt,rtf,doc}, fixtures/opaque/schema-*/base.docx;
  esempi genera_corpus, misura; host crates/fub-host/tests/rich_documents.rs, prealpha_corpus.rs, engines_*.rs.
- Comandi: npm test, bench:verify/bench:update, bench:a11y, bench:motion, bench:webview, bench:ink;
  `npx vitest run src/editors/rich/fixture.test.ts -u`; `cargo test -p fub-format-rich [--test ts_paper|ts_projection|ts_bench]`.

## 6. Documentazione
- docs/architecture/rich-surface-and-proofing.md (ProseMirror :30, :43, :56, :167; «Dove si trova» :437).
- docs/reference/rich-projection.md (:116); docs/reference/ipc-contract.md §«Documenti di videoscrittura» :355 (e :342).
- docs/product/word-documents.md (Pagina/Scrittura/Lettura :274, Disegnare :342, Dove si trova :432).
- ADR 0209, 0224, 0225, 0226, 0210, 0212, 0215.
- Altre: docs/reference/styles-and-csp.md:40, architecture/document-model.md:275, product/proofing.md:76,
  product/editor-tables.md:297, development/testing-and-quality.md:127,145,150, docs/README.md:79, apps/client/src/README.md:59-61.
- docs/map: repo.md:71 («ricco (ProseMirror)»), :113, :136; ownership.md:35; dove-sta-x.md:35, :109, :115 (riga :109
  sbagliata: paper.generated.ts viene da --test ts_paper, non ts_projection); pagine.md:59, 97, 103, 162.

## 7. Chi usa rich da fuori
- Codice: editors/core/bootstrap.ts:1298 (import dinamico); descrittori riesportati da editors/core/component-surfaces.ts.
- Solo test e banchi: state/mode-menu.test.ts, ui/icon-names.test.ts, mock in component-editors.test.ts,
  bench/warmup.test.ts, bench/motion.test.ts, src/__fixtures__/components-scenario.json.
- Commenti che puntano a rich: kit/json-equal.ts:4, scrittura/marks.ts:4, editors/spatial/motore/standing.ts:4.
- editors/spatial/tools/rich.ts è un'altra cosa (testo ricco nei disegni).

## 8. Il CSS del simulatore contro sanitizeThemeCss (prova mia, 28/11, profilo THEME_2_PROFILE, kind skin)
- docx.css: 294 violazioni = 284 hook non dichiarati (classi nuove da mettere in anatomia) + proprietà vietate nella
  pelle: container, touch-action, mix-blend-mode, quotes + 1 URL data: (cursore della gomma).
- ink.css: 39 = 36 hook + mix-blend-mode, stroke-opacity.
- pdf.css: 267 = 252 hook + container, contain, mix-blend-mode, -webkit-user-select, touch-action + URL data:.
- Nell'app touch-action, mix-blend-mode, container-type stanno in theme/scrittoio/structure/*.css (struttura, non pelle):
  le regole vietate alla pelle vanno nella struttura (structure/rich.css o nuovo structure/documento.css), il cursore
  della gomma come icona del registro o cursore di sistema, `quotes` tolto.
