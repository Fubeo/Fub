# Da fare

## In coda

- Documenti, T21c: le scene `documenti-lettera` e `documenti-stretta`, la mappa `pagina` senza `attende`, il motore compilato una volta sola nei banchi della CI
- CI: una PR che cambia solo `docs/TODO.md` salta le parti del codice, come quelle dei soli strumenti
- CI su Windows: accorciare la compilazione dei test, 26 dei 33 min di ogni parte anche con la cache (compilare una volta e passare l'archivio alle parti allungherebbe la corsa: 26 min, più il trasferimento, più 7)
- Catene di PR: le PR sopra si allineano solo quando quella sotto è verde o unita (25 corse annullate in un giorno nella catena dell'editor dei documenti)
- Cluster: una corsia a parte per i lavori di più di mezz'ora e un tempo massimo per scena (una bisezione è durata 115 min; nello stesso giorno un lavoro è rimasto in fila 43 min)
- Riverificare la tabella delle fasi dello [stato del progetto](project/status.md), ferma al 10 novembre, e portare qui le fasi ancora aperte
- Riverificare sul codice di `main` i difetti del collaudo elencati sotto e togliere quelli già corretti
- Cluster: la corsia leggera non chiude un Vite rimasto da un lavoro di prima, che tiene la porta 1451 e fa fallire i lavori dopo
- Banchi di notte rossi per le loro soglie due notti di fila: albero (primo disegno 494 ms contro 300) e battuta nelle note grandi (mediana fino a 5,6 ms contro 4): togliere la causa, o rifare la soglia sulle misure dicendolo nella PR
- Strumenti: quando la riga di un passo di un piano esce da questo elenco, `unisci.sh` segna da solo il suo `Stato:` nel `PLAN.md` del piano, così i due non si contraddicono
- Import trascinato: una cartella con un file che non si legge entra senza quel file e senza dirlo (`droppedSource` in `ui/note-import.ts` ignora `unreadable`, che `droppedFiles` invece rifiuta); fermarlo con i nomi, prima di scrivere (CodeRabbit sulla #553)
- PDF: un foglietto di nota aperto quando il PDF si blocca perde il testo scritto alla chiusura (`closeNote` ignora il rifiuto di `annotations.set`); col blocco il foglietto diventa di sola lettura e il testo resta (CodeRabbit sulla #631)
- Lavagna: scrivere l'etichetta di un filo e scegliere un altro filo può perdere il testo scritto (`readEdgeLabel` riscrive il campo prima del `change`); provarlo con un test, poi registrare il testo sul filo di prima (CodeRabbit sulla #554)
- Lingua: un'impostazione come «it_IT» fa lanciare `RangeError` a ogni data e numero formattato (`resolvedLanguage` passa il tag com'è a `Intl` in una decina di posti); normalizzarlo, o ripiegare sulla lingua del catalogo (CodeRabbit sulla #553)
- Attività: la memoria delle fini dei lavori tiene i byte degli ultimi 16 export (`endings` in `panels/activity.ts`, fino a centinaia di MiB); tenerne solo l'esito (CodeRabbit sulla #554)
- Foglio in Visualizzazione: Tab e Maiusc+Tab non escono dalla barra della formula (la tastiera resta chiusa lì), e Alt+Invio e F4 ne cambiano il testo senza avviso (`profiles/formula.ts`, `_commitAndMove`) (CodeRabbit sulla #631)
- Esplora: togliere la nota aperta dalla scelta con Ctrl e poi scegliere un'altra nota la rimette nella scelta (`seed` in `panels/explorer-selection.ts`); tenere a parte se una scelta esplicita è cominciata (CodeRabbit sulla #553)
- Disegno, Sorgente: l'avviso di caricamento fallito resta dopo un nuovo tentativo riuscito; un rimando arrivato durante il caricamento si perde in silenzio se si lascia la Sorgente; l'esportazione aperta entro 150 ms dall'ultima modifica può non vederla; una radice `<s:svg>` con prefisso si rifiuta; il disegno tenuto per buono prende le misure del testo rotto (`vector-source.ts`, `surface.ts`, `media/image-view.ts`) (CodeRabbit sulla #631)
- Disegno: un testo rotto oltre i 20 MiB, all'uscita dalla Sorgente, prende il posto dell'ultimo disegno leggibile (il lettore ne legge solo l'inizio e non vede l'errore) (CodeRabbit sulla #631)
- Anteprima di stampa: dopo una nuova resa fallita mentre la precedente si sistemava, la superficie tenuta non si sistema più e i comandi dell'impaginazione la saltano finché non si riapre (`load` in `export/paginate/slices.ts`) (CodeRabbit sulla #553)
- Promemoria: i nascosti si contano per chiave, non per riga; molti promemoria con la stessa nota, ora e testo possono lasciare una pagina vuota con altri ancora da mostrare (`askPast` in `panels/reminders.ts`) (CodeRabbit sulla #553)
- Script: in Lettura Ctrl+F non trova il testo del file (cerca nell'indice, che dei file senza formato non ha il corpo); e la pagina tiene i margini larghi in un riquadro stretto (media query sulla finestra, non sul riquadro) (CodeRabbit sulla #631)
- Base con la Sorgente aperta: le scritture della Base non le arrivano finché si resta in Sorgente, e «Aggiungi vista» aspetta 4 s (`source-mode.ts`) (CodeRabbit sulla #631)
- Foglio in Visualizzazione: controllare a occhio se il testo della barra della formula diventa grigio (la regola tinge il contenitore, e il suo editor potrebbe avere il colore suo) (CodeRabbit sulla #631)
- Documentazione da allineare al codice: `docs/product/grid-editor.md` (Ctrl+E nel foglio, e la scelta del modo che vale per riquadro), `docs/product/bases.md` (la stessa durata della scelta del modo), `docs/product/drawing-source.md` («Vai alla riga» solo con una riga nota, il disegno tenuto solo se era leggibile prima), `docs/product/script-files.md` (il limite dei colori è in caratteri, non in KB) (CodeRabbit sulla #631)
- Rossi a caso che sul PC Debian non si riproducono (0 su 20 sotto carico): rifare le loro scene 20 volte sul server di GitHub, dove nascono, e togliere la causa lì

## Documenti e fogli di calcolo ([piano](https://github.com/Fubeo/Fub/blob/piano/cornice-office/PLAN.md))

- T23 · Le schede e il telefono
- T24 · Scrivere, selezionare, incollare
- T25 · Gli stati del documento
- T26 · Gli oggetti
- T27 · Il vassoio del documento, i comandi e il menu
- T28 · I modi, lo zoom e la Carta adattata
- T29 · I pannelli: Revisioni, Commenti, Proprietà
- T30 · L'inchiostro nel documento
- T31 · Il correttore
- T32 · Il passaggio all'editor nuovo
- T33 · Togliere ProseMirror e l'editor vecchio
- T34 · La mappa della conformità del foglio e le sue scene
- T35 · I comandi del vassoio del foglio e il loro test di giro
- T36 · Il vassoio del foglio, dietro una bandiera
- T37 · I riquadri del vassoio del foglio
- T38 · Il menu del tasto destro e la mini-barra del foglio col vassoio
- T39 · La barra della formula: fx, conferma, firma, completamento, errore
- T40 · Il piede del foglio: linguette, nuovo foglio, somme della selezione
- T41 · L'aspetto e il moto della griglia come nella cornice
- T42 · I due modi del foglio: Modifica e Visualizzazione
- T43 · Via la bandiera e il nastro del foglio
- T44 · Il foglio stretto e al telefono
- T45 · La miniatura del foglio nel commutatore
- T46 · I riquadri del foglio nel margine
- T47 · Il pennello, la riga Trova e lo zoom del foglio
- T48 · Il filtro della colonna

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

## Difetti del collaudo del 10 novembre

- grave · Il bordo dei pannelli trascinato a metà altezza trascina una cartella dell'albero
- media · Il tema scelto non resta dopo la ricarica
- media · Pannelli e schede non restano dopo la ricarica, e l'avviso non se ne va
- lieve · A 420 px il campo di ricerca copre Attività e Avvisi
- Struttura, Collegamenti e Proprietà dell'ispettore mostrano sempre «Sintassi di Fub»
- Il popover Attività mostra lavori fermi
- media · Una «/» nel nome di una nota la sposta in una cartella nuova, senza dirlo
- media-bassa · Una «/» nel nome di una cartella: `x/y` diventa «x», e l'avviso dice «x/y»
- lieve · Nuova cartella con un nome già usato: il campo si chiude e il nome scritto si perde
- lieve · Il testo dell'errore di rinomina di una cartella dice «spostare»
- bloccante · Una tabella digitata a mano in Live mette il testo in righe sbagliate
- grave · Un link digitato a mano in Live si rompe
- grave · Ctrl+Maiusc+Z (ripeti) cancella invece di riscrivere
- media · «/Elenco puntato», «/Elenco numerato» e Ctrl+Maiusc+8 su una riga vuota non fanno l'elenco
- media · Ctrl+V di «Torna all'[[index]].» copiato dalla nota stessa toglie il link interno
- media · Casella digitata a mano: `- [ ] casella` diventa `- [ ]] casella`
- grave · In Live, Fine dopo un wikilink a fine riga mette il cursore dentro le parentesi
- grave · Ctrl+clic su un wikilink in Live non apre la nota
- grave · Un link Markdown scritto a mano in Live si rompe
- media · Il completamento non mette in cima la nota con l'alias esatto
- lieve · Nel grafo la legenda copre la riga delle statistiche e i nodi passano sotto i chip in alto
- media · Ctrl+Maiusc+B non porta in Blocchi
- media · «Tollera gli errori di battitura» non fa niente
- media · La ricerca senza accento non trova la parola accentata
- media · Ctrl+Maiusc+D (la nota del giorno) dà errore
- lieve · Il testo in cima a Impostazioni → Scorciatoie mostra gli apici inversi
- grave · Trascinare una scheda sul testo di un riquadro scrive nella nota `{"pane":"main","index":0}`
- grave · Il testo scritto meno di ~1 s prima di ricaricare o chiudere il browser si perde in silenzio
- grave (tastiera) · F6 non passa da un riquadro all'altro
- grave (tastiera) · «Fuoco al foglio a destra» dalla palette lascia il fuoco sulla barra di ricerca
- media · Dopo `Ctrl+\` o «Dividi a destra» il fuoco va sul BODY
- media · Il file cambiato da fuori, senza modifiche locali, non si aggiorna nell'editor
- lieve · Il titolo si spezza a metà parola nei riquadri stretti
- lieve · Scegliendo nel banner di conflitto parte prima una scrittura che l'host rifiuta (500 in console), poi la conferma compare e funziona
- grave · Documento Word: Invio alla fine del paragrafo che chiude una sezione e poi del testo: il salvataggio fallisce e alla ricarica il testo scritto dopo l'Invio non c'è più
- media · Documento Word: Ctrl+U su una voce d'elenco subito dopo Maiusc+Fine a volte non sottolinea (visto con tasti molto rapidi, una pausa di 300 ms basta)
- lieve · Documento Word protetto: il riquadro «Sola lettura» dice per primo che Fub non sa riscrivere il documento senza perdere qualcosa, e solo dopo che chi l'ha scritto lo ha protetto
- media · Foglio: Ctrl+Fine va all'ultima riga e colonna della griglia (Z110), non all'ultima cella con dati (D10)
- media · Foglio: Ctrl+Giù su 12.000 righe si ferma dove finiscono le celle già lette (A256), non dove finiscono i dati
- lieve · Foglio: Inserisci › Foglio chiama il foglio nuovo «Sheet1» anche con l'interfaccia in italiano
- media · PDF rotto o troncato: sotto «Questo PDF non si apre.» compare il motivo in inglese di pdf.js («Invalid PDF structure.»)
- media · Disegno SVG che non si legge: il riquadro dice «Salvato» con la spunta (da riprovare: nel codice non si trova chi lo dice)

## Scelte del manutentore

- Usare sccache nella CI, la cache della compilazione Rust condivisa fra le corse (su Windows la compilazione è 26 dei 33 min di ogni parte dei test)
- Riportare su `main` l'anteprima del banco che usa il manutentore
- CodeRabbit: sulle PR scrive solo che salta la lettura (il repository ha meno di 10 stelle); toglierlo, o chiedergli la lettura sulle PR che toccano salvataggi, formati su disco, contratti e sicurezza
- Il ramo `porta/a1-in-main` su GitHub, con lavoro che `main` non ha: tenerlo o chiuderlo

## Più avanti

- Il piano sospeso dell'editor delle note completo ([piano](https://github.com/Fubeo/Fub/blob/piano/editor-completo/PLAN.md))
- Il piano sospeso della cronologia ad albero ([piano](https://github.com/Fubeo/Fub/blob/piano/cronologia-albero/PLAN.md))
- Il piano sospeso della base per l'AI ([piano](https://github.com/Fubeo/Fub/blob/piano/a1-base-per-ai/PLAN.md))
- Una versione con meno funzioni: quelle avanzate spente, nel gruppo «In prova» dei Componenti
- [#785](https://github.com/Fubeo/Fub/issues/785) La wiki del vault scritta da un modello, con citazioni verificate: tre scelte del manutentore aperte
- [#692](https://github.com/Fubeo/Fub/issues/692) Portable Markdown: riguardarlo quando la specifica si stabilizza
- [#9](https://github.com/Fubeo/Fub/issues/9) Endurance e riconciliazione della sincronizzazione
- [#90](https://github.com/Fubeo/Fub/issues/90) Portare il prodotto su mobile
- [#93](https://github.com/Fubeo/Fub/issues/93) Pubblicazione e siti condivisi
