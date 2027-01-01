# VectorCraft vendorizzato

Questa cartella contiene il motore di
[VectorCraft](https://github.com/storytold/vectorcraft), copiato con le tredici
patch elencate qui sotto. Fub non dipende da VectorCraft via Git: `deny.toml`
ammette soltanto crates.io, e i crate non sono pubblicati là.

Il fork [`Fubeo/vectorcraft`](https://github.com/Fubeo/vectorcraft) è il
mirror: il campo `mirror` di `upstream.lock` lo nomina, `update` senza lock
parte da lì e `verify-upstream` lo prova dopo l'upstream.

Venti crate: la geometria, il colore e il modello del documento (`geom`,
`color`, `doc`), le operazioni sui tracciati, i pennelli e la vettorizzazione
(`pathops`, `brush`, `trace`), il testo (`text`), gli effetti (`effects`) con
l'host dei plug-in WebAssembly (`plugins`), il 3D (`three-d`), il
renderizzatore (`render`), l'SVG e il formato nativo (`svg`, `format`), i
lettori di DXF, EMF/WMF e Affinity (`cad`, `metafile`, `affinity`), il
controllo degli script (`scriptcheck`), gli strumenti (`tools`), la facciata
con la sessione e i comandi (`engine`) e gli aiuti dei test (`testkit`). Non
sono copiati: l'interfaccia (`ui-egui`, salvo nove file e una cartella da
leggere, vedi sotto), il server MCP (`mcp`), le app (`apps/*`), `xtask`, il
PDF (`crates/pdf`) e l'EPS (`crates/eps`).

## Riferimento

- repository: `https://github.com/storytold/vectorcraft`
- commit: `cfb30d8139161cf1722dfabf3046741a0b21b3da` (2026-11-02, versione
  `0.20.0`)
- licenza del codice: `MIT OR Apache-2.0` (`LICENSE-MIT`, `LICENSE-APACHE`)

## Cosa è copiato

| Percorso qui | Percorso upstream | Patch che lo toccano |
|---|---|---|
| `crates/geom/`, `brush/`, `trace/`, `plugins/`, `three-d/`, `format/`, `cad/`, `metafile/`, `affinity/`, `scriptcheck/`, `testkit/` | gli stessi | nessuna |
| `crates/tools/` | `crates/tools/` | `0014` (`src/dimension.rs`) |
| `crates/pathops/` | `crates/pathops/` | `0011` (`src/pathfinder.rs`, `src/planar/tests.rs`, `proptest-regressions/planar/tests.txt` nuovo), `0012` (`src/offset.rs`) |
| `crates/effects/` | `crates/effects/` | `0001` (`Cargo.toml`, `src/catalog.rs`, `src/geometry.rs`, `src/params.rs`); `0008` (`src/pixel.rs`, `src/pixel/loaded.rs`) |
| `crates/color/` | `crates/color/` | `0008` (`src/cms.rs`, `src/cms/icc.rs`) |
| `crates/doc/` | `crates/doc/` | `0008` (`src/mem.rs`, `src/placed_document.rs`); `0014` (`src/dimension.rs`, `src/document.rs`, `src/lib.rs`) |
| `crates/text/` | `crates/text/` | `0008` (`src/lib.rs`, `src/fontdb.rs`, `src/fontdb/db.rs`, `src/fontdb/dirs.rs`) |
| `crates/render/` | `crates/render/` | `0001` (`Cargo.toml`, una dipendenza dei test); `0003`, `0007` (`src/tests/placed_document.rs`); `0005` (`src/pattern/tests.rs`, `src/addons/halftone/tests.rs`); `0006` (`src/tests.rs`); `0008` (`src/lib.rs`, `src/images.rs`, `src/placed_document.rs`, `src/addons/halftone.rs`) |
| `crates/svg/` | `crates/svg/` | `0004` (`src/import/convert.rs`, `tests/it/prop_svg.rs`); `0009` (`src/lib.rs`, `src/recipe.rs` nuovo); `0016` (`src/import.rs`, `src/import/importer.rs`, `src/import/layers.rs`, `tests/it/symbols_layers.rs`) |
| `crates/engine/` | `crates/engine/` | `0001` (22 file: `Cargo.toml`, 12 di `src/`, 9 di test); `0002` (85 file: `Cargo.toml`, 23 di `src/`, 61 di test); `0008` (`src/file_access.rs`, `src/lib.rs`, `src/tables.rs` nuovo); `0013` (`src/cmd/brushsym/symbols.rs`, `src/tests/brushsym.rs`); `0014` (`src/cmd/dimension.rs`, `tests/it/dimensions.rs`); `0015` (`src/cmd/docinfo.rs`) |
| `crates/ui-egui/src/menus/ui_commands.rs`, `panels.rs`, `panels/`, `i18n/it.tsv`, `workspaces.rs`, `shortcut_editor.rs`, `addons/arrange.rs`, `addons/pathtools/corner.rs`, `addons/pathtools/shared_edge.rs` | gli stessi | nessuna |
| `xtask/src/sha256.rs`, `xtask/affinity-corpus.sha256` | gli stessi | nessuna |
| `assets/fonts/` | `assets/fonts/` | nessuna |
| `LICENSE-MIT`, `LICENSE-APACHE`, `NOTICE`, `ASSETS.md` | gli stessi | nessuna |
| `rustfmt.toml` | lo stesso | nessuna |

Di `ui-egui` ci sono soltanto i file da cui
`tools/disegno-mappa/estrai.mjs` legge la mappa del disegno
(`crates/fub-disegno/mappa.tsv`, vedi
[`tools/disegno-mappa/README.md`](../../tools/disegno-mappa/README.md)):
i comandi dell'interfaccia (`UI_COMMANDS`), i pannelli, le etichette italiane,
gli spazi di lavoro, l'editor delle scorciatoie, e i tre file di `addons/` che
dichiarano le costanti con cui `UI_COMMANDS` nomina tre comandi. Sono testo da
leggere, non codice di Fub: il crate non ha qui il suo `Cargo.toml`, il
workspace di questa cartella non lo nomina e niente lo compila
(`cargo metadata --manifest-path vendor/vectorcraft/Cargo.toml` non lo vede).

Di `xtask` ci sono soltanto i due file che i test di `affinity` ed `engine`
includono con `#[path]` (la SHA-256 con cui il test del corpus Affinity
controlla i file, e il loro elenco): `xtask` non si copia e non gira.
`rustfmt.toml` è lo stile dell'upstream: `cargo fmt --all` di Fub segue le
dipendenze a percorso e controlla anche questi crate, con il `rustfmt.toml`
più vicino. Le righe delle patch sono formattate con lo stesso stile.
L'elenco esatto dei file di ogni patch è nelle sue intestazioni `diff --git`,
e `vendor.mjs vectorcraft report` lo incrocia con ciò che l'upstream cambia.

I manifest dei crate sono quelli dell'upstream (più le patch). Ereditano
versione, edizione, licenza, lint e dipendenze da `Cargo.toml` di questa
cartella, che è di Fub e non dell'upstream: un workspace con i venti crate,
fuori da quello di Fub (`exclude` nel `Cargo.toml` radice), con il suo
`Cargo.lock`. Le due librerie di craft-libs che il motore usa,
`craft-docpath` e `craft-vectorcraft-format`, non sono su crates.io: stanno
in `vendor/craft-docpath/` e `vendor/craft-vectorcraft-format/`, ognuna alla
sua revisione, e questo `Cargo.toml` le prende per percorso. Rispetto al
workspace dell'upstream, `flate2` (1.1.9), `image` (0.25.10) e `rustix` (1)
chiedono le versioni del `Cargo.toml` di Fub; il `Cargo.lock` risolve le
stesse versioni dell'upstream. Nessuna `[patch.crates-io]`: quelle
dell'upstream (`krilla`, i `hayro-*` di craft-libs) servono soltanto al PDF,
che qui non c'è.

I test dell'upstream girano qui, anche in CI, con `CRAFT_FONTS_DIR` vuoto
(`crates/text/build.rs` non scarica niente: senza la cartella di
craft-fonts `CRAFT_FONTS` è vuoto):

```text
CARGO_TARGET_DIR=target/vectorcraft cargo test --manifest-path vendor/vectorcraft/Cargo.toml --workspace --locked --no-fail-fast
```

Fuori dal workspace di Fub, i crate non passano dal suo
`cargo clippy --workspace --all-targets -- -D warnings`: i lint del
workspace qui sono `warnings = "allow"` e `clippy::all = "allow"`, con
`unsafe_code = "deny"` come nell'upstream. Gli avvisi li corregge
l'upstream, non una copia.

### Le patch

Le prime due patch spengono parti del motore che il disegno di Fub non usa,
perché non entrino nella build né nel lock. Entrambe sono **UPSTREAM-API**:
una feature in più, che l'upstream terrebbe accesa di serie. La terza, la
quinta, la sesta e la settima correggono test instabili dell'upstream, la quarta un difetto
dell'importazione SVG che un test a caso trovava (**UPSTREAM-BUGFIX**).
L'ottava dà al motore radici vuote in vigore e conta le sue tabelle
globali, la nona scrive e legge la ricetta di un singolo oggetto accanto al
suo elemento (entrambe **UPSTREAM-API**). L'undicesima e la
dodicesima portano qui correzioni che l'upstream ha già, completate
ciascuna in un punto; la tredicesima ne porta una da proporre (entrambi i
casi **UPSTREAM-BUGFIX**). La quattordicesima dice alle quote quanto vale un
pixel (**UPSTREAM-API**). La quindicesima lascia ai testi la loro forma
e la diciassettesima ai livelli il loro isolamento (**UPSTREAM-BUGFIX**).

| Patch | Tipo | File | Cosa fa | Upstream | Quando cade |
|---|---|---|---|---|---|
| `0001-importatori-opzionali` | UPSTREAM-API | 27 (`effects` 4, `engine` 22, `render` 1), +170 −13 | in `engine` le feature `metafile` (EMF, WMF), `affinity` (Affinity Designer) e `plugins` (i plug-in WebAssembly, con `effects/plugins`), spente; i crate diventano dipendenze opzionali, il codice che li chiama sta dietro `#[cfg]` | da proporre a monte: gli importatori e i plug-in dietro feature | quando l'upstream ha feature equivalenti |
| `0002-pdf-opzionale` | UPSTREAM-API | 85, tutti in `engine`, +540 −17 | toglie `vectorcraft-pdf` e `vectorcraft-eps` dalle dipendenze di `engine`; il codice del PDF, dell'EPS e dell'Illustrator (`.ai`), con i comandi che li leggono e li scrivono (`document.exportPdf`, la stampa, i predefiniti PDF e di stampa, `clipboard.importPdf`, …), sta dietro `#[cfg(feature = "pdf")]` | da proporre a monte: il PDF dietro una feature (`pdf = ["dep:vectorcraft-pdf", "dep:vectorcraft-eps"]`, accesa di serie) | quando l'upstream ha la feature |
| `0003-bitmap-trattenute` | UPSTREAM-BUGFIX | 1, in `render` (`src/tests/placed_document.rs`), +42 −1 | il test `a_ready_bitmap_draws_again_where_its_file_shows` cadeva a caso sui runner carichi (issue #382): il lavoratore in background poteva finire i bitmap fra `schedule` e la rilettura della cache in `draw_placed_bitmap`, e il primo disegno, che deve mostrare i segnaposto, li mostrava già. Il caricatore finto del test trattiene i file `held…` finché il primo disegno non è finito; l'asserzione resta la stessa | da proporre a monte | quando l'upstream rende il test deterministico |
| `0004-ellissi-importate` | UPSTREAM-BUGFIX | 2, in `svg` (`src/import/convert.rs`, `tests/it/prop_svg.rs`), +141 −1 | il proptest `plain_art_survives_visually` cadeva a caso in CI (issue #407): un `<ellipse>` scritto dall'esportazione tornava come le cubiche che usvg fa degli archi (quattro, otto o più, in `f32`, con due ancore `Corner`), non come l'ellisse di quattro ancore `Smooth` di partenza; uguale entro lo 0,03% dei raggi, ma vello appiattisce ogni curva con corde sue (0,25 px), e su un'ellisse stretta, con le punte più curve di mezzo pixel, i bordi vicino alle punte venivano diversi (0,400% di pixel > 0,200%). L'importazione riconosce dalla forma il tracciato di un'ellisse intera (`<circle>`, `<ellipse>` o un `<path>` con gli stessi archi, anche ruotato) e lo rifà come `shapes::ellipse`, partendo da ore 3 come in SVG; ogni altro tracciato resta com'è. Due test nuovi: il caso minimo trovato in CI e i cerchi e le ellissi importati | da proporre a monte | quando l'upstream legge le ellissi come le scrive |
| `0005-test-paralleli` | UPSTREAM-BUGFIX | 2, in `render` (`src/pattern/tests.rs`, `src/addons/halftone/tests.rs`), +41 −12 | due test cadevano soltanto sotto carico estremo, per un dato globale che un altro test cambiava in parallelo (issue #407; i contatori, già per thread, non c'entrano). `kept_tiles_count_the_images_they_could_not_decode`: la piastrella di un motivo che mostra immagini resta valida finché non cambiano i caratteri di `FontDb::global()`, e altri test dello stesso binario ne aggiungono; se capita fra due disegni, la piastrella si rifà (giustamente) e il conto viene 2: una misura presa mentre i caratteri cambiano si ripete con un documento nuovo. `unchanged_art_is_not_sampled_again`: i retini sono tenuti in una cache unica del processo di 8 voci, e `the_settings_change_the_dots` da solo ne fa 9; i cinque test dei retini ora girano uno alla volta (`serial()`, come in `placed_document.rs`). Le asserzioni restano le stesse | da proporre a monte | quando l'upstream rende i test indipendenti |
| `0006-immagini-non-lette` | UPSTREAM-BUGFIX | 1, in `render` (`src/tests.rs`), +6 −1 | `opacity_mask_with_undecodable_image_leaves_out_object` cadeva a caso sotto carico (issue #425): le immagini che non si leggono sono annotate per tutto il processo secondo il loro contenuto (`images.rs`, `set_undecodable`), e il suo primo disegno vuole la sua immagine ancora sconosciuta; `undecodable_image_in_mask_art_root_mask_leaves_out_outer_object` usava gli stessi byte (`not a PNG`) e, girato prima su un altro thread, la faceva già annotare. Ora l'immagine ha byte suoi, come le altre immagini rotte dei test; l'asserzione resta la stessa | da proporre a monte | quando l'upstream rende il test indipendente |
| `0007-attesa-dei-bitmap` | UPSTREAM-BUGFIX | 1, in `render` (`src/tests/placed_document.rs`), +14 −4 | i test di `placed_document` cadevano a caso sotto carico forte (`bitmaps still coming`, e a cascata `both files' bitmaps` nel test dopo): `settle()` aspettava i bitmap in background al più 10 s dall'inizio, e su una macchina carica ben oltre i suoi core i nove bitmap grandi di `nine_large_bitmaps_on_screen_are_not_made_again` arrivano uno dopo l'altro in più di 10 s. Ora si arrende solo se per 10 s non ne arriva nessuno (`generation()` fermo): un lavoratore bloccato fa ancora cadere il test | da proporre a monte | quando l'upstream aspetta i bitmap senza un tetto al tempo totale |
| `0008-nessuna-radice-e-tabelle` | UPSTREAM-API | 17 (`color` 2, `doc` 2, `effects` 2, `engine` 3, `render` 4, `text` 4; `engine/src/tables.rs` nuovo), +310 −8 | il disegno di Fub non tocca il disco (piano K6, T28): `AutomationRoots::deny_all()` sono radici vuote ma in vigore, con cui `check_read` e `check_write` rifiutano ogni percorso (a `cfb30d81` `AutomationRoots::new(&[], &[])` rende `None`, e senza radici non si controlla niente), e il MEMO dei documenti collocati non legge il disco quando ci sono radici; `set_system_fonts(false)` svuota le cartelle dei caratteri del sistema. `vectorcraft_engine::tables` elenca le otto tabelle globali che crescono con l'uso (crate, nome, che cosa le fa crescere), ognuna con il suo peso e, quando si può, il suo svuotamento; l'intestazione della patch dice la famiglia della mappa di ciascuna e che cosa resta fuori | da proporre a monte | quando l'upstream ha radici che negano tutto e un conto delle sue tabelle |
| `0009-ricetta-per-elemento` | UPSTREAM-API | 2, in `svg` (`src/lib.rs`; `src/recipe.rs` nuovo), +297 −3 | la ricetta di un oggetto ricco accanto alla grafica semplice che un'altra app mostra (piano K6, T27; [il formato](../../docs/reference/scene-format-recipe.md)): `<vectorcraft:recipe for="<id>" hash="…" v="1">` dentro un `<metadata>`, nel namespace `EDITING_NS`, con l'oggetto in JSON base64. `element_hash` è l'impronta dell'elemento senza il suo `transform` (uno spostamento tiene la ricetta); `recipes()` elenca le ricette di un file con i loro byte, il loro `<metadata>` e il suo percorso; `recipe_of`, `node_from_recipe` (con i tetti di un documento nativo), `node_recipe` e `apply_recipe` scrivono e leggono l'oggetto; `RecipeError` dice se una ricetta è rovinata, più nuova di `RECIPE_VERSION` o senza il suo oggetto; `body_hash` diventa pubblica. Il blocco `<vectorcraft:document>` non cambia | da proporre a monte | quando l'upstream scrive e legge una ricetta per elemento |
| `0010-jpeg-encoder-07` | FUB-ONLY | 1, in `render` (`src/encode/jpeg.rs`), +2 −2 | la densità JFIF con l'API di `jpeg-encoder` 0.7 (`PixelDensity` in pollici) invece dell'enum `Density` della 0.6: il workspace di Fub ha un solo `jpeg-encoder`, lo 0.7.1 che craft-libs chiede dalla 0.21 di WordCraft. I byte scritti non cambiano | no | quando l'upstream passa a `jpeg-encoder` 0.7 |
| `0011-fori-che-si-toccano` | UPSTREAM-BUGFIX | 3, in `pathops` (`src/pathfinder.rs`, `src/planar/tests.rs`; `proptest-regressions/planar/tests.txt` nuovo), +194 −1 | `regions`, e con lei Dividi, le fusioni Hard Mix e Soft Mix e il Generatore di forme, sbagliava quando due forme dentro un'altra si toccano in un punto solo (issue #943; `filled_faces_are_the_pathfinder_regions` cadeva a sorte): `linesweeper` percorre i due fori come un giro solo, stacca il secondo e lo segna contorno esterno, e `face_groups` si fidava. La figura grande perdeva un foro, e il foro usciva come un pezzo in più del suo colore. Ora un contorno il cui segno smentisce il verso fa raggruppare la passata secondo la geometria. In più, di Fub: la scatola che filtra i contorni si prova sul punto e non sulla scatola del foro, che per l'arrotondamento può uscire di un soffio dal contorno che il foro tocca da dentro (12 pile a caso su 60.000 restavano sbagliate, ora nessuna su 400.000); e un test con sette disposizioni in ogni ordine della pila | già corretto a monte: è `b814fcf689cb1c584d09c5f1e28f697464877660` (2026-11-05), preso intero; da proporre a monte la prova sulla scatola | quando la copia passa a una revisione che contiene quel commit e la prova sulla scatola |
| `0012-rientro-con-i-fori` | UPSTREAM-BUGFIX | 1, in `pathops` (`src/offset.rs`), +176 −37 | Sposta tracciato verso l'interno, il comando e l'effetto, poteva cancellare tutta la figura: l'isola lasciata dal rientro si giudica da un punto, che poteva cadere in un foro, vicino al contorno. Ora il punto si prende dentro la faccia, tolti i suoi fori, sulle curve vere. In più, di Fub: due fori che rientrando si toccano in un punto restano tutti e due; `linesweeper` segna il secondo contorno esterno, come nella `0011`, e il rientro lo toglieva come un'isola falsa | già corretto a monte, in craft-libs, dove `pathops` sta dal 2026-12-10: `6caeba9ec23d`, `750d8ce5d8aa` e `1923e079738e` (2026-12-20, vectorcraft#12686), presi interi; il secondo difetto l'upstream l'ha corretto nella sua copia di `linesweeper` | quando la copia passa a una revisione con quei commit e con un `linesweeper` che segna bene i fori |
| `0013-spruzzo-e-blocchi` | UPSTREAM-BUGFIX | 2, in `engine` (`src/cmd/brushsym/symbols.rs`, `src/tests/brushsym.rs`), +35 −1 | lo Spruzzo di simboli con Alt (`symbol.spray` con `alt`) toglieva anche le istanze bloccate o nascoste, da sé o per il gruppo o il livello che le contiene. Ora le salta, come `symbol.adjust`. La correzione sta qui perché il gesto esegue il comando dentro la sessione del motore | da proporre a monte | quando lo Spruzzo dell'upstream le lascia stare |
| `0014-quote-in-pixel-css` | UPSTREAM-API | 6 (`doc` 3, `engine` 2, `tools` 1), +32 −12 | una quota contava 72 pixel per pollice, mentre un disegno di Fub ne ha 96: i millimetri, i pollici e i punti venivano di un terzo più grandi. `Document::dimension_px`, che non si salva, dice quanti punti del documento vale un pixel CSS; Fub lo mette all'apertura (`crates/fub-disegno/src/apertura.rs`). Senza, vale la regola di VectorCraft | da proporre a monte | quando un documento dell'upstream dice alle quote la densità dei suoi pixel |
| `0015-testo-al-pixel-senza-stringerlo` | UPSTREAM-BUGFIX | 1 (`engine`), +22 −1 | «Rendi perfetto al pixel» scalava un testo di meno di un pixel per arrotondarne il riquadro, e solo se i suoi caratteri erano caricati: lo stesso comando dava file diversi. Ora lo sposta soltanto | da proporre a monte | quando l'upstream sposta il testo senza scalarlo |
| `0016-scala-della-radice-nei-simboli` | UPSTREAM-BUGFIX | 4 (`svg`), +67 −1 | con la radice in scala (il `viewBox` diverso dalla misura della pagina) un simbolo con un contorno non combaciava coi suoi `<use>`, che entravano come copie sciolte: un'istanza non scala il contorno. Ora la scala, se è uguale sui due assi, va nell'arte del simbolo | da proporre a monte | quando l'upstream porta la scala della radice nell'arte dei simboli |
| `0017-livelli-isolati` | UPSTREAM-BUGFIX | 2 (`svg`), +17 | un livello che ha solo `isolation: isolate` si apriva non isolato, mentre i gruppi e i sottolivelli lo tenevano: ciò che ci si fonde dentro si fondeva anche con ciò che sta sotto. Ora il livello porta quel valore | da proporre a monte | quando l'upstream copia l'isolamento sul livello importato |

La feature `pdf` non è dichiarata nel `Cargo.toml` di `engine`: dichiararla
vorrebbe le dipendenze `vectorcraft-pdf` ed `vectorcraft-eps`, che il lock
risolverebbe anche spente, e con loro `craft-pdf`, `krilla` e i `hayro-*` da
Git. Così il codice dietro `cfg(feature = "pdf")` non si compila mai qui;
l'avviso `unexpected_cfgs` che ne viene è spento dai lint del workspace.
Proposta a monte, la patch dichiara la feature.

`cad` e `scriptcheck` restano obbligatori, diversamente da quanto il piano
pensava: `LoadOptions` (pubblico) porta le opzioni d'importazione del DXF di
`vectorcraft-cad`, e `scriptcheck` serve ai comandi degli script, non a un
importatore.

Senza i lettori e gli scrittori spenti, il motore si comporta così:

- `document.formats` non elenca i formati spenti; `document.open` e
  `file.place` di un file EMF, WMF o Affinity rispondono «not a format
  VectorCraft reads»;
- PDF, Illustrator ed EPS stanno tra gli `unsupported` di `document.formats`
  (dopo DWG, PICT e PageMaker), con il suggerimento «… files are not
  available in this build: export SVG or PNG instead», che è anche la
  risposta di `document.open` per un file di quei formati;
- `document.saveAs` e `saveCopy` verso un percorso `.pdf`, `.ai`, `.ait`,
  `.eps`, `.epsf` o `.ps` senza `format`, ed `export` o `saveCopy` con
  `format` `pdf`, `ai` o `eps`, sono rifiutati con quel suggerimento e non
  scrivono niente: senza la patch il
  motore avrebbe scritto il formato nativo sotto quel nome. Lo stesso vale
  per un percorso `.dwg`, che già prima non si poteva scrivere. Lo prova
  `tests/save.rs`: `without_the_pdf_writer_its_files_are_refused_by_name`;
- `file.place` prende come riquadro soltanto `crop` (la tavola) e
  `bounding` (i contorni): gli altri (art, trim, bleed, media) sono delle
  pagine PDF.

### I test spenti

I test che leggono o scrivono un formato spento stanno dietro la sua
feature, non sono tolti: con le feature accese tornano. Non c'è un test che
fallisce.

| Feature | Test spenti | Moduli o file di test spenti interi |
|---|---|---|
| `pdf` | 229 | 25 moduli (14 di `cmd/fileio`, 11 di `tests`: la stampa, i predefiniti PDF, il PDF/X, l'importazione PDF, EPS e Illustrator, …) |
| `affinity` | 3 | 5 moduli (`tests_affinity` e quattro di `tests/it`) e 3 file (`affinity_artboards`, `affinity_corpus`, `affinity_text`) |
| `metafile` | 3 | 1 modulo (`tests_metafile`) |
| `plugins` | 1 | 1 modulo (`tests::plugins`) e 2 file (`plugin_export`, `plugin_fuzz`) |

Alcuni dei test spenti per il PDF provano anche altro, insieme a un giro
in PDF (un salvataggio «in ogni formato», le unità e le guide che
sopravvivono al salvataggio, il PDF come uno dei formati di un'esportazione
in serie): quella parte non gira più qui. Con `--features
metafile,affinity,plugins` i test di `engine` ed `effects` passano tutti.

### Peso e tempo di compilazione

Misurati sulla copia di questo commit (2026-11-09, 16 thread, Rust 1.95,
`CARGO_INCREMENTAL=0`, `CARGO_PROFILE_DEV_DEBUG=0`):

- sorgenti: 27 MB in 1.268 file, di cui 23 MB nei crate (485.000 righe di
  Rust, 206.000 nei test; `engine` da solo 11 MB) e 3,3 MB di caratteri in
  `assets/fonts/`; le patch 174 kB (prima della `0003`); `upstream.lock` 184 kB;
- compilazione da zero dei test del workspace (`cargo test --workspace
  --locked --no-run` in una cartella `target` vuota): 407 s (6 min 47 s);
  la sola libreria di `vectorcraft-engine`, ricompilata dopo senza i test,
  125 s;
- esecuzione dei test, dopo la compilazione: 166 s, con 7.722 test che
  passano, nessuno che fallisce e 13 che l'upstream marca `#[ignore]`;
- `target/` della compilazione dei test: 2,8 GB.

## Dati inclusi e licenze

- I caratteri di `assets/fonts/`: Inter, JetBrains Mono, Source Sans 3 e
  Source Serif 4, sotto la SIL Open Font License 1.1, ognuno con il suo
  `OFL-*.txt` accanto. `crates/text` li incorpora; li elencano `NOTICE` e
  `ASSETS.md`.
- `ASSETS.md` e `NOTICE` sono quelli dell'upstream, interi: nominano anche
  file non copiati (le icone, i marchi di `docs/brand/`, che non sono open
  source e restano fuori).
- I caratteri giapponesi di craft-fonts non entrano: `CRAFT_FONTS_DIR` è
  vuoto.
- Le dipendenze da crates.io: `cargo deny check` sul workspace di questa
  cartella con il `deny.toml` di Fub
  (`cargo deny --manifest-path vendor/vectorcraft/Cargo.toml --config deny.toml check`)
  trova avvisi, divieti e sorgenti in regola, e una sola licenza fuori
  dall'elenco: `jpeg-encoder` (`(MIT OR Apache-2.0) AND IJG`; 0.7.1 dal 2026-12-14, la versione di craft-libs, invece dello 0.6 dell'upstream), che
  `render` usa per l'esportazione JPEG e `doc` nei test. `deny.toml` non
  ammette IJG; il `cargo deny check` di Fub resta verde finché nessun suo
  crate dipende dal motore.

## Aggiornare

La copia è derivata: l'upstream al commit di `upstream.lock` più le patch di
`patches/`, in ordine. Nessun file si modifica a mano.

```text
node tools/vendor-craft/vendor.mjs vectorcraft update --rev <sha> [--tag <tag>] [--source <clone o URL>]
node tools/vendor-craft/vendor.mjs vectorcraft check
node tools/vendor-craft/vendor.mjs vectorcraft verify-upstream
node tools/vendor-craft/vendor.mjs vectorcraft report --rev <sha> [--source <clone o URL>]
node tools/vendor-craft/vendor.mjs vectorcraft gate
```

`update`, `check`, `verify-upstream`, `report` e `gate` fanno ciò che fanno
per GridCraft ([`vendor/gridcraft/UPSTREAM.md`](../gridcraft/UPSTREAM.md)).
Dopo un `update`, il `Cargo.lock` di questa cartella si aggiorna con
`cargo update --manifest-path vendor/vectorcraft/Cargo.toml --workspace`, e
una patch che non si applica più si rifà a tre vie. Un test nuovo
dell'upstream che legge o scrive un formato spento va dietro la sua feature
nella patch che la introduce. Le due librerie di craft-libs si aggiornano
ognuna con la sua voce (`craft-docpath`, `craft-vectorcraft-format`).

Il perché di questa forma è nell'[ADR 0213](../../docs/decisions/0213-provenienza-dei-motori-esterni.md);
il ruolo di VectorCraft in Fub nell'[ADR 0239](../../docs/decisions/0239-il-disegno-sul-motore-vettoriale.md).
