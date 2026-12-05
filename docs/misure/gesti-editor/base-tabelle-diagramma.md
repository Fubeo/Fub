# I gesti dell'editor: Base, tabelle, fogli e diagramma

Confronto gesto per gesto del prototipo `PLAN-ui/editor.html` con l'app, per l'area Base, tabelle, fogli e diagramma. Si misura il comportamento, non i valori. Non corregge niente: le correzioni le fanno altri task, partendo da questo elenco.

> **Per chi:** chi corregge l'editor e chi decide quali differenze chiudere.
> **Risultato:** dopo le correzioni del 2026-11-29, su 165 gesti 137 sono uguali, 20 sono tenuti come fa l'app (con la ragione nella nota), nessuno è rimandato e 8 non si possono provare sul banco. Nessuno resta diverso o mancante.

**Data:** 2026-11-21.
**Prototipo:** `PLAN-ui/editor.html` sul ramo `piano/editor-completo`, ultimo commit del file `fe8548e36` (ramo a `c8b643653`).
**App:** ramo `misure/gesti-4` a `80e7c92eb` (base `integra/editor-3`).

## Ripasso del 2026-11-28

- **App:** ramo `misure/gesti-ripasso`, che parte da `ebd0e4be2` (`integra/editor-cornice-1`). Il ripasso non cambia il codice dell'app.
- **Prototipo:** `PLAN-ui/editor.html` al commit `9a4cf1e94`. Lo script è quello del 21/11 con una riga in più prima: i numeri delle righe da 1849 in su crescono di uno.
- **Misura ridotta, decisa dall'utente.** Le sonde rifanno solo le righe diverse, mancanti o non provate il 21/11, e quelle che possono far perdere testo o lasciare bloccati. Le righe uguali il 21/11 non sono rifatte e restano uguali. Le righe che dicono «dal codice» sono decise leggendo il codice dell'app, senza la sonda.
- **Prova:** le voci stanno in `apps/client/bench/gesti/voci-base-tabelle-diagramma.mjs`. Partono dalla scena della Base, da una nota con una tabella e un diagramma, dalla nota delle schede vive (PDF e foglio) e da una nota con un documento Word e una lavagna. Il comando è `node bench/gesti/sonda.mjs --pagina=base-tabelle-diagramma` dalla cartella `apps/client`.
- **Il foglio nella scheda.** Le celle del DOM hanno ancora dimensione zero, perché la griglia si disegna. La sonda punta la griglia in frazioni della sua misura e, dopo l'attivazione, usa la tastiera: così le righe 93–113 hanno ora un esito.
- **Conti:** 105 uguali, 44 diversi, 8 mancano nell'app, 8 non provabili sul banco. Il 21/11 erano 67, 29, 11 e 28, più 30 non provati.
- **Correzioni del 2026-11-28** (ramo `fix/editor-gesti-gravi`): il clic sul disegno sceglie il blocco del diagramma e le battute non scrivono su un blocco scelto (164, 165); il valore scritto nel foglio della scheda resta, perché il finto del banco ora tiene le celle (103, 107). Dopo: 109 uguali e 40 diversi.
- **Correzioni del 2026-11-28, maniglia di riempimento** (ramo `fix/editor-anim-tabelle`): la maniglia tirata riempie e il doppio clic riempie fino all'ultima riga (79, 80). Dopo: 111 uguali, 39 diversi, 7 mancano.
- **Correzioni del 2026-11-28, Base** (ramo `fix/editor-base-gesti`): la Base del banco ha Calendario e Linea del tempo (2, 3); Ordina apre il menu delle colonne e un criterio sostituisce l'altro (10, 11); lo Stato nella tabella è la pastiglia che apre il menu delle opzioni, e la scelta si scrive nel file (22, 23); la scheda della bacheca cambia corsia anche nel banco (25). Le righe 21, 24, 27 e 30 restano come fa l'app, che fa la cosa vera dove il prototipo dà solo un avviso. Dopo: 118 uguali, 30 diversi, 5 mancano, 4 tenuti.
- **Correzioni del 2026-11-28, gesti della tabella** (ramo `fix/editor-tabelle-gesti`): Ctrl+Maiusc+= inserisce sotto (59), la barra ha Riga, Ordina e In foglio (85–87), la prima copia avvisa (66, 76), il clic fuori torna alla cella attiva (90), Esc e Invio scelgono il blocco senza aggiungere righe (92); l'Incolla vero resta, per scelta (68, «tenuto»). Dopo, con le correzioni della Base: 125 uguali, 23 diversi, 4 mancano, 5 tenuti.
- **Correzioni del 2026-11-29** (task AP): il menu della tabella ha «Scrivi qui la somma» (73); la barra di formato ha il gruppo «Diagramma» con Stile, Sorgente e Ingrandisci (154–156); Esc su più celle del foglio torna alla cella attiva (109). Ricontrollate dal codice, uguali: il doppio clic sulla cella del foglio (102), le pagine del PDF con ‹ › e coi tasti (118–121), Esc nel documento (129). Le altre 15 righe diverse restano come fa l'app, con la ragione nella nota; Tab nel sorgente del diagramma (151) è rimandato a `scrittura.md`. Dopo: 136 uguali, 20 tenuti, 1 rimandato.
- **Correzioni del 2026-11-29** (ramo delle righe rimaste): Tab nel sorgente del diagramma, e in ogni blocco di codice, mette al cursore il rientro scelto, di serie due spazi come nel prototipo (151). Dopo: 137 uguali, 20 tenuti, 0 rimandati.
- **Cambiati dal 21/11:** 59 esiti.
  - Le 30 righe non provate hanno ora un esito. Il pieno schermo del diagramma (159–163) si apre da «Ingrandisci»; rotella, trascinamento, sfondo e × sono decisi dal codice.
  - Il foglio nella scheda (93–113, 116): 15 uguali e 8 diversi. Il valore scritto in una cella e Invio non restano nel banco (righe 103 e 107): da verificare nell'app vera.
  - Ora uguali: il clic sulla scheda PDF la attiva (117), Esc sceglie il blocco della scheda (125), il taglia, l'ordina e l'allinea del menu della tabella (67, 71, 72), Elimina la riga (75).
  - Ora diversi: la barra di formato ha il menu «Operazioni sulla tabella» al posto dei pulsanti Riga e Ordina (85, 86); il blocco del diagramma non si sceglie con le frecce né col clic, che mette il cursore nel sorgente, e lo Spazio su un paragrafo scelto ne sostituisce il testo (164, 165). Con il blocco scelto da Esc, Invio e Spazio fanno come il prototipo.

## Come si è misurato

- Prototipo: aperto da file, finestra 1680×1000, luce giorno, moto ridotto. Ogni gesto parte dal passo del tour che porta lo stato giusto (per esempio «La tabella, coi gesti del foglio»). Prima e dopo il gesto si legge: il fuoco, i pannelli aperti, l'avviso, la cella attiva, il testo della griglia, le schede, il diagramma.
- App: banco, porta 1693, scene `base-barra`, `live-14-tabella-attiva`, `schede-vive-01-riposo`, `schede-vive-02-attiva`, `diagramma-01-riposo`. Stessa lettura prima e dopo.
- Il riferimento è il codice del prototipo: la colonna «riga dello script» dà il punto del gestore. L'esito viene dalla differenza misurata e dal codice.
- La sonda era un file temporaneo del banco, fuori dal repository, e si cancella a fine lavoro.

## Limiti

- I dati sono diversi: il prototipo ha un preventivo, il banco una tabella di prova. Per questo si confronta il comportamento, non i valori né i numeri formattati.
- Gli appunti del sistema non si leggono sul banco: Copia, Incolla e «Copia come immagine» non si possono verificare fino in fondo. L'host del banco è finto e non ha tutti i comandi (Trasforma in foglio).
- Nella scena del foglio dell'app le celle hanno dimensione zero (sonda X-6): il 21/11 i gesti del foglio, lato app, non si sono misurati. Al ripasso si puntano in frazioni della griglia.
- Il sorgente di un diagramma nell'app è il testo della nota: non c'è un riquadro da misurare come nel prototipo.
- Il 21/11 il menu del tasto destro del diagramma nel prototipo non si apriva con la sonda. Al ripasso quei gesti sono decisi dal codice del prototipo.

## Tabella

| n | gesto | elemento (prototipo → app) | prototipo (riga dello script) | app | esito | note |
|---|---|---|---|---|---|---|
| 1 | Clic sulla vista Bacheca | `.bview` «Bacheca» → `.base-tab` «Bacheca» | 4370 | passa alla Bacheca | uguale | [B-01]. Dal codice: uguale il 21/11, non rifatto |
| 2 | Clic sulla vista Calendario | `.bview` «Calendario» → `.base-tab` «Calendario» | 4370 | passa al calendario | uguale | [B-02] Corretto il 2026-11-28 (`fix/editor-base-gesti`): la Base del banco ha le viste del prototipo, Calendario e Linea del tempo comprese; resta anche Schede, quinta linguetta dell'app |
| 3 | Clic sulla vista Linea del tempo | `.bview` «Linea del tempo» → `.base-tab` «Linea del tempo» | 4370 | passa alla linea del tempo | uguale | [B-03] Corretto come la riga 2 |
| 4 | Torna alla Tabella dalla Bacheca | `.bview` «Tabella» → `.base-tab` «Tabella» | 4370 | torna alla tabella | uguale | [B-04]. Dal codice: uguale il 21/11, non rifatto |
| 5 | Pulsante Filtro | `#b-f` → `.base-tool-filter` | 4371, 3343 | apre il pannello, con il primo campo a fuoco | uguale | [B-05] forma diversa: un pannello con tre campi nel prototipo, campi a righe nell'app. Dal codice: uguale il 21/11, non rifatto |
| 6 | Filtro: cambiare la colonna | `#bf-k` → `select.base-filter-subject` | 3350 | cambia la lista dei valori | uguale | [B-06]. Dal codice: uguale il 21/11, non rifatto |
| 7 | Filtro: Applica | `#bf-ok` → «Applica» | 3351 | aggiunge la condizione, chiude, scrive il file e avvisa; righe da 5 a 1 | uguale | [B-07] nell'app per lo Stato l'operatore predefinito è «è più di», nel prototipo «è». Dal codice: uguale il 21/11, non rifatto |
| 8 | Filtro: Annulla | `#bf-x` → «Annulla» | 3351 | chiude e riporta il fuoco sul pulsante Filtro | uguale | [B-08]. Dal codice: uguale il 21/11, non rifatto |
| 9 | Togliere un filtro (×) | `[data-unf]` → `.base-chip button` | 4372 | toglie la condizione | uguale | [B-09]. Dal codice: uguale il 21/11, non rifatto |
| 10 | Pulsante Ordina | `#b-s` → `.base-tool-sort` | 4374 | apre il menu «Ordina per» con una voce per colonna, ognuna con Crescente e Decrescente | uguale | [B-10] Corretto il 2026-11-28 (`fix/editor-base-gesti`). In fondo al menu l'app ha anche «Raggruppa» e «Ordine dei gruppi», che prima stavano nel pannello |
| 11 | Ordina per Stato, crescente | `#b-s`, voce Stato, Crescente → menu Ordina, voce, Crescente | 4374, 3316 | un solo criterio: sostituisce quello di prima (sonda: «valore ↓» al posto di «consegna ↑») | uguale | [B-11] Corretto il 2026-11-28. Il menu dell'intestazione di colonna (riga 14) aggiunge ancora un criterio, come prima |
| 12 | Togliere l'ordinamento (×) | `[data-unsort]` → ultimo chip | 4373 | toglie il criterio Stato | uguale | [B-12]. Dal codice: uguale il 21/11, non rifatto |
| 13 | Clic sull'intestazione di colonna | `th[data-col]` → `th[data-column]` | 4380 | apre il menu di colonna | uguale | [B-13] le voci sono diverse: il prototipo ha ordina, filtra, nascondi; l'app ha ordina, raggruppa, rinomina, tipo, copia, nascondi. Dal codice: uguale il 21/11, non rifatto |
| 14 | Menu colonna: Ordina decrescente | voce del menu → `button.kit-row` | 4380 | ordina in discesa; aggiunge un criterio | uguale | [B-14] come la riga 11 per i criteri. Dal codice: uguale il 21/11, non rifatto |
| 15 | Pulsante Proprietà | `#b-p` → `.base-tool-columns` | 4375 | apre l'elenco delle colonne con le caselle | uguale | [B-15]. Dal codice: uguale il 21/11, non rifatto |
| 16 | Colonna Valore: mostrare o nascondere | voce «Valore» → casella «valore» | 4375 | l'app mostra Valore di default, il prototipo la nasconde | uguale | [B-16] il gesto è lo stesso, il punto di partenza no. Dal codice: uguale il 21/11, non rifatto |
| 17 | Pulsante Nuova vista | `#b-nv` → `.base-tool-new-view` | 4376 | apre il menu «Nuova vista» | uguale | [B-17]. Dal codice: uguale il 21/11, non rifatto |
| 18 | Pulsante Nuova (nuova opera) | `#b-n` → `.base-new-note` | 4377 | nel banco nessun effetto visibile | non provabile sul banco | [B-18] il prototipo crea «Senza titolo» e avvisa |
| 19 | Riga «Nuova opera» in fondo | `tr.addrow` → `.base-add-row-button` | 4377 | nel banco nessun effetto visibile | non provabile sul banco | [B-19] come la riga 18 |
| 20 | Nuova da un modello | `#b-nt` → `.base-new-template` | 4378 | apre il menu «Nuova da un modello» | uguale | [B-20]. Dal codice: uguale il 21/11, non rifatto |
| 21 | Lente «Cerca nella vista» | `button[aria-label]` → `.base-tool-search` | 3341 | apre un campo di ricerca | tenuto: l'app fa la cosa vera | [B-21] il prototipo mostra solo un avviso che promette un filtro; l'app cerca davvero nelle righe della vista |
| 22 | Clic sullo stato di una riga | `[data-cyc]` → `.base-cell-opt` | 4379 | apre il menu delle opzioni, con la spunta su quella di adesso | uguale | [B-22] Corretto il 2026-11-28 (`fix/editor-base-gesti`): la cella di uno Stato dichiarato è la pastiglia dell'opzione. Nel menu ogni voce ha il pallino del colore e il nome, non la pastiglia intera: il menu dell'app non disegna HTML |
| 23 | Scegliere lo stato «Da chiedere» | voce del menu → voce del menu | 4379 | scrive il valore nel file, la pastiglia cambia e avvisa «Scritto in «…»: stato: …» | uguale | [B-23] Corretto il 2026-11-28. La causa: il finto host del banco non serviva `note.property.set`, quindi la scrittura falliva e la cella tornava al valore letto. I test Vitest provano il valore scritto nel file |
| 24 | Clic su «Apri» di una riga | `.open-r` → titolo della riga | 4381 | apre la nota in una scheda nuova | tenuto: l'app fa la cosa vera | [B-24] il prototipo avvisa «Sbircia» e non apre; l'app apre davvero la nota della riga |
| 25 | Trascinare una scheda in un'altra corsia | `.bcard` → `.base-kanban-card` | 3354, 3357 | la scheda cambia corsia (sonda: «Annunciazione» passa da Arrivata a Prenotata, corsie 3, 3, 2), lo stato si scrive nel file e avvisa «…, con la revisione letta.» | uguale | [B-25] Corretto il 2026-11-28: era un limite del banco (lo stesso finto host della riga 23). Test Vitest per il cambio di corsia |
| 26 | Trascinare una consegna su un altro giorno | `.ev` → `.base-cal-event` | 3333, 3357 | non misurabile: la scena del calendario non mostra eventi nel mese del banco | non provabile sul banco | [B-26] La scena del calendario non ha eventi nel mese del banco |
| 27 | Trascinare una barra della linea del tempo | `.tl-b` → `.base-tl-bar` | 3338 | la barra si sposta e avvisa | tenuto: l'app fa la cosa vera | [B-27] nel prototipo le barre sono fisse; l'app sposta le date e le scrive nel file |
| 28 | Clic su «Nel file .base» | `details.byaml` → riepilogo «Nel file» | 3340 | apre il riepilogo | uguale | [B-28]. Dal codice: uguale il 21/11, non rifatto |
| 29 | Esc con il filtro aperto | tasto Esc → pannello | 2561–2579 | chiude e riporta il fuoco sul pulsante Filtro | uguale | [B-29]. Dal codice: uguale il 21/11, non rifatto |
| 30 | Clic sul titolo di una riga | `td.t` → titolo della riga | 3327 | apre la nota | tenuto: l'app fa la cosa vera | [B-30] il prototipo non fa nulla sul titolo; l'app apre la nota della riga |
| 31 | Clic su una cella | `td[data-r][data-c]` → `.tb-cell` | 3639–3643 | cella attiva e barra aggiornate | uguale | [T-01]. Dal codice: uguale il 21/11, non rifatto |
| 32 | Trascinare su più celle | trascinamento → idem | 3639–3651 | selezione con Somma, Media, Conteggio | uguale | [T-02] formato dei numeri diverso. Dal codice: uguale il 21/11, non rifatto |
| 33 | Maiusc+clic su un'altra cella | `td` → `.tb-cell` | 3642 | estende la selezione | uguale | [T-03]. Dal codice: uguale il 21/11, non rifatto |
| 34 | Freccia giù | tasto → tasto | 3678–3679 | cella sotto | uguale | [T-04]. Dal codice: uguale il 21/11, non rifatto |
| 35 | Freccia destra | tasto → tasto | 3678 | cella a destra | uguale | [T-05]. Dal codice: uguale il 21/11, non rifatto |
| 36 | Maiusc+freccia giù | tasto → tasto | 3679 | estende la selezione | uguale | [T-06]. Dal codice: uguale il 21/11, non rifatto |
| 37 | Ctrl+freccia giù | tasto → tasto | 3679, 3590 | salta al bordo dei dati | uguale | [T-07] per questi dati l'app va all'ultima riga. Dal codice: uguale il 21/11, non rifatto |
| 38 | Alt+freccia giù | tasto → tasto | 3676 | sposta la riga | uguale | [T-08]. Dal codice: uguale il 21/11, non rifatto |
| 39 | Fine | tasto → tasto | 3681 | ultima colonna della riga | uguale | [T-09]. Dal codice: uguale il 21/11, non rifatto |
| 40 | Ctrl+Fine | tasto → tasto | 3681 | ultima cella | uguale | [T-10]. Dal codice: uguale il 21/11, non rifatto |
| 41 | Invio sulla cella | tasto → tasto | 3682, 3603 | apre la modifica con il valore | uguale | [T-11]. Dal codice: uguale il 21/11, non rifatto |
| 42 | F2 | tasto → tasto | 3682 | apre la modifica | uguale | [T-12]. Dal codice: uguale il 21/11, non rifatto |
| 43 | Doppio clic su una cella | `dblclick` → idem | 3652 | apre la modifica | uguale | [T-13]. Dal codice: uguale il 21/11, non rifatto |
| 44 | Scrivere una lettera | tasto → tasto | 3699 | apre la modifica con la lettera | uguale | [T-14]. Dal codice: uguale il 21/11, non rifatto |
| 45 | Scrivere «Tr» in una colonna con valori | digitare → idem | 3595–3597 | propone il completamento | uguale | [T-15] il prototipo completa «Trasporti Bassi», l'app propone «Belém». Dal codice: uguale il 21/11, non rifatto |
| 46 | «Tr» e Invio: accetta il completamento | digitare e Invio | 3599–3602 | accetta e scende | uguale | [T-16]. Dal codice: uguale il 21/11, non rifatto |
| 47 | In modifica: Tab | tasto → tasto | 3603–3604 | scrive e va a destra | uguale | [T-17]. Dal codice: uguale il 21/11, non rifatto |
| 48 | In modifica: Maiusc+Tab | tasto → tasto | 3604 | scrive e va a sinistra | uguale | [T-18]. Dal codice: uguale il 21/11, non rifatto |
| 49 | In modifica: Esc | tasto → tasto | 3605 | annulla la scrittura | uguale | [T-19]. Dal codice: uguale il 21/11, non rifatto |
| 50 | Tab fuori dalla modifica | tasto → tasto | 3683–3685 | va a destra | uguale | [T-20]. Dal codice: uguale il 21/11, non rifatto |
| 51 | Canc sulla cella | tasto → tasto | 3687 | svuota la selezione | uguale | [T-21]. Dal codice: uguale il 21/11, non rifatto |
| 52 | Ctrl+A | tasto → tasto | 3688 | seleziona tutta la tabella | uguale | [T-22]. Dal codice: uguale il 21/11, non rifatto |
| 53 | Scrivere, Invio, poi Ctrl+Z | tasti | 3689, 3544 | annulla la scrittura | uguale | [T-23]. Dal codice: uguale il 21/11, non rifatto |
| 54 | Ctrl+Y | tasti | 3690 | ripete la scrittura | uguale | [T-24]. Dal codice: uguale il 21/11, non rifatto |
| 55 | Ctrl+D (riempi in giù) | tasti | 3691, 3622 | copia la cella di sopra | uguale | [T-25]. Dal codice: uguale il 21/11, non rifatto |
| 56 | Ctrl+R (riempi a destra) | tasti | 3692, 3623 | copia la cella a sinistra | uguale | [T-26]. Dal codice: uguale il 21/11, non rifatto |
| 57 | Ctrl+; (data corrente) | tasto → tasto | 3693 | scrive la data corrente | uguale | [T-27] il prototipo ha un orologio fisso. Dal codice: uguale il 21/11, non rifatto |
| 58 | Alt+= (somma delle celle sopra) | tasto → tasto | 3694, 3624 | scrive la somma come valore | uguale | [T-28]. Dal codice: uguale il 21/11, non rifatto |
| 59 | Ctrl+Maiusc+= (inserisce una riga) | tasto → tasto | 3695, 3610 | riga sotto la riga attiva; sulle colonne intere, colonna a destra | uguale | [T-29] Corretto il 28/11 (`structureEdit`): come il prototipo e «Riga sotto» del menu. Con più righe scelte l'app ne inserisce altrettante |
| 60 | Ctrl+- (elimina la riga) | tasto → tasto | 3696, 3612 | elimina la riga | uguale | [T-30]. Dal codice: uguale il 21/11, non rifatto |
| 61 | Maiusc+Spazio (seleziona la riga) | tasto → tasto | 3686 | seleziona la riga | uguale | [T-31]. Dal codice: uguale il 21/11, non rifatto |
| 62 | Ctrl+Spazio (seleziona la colonna) | tasto → tasto | 3686 | seleziona la colonna | uguale | [T-32]. Dal codice: uguale il 21/11, non rifatto |
| 63 | Esc con più celle selezionate | tasti | 3698 | torna a una cella | uguale | [T-33] il passo intermedio non si legge dal confronto prima e dopo. Dal codice: uguale il 21/11, non rifatto |
| 64 | Maiusc+F10 (menu della tabella) | tasto → tasto | 3697 | apre il menu | uguale | [T-34]. Dal codice: uguale il 21/11, non rifatto |
| 65 | Tasto destro su una cella | `contextmenu` → idem | 3653, 3626 | apre il menu e sposta la selezione | uguale | [T-35]. Dal codice: uguale il 21/11, non rifatto |
| 66 | Menu: Copia | voce del menu → `button.kit-row` | 3629 | copia «Latte» e, la prima volta nella sessione, avvisa dove si incolla | uguale | [T-36] Corretto il 28/11 (`tellCopyOnce` in `tabella/clipboard.ts`): l'avviso dice quante celle e dove si incollano, una volta sola |
| 67 | Menu: Taglia | voce del menu → `button.kit-row` | 3629 | taglia e avvisa «Celle tagliate: incollale…»; il testo resta fino all'incolla | uguale | [T-37] Come il taglia del prototipo |
| 68 | Menu: Incolla | voce del menu → `button.kit-row` | 3629 | incolla davvero il testo degli appunti («Uova») | tenuto | [T-38] Il prototipo dà solo un avviso. L'app tiene l'incolla vero, deciso il 28/11: una voce che incolla è ciò che la persona si aspetta |
| 69 | Menu: Inserisci, Riga sotto | voci del menu | 3630 | riga sotto la riga scelta | uguale | [T-39]. Dal codice: uguale il 21/11, non rifatto |
| 70 | Menu: Sposta, Riga giù | voci del menu | 3631 | sposta la riga giù | uguale | [T-40] nel banco dalla riga 1: «Riga in giù» non c'è sull'ultima riga. Dal codice: uguale il 21/11, non rifatto |
| 71 | Menu: Ordina, Dalla A alla Z | voci del menu | 3632 | ordina la colonna: Burro, Latte, Pane | uguale | [T-41] |
| 72 | Menu: Allinea, A destra | voci del menu | 3633 | allinea a destra (`----:`) | uguale | [T-42] |
| 73 | Menu: Scrivi qui la somma | voce del menu | 3634 | nel menu non c'è | uguale | [T-43] la somma si fa con Alt+= (riga 58); il menu dell'app ha «Grafico da questa tabella». Corretto il 29/11: il menu della griglia ha «Scrivi qui la somma» (Alt+=), primo del gruppo del grafico, e scrive nel file la somma delle celle sopra. Test in `table-cell-session.dom.test.ts`, col testo scritto byte per byte |
| 74 | Menu: Trasforma in foglio | voce del menu → `button.kit-row` | 3634, 3625 | prova a crearlo: «host fake: il comando non c'è» | non provabile sul banco | [T-44] il banco finge l'host |
| 75 | Menu: Elimina la riga | voce del menu | 3635 | elimina la riga; la cella attiva resta nella stessa posizione | uguale | [T-45] Il 21/11 diverso: ora la cella attiva è quella sotto, come nel prototipo |
| 76 | Ctrl+C (copia) | tasti | 3662–3663 | copia e avvisa la prima volta | uguale | [T-46] Corretto il 28/11: lo stesso avviso della riga 66, anche nelle celle scelte dell'editor ricco |
| 77 | Ctrl+X (taglia) | tasti | 3663 | taglia e avvisa | uguale | [T-47] il segno tratteggiato non è nel confronto. Dal codice: uguale il 21/11, non rifatto |
| 78 | Incollare testo a tabulazioni | evento incolla simulato (non Ctrl+V) | 3664–3671 | incolla il blocco nelle celle | uguale | [T-48]. Dal codice: uguale il 21/11, non rifatto |
| 79 | Trascinare la maniglia per riempire | `.tg-fill` → `.tb-fill` | 3640, 3647–3651 | riempie in giù (corretto il 2026-11-28: la griglia non taglia più la maniglia, che stava sotto la barra «Aggiungi una colonna») | uguale | [T-49] |
| 80 | Doppio clic sulla maniglia | `.tg-fill` → `.tb-fill` | 3652 | riempie fino all'ultima riga, anche sopra le celle piene (corretto il 2026-11-28) | uguale | [T-50] |
| 81 | Clic sulla lettera di colonna | `.gr-let span` → `.tb-letter` | 3654–3656 | seleziona la colonna | uguale | [T-51]. Dal codice: uguale il 21/11, non rifatto |
| 82 | Clic sul numero di riga | `.gr-num span` → `.tb-rowhead` | 3654–3657 | seleziona la riga | uguale | [T-52]. Dal codice: uguale il 21/11, non rifatto |
| 83 | Pulsante + per una riga | `.tg-add.row` → «Aggiungi una riga» | 3658 | aggiunge una riga in fondo | uguale | [T-53]. Dal codice: uguale il 21/11, non rifatto |
| 84 | Pulsante + per una colonna | `.tg-add.col` → «Aggiungi una colonna» | 3658 | aggiunge una colonna in fondo | uguale | [T-54]. Dal codice: uguale il 21/11, non rifatto |
| 85 | Barra di formato: Riga | `#tb-row` → pulsante «Riga» del gruppo Tabella | 3723, 1564 | aggiunge una riga sotto la riga attiva | tenuto | [T-55] Corretto il 28/11: c'è il pulsante. Il prototipo aggiunge in fondo; l'app tiene «Riga sotto» (`markdown.table.row.after`), perché in fondo aggiunge già il «+» sotto la tabella e il contratto non ha un'azione «riga in fondo». Le altre operazioni restano nel menu «Operazioni sulla tabella» e in quello della griglia. Tenuto il 29/11: «Riga sotto» è più utile di «in fondo», che il «+» sotto la tabella fa già, e il contratto non ha un'azione «riga in fondo» |
| 86 | Barra di formato: Ordina | `#tb-sort` → pulsante «Ordina» del gruppo Tabella | 3723 | ordina crescente sulla colonna attiva | uguale | [T-56] Corretto il 28/11 (`block-groups.ts`): pulsante diretto, come `GT.sortBy(1)`; il decrescente resta nei menu |
| 87 | Barra di formato: In foglio | `#tb-xlsx` → pulsante «In foglio» del gruppo Tabella | 3723, 3625 | trasforma la tabella in foglio | uguale | [T-57] Corretto il 28/11: pulsante con l'icona `i-base`; la superficie ora dichiara l'azione `markdown.table.sheet`. Nel banco l'ospite finto non ha il comando, e lo dice |
| 88 | Scrivere una formula «=1+1» | digitare e Invio | 3601 | scrive il testo e avvisa che resta testo | uguale | [T-58] l'azione «In foglio» del messaggio non è nel confronto. Dal codice: uguale il 21/11, non rifatto |
| 89 | Più numeri selezionati: la banda | trascinamento | 3584, 3707 | Somma, Media, Conteggio | uguale | [T-59]. Dal codice: uguale il 21/11, non rifatto |
| 90 | Clic fuori dalla tabella | `focusout` → `onBlur` | 3702, 3722 | la selezione torna alla cella attiva, il taglio si toglie; il fuoco va alla pagina | uguale | [T-60] Corretto il 28/11 (`TableFrame.#blurred`): come `GT.clear()`. Verso il menu, la barra di formato o un dialogo la selezione resta, perché il gesto torna alla tabella |
| 91 | Freccia su due volte | tasto → tasto | 3678 | esce al testo sopra | uguale | [T-61]. Dal codice: uguale il 21/11, non rifatto |
| 92 | Esc sulla tabella, poi Invio | tasto Esc → blocco | 3698, 4418 | Esc sceglie la tabella come blocco, Invio rientra nella griglia; il testo non cambia | uguale | [T-62] Corretto il 28/11 (`table-widget.ts`): senza i Blocchi accesi Esc torna al testo dopo la tabella, come prima. Test in `table-cell-session.dom.test.ts` |
| 93 | Clic su una cella del foglio | `#sh-grid td` → `.grid-cell` | 3498–3499 | sceglie la cella (1,1 «800») | uguale | [F-01] La barra di formato non è accesa in questa scena; la cella si punta in frazioni della griglia, le celle del DOM hanno dimensione zero |
| 94 | Trascinare sulle celle del foglio | trascinamento → idem | 3498–3499 | sceglie un intervallo (10 celle) | uguale | [F-02] |
| 95 | Maiusc+clic nel foglio | `td` → `.grid-cell` | 3498 | estende la selezione (8 celle) | uguale | [F-03] |
| 96 | Freccia giù nel foglio | tasto | 3505–3508 | cella sotto | uguale | [F-04] |
| 97 | Freccia destra nel foglio | tasto | 3505–3508 | cella a destra | uguale | [F-05] |
| 98 | Maiusc+freccia giù nel foglio | tasto | 3507 | estende la selezione (2 celle) | uguale | [F-06] |
| 99 | Ctrl+freccia giù nel foglio | tasto | 3505–3508 | salta al bordo dei dati (3,0 «Totale») | tenuto | [F-07] Nel prototipo nessun effetto: il ramo Ctrl non c'è; l'app fa come un foglio di calcolo. Tenuto il 29/11: nel prototipo il ramo Ctrl manca, non è una scelta; l'app salta al bordo dei dati come ogni foglio di calcolo |
| 100 | Invio nel foglio (modifica) | tasto | 3509 | apre la modifica con il valore | uguale | [F-08] |
| 101 | F2 nel foglio (modifica) | tasto | 3509 | apre la modifica con il valore | uguale | [F-09] |
| 102 | Doppio clic nel foglio | `dblclick` | 3501 | sceglie 5 celle, non apre la modifica | uguale | [F-10] Dal codice, il 29/11: il doppio clic sulla cella della scheda apre la modifica (`editors/grid/engine.ts`; `editCellIn` in `compact.ts` apre la cella proprio così, test in `compact.test.ts`). Le 5 celle scelte erano il banco, dove le celle del DOM hanno misura zero (riga 93) |
| 103 | Scrivere 1000 e Invio nel foglio | digitare e Invio | 3492–3496, 3726 | la battuta apre la cella e Invio scende; il valore resta 1000, anche tornando sulla cella con F2 e uscendo dalla scheda | uguale | [F-11] Era il banco: il finto rispondeva con un commit registrato e riapriva la cartella della fixture. Ora tiene le celle scritte (`bench/fake-ipc-celle.test.ts`; sonde `103-rilettura`, `103-uscita`). L'app manda la patch giusta: `canvas-edit.e2e.test.ts` (T42), stessa scheda della nota |
| 104 | Tab nel foglio | tasto | 3510 | cella a destra | uguale | [F-12] |
| 105 | Maiusc+Tab nel foglio | tasto | 3510 | esce dalla griglia: nessuna cella scelta | tenuto | [F-13] Il prototipo va a destra e ignora Maiusc: probabile difetto del prototipo. Tenuto il 29/11: il prototipo ignora Maiusc (difetto); l'app torna indietro e oltre la prima cella lascia andare il fuoco |
| 106 | Esc in modifica nel foglio | tasto | 3495 | chiude la modifica; resta la cella | uguale | [F-14] |
| 107 | Canc nel foglio | tasto | 3511 | sull'intestazione nessun effetto, come il prototipo; sulla cella dei dati Canc la svuota, e F2 trova il campo vuoto | uguale | [F-15] Era il banco, come la riga 103 (`bench/fake-ipc-celle.test.ts`; sonda `107-rilettura`) |
| 108 | Ctrl+A nel foglio | tasto | 3512 | sceglie tutto (44 celle) | uguale | [F-16] |
| 109 | Maiusc+giù, poi Esc nel foglio | tasti | 3513 | esce dal foglio e sceglie il blocco | uguale | [F-17] Il prototipo torna a una cella. Corretto il 29/11 (`editors/grid/compact.ts`): con più celle scelte Esc torna alla cella attiva e la scheda resta attiva; l'Esc dopo la lascia e sceglie il blocco (riga 110). Test in `compact.test.ts` |
| 110 | Esc senza selezione nel foglio | tasto | 3513, 3725 | esce dal foglio e sceglie il blocco | uguale | [F-18] |
| 111 | Clic fuori dal foglio | `onBlur` | 3724 | scheda a riposo, cursore nel testo | uguale | [F-19] |
| 112 | Più numeri nel foglio: la banda | trascinamento | 3707 | non provabile | non provabile sul banco | [F-20] |
| 113 | Esc, poi Invio, sul blocco del foglio | tasti | 4418 | riattiva il foglio sulla cella A1 | uguale | [F-21] |
| 114 | Clic sulla scheda del foglio a riposo | `.scard-b` → `.live-card` del foglio | 3727 | il fuoco va nella griglia, sulla cella A1 | uguale | [F-22] nel prototipo si sceglie A2. Dal codice: uguale il 21/11, non rifatto |
| 115 | Maniglia del foglio | nessuna maniglia nel prototipo → segno di maniglia nell'app | 3469 | il segno di maniglia c'è nel DOM | tenuto | [F-23] il prototipo non ha la maniglia; non misurato nel banco. Tenuto il 29/11: c'è solo nell'app e non dà fastidio; riempie come nel foglio intero |
| 116 | Tasto destro sul foglio | `#sh-grid` → `.grid-cell` | 3469 | apre il menu del collegamento: Sbircia, Apri, Apri a lato, Copia il link | tenuto | [F-24] Il prototipo apre il menu della griglia. Tenuto il 29/11: nella scheda il foglio scrive solo valori (righe, colonne e formati restano dell'editor intero), quindi un menu della griglia avrebbe soltanto Copia, che c'è con Ctrl+C; il menu del collegamento è quello di ogni scheda |
| 117 | Clic sulla scheda PDF a riposo | `.scard[data-kind=pdf]` → `.live-card[data-card-kind=pdf]` | 3791 | la scheda diventa attiva (Estrai, Apri, A tutta pagina) | uguale | [S-01] Il 21/11 diverso |
| 118 | «›» pagina successiva | `#pdf-next` → nessun comando a riposo | 3778, 3763 | a riposo non c'è il comando di pagina | uguale | [S-02] nel prototipo la pagina passa da 2 a 3. Dal codice, il 29/11: la scheda viva con più pagine ha ‹ › ai lati, e una scheda vicina al centro della vista è viva anche a riposo (`editors/core/cards/kinds/pdf.ts`, test «le frecce ci sono solo con più pagine, e sfogliano» in `pdf.test.ts`). Il banco non apre pdf.js, e senza motore le frecce restano nascoste |
| 119 | «‹» pagina precedente | `#pdf-prev` → nessun comando a riposo | 3778 | come la riga 118 | uguale | [S-03] nel prototipo la pagina passa da 2 a 1. Dal codice, il 29/11: come la riga 118 |
| 120 | Freccia destra sul PDF attivo | tasto | 3797 | nessun cambio di pagina | uguale | [S-04] le pagine stanno nel visualizzatore. Dal codice, il 29/11: sulla scheda attiva i tasti arrivano alla vista del PDF, che con Freccia destra e sinistra volta pagina (`pdf.ts`, `key`); il banco non apre pdf.js |
| 121 | PageDown sul PDF attivo | tasto | 3797 | nessun cambio di pagina | uguale | [S-05] Dal codice, il 29/11: PagGiù e PagSu voltano pagina, Home e Fine vanno agli estremi (test «PgGiù e PgSu cambiano pagina» in `pdf.test.ts`), e il richiamo dei tasti lo dice. Il banco non apre pdf.js |
| 122 | «Estrai» | `#pdf-ex` → `.live-card-extract` | 3779–3782 | compare solo con un testo selezionato | tenuto | [S-06] il prototipo lo mostra sempre e crea l'estratto. Tenuto il 29/11: l'estratto si fa da un testo scelto; senza testo il prototipo crea un estratto vuoto |
| 123 | «Apri» (linguetta) | `[data-say]` → `.live-card-open` | 3759, 3415 | apre il file nel visualizzatore | tenuto | [S-07] il prototipo avvisa soltanto. Tenuto il 29/11: l'app apre davvero il file, il prototipo avvisa soltanto |
| 124 | «Fine» (chiude la scheda attiva) | `.fine` → `.live-card-done` | 3790 | col puntatore «Fine» non c'è: c'è il richiamo di Esc; «Fine» solo sugli schermi a tocco | tenuto | [S-08] Dal codice (`skin/live-cards.css`, righe 137 e 233). Tenuto il 29/11: col puntatore basta Esc, e il richiamo lo dice; «Fine» serve sugli schermi a tocco, che non hanno Esc |
| 125 | Esc con la scheda attiva | tasto | 3796 | sceglie il blocco della scheda | uguale | [S-09] Il 21/11 tornava al testo |
| 126 | Clic fuori dalla scheda attiva | `mousedown` → idem | 3793 | scheda a riposo, fuoco sul titolo | uguale | [S-10]. Dal codice: uguale il 21/11, non rifatto |
| 127 | Documento: clic sul testo | `#doc-p` → testo del documento | 3773, 3791 | diventa modificabile, con il fuoco nel testo | uguale | [S-11]. Dal codice: uguale il 21/11, non rifatto |
| 128 | Documento: scrivere | `#doc-p` → editor del documento | 3784 | fuoco nel testo; nessun avviso visibile | non provabile sul banco | [S-12] Nella scena con la lavagna il documento Word non si carica (scheda mancante) |
| 129 | Documento: Esc | tasto | 3785, 3796 | esce al testo sopra | uguale | [S-13] il prototipo seleziona il blocco. Dal codice, il 29/11: il documento lascia salire Esc (`editors/rich/engine.ts`, `escapePassesThrough`) e la scheda esce scegliendo il blocco, come le altre (test «Esc da una scheda attiva la lascia scelta» in `live-cards.test.ts`). Il 21/11 il documento non si caricava nella scena (riga 128) |
| 130 | Lavagna: clic sulla scheda | `.scard[data-kind=canvas]` → `.live-card` della lavagna | 3791 | la scheda diventa attiva | uguale | [S-14] |
| 131 | Lavagna: trascinare una scheda | `.cvn` → nodi della lavagna | 3787–3789 | nodo non mappato nel banco | non provabile sul banco | [S-15] La sonda non trova i nodi della lavagna nella scheda; dal codice (`cards/kinds/canvas.ts`) la lavagna attiva sposta le schede |
| 132 | Lavagna: «A tutta pagina» | `[data-say]` → `.live-card-full` | 3761 | allarga la lavagna a tutta pagina; il pulsante diventa «Torna alla nota» | tenuto | [S-16] Il prototipo avvisa soltanto. Tenuto il 29/11: l'app allarga davvero la lavagna e torna alla nota, il prototipo avvisa soltanto |
| 133 | Tasto destro sulla scheda PDF | `contextmenu` → `.live-card` | 4245–4255 | apre un menu con «Link alla nota» | tenuto | [S-17] il prototipo non apre menu sulla scheda a riposo. Tenuto il 29/11: c'è solo nell'app e non dà fastidio; dà «Link alla nota» come le altre schede |
| 134 | Passare il mouse sul diagramma | stile → `.mermaid-diagram` | 3800 | solo il disegno, nessuna barra | uguale | [D-01]. Dal codice: uguale il 21/11, non rifatto |
| 135 | Tasto destro sul disegno | `#dg-view` → `.mermaid-diagram img` | 3906, 3880 | apre il menu: Stile, Vale per, Orientamento, Modifica il sorgente, Ingrandisci… | uguale | [D-02] |
| 136 | Passare su uno stile del menu | `[data-st]` → `.diagram-menu-style` | 3889 | anteprima sul disegno al passaggio | uguale | [D-03] Dal codice (`ui/diagram-menu.ts`, `pointerenter`) |
| 137 | Uscire dagli stili senza sceglierne uno | `mouseleave` → idem | 3890 | torna lo stile di prima; il menu resta aperto | uguale | [D-04] |
| 138 | Stile «Questo» | `[data-sc=this]` e `[data-st]` → idem | 3894, 3896–3899 | scrive «%% stile: aurora» nel diagramma e avvisa | uguale | [D-05] Con «Questo» scelto. Senza uno stile suo l'ambito parte da «Tutti», come nel prototipo (`scope`, riga 3881) |
| 139 | Stile «Tutti» | `[data-sc=all]` e `[data-st]` → idem | 3898 | preferenza e avviso | uguale | [D-06] |
| 140 | Orientamento «Da sinistra» | `[data-dir=LR]` → `.diagram-menu-segment` | 3895 | scrive «flowchart LR» | uguale | [D-07] |
| 141 | Ambito Tutti | `[data-sc=all]` → segmento | 3894 | cambia solo il segmento; il menu resta aperto | uguale | [D-08] |
| 142 | Menu: Modifica il sorgente | `[data-do=edit]` → «Modifica il sorgente» | 3900, 3861 | apre il sorgente in un riquadro | tenuto | [D-09] nell'app il cursore va al testo della nota. Tenuto il 29/11: il sorgente è il testo della nota, così il Markdown resta l'unica verità (Vim, annulla e cerca valgono anche lì) |
| 143 | Menu: Ingrandisci | `[data-do=full]` → «Ingrandisci» | 3900, 3866 | apre il riquadro grande, con lo zoom | uguale | [D-10] |
| 144 | Menu: Copia come immagine | `[data-do=copy]` → «Copia come immagine» | 3900 | avviso «Copiato in tre forme» | non provabile sul banco | [D-11] l'app: «Impossibile copiare il diagramma» (appunti) |
| 145 | Menu: Esporta | `[data-do=svg]` → «Esporta…» | 3900 | apre un sottomenu: Copia come SVG, Salva come SVG…, Salva come PNG… | tenuto | [D-12] Il prototipo avvisa soltanto. Tenuto il 29/11: l'app esporta davvero (SVG copiato o salvato, PNG), il prototipo avvisa soltanto |
| 146 | Esc sul menu | tasto | 3902 | chiude; lo stile torna | uguale | [D-13] |
| 147 | Clic fuori dal menu | `mousedown` | 3902 | chiude; lo stile torna | uguale | [D-14] |
| 148 | Doppio clic sul disegno | `#dg-view` dblclick | 3907, 3861 | apre il sorgente in un riquadro | tenuto | [D-15] nell'app il cursore va al testo della nota. Tenuto il 29/11: come la riga 142 |
| 149 | Scrivere nel sorgente | `#dg-src` input | 3909, 3850 | il sorgente è il testo della nota: si scrive lì; il disegno torna all'uscita | tenuto | [D-16] Il prototipo rifà il disegno dopo una pausa. Tenuto il 29/11: come la riga 142; il disegno si rifà dopo 300 ms di quiete mentre il sorgente è aperto |
| 150 | Sorgente con una riga sbagliata | `#dg-src` → testo della nota | 3857 | nessun messaggio mentre si scrive; «Riga N: …» quando il disegno si rifà (`ui/mermaid.ts`) | tenuto | [D-17] Il prototipo lo dice subito e tiene il disegno di prima. Tenuto il 29/11: nessuna resa per battuta; il disegno buono resta, attenuato, e la riga dell'errore arriva alla resa dopo la pausa |
| 151 | Tab nel sorgente | `#dg-src` keydown | 3910 | mette due spazi al cursore, nel sorgente del diagramma | uguale | [D-18] corretto il 29/11: Tab nel codice mette il rientro scelto nelle impostazioni (di serie due spazi, come il prototipo; con «Tab» il carattere Tab), non più un carattere Tab, e con delle righe scelte le rientra (`blocks.dom.test.ts`; sonda 151) |
| 152 | Esc nel sorgente | `#dg-src` keydown | 3910 | torna al disegno e sceglie il blocco | uguale | [D-19] |
| 153 | «Fatto» | `#dg-done` → «Fatto» nella barra | 3911 | chiude il sorgente e sceglie il blocco | uguale | [D-20] «Fatto» sta nella testata del blocco di codice (`code-block.ts`) |
| 154 | Barra: Stile | `#dg-b-style` → nessun pulsante | 3914 | manca nella barra | uguale | [D-21] la barra del diagramma ha Mermaid, A capo, Copia, Fatto. Corretto il 29/11: con un diagramma disegnato la barra ha il gruppo «Diagramma»; Stile apre il menu dello stile sotto il pulsante (`diagram-bar.dom.test.ts`). La riga sotto la penna dell'icona è nel colore del testo, non nell'accento: le icone registrate sono solo tracciati |
| 155 | Barra: Modifica | `#dg-b-edit` → nessun pulsante | 3914 | manca nella barra | uguale | [D-22] Corretto il 29/11: «Sorgente» apre il sorgente col cursore all'inizio del corpo e di nuovo lo chiude scegliendo il blocco; in sola lettura non c'è (`diagram-bar.dom.test.ts`) |
| 156 | Barra: Ingrandisci | `#dg-b-full` → nessun pulsante | 3914 | manca nella barra | uguale | [D-23] Corretto il 29/11: «Ingrandisci» apre il disegno a tutta finestra (`diagram-bar.dom.test.ts`) |
| 157 | Didascalia: scrivere | `#dg-cap` → didascalia | 3912 | cambia il testo sul posto | uguale | [D-24] nel prototipo il titolo va nel sorgente. Dal codice: uguale il 21/11, non rifatto |
| 158 | Didascalia: Invio | `#dg-cap` keydown | 3913 | esce dalla didascalia | uguale | [D-25]. Dal codice: uguale il 21/11, non rifatto |
| 159 | Pieno schermo: rotella | `wheel` → idem | 3872 | la rotella ingrandisce | uguale | [D-26] Dal codice (`editors/media/zoom-view.ts`) |
| 160 | Pieno schermo: trascinare | `pointer` → idem | 3873–3874 | trascinare sposta il disegno | uguale | [D-27] Dal codice (`editors/media/zoom-view.ts`) |
| 161 | Pieno schermo: clic sullo sfondo | `pointerup` → idem | 3875 | un clic sullo sfondo senza trascinare chiude | uguale | [D-28] Dal codice (`ui/lightbox.ts`) |
| 162 | Pieno schermo: Esc | tasto | 3876 | chiude | uguale | [D-29] |
| 163 | Pieno schermo: × | `.dg-full-x` → idem | 3877 | chiude | uguale | [D-30] Dal codice (`ui/lightbox.ts`) |
| 164 | Blocco del diagramma selezionato, Invio | tasto | 4417 | coi Blocchi il clic sul disegno sceglie il blocco, e Invio apre il sorgente col cursore all'inizio del corpo; il doppio clic lo apre subito | uguale | [D-31] corretto (`diagram-pointer.dom.test.ts`; sonde `164-clic`, `164-su`); anche le frecce da un blocco vicino lo scelgono, e il clic non apre più lo schermo intero |
| 165 | Blocco del diagramma selezionato, Spazio | tasto | 4417 | col diagramma scelto lo Spazio ingrandisce e non scrive nel recinto; su un paragrafo scelto le lettere e lo Spazio non scrivono, Invio torna al testo | uguale | [D-32] corretto (`diagram-pointer.dom.test.ts`; sonda `165-clic`); incollare sui blocchi scelti li sostituisce ancora |

## Riepilogo

| Esito | 21/11 | 28/11 | 28/11, Base corretta | 28/11, Base e tabella corrette | 29/11 | 29/11, Tab |
|---|---|---|---|---|---|---|
| uguali | 67 | 109 | 118 | 125 | 136 | 137 |
| diversi | 29 | 40 | 30 | 23 | 0 | 0 |
| manca nell'app | 11 | 8 | 5 | 4 | 0 | 0 |
| tenuti: l'app fa la cosa vera | 0 | 0 | 4 | 5 | 20 | 20 |
| rimandati a un altro task | 0 | 0 | 0 | 0 | 1 | 0 |
| non provabili sul banco | 28 | 8 | 8 | 8 | 8 | 8 |
| non provati | 30 | 0 | 0 | 0 | 0 | 0 |
| fuori dal lavoro | 0 | 0 | 0 | 0 | 0 | 0 |
| totale | 165 | 165 | 165 | 165 | 165 | 165 |

Per area, al 29/11 (uguali, tenuti, non provabili): Base 30 gesti (23, 4, 3); tabella 62 (59, 2, 1); foglio 24 (19, 4, 1); schede 17 (10, 5, 2); diagramma 32 (26, 5, 1). Nessuna area ha righe diverse o mancanti.

## I 5 più visibili per l'utente

Al ripasso del 2026-11-28; le righe 4 e 5 aggiornate il 2026-11-29:

1. **Corretti il 28/11.** Il clic sul diagramma e lo Spazio su un blocco scelto (righe 164 e 165), e il valore scritto nel foglio della scheda, che era un limite del banco (righe 103 e 107).
2. **Base, stato e bacheca.** Lo stato scritto in una riga torna quello di prima, e trascinare una scheda in un'altra corsia non la sposta (righe 23 e 25). Mancano le viste Calendario e Linea del tempo (righe 2 e 3).
3. **Tabella, riempire.** La maniglia di riempimento sceglie il testo invece di riempire, e il doppio clic non riempie fino in fondo (righe 79 e 80). La barra di formato ha un menu al posto dei pulsanti Riga, Ordina e In foglio (righe 85–87).
4. **Corretti il 29/11.** La barra del diagramma ha Stile, Sorgente e Ingrandisci (righe 154–156), il menu della tabella ha «Scrivi qui la somma» (riga 73) ed Esc su più celle del foglio torna alla cella attiva (riga 109).
5. **Tenuti, con la ragione.** Il sorgente del diagramma resta il testo della nota, e il messaggio «Riga N» arriva quando il disegno si rifà (righe 142, 148–150); Tab nel sorgente mette due spazi dal 29/11 (riga 151).

## Cosa resta

- Le 8 righe «non provabili sul banco» hanno bisogno di un banco dedicato o dell'app vera: i pulsanti «Nuova» della Base (18, 19), il calendario con eventi (26), la «Trasforma in foglio» con l'host vero (74), la banda del foglio (112), il documento Word e i nodi della lavagna nella scheda (128, 131), «Copia come immagine» con gli appunti veri (144).
- Le righe 103 e 107 erano il banco: l'app manda la patch e salva il giornale (`canvas-edit.e2e.test.ts`, T42). Una prova nell'app vera, su una copia di un vault, resta utile.
- Le righe 102, 118–121 e 129 sono uguali dal codice e dai test della scheda, non da una sonda: il banco non apre pdf.js, non carica il documento Word e dà alle celle del foglio misura zero. Una prova nell'app vera le conferma.
- Maiusc+Tab nel foglio del prototipo va a destra (riga 3510): probabile difetto del prototipo.
- Le differenze di operatore (riga 7) e di ordinamento multiplo (righe 11 e 14) sono scelte da decidere con l'utente.
