import { searchForWorkspaceRoot, type Rollup } from "vite";
import { configDefaults, defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import { readdirSync, realpathSync } from "node:fs";
import { canvasWasm } from "./build/canvas-wasm.mjs";
import { docxWasm } from "./build/docx-wasm.mjs";
import { completoBoundaries, completoChunk, completoPreload } from "./build/completo-chunks.mjs";
import { SKIN_GROUP_TARGET, skinGroups } from "./build/skin-split.mjs";
import { WeightedSequencer } from "./build/test-parts.mjs";
import { chunkCycles, newChunkCycles } from "./build/chunk-cycles.mjs";

/// Le prove col modulo vero del motore dei documenti: vedi `test.exclude`.
const WITH_DOCX_WASM = Boolean(process.env.FUB_DOCX_WASM);
const CHUNK_BUDGET = 500_000;

/// Le famiglie del Disegno completo, una cartella ciascuna
/// (`src/editors/spatial/completo/famiglie/<id>/`): ognuna è il suo chunk
/// `drawing-fam-<id>` (`build/completo-chunks.mjs`).
const COMPLETO_FAMILIES = readdirSync(new URL("./src/editors/spatial/completo/famiglie/", import.meta.url), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
// Il parser upstream arriva già precompilato: resta separato e solo lazy.
const MERMAID_PARSER_BUDGET = 700_000;

/// I moduli virtuali dei gruppi della pelle: come si importano e come li
/// nomina Rollup una volta risolti.
const SKIN_GROUP_PREFIX = "virtual:fub-skin-group/";
const SKIN_GROUP = /^virtual:fub-skin-group\/\d+$/;
const SKIN_GROUP_RESOLVED = /^\0virtual:fub-skin-group\/(\d+)$/;
/// I gruppi dell'ultima pelle trasformata, che `load` serve ai moduli
/// virtuali. Il modulo della pelle è uno solo per build.
let skinGroupTexts: string[] = [];

/// Il file del build con i chunk che ogni pagina carica all'avvio: sta in
/// `dist/`, accanto a ciò che descrive, e non nel repository.
const STARTUP_FILE = "startup-chunks.json";

/// Il file del build con i chunk di ogni pezzo di `NOT_AT_STARTUP`, all'avvio
/// o no, con i moduli che li portano: il banco WebView (C1) controlla che
/// nessuno arrivi nella WebView vera, all'avvio o aprendo una nota.
const SWITCHABLE_FILE = "switchable-chunks.json";

/// Ciò che un componente spento non deve portare nella WebView, e che quindi
/// non si carica all'avvio di nessuna pagina: il lettore PDF, la lavagna, i
/// disegni, i documenti e i fogli arrivano soltanto con un `import()` quando il loro componente è
/// acceso e si apre un loro file (piano K2, D-1).
const NOT_AT_STARTUP: readonly { readonly what: string; readonly chunk?: RegExp; readonly module?: RegExp }[] = [
  { what: "pdfjs", module: /\/node_modules\/pdfjs-dist\// },
  // La nuova vista PDF arriva con un `import()` da `COMPONENT_EDITORS[UI_MEDIA]`
  // solo quando il componente `fub.pdf` è acceso e si apre un PDF (T12).
  { what: "editors/pdf", module: /\/src\/editors\/pdf\// },
  { what: "editors/canvas", module: /\/src\/editors\/canvas\// },
  // L'ospite delle schede (il contratto, le specie e la porta per scrivere
  // dentro una scheda): arriva con la lavagna, e `document-controller.ts`
  // carica la porta con un `import()` al primo uso.
  { what: "editors/core/cards", module: /\/src\/editors\/core\/cards\// },
  { what: "drawing-*", chunk: /^drawing-/ },
  { what: "editors/spatial", module: /\/src\/editors\/spatial\// },
  // Dei documenti la superficie, che porta l'editor: il nome dei loro formati
  // (`package-format.ts`) serve alla shell, e le miniature vanno senza di lei.
  { what: "editors/documenti", module: /\/src\/editors\/documenti\/surface\.ts/ },
  { what: "editors/grid", module: /\/src\/editors\/grid\// },
];

/// I chunk che la resa delle note (`markdown-render`) e il renderer delle
/// viste (`ui-views`) possono importare: i runtime e le grammatiche sotto di
/// loro, i chunk condivisi che Rollup nomina da un loro modulo (`icons`,
/// `strings`; `pop-enter` è quello del moto, delle figure e dei
/// suggerimenti, che prende il nome dall'entrata dei pannelli), i menu (`menu`,
/// con la sua regola) e loro due.
const UNDER_THE_RENDER: ReadonlySet<string> = new Set([
  "editor-runtime",
  "markdown-grammar",
  "text-engine",
  "icons",
  "pop-enter",
  "strings",
  "menu",
  "markdown-render",
  "html-entities",
  "ui-views",
]);

/// I chunk che i gesti di formato della Live (`markdown-format`) possono
/// importare: quelli sotto la resa e le discussioni dei commenti (`threads`,
/// che Rollup nomina dal primo modulo).
const UNDER_THE_FORMAT: ReadonlySet<string> = new Set([...UNDER_THE_RENDER, "threads"]);

/// I chunk che il renderer delle viste (`ui-views`) può importare: quelli
/// sotto la resa e i due che il campo data delle viste (`ui/date-field.ts`)
/// usa per il calendario, la vita dei suoi ascoltatori (`lifetime`) e il
/// riquadro che si apre (`popover`). Sono foglie: non importano niente di
/// questo elenco che li riporti qui.
const UNDER_THE_VIEWS: ReadonlySet<string> = new Set([...UNDER_THE_RENDER, "lifetime", "popover"]);

/// Un id di modulo detto a partire dal client: `src/...` o `node_modules/...`.
function shortId(id: string): string {
  const clean = id.replace(/\?.*$/, "");
  const at = clean.search(/\/(src|node_modules)\//);
  return at >= 0 ? clean.slice(at + 1) : clean;
}

/// Scrive l'insieme dei chunk di ogni pagina che si carica all'avvio (gli
/// import statici a partire dalla pagina, non gli `import()`), e si ferma se
/// dentro c'è qualcosa di `NOT_AT_STARTUP`: nomina il chunk, la catena dalla
/// pagina e il primo modulo fuori dal pezzo vietato che lo importa.
function reportStartup(context: Rollup.PluginContext, bundle: Rollup.OutputBundle): void {
  const startup: Record<string, { file: string; chunks: { file: string; name: string; bytes: number }[] }> = {};
  const problems: string[] = [];
  for (const entry of Object.values(bundle)) {
    if (entry.type !== "chunk" || !entry.isEntry) continue;
    // In ampiezza, così la catena che si stampa è la più corta.
    const via = new Map<string, string | null>([[entry.fileName, null]]);
    const queue = [entry.fileName];
    for (let i = 0; i < queue.length; i++) {
      const chunk = bundle[queue[i]!];
      if (chunk?.type !== "chunk") continue;
      for (const next of chunk.imports) {
        if (via.has(next) || bundle[next]?.type !== "chunk") continue;
        via.set(next, queue[i]!);
        queue.push(next);
      }
    }
    const chunks = queue.map((file) => bundle[file]).filter((chunk): chunk is Rollup.OutputChunk => chunk?.type === "chunk");
    startup[entry.name] = {
      file: entry.fileName,
      chunks: chunks.map((chunk) => ({ file: chunk.fileName, name: chunk.name, bytes: Buffer.byteLength(chunk.code, "utf8") })),
    };
    for (const chunk of chunks) {
      for (const rule of NOT_AT_STARTUP) {
        const modules = Object.keys(chunk.modules).filter((id) => rule.module?.test(id));
        if (!rule.chunk?.test(chunk.name) && modules.length === 0) continue;
        const chain: string[] = [];
        for (let file: string | null | undefined = chunk.fileName; file; file = via.get(file)) chain.unshift(file);
        // Chi lo tira dentro: un modulo che importa staticamente un modulo
        // del pezzo vietato senza esserne parte.
        let culprit = "";
        for (const id of modules.length ? modules : Object.keys(chunk.modules)) {
          const importer = context.getModuleInfo(id)?.importers.find((other) => !rule.module?.test(other));
          if (importer) {
            culprit = `, importato da ${shortId(importer)} (${shortId(id)})`;
            break;
          }
        }
        problems.push(`${entry.name}: il chunk ${chunk.fileName} si carica all'avvio e contiene ${rule.what}${culprit}; catena: ${chain.join(" → ")}`);
      }
    }
  }
  context.emitFile({ type: "asset", fileName: STARTUP_FILE, source: `${JSON.stringify(startup, null, 2)}\n` });
  // Per ogni pezzo, i chunk che lo contengono e i moduli suoi che ci stanno:
  // il banco li nomina quando uno arriva nella WebView.
  const switchable: Record<string, Record<string, string[]>> = {};
  for (const rule of NOT_AT_STARTUP) {
    const files: Record<string, string[]> = {};
    for (const chunk of Object.values(bundle)) {
      if (chunk.type !== "chunk") continue;
      const modules = Object.keys(chunk.modules).filter((id) => rule.module?.test(id)).map(shortId).sort();
      if (rule.chunk?.test(chunk.name) || modules.length) files[chunk.fileName] = modules;
    }
    switchable[rule.what] = Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)));
  }
  context.emitFile({ type: "asset", fileName: SWITCHABLE_FILE, source: `${JSON.stringify(switchable, null, 2)}\n` });
  if (problems.length) {
    context.error(`un componente che si può spegnere arriva all'avvio:\n${problems.join("\n")}`);
  }
}

// Config allineata a Tauri: porta fissa 1420, niente clear screen.
export default defineConfig({
  clearScreen: false,
  plugins: [
    // Il nucleo della lavagna in WebAssembly, compilato da cargo a ogni build
    // (`build/canvas-wasm.mjs`): serve Rust col bersaglio
    // wasm32-unknown-unknown.
    canvasWasm(),
    // Il motore dei documenti (WordCraft e il suo ponte), solo quando qualcuno
    // importa il suo modulo virtuale: lo importa il worker dei documenti
    // (`editors/documenti/engine/worker.ts`). Qui serve al server di sviluppo;
    // nella build lo compila il plugin dei worker, sotto.
    docxWasm(),
    {
    // La pelle composta arriva come testo (`?raw`), e Vite non minimizza il
    // testo: commenti e rientri, che documentano i pezzi, nel bundle pesavano
    // come regole. Nella build si tolgono con gli spazi che non contano
    // (`build/skin-minify.mjs`, con le regole identiche provate dal suo test);
    // in sviluppo e al banco la pelle resta quella scritta.
    // Minimizzata, la pelle sta comunque in un modulo solo, che Rollup non
    // divide: la si taglia ai confini fra i suoi pezzi in gruppi di circa
    // `SKIN_GROUP_TARGET` byte (`build/skin-split.mjs`), ognuno un modulo
    // virtuale col suo chunk. Il modulo della pelle li importa staticamente e
    // li rimette insieme: il testo è lo stesso, byte per byte, e arriva
    // all'avvio come prima.
    name: "skin-minify",
    apply: "build",
    resolveId(source) {
      return SKIN_GROUP.test(source) ? `\0${source}` : null;
    },
    load(id) {
      const group = SKIN_GROUP_RESOLVED.exec(id);
      if (!group) return null;
      const text = skinGroupTexts[Number(group[1])];
      if (text === undefined) this.error(`${id}: la pelle non ha questo gruppo`);
      return { code: `export default ${JSON.stringify(text)};`, map: null };
    },
    transform(code, id) {
      if (!/\/src\/theme\/scrittoio\/skin\.css\?raw$/.test(id)) return null;
      const match = /^export default (".*");?\s*$/s.exec(code);
      if (!match) this.error(`${id}: il testo della pelle non ha più la forma di \`?raw\``);
      skinGroupTexts = skinGroups(JSON.parse(match[1]!) as string, SKIN_GROUP_TARGET).map((group) => group.text);
      const names = skinGroupTexts.map((_, index) => `group${index}`);
      return {
        code: [
          ...names.map((name, index) => `import ${name} from "${SKIN_GROUP_PREFIX}${index}";`),
          `export default ${names.join(" + ")};`,
          "",
        ].join("\n"),
        map: null,
      };
    },
  },
  // I confini del Disegno completo: fuori da `completo/` solo un `import()`
  // del suo ingresso, nessuna famiglia nei file di un'altra, e ogni modulo
  // nel chunk della sua regola.
  completoBoundaries(COMPLETO_FAMILIES),
  {
    name: "bundle-size-budgets",
    apply: "build",
    generateBundle: {
      // Dopo la riscrittura degli import e dei preload di Vite: byte finali.
      order: "post",
      handler(_options, bundle) {
        // Un ciclo statico fra chunk può far leggere un valore prima che
        // esista, e l'app non parte (`build/chunk-cycles.mjs`).
        const chunkImports = new Map<string, string[]>();
        for (const chunk of Object.values(bundle)) if (chunk.type === "chunk") chunkImports.set(chunk.fileName, chunk.imports);
        const cycles = newChunkCycles(chunkCycles(chunkImports, (file) => (bundle[file] as Rollup.OutputChunk).name));
        if (cycles.length) {
          this.error(`chunk legati da un ciclo di import statici: ${cycles.map((group) => group.join(" ↔ ")).join("; ")}; il modulo che condividono va in un chunk chiuso verso il basso (\`manualChunks\`)`);
        }
        const eager = new Set<string>();
        const visit = (name: string): void => {
          const chunk = bundle[name];
          if (eager.has(name) || chunk?.type !== "chunk") return;
          eager.add(name);
          for (const dependency of chunk.imports) visit(dependency);
        };
        for (const chunk of Object.values(bundle)) {
          if (chunk.type === "chunk" && chunk.isEntry) visit(chunk.fileName);
        }
        reportStartup(this, bundle);
        // Vero se dal chunk `from` si arriva, per import statici, a un chunk
        // che si chiama `name`.
        const reaches = (from: string, name: string): boolean => {
          const seen = new Set<string>();
          const walk = (fileName: string): boolean => {
            const chunk = bundle[fileName];
            if (seen.has(fileName) || chunk?.type !== "chunk") return false;
            seen.add(fileName);
            return chunk.imports.some((dependency) => {
              const next = bundle[dependency];
              return (next?.type === "chunk" && next.name === name) || walk(dependency);
            });
          };
          return walk(from);
        };
        for (const chunk of Object.values(bundle)) {
          if (chunk.type !== "chunk") continue;
          const modules = Object.keys(chunk.modules);
          let parserModules = 0;
          for (const id of modules) {
            if (id.includes("/node_modules/@mermaid-js/parser/")) parserModules++;
          }
          const parser = parserModules > 0 && parserModules === modules.length;
          if (parserModules > 0 && eager.has(chunk.fileName)) {
            this.error(`${chunk.fileName}: il parser Mermaid deve restare fuori dal caricamento iniziale`);
          }
          // I chunk dei disegni stanno sotto la superficie: lei li importa, e
          // nessuno di loro la importa, nemmeno attraverso un altro. Un ciclo
          // fra chunk si carica, ma l'ordine in cui i moduli partono non è più
          // quello del codice.
          if (chunk.name.startsWith("drawing-") && reaches(chunk.fileName, "surface")) {
            this.error(`${chunk.fileName}: un chunk dei disegni non importa la superficie`);
          }
          // I commenti delle note stanno sotto il chunk condiviso che li
          // importa: tornare a sé per import statici vuol dire un loro modulo
          // che importa qualcosa rimasto lì, e un ciclo fra chunk.
          if (chunk.name === "markdown-comments" && reaches(chunk.fileName, "markdown-comments")) {
            this.error(`${chunk.fileName}: i commenti delle note importano un chunk che li importa; un loro modulo importa qualcosa fuori dalla loro regola in \`manualChunks\``);
          }
          // La resa delle note, il renderer delle viste e i gesti di formato
          // stanno sotto il ponte dei documenti e importano soltanto i chunk
          // sotto di loro.
          // Un chunk nuovo fra i loro import vuol dire un modulo che importano
          // e che la loro regola in `manualChunks` non nomina: Rollup lo ha
          // estratto a parte (all'avvio, un file in più) o lo ha lasciato nel
          // ponte (un ciclo). Va aggiunto alla regola. Se invece un chunk
          // condiviso ha soltanto cambiato nome, va cambiato qui.
          const expected = chunk.name === "markdown-render"
            ? UNDER_THE_RENDER
            : chunk.name === "ui-views" ? UNDER_THE_VIEWS
            : chunk.name === "markdown-format" ? UNDER_THE_FORMAT : undefined;
          if (expected) {
            const strays = chunk.imports
              .map((file) => bundle[file])
              .filter((next): next is Rollup.OutputChunk => next?.type === "chunk" && !expected.has(next.name));
            if (strays.length) {
              this.error(`${chunk.fileName}: ${chunk.name} importa ${strays.map((next) => next.fileName).join(", ")}, fuori dai chunk attesi (${[...expected].join(", ")}); un modulo che importa manca dalla sua regola in \`manualChunks\``);
            }
          }
          const limit = parser ? MERMAID_PARSER_BUDGET : CHUNK_BUDGET;
          const bytes = Buffer.byteLength(chunk.code, "utf8");
          if (bytes > limit) {
            this.error(`${chunk.fileName}: ${bytes} byte superano il budget di ${limit} byte`);
          }
        }
      },
    },
  }],
  server: {
    port: 1420,
    strictPort: true,
    fs: {
      // I modelli di «Nuovo disegno» stanno nel crate che li distribuisce, e
      // la galleria ne mostra le anteprime: oltre al client, il server serve
      // quella cartella e nient'altro del repository.
      allow: [
        searchForWorkspaceRoot(process.cwd()),
        ...(() => {
          try {
            return [realpathSync(fileURLToPath(new URL("./node_modules", import.meta.url)))];
          } catch {
            return [];
          }
        })(),
        fileURLToPath(new URL("../../crates/fub-features/templates", import.meta.url)),
        // Sotto Vitest, anche gli altri disegni del corpus che
        // `src/editors/spatial/corpus-open.test.ts` apre: quelli di altri
        // programmi e l'icona del clipper. Il server di sviluppo non li serve.
        ...(process.env.VITEST
          ? [
              fileURLToPath(new URL("../../crates/fub-scene/tests/corpus", import.meta.url)),
              fileURLToPath(new URL("../clipper/icons", import.meta.url)),
              // Le forme del logo (D26): `src/ui/marcuzzo.test.ts` tiene le
              // copie del client uguali ai file.
              fileURLToPath(new URL("../../assets/logo", import.meta.url)),
              // I documenti del banco dell'editor Word, che il finto host
              // (`bench/fake-ipc-banco-documenti.ts`) importa.
              fileURLToPath(new URL("../../crates/fub-format-rich/tests/corpus/banco", import.meta.url)),
              // Le voci del vassoio del foglio e i loro comandi
              // (`vassoio.tsv`), che `src/editors/grid/vassoio/vassoio.test.ts`
              // confronta col vassoio: la cartella, perché Vite confronta col
              // `?raw` attaccato.
              fileURLToPath(new URL("../../crates/fub-format-xlsx/tests/fixtures", import.meta.url)),
            ]
          : []),
      ],
    },
  },
  // Il worker che disegna le pagine dei PDF (`pdf-render-worker.ts`) nasce
  // `type: "module"` e carica il worker di pdf.js con un `import()`: un modulo
  // anche nel build, come in sviluppo. Il worker dei documenti importa il
  // motore (`virtual:fub-docx-wasm`): i worker hanno una build loro, con i
  // loro plugin, e l'asset del modulo esce da lì.
  worker: { format: "es", plugins: () => [docxWasm()] },
  build: {
    target: "es2021",
    outDir: "dist",
    emptyOutDir: true,
    // L'avviso generico copre il tetto massimo; il plugin applica anche
    // il limite ordinario più stretto e vieta il parser nel percorso eager.
    chunkSizeWarningLimit: MERMAID_PARSER_BUDGET / 1000,
    // Una famiglia del Disegno completo lascia il suo `modulepreload`, che il
    // banco WebView legge (`completoPreload`).
    modulePreload: { resolveDependencies: (filename, deps) => completoPreload(filename, deps) },
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("./index.html", import.meta.url)),
        document: fileURLToPath(new URL("./document.html", import.meta.url)),
        mobile: fileURLToPath(new URL("./mobile.html", import.meta.url)),
      },
      // Un nome riesportato da un modulo che sta in ciclo con chi lo esporta,
      // finiti in chunk diversi, può essere letto prima di esistere: Rollup
      // lo dice soltanto con un avviso, qui ferma la build. Chi importa punta
      // al modulo che esporta (`ui/intents.ts`, `panels/trash.ts`).
      onwarn(warning, warn) {
        if (warning.code === "CYCLIC_CROSS_CHUNK_REEXPORT") throw new Error(warning.message);
        warn(warning);
      },
      output: {
        // Confini riusabili, non fasce di byte. I linguaggi e i diagrammi
        // opzionali restano separati: non finiscono nel runtime iniziale.
        onlyExplicitManualChunks: true,
        manualChunks(id) {
          // Il Disegno completo: l'ingresso, l'indice e una famiglia per
          // chunk, che arrivano solo quando servono (`build/completo-chunks.mjs`).
          const completo = completoChunk(id);
          if (completo) return completo;
          if (/\/node_modules\/@codemirror\/(state|view|language|commands|autocomplete|search|lint)\//.test(id)) {
            return "editor-runtime";
          }
          // Vim è una libreria a sé, grossa e con un'altra cadenza: da sola
          // resta in cache quando cambia la shell, e non gonfia il chunk
          // condiviso dalle tre finestre.
          if (/\/node_modules\/@replit\/codemirror-vim(-core)?\//.test(id)) return "editor-vim";
          // L'indice dei linguaggi dei blocchi di codice è una libreria a sé:
          // una tabella di import differiti, che cambia con le sue versioni e
          // non con la shell.
          if (/\/node_modules\/@codemirror\/language-data\//.test(id)) return "editor-languages";
          if (/\/node_modules\/@lezer\/(common|lr|highlight)\//.test(id)) return "parser-runtime";
          if (/\/node_modules\/(@codemirror\/lang-|@lezer\/)(markdown|html|css|javascript)\//.test(id)) {
            return "markdown-grammar";
          }
          // Il sanificatore del CSS dei temi, con PostCSS: lo usano il caricatore
          // dei temi e gli snippet, non l'editor dei documenti. Cambia col
          // vocabolario della pelle, e da solo non pesa sul chunk dei documenti.
          // Le frasi con le parti in codice (`ui/prose.ts`), senza import:
          // le usano le Impostazioni, la palette, il lanciatore e la
          // ricerca. In un chunk suo, chiuso verso il basso, non lega le
          // Impostazioni alla ricerca in un ciclo (`build/chunk-cycles.mjs`).
          if (/\/src\/ui\/prose\.ts$/.test(id)) return "prose";
          if (/\/src\/ui\/sanitize-css\.ts$|\/node_modules\/(postcss|nanoid|picocolors|source-map-js)\//.test(id)) return "css-sanitizer";
          // I comandi del foglio: il catalogo con le sue parole, il modulo che
          // chiede i parametri, il perché di un comando spento e l'esito. Li usano
          // il motore della griglia, il vassoio e le finestre. Chiusi verso il basso: del foglio importano
          // solo sé stessi (dal motore soltanto tipi). Senza un nome loro
          // finivano in un chunk estratto, in ciclo col motore.
          if (
            /\/src\/editors\/grid\/((motivi|risultato)\.ts|(catalogo|risultati)\.generated\.json)$/.test(id) ||
            /\/src\/editors\/grid\/(palette\/(commands|form|strings|strings\/[a-z]+)|dialogs\/(result|strings|fields))\.ts$/.test(id)
          ) {
            return "grid-commands";
          }
          // Le spiegazioni italiane delle funzioni del foglio: 50 kB che
          // servono solo a chi usa Fub in italiano, quando scrive una formula
          // (`functionTexts`). Senza la loro regola entravano nel motore.
          if (/\/src\/editors\/grid\/funzioni-italiano\.ts$/.test(id)) return "grid-functions-it";
          // Il foglio di calcolo: il motore della griglia, la cartella, la
          // pittura delle celle e i suoi oggetti. Cambia col foglio, non con
          // la shell; la barra multifunzione e le finestre restano differite.
          // L'elenco delle funzioni conosciute lo legge solo `funzioni.ts`:
          // sta con lui.
          if (/\/src\/editors\/grid\/([^/]+\.ts|funzioni\.generated\.json)$/.test(id)) return "grid-editor";
          // La Tabella: tasti, selezione, comandi, appunti, cornice e moto
          // delle tabelle, comuni alle note, ai documenti e ai fogli. Cambia
          // coi gesti delle tabelle, non con l'editor che la monta, e da sola
          // non pesa sul chunk dei documenti.
          if (/\/src\/tabella\//.test(id)) return "tabella";
          // Il pannello delle impostazioni, con la pagina dei componenti, le
          // informazioni e la rinomina del vault: cambia con le impostazioni,
          // non con l'editor o la ricerca, e da solo non pesa sul chunk che
          // questi condividono. Con loro le parole delle preferenze del
          // motore (`settings-motore.generated.json`), che legge soltanto la
          // pagina del motore: senza la regola finivano nel chunk condiviso
          // della shell, oltre la soglia.
          if (/\/src\/panels\/((settings[^/]*|components-page|about|vault-rename)\.ts|settings-motore\.generated\.json)$/.test(id)) return "settings-panel";
          if (/\/src\/shells\/scrittoio\/preferences\/(anteprima|scene)\//.test(id)) return "settings-panel";
          // I campi dei moduli del kit (`kit/form.ts` con il campo di testo, il
          // campo numerico e le quantità che legge): li usano le impostazioni
          // del motore, le finestre dei disegni e i dialoghi. Nel chunk
          // condiviso della shell legavano le impostazioni a quel chunk, che
          // le importa, in un ciclo. Chiusi verso il basso: importano solo
          // l'accessibilità, le icone, la vita degli ascoltatori e l'IME.
          if (/\/src\/kit\/(form|field|number-field|quantity)\.ts$/.test(id)) return "form-kit";
          // Il formato dei disegni e la sua pittura: il modello, la lettura,
          // le operazioni e il tratto a mano libera. Cambiano col formato, non
          // con l'editor che ci lavora sopra, e non dipendono da lui.
          if (/\/src\/editors\/spatial\/(scene\/|painter\/|ink\/|number\.ts$)|\/node_modules\/perfect-freehand\//.test(id)) {
            return "drawing-scene";
          }
          // La curva della pressione e lo stabilizzatore della penna: non
          // importano niente, e la griglia dei disegni li legge al
          // caricamento. Senza una regola finivano nel chunk automatico
          // `styles`, in ciclo con `drawing-commands`: la lavagna non si
          // apriva più («Cannot access … before initialization»).
          if (/\/src\/ink\/input\/(pressure|stabilizer)\.ts$/.test(id)) return "ink-input";
          // La geometria dei disegni senza DOM: i nodi dei tracciati, la
          // spina dei tratti, le forme e il loro riconoscimento, le aree
          // booleane, lo scostamento, la semplificazione, la Curvatura, i
          // tagli e il profilo dello spessore variabile. Dipendono soltanto
          // dal formato, e gli strumenti dell'editor le usano.
          if (/\/src\/editors\/spatial\/tools\/(nodes|spine|fit|shapes|recognize|boolean|offset|simplify|curvature|cut|profile)\.ts$/.test(id)) {
            return "drawing-geometry";
          }
          // I fogli di stile dei disegni: leggerli, la loro cascata e lo stile
          // che resta a ciò che un comando sposta. Seguono CSS, non l'editor
          // che li chiama, e dipendono soltanto dal formato.
          if (/\/src\/editors\/spatial\/tools\/(stylesheet|selectors|cascade|styled)\.ts$/.test(id)) {
            return "drawing-styles";
          }
          // I comandi dei disegni senza DOM: l'indice degli oggetti che gli
          // strumenti toccano, con la parte che se ne vede e i pezzi dei gruppi
          // riscritti dal motore, e ciò che fa di
          // una scelta dei passi sul documento: disporre, il contorno,
          // l'aspetto, i tracciati, le trasformazioni, le booleane, i tagli,
          // lo spessore variabile, i livelli, la selezione avanzata, il gruppo
          // di un ricalco, il testo a pezzi del campo in cui si scrive, i suoi
          // a capo con la misura dei caratteri, il testo su tracciato, le
          // tavole, i campioni, le sfumature, le punte delle linee, il
          // ritaglio delle immagini, le maschere, gli effetti, le campiture,
          // i motivi, i connettori e le etichette nelle forme, con ciò che
          // il seguito delle une e degli altri ha in comune, le ripetizioni
          // e la simmetria della penna.
          // Con loro ciò che i pannelli leggono senza DOM: copiare e
          // incollare, la cronologia, il controllo dell'accessibilità e la
          // descrizione del disegno, gli attributi e le misure con le unità,
          // le scelte dell'export.
          // E gli aiuti degli strumenti senza DOM: la cornice di
          // trasformazione, le forme coi parametri, il contagocce, le guide
          // intelligenti e la griglia; le librerie di simboli, i nodi di
          // Bézier, dove va la barra della selezione e l'ordine cambiato.
          // E le risorse, i simboli, l'albero dei riquadri, le forme dei
          // ritagli e gli stili: senza una regola Rollup li metteva nel chunk
          // `styles`, in ciclo con questo.
          // Dipendono dal formato e dalla geometria, e l'editor li chiama.
          if (/\/src\/editors\/spatial\/(tools\/(hit|hit\/[a-z-]+|body-pieces|clips|edit|palette|arrange|outline|transform|topath|look|look\/[a-z-]+|apply|inkshape|paths|width|combine|nodable|scissors|builder|place|layers|selecting|naming|trace-ops|rich|wrap|measure|text-path|boards|swatches|gradients|tips|crop|masks|effects|hatches|patterns|connectors|connector-ops|connector-copies|label-hosts|labels|follow|repeat-ops|symmetry|clipboard|clipboard\/[a-z-]+|history|audit|attributes|quantity|export-plan|frame|reshape|eyedropper|guides|grid|symbol-library|symbol-libraries|bezier|bar|order-changes|resources|symbols|box-tree|clip-shapes|styles)|describe)\.ts$/.test(id)) {
            return "drawing-commands";
          }
          // I pannelli dei disegni: le proprietà coi loro campi e coi colori
          // del documento, la sfumatura, la campitura, gli effetti e il
          // connettore, gli oggetti, le tavole, la cronologia, l'accessibilità,
          // l'ispettore degli attributi, la finestra «Esporta», le forme e i
          // simboli, con la finestra dell'aggiornamento di un simbolo, la
          // finestra di «Rendi modificabile», le finestre «Penna e dita»,
          // «Personalizza la barra…» e «Guide», il menu radiale, la nota di
          // un'annotazione, i suggerimenti sotto il foglio e il campo dove si
          // scrive un testo; le righe comuni dei pannelli, i segni degli
          // oggetti e il campo a passi (senza regola Rollup li metteva in
          // un chunk con `hand-controls`, in ciclo con questo);
          // con loro le finestre a moduli e l'elenco dei tasti, che soltanto
          // i disegni aprono.
          // Sono DOM attorno al foglio, che l'editor e la superficie montano e
          // che leggono i comandi; non dipendono dall'editor, e cambiano con
          // la loro interfaccia.
          if (/\/src\/editors\/spatial\/tools\/(properties|swatches-panel|gradient-panel|hatch-panel|effects-panel|connector-panel|objects|boards-panel|history-panel|accessibility-panel|inspector|export-dialog|library-panel|symbols-panel|symbol-update-dialog|editable-dialog|fields|touch-dialog|toolbar-dialog|guide-dialog|radial|note|suggestions|text-field|panel-rows|object-signs|number-step)\.ts$/.test(id) || /\/src\/ui\/form-dialog\.ts$/.test(id)) {
            return "drawing-panels";
          }
          // Le cromature dell'editor e i suoi installatori più grossi: si
          // chiamano soltanto al montaggio, nessuno lavora mentre il modulo si
          // valuta, e da soli tengono `surface` sotto la soglia.
          // Con loro «Tutto per questa scelta», che apre un foglio della cornice
          // (`chrome/fogli.ts`): da solo finiva nel chunk della barra fluttuante,
          // in ciclo con questo.
          if (/\/src\/editors\/spatial\/(tools\/editor\/(chrome\/[a-z-]+|curvature-tool|image-commands|selection-commands|tree)|chrome\/tutto-per)\.ts$/.test(id)) {
            return "drawing-editor-parts";
          }
          // I controlli del kit che le superfici condividono: il selettore e il
          // pozzo del colore, il campo numerico con le unità, la scelta del
          // carattere, la colonna degli strumenti e la barra delle opzioni. Li
          // usano il disegno e, domani, i documenti e il foglio: non sono
          // dell'editor che li monta. Qui anche le tavolozze d'ufficio col
          // loro schiarimento notturno (`office-bar/palettes.ts`), che leggono
          // i documenti e il piede del foglio: in un chunk suo Rollup ci
          // fondeva moduli del foglio, in ciclo con `grid-editor`.
          if (/\/src\/kit\/(color\/|number-field\.ts$|quantity\.ts$|font-picker\.ts$|tool-rail\.ts$|options-bar\.ts$|office-bar\/palettes\.ts$)/.test(id)) {
            return "kit-controls";
          }
          // La pelle composta è testo, come il catalogo delle stringhe: cresce
          // con ogni superficie, e dentro la serie ne consumava tutto il
          // margine. La leggono la serie e la finestra del documento. Il
          // modulo che la rimette insieme sta col primo gruppo; ogni altro
          // gruppo ha il suo chunk (`theme-skin-2`, `theme-skin-3`, …).
          if (/\/src\/theme\/scrittoio\/skin\.css\?raw$/.test(id)) return "theme-skin";
          const skinGroup = SKIN_GROUP_RESOLVED.exec(id);
          if (skinGroup) return skinGroup[1] === "0" ? "theme-skin" : `theme-skin-${Number(skinGroup[1]) + 1}`;
          // La serie che la shell monta: ricetta, fogli, pelle, e i conti del
          // colore che la ricetta usa.
          if (/\/src\/theme\/(scrittoio\/|contrast(?:-fixture)?\.ts$|oklch\.ts$)/.test(id)) {
            return "theme-series";
          }
          // Il catalogo delle stringhe è testo, cresce con ogni superficie e
          // lo leggono tutte le finestre: senza un nome suo finisce nel chunk
          // condiviso più grosso e ne consuma il margine a ogni frase nuova.
          // Le parti per area (`catalog-it-*.ts`) stanno nello stesso chunk.
          if (/\/src\/i18n\/catalog(?:-it-[a-z-]+)?\.ts$/.test(id)) return "shell-strings";
          // L'inglese ha il suo, con le sue parti (`catalog-en-*.ts`): le due
          // lingue insieme passavano il budget.
          if (/\/src\/i18n\/catalog-en(?:-[a-z-]+)?\.ts$/.test(id)) return "shell-strings-en";
          // Il motore del testo con i suoi pezzi, il tema che legge, gli
          // appunti delle tabelle, la regola di `<!-- pagina -->` (la Live e
          // l'esportazione in PDF) e il diario della griglia: li usano la
          // shell e la finestra del documento fin dall'avvio. Senza un nome
          // suo, da quando i fogli arrivano soltanto con un `import()`,
          // Rollup li fondeva nel chunk del ponte dei documenti, oltre la
          // soglia.
          if (
            /\/src\/editors\/text\/(engine|line-breaks|theme|phrases|history-footprints|smart-lists|properties-display|live-reveal|paste-html|indent-guides|soft-cursor)\.ts$/.test(id) ||
            /\/src\/theme\/(theme|loader|options|snippets|diagram-style|content-look)\.ts$/.test(id) ||
            /\/src\/(rules\/offsets|rules\/page-break|editors\/core\/tsv|tabella\/clipboard|tabella\/selection|state\/grid-journal)\.ts$/.test(id)
          ) {
            return "text-engine";
          }
          // La tabella delle entità nominate di HTML, che `link-syntax` usa
          // per sciogliere `&nome;` senza DOM: dati generati da una copia
          // della specifica, che cambiano soltanto quando la si riscarica.
          // Da sola resta in cache quando cambia la resa.
          if (/\/src\/editors\/text\/profiles\/markdown\/html-entities\.generated\.ts$/.test(id)) return "html-entities";
          // La resa della Lettura: dal Markdown all'HTML dei blocchi e delle
          // righe, con la grammatica che legge (note a piè di pagina, link,
          // ripiegabili, indice, testate dei callout, commenti `%%` e CriticMarkup),
          // i valori di cella nel testo (T53: la Lettura li rende come testo),
          // la sintassi del vault, le proprietà in testa alla nota,
          // il sanificatore dell'HTML e le stringhe del profilo. La usano la
          // Live, la stampa, la copia in HTML e le anteprime; cambia con la
          // resa, non con i gesti dell'editor, e da sola non pesa sul chunk
          // del ponte dei documenti.
          // L'elenco è chiuso verso il basso: ogni modulo che questi importano
          // e che starebbe nel ponte sta qui. Uno lasciato fuori, con
          // `onlyExplicitManualChunks`, finirebbe in un chunk estratto a parte
          // o farebbe un ciclo fra questo chunk e il ponte: il plugin
          // `bundle-size-budgets` ferma la build in tutti e due i casi
          // (`UNDER_THE_RENDER`).
          if (/\/src\/editors\/text\/profiles\/markdown\/(render|render-inline|frontmatter-range|strings|grammar|link-syntax|details|toc|callout-head|cell-value|comments\/syntax|comments\/hidden|comments\/strings|trailing-anchor)\.ts$|\/src\/rules\/syntax(\.generated)?\.ts$|\/src\/ui\/sanitize\.ts$/.test(id)) {
            return "markdown-render";
          }
          // Le discussioni dei commenti nella Live (il margine, il riquadro, il
          // filo, il loro modello): la superficie Markdown le monta, ma
          // cambiano con i commenti e non con l'editor, e da sole tengono il
          // chunk condiviso della shell sotto il budget. La sintassi sta nella
          // resa, qui sopra; i pezzi che usano anche la finestra del documento
          // (`threads`, `copy`, `mask`, `source`) restano dove li mette Rollup,
          // così quella finestra non si porta dietro le discussioni. Chiuse
          // verso il basso: nessuna importa un modulo che starebbe nel chunk
          // condiviso, e il plugin `bundle-size-budgets` ferma la build se il
          // chunk entra in un ciclo.
          if (/\/src\/editors\/text\/profiles\/markdown\/comments\/(discussions|margin|inspector|thread|resolve|author|model|notice|link|count|spot)\.ts$|\/src\/editors\/text\/profiles\/markdown\/(note-facts|reading-blocks)\.ts$/.test(id)) {
            return "markdown-comments";
          }
          // Il renderer delle viste dichiarative (`UiNode`) con il suo
          // riconciliatore, i `ns` che sa disegnare e i piccoli aiuti che
          // importa: la specie di un file, le caselle delle scelte
          // (`node-tick`), i tipi dei trascinamenti, i tasti
          // delle linguette, le icone delle pagine, il confronto dei payload
          // (`kit/json-equal`, che usa anche l'editor ricco). Lo montano la
          // shell, i pannelli e la resa delle note; cambia col protocollo delle
          // viste, non con l'editor. Chiuso verso il basso come la resa.
          // I menu (`ui/menu.ts` con la sua entrata, la ricerca, le note, le voci tenute,
          // il segno della pagina, la scelta della figura che `menu.ts`
          // riesporta, e le righe, i riquadri e le etichette del
          // kit che dispone): li aprono la shell, i pannelli e le viste. Senza
          // regola Rollup li metteva in un chunk condiviso che nominava dal
          // primo modulo, e il nome cambiava quando ci finiva altro (le modalità
          // dell'editor di testo, la voce che si apre): la guardia delle viste
          // e della resa, che lo ammette per nome, non lo riconosceva più.
          if (/\/src\/ui\/(menu|menu-enter|menu-note|menu-keep|menu-search|page-mark|icon-picker)\.ts$|\/src\/kit\/(row|tile|group-label)\.ts$/.test(id)) return "menu";
          if (/\/src\/ui\/(node|node-tick|node-controls|format-kind|drag-types|custom|tab-keys|date-field|disclosure)\.ts$|\/src\/state\/(page-icons|dates|locale)\.ts$|\/src\/kit\/json-equal\.ts$|\/src\/editors\/text\/profiles\/markdown\/(dates|day-calendar)\.ts$/.test(id)) return "ui-views";
          // L'ospite dei diagrammi Mermaid (`ui/mermaid.ts`): carica la
          // libreria con un `import()`, disegna, apre il menu e l'anteprima.
          // Lo montano la shell e la Live; cambia coi diagrammi, non con
          // l'editor, e da solo tiene il chunk del ponte dei documenti sotto
          // il budget. Chiuso verso il basso: ciò che importa sta nei chunk
          // condivisi, e `lazy-part`, che usano anche le note e i media, sta
          // nel chunk che Rollup gli estrae a parte, non nel ponte.
          if (/\/src\/ui\/mermaid\.ts$/.test(id)) return "diagram-host";
          // Le tabelle Markdown: il modello (`table-model.ts`: legge e
          // riscrive la tabella, ordina e passa a TSV) e la griglia
          // (`table-grid.ts`: selezione, menu e appunti delle celle). Li usano
          // la Live, i grafici e «Trasforma in foglio»; cambiano col formato e
          // coi gesti delle tabelle, non con l'editor, e da soli tengono il
          // ponte dei documenti sotto il budget. Chiusi verso il basso:
          // importano soltanto moduli che stanno nei loro chunk (`tabella/`,
          // `ui/`, le stringhe), nessuno del ponte. Con loro sta la regola che
          // mette un testo dentro un commento (`comments/hide.ts`): importa
          // solo il modello, e la griglia importa lei.
          if (/\/src\/editors\/text\/profiles\/markdown\/(table-(model|grid)|comments\/hide)\.ts$/.test(id)) return "markdown-tables";
          // I gesti di formato in riga della Live (`format-toggle.ts`:
          // grassetto, corsivo, apice… come in Word), la coppia vuota che
          // aprono (`empty-pair.ts`), le righe che non portano un formato
          // (`text-parts.ts`), i segni che valgono un pezzo solo
          // (`hidden-units.ts`, `format-atoms.ts`), i prefissi delle righe (`block-prefix.ts`)
          // e gli elementi che contengono il cursore,
          // cioè i pulsanti «premuti» (`cursor-elements.ts`, che chiede a
          // `parser.ts` se un segno sta nel codice). Li montano la
          // superficie Markdown e i suoi comandi fin dall'apertura, con un
          // import statico: il chunk arriva insieme al ponte, non dopo.
          // Cambiano coi gesti di formato, non col ponte, e da soli lo tengono
          // sotto il budget. Chiusi verso il basso: importano soltanto
          // CodeMirror, la grammatica, la resa, i commenti e la sintassi, che
          // stanno nei loro chunk; il plugin `bundle-size-budgets` ferma la
          // build se importano un chunk fuori da `UNDER_THE_FORMAT`.
          if (/\/src\/editors\/text\/profiles\/markdown\/(format-toggle|text-parts|hidden-units|format-atoms|block-prefix|empty-pair|cursor-elements|parser)\.ts$/.test(id)) return "markdown-format";
          // La disposizione dei riquadri e delle schede (`state/layout.ts`):
          // il modello che la shell salva e rilegge, letto da quasi ogni
          // pannello, anche da quelli che si caricano dopo. Cambia con la
          // disposizione, non con la shell, e da sola tiene il chunk condiviso
          // della shell (`search`) sotto il budget. Chiusa verso il basso:
          // importa soltanto le stringhe, lo stato e l'aspetto del contenuto,
          // che stanno nei loro chunk, nessuno di `search`.
          if (/\/src\/state\/layout\.ts$/.test(id)) return "shell-layout";
          // Il moto dei blocchi della nota (`blocks/motion.ts`): le molle e le
          // transizioni con cui i blocchi si spostano, si aprono e si chiudono.
          // Cambia coi gesti dei blocchi, non con la shell, e da solo tiene il
          // chunk condiviso della shell (`search`) sotto il budget. Chiuso
          // verso il basso: nessuno dei moduli che importa sta in `search`.
          if (/\/src\/editors\/text\/profiles\/markdown\/blocks\/motion\.ts$/.test(id)) return "block-motion";
          // Le frasi dei rapporti d'importazione e d'esportazione, nelle due
          // lingue (`ui/transfer-notes.ts` col catalogo generato): le leggono
          // solo il pannello delle attività e i dialoghi dei trasferimenti.
          // Cambiano coi rapporti di Rust, non con la shell, e da sole tengono
          // il chunk condiviso sotto il budget. Chiuse verso il basso: leggono
          // solo le parole dell'interfaccia (`strings`).
          if (/\/src\/ui\/transfer-notes(\.ts|\.generated\.json)$/.test(id)) return "transfer-notes";
          // La palette dei comandi, con le sue forme, i suoi campi e la lista che
          // si scorre coi tasti. Cambia con la palette, non con le superfici dei
          // documenti: nel chunk che condivideva con loro (`intents`) lo portava
          // oltre la soglia. Chiusa verso il basso: di quel chunk importa solo
          // sé stessa.
          if (/\/src\/(ui\/(palette|palette-shapes|palette-plan|path-fields|primary-views|list-step)|state\/slash)\.ts$/.test(id)) return "palette";
          // Il centro attività (`panels/activity.ts`): i lavori in corso, lo
          // storico e gli artefatti. Cambia coi lavori e i trasferimenti, non
          // con la shell, e da solo tiene il chunk condiviso (`search`) sotto
          // il budget. Chiuso verso il basso: importa soltanto moduli che
          // stanno nei loro chunk (`shell-shared`, `transfer-notes`, `host`,
          // `state`, `strings`, `notify`, `a11y`).
          // Il margine destro, il calendario, la Scrivania e il kit del
          // sollevamento (`ui/margin/`, `ui/calendar.ts`, `ui/desk-board.ts`,
          // `ui/lift.ts`): cambiano con la cornice del margine e da soli tengono
          // il chunk condiviso della shell (`search`) sotto il budget. Con la
          // Scrivania stanno il passaggio da un disegno al successivo
          // (`desk-redraw.ts`, che usa `lift`) e le figure delle note
          // (`note-figure.ts`, che prende il foglio da `margin/icons.ts` e che
          // `desk-board.ts` importa): fuori di qui `note-figure` finiva in un
          // chunk suo, legato a questo da un ciclo.
          if (/\/src\/ui\/(lift|calendar|desk-board|desk-redraw|note-figure|margin\/[a-z-]+)\.ts$/.test(id)) return "margin-desk";
          if (/\/src\/panels\/activity\.ts$/.test(id)) return "activity";
          // Ciò che la shell divide con le Impostazioni e la pagina dei
          // componenti: la cartella dei temi, Marcuzzo, i profili e i permessi
          // dei componenti, le preferenze della lavagna, la conferma col suo
          // dialogo nativo e la ricerca sfocata. Senza un nome suo, da quando
          // le Impostazioni aprono il Disegno completo con un `import()`,
          // Rollup li fondeva nel chunk condiviso della shell (`search`),
          // oltre la soglia. Chiusi verso il basso: importano soltanto
          // moduli che stanno nei loro chunk (le stringhe, le icone, il
          // tema, gli appunti, il ponte con l'ospite), nessuno di `search`.
          // Qui anche le foglie che le Impostazioni leggono al caricamento
          // (`dom`, gli id della shell, il caricatore del catalogo): lasciate
          // in `search`, che importa le Impostazioni, il ciclo fra i due chunk
          // le faceva leggere prima che esistessero e l'app non partiva.
          // E i conflitti fra scorciatoie (`key-conflicts`), che leggono
          // l'avviso all'apertura del vault e la scheda «Scorciatoie»: in
          // `search` rifacevano lo stesso ciclo.
          if (/\/src\/(panels\/(theme-folder|component-profiles)|ui\/(key-conflicts|marcuzzo|permissions|fuzzy|dom|shell-ids\.generated)|rules\/canvas-settings|platform\/confirm|host\/dialog|dev\/catalogo\/carica)\.ts$/.test(id)) return "shell-shared";
          // Il correttore ortografico visto dalla finestra (`proof-host`, con le
          // sue porte): lo monta l'avvio degli editor e la pagina dei
          // componenti, che dice se manca il dizionario. Lasciato in `search`,
          // che importa le Impostazioni, legava i due chunk in un ciclo. Chiuso
          // verso il basso: importa il ponte con l'ospite, le stringhe, lo
          // stato e gli avvisi, nessuno di `search`.
          if (/\/src\/editors\/core\/proof-(host|ports)\.ts$/.test(id)) return "proof-host";
          if (/\/node_modules\/postcss\//.test(id)) return "theme-parser";
          if (/\/node_modules\/@tauri-apps\//.test(id)) return "host-bridge";
          if (/\/node_modules\/(d3-(selection|transition|shape|color|dispatch|ease|interpolate|timer|array|path)|dagre-d3-es|roughjs|dompurify|lodash-es|es-toolkit|marked|khroma)\//.test(id)) {
            return "diagram-runtime";
          }
        },
      },
    },
  },
  test: {
    // Vitest, per difetto, **non** processa i CSS: ogni `import` di un foglio
    // di stile diventa la stringa vuota, `?raw` compreso. Andrebbe benissimo
    // finché nessuno li legge — ma il presidio di `hidden`
    // (`src/ui/hidden.test.ts`) legge `style.css` come testo, e con i CSS
    // svuotati passerebbe **a vuoto**: cercherebbe una regola dentro una
    // stringa di zero caratteri, non la troverebbe mai, e non lo direbbe a
    // nessuno. Un presidio che non può fallire è peggio di nessun presidio.
    css: true,
    // In che lingua gira la suite, e perché la domanda esiste: sta scritto in
    // `src/test-setup.ts`. In breve: `t()` risolve su `navigator.language`, e
    // senza questa riga i presidi che guardano del testo passerebbero o
    // fallirebbero a seconda del locale della macchina che li lancia.
    setupFiles: ["./src/test-setup.ts"],
    // Il nucleo della lavagna si compila prima delle prove, non dentro il
    // tempo massimo della prima che lo importa: il perché sta nel file.
    globalSetup: [
      "./build/canvas-wasm.global-setup.mjs",
      ...(WITH_DOCX_WASM ? ["./build/docx-wasm.global-setup.mjs"] : []),
    ],
    // Le parti della CI pesano uguale: il perché sta nel file.
    sequence: { sequencer: WeightedSequencer },
    // Le prove col motore vero dei documenti (`*.motore.test.ts`) chiedono di
    // compilare WordCraft, minuti la prima volta: girano solo con
    // `FUB_DOCX_WASM=1`, nella CI nel job degli invarianti dopo il controllo
    // del ponte, e in `scripts/check.sh` quando il diff tocca il motore.
    exclude: WITH_DOCX_WASM ? configDefaults.exclude : [...configDefaults.exclude, "**/*.motore.test.ts"],
    // happy-dom non carica i fogli di stile esterni e, per ogni `<link
    // rel="stylesheet">` che una prova monta (le pagine `index.html`,
    // `document.html`, `mobile.html`), scrive su stderr un errore con tutta la
    // pila: circa 170 per corsa, quasi 280 KB di testo che coprono i messaggi
    // veri. Il caricamento resta spento; il foglio mancante conta come caricato
    // (evento `load`), e nessun codice dell'app ascolta quell'evento sui `<link>`.
    environmentOptions: {
      happyDOM: { settings: { handleDisabledFileLoadingAsSuccess: true } },
    },
  },
});
