// Lo specchio della forma di un parametro (`ParamShape`), accanto a
// `mirror.test.ts` che ha già il suo tetto di righe: stesso campione, scritto
// da `crates/fub-features/tests/ts_mirror.rs`.
import { describe, expect, it } from "vitest";
import type { CommandSpec, ParamShape } from "./contract";
import samples from "../__fixtures__/mirror-samples.json";

const commands = (samples as unknown as Record<string, unknown[]>).CommandSpec as CommandSpec[];

/// Ogni forma ha i campi che la palette legge. Una forma nuova in Rust che qui
/// manca è rossa: la shell la disegnerebbe come testo senza saperlo.
function touchParamShape(s: ParamShape): void {
  switch (s.kind) {
    case "note_in_folder":
      expect(typeof s.component).toBe("string");
      expect(typeof s.setting).toBe("string");
      return;
    case "properties":
      return;
    default: {
      const never: never = s;
      throw new Error(`forma non gestita nel mirror TS: ${JSON.stringify(never)}`);
    }
  }
}

describe("mirror TS↔Rust: la forma di un parametro", () => {
  it("ogni forma che Rust scrive ha un ramo di qua, e senza forma il campo manca", () => {
    for (const spec of commands) {
      for (const param of spec.params) if (param.shape !== undefined) touchParamShape(param.shape);
    }
    const rich = commands.find((spec) => spec.params.length > 1);
    expect(rich, "manca il campione con un parametro per specie").toBeTruthy();
    expect(rich!.params.map((p) => p.shape?.kind).filter(Boolean)).toEqual(["properties", "note_in_folder"]);
    expect("shape" in rich!.params[0]!).toBe(false);
  });
});
