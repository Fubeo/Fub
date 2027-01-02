# craft-libs vendorizzato

Questa cartella contiene i crate di
[craft-libs](https://github.com/storytold/craft-libs) che WordCraft v0.21.0
usa per i crate che Fub compilerà: la loro chiusura, non tutta la libreria.
WordCraft li prende via Git a una revisione fissa, e `deny.toml` ammette
soltanto crates.io (`unknown-git = "deny"`): per questo sono copiati qui.
Li usa la copia di WordCraft v0.21.0 in `vendor/wordcraft/`; fra i crate di
Fub, soltanto `fub-features` ne nomina uno, il correttore `craft-proof`, con il
nome `wordcraft-proof` che gli dà il `Cargo.toml` radice.

Il fork [`Fubeo/craft-libs`](https://github.com/Fubeo/craft-libs) è il mirror:
il campo `mirror` di `upstream.lock` lo nomina, e `verify-upstream` prova la
revisione anche lì.

## Riferimento

- repository: `https://github.com/storytold/craft-libs`
- commit: `21804e1e7e523b7d17d6ad6b80d401eee3e14320` (2026-12-08), quello che
  il `Cargo.toml` di WordCraft v0.21.0 fissa per craft-libs
- licenza del codice: `MIT OR Apache-2.0` (`LICENSE-MIT`, `LICENSE-APACHE`),
  la stessa per ogni crate copiato
- dimensione: 31 crate, 18 MB, circa 320.000 righe di Rust (compresi test e
  fixture)

## Come è misurata la chiusura

Con `cargo tree -e normal,build` in un checkout di WordCraft v0.19.1 (ricontrollata sulla v0.21.0, che non aggiunge crate di craft-libs a quei nove), per
`wasm32-unknown-unknown` e per Linux, su `wordcraft-doc`, `-docx`, `-docbin`,
`-formats`, `-geom`, `-engine`, `-layout`, `-fonts` e `craft-proof`. I crate
che ne escono, meno quelli esclusi qui sotto, sono copiati; in più i due
`testkit` che servono soltanto ai test della copia.

## Cosa è copiato

| Percorso qui | Perché |
|---|---|
| `crates/cfb`, `codepage`, `doc-binary`, `offcrypto`, `rtf` | i formati vecchi: `.doc`, `.rtf`, i file cifrati |
| `crates/docx`, `opc`, `xml`, `zip`, `drawingml`, `wordmodel`, `flow` | il `.docx` e il modello del documento |
| `crates/odf`, `ods` | `.odt` (`ods` lo vuole `wordcraft-formats`) |
| `crates/sheet`, `xls`, `xlsx` | le tabelle incollate e importate (`wordcraft-formats`) |
| `crates/html`, `markdown`, `latex`, `math`, `mime` | copia e incolla, equazioni, riconoscimento del tipo |
| `crates/image-codecs`, `jpeg`, `tiff`, `dds`, `metadata`, `metafile` | le immagini dentro i documenti |
| `crates/proof` | il correttore (`craft-proof`) |
| `crates/ssip` | la trama dei messaggi di Speech Dispatcher, che `wordcraft-engine` nomina sempre (`speech/ssip.rs`): solo codice, senza rete né audio |
| `crates/testkit`, `media-testkit` | soltanto i test della copia (dipendenze di sviluppo) |
| `licenses/jpeg-encoder-0.6.1/` | gli avvisi di `jpeg-encoder`, che `crates/image-codecs/NOTICE` cita |
| `LICENSE-MIT`, `LICENSE-APACHE`, `NOTICE`, `ATTRIBUTION.md` | le licenze e gli avvisi |
| `rustfmt.toml` | lo stile dell'upstream |

## Cosa non è copiato, e perché

| Crate | Perché resta fuori |
|---|---|
| `craft-pdf` (e con lui `krilla`, `hayro`, `craft-svg`, `craft-stream-codecs`) | lo tira dentro soltanto `wordcraft-pdf`, la stampa in PDF di WordCraft, che Fub non copia; `wordcraft-engine` lo nomina senza feature, e il compito che copierà il motore ce lo metterà dietro con una patch |
| `craft-font-store`, `craft-font-catalog`, `craft-atomic` | lo scaricamento dei pacchetti di caratteri, solo nativo; Fub ha i suoi caratteri gemelli |
| `craft-heif`, `craft-video`, `craft-jxl`, `craft-cms` | i decodificatori HEIF, AV1 e JPEG XL e la gestione del colore, dietro le feature non di default `heif`, `avif-decode`, `jxl` e `cms` di `craft-image-codecs` (patch `0002`) |
| `craft-geom` (e `kurbo`, `skrifa`) | dietro le feature `geom` e `font-coverage` di `craft-testkit`, che nessun crate copiato usa (patch `0008`) |
| ogni altro crate di craft-libs (interfaccia, finestre, stampa, audio, video, CAD, RAW…) | nessun crate della chiusura lo usa |

## Le patch

| Patch | Che cosa fa |
|---|---|
| `0001-notice-del-materiale-copiato.patch` | il `NOTICE` elenca soltanto il materiale di terzi di questa copia: i dati di `craft-proof`, la provenienza di `craft-image-codecs` e l'avviso di `jpeg-encoder` |
| `0002-senza-heif-e-av1.patch` | `craft-image-codecs` senza le feature `heif`, `avif-decode`, `jxl` e `cms` e le loro dipendenze (`craft-heif`, `craft-video`, `craft-jxl`, `craft-cms`); il codice dietro i loro `cfg` resta com'è, e il `Cargo.toml` di questa cartella dichiara quei nomi in `check-cfg`. Esce anche il test di `avif` che rilegge la codifica HLG con il decodificatore AV1, l'unico che usa `craft-video` fuori da quei `cfg` |
| `0003-settings-kept-unowned.patch` | `kept_unowned` in `docx/src/write/settings_merge.rs`, esportata come `settings_kept_unowned` con la chiave `SETTINGS_ORIG`: dice se un `settings.xml` scritto conserva, byte per byte, ogni figlio di `w:settings` che il modello non tiene; dentro `w:compat` contano i figli che il modello non scrive, non i suoi interruttori (`OWNED_COMPAT_SWITCHES`, dalla 0.21) né la modalità. `fub-format-rich` rifiuta una scrittura che perderebbe impostazioni in silenzio. Era la patch `0003` della copia di WordCraft 0.10 |
| `0004-inchiostro-e-svg.patch` | il modulo pubblico `docx/src/ink.rs` (l'inchiostro disegnato a mano come parte InkML con un'immagine di ripiego, l'immagine PNG con un SVG compagno) e il suo uso in `read/story/drawing.rs` e `write/story/drawing.rs`, che rileggono e riscrivono `asvg:svgBlip`. Era la patch `0004` della copia di WordCraft 0.10, portata sul modello di craft |
| `0005-dizionari-liberabili.patch` | i dizionari letti dal disco, la lista di parole inglese e i dati di sillabazione decodificati si possono liberare: `loaded_dictionaries_bytes`, `release_dictionaries`, `loaded_hyphenation_bytes` e `release_hyphenation` in `proof/src/lib.rs`, con la stima dei byte (`HeapBytes`) e il posto liberabile `Held` in `slot.rs`. Anche i dizionari SCOWL incorporati si liberano (`scowl::release`), e si rileggono al prossimo uso. Un dizionario installato in memoria resta. Fub li iscrive nel budget di memoria. Era la patch `0005` della copia di WordCraft 0.10, portata sui posti che il correttore della 0.19 ha già (`DictSlot`) |
| `0006-versioni-di-fub.patch` | le dipendenze che Fub ha già, alle versioni di Fub: `base64` 0.22, `miniz_oxide` 0.8, `sha1` 0.11 anche in `craft-xls`, `brotli-decompressor` 5, e `flate2` 1.1.9 con il backend Rust invece di zlib-rs in `craft-image-codecs`. Senza, `fub-app` porterebbe sei librerie in due versioni in più (`librerie_doppie`); le API usate sono le stesse. Il backend Rust non rifiuta un flusso zlib tagliato dentro la somma Adler-32 finale: i dati profondi EXR la controllano da sé |
| `0007-inglese-solo-incorporato.patch` | con SCOWL incorporato l'inglese legge soltanto quello: non cerca più un dizionario nella cartella dei dizionari, in `WORDCRAFT_DICTIONARIES` o nella cartella di WordCraft. Il correttore di Fub non legge niente fuori dal processo (`ProofIndex::bundled_only`) |
| `0008-testkit-senza-geom-e-font.patch` | `craft-testkit` senza le feature `geom` e `font-coverage` (dalla 0.21), che porterebbero `craft-geom`, `kurbo` e `skrifa`: nessun crate della copia le usa |
| `0009-link-e-compatibilita.patch` | due correzioni del codec DOCX: un ruby dentro un `w:hyperlink` tiene il suggerimento (`link_tooltip`) come tiene il link, così la scrittura non spezza più il `w:hyperlink` attorno al ruby; e la modalità di compatibilità che il modello possiede è soltanto quella di Word (`w:uri` assente o quello di Word, come la legge `read/meta.rs`), così quella di un'altra applicazione si conserva. Le prove usano il `w:uri` vero che scrive `settings.rs` |
| `0010-niente-js-sys-ne-getrandom-nel-client.patch` | `odf` e `offcrypto` senza `getrandom` e `js-sys` in wasm32-unknown-unknown, dove gira il motore dei documenti del client: lì un salvataggio con password risponde che non si può, e l'ora delle revisioni ODF la dà Fub (`set_host_now`) invece di JavaScript. `zip` tiene `getrandom` 0.4 in wasm32 (la richiesta è fissa, non una feature): il suo codice non si chiama e non entra nel modulo finito |
| `0011-estensioni-delle-forme.patch` | una forma tiene le estensioni delle sue proprietà che il modello non legge (`ShapeExtra::extensions`: ogni `a:ext` di `wps:spPr/a:extLst`, com'era e nell'ordine; al più 16 e 1 MiB per forma, dentro il budget delle estensioni del file) e il codec DOCX le riscrive. È generica: tiene i dati di qualunque programma. Un'estensione in uno spazio dei nomi che il lettore non sa nominare si lascia fuori, perché non si riscriverebbe intera: lo spazio dei nomi di Fub (`https://fubeo.github.io/ns/ink/1`, dove Fub tiene la penna e i campioni dei tratti, ADR 0255 punto 6) è fra quelli noti. Un programma che non conosce l'estensione può toglierla salvando (Word lo fa): allora il tratto resta visibile come forma libera e torna modificabile solo come forma, senza la penna e i campioni di Fub. Da proporre all'upstream, togliendo la riga di Fub |
| `0012-lingua-del-documento-rtf.patch` | il lettore RTF tiene la lingua del documento (`\deflang`, l'id di lingua di Windows) come lingua predefinita, con la tabella delle lingue comuni nel modulo nuovo `rtf/src/doc/lang.rs`; uno sconosciuto o neutro lascia quella del modello. Lo scrittore scrive `\deflang` dalla lingua del documento invece di 1033 sempre (l'inglese se non la conosce) |
| `0013-cornice-delle-immagini.patch` | la cornice di un'immagine o di una forma tiene ciò che il file ne diceva e il modello non legge (`Float::kept`, `wordmodel/src/para/frame.rs` nuovo): nome, blocchi, identificativi, distanze diverse da un lato all'altro, compressione, estensioni e, di un'immagine, bordo e forma |
| `0014-colori-del-tema.patch` | un colore di testo, di sottolineatura o di sfondo tiene accanto il colore del tema da cui viene (`ThemeColor`, `wordmodel/src/props/color.rs`); lo scrittore DOCX lo riscrive finché il colore è ancora quello |
| `0015-segni-dello-stile-di-tabella.patch` | un paragrafo, una riga e una cella tengono le parti dello stile di tabella che Word vi segna (`w:cnfStyle`, `Cnf` in `wordmodel/src/props/table_props.rs`), corrette dallo scrittore DOCX secondo il posto; un tratto tiene il suggerimento del carattere (`w:hint`, `FontHint`) |
| `0016-colori-del-tema-nei-bordi.patch` | ogni lato di un bordo di testo, paragrafo, tabella o cella tiene accanto il colore del tema da cui viene (`BordersTheme`, `wordmodel/src/props/para_props.rs`); una riga tiene il suo allineamento (`w:trPr/w:jc`) e, come la tabella, lo spazio fra le celle (`w:tblCellSpacing`) |
| `0017-segnalibri-fra-le-righe-e-finestra-dei-link.patch` | un segnalibro, un commento o un permesso che comincia o finisce fra due righe o due celle resta, nel paragrafo della cella accanto; un segnalibro di colonne tiene `w:colFirst` e `w:colLast` (`Settings::bookmark_columns`); un link tiene la finestra in cui si apre (`w:tgtFrame`, `LinkFrame` in `wordmodel/src/props/char_props.rs`) |
| `0018-suggerimento-e-finestra-dei-campi-link.patch` | un link scritto come campo (`HYPERLINK … \o … \t …`) tiene il suggerimento e la finestra, come un `w:hyperlink`; `hyperlink_field` in `wordmodel/src/link.rs` dice anche se il campo ha altro |

Le patch `0003`, `0004`, `0005`, `0009`, `0011`, `0012`, `0013`, `0014`, `0015`, `0016`, `0017` e `0018` vanno proposte all'upstream, come prima a
WordCraft; la `0006`, la `0007`, la `0008` e la `0010` sono soltanto di Fub. Il `md-5` di `craft-xls` passa a 0.11
nel `Cargo.toml` di questa cartella, che è di Fub.

`cargo deny check licenses advisories` sul workspace della copia, con il
`deny.toml` di Fub: licenze tutte ammesse. Gli avvisi RUSTSEC su `zip` che il
piano temeva non ci sono (la copia ha `zip` 9.1.3): nessuna patch per `zip`.
`serde_json`, `serde` e `pin-project-lite` nel lock sono alle versioni del
`Cargo.lock` di Fub, che chiudono RUSTSEC-2026-0649, -0650, -0659 e tre crate
ritirati. Resta un avviso: `chrono` 0.4.45 senza manutenzione
(RUSTSEC-2026-0543). Fub ha la stessa versione, e `deny.toml` lo segnala solo
per le dipendenze dirette del workspace (`unmaintained = "workspace"`): qui lo
è, in Fub sarà indiretta.

## Il workspace

`Cargo.toml` e `Cargo.lock` di questa cartella sono di Fub: un workspace con
i soli crate copiati, fuori da quello di Fub (`exclude` nel `Cargo.toml`
radice). `[workspace.dependencies]` ha le righe dell'upstream per le sole
dipendenze che i crate copiati ereditano; `rayon` ha la riga di Fub
(`vendor.mjs` vuole le stesse versioni dove i due workspace si incontrano).
Il lock è quello dell'upstream alla stessa revisione, ridotto da Cargo ai
pacchetti che restano.

## Controllare e aggiornare

```text
node tools/vendor-craft/vendor.mjs craft-libs check
cargo test --manifest-path vendor/craft-libs/Cargo.toml --workspace --locked --no-fail-fast
node tools/vendor-craft/vendor.mjs craft-libs update --rev <sha>
node tools/vendor-craft/vendor.mjs craft-libs gate
```

La revisione segue quella del `Cargo.lock` di WordCraft: si aggiorna insieme
a `vendor/wordcraft/`.
