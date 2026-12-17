// Riunisce le parti del banco dell'accessibilità di una luce, come le fa
// girare la CI (`a11y.mjs --parte=k/n`, un job per parte):
//
//     node bench/a11y-riunisci.mjs --light=dark --parti=2 <cartella>
//
// Nella cartella cerca i `parte.json` (anche nelle sottocartelle, una per
// artefatto). È verde solo se ci sono tutte le n parti di quella luce, una
// volta ciascuna, ognuna verde, e se ogni voce del debito dichiarato di quella
// luce si è vista in almeno una parte: una voce che nessuna parte mostra più è
// riparata, e va tolta da `a11y-debito.mjs`, come nel giro intero.
// Solo moduli di Node e i dati del debito: il job non installa niente.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { problems } from "./a11y-debito.mjs";

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const light = arg("light");
const parts = Number(arg("parti"));
const folder = process.argv.slice(2).find((a) => !a.startsWith("--"));
if (!light || !Number.isInteger(parts) || parts < 1 || !folder) {
  console.error("uso: node bench/a11y-riunisci.mjs --light=dark|light --parti=n <cartella>");
  process.exit(2);
}

async function partFiles(dir) {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await partFiles(path)));
    else if (entry.name === "parte.json") found.push(path);
  }
  return found;
}

const records = [];
for (const file of await partFiles(folder)) records.push(JSON.parse(await readFile(file, "utf8")));
const found = problems(records, light, parts);
const scenes = records.filter((r) => r.luci?.[0] === light).reduce((n, r) => n + (r.scene ?? 0), 0);
if (found.length === 0) {
  console.log(`Contrasto e tastiera (${light}): ${parts} parti verdi, ${scenes} scene, il debito dichiarato si vede ancora.`);
} else {
  for (const p of found) console.error(`✗ ${p}`);
  process.exitCode = 1;
}
