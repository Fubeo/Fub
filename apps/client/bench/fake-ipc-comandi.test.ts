// @vitest-environment happy-dom
//
// **I comandi del kernel finto non si contendono un tasto, e non si chiamano
// allo stesso modo.**
//
// `src/ui/keybindings.test.ts` guarda gli accordi dei comandi che l'app
// spedisce (la fixture del kernel e `SHELL_KEYS`), ma il banco fotografa i
// comandi del **finto**, che dichiarano accordi loro: `note.create` qui ha
// `Mod-Alt-n`, il vero nessuno. Un comando del finto copiato da un altro con
// l'id cambiato e il resto uguale fa comparire nelle foto l'avviso «"Mod-Alt-n"
// è la scorciatoia di più comandi: Crea una nota, Crea una nota.» (visto nelle
// foto di «Salva il PDF», 2026-11-29): un difetto del banco fotografato come se
// fosse dell'app, che nessun test vedeva. Si guardano tutti gli elenchi del
// finto, accesi insieme, con la stessa domanda che la shell fa all'avvio.
import { beforeAll, describe, expect, it } from "vitest";
import type { CommandSpec } from "../src/host/contract";
import type { CommandEntry } from "../src/ui/commands";
import { conflicts } from "../src/ui/key-conflicts";
import { SHELL_KEYS } from "../src/ui/shell-keys.generated";

let specs: CommandSpec[] = [];

beforeAll(async () => {
  // Gli elenchi facoltativi del finto si accendono dall'indirizzo, letto
  // quando il modulo si carica: tutti accesi, per guardarli insieme.
  window.history.replaceState(null, "", "/index.html?nuovo=tutto&slash=1&formatbar=1");
  const fake = await import("./fake-ipc-impostazioni");
  specs = [...fake.BENCH_COMMANDS, ...fake.NEW_FILE_COMMANDS, ...fake.FORMAT_COMMANDS, ...fake.SLASH_COMMANDS];
});

function entry(id: string, title: string, binding: string | null): CommandEntry {
  return { id, title, description: "", layer: "global", binding, declared: binding, spec: null, run: null };
}

/// Le voci come le vede la shell: i comandi del finto e quelli della shell.
function entries(list: readonly CommandSpec[]): CommandEntry[] {
  return [
    ...list.map((spec) => entry(spec.id, spec.title, spec.keybinding)),
    ...Object.entries(SHELL_KEYS as Record<string, string | null>).map(([id, key]) => entry(id, id, key)),
  ];
}

/// Le scorciatoie date a più comandi, coi loro id.
function contese(list: readonly CommandSpec[]): string[] {
  return conflicts(entries(list)).map((group) => `${group[0]!.binding}: ${group.map((e) => e.id).join(" + ")}`);
}

/// I titoli portati da più comandi diversi (lo stesso id ripetuto, come fra
/// la barra e il «/», è lo stesso comando).
function omonimi(list: readonly CommandSpec[]): string[] {
  const byTitle = new Map<string, Set<string>>();
  for (const spec of list) byTitle.set(spec.title, (byTitle.get(spec.title) ?? new Set()).add(spec.id));
  return [...byTitle].filter(([, ids]) => ids.size > 1).map(([title, ids]) => `${title}: ${[...ids].join(" + ")}`);
}

describe("i comandi del kernel finto", () => {
  it("ci sono, e qualcuno ha una scorciatoia", () => {
    expect(specs.length).toBeGreaterThan(10);
    expect(specs.filter((spec) => spec.keybinding !== null).length).toBeGreaterThan(2);
  });

  it("nessuna scorciatoia di serie è data a due comandi, neanche della shell", () => {
    expect(contese(specs)).toEqual([]);
  });

  it("due comandi diversi non hanno lo stesso nome", () => {
    expect(omonimi(specs)).toEqual([]);
  });

  it("il comando copiato con l'id cambiato si vede", () => {
    // Il caso delle foto: la copia di «Crea una nota» sotto un altro id.
    const create = specs.find((spec) => spec.id === "note.create")!;
    const copia = [...specs, { ...create, id: "pdf.write_document" }];
    expect(contese(copia)).toEqual(["Mod-Alt-n: note.create + pdf.write_document"]);
    expect(omonimi(copia)).toEqual(["Crea una nota: note.create + pdf.write_document"]);
  });
});
