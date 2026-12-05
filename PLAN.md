# Piano: Impostazioni e scorciatoie nella cornice

Branch: piano/cornice-impostazioni
Obiettivo: Le impostazioni prendono la forma della cornice nuova. Hanno pagine in quattro gruppi (Tema, Scrittura, Vault, App), controlli con figura, l'anteprima dal vivo accanto e la galleria dei temi. Le scorciatoie diventano un elenco con la diagnosi dei conflitti. Nasce «Salta» (Alt J): una lettera compare sopra ogni cosa cliccabile, e batterla la apre.
Perché: L'utente ha scelto la cornice come direzione grafica dell'app. Oggi le impostazioni sono un modulo lungo in cinque schede, e una voce si trova soltanto cercandola.
Fuori scope:
- I pezzi di piano/cornice-finestra: finestra, barra in alto, binario, albero e `.tree-row`, linguette, fogli, Ctrl Spazio, lanciatore (con la ricerca delle impostazioni nel lanciatore, ambito `,` di `palette.js`), workspace, misure e token della cornice (`foundation.css`, `.segm` di `tokens.css`), riga dei suggerimenti `shells/scrittoio/frame/hints-row.ts`.
- I pezzi di piano/cornice-margine: le voci `panes.link`, `files.resume`, `files.resume-note`, `files.read-progress` (qui hanno soltanto il posto, con `attende`).
- Cronologia, grafo, PDF, disegno, Word e foglio: hanno i loro piani. L'editor Markdown è fuori da tutti i piani.
- Le voci del prototipo che l'app non ha (D4 approvata il 2026-12-01 in `DECISIONS.md`): la pagina Script, `ob.*`, `canvas.style`, `files.folder-page-hint`, i Profili, la sezione «Mentre scrivi» delle scorciatoie.
- I temi dimostrativi Seppia e Notte (`com.acme.*`) e le voci di Notte.
- Le parti del prototipo che servono solo al simulatore: la sezione «Questo simulatore» delle Informazioni, `.set-prop`, `.set-go-card`, `.set-duo`, le righe 364–423 di `settings.css` (Notte), le righe 267–270 (profili).
- Nessun cambio a `fub-abi`, WIT, IPC o agli schemi su disco (A2, A3).
Assunzioni:
- A1. Etichette, descrizioni e opzioni delle voci restano quelle dell'host (`SettingSpec`). La mappa decide solo pagina, sezione, controllo e figura. Il prototipo dice lo stesso (`PLAN-ui/sorgenti/settings-data.js` righe 1–4).
- A2. Nessun formato su disco cambia. `.fub/settings.json` del vault e `settings.json` della macchina restano allo schema 1. L'unica chiave nuova è `keys.shell.jump` (macchina, valore di partenza `Alt-j`). È additiva: un file vecchio si legge uguale, e una versione vecchia di Fub ignora la chiave.
- A3. Nessun cambio a `fub-abi`, WIT o IPC. Tutto passa dalle porte che ci sono: `query_index` con `Settings`, la scrittura delle impostazioni, `list_commands`/`invoke_command`, `readTheme`.
- A4. Token e misure della cornice sono di piano/cornice-finestra. Finché non arrivano, un token che manca si sostituisce con uno che c'è (R5), e la differenza resta in `DA_COPRIRE`. T13 la toglie.
- A5. T13 e T14 partono solo quando ciò che aspettano di `piano/cornice-finestra` è in `main`.
- A6. Nel simulatore le impostazioni sono una scheda della finestra. Nell'app restano una finestra sopra le altre fino a T14.
- A7. Tutte le 6 scelte consigliate delle domande sono state approvate dall'utente il 2026-12-01 e registrate in `DECISIONS.md` (nessuna domanda aperta).
Ondate: T1 T2 T3 | T4 T5 | T6 | T7 T8 | T9 T10 | T11 T12 | T13 | T14
Prototipo: `PLAN-ui/fub-simulatore.html` è la pagina montata del simulatore «Fub, la cornice nuova» (sha256 `d2030c3255ff8ba6f41a7058fbf92c499e4f435f9244479c3736f91441cf34c1`). I sorgenti dei moduli di questo piano sono in `PLAN-ui/sorgenti/` (`settings.css`, `settings.js`, `settings-data.js`, `settings-preview.js`, `settings-themes.js`, `keys.js`, `salta.js`, `salta.css`, `tokens.css`, `dark.css`, `core.js`, `tree.css`, `graph.css`, `LEGGIMI.md`). La cornice è la direzione grafica scelta dall'utente (brief del 29/11/2026). «Salta» (`Alt-j`) e le 6 scelte sono approvate in `DECISIONS.md`.

## Modifiche

- 2026-12-05 · Sostituiti tutti i 10 riferimenti residui a `DOMANDE 1..6` con le sigle definitive `D1`–`D6` (`DECISIONS.md`, 2026-12-01) così nessun task rimanda al file `DOMANDE.md` eliminato. · Perché: pulizia di coerenza dall'audit del 2026-12-05.
- 2026-12-01 · chiuse tutte le 6 decisioni consigliate in `DECISIONS.md` (Vault in App, Salta `Alt-j`, solo temi veri, voci mancanti fuori con segnalazioni, telefono scorrevole a 640 px, dettagli extra dentro la card aperta).

## Regole comuni

Valgono per ogni task. Un task le cita per numero.

- **R1 · Il riferimento è il codice.** Prima di scrivere, leggi per intero le righe del prototipo citate dal task (`PLAN-ui/sorgenti/*`, montate in `PLAN-ui/fub-simulatore.html`). HTML e CSS si spostano, non si riscrivono. Si cambia solo ciò che l'app impone: un nome di classe (R4), un token (R5), una regola del sanificatore (R6), il DOM che il componente vero costruisce, una chiave i18n. Ogni differenza va scritta col motivo: nelle eccezioni della mappa (`eccezioni-<nome>.json`, campo `motivo`) oppure nella tabella «Differenze» qui sotto. Una differenza senza motivo scritto è un difetto. Le foto servono solo a confermare alla fine.
- **R2 · Uguale.** Vuol dire stessi stili calcolati in chiaro e in scuro, a ogni larghezza (1280, 1100, 760 e telefono). Vuol dire anche stesse animazioni (causa, proprietà, valori, durata, ritardo, curva, sequenza, moto ridotto) e stessi gesti (mouse, tastiera, tocco).
- **R3 · Pezzi della pelle.** Il CSS va in `apps/client/src/theme/scrittoio/skin/<pezzo>.css`. L'anatomia va in `apps/client/src/theme/scrittoio/anatomia/<pezzo>.ts`, nella forma `{ part, layer: "cornice", components: [{ name, states: [S("rest"), …], hooks: [...] }] }`. `anatomia.test.ts` controlla queste regole:
  - `ORDER` di `skin/order.ts` elenca i file della pelle, e `PARTS` di `anatomia.ts` segue `ORDER`;
  - le classi di un pezzo sono i suoi hook (meno `UNSTYLED`);
  - nessun hook sta in due pezzi;
  - si veste solo un `data-*` che qualche TS scrive;
  - ogni hook ha un solo layer, e i componenti di un pezzo hanno nomi unici.
  Un pezzo nuovo si registra in quattro posti: il CSS, l'anatomia, la riga in `ORDER` e la riga in `PARTS` (con il suo import). Un selettore nomina solo classi del suo pezzo, più gli hook stabili di R4.
- **R4 · Nomi.** I nomi del prototipo diventano quelli dell'app secondo le tabelle «Nomi» qui sotto. Gli hook stabili non cambiano: `#open-settings`, `#settings-panel`, `#settings-body`, `#settings-close`, `#settings-tabs`, `.settings-tab`, `.setting-row[data-setting-key]`. Le classi di stato generiche del prototipo diventano attributi: `on`, `open`, `pick` e `sorting` diventano `aria-pressed`, `aria-checked`, `aria-expanded`, `aria-selected` o `data-state`; `flash`, `idle`, `folded`, `live`, `warn`, `drag`, `go`, `back`, `pre` e `demo` diventano `data-<nome>`. Le varianti (`sm`, `v`, `n`, `block`, `any`, `row`, `mono`, `short`, `quiet`, `danger`, `prim`, `order`) diventano classi `<blocco>--<variante>`. Il task che porta il pezzo sceglie la forma e la scrive nell'anatomia.
- **R5 · Token che mancano.** Finché piano/cornice-finestra non li porta in `foundation.css`, questi token si sostituiscono con altri che ci sono:

  | Prototipo | Al loro posto |
  |---|---|
  | `--sel` | `--accent-veil` |
  | `--chip` | `--bg-elev` |
  | `--ink-bg` | `--text` |
  | `--ink-fg` | `--bg` |
  | `--ink-accent` | `--accent-wash` |
  | `--state` | `--duration-state` |

  Ogni sostituzione genera una voce `DA_COPRIRE` nella mappa del task: `{ id, proprieta, perche: "attende piano/cornice-finestra: <token>" }`. T13 le toglie. I colori propri delle impostazioni (`--night`, `--fg-wood`, `--fg-wood-g`, `--aq-*`, `--au-*`, `--bp-*`, `--ik-*` e `--p-*`) non sono token della cornice. Diventano proprietà locali del pezzo che le usa, con i valori del giorno da `settings.css` 8–17 e quelli della notte da `dark.css` 20–23, sotto `:root[data-theme="dark"]`. Il pezzo non ridefinisce mai un token di `foundation.css`.
- **R6 · Sanificatore e CSP.** La pelle passa da `sanitizeThemeCss` (profilo `THEME_2_PROFILE`, politica della pelle). `color-mix()`, `oklch()` e `@container` passano. `conic-gradient()` non passa: diventa `linear-gradient()` con gli stessi colori, e la differenza va nelle eccezioni. La CSP ha `style-src-attr 'none'`: niente attributo `style` nel markup. Le variabili per elemento (`--w`, `--c`, `--h`) si scrivono con `element.style.setProperty()`. Ogni task con CSS nuovo prova le sue regole col sanificatore in un test (`sanitizeThemeCss` sul CSS del pezzo, zero regole tolte).
- **R7 · File derivati.** Chi tocca `skin/*.css` o `anatomia/*` rigenera `apps/client/src/theme/scrittoio/skin.css` e `apps/client/theme/author/sample/skin.css` con `npm run theme:generate && npm run theme:verify` (in `apps/client`). Mai a mano. I due derivati sono l'unico file che due task della stessa ondata toccano insieme. Un conflitto su di essi non si risolve a mano: si rigenera sull'unione.
- **R8 · Testi.** I testi nuovi vanno nelle sei coppie create da T1: `apps/client/src/i18n/catalog-it-<parte>.ts` e `catalog-en-<parte>.ts`. La forma è «**Solo dati**, senza import», `export const IT_<PARTE> = { … } as const;`. Solo T1 tocca `catalog.ts` e `catalog-en.ts`.

  | Coppia | Chi la riempie |
  |---|---|
  | `-impostazioni` | T1, T6 |
  | `-impostazioni-campi` | T7 |
  | `-impostazioni-pagine` | T8 |
  | `-impostazioni-anteprima` | T9, T12 |
  | `-impostazioni-temi` | T11 |
  | `-scorciatoie` | T5, T10 |

  I testi che ci sono già stanno in `catalog-it-esplora.ts`, `catalog-it-cornice.ts` e `catalog-it-telefono.ts` (con le copie inglesi). Una chiave sta in una sola parte (`strings.test.ts`). Spostarla si può; duplicarla no. In una stessa ondata, al più un task tocca `esplora` e al più uno tocca `cornice`:

  | Ondata | `esplora` | `cornice` |
  |---|---|---|
  | 3 | T6 | – |
  | 4 | T8 | T7 |
  | 5 | T10 | T9 |
  | 6 | T11 | T12 (solo se serve) |

  Chi non è in tabella non tocca quelle due parti. Se gli serve una chiave da lì, la copia nella sua coppia con un nome nuovo e lascia la vecchia a chi la usa.
- **R9 · 1500 righe.** Nessun file sorgente supera 1500 righe (`.github/scripts/check-source-size.mjs`). Un file sotto le 1500 righe non può avere una riga in `.github/scripts/source-size-ceilings.txt`, altrimenti il controllo fallisce. Chi porta un file sotto il tetto toglie la sua riga con `node .github/scripts/check-source-size.mjs --aggiorna`. Ogni task dice come dividere i file che allunga.
- **R10 · Banco di conformità.** Ogni task grafico ha la sua mappa `apps/client/bench/conformita/mappa-<nome>.mjs`, che si trova da sola per il nome. La mappa esporta `PROTOTIPO`, `TRADUZIONE`, `TRADUZIONE_DOCUMENTO`, `TRADUZIONI`, `STATI`, `VISTE`, `PEZZI`, `DA_COPRIRE` e, se ci sono animazioni, `ANIMAZIONI` e `DA_COPRIRE_ANIMAZIONI`. Il modello da seguire è `mappa-disegno-completo.mjs`; ogni campo è spiegato in `mappa-editor.mjs`. Le basi comuni sono in `bench/conformita/cornice-impostazioni/comuni.mjs` (lo crea T6). I valori attesi si estraggono, mai a mano:
  - `node bench/conformita/estrai.mjs <nome> --rev=origin/piano/cornice-impostazioni`;
  - `node bench/conformita/animazioni.mjs --estrai <nome>`.
  
  Le eccezioni vanno in `eccezioni-<nome>.json`, ognuna con `motivo`. La prova si lancia così: `npm run bench:conformita -- --prototipo=<nome> --port=<tua porta>` e `npm run bench:animazioni -- --prototipo=<nome> --port=<tua porta>`. Le scene del banco delle impostazioni vanno in `bench/scene/impostazioni/<nome>.mjs`. Ogni file esporta due elenchi, come gli altri pezzi di `bench/scene/`: `S_IMP_<NOME>` (scene della finestra, pagina `index.html`) e `S_IMP_<NOME>_TELEFONO` (scene del telefono, pagina `mobile.html`). Una scena è `{ id, title, prepare: async (page) => {…} }`, come in `bench/scene/shell-cornice.mjs`. Una vista del telefono nella mappa punta a una scena di `S_IMP_<NOME>_TELEFONO`, con uno stato `telefono-*` di `comuni.mjs`. Una scena nuova o cambiata vuole le foto di base dal runner (`baseline.yml`): non si fanno sul PC.
- **R11 · Invarianti delle righe** (`docs/architecture/frontend-and-ipc.md` 211–240):
  - una riga si aggiorna da sola;
  - una riga con una bozza a fuoco non si sostituisce;
  - per ogni chiave c'è al più una scrittura in volo, e vince l'ultima;
  - una riga di elenco è spenta mentre scrive;
  - tutto il modulo si ridisegna solo per un evento senza chiave, o per schema, tema, frammenti CSS, `chrome.frame` o lingua.
  
  Nessun task le indebolisce, e i test che le provano (`settings.test.ts`, `settings.form.test.ts`, `settings.list.test.ts`) restano verdi.
- **R12 · Regole della macchina.** I controlli pesanti passano dalla coda, in sottofondo: `nice -n 19 ionice -c 3 ~/.cache/fub-coda/coda.sh <comando>`. Sono `scripts/check.sh` in ogni modo, `cargo nextest` e `cargo test` su tutto il workspace, le build release e `npm run bench:*`. Altre regole:
  - porta del banco tua, da 1451 in su (mai 1431, 1447, 1448 o 45xx);
  - mai `~/.config/fub`, `~/.cache/fub-live/*`, `~/.var/app/io.github.Fubeo.Fub`, né un vault vero;
  - mai `pkill` o `pgrep -f` generici, niente sudo, niente `npm install` (`npm ci` solo se manca `node_modules`).
- **R13 · Documentazione.** Il task che cambia un comportamento, un comando o un posto aggiorna la sua pagina in `docs/` nello stesso lavoro. Le pagine sono quelle che il task elenca in `Tocca`.
- **R14 · Moto ridotto e colori forzati.** Con `:root[data-motion="reduced"]` o `prefers-reduced-motion`, ogni animazione segue la regola ridotta del prototipo, o resta solo la dissolvenza. Con `forced-colors: active`, i segni di stato usano i colori di sistema (`Highlight`, `CanvasText`). Ogni mappa con animazioni ha uno stato col moto ridotto.

## Dal prototipo

### Pezzi e destinazioni

| Pezzo del prototipo | Destinazione | Task |
|---|---|---|
| la mappa delle voci: `settings-data.js` 61–367 (`SET_GROUPS`, `SET_PAGES`) | `apps/client/src/panels/settings-layout.ts`, `settings-layout-pagine.ts` | T1 |
| testi di pagine, sezioni e card (`t`, `lead`, `h`, `d`, note delle `opts`) | coppia `-impostazioni` | T1 |
| la cornice: `settings.css` 1–65, 198–201, 303–354 (salvo le righe di T7 e T9) | `skin/settings.css` | T6 |
| navigazione, pagina, ricerca, salto a una voce: `settings.js` `setGroups`, `setDrawNav`, `setMarks`, `setDrawBody`, `setRedraw`, `setGo`, `setJump`, `setFind`, `setText`, `settingsMount`, `settingsOpen`, `setClick` (parte della navigazione) | `panels/settings-nav.ts` (nuovo), `panels/settings-page.ts` (nuovo), `panels/settings-filter.ts` | T6 |
| le voci: `settings.css` 66–168 (salvo 120–129), 304–306, 688–698, 707–711 | `skin/settings-campi.css` | T7 |
| controlli: `setItemHTML`, `setPaintItem`, `setCtl`, `setChips`, `setDeps`, `setErr`, `setOptV`, `setGlyph`, `setStep`, `stepSpec`…`stepCommit`, `setAdd`, `setMove`, `setSort`, `setKey`/`setClick` (parte delle voci) | `panels/settings-controls.ts` (nuovo), `panels/settings-fields.ts` | T7 |
| componenti, marchio, informazioni: `settings.css` 236–266, `setCompsHTML`, `setAboutHTML` | `skin/settings-pagine.css`, `panels/settings-components.ts`, `panels/settings-vault.ts` | T8 |
| tinte: `settings.css` 120–129, 699–706 | `skin/settings-anteprima.css`, `panels/settings-hue.ts` (nuovo) | T9 |
| anteprima: `settings.css` 271–302, 355–363, 424–485 e le regole `@container` su `.set-pv`/`has-pv`; `settings-preview.js` (tutto, salvo i corpi delle scene diverse da `win`); `SET_HIGH`, `setLive`, `setHover` | `skin/settings-anteprima.css`, `shells/scrittoio/preferences/anteprima/` (nuovo) | T9 |
| scorciatoie: `settings.css` 229–235, 712–728; `keys.js` (tutto); `setKbd`, `keyCaps`, `setKeyCtl`, `keyEdit`, `keyCommit`, `setKeysPaint`, `setKeysFilter`, `setKeysHTML`, `KEYS_FIXED` | `skin/settings-pagine.css`, `panels/settings-shortcuts.ts` | T10 |
| galleria dei temi: `settings.css` 169–227 (salvo 198–201); `settings-themes.js` (tutto, salvo `pal` e le voci di Notte) | `skin/settings-temi.css`, `panels/settings-temi.ts` (nuovo) | T11 |
| scene: `settings.css` 486–687; corpi `foglio`, `scrittura`, `formula`, `griglia`, `vault`, `data`, `firma` di `PV_SCENES` | `skin/settings-scene.css` (nuovo pezzo), `shells/scrittoio/preferences/scene/` (nuovo) | T12 |
| Salta: `salta.js`, `salta.css` | `shells/scrittoio/jump/` (nuovo), `skin/jump.css` (nuovo pezzo) | T5 |
| guida della navigazione `#set-glide` (`core.js` 77 `glider`, molla `soft`; `settings.js` `setGlide`) e `.tree-row` | `panels/settings-nav.ts`, `skin/settings.css` | T13 |
| la scheda delle impostazioni come linguetta | `panels/settings.ts`, `panels/settings-page.ts` | T14 |
| stati vuoto ed errore: `.set-none`, `.set-err`, la diagnosi `[data-issue]` | i pezzi del loro task, più una scena del banco ciascuno | T6, T7, T10, T11 |

### Righe di `settings.css`

| Righe | Che cosa | Pezzo, task |
|---|---|---|
| 1–65 | cornice, colonna delle pagine, testata | `settings`, T6 |
| 66–168 (salvo 120–129) | voci, righe, card, interruttori, elenchi | `settings-campi`, T7 |
| 85–86 | il lampo della voce trovata, come `.setting-row[data-flash]` (T6 scrive l'attributo) | `settings-campi`, T7 |
| 120–129 | tinte | `settings-anteprima`, T9 |
| 169–227 (salvo 198–201) | galleria dei temi (la 196 diventa un attributo `data-*` sul pannello del tema in prova) | `settings-temi`, T11 |
| 198–201 | `.set-btn.prim` | `settings`, T6 |
| 229–235 | tasti | `settings-pagine`, T10 |
| 236–266 | componenti, marchio, informazioni | `settings-pagine`, T8 |
| 267–270 | profili | non si copia (D4 approvata) |
| 271–302 | anteprima | `settings-anteprima`, T9 |
| 303–354 | `@container`: 304–306 a T7; le regole su `.set-pv`/`has-pv` a T9; il resto a T6 | divise |
| 355–363 | la finestra in miniatura `.pw` | `settings-anteprima`, T9 |
| 364–423 | Notte, tema dimostrativo | non si copia |
| 424–485 | figure, scena `win` | `settings-anteprima`, T9 |
| 486–687 | scene | `settings-scene`, T12 |
| 688–698 | campo a passi | `settings-campi`, T7 |
| 699–706 | striscia delle tinte | `settings-anteprima`, T9 |
| 707–711 | glifi | `settings-campi`, T7 |
| 712–728 | scorciatoie | `settings-pagine`, T10 |

### Nomi della cornice

| Prototipo | App |
|---|---|
| `.settings` | `.settings-panel` |
| `.set-frame` | `.settings-layout` |
| `.set-nav` | `.settings-nav` |
| `.set-nav-list` | `#settings-tabs`, `.settings-tabs` (tablist) |
| `.tree-row` (nella colonna) | `.settings-tab` |
| `.ico` | `.settings-tab-icon` |
| `.row-name` | `.settings-tab-label` |
| `.row-count` | `.settings-tab-count` (nuovo) |
| `.sec` | `.settings-tab-group` (nuovo) |
| `#set-glide` | `.settings-tab-glide` (nuovo, T13) |
| `.set-body` | `.settings-main` |
| `.set-head` | `.settings-page-head` (nuovo) |
| `.set-head-t` | `.settings-page-title-row` (nuovo) |
| `h2` della testata | `.settings-page-title` (nuovo) |
| `.set-lead` | `.settings-page-lead` (nuovo) |
| `.set-sec` | `.settings-section` |
| `h3` | `.settings-section-title` |
| `.set-sd` | `.settings-section-hint` |
| `.set-acts` | `.settings-actions` |
| `.set-none` | `.settings-empty-text` |
| `.set-from` | `.settings-from` (nuovo) |
| `.set-btn`, `.quiet`, `.danger`, `.prim` | `.settings-btn`, `--quiet`, `--danger`, `--primary` |
| `.set-find` | `.settings-search` |

### Nomi delle voci

| Prototipo | App |
|---|---|
| `.set-item` | `.setting-row` |
| `.set-l` | `.setting-label`, `.setting-description` |
| `.set-c` | `.setting-control` |
| `.set-sw`, `.tog` | `.setting-switch` |
| `.set-cards` | `.setting-cards` (nuovo) |
| `.set-card` | `.setting-card` (nuovo) |
| `.set-fig` | `.setting-card-art` (nuovo) |
| `.set-pick` | `.setting-pick` (nuovo) |
| `.set-in` | `.setting-input` |
| `.set-err` | `.setting-field-error` |
| `.set-list` | `.setting-list` |
| `.set-chips` | `.setting-chips` |
| `.set-chip` | `.setting-chip` |
| `.set-add` | `.setting-list-add` |
| `.set-step` | `.setting-step` (nuovo) |
| `.set-tile`, `.set-tg` | `.setting-tile` (nuovo) |
| `.set-undo` | `.setting-reset` |

I prefissi diventano così:

| Prefisso | Diventa |
|---|---|
| `sk-*` | `settings-key-*` |
| `pv-*` | `prefs-preview-*` |
| `sc-*`, `pf-*`, `pe-*`, `fx-*`, `gx-*`, `pt-*`, `pd-*`, `fm-*` | `prefs-scene-*` |
| `pw-*` | `prefs-mini-*` |
| `fg-*` | `prefs-figure-*` |
| `th-*` | `prefs-theme-*` |
| `hue-*` | `prefs-hue-*` |
| `jmp-*` | `jump-*` |

### Chiavi del prototipo e chiavi dell'app

| Prototipo | App |
|---|---|
| `editor.auto-pairs` | `editor.close-brackets` |
| `editor.cursor-smooth` | `editor.soft-cursor` |
| `editor.guide` | `editor.live-guide` |
| `editor.link-preview-ctrl` | `editor.preview-modifier` |
| `editor.strict-breaks` | `editor.strict-line-breaks` |
| `editor.wrap` | `editor.line-wrap` |
| `files.attachments` | `files.attachment-folder` |
| `files.excluded` | `files.excluded-folders` |
| `files.new-ext` | `files.new-note-extension` |
| `files.new-folder` | `files.new-note-folder` |
| `locale.first-day` | `locale.first-day-of-week` |
| `privacy.audit-days` | `journal.retention.days` |
| `publish.map-tiles` | `map.tile-hosts` |
| `search.w-headings`, `w-name`, `w-tags`, `w-text` | `search.boost.heading`, `name`, `tags`, `body` |
| `spell.dictionary` | `proof.words` |
| `spell.grammar` | `proof.grammar` |
| `spell.ignore-caps` | `proof.ignore-uppercase` |
| `spell.ignore-digits` | `proof.ignore-numbers` |
| `spell.language` | `proof.language` |
| `unique.prefix` | `unique.prefix-format` |
| `web.approved` | `viewer.hosts` |
| `web.open-in-viewer` | `viewer.links` |
| `daily.name` | `daily.format` |
| `draw.hints` | `draw.suggestions` |
| `desk.panes` | `desk.tiles` |

Ogni altra chiave del prototipo esiste nell'app con lo stesso nome. Non entrano: `canvas.style`, `files.folder-page-hint`, `ob.*`, `script.*`, `com.acme.notte:*` (D4 approvata).

### Controlli del prototipo e tipi dell'host

| Prototipo (`kind`) | Controllo dell'app (`form`) | Tipo dell'host |
|---|---|---|
| `cards` | `cards` | choice |
| `seg` | `segmented` | choice |
| `pick` | `pick` | choice |
| `tog` | `switch` | toggle |
| `range` | `step` (il prototipo v17 non ha cursori) | number |
| — | `number` | number |
| `hue` | `hue` | number |
| `text` | `text` | text |
| `list` | `list` | list |
| `theme` | `theme` (solo `appearance.theme-id`) | text |
| `snip` | `snippets` (solo `appearance.css-snippets`) | text |
| `key` | nessuno: la pagina Scorciatoie | — |
| azione (`~backup`) | `action`, col comando (`~backup` → `vault.backup`, `crates/fub-features/src/backup.rs:69`) | — |

### Pagine e gruppi

| Gruppo | Pagine |
|---|---|
| Tema (`tema`) | `temi`, `colore`, `testo`, `spazio` |
| Scrittura (`scrittura`) | `editor`, `scrivi`, `scorciatoie` |
| Vault (`vault`) | `file`, `copie`, `componenti` |
| App (`app`) | `generali`, `vault` (D1 approvata), `finestra`, `avanzate`, `info` |

### Card dei componenti

| Prototipo | Id nell'app |
|---|---|
| template | `fub.template` |
| correttore | `fub.proof` |
| disegni | `fub.draw` |
| ricerca | `fub.search` |
| lavagna | `fub.lavagna` |
| pdf | `fub.pdf` |

I sei id esistono nell'elenco dei componenti, `crates/fub-features/src/componenti.rs` (verificato il 29/11/2026). Se uno cambia prima del lavoro, T1 lo corregge e lo scrive nel Registro.

### Mappe del banco

| Mappa | Task |
|---|---|
| `mappa-impostazioni-impianto.mjs` | T6 |
| `mappa-impostazioni-campi.mjs` | T7 |
| `mappa-impostazioni-pagine.mjs` | T8 (T10 aggiunge le scorciatoie in `mappa-impostazioni-scorciatoie.mjs`) |
| `mappa-impostazioni-anteprima.mjs` | T9 |
| `mappa-impostazioni-scorciatoie.mjs` | T10 |
| `mappa-impostazioni-temi.mjs` | T11 |
| `mappa-impostazioni-scene.mjs` | T12 |
| `mappa-cornice-salta.mjs` | T5 |

### Differenze già decise

| Differenza | Motivo |
|---|---|
| `draw.workspace`, `chrome.formatbar.visible`, `chrome.rail.order`, `chrome.rail.hidden` non hanno un posto nelle impostazioni | si cambiano col loro gesto (il binario, la barra, il disegno); `MANAGED_ELSEWHERE` di `panels/settings-form.ts:160` li esclude già |
| l'attesa della seconda parte di una sequenza resta 2000 ms (il prototipo ne ha 1600) | `WAIT_MS` dell'app è un comportamento noto, e i test lo usano |
| niente tema Notte né Seppia | sono dimostrativi (D3 approvata) |
| niente parti del simulatore (`.set-prop`, «Questo simulatore», `.set-go-card`, `.set-duo`) | servono solo al simulatore |
| la manopola `.segm` resta quella di `.segmented` dell'app | `.segm` è in `tokens.css`, di piano/cornice-finestra; va in `DA_COPRIRE` fino a T13 |
| la guida della navigazione e la riga `.tree-row` arrivano in T13 | la riga dell'albero e la sua molla sono di piano/cornice-finestra |
| `conic-gradient` diventa `linear-gradient` | il sanificatore non lo accetta (R6) |
| le impostazioni restano una finestra sopra le altre fino a T14 | la linguetta di un tipo nuovo è di piano/cornice-finestra |
| il filtro «Solo modificate» resta | l'app lo ha, e il prototipo non lo toglie di proposito |
| la figura dello spazio delle Preferenze di oggi sparisce | la sostituisce l'anteprima della pagina «Barre e spazio» |
| il suggerimento «Batti la lettera per arrivarci» di Salta si vede solo se la porta dei suggerimenti accetta una voce senza tasto | la riga dei suggerimenti è di piano/cornice-finestra: se oggi non lo accetta, va nelle eccezioni |
| su Mac Salta non parte dentro un campo di testo | Opzione+J scrive «∆»: un accordo senza ⌘ e senza Ctrl resta del campo (T3) |
| «Comandi dei componenti» resta modificabile | nel prototipo è un elenco vuoto in sola lettura; nell'app i comandi dichiarati oggi si cambiano, e toglierlo sarebbe una perdita |
| niente sezione «Mentre scrivi» | i tasti dell'editor stanno in un modulo che porta CodeMirror, e l'editor è fuori da tutti i piani (D4 approvata) |

## T1 · La mappa delle impostazioni e la sua guardia

Perché: Ogni task dopo legge da qui in che pagina va una voce e con che controllo. La guardia impedisce che una voce sparisca o finisca in due posti.
Tocca:
- `apps/client/src/panels/settings-layout.ts` (nuovo)
- `apps/client/src/panels/settings-layout-pagine.ts` (nuovo)
- `apps/client/src/panels/settings-layout.test.ts` (nuovo)
- `apps/client/src/panels/settings-keys.generated.ts` (nuovo, generato)
- `crates/fub-host/tests/settings_keys_mirror.rs` (nuovo)
- `apps/client/src/i18n/catalog-it-impostazioni.ts`, `catalog-en-impostazioni.ts`, `catalog-it-impostazioni-campi.ts`, `catalog-en-impostazioni-campi.ts`, `catalog-it-impostazioni-pagine.ts`, `catalog-en-impostazioni-pagine.ts`, `catalog-it-impostazioni-anteprima.ts`, `catalog-en-impostazioni-anteprima.ts`, `catalog-it-impostazioni-temi.ts`, `catalog-en-impostazioni-temi.ts`, `catalog-it-scorciatoie.ts`, `catalog-en-scorciatoie.ts` (tutti nuovi)
- `apps/client/src/i18n/catalog.ts`, `apps/client/src/i18n/catalog-en.ts`
- `docs/decisions/0252-mappa-delle-impostazioni.md` (nuovo; se 0252 è preso, il primo numero libero), `docs/decisions/README.md`
- `docs/architecture/setting-values.md`, `docs/map/dove-sta-x.md`

Non toccare:
- i moduli che disegnano le impostazioni (`settings.ts`, `settings-form.ts`, `settings-fields.ts`): la mappa qui non si usa ancora;
- le specifiche dell'host (`crates/fub-host/src/settings/`): nessuna chiave nuova;
- `catalog-it-esplora.ts`, `catalog-it-cornice.ts` e le loro copie inglesi.

Dipende da: nessuno
Cosa fare:
1. **Lo specchio delle chiavi.** Scrivi `crates/fub-host/tests/settings_keys_mirror.rs` sul modello di `crates/fub-host/tests/shell_keys_mirror.rs` (`render()`, `path()`, un test `emitted_settings_keys_match`).
   - Raccogli le specifiche come `crates/fub-host/tests/settings_user_values.rs` righe 16–45: un `Host` su un vault temporaneo, poi `host.query_index(Some(root.as_str()), IndexQuery::Settings { plugin: None })` più `host.machine_settings()`.
   - Salta le chiavi con `:` (plugin) e le chiavi dei tasti (`fub_abi::settings::command_of_keybinding_key(key).is_some()`).
   - Per ogni chiave scrivi `{ kind, scope, group }`. `kind` è `"toggle"`, `"number"`, `"text"`, `"choice"` o `"list"`. `scope` è `"vault"` o `"machine"`. `group` è la chiave del messaggio di `spec.group`, oppure `""` se manca o è testo libero.
   - Ordina per chiave. Scrivi `apps/client/src/panels/settings-keys.generated.ts` con `export const SETTINGS_KEYS = { … } as const;` e l'intestazione `// FILE GENERATO — non modificare a mano. Rigenera con: UPDATE_MIRROR=1 cargo test -p fub-host --test settings_keys_mirror`.
   - Se l'host è compilato con funzioni non di serie che cambiano l'elenco, il test lo dice e si salta.
2. **I tipi**, in `settings-layout.ts`:
   - `ItemForm = "cards" | "segmented" | "pick" | "switch" | "step" | "number" | "hue" | "text" | "list" | "theme" | "snippets" | "action"`.
   - `LayoutItem { key, form, art?, face?, w?, hl?, live?, dep?, unit?, scale?, step?, num?, mono?, short?, stack?, order?, scene?, cam?, ends?, glyph?, ex?, attende?, command? }`. I campi hanno il significato del prototipo (`settings-data.js` 6–19). `attende` è il nome del ramo che porta la chiave. `command` è il comando di un'azione.
   - `LayoutSection { id, title?, hint?, lay?: "togs" | "bare", custom?, component?, items }`.
   - `LayoutPage { id, group, title, icon, lead, scene?, strip?, sections }`. `title`, `lead` e `hint` sono chiavi i18n.
   - `SETTINGS_GROUPS`, `placeOf(key)` (pagina, sezione, voce, oppure `undefined`), `pageOf(key)` e `UNPLACED` (chiave → motivo).
   - `fallbackPage(key, group)`: dove va una chiave del core che la mappa non nomina, secondo il gruppo dell'host. `appearance` va a `colore`, `testo` o `spazio` secondo la chiave; `chrome` a `finestra`; `editor` a `editor`; `files` e `viewer` a `file`; `sync` a `copie`; `privacy` e `profile` a `generali`; `publish`, `live`, `diagnostics`, `development` ed `external_apps` ad `avanzate`; `components` a `componenti`. Un gruppo sconosciuto va ad `avanzate`, sezione «Altre impostazioni».
   - Ri-esporta `SETTINGS_PAGES` da `settings-layout-pagine.ts`.
3. **I dati**, in `settings-layout-pagine.ts` (solo l'array `SETTINGS_PAGES`). Trascrivi `settings-data.js` righe 61–367 con le tabelle «Chiavi…», «Controlli…», «Pagine e gruppi» e «Card dei componenti». La pagina `script` non entra. Aggiungi la pagina `vault` in App, dopo `generali` (D1 approvata): ha una sola sezione `custom: "vault"` e nessuna voce. Le id dei componenti delle sezioni sono `template` → `fub.template`, `correttore` → `fub.proof`, `disegni` → `fub.draw`, `ricerca` → `fub.search`, `lavagna` → `fub.lavagna`, `pdf` → `fub.pdf`. Le voci in attesa portano `attende`:

   | Chiavi | `attende` |
   |---|---|
   | `chrome.tabs`, `chrome.keys` | `piano/cornice-finestra` |
   | `panes.link`, `files.resume`, `files.resume-note`, `files.read-progress` | `piano/cornice-margine` |

   Se il tipo vero di una chiave non va col controllo del prototipo, cambia il controllo (tabella «Controlli…») e scrivilo nel Registro di `DECISIONS.md`.
4. **I testi** della mappa vanno in `catalog-it-impostazioni.ts` e `catalog-en-impostazioni.ts`. L'italiano è il testo del prototipo, parola per parola; l'inglese è la sua traduzione. Le chiavi sono:
   - `settings.group.<gruppo>`;
   - `settings.page.<pagina>.title` e `.lead`;
   - `settings.section.<pagina>.<sezione>.title` e `.hint`;
   - `settings.card.<chiave>.<valore>` per le note delle card.
   
   Etichette e descrizioni delle voci restano quelle dell'host (A1): non si copiano.
5. **Le parti del catalogo.** Crea le altre dieci parti vuote (`export const IT_IMPOSTAZIONI_CAMPI = {} as const;` e simili), ognuna col suo commento in testa. Montale tutte in `catalog.ts` e `catalog-en.ts`, dopo `MENU`, con lo stesso import e lo stesso spread di `IT_CORNICE`.
6. **La guardia**, `settings-layout.test.ts`. Controlla queste regole:
   - ogni chiave nella mappa esiste in `SETTINGS_KEYS`, con un tipo che va col controllo;
   - una chiave con `attende` non esiste ancora. Quando arriva, il test fallisce e dice di togliere `attende`;
   - ogni chiave di `SETTINGS_KEYS` sta nella mappa una volta sola, oppure in `MANAGED_ELSEWHERE` (importato da `panels/settings-form.ts:160`), oppure in `UNPLACED` col motivo;
   - una chiave di `MANAGED_ELSEWHERE` sta nella mappa solo col controllo del suo gesto (`theme` per `appearance.theme-id`);
   - nessuna chiave di plugin (`:`) e nessuna chiave `keys.*` sta nella mappa;
   - ogni testo nominato dalla mappa esiste nel catalogo;
   - `fallbackPage` dà una pagina che esiste per ogni gruppo di `SETTINGS_KEYS`.
   
   `UNPLACED` contiene `chrome.formatbar.visible`, `chrome.rail.order`, `chrome.rail.hidden` e `draw.workspace`, col motivo della tabella «Differenze». Quando la mappa è in uso, una chiave che manca si salta e non rompe la pagina.
7. **Documentazione.**
   - L'ADR `0252-mappa-delle-impostazioni.md` dice perché la mappa sta nel client e lo schema resta nell'host, e perché c'è la guardia. Aggiungilo all'indice `docs/decisions/README.md`.
   - In `docs/architecture/setting-values.md`, un paragrafo «Dove sta una voce»: mappa, ricaduta, guardia, specchio.
   - In `docs/map/dove-sta-x.md`, le righe della mappa e dello specchio.

Dal prototipo: `settings-data.js` 1–367: forma delle voci, gruppi, pagine e testi.
Casi limite:
- una chiave dell'host che non sta in nessuna pagina;
- una chiave con due posti;
- una chiave in attesa che arriva;
- una chiave che cambia tipo nell'host;
- un plugin che dichiara una voce (non entra nella mappa);
- un gruppo dell'host nuovo, senza pagina;
- una pagina senza voci (`scorciatoie`, `info`, `vault`: hanno `custom`);
- lo specchio con funzioni non di serie.
Fatto quando:
- `UPDATE_MIRROR=1 cargo test -p fub-host --test settings_keys_mirror` scrive il file, e lo stesso test senza la variabile è verde;
- `npx vitest run src/panels/settings-layout.test.ts` è verde;
- togliere una voce dalla mappa, o metterla due volte, fa fallire la guardia con il nome della chiave (provato a mano e scritto nel rapporto);
- `npx vitest run src/i18n` è verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T2 · La pelle delle impostazioni in cinque pezzi

Perché: `skin/settings.css` ha 2165 righe, sopra il tetto. I task dopo devono lavorare in pezzi diversi senza toccarsi.
Tocca:
- `apps/client/src/theme/scrittoio/skin/settings.css`
- `apps/client/src/theme/scrittoio/skin/settings-campi.css`, `settings-pagine.css`, `settings-anteprima.css`, `settings-temi.css` (nuovi)
- `apps/client/src/theme/scrittoio/anatomia/settings.ts`
- `apps/client/src/theme/scrittoio/anatomia/settings-campi.ts`, `settings-pagine.ts`, `settings-anteprima.ts`, `settings-temi.ts` (nuovi)
- `apps/client/src/theme/scrittoio/skin/order.ts`, `apps/client/src/theme/scrittoio/anatomia.ts`
- i derivati di R7
- `.github/scripts/source-size-ceilings.txt` (togli la riga di `apps/client/src/theme/scrittoio/skin/settings.css`)
- i commenti che nominano `skin/settings.css`: `apps/client/src/shells/mobile/mobile.css:67`, `apps/client/src/shells/scrittoio/preferences/preferences.css:3`

Non toccare:
- nessuna regola cambia aspetto: questo task sposta, non ridisegna;
- i TS che scrivono le classi;
- gli altri pezzi della pelle.

Dipende da: nessuno
Cosa fare:
1. Dividi `skin/settings.css` in cinque pezzi, uno dopo l'altro in `ORDER` (dopo `"settings"`, riga 59 di `order.ts`, nell'ordine sotto). Ogni pezzo ha il suo file d'anatomia (R3):

   | Pezzo | Contenuto |
   |---|---|
   | `settings` | cornice, pannello, velo, testata, navigazione, schede, indice, corpo, ricerca, sezioni, vuoto, pulsanti |
   | `settings-campi` | `setting-*` |
   | `settings-pagine` | `about-*`, `components-*`, `drawing-engine-*`, `settings-catalog*`, `settings-component`, `link-button`, `settings-star` |
   | `settings-anteprima` | `prefs-font*`, `prefs-hue*`, `prefs-preview*`, `prefs-space*`, `prefs-swatch*` |
   | `settings-temi` | `tema-diagnosi*`, `prefs-theme-entries*` |

2. **I selettori misti.** Sono 16 e nominano classi di due pezzi. Esempi:
   - `.setting-text .muted`
   - `.settings-panel .setting-reset`
   - `.settings-card > .setting-row[data-issue]`, con le varianti `+ *` e `.setting-diagnostic`
   - `.settings-section-body .setting-input`
   - `.settings-panel .link-button`, con `:hover`
   - `.settings-component > :first-child .setting-label`
   - `.settings-catalog .setting-input`
   
   Ognuno va nel pezzo della classe a destra. A sinistra resta solo un hook stabile (R4) o una classe dello stesso pezzo, con la stessa specificità e gli stessi elementi presi. Se non si può, cambia il pezzo che possiede la classe. Trovali con una sonda: per ogni selettore, l'elenco delle classi e il pezzo di ciascuna.
3. Registra i pezzi (R3) e rigenera i derivati (R7). Togli dai tetti la riga di `skin/settings.css` (R9). Ogni nuovo file resta sotto le 1500 righe; se `settings.css` resta sopra, sposta altri blocchi di `setting-*` in `settings-campi.css`.
4. Aggiorna i due commenti che nominano `skin/settings.css`.

Dal prototipo: nessuno; il task prepara i pezzi dove entreranno le righe del prototipo.
Casi limite:
- una regola dentro `@media` o `@container` che nomina due pezzi;
- una regola che nomina `:root[data-theme="dark"]` più una classe;
- `:is()`/`:where()` con classi di pezzi diversi;
- l'ordine dei pezzi che cambia la cascata (due regole di pari specificità in pezzi diversi: tieni l'ordine di prima);
- il telefono (`:root[data-client-shell="mobile"]`).
Fatto quando:
- `npx vitest run src/theme/scrittoio/anatomia.test.ts` è verde;
- `npm run theme:verify` è verde;
- una sonda degli stili calcolati (Playwright, la tua porta), sulle scene di oggi delle impostazioni (apri le impostazioni con `#open-settings` e passa per ogni scheda, come fa la scena `mobile-settings` di `bench/scene/altre-pagine.mjs` verso la riga 257), in chiaro e scuro a 1280 e 760 e sul telefono (`mobile.html`), dà zero differenze prima e dopo; il risultato va nel rapporto;
- `node .github/scripts/check-source-size.mjs` è verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T3 · Comandi che valgono anche nei campi e nelle finestre

Perché: Salta (T5) deve partire anche con il fuoco in un campo di testo e con le Impostazioni aperte. Oggi la tastiera lo vieta a ogni comando.
Tocca:
- `apps/client/src/ui/commands.ts` (righe 87–126: `ShellCommand`, `CommandEntry`)
- `apps/client/src/ui/keyboard.ts`
- `apps/client/src/ui/keyboard.test.ts` (nuovo)
- `docs/architecture/shell-behaviours.md` (verso le righe 249 e 255)

Non toccare:
- `crates/fub-host/src/shell.rs` e i file generati (T5);
- la regola dei tasti fuori dal foglio (`ui/off-sheet-keys.ts`);
- le sequenze e `WAIT_MS`.

Dipende da: nessuno
Cosa fare:
1. In `ShellCommand` e in `CommandEntry` aggiungi due campi opzionali, con un commento:
   - `inFields?: true`: il comando parte anche col fuoco in un campo di testo;
   - `inModals?: true`: il comando parte anche con una finestra modale aperta.
   
   `declare()` li copia nel registro. `commands.ts` ha 1367 righe e non deve superare 1500.
2. In `ui/keyboard.ts`, prima di `if (waiting === null && yieldsToField(e)) return;` (riga 61): se il tasto è l'accordo di un comando con `inFields`, non cedere al campo. C'è un'eccezione per Mac (`keyboardPlatform` dice `mac`): un accordo senza ⌘ e senza Ctrl resta del campo, perché Opzione compone caratteri (Opzione+J scrive «∆»).
3. Nel ramo `if (modalOpen())`: un esito `esegue` di un comando con `inModals` si esegue lo stesso. Gli altri si fermano come oggi.
4. In `keyboard.test.ts`, prova con un comando finto dichiarato col registro (`Alt-j`):
   - in un campo su Linux il comando parte; su Mac no; senza `inFields`, in un campo non parte;
   - con una finestra modale aperta parte con `inModals` e non parte senza;
   - un comando normale resta fermo come oggi.
5. In `shell-behaviours.md`, nella parte dei tasti nei campi e nelle finestre, due frasi: i due campi e la regola del Mac.

Dal prototipo: `salta.js` `jmpKeydown` e la nota di `LEGGIMI.md` 777–826 (Alt J vale ovunque; nei campi è il caso detto sopra).
Casi limite:
- composizione IME in corso (`composingKey` di `kit/ime.ts`: il tasto non è un comando);
- una sequenza già cominciata;
- `e.defaultPrevented`;
- Mac con ⌘ nell'accordo;
- un campo dentro la finestra modale;
- la tastiera AltGr su Windows (Ctrl+Alt: l'accordo con Ctrl già oggi non cede al campo, non cambia nulla).
Fatto quando: `npx vitest run src/ui/keyboard.test.ts` è verde, e i casi «in un campo» e «con la finestra aperta» falliscono se si tolgono i due cambi (scritto nel rapporto). `npx vitest run src/ui` è verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T4 · `settings.ts` in moduli più piccoli

Perché: `settings.ts` ha 1686 righe, sopra il tetto. T6 deve cambiarne la navigazione senza allungarlo.
Tocca:
- `apps/client/src/panels/settings.ts`
- `apps/client/src/panels/settings-state.ts`, `settings-filter.ts`, `settings-toc.ts`, `settings-rows.ts`, `settings-drafts.ts` (nuovi)
- `.github/scripts/source-size-ceilings.txt` (togli la riga di `apps/client/src/panels/settings.ts`)

Non toccare:
- il comportamento: è uno spostamento;
- chi importa da `settings.ts` (i nomi restano esportati da lì, con un ri-export);
- i test.

Dipende da: nessuno
Cosa fare:
1. Sposta senza cambiare:
   - in `settings-state.ts`: lo stato del modulo e i riferimenti al DOM;
   - in `settings-filter.ts`: le righe 1061–1146 (filtro e ricerca);
   - in `settings-toc.ts`: le righe 1147–1250 (indice);
   - in `settings-rows.ts`: le righe 1251–1497 (righe e aggiornamento per chiave);
   - in `settings-drafts.ts`: le righe 1498–1685 (bozze e scritture).
2. `settings.ts` ri-esporta ciò che altri importavano (`render`, `write`, `sectionBlock`, `markModified`, `SectionParts`, …): controllalo con `grep -rn "from \"./settings\"\|panels/settings\"" apps/client/src apps/client/bench`.
3. Nessun ciclo di import nuovo che cambi l'ordine di avvio. Se un modulo nuovo ha bisogno dello stato, lo prende da `settings-state.ts`, non da `settings.ts`.
4. Togli dai tetti la riga di `settings.ts` (R9). Ogni file sotto le 1500 righe.

Dal prototipo: nessuno.
Casi limite:
- variabili di modulo condivise (un `let` spostato deve restare uno solo, letto e scritto dallo stesso posto);
- ascoltatori montati all'import;
- test che spiano una funzione interna;
- `import type` contro import con effetti.
Fatto quando: `npx vitest run src/panels` è verde senza cambiare un test. `wc -l` di ogni file del gruppo è sotto 1500. `node .github/scripts/check-source-size.mjs` è verde. `npm run typecheck` è verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T5 · Salta (Alt J)

Perché: Arrivare a ogni cosa cliccabile della finestra con due tasti, senza mouse.
Tocca:
- `crates/fub-host/src/shell.rs` (`SHELL_COMMANDS`)
- `apps/client/src/ui/shell-keys.generated.ts` (generato)
- `apps/client/src/shells/scrittoio/commands.ts`
- `apps/client/src/shells/scrittoio/jump/jump.ts`, `targets.ts`, `labels.ts`, `jump.test.ts`, `targets.test.ts`, `labels.test.ts` (nuovi)
- `apps/client/src/theme/scrittoio/skin/jump.css`, `apps/client/src/theme/scrittoio/anatomia/jump.ts` (nuovi)
- `apps/client/src/theme/scrittoio/skin/order.ts`, `apps/client/src/theme/scrittoio/anatomia.ts`, i derivati di R7
- `apps/client/src/i18n/catalog-it-scorciatoie.ts`, `catalog-en-scorciatoie.ts`
- `apps/client/bench/conformita/mappa-cornice-salta.mjs`, `cornice-salta.json`, `eccezioni-cornice-salta.json`, `cornice-salta-animazioni.json`, `eccezioni-cornice-salta-animazioni.json` (nuovi; i nomi dei json seguono quelli che `estrai.mjs` e `animazioni.mjs` scrivono)
- `apps/client/bench/scene/shell-salta.mjs` (nuovo), `apps/client/bench/scene.mjs`
- `docs/architecture/shell-behaviours.md`

Non toccare:
- `shells/scrittoio/frame/hints-row.ts` (di piano/cornice-finestra);
- l'editor Markdown;
- `ui/keyboard.ts` (T3 lo ha già preparato).

Dipende da: T3
Cosa fare:
1. **Il comando.** In `SHELL_COMMANDS` aggiungi `("shell.jump", Some("Alt-j"))`. Rigenera con `UPDATE_MIRROR=1 cargo test -p fub-host --test shell_keys_mirror`, poi lancia `cargo test -p fub-host` (anche gli altri specchi). La chiave `keys.shell.jump` nasce da `shell_keybinding_specs`, ed è una chiave della macchina (A2). Se `ui/keybindings.test.ts` trova un conflitto con `Alt-j`, fermati e scrivilo nel rapporto (D2: `F9` come riserva).
2. In `shells/scrittoio/commands.ts`, `declare({ id: "shell.jump", title, description, layer: "global", inFields: true, inModals: true, run })`. `run` apre Salta, o lo chiude se è aperto.
3. **Il comportamento**, da `salta.js` e da `LEGGIMI.md` 777–826:
   - **Tocco o tenuta.** Entro 300 ms è un tocco. Se Alt resta premuto oltre, Salta si chiude al rilascio di Alt (`keyup` dei modificatori tenuti).
   - **Chiusura.** Lo chiudono il comando di nuovo, Esc, un clic, la rotella, lo scorrimento di un riquadro, il ridimensionamento e la perdita del fuoco della finestra.
   - **Bersagli** (`targets.ts`). Sono gli elementi di `JMP_SEL` dentro l'app. Escludi quelli nascosti, `inert`, spenti, trasparenti (anche per un antenato) e coperti. Per sapere se un elemento è coperto, usa `elementFromPoint` in 3 punti. Nell'editor contano solo link e controlli, non i blocchi `contenteditable`. Un menu o il lanciatore aperto copre ciò che sta sotto.
   - **Ordine di lettura.** Righe di 14 px, poi da sinistra a destra.
   - **Lettere** (`labels.ts`). Prima la riga di casa (`JMP_ABC`), senza la lettera della scorciatoia stessa. Le coppie di lettere non sono mai prefisso di un'altra etichetta.
   - **Lettera battuta.**
     - Le altre etichette prendono `data-off`, e la lettera battuta prende l'accento.
     - Una lettera senza bersaglio fa tremare lo strato (`data-no`).
     - Backspace torna indietro di una lettera.
     - Le cifre si ingoiano.
     - Gli altri tasti chiudono Salta e passano.
   - **Posto dell'etichetta.**
     - Icone piccole e link: nell'angolo in alto a sinistra, sollevata.
     - Righe larghe e pulsanti: sul bordo sinistro, 7 px dentro, a metà altezza (in alto se l'elemento è più alto di 30 px).
     - Nodi SVG piccoli: al centro.
     - Se due etichette si toccano, prova 4 px a sinistra, poi 9 px su o giù, poi a destra.
   - **Arrivo.** Un campo prende il fuoco con il cursore in fondo; un nodo SVG riceve un `MouseEvent`; gli altri ricevono `click()`.
   - **Strato.** `z-index` 85 e niente eventi del puntatore. L'etichetta usa `--ink-bg` e `--ink-fg` (R5: `--text` e `--bg`) con un anello `--bg`.
   - **Moto ridotto:** solo dissolvenza. **Colori forzati:** `Highlight`.
   - **Ascoltatori.** Stanno in cattura solo mentre Salta è aperto, con un `Lifetime` e il suo disposer.
4. **Il suggerimento.** Usa `openHintSource(read)` di `editors/core/hints.ts`. Mentre Salta è aperto, `read` dà «Batti la lettera per arrivarci» ed Esc «chiudi». Una voce senza tasto la porta la scarta: se il primo testo non si vede, va nelle eccezioni (tabella «Differenze»).
5. **La pelle.** Pezzo `jump`, da `salta.css` (R3, R4: `jmp-*` → `jump-*`, `.no` → `[data-no]`, `.off` → `[data-off]`, `.rm` → la classe che il moto ridotto dell'app usa). Rigenera i derivati (R7).
6. **Il banco.**
   - La scena `shell-salta`: la finestra con l'albero e un foglio aperto, Salta aperto; una seconda scena con una lettera battuta.
   - La mappa `mappa-cornice-salta.mjs`. `comuni.mjs` di T6 non c'è ancora: scrivi `PROTOTIPO` nella mappa, con ramo `piano/cornice-impostazioni`, file `PLAN-ui/fub-simulatore.html` e radice `#win`. `STATI`: chiaro e scuro a 1280 e 760 (clic su `#luce [data-v=light|dark]` e su `#finestra [data-v=760|piena]`), più uno col moto ridotto (`[data-set="motion"][data-v="ridotto"]`). Nel prototipo Salta si apre con `page.keyboard.press("Alt+j")`, dopo un clic sulla finestra che le dà il fuoco. Pezzi: lo strato, un'etichetta a riposo, un'etichetta spenta, una lettera battuta. Animazioni: `jmp-no` (180 ms) e `jmp-dim` col moto ridotto.
7. Una voce «Salta» in `shell-behaviours.md`: cosa fa, i tasti, la regola del Mac.

Dal prototipo: `salta.js` (tutto), `salta.css` (tutto), `LEGGIMI.md` 777–826.
Casi limite:
- nessun bersaglio (Salta non si apre, e il suggerimento lo dice);
- più di 26 bersagli (coppie di lettere);
- un bersaglio che scompare mentre Salta è aperto;
- finestra ridimensionata;
- un menu aperto;
- le Impostazioni aperte (i bersagli sono solo dentro la finestra modale);
- composizione IME;
- il fuoco in un campo su Mac (non parte);
- il moto ridotto;
- un elemento sotto un altro trasparente.
Fatto quando:
- `npx vitest run src/shells/scrittoio/jump` è verde;
- i test provano l'ordine, le lettere senza prefissi, l'esclusione dei coperti e dei nascosti, Backspace, la chiusura alla rotella e il rilascio dopo la tenuta;
- `npm run bench:conformita -- --prototipo=cornice-salta` e `npm run bench:animazioni -- --prototipo=cornice-salta` sono verdi in chiaro e scuro, a 1280 e 760;
- la foto della scena `shell-salta` mostra le etichette nei posti del prototipo.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T6 · La cornice delle impostazioni: gruppi, pagine, testata

Perché: È l'impianto su cui entrano campi, pagine, anteprima e temi. Le pagine vengono dalla mappa di T1, non più da cinque schede fisse.
Tocca:
- `apps/client/src/panels/settings.ts`, `settings-state.ts`, `settings-filter.ts`, `settings-toc.ts`, `settings-rows.ts`
- `apps/client/src/panels/settings-nav.ts`, `apps/client/src/panels/settings-page.ts` (nuovi)
- `apps/client/src/panels/settings-form.ts`, `settings-components.ts`, `settings-vault.ts`
- `apps/client/src/panels/settings.test.ts`, `settings.form.test.ts`, `settings.components.test.ts`, `settings.list.test.ts`, `settings.shortcuts.test.ts`, `settings.theme-folder.test.ts`, `settings.drawing-engine.test.ts`, `settings.drawing-keys.test.ts`, `settings-model.test.ts` (solo i riferimenti alle schede)
- `apps/client/src/shells/scrittoio/preferences/index.ts` (il ritorno al punto di lettura: `dataset.settingsPage`), `apps/client/src/shells/scrittoio/preferences/preferences.test.ts`
- `apps/client/index.html` (righe 466–507), `apps/client/mobile.html`
- `apps/client/src/shell-finestra.e2e.test.ts`, `apps/client/src/shell-e2e-support.ts`
- `apps/client/src/dev/catalogo/pagina.test.ts`, `apps/client/src/dev/catalogo/catalogo.css`
- `apps/client/src/theme/scrittoio/skin/settings.css`, `apps/client/src/theme/scrittoio/anatomia/settings.ts`, i derivati di R7
- `apps/client/src/i18n/catalog-it-impostazioni.ts`, `catalog-en-impostazioni.ts`, `catalog-it-esplora.ts`, `catalog-en-esplora.ts`
- `apps/client/bench/conformita/cornice-impostazioni/comuni.mjs` (nuovo), `mappa-impostazioni-impianto.mjs`, `impostazioni-impianto.json`, `eccezioni-impostazioni-impianto.json` (nuovi, con i json delle animazioni)
- `apps/client/bench/scene/shell-impostazioni.mjs` (nuovo), `apps/client/bench/scene/impostazioni/impianto.mjs`, `campi.mjs`, `pagine.mjs`, `anteprima.mjs`, `scene.mjs`, `temi.mjs`, `scorciatoie.mjs` (nuovi; ognuno esporta i due elenchi di R10; T6 riempie solo `impianto.mjs`, gli altri nascono con due elenchi vuoti)
- `apps/client/bench/scene.mjs`, `apps/client/bench/scene/altre-pagine.mjs` (riga 262), `gesti-disegno.mjs` (riga 143), `shell-cornice.mjs` (riga 152), `shell-base-griglia.mjs` (riga 251)
- `docs/development/visual-bench.md`, `docs/architecture/frontend-and-ipc.md` (la parte delle impostazioni)

Non toccare:
- l'aspetto delle voci (T7), delle pagine speciali (T8), dell'anteprima (T9), delle scorciatoie (T10) e dei temi (T11);
- `settings-fields.ts`;
- la pagina Temi resta l'interfaccia di oggi fino a T11.

Dipende da: T1, T2, T4
Cosa fare:
1. **La navigazione** (`settings-nav.ts`). È la colonna di `settings.css` 1–65. Contiene:
   - quattro gruppi `.settings-tab-group`, con il titolo `settings.group.*`;
   - le pagine di `SETTINGS_PAGES`, ognuna `.settings-tab` con `[data-settings-page]`, icona, etichetta e `.settings-tab-count` (le voci modificate della pagina);
   - la ricerca `.settings-search` in alto.
   
   È un `tablist` con le frecce, Home e Fine (`setKey` del prototipo). La pagina scelta si ricorda nello stato, come la scheda di oggi. `SettingsTab` (riga 196 di oggi) diventa l'id di pagina.
2. **La pagina** (`settings-page.ts`):
   - la testata `.settings-page-head` (titolo, lead, `.settings-from` quando serve);
   - le sezioni della pagina dalla mappa, con `renderFormRow(entry, item)` per ogni voce che esiste;
   - in coda le voci che la mappa non nomina, con `fallbackPage`;
   - le voci delle sezioni `component` solo se il componente è montato.
   
   Le pagine speciali sono queste:

   | Pagina | Funzione |
   |---|---|
   | `scorciatoie` | `renderShortcuts` |
   | `info` | `renderAbout` |
   | `vault` | `renderVault` (`settings-vault.ts`) |
   | `componenti` | una funzione nuova in `settings-components.ts`: le card di `renderComponents` di oggi, più le sezioni dei componenti, con il riquadro del motore nella sezione `fub.draw` |
   | `temi` | il modulo di oggi della scelta del tema e della cartella dei temi |

3. **Il modulo.**
   - `renderForm` e il riquadro del motore (`settings-form.ts` 90–153) escono da `settings-form.ts`: la pagina li sostituisce.
   - `renderFormRow(entry, item?: LayoutItem)` riceve la voce della mappa. T7 la userà per il controllo; qui la passa e basta.
   - `patchRow` trova la pagina con `placeOf(key)`.
   - Le invarianti R11 restano.
4. **La ricerca** (`settings-filter.ts`). Cerca su tutte le pagine. Durante la ricerca la colonna segna le pagine con risultati, e la pagina mostra le voci trovate raggruppate per pagina. «Solo modificate» resta. Arrivare a una voce (`setGo`) apre la sua pagina, la scorre in vista e mette `data-flash` sulla riga per 1400 ms (T7 la veste).
5. **I riferimenti.** Aggiorna `data-tab` e i nomi delle schede in tutti i file di `Tocca`. `index.html` ha la struttura di oggi alle righe 466–507: diventa colonna più corpo, con gli hook stabili di R4.
6. **La pelle.** `settings.css` 1–65, 198–201 e le regole `@container` di T6 (tabella «Righe…»). Si applicano R4, R5 e R6. Il contenitore `settings / inline-size` va su `.settings-panel` (`settings.css:18`). La posizione e la misura della finestra restano quelle di oggi, con una voce `DA_COPRIRE` «attende T14». Rigenera i derivati.
7. **Il banco.**
   - **`comuni.mjs`.** Contiene:
     - `PROTOTIPO` di base: ramo `piano/cornice-impostazioni`, file `PLAN-ui/fub-simulatore.html`, radice `#win`;
     - `comandi`: clic su `#luce [data-v=light|dark]` e su `#finestra [data-v=760|1100|piena]`;
     - `STATI` chiaro e scuro per 1280, 1100 e 760, più uno col moto ridotto (`[data-set="motion"][data-v="ridotto"]`), più `telefono-chiaro` e `telefono-scuro` (viewport 390×844, nel prototipo `#finestra [data-v=piena]`). Se `#win` del prototipo non segue la viewport del telefono, togli i due stati e scrivi il motivo nelle eccezioni;
     - l'apertura delle impostazioni: nel prototipo `#rail-foot [data-act="settings"]`, nell'app `#open-settings`;
     - la scelta di una pagina: nel prototipo `.set-nav [data-set-page]`, nell'app `[data-settings-page]`.
   - **Le scene.** `shell-impostazioni.mjs` riunisce gli elenchi di `bench/scene/impostazioni/*.mjs` in `S_IMPOSTAZIONI` e `S_IMPOSTAZIONI_TELEFONO`. In `bench/scene.mjs` registrali una volta sola: il primo dentro `onPage("shell", […])` (riga 56), il secondo accanto a `S_TELEFONO` in `onPage("mobile", …)`. Così i task dopo aggiungono scene senza toccare `bench/scene.mjs`. Le scene di T6, in `impianto.mjs`:
     - una pagina per gruppo (finestra e telefono);
     - una ricerca con risultati;
     - una ricerca senza risultati (`.settings-empty-text`);
     - sul telefono anche le pagine `colore`, `componenti`, `temi` e `scorciatoie`, che i task dopo usano per le loro viste del telefono.
   - **La mappa** `impostazioni-impianto`. Pezzi: colonna, gruppo, scheda (riposo, sopra, scelta, a fuoco), testata, sezione, pulsanti, ricerca, vuoto. Animazioni: il passaggio da una pagina all'altra, come nel prototipo (`setRedraw`).
   - **La documentazione.** Un paragrafo in `docs/development/visual-bench.md` (mappe e scene delle impostazioni). In `frontend-and-ipc.md`, le pagine al posto delle schede.

Dal prototipo:
- `settings.css` 1–65, 198–201 e le regole di T6 in 303–354;
- `settings.js` `setGroups`, `setDrawNav`, `setMarks`, `setDrawBody`, `setRedraw`, `setGo`, `setJump`, `setFind`, `setText`, `settingsMount`, `settingsOpen`, e la parte di `setClick`/`setKey` che riguarda la navigazione.
Casi limite:
- una pagina con tutte le voci assenti (si nasconde e la colonna non la mostra);
- un componente spento (le sue sezioni spariscono);
- la ricerca che trova voci in pagine nascoste;
- cambio di lingua con la pagina aperta;
- una bozza a fuoco mentre arriva un evento (R11);
- una voce fuori mappa (va nella ricaduta);
- il telefono;
- l'apertura delle impostazioni con una pagina ricordata che non esiste più (si torna alla prima).
Fatto quando:
- `npx vitest run src/panels src/shells/scrittoio/preferences` è verde, con test nuovi in `settings.test.ts` per i gruppi e le pagine nell'ordine, la ricerca su più pagine, la ricaduta e la pagina ricordata;
- `npm run bench:conformita -- --prototipo=impostazioni-impianto` e `npm run bench:animazioni -- --prototipo=impostazioni-impianto` sono verdi in tutti gli stati, con eccezioni motivate;
- le foto delle scene mostrano colonna e testata come nel prototipo, in chiaro e scuro.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T7 · I controlli delle voci

Perché: Ogni voce prende il controllo del prototipo: card con figura, scelte brevi, tendina, interruttore, campo a passi, testo ed elenco.
Tocca:
- `apps/client/src/panels/settings-controls.ts` (nuovo), `apps/client/src/panels/settings-fields.ts`, `apps/client/src/panels/settings-form.ts`
- `apps/client/src/panels/settings.form.test.ts`, `settings.list.test.ts`, `apps/client/src/panels/settings-controls.test.ts` (nuovo)
- `apps/client/src/shells/scrittoio/preferences/index.ts` (togli le righe 38 e 40–43), `space-control.ts`, `zoom-control.ts`, `font-control.ts` (da togliere), `preferences.css` (le loro regole), `preferences.test.ts`
- `apps/client/src/theme/scrittoio/skin/settings-campi.css`, `apps/client/src/theme/scrittoio/anatomia/settings-campi.ts`, i derivati di R7
- `apps/client/src/i18n/catalog-it-impostazioni-campi.ts`, `catalog-en-impostazioni-campi.ts`, `catalog-it-cornice.ts`, `catalog-en-cornice.ts`
- `apps/client/bench/conformita/mappa-impostazioni-campi.mjs`, `impostazioni-campi.json`, `eccezioni-impostazioni-campi.json` (nuovi, con i json delle animazioni), `apps/client/bench/scene/impostazioni/campi.mjs`

Non toccare:
- `settings-components.ts`, `settings-vault.ts`, `settings-shortcuts.ts` (T8, T10);
- `accent-control.ts`, `preview.ts` (T9);
- `theme-settings.ts` (T11);
- `catalog-it-esplora.ts` (T8 in questa ondata).

Dipende da: T6
Cosa fare:
1. **`settings-controls.ts`.** Una funzione per controllo, scelta da `item.form`:
   - `cards`: radiogroup, figura `art`, nota `settings.card.<chiave>.<valore>`;
   - `segmented`: il `.segmented` dell'app (R4);
   - `pick`: il menu dell'app, `ui/menu.ts`, non un `<select>` nativo, come `set-pick` del prototipo;
   - `switch`;
   - `step`, cioè meno, valore, più. Usa `kit/number-field.ts` se i suoi gesti sono quelli di `stepBy`/`stepCommit` (frecce, Pagina su e giù, Invio, perdita del fuoco, limiti, errore); altrimenti porta la logica del prototipo;
   - `number`;
   - `text`;
   - `list`: chip, aggiungi, riordino col trascinamento e con la tastiera (`setAdd`, `setMove`, `setSort`);
   - `action`: un pulsante che invoca `item.command`, nascosto se il comando non c'è.
   
   Le dipendenze (`dep`): una voce che ha senso solo con un'altra scelta si spegne e lo dice (`setDeps`). L'errore di un campo va in `.setting-field-error` (`setErr`).
2. **`settings-fields.ts`.** `renderRow` chiama il controllo della mappa quando c'è `item`, e altrimenti il controllo di oggi per tipo. Restano: tasto «ripristina» (`.setting-reset`), sorgente, modificata, bozze (R11). Il lampo `data-flash` di T6 si veste qui. Il file ha 732 righe; se supera 1200, i controlli restano in `settings-controls.ts`.
3. **`settings-form.ts`.** `renderFormRow` passa `item` alle righe. Le sezioni `lay: "togs"` diventano l'elenco compatto a due colonne; le sezioni `lay: "bare"` sono una voce sola senza etichetta.
4. **Togli le vesti di oggi** di spazio, ingrandimento e caratteri (`preferences/index.ts` righe 38 e 40–43, i tre file, le regole in `preferences.css`). I loro casi vanno in `settings.form.test.ts`, provati sui controlli nuovi. Se `rows.ts` o `radios.ts` restano senza chi li importa, toglili.
5. **La pelle.** `settings.css` 66–168 (salvo 120–129), 304–306, 688–698, 707–711. Si applicano R4 (`.tog` → `.setting-switch`), R5 e R6. Rigenera i derivati.
6. **Il banco.**
   - Le scene, una per controllo: riposo, sopra, a fuoco, scelto, spento, errore. Più una sezione `togs`, una voce `dep` spenta, un elenco lungo e il lampo.
   - La mappa `impostazioni-campi`. Animazioni: `set-flash` (1400 ms), il cambio dell'interruttore, la scelta di una card.

Dal prototipo: `settings.css` 66–168, 304–306, 688–698, 707–711; `settings.js` `setItemHTML`, `setPaintItem`, `setCtl`, `setChips`, `setDeps`, `setErr`, `setOptV`, `setGlyph`, `setStep`, `stepSpec`, `stepNum`, `stepVal`, `setStepPaint`, `stepErr`, `stepPut`, `stepBy`, `stepRead`, `stepCommit`, `setAdd`, `setMove`, `setSort`.
Casi limite:
- valore fuori dai limiti scritto a mano;
- testo vuoto;
- elenco vuoto ed elenco con 200 voci;
- doppio clic veloce su più (una scrittura in volo per chiave, R11);
- voce in attesa (`attende`): non si mostra;
- scelta che l'host rifiuta (il valore torna quello di prima, e l'errore si vede);
- tastiera sola;
- lettore di schermo (ruoli e `aria-*` del prototipo);
- telefono.
Fatto quando:
- `npx vitest run src/panels src/shells/scrittoio/preferences` è verde, con test per ogni controllo (scrittura, rifiuto, limiti, tastiera, dipendenze) in `settings-controls.test.ts`;
- `npm run bench:conformita -- --prototipo=impostazioni-campi` e `npm run bench:animazioni -- --prototipo=impostazioni-campi` sono verdi in tutti gli stati;
- le foto mostrano i controlli come nel prototipo, in chiaro e scuro.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T8 · Componenti e Informazioni

Perché: La pagina Componenti diventa una griglia di card (accendi, consenso, impostazioni del componente dentro la card). Informazioni prende il marchio del prototipo.
Tocca:
- `apps/client/src/panels/settings-components.ts`, `apps/client/src/panels/settings-components-card.ts` (nuovo, solo se il primo supera 1200 righe)
- `apps/client/src/panels/settings-vault.ts` (`renderAbout`), `apps/client/src/panels/about.ts`
- `apps/client/src/panels/settings-motore.ts`, `settings-motore-corpo.ts` (solo il posto del riquadro nella card)
- `apps/client/src/panels/settings.components.test.ts`, `settings.drawing-engine.test.ts`
- `apps/client/src/theme/scrittoio/skin/settings-pagine.css`, `apps/client/src/theme/scrittoio/anatomia/settings-pagine.ts`, i derivati di R7
- `apps/client/src/i18n/catalog-it-impostazioni-pagine.ts`, `catalog-en-impostazioni-pagine.ts`, `catalog-it-esplora.ts`, `catalog-en-esplora.ts`
- `apps/client/bench/conformita/mappa-impostazioni-pagine.mjs`, `impostazioni-pagine.json`, `eccezioni-impostazioni-pagine.json` (nuovi), `apps/client/bench/scene/impostazioni/pagine.mjs`

Non toccare:
- `settings-fields.ts`, `settings-form.ts`, `settings-controls.ts` (T7 in questa ondata);
- il consenso e lo stato dei componenti nell'host;
- `catalog-it-cornice.ts`.

Dipende da: T6
Cosa fare:
1. **Le card** (`setCompsHTML`). Ogni componente è una card `.components-card` con:
   - icona, nome e descrizione;
   - lo stato («Attivo in questo vault» / «Non attivo»);
   - l'interruttore;
   - il consenso (menu), se il componente lo chiede;
   - un pulsante che apre la card e mostra le sue voci.
   
   Le parti in più che l'app ha oggi (versione, provenienza, togli, attese, profilo) stanno dentro la card aperta (D6 approvata). Il riquadro del motore del disegno sta nella card di `fub.draw`.
2. **«Installa un componente»:** la sezione del prototipo, con il pulsante di oggi.
3. **Informazioni** (`setAboutHTML`, senza «Questo simulatore»): marchio, versione, licenza, aggiornamenti (il pulsante di oggi), i collegamenti di `about.ts`.
4. **La pelle.** `settings.css` 236–266 nel pezzo `settings-pagine` (R4: `set-comp*` → `components-*`, `set-brand` → `about-brand`, `set-logo` → `about-logo`). Si applicano R5 e R6. Rigenera i derivati.
5. **Il banco.**
   - Le scene: componenti con una card aperta, un componente spento, un componente che aspetta il consenso, nessun componente installato, Informazioni.
   - La mappa `impostazioni-pagine`. Animazioni: l'apertura della card, se il prototipo la anima.

Dal prototipo: `settings.css` 236–266; `settings.js` `setCompsHTML`, `setAboutHTML` (senza la sezione «Questo simulatore»).
Casi limite:
- un componente con errore di montaggio;
- un consenso negato;
- un componente senza voci (niente pulsante «apri»);
- il nome lunghissimo;
- 30 componenti;
- un componente tolto mentre la card è aperta;
- aggiornamenti senza rete (il messaggio di oggi).
Fatto quando:
- `npx vitest run src/panels` è verde, con test per apertura, interruttore, consenso e riquadro del motore nella card;
- `npm run bench:conformita -- --prototipo=impostazioni-pagine` è verde in tutti gli stati;
- le foto mostrano le card come nel prototipo, in chiaro e scuro.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T9 · L'anteprima dal vivo e le tinte

Perché: Mentre si tocca una voce, l'anteprima accanto mostra che cosa cambia: la finestra in miniatura, il colore, i caratteri, lo spazio.
Tocca:
- `apps/client/src/shells/scrittoio/preferences/anteprima/` (nuova: `pannello.ts`, `mini-finestra.ts`, `figure.ts`, `scena-win.ts`, `scene.ts` con il registro delle scene, e i loro test)
- `apps/client/src/shells/scrittoio/preferences/accent-control.ts`, `preview.ts` (da togliere), `apps/client/src/shells/scrittoio/preferences/index.ts`, `preferences.css`, `preferences.test.ts`
- `apps/client/src/panels/settings-hue.ts` (nuovo), `apps/client/src/panels/settings-controls.ts` (solo lo smistamento di `hue`), `apps/client/src/panels/settings-page.ts` (il posto dell'anteprima)
- `apps/client/src/theme/scrittoio/skin/settings-anteprima.css`, `apps/client/src/theme/scrittoio/anatomia/settings-anteprima.ts`, i derivati di R7
- `apps/client/src/i18n/catalog-it-impostazioni-anteprima.ts`, `catalog-en-impostazioni-anteprima.ts`, `catalog-it-cornice.ts`, `catalog-en-cornice.ts`
- `apps/client/bench/conformita/mappa-impostazioni-anteprima.mjs`, `impostazioni-anteprima.json`, `eccezioni-impostazioni-anteprima.json` (nuovi, con i json delle animazioni), `apps/client/bench/scene/impostazioni/anteprima.mjs`

Non toccare:
- `settings-shortcuts.ts`, `skin/settings-pagine.css` (T10);
- `catalog-it-esplora.ts`;
- i temi (`theme/theme.ts`).

Dipende da: T7
Cosa fare:
1. **Il pannello** (`pvMount`, `pvShow`, `pvPaint`, `pvCap`, `pvFocus`, `pvTry`, `pvStop`, `pvClock`, `pvPlay`). Le pagine con `scene` lo hanno.
   - **Posto.** Accanto alle voci quando il contenitore `settings` è largo almeno 1160 px; sopra, in fascia, quando è più stretto (le regole `@container` di T9).
   - **Scena.** È quella della pagina, o quella della voce sotto mano (`item.scene`).
   - **Valori.** L'anteprima mostra i valori della pagina, compresa la bozza della voce a fuoco, prima di scriverli.
   - **Ciò che si accende.** Passando su una voce si accende ciò che dice `item.hl` (`SET_HIGH`, `setHover`). `item.cam` stringe sull'angolo del foglio.
   - **Voci `live`.** Si applicano subito alla finestra vera: è il comportamento di oggi delle Preferenze.
2. **La finestra in miniatura** (`pwHTML`, `pwPaint`), le **figure** delle card (`pvFigs`, `pvArt`, …) e la **scena `win`**.
3. **Il registro delle scene** (`scene.ts`): `registerScene(id, { html, paint })`. T12 vi aggiunge le altre sette. Una scena che non c'è mostra solo la miniatura.
4. **Le tinte** (`settings-hue.ts`): il controllo `hue` di `settings.css` 120–129 e la striscia 699–706. Sostituisce `accent-control.ts`. Lo smistamento in `settings-controls.ts` chiama `settings-hue.ts`.
5. Togli `preview.ts` e `accent-control.ts`, e le righe di `preferences/index.ts` che li montano. Se `rows.ts`/`radios.ts` restano senza importatori, toglili.
6. **La pelle.** `settings.css` 120–129, 271–302, 355–363, 424–485, 699–706, e le regole `@container` su `.set-pv`/`has-pv`. Si applicano R4 (`pv-*`, `pw-*`, `fg-*`, `hue-*`), R5 e R6. `--w`, `--c` e `--h` si scrivono con `setProperty`. I colori locali seguono R5. Rigenera i derivati.
7. **Il banco.**
   - Le scene: colore (anteprima accanto, a 1280), lo stesso a 1100 e 760 (in fascia), una voce sotto mano con `hl`, una tinta scelta, il telefono.
   - La mappa `impostazioni-anteprima`. Animazioni: le transizioni di `.pv-stage` (opacità e filtro, 200 ms), il cambio di scena, la tinta.

Dal prototipo: `settings.css` 120–129, 271–302, 355–363, 424–485, 699–706 e le regole `.set-pv`/`has-pv` in 303–354; `settings-preview.js` (tutto, salvo i corpi delle scene `foglio`, `scrittura`, `formula`, `griglia`, `vault`, `data`, `firma`); `settings.js` `SET_HIGH`, `setLive`, `setHover`.
Casi limite:
- pagina senza scena;
- contenitore che passa sopra e sotto 1160 px mentre è aperta;
- valore non valido in bozza (l'anteprima mostra l'ultimo valido);
- tema con una sola luce;
- contrasto alto;
- moto ridotto (niente transizioni);
- scrittura rifiutata dall'host (l'anteprima torna indietro).
Fatto quando:
- `npx vitest run src/shells/scrittoio/preferences src/panels` è verde, con test sul registro, sulla scena scelta per voce, sulla bozza mostrata e sul ritorno dopo il rifiuto;
- `npm run bench:conformita -- --prototipo=impostazioni-anteprima` e `npm run bench:animazioni -- --prototipo=impostazioni-anteprima` sono verdi in tutti gli stati;
- le foto mostrano la miniatura come nel prototipo, in chiaro e scuro.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T10 · La pagina delle scorciatoie

Perché: Una riga per comando, con la combinazione che lo esegue: un clic la cambia, e la diagnosi dice subito un conflitto o un tasto riservato.
Tocca:
- `apps/client/src/panels/settings-shortcuts.ts`, `apps/client/src/panels/settings.shortcuts.test.ts`
- `apps/client/src/theme/scrittoio/skin/settings-pagine.css`, `apps/client/src/theme/scrittoio/anatomia/settings-pagine.ts`, i derivati di R7
- `apps/client/src/i18n/catalog-it-scorciatoie.ts`, `catalog-en-scorciatoie.ts`, `catalog-it-esplora.ts`, `catalog-en-esplora.ts`
- `apps/client/bench/conformita/mappa-impostazioni-scorciatoie.mjs`, `impostazioni-scorciatoie.json`, `eccezioni-impostazioni-scorciatoie.json` (nuovi), `apps/client/bench/scene/impostazioni/scorciatoie.mjs`

Non toccare:
- `ui/commands.ts` (si usa, non si cambia);
- `settings-disegno.ts` (la sezione «Disegno completo» resta com'è);
- `WAIT_MS` (resta 2000);
- `settings-controls.ts`, `skin/settings-anteprima.css` (T9).

Dipende da: T6, T8
Cosa fare:
1. **Le sezioni.**
   - **«Comandi di questa finestra»:** i comandi della shell (`command.run !== null`), con un tasto modificabile ciascuno.
   - **«Comandi dei componenti»:** i comandi dichiarati (`command.spec`), modificabili come oggi (tabella «Differenze»).
   - **«Tasti fissi»:** sola lettura, da `KEYS_FIXED`. Per ogni tasto, controlla nel codice che esista nell'app: Ctrl+Invio su una nota, F2 nell'albero, Canc nell'albero, Esc. Mostra solo quelli veri e scrivi gli altri nel Registro.
   - **«Disegno completo»:** resta com'è.
2. **Il tasto** (`keyCaps`, `setKeyCtl`, `keyEdit`, `keyCommit`).
   - A riposo è una fila di tasti `kbd`. Un clic lo trasforma in un campo.
   - Invio salva solo se `validateKeybinding` è valido; Esc annulla.
   - Perdere il fuoco con un valore non valido lo dimentica.
   - La diagnosi (`keybindingIssues`, riga 1308 di `commands.ts`) va sulla riga `[data-issue]` con il testo di oggi (`shortcutDiagnostic`).
3. **Il filtro** della pagina cerca per titolo, id o combinazione (`setKeysFilter`). Con il filtro vuoto e nessun comando, il testo vuoto del prototipo.
4. **La pelle.** `settings.css` 229–235 e 712–728 nel pezzo `settings-pagine` (R4: `sk-*` → `settings-key-*`). Si applicano R5 e R6. Rigenera i derivati.
5. **Il banco.**
   - Le scene: pagina intera, un tasto in modifica, un conflitto, un tasto riservato, un filtro senza risultati.
   - La mappa `impostazioni-scorciatoie`.

Dal prototipo: `settings.css` 229–235, 712–728; `keys.js` (tutto: `kbParse`, `kbIssues`, `kbWhich` sono il modello, ma la grammatica vera resta quella di `ui/commands.ts`); `settings.js` `setKbd`, `keyCaps`, `setKeyCtl`, `keyEdit`, `keyCommit`, `setKeysPaint`, `setKeysFilter`, `setKeysHTML`, `KEYS_FIXED`.
Casi limite:
- combinazione riservata;
- combinazione già usata da un altro comando;
- sequenza di due accordi;
- campo vuoto (toglie la scorciatoia);
- Mac (⌘ e ⌥ nei tasti mostrati, `displayBinding`);
- comando senza tasto;
- un comando di componente che sparisce mentre la pagina è aperta;
- composizione IME nel campo.
Fatto quando:
- `npx vitest run src/panels/settings.shortcuts.test.ts` è verde, con test per Invio valido e non valido, Esc, perdita del fuoco, diagnosi e filtro;
- `npm run bench:conformita -- --prototipo=impostazioni-scorciatoie` è verde in tutti gli stati;
- le foto mostrano i tasti come nel prototipo, in chiaro e scuro.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T11 · La galleria dei temi

Perché: La pagina Temi mostra i temi installati come card con la loro miniatura. Uno si prova senza sceglierlo, e le voci del tema stanno sotto.
Tocca:
- `apps/client/src/panels/settings-temi.ts` (nuovo), `apps/client/src/panels/settings-temi.test.ts` (nuovo)
- `apps/client/src/panels/settings-page.ts` (la pagina `temi` chiama la galleria)
- `apps/client/src/shells/scrittoio/preferences/theme-settings.ts` (la sezione «Le voci del tema»), `apps/client/src/shells/scrittoio/preferences/index.ts`
- `apps/client/src/panels/theme-folder.ts` (solo dove si mostra), `apps/client/src/panels/settings.theme-folder.test.ts`
- `apps/client/src/theme/scrittoio/skin/settings-temi.css`, `apps/client/src/theme/scrittoio/anatomia/settings-temi.ts`, i derivati di R7
- `apps/client/src/i18n/catalog-it-impostazioni-temi.ts`, `catalog-en-impostazioni-temi.ts`, `catalog-it-esplora.ts`, `catalog-en-esplora.ts`
- `apps/client/bench/conformita/mappa-impostazioni-temi.mjs`, `impostazioni-temi.json`, `eccezioni-impostazioni-temi.json` (nuovi, con i json delle animazioni), `apps/client/bench/scene/impostazioni/temi.mjs`

Non toccare:
- `theme/theme.ts` (si usano `themeCatalog`, `previewTheme`, `selectTheme`, `cancelThemePreview`, `currentThemeId`, senza cambiarli);
- la cartella dei temi e la loro installazione nell'host;
- `shells/scrittoio/preferences/scene/` (T12).

Dipende da: T9
Cosa fare:
1. **La galleria** (`thGalleryHTML`, `thItemHTML`, `thMount`, `thSync`). Una card per tema installato (D3 approvata) con nome, versione, fiducia e luci. La miniatura `.prefs-theme-*` ha i colori del tema:
   - letti dal foglio del tema con `api.readTheme(id, luce)`, dalle proprietà personalizzate di `:root`;
   - un token che manca vale quello di serie;
   - per Scrittoio valgono i token correnti dell'app.
2. **Prova e scelta** (`thPick`, `thSwap`, `thGo`, `thCancel`, `thApply`, `thDock`, `thLeave`).
   - Un clic prova il tema (`previewTheme`). Il pannello in basso `data-*` (al posto della riga 196 del prototipo) offre «Usa questo tema» (`selectTheme`) e «Annulla» (`cancelThemePreview`).
   - Uscire dalla pagina senza scegliere annulla la prova.
   - Un tema senza la luce corrente lo dice, e prova la luce che ha.
3. **«Le voci del tema»** (`thLayersHTML`, `thStripHTML`). Le voci che il tema dichiara (`theme-settings.ts`) diventano una sezione della pagina. Nelle pagine `colore`, `testo` e `spazio` (`strip: true`) c'è in testa la striscia del tema che si sta regolando.
4. **I frammenti CSS** (`thSnipHTML`, `snipRead`, `snipDoc`, `snipText`): la voce `appearance.css-snippets` con controllo `snippets`.
5. **La cartella dei temi** (installa, collega, diagnosi): le parti di oggi di `theme-folder.ts`, nella sezione del prototipo.
6. **La pelle.** `settings.css` 169–227 (salvo 198–201) nel pezzo `settings-temi`. Si applicano R4 (`th-*` → `prefs-theme-*`), R5 e R6; `conic-gradient` diventa `linear-gradient`. Rigenera i derivati.
7. **Il banco.**
   - Le scene: galleria con un tema installato di prova, un tema in prova (pannello in basso), un tema con una sola luce, un tema rifiutato (diagnosi), la striscia nella pagina Colore.
   - La mappa `impostazioni-temi`. Animazioni: `th-dock-in`.

Dal prototipo: `settings.css` 169–227 (salvo 198–201); `settings-themes.js` (tutto, salvo `pal`, `thBase` e le parti di Seppia e Notte).
Casi limite:
- nessun tema installato (solo Scrittoio);
- un tema che non si legge (`readTheme` fallisce: la card lo dice, la galleria resta);
- un tema tolto mentre è in prova;
- una prova lenta superata da un'altra (vince l'ultima, R11 e la regola delle gare);
- un cambio di luce durante la prova;
- un tema con voci e senza voci;
- un frammento CSS rifiutato dal sanificatore.
Fatto quando:
- `npx vitest run src/panels src/shells/scrittoio/preferences` è verde, con test su prova, annulla, uscita dalla pagina, gara fra due prove e tema illeggibile;
- `npm run bench:conformita -- --prototipo=impostazioni-temi` e `npm run bench:animazioni -- --prototipo=impostazioni-temi` sono verdi in tutti gli stati;
- le foto mostrano la galleria come nel prototipo, in chiaro e scuro.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T12 · Le scene dell'anteprima

Perché: Nelle pagine Testo, Editor, Mentre scrivi, File, Generali e nelle voci di formula, griglia e firma, l'anteprima mostra la cosa vera: un foglio, un testo che si scrive, un albero, una data.
Tocca:
- `apps/client/src/shells/scrittoio/preferences/scene/` (nuova: `foglio.ts`, `scrittura.ts`, `formula.ts`, `griglia.ts`, `vault.ts`, `data.ts`, `firma.ts`, `index.ts` che le registra, e i loro test)
- `apps/client/src/shells/scrittoio/preferences/anteprima/scene.ts` (solo l'import di `scene/index.ts`)
- `apps/client/src/theme/scrittoio/skin/settings-scene.css`, `apps/client/src/theme/scrittoio/anatomia/settings-scene.ts` (nuovi), `apps/client/src/theme/scrittoio/skin/order.ts`, `apps/client/src/theme/scrittoio/anatomia.ts`, i derivati di R7
- `apps/client/src/i18n/catalog-it-impostazioni-anteprima.ts`, `catalog-en-impostazioni-anteprima.ts` (e `catalog-it-cornice.ts`/`catalog-en-cornice.ts` solo se serve, R8)
- `apps/client/bench/conformita/mappa-impostazioni-scene.mjs`, `impostazioni-scene.json`, `eccezioni-impostazioni-scene.json` (nuovi, con i json delle animazioni), `apps/client/bench/scene/impostazioni/scene.mjs`

Non toccare:
- `settings-temi.ts`, `theme-settings.ts`, `skin/settings-temi.css` (T11);
- `catalog-it-esplora.ts`;
- l'editor Markdown (la scena `scrittura` è un disegno, non un editor).

Dipende da: T9
Cosa fare:
1. Porta i sette corpi di `PV_SCENES` (`settings-preview.js` da `foglio`, riga 116, a `firma`), uno per file. Ognuno si registra con `registerScene`.
   - **Valori.** Una scena legge i valori dalla funzione `get` che il pannello le passa.
   - **Variabili.** Le scrive con `setProperty`, mai con l'attributo `style`.
   - **Misure.** Sono in `em`, come nel prototipo.
2. **La pelle.** È il pezzo nuovo `settings-scene`, con `settings.css` 486–687, registrato dopo `settings-anteprima` (R3). Si applicano R4 (`sc-*`, `pf-*`, `pe-*`, `fx-*`, `gx-*`, `pt-*`, `pd-*`, `fm-*` → `prefs-scene-*`), R5 (colori locali `--aq-*`, `--au-*`, `--bp-*`, `--ik-*` con la notte) e R6. Rigenera i derivati.
3. **Il banco.**
   - Le scene: una per scena dell'anteprima, a 1280, in chiaro e scuro.
   - La mappa `impostazioni-scene`. Animazioni: `pv-blink` (cursore, 1,1 s a passi), `pv-pulse` (1,4 s), e il moto ridotto che le ferma.

Dal prototipo: `settings.css` 486–687; `settings-preview.js` righe 116–230 circa (i corpi delle sette scene; `PE_SRC`, `PX_PATH`, `pvLink`, `pvDate`, `pvHour`, `PV_DAYS`, `pvFirst` che usano).
Casi limite:
- carattere che non c'è sul sistema (ricade come nel prototipo, `setFont`);
- primo giorno della settimana domenica o lunedì;
- formato della data non valido in bozza;
- lingua inglese;
- moto ridotto;
- contenitore molto stretto (le scene sono in `em`).
Fatto quando:
- `npx vitest run src/shells/scrittoio/preferences` è verde, con un test per scena (valori letti da `get`, nessun attributo `style` nel markup);
- `npm run bench:conformita -- --prototipo=impostazioni-scene` e `npm run bench:animazioni -- --prototipo=impostazioni-scene` sono verdi in tutti gli stati;
- le foto mostrano le scene come nel prototipo, in chiaro e scuro.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T13 · I token veri, la manopola e la guida della navigazione

Perché: Quando piano/cornice-finestra porta i token, la manopola `.segm` e la riga dell'albero con la sua guida, le impostazioni li usano, e le voci `DA_COPRIRE` spariscono.
Tocca:
- `apps/client/src/theme/scrittoio/skin/settings.css`, `settings-campi.css`, `settings-pagine.css`, `settings-anteprima.css`, `settings-temi.css`, `settings-scene.css`, `jump.css`, le loro anatomie, i derivati di R7
- `apps/client/src/panels/settings-nav.ts` (la guida `.settings-tab-glide`)
- le mappe delle impostazioni e di Salta, con i loro json ed eccezioni
- `apps/client/bench/scene/impostazioni/impianto.mjs`

Non toccare:
- `foundation.css` e i token: sono di piano/cornice-finestra;
- la riga dell'albero vera (`.tree-row` dell'albero): si usa la sua forma, non la si cambia.

Dipende da: T6, T7, T8, T9, T10, T11, T12, T5. Parte solo dopo che piano/cornice-finestra ha in `main` i token di R5, la manopola `.segm` e la riga dell'albero con la sua guida a molla.
Cosa fare:
1. Sostituisci ogni token di R5 col token vero. Togli le voci `DA_COPRIRE` che ne nascono: `verifica.mjs` dice quali ora coincidono.
2. La scelta breve (`segmented`) prende la manopola `.segm` della cornice, nella forma che piano/cornice-finestra le dà.
3. **La guida della navigazione** (`setGlide`, `core.js` 77 `glider`). Una barra `.settings-tab-glide` scivola sotto la pagina scelta con la molla `soft` di `apps/client/src/moto/spring.ts` (`SPRINGS`, `launch`/`animate` di `moto/animate.ts`), e si allunga in verticale durante il viaggio (`scaleY`). Col moto ridotto salta senza moto. Le schede prendono la forma della riga dell'albero.
4. Riestrai i valori attesi delle mappe toccate. Aggiungi l'animazione della guida a `ANIMAZIONI` di `impostazioni-impianto`.

Dal prototipo: `core.js` 77 (`glider`); `settings.js` `setGlide`, `setDrawNav`; `tree.css` (la riga); `tokens.css` (`.segm`).
Casi limite:
- cambio di pagina veloce (la molla riparte dal punto in cui è);
- pagina nascosta;
- ricerca attiva (la guida segue la pagina scelta);
- moto ridotto;
- ridimensionamento.
Fatto quando:
- nessuna voce `DA_COPRIRE` con «attende piano/cornice-finestra» resta nelle mappe di questo piano;
- `npm run bench:conformita` e `npm run bench:animazioni` sono verdi su tutte le mappe delle impostazioni e di Salta;
- l'animazione della guida coincide col prototipo (curva, durata, allungamento).
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T14 · Le impostazioni in una linguetta

Perché: Nel prototipo le impostazioni sono una scheda come le altre, a tutto foglio. Si lavora con le impostazioni accanto a una nota.
Tocca:
- `apps/client/src/panels/settings.ts`, `apps/client/src/panels/settings-page.ts`, `apps/client/src/panels/settings-state.ts`
- `apps/client/src/panels/settings.test.ts`
- `apps/client/index.html`, `apps/client/mobile.html` (il posto delle impostazioni)
- `apps/client/src/theme/scrittoio/skin/settings.css`, `apps/client/src/theme/scrittoio/anatomia/settings.ts`, i derivati di R7
- `apps/client/src/shell-finestra.e2e.test.ts`, `apps/client/src/shell-e2e-support.ts`
- `apps/client/bench/conformita/mappa-impostazioni-impianto.mjs`, i suoi json ed eccezioni, `apps/client/bench/scene/impostazioni/impianto.mjs`
- `docs/architecture/frontend-and-ipc.md`, `docs/architecture/shell-behaviours.md`

Non toccare:
- il tipo di linguetta e il suo registro: sono di piano/cornice-finestra, e qui si usano;
- `foundation.css`.

Dipende da: T13. Parte solo dopo che piano/cornice-finestra ha in `main` la linguetta di un tipo non documento (una scheda che una parte della shell possiede).
Cosa fare:
1. Le impostazioni si aprono in una linguetta, con lo stesso pannello di oggi e gli stessi hook (R4), dentro il foglio: niente finestra modale, niente velo.
   - `#open-settings` e il comando delle impostazioni aprono la linguetta, o la portano davanti se c'è già.
   - Chiudere la linguetta chiude le impostazioni.
   - Una sola linguetta delle impostazioni per finestra.
2. **Le scorciatoie.** Senza finestra modale, i comandi tornano a valere con le impostazioni aperte. Controlla in `shell-finestra.e2e.test.ts` che Ctrl+N crei una nota con le impostazioni aperte (oggi la finestra modale lo ferma), e scrivilo in `shell-behaviours.md`.
3. Togli la voce `DA_COPRIRE` «attende T14» (posizione e misura).
4. **Il telefono.** Se la linguetta non c'è sul telefono, il telefono resta com'è: scrivilo nelle eccezioni.

Dal prototipo: `settings.css` 1–65 (la scheda a tutto foglio: `.settings { position: absolute; inset: 0 }`); `core.js` (come si apre la scheda delle impostazioni).
Casi limite:
- impostazioni già aperte;
- due finestre;
- chiusura con una bozza a fuoco (la bozza si salva o resta, come oggi alla chiusura della finestra);
- ripristino della sessione con la linguetta aperta;
- il telefono.
Fatto quando:
- `npx vitest run src/panels` è verde, e i test e2e `shell-finestra` provano l'apertura in linguetta, il ritorno davanti e la chiusura;
- `npm run bench:conformita -- --prototipo=impostazioni-impianto` è verde senza la voce «attende T14»;
- le foto mostrano le impostazioni a tutto foglio come nel prototipo.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare
