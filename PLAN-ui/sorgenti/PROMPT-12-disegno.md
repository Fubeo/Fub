<!-- Estratto di PROMPT-agente-v24-obsidian.md (simulatore-cornice), righe 429–747: la sezione 12, il disegno SVG. Copia di sola lettura per i coder. -->
### 12. L'editor del disegno: Semplice e Completo (v26, chiesto dal maintainer il 2026-11-24)

Il maintainer ha chiesto di ripensare da capo l'interfaccia, i gesti e le micro-interazioni dell'editor SVG, con due
spazi di lavoro: **Semplice** (pochi strumenti, ancore precise, agganci intelligenti) e **Completo** (punti e curve di
Bézier, proprietà dettagliate, livelli, allinea e distribuisci, schede della barra destra che seguono la scelta).
Il simulatore v26 li mostra funzionanti: file `src/svg-modi.js`, `src/svg-punti.js`, `src/svg-modi.css`, più le ancore
nei file `svg-*.js` che esistevano già (vedi il LEGGIMI, «Versione 26»).

#### 12.0 La regola prima di tutto: il motore, non il simulatore

- **Non copiare il codice del simulatore** (`svx*`, `svk*`, `svv*`, `svd*`): è scritto a mano per il prototipo e mostra
  soltanto l'aspetto e il comportamento da raggiungere.
- Nel **Completo** strumenti, gesti, lettere, segni dei punti e gestione nel front-end vengono dal **Motore del
  disegno** (VectorCraft, in `vendor/vectorcraft/`) e dal lavoro dell'ADR 0250: leggi
  `docs/decisions/0250-il-disegno-completo-sul-motore.md`, `docs/architecture/disegno-completo.md`,
  `docs/architecture/disegno-strumenti.md` e `docs/product/drawing-*.md` (keys, pen, selection, transform, shapes,
  view, rulers). Per i gesti, i commenti in testa a `vendor/vectorcraft/crates/tools/src/*.rs`.
- Le comodità del simulatore **vincono dove migliorano** il motore (lo ha deciso il maintainer il 2026-11-25), ma si
  costruiscono **con le funzioni del motore e i suoi punti d'estensione**: gli agganci e le guide del motore
  (`vendor/vectorcraft/crates/tools/src/guides.rs` e `guides/`), i suoi segni (`Overlay::Anchor`, `Handle`, `Measure`, `Distance`, `Label`, `GridLine`, in `crates/tools/src/lib.rs`), lo stato
  dello strumento (`DrawingToolState`) e la porta IPC `drawing_gesture` di `crates/fub-disegno`. Mai una seconda
  strada scritta a mano accanto al motore.
- Dove il motore non basta per avere la stessa comodità: una patch numerata in `vendor/vectorcraft/patches/`
  (come dice l'ADR 0250) oppure una funzione del client **sopra** il motore. Va scritta nel registro; non si cambia
  niente in silenzio.
- Nel **Semplice** restano gli strumenti di Fub (`apps/client/src/editors/spatial/tools/`), come dice l'ADR 0250
  (D1: nel Semplice i tasti di Fub).
- Nell'interfaccia si scrive sempre «Motore del disegno», mai il nome del motore.
- Nei commenti del simulatore ogni punto da collegare ha una riga `// HOOK: collegare qui <file o modulo>`. Usale come
  indice di dove la stessa cosa vive nell'app.

#### 12.1 Audit: che cosa c'era

**Nell'app** (`apps/client/src/editors/spatial/`, letto in sola lettura il 2026-11-24/25). In `tools/` ci sono 91 moduli.
I principali, con le righe:

| Area | Moduli | Che cosa fanno già |
|---|---|---|
| Spazi di lavoro | `tools/registry.ts` (243), `tools/editor/chrome/workspace.ts` | `full` e `simple`, predefinito `full`; il Semplice nasconde Livelli, Cronologia e Accessibilità |
| Astuccio e tasti | `tools/registry.ts` (le lettere, `shortcut`), `tools/editor/toolbar.ts` (622), `tools/editor/keys.ts` (502), `tools/editor/controls.ts` (531) | lettere di oggi V H Z P Maiusc+P E R O L Maiusc+L T (N e C solo nel PDF); Mod-y = Contorni |
| Scelta e cornice | `tools/selecting.ts` (171), `tools/editor/selection-gestures.ts` (386), `tools/frame.ts` (399), `tools/editor/marks.ts` (374) | manopola a 24 px (`ROTATE_PX`), magnete di 1,5° |
| Trasformare | `tools/transform.ts` (109) | `]` `[` ruotano di 15°, `}` `{` di 90° |
| Punti | `tools/nodes.ts` (308), `tools/topath.ts` (56), `tools/editor/curvature-tool.ts` (489) | tipo del punto, maniglie, punto nuovo su una curva; forme in tracciato |
| Griglia, guide e misure | `tools/grid.ts` (335), `preferences.ts` (le guide intelligenti stanno con la griglia), `painter/overlay.ts` (segni `guide`, `label`, `rotor`, `ruler`, `lasso`), `tools/rulers.ts` | griglia {shown, snap, step 20}, passi 5, 10, 20, 50, 100; `#` mostra, `%` aggancia; guide intelligenti; etichette durante il gesto; righelli; lazo |
| Livelli, blocca, nascondi | `tools/layers.ts` (169) | Ctrl+Maiusc+L (`fub:locked`), Ctrl+Maiusc+H (`display="none"`) |
| Proprietà | `tools/properties.ts` (1731), `tools/fields.ts` (765), `tools/tips.ts` (978, le punte delle linee) | i campi della barra destra |
| Barra della selezione | `tools/bar.ts` (45) | accanto alla scelta, sotto e al centro, come la barra contestuale dei programmi di disegno (nel livello Standard) |
| Gomma | `tools/erase-precise.ts` (163) | taglia i tratti dove passa |
| Allinea | `tools/arrange.ts` (721) | allinea, distribuisci, ordine |
| Contorni | `tools/outline.ts` (276) | solo i contorni |
| Connettori | `tools/connectors.ts` (1252), `tools/connector-ops.ts` | frecce che seguono gli oggetti |
| Motore | `motore/gesti.ts` (855), `motore/sessione.ts` (381) | ADR 0239: Selezione, forme e Testo passano dal motore |

Con il lavoro dell'ADR 0250 il Completo passa tutto al motore: `completo/` (colonna, famiglie, indice),
`motore/punti-diretti.ts`, `tools/editor/chrome/fila-motore.ts`, e il ponte `crates/fub-disegno/src/gesti/strumento.rs`.

**Nel simulatore prima della v26** (l'editor della v18):

1. I due spazi erano uguali sul foglio: cambiavano solo le schede della barra destra.
2. Non si potevano modificare i punti: un tracciato si spostava e si stirava, nient'altro.
3. Niente agganci né guide: si allineava a occhio.
4. Niente misure durante il gesto: i numeri arrivavano solo dopo, nella barra destra.
5. Non si ruotava con la mano (solo scrivendo nel sorgente).
6. Su un oggetto piccolo le maniglie coprivano l'oggetto.
7. Nel Completo le lettere non erano quelle del motore (R faceva il rettangolo, P la matita).
8. Un oggetto bloccato (`sodipodi:insensitive`) si poteva ancora scegliere sul foglio.
9. C'era solo la matita a mano libera: niente penna a curve.
10. Mancava la gomma.
11. Le azioni sulla scelta stavano solo nel menu del tasto destro.

**Attenzione: quasi tutto ciò che la v26 aggiunge al simulatore l'app lo ha già** (tabella sopra): la manopola e il
magnete, le guide intelligenti, le etichette delle misure, la griglia con l'aggancio, i punti, la gomma, la barra
accanto alla scelta, blocca e nascondi, i contorni. Nell'app non vanno rifatti: si tengono, e nel Completo passano al
motore. Di davvero nuovo la v26 propone poco: il «+» con il commutatore degli spazi e il passo della griglia, e nel
Semplice punti più grandi e agganci più larghi. **Il simulatore copre circa 11 strumenti; il motore ne ha decine,
con 1551 comandi in `crates/fub-disegno/mappa.tsv`: la v26 non è un inventario completo dell'editor.**

#### 12.2 Specifica delle micro-interazioni (come si comportano in v26)

**Cambiare spazio**
- Dove: il «+» in fondo all'astuccio (controllo segmentato Semplice | Completo) e Impostazioni › Disegno
  (`draw.workspace`, già nell'inventario).
- Che cosa cambia: gli strumenti dell'astuccio, le lettere, la barretta della scelta (solo Semplice), le schede della
  barra destra (il Semplice non ha Livelli).
- Che cosa resta: il file, la scelta, lo zoom, la cronologia. I punti aperti restano aperti. Una penna a metà si salva.
  Se lo strumento attivo non esiste nell'altro spazio, si torna a Scegli.

**Strumenti e lettere**
- Completo (lettere del motore, `docs/product/drawing-keys.md`): V Selezione, A Selezione diretta, P Penna,
  M Rettangolo, L Ellisse, `\` Segmento, N Matita, Maiusc+E Gomma, T Testo, H Mano, Z Zoom (Alt+clic rimpicciolisce).
- Semplice (lettere di Fub): V Scegli, H Sposta la vista, R Rettangolo, O Ellisse, L Linea, Maiusc+L Freccia,
  P Matita, E Gomma, T Testo.
- In tutti e due: `#` griglia, `%` aggancio alla griglia, Ctrl+Maiusc+L blocca (senza scelta: sblocca tutto),
  Ctrl+Maiusc+H nasconde (senza scelta: mostra tutto), `]` `[` ruotano di 15°, `}` `{` di 90° (più pressioni di fila
  sono un solo passo da annullare). Ctrl+Y = Solo i contorni, solo nel Completo.

**Scegliere e la cornice**
- Passando sopra un oggetto con Selezione, Selezione diretta o Gomma se ne vede il contorno.
- La cornice ha 4 maniglie negli angoli; quelle di mezzo solo se il lato supera 48 px.
- Sotto i 22 px le maniglie si scostano verso fuori, così non coprono l'oggetto.
- La manopola tonda sta 24 px sopra il lato in alto, in tutti e due gli spazi.
- Nel Completo si ruota anche appena fuori da un angolo: zone di 9 px, con il cursore che ruota.
- Un oggetto bloccato non si sceglie sul foglio e non fa da bersaglio agli agganci.

**Ruotare**
- Si ruota attorno al centro della scelta. Il gesto parte dopo 3 px.
- Il magnete porta a 0°, 90°, 180° e 270° entro 1,5°. Maiusc va a multipli di 15°; Ctrl toglie il magnete
  (passi di un decimo).
- Durante la rotazione la cornice e le maniglie si nascondono (come `transforming` del motore). Accanto al
  puntatore si vede l'angolo («45°»; con più oggetti la differenza, «+30°»).
- Esc annulla il gesto. La rotazione si scrive corta, `rotate(a cx cy)`, e due rotazioni di fila con lo stesso
  centro diventano una.

**Spostare e stirare, con guide e agganci**
- Bordi e centro della scelta cercano i nove punti di ogni altro oggetto e del foglio (angoli, metà dei lati, centro).
- La tolleranza è 8 px sullo schermo nel Completo e 12 px nel Semplice, per le dita.
- La guida è una linea magenta (`--svx-guide`) fra i due punti allineati; un punto preso esatto mostra un pallino.
- Ctrl spegne gli agganci per il gesto. Maiusc tiene l'asse.
- Accanto al puntatore si vede «X 547,8 · Y 598,7»: un decimale, la virgola, come nella barra destra.
- Stirando si vede «L × A». A fine gesto le misure si annunciano al lettore di schermo.
- Con l'aggancio alla griglia acceso, ciò che non è preso da una guida va sul passo della griglia.

**Disegnare forme e linee**
- Accanto al puntatore si vede «110 × 86» per rettangoli ed ellissi, «lunghezza · angolo°» per le linee.
- Il primo punto e quello che si trascina si agganciano come sopra.

**Penna a curve (Completo, P)** come in `docs/product/drawing-pen.md`
- Un clic fa uno spigolo. Trascinare fa una curva, con maniglie simmetriche (Maiusc: a 45°).
- Un elastico tratteggiato va dall'ultimo punto al puntatore.
- Sul primo punto il cursore cambia; un clic lì chiude il tracciato.
- Invio, Esc o un doppio clic finiscono e salvano. Backspace toglie l'ultimo punto.
- Cambiare strumento salva; uscire da Modifica lascia la penna senza salvare.

**Punti** (Completo: A, doppio clic o «Modifica i punti»; Semplice: «Punti» nella barretta o doppio clic)
- Un rettangolo, un'ellisse o una linea diventano tracciato al primo punto spostato (`tools/topath.ts`).
- Un punto scelto è pieno, uno non scelto è vuoto. Quadrato = spigolo, cerchio = curva.
- Le maniglie si vedono solo sui punti scelti (preferenza predefinita del motore).
- Nel Semplice i punti sono più grandi (raggio 6 contro 4,5) e le maniglie non si mostrano.
- A metà di ogni tratto c'è un pallino per aggiungere un punto, nascosto sotto i 28 px.
- Alt su una maniglia la spezza; Maiusc la tiene a 45°. Nel Completo un doppio clic su un punto cambia spigolo ↔ curva.
- Tasti: Canc toglie, Tab passa al punto dopo, le frecce spostano, Ctrl+A sceglie tutti, Invio o Esc chiudono.
- La barra destra mostra il riquadro «Punto»: X e Y; nel Completo anche Spigolo, Morbido e Simmetrico.
- Quando i punti sono aperti non c'è il riquadro di selezione attorno al tracciato: il contorno lo disegnano i punti.

**Gomma**
- Passando sopra, toglie gli oggetti interi che tocca.
- Finché si tiene premuto, gli oggetti toccati si vedono sbiaditi. Esc annulla.
- Tutto il gesto è un solo passo da annullare.

**Barretta della scelta (solo Semplice;** nel Completo la esclude l'ADR 0250, D6)
- Sta sopra la scelta, 38 px più su per lasciare libera la manopola. Va sotto se in alto non c'è posto, e non copre
  mai l'astuccio.
- Si toglie di mezzo mentre si tiene premuto sul disegno e torna al rilascio (dissolvenza di 140 ms, niente con il
  movimento ridotto).
- Voci: Punti (forme che si possono modificare), Scrivi (testi), Duplica, Ruota di 90°, Blocca, Elimina | Altro
  (apre il menu della scelta).
- Con i punti aperti: Rendi curvo / Rendi spigolo, Togli il punto | Fine.

**Il «+» dell'astuccio** (pannello di 256 px, si chiude con Esc e ridà il fuoco al «+»)
- Spazio di lavoro (Semplice | Completo) con una riga che spiega la differenza.
- Interruttori: Griglia `#`, Aggancia alla griglia `%`, Guide e punti d'aggancio, Solo i contorni (Ctrl Y, solo Completo).
- Passo della griglia: stepper 5, 10, 20, 50, 100 (niente cursori).
- «Sblocca tutto» e «Mostra tutto», con il conto; si vedono solo se servono.

**Barra destra (Completo)**
- Rotazione in gradi (stepper a 15°, scritture di fila unite in un passo).
- Punto: X, Y e tipo.
- «Diventa un tracciato» per le forme.
- Allinea e distribuisci con due o più oggetti. Distribuisci si accende da tre.

**Annunci e accessibilità**
- Le azioni senza un segno visibile (griglia, aggancio, contorni, rotazione, misure finali) si dicono in una regione
  `aria-live` nascosta.
- L'aggancio alla griglia da tastiera dà un avviso con il tasto per spegnerlo.
- I suggerimenti dei tasti in basso restano spenti di serie (regola del maintainer).

**Token e punti data-*** (nel simulatore separati dalla logica: `svg-modi.css` ha solo token e regole)
- Token nuovi: `--svx-guide`, `--svx-grid`, `--svx-grid-big`, ognuno con il valore chiaro e quello scuro.
- Stati: `.svv[data-ws]`, `[data-nodes]`, `[data-bez]`, `[data-outline]`, `[data-drag="rotate|erase|bez|node"]`.
- Comandi: `[data-svk]`, `[data-svx="more"]`, `[data-svxp-*]`, `[data-svxb]`, `[data-svx-kind]`, `[data-svx-al]`.
- Nell'app questi nomi non servono: valgono le classi e gli hook dell'anatomia dello Scrittoio
  (`src/theme/scrittoio/anatomia/`). Le regole del tema passano dal sanitizer.

#### 12.3 Da decidere o da verificare

1. **Il nome:** il compito diceva «Esperto», l'app dice «Completo» (l'ADR 0231 ha tolto «Esperto»). Il simulatore
   usa «Completo».
2. **Dove si cambia spazio:** l'ADR 0250 (D4) lo mette nella banda accanto alla modalità e nel ≡. Il simulatore lo
   mette nel «+» dell'astuccio, perché la barra in alto mostra solo il nome e lo zoom. Va scelto uno dei due.
3. **`draw.workspace` è condiviso col PDF:** cambiarlo nell'SVG lo cambia anche nell'astuccio del PDF.
4. **Le lettere cambiano fra gli spazi** (R è il rettangolo nel Semplice e niente nel Completo, dove è M). Chi passa
   dall'uno all'altro può confondersi: è la scelta D1 dell'ADR 0250.
5. **Ctrl+Y nel Completo** sono i Contorni (come nell'app), e Ripeti resta Ctrl+Maiusc+Z.
6. **Bloccare:** il simulatore scrive `sodipodi:insensitive`, l'app `fub:locked`. Nell'app vale `fub:locked`, e
   `sodipodi:insensitive` va letto quando arriva da Inkscape.
7. **La gomma** toglie oggetti interi. La gomma del motore (Maiusc+E) taglia i tracciati: nel Completo vale quella
   del motore, e il simulatore lo mostra in modo semplificato.
8. **Maniglie di mezzo** sopra i 48 px; `docs/product/drawing-transform.md` le nasconde sotto i 32. Da allineare (nel Completo vale il motore).
9. **Tolleranze** 8 e 12 px: il motore ha la sua (`ToolContext::snapping_tolerance`, in `crates/tools/src/guides.rs`). Nel Completo vale quella
   del motore, se non si decide altro.
10. **Le guide** agganciano anche il centro a un bordo. Il motore distingue guide di allineamento, di spazio e di
    distanza (Alt): nel Completo vanno usate le sue.
11. **Le icone nuove** (Selezione diretta, Penna, Duplica, Ruota, Spigolo, Morbido, Simmetrico, Distribuisci) sono
    del simulatore: nell'app vanno nel set di icone del kit.
12. **Nel Completo una lettera che il prototipo non ha** (per esempio Y, la Bacchetta) non fa niente. Nell'app la
    prende il motore.

#### 12.4 Il colore e il menu radiale (v28, chiesto dal maintainer il 2026-11-25)

Nel simulatore (versione 36, «v28 colore e menu radiale») il selettore del colore e il menu radiale sono rifatti; il
radiale è stato rifatto di nuovo nella v30c (sotto), approvata il 2026-11-26.
L'obiettivo è che tutto si trovi subito, che sia comodo e che anche le cose rare siano a portata di mano.
**Nell'app non si parte da zero:** il menu radiale c'è già (`tools/radial.ts`, riempito in
`tools/editor/input.ts`) e c'è il selettore del kit (`kit/color/picker.ts`, usato da `completo/selettore-colore.ts`,
`completo/campioni-sezione.ts` e `tools/properties.ts`). Si allargano questi due. Non si fa un terzo selettore né un
secondo radiale, e non si copia il codice `svc*`/`svr*` del simulatore.

**Il modello del colore**
- **Semplice:** un colore solo per tutto ciò che si disegna (`DrawStyle.color`, `tools/editor/types.ts`). Per le
  forme c'è in più il riempimento Vuoto / Tinta / Pieno, come scelta segmentata e non come cursore. La scelta sta
  nella fila delle opzioni, sotto la fila dei colori; il selettore non la ripete se la fila è già lì.
- **Completo:** due lati, riempimento e contorno, come il pozzo della sezione Colore (`completo/colore-sezione.ts`,
  `LatoAttivo`). Si scrivono con `paint.setFill` e `paint.setStroke` del motore, con `{none: true}` per nessun
  colore, in un solo passo di Annulla. Il lato attivo è il riempimento quando lo strumento fa una forma, altrimenti
  il contorno. Fuori dal radiale e dal selettore, i tasti del lato restano quelli del motore.
- **Opacità** del riempimento e del contorno, 0–100, in un campo da trascinare o da scrivere (niente cursore). Va
  scritta come `fill-opacity` e `stroke-opacity`.

**Il selettore** (sopra il bottone del colore della fila delle opzioni, o del bottone riempimento/contorno nel
Completo)
- In cima, solo nel Completo: due schede, «Riempimento» e «Contorno», ognuna col suo campione, e in mezzo «Scambia»
  (`draw-swap`). Sotto, Pieno / Lineare / Radiale: nell'app la sfumatura la fa il motore (`tools/gradients.ts`,
  `completo/sfumatura-sezione.ts`).
- Poi tre gruppi di campioni tondi col nome (come nel kit): «Tavolozza» (gli otto di `PALETTE`, più «nessuno»
  `draw-none` nel Completo), «In questo disegno» (i colori del file, più «+» per salvarne uno), «Recenti».
- «Colore a piacere» è chiuso di serie e si apre con la freccia (`chevron`): dentro c'è il quadrato del kit, la
  striscia della tinta, il codice in HEX/RGB/HSL/OKLCH, il contagocce (`draw-eyedropper`) e l'opacità. Il nome del
  colore sta accanto al codice.
- Se un colore chiaro si perde sulla carta, c'è un avviso (`warning`) che dice il contrasto.
- Tasti, solo dentro il selettore: X cambia lato, Maiusc X scambia, I prende il contagocce, le frecce girano sui
  campioni, Esc chiude. Esc non deve arrivare all'editor: nel simulatore cambiava strumento, ed è stato corretto.

**Il menu radiale: v30c, approvato dal maintainer il 2026-11-26** (allarga `tools/radial.ts`; le otto voci di
adesso restano). Sostituisce la forma e il gesto della v28 descritti prima; nel simulatore è la versione con
l'etichetta «v30c radiale». Il codice `svr*` del simulatore non si copia: si rifà con le molle e i token dell'app.

- **La forma.** Piccolo e solo icone, senza nomi sotto: un anello pieno di otto spicchi attorno al centro (raggi
  27–84 px), con Annulla in alto, Ripeti in basso, gli strumenti a destra e i colori a sinistra. Ogni spicchio
  acceso è una fetta con gli angoli tondi veri (raccordi tangenti ai lati e agli archi), non un rettangolo
  ruotato. Fuori, staccati di 6 px, due archi stretti (90–116 px) con le punte tonde: a sinistra la tavolozza
  intera (dal basso «Colore a piacere» `draw-color-more`, poi «nessuno» nel Completo, il colore del testo, i colori
  di `PALETTE`, e in cima il bottone riempimento/contorno nel Completo), a destra gli spessori di `WIDTHS`.
  Un'ombra sola, nessun bordo; il buco fra centro e anello è un po' più scuro della tessera.
- **Gli spessori** sono pallini grandi come la punta (crescono con la radice dello spessore, al massimo 13 px).
  Il numero non sta sull'arco: lo dice solo la pillola.
- **Il centro** mostra lo strumento di adesso, cerchiato del colore di adesso (tratteggio rosso per «nessuno»).
  Mentre si indica, è l'anteprima: lo strumento, il colore o il pallino dello spessore (in scala con lo zoom).
- **L'indicato:** la fetta si schiarisce (90 ms), il segno sale di 3 px verso fuori e cresce appena (molla
  `snap`, inseguita: se la mano va veloce le fette non saltano). Una tacca verde sul bordo del centro gira verso la
  voce indicata per la via più corta. La scelta di adesso ha l'anello verde; un punto verde sotto lo strumento in
  uso.
- **La pillola**, sopra: nome della voce e dettaglio (codice del colore, «al riempimento», «in uso», «Niente da
  annullare» in ambra). A menu fermo dice strumento, colore e spessore.
- **Fissare** (`pin`): sul radiale aperto il tasto destro su uno strumento o un colore lo fissa (o lo libera); dopo
  1,1 s di sosta la pillola lo suggerisce. La puntina compare con la molla elastica. Fissate e recenti si salvano
  nelle preferenze del disegno (`preferences.ts`), mai in un file nuovo.
- **Come si apre (cambiato rispetto alla v28):**
  - mouse: **il clic della rotella** apre il radiale dove si è cliccato, con qualunque strumento. La rotella
    *trascinata* resta navigare (`roles.ts`): se il puntatore si sposta più di 6 px è uno spostamento del foglio e il
    radiale non si apre; se resta fermo, il foglio torna al pixel di prima e il radiale si apre. Oggi
    `tools/editor/input.ts` (intorno alla riga 283) fa `preventDefault` sul tasto centrale e lo passa al pan: la
    distinzione clic/trascinamento va messa lì, senza cambiare il pan.
  - **il tasto destro apre sempre il menu contestuale** (quello di `curvature-tool.ts`, che ha già «Menu radiale»);
    la voce dice «Clic della rotella · Maiusc F10». Niente più tasto destro tenuto e trascinato, niente gesto veloce
    con la scia.
  - penna: il tasto laterale, come adesso. Dito o penna: la pressione lunga con l'anello che si riempie (non con
    Selezione e Nodi, dove la pressione serve a trascinare).
  - tastiera: Maiusc F10 o il tasto Menu.
- **Sul radiale aperto:** il sinistro sceglie al rilascio; il sinistro fuori chiude e basta (non disegna); il destro
  fuori chiude e apre il menu contestuale lì; la rotella sul radiale lo chiude, fuori lo chiude e sposta il foglio
  (o, con un clic, lo riapre lì). La rotella che scorre non arriva al foglio finché il menu è aperto.
- **Dalla tastiera:** le frecce, il tastierino (8 in alto, 5 chiude), Tab, Invio, Esc; X cambia lato, Maiusc X
  scambia; `[` e `]` cambiano spessore; Maiusc F10 sulla voce indicata la fissa.

**L'animazione (la parte che il maintainer ha guardato di più)**
- **Apertura**, come il `.draw-radial` di adesso: opacità con la molla `soft`, l'anello da 0,8 a 1, le otto voci da
  0,6 una dopo l'altra (12 ms di scarto), la pillola scende di 4 px con `snap`.
- **Chiusura senza scelta:** svanisce come gli altri menu (120 ms, verso 0,96).
- **Chiusura con una scelta:** il menu se ne va in **80 ms** allargandosi appena (×1,1) e resta solo il pezzo
  scelto, che diventa una **bolla a gelatina**: una molla tesa e veloce (k 1500, c 24) lo porta fuori di qualche
  pixel, va oltre di circa un terzo a 85 ms e torna indietro a 170; mentre corre si allunga nel suo verso e si
  stringe di traverso (in proporzione alla velocità, al massimo ±16 %). A 200 ms scoppia: cresce del 34 % e
  sparisce in 70 ms. Dietro, un alone sfumato (blur, senza linee) del colore scelto, o dell'accento. Fine a 270 ms.
  Niente anelli, scintille o mirini. Poi, dopo 60 ms, il nome della scelta compare al centro e sbiadisce a 600 ms.
- **Le voci che lasciano il menu aperto** (Annulla, Ripeti, riempimento/contorno): il segno fa un piccolo rimbalzo
  a gelatina (420 ms) con un alone leggero; i due pallini riempimento/contorno si scambiano di posto con `snap`.
- La curva della gelatina va campionata fitta (nel simulatore 240 al secondo), così resta tonda anche rallentata.
- Col moto ridotto niente molle né bolla: il menu compare e sparisce subito, la scelta si applica e basta.

**Icone:** servono `draw-undo`, `draw-redo`, le icone degli strumenti, `draw-swap`, `draw-none`, `draw-more`,
`draw-color-more`, `draw-eyedropper`, `pin`, `warning` e `chevron`. Ci sono già tutte (`editors/spatial/icons.ts`,
`ui/icons.ts`), quindi non ne manca nessuna. Nel Completo gli strumenti hanno le icone del motore.

**I tasti della finestra:** in `completo/tasti.ts` la lista `TASTI_DELLA_FINESTRA` non ha `Shift-F10` né
`ContextMenu`, quindi col motore presente li prende il motore e dal Completo il radiale non si apre da tastiera. Vanno
aggiunti alla lista, perché sono comandi della finestra e non del disegno. Da verificare: il motore non usa questi
tasti per altro. Da verificare anche che il motore non usi il clic della rotella (oltre al pan) nel Completo.

**Accessibilità:** il radiale è un `menu`; strumenti e comandi sono `menuitem`, colori e spessori `menuitemradio`
con `aria-checked`, la voce indicata passa da `aria-activedescendant`, la pillola è una regione `aria-live`. Le
voci spente dicono perché. Ogni campione dice il suo nome (WCAG 1.4.1, come nel kit). Le immagini che escono
durante l'animazione sono copie ferme: senza ruoli, senza id, `inert`.

**Stile:** nel simulatore le classi sono `svc-*` e `svr-*`; i token del radiale sono la tessera (`--bg-elev`),
la tessera accesa (`color-mix` del testo al 10 % sulla tessera), il buco (`color-mix` del fondo al 55 %) e
`--svr-shadow`. Nell'app valgono le classi dell'anatomia: `draw-radial-ring`, `draw-radial-item`,
`draw-radial-center` e `draw-radial-caption` ci sono già, e servono quelle nuove per gli archi, la tacca, la bolla e
l'anello della pressione lunga. Le regole passano dal sanitizer della serie `theme-2`.


<!-- Righe 792–810 dello stesso PROMPT: «Deciso il 2026-11-24» (riguarda la v24 Obsidian, il disegno a mano incluso) -->
## Deciso il 2026-11-24 (il maintainer ha accettato le proposte)

- «Disegno a mano» resta il nome; le icone degli strumenti restano.
- Lo stile «A mano» della Lavagna resta un'impostazione sola (`canvas.style`), non per ogni Lavagna.
- La pastiglia del titolo dice EX per un `.excalidraw.md` e BASE per un `.base`, come il margine. Nell'app le sigle dei file stanno in `apps/client/src/ui/format-kind.ts` (`BY_EXTENSION`): oggi non c'è `base`, e un `.excalidraw.md` è una nota qualsiasi (`md` non ha sigla). Aggiungi `base` (BASE) e la doppia estensione `.excalidraw.md` (EX), coi test in `format-kind.test.ts`; controlla che la pastiglia del riquadro legga da lì. I colori nel simulatore (EX viola `--g4`, BASE verde acqua `--g8`) sono una scelta mia, non del maintainer.
- La Cronologia del disegno resta schiacciata quando Design è lungo, come per gli SVG.
- In Sorgente la barra resta vuota.
- Un disegno nuovo e vuoto non ha un invito a cominciare.
- Il gruppo «Oggi» va nella vista Compiti dell'app (sezione Tasks) e «Trasforma in Base» si fa davvero (sezione Dataview).
- **Gli script JavaScript (sezione 8), decisi lo stesso giorno.** Il maintainer ha accettato:
  - una scatola chiusa che fa girare gli script del vault;
  - la rete spenta di serie e accesa per vault;
  - una domanda sola per vault;
  - QuickJS come dipendenza nuova.
  
  Poi ha chiesto che si possano anche avviare programmi («Fub vuole essere all'insegna della libertà»): da qui il gradino «Tutto il computer», con la domanda per ogni programma nuovo. I testi delle domande e i limiti di tempo sono miei: aspettano il verdetto.

Il resto della v24 aspetta ancora il verdetto, senza fretta.

