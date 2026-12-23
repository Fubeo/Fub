# Da fare

## In coda

- Editor delle note, Scrittura: restauro grafico degli elementi, uno alla volta. Un riquadro in modifica cambia troppo aspetto rispetto a com'è da fermo, e chi scrive si ritrova il cursore altrove: stessa forma e stesso posto nei due stati, e resa migliore dove serve
- Avvisi e licenze dei materiali di terzi: caratteri Foxit, caratteri dell'interfaccia, dizionari, due icone di Lucide, motori Craft; un file con tutte le licenze dentro i pacchetti dell'app

## Documenti e fogli di calcolo ([piano](https://github.com/Fubeo/Fub/blob/piano/cornice-office/PLAN.md))

- Alcune baseline dei documenti sono di prima che il vassoio avesse Trova: le foto nuove ne differiscono sotto la soglia (Trova c'è, una voce passa in «Altri comandi») e il bot rifà solo quelle oltre la soglia; nella manutenzione degli strumenti, un modo di rinfrescare le baseline sotto la soglia
- Scrivere gli `.odt`: si aprono in sola lettura e se ne salva una copia `.docx`; serve un codec che riporti il pacchetto sul file senza perdere niente
- [#920](https://github.com/Fubeo/Fub/issues/920) Aprire e chiudere tanti file di ogni tipo lascia ancora circa 1,5 MB a giro nella WebView, senza i documenti Word: causa da cercare
- lieve · La barra dei documenti perde la scelta di una voce di menu, per esempio «Verticale», se il suo stato non è ancora aggiornato: la voce risulta ancora scelta e non parte niente (`editors/documenti/bar/spec.ts`); visto solo col motore rallentato di 700 ms
- Foto di fine area dei documenti e dei fogli (ramo `foto/documenti`), dopo T33

## PDF ([piano](https://github.com/Fubeo/Fub/blob/piano/cornice-pdf/PLAN.md))

In pausa ([scelte temporanee](project/scelte-temporanee.md)), il cambio del motore:

- T27 · La cartella comune `vendor/craft-libs`
- T28 · Un solo `hayro` nell'esportazione dei PDF
- T33 · La copia di PdfCraft, con le parti spente
- T34 · Il modulo WebAssembly del worker (`fub-pdf-wasm`)
- T35 · Il client del worker PdfCraft: ritiro, notte, riavvio
- T36 · `PdfEngine` su PdfCraft, dietro l'impostazione `pdf.engine`
- T37 · Il corpus e il banco di confronto fra PdfCraft e pdf.js
- T38 · Gli elementi di testo come pdf.js e i passi nelle schede vive
- T39 · L'adattatore nativo nell'host (`fub-format-pdf`) e lo split di `dependency_invariant`
- T40 · Il testo dei PDF nell'indice di ricerca del vault
- T41 · Il cancello di qualità e la ricerca del motore: `pdf.engine` passa a `pdfcraft`
- T42 · La password dei PDF protetti
- T43 · Il salvataggio verificato del PDF (`pdf_save`)
- T44 · I PDF firmati e certificati
- T45 · Le annotazioni vere dentro il PDF (`annotations-inside.ts`)
- T46 · Dove vanno le annotazioni (`pdf.annotations`) e «Porta dentro il PDF»
- T47 · Esportare un PDF con annotazioni (accanto, dentro e miste)
- T48 · Tempi, memoria, file grandi e limite `MAX_BYTES_APERTI`
- T49 · File ostili e mutazioni con seme
- T50 · `pdf.js` esce dal prodotto

## Barra fluttuante ([piano](https://github.com/Fubeo/Fub/blob/piano/cornice-barra-fluttuante/PLAN.md))

In pausa ([scelte temporanee](project/scelte-temporanee.md)).

- T5 · Banco di conformità precoce, animazioni e fixture di prova per `cornice-barra`
- T13 · Assemblatore `mountFloatingBar`, API di banco `window.__fub.barre` e conformità motore + Libreria bianca (`mount.t
- T15 · Adattatore `docx`/`odt` (Documenti Word) sopra `editors/documenti/` + `kit/office-bar/`
- T16 · Adattatore `xlsx`/`ods` (Fogli di calcolo) sopra `editors/grid/vassoio/` con flusso `.xl-fx` e `38 px` `.xl-tabs`
- T17 · Adattatore `pdf` sopra il nuovo lettore `editors/pdf/` e `kit/pen-case/`
- T19 · Adattatore `canvas` (Lavagna `.canvas`) con `selectionBarPlace` entro `FreeStageBounds`
- T20 · Raccordo riquadri split, divisori, testata `.pane-head` e banda stato `footer.pane-status`
- T21 · Rifinitura temi e struttura per strette (`<= 800/780/418 px`) e alto contrasto
- T22 · Suite Playwright automatizzata zero-overlap su tutti e 6 gli editor (`barra-zero-overlap.mjs`)
- T23 · Chiusura conformità al prototipo, animazioni, a11y e controllo fluido finale
- T24 · Documentazione canonica sotto i tetti di dimensione e chiusura del piano

## Margine ([piano](https://github.com/Fubeo/Fub/blob/piano/cornice-margine/PLAN.md))

## Impostazioni ([piano](https://github.com/Fubeo/Fub/blob/piano/cornice-impostazioni/PLAN.md))

## Segnalazioni aperte

- [#577](https://github.com/Fubeo/Fub/issues/577) Banco WebView R1: la pendenza della memoria per giro oscilla attorno alla soglia
- Notte: il referto dice macchina e scheda video, e il confronto è solo fra notti dello stesso PC (una notte su un altro PC dà falsi allarmi sulla memoria)
- [#576](https://github.com/Fubeo/Fub/issues/576) Disegni grandi: la pressione con Selezione è più lenta dopo #558 (regole `:has` del tema)
- [#555](https://github.com/Fubeo/Fub/issues/555) Editor Markdown sul telefono: conformità al prototipo della cornice
- [#525](https://github.com/Fubeo/Fub/issues/525) PDF: sfogliare una pagina blocca il thread principale per circa 22 ms
- [#509](https://github.com/Fubeo/Fub/issues/509) Script di guardia e banchi: punti a rischio basso dell'audit del 20/11
- [#440](https://github.com/Fubeo/Fub/issues/440), [#254](https://github.com/Fubeo/Fub/issues/254), [#253](https://github.com/Fubeo/Fub/issues/253) Valutare gli aggiornamenti di VectorCraft, WordCraft e GridCraft segnalati ogni settimana
- [#314](https://github.com/Fubeo/Fub/issues/314) Skin facili da creare: una pelle che eredita da quella di serie
- [#283](https://github.com/Fubeo/Fub/issues/283) S7 nella WebView vera: nessun fotogramma oltre 33 ms, misura su una macchina con la GPU
- [#865](https://github.com/Fubeo/Fub/issues/865) macOS: 6 test rossi nella corsa settimanale (temi collegati, pennello a macchia)

## Difetti del collaudo del 10 novembre

Riverificati sul codice di `main` il 17 dicembre; restano quelli ancora veri.
- lieve · I comandi che creano un file e poi lo aprono (disegno nuovo, nota da modello, nota del giorno) non chiedono prima alla scheda che tiene del testo: il testo resta, ma il file nasce e non si apre. L'avviso dice «La scheda resta aperta» anche a chi voleva dividere
- lieve · Foglio: con la cella aperta (non la barra della formula) la barra di scorrimento la conferma
- lieve · Disegno «Completo»: ciò che è scritto a metà in un campo delle sezioni (nome, misura di una tavola) sparisce se arriva un testo da fuori, perché le sezioni si rifanno (`createSezioniList` in `spatial/tools/resources-panel.ts`): prima le tavole vanno riconosciute per id e non per posto
- lieve · Disegno: il motore conosce i livelli solo per id. In un livello corrente senza id i suoi strumenti chiedono prima di prepararlo, e il Pennello tondo non dice mai il livello corrente (`DrawingGesture.layer` in `fub-abi/src/drawing.rs`, e il comando del pennello)
- lieve · Disegno «Completo»: ciò che si incolla, un simbolo inserito e una forma o un grafico fatti con un clic vanno nel livello più alto visibile e libero, non in quello corrente, con o senza id: quei comandi non dicono il livello (`famiglie/mod.rs` del motore; letto, da provare)
- lieve · Disegno: il motore vettoriale spento da un'altra finestra, dalla riga di comando o da un agente perde ancora il tracciato aperto, e lo dice
- lieve · Chiudendo o ricaricando Fub restano scoperti: una cartella nuova o un titolo già mandati e senza risposta; ricaricando si perde la cronologia del disegno, che sta solo in memoria (letto, da provare)
- lieve · Tutto Fub, app Linux: nella casella di testo e nella linguetta di un foglio, nella scheda del margine e nel testo Excalidraw Ctrl+Z non annulla (WebKitGTK lo lascia a `ui/keyboard.ts`, e quei campi fermano il tasto)
- lieve · Banco: i casi della forma ferma (numero di una Base, casella e linguetta del foglio, gruppi e titoli della lavagna, Excalidraw, nome nella testata, Word) diventano fissi in `bench/cursore-fermo.mjs`, accanto alle note
- lieve · Documenti Word, Scrittura: nei documenti molto lunghi le lettere si dipingono sfocate (a 4.000 paragrafi con circa metà dei punti dello schermo, a 15.000 con un quarto), perché il tetto di `paint/tiles.ts` conta la pagina intera e non ciò che si vede
- lieve · Documenti Word: la copia per i lettori di schermo non si rifà dopo un comando della barra o una modifica fatta in un altro riquadro
- lieve · Documenti Word molto lunghi: il primo spostamento del cursore dopo una lettera impagina di nuovo tutto (`session/layout.rs`), e a 15.000 paragrafi l'impaginazione costa ancora circa 28 ms per lettera
- lieve · Banco dei disegni grandi (`bench/large.mjs`): la scelta a 49.900 elementi segna a caso sul runner un compito lungo appena sopra i 50 ms, anche su commit di soli documenti ([#588](https://github.com/Fubeo/Fub/issues/588)); serve una misura più stabile di tre giri
- lieve · Lavagna: dopo un a capo semplice le righe di una nota aperta si spostano ancora, e così il rientro di elenchi e citazioni
- **grave, può perdere dati** · Rinominando o cestinando una nota mentre la cartella dei dati dei componenti non si riesce a leggere, i dati della nota restano al vecchio posto senza avviso e la raccolta successiva li cancella (`fub-kernel/src/documents.rs`, `plugin_data_roots`); trovato leggendo, manca la prova che lo riproduce
- medio · Una nota col percorso molto lungo (oltre 255 byte una volta codificato) non si rinomina più appena un componente tiene dei dati nel vault, anche se quella nota non ne ha (`fub-kernel/src/docdata.rs`); trovato leggendo, manca la prova
- medio · Riga di comando: `pair pair`, `pair unpair` e `login` ignorano `--dry-run` e scrivono; `properties --set` si può fermare a metà senza dire che cosa ha già scritto
- medio · Riga di comando: `publish watch` si ferma dopo una pubblicazione fatta altrove e non dice come ripartire; nella modalità interattiva un comando che chiede conferma blocca il programma, e `capture` è rifiutato se è partita con `--vault`
- lieve · Riga di comando: `--offset` senza `--limit` è ignorato, `chiave?` non trova niente, la guida elenca forme che poi rifiuta
- lieve · Lavagna: un SVG modificato mentre la scheda è viva lascia in memoria una copia a ogni salvataggio, finché la scheda non si chiude (`cards/kinds/image.ts`, `showVector`)
- lieve · Lavagna: se la lettura di un disegno in una scheda fallisce, Invio apre una scrittura che aspetta senza fine (`cards/kinds/drawing.ts`, `edit`)
- lieve · Proprietà: rinominandone una con un nome già usato, l'errore è fisso in inglese (`properties/commands.rs`)

## Più avanti

- Snellire il codice dove ha senso, a comportamento identico: strade doppie, codice che nessuno usa, passaggi inutili, riuso (cifratura fra app e servizio, opzioni della riga di comando, schede della lavagna, piccole funzioni comuni). Ogni file letto uno per uno; ciò che lascia lo stesso risultato si applica, ciò che si vede lo decide il manutentore
- Il piano sospeso dell'editor delle note completo ([piano](https://github.com/Fubeo/Fub/blob/piano/editor-completo/PLAN.md))
- Il piano sospeso della cronologia ad albero ([piano](https://github.com/Fubeo/Fub/blob/piano/cronologia-albero/PLAN.md))
- Il piano sospeso della base per l'AI ([piano](https://github.com/Fubeo/Fub/blob/piano/a1-base-per-ai/PLAN.md))
- Una versione con meno funzioni: quelle avanzate spente, nel gruppo «In prova» dei Componenti
- La consegna dei motori (K4): le edizioni dell'installatore, compilate con feature diverse per profilo, e i dati grandi scaricati al primo uso con impronta sha256 ([ADR 0233](decisions/0233-i-motori-arrivano-in-edizioni.md)); fatto quando il peso dell'installatore sta nei tetti
- Gli estratti di PDF nella lavagna (P4): pagine, blocchi e zone scelti, la scheda con più pagine, il gesto dal visore alla lavagna e l'inchiostro sugli estratti, dopo il passaggio a PdfCraft del piano dei PDF ([lavagna](product/lavagna.md#che-cosa-non-fa-ancora))
- Gli strati nativi della penna e la scelta fra egui e la WebView per le tele (N5, N9): una tabella di numeri e la decisione in un ADR, prima delle foto, perché decide come si mostra la loro tela
- Le foto e la libreria delle foto (K7, K8) su PhotoCraft e LightCraft, misurati in [K0](misure/2026-10-31-motori-linux-ryzen.md): fatto quando ogni comando del motore si raggiunge da Fub
- [#785](https://github.com/Fubeo/Fub/issues/785) La wiki del vault scritta da un modello, con citazioni verificate: tre scelte del manutentore aperte
- [#692](https://github.com/Fubeo/Fub/issues/692) Portable Markdown: riguardarlo quando la specifica si stabilizza
- [#9](https://github.com/Fubeo/Fub/issues/9) Endurance e riconciliazione della sincronizzazione
- [#90](https://github.com/Fubeo/Fub/issues/90) Portare il prodotto su mobile
- [#93](https://github.com/Fubeo/Fub/issues/93) Pubblicazione e siti condivisi
- Le vecchie foto di confronto pesano 2,3 GB dei 2,5 della storia del progetto (misurato il 23 dicembre). Prima le foto nuove vanno tenute fuori dalla storia del codice; poi le vecchie si tolgono una volta sola, a rami chiusi e con una copia di sicurezza: riscrive `main`, quindi l'ultimo passo lo fa il manutentore
