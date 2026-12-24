# Il formato della lavagna

> **Ambito:** il nucleo della lavagna, `fub-canvas-core`: il modello di una
> `.canvas` (JSON Canvas 1.0) e le regole con cui Fub la legge e la scrive.
> **Fonti autorevoli:** `crates/fub-canvas-core/src/`,
> `crates/fub-format-canvas/schema/canvas-v1.schema.json` e
> `crates/fub-abi/tests/dependency_invariant.rs`.

Una lavagna è un file `.canvas` nel formato [JSON Canvas
1.0](https://jsoncanvas.org/spec/1.0/), lo stesso di Obsidian: schede (`nodes`)
in ordine di profondità crescente, archi (`edges`) fra le schede, e qualunque
altro campo, che Fub conserva così com'è.

## Il nucleo

`fub-canvas-core` è il posto dove sta ciò che ogni parte di Fub fa con una
lavagna, scritto una volta sola:

- `model`: i tipi del modello (`Canvas`, `CanvasNode`, `CanvasEdge`, i colori,
  i lati e gli estremi degli archi), i limiti (`MAX_SOURCE_BYTES`,
  `MAX_NODES`, `MAX_EDGES`, …), l'errore `CanvasError` e `Canvas::validate`.
  Ogni livello (la radice, ogni scheda, ogni arco) tiene in `extra` i campi
  che il modello non conosce, `fub:ink` compreso: la sua forma è in
  [L'inchiostro della lavagna](canvas-ink.md).
- `read`: `parse(source)`, dal testo del file al modello validato.
- `ink`: i livelli d'inchiostro `fub:ink` delle schede e della radice.
  `read_layers(&canvas)` li dà tutti, nell'ordine di `nodes` e poi la radice,
  e `layer(&canvas, &LayerRef)` uno solo (`LayerRef` è `"board"` oppure
  `{"node": id}`). Un livello è valido (`InkLayer`, coi suoi `InkStroke`) o
  estraneo (`ForeignLayer`, il perché); un tratto si disegna (`DrawnStroke`,
  già decodificato) o si conserva con la ragione (`SkipReason`). La stringa
  `ink` e il pennello si controllano con `fub-ink-codec` e i suoi limiti. Il
  livello resta nei campi sconosciuti di chi lo tiene, e `InkLayer::to_value`
  lo riscrive uguale per valore. Le regole sono in [L'inchiostro della
  lavagna](canvas-ink.md); i vettori li legge `tests/ink_vectors.rs`.
- `parts`: gli estratti `fub:parts` delle schede di file.
  `read_parts(&canvas)` li dà nell'ordine di `nodes`, `node_parts(&node)`
  uno solo, `write_parts(file, &parts)` il `subpath` e il campo da
  scrivere. Il campo resta nei campi sconosciuti della scheda; le regole
  sono in [Gli estratti della lavagna](canvas-parts.md), i vettori li legge
  `tests/parts_vectors.rs`.
- `text`: la misura e l'allineamento `fub:text` delle schede di testo.
  `read_text(&canvas)` li dà nell'ordine di `nodes`, `node_text(&node)` uno
  solo, `text_style(&node)` come si mostra la scheda e
  `write_text(&node, style)` il campo da scrivere. Le regole sono [qui
  sotto](#la-misura-e-lallineamento-del-testo), i vettori li legge
  `tests/text_vectors.rs`.
- `js`, `source`, `patch`, `ops`: la scrittura come la fa JavaScript, il
  ritocco del sorgente, le toppe con la loro inversa e le operazioni
  d'intento.
- `commit`: la lavagna aperta, `Core` (il sorgente e il suo modello), e
  `Core::commit(toppe)`, tutte o nessuna. Dà il sorgente nuovo, le toppe
  inverse per l'annulla e il tratto minimo cambiato (`Edit`: `start` ed `end`
  in byte UTF-8 del sorgente di prima, mai a metà di un carattere). Un
  rifiuto (`CommitError`) lascia `Core` com'era; i casi sono in
  `crates/fub-canvas-core/tests/commit.rs`.
- `layout`: le misure e i posti di una scheda nuova (`card_kind`,
  `born_size`, `auto_place`, `place_near`, `group_rect`), uguali alla GUI;
  le regole in [la lavagna come codice](canvas-code.md).
- `describe`: la lavagna letta come schema (`outline`), come operazioni che
  la ricreano (`code`) e come modello (`json`), nella stessa pagina.

Il nucleo è **puro**. Dipende soltanto da `serde`, `serde_json`, `thiserror`
e dal codec dei tratti `fub-ink-codec` (che porta con sé il nucleo
dell'inchiostro `fub-ink`, puro come lui); non vede il contratto (`fub-abi`), il Markdown, il kernel né un toolkit, non fa
I/O e compila per `wasm32-unknown-unknown`, perché la WebView lo carica come
modulo WebAssembly. Non va mai in panico su un input: ogni errore è un
`CanvasError`.

`serde_json` vi entra con la feature `float_roundtrip`, così un decimale si
rilegge esatto e non a meno dell'ultima cifra. Le feature di Cargo si
uniscono: dovunque ci sia il nucleo, ogni `serde_json` del grafo legge i
decimali così.

### Chi lo usa

L'elenco è chiuso, e `the_canvas_core_stands_alone` in
`crates/fub-abi/tests/dependency_invariant.rs` lo verifica insieme alle
dipendenze dirette. Nella chiusura del nucleo i soli membri del workspace
ammessi sono `fub-ink-codec` e `fub-ink`, per l'inchiostro delle schede
(un'eccezione nominata, `CANVAS_CORE_ALLOWED_MEMBERS`); il nucleo è a sua
volta fra i clienti ammessi del codec (`the_ink_codec_stands_alone`).

| Cliente | Che cosa ne fa |
|---|---|
| `fub-format-canvas` | il provider del formato: riespone il modello e `parse_canvas` con la stessa API, e ci costruisce sopra `DocumentModel`, l'HTML statico e la riscrittura dei link. L'id del formato (`FORMAT_ID`) e la versione dello schema (`SCHEMA_VERSION`) restano suoi. |
| `fub-features` | ammesso per i comandi della lavagna (bundle `fub.lavagna`, feature `lavagna`), che arrivano con N3. |
| `fub-canvas-wasm` | ammesso per la facciata WebAssembly che la WebView caricherà, che arriva con N3. |

Il solo cliente presente è `fub-format-canvas`. Aggiungere un cliente all'elenco è
una decisione: si scrive qui e poi nel test.

### Come si prova

- `cargo test -p fub-canvas-core` e `cargo test -p fub-format-canvas`;
- `cargo test -p fub-abi --test dependency_invariant`;
- `cargo check -p fub-canvas-core --target wasm32-unknown-unknown --locked`,
  nel giro completo di `scripts/check.sh` (saltato se il bersaglio non è
  installato).

## Lettura

`parse` rifiuta un sorgente oltre `MAX_SOURCE_BYTES`, salta un BOM iniziale
senza toglierlo dal file e passa il modello a `Canvas::validate`. La tela
legge con lo stesso codice, compilato in WebAssembly (vedi «Parità»); ogni
regola ha i suoi casi in `crates/fub-canvas-core/tests/read_rules.rs` e nei
vettori della lettura. Nel dubbio si apre e si conserva.

- **R1 · Vuoto.** Un BOM facoltativo, poi solo spazi JSON (spazio, `\t`,
  `\n`, `\r`): una lavagna vuota (`read::is_blank`). `"\u{feff}"` da solo è
  vuoto; `"\u{85}"` da solo no, ed è un errore di lettura.
- **R2 · Numeri dei campi noti.** `x`, `y`, `width` e `height` sono interi
  entro ±(2^53−1) (`model::MAX_SAFE_INTEGER`), comunque scritti: `"x": 1e2`
  vale 100, `"x": 1.0` vale 1, `"x": -0` vale 0. `"x": 1.5` e
  `"x": 9007199254740992` sono errori che nominano il campo. `width` e
  `height` almeno 1.
- **R3 · Chiavi doppie.** Una chiave nota doppia sulla radice, in una scheda o
  in un arco è un errore: `{"nodes":[],"nodes":[]}`. Una chiave sconosciuta
  doppia tiene l'ultimo valore nella posizione della prima, come
  `JSON.parse`: `"k":1,"z":2,"k":3` dà `k` = 3, poi `z`. Una lavagna così
  si apre ma non si riscrive (lo scanner di «Scrittura» la rifiuta, perché
  riscriverla perderebbe uno dei due valori): a ogni `setDoc` e a ogni
  `syncDoc` con un testo nuovo la tela chiede al nucleo un'anteprima senza
  toppe (`Core::preview`), e se risponde `rejected` resta da guardare. I
  gesti che cambiano sono spenti, un campo aperto si chiude come per la sola
  lettura del pannello, e l'avviso all'inizio della barra
  (`canvas-intake-error`, ruolo `alert`, chiave `canvas.unwritable`) dice
  perché. Questa sola lettura si
  somma a quella del pannello (`setReadOnly`) e se ne va da sola quando il
  testo torna riscrivibile, per esempio con la chiave doppia tolta nella
  vista Sorgente. Una scena oltre il limite interattivo mostra solo il suo
  avviso. I test sono in `apps/client/src/editors/canvas/engine-core-undo.test.ts`,
  coi testi dei vettori 32 e 33 delle toppe.
- **R4 · Surrogati spaiati.** `"\ud800"`, in una chiave o in un valore, è un
  errore; una coppia intera (`"\ud83d\ude00"`) è un carattere come gli altri.
- **R5 · Numeri fuori campo.** Un numero che un `f64` non tiene è un errore
  dovunque sia, anche in un campo sconosciuto: `{"fub:ink":1e400}`. Un numero
  che si arrotonda a zero (`1e-400`) si legge 0.
- **R7 · `null` è assente.** `"color": null`, `"label": null` e ogni altro
  campo noto facoltativo `null` valgono come assenti, e non finiscono fra i
  campi sconosciuti; `{"nodes": null}` è una lavagna vuota, anche con `edges`
  assente. Il `null` resta nel file finché il campo resta assente (vedi R7
  in «Scrittura»). Un campo obbligatorio `null` (`"x": null`) resta un
  errore.
- **Limiti per tipo.** Ogni campo di testo noto è una stringa; le regole
  valgono solo sulla scheda del suo tipo (`text` fino a 1 MiB su `text`,
  `file` non vuoto fino a 8192 byte e `subpath` con `#` fino a 1024 byte su
  `file`, `url` su `link`, `label` fino a 64 KiB su `group`). Un `subpath`
  senza `#` su una scheda di testo, o uno sfondo lungo, si conservano.
- **R8 · `backgroundStyle`.** Qualunque stringa si legge e si conserva:
  `"backgroundStyle": "tile"` resta `tile`; la tela disegna un valore che non
  conosce come assente. Lo schema `canvas-v1.schema.json` dice ciò che Fub
  scrive, non ciò che legge, e non cambia.
- **Punte di serie.** Non è una regola del nucleo: `fromEnd` e `toEnd` restano
  come sono nel file, e il nucleo non ne deduce nulla. La tela le disegna come
  dice JSON Canvas 1.0: senza `fromEnd` nessuna punta all'inizio, senza
  `toEnd` la freccia alla fine (`DEFAULT_EDGE_END` in
  `apps/client/src/editors/canvas/model.ts`). Invertendo la direzione di un
  arco si scrive solo la punta che non è di serie.

## Scrittura

Il sorgente si ritocca, non si riscrive: `source::patch_source(sorgente,
prima, dopo)` cambia solo i valori e gli oggetti che passano dal modello di
prima a quello di dopo, e il resto del file resta byte per byte (spazi, a
capo, ordine delle chiavi, campi sconosciuti, il modo in cui è scritto un
numero). I casi sono in `crates/fub-canvas-core/tests/source_edit.rs`.

- **Lo scanner** legge il sorgente una volta, in byte UTF-8: conta come
  spazio solo lo spazio JSON, lascia un BOM iniziale fuori dalla radice e
  rifiuta una chiave doppia a qualunque profondità, anche sconosciuta
  (`SourceError::DuplicateKey`, con l'offset della seconda). `source::node_at`
  dice quale scheda contiene un offset in byte.
- **Il confronto** è fra valori JSON: le chiavi in qualunque ordine, i numeri
  per valore (`1.0` e `1` sono uguali). Un valore uguale resta com'era.
- **Un oggetto** che tiene tutti i campi del sorgente e non ne aggiunge
  cambia solo i valori. Altrimenti si ricompone con il prefisso, il
  separatore (`,` se aveva un campo solo) e il suffisso che aveva: i campi
  tolti cadono, quelli nuovi vanno in fondo come `"chiave":valore` compatti,
  e un campo che resta con lo stesso valore tiene i suoi byte (`1.0`, `1e2`,
  `"\u00e9"` non si riscrivono).
- **`nodes` ed `edges`** si accoppiano per id: una voce rimasta tiene il suo
  testo anche se si sposta, una voce nuova si scrive compatta con il
  separatore che la lista già usa, un array che si svuota diventa `[]`.
- **Un sorgente vuoto** (R1) diventa la lavagna scritta per intero, rientrata
  di due spazi e chiusa da `"\n"`; tiene il BOM e, se il file ne aveva, i
  terminatori CRLF.
- **Verso la sessione** la tela manda il testo nuovo con il BOM e i
  terminatori del file (nessun file misto), e l'operazione contata sul testo
  a LF, come la valida la `DocumentSession`: su un file CRLF una modifica
  non torna indietro come `realigned`. L'host scrive quel testo byte per
  byte; i casi sono i vettori `46-*`…`61-*` di
  `apps/client/src/__fixtures__/canvas-patches/`,
  `apps/client/src/editors/canvas/line-endings.test.ts` e
  `crates/fub-host/tests/canvas_line_endings.rs`.

Le regole dei byte nuovi:

- **R6 · Scrivere è `JSON.stringify`.** L'escape solo per `"`, `\` e i
  controlli; `/`, i caratteri non ASCII, U+2028 e U+2029 restano come sono. I
  numeri come `Number.prototype.toString`, anche quelli dei campi
  sconosciuti, che si scrivono come li riscriverebbe JavaScript dopo averli
  letti (`1.50` riscritto è `1.5`). Il codificatore è `js.rs`.
- **R7 · Il `null` resta.** Un `"color": null` vale assente, e finché il
  campo resta assente il `null` resta dov'è, con i suoi byte: non conta come
  un campo tolto e la scheda non si ricompone per lui. Vale per ogni campo
  noto facoltativo, anche per uno che il tipo della scheda non usa (`"url":
  null` su una scheda di testo). Se il campo prende un valore, il valore va
  al posto del `null`; se poi l'annulla lo toglie, il campo va via del
  tutto, perché il modello non distingue un `null` da un campo che non c'è.
  `"edges": null` resta finché gli archi non cambiano.
- **R11 · `nodes` ed `edges` assenti.** Una radice che non ha `nodes` o
  `edges` non li riceve finché il modello di dopo li ha vuoti: una scheda
  aggiunta e poi tolta lascia il file com'era. Con la prima voce l'array
  arriva in fondo alla radice.
- **R10 · L'ordine dei campi** di una scheda o di un arco scritti per intero:
  per le schede `id`, `type`, `x`, `y`, `width`, `height`, `color`, `text`,
  `file`, `subpath`, `url`, `label`, `background`, `backgroundStyle`; per gli
  archi `id`, `fromNode`, `fromSide`, `fromEnd`, `toNode`, `toSide`, `toEnd`,
  `color`, `label`. Poi i campi sconosciuti nel loro ordine, poi la regola di
  JavaScript: le chiavi che sembrano indici (`"0"`) vanno prima, in ordine
  crescente. Una chiave aggiunta a un oggetto che c'era va in fondo.
  `source::node_value` ed `edge_value` danno questo ordine.

Il lavoro è lineare: una scheda uguale prima e dopo si confronta come struct
e non diventa un valore JSON.

### I link quando un documento cambia nome

Una rinomina riscrive nella lavagna ciò che portava al documento, e solo quei
byte (`rewrite_links` di `fub-format-canvas`; i casi in
`crates/fub-format-canvas/tests/rename_links.rs`):

- **Il `file` di una scheda** è il percorso letterale dalla radice del vault,
  senza `/` davanti e senza `%XX`: `Note/Riunione di marzo.md`. Una lavagna
  che ha un `%20` scritto da una rinomina di Fub di prima si legge ancora, e
  torna letterale alla prossima rinomina di quel documento; perciò un nome che
  contiene davvero `%20` si legge come uno spazio.
- **Il `#` in `file`** può essere del nome (`Appunti C#.md`). Il frammento
  comincia dal primo `#` preceduto da un nome con l'estensione
  (`Nota.md#Titolo`); se non c'è e il valore intero finisce con un'estensione,
  il `#` è del nome; se no vale il primo `#`. La regola è del grafo e della
  rinomina: la tela taglia ancora al primo `#`, e la scheda di una nota con un
  `#` nel nome non ne mostra il contenuto.
- **Il testo di una scheda** è Markdown e segue la regola delle note, del
  provider Markdown: wikilink, link e immagini Markdown si riscrivono con titolo,
  alias e frammento com'erano.

## I colori

`color`, su una scheda o su un arco, è uno dei sei colori di JSON Canvas
(`"1"`…`"6"`: Rosso, Arancione, Giallo, Verde, Azzurro, Viola) o un colore
esatto `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`. Un altro testo (`"7"`,
`"rosso"`, `""`, `"#12"`) è un colore che Fub non conosce: la lavagna si apre,
il testo resta com'è e la scheda si disegna senza colore. Un valore che non è
una stringa (`7`, `true`) non è un colore: è un errore di lettura. La lista,
i nomi e le regole della tela stanno in
`apps/client/src/editors/canvas/colors.ts`.

- **Che cosa scrive Fub.** Il numero per i sei; per i nove «Colori delle
  note», gli stessi dei Blocchi, il loro esadecimale chiaro fisso (grigio
  `#5e626b`, marrone `#84573e`, arancione `#984b00`, giallo `#795f00`,
  verde `#007231`, blu `#0064b0`, viola `#7847a6`, rosa `#9e366f`, rosso
  `#b7191c`); per «Altro…» il colore scelto, `#rrggbb` minuscolo (con le due
  cifre dell'opacità solo se non è pieno). Obsidian e ogni altro lettore di
  JSON Canvas mostrano i nove come quei colori esatti.
- **Che cosa legge.** Ogni colore com'è: `#ABC` o `#aabbccdd` restano scritti
  così finché nessuno cambia il colore di quella scheda, e scegliere il
  colore che c'è già non scrive niente. Un esadecimale dei nove, anche in
  maiuscolo, si riconosce.
- **Che cosa riscrive con un colore che non conosce.** Il testo resta uguale
  quando la scheda cambia di posto o di testo, e scegliere un colore dal menu
  lo sostituisce. Il nucleo scrive di nuovo un colore che non conosce solo se
  la lavagna l'ha letto: un annulla riporta il testo di prima, una scheda
  copiata lo porta con sé. Un colore inventato è un rifiuto `invalid`, come
  prima. Una lavagna riaperta da un file che quel colore non ce l'ha più non
  lo riscrive, e un annulla che lo riporta è rifiutato.
- **Come si disegna.** Lo dice la pelle (`skin/canvas-cards.css`): la tela mette
  sulla scheda e sul gruppo dell'arco `data-canvas-color` (`1`…`6`, il nome
  di uno dei nove, `custom`) e, per un colore libero, il valore del file in
  `--canvas-color`. Un colore che Fub non conosce non mette né l'una né
  l'altra. La carta prende la tinta del colore (i sei con le dosi
  di sempre, i nove con `--doc-tint-*`, un colore libero col 14% di sé), il
  filo e le punte di un arco il colore pieno; al buio i nove seguono i
  Blocchi (`--doc-color-*`). Il nome del colore arriva al lettore di schermo
  nel nome della scheda.

## La misura e l'allineamento del testo

Il testo di una scheda `text` resta Markdown puro nel campo `text` di JSON
Canvas. La misura e l'allineamento con cui Fub lo mostra stanno a parte, nel
campo `fub:text` della scheda, accanto a `fub:ink` e `fub:parts`:

```json
{ "id": "t1", "type": "text", "text": "# Idea", "x": 0, "y": 0,
  "width": 300, "height": 120,
  "fub:text": { "v": 1, "size": "l", "align": "center" } }
```

- `v`: la versione, 1 (anche scritta `1.0`).
- `size`, facoltativo: `s`, `m` (quello di serie), `l` o `xl`.
- `align`, facoltativo: `start` (quello di serie, a sinistra), `center` o
  `end`.

Le regole stanno in `crates/fub-canvas-core/src/text.rs` e, uguali, in
`apps/client/src/editors/canvas/text-style.ts`; i vettori in comune sono in
`apps/client/src/__fixtures__/canvas-text/`.

- **Che cosa legge.** Un campo valido dice come si mostra la scheda: i campi
  che mancano valgono di serie. Un campo che Fub non capisce (non è un
  oggetto, `v` manca o non è 1, `size` o `align` non è un nome che conosce,
  o la scheda non è di testo) si conserva così com'è e la scheda si mostra di
  serie. Leggere non riscrive mai il campo; i campi sconosciuti dentro
  `fub:text` restano nel loro ordine. Obsidian non conosce il campo, lo
  conserva e mostra il testo di serie; una lavagna di Obsidian non l'ha.
- **Che cosa scrive.** Solo quando la persona cambia la misura o
  l'allineamento di una scheda di testo, e solo i valori che non sono di
  serie, in quest'ordine: `v`, `size`, `align`, poi i campi sconosciuti di un
  campo valido. Tornata a `m` e `start` senza altri campi, la chiave sparisce
  dal file. Un campo che si conservava senza mostrarlo (una versione futura)
  si riscrive alla versione 1, senza il suo contenuto; scegliere il valore
  che la scheda mostra già non scrive niente.
- **Come si disegna.** La tela mette sulla scheda `data-text-size` e
  `data-text-align` quando non sono di serie; la misura e l'allineamento li
  dà la pelle (`skin/canvas-cards.css`), sul testo letto e su quello che si
  scrive.

### Nella riga delle opzioni

La [riga delle opzioni](canvas-input.md#la-riga-delle-opzioni) li mostra con
le schede scelte e col Testo (`chrome/options.ts`):

- «Misura»: quattro «A» grandi come la misura (`canvas.text_size.s`, `.m`,
  `.l`, `.xl`: Piccolo, Medio, Grande, Molto grande). «Allineamento»:
  `canvas.text_align.start`, `.center`, `.end` (a sinistra, al centro, a
  destra).
- Segnano il valore delle schede di testo scelte, nessuno se sono diversi.
  Un clic le cambia in un commit, un solo annulla anche su più schede;
  ognuna tiene l'altro valore suo e quelle che si mostrano già così non si
  toccano.
- Col Testo e senza schede di testo scelte valgono per le prossime schede
  del Testo: l'ultimo valore scelto nella riga, di serie Medio e a sinistra,
  finché la lavagna resta aperta.
- Con sole schede di file, di link o gruppi, e in sola lettura, si vedono
  spenti col perché e senza un valore segnato. Quando la riga non ha posto
  vanno in «…» dopo la Vista.

## Negli appunti

Copiando delle schede o dei tratti liberi scelti col Lazo (Ctrl+C, Ctrl+X,
«Copia» e «Taglia» del tasto destro) la tela scrive negli appunti due tipi
insieme. La forma, la lettura e il Markdown stanno in
`apps/client/src/editors/canvas/clipboard.ts`.

- **`application/x-fub-canvas+json`:** schede e tratti, per un'altra lavagna
  di Fub.

  ```json
  { "version": 1, "nodes": [ … ], "edges": [ … ], "fub:ink": { "v": 1, "strokes": [ … ] } }
  ```

  `nodes` sono le schede scelte, nell'ordine del file (la profondità);
  `edges` i soli fili che uniscono due schede copiate. Ogni scheda e ogni
  filo sono quelli del modello, campi sconosciuti compresi: l'inchiostro
  attaccato viaggia nel campo `fub:ink` della sua scheda. `fub:ink` alla
  radice porta i tratti liberi scelti, nella forma del livello della radice
  ([inchiostro](canvas-ink.md#il-livello)): i soli tratti scelti,
  nell'ordine del livello, com'erano (ancora `free`, coordinate della
  lavagna, campi sconosciuti compresi). C'è solo se ci sono tratti; senza
  schede `nodes` ed `edges` sono vuoti. Altri campi alla radice non ci sono.
- **`text/plain`:** il Markdown delle schede, per gli altri programmi: in
  ordine di lettura (dall'alto in basso, a pari altezza da sinistra), una
  scheda per paragrafo. Una scheda di testo dà il suo testo, una di file il
  link `[[…]]` (una nota senza `.md`, col suo `subpath`), una di link
  l'indirizzo, un gruppo il nome. I tratti non hanno Markdown: dei soli
  tratti il testo è vuoto.

Dal menu, dove il browser non manda la copia, la tela scrive con gli appunti
della shell: il tipo di Fub va come formato della pagina
(`web application/x-fub-canvas+json`) solo dove la shell lo accetta, sennò
resta il Markdown. Dei soli tratti, senza il tipo di Fub, non resterebbe
niente: l'avviso dice che la copia non è riuscita, e il taglio non toglie.

**La versione.** `version` è un intero. Fub legge la versione 1 e rifiuta
una versione più alta per intero, con un avviso: niente si incolla a metà.
Un testo che non è JSON, o non ha la forma (`version` mancante o non intero,
`nodes` o `edges` che non sono array, una scheda senza `id`, con un tipo
sconosciuto, una posizione o una misura non numeriche, un `id` ripetuto, un
filo verso una scheda che negli appunti non c'è, né schede né tratti) non è
la forma di Fub: si incolla come testo, il `text/plain` o, senza, il testo
stesso.

**Il `fub:ink` della radice** è un campo in più della versione 1: un Fub che
non lo conosce lo ignora e incolla le schede, e appunti senza il campo si
incollano come prima. Un campo rotto (non un livello con `v` uguale a 1 e
`strokes` array, un tratto senza `id` stringa non vuota, un `id` ripetuto) o
un tratto che non si incolla (un'ancora che non è `free`, uno strumento, un
pennello o un `ink` che non valgono, oltre i limiti dell'inchiostro) rifiuta
tutto, schede comprese, con l'avviso di una forma rifiutata: mai a metà.

**Incollando** (Ctrl+V, «Incolla»), sempre in una lavagna che si può
scrivere:

- schede e fili prendono id nuovi, e i fili si riattaccano alle schede
  nuove; i tratti dentro il `fub:ink` di una scheda tengono i loro id,
  unici nel livello; i tratti liberi entrano in fondo al livello della
  radice con id nuovi (`newNodeId("s")`), con `add_strokes` e
  `move_strokes` compilati dal nucleo e fusi in una toppa per tratto;
- schede e tratti restano alle stesse distanze fra loro, con l'angolo in
  alto a sinistra del loro riquadro (dei tratti contano i punti, all'intero
  sotto) nel punto dell'incolla (l'ultimo punto del puntatore sulla vista,
  sennò il centro), agganciato a 8;
- un commit solo, cioè un annulla; il commit del nucleo controlla tutto
  (colori, limiti, inchiostro), e se rifiuta non entra niente: anche un
  tratto che spostato uscirebbe dai numeri dell'inchiostro;
- le schede incollate restano scelte, e col Lazo anche i tratti;
- gli stessi appunti incollati di nuovo nello stesso punto si sfalsano di
  32 per volta; copiare di nuovo riparte dal punto.

**In un'altra lavagna** le schede arrivano uguali. **In un altro vault** una
scheda di file punta allo stesso percorso: se lì il file non c'è, è una
scheda «File mancante», come ogni scheda il cui file manca, e torna da sola
se il file arriva.

**Tagliare** copia e poi toglie le schede come «Togli dalla lavagna»: i file
restano, e l'avviso lo dice con «Annulla». I tratti liberi copiati escono
dal livello della radice nello stesso commit. Ctrl+D (Duplica) è `duplicate`
del nucleo: fa una copia sfalsata di 32 e agganciata alla griglia di 8, coi
fili fra le schede copiate; se le schede scelte sono le copie dell'ultimo
Ctrl+D, la copia nuova ripete la distanza che c'è adesso fra quelle e le
schede di partenza, anche dopo averle spostate, così com'è e senza
aggancio (`duplicate` con `dx` e `dy` scritti).

## Parità

Le regole di lettura e scrittura sono scritte una volta, in
`crates/fub-canvas-core`, e girano in due build: quella nativa e quella a 32
bit in WebAssembly (`crates/fub-canvas-wasm`) che la tela usa. La seconda ha
un `usize` a 32 bit e un altro allocatore, quindi una divergenza resta
possibile; la cercano tre prove che leggono le stesse fixture da tutti e due
i lati:

- i **vettori della lettura** in `apps/client/src/__fixtures__/canvas-read/`:
  `crates/fub-canvas-core/tests/read_vectors.rs` contro `Core::open` e
  `apps/client/src/editors/canvas/wasm/vectors.test.ts` contro `openCore`;
- i **vettori delle toppe** in `apps/client/src/__fixtures__/canvas-patches/`:
  `crates/fub-canvas-core/tests/patch_vectors.rs` contro `Core::commit` e lo
  stesso `wasm/vectors.test.ts` contro `commit` e `preview` del `.wasm`;
- lo **specchio a caso** `canvas-mirror.json`, che
  `crates/fub-canvas-core/tests/ts_mirror.rs` genera dal nucleo nativo e
  `apps/client/src/editors/canvas/wasm/mirror.test.ts` rifà sul `.wasm`.

Un vettore della lettura è un file `NN-nome.json`: `name`, `description`,
`source` (il testo grezzo) ed `expect`, che è
`{"outcome": "opened", "nodes": …, "edges": …, "extra": …}` (le schede, gli
archi e, se ci sono, i campi sconosciuti della radice, confrontati senza
badare all'ordine delle chiavi) oppure `{"outcome": "rejected", "reason": …}`
con `limit` per un limite di dimensione e `source` per ogni altro rifiuto.

Un vettore delle toppe è un file `NN-nome.json`: `name` (il nome del file senza numero),
`description`, `before` (il testo grezzo di prima), `patches` (le toppe come
le scrive il TypeScript) ed `expect`:

- `{"outcome": "applied", "text": …, "undo": …}`: il testo di dopo e quello
  che danno le toppe inverse applicate al testo di dopo; senza `undo` è
  `before`;
- `{"outcome": "rejected", "reason": …}`: la ragione, una fra `stale` (una
  toppa non torna con il modello), `invalid` (la lavagna di dopo non è
  valida), `rejected` (il sorgente non si ritocca, per esempio una chiave
  doppia) e `unstable` (il testo scritto non si rilegge come la lavagna di
  dopo). `CommitError::reason` dà la parola, e il `.wasm` la mette nel
  `code` dell'errore.

Per aggiungerne uno si prende il numero dopo l'ultimo e si scrive l'atteso a
mano, byte per byte: non si copia l'uscita di una delle due build. I test
falliscono con meno vettori del minimo (60 della lettura, 30 delle toppe),
con un file che non si legge, con un numero che salta e con un atteso
cambiato di un byte, in tutte e due le cartelle. Una lista vuota di toppe
resta fuori dai vettori: `Core::commit` la accetta e non cambia nulla,
tranne su un sorgente vuoto, dove scrive la lavagna vuota per intero; la tela
non la manda mai a `commit`, solo a `preview` per sapere se il testo si
riscrive (R3).
