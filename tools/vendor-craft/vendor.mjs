#!/usr/bin/env node
// La copia di un motore Craft in `vendor/<motore>/` è derivata: l'upstream a
// uno SHA preciso più le patch di Fub in `vendor/<motore>/patches/`, in
// ordine. `upstream.lock` ne tiene la provenienza e le impronte di ogni file,
// prima e dopo le patch. I motori e i loro percorsi sono in `motori.mjs`.
//
//   node tools/vendor-craft/vendor.mjs <motore> update --rev <sha> [--tag <tag>] [--source <percorso o URL>]
//   node tools/vendor-craft/vendor.mjs [<motore>] check
//   node tools/vendor-craft/vendor.mjs <motore> verify-upstream [--source <percorso o URL>]
//   node tools/vendor-craft/vendor.mjs <motore> report --rev <sha> [--source <percorso o URL>]
//   node tools/vendor-craft/vendor.mjs <motore> gate
//   node tools/vendor-craft/vendor.mjs self-test
//
// `check` senza motore li controlla tutti.
//
// `report` è l'aggiornamento a vuoto: non tocca la copia, e dice che cosa
// `update --rev <sha>` troverebbe. Per ogni patch: se si applica così com'è,
// se si rifà a tre vie sui file nuovi (e quale sua parte cade perché
// l'upstream ha tolto il file), se l'upstream l'ha già assorbita, se ha un
// conflitto vero, e quali dei file che tocca l'upstream ha cambiato. Poi le
// dipendenze aggiunte e tolte, quelle da Git, le versioni del workspace, la
// `rust-version` rispetto a quella di Fub e i file `osservati` di
// `motori.mjs` che l'upstream ha cambiato.
// `gate` esegue, dopo un `update`, le prove che `motori.mjs` elenca per il
// motore (i test del motore e dell'adattatore, il catalogo servito, il
// corpus, i mirror, `cargo deny`) e le riassume in una tabella; non si ferma
// alla prima che fallisce.
//
// `update` estrae dall'upstream soltanto i percorsi gestiti, porta la pila di
// patch sulla revisione nuova (a tre vie dove serve, riscrivendo le patch
// rifatte) e sostituisce la copia soltanto se tutti i passi riescono.
// `self-test` prova le tre vie su un upstream finto, senza rete.
// `check` (senza rete, in CI) toglie l'intera pila in ordine inverso da una
// copia temporanea e ritrova le impronte dell'upstream: una modifica a mano
// che non sta in una patch lo fa fallire. `verify-upstream` (con rete)
// riscarica la revisione e ne confronta le impronte con il lock. Il `--tag`
// di `update` si scrive nel lock soltanto se nell'upstream punta proprio a
// `--rev`, e `verify-upstream` lo ricontrolla: un tag si può spostare, lo SHA
// no.
//
// Niente dipendenze npm, come i guard di `.github/scripts/`: usa `git` e
// `tar` del sistema.

import { execFileSync, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { MOTORI } from "./motori.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ABSENT = "none";

// Il motore su cui si lavora, fissato da `scegli` prima di ogni comando.
/// L'id del motore (`wordcraft`), il suo nome (`WordCraft`) e il repository.
let ID;
let NOME;
let REPOSITORY;
/// La copia di Fub dell'upstream, che il primo `update` scrive nel lock.
let MIRROR;
let VENDOR;
let LOCK;
let PATCHES;
/// I percorsi che vengono dall'upstream; il resto di `vendor/<motore>/`
/// (`UPSTREAM.md`, `upstream.lock`, `patches/`) è di Fub.
let MANAGED;

function scegli(id) {
  const motore = MOTORI[id];
  if (!motore) fail(`motore sconosciuto: ${id} (motori: ${Object.keys(MOTORI).join(", ")})`);
  ID = id;
  NOME = motore.nome;
  REPOSITORY = motore.repository;
  MIRROR = motore.mirror ?? "";
  VENDOR = path.join(ROOT, "vendor", id);
  LOCK = path.join(VENDOR, "upstream.lock");
  PATCHES = path.join(VENDOR, "patches");
  MANAGED = motore.gestiti;
}

class Failure extends Error {}

function fail(message) {
  throw new Failure(message);
}

function sha256(bytes) {
  return "sha256:" + crypto.createHash("sha256").update(bytes).digest("hex");
}

function git(args, options = {}) {
  return execFileSync("git", args, { maxBuffer: 1 << 30, stdio: ["pipe", "pipe", "pipe"], ...options });
}

/// Le cartelle temporanee, che `done` cancella all'uscita: un comando che
/// fallisce a metà non lascia in `/tmp` l'albero intero di un motore.
const temporary = [];

function tempdir(label) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `fub-vendor-${label}-`));
  temporary.push(dir);
  return dir;
}

function done() {
  for (const dir of temporary) fs.rmSync(dir, { recursive: true, force: true });
}

/// I file sotto i percorsi gestiti di `dir`, relativi e in ordine.
function managedFiles(dir) {
  const out = [];
  for (const managed of MANAGED) {
    const full = path.join(dir, managed);
    if (!fs.existsSync(full)) continue;
    if (fs.statSync(full).isFile()) {
      out.push(managed);
      continue;
    }
    for (const name of fs.readdirSync(full, { recursive: true })) {
      const rel = path.posix.join(managed, name.split(path.sep).join("/"));
      if (fs.statSync(path.join(dir, rel)).isFile()) out.push(rel);
    }
  }
  return out.sort();
}

/// Se `rel` sta sotto un percorso gestito di oggi. Un percorso tolto da
/// `gestiti` (l'upstream l'ha spostato e Fub lo prende altrove) esce dal
/// controllo della copia, e `update` ne toglie i file.
function underManaged(rel, managed = MANAGED) {
  return managed.some((m) => rel === m || rel.startsWith(`${m}/`));
}

function hashes(dir) {
  return new Map(managedFiles(dir).map((rel) => [rel, sha256(fs.readFileSync(path.join(dir, rel)))]));
}

function copyManaged(from, to) {
  for (const rel of managedFiles(from)) {
    fs.mkdirSync(path.dirname(path.join(to, rel)), { recursive: true });
    fs.copyFileSync(path.join(from, rel), path.join(to, rel));
  }
}

// --- upstream.lock -----------------------------------------------------------

/// Legge il TOML ristretto che `writeLock` scrive: chiavi stringa in testa e
/// tabelle `[[patch]]` e `[[file]]`.
function readLock() {
  if (!fs.existsSync(LOCK)) fail(`manca ${path.relative(ROOT, LOCK)}`);
  const lock = { patch: [], file: [] };
  let table = lock;
  for (const [n, raw] of fs.readFileSync(LOCK, "utf8").split("\n").entries()) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const array = /^\[\[(patch|file)\]\]$/.exec(line);
    if (array) {
      table = {};
      lock[array[1]].push(table);
      continue;
    }
    const pair = /^([a-z0-9]+) = "([^"\\]*)"$/.exec(line);
    if (!pair) fail(`upstream.lock:${n + 1}: riga non riconosciuta`);
    table[pair[1]] = pair[2];
  }
  for (const key of ["repository", "rev", "version"]) {
    if (!lock[key]) fail(`upstream.lock: manca ${key}`);
  }
  return lock;
}

function writeLock(lock) {
  const head = ["repository", "mirror", "rev", "tag", "date", "version"]
    .map((key) => `${key} = "${lock[key] ?? ""}"`)
    .join("\n");
  const patches = lock.patch.map((p) => `[[patch]]\npath = "${p.path}"\nsha256 = "${p.sha256}"\n`);
  const files = lock.file.map(
    (f) => `[[file]]\npath = "${f.path}"\nupstream = "${f.upstream}"\n` + (f.result ? `result = "${f.result}"\n` : ""),
  );
  const text = [
    `# La provenienza della copia di ${NOME}, per \`tools/vendor-craft/vendor.mjs\`.`,
    "# Non si modifica a mano: la scrive `update`. Un tag è informativo, lo SHA no.",
    head,
    "",
    ...patches,
    ...files,
  ].join("\n");
  fs.writeFileSync(LOCK, text.endsWith("\n") ? text : text + "\n");
}

// --- patch ---------------------------------------------------------------------

function patchFiles() {
  if (!fs.existsSync(PATCHES)) return [];
  return fs
    .readdirSync(PATCHES)
    .filter((name) => name.endsWith(".patch"))
    .sort()
    .map((name) => `patches/${name}`);
}

/// Applica (o toglie, con `reverse`) la pila in `dir`, una patch alla volta,
/// con `git apply --check` prima di ciascuna.
function applyStack(dir, patches, reverse = false) {
  // Un repository vuoto fissa la radice dei percorsi delle patch in `dir`.
  git(["init", "-q"], { cwd: dir });
  const order = reverse ? [...patches].reverse() : patches;
  for (const patch of order) {
    const args = ["apply", "--whitespace=nowarn", ...(reverse ? ["-R"] : []), path.resolve(VENDOR, patch)];
    const checked = spawnSync("git", [args[0], "--check", ...args.slice(1)], { cwd: dir, encoding: "utf8" });
    if (checked.status !== 0) {
      fail(`${patch} non si ${reverse ? "toglie" : "applica"}:\n${checked.stderr.trim()}`);
    }
    git(args, { cwd: dir });
  }
  fs.rmSync(path.join(dir, ".git"), { recursive: true, force: true });
}

/// Il file `rel` di `dir`, contenuto e permesso di esecuzione, o `null` se non
/// c'è.
function readOr(dir, rel) {
  const full = path.join(dir, rel);
  if (!fs.existsSync(full)) return null;
  return { data: fs.readFileSync(full), exec: (fs.statSync(full).mode & 0o100) !== 0 };
}

function same(a, b) {
  return a === null || b === null ? a === b : a.exec === b.exec && a.data.equals(b.data);
}

function writeOr(dir, rel, file) {
  const full = path.join(dir, rel);
  if (file === null) {
    fs.rmSync(full, { force: true });
    return;
  }
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, file.data);
  fs.chmodSync(full, file.exec ? 0o755 : 0o644);
}

/// La fusione a tre vie di un file con `git merge-file`: `ours` è il file
/// della revisione nuova, `base` quello su cui la patch era scritta, `theirs`
/// lo stesso con la patch. Senza conflitti torna il file fuso. Il permesso di
/// esecuzione è quello della patch se la patch lo cambia, se no quello nuovo.
function merge3(ours, base, theirs) {
  const exec = theirs.exec === base.exec ? ours.exec : theirs.exec;
  // Cambiato da una parte sola, o uguale da tutte e due: non c'è niente da
  // fondere, neanche in un binario, che `git merge-file` rifiuta.
  if (theirs.data.equals(base.data) || ours.data.equals(theirs.data)) return { ok: true, file: { data: ours.data, exec } };
  if (ours.data.equals(base.data)) return { ok: true, file: { data: theirs.data, exec } };
  const dir = tempdir("fusione");
  const names = ["nuovo", "base", "patch"];
  [ours, base, theirs].forEach((file, i) => fs.writeFileSync(path.join(dir, names[i]), file.data));
  const run = spawnSync("git", ["merge-file", "-p", "-L", "upstream nuovo", "-L", "upstream di prima", "-L", "patch", ...names], {
    cwd: dir,
    maxBuffer: 1 << 30,
  });
  fs.rmSync(dir, { recursive: true, force: true });
  return run.status === 0 ? { ok: true, file: { data: run.stdout, exec } } : { ok: false };
}

/// Il diff di `files` da `before` (i file di `readOr`) ai file di `dir`, in
/// byte e nella forma delle patch di `patches/`: intestazioni `diff --git` e
/// niente righe `index`, salvo nei binari, dove `git apply` le pretende.
function diffPatch(before, dir, files) {
  const repo = tempdir("diff");
  const run = (args) => git(["-c", "user.name=fub", "-c", "user.email=fub@invalid", "-c", "core.autocrlf=false", "-c", "core.fileMode=true", ...args], { cwd: repo });
  run(["init", "-q"]);
  for (const rel of files) if (before.get(rel) !== null) writeOr(repo, rel, before.get(rel));
  run(["add", "-A"]);
  run(["commit", "-q", "--allow-empty", "-m", "prima"]);
  for (const rel of files) writeOr(repo, rel, readOr(dir, rel));
  run(["add", "-A"]);
  const diff = run(["diff", "--cached", "--binary", "--no-color", "--no-ext-diff", "--no-renames", "--src-prefix=a/", "--dst-prefix=b/"]).toString("latin1");
  fs.rmSync(repo, { recursive: true, force: true });
  return Buffer.from(diff.replace(/^index [0-9a-f]+\.\.[0-9a-f]+( \d+)?\n(?!GIT binary patch)/gm, ""), "latin1");
}

/// La spiegazione in testa a una patch, prima del primo `diff --git`.
function introduction(patch) {
  const text = fs.readFileSync(path.resolve(VENDOR, patch), "latin1");
  const at = text.search(/^diff --git /m);
  return Buffer.from(at < 0 ? "" : text.slice(0, at), "latin1");
}

/// Porta la pila da `oldUpstream` (dove le patch sono state scritte) a
/// `newUpstream`, una patch alla volta, in una cartella nuova. Una patch che
/// non si applica così com'è si rifà a tre vie, file per file: la base è il
/// file prima della patch alla revisione di prima, e il risultato è la patch
/// riscritta sui file nuovi. La parte di una patch su un file che l'upstream
/// ha tolto cade, e si dice; un conflitto vero ferma soltanto quella patch.
///
/// Gli stati: `applica` (così com'è), `tre-vie` (rifatta: `text` è la patch
/// nuova), `assorbita` (l'upstream la contiene già), `conflitto` (con i
/// file) e `rotta` (non si applica nemmeno sulla revisione di prima).
function rebase(oldUpstream, newUpstream, patches) {
  let before = tempdir("prima");
  copyManaged(oldUpstream, before);
  const after = tempdir("dopo");
  copyManaged(newUpstream, after);
  // Un repository vuoto fissa la radice dei percorsi delle patch.
  git(["init", "-q"], { cwd: after });
  const rows = [];
  for (const patch of patches) {
    const files = touchedBy(patch);
    const next = tempdir("prima-con-la-patch");
    copyManaged(before, next);
    git(["init", "-q"], { cwd: next });
    const onOld = applies(next, patch);
    if (onOld.ok) git(["apply", "--whitespace=nowarn", path.resolve(VENDOR, patch)], { cwd: next });
    if (applies(after, patch).ok) {
      git(["apply", "--whitespace=nowarn", path.resolve(VENDOR, patch)], { cwd: after });
      rows.push({ patch, state: "applica" });
    } else if (applies(after, patch, true).ok) {
      rows.push({ patch, state: "assorbita" });
    } else if (!onOld.ok) {
      rows.push({ patch, state: "rotta", why: onOld.why });
    } else {
      const snapshot = new Map(files.map((rel) => [rel, readOr(after, rel)]));
      const writes = new Map();
      const conflicts = [];
      const dropped = [];
      for (const rel of files) {
        const [base, theirs, ours] = [readOr(before, rel), readOr(next, rel), snapshot.get(rel)];
        if (same(base, theirs) || same(ours, theirs)) continue;
        if (theirs === null) {
          if (same(ours, base)) writes.set(rel, null);
          else conflicts.push(rel);
        } else if (ours === null) {
          if (base === null) writes.set(rel, theirs);
          else dropped.push(rel);
        } else if (base === null) {
          conflicts.push(rel);
        } else {
          const merged = merge3(ours, base, theirs);
          if (merged.ok) writes.set(rel, merged.file);
          else conflicts.push(rel);
        }
      }
      if (conflicts.length > 0) {
        rows.push({ patch, state: "conflitto", conflicts });
      } else {
        for (const [rel, file] of writes) writeOr(after, rel, file);
        const diff = diffPatch(snapshot, after, files);
        if (diff.length === 0) rows.push({ patch, state: "assorbita", dropped });
        else rows.push({ patch, state: "tre-vie", text: Buffer.concat([introduction(patch), diff]), dropped });
      }
    }
    fs.rmSync(before, { recursive: true, force: true });
    before = next;
  }
  fs.rmSync(before, { recursive: true, force: true });
  return { dir: after, rows };
}

// --- sorgente dell'upstream ----------------------------------------------------

/// Un repository git da cui leggere `rev`: un clone locale, o un clone
/// parziale di un URL in una cartella temporanea.
function repository(source, rev) {
  if (fs.existsSync(source)) return source;
  const dir = tempdir("clone");
  git(["clone", "--quiet", "--filter=blob:none", "--no-checkout", source, dir]);
  const has = spawnSync("git", ["cat-file", "-e", `${rev}^{commit}`], { cwd: dir });
  if (has.status !== 0) git(["fetch", "--quiet", "origin", rev], { cwd: dir });
  return dir;
}

/// I percorsi gestiti di `rev`, estratti con `git archive` in una cartella
/// nuova. Un percorso gestito che l'upstream non ha più a `rev` non si chiede a
/// `git archive` (si fermerebbe con «pathspec did not match»): finisce in
/// `missing`, e chi chiama decide che cosa dirne.
function extract(repo, rev) {
  if (!/^[0-9a-f]{40}$/.test(rev)) fail(`--rev vuole uno SHA di 40 caratteri, non ${rev}`);
  const dir = tempdir("upstream");
  const present = new Set(git(["-C", repo, "ls-tree", "--name-only", rev, "--", ...MANAGED]).toString().split("\n").filter(Boolean));
  const missing = MANAGED.filter((managed) => !present.has(managed));
  const found = MANAGED.filter((managed) => present.has(managed));
  if (found.length > 0) {
    const tar = git(["-C", repo, "archive", "--format=tar", rev, "--", ...found]);
    const untar = spawnSync("tar", ["-x", "-C", dir], { input: tar });
    if (untar.status !== 0) fail(`tar: ${untar.stderr}`);
  }
  const date = git(["-C", repo, "show", "-s", "--format=%cs", rev]).toString().trim();
  const manifest = git(["-C", repo, "show", `${rev}:Cargo.toml`]).toString();
  const version = /\[workspace\.package\][^[]*?\nversion = "([^"]+)"/.exec(manifest)?.[1];
  if (!version) fail("il Cargo.toml dell'upstream non dichiara la versione del workspace");
  return { dir, date, version, missing };
}

/// La riga che dice quali percorsi gestiti l'upstream ha tolto a `rev`.
function missingLine(missing, rev) {
  return `percorsi gestiti che l'upstream non ha più a ${rev.slice(0, 12)}: ${missing.join(", ")}. Prima di \`update\` va deciso da dove prenderli (o tolti da \`gestiti\` in motori.mjs, se Fub non li usa più).`;
}

// --- manifest --------------------------------------------------------------------

/// Le dipendenze dirette di un manifest, per sezione: `[dependencies]`,
/// `[dev-dependencies]`, `[build-dependencies]` e quelle per bersaglio. Una
/// dipendenza è una riga `nome = …` della sezione o una sottotabella
/// `[<sezione>.<nome>]` (la forma che usa `crates/odf` di craft-libs); per
/// ciascuna dice se eredita dal workspace (`workspace = true`).
function dependencyTable(text) {
  const out = new Map();
  let section = null;
  let table = null;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const header = /^\[(.+)\]$/.exec(line);
    if (header) {
      const name = header[1];
      const sub = /^(.*(?:^|\.)(?:dev-|build-)?dependencies)\.([A-Za-z0-9_-]+)$/.exec(name);
      section = /(^|\.)(dev-|build-)?dependencies$/.test(name) ? name : null;
      table = sub ? `${sub[1]}: ${sub[2]}` : null;
      if (table && !out.has(table)) out.set(table, false);
      continue;
    }
    if (table) {
      if (/^workspace\s*=\s*true\b/.test(line)) out.set(table, true);
      continue;
    }
    const dep = section && /^([A-Za-z0-9_-]+)\s*=(.*)$/.exec(line);
    if (dep) out.set(`${section}: ${dep[1]}`, /\bworkspace\s*=\s*true\b/.test(dep[2]));
  }
  return out;
}

function dependencies(text) {
  return new Set(dependencyTable(text).keys());
}

/// Le dipendenze che un manifest eredita con `workspace = true`.
function inherited(text) {
  return [...dependencyTable(text)].filter(([, fromWorkspace]) => fromWorkspace).map(([key]) => key.split(": ")[1]);
}

/// Le dipendenze dichiarate in `[workspace.dependencies]` di un manifest.
function workspaceDependencies(text) {
  const block = /\n\[workspace\.dependencies\]\n([\s\S]*?)(?=\n\[|$)/.exec(text)?.[1] ?? "";
  const out = new Map();
  for (const m of block.matchAll(/^([A-Za-z0-9_-]+)\s*=\s*(.+)$/gm)) {
    const version = /^"([^"]+)"/.exec(m[2])?.[1] ?? /\bversion\s*=\s*"([^"]+)"/.exec(m[2])?.[1] ?? null;
    out.set(m[1], version);
  }
  return out;
}

/// Il workspace a cui i crate del motore appartengono: quello di `vendor/` se c'è,
/// altrimenti quello di Fub.
function owningWorkspace() {
  const own = path.join(VENDOR, "Cargo.toml");
  return fs.existsSync(own) ? own : path.join(ROOT, "Cargo.toml");
}

/// Ogni dipendenza ereditata è definita nel workspace che la deve dare, e le
/// dipendenze in comune fra il workspace di `vendor/` e quello di Fub hanno la
/// stessa versione.
function checkManifests(dir) {
  const problems = [];
  const owner = owningWorkspace();
  const defined = workspaceDependencies(fs.readFileSync(owner, "utf8"));
  for (const rel of managedFiles(dir).filter((f) => f.endsWith("/Cargo.toml"))) {
    for (const name of inherited(fs.readFileSync(path.join(dir, rel), "utf8"))) {
      if (!defined.has(name)) problems.push(`${rel}: ${name} eredita dal workspace, che non la definisce (${path.relative(ROOT, owner)})`);
    }
  }
  if (owner !== path.join(ROOT, "Cargo.toml")) {
    const fub = workspaceDependencies(fs.readFileSync(path.join(ROOT, "Cargo.toml"), "utf8"));
    for (const [name, version] of defined) {
      if (fub.has(name) && version && fub.get(name) && fub.get(name) !== version) {
        problems.push(`${name}: ${version} in vendor/${ID}, ${fub.get(name)} in Fub`);
      }
    }
  }
  return problems;
}

/// Le righe che portano la versione dell'upstream: le dipendenze dal motore
/// del `Cargo.toml` di Fub e, in quello di `vendor/<motore>/`, le stesse righe e
/// la versione di `[workspace.package]`. Una dipendenza a percorso senza
/// versione è un carattere jolly per `cargo deny`.
///
/// Una riga è del motore per il percorso, non per il nome: i crate di
/// craft-libs si chiamano `craft-<crate>`, e Fub può dare a una dipendenza un
/// nome suo (`wordcraft-proof = { package = "craft-proof", … }`). Soltanto
/// `[workspace.package]` deve esserci: le righe del `Cargo.toml` di Fub
/// arrivano quando Fub usa il motore, e fino ad allora sono zero.
/// Anche i `Cargo.toml` degli altri motori possono prendere crate da questo
/// (`path = "../craft-libs/crates/proof"`), con la sua versione.
/// `[file, espressione, obbligatoria]`.
function versionRules(id = ID) {
  const name = `[a-z0-9_-]+ = \\{(?: package = "[a-z0-9_-]+",)?`;
  // Prima e dopo la versione, le altre chiavi (`default-features = false`,
  // `features = ["png"]`).
  const key = `[a-z-]+ = (?:true|false|\\[[^\\]\\n]*\\])`;
  const from = (crates) => new RegExp(`^(${name} path = "${crates}\\/[a-z0-9-]+",(?: ${key},)* version = ")([^"]+)("(?:, ${key})* \\})$`, "gm");
  return [
    ["Cargo.toml", from(`vendor\\/${id}\\/crates`), false],
    [`vendor/${id}/Cargo.toml`, from("crates"), false],
    ...Object.keys(MOTORI)
      .filter((other) => other !== id)
      .map((other) => [`vendor/${other}/Cargo.toml`, from(`\\.\\.\\/${id}\\/crates`), false]),
    // Una copia di soli dati (craft-i18n) non ha crate né Cargo.toml.
    [`vendor/${id}/Cargo.toml`, /^(\[workspace\.package\][^[]*?\nversion = ")([^"]+)(")$/gm, !MOTORI[id] || MOTORI[id].gestiti.some((g) => g.startsWith("crates/"))],
  ];
}

/// Le versioni che le regole di `id` trovano nei file, letti da `read`
/// (percorso relativo alla radice, `""` se il file non c'è), confrontate con
/// quella del lock.
function versionProblems(id, read, wanted) {
  const problems = [];
  for (const [rel, line, required] of versionRules(id)) {
    const versions = [...read(rel).matchAll(line)].map((m) => m[2]);
    for (const version of versions) {
      if (version !== wanted) problems.push(`${rel}: ${id} a ${version}, il lock dice ${wanted}`);
    }
    if (required && versions.length === 0) problems.push(`${rel}: nessuna riga con la versione di ${id} riconosciuta`);
  }
  return problems;
}

function readRoot(rel) {
  const file = path.join(ROOT, rel);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
}

function writeVersions(version) {
  for (const [rel, line] of versionRules()) {
    const file = path.join(ROOT, rel);
    if (!fs.existsSync(file)) continue;
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(line, `$1${version}$3`));
  }
}

// --- comandi --------------------------------------------------------------------

/// Ricostruisce l'upstream togliendo la pila da una copia della copia, e
/// confronta tutto con il lock. Restituisce la cartella ricostruita.
function check({ quiet = false } = {}) {
  const lock = readLock();
  const problems = [];
  const now = hashes(VENDOR);
  const listed = new Map(lock.file.map((f) => [f.path, f]));

  for (const patch of patchFiles()) {
    const entry = lock.patch.find((p) => p.path === patch);
    const actual = sha256(fs.readFileSync(path.resolve(VENDOR, patch)));
    if (!entry) problems.push(`${patch}: non è nel lock`);
    else if (entry.sha256 !== actual) problems.push(`${patch}: impronta diversa dal lock`);
  }
  for (const entry of lock.patch) {
    if (!fs.existsSync(path.join(VENDOR, entry.path))) problems.push(`${entry.path}: nel lock ma non c'è`);
  }
  for (const [rel, entry] of listed) {
    const wanted = entry.result ?? entry.upstream;
    if (wanted === ABSENT) {
      if (now.has(rel)) problems.push(`${rel}: una patch lo toglie, ma c'è`);
    } else if (!now.has(rel)) problems.push(`${rel}: manca`);
    else if (now.get(rel) !== wanted) problems.push(`${rel}: cambiato fuori da una patch`);
  }
  for (const rel of now.keys()) {
    if (!listed.has(rel)) problems.push(`${rel}: file in più, non nel lock`);
  }

  // L'intera pila, tolta in ordine inverso, deve ridare l'upstream.
  const dir = tempdir("check");
  copyManaged(VENDOR, dir);
  try {
    applyStack(dir, patchFiles(), true);
    const back = hashes(dir);
    for (const [rel, entry] of listed) {
      if (entry.upstream === ABSENT ? back.has(rel) : back.get(rel) !== entry.upstream) {
        problems.push(`${rel}: tolte le patch, non è il file dell'upstream`);
      }
    }
    for (const rel of back.keys()) {
      if (!listed.has(rel)) problems.push(`${rel}: tolte le patch, file in più`);
    }
  } catch (error) {
    if (!(error instanceof Failure)) throw error;
    problems.push(error.message);
  }

  problems.push(...versionProblems(ID, readRoot, lock.version));
  problems.push(...checkManifests(VENDOR));

  if (problems.length > 0) {
    fs.rmSync(dir, { recursive: true, force: true });
    fail(`la copia di ${NOME} non è l'upstream ${lock.rev.slice(0, 12)} più le patch:\n- ${problems.join("\n- ")}`);
  }
  if (!quiet) {
    console.log(`vendor/${ID}: upstream ${lock.rev.slice(0, 12)} più ${lock.patch.length} patch, ${listed.size} file verificati.`);
  }
  return { lock, upstream: dir };
}

/// Che la copia abbia ancora le impronte del lock: nessun file cambiato,
/// tolto o aggiunto a mano. Le patch possono essere cambiate.
function untouched(lock) {
  const now = hashes(VENDOR);
  const problems = [];
  for (const entry of lock.file) {
    if (!underManaged(entry.path)) continue;
    const wanted = entry.result ?? entry.upstream;
    if (wanted === ABSENT ? now.has(entry.path) : now.get(entry.path) !== wanted) problems.push(entry.path);
  }
  for (const rel of now.keys()) if (!lock.file.some((f) => f.path === rel)) problems.push(rel);
  if (problems.length > 0) {
    fail(`la copia è cambiata fuori dalle patch, update non la sovrascrive:\n- ${problems.join("\n- ")}`);
  }
}

/// Il lock di un motore che non ne ha ancora uno: la provenienza viene da
/// `motori.mjs`, senza revisione e senza file.
function firstLock() {
  return { repository: REPOSITORY, mirror: MIRROR, rev: "", file: [] };
}

function update(rev, source, tag) {
  // La prima volta non c'è un lock: la copia di prima è quella fatta a mano, e
  // il diff di git dice se il risultato la riproduce.
  // Senza lock, il repository dell'upstream e il mirror sono quelli di `motori.mjs`.
  const old = fs.existsSync(LOCK) ? readLock() : firstLock();
  if (old.rev) untouched(old);
  const repo = repository(source ?? old.repository, rev);
  const moved = tag ? tagged(repo, tag, rev) : null;
  if (moved) fail(moved);
  // L'upstream di prima si rilegge alla sua revisione: la pila di patch può
  // essere cambiata da allora.
  const previous = { lock: old, upstream: old.rev ? extract(repo, old.rev).dir : tempdir("none") };
  const { dir, date, version, missing } = extract(repo, rev);
  // Togliere dalla copia un crate che l'upstream ha spostato lascerebbe Fub
  // senza un pezzo che usa: si decide prima, a mano.
  if (missing.length > 0) {
    for (const d of [dir, previous.upstream]) fs.rmSync(d, { recursive: true, force: true });
    fail(missingLine(missing, rev));
  }

  // Il risultato si costruisce a parte; la copia si sostituisce alla fine.
  // Senza una revisione di prima non c'è una base per le tre vie, e la pila
  // si applica così com'è.
  let result;
  let rewritten = [];
  if (old.rev) {
    const moved = rebase(previous.upstream, dir, patchFiles());
    result = moved.dir;
    const stuck = moved.rows.filter((r) => !["applica", "tre-vie"].includes(r.state));
    if (stuck.length > 0) {
      fs.rmSync(result, { recursive: true, force: true });
      fail(`la pila non si porta su ${rev.slice(0, 12)}:\n${stuck.map(describe).join("\n")}`);
    }
    rewritten = moved.rows.filter((r) => r.state === "tre-vie");
  } else {
    result = tempdir("result");
    copyManaged(dir, result);
    applyStack(result, patchFiles());
  }
  const patchText = (p) => rewritten.find((r) => r.patch === p)?.text ?? fs.readFileSync(path.resolve(VENDOR, p));

  const changes = dependencyChanges(previous.upstream, dir);
  const problems = checkManifests(result);
  if (problems.length > 0) fail(`le dipendenze non tornano:\n- ${problems.join("\n- ")}`);

  const upstream = hashes(dir);
  const patched = hashes(result);
  const lock = {
    repository: previous.lock.repository,
    mirror: previous.lock.mirror ?? "",
    rev,
    tag: tag ?? "",
    date,
    version,
    patch: patchFiles().map((p) => ({ path: p, sha256: sha256(patchText(p)) })),
    file: [...new Set([...upstream.keys(), ...patched.keys()])].sort().map((rel) => {
      const up = upstream.get(rel) ?? ABSENT;
      const out = patched.get(rel) ?? ABSENT;
      return { path: rel, upstream: up, ...(out !== up ? { result: out } : {}) };
    }),
  };

  // Tutti i passi sono riusciti: si sostituisce.
  for (const managed of MANAGED) fs.rmSync(path.join(VENDOR, managed), { recursive: true, force: true });
  // I file dei percorsi tolti da `gestiti`, e le cartelle che restano vuote.
  for (const { path: rel } of previous.lock.file) {
    if (underManaged(rel)) continue;
    fs.rmSync(path.join(VENDOR, rel), { force: true });
    for (let d = path.dirname(rel); d !== "."; d = path.dirname(d)) {
      const full = path.join(VENDOR, d);
      if (!fs.existsSync(full) || fs.readdirSync(full).length > 0) break;
      fs.rmdirSync(full);
    }
  }
  copyManaged(result, VENDOR);
  for (const { patch, text } of rewritten) fs.writeFileSync(path.resolve(VENDOR, patch), text);
  writeLock(lock);
  writeVersions(version);
  for (const d of [dir, result, previous.upstream]) fs.rmSync(d, { recursive: true, force: true });

  const changed = lock.file.filter((f) => previous.lock.file.find((p) => p.path === f.path)?.upstream !== f.upstream);
  const from = previous.lock.rev ? previous.lock.rev.slice(0, 12) : "la copia senza lock";
  console.log(`vendor/${ID}: da ${from} a ${rev.slice(0, 12)} (${date}, ${version}).`);
  console.log(`file dell'upstream cambiati: ${changed.length}; patch applicate: ${lock.patch.length}.`);
  for (const row of rewritten) console.log(describe(row));
  if (rewritten.length > 0) console.log("le patch rifatte a tre vie sono riscritte in patches/: il loro diff va riletto.");
  if (changes.length > 0) {
    console.log("dipendenze da rivedere (licenza, avvisi):");
    for (const c of changes) console.log(`  ${c}`);
  }
  console.log(`passi successivi: cargo test del workspace e dei motori, il corpus, cargo deny check (vedi vendor/${ID}/UPSTREAM.md).`);
}

/// Le dipendenze dirette che i crate gestiti aggiungono o tolgono fra due
/// estrazioni dell'upstream.
function dependencyChanges(beforeDir, afterDir) {
  const before = new Map();
  for (const rel of managedFiles(beforeDir).filter((f) => f.endsWith("/Cargo.toml"))) {
    before.set(rel, dependencies(fs.readFileSync(path.join(beforeDir, rel), "utf8")));
  }
  const changes = [];
  for (const rel of managedFiles(afterDir).filter((f) => f.endsWith("/Cargo.toml"))) {
    const after = dependencies(fs.readFileSync(path.join(afterDir, rel), "utf8"));
    const old = before.get(rel) ?? new Set();
    const crate = rel.split("/")[1];
    for (const dep of after) if (!old.has(dep)) changes.push(`${ID}-${crate}: + ${dep}`);
    for (const dep of old) if (!after.has(dep)) changes.push(`${ID}-${crate}: - ${dep}`);
    before.delete(rel);
  }
  // I crate che la revisione nuova non ha più portano via le loro.
  for (const [rel, old] of before) for (const dep of old) changes.push(`${ID}-${rel.split("/")[1]}: - ${dep}`);
  return changes;
}

/// I file che una patch tocca. Li dice `git apply`, che legge anche i nomi con
/// uno spazio, un accento o fra virgolette; di un file rinominato nomina solo
/// l'arrivo, e la partenza è l'arrivo della patch al contrario.
function touchedBy(patch) {
  const file = path.resolve(VENDOR, patch);
  // Dalla radice di un repository: in una sua sottocartella `git apply` salta
  // i percorsi che non le stanno sotto.
  const listed = (extra) =>
    git(["apply", "--numstat", "-z", ...extra, file], { cwd: ROOT }).toString().split("\0").filter(Boolean)
      .map((line) => line.split("\t").slice(2).join("\t"));
  return [...new Set([...listed([]), ...listed(["-R"])])].sort();
}

/// `git apply --check` di `patch` in `dir`, al contrario con `reverse`.
function applies(dir, patch, reverse = false) {
  const args = ["apply", "--check", "--whitespace=nowarn", ...(reverse ? ["-R"] : []), path.resolve(VENDOR, patch)];
  const run = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  return { ok: run.status === 0, why: run.stderr.trim().split("\n")[0] ?? "" };
}

/// La `rust-version`, le dipendenze del workspace e quelle da Git del
/// Cargo.toml radice dell'upstream a `rev`.
function upstreamWorkspace(repo, rev) {
  const manifest = git(["-C", repo, "show", `${rev}:Cargo.toml`]).toString();
  return {
    rust: /\nrust-version = "([^"]+)"/.exec(manifest)?.[1] ?? "?",
    dependencies: workspaceDependencies(manifest),
    git: new Map([...manifest.matchAll(/^([A-Za-z0-9_-]+)\s*=\s*\{[^\n]*\bgit\s*=\s*"([^"]+)"/gm)].map((m) => [m[1], m[2]])),
  };
}

function report(rev, source) {
  const lock = readLock();
  const repo = repository(source ?? lock.repository, rev);
  const previous = extract(repo, lock.rev);
  const next = extract(repo, rev);
  const before = hashes(previous.dir);
  const after = hashes(next.dir);
  const changedUpstream = new Set(
    [...new Set([...before.keys(), ...after.keys()])].filter((rel) => before.get(rel) !== after.get(rel)),
  );
  console.log(`vendor/${ID}: da ${lock.rev.slice(0, 12)} (${lock.version}) a ${rev.slice(0, 12)} (${next.date}, ${next.version}), a vuoto.`);
  console.log(`file gestiti che l'upstream cambia: ${changedUpstream.size}.`);
  if (next.missing.length > 0) console.log(missingLine(next.missing, rev));

  // La pila portata sulla revisione nuova come farebbe `update`: una patch
  // che si ferma si salta, e le successive si provano lo stesso.
  const moved = rebase(previous.dir, next.dir, patchFiles());
  let failing = 0;
  let absorbedCount = 0;
  for (const row of moved.rows) {
    if (row.state === "assorbita") absorbedCount += 1;
    else if (row.state === "conflitto" || row.state === "rotta") failing += 1;
    console.log(describe(row));
    const touched = touchedBy(row.patch).filter((rel) => changedUpstream.has(rel));
    if (touched.length > 0) console.log(`    file che l'upstream ha cambiato: ${touched.join(", ")}`);
  }
  const problems = failing + absorbedCount === 0 ? checkManifests(moved.dir) : [];
  for (const p of problems) console.log(`  manifest: ${p}`);

  const changes = dependencyChanges(previous.dir, next.dir);
  console.log(changes.length > 0 ? "dipendenze da rivedere (licenza, avvisi):" : "dipendenze dirette: invariate.");
  for (const c of changes) console.log(`  ${c}`);
  const was = upstreamWorkspace(repo, lock.rev);
  const now = upstreamWorkspace(repo, rev);
  for (const name of new Set([...was.dependencies.keys(), ...now.dependencies.keys()])) {
    const [a, b] = [was.dependencies.get(name), now.dependencies.get(name)];
    if (a !== b) console.log(`  workspace: ${name} ${a ?? "-"} → ${b ?? "-"}`);
  }
  for (const [name, url] of now.git) {
    if (was.git.get(name) !== url) console.log(`  workspace: ${name} da Git (${url}), che \`deny.toml\` non ammette: un crate copiato che la usa va copiato anche lei`);
  }
  const fub = /\nrust-version = "([^"]+)"/.exec(fs.readFileSync(path.join(ROOT, "Cargo.toml"), "utf8"))?.[1] ?? "?";
  if (was.rust !== now.rust) console.log(`rust-version dell'upstream: ${was.rust} → ${now.rust}.`);
  if (newer(now.rust, fub)) console.log(`l'upstream chiede Rust ${now.rust}, Fub è su ${fub}: si alza Fub, non si aggiunge una patch di compatibilità.`);

  // Ciò che Fub rispecchia a mano, che lo copi o no (la barra dei fogli in TS, per
  // esempio): un cambiamento è un avviso, non un blocco.
  const observed = observedChanges(repo, lock.rev, rev);
  if (observed.length > 0) console.log("osservati, cambiati nell'upstream (Fub li rispecchia a mano, da rileggere):");
  for (const line of observed) console.log(`  ${line}`);

  for (const d of [previous.dir, next.dir, moved.dir]) fs.rmSync(d, { recursive: true, force: true });
  const ready = failing + absorbedCount === 0 && problems.length === 0 && next.missing.length === 0;
  if (ready) console.log(`la pila si applica: \`update --rev ${rev}\`, poi \`${ID} gate\`.`);
  if (absorbedCount > 0) console.log(`${absorbedCount} patch da togliere (e da togliere da UPSTREAM.md) prima di \`update\`.`);
  if (failing > 0) console.log(`${failing} patch da rifare sui file nuovi prima di \`update\` (vedi vendor/${ID}/UPSTREAM.md).`);
  return ready;
}

/// Una riga per lo stato di una patch portata da `rebase`.
function describe(row) {
  const dropped = row.dropped?.length ? `; cade la parte sui file che l'upstream ha tolto: ${row.dropped.join(", ")}` : "";
  if (row.state === "applica") return `  ${row.patch}: si applica`;
  if (row.state === "tre-vie") return `  ${row.patch}: si applica a tre vie, riscritta sui file nuovi${dropped}`;
  if (row.state === "assorbita") return `  ${row.patch}: assorbita dall'upstream, si può togliere${dropped}`;
  if (row.state === "conflitto") return `  ${row.patch}: conflitto vero in ${row.conflicts.join(", ")}`;
  return `  ${row.patch}: non si applica nemmeno sulla revisione di prima: ${row.why}`;
}

/// `a` è una versione più alta di `b` (`1.95` contro `1.90.0`).
function newer(a, b) {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  if (x.some(Number.isNaN) || y.some(Number.isNaN)) return false;
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  }
  return false;
}

/// I percorsi `osservati` di `motori.mjs` che cambiano fra `from` e `to`.
function observedChanges(repo, from, to) {
  const blob = (rev, rel) => {
    const run = spawnSync("git", ["-C", repo, "rev-parse", "--verify", "--quiet", `${rev}:${rel}`], { encoding: "utf8" });
    return run.status === 0 ? run.stdout.trim() : null;
  };
  const out = [];
  for (const [rel, why] of MOTORI[ID].osservati ?? []) {
    const [a, b] = [blob(from, rel), blob(to, rel)];
    if (a === b) continue;
    out.push(`${rel}: ${b === null ? "tolto" : a === null ? "nuovo" : "cambiato"} (${why})`);
  }
  return out;
}

/// Le prove di `motori.mjs` per il motore, una dopo l'altra.
function gate() {
  const steps = MOTORI[ID].gate ?? [];
  if (steps.length === 0) fail(`motori.mjs non elenca le prove di ${ID}`);
  const results = [];
  for (const [label, command, ...args] of steps) {
    console.log(`\n== ${label}: ${command} ${args.join(" ")}`);
    const started = Date.now();
    const run = spawnSync(command, args, { cwd: ROOT, stdio: "inherit" });
    results.push({ label, ok: run.status === 0, seconds: Math.round((Date.now() - started) / 1000) });
  }
  console.log(`\nprove di ${NOME}:`);
  for (const { label, ok, seconds } of results) console.log(`  ${ok ? "ok    " : "FALLITA"} ${label} (${seconds} s)`);
  return results.every((r) => r.ok);
}

/// Il tag `tag` dell'upstream punta a `rev`.
function tagged(repo, tag, rev) {
  const at = spawnSync("git", ["rev-parse", "--verify", "--quiet", `refs/tags/${tag}^{commit}`], { cwd: repo, encoding: "utf8" });
  if (at.status !== 0) return `il tag ${tag} non c'è nell'upstream`;
  if (at.stdout.trim() !== rev) return `il tag ${tag} punta a ${at.stdout.trim().slice(0, 12)}, non a ${rev.slice(0, 12)}`;
  return null;
}

function verifyUpstream(source) {
  const local = check({ quiet: true });
  const sources = [source ?? local.lock.repository, ...(source || !local.lock.mirror ? [] : [local.lock.mirror])];
  for (const from of sources) {
    const repo = repository(from, local.lock.rev);
    const { dir } = extract(repo, local.lock.rev);
    const problems = [];
    const moved = local.lock.tag ? tagged(repo, local.lock.tag, local.lock.rev) : null;
    if (moved) problems.push(moved);
    const upstream = hashes(dir);
    for (const entry of local.lock.file) {
      if (entry.upstream === ABSENT ? upstream.has(entry.path) : upstream.get(entry.path) !== entry.upstream) {
        problems.push(`${entry.path}: l'upstream non ha l'impronta del lock`);
      }
    }
    for (const rel of upstream.keys()) {
      if (!local.lock.file.some((f) => f.path === rel)) problems.push(`${rel}: nell'upstream ma non nel lock`);
    }
    applyStack(dir, patchFiles());
    const result = hashes(dir);
    for (const entry of local.lock.file) {
      const wanted = entry.result ?? entry.upstream;
      if (wanted === ABSENT ? result.has(entry.path) : result.get(entry.path) !== wanted) {
        problems.push(`${entry.path}: con le patch non dà il risultato del lock`);
      }
    }
    fs.rmSync(dir, { recursive: true, force: true });
    if (problems.length > 0) fail(`${from}:\n- ${problems.join("\n- ")}`);
    console.log(`${from}: ${local.lock.rev.slice(0, 12)} ha le impronte del lock, e con le patch dà la copia.`);
  }
  fs.rmSync(local.upstream, { recursive: true, force: true });
}

/// Le tre vie su un upstream finto di due revisioni: una patch per stato.
function selfTest() {
  const problems = [...provenance(), ...versionCases(), ...dependencyCases(), ...optionCases()];
  MANAGED = ["src"];
  const lines = (n, edits = {}) => Array.from({ length: n }, (_, i) => edits[i + 1] ?? `riga ${i + 1}`).join("\n") + "\n";
  const tree = (files) => {
    const dir = tempdir("finto");
    for (const [rel, text] of Object.entries(files)) writeOr(dir, `src/${rel}`, text === null ? null : plain(text));
    return dir;
  };
  const plain = (text) => ({ data: Buffer.from(text), exec: false });
  const base = { "a.txt": lines(12), "b.txt": lines(12), "c.txt": lines(12), "d.txt": lines(12), "e.txt": lines(12), "f.txt": lines(12) };
  const v1 = tree(base);
  const v2 = tree({
    ...base,
    "a.txt": lines(12, { 11: "lontana" }),
    "b.txt": lines(12, { 4: "vicina" }),
    "c.txt": lines(12, { 5: "dell'upstream" }),
    "d.txt": lines(12, { 1: "uno" }),
    "e.txt": null,
    "f.txt": lines(12, { 4: "vicina" }),
  });
  const patches = tempdir("patch");
  const write = (name, edits) => {
    const files = Object.keys(edits).map((rel) => `src/${rel}`);
    const after = tree({ ...base, ...edits });
    const text = diffPatch(new Map(files.map((rel) => [rel, readOr(v1, rel)])), after, files);
    fs.rmSync(after, { recursive: true, force: true });
    fs.writeFileSync(path.join(patches, name), text);
    return path.join(patches, name);
  };
  const stack = [
    write("1-applica", { "a.txt": lines(12, { 2: "due" }) }),
    write("2-tre-vie", { "b.txt": lines(12, { 2: "due" }) }),
    write("3-conflitto", { "c.txt": lines(12, { 5: "della patch" }) }),
    write("4-assorbita", { "d.txt": lines(12, { 1: "uno" }) }),
    write("5-cade", { "e.txt": lines(12, { 2: "due" }), "f.txt": lines(12, { 2: "due" }) }),
  ];
  const { dir, rows } = rebase(v1, v2, stack);
  const expect = (i, state, extra = () => true) => {
    if (rows[i].state !== state || !extra(rows[i])) problems.push(`${path.basename(stack[i])}: ${describe(rows[i]).trim()}`);
  };
  expect(0, "applica");
  expect(1, "tre-vie");
  expect(2, "conflitto", (r) => r.conflicts.join() === "src/c.txt");
  expect(3, "assorbita");
  expect(4, "tre-vie", (r) => r.dropped.join() === "src/e.txt");
  const read = (rel) => readOr(dir, `src/${rel}`)?.data.toString();
  if (read("b.txt") !== lines(12, { 2: "due", 4: "vicina" })) problems.push("b.txt: la fusione non tiene le due modifiche");
  if (read("c.txt") !== lines(12, { 5: "dell'upstream" })) problems.push("c.txt: un conflitto ha toccato il file");
  if (read("e.txt") !== undefined) problems.push("e.txt: il file tolto dall'upstream è tornato");
  // La patch riscritta si applica così com'è sulla revisione nuova.
  const fresh = tree({ "b.txt": lines(12, { 4: "vicina" }) });
  git(["init", "-q"], { cwd: fresh });
  fs.writeFileSync(path.join(patches, "riscritta"), rows[1].text ?? "");
  if (!applies(fresh, path.join(patches, "riscritta")).ok) problems.push("2-tre-vie: la patch riscritta non si applica sui file nuovi");
  for (const d of [v1, v2, patches, dir, fresh]) fs.rmSync(d, { recursive: true, force: true });
  problems.push(...unusualFilesCase(), ...sameChangeCase(), ...removedCrateCase(), ...removedPathCase());
  for (const [rel, wanted] of [["crates/doc/a.rs", true], ["crates/doc", true], ["crates/docx/a.rs", false], ["crates/proof/a.rs", false]]) {
    if (underManaged(rel, ["crates/doc"]) !== wanted) problems.push(`percorso tolto da gestiti: ${rel} ${wanted ? "è" : "non è"} gestito`);
  }
  if (problems.length > 0) fail(`autoprova di vendor.mjs fallita:\n- ${problems.join("\n- ")}`);
  console.log("autoprova di vendor.mjs riuscita: mirror, versioni, dipendenze, applica, tre vie, conflitto, assorbita, file tolto, file insoliti, crate e percorso gestito tolti, opzioni.");
}

/// Una patch rifatta a tre vie tiene la spiegazione in testa, un nome con uno
/// spazio, un binario e il permesso di esecuzione, e si applica sui file nuovi.
function unusualFilesCase() {
  const problems = [];
  const lines = (edits) => Array.from({ length: 12 }, (_, i) => edits[i + 1] ?? `riga ${i + 1}`).join("\n") + "\n";
  const tree = (files) => {
    const dir = tempdir("finto");
    for (const [rel, [data, exec = false]] of Object.entries(files)) writeOr(dir, `src/${rel}`, { data: Buffer.from(data), exec });
    return dir;
  };
  const files = ["con spazio.txt", "dati.bin", "prova.sh"];
  const v1 = tree({ "con spazio.txt": [lines({})], "dati.bin": [[0, 1, 2]], "prova.sh": [lines({})] });
  const patched = tree({ "con spazio.txt": [lines({ 2: "due" })], "dati.bin": [[0, 9, 255]], "prova.sh": [lines({}), true] });
  const v2 = tree({ "con spazio.txt": [lines({ 4: "vicina" })], "dati.bin": [[0, 1, 2]], "prova.sh": [lines({ 4: "vicina" })] });
  const patches = tempdir("patch");
  const patch = path.join(patches, "1-insolita");
  const paths = files.map((rel) => `src/${rel}`);
  const intro = "Fub: perché c'è.\nSeconda riga.\n";
  fs.writeFileSync(patch, Buffer.concat([Buffer.from(intro), diffPatch(new Map(paths.map((rel) => [rel, readOr(v1, rel)])), patched, paths)]));

  if (touchedBy(patch).join() !== paths.join()) problems.push(`file insoliti: la patch tocca ${touchedBy(patch).join(", ")}`);
  const { dir, rows } = rebase(v1, v2, [patch]);
  if (rows[0].state !== "tre-vie") return [...problems, `file insoliti: ${describe(rows[0]).trim()}`];
  if (!rows[0].text.toString().startsWith(`${intro}diff --git `)) problems.push("file insoliti: la patch riscritta perde la spiegazione in testa");
  // Il risultato, e quello della patch riscritta sui file nuovi.
  fs.writeFileSync(path.join(patches, "riscritta"), rows[0].text);
  git(["init", "-q"], { cwd: v2 });
  git(["apply", "--whitespace=nowarn", path.join(patches, "riscritta")], { cwd: v2 });
  for (const [label, where] of [["fusione", dir], ["patch riscritta", v2]]) {
    const [text, binary, script] = paths.map((rel) => readOr(where, rel));
    if (text.data.toString() !== lines({ 2: "due", 4: "vicina" })) problems.push(`file insoliti, ${label}: il nome con lo spazio non ha le due modifiche`);
    if (!binary.data.equals(Buffer.from([0, 9, 255]))) problems.push(`file insoliti, ${label}: il binario non è quello della patch`);
    if (!script.exec || script.data.toString() !== lines({ 4: "vicina" })) problems.push(`file insoliti, ${label}: lo script perde il permesso o la modifica dell'upstream`);
  }
  return problems;
}

/// Un file rinominato si conta anche alla partenza, col suo nome vero se git lo
/// scrive fra virgolette; la stessa modifica nella patch e nell'upstream si
/// tiene, anche in un binario; un comando col nome di una proprietà di
/// `Object` non è un comando.
function sameChangeCase() {
  const problems = [];
  const patches = tempdir("patch");
  const patch = path.join(patches, "1-rinomina");
  fs.writeFileSync(patch, 'diff --git "a/src/citt\\303\\240.txt" b/src/paese.txt\nsimilarity index 100%\nrename from "src/citt\\303\\240.txt"\nrename to src/paese.txt\n');
  const touched = touchedBy(patch).join(", ");
  if (touched !== "src/città.txt, src/paese.txt") problems.push(`file rinominato: la patch tocca ${touched}`);
  fs.rmSync(patches, { recursive: true, force: true });
  const file = (...bytes) => ({ data: Buffer.from(bytes), exec: false });
  const fused = merge3(file(0, 9, 255), file(0, 1, 2), file(0, 9, 255));
  if (!fused.ok || !fused.file.data.equals(Buffer.from([0, 9, 255]))) problems.push("stessa modifica a un binario: non si fonde");
  const run = spawnSync(process.execPath, [fileURLToPath(import.meta.url), Object.keys(MOTORI)[0], "constructor"]);
  if (run.status !== 1 || !run.stderr.toString().startsWith("uso: ")) problems.push("comando «constructor»: accettato");
  return problems;
}

/// Le dipendenze di un crate che l'upstream ha tolto del tutto si dicono.
function removedCrateCase() {
  const managed = MANAGED;
  MANAGED = ["crates"];
  const manifest = (dep) => ({ data: Buffer.from(`[dependencies]\n${dep} = "1"\n`), exec: false });
  const before = tempdir("finto");
  writeOr(before, "crates/resta/Cargo.toml", manifest("a"));
  writeOr(before, "crates/via/Cargo.toml", manifest("b"));
  const after = tempdir("finto");
  writeOr(after, "crates/resta/Cargo.toml", manifest("a"));
  const changes = dependencyChanges(before, after);
  MANAGED = managed;
  return changes.length === 1 && changes[0].endsWith("-via: - dependencies: b") ? [] : [`crate tolto: dipendenze ${changes.join(", ") || "nessuna"}`];
}

/// Un'opzione che il comando non ha, o senza valore, ferma il comando.
function optionCases() {
  const problems = [];
  const cases = [
    [["--rev", "abc", "--source", "/x"], true],
    [["--rev", "abc", "--soruce", "/x"], false],
    [["--rev", "abc", "/x"], false],
    [["--rev", "--source", "/x"], false],
    [["--rev"], false],
  ];
  for (const [args, good] of cases) {
    let ok = true;
    try {
      options(args, OPZIONI.report);
    } catch (error) {
      if (!(error instanceof Failure)) throw error;
      ok = false;
    }
    if (ok !== good) problems.push(`opzioni «${args.join(" ")}»: ${ok ? "accettate" : "rifiutate"}`);
  }
  return problems;
}

/// Un percorso gestito che l'upstream ha tolto (WordCraft ha spostato
/// `crates/proof` fuori dal repository, #254): `extract` prende gli altri e lo
/// nomina in `missing`, invece di fermarsi su `git archive`.
function removedPathCase() {
  const problems = [];
  const repo = tempdir("tolto");
  writeOr(repo, "src/a.txt", { data: Buffer.from("a\n"), exec: false });
  writeOr(repo, "Cargo.toml", { data: Buffer.from('[workspace]\n\n[workspace.package]\nversion = "1.0.0"\n'), exec: false });
  const quiet = { cwd: repo };
  git(["init", "-q"], quiet);
  git(["add", "."], quiet);
  git(["-c", "user.name=autoprova", "-c", "user.email=autoprova@invalid", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "uno"], quiet);
  const rev = git(["rev-parse", "HEAD"], quiet).toString().trim();
  const managed = MANAGED;
  MANAGED = ["src", "tolto"];
  try {
    const { dir, missing } = extract(repo, rev);
    if (missing.join() !== "tolto") problems.push(`percorso tolto: missing è «${missing.join()}», atteso «tolto»`);
    if (readOr(dir, "src/a.txt")?.data.toString() !== "a\n") problems.push("percorso tolto: gli altri percorsi gestiti non sono stati estratti");
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (error) {
    problems.push(`percorso tolto: extract si ferma (${error.message.split("\n")[0]})`);
  } finally {
    MANAGED = managed;
    fs.rmSync(repo, { recursive: true, force: true });
  }
  return problems;
}

/// Le regole delle versioni su manifest finti: zero righe nel Cargo.toml di
/// Fub vanno bene ma senza `[workspace.package]` no; il crate che si chiama
/// come la voce; il percorso con il trattino; il crate con un altro nome e la
/// dipendenza rinominata. Ogni caso ha il suo rosso.
/// Le dipendenze di un manifest, in riga e in sottotabella.
function dependencyCases() {
  const problems = [];
  const text = [
    "[package]", 'name = "x"', "",
    "[dependencies]", 'a = "1"', "b = { workspace = true }", "",
    "[dependencies.c]", "workspace = true", "features = [\"f\"]", "",
    "[dependencies.d]", 'version = "2"', "",
    "[target.'cfg(unix)'.dev-dependencies.e]", "workspace = true", "",
    "[features]", 'g = ["a"]', "",
  ].join("\n");
  const deps = [...dependencies(text)].sort().join(", ");
  const wanted = "dependencies: a, dependencies: b, dependencies: c, dependencies: d, target.'cfg(unix)'.dev-dependencies: e";
  if (deps !== wanted) problems.push(`dipendenze: ${deps}, attese ${wanted}`);
  const inh = inherited(text).sort().join(", ");
  if (inh !== "b, c, e") problems.push(`ereditate: ${inh}, attese b, c, e`);
  return problems;
}

function versionCases() {
  const problems = [];
  const files = (root, own) => (rel) => (rel === "Cargo.toml" ? root : rel.endsWith("/Cargo.toml") ? own : "");
  const pkg = (v) => `[workspace]\nresolver = "3"\n\n[workspace.package]\nversion = "${v}"\n`;
  const expect = (label, got, wanted) => {
    if (got.length !== wanted) problems.push(`versioni, ${label}: ${wanted} problemi attesi, trovati ${got.length}${got.length ? ` (${got.join("; ")})` : ""}`);
  };
  // 1. Fub non nomina ancora il motore: va bene; senza [workspace.package] no.
  expect("zero righe in Fub", versionProblems("motore", files("[workspace]\n", pkg("1.0.0")), "1.0.0"), 0);
  expect("senza [workspace.package]", versionProblems("motore", files("[workspace]\n", "[workspace]\n"), "1.0.0"), 1);
  // Una copia di soli dati, senza crate, non ha un Cargo.toml da cui leggere la versione.
  expect("copia di soli dati", versionProblems("craft-i18n", files("[workspace]\n", ""), "0.1.0"), 0);
  // 2. Il crate con il nome della voce, nella cartella e in Fub.
  const lib = (v) => `craft-docpath = { path = "crates/docpath", version = "${v}" }\n`;
  const libFub = (v) => `craft-docpath = { path = "vendor/craft-docpath/crates/docpath", version = "${v}" }\n`;
  expect("crate come la voce", versionProblems("craft-docpath", files(libFub("0.1.0"), pkg("0.1.0") + lib("0.1.0")), "0.1.0"), 0);
  expect("crate come la voce, versione vecchia", versionProblems("craft-docpath", files(libFub("0.0.9"), pkg("0.1.0") + lib("0.0.9")), "0.1.0"), 2);
  // 3. Il percorso con il trattino (`three-d`), con una chiave in mezzo.
  const dash = (v) => `motore-three-d = { path = "crates/three-d", default-features = false, version = "${v}" }\n`;
  expect("percorso con il trattino", versionProblems("motore", files("", pkg("2.0.0") + dash("2.0.0")), "2.0.0"), 0);
  expect("percorso con il trattino, versione vecchia", versionProblems("motore", files("", pkg("2.0.0") + dash("1.0.0")), "2.0.0"), 1);
  // 4. Crate con un altro nome (`craft-*` di craft-libs) e una dipendenza di Fub
  // rinominata: conta il percorso, non il nome.
  const other = (v) => `craft-proof = { path = "crates/proof", version = "${v}" }\n`;
  const renamed = (v) => `wordcraft-proof = { package = "craft-proof", path = "vendor/craft-libs/crates/proof", version = "${v}" }\n`;
  expect("crate con un altro nome", versionProblems("craft-libs", files(renamed("0.1.0"), pkg("0.1.0") + other("0.1.0")), "0.1.0"), 0);
  expect("crate con un altro nome, versione vecchia", versionProblems("craft-libs", files(renamed("0.0.9"), pkg("0.1.0") + other("0.0.9")), "0.1.0"), 2);
  // 5. Le chiavi dopo la versione, e il Cargo.toml di un altro motore.
  const after = (v) => `motore-layout = { path = "crates/layout", version = "${v}", default-features = false, features = ["png", "bmp"] }\n`;
  expect("chiavi dopo la versione, versione vecchia", versionProblems("motore", files("", pkg("2.0.0") + after("1.0.0")), "2.0.0"), 1);
  const crossed = (v) => (rel) => (rel === "vendor/wordcraft/Cargo.toml" ? `craft-tiff = { path = "../craft-libs/crates/tiff", version = "${v}" }\n` : rel === "vendor/craft-libs/Cargo.toml" ? pkg("0.1.0") : "");
  expect("crate preso da un altro motore", versionProblems("craft-libs", crossed("0.1.0"), "0.1.0"), 0);
  expect("crate preso da un altro motore, versione vecchia", versionProblems("craft-libs", crossed("0.0.9"), "0.1.0"), 1);
  return problems;
}

/// Ogni motore di `motori.mjs` ha un mirror di Fub; il primo `update` lo
/// scrive nel lock, e il lock che c'è dice lo stesso repository e lo stesso
/// mirror.
function provenance() {
  const problems = [];
  for (const id of Object.keys(MOTORI)) {
    scegli(id);
    if (!/^https:\/\/github\.com\/Fubeo\/[A-Za-z0-9._-]+$/.test(MIRROR)) {
      problems.push(`${id}: il mirror di motori.mjs non è un repository di Fubeo: "${MIRROR}"`);
    }
    const first = firstLock();
    if (first.mirror !== MIRROR || first.repository !== REPOSITORY) {
      problems.push(`${id}: il primo update non parte da repository e mirror di motori.mjs`);
    }
    if (!fs.existsSync(LOCK)) continue;
    const lock = readLock();
    if (lock.repository !== REPOSITORY) problems.push(`${id}: repository ${lock.repository} nel lock, ${REPOSITORY} in motori.mjs`);
    if ((lock.mirror ?? "") !== MIRROR) problems.push(`${id}: mirror "${lock.mirror ?? ""}" nel lock, "${MIRROR}" in motori.mjs`);
  }
  return problems;
}

/// Le opzioni di un comando, `--nome valore`. Una che il comando non ha ferma
/// tutto: un `--source` scritto male scaricherebbe dalla rete in silenzio.
function options(args, allowed) {
  const out = {};
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i];
    if (!allowed.includes(name)) fail(`opzione sconosciuta: ${name}\n${USO}`);
    if (name in out) fail(`${name} è scritta due volte`);
    if (!args[i + 1] || args[i + 1].startsWith("--")) fail(`${name} vuole un valore`);
    out[name] = args[i + 1];
  }
  return out;
}

const USO =
  "uso: vendor.mjs <motore> update --rev <sha> [--tag <tag>] [--source <percorso o URL>] | [<motore>] check | <motore> verify-upstream [--source <percorso o URL>] | <motore> report --rev <sha> [--source <percorso o URL>] | <motore> gate | self-test";

/// I comandi su un motore, con le opzioni di ciascuno.
const OPZIONI = {
  check: [],
  update: ["--rev", "--source", "--tag"],
  "verify-upstream": ["--source"],
  report: ["--rev", "--source"],
  gate: [],
};

try {
  const argv = process.argv.slice(2);
  if (argv[0] === "self-test" && argv.length === 1) {
    selfTest();
    done();
    process.exit(0);
  }
  if (argv[0] === "check" && argv.length === 1) {
    // Tutti i motori, uno dopo l'altro: il primo che non torna ferma.
    for (const id of Object.keys(MOTORI)) {
      scegli(id);
      fs.rmSync(check().upstream, { recursive: true, force: true });
    }
    done();
    process.exit(0);
  }
  const [id, command, ...args] = argv;
  if (!id) fail(USO);
  scegli(id);
  const given = options(args, Object.hasOwn(OPZIONI, command) ? OPZIONI[command] : fail(USO));
  if (command === "check") {
    fs.rmSync(check().upstream, { recursive: true, force: true });
  } else if (command === "update") {
    update(given["--rev"] ?? fail("update vuole --rev <sha>"), given["--source"], given["--tag"]);
  } else if (command === "verify-upstream") {
    verifyUpstream(given["--source"]);
  } else if (command === "report") {
    if (!report(given["--rev"] ?? fail("report vuole --rev <sha>"), given["--source"])) process.exitCode = 1;
  } else if (command === "gate") {
    if (!gate()) process.exitCode = 1;
  }
} catch (error) {
  done();
  if (!(error instanceof Failure)) throw error;
  console.error(error.message);
  process.exit(1);
}
done();
