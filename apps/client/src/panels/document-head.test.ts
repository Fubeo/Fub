// @vitest-environment happy-dom
// Il puntino accanto al nome nella testata, coi pezzi veri: la collezione
// delle sessioni e, accanto, quelle dei documenti a pacchetto (un Word).
import indexHtml from "../../index.html?raw";
import { beforeAll, describe, expect, it } from "vitest";
import { DocumentPackageFailure, type DocumentPackageError } from "../host/contract-documents";
import { documentSessions } from "../state/document-session";
import { PackageSessions, type PackageEngine, type PackageSessionPort } from "../state/document-session-package";
import type * as DocumentHead from "./document-head";

const DOC = "Lettera.docx";
let markSaving: typeof DocumentHead.markSaving;

// La testata importa la shell, che cerca i suoi posti nella pagina.
beforeAll(async () => {
  document.body.innerHTML = /<body[^>]*>([\s\S]*)<\/body>/.exec(indexHtml)![1]!.replace(/<script[\s\S]*?<\/script>/g, "");
  ({ markSaving } = await import("./document-head"));
});

/// Un Word aperto per davvero nella sua sessione; l'host risponde ciò che dice `write`.
function openWord(write: () => Promise<never>, read?: () => Promise<never>) {
  const port = {
    readPackage: read ?? (async () => ({ bytes: new Uint8Array([1]), revision: "1", meta: { format: "docx" } })),
    writePackage: write,
    saveDraft: async () => {},
    readDraftPackage: async () => null,
    discardDraft: async () => {},
    documentClosed: async () => {},
  } as unknown as PackageSessionPort;
  const engine = {
    open: async () => {},
    serialize: async () => ({ bytes: new Uint8Array([2]), elapsedMs: 0 }),
    dispose: () => {},
  } as unknown as PackageEngine;
  const sessions = new PackageSessions({ port, vault: () => null, engine: () => engine });
  documentSessions.attachPackages(sessions);
  return sessions.acquire(DOC);
}

/// Che cosa dice il puntino, coi nomi che legge lo stile.
function dot(): string[] {
  const bar = document.createElement("div");
  markSaving(bar, DOC);
  return ["data-dirty", "data-conflict", "data-fail"].filter((name) => bar.hasAttribute(name));
}

const refuse = (detail: DocumentPackageError) => async (): Promise<never> => {
  throw new DocumentPackageFailure(detail);
};
const full = async (): Promise<never> => {
  throw new Error("disco pieno");
};

describe("il puntino accanto al nome di un documento Word", () => {
  it("sano è spento; con un salvataggio fallito lo dice", async () => {
    const lease = openWord(full);
    await lease.ready;
    expect(dot()).toEqual([]);
    lease.edited("pane:1");
    expect(dot()).toEqual(["data-dirty"]);
    await documentSessions.flush(DOC);
    expect(lease.saveState()).toBe("fallito");
    expect(dot()).toEqual(["data-dirty", "data-fail"]);
    lease.release();
  });

  it("in conflitto lo dice", async () => {
    const lease = openWord(refuse({ kind: "conflict", current: "2" }));
    await lease.ready;
    lease.edited("pane:1");
    await documentSessions.flush(DOC);
    expect(lease.saveState()).toBe("conflitto");
    expect(dot()).toEqual(["data-dirty", "data-conflict"]);
    lease.release();
  });

  it("un file che non si apre non accende niente", async () => {
    const lease = openWord(full, refuse({ kind: "unreadable_package" }));
    await expect(lease.ready).rejects.toThrow();
    expect(lease.error()).not.toBeNull();
    expect(dot()).toEqual([]);
    lease.release();
  });
});
