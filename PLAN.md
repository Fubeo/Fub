# Piano: Cronologia ad albero

Branch: piano/cronologia-albero
Obiettivo: la Cronologia di una nota diventa un albero. Se torni a una versione di prima e riprendi a scrivere, quello che c'era dopo non sparisce: resta in un suo ramo. Guardi una versione nella pagina stessa, la confronti con adesso e la ripristini con un clic, con «Annulla».
Perché: oggi le versioni sono una lista. Un ripristino seguito da una modifica mescola due strade nella stessa fila, e il pannello mostra le versioni come righe di testo nel margine. Il prototipo approvato («Fub, la cornice nuova», modulo `history`) disegna l'albero, la banda della versione e il confronto nella pagina.
Fuori scope:
- il riquadro del margine che ospita la Cronologia (lo fa `piano/cornice-margine`): qui si fa il contenuto;
- i token, la barra di formato, le linguette, il pane header, l'aspetto dei toast, le icone di base (`piano/cornice-finestra`);
- l'interfaccia delle impostazioni di ritenzione (`piano/impostazioni`);
- il «Confronta» del conflitto fra disco e testo non salvato (è dell'avviso di conflitto, non della Cronologia);
- CAS+zstd e l'impostazione «tieni le copie intere» (memoria `versioni-compatte`): il piano li lascia possibili, non li fa;
- la shell del telefono (`mobile.html`): lì resta la forma di riserva del pannello, che funziona già;
- l'editor Markdown.
Assunzioni:
- Tutte le 4 scelte consigliate sono state approvate dall'utente il 2026-12-01 e registrate in `DECISIONS.md` (nessuna domanda aperta).
- `piano/cornice-finestra` porta i sei token che il modulo usa e l'app non ha ancora: `--ins`, `--ins-wash`, `--del`, `--del-wash`, `--chg-wash`, `--sel` (controllato il 29/11 su origin/main e3ef6cdfd). Porta anche `.titlebar-btn` con la variabile `--b` del prototipo. Se T6 parte prima, il coder si ferma e lo scrive.
- Finché il riquadro del margine non c'è, la Cronologia si disegna dove sta oggi: la view `history` nella barra di destra (`ViewSurface::RightSidebar`).
Ondate: T1 T2 | T3 T4 | T5 T6 | T7 T8 T11 | T9 | T10
Prototipo: `PLAN-ui/fub-simulatore.html`, il simulatore «Fub, la cornice nuova» approvato dall'utente (artifact https://claude.ai/artifact/865K1bxKB1AfoWsRCssUmu, solo da leggere). Copiato il 29/11/2026 alle 20:46 da `~/.cache/fub-prealpha/simulatore-cornice/out/` con il suo `editor.html`. Il modulo della Cronologia è in `PLAN-ui/history.js`, `PLAN-ui/history.css` e `PLAN-ui/embed.css`, uguali byte per byte a `src/` del simulatore. Una ricostruzione del simulatore delle 21:28 dello stesso giorno cambia altri moduli (impostazioni, dialoghi, menu), non questi tre.

## Modifiche

- 2026-12-05 · Sostituita la tabella condizionale `## Domande e task` (riferita a `DOMANDE.md` eliminato) con `## Decisioni approvate` (D1–D4 del 2026-12-01); normalizzata la riga `Casi limite:` in `T1`; aggiunte firme esplicite in `T8` (`FakeHistoryModel`) e `T11` (`DeltaCache` / `compute_retroactive_deltas`) rimuovendo la riga condizionale in `T11`, e marcati `(nuovo, generati)` i 3 file JSON di conformità in `T10`. · Perché: chiusura completa dei rilievi dell'audit del 2026-12-05.
- 2026-12-01 · chiuse tutte le 4 scelte consigliate in `DECISIONS.md` (punte rami tenute fino al limite giorni, stati non disegnati con i componenti esistenti, bottone Copia tenuto, delta retroattivo calcolato al volo in memoria).

## Come si legge questo piano

- **Il formato su disco viene prima di tutto.** T1–T4 fissano autorità, schema, migrazione e compatibilità. Nessun task di interfaccia (T5–T10) parte prima che T1, T3 e T4 siano uniti.
- **Il prototipo è il riferimento.** HTML e CSS si spostano nell'app, non si riscrivono. Le differenze imposte dall'app sono nella sezione «Differenze dal prototipo», ognuna col suo motivo. Una differenza nuova si scrive lì, nel `Registro` di `DECISIONS.md`, prima di unire.
- **I nomi.** «Versione» è una voce della cronologia. «Fotografia» è una versione che è stata il contenuto del file. «Testo conservato» è una versione con la nota (`VersionStore::keep`). «Testa» (`head`) è la versione da cui la nota riparte adesso. «Ramo» è una strada lasciata da parte. «Punta» è una versione senza figli.

## Il formato su disco

Questa sezione vale per T1, T3 e T4. I task la citano, non la ripetono.

### Chi è l'autorità

- Il `meta.json` di ogni cartella di documento sotto `.fub/plugins/fub.versioning/` resta l'**autorità**. Contiene l'elenco delle versioni, la testa e il tombstone.
- `versions.json` resta il **derivato**. Si ricostruisce dai `meta.json` quando manca, quando è rotto o quando il suo schema non è quello atteso (`load_index` rende `None`, `open` ricostruisce).
- I contenuti restano **copie intere**, una per versione, col nome di oggi `snapshot_name(ts, id)`. Questo piano non cambia né il nome né il contenuto dei blob.

### Lo schema 2

Due campi nuovi in ogni versione, due in `meta.json`. Tutti si possono omettere (`#[serde(default, skip_serializing_if = "Option::is_none")]`). Nessun tipo ha `deny_unknown_fields`, e nessuno lo prende.

`VersionRef` (in `crates/fub-features/src/versioning/store.rs`), dopo `note`:

- `parent: Option<u64>`: l'istante (`ts`) della versione da cui questa viene. Assente per una radice. È un **numero** sul confine JSON, come `ts`: è un istante, non un'impronta, e il frontend ci fa aritmetica (regola del precedente `VersionRef.ts` in `docs/reference/ipc-contract.md`).
- `delta: Option<WordDelta>`, con `WordDelta { add: u32, del: u32 }` (`Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize`): quante parole ci sono in più e in meno rispetto al genitore. Assente quando non si sa (versione scritta prima, file non di testo, genitore illeggibile, testo oltre 4 MiB).

`Meta` (in `store.rs`):

- `schema: Option<u32>`: assente vuol dire 1 (i `meta.json` di oggi). Si scrive sempre `2`.
- `head: Option<u64>`: l'istante della testa.

`DocVersions` prende `head: Option<u64>` (`#[serde(default)]`), così l'indice lo porta. `Index` e `IndexToWrite` non cambiano forma; `SCHEMA_VERSION` dell'indice passa da 1 a 2.

Un `meta.json` dello schema 2:

```json
{
  "doc_id": "Ricette/Pane.md",
  "deleted_at": null,
  "schema": 2,
  "head": 1764410000000,
  "versions": [
    { "ts": 1764400000000, "hash": "1311768467294899695", "size": 812, "delta": { "add": 141, "del": 0 } },
    { "ts": 1764405000000, "hash": "9223372036854775807", "size": 840, "parent": 1764400000000, "delta": { "add": 6, "del": 2 } },
    { "ts": 1764410000000, "hash": "42", "size": 799, "parent": 1764400000000, "delta": { "add": 3, "del": 9 } },
    { "ts": 1764411000000, "hash": "77", "size": 120, "note": "Testo scartato nel conflitto", "parent": 1764410000000 }
  ]
}
```

Qui la seconda versione è la punta di un ramo lasciato da parte: la terza è ripartita dalla prima. La testa è la terza. La quarta è un testo conservato, figlio della testa.

### Come si leggono le versioni (la normalizzazione)

Una funzione sola, usata da `rebuild_from_store` e da chi legge un `meta.json`. Non scrive niente.

- **Schema 1** (o `schema` assente):
  - il genitore di una fotografia è la fotografia precedente; la prima è radice;
  - il genitore di un testo conservato è l'ultima fotografia prima di lui; senza fotografie prima, radice;
  - la testa è `latest_on_disk()`.
- **Schema 2**:
  - `parent` assente: radice;
  - `parent` con un istante uguale o più nuovo del proprio: radice (un ciclo non può nascere);
  - `parent` che non nomina nessuna versione dell'elenco (un orfano, per esempio dopo una potatura di un Fub vecchio): prende la testa se la testa è più vecchia di lui; se no la fotografia precedente; se no diventa radice. Questa regola non cambia mai la testa;
  - `head` assente o che non nomina nessuna versione: si ricalcola come `latest_on_disk()`; se non c'è, `None`.
- **Schema più grande di 2** (un Fub più nuovo): si legge come 2. I campi che non conosce si ignorano.

### Come cambia la testa

`VersionStore::snapshot` (le tre regole, in quest'ordine):

1. **Uguale alla testa** (stessa impronta e stessa misura): non succede niente. Il tombstone, se c'è, se ne va come oggi.
2. **Uguale a un'altra versione** (stessa impronta e misura, cercando dalla più recente, testi conservati compresi, e **byte verificati** leggendo il blob): la testa si sposta lì. Nessun blob nuovo, nessuna versione nuova. Rende `Ok(None)` e toglie il tombstone. È il caso di Ctrl Z fino a uno stato di prima, e del ripristino.
3. **Altrimenti**: blob nuovo, versione nuova con `parent = testa`, e la testa diventa lei.

`VersionStore::keep`: la versione conservata ha `parent = testa`. La testa non cambia (un testo conservato non è il contenuto del file).

`VersionStore::move_head(&self, id: &DocId, ts: u64, host: &mut dyn HostApi) -> Result<(), PluginError>`: sposta la testa su una versione che esiste. Passa da `Inner::apply` come ogni scrittura. Un `ts` che non esiste rende lo stesso errore di `Inner::path` (`NO_SUCH_VERSION`, `BadArgs`); un documento senza versioni `NO_VERSIONS`. Spostare la testa dov'è già non scrive niente.

Rinomina con fusione (`rename`, quando le due cartelle si uniscono e gli istanti si spostano per non scontrarsi): `parent` segue lo stesso spostamento di `ts`. La testa è quella del documento che si sposta, con lo stesso spostamento.

Svuotare la cronologia toglie anche la testa. Un documento cestinato tiene la sua testa.

### La migrazione

- **Nessuna scrittura alla lettura.** Un `meta.json` dello schema 1 resta byte per byte com'è finché il suo documento non cambia. La prima scrittura di quel documento (`apply`) lo riscrive con `schema: 2`, la testa e i genitori normalizzati.
- **L'indice.** All'avvio un `versions.json` dello schema 1 non vale più (`load_index` rende `None`): `open` ricostruisce dai `meta.json` (una passata, una volta) e scrive l'indice 2. Se l'indice vecchio aveva `registered: false`, prima si fa `register_fingerprints`, come oggi, poi la ricostruzione. Lo stesso giro copre il ritorno da un Fub più vecchio, che riscrive l'indice 1.
- **Dentro un lotto** (`in_lotto`) l'indice si scrive una volta in fondo, come oggi; `move_head` segue la stessa regola.

### Compatibilità all'indietro

- Un Fub di prima legge un `meta.json` 2: ignora `schema`, `head`, `parent` e `delta` e vede la lista piatta di oggi. Non perde versioni.
- Il suo indice 1 non coincide con il 2: lo ricostruisce, come fa per ogni schema diverso.
- Alla sua prima scrittura di quel documento riscrive il `meta.json` senza i campi nuovi. Tornati al Fub nuovo, quel documento si legge come schema 1: l'albero diventa una fila. **Nessun contenuto si perde**, solo la forma dei rami di quel documento. È nei rischi.

### La scrittura che non riesce

`Inner::apply` scrive prima il `meta.json`, poi l'indice, e solo dopo installa il piano in memoria. Questo resta. Le prove (T1):

- una scrittura del `meta.json` negata durante `move_head`, la regola 2 e la regola 3: testa ed elenco restano quelli di prima, in memoria e sul disco;
- una scrittura dell'indice negata: la memoria resta quella di prima; riaperto lo store, la ricostruzione dal `meta.json` (l'autorità) dà il valore nuovo, senza contraddizioni;
- un blob scritto e un `apply` fallito lasciano solo un blob orfano (costa spazio, non mente), come oggi.

### La strada per CAS+zstd e per le copie intere

- L'albero è fatto solo di metadati (`parent`, `head`) nel `meta.json`. I blob restano indirizzati da `(ts, id)`. Un deposito per contenuto (CAS) aggiungerà a ogni versione un campo per il suo contenuto, in modo additivo; i genitori restano istanti e non lo toccano.
- `delta` è un **conto** di parole, non una patch: non vincola come si salvano i contenuti, e niente si ricostruisce da lui.
- La regola 2 (contenuto già visto: si sposta la testa, nessun blob nuovo) è già una deduplicazione; un CAS la generalizza.
- L'impostazione «tieni le copie intere» resta possibile: oggi tutte le copie sono intere e nessuna parte del piano presuppone compressione o ricostruzione da differenze.

## Le parole

`delta` conta le **parole** con la stessa regola delle statistiche (`count_words` in `crates/fub-features/src/stats.rs`), spostata in un modulo condiviso (T2). La differenza è un multinsieme: `add` è quante volte una parola compare in più nel nuovo testo, `del` quante in meno, con sottrazione saturata. Non segue l'ordine (vedi «Differenze dal prototipo»).

## Dal prototipo

I file del simulatore sono in `PLAN-ui/`. «Uguale» vuol dire: stessi stili calcolati nelle due luci e a tutte le larghezze (telefono compreso), stesse animazioni, stessi gesti.

| Pezzo (selettore · file del simulatore) | Destinazione | Task |
|---|---|---|
| `.sheet-banner`, `.sheet-banner > .ico`, `.sheet-banner b`, `.sheet-banner small` · `history.css` | `apps/client/src/theme/scrittoio/skin/history.css` (nuovo), come `.preview-banner` | T6 |
| `.bb`, `.bb:hover`, `.bb:active`, `.bb[aria-pressed="true"]`, `.bb.primary`, `.bb.primary:hover`, `.bb.icon` · `history.css` | `skin/history.css`, come `.preview-banner-btn`, `.is-primary`, `.is-icon` | T6 |
| `.hrow`, `.hrow:hover`, `.hrow[data-view]`, `.hrow[data-head]`, `.hrow time`, `.hrow .day`, `.hrow .lbl`, `.hrow .lbl b` · `history.css` | `skin/history.css`, come `.history-row` | T6 |
| `.hrow svg.rails`, `.rails path`, `.rails path.live`, `.rails circle` (`.live`, `.head`, `.halo`, `.kept`) · `history.css` | `skin/history.css`, come `.history-rails` | T6 |
| `.hrow .delta`, `.delta .p`, `.delta .m` · `history.css` | `skin/history.css`, come `.history-delta` | T6 |
| `.hrow .hact`, `.hrow:hover .hact`, `.hrow:focus-within .hact`, `.hrow:hover .delta`, `.hrow .hact .titlebar-btn` · `history.css` | `skin/history.css`, come `.history-actions` | T6 |
| `.hrow.more` · `history.css` | `skin/history.css`, come `.history-row.is-folded` | T6 |
| `@container pane (max-width: 560px)` · `history.css` | `skin/history.css`, stesso contenitore `pane` | T6 |
| `.win-b.is-preview .fbar` · `embed.css` | `skin/history.css`, come `.pane.is-version-preview .format-bar` | T6 |
| `.win-b .blk.dif-add`, `.dif-chg`, `.dif-del`, `.dif-del .bc` · `embed.css` | `skin/history.css`, come `.version-preview-page .dif-*` e `.dif-del > .dif-gone` | T6 |
| le classi nuove | `apps/client/src/theme/scrittoio/anatomia/history.ts` (nuovo) | T6 |
| i testi (righe, banda, toast, piega) · `history.js` (`histRows`, `drawPreview`, `restoreVersion`, `commit`, `dayOf`) | `apps/client/src/i18n/catalog-it-cronologia.ts` e `catalog-en-cronologia.ts` (nuovi) | T6 |
| le icone `compare` e `restore` · simulatore (`ic('compare')`, `ic('restore')`) | `apps/client/src/ui/history-icons.ts` (nuovo), `restore` col nome `version-restore` | T6 |
| la banda e la pagina della versione: `histPreview`, `drawPreview`, `closePreview`, `diffSnap` · `history.js` | `apps/client/src/state/version-preview.ts` (nuovo) | T7 |
| l'albero: `histLayout`, `rails`, `histRows` (la piega `quiet`), i gesti delle righe, i due toast · `history.js` | `apps/client/src/ui/history-tree.ts` (nuovo) | T9 |
| il modello vivo delle versioni per il banco · `history.js` (`commit`, `restoreVersion`) | `apps/client/bench/fake-ipc-history.ts` (nuovo) | T8 |
| le misure del prototipo, gli stati, le animazioni | `apps/client/bench/conformita/mappa-cronologia.mjs` e `mappa-cronologia-anteprima.mjs` (nuovi) | T10 |
| la scena del banco visivo (albero, anteprima, confronto, stati vuoti) | `apps/client/bench/scene/shell-cronologia.mjs` (nuovo) | T10 |

I nomi interni restano quelli del prototipo: `.day`, `.lbl`, `.p`, `.m`, `time`, e le classi dei cerchi `live`, `head`, `halo`, `kept`.

`.hnote` (la nota di spiegazione sotto le righe) non si porta: nel simulatore spiega il prototipo a chi lo guarda, non è un pezzo dell'app.

## Decisioni approvate (2026-12-01, `DECISIONS.md`)

| Decisione | Scelta approvata dall'utente | Task interessati |
|---|---|---|
| D1 · Le punte dei rami e la pulizia | «Resta fino al limite di giorni» (non si diradano nelle fasce orarie/giornaliere, rispettano il tetto massimo di giorni configurato) | T3 |
| D2 · Gli stati non disegnati dal prototipo | «Con i pezzi che ci sono già» (nessuna versione, file testo non nota, binario, versione > 4 MB riusano i componenti e la banda esistenti) | T5, T7 |
| D3 · «Copia il testo» | «Resta, come bottone della banda» subito prima della chiusura | T5, T6, T7 |
| D4 · Il conto delle parole sulle versioni vecchie | «Le conta quando le mostra» al volo in memoria senza riscrivere i `meta.json` schema 1 su disco | T11 |

## T1 · Il formato: genitore, testa, migrazione

Perché: senza genitore e testa sul disco non c'è albero, e il formato va fissato prima di ogni interfaccia.
Tocca:
- `crates/fub-features/src/versioning/store.rs`
- `crates/fub-features/src/versioning/persist.rs`
- `crates/fub-features/src/versioning.rs` (solo `pub use store::WordDelta`)
- `crates/fub-features/src/versioning/view.rs` (solo la riga che sceglie «Versione attuale»: `on_disk` diventa la testa)
- `crates/fub-features/src/versioning/tests.rs` (`mod tree;`)
- `crates/fub-features/src/versioning/tests/tree.rs` (nuovo)
- `crates/fub-features/tests/ts_mirror.rs` (le righe di `VersionRef`, a posto, senza crescere: tetto 2511)
- `apps/client/src/host/contract.ts` (`VersionRef`: `parent?: number; delta?: { add: number; del: number }`)
- `apps/client/src/host/mirror.test.ts` (il caso di `VersionRef`, a posto, senza crescere: tetto 2461)
- `apps/client/src/__fixtures__/mirror-samples.json` (generato: `UPDATE_MIRROR=1 cargo test -p fub-features --test ts_mirror`)
- `docs/reference/versioning-store.md`, `docs/reference/on-disk-layout.md` (sezione Versioning)
Non toccare: `commands.rs` (il ripristino resta su `latest_on_disk` fino a T4); i blob e `snapshot_name`; la potatura (T3); `crates/fub-services/src/sync/` (la catena remota è un'altra cosa); i file `frozen`.
Dipende da: nessuno
Cosa fare:
- I campi della sezione «Lo schema 2»: `VersionRef.parent`, `VersionRef.delta` (il tipo `WordDelta`, ancora sempre `None` in questo task), `Meta.schema`, `Meta.head`, `DocVersions.head`. `SCHEMA_VERSION` a 2.
- Le tre struct letterali di `VersionRef` (`store.rs` in `snapshot` e `keep`, `persist.rs` in `rebuild_from_store`) e quella di `ts_mirror.rs` prendono i campi nuovi.
- La normalizzazione della sezione «Come si leggono le versioni», in una funzione sola chiamata da `rebuild_from_store` e dalla lettura di un `meta.json`.
- `write_metadata` scrive `schema: 2`, `head` e i genitori.
- Le regole di `snapshot`, `keep`, `move_head`, rinomina e svuotamento della sezione «Come cambia la testa». La regola 1 confronta con la testa e non più con `latest_on_disk()`.
- La migrazione dell'indice della sezione «La migrazione», dentro `open`.
- `contract.ts`: i due campi facoltativi nel mirror di `VersionRef`. `ts_mirror.rs` mostra un esempio con `parent` e `delta` presenti e uno senza (stessa riga, stesso numero di righe); rigenerare la fixture; `mirror.test.ts` lo controlla.
- `docs/reference/versioning-store.md`: schema 2, normalizzazione, regole della testa, migrazione, compatibilità, scrittura fallita, strada per CAS. `docs/reference/on-disk-layout.md`: i campi nuovi di `meta.json` e lo schema 2 di `versions.json`.
Casi limite:
(ognuno è una prova in `tests/tree.rs`)
- un `meta.json` 1 resta byte per byte com'è dopo `open` e dopo una lettura; alla prima modifica diventa 2; andata e ritorno dello schema 2 senza perdite;
- scrittura del `meta.json` negata in `move_head`, nella regola 2 e nella regola 3: testa ed elenco invariati in memoria e sul disco; scrittura dell'indice negata: memoria invariata, la riapertura legge il `meta.json`;
- indice 1 con `registered: false`: prima la registrazione delle impronte, poi la ricostruzione, poi l'indice 2;
- ritorno da un Fub vecchio: un `meta.json` 2 riscritto senza i campi nuovi si legge come 1, nessuna versione persa;
- orfani; `parent` che non esiste; `head` che non esiste; `parent` con istante uguale o più nuovo del proprio;
- falsa collisione d'impronta (stessa impronta e misura, byte diversi): la regola 2 non sposta la testa, la regola 3 crea la versione;
- un testo conservato come testa (i byte del file uguali a un testo conservato);
- A, B, A: la testa torna su A senza una versione nuova; poi C ha genitore A;
- rinomina con fusione e spostamento degli istanti: genitori e testa seguono;
- `crates/fub-features/tests/who_answers_opens_the_bytes.rs` resta verde senza modifiche.
Fatto quando: `cargo nextest run -p fub-features versioning` verde con `tests/tree.rs`, che fallisce sul codice di prima (i campi non esistono); `UPDATE_MIRROR` rigenerata e `npx vitest run src/host/mirror.test.ts` verde; le due pagine di `docs/reference/` descrivono lo schema 2.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T2 · Le parole, in un modulo condiviso

Perché: il conto delle parole di una versione deve dare lo stesso numero delle statistiche, con una regola sola.
Tocca:
- `crates/fub-features/src/words.rs` (nuovo)
- `crates/fub-features/src/lib.rs` (`#[cfg(any(feature = "stats", feature = "versioning"))] #[allow(dead_code)] mod words;`)
- `crates/fub-features/src/stats.rs` (usa `crate::words`)
- `crates/fub-features/tests/independent_modules.rs` (`words` in `SHARED`, con la sua ragione nel commento sopra)
Non toccare: il comportamento delle statistiche (gli stessi numeri di oggi); `versioning/` (lo usa T3).
Dipende da: nessuno
Cosa fare:
- Spostare in `words.rs` la regola di `count_words` (oggi privata in `stats.rs`, riga 120) come `tokens(text) -> impl Iterator<Item = &str>` e `count_words(text) -> usize` (che conta `tokens`).
- Aggiungere `word_delta(old: &str, new: &str) -> (u32, u32)`: il multinsieme delle parole dei due testi; `add` = somma delle occorrenze in più nel nuovo, `del` = somma di quelle in meno; sottrazione saturata, risultato saturato a `u32::MAX`.
- `stats.rs` chiama `crate::words::count_words` dove oggi chiama la sua.
- `independent_modules.rs`: `words` entra in `SHARED`, con la ragione: «la regola delle parole: la usano le statistiche (contare) e il versioning (il conto fra due versioni); non nomina nessuna feature».
Casi limite: testo vuoto; solo spazi; parole ripetute; accenti e apostrofi (quello che fa oggi `count_words`); un testo enorme (nessuna allocazione per carattere).
Fatto quando: prove in `words.rs`: `tokens(t).count() == count_words(t)` su un corpus di casi; `word_delta("a b b", "b c")` = `(1, 2)`; le prove di `stats.rs` e `independent_modules` verdi senza cambiare un numero.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T3 · Il conto delle parole e la pulizia con i rami

Perché: ogni riga dell'albero mostra «+12 −3»; e la pulizia delle versioni vecchie non deve buttare la punta di un ramo dopo un giorno (domanda 1).
Tocca:
- `crates/fub-features/src/versioning/store.rs`
- `crates/fub-features/src/versioning/persist.rs`
- `crates/fub-features/src/versioning/tests/retention.rs`
- `docs/reference/versioning-store.md`
Non toccare: le fasce di ritenzione e le loro impostazioni (`Retention::read`); `commands.rs`; `view.rs`.
Dipende da: T1, T2
Cosa fare:
- **Il conto alla nascita.** In `snapshot` (regola 3) e in `keep`, `delta` = `word_delta(testo del genitore, testo nuovo)`. Il testo del genitore si legge dal suo blob con lo stesso percorso di `VersionStore::read`. `delta: None` se uno dei due non è UTF-8, se il blob del genitore non si legge, o se uno dei due supera `DELTA_MAX_BYTES = 4 * 1024 * 1024`. Una radice ha come `add` tutte le sue parole e `del = 0`.
- **La pulizia** (`prune`), con la risposta consigliata alla domanda 1:
  - la testa non si pota mai (prende il posto della regola «la più recente fotografia non si pota mai», che oggi la rappresenta);
  - i testi conservati non si potano mai (come oggi);
  - le punte dei rami (versioni senza figli, testa esclusa) non si diradano: si tolgono solo oltre l'orizzonte (`policy.horizon`);
  - le versioni protette non occupano il posto di nessuna fascia.
- **I figli di una versione tolta** prendono come genitore l'antenato più vicino che resta (o diventano radici). Il loro `delta` si ricalcola dai blob, **prima** di `apply`, sul piano e non sullo stato vivo (la regola del commento di `prune`). Se un blob non si legge, `delta: None`.
- Con un'altra risposta alla domanda 1: «Si dirada come le altre» toglie solo la protezione delle punte; «Resta per sempre» le tratta come i testi conservati (nessun orizzonte).
- `docs/reference/versioning-store.md`: il conto, `DELTA_MAX_BYTES`, la pulizia con testa, punte e testi conservati.
Casi limite: un ramo la cui punta è nella stessa ora di una versione più nuova sull'altra strada (la punta resta); una catena intera potata in mezzo (i figli risalgono); la testa oltre l'orizzonte (resta); un genitore binario; un genitore il cui blob manca; un testo di 5 MiB (niente conto).
Fatto quando: nuove prove in `tests/retention.rs`: la punta di un ramo sopravvive alla fascia oraria e se ne va oltre l'orizzonte; i figli di una versione potata hanno il genitore giusto e il conto ricalcolato; il conto di una versione nuova è quello di `word_delta`. Falliscono sul codice di T1 e passano dopo.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T4 · Il ripristino atterra sulla versione giusta

Perché: dopo un ripristino la testa deve essere la versione ripristinata, e «Annulla» deve riportare alla testa di prima, non all'ultima fotografia.
Tocca:
- `crates/fub-features/src/versioning/commands.rs`
- `crates/fub-features/src/versioning/tests/recovery.rs`
- `docs/product/vault-recupero-e-versioni.md`
Non toccare: `view.rs` (la domanda di conferma della forma di riserva resta); `store.rs` (`move_head` c'è da T1).
Dipende da: T1
Cosa fare:
- In `version.restore`, dopo `write_document_bytes` riuscita: `before` = la **testa** dello store (letta dopo la scrittura: il gancio ha già fotografato la preimmagine, che con le regole di T1 è la testa), al posto di `latest_on_disk()`. Poi `move_head(doc, ts)` quando il comando ha lo store in mano (`VersioningCommands::over(store)`).
- Se `move_head` non riesce: un `Event::Trouble` con `Severity::Warning`, come la lettura che non riesce oggi. Il ripristino resta riuscito (la scrittura c'è stata).
- Senza store in mano, la regola 2 di T1 sistema la testa quando il gancio fotografa il file ripristinato. Scriverlo nel commento.
- `docs/product/vault-recupero-e-versioni.md`: ripristinare non cancella niente; quello che c'era dopo resta in un ramo; «Annulla» torna alla versione di prima.
Casi limite: ripristinare la versione che è già la testa; ripristinare un testo conservato; ripristino seguito da una modifica (la versione nuova ha come genitore la versione ripristinata, e il resto è un ramo); `move_head` che fallisce; «Annulla» dopo un ripristino su un ramo.
Fatto quando: prove in `tests/recovery.rs` con `VersioningCommands::over(store.clone())`: dopo il ripristino la testa è la versione scelta; `Undo` nomina la testa di prima; una modifica dopo crea un figlio della versione ripristinata. Falliscono prima (la testa resta sull'ultima fotografia) e passano dopo.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T5 · La forma che il pannello manda al client

Perché: il client disegna l'albero da dati, non dal testo di un `UiNode`; la forma di oggi resta come riserva per chi non ha il disegnatore.
Tocca:
- `crates/fub-features/src/versioning/view_tree.rs` (nuovo)
- `crates/fub-features/src/versioning.rs` (`mod view_tree;`, `pub use` di `HISTORY_TREE_NS`)
- `crates/fub-features/src/versioning/view.rs`
- `crates/fub-features/tests/history_tree_e2e.rs` (nuovo)
- `crates/fub-features/tests/history_view_e2e.rs` (solo le asserzioni sul tipo del nodo radice)
- `apps/client/src/__fixtures__/history-tree.json` (nuovo, generato con `UPDATE_MIRROR=1 cargo test -p fub-features --test history_tree_e2e`)
- `apps/client/src/host/contract-history.ts` (nuovo) e `apps/client/src/host/contract-history.test.ts` (nuovo)
- `docs/reference/ipc-contract.md` (le note sui nodi `Custom`)
Non toccare: `fub-abi` (nessun tipo nuovo: si usa `UiKind::Custom`); la WIT; `commands.rs`; `store.rs`.
Dipende da: T1, T3
Cosa fare:
- `HISTORY_TREE_NS = "fub:history-tree"`.
- `render_view`, quando c'è un documento attivo con versioni, rende un `UiKind::Custom { ns: HISTORY_TREE_NS, payload, fallback: vec![tree_asking(..)] }`. Il pannello senza documento e quello senza versioni restano quelli di oggi.
- Il payload, con le azioni **già pronte** come `ActionRef` (il precedente della Scrivania in `dashboard/desk.rs`: la shell non costruisce né interpreta un payload d'azione):

  ```text
  { doc, head?,
    versions: [ { ts, parent?, note?, add?, del?,
                  open: ActionRef(preview, {doc, ts}),
                  restore?: ActionRef(restore_now, {doc, ts}) } ],          // dalla più recente; restore assente per la testa
    preview?: { ts, note?, kind: "text" | "binary" | "too_large",
                text?, current?, words?, compare: bool, added?, removed?,
                close: ActionRef(close_preview, {doc}),
                toggle?: ActionRef(compare | show_text, {doc, ts}),
                restore: ActionRef(restore_now, {doc, ts}),
                copy?: ActionRef(copy, {doc, ts}) },
    undo?: { ts, action: ActionRef(undo_restore, {doc}) } }
  ```

- `preview` c'è solo quando l'anteprima aperta (`PREVIEW_STATE`) non è la testa. `text` è il testo della versione; `current` il file sul disco adesso, **solo** quando `compare` è vero; `words` il conto delle parole della versione; `added`/`removed` il `word_delta` fra la versione e adesso, solo nel confronto.
- `kind`: `binary` se non è UTF-8; `too_large` se la versione o il file adesso supera `PREVIEW_MAX_BYTES = 4 * 1024 * 1024`. In quei casi niente `text`, `current`, `toggle` né `copy`.
- `compare` è vero solo se `COMPARE_STATE` è esplicitamente vero. (La forma di riserva tiene il suo `unwrap_or(!current)`: vedi «Differenze».)
- `restore_now` è una costante nuova che esegue lo stesso corpo di `A_RESTORE_CONFIRM` (stessa funzione, niente copia): ripristina senza domanda e prepara l'«Annulla».
- `undo` c'è finché `RestoreUndo::current` vale (la nota non è cambiata dopo il ripristino).
- «Adesso» è il file sul disco, non il testo non salvato dell'editor.
- `history_tree_e2e.rs` scrive o confronta la fixture come fa `ts_mirror.rs` (`UPDATE_MIRROR`), con un albero con un ramo, un testo conservato, un'anteprima in confronto e un `undo`.
- `contract-history.ts`: il tipo `HistoryTreePayload` e `acceptsHistoryTree(payload: unknown): boolean` (il modello è `acceptsDeskTile` di `ui/desk.ts`). `contract-history.test.ts` passa la fixture alla guardia e controlla i rifiuti (`ts` non numero, `ActionRef` senza `action`).
- `ipc-contract.md`: il nodo `fub:history-tree`, il suo payload, la riserva.
Casi limite: un documento con mille versioni (il payload porta solo metadati per le righe; i testi solo per l'anteprima); un'anteprima di un `ts` che non c'è più (si chiude, nessun `preview`); un file binario; un testo di 5 MiB; un clic arrivato con il pannello di un'altra nota (`same_notes` resta la guardia).
Fatto quando: `history_tree_e2e.rs` verde e rosso sul codice di prima (il nodo radice non è `Custom`); la fixture generata; `npx vitest run src/host/contract-history.test.ts` verde; `history_view_e2e.rs` verde con la riserva.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T6 · La pelle, i testi e le icone

Perché: le classi, i colori e i testi del prototipo entrano nell'app prima di chi li usa.
Tocca:
- `apps/client/src/theme/scrittoio/skin/history.css` (nuovo)
- `apps/client/src/theme/scrittoio/anatomia/history.ts` (nuovo)
- `apps/client/src/theme/scrittoio/skin/order.ts` (`"history"` prima di `"fogli-stretti"`)
- `apps/client/src/theme/scrittoio/anatomia.ts` (importa `HISTORY`)
- `apps/client/src/theme/scrittoio/skin.css` (generato: `npm run theme:generate && npm run theme:verify`)
- `apps/client/src/i18n/catalog-it-cronologia.ts` (nuovo, `IT_CRONOLOGIA`) e `apps/client/src/i18n/catalog-en-cronologia.ts` (nuovo, `EN_CRONOLOGIA`)
- `apps/client/src/i18n/catalog.ts`, `apps/client/src/i18n/catalog-en.ts` (lo spread delle parti nuove)
- `apps/client/src/ui/history-icons.ts` (nuovo)
Non toccare: `structure/foundation.css` e i token (sono di `piano/cornice-finestra`); `skin/frame.css` (`.titlebar-btn`); `ui/icons.ts`.
Dipende da: nessuno in questo piano; i sei token e `.titlebar-btn --b` di `piano/cornice-finestra`
Cosa fare:
- Prima di tutto: controllare che `--ins`, `--ins-wash`, `--del`, `--del-wash`, `--chg-wash` e `--sel` esistano nelle due luci in `apps/client/src/theme/`. Se ne manca uno, **fermarsi** e scriverlo nel rapporto: non si aggiungono qui.
- Copiare in `skin/history.css` le regole della tabella «Dal prototipo» (T6), con i nomi nuovi:

  | Prototipo | App |
  |---|---|
  | `.sheet-banner` | `.preview-banner` |
  | `.bb` (`.primary`, `.icon`) | `.preview-banner-btn` (`.is-primary`, `.is-icon`) |
  | `.hrow` | `.history-row` |
  | `svg.rails` | `.history-rails` |
  | `.delta` | `.history-delta` |
  | `.hact` | `.history-actions` |
  | `.hrow.more` | `.history-row.is-folded` |
  | `.win-b .blk.dif-*` | `.version-preview-page .dif-*` |
  | `.dif-del .bc` | `.dif-del > .dif-gone` |
  | `var(--state)` | `var(--duration-state)` |
  | `.win-b.is-preview .fbar` | `.pane.is-version-preview .format-bar` |

  Valori, ordine e proprietà uguali al prototipo. Ogni altra differenza va in «Differenze dal prototipo» col motivo.
- `anatomia/history.ts`: un `PartAnatomy` (modello: `anatomia/link-card.ts`) con i componenti `preview-banner`, `preview-banner-btn` (stati rest, hover, pressed, focused), `history-row` (rest, hover, focused, selected), `history-rails`, `history-delta`, `history-actions`, `version-preview-page` e i loro ganci.
- I testi esatti da `PLAN-ui/history.js` in `IT_CRONOLOGIA`, con l'inglese in `EN_CRONOLOGIA`: «Versione di {when}», «, quella di adesso», «sei qui», «oggi», «ieri», «{n} versioni · {from} – {to}», «da allora +{add} −{del} parole», «niente di diverso», «{n} parole · sola lettura», «Confronta con adesso», «Ripristina», «Chiudi l'anteprima», il suggerimento «Chiudi» con Esc, «Sei tornato alla versione di {when}. Quello che c'era dopo resta nel suo ramo.», «Annulla», «Hai ripreso da una versione di prima: quello che c'era dopo resta in un suo ramo, nella Cronologia.», «Mostra». Più i due della domanda 2 e 3: «Questa versione non si può mostrare qui» e «Copia il testo».
- `ui/history-icons.ts`: `registerHistoryIcons(): Teardown`. Registra `compare` (il tracciato del simulatore) e `version-restore` (il tracciato di `restore` del simulatore) con `registerIcon`, **solo se** `icon(name) === ""`: se `piano/cornice-finestra` le porta prima, vince la sua. Il nome `version-restore` perché `restore` nell'app è già l'icona della finestra.
Dal prototipo: le righe T6 della tabella.
Casi limite: notte; larghezza del pannello sotto 560 px (la regola `@container`); moto ridotto; un'icona già registrata.
Fatto quando: `npm run theme:verify` verde con `skin.css` rigenerato; `npm run typecheck` verde; le prove dei cataloghi (`src/i18n/strings.test.ts`) verdi con le chiavi nuove nelle due lingue.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T7 · La versione nella pagina

Perché: nel prototipo una versione si guarda al posto della nota, con la banda in alto, e non in un pannello stretto.
Tocca:
- `apps/client/src/state/version-preview.ts` (nuovo) e `apps/client/src/state/version-preview.dom.test.ts` (nuovo, con `// @vitest-environment happy-dom` in testa come `ui/desk.dom.test.ts`)
- `apps/client/src/ui/compare.ts` (estrarre `alignSequences`; `diffLines` ne diventa un involucro)
- `apps/client/src/state/document-controller-ports.ts` (`versionPreviewPort()` e `dismissVersionPreview()`, sul modello di `notePeek`; la sbirciata nasconde l'anteprima)
- `apps/client/src/state/document-controller.ts` (la chiusura allo smontaggio, accanto a quella della sbirciata, riga ~337)
Non toccare: `state/note-peek.ts`; l'editor del testo e CodeMirror; la `DocumentSession` (l'anteprima non scrive nel buffer).
Dipende da: T5, T6
Cosa fare:
- `createVersionPreview(deps)` rende un oggetto con `show(payload: HistoryTreePayload["preview"], doc, onAction)`, `hide()`, `isOpen()` e `dispose()`.
- **Dove sta.** L'ospite è `view.peekHost(pane)` del riquadro col fuoco, o del primo riquadro che mostra la nota. Il bordo alto dell'anteprima è la misura `offsetTop` della `.format-bar` del riquadro, scritta in una variabile CSS sull'anteprima. Sfondo `var(--sheet)`. L'editor sotto resta montato, coperto e `inert`. Il riquadro prende la classe `is-version-preview`. Una sbirciata aperta si chiude prima.
- **La banda** `.preview-banner` (markup di `drawPreview`): l'icona `eye`, `<b>` con «Versione di {when}», `<small>` con la nota e il conto (o «{n} parole · sola lettura»), poi `.preview-banner-btn[aria-pressed]` (confronta, solo se c'è `toggle`), `.preview-banner-btn.is-primary` (Ripristina), `.preview-banner-btn.is-icon` «Copia il testo» (solo se c'è `copy`, domanda 3), `.preview-banner-btn.is-icon` (Chiudi, suggerimento «Chiudi» con Esc). Ogni bottone manda la sua `ActionRef` con `onAction`.
- **La testa della pagina**: `renderPageHeader` (da `editors/text/profiles/markdown/page/header.ts`, solo importato: il precedente è `canvasMarkdownMount`, che importa `mountMarkdown` dallo stesso pacchetto) con una `PageData` fatta a mano (icona da `linkedPageIcon`, sola lettura) e l'ospite che non fa niente copiato da `mountReadingHeader`; `padding-top: 52px` come nel prototipo.
- **Il corpo** `.version-preview-page`: `mountMarkdown(page, renderMarkdown(text, forms).html, canvasMarkdownMount(doc))` quando `isNoteDoc(doc)`; un `<pre>` per un altro testo; per `binary` e `too_large` una riga con «Questa versione non si può mostrare qui» (domanda 2).
- **Il confronto** (`compare` vero): si mostra `current` con i segni, come `diffSnap`. I blocchi sono i figli diretti della pagina più gli `li`. `alignSequences` sui testi dei blocchi: uguali senza segno; una corsa di tolti seguita da una di aggiunti si appaia in `dif-chg` (il resto `dif-del` o `dif-add`); i blocchi tolti si rimettono al loro posto, dentro `.dif-gone`. Oltre 300 blocchi cambiati, quelli vicini dello stesso tipo si uniscono. Oltre `MAX_CELLS` di `compare.ts`, niente segni.
- **Il moto** (`moto/presence.ts`): la banda entra con `enter(el, { from: { y: -6 } })`, molla morbida, solo se nessuna anteprima era aperta, `whenReduced: "none"`; la pagina entra con `y: 6`; alla chiusura l'editor ricompare con una dissolvenza di 140 ms (`DURATION.swap`) e `cubic-bezier(0.25, 0.1, 0.25, 1)`.
- **Esc** chiude, col modello della sbirciata (`composingKey`, `escArmed`). Una chiusura vera (Esc, crocetta) manda `close`; una chiusura perché il pannello si smonta no.
Dal prototipo: `histPreview`, `drawPreview`, `closePreview`, `diffSnap` di `history.js`; le regole `.preview-banner*`, `.version-preview-page .dif-*`, `.pane.is-version-preview .format-bar` di T6.
Casi limite: due riquadri sulla stessa nota; il riquadro chiuso con l'anteprima aperta; la nota rinominata; un'anteprima più alta della finestra (scorre); un testo enorme senza segni; il telefono (larghezza stretta: la regola `@container` nasconde `small` e le etichette); notte; focus che entra nella banda e torna all'editor alla chiusura.
Fatto quando: `npx vitest run src/state/version-preview.dom.test.ts` verde: la banda ha i bottoni giusti per ogni forma del payload; il confronto segna `dif-add`, `dif-chg`, `dif-del`; Esc manda `close`; lo smontaggio non lo manda; il riquadro perde `is-version-preview` e `inert`. `npm run typecheck` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T8 · Le versioni finte del banco

Perché: il banco visivo e la conformità hanno bisogno di un albero vivo, non dell'elenco scritto a mano di oggi.
Tocca:
- `apps/client/bench/fake-ipc-history.ts` (nuovo) e `apps/client/bench/fake-ipc-history.test.ts` (nuovo)
- `apps/client/bench/fake-ipc.ts` (toglie l'albero `history` di oggi e aggiunge due righe d'instradamento: il file si accorcia)
Non toccare: `src/host/fake.ts`; le altre view finte.
Dipende da: T5
Cosa fare:
- `fake-ipc-history.ts`: esporta `createFakeHistoryModel(): FakeHistoryModel` (`render(docId): CustomViewPayload`, `action(docId, actionId, params): CustomViewPayload`), un modello vivo con le stesse versioni del prototipo (`seedLive` in `history.js`: due rami, un testo conservato), che risponde con il payload `fub:history-tree` conforme alla fixture di T5 e con la sua forma di riserva.
- Le azioni tipate (`preview`, `close_preview`, `compare`, `show_text`, `restore_now`, `copy`, `undo_restore`) aggiornano testa, rami, stato anteprima e `undo` esattamente come `commit` e `restoreVersion` del prototipo.
- `fake-ipc.ts`: due righe in `renderView` e due in `viewAction`, come quelle di `DESK`.
Casi limite: un'azione su un `ts` che non c'è; due ripristini di fila; «Annulla» dopo una modifica.
Fatto quando: `npm run typecheck` verde; `fake-ipc.ts` più corto di prima; `npx vitest run bench/fake-ipc-history.test.ts` verde: il payload passa `acceptsHistoryTree`, e dopo `restore_now` su una versione di un ramo la testa è quella versione.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T11 · Il conto sulle versioni vecchie

Perché: le versioni salvate prima di T3 (schema 1) non hanno il conto parole, e per scelta D4 approvata il 2026-12-01 (`DECISIONS.md`) lo si calcola al volo in memoria alla prima apertura senza riscrivere i file su disco.
Tocca:
- `crates/fub-features/src/versioning/view_tree.rs`
- `crates/fub-features/tests/history_tree_e2e.rs`
- `apps/client/src/__fixtures__/history-tree.json` (rigenerata, se cambia)
Non toccare: `store.rs`, `persist.rs` (niente si scrive sul disco).
Dipende da: T5
Cosa fare:
- In `view_tree.rs` introdurre una cache in memoria `type DeltaCache = Mutex<HashMap<(String, u64), Option<WordDelta>>>` indicizzata per `(cartella, ts)` e la funzione pura `compute_retroactive_deltas(versions, cache, read_blob, budget_per_render: usize = 64)`:
  - A ogni disegno, per le versioni prive di `delta` (dalla più recente alla più vecchia), calcola `crate::words::word_delta(&parent_text, &version_text)` fino al budget massimo di `64` versioni per disegno (le versioni > `4 MiB` o non UTF-8/binarie vengono memorizzate come `None` così non vengono rilette).
  - Inserisce i risultati in `add`/`del` del payload `fub:history-tree` lasciando intatto `meta.json` sul disco.
Casi limite: mille versioni vecchie (al più 64 per volta, le altre ai disegni dopo); un blob che non si legge (resta senza conto, nessun errore); una versione binaria.
Fatto quando: una prova in `history_tree_e2e.rs`: un `meta.json` 1 dà righe con `add`/`del` al primo disegno, e il `meta.json` resta byte per byte com'era.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T9 · L'albero nel pannello

Perché: è il pezzo che la persona vede: le righe con i binari, la testa, i rami, la piega e i due avvisi.
Tocca:
- `apps/client/src/ui/history-tree.ts` (nuovo) e `apps/client/src/ui/history-tree.dom.test.ts` (nuovo, con `// @vitest-environment happy-dom`)
- `apps/client/src/ui/views.ts` (due o tre righe, come `registerDeskRenderer`)
- `docs/product/vault-recupero-e-versioni.md`
Non toccare: `ui/custom.ts`; `ui/desk.ts`; la forma di riserva (resta per chi non ha il disegnatore).
Dipende da: T5, T6, T7, T8
Cosa fare:
- `registerHistoryTreeRenderer()` chiama `registerCustomRenderer(HISTORY_TREE_NS, render, acceptsHistoryTree)` e `registerHistoryIcons()`. `views.ts` la chiama accanto a `registerDeskRenderer()`.
- **Le righe**: portare `histLayout`, `rails` e `histRows` di `history.js` con le misure del prototipo (`X = 7 + l·13`, `W = corsie·13 + 2`, `cy = 14`; cerchi `halo` r7, `head` r4, `kept`/`live` r3.5; la riga piegata con i tre puntini). Il markup è quello del prototipo con le classi di T6: `.history-row[role=button][tabindex=0]`, `data-head` e `aria-current` sulla testa, `data-view` su quella in anteprima, `aria-label` «Versione di {when}{, quella di adesso}{, nota}», poi `svg.history-rails`, `time`, `.day`, `.lbl`, `.history-delta` (`.p`, `.m`), `.history-actions` con un `button.titlebar-btn` che ha l'icona `version-restore` e il suggerimento «Ripristina».
- **La piega** (`quiet`): tre o più versioni di fila sulla linea viva, senza note, senza rami, sotto la testa, diventano una riga `.history-row.is-folded` «{n} versioni · {from} – {to}». Un clic la apre; lo stato aperto vive nel modulo, per nota.
- **I gesti**: clic, Invio o Spazio su una riga: se è la testa o quella in anteprima, chiude l'anteprima; se no manda `open`. Il bottone della riga manda `restore`. L'anteprima la disegna T7 (`versionPreviewPort()`), con il `preview` del payload; senza `preview`, si chiude.
- **«Annulla»**: quando nel payload compare `undo`, un avviso con `notify` («Sei tornato alla versione di {when}…» con «Annulla», che manda `undo.action`). L'avviso se ne va quando `undo` sparisce dal payload.
- **Il primo ramo**: quando compare un `ts` nuovo il cui genitore aveva già un figlio, un avviso «Hai ripreso da una versione di prima…» con «Mostra» (`revealSidePanel("inspector")` e `selectInspectorTab("history")`). Una volta per sessione, e solo mentre il disegnatore è montato. I `ts` già visti vivono nel modulo, per nota.
- Lo smontaggio del disegnatore chiude l'anteprima (senza mandare `close`) e toglie gli ascoltatori.
- `docs/product/vault-recupero-e-versioni.md`: l'albero, la piega, l'anteprima nella pagina, il confronto, «Annulla».
- Se le baseline visive cambiano: `baseline.yml` sul runner (mai a mano).
Dal prototipo: `histLayout`, `rails`, `histRows`, `commit` (l'avviso del primo ramo), `restoreVersion` (l'avviso con «Annulla») di `history.js`.
Casi limite: una nota senza rami (una corsia); dieci rami (corsie che si riusano, come `histLayout`); mille versioni con la piega aperta; un testo conservato come testa; il payload che cambia mentre il fuoco è su una riga (il fuoco resta sulla stessa versione per `ts`); un payload rifiutato da `acceptsHistoryTree` (si vede la riserva).
Fatto quando: `npx vitest run src/ui/history-tree.dom.test.ts` verde: le corsie e i binari di un albero con due rami sono quelli di `histLayout`; la piega si forma e si apre; Invio manda `open`; il bottone manda `restore`; l'avviso «Annulla» compare e sparisce col payload; quello del primo ramo compare una volta sola. `npm run typecheck` verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T10 · La scena del banco e la conformità al prototipo

Perché: «uguale al prototipo» si misura sugli stili calcolati, non a occhio.
Tocca:
- `apps/client/bench/scene/shell-cronologia.mjs` (nuovo)
- `apps/client/bench/scene.mjs` (l'import e la voce in `SCENE`)
- `apps/client/bench/conformita/mappa-cronologia.mjs` (nuovo) e `apps/client/bench/conformita/mappa-cronologia-anteprima.mjs` (nuovo)
- `apps/client/bench/conformita/cronologia.json` (nuovo, generato con `node bench/conformita/estrai.mjs cronologia`), `apps/client/bench/conformita/cronologia-anteprima.json` (nuovo, generato con `node bench/conformita/estrai.mjs cronologia-anteprima`)
- `apps/client/bench/conformita/eccezioni-cronologia.json` (nuovo), `apps/client/bench/conformita/eccezioni-cronologia-anteprima.json` (nuovo)
- `apps/client/bench/conformita/cronologia-animazioni.json` (nuovo, generato con `node bench/conformita/animazioni.mjs --estrai cronologia`), `apps/client/bench/conformita/eccezioni-cronologia-anteprima-animazioni.json` (nuovo)
- `docs/development/visual-bench.md`
Non toccare: `mappa-editor.mjs`, `mappa-disegno-completo.mjs`; `confronto.mjs`, `estrai.mjs`, `verifica.mjs`.
Dipende da: T8, T9
Cosa fare:
- **Due mappe**, perché il simulatore definisce i token due volte: su `:root` (il margine, dove stanno le righe) e su `.win` (l'editor, dove stanno banda e pagina). Le sentinelle dei colori si mettono sulla `radice` della mappa, e un `.win` che ridefinisce i token le coprirebbe.
  - `mappa-cronologia.mjs`: `PROTOTIPO = { nome: "cronologia", ramo: "piano/cronologia-albero", file: "PLAN-ui/fub-simulatore.html", radice: "#app" }`. Pezzi delle righe.
  - `mappa-cronologia-anteprima.mjs`: stesso ramo e file, `radice: "#win"`. Pezzi della banda, della pagina e del confronto.
- **I comandi**: il simulatore ha i controlli dell'editor (`[data-set="light"]`, `[data-set="width"]` con `piena`, `700`, `telefono`, `[data-set="motion"]`): si usano quelli. Se la luce non arriva al margine (fuori da `#win`), `comandi` clicca anche `[data-act="light"]` finché `document.documentElement.dataset.theme` non è quello giusto.
- **Gli stati**: giorno e notte, per piena, 700 e telefono. I pezzi delle righe solo negli stati in cui il margine si vede.
- **Le viste**: `albero` (`window.__fub.drawer("inspector", true)`, poi i clic che il simulatore usa in `openSection("cronologia")`: leggere `openSection` e `mview` nel simulatore); `anteprima` (un clic su una riga che non è la testa); `confronto` (poi `[data-hcmp]`).
- **I pezzi**: `riga`, `riga-testa`, `riga-hover` (con `gesto`), `binari`, `pallino-testa`, `delta`, `piega`; `banda`, `banda-confronta`, `banda-ripristina`, `banda-chiudi`; `dif-add`, `dif-chg`, `dif-del`, `pagina`.
- **Le animazioni**: l'entrata della banda, l'entrata della pagina, la dissolvenza alla chiusura.
- **Le eccezioni**, ognuna col motivo: la larghezza della riga (il margine dell'app non è largo come quello del simulatore finché `piano/cornice-margine` non c'è); le proprietà di `.titlebar-btn` se `piano/cornice-finestra` non l'ha ancora portato (in `DA_COPRIRE`, da togliere quando arriva).
- **La scena** `shell-cronologia`: albero, anteprima, confronto, la nota senza versioni, il file non di testo; in giorno e notte, piena e stretta, con il fuoco su una riga.
- `docs/development/visual-bench.md`: la scena e le due mappe.
- Il ramo `piano/cronologia-albero` deve restare finché i JSON non sono estratti (`estrai.mjs` legge `origin/piano/cronologia-albero`).
Dal prototipo: tutte le righe della tabella; i valori attesi li legge `estrai.mjs`.
Casi limite: il telefono (il margine è un cassetto); moto ridotto; un selettore che nel simulatore non trova un elemento visibile (la mappa è sbagliata: si corregge la mappa).
Fatto quando: `npm run bench:conformita` e `npm run bench:animazioni` verdi con le due mappe; ogni eccezione ha il motivo; `npm run bench:verify` verde con la scena nuova (le baseline dal runner con `baseline.yml`).
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## Differenze dal prototipo

Ognuna col motivo. Una differenza senza motivo scritto è un difetto.

| Differenza | Motivo |
|---|---|
| Il conto delle parole è un multinsieme su tutto il testo, con la regola delle statistiche | Il prototipo conta `\p{L}+` per blocco di un modello finto. L'app ha già una regola delle parole: due regole darebbero due numeri diversi per la stessa nota |
| La forma di riserva tiene la domanda di conferma e il confronto come vista di partenza | È la forma di oggi, per chi non ha il disegnatore (telefono, plugin). Il disegnatore nuovo ripristina subito, con «Annulla» |
| I nomi delle classi (tabella in T6) | Nell'app `.bb`, `.hrow`, `.sheet-banner` sarebbero nomi corti senza padrone e in conflitto con altri pezzi; i nomi lunghi dicono di chi sono |
| L'editor è coperto e `inert`, non nascosto | Nascondere l'editor della `DocumentSession` perderebbe scorrimento e cursore; coperto, alla chiusura torna com'era |
| La testa della pagina viene da `renderPageHeader` | È la testa vera delle note dell'app, la stessa che la persona conosce; il prototipo la disegna a mano |
| Il confronto segna blocchi dell'HTML e mette i tolti in `.dif-gone` | L'app non ha i blocchi con chiave del prototipo; il `.bc` del prototipo non esiste nella pagina resa |
| Il bordo alto dell'anteprima è misurato | Nell'app l'altezza della barra di formato cambia con la larghezza e con i plugin |
| `.hnote` non si porta | Spiega il prototipo, non è un pezzo dell'app |
| `.titlebar-btn` con `--b` viene da `piano/cornice-finestra` | È un pezzo della finestra, non della Cronologia |
| L'avviso del primo ramo solo mentre il disegnatore è montato | Il pannello è l'unico che vede nascere un ramo; senza pannello nessuno lo sa |
| «Annulla» vale finché la nota non cambia | È la regola di `RestoreUndo` di oggi: dopo un'altra modifica, «com'era prima» non è più il contrario dell'ultima cosa successa |
| L'anteprima si chiude quando il pannello si smonta | Senza pannello nessuno può chiuderla o ripristinare |
| L'icona `restore` si chiama `version-restore` | `restore` nell'app è l'icona della finestra |
| «Copia il testo» nella banda (domanda 3) | Toglierlo toglierebbe una funzione che c'è oggi |

## Le scelte prese da me, col motivo

- **Ripristino senza domanda.** La preimmagine è già una versione, e c'è «Annulla». Una domanda in più rallenta e non protegge niente.
- **Il genitore è un istante, non un indice o un'impronta.** L'istante è già l'identità di una versione (`free_ts` lo rende unico per nota) e regge potature e rinomine.
- **Un campo `schema` nel `meta.json`.** Distingue «genitore assente perché radice» da «genitore assente perché scritto prima», senza indovinare.
- **Una ricostruzione dell'indice dopo l'aggiornamento.** È il meccanismo che c'è già per uno schema diverso; nessun codice di migrazione in più.
- **Lo stato dell'anteprima resta in `view_state`.** C'è già, sopravvive ai ridisegni, e la forma di riserva lo usa.
- **«Adesso» è il file sul disco.** Il testo non salvato dell'editor non è una versione; confrontarlo darebbe numeri che cambiano a ogni battuta.
- **La regola 2 comprende i testi conservati.** Ripristinare un testo conservato deve atterrare su di lui, non creare un doppione.
- **Le parole seguono la regola delle statistiche.** Un numero solo per la stessa nota.
- **Il client decide se è una nota** (`isNoteDoc`). È la regola che usa la sbirciata; il provider non sa come la shell rende una nota.
- **Le azioni pronte nel payload.** È il contratto di `ActionRef` (il payload è del provider) e il precedente della Scrivania.
- **Le icone registrate solo se mancano.** `piano/cornice-finestra` porta le icone di base; se arriva prima, vince lei.

## Dipendenze da altri piani

- `piano/cornice-finestra`: i sei token (`--ins`, `--ins-wash`, `--del`, `--del-wash`, `--chg-wash`, `--sel`), `.titlebar-btn` con `--b`, il pane header e la barra di formato (l'anteprima la misura), l'aspetto dei toast, le icone, la molla. T6 si ferma senza i token.
- `piano/cornice-margine`: il riquadro Cronologia e i suoi stati vuoti. Fino ad allora, la view `history` della barra di destra.
- `piano/impostazioni`: l'interfaccia delle impostazioni di ritenzione (le regole restano quelle di oggi).

## Rischi

- **Rami piccoli da Ctrl Z.** Annullare fino a uno stato di prima e scrivere crea un ramo. La regola 2 evita i doppioni, ma un annullamento parziale lascia rami corti. La piega e la pulizia li contengono.
- **Migliaia di righe con la piega aperta.** Il disegno è a righe semplici, ma una nota con migliaia di versioni non piegate può pesare. Da misurare in T9.
- **Il ritorno a un Fub vecchio** appiattisce l'albero di un documento alla sua prima riscrittura. Nessun contenuto si perde.
- **Il payload del confronto** può arrivare a circa 8 MiB (due testi da 4 MiB) e si rimanda a ogni ridisegno.
- **Una passata sui `meta.json`** dopo l'aggiornamento, una volta: su un vault con molte note può durare qualche secondo all'avvio.
- **Letture dei blob durante la pulizia** per ricalcolare il conto dei figli.
- **Le baseline visive** cambiano con T9 e T10: solo dal runner.
- **Conflitti di unione** su `skin/order.ts`, `anatomia.ts` e `i18n/catalog*.ts` con gli altri piani della cornice.
- **`fake-ipc.ts` è vicino al tetto** (1468 righe): T8 lo accorcia.
- **Fra T1 e T4** «Annulla» punta ancora a `latest_on_disk`: dopo un ripristino su un ramo può tornare alla fotografia sbagliata. T4 è nella stessa ondata di T3, subito dopo.
- **Il ramo del piano deve restare** finché T10 non ha estratto i JSON della conformità.
