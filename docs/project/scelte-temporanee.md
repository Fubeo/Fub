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
- **Lavoro in squadra sospeso:** niente orchestratore, coder o progettista;
  una sessione sola porta il lavoro con `/fub-coder`. Dal 2026-12-17.
- **Lavoro nuovo fermo:** le PR aperte e la coda di [TODO.md](../TODO.md)
  aspettano che il manutentore dica di riprendere; intanto entra soltanto ciò
  che chiede. Dal 2026-12-19.
