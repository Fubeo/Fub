# Piano: Editor dei documenti con WordCraft

Branch: piano/docx-wordcraft
Obiettivo: chi apre un .docx o un .odt in Fub lo vede impaginato come in Word (pagine vere, intestazioni e piè di pagina, note, colonne, oggetti, stili) e lo modifica con il motore WordCraft che gira dentro la finestra, con l'aspetto di Fub: cornice dello Scrittoio, barra `.of-bar`, astuccio `.pdk`, pannelli Revisioni, Commenti e Proprietà, modi Pagina, Scrittura e Lettura, «Carta adattata». I .rtf e i .doc si leggono impaginati e si salvano come copia .docx. L'astuccio ricco vale anche nei PDF.
Perché: l'editor di oggi (ProseMirror sopra una proiezione) non impagina, non mostra le pagine come Word e tiene un secondo modello accanto al motore. WordCraft v0.19.1 impagina come Word, gira in WASM (sonda: 1 ms a tasto, 3 ms a pagina dipinta) e l'utente ha chiesto la massima qualità.
Fuori scope: il .docx in una finestra a parte (la finestra documento continua a rifiutarlo); le classi `pdv-*` del visore PDF; i foglietti; gli astucci dell'editor SVG, della Lavagna e di Excalidraw; l'esportazione delle copie fatta dall'host (`fub-format-rich/src/export.rs` resta com'è); la miniatura del commutatore; togliere la proiezione Rust oltre il necessario; riallineare `kit/ribbon`; il buco delle licenze dei caratteri già in `apps/client/public/fonts/` (lo si segnala, non lo si sistema); l'interfaccia egui di WordCraft (mai usata); il pulsante «Cita nella nota» della mini-barra del simulatore (`cite.js`: la citazione da un documento a una nota non esiste nell'app; T27 lo scrive come differenza).
Assunzioni: (1) il simulatore non ha chiavi `data-i18n`: ogni testo diventa una chiave del catalogo del modulo, con lo stesso testo italiano; (2) le classi `.pdv-z*` del simulatore diventano `.of-z*` (casella dello zoom della barra), differenza scritta; (3) i caratteri gemelli (Carlito, Caladea, Liberation Sans/Serif/Mono) hanno licenze approvate dall'utente (OFL 1.1, Apache-2.0); (4) l'annulla è per documento, non per riquadro (ADR 0252, T1); (5) i conflitti in `skin.css`, `structure.css`, `Cargo.lock` e nelle fixture generate si risolvono rigenerando, mai a mano; (6) dopo T5 i file del tema (`skin/`, `structure/`, `anatomia/`, `skin-text.ts`, i tre `attrs.ts`) non li tocca nessun coder: una differenza imposta dal DOM vero va nel rapporto del coder e la applica l'orchestratore allargando il task, con la riga nel `Registro` di `DECISIONS.md`; (7) la PR aperta che tocca `ci.yml`, `bench/fake-ipc*`, `bench/conformita`, `motion-rules.mjs`, `package.json` e `source-size-ceilings.txt` (oggi la #551) entra prima: chi trova conflitti con lei si riallinea dopo la sua unione; (8) i numeri della sonda (`PLAN-ui/sonda/MISURE.md`, caso peggiore) valgono finché T13 non misura il modulo vero: modulo 7,2 MB brotli, compilazione 254 ms, apertura di 48 pagine 986 ms, un tasto 1 ms, pittura di una pagina 3/5/14 ms (mediana/p95/prima), memoria WASM 45,6 MB; (9) i comandi pesanti (`scripts/check.sh` largo, `npm run bench:*`, build release) passano dalla coda della macchina, come dice il brief dei coder.
Ondate: T1 T2 T3 | T4 T5 T6 | T7 T8 T9 | T10 T11 T12 | T13 T14 T15 | T16 T17 | T18 T19 T20 | T21 T22 | T23 T24 T25 | T26 T27 T28 | T29 T30 T31 | T32 | T33
Prototipo: PLAN-ui/fub-simulatore.html, approvato il (in attesa dell'OK)

## Modifiche

nessuna

## Dal prototipo

Il simulatore è in `PLAN-ui/fub-simulatore.html`; i suoi sorgenti leggibili sono in `PLAN-ui/src/`, le scene in `PLAN-ui/scene/` (`node PLAN-ui/t.mjs <scene> light|dark`), la guida in `PLAN-ui/LEGGIMI.md` (sezione «Versione 31», più «v25c» per l'astuccio). La sonda WASM vera è in `PLAN-ui/sonda/` (`lib.rs`, `Cargo.toml`, `MISURE.md`).

| Pezzo | Destinazione | Task |
|---|---|---|
| `src/office.css`, `src/graph.css` righe 3-16 e 35 (`.gbar`, `.gb`, `.gsep`), `src/pdf.css` righe 21-32 (`.pdv-z*` → `.of-z*`) | `apps/client/src/theme/scrittoio/skin/ufficio.css` + `anatomia/ufficio.ts` | T5 |
| `src/pdf.css` righe 81-90 e 129-167 (`.pdk*`), `src/ink.css` (`.ink*`) | `skin/astuccio.css` + `anatomia/astuccio.ts` | T5 |
| `src/docx.css`, `src/graph.css` righe 139-143 (`.tog`) | `skin/docx.css` + `structure/docx.css` + `anatomia/docx.ts` | T5 |
| nomi degli attributi `data-*` vestiti dal CSS | `editors/documenti/attrs.ts`, `kit/office-bar/attrs.ts`, `kit/pen-case/attrs.ts` | T5 |
| `src/office.js` (OF_TIGHT, ofPop*, ofList, ofColors, ofZoomBox, ofBar, ofNight, OF_INK/MARK/FILL) | `apps/client/src/kit/office-bar/` | T9 |
| `src/docx-cmd.js` dxStyleForm, dxEqEdit, DX_EQ_KEYS | `apps/client/src/editors/documenti/forms/` | T11 |
| `src/ink-core.js` (INK_PENS, INK_W, INK_ALPHA, INK_HAND, inkPaint, inkLive, inkHold, inkPlay, inkSave/Use/Unsave, inkSelBar, inkSelKeep), `src/docx-bar.js` DXK_TOOLS, dxkMake/Paint/Tool/Click/Key | `apps/client/src/kit/pen-case/` (parti col DOM e la tela) + `apps/client/src/ink/` (parti pure, inkShape) | T12 |
| `src/pdf-tools.js` | `apps/client/src/editors/spatial/tools/editor/chrome/` (profilo `pdf`) | T15 |
| `src/docx-paint.js` (dxPaint, dxLineText, dxItemPaint, dxObjPaint, DX_MAXPX) | `apps/client/src/editors/documenti/paint/` | T19 |
| contenuto dei documenti d'esempio di `src/docx-model.js` (lettera, verbale, vecchio, rotto, commenti, revisioni, info) | `crates/fub-format-rich/tests/corpus/banco/` | T20 |
| `src/docx-view.js` dxLay, dxPaintVis, docxMount | `apps/client/src/editors/documenti/surface.ts` | T21 |
| `src/docx-view.js` docxThumb | `apps/client/src/editors/core/cards/kinds/document.ts` + `editors/documenti/thumb.ts` | T23 |
| `src/docx-view.js` dxCaretRect, dxMove, dxType, dxEnter, dxPaste, dxImeSync/Wire, dxClicks, dxDown | `apps/client/src/editors/documenti/input/` | T24 |
| `src/docx-view.js` dxBands, dxBrokenCard, dxSaveCopy, dxHF* | `apps/client/src/editors/documenti/states/` | T25 |
| `src/docx-cmd.js` dxObj* | `apps/client/src/editors/documenti/objects/` | T26 |
| `src/docx-bar.js` dxBarSpec, `src/docx-cmd.js` dxFmt, dxSetStyle, dxInsert*, dxTrack, dxFind*, dxReplace, dxMini | `apps/client/src/editors/documenti/bar/` | T27 |
| `src/docx-view.js` dxFit, dxZoom*, docxMode; `src/docx-bar.js` dxkRoom | `apps/client/src/editors/documenti/views/` | T28 |
| `src/docx-side.js` (dxRev*, dxComment*, dxThread, dxBoxBody) | `apps/client/src/editors/documenti/side/` | T29 |
| `src/docx-ink.js` (dxInk*, dxInkLasso, dxInkReplay, dxInkAuto, dxInkFromShape), `src/docx-bar.js` dxkShow | `apps/client/src/editors/documenti/ink/` | T30 |
| testi visibili | il catalogo `strings.ts` di ogni modulo (`catalog(IT, { en: EN })`) | il task del modulo |
| icone di `src/icons.js` che `ui/icons.ts` non ha | tre registratori soli (`registerIcon`): `kit/office-bar/icons.ts`, `kit/pen-case/icons.ts`, `editors/documenti/icons.ts` | T9, T12, T21 |
| scene del simulatore (`scena-ufficio`, `scena-dxk`, `scena-dx31`, `scena-pdf`) | `apps/client/bench/conformita/documenti/*.mjs` (lato prototipo) e `apps/client/bench/scene/documenti/*.mjs` (lato app) | T6; le scene dell'app il task di ogni area |

`src/docx-model.js` e `src/docx-layout.js` (il modello e l'impaginatore imitati in JS), `src/tokens.css` e `src/dark.css` non si spostano: li sostituiscono il motore vero e `foundation.css`.

### Chi scrive ogni attributo `data-*`

Il presidio del tema («veste soltanto attributi data-* che qualcuno scrive») vuole che ogni attributo del CSS compaia in `src/**/*.ts`. Dopo T5 lo soddisfano le costanti degli `attrs.ts`; il task in tabella è quello che lo scrive davvero sul DOM, usando la costante. T32 aggiunge il test che ogni costante ha uno scrittore fuori da `attrs.ts`.

| Attributo | Dove nel CSS del prototipo | Scrive |
|---|---|---|
| `data-ctx`, `data-tight`, `data-slim`, `data-off`, `data-nocol`, `data-quiet`, `data-on`, `data-none`, `data-gone` | `office.css` (righe 20, 22-25, 38-40, 63, 69-70, 121, 133, 139) | T9 |
| `data-auto` | `docx.css:207` | T11 |
| `data-pen`, `data-shape`, `data-ink` (riga 41) | `ink.css` | T12 |
| `data-drag`, `data-k`, `data-mode`, `data-pdk`, `data-side` dell'astuccio | `pdf.css` 81-90, 129-167 | T12 |
| `data-paper` (riga 8) | `ink.css` | T15 |
| `data-broken` su `.dx-th` | `docx.css:224-225` | T23 |
| `data-cur` su `.dx-stage` | `docx.css:25-28` | T24 |
| `data-guides`, `data-loading`, `data-broken` (riga 129), `data-k` su `.dx-hf` e `.dx-band`, `data-on` su `.dx-hf` | `docx.css` 22, 62-65, 104-105, 119-120, 129 | T25 |
| `data-k` su `.dx-frame`, `data-h` | `docx.css` 69-70, 74-81 | T26 |
| `data-cur` su `.dx-hits > .dx-r` | `docx.css:50, 52` | T27 |
| `data-ink`, `data-paper`, `data-mode` | `docx.css` 8, 14, 17, 34, 37, 51-52, 149-153 | T28 |
| `data-on` su `.dx-bub`, `data-done`, `data-paged`, `data-dx-acc`, `data-dx-rej`, `data-dx-drop` | `docx.css` 142-145, 165, 171 | T29 |
| `data-tool`, `data-drag`, `data-dxk` | `docx.css` 89-92, 238-240 | T30 |

## T1 · ADR 0252 e regole del motore nel worker

Perché: il motore nel worker cambia regole scritte (niente WASM a ogni battuta, annulla per superficie, ProseMirror come nucleo dei documenti, i proprietari chiusi di WordCraft) e due punti dell'ADR 0226; i coder dopo devono trovarle già cambiate.
Tocca: `docs/decisions/0252-documenti-con-wordcraft-nel-worker.md` (nuovo), `docs/decisions/README.md`, le righe di stato di `docs/decisions/0224-scrittura-il-nucleo-del-testo-ricco.md`, `docs/decisions/0209-videoscrittura-come-proiezione.md`, `docs/decisions/0226-inchiostro-e-disegni-nei-documenti.md`, `docs/decisions/0213-*.md` (solo la riga di stato), `CLAUDE.md`, `.claude/skills/` (solo le righe che citano le due regole cambiate).
Non toccare: `docs/architecture/`, `docs/reference/`, `docs/product/` (li aggiornano T3, T13, T16, T18, T22 e T32 quando il comportamento cambia davvero); il codice.
Dipende da: nessuno
Cosa fare:
- Scrivere l'ADR col modello delle altre (Stato, Data, Ambito, Sostituisce, Sostituita da; Contesto, Decisione, Conseguenze, Alternative scartate, Verifica). Stato: accettata. Sostituisce: 0224; in parte 0209 (l'editor) e 0226 (punti 3 e 5); allarga 0213 (un proprietario in più).
- Contesto: i limiti dell'editor di oggi e i numeri della sonda (tabella dell'assunzione 8, fonte `PLAN-ui/sonda/MISURE.md` sul ramo del piano; anche il secondo giro su WebKit: compilazione 52 ms, apertura 189 ms).
- Decisione, un punto per riga:
  1. WordCraft v0.19.1 (engine, layout, fonts, doc, docx) compilato per `wasm32-unknown-unknown` senza nessun import, in un worker module della stessa origine (mai un worker `blob:`). Il worker tiene modello, comandi, impaginazione, cursore e la lista di disegno di ogni pagina. Non disegna pixel: la finestra dipinge tasselli Canvas2D con caratteri `FontFace` fatti dagli stessi byte che il motore usa.
  2. L'host resta padrone del file: apre, converte .odt, .rtf e .doc in un pacchetto .docx in memoria, fa i controlli di preservazione, innesta e scrive. Il worker non vede il disco.
  3. Fra worker e host passano i byte del pacchetto .docx, con comandi IPC nuovi (contratto in T3). Raster, codec e PDF restano nativi nell'host.
  4. Chiamate WASM a ogni battuta: ammesse solo dentro il worker dei documenti. Chiamate IPC a ogni battuta: sempre vietate.
  5. Annulla per documento: una sessione del motore per documento; ogni riquadro ha selezione, scorrimento e fuoco suoi e manda la sua selezione con ogni comando.
  6. Inchiostro nuovo o modificato: una forma libera (`custGeom`) col tratto centrale più l'estensione `https://fubeo.github.io/ns/ink/1` con `fub:brush` (una delle 7 penne di `PEN_IDS`) e `fub:ink` (pressione e tempo in delta). L'InkML scritto da Fub torna modificabile; l'InkML di altri resta opaco e si elenca in «Che cosa manca?». L'inchiostro non toccato riscrive il suo markup originale. Cambia il punto 3 della 0226.
  7. Il PNG di ripiego delle immagini SVG lo fa l'host con resvg al salvataggio, non il client. Cambia il punto 5 della 0226. In .odt l'inchiostro diventa SVG come oggi. Il punto 7 (Inserisci › Disegno, doppio clic o Invio per aprire il disegno) resta.
  8. ProseMirror esce dai documenti (sostituisce la 0224). La proiezione «fub-rich» v4 resta solo per migrare le bozze vecchie e per l'esportazione delle copie dell'host.
  9. Proprietari di WordCraft: si aggiunge `fub-docx-wasm` (il ponte del worker) accanto a `fub-format-rich`, `fub-features` e `fub-host`; i crate `craft-*` copiati in `vendor/craft-libs` hanno gli stessi proprietari.
- Conseguenze: un modulo di circa 7 MB brotli scaricato una volta e compilato in circa 250 ms; circa 46 MB di memoria per documento aperto; caratteri gemelli dentro Fub; il correttore del motore spento (lo fa `fub.proof`); i file del tema nuovi; l'editor ProseMirror e `src/scrittura` tolti alla fine.
- Alternative scartate: motore nativo nell'host che manda immagini (un giro IPC a ogni tasto, vietato); ProseMirror con pagine finte (non impagina come Word); una seconda copia di WordCraft accanto alla 0.10 (`librerie_doppie` può solo scendere); l'interfaccia egui (vietata da `check-motori.mjs`).
- Verifica: le prove che la tengono vera (budget del modulo e dell'istanziazione di T13, il test del worker col modulo vero di T17, la CSP vera nelle scene del banco da T21 in poi, che falliscono a ogni violazione, e nell'app vera in T32, la preservazione di T14).
- `docs/decisions/README.md`: la riga della 0252.
- Righe di stato: 0224 «Sostituita da 0252»; 0209 «In parte sostituita da 0252 (l'editor)»; 0226 «Punti 3 e 5 cambiati da 0252»; 0213 «Allargata da 0252 (un proprietario in più)».
- `CLAUDE.md`, in inglese come il resto del file: in «Generic ports before new IPC» la frase «No IPC/WASM call per keystroke» diventa «No IPC call per keystroke; no WASM call per keystroke except inside the documents worker (ADR 0252)». Nel punto del frontend su `DocumentSession` aggiungere: «The documents editor keeps one engine session and one undo history per document; each pane sends its own selection with every command (ADR 0252).»
Dal prototipo: nessuno
Casi limite: il numero 0252 già preso su `main` da un'altra PR → prendere il primo libero e dirlo nel rapporto (l'orchestratore aggiorna il piano); un link relativo rotto fra le ADR; una regola di `CLAUDE.md` citata anche in `.claude/skills/` (cercarla e allinearla nello stesso commit).
Fatto quando: l'ADR esiste ed è elencata; le quattro ADR vecchie puntano a lei; `CLAUDE.md` dice le due regole nuove; il controllo dei link della documentazione dentro `scripts/check.sh --rapido` è verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T2 · La copia di craft-libs, solo la chiusura

Perché: WordCraft 0.19.1 dipende da 44 crate di `storytold/craft-libs` presi da git; le dipendenze git sono vietate (`deny.toml`: `unknown-git = "deny"`), quindi servono come copia in `vendor/` con le stesse guardie delle altre.
Tocca: `vendor/craft-libs/` (nuovo: i crate della chiusura, `LICENSE-MIT`, `LICENSE-APACHE`, `NOTICE`, `ATTRIBUTION.md`, `licenses/` se i crate copiati la citano, `rustfmt.toml`, `Cargo.toml` e `Cargo.lock` del workspace della copia, `UPSTREAM.md`, `upstream.lock`, `patches/`), `tools/vendor-craft/motori.mjs`, `Cargo.toml` della radice (solo `exclude`), `.github/workflows/ci.yml` (invarianti, job «motori in vendor», uscita `motori` del job `changes`), `.github/workflows/motori-provenienza.yml` (solo se elenca le copie a mano), `scripts/check.sh` (`vendor_guards`, test dei motori), `.github/scripts/check-engine-boundary.mjs`, la pagina di `docs/` che elenca le copie in `vendor/` (cercare `vendor/gridcraft` in `docs/`), `docs/map/repo.md`.
Non toccare: `vendor/wordcraft` (T4); `vendor/craft-docpath` e `vendor/craft-vectorcraft-format` (restano alla loro revisione); `THIRD_PARTY_NOTICES.md` (nessun crate di Fub usa ancora la copia); `crates/`.
Dipende da: nessuno
Cosa fare:
- La revisione è quella che il `Cargo.lock` di wordcraft v0.19.1 fissa per craft-libs (oggi `93dac78…`: copiare lo sha intero dal lock).
- Misurare la chiusura con `cargo tree` in un checkout di wordcraft v0.19.1 (fuori dal repository) sui crate che Fub userà: `wordcraft-doc`, `-docx`, `-docbin`, `-formats`, `-geom`, `-engine`, `-layout`, `-fonts` e `craft-proof`. Togliere i sottoalberi raggiungibili solo da render, pdf, krilla, font-store, font-catalog, ssip, ui, window, print, mcp-server, update, web-host e web-api. Prima stima (da confermare): cfb, codepage, dds, doc-binary, docx, drawingml, flow, html, image-codecs, jpeg, latex, markdown, math, metadata, metafile, mime, odf, offcrypto, opc, proof, rtf, tiff, wordmodel, xml, zip, più ods, sheet, xls, xlsx solo se `engine` li vuole davvero.
- Scrivere in `UPSTREAM.md` la lista copiata e, per ogni crate escluso, il motivo in una riga; righe e megabyte della copia.
- Voce nuova `craft-libs` in `MOTORI` (`motori.mjs`): repository `https://github.com/storytold/craft-libs`, mirror `https://github.com/Fubeo/craft-libs`, `gestiti` = i crate della chiusura più licenze, `NOTICE`, `ATTRIBUTION.md`, `rustfmt.toml`; `gate`: «la copia è l'upstream più le patch» (`vendor.mjs craft-libs check`), «i test della copia» (`cargo test --manifest-path vendor/craft-libs/Cargo.toml --workspace --locked --no-fail-fast`), «licenze e avvisi» (`cargo deny check`).
- Copiare con `node tools/vendor-craft/vendor.mjs craft-libs update --rev <sha>`. La copia è un workspace a sé col suo `Cargo.lock`, esclusa dalla radice come le altre.
- Patch: `0001` l'avviso del materiale copiato (come la 0001 di wordcraft). `0002` zip solo se `cargo deny check` segnala gli avvisi RUSTSEC-2026-0367/8/9 sulla versione di zip della revisione. Se un crate della chiusura tira dentro un crate escluso per una feature di default, una patch lo mette dietro una feature, scritta in `UPSTREAM.md`.
- Guardie: invarianti di `ci.yml` (`vendor.mjs craft-libs check`), job «motori in vendor» (i test della copia), l'uscita `motori` del job `changes` vede `vendor/craft-libs/**`; in `check.sh` `vendor_guards` e test dei motori; in `check-engine-boundary.mjs` i crate `craft-*` sono ammessi solo nei manifest di `vendor/wordcraft/` e `vendor/craft-libs/` (i proprietari li aggiunge T4).
Dal prototipo: nessuno
Casi limite: un crate senza `license` o con una licenza fuori dalla lista di `deny.toml` → fermarsi e dirlo all'orchestratore (le licenze le decide l'utente); dipendenze solo per `wasm32` (`getrandom` con `wasm_js`, `js-sys`): si copiano come sono, le toglie T7; un `[patch]` o una dipendenza git dentro la copia (vietati: riscriverli come `path` dentro la copia); il mirror `Fubeo/craft-libs` più vecchio della revisione (`vendor.mjs` lo segnala: aggiornarlo è un'azione su GitHub, dirlo nel rapporto); la copia molto grande (dirla in righe e MB nel rapporto).
Fatto quando: `node tools/vendor-craft/vendor.mjs craft-libs check` verde; i test della copia verdi; `cargo deny check` verde; nessun crate di `crates/` cambia; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T3 · Il contratto del pacchetto dei documenti

Perché: worker e host si scambiano i byte del pacchetto .docx; la forma (metadati, intestazione di scrittura, errori tipati, limiti, porta del client) deve esistere prima di chi la usa.
Tocca: `crates/fub-host/src/document_package.rs` (nuovo), `crates/fub-host/src/lib.rs` (il `mod` e gli export), `crates/fub-host/src/session.rs` (solo la variante `DocumentText::Package`), `crates/fub-host/tests/ts_document_package.rs` (nuovo), `apps/client/src/__fixtures__/document-package.json` (nuovo, generato), `apps/client/src/host/contract-commands.ts` (solo l'unione `DocumentText`), `apps/client/src/host/contract-documents.ts` (nuovo), `apps/client/src/host/contract-documents.test.ts` (nuovo), `apps/client/src/host/fake-document-package.ts` (nuovo), `apps/client/src/host/fake-document-package.test.ts` (nuovo), `docs/reference/ipc-contract.md`.
Non toccare: `crates/fub-app/src/ipc/` e i permessi (T16); `apps/client/src/host/ipc.ts` e `host/fake.ts` (T16); `crates/fub-app/tests/ts_mirror_app.rs` e `host/mirror.test.ts` (al loro tetto di righe: per questo il test di specchio è nuovo); la logica di `session.rs`.
Dipende da: nessuno
Cosa fare:
- In `document_package.rs`, con serde e `rename_all = "snake_case"`:
  - `PackageMeta { v: 1, format: PackageFormat, readonly: Option<ReadOnlyReason>, missing: Vec<String>, lang: Option<String>, body_only: bool, size: u32 }`; `PackageFormat` = `docx | odt | rtf | doc`; `ReadOnlyReason` = `import` (rtf, doc), `protected`, `lossy` (preservazione), con lo stesso significato dei motivi di blocco di oggi.
  - `DocumentWriteHeader { id: String, base: String, vault: Option<String>, open: Option<String>, create: bool }`; nome dell'intestazione HTTP: `x-fub-document-write`. `base` è la revisione `u64` scritta come stringa.
  - `DocumentPackageError`, con tag `kind`: `conflict { current: String }`, `locked { reason: ReadOnlyReason }`, `too_large { limit: u32 }`, `unreadable_package`, `lossy { parts: Vec<String> }`, `exists`.
  - Costanti: `PACKAGE_MAX_BYTES = 256 MiB`, `DRAFT_PACKAGE_MAX_BYTES = 64 MiB`, `DRAFT_HEADER = "fub-docx-pacchetto"`, `DRAFT_VERSION = 1`, `MISSING_MAX = 64` (oltre, l'ultima voce è «…»).
  - `DocumentText::Package` (`"package"`) accanto a `Source` e `GridJournal`.
- Il test di specchio nuovo scrive un campione di ogni forma (un meta per formato, un'intestazione con e senza `create`, ogni errore) in `document-package.json` con `UPDATE_MIRROR=1` e lo confronta byte per byte senza; stesso meccanismo e stesse parole di `ts_mirror_app.rs`.
- In `contract-documents.ts`: gli stessi tipi in TypeScript; le guardie `isPackageMeta`, `isDocumentPackageError` (un `kind` sconosciuto si legge come `unreadable_package`); la porta:
  ```ts
  export interface DocumentPackagePort {
    readPackage(id: string, open: string, vault?: string): Promise<{ meta: PackageMeta; bytes: Uint8Array }>;
    writePackage(header: DocumentWriteHeader, bytes: Uint8Array): Promise<{ revision: string }>;
    saveDraft(id: string, base: string, bytes: Uint8Array, vault?: string): Promise<void>;
    readDraftPackage(id: string, vault?: string): Promise<{ base: string; at: string; bytes: Uint8Array } | null>;
  }
  export interface DocumentAssetPort {
    readFont(family: string, bold: boolean, italic: boolean): Promise<Uint8Array | null>;
    readRendition(id: string, open: string, part: string, vault?: string): Promise<Uint8Array | null>;
  }
  ```
- `contract-documents.test.ts` legge la fixture e la fa passare dalle guardie.
- `fake-document-package.ts`: le due porte in memoria (file come byte, revisioni, `conflict` su una base vecchia, `exists` con `create`, `too_large` oltre il tetto, `locked` per rtf e doc, un carattere e una resa finti). Il test copre ogni errore. Esporta anche `fakeDocumentPackageApi(state)`, che T16 spalma nell'`api` di `host/fake.ts`.
- `ipc-contract.md`: una sezione nuova «Il pacchetto dei documenti» con le forme, i limiti e gli errori. I comandi li aggiunge alla tabella chi li crea (T16, T18, T22).
Dal prototipo: nessuno
Casi limite: intestazione JSON malformata o con campi in più (rifiutata, tipata); `base` non numerica; `size` al tetto esatto e uno sopra; `lang` vuota (= nessuna); `missing` con centinaia di voci; un `kind` d'errore sconosciuto; la differenza fra «nessuna bozza» (`null`) e un errore.
Fatto quando: il test di specchio fallisce se una forma Rust cambia senza rigenerare la fixture; i test TS della fixture e del finto sono verdi; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido (+ `cargo test -p fub-host --test ts_document_package`)
Stato: [ ] da fare

## T4 · WordCraft 0.19.1 nella copia e negli adattatori

Perché: la copia di oggi è la v0.10.0; il motore del worker è la v0.19.1, e due versioni di WordCraft insieme sono vietate (`librerie_doppie` può solo scendere). Gli adattatori di Fub passano alla 0.19.1 senza cambiare quello che vede l'utente.
Tocca: `vendor/wordcraft/` (crate `geom`, `doc`, `docx`, `docbin`, `formats`; `proof` esce perché ora è `craft-proof`; `UPSTREAM.md`, `upstream.lock`, `patches/`, `Cargo.toml`, `Cargo.lock`), `vendor/craft-libs/patches/`, `vendor/craft-libs/UPSTREAM.md`, `vendor/craft-libs/upstream.lock`, `tools/vendor-craft/motori.mjs` (`gestiti` e `gate` di wordcraft), `Cargo.toml` della radice (`[workspace.dependencies]`), `Cargo.lock`, `crates/fub-format-rich/` (sorgenti, test, `Cargo.toml`), `crates/fub-features/src/proof.rs` e `crates/fub-features/Cargo.toml`, i test di `crates/fub-host/tests/` che nominano WordCraft, `crates/fub-abi/tests/dependency_invariant.rs` (`WORDCRAFT_OWNERS`), `.github/scripts/check-engine-boundary.mjs`, `docs/reference/budgets.json` (solo se `librerie_doppie` scende).
Non toccare: `apps/client/`; `crates/fub-app/src/ipc/`; `tools/motori-prova/` (fuori dal workspace, resta alla sua revisione); il comportamento visibile: la proiezione v4 e le sue fixture (`ts_projection`, `ts_bench`) restano uguali, salvo differenze scritte.
Dipende da: T2
Cosa fare:
- `node tools/vendor-craft/vendor.mjs wordcraft update --tag v0.19.1`. `gestiti`: `crates/geom`, `crates/doc`, `crates/docx`, `crates/docbin`, `crates/formats`, licenze, `NOTICE`, `rustfmt.toml`; i dizionari e la sillabazione stanno dove li tiene la 0.19.1 (in `craft-proof` o in `assets/`): seguirli.
- Una patch di wordcraft (`0006 dipendenze-dalla-copia`) riscrive ogni dipendenza `git = "…craft-libs"` in `path = "../craft-libs/crates/<nome>"`. Le patch 0001 (avviso) e 0002 (zip, solo se serve ancora) restano; le vecchie 0003, 0004 e 0005 escono da `vendor/wordcraft/patches/`.
- Rifare le tre patch sopra craft-libs, in `vendor/craft-libs/patches/` con la loro voce in `UPSTREAM.md`:
  - `0003` impostazioni tenute senza padrone (`SETTINGS_ORIG`) in craft-docx;
  - `0004` inchiostro e SVG in craft-docx: il modulo `ink` con `INK_URI`, `INK_REL`, `INKML_CONTENT_TYPE`, `SVG_EXT`, `SVG_NS`, `SVG_PICTURES`, `MAX_INK_BYTES` (16 MiB), `EMBEDDED_PARTS`, `ink_markup`, `svg_of`, `new_svg_picture`;
  - `0005` dizionari liberabili in craft-proof (`release_*`, `loaded_*_bytes`).
- Adattare i 32 file di `fub-format-rich`: i tipi del modello sono in sottomoduli (OBJ in `para/run.rs`, NoteKind in `para/inline_kinds.rs`, GraphicKind in `graphic.rs`, HeaderSet/SectionStart/NumFormat in `section.rs`, ListKind in `numbering.rs`, MAX_COLS in `table.rs`, Rgb in `props/color.rs`, NumRef in `props/para_props.rs`, Wrap in `para/float.rs`, para_block in `compare.rs`, PartKind in `parts.rs`); `formats` ha `import`, `import_on`, `export`, `export_with`, `odt`, `rtf`.
- Adattare `fub-features/src/proof.rs` all'API di craft-proof (`custom_word`, `check_text_with`, `check_grammar_in`, `has_dictionary`, `release_*`, `loaded_*_bytes`, `normalize_tag`, `add_word`, `suggest_in`) e i test di `fub-host`.
- `[workspace.dependencies]`: `wordcraft-*` alla 0.19.1 col `path`; i `craft-*` che gli adattatori nominano direttamente (almeno `craft-proof`).
- `WORDCRAFT_OWNERS`: i nomi `craft-*` hanno gli stessi proprietari dei `wordcraft-*`, senza far crescere il file (al tetto di 1603 righe: compattare l'elenco).
- `check-engine-boundary.mjs`: i `craft-*` ammessi negli stessi manifest dei `wordcraft-*`.
- `librerie_doppie` resta ≤ 55: una versione doppia nuova si allinea con una patch nella copia, mai alzando il numero.
- Il corpus (`crates/fub-format-rich/tests/corpus/`) si rigenera con `UPDATE_CORPUS=1` solo per differenze spiegate una per una in `UPSTREAM.md` («Perdite note») e nel rapporto.
- È un task grande: l'orchestratore può chiamare prima un progettista, o dividerlo in «copia e patch» e «adattatori».
Dal prototipo: nessuno
Casi limite: una perdita nuova del codec 0.19.1 su un file del corpus (deve bloccare la riscrittura con un test di preservazione, mai perdere in silenzio); un tag di lingua che craft-proof scrive diverso; un `.doc` cifrato del corpus; un dizionario che non si libera più; il tempo di compilazione (dirlo nel rapporto se cresce di molto).
Fatto quando: `cargo test -p fub-format-rich`, `-p fub-features` e `-p fub-host` verdi; `vendor.mjs wordcraft check` e `vendor.mjs craft-libs check` verdi; `cargo deny check` verde; `librerie_doppie` ≤ 55; le fixture della proiezione uguali o con le differenze scritte; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T5 · Il tema: tre pezzi nuovi in una volta

Perché: l'aspetto viene tutto dal prototipo; portarlo in una volta sola dà ai task del DOM classi e attributi già vestiti, e tiene il presidio del tema verde a ogni passo.
Tocca: `apps/client/src/theme/scrittoio/skin/ufficio.css`, `skin/astuccio.css`, `skin/docx.css` (nuovi), `anatomia/ufficio.ts`, `anatomia/astuccio.ts`, `anatomia/docx.ts` (nuovi), `anatomia.ts`, `skin/order.ts`, `skin-text.ts`, `structure/docx.css` (nuovo), `structure/order.ts`, `skin.css` e `structure.css` (generati), `apps/client/src/editors/documenti/attrs.ts` (nuovo), `apps/client/src/kit/office-bar/attrs.ts` (nuovo), `apps/client/src/kit/pen-case/attrs.ts` (nuovo).
Non toccare: `skin/rich.css` e `anatomia/rich.ts` (li riduce T33); `foundation.css` (si usano i token che ha); le classi `pdv-*`; il DOM.
Dipende da: nessuno
Cosa fare:
- Spostare il CSS del prototipo, non riscriverlo:
  - in `skin/ufficio.css`: `PLAN-ui/src/office.css`, `graph.css` righe 3-16 e 35 (`.gbar`, `.gb`, `.gsep`), `pdf.css` righe 21-32 con `.pdv-z*` rinominate `.of-z*`;
  - in `skin/astuccio.css`: `pdf.css` righe 81-90 e 129-167 (`.pdk*`) e tutto `ink.css`;
  - in `skin/docx.css`: tutto `docx.css` e `graph.css` righe 139-143 (`.tog`).
- Ogni token del prototipo diventa il token di `foundation.css` con lo stesso ruolo; un token che manca usa il più vicino, con la differenza scritta.
- Il vocabolario della pelle (sanitize, tema 2): `container*`, `touch-action`, `mix-blend-mode`, `contain`, `-webkit-user-select`, `stroke-opacity` vanno in `structure/docx.css`, che vale per i tre pezzi; `quotes` si toglie; il cursore della gomma (un `url()` nel prototipo) diventa il cursore di sistema `crosshair`. Ogni spostamento è una differenza scritta.
- Una regola che nomina classi di due pezzi (es. `ink.css:8`, `.pdv[data-paper="notte"] .ink-live[data-pen="hi"], .dx[data-ink="dark"] .ink-live[data-pen="hi"]`) si riscrive con un genitore fatto di soli attributi (`[data-paper="notte"] .ink-live[data-pen="hi"]`, `[data-ink="dark"] .ink-live[data-pen="hi"]`) o con una proprietà personalizzata; differenza scritta.
- `anatomia/<pezzo>.ts` (come `anatomia/rich.ts`): gli hook sono esattamente le classi del CSS del pezzo; nessuna classe in due pezzi; gli stati ammessi; i livelli: carta e pagina dipinta = contenuto (sotto `CONTENT_GATE`); cursore, selezione, segni, maniglie, inchiostro vivo = segno; barre, pannelli, moduli = cornice.
- `anatomia.ts` raccoglie i tre moduli; `skin/order.ts` e `structure/order.ts` li mettono dopo `rich`; `skin-text.ts` li aggiunge a `EDITORS_SKIN`.
- I tre `attrs.ts`: costanti dei nomi degli attributi della tabella «Chi scrive ogni attributo», con l'unione dei valori ammessi. Forma:
  ```ts
  /** Gli attributi che `skin/docx.css` veste: chi li scrive usa queste costanti. */
  export const DX_ATTR = { mode: "mode", ink: "ink", paper: "paper", cur: "cur", guides: "guides", loading: "loading", broken: "broken", k: "k", on: "on", h: "h", done: "done", paged: "paged", auto: "auto", tool: "tool", drag: "drag", dxk: "dxk", dxAcc: "dxAcc", dxRej: "dxRej", dxDrop: "dxDrop" } as const;
  export type DxMode = "pagina" | "scrittura" | "lettura";
  ```
  (i valori di ogni unione si leggono dal CSS del prototipo).
- Rigenerare con `npm run theme:generate && npm run theme:verify`.
- Scrivere nel rapporto l'elenco delle differenze, una riga ciascuna col motivo.
Dal prototipo: `office.css`; `graph.css` righe 3-16, 35, 139-143; `pdf.css` righe 21-32, 81-90, 129-167; `ink.css`; `docx.css`.
Casi limite: un selettore con un id, un tag o una classe propria dell'artifact (`body`, `#app`, `.pane` del simulatore) → riscritto sul contenitore che l'app avrà, scritto; una proprietà calcolata dal JS nel prototipo (stile in linea) → custom property sul contenitore, mai `style=`; una `@keyframes` che esiste già col suo nome in un altro pezzo; le regole di moto ridotto (`prefers-reduced-motion`) che vanno conservate; il tema scuro (`dark.css` del prototipo) che diventa token.
Fatto quando: i test di `apps/client/src/theme/scrittoio/anatomia.test.ts` verdi (classi = hook, nessun doppione, ogni `[data-*` ha uno scrittore, ordine, livelli); `npm run theme:verify` verde; i valori calcolati di ogni regola in chiaro e in scuro uguali a quelli del prototipo salvo le differenze scritte (si verificano davvero coi pezzi vivi da T9 in poi, area per area); `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T6 · La mappa della conformità e l'impalcatura del moto

Perché: ogni task grafico deve poter confrontare i suoi stili calcolati con quelli del simulatore, in chiaro e in scuro; e ogni file che fa partire un moto deve trovare il suo posto nel banco del moto senza che due task tocchino lo stesso file.
Tocca: `apps/client/bench/conformita/mappa-documenti.mjs` (nuovo), `apps/client/bench/conformita/documenti/` (nuovo: un file per area), `apps/client/bench/conformita/documenti.json` (nuovo, generato da `estrai.mjs`), `apps/client/bench/conformita/eccezioni-documenti.json` (nuovo), `apps/client/bench/motion-rules-documenti.mjs` (nuovo), `apps/client/bench/moto-documenti/` (nuovo: un file per area), `apps/client/bench/motion-rules.mjs` (due righe, saldo ≤ 0), `apps/client/bench/motion.test.ts` (la cartella dei sorgenti guardati).
Non toccare: `mappa-editor.mjs`, `mappa-disegno-completo.mjs` e le loro eccezioni; `verifica.mjs` ed `estrai.mjs` salvo un bisogno vero del simulatore (scritto); le scene dell'app.
Dipende da: nessuno (legge il simulatore dal ramo `piano/docx-wordcraft`)
Cosa fare:
- `mappa-documenti.mjs` come `mappa-disegno-completo.mjs` (la cui intestazione spiega ogni campo): `PROTOTIPO = { nome: "documenti", ramo: "piano/docx-wordcraft", file: "PLAN-ui/fub-simulatore.html", radice, comandi }`. Il simulatore si pilota da `window.__fub.show(<scena>)`, `window.__fub.DX` e `window.__fub.dxApi`, come fanno `PLAN-ui/scene/*.mjs` e `PLAN-ui/t.mjs`; luce e larghezza come in `t.mjs`.
- `TRADUZIONI`: i token del simulatore verso quelli di Fub (`PLAN-ui/src/tokens.css` e `dark.css` → `foundation.css`).
- `STATI`: chiaro e scuro a 1280 px, e la larghezza stretta della scena `dxstretto`.
- Le aree, ognuna in `documenti/<area>.mjs` con `attende: "Tn"` su ogni pezzo: `ufficio` (T9), `moduli` (T11), `astuccio` (T12), `pdf` (T15), `pagina` (T21), `schede` (T23), `immissione` (T24), `stati` (T25), `oggetti` (T26), `barra` (T27), `viste` (T28), `pannelli` (T29), `inchiostro` (T30), `correttore` (T31). Per ogni pezzo: il selettore del simulatore (es. `.pane[data-focus] .of-tab[data-sec=…]`, `[data-dxk=…]`, `.dx-stage`), la scena dell'app (le aree `ufficio`, `moduli` e `astuccio` stanno sulla pagina del kit, scena `kit-documenti`, che nasce con T9; le altre su scene `documenti-*` che nascono coi loro task), il selettore dell'app (il DOM che il task costruirà: classi del prototipo, attributi di `attrs.ts`) e le proprietà da confrontare.
- Generare `documenti.json` con `estrai.mjs`; `eccezioni-documenti.json` parte con le differenze già decise (`.pdv-z*` → `.of-z*`, i caratteri del simulatore, le proprietà spostate in struttura da T5, il pulsante «Cita nella nota» della `.of-mini` che l'app non ha), ognuna col motivo.
- Il moto: `motion-rules-documenti.mjs` importa da `moto-documenti/<area>.mjs` (`ufficio`, `astuccio`, `pagina`, `schede`, `immissione`, `stati`, `oggetti`, `barra`, `viste`, `pannelli`, `inchiostro`; ognuno esporta `CHOREOGRAPHIES = []` e `UNCOVERED = []`) e li concatena; `motion-rules.mjs` li aggiunge ai suoi elenchi (saldo di righe ≤ 0: è al tetto di 1621). In `motion.test.ts` i sorgenti guardati comprendono `src/editors/documenti/**`, `src/kit/office-bar/**`, `src/kit/pen-case/**`.
Dal prototipo: le scene `PLAN-ui/scene/scena-ufficio.mjs`, `scena-dxk.mjs`, `scena-dx31.mjs`, `scena-pdf.mjs` (per sapere come portare il simulatore in ogni stato).
Casi limite: un pezzo che nel simulatore esiste solo dopo un gesto (popover aperto, lazo attivo) → il gesto nei `comandi` della vista; un pezzo animato (si legge a riposo); un pezzo dipinto sulla tela (non si confronta: si confronta la sua cornice DOM); il simulatore che cambia dopo questa mappa (rigenerare `documenti.json` e dirlo).
Fatto quando: `npm run bench:conformita -- --prototipo=documenti` dice tutti i pezzi «in attesa» e nessun errore; con `--attese` legge i valori del simulatore per ogni pezzo; `npx vitest run bench/motion.test.ts` verde; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido (+ `npx vitest run bench/motion.test.ts bench/conformita/confronto.test.ts`)
Stato: [ ] da fare

## T7 · Il motore pronto per il client

Perché: il worker usa `engine`, `layout` e `fonts`, che oggi tirano dentro rendering nativo, PDF, orologio e numeri casuali di JavaScript; il modulo deve compilare per `wasm32-unknown-unknown` senza nessun import.
Tocca: `vendor/wordcraft/` (crate `engine`, `layout`, `fonts` aggiunti; `patches/`, `UPSTREAM.md`, `upstream.lock`, `Cargo.toml`, `Cargo.lock`), `vendor/craft-libs/patches/`, `vendor/craft-libs/UPSTREAM.md`, `vendor/craft-libs/upstream.lock`, `tools/vendor-craft/motori.mjs` (`gestiti` di wordcraft).
Non toccare: `crates/` (il ponte è T13); `Cargo.toml` e `Cargo.lock` della radice; `ui-egui`, `render`, `pdf` di WordCraft (non si copiano).
Dipende da: T4
Cosa fare:
- Aggiungere `crates/engine`, `crates/layout`, `crates/fonts` a `gestiti`, più gli `assets/` che usano davvero.
- Patch di wordcraft:
  - una feature `native` (di default accesa) che mette dietro di sé render, pdf, krilla e image in `engine`;
  - orologio e fuso orario passati come argomenti al posto di `js-sys` (`engine` `cmd.rs` per data e ora inserite, `layout` per i campi DATE e TIME);
  - correttore spento di default (`engine/src/packs.rs:57`, `spelling: false`);
  - i caratteri inclusi del crate `fonts` (Source Sans 3, Source Serif 4, Inter, JetBrains Mono) dietro una feature `bundled`, di default accesa; il client compila senza.
- Patch di craft-libs: `getrandom` e `js-sys` fuori da `wasm32` in `odf` e `offcrypto` (nel client non si cifra: la cifratura sta dietro una feature); `zip` senza `getrandom` 0.4 (senza le feature che lo vogliono).
- Allineare alle versioni del `Cargo.lock` di Fub, dove si può, le dipendenze di crates.io che `engine`, `layout` e `fonts` portano: quando T13 mette il ponte nel workspace, `librerie_doppie` deve restare ≤ 55. Scrivere nel rapporto quante versioni doppie aggiungerebbe il ponte.
Dal prototipo: nessuno
Casi limite: una dipendenza che chiede `wasm-bindgen` solo per una feature di default di un crate di crates.io; il tempo (`std::time::SystemTime::now` in wasm32 va in panico: va trovato e passato come argomento); un `HashMap` con seme casuale (`RandomState` non usa import in wasm32-unknown-unknown, ma va verificato); i test nativi del motore con la feature `native` che devono restare verdi.
Fatto quando: `cargo build --manifest-path vendor/wordcraft/Cargo.toml -p wordcraft-engine -p wordcraft-layout -p wordcraft-fonts --no-default-features --target wasm32-unknown-unknown --release` riesce; `cargo tree` con lo stesso target non mostra `js-sys`, `wasm-bindgen` né `getrandom`; `cargo test --manifest-path vendor/wordcraft/Cargo.toml --workspace --locked` verde; i due `vendor.mjs check` verdi; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T8 · I caratteri gemelli

Perché: un .docx scritto con Calibri o Times New Roman deve andare a capo come in Word anche dove quei caratteri non ci sono; i gemelli metrici hanno le stesse larghezze.
Tocca: `apps/client/public/fonts/documenti/` (nuovo: i TTF, i testi delle licenze, `PROVENIENZA.md`), `THIRD_PARTY_NOTICES.md` (una sezione), `apps/client/src/editors/documenti/fonts/twins.ts` (nuovo), `apps/client/src/editors/documenti/fonts/twins.test.ts` (nuovo), `docs/reference/budgets.json` (solo se ha un tetto sul peso della cartella pubblica).
Non toccare: i caratteri già in `apps/client/public/fonts/` (il loro buco di licenze è fuori scope: lo si segnala); `editors/rich/`.
Dipende da: nessuno
Cosa fare:
- Scaricare dalle fonti ufficiali, a una versione fissa, i quattro stili (normale, grassetto, corsivo, grassetto corsivo) di Carlito, Caladea, Liberation Sans, Liberation Serif, Liberation Mono (Liberation 2.x), in TTF: lo stesso file serve al motore e a `FontFace`. In `PROVENIENZA.md`: URL, versione, data, sha256 di ogni file, licenza.
- `twins.ts`: la tabella dei gemelli (Calibri → Carlito, Cambria → Caladea, Arial e Helvetica → Liberation Sans, Times New Roman → Liberation Serif, Courier New → Liberation Mono), il confronto dei nomi senza maiuscole e spazi finali, e `loadTwin(family, bold, italic): Promise<Uint8Array | null>` che scarica il file solo alla prima richiesta e lo tiene in memoria.
- Il test copre la tabella, la normalizzazione dei nomi, uno stile che manca (ripiego sul normale) e il fatto che due richieste uguali scaricano una volta.
Dal prototipo: nessuno
Casi limite: un nome di famiglia con varianti («Calibri Light», «Arial Narrow»: nessun gemello, `null`); una richiesta che fallisce (nessuna cache dell'errore, nuovo tentativo alla richiesta dopo); due richieste in volo per lo stesso file; il peso (circa 10 MB in tutto: scritto nel rapporto, scaricati solo quando un documento li chiede).
Fatto quando: i file ci sono con licenze e impronte; il test di `twins.ts` verde; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido (+ `npx vitest run src/editors/documenti/fonts/twins.test.ts`)
Stato: [ ] da fare

## T9 · La barra dell'ufficio nel kit

Perché: la barra `.of-bar` del simulatore (schede, gruppi, popover, colori, zoom) serve all'editor dei documenti ed è fatta per essere un pezzo del kit riusabile.
Tocca: `apps/client/src/kit/office-bar/` (nuovo, tranne `attrs.ts`: `bar.ts`, `popover.ts`, `list.ts`, `colors.ts`, `zoom-box.ts`, `night.ts`, `palettes.ts`, `strings.ts`, `icons.ts`, `index.ts` e i loro test), `apps/client/bench/kit.ts` (gli import delle sezioni dei documenti), `apps/client/bench/kit-documenti.ts` (nuovo: monta le tre sezioni), `apps/client/bench/kit-documenti/ufficio.ts` (nuovo), `apps/client/bench/kit-documenti/moduli.ts` e `apps/client/bench/kit-documenti/astuccio.ts` (nuovi, vuoti: ognuno esporta una funzione che non mostra niente; li riempiono T11 e T12), `apps/client/bench/scene/altre-pagine.mjs` (la scena `kit-documenti`), `apps/client/bench/conformita/documenti/ufficio.mjs`, `apps/client/bench/moto-documenti/ufficio.mjs`, `apps/client/src/ui/icon-names.test.ts` (il registratore nuovo in `REGISTRARS` e nell'import), `apps/client/theme/author/icon-names.json`, `apps/client/theme/author/README.md` (generato).
Non toccare: `kit/ribbon/` (riallinearlo è fuori scope); `kit/popover.ts` e `kit/color/` (si usano, non si cambiano); il tema e `kit/office-bar/attrs.ts` (T5).
Dipende da: T5, T6
Cosa fare:
- Portare `PLAN-ui/src/office.js` in TypeScript: `ofBar(spec)` costruisce `.of-bar` con schede (`.of-tab[data-sec]`), gruppi, pulsanti `.gb`, separatori `.gsep`; `ofPop*` per i menu (sopra `kit/popover.ts` se fa la stessa cosa, sennò spiegato); `ofList`; `ofColors` (sopra `kit/color/` dove coincide); `ofZoomBox` (`.of-z*`); `ofNight`; le tavolozze `OF_INK`, `OF_MARK`, `OF_FILL`; `OF_TIGHT` (la barra si stringe: `data-tight`, `data-slim`).
- Lo `spec` è tipato (scheda, gruppo, comando con id stabile, icona, etichetta, stato attivo/disattivo, scorciatoia); la barra non conosce i documenti: riceve lo spec e manda il comando scelto a una funzione.
- Tastiera: frecce fra le schede e dentro un gruppo (tabindex mobile), Invio e Spazio eseguono una volta sola, Esc chiude il popover e torna al pulsante; ruoli ARIA `tablist`, `toolbar`, `menu`.
- Testi nel catalogo del modulo.
- Icone: quelle di `src/icons.js` che la barra usa e `ui/icons.ts` non ha, in `kit/office-bar/icons.ts` con `registerIcon`, comprese quelle che serviranno ai moduli di T11 (allineamenti, elenchi). Un nome già registrato da un altro modulo (es. `editors/rich/icons.ts`, che resta fino a T33) non si registra due volte: nome nuovo con prefisso `of-`. Il registratore entra in `icon-names.test.ts` e i nomi in `icon-names.json`; `npm run theme:generate` rifà il README.
- Ogni attributo di `office.css` scritto con le costanti di `attrs.ts`.
- La pagina del kit mostra la barra in tutti i suoi stati (normale, stretta, sottile, popover aperto, colori, zoom) con la query `documenti` (come `kit-lingua`); scena `kit-documenti`.
- Togliere `attende` dai pezzi di `conformita/documenti/ufficio.mjs`; se la barra fa partire un moto, la sua coreografia in `moto-documenti/ufficio.mjs`.
Dal prototipo: `PLAN-ui/src/office.js`, `office.css`; i pezzi `.of-*`, `.gbar`, `.gb`, `.gsep`, `.of-z*`.
Casi limite: barra più larga della finestra (si stringe, poi scorre, mai a capo); un'etichetta lunghissima in inglese; una scheda senza comandi attivi; doppio Invio veloce; il popover aperto quando la barra si smonta (si chiude, nessun ascoltatore resta); fuoco dopo la chiusura; tema scuro; un nome d'icona già registrato da un altro modulo (`registerIcon` lancia e `icon-names.test.ts` fallisce: si cambia nome, mai si toglie l'altro).
Fatto quando: i test della barra verdi (spec → DOM, tastiera, un'esecuzione per Invio/Spazio, smontaggio senza ascoltatori); `npm run bench:conformita -- --prototipo=documenti --only=ufficio` verde in chiaro e in scuro; scena `kit-documenti` guardata nelle due luci e stretta; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T10 · L'inchiostro sul disco

Perché: l'inchiostro nuovo è una forma libera del motore; per tornare modificabile con la stessa penna, pressione e tempo deve portare con sé dati che Word ignora senza perderli.
Tocca: `vendor/craft-libs/patches/` (craft-wordmodel e craft-docx), `vendor/craft-libs/UPSTREAM.md`, `vendor/craft-libs/upstream.lock`, `vendor/wordcraft/patches/` (crate `doc`: il modello e `model_bridge.rs`), `vendor/wordcraft/UPSTREAM.md`, `vendor/wordcraft/upstream.lock`, `crates/fub-format-rich/` (solo correzioni di compilazione dove un `Freeform` si costruisce).
Non toccare: `crates/fub-ink/` (si usa da T13 e T14, non cambia); il ponte (T13); l'innesto (T14).
Dipende da: T7
Cosa fare:
- craft-wordmodel: `Freeform` riceve due campi opzionali opachi, `brush: Option<String>` (la grammatica `fub:brush`) e `samples: Option<String>` (la stringa a delta `fub:ink`), con tetti (stessi limiti di `MAX_POINTS` 5000 e `MAX_PATHS` 256; stringa massima 1 MiB).
- craft-docx: legge e scrive i due campi da e verso `a:extLst/a:ext uri="https://fubeo.github.io/ns/ink/1"` della forma, in un namespace `fub`; un'estensione sconosciuta o rotta si ignora senza errore.
- craft-docx: un aggancio opzionale per l'InkML, sullo stampo di `ChunkImporter` (`pub type ChunkImporter<'a> = &'a dyn Fn(&AltChunk) -> Option<Document>` con `ReadOptions { password, chunks }`): `ReadOptions.ink: Option<InkImporter>` riceve i byte di ogni parte InkML di un `w14:contentPart` e può restituire forme libere. Senza aggancio, l'InkML resta opaco come oggi.
- craft-docx: la forma libera nata da un InkML e non modificata tiene il markup originale e lo riscrive com'era.
- craft-docx: un aggancio opzionale per il PNG di ripiego delle immagini SVG (`asvg:svgBlip`): chi scrive può dare una funzione SVG → PNG; senza, il PNG che c'era resta.
- wordcraft `doc`: lo stesso nel modello e in `model_bridge.rs`.
- Test nella copia: andata e ritorno di una forma con l'estensione, l'estensione ignorata da un lettore senza la patch, il markup InkML non toccato riscritto uguale.
Dal prototipo: nessuno
Casi limite: `samples` più lunga del tetto (si scarta la stringa, la forma resta); una penna sconosciuta in `brush` (si legge come biro); Word che apre e salva il file (può togliere l'estensione: l'inchiostro resta visibile come forma; scritto in `UPSTREAM.md` come comportamento noto); un InkML enorme (oltre `MAX_INK_BYTES` resta opaco).
Fatto quando: i test nuovi della copia verdi; i test di `fub-format-rich` verdi; i due `vendor.mjs check` verdi; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T11 · I moduli: stili ed equazioni

Perché: «Modifica stile», «Nuovo stile» e l'editor delle equazioni sono moduli del simulatore che la barra apre; servono pronti e provati prima della barra.
Tocca: `apps/client/src/editors/documenti/forms/` (nuovo: `style-list.ts`, `style-form.ts`, `equation-form.ts`, `toggle.ts`, `strings.ts`, `index.ts` e i loro test), `apps/client/bench/kit-documenti/moduli.ts`, `apps/client/bench/conformita/documenti/moduli.mjs`.
Non toccare: il tema e gli `attrs.ts`; `kit/office-bar/` (si usa); `bench/kit.ts`, `bench/kit-documenti.ts` e `altre-pagine.mjs` (li ha già preparati T9).
Dipende da: T5, T6, T9
Cosa fare:
- `style-list.ts`: l'elenco degli stili (anteprima con il carattere e la misura dello stile, raggruppati: paragrafo, carattere, tabella), dati passati da fuori come oggetti tipati.
- `style-form.ts` da `dxStyleForm`: nome, basato su, stile seguente, carattere, misura, grassetto, corsivo, colore (`ofColors`), allineamento, spaziature, rientri, «aggiorna da solo» (`.tog`, `data-auto`); restituisce un oggetto tipato o «annulla».
- `equation-form.ts` da `dxEqEdit` e `DX_EQ_KEYS`: la sintassi lineare, la tastiera dei simboli, le frazioni; restituisce il testo lineare dell'equazione (il motore la converte).
- `toggle.ts`: l'interruttore `.tog`.
- Testi nel catalogo; ogni attributo con `DX_ATTR`. Icone: solo nomi di `ui/icons.ts` e di `kit/office-bar/icons.ts` (T9), nessun registratore nuovo (il test delle icone lo tocca T12 in questa ondata); un'icona che manca va nel rapporto.
- La sezione della pagina del kit mostra i tre moduli aperti con dati d'esempio.
- Togliere `attende` dai pezzi di `conformita/documenti/moduli.mjs`.
Dal prototipo: `PLAN-ui/src/docx-cmd.js` (dxStyleForm, dxEqEdit, DX_EQ_KEYS), `docx.css` (stili e modulo, equazione, `.tog`), scene `dx31eq`, `dx31stile`.
Casi limite: nome di stile vuoto o già usato (errore nel campo, non si chiude); stile basato su sé stesso (vietato); misura fuori dai limiti (1-1638 pt); equazione vuota; frazione annidata; Esc e Invio; fuoco intrappolato nel modulo e restituito all'apertura; lettori di schermo (etichette dei campi).
Fatto quando: i test dei moduli verdi (dati → campi, convalida, risultato tipato, annulla); `npm run bench:conformita -- --prototipo=documenti --only=moduli` verde in chiaro e in scuro; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T12 · L'astuccio nel kit

Perché: lo stesso astuccio ricco (7 penne più le salvate, larghezze, colori, lazo, gomma) serve ai documenti e ai PDF; va scritto una volta.
Tocca: `apps/client/src/kit/pen-case/` (nuovo, tranne `attrs.ts`: `pen-case.ts`, `paint.ts`, `live.ts`, `hold.ts`, `play.ts`, `selection-bar.ts`, `saved.ts`, `strings.ts`, `icons.ts`, `index.ts` e i loro test), `apps/client/src/ink/shape.ts` (nuovo, spostato da `editors/rich/ink-shape.ts`) e il suo test, `apps/client/src/ink/pens.ts` (solo se serve una costante), `apps/client/src/editors/rich/ink.ts` (solo l'import di `ink-shape`), `apps/client/src/editors/rich/ink-shape.ts` (tolto), `apps/client/bench/kit-documenti/astuccio.ts`, `apps/client/bench/conformita/documenti/astuccio.mjs`, `apps/client/bench/moto-documenti/astuccio.mjs`, `apps/client/src/ui/icon-names.test.ts` (il registratore nuovo), `apps/client/theme/author/icon-names.json`, `apps/client/theme/author/README.md` (generato).
Non toccare: il tema e gli `attrs.ts`; `editors/spatial/` (T15); `src/ink/{brush,outline,geometry,palette,sample}.ts` salvo un bisogno scritto; le chiavi `draw.pens` e `canvas.pen`; `bench/kit.ts`, `bench/kit-documenti.ts` e `altre-pagine.mjs` (li ha già preparati T9).
Dipende da: T5, T6, T9
Cosa fare:
- Le parti pure in `src/ink/`: `shape.ts` (inkShape, la forma riconosciuta tenendo ferma la penna); le parti di `ink-core.js` che fanno conti si appoggiano a quelle che `src/ink/` ha già (`brush`, `outline`, `pens`, `palette`): non si duplica la matematica.
- Le penne del simulatore sulle penne di Fub: biro → ballpoint, stilo → fountain, pennello → brush, pennarello → marker, matita → pencil, calli → calligraphy, hi → highlighter; larghezze `INK_W`, trasparenze `INK_ALPHA`, la mano `INK_HAND`.
- In `kit/pen-case/`: `pen-case.ts` (l'astuccio `.pdk` e la striscia laterale di 68 px da `dxkMake`, `dxkPaint`, `dxkTool`, `dxkClick`, `dxkKey`, `DXK_TOOLS`: penna, evidenziatore, lazo, gomma; tasti V, P, Maiusc+P, E, Esc), `paint.ts` (inkPaint su tela), `live.ts` (inkLive, il tratto vivo `.ink-live`), `hold.ts` (inkHold, la penna tenuta ferma), `play.ts` (inkPlay, la riproduzione), `selection-bar.ts` (inkSelBar e inkSelKeep, la barra della selezione), `saved.ts` (inkSave, inkUse, inkUnsave sulle penne salvate).
- Le penne salvate e l'ultima penna stanno in una chiave nuova dell'impostazione posseduta da `src/ink/` (es. `ink.pens`), diversa da `draw.pens` e `canvas.pen`, con valore sicuro di default.
- L'astuccio non conosce documenti né PDF: riceve una tela e restituisce tratti (`InkStroke` con penna, colore, larghezza, punti con pressione e tempo).
- Testi nel catalogo, attributi con le costanti di `kit/pen-case/attrs.ts`. Icone: quelle dell'astuccio che `ui/icons.ts` non ha, in `kit/pen-case/icons.ts` (nomi già registrati altrove: prefisso `pdk-`), con la riga in `icon-names.test.ts` e in `icon-names.json`.
- La sezione della pagina del kit mostra l'astuccio aperto, con una penna salvata e la barra della selezione.
- Togliere `attende` dai pezzi di `conformita/documenti/astuccio.mjs`; la coreografia della striscia in `moto-documenti/astuccio.mjs`.
Dal prototipo: `PLAN-ui/src/ink-core.js`, `docx-bar.js` (DXK_TOOLS, dxk*), `ink.css`, `pdf.css` righe 81-90 e 129-167; `LEGGIMI.md` sezione «v25c» (regole dell'astuccio); scene `dxk1`-`dxk4`.
Casi limite: penna, puntatore e tocco insieme (vince il primo, il palmo si ignora); un tratto di un punto solo (un puntino); pressione assente (0,5); tratto lunghissimo (tetto di punti come `MAX_POINTS`); 20 penne salvate (tetto, la più vecchia esce, detto); `prefers-reduced-motion` (la riproduzione parte lo stesso, perché la chiede l'utente); smontaggio a tratto in corso; un nome d'icona già registrato (si cambia nome col prefisso `pdk-`).
Fatto quando: i test di `src/ink/shape.ts` e dell'astuccio verdi (penne, tasti, salvataggio delle penne, un tratto → `InkStroke`); i test di `editors/rich` verdi con l'import nuovo; `npm run bench:conformita -- --prototipo=documenti --only=astuccio` verde in chiaro e in scuro; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T13 · Il ponte del worker: `fub-docx-wasm`

Perché: il worker ha bisogno di un modulo WASM senza import, con un'ABI scritta a mano come `fub-canvas-wasm`, che apra un pacchetto, esegua comandi, impagini e restituisca la lista di disegno.
Tocca: `crates/fub-docx-wasm/` (nuovo: `Cargo.toml`, `src/`, `tests/`), `Cargo.toml` della radice (`members`, `[workspace.dependencies]`), `Cargo.lock`, `crates/fub-abi/tests/dependency_invariant.rs` (`WORDCRAFT_OWNERS`, saldo ≤ 0), `.github/scripts/check-engine-boundary.mjs`, `scripts/check-scope.mjs`, `scripts/check.sh`, `.github/workflows/ci.yml` (cache e build del modulo nei job del client), `apps/client/build/docx-wasm.mjs`, `apps/client/build/docx-wasm.global-setup.mjs`, `apps/client/build/docx-wasm.test.mjs` (nuovi), `apps/client/src/editors/documenti/engine/virtual.d.ts` (nuovo), `apps/client/vite.config.ts`, `apps/client/vite.bench.config.ts`, `apps/client/src/editors/documenti/engine/display.ts` (nuovo) e il suo test, `apps/client/src/__fixtures__/docx-display.json` (nuovo, generato), `apps/client/bench/webview/budgets.json` o `docs/reference/budgets.json` (il budget del modulo), `packaging/flatpak/` (solo se nomina `fub-canvas-wasm` a mano), `docs/map/repo.md`, `docs/map/dove-sta-x.md`, `docs/architecture/frontend-and-ipc.md`.
Non toccare: il worker e il protocollo (T17); `vendor/` (le patch sono di T7 e T10: un bisogno nuovo va nel rapporto); `.github/scripts/check-crate-type.mjs` (come `fub-canvas-wasm`, il crate è `rlib` e la build usa `cargo rustc --crate-type cdylib`).
Dipende da: T3, T7, T10
Cosa fare:
- Partire da `PLAN-ui/sonda/lib.rs` e `Cargo.toml` (la sonda misurata), letti per intero.
- Dipendenze: `wordcraft-engine`, `wordcraft-layout`, `wordcraft-fonts` senza feature di default (niente `native`, niente `bundled`), `wordcraft-doc`, `wordcraft-geom`, `fub-ink`, `serde_json`.
- ABI C, nessun import (`#[no_mangle] extern "C"`): `fub_alloc`, `fub_free`, `fub_out_ptr`, `fub_out_len`; `fub_add_font(ptr, len)`; `fub_open(ptr, len, opts_ptr, opts_len) -> handle` (opzioni JSON: ora, fuso, seme, lingua); `fub_cmd(handle, ptr, len)` (un comando JSON con la selezione del riquadro; risposta JSON: pagine sporche, selezione nuova, cursore, revisione locale); `fub_display(handle, page)`; `fub_hit(handle, page, x, y)`; `fub_caret(handle)`; `fub_page_count`, `fub_page_size`; `fub_serialize(handle)` (i byte del pacchetto); `fub_fonts_needed(handle)`; `fub_close(handle)`. Più documenti aperti insieme, ognuno col suo handle.
- La lista di disegno `fub_display(page)` in JSON: `Glyphs` (carattere, misura, colore e `[x, y, gruppo]` per lettera), `Fill`, `Line`, `Ink` (penna, colore, larghezza, punti), `Image` (id della parte, rettangolo, tipo). Il tipo TypeScript in `display.ts` con una guardia; la fixture `docx-display.json` (pagina 1 di un documento del corpus) si scrive con `UPDATE_MIRROR=1` da un test del crate e il test TS la legge.
- Comandi minimi che i task dopo useranno: scrivere, cancellare, a capo, spostare il cursore, selezionare, formato, stile, inserire (tabella, immagine, equazione, forma, casella, nota, intestazione, salto), oggetti (sposta, ridimensiona, ruota, `set_picture` per il disegno SVG), inchiostro (inserisci, cancella, trasforma), revisioni (accetta, rifiuta, traccia), commenti, trova e sostituisci, annulla e rifai. Elenco chiuso in un enum serde; un comando sconosciuto è un errore tipato.
- L'aggancio InkML con `fub_ink::inkml::from_inkml` passato a `ReadOptions.ink` (T10): l'InkML scritto da Fub diventa una forma libera con penna e campioni; l'altro resta opaco.
- `fub-docx-wasm` nei proprietari (`WORDCRAFT_OWNERS`, `check-engine-boundary.mjs`), come dice l'ADR 0252.
- Plugin Vite `docx-wasm.mjs` sullo stampo di `canvas-wasm.mjs` (`cargo rustc -p fub-docx-wasm --lib --release --target wasm32-unknown-unknown --crate-type cdylib`, opt `s`, LTO, `panic=abort`); il `.wasm` mai nel repository; registrato in `vite.config.ts` e `vite.bench.config.ts`. Come `canvas-wasm.global-setup.mjs`, un `globalSetup` di Vitest costruisce il modulo prima dei test, così i test del client (T17) lo leggono vero; il modulo virtuale ha i suoi tipi in `engine/virtual.d.ts`.
- Un test (nativo) che legge la sezione degli import del `.wasm` costruito e la vuole vuota.
- Budget: peso brotli del `.wasm` (partenza: la misura vera più il 10%) e tempo d'istanziazione, come L1.
- `check-scope.mjs` e `check.sh`: uno scope per il crate e il plugin, come `canvaswasm`. In `ci.yml` la build del modulo nei job del client con la cache di Rust.
- `librerie_doppie` ≤ 55 col ponte nel workspace.
Dal prototipo: `PLAN-ui/sonda/lib.rs`, `PLAN-ui/sonda/Cargo.toml`, `PLAN-ui/sonda/MISURE.md`.
Casi limite: un pacchetto rotto (errore tipato, mai un panico: `panic=abort` ucciderebbe il worker); un pacchetto cifrato (errore `locked`); un documento di 500 pagine (impaginazione a pezzi, la prima pagina subito); una pagina senza testo; un carattere che manca (`fub_fonts_needed`); memoria (dirla nel rapporto per il documento più grande del corpus); due handle chiusi due volte.
Fatto quando: `cargo test -p fub-docx-wasm` verde (apertura, comandi, lista di disegno uguale alla fixture, serializzazione andata e ritorno, nessun import); il budget del modulo verde; `librerie_doppie` ≤ 55; `cargo deny check` verde; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T14 · L'innesto esteso e l'inchiostro al salvataggio

Perché: col motore nuovo si modificano anche intestazioni, piè di pagina, note, commenti e stili; l'host deve innestare anche quelle parti senza riscrivere il resto, e fare il PNG di ripiego delle immagini SVG.
Tocca: `crates/fub-format-rich/src/graft.rs` (diviso in un sottomodulo `graft/`, perché è al tetto di 1604 righe), `crates/fub-format-rich/src/graft/` (nuovo), `crates/fub-format-rich/src/preservation.rs`, `crates/fub-format-rich/src/session.rs`, `crates/fub-format-rich/Cargo.toml` (resvg dalla radice), `crates/fub-format-rich/tests/graft.rs`, `crates/fub-format-rich/tests/preservation.rs`, file nuovi del corpus solo se servono a un test, `Cargo.lock`, `docs/reference/rich-projection.md` (la parte sull'innesto) o la pagina canonica dell'innesto.
Non toccare: `crates/fub-app/`; `crates/fub-host/` (T16); `vendor/`; l'esportazione delle copie (`export.rs`).
Dipende da: T4, T10
Cosa fare:
- Dividere `graft.rs` per parti (`graft/body.rs`, `graft/rels.rs`, `graft/ids.rs`…), senza cambiare comportamento, in un commit a parte.
- Innestare per identità, oltre a `word/document.xml`: `header*.xml`, `footer*.xml`, `footnotes.xml`, `endnotes.xml`, `comments*.xml`, `styles.xml`, con relazioni, content type e id unici come fa oggi per il corpo; le parti non toccate copiate byte per byte.
- `preservation.rs`: `touched_regions` e `check_graft` sanno delle parti nuove; dove l'innesto non è sicuro si ricade sulla scrittura intera più `check_save`, come oggi; se neanche quella è sicura, `locked`.
- Ingresso per i byte del worker: `session::save_package(base_bytes, worker_bytes)` (nome libero) che rilegge i byte del worker con il codec, non si fida della struttura del loro zip, e innesta nel pacchetto originale.
- Il PNG di ripiego: per ogni immagine `asvg:svgBlip` nuova o cambiata, l'host disegna l'SVG con resvg (0.45.1, già in `Cargo.toml` della radice) e lo passa all'aggancio di T10; dimensioni come l'immagine, tetto di 4096 px di lato.
- L'inchiostro non toccato riscrive il markup originale (lo tiene già T10; qui il test che lo prova sul pacchetto intero).
Dal prototipo: nessuno
Casi limite: un'intestazione condivisa fra due sezioni; una nota cancellata (il suo id sparisce dalle relazioni); un commento con risposte; uno stile nuovo con un id già usato; un pacchetto del worker con parti in più o in meno; un zip del worker malformato (`unreadable_package`); un SVG ostile (resvg senza accesso a file né rete; tetto di tempo); un documento di 256 MiB.
Fatto quando: test nuovi in `tests/graft.rs` per ogni parte nuova (solo le parti toccate cambiano, il resto è uguale al byte) e in `tests/preservation.rs` (ricaduta e blocco); un test sul PNG di ripiego; `cargo test -p fub-format-rich` verde; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T15 · L'astuccio ricco nei PDF

Perché: l'utente ha scelto un solo astuccio uguale ovunque; nei PDF oggi c'è la rotaia dell'editor spaziale.
Tocca: `apps/client/src/editors/spatial/tools/editor/chrome/rail.ts`, `apps/client/src/editors/spatial/tools/editor/chrome/pen-options.ts`, `apps/client/src/editors/spatial/tools/editor/chrome/pdf-pen-case.ts` (nuovo) e il suo test, `apps/client/src/editors/spatial/tools/profile.ts` (solo il punto in cui il profilo `pdf` monta la rotaia), `apps/client/src/editors/spatial/tools/repen.ts` (annulla del cambio di colore), il lazo a mano libera del profilo `pdf` (file nuovo accanto agli attrezzi), `apps/client/bench/scene/shell-disegno.mjs` (una scena PDF con l'astuccio), `apps/client/bench/conformita/documenti/pdf.mjs`.
Non toccare: il profilo vettoriale (rotaia e opzioni della penna restano com'erano per lui); `kit/pen-case/` (si usa; un bisogno va nel rapporto); le classi `pdv-*`; il tema.
Dipende da: T6, T12
Cosa fare:
- Con `profile === "pdf"` l'editor spaziale monta l'astuccio di `kit/pen-case/` al posto di `installRail` e `installPenOptions`; col profilo vettoriale non cambia niente.
- I tratti dell'astuccio diventano i tratti d'inchiostro del PDF che l'editor salva già (stessa forma di oggi su disco).
- Lazo a mano libera nel profilo `pdf`: prende inchiostro; con la barra della selezione (`inkSelBar`) sposta, cancella, cambia colore.
- Annulla di un cambio di colore con `tools/repen.ts`.
- Il PDF in modo notte: `.pdv[data-paper="notte"]` del prototipo è l'attributo notte del visore PDF dell'app; l'evidenziatore cambia come nel prototipo (`ink.css:8`, riscritto da T5).
- Togliere `attende` dai pezzi di `conformita/documenti/pdf.mjs`.
Dal prototipo: `PLAN-ui/src/pdf-tools.js`, `pdf.css` righe 81-90 e 129-167, `ink.css`; scena `pdflazo`.
Casi limite: un PDF di sola lettura (astuccio spento con il motivo); pagine ruotate; zoom molto alto e molto basso; la penna salvata nel documento e ritrovata nel PDF (stessa chiave di T12); tocco e penna insieme; le scene `draw-*` e le foto `disegno-*` che devono restare uguali.
Fatto quando: test del montaggio per profilo (pdf → astuccio, vettoriale → rotaia); test del lazo e dell'annulla del colore; le scene `draw-*` invariate; `npm run bench:conformita -- --prototipo=documenti --only=pdf` verde in chiaro e in scuro; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T16 · I comandi del pacchetto nell'host

Perché: il client deve leggere i byte del pacchetto e scriverli con i controlli di sempre (revisione, preservazione, innesto); `resource_write` non va bene perché salterebbe controlli, innesto e confronto della revisione.
Tocca: `crates/fub-app/src/ipc/document_package.rs` (nuovo), `crates/fub-app/src/ipc/mod.rs` (export e `generate_handler!`), `crates/fub-app/src/ipc/documents.rs` (solo `prefer` in `read_document`), `crates/fub-app/permissions/default.toml`, `crates/fub-app/capabilities/*.json` (solo se il comando va elencato), `crates/fub-app/tests/lean_ipc.rs` (l'elenco ammesso spostato fuori, saldo ≤ 0), `crates/fub-app/tests/lean_ipc_elenco/mod.rs` (nuovo), `crates/fub-app/tests/ipc_permissions.rs`, `crates/fub-host/src/session/documents.rs`, `crates/fub-host/src/rich.rs`, `crates/fub-host/src/document_package.rs`, `apps/client/src/host/ipc.ts`, `apps/client/src/host/fake.ts` (lo spread, saldo ≤ 0), `apps/client/src/host/fake-document-package.ts`, `docs/reference/ipc-contract.md`.
Non toccare: le bozze (T18), i caratteri e le rese (T22); `write_document` e la proiezione (restano per l'editor di oggi fino a T33); il worker.
Dipende da: T3, T14
Cosa fare:
- `read_document` accetta `prefer: "package"` (opzionale): per .docx, .odt, .rtf, .doc risponde con `text_kind: "package"`, testo vuoto e `package: PackageMeta`; i controlli d'apertura (preservazione) avvengono qui come oggi. Senza `prefer`, tutto come prima.
- `read_document_package(id, vault?, open)` → `tauri::ipc::Response` coi byte (.docx così com'è; .odt, .rtf, .doc convertiti in memoria in .docx), con la chiave `open` di `read_document`.
- `write_document_package`: `tauri::ipc::Request` con `InvokeBody::Raw` e l'intestazione `x-fub-document-write` (lo stampo è `resource_write`, `ipc/resource_stream.rs`); confronto della revisione `base`; .docx → `save_package` di T14; .odt → il codec ODT di Fub (`fub-format-rich/src/odt/`) che conserva i byte; .rtf e .doc → `locked { reason: import }`; `create: true` → file nuovo .docx che non deve esistere (`exists`); oltre `PACKAGE_MAX_BYTES` → `too_large`.
- Lavoro lungo fuori dal thread principale (`off_main` come i comandi vicini); nessun lock del workspace durante il codec.
- Permessi in `default.toml` e nei test dei permessi; `lean_ipc.rs`: spostare l'elenco dei comandi ammessi in `tests/lean_ipc_elenco/mod.rs` e aggiungere i nuovi.
- `host/ipc.ts`: `readDocumentPackage` e `writeDocumentPackage` (con `mediaInvoke(cmd, bytes, { headers })`); l'`api` soddisfa `DocumentPackagePort` per le due letture e scritture (le bozze le aggiunge T18).
- `host/fake.ts`: `module.api` spalma `...fakeDocumentPackageApi(state)` di `fake-document-package.ts`, così i task dopo estendono solo quel file.
- `ipc-contract.md`: le righe dei due comandi e di `prefer`.
Dal prototipo: nessuno
Casi limite: il file cambiato sul disco fra lettura e scrittura (`conflict`); il file rinominato o cancellato; la cassaforte chiusa a metà; un'intestazione mancante, troppo lunga o non JSON; un corpo vuoto; due scritture in volo per lo stesso documento (la seconda aspetta la prima o riceve `conflict`, mai un innesto su una base vecchia); un .odt che il codec non sa scrivere senza perdite (`lossy`); permessi della finestra visore (`viewer.json`: niente scrittura).
Fatto quando: test di `fub-app` per i due comandi (lettura, scrittura, ogni errore tipato, permessi); `lean_ipc` e `ipc_permissions` verdi; test TS di `host/ipc.ts` e del finto; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T17 · Il worker, il protocollo e il worker finto

Perché: il motore gira in un worker della stessa origine; la finestra gli parla con un protocollo tipato, e i test hanno bisogno di un worker finto che si comporti come quello vero.
Tocca: `apps/client/src/editors/documenti/engine/` (nuovo, tranne `display.ts` e `virtual.d.ts`: `worker.ts`, `worker-core.ts`, `protocol.ts`, `client.ts`, `load.ts`, `fake-worker.ts` e i loro test).
Non toccare: `engine/display.ts` e `engine/virtual.d.ts` (T13: un bisogno va nel rapporto); `editors/media/pdf-render-*.ts` (lo stampo si legge, non si cambia); `bootstrap.ts`; la CSP in `tauri.conf.json`.
Dipende da: T3, T13
Cosa fare:
- `worker-core.ts`: il gestore dei messaggi, una funzione pura sopra le esportazioni del modulo (nessun `self`, nessun `postMessage`), così si prova in Node col modulo vero. `worker.ts` è solo l'ingresso che lo collega a `self.onmessage`.
- `worker.ts`: un worker module (`new Worker(new URL("./worker.ts", import.meta.url), { type: "module" })`, mai `blob:`); scarica il `.wasm` del plugin di T13 e lo compila con `WebAssembly.compileStreaming`; se nel worker la compilazione fallisce (CSP di WebKitGTK), `load.ts` compila sul thread principale e manda il `WebAssembly.Module` al worker.
- `protocol.ts`: messaggi tipati con id di richiesta: `open` (byte, opzioni: ora, fuso, seme, lingua), `addFont`, `cmd` (documento, riquadro, selezione, comando), `display` (pagina), `hit`, `caret`, `serialize` (byte trasferiti come `Transferable`, più i millisecondi impiegati), `fontsNeeded`, `close`; risposte ed errori tipati.
- `client.ts`: la parte della finestra; una coda per documento; un messaggio vecchio non sovrascrive uno stato nuovo (numero di sequenza); nessun ascoltatore resta dopo `dispose`.
- Il worker che muore (trappola del WASM, memoria finita): il client lo segnala con un evento tipato e ne fa partire uno nuovo; riaprire il documento tocca alla sessione (T21).
- `fake-worker.ts`: lo stesso protocollo in memoria, sullo stampo di `pdf-render.test.ts`, con un documento finto di due pagine.
- `worker-core.test.ts`: col modulo vero costruito dal `globalSetup` di T13, apre un documento del corpus, esegue un comando, chiede la lista di disegno e la serializzazione, chiude; un comando sconosciuto dà l'errore tipato. La CSP vera la provano le scene del banco da T21 in poi (il server del banco manda la CSP dell'app e `prepareScene` fallisce a ogni violazione); l'app vera su WebKitGTK la prova T32.
Dal prototipo: nessuno
Casi limite: compilazione lenta (la prima volta ~250 ms: il client dice «sto preparando» dopo 150 ms); due documenti aperti insieme; un `cmd` dopo `close`; una risposta che arriva dopo lo smontaggio; il `.wasm` che non si scarica (errore tipato con nuovo tentativo); memoria del worker (un documento chiuso libera il suo handle).
Fatto quando: i test del protocollo e del client col worker finto verdi (ordine, sequenze vecchie scartate, morte del worker, smontaggio senza ascoltatori); `worker-core.test.ts` verde col modulo vero; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T18 · Le bozze del pacchetto

Perché: il lavoro non salvato deve sopravvivere a un'uscita brusca, come oggi; con il motore la bozza è il pacchetto intero, e le bozze vecchie della proiezione vanno convertite, non perse.
Tocca: `crates/fub-app/src/ipc/document_package.rs`, `crates/fub-app/src/ipc/mod.rs`, `crates/fub-app/permissions/default.toml`, `crates/fub-app/tests/lean_ipc_elenco/mod.rs`, `crates/fub-app/tests/ipc_permissions.rs`, il modulo delle bozze di `crates/fub-host/src/session/`, `crates/fub-format-rich/src/migrazione_bozze.rs` (nuovo) e il suo test, `crates/fub-format-rich/src/lib.rs` (il `mod`), `apps/client/src/host/ipc.ts`, `apps/client/src/host/fake-document-package.ts`, `docs/reference/ipc-contract.md`.
Non toccare: `save_draft` e `discard_draft` di oggi (restano; `discard_draft` vale anche per le bozze nuove); il formato JSON delle bozze (resta v1); il client della sessione (T21).
Dipende da: T16
Cosa fare:
- `save_document_draft`: corpo grezzo coi byte, intestazione con id, base, vault; scrive la bozza JSON v1 `{ v: 1, doc, at, base, text }` con `text` = una riga `fub-docx-pacchetto 1` più il pacchetto in base64; oltre `DRAFT_PACKAGE_MAX_BYTES` → `too_large`.
- `read_document_draft_package(id, vault?)`: i byte dell'ultima bozza, con `base` e `at`; per una bozza vecchia «fub-rich» v4 la converte in pacchetto con `migrazione_bozze.rs` (proiezione → modello → .docx, solo per questo); nessuna bozza → `null`.
- Una bozza con una `v` diversa si toglie dall'elenco e si sposta a parte con un nome `~recovery`, come oggi.
- `host/ipc.ts` e il finto: `saveDraft` e `readDraftPackage` della porta.
- `ipc-contract.md`: le righe dei due comandi.
Dal prototipo: nessuno
Casi limite: bozza più nuova del file sul disco e bozza più vecchia (decide la sessione, T21: qui si danno `base` e `at`); base64 corrotto (`unreadable_package`, bozza spostata a parte, mai cancellata); disco pieno (errore tipato, la bozza di prima resta); due finestre sullo stesso documento; bozza v4 di un documento che non si apre più.
Fatto quando: test di `fub-app` per i due comandi; test della migrazione su una bozza v4 vera (presa dalle fixture di oggi); `lean_ipc` e `ipc_permissions` verdi; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T19 · Il pittore delle pagine

Perché: il worker dà una lista di disegno per pagina; la finestra la dipinge su tasselli Canvas2D con caratteri fatti dagli stessi byte del motore, così le lettere cadono dove il motore le ha messe.
Tocca: `apps/client/src/editors/documenti/paint/` (nuovo: `paint.ts`, `tiles.ts`, `glyphs.ts`, `images.ts`, `rendition.ts`, `ink.ts`, e i loro test), `apps/client/src/editors/documenti/fonts/faces.ts`, `fonts/broker.ts`, `fonts/system.ts` (nuovi) e i loro test.
Non toccare: `fonts/twins.ts` (T8); `engine/` (T13, T17); il tema.
Dipende da: T8, T12, T13, T17
Cosa fare:
- `faces.ts`: registra un `FontFace` per (famiglia, grassetto, corsivo, byte) con un nome interno unico; un nome solo per gli stessi byte.
- `broker.ts`: quando il worker dice le famiglie che mancano (`fontsNeeded`), cerca prima nei caratteri del documento (dal worker), poi nei gemelli (`loadTwin`), poi in `system.ts`; manda i byte al worker (`addFont`) e a `faces.ts`; poi chiede una sola nuova impaginazione.
- `system.ts`: per ora restituisce sempre `null` (lo riempie T22 con l'host).
- `paint.ts` e `glyphs.ts` da `dxPaint`, `dxLineText`, `dxItemPaint`, `dxObjPaint`: `Glyphs`, `Fill`, `Line`, `Image`; `ink.ts`: gli elementi `Ink` dipinti con `kit/pen-case/paint.ts`.
- `tiles.ts`: tasselli per pagina (tetto `DX_MAXPX` del prototipo), dipinti solo quelli visibili e sporchi, alla densità dello schermo; una tela persa (memoria) si ridipinge.
- `images.ts`: decodifica con `createImageBitmap` le immagini che il worker dà (png, jpeg, gif, bmp, webp, svg); per TIFF, EMF e WMF chiede `rendition.ts`, che per ora restituisce `null`: si disegna una cornice con «Immagine non mostrata» (lo riempie T22).
- Misure di tempo: la pittura di una pagina sta nei 3/5/14 ms della sonda; dirlo nel rapporto con le misure vere del banco.
Dal prototipo: `PLAN-ui/src/docx-paint.js` (dxPaint, dxLineText, dxItemPaint, dxObjPaint, DX_MAXPX).
Casi limite: un carattere che non arriva mai (si dipinge col ripiego del motore, nessuna attesa infinita); zoom 10% e 500%; schermo con densità 1, 1,5, 2; una pagina più grande del tetto (più tasselli); immagine rotta (cornice); 2000 tratti d'inchiostro su una pagina (`MAX_INK_PER_PAGE`); il tema scuro (la carta resta carta: la notte la decide T28).
Fatto quando: test del pittore con una tela finta (ogni elemento della lista va nella chiamata giusta, nell'ordine), del broker (ordine documento → gemello → sistema, una sola nuova impaginazione) e di `faces.ts`; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T20 · I documenti di prova e il finto host del banco

Perché: le scene del banco e i test hanno bisogno di documenti veri, uguali a quelli del simulatore, serviti dal finto host come byte del pacchetto.
Tocca: `crates/fub-format-rich/tests/corpus/banco/` (nuovo: `lettera.docx`, `verbale.odt`, `vecchio.rtf`, `rotto.docx`, `commenti.docx`, `revisioni.docx`, `info.docx`, `inchiostro.docx`, `lunga.docx`), `crates/fub-format-rich/tests/corpus_banco.rs` (nuovo), `apps/client/bench/fake-ipc-documenti.ts`, `apps/client/bench/fake-ipc.ts` (solo l'instradamento dei comandi nuovi, se serve), `apps/client/vite.bench.config.ts` (solo se `server.fs.allow` non lascia leggere il corpus).
Non toccare: i file del corpus che ci sono già; le scene (T21 in poi); `host/fake.ts`.
Dipende da: T10, T16
Cosa fare:
- `corpus_banco.rs` costruisce i documenti col codec (modello → .docx, .odt col codec di Fub, .rtf con quello di WordCraft) e li scrive con `UPDATE_CORPUS=1`; senza la variabile li confronta byte per byte.
- Contenuto come i documenti d'esempio del simulatore (`PLAN-ui/src/docx-model.js`): la lettera (intestazione, piè con numero di pagina, due pagine), il verbale (.odt), il vecchio (.rtf), il rotto (lo zip della lettera troncato, fatto dal test), i commenti (con risposte), le revisioni (inserimenti, cancellazioni, formato), le informazioni (proprietà del documento), l'inchiostro (inchiostro di Fub con l'estensione di T10), la lunga (48 pagine, per le misure).
- `fake-ipc-documenti.ts`: con `?documento=<nome>` il finto risponde a `read_document` con `prefer: "package"` (meta tipato, `readonly` per il .rtf, `missing` per il rotto) e a `read_document_package` coi byte (caricati con un import `?url` di Vite e `fetch`); `write_document_package` aggiorna la revisione in memoria.
Dal prototipo: i documenti d'esempio di `PLAN-ui/src/docx-model.js` (contenuto, non codice); `LEGGIMI.md` «Versione 31», documenti d'esempio.
Casi limite: il .docx rotto deve far fallire l'apertura in modo tipato, non far cadere il finto; un documento più grande di quanto il finto serve in un colpo; i byte che cambiano con una versione nuova del codec (si rigenerano con `UPDATE_CORPUS=1` e lo si dice).
Fatto quando: `cargo test -p fub-format-rich --test corpus_banco` verde e fallisce se un file cambia; un test del finto (lettura del meta e dei byte di ogni documento); `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T21 · La sessione e il montaggio dietro una bandiera

Perché: qui l'editor nuovo prende vita: apre un documento vero, lo dipinge, salva e fa le bozze, ma solo con la bandiera di sviluppo, così l'editor di oggi resta finché tutto non è pronto.
Tocca: `apps/client/src/editors/documenti/surface.ts` (nuovo) e il suo test, `apps/client/src/editors/documenti/{input,states,objects,bar,views,side,ink,proof}/index.ts` (nuovi: ognuno esporta `mount(ctx): Disposer` che non fa niente), `apps/client/src/editors/documenti/strings.ts` (nuovo), `apps/client/src/editors/documenti/context.ts` (nuovo) e il suo test, `apps/client/src/editors/documenti/icons.ts` (nuovo), `apps/client/src/ui/icon-names.test.ts` (il registratore nuovo), `apps/client/theme/author/icon-names.json`, `apps/client/theme/author/README.md` (generato), `apps/client/src/editors/documenti/flag.ts` (nuovo) e il suo test, `apps/client/src/state/document-session.ts` (saldo di righe ≤ 0: al tetto di 2293), `apps/client/src/state/document-session-package.ts` (nuovo) e il suo test, `apps/client/src/editors/core/component-surfaces.ts`, `apps/client/src/editors/core/bootstrap.ts` (resta ≤ 1500 righe), `apps/client/bench/scene/shell-documenti.mjs` (nuovo), `apps/client/bench/scene/documenti/` (nuovo: `immissione.mjs`, `stati.mjs`, `oggetti.mjs`, `barra.mjs`, `viste.mjs`, `pannelli.mjs`, `inchiostro.mjs`, `correttore.mjs`, ognuno `export const SCENE = []`), `apps/client/bench/scene.mjs`, `apps/client/bench/conformita/documenti/pagina.mjs`, `apps/client/bench/moto-documenti/pagina.mjs`.
Non toccare: `editors/rich/` (resta l'editor di tutti fino a T32); i contenuti delle cartelle delle parti (i task dopo); `engine/`, `paint/`, `fonts/`; il tema.
Dipende da: T8, T16, T17, T18, T19, T20
Cosa fare:
- La bandiera: `?documenti=wordcraft` nell'indirizzo, letta solo se `import.meta.env.DEV` (come in `desktop-shell.ts:1319` e `bootstrap.ts:1475`); nella build vera non esiste. Un solo posto la legge: `flag.ts` esporta `editorDocumentiNuovo(): boolean`, che usano anche T23 e chi altro serve; T32 lo toglie.
- `component-surfaces.ts`: con la bandiera, .docx, .odt, .rtf e .doc vanno alla superficie nuova (import pigro come oggi per `editors/rich`).
- `surface.ts` da `dxLay`, `dxPaintVis`, `docxMount`: monta `.dx` e `.dx-stage` nel riquadro; apre il worker; legge il pacchetto (`readPackage`); apre il documento; chiede i caratteri al broker; impagina; dipinge le pagine visibili; monta le parti (`input`, `states`, `objects`, `bar`, `views`, `side`, `ink`, `proof`) passando a ognuna lo stesso contesto di `context.ts`; smonta tutto senza lasciare ascoltatori.
- `context.ts` è l'unico modo in cui le parti si parlano e parlano alla shell: nessuna parte importa un'altra parte. La forma (i nomi possono cambiare, i ruoli no):
  ```ts
  export interface DxPartContext {
    readonly doc: DocumentHandle;      // la sessione del motore: cmd(), display(), hit(), caret(), undo()
    readonly pane: PaneState;          // selezione, scorrimento e fuoco di questo riquadro
    readonly painter: Painter;         // T19
    readonly layers: { readonly content: HTMLElement; readonly marks: HTMLElement; readonly chrome: HTMLElement };
    readonly state: DxState;           // mode, look, readonly, tab, hf, tool, dock, zoom, selectedObject; subscribe()
    readonly pointer: PointerRouter;   // claim(priorità, gestore): inchiostro 40 > oggetti 30 > testata 20 > testo 10
    readonly keys: KeyRouter;          // livelli: Esc chiude il più alto
    readonly bus: DxBus;               // eventi chiusi: drawing:new, drawing:open, comment:new, save-copy
    readonly offer: {                  // ciò che la superficie dà alla shell
      actions(a: SurfaceEditorActions): Disposer;
      menu(part: DxMenuPart): Disposer; // una priorità e le sezioni di SurfaceMenu: la shell disegna il menu
      status(items: () => readonly SurfaceStatusItem[]): Disposer;
      panel(p: SurfacePanel): Disposer;
      paperFit(f: SurfacePaperFit): Disposer;
      zone(el: HTMLElement, order: number): Disposer;   // il giro di F6
      changed(): void;                 // avvisa chi la shell ha iscritto
    };
    readonly shell: { requestMode(id: string): void; requestLook(look: Look): void; showPanel(id: string): void };
    readonly signal: AbortSignal;      // lo smontaggio: chiude ogni claim e ogni offerta rimasti
  }
  ```
  Un solo `actions` e un solo `paperFit` per volta (un secondo è un errore detto in sviluppo); `menu`, `status`, `panel` e `zone` si sommano. Il bus ha solo gli eventi elencati; un evento nuovo si aggiunge qui, con un test.
- La superficie che la shell vede (`EditorSurface`) la compone `surface.ts` dal contesto: i modi dichiarati in `component-surfaces.ts` con gli stessi id, etichette, aspetti e icone di `editors/rich/surface.ts:46-48` (`document`, `writing`, `reading`), così un riquadro salvato ritrova il suo modo; `setMode` scrive `state.mode`; la classe `look-*` del contenitore, letta con `shownLook` di `theme/content-look.ts`, scrive `state.look`; `ownBar: true`; `editorActions`, `contextMenu`, `status`, `panels`, `paperFit` e `zone` rispondono con ciò che le parti hanno offerto (niente finché il loro task non arriva); `history` è l'annulla del documento nel motore. Le voci di base della banda di stato (pagina, parole con `counts: true`) le dà questo task.
- `contextMenu` compone le parti per priorità: `target` dalla più alta che risponde, le sezioni una dopo l'altra, i tetti di `editor-menu.ts` (nove voci, quattro gruppi) tenuti dalla composizione; `miniBar` resta spento, perché la mini-barra è la `.of-mini` di T27, come nel simulatore.
- `icons.ts`: tutte le icone dei documenti di `PLAN-ui/src/icons.js` che usano le parti di T23-T31 e che né `ui/icons.ts` né i registratori di T9 e T12 hanno; un nome già usato altrove prende il prefisso `dx-`. Le parti usano solo nomi: nessun altro registratore nei documenti.
- La sessione: un `DocumentSession` per documento, come oggi; la parte nuova sta in `document-session-package.ts` (un `PackageBuffer`: la sessione del motore nel worker, la revisione `base`, la coda di salvataggio e quella delle bozze) e `document-session.ts` gli delega con poche righe (spostare fuori altro codice per restare al tetto).
- Salvataggio: dopo una modifica, `SAVE_MS = max(400, 4 × tempo di serializzazione)`, tetto 5 s; il worker serializza, i byte vanno a `writePackage` con la `base`; la revisione nuova diventa la base. Bozza: `DRAFT_MS = max(1000, 4 × tempo di serializzazione)`. `conflict`, `locked`, `too_large` mostrano lo stato che la sessione mostra oggi per gli stessi casi.
- All'apertura: se c'è una bozza più nuova della revisione sul disco, la si propone come oggi.
- Più riquadri sullo stesso documento: una sessione del motore; ogni `EditorSurface` ha selezione, scorrimento e fuoco suoi e manda la sua selezione con ogni comando; l'annulla è del documento (ADR 0252).
- Il worker che muore: la sessione riapre l'ultimo pacchetto salvato più la bozza, e lo dice con lo stato.
- Scene: `shell-documenti.mjs` importa le aree di `scene/documenti/` e ha le scene di base `documenti-lettera` (larga) e `documenti-lettera-stretta` (`?documento=lettera&documenti=wordcraft`, la query del finto di T20); `scene.mjs` la aggiunge.
- Togliere `attende` dai pezzi di `conformita/documenti/pagina.mjs` (la carta, l'ombra, lo spazio fra le pagine, la cornice del riquadro).
- È il task più delicato del piano: l'orchestratore chiama prima un progettista.
Dal prototipo: `PLAN-ui/src/docx-view.js` (dxLay, dxPaintVis, docxMount); `docx.css` (tela, pagina, livelli); `src/icons.js` (le figure dei documenti); scene `dx`, `dx31carica`.
Casi limite: documento chiuso mentre si apre; salvataggio in volo quando si chiude (si aspetta, con un tetto, poi bozza); due riquadri che scrivono insieme; la selezione dell'altro riquadro che diventa impossibile (si stringe dentro il documento); un `conflict` al salvataggio (niente innesto su una base vecchia); la scheda nascosta (niente pittura); una bozza illeggibile; il tetto di righe di `document-session.ts` e `bootstrap.ts`; una parte che lancia in `mount` (le altre si montano, l'errore si vede, nessun disposer chiamato due volte); una parte che non rilascia un claim (lo chiude il segnale); due parti che rivendicano lo stesso punto (vince la priorità più alta, l'altra non vede l'evento); un nome d'icona già registrato (`icon-names.test.ts` fallisce).
Fatto quando: test della sessione col worker finto e il finto host (apertura, salvataggio con la base giusta, bozza, `conflict`, worker morto, due riquadri con un annulla solo); test di `context.ts` (priorità del puntatore, Esc a strati, bus chiuso, menu composto entro i tetti, smontaggio che non lascia claim né offerte); test di `surface.ts` (gli id dei modi uguali a quelli dell'editor di oggi, `setMode` e la classe `look-*` arrivano allo stato); la scena `documenti-lettera` mostra la lettera impaginata nelle due luci e stretta; `npm run bench:conformita -- --prototipo=documenti --only=pagina` verde in chiaro e in scuro; senza la bandiera tutto come prima (le scene `document-*` uguali); `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T22 · I caratteri di sistema e le immagini che il browser non legge

Perché: un documento chiede caratteri installati sul computer e contiene immagini TIFF, EMF o WMF che la WebView non decodifica; li dà l'host.
Tocca: `crates/fub-app/src/ipc/document_package.rs`, `crates/fub-app/src/ipc/mod.rs`, `crates/fub-app/permissions/default.toml`, `crates/fub-app/tests/lean_ipc_elenco/mod.rs`, `crates/fub-app/tests/ipc_permissions.rs`, `crates/fub-format-rich/src/assets.rs` (nuovo: caratteri di sistema con `wordcraft-fonts` nativo, rese con craft-tiff e craft-metafile) e il suo test, `crates/fub-format-rich/src/lib.rs`, `crates/fub-format-rich/Cargo.toml`, `crates/fub-host/src/document_package.rs`, `Cargo.lock`, `apps/client/src/host/ipc.ts`, `apps/client/src/host/fake-document-package.ts`, `apps/client/src/editors/documenti/fonts/system.ts`, `apps/client/src/editors/documenti/paint/rendition.ts`, `docs/reference/ipc-contract.md`.
Non toccare: `fonts/broker.ts` e `paint/images.ts` (chiamano già `system.ts` e `rendition.ts`); `surface.ts`; `crates/fub-abi/tests/dependency_invariant.rs` (`fub-format-rich` è già proprietario).
Dipende da: T16, T18, T19
Cosa fare:
- `read_document_font(family, bold, italic)` → byte del carattere installato o `null`; l'host cerca solo fra i caratteri di sistema (cartelle del sistema e dell'utente), per famiglia; tetto di 32 MiB per file; cache in memoria.
- `read_document_rendition(id, vault?, open, part)` → PNG di una parte immagine TIFF, EMF o WMF del pacchetto aperto; `part` deve essere un nome di parte del pacchetto (mai un percorso); tetto di 4096 px di lato (si riduce); cache per (documento, revisione, parte).
- `host/ipc.ts`: l'`api` soddisfa `DocumentAssetPort`; il finto pure.
- `system.ts` e `rendition.ts`: il corpo vero al posto del `null` di T19.
- `ipc-contract.md`: le righe dei due comandi.
Dal prototipo: nessuno
Casi limite: una famiglia con caratteri strani o lunghissima (rifiutata oltre 128 caratteri); un carattere installato ma illeggibile (`null`); un WMF ostile (tetto di tempo e memoria, errore tipato); una parte che non esiste; Flatpak (i caratteri del sistema ospite si vedono solo se il manifest li espone: dirlo nel rapporto).
Fatto quando: test di `assets.rs` (un carattere trovato e uno no, una resa TIFF e una WMF, il tetto); test di `fub-app` per i due comandi e i permessi; test TS di `system.ts` e `rendition.ts` col finto; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T23 · Le schede e il telefono

Perché: una scheda a riposo mostra la prima pagina del documento; oggi la disegna la proiezione, domani il motore.
Tocca: `apps/client/src/editors/documenti/thumb.ts` (nuovo) e il suo test, `apps/client/src/editors/core/cards/kinds/document.ts`, `apps/client/bench/scene/altre-pagine.mjs` (la scena del documento sul telefono), `apps/client/bench/conformita/documenti/schede.mjs`, `apps/client/bench/moto-documenti/schede.mjs`.
Non toccare: la finestra documento (continua a rifiutare il .docx: fuori scope); `editors/rich/`; `editors/documenti/flag.ts` (si usa); il tema.
Dipende da: T17, T19, T20, T21
Cosa fare:
- `thumb.ts` da `docxThumb`: apre il documento nel worker, chiede la lista di disegno della pagina 1, la dipinge piccola con il pittore, chiude il documento nel worker; `.dx-th`; `data-broken` (con `DX_ATTR`) se il documento non si apre.
- `cards/kinds/document.ts`: la miniatura nuova al posto di `renderEmbed` per .docx, .odt, .rtf, .doc, dietro la bandiera di T21 (`editorDocumentiNuovo()` di `flag.ts`) fino a T32.
- Miniature solo quando la scheda si vede (`IntersectionObserver`), al massimo 2 insieme, in memoria per (documento, revisione), le 32 più recenti.
- La scena del documento sul telefono mostra la miniatura nuova con la bandiera.
- Togliere `attende` dai pezzi di `conformita/documenti/schede.mjs`.
Dal prototipo: `PLAN-ui/src/docx-view.js` (docxThumb), `docx.css` righe 224-225 (`.dx-th`).
Casi limite: 200 schede di documenti in una cartella (coda, nessun blocco); un documento rotto (`data-broken`); un documento cambiato mentre la miniatura si fa (la miniatura vecchia si scarta); caratteri che mancano (la miniatura usa ciò che c'è, senza aspettare l'host); smontaggio a metà.
Fatto quando: test di `thumb.ts` col worker finto (coda, cache per revisione, scarto del vecchio, rotto); la scena del telefono guardata nelle due luci; `npm run bench:conformita -- --prototipo=documenti --only=schede` verde in chiaro e in scuro; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T24 · Scrivere, selezionare, incollare

Perché: il cuore dell'editor: cursore, selezione, tastiera, IME, appunti e clic, con il testo per i lettori di schermo.
Tocca: `apps/client/src/editors/documenti/input/` (`index.ts` riempito, più `caret.ts`, `selection.ts`, `keys.ts`, `ime.ts`, `clipboard.ts`, `clicks.ts`, `a11y.ts`, `strings.ts` e i loro test), `apps/client/bench/scene/documenti/immissione.mjs`, `apps/client/bench/conformita/documenti/immissione.mjs`, `apps/client/bench/moto-documenti/immissione.mjs`.
Non toccare: `surface.ts` e le altre parti; `engine/` e `paint/`; il tema.
Dipende da: T21
Cosa fare:
- Da `dxCaretRect`, `dxMove`, `dxType`, `dxEnter`, `dxPaste`, `dxImeSync`, `dxImeWire`, `dxClicks`, `dxDown`.
- Il cursore (lampeggio del CSS) e i rettangoli della selezione dal worker (`caret`, `cmd`), disegnati sul livello «segno» sopra la pagina.
- Tastiera: lettere, cancella, a capo, frecce, Home/Fine, Pag su/giù, con Maiusc e Ctrl; ogni tasto è un `cmd` al worker con la selezione del riquadro.
- IME: un campo nascosto (`.dx-ime`) messo al cursore; la composizione si mostra e si conferma una volta.
- Appunti: copia e taglia (testo, HTML e il frammento che il motore dà); incolla (testo, HTML, immagini) come comando del motore.
- Clic: li conta Fub (in WebKitGTK `pointerdown.detail` è sempre 0): uno = cursore, due = parola, tre = paragrafo; trascinare seleziona; `data-cur` su `.dx-stage` (con `DX_ATTR`) dice la forma del puntatore.
- `a11y.ts`: una copia del testo di ogni pagina visibile (`.dx-a11y`) per i lettori di schermo, aggiornata dopo ogni comando.
- Dal contesto (T21): i clic e i trascinamenti con `ctx.pointer.claim(10, …)`, la priorità più bassa; la selezione è `ctx.pane`; `ctx.state.readonly` spegne i comandi di modifica; cursore e selezione sul livello `ctx.layers.marks`.
- Scene: `documenti-scrivi` (testo scritto e selezione), `documenti-ime`.
- Togliere `attende` dai pezzi di `conformita/documenti/immissione.mjs`.
Dal prototipo: `PLAN-ui/src/docx-view.js` (le funzioni dette), `docx.css` (forme del cursore, selezione, lampeggio, campo dell'IME, testo per i lettori di schermo); scene `dxsel`, `dx31ime`.
Casi limite: tasto tenuto premuto (i comandi si accodano, la pittura segue); scrittura durante un salvataggio; IME a metà quando il riquadro perde il fuoco; incolla di 50 MB (tetto, detto); un documento di sola lettura (niente comandi di modifica, la selezione sì); selezione che attraversa le pagine; scrittura da destra a sinistra; nessuna chiamata IPC per tasto (solo il worker).
Fatto quando: test con il worker finto (un tasto = un comando con la selezione giusta, IME confermato una volta, i clic contati, appunti); `npm run bench:a11y` verde sulle scene nuove; `npm run bench:conformita -- --prototipo=documenti --only=immissione` verde in chiaro e in scuro; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T25 · Gli stati del documento

Perché: il documento che si carica, il file rotto, le parti protette o conservate, «Quali?», le guide dei margini, la cornice di intestazione e piè di pagina e la copia .docx dei formati vecchi hanno ognuno una faccia nel simulatore.
Tocca: `apps/client/src/editors/documenti/states/` (`index.ts` riempito, più `loading.ts`, `broken.ts`, `bands.ts`, `missing.ts`, `guides.ts`, `header-footer.ts`, `save-copy.ts`, `strings.ts` e i loro test), `apps/client/bench/scene/documenti/stati.mjs`, `apps/client/bench/conformita/documenti/stati.mjs`, `apps/client/bench/moto-documenti/stati.mjs`.
Non toccare: `surface.ts` e le altre parti; il tema.
Dipende da: T21
Cosa fare:
- Da `dxBands`, `dxBrokenCard`, `dxSaveCopy`, `dxHF*`.
- Caricamento: la pagina che si carica (`data-loading`) finché la prima pagina non è dipinta.
- File rotto: la scheda accanto al corpo (`data-broken`), col motivo e i gesti che il simulatore ha.
- Bande: sola lettura e parti conservate (`.dx-band` con `data-k`).
- «Quali?»: l'elenco di `meta.missing`.
- Guide dei margini (`data-guides`) solo quando la geometria della pagina cambia, e il lampo dei margini.
- Intestazione e piè di pagina: la cornice (`.dx-hf`, `data-k` = `hdr` o `ftr`, `data-on`) quando ci si entra con doppio clic.
- «Salva una copia .docx» per .rtf e .doc: `writePackage` con `create: true` e il nome `<nome>.docx` (se esiste, `<nome> (2).docx` e così via), poi apre la copia.
- Dal contesto (T21): intestazione e piè col doppio clic in `ctx.pointer.claim(20, …)` e `ctx.state.hf`; la copia .docx parte anche dall'evento `save-copy` del bus; Esc esce dalla testata con un livello di `ctx.keys`. Icone: solo nomi già registrati (T21). Il chip «Si scrive» della cornice non c'è per i documenti, come nel simulatore: lo dicono le bande.
- Scene: `documenti-carica`, `documenti-rotto`, `documenti-vecchio` (.rtf), `documenti-quali`, `documenti-testa`.
- Togliere `attende` dai pezzi di `conformita/documenti/stati.mjs`.
Dal prototipo: `PLAN-ui/src/docx-view.js` (le funzioni dette), `docx.css` righe 22, 62-65, 104-105, 119-120, 129; scene `dx31carica`, `dx31formati`, `dx31quali`, `dx31testa`.
Casi limite: caricamento lunghissimo (stato che lo dice dopo 2 s); file rotto e poi riparato sul disco; nome della copia lunghissimo o con caratteri vietati; la cartella di sola lettura; `missing` vuoto (niente «Quali?»); moto ridotto (niente lampo).
Fatto quando: test di ogni stato con il finto; `npm run bench:conformita -- --prototipo=documenti --only=stati` verde in chiaro e in scuro; scene guardate nelle due luci e strette; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T26 · Gli oggetti

Perché: immagini, forme, caselle di testo ed equazioni si scelgono, si spostano e si ridimensionano con le maniglie; un disegno SVG si apre nell'editor del disegno (ADR 0226 punto 7).
Tocca: `apps/client/src/editors/documenti/objects/` (`index.ts` riempito, più `handles.ts`, `frame.ts`, `lasso.ts`, `drawing.ts`, `strings.ts` e i loro test), `apps/client/bench/scene/documenti/oggetti.mjs`, `apps/client/bench/conformita/documenti/oggetti.mjs`, `apps/client/bench/moto-documenti/oggetti.mjs`.
Non toccare: `surface.ts` e le altre parti; `editors/spatial/` (si apre con l'ingresso che usa oggi l'editor dei documenti); il tema.
Dipende da: T21
Cosa fare:
- Da `dxObj*`: scegliere un oggetto (clic), le maniglie (`data-h`), la cornice (`.dx-frame` con `data-k` = `tb` o `eq`), spostare, ridimensionare, ruotare; ogni gesto finito è un comando del motore (non ogni movimento del puntatore).
- Il lazo degli oggetti (riquadro).
- Disegno: doppio clic o Invio su un'immagine SVG di Fub apre l'editor del disegno; al ritorno `set_picture` col nuovo SVG; il PNG di ripiego lo fa l'host al salvataggio (T14).
- Tastiera: frecce spostano di 1 pt (Maiusc 10 pt), Canc cancella, Esc toglie la scelta.
- Dal contesto (T21): `ctx.pointer.claim(30, …)` sopra un oggetto; `ctx.state.selectedObject`; Esc con un livello di `ctx.keys`; ascolta `drawing:new` (Inserisci ▸ Disegno di T27) e `drawing:open`; le voci sull'oggetto nel menu del tasto destro con `ctx.offer.menu` (target `image`).
- Scene: `documenti-oggetti` (un oggetto scelto con le maniglie), `documenti-lazo`.
- Togliere `attende` dai pezzi di `conformita/documenti/oggetti.mjs`.
Dal prototipo: `PLAN-ui/src/docx-cmd.js` (dxObj*), `docx.css` righe 69-81 (cornice e maniglie), lazo; scena `dx31lazo`.
Casi limite: oggetto ancorato che scorre col testo; oggetto in un'intestazione; oggetto ruotato; oggetto più grande della pagina; documento di sola lettura (si sceglie, non si sposta); disegno aperto e documento chiuso nel frattempo.
Fatto quando: test delle maniglie e dei comandi col worker finto; test dell'andata e ritorno del disegno; `npm run bench:conformita -- --prototipo=documenti --only=oggetti` verde in chiaro e in scuro; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T27 · La barra, i comandi e il menu

Perché: la barra dell'ufficio dà all'utente tutti i comandi del documento (formato, stili, inserisci, revisioni, trova), con la mini-barra sulla selezione e il menu del tasto destro.
Tocca: `apps/client/src/editors/documenti/bar/` (`index.ts` riempito, più `spec.ts`, `format.ts`, `styles.ts`, `insert.ts`, `track.ts`, `find.ts`, `mini.ts`, `context-menu.ts`, `commands.ts`, `strings.ts` e i loro test), `apps/client/bench/scene/documenti/barra.mjs`, `apps/client/bench/conformita/documenti/barra.mjs`, `apps/client/bench/moto-documenti/barra.mjs`.
Non toccare: `kit/office-bar/` e `forms/` (si usano); le altre parti; il tema.
Dipende da: T9, T11, T21
Cosa fare:
- `spec.ts` da `dxBarSpec`: le schede Home, Inserisci, Layout, Riferimenti, Revisione, Visualizza, Disegna, con i gruppi e i comandi del simulatore. La scheda Disegna chiama la parte `ink` (T30).
- `format.ts` da `dxFmt`; `styles.ts` da `dxSetStyle` con la galleria e i moduli di T11; `insert.ts` da `dxInsert*` (tabella, immagine, equazione con il modulo di T11, forma, casella, nota, intestazione, piè, sommario, salto di pagina e di sezione, Disegno: un disegno SVG nuovo aperto subito nell'editor del disegno); `track.ts` da `dxTrack`; `find.ts` da `dxFind*` e `dxReplace` (risultati `.dx-hits`, quello corrente con `data-cur`); `mini.ts` da `dxMini`; `context-menu.ts` (taglia, copia, incolla, formato, stile, commento).
- Lo stato dei pulsanti (attivo, disattivo) segue la selezione dopo ogni comando.
- `commands.ts`: l'oggetto `SurfaceEditorActions` dato con `ctx.offer.actions`, con gli id di `editors/core/editor-actions.ts` dove il significato è lo stesso dell'editor di oggi: così palette, scorciatoie e menu della shell li trovano. Un comando che quegli id non hanno resta nella barra; nessun id nuovo nel contratto della shell senza un bisogno scritto nel rapporto.
- Dal contesto (T21): la barra scrive `ctx.state.tab`; il pulsante Commento emette `comment:new` e Inserisci ▸ Disegno `drawing:new`; `context-menu.ts` dà le sezioni (appunti, formato, inserisci) con `ctx.offer.menu` e la shell disegna il menu (`editor-menu.ts`); `mini.ts` disegna la `.of-mini` sulla selezione, e la superficie non dà `miniBar`; «Registra» nella banda di stato con `ctx.offer.status` (`beat` quando si accende); la barra e la ricerca nel giro di F6 con `ctx.offer.zone`. Icone: solo nomi già registrati (T9, T21).
- Il pulsante «Cita nella nota» della mini-barra del simulatore non c'è (Fuori scope; l'eccezione l'ha già scritta T6).
- Scene: `documenti-barra` (scheda Home), `documenti-inserisci`, `documenti-trova`, `documenti-mini`.
- Togliere `attende` dai pezzi di `conformita/documenti/barra.mjs`.
Dal prototipo: `PLAN-ui/src/docx-bar.js` (dxBarSpec), `docx-cmd.js` (dxFmt, dxSetStyle, dxInsert*, dxTrack, dxFind*, dxReplace, dxMini); scene `dxcmd`, `dxfind`, `dxsez`.
Casi limite: comando su una selezione vuota; documento di sola lettura (comandi di modifica disattivi con il motivo); in Lettura e nei file di sola lettura la ricerca non ha né il bottone né la riga di «Sostituisci» (Ctrl H apre solo la ricerca; tornati in Pagina il bottone torna: `dxCanRep`, `dxFindSync`, scene `dxviste` e `dx31formati`); file che non si apre (tutti i comandi della barra spenti col motivo «il file non si apre: recupera il testo o riprova», nessuno stato premuto, i valori a «—»: `DX_BROKEN_OFF`); trova senza risultati; sostituisci tutto su 10 000 risultati (un comando, un annulla); riquadro stretto (la barra si stringe come in T9); scorciatoie che coincidono con quelle della shell (vince quella del documento solo col fuoco nel documento).
Fatto quando: test della barra col worker finto (ogni comando manda il comando giusto, lo stato segue la selezione, trova e sostituisci); `npm run bench:conformita -- --prototipo=documenti --only=barra` verde in chiaro e in scuro; scene guardate nelle due luci e strette; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T28 · Le viste, lo zoom e la Carta adattata

Perché: i modi Pagina, Scrittura e Lettura, lo zoom della barra di stato, la carta adattata alla larghezza e la notte del documento sono come nel simulatore, con il loro moto.
Tocca: `apps/client/src/editors/documenti/views/` (`index.ts` riempito, più `modes.ts`, `zoom.ts`, `fit.ts`, `night.ts`, `strings.ts` e i loro test), `apps/client/bench/scene/documenti/viste.mjs`, `apps/client/bench/conformita/documenti/viste.mjs`, `apps/client/bench/moto-documenti/viste.mjs`.
Non toccare: le altre parti; `theme/content-look.ts` salvo un bisogno scritto; `shells/scrittoio/frame/status-band.ts` (mostra già gli adattamenti che la superficie offre); il tema.
Dipende da: T21
Cosa fare:
- `modes.ts` da `docxMode`: `data-mode` (`pagina`, `scrittura`, `lettura`) con `DX_ATTR`; Scrittura nasconde la cornice delle pagine; Lettura è di sola lettura.
- `zoom.ts` da `dxZoom*`: il riquadro dello zoom della barra (`kit/office-bar/zoom-box.ts`), gradini, Ctrl+rotella, Ctrl+0. Lo zoom del documento è del riquadro e sta in memoria; non è `appearance.zoom`, che è lo zoom dell'interfaccia.
- `fit.ts` da `dxFit` e `dxkRoom`: Automatico, Adatta larghezza e Pagina intera; la pagina lascia posto alla striscia dell'astuccio quando sta in piedi (`ctx.state.dock`, scritto da T30). Adatta larghezza e Pagina intera vanno anche alla shell con `ctx.offer.paperFit` (`PaperFit` = `width` | `page`), che la banda di stato mostra già; Automatico resta nel riquadro dello zoom.
- `night.ts` da `dxTone`: `data-paper` e `data-ink` come nel prototipo. «Carta adattata» è l'interruttore del riquadro dello zoom: chiede `ctx.shell.requestLook("adattato")` o `("file")`, e ciò che si vede lo dice `ctx.state.look` (la classe `look-*` che la shell mette; il predefinito viene dall'impostazione `appearance.content-look` di oggi). In Scrittura l'aspetto è `tema`.
- Nessuna impostazione nuova: il modo è del riquadro (lo ricorda la shell; lo si chiede con `ctx.shell.requestMode`), l'aspetto della carta è quello di `theme/content-look.ts`, lo zoom si ricorda per riquadro in memoria.
- Il moto del cambio di modo e della carta adattata, con la coreografia in `moto-documenti/viste.mjs` e il moto ridotto.
- Scene: `documenti-scrittura`, `documenti-lettura`, `documenti-notte`, `documenti-zoom`.
- Togliere `attende` dai pezzi di `conformita/documenti/viste.mjs`.
Dal prototipo: `PLAN-ui/src/docx-view.js` (dxFit, dxZoom*, docxMode), `docx-bar.js` (dxkRoom), `docx.css` righe 8, 14, 17, 34, 37, 51-52, 149-153; scene `dxviste`, `dxlayout`.
Casi limite: zoom al minimo e al massimo; riquadro strettissimo (sotto la larghezza minima della pagina: si scorre); cambio di modo durante un salvataggio; due riquadri in modi diversi sullo stesso documento (il modo è del riquadro); moto ridotto; `appearance.content-look` = `file` (la carta si apre bianca, l'interruttore spento); un riquadro salvato in un modo che l'editor di oggi chiamava allo stesso modo (lo ritrova).
Fatto quando: test dei modi, dello zoom e della carta adattata (il clic chiede l'aspetto alla shell, la classe `look-*` ridipinge, `paperFit` offre gli adattamenti solo in Pagina); `npx vitest run bench/motion.test.ts` verde; `npm run bench:conformita -- --prototipo=documenti --only=viste` verde in chiaro e in scuro; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T29 · I pannelli: Revisioni, Commenti, Proprietà

Perché: le revisioni si accettano e si rifiutano, i commenti si leggono e si rispondono, le proprietà del documento si vedono, nei pannelli laterali di Fub.
Tocca: `apps/client/src/editors/documenti/side/` (`index.ts` riempito, più `revisions.ts`, `comments.ts`, `thread.ts`, `properties.ts`, `author.ts`, `strings.ts` e i loro test), `apps/client/bench/scene/documenti/pannelli.mjs`, `apps/client/bench/conformita/documenti/pannelli.mjs`, `apps/client/bench/moto-documenti/pannelli.mjs`.
Non toccare: le altre parti; `editors/text/profiles/markdown/comments/author.ts` (si usano le sue chiavi, non si cambia); il tema.
Dipende da: T21
Cosa fare:
- Da `dxRev*`, `dxComment*`, `dxThread`, `dxBoxBody`.
- Revisioni: elenco con autore, data, tipo; accetta, rifiuta (`data-dx-acc`, `data-dx-rej`), accetta tutte, rifiuta tutte; le note che spariscono (`data-dx-drop`); nel riquadro stretto si accetta dal menu «…».
- Commenti: bolle nel margine (`.dx-bub`, `data-on` quella scelta), discussione con risposte, risolto (`data-done`), pagine (`data-paged`).
- Proprietà: titolo, autore, parole, pagine, date, dal motore.
- Autore: `PROFILE_NAME_KEY` e `COMMENTS_AUTHOR_KEY` di `author.ts`; il campo nel pannello scrive l'impostazione.
- Dal contesto (T21): i tre pannelli sono `SurfacePanel` dati con `ctx.offer.panel`, e la shell li mostra nell'ispettore come fa oggi con l'editor dei documenti; l'evento `comment:new` apre Commenti con `ctx.shell.showPanel("comments")`; le bolle nel margine stanno su `ctx.layers.marks`. Icone: solo nomi già registrati (T21).
- Scene: `documenti-revisioni`, `documenti-commenti`, `documenti-proprieta`, `documenti-revisioni-stretto`.
- Togliere `attende` dai pezzi di `conformita/documenti/pannelli.mjs`.
Dal prototipo: `PLAN-ui/src/docx-side.js`, `docx.css` righe 142-145, 165, 171; scene `dxrev`, `dxstretto`.
Casi limite: 1000 revisioni (elenco virtuale); commento lunghissimo; autore vuoto (si usa «Anonimo» tradotto); revisione in un'intestazione; documento di sola lettura (si legge, non si accetta); accettare mentre un salvataggio è in volo.
Fatto quando: test dei pannelli col worker finto (accetta, rifiuta, rispondi, autore scritto nell'impostazione); `npm run bench:conformita -- --prototipo=documenti --only=pannelli` verde in chiaro e in scuro; scene guardate nelle due luci e strette; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T30 · L'inchiostro nel documento

Perché: con la scheda Disegna si scrive a mano sul documento con l'astuccio ricco; ogni tratto è un oggetto vero del documento, si annulla, si sceglie col lazo, diventa forma, si riproduce.
Tocca: `apps/client/src/editors/documenti/ink/` (`index.ts` riempito, più `strip.ts`, `stroke.ts`, `lasso.ts`, `replay.ts`, `auto-shape.ts`, `strings.ts` e i loro test), `apps/client/bench/scene/documenti/inchiostro.mjs`, `apps/client/bench/conformita/documenti/inchiostro.mjs`, `apps/client/bench/moto-documenti/inchiostro.mjs`.
Non toccare: `kit/pen-case/` (si usa); `bar/` (la scheda Disegna chiama già questa parte); le altre parti; il tema.
Dipende da: T12, T26, T27
Cosa fare:
- Da `dxInk*`, `dxInkLasso`, `dxInkReplay`, `dxInkAuto`, `dxInkFromShape`, `dxkShow`.
- `strip.ts`: la striscia dell'astuccio sul documento (`.dx[data-dxk]`, `data-tool`, `data-drag`) quando la scheda Disegna è aperta; tasti V, P, Maiusc+P, E, Esc a strati (Esc chiude prima la selezione, poi l'attrezzo, poi la striscia).
- `stroke.ts`: un tratto finito = un comando `ink` del motore con penna, colore, larghezza e campioni (con l'estensione di T10 sul disco); un tratto = un annulla; l'evidenziatore sta sotto il testo; ancorato al paragrafo (l'atomo d'ancora a offset 0); l'inchiostro non è una revisione, anche con le revisioni accese; levigatura di Chaikin con tetto.
- `lasso.ts`: il lazo prende inchiostro e forme libere; la gomma prende solo inchiostro.
- `auto-shape.ts`: tenendo ferma la penna, il tratto diventa forma (`inkShape` di `src/ink/shape.ts`); le forme nate dalla penna sono oggetti del documento.
- `replay.ts`: «Riproduci» anima i tratti nell'ordine; parte anche col moto ridotto, perché la chiede l'utente.
- Dal contesto (T21): attiva quando `ctx.state.tab` è `disegna`; `ctx.pointer.claim(40, …)` finché un attrezzo è scelto (`ctx.state.tool`); Esc a strati con tre livelli di `ctx.keys`; scrive `ctx.state.dock` (dove sta la striscia), che `fit.ts` di T28 legge; un tratto finito è un `ctx.doc.cmd`.
- Scene: `documenti-penna`, `documenti-lazo-inchiostro`, `documenti-riproduci` (a riposo, a fine riproduzione).
- Togliere `attende` dai pezzi di `conformita/documenti/inchiostro.mjs`.
Dal prototipo: `PLAN-ui/src/docx-ink.js`, `docx-bar.js` (dxkShow), `docx.css` righe 89-92, 238-240; `LEGGIMI.md` «v25c»; scene `dxpenna`, `dxk1`-`dxk4`.
Casi limite: tratto che attraversa due pagine (va sulla pagina dove inizia); 2000 tratti su una pagina (`MAX_INK_PER_PAGE`: oltre, il comando è rifiutato con il motivo); un documento .odt (l'inchiostro si salva come SVG col codec di Fub); documento di sola lettura (striscia spenta); penna e dito insieme; annulla durante un tratto.
Fatto quando: test col worker finto (tratto → comando, un annulla per tratto, lazo e gomma, forma, riproduzione); andata e ritorno di un tratto su un .docx vero del corpus nel banco; `npm run bench:conformita -- --prototipo=documenti --only=inchiostro` verde in chiaro e in scuro; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T31 · Il correttore

Perché: le parole sbagliate si sottolineano e si correggono con il correttore di Fub, nella lingua del documento; il correttore del motore resta spento.
Tocca: `apps/client/src/editors/documenti/proof/` (`index.ts` riempito, più `proof.ts`, `marks.ts`, `menu.ts`, `strings.ts` e i loro test), `apps/client/bench/scene/documenti/correttore.mjs`, `apps/client/bench/conformita/documenti/correttore.mjs`.
Non toccare: `editors/core/proof.ts` e la rotta `fub.proof` (si usano); `crates/fub-features/`; le altre parti; il tema.
Dipende da: T21
Cosa fare:
- `proof.ts`: per i paragrafi visibili e cambiati, il testo con gli offset dal worker; la richiesta a `fub.proof` con `query_index` come fa oggi l'editor; mai una richiesta per tasto (a riposo, per paragrafo).
- Lingua: quella del documento (`meta.lang` o del paragrafo) prima, poi l'impostazione `proof.language`.
- `marks.ts`: le sottolineature su `ctx.layers.marks`; `menu.ts`: suggerimenti, ignora, aggiungi al dizionario, dati con `ctx.offer.menu` con una priorità sopra quella del testo e sotto quella dell'oggetto (la shell disegna il menu).
- Scena: `documenti-correttore` (una parola sbagliata sottolineata e il menu aperto).
- Togliere `attende` dai pezzi di `conformita/documenti/correttore.mjs`.
Dal prototipo: le sottolineature e il menu del correttore del simulatore (`docx.css`, `docx-cmd.js`).
Casi limite: lingua senza dizionario (nessuna sottolineatura, detto una volta); documento di 500 pagine (solo i paragrafi visibili); una risposta che arriva dopo che il paragrafo è cambiato (si scarta); documento di sola lettura (si sottolinea, non si corregge).
Fatto quando: test con il finto (paragrafi cambiati → una richiesta, lingua scelta bene, risposta vecchia scartata, sostituzione); `npm run bench:conformita -- --prototipo=documenti --only=correttore` verde in chiaro e in scuro; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T32 · Il passaggio all'editor nuovo

Perché: quando tutti i pezzi ci sono, tutti i documenti passano all'editor nuovo senza bandiera, e la documentazione racconta il presente.
Tocca: `apps/client/src/editors/core/component-surfaces.ts`, `apps/client/src/editors/core/bootstrap.ts`, `apps/client/src/editors/core/cards/kinds/document.ts`, `apps/client/src/editors/documenti/surface.ts`, `apps/client/src/editors/documenti/flag.ts` e il suo test (tolti: chi chiamava `editorDocumentiNuovo()` non la chiama più), `apps/client/bench/scene/shell-scrittura.mjs` (le scene `document-*`), `apps/client/bench/scene/shell-documenti.mjs` e `scene/documenti/*.mjs` (le query senza bandiera), `apps/client/bench/fake-ipc-documenti.ts`, `apps/client/src/theme/scrittoio/attrs-writers.test.ts` (nuovo), `apps/client/bench/webview/budgets.json`, `docs/architecture/components-and-boundaries.md`, `docs/architecture/frontend-and-ipc.md`, `docs/architecture/motori.md`, `docs/architecture/rich-surface-and-proofing.md`, `docs/product/word-documents.md`, `docs/reference/rich-projection.md`, `docs/reference/ipc-contract.md`, `docs/map/repo.md`, `docs/map/dove-sta-x.md`, `docs/map/pagine.md`, `docs/map/ownership.md`.
Non toccare: `editors/rich/` e `src/scrittura/` (li toglie T33); i comandi IPC vecchi (`write_document` per i documenti resta finché T33 non toglie chi lo usa).
Dipende da: T22, T23, T24, T25, T26, T27, T28, T29, T30, T31
Cosa fare:
- .docx, .odt, .rtf e .doc vanno sempre all'editor nuovo; la bandiera sparisce; le schede usano sempre la miniatura nuova.
- Le scene `document-*` di oggi mostrano l'editor nuovo (le foto cambiano: le rifà il runner).
- `attrs-writers.test.ts`: ogni costante dei tre `attrs.ts` ha almeno uno scrittore fuori da `attrs.ts` (cerca `dataset.<nome>`, `data-<nome>` o la costante usata in un `setAttribute`/`dataset`).
- Nell'app vera su WebKitGTK (sul PC, finestra di prova, con una copia del vault di prova, mai il vault vero): il worker parte con la CSP vera, la compilazione e l'apertura si misurano; i numeri entrano in `budgets.json` (modulo e istanziazione) e nel rapporto.
- Documentazione: la pagina dell'editor dei documenti (oggi `rich-surface-and-proofing.md`: riscritta o rinominata, coi link aggiornati) descrive worker, pittore, parti, sessione, bozze, caratteri; `rich-projection.md` dice che la proiezione resta solo per migrare le bozze e per l'esportazione; `word-documents.md` racconta quello che l'utente vede; le mappe (`repo.md` riga 71, `dove-sta-x.md` riga 109, `pagine.md`, `ownership.md` riga 35) puntano ai posti nuovi.
Dal prototipo: nessuno (i pezzi sono già passati); controllo finale di tutte le aree: `npm run bench:conformita -- --prototipo=documenti`.
Casi limite: un documento aperto con l'editor vecchio in una scheda ripristinata (si riapre con il nuovo); bozze vecchie della proiezione (le converte T18); `warm_engine` (riscalda ancora l'host; il modulo del worker si scarica al primo documento); un utente con l'impostazione `documenti.carta` mai scritta (default).
Fatto quando: nessun documento apre più l'editor vecchio (test di `component-surfaces`); `attrs-writers.test.ts` verde; tutte le aree della conformità verdi in chiaro e in scuro; `npm run bench:a11y` e `npm run bench:verify` verdi (foto nuove dal runner); misure dell'app vera nel rapporto; `scripts/check.sh --rapido` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T33 · Togliere ProseMirror e l'editor vecchio

Perché: l'editor vecchio non lo usa più nessuno; tenerlo vuol dire due modelli, dipendenze e regole in più.
Tocca: `apps/client/src/editors/rich/` (tolto), `apps/client/src/scrittura/` (tolto), `.github/scripts/check-prosemirror-boundary.mjs` (tolto), `.github/workflows/ci.yml` e `scripts/check.sh` (se lo chiamano), `apps/client/package.json` (le dipendenze ProseMirror, righe 60-66) e `apps/client/package-lock.json` (rigenerato con `npm ci` dopo la modifica, mai `npm install`), `apps/client/bench/motion-rules.mjs` (le coreografie di `editors/rich`, righe 993-1102) e `apps/client/bench/motion.test.ts`, `apps/client/src/theme/scrittoio/skin/rich.css`, `anatomia/rich.ts`, `structure/rich.css`, `skin/tabella.css`, `structure/ribbons.css` (solo gli hook `rich-*`), `skin.css` e `structure.css` (rigenerati), gli altri importatori: `.github/scripts/check-inline-styles.mjs`, `.github/scripts/check-tabella-boundary.mjs`, `apps/client/bench/warmup.test.ts`, `apps/client/src/README.md`, `apps/client/src/editors/core/bootstrap.ts`, `editors/core/cards/kinds/document.ts`, `editors/core/component-editors.test.ts`, `editors/core/component-surfaces.ts`, `editors/spatial/motore/standing.ts`, `kit/json-equal.ts`, `state/mode-menu.test.ts`, `ui/icon-names.test.ts`, `ui/icons.test.ts`; il comando `write_document` e i suoi permessi solo se nessun altro lo usa; `.github/scripts/source-size-ceilings.txt` (`--aggiorna`); la documentazione che nomina ProseMirror.
Non toccare: nel pezzo `rich` del tema restano content-look, task-due, task-reminder, reminders-startup, tasks-block, day-page e i commenti delle note (si tolgono solo gli hook `rich-*`); la proiezione Rust (serve alla migrazione delle bozze e all'esportazione); `src/ink/` e `kit/pen-case/`.
Dipende da: T32
Cosa fare:
- Togliere le due cartelle e la guardia di ProseMirror; aggiornare ogni importatore dell'elenco (spostare altrove ciò che serve ancora, es. `kit/json-equal.ts` se lo usa altro).
- Togliere le dipendenze ProseMirror da `package.json` e rigenerare il lock.
- Togliere le coreografie dell'editor vecchio e la sua cartella dai sorgenti guardati del moto.
- Tema: solo gli hook `rich-*` escono; rigenerare `skin.css` e `structure.css`.
- `node .github/scripts/check-source-size.mjs --aggiorna` per abbassare i tetti dei file accorciati.
- La documentazione non nomina più ProseMirror come presente.
Dal prototipo: nessuno
Casi limite: un test di un'altra area che importava un aiuto da `editors/rich` (spostare l'aiuto, non il test); un'icona registrata solo da `editors/rich` ma usata altrove; il supply chain di npm (`npm-supply-chain.yml` deve restare verde col lock nuovo); un comando IPC che sembra inutile ma lo usa la finestra documento.
Fatto quando: nessun file nomina `prosemirror` fuori dalla storia (`git grep -i prosemirror` vuoto in `apps/` e `.github/`); il presidio del tema verde; tutti i test del client verdi; `scripts/check.sh --rapido` verde, poi `scripts/check.sh` largo dalla coda.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare
