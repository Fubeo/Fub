#!/usr/bin/env node
// I test Rust che leggono il client, i documenti o gli script.
//
// **Perché.** Una PR che cambia soltanto l'interfaccia o i documenti non
// tocca un byte di ciò che quasi tutti i test Rust provano: rifarli dà l'esito
// che hanno già dato su `main`. Alcuni però leggono proprio quei file (i
// mirror TypeScript, le fixture condivise, i numeri scritti nei documenti), e
// quelli devono girare. Qui si ricava quali sono, dai sorgenti: un elenco
// scritto a mano resterebbe indietro al primo test nuovo.
//
// La regola, per ogni crate del workspace: un file `.rs` legge il client se
// una sua riga di codice nomina uno dei posti di `POSTI`, oppure la radice del
// repository da sola (`"../.."`), da cui si arriva ovunque. Un modulo di
// sostegno senza `#[test]` (`tests/common/mod.rs`) passa la regola a chi usa
// le sue funzioni che leggono. Nel dubbio un test entra: costa solo tempo.
//
// **L'elenco si prova da sé.** Una corsa completa (`--corri`) fa girare prima
// i test dell'elenco, poi tutti gli altri con quei posti portati via dal
// repository. Un test che legge il client e che la regola non vede diventa
// rosso nella PR che lo aggiunge, non dopo l'unione.
//
// Uso:
//   node .github/scripts/prove-del-client.mjs            stampa il filtro di nextest
//   node .github/scripts/prove-del-client.mjs --corri    tutti i test, in due tempi
//   node .github/scripts/prove-del-client.mjs --corri --solo   soltanto quelli dell'elenco
//   node .github/scripts/prove-del-client.mjs --self-test
//
// Niente dipendenze npm, come gli altri script di questa cartella.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { sectionName } from "./cargo-lines.mjs";
import { crateDelWorkspace } from "./workspace-members.mjs";

/**
 * I posti che una PR senza codice nativo può cambiare: gli stessi che il
 * filtro `nativo` di `cosa cambia` (`ci.yml`) lascia fuori. Con i `.md` alla
 * radice sono ciò che la corsa completa porta via per la seconda metà.
 */
const POSTI = ["apps/client", "docs", ".claude", ".github/scripts"];

/** Una riga di codice che arriva a uno dei posti, o alla radice da sola. */
const LEGGE = [
  /apps\/client/,
  /(?:^|["/\s`(])docs\//,
  /\.claude\b/,
  /\.github\//,
  /"\/?(?:\.\.\/)+[A-Z_]+\.md"/,
  /"\/?\.\.\/\.\.\/?"/,
];

/**
 * File che nominano la radice e non leggono nessuno dei posti, con la
 * ragione. La seconda metà della corsa completa lo prova.
 */
const SOLO_NATIVI = new Map([
  ["crates/fub-wasm-host/tests/common/mod.rs", "dalla radice prende gli esempi da compilare (`esempi/`)"],
]);

/** Il codice di un file: le righe di solo commento sono vuote. */
const codice = (testo) =>
  testo
    .split("\n")
    .map((riga) => (/^\s*\/\//.test(riga) ? "" : riga))
    .join("\n");

const legge = (testo) => testo.split("\n").some((riga) => LEGGE.some((r) => r.test(riga)));

function* rs(cartella) {
  if (!fs.existsSync(cartella)) return;
  for (const voce of fs.readdirSync(cartella, { withFileTypes: true })) {
    const file = path.join(cartella, voce.name);
    if (voce.isDirectory()) yield* rs(file);
    else if (voce.name.endsWith(".rs")) yield file;
  }
}

/** Il nome del crate e gli eseguibili di prova (nome → file) del manifest. */
function manifesto(cartella) {
  let sezione = null;
  let nome = null;
  let autotests = true;
  let corrente = null;
  const prove = [];
  for (const riga of fs.readFileSync(path.join(cartella, "Cargo.toml"), "utf8").split("\n")) {
    const testo = riga.trim();
    const s = sectionName(testo);
    if (s !== null) {
      sezione = s;
      corrente = testo.startsWith("[[test]]") ? {} : null;
      if (corrente) prove.push(corrente);
      continue;
    }
    const m = testo.match(/^([A-Za-z0-9_-]+)\s*=\s*"?([^"#]*?)"?\s*(?:#.*)?$/);
    if (m === null) continue;
    if (sezione === "package" && m[1] === "name") nome = m[2];
    if (sezione === "package" && m[1] === "autotests") autotests = m[2] !== "false";
    if (corrente) corrente[m[1]] = m[2];
  }
  const eseguibili = new Map(prove.map((p) => [p.name, p.path ?? `tests/${p.name}.rs`]));
  const tests = path.join(cartella, "tests");
  if (autotests && fs.existsSync(tests)) {
    for (const voce of fs.readdirSync(tests, { withFileTypes: true })) {
      const n = voce.name.replace(/\.rs$/, "");
      if (voce.isFile() && n !== voce.name) eseguibili.set(n, `tests/${voce.name}`);
      if (voce.isDirectory() && fs.existsSync(path.join(tests, voce.name, "main.rs"))) {
        eseguibili.set(n, `tests/${voce.name}/main.rs`);
      }
    }
  }
  return { nome, eseguibili };
}

const parole = (testo) => new Set(testo.match(/\w+/g));
const nomina = (testo, nomi) => nomi.size > 0 && !nomi.isDisjointFrom(parole(testo));

const VOCE = /^(pub(?:\([^)]*\))?\s+)?(?:(?:(?:const|async|unsafe|extern(?:\s+"[^"]*")?)\s+(?=(?:(?:async|unsafe|extern(?:\s+"[^"]*")?)\s+)*fn\b))*(fn|const|static|struct|enum|type|impl|macro_rules!))(?![A-Za-z0-9_])\s*([A-Za-z0-9_]*)/;

/** Il tipo di un `impl`: quello dopo `for`, se c'è, senza il suo percorso. */
const TIPO = /^impl\b(?:\s*<.*?>(?=\s))?\s+(?:.*\sfor\s+)?[&\s]*(?:\w+::)*(\w+)/;

/**
 * I nomi che leggono uno dei posti, da soli o per mezzo di un altro nome che
 * legge, fra le voci dei file dati. Un nome privato vale nel suo file, uno
 * pubblico per tutti: esce soltanto questo. Un `impl` che legge vale per il suo
 * tipo. Le voci di un modulo scritto nel file (`mod tests {`) contano come le
 * altre, e il suo inizio chiude la voce di prima.
 */
function nomiCheLeggono(moduli) {
  const pezzi = [];
  for (const [file, testo] of moduli) {
    let pezzo = null;
    let dentro = false;
    for (const riga of testo.split("\n")) {
      if (/^(?:pub(?:\([^)]*\))?\s+)?mod\s+\w+\s*\{/.test(riga)) [dentro, pezzo] = [true, null];
      const voce = dentro ? riga.replace(/^ {4}(?! )/, "") : riga;
      const m = voce.match(VOCE);
      if (m) {
        const nome = m[2] === "impl" ? voce.match(TIPO)?.[1] : m[3];
        pezzi.push((pezzo = { file, nome, impl: m[2] === "impl", pubblico: m[1] !== undefined, testo: voce.slice(m[0].length) }));
      } else if (pezzo) pezzo.testo += `\n${riga}`;
      if (riga.startsWith("}")) dentro = false;
    }
  }
  const letti = new Set();
  for (let prima = -1; prima !== letti.size; ) {
    prima = letti.size;
    for (const p of pezzi) {
      const visti = new Set([...letti].filter((q) => q.pubblico || q.file === p.file).map((q) => q.nome));
      if (!legge(p.testo) && !nomina(p.testo, visti)) continue;
      for (const q of p.impl ? pezzi.filter((q) => q.file === p.file && q.nome === p.nome) : [p]) letti.add(q);
    }
  }
  return new Set([...letti].filter((p) => p.pubblico).map((p) => p.nome));
}

/**
 * Il modulo di un file di `src/`, sceso finché ogni passo è un `mod` scritto
 * nel file sopra senza `#[path]`: il prefisso che resta basta a trovarlo.
 */
function modulo(cartella, file) {
  const passi = path.relative(path.join(cartella, "src"), file).replace(/\.rs$/, "").split(path.sep);
  if (passi.at(-1) === "mod") passi.pop();
  if (["lib", "main", "bin"].includes(passi[0])) return null;
  let i = 1;
  for (; i < passi.length; i++) {
    const sopra = path.join(cartella, "src", ...passi.slice(0, i));
    const testo = "\n" + [`${sopra}.rs`, path.join(sopra, "mod.rs")].filter((f) => fs.existsSync(f)).map((f) => fs.readFileSync(f, "utf8")).join("\n");
    const m = testo.match(new RegExp(`(.*)\\n\\s*(?:pub(?:\\([^)]*\\))?\\s+)?mod\\s+${passi[i]};`));
    if (m === null || m[1].includes("#[path")) break;
  }
  return passi.slice(0, i).join("::");
}

/** I pezzi del filtro di un crate: eseguibile → moduli (`null`: tutto). */
function delCrate(radice, cartella, errori) {
  const { nome, eseguibili } = manifesto(cartella);
  const scelti = new Map();
  const aggiungi = (chi, modulo) => {
    if (modulo === null || scelti.get(chi) === null) scelti.set(chi, null);
    else scelti.set(chi, (scelti.get(chi) ?? new Set()).add(modulo));
  };
  const relativo = (file) => path.relative(cartella, file).split(path.sep).join("/");

  // I test dentro i sorgenti.
  const sorgenti = new Map([...rs(path.join(cartella, "src"))].map((f) => [f, codice(fs.readFileSync(f, "utf8"))]));
  const lettori = nomiCheLeggono(sorgenti);
  for (const [file, testo] of sorgenti) {
    if (!legge(testo) && !nomina(testo, lettori)) continue;
    aggiungi(`package(=${nome}) & not kind(=test)`, modulo(cartella, file));
  }

  // I test di `tests/`: un eseguibile, o un modulo di un eseguibile.
  const file = new Map([...rs(path.join(cartella, "tests"))].map((f) => [relativo(f), codice(fs.readFileSync(f, "utf8"))]));
  const daRadice = (f) => path.relative(radice, path.join(cartella, f)).split(path.sep).join("/");
  const cima = (f) => f.split("/")[1].replace(/\.rs$/, "");
  const haTest = (f) => /#\[(?:\w+::)*test\b/.test(file.get(f));
  const esegue = new Set(eseguibili.values());
  // Un modulo di sostegno può avere anche test suoi: lo dice chi lo chiama.
  const chiamato = (f) => [...file].some(([g, testo]) => cima(g) !== cima(f) && new RegExp(`\\b${cima(f)}::`).test(testo));
  const nativo = (f) => SOLO_NATIVI.has(daRadice(f));
  const nomi = nomiCheLeggono([...file].filter(([f]) => !esegue.has(f) && !nativo(f) && (!haTest(f) || chiamato(f))));
  const letti = [...file]
    .filter(([f, testo]) => (esegue.has(f) || haTest(f)) && !nativo(f) && (legge(testo) || nomina(testo, nomi)))
    .map(([f]) => f);
  for (const f of letti) {
    const suo = [...eseguibili].filter(([n, p]) => p === f || (f.startsWith(`tests/${n}/`) && n === cima(f)));
    for (const [n] of suo) aggiungi(`binary_id(=${nome}::${n})`, null);
    const ospiti = [...eseguibili].filter(([, p]) => new RegExp(`^\\s*(?:pub\\s+)?mod\\s+${cima(f)};`, "m").test(file.get(p) ?? ""));
    for (const [n] of ospiti) aggiungi(`binary_id(=${nome}::${n})`, cima(f));
    if (suo.length + ospiti.length === 0) errori.push(`${nome}: ${f} legge il client, ma nessun eseguibile di prova lo dichiara`);
  }
  return scelti;
}

/** Il filtro di nextest (`-E`) dei test che leggono uno dei posti. */
export function filtro(radice, cartelle) {
  const errori = [];
  const pezzi = [];
  for (const cartella of cartelle) {
    for (const [chi, moduli] of delCrate(radice, cartella, errori)) {
      pezzi.push(moduli === null ? `(${chi})` : `(${chi} & test(/^(${[...moduli].sort().join("|")})::/))`);
    }
  }
  if (pezzi.length === 0) errori.push("nessun test legge il client: la regola non riconosce più niente");
  return { espressione: pezzi.sort().join(" + "), errori };
}

function cartelleDelWorkspace(radice) {
  const { file, violazioni } = crateDelWorkspace(radice);
  if (violazioni.length) throw new Error(violazioni.join("\n"));
  return file.map((manifest) => path.dirname(manifest));
}

// ——— La corsa ——————————————————————————————————————————————————————————————

const nextest = (radice, argomenti) =>
  spawnSync("cargo", ["nextest", "run", "--no-fail-fast", "--profile", "ci", ...argomenti], { cwd: radice, stdio: "inherit" });

function scrivi(radice, file, argomenti) {
  const uscita = fs.openSync(file, "w");
  const r = spawnSync("cargo", argomenti, { cwd: radice, stdio: ["ignore", uscita, "inherit"] });
  fs.closeSync(uscita);
  if (r.status !== 0) throw new Error(`cargo ${argomenti.join(" ")}: uscita ${r.status}`);
}

/** Il file che, nella cartella dei file portati via, dice di chi sono e dove tornano. */
const NOMI = "nomi.json";

/**
 * Rimette i file di una cartella `senza-client-*`, uno alla volta: uno che non
 * torna non ferma gli altri. Un posto che c'è di nuovo non si sovrascrive. La
 * cartella se ne va solo vuota; ritorna ciò che non è tornato.
 */
function rimettiDa(via) {
  const { posti } = JSON.parse(fs.readFileSync(path.join(via, NOMI), "utf8"));
  const rimasti = [];
  for (const [da, nome] of [...posti].reverse()) {
    const a = path.join(via, nome);
    if (!fs.existsSync(a)) continue;
    try {
      if (fs.existsSync(da)) throw new Error("il posto c'è già");
      fs.renameSync(a, da);
    } catch (e) {
      rimasti.push(`${a} → ${da}: ${e.message}`);
    }
  }
  if (!rimasti.length) fs.rmSync(via, { recursive: true, force: true });
  return rimasti;
}

const vivo = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
};

/** Rimette i file che una corsa di questo checkout, uccisa a metà, ha lasciato fuori. */
export function rimettiInterrotte(radice) {
  const accanto = path.dirname(radice);
  for (const nome of fs.readdirSync(accanto).filter((n) => n.startsWith("senza-client-"))) {
    const via = path.join(accanto, nome);
    let di;
    try {
      di = JSON.parse(fs.readFileSync(path.join(via, NOMI), "utf8"));
    } catch {
      continue; // di una versione vecchia, o non nostra: non si tocca
    }
    if (di.radice !== radice) continue;
    if (vivo(di.pid)) throw new Error(`un'altra corsa (pid ${di.pid}) tiene i file di questo checkout in ${via}`);
    const rimasti = rimettiDa(via);
    if (rimasti.length) throw new Error(`una corsa interrotta ha lasciato file fuori dal repository:\n${rimasti.join("\n")}`);
    console.log(`rimessi i file di una corsa interrotta (${via})`);
  }
}

/** Porta via i posti e i `.md` della radice; ritorna come rimetterli. */
export function portaVia(radice) {
  // Accanto al repository, non dentro: un test che lo percorre non li trova.
  const via = fs.mkdtempSync(path.join(path.dirname(radice), "senza-client-"));
  const md = fs.readdirSync(radice).filter((n) => n.endsWith(".md"));
  const posti = [...POSTI, ...md]
    .map((posto) => path.join(radice, posto))
    .filter((da) => fs.existsSync(da))
    .map((da, i) => [da, String(i)]);
  // I nomi prima degli spostamenti: chi viene ucciso a metà lascia scritto
  // dove torna ogni file.
  fs.writeFileSync(path.join(via, NOMI), JSON.stringify({ radice, pid: process.pid, posti }));
  const rimetti = () => {
    if (!fs.existsSync(via)) return;
    const rimasti = rimettiDa(via);
    if (rimasti.length) throw new Error(`file non rimessi:\n${rimasti.join("\n")}`);
  };
  try {
    for (const [da, nome] of posti) fs.renameSync(da, path.join(via, nome));
  } catch (e) {
    rimetti();
    throw e;
  }
  return rimetti;
}

function corri(radice, espressione, solo) {
  console.log(`== i test che leggono il client, i documenti o gli script${solo ? " (soltanto questi: il codice nativo non cambia)" : ""}`);
  const prima = nextest(radice, ["--workspace", "-E", espressione]);
  if (solo || prima.signal) return prima.status ?? 1;

  // Gli eseguibili già compilati, come li descrive nextest: senza, cargo
  // vedrebbe sparire i file inclusi nei test e ricompilerebbe.
  const log = fs.mkdtempSync(path.join(os.tmpdir(), "prove-del-client-"));
  const [meta, binari] = [path.join(log, "cargo.json"), path.join(log, "binari.json")];
  scrivi(radice, meta, ["metadata", "--format-version", "1"]);
  scrivi(radice, binari, ["nextest", "list", "--workspace", "--list-type", "binaries-only", "--message-format", "json"]);
  console.log("\n== tutti gli altri, senza il client, i documenti e gli script");
  // Ctrl+C e il terminale chiuso arrivano anche a nextest, che finisce da sé:
  // qui si resta vivi per rimettere i file.
  for (const segnale of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(segnale, () => {});
  const rimetti = portaVia(radice);
  let dopo;
  try {
    dopo = nextest(radice, ["--cargo-metadata", meta, "--binaries-metadata", binari, "-E", `not (${espressione})`]);
  } finally {
    rimetti();
    fs.rmSync(log, { recursive: true, force: true });
  }
  if (dopo.status !== 0) {
    console.log(
      "\nUn test rosso soltanto in questa metà legge un file che qui manca: la regola di\n" +
        ".github/scripts/prove-del-client.mjs (`LEGGE`) deve riconoscerlo.",
    );
  }
  return prima.status || dopo.status ? 1 : 0;
}

// ——— L'autoprova ———————————————————————————————————————————————————————————

function autoprova() {
  const radice = fs.mkdtempSync(path.join(os.tmpdir(), "prove-del-client-autoprova-"));
  const metti = (file, testo) => {
    fs.mkdirSync(path.dirname(path.join(radice, file)), { recursive: true });
    fs.writeFileSync(path.join(radice, file), testo);
  };
  const rotti = [];
  const atteso = (cosa, vero) => void (vero || rotti.push(cosa));
  try {
    metti("crates/uno/Cargo.toml", '[package]\nname = "uno"\nautotests = false\n[[test]]\nname = "tutti"\npath = "tests/tutti.rs"\n[[test]]\nname = "mirror"\npath = "tests/mirror.rs"\n');
    metti("crates/uno/src/lib.rs", "// apps/client nei commenti non conta\nfn a() {}\n");
    metti("crates/uno/src/esce.rs", '#[path = "altrove.rs"]\nmod prove;\n\nmod tests;\n');
    metti("crates/uno/src/esce/prove.rs", 'const F: &str = "../../apps/client/public";\n');
    metti("crates/uno/src/entra.rs", "mod dentro;\n");
    metti("crates/uno/src/entra/dentro.rs", 'const F: &str = "../../apps/client/public";\n');
    metti("crates/uno/src/esce/tests.rs", 'const F: &str = "../../apps/client/public";\n');
    metti("crates/uno/src/aiuto.rs", 'mod tests {\n    fn file() { q("../../apps/client/x") }\n    pub(crate) fn carattere() { file() }\n}\n');
    metti("crates/uno/src/usa.rs", "mod sotto;\nmod tests {\n    use crate::aiuto::tests::carattere;\n}\n");
    metti("crates/uno/src/omonimo.rs", "fn file() {}\nfn b() { file() }\n");
    metti("crates/uno/src/usa/sotto.rs", "pub fn vicina() {\n    1\n}\nmod tests {\n    use crate::aiuto::tests::carattere;\n}\n");
    metti("crates/uno/src/chiama.rs", "fn c() { vicina() }\n");
    metti("crates/uno/tests/tutti.rs", "mod common;\nmod legge;\nmod usa;\nmod chiama;\nmod attende;\nmod niente;\n");
    metti("crates/uno/tests/mirror.rs", '#[test]\nfn a() { b("/../../apps/client/src/x.ts") }\n');
    metti("crates/uno/tests/legge.rs", '#[test]\nfn a() { b("../../../docs/a.md") }\n');
    metti("crates/uno/tests/common/mod.rs", 'pub fn radice() -> P {\n  q("../..")\n}\npub fn vettori() -> V {\n  radice()\n}\npub fn altro() {}\npub(crate) async unsafe fn lenta() {\n  radice()\n}\n');
    metti("crates/uno/tests/common/altri.rs", "pub fn indiretto() {\n  super::vettori()\n}\n");
    metti("crates/uno/tests/usa.rs", "#[test]\nfn a() { common::radice(); }\n");
    metti("crates/uno/tests/chiama.rs", "#[test]\nfn a() { common::altri::indiretto(); }\n");
    metti("crates/uno/tests/attende.rs", "#[test]\nfn a() { common::lenta(); }\n");
    metti("crates/uno/tests/niente.rs", '#[test]\nfn a() { common::altro(); c("../../tests/fixtures/x.md"); }\n');
    metti("crates/due/Cargo.toml", '[package]\nname = "due"\n');
    metti("crates/due/tests/libero.rs", '#[test]\nfn a() { b("../../README.md") }\n');
    metti("crates/due/tests/muto.rs", '#[test]\nfn a() { b("notes/README.md") }\n');
    const due = [path.join(radice, "crates/uno"), path.join(radice, "crates/due")];
    const { espressione, errori } = filtro(radice, due);
    const voluto = [
      "(binary_id(=due::libero))",
      "(binary_id(=uno::mirror))",
      "(binary_id(=uno::tutti) & test(/^(attende|chiama|legge|usa)::/))",
      "(package(=uno) & not kind(=test) & test(/^(aiuto|entra::dentro|esce|esce::tests|usa|usa::sotto)::/))",
    ].join(" + ");
    atteso(`il filtro è ${espressione}, atteso ${voluto}`, espressione === voluto);
    atteso(`nessun errore, non ${errori}`, errori.length === 0);

    metti("crates/due/tests/orfano/pezzo.rs", '#[test]\nfn a() { b("apps/client") }\n');
    atteso("un file che nessuno dichiara è un errore", filtro(radice, due).errori.length === 1);

    metti("apps/client/x.ts", "");
    metti("docs/a.md", "");
    metti("README.md", "");
    const c = (f) => fs.existsSync(path.join(radice, f));
    // Un repository di prova in una cartella sua: accanto ci finisce il resto.
    const rimetti = portaVia(radice);
    atteso("i posti se ne vanno", !c("apps/client") && !c("docs") && !c("README.md") && c("crates/uno/Cargo.toml"));
    rimetti();
    atteso("i posti tornano", c("apps/client/x.ts") && c("docs/a.md") && c("README.md"));

    // Una corsa uccisa a metà: i file restano fuori, e la corsa dopo li rimette.
    portaVia(radice);
    const via = fs
      .readdirSync(path.dirname(radice))
      .filter((n) => n.startsWith("senza-client-"))
      .map((n) => path.join(path.dirname(radice), n, NOMI))
      .find((f) => fs.existsSync(f) && JSON.parse(fs.readFileSync(f, "utf8")).radice === radice);
    const errore = () => {
      try {
        rimettiInterrotte(radice);
        return "";
      } catch (e) {
        return e.message;
      }
    };
    atteso("una corsa viva non si tocca", errore().includes("un'altra corsa") && !c("docs"));
    const morta = spawnSync(process.execPath, ["-e", ""]).pid;
    fs.writeFileSync(via, JSON.stringify({ ...JSON.parse(fs.readFileSync(via, "utf8")), pid: morta }));
    metti("README.md", "nuovo");
    atteso("un posto che c'è già si dice", errore().includes("README.md"));
    atteso("e non ferma gli altri né si sovrascrive", c("docs/a.md") && fs.readFileSync(path.join(radice, "README.md"), "utf8") === "nuovo");
    fs.rmSync(path.join(radice, "README.md"));
    atteso("poi torna tutto", errore() === "" && c("README.md") && !fs.existsSync(via));
  } finally {
    fs.rmSync(radice, { recursive: true, force: true });
  }
  for (const r of rotti) console.error(`autoprova: ${r}`);
  if (rotti.length === 0) console.log("autoprova: il filtro trova chi legge il client, e i posti tornano");
  return rotti.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const argomenti = process.argv.slice(2);
  if (argomenti.includes("--self-test")) process.exit(autoprova());
  const radice = path.resolve(import.meta.dirname, "../..");
  if (argomenti.includes("--corri")) rimettiInterrotte(radice);
  const { espressione, errori } = filtro(radice, cartelleDelWorkspace(radice));
  for (const [file] of SOLO_NATIVI) {
    if (!fs.existsSync(path.join(radice, file))) errori.push(`SOLO_NATIVI nomina ${file}, che non c'è più`);
  }
  if (errori.length) {
    console.error(errori.join("\n"));
    process.exit(1);
  }
  if (argomenti.includes("--corri")) process.exit(corri(radice, espressione, argomenti.includes("--solo")));
  console.log(espressione);
}
