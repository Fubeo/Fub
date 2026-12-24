# Da fare

## In coda

- Editor delle note, Scrittura: restauro grafico degli elementi, uno alla volta. Un riquadro in modifica cambia troppo aspetto rispetto a com'è da fermo, e chi scrive si ritrova il cursore altrove: stessa forma e stesso posto nei due stati, e resa migliore dove serve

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
- Lettore Markdown, posizioni sbagliate: tutto ciò che nella riga viene dopo una tabulazione si legge spostato (`Testo⇥^rif ` dà il nome `ri`); si spostano anche un indirizzo dopo un `[[…]]` su più righe, un blocco di codice dentro una voce di elenco, un paragrafo attaccato sopra una tabella con righe CRLF, e un paragrafo rientrato dopo una nota a piè di pagina senza richiami si legge come codice (`crates/fub-format-markdown`, `offsets.rs`)

## Difetti del collaudo del 10 novembre

Riverificati sul codice di `main` il 17 dicembre; restano quelli ancora veri.
- lieve · I comandi che creano un file e poi lo aprono (disegno nuovo, nota da modello, nota del giorno) non chiedono prima alla scheda che tiene del testo: il testo resta, ma il file nasce e non si apre. L'avviso dice «La scheda resta aperta» anche a chi voleva dividere
- lieve · Foglio: con la cella aperta (non la barra della formula) la barra di scorrimento la conferma
- lieve · Disegno «Completo»: ciò che è scritto a metà in un campo delle sezioni (nome, misura di una tavola) sparisce se arriva un testo da fuori, perché le sezioni si rifanno (`createSezioniList` in `spatial/tools/resources-panel.ts`): prima le tavole vanno riconosciute per id e non per posto
- lieve · Disegno: il motore conosce i livelli solo per id. In un livello corrente senza id i suoi strumenti chiedono prima di prepararlo, e il Pennello tondo non dice mai il livello corrente (`DrawingGesture.layer` in `fub-abi/src/drawing.rs`, e il comando del pennello)
- lieve · Disegno «Completo»: ciò che si incolla, un simbolo inserito e una forma o un grafico fatti con un clic vanno nel livello più alto visibile e libero, non in quello corrente, con o senza id: quei comandi non dicono il livello (`famiglie/mod.rs` del motore; letto, da provare)
- lieve · Disegno: il motore vettoriale spento da un'altra finestra, dalla riga di comando o da un agente perde ancora il tracciato aperto, e lo dice
- lieve · Disegno con la radice scalata: un'istanza di simbolo con un contorno non è riconosciuta dal motore, e scollegarla o sostituirla si rifiuta
- lieve · Disegno: le aperture di «Pittura dinamica» non si vedono mai, il motore le manda come quattro numeri e il client aspetta coppie di punti (`spazi-pittura.ts` 23-40)
- lieve · `fub-disegno` non compila senza le funzioni predefinite (`--no-default-features`), e nessun controllo se ne accorge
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
- medio · Link: un percorso parziale verso un allegato (`[[atti/Bando.pdf]]` per `lavoro/atti/Bando.pdf`) non trova il file; e un link con percorso verso un allegato rinominato diventa il solo nome, che annullare non riporta com'era (`graph/link_graph.rs`, `workspace/rename.rs`)
- grave · Impostazioni della macchina: se il file è un collegamento, `write` lo svuota e poi lo riscrive; a disco pieno resta vuoto (`storage/fs_atomic.rs` 138-145)
- medio · Dati dei componenti: rinominare una nota va rifiutato quando le cartelle dei componenti non si leggono: ora la nota si rinomina e i dati restano indietro fino alla prossima apertura (`crates/fub-kernel/src/workspace/rename.rs` 344, 874)
- medio · Dati dei componenti: se il programma muore fra l'uscita di una nota dal cestino e il ritorno dei suoi dati, la raccolta li cancella: vanno risparmiati finché la voce del cestino ha la sua scheda, e un'apertura deve riportare quelli il cui file è tornato (`crates/fub-kernel/src/docdata.rs`, `collect_parked`)
- medio · Dati dei componenti: con una nota in dubbio, una rinomina vista ad app aperta come un file tolto e uno aggiunto fa cancellare i dati alla prossima apertura: il nome tolto va tenuto fra i comparsi e il file aggiunto uguale va fra i nomi possibili (`crates/fub-kernel/src/workspace/rejoin.rs`)
- medio · Dati dei componenti: una nota creata in questa sessione, con Fub chiuso di colpo prima che scriva l'anagrafe e poi rinominata da fuori, perde i dati: non ha mai avuto una riga (`crates/fub-kernel/src/workspace/index_batch.rs`)
- lieve · Dati dei componenti: la riga di una rinomina fatta in Fub non aspetta il disco: se manca la corrente subito dopo una fila di rinomine, i dati della prima nota finiscono in uno spazio `~displaced` invece che accanto a lei (`crates/fub-kernel/src/storage/rooted.rs`, `append`); gli avvisi sui dati che non hanno seguito si leggono solo all'apertura e finiscono nel log (`crates/fub-host/src/mount.rs` 655)
- medio · Bozze: una nota col percorso codificato oltre 255 byte non ha la bozza di riserva (`drafts.rs` 295)
- medio · Promemoria: con un fuso scelto diverso da quello del sistema l'avviso suona all'ora di Greenwich (`locale.rs` 290-299)
- medio · Allegati non usati: il controllo non guarda la cartella degli allegati e con due omonimi elenca quello usato (`health.rs` 61-63)
- medio · Ripristino di un'istantanea: cartelle vuote e date di modifica si perdono per sempre, anche nella copia di sicurezza (`snapshot/apply.rs`, `snapshot/recovery.rs`)
- medio · Istantanea: un nome come «Perché?.md» la fa fallire per tutto il vault, e con lei il ripristino (`snapshot.rs` 531; può essere voluto)
- medio · Rinomina interrotta con un file cambiato nel frattempo: lo stesso avviso a ogni apertura, non si scarta, e i link dopo il primo in conflitto restano col nome vecchio (`fub-host/src/jobs.rs` 527-622)
- medio · Stampa, export e anteprime: la nota è resa a pezzi, indice incompleto e ripiegabile rotto da un diagramma o una formula (`renderer.rs` 296-391)
- medio · Una nota col nome fra circa 240 e 255 byte si apre ma non si salva, sposta o cestina (`storage/fs_storage.rs` 87, `temp_name`)
- medio · Con un `.gitignore` non UTF-8 il vault non si apre (`vault.rs` 53-80)
- medio · `![[Nota#^id]]` verso una voce d'elenco o un paragrafo in citazione non trova niente (`workspace.rs` 1170)
- medio · Un vault alla radice di un'unità, o con la cartella madre non scrivibile, non si apre: il lucchetto di scrittura sta nella madre (`fub-host/src/automation.rs` 42-55, `session/opening.rs` 211)
- lieve · Rinominare o spostare una nota: in un link a riferimento (`[testo][r]`) la definizione dentro una citazione con la destinazione sulla riga dopo resta com'è, con un avviso (`fub-format-markdown/src/rewrite.rs`)
- medio · Rinominare una nota citata da una nota illeggibile fallisce tutta, senza dire quale (`workspace/rename_plans.rs` 610-629)
- medio · Due vault: alcune preferenze di lavagne, disegni, Basi, PDF e barre si scrivono senza nominare il vault, e cambiandolo in quel momento finiscono nell'altro (`setViewState` in `editors/{canvas,spatial,base,pdf}`, `ui/{views,desk-board}.ts`, `kit/floating-bar/store.ts`); l'host finto dei banchi ignora il vault e non se ne accorge (`host/fake.ts`); una penna salvata in un disegno aperto non arriva all'altro, che può coprirla
- lieve · Nucleo: registro: «conserva N giorni» si ferma a una riga rotta e si svuota se l'ultima operazione passa 10.000 righe (`journal.rs` 641-683); nome di recupero di una bozza con un punto nella cartella (`drafts.rs` 676)
- lieve · Nucleo: un file sparito durante l'elenco ferma la scansione (`fs_trait.rs` 256-319); un ripristino interrotto di `a-b` blocca `a` (`snapshot/recovery.rs` 98-146); registro tecnico muto dopo un errore di rotazione (`log.rs` 538-546); testo «drafts» (`maintenance.rs` 285); ora del cestino (`os_trash.rs` 112)
- lieve · Nucleo: «Svuota il cestino» lascia le voci senza scheda di Fub e le conta (`vault.rs` 1954-2091); un file sparito fa fallire l'elenco del cestino (`vault.rs` 1737); `timers.json` rovinato ferma i lavori in background (`housekeeping.rs` 156, `runner/shared.rs` 710); regole di `.gitignore` ferme all'apertura (`vault.rs` 870); rinomina di sole maiuscole insieme a un salvataggio su macOS/Windows (`storage/rooted.rs` 736-749)
- lieve · Nucleo: file illeggibile cancellato da fuori resta nell'albero (`removal.rs` 432); avviso ai componenti col workspace in esclusiva quando la scansione fallisce (`sync.rs` 1068); rinomina rifiutata se è cambiata la sola data (`rename.rs` 173); nome da normalizzare prima del controllo (`writes.rs` 615); allegato ripristinato annunciato come nota (`restore.rs` 424); estensione con `Inbox\nota.md` rifiutata (`automation.rs` 1441)
- lieve · Banco: la prova che la resa di un diagramma resta ferma misura prima che il disegno sia pronto, e può dare un rosso falso ([#987](https://github.com/Fubeo/Fub/issues/987), `bench/cursore-fermo-casi.mjs`)
- lieve · Lavagna: un SVG modificato mentre la scheda è viva lascia in memoria una copia a ogni salvataggio, finché la scheda non si chiude (`cards/kinds/image.ts`, `showVector`)
- lieve · Lavagna: se la lettura di un disegno in una scheda fallisce, Invio apre una scrittura che aspetta senza fine (`cards/kinds/drawing.ts`, `edit`)
- lieve · Proprietà: rinominandone una con un nome già usato, l'errore è fisso in inglese (`properties/commands.rs`)
- medio · Anteprime dei file Craft: annullata in coda e richiesta entro un minuto, la scheda aspetta un esito che non arriva (`craft_render.rs` 98-126); se il programma manca o supera 20 secondi non si riprova finché il file non cambia o Fub non riparte (`craft/render.rs` 470-486)
- lieve · Nucleo: un'esportazione in cartella interrotta di colpo lascia una cartella incompleta che sembra buona (`export_folder.rs` 143-187); un componente spento dalla riga di comando lascia vivi i disegni aperti, e più componenti cambiati insieme restano a metà se uno fallisce (`componenti.rs` 737-757)
- medio · Pubblicazione: immagini e fogli di stile di un vault vero non si pubblicano mai («publish asset missing from vault», `publish/site.rs` 964, 1044-1051); da chiudere insieme al togliere luogo e apparecchio dalle foto
- medio · Pubblicazione: un link a una sezione della stessa nota, un percorso con `%20` o che comincia con `/` fermano tutto il sito, e il messaggio, in inglese, non nomina la nota (`publish/projection.rs` 424-434, `publish/site.rs` 1002-1087, 1165); lo ferma anche il nome di un documento non pubblicato scritto nel testo
- medio · Importazione da Obsidian: i «File esclusi» diventano cartelle fuori dal vault, le note spariscono da elenco e ricerca (i file restano), e l'elenco sostituisce quello di Fub (`obsidian_import.rs` 541-567)
- medio · Pubblicazione: se la rete cade subito dopo l'invio il pannello dice «non online» e non offre il ritiro (`publish/commands.rs` 1021, 1044, 1069); togliere l'ultima nota dal sito è rifiutato senza dire che va ritirato (982-987)
- lieve · Pubblicazione: le attività perdono la casella (`publish/projection.rs` 213-217); «Prova v…» mostra sempre 1 (`publish/views.rs` 592); ogni ridisegno del pannello rilegge tutta la prova (303-314)
- lieve · Due Fub aperti sullo stesso vault: lo stato di vista si legge dalla memoria (`viewstate.rs`), e un segnalibro aggiunto in uno può coprire quello dell'altro
- lieve · Annullare una tabella diventata foglio mentre il foglio è cambiato mostra la sigla `host.vault.moved` (`jobs/porte_vault.rs` 254-259); i pesi della ricerca restano fermi fino alla riapertura se mancavano le impronte (`mount.rs` 812-827)
- lieve · Importazione da Obsidian: un file di `.obsidian` illeggibile ferma tutto; valori di tipo sbagliato sovrascrivono quelli di Fub senza dirlo (`obsidian_import.rs` 436-474, 700-721); scheda di un collegamento: tempo quadratico su una pagina ostile (`link_card.rs` 451-475)
- medio · Dopo uno snapshot del vault, o un suo ripristino, la finestra non viene avvisata che il vault è di nuovo aperto, e quel vault diventa il corrente anche se non lo era: con due vault aperti un comando che non nomina il vault va in quello sbagliato
- medio · Una sveglia di un componente aggiunto che doveva suonare a Fub chiuso si recupera solo se altro sveglia il giro dei lavori; chiudendo prima il vault è persa
- medio · Disco pieno o vault in sola lettura quando una sveglia avanza: tutti i lavori di sfondo si fermano fino alla riapertura del vault
- lieve · Un allegato depositato senza nominare il vault, mentre cambia quello corrente, può ricevere «c'è già» guardando l'altro vault
- lieve · Aprire un allegato da un disco lento mentre si apre o si chiude un altro vault può bloccare i comandi di tutti
- lieve · Chiudere l'app durante uno snapshot non chiude in ordine nessun vault aperto
- lieve · Una sveglia di un componente suona tardi se il computer è stato sospeso prima della sua ora, e un intervallo enorme può fermare il thread dei lavori
- medio · Impostazioni: se il file delle impostazioni del computer si guasta, Fub non lo ripristina da una copia, e da sano lo segnala come scritto da una versione più nuova (`support.rs` legge fino alla versione 1, il file si scrive nella 2).
- lieve · Editor delle note, blocchi: una recinzione di codice non chiusa spostata in su prende ciò che segue; il collegamento di una voce che finisce con del codice va sulla riga di chiusura; un `^id` da solo messo in una colonna perde il collegamento; `^id` su un titolo sottolineato o dopo i `#` di chiusura (`spans.rs`); manca l'indirizzo di una voce annidata; immagine o link inseriti dentro un wikilink; formula incollata con più cursori
- medio · Note con a capo misti (CRLF e LF nello stesso file): l'editor manda ai comandi le posizioni contate sul testo con i soli LF, più corte di un byte per ogni CRLF che precede (`selections`, `renderedOffset` e `lineSeparator` in `editors/text/engine.ts`). Dal cursore un comando («Sposta in…», «Sincronizza», «Porta su una lavagna») può prendere il blocco sbagliato; con del testo scelto dopo il primo CRLF si rifiuta e dice a torto che la nota è cambiata. Le posizioni vanno convertite in un punto solo del client
- medio · Un capoverso rientrato con un tab dentro una voce d'elenco ha nel modello Markdown uno span che finisce troppo presto (`\tcodice`: 10..13 invece di 10..16), e così la voce (`fub-format-markdown`). I comandi dal cursore arrivano a fine riga; gli altri che usano quegli span non sono stati guardati
- lieve · «Sposta in…»: un codice rientrato messo in fondo a una nota che finisce con un elenco si legge come parte dell'ultima voce, e di solito come testo. Il testo arriva intero (`commands/move_block.rs`)
- medio · Registratore: chiudere il vault mentre si registra perde l'ultimo secondo, e la protezione della registrazione in corso non arriva a un'altra finestra dell'app (`editors/media/recorder-store.ts`)
- medio · Basi: una data con l'ora scritta senza specie dichiarata (`quando: 2026-08-10T10:30`) perde l'ora quando la scheda si trascina su un altro giorno; in una corsia di date o di collegamenti il valore scritto dal trascinamento è testo, o il collegamento senza il suo nome scelto (`editors/base/`)
- lieve · Basi: una scheda lasciata in una corsia vuota aggiunta a mano con una virgola nel nome («a, c») prende un valore solo; un numero scritto in una cella vuota di una colonna numerica non dichiarata resta testo; dopo un trascinamento fallito il calendario può cambiare mese
- lieve · PDF: riscegliere lo strumento di serie prima che arrivi quello salvato non vale; i nomi in `floating-bar-pdf.ts` sono scritti in italiano nel codice e gli stati del registratore in inglese; un file scritto a metà da un altro programma mentre la prima lettura è in corso (`editors/pdf/surface.ts`) è da provare
- lieve · Disegno, gruppo ritagliato: con l'opacità data a un gruppo che tiene un simbolo, il simbolo perde l'id e un connettore da fuori si stacca. Ritoccato con un altro programma si apre come grafica semplice, e alla prima modifica i suoi pezzi prendono id nuovi
- lieve · Disegno, gruppo ritagliato che si riscrive: un pezzo con cose che Fub non legge (`data-*`, una classe, un commento, un `<tspan>` con un id) le perde, con id e titolo; i pezzi senza riempimento né traccia e i gruppi vuoti spariscono; i pezzi nascosti finiscono nel file dopo quelli ritagliati
- lieve · Disegno, copie: la copia collegata di un pezzo con un effetto si vede senza; un connettore copiato coi suoi due oggetti punta ancora all'originale se un id ha uno spazio (`Pezzo copy`), e perde l'inizio se parte da una forma che ritaglia; le etichette non seguono la copia; duplicare un testo semplice si rifiuta

## Più avanti

- Telemetria: ogni dato porta le condizioni in cui è nato (agenti attivi davvero, chi lo ha prodotto, tipo e grandezza del lavoro, carico delle macchine) e i confronti si fanno solo fra dati simili, altrimenti «non confrontabile».
- Cattura veloce: una cattura in aggiunta che fallisce lascia le proprietà della nota già cambiate.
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
- Rifare quasi da capo la sincronizzazione fra computer, scelta del manutentore del 23 dicembre: fino ad allora il codice che c'è non si rilegge e non si snellisce. Da coprire con prove prima di scriverla: cancellazioni e rinomine fatte su due computer insieme, coda rovinata, file grandi; comprende [#9](https://github.com/Fubeo/Fub/issues/9), tenuta nel tempo e riconciliazione
- [#90](https://github.com/Fubeo/Fub/issues/90) Portare il prodotto su mobile
- [#93](https://github.com/Fubeo/Fub/issues/93) Pubblicazione e siti condivisi
- Le vecchie foto di confronto pesano 2,3 GB dei 2,5 della storia del progetto (misurato il 23 dicembre). Prima le foto nuove vanno tenute fuori dalla storia del codice; poi le vecchie si tolgono una volta sola, a rami chiusi e con una copia di sicurezza: riscrive `main`, quindi l'ultimo passo lo fa il manutentore
