// I processi del banco: il driver, l'app e la sua WebView finiscono con lui.
//
// Il driver nasce in una sessione sua (`detached`, cioè `setsid`): un nipote
// il cui padre è già uscito passa a init e non è più un discendente, ma resta
// in quella sessione. `WebKitNetworkProcess` è uno di questi: il 22 dicembre
// 2026 uno rimasto dal driver di prima teneva aperta la pipe dello stderr, e
// `node`, che la leggeva ancora, non è uscito per cinque ore.
import { spawn } from "node:child_process";
import { descendants, sessionProcesses } from "./memory.mjs";

const POLL_MS = 50;
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/// Avvia il driver. `onStderr(testo)` riceve il suo stderr, che l'app e
/// WebKitWebDriver ereditano. `child.failed` si rompe se il driver non parte o
/// se esce: chi lo aspetta non aspetta un processo che non c'è.
export function spawnDriver(command, argv, { env, onStderr }) {
  const child = spawn(command, argv, {
    env,
    stdio: ["ignore", "inherit", "pipe"],
    detached: process.platform !== "win32",
  });
  child.failed = new Promise((_, fail) => {
    child.once("error", (error) => fail(new Error(`il driver ${command} non parte: ${error.message}`)));
    child.once("exit", (code, signal) => fail(new Error(`il driver ${command} è uscito (${signal ?? code})`)));
  });
  // Un driver che esce quando lo si ferma non è un errore di nessuno.
  child.failed.catch(() => {});
  child.stderr.on("data", (chunk) => onStderr(chunk.toString("utf8")));
  return child;
}

/// Chi resta del driver: i processi della sua sessione, o fuori da Linux, dove
/// non si leggono, il driver soltanto.
function remaining(child) {
  const found = sessionProcesses(child.pid);
  if (found) return found;
  return child.exitCode === null && child.signalCode === null ? [{ pid: child.pid, comm: "driver" }] : [];
}

function send(child, signal) {
  if (process.platform === "win32") {
    child.kill();
    return;
  }
  // Il gruppo intero, poi chi nella sessione ha un gruppo suo.
  for (const pid of [-child.pid, ...remaining(child).map((proc) => proc.pid)]) {
    try {
      process.kill(pid, signal);
    } catch {
      // Già uscito.
    }
  }
}

/// Ferma il driver e tutto ciò che ha avviato, e torna quando sono usciti:
/// SIGTERM, poi SIGKILL a chi dopo `graceMs` è ancora vivo, detto nel log. Alla
/// fine chiude la pipe dello stderr, così non tiene vivo `node`.
export async function stopDriver(child, { graceMs, log }) {
  if (child?.pid === undefined) return;
  const names = () => remaining(child).map((proc) => `${proc.comm} ${proc.pid}`).join(", ");
  const gone = async (ms, again = () => {}) => {
    const deadline = performance.now() + ms;
    while (remaining(child).length > 0) {
      if (performance.now() > deadline) return false;
      again();
      await pause(POLL_MS);
    }
    return true;
  };
  send(child, "SIGTERM");
  if (!(await gone(graceMs))) {
    log(`· dopo ${graceMs / 1000} s da SIGTERM restano ${names()}: SIGKILL`);
    // A ogni giro: un processo può nascere fra la lettura e il segnale.
    if (!(await gone(graceMs, () => send(child, "SIGKILL")))) log(`⚠ restano vivi anche dopo SIGKILL: ${names()}`);
  }
  child.stderr.destroy();
}

/// Come `stopDriver`, ma subito e senza attese: per chi sta uscendo da un
/// segnale.
export function killDriver(child) {
  if (child?.pid !== undefined) send(child, "SIGKILL");
}

/// Aspetta che l'app della sessione appena chiusa e i processi della sua
/// WebView siano usciti, guardando i discendenti del driver per PID. Fub ha
/// un'istanza sola (plugin single-instance): un'app che parte mentre la
/// vecchia è ancora viva le cede, e il driver aspetta una finestra che non
/// arriva (S9 dopo S3 in T46, «UND_ERR_HEADERS_TIMEOUT»). Torna chi resta dopo
/// `ms` (nomi e PID), o una stringa vuota. Fuori da Linux i processi non si
/// leggono: una pausa.
export async function appLeft(driverPid, ms) {
  const deadline = performance.now() + ms;
  for (;;) {
    const left = descendants(driverPid);
    if (left === null) await pause(3_000);
    if (!left?.length) return "";
    if (performance.now() > deadline) return left.map((proc) => `${proc.comm} ${proc.pid}`).join(", ");
    await pause(POLL_MS);
  }
}

/// Un segnale al banco (la CI annullata, un `timeout`, Ctrl+C) non raggiunge il
/// driver, che ha una sessione sua: `clean`, senza attese, lo ferma e toglie la
/// cartella, poi il banco esce col codice del segnale.
export function cleanOnSignal(clean) {
  for (const [signal, code] of [["SIGHUP", 129], ["SIGINT", 130], ["SIGTERM", 143]]) {
    process.once(signal, () => {
      clean();
      process.exit(code);
    });
  }
}

/// La rete finale, da chiamare a lavoro finito. Se `node` esce da sé il timer
/// (`unref`) non scatta mai. Se scatta, la chiusura ha dimenticato qualcosa: il
/// referto è già scritto, quindi si dice che cosa resta aperto e si esce lo
/// stesso, perché un banco appeso ferma la CI di `main` per ore.
export function exitIfHeld(ms, log) {
  setTimeout(() => {
    log(`⚠ il banco ha finito ma qualcosa tiene vivo node (${process.getActiveResourcesInfo().join(", ")}): esco lo stesso`);
    process.exit();
  }, ms).unref();
}
