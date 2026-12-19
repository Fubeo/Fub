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
  account e una chiave segreta; (C) lasciare così. Consigliata: A2. Ferma
  nell'attesa: la riga «CI su Windows» di TODO.md. Chiesta il 2026-12-17.
- **I compiti del telefono nel piano dei documenti** (T23 «Le schede e il
  telefono», T44 «Il foglio stretto e al telefono»), ora che l'interfaccia
  del telefono si rifà da capo. Le strade: fare solo la parte del desktop e
  lasciare quella del telefono; toglierli dal piano. Consigliata: solo il
  desktop. Chiesta il 2026-12-18.
- **Meno controlli sulle PR, tutti su `main`.** Con più PR aperte la CI
  aspetta le macchine libere. Le strade: (A) su una PR solo i controlli
  dell'area toccata (una PR che cambia solo l'interfaccia salta i test di Rust
  che non la leggono, LibreOffice e la WebView), la serie completa su `main` e
  di notte, con il rischio che un difetto si veda dopo l'unione; (B) lasciare
  ogni controllo su ogni PR. Consigliata: A. Chiesta il 2026-12-19.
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
- **Segnalare a WordCraft** i difetti trovati nel loro motore: vuol dire
  scrivere nel loro progetto a nome di Fub. Chiesta il 2026-12-14.
