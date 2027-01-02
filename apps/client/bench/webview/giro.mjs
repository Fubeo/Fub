// Il giro dell'app vera: l'app di release nella WebKitGTK, guidata da
// WebDriver come il banco degli scenari (`run.mjs`), su un vault piccolo con un
// file per formato (la copia di `tests/fixtures/prealpha-corpus`). Per ogni
// tappa (avvio, una nota in Scrittura e in Lettura, un documento, un foglio, un
// disegno, una lavagna, un PDF, le Impostazioni, il menu di Fub) una foto, in
// tutte e due le luci, più gli errori della pagina e le tappe che non sono
// arrivate. È la prova «nell'app Debian vera» che i banchi in Chromium non
// danno: la shell montata in produzione, la WebKitGTK, i file veri.
//
//   node bench/webview/giro.mjs --app=<fub> --out=<cartella>
//        [--native-driver=/usr/bin/WebKitWebDriver] [--port=4460]
//   node bench/webview/giro.mjs --confronta=<giro di prima> --con=<giro di dopo> --out=<cartella>
//
// Il confronto mette due giri a confronto (main e un ramo, due versioni di
// main): per ogni foto la quota di pixel diversi, con la soglia del banco
// visivo, e per quelle che cambiano un'immagine prima | dopo | differenza.
// Scrive `confronto.json` e una riga per tappa cambiata.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PNG } from "pngjs";
import pixelmatch from "pixelmatch";
import { gtkWatcher, openWithRetry } from "./display.mjs";
import { KEY, openSession, waitForDriver } from "./driver.mjs";
import { spawnDriver, stopDriver } from "./processi.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "../../../..");

/// Il vault del giro: un file per formato, già nel repo e senza dati personali.
export const CORPUS = "tests/fixtures/prealpha-corpus";

/// Le luci del giro: l'app parte con l'una e con l'altra (impostazione di
/// macchina `appearance.theme`), così ogni foto è dell'app com'è all'avvio.
export const LIGHTS = ["light", "dark"];

/// Le tappe, in ordine: `open` è il file da aprire (cartella e percorso nel
/// vault), `keys` i tasti dopo l'apertura, `click` un elemento da premere.
/// Dopo ogni foto la tappa con `escape` chiude quello che ha aperto.
export const STEPS = [
  { id: "avvio" },
  { id: "nota", open: "Markdown/Indice è più già.md" },
  { id: "lettura", keys: KEY.control + "e" },
  { id: "documento", open: "Documenti/Senza perdite.docx" },
  { id: "foglio", open: "Fogli/Conti con formule.xlsx" },
  { id: "disegno", open: "Disegni/Mappa del quartiere.svg" },
  { id: "lavagna", open: "Lavagne/Città con BOM.canvas" },
  { id: "pdf", open: "PDF/Scena.pdf" },
  { id: "impostazioni", keys: KEY.control + ",", escape: true },
  { id: "menu", click: ".brand-mark", escape: true },
];

/// Le soglie del banco visivo (`photos.mjs`): un pixel conta come diverso
/// oltre la soglia di colore, e una foto cambia oltre un millesimo di pixel.
export const COLOR_THRESHOLD = 0.01;
export const DIFF_THRESHOLD = 0.001;

/// Quanto aspetta una tappa che il file si apra, e il tempo per assestarsi
/// (caratteri, pezzi caricati dopo, il primo disegno di un foglio).
const OPEN_MS = 20_000;
const SETTLE_MS = 1_500;
/// Quanto si aspetta un avvio dell'app prima di riprovarlo, e quanto il driver
/// e l'app hanno per uscire: come nel banco degli scenari (`run.mjs`).
const START_MS = 120_000;
const STOP_MS = 5_000;

const pause = (ms) => new Promise((done) => setTimeout(done, ms));
/// Vero quando nessuna animazione o transizione è in corso: le righe
/// dell'albero e i riquadri sono al loro posto.
export const STILL_SCRIPT = "return document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming?.().iterations === Infinity);";

/// Vero quando l'elemento è fermo e il suo centro lo colpisce: lo stesso
/// riquadro della lettura precedente (le letture di `waitFor` distano 100 ms)
/// e `elementFromPoint` che cade dentro di lui. Le animazioni ferme
/// (`STILL_SCRIPT`) non bastano: l'albero che scorre per mostrare il file
/// aperto, o una cartella che si chiude sopra, spostano la riga senza
/// un'animazione, e il clic finiva sulla riga che passava («element click
/// intercepted», sopra c'era «Documenti»).
export const READY_TO_CLICK_SCRIPT = `
  const el = document.querySelector(arguments[0]);
  if (!el) return false;
  el.scrollIntoView({ block: "nearest" });
  const r = el.getBoundingClientRect();
  const box = [r.x, r.y, r.width, r.height].map(Math.round).join(",");
  const seen = (window.__fubGiroRiquadri ??= {});
  const steady = seen[arguments[0]] === box;
  seen[arguments[0]] = box;
  if (!steady || r.width === 0 || r.height === 0) return false;
  const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  if (!hit || !el.contains(hit)) return false;
  // Pronto: la lettura si dimentica, così la prossima attesa sullo stesso
  // elemento (un altro tentativo, un'altra tappa) rivuole due letture.
  delete seen[arguments[0]];
  return true;
`;

/// Un clic su un elemento che può muoversi: aspetta che sia fermo e
/// scoperto, e se il clic trova comunque qualcosa sopra (la riga si è mossa
/// fra la lettura e il clic) riprova una volta, dopo un'altra attesa.
export async function clickSteady(session, css) {
  for (let attempt = 0; ; attempt++) {
    await session.waitFor(READY_TO_CLICK_SCRIPT, [css], OPEN_MS).catch(() => { throw new Error(`${css} non resta fermo e scoperto`); });
    try {
      return await session.click(css);
    } catch (error) {
      if (attempt > 0 || !/intercepted/i.test(String(error?.message ?? error))) throw error;
    }
  }
}

/// La riga di un file o di una cartella nell'albero (come `treeRow` di `run.mjs`).
const treeRow = (path) => `li[role="treeitem"][data-path="${path}"] > .tree-row`;

/// Gli errori della pagina, dal momento in cui la shell è pronta.
const ERRORS_SCRIPT = `
if (!window.__fubGiro) {
  const seen = [];
  window.__fubGiro = seen;
  addEventListener("error", (event) => seen.push(String(event.message ?? event.error)));
  addEventListener("unhandledrejection", (event) => seen.push("promessa rifiutata: " + String(event.reason?.message ?? event.reason)));
  const error = console.error.bind(console);
  console.error = (...args) => { seen.push(args.map((a) => String(a?.message ?? a)).join(" ")); error(...args); };
}
return true;
`;

/// Due fotogrammi: quello che la tappa ha cambiato è disegnato.
const FRAMES_SCRIPT = `
const done = arguments[arguments.length - 1];
requestAnimationFrame(() => requestAnimationFrame(() => done(true)));
`;

/// Confronta due PNG: la quota di pixel diversi e, se cambia, un'immagine
/// prima | dopo | differenza. Due misure diverse cambiano sempre.
export function compareImages(before, after) {
  const a = PNG.sync.read(before);
  const b = PNG.sync.read(after);
  if (a.width !== b.width || a.height !== b.height) {
    return { changed: true, ratio: 1, reason: `misura ${a.width}×${a.height} → ${b.width}×${b.height}`, image: sideBySide(a, b, null) };
  }
  const diff = new PNG({ width: a.width, height: a.height });
  const different = pixelmatch(a.data, b.data, diff.data, a.width, a.height, { threshold: COLOR_THRESHOLD });
  const ratio = different / (a.width * a.height);
  const changed = ratio > DIFF_THRESHOLD;
  return { changed, ratio, different, image: changed ? sideBySide(a, b, diff) : null };
}

/// Prima, dopo e la differenza, affiancate, in PNG.
function sideBySide(a, b, diff) {
  const parts = [a, b, ...(diff ? [diff] : [])];
  const width = parts.reduce((sum, p) => sum + p.width, 0) + (parts.length - 1) * 8;
  const height = Math.max(...parts.map((p) => p.height));
  const out = new PNG({ width, height });
  out.data.fill(255);
  let x = 0;
  for (const part of parts) {
    PNG.bitblt(part, out, 0, 0, part.width, part.height, x, 0);
    x += part.width + 8;
  }
  return PNG.sync.write(out);
}

/// Il confronto di due giri: una riga per foto cambiata o mancante.
export function compareRuns(beforeDir, afterDir, outDir) {
  mkdirSync(outDir, { recursive: true });
  const names = [...new Set([...pngs(beforeDir), ...pngs(afterDir)])].sort();
  const rows = [];
  for (const name of names) {
    const a = join(beforeDir, name);
    const b = join(afterDir, name);
    if (!existsSync(a) || !existsSync(b)) {
      rows.push({ name, changed: true, reason: existsSync(b) ? "nuova" : "manca dopo" });
      continue;
    }
    const result = compareImages(readFileSync(a), readFileSync(b));
    if (result.image) writeFileSync(join(outDir, name), result.image);
    rows.push({ name, changed: result.changed, ratio: Math.round(result.ratio * 1e6) / 1e6, ...(result.reason ? { reason: result.reason } : {}) });
  }
  const before = readRun(beforeDir);
  const after = readRun(afterDir);
  const report = {
    prima: before.commit ?? null,
    dopo: after.commit ?? null,
    cambiate: rows.filter((r) => r.changed),
    uguali: rows.filter((r) => !r.changed).length,
    // Tappe che dopo non arrivano più, ed errori della pagina nuovi.
    tappeFallite: (after.steps ?? []).filter((s) => !s.ok && (before.steps ?? []).some((p) => p.id === s.id && p.light === s.light && p.ok)),
    erroriNuovi: (after.errors ?? []).filter((e) => !(before.errors ?? []).includes(e)),
    avvisiNuovi: [...new Set((after.steps ?? []).flatMap((s) => s.toasts ?? []))].filter((t) => !(before.steps ?? []).some((p) => (p.toasts ?? []).includes(t))),
  };
  writeFileSync(join(outDir, "confronto.json"), JSON.stringify(report, null, 2) + "\n");
  return report;
}

const pngs = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".png")) : []);
const readRun = (dir) => (existsSync(join(dir, "giro.json")) ? JSON.parse(readFileSync(join(dir, "giro.json"), "utf8")) : {});

/// Le righe del confronto da leggere: vuoto se non cambia niente.
export function summary(report) {
  const lines = [];
  for (const r of report.cambiate) lines.push(`${r.name}: ${r.reason ?? `${(r.ratio * 100).toFixed(2)}% di pixel diversi`}`);
  for (const s of report.tappeFallite) lines.push(`tappa ${s.id} (${s.light}) non arriva più: ${s.error}`);
  for (const e of report.erroriNuovi) lines.push(`errore nuovo nella pagina: ${e.slice(0, 200)}`);
  for (const t of report.avvisiNuovi ?? []) lines.push(`avviso nuovo: ${t.slice(0, 200)}`);
  return lines;
}

/// Gli avvisi in pila (`#toasts`, `ui/notify.ts`) restano tolti dalla pagina
/// per tutto il giro: la pila si toglie quando si svuota e si rifà al
/// prossimo avviso, e uno che arriva durante una tappa coprirebbe ciò che lei
/// clicca («element click intercepted»). Un foglio costruito, non un
/// `<style>`: la CSP dell'app di release scarta gli stili in linea senza il
/// nonce. `display: none` e non `visibility: hidden`, che lascerebbe agli
/// avvisi il loro posto sopra la pagina.
const HIDE_TOASTS_SCRIPT = `
  if (window.__fubGiroSenzaAvvisi) return;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync("#toasts { display: none !important; }");
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  window.__fubGiroSenzaAvvisi = true;
`;

/// Il testo degli avvisi in pila.
const TOASTS_SCRIPT = `
  const stack = document.getElementById("toasts");
  if (!stack) return [];
  return [...stack.querySelectorAll(".toast-text")].map((t) => (t.textContent ?? "").replace(/\\s+/g, " ").trim()).filter(Boolean);
`;

/// Aspetta un elemento; l'errore dice quale.
async function until(session, css) {
  try {
    await session.waitFor("return !!document.querySelector(arguments[0]);", [css], OPEN_MS);
  } catch {
    throw new Error(`non compare ${css}`);
  }
}

/// Una tappa: apre, preme o scrive, poi aspetta che la pagina sia ferma.
async function step(session, s) {
  if (s.open) {
    const folder = s.open.split("/")[0];
    const present = (path) => session.execute("return !!document.querySelector(arguments[0]);", [treeRow(path)]);
    if (!(await present(s.open))) {
      await clickSteady(session, treeRow(folder));
      await until(session, treeRow(s.open));
    }
    // La cartella che si apre fa scorrere le sue righe: un clic a metà
    // finisce sulla riga che passa sopra («element click intercepted»).
    await session.waitFor(STILL_SCRIPT, [], OPEN_MS).catch(() => { throw new Error("l'albero non smette di muoversi"); });
    await clickSteady(session, treeRow(s.open));
    // Il documento è aperto quando la testata del riquadro ne mostra il nome
    // (`.ph-name`, `panels/document-head.ts`).
    await until(session, `.ph-name[data-path="${s.open}"]`);
  }
  if (s.click) await session.click(s.click);
  if (s.keys) await session.keys(s.keys);
  await pause(SETTLE_MS);
  await session.executeAsync(FRAMES_SCRIPT);
}

/// Un'app per luce: driver, sessione, le tappe, le foto.
async function tour(app, out, light, options) {
  const root = mkdtempSync(join(tmpdir(), "fub-giro-"));
  const vault = join(root, "vault");
  const config = join(root, "config");
  /// Vault e impostazioni nuovi a ogni avvio: dopo un avvio riprovato le note
  /// direbbero «modificata 3 minuti fa» invece di «adesso», e la foto
  /// cambierebbe senza che Fub sia cambiato.
  const prepare = () => {
    for (const dir of [vault, config]) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    cpSync(join(repo, CORPUS), vault, { recursive: true });
    rmSync(join(vault, "README.md"), { force: true });
    rmSync(join(vault, ".gitattributes"), { force: true });
    mkdirSync(config, { recursive: true });
    writeFileSync(join(config, "settings.json"), JSON.stringify({ version: 2, values: { "appearance.theme": light } }, null, 2) + "\n");
  };
  const base = `http://127.0.0.1:${options.port}`;
  const log = (text) => console.log(text);
  const gtkListeners = new Set();
  let driver = null;
  const stop = () => stopDriver(driver, { graceMs: STOP_MS, log });
  const start = async () => {
    prepare();
    driver = spawnDriver(options.driver, [
      "--port", String(options.port), "--native-port", String(options.port + 1),
      ...(options.nativeDriver ? ["--native-driver", options.nativeDriver] : []),
    ], {
      env: { ...process.env, FUB_VAULT: vault, FUB_CONFIG_DIR: config },
      onStderr: gtkWatcher((line) => gtkListeners.forEach((listener) => listener(line))),
    });
    const waiting = new AbortController();
    try {
      await Promise.race([waitForDriver(base, undefined, waiting.signal), driver.failed]);
    } finally {
      waiting.abort();
    }
  };
  const retries = [];
  const steps = [];
  let errors = [];
  let session = null;
  try {
    await start();
    session = await openWithRetry(`avvio (${light})`, {
      open: (signal) => openSession(base, app, { signal }),
      watch: (listener) => {
        gtkListeners.add(listener);
        return () => gtkListeners.delete(listener);
      },
      restart: async () => {
        await stop();
        await start();
      },
      log: (text) => {
        retries.push(text);
        log(text);
      },
      timeoutMs: START_MS,
    });
    await session.waitFor("return !!document.querySelector('#file-list .tree-row');", [], 120_000);
    await session.execute(ERRORS_SCRIPT);
    await session.execute(HIDE_TOASTS_SCRIPT);
    for (const s of STEPS) {
      const row = { id: s.id, light, ok: true };
      try {
        await step(session, s);
      } catch (error) {
        row.ok = false;
        row.error = String(error?.message ?? error).slice(0, 300);
      }
      // Gli avvisi passeggeri (il dizionario che manca sul PC, un salvataggio)
      // arrivano quando vogliono e renderebbero le foto instabili: il loro
      // testo va nel referto, dove il confronto li conta, e la pila resta
      // nascosta (`HIDE_TOASTS_SCRIPT`).
      const toasts = (await session.execute(TOASTS_SCRIPT).catch(() => null)) ?? [];
      if (toasts.length) row.toasts = toasts;
      writeFileSync(join(out, `${s.id}-${light}.png`), await session.screenshot());
      if (s.escape) await session.keys(KEY.escape).catch(() => null);
      steps.push(row);
      console.log(`${row.ok ? "✓" : "✗"} ${s.id} (${light})${row.error ? `: ${row.error}` : ""}`);
    }
    errors = (await session.execute("return window.__fubGiro ?? [];")) ?? [];
  } finally {
    await session?.close();
    // Finché tutto è uscito: Fub ha un'istanza sola, e l'app della luce dopo
    // cederebbe a quella ancora viva senza aprire la finestra che il driver
    // aspetta.
    await stop();
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
  return { steps, errors, retries };
}

async function main() {
  const args = Object.fromEntries(process.argv.slice(2).map((arg) => {
    const [key, value = "true"] = arg.replace(/^--/, "").split("=");
    return [key, value];
  }));
  const out = resolve(args.out ?? join(here, "../.output/giro"));
  if (args.confronta) {
    const report = compareRuns(resolve(args.confronta), resolve(args.con), out);
    const lines = summary(report);
    console.log(lines.length ? lines.join("\n") : `nessuna differenza (${report.uguali} foto uguali)`);
    return;
  }
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const options = { driver: args.driver ?? "tauri-driver", nativeDriver: args["native-driver"], port: Number(args.port ?? 4460) };
  const app = resolve(args.app ?? join(repo, "target/release/fub"));
  const steps = [];
  const errors = [];
  const retries = [];
  for (const light of LIGHTS) {
    try {
      const run = await tour(app, out, light, options);
      steps.push(...run.steps);
      retries.push(...run.retries);
      errors.push(...run.errors.filter((e) => !errors.includes(e)));
    } catch (error) {
      steps.push({ id: "avvio", light, ok: false, error: `l'app non è partita: ${String(error?.message ?? error).slice(0, 300)}` });
      console.log(`✗ avvio (${light}): ${String(error?.message ?? error)}`);
    }
  }
  let commit = null;
  try {
    commit = readFileSync(join(repo, ".git/HEAD"), "utf8").trim();
  } catch {
    // un worktree: .git è un file, il commit lo dice chi chiama
  }
  writeFileSync(join(out, "giro.json"), JSON.stringify({ commit: args.commit ?? commit, steps, errors, retries }, null, 2) + "\n");
  const failed = steps.filter((s) => !s.ok).length;
  console.log(`giro: ${steps.length - failed}/${steps.length} tappe, ${errors.length} errori della pagina`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
