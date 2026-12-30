# Disegni, etichette nelle forme

> **Per chi:** chi apre schemi, diagrammi di flusso o mappe con un testo
> scritto dentro le forme.
> **Risultato:** sapere dove sta l'etichetta di una forma, come la segue, e
> che cosa ne fanno i comandi, la Visualizzazione e l'export.

Una forma chiusa può avere un'etichetta: un testo scritto dentro di lei, al
centro, che va a capo nella sua larghezza. Una forma chiusa è un rettangolo,
un'ellisse, un cerchio, un poligono, una stella o un tracciato chiuso. Quando
la forma si sposta, si gira o cambia misura, l'etichetta torna al centro e
rifà le righe nello stesso passo di annulla. L'editor non scrive etichette
nuove, e `F2` su una forma la rinomina: il testo che si scrive con lo
strumento Testo del [Disegno completo](drawing-typography.md#nel-disegno-completo)
è un testo a sé, che non segue nessuna forma. Le etichette che un file ha già
restano, si vedono e continuano a seguire le forme. Il posto e il seguire sono in
`apps/client/src/editors/spatial/tools/labels.ts`, chi ha un'etichetta in
`tools/label-hosts.ts`.

## Dove sta

- **Al centro del riquadro del testo,** il rettangolo più grande che sta
  dentro la forma: il rettangolo stesso, rientrato agli angoli tondi;
  quello coi vertici sul bordo, in un'ellisse; in un triangolo o in una
  stella, il più largo che il contorno lascia, e l'etichetta va lì.
- **La larghezza** è quella del riquadro meno 6 unità per parte, e le righe
  ci vanno a capo; non è mai meno del corpo del testo.
- **Il testo non cresce** con la forma: resta del corpo scritto. Ciò che non
  ci sta in altezza esce sopra e sotto in parti uguali.
- **Una forma girata** gira la sua etichetta; una forma specchiata no, e le
  righe restano dritte, girate al più di un quarto di giro.
- **Un'etichetta che esce dalla pagina** la fa crescere nello stesso passo,
  come ogni oggetto nuovo.

## Seguire la forma

- **Una forma che cambia** riporta al centro la sua etichetta e ne rifà le
  righe, nello stesso passo di annulla. Vale per spostarla, ridimensionarla e
  girarla, e per cambiarne la misura dal pannello.
- **Spostare il gruppo** sposta forma ed etichetta insieme.
- **Un'etichetta spostata da sola,** con la Selezione, si stacca: diventa un
  testo qualunque, dove la si è messa.
- **Una forma tolta,** portata fuori dal gruppo o aperta, lascia la sua
  etichetta come un testo qualunque.
- **In un livello o in un gruppo bloccato** un'etichetta non si riscrive.

## Toglierla

Un'etichetta scelta da sola si elimina come ogni oggetto, e il gruppo resta.

## Con gli altri comandi

- **Duplicare, copiare e incollare** la forma o il gruppo dà una copia con la
  sua etichetta, che segue la copia. L'etichetta copiata da sola è un testo
  qualunque ([Disegni, appunti](drawing-clipboard.md)).
- **Un connettore agganciato al gruppo** tocca il contorno della forma:
  l'etichetta non conta, nemmeno quando esce dalla forma ([Disegni,
  connettori](drawing-connectors.md)).
- **Un testo su tracciato** e l'etichetta di un connettore seguono la loro
  linea, e non sono mai etichette di una forma.

## In Visualizzazione e nell'export

- **L'albero degli oggetti** chiama una forma con le parole della sua
  etichetta, perché sono il testo che si vede: «Rettangolo «Inizio»». Se la
  forma ha un titolo, il titolo prende il posto del tipo: una decisione con l'etichetta «Controlla l'ordine» è «Decisione «Controlla
  l'ordine»», non «Tracciato «Decisione»». Il gruppo che tiene soltanto loro
  due ha il nome della forma, «Gruppo «Controlla l'ordine», 2 oggetti», se
  non ha un titolo suo. Così anche i connettori: «Connettore da «Inizio» a
  «Controlla l'ordine»». Le righe dell'etichetta si leggono come sono
  scritte: una che continua una parola, come il «?» di «Pronto?», si unisce
  senza spazio.
- **In Visualizzazione** l'etichetta è un testo, e la forma ha lo stesso nome che
  nell'albero ([Disegni, accessibilità](drawing-accessibility.md)).
- **Nell'export** un altro programma vede un gruppo con una forma e un testo,
  dove Fub lo mostra. L'SVG pulito toglie gli attributi di Fub, e nel
  PDF il testo resta testo ([Disegni, esportare](drawing-export.md)).

Il banco di fedeltà (`apps/client/bench/fidelity.mjs`) confronta il foglio,
la Visualizzazione e il PNG anche su quattro etichette: in un rettangolo, su due
righe in un'ellisse, in un rettangolo tondo e girato, e in un rombo.

## Nel file

L'etichetta è un `text` con `fub:inside` (l'id della forma) e `fub:wrap` (la
larghezza di capo). Chi è l'etichetta di chi, il riquadro del testo e il
seguire sono in [Formato della scena,
etichette](../reference/scene-format-labels.md).

