// La memoria di Fub vista dal sistema: i processi discendenti del driver
// (l'app, i processi della WebView), letti da `/proc`. Soltanto Linux; altrove
// il referto dice che la misura manca invece di inventarla.
//
// Si somma la PSS (`smaps_rollup`): una pagina condivisa fra l'app e i
// processi della WebView conta una volta sola, divisa fra chi la usa. La RSS
// accanto, per confronto con ciò che mostrano i monitor di sistema, e la PSS
// finita nello swap (`SwapPss`): una macchina sotto carico può spostarci le
// pagine dell'app, e la PSS scende senza che la memoria sia tornata.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/// Il nome di chi misura sta fuori dal conto: il driver e il suo driver nativo.
const DRIVERS = new Set(["tauri-driver", "WebKitWebDriver", "msedgedriver"]);

function stat(pid) {
  try {
    const raw = readFileSync(`/proc/${pid}/stat`, "utf8");
    // Il nome sta fra parentesi e può contenerne: si taglia sull'ultima.
    const close = raw.lastIndexOf(")");
    const comm = raw.slice(raw.indexOf("(") + 1, close);
    const fields = raw.slice(close + 2).split(" ");
    // utime e stime, i campi 14 e 15 di proc(5), in tick di `CLK_TCK`.
    return { pid, comm, state: fields[0], ppid: Number(fields[1]), session: Number(fields[3]), ticks: Number(fields[11]) + Number(fields[12]) };
  } catch {
    return null;
  }
}

function rollup(pid) {
  try {
    const text = readFileSync(`/proc/${pid}/smaps_rollup`, "utf8");
    const kib = (name) => Number(new RegExp(`^${name}:\\s+(\\d+) kB`, "m").exec(text)?.[1] ?? 0);
    // La PSS divisa per tipo: memoria anonima (heap, JIT), file mappati e
    // memoria condivisa (i buffer che WebKitGTK passa fra i processi).
    return { pss: kib("Pss"), rss: kib("Rss"), swap: kib("SwapPss"), anon: kib("Pss_Anon"), file: kib("Pss_File"), shmem: kib("Pss_Shmem") };
  } catch {
    return null;
  }
}

/// Il gruppo di un processo nel referto: l'app, i processi di WebKitGTK, o
/// «altro» (un aiutante che la WebView ha lanciato).
function group(comm) {
  if (/^WebKitWebProces|^WebKitWebProcess/.test(comm)) return "webview";
  if (/^WebKitNetworkPr/.test(comm)) return "rete";
  if (/^WebKitGPUProces/.test(comm)) return "gpu";
  if (/^fub/.test(comm)) return "app";
  return "altro";
}

const allProcesses = () => readdirSync("/proc").filter((name) => /^\d+$/.test(name)).map(Number).map(stat).filter(Boolean);

/// I processi vivi della sessione `sid` (`setsid`), anche quelli passati a init
/// perché il padre è uscito. Soltanto Linux; altrove `null`.
export function sessionProcesses(sid) {
  if (process.platform !== "linux") return null;
  return allProcesses().filter((proc) => proc.session === sid && proc.state !== "Z" && proc.state !== "X");
}

/// I discendenti vivi di `root` che non sono un driver: l'app e i processi
/// della sua WebView, `{ pid, comm, state, ppid, ticks, group }`. Un processo
/// zombie (già uscito, non ancora raccolto dal padre) non conta. Soltanto
/// Linux; altrove `null`.
export function descendants(root) {
  if (process.platform !== "linux") return null;
  const all = allProcesses();
  const children = new Map();
  for (const proc of all) {
    if (!children.has(proc.ppid)) children.set(proc.ppid, []);
    children.get(proc.ppid).push(proc);
  }
  const found = [];
  const queue = [...(children.get(root) ?? [])];
  while (queue.length) {
    const proc = queue.shift();
    queue.push(...(children.get(proc.pid) ?? []));
    if (DRIVERS.has(proc.comm) || proc.state === "Z" || proc.state === "X") continue;
    found.push({ ...proc, group: group(proc.comm) });
  }
  return found;
}

/// I tick di CPU (utente più sistema) dei discendenti di `root`, per processo:
/// due letture danno la CPU con `cpuPercent`. `null` fuori da Linux.
export function cpuTicks(root) {
  const found = descendants(root);
  return found && found.map(({ pid, comm, group, ticks }) => ({ pid, comm, group, ticks }));
}

/// `CLK_TCK` di Linux: 100 su ogni architettura che Fub costruisce.
const CLK_TCK = 100;

/// La CPU fra due letture di `cpuTicks` lontane `ms`, per gruppo, in % di un
/// core (200 vuol dire due core pieni). Un processo nato in mezzo conta da
/// zero. `null` se manca una lettura.
export function cpuPercent(before, after, ms) {
  if (!before || !after || !(ms > 0)) return null;
  const start = new Map(before.map((proc) => [proc.pid, proc.ticks]));
  const groups = {};
  for (const proc of after) {
    const used = proc.ticks - (start.get(proc.pid) ?? 0);
    groups[proc.group] = (groups[proc.group] ?? 0) + used;
  }
  for (const key of Object.keys(groups)) groups[key] = Math.round(((groups[key] * (1000 / CLK_TCK)) / ms) * 1000) / 10;
  return groups;
}

/// Ciò che una lettura somma per gruppo.
const SUMMED = ["pss", "rss", "swap", "anon", "file", "shmem"];

/// Una lettura: i discendenti di `root`, uno per uno e raggruppati, in MiB.
export function sample(root) {
  const found = descendants(root);
  if (!found) return null;
  const seen = [];
  for (const proc of found) {
    const mem = rollup(proc.pid);
    if (mem) seen.push({ pid: proc.pid, comm: proc.comm, ppid: proc.ppid, ...mem });
  }
  const mib = (kib) => Math.round((kib / 1024) * 10) / 10;
  const groups = {};
  for (const proc of seen) {
    const key = group(proc.comm);
    groups[key] ??= { processes: 0, pss: 0, rss: 0, swap: 0, anon: 0, file: 0, shmem: 0 };
    groups[key].processes++;
    for (const field of SUMMED) groups[key][field] += proc[field];
  }
  for (const value of Object.values(groups)) for (const field of SUMMED) value[field] = mib(value[field]);
  return {
    pss: mib(seen.reduce((sum, proc) => sum + proc.pss, 0)),
    rss: mib(seen.reduce((sum, proc) => sum + proc.rss, 0)),
    swap: mib(seen.reduce((sum, proc) => sum + proc.swap, 0)),
    groups,
    processes: seen.map((proc) => ({ pid: proc.pid, comm: proc.comm, group: group(proc.comm), pss: mib(proc.pss), rss: mib(proc.rss), swap: mib(proc.swap), anon: mib(proc.anon), shmem: mib(proc.shmem) })),
  };
}

/// Tre letture a mezzo secondo l'una dall'altra; vale quella di mezzo per
/// PSS, perché un'allocazione di passaggio non sposti il numero.
export async function settled(root, pause) {
  const reads = [];
  for (let i = 0; i < 3; i++) {
    if (i > 0) await pause(500);
    const read = sample(root);
    if (!read) return null;
    reads.push(read);
  }
  reads.sort((a, b) => a.pss - b.pss);
  return reads[1];
}

/// La quiete dopo una chiusura (R1): la prima lettura `firstMs` dopo
/// `since`, poi una ogni `stepMs`; finisce quando due letture di fila
/// restano entro `stillMiB` l'una dall'altra (la memoria è ferma), oppure
/// quando è passato `maxMs` da `since` e ci sono almeno due letture. Una
/// raccolta che dura più di `maxMs` (sotto carico se n'è vista una di 70 s)
/// non lascia il giro con la sola prima lettura, quella che la seconda
/// raccolta abbassa ancora; `hardMaxMs` chiude comunque la quiete se le
/// letture mancano. `read` è una lettura con la raccolta forzata davanti, e
/// torna `{ pss }` o `null`.
///
/// Torna `soon`, la prima lettura, `lowest`, la più bassa, `stillAtMs`, quando
/// la memoria si è fermata (`null` se non si è fermata), e `reads`, ogni
/// lettura con il suo tempo dalla chiusura. Una lettura che manca (`null`)
/// non conta, non ferma la quiete e non è la più bassa.
export async function quiet(read, pause, { since, firstMs, stepMs, maxMs, hardMaxMs = maxMs * 6, stillMiB, now = Date.now }) {
  const elapsed = () => now() - since;
  const reads = [];
  let soon = null;
  let lowest = null;
  let stillAtMs = null;
  let previous = null;
  let valid = 0;
  await pause(Math.max(0, firstMs - elapsed()));
  for (;;) {
    const mem = await read();
    const atMs = elapsed();
    reads.push({ atMs, pss: mem?.pss ?? null });
    if (reads.length === 1) soon = mem;
    if (mem) {
      valid++;
      if (!lowest || mem.pss < lowest.pss) lowest = mem;
      if (previous && Math.abs(mem.pss - previous.pss) <= stillMiB) {
        stillAtMs = atMs;
        break;
      }
      previous = mem;
    }
    const next = elapsed() + stepMs;
    if ((next > maxMs && valid >= 2) || next > hardMaxMs) break;
    await pause(stepMs);
  }
  return { soon, lowest, stillAtMs, reads };
}

// La raccolta forzata della WebView (#284). WebKitGTK restituisce la memoria
// quando vuole, e senza una raccolta prima di ogni lettura la retta dei giri
// di R1 misurava quando lo faceva più che quanto restava. Dal processo
// dell'app WebKitGTK 4.1 non lo permette: la raccolta la fa un'estensione web
// (`raccolta.rs`) che il banco costruisce qui e che l'app carica soltanto con
// `FUB_BENCH_GC` (`crates/fub-app/src/bench_gc.rs`).

/// La variabile che accende il gancio nell'app: la cartella dell'estensione.
export const GC_ENV = "FUB_BENCH_GC";

const here = dirname(fileURLToPath(import.meta.url));

/// Costruisce l'estensione nella cartella `dir`, che esiste già, con `rustc`, senza Cargo né dipendenze.
/// Torna `{ dir }`, o `{ skipped }` col motivo: fuori da Linux, o se non si
/// costruisce.
export function buildCollector(dir, { platform = process.platform, run = execFileSync, rustc = process.env.RUSTC ?? "rustc" } = {}) {
  if (platform !== "linux") return { skipped: "la raccolta forzata esiste soltanto con WebKitGTK, su Linux" };
  try {
    run(rustc, [
      "--edition", "2024", "--crate-type", "cdylib", "--crate-name", "fub_banco_raccolta",
      "-C", "opt-level=2", "-C", "panic=abort", "-C", "strip=debuginfo",
      "-o", join(dir, "libfub-banco-raccolta.so"), join(here, "raccolta.rs"),
    ], { stdio: ["ignore", "pipe", "pipe"] });
    return { dir };
  } catch (error) {
    const detail = String(error?.stderr ?? error?.message ?? error).trim().split("\n").slice(-3).join(" ");
    return { skipped: `l'estensione della raccolta non si costruisce: ${detail}` };
  }
}

/// Lo script che chiede la raccolta alla pagina: `null` se l'estensione non
/// c'è, cioè se l'app non ha acceso il gancio.
export const COLLECT_SCRIPT = "return typeof window.__fubBenchGc === 'function' ? window.__fubBenchGc() : null;";

/// Una raccolta forzata, finita quando torna: la funzione dell'estensione
/// raccoglie e restituisce la memoria prima di rispondere. `on` dice se il
/// gancio c'era, `did` che cosa ha fatto (`raccolta.rs`), `ms` quanto ci ha
/// messo.
export async function collect(session) {
  const started = performance.now();
  const did = await session.execute(COLLECT_SCRIPT);
  const ms = Math.round(performance.now() - started);
  return typeof did === "number" ? { on: true, did, ms } : { on: false, ms };
}

/// La pendenza di una serie di residui, in MiB per giro: la mediana delle
/// pendenze fra ogni coppia di giri (lo stimatore di Theil e Sen). La memoria
/// della WebView sale e scende a dente di sega col ritmo del suo GC, di
/// ±150 MiB: una lettura alta in cima o in fondo sposta la retta dei minimi
/// quadrati di decine di MiB per giro (#284), la mediana no, finché le letture
/// fuori ritmo restano meno di tre su dieci. Un giro senza lettura (`null`)
/// resta fuori e non sposta gli altri.
export function pendenza(ys) {
  const points = ys.map((y, i) => [i + 1, y]).filter(([, y]) => typeof y === "number" && Number.isFinite(y));
  const slopes = [];
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) slopes.push((points[j][1] - points[i][1]) / (points[j][0] - points[i][0]));
  }
  if (slopes.length === 0) return null;
  slopes.sort((a, b) => a - b);
  const mid = slopes.length >> 1;
  const median = slopes.length % 2 ? slopes[mid] : (slopes[mid - 1] + slopes[mid]) / 2;
  return Math.round(median * 100) / 100;
}

/// Un gradino di R1: una salita di più di `STEP_MIB` fra un giro e il
/// successivo. In 89 corse del runner (29 e 30 dicembre 2026) la WebView ne fa
/// al più `STEPS`, di 41–110 MiB, a un giro qualsiasi fra il secondo e il
/// quattordicesimo: cadendo a metà corsa spostano la mediana delle pendenze di
/// una decina di MiB per giro (#577), e scartare i primi giri non li toglie.
const STEP_MIB = 40;
const STEPS = 2;

/// La pendenza (`pendenza`) della serie senza i suoi gradini più alti, al più
/// `STEPS`: ciò che cresce a ogni giro. Dal terzo gradino in poi la salita
/// conta tutta, perché non è più la WebView che si assesta: una perdita che
/// sale oltre `STEP_MIB` a ogni giro ne perde due soli e resta visibile.
export function pendenzaSenzaGradini(ys) {
  const valid = ys.flatMap((y, i) => (typeof y === "number" && Number.isFinite(y) ? [i] : []));
  const steps = valid
    .slice(1)
    .map((at, k) => ({ at, rise: ys[at] - ys[valid[k]] }))
    .filter(({ rise }) => rise > STEP_MIB)
    .sort((a, b) => b.rise - a.rise)
    .slice(0, STEPS);
  return pendenza(ys.map((y, i) => (typeof y === "number" ? steps.reduce((rest, step) => (i >= step.at ? rest - step.rise : rest), y) : y)));
}

/// Che cosa la pagina tiene ancora a schede chiuse: gli elementi del documento
/// e le animazioni vive. La memoria della WebView sale e scende col suo GC e
/// con le cache di WebKit; questi numeri no. Una scheda chiusa che lascia
/// qualcosa nel documento li fa salire a ogni giro (sul PC Debian, a `main`
/// del 12 dicembre 2026: 2193 elementi e nessuna animazione in tutti e quindici
/// i giri). `null` se la pagina non risponde.
const PAGE_SCRIPT = 'return { elements: document.getElementsByTagName("*").length, animations: document.getAnimations().length };';

export async function pageCount(session) {
  try {
    return await session.execute(PAGE_SCRIPT);
  } catch {
    return null;
  }
}

/// I giri di R1: quindici di serie, oppure quelli di `--rounds=N`. Il giro
/// lungo della notte su `main` (`notte.sh`) ne chiede centoventi, circa un'ora
/// d'uso, per le perdite troppo piccole perché quindici giri le distinguano
/// dal rumore.
export function r1Rounds(arg) {
  if (arg === undefined) return 15;
  const n = Number(arg);
  if (!Number.isInteger(n) || n < 2 || n > 500) throw new Error(`--rounds=${arg}: vuole un intero da 2 a 500`);
  return n;
}

/// La memoria tenuta da un gruppo di processi, o da tutti: le pagine finite
/// nello swap sono ancora sue, e senza di loro una macchina sotto carico
/// farebbe scendere la misura mentre la memoria cresce. Lo swap è quasi tutto
/// memoria anonima: conta con la PSS e con l'anonima, non con la condivisa.
export function held(mem, field = "pss") {
  const mib = mem?.[field] ?? null;
  return mib === null || field === "shmem" ? mib : Math.round((mib + (mem.swap ?? 0)) * 10) / 10;
}

/// Il residuo di una lettura su quella ad app vuota, per l'insieme o per un
/// gruppo di processi; `null` se una delle due manca.
export function residueOver(empty) {
  return (mem, group, field) => {
    const [now, before] = [mem, empty].map((each) => held(group ? each?.groups[group] : each, field));
    return now === null || before === null ? null : Math.round((now - before) * 10) / 10;
  };
}

/// I valori dei giri di R1, scritti in `values`: per l'insieme e per ogni
/// gruppo di processi il residuo dopo il primo e l'ultimo giro e la sua
/// pendenza in MiB per giro, con e senza i gradini, e per ogni gruppo la pendenza della sola memoria
/// anonima e della sola memoria condivisa (`residue(mem, group, field)`);
/// poi gli elementi della pagina dopo il primo e l'ultimo giro e la loro
/// pendenza in elementi per giro. Restituisce le serie.
export function roundValues(rounds, groups, residue, values) {
  const trend = {};
  for (const group of [null, ...groups]) {
    const ys = rounds.map((r) => residue(r.closed, group));
    const key = group ? `R1.giri.${group}` : "R1.giri";
    trend[key] = ys;
    values[`${key}.primo.MiB`] = ys[0] ?? null;
    values[`${key}.ultimo.MiB`] = ys.at(-1) ?? null;
    values[`${key}.pendenza.MiB`] = pendenza(ys);
    values[`${key}.pendenza.senzaGradini.MiB`] = pendenzaSenzaGradini(ys);
    if (!group) continue;
    for (const field of ["anon", "shmem"]) {
      const part = rounds.map((r) => residue(r.closed, group, field));
      trend[`${key}.${field}`] = part;
      values[`${key}.${field}.pendenza.MiB`] = pendenza(part);
    }
  }
  const elements = rounds.map((r) => r.page?.elements ?? null);
  trend["R1.giri.elementi"] = elements;
  values["R1.giri.elementi.primo"] = elements[0] ?? null;
  values["R1.giri.elementi.ultimo"] = elements.at(-1) ?? null;
  values["R1.giri.elementi.pendenza"] = pendenza(elements);
  values["R1.giri.animazioni.ultimo"] = rounds.at(-1)?.page?.animations ?? null;
  return trend;
}
