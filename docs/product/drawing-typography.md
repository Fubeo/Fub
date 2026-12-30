# Disegni, tipografia

> **Per chi:** chi apre un disegno con titoli, didascalie ed etichette, con
> parole in grassetto, in corsivo o di un altro colore, testi che vanno a
> capo in un riquadro o che seguono una curva.
> **Risultato:** sapere che cosa cambia il pannello di un testo, come un
> testo va a capo in un riquadro o scorre lungo un tracciato, e che cosa
> entra nel file.

Un testo di un [disegno](drawing.md) ha righe e **pezzi** di una riga, cioè
parole con un aspetto loro. L'editor non scrive più testi e non li cambia
sul posto: lo strumento Testo, il campo, il gruppo «Carattere» della barra e
il correttore se ne sono andati col livello Standard (decisione 0231). I
testi che un file ha già restano, si vedono, si spostano, si salvano
uguali, e il pannello delle proprietà ne cambia ancora l'aspetto. Un disegno
può portare anche testi che vanno a capo da sé in un riquadro, [in
area](#il-testo-in-area), o che scorrono lungo una linea, [su
tracciato](#il-testo-su-tracciato). Come il file li scrive è in [formato
della scena, testo](../reference/scene-format-text.md). Col Disegno completo
acceso un testo nuovo si scrive col suo strumento Testo, e il carattere e il
paragrafo si cambiano dalla scheda Design ([nel Disegno
completo](#nel-disegno-completo)).

## Il pannello

Il pannello delle proprietà ([Disegni, proprietà](drawing-properties.md))
legge un testo intero, righe e pezzi: un valore che i pezzi hanno diverso è
**misto**: un campo lo dice, e un interruttore misto si vede a metà. Ciò
che vi si scrive vale per tutto il testo, e toglie lo stesso attributo alle
righe e ai pezzi; ogni cambio è un passo di annulla col suo nome.

- **Stile**: un corpo e un peso insieme. Un testo che non è di nessuno
  stile è «Su misura».

  | Stile | Corpo | Peso |
  |---|---|---|
  | Titolo | 64 | Grassetto |
  | Sottotitolo | 48 | Semigrassetto |
  | Titoletto | 40 | Semigrassetto |
  | Testo | 32 | Normale |
  | Didascalia | 24 | Normale |

- **Carattere**: Inter, Literata o JetBrains Mono, ciascuno col suo corsivo.
- **Dimensione**, in punti, o in pixel in un documento in pixel.
- **Peso**: Leggero, Normale, Medio, Semigrassetto, Grassetto, Extragrassetto
  e Nero, da 300 a 900. Un peso che non è del menu c'è, col suo numero.
- **Enfasi**: grassetto, corsivo, sottolineato e barrato, una fila di
  interruttori. Uno misto si accende; il grassetto è acceso da Semigrassetto
  in su, e spento torna Normale.
- **Interlinea**, per un testo di più righe: quanto scende una riga, in
  percentuale del corpo più grande fra lei e quella prima. Di partenza è il
  125%.
- **Spaziatura** delle lettere, in percentuale del corpo che ogni pezzo ha:
  un pezzo più grande ha lo spazio più largo.
- **Allineamento**: a sinistra, al centro o a destra del punto d'ancoraggio.

Sottolineato e barrato scritti su tutto il testo hanno il colore del testo,
anche sotto un pezzo di un altro colore: SVG dipinge la linea col
riempimento di chi la scrive. Scritti su un pezzo hanno il colore del pezzo.

## Nel Disegno completo

Col Disegno completo acceso la casella del testo della colonna ha anche
**Testo (Completo)**, il Testo di punto del motore.

- **Un clic** sul foglio apre la casella dove si scrive, col cursore che
  lampeggia: si scrive con la tastiera e con i metodi d'immissione (l'IME
  delle lingue con la composizione, le lettere accentate composte, le emoji),
  Invio va a capo, Backspace cancella. Le scorciatoie a un tasto, mentre si
  scrive, sono lettere del testo.
- **Esc** conferma il testo e torna alla Selezione, col testo nuovo scelto;
  anche un clic altrove o un altro strumento lo confermano. Una casella vuota
  non scrive niente.
- **Annulla** dopo una parola chiude la casella e toglie il testo intero, un
  passo solo.
- Il testo nuovo nasce col carattere e il corpo del Testo del Semplice
  (Inter, 32, scritto `font-family="Inter, sans-serif"`), non con quelli di
  serie del motore: si cambiano dopo, da Carattere. Un testo che c'era resta
  nel suo carattere. Le righe vanno a capo con un a capo
  semplice anche se si incolla un testo con gli a capo di Windows.

Nella scheda Design, con un testo scelto, ci sono due sezioni:

- **Carattere**: la **Famiglia**, col selettore dei caratteri (cerca, i
  recenti, quelli del documento, quelli di Fub); lo **Stile**, cioè il peso
  con o senza corsivo («Grassetto corsivo»), «Misto» se i testi scelti ne
  hanno più d'uno; il **Corpo**, nell'unità del documento; la **Spaziatura**
  delle lettere, in percentuale del corpo.
- **Paragrafo**: l'**Allineamento**, a sinistra, al centro o a destra.

Ogni cambio manda un comando solo e vale per tutti i testi scelti; i valori
sono quelli che il pannello ha già. Le stesse righe escono dal pannello
(Carattere, Dimensione, Peso, Spaziatura, Allineamento); l'Enfasi resta, per
sottolineato e barrato, e restano lo Stile di Fub e l'Interlinea. Spento il
Completo, il pannello è quello di sempre. Le sezioni non hanno ancora un
campo per l'interlinea: il comando del motore la scrive (le righe del testo
riscritte col loro `dy`), ma la riga resta quella del pannello. La crenatura
e i rientri del motore non ci sono ancora: il motore non li sa scrivere in un
SVG.

Col Completo il testo si fa e si cambia anche così:

- **Trascinare** col Testo (Completo) disegna un riquadro: il testo che vi si
  scrive è **in area** e va a capo nella sua larghezza. Un clic senza
  trascinare fa un testo da punto.
- **Testo in area**, nella stessa casella, come in VectorCraft: trascinato fa
  lo stesso riquadro. Un clic sul contorno di un rettangolo dritto, entro 4
  pixel, lo prende come cornice: il rettangolo se ne va e il testo va a capo
  nella sua larghezza, in un passo solo di Annulla. Un altro tracciato chiuso
  (un triangolo, un'ellisse, un rettangolo girato) è rifiutato, perché il
  file scrive di un testo in area solo la larghezza. Un clic lontano dai
  contorni fa un testo da punto.
- **Testo su tracciato**, nella stessa casella: un clic su un tracciato ci
  scrive sopra (vedi «Il testo su tracciato»).
- **Testo verticale**, nella stessa casella, come in VectorCraft: un clic
  fa un testo da punto che si legge dall'alto in basso, a colonne da destra
  a sinistra; Invio comincia la colonna dopo. Gli ideogrammi e i kana
  stanno dritti, le lettere latine e le cifre coricate. **Testo ›
  Orientamento › Verticale** e **Orizzontale** girano i testi da punto
  scelti, con lo stesso `id`; il punto d'aggancio resta dov'era. Un testo
  verticale in area o su tracciato il file non lo scrive ancora: Fub lo
  rifiuta invece di perderlo. Nel file è `writing-mode="vertical-rl"`
  ([formato del testo](../reference/scene-format-text.md), §10).
- **Testo › Converti in testo in area** mette un testo da punto in un
  riquadro largo quanto la sua riga più lunga; **Converti in testo per
  punti** lo toglie, e le righe restano quelle che si vedevano. Lo stesso
  `id` resta al testo.
- **Il doppio clic** su un testo scelto, con la Selezione, porta nel campo
  «Testo» dell'ispettore: le parole confermate sono un passo solo di
  Annulla, e nessun tasto va al motore mentre si scrive. Il comando
  **Modifica testo** (`text.editRange`) riceve il testo intero e cambia solo
  il pezzo diverso, così lo stile delle altre parole resta.
- **Il campo «Testo» di un testo in area** mostra i paragrafi come si
  leggono, con le righe del riquadro riunite, e le parole confermate passano
  da **Modifica testo**, che rifà gli a capo nel riquadro. Gli spazi, anche
  due di fila, e le righe vuote restano come sono scritti: salvato e
  riaperto, il testo si rilegge uguale carattere per carattere. Senza il
  motore del Completo il campo non c'è per un testo in area.
- **Testo › Maiuscole/minuscole** e **Testo › Crea contorni**: il secondo
  trasforma le lettere in tracciati pieni, che non si scrivono più (serve il
  carattere sul computer).
- **Modifica › Trova e sostituisci…** cerca in tutti i testi del disegno
  (maiuscole uguali, parole intere a scelta); **Trova successivo…** chiede le
  parole e sceglie il primo testo che le contiene dopo quello scelto, anche in
  sola lettura; se non ce n'è un altro la finestra lo dice. Una parola a cavallo di due stili non si
  trova.

Un testo in area cambiato dal Completo è riscritto intero, con gli a capo
nuovi, lo stesso `id` e gli altri attributi del file al loro posto. Senza i
caratteri sul computer il testo in area non si fa: il motore non sa dove
andare a capo, e lo dice.

Le sezioni sono in `apps/client/src/editors/spatial/completo/testo-sezioni.ts`,
la casella in `apps/client/src/editors/spatial/motore/scrittura.ts`, i comandi
nel motore (`crates/fub-disegno/src/famiglie/testo.rs`).

## Il testo in area

Un testo **da punto** va a capo soltanto dove lo dicono le sue righe. Un
testo **in area**, scritto da una versione precedente o da un altro
programma, va a capo da sé, nella larghezza di un riquadro, come una colonna
di giornale.

- **Una riga prende le parole che ci stanno.** Va a capo dopo uno spazio,
  che in fondo alla riga non conta, o dopo un trattino attaccato a una
  parola; una parola più larga del riquadro si spezza fra due lettere.
- **Un carattere più largo del riquadro** sta da solo sulla sua riga, che
  supera il riquadro.
- **L'allineamento** del testo vale anche per il riquadro: a sinistra il
  riquadro comincia dal punto d'ancoraggio, al centro ci sta a metà, a
  destra ci finisce, e le righe vi stanno allineate allo stesso modo.
  Cambiarlo nel pannello tiene il riquadro dov'è: si spostano le righe.

Gli a capo cambiano quando cambia il carattere: famiglia, corpo, peso,
corsivo e spaziatura. Il colore, il sottolineato, il barrato e
l'interlinea non li toccano. Quando un carattere resta più largo del
riquadro, dopo un cambio del pannello o «Incolla lo stile», l'annuncio lo
dice. La cornice scala un testo in area come ogni oggetto.

## Il testo su tracciato

Un testo su tracciato scorre lungo una linea, una curva o il bordo di una
forma, su una riga sola, e non va a capo. Il tracciato non si vede: dice
soltanto dove passa il testo, che sta dalla parte sinistra del suo verso,
sopra una linea tracciata da sinistra a destra. Fub lo disegna e lo
riscrive quando un disegno lo porta. Il Disegno completo ne fa uno nuovo
con **Testo su tracciato**, come VectorCraft: un clic su un tracciato o sul
contorno di una forma ci mette il testo, che comincia nel punto toccato; il
tracciato diventa del testo soltanto (non si vede più da solo), in un passo
solo di Annulla. Un clic lontano dai contorni fa un testo da punto, e Alt
tenuto passa a Testo in area. Mentre si scrive il testo scorre già sul
tracciato, che resta segnato da una linea sottile come guida. Fub non toglie
un testo da un tracciato.

**Dove comincia il testo.** Una forma si segue come la disegna SVG: un
tracciato, una linea o una spezzata dal primo punto, un rettangolo
dall'angolo in alto a sinistra e un'ellisse o un cerchio dal punto più a
destra, tutti e due in senso orario, così il testo sta fuori. Il testo
comincia nel punto del tracciato più vicino a dove cominciava, o tanto prima
o dopo quanto serve perché ci stia tutto. Uno più lungo del tracciato ne prende
l'inizio, il centro o la fine, secondo il suo allineamento, e le lettere che
escono dal tracciato non si vedono.

- **Toccare:** il testo si prende lungo il tracciato, lettera per lettera;
  una lettera che esce dal tracciato non si vede e non si tocca.
- **Le copie:** duplicare un testo su tracciato copia anche il suo
  tracciato, quando è suo soltanto, e la copia segue il proprio; un
  tracciato condiviso, o scritto da un altro programma, resta lo stesso per
  tutti e due. Gli appunti portano il tracciato col testo: incollato nello
  stesso disegno ne ha una copia sua, in un altro disegno ci arriva insieme.

## Lo stile copiato

«Copia lo stile» ([Disegni, appunti](drawing-clipboard.md#lo-stile)) prende
da un testo il carattere del suo primo carattere che si vede: famiglia,
corpo, peso, corsivo, spaziatura, sottolineato e barrato, e l'interlinea se
il testo ha più righe. «Incolla lo stile» li dà a tutto il testo, come il
pannello.

## Ciò che si vede è ciò che esce

Gli a capo di un testo in area sono gli stessi sul foglio, in Visualizzazione, in una nota e nel PNG: li scrive il file, e nessuno li ricalcola.
Il corsivo è quello vero di ciascun carattere, non il tondo inclinato. In
Visualizzazione, in una nota e nel PNG copiato il disegno porta dentro i caratteri
che i suoi testi nominano, e il corsivo soltanto se un testo lo chiede: tutti
e sei i file di Fub insieme stanno sotto i 384 KB, e quelli del
[vault](drawing-fonts.md) entro i 64 MiB di un disegno. Il banco di fedeltà
(`apps/client/bench/fidelity.mjs`) confronta pixel per pixel il foglio, la
Visualizzazione e il PNG anche su righe con pezzi, corsivi, spaziatura e
decorazioni, su testi in area e su tracciato, e prova di vedere un corsivo
che manca. Prova anche gli a capo, in italiano e in inglese, in ogni
carattere dell'app, con pezzi e spaziatura: ogni riga che Fub scrive sta
nel riquadro come la disegna il browser, ed è la più lunga che ci sta. Con la
spaziatura il browser non fa le legature, e la misura nemmeno: il banco
prova anche la strada di dove il canvas non sa mettere la spaziatura, come
in WebKit, in cui la misura separa le lettere con uno ZWNJ.

## Il file

```xml
<text id="o9i0j1k2l" x="720" y="460" fill="#000000" font-family="Inter, sans-serif" font-size="32">
  <tspan x="720" dy="0">Evaporazione</tspan>
  <tspan x="720" dy="40" font-style="italic">in <tspan fill="#0072b2" font-weight="bold">pioggia</tspan></tspan>
</text>
```

Un pezzo è un `tspan` dentro una riga, con gli attributi di presentazione
che la riga non ha: colore, carattere, corpo, peso, corsivo, spaziatura e
decorazioni. Un testo scritto da un altro programma con i pezzi si apre coi
suoi pezzi; uno che il formato non sa riscrivere intero si apre con le sue
righe.

```xml
<text id="o1a2b3c4d" fub:wrap="240" x="40" y="60" font-size="20">
  <tspan x="40" dy="0">Il testo in area va a</tspan>
  <tspan fub:join="space" x="40" dy="25">capo da sé.</tspan>
</text>
<text id="o5e6f7g8h" font-size="24" text-anchor="middle">
  <textPath startOffset="50%" href="#r9i0j1k2l">Sopra <tspan font-weight="bold">la</tspan> collina</textPath>
</text>
```

Un testo in area scrive la larghezza del riquadro, `fub:wrap`, e su ogni
riga che continua un paragrafo come continua, `fub:join`: le righe sono già
spezzate, e un programma che non conosce Fub le disegna uguali, senza
il riquadro. Un testo su tracciato ha un `textPath` che rimanda al suo
tracciato, fra le [risorse](drawing-resources.md) del disegno, e da dove
comincia, qui a metà; un browser lo disegna come il foglio.

## Chi monta l'editor

Il modello delle righe e dei pezzi sta in
`apps/client/src/editors/spatial/tools/rich.ts`, la lettura e la scrittura
del pannello in `look.ts` e `fields.ts`, i caratteri in `text.ts` e
`picture.ts`, gli a capo del testo in area in `wrap.ts`, con le misure dei
caratteri in `measure.ts`.
