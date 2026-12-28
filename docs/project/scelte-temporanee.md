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
  funzione intera, senza rifare sul PC di prova le suite che la CI rifà
  (salvo, dal 2026-12-22, i test del client tutti insieme, una volta prima di
  ogni invio che tocca il client: 2–4 minuti contro un giro di CI in più); le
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
- **Per un po' solo manutenzione:** lavorano al massimo due agenti, sulla
  storia dei commit e sulla pulizia del codice: uno legge ogni file uno per uno
  (difetti, codice da accorciare o riusare, coerenza dell'interfaccia), l'altro
  applica. Alla lettura partecipa anche Gemini (`agy`), e ogni sua voce si
  ricontrolla. Una modifica che lascia lo stesso risultato si fa senza
  chiedere; una che si vede si propone al manutentore, con il prima e il dopo.
  I file `.odt`, il restauro grafico dell'editor delle note e il resto della
  coda aspettano il suo via; le PR già aperte o pronte si chiudono. Dal
  2026-12-23.
- **Gemini scrive quando serve** (`agy`, modello Neon, effort alto), un lavoro
  alla volta, e per ora nessun subagente Opus. Chi guida gli dà passi piccoli con
  istruzioni complete, perché tende a essere approssimativo; lancia lui le
  prove, legge ogni modifica e ricontrolla ogni segnalazione nel codice.
  Gemini scrive solo nella cartella del suo lavoro e non esegue comandi. Le
  debolezze di sicurezza non corrette e i dati personali non entrano nelle sue
  istruzioni. La sua quota va usata tutta, in lavori utili, prima che si
  rinnovi: oltre a scrivere rilegge le correzioni già scritte, anche più letture
  insieme, perché non toccano i file. Finché vale, sospende la riga qui sotto.
  Dal 2026-12-27, la quota intera dal 2026-12-28.
- **Al più tre subagenti insieme**, riletture comprese; quali avviare, e come,
  lo sceglie l'agente. Restano fino a cinque lavori aperti (`FUB_MAX_AREE`),
  perché erano già cominciati: finiti quelli il limite torna a tre, togliendo
  la variabile dalle impostazioni della macchina. Prende il posto dei due
  subagenti della mattina. Dal 2026-12-23.
- **Una sessione sola:** mai due sessioni insieme sul progetto. Confermato il
  2026-12-21. In parallelo lavorano soltanto i subagenti di una sessione
  avviata con `/fub-orchestrator` ([decisioni.md](decisioni.md)).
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
- **Un'eccezione per l'avviso di sicurezza su `zbus`** (RUSTSEC-2026-0724) in
  `deny.toml`: su Linux un altro programma della stessa sessione può bloccare
  le notifiche e i collegamenti che si aprono nell'app già avviata; i dati non
  c'entrano. La versione corretta è la 6.9.0, che `tauri-plugin-single-instance`
  e `notify-rust` non usano ancora, e senza l'eccezione nessuna PR si unisce.
  Si toglie, con questa riga, appena le due librerie passano a `zbus` 6.9.0 o
  successiva. Dal 2026-12-28.
