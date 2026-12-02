# La pagina del PDF consegnata al compositor

Quanto blocca davvero il thread principale una pagina del visore dei PDF
sfogliata (S11), con la pagina già disegnata nel worker (#525), e se un'altra
strada per mettere la pagina sullo schermo costa meno.

> **Per chi:** chi lavora sulla fluidità del visore dei PDF o sul banco WebView.
> **Risultato:** gli 8–9 ms di `S11.pagina.mainBlocked` misurati il 20
> novembre sono il fondo del registratore a timer, non il visore: col
> registratore fine la pagina sfogliata blocca 0–3 ms a macchina calma,
> sotto un periodo a 180 Hz (5,56 ms). Nessuna strada provata consegna la
> pagina in meno tempo. S11 resta senza soglie: le corse del 29 novembre hanno un
> carico fra 45 e 108 e non danno due giri puliti.

Il disegno nel worker è descritto in
[Il visore dei PDF](../product/pdf-annotations.md#il-visore-dei-pdf); lo
scenario e i registratori in
[Misure nella WebView](../development/webview-measurements.md#gli-scenari).

## Macchina e sistema

- build di rilascio da `06cf75b8f` (il visore non cambia in questo lavoro),
  29 novembre 2026, misura di un agente;
- Intel Core i5-13600KF, 20 thread, 31 GiB, NVIDIA RTX 4070;
- schermo DP-2 a 179,96 Hz (P 5,56 ms, da niri), pagina a DPR 2;
- Debian 13, kernel 6.12.113, niri su Wayland, WebKitGTK 2.54, disegno sulla
  GPU (`webkit://gpu`);
- comando: `node bench/webview/run.mjs --only=F1,S11 --budgets=targets
  --wayland --native-driver=/usr/bin/WebKitWebDriver --app=BINARIO`, dalla
  coda dei controlli pesanti, l'app sui core P (`taskset -c 0,2,4,6,8,10`).

## Il fondo del registratore a timer

Il registratore di F3 è un anello di `setTimeout(0)` e conta i buchi oltre
5 ms. In WebKitGTK quell'anello, a pagina ferma, gira ogni 8 ms circa: dodici
gesti vuoti danno 8–9 ms ciascuno, quanto la pagina sfogliata. Un anello di
`MessageChannel` non ha l'attesa minima dei timer, e a pagina ferma non ha
buchi oltre 1 ms. S11 ora li tiene tutti e due (`FINE_RECORDER_SCRIPT` in
`bench/webview/frames.mjs`).

| giro | carico (1 min) | pagine, registratore fine | pagine, timer | a vuoto, fine / timer |
|---|---|---|---|---|
| 1, solo timer | 8,8 → 6,7 | — | 9 ms (8–10 per pagina) | — / 8–9 ms |
| 2 | 108 → 76 | 6 ms | 11 ms | 8 / 13 ms |
| 3 | 45 → 87 | 78 ms | 80 ms | 186 / 187 ms |
| 4 | 68 → 68 | 8 ms | 13 ms | 19 / 23 ms |

Le mediane dei giri 2–4 seguono il carico, non il visore: a carico alto
ogni registratore ha buchi di secondi. Le pagine che cadono nei tratti calmi
dicono il costo vero: nel giro 4 le pagine dalla seconda alla quattordicesima
valgono 2/9/2/2/0/8/2/2/3/2/8/2/0 ms col registratore fine e 8–14 ms col timer;
nel giro 2, 0–8 ms contro 8–14.

## Le altre strade per consegnare la pagina

Una pagina WebKit a parte (PyGObject, WebKit2 4.1, stessa macchina e stessa
WebKitGTK), un'immagine di 1800 × 5094 pixel come la pagina di S11, un
worker che la disegna, il registratore fine; mediana e massimo su 12–22
consegne, con un carico fra 18 e 35:

| strada | mediana | massimo |
|---|---|---|
| `ImageBitmap` in un canvas `bitmaprenderer` (quella del visore) | 4–6 ms | 12–16 ms |
| `drawImage` dell'`ImageBitmap` in un canvas 2d | come sopra | come sopra |
| canvas dato al worker con `transferControlToOffscreen` | come sopra | come sopra |
| quattro o otto strisce, una per fotogramma | 9 ms | 16 ms |
| un terzo dell'area | 4 ms | 9–11 ms |
| un decimo dell'area | 4 ms | 6 ms |

Il costo è la consegna di un canvas grande al compositor di WebKit, quasi
fisso: nemmeno un'immagine dieci volte più piccola scende sotto 4 ms di
mediana. Le tessere toglierebbero solo un po' di coda e costerebbero rese
nuove durante lo scorrimento, che ora non ne chiede. Il visore resta com'è.
