import { vi } from "vitest";
import type { PackageMeta } from "../host/contract-documents";
import {
  createFakeDocumentPackageState,
  fakeDocumentPackageApi,
} from "../host/fake-document-package";
import type { DocumentSessionEvent } from "./document-session";
import {
  PackageSessions,
  type PackageEngine,
  type PackageSessionPort,
} from "./document-session-package";

export const DOC = "lettera.docx";
export const enc = (text: string): Uint8Array => new TextEncoder().encode(text);
export const dec = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

/// Il motore finto: il documento è un testo, e serializzarlo dà i suoi byte.
export class FakeEngine implements PackageEngine {
  text = "";
  opened: string[] = [];
  serializeMs = 10;
  disposed = false;
  crashed!: () => void;
  /** Quando c'è, la serializzazione aspetta lui. */
  gate: Promise<void> | null = null;
  /** Quando c'è, la serializzazione dà questi byte (e la sua copia) invece del testo. */
  serialized?: { readonly bytes: Uint8Array; readonly copy?: number };

  async open(bytes: Uint8Array, _meta: PackageMeta): Promise<void> {
    this.text = dec(bytes);
    this.opened.push(this.text);
  }

  async serialize(): Promise<{ bytes: Uint8Array; elapsedMs: number; copy?: number }> {
    if (this.gate) await this.gate;
    if (this.serialized) return { ...this.serialized, elapsedMs: this.serializeMs };
    return { bytes: enc(this.text), elapsedMs: this.serializeMs };
  }

  dispose(): void {
    this.disposed = true;
  }
}

export function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  return { promise, resolve };
}

export function rig(text = "disco", revision = 1) {
  const state = createFakeDocumentPackageState();
  state.files.set(DOC, {
    format: "docx",
    bytes: enc(text),
    revision,
    readonly: null,
    missing: [],
    lang: null,
    body_only: false,
  });
  const fake = fakeDocumentPackageApi(state);
  const port = {
    readPackage: vi.fn(fake.readPackage),
    writePackage: vi.fn(fake.writePackage),
    saveDraft: vi.fn(fake.saveDraft),
    readDraftPackage: vi.fn(fake.readDraftPackage),
    discardDraft: vi.fn(async (id: string, vault?: string | null) => {
      state.drafts.delete(vault ? `${vault}::${id}` : id);
    }),
    documentClosed: vi.fn(async () => {}),
  };
  const engines: FakeEngine[] = [];
  const sessions = new PackageSessions<FakeEngine>({
    port,
    vault: () => null,
    openKey: () => "chiave-1",
    engine: ({ crashed }) => {
      const engine = new FakeEngine();
      engine.crashed = crashed;
      engines.push(engine);
      return engine;
    },
  });
  const events: DocumentSessionEvent[] = [];
  sessions.connect((event) => events.push(event));
  const checked: PackageSessionPort = port;
  void checked;
  return { state, port, engines, sessions, events };
}

export type Rig = ReturnType<typeof rig>;
