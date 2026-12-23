#!/usr/bin/env node
// Ogni materiale di terzi che Fub porta con sé ha il suo avviso.
//
//   node .github/scripts/check-avvisi.mjs             controlla il repository
//   node .github/scripts/check-avvisi.mjs --self-test prova la guardia su casi rotti
//
// Guarda i file tracciati e fallisce quando:
// - un file di carattere sta in una cartella senza il testo della sua licenza,
//   o la cartella o la famiglia non sono nominate in `THIRD_PARTY_NOTICES.md`;
// - una cartella di `vendor/` non è nominata in `THIRD_PARTY_NOTICES.md`;
// - un manifest accende una feature che incorpora materiale con una licenza
//   sua (`INCORPORATI` qui sotto) e l'avviso non c'è.
//
// Le dipendenze normali non passano di qui: le loro licenze le raccoglie
// `packaging/licenze/licenze.mjs` quando si costruisce un pacchetto.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const AVVISI = "THIRD_PARTY_NOTICES.md";
const CARATTERE = /\.(woff2?|ttf|otf|ttc|pfb|eot)$/i;
const LICENZA = /^(OFL|LICEN[CS]E|COPYING)[^/]*$/i;

/// Le librerie che portano materiale con una licenza sua, diversa da quella
/// del codice. `feature: null` vale per la libreria comunque accesa;
/// `diSerie` dice che la feature è fra le sue `default`. `avviso` è la frase
/// che l'avviso deve contenere.
const INCORPORATI = [
  { libreria: "hayro", feature: null, avviso: "Compact ICC Profiles" },
  { libreria: "hayro", feature: "embed-fonts", diSerie: true, avviso: "Copyright 2014 PDFium Authors" },
  { libreria: "hayro", feature: "embed-cmaps", diSerie: true, avviso: "Copyright 1990-2023 Adobe" },
];

/// Le parole del nome di famiglia, dal nome del file: `SourceSans3-Bold.ttf`
/// dà `source sans 3`, `ibm-plex-mono-latin-400-normal.woff2` dà `ibm plex mono`.
function famiglia(file) {
  return path
    .basename(file)
    .replace(CARATTERE, "")
    .replace(/[-_](latin|cyrillic|greek|vietnamese|regular|bold(?:it)?|italic|it\b|medium|semibold|light|black|variable|wght|opsz|\d{3}\b).*$/i, "")
    .replace(/([a-z])([A-Z0-9])/g, "$1 $2")
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((parola) => parola.toLowerCase());
}

function nominata(testo, parole) {
  const nome = parole.map((parola) => parola.replace(/[^\p{L}\p{N}]/gu, "\\$&")).join("[\\s_-]*");
  return new RegExp(`(?<![\\p{L}\\p{N}])${nome}(?![\\p{L}\\p{N}])`, "iu").test(testo);
}

/// Le dichiarazioni di `libreria` in un manifest: le feature chieste e se
/// tiene quelle di serie. Legge la forma su una riga e quella a tabella.
function dichiarazioni(manifest, libreria) {
  const senzaCommenti = manifest.replace(/^\s*#.*$/gm, "");
  const trovate = [];
  for (const m of senzaCommenti.matchAll(new RegExp(`^\\s*${libreria}\\s*=\\s*("[^"]*"|\\{[^}]*\\})`, "gm"))) trovate.push(m[1]);
  for (const m of senzaCommenti.matchAll(new RegExp(`^\\s*\\[[^\\]]*dependencies\\.${libreria}\\]\\s*$([^[]*(?:\\[[^\\]]*\\][^[\\n]*\\n[^[]*)*)`, "gm"))) trovate.push(m[1]);
  return trovate.map((testo) => ({
    diSerie: !/default-features\s*=\s*false/.test(testo),
    feature: [...(/features\s*=\s*\[([^\]]*)\]/.exec(testo.replace(/default-features/g, ""))?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]),
  }));
}

/// Gli errori, vuoti se ogni materiale ha il suo avviso. `leggi` dà il testo
/// di un file tracciato.
function controlla(files, leggi) {
  const errori = [];
  const avvisi = files.includes(AVVISI) ? leggi(AVVISI) : "";
  if (!avvisi) errori.push(`manca ${AVVISI}`);

  const cartelle = new Map();
  for (const file of files.filter((f) => CARATTERE.test(f))) {
    const dir = path.posix.dirname(file);
    cartelle.set(dir, [...(cartelle.get(dir) ?? []), file]);
  }
  for (const [dir, caratteri] of cartelle) {
    if (!files.some((f) => path.posix.dirname(f) === dir && LICENZA.test(path.posix.basename(f)))) {
      errori.push(`${dir}/: caratteri senza il testo della licenza accanto`);
    }
    if (!avvisi.includes(`${dir}/`)) errori.push(`${dir}/: caratteri che ${AVVISI} non nomina`);
    for (const nome of new Set(caratteri.map((f) => famiglia(f).join(" ")))) {
      if (!nominata(avvisi, nome.split(" "))) errori.push(`${dir}/: ${AVVISI} non nomina la famiglia «${nome}»`);
    }
  }

  for (const dir of new Set(files.map((f) => /^(vendor\/[^/]+)\//.exec(f)?.[1]).filter(Boolean))) {
    if (!avvisi.includes(`${dir}/`)) errori.push(`${dir}/: copia di terzi che ${AVVISI} non nomina`);
  }

  // I banchi di misura di `tools/` non entrano nell'app.
  for (const file of files.filter((f) => /(^|\/)Cargo\.toml$/.test(f) && !f.startsWith("tools/"))) {
    const manifest = leggi(file);
    for (const { libreria, feature, diSerie, avviso } of INCORPORATI) {
      const accesa = dichiarazioni(manifest, libreria).some(
        (d) => feature === null || d.feature.includes(feature) || (diSerie && d.diSerie),
      );
      if (accesa && !avvisi.includes(avviso)) {
        errori.push(`${file}: ${libreria}${feature ? ` con ${feature}` : ""} incorpora materiale senza avviso in ${AVVISI} (manca «${avviso}»)`);
      }
    }
  }
  return errori;
}

function selfTest() {
  const base = {
    [AVVISI]: [
      "I caratteri di `app/fonts/`: Source Sans 3 e IBM Plex Mono.",
      "La copia in `vendor/motore/`.",
      "Compact ICC Profiles. Copyright 2014 PDFium Authors",
    ].join("\n"),
    "app/fonts/SourceSans3-Bold.ttf": "",
    "app/fonts/ibm-plex-mono-latin-400-normal.woff2": "",
    "app/fonts/OFL.txt": "",
    "vendor/motore/LICENSE-MIT": "",
    "crates/a/Cargo.toml": '[dependencies]\n# hayro = "0"\nhayro = { version = "0.6", default-features = false, features = ["embed-fonts"] }\n',
  };
  const casi = [
    ["tutto a posto", {}, null],
    ["cartella senza licenza", { "app/fonts/OFL.txt": undefined }, "senza il testo della licenza"],
    ["famiglia nuova", { "app/fonts/inter-latin-wght-normal.woff2": "" }, "la famiglia «inter»"],
    ["cartella nuova", { "altro/Inter-Bold.ttf": "", "altro/OFL.txt": "" }, "altro/: caratteri che"],
    ["copia nuova", { "vendor/nuovo/lib.rs": "" }, "vendor/nuovo/: copia di terzi"],
    ["feature nuova", { "crates/a/Cargo.toml": 'hayro = { version = "0.6", default-features = false, features = ["embed-cmaps"] }' }, "embed-cmaps"],
    ["feature di serie", { "crates/a/Cargo.toml": 'hayro = "0.6"' }, "embed-cmaps"],
    ["feature a tabella", { "crates/a/Cargo.toml": '[target.x.dependencies.hayro]\nversion = "0.6"\ndefault-features = false\nfeatures = ["embed-cmaps"]\n' }, "embed-cmaps"],
    ["banco di misura", { "tools/banco/Cargo.toml": 'hayro = "0.6"' }, null],
    ["avviso tolto", { [AVVISI]: base[AVVISI].replace("Copyright 2014 PDFium Authors", "") }, "embed-fonts"],
    ["senza avvisi", { [AVVISI]: undefined }, `manca ${AVVISI}`],
  ];
  const falliti = [];
  for (const [nome, cambi, atteso] of casi) {
    const albero = Object.fromEntries(Object.entries({ ...base, ...cambi }).filter(([, testo]) => testo !== undefined));
    const errori = controlla(Object.keys(albero), (f) => albero[f]);
    const torna = atteso === null ? errori.length === 0 : errori.some((e) => e.includes(atteso));
    if (!torna) falliti.push(`${nome}: ${JSON.stringify(errori)}`);
  }
  if (falliti.length) {
    console.error(`Autoprova di check-avvisi.mjs fallita:\n- ${falliti.join("\n- ")}`);
    process.exit(1);
  }
  console.log(`Autoprova di check-avvisi.mjs riuscita: ${casi.length} casi.`);
}

if (process.argv.includes("--self-test")) {
  selfTest();
} else {
  const root = process.cwd();
  // Anche i file nuovi non ancora aggiunti: la guardia gira prima del commit.
  const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 })
    .split("\0")
    .filter((f) => f && fs.existsSync(path.join(root, f)));
  const errori = controlla(files, (f) => fs.readFileSync(path.join(root, f), "utf8"));
  if (errori.length) {
    console.error(`Materiale di terzi senza avviso:\n\n- ${errori.join("\n- ")}`);
    process.exit(1);
  }
  console.log("Ogni carattere, copia di vendor/ e materiale incorporato ha il suo avviso.");
}
