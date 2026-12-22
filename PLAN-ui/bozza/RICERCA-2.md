# Ricerca 2 (agenti di sola lettura, 28/11, main 969b48510)

Percorsi relativi a un checkout di main.

## A. Costruzione del WASM, budget, schede (agente «build»)

1. apps/client/build/canvas-wasm.mjs
- spawn cargo (:91-101): `cargo rustc -p fub-canvas-wasm --lib --release --locked --target wasm32-unknown-unknown --crate-type cdylib` (:45-48).
- Profilo via env (opt s, LTO, panic abort, strip, cgu 1) (:51-57); CARGO_TARGET_DIR=<repo>/target/canvas-wasm (:88-90).
- Uscita target/canvas-wasm/.../fub_canvas_wasm.wasm + hash sha256 16 caratteri (:126-133). Nessuna ricaduta su un .wasm vecchio (:9-12).
- Modulo virtuale `virtual:fub-canvas-wasm` (:33): `canvasWasmHash`, `loadCanvasWasm()` (:263-288).
- build: buildStart compila, emitFile asset «fub-canvas.wasm» con hash, mai in linea (:225-238); import.meta.ROLLUP_FILE_URL (:263-268); writeBundle stampa pesi grezzo/gzip (:240-243).
- dev: middleware `/__fub-canvas-wasm/<hash>.wasm`, no-cache, 404 per hash vecchi (:289-308); osserva i crate + Cargo.lock, ricarica piena (:309-321).
- Vitest: con VITEST legge il file dal disco (:269-278); canvas-wasm.global-setup.mjs (:16-26) precompila, avvisa se fallisce; vite.config.ts:627; plugin a :157.
- Caricamento: fetch().arrayBuffer() (:325-332) → WebAssembly.compile sul thread principale (editors/canvas/wasm/core.ts:24,434). Niente compileStreaming.
- vite.config.ts:323 `worker: { format: "es" }`.

2. CI, check locale, Tauri, Flatpak
- ci.yml changes: flag client da `crates/fub-canvas-(core|wasm)/` (:96). invariants: target wasm32 (:175), `cargo check -p fub-canvas-core --target wasm32-unknown-unknown` (:187-188).
- Job con target wasm32 (Vite costruisce il wasm): client 550-554, visual 612-616, a11y 673-677, graph 699-703, benches 778-782, webview 882.
- Solo webview ha Swatinem/rust-cache (:883-886): gli altri ricompilano a freddo con LTO a ogni giro.
- Altri flussi: release.yml:100 (cargo tauri build :153/155), mobile.yml:61,120, macos-in-pausa.yml:87.
- scripts/check-scope.mjs:11-13,58 canvaswasm=1 (implica client=1); check.sh:237-245 vitest src/editors/canvas src/editors/core/cards build se c'è il target, sennò salta; :315-316 check core.
- tauri.conf.json:13-16 beforeBuildCommand = npm run build.
- Flatpak (packaging/flatpak/io.github.Fubeo.Fub.yml): estensione rust senza wasm32 (:14-16) → scarica Rust 1.95 + rust-std-wasm32 per sha256 (:118-125, :63-64); offline (:55-59); npm run build compila il wasm (:66-69); sorgenti generated/cargo-sources.json e node-sources.json (:127-128) da packaging/flatpak/genera-sorgenti.sh (flatpak-builder-tools 9d86d33). release.yml:198-263, chiave cache :259.
  → Un crate nuovo e la chiusura craft-libs in vendor/ entrano in Cargo.lock della radice solo se membri del workspace: il modulo client va costruito offline anche nel Flatpak (vendor/ è già nel sorgente; le dipendenze crates.io della chiusura devono finire in cargo-sources.json → rigenerarlo).

3. .github/scripts/check-crate-type.mjs: GRATIS = {rlib, lib, proc-macro} (:53); CONSUMATORI Map "crates/x/Cargo.toml#cdylib" → chi lo apre (:58-60), vuota. fub-canvas-wasm resta rlib (Cargo.toml:9-11), cdylib solo da `cargo rustc --crate-type`. → Stessa strada per il crate ponte: nessuna voce nuova.

4. Budget
- docs/reference/budgets.json: solo `librerie_doppie: 55` (solo in calo), check-motori.mjs:31,112 (job invariants) sull'albero di fub-app.
- vite.config.ts:203-292 bundle-size-budgets: CHUNK_BUDGET 500_000 per chunk JS (:10), MERMAID_PARSER_BUDGET 700_000 (:20), :286-289; chunk-cycles; NOT_AT_STARTUP (:89+). Gli asset .wasm NON hanno tetto: solo una riga di log.
- bench/webview/budgets.json: S1.keyToPaint.p95, S2.noteSwitch.p95, S3/S7 frameGap, I1.*, R1.residuo.MiB 480, R1.giri.pendenza.MiB 20, L1.istanza 33 ms (istanza wasm della lavagna), L1.open/commit, C1.*; targets S6.coldStart 1500. Letti da bench/webview/canvas.test.ts, typing.test.ts, memory.test.mjs:135, refresh.mjs.
- tools/motori-prova/budgets.json (misura.mjs:260-324): documenti 35 MiB spoglio / 30 nuove librerie / 16 doppie.
- check-npm-copies.mjs. Nessun tetto sul peso di dist o del wasm. → Il piano aggiunge un tetto per il .wasm dei documenti (plugin, misurato brotli) e una voce L1-like per l'istanza.

5. Dove si monta l'editor ricco
- Scheda documento (editors/core/cards/kinds/document.ts:4-16,48-71): a riposo testo continuo senza pagine (renderEmbed via mountTextCard), DOCUMENT_CARD_MAX_BLOCKS 200 + riga «Apri» (:37, :75-100). Attiva con writes (in nota sì, in lavagna no): superficie compatta (Scrittura, senza carta, senza nastro) editors/rich/surface.ts:202-207,232,342. Chiamanti di rich/surface: bootstrap.ts, component-surfaces.ts, document.ts.
- mobile-document (bench/scene.mjs:3705, onPage("mobile") :3477) apre Prova.docx, aspetta `.pane.focus .rich-surface .ProseMirror` (:5258-5259); mobile usa lo stesso desktop-shell (entrypoints/mobile.ts:46).
- window-document (scene.mjs:3920): la finestra separata monta solo il TextEngine CodeMirror (shells/scrittoio/document/window.ts:16,169); i non-testo sono rifiutati (state/document-windows.ts:110-115, DocumentWindowUnsupported document-bridge.ts:109,252; textProfileFor null, document-controller.ts:3502-3505). Il .docx non si apre in finestra: fuori scope.
- Miniature host: crates/fub-host/src/craft/preview/documents.rs:1-60 (miniatura dentro il pacchetto, sennò CLI Craft esterna; impostazione craft.tree-thumbnails settings.rs:496). Fub non rasterizza mai un .docx.

6. Worker del PDF
- bootstrap.ts:404 `new Worker(new URL("../media/pdf-render-worker.ts", import.meta.url), { type: "module" })`, pigro dentro pdfEngineLoader (:394-410).
- pdf-render-worker.ts:1-32 lega self a pdfRenderer (pdf-render-serve.ts). Protocollo (:11-25): open{bytes,workerSrc,version} (trasferiti), render{id,index,scale}; risposte opened/unsupported/failed/rendered{bitmap}/skipped/error.
- pdf-render-client.ts: RenderWorkerLike (:8-13); timeout 20 s apertura, 10 s pagina (:27,34); max 64 MiB (:44); fail() → terminate (:81-90) su error/messageerror/timeout/abort (:140-152); destroy da pdf-view.ts:374,418; ricaduta sul thread principale.
- pdf-render.test.ts: fakeWorker scritto a mano (:130-160), crash() emette error; OffscreenCanvas e createImageBitmap finti (:280-289).

7. CSP: tauri.conf.json:34 (testo intero nella ricerca Rust). Niente worker-src/child-src → i worker ricadono su script-src 'self'. platform_configs.rs: script-src esattamente 'self' 'wasm-unsafe-eval' (:74, :88-128), niente blob:/data:; 'unsafe-eval' vietato; 'wasm-unsafe-eval' vietato fuori da script-src (worker-src con esso rifiutato :296); script-src-elem/attr vietati (:78). → Worker modulo dalla stessa origine + .wasm come asset: va bene. Mai un worker blob:.

## B. IPC di byte, caratteri, bozze, correttore (agente «ipc»)

NB: crates/fub-app/src/ipc/ non esiste: i comandi Tauri sono in crates/fub-app/src/lib.rs (generate_handler! :4279) e resources.rs. (I numeri «ipc/documents.rs» della ricerca Rust sono sbagliati.)

1. Byte sull'IPC
- Uscita grezza: resource_read_chunk → tauri::ipc::Response (lib.rs:743-768, resources.rs:124-134); map_tile uguale (lib.rs:920-939); TS invoke<ArrayBuffer> (ipc.ts:252-253, 272).
- Entrata grezza: resource_write prende tauri::ipc::Request con InvokeBody::Raw, JSON rifiutato con BadArgs (lib.rs:797-813, resources.rs:311-325); metadati nell'intestazione x-fub-resource-write (ipc-contract.md:509-511); TS Uint8Array + headers via mediaInvoke (ipc.ts:92-99, 264-265).
- Byte come array di numeri JSON: save_artifact, print_artifact (lib.rs:3154-3160, 3212-3217; ipc.ts:279-283).
- base64 in JSON: immagini della proiezione, GridMedia.data (contract.ts:1761,1798), anteprime Craft (host/craft.ts:43).
- Schema fub-asset: (lib.rs:4060), Range, solo handle aperti e finestre fidate (resources.rs:352-358, 417-447, 509); URL fub-asset://localhost/N via convertFileSrc (ipc.ts:255-260).
- Protocollo asset: di Tauri NON attivo (niente assetProtocol, niente feature protocol-asset, Cargo.toml:65): le voci asset: nella CSP sono resti.
- PDF: resource_open → resource_read_chunk a pezzi da 64 KiB (MEDIA_IPC_CHUNK media-types.ts:19) → readAll() con tetto 64 MiB (media-types.ts:24, resource-port.ts:40-70).
- Immagini nei documenti ricchi: base64 nella proiezione (projection.ts:223-249; insertImage commands.ts:351-353; panels.ts:51-62); immagine del vault via images.read con tetto 16 MiB (surface.ts:173, 266-279).
→ Precedente per il pacchetto: Response grezza in uscita, Request Raw + intestazione in entrata.

2. Caratteri
- Nessuna IPC dei caratteri. fub-motori Caratteri (caratteri.rs:1-48) = byte 'static compilati nel binario, una volta per processo (Servizi::fornisci_caratteri servizi.rs:78); niente fontconfig. Usato solo dal disegno (fub-host/src/drawing.rs:219-237, fub_features::draw::facce() draw.rs:498, include_bytes! crates/fub-features/fonts/*.ttf: Inter, Literata, JetBrains Mono; embed.rs:426-437).
- Client: fonts.ts:1-6 (nessun carattere per i documenti, si usano quelli di sistema); fontStack con sostituti metrici e famiglia generica (fonts.ts:8-45); COMMON_FONTS (ribbon.ts:198) + engine.fonts() (engine.ts:712; ribbon.ts:799-801, 880) + carattere corrente (ribbon.ts:403-411).
- File inclusi: apps/client/public/fonts/*.woff2 (14: Inter, Literata, JetBrains Mono, Newsreader, Hanken Grotesk, IBM Plex Mono, da @fontsource package.json:44-49) per interfaccia (theme/scrittoio/fonts.css) e Mermaid; crates/fub-features/fonts/ .ttf/.woff2 + OFL.txt.
- **public/fonts non ha file di licenza e THIRD_PARTY_NOTICES.md non ha una sezione caratteri** (lacuna esistente: fuori scope, da segnalare nel rapporto; i gemelli nuovi invece portano le loro licenze).

3. Bozze
- save_draft{id,text,base?,vault?}, discard_draft{id,vault?} (lib.rs:1362-1388) → session.rs:4711-4728 → DraftPort del kernel, senza turno di scrittura.
- <vault>/.fub/drafts/<encode(docId)>.json (fub-kernel/src/drafts.rs:113-124, 243-245), atomico.
- Formato JSON {v:1, doc, at, base, text} (drafts.rs:106-159); v diverso → pruned, mai sovrascritto, spostato con nome ~recovery (drafts.rs:255-300, 599-606).
- Ricchi: text = JSON della proiezione (ipc-contract.md:370-371), intestazione format "fub-rich", version 4, opaque_schema (projection.rs:51-72).
- Recupero via queryIndex({kind:"drafts"}) (IndexQuery::Drafts fub-abi/src/traits/query.rs:320) → DraftInfo{doc,at,base,exists,current,text} (contract.ts:2517-2533); caseOf (state/drafts.ts:43-54); recoverDrafts (document-controller.ts:4546-4577 → restoreDraft document-session.ts:553); #draftText (document-session.ts:1239).
- Test: drafts.rs:713-1000, fub-kernel/tests/drafts_of_another_version.rs, fub-host/tests/rich_documents.rs:316, state/document-session*.test.ts.
→ La bozza è testo: il pacchetto in base64 dentro text, con un'intestazione propria (format "fub-docx-pacchetto", version 1); le bozze «fub-rich» v4 vecchie si convertono all'apertura con il modulo di sola migrazione. Tetto alla dimensione (immagini).

4. read_document / write_document
- read_document(id, vault?, open?) → DocumentSource{text, revision, format_id, source_kind, text_kind} (lib.rs:576-585, 615-646); text_kind "source"|"grid_journal" (session.rs:5804-5809).
- write_document(id, source, base: WriteBase, vault?, open?) → nuova revisione (lib.rs:1321-1343). WriteBase {kind:"descends_from",value}|{kind:"dictated"} (fub-abi/src/edit.rs:522-533); conflitto → PluginError conflict, niente scritto.
- open: chiave 1-64 [A-Za-z0-9_-]; document_closed (lib.rs:604-609, 666-677).
- TS: contract.ts:1146-1152, 2174-2180; ipc.ts:236-239, 347-351.
- Nessun campo locked/readonly/avvisi nella risposta: stanno nella proiezione (readonly, missing, body_only, track, lang; projection.rs:67-90); TS ReadOnlyReason (projection.ts:64-79).
- Docs ipc-contract.md:355-409; per i ricchi revision = revisione dei byte, source_kind "bytes", format_id "docx".

5. Correttore fub.proof
- queryIndex({kind:"custom", ns:"fub.proof", query:{op:"check", version:1, language, options:{grammar, ignore_uppercase, ignore_numbers, ignore_internet}, words, segments, list_items?}}) (core/proof.ts:412-423); anche op "languages".
- Risposta {language:{code,spelling,grammar,missing_dictionary}, segments:[[{start,end,kind,message,suggestions}]]}, offset UTF-8 → UTF-16 sul client (proof.ts:84-95).
- Limiti 512 segmenti, 64 KiB per segmento, 1 MiB per richiesta.
- Lingua: lang della proiezione vince (rich/proof.ts:89-90, 202), sennò proof.language ("auto" segue l'interfaccia, ricaduta en) (core/proof.ts:390, 489-509); altre: proof.grammar, proof.ignore-uppercase, proof.ignore-numbers, proof.words.
- Risponde crates/fub-features/src/proof.rs (wordcraft-proof vendored, dizionari Hunspell di sistema) (:1-40, :223-247, :75-83, :106-118); corsia custom:fub.proof (fub-app/src/domande.rs:286).

6. Autore di revisioni e commenti nei ricchi
- Nessuna impostazione: variabile di modulo `let author = ""` con reviewAuthor()/setReviewAuthor() (editors/rich/track.ts:56-66), campo nel pannello (side.ts:142-154, 297), dura la sessione; trackTransaction(before, tr, reviewAuthor()) (engine.ts:542); il nastro apre il campo se vuoto (ribbon.ts:1089). authors.ts: colore per autore (AUTHOR_SLOTS 6).
- I commenti Markdown usano profile.name + comments.author (nome|iniziali|niente) (fub-host/src/settings.rs:301-308; markdown/comments/author.ts:13-34).
→ Il piano fa leggere all'editor nuovo profile.name + comments.author (stessa regola del Markdown), con il campo nel pannello come scorciatoia che scrive l'impostazione.

## C. Inchiostro del PDF (agente «pdf»)

**Correzione:** il PDF non ha un'interfaccia penna sua. editors/spatial/pdf/ ha solo surface.ts, pages.ts, background.ts. Barra e opzioni penna stanno in src/editors/spatial/tools/editor/chrome/ e sono dell'editor FubDraw condiviso: le usa anche l'editor vettoriale (SVG). Cambiarle per il PDF cambia anche il disegno, salvo un ramo su `profile === "pdf"`.

1. Modifica delle annotazioni
- editors/spatial/pdf/surface.ts:346-361 createDrawEditor(drawHost, engine, owner, {profile:"pdf", workspace:"full", sheet, onChange, onSelectionChange}); niente grid/onGridChange, pens/onPensChange, colors. Foglio pagina :265-281.
- Ordine in spatial/tools/editor/toolbar.ts: installRail(ctx) :253, installPenOptions(ctx,…) :354. Barra PDF chrome/rail.ts:131-135: [select][hand,zoom] / [pen,highlighter][eraser][note] / [rect,ellipse,line,arrow][cover]; scelta del profilo :152.
- Registro strumenti spatial/tools/registry.ts:68-86: v,h,z,p,Shift-p (evidenziatore),e,n,r,o,l,Shift-l (freccia),c (copri). Il PDF parte dall'evidenziatore (:93-95). featuresFor :195-201: il PDF non ha «colors», «selection», «history».
- Tasti: editor/vault-images.ts:593 (toolForKey → pickTool); ctx.setTool (editor/tooling.ts:102).
- Tratti: TS puro. SceneEngine (spatial/scene/engine.ts:1-20) tiene il testo .fubann in un piece tree; un tratto è un <path> SVG con fub:tool, fub:brush, fub:ink, fill, fill-opacity, style (tools/edit.ts:131-145).
- Salvataggio: X.pdf.fubann accanto al PDF; operazioni di testo via onChange (surface.ts:354-358) → DocumentSession → write_document (ipc.ts:347-349, document-session.ts:1083). Creato dal comando kernel pdf.annotate (crates/fub-features/src/draw/annotate.rs:40, FubannProvider in fub-format-svg).
- Annulla: un passo per gesto (editor/ink-gestures.ts:145 → editor/operations.ts:126, registrato :112); tools/history.ts unisce solo modifiche allo stesso elemento.
- Lazo: non esiste a mano libera; Seleziona fa un rettangolo (inclinato se la vista è ruotata) (editor/selection-gestures.ts:233,283-287; tools/hit/scene-index.ts:191).
- Forme rect/ellipse/line/arrow + nota + copri presenti.
- Cambio colore della selezione: sì (toolbar.ts:310, tools/repen.ts, un passo); nel PDF solo campioni consigliati (free = has("colors") falso, toolbar.ts:293).
- Riproduci: per ogni profilo, menu Vista (toolbar.ts:637, editor/replay.ts, tools/replay.ts).
- Evidenziatore: PENS.highlighter opacità .5, multiply → fill-opacity + style="mix-blend-mode: multiply" (tools/edit.ts:139-142, ink/tools/highlighter.ts); colore e spessore propri (editor/state.ts:251-255).
- Gomma: tratto e precisa (pen-options.ts, ERASE_MODES).

2. Penne
- src/ink/pens.ts:16 PEN_IDS = ballpoint, fountain, brush, marker, pencil, calligraphy, highlighter.
- PENS (:66-82): ballpoint 2 pf1 .25; fountain 3 pf1 .6; brush 10 pf1 .85 senza cap; marker 6 pf1 0 opacità .92 senza pressione; pencil 1.5 pf1 .35 opacità .8; calligraphy 12 nib1; highlighter 16 pf1 .5 multiply.
- Etichette draw.pen.<id> (chrome/pen-options.ts:68-76); la galleria toglie l'evidenziatore (:125).
- SavedPen {name, pen, size, color, opacity}, massimo 24 (pens.ts:135-173); «Salva come penna…» (pen-options.ts:219-235).
- Proprietario della persistenza: src/editors/spatial/preferences.ts, chiavi view-state draw.pens (:74, :415-440) e draw.grid (:61; penId :277); ultima penna tools/editor.ts:618. Colore/spessore/opacità per penna non salvati (state.ts:250-255, 325-328). Nel PDF niente persiste.
- src/ink/palette.ts: 8 colori Okabe-Ito, spessori 2/4/8, evidenziatore 8/16/24.
- Il .docx di oggi usa già le penne: editors/rich/ink.ts:36, rich/ribbon.ts:58, rich/ink-shape.ts:12. Lavagna: chiave canvas.pen (editors/canvas/preferences.ts:170).

3. Da non toccare
- chrome/rail.ts: editor/toolbar.ts:30, editor/context.ts:8, chrome/workspace.ts:22, chrome/rail.test.ts:8, spatial/completo/nucleo.test.ts:12.
- chrome/pen-options.ts: editor/toolbar.ts:29, editor/context.ts:9. Entrambi arrivano a ogni createDrawEditor: superficie vettoriale spatial/surface.ts:568 e PDF.
- Lavagna: editors/canvas/pen-menu.ts (+ engine.ts:142, chrome/options.ts:44, chrome/radial.ts:20, chrome/inspector.ts:42, test), canvas/chrome/rail.ts; anatomia editors.ts:84. Entrambe le barre su src/kit/tool-rail.ts.
- Nessun editor Excalidraw (solo import e stringhe).

4. Sola lettura e passaggio alla modifica
- editors/media/pdf-annotations.ts:69 readPdfAnnotations: un SVG per pagina come <img> blob, sola lettura; caricato da media-surface.ts:300-320 → view.setAnnotations (pdf-view.ts:526); «Mostra le annotazioni» (pdf-view.ts:918).
- «Annota» (pdf-view.ts:1018-1033, setAnnotate :534/:1197) o media.pdf.annotate (media-surface.ts:545) → comando kernel pdf.annotate (document-controller.ts:1671-1680) → apre X.pdf.fubann.
- Nel .fubann Mod-E alterna Annota (draw) e Lettura (read) via shell.mode.reading (document-controller.ts:1946-1952, 5155; surface.ts:626-632).

5. Test, banco, movimento
- Vitest: spatial/pdf/{surface,pages,background}.test.ts, media/pdf-annotations.test.ts, media/pdf-view.test.ts, src/annotations.e2e.test.ts, spatial/scene/annotations.test.ts, ink/pens.test.ts, ink/pens-mirror.test.ts, spatial/tools/{repen,replay,editor,ink-tools}.test.ts, chrome/rail.test.ts.
- Banco: nessuna scena né baseline per l'editor delle annotazioni PDF; ?pdf-scena=annotato solo nei fixture (bench/craft-fixture.ts:64-140, bench/fake-ipc.ts:808, 3241). Scene disegno: draw-open, draw-selection, draw-narrow, draw-engine-* (scene.mjs:1397-1433), baseline disegno-*.
- motion-rules.mjs: niente per disegno o PDF.

6. Rust
- crates/fub-scene/src/annotation.rs legge .fubann; crates/fub-ink-codec possiede il formato del tratto (fub:ink, fub:brush, specchio delle penne), usato da fub-scene e fub-canvas-core; specchio TS spatial/ink/codec.ts.
- fub-format-svg FubannProvider/ANNOTATIONS_FORMAT_ID (lib.rs:67,168), serializza solo alla creazione; draw/annotate.rs comando; draw/annotated.rs esportazione PDF annotato/oscurato. Nessun codice Rust scrive tratti.

→ Conseguenze per il piano:
- L'astuccio nel PDF si monta nell'editor FubDraw SOLO col profilo "pdf" (al posto di installRail/installPenOptions per quel profilo); il profilo vettoriale resta identico (test di non regressione sulle scene draw-* e baseline disegno-*).
- Le 7 penne del simulatore si mappano sui PEN_IDS di main (vince il codice): biro→ballpoint, stilografica→fountain, pennello→brush, pennarello→marker, matita→pencil, calligrafica→calligraphy, evidenziatore→highlighter. Nessuna penna nuova nel codec.
- Penne salvate e ultima penna: una chiave condivisa docx+PDF (proprietario nuovo: src/ink/, sopra preferences di view-state), distinta da draw.pens (disegno) e canvas.pen (Lavagna).
- Lazo a mano libera: nuovo strumento nel profilo pdf (prende inchiostro e forme libere; il «copri» e le note no).
- «Trasforma in forma» e forma automatica a penna ferma: riusare rich/ink-shape.ts (oggi nel .docx) spostato in src/ink/.
- Annulla di un cambio colore: usa tools/repen.ts (un passo, nessuna annotazione nuova).
