# Corpus dei documenti di videoscrittura

I file su cui gira il banco `tests/corpus.rs`: apertura, esportazioni e
modifiche standard (E0–E10) di ogni file, confrontate con i risultati attesi in
`expected/`. Il banco gira dentro `cargo test --workspace`.

## Regole

- Ogni file è creato apposta per il corpus, senza dati personali: autori e
  testi di prova.
- Licenza `CC0-1.0` oppure `MIT OR Apache-2.0`, come Fub. Nessun file
  scaricato dal web con licenza ignota.
- Fino a 256 KB per file e 15 MB in tutto, senza Git LFS. Il test
  `il_manifesto_descrive_ogni_file_e_nient_altro` lo controlla.
- Ogni file ha una voce in `MANIFEST.toml`: origine, programma che l'ha
  prodotto, licenza, riga della matrice, cosa esercita e cosa ci si aspetta.
- I file sono byte: `.gitattributes` li tiene fuori dalla normalizzazione
  dei fine riga.

## I risultati attesi

`expected/<file>.json` riassume l'esito di oggi: motivo di sola lettura,
impronta della proiezione, differenze del controllo dei byte
(`preservation::report`), per un `.odt` la corrispondenza fra i suoi blocchi e
quelli del pacchetto Word in cui l'editor lo apre (completa, o il motivo per
cui no), modello dell'indice, avvisi delle esportazioni e risultato di ogni
modifica. Dopo un salvataggio il banco riapre i byte e
confronta la proiezione con quella voluta, a meno dei dati opachi e dei
suggerimenti di resa, con due testi vicini e per il resto uguali contati come
uno, perché il codec fonde i run che una modifica ha reso uguali
(`reopened`).

Quando un cambiamento è voluto, per esempio in una PR che aggiorna WordCraft:

```text
UPDATE_CORPUS=1 cargo test -p fub-format-rich --test corpus
```

Il diff di `expected/` è il resoconto di ciò che è cambiato. Chi rivede la PR
ne spiega ogni riga.

Altri quattro test usano gli stessi file: `l_esito_dichiarato_è_quello_dell_apertura`
(il campo `atteso` del manifesto è l'esito vero dell'apertura, e ogni esito che
non è `modificabile` dice `perché`), `le_mutazioni_non_fanno_panic` (mutazioni
deterministiche per file: cinque troncamenti, otto giri di byte cambiati e,
in un pacchetto, otto mutazioni dentro l'XML, come valori di attributo strani
e tag tolti, ripetuti, rinominati o spostati; aprire e salvare non fa panic ed
entro un tempo, e qualche mutazione dell'XML si apre davvero),
`la_corrispondenza_porta_al_paragrafo_giusto` (ogni paragrafo di un `.odt`
riceve un numero suo, e il pacchetto Word lo mostra dove la corrispondenza
dice) e `tempi`
(ignorato, da lanciare con `--release -- --ignored --nocapture tempi`;
`FUB_TEMPI_PARAGRAFI` sceglie la grandezza del file grande).

## Rifare i file

Quasi tutti i file sono costruiti a mano dalle specifiche da
`examples/genera_corpus.rs`, che li riscrive identici:

```text
cargo run -p fub-format-rich --example genera_corpus
```

I file `libreoffice*` e quelli di `odt/`, tranne `semplice.odt`, li ha scritti
LibreOffice, dalle sorgenti con lo stesso nome in `../corpus-sorgenti/`
(OpenDocument piatto, scritto a mano). Non si rifanno
identici: il programma mette nel file data e versione. La versione usata è
nel manifesto; per rifarli, con la stessa o un'altra:

```text
soffice --headless --convert-to docx libreoffice.fodt
soffice --headless --convert-to odt libreoffice.fodt
soffice --headless --convert-to rtf libreoffice.fodt
soffice --headless --convert-to doc libreoffice.fodt
```

Un file rifatto con un'altra versione cambia il suo esito soltanto se cambia
ciò che il programma scrive: il diff di `expected/` lo dice.

## Righe della matrice ancora scoperte

Dei programmi veri c'è soltanto LibreOffice (Writer, in `.docx`, `.odt`,
`.rtf` e `.doc`, con un documento e uno con le revisioni; in `.odt` anche un
file per ogni costrutto, dal sommario alle celle unite). Sulla macchina che
ha costruito il corpus non c'erano Word, Google Docs, pandoc, python-docx o
docx4j. Mancano quindi:

- documenti salvati da Word 365 su Windows e Mac, compresi SmartArt, grafici,
  oggetti OLE, gruppi di forme, font incorporati, glossario e protezione per
  moduli;
- `.docx` scritti da Google Docs, Pages, pandoc, python-docx e docx4j, e un
  `altChunk` RTF;
- un `.docx` cifrato con una password;
- RTF di Word, WordPad e TextEdit;
- un `.doc` salvato da Word con stili e tabelle;
- una bomba di decompressione sopra i limiti, che non sta nei 256 KB.

Chi aggiunge uno di questi file lo scrive apposta, ne dichiara programma e
versione nel manifesto e rigenera i risultati attesi.
