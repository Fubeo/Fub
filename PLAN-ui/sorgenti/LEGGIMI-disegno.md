<!-- Estratto di LEGGIMI.md (simulatore-cornice): righe 396–541 (versioni 30c, 28, 27, 26 del disegno) e 981–1004 (versione 18). Copia di sola lettura. -->
## Versione 30c: il menu radiale nuovo (approvato il 2026-11-26)

    node t.mjs z1 dark 1440 2     # scena-v30.mjs: rotella trascinata e cliccata, le voci indicate, il destro che fissa,
                                  # la scelta al rallentatore 5× (z1-slow-*), il menu del tasto destro, il Semplice

- **Il radiale** (`svr*` in `svg-v28.js`, dal blocco «il menu radiale (v30c)» in fondo; stile in `svg-v28.css`) è
  rifatto dallo schizzo approvato: piccolo, solo icone, un anello di otto fette con gli angoli tondi, due archi
  stretti (colori a sinistra, pallini degli spessori a destra), il centro con lo strumento cerchiato del suo colore,
  una tacca verde che gira verso la voce indicata, una pillola sola sopra. Tutto è un SVG dentro `.svr-at`; il
  menu non prende i puntatori, i colpi si contano con le coordinate nei listener del documento.
- **Come si apre:** il clic della rotella (trascinata sposta il foglio: oltre 6 px non apre, sotto i 6 px il foglio
  torna dov'era), «Menu radiale» nel menu del tasto destro, Maiusc F10, la pressione lunga di dito e penna. Il
  tasto destro apre sempre il menu contestuale; sul radiale aperto, su strumento o colore, lo fissa. Via il gesto
  col tasto destro tenuto, la scia e la sosta.
- **L'animazione:** apertura come prima (molla `soft`, voci da 0,6 in fila); la scelta fa sparire il menu in 80 ms
  e il pezzo scelto diventa una bolla a gelatina (`svrJelly`, k 1500 c 24, 240 campioni al secondo) che scoppia a
  200 ms; poi il nome al centro. Annulla, Ripeti e riempimento/contorno restano aperti con un piccolo rimbalzo
  (`svrPulse`). La molla `elastic` (`SPRING.elastic`) è aggiunta qui per la puntina.
- **I file toccati:** `svg-v28.js` (il blocco del radiale, lo stato `SVR`), `svg-v28.css` (lo stile `.svr-*`, resta
  `.svr-press`), `svg-tools.js` (la voce del menu dice «Clic della rotella · Maiusc F10»). Le copie di prima hanno
  il suffisso `.pre30c` (in `src/` e accanto a `t.mjs`, `LEGGIMI.md`, al PROMPT).
- **Per l'app:** il PROMPT, sezione 12.4 (parte «v30c»).

## Versione 28: il colore e il menu radiale

    node t.mjs y1,y2 light        # scena-v28.mjs: il selettore nel Semplice (y1) e nel Completo, con le schede (y2)
    node t.mjs y3,y4,y5 dark      # il radiale: gesto col tasto destro e sosta (y3), Maiusc F10 nel Completo (y4), pressione lunga (y5)

- **Il selettore del colore** (`svg-v28.js`, prefisso `svc*`; stile in `svg-v28.css`) sostituisce `svzColorPop`. Si
  apre dal bottone del colore della fila delle opzioni o, nel Completo, dal bottone riempimento/contorno dell'astuccio.
  Dentro: le schede Riempimento | Scambia | Contorno (solo nel Completo), Pieno / Lineare / Radiale, Tavolozza, In
  questo disegno, Recenti e «Colore a piacere», chiuso di serie, con quadrato, tinta, codice, contagocce e opacità
  (trascina o scrivi). I tasti sono X, Maiusc X, I, le frecce ed Esc.
- **Il modello:** `st.c` è il colore (nel Semplice di tutto), `st.f` il riempimento del Completo (`null` = come il
  contorno), `st.sn` vuol dire senza contorno, `st.fa`/`st.sa` sono le opacità e `st.tgt` il lato attivo.
  `svkPaintAttrs` è riscritta qui e scrive `fill-opacity` e `stroke-opacity`.
- **Il menu radiale** (`svr*`) è un disco con otto voci più due archi: la tavolozza a sinistra, gli spessori a
  destra. Al centro c'è lo strumento, e nel Completo il bottone riempimento/contorno. Una pillola sopra dice il nome.
  Si apre:
  - col tasto destro tenuto e trascinato; un trascinamento veloce mostra solo la scia e il nome, la sosta fa
    comparire il menu;
  - con la pressione lunga della penna o del dito, con l'anello che si riempie;
  - con Maiusc F10;
  - con «Menu radiale» nel menu del tasto destro.

  Il clic destro senza trascinare resta il menu di sempre. Il tasto destro su una voce la fissa al posto di una
  recente. Si salva in `localStorage` (`fub.sim.svc`).
- **I file toccati:**
  - `svg-v27.js`: il bottone riempimento/contorno disegna i due lati; i colori della fila passano da `svcSet`.
  - `svg-tools.js`: la voce «Menu radiale» nel menu senza selezione.
  - `tokens.css` e `dark.css`: `--svr-shadow`, `--check-a`, `--check-b`.
  - `build3.py`: aggiunti `svg-v28.css` e `svg-v28.js`.
  - Le copie di prima sono `svg-v27.pre28.js` e `svg-tools.pre28.js`.
- **Per l'app:** il PROMPT, sezione 12.4. Nell'app radiale e selettore ci sono già (`tools/radial.ts`,
  `kit/color/picker.ts`): si allargano, non si copia il codice `svc*`/`svr*`.

## Versione 27: l'astuccio per trovare tutto subito

    node t.mjs z1 light 1600 1 "" 1000        # scena-v27.mjs: l'astuccio nel Semplice e nel Completo, con la banda in fondo
    node t.mjs z2,z3 dark 1600 1 "" 1000      # la fila delle opzioni e la scheda dello spessore; la ricerca (Ctrl /)
    node t.mjs z4,z5 dark 1600 1 "" 1000      # il ≡ e un suo gruppo, il cassetto «+»; la tendina di una casella (tasto destro)
    node t.mjs z6,z7 dark 1600 1 "" 1000      # le azioni rapide nel Design; il foglio senza scelta (misure, colori usati)
    node t.mjs z8 dark 1600 1 "" 1000         # un disegno vuoto: il suggerimento al centro
    node t.mjs z9 dark 1600 1 "" 1000         # sonda: Alt+trascina lascia una copia, Ctrl D la ripete, forme nuove, evidenziatore
    node t.mjs z10 light 1600 1 "" 1000       # l'astuccio a sinistra
    (la pagina del simulatore è più alta della finestra: le scene fotografano con fullPage, altrimenti la banda resta fuori)

- **L'astuccio.** Nel Semplice le caselle sono grandi (44 px) e poche: Selezione, Mano | Forme, Linea, Penna,
  Gomma, Testo, Contagocce. Nel Completo ci sono il ≡ (i menu del motore) e le caselle del motore, con le sue
  lettere. Una casella con il triangolino ha fratelli: **tasto destro, pressione lunga o ↑** aprono la tendina
  senza cambiare strumento; «Tieni aperta» la lascia lì mentre si disegna; «Fissa» mette uno strumento
  nell'astuccio (al massimo 6, con un puntino sotto; tasto destro per toglierlo). In coda, **sempre in vista**
  anche quando le caselle scorrono: (Completo) riempimento e contorno, il «+» e **Cerca**.
- **La fila delle opzioni**, sopra l'astuccio, cambia con lo strumento: colori, **spessore** (scheda versione A:
  numero sulla carta, trascina o scrivi, rotella, unità pt/px/mm, «I tuoi spessori»), levigatura, riempimento,
  raggio, lati, punte. Se non ci sta, perde i nomi e tiene i comandi.
- **Trovare.** `Ctrl /` (o «Cerca») cerca fra strumenti, comandi e proprietà, con le chip Tutto/Strumenti/Comandi;
  a ricerca vuota propone «Per questa scelta» o «Per cominciare», «Di recente», «Fissati da te». Scegliendo, la
  casella dove la cosa abita **si accende**, così la volta dopo la si trova da sé. Il «+» apre il **cassetto** con
  tutti gli strumenti per famiglia, a colonne, con un filtro. Le voci col puntino le fa il Motore del disegno: qui
  un avviso, nell'app il comando vero.
- **Comodità.** Alt+trascina lascia una copia (con l'invito in alto) e `Ctrl D` ripete lo stesso passo; `[` `]`
  cambiano lo spessore mentre si disegna (Maiusc ×10) con un anello che mostra la punta; misure in una pillola
  mentre si sposta; nel Design le **azioni rapide** (Duplica, Raggruppa, Allinea, In primo piano, Ruota, Blocca,
  Nascondi, «Scegli quelli uguali», «Inverti la scelta», «Tutto per questa scelta»); senza scelta, il **foglio**
  con le misure e i **colori usati** (un clic li cambia tutti); sul foglio vuoto un invito a cominciare.
- **La banda in fondo** (solo in Modifica): spazio Semplice/Completo, zoom, angolo della vista (Completo),
  coordinate del puntatore, Aggancia, Navigatore (Completo), Viste.
- **Strumenti nuovi del simulatore:** evidenziatore (`mark`, nella casella della Penna), rettangolo arrotondato,
  poligono, stella (nella casella delle Forme), contagocce (`drop`).
- **I file.**
  - `svg-v27.js`: tutto il nuovo (stato `SVZ` in `localStorage` `fub.sim.svz`, astuccio, fogli, ricerca, menu,
    cassetto, tendina, spessore, fila delle opzioni, banda, foglio vuoto, azioni rapide, tasti).
  - `svg-k6.js`: generato da `../gen-k6.py` dall'indice degli strumenti e dei comandi del motore. Non si scrive a mano.
  - `svg-v27.css`: solo token del simulatore, classi `.svz-*`.
  - `scena-v27.mjs`: le scene `z1`…`z10`.
- **Le ancore nei file di prima** (tutte chiamano funzioni `svz*`): `svg-tools.js` (svkMake: la zona che scorre,
  le frecce; svkPaint → `svzDockPaint`; svkTool → `svzToolSet`; svkDown/svkMove/svkPen per evidenziatore,
  contagocce, Alt+copia; svkShapeGeom → `svzGeom`; svkEsc e svkKey); `svg-modi.js` (forme nuove in svxDown e
  svxMeasShape); `svg-view.js` (`svzWire`); `svg-side.js` (azioni rapide e foglio senza scelta); `core.js`
  (suggerimenti in tre parti `nome|tasto|riga`); `build3.py` (`svg-v27.css`; `svg-k6.js` e `svg-v27.js` dopo
  `svg-modi.js`).
- **Per chi implementa nell'app:** **non copiare il codice `svx*`, `svk*`, `svz*`**. Gli strumenti, i comandi, le
  lettere e i gesti del Completo sono quelli del Motore del disegno; le comodità si costruiscono con le sue
  funzioni. Le righe `// HOOK: collegare qui …` in `svg-v27.js` dicono dove vive la stessa cosa nell'app.
- **Che cosa qui manca** (nell'app va fatto con il motore): menu radiale; guide a distanze uguali; misura delle
  distanze con Alt; Risorse; il Design sovrapposto quando la finestra è stretta; calcoli dentro i campi; aggancio a
  punti, pixel e glifi (c'è solo l'interruttore); strumenti presi tenendo premuto un tasto; il tipo di ancoraggio
  della Penna; il Navigatore e gli strumenti solo del motore (qui un avviso); copia e incolla dalla ricerca;
  l'angolo della vista resta a 0°; Alt+copia e `Ctrl D` qui fanno due passi di cronologia invece di uno.

## Versione 26: l'editor del disegno, Semplice e Completo

    node t.mjs svm1,svm2,svm3 light        # scena-svgmodi.mjs, Completo: cornice e rotazione con la manopola; punti e maniglia; penna a curve
    node t.mjs svm4,svm5,svm6 dark         # Semplice con la barretta; il «+» nei due spazi; griglia, misura e guide
    node t.mjs svm7 light                  # i tasti: lettere del Completo, ] e }, Ctrl Y, gomma con Ctrl Z, blocco dalla barretta
    node t.mjs svm0,svg1,svg2,svg6 light   # svm0 rimette il Semplice: le prove vecchie (svg1…svg6) usano le lettere di Fub

- **Due spazi che si vedono sul foglio.** `draw.workspace` (Impostazioni › Disegno, oppure il «+» in fondo
  all'astuccio) sceglie fra **Semplice** e **Completo**. Il Completo ha le lettere del Motore del disegno
  (V, A, P, M, L, `\`, N, Maiusc E, T, H, Z), la Selezione diretta, la Penna a curve, i Livelli e Allinea e
  distribuisci nella barra destra. Il Semplice ha le lettere di Fub, ancore più grandi, agganci più larghi
  (12 px contro 8) e la barretta sopra la scelta.
- **I file nuovi.**
  - `svg-modi.js`: spazi, astuccio, cornice con la manopola, rotazione, agganci, guide e misure, penna a curve,
    gomma, barretta, il «+», tasti, campi in più nella barra destra.
  - `svg-punti.js`: modificare i punti di un tracciato (ancore, maniglie, punti nuovi a metà tratto, tipo del
    punto, forme che diventano tracciati).
  - `svg-modi.css`: solo token (`--svx-guide`, `--svx-grid`, `--svx-grid-big`, chiaro e scuro) e regole.
  - `scena-svgmodi.mjs`: le scene `svm0`…`svm7`.
- **Le ancore nei file di prima** sono poche righe, tutte con un nome `svx*`:
  - `svg-view.js`: `svxWire`, `svxFrame`, `svxOverlay`, `svxHints`; un oggetto bloccato non si sceglie (`svxFree`).
  - `svg-tools.js`: l'astuccio nuovo (`svxDockPaint`), `svxToolSwitch`, `svxDown`, `svxSnapMove`, `svxSnapPt`,
    `svxMeasShape`, `svxKey`, `svxMenuMore`, `svxMenuEmpty`; `svkDrag` spegne guide e misure a fine gesto.
  - `svg-side.js`: Rotazione e Punto in Design (`svxVals`, `svxFieldApply`); `svdParse` accetta anche «°».
  - `margin.js`: le schede della barra destra passano da `svxBoxes` (il Semplice non ha Livelli).
  - `build3.py`: `svg-modi.css` dopo `svg.css`; `svg-punti.js` e `svg-modi.js` prima di `menus.js`.
- **Per chi implementa nell'app** (scritto anche in testa ai file e nel PROMPT, sezione 12): **non copiare questo
  codice**. Il Completo si fa con il Motore del disegno (ADR 0250, `docs/architecture/disegno-completo.md` e
  `disegno-strumenti.md`, `docs/product/drawing-*.md`). Le comodità che qui si vedono (agganci, guide, misure,
  barretta, «+») si raggiungono con le funzioni del motore (guide e agganci, segni `Overlay`, `DrawingToolState`).
  Le righe `// HOOK: collegare qui …` dicono dove vive la stessa cosa nell'app.
- **Da decidere** (elenco intero nel PROMPT, 12.3): dove si cambia spazio (il «+» qui, la banda e il ≡ nell'ADR);
  `draw.workspace` condiviso col PDF; lettere diverse fra i due spazi; `sodipodi:insensitive` qui contro
  `fub:locked` nell'app; la gomma che qui toglie oggetti interi; maniglie di mezzo da 48 px contro 32.

## Versione 18: l'editor del disegno

    node t.mjs svg1,svg2 light        # scena-svg.mjs: il giro largo (si guarda, Modifica, sorgente accanto, Sorgente); si disegna
    node t.mjs svg3,svg4 dark         # la barra destra (Design, livelli, cronologia); il sorgente accanto con un errore riparato
    node t.mjs svg5,svg6 light        # Accessibilità e due pannelli sullo stesso disegno; il disegno nuovo e il disegno nella lettera

- **Il file è la verità.** Ogni gesto è una modifica piccola al testo (`svgSplice`): annulla, cronologia e sorgente vengono
  da sé, e due pannelli sullo stesso file guardano lo stesso `svgDoc(id)`. La vista non usa mai il testo come HTML: lo
  ricostruisce dall'albero letto, e prefissa id e regole di `<style>` con la chiave della vista (`sv1`, `sv2`…). Nelle
  scene un elemento si cerca quindi con `[id$="-teca"]`, non con `#teca`.
- **I modi** stanno in `MODES.svg` (`sheet.js`): Visualizzazione, Modifica, Sorgente. Il sorgente accanto è una cosa in
  più della vista (`Ctrl U`), non un modo. Con un errore nel testo `v.d.err` è pieno: gli strumenti si fermano, la vista
  resta all'ultima versione buona (`d.good`) e la Cronologia resta viva.
- **La carta** è quella dei PDF (`pdvTone()`, `svvPaper`): con la carta scura il disegno passa da
  `invert(1) hue-rotate(180deg)`, e `svkInk` dà ai campioni il colore come appare (`SVK_NIGHT`).
- **Gli innesti**: la scheda `svg` della barra destra (`margin.js`), la miniatura della tavola (`svgThumb` in
  `switcher.js`), «Nuovo disegno» nel menu di Fub (`menus.js`), in quello della cartella (`cartella.js`) e nel lanciatore
  (`palette.js`), Inserisci › Disegno nel documento (`dxInsertObj` in `docx-bar.js`, una copia ferma: `svgStatic`).
- Di vero in Fub, letto in `apps/client/src/editors/text/profiles/svg.ts`: un SVG si apre come testo, accanto a
  un'anteprima che è un `<img>` (inerte); tre modi, Sorgente, Diviso, Anteprima; l'ultima versione buona col motivo.
  Il resto di questo editor è una proposta.
- Scene: `svg1`…`svg6` in `scena-svg.mjs`. Gli aiuti in testa al file danno il centro di un elemento per id, un punto del
  disegno sullo schermo, le righe cambiate del sorgente e il cursore subito dopo un pezzo di testo.

