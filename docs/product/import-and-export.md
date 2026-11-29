# Importare ed esportare

> **Per chi:** chi porta note in Fub da un altro programma, o le porta fuori.
> **Risultato:** sapere da dove si importa e si esporta, che cosa si vede prima
> di scrivere e come si torna indietro.

## Importare note

«Importa note…» sta nel menu File, nel menu di una cartella dell'explorer
(«Importa note qui…») e nella palette, dove il comando `import.prepare` apre la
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
   di destinazione non siano cambiati intanto.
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

Dalla palette, i comandi d'import (`import.commit`, `import.cancel`,
`import.rollback`, `import.status`, `import.sample`, `import.abandon`) hanno
titolo, descrizione e campi nella lingua dell'interfaccia (catalogo
`crates/fub-importers/src/command_strings.rs`). L'importazione su cui agire si
**sceglie da un elenco**, non si scrive l'id: l'host riempie il campo `job` con
le importazioni che quel comando accetta, ognuna col nome della sorgente, lo
stato e la data («Diario.enex — in anteprima, 2026-11-29 10:14»). Completare o
scartare offre solo quelle in anteprima, annullare solo quelle importate o
interrotte. Il valore resta l'id del job; una shell che non conosce la scelta da
elenco mostra il campo di testo di prima.

Anche le risposte di questi comandi sono frasi del catalogo, mai JSON.
`import.status` dice sorgente, stato, note e problemi («L'importazione di
«Diario.enex» è in anteprima dal 2026-11-29 10:14 · Note da importare: 12 ·
Problemi: 1»; i problemi si contano come nella finestra: perdite più avvisi del
giornale). `import.sample` dice quante note e i nomi delle prime. I dati interi
viaggiano in un effetto `custom` (`fub.import.status`, con `manifest` e
`status`; `fub.import.sample`, col rapporto del campione), che una shell che
non lo conosce ignora. Completare, scartare, annullare, lasciare com'è ed
esportare mostrano prima un **piano** («Importa «Diario.enex» nel vault ·
Note: 12») e partono con «Applica»; poi l'avviso dice che il lavoro è avviato
e si segue nel centro attività. Gli errori che una persona incontra
(l'anteprima che non c'è più, la sorgente cambiata, una nota cambiata dopo
l'anteprima o dopo l'importazione, un'importazione già completata) dicono che
cosa è successo e che cosa fare; restano tecnici solo i guasti d'integrità
(un registro illeggibile, un tetto superato). Se completare non riesce e il
ritorno indietro automatico si ferma a metà, l'errore dice in una sola frase,
nella lingua di chi guarda, quale nota l'ha fermato («Spesa.md» è stata
modificata nel frattempo) e che cosa fare (annullare, o lasciare com'è); solo un
guasto tecnico resta fra parentesi così come arriva. Il banco ha gli stessi
comandi con le stesse frasi (`?importazioni=1`, host finto in
`apps/client/src/host/fake-import.ts`, che legge la copia generata
`apps/client/src/host/import-commands.generated.json`). Lo stesso vale per
`import.normalize`, `import.convert_legacy` e `import.dedupe`: piano, esito,
note non riuscite ed etichetta di «Annulla» sono frasi del catalogo.

Ogni tappa è un lavoro del centro attività, col nome della sorgente:
«Lettura di «Diario.enex» per l'importazione», «Importazione di
«Diario.enex»», «Annullamento dell'importazione di «Diario.enex»». Se
l'importer rifiuta la sorgente, il motivo esce con la frase del suo catalogo,
nella lingua dell'interfaccia, come per un exporter.

Anche gli avvisi del piano e dell'esito si leggono nella lingua
dell'interfaccia. Ogni riga del rapporto porta la frase come chiave con i suoi
argomenti (il nome del file, quante righe, il tetto) e la stessa frase in
inglese come ripiego (`TransferNote::text` e `message`). Le frasi degli
importer di serie stanno in `crates/fub-importers/src/notes.rs` (più quelle
dei singoli importer, nei loro moduli) e in `crates/fub-format-markdown`;
la finestra le compone con la copia generata
`apps/client/src/ui/transfer-notes.generated.json`. Una riga senza chiave, o
con una chiave che quella copia non conosce, mostra il ripiego.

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
Notion, che si legge per intero (vedi sotto). Due voci che diventano lo
stesso nome in parti diverse seguono la scelta sui conflitti, come una nota
che c'è già. Una voce più grande di una parte (oltre 32 MiB decompressa) non
entra e compare fra le perdite del piano. Un file che non è uno ZIP oltre i
64 MiB non parte.

### Un export di Notion

Lo ZIP che Notion scrive con «Export → Markdown & CSV» si importa come ogni
archivio, e l'importer lo riconosce dai nomi: pagine e database con l'id di
Notion (32 cifre esadecimali) in fondo. Diventa un vault ordinato, in
Markdown nativo:

- l'id si toglie dai nomi di file e cartelle, e la cartella `Export-…` che
  Notion mette sopra a tutto sparisce. Sparisce anche una cartella con un
  altro nome che contiene tutto, come quella che nasce quando l'export si
  estrae e si ricomprime; la cartella di una pagina, col suo id, resta col
  titolo della pagina. Due pagine nella stessa cartella con lo
  stesso titolo diventano `Titolo` e `Titolo 2`. I link fra le pagine, alle
  immagini e al database seguono il nome nuovo;
- un database arriva da Notion due volte, il `.csv` e la cartella con una
  pagina per riga. Il `.csv` entra così com'è, col nome pulito, e si apre
  come foglio dal link che lo chiama. Ogni riga diventa **una** nota nella
  cartella del database: la pagina della riga, col suo testo, e le colonne
  del CSV come proprietà. Le righe `Chiave: valore` che la pagina ripeteva
  lasciano il corpo; una riga che dice altro resta. Una riga senza pagina
  diventa una nota con le sole proprietà e il titolo nell'H1;
- una colonna in cui ogni valore è un numero diventa numeri; una di soli
  `Yes` e `No` diventa vero o falso; una in cui ogni valore è una data come
  la scrive Notion diventa date ISO, che la Base, il calendario e la linea
  del tempo leggono:

  | Notion scrive | Diventa |
  |---|---|
  | `October 2, 2026` | `2026-10-02` |
  | `October 2, 2026 3:30 PM` | `2026-10-02T15:30` |
  | `October 2, 2026 3:30 PM (GMT+2)` | `2026-10-02T15:30+02:00` |
  | `October 2, 2026 → October 5, 2026` | `2026-10-02` e, nella proprietà `«colonna» fine`, `2026-10-05` |
  | `October 2, 2026 3:30 PM → 5:00 PM` | `2026-10-02T15:30` e `2026-10-02T17:00` |

  L'ora resta quella scritta e il fuso, se Notion lo scrive come `GMT±ore`,
  diventa l'offset: nessun fuso si inventa. Un fuso col nome (`CET`) non ha
  un offset certo, e il valore non si legge. Un intervallo dà due proprietà
  perché la linea del tempo legge l'inizio e la fine da due proprietà; se il
  CSV ha già una colonna `«colonna» fine`, la fine prende `«colonna» fine 2`.
  Si leggono solo le forme della tabella, coi mesi in inglese come li
  scrive l'export; una data in un'altra lingua o in un formato con le barre
  (`10/02/2026`, che può voler dire due giorni diversi) resta testo. Il
  testo di una pagina («14 novembre 2026» scritto a mano) non è una
  proprietà e resta com'è.

  Basta un valore che non si legge e la colonna resta testo, intera: nessun
  valore cambia di nascosto. Se la colonna aveva date di Notion, il rapporto
  lo avvisa col conto e col primo valore che non si legge. La prima colonna
  è il titolo, che sta nel nome del file e nell'H1;
- un callout (`<aside>`) diventa il richiamo `> [!note]`, con l'icona in
  testa al testo.

Il rapporto dice quanti nomi hanno perso l'id, quante righe di ogni database
si sono unite a una pagina e quante vengono dal solo CSV, e quali colonne
sono diventate numeri, date o vero/falso, e dove va la fine degli intervalli. Un CSV che non si legge resta un
file, e il rapporto dice perché le sue righe non sono diventate note. Se un
database supera il tetto di 10 000 note di un import, il CSV entra lo stesso
intero e l'avviso dice quante righe restano solo nel CSV.

Un archivio diviso in parti si importa una parte alla volta: un database il
cui `.csv` e le cui pagine cadono in parti diverse non si unisce, e i link a
un file di un'altra parte perdono l'id con la stessa regola, senza sapere se
il nome ha preso un numero.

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

### Da Notion o da Airtable

Nella stessa finestra la «Sorgente» può essere Notion o Airtable invece di un
file. Si scrive il link o l'id di una pagina o di un database Notion, oppure
di una base Airtable con, se serve, le tabelle separate da virgole (vuoto vuol
dire tutte). Le tappe restano le stesse: anteprima, import, annullamento.

Una pagina di Notion arriva con le forme che l'editor scrive da sé (vedi
[I blocchi dell'editor](editor-blocks.md)):

- il testo tiene grassetto, corsivo, barrato, codice, sottolineato, link e i
  nove colori, di testo e di fondo; i caratteri che in Markdown sarebbero
  sintassi restano testo;
- il codice tiene la sua lingua; ripiegabili, callout, colonne, indice,
  formule e tabelle tengono la loro forma; un segnalibro, un embed o
  un'anteprima di link diventano l'URL sulla sua riga; un blocco sincronizzato
  diventa il suo contenuto;
- le menzioni di una persona portano alla sua nota in `Persone/`, quelle di
  una data alla giornaliera di quel giorno, quelle di una pagina alla pagina;
- una sottopagina è una nota nella cartella della pagina, che diventa
  `Pagina/_index.md`, e al suo posto resta il link;
- immagini, file, PDF, video e audio caricati su Notion si scaricano nella
  cartella degli allegati del vault, con un link relativo. Il link di Notion
  scade dopo un'ora: un file che non si scarica tiene l'URL, e il rapporto
  dice perché. Gli URL esterni restano come sono;
- un database dentro la pagina non entra con lei: al suo posto c'è un avviso
  col link, e lo si importa a parte con il suo id. Ciò che non ha una forma
  in Fub compare nel rapporto.

Un database importato con il suo id dà una nota per riga, con le proprietà
nel front matter. Le date diventano date ISO con la stessa regola dello ZIP:
le proprietà Date, le formule e i rollup che danno una data, la data di
creazione e quella dell'ultima modifica.

| L'API dà | Diventa |
|---|---|
| `2026-10-02` | `2026-10-02` |
| `2026-10-02T15:30:00.000+02:00` | `2026-10-02T15:30+02:00` |
| `2026-10-02T15:30:00.000` col fuso `Europe/Rome` | `2026-10-02T15:30+02:00` |
| inizio `2026-10-02`, fine `2026-10-05` | `2026-10-02` e, nella proprietà `«proprietà» fine`, `2026-10-05` |

L'offset che l'API scrive si tiene com'è. Se l'ora non ha offset e l'API
nomina il fuso, il fuso diventa l'offset di quel giorno, ora legale compresa.
Una data senza ora resta una data. La fine di un intervallo prende
`«proprietà» fine 2` se il database ha già una proprietà con quel nome. Una
data che non si legge, per esempio con un fuso sconosciuto o nell'ora che il
cambio all'ora legale salta, resta testo intera, col fuso tra parentesi. Il
rapporto dice dove va la fine degli intervalli e quante date di ogni
proprietà sono rimaste testo.

Le altre proprietà prendono la forma più vicina fra quelle che la Base legge
(vedi [I tipi delle proprietà](../reference/property-types.md)):

| L'API dà | Diventa |
|---|---|
| un numero, anche di una formula o di un rollup | il numero, `8` |
| una casella, o una formula vero/falso | `true` o `false` |
| uno Stato o una Selezione | il nome dell'opzione, `In corso` |
| un testo | il testo; con un `#` tra virgolette, così resta intero |
| Persone | la lista dei nomi; l'email solo se il nome manca |
| «Creato da», «Modificato da» | il nome, o l'email se il nome manca |
| File | la lista dei link Markdown, col nome del file e il suo URL |
| un rollup che mostra una lista | la lista dei suoi valori |
| un id unico | `TASK-42`, o il solo numero senza prefisso |

Numeri, caselle e testi seguono la stessa regola dello ZIP. I file non si
scaricano: un file caricato su Notion ha un link che scade dopo un'ora, uno
esterno tiene il suo URL. Nelle voci di un rollup una data è ISO come le
altre, ma un intervallo non ha una seconda proprietà dove andare e resta su
una riga, `2026-10-02/2026-10-05`; anche qui una data che non si legge
resta testo e il rapporto la conta. Le persone di più righe di un rollup
diventano una lista sola.

Una forma che Fub non sa leggere resta il JSON di Notion, come testo: un
pulsante, un rollup che Notion non ha finito di calcolare, una persona di cui
l'API dà solo l'id (l'integrazione non ha il permesso di leggere le persone).
Il rapporto dice per ogni proprietà quante volte è successo e la forma, mai
il valore: nomi ed email delle persone stanno nella nota e non nel rapporto.

Il connettore ha bisogno di un token. Lo si incolla una volta nel riquadro
«Token» e si salva su questa macchina, nella cartella di configurazione,
leggibile dal solo proprietario. La finestra dice soltanto se un token c'è e
permette di sostituirlo o di toglierlo; non lo mostra mai. Il token non
viaggia con la richiesta d'import: il connettore lo legge quando il job parte.
Dalla palette gli stessi passi sono `connector.token` e `connector.tokens`.
Dettagli del file in
[Layout su disco](../reference/on-disk-layout.md).

Un trascinamento di file dal sistema nell'explorer non è un import: copia i
file così come sono (vedi [Explorer e cartelle](explorer-and-folders.md)).

## Le impostazioni di Obsidian

Un vault che viene da Obsidian ha `.obsidian/` nella radice. Fub la ignora come
parte del vault, ma «Importa le impostazioni di Obsidian» (il comando
dell'host `settings.import_obsidian`, dalla palette) ne legge i file e
scrive le scelte che Fub sa esprimere:

- da `app.json`: cartella degli allegati (anche `./` e `./sotto`), posizione
  delle note nuove (radice, accanto alla nota aperta, una cartella), stile e
  formato dei link, conferma e cestino, cartelle escluse, e gli interruttori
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
tema di Obsidian, un filtro con un'espressione regolare, la radice come
cartella degli allegati) torna nell'esito per nome, e così una chiave di una
feature spenta e una scorciatoia che Fub non sa prendere: di un comando senza
gemello, con Ctrl distinto da Cmd, la seconda di un comando. I file di
Obsidian si leggono soltanto, dentro la radice: un collegamento che porta fuori
dal vault non si segue. Un file guasto ferma l'import prima di scrivere.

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
- La cartella scelta si apre una volta e ogni file si crea, si rinomina e si
  toglie attraverso le sue sottocartelle aperte (`fub_kernel::transfer::DirectorySink`):
  un collegamento che porta fuori dalla cartella scelta si rifiuta, anche se
  compare a export in corso al posto di una sottocartella. Su Windows
  cap-std ricostruisce il percorso dall'handle per rinominare e togliere: lì
  resta una finestra stretta fino all'operazione.
- Una cartella del vault che non c'è, o che non contiene niente che il formato
  sappia scrivere, è un errore e non un export vuoto riuscito. Se l'export
  fallisce a metà, la cartella creata per lui si toglie.
- Prima di partire si salvano i documenti in coda: l'host esporta ciò che è sul
  disco.
- **CSV, una riga per nota** (`importers.csv`): le colonne sono `doc`, `body`,
  una per proprietà e `source_json` col sorgente intero. Le proprietà sono
  quelle che legge il formato della nota, con lo stesso parser YAML: una
  chiave con spazi o accenti («Stato di lettura», «Città») o tra virgolette è
  una colonna come le altre, e un valore tra virgolette esce senza. Il corpo
  comincia dal primo blocco dopo il frontmatter. Una lista, una mappa o un
  testo su più righe non sta in una cella: l'avviso lo nomina e resta in
  `source_json`. Un frontmatter che il formato non sa leggere resta nel corpo,
  intero. Una cella che comincia con `=`, `+`, `-` o `@` prende un apostrofo
  davanti, così un foglio di calcolo non la esegue.

L'esito resta nella finestra: quanti file, dove, e gli avvisi dell'exporter uno
per riga. L'export di una nota sola dal suo riquadro arriva invece al centro
attività (vedi sotto).

## Esportare una nota

Il menu ⋯ del riquadro di una nota ha «Esporta in PDF…» e «Esporta…», che
chiede il formato fra gli altri (oggi l'HTML). «Esporta…» della palette
chiede il formato fra gli stessi del menu, PDF compreso: anche con un formato
solo si sceglie, e la scelta parte dall'ultimo formato usato in questa
sessione (la prima volta dal PDF). Il PDF apre lo spazio «Esporta in PDF»
(vedi [Esportare in PDF](pdf-export.md)); una superficie con la sua finestra
«Esporta» (un disegno) apre quella, senza un'altra scelta prima. «Esporta in
PDF…» della palette resta diretto. Per gli altri formati prima si salva la
coda della nota; poi il core esegue l'export sul documento salvato e il file
arriva al centro attività, da cui lo si salva dove si vuole.

- **HTML** (`importers.html`): un file per nota, che si apre da solo in un
  browser. Il corpo è la resa di stampa della nota. Le immagini del vault
  entrano nel file come `data:` URI (fino a 16 MiB l'una, 64 MiB per file), e
  le note incorporate entrano con la loro resa, fino a quattro livelli e senza
  giri. Il file porta una Content-Security-Policy che non esegue script e non
  carica niente da fuori. I messaggi dei commenti
  (`{==passo==}{>>messaggio<<}`) non entrano; con l'opzione
  `{"comments": true}` ogni discussione diventa un rimando numerato dopo il
  passo e una nota in fondo alla pagina.
- **PDF**: «PDF…» apre lo spazio [«Esporta in PDF»](pdf-export.md), con le
  pagine vere, diagrammi, formule e immagini. Il vecchio PDF di solo testo
  non c'è più: i suoi id (`importers.pdf.single`, `importers.pdf`) restano
  sinonimi di `pdf.export_note` per chi li chiama con `export.run`, e non
  sono più fra i formati di «Esporta il vault…» (più note in un PDF: tasto
  destro su una cartella).

Ciò che non entra lo dice il rapporto, con la nota a cui si riferisce: una
parte che solo Fub disegna (un diagramma, una query, una vista), che
nell'HTML resta un riquadro col suo nome; un'immagine remota, che resta un
collegamento; un riferimento che non si risolve, un'immagine oltre il tetto,
una nota incorporata troppo in profondità o in un giro.

## Stampare una cartella di Excel

Una cartella di Excel si stampa in PDF dal menu del riquadro («PDF
stampato»), dalla scheda Layout di pagina della barra dei fogli o con il
comando `xlsx.export-pdf` della palette, che sceglie anche fra tutti i fogli
visibili e il foglio attivo del file. Come per una nota, prima si salva, e il
PDF arriva al centro attività: è la cartella salvata, impaginata con le
impostazioni di pagina di ogni foglio (carta, orientamento, margini,
proporzioni, area di stampa, titoli, intestazione e piè di pagina).

Il rapporto conta ciò che la stampa non porta: i fogli nascosti, le formule
senza un valore salvato nel file (Fub non le calcola, e si stampano vuote) e i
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
