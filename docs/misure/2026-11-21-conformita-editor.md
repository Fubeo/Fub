# La conformità dell'editor al prototipo

Quanto il front-end dell'editor segue il prototipo approvato
(`PLAN-ui/editor.html` sul ramo `piano/editor-completo`), misurato con il
banco della conformità sugli stili calcolati, nelle due luci, a 1280 e a
700 px, e guardato in foto affiancate.

> **Per chi:** chi corregge l'aspetto dell'editor e chi allarga la mappa
> della conformità.
> **Risultato:** i 296 pezzi che la mappa copriva sono uguali al
> prototipo, salvo le 9 eccezioni scritte, che valgono tutte; ma la mappa
> copriva un terzo dei pezzi del prototipo. Con 37 pezzi nuovi (cornice,
> banda di stato, barra di formato, ispettore, Base nella nota, Sorgente,
> lanciatore, «/») escono 73 differenze su 24 pezzi, tutte negli attrezzi
> attorno al testo. Le più visibili: la tabella della Base dentro una nota
> prende le regole delle tabelle Markdown (testo a 9,75 px) e, a 700 px,
> la barra del titolo riduce la pillola a una lente e il vault a un'icona.

Come funziona il banco lo dice
[Banco visivo e accessibilità](../development/visual-bench.md).

## Come si è misurato

- base `25299965f` (ramo `audit/conformita-editor`), prototipo a
  `c8b643653` (`PLAN-ui/editor.html`, sha256 `69d313a9…`), 21 novembre
  2026, controllo di un agente;
- Chromium di Playwright senza GPU, sul PC fisso (Intel i5-13600KF,
  Debian 13): il prototipo a 1680 × 1000 con luce, larghezza e moto ridotto
  scelti dai suoi comandi, l'app nelle scene del banco a 1280 × 800 e
  700 × 800;
- da `apps/client`: `node bench/conformita/estrai.mjs editor`, poi
  `npm run bench:conformita -- --light=light`, `-- --light=dark` e
  `-- --attese`, dalla coda dei controlli pesanti: tutte e tre verdi a
  mappa aggiornata;
- l'inventario dei pezzi del prototipo viene da uno script a parte, fuori
  dalla repository: apre i passi del prototipo, le viste della Base, le
  schede dell'ispettore e le tre larghezze (piena, 700, telefono) e
  raccoglie i selettori con una classe che hanno un aspetto proprio. È una
  stima: 6 dei passi per larghezza (tre viste della Base, tre schede
  dell'ispettore) non si aprono dallo script;
- 14 foto affiancate, prototipo e app nello stesso Chromium: barra del
  titolo, banda di stato, barra di formato, ispettore, Base nella nota e
  Sorgente nelle due luci a 1280, barra del titolo e banda a 700.

Le differenze misurate sono entrate nella mappa
(`apps/client/bench/conformita/mappa-editor.mjs`) come voci `DA_COPRIRE`
con le loro proprietà: il banco le confronta senza fermarsi, e torna rosso
quando una diventa uguale al prototipo, così chi la corregge toglie la
voce. Le due eccezioni che valgono solo di notte ora dicono i loro stati
(`eccezioni-editor.json`): prima la corsa con la sola luce chiara le dava
per inutili e finiva rossa.

## Il riepilogo

| Misura | Valore |
|---|---|
| pezzi del prototipo, dall'inventario | 581 |
| di cui coperti dalla mappa, prima | 196 |
| di cui coperti dalla mappa, dopo | 236 |
| pezzi della mappa, prima e dopo | 296 → 333 |
| viste della mappa, prima e dopo | 39 → 43 |
| differenze dei pezzi già coperti | nessuna, oltre alle 9 eccezioni |
| differenze misurate dei pezzi nuovi (pezzo e proprietà) | 73, su 24 pezzi |
| di cui a visibilità alta | 2 |
| di cui a visibilità media | 28 |
| di cui a visibilità bassa | 43 |
| differenze viste solo in foto | 11 (1 alta, 5 medie, 5 basse) |
| eccezioni che non valgono più | nessuna (una da riscrivere) |
| pezzi con `attende "#421"` già verdi | 12 su 12 |

La copertura per area, prima e dopo, sui pezzi dell'inventario:

| Area | Pezzi | Prima | Dopo |
|---|---|---|---|
| cornice: barra del titolo e banda | 17 | 1 | 11 |
| barra di formato | 11 | 0 | 6 |
| ispettore | 15 | 0 | 3 |
| Base | 33 | 9 | 16 |
| Sorgente | 6 | 0 | 1 |
| «/» e scelte d'icona | 26 | 13 | 18 |
| lanciatore | 38 | 20 | 25 |
| pagina e testata | 21 | 14 | 15 |
| esporta PDF | 94 | 58 | 58 |
| formule | 29 | 19 | 19 |
| tabelle e fogli | 50 | 19 | 19 |
| blocchi Live | 60 | 10 | 10 |
| menu e finestre | 23 | 7 | 7 |
| diagramma | 22 | 1 | 1 |
| commenti | 16 | 0 | 0 |
| sbirciata | 7 | 0 | 0 |
| cornice di contesto (Scrittoio 2) | 48 | 6 | 6 |
| altro | 65 | 19 | 21 |

La visibilità: **alta** si nota a colpo d'occhio, in ogni nota o in un
gesto comune; **media** si nota accostando le due versioni (misure di
qualche pixel nella cornice, un colore, un fondo); **bassa** è un pixel o
un margine che non cambia la lettura.

## Le differenze, area per area

Le tabelle area per area (valore del prototipo e dell'app, nelle due luci)
stanno in [una pagina a parte](2026-11-21-conformita-editor-aree.md).

## Il controllo del 2026-11-28

La mappa allargata a tabelle e fogli, diagramma, commenti, menu e finestre
e sbirciata. Le differenze non si sono corrette nell'app: ognuna è una voce
«controllo del 2026-11-28» in fondo a `DA_COPRIRE`, coi numeri prototipo →
app; la voce diventa rossa quando la differenza sparisce.

| Misura | Valore |
|---|---|
| viste della mappa | 43 → 53 (`editor/viste-aree.mjs`) |
| pezzi aggiunti | 97 |
| uguali al prototipo in tutti gli stati | 35 |
| con differenze, coperti in `DA_COPRIRE` | 62 pezzi, 123 coppie pezzo-proprietà |
| pezzi interi che mancano o che nessuna vista apre | 18 |

| Area | Aggiunti | Uguali | Diversi | Interi in `DA_COPRIRE` |
|---|---|---|---|---|
| tabelle (`tabella.*`) | 15 | 5 | 10 | 2 |
| foglio nella nota (`foglio.*`) | 10 | 5 | 5 | 5 |
| diagramma | 25 | 14 | 11 | 6 |
| commenti | 22 | 6 | 16 | 0 |
| sbirciata | 7 | 2 | 5 | 1 |
| menu e finestre: data | 16 | 3 | 13 | 0 |
| menu e finestre: avviso e anteprima | 2 | 0 | 2 | 4 |

Il menu della griglia della tabella è lo stesso menu contestuale (`.pop.cx`)
dei pezzi `menu.*`, già confrontati: non ha voci sue. Il taglio della
tabella resta il pezzo intero `tabella.taglio`.

Le differenze più visibili:

- **avviso**: un altro disegno. Il prototipo ha un'etichetta scura
  rovesciata in basso al centro; l'app un riquadro chiaro con l'ombra dei
  riquadri (`avviso.superficie`, `avviso.testo`).
- **diagramma**: il sorgente si scrive nelle righe del blocco di codice
  (mono da 14 px, a capo, sul fondo del codice) invece che in un riquadro
  accanto al disegno (mono da 12, Fatto in una barra alta 32); la
  didascalia è in Newsreader da 12 invece che in Hanken Grotesk da 13; la
  crocetta dell'ingrandito non è nell'angolo.
- **commenti**: discussione, autore, testo e campo a 12 px invece di 13;
  segno del commento con un velo diverso; a 700 px l'app porta la bolla nel
  testo (34 × 20 px) invece che al margine (41,5 × 26).
- **sbirciata**: larga 382 px invece di 455 a 1280, con gli angoli
  arrotondati anche a destra.
- **data**: riquadro con angoli da 10 invece di 14, fondo bianco invece del
  foglio, scelte rapide e passaggi coi fondi pieni dell'app invece dei veli.

Tabella e foglio nella nota sono poi stati portati al prototipo e le loro
voci sono uscite da `DA_COPRIRE`: angoli e filo sulle celle, campo sopra la
cella, veli al passaggio e taglio a tratteggio (`tabella.taglio`) nella
tabella; corpo 22/14/14/30, intestazioni 30 × 22, righe alte 34 e testata
con «Esc» nel foglio, il cui motore legge le misure dal contenitore
(`readMeasures`, `editors/grid/engine-parts.ts`). Il numero di riga non
prendeva il passaggio perché le maniglie del blocco gli stavano sopra: ora
stanno a sinistra dei numeri (`blocks/handles.ts`). Restano eccezioni col
motivo: nella tabella la scatola a parte, l'aria della barra «Aggiungi una
riga» e il velo di più celle; nel foglio la riga alta 28 che il file fissa,
il fondo pieno delle celle, la colonna dei numeri da 30 e il testo della
cella, coi margini e l'interlinea del file (la pelle non può dare stile a
`.grid-cell` fuori da `.look-tema`). Intestazioni, totali, formule ed errori
del prototipo restano pezzi interi: Fub mostra la formattazione del file e
non dà ruoli alle celle.

Le differenze solo di giorno (grigi 87/98/91 contro 91/102/95) sono voci con
`stati`: `DA_COPRIRE` accetta ora `stati` come le eccezioni, perché una
differenza che c'è solo in una luce non faccia rosso nell'altra.

`estrai.mjs` leggeva l'altezza della lavagna (`schede.lavagna.zona`) a 700
px diversa a ogni giro, 279 o 260 px: la finestra del prototipo scorre sulla
sua `max-width` anche col moto ridotto, e la lavagna calcola l'altezza in JS
dalla larghezza del momento. Ora aspetta la larghezza ferma: il valore vero
è 224 px. L'attesa di più di dieci minuti di un secondo giro non si è
ripetuta; i log mostrano la coda dei controlli pesanti piena (fino a 565 s
d'attesa), causa probabile, non provata.

**Commenti, data, sbirciata, avviso e anteprima** sono corretti: le loro 40
voci sono uscite da `DA_COPRIRE`, e ciò che resta diverso sono 18 eccezioni
scritte. L'avviso è ora l'etichetta rovesciata del prototipo. L'anteprima
della cornice è la scheda `.kit-hover-card > .link-card`, non
`.link-preview` (solo dal menu «Anteprima»): la mappa legge quella.
Restano pezzi interi `avviso.codice` e `sbirciata.icona`. Una classe che
l'anatomia non dichiara fa scartare tutta la pelle, e nel banco l'app
appare senza stili.

## Le eccezioni

Le 9 voci di `apps/client/bench/conformita/eccezioni-editor.json` valgono
ancora tutte: ognuna copre una differenza che c'è (30 letture), e il
motivo scritto è ancora vero. Una sola è da riscrivere:

- `schede.pdf.pagina`: il motivo nomina `.canvas-card-pdf::after`; la regola
  vera è `:root[data-theme="dark"] .live-card
  .canvas-card-pdf[data-card-state="content"]::after`.

Le due voci che valgono solo di notte (`schede.pdf.pagina`,
`esporta.dg-miniatura-scelta`) ora dicono `"stati": ["scuro-1280",
"scuro-700"]`.

I 12 pezzi con `attende "#421"` erano verdi con `--attese`: il lavoro che
aspettavano è entrato, e il 2026-11-29 il loro `attende` è stato tolto
(con un tredicesimo nato dopo): si leggono a ogni corsa. Il seguito del
lavoro, giro per giro, sta in [L'editor come la cornice
nuova](2026-11-29-editor-come-cornice.md).

## Controllo del 2026-11-28, parte 2

Tre aree della tabella qui sotto entrano nella mappa: le pagine di
Esporta PDF, i blocchi della Live e l'editor nei fogli stretti della
cornice. Base `310cfff58` (ramo `integra/editor-cornice-1`), prototipo a
`9a4cf1e94`, stessa macchina e stesso Chromium del primo controllo;
estrazione e verifica nelle due luci dalla coda dei controlli pesanti.
Nell'app non si è corretto niente: ogni differenza è una voce di
`DA_COPRIRE` (`apps/client/bench/conformita/editor/da-coprire-parte-2.mjs`)
coi suoi numeri.

| Area | Pezzi aggiunti | Uguali | Diversi | Pezzi interi da coprire |
|---|---|---|---|---|
| esporta PDF, la pagina | 12 | 2 | 10 | 6 |
| blocchi Live e maniglie | 17 | 3 | 14 | 7 |
| fogli stretti (620, 540, 400, 340 px) | 4 | 1 | 3 | 2 |

Il pezzo dei fogli sui margini della copertina aspetta `#421`, come gli
altri della copertina: è diverso con `--attese`, e la sua voce di
`DA_COPRIRE` è già scritta.

Le differenze più visibili:

- **il richiamo della Live**: nel prototipo è una riga flessibile, icona
  e testo, col carattere di lettura a 18 px, raggio 10 e un filo verde
  interno; nell'app è un blocco col carattere dell'interfaccia a 14 px,
  bordo grigio, raggio 8, e l'icona nel margine (44 px di rientro). Il
  titolo è verde nel prototipo, del colore del testo nell'app;
- **il collegamento**: nel prototipo è testo del documento sottolineato in
  verde, nell'app testo verde;
- **i fogli stretti**: il prototipo tiene la pagina a 60 e 24 px di
  margine e riduce «Inserisci» all'icona a 540 px e sotto; l'app stringe i
  margini (40 e 20 a 540, 18 sotto) e tiene la parola;
- **la pagina stampata**: il richiamo ha un filo verde a sinistra nel
  prototipo e una cornice grigia nell'app; la tabella ha le celle
  distanziate (`border-collapse: separate`) e senza spazio sopra e sotto;
  il compito è un elemento d'elenco e non una riga con la casella;
- **la casella dei compiti**: 17 px con un'ombra interna nel prototipo,
  16 px con un bordo nell'app; la barratura del testo fatto è più tenue
  nel prototipo.

Il resto è minore: interlinea 1,62 contro 1,65 su paragrafo, compito,
ripiegabile e trasclusione; raggi di 1 o 2 px; la didascalia a 13 px
contro 12.

I pezzi interi da coprire sono tipi che una delle due parti non mostra: la
nota della scena `esporta-pdf` non ha ripiegabili, figure, formule in
blocco, trasclusioni né schede di nota (il prototipo non ha una
citazione); la scheda di una nota, la scadenza lontana, la persona in
riga e il corpo del ripiegabile aperto hanno una scena dal 2026-11-28
(`live-31-pezzi`, sotto); l'icona del richiamo dell'app non è un elemento. Nei fogli stretti i
gruppi nascosti della barra non hanno stili da leggere, e la sbirciata
non ha una scena.

### I blocchi Live corretti

Le 14 differenze dei blocchi Live sono state corrette nell'app spostando
il CSS del prototipo nella pelle; le loro voci sono uscite da
`DA_COPRIRE`. L'interlinea di lettura predefinita è passata a 1,62.
L'icona del richiamo ora è il `::before` del richiamo, ed è un pezzo
della mappa. Restano due eccezioni in `eccezioni-editor.json`: il
richiamo è una griglia, non una riga flessibile, perché il markup del
renderer mette titolo e testo fratelli dell'icona.
La pagina stampata di Esporta PDF tiene il richiamo e la casella di
prima, finché la stampa non ha la sua forma: le regole nuove escludono
`.print-page`.

### La scena dei pezzi della Live

Dal 2026-11-28 la scena `live-31-pezzi` mette in una nota sola i pezzi
che le altre scene non avevano: un compito con una persona (`@`) e una
scadenza lontana, un ripiegabile aperto e la scheda di una nota con
icona, descrizione e copertina. La leggono due viste della mappa:
`live-pezzi` (il prototipo a riposo) e `live-ripiegabile-aperto` (il
prototipo col ripiegabile aperto dal clic sulla sua freccia). Ne escono
da `DA_COPRIRE` sette pezzi interi: la casella del compito, la persona,
la scadenza lontana, la scheda, il suo titolo, la sua copertina e il
corpo del ripiegabile.

La scheda è stata corretta nella pelle: il testo nell'inchiostro della
pagina (descrizione e data restano grigie), e la copertina che va dal
giallo al verde con la sagoma di una pagina a due righe, come il
prototipo. Restano eccezioni scritte in `eccezioni-editor.json`: la
casella e la persona stanno in fila nella riga di CodeMirror (margine,
`display`, `gap`, `white-space`; carattere e colore della casella, che
non ha testo); la copertina usa le tinte della pagina, perché Fub non ha
i colori di copertina del prototipo; il corpo del ripiegabile rientra di
un margine per livello, non di un padding.

### Come si applica `embed.css`

Le regole dei fogli stretti non sono nel prototipo: le aggiunge il
simulatore della cornice (`simulatore-cornice/src/embed.css`), che monta
l'editor dentro un foglio `container: pane / inline-size`. Il banco ne
tiene una copia identica,
`apps/client/bench/conformita/editor/cornice-embed.css`, e gli stati
`chiaro-foglio-N` e `scuro-foglio-N` di `editor/comuni.mjs` la applicano
come la cornice: un `<style>` con la copia, e `#win` dentro un `.pane` e
un `.pane-sheet` larghi N px, con le stesse regole di contenimento di
`frame.css`. È la via più piccola che non riscrive niente: le regole
restano quelle del simulatore, byte per byte, e scattano per la stessa
ragione (la larghezza del foglio, non quella della finestra). Dal lato
dell'app lo stato stringe il foglio a fuoco a N px nella finestra a
1280. Chi aggiorna il simulatore ricopia il file.

Due correzioni al banco sono servite per i pezzi col puntatore sopra: il
gesto accetta un elenco di selettori (passa dal blocco e poi dalla
maniglia, che senza si spegne), e la verifica torna a riposo solo dopo
aver risolto i token, perché un elemento che c'è solo col puntatore sopra
non sparisca prima.

## Ciò che la mappa non copre ancora

Pezzi del prototipo senza una voce nella mappa, e perché:

| Area | Non coperti | Perché |
|---|---|---|
| esporta PDF | 24 | varianti dei pannelli che nessuna vista apre; la pagina stampata entra il 2026-11-28 (12 pezzi), ma 6 tipi di blocco la nota della scena non li ha |
| blocchi Live | 27 | entrano il 2026-11-28 testo, compiti, richiamo, collegamento, ripiegabile, immagine, trasclusione e maniglie (17 pezzi); il 2026-11-28 entrano anche la casella intera, la scheda di una nota, la scadenza lontana, la persona in riga e il corpo del ripiegabile (scena `live-31-pezzi`); restano citazione, elenco e codice, che il prototipo non mostra |
| cornice di contesto | 42 | binario, cassetto e schede di Scrittoio 2: cornice d'altro piano, non dell'editor |
| tabelle e fogli | 5 | dal 2026-11-28 solo pezzi interi in `DA_COPRIRE`; fantasma e anteprima del riempimento coperti dalle viste `tabella-cella-tolta` e `tabella-riempimento`, ferme a metà gesto; restano intestazioni, numeri, totali, formule ed errori del foglio nella nota (Fub mostra la formattazione del file e non dà ruoli alle celle) |
| diagramma | 6 | dal 2026-11-28 solo pezzi interi: il riquadro del sorgente accanto al disegno (l'app non l'ha) e nodi, rombi, pillole, frecce, etichette (l'app mostra il diagramma come immagine) |
| commenti | 0 | coperti dal 2026-11-28 |
| menu e finestre | 4 | dal 2026-11-28 solo pezzi interi: azione e codice dell'avviso (l'app non li ha), scheda e titolo dell'anteprima di un collegamento (nessuna scena la apre) |
| ispettore | 12 | Struttura, Compiti, Versioni: la scena del banco apre Collegamenti |
| sbirciata | 1 | dal 2026-11-28 solo l'icona grande della nota, che la nota del banco non ha; nel foglio stretto (gli stati `*-foglio-*`) il prototipo la allarga a tutto il foglio |
| altro | 44 | pezzi minori sparsi, dall'inventario |
| le altre aree | 70 | Base 17, lanciatore 13, formule 10, «/» 8, pagina e testata 6, cornice 6, Sorgente 5, barra di formato 5: stati e varianti dei pezzi già coperti |

Ogni riga è lavoro per la mappa, non per forza un difetto: un pezzo senza
scena va prima aperto dai due lati.
