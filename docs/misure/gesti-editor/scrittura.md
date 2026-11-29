# Gesti dell'editor: scrittura, «/», «@», link e barra di formato

Inventario dei gesti del prototipo `PLAN-ui/editor.html` in quest'area, e la prova di ogni gesto nell'app sul banco, prototipo contro app.

> **Risultato:** dopo le correzioni del 2026-11-29, su 150 gesti 95 sono uguali, nessuno è diverso, 49 sono tenuti di proposito, nessuno manca nell'app, 1 non si può provare sul banco e 5 sono fuori dal lavoro.

## Ripasso del 2026-11-28

- **App:** ramo `misure/gesti-ripasso`, che parte da `ebd0e4be2` (`integra/editor-cornice-1`). Il ripasso non cambia il codice dell'app.
- **Prototipo:** `PLAN-ui/editor.html` al commit `9a4cf1e94`. Lo script è lo stesso del 21/11 con una riga in più prima: i numeri delle righe crescono di uno.
- **Prova:** ogni riga è rifatta con le sonde dei gesti (`apps/client/bench/gesti/`, voci in `voci-scrittura.mjs`), che partono dalla stessa nota e leggono testo, cursore, fuoco, pannelli, barre e avvisi prima e dopo il gesto. Il comando è `node bench/gesti/sonda.mjs --pagina=scrittura` dalla cartella `apps/client`. La Base, il foglio e la trasclusione ora si provano: la nota di prova li incorpora, con `base=nota` e `workbook=1`.
- **Conti:** 70 uguali, 70 diversi, 4 mancano nell'app, 1 non provabile sul banco, 5 fuori dal lavoro (la banda dei suggerimenti, fuori dal foglio della cornice). Il 21/11 erano 75, 66, 5 e 4.
- **Correzioni del 2026-11-28** (ramo `fix/editor-gesti-gravi`): Invio dentro un link appena scritto non va mai a capo, e «[[» offre «Crea «Nome»» (91, 92, 94, 95). Dopo: 72 uguali, 69 diversi, 3 mancanti.
- **Correzioni del 2026-11-28** (ramo `fix/editor-gesti-menu`): il pannello del link propone anche «Crea» e Invio scrive la prima nota proposta (83, già uguale); i tipi di riquadro sono i cinque del prototipo, in italiano (136); «Scadenza» apre il calendario (134). Dopo: 74 uguali, 67 diversi, 3 mancanti.
- **Correzioni del 2026-11-28** (ramo `fix/editor-slash-gesti`): il «/» parte dal gruppo «Testo» (4, 6, 8), dice con un avviso il blocco fatto (10, 11), «/formula» e «Formula in riga» aprono il campo a fuoco (22, 23), «/link» dà prima il link a una nota (24), «/data» scrive «@» (31), le tessere hanno Base e Scheda (32). Quattordici righe diventano «tenuto»: l'app fa la cosa vera o segue il Markdown (14, 16-18, 21, 25-27, 33, 37, 40, 47, 51), e il dollaro apre una formula solo con la sua impostazione (41). Dopo: 84 uguali, 44 diversi, 14 tenuti, 2 mancanti.
- **Correzioni del 2026-11-29** (ramo del menu «/»): «Link a una nota» non apre più un passo, scrive «[[]]» e apre le note come «[[» (24, uguale anche prima nei conti); l'avviso del blocco fatto mostra la scorciatoia in codice (10, 11). I conti non cambiano.
- **Correzioni del 2026-11-29** (ramo dei gesti diversi): ogni gesto «diverso» è uguale al prototipo o tenuto col motivo nella nota.
  - Ora uguali (9): Invio fa un paragrafo nuovo (42, 43, già nel codice da `ea09e6936`); «@» mette le persone, poi le date con il prossimo venerdì, poi «Nuova» (13, 100, 101, 103); «@20/3» propone le date (114); «Trasforma» della minibarra apre il menu del blocco (79); lo stile del paragrafo dice la serie Ctrl Alt (119).
  - Il pulsante Link della barra apre la finestra «Collegamento», come la minibarra e Ctrl K (126, 127).
  - Ora tenuti (35): i gesti che ci sono solo nell'app e non fanno danni, quelli dove il prototipo mostra solo un avviso o ha un difetto e l'app fa la cosa vera, e le scelte del Markdown e di CodeMirror (il titolo 1, l'annullamento per parole, le parentesi chiuse da sé, il grassetto vuoto come in Word).
  - Dopo: 93 uguali, 0 diversi, 49 tenuti, 2 mancanti.
- **Correzioni del 2026-11-29** (ramo delle righe rimaste): i due gesti mancanti ci sono.
  - Il pulsante «Barrato» della barra completa c'era già nell'app vera: la barra finta del banco non lo aveva (124).
  - L'avviso dopo un inserimento dal «/» c'era già dalle correzioni del 28/11 (150).
  - Tab nel codice e nel sorgente di un diagramma mette il rientro scelto nelle impostazioni (di serie due spazi, come il prototipo), non più un carattere Tab: la riga è la 151 della pagina della Base, delle tabelle e dei diagrammi (`blocks.dom.test.ts`).
  - Dopo: 95 uguali, 0 diversi, 49 tenuti, 0 mancanti.
- **Cambiati dal 21/11:** 13 esiti.
  - Ora uguali: Esc seleziona il blocco (149).
  - Ora diversi: Invio alla fine e a metà di un paragrafo (42, 43: si va a capo nello stesso paragrafo, come nella pagina dei blocchi), «[[bib» (91: nessuna proposta e niente «Crea»), la voce «Base» del «/» (25, che ora c'è e crea la Base), i pulsanti della Base, del foglio e della trasclusione (140, 141, 142, che nell'app agiscono davvero).
  - Ora fuori dal lavoro: la banda (143-147).
- **Cambiati nei dettagli, con lo stesso esito:** il grassetto senza testo scelto ora scrive «`<strong></strong>`» invece di «****» (122); i tipi di riquadro sono tredici, sempre in inglese (136).

## Dati

Così la prima misura, del 2026-11-21; il ripasso sopra la rifà con le sonde.

- Data: 2026-11-21.
- Prototipo: `PLAN-ui/editor.html` sul ramo `piano/editor-completo`, commit `c8b643653`.
- App: ramo `misure/gesti-2` a partire da `80e7c92eb` (`integra/editor-3`). Nessuna modifica al codice.
- Banco: porta 1691. Prototipo a 1680 × 1000, luce giorno, larghezza piena, movimento ridotto. App a 1280 × 800, luce chiara, la nota «Live» con `formatbar=1&slash=1` (con `toolbar=completa` per la barra piena).
- Prova: ogni gesto è un tasto, un clic, un passaggio del mouse o una combinazione di tasti veri, a partire dalla stessa riga vuota (prototipo: fine del primo paragrafo, a capo; app: riga sotto il titolo). Le schermate e i dati di prova stanno fuori dal repo.

## Come leggere la tabella

- Esito: **uguale**; **diverso** (le note dicono in che cosa); **tenuto** (diverso di proposito: l'app fa la cosa vera o segue il Markdown, e la nota dice perché); **manca nell'app** (il gesto nell'app non c'è); **non provabile sul banco** (con il motivo); **fuori dal lavoro** (fuori dal foglio della cornice: ispettore, barra del titolo, banda, binario, linguette). Le righe del prototipo sono quelle del commit `9a4cf1e94`.
- La colonna «prototipo (riga dello script)» dà la riga di `PLAN-ui/editor.html` del gestore.
- Due cose non sono differenze di gesto. Le date relative: nel prototipo il giorno corrente è fissato al 9 novembre 2026, nel banco è il giorno della prova (21 novembre 2026 nella prima misura, 28 novembre nel ripasso). Le persone: il vault del banco non ha la cartella Persone, quindi l'app non propone persone.
- Dove il prototipo sbaglia, l'esito dice «diverso» e la nota dice «difetto del prototipo»: il comportamento è stato osservato nella prova, e il codice non fa quello che la sua banda promette.

## La tabella

| n | gesto | elemento (prototipo → app) | prototipo (riga dello script) | prototipo: cosa succede | app: cosa succede | esito | note |
|---|---|---|---|---|---|---|---|
| 1 | «/» in riga vuota apre il menu | menu «/» (`#pop.slash`) → `.slash-panel` | 3187, 3095 | menu con tessere, gruppi e dettaglio | menu con tessere, gruppi e dettaglio | uguale | le voci differiscono, vedi sotto |
| 2 | «/» dopo uno spazio in una frase | trigger del «/» | 3187 | apre il menu | apre il menu | uguale | - |
| 3 | «/» attaccato a una parola (`a/`) | trigger del «/» | 3187 | nessun menu | nessun menu | uguale | - |
| 4 | «/tit» filtra le voci | filtro del menu | 3100-3107 | tre voci: Titolo 1, 2, 3 | Titolo 1, 2, 3, poi Titolo 4-6, Indice e «Cerca «tit» fra tutti i comandi» | uguale | le voci in più dell'app vengono dopo le tre del prototipo |
| 5 | Esc chiude il «/» e lascia il testo | tasto Esc | 4391-4400, 3151 | chiude, il «/» resta | chiude, il «/» resta | uguale | - |
| 6 | Frecce ↓ due volte | tasti freccia | 3145-3146 | evidenzia «Titolo 1» | evidenzia «Titolo 1» | uguale | si parte dal gruppo «Testo», come nel prototipo |
| 7 | Frecce ← → fra le tessere | tessere rapide | 3147 | due volte → porta su «Riquadro» | due volte → porta su «Riquadro» | uguale | - |
| 8 | Tab va al gruppo dopo | tasto Tab | 3148 | va alla prima voce di «Testo» | va alla prima voce di «Testo» | uguale | - |
| 9 | Passaggio del mouse su una voce | voci del menu | 3138 | cambia la voce attiva | cambia la voce attiva | uguale | - |
| 10 | Clic su una voce («Citazione») | voce del menu | 3137, 3123-3135 | citazione e avviso | citazione e avviso «Citazione» al posto della riga vuota. Senza menu: >» | uguale | - |
| 11 | Invio su «Titolo 2» | voce del menu | 3123-3135 | titolo 2 e avviso «al posto della riga vuota» | «## » e avviso «Titolo 2» al posto della riga vuota. Senza menu: ##» | uguale | - |
| 12 | Invio senza risultati (`/qwerty`) | ricerca dei comandi | 3136, 4172 | apre la ricerca dei comandi | apre la ricerca dei comandi, senza risultati | uguale | le scritte degli stati vuoti differiscono |
| 13 | «/persona» scrive «@» e apre le persone | voce Persona | 3165, 3128 | «@» e quattro persone con le date | «@» e le persone, poi le date (il giorno stesso, domani, venerdì), poi «Nuova»; sul banco, senza persone, solo le date | uguale | dal 29/11 come il prototipo: «@» elenca le persone, poi le date (il giorno stesso, domani, venerdì), poi «Nuova» (`mention.test.ts`, `dates.test.ts`); il banco non ha persone nel vault, quindi sul banco si vedono solo le date |
| 14 | «/domani» inserisce la data | voce Data (parseWhen) | 3106, 3131 | pillola «10 novembre 2026» | link alla nota giornaliera con la data | tenuto | l'app fa la cosa vera: la data è il link alla nota del giorno, come nei vault Markdown e Obsidian (forma diversa) |
| 15 | «/separatore» | voce Separatore | 3132 | linea e paragrafo sotto | linea «---» e riga nuova | uguale | - |
| 16 | «/tabella» (voce del menu) | voce Tabella | 3134 | solo avviso «Nel prodotto», nessuna tabella | passo della tabella (griglia 3 × 3) | tenuto | l'app fa la cosa vera: inserisce la tabella, il prototipo mostra solo l'avviso (il prototipo non inserisce la tabella) |
| 17 | «/tab 3x4» (comando rapido) | comando rapido | 3102-3103 | solo avviso «Nel prodotto»: 3 colonne e 4 righe | tabella di 4 colonne: il primo numero sono le righe | tenuto | l'app fa la cosa vera: la tabella c'è, e il primo numero sono le righe come nella griglia del passo (nel prototipo il primo numero sono le colonne) |
| 18 | «/riquadro» | voce Riquadro | 3133 | riquadro di tipo predefinito e avviso | passo della scelta del tipo, coi nomi in italiano (Nota, Consiglio, Informazione…) | tenuto | l'app fa la cosa vera: prima si sceglie il tipo, poi il riquadro c'è |
| 19 | «/compito» | voce Elenco di attività | 3133 | compito e avviso | compito | uguale | solo l'avviso |
| 20 | «/elenco puntato» | voce Elenco puntato | 3133 | elenco e avviso | elenco | uguale | solo l'avviso |
| 21 | «/codice» | voce Codice | 3133 | blocco di codice e avviso | passo della lingua, poi il blocco | tenuto | l'app fa la cosa vera: il blocco nasce con la sua lingua |
| 22 | «/formula» (blocco) | voce Formula | 3130 | blocco con il campo LaTeX a fuoco | blocco «$$» vuoto con il campo LaTeX a fuoco | uguale | un Annulla dopo l'altro tornano al «/formula» |
| 23 | «/formula in riga» | voce Formula in riga | 3129 | formula in riga con il campo a fuoco | formula in riga vuota con il campo a fuoco | uguale | voce «Formula in riga» (`$`) nel gruppo Codice e formule |
| 24 | «/link» (link a una nota) | voce Link a una nota | 3128 | scrive «[[» e apre l'elenco delle note | prima voce «Link a una nota»: scrive «[[]]» col cursore dentro e apre l'elenco delle note | uguale | la coppia si chiude come ogni «[[» scritto con la chiusura automatica accesa; il link Markdown resta la seconda voce |
| 25 | «/base» | voce Base | 3134 | solo avviso «Nel prodotto» | con la Base nel banco (`base=nota`) la prima voce è «Base», che crea una Base accanto alla nota; senza, Invio inserisce un elenco di attività | tenuto | l'app fa la cosa vera: crea la Base, il prototipo mostra solo l'avviso (il prototipo mostra solo l'avviso; il 21/11 il banco non aveva la Base) |
| 26 | «/colonne» | voce Colonne | 3134 | solo avviso «Nel prodotto» | inserisce le colonne | tenuto | l'app fa la cosa vera: inserisce le colonne, il prototipo mostra solo l'avviso |
| 27 | «/diagramma» | voce Diagramma | 3134 | solo avviso «Nel prodotto» | passo della scelta del tipo di diagramma | tenuto | l'app fa la cosa vera: il passo dei modelli, poi il diagramma |
| 28 | «/ripiegabile» | voce Ripiegabile | 3133 | elenco ripiegabile e avviso | blocco ripiegabile | uguale | solo l'avviso |
| 29 | «/citazione» | voce Citazione | 3133 | citazione e avviso | «> » | uguale | solo l'avviso |
| 30 | «/titolo 3» | voce Titolo 3 | 3133 | titolo 3 e avviso | «### » | uguale | solo l'avviso |
| 31 | «/data» (voce del menu) | voce Data | 3161 | apre il menu «@» con persone e date | scrive «@» e apre le proposte di persone e date | uguale | il banco non ha persone: solo le date del giorno e del giorno dopo |
| 32 | «/» in riga vuota: tessere e gruppi | tessere e gruppi | 3099-3116 | Attività, Titolo, Riquadro, Tabella, Base, Scheda | Attività, Titolo, Riquadro, Tabella, Base, Scheda | uguale | con le Basi accese (test `entries.test.ts`); la sonda, senza Base nel banco, legge Attività, Titolo, Riquadro, Tabella, Scheda, Puntato |
| 33 | «# » a inizio riga | regola di scrittura | 3179, 3185 | titolo 2 e avviso «è diventato Titolo 2» | Titolo 1 (H1) | tenuto | segue il Markdown: «#» è un titolo 1 (nel prototipo il Titolo 1 è un H2) |
| 34 | «## » a inizio riga | regola di scrittura | 3179 | titolo 2 e avviso | titolo 2 | uguale | solo l'avviso |
| 35 | «### » a inizio riga | regola di scrittura | 3179 | titolo 3 e avviso | titolo 3 | uguale | solo l'avviso |
| 36 | «- » a inizio riga | regola di scrittura | 3179 | elenco puntato e avviso | elenco puntato | uguale | solo l'avviso |
| 37 | «- [ ] » a inizio riga | regola di scrittura | 3179 | elenco puntato con «[ ]» nel testo | compito | tenuto | segue il Markdown: «- [ ]» è un compito; nel prototipo è un difetto (nel prototipo il trattino converte prima: il compito non si crea così) |
| 38 | «[] » a inizio riga | regola di scrittura | 3179 | compito e avviso | compito | uguale | - |
| 39 | «> » a inizio riga | regola di scrittura | 3179 | citazione e avviso | citazione | uguale | solo l'avviso |
| 40 | «1. » a inizio riga | nessuna regola | non c'è | resta testo | elenco numerato | tenuto | segue il Markdown: «1.» è un elenco numerato (solo nell'app) |
| 41 | «$» a inizio riga | regola del dollaro | 3190-3191 | formula in riga con il campo a fuoco | resta il dollaro; con «Il dollaro apre una formula» acceso, formula in riga con il campo a fuoco | tenuto | impostazione `editor.math.dollar`, spenta di serie: il dollaro si scrive anche nei prezzi e nelle valute (sonda 41b) |
| 42 | Invio a fine paragrafo | gestore di Invio | 4425-4430 | nuovo paragrafo | nuovo paragrafo | uguale | dal 29/11 (`ea09e6936`): Invio in un paragrafo apre un paragrafo nuovo, Maiusc Invio va a capo nello stesso (`blocks/enter.dom.test.ts`) |
| 43 | Invio a metà paragrafo | gestore di Invio | 4425-4430 | la coda passa nel paragrafo nuovo | la coda passa nel paragrafo nuovo | uguale | come la riga 42: la coda passa nel paragrafo nuovo |
| 44 | Invio in un elenco puntato | gestore di Invio | 4427 | nuovo elemento | nuovo elemento | uguale | - |
| 45 | Invio su una voce vuota di elenco | gestore di Invio | 4428 | torna paragrafo | torna testo | uguale | - |
| 46 | Invio in un compito | gestore di Invio | 4427 | nuovo compito | nuovo compito | uguale | - |
| 47 | Ctrl Invio spunta il compito | gestore di Ctrl Invio | 4424 | spunta e scrive la data del giorno | spunta e scrive [x] | tenuto | segue il Markdown e Obsidian: «[x]» senza data aggiunta nel testo (il prototipo aggiunge la data di completamento) |
| 48 | Backspace in testa a un titolo | gestore di Backspace | 4434 | torna paragrafo | toglie il segno del titolo | uguale | - |
| 49 | Backspace in testa a un paragrafo | gestore di Backspace | 4435-4438 | unisce con il precedente | unisce con il precedente | uguale | - |
| 50 | Backspace su una riga vuota | gestore di Backspace | 4436 | la riga va via | la riga va via | uguale | - |
| 51 | Tab in un elenco | nessun gestore: Tab nativo | non c'è | il cursore va al blocco successivo | rientra la voce | tenuto | come ogni editor di elenchi: Tab rientra la voce |
| 52 | Ctrl Alt 0: testo | tasti Ctrl Alt | 4404 | torna paragrafo | torna testo | uguale | - |
| 53 | Ctrl Alt 2: titolo 2 | tasti Ctrl Alt | 4404 | titolo 2 | titolo 2 | uguale | - |
| 54 | Ctrl Alt 1: titolo | tasti Ctrl Alt | 4404 | titolo 2 | titolo 1 | tenuto | il prototipo non ha il blocco titolo 1 (anche la sua voce «Titolo 1» fa un H2); l'app tiene l'H1 del Markdown, nella serie 1-2-3 e nel «/» |
| 55 | Ctrl Alt 3: titolo 3 | tasti Ctrl Alt | 4404 | titolo 3 | titolo 3 | uguale | - |
| 56 | Ctrl Alt 4: elenco di attività | tasti Ctrl Alt | 4404 | compito | compito | uguale | - |
| 57 | Ctrl Alt 5: elenco puntato | tasti Ctrl Alt | 4404 | elenco puntato | elenco puntato | uguale | - |
| 58 | Ctrl Alt 6 | tasti Ctrl Alt | non c'è | nessun effetto | elenco numerato | tenuto | solo nell'app e non fa danni: la serie Ctrl Alt continua con l'elenco numerato, e i menu lo dicono |
| 59 | Ctrl Alt 7: ripiegabile | tasti Ctrl Alt | 4404 | ripiegabile | ripiegabile | uguale | - |
| 60 | Ctrl Alt 8 | tasti Ctrl Alt | non c'è | nessun effetto | blocco di codice | tenuto | solo nell'app e non fa danni: la serie Ctrl Alt continua con il blocco di codice, e i menu lo dicono |
| 61 | Ctrl B grassetto sulla parola scelta | tasto nativo del campo | non c'è | grassetto | grassetto | uguale | il prototipo scrive tag, l'app asterischi |
| 62 | Ctrl I corsivo | tasto nativo del campo | non c'è | corsivo | corsivo | uguale | - |
| 63 | Ctrl U sottolineato | tasto nativo del campo | non c'è | sottolineato | sottolineato | uguale | - |
| 64 | Ctrl Maiusc X barrato | nessun gestore (il titolo del pulsante lo dice) | non c'è | nessun effetto | barrato | tenuto | solo nell'app e non fa danni: il pulsante del prototipo dice questa scorciatoia, l'app la esegue |
| 65 | Ctrl K con testo scelto | nessun gestore (la banda lo scrive) | non c'è | nessun effetto | apre «Inserisci un collegamento» | tenuto | l'app fa la cosa vera: la finestra «Collegamento» con le note, i «Crea» e gli indirizzi web; il prototipo non ha il tasto |
| 66 | Ctrl K senza testo scelto | nessun gestore | non c'è | nessun effetto | apre la finestra del collegamento | tenuto | come la riga 65: nella finestra si scrivono testo e destinazione |
| 67 | Ctrl Z annulla | annullamento del campo | non c'è | annulla una lettera: «Uno» diventa «Un» | annulla la parola intera | tenuto | CodeMirror raccoglie in un passo la parola scritta di seguito, come gli elaboratori di testo; una lettera alla volta è il comportamento base del campo del prototipo, non una scelta |
| 68 | Ctrl Y ripete | ripetizione del campo | non c'è | ripete: «Uno» | ripete: «Uno» | uguale | - |
| 69 | Ctrl Maiusc 8: elenco puntato | nessun gestore | non c'è | nessun effetto | elenco puntato | tenuto | solo nell'app e non fa danni: la scorciatoia dell'elenco puntato di Word e Google Documenti |
| 70 | Ctrl Maiusc 7: elenco numerato | nessun gestore | non c'è | nessun effetto | elenco numerato | tenuto | solo nell'app e non fa danni: la scorciatoia dell'elenco numerato di Word e Google Documenti |
| 71 | Selezionare testo mostra la minibarra | minibarra (`#minibar`) → `.mini-bar` | 3194-3206 | Trasforma, B, I, U, S, codice, collega, colore, commenta | gli stessi pulsanti | uguale | - |
| 72 | Minibarra: B grassetto | pulsante B | 3210 | grassetto | grassetto | uguale | - |
| 73 | Minibarra: I corsivo | pulsante I | 3210 | corsivo | corsivo | uguale | - |
| 74 | Minibarra: U sottolineato | pulsante U | 3210 | sottolineato | sottolineato | uguale | - |
| 75 | Minibarra: S barrato | pulsante S | 3210 | barrato | barrato | uguale | - |
| 76 | Minibarra: codice in riga | pulsante codice | 3211 | codice in riga | codice in riga | uguale | - |
| 77 | Minibarra: collega | pulsante collega | 3214, 3218 | menu con le note, in alto a sinistra della finestra | finestra «Inserisci un collegamento» | tenuto | la finestra «Collegamento» fa ciò che fa il menu del prototipo (note e «Crea») e in più cambia o toglie un link e accetta un indirizzo web; il menu del prototipo si apre nel posto sbagliato perché la sua ancora è già nascosta |
| 78 | Minibarra: colore | pulsante colore | 3215 | due file di colori: Testo e Sfondo | due file di colori: Testo e Sfondo | uguale | - |
| 79 | Minibarra: Trasforma | pulsante Trasforma | 3213 | menu del blocco: Trasforma in, Colore, Commenta, Duplica | menu del blocco: Trasforma in, Colore, Commenta, Duplica e il resto | uguale | dal 29/11 «Trasforma» apre il menu del blocco della selezione, lo stesso della maniglia (`blocks/menu-from.dom.test.ts`, `mini-bar.dom.test.ts`); con i blocchi spenti resta il menu «Trasforma in» |
| 80 | Minibarra: commenta | pulsante Commenta | 3216 | apre il commento sulla selezione | apre il commento sulla selezione | uguale | - |
| 81 | Selezione tolta: la minibarra si nasconde | selectionchange | 3201-3203 | si nasconde | si nasconde | uguale | - |
| 82 | Pannello del link: incolla un indirizzo https | voce «indirizzo web» | 3220 | link sul testo scelto | [testo](https://…) | uguale | forma diversa |
| 83 | Pannello del link: sceglie una nota | voce della nota | 3220 | link alla nota con il testo scelto | il clic sulla nota proposta riempie il campo («Si scriverà [[Benvenuto.md\|testo]]»), Applica la scrive | uguale | forma diversa; dal 2026-11-28 (ramo `fix/editor-gesti-menu`) l'elenco propone anche «Crea «Benv»», e Invio prima di scegliere scrive la prima nota proposta, «[[Benvenuto.md\|testo]]» |
| 84 | Pannello del link: Esc | tasto Esc | 4391 | chiude, il testo resta | chiude, il testo resta | uguale | - |
| 85 | Pannello del link: scrive per filtrare | campo di ricerca | 3220 | elenco filtrato (vuoto per «sint») | elenco filtrato dal vault | uguale | dati diversi |
| 86 | Pannello del link: pulsante Annulla | nessun pulsante | non c'è | non c'è | chiude senza inserire | tenuto | solo nell'app e non fa danni: un'uscita esplicita oltre a Esc |
| 87 | Link: Alt Invio apre il link | tasti Alt Invio sul link | non c'è (la banda, riga 2531, lo promette) | nessun effetto | apre la sbirciata: «Apri qui», «A lato» | tenuto | solo nell'app e non fa danni: la banda del prototipo promette Alt Invio, l'app lo esegue |
| 88 | Link: Alt clic (sbirciata) | clic con Alt sul link (`#peek`) | 3290 | apre la sbirciata: «Apri qui», «A lato» | apre la sbirciata: «Apri qui», «A lato» | uguale | - |
| 89 | Link: Ctrl sopra il link (anteprima) | anteprima sul link (`#hovercard`) | 3292-3297 | scheda con il testo della nota | scheda con «Apri», «Di fianco», «Nuova linguetta» e il testo | uguale | pulsanti diversi |
| 90 | «[[» apre l'elenco delle note | trigger «[[» | 3189, 3173 | elenco di sei note | note del vault; chiude da sé le parentesi [[]] | tenuto | le parentesi chiuse da sé sono quelle di CodeMirror e di Obsidian: il link resta intero anche se si lascia l'elenco |
| 91 | «[[bib» filtra | filtro | 3174 | Biblioteca civica e «Crea «bib»» | «Crea «bib»» nella cartella delle note nuove; nessuna nota, perché il vault del banco non ha «bib» | uguale | la Biblioteca civica è una nota del vault del prototipo |
| 92 | «[[» con Invio sulla nota | scelta della voce | 4384, 3174 | nessun link: errore nella pagina e a capo | inserisce [[Live]], la prima nota proposta; Invio battuto prima delle proposte non va più a capo: chiede le proposte | tenuto | difetto del prototipo: l'app inserisce la nota. Corretto il 28/11: prima Invio entro 150 ms andava a capo dentro «[[ ]]» (`link-enter.dom.test.ts`) |
| 93 | «[[» con clic su una nota | clic sulla voce | 3174 | nessun link: errore nella pagina | inserisce il link alla nota cliccata ([[Live]]) | tenuto | difetto del prototipo: l'app inserisce il link alla nota cliccata |
| 94 | «[[Zeta» (nome nuovo) | voce Crea | 3174 | «Crea «Zeta» nella cartella delle note nuove» | «Crea «Zeta» nella cartella delle note nuove» | uguale | Corretto il 28/11 (`newNoteCompletion`); «Crea» manca se una nota ha già quel nome |
| 95 | «[[Zeta» con Invio | scelta della voce Crea | 3174 | nessun link: errore e a capo | scrive [[Zeta]], il cursore va dopo «]]», e crea la nota | tenuto | difetto del prototipo (errore e a capo). Corretto il 28/11: prima «]]» andava alla riga dopo; Invio nel link aperto non va mai a capo (`link-enter.dom.test.ts`) |
| 96 | «[[^^» cerca i blocchi | ricerca di blocchi | 3174 | solo «Crea «^^»»: nessun blocco | nessuna proposta | tenuto | «[[^^» aspetta una parola da cercare nei blocchi (riga 97); il «Crea «^^»» del prototipo creerebbe una nota chiamata «^^» |
| 97 | «[[^^tema» cerca i blocchi | ricerca di blocchi | non c'è | solo «Crea»: il prototipo non cerca i blocchi | blocchi del vault, per esempio «Sintassi di Fub» | tenuto | solo nell'app e non fa danni: il prototipo non cerca i blocchi |
| 98 | «[[#» cerca i titoli | ricerca di titoli | 3174 | solo «Crea «#»» | etichette del vault (#banco…) e il titolo «Nota di prova» | tenuto | l'app propone etichette e titoli insieme: dopo «#» servono tutti e due |
| 99 | Esc sul completamento dei link | tasto Esc | 4391 | chiude, «[[» resta | chiude, «[[]]» resta | uguale | - |
| 100 | «@» in riga vuota | trigger «@» | 3188, 3161 | quattro persone e le date del giorno e di domani | le persone, poi il giorno stesso, domani e venerdì; sul banco, senza persone, solo le date | uguale | come la riga 13: persone, poi il giorno stesso, domani e venerdì, poi «Nuova»; sul banco senza persone si vedono le date |
| 101 | «@» dopo uno spazio | trigger «@» | 3188 | come sopra | come sopra | uguale | come la riga 100 |
| 102 | «mail@» (attaccato a una parola) | trigger «@» | 3188 | nessun menu | nessun menu | uguale | - |
| 103 | «@an» filtra le persone | filtro persone | 3163 | Anna Bianchi e «Nuova persona» | Anna Bianchi e «Nuova persona «an»», con le persone nel vault | uguale | dal 29/11 le persone vengono prima: con «Anna Bianchi» nel vault, lei e poi «Nuova persona «an»» (`mention.test.ts`); il banco non ha persone |
| 104 | «@an» con Invio su una persona | scelta della voce | 3165 | nessun inserimento: errore e a capo | crea Persone/an e il link | tenuto | difetto del prototipo: l'app crea la persona e il link |
| 105 | «@an» con clic su una persona | clic sulla voce | 3165 | nessun inserimento: errore | non c'è una persona da scegliere | non provabile sul banco | il vault del banco non ha persone |
| 106 | «@domani» con Invio | scelta della data | 3166 | nessun inserimento: errore e a capo | link alla nota giornaliera | tenuto | difetto del prototipo: l'app scrive il link alla nota giornaliera |
| 107 | «@domani» in un compito | scelta della data nel compito | 3166 | nessun inserimento: errore | link alla giornaliera; la scadenza 📅 è nella lista | tenuto | difetto del prototipo: l'app scrive il link e offre la scadenza 📅 |
| 108 | «@Zeta» (persona nuova) con Invio | voce Nuova persona | 3167 | nessuna persona creata: errore | crea Persone/Zeta e il link | tenuto | difetto del prototipo: l'app crea la persona e il link |
| 109 | Esc sul menu «@» | tasto Esc | 4391 | chiude, «@» resta | chiude, «@» resta | uguale | - |
| 110 | «@venerdì» | parseWhen | 2461-2474 | venerdì 13 novembre 2026 e nuova persona | venerdì prossimo e nuova persona | uguale | data diversa per l'orologio |
| 111 | «@20 marzo» | parseWhen | 2469 | 20 marzo 2027, il prossimo | 20 marzo 2026 e 20 marzo 2027 | tenuto | le due date lasciano collegare anche la nota giornaliera passata; il prototipo offre solo la prossima |
| 112 | «@fra due settimane» | parseWhen | 2467 | data a 14 giorni | data a 14 giorni | uguale | - |
| 113 | «@» con la parola del giorno corrente | parseWhen | 2463 | il giorno fissato: 9 novembre 2026 | il giorno del banco, la data della prova | uguale | data diversa per l'orologio |
| 114 | «@20/3» | parseWhen | 2470 | 20 marzo 2026 e nuova persona | 20 marzo 2026 e 20 marzo 2027 | uguale | dal 29/11 «@20/3» come «@20 marzo»: il 20 marzo di quest'anno e quello dell'anno dopo (`dates.test.ts`, `mention.test.ts`), come la riga 111 |
| 115 | «@2027-03-20» | parseWhen | 2472 | 20 marzo 2027 | 20 marzo 2027 | uguale | - |
| 116 | «@prossimo martedì» | parseWhen | 2465 | martedì della settimana dopo | martedì della settimana dopo | uguale | data diversa per l'orologio |
| 117 | Barra: annulla | pulsante Annulla | 3417 | annulla una lettera: «Uno» diventa «Un» | annulla la parola intera | tenuto | come Ctrl Z (riga 67) |
| 118 | Barra: ripeti | pulsante Ripeti | 3417 | ripete | ripete | uguale | - |
| 119 | Barra: stile del paragrafo (menu) | pulsante stile | 3412 | sei voci con scorciatoie Ctrl Alt | sei voci con scorciatoie Ctrl Alt, e «Altri titoli›» | uguale | dal 29/11 in Scrittura le voci dicono la serie Ctrl Alt del prototipo (`transform-chords.dom.test.ts`); l'app ha in più «Altri titoli›», per i titoli da 4 a 6 |
| 120 | Barra: stile, scelta di Titolo 2 | voce del menu | 3412 | titolo 2 | titolo 2 | uguale | - |
| 121 | Barra: grassetto con testo scelto | pulsante B | 3418 | grassetto | grassetto | uguale | - |
| 122 | Barra: grassetto senza testo scelto | pulsante B | 3418 | avviso «Seleziona del testo…» | scrive «`<strong></strong>`» nel testo | tenuto | come Word: senza testo scelto il grassetto si apre vuoto e si scrive dentro; se il cursore esce senza scrivere, la coppia vuota sparisce e il testo resta com'era |
| 123 | Barra: corsivo con testo scelto | pulsante I | 3418 | corsivo | corsivo | uguale | - |
| 124 | Barra: barrato (barra completa) | pulsante S | 3418 | barrato | pulsante «Barrato» nella barra completa: barrato | uguale | c'era già nell'app vera (`fub.formatting` lo dichiara, `format-bar.test.ts`); mancava solo nella barra finta del banco, che dal 29/11 lo ha con `toolbar=completa`. Come nel prototipo, la barra compatta non lo ha |
| 125 | Barra: codice in riga (barra completa) | pulsante codice | 3421 | solo avviso «Nel prodotto» | codice in riga | tenuto | l'app fa la cosa vera: il prototipo mostra solo l'avviso |
| 126 | Barra: collega senza testo scelto | pulsante Link | 3419 | avviso «Seleziona il testo da collegare» | apre la finestra «Collegamento»: testo e destinazione | tenuto | dal 29/11 il pulsante apre la finestra «Collegamento», come Ctrl K: senza testo scelto ci si scrivono testo e destinazione (`format-bar.test.ts`); il prototipo mostra solo un avviso. In Sorgente fa il wikilink, come Ctrl K |
| 127 | Barra: collega con testo scelto | pulsante Link | 3419 | menu delle note | apre la finestra «Collegamento» con le note | tenuto | dal 29/11 il pulsante apre la finestra «Collegamento» con le note, come la minibarra (riga 77) e Ctrl K (`format-bar.test.ts`) |
| 128 | Barra: elenco puntato | pulsante elenco | 3420 | elenco puntato | elenco puntato | uguale | - |
| 129 | Barra: elenco di attività | pulsante compito | 3420 | compito | compito | uguale | - |
| 130 | Barra: citazione (barra completa) | pulsante citazione | 3420 | citazione | citazione | uguale | - |
| 131 | Barra: tabella (barra completa) | pulsante tabella | 3421 | solo avviso «Nel prodotto» | tabella di due colonne, dal menu «Altri strumenti» | tenuto | l'app fa la cosa vera: il prototipo mostra solo l'avviso |
| 132 | Barra: Inserisci (menu dei blocchi) | pulsante Inserisci | 3423-3426 | menu «Cerca un blocco» con i blocchi del «/» | menu «Cerca un blocco» con i blocchi | uguale | stesse sezioni, voci diverse |
| 133 | Barra: Inserisci, scelta di Titolo 2 | voce del menu | 3425 | titolo 2 | titolo 2 | uguale | - |
| 134 | Barra del compito: Scadenza | pulsante Scadenza | 3413 | calendario con le scelte rapide per il giorno, domani e la settimana, il mese, Togli la data | il calendario `.dp`: il campo che capisce le parole, le scelte rapide (il giorno stesso, domani, fra una settimana, venerdì), il mese, «Togli la data» e «Aggiungi l'ora»; il giorno scelto scrive `📅 AAAA-MM-GG` in fondo al compito, o al posto di quella che c'è | uguale | dal 2026-11-28 (ramo `fix/editor-gesti-menu`); «Aggiungi l'ora» apre il promemoria sullo stesso giorno, perché la scadenza di Tasks non ha ora (il prototipo mostra solo un avviso) |
| 135 | Barra del compito: Promemoria | pulsante Promemoria | 3413 | calendario con l'ora | calendario del promemoria | uguale | l'ora non è stata provata nell'app |
| 136 | Barra del riquadro: tipo | pulsante del tipo | 3414 | cinque tipi con nomi in italiano: Consiglio, Nota, Attenzione, Domanda, Fatto | gli stessi cinque tipi, in italiano e nello stesso ordine; il pulsante e la pastiglia dicono «Nota»; un tipo di Obsidian fuori dai cinque (per esempio `[!bug]`) si legge in italiano («Errore») e resta in cima | uguale | dal 2026-11-28 (ramo `fix/editor-gesti-menu`); il file tiene la parola di Obsidian; le emoji davanti ai nomi non ci sono, il menu dell'app ha icone e non glifi |
| 137 | Barra del riquadro: Ripiegabile | pulsante Ripiegabile | 3415 | solo avviso che spiega il «+» | scrive «+» nel tipo: il riquadro si ripiega | tenuto | l'app fa la cosa vera: il riquadro diventa ripiegabile; il prototipo spiega soltanto il «+» |
| 138 | Barra della tabella: Riga | pulsante Riga | non c'è | aggiunge la riga e la mette a fuoco | aggiunge una riga | uguale | conteggio e schermata |
| 139 | Barra della tabella: Ordina | pulsante Ordina (`#tb-sort`) | 3723 | ordina subito in crescente, sulla colonna della cella scelta | apre il menu: «Dalla A alla Z», «Dalla Z alla A» | tenuto | l'app offre le due direzioni; il prototipo ordina solo dalla A alla Z |
| 140 | Barra della Base: A tutta pagina | pulsante (contesto Base) | 3415 | solo avviso «Apre «Opere.base»…» | con la Base nella nota (`base=nota`), «A tutta pagina» apre Opere.base in una linguetta | tenuto | l'app fa la cosa vera; il prototipo mostra solo l'avviso |
| 141 | Barra del foglio: Apri, Mostra come | pulsanti (contesto Foglio) | 3415 | solo avvisi | la barra si raccoglie in «Altri strumenti»: Apri, Attiva, Annota, Mostra come, Larghezza, Affianca, Stacca come tabella, Togli dalla nota | tenuto | l'app fa la cosa vera; il prototipo mostra solo avvisi; scena con `workbook=1` |
| 142 | Barra della trasclusione: Apri l'origine | pulsante (contesto Trasclusione) | 3415 | solo avviso | «Apri l'origine» apre Benvenuto nello stesso riquadro | tenuto | l'app fa la cosa vera; il prototipo mostra solo l'avviso |
| 143 | Banda: riga vuota | suggerimenti base | 2524, 2547 | «/ inserisce un blocco · @ persone e date · Ctrl O cerca o esegue · Esc seleziona il blocco» | la stessa frase, con Ctrl+O | fuori dal lavoro | la banda è fuori dal foglio della cornice; il 21/11: uguale, solo la forma del tasto |
| 144 | Banda: testo scelto | suggerimenti del testo | 2527, 3205 | «Ctrl B Ctrl I · Ctrl K collega · Ctrl Alt M commenta» | «Ctrl+B grassetto · Ctrl+I corsivo · Ctrl+K collega» | fuori dal lavoro | la banda è fuori dal foglio della cornice; il 21/11: diverso, parole diverse |
| 145 | Banda: dentro un compito | suggerimenti del compito | 2528, 3404 | «Ctrl Invio spunta · una data scritta con @ diventa la scadenza · Tab rientra» | «Ctrl+Enter spunta · @ una data diventa la scadenza · Tab rientra» | fuori dal lavoro | la banda è fuori dal foglio della cornice; il 21/11: uguale, solo la forma |
| 146 | Banda: menu «/» aperto | suggerimenti del «/» | 2532, 3153 | «↑↓ scegli · ↵ metti · Tab gruppo dopo · Esc lascia il testo · Ctrl / tutti i comandi» | «↑↓ scegli · Enter metti · Tab gruppo dopo · Esc lascia il testo · Ctrl+/ tutti i comandi» | fuori dal lavoro | la banda è fuori dal foglio della cornice; il 21/11: uguale, solo la forma |
| 147 | Banda: passaggio su un link | suggerimenti del link | 2531, 3297 | «Ctrl sopra un link: l'anteprima · Alt clic: la sbirciata · Alt Invio lo apre» | «Ctrl sopra il link: l'anteprima · Alt+Enter lo apre» | fuori dal lavoro | la banda è fuori dal foglio della cornice; il 21/11: diverso, manca «Alt clic: la sbirciata» |
| 148 | Ctrl E: lettura | modo lettura | 4402, 4113 | passa alla lettura | passa alla lettura | uguale | il testo della banda in lettura non è stato confrontato |
| 149 | Esc seleziona il blocco | gestore di Esc | 4397-4398 | seleziona il blocco | seleziona il blocco (un blocco scelto) e mostra la minibarra | uguale | il 21/11 selezionava solo il testo della riga |
| 150 | Avviso dopo un inserimento dal «/» | avviso (`#toast`) | 2513-2520, 3133 | avviso con il testo e la scorciatoia | avviso «Elenco di attività» al posto della riga vuota. Senza menu: `- [ ]` | uguale | c'era già dal 28/11 (righe 10 e 11, `slash-gesti.dom.test.ts`); la misura del 28/11 era di prima |

## Riassunti

- Uguali: 95.
- Diversi: 0.
- Tenuti di proposito: 49.
- Mancanti nell'app: 0.
- Non provabili sul banco: 1.
- Fuori dal lavoro: 5.
- Totale dei gesti: 150.

Non provabile sul banco, con il motivo: il clic su una persona da «@» (il vault del banco non ha persone).

## I cinque più visibili per chi scrive

1. **Corretto il 28/11: Invio chiudeva male un link nuovo.** Con «[[Zeta» e Invio l'app andava a capo dentro il link (tabella, n. 95, e n. 92 prima delle proposte). Ora Invio sceglie la voce, «Crea «Zeta»» o chiude il link.
2. **Corretto: Invio non faceva un paragrafo nuovo.** Ora Invio apre un paragrafo nuovo e Maiusc Invio va a capo nello stesso, come nel prototipo (tabella, n. 42 e 43).
3. **Grassetto senza testo scelto, tenuto.** Il pulsante B apre una coppia vuota in cui scrivere, come Word (tabella, n. 122): se il cursore esce senza scrivere, la coppia sparisce. Il prototipo mostra un avviso.
4. **Corretto il 28/11: tipi di riquadro in inglese.** Ora il menu del riquadro ha i cinque tipi del prototipo, in italiano: Consiglio, Nota, Attenzione, Domanda, Fatto (tabella, n. 136).
5. **Corretto il 28/11: scadenza del compito.** Ora il pulsante Scadenza apre il calendario, come il prototipo (tabella, n. 134).

## Difetti del prototipo emersi dalla prova

Sono nella tabella, con l'esito «tenuto» e la nota. In sintesi:

- Invio o clic su una voce di «[[» e di «@» non inserisce nulla e lascia un errore nella pagina (`Cannot read properties of null`): il menu si chiude prima che la voce legga il suo punto di inserimento.
- Digitare `- [ ] ` crea un elenco con «[ ]» nel testo, non un compito.
- Ctrl Maiusc X, Ctrl K e Alt Invio non fanno nulla, anche se la banda o il pulsante li scrivono.
- Sette casi provati mostrano solo l'avviso «Nel prodotto» e non inseriscono niente: le voci del «/» tabella, tabella 3×4, base, colonne e diagramma, e i pulsanti codice in riga e tabella della barra.
- Il pannello del link della minibarra si apre in alto a sinistra della finestra, perché la sua ancora è già nascosta.
- «[[^^» non cerca i blocchi: propone solo «Crea».
