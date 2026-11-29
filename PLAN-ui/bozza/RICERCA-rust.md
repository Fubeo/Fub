# Ricerca: il lato Rust di oggi (agente di sola lettura, 28/11, main 969b48510)

Percorsi relativi a un checkout di main. Nulla modificato.

## 1. vendor/ oggi
- vendor/wordcraft: storytold/wordcraft @9130181a, v0.10.0 (2026-10-22), 5 patch.
  Crate copiati (6): proof, geom, doc, docx, docbin, formats + assets/hyphenation, assets/spelling (UPSTREAM.md:14-38).
  Patch (UPSTREAM.md:57-113, sha256 in upstream.lock [[patch]], file in vendor/wordcraft/patches/):
  0001 notice del materiale copiato; 0002 zip-9 (RUSTSEC-2026-0367/8/9); 0003 settings-kept-unowned
  (usato da fub-format-rich); 0004 inchiostro-e-svg (docx/src/ink.rs, asvg:svgBlip); 0005 dizionari-liberabili
  (proof/src/slot.rs, release_*).
  Differenze nel Cargo.toml del motore: zip 9.0.5, serde_json senza float_roundtrip, image solo png/bmp (UPSTREAM.md:133-147).
  Dipendenze solo wasm32 già presenti: js-sys in formats, getrandom wasm_js in docx (149-151).
  Perdite note del codec: storytold/wordcraft#3541 (196-204).
- gridcraft @ac8da7d4 v0.11.1 (11 patch); vectorcraft @cfb30d81 0.20.0 (9 patch);
  craft-docpath e craft-vectorcraft-format da storytold/craft-libs (copiati perché le dipendenze git sono vietate).
- Ogni vendor è un workspace a sé (Cargo.lock proprio), escluso dalla radice (Cargo.toml:70,91-98);
  Fub li prende come path dep con versione in [workspace.dependencies] (wordcraft-* 220-227). Nessun [patch] nella radice.

## 2. tools/vendor-craft
- motori.mjs (:20-175) registro: repository, mirror (fork Fubeo), gestiti, gate, osservati. WordCraft :21-52.
- vendor.mjs: check (:493-549, offline, hash patch/file, stack inverso, versionProblems :450-474, checkManifests :420-438),
  update --rev --tag --source (:572-653, rebase a tre vie :266), report --rev (:702, avvisa dipendenze git che deny.toml
  non ammette :740-741), gate (:797), verify-upstream (:820), self-test (:854), coerenza mirror (:971).
- provenienza.mjs (elenco/check/verify-upstream/self-test), dati.mjs (DATI).
- Procedura di aggiornamento: vendor/wordcraft/UPSTREAM.md:206-252 (update → check → report → gate → cargo update
  --manifest-path vendor/wordcraft/Cargo.toml → corpus UPDATE_CORPUS=1 → cargo deny check).
- «Lista dei proprietari»: NON in vendor.mjs; fub-motori NON governa il vendoring. Due controlli:
  WORDCRAFT_OWNERS in crates/fub-abi/tests/dependency_invariant.rs:1343-1351 (fub-format-rich: doc/docx/formats/docbin,
  geom solo dev; fub-features: proof; fub-host: formats solo dev); WORDCRAFT_FREE :1355 (abi/kernel/sdk); test da :1476.
  .github/scripts/check-engine-boundary.mjs:32-50 (percorsi e manifest ammessi per motore).
  ADR 0213 «Proprietari chiusi»: un terzo proprietario è una decisione che cambia quella lista.
- CI: invarianti (vendor.mjs check ×5, self-test, provenienza :199-210, engine-boundary :192, check-motori :198);
  «motori in vendor» (:439-457, wordcraft :449); motori-provenienza.yml (verify-upstream sulle PR che toccano vendor/**);
  motori-upstream.yml (report pianificato). Locale: scripts/check.sh:168-178 (vendor_guards).

## 3. crates/fub-motori (ADR 0236, docs/architecture/motori.md)
- Strato di esecuzione, non nomina motori; dipende da thiserror, tracing, rayon, libc.
- API (src/lib.rs:41-50): Pigro<T> (prendi/scalda/libera), Servizi/Config (Lavori, Budget, Caratteri), Cache,
  Resoconto, rilascia_al_sistema, Motori + Voce (registra(spazio, estensioni, voce), scalda_per(ext), elenco),
  catalogo::{importa, verifica_copertura, SpecMotore, ComandoFub}, Modulo, Tetto, ErroreMotore.
- Test: tests/{caratteri,copertura,memoria,modulo,pigro,registro}.rs.
- WordCraft registrato in crates/fub-format-rich/src/motore.rs:64-93 (MotoreDocumenti, spazio «documenti»,
  docx/odt/rtf/doc/dot; tiene in cache le prove a secco accettate).

## 4. preservation.rs / graft.rs (solo in crates/fub-format-rich/src/; test in tests/{preservation,graft}.rs)
- preservation.rs (1310 righe, ADR 0212): check_open (:115) confronta i byte con una scrittura a secco del codec;
  blocchi persi → locked; perdite fuori dal corpo vietano la riscrittura intera. check_save (:229), check_graft (:251),
  anchors/untouched_blocks/body_only (:282), cache per sha256 (:496-508), touched_regions (:647-716).
- graft.rs (1604 righe, ADR 0215): innesta solo le unità toccate di word/document.xml nello zip originale; il resto
  copiato byte per byte; rels, segnalibri, commenti, note, permessi rimappati per identità; nuove rels e content type
  (:1196, :1231); id unici fra intestazioni/piè/note/commenti (:1484-1491). Entrate: plan (:110), graft (:1410).
- Chiamante: session::save (session.rs:140-226, Graft::run :262-297): innesta SOLO se body_only.
- NON innestati oggi: intestazioni/piè/sezioni, note, commenti, stili, numerazione, settings, proprietà →
  ricaduta su wordcraft_docx::write intero + check_save, oppure Locked(None) se la base non è intera (session.rs:219-225).
- crates/fub-format-xlsx/src/graft.rs è il gemello per xlsx.

## 5. Formati e IPC
- fub-format-rich: Codec {Docx, Odt, Rtf, Doc} (src/lib.rs:72-172); solo Docx scrivibile senza perdite; Rtf e Doc
  sola lettura (ReadOnly::Import). RichProvider: FormatProvider (:256-326). Proiezione JSON «fub-rich» v4
  (docs/reference/rich-projection.md). Modulo export.
- Codec ODT di Fub: crates/fub-format-rich/src/odt/ (ADR 0210), da session.rs:110,141.
- fub-format-craft non c'entra (file delle app Craft, sola lettura).
- Host: crates/fub-host/src/rich.rs (open :192, save :239, create :266), da crates/fub-host/src/session/documents.rs:59-78,583-584.
- IPC (crates/fub-app/src/ipc/documents.rs): read_document (:63, chiave open), warm_engine (:100), document_closed (:114),
  write_document (:140, proiezione + base, CAS), save_draft (:181). Contratto: docs/reference/ipc-contract.md:355-430.
- Client: apps/client/src/host/ipc.ts:237-249,349; correttore via query_index route fub.proof (editors/core/proof.ts:4).

## 6. Precedente WASM nella WebView
- crates/fub-canvas-wasm (rlib, ABI C a mano, niente wasm-bindgen, niente import); build
  `cargo rustc -p fub-canvas-wasm --lib --release --target wasm32-unknown-unknown --crate-type cdylib` (opt s, LTO, panic=abort via env).
- Plugin Vite apps/client/build/canvas-wasm.mjs (virtual:fub-canvas-wasm), vite.config.ts:5,157, setup Vitest :629; .wasm mai nel repo.
- Caricato sul thread principale (editors/canvas/wasm/core.ts). Unico worker: editors/media/pdf-render-worker.ts
  (creato in editors/core/bootstrap.ts:404, new Worker(new URL(...), {type:"module"})).
- CSP: script-src 'self' 'wasm-unsafe-eval' (crates/fub-app/tauri.conf.json:34), tenuta da crates/fub-app/tests/platform_configs.rs;
  niente worker-src (vale default-src 'self').
- .github/scripts/check-crate-type.mjs vieta cdylib senza voce ammessa (:59).
- check.sh :238-245 (scope canvaswasm, scripts/check-scope.mjs:58), :289-293, :316-319. CI ci.yml :175, :187-188, :222, target wasm in ogni job client.

## 7. Regole e ADR
- CLAUDE.md:94 «No IPC/WASM call per keystroke».
- ADR 0237 (lavagna in WASM): chiamate «a ogni gesto finito e non a ogni evento del puntatore» (:59-62).
- ADR collegate: 0209 proiezione, 0210 ODT, 0211 copie esportate, 0212 preservazione sul pacchetto, 0213 copia derivata
  con proprietari, 0214 GridCraft, 0215 innesto, 0221 motori seguiti da vicino, 0224 Scrittura (ProseMirror solo in
  src/scrittura/ e src/editors/rich/, .github/scripts/check-prosemirror-boundary.mjs), 0226 inchiostro e disegni,
  0233 edizioni, 0236 strato dei motori, 0239/0250 VectorCraft, 0179 supply chain, 0186.
- ADR più alta: 0251.

## 8. Supply chain
- deny.toml: licenze ammesse :40-65; wildcards=deny con allow-wildcard-paths (:91-92); multiple-versions=warn (:87);
  SORGENTI: solo crates.io, unknown-git=deny, allow-git=[] (:100-106).
- docs/reference/budgets.json librerie_doppie: 55 (solo in calo), .github/scripts/check-motori.mjs (vieta anche egui/eframe/winit nell'albero di fub-app).
- docs/reference/permissions-and-security.md:435; testing-and-quality.md:245-249,373; job supply-chain ci.yml:254-277; THIRD_PARTY_NOTICES.md.
- Dipendenze git craft-libs: vietate nel prodotto; solo fuori workspace in tools/motori-prova (documenti/Cargo.toml:18-19
  wordcraft-engine e wordcraft-render da git @9130181a; :31-32 [patch.crates-io] krilla → craft-libs c348732).
  WordCraft e VectorCraft fissano krilla a revisioni craft-libs diverse (docs/misure/2026-10-31-motori-linux-ryzen.md:219-225).
- Nessun riferimento a wordcraft v0.19 o wordcraft-engine altrove.

## 9. Licenze delle dipendenze git di WordCraft v0.19.1 (controllo mio, 28/11)
- Cargo.lock di v0.19.1: 61 sorgenti git = 44 storytold/craft-libs, 14 storytold/egui, 1 storytold/winit, 2 storytold/winprint.rs.
- egui/winit/winprint servono solo all'app desktop di WordCraft (interfaccia egui, finestra, stampa): non entrano in Fub
  (check-motori.mjs vieta egui/eframe/winit nell'albero di fub-app).
- craft-libs @93dac78: licenza del workspace «MIT OR Apache-2.0» (178 crate con license.workspace), 6 «Apache-2.0 OR MIT»,
  2 «MIT OR Apache-2.0», 1 «Apache-2.0»: tutte nella lista ammessa di deny.toml. Ha un suo vendor/ (hayro*, krilla,
  linesweeper) e ATTRIBUTION.md, NOTICE, licenses/.
- I 44 crate: craft-atomic cfb codepage dds doc-binary docx drawingml flow font-catalog font-store fonts-build html i18n
  image-codecs jpeg latex markdown math mcp-server metadata metafile mime odf ods offcrypto opc pdf print proof rtf sheet
  ssip tiff ui update web-api web-host window wordmodel xls xlsx xml zip + krilla.
  Molti (ui, window, print, mcp-server, update, web-host, web-api, ssip, xls, xlsx, ods, sheet, pdf, tiff, dds...) servono
  all'app o all'esportazione, non al modulo del client: il task di copia prende solo la chiusura di dipendenze dei crate
  che Fub usa (da misurare con `cargo tree` sul crate ponte), il resto resta fuori e si scrive in UPSTREAM.md.
