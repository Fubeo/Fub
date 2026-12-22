# Scelte temporanee

Le scelte del manutentore che valgono «per ora», «finché non dico altro», di
qualunque tipo: una pausa, un modo di lavorare («usa tre subagenti alla
volta»), una priorità, un limite. Si tengono come [TODO.md](../TODO.md): una
riga per scelta, aggiunta nella prima PR dopo che il manutentore l'ha detta,
tolta quando la revoca. Finché la riga c'è, la scelta vince sulle regole di
partenza di `AGENTS.md`, delle skill e di [decisioni.md](decisioni.md).

Ogni riga dice la scelta, il motivo, da quando vale e, se serve, come si torna
indietro. Una scelta che diventa definitiva passa in `decisioni.md`; quando
finisce, la PR che rimette le cose a posto toglie la riga. Le domande che
aspettano il manutentore stanno in [domande-aperte.md](domande-aperte.md).

- **Meno giri per la stessa qualità:** le foto del banco si rifanno a fine
  area e non a ogni PR; Windows lo prova `main` e non le PR; una PR porta una
  funzione intera, senza rifare sul PC di prova le suite che la CI rifà; le
  rifiniture che usando l'app non si notano si raccolgono a fine area. Motivo:
  in due settimane 109 PR su 311 non toccavano il codice dell'app, e la
  mediana era di 31 righe. Restano a ogni PR le prove su salvataggi, dati e
  sicurezza, e l'app vera a fine area. Si rivede coi numeri della telemetria
  dal 2026-12-28; si torna indietro con le condizioni dei job `visual`, `test`
  e `librerie-runtime` di `ci.yml`. Dal 2026-12-21.
- **In pausa il cambio del motore PDF** (T27, T28 e da T33 a T50 del piano del
  PDF) **e la barra fluttuante** (tutto il suo piano): prima di riprenderli
  l'agente propone al manutentore una versione più corta dei due piani, con
  ciò che del motore nuovo si può avere anche con quello di oggi. Dal
  2026-12-21.
- **Una sessione sola, niente lavoro in parallelo:** confermato il 2026-12-21.
- **Il telefono in pausa nella CI:** `mobile.yml` (l'APK Android e
  l'emulatore) gira soltanto a mano e non salva cache, perché l'interfaccia
  del telefono fatta finora non piace al manutentore, che la rifarà da capo.
  Per lo stesso motivo il banco visivo non ne tiene foto (`photoLights` in
  `bench/scene/foto.mjs`; il contrasto e la tastiera la guardano ancora).
  Le sue due cache occupavano 3,6 dei 10 GB del repository. Si torna indietro
  come dice la testa di `mobile.yml`. Dal 2026-12-18.
- **macOS e iOS in pausa:** nessuna PR li aspetta; una corsa alla settimana
  in `macos-in-pausa.yml`. Il ritorno è descritto nell'[ADR
  0245](../decisions/0245-macos-e-ios-in-pausa.md). Dal 2026-11-16.
- **Fino a 3 subagenti insieme**, Opus con ragionamento medio: leggono e
  ricontrollano, non scrivono. Il codice, le scelte e gli invii restano a una
  sessione sola, che li guida come dice la skill `fub-orchestrator`. Dal
  2026-12-22; prende il posto del «lavoro in squadra sospeso» del 17 dicembre.
