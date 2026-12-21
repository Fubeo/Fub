# Da fare

## In coda

- Il filtro dei temi rifiuta un calc valido con un meno davanti a una parentesi (calc(4px - (36 - var(--mr)))): legge «-» come il nome di una funzione

## Documenti e fogli di calcolo ([piano](https://github.com/Fubeo/Fub/blob/piano/cornice-office/PLAN.md))

- T27 · Il vassoio del documento, i comandi e il menu: restano le sezioni Disegna e Oggetto; il resto di Inserisci; la testata, il piè di pagina e il numero di pagina in Layout; Trova; il menu del tasto destro; le anteprime degli stili e i moduli per crearli e cambiarli; il moto della carta che cambia verso e misura; le scene e la mappa di conformità di ciò che manca
- T27 · Il vassoio del documento, i comandi e il menu: restano le sezioni Disegna e Oggetto; il resto di Inserisci; la testata, il piè di pagina e il numero di pagina in Layout; la mini-barra e il menu del tasto destro; le anteprime degli stili e i moduli per crearli e cambiarli; il moto della carta che cambia verso e misura; le scene e la mappa di conformità di ciò che manca

- La mini-barra col doppio clic che entra nell'intestazione nasce solo a volte: la scelta della parola passa per un cursore chiuso, e `place` di `bar/mini.ts` a cursore chiuso spegne la voglia della barra (`wanted`) prima che la parola arrivi. La scena `documenti-testa` del banco la chiede con un secondo doppio clic
- T27 · Il vassoio del documento, i comandi e il menu: restano le sezioni Disegna e Oggetto; il resto di Inserisci; la testata, il piè di pagina e il numero di pagina in Layout; le anteprime degli stili e i moduli per crearli e cambiarli; «Registra» che chiede il nome dell'autore; il moto della carta che cambia verso e misura; le scene e la mappa di conformità di ciò che manca
- T27 · Il vassoio del documento, i comandi e il menu: restano le sezioni Disegna e Oggetto; il resto di Inserisci; Trova; il menu del tasto destro; le anteprime degli stili e i moduli per crearli e cambiarli; «Registra» che chiede il nome dell'autore; il moto della carta che cambia verso e misura; le scene e la mappa di conformità di ciò che manca
- T27 · Il vassoio del documento, i comandi e il menu: restano le sezioni Disegna e Oggetto; il resto di Inserisci; la mini-barra e il menu del tasto destro; le anteprime degli stili e i moduli per crearli e cambiarli; «Registra» che chiede il nome dell'autore; il moto della carta che cambia verso e misura; le scene e la mappa di conformità di ciò che manca
- Il vassoio Home del documento non decide sempre allo stesso modo che cosa va in «Altri comandi»: nelle foto del banco della PR del nome di chi firma (corsa 50729297901) l'elenco numerato è uscito e Trova è entrato rispetto alla baseline, senza un cambio di larghezze; `fit` di `kit/office-bar/bar.ts` misura `zoneEl.clientWidth` forse prima che il pannello di destra o i caratteri siano a posto
- T27 · Il vassoio del documento, i comandi e il menu: restano le sezioni Disegna e Oggetto; il resto di Inserisci; la testata, il piè di pagina e il numero di pagina in Layout; Trova; il menu del tasto destro; «Registra» che chiede il nome dell'autore; il moto della carta che cambia verso e misura; le scene e la mappa di conformità di ciò che manca
- T27 · Il vassoio del documento, i comandi e il menu: restano le sezioni Disegna e Oggetto; il resto di Inserisci; la testata, il piè di pagina e il numero di pagina in Layout; la mini-barra e il menu del tasto destro; «Registra» che chiede il nome dell'autore; il moto della carta che cambia verso e misura; le scene e la mappa di conformità di ciò che manca
- T30 · L'inchiostro nel documento: restano il lazo coi segni presi e la loro barretta, Riproduci, Trasforma in forma e Forma automatica, le penne salvate nell'astuccio, la gomma che attenua prima di togliere, le scene e la mappa di conformità
- T32 · Il passaggio all'editor nuovo; con lui la frase dell'impostazione «Mini-barra di formattazione», che nei documenti c'è anche col vassoio intero
- T33 · Togliere ProseMirror e l'editor vecchio
- T43 · Via la bandiera e il nastro del foglio
- T44 · Il foglio stretto e al telefono

## PDF ([piano](https://github.com/Fubeo/Fub/blob/piano/cornice-pdf/PLAN.md))

- T2 · Il documento del PDF: una coda sola, le tessere, il testo
- T3 · La pelle del PDF e il vassoio, i testi e le figure
- T5 · La vista nuova: pagine che scorrono, stati, modalità (dietro l'interruttore)
- T6 · Il vassoio: pagina, scorrimento orizzontale, la banda
- T7 · Lo zoom e la sua finestrella
- T8 · La carta: chiara, scura, di notte
- T9 · Le miniature
- T10 · La ricerca nel documento
- T11 · Il testo che si seleziona
- T14 · La riga di stato conta le annotazioni
- T15 · Il sommario e i riquadri del PDF nel margine
- T18 · La pelle dell'astuccio, i suoi testi e le sue figure
- T19 · L'astuccio: la barra, le famiglie, le finestrelle, i tasti (dietro l'interruttore)
- T20 · La penna, l'evidenziatore e la gomma
- T21 · Le forme e la copertura
- T22 · La selezione, il lazo e la sua barretta
- T23 · I foglietti
- T24 · «Annota» porta in Modifica
- T25 · L'astuccio per tutti
- T27 · La cartella comune `vendor/craft-libs`
- T28 · Un solo `hayro` nell'esportazione dei PDF
- T31 · Censimento anticipato delle licenze dei motori Craft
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

- T7 · Il margine a riquadri, sul computer
- T10 · Le schede del margine
- T11 · I riquadri del margine: altezza, posto, scheda
- T15 · La mappa del margine
- T16 · Le mappe della Scrivania e del legato
- T17 · La mappa del calendario
- T18 · La barra di lettura nei PDF lunghi

## Impostazioni ([piano](https://github.com/Fubeo/Fub/blob/piano/cornice-impostazioni/PLAN.md))

- T13 · I token veri, la manopola e la guida della navigazione
- T14 · Le impostazioni in una linguetta

## Segnalazioni aperte

- [#626](https://github.com/Fubeo/Fub/issues/626) Editor Markdown: velocità, moto e rifiniture
- [#614](https://github.com/Fubeo/Fub/issues/614) Banco: la lavagna incorporata del telefono a volte viene fotografata vuota
- [#600](https://github.com/Fubeo/Fub/issues/600) Banco a11y: conflitto-lettura perde il fuoco nel giro del Tab
- [#588](https://github.com/Fubeo/Fub/issues/588) Banco large: la scelta a 49.900 elementi sfora i 50 ms a caso sul runner
- [#587](https://github.com/Fubeo/Fub/issues/587) Disegno: la scheda Livelli perde la riga scelta quando il motore arriva dopo la scelta
- [#579](https://github.com/Fubeo/Fub/issues/579) Banco a11y: le scene del Design a 800 px a volte scadono in `waitForFunction`
- [#577](https://github.com/Fubeo/Fub/issues/577) Banco WebView R1: la pendenza della memoria per giro oscilla attorno alla soglia
- [#576](https://github.com/Fubeo/Fub/issues/576) Disegni grandi: la pressione con Selezione è più lenta dopo #558 (regole `:has` del tema)
- [#557](https://github.com/Fubeo/Fub/issues/557) Allineare la testata della finestra documento separata (`document.html`) alla nuova cornice
- [#555](https://github.com/Fubeo/Fub/issues/555) Editor Markdown sul telefono: conformità al prototipo della cornice
- [#525](https://github.com/Fubeo/Fub/issues/525) PDF: sfogliare una pagina blocca il thread principale per circa 22 ms
- [#509](https://github.com/Fubeo/Fub/issues/509) Script di guardia e banchi: punti a rischio basso dell'audit del 20/11
- [#440](https://github.com/Fubeo/Fub/issues/440), [#254](https://github.com/Fubeo/Fub/issues/254), [#253](https://github.com/Fubeo/Fub/issues/253) Valutare gli aggiornamenti di VectorCraft, WordCraft e GridCraft segnalati ogni settimana
- [#314](https://github.com/Fubeo/Fub/issues/314) Skin facili da creare: una pelle che eredita da quella di serie
- [#283](https://github.com/Fubeo/Fub/issues/283) S7 nella WebView vera: nessun fotogramma oltre 33 ms, misura su una macchina con la GPU
- [#865](https://github.com/Fubeo/Fub/issues/865) macOS: 6 test rossi nella corsa settimanale (temi collegati, pennello a macchia)

## Difetti del collaudo del 10 novembre

Riverificati sul codice di `main` il 17 dicembre; restano quelli ancora veri.

- lieve · Nuova cartella con un nome già usato: il campo si chiude e il nome scritto si perde
- lieve · Il testo dell'errore di rinomina di una cartella dice «spostare»
- lieve · Il titolo si spezza a metà parola nei riquadri stretti (anche il titolo grande della nota e «Aggiungi una proprietà», con quattro riquadri a 700 px)
- lieve · Scegliendo nel banner di conflitto parte prima una scrittura che l'host rifiuta (500 in console), poi la conferma compare e funziona: da riprovare nell'app vera
- grave · Il testo scritto meno di ~1 s prima di ricaricare o chiudere si perde in silenzio: visto nell'anteprima del browser, da riprovare nell'app vera (la chiusura lì aspetta il salvataggio, `state/close-guard.ts`)
- media · Il completamento non mette in cima la nota con l'alias esatto
- media · «Tollera gli errori di battitura» non fa niente (`fub-features/src/search/engine.rs`, `Typos => {}`)
- media · La ricerca senza accento non trova la parola accentata (i campi di testo dell'indice non piegano gli accenti)
- media · Documento Word: Ctrl+U su una voce d'elenco subito dopo Maiusc+Fine a volte non sottolinea (visto con tasti molto rapidi, una pausa di 300 ms basta)
- lieve · Documento Word protetto: il riquadro «Sola lettura» dice per primo che Fub non sa riscrivere il documento senza perdere qualcosa, e solo dopo che chi l'ha scritto lo ha protetto
- media · Foglio: Ctrl+Fine va all'ultima riga e colonna della griglia (Z110), non all'ultima cella con dati (D10)
- media · Foglio: Ctrl+Giù su 12.000 righe si ferma dove finiscono le celle già lette (A256), non dove finiscono i dati
- media · Foglio: l'elenco delle funzioni, la firma e «Inserisci funzione» dicono solo i nomi inglesi del motore: `=SOM` non propone niente e `=SOMMA(` non mostra la firma (i nomi italiani stanno in `nomi_italiani.rs`)
- lieve · Foglio: Inserisci › Foglio chiama il foglio nuovo «Sheet1» anche con l'interfaccia in italiano
- media · PDF rotto o troncato: sotto «Questo PDF non si apre.» compare il motivo in inglese di pdf.js («Invalid PDF structure.»)
- media · Disegno SVG che non si legge: il riquadro dice «Salvato» con la spunta (da riprovare: nel codice non si trova chi lo dice)
- bassa · Foglio: col pennello di formato acceso e il suo pulsante piegato in «Altri comandi» lo dice solo il puntatore; anche la foto `foglio-pennello` non lo mostra (visto il 20 dicembre)

## Più avanti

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
