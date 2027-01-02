# Il calendario

> **Per chi:** chi usa le note del giorno e i compiti con scadenza nel margine.
> **Risultato:** capire come si legge il mese di foglietti, l'agenda del giorno
> scelto e i compiti in arrivo.
> **Fonte autorevole:** `crates/fub-features/src/calendar_grid.rs`,
> `crates/fub-features/src/template/view.rs` e `apps/client/src/ui/calendar.ts`.

## Il mese di foglietti

La vista `calendar` del componente `fub.template` emette un nodo `fub:calendar`
(con il suo albero di ripiego per le shell che non lo disegnano). Ogni giorno
che ha una nota del giorno appare come un foglietto sulla scrivania, con
l'angolo piegato e una, due o tre righe in base alla lunghezza del file (oltre
500 e oltre 900 byte). Il giorno corrente porta l'anello con lo spiraglio, che a
mezzanotte passa da sé al giorno nuovo, anche se il computer dormiva; il giorno aperto
nel foglio a fuoco è in grassetto; i giorni con compiti mostrano la casella
(rossa se in ritardo, ambra se aperta, grigia se tutti i compiti letti sono
fatti). Se la nota di un giorno non si può creare o aprire, un avviso dice
perché e il mese resta com'è.

Le settimane cominciano dal primo giorno del locale dell'utente e mostrano il
numero ISO a sinistra.

## L'agenda e i tasti

Sotto la griglia compare ciò che riguarda il giorno scelto: la sua nota del
giorno (o la riga per crearla), i compiti di quel giorno (spuntabili sul posto
via `calendar.toggle`) e i primi tre compiti aperti **In arrivo**. Un compito
fatto ha la casella piena con la spunta e il testo barrato; uno passato e ancora
aperto porta la data in rosso.

Dalla tastiera, sulla griglia: frecce (±1 e ±7 giorni), `PageUp` / `PageDown`
(stesso giorno del mese prima e dopo quello del giorno col fuoco, anche quando è
un giorno del mese accanto, o l'ultimo che quel mese ha),
`Home` / `End` (inizio e fine settimana). Una freccia che esce dal mese mostrato
porta nel mese accanto, sul giorno giusto; un tasto tenuto premuto aspetta che
il mese arrivi. Un clic su un giorno fuori dal mese sposta anche il mese.

Il giorno scelto e il fuoco restano dove sono quando il calendario si aggiorna,
per esempio dopo aver spuntato un compito. Con `‹` e `›` resta scelto lo stesso
giorno se il mese nuovo lo mostra, altrimenti quello con lo stesso numero, e il
fuoco resta sul bottone.

Nel riquadro «Il mese» della Scrivania gli stessi tasti spostano il fuoco da un
giorno all'altro: lì non c'è un giorno scelto né l'agenda, e `Invio` apre il
giorno.

## Limiti

- I compiti provengono dall'indice (`TaskDue`, tetto di 200 note per il mese);
  con l'indice spento il calendario lo dice e mostra comunque le note del
  giorno.
- «In arrivo» legge al più 20 note alla volta: se quelle con scadenze dopo il
  mese sono di più, cerca prima il giorno entro cui ce ne sono abbastanza, così
  i tre compiti sono sempre i più vicini.
- Una nota che non si può leggere conta fra le «altre note con compiti» e non
  nasconde il mese.
- Una nota che nella griglia ha **solo** compiti già fatti non viene trovata da
  `TaskDue`, che cerca solo note con almeno un compito aperto.
