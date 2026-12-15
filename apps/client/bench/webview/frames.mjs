// Fotogrammi, quiete e thread principale per gli scenari F1–F3: gli script
// che girano nella pagina, la statistica dei fotogrammi rispetto al periodo
// dello schermo e il percorso di disegno della WebView.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

/// F1: `ms` di rAF su una pagina ferma; torna i delta fra un fotogramma e
/// l'altro, in ms. Si chiama con `executeAsync`.
export const IDLE_RAF_SCRIPT = `
const ms = arguments[0], done = arguments[arguments.length - 1];
const deltas = []; let last = 0, first = 0;
const tick = (t) => {
  if (last) deltas.push(t - last); else first = t;
  last = t;
  if (t - first < ms) requestAnimationFrame(tick); else done(deltas);
};
requestAnimationFrame(tick);`;

/// F2: conta le richieste di fotogramma della pagina da ora in poi. La
/// funzione si avvolge una volta sola; `read()` dice quante e le animazioni
/// che girano (una animazione CSS fa disegnare anche senza rAF).
export const RAF_COUNTER_SCRIPT = `
if (!window.__fubRafCount) {
  const original = window.requestAnimationFrame.bind(window);
  const counter = { requests: 0 };
  window.requestAnimationFrame = (callback) => { counter.requests++; return original(callback); };
  counter.read = () => ({
    requests: counter.requests,
    animations: document.getAnimations().filter((a) => a.playState === "running").slice(0, 20)
      .map((a) => (a.animationName || a.transitionProperty || a.id || "waapi") + " @ " + String(a.effect?.target?.id || a.effect?.target?.className || a.effect?.target?.tagName || "?").slice(0, 60)),
  });
  window.__fubRafCount = counter;
}
window.__fubRafCount.requests = 0;
return true;`;

/// Sotto questa soglia un buco fra due giri di timer è il timer stesso
/// (setTimeout annidato si ferma a 4 ms), non thread principale bloccato.
export const TIMER_GAP_MS = 5;

/// F3: il registratore dei gesti. `start()` accende un anello di rAF (i
/// delta) e uno di setTimeout(0): un buco fra due giri del timer oltre
/// `TIMER_GAP_MS` è tempo in cui il thread principale non ha potuto
/// eseguire niente, la misura dei long task che WebKit non ha. `mark()`
/// segna l'inizio di una ripetizione. Se il motore ha i long task, li tiene
/// accanto.
export const RECORDER_SCRIPT = `
if (!window.__fubRec) {
  const rec = { on: false };
  rec.longtasks = typeof PerformanceObserver !== "undefined" && (PerformanceObserver.supportedEntryTypes ?? []).includes("longtask");
  rec.start = () => {
    rec.on = true; rec.frames = []; rec.gaps = []; rec.marks = []; rec.tasks = [];
    let last = 0;
    const tick = (t) => { if (!rec.on) return; if (last) rec.frames.push(t - last); last = t; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    let prev = performance.now();
    const spin = () => {
      if (!rec.on) return;
      const now = performance.now();
      if (now - prev > ${TIMER_GAP_MS}) rec.gaps.push([now, now - prev]);
      prev = now;
      setTimeout(spin, 0);
    };
    setTimeout(spin, 0);
    if (rec.longtasks) {
      rec.observer = new PerformanceObserver((list) => { for (const e of list.getEntries()) rec.tasks.push([e.startTime + e.duration, e.duration]); });
      rec.observer.observe({ type: "longtask" });
    }
    rec.started = performance.now();
  };
  rec.mark = () => { rec.marks.push(performance.now()); };
  rec.stop = () => {
    rec.on = false;
    rec.observer?.disconnect();
    return { frames: rec.frames, gaps: rec.gaps, marks: rec.marks, tasks: rec.tasks, longtasks: rec.longtasks, started: rec.started, stopped: performance.now() };
  };
  window.__fubRec = rec;
}
return true;`;

/// Sotto questa soglia un buco del registratore fine è la risoluzione di
/// `performance.now()` (1 ms in WebKit), non thread principale bloccato.
export const FINE_GAP_MS = 1;

/// Il registratore fine del thread principale (S11). In WebKitGTK il
/// `setTimeout(0)` annidato di `RECORDER_SCRIPT` gira ogni 8 ms circa anche
/// a pagina ferma (misura del 29 novembre 2026, #525): un gesto che blocca
/// meno di così vi risulta sempre 8–9 ms, sopra un periodo di uno schermo a
/// 180 Hz. Un anello di `MessageChannel` non ha l'attesa minima dei timer:
/// un buco oltre `FINE_GAP_MS` è tempo in cui il thread non ha potuto
/// eseguire niente. `start()`, `mark()` e `stop()` come `__fubRec`; gira
/// accanto a lui, non al suo posto.
export const FINE_RECORDER_SCRIPT = `
if (!window.__fubFine) {
  const fine = { on: false, gaps: [], marks: [] };
  const channel = new MessageChannel();
  let prev = 0;
  // Un messaggio in volo alla volta: uno \`start()\` subito dopo \`stop()\`
  // riprende l'anello che c'è invece di aprirne un secondo.
  let looping = false;
  channel.port1.onmessage = () => {
    if (!fine.on) { looping = false; return; }
    const now = performance.now();
    if (now - prev > ${FINE_GAP_MS}) fine.gaps.push([now, now - prev]);
    prev = now;
    channel.port2.postMessage(0);
  };
  fine.start = () => {
    fine.on = true; fine.gaps = []; fine.marks = [];
    prev = performance.now();
    if (!looping) { looping = true; channel.port2.postMessage(0); }
  };
  fine.mark = () => { fine.marks.push(performance.now()); };
  fine.stop = () => { fine.on = false; return { gaps: fine.gaps, marks: fine.marks, stopped: performance.now() }; };
  window.__fubFine = fine;
}
return true;`;

/// Il thread principale bloccato di un gesto, il numero che va in soglia: col
/// registratore fine se lo scenario l'ha montato (in WebKitGTK l'anello a
/// timer non scende sotto 8 ms, #525), altrimenti col timer.
export const blockedOf = (g) => (g.fineBlocked ?? g.mainBlocked).median;
/// Le ripetizioni dei due registratori, per le note del referto.
export const blockedText = (g) => `${(g.fineBlocked ?? g.mainBlocked).perRep.join("/")} ms${g.fineBlocked ? ` (registratore fine; col timer ${g.mainBlocked.perRep.join("/")} ms)` : ""}`;

/// Il renderer della WebView visto da WebGL, il più vicino a ciò che disegna
/// la pagina.
export const RENDERER_SCRIPT = `
try {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
  if (!gl) return { renderer: null, vendor: null };
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const read = { renderer: gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER), vendor: gl.getParameter(info ? info.UNMASKED_VENDOR_WEBGL : gl.VENDOR) };
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return read;
} catch (error) { return { renderer: null, vendor: null, error: String(error) }; }`;

const SOFTWARE = /llvmpipe|softpipe|swrast|swiftshader|software/i;
const GL_LIBS = /gallium|llvmpipe|swrast|nvidia-eglcore|nvidia-glcore|libEGL_nvidia|libEGL_mesa|_dri\.so|radeonsi|iris/;

/// WebKitGTK nasconde il renderer vero a WebGL e risponde così.
const MASKED = /^Apple GPU$/;

/// La pagina `webkit://gpu` di una WebView WebKitGTK aperta con l'ambiente
/// dell'app (PyGObject e WebKit2 4.1): il suo testo, su stdout.
export const WEBKIT_GPU_SCRIPT = [
  "import gi",
  "gi.require_version('Gtk', '3.0'); gi.require_version('WebKit2', '4.1')",
  "from gi.repository import Gtk, WebKit2, GLib",
  "w = Gtk.Window(); w.set_default_size(600, 400); v = WebKit2.WebView(); w.add(v); w.show_all()",
  "def done(obj, res):",
  "    print(obj.evaluate_javascript_finish(res).to_string()); Gtk.main_quit()",
  "def loaded(view, ev):",
  "    if ev == WebKit2.LoadEvent.FINISHED:",
  "        GLib.timeout_add(1000, lambda: view.evaluate_javascript('document.body.innerText', -1, None, None, None, done) and False)",
  "v.connect('load-changed', loaded); v.load_uri('webkit://gpu')",
  "GLib.timeout_add(15000, Gtk.main_quit); Gtk.main()",
].join("\n");

/// Le voci di `webkit://gpu` che servono: un'etichetta su una riga, il
/// valore sulla riga dopo.
export function parseWebkitGpu(text) {
  const lines = text.split("\n").map((line) => line.trim());
  const value = (label) => {
    const at = lines.indexOf(label);
    return at >= 0 && lines[at + 1] ? lines[at + 1] : null;
  };
  const read = {
    renderer: value("GL_RENDERER"),
    vblank: value("VBlank type"),
    vblankRate: value("VBlank refresh rate"),
    buffers: value("Renderer"),
    threaded: value("Threaded rendering"),
  };
  return Object.values(read).some((v) => v !== null) ? read : null;
}

/// `webkit://gpu` letta da una WebView a parte con l'ambiente `env`, o
/// `null` se non si può (niente PyGObject, niente display, non Linux).
export function webkitGpu(env, run = (command, argv) => execFileSync(command, argv, { env, encoding: "utf8", timeout: 25_000, stdio: ["ignore", "pipe", "ignore"] })) {
  if (process.platform !== "linux") return null;
  try {
    return parseWebkitGpu(run("python3", ["-c", WEBKIT_GPU_SCRIPT]));
  } catch {
    return null;
  }
}

/// Il percorso di disegno: «cpu» (llvmpipe e simili), «gpu» o «sconosciuto».
/// Il renderer viene da `webkit://gpu` (`gpu`, la fonte migliore) o da
/// WebGL, se WebKit non lo nasconde; le librerie GL mappate dai processi
/// della WebView sono la prova accanto.
export function renderPath({ gpu = null, webgl = null, libraries = [] } = {}) {
  const fromWebgl = webgl && !MASKED.test(webgl) ? webgl : null;
  const renderer = gpu?.renderer ?? fromWebgl;
  const path = !renderer ? "sconosciuto" : SOFTWARE.test(renderer) ? "cpu" : "gpu";
  return { path, renderer, source: gpu?.renderer ? "webkit://gpu" : fromWebgl ? "webgl" : null, webgl, vblank: gpu ? `${gpu.vblank ?? "?"}, ${gpu.vblankRate ?? "?"}` : null, gpu, libraries };
}

/// Le librerie GL mappate da ogni processo in `pids` (Linux; altrove vuoto).
export function glLibraries(processes) {
  const seen = new Set();
  for (const { pid } of processes) {
    try {
      for (const line of readFileSync(`/proc/${pid}/maps`, "utf8").split("\n")) {
        const name = line.split("/").pop();
        if (name && GL_LIBS.test(name)) seen.add(name);
      }
    } catch {
      // uscito, o non Linux
    }
  }
  return [...seen].sort();
}

const round1 = (x) => Math.round(x * 10) / 10;

/// Il percentile `p` (0–1) a rango più vicino, come la sonda.
function percentile(sorted, p) {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))];
}

/// Statistica dei delta fra fotogrammi rispetto al periodo `periodMs`:
/// mediana, p90, p95, massimo e fotogrammi persi (ogni delta conta
/// round(delta / P) − 1 fotogrammi mancati). `null` senza delta.
export function frameStats(deltas, periodMs) {
  if (!deltas?.length) return null;
  const sorted = [...deltas].sort((a, b) => a - b);
  const lost = deltas.reduce((sum, d) => sum + Math.max(0, Math.round(d / periodMs) - 1), 0);
  const total = deltas.reduce((sum, d) => sum + d, 0);
  return {
    count: deltas.length,
    median: round1(percentile(sorted, 0.5)),
    p90: round1(percentile(sorted, 0.9)),
    p95: round1(percentile(sorted, 0.95)),
    max: round1(sorted.at(-1)),
    lost,
    lostPerSecond: round1((lost * 1000) / total),
    hz: round1(1000 / percentile(sorted, 0.5)),
  };
}

/// Il thread principale bloccato in ogni ripetizione di un gesto: per la
/// ripetizione i, fra `marks[i]` e l'inizio della successiva (o `stopped`),
/// il buco più lungo fra due giri del timer che finisce lì dentro, 0 se non
/// ce n'è. Torna anche la mediana, il massimo e la somma dei buchi oltre
/// 50 ms (i long task).
export function blockedPerRepetition({ gaps, marks, stopped }) {
  const ends = [...marks.slice(1), stopped];
  const perRep = marks.map((from, i) => {
    let longest = 0;
    for (const [end, gap] of gaps) if (end >= from && end < ends[i] && gap > longest) longest = gap;
    return round1(longest);
  });
  const sorted = [...perRep].sort((a, b) => a - b);
  return {
    perRep,
    median: sorted.length ? round1(percentile(sorted, 0.5)) : null,
    max: sorted.length ? sorted.at(-1) : null,
    over50ms: round1(gaps.filter(([, gap]) => gap > 50).reduce((sum, [, gap]) => sum + gap, 0)),
  };
}

/// F4: quanto ci mette una scheda a mostrarsi dopo il clic sulla sua
/// linguetta. `arm(selettore, testo)` ascolta, in cattura, la prima pressione
/// del puntatore (il suo `timeStamp` è sull'orologio di `performance.now()`)
/// e guarda a ogni fotogramma se un elemento visibile che risponde al
/// selettore contiene il testo: trovato, aspetta il fotogramma dopo, quello
/// in cui il contenuto è già dipinto, e torna i ms dalla pressione. `null`
/// se in 15 s non si vede, o se la pressione non è arrivata.
export const SWITCH_SCRIPT = `
if (!window.__fubSwitch) {
  window.__fubSwitch = {
    arm(selector, text) {
      return new Promise((done) => {
        let pressed = null;
        const press = (event) => {
          if (pressed === null) pressed = event.timeStamp;
          document.removeEventListener("pointerdown", press, true);
          document.removeEventListener("mousedown", press, true);
        };
        document.addEventListener("pointerdown", press, true);
        document.addEventListener("mousedown", press, true);
        const deadline = performance.now() + 15000;
        const seen = () => {
          for (const element of document.querySelectorAll(selector)) {
            if (element.offsetParent !== null && (element.textContent ?? "").includes(text)) return true;
          }
          return false;
        };
        const tick = () => {
          if (performance.now() > deadline) {
            document.removeEventListener("pointerdown", press, true);
            document.removeEventListener("mousedown", press, true);
            done(null);
            return;
          }
          if (pressed !== null && seen()) {
            requestAnimationFrame((painted) => done(Math.round((painted - pressed) * 10) / 10));
            return;
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
    },
  };
}
return true;`;

/// Il thread principale di F4, dove ogni giro ha due ripetizioni: verso il
/// foglio (le pari) e di ritorno alla nota (le dispari). Per ciascuna delle
/// due direzioni, il buco più lungo per giro (con la sua mediana) e la somma
/// dei buchi del giro (con la sua mediana): il primo dice se un fotogramma si
/// perde, la seconda quanto lavoro fa il thread principale per il cambio.
export function switchBlocked({ gaps, marks, stopped }) {
  const ends = [...marks.slice(1), stopped];
  const reps = marks.map((from, i) => {
    let longest = 0;
    let total = 0;
    for (const [end, gap] of gaps) {
      if (end < from || end >= ends[i]) continue;
      total += gap;
      if (gap > longest) longest = gap;
    }
    return { longest: round1(longest), total: round1(total) };
  });
  const side = (parity) => {
    const mine = reps.filter((_, i) => i % 2 === parity);
    const median = (key) => {
      const sorted = mine.map((rep) => rep[key]).sort((a, b) => a - b);
      return sorted.length ? round1(percentile(sorted, 0.5)) : null;
    };
    return { longest: mine.map((rep) => rep.longest), total: mine.map((rep) => rep.total), longestMedian: median("longest"), totalMedian: median("total") };
  };
  return { sheet: side(0), note: side(1) };
}

/// La mediana di una serie di ms, `null` senza campioni o con uno mancante.
export function medianMs(values) {
  if (!values.length || values.some((value) => value === null)) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return round1(percentile(sorted, 0.5));
}
