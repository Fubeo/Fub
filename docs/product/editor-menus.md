# Tasto destro, mini-barra e «/»

> **Per chi:** chi scrive e lavora negli editor di Fub e chi aggiunge un menu
> a una superficie.
> **Risultato:** sapere cosa offre il tasto destro in ogni editor, quando
> compare la mini-barra e come si usa il «/» nelle note.

## L'anatomia del menu

Nelle note il menu si chiude se il testo cambia mentre è aperto (da un altro
riquadro, dal disco): le sue voci valgono per il testo di quando si è aperto.

Il tasto destro, il tasto Menu o Maiusc+F10 aprono in ogni editor un menu con
le stesse parti, nello stesso ordine; una parte vuota non c'è.

1. **La testata**, in una riga: che cosa sta sotto il puntatore, con l'icona
   d'accento, la specie in grassetto e il nome, per esempio «Titolo 2
   Formula», «Link alla nota Media» o «Paragrafo La mostra apre il 20 marzo
   nella…» (le prime parole del paragrafo, al più 34 caratteri; «vuoto» su una
   riga vuota).
2. **La barra degli appunti**: Taglia, Copia e Incolla alla pari, su un fondo
   tenue, se almeno due si possono fare; con uno solo, «Incolla» è una voce
   come le altre.
3. **Le voci del posto**, nei loro gruppi.
4. «Formato ▸», soltanto dove non c'è la mini-barra.
5. «Dai componenti ▸», dopo le voci di Fub.
6. In fondo, in rosso, ciò che cancella.

Ogni voce sta in una riga sola: l'icona da 16 nel suo posto da 24 (d'accento
quando la voce è accesa), il nome e a destra, in grigio e in monospazio, la
scorciatoia o la freccia del sottomenu. La scorciatoia si scrive coi tasti
separati da uno spazio e coi nomi della tastiera italiana: «Ctrl K», «Ctrl
Maiusc V», «Canc»; a chi ascolta arriva com'è (`aria-keyshortcuts`). Fuori dai
menu (suggerimenti, spazio comandi) resta la forma «Ctrl+K». Una spiegazione
piccola, come «lo stesso blocco in più note», sta sotto il nome, in grigio e in
una riga sola, tagliata se non ci sta: la voce resta una riga, con la figura e
la freccia centrate, come nel prototipo della cornice. Accanto al nome
allargherebbe il menu. Su una voce con la scorciatoia la spiegazione la sente
soltanto chi ascolta. Una voce che offre
due o tre gesti col loro segno, come **Copia come**, li tiene nella riga
invece che in un sottomenu: tre tastini coi segni di Markdown, HTML e testo
senza formattazione. Accesa la riga, il nome del formato scelto compare
accanto («Copia come HTML»), ← e → cambiano formato e Invio copia; chi ascolta
sente il nome intero su ogni tastino. Con più scelte, o senza un segno
riconoscibile, resta il sottomenu.

Questa è la veste dei menu aperti dall'editor (il foglio, la sua vista, la
barra del formato, lo spazio «Esporta in PDF»: la classe `menu-editor`,
decisa in `ui/menu-origin.ts`), come `.pop .m` nel prototipo dell'editor. I
menu della cornice (l'albero, le schede, il menu di Fub, la barra di stato)
sono `.context-menu` del prototipo: angoli da 12, voci alte 32 con 9 px ai
lati, nome da 13 e scorciatoia nel carattere dell'interfaccia da 12.

Le parti del menu sono i pezzi della **lingua dei menu** del kit, gli stessi
che usano lo spazio comandi e il «/»:

- **la riga** (`kit/row.ts`): una linea sola da 34 px (38 nello spazio
  comandi), con la figura da 24, il nome che si taglia coi puntini, a destra
  la nota in grigio o la scorciatoia in monospazio, e la freccia di un
  sottomenu;
- **la tessera** (`kit/tile.ts`): affiancata, come le parti della barra degli
  appunti, o in pila, una figura in un quadrato da 40 px con gli angoli da 11
  e il nome sotto; senza icona, il quadrato porta un segno o la prima lettera
  del nome;
- **l'etichetta di un gruppo** (`kit/group-label.ts`): 11,5 px, quieta; per chi
  ascolta, il gruppo ha già il suo nome, o lo prende da lei.

Ogni pezzo ha gli stessi stati: acceso (la figura d'accento, sul fondo del
passaggio per la riga e sulla linguetta chiara e rialzata per la tessera
affiancata), premuto (la spunta d'accento al posto della figura, la linguetta
d'accento per la tessera affiancata, senza moto quando il movimento è ridotto)
e spento, che resta al suo posto e dice il perché. Chi fa scivolare una sua
pastiglia da un pezzo all'altro, come il menu, lo dichiara sul contenitore
(`markGlideHost`), e lì i pezzi non mettono il loro fondo. Il catalogo li
mostra nella scena `kit-lingua` del banco (`bench/kit.html?lingua`).

Le voci non scrivono i tasti per muoversi nel menu (frecce, Invio, Esc): li
mostra la riga dei suggerimenti, o il piede dei tasti del menu della maniglia.
Una scorciatoia con un modificatore, come Ctrl Invio, è un gesto e si scrive.

**La scelta è una sola**, fra la barra e l'elenco: la indica una pastiglia che
scivola da una voce all'altra, o nella barra una linguetta chiara e rialzata.
Il puntatore la sposta e quando esce dal menu resta dov'era; mai due cose
accese insieme. ↑ dalla prima voce sale alla barra, ↓ dall'ultima ci torna, ←
e → cambiano parte; senza la barra l'elenco fa il giro. Una parte della barra
o un formato premuti si fanno d'accento con la spunta, poi il menu si chiude e
il gesto si fa una volta sola.

Tutto il resto non ruba un posto: si trova **scrivendo**. Il piede, una fascia
tenue, dice «Scrivi per trovare altro»; scrivendo mostra ciò che si è scritto,
l'elenco tiene prima le voci del menu che corrispondono e poi, sotto «Altri
comandi», quelle che si trovano solo scrivendo. Backspace torna indietro, Esc
svuota la ricerca prima di chiudere il menu. Se non trova niente offre «Cerca
… fra tutti i comandi», con a destra il suo tasto.
Lì stanno Incolla senza formattazione (che ha anche Ctrl Maiusc V), i comandi
del vault dichiarati per il «/», Cerca nel documento, Cerca nel vault (sul
testo scelto), Seleziona tutto e le voci in più dell'editor. «Cerca
nel documento» c'è dove l'editor ha la sua barra di ricerca: note, documenti
di Word, codice; non su PDF, immagini, fogli e lavagne.

Il menu ⋯ delle altre superfici (disegni, PDF, fogli, lavagne) tiene coi
gesti del riquadro anche «Affianca la Lettura» e «Collega il riquadro» (o
«Scollega»), come il menu del pannello del simulatore: su una superficie
senza una Lettura da affiancare la prima resta grigia e dice che c'è soltanto
per una nota che ha una Lettura.

Ogni menu tiene al massimo nove voci e quattro gruppi al primo livello.
L'eccezione è il menu ⋯ di una nota, che ne tiene fino a diciassette in due
gruppi con il nome, Scrittura e Questa pagina, come il prototipo approvato
(con la Cronologia delle versioni, più Rinomina e Sposta in…, che le prove
con chi usa Fub cercavano lì): le
caselle e le scelte della scrittura stanno insieme e si cambiano senza
chiudere il menu. La spunta di una casella cambia subito; se la scelta non si
scrive (il disco non risponde, la nota non si riscrive più), torna com'era e un
avviso dice perché, così il menu non mostra mai una scelta che non c'è. Una voce che adesso non si può fare non c'è; resta grigia soltanto quando dice perché. Le parole sono quelle del lessico dei menu (`i18n/lexicon.ts`): «Togli
il link», «Apri con un'altra app», «Mostra nell'esploratore», «Incolla senza
formattazione».

Lo stesso lessico tiene le parole dei componenti, uguali nella pagina
«Componenti» delle impostazioni, nella scheda di un componente installato
(«Acceso», «Spegni il componente prima di toglierlo.», «Togli»), nel riquadro
di un file il cui editor è spento e nella riga di comando: Componente (non «Plugin», «Estensione», «Modulo»),
Accendi e Spegni (non «Abilita», «Disabilita», «Disattiva»), Serve a, Non serve
più, Togli, Tienili, Profilo, personalizzato, più avanti e solo come file. Le
voci di un componente spento non ci sono nei menu (barra laterale, «Nuovo» e
«Apri» dell'esploratore, menu dell'app, tasto destro); tornano quando si
riaccende, senza ricaricare. Un file di un componente spento si apre lo stesso,
«solo come file»: nome, dimensione, «Accendi …» e «Apri con un'altra app».

In una nota Markdown in scrittura le voci del posto sono:

| Sotto il puntatore | Voci |
|---|---|
| Testo | Incolla; Trasforma il blocco ▸, Inserisci un blocco… (`/`, sotto il blocco intero); Copia il link a questo punto |
| Selezione | la barra degli appunti; Commenta (Ctrl Alt M), Link… (Ctrl K), Copia come (i tre formati nella riga); Estrai in una nota nuova |
| Link alla nota | Apri, Apri a lato, Sbircia (Alt Invio), Anteprima; Copia il link, Modifica il link…, Togli il link |
| Link a un file (PDF, immagine, foglio, documento, disegno, lavagna, file qualunque) | la testata dice la specie («Link al PDF», «Immagine incorporata») e la prima voce la apre («Apri il PDF», «Apri l'immagine»); poi le voci del link alla nota |
| Link a una nota che non c'è ancora | testata «Nota che non c'è ancora»; Crea la nota (Alt Invio), Cerca nel vault; Copia il link, Modifica il link…, Togli il link |
| Link a un file che manca | testata «PDF che manca» (o la specie); «Non è nel vault» spenta, con il perché, Cerca nel vault; Copia il link, Correggi il link…, Togli il link. Niente Apri né Sbircia: non c'è niente da aprire, e il clic non crea una nota col nome del file |
| Indirizzo web | Apri nel browser, Copia l'indirizzo, Modifica il link…, Togli il link. Un indirizzo scritto da solo non ha un link da togliere |
| Immagine | Apri nel visore, Copia l'immagine, Copia il link, Larghezza ▸, Sostituisci l'immagine…, Apri con un'altra app, Mostra nell'esploratore. Se il file manca o l'immagine è del web, le voci di quel link e Sostituisci l'immagine… |
| Tag | Cerca le note con questo tag, Mostra nel pannello dei tag, Rinomina il tag ovunque…, Copia il tag |
| Persona (link a una persona) | Apri la nota di «Anna», Sbircia; Togli la menzione, che lascia il nome come testo |
| Commento | Apri la discussione, Risolvi (con l'avviso e «Annulla»), Copia il testo commentato |
| Scadenza di un compito (`📅`) | Cambia la data… (il calendario), Aggiungi un promemoria…; Togli la scadenza |
| Valore dal foglio | Apri il foglio su questa cella, Copia il valore, Ferma il valore com'è adesso (diventa testo e non segue più il foglio) |
| Scheda di un PDF | con un passo scelto Copia e Copia con la citazione; Estrai il passo nella nota (spento finché non c'è il motore dei PDF), Annota, Copia il link alla pagina; Apri in una linguetta, Mostra come ▸; Togli dalla nota |
| Scheda di un documento | Modifica qui, Apri in una linguetta, Mostra come ▸, Copia il link; Togli dalla nota |
| Titolo (anche sottolineato da `===` o `---`) | Copia il link al titolo, Piega la sezione (se sotto c'è qualcosa), Estrai la sezione in una nota, Livello ▸ |
| Elenco e attività | sull'attività Segna come fatta e Scadenza… (il calendario); Aumenta o Riduci il rientro, solo quando si può; Tipo di elenco ▸ |
| Blocco di codice | Copia il codice, Linguaggio ▸ (il titolo e le righe segnate restano), «Togli il blocco, tieni il testo» in fondo. In una citazione o in un elenco il codice si copia senza i `>` e i rientri. Con del codice scelto c'è la barra degli appunti; una selezione che esce dal blocco ha il menu della selezione |
| Tabella in Sorgente | Inserisci ▸, Sposta ▸, Ordina ▸, Elimina la riga e Elimina la colonna in fondo; anche senza le barre ai bordi e in una citazione |
| Righe delle proprietà (lo YAML in cima) | la barra degli appunti; Aggiungi, copia o svuota le proprietà. Titoli, elenchi e gli altri blocchi lì sono spenti, anche nella barra: romperebbero lo YAML |
| Parola sbagliata | le correzioni, Aggiungi al dizionario, Ignora in questa nota, Incolla |

La testata nomina la cosa: la persona, il testo commentato, la data per esteso,
il file con la cella o la pagina. Le schede hanno le voci del gruppo «Scheda»
della barra; in sola lettura non c'è niente che cambi il file.

Il tasto destro fuori dalla selezione porta lì il cursore; dentro, la lascia.
In Lettura il menu offre «Modifica qui», che porta il cursore nel punto
cliccato, «Copia il link a questo punto» e «Copia la nota come», coi tre
formati nella riga. Il tasto
destro su un link in Scrittura lascia il cursore dov'è, così la sintassi del link
resta nascosta. Aperto col mouse, il menu tiene il fuoco su di sé e niente è
acceso: la prima freccia sceglie la prima voce, o l'ultima con la freccia su.
Dal tasto Menu o da Maiusc+F10 il fuoco va subito alla prima voce, non alla
barra, e il menu si apre sotto il cursore, la cella o la scheda scelta senza
coprirli: dove sotto non c'è posto va sopra, poi a destra o a sinistra, e
solo se la finestra non ha posto da nessuna parte resta dentro di lei anche
sopra la cosa scelta.

Il menu nasce dal punto del clic in meno di un quinto di secondo. Testata,
barra e voci salgono dal basso una dopo l'altra, 15 ms l'una dall'altra, e la
riga della ricerca in fondo arriva con la decima: l'entrata intera dura meno
di mezzo secondo. L'icona della testata fa un piccolo salto. Il sottomenu
entra da destra in un quinto di secondo; chiuso con Esc o con un clic fuori,
il menu si stringe appena e sfuma. La pastiglia della voce accesa scivola da
una voce all'altra e sfuma quando nessuna voce è accesa; una scelta in riga o
una parte della barra degli appunti premuta fa un piccolo rimbalzo.

I menu a tendina (il «…» del riquadro, quelli della barra di formato e della
mini-barra) si aprono sotto il pulsante, larghi quanto le loro voci, e
scendono di 4 px mentre appaiono, come i pannelli, le anteprime dei link e il
menu del «/». La striscia del marchio entra allo stesso modo, ma di lato. Gli
avvisi salgono dal basso di 8 px. Col moto ridotto niente si muove e niente
sfuma, né in entrata né in uscita: menu, pannelli, avvisi, spazio comandi e
sbirciata ci sono e basta, e chiusi spariscono.

Su Linux il menu compare alla pressione del tasto destro, non al rilascio come
su Windows. Il rilascio che segue non lo chiude e non sceglie la voce che
capita sotto il puntatore: il menu resta aperto e una voce si sceglie con un
clic. Come nei menu di GTK, premere, scorrere fino a una voce e rilasciare la
sceglie, se il puntatore si è mosso di più di 4 px dal punto della pressione.
La guardia è una, sulla finestra (`ui/menu-release.ts`, montata dalla shell):
vale per ogni menu, anche aperto in un punto calcolato o fatto a parte come la
tendina degli strumenti, e dove nessun menu si apre il rilascio del tasto
destro non preme il pulsante sotto. Il clic sinistro fuori, Esc e la scelta di
una voce lo chiudono come sempre.

Dove Fub non ha un menu, il tasto destro non apre quello della WebView: resta
nei campi di testo, sul testo scelto, sul lettore audio e video e con
Maiusc+tasto destro, che dà sempre il menu del sistema.

## La mini-barra

La **mini-barra** è una fila compatta, scura di giorno e color foglio di
notte, con quest'ordine: «Trasforma» (come nel prototipo, il menu del blocco
della selezione, lo stesso della sua maniglia: «Trasforma in ›», «Colore ›»,
«Commenta», «Duplica» e il resto; con i blocchi spenti il menu «Trasforma in»
dello stile nella [barra di formato](editor-toolbar.md)), Grassetto, Corsivo,
Sottolineato, Barrato, Codice in riga, Link, Colore e «Commenta». Ogni
pulsante esegue l'azione della sua scorciatoia, con lo stesso passo
d'annullamento, e la sua didascalia dice la scorciatoia vera della persona
(Ctrl B, Ctrl K, Ctrl Alt M…). «Link» fa ciò che fa Ctrl K: il riquadro
del link («Inserisci un link») in Scrittura, il wikilink in Sorgente. In
Sorgente il wikilink va attorno alla selezione o alla parola, o vuoto al
cursore, mai altrove; un `[[]]` vuoto apre subito la scelta della nota (come
«Collega a una nota…» del prototipo), Esc la chiude e un altro Ctrl K toglie
il link. Il link
ha un nome solo, «Link», in mini-barra, menu, riquadro e barra di formato,
come il titolo del comando del registro; anche il pulsante «Link» della barra
di formato fa ciò che fa Ctrl K. «Colore» apre
le due righe dei nove [colori](editor-note-extras.md#i-colori), Testo e Sfondo; il colore già dato
alla selezione è segnato, e un clic lo toglie. «Commenta» apre il primo
messaggio della discussione sulla selezione, come Ctrl Alt M: su più blocchi
il commento va nel primo, nel codice o in una formula subito dopo il blocco.
Un pulsante che la nota non sa fare non c'è; in sola lettura sono tutti
spenti. Il puntatore non prende il fuoco, che resta al testo con la sua
selezione; da tastiera la fila è un punto di tabulazione con le frecce, ed
Escape torna al testo.

Sul testo scelto compare da sola, con la barra di formattazione compatta o
nascosta: sopra la selezione (sotto se sopra non c'è posto) e senza uscire
dalla finestra; mentre il suo menu Trasforma o Colore è aperto resta ferma.
Con la barra completa, che ha già tutti i pulsanti, no. Se si apre il menu
del tasto destro, la mini-barra ne prende la testa. L'impostazione
«Mini-barra di formattazione» (`editor.minibar`) sceglie fra `auto` (così),
`always` (su ogni selezione, anche con la barra completa), `menu` (solo col
tasto destro) e `off`. Le scene `mini-barra-*` del banco la
fotografano.

## Il «/» nel testo

Il **«/»** scritto a inizio riga o dopo uno spazio apre il pannello dei blocchi
sotto la riga: una colonna sola, larga 352 px, che copre poco testo. Se sotto
non ci sta intero si accorcia, e l'elenco o il passo scorrono dentro (con la
scelta delle frecce, la rotella e il dito: il fuoco resta nell'editor), fino a
300 px (le tessere, un gruppo di tre righe e il disegno); solo se sotto non c'è
neanche quello si apre sopra la riga. Segue il cursore mentre la nota scorre,
e si chiude se il cursore esce dalla parola. Non esce mai dall'area del
documento: testata, barra degli strumenti e barra della finestra restano
scoperte (`slashPlacement` in `editors/text/profiles/markdown/slash.ts`). Sul
telefono, sotto i 600 px o col dito, è un foglio a tutta larghezza in fondo
alla finestra, sopra la tastiera, con righe da 44 px. Vale in ogni modalità di
scrittura; il «+» della maniglia mette un blocco vuoto e ci apre il «/».

- **In alto, i sei più usati**, come tessere con l'icona e una parola: una
  parola del nome intero della riga, così tessera e riga non sembrano due
  comandi («Puntato» per «Elenco puntato», «Attività» per «Elenco di
  attività»; solo «Piega» resta più corta di «Ripiegabile»). In un
  vault nuovo: Attività, Titolo, Riquadro, Tabella, Base (con le Basi accese)
  e Scheda (`![[`), come il prototipo; senza Base, Puntato. L'uso li riordina: prima i Preferiti,
  poi i blocchi scelti di recente, poi l'ordine scritto; una voce nascosta lascia
  il posto alla seguente, e stili e comandi del vault non diventano tessere
  (`byUse` in `panels/slash/rank.ts`). Appena aperto, Invio mette la prima; ← e → le scorrono.
- **Sotto, tutti i blocchi per gruppo**, una riga ciascuno: icona, nome e a
  destra, in grigio, ciò che si scrive per farne a meno (`- [ ]`, `##`), o «›»
  per le voci che aprono un passo. I gruppi sono Testo, Elenchi, Blocchi,
  Codice e formule, Collegamenti e media, Persone e date, Stile, Pagina e Dal
  vault; i loro titoli restano in cima mentre si scorre. Testo apre con Testo, Titolo 1-3 e Citazione, Codice e
  formule con Formula e Formula in riga, i collegamenti col link a una nota
  (`PINNED_ORDER`). Tab salta al gruppo dopo (le tessere sono una tappa), Maiusc+Tab torna.
- **In fondo, il disegno** della voce scelta: una miniatura della forma del
  blocco, che cosa fa in una frase, come scriverlo senza menu e gli argomenti
  rapidi («Scrivendo `##` · anche `/h2`»). La stella mette la voce fra i
  Preferiti; «Nascondi dal menu» la toglie dal «/», e resta un comando.
- **I tasti** non stanno nel pannello: li dice la riga dei suggerimenti sotto il foglio, quando è accesa.
- **Trovare.** Scrivendo, l'elenco diventa uno solo, ordinato per
  pertinenza, con la parte trovata in evidenza, e in fondo «Cerca fra tutti i
  comandi». Con due lettere valgono gli inizi di parola, dei nomi in italiano
  e in inglese e dei sinonimi, e le iniziali («/ea» trova Elenco di attività);
  mai lettere sparse. Più parole valgono se ognuna è l'inizio di una parola del
  nome o dei sinonimi: Elenco di attività si trova anche con «/compito»,
  «/da fare», «/checkbox» o «/todo». Da tre lettere conta anche l'interno delle parole, da
  quattro si perdona un errore («/tabela» trova Tabella). Al massimo 12
  risultati. I comandi rapidi vanno in cima: «/tab 3x4», «/col 3», «/code
  py», «/h2», «/domani», «/20 marzo», «/fra una settimana», «/next friday»
  (i giorni in italiano e in inglese, a parole intere).
- **I passi.** Tabella (una griglia fino a 6 × 8), Colore (dieci testi e
  dieci fondi, col nome), Riquadro (la galleria dei tipi), Incorpora (le
  note, poi una sezione), Blocco di codice (i linguaggi) e Diagramma (i modelli Mermaid) si scelgono
  nello stesso riquadro, sotto una testata col nome del passo; ⌫ o Esc tornano
  all'elenco. Finché il passo è aperto il «/nome» resta nel testo; Invio
  sceglie la voce accesa del passo e la mette al suo posto. Nella galleria dei diagrammi chi scrive subito il sorgente
  (`flowchart TD`) lo scrive in un recinto `mermaid` vuoto. Una tabella
  appena messa prende il fuoco sulla prima intestazione: si scrive nella
  cella. I venti colori non sono voci del «/»: stanno sotto «Colore ›» e
  si trovano scrivendo («/blu»). Su una riga che resta vuota il colore
  scelto aspetta la prima lettera, come Ctrl+B: si scrive già colorato, e
  se il cursore esce o si preme Esc senza scrivere non resta niente nel
  file ([i colori](editor-note-extras.md#i-colori)). Il passo parte dal primo
  colore che si può dare, mai da «Predefinito»; il colore che il testo ha già
  è spento. Un secondo «/Colore» subito dopo, o dentro una riga già
  colorata, apre il menu anche se il «/» segue il tag nascosto del colore, e
  cambia quel colore invece di metterne un altro dentro.
- **Link a una nota** non ha un passo: scrive `[[]]` col cursore dentro e apre
  l'elenco delle note, come «[[» scritto a mano, che è ciò che fa il
  prototipo. Il prototipo lascia «[[» aperto; l'app chiude la coppia come
  chiude ogni parentesi scritta, finché la chiusura automatica è accesa.
- **Niente trovato.** Il pannello resta aperto e lo dice («Nessun blocco per
  «qwerty».»); la sola riga, accesa, cerca fra tutti i comandi, con Invio o
  Ctrl+/. Esc lascia il testo com'è.
- **Con una selezione** il «/» apre «Trasforma»: niente tessere, solo ciò che
  cambia le righe scelte, e il disegno in fondo dice il dopo.

Scegliere una voce toglie il «/…» e applica il blocco come una sola modifica:
un Annulla fa tornare il testo scritto. Dopo del testo il blocco nasce sulla
riga sotto; in una tabella scritta in Sorgente nasce sotto tutta la tabella, dopo una riga vuota. In una citazione o in una voce vuota il blocco di codice nasce
dentro; formula e ripiegabile prendono il posto della voce. Un blocco di testo lo dice con un avviso («Citazione» al posto della riga
vuota. Senza menu: `>`», con la scorciatoia in codice come nel prototipo); Data scrive «@»; Formula e Formula in riga aprono il
campo a fuoco ([le formule](editor-math.md#una-formula-nuova)). «e/o», «24/09» e gli indirizzi non lo
aprono, né dentro codice, link e formule.

Esc chiude il pannello e lascia il «/…» scritto, come nel prototipo; scrivendo
dopo, quel «/» resta testo. Un altro «/» battuto subito dopo il «/» lasciato
(senza niente in mezzo) non scrive «//», che non aprirebbe niente: riapre il
pannello su quel «/», e la riga resta con un «/» solo. «//» si scrive col
pannello aperto: il secondo «/» lo chiude e resta testo.

Le impostazioni, in Editor: «Menu «/» nel testo» (`editor.slash`) lo spegne;
`editor.slash.hidden` elenca gli id delle voci nascoste; `editor.slash.sections`
ordina i gruppi (quelli non detti seguono nel loro ordine). I blocchi sono
dichiarati da `fub.formatting`: spento il plugin, il «/» offre soltanto i
comandi del vault, senza tessere. Ogni voce resta un comando del registro, con
i suoi parametri (`markdown.table` con `rows` e `cols`). Fa eccezione «Base»
(`markdown.base`), un'azione dell'editor che crea un file prima di scrivere.

### Una Base dal «/»

«Base» (`/base`, o la tessera dopo «Tabella») crea una
[Base](bases.md) accanto alla nota e la mette al posto della riga. C'è con la
componente delle Basi accesa e in una nota che si può scrivere.

Passa da `base.create`, come la palette e i menu «Nuovo»: il nome proposto,
il file e il suo testo sono gli stessi di «Nuova Base» nella cartella della
nota.

1. Chiede il nome, di serie quello che il comando darebbe: «Base», o il primo
   libero nella cartella della nota («Base 1», «Base 2»…). Un nome scritto a
   mano e già preso nella cartella fa richiedere, col nome libero proposto. I
   caratteri che rompono il link o il nome del file
   (`# | ^ [ ] / \ : * ? " < >`) diventano spazi.
2. `base.create` crea `Nome.base` nella cartella della nota, soltanto se non
   c'è: non sovrascrive mai. Dentro, una vista «Tabella» sulle note della
   cartella e delle sottocartelle (filtro `file.path` `in_folder`); nella
   radice, su tutto il vault.
3. Scrive `![[Nome.base#Tabella]]` al posto del «/base», da solo e staccato
   da una riga vuota dal testo intorno (se il «/» seguiva del testo, in un
   paragrafo sotto), e porta il cursore oltre, perché in Scrittura si veda la
   Base. Se il nome nudo troverebbe un altro file (un omonimo più vicino alla
   radice), l'embed nomina la Base col percorso: `![[Libri/Base.base#Tabella]]`.

Se il file non nasce (cartella in sola lettura, disco pieno) la nota non
cambia, il «/base» resta e un avviso dice perché; rinunciare al nome lascia la
nota com'era. Intanto la nota resta scrivibile, e l'embed va dove il «/base» è
finito. Un Annulla nella nota toglie l'embed e rimette il «/base»; il file
resta, come un allegato, e la creazione si annulla dal vault (manda la Base
nel cestino) come quella della palette.

## Gli altri editor

| Editor | Sotto il puntatore |
|---|---|
| Documenti di Word | link, parola sbagliata, revisione tracciata, tabella; sul testo gli stili, allineamento, rientro e ciò che si inserisce; sull'immagine e sugli altri oggetti disposizione del testo, rotazione, testo alternativo, avanti e indietro; la mini-barra di Word ([Documenti di Word](word-documents.md)) |
| Fogli di Excel | cella, intestazione di riga o di colonna, angolo, scheda del foglio, oggetto; la mini-barra di Excel sopra il menu delle celle (su un'intestazione resta aperto solo il menu) |
| Tela (`.canvas`) | sulla carta: prima le voci della sua specie (modifica, parti, apri e apri a lato, ritaglia, sostituisci il file, collega), poi colore, disponi (ordine, allinea, distribuisci), duplica, copia e incolla codice, elimina; sul gruppo anche inquadra; sull'arco: colore, inverti, elimina; sul vuoto: aggiungi qui (testo, file, link, gruppo) nel punto cliccato, disponi, codice, inquadra, zoom, navigatore, menu radiale ([Lavagna](lavagna.md)) |
| Base (`.base`) | sulla riga o la scheda: apri la nota, sbircia (la nota nella sbirciata, solo nel riquadro della Base), copia il link `[[ ]]`, copia la riga; sulla cella: copia il valore, cerca questo valore, svuota la cella; sull'intestazione: ordina, raggruppa, riepilogo, copia, nascondi e, per una proprietà, nome e tipo ([le colonne](bases.md)); in fondo la vista, la nota nuova e il CSV |
| Immagini | copia l'immagine, zoom, il link `![[ ]]`, apri con un'altra app, mostra nell'esploratore |
| PDF | copia e copia con la citazione `[[file.pdf#page=N]]` del testo scelto, copia il link alla pagina, mostra le annotazioni, annota, apri nella lavagna (se ha già annotazioni), il link `![[ ]]`, apri esterno |
| Audio e video | sul lettore il menu del sistema; attorno, il link `![[ ]]` e apri esterno |

In Scrittura la maniglia di un blocco apre il suo menu col clic e col tasto destro. In
cima, al posto della testata, il campo «Cerca un'azione…» col fuoco; sotto, quieto, il
nome del blocco («Testo», «Riquadro», «3 blocchi»); poi le [voci del
blocco](editor-blocks.md), da Trasforma in ▸ a Elimina (Canc), per ultimo; in fondo il
piede «↵ sceglie · → apre · Esc chiude». La prima voce è accesa, e scrivendo nel campo
l'elenco si filtra e si accende la prima trovata: Invio sceglie l'accesa, ↓ va alla voce
dopo, ↑ dalla prima torna al campo, Esc svuota il campo prima di chiudere. Aperto col
puntatore, il campo ha il fuoco senza anello, come nel prototipo (lo dicono il cursore e
la voce accesa); il fuoco che ci torna dalla tastiera, o il Tab, gli dà l'anello di
casa. Per chi ascolta la superficie è un piccolo dialogo modale col nome del blocco, che
tiene il campo e, sotto, il menu delle voci: un menu ha soltanto voci, e il campo non ci
può stare dentro. Sposta su e giù (che hanno Ctrl Maiusc ↑ ↓ e il trascinamento) e
Affianca in colonne (che è anche il trascinamento accanto a un blocco) non rubano un
posto: si trovano scrivendo, sotto «Altri comandi». La griglia delle tabelle in
Scrittura ha la testata «Tabella», la barra degli appunti, Inserisci ▸, Sposta ▸, Ordina
e Allinea la colonna ▸, «Scrivi qui la somma», «Grafico da questa tabella», «Trasforma
in foglio», Svuota la cella, e in fondo Elimina la riga e Elimina la colonna.

## L'albero, le schede e il riquadro

I menu dell'esploratore, della barra delle schede e del riquadro (con il menu
«Nuovo» e «Apri con un'altra app») hanno la loro pagina:
[Menu dell'albero, delle schede e del riquadro](tree-and-tab-menus.md).

Il disegno ha i suoi menu ([Disegni, selezione](drawing-selection.md)); la
griglia delle tabelle in Scrittura ha il suo
([Tabelle](editor-tables.md#tabelle-nelle-note)).

## Dove si trova

- `apps/client/src/editors/core/editor-menu.ts`: le forme del menu di una
  superficie;
- `apps/client/src/panels/editor-menu.ts`: il compositore e l'apertura;
- `apps/client/src/panels/explorer.ts`, `explorer-selection.ts` e
  `document.ts`: i menu dell'albero, della scelta, delle schede e del
  riquadro; `panels/pane-menu.ts` le voci del menu ⋯ di una nota;
- `apps/client/src/ui/menu.ts`: il menu, il fuoco, la tastiera e il moto;
  `apps/client/src/theme/scrittoio/skin/menus.css` il suo aspetto;
- `apps/client/src/editors/text/profiles/markdown/surface.ts` e `menu.ts`: le
  voci di una nota e ciò che sta sotto il puntatore;
- `apps/client/src/i18n/lexicon.ts`: il lessico dei menu;
- `apps/client/src/kit/row.ts`, `tile.ts` e `group-label.ts`: riga, tessera ed
  etichetta, vestite in `apps/client/src/theme/scrittoio/skin/kit.css`;
- `apps/client/src/ui/menu-budget.test.ts` coi casi di `ui/menu-cases.ts`: il
  bilancio di ogni menu (al più nove voci e quattro gruppi al primo livello,
  nessun tasto per muoversi scritto nel menu);
- `apps/client/src/editors/text/profiles/markdown/three-doors.test.ts`: le
  stesse azioni di blocco dal tasto destro, dalla barra di formato, dalla
  maniglia e da Ctrl O, e nessun pulsante sopra un blocco a riposo;
- `apps/client/src/i18n/lexicon-settings.test.ts`: il lessico nei testi
  `settings.components.*` delle impostazioni;
- `apps/client/src/ui/system-menu.ts`: il menu della WebView spento dove Fub
  non ne ha uno;
- `apps/client/src/ui/menu-release.ts`: il rilascio del tasto destro che ha
  aperto il menu, che non lo chiude e non sceglie (provato in
  `ui/menu-release.test.ts` con l'ordine degli eventi di Linux e di Windows);
- `apps/client/src/panels/mini-bar.ts`: la mini-barra, e
  `apps/client/src/panels/selection-bubble.ts` che la posa sul testo scelto;
  `apps/client/src/editors/text/profiles/markdown/mini-bar.dom.test.ts`
  confronta ogni pulsante con la sua scorciatoia su una nota vera;
- `apps/client/src/panels/slash/` (voci, classifica, comandi rapidi, passi,
  pannello) e `apps/client/src/editors/text/profiles/markdown/slash.ts`
  (contesto e stato): il «/» nel testo;
  `apps/client/src/theme/scrittoio/skin/menus-slash.css` il suo aspetto;
- `crates/fub-features/src/formatting.rs`: le voci di blocco del «/»;
- [Superfici dell'editor](../architecture/editor-surfaces.md): le capacità
  `contextMenu` e `miniBar`.
