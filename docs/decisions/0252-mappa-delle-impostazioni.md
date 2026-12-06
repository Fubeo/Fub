# 0252 — La mappa delle impostazioni nel client e lo specchio dell'host

- **Stato:** accolta
- **Area:** interfaccia / contratto

## Contesto

Lo schema delle impostazioni (chiavi, tipi, valori predefiniti, limiti,
visibilità macchina/vault e testi tradotti) appartiene all'host (`fub-host` e
feature ufficiali). La presentazione nelle pagine delle Impostazioni (gruppi,
pagine, sezioni, forma del controllo e anteprima dal vivo) appartiene invece
alla shell del client.

## Decisione

1. La mappa di presentazione risiede nel client (`apps/client/src/panels/settings-layout.ts`
   e `settings-layout-pagine.ts`), separata dallo schema dell'host.
2. Un test specchio (`crates/fub-host/tests/settings_keys_mirror.rs`) emette
   `apps/client/src/panels/settings-keys.generated.ts` con tutte le chiavi del
   core e delle feature ufficiali di serie (esclusi plugin e scorciatoie).
3. La guardia `apps/client/src/panels/settings-layout.test.ts` verifica che
   ogni chiave dell'host compaia esattamente una volta nella mappa, in
   `MANAGED_ELSEWHERE` o in `UNPLACED` con motivo esplicito, e che il controllo
   scelto sia compatibile col tipo dichiarato dall'host.

## Conseguenze

Nessuna chiave dell'host può sparire dalle Impostazioni o cambiare tipo in
silenzio; ogni nuova chiave di serie viene intercettata subito dalla guardia.
