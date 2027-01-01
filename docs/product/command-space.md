# Spazio comandi (Ctrl O)

> **Per chi:** chi apre note, comandi, etichette e blocchi dalla tastiera.
> **Risultato:** sapere che cosa cerca ogni prefisso, che cosa fanno Invio,
> Tab e Maiusc-Invio, e quando compare l'anteprima.

## Che cos'è

Lo spazio comandi è il **lanciatore**: una sola superficie per aprire una nota,
cercare nel testo, lanciare un comando, cambiare un'impostazione e inserire un
blocco. Si apre con `Ctrl O` (il comando «Vai alla nota»), con il comando
«Cerca nel vault dal lanciatore» e con il menu «Cerca fra tutti i comandi» di
un menu contestuale.

Il lanciatore copre tutta la finestra con un velo che lascia scoperta la barra
in alto (`--titlebar-h` + 4 px): non nasce più dalla pillola, ma scende sul
velo. Il campo tiene
sempre il fuoco; in fondo al campo il segno **Esc** chiude col puntatore, come
il tasto. Sotto il campo c'è la fila dei modi: ogni modo porta il suo prefisso
in un quadratino davanti al nome («Tutto» porta la lente), e il modo scelto ha
il quadratino d'accento. Sotto ancora c'è l'elenco, e a destra l'anteprima della
riga attiva. Il modo si sceglie in tre modi: scrivendo il prefisso in testa al
campo, cliccando la linguetta, oppure con il comando che apre quel modo.

Ogni risultato sta su **una riga** alta 38 px: l'icona della sua specie, il nome
con le lettere scritte in evidenza, e a destra in grigio ciò che serve: la
cartella di una nota (o il punto trovato nel testo), la scorciatoia di un
comando, la sintassi di un blocco, il livello di un titolo. La descrizione di un
comando non sta nella riga: la dice l'anteprima, e chi usa un lettore di schermo
la sente col nome. Il titolo di un gruppo («Recenti», «Note») resta in cima
mentre l'elenco scorre.

I suggerimenti dei tasti compaiono nel piede del lanciatore solo quando
l'impostazione «Suggerimenti di tasti» (`chrome.keys`) è su «Mostra i tasti»
(`data-keys="show"`); di serie (`min`) la riga resta nascosta. Le voci cambiano
con la riga attiva (Invio apre una nota, esegue un comando, apre un'impostazione
o inserisce un blocco; Ctrl-Invio su un interruttore lo commuta sul posto; Tab
mostra le azioni di una nota).

## I modi

| Modo | Prefisso | Che cosa elenca |
|---|---|---|
| Tutto | nessuno | i file per nome, il testo delle note, i titoli della nota aperta e le impostazioni |
| Comandi | `>` | i comandi del registro e le viste |
| Impostazioni | `,` | le voci di configurazione (Invio apre in Impostazioni; Ctrl-Invio commuta un interruttore sul posto) |
| Workspace | `\|` | le disposizioni dei riquadri salvate, e la voce che salva quella di adesso |
| Etichette | `#` | le etichette del vault, con quante note le portano |
| Persone | `@` | le note della cartella delle persone; una persona che non c'è si crea |
| Blocchi | `/` | i blocchi che il «/» della nota aperta sa inserire, con «Testo» in testa |
| Aiuto | `?` | i comandi che hanno un tasto, col tasto che vale adesso |
| Riga | `:` | una riga della nota aperta, come `12` o `12:5` |

Il prefisso conta solo in testa al campo: `#tema` è un'etichetta, ma `a #tema`
è testo. Per cercare un testo che comincia con `#` o con `>` si scrive prima uno
spazio. Un prefisso scritto da solo porta nel modo con la domanda vuota. Togliere
il prefisso, o cancellare a campo vuoto con Backspace, torna a Tutto.

Ogni modo ricorda la sua ultima domanda finché il lanciatore vive. Una domanda
scritta in Tutto resta quando si passa a Comandi e si torna.

### Tutto

A campo vuoto Tutto mostra le **note recenti** e tre comandi della **nota
aperta**: esporta, duplica e nuova sottopagina. Se non c'è né una cosa né l'altra,
lo dice.

Con un testo Tutto mostra quattro gruppi, nell'ordine:

- **File**: i file il cui nome contiene il testo: i documenti (le note, i
  documenti di Word, i fogli, le lavagne) e gli altri file che Fub sa mostrare
  (PDF, immagini, audio, video), che l'indice dei nomi non conosce e che
  vengono dall'elenco dei file del vault. L'elenco si legge quando il
  lanciatore si apre, e di nuovo quando i documenti cambiano; se la lettura non
  è finita, i documenti si vedono subito e i file si aggiungono quando
  arrivano, senza spostare la riga scelta con le frecce. Per i file conta il
  nome con l'estensione (`pdf` trova i PDF). Il gruppo ha un ordine fisso, a
  gradini, qualunque sia la pertinenza che dà l'indice:
  1. il file che si chiama proprio come si è scritto, con la sua estensione
     (`Esami.base`, `Capitolo 3.pdf`, `Spese.xlsx`) o con la coda del suo path
     (`Esami/Esami.base`, anche senza estensione: `Esami/Statistica esame`), di
     qualunque tipo;
  2. i nomi uguali a ciò che si è scritto (`Statistica esame`);
  3. i nomi che cominciano così (`Statistica esame avanzato`);
  4. gli altri nomi che lo contengono.

  Maiuscole e accenti non contano, come nella ricerca: `universita` trova
  «Università», e una `à` scritta come `a` più l'accento, come la scrive
  macOS, è la stessa `à`. Dentro un gradino i documenti
  vengono prima degli altri file (la nota `Capitolo 3` prima di
  `Capitolo 3.pdf`), e fra pari resta l'ordine di pertinenza dell'indice.
  Una nota trovata soltanto per un suo alias mostra l'alias, e a destra «alias
  di» col suo percorso.
  Tutto il gruppo dei nomi viene prima delle note che citano il testo nel
  contenuto. Due note con lo stesso nome in cartelle diverse portano accanto
  al nome, su un gettone, la cartella che le distingue: le ultime cartelle
  del path, quante ne servono (`Corsi` e `Esami`; `Università › Corsi` e
  `Lavoro › Corsi`), «radice del vault» per una nota in cima al vault, e
  l'estensione se anche le cartelle sono le stesse. Un documento che non è una nota porta l'icona del suo
  formato, un file quella della sua specie (un libro per un PDF, un'immagine,
  una nota musicale, uno schermo per un video); una nota porta l'icona delle
  note. Ogni riga, non solo quelle dei file, ha davanti l'icona della sua specie
  (persona, comando, blocco, tasto; `#` per titoli ed etichette);
- **Nel testo**: le note in cui il testo compare nel contenuto, con l'estratto e
  il punto del primo riscontro (le note già elencate non si ripetono);
- **Titoli**: i titoli della nota aperta che contengono il testo;
- **Impostazioni**: da due caratteri in su, fino a quattro voci di configurazione
  che somigliano al testo. Invio apre la pagina delle Impostazioni su quella
  voce; Ctrl-Invio su un interruttore lo accende o lo spegne sul posto senza
  chiudere il lanciatore (su una voce che non è un interruttore apre le
  Impostazioni come Invio).

Un gruppo che non ha righe non compare. Un elenco lungo si ferma a 200 righe e
dice quante sono in tutto. Una sintassi di ricerca a metà (per esempio una
virgoletta aperta) si dice, senza fermare i gruppi che trovano qualcosa.

Quando non c'è niente, la frase dice perché e che cosa fare. Se il testo può
diventare il nome di una nota, la frase lo propone e sotto la frase c'è il
bottone **Crea la nota** (il suo tasto, `Maiusc-Invio`, lo dice la banda); se non può (per esempio è fatto
solo di barre), non propone niente. Mentre l'indice lavora, con una sintassi a
metà o con un guasto la frase dice quello, e non si crea niente.

## I gesti

| Tasto | Che cosa fa |
|---|---|
| Invio | apre la riga attiva qui, o esegue il comando, o inserisce il blocco |
| Ctrl-Invio (Cmd-Invio su Mac) | apre a lato, in un riquadro accanto a quello col fuoco |
| Trascinare la riga di una nota | la porta in una nota (un collegamento), sulle schede, nei segnalibri o fuori da Fub |
| Alt-Invio | apre una nota nella [sbirciata](editor-links.md#la-sbirciata); un altro file a lato |
| Maiusc-Invio | apre come Invio; quando la risposta offre di creare, crea la nota col nome scritto |
| Tab | mostra le azioni della riga attiva, se è una nota o una persona |
| Esc | dalle azioni torna all'elenco; altrimenti chiude il lanciatore |
| Ctrl Maiusc Invio | porta la domanda nel pannello Cerca, dove c'è una domanda |
| Backspace a campo vuoto | torna a Tutto |

Tab non cambia modo: mostra le azioni. Le azioni di una nota sono **Apri qui**,
**Apri a lato**, **Sbircia**, **Rinomina** (il comando del kernel `note.rename`, col suo
tasto), **Sposta in…** (lo stesso elenco delle cartelle del menu dell'albero),
**Copia il link**, **Appunta** (o **Togli dagli appunti**, se è già appuntata).
Scrivere nel campo lascia le azioni e torna all'elenco.

**Crea la nota** fa quello che fa Maiusc-Invio. Al telefono, dove non c'è una
tastiera, il lanciatore ha in fondo un piede coi bottoni di chi tocca: sulla riga
di una nota o di una persona **Azioni**, che fa quello che fa Tab, e in Tutto
con una domanda **Apri nel pannello**, che fa quello che fa Ctrl Maiusc Invio.
Questi bottoni non sono fermate del Tab. Al telefono l'anteprima non c'è.

### Maiusc-Invio e le note nuove

Maiusc-Invio, o **Crea la nota**, crea una nota solo quando la risposta che si
vede lo offre: nessuna riga da scegliere, l'indice fermo, nessuna sintassi a
metà e nessun guasto. La nota nasce nello spazio attivo, col nome scritto, e il
fuoco va nell'editor; senza uno spazio attivo nasce nella cartella delle nuove
note ([Destinazione delle nuove note](vault-operazioni.md#destinazione-delle-nuove-note)).

Senza risultati, in Tutto il lanciatore dice «Niente con «x».» e, sotto, che
cosa fanno i tasti: «Maiusc-Invio crea la nota «x»; > cerca fra i comandi.».
Quando il testo non può essere un nome resta solo la parte dei comandi.

- Un percorso (`Aree/Eventi/Idea`) crea la nota in quella cartella, e le
  cartelle che mancano nascono con lei: un percorso conserva la sua cartella.
  Le barre in testa, quelle doppie e i segmenti `.` si tolgono; un segmento
  `..`, una barra in coda (che nomina una cartella e non una nota) o un segmento
  nascosto (`.obsidian/…`) non propongono niente.
- Un nome che il file non accetta (barra rovescia, due punti, caratteri di
  controllo) si corregge da solo, segmento per segmento: quei caratteri
  diventano spazi. Il nome proposto è quello che la frase mostra.
- Un nome già preso non crea una seconda nota: apre quella che c'è e lo dice.
  Per un percorso conta il percorso intero: una nota con lo stesso nome in
  un'altra cartella non lo ferma.
- Mentre la risposta non è ancora arrivata, Maiusc-Invio non crea niente: aspetta
  che si veda la risposta. Vale anche per la risposta che si rifà quando i
  documenti cambiano: la nota che l'indice ha appena trovato non nasce doppia.
  Mentre si scrive, **Crea la nota** resta al suo posto ma non crea.

### Quando i documenti cambiano

Se una nota nasce, si cancella o si rinomina mentre il lanciatore è aperto, un
elenco che mostra note si rifà con la stessa domanda (e si rileggono i file):
la nota sparita esce dall'elenco e dall'anteprima, una ricerca che non trovava
niente trova la nota arrivata nell'indice. La riga scelta con le frecce resta
scelta, se c'è ancora; altrimenti la scelta è la prima riga. Un Invio dato
mentre l'elenco si rifà vale per la riga su cui era; se quella è sparita, non
apre niente. Le azioni aperte non si rifanno: l'elenco si rifà quando ci si
torna. Se i documenti cambiano mentre una risposta è in arrivo, la domanda si
ripete appena arriva.

### Riga e Aiuto

Il modo Riga legge la riga e la colonna, e porta il cursore nel punto della nota
aperta. Vale solo per una nota di testo.

Il modo Aiuto elenca i comandi che hanno un tasto. Il tasto è quello che vale
adesso, anche quello cambiato dall'utente nelle impostazioni. Invio non fa
niente: serve a leggere.

## L'anteprima

Quando la finestra è larga abbastanza (almeno 960 × 560 px), a destra
dell'elenco c'è l'anteprima della riga attiva, in ogni modo tranne Riga.
Cambia con la specie della riga:

- **una nota** (o una persona) è un piccolo foglio, descritto qui sotto;
- **un comando** è un quadratino d'accento con la sua icona, il nome, che cosa
  fa (o perché ora è spento), e sotto la scorciatoia, che cosa tocca (un
  comando che non si annulla lo dice col segno d'avviso) e il gruppo in cui sta;
- **un blocco** è il quadratino con l'icona del blocco, il nome, e sotto la
  sintassi che lo scrive a inizio riga (o la sua scorciatoia) e dove finisce:
  dov'è il cursore, nella nota aperta;
- **un'etichetta** dice quante note la portano, **un titolo** il suo livello e
  la nota in cui sta, una riga d'**aiuto** il tasto;
- **un'impostazione** dice che cosa regola, il gruppo in cui sta e il valore
  che ha ora, con il tasto che la cambia sul posto se è un interruttore;
  **un workspace** quanti riquadri e quante schede riapre.

Il foglio della nota è rialzato,
in una colonna di 288 px; sotto il foglio c'è la cartella della nota (niente
per una nota in cima al vault) e «modificata …», l'ora dell'ultima modifica
detta come altrove. Segue le frecce, ma aspetta una pausa
breve (90 ms) prima di chiedere la nota: chi scorre in fretta non fa partire una
resa per ogni riga. La data si chiede insieme alla resa, all'elenco della
cartella della nota, una volta per nota finché il lanciatore resta aperto; se
non arriva resta la sola cartella. Mentre la resa nuova arriva resta quella di prima; se tarda,
si attenua. Una nota che non si riesce a rendere lo dice nel riquadro. Un file
che non è un documento (un PDF, un'immagine) non ha una resa: il riquadro lo
dice senza chiederla.

## Dove sta

Il codice è in `apps/client/src/shells/scrittoio/launcher/`:

- `model.ts`: i modi, il prefisso, il gesto di apertura;
- `sources.ts`: che cosa elenca ciascun modo;
- `settings-mode.ts`: il modo `,` delle impostazioni (lettura, ricerca, anteprima e commutazione sul posto);
- `workspaces-mode.ts`: il modo `|` dei workspace salvati (salva la disposizione corrente; carica con avviso «Annulla» che ripristina i riquadri, le cartelle aperte dell'albero, lo spazio attivo se esiste ancora, visibilità e larghezza dei pannelli laterali, il pannello attivo, ordine e icone nascoste della rail e il workspace corrente di prima, e non agisce più appena la disposizione cambia di nuovo o si lascia o si cambia vault; rinomina sul posto; anteprima `.wsv-card` dei riquadri);
- `actions.ts`: che cosa fa una riga scelta, le azioni di Tab, la creazione;
- `commands.ts`: i comandi che aprono il lanciatore;
- `preview.ts`: l'anteprima;
- `launcher.ts`: il disegno, i tasti (pubblicati sulla porta dei suggerimenti,
  `editors/core/hints.ts`, che la riga dei suggerimenti mostra) e la gara fra le risposte.

Le parole sono in `i18n/catalog-it-cornice.ts` (e `catalog-en-cornice.ts`), con la chiave `launcher.*`.

I nomi e le descrizioni dei comandi del nucleo li scrive chi dichiara il
comando: una chiave (`Text::key`) nel catalogo del suo bundle, che il kernel
risolve nella lingua di chi guarda. Il presidio è
`crates/fub-host/tests/commands_in_two_languages.rs`: monta l'host vero in
italiano e in inglese e vuole che ogni testo dell'elenco cambi con la lingua,
salvo le parole uguali nelle due lingue (nomi di formati e servizi, «Template»,
«Link») e i nomi dei formati di «Esporta», che il contratto porta ancora come
testo fisso (`ExportTarget::name`).

La descrizione di un parametro è la riga sotto il suo campo, nel dialogo che
la palette apre («Nuova lavagna», «Nuovo documento»): si scrive come una frase
per chi riempie il campo, sul modello di «Nome della Base, accanto alla nota».
Lo stesso presidio rifiuta, nelle due lingue, i modi della riga di comando:
backtick, la parola «path» e «Assente =» (o «Absent =») per dire cosa succede
a un campo vuoto.

Il campo obbligatorio che chiede su quale documento agire (il parametro `doc`)
parte dal documento aperto nel riquadro col fuoco. Se è il primo campo il suo
testo è già scelto, e scrivere lo sostituisce. Gli altri campi che chiedono un
documento, come la destinazione, restano vuoti.

Un comando rifiutato lascia aperta la palette e dice il motivo in fondo al
modulo o al piano, una volta sola. Se la palette è stata chiusa prima della
risposta, il motivo arriva come avviso.

## Limiti

- Il modo Persone elenca le persone, non i giorni.
- Il modo Aiuto elenca i comandi che hanno un tasto, non quelli del punto in
  cui si è: quelli li dice la [riga dei suggerimenti](editor-writing.md#la-riga-dei-suggerimenti).
- Dal lanciatore non si apre una nota in una finestra nuova: quella resta nel
  menu della scheda e in quello dell'albero.
- L'anteprima di un comando dice il gruppo, non il menu dell'app in cui sta: il
  registro dei comandi non lo sa.
