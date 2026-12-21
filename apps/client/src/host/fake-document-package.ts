// Implementazione in memoria di `DocumentPackagePort` e `DocumentAssetPort`
// per test e banco (Piano 7 T3).

import {
  DRAFT_PACKAGE_MAX_BYTES,
  DocumentPackageFailure,
  PACKAGE_MAX_BYTES,
  type DocumentAssetPort,
  type DocumentPackagePort,
  type DocumentWriteHeader,
  type PackageFormat,
  type ReadOnlyReason,
  type ReadPackage,
} from "./contract-documents";
import { packageFormatOf } from "../editors/documenti/package-format";

export { DocumentPackageFailure };

export interface FakePackageRecord {
  format: PackageFormat;
  bytes: Uint8Array;
  revision: number;
  readonly: ReadOnlyReason | null;
  missing: string[];
  lang: string | null;
  body_only: boolean;
  lossyParts?: readonly string[];
}

export interface FakeDraftRecord {
  readonly base: string;
  readonly at: string;
  readonly bytes: Uint8Array;
}

export interface FakeDocumentPackageState {
  readonly files: Map<string, FakePackageRecord>;
  readonly drafts: Map<string, FakeDraftRecord>;
  readonly fonts: Map<string, Uint8Array>;
  readonly renditions: Map<string, Uint8Array>;
  readonly maxBytes?: number;
  readonly maxDraftBytes?: number;
  now?: () => string;
}

export function createFakeDocumentPackageState(
  initial?: Partial<FakeDocumentPackageState>,
): FakeDocumentPackageState {
  return {
    files: initial?.files ?? new Map(),
    drafts: initial?.drafts ?? new Map(),
    fonts: initial?.fonts ?? new Map(),
    renditions: initial?.renditions ?? new Map(),
    maxBytes: initial?.maxBytes,
    maxDraftBytes: initial?.maxDraftBytes,
    now: initial?.now,
  };
}

/// La sola lettura di un file: la sua, o `import` per i formati che il
/// pacchetto non riscrive (`.odt`, `.rtf`, `.doc`), come l'host.
function readOnlyOf(rec: FakePackageRecord): ReadOnlyReason | null {
  return rec.readonly ?? (rec.format === "docx" ? null : "import");
}

/// I pacchetti dei documenti di un vault finto: ogni file con l'estensione di
/// un documento, coi byte del suo testo, che il worker finto del motore legge
/// come il testo del documento.
export function packagesOf(files: Readonly<Record<string, string>> = {}): FakeDocumentPackageState {
  const state = createFakeDocumentPackageState();
  for (const [id, text] of Object.entries(files)) {
    const extension = packageFormatOf(id);
    if (extension === null) continue;
    const format = (extension === "dot" ? "doc" : extension) as PackageFormat;
    state.files.set(id, { format, bytes: new TextEncoder().encode(text), revision: 1, readonly: null, missing: [], lang: null, body_only: false });
  }
  return state;
}

/// Un file rinominato o tolto da fuori (`to` nullo): il pacchetto lo segue.
export function movePackage(state: FakeDocumentPackageState, from: string, to: string | null): void {
  const rec = state.files.get(from);
  if (!rec) return;
  state.files.delete(from);
  if (to !== null) state.files.set(to, rec);
}

/// Un'altra app riscrive il file: il pacchetto ha i byte nuovi e un'altra revisione.
export function rewritePackage(state: FakeDocumentPackageState, id: string, text: string): void {
  const rec = state.files.get(id);
  if (rec) state.files.set(id, { ...rec, bytes: new TextEncoder().encode(text), revision: rec.revision + 1 });
}

/// Le porte del pacchetto dietro i cancelli dell'host finto: ogni chiamata resta
/// nel registro, e un guasto o un freno agiscono prima dell'effetto. Il vault
/// aperto (`root`) nominato è quello senza nome.
export function gatedPackageApi(
  state: FakeDocumentPackageState,
  root: () => string | null,
  operation: <T>(name: string, args: unknown[], effect: () => T) => Promise<T>,
): ReturnType<typeof fakeDocumentPackageApi> {
  const api = fakeDocumentPackageApi(state);
  const named = (vault?: string) => (vault === root() ? undefined : vault);
  return {
    ...api,
    readPackage: async (id, open, vault) => await operation("readPackage", [id, open, vault], () => api.readPackage(id, open, named(vault))),
    writePackage: async (header, bytes) => await operation("writePackage", [header, bytes], () => api.writePackage({ ...header, vault: named(header.vault) }, bytes)),
  };
}

function fileKey(id: string, vault?: string): string {
  return vault ? `${vault}::${id}` : id;
}

function fontKey(family: string, bold: boolean, italic: boolean): string {
  return `${family.toLowerCase()}|${bold ? "b" : "n"}|${italic ? "i" : "r"}`;
}

/// La chiave di una resa: i byte dell'immagine in esadecimale. L'host
/// ricorda le rese per impronta del contenuto, e il finto le cerca per
/// contenuto come lui.
export function fakeRenditionKey(image: Uint8Array): string {
  return Array.from(image, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function fakeDocumentPackageApi(
  state: FakeDocumentPackageState,
): DocumentPackagePort & DocumentAssetPort & {
  saveDocumentDraft: DocumentPackagePort["saveDraft"];
} {
  const maxBytes = state.maxBytes ?? PACKAGE_MAX_BYTES;
  const maxDraftBytes = state.maxDraftBytes ?? DRAFT_PACKAGE_MAX_BYTES;
  // `at` come lo dà l'host: i millisecondi Unix della bozza, in cifre.
  const clock = () => (state.now ? state.now() : String(Date.UTC(2026, 11, 6, 20)));

  const saveDraftPackage = async (id: string, base: string, bytes: Uint8Array, vault?: string): Promise<void> => {
    if (!/^\d+$/.test(base)) throw new DocumentPackageFailure({ kind: "unreadable_package" });
    if (bytes.byteLength > maxDraftBytes) {
      throw new DocumentPackageFailure({ kind: "too_large", limit: maxDraftBytes });
    }
    state.drafts.set(fileKey(id, vault), {
      base,
      at: clock(),
      bytes: new Uint8Array(bytes),
    });
  };

  return {
    async readPackage(id: string, _open: string, vault?: string): Promise<ReadPackage> {
      const rec = state.files.get(fileKey(id, vault));
      if (!rec) throw new DocumentPackageFailure({ kind: "unreadable_package" });
      if (rec.bytes.byteLength > maxBytes) {
        throw new DocumentPackageFailure({ kind: "too_large", limit: maxBytes });
      }
      const readonly = readOnlyOf(rec);
      const lang = rec.lang && rec.lang.trim().length > 0 ? rec.lang : null;
      return {
        meta: {
          v: 1,
          format: rec.format,
          readonly,
          missing: [...rec.missing],
          lang,
          body_only: rec.body_only,
          size: rec.bytes.byteLength,
        },
        bytes: new Uint8Array(rec.bytes),
        revision: String(rec.revision),
      };
    },

    async writePackage(header: DocumentWriteHeader, bytes: Uint8Array): Promise<{ revision: string }> {
      if (!header.id.trim() || !/^\d+$/.test(header.base)) {
        throw new DocumentPackageFailure({ kind: "unreadable_package" });
      }
      if (bytes.byteLength > maxBytes) {
        throw new DocumentPackageFailure({ kind: "too_large", limit: maxBytes });
      }
      const key = fileKey(header.id, header.vault);
      const existing = state.files.get(key);
      if (header.create) {
        if (existing) throw new DocumentPackageFailure({ kind: "exists" });
        state.files.set(key, {
          format: "docx",
          bytes: new Uint8Array(bytes),
          revision: 1,
          readonly: null,
          missing: [],
          lang: null,
          body_only: false,
        });
        return { revision: "1" };
      }
      if (!existing) throw new DocumentPackageFailure({ kind: "unreadable_package" });
      // L'ordine dell'host: prima la base, poi ciò che il file permette.
      if (String(existing.revision) !== header.base) {
        throw new DocumentPackageFailure({ kind: "conflict", current: String(existing.revision) });
      }
      const lockedReason = readOnlyOf(existing);
      if (lockedReason !== null) {
        throw new DocumentPackageFailure({ kind: "locked", reason: lockedReason });
      }
      if (existing.lossyParts && existing.lossyParts.length > 0) {
        throw new DocumentPackageFailure({ kind: "lossy", parts: [...existing.lossyParts] });
      }
      existing.revision += 1;
      existing.bytes = new Uint8Array(bytes);
      return { revision: String(existing.revision) };
    },

    saveDraft: saveDraftPackage,
    // Sull'api la scrittura della bozza del pacchetto ha il suo nome:
    // `saveDraft` è quella di testo di ogni documento (`host/ipc.ts`), che il
    // finto dell'host mette sopra questa.
    saveDocumentDraft: saveDraftPackage,

    async readDraftPackage(id: string, vault?: string): Promise<{ base: string; at: string; bytes: Uint8Array } | null> {
      const rec = state.drafts.get(fileKey(id, vault));
      if (!rec) return null;
      return { base: rec.base, at: rec.at, bytes: new Uint8Array(rec.bytes) };
    },

    async readFont(family: string, bold: boolean, italic: boolean): Promise<Uint8Array | null> {
      const bytes = state.fonts.get(fontKey(family, bold, italic));
      return bytes ? new Uint8Array(bytes) : null;
    },

    async readRendition(image: Uint8Array): Promise<Uint8Array | null> {
      const bytes = state.renditions.get(fakeRenditionKey(image));
      return bytes ? new Uint8Array(bytes) : null;
    },
  };
}
