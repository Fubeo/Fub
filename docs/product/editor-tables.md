# Tabelle

Le tabelle delle note, dei documenti e dei fogli condividono gli stessi gesti:
li tiene la Tabella (`apps/client/src/tabella/`, ADR 0225), e ogni formato
dice che cosa sa fare. La prova comune (`tabella/conformance.ts`) esegue ogni
gesto sui tre adattatori: la tabella Markdown, la tabella del documento e il
foglio.

I tasti hanno due modi. Nel modo **foglio** (le note in Scrittura e i fogli) la
tabella ha il fuoco e una cella attiva. Nel modo **documento** (le tabelle del
docx) il cursore resta nel testo della cella.

## Tabelle nelle note

In Scrittura ogni tabella è una griglia da foglio di calcolo, anche col cursore
dentro; la sorgente con le pipe resta della modalità Sorgente, e Lettura la
mostra resa. Quando la griglia ha il fuoco compaiono le lettere delle colonne
e i numeri delle righe; la prima riga è l'intestazione della tabella. In tutte
e due la tabella sta in una cornice arrotondata, con un filo fra le celle,
riempie la colonna del testo e non va a capo nelle celle: quando il contenuto
non ci sta, scorre in orizzontale (in Scrittura i numeri delle righe restano fermi
nel margine e, solo con la griglia scorsa, prendono il fondo del foglio per
coprire le celle che passano sotto). La griglia non è una
fermata del Tab: ci si entra dal testo con le frecce, come in una riga. Sulle
celle il puntatore resta la freccia.

- Le frecce muovono la cella attiva, Maiusc allarga la selezione; Mod con una
  freccia va al bordo dei dati, come nei fogli di calcolo: da una cella piena
  accanto a un'altra piena fino all'ultima del blocco, altrimenti fino alla
  prima piena o al bordo. Home ed End vanno ai capi della riga.
- Maiusc+Spazio sceglie la riga, Mod+Spazio la colonna, Mod+Maiusc+Spazio la
  tabella. Un clic sceglie una cella, il trascinamento o Maiusc+clic un
  rettangolo, la lettera una colonna, il numero una riga (con Maiusc fin lì),
  l'angolo tutta la tabella. Una lettera o un numero già scelti si
  trascinano, come nei fogli di Google: una linea d'accento segna dove
  cadono, e al rilascio le colonne o le righe scelte si spostano in un
  passo solo; un clic senza trascinare sceglie soltanto quella. Le righe non
  passano sopra l'intestazione, e in sola lettura non si spostano.
- Mod+clic, Mod+trascina e Maiusc+F8 aggiungono un intervallo agli altri; di
  nuovo Maiusc+F8, o Escape, smette. Canc svuota tutti gli intervalli
  insieme, e i formati valgono su tutti, in un passo solo; copia, taglia,
  incolla, riempimento, allineamento e i comandi di righe e colonne chiedono
  un intervallo solo e lo dicono con un avviso. L'ordine segue la cella attiva.
- Tab e Maiusc+Tab avanzano lungo le righe, e Tab dall'ultima cella aggiunge
  una riga. Con più celle scelte Invio, Maiusc+Invio, Tab e Maiusc+Tab fanno
  girare la cella attiva dentro la selezione, senza muoverla; come nei fogli
  di calcolo, la cella attiva di una selezione è quella da cui è partita.
- Un carattere riscrive la cella attiva da capo; Invio (con una cella sola),
  F2 o il doppio clic la modificano col suo testo: il doppio clic mette il
  cursore sulla lettera premuta. Dentro la cella Invio
  conferma e scende, Tab conferma e avanza, Escape annulla; le frecce laterali
  confermano quando la modifica è cominciata con un carattere e muovono il
  cursore quando è cominciata con Invio.
- Mod+C, Mod+X e Mod+V usano il TSV dei fogli di calcolo (e una tabella HTML,
  col testo che si legge: gli a capo restano, una formula è `$x^2$`), dove una
  cella su più righe resta una cella; incollare oltre il bordo allarga
  la tabella, e un valore incollato riempie le celle scelte. Una tabella dentro
  una cella diventa il testo di quella cella; se con la tabella c'è altro testo,
  o le tabelle sono più d'una, si incolla tutto come testo. Taglia non svuota:
  le celle tagliate restano in un tratteggio che gira (fermo col moto ridotto)
  finché non si incolla, e l'incolla le
  sposta in un passo solo; Escape rinuncia, e ogni altra modifica della
  tabella toglie il segno. Il segno vale dentro la sua tabella: incollato in
  un'altra tabella o nel testo, il taglio è un incolla qualunque e le celle
  tagliate restano dove sono, e il primo taglio lo dice. Un taglio che
  incollato uscirebbe dal bordo della tabella non sposta niente: è un incolla
  qualunque.
- Mod+D copia in giù la prima riga scelta (con una riga sola, quella sopra;
  l'intestazione non scende nel corpo), Mod+R a destra la prima colonna. Il
  quadratino nell'angolo della selezione continua la serie: i numeri col passo
  degli ultimi due, un testo che finisce con un numero, i giorni della
  settimana e i mesi, corti o interi, in italiano e in inglese («lun», «mar»…;
  «gennaio», «febbraio»…; «Jan», «Feb»…), col passo della sorgente, dopo
  dicembre di nuovo gennaio e con le maiuscole del primo valore. Dove una
  parola è di due lingue («mar») o un numero si legge in due modi («1.000»)
  vale la lingua della nota (`lang:` nel frontmatter), altrimenti quella di
  Fub; i numeri si leggono come nella somma. Il quadratino sporge
  dall'angolo della tabella: si prende anche accanto alla barra «Aggiungi una
  colonna», e tirato lungo il bordo, appena fuori dalle celle, segue la
  riga o la colonna più vicina. Il doppio clic sul quadratino riempie in giù
  fino all'ultima riga della tabella, come il prototipo, anche sopra le
  celle già piene; un solo annulla rimette tutto. Non porta l'intestazione
  nel corpo.
- Scrivendo in una cella la Tabella propone un valore già scritto nella
  stessa colonna, col resto scelto e lavato d'accento: Invio o Tab lo
  accetta, e la cella prende il valore com'è scritto nella colonna («r»
  accettato è «Roma»); continuare a scrivere lo ignora, Canc lo toglie, e
  Mod+Z dentro la cella torna a ciò che si era scritto. Propone soltanto quando un valore solo
  comincia così (come Excel: con «Roma» e «Romagna», «Rom» non propone
  niente), mai nell'intestazione, mai i numeri e mai a chi scrive un numero;
  con l'IME aspetta la fine della composizione. La colonna si legge quando
  la cella si apre, non a ogni battuta. La prima volta lo dice con un
  avviso.
- Alt+= scrive nella cella attiva la somma dei numeri subito sopra, fino al
  primo valore che non è un numero o all'intestazione. È un numero, non una
  formula: non si aggiorna, e la prima volta lo dice. I numeri si leggono
  all'italiana («1.240,50») o all'inglese («1,240.50») come li scrivono i
  numeri sommati, non quelli più su; dove non lo dicono («1.240») decide la
  lingua della nota, altrimenti quella di Fub. Il totale tiene i decimali e
  il separatore delle migliaia dei numeri sommati. Senza numeri sopra non
  scrive niente e lo dice. Conta il carattere «=», con Maiusc o senza: sulla
  tastiera italiana è Alt+Maiusc+0.
- Mod+; scrive la data del giorno nella lingua di Fub («15 nov 2026»): nella
  cella attiva, o dove sta il cursore se la cella è aperta.
- Alt con una freccia sposta di un posto le righe (su, giù) o le colonne
  (sinistra, destra) della selezione, e la selezione le segue; l'intestazione
  non si sposta. Con la cella aperta un tasto con Alt, Ctrl o Cmd che la
  tabella non usa resta del campo o del sistema: Alt con una freccia non
  conferma e non sposta niente, Ctrl con una freccia va di parola in parola.
- Chi scrive una cella che comincia con un `=` solo (non `==`) vede, la prima volta, che nelle
  tabelle Markdown resta testo e che le formule che si aggiornano sono quelle
  del foglio.
- Mod+«+» inserisce sotto la selezione tante righe quante ne sono scelte, o
  a destra tante colonne se sono scelte colonne intere, e la selezione va su
  quelle nuove (come «Riga sotto» del menu); Mod+«−» toglie le righe scelte,
  l'intestazione esclusa, o le colonne intere scelte.
- Mod+B, Mod+I e Mod+Maiusc+X mettono grassetto, corsivo e barrato, anche
  nella cella aperta.
- Le scorciatoie delle tabelle che menu e lanciatore mostrano accanto ai
  comandi (Mod+Alt+freccia sposta la riga o la colonna, con Maiusc ne
  inserisce una) valgono sia nel testo sia con una cella scelta. Dopo un
  comando il fuoco resta sulla cella, anche se è partito dal lanciatore.
- Il menu contestuale (tasto destro, tasto menu, Maiusc+F10 o, al tocco, il
  tocco lungo) inserisce, sposta ed elimina righe e colonne, ordina secondo la
  colonna attiva (i numeri, letti come nella somma, prima del testo; le celle
  vuote in fondo), allinea a sinistra, al centro o a destra, copia, taglia e
  svuota; «Scrivi qui la somma» fa lo stesso di Alt+=. Col puntatore sopra la tabella o il fuoco dentro compaiono due
  barre col «+», una sotto la tabella («Aggiungi una riga») e una alla sua
  destra («Aggiungi una colonna»), che aggiungono in fondo. Si vedono di 15
  px, ma prendono il clic su 24 sul lato corto, fino al bordo della tabella
  e senza coprirla. Non sono fermate
  del Tab (la tastiera ha Tab dall'ultima cella e Mod+«+»), e al telefono resta
  soltanto quella della riga. Al tocco due maniglie agli angoli della
  selezione la allargano.
- Dove si scrive col dito, col cursore in una tabella la barra di
  formattazione apre in testa Tab, Invio e «+ riga»: i primi due arrivano
  alla tabella come i tasti veri, il terzo aggiunge una riga sotto.
- Freccia su dalla prima riga e freccia giù dall'ultima tornano al testo;
  freccia giù dalla riga sopra la tabella, e su da quella sotto, vi entrano.
  Escape sceglie la tabella come blocco, se i Blocchi sono accesi, e Invio
  sul blocco scelto rientra nella griglia, senza cambiare il testo; con i
  Blocchi spenti Escape torna al testo dopo la tabella.
- Il fuoco che esce verso il testo o la pagina toglie il segno del taglio e
  gli intervalli aggiunti, e la selezione torna alla cella attiva; verso il
  menu, la barra di formato o un dialogo resta com'era.
- La prima copia della sessione (menu, Mod+C) avvisa una volta quante celle
  ha copiato e che si incollano in un foglio di calcolo, in Word o in
  un'altra tabella. Mod+Z e Mod+Y annullano e ripetono come nel resto della nota.
- Alt+Invio in una cella aperta conferma e scende come Invio: la cella delle
  tabelle Markdown è su una riga sola.

### Il moto

La selezione e la cella attiva scivolano al posto nuovo in 120 ms, anche
nelle tabelle grandi. Quando la tabella cambia, le righe e le colonne si fanno
spazio in 260 ms, con le loro lettere e i loro numeri; le celle nuove entrano
in 240 ms (scendendo una riga, da sinistra una colonna) e le lettere e i
numeri nuovi compaiono insieme a loro; quelle tolte svaniscono in 170 ms dal
90% e i valori cambiati compaiono a cascata, 16 ms l'uno dall'altro. Se la
tabella cresce o cala, le righe della nota sotto scivolano al loro posto in
260 ms invece di saltare. Annulla e ripeti fanno lo stesso moto al contrario,
perché il moto si legge dalla tabella di prima e da quella di dopo. Si muovono
soltanto `transform` e `opacity`, con `apps/client/src/moto/`; oltre 600 celle
la tabella non anima i cambi, e col moto ridotto sta ferma.

Le barre «Aggiungi una riga» e «Aggiungi una colonna» compaiono sfumando in
120 ms quando il puntatore arriva sulla tabella o la griglia prende il fuoco, e
alla pressione si stringono un poco; le lettere e i numeri compaiono sfumando
in 120 ms, e al passaggio e alla scelta prendono fondo e colore in 100 ms.

### Sul disco

Ogni gesto è una modifica del testo nella cronologia del riquadro, in un passo
d'annullamento, e riscrive soltanto la tabella. Cambiare il contenuto di una
cella tocca soltanto quella cella, spazi compresi; aggiungere, togliere,
spostare, ordinare o allineare riscrive la tabella incolonnata: ogni colonna
larga quanto la sua cella più lunga (almeno tre), le celle allineate come dice
il delimitatore. Una tabella che è già incolonnata così resta incolonnata anche
quando cambia una cella. Una pipe in una cella diventa `\|`, un a capo `<br>`.
Anche quando la tabella si incolonna di nuovo, il testo cambia soltanto dove
cambia: le righe uguali restano intatte, e il cursore e la selezione degli
altri riquadri sulla stessa nota restano al loro posto.

Ciò che si scrive in una cella aperta entra nel testo della nota a ogni
battuta, come nel resto della nota: la bozza e il salvataggio lo portano sul
disco anche se la cella resta aperta, e «Salvato» vuol dire che il file ha
anche quel testo. Un accento o una composizione annullati prima di scrivere
qualcosa lasciano la cella com'era. Le battute di una cella fanno un solo passo d'annullamento,
registrato quando la cella si conferma; Escape rimette la tabella com'era,
byte per byte. I passi di prima della cella restano interi: dopo una cella
confermata o lasciata con Escape, l'annullamento che toglie la tabella appena
inserita la toglie tutta e rimette il testo di prima. Dopo un Escape, Ripeti
può rimettere le battute lasciate, una alla volta.

Un comando della barra dato con la cella aperta conferma soltanto ciò che si è
scritto (senza accettare un'eventuale proposta di completamento) e poi si
applica sul testo confermato, in due passi d'annullamento. Un comando che in
quella cella non vale lascia la cella aperta; i comandi di formattazione
(grassetto, corsivo, togli formattazione…) la riaprono col cursore in fondo
per continuare a scrivere, mentre i comandi che spostano la cella o aggiungono
o tolgono righe e colonne, come anche i «+» della griglia, la lasciano chiusa.
L'allineamento sta soltanto nel menu contestuale della griglia: aprirlo su
un'altra cella conferma e chiude la cella aperta prima di allineare (il tasto
destro dentro il campo resta del campo).

Se la tabella cambia da un'altra parte (il file sul disco o un altro riquadro),
la cella resta aperta e segue la sua riga e la sua colonna. Se cambia proprio
quella cella, il campo prende il testo nuovo, Escape torna a quello e un avviso
riporta ciò che si era scritto ogni volta che del testo appena scritto viene
sostituito; se nel campo c'è testo non ancora entrato nella nota (per esempio
una composizione in corso), resta nel campo e un avviso riporta l'altro, al più
una volta per apertura. Con la cella aperta, Annulla e Ripeti dello stesso
riquadro fanno seguire il campo senza avvisi ed Escape torna al testo
dell'apertura.

Se la cella non c'è più o non si riconosce con certezza (per esempio perché
sono cambiate insieme righe e colonne), si chiude senza scrivere niente: se vi
si era scritto, un avviso riporta quel testo, e nessuna battuta o comando
scrive finché non si sceglie di nuovo una cella con le frecce o con un clic.

Se la nota diventa di sola lettura mentre una cella è aperta, alla battuta
successiva o quando la si lascia la cella si chiude senza scrivere niente, e un
avviso riporta il testo che non è entrato. Nel campo aperto Mod+Z e
Mod+Maiusc+Z (e Ctrl+Y fuori dal Mac) annullano e ripetono ciò che si è scritto
nel campo, anche su Linux.

Le celle mostrano la resa in riga (grassetto, codice, link, formule); Mod+clic
segue un link o un tag. Con la griglia a fuoco la barra di formattazione agisce
sulle celle selezionate: formattazione in riga e operazioni sulla tabella;
titoli, elenchi e blocchi sono spenti. Una selezione portata dentro la tabella
(la tabella appena inserita con la prima intestazione scelta, una ricerca)
passa alla griglia, sulla sua cella, e nel testo resta il cursore all'inizio
della tabella: la bolla del testo selezionato non compare sopra la griglia
mentre si scrive in una cella. In sola lettura la griglia si seleziona
e si copia, ma non si scrive; Tab dall'ultima cella e Maiusc+Tab dalla prima
portano il fuoco fuori dalla tabella.

## Nei documenti

Nelle tabelle di un documento Word il cursore resta nel testo e le frecce sono
del testo. Tab e Maiusc+Tab vanno alla cella dopo e prima. Una tabella nuova
nasce da **Inserisci › Tabella**, scegliendo righe e colonne sulla griglia. Col
cursore in una cella, la sezione **Tabella** del vassoio e «Tabella ▸» del menu
del tasto destro aggiungono righe sopra e sotto e colonne a sinistra e a
destra, e tolgono la riga, la colonna o tutta la tabella. I gesti del foglio
di questa pagina valgono per le note e i fogli di calcolo, non per i documenti.

## Nei fogli

Il foglio ha gli stessi gesti con le regole della Tabella: Maiusc+Spazio,
Mod+Spazio, Mod con una freccia, Invio e Tab dentro la selezione, il segno del
taglio, Maiusc+F8. Mod+D, Mod+R, Mod+«+» e Mod+«−» li esegue col suo
catalogo, come Excel: su un intervallo che non prende righe o colonne intere
Mod+«+» e Mod+«−» chiedono come spostare le celle. Alt+= mette la formula
della somma, il quadratino tirato o cliccato due volte continua la serie
(anche i giorni e i mesi) e le intestazioni scelgono la colonna o la riga,
sempre col catalogo del foglio. Il completamento, Mod+;, Alt con le frecce e
le intestazioni da trascinare per spostare righe e colonne il foglio non li
ha, e la prova comune lo dice.
Nel foglio trascinare le intestazioni allarga la scelta, come in Excel. La
griglia dei fogli è descritta in
[Editor e anteprima](editor-and-preview.md#la-griglia).

## La somma nella banda

Con due o più celle numeriche scelte in una tabella della nota in Scrittura o nella
tabella di una Base, la banda in fondo mostra «Somma · Media · Conteggio» al
posto del conto delle parole; con una cella sola, o senza numeri, torna il
conto. Il conto si fa nella shell, senza chiamate al core, in un passo solo
anche su diecimila celle.

- Un numero si legge com'è scritto nella lingua della nota (`lang:` nel
  frontmatter, anche nella forma `it_IT`, se no quella dell'app): «1.240,5» in
  italiano, «1,240.5» in inglese, lo spazio come separatore in francese. La
  forma del computer «1240.5» vale soltanto dove il punto non separa le
  migliaia: in italiano «15.11» e «12.30» sono una data e un'ora, e non
  contano. Segno, valute (€ $ £ ¥) e percento sono permessi; un numero tra
  parentesi è negativo, come nei conti: «(1.234)», «(€ 1.240,50)». Testo,
  date, celle vuote e testo barrato (`~~100~~`) non contano. Il grassetto o il
  codice attorno al numero non lo cambiano. La riga d'intestazione non conta
  mai.
- Il conteggio è quello delle celle numeriche. I risultati si scrivono nella
  lingua delle celle, al più con le cifre dopo la virgola delle celle (la
  media almeno due) e senza zeri in fondo: «1,50» e «1,00»
  fanno «2,5».
- Se tutte le celle contate sono percentuali, somma, media, minimo e massimo
  si scrivono in percento: «10%» e «20%» fanno «Somma 30%». Se sono miste, una
  percentuale vale la sua frazione («50%» è 0,5) e i risultati sono numeri:
  «50%» e «2» fanno «Somma 2,5».
- Un clic su una voce la copia negli appunti e lo dice con un avviso; il tasto
  destro sulla banda, o il tasto Menu e Maiusc+F10 su una voce, sceglie le
  voci (anche Minimo e Massimo). La scelta dura quanto la sessione, e almeno
  una voce resta accesa. I conti si sentono anche a voce, da una regione
  cortese (`role="status"`) che parla quando cambiano.
- Nella Base le celle si scelgono con il clic, Maiusc+clic, il trascinamento,
  o Maiusc con le frecce dalla cella (le righe dei gruppi si saltano). Nel
  campo aperto Maiusc con le frecce sceglie il testo: Escape lascia il campo
  senza scriverlo e porta alla cella, da cui le frecce scelgono le celle.
  Quando la Base si ridisegna (un'altra nota salvata, un gruppo chiuso) la
  scelta resta se le sue celle d'angolo ci sono ancora, con la stessa nota e
  la stessa colonna; se ne va con Escape, con la ricerca, cambiando vista o
  quando una delle due non c'è più. La tabella della Base non è una griglia
  ARIA (non ha la navigazione con le frecce): la scelta si sente dalla voce
  della banda. Una Base dentro una nota non porta la somma nella banda.

## Dove si trova

- `apps/client/src/tabella/` (tasti, navigazione, selezione, comandi, appunti,
  serie, somma, completamento, cornice e moto)
- `apps/client/src/editors/text/profiles/markdown/table-grid.ts`,
  `table-model.ts` e `table-widget.ts`
- `apps/client/src/editors/documenti/bar/` (i comandi delle tabelle nei documenti)
- `apps/client/src/editors/grid/engine.ts` (coi pacchetti `engine-*.ts`) e `shortcuts.ts`
- `apps/client/src/panels/format-bar.ts` (i tasti della tabella per il dito)
- `apps/client/src/theme/scrittoio/skin/tabella.css`
- `apps/client/src/shells/scrittoio/frame/selection-sum.ts` (la somma nella
  banda) e `apps/client/src/editors/base/surface.ts` (le celle della Base)
