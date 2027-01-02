// Prove di `pacchetti-di-sistema.sh`, senza rete e senza root:
//   node --test .github/scripts/pacchetti-di-sistema.test.mjs
//
// `sudo` e `apt-get` sono finti e stanno primi nel PATH; `timeout` è quello
// vero, perché è lui che deve fermare lo scarico e mai l'installazione.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "pacchetti-di-sistema.sh");
const LIMITE = 1;

// Ogni fase legge la sua riga di `<fase>.esiti`, una per chiamata; finite le
// righe vale l'ultima. `lento` scarica con un processo figlio, come apt.
const APT_FINTO = `#!/usr/bin/env bash
case " $* " in
  *" update "*) fase=indici ;;
  *" --download-only "*) fase=scarico ;;
  *" --simulate "*) fase=simulazione ;;
  *) fase=installazione ;;
esac
echo "$fase $*" >> "$FINTO/chiamate"
n=$(grep -c "^$fase " "$FINTO/chiamate")
esito=$(sed -n "\${n}p" "$FINTO/$fase.esiti" 2>/dev/null)
[ -n "$esito" ] || esito=$(tail -n 1 "$FINTO/$fase.esiti" 2>/dev/null)
case $esito in
  lento) sleep 60 & echo $! >> "$FINTO/figli"; wait ;;
  errore) echo "E: finto" >&2; exit 100 ;;
  lunga) sleep ${LIMITE * 2} ;;
esac
echo "$fase finita" >> "$FINTO/finite"
`;

const SPECCHI = "http://azure.archive.ubuntu.com/ubuntu/\tpriority:1\nhttps://security.ubuntu.com/ubuntu/\tpriority:3\n";

function prova(t, esiti, argomenti = ["pacchetto-a", "pacchetto-b"]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pacchetti-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bin = path.join(dir, "bin");
  const apt = path.join(dir, "apt");
  fs.mkdirSync(bin);
  fs.mkdirSync(path.join(apt, "sources.list.d"), { recursive: true });
  fs.writeFileSync(path.join(bin, "sudo"), '#!/bin/sh\nexec "$@"\n', { mode: 0o755 });
  fs.writeFileSync(path.join(bin, "apt-get"), APT_FINTO, { mode: 0o755 });
  fs.writeFileSync(path.join(apt, "apt-mirrors.txt"), SPECCHI);
  fs.writeFileSync(path.join(apt, "sources.list.d", "ubuntu.sources"), "URIs: http://azure.archive.ubuntu.com/ubuntu/\n");
  fs.writeFileSync(path.join(apt, "sources.list.d", "ms.list"), "deb https://packages.microsoft.com/ubuntu noble main\n");
  for (const [fase, righe] of Object.entries(esiti)) {
    fs.writeFileSync(path.join(dir, `${fase}.esiti`), `${righe.join("\n")}\n`);
  }
  const r = spawnSync(SCRIPT, argomenti, {
    encoding: "utf8",
    timeout: 50_000,
    env: {
      ...process.env,
      PATH: `${bin}${path.delimiter}${process.env.PATH}`,
      FINTO: dir,
      PACCHETTI_APT_DIR: apt,
      PACCHETTI_LIMITE_INDICI: String(LIMITE),
      PACCHETTI_LIMITE_SCARICO: String(LIMITE),
    },
  });
  const leggi = (nome) => {
    const file = path.join(dir, nome);
    return fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean) : [];
  };
  const chiamate = leggi("chiamate");
  return {
    stato: r.status,
    testo: r.stdout + r.stderr,
    chiamate,
    fasi: chiamate.map((riga) => riga.split(" ")[0]),
    finite: leggi("finite"),
    figli: leggi("figli").map(Number),
    specchi: fs.readFileSync(path.join(apt, "apt-mirrors.txt"), "utf8"),
    sorgenti: fs.readFileSync(path.join(apt, "sources.list.d", "ubuntu.sources"), "utf8"),
    microsoft: fs.existsSync(path.join(apt, "sources.list.d", "ms.list")),
  };
}

test("buono al primo colpo: tre chiamate, lo specchio del runner resta", (t) => {
  const r = prova(t, {}, ["--no-install-recommends", "pacchetto-a"]);
  assert.equal(r.stato, 0, r.testo);
  assert.deepEqual(r.fasi, ["indici", "scarico", "installazione"]);
  for (const riga of r.chiamate.slice(1)) assert.match(riga, /--no-install-recommends pacchetto-a$/);
  assert.match(r.chiamate[2], /--no-download/);
  assert.equal(r.specchi, SPECCHI);
  assert.equal(r.microsoft, false);
  assert.doesNotMatch(r.testo, /::(warning|error)/);
});

test("scarico lento, poi buono: si ferma con i suoi figli e riprova dall'archivio ufficiale", (t) => {
  const r = prova(t, { scarico: ["lento", "ok"] });
  assert.equal(r.stato, 0, r.testo);
  assert.deepEqual(r.fasi, ["indici", "scarico", "indici", "scarico", "installazione"]);
  assert.equal(r.specchi, SPECCHI.replace("azure.", ""));
  assert.equal(r.sorgenti, "URIs: http://archive.ubuntu.com/ubuntu/\n");
  assert.match(r.testo, /::warning .*riprovo da archive\.ubuntu\.com/);
  assert.equal(r.figli.length, 1);
  assert.throws(() => process.kill(r.figli[0], 0), { code: "ESRCH" });
});

test("indici lenti: si riprova senza scaricare con indici vecchi", (t) => {
  const r = prova(t, { indici: ["lento", "ok"] });
  assert.equal(r.stato, 0, r.testo);
  assert.deepEqual(r.fasi, ["indici", "indici", "scarico", "installazione"]);
});

test("sempre lento: cade in fretta, nomina lo specchio e non installa", (t) => {
  const r = prova(t, { scarico: ["lento"] });
  assert.equal(r.stato, 1, r.testo);
  assert.equal(r.fasi.filter((f) => f === "scarico").length, 3);
  assert.ok(!r.fasi.includes("installazione"));
  assert.match(r.testo, /::error .*specchio di Ubuntu, non il codice di Fub/);
});

test("errore di scarico, poi buono", (t) => {
  const r = prova(t, { scarico: ["errore", "ok"] });
  assert.equal(r.stato, 0, r.testo);
  assert.deepEqual(r.fasi, ["indici", "scarico", "simulazione", "indici", "scarico", "installazione"]);
});

test("indici in parte falliti ma pacchetti raggiungibili: si installa", (t) => {
  const r = prova(t, { indici: ["errore"] });
  assert.equal(r.stato, 0, r.testo);
  assert.deepEqual(r.fasi, ["indici", "scarico", "installazione"]);
});

test("un nome sbagliato non si riprova e non dà la colpa allo specchio", (t) => {
  const r = prova(t, { scarico: ["errore"], simulazione: ["errore"] });
  assert.equal(r.stato, 1, r.testo);
  assert.deepEqual(r.fasi, ["indici", "scarico", "simulazione"]);
  assert.match(r.testo, /::error .*nome sbagliato/);
  assert.doesNotMatch(r.testo, /[Ss]pecchio/);
});

test("l'installazione dura più del limite e non viene interrotta", (t) => {
  const r = prova(t, { installazione: ["lunga"] });
  assert.equal(r.stato, 0, r.testo);
  assert.equal(r.finite.at(-1), "installazione finita");
});

test("un'installazione fallita tiene l'uscita di apt e non si riprova", (t) => {
  const r = prova(t, { installazione: ["errore"] });
  assert.equal(r.stato, 100, r.testo);
  assert.equal(r.fasi.filter((f) => f === "installazione").length, 1);
  assert.doesNotMatch(r.testo, /[Ss]pecchio/);
});
