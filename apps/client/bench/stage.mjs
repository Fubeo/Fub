// Il palco: il server, il browser, e **le otto cose che il banco tiene ferme**.
//
// Le usano tutti i banchi che aprono la pagina — il fotografo (`photos.mjs`),
// il controllo di accessibilità (`a11y.mjs`), le misure di moto, di interazione
// e gli altri — e stanno qui perché una stabilità dichiarata in più posti è una
// stabilità che divergerà: basterebbe che uno scattasse in un altro fuso, e
// metà delle sue misure smetterebbe di parlare delle stesse immagini.
//
// # La stabilità è una decisione, non un'impostazione (§31.1)
//
// Sono otto, e ognuna è qui perché senza di lei il banco sfarfalla — e un banco
// visivo che sfarfalla si spegne da solo entro tre settimane, perché il primo
// rosso che nessuno sa spiegare insegna a non guardarlo più.
//
// 1. **Il browser è pinnato.** `playwright` è in `package.json` senza `^`: la
//    revisione di Chromium **è parte della baseline**, e una minore che cambia
//    il rasterizzatore invalida quaranta PNG senza che sia cambiata una riga di
//    CSS. Si alza a mano, rifotografando.
// 2. **I caratteri si aspettano.** `document.fonts.ready` prima di ogni scatto:
//    senza, si fotografa il ripiego di sistema per i primi fotogrammi, e quale
//    fotogramma tocchi dipende dal carico della macchina.
// 3. **L'ora è congelata.** La barra di stato e gli avvisi scrivono un orario,
//    e un orologio che gira è un pixel che cambia a ogni corsa.
// 4. **Il moto è ridotto.** `reducedMotion: "reduce"`, che è ciò che
//    `structure.css` già ascolta: si fotografa lo stato d'arrivo e mai un
//    fotogramma di transizione.
// 5. **La lingua è l'italiano.** Il locale del sistema decide quello della
//    shell, e un banco che gira in `en-US` fotografa un'app in inglese —
//    è successo alla prima corsa di questo file.
// 6. **La finestra è una.** Viewport fisso e `deviceScaleFactor: 1`: la
//    baseline è per una misura, non per lo schermo di chi passa.
// 7. **Il caso è seminato.** `Math.random` è un generatore a seme fisso: chi
//    lo usa (gli id di un diagramma, un pareggio da spezzare) dà la stessa
//    foto a ogni corsa. Un difetto che dipende dal caso, però, il seme lo
//    nasconde: CodeMirror fino alla 6.43.7 cercava col caso la posizione sotto
//    un punto, e tre lettere vicino a un a capo si dipingevano a volte come
//    una riga intera nell'app vera ma mai qui (#399, corretto a monte nella
//    6.43.8 e tenuto da `src/editors/text/codemirror-upstream.test.ts`).
// 8. **Ciò che cambierà da sé lo dice.** Un elemento che sta per riscriversi
//    senza che nessuno lo tocchi (la riga dei suggerimenti durante la sua
//    pausa) porta `data-pending`; prima dello scatto si aspetta che nella
//    pagina non ce ne sia più nessuno. Un tempo indovinato sarebbe giusto
//    sulla macchina di chi l'ha scelto e sbagliato sul runner.
//
// La nona non sta qui perché non è del palco: le baseline sono **solo
// Linux**. Il perché sta in `photos.mjs`, accanto alla soglia.
import { createServer } from "vite";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";

/// L'istante congelato. Un martedì mattina d'agosto, cioè un momento qualunque:
/// conta che sia sempre lo stesso, non quale sia.
export const MOMENT = new Date("2026-08-19T09:30:00+02:00");

/// La finestra del banco. 1280×800 è la più piccola misura su cui questa shell
/// abbia ancora tre colonne: sotto, la sidebar destra si chiude e metà delle
/// scene fotograferebbe un layout diverso invece di un tema diverso.
export const WINDOW = { width: 1280, height: 800 };

/// Il fuso, il locale, la lingua: tre cose che decidono del testo a schermo e
/// che nessuna macchina ha uguali all'altra.
const TIMEZONE = "Europe/Rome";
const LOCALE = "it-IT";

/// Ciò che si spegne prima di scattare, e la sola cosa che il banco cambia
/// nella pagina.
///
/// Il cursore di CodeMirror di serie sta fermo, ma con `editor.cursor-blink`
/// **lampeggia**: è un'animazione sua, non passa dai token del moto e quindi
/// `prefers-reduced-motion` non la tocca. E anche fermo dipende da dove il
/// fuoco è caduto per ultimo. Due scatti della stessa scena differirebbero di
/// quaranta pixel, e quaranta pixel che vanno e vengono sono il modo in cui un
/// banco visivo diventa «ogni tanto rosso». Si nasconde il livello, non il
/// tema: quello che si fotografa resta il CSS vero.
///
/// Il cursore dei documenti (`.dx-caret`) lampeggia anche lui senza fine, e due
/// scatti lo prendevano ora acceso ora spento: resta al suo posto, acceso e
/// fermo, perché dove sta dice qualcosa della scena.
///
/// La scia dello strato d'avvio (`.avvio-scia`) scorre all'infinito anche col
/// moto ridotto, dove diventa un respiro: è un `@keyframes` dello stile in
/// linea, e le scene `avvio-*` la fotograferebbero ogni volta in un punto
/// diverso. Si ferma dov'è a riposo; il resto dello strato resta il suo CSS.
const QUIET = `
  .cm-cursorLayer { visibility: hidden !important; }
  .dx-caret { animation: none !important; }
  .avvio-scia { animation: none !important; }
`;

/// Il seme del caso del banco: conta che sia sempre lo stesso, non quale sia.
const RANDOM_SEED = 0x5eed_f0b;

/// Ciò che nella pagina sta per cambiare da sé (la regola 8): finché c'è, non
/// si scatta.
export const PENDING = "[data-pending]";

/// Quanto si aspetta che la pagina smetta di avere elementi in attesa (ms).
/// La riga dei suggerimenti si ferma entro due pause (600 ms); il resto è
/// margine per un runner carico.
const PENDING_TIMEOUT = 5_000;

const here = (rel) => fileURLToPath(new URL(rel, import.meta.url));

/// La cartella delle baseline, versionata.
export const BASELINE = here("./baseline");
/// La cartella di ciò che una corsa produce. Non versionata: è il referto, non
/// il termine di paragone.
export const OUTPUT = here("./.output");

/// Il plugin che spegne il guardiano dei file di Vite. Non basta
/// `server: { watch: null }` nella configurazione in linea: `mergeConfig` salta
/// i `null` e il server guarderebbe lo stesso tutta la cartella (152 cartelle
/// del client, con `CHOKIDAR_USEPOLLING` interrogate di continuo, o osservatori
/// di inotify che altri server di Vite possono avere esaurito: ENOSPC). Il
/// `null` lo mette quindi un plugin, a configurazione risolta, prima che il
/// server crei il guardiano. Un plugin nuovo per ogni server: nessuno stato
/// condiviso fra due palchi aperti nello stesso processo.
export function unwatched() {
  return {
    name: "bench:no-watch",
    configResolved: (config) => void (config.server.watch = null),
  };
}

/// La porta di `--port=<n>` fra gli argomenti di un banco, o `undefined` senza
/// (vale allora `FUB_BENCH_PORT` o la porta della config). Ogni banco che apre
/// il palco la passa a `openStage`: senza, due banchi di coder diversi partono
/// sulla stessa porta e il secondo cade («Port 1431 is already in use»).
export function portFromArgs(argv = process.argv) {
  const text = argv.find((arg) => arg.startsWith("--port="))?.slice("--port=".length);
  if (text === undefined) return undefined;
  const port = Number(text);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new RangeError(`--port=${text}: non è una porta`);
  }
  return port;
}

/// Apre il palco: server di Vite e browser. Restituisce anche come si chiude,
/// perché un banco che lascia in giro un server è un banco che alla seconda
/// corsa non parte.
///
/// `port` sposta il server per una corsa sola (`--port` di chi lo chiama), come
/// `FUB_BENCH_PORT` per tutte: senza, vale la porta della config.
///
/// `browserArgs` aggiunge opzioni di Chromium a quelle di tutti i banchi, per
/// il banco che ne ha bisogno e per lui solo (il moto: `BROWSER_ARGS` di
/// `motion-rules.mjs`).
///
/// `watch: false` apre un server che non guarda il disco e non manda
/// aggiornamenti (vedi `unwatched`): per i banchi che misurano per minuti, a
/// cui un file salvato intanto ricaricherebbe la pagina sotto la misura.
export async function openStage({
  quiet = true,
  port,
  strictPort = true,
  browserArgs = [],
  watch = true,
  createServer: createServerImpl = createServer,
  chromium: chromiumImpl = chromium,
} = {}) {
  let server;
  let browser;
  try {
    const serverOptions = {
      ...(port === undefined ? {} : { port, strictPort }),
      ...(watch ? {} : { hmr: false }),
    };
    server = await createServerImpl({
      configFile: here("../vite.bench.config.ts"),
      logLevel: quiet ? "warn" : "info",
      ...(Object.keys(serverOptions).length === 0 ? {} : { server: serverOptions }),
      ...(watch ? {} : { plugins: [unwatched()] }),
    });
    await server.listen();
    // Il riscaldamento della config (`server.warmup`, #395) parte con
    // `listen()` e, lasciato correre, si contende la CPU con la prima scena:
    // su un runner carico la sua `page.goto` passava i 30 s. Il palco si apre
    // a riscaldamento finito (le richieste in corso si riusano, non si rifanno).
    const warm = server.config?.server?.warmup?.clientFiles ?? [];
    if (typeof server.warmupRequest === "function") {
      await Promise.all(warm.map((file) => server.warmupRequest(file.replace(/^\.\//, "/"))));
      // Anche i loro import statici, che Vite prepara da sé senza aspettarli.
      await server.waitForRequestsIdle?.();
    }
    const base = `http://localhost:${server.config.server.port}`;
    browser = await chromiumImpl.launch({
      args: [
        "--font-render-hinting=none",
        "--disable-lcd-text",
        "--force-color-profile=srgb",
        "--disable-dev-shm-usage",
        ...browserArgs,
      ],
    });
    let closePromise;
    const close = () => {
      closePromise ??= (async () => {
        const results = {};
        let first;
        for (const [name, owner] of [["browser", browser], ["server", server]]) {
          try {
            await owner.close();
            results[name] = { acquired: true, success: true };
          } catch (error) {
            results[name] = {
              acquired: true,
              success: false,
              error: { name: error?.name, message: String(error?.message ?? error) },
            };
            first ??= error;
          }
        }
        if (first) {
          first.results = results;
          first.cleanup = results;
          throw first;
        }
        return results;
      })();
      return closePromise;
    };
    return { base, browser, close };
  } catch (error) {
    const results = {};
    for (const [name, owner] of [["browser", browser], ["server", server]]) {
      if (!owner) {
        results[name] = { acquired: false, success: true };
        continue;
      }
      try {
        await owner.close();
        results[name] = { acquired: name === "server", success: true };
      } catch (closeError) {
        results[name] = {
          acquired: name === "server",
          success: false,
          error: {
            name: closeError?.name,
            message: String(closeError?.message ?? closeError),
          },
        };
      }
    }
    error.results = results;
    error.cleanup = results;
    throw error;
  }
}

/// Una pagina pronta a fotografare, in una luce.
///
/// `colorScheme` segue la luce **anche se** il tema non la legge da lì: la shell
/// risolve la propria luce dall'impostazione, non da `prefers-color-scheme`
/// (`theme.ts` spiega perché). Metterle d'accordo lo stesso toglie di mezzo
/// l'unica cosa che potrebbe ancora differire — la resa dei controlli nativi,
/// che il sistema disegna secondo *quella* preferenza e non secondo la nostra.
///
/// `clock: false` lascia alla pagina l'ora vera: serve a chi misura l'heap e i
/// frame e non fotografa niente (`graph-scale.mjs` spiega perché).
///
/// `reducedMotion` è la preferenza del sistema che la pagina vede: di base
/// `reduce` (la regola 4). Il banco delle animazioni (`conformita/animazioni.mjs`)
/// chiede `no-preference` per misurare il moto pieno.
export async function openPage(browser, light, { clock = true, reducedMotion = "reduce" } = {}) {
  const context = await browser.newContext({
    viewport: WINDOW,
    deviceScaleFactor: 1,
    locale: LOCALE,
    timezoneId: TIMEZONE,
    reducedMotion,
    colorScheme: light,
  });
  await watchCsp(context);
  const page = await context.newPage();
  // Il caso a seme fisso (la regola 7), anche lui prima di ogni documento:
  // mulberry32, che basta a chi lo usa per spezzare un pareggio e non per
  // cifrare. `crypto` resta quello vero.
  await page.addInitScript((seed) => {
    let state = seed >>> 0;
    Math.random = () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }, RANDOM_SEED);
  // Prima di ogni navigazione: si installa come script d'avvio, quindi la
  // pagina nasce già con l'ora ferma. Dopo il `goto` sarebbe tardi — chi legge
  // l'orologio lo legge montandosi.
  if (clock) {
    await page.clock.setFixedTime(MOMENT);
    // L'orologio finto di Playwright tiene anche `performance.now()`, e lo
    // tiene **per contesto**: non riparte a ogni navigazione come in un
    // browser vero. Il fotografo e il controllo d'accessibilità usano una
    // pagina sola per luce, quindi alla decima scena la pagina nascerebbe
    // «vecchia» di minuti, e lo strato d'avvio (`public/avvio/stati.js`, che
    // conta da `performance.now()`) passerebbe subito all'attesa lunga e al
    // guasto per tempo. Si riporta lo zero all'inizio di ogni documento.
    await page.addInitScript(() => {
      const now = performance.now.bind(performance);
      const start = now();
      performance.now = () => now() - start;
    });
  }
  return page;
}

/// **Le violazioni della CSP**, raccolte dal primo istante di ogni documento.
///
/// Il server del banco manda la CSP dell'app vera (`vite.bench.config.ts`):
/// un `<style>` senza il nonce della pagina, o un attributo `style` scritto
/// come markup, lì è rifiutato in silenzio — la pagina resta in piedi, e la
/// foto mostra al più un pezzo senza stile che nessuno nota. Qui lo si rende
/// rumoroso: ogni `securitypolicyviolation` del documento finisce in
/// `window.__fubCsp`, e `prepareScene` fallisce se ce n'è anche una.
///
/// Si ascolta su `window` in cattura: l'evento nasce sull'elemento rifiutato (o
/// sul documento, se l'elemento non è montato) e risale fin lì.
///
/// Conta soltanto ciò che si vede: una violazione su un elemento montato
/// nella pagina (`inPage`). Il browser segnala anche lo `style` di un markup
/// parsato in un documento inerte — il `DOMParser` del sanitizzatore legge
/// l'HTML di una nota con le sue celle allineate — e quella segnalazione arriva
/// sul documento: lì nessuno stile si applica, il sanitizzatore lo riscrive
/// via CSSOM sull'elemento vero, e nella pagina non manca niente. Si tiene,
/// per chi la vuole leggere, ma non ferma la scena.
export async function watchCsp(context) {
  await context.addInitScript(() => {
    const found = [];
    Object.defineProperty(window, "__fubCsp", { value: found });
    window.addEventListener(
      "securitypolicyviolation",
      (event) => {
        found.push({
          directive: event.effectiveDirective,
          blocked: event.blockedURI,
          source: event.sourceFile,
          line: event.lineNumber,
          column: event.columnNumber,
          sample: event.sample,
          inPage: event.target instanceof Node && event.target !== document && event.target.isConnected,
        });
      },
      true,
    );
  });
}

/// Le violazioni del documento aperto. `null` se la pagina non le raccoglie:
/// chi la apre senza `watchCsp` lo deve sapere, non leggere «nessuna».
export async function cspViolations(page) {
  return page.evaluate(() => (Array.isArray(window.__fubCsp) ? [...window.__fubCsp] : null));
}

/// Fallisce se la pagina ha violato la CSP su un elemento montato, nominando
/// ogni violazione.
export async function assertCsp(page) {
  const all = await cspViolations(page);
  if (all === null) throw new Error("la pagina non raccoglie le violazioni della CSP: apri il contesto con watchCsp");
  const found = all.filter((violation) => violation.inPage);
  if (found.length === 0) return;
  const lines = found.map(({ directive, blocked, source, line, column, sample }) =>
    `${directive} · ${blocked || "-"} · ${source || "-"}:${line}:${column}${sample ? ` · «${sample}»` : ""}`);
  throw new Error(`${found.length} violazioni della CSP:\n  ${lines.join("\n  ")}`);
}

/// Porta la pagina allo stato di una scena, e la lascia ferma.
///
/// L'ordine è quello che è per una ragione ciascuno: il montaggio prima dei
/// gesti (un click su un bottone che non c'è ancora fallisce), i caratteri
/// prima dello scatto ma **anche** dopo i gesti (un pannello che si apre può
/// chiedere un peso che non era servito prima), la quiete per ultima perché è
/// l'unica cosa che tocca la pagina e deve toccarla il meno possibile.
export async function prepareScene(page, scene, light, base, url) {
  // Una scena può bloccare una richiesta per fotografare un guasto (il
  // Completo che non si carica): il blocco è della pagina, e la pagina passa
  // alla scena dopo. Si toglie prima di ogni scena.
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.goto(url(base, scene, light), { waitUntil: "load" });
  // Di solito si arriva quando l'avvio è finito. Una scena che fotografa
  // l'avvio stesso (lo strato in attesa, il guasto) non lo vedrà mai finire:
  // dichiara la sua condizione d'arrivo, e quanto può farsi aspettare.
  // Le altre aspettano anche che lo strato se ne sia andato: la finestra
  // documento senza un documento valido chiama `consegna()` senza aspettarla,
  // e il marchio resta fermo i suoi ms minimi anche a pagina pronta.
  await page.waitForFunction(
    scene.ready ??
      (() => document.documentElement.dataset.bench === "ready" && !document.querySelector(".avvio")),
    null,
    { timeout: scene.readyTimeout ?? 30_000 },
  );
  await page.evaluate(() => document.fonts.ready);
  // Il lavoro a riposo (`ui/warmup.ts`) si fa adesso, prima dei gesti, e senza
  // le sue attese (`hurry`). Per chi usa Fub la coda parte due secondi dopo la
  // consegna e fa un passo dopo ogni pausa di 600 ms senza ingressi: il banco,
  // che ricarica la pagina a ogni scena, li aspettava ogni volta a vuoto
  // (1,5 s a scena, il 21% del banco dell'accessibilità sul PC Debian a
  // dicembre 2026). Scaldata prima dei gesti, la pagina è quella di chi ha
  // aperto Fub da qualche secondo: i caratteri dei menu ci sono già quando la
  // scena li apre.
  await warmedUp(page);
  // Da qui si contano gli ingressi, per il riposo dopo l'ultimo (`rested`).
  await page.evaluate((types) => {
    window.__benchInput = performance.now();
    for (const type of types) {
      window.addEventListener(type, () => (window.__benchInput = performance.now()), { capture: true, passive: true });
    }
  }, INPUT_EVENTS);
  await scene.prepare(page);
  // I gesti di Playwright lasciano il puntatore sopra l'ultimo controllo.
  // Un tooltip con ritardo può così comparire fra i due scatti a seconda
  // del carico del runner. Lo spostiamo in un angolo neutro: il banco
  // fotografa lo stato preparato, non un hover accidentale. Una scena che
  // fotografa proprio un puntatore (`hover`) lo rimette dove vuole: è il suo
  // ultimo gesto, dopo quello che lo ha portato via.
  await page.mouse.move(0, 0);
  if (scene.hover) await scene.hover(page);
  await page.evaluate(() => document.fonts.ready);
  // Anche le immagini: un `<img>` che arriva da un lease si decodifica dopo
  // il montaggio, e fotografarlo a metà è un pixel che cambia a ogni corsa.
  await page.evaluate(() =>
    Promise.all([...document.images].map((img) => (img.complete ? null : img.decode().catch(() => null)))),
  );
  // Ciò che sta per cambiare da sé si aspetta dopo l'ultimo gesto: è il gesto
  // ad armare la pausa della riga dei suggerimenti.
  await waitUntilSettled(page);
  // Di nuovo dopo i gesti, per un compito che un gesto avesse registrato: se
  // girasse fra i due scatti, il grafo d'esercizio montato fuori vista farebbe
  // ridipingere la pagina, e qualche bordo cambierebbe di un'unità (la scena
  // «non sta ferma» per la storia del riscaldamento, non per sé).
  await warmedUp(page);
  await rested(page);
  // Un disegno che la scena ha cambiato si salva dopo una pausa: su un runner
  // lento il salvataggio cade fra i due scatti («Da salvare: 1», poi «Tutto
  // salvato», e il pallino della scheda se ne va). Si aspetta che finisca.
  if (await page.$(".draw-editor")) {
    await page
      .waitForFunction(() => document.querySelector("#status-saving")?.dataset.tone !== "busy", null, { timeout: 10_000 })
      .catch(() => undefined);
  }
  // Un foglio costruito e non `addStyleTag`: un `<style>` senza il nonce della
  // pagina la CSP lo rifiuta, come rifiuterebbe quello di un modulo dell'app.
  await page.evaluate((css) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }, QUIET);
  await assertCsp(page);
  // Un fotogramma dopo l'ultimo gesto: il layout è già calcolato, ma ciò che è
  // stato scritto adesso deve ancora essere dipinto.
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
}

/// Gli ingressi di chi usa la pagina, gli stessi che la coda dei riscaldamenti
/// guarda per sapere se si sta lavorando (`INPUT` in `ui/warmup.ts`).
const INPUT_EVENTS = ["pointerdown", "pointermove", "keydown", "wheel"];
/// Il riposo dopo l'ultimo ingresso, il `WARM_QUIET_MS` dell'app.
const REST_MS = 600;

/// Aspetta che dall'ultimo ingresso siano passati `REST_MS`. Ciò che l'app fa
/// quando si smette di scrivere o di muovere il puntatore (il salvataggio dopo
/// 400 ms, che toglie il pallino della scheda; ciò che compare a gesto finito)
/// si vede nella foto com'è dopo una pausa, e non a metà. Prima lo garantiva
/// per caso l'attesa del riscaldamento, che non partiva senza 600 ms di quiete.
async function rested(page) {
  await page.evaluate(async (rest) => {
    const since = performance.now() - (window.__benchInput ?? -Infinity);
    if (since < rest) await new Promise((resolve) => setTimeout(resolve, rest - since));
  }, REST_MS);
}

/// Fa correre la coda dei riscaldamenti (`warmups.hurry()`) e aspetta che si
/// svuoti, al più `limit` ms. Una pagina senza la shell non fa partire la coda
/// e non aspetta.
async function warmedUp(page, limit = 15_000) {
  await page
    .evaluate(async (limit) => {
      const { warmups } = await import("/src/ui/warmup.ts");
      warmups.hurry();
      const start = performance.now();
      while (warmups.pending() && performance.now() - start < limit) {
        await new Promise((resolve) => setTimeout(resolve, 16));
      }
    }, limit)
    .catch(() => undefined);
}

/// Aspetta che nella pagina non ci sia più niente in attesa (`PENDING`, la
/// regola 8). Se dopo `PENDING_TIMEOUT` qualcosa è ancora in attesa, lancia
/// dicendo chi: è una pausa che si riarma da sola, e va trovata, non
/// aspettata di più.
export async function waitUntilSettled(page, timeout = PENDING_TIMEOUT) {
  try {
    await page.waitForFunction((selector) => !document.querySelector(selector), PENDING, { timeout });
  } catch (error) {
    const still = await page
      .evaluate(
        (selector) =>
          [...document.querySelectorAll(selector)].map((el) =>
            el.id ? `#${el.id}` : `${el.tagName.toLowerCase()}.${[...el.classList].join(".")}`,
          ),
        PENDING,
      )
      .catch(() => []);
    throw new Error(
      `la pagina non si ferma: dopo ${timeout} ms ${still.join(", ") || "qualcosa"} porta ancora data-pending`,
      { cause: error },
    );
  }
}

/// Uno scatto che è **uguale a sé stesso**.
///
/// Fotografa, aspetta, rifotografa, e accetta solo quando i due byte a byte
/// coincidono. Non è prudenza: è la sola misura che distingua «il tema è
/// cambiato» da «questa scena non sta ferma», e senza di lei la seconda si
/// presenta come la prima — un rosso che chi lo vede impara a rilanciare finché
/// non passa, che è il momento in cui il banco ha smesso di servire.
///
/// Se dopo `tentativi` giri la scena ancora si muove, si alza: c'è
/// un'animazione che nessuno ha dichiarato, e va trovata, non tollerata.
export async function stillShot(page, attempts = 4) {
  const hasPending = () => page.evaluate((selector) => document.querySelector(selector) !== null, PENDING);
  const settleAndSnap = async () => {
    await waitUntilSettled(page);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    return page.screenshot();
  };
  // Se qualcosa sta ancora per riscriversi da sé, nemmeno il primo scatto parte
  // finché la pagina non ha finito e dipinto il risultato: evita che uno scatto
  // preso durante la pausa coincida con uno successivo se l'attesa scade mentre
  // Chromium codifica l'immagine.
  let before = (await hasPending()) ? await settleAndSnap() : await page.screenshot();
  for (let i = 0; i < attempts; i += 1) {
    // La pausa e la verifica di `PENDING` stanno nello stesso turno del
    // fotogramma: nessun intervallo IPC fra il rAF e la lettura dell'attributo.
    const pendingBefore = await page.evaluate(
      (selector) =>
        new Promise((resolve) =>
          setTimeout(() => requestAnimationFrame(() => resolve(document.querySelector(selector) !== null)), 250),
        ),
      PENDING,
    );
    if (pendingBefore) {
      before = await settleAndSnap();
      continue;
    }
    const after = await page.screenshot();
    // Se qualcosa è entrato in attesa mentre Chromium codificava `after`,
    // quello scatto precede la fine dell'attesa e non può chiudere la corsa.
    if (await hasPending()) {
      before = await settleAndSnap();
      continue;
    }
    if (before.equals(after)) return after;
    before = after;
  }
  throw new Error("la scena non sta ferma: due scatti di fila non coincidono mai");
}
