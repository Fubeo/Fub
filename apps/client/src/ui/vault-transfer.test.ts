// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { droppedFiles, fileUrl, importDropped, offerOutside, pickedFiles, readDropped, systemPath, type ImportPorts } from "./vault-transfer";

function ports(existing: Record<string, string[]> = {}) {
  const written: string[] = [];
  const folders: string[] = [];
  const disk = new Set(Object.entries(existing).flatMap(([dir, names]) => names.map((n) => (dir ? `${dir}/${n}` : n))));
  const api: ImportPorts = {
    taken: async (folder) => new Set(existing[folder] ?? []),
    write: async (id) => {
      if (disk.has(id)) throw { kind: "already_exists", message: id };
      disk.add(id);
      written.push(id);
      return { id };
    },
    createFolder: async (path) => folders.push(path),
  };
  return { api, written, folders };
}

const file = (name: string, size = 1) => new File([new Uint8Array(size)], name);
const describeError = (error: unknown) => (error instanceof Error ? error.message : String((error as { message?: string }).message));

describe("importare da fuori", () => {
  it("una cartella entra intera, e col nome preso diventa «Viaggio 1»", async () => {
    const { api, written, folders } = ports({ Foto: ["Viaggio", "mare.png"] });
    const outcome = await importDropped(
      { files: [{ path: "Viaggio/a.png", file: file("a.png") }, { path: "mare.png", file: file("mare.png") }], folders: ["Viaggio", "Viaggio/vuota"] },
      "Foto",
      api,
      describeError,
    );
    expect(written).toEqual(["Foto/Viaggio 1/a.png", "Foto/mare 1.png"]);
    expect(folders).toEqual(["Foto/Viaggio 1/vuota"]);
    expect(outcome.skipped).toEqual([]);
  });

  it("il nome preso si confronta senza maiuscole, e una corsa col disco riprova", async () => {
    const { api, written } = ports({ "": ["NOTA.md"] });
    await importDropped({ files: [{ path: "nota.md", file: file("nota.md") }], folders: [] }, "", api, describeError);
    expect(written).toEqual(["nota 1.md"]);
    const raced = ports({ "": [] });
    await raced.api.write("x.md", new Uint8Array());
    await importDropped({ files: [{ path: "x.md", file: file("x.md") }], folders: [] }, "", raced.api, describeError);
    expect(raced.written).toEqual(["x.md", "x 1.md"]);
  });

  it("ciò che non entra si dice, uno per uno, e il resto entra", async () => {
    const { api, written } = ports();
    const big = file("grande.bin");
    Object.defineProperty(big, "size", { value: 65 * 1024 * 1024 });
    const outcome = await importDropped({ files: [{ path: "grande.bin", file: big }, { path: "ok.txt", file: file("ok.txt") }], folders: [] }, "", api, describeError);
    expect(written).toEqual(["ok.txt"]);
    expect(outcome.skipped.map((s) => s.name)).toEqual(["grande.bin"]);
  });

  it("una cartella vuota col nome rifiutato si dice; con dentro un file basta la riga del file", async () => {
    const { api, folders } = ports();
    const bad = "Viaggio/a\u0001b";
    const empty = await importDropped({ files: [], folders: ["Viaggio", bad] }, "", api, describeError);
    expect(folders).toEqual(["Viaggio"]);
    expect(empty.skipped.map((s) => s.name)).toEqual([bad]);
    const full = await importDropped({ files: [{ path: `${bad}/x.txt`, file: file("x.txt") }], folders: ["Viaggio", bad] }, "", api, describeError);
    expect(full.skipped.map((s) => s.name)).toEqual([`${bad}/x.txt`]);
  });

  it("il selettore con webkitdirectory porta le cartelle dal path relativo", () => {
    const one = file("a.md");
    Object.defineProperty(one, "webkitRelativePath", { value: "Libro/Parte/a.md" });
    expect(pickedFiles([one])).toEqual({ files: [{ path: "Libro/Parte/a.md", file: one }], folders: ["Libro", "Libro/Parte"] });
  });

  it("senza voci di cartella il rilascio legge i file", async () => {
    const one = file("a.md");
    const data = { items: [], files: [one] } as unknown as DataTransfer;
    expect(await readDropped(data)).toEqual({ files: [{ path: "a.md", file: one }], folders: [] });
  });

  // IMP-411, IMP-721: un file senza percorso su disco (un rilascio sintetico,
  // un file da un altro programma) ha la voce del file system ma WebKitGTK ne
  // rifiuta la lettura con «NotFoundError: Path does not exist» (provato con
  // WebKitGTK 2.54); il `File` del rilascio ha i byte.
  const pathless = (name: string) => ({
    isFile: true,
    isDirectory: false,
    name,
    file: (_ok: (f: File) => void, fail: (e: unknown) => void) => fail(new DOMException("Path does not exist", "NotFoundError")),
  });

  it("una voce senza percorso su disco entra coi byte del File del rilascio", async () => {
    const pdf = file("Lettura.pdf", 4);
    const data = { items: [{ kind: "file", webkitGetAsEntry: () => pathless("Lettura.pdf"), getAsFile: () => pdf }], files: [pdf] } as unknown as DataTransfer;
    expect(await readDropped(data)).toEqual({ files: [{ path: "Lettura.pdf", file: pdf }], folders: [] });
  });

  it("una voce che non si legge per nessuna strada torna fra le illeggibili, senza rifiutare il resto", async () => {
    const ok = file("ok.md");
    const child = pathless("dentro.md");
    const folder = {
      isFile: false,
      isDirectory: true,
      name: "Cartella",
      createReader: () => {
        let done = false;
        return { readEntries: (ok: (e: unknown[]) => void) => { ok(done ? [] : [child]); done = true; } };
      },
    };
    const data = {
      items: [
        { kind: "file", webkitGetAsEntry: () => folder, getAsFile: () => null },
        { kind: "file", webkitGetAsEntry: () => null, getAsFile: () => ok },
      ],
      files: [ok],
    } as unknown as DataTransfer;
    expect(await readDropped(data)).toEqual({
      files: [{ path: "ok.md", file: ok }],
      folders: ["Cartella"],
      unreadable: ["Cartella/dentro.md"],
    });
  });

  it("le illeggibili, un file che non si legge più e uno troppo grande si dicono in italiano, e il resto entra", async () => {
    const { api, written } = ports();
    const gone = file("sparito.pdf");
    Object.defineProperty(gone, "arrayBuffer", { value: () => Promise.reject(new DOMException("The I/O read operation failed.", "NotReadableError")) });
    const big = file("grande.pdf");
    Object.defineProperty(big, "size", { value: 65 * 1024 * 1024 });
    const outcome = await importDropped(
      { files: [{ path: "sparito.pdf", file: gone }, { path: "grande.pdf", file: big }, { path: "ok.md", file: file("ok.md") }], folders: [], unreadable: ["Cartella/dentro.md"] },
      "Letture",
      api,
      describeError,
    );
    expect(written).toEqual(["Letture/ok.md"]);
    expect(outcome.skipped).toEqual([
      { name: "sparito.pdf", reason: expect.stringContaining("non si è potuto leggere") },
      { name: "grande.pdf", reason: expect.stringContaining("64 MiB") },
      { name: "Cartella/dentro.md", reason: expect.stringContaining("Importa") },
    ]);
    for (const { reason } of outcome.skipped) expect(reason).not.toMatch(/Path does not exist|I\/O|byte/);
  });

  it("sulla lavagna un file senza percorso su disco arriva coi suoi byte; uno illeggibile ferma il gesto in italiano", async () => {
    const png = file("schizzo.png", 8);
    const ok = { items: [{ kind: "file", webkitGetAsEntry: () => pathless("schizzo.png"), getAsFile: () => png }], files: [png] } as unknown as DataTransfer;
    expect(await droppedFiles(ok)).toEqual([png]);
    const lost = { items: [{ kind: "file", webkitGetAsEntry: () => pathless("conti.xlsx"), getAsFile: () => null }], files: [] } as unknown as DataTransfer;
    const error = await droppedFiles(lost).then(() => null, (e: unknown) => e as Error);
    expect(error?.message).toContain("«conti.xlsx»");
    expect(error?.message).not.toContain("Path does not exist");
  });

  it("un nome con «..» o un percorso assoluto non esce dalla cartella che riceve", async () => {
    const { api, written } = ports();
    await importDropped({ files: [{ path: "../fuori.md", file: file("fuori.md") }, { path: "/etc/passwd", file: file("passwd") }], folders: [] }, "Letture", api, describeError);
    for (const id of written) {
      expect(id.startsWith("Letture/")).toBe(true);
      expect(id.split("/")).not.toContain("..");
    }
  });
});

describe("offrire fuori", () => {
  it("file:// e path del sistema, anche da una radice Windows", () => {
    expect(fileUrl("/home/io/Vault", "Libro/una nota.md")).toBe("file:///home/io/Vault/Libro/una%20nota.md");
    expect(fileUrl("C:\\Utenti\\io\\Vault", "a#b.md")).toBe("file:///C:/Utenti/io/Vault/a%23b.md");
    expect(systemPath("C:\\Utenti\\io\\Vault", "Libro/a.md")).toBe("C:\\Utenti\\io\\Vault\\Libro\\a.md");
    expect(systemPath("/home/io/Vault/", "a.md")).toBe("/home/io/Vault/a.md");
  });

  it("più voci: niente DownloadURL, che ne porta una sola", () => {
    const set = new Map<string, string>();
    const data = { setData: (k: string, v: string) => set.set(k, v) } as unknown as DataTransfer;
    offerOutside(data, "/v", ["a.md", "b.png"]);
    expect(set.get("text/uri-list")).toBe("file:///v/a.md\r\nfile:///v/b.png");
    expect(set.has("DownloadURL")).toBe(false);
    const none = new Map<string, string>();
    offerOutside({ setData: (k: string, v: string) => none.set(k, v) } as unknown as DataTransfer, undefined, ["a.md"]);
    expect(none.size).toBe(0);
  });

  it("due punti nel nome non spezzano DownloadURL", () => {
    const set = new Map<string, string>();
    offerOutside({ setData: (k: string, v: string) => set.set(k, v) } as unknown as DataTransfer, "/v", ["Ore 10:30.md"]);
    expect(set.get("DownloadURL")).toBe("text/markdown:Ore 10_30.md:file:///v/Ore%2010%3A30.md");
  });
});
