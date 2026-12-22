// L'host finto e i vault chiusi: un vault chiuso non serve più niente, e chi lo
// nomina riceve lo stesso `not_found` di un file che manca, come dall'host vero
// (`crates/fub-host/src/session/vault_session.rs`).
import type { PluginError } from "./contract";

/// Le porte che nominano un vault, con la sua posizione fra gli argomenti.
const VAULT_AT = {
  readDocument: 1, openDocument: 2, writeDocument: 3, resourceWrite: 3,
  saveDraft: 3, discardDraft: 1, queryIndex: 1, invokeCommand: 3,
} as const;

/// Da qui `api` rifiuta le chiamate che nominano un vault chiuso, finché non lo
/// si riapre; la chiamata resta registrata in `calls`.
export function refuseClosedVaults(
  api: typeof import("./ipc")["api"],
  calls: { gate: string; args: unknown[] }[],
): void {
  const closed = new Set<string>();
  const { openVault, closeVault } = api;
  api.openVault = (path) => openVault(path).then((info) => (closed.delete(path), info));
  api.closeVault = (path) => closeVault(path).then((troubles) => (closed.add(path), troubles));
  const served = api as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
  for (const [name, at] of Object.entries(VAULT_AT)) {
    const serve = served[name]!;
    served[name] = (...args) => {
      const vault = args[at];
      if (typeof vault !== "string" || !closed.has(vault)) return serve(...args);
      calls.push({ gate: name, args });
      return Promise.reject({ kind: "not_found", message: `Nessun vault aperto su ${vault}.` } satisfies PluginError);
    };
  }
}
