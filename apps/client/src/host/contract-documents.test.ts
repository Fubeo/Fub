import { describe, expect, it } from "vitest";
import fixture from "../__fixtures__/document-package.json";
import {
  DOCUMENT_WRITE_HEADER,
  DRAFT_HEADER,
  DRAFT_PACKAGE_MAX_BYTES,
  DRAFT_VERSION,
  isDocumentPackageError,
  isDocumentWriteHeader,
  isPackageMeta,
  MISSING_MAX,
  PACKAGE_MAX_BYTES,
  parseDocumentPackageError,
} from "./contract-documents";

describe("host/contract-documents (Piano 7 T3)", () => {
  it("rispecchia esattamente le costanti e la fixture generata da Rust", () => {
    expect(fixture.constants).toEqual({
      package_max_bytes: PACKAGE_MAX_BYTES,
      draft_package_max_bytes: DRAFT_PACKAGE_MAX_BYTES,
      draft_header: DRAFT_HEADER,
      draft_version: DRAFT_VERSION,
      missing_max: MISSING_MAX,
      write_header_name: DOCUMENT_WRITE_HEADER,
    });
    expect(fixture.document_text).toEqual(["source", "grid_journal", "package"]);
    expect(fixture.meta.length).toBe(4);
    for (const sample of fixture.meta) {
      expect(isPackageMeta(sample)).toBe(true);
    }
    for (const header of fixture.write_headers) {
      expect(isDocumentWriteHeader(header)).toBe(true);
    }
    for (const err of fixture.errors) {
      expect(isDocumentPackageError(err)).toBe(true);
      expect(parseDocumentPackageError(err)).toEqual(err);
    }
  });

  it("rifiuta forme malformate, size oltre il tetto, una base che non è una revisione e degrada kind sconosciuto", () => {
    expect(isPackageMeta({ ...fixture.meta[0], size: PACKAGE_MAX_BYTES })).toBe(true);
    expect(isPackageMeta({ ...fixture.meta[0], size: PACKAGE_MAX_BYTES + 1 })).toBe(false);
    expect(isPackageMeta({ ...fixture.meta[0], v: 2 })).toBe(false);
    for (const base of ["", "sha256: 1", "è", "a".repeat(129), 7]) expect(isDocumentWriteHeader({ id: "a.docx", base, create: false })).toBe(false);
    expect(isDocumentWriteHeader({ id: " ", base: "1", create: false })).toBe(false);
    expect(isDocumentPackageError({ kind: "future_error" })).toBe(false);
    expect(parseDocumentPackageError({ kind: "future_error" })).toEqual({ kind: "unreadable_package" });
  });
});
