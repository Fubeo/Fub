# Server MCP

> **Ambito:** il server MCP di `fub-cli` (`fub-cli mcp`): trasporto, strumenti,
> risorse, lavagne, radici dell'automazione e regole di scrittura.
> **Fonti autorevoli:** `crates/fub-cli/src/mcp.rs`,
> `crates/fub-cli/src/mcp/tools.rs`, `crates/fub-cli/src/mcp/access.rs`,
> `crates/fub-cli/src/componenti.rs`, `crates/fub-cli/src/port.rs`, i comandi
> `canvas.*` di `crates/fub-features/src/lavagna.rs` e le prove in
> `crates/fub-cli/tests/mcp.rs`.

Un agente usa Fub come usa le app Craft: cerca, legge, collega, scrive e
invoca comandi, senza mai sovrascrivere il lavoro di qualcun altro. Il server
è un altro modo di arrivare alle chiamate che la CLI fa già: apre il vault con
la stessa `Connection` e, se l'app desktop tiene il vault, passa da lei col
canale di controllo (vedi [Permessi e sicurezza](permissions-and-security.md)).
Il perché delle scelte sta nell'ADR
[0232](../decisions/0232-il-server-mcp-di-fub.md).

```json
{
  "mcpServers": {
    "fub": {
      "command": "fub-cli",
      "args": ["mcp", "--vault", "/home/tu/Studio",
               "--automation-read-root", "/home/tu/Studio",
               "--automation-write-root", "/home/tu/Studio/Agente"]
    }
  }
}
```

## Trasporto

- stdio, JSON-RPC 2.0, un messaggio per riga; niente lotti;
- versioni del protocollo: `2025-11-25`, `2025-06-18`, `2025-03-26` e
  `2024-11-05`. Il server risponde con quella del client se la parla,
  altrimenti con la più nuova;
- capacità: `tools` e `resources`. Le notifiche del client non hanno
  risposta;
- il server risponde in ordine, una richiesta alla volta, e finisce quando
  stdin si chiude. Tiene il vault aperto finché vive, col watcher acceso.

| Errore | Codice |
|---|---|
| riga che non è JSON | `-32700` |
| richiesta che non è un oggetto, o senza `method` | `-32600` |
| metodo sconosciuto | `-32601` |
| strumento sconosciuto, `arguments` che non è un oggetto, risorsa non valida | `-32602` |
| errore dell'host leggendo una risorsa | `-32603` |

L'errore di uno strumento non è un errore JSON-RPC: torna come risultato con
`isError: true` e un testo `specie: messaggio`, dove la specie è quella della
CLI (`bad_args`, `not_found`, `denied`, `conflict`, `unavailable`, `local`).

## Strumenti

| Strumento | Che cosa fa | Chiamata dell'host | Scrive |
|---|---|---|---|
| `fub_search` | ricerca nel testo, con la sintassi della barra; `tag` e `folder` in AND | `query_index(Documents)` | no |
| `fub_query` | una chiave fra `backlinks`, `neighbors`, `tag` (le note col tag), `tags` (l'elenco) e `resolve` | `Backlinks`, `Neighbors`, `Documents`, `Tags`, `Resolve` | no |
| `fub_read` | testo e revisione | `read_document` | no |
| `fub_read_model` | il modello strutturato | `read_model` | no |
| `fub_preview` | l'anteprima di un file Craft: l'immagine, se il file ne porta una, e i suoi dati; su una lavagna (`.canvas`), il suo disegno | `invoke_user_command(craft.preview)`, o `canvas.preview` per un `.canvas` | no |
| `fub_write` | riscrive da una revisione | `write_document(DescendsFrom)` | sì |
| `fub_create` | nota nuova, con un testo o da un modello | `note.create`, `note.from_template` | sì |
| `fub_canvas_guide` | la guida della lavagna: il testo, le operazioni con i loro campi, lo schema e gli esempi; `topic` per una sola operazione | `canvas.guide` | no |
| `fub_canvas_read` | la lavagna con la sua revisione, come testo, come lista di operazioni o come modello | `canvas.read` | no |
| `fub_canvas_create` | lavagna nuova e vuota; `name` e `folder` facoltativi | `canvas.create` | sì |
| `fub_canvas_apply` | operazioni su una lavagna da una revisione: controllate prima di tutto, in prova se non si chiede `apply`, con `preview` la lavagna di dopo | `canvas.check`, poi `canvas.apply` | con `apply` |
| `fub_commands` | i comandi, con argomenti e se scrivono | `commands` | no |
| `fub_invoke` | esegue un comando, in prova se non si chiede `apply` | `invoke_user_command` | con `apply` |
| `fub_external_editors` | le app Craft che aprono un file, se sono installate e se sono aperte | `external_editors` | no |
| `fub_open_with` | passa un file a un'app Craft, in prova se non si chiede `apply` | `open_with` | con `apply`, è l'app che può scrivere |
| `fub_components` | i componenti: acceso o spento, perché (`core`, `chosen`, `required`, `pending`, `off`), nome e chi lo richiede | `query_index(Settings)` | no |
| `fub_components_why` | perché `id` è acceso, o che è spento | `query_index(Settings)` | no |
| `fub_components_enable` | accende `id` e ciò senza cui non funziona, in prova se non si chiede `apply` | `set_plugin_enabled` | con `apply` |
| `fub_components_disable` | spegne `id`; `also_dependents` spegne anche chi lo richiede, `orphans` (`"remove"` o `"keep"`) decide di ciò che non serve più; in prova se non si chiede `apply` | `set_plugin_enabled` | con `apply` |

Ogni risultato riuscito porta i dati due volte: in `structuredContent` e,
come testo JSON, nel primo elemento di `content`. Gli elenchi sono a pagine:
`limit` da 1 a 200, 50 per difetto, e `offset`; la risposta dice `total`.
Un rifiuto che ha qualcosa da spiegare (un controllo di `fub_canvas_apply`) è
`isError: true`: i dati stanno in `structuredContent`, e il testo è una frase.

`external_editors`, `open_with` e la lettura dei file passano dall'app
desktop se tiene il vault, come le altre chiamate, e dall'host locale
altrimenti.

## I file Craft

- `fub_preview { doc, size? }`: `size` è `"small"` (di partenza) o `"large"`.
  Su un file `.canvas` non chiama `craft.preview` ma `canvas.preview`: vedi
  [Le lavagne](#le-lavagne).
  Il risultato ha `doc`, `revision`, `size`, `origin` (`"file"` se
  l'immagine viene dal file, `"cli"` se viene da una copia già fatta prima
  con la riga di comando di un'app, `"none"` senza immagine), `missing`
  (perché non c'è: `"absent"`, `"over_limit"`, `"unreadable"`, `"failed"`),
  `limit_bytes`, `info` (app, formato, peso, dati della foto) e `image`
  (tipo, misure e orientamento, senza i byte). I byte, quando ci sono,
  vanno in un secondo elemento di `content`,
  `{"type":"image","data":…,"mimeType":…}`, con `image/png` o
  `image/jpeg`. Un'anteprima incorporata passa fino a 8 MiB; oltre, il file
  resta senza immagine. Con il componente `fub.craft` spento la risposta è
  `unavailable`: il comando `craft.preview` non c'è.
- `fub_external_editors { doc }`: le app della tabella di Fub che aprono il
  file, nel loro ordine, con `installed` e `running`. `running` dice soltanto
  le app che questo processo ha avviato: senza l'app desktop aperta, la CLI
  ne trova sempre `false`. Con `fub.craft` spento l'elenco è vuoto.
- `fub_open_with { doc, editor, page?, apply? }`: senza `apply` risponde
  `dry_run: true` con l'app (`editor`, `name`), `installed`, `running` e
  `how`, cioè come la riceverebbe: `"forwarded"` alla finestra già aperta di
  un'app a istanza unica, `"new_process"` in una finestra nuova, `null` se
  non è installata. Non avvia niente. Con `"apply": true` apre davvero e
  risponde `dry_run: false` con `editor` e `how`. Un'app che Fub non conosce
  o che non apre quel file è `bad_args`; un'app non installata o un file che
  non c'è sono `not_found`; con `fub.craft` spento è `unavailable`. `page`
  (un intero da 1) serve a PdfCraft.

Le radici valgono come per le note: tutti e tre gli strumenti vogliono `doc`
sotto le radici di lettura, e `fub_open_with` con `apply` lo vuole sotto
quelle di scrittura, perché l'app che lo riceve può cambiarlo. La prova non
chiede la radice di scrittura.

**Nessuno strumento avvia un'app per fare un'anteprima.** `fub_preview`
chiama `craft.preview` soltanto con `doc` e `size`, e `craft.preview` legge e
basta: guarda l'immagine nel file e la copia già fatta, e non mette in coda
niente, neanche se `fub_invoke` gli passa `"render": true`, con o senza
`apply`. Far partire la riga di comando di un'app (`craft_render`) e
cambiarne il consenso (`craft.cli-previews`) restano gesti di chi usa Fub:
nessuno strumento MCP li espone, perché un'app avviata da un agente
eseguirebbe un programma fuori dal vault su un file che l'agente sceglie.
`fub_open_with` è l'unico strumento che avvia un'app, e solo con `apply`,
dentro le radici di scrittura.

## Le lavagne

Una lavagna si legge, si guida, si controlla e si scrive, in quest'ordine.
Tutti i comandi passano da `invoke_user_command`: il server non conosce il
formato, e `canvas.*` sono del componente `fub.lavagna`.

- `fub_canvas_guide { topic? }` dà la guida di `canvas.guide`: `text` (la
  stessa della risorsa `fub-guida://lavagna`), `ops` (ogni operazione con
  i suoi campi), `schema` della lista e `examples`. Con `topic` sola
  l'operazione di quel nome; un nome che non c'è è `bad_args`, con i nomi vicini.
- `fub_canvas_read { doc, form?, ids?, max_chars? }` dà la lavagna come
  `canvas.read`. `form` è `outline` (di serie: una riga per scheda, col suo
  numero), `code` (la lista di operazioni che la ricrea) o `json` (il
  modello com'è nel file, `fub:ink` compreso, e `ink_read`, i tratti
  decodificati, solo da leggere). `ids` limita la lettura alle schede date,
  come lista o come testo JSON; `max_chars` taglia l'outline, o i punti di
  `ink_read` con `json` (non vale con `code`). Il risultato ha `doc`,
  `revision` (la base di `fub_canvas_apply`), `form`, `counts`, `bounds` e
  `text`, oppure `model` e `ink_read`.
  Vuole la lavagna fra le radici di lettura.
- `fub_canvas_apply` controlla la lista con `canvas.check` prima di tutto,
  anche in prova. Con un problema non chiama `canvas.apply` e il file non
  cambia: il risultato è `isError: true`, con `structuredContent`
  `{doc, written: false, ok: false, problems, warnings, summary}`, e il testo
  comincia col numero dei problemi e dice il primo (dove sta, il suo codice e
  la sua frase). Il payload li porta tutti. Una revisione superata da sola è il
  `conflict` di `canvas.apply`, con lo stesso codice e lo stesso testo di
  sempre.
- Con `"preview": true` la risposta porta `preview: {image, info}`: la lavagna
  di dopo, disegnata da `canvas.preview` con la stessa lista e la stessa base
  prima della scrittura. `info.outline` dà il numero di ogni scheda, come
  `canvas.read`. Un PNG va come contenuto di MCP (`type: "image"`, con
  `image/png`), senza i byte nel testo. Un SVG, che esce senza `draw`, resta nel
  testo.
- `fub_preview` su un file il cui nome finisce in `.canvas` (in minuscole;
  un `.CANVAS` va all'anteprima di Craft) disegna la lavagna con
  `canvas.preview`: `size` `"small"` la fa di 512 pixel sul lato lungo,
  `"large"` di 1024. Il risultato ha `doc`, `revision`, `size`,
  `origin: "canvas"`, `missing` e `limit_bytes` a `null`, `image` e `info`
  (`outline`, `outline_omitted`).
- Con il componente `fub.lavagna` spento questi strumenti rispondono
  `unavailable`, perché il comando non c'è, e la guida non è fra le risorse.

## Il PDF di una nota

`fub_invoke` con `pdf.export_note` (`{ "note": "…", "profile"?, "target"?,
"replace"? }`) esporta una nota in PDF col suo profilo, come lo spazio
«Esporta in PDF» ([il comando](pdf-export-format.md#lesportazione-come-comando)).
Il server non impagina: la richiesta passa all'app per il canale di
controllo, e l'app impagina e scrive.

- Con l'app aperta sul vault il risultato è `fub.pdf.export_requested`: la
  richiesta è partita, il PDF arriva quando il lavoro dell'app finisce.
- Senza l'app (il server tiene il vault da solo) è `unavailable`, con un
  testo che chiede di aprire il vault nell'app; anche in prova.
- `pdf.profiles` con `note` dice i profili e quello che vale per la nota.
- `export.run` coi vecchi id `importers.pdf.single` o `importers.pdf` su una
  nota sola è lo stesso `pdf.export_note`; più note sono `bad_args`.

## Risorse

Le note del vault sono risorse con l'URI di apertura di Fub,
`fub://open?note=<path>`, a pagine da 100 (`cursor` è l'offset). `resources/read`
legge l'URI con lo stesso parser di `fub://`: traversal e chiavi ignote sono
rifiutati.

Con il componente `fub.lavagna` acceso, la prima pagina (quella di offset 0,
senza `cursor`) comincia con tre risorse della guida:

| URI | Tipo | Che cosa è |
|---|---|---|
| `fub-guida://lavagna` | `text/markdown` | la guida di `fub_canvas_guide` |
| `fub-guida://lavagna/schema` | `application/json` | lo schema della lista di operazioni |
| `fub-guida://lavagna/esempi` | `application/json` | gli esempi |

Il `cursor` resta l'offset delle note: le pagine dopo la prima non le
ripetono. `resources/read` riconosce questi tre URI esatti; ogni altro
`fub-guida://…` è `invalid_params`, e con il componente spento le tre risorse
non ci sono.

## Radici dell'automazione

Gli stessi flag delle app Craft, ripetibili:

- `--automation-write-root DIR`: si scrive soltanto sotto queste cartelle.
  Senza, il server è in sola lettura e ogni strumento che scrive risponde
  `denied`;
- `--automation-read-root DIR`: si legge soltanto sotto queste cartelle e
  sotto quelle di scrittura. Senza, si legge tutto il vault.

Una radice che contiene il vault lo copre intero; una fuori dal vault non
copre niente; una che non esiste ferma l'avvio. Le note fuori dalle radici di
lettura non compaiono nella ricerca, fra i backlink, fra i vicini, fra le
risorse, né come bersaglio di un link risolto: `resolve` di `fub_query` cerca
soltanto fra i documenti che si leggono, e un omonimo fuori non rende ambiguo
un nome. La guida della lavagna non è una nota: si legge con qualunque radice.

Un percorso sta sotto una radice com'è scritto e anche nel posto a cui i
collegamenti simbolici portano davvero: uno verso una cartella fuori dalle
radici, o che non porta a niente, è rifiutato; uno verso un posto sotto le
radici vale come il posto.

Con la lettura limitata le voci di `fub_search` non hanno `score`, che si
calcola su tutto il vault. Resta un limite: anche l'ordine dei risultati viene
da quel punteggio.

Ogni documento che uno strumento legge sta sotto le radici di lettura, anche
quando non è quello nominato, e lo si giudica prima che il comando parta:

- il modello di `fub_create` (`template`);
- le immagini e i PDF che le operazioni di `fub_canvas_apply` misurano (una
  scheda di file nuova senza `content_size`, `resize` con `fit`, `excerpt`,
  `spread_pages`, un tratto sulla pagina di un PDF). Con `content_size` una
  scheda può mostrare anche un file che non si legge: la lavagna lo nomina,
  nessuno lo apre;
- la lavagna o il file cercati per nome (`Agente/piano` per
  `Agente/piano.canvas`): si trovano soltanto fra i documenti che si leggono.

Il rifiuto (`denied`) è lo stesso che il documento ci sia o no, e una nota
nuova fuori dalle radici è rifiutata senza dire se il suo nome è già preso.

`fub_invoke` giudica un comando dal suo piano, che nomina ogni documento che
il comando tocca: anche le sorgenti che `note.merge` mette nel cestino e le
note di cui uno spostamento riscrive i link. `mount.add`, `vault.export`,
`vault.snapshot.create` e `vault.snapshot.apply` lavorano su cartelle altrove
sul disco: si chiamano soltanto con tutto il vault fra le radici di scrittura,
anche in prova, perché già la prova direbbe che cosa c'è in quel percorso.

Una connessione lavora soltanto nel suo vault, anche quando l'app ne tiene
aperti altri. `uri.apply` e `capture.apply` possono nominarne uno (il `vault`
dell'URI, il `target.vault` del payload): il proprio, per radice o per nome,
va bene; un altro, o uno che non si riconosce, è `denied` in prova e con
`apply`, anche con tutto il vault fra le radici di scrittura.

Ciò che è della macchina e non del vault resta all'app: `uri.pending` (i
collegamenti `fub://` in attesa, di tutti i vault) e `connector.token` (il
token di un connettore) sono sempre `denied`, in prova e con `apply`, e
`fub_commands` non li elenca. `connector.tokens` dice soltanto quali
connettori ne hanno uno, e si può chiamare.

## Regole di scrittura

- `fub_write` vuole la `base`, cioè la revisione letta con `fub_read`. Non
  c'è una scrittura senza base: una revisione superata torna come
  `conflict`, e l'agente rilegge e riprova. Nessun byte si perde.
- `fub_create` non sovrascrive: un nome già preso è un `conflict`. Il nome
  (estensione e cartella comprese) lo sceglie `note.create`; con un testo la
  nota nasce già scritta, in un passo solo, così anche una lavagna `.canvas`
  nasce valida. Da un modello il nome della nota è anche il suo titolo:
  si dà `name` o `title`; tutti e due, o `title` senza `template`, sono
  `bad_args`.
- `fub_canvas_create` fa nascere una lavagna vuota con `canvas.create`, come
  `fub_create` una nota: la prova nomina la lavagna (il primo nome libero
  senza `name`, `.canvas` aggiunto, `folder` per un nome semplice), le radici
  di scrittura la giudicano, e un nome preso è un `conflict`. Risponde
  `{doc, revision}`.
- `fub_canvas_apply` porta in una lavagna una lista di operazioni
  (`add_card`, `connect`, `move`, `resize`, `set`, `remove`, `reorder`,
  `color`, `align`, `distribute`, `duplicate`, `reverse`, `group`, `layout`,
  `insert`, `convert`, `spread_pages`, `excerpt`, `from_mermaid`, `from_outline`, `add_strokes`,
  `erase_strokes`, `draw`, `move_strokes`, `restyle_strokes`, `erase_along`; i campi
  sono in `fub_canvas_guide`, la forma in
  [Operazioni sulla lavagna](canvas-operations.md), e ciò che si legge di
  Mermaid e delle scalette in [Da Mermaid e da una scaletta](canvas-import.md))
  come una modifica sola,
  con `canvas.apply`. `ops` è la lista o il suo testo JSON; `base` è
  obbligatoria come per `fub_write`, e una revisione superata è un
  `conflict`. Vuole la lavagna fra le radici di lettura e di scrittura, non
  tutto il vault come `fub_invoke`. Il controllo viene prima di tutto: con un
  problema il file non si tocca, né in prova né con `apply` (vedi
  [Le lavagne](#le-lavagne)). Senza `"apply": true` risponde col piano
  (`dry_run: true`, `check`, `outcome`) e non scrive; con `apply` risponde
  `{doc, dry_run: false, created, revision, warnings}`, con `doc` per intero
  anche se la lavagna è stata cercata per nome: gli id delle schede e
  degli archi aggiunti, dati o nuovi, la revisione dopo, e gli avvisi del
  controllo (per primi le note di ciò che la lavagna non ha tenuto). Un JSON che non si legge e un documento che non è una lavagna
  sono `bad_args`.
- `fub_invoke` senza `"apply": true` restituisce il piano e non scrive.
  Con `apply`, un comando che scrive si esegue soltanto se tutte le note del
  suo piano stanno sotto le radici di scrittura; un comando che non dice
  quali note tocca si esegue soltanto se si scrive in tutto il vault.
  Con radici di lettura più strette del vault, `fub_invoke` è rifiutato,
  perché un comando raggiunge il vault intero.
- I componenti seguono le regole di `fub-cli componenti`: lo stato è
  `plugins.disabled` per i bundle più le chiavi `components.*` del vault (le
  righe senza bundle spente, come la lavagna e il PDF; i componenti tenuti;
  quelli in attesa, `pending`), chi è acceso lo decide la mappa dei
  componenti, e lo scrive l'host. Senza `"apply": true` accendere e spegnere
  restituiscono l'effetto (`also_enabled`, `also_disabled`, `orphans`,
  `writes`) e non cambiano niente. Con `apply` vogliono tutto il vault
  fra le radici di scrittura, come un comando che non dice quali note tocca:
  un componente cambia il comportamento del vault intero. Con una radice più
  stretta la risposta è `denied`.
  Il nucleo (`fub.core`, `fub.maintenance`, `fub.markdown`) non si spegne
  (`denied`); un componente che altri richiedono è un `conflict` che li
  nomina; un id che la mappa non ha è `not_found`.
- Le cancellazioni passano dai comandi (`note.trash`) e vanno nel cestino,
  come dall'interfaccia.
- I messaggi d'errore passano dalla stessa redazione della CLI, e il server
  non scrive log.

