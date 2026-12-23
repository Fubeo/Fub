# Mappe di conformità dei prototipi

Le mappe che confrontano l'app coi simulatori dei piani: come si scrive e si
usa una mappa, e il banco che la legge, stanno in
[`visual-bench.md`](visual-bench.md#le-animazioni); qui ci sono le mappe una per
una.

## Mappa dei documenti (`mappa-documenti`)

La mappa dell'editor dei documenti e del suo vassoio confronta l'app col
simulatore del piano `piano/cornice-office` (`PLAN-ui/fub-simulatore.html`):
un file per area in `bench/conformita/documenti/` (`ufficio` per il vassoio, moduli, pagina,
schede, immissione, stati, oggetti, barra, viste, pannelli, inchiostro,
correttore), con `comuni.mjs` per stati, comandi e traduzione (quella della
cornice, importata). Gli stati sono chiaro e scuro a 1280 e a 700: il
simulatore non scende sotto i 720 px e non ha il telefono. Ogni pezzo
si confronta senza attesa; uno nuovo che aspetta il suo lavoro lo dice con
`attende`. Le aree del vassoio e dei moduli si leggono nell'app sulla
pagina del kit (`bench/kit.html?documenti`, scena `kit-documenti`): ogni stato
sta nel suo `[data-kit-of=<stato>]`, i vassoi con le voci dello spec del
documento del simulatore, e i riquadri (elenco, colori, zoom, stili, formula)
li apre il `prepara` della vista col clic vero sul loro comando. La griglia della tabella
è della barra del documento: si legge sulla scena `documenti-griglia`. Il simulatore dei documenti
non ha il correttore: la voce da coprire `correttore.sottolineatura` lo
ricorda finché il suo lavoro non sceglie il pezzo. Accanto, le regole del moto
(`bench/motion-rules-documenti.mjs`, `motion-rules-xlsx.mjs`, un file per area
in `bench/moto-documenti/` e `bench/moto-xlsx/`) partono vuote e le riempiono
gli stessi lavori.

## Mappa del foglio (`mappa-xlsx`)

La mappa del foglio di calcolo confronta l'app con lo stesso simulatore
(`window.__fub.show("xlsx-conti")`, `window.__fub.XL`): un file per area in
`bench/conformita/xlsx/` (vassoio, riquadri-pop, menu, formula, piede,
griglia, modi, stretto, miniatura, riquadri), con le viste in `viste.mjs` e
stati, simulatore e traduzione importati dalla mappa dei documenti
(`xlsx/comuni.mjs`). Ogni pezzo attende il lavoro che lo porta (`T36`…`T48`; la
pelle dello zoom `.pdv-z*` è mappata in `mappa-documenti`). La barra della formula si legge
sugli hook della griglia attuale (`.grid-formula-bar`, `.grid-cell-name`,
`.grid-formula-editor`), gli altri pezzi sulle classi `.xl-*` del tema del
foglio. Il simulatore dipinge celle, intestazioni, selezione e maniglia su una
tela: quei pezzi stanno in `DA_COPRIRE` col motivo e si confrontano sulle
regole; lo specchio colorato della formula e la tela stessa sono voci escluse
(«deciso in T15»), perché l'app colora i riferimenti con CodeMirror e ha una
griglia di DOM. Il telefono manca al simulatore: i pezzi a 390 px sono voci da
coprire, e la scena `foglio-telefono` li mostra. Le scene dell'app stanno in
`bench/scene/foglio/` (una per area, montate da `scene/shell-foglio.mjs` dopo
quelle della griglia), sul vassoio che il foglio monta sempre; quelle che il primo giro non crea (`foglio-simboli`,
`foglio-funzioni`, `foglio-pennello`, `foglio-formula-completa`,
`foglio-nota`, `foglio-commutatore`, `foglio-riquadri`) nascono col lavoro dei
loro pezzi.

## Mappa del PDF (`mappa-pdf`)

La mappa del lettore PDF confronta l'app col prototipo del piano
`piano/cornice-pdf` (`PLAN-ui/pdf.html`): la cornice nuova col PDF lungo
aperto da `window.__fub.show("pdf-lungo")`, pronto quando
`window.__fub.focus().pdf.d.state` è `ready`. Il prototipo carica il suo motore
e i PDF con `fetch`, che da `file:` non arriva: la mappa dice `servi` e il banco
lo serve da `http://fub.test/` (`bench/conformita/servi.mjs`: la pagina e i file
della sua cartella, nient'altro). Un file per area in `bench/conformita/pdf/`
(`pezzi-vista`, `-vassoio`, `-zoom`, `-carta`, `-miniature`, `-ricerca`,
`-testo`, `-astuccio`, `-penne`, `-forme`, `-lazo`, `-foglietti`), con le dieci
viste in `viste.mjs` e prototipo, stati, gesti e aiuti in `comuni.mjs`. I
selettori sono gli stessi dai due lati (`.pdv-*`, `.pdk-*`, `.ink-*`), dentro
il riquadro col fuoco. Gli stati sono quelli dei documenti, chiaro e scuro a
1280 e a 700: la cornice non ha la larghezza del telefono, e la radice è
`#app` coi comandi di luce e larghezza della cornice, non `#win` (il piano
diceva così; il codice del prototipo vince, scritto nel registro del piano).
I pezzi e il moto di vista, vassoio, zoom, carta, miniature, ricerca, testo,
astuccio, penne salvate, lazo e foglietti si confrontano senza attesa e sono
verdi; la scena parte con le tre penne salvate del prototipo. Il canvas delle pagine,
l'attesa, l'indicatore orizzontale, la gomma e le forme stanno in
`DA_COPRIRE` col motivo. Nell'app la scena è `pdf-lungo`
(`bench/scene/shell-pdf.mjs`, `?pdf-scena=lungo`): `Libri/prova-lunga.pdf`, le
240 pagine scritte da `bench/pdf-fixture.ts` con le regole di
`PLAN-ui/genera-pdf.mjs`, con la feature `draw` accesa per annotare.

## Mappe della cornice (`mappa-cornice-<x>`)

Le mappe della cornice nuova stanno in `bench/conformita/mappa-cornice-<x>.mjs`
e condividono prototipo, stati (`chiaro`/`scuro` × `1100`/`760`) e traduzione
dei token in `bench/conformita/cornice/comuni.mjs` (`PROTOTIPO`, `STATI`,
`TRADUZIONE`). L'estrazione fissa sempre il commit del ramo di piano che ha
introdotto il simulatore (`--rev=<sha>`) invece di rileggere la punta mobile,
così i valori attesi restano riproducibili finché il prototipo non cambia.

Le mappe della cornice (conformità e animazioni dove previsto):

- `cornice-base` — token di superficie, inchiostro, bordo e misure di base
- `cornice-pannelli` — foglio del riquadro, divisori e carte laterali
- `cornice-finestra` — barra superiore `#topbar` e menu dell'applicazione
- `cornice-pillole` — pillole del vault e della cronologia nella barra superiore
- `cornice-testata` — testata del riquadro `.pane-head`, chip di formato e azioni
- `cornice-albero` — albero dell'esplora file, righe e stato attivo (con animazioni)
- `cornice-lanciatore` — lanciatore rapido e modi (con animazioni)
- `cornice-avvisi` — campanella, pannello unico e toast d'inchiostro (con animazioni)
- `cornice-stato` — riga sotto il foglio `footer.pane-status` (suggerimenti, concentrazione, somma, errore di salvataggio)
- `cornice-posa` — trascinamento e anteprima di posa dei riquadri (`.dz-prev`, `.dz-tag`)
- `cornice-binario` — binario laterale, indicatore scorrevole e menu «Viste del binario» (con animazioni)
- `cornice-margine` — schede, riquadri, guida dell'altezza, selettore di figure e riquadro in mano, solo a `1280` (stati propri) e senza il contenuto delle view (con animazioni: cambio di scheda, altezza, passaggi del puntatore, nome e figura)
- `cornice-scrivania` — la Scrivania a due colonne, «Rimetti:» e il foglio vuoto, a `1280` e, per le colonne una sotto l'altra, a `760` (stati propri: per lo stesso foglio stretto la finestra dell'app è di 660), dalle scene `scrivania` e `scrivania-nessuno` e senza la tabella della Base (con animazioni: altezza di un riquadro, riquadro spostato da tastiera, divisore, scheda, gesto)
- `cornice-legato` — la catena nella testata del riquadro, la pillola di ripresa e la barra di lettura di un PDF lungo (a fuoco, fuori fuoco e nella tavola dei file aperti), solo a `1280` (stati propri), sulle scene `margine-nota` e `legato-lettura`: per le prime due il `prepara` apre la nota in due riquadri, o ci torna dopo averla lasciata a metà (con animazioni: la pillola che arriva e che se ne va)
- `cornice-commutatore` — tavola `Ctrl+Tab`, mappa dei riquadri e anteprima (con animazioni)
- `cornice-workspace` — modo `|` dei workspace e mappa della disposizione nel lanciatore
- `cornice-calendario` — il mese di foglietti e l'agenda nel margine, solo a `1280` (stati propri: più stretto il margine non sta accanto al foglio), dalla scena `margine-vault` (con animazioni: cambio di mese, nota che nasce, passaggio del puntatore)
- `cornice-impostazioni` — la colonna delle pagine delle Impostazioni con la guida che scivola, la ricerca in cima e la scelta breve `.segm` (con animazioni: corsa della guida e del foglietto, passaggio del puntatore), le card a scelta con le loro figure e quante stanno in fila, e, col margine aperto, che nessun controllo copra il suo nome, dal ramo `piano/cornice-impostazioni`; l'allungamento della tacca lo prova `src/moto/glider.test.ts`, perché il banco non misura gli pseudo-elementi
- `grafo` (`mappa-grafo.mjs`, `bench/scene/shell-grafo.mjs`, `?grafo=cornice` / `?grafo=locale&grafoVault=cornice`) — barra del grafo, `.segm`, filtro, legenda, palco, riga di stato del grafo, plancia Modifica, grafo locale ad anelli e strada più corta (pillola + linea di metro), con estrazione da `PLAN-ui/grafo.html` e animazioni di apertura plancia, sezioni e cursore `.segm`

## Mappe del disegno nella cornice (`mappa-disegno-cornice-<parte>`)

Le mappe della veste nuova del disegno (piano `piano/cornice-disegno`) stanno
in `bench/conformita/mappa-disegno-cornice-<parte>.mjs`, una per passo del
piano, e condividono simulatore, stati e gesti in
`bench/conformita/disegno-cornice/comuni.mjs`. Il simulatore è
`PLAN-ui/fub-simulatore.html` del ramo di piano; luce e larghezza si scelgono
coi controlli della cornice, e lo stato da telefono resta fuori (il simulatore
non ne ha uno). `apriNelPrototipo` apre la pianta (`svg-pianta`) nello spazio
chiesto, Semplice o Completo, e la porta in modifica senza tornare alla vista
quando il Completo la apre già in modifica. I pezzi di un passo non ancora
fatto stanno dietro `attende("T<n>", …)`.

- `disegno-cornice-carta` — la carta del disegno (`.svv-page` contro `.draw-page`)
- `disegno-cornice-barretta` — la barretta del Semplice sopra la scelta (`.svx-bar` contro `.draw-barretta`), con la sua entrata
- `disegno-cornice-sposta` — la pastiglia e il suggerimento mentre si sposta nel Semplice (`.svz-pill`, `.svz-hint` contro `.draw-move-pill`, `.draw-move-hint`), senza e con Alt
- `disegno-cornice-barra` — la testa del Design: con una scelta le azioni rapide (`.svz-qa` contro `.draw-design-testa-qa`), senza il foglio coi colori usati (`.svz-sheet` contro `.draw-design-testa-sheet`)
- `disegno-cornice-inviti` — l'invito sul foglio vuoto (`.svz-empty` contro `.draw-foglio-vuoto`), nei due spazi
- `disegno-cornice-menu` — il menu ≡ a due piani (`.svz-menu`, `.svz-subm` contro `.draw-menu-foglio`, `.draw-menu-gruppo`), nel Completo
- `disegno-cornice-opzioni` — la fila delle opzioni e la scheda dello spessore (`.pdk.svz-opts`, `.svz-wpop` contro `.draw-opzioni`, `.draw-spessore-foglio`), con la sua entrata
- `disegno-cornice-radiale` — il menu radiale (`.svr` contro `.draw-radial`) dalla tastiera, nei due spazi
- `disegno-cornice-sovrapposizione` — il puntatore della tavola con Selezione, Rettangolo, Testo e Mano (`.svv-stage` contro `.draw-surface`) e la griglia accesa (`.svx-grid` contro `.draw-grid path`); i segni sul canvas li coprono le prove Vitest

Le mappe leggono il prototipo dal ramo `piano/cornice-disegno`: il ramo resta
finché c'è una mappa `disegno-cornice-*`.

## Prove della tela del grafo (`bench:grafo-tela`)

Il banco della tela (`npm run bench:grafo-tela`, con `-- --port=<n>` e `-- --only=g1,g5`, sorgente in [`bench/conformita/tela.mjs`](../../apps/client/bench/conformita/tela.mjs)) legge la sonda solo-banco `window.bench.grafo` (`bench/fake-ipc-grafo.ts`) sul grafo `?grafo=cornice` e ripete le sei prove di `PLAN-ui/prove/scena-grafo2.mjs`: `g1` (trascinamento a otto dello snodo principale: lampeggianti ≤ 1, cambi di lato ≤ 14), `g2` (`labelDensity = 0,9`, otto + 24 passi di rotella), `g3` (spostamento di un palmo: lampeggianti = 0), `g4` (`temperature = 40`, respiro continuo 6 s con `inMoto === true`), `g5` (`labelDensity = 0,15`, vicini accesi sul passaggio e spenti all'uscita: `b > a` e `c <= a`) e `g6` (carico di prova da «Modifica» › «Motore» senza errori di pagina e con ritorno pulito al numero iniziale di nodi). Il referto va in `bench/.output/conformita/grafo-tela.json`.

## Cronologia ad albero (`shell-cronologia`, `mappa-cronologia*`)

La Cronologia ad albero ha sei scene in
[`bench/scene/shell-cronologia.mjs`](../../apps/client/bench/scene/shell-cronologia.mjs),
alimentate dal modello vivo di
[`bench/fake-ipc-history.ts`](../../apps/client/bench/fake-ipc-history.ts):
`cronologia-albero` (albero a corsie nel margine con rami, testo conservato,
piega e fuoco da tastiera su una riga), `cronologia-anteprima` (anteprima in
pagina con banda superiore e testata della nota), `cronologia-confronto`
(confronto a blocchi con segni `.dif-add`, `.dif-chg` e `.dif-del > .dif-gone`),
`cronologia-stretta` (anteprima nella finestra stretta a 800×800),
`cronologia-vuota` (`?cronologia=vuota`) e `cronologia-binario`
(`?cronologia=binario`).

La conformità al prototipo sta in due mappe:

- `cronologia` (`bench/conformita/mappa-cronologia.mjs`) — righe dell'albero nel
  margine, riga testa, passaggio, binari SVG, pallino della testa, contatore
  delle parole e riga piegata
- `cronologia-anteprima` (`bench/conformita/mappa-cronologia-anteprima.mjs`) —
  banda superiore dell'anteprima, bottoni, segni del confronto a blocchi e
  animazioni di entrata di banda e pagina (`cronologia-anteprima-animazioni.json`)

