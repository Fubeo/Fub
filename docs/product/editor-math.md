# Formule in Live

Una formula si scrive in due modi: nel suo LaTeX, coi `$`, oppure nel **campo
visuale**, sulla formula disegnata, come in un editor di equazioni, senza
sapere il LaTeX. Il file resta Markdown: quello che si scrive nel campo diventa
il TeX fra `$…$` o `$$…$$`.

- **Di serie** ([I segni al cursore](editor-writing.md#i-segni-al-cursore)),
  col cursore in una formula si vede il suo LaTeX, e accanto la resa: sopra la
  riga per una formula in riga, sotto per un blocco `$$`. Il campo visuale si
  apre chiedendolo: vedi [Aprire il campo](#aprire-il-campo-coi-segni-al-cursore).
- **Coi segni nascosti** (`editor.live-reveal` a `mai`) il campo si apre
  toccando la formula, e il LaTeX non si vede mai.

Il codice sta in `apps/client/src/editors/text/profiles/markdown/`
(`math-open.ts` per dove il campo si apre, `math-live.ts` per la nota,
`math/field-span.ts` per il posto della formula nella nota, `math/` per l'editor,
le regole e i punti del cursore).

## Aprire il campo coi segni al cursore

- **«Modifica» sulla resa**: accanto alla formula nel riquadro sopra la riga,
  in fondo alla riga del `$$` che chiude un blocco (o nell'angolo della sua resa,
  se la formula è scritta su una riga sola). Compare senza spostare niente, e c'è
  anche su una formula con un errore. Da tastiera lo raggiunge il Tab che esce
  dal testo (con «Tab sposta il fuoco»); Esc sul pulsante torna a scrivere.
- **Ctrl Alt X** (⌘ ⌥ X su macOS), con la formula al cursore; lo stesso fa
  «Modifica la formula» nella tavolozza dei comandi (`shell.formula.edit`,
  senza accordo suo).
- **«Modifica la formula»** del tasto destro, col cursore dovunque.
- **Una formula nuova**: «Formula» e «Formula in riga» del «/» e di Inserisci
  aprono il campo, vuoto. Con del testo scelto lo racchiudono fra i dollari.
  Il dollaro battuto a mano è testo.

Finché il campo è aperto la formula si vede disegnata, col suo segno; alla
chiusura il cursore va subito dopo la formula (dopo un blocco, sulla riga
seguente) e, se la tocca, il LaTeX torna a vista. Aperta e chiusa senza
scrivere, la nota resta byte per byte com'era, anche in fondo al file: la riga
nuova sotto un ultimo blocco nasce solo se la formula è cambiata. Un clic
altrove chiude il campo e porta il cursore dove si è cliccato.

**La nota che cambia sotto il campo** (un altro riquadro, il file sul disco): il
campo segue la sua formula ovunque si sposti. Se la formula è stata tolta, o il
suo TeX l'ha cambiato qualcun altro, il campo si chiude e la nota resta com'è:
un avviso lo dice, e «Copia la tua» mette negli appunti ciò che si stava
scrivendo. Un Annulla che toglie la formula chiude il campo senza avviso.

Con Vim, in sola lettura e in Sorgente il campo non c'è. Un blocco dentro una
citazione o un elenco resta sorgente: «Modifica la formula» ne sceglie il TeX.

## Dove si scrive

- **Formula in riga.** Aperta (con `mai` basta un clic sulla formula, o → e ←
  che ci entrano), ha
  sotto di lei un riquadro con la formula in grande: si scrive lì, e la
  formula nella frase cambia mentre si scrive, evidenziata. Col clic il
  cursore è in fondo alla formula, pronto a continuarla.
- **Formula a blocco.** Un blocco `$$` sulle sue righe si modifica sul posto,
  con un bordo del colore d'accento. Un blocco dentro una citazione o un
  elenco resta sorgente, e così un blocco che si sta scrivendo a mano nella
  nota (`$$x^2$$`) finché il cursore non ne esce.
- **Formula con un errore.** Si apre col suo LaTeX a vista, e sotto il campo
  c'è subito che cosa non va (vedi «Gli errori»); si corregge lì.

## Una formula nuova

- **Dal «/».** «Formula» mette un blocco `$$` vuoto, «Formula in riga» una
  formula vuota nella frase; in tutte e due il campo è già a fuoco e si scrive
  subito. Un Annulla dopo l'altro tornano al «/formula», senza i passi di
  mezzo (`openNewMathBlock` e `openInlineFormula` in `math-live.ts`).
- **Col dollaro.** Solo coi segni nascosti, con «Il dollaro apre una formula»
  (`editor.math.dollar`, spenta di partenza) un `$` scritto a inizio riga o dopo uno spazio apre una
  formula in riga vuota, senza tavolozza; dentro una parola (`US$`) resta un
  dollaro, e una formula chiusa vuota rimette il `$` nel testo. È spenta di
  serie perché il dollaro si scrive anche nei prezzi e nelle valute.

## Il cursore

- Nel riquadro aperto, e su un blocco `$$`, il clic mette il cursore nel punto
  toccato; l'altezza decide fra numeratore e denominatore, esponente e base.
- ← e → vanno un pezzo alla volta; ↑ e ↓ passano fra numeratore e
  denominatore, poi fra le righe della formula; oltre il bordo si esce nella
  nota.
- Gli spazi vuoti sono quadratini: Tab va al seguente; Maiusc Tab torna al
  posto precedente, anche se è già scritto (dal denominatore al numeratore,
  in fondo a ciò che c'è). In una matrice Tab va alla cella dopo: vedi «Le
  matrici». Spazio esce dal pezzo in cui si scrive.
- Un comando scritto per nome (`\frac`, `\alpha`) entra quando è finito, con
  spazio, Tab o Invio; Esc lo toglie. Anche dentro uno spazio vuoto
  (`\frac{\ln x}{2}`). Quelli che vogliono altro per dire quale sono si
  scrivono per intero, e in nota va ciò che si è scritto: l'alfabeto
  (`\mathbb{Z}`), il delimitatore (`\left[`, `\right|`), il grado
  (`\sqrt[3]{x}`), l'ambiente con le sue colonne (`\begin{array}{cc}`).
  Incollare mentre un nome che Fub non conosce è a metà non scrive niente, e
  la riga di stato dice quale nome.
- Il LaTeX scritto a mano regge: dopo una `{` battuta, che non si scrive,
  l'esponente o il pedice aperto col suo tasto prende un segno solo (`L_t}`
  chiude il numeratore); senza graffa, `+`, `-`, `=`, `<`, `>`, `,` e lo
  spazio escono dall'esponente prima di scriversi (`x^2+y^2` è
  `x^{2}+y^{2}`, `x^10` resta `x^{10}`).
- `$` chiude una formula in riga e `$$` un blocco: il cursore va dopo, in una
  riga nuova se quella dopo il blocco ha già del testo. Una `$` sola in un
  blocco resta il segno `\$`.
- Backspace e Canc non rompono mai la formula: tolgono un pezzo intero o ne
  escono. Tolto tutto, sparisce anche `$…$`; scrivere lo rimette.
- Ctrl Z e Ctrl Y tornano indietro dentro la formula; Invio ed Esc escono. Da
  un blocco in fondo alla nota si esce su una riga nuova.
- Un blocco su più righe a filo di altro testo per il Markdown è testo di quel
  paragrafo, e la Live non lo disegna: «Formula a blocco» nasce con le righe vuote che mancano, e
  nella Live la prima lettera scritta sulla riga accanto a un blocco ci mette
  in mezzo una riga vuota (`math-apart.ts`). Un `^id` resta a filo.
- Il lettore di schermo sente dove sta il cursore («numeratore», «esponente di
  x», «fine della formula»), una volta per posto.

Una formula aperta e chiusa senza scrivere resta byte per byte com'era.

## Scegliere un pezzo

- Maiusc ← e Maiusc → allargano la scelta di un pezzo intero alla volta: una
  lettera, un segno, una frazione, una radice; un pezzo col suo esponente
  conta come uno. In fondo al tratto in cui si sta (un numeratore, ciò che sta
  sotto una radice) la scelta prende il pezzo che lo contiene. Maiusc Inizio e
  Maiusc Fine scelgono fino al capo; Ctrl A sceglie tutta la formula.
- Col mouse, trascinare sceglie; Maiusc clic allarga la scelta fin lì.
- Una scelta non resta mai a metà: se tocca un pezzo solo in parte (metà
  frazione, la base senza l'esponente, una cella e quella accanto, un
  `\middle` senza le sue parentesi) si allarga al pezzo intero. Gli spazi ai
  capi non contano.
- Il pezzo scelto si colora e il cursore sparisce; il lettore di schermo dice
  «pezzo scelto».
- Che cosa fa la scelta: Ctrl C copia il LaTeX del pezzo (senza `$`), Ctrl X
  lo copia e lo toglie; Backspace e Canc lo tolgono; un segno lo sostituisce,
  e Ctrl Z lo rimette in un passo solo. `/` lo mette nel numeratore di una
  frazione, `^` e `_` in un esponente o in un pedice, `(` e `[` fra
  parentesi. Un pezzo della tavolozza con uno spazio vuoto (radice, frazione,
  parentesi, una matrice) lo prende dentro, e il cursore va allo spazio vuoto
  dopo; dove il pezzo nuovo non ha posto per lui (una somma, un testo) il
  pezzo nuovo va davanti; un simbolo semplice lo sostituisce.
- ← e → lasciano la scelta dal loro lato; Esc e spazio la lasciano dalla fine,
  senza uscire dalla formula.

Le regole stanno in `math/edit.ts` (`choosePiece`, `stepPiece`, `wrapPiece`);
il segno disegnato in `math/caret.ts`.

## Le matrici

In una matrice (`pmatrix` e le sue sorelle, `array`, `cases`) Tab passa alla
cella dopo, prima per gli spazi vuoti della cella in cui si sta, e Maiusc Tab
a quella prima; dall'ultima cella Tab esce dalla matrice. Invio passa alla
riga dopo nella stessa colonna; dall'ultima riga ne aggiunge una vuota, col
cursore nella prima cella. Una cella vuota è un quadratino, come uno spazio
vuoto, anche in una matrice appena presa dalla tavolozza. Il lettore di
schermo dice riga e colonna. In un `aligned` Invio resta quello del paragrafo
dopo, e le celle vuote apposta (`&= …`) non sono quadratini.

## Al tocco

Un tocco sulla formula la apre col cursore nel punto toccato; il dito che
scorre sulla formula porta il cursore con sé, in ogni direzione, senza
scegliere: la nota si fa scorrere fuori dalla formula. La tavolozza sta sotto la formula, e dice «Tocca un
simbolo per metterlo nella formula». Al tocco non c'è il velo del passaggio
sui pulsanti, che resterebbe acceso sull'ultimo toccato.

## I simboli per nome

- `\` e le prime lettere mostrano sotto la formula al più cinque proposte, col
  simbolo disegnato e il nome nella lingua dell'app; il nome scritto resta in
  una pastiglia finché non si sceglie, e la nota non cambia.
- ↑ e ↓ scelgono; Invio, Tab o spazio mettono la proposta scelta, e così il
  clic. Esc chiude le proposte (tornano con la lettera dopo); un secondo Esc
  toglie il nome.
- Si trova col comando (`\fr`), col nome in italiano o in inglese
  (`\radice`, `\arrow`) e con altre parole (`\somma`); un nome che non
  esiste propone il più vicino (`\alfa`, `\alpah` danno α).
- I pezzi entrano coi loro spazi vuoti, anche con le proposte chiuse:
  frazione `\frac{}{}`, radice `\sqrt{}`, sommatoria `\sum_{}^{}`, integrale
  `\int_{}^{}`, limite `\lim_{}`, testo `\text{}`; potenza e pedice coi loro
  tasti, `^` e `_`. Il cursore va nel primo spazio vuoto.
- Ctrl Z dopo un simbolo torna a prima della `\`.

Il catalogo (`math/symbols.ts`) dà a ogni simbolo il disegno, ciò che entra
nella formula, il nome in italiano e in inglese, le parole con cui si trova e
la sua scrittura veloce. Le proposte si scelgono in memoria, senza chiamate al
programma a ogni tasto.

## La tavolozza

- Sotto la formula toccata, in riga e a blocco, ci sono gli otto pezzi più
  usati (frazione, potenza, pedice, radice, sommatoria, integrale, limite,
  testo) e «Tutti». Un clic mette il pezzo dove sta il cursore, coi suoi spazi
  vuoti, e il fuoco resta nella formula.
- «Tutti» apre la ricerca, i sette gruppi del catalogo (struttura, lettere
  greche, operatori, relazioni, frecce, insiemi e logica, parentesi e matrici)
  e la griglia del gruppo scelto.
- La ricerca trova a parole, in italiano e in inglese, senza badare ad
  accenti e maiuscole: «radice», «alfa», «freccia», «minore», `root`,
  `\alpha`. Più parole restringono («freccia sin»); prima vengono i simboli
  che si chiamano così, poi quelli descritti con quella parola. Invio mette il
  primo. Senza risultati lo dice, e suggerisce di provare in inglese o di
  descrivere il simbolo.
- In fondo, il nome del simbolo sotto il puntatore o col fuoco, e la sua
  scrittura veloce («veloce: `sqrt`»); col LaTeX a vista anche ciò che entra
  (`\sqrt{}`). Ogni simbolo ha il suo nome anche per il lettore di schermo.
- Da tastiera: Alt ↓ dalla formula porta ai pezzi, che si scorrono con ← e →
  (un solo Tab per la fila). «Tutti» con Invio va alla ricerca; ↓ dalla
  ricerca porta alla griglia, che si percorre con le quattro frecce; ↑ dalla
  prima riga torna ai gruppi, che si scelgono con ← e →. Invio o spazio
  mettono il simbolo e il fuoco torna nella formula; Esc, o Maiusc Tab dai
  pezzi, ci torna senza mettere niente.
- Al telefono il riquadro è largo quanto lo schermo e la griglia ha otto
  colonne; a una finestra stretta i pezzi si stringono prima che «Tutti» esca
  dalla fila.
- Una formula con un errore non mostra la tavolozza; col LaTeX a vista la
  decidono gli aiuti (sotto).

La tavolozza (`math/palette.ts`) legge lo stesso catalogo delle proposte e
cerca in memoria: nessuna chiamata al programma a ogni tasto, e una ricerca
sta ben sotto un fotogramma.

## La scrittura veloce

Quello che si scrive com'è diventa LaTeX. Backspace subito dopo una
trasformazione la annulla e rimette ciò che si era scritto; la prima volta un
avviso lo spiega.

| Si scrive | Diventa |
| --- | --- |
| `a/`, `(a+b)/` | una frazione col numeratore (`\frac{a}{}`), il cursore al denominatore; il numeratore è il pezzo intero, coi suoi esponenti e la sua funzione (`(a+b)^2/`, `f(x)/`); con uno spazio prima della barra (`a / b`) la barra resta una barra |
| `^`, `_` | l'esponente e il pedice (nella formula che si tocca); `x^10` diventa `x^{10}` |
| `*` | il punto del prodotto `\cdot` (nella formula che si tocca) |
| `(`, `[` | la coppia di parentesi, col cursore in mezzo; `)` scavalca quella chiusa, Backspace fra due vuote le toglie |
| `->`, `<->`, `=>`, `<=`, `>=`, `!=`, `+-`, `~=`, `...` | `\to`, `\leftrightarrow`, `\Rightarrow`, `\le`, `\ge`, `\ne`, `\pm`, `\approx`, `\dots` |
| `pi`, `alpha`, `sin`, `sum`, `inf`… seguiti da uno spazio o da un segno | `\pi`, `\alpha`, `\sin`, `\sum`, `\infty`; `sqrt` apre la radice |
| `3,14` | `3{,}14`, la virgola decimale; solo con l'app in italiano: in inglese la virgola separa |
| `"due parole"` | `\text{due parole}`; nella formula che si tocca `"` apre il testo e la seconda lo chiude |
| `α`, `×`, `≤`, `²`… già disegnati (anche con AltGr, un tasto morto o la tastiera a schermo) | il loro comando |

Nel testo (`\text{…}`) niente si trasforma, `->` compreso; una parola dentro
un'altra (`pin`) resta com'è. Chi mette gli spazi attorno alla barra scrive una
divisione: `c = a / b` resta `c=a/b` anche nella formula che si tocca, dove lo
spazio non si scrive ma la barra dopo uno spazio non diventa una frazione. Il
testo di un IME (cinese, giapponese, coreano)
entra com'è, senza scrittura veloce. Le regole stanno in `math/edit.ts`, senza
DOM: ogni tasto lavora sul TeX della formula aperta, in memoria.

## Quando si vede il LaTeX

La preferenza «Mostra il LaTeX delle formule» (`editor.math.source`, spenta di
partenza) mette sotto la formula, in riga e a blocco, il campo del suo LaTeX:
si scrive lì, e la formula sopra ne è l'anteprima. Il clic sulla formula porta
soltanto agli spazi vuoti; Tab va da uno spazio vuoto al seguente e fuori
dall'ultima graffa, poi segue il riquadro: i tre puntini, la tavolozza, la
nota. Le proposte dopo `\` dicono anche il comando.

Col campo valgono tre misure di aiuto (`editor.math.help`, «Pieni» di
partenza):

| | Pieni | Discreti | Spenti |
| --- | --- | --- | --- |
| Parentesi che si chiudono | sì | sì | no |
| Proposte dopo la barra rovescia | sì | sì | no |
| Scrittura veloce | sì | solo i segni già disegnati e le cifre di un esponente | no |
| Tavolozza | sempre | a richiesta: il pulsante «Simboli» o Alt ↓ | no |

Con «Spenti» restano il LaTeX e la sua anteprima, nient'altro. Nella formula
che si tocca gli aiuti sono sempre pieni.

I tre puntini del riquadro (in cima a destra della formula in riga, accanto al
campo, in fondo alla fila dei pezzi di un blocco; da tastiera Maiusc F10 o il
tasto del menu) cambiano «Mostra il LaTeX» e gli aiuti: la scelta vale subito
per tutte le formule aperte e si scrive nelle Impostazioni, sulla macchina. Se
non si può scrivere, torna la scelta di prima e un avviso lo dice. Un valore
degli aiuti scritto a mano che non è fra i tre vale «Pieni».

Con Vim resta il riquadro di prima, col TeX e l'anteprima; in sola lettura si
vede la sorgente col cursore dentro.

## Gli errori

Nella formula che si tocca il TeX resta sempre leggibile: gli errori nascono
nel campo del LaTeX, e in una formula già rotta nel file. Una `\` da sola in
fondo, di un comando appena cominciato, resta nel campo e non entra nella
nota: proteggerebbe il dollaro di chiusura. Mentre si scrive non
lampeggia niente: l'ultima resa buona resta com'è. Dopo 450 ms dall'ultimo
tasto la resa si attenua e sotto il campo compare una frase in chiaro, nella
lingua dell'interfaccia; una formula rotta nel file la mostra subito, perché
nessuno sta scrivendo. Il messaggio grezzo di KaTeX non si vede mai. La stessa
frase, senza pulsante, è il suggerimento di una formula rotta anche in lettura
e nell'anteprima del riquadro classico di Vim (e il nome, per il lettore di
schermo).

Quando la correzione è una sola, accanto alla frase c'è il suo pulsante:

| Che cosa non va | La frase | Il pulsante |
| --- | --- | --- |
| Graffe aperte | Manca una `}` di chiusura. | Chiudi |
| Graffe in più | C'è una `}` in più. | Toglila |
| Un nome che non c'è | Non conosco `\alfa`. Forse volevi `\alpha`? | Usa `\alpha` (tutti gli `\alfa`) |
| Un esponente, un pedice o un argomento vuoto | Dopo `^` manca l'esponente. · A `\frac` manca un pezzo. | Aggiungi lo spazio |
| `\left` senza `\right` | A `\left(` manca il suo `\right)`. | Chiudi |
| `\begin` senza `\end` | Manca `\end{matrix}`, che chiude `\begin{matrix}`. | Chiudi |
| `\begin` e `\end` diversi | `\begin{matrix}` si chiude con `\end{pmatrix}`. | Usa `\end{matrix}` |
| `$`, `#`, `%` nudi | In una formula `$` si scrive `\$`. | Usa `\$` |
| `\(` `\)` `\[` `\]` incollati | `\(` apre o chiude una formula: qui dentro non serve. | Toglilo (tutti) |
| Una lettera accentata | La lettera `à` in una formula va in un testo: `\text{à}`. | Mettila nel testo |

Un nome con più simboli vicini (`\s`) li elenca senza pulsante: la scelta è
di chi scrive. Gli altri errori noti (due esponenti di fila, un `&` fuori da
una matrice, una macro che si richiama, un ambiente che non c'è…) hanno la
loro frase senza pulsante; uno che KaTeX non spiega dice «Qui c'è qualcosa che
non torna:» col pezzo di TeX dove capita, o «C'è qualcosa che non torna nella
formula.».

La correzione non entra mai da sola: il TeX cambia solo col clic (o Invio,
o lo spazio) sul pulsante, ed è un passo solo dell'annulla. Se intanto il TeX
è cambiato, il pulsante non applica la proposta vecchia: la frase si rifà sul
TeX di adesso. Da tastiera il pulsante si raggiunge con Tab dopo l'ultimo
spazio vuoto, e Esc torna al campo. Le regole stanno in `math/errors.ts`,
senza DOM: `diagnose` legge l'errore di KaTeX e il TeX, `explain` lo mette in
parole.

## Incollare, copiare, cambiare posto

- **Incollare.** Una formula copiata con i suoi delimitatori (`\( \)`,
  `\[ \]`, `$ $`, `$$ $$`, o un recinto `latex`/`tex`/`math`) entra nel
  riquadro, nella formula che si tocca o nel campo del LaTeX, senza i
  delimitatori. Nella nota, dentro una formula, lo stesso; fuori, le formule
  `\( \)` e `\[ \]` di un assistente diventano `$…$` e `$$…$$`, il testo
  intorno resta com'era. Il codice (in riga e nei recinti) non si tocca, e un
  testo con dollari che non sono formule (`costa $5 e $6`) entra com'è. Con
  più cursori ognuno segue il suo posto; tante righe quanti cursori vanno una
  a testa, se nessuna formula ne prende più di una. Le regole stanno in `math/paste.ts`.
- **Il tasto destro.** Su una formula, in Live, il menu ha in testa «Formula»
  col suo TeX, e poi, come nel prototipo: «Modifica la formula» (apre il
  riquadro o il blocco), «Copia il LaTeX» (il TeX come testo, con l'avviso
  «Copiato: …») e «Porta su una riga sua» (su un blocco: «Da blocco a riga»).
  Chiude il gruppo «Copia come», la stessa del testo, una riga di riquadri
  col segno di ogni scelta: **immagine** (un PNG disegnato dalla resa di
  KaTeX, col colore della pagina, più il TeX come testo; solo dove gli
  appunti prendono un PNG) ed **equazione** (il MathML, che i programmi di
  scrittura incollano come equazione modificabile). Chi ascolta sente «Copia
  come immagine» e così via, e ogni scelta dice con un avviso cosa ha
  copiato. Il menu non offre «Copia»: Ctrl C copia la selezione, non la
  formula. Al passaggio del mouse non compare niente.
- **Il posto.** «Porta su una riga sua» porta la formula su un blocco `$$` suo:
  se era in mezzo a una frase, la frase si divide prima e dopo. «Da blocco a
  riga» la rimette fra `$`, con gli a capo diventati spazi. Lo stesso fanno
  «In riga» e «A blocco» nella riga «Posto» dei tre puntini. Solo in un
  paragrafo semplice: in un elenco, una citazione o una tabella il posto non
  cambia, e nemmeno dentro un grassetto, un corsivo o un link, che si
  romperebbe; un blocco con un commento `%` non va su una riga sola. Se la frase
  dopo comincia con un segno che a inizio riga farebbe un elenco o una citazione
  (`- cioè`), una `\` lo tiene com'è. Le regole
  stanno in `math/place.ts`.

## Invio in una formula a blocco

In un blocco, Invio va a capo e allinea gli uguali: la prima volta la formula
entra in un `\begin{aligned}…\end{aligned}`, col primo `=` fuori da ogni pezzo
(graffe, parentesi alte, matrici) che diventa `&=`, e sotto una riga nuova che
comincia con `&=`; poi ogni Invio spezza la riga dov'è il cursore, o ne
aggiunge una dopo se il cursore sta dentro un pezzo, che resta intero. La
prima volta un avviso lo spiega. Ctrl Invio o Esc finiscono. In una formula in
riga Invio finisce, come prima; dentro una matrice passa alla riga dopo (vedi
«Le matrici»). La regola sta in `math/align.ts`.

## Le macro del vault

Le macro di tutte le formule del vault stanno in una nota normale,
`Formule/Macro.md`, con le sue righe `\newcommand` (il formato è in
[Le convenzioni scritte nelle note](../reference/note-conventions.md#le-macro-delle-formule)).
Si leggono la prima volta che serve KaTeX e di nuovo quando la nota cambia o
si apre un altro vault; valgono come premessa di ogni formula, in lettura e
mentre si scrive. Fub non scrive mai la nota. Una formula che dichiara da sé
un nome della premessa usa il suo, e con `\renewcommand` può ridirlo. Una macro che non si legge o che chiama sé stessa senza fine si
salta e un avviso lo dice, una volta per testo, con la riga; le altre restano.
Una nota che non c'è non dice niente; una che non si legge si ignora e lo si
dice. Il codice sta in `math/macros.ts`, caricato a parte.

## Limiti

La resa per scrivere usa KaTeX con i soli segni `data-fub*` ammessi; la resa
di lettura resta senza fiducia. Le macro sono quelle del vault aperto: se
nella stessa finestra è aperta una nota di un altro vault, le sue formule
usano comunque quelle. Ogni tasto tocca solo la formula aperta: la nota
cambia con una modifica, la formula si ridisegna al fotogramma dopo.
