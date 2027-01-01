# Esporta in PDF

Lo spazio «Esporta in PDF» mostra le pagine vere di una nota Markdown prima
di esportarle: come vanno a capo, dove cade ogni interruzione, che cosa sta
nella testata e nel piè di pagina. Vive in
[`apps/client/src/export/`](../../apps/client/src/export/); le pagine le
taglia l'impaginatore della stampa (`PrintPaginator` in
[`paginate/slices.ts`](../../apps/client/src/export/paginate/slices.ts)),
le regole del profilo sono quelle del core (`fub-markdown`, il `Profilo` di
stampa).

## Come si apre e come si chiude

- Dal menu «…» del riquadro di una nota, «Esporta in PDF…». Su una nota
  Markdown la voce prende il posto di «Stampa», che sta nella barra dello
  spazio («Stampa…»); la lavagna tiene «Stampa».
- Dallo stesso menu, «Esporta ▸ PDF…», accanto all'HTML.
- Dallo spazio comandi (Ctrl O), «Esporta in PDF…»
  (`shell.doc.export_pdf`), sulla nota del riquadro attivo.
- All'apertura la nota si salva; lo spazio copre il riquadro e la banda di
  stato, che restano inerti sotto, e tace anche «Vai all'editor».
- Lo spazio è un dialogo modale sotto la barra del titolo, che resta viva
  per il puntatore (i controlli della finestra): il Tab non ci esce,
  dall'ultimo comando torna al primo. I menu aperti dallo spazio (i
  profili, il clic su un blocco) si montano dentro il dialogo, dove si
  cliccano e si raggiungono coi tasti.
- «Torna alla nota» o Esc chiude lo spazio e rimette il fuoco dove stava
  prima, se c'è ancora. Chiudere il riquadro chiude anche lo spazio.

## Più note in un PDF

- Dal tasto destro su una cartella dell'albero, «Esporta in PDF…»: le note
  Markdown della cartella e delle sue sottocartelle, nell'ordine
  dell'albero (la pagina della cartella per prima, poi le sottocartelle,
  poi le note), anche quelle delle cartelle chiuse.
- Dal tasto destro su più note scelte insieme, «Esporta in PDF…»: le note
  nell'ordine in cui si sono scelte.
- Lo spazio è lo stesso: la barra dice il nome della cartella (o «Note
  scelte») e quante note sono, e «Torna alle note» lo chiude. Ogni nota è un
  capitolo: comincia su una pagina sua, col suo nome in testa. L'indice è
  uno solo, per tutto il PDF.
- «Esporta» passa dalla stampa del sistema (vedi
  [Comportamenti](#comportamenti)): i collegamenti fra le note restano
  scritti, ma nel PDF non portano alla nota, e i segnalibri ci sono solo se
  li fa la stampa del sistema.
- Una nota che non si legge resta fuori, e un avviso la nomina; i file che
  non sono note Markdown (disegni, fogli) restano fuori, e un avviso lo
  dice. Oltre 500 note lo spazio non si apre e chiede di esportarne meno.
- Le note si salvano all'apertura e si seguono come una nota sola: una
  nota che cambia in un riquadro rifà le pagine.
- Si parte sempre da «Di serie», e il menu del profilo offre solo quello; il
  frontespizio non porta le proprietà di una nota, e le pagine dei PDF
  incorporati non si mettono in fondo.
- Il comando del core che ci mette collegamenti e segnalibri, `pdf.write_book`
  ([il formato](../reference/pdf-export-format.md#più-note-in-un-pdf)), lo
  spazio non lo usa.

## Che cosa c'è

- **La barra in alto**: «Torna alla nota», il nome della nota, lo zoom
  (−, percentuale, +), le tre viste (Una, Due, Tutte), il profilo, «Stampa…»
  ed «Esporta». Nella vista Tutte un clic su una pagina la apre in Una.
- **Le pagine** su un fondo neutro, nei colori del tema di stampa. Si
  riempiono solo le pagine vicine a quelle visibili: una nota lunga non
  costruisce tutte le copie insieme.
- **Le dieci sezioni** a destra: Tema, Colori, Caratteri, Pagina, Testata e
  piè di pagina, Frontespizio e indice, Contenuto, Diagrammi, Interruzioni di
  pagina, Uscita. La testa chiusa dice ciò che vale ora («A4 verticale»,
  «Titolo, Pagina»).
- **L'Uscita** sceglie le pagine («1-3, 5», o tutte), le immagini (Piene, o
  Alleggerite per un file più piccolo), il PDF accessibile e il PDF/A.
- **La banda** in basso: le pagine, il formato, i margini, i segnalibri e il
  tempo dell'impaginazione. Il numero di pagine si annuncia a voce solo
  quando cambia.

## Tema e Colori

I temi di stampa e i loro colori vivono in
[`export/themes.ts`](../../apps/client/src/export/themes.ts); le due
sezioni in [`export/sections/theme.ts`](../../apps/client/src/export/sections/theme.ts)
e [`export/sections/colors.ts`](../../apps/client/src/export/sections/colors.ts).

- **Otto temi**: Fub, Classico, Relazione, Rivista, Accademico, Quaderno,
  Essenziale, Notte. Ognuno porta gli undici colori, i caratteri dei titoli
  e del testo, il corpo, l'interlinea, la scala dei titoli e l'impostazione
  (colonne, giustificato, rientro o spazio fra i paragrafi, titoli centrati
  o numerati). Un tema che questa versione non conosce si legge come Fub.
- Passare su un tema lo mostra sulle pagine senza sceglierlo; uscendo
  tornano le pagine di prima. Un clic lo sceglie.
- **Undici colori**: carta, testo, titoli, accento, link, testo secondario,
  linee, evidenziato, riquadri, codice, intestazioni di tabella. Una riga
  aperta offre i tondi pronti, un selettore libero e il codice a mano
  (`#rgb` o `#rrggbb`, come il core). Un codice scritto male non entra: la
  riga lo dice e resta il colore di prima; Esc nel campo rimette il colore
  com'era. Passare su un colore contorna sulle pagine i punti che lo usano.
- **Il contrasto** del testo sulla carta si ricalcola a ogni colore e avvisa
  sotto 4,5 a 1; l'accento avvisa a parte sotto 3 a 1.
- Ciò che cambi tu resta cambiando tema: la riga dice «tuo» e torna al
  colore del tema da sola; «Togli le regolazioni tue» le toglie tutte.
- **Bianco e nero** fa grigio ogni colore e, con un filtro sulla pagina,
  anche ciò che i colori non raggiungono (un diagramma colorato,
  un'immagine). **Risparmia inchiostro** dà carta bianca e niente fondi
  pieni: un fondo uguale alla carta prende il filo delle linee.
- Un colore cambia solo variabili dell'aspetto e non rifà l'impaginazione;
  il tema la rifà solo se cambia le misure (caratteri, colonne). Le pagine
  si stampano coi colori del tema anche quando l'app è scura: il tema
  dell'app cambia solo la cornice dello spazio. Notte stampa davvero su
  carta scura, col codice e il testo colorato schiariti.
- Sulla pagina i blocchi vestono la carta, non la Lettura: tutto si misura
  sul corpo del tema; i titoli nel carattere dei titoli, col loro spazio
  sopra e sotto; il richiamo sul fondo dei riquadri con un filo d'accento a
  sinistra e il titolo nell'accento, senza bordo né cerchietto del tipo; il
  compito con una casella piccola quanto il corpo; la voce di un elenco
  puntato col pallino nell'accento, quella di un elenco numerato col numero
  nel testo secondario; la tabella larga quanto la colonna, coi fili che si
  toccano, nel carattere dei titoli
  ([`skin/export-pagina.css`](../../apps/client/src/theme/scrittoio/skin/export-pagina.css)).
  Il PDF esce così: il pallino e il numero sono elementi veri della pagina
  ([`content/lists.ts`](../../apps/client/src/export/content/lists.ts)),
  perché il PDF si scrive da ciò che la pagina contiene e un segno
  disegnato dal browser non ci arriverebbe.
- Gli a capo seguono la Lettura e la stessa impostazione, «Interruzioni di
  riga rigorose» (`editor.strict-line-breaks`): accesa, come di serie, un a
  capo singolo nel testo è uno spazio e le righe di un paragrafo si
  uniscono, come in CommonMark; spenta, ogni a capo resta un a capo, in
  Lettura e sulla pagina. Per un a capo che resti sempre, due spazi o una
  barra rovesciata a fine riga.

## Caratteri e Pagina

Le due sezioni vivono in
[`export/sections/fonts.ts`](../../apps/client/src/export/sections/fonts.ts)
e [`export/sections/page.ts`](../../apps/client/src/export/sections/page.ts);
le guide dei margini in [`export/guides.ts`](../../apps/client/src/export/guides.ts).

- **Il testo e i titoli** si scelgono fra i caratteri che Fub porta con sé
  (Newsreader, Literata, Hanken Grotesk, Inter; IBM Plex Mono solo per i
  titoli), ognuno scritto nel suo carattere, e fra quelli del vault: ogni
  file `.ttf`, `.otf`, `.woff` o `.woff2` del vault, raccolti in famiglie
  (il comando `pdf.vault_fonts`, vedi il
  [formato](../reference/pdf-export-format.md#i-caratteri)). Il PDF li
  incorpora tutti, e le pagine li mostrano come usciranno.
- Un carattere del vault che la licenza **non lascia incorporare** si vede
  barrato e non si sceglie: l'avviso dice perché, e il testo resta nel
  carattere del tema. Un profilo che lo nominava, o che nomina un carattere
  sparito dal vault, si legge nel carattere del tema e la sezione lo dice.
  Un carattere **senza corsivo** lo dice: il corsivo esce diritto, sulle
  pagine e nel PDF, mai un obliquo inventato.
- **Corpo** (da 8 a 14 pt), **interlinea**, **scala dei titoli**: cursori che
  rifanno le pagine mentre si trascinano. Poi i paragrafi staccati o col
  rientro, i titoli a sinistra o al centro, il testo giustificato, la
  **sillabazione** (nel testo, non nel codice né nelle tabelle) e i titoli
  numerati. Ogni scelta resta cambiando tema.
- **La pagina**: A4, A5, A3, Lettera o una misura propria (ogni lato da 50 a
  1189 mm: un numero fuori resta scritto in rosso, la frase lo dice e la
  pagina non cambia), verticale o orizzontale, una o due colonne.
- **I margini**: i tre pronti (Stretti, Normali, Larghi), i quattro numeri in
  millimetri, o le **guide** sul bordo del testo, che si vedono con la
  sezione Pagina aperta e si trascinano: la misura appare accanto al
  puntatore, le pagine seguono dal vivo, Esc rimette i margini di prima. Un
  margine va da 5 a 70 mm e lascia al testo almeno 30 mm: uno più largo
  diventa il più largo possibile e la frase lo dice.
- **Margini a specchio** per il fronte e retro: sulle pagine pari interno ed
  esterno si scambiano (e la guida di sinistra cambia il margine destro).
  **La filigrana**, al più 18 caratteri, attraversa ogni pagina in diagonale,
  appena accennata.

## Testata e piè, frontespizio e indice

- **Sei posti**: a sinistra, al centro e a destra, sopra e sotto la pagina.
  Un clic su un posto apre il menu: niente, il titolo della nota, la sezione
  in corso, la data, la pagina, «pagina di pagine», l'autore (la proprietà
  `autore` o `author`), il percorso nel vault o un testo tuo, che si scrive
  nel campo sotto i posti. Testata e piè stanno nei margini e usano i
  caratteri dei titoli e il testo secondario del tema di stampa.
- La **sezione** è il Titolo 1 o 2 in corso in cima alla pagina, o quello
  con cui la pagina comincia; prima del primo titolo il posto resta vuoto.
- **Filo sotto la testata** (acceso di serie), **prima pagina senza
  testata**, **numeri romani** per frontespizio e indice: con i romani la
  nota riparte da 1, senza il frontespizio e l'indice si contano solo nel
  totale delle pagine. A specchio, nelle pagine pari sinistra e destra si
  scambiano.
- **Il frontespizio** ha l'icona della nota, il titolo, le prime quattro
  proprietà nell'ordine del file, l'autore e la data, con il filo d'accento sul bordo; non ha
  testata né piè e non si numera. Con il frontespizio il titolo in cima
  alla nota esce dalle pagine. Il tipo della nota (`tipo: "[[Tipi/Libro]]"`)
  non è fra le proprietà; un `tipo` che non nomina un tipo di Fub
  (`tipo: cliente`, scritto come in Obsidian) è una proprietà come le altre,
  e si vede ([le convenzioni delle note](../reference/note-conventions.md)).
- **L'indice** arriva fino ai Titoli 2 o anche ai 3 e porta i numeri che le
  pagine stampano davvero: si impagina in due passi (prima con il numero più
  largo, poi con quelli veri, finché le sue pagine non cambiano più). Un
  indice lungo va su più pagine; una nota senza titoli non ha indice.
  Finché l'impaginazione non è finita i numeri che mancano sono «…».
- **I segnalibri** del PDF seguono i titoli; la banda dice quanti sono.
- Cambiare testata, frontespizio o indice ridisegna i fogli senza rifare
  l'impaginazione della nota; il testo tuo segue mentre si scrive.

## Contenuto e Interruzioni

Le due sezioni vivono in
[`export/sections/content.ts`](../../apps/client/src/export/sections/content.ts);
ciò che ogni scelta fa sulle pagine in
[`export/content/`](../../apps/client/src/export/content/), un modulo per
specie di blocco. La resa per la stampa si monta una volta: prima di ogni
misura il contenuto la cambia secondo il profilo, dopo la rimette com'era.
Un blocco aggiunto (le proprietà, una riga di provenienza) non sposta le
identità degli altri.

- **Proprietà** sotto il titolo: nessuna, in evidenza (le prime quattro,
  senza icona, copertina ed etichette) o tutte. Arrivano dall'indice dopo la
  resa; senza l'indice la pagina esce senza.
- **Commenti**: no, nel margine o in fondo. Ogni passo commentato prende un
  numero; i commenti di seguito sono una discussione sola. Nel margine la
  nota dice il primo nome, il testo e quante risposte, accanto al suo
  paragrafo (a destra; a specchio, sulle pagine pari a sinistra, dove passa
  quel margine); con due colonne o un margine sotto i 22 mm va in fondo. In
  fondo, sotto il titolo «Commenti», ogni messaggio col nome e la data. Un
  commento in una cella di tabella ha il numero nella cella. La resa per la
  stampa del core porta i commenti in `<template class="comment-note">`, che
  il sanificatore toglierebbe: prima di montarla lo spazio ne fa segnaposti
  vuoti col solo testo in `data-text` (`inertComments`).
- **Link** colorati, sottolineati o come il testo; **tabelle** a linee, a
  righe alterne o a griglia. Cambiano solo l'aspetto, non l'impaginazione.
- **Compiti fatti**: si mostrano o si tolgono, coi passi che tengono dentro.
- **Ripiegabili**: tutti aperti, o chiusi col solo titolo.
- **Note riportate**: svolte, con sotto la riga «da Cartella / Nota ›
  Sezione». Una nota che riporta sé stessa (o troppo in profondità) non si
  svolge e la riga dice perché.
- **Schede vive**: l'anteprima col nome, solo il nome, o per un PDF tutte le
  sue pagine in fondo (al più 200; la riga al posto della scheda dice dove
  sono, quella dopo l'ultima quante restano nel file). Un PDF che non si
  legge esce con l'anteprima.
- **Basi**: si distendono senza la barra e la ricerca, con sotto «Base ·
  vista · n righe»; si misurano come una tabella, così una Base di mille
  righe continua pagina dopo pagina. Se una tarda oltre 15 secondi un avviso
  lo dice, e lo spazio continua ad aspettarla finché è aperto.
- **Codice numerato**: un numero per riga del sorgente, fuori dal testo.
- **Interruzioni**: una pagina nuova a ogni Titolo 2 o a ogni separatore, e
  l'intestazione delle tabelle lunghe ripetuta in cima a ogni pagina (di
  serie). Spenta, l'intestazione resta solo all'inizio.

## Il clic sulla pagina

Un clic su un blocco delle pagine (non nella vista Tutte) apre le sue
regolazioni, con in testa la specie del blocco («Paragrafo», «Titolo 2»,
«Diagramma»…); il blocco resta contornato finché il menu è aperto. Un clic
sulla testata o sul piè apre la sezione Testata. Il codice sta in
[`export/block-actions.ts`](../../apps/client/src/export/block-actions.ts).

- **Comincia qui una pagina nuova** scrive nella nota, sulla riga prima del
  blocco, `<!-- pagina -->` (vedi
  [le convenzioni della nota](../reference/note-conventions.md#interruzione-di-pagina));
  su un blocco che ce l'ha già la voce è spuntata e la toglie. L'avviso che
  lo dice ha «Annulla», che riporta la nota com'era se nel frattempo non è
  cambiata. Le pagine si rifanno quando la nota si è salvata. La pagina
  nuova vale sempre, anche con il separatore che disegna la sua linea.
  - Con la nota in sola lettura la voce è spenta e dice perché.
  - Su un blocco già in cima a una pagina la voce dice che così ci resta
    anche se il testo prima cambia.
  - Dentro un elenco la pagina nuova comincia solo prima dell'elenco: la
    prima voce la mette lì, le altre hanno la voce spenta.
  - Se la nota è cambiata dopo che le pagine sono state fatte, non si scrive
    e un avviso chiede di riprovare quando le pagine si sono aggiornate.
- **Lascia fuori dal PDF** toglie il blocco dalle pagine, senza toccare la
  nota; l'avviso ha «Rimetti». La sezione Contenuto conta i blocchi
  lasciati fuori nella testa e ha «Rimetti i N blocchi lasciati fuori». Il
  blocco si riconosce dai titoli sopra di lui e dal contenuto: se la nota
  cambia altrove resta fuori, se il blocco stesso cambia torna nel PDF e un
  avviso lo dice. Per ora vale finché lo spazio è aperto: la memoria della
  nota ([il formato](../reference/pdf-export-format.md)) non passa ancora
  dal client.
- **Lo stile di questo diagramma**, sul diagramma: «Come gli altri», «Segue
  il tema» o uno dei quattro stili con il fondo (vedi [Diagrammi](#diagrammi)).
- **Regola: …** apre la sezione che regola quella specie di blocco:
  Caratteri per titoli, paragrafi, elenchi e citazioni; Colori per
  riquadri, codice e tabelle; Contenuto per compiti, ripiegabili e
  trasclusioni; Diagrammi per i diagrammi.
- **Vai al blocco nella nota** chiude lo spazio e porta il cursore al
  blocco.

Il titolo della pagina e i blocchi di una nota trasclusa non sono blocchi
della nota: il loro menu ha solo «Regola: …». In un PDF di più note il menu
non scrive nelle note e non porta nella nota.

## Diagrammi

La sezione Diagrammi decide come escono i diagrammi Mermaid della nota.
`%% stile:` nella nota non cambia: tutto sta nel profilo (`diagrammi`, i
colori `diagramma-*`).

- **Lo stile**, sei pulsanti con la miniatura nei colori che disegnano
  davvero: «Come nella nota» (lo stile di ogni diagramma, in luce chiara),
  «Segue il tema» (Armonia coi colori della carta di stampa) o uno dei
  quattro stili con il fondo (Acquerello, Aurora, Blueprint, Inchiostro).
  Passando su uno stile le pagine lo mostrano; uscendo tornano a quello
  scelto. La testa chiusa dice il nome dello stile.
- **Uno stile per un solo diagramma**: lo dà il clic sul diagramma nella
  pagina; vale per la posizione del diagramma fra quelli della nota (non
  per quelli di una nota trasclusa, che prendono lo stile di tutti). Quando
  ce ne sono, la sezione offre «Togli lo stile dato a N».
- **Quattro colori dati a mano**: nodi, decisioni, inizio e fine, linee.
  Ognuno ha una tavolozza di dodici inchiostri, un colore qualsiasi e il
  codice; un colore dato vince sullo stile, e la scritta sopra sceglie da
  sola fra chiaro e scuro. «tuo» segna i colori dati, il pulsante accanto
  torna a quello dello stile.
- **Fondo del diagramma**: spento, i quattro stili con il fondo perdono la
  carta colorata e stanno sulla carta della pagina.

Un cambio di stile, colori o fondo ridisegna i diagrammi della resa che c'è,
senza chiederla di nuovo al core; anche un tema in anteprima, per i
diagrammi che seguono il tema. Il bianco e nero vale anche per i colori
dati ai diagrammi. In un PDF di più note vale per ogni capitolo lo stile di
tutti: lo stile di un diagramma solo conta le posizioni dentro una nota.

### Sulla carta

- I diagrammi e le formule vanno nel PDF come vettori (`svg2pdf`, nello
  scrittore del core): la misura delle pagine (`export/probe.ts`, con
  `vectorOf` di `export/vectors.ts`) passa il disegno di un diagramma con i
  suoi colori scritti sugli elementi e le scritte come testo, che nel PDF
  si seleziona. Le radici e le frecce delle formule sono già SVG nella
  resa. «Stampa…», e «Esporta» dove passa dalla stampa, mandano gli
  stessi disegni.
- Un diagramma con un errore esce con l'ultimo disegno buono visto nello
  spazio; se non ce n'è uno, al suo posto c'è il riquadro «non disegnato»
  con il problema.
- Una formula o un diagramma più larghi della colonna si rimpiccioliscono
  per starci (una formula non sotto il 30%) e una riga piccola sotto lo dice
  («formula al 64% per stare nella pagina»).

## I profili

Il pulsante del profilo nella barra apre il menu «Profili di esportazione»:

- «Di serie» («Built-in» in inglese), poi i profili del vault per nome, con una
  riga che lo riassume («il tema Relazione, A4»). Il segno sta sul profilo da
  cui si parte finché le regolazioni non ne escono; il pulsante dice allora «·
  modificato». Cambiare profilo con regolazioni non salvate le lascia, e un
  avviso offre «Annulla», che rimette il profilo di prima con loro. Un profilo
  il cui file non si legge è spento e lo dice; uno di una versione più nuova
  di Fub si usa ma non si salva né si rinomina.
- «Salva come profilo nuovo…» chiede un nome e ci salva tutte le
  regolazioni di adesso; il profilo nuovo vale in ogni nota del vault.
- Sul profilo scelto: «Salva in «nome»» (solo se le regolazioni ne sono
  uscite), «Copia il profilo…» e «Rinomina il profilo…».
- «Predefinito per il vault» e, su una nota che ha un tipo, «Predefinito
  per le note «tipo»»: il segno dice se il profilo scelto lo è; un clic lo
  accende o lo spegne. Il predefinito del tipo vale prima di quello del
  vault. Se il file di un predefinito non si legge, un avviso lo dice
  all'apertura e la voce lo riscrive.
- «Torna al profilo com'era» rimette le regolazioni del profilo scelto; un
  carattere del vault ancora in lettura non ci cade più sopra.

Ogni voce passa dai comandi del core (`pdf.profiles`, `pdf.profile_save`,
`pdf.profile_copy`, `pdf.profile_rename`, `pdf.profile_default`); un avviso
dice ciò che è cambiato, o perché no. I file stanno nel [formato](../reference/pdf-export-format.md#i-predefiniti).

## Esportare senza lo spazio

«Esporta questa nota col suo profilo» si chiede anche col comando
`pdf.export_note` (`note`, e se servono `profile`, `target`, `replace`), per
esempio da un agente col server MCP. Il PDF esce come dallo spazio, ma lo
spazio non si apre:

- serve l'app aperta sul vault, perché è lei che impagina la nota; senza,
  il comando risponde che bisogna aprirla;
- la nota, se ha modifiche non salvate, si salva prima;
- l'app la impagina fuori dallo schermo, con gli stessi fogli dello spazio
  (testata, frontespizio, indice), e il core scrive il PDF: un avviso dice
  che è cominciato, e il lavoro si segue (e si annulla) dal centro attività;
- senza `profile` vale il profilo predefinito del tipo della nota, poi
  quello del vault, poi «Di serie»; senza `target` il PDF va accanto alla
  nota, col suo nome. Un profilo nominato che non c'è è un errore che lo
  nomina;
- se qualcosa va storto (la nota non si salva, l'impaginazione fallisce, una
  Base tarda e il PDF esce senza) un avviso dice quale nota e perché, anche
  quando intanto si è aperto un altro vault: il PDF si scrive solo in quello
  della richiesta. Una nota che non c'è si nomina col suo percorso nel vault,
  mai con quello del disco.

`export.run` coi due id del vecchio PDF di solo testo, `importers.pdf.single`
e `importers.pdf`, passa una nota sola a `pdf.export_note` e risponde come lui
(anche l'errore che chiede l'app aperta); più note, o nessuna, sono un errore
che dice di chiederne una alla volta o di esportare una cartella.
L'opzione `with_meta` non ha più effetto: le proprietà le decide il profilo.

## Comportamenti

- Mentre si trascina un controllo le pagine si rifanno «dal vivo», il pannello
  no; finché il puntatore è giù aspetta, così il clic dopo un campo scritto vale.
- Se la nota cambia in un altro riquadro, lo spazio la risalva e rifà le
  pagine dopo una pausa breve (400 ms). Se la resa nuova fallisce, l'errore
  si dice e restano le pagine di prima, che si finiscono di impaginare e
  seguono ancora le regolazioni.
- Aprire un altro vault chiude lo spazio; l'avviso di un PDF già salvato apre
  sempre quello del suo vault.
- «Stampa…» (o Ctrl P nello spazio) aspetta l'impaginazione finale, coi pezzi
  che arrivano dopo la resa (proprietà, Basi, pagine dei PDF incorporati), e
  manda al sistema le stesse pagine che si vedono. «Esporta» aspetta così.
- Una nota che non si riesce a salvare non si stampa e non si esporta: un
  avviso lo dice, invece di far uscire il testo di prima.
- «Esporta» su una nota scrive il PDF nel vault (`export/save.ts`):
  - un dialogo della shell, «Salva il PDF», chiede il nome del file (di
    serie quello della nota, con `.pdf`) e la cartella del vault: di serie
    l'ultima scelta in questa sessione, se c'è ancora, altrimenti quella
    della nota. Un nome vuoto o con `/` o `\` si dice sotto il campo; un
    nome che il core rifiuta riapre il dialogo col motivo;
  - un PDF che c'è già si sostituisce solo dopo «Sostituisci»; senza
    conferma si torna al dialogo;
  - le pagine misurate vanno a `pdf.write_pages`, che accoda un lavoro del
    core: un avviso dice che è partito e il centro attività lo mostra col
    nome del file;
  - alla fine un avviso dice «PDF salvato in «percorso»», con «Mostra nella
    cartella» e «Apri»; se al PDF manca qualcosa (immagini, disegni, lettere,
    un carattere, la struttura) lo dice. Un errore di scrittura (sola lettura,
    disco pieno) dice che cosa è successo; il core scrive il file con la
    scrittura atomica: un PDF che si sostituiva resta com'era, e lo dice.
- Dove il core non ha lo scrittore del PDF (senza la funzione disegno) e per
  più note, «Esporta» passa dalla stampa del sistema: prima un dialogo dice di
  scegliere «Salva come PDF», con «Apri la stampa» e «Annulla».
- Lo spazio si apre col profilo che vale per la nota: quello predefinito
  per il suo tipo, se c'è, poi quello predefinito del vault, poi «Di serie»
  (A4, margini 25/22/25/22 mm, titolo in alto a destra, «pagina n di m» in
  basso al centro).
- Sotto i 1040 px spariscono il nome della nota e il suggerimento della
  banda, e il pannello si stringe; sotto i 760 px (e sul telefono) il
  pannello va sotto le pagine, la barra tiene solo indietro, profilo,
  stampa ed esporta, la banda solo pagine e formato. Con il moto ridotto lo
  spazio entra senza animazione.

## Tempi

L'impaginazione della vista, misurata con
`node bench/interaction.mjs --only=impagina --rounds=5` in Chromium senza
schermo, su note sintetiche. Ogni numero è la mediana di cinque giri, fra
parentesi il più basso e il più alto; il carico è quello di `uptime` su 20
thread (PC fisso, Intel 13600KF, 2026-11-19). La resa del Markdown è compresa
nella prima pagina: nell'app la fa il core.

| Pagine | Prima pagina | Tutte | Pagina sotto gli occhi dopo i margini | Compito più lungo | Carico |
|---|---|---|---|---|---|
| 5 | 4,7 ms (4,1–6,7) | 4,9 ms (4,2–6,9) | 0,5 ms (0,4–0,7) | 0 ms | 15,6 |
| 50 | 31,1 ms (30,2–35,8) | 32,6 ms (31,3–37,9) | 4,7 ms (4,5–5,1) | 0 ms | 15,6 |
| 200 | 112,9 ms (110,1–125,2) | 121,6 ms (116,9–151,1) | 16,8 ms (9,3–19,4) | 109 ms (107–130) | 15,6 |

Il cambio di un colore non impagina di nuovo (0–0,1 ms in ogni giro). Il
budget del banco è 100 ms per la pagina sotto gli occhi (`PAGINATION` in
`apps/client/bench/interaction.mjs`).
