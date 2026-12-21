// Contratto TypeScript del pacchetto dei documenti (`.docx`, `.odt`, `.rtf`, `.doc`)
// scambiato tra l'host e il worker del motore documenti (Piano 7, T3).
// Rispecchia `crates/fub-host/src/document_package.rs`.

export const PACKAGE_MAX_BYTES = 256 * 1024 * 1024;
export const DRAFT_PACKAGE_MAX_BYTES = 64 * 1024 * 1024;
export const DRAFT_HEADER = "fub-docx-pacchetto";
export const DRAFT_VERSION = 1;
export const MISSING_MAX = 64;
export const DOCUMENT_WRITE_HEADER = "x-fub-document-write";

export type PackageFormat = "docx" | "odt" | "rtf" | "doc";
export type ReadOnlyReason = "import" | "protected" | "lossy";

export interface PackageMeta {
  readonly v: 1;
  readonly format: PackageFormat;
  readonly readonly: ReadOnlyReason | null;
  readonly missing: readonly string[];
  readonly lang: string | null;
  readonly body_only: boolean;
  readonly size: number;
}

export interface DocumentWriteHeader {
  readonly id: string;
  readonly base: string;
  readonly vault?: string;
  readonly open?: string;
  readonly create: boolean;
}

export type DocumentPackageError =
  | { readonly kind: "conflict"; readonly current: string }
  | { readonly kind: "locked"; readonly reason: ReadOnlyReason }
  | { readonly kind: "too_large"; readonly limit: number }
  | { readonly kind: "unreadable_package" }
  | { readonly kind: "lossy"; readonly parts: readonly string[] }
  | { readonly kind: "exists" };

/// Un errore del contratto del pacchetto, come eccezione: le porte lo
/// lanciano, e chi le chiama legge `detail`. Gli errori dell'host (un vault
/// chiuso, un file sparito) restano i `PluginError` di sempre.
export class DocumentPackageFailure extends Error {
  readonly detail: DocumentPackageError;

  constructor(detail: DocumentPackageError) {
    super(`document package error: ${detail.kind}`);
    this.name = "DocumentPackageFailure";
    this.detail = detail;
  }
}

/// Il pacchetto letto: i metadati, i byte, e la revisione del file da cui
/// vengono, la `base` della scrittura che seguirà.
export interface ReadPackage {
  readonly meta: PackageMeta;
  readonly bytes: Uint8Array;
  readonly revision: string;
}

export interface DocumentPackagePort {
  readPackage(id: string, open: string, vault?: string): Promise<ReadPackage>;
  writePackage(header: DocumentWriteHeader, bytes: Uint8Array): Promise<{ revision: string }>;
  saveDraft(id: string, base: string, bytes: Uint8Array, vault?: string): Promise<void>;
  readDraftPackage(id: string, vault?: string): Promise<{ base: string; at: string; bytes: Uint8Array } | null>;
}

export interface DocumentAssetPort {
  readFont(family: string, bold: boolean, italic: boolean): Promise<Uint8Array | null>;
  /** Il PNG di un'immagine TIFF, EMF o WMF del documento (i suoi byte), o `null`. */
  readRendition(image: Uint8Array): Promise<Uint8Array | null>;
}

const FORMATS: ReadonlySet<string> = new Set(["docx", "odt", "rtf", "doc"]);
const READONLY_REASONS: ReadonlySet<string> = new Set(["import", "protected", "lossy"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

export function isReadOnlyReason(value: unknown): value is ReadOnlyReason {
  return typeof value === "string" && READONLY_REASONS.has(value);
}

export function isPackageMeta(value: unknown): value is PackageMeta {
  if (!isRecord(value)) return false;
  if (value.v !== 1) return false;
  if (typeof value.format !== "string" || !FORMATS.has(value.format)) return false;
  if (value.readonly !== null && !isReadOnlyReason(value.readonly)) return false;
  if (!isStringArray(value.missing)) return false;
  if (value.lang !== null && typeof value.lang !== "string") return false;
  if (typeof value.body_only !== "boolean") return false;
  if (typeof value.size !== "number" || !Number.isInteger(value.size) || value.size < 0 || value.size > PACKAGE_MAX_BYTES) return false;
  return true;
}

/// Una revisione dell'host, da rimandare com'è: opaca, corta e di soli
/// caratteri ASCII visibili (`is_wire_revision` nell'host). La forma vera è
/// `sha256:…`, ma non è contratto.
export function isWireRevision(value: unknown): value is string {
  return typeof value === "string" && /^[\x21-\x7e]{1,128}$/.test(value);
}

export function isDocumentWriteHeader(value: unknown): value is DocumentWriteHeader {
  if (!isRecord(value)) return false;
  if (typeof value.id !== "string" || value.id.trim().length === 0) return false;
  if (!isWireRevision(value.base)) return false;
  if (value.vault !== undefined && typeof value.vault !== "string") return false;
  if (value.open !== undefined && typeof value.open !== "string") return false;
  if (typeof value.create !== "boolean") return false;
  return true;
}

export function isDocumentPackageError(value: unknown): value is DocumentPackageError {
  if (!isRecord(value) || typeof value.kind !== "string") return false;
  switch (value.kind) {
    case "conflict":
      return typeof value.current === "string";
    case "locked":
      return isReadOnlyReason(value.reason);
    case "too_large":
      return typeof value.limit === "number" && Number.isInteger(value.limit) && value.limit >= 0;
    case "unreadable_package":
    case "exists":
      return true;
    case "lossy":
      return isStringArray(value.parts);
    default:
      return false;
  }
}

/// Legge un errore del contratto: un `kind` sconosciuto degrada in modo sicuro
/// a `unreadable_package`.
export function parseDocumentPackageError(value: unknown): DocumentPackageError {
  return isDocumentPackageError(value) ? value : { kind: "unreadable_package" };
}
