# Criteri di accettazione della Graph View

> **Ambito:** scala, lifecycle e teardown della Graph View.

I numeri e le condizioni prestazionali sono definiti nel
[budget prestazionale](performance-budget.md). Questa pagina separa i controlli
eseguibili dai budget numerici ancora soggetti a review.

## Comandi canonici

I comandi dei banchi sono in
[testing-and-quality.md](../development/testing-and-quality.md#banchi).

Le fixture ammesse hanno digest `eeeacc27` per 2k/seed 6 e `abcf614b` per
10k/seed 6. Un digest diverso non è una distribuzione confrontabile.

## Matrice di acceptance

| Area | Criterio osservabile | Evidenza richiesta | Stato del controllo |
|---|---|---|---|
| Fixture | cardinalità, seed e digest coincidono con il comando | report `config` e `fixture` | automatico, hard |
| Lifecycle 2k | 3 cicli mount/close completano; nel primo ciclo initial e una finestra **Riscalda** hanno 120 frame e 119 intervalli ciascuno | report di tutti i cicli | automatico, hard |
| Lifecycle 10k | initial e 8 finestre **Riscalda** completano nello stesso mount: 9 × 120 frame, di cui 960 nel soak | report con tutte le finestre | automatico, hard |
| Causalità | l'azione **Riscalda** produce il campione successivo senza rAF sintetico del banco | interazione riuscita e campione completo | automatico, hard |
| Teardown | resource delta totale e per tipo è `0`; cleanup di pagina, contesto, browser e server riesce | `resourceDelta` e `cleanup` del report | automatico, hard |
| Heap prolungato | 16 finestre complete dopo GC; prime 8 warm-up, ultime 8 con incrementi monotoni `< 7` (solo aumenti oltre `16384 B`) e slope `≤ 65536 B/window` | serie completa + `soak.stability` | automatico, hard |
| Frame time 2k | p95 `≤ 25 ms`, max `≤ 50 ms`, total `≤ 10 s` | 120 frame iniziali | review-only, non CI-enforced |
| Frame time 10k | initial p95 `≤ 35 ms`, max `≤ 50 ms`, total soak `≤ 60 s` | initial e referto completo | review-only, non CI-enforced |
| Coerenza visuale | le scene correnti coincidono con le baseline Linux | `npm run bench:verify` | automatico, hard |
| Fedeltà dei disegni | ogni scena del corpus dà gli stessi pixel sul foglio, in Lettura e nel PNG, entro lo 0,2%, anche tre tavole con la carta bianca, colorata e senza, una tavola sola vista come il suo embed, ritagliata sulla tavola, e i testi in una famiglia del vault; il banco vede un colore, i caratteri e un tratteggio cambiati apposta in una strada sola, le carte delle tavole tolte al PNG, il disegno intero in Lettura al posto della tavola e i caratteri del vault tolti alla Lettura; gli a capo dei testi in area, in italiano e in inglese, sono quelli che il browser farebbe con le larghezze che disegna, e il banco vede quelli della stima | `npm run bench:fidelity` | automatico, hard |
| Scene grandi | nello spazio Completo, nell'app vera, tre lavagne di 5 000, 20 000 e 49 900 elementi, con fondi, titoli, gruppi, forme e tratti a penna, si aprono e si percorrono con lo zoom dei tasti, la rotella, Ctrl+rotella, la rotella e Ctrl+rotella col disegno sei volte più grande della vista, un clic che sceglie, i tasti di due strumenti, un tratto a penna e Annulla; lo zoom tiene fermo il suo punto, la rotella sposta del suo passo, la scelta dice «1 oggetto scelto.» con la misura del rettangolo, il tratto aggiunge un tracciato solo sulla strada del puntatore e Annulla lo toglie; ogni passo che segue un gesto si dipinge entro 50 ms, ogni passo che risponde a un comando entro 100 ms, il rilascio e Annulla entro 250, 500 e 1000 ms, l'assestamento della vista e ogni passo che ridisegna subito entro 100, 150 e 300 ms, l'apertura entro 4, 6 e 10 s (per i due disegni grandi, o 3 e 6 volte l'apertura di 5 000 elementi della stessa corsa, fino a 9 e 16 s), e fuori dai passi che rispondono, scrivono o ridisegnano e dagli assestamenti non c'è un compito lungo; il banco vede una rotella doppia, un clic accanto, un passo di 80 ms, un tasto di 130 ms, un rilascio, un assestamento e un ridisegno lenti e un compito di 80 ms; con `--elements` va da 200 a 49 900 elementi, e fuori dai tre disegni riferisce senza soglie | `npm run bench:large` | automatico, hard |
| Gesti della griglia | nella cartella di Excel del banco, con mouse e tastiera veri e l'ora vera, ogni gesto delle diagnosi (scrivere oltre l'autosalvataggio, doppio clic su una cella e sul quadratino, clic altrove, rotella mentre si scrive, Invio, Tab, ↓, Alt+Invio, Maiuscolo+clic, incolla di un valore e di una tabella HTML, Ctrl+X ed Esc, composizione dell'IME e tasto morto, PagGiù e PagSu, scorrimento filmato, righe intere con Tab e Invio mentre torna l'eco dei salvataggi, un valore che comincia come uno della colonna, un clic sul testo che deborda nella cella vuota accanto) lascia la bozza, il fuoco, la cella attiva e le intestazioni dove devono stare, e ogni carattere scritto arriva all'host nella sua cella; ogni controllo porta la sigla del cantiere che lo accende, e i controlli dei cantieri spenti riferiscono senza far fallire | `npm run bench:grid` e `bench/.output/grid-gestures.json` | automatico, hard per i cantieri accesi |
| CI | workflow completi verdi sullo stesso SHA della PR | run push e pull request, tutti i job richiesti | automatico, hard |

Il timeout di sicurezza del runner resta 30 s per campione. Non è un budget di
frame e non sostituisce la review dei percentili.

## Evidenza

L'evidenza corrente (SHA, distribuzioni, run CI verdi) è in
[stato del progetto](../project/status.md). Le misure complete sono nella
[tabella delle distribuzioni](performance-budget.md#evidenza-delle-tre-distribuzioni).

Questa evidenza vale per la fixture deterministica. I limiti di qualità e
complessità della [Graph View](search-links-and-graph.md#graph-view) impediscono
di estenderla a grafi arbitrari o a ogni ambiente.
