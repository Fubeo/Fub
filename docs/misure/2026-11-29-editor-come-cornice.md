# L'editor come la cornice nuova: il referto per giri

Il lavoro che ha portato l'editor Markdown dell'app all'editor del
prototipo approvato «Fub, la cornice nuova» (`PLAN-ui/editor.html` sul ramo
`piano/editor-completo`, commit `9a4cf1e94`): aspetto, animazioni e gesti,
letti dal codice del prototipo e mai dalle foto. Una sezione per giro di
correzioni, dal 28 al 29 novembre 2026, sul ramo
`integra/editor-cornice-1`.

> **Per chi:** chi tocca l'aspetto, il moto o i gesti dell'editor, e chi
> vuole sapere che cosa resta diverso dal prototipo e perché.
> **Risultato:** verde. Il banco della conformità passa nelle due luci (531
> pezzi, nessuna proprietà da coprire, ogni differenza con un motivo), il
> banco delle animazioni passa col moto pieno e ridotto (164 misure), e
> nell'app vera la fluidità è pari a quella di `main`.

Fuori dal lavoro, perché sono cornice e non foglio: barra del titolo,
binario, cassetto, linguette, ispettore, banda di stato. I loro pezzi
stanno nella mappa come esclusi, col motivo «fuori dal foglio della
cornice».

## Come si è misurato

- **Aspetto:** il banco della conformità (`npm run bench:conformita`)
  confronta gli stili calcolati dei due lati, pezzo per pezzo, nelle due
  luci, a 1280 e 700 px e nei fogli stretti della cornice (620, 540, 400 e
  340 px). Le regole e le tolleranze: [Banco visivo e
  accessibilità](../development/visual-bench.md).
- **Animazioni:** il banco delle animazioni (`npm run bench:animazioni`)
  ferma il tempo dai due lati e confronta i parametri dichiarati (durata,
  ritardo, curva, fotogrammi chiave), col moto pieno e col moto ridotto.
  L'inventario, area per area, sta nelle pagine di
  [animazioni-editor](animazioni-editor/).
- **Gesti:** un inventario per area, letto dal codice dei due lati e
  provato sul banco, nelle pagine di [gesti-editor](gesti-editor/).
- **Test solo dove serve** (scelta del maintainer del 28/11): si prova con
  un test ciò che si corregge e ciò che può far perdere testo o bloccare
  chi scrive. Per il resto basta la tabella letta dal codice.
- **Il moto dell'app:** il banco del moto (`npm run bench:motion`) tiene le
  regole di Fub (niente salti, niente proprietà estranee, uscite brevi).

Macchina: `macchina-di-prova` (Intel Core i5-13600KF, RTX 4070, Debian 13),
Chromium di Playwright per i banchi, WebKitGTK 2.54 per l'app vera.

## Giro 0: il riferimento e gli strumenti (28/11)

- La mappa punta al commit `9a4cf1e94`; rigenerata, cambia solo una misura
  sbagliata (260 → 279 px).
- Banco di partenza verde nelle due luci: 321 pezzi, 30 differenze con
  motivo, 370 proprietà «da coprire», 12 pezzi in attesa della testata.
- Inventario delle animazioni dal codice del prototipo: 135 animazioni in
  5 aree (26 uguali, 46 diverse, 46 mancanti, 17 non applicabili), 190
  occorrenze, tutte coperte una volta sola.
- Nasce il banco delle animazioni, con tre voci pilota: la presa del
  blocco (rossa: la pelle spegneva ogni transizione dentro il foglio), il
  menu (140 ms con sfalsamento contro 240 ms), la posa del blocco (verde).

## Giro 1: il moto dentro il foglio (28/11)

- `motion.css` spegne transizioni e animazioni solo dove si scrive, non in
  tutto il foglio: la maniglia, i menu e i riquadri tornano a muoversi.
- Menu del tasto destro e del «/» con la durata e lo sfalsamento del
  prototipo.
- Le segnalazioni UX-015…021 e UX-102.
- La Base incorporata `![[Opere.base]]` si comporta come un blocco di
  codice `base`: il «+» crea viste e le scrive nel file.
- La barra di formato nel riquadro stretto nasconde i gruppi invece di
  andare a capo (il riquadro è un contenitore CSS).
- «/Colore» con due Invio e niente selezione non lascia più uno span
  vuoto; Esc toglie la coppia vuota.

## Giro 2: la mappa allargata (28/11)

- La mappa passa a 463 pezzi: pagine di Esporta PDF, blocchi della Live,
  tabelle e fogli, diagramma, commenti, menu e finestre, sbirciata, fogli
  stretti della cornice.
- Stile della Live: richiamo, casella, link e immagini; interlinea di
  serie 1,62 come il `--read-lh` del prototipo.
- I gesti gravi: proprietà, clic sul diagramma, foglio nella scheda,
  trascinamento dei compiti, Invio dentro `[[`, link, Annulla.
- Esporta PDF: le pagine stampate come il prototipo (cambia il PDF vero),
  «Togli lo stile», l'editor nei fogli stretti.
- Tabelle e foglio nella nota, il tratteggio del taglio della tabella.
- Commenti, calendario, sbirciata, avviso, anteprima del link: 40 voci da
  coprire tolte, 18 eccezioni scritte.
- Diagramma: il disegno resta un'immagine per sicurezza; il sorgente ha
  l'aspetto del riquadro, la didascalia e la crocetta.

## Giro 3: animazioni e gesti meno gravi (28/11 sera)

Cinque coder, uno per area.

- **Blocchi e pagina:** nascita 200 ms, uscita 120 ms, scambio 260 ms,
  casella 260/180 ms, Esc 340 ms; copertina, strumenti e bolle 0,15 s.
  Lo scorrimento al bordo va a tempo (780 px/s) e non a fotogramma, così è
  uguale a 60 e a 120 Hz. Il segno del commento apre la discussione e le
  risposte hanno l'autore.
- **Menu e finestre:** comparsa in 140 ms con la curva del prototipo, 4 px
  e scala 0,98; avviso, velo e sottomenu coi tempi del prototipo. Col moto
  ridotto niente dissolvenza, come il prototipo.
- **Tabelle, Base e diagramma:** 20 animazioni uguali, 2 diverse col
  motivo. Riempimento col trascinamento e col doppio clic come il
  prototipo; il «+» non è più tagliato a 700 px; ogni stile dei diagrammi
  ha i tre colori del prototipo.
- **Menu col tasto destro** su commento, persona, scadenza, valore dal
  foglio, schede PDF e documento, coi comandi che l'app ha già.
- **Formule ed Esporta PDF:** la formula entra dall'angolo, foglio e pagina
  dell'Esporta, lampo della sezione; il menu «⋯» della nota ha le voci del
  prototipo, tranne Cronologia (l'app non ha versioni).

## Giro 4: pezzi interi, gesti rimasti, segnalazioni (28–29/11)

Dodici coder. Regola comune: dove il prototipo mostra solo un avviso e
l'app fa la cosa vera, resta l'app («tenuto», col motivo nella pagina dei
gesti).

| Area | Corretto | Tenuto, col motivo |
|---|---|---|
| Pezzi della Live | casella dei compiti, persona, scadenza lontana, scheda di una nota con copertina, corpo del ripiegabile | 9 eccezioni (la casella vive dentro la riga di CodeMirror, la persona non va a capo per non spostare il cursore) |
| Foglio nella nota | intestazione, numero, totale, formula ed errore con lo stile del prototipo | intestazione e totale solo da una tabella del file, mai indovinati |
| Tabelle | inserisci sotto, barra con Riga, Ordina e In foglio, Esc e Invio, clic fuori, anteprima del riempimento, fantasma della cella tolta | «Incolla» vero (il prototipo dà un avviso) |
| Base | linguette Calendario e Linea del tempo, «Ordina per», lo Stato come pastiglia che scrive nel file, la bacheca cambia corsia | Schede come quinta vista, «Raggruppa» in fondo a Ordina |
| Proprietà | menu e editor come la cornice, 9 gesti (4 scrivono nel frontmatter, con test) | il tipo «Persone» è entrato nel nucleo dopo questa misura ([I tipi delle proprietà](../reference/property-types.md#persone)) |
| Blocchi | Alt+«+», la maniglia non sceglie il testo, «Commenta», niente bolla con Esc, un clic fuori toglie la scelta | «Mostra come ▸» sulle schede |
| «/» e scrittura | 10 righe uguali, «Formula», «/data» scrive «@», «Scheda» | il «$» in riga è un'impostazione, spenta di serie |
| Lanciatore | «Testo» in testa, «Rinomina» e «Sposta in…» separati, «Niente con «x».», «Nuova nota» chiede il tipo | il tasto di Rinomina resta Ctrl+Maiusc+R |
| Formule | F1, F14, F23, il tasto destro con le voci del prototipo | F10, F13, F47: l'app fa la cosa vera |
| Testata, commenti | pannello dell'icona, 27 gesti | 15 figure (formato scritto su disco) |
| Avvisi e sbirciata | pezzi di codice negli avvisi (mai HTML), icona della sbirciata a 40 px | il codice eredita il colore dell'etichetta |
| Segnalazioni | UX-612, IMP-720 | UX-611, UX-710, UX-2805, UX-4802 |

## Giro 5: la chiusura (29/11)

- **La Base a 700 px:** le figure della barra erano di 16 px, quelle del
  prototipo di 14 (`ic(…, "i s")`). Con 2 px in più per linguetta e
  strumento, le viste non scelte finivano in «Altre N viste». Ora sono di
  14 px, e due pezzi nuovi della mappa le misurano.
- **Il fantasma della cella tolta** ha il suo test unitario, col moto
  pieno e col moto ridotto: il banco delle animazioni non sa leggere un
  elemento che se ne va alla fine del moto.
- **I 13 pezzi della testata e delle proprietà** che aspettavano il loro
  lavoro si leggono di nuovo: sono verdi.
- **Le foto affiancate** (prototipo a sinistra, app a destra, 18 viste,
  49 foto nelle due luci, a 1280 e 700 px e nel foglio di 400) hanno
  mostrato due differenze che la mappa non misurava:
  - nel menu della maniglia la spiegazione piccola («lo stesso blocco in
    più note») stava accanto al nome e allargava il menu di circa 120 px;
    nel prototipo sta sotto il nome (`.m-i .lb` è una griglia). Ora sta
    sotto (`ui/menu-note.ts`: nome e spiegazione in una griglia, come
    `.lb`), e due pezzi nuovi misurano l'altezza della riga e la larghezza
    del menu. Il menu «⋯» del riquadro, più stretto, ora entra a destra del
    pulsante e cresce dall'angolo in alto a sinistra come il prototipo:
    l'eccezione della sua entrata non serve più;
  - la prima voce del «/», del menu dei livelli e del lanciatore si
    chiamava «Testo normale»; il prototipo la chiama «Testo» ovunque. Il
    nome viene dal comando `markdown.paragraph` del nucleo, cambiato lì.
- **La prova A/B nell'app vera** (WebKitGTK sullo schermo vero, app sui
  core P, `main` e il ramo alternati, 5 giri ciascuno, carico fra 1,7 e
  2,4): nessun gesto peggiora in 4 giri su 5.

  | Gesto (p95) | `main` | Ramo |
  |---|---|---|
  | Tasto → disegno | 13 ms | 13 ms |
  | Cambio di nota | 64 ms | 63 ms |
  | Fotogrammi nello scorrimento | 19 ms | 19 ms |
  | Apertura | 131 ms | 128 ms |

  Le mediane dei 5 giri. I fotogrammi a 19 ms sono il tetto noto di
  WebKitGTK con la scheda NVIDIA, uguale per tutti e due.
- **La costruzione** si fermava: il modulo nuovo dell'entrata dei pannelli
  (`kit/pop-enter.ts`) dava il nome a un pezzo condiviso che la regola dei
  pezzi della resa non conosceva. Il nome sta ora fra quelli attesi
  (`vite.config.ts`).
- **La CI completa** ha trovato difetti che i controlli locali non
  avevano visto, perché non lanciavano accessibilità e foto:
  - il sorgente di un diagramma scorreva di lato riga per riga, per
    imitare `.dg-src`. Per Chromium ogni riga lunga era una fermata del Tab,
    e il Tab non usciva più dall'editor; per axe una zona che scorre senza
    un fuoco suo. Ora il sorgente va a capo come ogni blocco di codice
    (un'eccezione della mappa dice perché), e «A capo» spento lo fa
    scorrere con le righe fuori dal giro del Tab (`tabindex="-1"`);
  - nella tabella colorata dal file, il velo d'accento dell'intestazione
    andava sotto un testo rosso portato sulla carta (3,65:1). Sotto un
    colore del file il fondo resta la carta (`grid/paint.ts`,
    `--file-ground-a`); l'eccezione della mappa dice perché;
  - tre scene del banco seguivano l'app di prima: il grafico con margini
    più alti spinge la scheda persa fuori dalla prima schermata, il menu
    «⋯» ha le voci dell'esportazione del prototipo, «/data» apre le
    proposte di «@» e non il pannello.

## Ciò che resta diverso, e perché

- **La Base a 700 px** mostra «Tabella», «Bacheca» e «Altre 3 viste»; il
  prototipo quattro icone. L'app ha cinque viste (anche Schede) e un
  pulsante «Altro» in più, e il suo foglio è largo 640 px dentro la
  cornice contro i 700 del prototipo. Le misure di ogni pezzo sono uguali.
- **Il diagramma** resta un'immagine: nodi, frecce ed etichette non sono
  elementi da leggere (sicurezza).
- **Le uscite** non si misurano col banco delle animazioni: il motore
  dell'app toglie l'elemento nello stesso passo in cui finisce il moto. Si
  provano con test unitari.
- **Il telefono** non è coperto, né per l'aspetto né per i gesti.
- Le eccezioni una per una: `apps/client/bench/conformita/eccezioni-editor.json`
  e `eccezioni-editor-animazioni.json`, ognuna col suo motivo.

## Rischi

- La foto della Base, di `live-31-pezzi` e di `schede-vive-07-ruoli` vanno
  rifatte sul runner della CI.
- `tabella-cella-tolta` è stata verde in una corsa sola prima del test.
- Le classi dei ruoli su ogni cella del foglio aperto: misurate dopo, il
  costo sta sotto il rumore, circa 0,1 ms per aggiornamento
  ([Il costo dei ruoli delle celle](2026-11-29-foglio-nota-ruoli.md)).
- L'avviso «link copiato» dei blocchi resta testo semplice.
- `esporta.testo.paragrafo` cambia colore un fotogramma dopo in Chromium,
  causa non isolata.
- Il banco della conformità in chiaro è uscito rosso una volta, mentre
  sulla stessa macchina si costruiva l'app; rilanciato da solo è verde. Il
  suo registro era stato sovrascritto, quindi la causa non è vista.
