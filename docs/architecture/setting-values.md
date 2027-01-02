# I valori delle impostazioni

> **Domanda:** chi controlla il valore che una persona scrive in una riga delle
> Impostazioni, che cosa vede quando non va, che fine fa il testo non salvato, e
> come si leggono titoli e descrizioni delle righe?
> **Fonti autorevoli:** `apps/client/src/panels/settings.ts`,
> `apps/client/src/panels/settings-model.ts`, `apps/client/src/kit/quantity.ts`,
> `apps/client/src/ui/commands.ts`, `apps/client/src/ui/prose.ts`,
> `apps/client/src/panels/settings-subgroups.ts`,
> `apps/client/src/panels/settings-held.ts`,
> `apps/client/src/panels/settings-writes.ts`,
> `crates/fub-host/src/settings/subgroups.rs`, `crates/fub-host/src/settings.rs`,
> `crates/fub-host/src/settings/specs.rs`, `apps/client/src/state/chrome-prefs.ts`,
> `crates/fub-abi` (`SettingKind::rejects`).
> **Contesto:** [Frontend e IPC](frontend-and-ipc.md) descrive il pannello, le
> righe in volo e il loro aggiornamento; questa pagina descrive il controllo del
> valore, il testo non salvato e come la riga si presenta. Nessun contratto IPC
> o schema su disco nuovo.

## Il rifiuto in una riga

Un valore che non è quello scritto non parte, e la riga lo dice come un rifiuto
dell'host: il controllo torna al valore salvato, sotto restano il motivo nella
lingua dell'interfaccia e l'input provato (`refuseRow`). Un valore rifiutato non
sovrascrive mai quello salvato. Tornare a scrivere in una riga rifiutata toglie
il motivo di prima.

## Il testo non salvato

Le Impostazioni stanno in una linguetta che si smonta anche solo passando dietro
un'altra, e WebKit, tolto dalla pagina un campo col fuoco, non manda il suo
`change`. `panels/settings-held.ts` tiene allora un registro del testo non
salvato, una voce per campo, fuori dalla pagina: un ridisegno, un cambio di
pagina, la ricerca e lo smontaggio non lo toccano, e una voce finisce solo
quando il testo è salvato, chi scrive lo lascia o un avviso lo ridice.
Smontandola la linguetta scrive il testo battuto; se il valore non va o l'host
rifiuta, anche prima e sotto la riga, l'avviso riporta ciò che c'era scritto;
riaprendola il campo mostra il valore salvato, con sotto il motivo e il testo
provato. Ciò che si batte mentre una scrittura è in volo resta nel campo al suo
esito. Le scritture delle righe, una fila per chiave, stanno in
`panels/settings-writes.ts`; ognuna ha il suo biglietto (`Flight`), con cui il
registro sa di quale testo parla un esito.

Esc lascia sempre il testo: sopra uno in viaggio torna a quello, e di nuovo al
valore salvato. Un altro gesto riuscito sulla stessa voce («Azzera», «Ripristina
gruppo», un profilo applicato) la chiude: chi scrive ha scelto. Se invece il
valore di un testo rifiutato cambia da fuori, il testo torna nel campo e la riga
dice che il valore salvato è cambiato. I tasti del Disegno completo stanno in un
valore solo: si scrivono in fila, ognuno sopra il valore appena riletto.

Chi chiude trova una dichiarazione per voce, e una per ogni riga con una
scrittura in volo senza testo: l'host che tace e la seconda chiusura seguono la
regola di ogni campo aperto ([Quando la pagina se ne va](page-leaving.md#i-campi-aperti)). Le Impostazioni riportano il testo dove si
può correggere: riaprono la linguetta sulla sua pagina, senza la ricerca, col
testo e il fuoco nel campo, una pagina alla volta (con più testi il fuoco va al
primo). Un rifiuto che arriva quando chi chiudeva ha già rinunciato si dice da
sé, e non sposta il fuoco.

Un campo che aspetta un gesto (`data-needs-confirm`: una cartella o un sito da
aggiungere, i frammenti CSS, il nome e il JSON di un profilo) ferma ogni volta,
come quelli di `declareUnsent`; non passa da lì perché il suo testo vale anche
quando il campo non è nella pagina. Dove Esc non arriva, un testo il cui campo è
spento o sparito si ridice nell'avviso e finisce, e uno in una riga spenta che
aspetta l'host segue la sua scrittura. Un campo nuovo delle Impostazioni con un
pulsante suo porta quell'attributo, e il pulsante passa da `writeRow` o
`confirmText`. Col vault se ne va anche il registro: un avviso ridice i testi
non scritti e le scritture ancora in fila, che non partono più, e poi l'errore
di una partita prima. Le righe del vault nuovo non ne sanno niente.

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
chiave `keys.*` senza nessun comando resta nella configurazione. Quelle che il
file del vault porta senza che nessuno le abbia guardate su questa macchina
(all'apertura, con un cambio di profilo, con una rilettura del file a vault
aperto) restano sospese finché la scheda «Scorciatoie» non riceve una risposta;
le già guardate si ricordano per ogni profilo.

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
