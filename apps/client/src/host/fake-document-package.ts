// Implementazione in memoria di `DocumentPackagePort` e `DocumentAssetPort`
// per test e banco (Piano 7 T3).

import {
  DRAFT_PACKAGE_MAX_BYTES,
  PACKAGE_MAX_BYTES,
  type DocumentAssetPort,
  type DocumentPackageError,
  type DocumentPackagePort,
  type DocumentWriteHeader,
  type PackageFormat,
  type PackageMeta,
  type ReadOnlyReason,
} from "./contract-documents";

export class DocumentPackageFailure extends Error {
  readonly detail: DocumentPackageError;

  constructor(detail: DocumentPackageError) {
    super(`document package error: ${detail.kind}`);
    this.name = "DocumentPackageFailure";
    this.detail = detail;
  }
}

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

function fileKey(id: string, vault?: string): string {
  return vault ? `${vault}::${id}` : id;
}

function fontKey(family: string, bold: boolean, italic: boolean): string {
  return `${family.toLowerCase()}|${bold ? "b" : "n"}|${italic ? "i" : "r"}`;
}

function renditionKey(id: string, part: string, vault?: string): string {
  return `${fileKey(id, vault)}#${part}`;
}

export function fakeDocumentPackageApi(
  state: FakeDocumentPackageState,
): DocumentPackagePort & DocumentAssetPort {
  const maxBytes = state.maxBytes ?? PACKAGE_MAX_BYTES;
  const maxDraftBytes = state.maxDraftBytes ?? DRAFT_PACKAGE_MAX_BYTES;
  const clock = () => (state.now ? state.now() : "2026-12-06T20:00:00Z");

  return {
    async readPackage(id: string, _open: string, vault?: string): Promise<{ meta: PackageMeta; bytes: Uint8Array }> {
      const rec = state.files.get(fileKey(id, vault));
      if (!rec) throw new DocumentPackageFailure({ kind: "unreadable_package" });
      if (rec.bytes.byteLength > maxBytes) {
        throw new DocumentPackageFailure({ kind: "too_large", limit: maxBytes });
      }
      const readonly: ReadOnlyReason | null =
        rec.readonly ?? (rec.format === "rtf" || rec.format === "doc" ? "import" : null);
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
      const lockedReason: ReadOnlyReason | null =
        existing.readonly ?? (existing.format === "rtf" || existing.format === "doc" ? "import" : null);
      if (lockedReason !== null) {
        throw new DocumentPackageFailure({ kind: "locked", reason: lockedReason });
      }
      if (existing.lossyParts && existing.lossyParts.length > 0) {
        throw new DocumentPackageFailure({ kind: "lossy", parts: [...existing.lossyParts] });
      }
      if (String(existing.revision) !== header.base) {
        throw new DocumentPackageFailure({ kind: "conflict", current: String(existing.revision) });
      }
      existing.revision += 1;
      existing.bytes = new Uint8Array(bytes);
      return { revision: String(existing.revision) };
    },

    async saveDraft(id: string, base: string, bytes: Uint8Array, vault?: string): Promise<void> {
      if (!/^\d+$/.test(base)) throw new DocumentPackageFailure({ kind: "unreadable_package" });
      if (bytes.byteLength > maxDraftBytes) {
        throw new DocumentPackageFailure({ kind: "too_large", limit: maxDraftBytes });
      }
      state.drafts.set(fileKey(id, vault), {
        base,
        at: clock(),
        bytes: new Uint8Array(bytes),
      });
    },

    async readDraftPackage(id: string, vault?: string): Promise<{ base: string; at: string; bytes: Uint8Array } | null> {
      const rec = state.drafts.get(fileKey(id, vault));
      if (!rec) return null;
      return { base: rec.base, at: rec.at, bytes: new Uint8Array(rec.bytes) };
    },

    async readFont(family: string, bold: boolean, italic: boolean): Promise<Uint8Array | null> {
      const bytes = state.fonts.get(fontKey(family, bold, italic));
      return bytes ? new Uint8Array(bytes) : null;
    },

    async readRendition(id: string, _open: string, part: string, vault?: string): Promise<Uint8Array | null> {
      const bytes = state.renditions.get(renditionKey(id, part, vault));
      return bytes ? new Uint8Array(bytes) : null;
    },
  };
}
