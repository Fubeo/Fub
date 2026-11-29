# Il costo dei ruoli delle celle nel foglio della nota

Quanto costano le classi dei ruoli (`cell-header`, `cell-total`,
`cell-number`, `cell-formula`, `cell-error`) che il foglio dentro una nota
mette su ogni cella disegnata (`apps/client/src/editors/grid/card-roles.ts`),
su un foglio grande: l'apertura del foglio e un aggiornamento, con e senza le
classi.

> **Per chi:** chi lavora sul foglio nella nota o sulla sua fluidità.
> **Risultato:** il costo non si distingue dal rumore della misura. La regola
> costa circa 0,4 µs per cella; il foglio attivo disegna solo le celle in
> vista (228 qui), quindi circa 0,1 ms per aggiornamento, oltre cento volte
> sotto un fotogramma (16,7 ms). Il codice resta com'è.

## Macchina e misura

- commit `06cf75b8f` (`integra/editor-cornice-1`), 29 novembre 2026, misura
  di un agente;
- Intel Core i5-13600KF, 20 thread, 31 GiB; Debian 13; Chromium senza
  schermo di Playwright 1.61.1 (`chromium-1228`), sul banco
  (`bench/stage.mjs`), finestra 1280 × 800, luce chiara, nice 19;
- carico a 1 minuto fra 19 e 38: altri tredici lavori sul PC;
- il foglio: la cartella grande del banco (`?workbook=large`, 3000 righe per
  20 colonne, numeri, date e testi), incorporata in una nota
  (`![[Grande.xlsx]]`, `?live=sonda`). Solo per la misura la cartella aveva
  in più una tabella del file su tutto il foglio, con intestazione e totale,
  così ogni cella passa da tutti i ruoli che la regola sa dare;
- «senza le classi»: la stessa build con `cellRoles` che restituisce subito
  un elenco vuoto, acceso da una variabile della pagina. La modifica, la
  tabella in più e la sonda sono state tolte dopo la misura;
- sei giri per lato, alternati, ognuno su una pagina nuova; i valori sono le
  mediane dei giri. I tempi di Chromium (`TaskDuration`, `ScriptDuration`,
  `RecalcStyleDuration`) vengono dal protocollo DevTools
  (`Performance.getMetrics`), letti prima e dopo ogni gesto.

I gesti misurati:

- **apertura**: il clic che attiva il foglio nella nota, finché la griglia
  vera ha disegnato le sue celle (228 nella vista, di cui 80 con un ruolo);
- **scorrimento**: trenta volte una schermata più in giù (566 px), ognuna
  fino a due fotogrammi dopo; la griglia ridisegna le righe nuove;
- **freccia**: trenta volte Freccia giù, ognuna fino a due fotogrammi dopo;
- **la regola da sola**: `cellRoles` con le sue classi su un elemento, per
  tutte le 60 000 celle del foglio.

## Risultati

| gesto | valore | con le classi | senza | obiettivo |
|---|---|---|---|---|
| apertura | tempo dal clic | 149 ms | 174 ms | — |
| apertura | lavoro del processo, di cui stile | 76 ms, 22 ms | 115 ms, 32 ms | — |
| scorrimento | tempo per passo, mediana e p95 | 30 ms, 39 ms | 30 ms, 47 ms | — |
| scorrimento | lavoro per passo, di cui script e stile | 26 ms; 6,2 e 7,4 ms | 29 ms; 6,9 e 8,2 ms | — |
| freccia | lavoro per passo, di cui script e stile | 15 ms; 3,4 e 6,3 ms | 17 ms; 3,7 e 6,9 ms | — |
| la regola da sola | 60 000 celle | 25,8 ms | 1,7 ms | — |
| la regola, per aggiornamento | 228 celle in vista | circa 0,1 ms | — | 16,7 ms |

Con il carico del PC, la differenza fra i due lati cambia segno da un giro
all'altro: il costo delle classi sta sotto il rumore della misura. La
regola da sola dice il suo ordine di grandezza: circa 0,4 µs per cella, con
le classi scritte. Anche una finestra intera chiesta dal foglio (256 righe
per 20 colonne) costerebbe circa 2 ms.

## Perché il costo resta piccolo

- Il foglio attivo nella nota disegna solo le righe e le colonne in vista
  (`_renderRows` in `editors/grid/engine-paint.ts`); la scheda a riposo
  disegna le celle della parte che si vede (80 qui).
- La regola guarda la cella e le tabelle del foglio, che sono poche; non
  legge il DOM né gli stili.

## Non provato

- La WebView vera (WebKitGTK): la misura è in Chromium senza schermo.
- Un foglio con centinaia di tabelle: la ricerca della tabella è lineare
  sulle tabelle del foglio.
