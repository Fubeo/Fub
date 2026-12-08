# Frontend e IPC

> **Domanda:** come comunica la shell TypeScript con il core senza diffondere
> Tauri e senza duplicare il contratto?
> **Fonti autorevoli:** `apps/client/src/host/`, `apps/client/src/platform/`,
> `apps/client/src/desktop-shell.ts`, `apps/client/src/state/document-session.ts`,
> `crates/fub-app/src/ipc/`, `crates/fub-abi/src/ipc.rs`.

## Il seam

`apps/client/src/host/` contiene:

- tipi del confine;
- interfaccia usata dalla shell;
- implementazione IPC reale;
- dialoghi desktop;
- fake host per i test;
- enum generati e fixture di conformità.

Soltanto `host/ipc.ts` e `host/dialog.ts` importano `@tauri-apps`. Un pannello
parla con l'interfaccia host, non con `invoke` direttamente.

Una domanda sì/no all'utente passa sempre da `confirm` di
`platform/confirm.ts`: nessun pannello ne disegna una propria. Di serie risponde
il dialogo di sistema di `host/dialog.ts`; una shell può dichiarare un
presentatore che la disegna nella finestra, e in quel caso un guasto, Esc o lo
smontaggio valgono «no». I dialoghi della shell in `ui/dialogs.ts` coprono ciò
che il sistema non offre, cioè un nome da scrivere e una scelta in un elenco
lungo.

```mermaid
flowchart LR
    PANEL["pannelli e editor"] --> PORT["interfaccia Host"]
    PORT --> FAKE["FakeHost nei test"]
    PORT --> IPC["host/ipc.ts"]
    IPC --> TAURI["fub-app"]
    TAURI --> HOST["fub-host"]
```

## Contratto TypeScript

`contract.ts` rispecchia le forme che attraversano IPC. Gli enum senza payload
sono generati dai tipi Rust; le fixture serializzate verificano le forme più
complesse.

Il mirror non è una seconda implementazione della logica. Contiene soltanto:

- nomi e tipi serializzati;
- commenti sul significato;
- helper di lettura che non cambiano la semantica.

## Interi

Le identità, revisioni e hash `u64` attraversano IPC come stringhe; la regola
canonica (e quando un valore può restare `number`) è in
[`ipc-contract.md`](../reference/ipc-contract.md#u64).

## Porte generiche

Preferisci:

| Esigenza | Porta |
|---|---|
| dati indicizzati | `query_index` |
| elenco comandi | `list_commands` |
| esecuzione comando | `invoke_command` |
| elenco view | `list_views` |
| resa view | `render_view` |
| azione su view | `view_action` |

Le porte dedicate restano per operazioni autorevoli che non sono semplici
provider, come apertura del vault, scritture, bozze e lifecycle desktop.

## UI dichiarativa

Una view restituisce `UiNode`, non DOM. Ogni nodo ha una specie, una chiave
stabile e, quando serve, un'azione con payload opaco. Un nodo può dire anche che
cosa si trascina da lui (`drag`, il cui unico caso è una nota del vault): la shell lo
offre come una nota dell'albero, senza il file fuori dall'app, e i bersagli del
rilascio restano suoi (decisione 0157).

```mermaid
sequenceDiagram
    participant PANEL as Shell
    participant APP as fub-app
    participant VIEW as ViewProvider
    participant RENDER as Renderer

    PANEL->>APP: render_view(id, context)
    APP->>VIEW: richiesta tipizzata
    VIEW-->>APP: UiNode
    APP-->>PANEL: payload IPC
    PANEL->>RENDER: render dichiarativo
    RENDER-->>PANEL: disposer
```

Una view dell'area principale non si monta all'avvio: la ospita un riquadro,
come una linguetta accanto alle note, e l'istanza è il riquadro. La apre la
palette, con una voce per ogni view che non ha parametri obbligatori, oppure un
comando che restituisce `CommandEffect::OpenView`. Gli argomenti restano sulla
linguetta e il kernel li convalida contro i `ParamSpec` della view a ogni resa.
Una view di barra laterale non si apre così: la monta la shell, e l'effetto
che la nomina viene segnalato come non eseguibile.

Le icone (`spec.icon` di una view, il nodo `icon`) sono nomi del repertorio
della shell in `ui/icons.ts`, lo stesso che disegna rail e ispettore. Il
repertorio è aperto ai moduli della shell: `registerIcon` accetta soltanto
tracciati SVG col costrutto del set, non ridefinisce un nome già disegnato e
restituisce il teardown. Un nome sconosciuto non disegna niente.

I renderer custom sono namespaced e posseduti da un bundle. Lo smontaggio
rimuove renderer, listener e stato. Oltre al payload e alla porta delle azioni,
un renderer riceve il contesto del montaggio (`CustomRenderContext`), cioè il
documento nella cui resa sta il nodo, oppure `null` in una view. Lo passa chi
monta l'albero, e lo riceve allo stesso modo un renderer di qualunque `ns`.
Il renderer del grafo si registra in modo sincrono, ma carica il motore
soltanto quando monta una superficie. Uno smontaggio durante il caricamento
impedisce il mount tardivo; canvas, pannello fisico e sottoscrizioni restano
posseduti dalla stessa superficie.

## Stato della shell

La shell possiede:

- layout e riquadri;
- tab e focus;
- cursore, scroll e modalità;
- tema visuale;
- animazioni;
- preferenze locali della resa;
- lo stato autorevole in memoria dei documenti aperti, tramite le sessioni
  documento.

Il core possiede:

- documenti persistenti e revisioni;
- policy e permessi;
- indici;
- esito dei comandi;
- eventi;
- dati persistenti dichiarati dal contratto.

La `DocumentSession` è l'autorità della shell per il testo in memoria e per la
scrittura del documento aperto; il core resta l'autorità del file persistente e
della revisione verificata dalla scrittura.

La bozza di recupero ha una cadenza, non un debounce: la prima modifica arma
un timer di un secondo (`DRAFT_MS`) che le battute successive non riarmano,
così chi scrive senza pause perde al più un secondo se il processo muore. Il
salvataggio è un debounce sulla pausa, e la bozza non lo aspetta ([regola](runtime-events-and-jobs.md#bozze-e-salvataggio)).

### Il testo in sospeso

Una superficie può tenere testo che non è ancora nel buffer della sessione,
come il campo di una scheda della lavagna o la cella aperta di un foglio. Lo
dichiara con una porta facoltativa del `SurfaceBuffer`: `watchPending` avvisa
a ogni suo cambio, `pendingText` dà il documento con quel testo dentro (per la
lavagna una `preview` del nucleo, per il foglio il giornale con la cella), e
`commitPending` lo registra, con la promessa del passo se passa dal provider.
La prima battuta arma la bozza come un buffer sporco, e la bozza scrive
`pendingText`. Prima di ogni passo che legge o sostituisce il buffer (flush,
chiusura, rilascio, ricarica, cambio da fuori, conflitto, recupero, rinomina,
cancellazione) la sessione chiede `commitPending`, e nei passi asincroni ne
aspetta la promessa (`settled`); il controller lo chiede prima di staccare una
superficie. Se l'anteprima non riesce (una formula, un foglio a comandi) la
bozza tiene l'ultimo testo accettato.

Ogni sessione fissa alla nascita il vault in cui il documento è stato letto e lo
nomina (`vault`) in ogni lettura, scrittura, bozza e scarto di bozza: il vault
corrente dell'host cambia quando se ne apre un altro, e non decide dove scrive
una sessione già nata. Aprire un vault non chiude il precedente nell'host, quindi
la sequenza di apertura salva ciò che è stato battuto nel frattempo nel vault che
lascia, dopo la risposta dell'host e prima di chiudere le sessioni. Una lettura
che finisce dopo il cambio non crea una sessione. I gesti che passano dal
registro dei comandi (crea, rinomina, cestina, annulla, palette, comandi slash)
nominano il vault aperto quando partono: senza `vault` l'host risponde con il
corrente.

Le porte di lettura lo nominano come le altre. L'elenco delle view, l'elenco dei
comandi e il canale dati (`host/query.ts`) dicono il vault aperto al momento
della domanda; una view montata (`ui/views.ts`) fissa alla nascita il vault in
cui è stata montata e lo nomina nel disegno e nelle azioni, perché un'azione può
scrivere; le superfici Base fissano quello in cui nascono; «Ferma» di un lavoro
nomina il vault aperto. `openVaultRoot()` e `vaultArg()` vivono in
`state/store.ts` (e `state/vault.ts` le ripresenta) perché le letture di
`host/query.ts` le usano e `state/vault.ts` importa quel modulo. Le chiamate
fatte prima che un vault sia aperto — le impostazioni di macchina all'avvio —
non ne hanno uno da nominare e restano com'erano.

Per i temi, la selezione autorevole passa dalla porta settings; la cache browser
è soltanto bootstrap del primo fotogramma. `previewTheme` monta invece una
selezione effimera senza IPC di scrittura: `cancelThemePreview`, la chiusura
delle Impostazioni o un'applicazione esplicita terminano la preview. Solo
`selectTheme` persiste la scelta.

La galleria della pagina Temi (`panels/settings-temi-galleria.ts`) mostra
Scrittoio e i temi installati come schede con una finestrina dipinta coi token
del tema (`themeSwatch` legge i colori dal foglio già validato del catalogo).
Scegliere una scheda apre la preview nella luce salvata, o nella prima che il
tema offre; la barra sotto la galleria dice cosa si sta provando, con Annulla e
Applica. Se il tema in uso non offre la luce scelta, una barra lo dice e
propone di passare all'altra. Sotto, «Gli strati» elenca i quattro livelli
(frammenti CSS, regolazioni, tema, Fub) con i rimandi alle loro pagine.

`setting_changed` porta la chiave cambiata, e il backend ne manda uno per
chiave (anche un cambio di profilo). Ogni ascoltatore della shell rilegge le
impostazioni solo per le chiavi che legge: il tema per quelle di `reread`
(`THEME_READS` in `theme/theme.ts`) e per le scelte dei temi (`<id>:<nome>`), le
stringhe per `locale.language`, la cronologia per `history.enabled`, la cornice
per `chrome.*` tranne i due pannelli laterali, che hanno l'ascoltatore loro.
Un evento senza chiave vale «tutto» (`state/setting-change.ts`). Il tema
raccoglie una raffica in al più due riletture, e l'ultima parte dopo l'ultimo
evento. Così aprire la barra laterale dal comando scrive
`chrome.sidebar.visible` e la rilegge una volta, invece di cinque riletture e
un rimontaggio del tema. Anche per una sua chiave il tema rimonta il bundle
solo se il contenuto è cambiato (`mountThemeBundle`): una preferenza come
`appearance.accent` riscrive soltanto il canale delle preferenze, senza
ripassare foglio e pelle dal sanitizer.

Il pannello Impostazioni aperto sulla scheda della configurazione, a un
`setting_changed` con chiave, rilegge le impostazioni e aggiorna solo le righe
il cui valore, provenienza, attesa o errore è cambiato, con il conto delle
modificate della loro sezione, «Ripristina gruppo» e il numero nell'indice
(`refreshRows` in `panels/settings.ts`); le altre righe restano gli stessi
nodi, e lo scroll non si tocca. La riga si aggiorna sul posto (`patchRow`):
resta lo stesso nodo, testo e campo della vista si rifanno, e i nodi che una
shell ha messo nel controllo (le vesti delle preferenze) non si staccano. La riga che ha il fuoco e una bozza non
si sostituisce: il valore salvato nuovo lo dice una riga sotto il campo.
Ridisegnano il corpo intero un evento senza chiave, uno schema cambiato (righe
comparse, sparite o ridichiarate), il tema, i frammenti CSS, `chrome.frame`, la
lingua e ogni altra scheda. Una scrittura partita da una riga aggiorna una volta
sola, al suo esito: l'evento della sua chiave che arriva mentre è in volo non
ridisegna, e uno che arriva dopo trova la riga già uguale.

Una riga in volo resta usabile e il fuoco resta sul controllo della persona:
lo dicono `aria-busy` e la riga «Salvataggio…» (`role="status"`). Le scritture
della stessa chiave vanno in fila: una sola in volo, e dietro solo l'ultima
chiesta, che sostituisce quella che aspettava; così all'host arrivano in
ordine e una vecchia non sovrascrive mai la nuova. L'esito che conta è quello
dell'ultima: se non va, la riga torna al valore salvato e mette sotto
l'errore con l'input provato ([chi controlla il valore](setting-values.md)).
Si spengono invece, finché l'esito non arriva, le righe la cui scrittura cambia
il valore disegnato (aggiungere o togliere una voce di lista): una seconda
scrittura dallo stesso disegno perderebbe la prima. Un ridisegno intero porta
le righe in volo com'erano, con la scelta della persona.

Le linguette sono pulsanti nativi, posseduti dal `tablist` tramite `aria-owns`;
il pulsante di chiusura è un controllo fratello, non un elemento interattivo
annidato. Frecce, Home ed End spostano il focus, Invio e Spazio attivano la
linguetta, Delete la chiude. Gli aggiornamenti di stato preservano il nodo a
fuoco; una chiusura trasferisce il focus a una linguetta vicina o al menu del
riquadro rimasto vuoto. Una linguetta nella vista sorgente lo dice nel testo,
nel suggerimento e nel nome accessibile («vista sorgente»); aprire o chiudere
la vista porta il focus sulla superficie montata al posto della precedente.

Una view dell'ispettore nascosta (scheda o ispettore chiusi, concentrazione)
non chiede `render_view`: un invito la segna da ridisegnare (`ui/views.ts`,
`stale`) e tornando in vista chiede l'albero una volta sola; una risposta giunta
a view nascosta aspetta in `pending`, se nessun invito l'ha invecchiata. Niente
lavoro nel kernel a ogni salvataggio per ciò che nessuno guarda.

I divisori espongono ruolo, limiti e dimensione corrente. Tastiera e
trascinamento modificano la stessa misura in pixel CSS; lo zoom della shell
non altera il rapporto fra movimento del puntatore e larghezza risultante.

## La finestra: lo Scrittoio

La finestra è lo Scrittoio ([decisione 0208](../decisions/0208-la-finestra-e-lo-scrittoio.md)):
la scrivania è il piano di fondo, i documenti sono fogli appoggiati sopra e gli
strumenti stanno in due cassetti. Le pagine `index.html`, `mobile.html` e
`document.html` ne portano il markup, e `main.ts` avvia
`shells/scrittoio/bootstrap.ts`. Non esiste una seconda shell da selezionare.

Le tre pagine si aprono sotto lo **strato d'avvio** (`.avvio`), nel `<head>`
prima dei moduli perché dipinga subito: il foglio `public/avvio/avvio.css`
(un file e non un `<style>`, per la CSP: vedi
[Permessi e sicurezza](../reference/permissions-and-security.md)),
`luce.js` sceglie luce, contrasto, moto e colori, `stati.js` i tempi. Il fondo c'è dal primo
fotogramma, il marchio (un SVG, che non aspetta caratteri) entra a 120 ms, la fase (`data-fase`) a
2 s, l'avvio è lento a 10 s e un guasto con Riprova a 30 s; sotto, l'app è
`inert` e `aria-busy`. Lo consegna `avvio/consegna.ts` a fine avvio
(`bootstrap.ts`, `mobile/compose.ts` col tema definitivo, 1,5 s al più;
`document/window.ts`); `desktop-shell.ts` segna le fasi e chiama `fallito()`
se l'avvio cade, e lo strato resta. La consegna rende viva l'app e dà il fuoco,
poi lo strato sfuma in 90 ms e le regioni entrano ogni 30 ms con la molla
`elastic` di `moto` (la cascata; con meno movimento la sola dissolvenza, senza
marchio niente passaggio). Lo stile dello strato e i suoi segni su `<html>` se
ne vanno a cascata finita, quando ricalcolare lo stile della pagina non ferma
niente che si muove. Prima salva `fub.avvio` in `localStorage`: scelte, colori
della luce in vigore e testi dello strato, ciò che i due script leggono al
prossimo avvio; persa, si rifà alla consegna dopo. Il `@keyframes` della scia
sta fuori dalla regola della pelle senza fotogrammi chiave: non è pelle, gira
prima di `moto` e se ne va alla consegna.

Sopra la shell comune (`desktop-shell.ts`: sessioni, riquadri, comandi,
pannelli) lo Scrittoio compone:

- `shells/scrittoio/`: cornice (barra del titolo, binario, banda di stato),
  fogli e linguette, lanciatore, preferenze, presentatore della conferma,
  mobile e finestra documento. La shell comune trova per id i manici che le
  pagine le lasciano;
- `kit/`: le primitive di interfaccia senza framework (pulsante, campo,
  elenco, schede, popover, dialogo, divisore, scheda al passaggio). Ogni
  primitiva ha un owner e un disposer per ciò che registra. `kit/ribbon/` è
  la barra multifunzione comune (schede e schede contestuali, gruppi raccolti
  da destra, lettere con Alt e F10, mini-barra), generica sulla vista e sulle
  etichette di chi la monta (i fogli accendono `openInPlace` e `motion`);
  non sta nell'indice del kit, perché arriva con
  l'editor che la carica a parte. Le barre degli editor hanno tre forme,
  scritte una volta nel tema e non in ogni editor: la barra a schede
  (`kit/ribbon/`), la barra in una fila e la colonna degli strumenti. La
  barra a schede mette su ogni pezzo due classi, quella col prefisso di chi
  la monta (`grid-ribbon-…`, `rich-ribbon-…`) e `kit-ribbon-…`, che porta la
  forma e la pelle comuni; le regole col prefisso restano alle parti solo di
  quell'editor. La fila non ha un costruttore: chi costruisce la barra mette sul suo DOM
  `kit-bar` (il vassoio), `kit-bar-group` (un foglietto), `kit-bar-button`
  e `kit-bar-field`, e per ciò che non ci sta usa `kit/options-bar.ts`
  (`kit-options`, «…»: un popover con gli stessi controlli, Su e Giù fra
  loro, Esc che riporta il fuoco su «…»; `onFit` dopo ogni conto, per chi
  rimette il punto di tabulazione). Le frecce della fila sono `kit/toolbar-keys.ts`
  (`rovingToolbar`): un solo punto di tabulazione, destra e sinistra che
  girano ai capi, Home ed End, soltanto fra i controlli visibili e accesi;
  in un campo di testo le frecce passano oltre solo ai capi del testo, ed
  Escape resta a chi monta la barra. La prima ad adottarla è la barra di
  formato delle note. La colonna è `kit/tool-rail.ts` (`kit-rail`). Fila
  e colonna hanno la forma in `theme/scrittoio/structure.css` e la pelle in
  `theme/scrittoio/skin/kit.css`; il vassoio è il ruolo facoltativo
  `--bar-tray` della ricetta (ripiego `--sheet-2`); `appearance.bars`
  «marcate» mette `data-bars="marked"` sulla radice e il vassoio su `--sheet-2`;
- `moto/`: molle, FLIP, presenza e gesti. Le animazioni sono fotogrammi chiave WAAPI di sola
  `transform` e `opacity`. Le molle si campionano al ritmo dello schermo (60–240 Hz,
  `samplePeriodMs`), con chiavi diradate sopra i 60 Hz. Il livello `appearance.motion` e la
  preferenza del sistema decidono quanto movimento esiste, e lo stato finale è lo stesso con e
  senza movimento. Nel livello calmo le molle non superano il bersaglio; ciò che entra o esce fa
  metà strada, con una molla critica più rigida che non dura più di quella piena. Menu, modali,
  pannelli, centri e avvisi entrano ed escono da `ui/motion.ts`, sopra `moto`: la pelle non ha
  fotogrammi chiave d'entrata o d'uscita, e un'uscita è un'immagine che se ne va in 140 ms al più.
  Nel foglio vivono le transizioni CSS del prototipo (maniglia, schede vive, trasclusioni,
  commenti, Concentrazione); righe, selezione e margine restano fermi (`skin/motion.css`,
  `theme/sheet-motion.test.ts`); col moto ridotto nel foglio niente si muove. Il default di
  `appearance.motion` lo decide l'host (`fub_host::settings::motion_default`): `""` (segue il
  sistema), tranne su Linux con WebKitGTK 2.54.0 e 2.54.1, che dopo
  un'animazione ripresentano fotogrammi vecchi; lì parte da `reduced`. La versione è quella della libreria caricata, che
  l'app dichiara per prima cosa, prima del percorso di disegno e dell'host (`declare_the_webview`
  in `crates/fub-app/src/lib.rs`); l'intervallo difettoso va da `WEBKITGTK_FLICKER_FROM` a
  `WEBKITGTK_FLICKER_UNTIL` escluso (la 2.54.2, corretta; vedi `desktop-webview.md`). Un valore scritto, anche `""`,
  vale sempre; sotto la riga Animazioni le Impostazioni dicono perché il valore di partenza è
  «ridotte»;
- `theme/scrittoio/`: la serie `theme-2` (ricetta, fogli, `structure/`, `skin/`
  montate da `theme:generate`). Ogni classe della pelle è un hook dell'anatomia
  con strato in `layers` ([ADR 0222](../decisions/0222-tre-strati-e-l-aspetto-del-contenuto.md)).
  Le misure della cornice stanno in `measures.ts` (`CHROME_MEASURES`, passo 0–4)
  e in `structure/foundation.css`: `--titlebar-h` 30/26, `--chrome-btn` e
  `--win-ctrl-w` 24/22, `--rail-w` 40/28, `--rail-target` 28/24, `--tree-indent`
  14/8, `--drawer-head-h` 44/28, `--sidebar-w` 248/216, `--inspector-w` 284/216,
  più `--mobile-top-ref` 40/28 e `--mobile-rail-ref` 44/28 per il telefono; sul
  foglio restano fissi `--sheet-head-h` 30 e `--tab-h` 34.

I predefiniti dell'aspetto (accento smeraldo 160, tre caratteri, 18 px, 58 ch)
li dichiara l'host; i segni di stato stanno a 30° (`statusHue`) e `avvio/colori.test.ts`
lega l'avvio alla ricetta ([`--logo-*`](../reference/permissions-and-security.md)).
I divisori dei cassetti usano il kit (sidebar 208–400 px, ispettore 248–440 px).
`theme-1` non si monta; `extends` tiene la pelle di serie in `pelle` e aggiunge
la propria in `pelle-tema` ([ADR 0240](../decisions/0240-la-pelle-che-eredita.md)).

`theme/loader.ts` monta gli strati del tema (caratteri, foglio, pelli,
preferenze, frammenti) come fogli costruiti in `document.adoptedStyleSheets`,
non come elementi `<style>`, che la CSP rifiuterebbe: un foglio per canale,
nell'ordine dichiarato, sostituiti tutti insieme; le `@font-face` diventano
`FontFace` in `document.fonts`. Ordine, cascata e caratteri:
[Gli stili e la CSP](../reference/styles-and-csp.md#il-caricatore-del-tema).

### Comportamenti della shell

Avvisi, scrittura, menu delle modalità, tasto destro negli editor, ricerca,
scrivania, albero, binario, grafo, linguette, menu contestuale estendibile e
avvisi dentro il foglio stanno sopra le porte generiche, senza contratti
propri: li descrive [Comportamenti della shell](shell-behaviours.md).

## Shell e piattaforma

La shell comune (`desktop-shell.ts`) è la stessa su desktop e su mobile. Ogni
shell dichiara all'avvio le proprie capacità di piattaforma (`declareShell` in
`platform/capabilities.ts`), e la shell comune le interroga per capacità con
`platformSupports`, mai confrontando l'id della shell: controlli finestra,
divisori, finestre multiple, file manager; ciò che manca non si offre.

La cartella di un vault la sceglie il selettore della shell attiva
(`platform/vault-picker.ts`). Sul desktop è il selettore di cartelle del
sistema. Su mobile è il pannello dello spazio, dove la scelta fra spazio
privato e cartella condivisa è esplicita. Il backend monta il vault privato,
di cui risolve da sé il path, e una cartella condivisa soltanto attraverso il
ponte nativo `fub-tree` (`crates/fub-app/src/tree_access.rs`, con
`FubTreePlugin.kt` e `FubTreePlugin.swift` in `crates/fub-app/mobile/`). Il
webview non attesta niente: il selettore, il permesso del sistema e il path li
danno i comandi `mobile_pick_tree`, `mobile_verify_tree`,
`mobile_shared_mount_mode`, `mobile_open_shared`, `mobile_copy_tree` e
`mobile_close_shared`, che chiedono al codice nativo. I due sistemi danno cose
diverse:

- **iOS** risolve il bookmark in un path con l'accesso security-scoped aperto
  finché il vault è montato. Il kernel ci scrive come in ogni cartella;
  `open_vault` accetta quel path e nessun altro oltre al privato.
- **Android** dà un albero SAF, che non ha path né rinomina atomica. La
  proposta è sola lettura, e la cartella si apre come **copia** dentro una
  sottocartella nuova del vault privato, per gesto esplicito: niente si
  sovrascrive e l'originale resta com'è. File illeggibili, nomi non validi e
  tetti raggiunti (20 000 file, 4 GiB) sono elencati nell'esito.

Un permesso non più concesso è NeedGrant e smonta la cartella condivisa; non
ripiega mai sul vault privato.

Gli appunti passano da una porta sola (`platform/clipboard.ts`): di serie sono
quelli della webview, e una shell che ne ha di propri li dichiara con
`declareClipboard`. `writeClipboardText` non lancia mai in modo sincrono, e
l'assenza degli appunti è un errore tipizzato (`ClipboardUnavailable`), non un
controllo ripetuto in ogni pannello. Il disegno scrive più tipi insieme, l'SVG
e il suo PNG, con `writeClipboardData`, dopo aver chiesto a
`clipboardSupports` se servono, e dal menu legge gli appunti con
`readClipboard`; una shell che dichiara i suoi appunti dichiara anche questi,
o il disegno resta agli eventi di copia e incolla del browser.

## Superfici di editing

Sessione, superfici, motori, profili e confine di CodeMirror sono in
[Superfici dell'editor](editor-surfaces.md), i componenti in [Editor dei componenti](component-editors.md).

## Guard del frontend

Oltre al confine di CodeMirror, i guard del frontend impediscono:

- nuovi import Tauri fuori dal seam;
- usi degli appunti della webview fuori da `platform/clipboard.ts`;
- ascoltatori, timer e osservatori senza owner; attese di un giro di `Race`, o di
  una funzione col parametro `Expected`, fuori dal cancello, e `Expected` fuori dai
  parametri (`check-listeners.mjs`, `check-races.mjs`: regole e limiti in testa);
- ruoli del tema scritti sull'elemento negli editor, oltre l'elenco delle eccezioni
  (`check-inline-theme.mjs`);
- un `<style>` creato da uno script o uno `style` scritto come markup, che la
  CSP rifiuterebbe (`check-inline-styles.mjs`);
- mirror TypeScript non aggiornati;
- parole del codice nei testi italiani: il glossario `apps/client/src/i18n/gergo.ts` dà la
  parola da usare («copia completa» per «snapshot»); la cercano `gergo.test.ts` nel catalogo
  (eccezioni col perché in `GERGO_AMMESSO`) e `fub-features/tests/gergo.rs` nei componenti.

## Dove si trova

- `apps/client/src/host/contract.ts`
- `apps/client/src/host/ipc.ts`
- `apps/client/src/ui/intents.ts`
- `apps/client/src/ui/primary-views.ts`
- `apps/client/src/platform/capabilities.ts`
- `apps/client/src/platform/vault-picker.ts`
- `apps/client/src/platform/clipboard.ts`
- `apps/client/src/desktop-shell.ts`
- `apps/client/src/state/document-session.ts`
