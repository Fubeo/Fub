# I gesti dell'editor: blocchi e trascinamento

Confronto gesto per gesto fra il prototipo dell'editor Markdown (`PLAN-ui/editor.html`) e l'app, nell'area dei blocchi: maniglia e «+», menu del blocco, selezione di più blocchi, eliminazione e spostamento, trascinamento, cambio di tipo, Invio, Backspace e Tab nei blocchi, cursore fra un blocco e l'altro.

> **Per chi:** chi corregge l'editor, per sapere quali gesti sono diversi dal prototipo prima di cambiarli.
> **Risultato:** dopo le correzioni del 2026-11-29, su 102 gesti 75 sono uguali, 23 tenuti perché l'app fa la cosa vera, nessuno rimandato, 1 non si può provare sul banco e 3 sono fuori dal lavoro; nessuno è più diverso o manca.

## Ripasso del 2026-11-28

- **App:** ramo `misure/gesti-ripasso`, che parte da `ebd0e4be2` (`integra/editor-cornice-1`). Il ripasso non cambia il codice dell'app.
- **Prototipo:** `PLAN-ui/editor.html` al commit `9a4cf1e94`. Lo script è lo stesso del 21/11 con una riga in più prima: i numeri delle righe crescono di uno.
- **Prova:** ogni riga è rifatta con le sonde dei gesti (`apps/client/bench/gesti/`, voci in `voci-blocchi.mjs`), che partono dalla stessa nota e leggono testo, cursore, fuoco, menu e avvisi prima e dopo il gesto. Il comando è `node bench/gesti/sonda.mjs --pagina=blocchi` dalla cartella `apps/client`.
- **Conti:** 60 uguali, 34 diversi, 4 mancano nell'app, 1 non provabile sul banco, 3 fuori dal lavoro (il cassetto e l'ispettore, fuori dal foglio della cornice). Il 21/11 erano 59, 31, 3, 2 e 7 non provati.
- **Correzioni del 2026-11-28** (ramo `fix/editor-gesti-gravi`): Invio alla fine o nel mezzo di un paragrafo fa un paragrafo nuovo (61, 62); spostare la prima o l'ultima attività lascia la riga vuota in fondo all'elenco (86, 91); eliminare un blocco dà l'avviso con «Annulla» (31, 47, 48). Dopo: 67 uguali e 27 diversi.
- **Correzioni dei gesti dei blocchi** (ramo `fix/editor-blocchi-gesti`): Alt+clic sul «+» mette il blocco sopra (6); il clic sulla maniglia apre il menu senza selezionare il testo (7); «Commenta» e «Mostra come» nel menu del blocco (23, 25); con due blocchi scelti il menu ha il nome e le voci del prototipo (37); Esc sceglie il blocco senza la bolla del testo (38); un clic sulla barra in alto toglie la selezione (58). Tenute, con la ragione nella riga, 13 differenze dove l'app fa la cosa vera (13, 15, 20, 25, 36, 54, 56, 57, 60, 74, 76, 77, 78). Dopo: 73 uguali, 11 diversi, 13 tenuti, 1 mancante.
- **Correzioni del 2026-11-29**: il tasto destro sulla maniglia apre il menu sotto la maniglia (8); al rilascio di un trascinamento la pagina resta dov'è (92). Tenute 9 differenze, con la ragione nella riga (5, 10, 24, 26, 30, 79, 80, 81, 93); rimandato Ctrl+Alt+cifra (96), che è un gesto di scrittura. Dopo: 75 uguali, 22 tenuti, 1 rimandato.
- **Correzioni del 2026-11-29** (ramo delle righe rimaste): Ctrl+Alt+1 resta il titolo 1 (96), con la ragione della riga 54 di `scrittura.md`. Dopo: 75 uguali, 23 tenuti, 0 rimandati.
- **Cambiati dal 21/11:** 14 esiti.
  - Ora uguali: il colore del testo (22), il clic fuori dal menu (35), i blocchi spenti con Ctrl A (46), Invio su un elemento vuoto (65), un'attività trascinata sotto la seconda (85).
  - Ora diversi: Invio alla fine di un paragrafo (61, il testo scritto dopo resta nel paragrafo), il trascinamento sopra la prima attività e quello con Ctrl (86, 91: l'elenco cambia struttura), il trascinamento al bordo (92: la pagina torna in cima al rilascio), «Porta su una lavagna» (24, che nell'app agisce davvero).
  - Ora mancanti: «Mostra come» sulle schede (25).
  - Ora fuori dal lavoro: 89, 90 e 94.

## Come è misurato

Così la prima misura, del 2026-11-21; il ripasso sopra la rifà con le sonde.

- **Data:** 2026-11-21.
- **Prototipo:** `PLAN-ui/editor.html` sul ramo `piano/editor-completo`, commit `c8b643653`.
- **App:** codice del ramo `misure/gesti-1`, che parte da `80e7c92eb` (`integra/editor-3`). La misura non cambia il codice dell'app.
- Ogni gesto parte da una pagina nuova. Il prototipo si apre da file, con la finestra piena e la luce del giorno; l'app è la scena dei blocchi del banco, con la luce chiara e la finestra da 1280 px.
- Il gesto è fatto col mouse e con la tastiera. L'esito si legge dallo stato prima e dopo: blocchi e testo del Markdown, maniglia, menu, selezione, banda e avvisi.
- Il riferimento è il codice del prototipo: la colonna «prototipo» dà le righe dello script. Ogni comportamento è anche confermato facendo il gesto.
- La colonna «elemento» dà il selettore nei due lati, come nella mappa della conformità.

## Limiti della misura

- Il banco gira in Chromium, non nella finestra di Tauri (WebKit). Dove il comportamento dipende dal motore, come le frecce fra blocchi del prototipo, va riverificato nell'app vera.
- Il prototipo carica i caratteri da Google Fonts: nella misura la rete è chiusa, e si vedono i caratteri di ripiego. Non cambia i gesti.
- L'host del banco è finto: i comandi che scrivono in un'altra nota (spostare un blocco in un'altra nota) non girano. Per questo quei gesti risultano «non provabili sul banco».

## Gesti

Esiti: **uguale** (stesso effetto), **diverso** (effetto diverso, dettagli nella riga), **manca nell'app** (il gesto del prototipo non fa niente nell'app), **non provabile sul banco** (il banco non può farlo: la riga dice che cosa dice il codice), **fuori dal lavoro** (fuori dal foglio della cornice: ispettore, barra del titolo, banda, binario, linguette, cassetto), **tenuto** (l'app fa la cosa vera dove il prototipo finge o non ha il gesto: la ragione è nella riga), **rimandato** (il gesto passa da un'area in lavoro su un altro ramo: la riga dice quale). Le righe del prototipo sono quelle del commit `9a4cf1e94`.

| n | gesto | elemento (prototipo → app) | prototipo (riga dello script) | app | esito | note |
|---|---|---|---|---|---|---|
| 1 | Passaggio del mouse su un paragrafo | `#gutter` → `.cm-fub-block-handles` | 2856–2870: Compaiono la maniglia e il «+» sul blocco sotto il puntatore | Compaiono la maniglia e il «+» sul blocco sotto il puntatore | uguale | — |
| 2 | Passaggio del mouse su un titolo di sezione | `#gutter` → `.cm-fub-block-handles` | 2856–2870: La maniglia compare sul titolo | La maniglia compare sul titolo | uguale | — |
| 3 | Il puntatore esce dalla colonna a destra | `#gutter` → `.cm-fub-block-handles` | 2867: La maniglia si nasconde | La maniglia si nasconde | uguale | — |
| 4 | Il puntatore esce dall'area di scorrimento | `#scroll` → area di scorrimento | 2871: La maniglia si nasconde | La maniglia si nasconde | uguale | — |
| 5 | Clic sul «+» | `#g-add` → `.cm-fub-block-add` | 3021–3024: Paragrafo nuovo sotto, cursore dentro, «/» scritto come testo; nessun menu | Riga nuova sotto, cursore dentro, «/» scritto e si apre il pannello dei comandi «/» | tenuto | tenuto: nel prototipo il «/» scritto da `execCommand` dovrebbe aprire il pannello dei comandi e non lo apre, un difetto del prototipo; l'app apre il pannello «/», che è lo scopo del «+» |
| 6 | Alt+clic sul «+» | `#g-add` (con Alt) → `.cm-fub-block-add` (con Alt) | 3022: Blocco nuovo sopra il blocco | Blocco nuovo sopra, col «/» aperto; senza Alt sotto | uguale | corretto il 28/11 (`fix/editor-blocchi-gesti`) |
| 7 | Clic sulla maniglia, senza trascinare | `#g-grip` → `.cm-fub-block-grip` | 2930: Menu del blocco sotto la maniglia; il cursore resta dov'era | Menu del blocco; il cursore resta dov'era e niente si seleziona; il fuoco va alla ricerca del menu | uguale | corretto il 28/11 (`fix/editor-blocchi-gesti`) |
| 8 | Tasto destro sulla maniglia | `#g-grip` → `.cm-fub-block-grip` | 2920–2932 (risponde a ogni pulsante): Lo stesso menu, sotto la maniglia | Lo stesso menu, sotto la maniglia | uguale | corretto (29/11): il tasto destro apre il menu sotto la maniglia, come il clic (`blocks/handles.ts`, prova in `blocks.dom.test.ts`) |
| 9 | Tasto destro sul testo di un paragrafo, senza selezione | testo del blocco → testo del blocco | 4267–4301: Incolla, Trasforma il blocco, Inserisci un blocco…, Copia il link a questo punto | Stesse quattro voci | uguale | — |
| 10 | Menu del blocco → «Trasforma in» (apre i tipi) | voce «Trasforma in» → voce «Trasforma» | 2880, 2884: Otto tipi: Testo, Titolo 2, Titolo 3, Elenco puntato, Elenco di attività, Citazione, Riquadro, Ripiegabile | Undici tipi: Testo, Titolo 1, Titolo 2, Titolo 3, Elenco puntato, Elenco numerato, Elenco di attività, Citazione, Riquadro, Blocco di codice, Ripiegabile | tenuto | tenuto: l'app fa la cosa vera, come per le righe 13, 15 e 20: «Trasforma in» offre tutti i tipi che il «/» crea (Titolo 1, Elenco numerato, Blocco di codice in più) |
| 11 | Trasforma → Titolo 2 | voce del tipo | 2752–2759: Il paragrafo diventa titolo 2 | Il testo riceve «## » in testa | uguale | — |
| 12 | Trasforma → Titolo 3 | voce del tipo | 2752–2759: Il paragrafo diventa titolo 3 | Il testo riceve «### » in testa | uguale | — |
| 13 | Trasforma → Titolo 1 | voce del tipo | voce assente: Non c'è la voce | Il testo riceve «# » in testa | tenuto | tenuto: l'app fa la cosa vera: «Trasforma in» offre tutti i tipi che il «/» crea, e il titolo 1 è un titolo di Markdown |
| 14 | Trasforma → Elenco puntato | voce del tipo | 2752–2759: Il paragrafo diventa elemento di elenco | Il testo riceve «- » in testa | uguale | — |
| 15 | Trasforma → Elenco numerato | voce del tipo | voce assente: Non c'è la voce | Il testo riceve «1. » in testa | tenuto | tenuto: l'app fa la cosa vera: l'elenco numerato è un tipo del «/», e «Trasforma in» lo offre |
| 16 | Trasforma → Elenco di attività | voce del tipo | 2752–2759: Il paragrafo diventa attività | Il testo riceve «- [ ] » in testa | uguale | — |
| 17 | Trasforma → Citazione | voce del tipo | 2752–2759: Il paragrafo diventa citazione | Il testo riceve «> » in testa | uguale | — |
| 18 | Trasforma → Riquadro | voce del tipo | 2752–2759: Diventa riquadro con titolo «Nota» | Diventa riquadro «> [!note]» con titolo «Note» | uguale | solo il titolo cambia di parola |
| 19 | Trasforma → Ripiegabile | voce del tipo | 2752–2759: Diventa blocco ripiegabile | Diventa blocco `<details>` | uguale | nel file l'app scrive HTML |
| 20 | Trasforma → Codice | voce del tipo | voce assente: Non c'è la voce: il codice nasce dal «/» | Diventa blocco di codice con recinto | tenuto | tenuto: l'app fa la cosa vera: un paragrafo diventa codice senza riscriverlo, come col «/» |
| 21 | Trasforma → Testo (da un titolo) | voce del tipo | 2752–2759: Il titolo torna paragrafo | Via il «## » in testa: torna paragrafo | uguale | — |
| 22 | Menu del blocco → Colore → rosso | `[data-sw]` → campione «Rosso» di Testo | 2885: Il testo riceve uno span con la classe del colore (avviso «Scritto in HTML ammesso») | Sottomenu Colore → Testo → Rosso: il testo diventa `<span class="fub-color-red">…</span>`; nessun avviso | uguale | cambiato dal 21/11 (allora non misurato); manca solo l'avviso |
| 23 | Menu del blocco → Commenta | voce «Commenta» → assente | 2886: Si apre il campo del commento sul blocco | Si apre il campo del commento sul blocco intero, come Ctrl Alt M; il fuoco è nel campo | uguale | corretto il 28/11 (`fix/editor-blocchi-gesti`) |
| 24 | Menu del blocco → Porta su una lavagna | voce «Porta su una lavagna» → (scheda) | 2889: Avviso che descrive la lavagna; non fa nulla | La voce «Porta su una lavagna» c'è nel menu della scheda e porta davvero i blocchi su una lavagna nuova (dal codice: `blocks/handles.ts`, `state/board-from-note.ts`) | tenuto | tenuto: il prototipo dà solo un avviso; l'app porta davvero i blocchi su una lavagna nuova (`state/board-from-note.ts`) |
| 25 | Menu del blocco → Mostra come (scheda) | voce «Mostra come» → (scheda) | 2890–2891: Avviso che descrive; non fa nulla | «Mostra come ▸» con scheda, link e riga (e valore per una cella): cambia davvero il modo della scheda, come la barra della scheda | tenuto | tenuto: l'app fa la cosa vera: il prototipo descrive soltanto; la voce c'è, al suo posto |
| 26 | Menu del blocco su una tabella → Trasforma in foglio | voce «Trasforma in foglio» → voce della tabella | 2887: Avviso che descrive il foglio; non fa nulla | Il menu di una tabella non ha «Trasforma in foglio»: ha Duplica, Sposta in…, Copia il link al blocco, Blocco sincronizzato ed Elimina | tenuto | tenuto: il prototipo dà solo un avviso; nell'app il foglio vero si apre da «Trasforma in foglio» nella barra della tabella (`block-groups.ts`), che lavora sulla griglia della tabella |
| 27 | Menu del blocco → Duplica | voce «Duplica» → (Ctrl D) | 2893: Copia sotto il blocco | Copia sotto il blocco; il cursore va sulla copia | uguale | nel prototipo il cursore resta sull'originale |
| 28 | Menu del blocco → Sposta in… → scelta della nota | voce «Sposta in…» → nota | 2894, 2908–2911: Il blocco va in fondo alla nota; al suo posto resta un link ↗ e un avviso con «Annulla» | Si apre la scelta della nota; poi il comando di spostamento non è nell'host finto del banco | non provabile sul banco | il banco non ha il comando; dal codice (`state/move-block.ts`) il nucleo scrive le due note insieme e l'avviso ha «Annulla»: se al posto resti il link ↗ va visto nell'app vera |
| 29 | Menu del blocco → Copia il link al blocco | voce «Copia il link al blocco» | 2895: Avviso «Copiato [[…]]», e il blocco riceve un id | Avviso «Link al blocco copiato: [[Live#^…]]»; il blocco riceve l'id ` ^…` in fondo al testo | uguale | il 21/11 il testo non cambiava; ora l'id si scrive come nel prototipo |
| 30 | Menu del blocco → Blocco sincronizzato | voce «Blocco sincronizzato» | 2896: Avviso che la trasclusione è copiata; non fa nulla | Si apre la scelta della nota dove incollare il blocco | tenuto | tenuto: il prototipo finge la copia con un avviso; l'app chiede la nota e ci scrive davvero la trasclusione del blocco |
| 31 | Menu del blocco → Elimina | voce «Elimina» (Canc) | 2898, 2901–2907: Il blocco va via; avviso «Eliminato» con «Annulla» | Il blocco va via; avviso «Eliminato: Testo.» con «Annulla», che rimette il testo anche dopo altre modifiche | uguale | corretto (`undo-offer.ts`, `blocks/delete-undo.dom.test.ts`) |
| 32 | Menu della maniglia: freccia giù e Invio | tasti del menu | 2660–2671: Invio su «Colore» apre il sottomenu Testo e Sfondo | Stesso sottomenu Testo e Fondo | uguale | — |
| 33 | Si scrive «Elim» nel menu | campo di ricerca del menu | 2587–2681: La lista si riduce a «Elimina» | La lista si riduce a «Elimina» | uguale | — |
| 34 | Esc chiude il menu del blocco | menu del blocco | 2660–2671: Il menu si chiude | Il menu si chiude | uguale | — |
| 35 | Clic fuori dal menu del blocco | titolo della pagina / barra in alto | 4336–4338: Il menu si chiude (clic sul titolo) | Si chiude con un clic nello spazio vuoto del foglio e con un clic sulla barra di formato | uguale | cambiato dal 21/11 (la barra lo lasciava aperto); il menu si apre in alto e copre il titolo, perciò la sonda clicca a lato |
| 36 | Si scrive «Sposta» nel menu | campo di ricerca del menu | 2894: Solo «Sposta in…» | «Sposta in…», «Sposta su» e «Sposta giù» (con Ctrl Maiusc ↑↓) | tenuto | tenuto: l'app fa la cosa vera: Sposta su e giù hanno le loro scorciatoie e si trovano scrivendo, come dice il menu |
| 37 | Due blocchi selezionati, poi la maniglia del primo | `#g-grip` con selezione | 2879–2900: Menu del blocco singolo (il primo) | Il menu si intitola «Testo», il blocco della maniglia, con Trasforma in, Colore, Commenta, Duplica, Sposta in…, Copia il link al blocco, Blocco sincronizzato… ed Elimina; Trasforma, Colore, Duplica, Sposta ed Elimina lavorano sui blocchi scelti | uguale | corretto il 28/11; le azioni di gruppo restano, il conteggio solo per il lettore di schermo |
| 38 | Esc nel testo di un paragrafo: il blocco si seleziona | paragrafo → blocco selezionato (`.sel`, `.cm-fub-block-selected`) | 4391–4400, 2872–2878: Il blocco è segnato come selezionato; banda «1 blocco: Paragrafo» | Il blocco è selezionato col velo; niente testo evidenziato né bolla del testo scelto | uguale | corretto il 28/11 (`fix/editor-blocchi-gesti`) |
| 39 | Blocco selezionato: Maiusc+freccia giù | tasti della selezione | 4413–4414: La selezione diventa di due blocchi | La selezione diventa di due blocchi | uguale | — |
| 40 | Blocco selezionato: freccia giù | tasti della selezione | 4414: La selezione passa al blocco dopo | La selezione passa al blocco dopo | uguale | — |
| 41 | Blocco selezionato: freccia su | tasti della selezione | 4414: La selezione passa al blocco prima | La selezione passa al blocco prima | uguale | — |
| 42 | Blocco selezionato: Maiusc+freccia su | tasti della selezione | 4413–4414: La selezione si allarga verso l'alto | La selezione si allarga verso l'alto | uguale | — |
| 43 | Esc con una selezione di blocchi | tasti della selezione | 4399: La selezione si toglie e il fuoco esce dal testo | La selezione si toglie; il cursore resta alla fine del blocco | uguale | cambia solo dove resta il cursore |
| 44 | Ctrl A nel testo (prima pressione) | testo del blocco | 4406–4408: Seleziona il testo del blocco | Seleziona il testo del blocco | uguale | — |
| 45 | Ctrl A nel testo (seconda pressione) | testo del blocco | 4408–4409: Seleziona tutti i blocchi (28 nella nota di prova) | Seleziona tutti i blocchi del corpo | uguale | — |
| 46 | Blocchi spenti dal menu della pagina: Ctrl A | preferenza «Blocchi: maniglie e selezione» | 4305–4307, 4312: Ctrl A prende tutto il testo della nota | «Blocchi: maniglie e selezione» nel menu ⋯ del riquadro: spenti, l'avviso lo dice, le maniglie spariscono e Ctrl A prende tutto il testo | uguale | cambiato dal 21/11 (allora non provato): la voce sta nel menu del riquadro, non nelle impostazioni |
| 47 | Blocco selezionato: Canc | tasti della selezione | 4416: Elimina il blocco; avviso «Eliminato» con «Annulla» | Elimina il blocco; avviso «Eliminato» con «Annulla» | uguale | corretto (`blocks/delete-undo.dom.test.ts`) |
| 48 | Blocco selezionato: Backspace | tasti della selezione | 4416: Elimina il blocco; avviso «Eliminato» con «Annulla» | Elimina il blocco; avviso «Eliminato» con «Annulla» | uguale | come la riga precedente |
| 49 | Blocco selezionato: Ctrl Maiusc+freccia giù | tasti della selezione | 4413, 2912–2917: Il blocco scende di un posto | Il blocco scende di un posto | uguale | — |
| 50 | Blocco selezionato: Ctrl Maiusc+freccia su | tasti della selezione | 4413, 2912–2917: Il blocco sale di un posto | Il blocco sale di un posto | uguale | — |
| 51 | Cursore in un paragrafo: Ctrl Maiusc+freccia giù | tasti nel blocco | 4423: Il blocco scende di un posto | Il blocco scende di un posto | uguale | — |
| 52 | Cursore in un titolo: Ctrl Maiusc+freccia su | tasti nel blocco | 4423: Il blocco sale di un posto | Il blocco sale di un posto | uguale | — |
| 53 | Blocco selezionato: Ctrl D | tasti della selezione | 4415: Copia sotto la selezione | Copia sotto la selezione | uguale | — |
| 54 | Cursore in un paragrafo: Ctrl D | tasti nel blocco | 4403–4415 (solo con selezione): Nessun effetto | Duplica il blocco e il cursore va sulla copia | tenuto | tenuto: l'app fa la cosa vera: Ctrl D duplica il blocco del cursore, come dice la voce Duplica |
| 55 | Blocco selezionato: Invio | tasti della selezione | 4418: Il cursore torna alla fine del testo del blocco | Il cursore torna alla fine del testo del blocco | uguale | — |
| 56 | Blocco selezionato: Ctrl C | tasti della selezione | 4419: Avviso «Copiati N blocchi come Markdown»; negli appunti non va nulla | Il Markdown del blocco va negli appunti | tenuto | tenuto: l'app fa la cosa vera: il Markdown va davvero negli appunti; il prototipo finge con l'avviso |
| 57 | Blocco selezionato: Ctrl X | nessun gestore | —: Nessun effetto: il blocco resta | Il blocco si taglia e il Markdown va negli appunti | tenuto | tenuto: l'app fa la cosa vera: tagliare i blocchi scelti è il gesto che ci si aspetta |
| 58 | Clic fuori dai blocchi | titolo della pagina / barra in alto | 4340: La selezione si toglie (clic sul titolo) | La selezione si toglie: sul titolo, nello spazio vuoto e sulla barra in alto, dopo il gesto del pulsante; un clic in un menu la tiene | uguale | corretto il 28/11; sonda 58b per la barra |
| 59 | Clic nel testo di un blocco selezionato | testo del blocco | 4336–4340: La selezione si toglie; il cursore va nel punto del clic | La selezione si toglie; il cursore va nel punto del clic | uguale | — |
| 60 | Maiusc+clic su un altro blocco | testo di un altro blocco | nessun gestore: Nessuna selezione fra blocchi: il cursore resta | Seleziona il testo fra i due blocchi | tenuto | tenuto: l'app fa la cosa vera: Maiusc+clic allarga la selezione del testo, come in ogni editor |
| 61 | Invio alla fine di un paragrafo | testo del blocco | 4425–4430: Paragrafo vuoto nuovo sotto, cursore dentro | Paragrafo nuovo sotto, col cursore dentro (`otto.⏎⏎Nuovo`) | uguale | corretto il 28/11 da IMP-6106 (`blocks/keys.ts`, prova in `enter.dom.test.ts`); risondato |
| 62 | Invio nel mezzo di un paragrafo | testo del blocco | 4425–4430: Il paragrafo si divide in due blocchi | Il paragrafo si divide in due blocchi (`Il treno ⏎⏎parte…`) | uguale | corretto il 28/11 da IMP-6106, come la riga 61; risondato |
| 63 | Invio all'inizio di un paragrafo | testo del blocco | 4425–4430: Blocco vuoto sopra, testo sotto | Riga vuota sopra, testo sotto | uguale | — |
| 64 | Invio alla fine di un elemento di elenco | elemento di elenco | 4427: Nuovo elemento di elenco vuoto | Nuovo «- » in testa | uguale | — |
| 65 | Invio su un elemento di elenco vuoto | elemento di elenco vuoto | 4428: Diventa paragrafo | L'elemento vuoto si toglie e resta una riga vuota: il testo che segue è un paragrafo | uguale | cambiato dal 21/11 (allora non provato) |
| 66 | Invio alla fine di un'attività | attività | 4427: Nuova attività vuota | Nuovo «- [ ] » in testa | uguale | — |
| 67 | Invio alla fine di un titolo | titolo | 4427: Nuovo paragrafo sotto | Riga vuota nuova (paragrafo) | uguale | — |
| 68 | Ctrl+Invio su un'attività | attività | 4424: La spunta si mette e l'avviso dice «Scritto: [x]» | Scrive «[x]» | uguale | il prototipo aggiunge anche la data nell'avviso |
| 69 | Maiusc+Invio nel paragrafo | testo del blocco | 4425 (non gestito): A capo nel blocco | A capo nel paragrafo | uguale | — |
| 70 | Backspace all'inizio di un paragrafo | inizio del paragrafo | 4431–4438: Il testo si unisce al blocco di testo sopra | Il testo si unisce al titolo sopra | uguale | — |
| 71 | Backspace su un paragrafo vuoto | paragrafo vuoto | 4435–4436: Il blocco va via; il cursore va in fondo al blocco sopra | La riga vuota va via; il cursore va in fondo alla riga sopra | uguale | — |
| 72 | Backspace all'inizio di un titolo | inizio del titolo | 4434: Il titolo diventa paragrafo | Via il «## » in testa: diventa paragrafo | uguale | — |
| 73 | Backspace all'inizio di un elemento di elenco | inizio dell'elemento | 4434: L'elemento diventa paragrafo | Via il «- » in testa: diventa paragrafo | uguale | — |
| 74 | Backspace al primo blocco della nota | inizio del primo blocco | 4431–4438: Nessun effetto (il primo blocco è un paragrafo) | Il titolo principale diventa paragrafo | tenuto | tenuto: l'app fa la cosa vera: la nota comincia col titolo, e Backspace all'inizio ne toglie i segni come in ogni blocco |
| 75 | Backspace nel mezzo del testo | testo del blocco | 4431: Cancella un carattere | Cancella un carattere | uguale | — |
| 76 | Tab in un paragrafo | testo del blocco | nessun gestore: Il fuoco passa al blocco dopo; nessun rientro | Inserisce due spazi in testa al paragrafo | tenuto | tenuto: l'app fa la cosa vera: Tab rientra nel testo e il fuoco non lascia la nota; Tab non cambia |
| 77 | Tab in un elemento di elenco | elemento di elenco | nessun gestore: Il fuoco passa al blocco dopo; nessun rientro | L'elemento rientra e diventa annidato | tenuto | tenuto: l'app fa la cosa vera: Tab annida la voce, come in ogni editor di elenchi |
| 78 | Maiusc+Tab in un elemento di elenco | elemento di elenco | nessun gestore: Il fuoco torna al pulsante prima | Nessun cambio: è già al primo livello | tenuto | tenuto: l'app fa la cosa vera: Maiusc+Tab toglie il rientro; al primo livello non fa niente e il fuoco resta nel testo |
| 79 | Tab dentro un blocco di codice | codice | nessun gestore: Il fuoco esce dal codice; nessun rientro | Inserisce un carattere di tabulazione al cursore | tenuto | tenuto: il prototipo non ha il gesto (il fuoco esce); nell'app Tab nel codice rientra il codice, come in ogni editor di codice |
| 80 | Freccia giù alla fine di un blocco | testo del blocco | nessun gestore (nativo): Il cursore resta nel blocco | Il cursore passa alla riga vuota dopo | tenuto | tenuto: nel prototipo ogni blocco è un campo a sé e la freccia si ferma; nell'app la nota è un testo continuo e la freccia va alla riga dopo, come in ogni editor di testo |
| 81 | Freccia su all'inizio di un titolo | testo del titolo | nessun gestore (nativo): Il cursore resta nel titolo | Il cursore passa alla riga vuota sopra | tenuto | tenuto: come la riga 80 |
| 82 | Freccia giù in un blocco su più righe | testo del blocco | nativo: Il cursore scende di una riga nello stesso blocco | Stesso comportamento | uguale | — |
| 83 | Clic dentro un paragrafo | testo del blocco | nativo: Il cursore va nel punto del clic | Stesso comportamento | uguale | — |
| 84 | Trascinare la maniglia oltre la soglia: il blocco si solleva | `#g-grip` → `.cm-fub-block-grip` | 2920–2932, 2935–2955: Il blocco si solleva e il suo posto si apre; l'etichetta dice «in «Da fare»» | Il blocco si solleva con il suo testo e l'etichetta «in «Da fare»» | uguale | il 21/11 l'etichetta mancava; si vede nella foto della riga 92 |
| 85 | Trascinare un'attività in basso, oltre la seconda | maniglia dell'attività | 2968–2987: Diventa fratella: si mette dopo la seconda | Diventa fratella: si mette dopo la seconda | uguale | cambiato dal 21/11 (allora annidata) |
| 86 | Trascinare in alto, sopra la prima | maniglia dell'attività | 2968–2987: Sale sopra la prima | Sale sopra la prima; la riga vuota che chiude l'elenco resta in fondo alle attività | uguale | corretto il 28/11 (`blocks/move.ts`, `gapsForMove`; prova in `move.test.ts`). Prima la riga vuota saliva con l'attività e l'elenco si spezzava |
| 87 | Esc durante il trascinamento | tasto Esc | 2929: Il blocco torna al suo posto | Il blocco torna al suo posto | uguale | — |
| 88 | Trascinare appena e rilasciare nello stesso posto | maniglia | 2924, 2930: sotto i 4 px è un clic: si apre il menu del blocco | Si apre il menu del blocco (3 px) | uguale | il 21/11 la riga del prototipo diceva «nessun cambio», ma il gestore apre il menu sotto la soglia |
| 89 | Trascinare fuori dalla colonna a sinistra | maniglia → fuori dalla colonna | 2971–2973: Rilascio su una riga del cassetto, se sotto il puntatore | Il punto scelto non era un bersaglio: nessun cambio | fuori dal lavoro | il bersaglio è il cassetto, fuori dal foglio della cornice |
| 90 | Trascinare su una nota del cassetto | riga del cassetto → nota | 2972–2973: Il blocco diventa un link ↗ nella nota, con avviso e «Annulla» | Avviso «Il blocco non si è spostato» dall'host finto del banco | fuori dal lavoro | il cassetto è fuori dal foglio della cornice; l'host del banco non sposta nemmeno il blocco |
| 91 | Ctrl mentre si trascina | maniglia con Ctrl | 2935–2955 (Ctrl non letto): Nessuna copia: il blocco si sposta | Nessuna copia; il blocco va dopo l'ultima attività, prima della riga vuota che chiude l'elenco | uguale | corretto il 28/11 come la riga 86. Prima si attaccava all'elenco puntato sotto |
| 92 | Trascinare al bordo inferiore e aspettare | maniglia vicino al bordo | 2988–2996: La pagina scorre (954 px) e il blocco scende | La pagina scorre e lo spazio si apre dove punta il mouse; il blocco va lì e la pagina resta dov'è | uguale | corretto (29/11): il rilascio non fa più scorrere la vista verso il cursore; la pagina resta dov'è, come in `endDrag` (`blocks/handles.ts`, prova in `drop-line.dom.test.ts`) |
| 93 | Due blocchi selezionati: si trascina la maniglia di uno | maniglia di un blocco selezionato | 2920–2932, 2935–2955: Si sposta solo il blocco preso; l'altro resta dov'era | Si spostano insieme i due blocchi selezionati | tenuto | tenuto: nell'app si trascina la scelta intera, come in Notion: prendere un blocco scelto e lasciare l'altro indietro sorprende |
| 94 | Trascinare sulla voce «In cima alla nota» della struttura | voce della struttura → `In cima` | 3005: Non provato: la struttura è un pannello a parte, che la sonda non apre | Non provato: l'app ha bersagli «In fondo a …» fuori colonna, non misurati | fuori dal lavoro | la struttura sta nell'ispettore, fuori dal foglio della cornice |
| 95 | Ctrl Alt 0 su un titolo | tasti nel blocco | 4404: Il titolo diventa testo | Il titolo diventa testo | uguale | — |
| 96 | Ctrl Alt 1 su un paragrafo | tasti nel blocco | 4404 (la cifra 1 dà h2): Diventa titolo 2 | Diventa titolo 1 | tenuto | come la riga 54 di `scrittura.md`: il prototipo non ha il blocco titolo 1 (anche la sua voce «Titolo 1» fa un H2); l'app tiene l'H1 del Markdown, con la cifra uguale al livello in tutta la serie Ctrl Alt 0-8, nei menu e nel «/» (`transform-chords.dom.test.ts`) |
| 97 | Ctrl Alt 2 su un paragrafo | tasti nel blocco | 4404: Diventa titolo 2 | Diventa titolo 2 | uguale | — |
| 98 | Ctrl Alt 3 su un paragrafo | tasti nel blocco | 4404: Diventa titolo 3 | Diventa titolo 3 | uguale | — |
| 99 | Ctrl Alt 4 su un paragrafo | tasti nel blocco | 4404: Diventa elenco di attività | Diventa elenco di attività | uguale | — |
| 100 | Ctrl Alt 5 su un paragrafo | tasti nel blocco | 4404: Diventa elenco puntato | Diventa elenco puntato | uguale | — |
| 101 | Ctrl Alt 7 su un paragrafo | tasti nel blocco | 4404: Diventa ripiegabile | Diventa ripiegabile | uguale | — |
| 102 | Ctrl Alt M nel testo di un paragrafo: commento | tasti nel blocco | 4403: Si apre il campo del commento sul blocco | Si apre il campo del commento | uguale | — |

## Riepilogo

- Uguali: 75.
- Tenuti, perché l'app fa la cosa vera: 23.
- Rimandati: 0.
- Non provabili sul banco: 1.
- Fuori dal lavoro: 3.
- Totale: 102 gesti.

## I cinque più visibili

1. **Corretti il 28/11.** Invio alla fine o nel mezzo di un paragrafo (righe 61 e 62), la prima o l'ultima attività trascinata (86 e 91), l'eliminazione senza «Annulla» (31, 47 e 48).
2. **Corretti il 29/11.** Il trascinamento al bordo della pagina: al rilascio la pagina resta dov'è (riga 92); il tasto destro sulla maniglia apre il menu sotto la maniglia (riga 8).
3. **Corretti dopo.** «Commenta» e «Mostra come» nel menu del blocco, Alt+clic sul «+», il menu della maniglia che non seleziona il testo (righe 6, 7, 23, 25, 37, 38, 58).

## Da provare nel passo successivo

- «Sposta in…» e «Porta su una lavagna» nell'app vera: il banco non ha i comandi che scrivono due file.
- Le frecce fra un blocco e l'altro nella finestra di Tauri (WebKit).
