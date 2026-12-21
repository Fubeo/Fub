import { describe, expect, it } from "vitest";

import type { TauriInvoke } from "../editors/media/transport";
import { DOCUMENT_WRITE_HEADER, DocumentPackageFailure, type PackageMeta } from "./contract-documents";
import {
  draftFrame,
  readDocumentDraftPackage,
  readDocumentFont,
  readDocumentPackage,
  readDocumentRendition,
  saveDocumentDraft,
  writeDocumentPackage,
} from "./document-package-transport";

const META: PackageMeta = {
  v: 1,
  format: "docx",
  readonly: null,
  missing: [],
  lang: "it-IT",
  body_only: false,
  size: 3,
};

interface Call {
  readonly cmd: string;
  readonly args: unknown;
  readonly headers?: Record<string, string>;
}

/// Una `invoke` che risponde, comando per comando, con le risposte date in
/// fila: un valore si risolve, un `{ reject }` si rifiuta.
function scripted(answers: Record<string, unknown[]>): { invoke: TauriInvoke; calls: Call[] } {
  const calls: Call[] = [];
  const invoke = (<T,>(cmd: string, args?: unknown, options?: { headers?: Record<string, string> }) => {
    calls.push({ cmd, args, headers: options?.headers });
    const answer = answers[cmd]?.shift();
    if (answer === undefined) return Promise.reject(new Error(`nessuna risposta per ${cmd}`));
    if (typeof answer === "object" && answer !== null && "reject" in answer) {
      return Promise.reject((answer as { reject: unknown }).reject);
    }
    return Promise.resolve(answer as T);
  }) as TauriInvoke;
  return { invoke, calls };
}

/// Una revisione come le dà l'host (`Revision::of_bytes`), non un numero di comodo.
const REVISION = `sha256:${"0123456789abcdef".repeat(4)}`;

function source(revision: string, extra: Record<string, unknown> = {}) {
  return {
    text: "",
    revision,
    format_id: "docx",
    source_kind: "binary",
    text_kind: "package",
    package: META,
    ...extra,
  };
}

async function failure(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("la promessa doveva fallire");
}

describe("readDocumentPackage", () => {
  it("legge i metadati con prefer, poi i byte della stessa revisione", async () => {
    const { invoke, calls } = scripted({
      read_document: [source(REVISION)],
      read_document_package: [new Uint8Array([1, 2, 3]).buffer],
    });
    const read = await readDocumentPackage(invoke, "Lettera.docx", "sessione-1", "v");
    expect(read.meta).toEqual(META);
    expect(read.revision).toBe(REVISION);
    expect(Array.from(read.bytes)).toEqual([1, 2, 3]);
    expect(calls.map((call) => [call.cmd, call.args])).toEqual([
      ["read_document", { id: "Lettera.docx", open: "sessione-1", prefer: "package", vault: "v" }],
      ["read_document_package", { id: "Lettera.docx", base: REVISION, vault: "v" }],
    ]);
  });

  it("rilegge quando il file cambia fra i metadati e i byte", async () => {
    const { invoke, calls } = scripted({
      read_document: [source("7"), source("8")],
      read_document_package: [{ reject: { kind: "conflict", current: "8" } }, new Uint8Array([4]).buffer],
    });
    const read = await readDocumentPackage(invoke, "Lettera.docx", "sessione-1");
    expect(read.revision).toBe("8");
    expect(calls.filter((call) => call.cmd === "read_document")).toHaveLength(2);
    expect(calls[0]?.args).not.toHaveProperty("vault");
  });

  it("un file che cambia di continuo è un conflitto del contratto", async () => {
    const conflict = { reject: { kind: "conflict", current: "9" } };
    const { invoke } = scripted({
      read_document: [source("7"), source("8"), source("9")],
      read_document_package: [conflict, conflict, conflict],
    });
    const error = await failure(readDocumentPackage(invoke, "Lettera.docx", "sessione-1"));
    expect(error).toBeInstanceOf(DocumentPackageFailure);
    expect((error as DocumentPackageFailure).detail).toEqual({ kind: "conflict", current: "9" });
  });

  it("un documento che non è di videoscrittura non ha pacchetto", async () => {
    const { invoke, calls } = scripted({
      read_document: [source("3", { text: "# Nota\n", text_kind: "source", package: undefined })],
    });
    const error = await failure(readDocumentPackage(invoke, "Nota.md", "sessione-1"));
    expect((error as DocumentPackageFailure).detail).toEqual({ kind: "unreadable_package" });
    expect(calls).toHaveLength(1);
  });

  it("un errore dell'host resta il PluginError che è", async () => {
    const gone = { kind: "not_found", message: "Lettera.docx" };
    const { invoke } = scripted({ read_document: [{ reject: gone }] });
    expect(await failure(readDocumentPackage(invoke, "Lettera.docx", "sessione-1"))).toBe(gone);
  });
});

describe("writeDocumentPackage", () => {
  it("manda i byte come corpo e i parametri nell'intestazione", async () => {
    const { invoke, calls } = scripted({ write_document_package: ["12"] });
    const bytes = new Uint8Array([80, 75]);
    const header = { id: "Cartella/Lettera è.docx", base: REVISION, open: "sessione-1", create: false };
    expect(await writeDocumentPackage(invoke, header, bytes)).toEqual({ revision: "12" });
    const call = calls[0]!;
    expect(call.cmd).toBe("write_document_package");
    expect(call.args).toBe(bytes);
    const raw = call.headers?.[DOCUMENT_WRITE_HEADER];
    expect(raw).toBeDefined();
    expect(JSON.parse(decodeURIComponent(raw!))).toEqual(header);
    expect(raw).not.toMatch(/[^A-Za-z0-9\-_.!~*'()%]/);
  });

  it("gli errori del contratto diventano DocumentPackageFailure, gli altri no", async () => {
    const locked = { kind: "locked", reason: "import" };
    const busy = { kind: "conflict", message: "il vault si sta chiudendo" };
    const { invoke } = scripted({ write_document_package: [{ reject: locked }, { reject: busy }] });
    const header = { id: "Appunto.rtf", base: "1", create: false };
    const first = await failure(writeDocumentPackage(invoke, header, new Uint8Array([1])));
    expect((first as DocumentPackageFailure).detail).toEqual(locked);
    expect(await failure(writeDocumentPackage(invoke, header, new Uint8Array([1])))).toBe(busy);
  });

  it("un'intestazione malformata non parte", async () => {
    const { invoke, calls } = scripted({});
    const error = await failure(writeDocumentPackage(invoke, { id: "a.docx", base: "", create: false }, new Uint8Array()));
    expect((error as DocumentPackageFailure).detail).toEqual({ kind: "unreadable_package" });
    expect(calls).toHaveLength(0);
  });
});

describe("readDocumentFont", () => {
  it("dà i byte del carattere, e null quando l'host risponde vuoto", async () => {
    const { invoke, calls } = scripted({
      read_document_font: [new Uint8Array([1, 2, 3]).buffer, new ArrayBuffer(0)],
    });
    expect(Array.from((await readDocumentFont(invoke, "Calibri", true, false)) ?? [])).toEqual([1, 2, 3]);
    expect(await readDocumentFont(invoke, "Cambria", false, true)).toBeNull();
    expect(calls.map((call) => call.args)).toEqual([
      { family: "Calibri", bold: true, italic: false },
      { family: "Cambria", bold: false, italic: true },
    ]);
  });

  it("un nome rifiutato dall'host resta il suo errore", async () => {
    const refused = { kind: "bad_args", message: "nome" };
    const { invoke } = scripted({ read_document_font: [{ reject: refused }] });
    await expect(readDocumentFont(invoke, "", false, false)).rejects.toBe(refused);
  });
});

describe("readDocumentRendition", () => {
  it("manda i byte dell'immagine e dà il PNG, null quando l'host risponde vuoto", async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const { invoke, calls } = scripted({
      read_document_rendition: [png.buffer, new ArrayBuffer(0)],
    });
    const emf = new Uint8Array([1, 0, 0, 0]);
    expect(Array.from((await readDocumentRendition(invoke, emf)) ?? [])).toEqual(Array.from(png));
    expect(await readDocumentRendition(invoke, new Uint8Array([7]))).toBeNull();
    expect(calls.map((call) => call.args)).toEqual([emf, new Uint8Array([7])]);
  });

  it("un'immagine rifiutata dall'host resta il suo errore", async () => {
    const refused = { kind: "bad_args", message: "troppo grande" };
    const { invoke } = scripted({ read_document_rendition: [{ reject: refused }] });
    await expect(readDocumentRendition(invoke, new Uint8Array(1))).rejects.toBe(refused);
  });
});

/// Il corpo di `read_document_draft_package`: la riga JSON, l'a capo, i byte.
function frame(head: string, bytes: number[]): ArrayBuffer {
  const text = new TextEncoder().encode(`${head}\n`);
  const out = new Uint8Array(text.byteLength + bytes.length);
  out.set(text);
  out.set(bytes, text.byteLength);
  return out.buffer;
}

describe("le bozze del pacchetto", () => {
  it("la scrittura manda i byte come corpo e i parametri nell'intestazione", async () => {
    const { invoke, calls } = scripted({ save_document_draft: [null] });
    const bytes = new Uint8Array([80, 75, 3, 4]);
    await saveDocumentDraft(invoke, "Lettera.docx", "7", bytes, "/vault");
    const call = calls[0]!;
    expect(call.cmd).toBe("save_document_draft");
    expect(call.args).toBe(bytes);
    expect(JSON.parse(decodeURIComponent(call.headers![DOCUMENT_WRITE_HEADER]!))).toEqual({
      id: "Lettera.docx",
      base: "7",
      create: false,
      vault: "/vault",
    });
  });

  it("una base che non è una revisione non parte, e too_large resta del contratto", async () => {
    const tooLarge = { kind: "too_large", limit: 67108864 };
    const { invoke, calls } = scripted({ save_document_draft: [{ reject: tooLarge }] });
    const error = await failure(saveDocumentDraft(invoke, "a.docx", "sette", new Uint8Array()));
    expect((error as DocumentPackageFailure).detail).toEqual({ kind: "unreadable_package" });
    expect(calls).toHaveLength(0);
    const second = await failure(saveDocumentDraft(invoke, "a.docx", "7", new Uint8Array([1])));
    expect((second as DocumentPackageFailure).detail).toEqual(tooLarge);
  });

  it("la lettura divide la riga dei metadati dai byte, anche con un a capo nei byte", async () => {
    const { invoke, calls } = scripted({
      read_document_draft_package: [frame(`{"base":"${REVISION}","at":"1765800000123"}`, [80, 75, 10, 0]), new ArrayBuffer(0)],
    });
    const draft = await readDocumentDraftPackage(invoke, "Lettera.docx");
    expect(calls[0]).toMatchObject({ cmd: "read_document_draft_package", args: { id: "Lettera.docx" } });
    expect(draft).toEqual({ base: REVISION, at: "1765800000123", bytes: new Uint8Array([80, 75, 10, 0]) });
    expect(await readDocumentDraftPackage(invoke, "Lettera.docx")).toBeNull();
  });

  it("un corpo di forma diversa è unreadable_package", () => {
    for (const body of [
      frame('{"base":42,"at":"1"}', [1]),
      frame('{"base":"4","at":"ieri"}', [1]),
      frame("non json", [1]),
      new Uint8Array([80, 75, 3, 4]).buffer,
    ]) {
      let error: unknown = null;
      try {
        draftFrame(new Uint8Array(body));
      } catch (caught) {
        error = caught;
      }
      expect((error as DocumentPackageFailure).detail).toEqual({ kind: "unreadable_package" });
    }
  });

  it("un errore della lettura passa dal contratto", async () => {
    const unreadable = { kind: "unreadable_package" };
    const { invoke } = scripted({ read_document_draft_package: [{ reject: unreadable }] });
    const error = await failure(readDocumentDraftPackage(invoke, "Lettera.docx"));
    expect((error as DocumentPackageFailure).detail).toEqual(unreadable);
  });
});
