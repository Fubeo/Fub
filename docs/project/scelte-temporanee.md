# Scelte temporanee e domande aperte

Le scelte del manutentore che valgono «per ora» e le domande che aspettano
la sua risposta, tenute come [TODO.md](../TODO.md): una riga per voce,
aggiunta quando nasce e tolta quando si chiude. Le scelte definitive stanno in
[decisioni.md](decisioni.md).

- **Scelte temporanee:** ogni scelta che vale finché il manutentore non dice
  altro, di qualunque tipo: una pausa, un modo di lavorare («usa tre
  subagenti alla volta»), una priorità, un limite. Finché la riga c'è, vince
  sulle regole di partenza di `AGENTS.md`, delle skill e di `decisioni.md`.
  Ogni riga dice la scelta, il motivo, da quando vale e, se serve, come si
  torna indietro. Quando la scelta diventa definitiva passa in
  `decisioni.md`; quando finisce, la PR che rimette le cose a posto toglie la
  riga.
- **Domande aperte:** le domande fatte al manutentore e ancora senza
  risposta. Ogni riga dice la domanda, le strade, quella consigliata e cosa
  resta fermo nell'attesa. Una domanda entra qui nella prima PR dopo che è
  stata fatta. Alla risposta la riga se ne va: in `decisioni.md` se la
  scelta è definitiva, fra le scelte temporanee se vale per ora.

## Scelte temporanee

- **Il telefono in pausa nella CI:** `mobile.yml` (l'APK Android e
  l'emulatore) gira soltanto a mano e non salva cache, perché l'interfaccia
  del telefono fatta finora non piace al manutentore, che la rifarà da capo.
  Le sue due cache occupavano 3,6 dei 10 GB del repository. Si torna indietro
  come dice la testa di `mobile.yml`. Dal 2026-12-18.
- **macOS e iOS in pausa:** nessuna PR li aspetta; una corsa alla settimana
  in `macos-in-pausa.yml`. Il ritorno è descritto nell'[ADR
  0245](../decisions/0245-macos-e-ios-in-pausa.md). Dal 2026-11-16.
- **Lavoro in squadra sospeso:** niente orchestratore, coder o progettista;
  una sessione sola porta il lavoro con `/fub-coder`. Dal 2026-12-17.

## Domande aperte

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
