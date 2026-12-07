# I valori delle impostazioni

> **Domanda:** chi controlla il valore che una persona scrive in una riga delle
> Impostazioni, che cosa vede quando non va, e come si leggono titoli e
> descrizioni delle righe?
> **Fonti autorevoli:** `apps/client/src/panels/settings.ts`,
> `apps/client/src/panels/settings-model.ts`, `apps/client/src/kit/quantity.ts`,
> `apps/client/src/ui/commands.ts`, `apps/client/src/ui/prose.ts`,
> `apps/client/src/panels/settings-subgroups.ts`,
> `crates/fub-host/src/settings/subgroups.rs`, `crates/fub-host/src/settings.rs`,
> `crates/fub-host/src/settings/specs.rs`, `apps/client/src/state/chrome-prefs.ts`,
> `crates/fub-abi` (`SettingKind::rejects`).
> **Contesto:** [Frontend e IPC](frontend-and-ipc.md) descrive il pannello, le
> righe in volo e il loro aggiornamento; questa pagina descrive il controllo
> del valore e come la riga si presenta. Nessun contratto IPC o schema su disco
> nuovo.

## Il rifiuto in una riga

Un valore che non è quello scritto non parte, e la riga lo dice come un rifiuto
dell'host: il controllo torna al valore salvato, sotto restano il motivo nella
lingua dell'interfaccia e l'input provato (`refuseRow`). Un valore rifiutato non
sovrascrive mai quello salvato. Tornare a scrivere in una riga rifiutata toglie
il motivo di prima.

## Chi controlla che cosa

- **Numeri.** Il campo numerico è un testo letto da `parseSettingNumber`
  (`panels/settings-model.ts`) con la regola dei campi del kit
  (`kit/quantity.ts`: virgola e punto per i decimali, niente separatore delle
  migliaia), non un `input[type=number]`, che in WebKit leggeva «1,5» come 15.
  Si rifiutano il campo vuoto, il testo, un numero non finito o con più di 15
  cifre significative (non resterebbe esatto), uno che nella lingua si
  leggerebbe anche come migliaia (`1,500` in inglese, `1.500` in italiano) e uno
  fuori dagli estremi dello schema, che il kernel verifica comunque
  (`SettingKind::rejects`).
- **Scorciatoie.** Una scorciatoia si riconosce dalla forma della chiave
  (`commandOfKeybindingKey`) e passa da `validateKeybinding` in ogni scheda,
  non solo in quella delle scorciatoie.
- **Forme che la specie `text` non sa dire.** Le controlla l'host prima di
  scrivere (`settings::user_value_problem`, chiamato da
  `set_setting_for_user`): `locale.timezone` dev'essere un fuso del database o
  vuoto, `sync.server_url` e `publish.server_url` un indirizzo che
  `validate_base_url` accetta o vuoti. Il rifiuto è un `BadArgs` già nella
  lingua del vault.
- **Frammenti CSS.** Il motivo per cui un frammento non entra viene dal
  catalogo dell'interfaccia (`describeCssViolations` in `ui/sanitize-css.ts`),
  una volta per violazione, mai in due lingue.

## Titoli, descrizioni e scorciatoie

Il form raggruppa le righe per `SettingSpec.group`, e dentro un gruppo per
`SettingSpec.subgroup`: un titolo `<h4>` («Scrittura», «Cursore e righe»)
prima della prima riga di ogni sottogruppo, fratello delle righe dentro la
scheda (`panels/settings-subgroups.ts`). Le righe senza sottogruppo vengono
prima, senza titolo; la ricerca legge anche il titolo del sottogruppo, e un
titolo senza righe visibili si nasconde. Quale riga sta sotto quale titolo lo
dice l'host: per Aspetto, Editor e File la tabella
`crates/fub-host/src/settings/subgroups.rs`, che fissa anche l'ordine; una
feature lo scrive nella sua dichiarazione (`.subgrouped(…)`, come la lavagna).
Il campo è solo Rust e JSON: il record WIT `setting-spec` non lo porta, e una
riga di un componente WASM resta senza titolo.

Le descrizioni (delle righe, dei comandi nella tavolozza e nel launcher, delle
voci del «/») si scrivono con due segni soli: `` `codice` `` e `**evidenza**`.
La shell li mostra come `<code>` e `<strong>`, ogni pezzo con `textContent`, e
li toglie dove serve testo semplice (`ui/prose.ts`): non è Markdown, e una
frase non porta mai HTML. La scorciatoia di un comando sta nella scheda
«Scorciatoie» anche quando il comando è spento (`shortcutCommands` in
`ui/commands.ts`), col titolo del comando e i tasti detti come lì; solo una
chiave `keys.*` senza nessun comando resta nella configurazione.

## Preferenze della cornice

Nel gruppo della cornice (`chrome_settings` in `crates/fub-host/src/settings/specs.rs`,
livello macchina, non scrivibili da un programma e nel form generico) vivono tre
chiavi che governano la finestra e i suoi riquadri:

- `chrome.tabs` (`head` | `tabs`, di serie `head`): apre le pillole dei file
  aperti al clic sul numero nell'intestazione, oppure le tiene sempre in vista;
- `chrome.keys` (`min` | `show`, di serie `min`): nasconde o mostra la riga con
  gli aiuti dei tasti in fondo al lanciatore e alla tavola dei file aperti;
- `chrome.panes.max` (numero intero da `2` a `8`, di serie `4`): quanti riquadri
  affiancati si possono aprire nella stessa finestra.

Un valore fuori lista, non intero o fuori intervallo nel file della macchina
vale il valore di serie e non riscrive il file (`MachineSettings::effective`
sull'host; `applyChromePrefs` in `apps/client/src/state/chrome-prefs.ts` nella
shell).
