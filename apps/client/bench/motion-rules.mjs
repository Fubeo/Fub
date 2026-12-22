// **Le regole del moto, e l'elenco di ciò che si muove**: la parte pura del
// banco del movimento (`motion.mjs`).
//
// Sta a parte per la ragione per cui `graph-heap.mjs` sta a parte da
// `graph-scale.mjs`: qui non c'è né browser né server, e quindi un test può
// leggerla (`motion.test.ts`). Dentro ci sono due cose.
//
// # L'elenco
//
// Una coreografia è un gesto che fa partire un movimento, e il gesto che lo
// disfa. Sta scritta come le scene di `scene.mjs`: da che scena si parte, che
// cosa si preme, come si riconosce l'arrivo. L'elenco è **chiuso**: ogni file
// di `src/shells/scrittoio`, di `src/panels`, di `src/kit`, di `src/editors/documenti`, della griglia e dei Blocchi
// che fa partire una corsa di `moto` è la sorgente di una coreografia, oppure sta in `UNCOVERED` con la sua
// ragione. Lo verifica `motion.test.ts`, perché un movimento nuovo che il banco
// non guarda è un verde che non dice niente.
//
// # Le regole
//
// Sono quelle del §5 del piano, nella forma in cui si possono misurare:
//
// 1. lo stato finale col movimento è, al pixel, quello senza;
// 2. a corsa finita non resta niente: nessuna animazione viva, nessuna
//    proprietà in linea che il moto ridotto non lascia;
// 3. si muovono soltanto `transform` e `opacity` (e le loro proprietà singole),
//    anche fotogramma per fotogramma durante un trascinamento (`perFrame`);
// 4. a metà corsa si può tornare indietro: si arriva dove si era, e niente
//    riparte da zero;
// 5. un'uscita (una coreografia con `exit`) finisce entro `EXIT_LIMIT_MS`:
//    chi chiude ha già deciso, e ciò che se ne va non lo fa aspettare.
//
// Qui stanno i confronti; le misure le prende `motion.mjs` nel browser.

/// Le proprietà che una corsa può toccare. È la regola 3, ed è una costante
/// perché allargarla sia una decisione che si legge in un diff.
export const ALLOWED = Object.freeze(["transform", "opacity", "translate", "scale", "rotate"]);

/// Quanto può durare un'uscita, ritardo compreso (ms). È la regola 5.
export const EXIT_LIMIT_MS = 140;

/// Le opzioni di Chromium di questo banco, oltre a quelle di tutti.
///
/// `--disable-partial-raster`: le regole 1 e 4 confrontano due scatti al pixel,
/// arrivati per strade diverse. Col raster parziale Chromium, quando una
/// tessera cambia solo in parte (l'immagine che esce lascia scoperta la pagina
/// sotto), rifà solo il rettangolo toccato sopra la tessera di prima, e
/// l'antialiasing di ciò che quel rettangolo taglia può uscire di qualche
/// livello diverso da come esce rifatto intero. Le Preferenze fallivano così
/// la regola 4 circa una volta su quattro per un pixel solo, sempre lo stesso
/// (l'angolo della prima lettera del titolo della nota, 94 contro 96 su 255),
/// che nessuna corsa aveva mosso; col raster intero, 0 su 16. La regola resta
/// al pixel: si toglie la strada dallo scatto, non la tolleranza dal confronto.
export const BROWSER_ARGS = Object.freeze(["--disable-partial-raster"]);

/// Le corse di un'uscita che durano più di `limit`, ritardo compreso. `runs`
/// sono `{ target, pseudo, duration, delay }` delle corse partite col gesto
/// che disfa.
export function longExits(runs, limit = EXIT_LIMIT_MS) {
  return runs
    .map((run) => ({ target: `${run.target}${run.pseudo ?? ""}`, length: run.delay + run.duration }))
    .filter((run) => run.length > limit);
}

/// Ciò che un fotogramma chiave porta di suo e non è una proprietà animata.
const SERVICE = new Set(["offset", "easing", "composite", "computed-offset"]);

/// Le proprietà che ridipingono senza rimisurare: i colori e le ombre. Non
/// sono ammesse, ma dirle a parte distingue una transizione di colore della
/// pelle da un'animazione di geometria.
const PAINT = /^(color|background-color|background|border(-(top|right|bottom|left|block|inline)(-(start|end))?)?-color|border-color|outline-color|box-shadow|text-shadow|fill|stroke|text-decoration-color|caret-color|column-rule-color|accent-color)$/;

/// Le transizioni di sola pittura che vengono dal prototipo approvato della
/// cornice e che la regola 3 lascia passare: il colore della pelle di un
/// pulsante sotto il puntatore, non il moto della coreografia. Ognuna ha il
/// bersaglio (la fine del percorso dell'elemento), le proprietà e il motivo.
export const PROTOTYPE_PAINT = Object.freeze([
  Object.freeze({
    target: /^#(?:open-help|open-settings|toggle-light|win-min|win-max|win-close)$|button\.rail-btn[^ ]*(?::nth-child\(\d+\))?$/,
    properties: Object.freeze(["background-color", "color"]),
    motivo:
      "i bottoni del binario e i controlli della finestra prendono fondo e inchiostro in 120 ms al passaggio, come `.rail-btn` e `.titlebar-btn` del prototipo (simulatore, frame.css righe 12 e 53)",
  }),
  Object.freeze({
    target: /button\.cm-fub-block-grip(?::nth-child\(\d+\))?$/,
    properties: Object.freeze(["background-color", "color"]),
    motivo:
      "la maniglia dei blocchi prende fondo e colore in 120 ms al passaggio e alla pressione, come `.gutter .grip` del prototipo (PLAN-ui/editor.html, righe 854-855)",
  }),
  Object.freeze({
    target: /^#slash-option-\d+ > span\.kit-tile-icon(?::nth-child\(\d+\))?$/,
    properties: Object.freeze(["background-color", "box-shadow", "color"]),
    motivo:
      "la tessera rapida del «/» accesa passa dal vassoio all'accento in 100 ms (fondo, anello e inchiostro), come `.sl-q .ti` del prototipo (PLAN-ui/editor.html, righe 799-801)",
  }),
  Object.freeze({
    target: /button\.kit-row[^ ]* > span\.(?:kit-row-icon\.menu-icon|menu-label)(?::nth-child\(\d+\))?$/,
    properties: Object.freeze(["color"]),
    motivo:
      "nome e figura della voce del menu cambiano colore in 120 ms quando la voce si accende, come `.m-i .lb` e `.m-i .ic` del prototipo dell'editor (PLAN-ui/editor.html, righe 1220 e 1274)",
  }),
  Object.freeze({
    target: /div\.menu-glide(?::nth-child\(\d+\))?$/,
    properties: Object.freeze(["background-color"]),
    motivo:
      "la pastiglia del menu cambia tinta in 120 ms passando a una voce pericolosa, come `.m-hl` del prototipo dell'editor (PLAN-ui/editor.html, righe 1271-1272)",
  }),
  Object.freeze({
    target: /(?:button\.kit-tile\.menu-quick[^ ]*(?: > span\.kit-tile-icon(?::nth-child\(\d+\))? > svg(?::nth-child\(\d+\))?)?|div\.menu-clipboard-glide(?::nth-child\(\d+\))?)$/,
    properties: Object.freeze(["color", "background-color", "box-shadow"]),
    motivo:
      "nella barra degli appunti la parte e la sua figura cambiano colore in 140 ms, e la linguetta si fa d'accento in 140 ms, come `.m-t`, `.m-t .ti` e `.m-thl` del prototipo dell'editor (PLAN-ui/editor.html, righe 1319-1324)",
  }),
  Object.freeze({
    target: /\.tb-add(?:\.[\w-]+)?(?::nth-child\(\d+\))?$/,
    properties: Object.freeze(["background-color"]),
    motivo:
      "le barre «aggiungi una riga» e «aggiungi una colonna» della tabella prendono il velo del passaggio in 120 ms, come `.tg-add` del prototipo (PLAN-ui/editor.html, righe 875 e 896)",
  }),
  Object.freeze({
    target: /\.tb-(?:letter|rowhead)(?:\.[\w-]+)?(?::nth-child\(\d+\))?(?:::before)?$/,
    properties: Object.freeze(["color", "background-color"]),
    motivo:
      "le lettere e i numeri della tabella prendono fondo e inchiostro in 100 ms al passaggio e alla scelta, e i numeri compaiono col colore in 120 ms, come `.tg .gr-let span` e `.gr-num` del prototipo (PLAN-ui/editor.html, righe 714 e 871)",
  }),
  Object.freeze({
    target: /\.base-kanban-column(?:\.[\w-]+)?(?::nth-child\(\d+\))?$/,
    properties: Object.freeze(["box-shadow"]),
    motivo:
      "la corsia della bacheca sotto una scheda trascinata prende il bordo d'accento in 120 ms, come `.lane` del prototipo (PLAN-ui/editor.html, righe 422-423)",
  }),
  Object.freeze({
    target: /\.base-cal-day(?:\.[\w-]+)?(?::nth-child\(\d+\))?$/,
    properties: Object.freeze(["background-color"]),
    motivo:
      "il giorno del calendario sotto una nota trascinata prende il velo d'accento in 120 ms, come `.cal > div` del prototipo (PLAN-ui/editor.html, righe 431 e 437)",
  }),
  Object.freeze({
    target: /button\.cm-fub-mx-tile(?:\.[\w-]+)?(?::nth-child\(\d+\))?$/,
    properties: Object.freeze(["background-color"]),
    motivo:
      "il simbolo della tavolozza delle formule prende il velo in 100 ms al passaggio, come `.mx-s` del prototipo (PLAN-ui/editor.html, riga 999)",
  }),
  Object.freeze({
    target: /div\.export-slot(?:\.[\w-]+)?(?::nth-child\(\d+\))?$|\.export-page(?:\.[\w-]+)?(?::nth-child\(\d+\))? > /,
    properties: Object.freeze(["background-color", "color", "border-color", "fill", "stroke"]),
    motivo:
      "il foglio e la pagina dello spazio «Esporta in PDF» cambiano colore in 200 ms quando cambia un colore della carta o dell'inchiostro, come `.px-pg *, .px-slot` del prototipo (PLAN-ui/editor.html, riga 1066)",
  }),
  Object.freeze({
    target: /button\.gb\.of-b(?:\.[\w-]+)?(?::nth-child\(\d+\))?$/,
    properties: Object.freeze(["background-color", "color"]),
    motivo:
      "il bottone della barra di un file cambia fondo e colore in un passo di stato, al passaggio e quando il comando si accende o si spegne, come `.gb` del simulatore (fub-simulatore.html, riga 862)",
  }),
  Object.freeze({
    target: /button\.of-opt(?:\.[\w-]+)?(?::nth-child\(\d+\))?$/,
    properties: Object.freeze(["background-color"]),
    motivo:
      "la voce di un riquadro del vassoio prende il velo del passaggio in un passo di stato, come `.of-opt` del simulatore (fub-simulatore.html, riga 2939)",
  }),
  Object.freeze({
    target: /button\.mtab(?:\.[\w-]+)?(?::nth-child\(\d+\))?$/,
    properties: Object.freeze(["background-color", "color"]),
    motivo:
      "la scheda del margine cambia fondo e colore in un passo di stato, anche quando cambia la luce, come `.mtabs .mtab` del simulatore (fub-simulatore.html, riga 624)",
  }),
  Object.freeze({
    target: /button\.box-grip(?:\.[\w-]+)?(?::nth-child\(\d+\))?$/,
    properties: Object.freeze(["background-color", "color"]),
    motivo:
      "la maniglia del riquadro del margine cambia fondo e colore in 120 ms, anche quando cambia la luce, come `.box-grip` del simulatore (fub-simulatore.html, riga 650)",
  }),
  Object.freeze({
    target: /i\.box-size(?::nth-child\(\d+\))?(?:::(?:before|after))?$/,
    properties: Object.freeze(["background-color"]),
    motivo:
      "il filo e la presa del bordo di un riquadro del margine cambiano colore in un passo di stato, anche quando cambia la luce, come `.box-size::before` e `::after` del simulatore (margin.css, righe 79 e 82)",
  }),
  Object.freeze({
    target: /div\.history-row(?:\.[\w-]+)?(?::nth-child\(\d+\))?$/,
    properties: Object.freeze(["background-color", "color"]),
    motivo:
      "la riga della cronologia cambia fondo e colore in un passo di stato, anche quando cambia la luce, come `.hrow` del simulatore (fub-simulatore.html, riga 826)",
  }),
  Object.freeze({
    target: /details\.ui-section(?:\.[\w-]+)?(?::nth-child\(\d+\))? > summary(?::nth-child\(\d+\))?$/,
    properties: Object.freeze(["color"]),
    motivo:
      "il titolo di una sezione che si piega cambia colore in un passo di stato, come `.sec.fold` del simulatore (fub-simulatore.html, riga 429)",
  }),
  Object.freeze({
    target: /button\.xl-st(?:\.[\w-]+)?(?::nth-child\(\d+\))?$/,
    properties: Object.freeze(["color"]),
    motivo:
      "la linguetta del piede del foglio cambia colore in un passo di stato quando la si sceglie, come `.xl-st` del simulatore (fub-simulatore.html, riga 3330)",
  }),
  Object.freeze({
    target: /^#brand-menu$/,
    properties: Object.freeze(["background-color"]),
    motivo:
      "il marchio che apre il menu di Fub prende il fondo in un passo di stato, come `.brand-mark` del simulatore (fub-simulatore.html, riga 203)",
  }),
  Object.freeze({
    target: /(?:^#vault-chip|span\.pill-title(?::nth-child\(\d+\))?|button\.pill(?:\.[\w-]+)?(?::nth-child\(\d+\))?|button\.rail-btn(?:\.[\w-]+)?(?::nth-child\(\d+\))?)$/,
    properties: Object.freeze(["color", "background-color"]),
    motivo:
      "in concentrazione la barra del titolo e il binario si attenuano in 360 ms e tornano pieni al passaggio, come `.app[data-focus-mode] #topbar` e `.rail` del simulatore (fub-simulatore.html, righe 372-373); l'app li attenua nei colori invece che col velo a .35, che porterebbe il nome del vault sotto 3:1 (`skin/frame.css`)",
  }),
  Object.freeze({
    target: /button\.of-tab(?::nth-child\(\d+\))?$/,
    properties: Object.freeze(["color"]),
    motivo:
      "la linguetta di una sezione della barra d'ufficio prende l'inchiostro in 90 ms quando si sceglie o si lascia, come `.of-tab` del simulatore (office.css, riga 14: `transition: color var(--state)`)",
  }),
  Object.freeze({
    target: /label\.[\w.-]*switch[\w.-]*(?::nth-child\(\d+\))? > input(?::nth-child\(\d+\))?$/,
    properties: Object.freeze(["background-color"]),
    motivo:
      "il binario dell'interruttore passa al colore d'accento in 160 ms, come `.tog i` del simulatore (fub-simulatore.html, riga 993)",
  }),
  Object.freeze({
    target: /button\.tog(?::nth-child\(\d+\))?(?: > i(?::nth-child\(\d+\))?)?$/,
    properties: Object.freeze(["background-color"]),
    motivo:
      "l'interruttore del riquadro dello zoom prende il velo del passaggio in 90 ms e il suo binario l'accento in 160 ms, come `.of-zoom .tog` e `.tog i` del simulatore (PLAN-ui/src/office.css, riga 99; graph.css, riga 140)",
  }),
  Object.freeze({
    target: /div\.dx-paper(?::nth-child\(\d+\))?$/,
    properties: Object.freeze(["background-color"]),
    motivo:
      "cambiando modo cambia l'aspetto della carta, e la pagina del documento passa dal bianco del file alla carta del tema in 180 ms, come `.dx-paper` del prototipo (PLAN-ui/src/docx.css, riga 16)",
  }),
  Object.freeze({
    target: /button\.dx-bub(?::nth-child\(\d+\))?$/,
    properties: Object.freeze(["background-color"]),
    motivo:
      "la bolla di un commento è tinta sulla carta, e cambiando modo segue il suo fondo in un passo di stato, come `.dx-bub` del prototipo (PLAN-ui/src/docx.css: `transition: … background var(--state)`)",
  }),
]);

/// Se una transizione CSS di sola pittura su `target` è una di
/// `PROTOTYPE_PAINT`. Vale solo per le transizioni CSS: una scrittura in linea
/// a ogni fotogramma resta estranea.
export function prototypePaint(kind, target, property) {
  if (kind !== "transizione CSS") return false;
  return PROTOTYPE_PAINT.some((entry) => entry.target.test(target) && entry.properties.includes(property));
}

/// Il nome di una proprietà come lo scrive il CSS: i fotogrammi chiave la
/// danno in `camelCase`, gli eventi delle transizioni col trattino.
export function cssName(name) {
  if (name.startsWith("--")) return name;
  return name.replace(/^css(?=[A-Z])/, "").replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`).replace(/^-/, "");
}

/// A che famiglia appartiene una proprietà: ammessa, di sola pittura, o di
/// geometria (tutto il resto: ciò che non si conosce costa come un layout).
export function family(name) {
  const css = cssName(name);
  if (ALLOWED.includes(css)) return "allowed";
  return PAINT.test(css) ? "paint" : "layout";
}

/// Le proprietà di un elenco di nomi che la regola 3 non ammette, in ordine e
/// senza doppioni. I nomi di servizio dei fotogrammi chiave non contano.
export function foreignProperties(names) {
  const found = new Set();
  for (const name of names) {
    const css = cssName(name);
    if (SERVICE.has(css) || ALLOWED.includes(css)) continue;
    found.add(css);
  }
  return [...found].sort();
}

/// Da quanti fotogrammi di fila una proprietà in linea cambiata durante un
/// gesto è scritta «a ogni fotogramma» (regola 3). Uno è un cambio di stato
/// (il posto del blocco in mano che scatta al vicino dopo); due di fila, col
/// puntatore che avanza di pochi px per fotogramma, è un ciclo che la scrive.
export const FRAME_STREAK = 2;

/// Le scritture in linea di un gesto che la regola 3 non ammette: le
/// proprietà estranee cambiate in almeno `FRAME_STREAK` fotogrammi di fila.
/// `entries` sono `{ target, property, frames }`, con `frames` la fila più
/// lunga di quella proprietà su quell'elemento.
export function perFrame(entries, streak = FRAME_STREAK) {
  return entries.filter((entry) => entry.frames >= streak && foreignProperties([entry.property]).length > 0);
}

/// Lo stesso, da fotogrammi chiave: ogni chiave di ogni fotogramma.
export function foreignInKeyframes(keyframes) {
  const names = [];
  for (const frame of keyframes) names.push(...Object.keys(frame ?? {}));
  return foreignProperties(names);
}

/// La scala neutra che CodeMirror scrive da sé sui suoi strati (`.cm-layer`:
/// selezione, cursore). Quando misura l'editor dentro un antenato scalato,
/// come il riquadro durante la cascata d'avvio, compensa la scala sugli strati
/// e, a scala finita, ci lascia `scale(1, 1)`: non sposta niente, e non è del
/// moto. Vale solo per l'ultimo elemento del percorso e solo per la scala 1.
export function editorLayerIdentity(entry) {
  const last = entry.path.split(" > ").at(-1) ?? "";
  return (
    entry.property === "transform" &&
    /(^|\.)cm-layer(\.|:|$)/.test(last) &&
    /^scale\(\s*1(\s*,\s*1)?\s*\)$/.test(entry.value.trim())
  );
}

/// Ciò che il movimento ha lasciato in linea e il moto ridotto no (regola 2).
/// Le due liste sono `{ path, property, value }` degli stessi elementi nelle due
/// pagine, a riposo. Conta anche un valore diverso: è un altro stato finale.
/// La scala neutra degli strati di CodeMirror non conta (`editorLayerIdentity`).
/// Non conta nemmeno ciò che la pagina col movimento aveva già in linea, uguale,
/// prima del gesto (`before`): non l'ha scritto il gesto, e la pagina ferma può
/// non averlo ancora solo perché è arrivata a «pronta» un attimo prima. È il
/// caso della luce delle schede del margine, che `createGlider` mette come stato
/// quando il margine si monta, senza che il gesto la tocchi.
export function residue(moving, still, before = []) {
  const kept = new Map(still.map((entry) => [`${entry.path}\n${entry.property}`, entry.value.trim()]));
  const had = new Map(before.map((entry) => [`${entry.path}\n${entry.property}`, entry.value.trim()]));
  const left = [];
  for (const entry of moving) {
    const key = `${entry.path}\n${entry.property}`;
    const value = entry.value.trim();
    if (kept.get(key) === value) continue;
    if (had.get(key) === value) continue;
    if (editorLayerIdentity(entry)) continue;
    left.push({ ...entry, value, still: kept.has(key) ? kept.get(key) : null });
  }
  return left;
}

/// Quanto può differire un riquadro dalla sua continuazione senza essere un
/// salto: l'arrotondamento di un rettangolo misurato, non un fotogramma.
export const CONTINUITY = Object.freeze({ px: 1.5, opacity: 0.03 });

/// Quanto dista un riquadro da un altro: il lato che si è spostato di più e la
/// differenza di opacità.
function distance(a, b) {
  const px = Math.max(
    Math.abs(a.left - b.left),
    Math.abs(a.top - b.top),
    Math.abs(a.left + a.width - (b.left + b.width)),
    Math.abs(a.top + a.height - (b.top + b.height)),
  );
  return { px, opacity: Math.abs(a.opacity - b.opacity) };
}

/// Un riquadro arrotondato, per il rapporto.
const shape = (box) => ({
  left: Math.round(box.left * 10) / 10,
  top: Math.round(box.top * 10) / 10,
  width: Math.round(box.width * 10) / 10,
  height: Math.round(box.height * 10) / 10,
  opacity: Math.round(box.opacity * 1000) / 1000,
});

/// Se il salto all'inversione di `key` è uno di quelli che la coreografia
/// dichiara venire dal prototipo approvato (`prototypeJumps`: un'espressione
/// sul percorso dell'elemento e il motivo). Un salto così c'è a ogni gesto, non
/// solo all'inversione: è il disegno, non una corsa ripartita da zero.
export function prototypeJump(choreography, key) {
  return (choreography.prototypeJumps ?? []).some((entry) => entry.target.test(key));
}

/// I salti all'inversione (regola 4). `before` sono i riquadri di ciò che si
/// stava muovendo un attimo prima del gesto, `after` quelli di ciò che si vede
/// subito dopo, allo stesso istante. Ogni riquadro di prima deve proseguire in
/// uno di dopo: lo stesso elemento, o l'immagine che ne ha preso il posto. Uno
/// che non prosegue è una corsa ripartita da zero, o sparita.
export function jumps(before, after, tolerance = CONTINUITY) {
  const found = [];
  for (const box of before) {
    let nearest = null;
    for (const candidate of after) {
      const gap = distance(box, candidate);
      const within = gap.px <= tolerance.px && gap.opacity <= tolerance.opacity;
      const better =
        !nearest || (within && !nearest.within) || (within === nearest.within && gap.px + gap.opacity * 100 < nearest.px + nearest.opacity * 100);
      if (better) nearest = { ...gap, within, key: candidate.key, box: candidate };
    }
    if (nearest?.within) continue;
    found.push({
      key: box.key,
      px: nearest ? Math.round(nearest.px * 100) / 100 : null,
      opacity: nearest ? Math.round(nearest.opacity * 1000) / 1000 : null,
      nearest: nearest?.key ?? null,
      was: shape(box),
      is: nearest ? shape(nearest.box) : null,
    });
  }
  return found;
}

/// L'istante di «metà corsa» (ms): la metà della corsa più breve fra quelle
/// vive, così a quell'istante sono ancora tutte in viaggio, portata a un
/// numero intero di fotogrammi. Senza corse (un valore a molla non ne ha) vale
/// `fallback`.
export function midpoint(lengths, fallback = 50) {
  const frame = 1000 / 60;
  const alive = lengths.filter((length) => length > 0);
  const half = alive.length > 0 ? Math.min(...alive) / 2 : fallback;
  return Math.max(1, Math.round(half / frame)) * frame;
}

/// La pagina è a riposo quando non ha corse vive di `moto`, né animazioni o
/// transizioni CSS partite col gesto, né elementi in attesa (`data-pending`),
/// e ha raggiunto lo stato della coreografia.
export function atRest(state, arrived = true) {
  return state.active === 0 && state.live.length === 0 && !state.pending && arrived;
}

// I gesti e le coreografie stanno in `motion-choreographies.mjs`; quelle del
// documento e del foglio, un file per area, in `motion-rules-documenti.mjs` e
// `motion-rules-xlsx.mjs`.
import * as cornice from "./motion-choreographies.mjs";
import * as documenti from "./motion-rules-documenti.mjs";
import * as xlsx from "./motion-rules-xlsx.mjs";

export const CHOREOGRAPHIES = [cornice, documenti, xlsx].flatMap((m) => m.CHOREOGRAPHIES);
export const UNCOVERED = [cornice, documenti, xlsx].flatMap((m) => m.UNCOVERED);
