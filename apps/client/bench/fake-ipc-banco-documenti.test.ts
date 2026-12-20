// I documenti del banco (piano dell'editor Word, T20): per ognuno dei nove, i
// metadati e i byte che il finto host dà, la scrittura con la revisione, il
// conflitto, il rifiuto sul file importato e sul file rotto.

import { beforeAll, describe, expect, it } from "vitest";
import { DocumentPackageFailure, type DocumentWriteHeader } from "../src/host/contract-documents";
import {
  BANCO_DOCUMENTS,
  BANCO_FILES,
  bancoDocument,
  bancoRoute,
  createBancoDocumentStore,
  type BancoDocument,
  type BancoLoader,
} from "./fake-ipc-banco-documenti";

/// I moduli di Node, importati col nome calcolato: il client non ha i tipi di
/// Node (come in `editors/documenti/fonts/twins.test.ts`).
interface NodeModules {
  readonly fs: { readFileSync(path: string): Uint8Array };
  readonly url: { fileURLToPath(url: string): string };
}

let disk: BancoLoader;
let read: (file: string) => Uint8Array;

beforeAll(async () => {
  const prefix = "node:";
  const fs = (await import(/* @vite-ignore */ `${prefix}fs`)) as NodeModules["fs"];
  const url = (await import(/* @vite-ignore */ `${prefix}url`)) as NodeModules["url"];
  const root = url.fileURLToPath(import.meta.url).replace(/[\\/]apps[\\/]client[\\/]bench[\\/].*$/, "");
  read = (file) => new Uint8Array(fs.readFileSync(`${root}/crates/fub-format-rich/tests/corpus/banco/${file}`));
  disk = async (file) => read(file);
});

const header = (document: BancoDocument, base: string): DocumentWriteHeader => ({
  id: document.doc,
  base,
  create: false,
});

async function failure(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(DocumentPackageFailure);
    return (error as DocumentPackageFailure).detail;
  }
  throw new Error("doveva fallire");
}

const ZIP = [0x50, 0x4b, 0x03, 0x04];

interface HostMeta {
  readonly readonly: string | null;
  readonly missing: readonly string[];
  readonly lang: string | null;
  readonly body_only: boolean;
}

/// `meta.json` letto dal disco, non dall'import del modulo.
const hostMeta = (): Record<string, HostMeta> =>
  JSON.parse(new TextDecoder().decode(read("meta.json"))) as Record<string, HostMeta>;

describe("i documenti del banco", () => {
  it("sono nove, coi nomi del piano, e Vite vede i loro file e le conversioni", () => {
    expect(BANCO_DOCUMENTS.map((document) => document.name)).toEqual([
      "lettera",
      "verbale",
      "vecchio",
      "rotto",
      "commenti",
      "revisioni",
      "info",
      "inchiostro",
      "lunga",
    ]);
    for (const document of BANCO_DOCUMENTS) {
      expect(BANCO_FILES).toContain(document.file);
      if (document.package !== null) expect(BANCO_FILES).toContain(document.package);
    }
    expect(bancoDocument("lettera")?.doc).toBe("Documenti/Lettera di prestito.docx");
    expect(bancoDocument("nessuno")).toBeNull();
    expect(bancoDocument(null)).toBeNull();
  });

  for (const document of BANCO_DOCUMENTS.filter((candidate) => candidate.package !== null)) {
    it(`${document.name}: si legge intero, coi metadati dell'host, alla revisione 1`, async () => {
      const store = createBancoDocumentStore(disk);
      const package_ = await store.readPackage(document.doc, "apertura");
      const expected = read(document.package!);
      expect(package_.bytes.byteLength).toBe(expected.byteLength);
      expect(package_.bytes).toEqual(expected);
      expect([...package_.bytes.slice(0, 4)]).toEqual(ZIP);
      expect(package_.revision).toBe("1");
      expect(package_.meta.format).toBe(document.format);
      expect(package_.meta.size).toBe(expected.byteLength);
      const meta = hostMeta()[document.file]!;
      expect(package_.meta).toMatchObject({
        readonly: meta.readonly,
        missing: meta.missing,
        lang: meta.lang,
        body_only: meta.body_only,
      });
      if (document.format !== "docx") expect(package_.meta.readonly).toBe("import");
      if (["lettera", "commenti", "info", "inchiostro", "lunga"].includes(document.name)) {
        expect(package_.meta.readonly).toBeNull();
      }
    });
  }

  for (const document of BANCO_DOCUMENTS.filter((candidate) => candidate.format === "docx" && candidate.package !== null && candidate.name !== "revisioni")) {
    it(`${document.name}: una scrittura alza la revisione, una con la base vecchia è un conflitto`, async () => {
      const store = createBancoDocumentStore(disk);
      const first = await store.readPackage(document.doc, "apertura");
      const changed = new Uint8Array([...first.bytes, 0]);
      await expect(store.writePackage(header(document, "1"), changed)).resolves.toEqual({ revision: "2" });
      expect((await store.readPackage(document.doc, "apertura")).bytes).toEqual(changed);
      expect(await failure(store.writePackage(header(document, "1"), first.bytes))).toEqual({
        kind: "conflict",
        current: "2",
      });
    });
  }

  it("una scrittura prima di ogni lettura carica il documento e lo scrive", async () => {
    const store = createBancoDocumentStore(disk);
    const lettera = bancoDocument("lettera")!;
    await expect(store.writePackage(header(lettera, "1"), new Uint8Array([1, 2, 3]))).resolves.toEqual({
      revision: "2",
    });
  });

  it("il verbale e l'elenco vecchio sono importati: la scrittura è rifiutata", async () => {
    for (const name of ["verbale", "vecchio"] as const) {
      const store = createBancoDocumentStore(disk);
      const document = bancoDocument(name)!;
      const package_ = await store.readPackage(document.doc, "apertura");
      expect(package_.meta.readonly).toBe("import");
      expect(await failure(store.writePackage(header(document, "1"), package_.bytes))).toEqual({
        kind: "locked",
        reason: "import",
      });
    }
  });

  it("il file rotto non si apre e non si scrive, con l'errore del contratto", async () => {
    const store = createBancoDocumentStore(disk);
    const rotto = bancoDocument("rotto")!;
    expect(await failure(store.readPackage(rotto.doc, "apertura"))).toEqual({ kind: "unreadable_package" });
    expect(await failure(store.writePackage(header(rotto, "1"), new Uint8Array([1])))).toEqual({
      kind: "unreadable_package",
    });
    // Sul disco c'è, troncato: lo zip comincia ma non finisce.
    expect([...read(rotto.file).slice(0, 4)]).toEqual(ZIP);
  });

  it("il file rotto non ha metadati: l'host non lo apre", () => {
    expect(Object.keys(hostMeta()).sort()).toEqual(
      BANCO_DOCUMENTS.filter((document) => document.package !== null)
        .map((document) => document.file)
        .sort(),
    );
  });

  it("i byte si caricano una volta sola, anche con due letture insieme", async () => {
    const asked: string[] = [];
    const store = createBancoDocumentStore(async (file) => {
      asked.push(file);
      return read(file);
    });
    const lunga = bancoDocument("lunga")!;
    const [a, b] = await Promise.all([store.readPackage(lunga.doc, "a"), store.readPackage(lunga.doc, "b")]);
    expect(a.bytes).toEqual(b.bytes);
    expect(asked).toEqual(["lunga.docx"]);
  });

  it("un caricamento fallito si riprova alla lettura dopo", async () => {
    let fail = true;
    const store = createBancoDocumentStore(async (file) => {
      if (fail) throw new Error("rete");
      return read(file);
    });
    const info = bancoDocument("info")!;
    await expect(store.readPackage(info.doc, "apertura")).rejects.toThrow("rete");
    fail = false;
    await expect(store.readPackage(info.doc, "apertura")).resolves.toMatchObject({ revision: "1" });
  });

  it("un documento che non è del banco, o di un'altra cassaforte, non c'è", async () => {
    const store = createBancoDocumentStore(disk);
    expect(await failure(store.readPackage("Documenti/Altro.docx", "apertura"))).toEqual({
      kind: "unreadable_package",
    });
    expect(await failure(store.readPackage(bancoDocument("lettera")!.doc, "apertura", "altra"))).toEqual({
      kind: "unreadable_package",
    });
  });

  it("il vault del banco, che la sessione passa a ogni chiamata, è il banco stesso", async () => {
    const store = createBancoDocumentStore(disk, undefined, "/Bench vault");
    const lettera = bancoDocument("lettera")!.doc;
    await expect(store.readPackage(lettera, "apertura", "/Bench vault")).resolves.toMatchObject({ revision: "1" });
    await expect(store.writePackage({ id: lettera, base: "1", vault: "/Bench vault", create: false }, new Uint8Array([1])))
      .resolves.toEqual({ revision: "2" });
    expect(await failure(store.readPackage(lettera, "apertura", "altra"))).toEqual({ kind: "unreadable_package" });
  });

  it("`?pacchetto=conservate` aggiunge le parti non mostrate, e un nome sconosciuto non cambia niente", async () => {
    const lettera = bancoDocument("lettera")!.doc;
    const kept = await bancoRoute("lettera", null, "conservate", disk)!.port.readPackage(lettera, "apertura");
    expect(kept.meta).toMatchObject({ readonly: null, missing: ["text_box:6", "outside"] });
    const plain = await bancoRoute("lettera", null, "toString", disk)!.port.readPackage(lettera, "apertura");
    expect(plain.meta.missing).toEqual([]);
  });
});
