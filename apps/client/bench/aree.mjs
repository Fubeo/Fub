// **Le aree dell'interfaccia**: di quale area è una scena, e quali aree tocca
// un file. Su una PR i banchi del browser (foto, conformità al prototipo,
// contrasto e tastiera, movimento) guardano soltanto le scene delle aree che
// la PR tocca; su `main`, la notte e a mano le guardano tutte.
//
//     node bench/aree.mjs <file con un percorso per riga>   # tutte | nessuna | a,b
//
// Dicembre 2026: ogni PR dell'interfaccia rifaceva tutte le 594 scene, e nelle
// PR dal 15 al 19 le foto cambiate erano quasi sempre quelle dell'area toccata.
//
// Le due tabelle stanno insieme perché sono la stessa regola vista dai due
// lati. Nel dubbio si guarda tutto: un file del client senza una riga conta
// come condiviso, e una scena senza una riga gira sempre (e `aree.test.ts` è
// rosso finché la riga non c'è). Solo funzioni pure e nessuna dipendenza: il
// job `cosa cambia` della CI lo fa girare senza installare niente.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const AREE = Object.freeze([
  "cornice",
  "impostazioni",
  "lanciatore",
  "nota",
  "base",
  "foglio",
  "documenti",
  "disegno",
  "grafo",
  "pdf",
  "esporta",
  "cronologia",
  "media",
  "kit",
  "telefono",
]);

/// Di quali aree è una scena, dal suo id: la prima riga che combacia. Una
/// scena che mostra un'area dentro un'altra (la scheda di un disegno in una
/// nota) è di tutte e due.
const SCENE_PER_AREA = [
  [/^(mobile-|avvio-telefono$|foglio-telefono$)/, "telefono"],
  [/^kit-documenti$/, "kit documenti"],
  [/^(kit|catalog)(-|$)/, "kit"],
  [/^(menu-riquadro-)?esporta(-|$)/, "esporta"],
  [/^cronologia-/, "cronologia"],
  [/^(grafo-|graph$)/, "grafo"],
  [/^legato-/, "pdf cornice"],
  [/^(pdf-lungo$|nota-pdf|pdf-domanda$)/, "pdf"],
  [/^(photo-|raw(-|$)|craft-)/, "media"],
  [/^schede-pdf-/, "nota pdf"],
  [/^scheda-craft-/, "nota media"],
  [/^scheda-(disegno|lavagna)-/, "nota disegno"],
  [/^scheda-documento-/, "nota documenti"],
  [/^margine-disegno$/, "nota disegno"],
  [/^margine-/, "nota"],
  [/^(schede-|valori-cella-|grafici-|estratti-)/, "nota foglio"],
  [/^(documenti-|document-|docx-|window-)/, "documenti"],
  [/^(foglio-|grid-)/, "foglio"],
  [/^(scorciatoie-disegno|impostazioni-motore)/, "disegno impostazioni"],
  [/^(disegno-|draw-|lavagna|excalidraw-)/, "disegno"],
  [/^base-(nota|slash)/, "nota base"],
  [/^base-/, "base"],
  [/^(settings|prefs)(-|$)/, "impostazioni"],
  [/^(launcher-|compact$)/, "lanciatore"],
  [
    /^(live|formula|blocchi|testata|proprieta|opzioni|relazioni|tipi|diagramma|commenti|slash|promemoria|trasclusione-viva|blocco-sincronizzato|barra|mini-barra|icone|nota|banda)-/,
    "nota",
  ],
  [
    /^(scrittura-a-riposo|reading|conflitto-lettura|source|pagina-del-giorno(-stretta)?|focus|concentration(-writing)?|typewriter|heading-thread|title-rename|save-state|menu-selezione|menu-copia-come|menu-appunti-accesi|menu-testo|menu-link|menu-titolo|riga-dei-suggerimenti(-stretta)?)$/,
    "nota",
  ],
  [
    /^(startup|explore|search|menu|vault-chip|file-nuovo-tipo|menu-(albero|scheda|riquadro|sottomenu).*|albero-.*|activity|toast|notices|tabs|inspector|ispettore-.*|scrivania.*|empty|new-vault-profile|narrow(-drawer)?|confirm(-danger)?|dialog-long|desk|avvio-(attesa|lento|guasto))$/,
    "cornice",
  ],
];

/// Le aree di una scena, o `null` se nessuna riga la nomina: allora gira sempre.
export function areeDellaScena(scene) {
  const riga = SCENE_PER_AREA.find(([modo]) => modo.test(scene.id));
  return riga ? riga[1].split(" ") : null;
}

const TUTTE = "tutte";
const NESSUNA = "nessuna";
/// Un file che nessun banco del browser può vedere.
const NIENTE = "";
/// Un elenco dove ogni area aggiunge le sue righe (il registro dei pezzi del
/// tema, i testi, il finto host, i tipi dell'IPC). Accanto a un file di
/// un'area conta come parte di quell'area: altrimenti quasi ogni PR di
/// un'area rifarebbe tutte le scene per una riga di registro. Da solo non si
/// sa di chi sia, e si guarda tutto.
const ELENCO = "elenco";

/// Di quali aree è un file, dal percorso nel repo: la prima riga che combacia.
/// Ciò che sta sotto `apps/client/` e non ha una riga è condiviso: la cornice,
/// i controlli del kit, il tema di tutti, il moto, lo stato, i banchi stessi.
const FILE_PER_AREA = [
  // Git mette fra virgolette i nomi con caratteri fuori dall'ASCII: illeggibile
  // qui, e nel dubbio si guarda tutto.
  [/^"/, TUTTE],
  // Ciò che i banchi non caricano: le prove, i testi e le copie generate del
  // tema (i loro pezzi stanno in `skin/`, `structure/` e `anatomia/`, e
  // `theme:verify` tiene le copie uguali ai pezzi).
  [/^apps\/client\/.*(\.test\.(ts|mjs)|\.test-data\.ts|\.bench\.ts|\.md)$/, NIENTE],
  [/^apps\/client\/(src|bench)\/(.*\/)?__fixtures__\//, NIENTE],
  [/^apps\/client\/src\/.*(test-support|e2e-support|test-setup|test-wait)\.ts$/, NIENTE],
  [/^apps\/client\/bench\/(webview|gesti|giro)\//, NIENTE],
  [/^apps\/client\/bench\/(giro|interaction|tree|vitest\.ink\.config)\.mjs$/, NIENTE],
  // Gira nel job delle foto, e prova l'avvio.
  [/^apps\/client\/bench\/lampo\.mjs$/, "cornice"],
  [/^apps\/client\/theme\/author\//, NIENTE],
  [/^apps\/client\/src\/theme\/scrittoio\/(skin|structure)\.css$/, NIENTE],
  // I motori fuori dal client: gli altri crate non entrano nella pagina.
  [/^\.github\/workflows\/ci\.yml$/, TUTTE],
  [/^(crates\/fub-docx-wasm|vendor\/(wordcraft|craft-libs))\//, "documenti"],
  [/^\.github\/scripts\/check-docx-wasm\.mjs$/, "documenti"],
  [/^crates\/fub-canvas-(core|wasm)\//, "disegno"],
  [/^(?!apps\/client\/)/, NIENTE],

  // Gli elenchi di tutte le aree.
  [/^apps\/client\/src\/theme\/scrittoio\/(anatomia|(skin|structure)\/order)\.ts$/, ELENCO],
  [/^apps\/client\/src\/editors\/core\/bootstrap\.ts$/, ELENCO],
  [/^apps\/client\/src\/host\//, ELENCO],
  [/^apps\/client\/src\/i18n\/catalog(-(en|it)(-(cornice|esplora|finestra|menu))?)?\.ts$/, ELENCO],
  [/^apps\/client\/src\/(ui|shells\/scrittoio)\/icons\.ts$/, ELENCO],
  [/^apps\/client\/src\/ui\/shell-(ids|keys)\.generated\.ts$/, ELENCO],
  [/^apps\/client\/build\/chunk-cycles\.mjs$/, ELENCO],
  [/^apps\/client\/bench\/scene(\/foto)?\.(mjs|d\.mts)$/, ELENCO],
  [/^apps\/client\/bench\/motion-(choreographies\.mjs|rules\.(mjs|d\.mts))$/, ELENCO],
  [/^apps\/client\/bench\/(fake-(dialog|english|ipc|ipc-(casi|entrata|importazioni|impostazioni|scenografia))|live-fixture|vault-fixture)\.ts$/, ELENCO],

  // Il tema, pezzo per pezzo (`skin/`, `structure/`, `anatomia/`).
  ...[
    [/^(docx|rich|document(-blocks|-icon|-meta|-page)?)$/, "documenti nota"],
    [/^(grid|xlsx|vassoio)$/, "foglio"],
    [/^(draw(-.+)?|exv|canvas|canvas-cards)$/, "disegno"],
    [/^astuccio$/, "disegno pdf"],
    [/^floating-bar(-.+)?$/, "disegno pdf foglio documenti kit"],
    [/^ufficio$/, "foglio documenti kit"],
    [/^kit-colore$/, "disegno foglio documenti kit"],
    [/^(base-bar|base-views|base-window|calendario)$/, "base nota"],
    [/^tabella$/, "nota foglio"],
    [/^graph(-.+)?$/, "grafo"],
    [/^export(-.+)?$/, "esporta"],
    [/^history$/, "cronologia"],
    [/^launcher$/, "lanciatore"],
    [/^settings(-.+)?$/, "impostazioni"],
    [/^pdf$/, "pdf nota"],
    [/^media$/, "media nota"],
    [/^(live-cards|math|diagrams|transclusion|margine|menus-slash|link-card|pane-head)$/, "nota"],
    [/^(welcome|scrivania|jump|search|tab-switcher)$/, "cornice"],
  ].map(([nome, aree]) => [
    new RegExp(`^apps/client/src/theme/scrittoio/(skin|structure|anatomia)/(${nome.source.slice(1, -1)})\\.(css|ts)$`),
    aree,
  ]),

  // I cataloghi dei testi delle singole aree.
  ...[
    ["astuccio", "disegno pdf"],
    ["lavagna", "disegno"],
    ["(barra|margine|tipi|legato)", "nota"],
    ["calendario", "base nota"],
    ["cronologia", "cronologia"],
    ["grafo", "grafo"],
    ["impostazioni(-[a-z]+)?", "impostazioni"],
    ["scorciatoie", "impostazioni"],
    ["pdf", "pdf"],
    ["scrivania", "cornice"],
    ["telefono", "telefono"],
  ].map(([nome, aree]) => [new RegExp(`^apps/client/src/i18n/catalog-(en|it)-${nome}\\.ts$`), aree]),

  // Le superfici, i pezzi che usano e i motori.
  [/^apps\/client\/src\/editors\/grid\//, "foglio"],
  [/^apps\/client\/src\/editors\/core\/grid-mount\.ts$/, "foglio"],
  [/^apps\/client\/src\/editors\/documenti\//, "documenti"],
  [/^apps\/client\/src\/editors\/core\/(documenti-mount|documenti-parti\/[a-z-]+|proof[a-z-]*)\.ts$/, "documenti"],
  [/^apps\/client\/src\/editors\/(canvas|spatial)\//, "disegno"],
  [/^apps\/client\/src\/editors\/core\/drawing-sources\.ts$/, "disegno"],
  [/^apps\/client\/src\/(ink|spatial)\//, "disegno"],
  [/^apps\/client\/src\/editors\/base\//, "base nota"],
  [/^apps\/client\/src\/editors\/pdf\//, "pdf"],
  [/^apps\/client\/src\/editors\/(media|craft)\//, "media nota"],
  [/^apps\/client\/src\/editors\/(text|core\/cards)\//, "nota"],
  [/^apps\/client\/src\/editors\/core\/formula-bar\.ts$/, "nota foglio"],
  [/^apps\/client\/src\/(scrittura|ui\/margin|panels\/slash)\//, "nota"],
  [/^apps\/client\/src\/grafo\//, "grafo"],
  [/^apps\/client\/src\/export\//, "esporta"],
  [/^apps\/client\/src\/tabella\//, "nota foglio"],
  [/^apps\/client\/src\/kit\/(office-bar|ribbon)\//, "foglio documenti kit"],
  [/^apps\/client\/src\/kit\/floating-bar\//, "disegno pdf foglio documenti kit"],
  [/^apps\/client\/src\/(kit\/pen-case\/|ui\/astuccio-testi\.ts$|state\/saved-pens\.ts$)/, "disegno pdf kit"],
  [/^apps\/client\/src\/kit\/color\//, "disegno foglio documenti impostazioni kit"],
  [/^apps\/client\/src\/kit\/options-bar\.ts$/, "disegno"],
  [/^apps\/client\/(public\/fonts\/documenti\/|build\/docx-wasm)/, "documenti"],
  [/^apps\/client\/build\/canvas-wasm/, "disegno"],
  [/^apps\/client\/(document\.html$|src\/shells\/scrittoio\/document\/)/, "documenti"],
  [/^apps\/client\/src\/state\/document-controller-draw\.ts$/, "disegno pdf"],
  [/^apps\/client\/src\/state\/document-controller-export\.ts$/, "esporta"],
  [/^apps\/client\/src\/state\/table-sheet\.ts$/, "nota foglio"],
  [/^apps\/client\/src\/ui\/(calendar|date-field)\.ts$/, "base nota"],
  [/^apps\/client\/src\/shells\/mobile\//, "telefono"],
  [/^apps\/client\/src\/shells\/scrittoio\/mobile\//, "telefono"],
  [/^apps\/client\/src\/shells\/scrittoio\/launcher\//, "lanciatore"],
  [/^apps\/client\/src\/shells\/scrittoio\/(preferences\/|theme-settings-source\.ts$)/, "impostazioni"],
  [/^apps\/client\/src\/shells\/scrittoio\/(jump|tab-switcher)\//, "cornice"],
  [/^apps\/client\/src\/dev\/catalogo\//, "kit"],
  [/^apps\/client\/src\/state\/grid-[a-z-]+\.ts$/, "foglio"],
  [/^apps\/client\/src\/state\/(canvas-intake|board-from-note|drawing-[a-z-]+)\.ts$/, "disegno"],
  [/^apps\/client\/src\/state\/craft-[a-z-]+\.ts$/, "media"],
  [/^apps\/client\/src\/state\/document-(session-package|windows)\.ts$/, "documenti"],
  [/^apps\/client\/src\/panels\/graph[a-z-]*\.ts$/, "grafo"],
  [/^apps\/client\/src\/panels\/settings[a-z.-]*\.(ts|json)$/, "impostazioni"],
  [/^apps\/client\/src\/panels\/(format-bar|mini-bar|selection-bubble|doc-search|document-head)\.ts$/, "nota"],
  [/^apps\/client\/src\/panels\/(about|licences|activity|reminders|quick-switcher|trash|components-page|component-profiles)\.ts$/, "cornice impostazioni"],
  [/^apps\/client\/src\/ui\/(history-[a-z-]+|compare)\.ts$/, "cronologia"],
  [/^apps\/client\/src\/ui\/mermaid[a-z-]*\.ts$/, "nota esporta"],
  [/^apps\/client\/src\/ui\/diagram-menu\.ts$/, "nota"],
  [/^apps\/client\/src\/ui\/desk(-board)?\.ts$/, "cornice"],
  [/^apps\/client\/src\/ui\/onboarding\.ts$/, "cornice"],

  // I banchi stessi: il pezzo di un'area è di quell'area, il palco, i
  // controlli e il finto host sono di tutte.
  [/^apps\/client\/bench\/scene\/(shell-foglio\.mjs|foglio\/)/, "foglio telefono"],
  [/^apps\/client\/bench\/scene\/((shell|gesti)-documenti\.mjs|documenti\/)/, "documenti"],
  [/^apps\/client\/bench\/scene\/(shell|gesti)-disegno\.mjs$/, "disegno"],
  [/^apps\/client\/bench\/scene\/shell-base-griglia\.mjs$/, "base foglio impostazioni"],
  [/^apps\/client\/bench\/scene\/shell-cronologia\.mjs$/, "cronologia"],
  [/^apps\/client\/bench\/scene\/shell-grafo\.mjs$/, "grafo"],
  [/^apps\/client\/bench\/scene\/shell-margine\.mjs$/, "nota disegno"],
  [/^apps\/client\/bench\/scene\/shell-pdf\.mjs$/, "pdf"],
  [/^apps\/client\/bench\/scene\/shell-testata-diagrammi\.mjs$/, "nota"],
  [/^apps\/client\/bench\/scene\/(shell|gesti)-scrittura\.mjs$/, "nota documenti disegno foglio media pdf"],
  [/^apps\/client\/bench\/scene\/shell-lanciatore-avvio\.mjs$/, "lanciatore cornice nota base disegno media"],
  [/^apps\/client\/bench\/scene\/altre-pagine\.mjs$/, "kit telefono documenti"],
  [/^apps\/client\/bench\/(kit|catalog)\.(ts|html)$/, "kit"],
  // Le mappe di conformità portano il nome dell'area nel file (`mappa-xlsx.mjs`,
  // `xlsx.json`, `eccezioni-xlsx.json`, `xlsx/`).
  ...[
    ["xlsx", "foglio"],
    ["documenti", "documenti kit"],
    ["disegno", "disegno"],
    ["grafo", "grafo"],
    ["pdf", "pdf"],
    ["cronologia", "cronologia"],
    ["cornice-lanciatore", "cornice lanciatore"],
    ["cornice", "cornice nota"],
    ["editor", "nota esporta base cornice lanciatore foglio"],
  ].map(([nome, aree]) => [
    new RegExp(`^apps/client/bench/conformita/((mappa|eccezioni)-)?${nome}(-[a-z-]+)?(\\.(mjs|json)$|/)`),
    aree,
  ]),
  [/^apps\/client\/bench\/conformita\/tela\.mjs$/, "grafo"],
  [/^apps\/client\/bench\/(moto-xlsx\/|motion-rules-xlsx|grid-gestures|fake-ipc-(griglia|celle|riquadri)\.)/, "foglio nota"],
  [/^apps\/client\/bench\/(moto-documenti\/|motion-rules-documenti|kit-documenti|fake-ipc-(banco-)?documenti\.)/, "documenti kit"],
  [/^apps\/client\/bench\/(disegno-|fidelity|large|fake-ipc-(disegno|excalidraw)\.)/, "disegno nota"],
  [/^apps\/client\/bench\/(graph-|fake-ipc-grafo\.)/, "grafo"],
  [/^apps\/client\/bench\/pdf-/, "pdf"],
  [/^apps\/client\/bench\/fake-ipc-history\.ts$/, "cronologia"],
  [/^apps\/client\/bench\/(base|calendar)-[a-z-]+\.ts$/, "base nota"],
  [/^apps\/client\/bench\/(photo|raw|craft)-fixture\.ts$/, "media nota"],
];

/// Le aree di un file: `"tutte"`, `"elenco"`, o le aree (nessuna se nessun
/// banco lo vede).
export function areeDelFile(percorso) {
  const riga = FILE_PER_AREA.find(([modo]) => modo.test(percorso));
  if (!riga) return TUTTE;
  return riga[1] === TUTTE || riga[1] === ELENCO ? riga[1] : riga[1].split(" ").filter(Boolean);
}

/// Una foto di riferimento non dice di chi è il cambio: le scrive il runner per
/// le scene delle aree della PR, e una scena può essere di due aree. Conta solo
/// se nessuna delle aree della sua scena è già guardata: una foto invecchiata su
/// `main`, tolta o cambiata a mano, ha così un giro che la guarda.
const FOTO = /^apps\/client\/bench\/baseline\/(.+)-(dark|light)\.png$/;

/// Le aree di una PR dai file che cambia: `tutte`, `nessuna`, o le aree
/// separate da virgole nell'ordine di `AREE`.
export function areeDeiFile(percorsi) {
  const viste = new Set();
  const foto = [];
  let elenchi = false;
  for (const percorso of percorsi) {
    const scena = FOTO.exec(percorso)?.[1];
    if (scena) {
      foto.push({ id: scena });
      continue;
    }
    const aree = areeDelFile(percorso);
    if (aree === TUTTE) return TUTTE;
    if (aree === ELENCO) elenchi = true;
    else for (const area of aree) viste.add(area);
  }
  if (viste.size === 0 && elenchi) return TUTTE;
  for (const scena of foto) {
    const aree = areeDellaScena(scena);
    if (aree === null) return TUTTE;
    if (!aree.some((area) => viste.has(area))) for (const area of aree) viste.add(area);
  }
  return viste.size === 0 ? NESSUNA : AREE.filter((area) => viste.has(area)).join(",");
}

/// Legge `--aree=` dagli argomenti di un banco: `null` è tutte le aree (senza
/// l'opzione, o con `tutte`), `nessuna` è un elenco vuoto. Un nome sconosciuto
/// è un errore: un refuso darebbe un verde su niente.
export function areeDagliArgomenti(argomenti) {
  const valore = argomenti.find((a) => a.startsWith("--aree="))?.slice("--aree=".length);
  if (valore === undefined || valore === TUTTE) return null;
  if (valore === NESSUNA) return [];
  const chieste = valore.split(",").filter(Boolean);
  const ignote = chieste.filter((area) => !AREE.includes(area));
  if (chieste.length === 0 || ignote.length > 0) {
    throw new Error(`--aree=${valore}: vuole «tutte», «nessuna» o alcune di ${AREE.join(", ")}`);
  }
  return chieste;
}

/// Se una scena va guardata per le aree chieste (`null`: tutte, un elenco
/// vuoto: nessuna).
export function nelleAree(scene, chieste) {
  if (chieste === null) return true;
  if (chieste.length === 0) return false;
  const aree = areeDellaScena(scene);
  return aree === null || aree.some((area) => chieste.includes(area));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const elenco = process.argv[2];
  if (!elenco) {
    console.error("uso: node bench/aree.mjs <file con un percorso per riga>");
    process.exit(2);
  }
  console.log(areeDeiFile(readFileSync(elenco, "utf8").split("\n").filter(Boolean)));
}
