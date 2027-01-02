# Importare ed esportare

> **Per chi:** chi porta note in Fub da un altro programma, o le porta fuori.
> **Risultato:** sapere da dove si importa e si esporta, che cosa si vede prima
> di scrivere e come si torna indietro.

## Importare note

«Importa note…» sta nel menu del vault, nel menu di una cartella
dell'explorer (**Importa ▸ Note da un'altra app…**) e nella palette, dove il comando `import.prepare` apre la
stessa finestra. L'import ha tre tappe, e solo la seconda scrive nel vault.

1. **Anteprima.** Si sceglie un file, la cartella del vault dove atterra e che
   cosa fare se una nota c'è già: lasciarla com'è (di serie), entrare accanto
   con un nome libero, o sostituirla. La finestra deposita la sorgente nello
   spazio privato del plugin degli import e mostra il piano: quante note
   entrerebbero, dove, quali restano com'erano e ciò che non passa (una
   relazione che resta testo, un allegato che non c'è). Nel vault non cambia
   niente.
2. **Import.** «Importa N note» esegue il piano. Prima di scrivere il comando
   ricontrolla che la sorgente depositata sia quella dell'anteprima e che i file
   di destinazione non siano cambiati intanto. Se la scrittura si ferma a metà
   (il disco pieno, una nota apparsa col nome del piano), l'import torna
   indietro da solo e toglie anche una nota entrata con un nome che il piano
   non aveva; una nota che qualcuno ha creato dopo l'anteprima non si
   sostituisce mai.
3. **Annullamento.** Dopo l'import la finestra offre «Annulla l'import», che
   rimette i file come erano. Se un file importato è stato modificato dopo, il
   rollback non lo tocca e lo dice.

Chiudere la finestra dopo l'anteprima toglie la sorgente depositata
(`import.cancel`).

Il file si può anche **trascinare nella finestra**, finché si sceglie la
sorgente: la finestra si accende col filo d'accento degli altri punti di
rilascio. Una cartella, o più cose trascinate insieme, diventano un archivio
ZIP senza compressione col nome della cartella (`ui/folder-zip.ts`), senza i
file nascosti e senza `__MACOSX`; poi l'import procede come per uno ZIP, in
parti se serve. Una cartella senza file da importare lo dice nella finestra.
Un file che la webview non riesce a leggere ferma il rilascio prima
dell'archivio: la finestra dice il suo nome (i primi tre, gli altri contati) e
non importa niente, invece di far entrare la cartella con un buco.

Dalla palette, i comandi d'import (`import.commit`, `import.cancel`,
`import.rollback`, `import.status`, `import.sample`, `import.abandon`) hanno
titolo, descrizione e campi nella lingua dell'interfaccia (catalogo
`crates/fub-importers/src/command_strings.rs`). L'importazione su cui agire si
**sceglie da un elenco**, non si scrive l'id: l'host riempie il campo `job` con
le importazioni che quel comando accetta, ognuna col nome della sorgente, lo
stato e la data («Diario.enex — in anteprima, 2026-11-29 10:14»). Completare
offre solo quelle in anteprima, scartare anche quelle che non ci sono arrivate, annullare solo quelle importate o
interrotte. Il valore resta l'id del job; una shell che non conosce la scelta da
elenco mostra il campo di testo di prima.

Anche risposte ed errori dei comandi sono frasi del catalogo, mai JSON:
`import.status` riporta sorgente, stato, note e problemi (ogni avviso una volta);
`import.sample` indica conteggio e prime note. I dati interi viaggiano negli
effetti `custom` (`fub.import.status` e `fub.import.sample`). I comandi che
scrivono o scartano mostrano prima un **piano** e partono con «Applica», con
avviso di avvio nel centro attività. Gli errori utente (anteprima assente,
sorgente o nota modificata, import già completato) dicono causa e rimedio,
compreso il blocco del rollback automatico su una nota modificata; restano
tecnici solo i guasti d'integrità (registro illeggibile o tetto superato). Il
banco usa le stesse frasi (`?importazioni=1`, `apps/client/src/host/fake-import.ts`
con `import-commands.generated.json`); lo stesso vale per `import.normalize`,
`import.convert_legacy` e `import.dedupe` (piano, esito e falliti; le prime due
anche «Annulla», mentre `import.dedupe` elenca le ripetizioni e non cambia niente).

`import.normalize` toglie gli spazi in coda e uniforma la fine delle righe
dove il parser del formato legge testo: ciò che la nota dice resta uguale.
Restano byte per byte gli a capo voluti (due o più spazi in fondo alla riga),
codice, HTML, formule, commenti e definizioni di riferimento, il testo del
frontmatter (tranne la fine delle righe) e un paragrafo in cui un codice o un
tag va a capo. Nel dubbio si lascia tutto com'è: le righe vuote dentro elenchi e
citazioni tengono i loro spazi, le righe subito dopo un blocco di codice la loro
fine, e non si toccano le note con dei ritorni a capo `\r` da soli o con un
paragrafo rientrato sotto una nota a piè di pagina.

`import.convert_legacy` mette un segno (`[bear-link]`, `[craft-link]`) accanto ai
link `bear://` e `craftdocs://`, che nel vault non portano a niente: l'indirizzo
resta nel link, il link resta valido, e un secondo giro non aggiunge un altro
segno. Non tocca codice, blocchi e commenti HTML (un link `<a href>` nel testo sì), frontmatter e definizioni di riferimento, e
nemmeno i titoli, perché altre note li citano col loro testo. Dove il link non si
riconosce per intero, per esempio dopo una tabulazione in una cella di tabella, o
dove una quadra è rimasta aperta, il segno manca e la nota resta com'è.

I due comandi chiedono al parser che cosa c'è nella nota: se la nota non si può
leggere, o cambia nel frattempo, resta com'era e compare fra i falliti.

Ogni tappa della finestra è un lavoro del centro attività col nome della
sorgente; dalla palette il lavoro si chiama «Importazione o esportazione». Gli errori
degli importer e gli avvisi del rapporto arrivano nella lingua dell'interfaccia
come chiavi con argomenti e ripiego inglese (`TransferNote::text` e `message`).
Lo stesso vale per gli avvisi degli export di note, fogli, disegni e annotazioni
dei PDF, che si leggono nel centro attività; quelli dei documenti Word e ODT
restano in inglese. Un file che non si importa dice il suo nome, il motivo e che
cosa fare, con la stessa frase nell'errore del lavoro, nel rapporto e accanto
alla voce rimasta fuori; ogni voce rimasta fuori da un archivio ha il suo avviso.
Restano com'erano i dettagli che vengono da fuori (un guasto del disco, la
risposta di un servizio) e gli errori di chi chiama i comandi con una richiesta
scritta male. Le frasi stanno accanto a chi le dice
(`crates/fub-importers/src/notes.rs`, `source_errors.rs` e i singoli importer,
`crates/fub-format-markdown`, `crates/fub-format-xlsx/src/export/phrases.rs`,
`crates/fub-features/src/draw/phrases.rs`), e il client le compone con
`apps/client/src/ui/transfer-notes.generated.json` (ripiego inglese se una
chiave manca).

### Archivi grandi

Un import prende al più 64 MiB e 10 000 voci per volta. Un archivio ZIP più
grande, come un export di Notion con le immagini o un vault con le foto, entra
**in parti**. La finestra legge la directory dell'archivio senza caricarlo
tutto, lo divide in parti da al più 48 MiB, 5 000 voci e 192 MiB decompressi, e
riscrive ogni parte come un archivio piccolo con le voci copiate così come
sono. Ogni parte è un import con la sua anteprima e la sua ricevuta:

- il piano le mostra insieme, con le perdite di tutte;
- «Importa» le esegue in ordine; se una parte fallisce, le seguenti restano in
  attesa e «Importa» riprende da lì;
- «Annulla l'import» toglie le parti entrate, dall'ultima alla prima.

L'importer degli archivi tratta ogni voce da sola, e il nome nel vault viene
dal suo path: dividere non cambia ciò che entra. L'eccezione è l'export di
[Notion](notion-import.md), che si legge per intero. Due voci che diventano lo
stesso nome in parti diverse seguono la scelta sui conflitti, come una nota
che c'è già. Una voce più grande di una parte (oltre 32 MiB decompressa) non
entra e compare fra le perdite del piano. Un file che non è uno ZIP oltre i
64 MiB non parte.

Una voce rovinata di un archivio compare fra le perdite e le altre entrano. Il
limite dei byte decompressi di un archivio (256 MiB) conta tutto ciò che si è
decompresso, voci rovinate comprese.

Un XML generico diventa una nota con una riga per testo, preceduta dal suo
percorso. L'elenco arriva a 32 MiB, contati sulle righe intere; oltre, il resto
non entra e il rapporto lo dice.

Ciò che segue vale anche per un file dentro un archivio.

Un OPML (un `.opml`, o un `.xml` che comincia con `<opml>`) diventa una nota
con un titolo per voce. Sotto il titolo stanno la nota della voce (`_note`) e
gli altri suoi dati, uno per riga; un indirizzo diventa il collegamento del
titolo. Il titolo e le date dell'intestazione vanno nelle proprietà, e il
rapporto nomina i dati dell'intestazione che restano fuori.

Una nota di Tomboy tiene gli elenchi dentro gli elenchi, i collegamenti al web
e la data dell'ultima modifica. Un segno scritto a mano nel testo (`*`, `[x]`,
`# `) resta un segno e non diventa formato. Il testo a larghezza fissa diventa
codice, in un blocco quando prende più righe. La prima riga che ripete il titolo
non si riscrive: il titolo sta nelle proprietà e nel nome del file, anche quando
ha una barra (`Uno/Due` diventa `Uno-Due`, e i collegamenti lo trovano). Gli stili
che il Markdown non ha, come la grandezza del testo, restano testo e il rapporto
li nomina.

Da un file `.enex` di Evernote ogni nota tiene date, autore, indirizzo della
pagina ed etichette. Un allegato sta dove il testo lo mostra: un'immagine si
vede, un altro file è un link col suo nome; in fondo alla nota resta solo quello
che il testo non cita. Le attività diventano caselle, con la scadenza, al posto
del loro gruppo; i blocchi di codice restano codice. Un testo cifrato entra
cifrato, e il rapporto lo dice.

Da Google Keep conviene importare lo zip intero di Google Takeout: le immagini
entrano nella nota che le ha. Ogni nota vi sta due volte, in JSON e in HTML, e
Fub ne fa una sola dal JSON, con date, etichette, elenchi e link; l'indice
dell'archivio resta fuori. Il testo di
Keep non ha formato, quindi i suoi segni restano segni. Una nota senza titolo
prende il nome dalle sue prime parole, o dal giorno in cui è nata.

Da un JSON di Roam o di Logseq ogni pagina è una nota, coi blocchi come elenco:
un blocco di più righe resta una voce sola e il codice resta codice. Un
riferimento a un blocco dello stesso file diventa un link a quel blocco con le
sue prime parole; gli altri restano come sono scritti, e il rapporto lo dice.
Compiti, scadenze e ricorrenze diventano quelli di Fub; un compito annullato di
Logseq resta barrato. Una funzione senza equivalente, come una ricerca, resta
scritta come codice. Se un titolo ha segni che il nome di un file o un link non
può avere, la nota ha un alias che la fa trovare. Il JSON di Logseq non contiene
gli allegati: la cartella `assets` va copiata accanto alle note.

Le etichette di Evernote, Keep, Bear e Tomboy diventano tag. Un tag non ha
spazi: «Lista spesa» diventa `Lista-spesa`, e il rapporto lo dice.

In un TextBundle un allegato che prende un nome nuovo, perché il suo c'è già nel
vault, porta con sé i collegamenti della nota, anche scritti con gli spazi
codificati o con un titolo.

La copia di sicurezza di Bear (`.bear2bk`, o il suo ZIP) dà una nota per nota,
col nome che ha in Bear, le date e i segni «in evidenza», «archiviata» e
«cestinata» nelle proprietà. I suoi allegati vanno in `assets/<nota>/`. Il
sottolineato, i tag con gli spazi, la larghezza delle immagini e i collegamenti ad
altre note, anche a un capitolo, diventano quelli di Fub; un collegamento a una
nota che non è nel file apre ancora Bear, e il rapporto lo dice. Lo stesso vale
per un TextBundle o un TextPack con più note. Un allegato che non può entrare è
nominato nel rapporto e la nota entra lo stesso.

I nomi delle voci di uno ZIP si leggono dal campo Unicode della voce, quando c'è
ed è di quel nome; altrimenti come UTF-8 e, se non lo sono, con la pagina codici
850 di Windows, così «Attività» resta «Attività».

Il testo di un file (note, CSV, HTML, XML, JSON) si legge come UTF-8; se non lo
è, con la codifica che il file dichiara (il segno iniziale di UTF-16, il
`charset` di una pagina, l'intestazione XML). Se non ne dichiara nessuna, come il
«CSV» semplice di Excel, si legge come Windows-1252, e l'anteprima avvisa di
controllare gli accenti. Un file che non è testo si rifiuta.

Una pagina web salvata diventa una nota; il titolo della sua linguetta
(`<title>`) è la proprietà `title`, non una riga di testo.

### Da Notion e da Airtable

Lo ZIP dell'export di Notion si riconosce da solo e diventa un vault ordinato;
Notion e Airtable si leggono anche dal loro collegamento, con un token. Che cosa
diventano pagine, database, date e proprietà:
[Importare da Notion e da Airtable](notion-import.md).

### Le colonne di un CSV

Il separatore (virgola, punto e virgola, tabulazione o `|`) si riconosce da
solo, senza farsi ingannare da quelli dentro le virgolette; se la prima riga è
il `sep=;` di Excel, vale quello.

In ogni CSV, anche fuori da Notion, una colonna con spazi o accenti nel nome
(«Stato di lettura», «Città») è una proprietà come le altre; solo le celle
lunghe o su più righe vanno nel corpo. Il nome resta intero e si rilegge
uguale; prende le virgolette solo quando YAML le chiede (`"Note: varie"`).
Una colonna in cui ogni valore non vuoto è un numero scritto col punto
diventa numeri (`Anno: 2021`), così la Base la filtra con «è più di»; le
celle vuote restano vuote. Basta un valore che non lo è (`n/d`, `1,500`) o
uno con uno zero in testa (`007`, il CAP `00184`) e la colonna resta testo,
intera, perché un codice non perda i suoi zeri. Una barra nel titolo di una riga
cambia solo il nome del file (`Fattura 2026-031.md`); il titolo resta intero.

Un trascinamento di file dal sistema nell'explorer non è un import: copia i
file così come sono (vedi [Explorer e cartelle](explorer-and-folders.md)).

## Le impostazioni di Obsidian

Un vault che viene da Obsidian ha `.obsidian/` nella radice. Fub la ignora come
parte del vault, ma «Importa le impostazioni di Obsidian» (il comando
dell'host `settings.import_obsidian`, dalla palette) ne legge i file e
scrive le scelte che Fub sa esprimere:

- da `app.json`: cartella degli allegati (anche `./` e `./sotto`), posizione
  delle note nuove (radice, accanto alla nota aperta, una cartella), stile e
  formato dei link, conferma e cestino, e gli interruttori
  dell'editor (modalità, rientro, numeri di riga, ortografia, Vim, parentesi,
  elenchi, guide di rientro, HTML incollato, destra a sinistra, piegatura,
  proprietà, interruzioni di riga rigorose);
- da `appearance.json`: la luce e la misura del testo;
- da `daily-notes.json`: cartella, formato e modello della giornaliera;
- da `templates.json` (il plugin «Template»): la cartella dei modelli
  (`template.folder`); i formati di data e ora di Moment tornano per nome, e
  una cartella vuota lascia quella di Fub;
- da `hotkeys.json`: le scorciatoie dei comandi che hanno un gemello in Fub
  (palette, schede, riquadri, barre laterali, piegatura, zoom, formattazione),
  una per comando;
- da `bookmarks.json`: i segnalibri;
- da `snippets/*.css`: i frammenti CSS, accesi come lo erano;
- da `workspaces.json`: gli spazi di lavoro, come workspace di Fub.

Ogni impostazione va al suo livello, del vault o della macchina, con la stessa
porta del pannello. Una chiave che Fub non sa dire (la larghezza leggibile, un
tema di Obsidian, la radice come cartella degli allegati) torna nell'esito per
nome, e così i «File esclusi»: in Obsidian quelle note restano nel vault, in
fondo a ricerca e suggerimenti, mentre le cartelle escluse di Fub ne escono.
Tornano per nome anche un valore di un tipo diverso da quello che scrive
Obsidian (la scelta di Fub resta com'era), una chiave di una feature spenta e
una scorciatoia che Fub non sa prendere: di un comando senza
gemello, con Ctrl distinto da Cmd, la seconda di un comando. I file di
Obsidian si leggono soltanto, dentro la radice: un collegamento che porta fuori
dal vault non si segue. Un file guasto si
nomina e gli altri si importano; se non c'è altro, l'esito è il suo errore.

I segnalibri sono della shell, non impostazioni: l'host li consegna nell'esito
così come Obsidian li scrive, e la shell li porta nei suoi
(`state/obsidian-bookmarks.ts`). Note, heading, blocchi, cartelle, ricerche,
pagine web e gruppi hanno la loro gemella; un gruppo dentro un gruppo diventa
un gruppo suo, perché i gruppi di Fub non si annidano. Il grafo di Obsidian e
una specie che Fub non conosce si nominano nell'avviso. Una voce che c'è già
non si raddoppia, e un gruppo con lo stesso nome si riusa.

I frammenti CSS passano dallo stesso vaglio di un frammento scritto a mano
(`theme/snippets.ts`): uno che regge entra come `obsidian-<nome>` e si accende
se era acceso in Obsidian; uno che nomina agganci che Fub non ha (quasi
sempre, perché Obsidian ha le sue classi) entra spento, si nomina, e lo si
corregge dalle impostazioni. Un id che c'è già non si riscrive; oltre i
trentadue frammenti il resto si nomina.

Di uno spazio di lavoro si porta l'area principale
(`state/obsidian-workspaces.ts`): divisioni, gruppi di schede, le schede che
aprono un file, quella davanti e le appuntate. Le barre laterali di Obsidian
hanno pannelli che non sono quelli di Fub e restano fuori; una scheda che non
apre un file (il grafo, una ricerca) si nomina per tipo. Uno spazio col nome di
un workspace che c'è già non si raddoppia, e che i file esistano lo verifica
l'apertura del workspace, come per ogni altro.

## Esportare una cartella o il vault

«Esporta il vault…» nel menu File ed «Esporta la cartella…» nel menu di una
cartella aprono la finestra del comando dell'host `vault.export`. Si sceglie
il formato fra quelli che i provider registrano, la cartella del vault (vuoto
vuol dire tutto il vault), le opzioni del formato e una cartella di
destinazione **nuova**, fuori dal vault, col dialogo di sistema.

- Gli artefatti si scrivono direttamente nella cartella scelta, senza il tetto
  di memoria dell'export di una nota sola. Un formato che produce un file solo
  (il documento unico Markdown) lo mette dentro quella cartella.
- Una cartella che esiste già non si sovrascrive mai, e una destinazione dentro
  il vault si rifiuta.
- Si scrive in `<nome>.part`, accanto, che prende il nome scelto solo a export
  finito. Se Fub si ferma di colpo resta quella cartella, riconoscibile come
  incompleta: si può cancellare, e non impedisce di rifare l'export.
- La cartella scelta si apre una volta e ogni file si crea, si rinomina e si
  toglie attraverso le sue sottocartelle aperte (`fub_kernel::transfer::DirectorySink`):
  un collegamento che porta fuori dalla cartella scelta si rifiuta, anche se
  compare a export in corso al posto di una sottocartella. Su Windows
  cap-std ricostruisce il percorso dall'handle per rinominare e togliere: lì
  resta una finestra stretta fino all'operazione.
- Una cartella del vault che non c'è, o che non contiene niente che il formato
  sappia scrivere, è un errore e non un export vuoto riuscito, anche per il
  documento unico Markdown. Se l'export
  fallisce a metà, la cartella creata per lui si toglie.
- Prima di partire si salvano i documenti in coda: l'host esporta ciò che è sul
  disco.
- **CSV, una riga per nota** (`importers.csv`): in UTF-8 con il segno iniziale,
  così Excel legge gli accenti. Le colonne sono `doc`, `body`,
  una per proprietà e `source_json` col sorgente intero. Le proprietà sono
  quelle che legge il formato della nota, con lo stesso parser YAML: una
  chiave con spazi o accenti («Stato di lettura», «Città») o tra virgolette è
  una colonna come le altre, e un valore tra virgolette esce senza. Il corpo
  comincia dal primo blocco dopo il frontmatter. Una lista, una mappa o un
  testo su più righe non sta in una cella: l'avviso lo nomina e resta in
  `source_json`. Un frontmatter che il formato non sa leggere resta nel corpo,
  intero. Una cella che comincia con `=`, `+`, `-` o `@` prende un apostrofo
  davanti, così un foglio di calcolo non la esegue. «Con il testo originale di
  ogni nota», spenta, toglie `source_json` e il rapporto dice cosa manca.

L'esito resta nella finestra: quanti file, dove, e gli avvisi dell'exporter uno
per riga. L'export di una nota sola dal suo riquadro arriva invece al centro
attività (vedi sotto).

## Esportare una nota

Il menu ⋯ del riquadro di una nota ha «Esporta in PDF…» e «Esporta…», che
chiede il formato fra gli altri (l'HTML, con o senza commenti). «Esporta…» della palette
chiede il formato fra gli stessi del menu, PDF compreso: anche con un formato
solo si sceglie, e la scelta parte dall'ultimo formato usato in questa
sessione (la prima volta dal PDF). Il PDF apre lo spazio «Esporta in PDF»
(vedi [Esportare in PDF](pdf-export.md)); una superficie con la sua finestra
«Esporta» (un disegno) apre quella, senza un'altra scelta prima. «Esporta in
PDF…» della palette resta diretto. Per gli altri formati prima si salva la
coda della nota; poi il core esegue l'export sul documento salvato e il file
arriva al centro attività, da cui lo si salva dove si vuole. Il centro tiene
le ultime due esportazioni: alla terza va via prima quella già salvata, e se
un file non era stato salvato un avviso dice quale.

- **HTML** (`importers.html`): un file per nota, che si apre da solo in un
  browser. Il corpo è la resa di stampa della nota. Le immagini del vault
  entrano nel file come `data:` URI (fino a 16 MiB l'una, 64 MiB per file; da
  «Esporta…», che consegna al centro attività, il file intero sta in 32 MiB e
  l'immagine che non vi entra resta il suo nome), e
  le note incorporate entrano con la loro resa, fino a quattro livelli e senza
  giri. Il file porta una Content-Security-Policy che non esegue script e non
  carica niente da fuori. I messaggi dei commenti
  (`{==passo==}{>>messaggio<<}`) non entrano; con «HTML con i commenti», o
  l'opzione «Con i commenti» di «Esporta il vault…» (`{"comments": true}`),
  ogni discussione diventa un rimando numerato dopo il passo e una nota in
  fondo alla pagina, anche nelle note incorporate intere. Di un brano
  incorporato i commenti non entrano, e il rapporto lo dice. Un link a un
  titolo o a un blocco della nota porta lì, uno a una nota esportata insieme
  porta al suo file, ogni altro link interno resta testo; un richiamo e la
  sua nota a piè di pagina portano l'uno all'altra. Riquadri, colonne,
  evidenziati e la misura delle immagini si vedono come nella nota, e la
  stampa apre i ripiegabili.
- **PDF**: «PDF…» apre lo spazio [«Esporta in PDF»](pdf-export.md), con le
  pagine vere, diagrammi, formule e immagini. Il vecchio PDF di solo testo
  non c'è più: i suoi id (`importers.pdf.single`, `importers.pdf`) restano
  sinonimi di `pdf.export_note` per chi li chiama con `export.run`, e non
  sono più fra i formati di «Esporta il vault…» (più note in un PDF: tasto
  destro su una cartella).

Ciò che non entra lo dice il rapporto, con la nota a cui si riferisce: una
parte che solo Fub disegna (un diagramma, una query, una vista), che
nell'HTML resta un riquadro col suo nome; un'immagine remota, che resta un
collegamento; le formule, che restano scritte in LaTeX; un riferimento che
non si risolve, un'immagine oltre il tetto,
una nota incorporata troppo in profondità o in un giro.

## Stampare una cartella di Excel

Una cartella di Excel si stampa in PDF dal menu del riquadro («PDF
stampato»), dal menu «Comandi» della barra dei fogli (Layout di pagina →
Stampa) o con il
comando `xlsx.export-pdf` della palette, che sceglie anche fra tutti i fogli
visibili e il foglio attivo del file. Come per una nota, prima si salva, e il
PDF arriva al centro attività: è la cartella salvata, impaginata con le
impostazioni di pagina di ogni foglio (carta, orientamento, margini,
proporzioni, area di stampa, titoli, intestazione e piè di pagina). Se le aree
di stampa sono più d'una, ognuna comincia da una pagina nuova; in «Imposta
pagina» si scrivono separate da una virgola (`A1:B5,D1:E5`).

Una formula che il file ha salvato senza valore (lo fa più di un programma)
si stampa con il valore che le dà il motore di ricalcolo di Fub, nel formato
della cella, come quando la cartella si apre nella griglia; il file non
cambia. Il rapporto conta queste formule, e a parte quelle che il motore non
sa calcolare, che si stampano vuote, raggruppate per motivo: una funzione o un
nome che Fub non conosce, un'altra cartella o un foglio che non c'è, un
riferimento circolare, una formula matrice, una formula che ne legge una non
calcolata, il calcolo manuale della cartella, o troppe formule da calcolare
(lo stesso tetto della griglia).

Il rapporto conta anche ciò che la stampa non porta: i fogli nascosti e i
fogli senza niente da stampare; una nota ricorda che il PDF stampa i valori:
formule, convalide, filtri e collegamenti fra fogli restano nella cartella, e
i caratteri diventano quelli standard del PDF. L'anteprima di stampa della barra mostra
invece la cartella com'è nella sessione, anche prima del salvataggio.

Nella palette, **Anteprima…** di `xlsx.export-pdf` stampa il PDF in memoria e
mostra lo stesso elenco, senza accodare niente. La cartella si sceglie
dall'elenco del campo o si scrive per nome, con la regola di «Esporta una
copia» dei [documenti di videoscrittura](word-documents.md#esportare-una-copia).

## Il formato Markdown

Il provider Markdown offre due destinazioni: `markdown.files`, un file per
nota al suo path, e `markdown.single`, la selezione concatenata in un documento.
L'opzione `frontmatter` (predefinita `true`) tiene o toglie i metadati.

- Nella cartella esportata gli allegati viaggiano con le note, al loro path,
  così i link relativi puntano ancora al file. Una cartella o il vault intero
  portano ogni file che contengono; delle note scelte una per una, o da una
  query, si portano gli allegati che citano. Con `attachments: false` restano
  fuori, e il rapporto ne nomina ciascuno.
- Un documento che non è Markdown (canvas, base, foglio) si copia nella
  cartella byte per byte. Nel documento unico resta fuori, invece di diventare
  JSON o YAML fra le note.
- Il documento unico non può contenere allegati: ogni allegato citato è un
  avviso nel rapporto, col documento che lo cita.
