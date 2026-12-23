// Prova `licenze.mjs` su un repository finto: chi entra nell'elenco, che cosa
// si legge, e che un pacchetto senza testo è nominato.
//
//   node --test packaging/licenze/licenze.test.mjs

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { TITLE, compose, cratePackages, groupTexts, htmlText, licenceFiles, npmPackages } from "./licenze.mjs";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "fub-licenze-"));
after(() => fs.rmSync(root, { recursive: true, force: true }));

function write(rel, text) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

write("LICENSE-MIT", "MIT di Fub");
write("LICENSE-APACHE", "Apache di Fub");
write("THIRD_PARTY_NOTICES.md", "# Materiale di terzi\n\nUn avviso.");
write("vendor/motore/LICENSE-MIT", "MIT del motore");
write("vendor/motore/dati/LICENCE-PAROLE.txt", "Testo del dizionario");
write("apps/client/public/fonts/OFL.txt", "Testo dei caratteri");
write("registro/alfa/LICENSE-MIT", "MIT\r\n  comune");
write("registro/alfa/assets/LICENSE_FOXIT", "Testo dei caratteri incorporati");
write("registro/alfa/src/license.rs", "fn non_e_una_licenza() {}");
write("registro/alfa/test_data/LICENSE", "Testo dei dati di prova");
write("registro/beta/LICENSE.md", "MIT comune");
write("registro/gamma/README.md", "nessuna licenza");

const pkg = (name, source = "registry+x") => ({
  id: name,
  name,
  version: "1.0.0",
  source,
  license: "MIT",
  repository: `https://esempio.test/${name}`,
  manifest_path: path.join(root, "registro", name, "Cargo.toml"),
});
const dep = (name, kind = null) => ({ pkg: name, dep_kinds: [{ kind, target: null }] });
const metadata = {
  packages: [pkg("app", null), pkg("interno", null), ...["alfa", "beta", "gamma", "prova", "build", "altrove"].map((n) => pkg(n))],
  workspace_members: ["app", "interno"],
  resolve: {
    nodes: [
      { id: "app", deps: [dep("interno"), dep("alfa"), dep("prova", "dev"), dep("build", "build")] },
      { id: "interno", deps: [dep("gamma")] },
      { id: "alfa", deps: [dep("beta")] },
      { id: "build", deps: [dep("altrove")] },
    ],
  },
};

test("entrano le dipendenze normali, anche indirette, e non i crate di Fub", () => {
  assert.deepEqual(cratePackages(metadata, ["app"]).map((p) => p.name).sort(), ["alfa", "beta", "gamma"]);
});

test("un crate di partenza che non c'è ferma tutto", () => {
  assert.throws(() => cratePackages(metadata, ["sparito"]), /sparito/);
});

test("i testi si cercano anche nelle sottocartelle, il codice e le prove no", () => {
  const names = licenceFiles(path.join(root, "registro/alfa")).map((file) => path.basename(file));
  assert.deepEqual(names, ["LICENSE-MIT", "LICENSE_FOXIT"]);
});

test("il file ha tutto, unisce i testi uguali e nomina chi non ne ha", () => {
  const { text, missing } = compose({ root, packages: cratePackages(metadata, ["app"]) });
  assert.equal(text.split("\n")[0], TITLE);
  for (const piece of ["MIT di Fub", "Apache di Fub", "Un avviso.", "MIT del motore", "Testo del dizionario", "Testo dei caratteri", "Testo dei caratteri incorporati"]) {
    assert.ok(text.includes(piece), piece);
  }
  assert.equal(text.match(/MIT\s+comune/g).length, 1);
  assert.match(text, /\* alfa 1\.0\.0 .*\n\* beta 1\.0\.0 /);
  assert.deepEqual(missing.map((p) => p.name), ["gamma"]);
  assert.match(text, /senza un testo[\s\S]*\* gamma 1\.0\.0 \(Rust; MIT\) https:\/\/esempio\.test\/gamma/);
});

test("dal lockfile npm restano i pacchetti che il client porta", () => {
  write("npm/package-lock.json", JSON.stringify({
    packages: {
      "": { name: "client" },
      "node_modules/dentro": { version: "2.0.0", license: "ISC" },
      "node_modules/sviluppo": { version: "1.0.0", dev: true },
      "node_modules/nativo": { version: "1.0.0", optional: true, os: ["linux"] },
    },
  }));
  write("npm/node_modules/dentro/package.json", JSON.stringify({ name: "dentro", version: "2.0.0", license: "ISC" }));
  const packages = npmPackages(path.join(root, "npm"));
  assert.deepEqual(packages.map((p) => [p.name, p.version, p.licence]), [["dentro", "2.0.0", "ISC"]]);
  fs.rmSync(path.join(root, "npm/node_modules/dentro"), { recursive: true });
  assert.throws(() => npmPackages(path.join(root, "npm")), /npm ci/);
});

test("un testo vuoto non fa gruppo, e una pagina HTML diventa testo", () => {
  assert.deepEqual(groupTexts([{ owner: "a", text: "" }]), []);
  assert.equal(htmlText("<!DOCTYPE html><head><title>x</title></head><p>A &amp; B</p>"), "A & B");
});

test("la scheda «Informazioni» cerca la stessa prima riga", () => {
  const panel = fs.readFileSync(new URL("../../apps/client/src/panels/licences.ts", import.meta.url), "utf8");
  assert.ok(panel.includes(`export const LICENCES_TITLE = "${TITLE}";`));
});
