// I comandi che vanno nel livello corrente stanno in due elenchi: qui, per
// mandare il livello, e nel ponte, che lo toglie prima del motore.
import { expect, it } from "vitest";
import { METTONO_NEL_LIVELLO } from "./livello-gesto";

/// Il modulo di Node, importato col nome calcolato: il client non ne ha i tipi.
const NODE = "node:";
const fs = (await import(/* @vite-ignore */ `${NODE}fs`)) as { readFileSync(path: string, encoding: "utf8"): string };
const PONTE = decodeURIComponent(new URL("../../../../../../crates/fub-disegno/src/famiglie/livello_corrente.rs", import.meta.url).pathname);

it("i comandi che vanno nel livello corrente sono quelli del ponte", () => {
  const elenco = /METTONO_NEL_LIVELLO: &\[&str\] = &\[([^\]]*)\]/.exec(fs.readFileSync(PONTE, "utf8"))![1]!;
  expect([...METTONO_NEL_LIVELLO]).toEqual([...elenco.matchAll(/"([^"]+)"/g)].map(([, id]) => `disegno.${id}`));
});
