import { describe, expect, it } from "vitest";
import {
  createFakeDocumentPackageState,
  DocumentPackageFailure,
  fakeDocumentPackageApi,
  fakeRenditionKey,
} from "./fake-document-package";

async function expectErrorKind(promise: Promise<unknown>, kind: string) {
  try {
    await promise;
    expect.unreachable(`atteso errore ${kind}`);
  } catch (err) {
    expect(err).toBeInstanceOf(DocumentPackageFailure);
    expect((err as DocumentPackageFailure).detail.kind).toBe(kind);
    return (err as DocumentPackageFailure).detail;
  }
}

describe("host/fake-document-package (Piano 7 T3)", () => {
  it("legge, scrive, crea, gestisce conflitti, exists, locked, lossy, too_large, bozze e asset", async () => {
    const state = createFakeDocumentPackageState({ maxBytes: 64, maxDraftBytes: 32 });
    state.files.set("a.docx", {
      format: "docx",
      bytes: new Uint8Array([1, 2, 3]),
      revision: 5,
      readonly: null,
      missing: [],
      lang: "it-IT",
      body_only: false,
    });
    state.files.set("old.rtf", {
      format: "rtf",
      bytes: new Uint8Array([4, 5]),
      revision: 1,
      readonly: null,
      missing: [],
      lang: null,
      body_only: false,
    });
    state.files.set("lossy.docx", {
      format: "docx",
      bytes: new Uint8Array([6]),
      revision: 2,
      readonly: null,
      missing: [],
      lang: null,
      body_only: false,
      lossyParts: ["SmartArt"],
    });
    state.fonts.set("inter|b|r", new Uint8Array([9, 8, 7]));
    state.renditions.set(fakeRenditionKey(new Uint8Array([1, 0, 0, 0, 0xab])), new Uint8Array([10, 20]));

    const api = fakeDocumentPackageApi(state);

    // Read + write OK + conflict on stale base
    const read = await api.readPackage("a.docx", "open-1");
    expect(read.meta.format).toBe("docx");
    expect(read.meta.size).toBe(3);
    expect(read.revision).toBe("5");
    const written = await api.writePackage({ id: "a.docx", base: "5", create: false }, new Uint8Array([1, 2, 3, 4]));
    expect(written.revision).toBe("6");
    const conflict = await expectErrorKind(
      api.writePackage({ id: "a.docx", base: "5", create: false }, new Uint8Array([1])),
      "conflict",
    );
    expect(conflict).toEqual({ kind: "conflict", current: "6" });

    // Create + exists
    const created = await api.writePackage({ id: "new.docx", base: "0", create: true }, new Uint8Array([7]));
    expect(created.revision).toBe("1");
    await expectErrorKind(
      api.writePackage({ id: "new.docx", base: "0", create: true }, new Uint8Array([7])),
      "exists",
    );

    // Locked (rtf) + lossy + too_large + unreadable
    const locked = await expectErrorKind(
      api.writePackage({ id: "old.rtf", base: "1", create: false }, new Uint8Array([1])),
      "locked",
    );
    expect(locked).toEqual({ kind: "locked", reason: "import" });
    // Come l'host: una base vecchia è un conflitto prima della sola lettura.
    await expectErrorKind(
      api.writePackage({ id: "old.rtf", base: "0", create: false }, new Uint8Array([1])),
      "conflict",
    );
    await expectErrorKind(
      api.writePackage({ id: "lossy.docx", base: "2", create: false }, new Uint8Array([1])),
      "lossy",
    );
    await expectErrorKind(
      api.writePackage({ id: "a.docx", base: "6", create: false }, new Uint8Array(65)),
      "too_large",
    );
    await expectErrorKind(api.readPackage("missing.docx", "open-1"), "unreadable_package");

    // Draft: null when missing, round-trip when saved, too_large over limit
    expect(await api.readDraftPackage("a.docx")).toBeNull();
    await api.saveDraft("a.docx", "6", new Uint8Array([11, 12]));
    const draft = await api.readDraftPackage("a.docx");
    expect(draft?.base).toBe("6");
    expect(draft?.at).toMatch(/^\d+$/);
    expect(Array.from(draft?.bytes ?? [])).toEqual([11, 12]);
    await expectErrorKind(api.saveDraft("a.docx", "6", new Uint8Array(33)), "too_large");
    // Lo stesso con il nome che ha sull'api, anche sotto la bozza di testo.
    const merged = { ...api, saveDraft: () => Promise.reject(new Error("la bozza di testo")) };
    await merged.saveDocumentDraft("a.docx", "7", new Uint8Array([13]));
    expect((await api.readDraftPackage("a.docx"))?.base).toBe("7");

    // Assets: font & rendition
    expect(Array.from((await api.readFont("Inter", true, false)) ?? [])).toEqual([9, 8, 7]);
    expect(await api.readFont("Missing", false, false)).toBeNull();
    expect(Array.from((await api.readRendition(new Uint8Array([1, 0, 0, 0, 0xab]))) ?? [])).toEqual([10, 20]);
    expect(await api.readRendition(new Uint8Array([1, 0, 0, 0]))).toBeNull();
  });
});
