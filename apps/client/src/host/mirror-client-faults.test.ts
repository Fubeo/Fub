// Il guasto della pagina sul filo (`fub_host::client_faults`): ciò che la shell
// manda con `log_client_fault` e ciò che riceve sono le forme che serde
// scrive. Fuori da `mirror.test.ts`, che è al suo tetto di righe; la fixture è
// la stessa, generata da `crates/fub-app/tests/ts_mirror_app/support.rs`.
import { describe, expect, it } from "vitest";
import appSamples from "../__fixtures__/mirror-samples-app.json";
import type { ClientFault, ClientFaultKind, ClientFaultOutcome } from "./ipc";

const appFixture = appSamples as unknown as Record<string, unknown[]>;

function assertNever(x: never): never {
  throw new Error(`variante non coperta: ${JSON.stringify(x)}`);
}

/// I campi di `ClientFault`: un campo in più o in meno da una delle due parti
/// non compila qui, o non torna con la fixture.
const FAULT_KEYS: Record<keyof ClientFault, true> = { kind: true, message: true, source: true, stack: true };

function touchKind(kind: ClientFaultKind): void {
  switch (kind) {
    case "error": case "rejection": return;
    default: return assertNever(kind);
  }
}

function touchOutcome(outcome: ClientFaultOutcome): void {
  switch (outcome) {
    case "written": case "repeated": case "over_limit": case "off": return;
    default: return assertNever(outcome);
  }
}

describe("mirror TS↔Rust: i guasti della pagina", () => {
  it("ClientFault ha i campi che serde scrive, e un tipo giusto per ciascuno", () => {
    const faults = appFixture.ClientFault as ClientFault[];
    expect(faults.map((fault) => fault.kind).sort()).toEqual(["error", "rejection"]);
    for (const fault of faults) {
      expect(Object.keys(fault).sort()).toEqual(Object.keys(FAULT_KEYS).sort());
      touchKind(fault.kind);
      expect(fault.message).toBeTypeOf("string");
      for (const optional of [fault.source, fault.stack]) {
        expect(optional === null || typeof optional === "string").toBe(true);
      }
    }
    // Il campione senza sorgente né pila li porta come `null`, la forma che la
    // shell manda quando non li ha.
    expect(faults.some((fault) => fault.source === null && fault.stack === null)).toBe(true);
  });

  it("ogni esito della consegna è una variante che la shell conosce", () => {
    const outcomes = appFixture.ClientFaultOutcome as ClientFaultOutcome[];
    for (const outcome of outcomes) touchOutcome(outcome);
    expect([...outcomes].sort()).toEqual(["off", "over_limit", "repeated", "written"]);
  });
});
