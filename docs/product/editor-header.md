# La testata della nota

> **Per chi:** chi scrive nelle note Markdown e chi lavora sulla loro testata.
> **Risultato:** sapere che cosa c'è in cima a una nota, come si scrivono il
> titolo e le proprietà, e dove sta nel codice.


In cima alla nota, in Scrittura e in Lettura, sta la stessa testata, in
quest'ordine: la copertina, l'icona, il titolo (il nome del file), le
proprietà in evidenza, «Altre N proprietà», «Aggiungi una proprietà» e la
[riga dei dati](editor-note-facts.md). Un filo la stacca dal testo. La
testata c'è coi blocchi accesi e spenti; non c'è nel testo di una scheda della
lavagna, che non è una pagina. Icona, copertina e classi sono righe del
frontmatter, scritte come le altre proprietà, e in Sorgente si vedono così:

```yaml
icon: 🧳            # o una figura: icon: fub:book (o book)
cover: ../Risorse/mare.png
cover-y: 30         # dove sta la copertina, da 0 (in cima) a 100
cssclasses: [wide, sans]
```

- **Il titolo** è il nome del file (o `title:`, sotto); per la pagina di una cartella
  (`Viaggio/_index.md`, vedi [Esplora e cartelle](explorer-and-folders.md)) è
  il nome della cartella. Svuotato, il campo dice «Senza titolo» in grigio,
  come il prototipo. In Scrittura si scrive in riga: Invio o l'uscita dal
  campo rinominano il file, o la cartella, coi link, e un avviso dice il nome
  nuovo e, per un file, quanti link che lo nominavano sono stati aggiornati
  («Rinominata in «Villa.md», con i 4 link che la nominano.»; con un link
  solo «con il link che la nomina»; senza link, o per una cartella, solo
  «Rinominata in «Villa.md».»); Esc torna al nome di prima e porta il
  cursore all'inizio del testo, senza scegliere un blocco (nel prototipo Esc
  resta nel titolo: qui chi esce dal titolo con Esc trova il testo, e solo un
  secondo Esc sceglie il primo blocco); una rinomina che non riesce (un nome preso, caratteri che il file
  system rifiuta) lo dice e il titolo torna. Un titolo con delle cartelle
  sposta il file: `Archivio/Nuova` parte dalla cartella della nota, mentre
  uno «/» in testa (`/Archivio/Nuova`) parte dalla radice del vault, e così
  il percorso che comincia con la cartella della nota, come lo mostra la
  barra: in `Progetti/Tesi` il titolo `Progetti/Tesi/Villa` resta in
  `Progetti/Tesi`, senza annidare la cartella una seconda volta. Lo stesso
  vale per la pagina di una cartella. Invio dal titolo porta al testo; ↓
  porta alla prima voce sotto il titolo (una proprietà, «Altre N proprietà» o
  «Aggiungi una proprietà»), o al testo se non ce n'è, e la riga dei
  suggerimenti dice dove («alle proprietà» o «scende nel testo»).
  Nel titolo senza una modifica sua Ctrl+Z (Cmd+Z) annulla la nota, un passo
  per tasto, e Ctrl+Maiusc+Z o Ctrl+Y ripetono; con un nome scritto nel campo
  annullano prima quello.
  In sola lettura non si modifica.
- **Il titolo lungo va a capo.** Un nome lungo, o un `title:` che è una
  frase, si legge tutto su più righe, in Scrittura mentre si scrive e in
  Lettura, con le righe bilanciate come il titolo del prototipo (`.ptitle`,
  `text-wrap: balance`); la testata si allunga con lui. Si va a capo fra le
  parole: si spezza solo una parola che da sola non sta nella riga, e per
  questo nei fogli più stretti il titolo e i titoli del testo rimpiccioliscono.
  Il campo resta una riga sola di testo: Invio e Maiusc+Invio non vanno a capo (Invio rinomina
  o scrive `title:` e porta al testo), e un a capo incollato o trascinato,
  con gli spazi attorno, diventa uno spazio, così né il nome del file né
  `title:` hanno mai righe. ↓ dal titolo porta subito alla voce dopo anche da
  un titolo di più righe, come nel prototipo. In Scrittura il campo è un
  `textarea` di una riga alto quanto le sue righe (`fitPageTitle`), non un
  `input` che taglierebbe il nome, né un `contenteditable` come nel
  prototipo, che dentro CodeMirror perderebbe la selezione, la sola lettura
  e il segnaposto del campo.
- **Il titolo da `title:`.** Se il frontmatter ha `title:` con un testo non
  vuoto, il titolo grande dice quello, in Scrittura e in Lettura; la scheda e
  l'albero tengono il nome del file. Il motivo: chi arriva da Notion, Zotero o
  un'esportazione ha file con nomi tecnici (`Ferrante 2021 5a3f.md`) e il
  titolo vero in `title:`; Obsidian e i generatori di siti lo leggono così.
  Il campo lo dice al passaggio del mouse, e scriverci riscrive `title:` con un
  passo d'annullamento, senza rinominare il file: un avviso lo dice («Scritto
  nel frontmatter: title: … Il file resta «Nota.md».»), e la riga dei
  suggerimenti dice «scrive il titolo e scende nel testo». Se `title:` è
  cambiato intanto (un altro riquadro, il disco), la scrittura si rifiuta, il
  titolo torna e un avviso lo dice. Un titolo svuotato torna a quello di prima:
  `title:` si toglie dal menu della sua proprietà, che resta fra le altre.
  Un `title:` che non è un testo (una lista, un numero, una data, `true`,
  una mappa; `"2021"` fra virgolette sì), un frontmatter che non si legge e la
  pagina di una cartella (`_index.md`) tengono il nome del file. L'H1 in cima
  che dice il titolo mostrato si ripiega come col nome, e scrivere il titolo
  lo riscrive nello stesso passo.
- **La nota appena nata.** Una nota creata col nome di serie («Crea un file
  nuovo → Nota» o un tipo, Ctrl+N, la palette) si apre nella modalità di
  serie (quella di `editor.default-mode`, o Scrittura se è la Lettura), anche da un
  riquadro rimasto in Sorgente, che passa a quella; e apre col cursore nel
  titolo e il nome selezionato: ciò che si scrive per primo è il nome, come in
  Notion.
  Invio o Tab lo applicano con la rinomina del titolo (coi link) e portano al
  testo; Esc lascia il nome di serie e porta al testo. Vale una volta sola: una
  nota che c'era già, aperta in qualsiasi modo, mette il cursore nel testo, e
  lì Tab nel titolo resta il giro dei controlli della testata.
- **Il primo H1.** Se la prima riga che si legge dopo il frontmatter (righe
  vuote e commenti `%%` o `<!-- -->` a parte) è un H1 che, a parte maiuscole,
  spazi, punteggiatura e formattazione, dice il nome (l'id di blocco `^x` e i
  commenti in riga non contano, i simboli come `+` sì: `# C++` non è la nota
  `C`), si ripiega nel titolo:
  in Scrittura e in Lettura non si vede, in Sorgente sì, e il file non cambia.
  Un H1 diverso, o non in cima, resta un titolo del testo. Una selezione che
  ci entra (una ricerca) lo rivede; ciò che si scrive prima di lui scende
  sotto, dove comincia il testo, e così un'azione (un pulsante della barra, un
  accordo, il lanciatore) data prima di lui o delle proprietà chiuse; Backspace
  all'inizio del testo non lo unisce al titolo. Rinominare dal titolo, quello della testata o quello del
  foglio, riscrive anche l'H1 ripiegato col nome nuovo, nello stesso gesto e
  con un passo d'annullamento della nota, e solo nella nota rinominata (non
  nelle schede di una lavagna nello stesso riquadro); con un titolo che sposta
  il file (`Archivio/Nuova`) l'H1 prende il nome, `Nuova`. Se la rinomina non
  riesce l'H1 non cambia. Una rinomina che arriva da fuori non lo tocca: se l'H1 non dice più
  il nome torna un titolo del testo.
- **Le proprietà.** Senza un tipo, sono in evidenza le prime quattro voci del
  frontmatter, nell'ordine del file; le altre stanno dietro «Altre N
  proprietà», che si apre e si richiude e resta com'era finché l'editor è
  aperto; il fuoco resta sul pulsante, che diventa «Meno proprietà». Le voci che la testata mostra a modo suo (`icon`, `cover`,
  `cover-y`, `cssclasses`) non sono righe, e nemmeno le etichette quando la
  riga dei dati le mostra; finché l'indice non risponde, `tags` è una riga
  come le altre. Una chiave scritta due volte è una riga sola, col valore
  dell'ultima, come la legge YAML. Il nome lungo si taglia e si legge intero
  al passaggio; il valore va a capo, senza il commento in coda. Un valore
  vuoto si legge «Vuoto».
- **Il tipo** di una riga lo dice la figura davanti al nome e decide come si
  legge e si scrive il valore. Vince il registro dei tipi del vault
  (`properties.types`, con `tags`, `aliases` e `cssclasses` convenzionali);
  senza dichiarazione il tipo si legge dal valore: casella (`true`/`false`
  nudi), numero, data (`aaaa-mm-gg` che esiste), data e ora, indirizzo,
  elenco, persone (un elenco di soli `[[link]]`), testo. Un valore che non
  torna col tipo dichiarato resta testo, sottolineato, e dice «Non è numero:
  resta testo»; non si riscrive niente per farlo tornare. Un valore di
  Selezione o di Stato che è un'opzione del registro (`options`) si legge come
  la pastiglia del suo colore, col pallino per lo Stato, e uno fuori dalle
  opzioni resta testo; una Relazione mostra i nomi delle note legate. Una
  proprietà dichiarata Persone (il tipo nel menu «Tipo», subito prima della
  Relazione) è sempre un elenco di persone, anche vuota o con un link solo. I loro
  editor sono in [I tipi delle proprietà](../reference/property-types.md#nella-testata-della-nota).
  La data si legge per esteso nella lingua
  dell'interfaccia; le persone hanno il tondo delle iniziali, le voci di un
  elenco e le etichette sono pastiglie.
- **«Collegata da».** In fondo alle proprietà, dopo le voci del file, una
  riga per ogni Relazione con cui altre note legano questa: «Collegata da ·
  libri» e i nomi di quelle note, fino a venti, poi «e altre N». È di sola
  lettura anche in Scrittura (niente menu né editor, il file non cambia); il
  clic su un nome apre la nota. Non conta in «Altre N proprietà»; in
  `hidden` sta dietro a quel pulsante, in `source` non c'è. Una nota senza
  proprietà ma legata mostra la sezione. Le righe si aggiornano poco dopo il
  salvataggio di un'altra nota che cambia le sue Relazioni; finché l'indice
  non è pronto non ci sono, e tornano quando lo è. La regola è in
  [I tipi delle proprietà](../reference/property-types.md#collegata-da).
- **`editor.properties`** decide quanto se ne vede: `visible` (il default) le
  mostra come sopra, `hidden` le mette tutte dietro «Altre N», `source` lascia
  lo YAML sotto il titolo, senza righe. In Lettura vale lo stesso, all'apertura.
- **Scrivere.** In Scrittura il clic su un valore (o Invio col fuoco sopra)
  apre l'editor del suo tipo. Testo, numero e indirizzo si scrivono al posto
  del valore, col cursore sulla lettera cliccata (da tastiera è scelto tutto):
  Invio o l'uscita dal campo scrivono, Esc torna a prima e lascia il
  fuoco sul valore, senza scegliere blocchi del testo; un
  numero si accetta anche all'italiana (`12,5`; con Fub in inglese `1,234` è
  milleduecentotrentaquattro), va nel file con tutte le cifre
  scritte, anche quando è lungo come un codice, e ciò che non è un numero non
  si scrive. Se intanto la nota è passata in sola lettura, o il frontmatter non
  si legge più, il testo resta nel campo e un avviso lo dice. La casella si spunta col clic. La data apre un riquadro con il
  campo «a parole», le scelte rapide (il giorno stesso, l'indomani, fra una
  settimana, il venerdì), il mese (dal primo giorno della settimana scelto nelle
  impostazioni) da scorrere con le frecce e Pagina su/giù,
  «Togli la data» e «Aggiungi l'ora». Il campo capisce le date con la regola
  di `@` («venerdì», «prossimo venerdì», «fra due settimane», «3 giorni fa»,
  «20 marzo», «3/4», `2026-03-20`, anche in inglese), più un'ora facoltativa
  («venerdì 18:30», «domani alle 9»): mentre si scrive il giorno capito si
  vede scelto nel mese, e Invio lo scrive. Nel file va sempre `AAAA-MM-GG`
  (con l'ora `AAAA-MM-GGTHH:MM`): le parole sono solo il modo di dirla. Un
  giorno e un mese senza anno sono i prossimi che vengono; un anno di due
  cifre è del 2000; in «3/4» l'ordine è quello della lingua (in inglese
  americano il mese prima). Ciò che non si capisce, o un giorno che non c'è
  («31/2»), resta scritto nel campo e il riquadro lo dice: il valore di prima
  non cambia. «Aggiungi l'ora» su una proprietà dichiarata Data la dichiara
  Data e ora nel registro (le date senza ora ci stanno ancora); dove il
  registro non si scrive l'ora non si offre. Elenco ed etichette aprono le voci con
  la «×» e un campo: Invio aggiunge (più voci separate da virgola), Backspace
  nel campo vuoto toglie l'ultima. Le persone aprono una ricerca fra le note
  (la cartella delle persone, se c'è): chi è scelto sta in cima, un clic o
  Invio mette o toglie, un nome che non si trova si aggiunge come link. Un
  Invio dato mentre la ricerca è in volo ne aspetta la risposta, e non aggiunge
  da sé un nome che non si è trovato; così anche nelle Relazioni. Una
  persona trovata si scrive col suo percorso (`[[Persone/Anna Bianchi]]`) e
  si legge col nome; due persone omonime in cartelle diverse si vedono tutte e
  due, con la cartella sotto il nome. Con
  la cartella delle persone accesa la voce dice «Nuova persona «nome»» (sotto,
  «crea Persone/nome.md»): crea la nota nella cartella, la lega e lo dice
  nell'avviso; se la nota non si crea il riquadro lo dice e il valore non
  cambia. Lo Stato, la data (scritta o tolta) e le opzioni avvisano dopo la
  scrittura con la riga finita nel file («Scritto nel frontmatter: stato:
  Arrivata»). Ogni
  modifica è una scrittura sola nel frontmatter della nota, con un passo
  d'annullamento suo; la voce tiene la sua chiave, la sua forma (in riga o una
  voce per riga) e le virgolette dove YAML le vuole (un testo come `1e3`,
  `yes` o `2026-03-20` resta un testo; la data del calendario resta una data,
  con l'ora, i secondi e il fuso che aveva). Aprire un editor e uscire senza
  cambiare niente non scrive. Se il valore cambia mentre l'editor è aperto (un
  altro riquadro, il file da fuori) non si scrive: l'editor resta con ciò che
  si scriveva e lo dice, e una seconda conferma (in Elenco e Persone anche
  «Scrivi la mia») scrive. Con ancore o alias nel frontmatter «Metti in
  evidenza» apre lo YAML invece di spostare righe. Una voce che un editor non
  saprebbe riscrivere senza perdere niente (un commento, una mappa, anche
  dentro un elenco, un testo su più righe, anche scritto con `\n` fra
  virgolette) apre lo YAML sulla sua riga, come prima: la testata cede il posto alle righe del frontmatter finché il cursore
  ci sta.
- **Il menu della proprietà** si apre dal nome (o col menu contestuale, o
  Shift+F10, sul valore) e dice nome e tipo: «Rinomina» cambia la chiave in
  questa nota (un nome vuoto o già preso lo dice); «Tipo» dichiara il tipo nel
  registro del vault, per tutte le note, col comando `property.type.set`;
  «Metti in evidenza» porta la voce fra le prime quattro, «Togli
  dall'evidenza» in fondo al frontmatter (con quattro voci o meno sono tutte
  in evidenza e il menu non lo offre); «Togli dalla nota» toglie la voce con
  le sue righe (e, se era l'ultima, anche le due `---`), e l'avviso «Tolta «nome».» offre «Annulla», che la rimette
  al suo posto (in fondo al frontmatter se quel posto non c'è più; una
  chiave riscritta nel frattempo non si raddoppia). «Aggiungi una proprietà» apre un menu col campo
  «Nome della proprietà…»: senza nome propone, sotto «Usate nel vault», le
  proprietà del registro dei tipi che la nota non ha (col loro tipo); con un
  nome nuovo propone ««nome» come…» e i tipi. La scelta scrive la voce vuota
  prima della chiusura (o crea il frontmatter), dichiara nel registro un tipo
  che non sia Testo (vale per tutto il vault, come dice il piede del menu) e
  apre l'editor del valore; una casella prende soltanto il fuoco. Un nome che
  la nota ha già apre la sua voce; uno che il registro conosce tiene il suo
  tipo, e scritto per intero è la prima voce. Senza registro (`property.type.set`) i tipi offerti sono Testo,
  Casella ed Elenco. Il cursore non entra nel frontmatter. Il comando
  `markdown.property.add` (Mod+;, e la voce del menu contestuale) apre
  invece una riga vuota nello YAML, come in Sorgente; «Aggiungi una descrizione», fra gli
  strumenti al passaggio, scrive `description: ` e ci porta il cursore. Gli
  strumenti stanno in una riga sola, alta 28 px: quelli che non ci stanno si
  nascondono dalla fine e il menu «⋯», sempre l'ultimo, li offre in cima. In
  Lettura e in sola lettura le righe si leggono e basta, «Altre N» compreso,
  senza editor, menu, strumenti né «Aggiungi».
- **La copertina** è un'immagine del vault, un indirizzo o un colore
  (`cover: "#a3c4f3"`); è alta 112 px (110 al telefono) ed esce dalla colonna
  fino ai bordi della pagina. Al passaggio offre «Cambia copertina» e, per
  un'immagine, «Riposiziona»: l'immagine si trascina in su e in giù, o si
  sposta con ↑ ↓ (Shift per un passo fine, Home e Fine ai bordi); Invio o
  «Salva la posizione» scrivono `cover-y:` (da 0 a 100, 50 il centro), Esc o
  «Annulla» tornano dov'era, e il fuoco torna a «Riposiziona». Un'immagine che
  non si trova lascia il segnaposto col suo path. Un'immagine usa lo stesso
  path di un'immagine nel testo. Cambiare o togliere la copertina toglie anche
  `cover-y:`, che era di quella di prima, in un solo passo d'annullamento; se
  non restano altre proprietà se ne vanno anche le due `---`.
- **L'icona** è un'emoji o una delle figure monocrome dell'esplora, scritte
  `icon: fub:book`. Il clic sull'icona, o su «Aggiungi un'icona», apre sotto
  di lei un pannello piccolo con due schede, Figure (la prima) ed Emoji, e
  «Togli» a destra; la ricerca, per nome in italiano o in inglese, filtra la
  scheda aperta, e Invio sceglie il primo risultato. Scelta un'icona, il
  pannello si chiude, il fuoco torna sull'icona e un avviso dice che cosa è
  stato scritto, con la riga del file in forma di codice («Scritto: `icon: 🌱`.…»).
  «Togli» è sempre acceso: toglie `icon:` dal frontmatter con l'avviso «Tolta
  l'icona», e una nota con un tipo mostra allora l'icona del tipo. In una nota
  senza un'icona sua non scrive niente: chiude il pannello e dice che non c'è
  niente da togliere, o che l'icona che si vede viene dal tipo e si cambia
  nella nota del tipo. Si legge, senza riscriverlo, anche il nome nudo dei [tipi
  di nota](../reference/note-conventions.md#i-tipi-di-nota), `icon: book`. Una
  figura prende il colore del testo. Un nome sconosciuto o un testo che non è
  un carattere solo (una parola, un path) non si mostra, e torna «Aggiungi
  un'icona». L'icona si vede anche fuori dalla pagina, quando l'indice ha
  letto la nota salvata: nella sua riga dell'esplora (e della cartella di cui
  è la pagina, se non ne ha una sua), nella scheda e prima dei `[[wikilink]]`
  che la nominano in Scrittura, se due omonime non ne hanno diverse.
- **Nuova sottopagina** chiede il nome, dice se la pagina sta per diventare
  quella di una cartella, crea la nota con `note.subpage` e scrive `[[Nome]]`
  in una riga vuota o in un paragrafo dopo il blocco del cursore.
- **Il menu «⋯»** degli strumenti: «Larghezza piena», «Testo piccolo» e il
  carattere (quello del tema, con grazie, senza grazie, monospaziato)
  scrivono `cssclasses` (`wide`, `small`, `serif`, `sans`, `mono`) e lasciano
  le altre classi della nota. Il tema le applica al riquadro quando l'indice
  ha letto la nota salvata. Classi scritte con un commento o in una forma che
  la riscrittura perderebbe non si toccano: il menu apre lo YAML sulla loro
  riga.
- **La misura.** Il titolo è di 40 px su 46 in «Comoda» e 34 su 40 in
  «Compatta» (31 su 37 in un foglio sotto i 480 px e al telefono, 20 su 26
  sotto i 240); la colonna dei nomi è larga 150 px (124
  con la finestra sotto i 940 px, 108 al telefono). La pagina ha 104 px di
  margine a sinistra, dove stanno «+» e la maniglia del blocco, e 96 a destra;
  con la finestra sotto i 940 px 64 e 48, sotto i 620 40 e 20; un foglio sotto
  i 620 px (due affiancati) ha 60 e 24 anche in una finestra larga, sotto i 240
  (quattro in una finestra stretta) 40 e 8, con «+» e maniglia in colonna e il
  valore di una proprietà sotto il suo nome; al telefono 18. I margini sono gli stessi in ogni modalità, così cambiarla non
  sposta il testo.
- **La tastiera.** ↓ dal titolo passa per i valori, «Altre N» e «Aggiungi una
  proprietà», e dall'ultimo arriva alla prima riga del testo; ↑ sulla prima
  riga del testo torna all'ultima voce della testata, e da lì su fino al
  titolo.
- **Un frontmatter che non si legge** (una riga di primo livello che non è una
  chiave, un valore che YAML non accetta, un blocco che non è una mappa) non
  diventa righe a metà: la testata lo dice, anche con `source`, e lo YAML
  resta sotto il titolo com'è scritto, in Scrittura e in Lettura. Icona,
  copertina, strumenti e «Aggiungi» tacciono: il modello lo conserva come
  testo, e la testata non ci scrive. Quando non si legge lo decidono le
  stesse regole nel client e nel modello, provate sugli stessi casi
  (`apps/client/src/__fixtures__/frontmatter-readability.json`).

La testata non scrive niente da sé: il file cambia solo per un gesto, con un
passo d'annullamento suo, e le righe `---` del frontmatter restano protette
dalle battute (anche l'a capo prima della chiusura). Un valore uguale a quello
scritto non si riscrive; una voce con un commento, un'ancora, un alias o un
testo a blocco non si riscrive, e il gesto apre lo YAML su di lei. Quando il
frontmatter cambia da un altro riquadro la testata si rifà sul posto: il
titolo che si sta scrivendo resta, e un riquadro aperto (l'icona, la
copertina) resta aperto finché non si chiude; l'immagine della copertina, se
la sorgente non cambia, resta la stessa e non torna un attimo al fondo. In Lettura la testata resta in
cima anche quando la resa si rifà da sé (un embed arrivato). In sola lettura
si guarda soltanto. La densità «Compatta» la stringe con il resto del foglio.
Le scene `testata-*` e `mobile-testata` del banco la fotografano.

## Dove sta nel codice

- `apps/client/src/editors/text/profiles/markdown/page/title.ts`: la regola
  del primo H1 (`sameTitle`, `firstHeading`, `retitled`) e chi tiene l'H1
  allineato al titolo (`keepTitle`, `retitleIn`); `blocks/page.ts` lo
  nasconde in Scrittura (`titleFold`) e lo riscrive con la rinomina
  (`retitleView`), `page/header.ts` lo segna in Lettura e
  `skin/document-meta.css` lo nasconde; `shells/scrittoio/sheets/title-rename.ts`
  lo riscrive dopo la rinomina dal titolo del foglio; il suo campo sta sul nome
  letto, largo uguale (`--title-w`), e cresce solo col testo, così il numerino
  dei documenti aperti non si sposta;
- `apps/client/src/editors/text/profiles/markdown/page/properties/`: le
  righe delle proprietà (`row.ts`), il tipo di una riga e il registro
  (`kind.ts`), gli editor dei tipi (`editors.ts`), il menu della proprietà
  (`menu.ts`) e ciò che li lega alla nota (`values.ts`, `PropertyRowHost`);
  `markdown/properties.ts` legge e riscrive le voci del frontmatter
  (`setProperty`, `renamePropertyKey`, `moveEntryBefore`), `blocks/page.ts`
  le scrive con un passo d'annullamento e controlla l'impronta
  (`writePropertyChecked`), `surface.ts` legge il registro e cabla «Tipo» e la
  ricerca delle persone; `page/relation-port.ts` dà alle righe la ricerca, la
  creazione e l'apertura delle note di una Relazione;
- «Collegata da»: `apps/client/src/state/relation-linkers.ts` legge e segue
  le note che legano questa (foglia `fub:property-link`), `page/linkers.ts`
  tiene l'ultima risposta per la testata, `linkerRow` in
  `page/properties/row.ts` disegna la riga;
- `apps/client/src/editors/text/profiles/markdown/page/title-source.ts`:
  quando `title:` dà il titolo (`titleEntry`); `blocks/page.ts` lo scrive
  (`writeTitleInNote`);
- `apps/client/src/state/fresh-title.ts`: il segno della nota appena nata,
  messo da `state/new-note.ts`; `blocks/fresh-title.ts` porta il cursore nel
  titolo (`focusTitleForNaming` in `page/header.ts`);
- `apps/client/src/editors/text/profiles/markdown/page/header.ts`: il campo
  del titolo che va a capo (`titleField`, `fitPageTitle`) e la riga sola
  (`oneLineTitle`); `skin/document-page.css` ne porta il CSS dal prototipo;
- `apps/client/src/state/page-rename.ts`: la rinomina dal titolo;
  `apps/client/src/state/page-icons.ts`: le icone fuori dalla pagina;
  `apps/client/src/ui/page-mark.ts`: che cosa vuol dire un valore d'icona
  (un'emoji o una figura `fub:<nome>`);
- `apps/client/bench/scene/shell-testata-diagrammi.mjs`: le scene `testata-*` e
  `proprieta-*` (gli editor dei tipi); `mobile-testata` in `altre-pagine.mjs`.
