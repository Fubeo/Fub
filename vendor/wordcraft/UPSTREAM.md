# WordCraft vendorizzato

Questa cartella contiene codice di
[WordCraft](https://github.com/storytold/wordcraft), copiato con le poche
modifiche elencate qui sotto. Fub non dipende da WordCraft via Git:
`deny.toml` ammette soltanto crates.io, e i crate non sono pubblicati là.

Il fork [`Fubeo/wordcraft`](https://github.com/Fubeo/wordcraft) è il mirror: il campo
`mirror` di `upstream.lock` lo nomina, e `verify-upstream` lo prova dopo
l'upstream. Prende rami e tag dell'upstream senza potare e senza riscrivere un
tag, così una revisione copiata resta raggiungibile anche se l'upstream la
cancella.

Cinque crate, per i documenti di videoscrittura: il modello del documento
(`doc`), le sue unità di misura (`geom`), il codec DOCX (`docx`), il lettore di
Word 97-2003 (`docbin`) e gli import ed export degli altri formati di testo
(`formats`: OpenDocument, RTF e gli altri). Dalla 0.19 sono in buona parte
involucri sopra le librerie di craft-libs, copiate in
[`vendor/craft-libs/`](../craft-libs/UPSTREAM.md): il codec DOCX vero è
`craft-docx`, che lavora sul modello di craft (`craft-wordmodel`), e `docx`
converte fra i due modelli (`model_bridge`). Anche il correttore, che fino
alla 0.10 era il crate `proof` di questa copia, è ora `craft-proof` di
craft-libs: Fub lo prende con il nome di prima, `wordcraft-proof`.

## Riferimento

- repository: `https://github.com/storytold/wordcraft`
- commit: `261c6192c03d90fe6de6ca2ccd4beae37f865159` (tag `v0.21.0`, 2026-12-09)
- licenza del codice: `MIT OR Apache-2.0` (`LICENSE-MIT`, `LICENSE-APACHE`)

## Cosa è copiato

| Percorso qui | Percorso upstream | Modifiche |
|---|---|---|
| `crates/geom/` | `crates/geom/` | nessuna |
| `crates/doc/` | `crates/doc/` | `src/table.rs`: la divisione delle celle accanto a righe rientrate, nel limite delle colonne e con lo stesso aspetto (patch `0015`, `0016`, `0017`); le colonne accanto a righe rientrate (patch `0019`); l'identità delle celle, anche in `src/edit.rs`, `src/compare.rs` e `src/lib.rs` (patch `0018`); i posti del tema e il suggerimento di un link, in `src/props/char_props.rs`, `src/props.rs` e `src/edit.rs` (patch `0024`); il confronto dei contatori d'elenco, in `src/numbering.rs` (patch `0031`); le righe vuote formattate, in `src/edit.rs` (patch `0033`) |
| `crates/docx/` | `crates/docx/` | `src/ink.rs` nuovo, `src/lib.rs` e `src/model_bridge.rs` per l'inchiostro e le impostazioni (patch `0002`); `src/model_bridge.rs` per l'identità delle celle (patch `0018`) |
| `crates/docbin/` | `crates/docbin/` | `src/model_bridge.rs`: l'identità delle celle (patch `0018`) |
| `crates/formats/` | `crates/formats/` | nessuna |
| `crates/fonts/` | `crates/fonts/` | i caratteri inclusi dietro la feature `bundled` (patch `0003`) |
| `crates/layout/` | `crates/layout/` | l'orologio dato da Fub, `src/clock.rs` nuovo (patch `0003`); la vista Web intorno agli oggetti mobili, `src/tests/web_floats.rs` nuovo (patch `0006`); le tabelle nella colonna della vista Web, `src/tests/web_tables.rs` nuovo (patch `0007`); la formattazione risolta una volta per passata, `src/resolved.rs` e `src/tests/resolved.rs` nuovi, e la lista di una fascia di pagina, `src/display/band.rs` e `src/tests/bands.rs` nuovi (patch `0021`); la passata più leggera dei documenti lunghi (patch `0023`); l'impaginazione che riprende da una pagina, `src/resume.rs`, `src/index.rs` e `src/tests/resume.rs` nuovi (patch `0031`), anche con blocchi e pagine in più o in meno, `src/shift.rs` nuovo (patch `0032`), e con uno stile citato in testa o al piede, `src/tests/resume_titles.rs` nuovo (patch `0034`), e con pagine che cambiano lato del foglio, `src/tests/resume_sides.rs` nuovo (patch `0035`) |
| `crates/engine/` | `crates/engine/` | senza disegno delle pagine, PDF, stampa, icone, pacchetti di lingue e scorciatoie; `src/media_size.rs` nuovo; correttore spento di default (patch `0003`); intestazione e piè in ogni sezione, `src/cmd/insert/running_tests.rs` nuovo (patch `0008`); `draw.erase` coi tratti dati, `src/cmd/draw/tests/erase_items.rs` nuovo (patch `0009`); le date nella lingua del documento (patch `0010`); righe e colonne che si spostano, `src/cmd/table/reorder.rs` e `src/tests/table_reorder.rs` nuovi (patch `0011`); celle unite solo in rettangolo, `src/tests/table_merge.rs` nuovo (patch `0012`); il formato incollato su ogni cella scelta (patch `0013`); i passi della misura dati da fuori (patch `0014`); la divisione delle celle, `src/tests/table_split.rs` nuovo (patch `0015`, `0016`, `0017`); le celle scelte in ogni riquadro, `src/session/kept.rs` e `src/tests/kept_cells.rs` nuovi (patch `0018`); destra e sinistra come si vedono (patch `0020`); il cursore fuori dalla parola scritta (patch `0022`); i posti del tema e il suggerimento dei link nei comandi (patch `0024`); le pagine condivise e l'indice per pagina (patch `0031`); la misura delle righe vuote (patch `0033`) |
| `assets/fonts/` | `assets/fonts/` | nessuna; i caratteri (SIL OFL 1.1) li incorpora `fonts` con `bundled` |
| `rustfmt.toml` | `rustfmt.toml` | nessuna |
| `NOTICE` | `NOTICE` | del materiale di terzi restano le righe dei caratteri, quello che questa copia porta; il paragrafo di chiusura è di Fub (patch `0001`) |

I manifest dei crate sono quelli dell'upstream. Ereditano versione, edizione,
licenza, lint e dipendenze da `Cargo.toml` di questa cartella, che è di Fub e
non dell'upstream: un workspace con gli otto crate, fuori da quello di Fub
(`exclude` nel `Cargo.toml` radice), con il suo `Cargo.lock`. Le librerie di
craft-libs vengono dalla copia accanto, a percorso, al posto della dipendenza
Git dell'upstream. Fub prende i cinque crate del codec come dipendenze a
percorso (`engine`, `layout` e `fonts` li prenderà il ponte del client), con il
proprio lock; i test dell'upstream girano qui, anche in CI:

```text
cargo test --manifest-path vendor/wordcraft/Cargo.toml --workspace --locked
```

Fuori dal workspace di Fub, i crate non passano dal suo
`cargo clippy --workspace --all-targets -- -D warnings`: i lint del workspace
di questa cartella permettono gli avvisi, che corregge l'upstream e non una
copia, e vietano soltanto `unsafe`. Con la 1.95 di Fub i crate compilano e i
loro test passano.

Le patch di `patches/`, una per ragione:

- `0001-notice-del-materiale-copiato`: il `NOTICE` elenca soltanto il
  materiale di terzi che questa copia porta, i caratteri di `assets/fonts/`,
  con le righe dell'upstream; il paragrafo di chiusura è di Fub, non di
  WordCraft;
- `0002-inchiostro-sul-modello-di-wordcraft`: `src/ink.rs` porta sul modello
  di WordCraft l'inchiostro e le immagini SVG che la patch `0004` di
  craft-libs aggiunge al codec DOCX (`new_ink`, `new_svg_picture`,
  `ink_markup`, `svg_of`), passando dal ponte fra i due modelli; `src/lib.rs`
  esporta anche `settings_kept_unowned` e `SETTINGS_ORIG` (patch `0003` di
  craft-libs), e `src/model_bridge.rs` converte un oggetto da solo;
- `0004-motore-del-client`: `engine`, `layout` e `fonts` compilano per
  `wasm32-unknown-unknown` senza nessun import, per il motore dei documenti
  del client. Escono il disegno delle pagine, i PDF, la stampa, le icone, lo
  scaricamento dei pacchetti di lingue e le scorciatoie di WordCraft (Fub fa
  da sé pagine, PDF e scorciatoie): i comandi che li usavano rispondono «non
  disponibile» e i loro test sono tolti o ristretti. L'ora e il fuso li dà Fub
  (`set_host_clock`), il correttore parte spento, i caratteri inclusi stanno
  dietro la feature `bundled`. Il piano voleva le parti escluse dietro una
  feature `native`: non si può, perché anche spenta chiederebbe di copiare
  `render` e `pdf`.
- `0005-estensioni-delle-forme`: il modello di WordCraft ha lo stesso
  `ShapeExtra::extensions` di craft-wordmodel (patch `0011` di craft-libs),
  perché `model_bridge` porti da un modello all'altro le estensioni delle
  proprietà di una forma che nessuno dei due legge.
- `0006-vista-web-intorno-agli-oggetti`: nella vista Web (e nelle altre
  continue) il testo gira intorno agli oggetti mobili come sulla pagina
  stampata, invece di passarci sotto. La pagina Web è una sola, lunga quanto
  il testo: l'oggetto si mette dalla cima del suo paragrafo (una posizione in
  giù dalla pagina o dal margine cadrebbe in un punto qualunque), di traverso
  com'è ma dentro la colonna, ed entra nelle aree di avvolgimento della
  pagina; il trascinamento misura dalla stessa cima. Serve alla modalità
  Scrittura dei documenti, che impagina la colonna sulla larghezza del
  riquadro; va proposta all'upstream.
- `0007-vista-web-tabelle-nella-colonna`: la vista Web fa stare nella colonna
  una tabella più larga, anche con la sua larghezza fissa, come già la vista
  di lettura (`table_frame`). Con la colonna che segue la finestra, oltre il
  bordo la tabella resterebbe tagliata senza modo di vederla; la pagina
  stampata non cambia. Va proposta all'upstream insieme alla `0006`.
- `0008-intestazione-e-pie-in-ogni-sezione`: «Rimuovi piè di pagina» toglie
  il piè da ogni sezione, come «Rimuovi intestazione» fa con la sua (prima
  solo dall'ultima, e le altre lo tenevano); `insert.pageNumber` riconosce il
  numero che la galleria ha messo, per cambiarlo (`align`) o toglierlo
  (`remove`) invece di aggiungerne un altro, e «x di y» prende le parole
  (`words`) che il vassoio dà nella lingua dell'interfaccia invece di «Page
  … of …». Servono al vassoio dei documenti (Layout); va proposta
  all'upstream.
- `0009-gomma-sui-tratti-dati`: `draw.erase` prende anche `items`, le
  posizioni dei tratti da togliere, e li toglie in un passo di Annulla. La
  gomma dei documenti attenua i tratti che tocca e li toglie alzandola:
  cancellare il testo della loro àncora sposterebbe il cursore e lascerebbe
  una revisione, e la scelta del lazo non si può scrivere da fuori. Va
  proposta all'upstream.
- `0010-date-nella-lingua-del-documento`: i campi `DATE` e `TIME`, che il
  motore aggiorna aprendo il file come fa Word, conoscono i nomi italiani dei
  mesi e dei giorni e il formato italiano di serie. In una lingua di cui il
  motore non ha i nomi, una data con il mese o il giorno in lettere tiene il
  testo del file: prima diventava inglese, e una lettera italiana o francese
  si salvava con «21 December 2026» (`date_field_reads_right`). Le date in
  cifre si aggiornano in ogni lingua. Va proposta all'upstream.
- `0011-righe-e-colonne-che-si-spostano`: `table.moveRow` e
  `table.moveColumn` spostano di un posto (`by`, -1 o 1) le righe o le colonne
  scelte, in un passo di Annulla e col cursore, o le celle scelte, che le
  segue; `can_move` dice prima dove possono andare. Una cella unita o un
  controllo contenuto che la mossa taglierebbe la ferma, e così una scelta
  che esce dalla tabella. Il motore sapeva solo ordinare le righe o
  spostare la tabella intera. Con le modifiche registrate, spostare e
  ordinare (`table.sort`) non registrano cambi di formato: il motore confronta
  la tabella posto per posto, e prendeva per un cambio la riga che c'era prima.
  Un cambio già registrato segue la sua riga. Va proposta all'upstream.
- `0012-celle-unite-solo-in-rettangolo`: `table.merge` unisce solo celle che
  fanno un rettangolo della griglia, con gli stessi bordi in ogni riga e
  nessuna cella unita in verticale tagliata; altrimenti rifiuta senza un passo
  di Annulla. Prima, in righe disuguali, prendeva celle non scelte o lasciava
  la continuazione di una cella unita senza il suo inizio. Un controllo
  contenuto attorno a una cella che la ferma, salvo la prima in alto a
  sinistra: il testo delle altre entra nel suo, come in Word. Unire e dividere
  rifiutano una scelta che esce dalla tabella, e `can_merge` e `can_split` lo
  dicono prima, con la stessa regola del comando. Va proposta all'upstream.
- `0013-formato-incollato-su-ogni-cella`: `edit.pasteFormat` su celle intere
  scelte le formatta tutte, in un passo di Annulla e tenendole scelte; prima
  formattava una parola sola. Va proposta all'upstream.
- `0014-passi-della-misura-dati`: `format.growFont` e `format.shrinkFont`
  prendono anche `sizes`, l'elenco delle misure da seguire; ai due capi una
  misura resta com'è, e un passo che non cambia niente non è un passo di
  Annulla. Senza `sizes` resta l'elenco del motore, che da 8 punti scende a 1.
  Va proposta all'upstream.
- `0015-divisione-accanto-a-righe-rientrate`: dividere una cella aggiunge una
  colonna alla griglia, e una riga che la salta prima della sua prima cella o
  dopo l'ultima (`gridBefore`, `gridAfter`) ora la salta tutta; prima si
  spostava di quella colonna. Va proposta all'upstream.
- `0016-divisione-nel-limite-delle-colonne`: `table.split` che chiede più di 63
  colonne rifiuta tutto (`params`) prima di toccare una cella; prima non faceva
  niente, o divideva solo le prime, senza dirlo. `can_split` è vero se almeno
  una divisione ci sta, `can_halve` se ci sta quella in due righe. Va proposta
  all'upstream.
- `0017-celle-divise-con-lo-stesso-aspetto`: le celle nate da una divisione
  hanno sfondo, bordi, margini, allineamenti, direzione del testo e formato
  del paragrafo di quella da cui vengono, senza il suo numero d'elenco, i
  controlli e le modifiche registrate, e si dividono una larghezza in
  percento; prima nascevano bianche. Va proposta all'upstream.
- `0018-celle-scelte-di-ogni-riquadro`: più riquadri sullo stesso documento
  stanno in una sessione sola, che scorda le celle scelte appena arriva la
  selezione di un altro. Ogni cella ha un'identità (`CellId`) che non va nel
  file, tenuta da modifiche, spostamenti e annulla, nuova per una cella
  incollata, unita o divisa. `keep_cells` dà le celle scelte da tenere e
  `choose_kept` le ritrova dove sono dopo le modifiche altrui, o lascia un
  cursore, mai in una cella non scelta; `choose_text` prende una selezione di testo senza le celle altrui,
  `reading` legge una selezione e rimette com'era quella di prima. Va proposta
  all'upstream.
- `0019-colonne-accanto-a-righe-rientrate`: una colonna aggiunta o tolta
  allarga o stringe anche le colonne che una riga salta (`gridBefore`,
  `gridAfter`); prima quelle righe scivolavano di lato e «Elimina colonna»
  toglieva loro una cella di un'altra colonna. Una riga che finisce prima
  («Elimina celle») non riceve una cella sotto la colonna sbagliata. Va
  proposta all'upstream.
- `0020-destra-e-sinistra-come-si-vedono`: in una tabella da destra a sinistra
  le colonne si aggiungono e si spostano dalla parte che si vede. Va proposta
  all'upstream.
- `0021-battuta-nei-documenti-lunghi`: a ogni tasto l'impaginazione posa di
  nuovo tutti i paragrafi, e per ognuno risolveva da capo stili e formattazione
  una decina di volte, più quelle dei vicini per i bordi. Ora la passata
  ricorda le ultime formattazioni risolte (la chiave è tutto ciò da cui
  dipendono, e la memoria finisce con la passata) e i bordi di un paragrafo si
  risolvono una volta. `page_layers_in` dà solo i disegni che si vedono in una
  fascia della pagina. Le pagine e i disegni restano gli stessi. Va proposta
  all'upstream.
- `0022-cursore-fuori-dalla-parola-scritta`: la parola che si sta scrivendo
  conta solo per la sottolineatura del correttore. A correttore spento, come in
  Fub, il cursore che ne esce tiene l'impaginazione che c'è invece di rifarla
  tutta. Va proposta all'upstream.
- `0023-passata-dei-documenti-lunghi`: un paragrafo senza oggetti non si scorre
  più lettera per lettera per cercarli, e cercare un paragrafo già impaginato
  costa meno. A 15.000 paragrafi la passata di una lettera scende di circa il
  40%. Va proposta all'upstream.
- `0024-posti-del-tema-e-suggerimento-dei-link`: le proprietà del carattere
  tengono i posti del tema (`asciiTheme`, `hAnsiTheme`, `cstheme`), il
  suggerimento e la cronologia di un link, che il modello comune di craft-libs
  aveva già e la conversione perdeva. Va proposta all'upstream.
- `0025-cornice-delle-immagini`: `Float::kept`, come nel modello di craft-libs
  (la sua patch `0013`), tiene ciò che il file diceva della cornice di un
  oggetto; i comandi delle immagini tolgono ciò che non vale più. Va proposta
  all'upstream con quella.
- `0026-colori-del-tema`: `ThemeColor`, come nel modello di craft-libs (la sua
  patch `0014`): un colore tiene il colore del tema da cui viene, e i comandi
  che ne scelgono un altro lo tolgono. Va proposta all'upstream con quella.
- `0027-segni-dello-stile-di-tabella`: `Cnf` e `FontHint`, come nel modello di
  craft-libs (la sua patch `0015`); il confronto fra versioni e le revisioni
  non li contano come formato. Va proposta all'upstream con quella.
- `0028-colori-del-tema-nei-bordi`: `BordersTheme`, l'allineamento di una riga e
  lo spazio fra le celle, come nel modello di craft-libs (la sua patch `0016`); i
  comandi dei bordi tolgono il legame dei soli lati che cambiano, e allineare la
  tabella allinea anche le righe che hanno un allineamento proprio. Va proposta
  all'upstream con quella.
- `0029-segnalibri-e-finestra-dei-link`: `Settings::bookmark_columns` e
  `LinkFrame`, come nel modello di craft-libs (la sua patch `0017`); la finestra
  resta con il link quando si toglie la formattazione, si accetta una revisione
  o si incolla. Va proposta all'upstream con quella.
- `0030-lettura-dei-campi-link`: `hyperlink_field` legge anche il suggerimento e
  la finestra di un campo `HYPERLINK`, come nel modello di craft-libs (la sua
  patch `0018`). Va proposta all'upstream con quella.
- `0031-impaginazione-che-riprende`: una modifica del testo riprende
  l'impaginazione dall'ultima pagina che non può aver cambiato e si ferma dove
  ritrova quelle di prima, che si riusano; `DocLayout` le condivide e tiene
  l'indice delle righe per pagina. Se qualcosa lega pagine lontane (rimandi alle
  pagine in testata, note numerate per pagina, caselle collegate) la
  passata resta intera. A 15.000 paragrafi una lettera passa da circa 30 ms a
  1-2. Va proposta all'upstream.
- `0032-pagine-spostate`: dopo un Invio o una riga in più le pagine si ritrovano
  anche con blocchi o pagine in più o in meno; quelle di prima si riusano coi
  numeri spostati, e si rifanno solo intestazioni e piè di pagina che li
  mostrano. Se un numero di pagina cambia la posa (margini a specchio, pari e
  dispari, sezioni che ripartono) si impagina fino in fondo. A 15.000 paragrafi
  divisi in capitoli un Invio passa da 65-90 ms a 3-6. Va proposta
  all'upstream.
- `0033-righe-vuote-formattate`: dare una misura o un carattere a più paragrafi
  rifà anche l'altezza delle righe vuote in mezzo, di cui cambia solo il segno
  di paragrafo. Va proposta all'upstream.
- `0034-stili-citati-in-testata`: con un campo `STYLEREF` in testa o al piede
  l'impaginazione riprende come negli altri documenti, e si rifanno testa e
  piede delle sole pagine che mostrano un altro titolo; i titoli si cercano fra
  i soli paragrafi di quegli stili. A 15.000 paragrafi una lettera passa da
  circa 120 ms a 3-9. Va proposta all'upstream.
- `0035-pagine-che-cambiano-lato`: coi margini a specchio o le pagine pari e
  dispari diverse una pagina in più o in meno non fa più rifare quelle dopo: si
  girano, e si impagina fino in fondo solo se dal lato dipende dove sta qualcosa
  (una figura mobile, una cornice, una tabella libera). Testa e piede si
  riprendono dalla pagina che aveva lo stesso numero, salvo dove mostrano il
  totale. Quando la memoria si riempie di paragrafi vecchi si tolgono quelli,
  senza rifare il documento. A 15.000 paragrafi questi Invii passano da 35-50 ms
  a 9-16. Va proposta all'upstream.

Le patch della 0.10 per `zip` 9 non servono più: il codec legge gli archivi con
`craft-zip`. Quelle per le impostazioni, l'inchiostro e i dizionari liberabili
sono passate a craft-libs (`0003`, `0004`, `0005` di quella copia), dove ora
sta il codice che toccavano; vanno proposte all'upstream di craft-libs.

Le dipendenze del workspace di questa cartella hanno, per quelle in comune con
Fub, la stessa versione del `[workspace.dependencies]` di Fub, perché il grafo
dei due workspace sia lo stesso (lo controlla `vendor.mjs check`). Rispetto
all'upstream:

- `base64` resta a 0.22, la versione di Fub, invece di 0.23: due versioni della
  stessa libreria farebbero crescere `librerie_doppie`;
- `serde_json` non accende `float_roundtrip`: le feature si unificano in tutto
  il grafo di Fub, e la libreria lo usa solo per leggere un colore, senza
  numeri in virgola mobile;
- `image` accende soltanto `png` e `bmp`, i due decodificatori senza
  dipendenze in più. L'upstream accende anche `jpeg`, `webp`, `gif` e `tiff`:
  senza, un'immagine di quei formati si legge lo stesso, ma senza la misura in
  pixel. Un oggetto prende in Fub la misura che il documento gli dà.

Le righe `wordcraft-*` dei due workspace portano la versione accanto al
percorso, perché `cargo deny` non consideri jolly una dipendenza fra crate
pubblicabili.

`rustfmt.toml` sta qui per chi formatta questi file con le regole
dell'upstream.

## Dati delle lingue

Dalla 0.19 il correttore e la sillabazione sono in craft-libs
(`vendor/craft-libs/crates/proof/`), e i loro dati (la lista di parole, i
modelli di sillabazione, i dizionari inglesi SCOWL) in
[`vendor/craft-i18n/`](../craft-i18n/UPSTREAM.md), con le licenze. Questa
copia tiene in `assets/` soltanto i caratteri. I dizionari Hunspell delle altre lingue non sono
inclusi: il correttore li legge dalla macchina quando ci sono.

## Perdite note

Le differenze che il corpus di `fub-format-rich` ha mostrato passando da
WordCraft 0.10 alla 0.19.1, una per una. Nessun salvataggio del corpus cambia
esito, tranne il file ostile qui sotto.

- **Un `.docx` con l'XML del documento rotto non si apre più.** Dalla 0.19 il
  lettore legge `word/document.xml` in modo rigoroso: un elemento non chiuso è
  un errore. Prima il codec si fermava all'errore e Fub mostrava in sola
  lettura la parte letta, come se fosse tutto il documento
  (`ostile-xml-malformato.docx`, `atteso` cambiato nel `MANIFEST`).
- **Il messaggio di un file annidato troppo a fondo** dice ora il limite
  (257 livelli); l'esito resta l'errore del codec (`ostile-profondo.docx`).
- **La copia HTML di un `.doc`/`.docx` di LibreOffice perde più grassetto**
  (43 caratteri su 52 invece di 33); la causa nell'esportatore HTML è ancora
  da capire. Le copie RTF e OpenDocument dello stesso file, invece, ora
  portano note e commenti.
- **Il lettore scrive margini zero nelle tabelle di un file senza stile di
  tabella predefinito**, come li disegna Word. La prova a vuoto di Fub tratta
  quegli zeri come assenti dove il documento non ne aveva: il file scritto non
  cambia, e l'esito dell'inserimento di una tabella resta quello della 0.10.
- **Lo scrittore aggiunge `word/fontTable.xml`** a un documento che non l'ha, e
  il lettore lo conserva fra le parti; la prova a vuoto non lo conta come
  differenza.
- **Il correttore inglese segna «café»**: dalla 0.19 l'inglese si controlla
  con le liste di `craft-proof` (Moby, e SCOWL se c'è), e nessuna delle due
  ha la parola con l'accento (SCOWL ha «cafe»). Il test di `fub-features` che
  usava «café» per provare gli offset in byte la conta ora fra gli errori.
- **Gli stili predefiniti con id inglese** (`Normal`, `TableNormal`, …)
  perdono il segno di predefinito in rilettura quando il file lo scrive
  esplicitamente; la prova a vuoto confronta gli stili senza quel segno.

Guadagni dello stesso passaggio, che cambiano gli `expected` in meglio:

- le copie OpenDocument e RTF portano grassetto, note, commenti, campi e
  revisioni che prima perdevano;
- i lettori ODT e RTF portano note e commenti (`libreoffice.rtf`: un commento
  in più);
- `oggetti.docx` passa da 39 a 17 differenze all'apertura (contenuti
  alternativi e caselle di testo conservati);
- l'impronta della proiezione cambia per lo schema dei dati opachi (3 → 4) e,
  nei file ODT, per la lingua e l'ordine degli stili che il lettore ora legge.

## Segnalazioni aperte all'upstream

Le perdite del codec che il corpus di `fub-format-rich` conosce e che spettano a
WordCraft. Quando una si chiude, l'aggiornamento della copia cambia gli
`expected` del corpus (`UPDATE_CORPUS=1`) e il `perché` del `MANIFEST`.

| Segnalazione | Cosa si perde al salvataggio |
| --- | --- |
| [storytold/wordcraft#3541](https://github.com/storytold/wordcraft/issues/3541) | il tema rigenerato, `tblInd` degli stili di tabella, `w:rFonts/@w:hint`, `w:annotationRef` e `w:initials` vuoto dei commenti, `dc:language` e `cp:contentStatus` |

## Aggiornare

La copia è derivata: l'upstream al commit di `upstream.lock` più le patch di
`patches/`, in ordine. Le modifiche elencate sopra sono quelle patch, una per
ragione; nessun file si modifica a mano.

```text
node tools/vendor-craft/vendor.mjs wordcraft update --rev <sha> [--tag <tag>] [--source <clone o URL>]
node tools/vendor-craft/vendor.mjs wordcraft check
node tools/vendor-craft/vendor.mjs wordcraft verify-upstream
node tools/vendor-craft/vendor.mjs wordcraft report --rev <sha> [--source <clone o URL>]
node tools/vendor-craft/vendor.mjs wordcraft gate
```

`update` estrae i percorsi gestiti (con `--tag`, controlla che il tag
dell'upstream punti a quel commit e lo scrive nel lock), porta la pila di patch sulla revisione nuova (una patch
il cui contesto è cambiato si rifà a tre vie e si riscrive in `patches/`; su un
conflitto vero si ferma, senza scrivere niente), stampa le dipendenze aggiunte o tolte
dai manifest dell'upstream, controlla che ogni dipendenza ereditata sia
definita nel workspace di questa cartella, scrive `upstream.lock` e aggiorna la
`version` del workspace di questa cartella e delle righe `wordcraft-*` dei due
`Cargo.toml`. `check`, in CI, toglie la pila intera in ordine inverso da una
copia e ritrova le impronte dell'upstream. Una modifica nuova si aggiunge come
patch in `patches/` e si riesegue `update` con lo stesso commit.

`report` è l'aggiornamento a vuoto: non scrive niente, e dice per ogni patch
se si applica così com'è, se si rifà a tre vie, se l'upstream l'ha assorbita o
se ha un conflitto vero, quali dei suoi file l'upstream ha cambiato, le
dipendenze aggiunte, tolte o prese da Git, la `rust-version` se supera quella
di Fub e i file `osservati` di `motori.mjs` che l'upstream ha cambiato: la
barra e la mini-barra dell'upstream, da cui Fub prende a mano i comandi.
`self-test` prova le tre vie su un upstream finto, senza rete. `gate`, dopo `update`, esegue le prove che
`tools/vendor-craft/motori.mjs` elenca per il motore e le riassume in una
tabella.

Dopo un aggiornamento: i test qui sopra, con il `Cargo.lock` di questa
cartella aggiornato (`cargo update --manifest-path vendor/wordcraft/Cargo.toml
--workspace`), quelli di `fub-format-rich` con il suo corpus, quelli di
`fub-features` con la feature `proof` e `cargo deny check`. Il diff di
`UPDATE_CORPUS=1 cargo test -p fub-format-rich --test corpus` dice cosa è
cambiato; la prova lunga delle mutazioni è
`CORPUS_MUTATIONS=20000 cargo test --release -p fub-format-rich --test corpus
le_mutazioni`, e i tempi `cargo test --release -p fub-format-rich --test
corpus tempi -- --ignored --nocapture`.

Una correzione che serve a Fub va proposta all'upstream; finché non entra,
resta una patch.

Il perché di questa forma, e quando passare a una dipendenza Git o da
crates.io, è nell'[ADR 0213](../../docs/decisions/0213-provenienza-dei-motori-esterni.md).
