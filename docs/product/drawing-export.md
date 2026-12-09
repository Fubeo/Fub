# Disegni, esportare

> **Per chi:** chi porta un disegno fuori da Fub, in un altro documento, in una
> presentazione o sulla carta.
> **Risultato:** sapere che file fa «Esporta…», come si sceglie che cosa
> esportare, che cosa ci entra e dove lo si ritrova.

Un [disegno](drawing.md) è già un SVG che ogni browser apre. «Esporta…» ne fa
anche un PNG o un JPEG, per i programmi che vogliono un'immagine, un SVG
pulito, per il web, un PDF, per chi legge e per stampare, anche in
tipografia, o un file di Excalidraw o di draw.io, per continuare a lavorarci
in quei programmi: il disegno intero, la selezione o le
[tavole](drawing-boards.md).
Il disegno non cambia. Le
annotazioni di un PDF hanno i loro due export, descritti in [Annotazioni dei
PDF](pdf-annotations.md#esportare).

## Da dove

- **In tutti e due gli spazi «Esporta…»** apre la finestra «Esporta», qui
  sotto. Fra le [parti dell'editor](drawing-custom.md#che-cosa-porta-una-parte)
  è la parte «Finestra «Esporta»».
- **Senza la finestra**, per chi monta l'editor senza quella parte,
  «Esporta…», nella palette dei comandi, chiede il formato: PNG o PDF,
  ciascuno con una riga che dice che cosa dà, per il disegno intero.
- **Il menu del riquadro** ha una voce per formato, «Esporta come PNG» ed
  «Esporta come PDF», i due export di serie del disegno intero; con la
  finestra, prima di loro, «Esporta…», che la apre.
- **Il menu File del Disegno completo** ha le voci di VectorCraft.
  - «Esporta come…» apre la finestra con le scelte di sempre.
  - «Esporta come PNG…», «Esporta come SVG…» e «Salva come PDF…» la aprono
    già sul loro formato. Esportano le tavole, o il disegno intero se non ce
    ne sono, anche quando l'ultima volta si era esportata la selezione: la
    selezione ha la sua voce.
  - «Esporta selezione…» apre la finestra sulla selezione; senza oggetti
    scelti è spenta, e dice perché.
  - Le altre scelte (misura, sfondo, pagina) restano quelle ricordate. Come
    il resto dell'export, le voci ci sono anche in sola lettura.

L'export lo fa l'host leggendo il file del vault, quindi c'è in Disegno e in
Visualizzazione, in un disegno in sola lettura, in un SVG che l'editor mostra senza
modificarlo, e anche quando il codice dell'editor non è ancora arrivato o non
arriva: allora «Esporta…» chiede il formato come senza la finestra. Serve la
feature `draw` dell'host, la stessa che apre i disegni; senza, le voci non ci
sono.

## La finestra «Esporta»

A sinistra le scelte, in quattro gruppi e, per il PDF, un quinto; a destra
l'anteprima, con la misura del file sotto. Su uno schermo stretto
l'anteprima va sopra.

- **Che cosa:** il disegno intero; la selezione, se c'è, col numero degli
  oggetti; le tavole, se il disegno ne ha, ciascuna con la sua casella.
  Senza una tavola scelta non si esporta, e la finestra lo dice. La
  selezione si sceglie soltanto dove la si vede, sul foglio del Disegno.
- **Il formato:** PNG, JPEG, SVG, PDF, Excalidraw o draw.io, ciascuno con
  una riga che dice che cosa dà.
- **La misura**, per PNG e JPEG: la scala, da 1× a 4×, o la larghezza in
  pixel, da 1 a 16 384, che parte da quella della scala di prima.
- **La pagina**, per il PDF, nel Completo: la carta, l'abbondanza e i
  segni, descritti in [Per la stampa](#per-la-stampa).
- **Lo sfondo:** la carta, o trasparente. Il JPEG non ha la trasparenza: esce
  sempre con la carta, e la finestra lo dice.

**L'anteprima** è proprio ciò che l'host scrive, prima di scriverlo: il
disegno ritagliato sulla tavola o sulla selezione, coi suoi caratteri e le
immagini del vault, il più grande possibile nel suo riquadro. Sotto c'è
una scacchiera dove il file sarà trasparente, il bianco per il JPEG e il
PDF; un PDF su una carta col suo formato si vede sulla sua carta, col
disegno al suo posto, l'abbondanza e i segni. Con più file, o più pagine del PDF, «‹» e «›» li sfogliano uno alla
volta, «File 2 di 3: Evaporazione». La misura sotto è quella del file: i
pixel, contati come li conta l'host, le unità dell'SVG o le pagine del PDF
in millimetri. Una misura che passa i limiti di un'immagine esce ridotta, e
la finestra lo dice prima.

**La selezione** si esporta per id: l'export trova gli oggetti nel file così.
Un oggetto scelto senza id lo riceve quando si esporta, in un passo che si
annulla, e la finestra lo dice prima; in un disegno in sola lettura non può
riceverlo, e la selezione non si sceglie. Se il disegno cambia mentre la
finestra è aperta, la selezione non si esporta: lo si dice, e la si
riapre.

**Dalla tastiera** la finestra si usa tutta: `Tab` va da un gruppo all'altro,
le frecce scelgono dentro il gruppo, `Invio` esporta anche da una scelta o
da una casella, `Esc` chiude, e il fuoco torna dov'era.

**Le scelte si ricordano** per disegno, su questa macchina e non nel vault,
come la griglia: per gli ultimi 100 disegni esportati. La selezione si
ricorda come scelta, i suoi oggetti no; delle tavole si ricordano quelle
tolte, così una tavola nuova parte scelta. Si ricorda anche la pagina del
PDF.

## I formati

- **PNG:** di serie al doppio della misura del disegno, un'unità del disegno
  due pixel per lato, nitida anche su uno schermo denso. Dove il disegno non
  dipinge niente il PNG è trasparente.
- **JPEG:** la stessa immagine posata sul bianco, più leggera, qualità 90.
- **SVG pulito:** il disegno come lo vuole il web, senza ciò che serve
  soltanto a Fub: gli attributi del namespace `fub`, i commenti, le risorse
  che nessuno usa, i numeri con più cifre del necessario. Le immagini del
  vault ci entrano coi loro byte, perché fuori dal vault il loro percorso non
  porta a niente, finché l'export resta entro 32 MiB: quelle di troppo
  tengono il percorso, e il log lo dice. Non porta contenuto attivo, perché
  un browser lo eseguirebbe: gli script, i gestori `on…`, i collegamenti
  `javascript:` e, dentro un `foreignObject`, i riquadri che caricano altre
  pagine (`iframe`, `object`, `embed`) se ne vanno. Si apre in ogni
  programma di grafica, e si vede come il disegno.
- **PDF:** vettoriale, le forme e i tratti restano curve, nitide a ogni
  ingrandimento, e il testo resta testo, che si seleziona; le fusioni
  restano vettoriali, e gli [effetti](drawing-effects.md#in-visualizzazione-e-nellexport),
  che il PDF non ha, si dipingono a 300 punti per pollice. Il disegno e la
  selezione sono una pagina; le tavole una pagina per tavola, nell'ordine
  del disegno, ciascuna della sua misura e con un segnalibro col suo nome,
  o tutte sulla stessa carta. Il titolo del disegno va fra le proprietà del
  file.

- **Excalidraw:** un file `.excalidraw` che Excalidraw apre e modifica.
  Rettangoli, angoli tondi compresi, ellissi, rombi, linee, frecce e
  connettori restano forme di Excalidraw, coi colori, la trasparenza, lo
  spessore, la rotazione, i gruppi, i blocchi e i collegamenti; un connettore
  resta agganciato ai suoi oggetti, e l'etichetta di una forma o di una
  linea resta legata a lei. I testi restano testi, nel carattere di
  Excalidraw più vicino; le tavole diventano riquadri (*frame*) col loro nome;
  le immagini restano immagini.
- **draw.io:** un file `.drawio` che draw.io (diagrams.net) apre e modifica.
  Le forme diventano celle e i connettori archi agganciati, coi lati da cui
  escono ed entrano e i loro gomiti; le etichette sono il testo della cella,
  i livelli restano livelli, i caratteri i loro, i tratteggi esatti. Le
  tavole sono un file solo, una pagina per tavola col suo nome; il disegno
  intero è una pagina.

In Excalidraw e in draw.io ciò che non ha una forma loro, cioè un tratto a
mano libera, un tracciato con curve, un riempimento sfumato o a motivo, un
effetto, un'istanza di un simbolo, un testo su un tracciato, esce come
immagine SVG dentro il file: si vede uguale, ma non si modifica come una
forma. In draw.io lo è anche un poligono che non è un rombo. Le note
dell'export dicono quanti oggetti sono diventati immagini e che cosa altro
cambia: gli oggetti e i livelli nascosti, che restano fuori; in Excalidraw i
livelli fusi in uno, i caratteri sostituiti, i tratteggi e le punte
avvicinati e gli stili misti di un testo ridotti al primo; in draw.io i
gruppi sciolti e, per il disegno intero, le tavole su una pagina sola.

**La misura delle immagini.** Un'immagine resta entro 16 384 pixel per lato e
32 milioni di pixel in tutto: oltre, esce alla scala più grande che ci sta.
PNG e JPEG portano la densità della scala, 96 punti per pollice a 1×, così un
programma di impaginazione li mette alla misura del disegno. Una pagina del
PDF grande quanto il disegno misura il disegno, la tavola o la selezione, a
0,75 punti per unità.

## Per la stampa

Il gruppo «Pagina» della finestra dice su che carta va il PDF. C'è
nel Completo, e per chi monta l'editor con le sue parti, con la parte «Pagina di stampa del PDF»;
senza, e di serie, la carta è «Grande quanto il disegno»: la pagina misura
il disegno, come sempre. Le scelte della pagina si ricordano anche quando
il gruppo non c'è.

- **La carta:** A2, A3, A4, A5 e A6, Lettera US, Legale US e Tabloid, o un
  formato personalizzato, coi due lati in millimetri, da 10 a 5 000.
  «Orientamento» la gira «Come il disegno», in verticale o in orizzontale.
  Il disegno sta al centro, dentro i «Margini», di serie 10 mm: «Alla sua
  misura, ridotto se non ci sta», o «Grande quanto la carta».
- **L'abbondanza:** quanto il disegno continua oltre il bordo da tagliare,
  per lato, fino a 25 mm, così chi stampa taglia senza lasciare un filo
  bianco. La carta della tavola si allarga con lei, e un oggetto che passa
  il bordo ci entra. Un disegno che non dice la sua misura, senza
  `viewBox` né larghezza e altezza, esce senza abbondanza, e la finestra lo
  dice.
- **I segni:** quelli di taglio agli angoli e quelli di registro a metà dei
  lati, fuori dall'abbondanza, nel colore che inchiostra ogni lastra.
- **Il posto:** se margini, abbondanza e segni non lasciano posto al
  disegno, la finestra lo dice e non esporta.

La misura sotto l'anteprima dice la carta e il disegno sulla carta, in
millimetri e in percentuale: «Carta 297 × 210 mm · disegno 158,8 × 105,8 mm
al 100%». Il PDF dice a chi stampa dove si taglia e dove finisce
l'abbondanza, e chiede di stampare senza adattare la pagina e di scegliere
il cassetto dalla sua misura.

**«Stampa…»**, nel centro attività accanto a «Salva…» di un PDF, lo apre
nel programma che il sistema usa per i PDF: da lì si stampa, con la
stampante, le copie e il fronte e retro del sistema. Se nessun programma
apre i PDF, il centro attività lo dice, e il PDF si salva e si stampa da un
lettore. Il PDF resta da salvare; dopo «Salva…» la stampa si fa dal file
salvato.

## Che cosa entra

Il file mostra ciò che mostra un browser che apre l'SVG: la pagina del disegno,
la tavola o il riquadro della selezione, con quello che ci sta sopra. Ciò che
sta fuori resta fuori; della selezione entrano soltanto gli oggetti scelti,
con la carta sotto se lo sfondo è la carta.

- **Immagini incollate:** entrano coi loro byte, se sono PNG, JPEG, GIF o WebP.
  Il formato lo dicono i byte, non il tipo dichiarato. Un SVG incorporato come
  immagine resta fuori.
- **Immagini del vault:** entrano coi loro byte, con le stesse regole, fino a
  64 MiB per disegno; quelle oltre restano fuori. Il percorso si risolve dalla
  cartella del disegno, come un [collegamento](drawing.md#collegamenti), e mai
  fuori dal vault ([Disegni, immagini](drawing-images.md)).
- **Il resto:** un'immagine presa da un indirizzo del web, da un file che nel
  vault non c'è o da un percorso che ne esce resta fuori. Al suo posto non c'è
  niente: il riquadro tratteggiato del foglio non entra nel file. L'SVG
  pulito ne tiene l'indirizzo o il percorso, come il disegno.

### I caratteri

Un disegno esportato usa i caratteri di Fub, compresi nel programma, e i
[caratteri del vault](drawing-fonts.md) che i suoi testi nominano: Literata
con le grazie, Inter senza grazie e JetBrains Mono a spaziatura fissa, in
tondo e in corsivo, a ogni peso, e i file `.ttf`, `.otf`, `.woff` e `.woff2`
del vault con la faccia che sceglierebbe un browser. Le famiglie `serif` e
`cursive` sono Literata, `sans-serif` e `fantasy` Inter, `monospace` JetBrains
Mono. Un testo senza carattere, o con uno che non c'è, usa il seguente della
sua lista e in fondo Literata, come il carattere di serie di un browser. Un
carattere del sistema non entra mai, quindi lo stesso disegno esce uguale su
ogni computer che apre lo stesso vault; un disegno porta al più 64 MiB di
caratteri.

Un peso esce com'è chiesto: un 600 è un 600. Nessun grassetto o corsivo si
inventa. Una lettera che nessun carattere del testo disegna si cerca in quelli
di Fub, e se manca anche lì esce come un riquadro vuoto. Un carattere che non
si carica lo dice la finestra «Esporta», sotto l'anteprima, e il log. Nel PDF
un carattere entra coi soli glifi che usa; uno la cui licenza non lascia
incorporarlo scrive il suo testo a tracciati, che non si seleziona. L'SVG
pulito nomina i caratteri e non li porta con sé: li disegna il programma che
lo apre.

## Il file

Prima dell'export le modifiche in coda si salvano: l'host legge il file dal
vault, e un export del testo di prima direbbe il falso. Se il salvataggio non
riesce, l'export non parte e lo dice.

Il file si chiama come il disegno, con le sue cartelle: `Scienze/acqua.svg`
diventa `Scienze/acqua.png`, `Scienze/acqua.jpg`, `Scienze/acqua.pdf`,
`Scienze/acqua.excalidraw` o `Scienze/acqua.drawio`.

- **L'SVG del disegno intero** ha la parola fra parentesi,
  `Scienze/acqua (esportato).svg`: salvato accanto al disegno, col suo nome
  ne prenderebbe il posto.
- **La selezione** ha la parola fra parentesi: `Scienze/acqua (selezione).png`.
- **Le tavole** in PNG, JPEG, SVG ed Excalidraw sono un file per tavola, col
  nome della tavola: `Scienze/acqua (Copertina).png`. In PDF e in draw.io
  sono un file solo, `Scienze/acqua.pdf`, o `Scienze/acqua (Copertina).pdf`
  se la tavola è una.
- **Nel nome del file** i caratteri che un sistema non ammette diventano `-`,
  e un nome lungo si ferma a 40 caratteri; due tavole con lo stesso nome
  prendono ` 1`, ` 2`, come due disegni.

I file compaiono nel centro attività, che si apre da sé senza prendere il
fuoco, e «Salva…» chiede dove metterli; un PDF ha anche «Stampa…»
([Per la stampa](#per-la-stampa)). Sotto i file ci sono le note
dell'export: una misura ridotta ai limiti, un'immagine rimasta fuori; un
avviso e un errore lo dicono anche a parole.

Due export dello stesso disegno danno gli stessi file, byte per byte: né le
immagini né il PDF portano date, l'ordine interno del PDF non cambia da un
export all'altro, e i numeri casuali di Excalidraw vengono dall'id
dell'oggetto.

Il formato dei file e le regole delle risorse sono nel
[formato della scena](../reference/scene-format.md), §9; le opzioni, il
ritaglio, l'SVG pulito, i nomi e la pagina di stampa nel
[formato dell'export](../reference/scene-format-export.md).
