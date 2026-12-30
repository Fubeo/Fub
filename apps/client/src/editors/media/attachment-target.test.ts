// Il deposito degli allegati: `depositAttachment` com'è oggi (note e
// registratore) e `depositOrReuse` della lavagna, che chiede all'host di
// riusare il file che il vault ha già con gli stessi byte (D-3, T32). Il vault
// finto risponde a `reuse` come l'host: cerca i byte in tutto il vault.
import { describe, expect, it } from "vitest";
import { depositAttachment, depositFiles, depositOrReuse, type AttachmentDeposit } from "./attachment-target";

const MIB = 1024 * 1024;

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, i) => byte === b[i]);

/// Un vault finto create-only. Con `reuse` risponde come l'host: il primo file
/// per percorso con gli stessi byte, in tutto il vault, senza scrivere. Senza
/// `reuse` rifiuta con `already_exists` un path preso.
function fakeVault(initial: Record<string, Uint8Array> = {}, folder = "attachments", fromDocument = "lavagne/studio.canvas") {
  const files = new Map(Object.entries(initial));
  const revisions = new Map(Object.keys(initial).map((id) => [id, `iniziale:${id}`]));
  const attempts: string[] = [];
  const reuses: boolean[] = [];
  let revision = 0;
  const deposit: AttachmentDeposit = {
    folder,
    fromDocument,
    async write(id, bytes, options) {
      attempts.push(id);
      reuses.push(options?.reuse === "same-content");
      if (options?.reuse === "same-content") {
        const twin = [...files.keys()].sort().find((there) => sameBytes(files.get(there)!, bytes));
        if (twin !== undefined) return { id: twin, revision: revisions.get(twin)!, reused: true };
      }
      if (files.has(id)) throw { kind: "already_exists", message: `«${id}» c'è già` };
      files.set(id, bytes);
      revision += 1;
      revisions.set(id, `r${revision}`);
      return { id, revision: `r${revision}` };
    },
  };
  return { files, attempts, reuses, deposit };
}

const bytes = (...values: number[]) => new Uint8Array(values);

describe("depositAttachment (il comportamento di oggi)", () => {
  it("dopo un already_exists prova il candidato dopo, anche con byte uguali", async () => {
    const vault = fakeVault({ "attachments/foto.png": bytes(1, 2) });
    const result = await depositAttachment(vault.deposit, "foto.png", bytes(1, 2));
    expect(vault.attempts).toEqual(["attachments/foto.png", "attachments/foto 1.png"]);
    expect(result).toEqual({ receipt: { id: "attachments/foto 1.png", revision: "r1" }, link: "../attachments/foto%201.png" });
  });

  it("le note non chiedono il riuso: nessuna scrittura con `reuse`", async () => {
    const vault = fakeVault({ "attachments/foto.png": bytes(1, 2) });
    await depositAttachment(vault.deposit, "foto.png", bytes(1, 2));
    expect(vault.reuses).toEqual([false, false]);
  });

  it("un errore che non è already_exists risale senza altri tentativi", async () => {
    const attempts: string[] = [];
    const failure = { kind: "invalid_path", message: "nome rifiutato" };
    await expect(depositAttachment({
      folder: "attachments",
      fromDocument: "a.md",
      async write(id) { attempts.push(id); throw failure; },
    }, "foto?.png", bytes(1))).rejects.toBe(failure);
    expect(attempts).toEqual(["attachments/foto?.png"]);
  });

  it("un nome vuoto è rifiutato prima di scrivere", async () => {
    const vault = fakeVault();
    await expect(depositAttachment(vault.deposit, "   ", bytes(1))).rejects.toThrow();
    await expect(depositAttachment(vault.deposit, "C:\\foto\\", bytes(1))).rejects.toThrow();
    expect(vault.attempts).toEqual([]);
  });

  it("oltre 64 MiB rifiuta senza scrivere; 64 MiB esatti passano", async () => {
    const vault = fakeVault();
    await expect(depositAttachment(vault.deposit, "grande.bin", new Uint8Array(64 * MIB + 1))).rejects.toThrow();
    expect(vault.attempts).toEqual([]);
    const result = await depositAttachment(vault.deposit, "grande.bin", new Uint8Array(64 * MIB));
    expect(result.receipt.id).toBe("attachments/grande.bin");
  });

  it("finiti i candidati, errors.attachment.no_name", async () => {
    let attempts = 0;
    await expect(depositAttachment({
      folder: "attachments",
      fromDocument: "a.md",
      async write() { attempts += 1; throw { kind: "already_exists" }; },
    }, "foto.png", bytes(1))).rejects.toThrow(/foto\.png/);
    expect(attempts).toBe(10_001);
  });
});

describe("depositOrReuse (la lavagna)", () => {
  it("un file nuovo si chiede all'host con `reuse` e si scrive al candidato", async () => {
    const vault = fakeVault();
    const result = await depositOrReuse(vault.deposit, "foto.png", bytes(1, 2));
    expect(result).toEqual({ receipt: { id: "attachments/foto.png", revision: "r1" }, reused: false });
    expect(vault.files.get("attachments/foto.png")).toEqual(bytes(1, 2));
    expect(vault.reuses).toEqual([true]);
  });

  it("lo stesso file trascinato due volte non si duplica: l'host risponde col primo", async () => {
    const vault = fakeVault();
    const first = await depositOrReuse(vault.deposit, "foto.png", bytes(1, 2));
    const second = await depositOrReuse(vault.deposit, "foto.png", bytes(1, 2));
    expect(second).toEqual({ receipt: first.receipt, reused: true });
    expect([...vault.files.keys()]).toEqual(["attachments/foto.png"]);
  });

  it("lo stesso file con un altro nome nel vault: si riusa quello, con la sua revisione", async () => {
    const vault = fakeVault({ "Foto/lavagna.jpg": bytes(1, 2) });
    const result = await depositOrReuse(vault.deposit, "IMG_2042.jpg", bytes(1, 2));
    expect(result).toEqual({ receipt: { id: "Foto/lavagna.jpg", revision: "iniziale:Foto/lavagna.jpg" }, reused: true });
    expect(vault.attempts).toEqual(["attachments/IMG_2042.jpg"]);
    expect(vault.files.size).toBe(1);
  });

  it("stesso nome e byte diversi: nasce «nome 1.ext»", async () => {
    const vault = fakeVault({ "attachments/foto.png": bytes(9) });
    const result = await depositOrReuse(vault.deposit, "foto.png", bytes(1, 2));
    expect(result).toEqual({ receipt: { id: "attachments/foto 1.png", revision: "r1" }, reused: false });
    expect(vault.attempts).toEqual(["attachments/foto.png", "attachments/foto 1.png"]);
    expect(vault.reuses).toEqual([true, false]);
  });

  it("sei nomi occupati fanno una ricerca sola: dopo il primo, scritture semplici «solo se nuovo»", async () => {
    const taken = Object.fromEntries(
      ["foto.png", ...[1, 2, 3, 4, 5].map((n) => `foto ${n}.png`)].map((name, i) => [`attachments/${name}`, bytes(9, i)]),
    );
    const vault = fakeVault(taken);
    const result = await depositOrReuse(vault.deposit, "foto.png", bytes(1, 2));
    expect(result).toEqual({ receipt: { id: "attachments/foto 6.png", revision: "r1" }, reused: false });
    expect(vault.attempts).toHaveLength(7);
    expect(vault.reuses).toEqual([true, false, false, false, false, false, false]);
  });

  it("«nome.ext» diverso e «nome 1.ext» uguale: l'host trova «nome 1.ext» al primo tentativo", async () => {
    const vault = fakeVault({ "attachments/foto.png": bytes(9), "attachments/foto 1.png": bytes(1, 2) });
    const result = await depositOrReuse(vault.deposit, "foto.png", bytes(1, 2));
    expect(result).toEqual({ receipt: { id: "attachments/foto 1.png", revision: "iniziale:attachments/foto 1.png" }, reused: true });
    expect(vault.attempts).toEqual(["attachments/foto.png"]);
  });

  it("una ricevuta senza `reused` (un host che non riusa) è una scrittura nuova", async () => {
    const deposit: AttachmentDeposit = {
      folder: "attachments",
      fromDocument: "a.canvas",
      async write(id) { return { id, revision: "r" }; },
    };
    expect(await depositOrReuse(deposit, "foto.png", bytes(1))).toEqual({ receipt: { id: "attachments/foto.png", revision: "r" }, reused: false });
  });

  it("un errore dell'host che non è already_exists risale, senza altri candidati", async () => {
    const failure = { kind: "invalid_path", message: "nome rifiutato" };
    const attempts: string[] = [];
    await expect(depositOrReuse({
      folder: "attachments",
      fromDocument: "a.canvas",
      async write(id) { attempts.push(id); throw failure; },
    }, "con:.png", bytes(1))).rejects.toBe(failure);
    expect(attempts).toEqual(["attachments/con:.png"]);
  });

  it("gli stessi limiti di depositAttachment: nome vuoto e oltre 64 MiB sono rifiutati prima di chiedere", async () => {
    const vault = fakeVault();
    await expect(depositOrReuse(vault.deposit, " ", bytes(1))).rejects.toThrow();
    await expect(depositOrReuse(vault.deposit, "grande.bin", new Uint8Array(64 * MIB + 1))).rejects.toThrow();
    expect(vault.attempts).toEqual([]);
  });

  it("finiti i candidati, errors.attachment.no_name", async () => {
    let attempts = 0;
    await expect(depositOrReuse({
      folder: "attachments",
      fromDocument: "a.canvas",
      async write() { attempts += 1; throw { kind: "already_exists" }; },
    }, "foto.png", bytes(1))).rejects.toThrow(/foto\.png/);
    expect(attempts).toBe(10_001);
  });

  it("prova i candidati nello stesso ordine di depositAttachment, per ogni cartella", async () => {
    const cases: Array<[string, string]> = [
      ["attachments", "lavagne/studio.canvas"],
      ["./", "lavagne/studio.canvas"],
      ["./img", "lavagne/studio.canvas"],
      ["./", "studio.canvas"],
      ["./img", "studio.canvas"],
      ["media/allegati/", "studio.canvas"],
    ];
    for (const [folder, fromDocument] of cases) {
      const taken = (attempts: string[]): AttachmentDeposit => ({
        folder,
        fromDocument,
        async write(id) {
          attempts.push(id);
          if (attempts.length < 4) throw { kind: "already_exists" };
          return { id, revision: "r" };
        },
      });
      const viaNotes: string[] = [];
      const viaCanvas: string[] = [];
      await depositAttachment(taken(viaNotes), "C:\\foto\\😊 x.png", bytes(1));
      await depositOrReuse(taken(viaCanvas), "C:\\foto\\😊 x.png", bytes(1));
      expect(viaCanvas).toEqual(viaNotes);
    }
  });

  it("una cartella non valida è rifiutata prima di scrivere, come in depositAttachment", async () => {
    const vault = fakeVault({}, "../fuori");
    await expect(depositAttachment(vault.deposit, "foto.png", bytes(1))).rejects.toThrow();
    await expect(depositOrReuse(vault.deposit, "foto.png", bytes(1))).rejects.toThrow();
    expect(vault.attempts).toEqual([]);
  });
});

const file = (name: string, ...values: number[]) => new File([bytes(...values)], name);

describe("depositFiles (più file trascinati o incollati)", () => {
  it("un file rifiutato da deposit.write non ferma gli altri", async () => {
    const vault = fakeVault({}, "attachments", "note/pagina.md");
    const failure = { kind: "invalid_path", message: "nome rifiutato" };
    const deposit: AttachmentDeposit = {
      folder: vault.deposit.folder,
      fromDocument: vault.deposit.fromDocument,
      async write(id, data, options) {
        if (id.endsWith("/due.png")) throw failure;
        return vault.deposit.write(id, data, options);
      },
    };
    const inserted: string[][] = [];
    const outcome = await depositFiles(
      [file("uno.png", 1), file("due.png", 2), file("tre.png", 3)],
      deposit,
      (links) => {
        inserted.push([...links]);
        return true;
      },
    );
    expect(inserted).toEqual([["../attachments/uno.png"], ["../attachments/tre.png"]]);
    expect(outcome).toEqual({
      refused: [{ name: "due.png", error: failure }],
      unlinked: [],
      skipped: [],
    });
  });

  it("un file oltre 64 MiB fra due buoni viene rifiutato senza leggerlo e gli altri entrano", async () => {
    const vault = fakeVault({}, "attachments", "note/pagina.md");
    let readHuge = false;
    const huge = {
      name: "enorme.bin",
      size: 64 * MIB + 1,
      arrayBuffer: () => {
        readHuge = true;
        return Promise.resolve(new ArrayBuffer(0));
      },
    } as unknown as File;
    const inserted: string[][] = [];
    const outcome = await depositFiles(
      [file("uno.png", 1), huge, file("tre.png", 3)],
      vault.deposit,
      (links) => {
        inserted.push([...links]);
        return true;
      },
    );
    expect(readHuge).toBe(false);
    expect(inserted).toEqual([["../attachments/uno.png"], ["../attachments/tre.png"]]);
    expect(vault.attempts).toEqual(["attachments/uno.png", "attachments/tre.png"]);
    expect(outcome.refused).toHaveLength(1);
    expect(outcome.refused[0]!.name).toBe("enorme.bin");
    expect(outcome.refused[0]!.error).toBeInstanceOf(Error);
    expect((outcome.refused[0]!.error as Error).message).toMatch(/enorme\.bin/);
    expect(outcome.unlinked).toEqual([]);
    expect(outcome.skipped).toEqual([]);
  });

  it("se onInsert risponde falso al secondo di quattro file, si ferma senza scrivere gli altri", async () => {
    const vault = fakeVault({}, "attachments", "note/pagina.md");
    const inserted: string[][] = [];
    let calls = 0;
    const outcome = await depositFiles(
      [file("uno.png", 1), file("due.png", 2), file("tre.png", 3), file("quattro.png", 4)],
      vault.deposit,
      (links) => {
        calls += 1;
        if (calls === 2) return false;
        inserted.push([...links]);
        return true;
      },
    );
    expect(vault.attempts).toEqual(["attachments/uno.png", "attachments/due.png"]);
    expect(inserted).toEqual([["../attachments/uno.png"]]);
    expect(outcome).toEqual({
      refused: [],
      unlinked: ["attachments/due.png"],
      skipped: ["tre.png", "quattro.png"],
    });
  });

  it("se onInsert lancia al primo file, si ferma con la stessa regola e senza rifiutare", async () => {
    const vault = fakeVault({}, "attachments", "note/pagina.md");
    const outcome = await depositFiles(
      [file("uno.png", 1), file("due.png", 2), file("tre.png", 3)],
      vault.deposit,
      () => {
        throw new Error("editor non disponibile");
      },
    );
    expect(vault.attempts).toEqual(["attachments/uno.png"]);
    expect(outcome).toEqual({
      refused: [],
      unlinked: ["attachments/uno.png"],
      skipped: ["due.png", "tre.png"],
    });
  });

  it("se un file non si legge da arrayBuffer finisce fra i rifiutati e gli altri entrano", async () => {
    const vault = fakeVault({}, "attachments", "note/pagina.md");
    const readError = new Error("lettura non riuscita");
    const unreadable = {
      name: "rotto.bin",
      size: 4,
      arrayBuffer: () => Promise.reject(readError),
    } as unknown as File;
    const inserted: string[][] = [];
    const outcome = await depositFiles(
      [file("uno.png", 1), unreadable, file("tre.png", 3)],
      vault.deposit,
      (links) => {
        inserted.push([...links]);
        return true;
      },
    );
    expect(inserted).toEqual([["../attachments/uno.png"], ["../attachments/tre.png"]]);
    expect(outcome).toEqual({
      refused: [{ name: "rotto.bin", error: readError }],
      unlinked: [],
      skipped: [],
    });
  });

  it("se tutti i file entrano, i tre elenchi dell'esito sono vuoti", async () => {
    const vault = fakeVault({}, "attachments", "note/pagina.md");
    const inserted: string[][] = [];
    const outcome = await depositFiles(
      [file("uno.png", 1), file("due.png", 2)],
      vault.deposit,
      (links) => {
        inserted.push([...links]);
        return true;
      },
    );
    expect(inserted).toEqual([["../attachments/uno.png"], ["../attachments/due.png"]]);
    expect(outcome).toEqual({ refused: [], unlinked: [], skipped: [] });
  });

  it("la cartella ha gli spazi ai bordi di Rust: U+0085 sì, U+FEFF no", async () => {
    const root = fakeVault({}, "\u0085./", "Nota.md");
    await depositAttachment(root.deposit, "foto.png", new Uint8Array([1]));
    expect(root.attempts).toEqual(["foto.png"]);
    const named = fakeVault({}, "\ufeffallegati", "Nota.md");
    await depositAttachment(named.deposit, "foto.png", new Uint8Array([1]));
    expect(named.attempts).toEqual(["\ufeffallegati/foto.png"]);
  });

  it("se il documento smette di prendere rimandi mentre un file si scrive, i file dopo non entrano nel vault", async () => {
    const vault = fakeVault({}, "attachments", "note/pagina.md");
    let open = true;
    const inserted: string[][] = [];
    const outcome = await depositFiles(
      [file("uno.png", 1), file("due.png", 2), file("tre.png", 3)],
      vault.deposit,
      (links) => {
        inserted.push([...links]);
        open = false;
        return true;
      },
      () => open,
    );
    expect(inserted).toEqual([["../attachments/uno.png"]]);
    expect(vault.attempts).toEqual(["attachments/uno.png"]);
    expect(outcome).toEqual({ refused: [], unlinked: [], skipped: ["due.png", "tre.png"] });
  });
});
