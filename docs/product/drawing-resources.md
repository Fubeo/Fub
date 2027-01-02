# Disegni, risorse

> **Per chi:** chi apre e cambia disegni con sfumature, motivi, punte di
> freccia, ritagli, maschere od ombre, fatti con una versione precedente o
> con un altro programma.
> **Risultato:** sapere quali oggetti restano modificabili, come si vedono,
> che cosa ne fanno i comandi e gli appunti.

Una sfumatura, un motivo, un marcatore, un ritaglio, una maschera, un
filtro o il tracciato che un [testo segue](drawing-typography.md#il-testo-su-tracciato)
non si disegnano da soli: stanno nelle risorse del disegno, e gli
oggetti li usano per nome. Un [disegno](drawing.md) li legge, li mostra e
li tiene veri mentre lo si cambia; come il file li scrive è in [Formato della
scena, risorse](../reference/scene-format-resources.md).

## Che cosa resta modificabile

- **Un oggetto che usa una risorsa del disegno** si sceglie, si sposta, si
  trasforma e si cambia come gli altri, se la risorsa è nelle risorse del
  disegno e il formato la conosce tutta. È il caso dei disegni di Fub
  e di molti SVG di altri programmi.
- **Ciò che il formato non conosce resta estraneo**, insieme a chi lo usa:
  una sfumatura che ne eredita un'altra, come Inkscape le scrive spesso, una
  sfumatura accanto agli oggetti, come in Illustrator, un filtro con una
  trama o un'immagine, una risorsa con uno stile CSS. Si vede com'è, e si
  sposta e si elimina intero.
- **Un riferimento a un nome che il disegno non ha** si disegna senza la
  risorsa, e la diagnostica lo segnala (S014).

## Come si vedono

Sul foglio le risorse sono vive: un oggetto con una sfumatura la mostra
mentre lo si sposta o lo si ridimensiona, e due disegni aperti insieme non si
scambiano le risorse, anche se hanno gli stessi nomi. Gli oggetti estranei
portano nella loro immagine le risorse che usano. In Visualizzazione e
nell'esportazione il file è quello che è.

## Il pannello delle proprietà

- **Un riempimento o un contorno con una risorsa** si legge «Sfumatura»,
  «Campitura», il nome di un motivo del documento o «Motivo». Il pulsante del
  colore accanto mostra i punti della sfumatura, da sinistra a destra o dal
  centro, le righe della campitura, o una scacchiera per un motivo. Non ci
  sono più le sezioni che le cambiavano (decisione 0231): [Disegni,
  sfumature](drawing-gradients.md), [Disegni, campiture e
  motivi](drawing-patterns.md).
- **Scrivere un colore** e confermarlo mette il colore al posto della
  risorsa, in un passo di annulla; `Esc` prima di confermare torna alla
  risorsa, e `Invio` senza aver cambiato niente non fa niente.

## I comandi

- **Duplica** copia le risorse proprie dell'oggetto, una volta sola anche
  se più oggetti duplicati le usano, e con nomi nuovi: cambiare la copia non
  cambia l'originale. Le risorse condivise, come una [punta di
  freccia](drawing-tips.md), e quelle scritte da un altro programma restano
  in comune. Nel Completo col motore un motivo fa eccezione: la copia ne riceve
  uno suo ([Disegni, motivi](drawing-patterns.md)).
- **Separa** (`Ctrl+Maiusc+G`) non separa un gruppo con un ritaglio, una
  maschera, una fusione, un isolamento, degli effetti o un filtro, che valgono
  per tutto il gruppo, e lo dice; con più
  gruppi separa gli altri e dice quanti ne restano interi. Allo stesso modo
  «Togli il collegamento» lascia un collegamento con un effetto ([Disegni,
  ritagli e maschere](drawing-masks.md)).
- **Eliminare** un oggetto toglie anche le risorse proprie o condivise che
  nessun altro usa più, nello stesso passo di annulla; quelle scritte da un
  altro programma restano.
- **Più oggetti con la stessa risorsa propria** possono nascere da Separa:
  la usano insieme, e resta finché
  uno di loro la usa. «Incolla lo stile» dà invece a ogni oggetto la sua
  copia.

## Copiare e incollare

- **Copiare** mette negli appunti le risorse che gli oggetti usano, anche
  quelle di un colore che ereditano dal gruppo, in un `defs` dell'SVG
  ([Disegni, appunti](drawing-clipboard.md)).
- **Incollare** porta le risorse che ciò che entra usa fra quelle del
  disegno, prima di chi le usa; le altre del `defs` incollato se ne vanno.
  Una risorsa propria arriva sempre con un nome nuovo. Una condivisa, o di
  un altro programma, si riusa se il disegno ne ha già una con lo stesso
  nome e lo stesso contenuto, altrimenti arriva con un nome nuovo: così un
  giro di copia e incolla nello stesso disegno non raddoppia le risorse.
- **Un campione** si riusa se il disegno ha lo stesso, con lo stesso nome
  nel file, anche se intanto ha cambiato colore o nome; o un campione che si
  chiama allo stesso modo, con le maiuscole a parte, e ha lo stesso colore.
  Chi lo usa ne prende il colore come ripiego. Altrimenti arriva, e se il suo
  nome è già preso, o si legge come un colore, prende il primo libero,
  «Vermiglio 2» ([Disegni, colori](drawing-colors.md#fra-disegni)).
- **Uno stile** si riusa se il disegno ha lo stesso, con lo stesso nome nel
  file e lo stesso tipo; o uno del suo tipo che si chiama allo stesso modo,
  con le maiuscole a parte, e ha lo stesso aspetto, anche con le sue
  sfumature. Altrimenti arriva con le sue, e con un nome già preso prende il
  primo libero ([Disegni, stili](drawing-styles.md#appunti-e-duplica)).
- **Le risorse estranee** che ciò che entra usa arrivano anch'esse fra
  quelle del disegno, e restano estranee con chi le usa.
- **Un SVG con un foglio di stile** tiene le sue risorse nel suo gruppo, come
  il resto: il foglio potrebbe sceglierle, e spostarle cambierebbe ciò che
  si vede.

## La scheda Risorse

Col Disegno completo acceso e il suo motore, l'ispettore ha la scheda
**Risorse**, fra Livelli e Cronologia. Mostra le cose che il disegno e le sue
famiglie portano:

- **Campioni**: i colori con un nome che il documento ha. Il conto dice
  quanti sono («24 campioni»); senza, la sezione dice che il disegno non ne
  ha. Si scelgono, si danno agli oggetti scelti, si fanno e si cambiano
  ([Disegni, colori](drawing-colors.md#i-campioni-nella-scheda-risorse)). Sono i campioni
  del documento: quelli delle librerie e della tavolozza del motore arrivano
  con le loro famiglie.
- **Simboli**: i simboli del disegno, ognuno con le sue istanze, coi
  comandi del pannello Simboli di VectorCraft e le sue librerie
  ([Disegni, simboli](drawing-symbols.md#nel-disegno-completo)).
- **Le sezioni delle famiglie**, nell'ordine della mappa. Ognuna si apre e si
  chiude dalla sua intestazione, e la sua lista è quella che la famiglia
  porta. Quando ce ne sono molte, la scheda scorre dentro sé: il titolo
  della scheda e le altre sezioni restano dove sono.

Una sezione che non si apre dice che la parte non si è aperta, con
«Riprova» per caricarla di nuovo; le altre restano com'erano.

La scheda non c'è con il componente «Disegno completo» spento, senza il
motore del disegno o nello spazio Semplice: le risorse restano nel disegno
come sono, e l'ispettore mostra le sue schede di sempre.

## Chi monta l'editor

Le risorse dell'editor stanno in
`apps/client/src/editors/spatial/tools/resources.ts`, gli appunti in
`clipboard.ts`, e la superficie le disegna con `painter/paint.ts`. La scheda
Risorse è `tools/resources-panel.ts`: le sue sezioni arrivano dal registro
`completo/sezioni.ts`, che una famiglia riempie con `registraSezione` nel
suo `registra(ctx)`. Campioni è `completo/campioni-sezione.ts`, registrata
dal Completo; senza il Completo il pannello mostra i campioni da sé, senza
azioni.
