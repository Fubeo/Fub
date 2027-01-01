# Il disegno sul motore

> **Domanda:** come un gesto in un disegno passa dal motore vettoriale e
> torna nel file, e chi possiede che cosa fra client, motore, penna e file?
> **Fonti autorevoli:** `crates/fub-disegno/`, `crates/fub-host/src/drawing.rs`,
> `apps/client/src/editors/spatial/motore/`, `crates/fub-abi/src/drawing.rs`.
> **Decisioni:** [ADR 0239](../decisions/0239-il-disegno-sul-motore-vettoriale.md),
> [ADR 0231](../decisions/0231-la-chiusura-di-fubdraw.md),
> [ADR 0204](../decisions/0204-nucleo-inchiostro.md).

## Il percorso di un gesto

Un rettangolo disegnato, uno spostamento o un riquadro di selezione seguono
tutti lo stesso giro: il client raccoglie i campioni, il motore calcola, il
client scrive.

```mermaid
sequenceDiagram
    participant Penna as pipeline della penna
    participant Gesti as motore/gesti.ts
    participant Host as fub-host drawing.rs
    participant Motore as fub-disegno
    participant Scena as ctx.commit
    participant Sessione as DocumentSession
    Penna->>Gesti: campioni in coordinate di scena
    Gesti->>Host: drawing_gesture, fase preview
    Host->>Motore: strumento del motore sulla copia
    Motore-->>Gesti: anteprima, disegnata da showShape
    Gesti->>Host: drawing_gesture, fase commit
    Motore-->>Gesti: differenza come operazioni di scena
    Gesti->>Scena: parseWireOp, poi un passo di annullamento
    Scena->>Sessione: il testo nuovo del disegno
    Sessione->>Host: drawing_sync con le modifiche
    Host->>Motore: reimport in sottofondo
```

Il motore non scrive mai il file: restituisce operazioni, e il file cambia
solo quando il client le applica. Il giro finisce con il motore che rilegge il
testo, così la copia segue il file anche quando lo cambia un'altra superficie.

I passi, uno per uno:

1. **I campioni.** La pipeline della penna di Fub
   (`apps/client/src/ink/dom/pointer-adapter.ts`) dà campioni stabilizzati e
   senza il palmo. Per Selezione, Rettangolo, Ellisse, Linea, Freccia e Testo
   `tools/editor/gesture-begin.ts` apre un gesto `motore` invece di quello
   TypeScript. Le coordinate sono quelle di scena, le stesse di `toPoint` in
   `tools/editor/curvature-tool.ts`, e lo zoom viaggia col gesto per le tolleranze.
2. **L'anteprima.** `motore/gesti.ts` accumula gli eventi e,
   a ogni fotogramma senza una richiesta in volo, manda `drawing_gesture` con
   la fase `preview` e gli eventi nuovi. L'esito (`DrawingPreview`: una forma,
   una matrice o un riquadro) si disegna con gli stessi segni della superficie
   (`showShape`).
3. **Il commit.** Al rilascio la fase è `commit`. Il motore confronta la copia
   prima e dopo e scrive le operazioni più piccole sugli elementi toccati
   (`crates/fub-disegno/src/differenza.rs`): `set` degli
   attributi cambiati, `add` per i nuovi, `remove`, `move` per l'ordine, e
   `ident` prima di tutto per gli elementi senza id.
4. **L'applicazione.** Ogni operazione passa da `parseWireOp`
   (`apps/client/src/editors/spatial/scene/ops.ts`); i connettori che
   seguono si aggiungono come per gli strumenti TypeScript; poi `ctx.commit`
   fa di tutto un solo passo di annullamento, con l'etichetta dello
   strumento.
5. **Il file.** La `DocumentSession` porta il testo nuovo al file come per
   ogni altra modifica: bozze, conflitti e salvataggio non cambiano.
6. **La sincronia.** La sessione del motore (`motore/sessione.ts`) è una
   superficie della `DocumentSession` che non origina mai modifiche: a ogni
   aggiornamento manda `drawing_sync` con le modifiche del testo, o il testo
   intero, e avanza la revisione. Il motore reimporta il testo in sottofondo
   (`crates/fub-disegno/src/sincronia.rs`).

Un gesto a una revisione diversa da quella del testo tenuto dal motore è
rifiutato come `Stale`: la sessione rimanda il testo intero e riprova una
volta. Un gesto che arriva prima del reimport aspetta la revisione giusta (al
più 30 secondi, poi `NotReady`). Le modifiche valgono solo su una revisione
più nuova e solo se la lunghezza di prima e il testo cancellato tornano,
altrimenti il `sync` è `BadArgs`: la copia non è più certa, e la sessione si
ferma come ogni altro errore (il chip offre «Riprova», che apre un'istanza
nuova col testo di quel momento). Il testo intero vale a qualunque revisione.
Un reimport che fallisce (XML rotto) lascia la copia alla revisione vecchia, e
i gesti sono `Stale` finché non arriva un testo buono; il risultato di un
reimport superato da un testo più nuovo si butta. Le richieste della sessione
vanno in fila, una alla volta, con un tempo limite per ciascuna; l'ordine coi gesti è in
[Gli strumenti del motore](disegno-strumenti.md#lordine-dei-gesti-e-delle-risposte).

## Chi possiede che cosa

| Che cosa | Chi lo possiede | Perché |
|---|---|---|
| il file `.svg` | il client, con `ctx.commit` e la `DocumentSession` | ciò che il gesto non tocca resta byte per byte com'era |
| la copia del motore | `fub-disegno`, nell'host | gli strumenti del motore lavorano sui loro oggetti; la copia si rifà dal testo |
| la mappa degli id | `fub-disegno`, `src/mappa.rs` | lega ogni oggetto del motore a un id di Fub o a un percorso |
| la cronologia | il client, un passo per gesto | annulla e ripeti sono quelli della superficie; il motore non usa la sua |
| l'inchiostro | il client, `apps/client/src/ink/` e `crates/fub-ink` | penna, evidenziatore e gomma scrivono `fub:ink` e non chiamano mai il motore |
| i campi dell'ispettore e i menu | il client | scrivono operazioni di scena campo per campo, senza motore |

La mappa usa id sintetici `fubtmp-<n>` per gli elementi senza id, solo nella
copia d'import: non arrivano mai nel file. Un elemento senza id che un gesto
modifica riceve un id vero con `ident` nello stesso lotto. Gli id nuovi
hanno il formato di `apps/client/src/editors/spatial/scene/ids.ts`, e non
sono mai uguali a uno della scena (`crates/fub-disegno/src/id.rs`): il caso
viene da un UUID v4, dei cui byte si usano i 14 interamente casuali.

## La copia e la differenza

L'apertura (`crates/fub-disegno/src/apertura.rs`) legge la scena con
`fub_scene::read` e importa nel motore una **copia del testo** in cui ogni
elemento senza id ha `id="fubtmp-<n>"`, le etichette che il motore
preferirebbe all'id come nome (`data-name`, `aria-label`, `inkscape:label`,
`serif:id`) sono tolte e i livelli di Fub hanno `data-vc-layer`: nel motore
sono livelli, e i gruppi (anche i livelli di Inkscape) gruppi. Un elemento (tutti quelli della scena
tranne `title` e `desc`) è mappato quando nel documento del motore c'è
esattamente un oggetto con il suo nome; uno dentro `<defs>`, un'istanza
(`<use>`) o uno che il motore non fa oggetto suo resta fuori, ed è una
parte `Unmapped`. Il lettore SVG del motore toglie i gruppi vuoti: un
livello di Fub sotto la radice che l'import non porta (un livello vuoto, come
quello di un disegno nuovo) diventa un livello vuoto del motore con il suo
nome, nascosto se lo è, così ci si può disegnare. Un documento che `fub_scene` dice non modificabile si apre
lo stesso, con una parte `Unsupported` di nome `svg`, e ogni gesto è
`Unsupported`; un import che il motore rifiuta apre una copia vuota.

L'import cuoce tutte le `transform` nella geometria del motore. La differenza
(`crates/fub-disegno/src/differenza.rs`) le rimette: per ogni elemento conosce
la sua `transform` T e la matrice G dal suo genitore al documento del motore (le
`transform` degli antenati, il `viewBox` della radice e la scala delle unità,
0,75 per un file in unità fisiche). Un cambio di posto, misura o rotazione è una
matrice M che si trova dai punti dell'oggetto e si **verifica**, muovendo
l'oggetto di prima con M; l'elemento riceve `transform = G⁻¹·M·G·T`. Nella
Selezione la ricevono gli oggetti scelti, come nel client; altrimenti un gruppo
mosso tutto se ha più figli o uno estraneo, se no il figlio; un livello mai. I
colori pieni e lo spessore diventano `fill`, `stroke` e `stroke-width`, un
tracciato cambiato punto per punto `d`, e una forma deformata un `set` con `tag:
"path"`. Se cambiano i punti (Selezione diretta, strumenti e comandi dei
tracciati) M vale solo come spostamento. I nuovi sono `add` (`rect`, `ellipse`,
`line` o `path`, geometria con due decimali), i tolti `remove` e l'ordine
`move`, uno per ogni oggetto fuori dalla sottosequenza crescente più lunga dei
fratelli. Il resto è `Unsupported`; un oggetto fuori dalla mappa toccato è
`Unmapped`.

Il client scrive le misure nella scena (le unità del `viewBox`); prima del
motore ogni comando le porta nel suo documento con la radice (`copia.radice`):
un punto la prende intera, uno spostamento o una misura la scala del suo asse,
uno spessore o una distanza la scala media. La tabella è una sola,
`src/famiglie/scala.rs`, e porta indietro anche ciò che le letture rendono;
[le eccezioni](disegno-strumenti.md#che-cosa-un-comando-può-toccare).

Dopo ogni gesto la sessione del motore torna alla copia: lo stato vero è il
file. Un panico (`vectorcraft_engine::guard::catch_panic`) rende il gesto
`Unsupported` e ricarica la sessione dalla copia; l'istanza resta viva. Gli
strumenti (`src/gesti/`, il Testo crea il `<text>` di `textElem`) passano ogni
evento prima dalle regole di Fub (`Strumento::evento`).

Le forme (`gesti/forme.rs`) usano lo strumento forma del motore (`rectangle`,
`ellipse`, `lineSegment` anche per la freccia). Prima del motore la griglia
aggancia ogni punto (Ctrl/⌘ la scioglie), Maiusc fa il quadrato, il cerchio o i
passi di 15°, e i modificatori si tolgono (nel motore varrebbero 45°, il centro
e la selezione prestata). Il livello è quello del gesto o il più alto libero;
niente guide magnetiche del motore. L'elemento è quello di `shapeElem` del
client (la freccia un `path` con `fub:shape="arrow"`); sotto i 4 pixel, o con
un lato nullo, non c'è forma (`Empty`); l'anteprima è l'`Elem` provvisorio.

La selezione (`gesti/selezione.rs`) decide il gesto con le regole di Fub,
dalla pressione come l'ha mandata Fub e dalla selezione di prima: una
maniglia della cornice ridimensiona o ruota, un oggetto (il più esterno del
livello, con Ctrl/⌘ il più dentro, o quello scelto dentro un gruppo) si
sceglie e si sposta (la soglia di trascinamento, passata, resta passata), il
vuoto comincia un riquadro, che sceglie ciò che contiene per intero. Spostare,
ruotare e ridimensionare una cornice dritta usano il motore, con gli eventi già
agganciati alle regole di Fub e senza i modificatori. Dove il motore
farebbe altro (una cornice girata, inclinata o col contorno, una sua maniglia
sotto la pressione, la carta) la matrice la calcola Fub, va sugli oggetti del
documento del motore e la differenza la scrive come sempre. La selezione
finale e il riquadro seguono sempre la regola di Fub; l'anteprima è la matrice
della selezione nella scena, o il riquadro.

## Il motore come componente

Il motore è il componente `fub.motore-vettoriale`, «Motore del disegno»: una
riga sua nel gruppo «Disegnare» della pagina Componenti, accesa di serie
(`crates/fub-features/src/componenti.rs`). `fub.draw` lo usa senza
richiederlo: spento il motore, i disegni restano accesi. Senza la feature
`draw` l'host non compila il motore e i comandi del disegno rispondono
`Unserved`. Il motore si costruisce al primo disegno aperto coi caratteri di
Fub (`Servizi::caratteri`, dati dall'host): le facce entrano nella sua
`FontDb` (`FontDb::global`), che dispone i testi e ne fa i colpi.

Il disegno usa il motore nei due spazi di lavoro, Semplice e Completo, perché
gli strumenti sono gli stessi e cambia solo l'aspetto. Il profilo `pdf` tiene
i suoi strumenti TypeScript ([ADR 0231](../decisions/0231-la-chiusura-di-fubdraw.md),
§3), e la lavagna non usa il motore.

Senza motore la sessione è `MotoreAssente`, e il disegno usa gli strumenti
semplici, quelli TypeScript del client: Selezione, forme e Testo funzionano lo
stesso, nello stesso ordine. Il chip (`motore/standing.ts`) lo dice: **spento**
(riga spenta o `unserved`), segno vuoto, con «Accendi…» che apre la riga del
motore nella pagina Componenti (`showComponent`); **fermo** (un errore), segno
rosso, con «Riprova» che chiama `riapri()`, mai da sé; nella **build senza
motore** (riga assente dalla mappa) senza azioni. Mentre una sessione nuova si
apre resta il chip di prima; in Lettura e in sola lettura parla l'avviso. Mano,
Lente, Penna, Evidenziatore e Gomma non passano mai dal motore. I vettori dei
gesti sono l'oracolo delle due strade (`motore/due-strade.test.ts`: stesso file,
annulla e selezione).

### Quando il motore manca

`motoreDa` (`motore/gesti.ts`) sa perché il motore manca: **spento** (la riga
spenta, che la superficie sente da `onComponents`, o un `unserved` a metà
sessione: spento in un vault, l'host chiude le sue istanze, tiene per 10 s
quelle con un gesto a metà, perché il riquadro chiuda in un passo il tracciato
aperto, e libera il motore se non ne resta nessuna) o **fermo** (ogni altro errore, o 10
s senza risposta; un `bad_args` no: [la sessione resta
aperta](disegno-completo.md#argomenti-rifiutati)). **Riacceso**, o con «Riprova»
del chip, `riapri()` apre un'istanza nuova col testo di quel momento, senza
rimontare l'editor e una alla volta. Un trascinamento a metà si annulla senza
scrivere e lo si annuncia; il gesto dopo usa gli strumenti semplici. La sessione finisce col riquadro e con la `DocumentSession` (file
cancellato, vault chiuso o cambiato); col file rinominato restano lei e l'editor.

## I comandi IPC

Sei comandi tipati, nella forma di quelli dei fogli, con le forme in
`crates/fub-abi/src/drawing.rs` e i comandi in `crates/fub-app/src/ipc/drawing.rs`:

| Comando | Fa |
|---|---|
| `open_drawing` | apre un'istanza sul testo del disegno e dice quanti elementi sono mappati e che cosa non lo è |
| `drawing_sync` | porta all'istanza le modifiche del testo, o il testo intero |
| `drawing_gesture` | manda gli eventi nuovi di un gesto e riceve anteprima o operazioni |
| `drawing_commands` | dice quali comandi sono attivi per una selezione |
| `drawing_command` | esegue un comando del disegno sulla selezione |
| `close_drawing` | chiude l'istanza |

`drawing_command` serve due insiemi. I tre di base (`fub_abi::DRAWING_COMMANDS`,
`src/comandi.rs`), anche col Completo spento, sono `paint.setStroke`,
`paint.setFill` e `stroke.set`: l'esito è la differenza scritta come il client,
punte e tratteggi compresi, e su una linea a spessore variabile riscala il
profilo (`src/profilo/`). Gli altri, delle famiglie, solo col Completo acceso
(`complete_serves`): [il percorso](disegno-completo.md#il-percorso-di-un-comando).

Ogni richiesta passa da `validate()` prima del motore. Le istanze stanno
nell'host per vault, sotto un lucchetto preso per trovare l'istanza e lasciato
prima di chiamare il motore; la chiusura del vault chiude i suoi disegni.

## I limiti

| Limite | Valore | Da dove viene |
|---|---|---|
| testo del disegno | 20 MiB | `MAX_DRAWING_TEXT_BYTES` di `crates/fub-abi/src/drawing.rs`, uguale a `MAX_EDIT_BYTES` di `crates/fub-scene/src/lib.rs` |
| elementi di un disegno modificabile | 50 000 | `MAX_ELEMENTS` di `crates/fub-scene/src/lib.rs` |
| operazioni di un esito, id di una selezione | 10 000 | `MAX_DRAWING_OPS`, uguale a `MAX_BATCH` di `apps/client/src/editors/spatial/scene/ops.ts` |
| byte delle operazioni di un esito | 8 MiB | `MAX_DRAWING_OPS_BYTES`, uguale a `MAX_OP_BYTES` dello stesso file |
| eventi di una richiesta di gesto | 100 000 | `MAX_GESTURE_EVENTS` |
| parti elencate all'apertura | 50 000 | `MAX_DRAWING_LOSSES`; le altre restano protette, ma non arrivano al client |
| un colore dello stile | 64 byte | `MAX_DRAWING_COLOR_BYTES` |

I limiti senza file accanto sono in `crates/fub-abi/src/drawing.rs`. Un
esito oltre i limiti delle operazioni è rifiutato come `TooLarge`. Un
gesto lungo spezza i suoi eventi in più richieste, perché ognuna porta solo
gli eventi nuovi.

## Ciò che il motore non sa modificare

All'apertura il motore elenca ciò che non riesce a tenere nella mappa
(`DrawingLoss`, classificate in `crates/fub-disegno/src/perdite.rs`): una
parte per elemento della mappa, con una frase breve in italiano. I tre tipi:

| Tipo | Vuol dire | Che cosa succede |
|---|---|---|
| non mappato (`Unmapped`) | il motore non ha un oggetto per l'elemento: le risorse dentro `<defs>`, le istanze `<use>` che il motore scioglie | l'elemento si vede e si salva com'è; un gesto che lo cambierebbe in altro che una `transform` è rifiutato |
| approssimato (`Approximated`) | l'oggetto c'è, ma un attributo non tornerebbe uguale: un filtro o una maschera (attributo o `style`), un testo su tracciato che Fub non scrive così (pezzi con un aspetto loro, `startOffset` in percento) | si sposta con una `transform`; ogni altro cambio è rifiutato `Unmapped` |
| non supportato (`Unsupported`) | il documento non è modificabile, per esempio troppo grande o con id ripetuti | la copia si apre, ma ogni gesto è rifiutato |

Ciò che non si scrive come attributi dell'elemento originale non si fa: il
motore non riscrive mai un elemento intero, salvo la [ricetta](#la-ricetta) e
la linea a spessore variabile (`fub:shape="width"`), che nel motore è un
tracciato col solo contorno a profilo e torna nel file intera a ogni cambio
che non è una `transform` ([formato](../reference/scene-format-width.md#5-lettura-e-scrittura),
`src/profilo/motore.rs`). Un oggetto, un gruppo o un livello senza ricetta che torna pieno, o lascia la fusione o l'isolamento, resta il suo elemento: se ne vanno solo `opacity` o la dichiarazione dello `style`, e gli altri valori restano. Un'immagine, un livello e un link prendono allo stesso modo anche un'opacità o una fusione nuova, un livello e un link anche l'isolamento, e così un gruppo con dentro un'immagine, a qualunque profondità, che la sua ricetta non porterebbe. Un altro gruppo e una forma, invece, per un valore nuovo passano dalla ricetta (`trasparenza_scritta`, `src/differenza_livelli.rs`; le dichiarazioni, `src/trasparenza.rs`). Se il valore viene da un foglio di stile, o una sua regola vincerebbe su quello nuovo, il gesto è rifiutato, e così l'isolamento nuovo di un'immagine. Un oggetto col tratto stirato (una scala diversa sui due assi, o un'inclinazione) si copia, si incolla e si riscrive nello spazio di quel tratto, con una `transform`, perché il motore ne tiene solo lo spessore medio; se un corpo solo ne avrebbe dentro di stirati in modi diversi, o li stira un elemento che Fub non legge, il gesto è rifiutato `Unsupported` (`src/differenza_tratto.rs`). Ridimensionata senza il tratto, una forma semplice cambia le sue misure e non la `transform`. Una `transform` che viene da un CSS (`src/trasformazioni_css.rs`) conta per lo spazio del tratto, e non si sostituisce con l'attributo, che perderebbe. Un corpo riscritto tiene ogni link che l'oggetto ha dentro: se ne mancasse uno (la foratura scioglie i gruppi interni, Rasterizza, le Elaborazioni tracciati e la forma composta li fondono) la destinazione resterebbe solo nella ricetta, e il gesto è rifiutato `Unsupported` (`collegamenti_tenuti`, `src/espansa.rs`). Un gruppo si riscrive intero con la ricetta solo se ogni suo discendente è noto (`src/perdite.rs`, `dentro`): se contiene una parte `Unmapped` o `Approximated` (esclusi gli avvisi di ricetta e ciò che sta in `<defs>`, nelle risorse o in `<symbol>`) o un elemento estraneo che il motore non disegna, il gesto è rifiutato `Unmapped`. Il motivo nomina l'elemento e la sua perdita, oppure dice che il gruppo contiene qualcosa che il motore non conosce. La stessa regola vale per un contenitore sciolto, cioè tolto mentre qualche suo discendente resta vivo (separare un gruppo, fondere o appiattire livelli); eliminarlo con tutto il suo contenuto passa. Fub salva da sé, quindi la perdita evitata si dice
all'apertura e al gesto: il chip «N parti restano come sono»
(`motore/standing.ts`) apre «Che cosa manca?», un posto per parte col suo
«Vai»; manca col motore spento o fermo, in Lettura e in sola lettura. Gli
elementi estranei (`<style>`, `<foreignObject>`, quelli di altre app) non sono
parti: nessuno strumento li modifica, e un gesto sul loro oggetto è `Unmapped`.
L'elenco del corpus e dei modelli è `crates/fub-disegno/tests/corpus/perdite.tsv`
(`cargo test -p fub-disegno --test corpus`; `UPDATE_PERDITE=1` lo riscrive).

## La ricetta

Ciò che la scena non sa dire (un effetto dal vivo, un aspetto impilato, una forma dal vivo) torna uguale dopo un salvataggio grazie alla ricetta, la forma nativa dell'oggetto in un `<vectorcraft:recipe>` dentro `<metadata>`, accanto al corpo espanso, la grafica che il motore disegna scritta dalla sua esportazione (`crates/fub-disegno/src/espansa.rs`). La possiede il ponte, `crates/fub-disegno/src/ricetta.rs`, con la tabella dei costrutti (`Corpo`, `Scena`, `Ricetta`) che le famiglie leggono: l'apertura la applica dopo l'import, la mappa la tiene accanto agli id, la differenza la scrive. È l'unico caso in cui il motore riscrive un elemento intero: un oggetto che diventa ricco, o che ha la ricetta e cambia altrimenti che con la `transform`, `display` o `fub:locked`, si toglie e torna con lo stesso id come corpo espanso, con lo stato in un `set`. L'impronta è per elemento senza la sua `transform`, il suo `display` e il suo `fub:locked`: spostare, nascondere e bloccare tengono la ricetta, ogni altro cambio fuori dal motore la fa cadere con un avviso fra le parti. Il formato: [la ricetta di un oggetto](../reference/scene-format-recipe.md). Una freccia, un connettore, un poligono o una stella coi punti cambiati uno per uno diventa invece un tracciato: perde `fub:shape` e `fub:geom` (e un connettore i suoi attacchi); mossi, scalati o riflessi tutti insieme cambiano la sola `transform`, e la forma resta. Dopo una scala diversa sui due assi il motore tiene il contorno uniforme, mentre un altro programma, che segue la `transform`, lo disegna più spesso su un asse: è voluto.

Dentro un oggetto con la ricetta i figli che il file mostra si chiamano per ruolo, non per id. Il nome di un gruppo che il motore riconosce dal nome (il gruppo della Pittura dinamica, le sue sorgenti) si tiene nella ricetta e torna dopo l'import (`ricetta::nomi_di_ruolo`), così il gruppo riaperto resta vivo. Le facce e i bordi di un gruppo della Pittura dinamica si legano per posizione ai figli del suo elemento (`Mappa::lega_le_facce`): una faccia ha l'id del file e si sceglie e si colora da sola. Un bordo che la scena tiene estraneo (il motore lo scrive con `stroke-miterlimit`) resta senza legame; se i figli sono più dei pezzi del motore (un file cambiato a mano) nessuno si lega e il gruppo si sceglie intero.

## Dove sta il codice

| Percorso | Contiene |
|---|---|
| `vendor/vectorcraft/` | la copia di VectorCraft, con le patch numerate e `UPSTREAM.md` |
| `crates/fub-disegno/` | l'adattatore: apertura, mappa, sincronia, differenza, gesti, comandi, perdite |
| `crates/fub-disegno/mappa.tsv`, `tools/disegno-mappa/` | la mappa delle funzioni di VectorCraft (non `src/mappa.rs`, che lega gli elementi agli oggetti), il suo estrattore e, in `.github/scripts/check-disegno-mappa.mjs`, la sua guardia: [colonne, stati e regole](../../tools/disegno-mappa/README.md) |
| `crates/fub-host/src/drawing.rs` | le istanze per vault e i sei comandi lato host |
| `crates/fub-abi/src/drawing.rs` | le forme condivise e i limiti |
| `apps/client/src/editors/spatial/motore/` | la sessione, i gesti, i colori e il chip delle perdite e del motore che manca (`standing.ts`) |
| `apps/client/src/editors/spatial/tools/` | gli strumenti TypeScript, riferimento dei gesti e strumenti del profilo `pdf` |

`crates/fub-disegno` è l'unico crate che nomina `vectorcraft-*`, nei
`Cargo.toml` e nei sorgenti (`.github/scripts/check-engine-boundary.mjs` e
`VECTORCRAFT_OWNERS` in `crates/fub-abi/tests/dependency_invariant.rs`). La prova
che il motore fa ciò che facevano gli strumenti TypeScript sono i vettori di
`apps/client/src/__fixtures__/disegno-gesti/`; quella senza perdite è il cancello, `node tools/disegno-cancello/cancello.mjs`
([come funziona](../../tools/disegno-cancello/README.md), [le misure di K5](../misure/2026-11-12-disegno-linux-13600kf.md)).

Il motore entra senza le feature di serie di `vectorcraft-engine`: niente
caratteri di VectorCraft (`bundled-fonts`: i caratteri li dà `fub-motori`),
niente importatori di altre app né plug-in (patch 0001), e il PDF e l'EPS
fuori dal suo grafo (patch 0002). Le librerie che il motore porta in una
seconda versione, e perché, sono in
[le versioni del disegno](../misure/disegno-versioni-2026-11.md).

I due blocchi qui sotto sono il seguito del [grafo dei crate](overview.md): l'adattatore,
l'host che lo prende (dietro la feature `engine-drawing`, nel suo `default`),
i crate di Fub da cui dipende e i crate di VectorCraft che porta. Li confronta
con `cargo metadata` lo stesso test della panoramica
(`the_diagram_declares_the_real_dependencies`): gli archi pieni sono le
dipendenze normali, quelli tratteggiati le sole dipendenze di prova.

```mermaid
flowchart LR
    %% @grafo-dipendenze
    %% Il seguito del grafo: fub-disegno, chi lo prende e che cosa nomina.

    host["fub-host"]
    disegno["fub-disegno"]
    abi["fub-abi"]
    motori["fub-motori"]
    scene["fub-scene"]
    testkit["fub-testkit"]
    vcolor["vectorcraft-color"]
    vdoc["vectorcraft-doc"]
    vengine["vectorcraft-engine"]
    vgeom["vectorcraft-geom"]
    vsvg["vectorcraft-svg"]
    vtext["vectorcraft-text"]
    vtools["vectorcraft-tools"]

    host --> disegno
    disegno --> abi
    disegno --> motori
    disegno --> scene
    disegno --> vcolor
    disegno --> vdoc
    disegno --> vengine
    disegno --> vgeom
    disegno --> vsvg
    disegno --> vtext
    disegno --> vtools
    disegno -.-> testkit
```

Il secondo blocco sono i crate di VectorCraft fra loro, con le due librerie di
craft-libs che il motore prende per percorso.

```mermaid
flowchart LR
    %% @grafo-dipendenze
    %% Il seguito del grafo: i crate di VectorCraft fra loro.

    cdocpath["craft-docpath"]
    cformat["craft-vectorcraft-format"]
    vbrush["vectorcraft-brush"]
    vcad["vectorcraft-cad"]
    vcolor["vectorcraft-color"]
    vdoc["vectorcraft-doc"]
    veffects["vectorcraft-effects"]
    vengine["vectorcraft-engine"]
    vformat["vectorcraft-format"]
    vgeom["vectorcraft-geom"]
    vpathops["vectorcraft-pathops"]
    vrender["vectorcraft-render"]
    vscriptcheck["vectorcraft-scriptcheck"]
    vsvg["vectorcraft-svg"]
    vtext["vectorcraft-text"]
    vthreed["vectorcraft-three-d"]
    vtools["vectorcraft-tools"]
    vtrace["vectorcraft-trace"]

    vbrush --> vcolor
    vbrush --> vdoc
    vbrush --> vgeom
    vcad --> vbrush
    vcad --> vcolor
    vcad --> vdoc
    vcad --> veffects
    vcad --> vgeom
    vcad --> vpathops
    vcad --> vtext
    vdoc --> vcolor
    vdoc --> vgeom
    veffects --> vdoc
    veffects --> vgeom
    veffects --> vpathops
    veffects --> vtext
    veffects --> vthreed
    veffects -.-> vcolor
    vengine --> cdocpath
    vengine --> vbrush
    vengine --> vcad
    vengine --> vcolor
    vengine --> vdoc
    vengine --> veffects
    vengine --> vformat
    vengine --> vgeom
    vengine --> vpathops
    vengine --> vrender
    vengine --> vscriptcheck
    vengine --> vsvg
    vengine --> vtext
    vengine --> vtools
    vengine --> vtrace
    vformat --> cformat
    vformat --> vdoc
    vformat -.-> vgeom
    vpathops --> vgeom
    vrender --> vbrush
    vrender --> vcolor
    vrender --> vdoc
    vrender --> veffects
    vrender --> vgeom
    vrender --> vtext
    vsvg --> cdocpath
    vsvg --> vbrush
    vsvg --> vcolor
    vsvg --> vdoc
    vsvg --> veffects
    vsvg --> vgeom
    vsvg --> vtext
    vtext --> vdoc
    vtext --> vgeom
    vthreed --> vgeom
    vthreed --> vpathops
    vtools --> vbrush
    vtools --> vcolor
    vtools --> vdoc
    vtools --> veffects
    vtools --> vgeom
    vtools --> vpathops
    vtools --> vtext
    vtrace --> vgeom
```

Per l'inchiostro e gli strumenti della superficie vedi [Inchiostro e strumenti](ink-and-tools.md); per le superfici e le sessioni dei documenti [Superfici dell'editor](editor-surfaces.md); per le operazioni che il motore restituisce [le operazioni sulla scena](../reference/scene-operations.md); per lo spazio Completo, con tutte le funzioni del motore, e il disco che il motore non tocca [Il disegno completo](disegno-completo.md) e [il disco](disegno-completo.md#il-disco).
