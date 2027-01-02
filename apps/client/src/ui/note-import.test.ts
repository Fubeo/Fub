// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CommandOutcome } from "../host/contract";
import { fieldsHold } from "../state/open-fields";

const fake = vi.hoisted(() => ({
  invokeCommand: vi.fn<(command: string, args?: Record<string, unknown>, mode?: string) => Promise<CommandOutcome>>(),
  nameJob: vi.fn<(id: string, name: () => string) => void>(),
}));
vi.mock("../panels/activity", async (original) => ({
  ...(await original<typeof import("../panels/activity")>()),
  nameJob: fake.nameJob,
}));
vi.mock("../host/ipc", () => ({ api: { invokeCommand: fake.invokeCommand } }));
vi.mock("../host/query", () => ({ vaultFolders: () => Promise.resolve({ items: [], total: 0 }) }));

const { zip } = await import("../__fixtures__/zip");
const { forwardNotice } = await import("../state/kernel");
const { state } = await import("../state/store");
const { airtableBase, docLine, droppedSource, newJobId, notionId, openNoteImport, planOf, queuedJob, savedTokens, sourceJson, tally } = await import("./note-import");
const { readDirectory } = await import("./zip-parts");

const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

const queued = (id: string): CommandOutcome =>
  ({ notify: "queued", effect: { kind: "custom", ns: "fub.transfer.queued", payload: { job_id: id } }, undo: null, partial: null }) as unknown as CommandOutcome;

function done(id: string, result: unknown): void {
  forwardNotice({
    event: { type: "job_done", id, job: "import.transfer", result },
    origin: { actor: { kind: "user" }, batch: null },
  } as never);
}

function host() {
  return { onEffect: vi.fn(), notify: vi.fn(), listDocuments: () => Promise.resolve([]), flushPendingSave: () => Promise.resolve([]) };
}

const manifest = {
  preview: {
    mode: "preview",
    documents: [
      { doc: "Import/Kant.md", outcome: { kind: "created" }, entry: "Kant.md" },
      { doc: "Import/Hegel.md", outcome: { kind: "skipped" }, entry: "Hegel.md" },
    ],
    log: [{ level: "warning", message: "un allegato non c'è", entry: "Kant.md" }],
  },
  losses: ["le tabelle restano testo"],
};

describe("le regole della finestra d'import", () => {
  it("l'id di un job nuovo viene dal generatore crittografico, nella forma dello staging", () => {
    const random = vi.spyOn(Math, "random");
    const uuid = vi.spyOn(crypto, "randomUUID");
    try {
      const id = newJobId();
      expect(uuid).toHaveBeenCalledOnce();
      expect(random).not.toHaveBeenCalled();
      expect(id).toMatch(/^shell-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
      expect(id.length).toBeLessThanOrEqual(128);
      expect(newJobId()).not.toBe(id);
    } finally {
      random.mockRestore();
      uuid.mockRestore();
    }
  });

  it("l'id del job viene dall'esito tipizzato, non dalla frase", () => {
    expect(queuedJob(queued("7"))).toBe("7");
    expect(queuedJob({ notify: "import.prepare queued (job 7)", effect: { kind: "done" }, undo: null, partial: null } as CommandOutcome)).toBeNull();
  });

  it("la sorgente è un ImportSource che si rilegge uguale", () => {
    const raw = sourceJson("a \"b\".md", null, new Uint8Array([0, 255, 10]));
    expect(JSON.parse(raw)).toEqual({ name: 'a "b".md', media_type: null, content: { kind: "bytes", value: [0, 255, 10] } });
  });

  it("un link copiato dà l'id della pagina o della base", () => {
    expect(notionId("https://www.notion.so/team/Diario-0123456789abcdef0123456789ABCDEF?v=fedcba9876543210fedcba9876543210")).toBe("0123456789abcdef0123456789abcdef");
    expect(notionId("01234567-89ab-cdef-0123-456789abcdef")).toBe("0123456789abcdef0123456789abcdef");
    expect(notionId("  qualcosa  ")).toBe("qualcosa");
    expect(airtableBase("https://airtable.com/appAbCdEfGh123456/tblX/viwY")).toBe("appAbCdEfGh123456");
    expect(airtableBase("")).toBe("");
  });

  it("dei token si sanno i nomi, dall'esito tipizzato", () => {
    const outcome = { notify: null, effect: { kind: "custom", ns: "fub.connector.tokens", payload: { saved: ["notion", "dropbox"] } }, undo: null, partial: null } as unknown as CommandOutcome;
    expect(savedTokens(outcome)).toEqual(["notion"]);
    expect(savedTokens({ notify: null, effect: { kind: "done" }, undo: null, partial: null } as CommandOutcome)).toEqual([]);
  });

  it("il piano conta per esito e porta le perdite", () => {
    const plan = planOf(manifest);
    expect(tally(plan.documents)).toEqual({ created: 1, replaced: 0, skipped: 1, failed: 0 });
    expect(plan.losses).toEqual(["le tabelle restano testo"]);
    expect(planOf(null).documents).toEqual([]);
  });

  it("un avviso che il manifest ripete fra le perdite si dice una volta", () => {
    const log = [
      { level: "warning", message: "an attachment is missing", entry: "Kant.md" },
      { level: "warning", message: "tables stay text", entry: null },
    ];
    const plan = planOf({
      source_name: "Diario.zip",
      preview: { mode: "preview", documents: [], log },
      losses: ["Kant.md: an attachment is missing", "Diario.zip: tables stay text", "altro"],
    });
    expect(plan.losses).toEqual(["altro"]);
    expect(plan.log).toEqual(log);
  });

  it("il perché di una voce non entrata si legge in italiano, come nel rapporto", () => {
    const message = "`note/rotta.md` is not a readable text file: save it as UTF-8 text, then retry";
    const doc = { doc: "note/rotta.md", outcome: { kind: "failed" as const, value: message }, entry: "note/rotta.md" };
    const args = [{ name: "name", value: { kind: "text" as const, value: "note/rotta.md" } }];
    const log = [{ level: "warning" as const, message, entry: "note/rotta.md", text: { key: "transfer.error.not_text", args } }];
    expect(docLine(doc, log)).toContain("«note/rotta.md» non è un file di testo leggibile");
    // Una voce di cui il rapporto non dice niente tiene il testo che ha.
    expect(docLine(doc, [])).toContain(message);
  });

  it("un link Notion con data, trattini canonici o due id nel path restituisce l'id giusto", () => {
    expect(notionId("https://www.notion.so/Riunione-20261224-1f3c5a7b9d0e4f6a8b2c4d6e8f0a1b2c")).toBe("1f3c5a7b9d0e4f6a8b2c4d6e8f0a1b2c");
    expect(notionId("https://www.notion.so/Piano-1f3c5a7b-9d0e-4f6a-8b2c-4d6e8f0a1b2c?pvs=4")).toBe("1f3c5a7b9d0e4f6a8b2c4d6e8f0a1b2c");
    expect(notionId("https://www.notion.so/11111111111111111111111111111111/Riunione-1f3c5a7b9d0e4f6a8b2c4d6e8f0a1b2c")).toBe("1f3c5a7b9d0e4f6a8b2c4d6e8f0a1b2c");
  });
});

describe("la finestra «Importa note»", () => {
  beforeEach(() => {
    document.body.replaceChildren();
    fake.invokeCommand.mockReset();
    fake.nameJob.mockReset();
    state.commandSpecs = [];
  });

  /// Il nome che il lavoro `id` ha nel centro attività.
  const nameOf = (id: string): string | undefined =>
    fake.nameJob.mock.calls.find(([job]) => job === id)?.[1]();

  it("anteprima, poi import, poi annullamento: ognuno aspetta il suo job", async () => {
    const file = new File(["# Kant\n"], "Kant.md", { type: "text/markdown" });
    openNoteImport({ folder: "Import/" }, host(), { file });
    const form = document.querySelector<HTMLFormElement>(".note-import-form")!;

    fake.invokeCommand.mockResolvedValueOnce(queued("1"));
    form.requestSubmit();
    await settle();
    const [command, args] = fake.invokeCommand.mock.calls[0]!;
    expect(command).toBe("import.prepare");
    expect(JSON.parse(String(args!.request_json))).toMatchObject({ mode: "apply", folder: "Import", on_conflict: "skip" });
    expect(JSON.parse(String(args!.source_json)).name).toBe("Kant.md");
    // Ogni lavoro ha un nome nella lingua dell'interfaccia, non «import.transfer».
    expect(nameOf("1")).toBe("Lettura di «Kant.md» per l'importazione");
    // Un job d'altri non è il nostro.
    done("99", { Ok: {} });
    done("1", { Ok: manifest });
    await settle();
    const plan = document.querySelector(".note-import-plan")!;
    expect(plan.textContent).toContain("Import/Kant.md");
    expect(plan.textContent).toContain("le tabelle restano testo");
    expect(plan.textContent).toContain("Kant.md: un allegato non c'è");
    const submit = form.querySelector<HTMLButtonElement>("button[type=submit]")!;
    expect(submit.disabled).toBe(false);
    expect(submit.textContent).toBe("Importa una nota");

    fake.invokeCommand.mockResolvedValueOnce(queued("2"));
    form.requestSubmit();
    await settle();
    expect(fake.invokeCommand.mock.calls[1]![0]).toBe("import.commit");
    expect(nameOf("2")).toBe("Importazione di «Kant.md»");
    done("2", { Ok: { mode: "apply", documents: [manifest.preview.documents[0]], log: [] } });
    await settle();
    expect(document.querySelector(".note-import-plan")!.textContent).toContain("Import/Kant.md");

    const undo = [...form.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Annulla l'import")!;
    expect(undo.hidden).toBe(false);
    fake.invokeCommand.mockResolvedValueOnce(queued("3"));
    undo.click();
    await settle();
    expect(fake.invokeCommand.mock.calls[2]).toEqual(["import.rollback", { job: fake.invokeCommand.mock.calls[0]![1]!.job }, "apply"]);
    expect(nameOf("3")).toBe("Annullamento dell'importazione di «Kant.md»");
    done("3", { Ok: { rolled_back: true } });
    await settle();
    expect(undo.hidden).toBe(true);
  });

  it("un avviso dell'importatore arriva come chiave con i suoi argomenti e si legge in italiano", async () => {
    openNoteImport({}, host(), { file: new File(["x"], "Diario.md") });
    const form = document.querySelector<HTMLFormElement>(".note-import-form")!;
    fake.invokeCommand.mockResolvedValueOnce(queued("1"));
    form.requestSubmit();
    await settle();
    // Il rapporto com'è oggi in Rust: la frase come chiave, l'inglese come ripiego.
    const warning = {
      level: "warning",
      message: "stopped after 10000 notes; 2 rows of this database stay only in its CSV",
      entry: "Diario.zip:Spese.csv",
      text: {
        key: "transfer.archive.database_rows_left_out",
        args: [
          { name: "limit", value: { kind: "int", value: 10000 } },
          { name: "rows", value: { kind: "int", value: 2 } },
        ],
      },
    };
    // Una chiave che il catalogo non conosce mostra il ripiego, non la chiave.
    const unknown = { level: "warning", message: "a third-party note", entry: null, text: { key: "terzi.nota" } };
    const info = { level: "info", message: "3 names lost their id", entry: null, text: { key: "terzi.id" } };
    done("1", { Ok: { preview: { mode: "preview", documents: [], log: [warning, info, unknown] }, losses: [] } });
    await settle();
    const losses = [...document.querySelectorAll(".note-import-loss")].map((item) => item.textContent);
    expect(losses).toEqual([
      "Diario.zip:Spese.csv: L'importazione si è fermata a 10000 note: 2 righe di questo database restano soltanto nel suo CSV",
      "a third-party note",
    ]);
    // Ciò che cambia senza perdersi sta a parte, e non si conta fra le perdite.
    expect([...document.querySelectorAll(".note-import-info")].map((item) => item.textContent)).toEqual(["3 names lost their id"]);
    expect([...document.querySelectorAll(".note-import-plan-title")].map((item) => item.textContent)).toContain("Da sapere: 1");
    // Chiude la finestra: la sorgente depositata non resta al test dopo.
    fake.invokeCommand.mockResolvedValue({ notify: null, effect: { kind: "done" }, undo: null, partial: null } as CommandOutcome);
    form.querySelector<HTMLButtonElement>(".palette-actions button[type=button]:not([hidden])")!.click();
    await settle();
  });

  it("chiudere dopo l'anteprima toglie la sorgente depositata", async () => {
    openNoteImport({}, host(), { file: new File(["x"], "x.md") });
    const form = document.querySelector<HTMLFormElement>(".note-import-form")!;
    fake.invokeCommand.mockResolvedValueOnce(queued("5"));
    form.requestSubmit();
    await settle();
    done("5", { Ok: manifest });
    await settle();
    fake.invokeCommand.mockResolvedValue(queued("6"));
    form.querySelector<HTMLButtonElement>(".palette-actions button[type=button]:not([hidden])")!.click();
    await settle();
    const job = fake.invokeCommand.mock.calls[0]![1]!.job;
    expect(fake.invokeCommand.mock.calls[fake.invokeCommand.mock.calls.length - 1]).toEqual(["import.cancel", { job }, "apply"]);
    expect(nameOf("6")).toBe("Pulizia dell'importazione lasciata a metà di «x.md»");
  });

  it("un job che fallisce lascia l'errore nella finestra, e un file troppo grande non parte", async () => {
    openNoteImport({}, host(), { file: new File(["x"], "x.bin") });
    const form = document.querySelector<HTMLFormElement>(".note-import-form")!;
    fake.invokeCommand.mockResolvedValueOnce(queued("8"));
    form.requestSubmit();
    await settle();
    done("8", { Err: { kind: "bad_args", message: "no importer for `x.bin`" } });
    await settle();
    expect(document.querySelector(".note-import-alert")!.textContent).toContain("no importer");

    document.body.replaceChildren();
    const big = new File(["x"], "grande.enex");
    Object.defineProperty(big, "size", { value: 65 * 1024 * 1024 });
    fake.invokeCommand.mockClear();
    openNoteImport({}, host(), { file: big });
    document.querySelector<HTMLFormElement>(".note-import-form")!.requestSubmit();
    await settle();
    expect(fake.invokeCommand).not.toHaveBeenCalled();
    expect(document.querySelector(".note-import-alert")!.textContent).toContain("grande.enex");
  });

  it("da Notion: il token si salva sulla macchina, e la richiesta porta soltanto l'id", async () => {
    state.commandSpecs = [{ id: "connector.token" } as never];
    const tokens = (saved: string[]): CommandOutcome =>
      ({ notify: saved.length > 0 ? "Token di Notion salvato su questa macchina." : null, effect: { kind: "custom", ns: "fub.connector.tokens", payload: { saved } }, undo: null, partial: null }) as unknown as CommandOutcome;
    fake.invokeCommand.mockImplementation((command) => {
      if (command === "connector.tokens") return Promise.resolve(tokens([]));
      if (command === "connector.token") return Promise.resolve(tokens(["notion"]));
      return Promise.resolve(queued("21"));
    });
    openNoteImport({}, host());
    await settle();
    const form = document.querySelector<HTMLFormElement>(".note-import-form")!;
    const kind = form.querySelector<HTMLSelectElement>("select")!;
    kind.value = "notion";
    kind.dispatchEvent(new Event("change"));
    expect(form.querySelector<HTMLElement>(".note-import-file")!.hidden).toBe(true);
    expect(form.querySelector<HTMLElement>(".note-import-remote")!.hidden).toBe(false);
    const id = form.querySelector<HTMLInputElement>(".note-import-remote input[type=text]")!;
    id.value = "https://www.notion.so/Diario-0123456789abcdef0123456789abcdef";

    // Senza token l'anteprima non parte e lo dice.
    form.requestSubmit();
    await settle();
    expect(fake.invokeCommand.mock.calls.some(([command]) => command === "import.prepare")).toBe(false);
    expect(document.querySelector(".note-import-alert")!.textContent).toContain("Notion");

    const secret = form.querySelector<HTMLInputElement>("input[type=password]")!;
    secret.value = "secret_abc";
    [...form.querySelectorAll<HTMLButtonElement>(".note-import-token-row button")].find((button) => !button.hidden)!.click();
    await settle();
    expect(fake.invokeCommand).toHaveBeenCalledWith("connector.token", { connector: "notion", token: "secret_abc" }, "apply");
    expect(secret.value).toBe("");
    expect(form.querySelector(".note-import-token-state")!.textContent).toContain("salvato");

    form.requestSubmit();
    await settle();
    const prepare = fake.invokeCommand.mock.calls.find(([command]) => command === "import.prepare")!;
    const request = JSON.parse(String(prepare[1]!.request_json));
    expect(request.options).toEqual({ page_id: "0123456789abcdef0123456789abcdef" });
    expect(JSON.parse(String(prepare[1]!.source_json))).toEqual({ name: "notion://0123456789abcdef0123456789abcdef", media_type: null, content: { kind: "bytes", value: [] } });
    expect(String(prepare[1]!.request_json)).not.toContain("secret_abc");
  });

  it("un archivio oltre le 10 000 voci entra in parti: una anteprima ciascuna, poi in ordine, e l'annullamento all'indietro", async () => {
    const items = Array.from({ length: 10_001 }, (_, index) => ({ name: `N/${index}.md`, body: new TextEncoder().encode(`# ${index}\n`) }));
    const file = new File([await zip(items)], "Export.zip", { type: "application/zip" });
    let next = 30;
    const prepared: string[] = [];
    fake.invokeCommand.mockImplementation((command, args) => {
      const id = String(next++);
      const job = String(args?.job ?? "");
      const answer =
        command === "import.prepare"
          ? { Ok: { preview: { mode: "preview", documents: [{ doc: `Import/${job}.md`, outcome: { kind: "created" }, entry: null }], log: [] }, losses: [] } }
          : command === "import.commit"
            ? { Ok: { mode: "apply", documents: [{ doc: `Import/${job}.md`, outcome: { kind: "created" }, entry: null }], log: [] } }
            : { Ok: { rolled_back: true } };
      if (command === "import.prepare") prepared.push(String(JSON.parse(String(args!.source_json)).name));
      setTimeout(() => done(id, answer), 0);
      return Promise.resolve(queued(id));
    });
    openNoteImport({ folder: "Import" }, host(), { file });
    const form = document.querySelector<HTMLFormElement>(".note-import-form")!;
    form.requestSubmit();
    for (let i = 0; i < 20 && prepared.length < 3; i++) await settle();
    await settle();
    expect(prepared).toEqual(["Export (parte 1 di 3).zip", "Export (parte 2 di 3).zip", "Export (parte 3 di 3).zip"]);
    expect(document.querySelector(".note-import-plan")!.textContent).toContain("Export.zip, in 3 parti");
    const jobs = fake.invokeCommand.mock.calls.filter(([command]) => command === "import.prepare").map(([, args]) => args!.job);

    form.requestSubmit();
    for (let i = 0; i < 20; i++) await settle();
    const commits = fake.invokeCommand.mock.calls.filter(([command]) => command === "import.commit").map(([, args]) => args!.job);
    expect(commits).toEqual(jobs);

    [...form.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Annulla l'import")!.click();
    for (let i = 0; i < 20; i++) await settle();
    const rollbacks = fake.invokeCommand.mock.calls.filter(([command]) => command === "import.rollback").map(([, args]) => args!.job);
    expect(rollbacks).toEqual([...jobs].reverse());
  });

  /// L'archivio di 10 001 voci si costruisce una volta sola per i test sulle
  /// tre parti.
  let bigArchive: Promise<File> | null = null;
  const archiveInThreeParts = (): Promise<File> => {
    bigArchive ??= zip(
      Array.from({ length: 10_001 }, (_, index) => ({ name: `N/${index}.md`, body: new TextEncoder().encode(`# ${index}\n`) })),
    ).then((bytes) => new File([bytes], "Export.zip", { type: "application/zip" }));
    return bigArchive;
  };

  /// Porta la finestra oltre l'anteprima delle tre parti e trattiene le
  /// risposte di `import.commit` perché il test le risolva una alla volta.
  async function stageThreeParts() {
    const file = await archiveInThreeParts();
    const uiHost = host();
    let next = 30;
    const jobs: string[] = [];
    const pending: Array<{ job: string; finish(result: unknown): void }> = [];
    fake.invokeCommand.mockImplementation((command, args) => {
      const id = String(next++);
      const job = String(args?.job ?? "");
      if (command === "import.prepare") {
        jobs.push(job);
        const answer = { Ok: { preview: { mode: "preview", documents: [{ doc: `Import/${job}.md`, outcome: { kind: "created" }, entry: null }], log: [] }, losses: [] } };
        setTimeout(() => done(id, answer), 0);
        return Promise.resolve(queued(id));
      }
      if (command === "import.commit") {
        pending.push({ job, finish: (result) => done(id, result) });
        return Promise.resolve(queued(id));
      }
      if (command === "import.rollback") {
        setTimeout(() => done(id, { Ok: { rolled_back: true } }), 0);
        return Promise.resolve(queued(id));
      }
      return Promise.resolve({ notify: null, effect: { kind: "done" }, undo: null, partial: null } as CommandOutcome);
    });
    openNoteImport({ folder: "Import" }, uiHost, { file });
    const form = document.querySelector<HTMLFormElement>(".note-import-form")!;
    form.requestSubmit();
    for (let i = 0; i < 20 && jobs.length < 3; i++) await settle();
    await settle();
    expect(jobs).toHaveLength(3);
    const okCommit = (job: string) => ({ Ok: { mode: "apply", documents: [{ doc: `Import/${job}.md`, outcome: { kind: "created" }, entry: null }], log: [] } });
    return { form, uiHost, jobs, pending, okCommit };
  }

  it("chiudere durante l'import lascia finire tutte le parti senza annullarle", async () => {
    const { form, uiHost, jobs, pending, okCommit } = await stageThreeParts();

    form.requestSubmit();
    await settle();
    expect(pending).toHaveLength(1);
    form.querySelector<HTMLButtonElement>(".palette-actions button[type=button]:not([hidden])")!.click();
    await settle();

    while (pending.length > 0) {
      const current = pending.shift()!;
      current.finish(okCommit(current.job));
      await settle();
    }

    const commits = fake.invokeCommand.mock.calls.filter(([command]) => command === "import.commit").map(([, args]) => args!.job);
    const cancels = fake.invokeCommand.mock.calls.filter(([command]) => command === "import.cancel").map(([, args]) => args!.job);
    expect(commits).toEqual(jobs);
    expect(cancels).toEqual([]);
    expect(uiHost.notify).toHaveBeenCalledWith("Note importate: 3.", "info");
  });

  it("chiudere durante l'import: se la seconda parte fallisce, la terza non entra e restano tolte la seconda e la terza", async () => {
    const { form, uiHost, jobs, pending, okCommit } = await stageThreeParts();

    form.requestSubmit();
    await settle();
    form.querySelector<HTMLButtonElement>(".palette-actions button[type=button]:not([hidden])")!.click();
    await settle();

    const first = pending.shift()!;
    first.finish(okCommit(first.job));
    await settle();

    const second = pending.shift();
    expect(second).toBeDefined();
    second!.finish({ Err: { kind: "io", message: "disco pieno" } });
    await settle();

    const commits = fake.invokeCommand.mock.calls.filter(([command]) => command === "import.commit").map(([, args]) => args!.job);
    const cancels = fake.invokeCommand.mock.calls.filter(([command]) => command === "import.cancel").map(([, args]) => args!.job);
    expect(commits).toEqual([jobs[0], jobs[1]]);
    expect(cancels).toEqual([jobs[1], jobs[2]]);
    expect(uiHost.notify).toHaveBeenCalledOnce();
    expect(uiHost.notify).toHaveBeenCalledWith(expect.stringContaining("disco pieno"), "guasto");
  });

  it("ripreso dopo un guasto, l'esito conta anche le parti entrate prima", async () => {
    const { form, uiHost, pending, okCommit } = await stageThreeParts();

    form.requestSubmit();
    await settle();
    const first = pending.shift()!;
    first.finish(okCommit(first.job));
    await settle();
    pending.shift()!.finish({ Err: { kind: "io", message: "disco pieno" } });
    await settle();

    form.requestSubmit();
    await settle();
    while (pending.length > 0) {
      const now = pending.shift()!;
      now.finish(okCommit(now.job));
      await settle();
    }
    expect(uiHost.notify).toHaveBeenCalledWith("Note importate: 3.", "info");
    expect(form.querySelectorAll(".note-import-doc")).toHaveLength(3);
  });

  it("annullata solo una parte, l'elenco e l'esito contano quelle rimaste", async () => {
    const { form, uiHost, jobs, pending, okCommit } = await stageThreeParts();
    form.requestSubmit();
    await settle();
    for (let i = 0; i < 2; i++) {
      const now = pending.shift()!;
      now.finish(okCommit(now.job));
      await settle();
    }
    pending.shift()!.finish({ Err: { kind: "io", message: "disco pieno" } });
    await settle();

    // La seconda si annulla, la prima no: la sua nota è cambiata.
    const before = fake.invokeCommand.getMockImplementation()!;
    let next = 90;
    fake.invokeCommand.mockImplementation((command, args) => {
      if (command !== "import.rollback") return before(command, args);
      const id = String(next++);
      const result = args?.job === jobs[1] ? { Ok: { rolled_back: true } } : { Err: { kind: "conflict", message: "modificata" } };
      setTimeout(() => done(id, result), 0);
      return Promise.resolve(queued(id));
    });
    [...form.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Annulla l'import")!.click();
    for (let i = 0; i < 4; i++) await settle();
    expect(form.querySelectorAll(".note-import-doc")).toHaveLength(1);

    form.requestSubmit();
    await settle();
    const last = pending.shift()!;
    last.finish(okCommit(last.job));
    await settle();
    expect(uiHost.notify).toHaveBeenCalledWith("Note importate: 2.", "info");
    expect(form.querySelectorAll(".note-import-doc")).toHaveLength(2);
  });

  it("annullato l'import, un campo compilato prima non tiene aperta la finestra", async () => {
    const { form, pending, okCommit } = await stageThreeParts();
    const folder = form.querySelector<HTMLInputElement>("input[type=text], input:not([type])")!;
    folder.value = "Archivio";
    folder.dispatchEvent(new InputEvent("input", { bubbles: true }));
    expect(fieldsHold()).toBe(true);
    form.requestSubmit();
    await settle();
    const first = pending.shift()!;
    first.finish(okCommit(first.job));
    await settle();
    pending.shift()!.finish({ Err: { kind: "io", message: "disco pieno" } });
    await settle();
    [...form.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Annulla l'import")!.click();
    for (let i = 0; i < 10; i++) await settle();
    expect(form.querySelector(".note-import-tally")).not.toBeNull();
    expect(fieldsHold()).toBe(false);
  });

  it("chiudere durante l'annullamento non toglie il suo esito", async () => {
    const { form, uiHost, pending, okCommit } = await stageThreeParts();
    form.requestSubmit();
    await settle();
    while (pending.length > 0) {
      const now = pending.shift()!;
      now.finish(okCommit(now.job));
      await settle();
    }
    [...form.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Annulla l'import")!.click();
    [...form.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Chiudi")!.click();
    for (let i = 0; i < 20; i++) await settle();
    expect(document.querySelector(".note-import")).toBeNull();
    expect(fake.invokeCommand.mock.calls.filter(([command]) => command === "import.rollback")).toHaveLength(3);
    expect(uiHost.notify).toHaveBeenLastCalledWith("Import annullato: i file sono tornati com'erano.", "info");
  });

  it("cambiare la cartella mentre le parti si leggono non divide l'importazione", async () => {
    const file = await archiveInThreeParts();
    const folders: string[] = [];
    let next = 60;
    openNoteImport({ folder: "Import" }, host(), { file });
    const field = [...document.querySelectorAll<HTMLInputElement>(".note-import-form input")].find((input) => input.value === "Import")!;
    fake.invokeCommand.mockImplementation((_command, args) => {
      const id = String(next++);
      folders.push(String(JSON.parse(String(args!.request_json)).folder));
      field.value = "Altrove";
      setTimeout(() => done(id, { Ok: { preview: { mode: "preview", documents: [], log: [] }, losses: [] } }), 0);
      return Promise.resolve(queued(id));
    });
    document.querySelector<HTMLFormElement>(".note-import-form")!.requestSubmit();
    for (let i = 0; i < 20 && folders.length < 3; i++) await settle();
    expect(folders).toEqual(["Import", "Import", "Import"]);
    // Chiusa qui: le parti rimaste si tolgono in questo test, non nel prossimo.
    [...document.querySelectorAll<HTMLButtonElement>(".note-import-form .palette-actions button")].find((button) => button.textContent === "Chiudi" || button.textContent === "Annulla")!.click();
    await settle();
  });

  it("a finestra aperta, dopo il fallimento della seconda parte «Annulla l'import» toglie la prima, scarta le altre e nasconde «Importa»", async () => {
    const { form, jobs, pending, okCommit } = await stageThreeParts();

    form.requestSubmit();
    await settle();
    const first = pending.shift()!;
    first.finish(okCommit(first.job));
    await settle();
    const second = pending.shift()!;
    second.finish({ Err: { kind: "io", message: "disco pieno" } });
    await settle();

    const undo = [...form.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Annulla l'import")!;
    expect(undo.hidden).toBe(false);
    undo.click();
    await settle();

    const rollbacks = fake.invokeCommand.mock.calls.filter(([command]) => command === "import.rollback").map(([, args]) => args!.job);
    const cancels = fake.invokeCommand.mock.calls.filter(([command]) => command === "import.cancel").map(([, args]) => args!.job);
    expect(rollbacks).toEqual([jobs[0]]);
    expect(cancels).toEqual([jobs[1], jobs[2]]);
    expect(form.querySelector<HTMLButtonElement>("button[type=submit]")!.hidden).toBe(true);
    const close = form.querySelector<HTMLButtonElement>(".palette-actions button[type=button]:not([hidden])")!;
    expect(close.textContent).toBe("Chiudi");
    close.click();
    await settle();
    expect(fake.invokeCommand.mock.calls.filter(([command]) => command === "import.cancel")).toHaveLength(2);
  });
});

/// Un rilascio di file come lo dà il browser: `types` con "Files", e le voci
/// del `DataTransfer` (una cartella è una voce coi suoi figli).
type Dropping = File | { readonly folder: string; readonly children: readonly Dropping[] };
function entryOf(node: Dropping): FileSystemEntry {
  if (node instanceof File) {
    return { name: node.name, isFile: true, isDirectory: false, file: (ok: (file: File) => void) => ok(node) } as unknown as FileSystemEntry;
  }
  const children = node.children.map(entryOf);
  return {
    name: node.folder,
    isFile: false,
    isDirectory: true,
    createReader: () => {
      let given = false;
      return {
        readEntries: (ok: (entries: FileSystemEntry[]) => void) => {
          ok(given ? [] : children);
          given = true;
        },
      };
    },
  } as unknown as FileSystemEntry;
}
function transfer(nodes: readonly Dropping[]): DataTransfer {
  return {
    types: ["Files"],
    dropEffect: "none",
    files: nodes.filter((node): node is File => node instanceof File),
    items: nodes.map((node) => ({ kind: "file", webkitGetAsEntry: () => entryOf(node) })),
  } as unknown as DataTransfer;
}
/// Un file rilasciato che si legge solo quando il test lo dice.
function slowDrop(name: string): { data: DataTransfer; give(): void; fail(): void } {
  const late = new File(["# x\n"], name);
  let ok!: (file: File) => void;
  let no!: (error: Error) => void;
  const entry = { name, isFile: true, isDirectory: false, file: (yes: typeof ok, not: typeof no) => { ok = yes; no = not; } };
  const data = { types: ["Files"], dropEffect: "none", files: [late], items: [{ kind: "file", webkitGetAsEntry: () => entry }] } as unknown as DataTransfer;
  return { data, give: () => ok(late), fail: () => no(new Error("illeggibile")) };
}
function drag(target: Element, type: string, data: DataTransfer): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", { value: data });
  target.dispatchEvent(event);
  return event;
}

describe("trascinare nella finestra «Importa note» (UX-314)", () => {
  beforeEach(() => {
    document.body.replaceChildren();
    fake.invokeCommand.mockReset();
  });

  it("un file sopra la finestra la accende come gli altri punti di rilascio, e al rilascio diventa la sorgente", async () => {
    openNoteImport({}, host());
    const box = document.querySelector<HTMLElement>(".note-import")!;
    const data = transfer([new File(["# Kant\n"], "Kant.md")]);
    expect(drag(box, "dragover", data).defaultPrevented).toBe(true);
    expect(box.dataset.dropHot).toBe("true");
    drag(box, "dragleave", data);
    expect(box.dataset.dropHot).toBeUndefined();

    drag(box, "dragover", data);
    expect(drag(box, "drop", data).defaultPrevented).toBe(true);
    expect(box.dataset.dropHot).toBeUndefined();
    await settle();
    expect(document.querySelector(".note-import-file-name")!.textContent).toContain("Kant.md");

    fake.invokeCommand.mockResolvedValueOnce(queued("1"));
    document.querySelector<HTMLFormElement>(".note-import-form")!.requestSubmit();
    await settle();
    expect(JSON.parse(String(fake.invokeCommand.mock.calls[0]![1]!.source_json)).name).toBe("Kant.md");
  });

  it("di due rilasci di fila vale l'ultimo, anche se il primo si legge dopo", async () => {
    openNoteImport({}, host());
    const box = document.querySelector<HTMLElement>(".note-import")!;
    const { data: slow, give } = slowDrop("Primo.md");
    drag(box, "drop", slow);
    drag(box, "drop", transfer([new File(["# Secondo\n"], "Secondo.md")]));
    await settle();
    give();
    await settle();
    expect(document.querySelector(".note-import-file-name")!.textContent).toContain("Secondo.md");
  });

  it("un file scelto col selettore vale più di un rilascio che si sta ancora leggendo", async () => {
    openNoteImport({}, host(), { pick: () => Promise.resolve(new File(["# Secondo\n"], "Secondo.md")) });
    const { data, give } = slowDrop("Primo.md");
    drag(document.querySelector<HTMLElement>(".note-import")!, "drop", data);
    document.querySelector<HTMLButtonElement>(".note-import-file button")!.click();
    await settle();
    give();
    await settle();
    expect(document.querySelector(".note-import-file-name")!.textContent).toContain("Secondo.md");
  });

  it("partita l'anteprima, né il selettore né un rilascio fallito toccano la finestra", async () => {
    let choose!: (file: File) => void;
    openNoteImport({}, host(), {
      file: new File(["# A\n"], "A.md"),
      pick: () => new Promise((resolve) => { choose = resolve; }),
    });
    const { data, fail } = slowDrop("Rotto.md");
    drag(document.querySelector<HTMLElement>(".note-import")!, "drop", data);
    document.querySelector<HTMLButtonElement>(".note-import-file button")!.click();
    fake.invokeCommand.mockResolvedValue(queued("1"));
    document.querySelector<HTMLFormElement>(".note-import-form")!.requestSubmit();
    await settle();
    choose(new File(["# B\n"], "B.md"));
    fail();
    await settle();
    expect(document.querySelector(".note-import-file-name")!.textContent).toContain("A.md");
    expect(document.querySelector(".note-import-alert")!.textContent).toBe("");
  });

  it("una cartella diventa uno ZIP col suo nome, senza i file nascosti; una vuota lo dice", async () => {
    const source = await droppedSource({
      files: [
        { path: "Export/b.md", file: new File(["b"], "b.md") },
        { path: "Export/.DS_Store", file: new File(["x"], ".DS_Store") },
        { path: "Export/__MACOSX/a.md", file: new File(["x"], "a.md") },
        { path: "Export/a.md", file: new File(["a"], "a.md") },
      ],
      folders: ["Export", "Export/__MACOSX"],
    });
    expect(source.name).toBe("Export.zip");
    expect((await readDirectory(source)).map((entry) => entry.name)).toEqual(["Export/a.md", "Export/b.md"]);

    openNoteImport({}, host());
    const box = document.querySelector<HTMLElement>(".note-import")!;
    drag(box, "drop", transfer([{ folder: "Vuota", children: [new File(["x"], ".nascosto")] }]));
    await settle();
    expect(document.querySelector(".note-import-alert")!.textContent).toBe("Nella cartella trascinata non c'è nessun file da importare.");
    expect(document.querySelector(".note-import-file-name")!.textContent).toContain("trascinarne");
  });

  it("una voce che non si legge ferma il rilascio coi suoi nomi, invece di entrare nell'archivio senza dirlo", async () => {
    const files = [{ path: "Export/a.md", file: new File(["a"], "a.md") }];
    await expect(droppedSource({ files, folders: ["Export"], unreadable: ["Export/b.md"] }))
      .rejects.toThrow("Fub non riesce a leggere «Export/b.md», quindi non ha importato niente");
    // Un file solo accanto a una voce illeggibile non passa per la scorciatoia.
    await expect(droppedSource({ files, folders: [], unreadable: ["c.md"] })).rejects.toThrow("«c.md»");
    // Oltre tre nomi, gli altri si contano.
    await expect(droppedSource({ files, folders: ["Export"], unreadable: ["Export/1", "Export/2", "Export/3", "Export/4", "Export/5"] }))
      .rejects.toThrow("«Export/1», «Export/2», «Export/3» e altri 2,");
    // Una voce nascosta non entrerebbe comunque: non ferma niente.
    expect((await droppedSource({ files, folders: ["Export"], unreadable: ["Export/.DS_Store"] })).name).toBe("Export.zip");
  });
});
