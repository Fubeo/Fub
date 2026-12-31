# Domande aperte

Le domande fatte al manutentore e ancora senza risposta, tenute come
[TODO.md](../TODO.md): una riga per domanda, aggiunta nella prima PR dopo che
è stata fatta. Ogni riga dice la domanda, le strade, quella consigliata e cosa
resta fermo nell'attesa. Alla risposta la riga se ne va: in
[decisioni.md](decisioni.md) se la scelta è definitiva, in
[scelte-temporanee.md](scelte-temporanee.md) se vale per ora.

- **sccache nella CI di Windows.** Su Windows la compilazione è 26 dei 33 min
  di ogni parte dei test, perché la cache di oggi tiene solo le librerie
  esterne. Le strade: (A2) sccache al posto della cache di oggi, nello stesso
  spazio, come prova misurata; (B) sccache su un archivio esterno, con un
  account e una chiave segreta; (C) lasciare così. Consigliata: C, da quando
  le PR non aspettano più Windows. Chiesta il 2026-12-17.
- **Il telefono nel piano dei documenti:** la parte sul computer di «Il foglio
  stretto e al telefono» è fatta; i gesti del dito e lo schermo del telefono
  no, perché la sua interfaccia si rifà da capo. Le strade: riprenderli con
  l'interfaccia nuova; toglierli dal piano. Consigliata: riprenderli allora.
  Chiesta il 2026-12-18. Vale anche per l'editor delle note
  ([#555](https://github.com/Fubeo/Fub/issues/555)): il suo prototipo rimanda
  il telefono a un piano a sé e non descrive i gesti del dito, che nessuno ha
  ancora provato. Chiesta il 2026-12-22.
- **Le attività e le foto del banco fuori dal repository.** L'elenco di
  `docs/TODO.md` può passare alle issue di GitHub, e le foto del banco visivo
  (gran parte dei 2 GB della storia) a Git LFS o a un altro repository. Le
  strade: spostare le foto e tenere l'elenco; spostare tutti e due; lasciare
  così. Consigliata: lasciare così finché il peso non rallenta il lavoro.
  Chiesta il 2026-12-19.
- **L'anteprima del banco su `main`:** l'anteprima che il manutentore usa
  sulla porta 1432 gira da un ramo suo; riportarla su `main` o lasciarla lì.
- **CodeRabbit:** sulle PR scrive solo che salta la lettura (il repository
  ha meno di 10 stelle). Le strade: toglierlo; chiedergli la lettura sulle
  PR che toccano salvataggi, formati su disco, contratti e sicurezza.
- **Rami fermi su GitHub con lavoro che `main` non ha:** `porta/a1-in-main`
  (fermo da fine novembre, l'interfaccia delle ricette del piano A1) e il
  piano `piano/a1-base-per-ai`, con i passi tutti fatti. Le strade: tenerli;
  chiuderli. Chiesta il 2026-12-17.
- **Le animazioni rimaste** quando si divide o si chiude un riquadro, si apre
  un cassetto o la linguetta scorre al suo posto: tenerle o toglierle anche
  quelle. Chiesta il 2026-12-11.
- **Riavvio da solo della sessione dell'agente:** quando il lavoro resta fermo
  arriva un avviso sul desktop, ma la sessione la riapre il manutentore. Le
  strade: lasciare così; farla ripartire da sola, con il rischio di due
  sessioni sugli stessi rami e di lavoro senza nessuno davanti. Consigliata:
  lasciare così. Chiesta il 2026-12-19.
- **Una sessione nuova quando finisce il nuovo editor dei documenti.** La
  scelta del 19 dicembre è una sessione nuova per ogni area, ma l'agente non
  può aprirla da sé. Le strade: fermarsi alla fine dell'area e avvisare, con
  il lavoro fermo finché il manutentore non scrive `/clear` e poi
  `/fub-coder`; andare avanti nella stessa, che a ogni passo rilegge circa
  118 mila token. Consigliata: fermarsi e avvisare. Chiesta il 2026-12-21.
- **L'anteprima di uno spazio di lavoro nel lanciatore:** il prototipo
  approvato disegna i riquadri dello spazio scelto accanto all'elenco; il
  componente c'è (`renderWorkspaceCard`), ma niente lo mostra. Le strade:
  montarlo; toglierlo. Consigliata: montarlo. Chiesta il 2026-12-29.
- **Le versioni vecchie di un sito pubblicato** crescono senza un tetto: la
  pulizia è scritta (`prune_versions` in `publish/site.rs`) ma nessuno la
  chiama. Le strade: tenere le ultime N, con un'impostazione; tenerle tutte.
  Consigliata: le ultime 20, scelta da impostazione. Chiesta il 2026-12-29.
- **L'accento rosso e i colori d'errore:** con un accento rosso le aggiunte e
  le cancellazioni delle revisioni, e i link buoni e rotti, hanno quasi lo
  stesso colore. Le strade: allontanare la tinta dei segni d'errore, come già
  fa lo stato; lasciare così. Consigliata: allontanarla, con le foto di prima e
  dopo. Chiesta il 2026-12-29.
- **Il lavoro fermo sull'editor delle note** (cartella `editor-note-live`):
  riprenderlo dalle modifiche non salvate e unirlo a controlli verdi, o
  lasciarlo fermo. Consigliata: riprenderlo, perché diversi difetti veri
  dell'editor stanno nei suoi file; dopo, il restauro grafico o i file ODT.
  Chiesta il 2026-12-31.
