// @vitest-environment happy-dom
// Le regole del centro attività (§10.3): come un evento cambia l'elenco dei
// lavori, e quando l'elenco va **richiesto da capo**.
//
// La seconda metà è quella che non si vede provando l'app a mano, perché
// richiede che uno dei due freni del canale (decisione 0034) abbia buttato
// qualcosa — cioè un vault sotto carico. Qui è un caso di test.
import { describe, expect, it, vi } from "vitest";
import type { IndexResult, JobProgress, JobStatus, KernelEvent, KernelNotice } from "../host/contract";
import { openLifetime } from "../ui/lifetime";
import { enterVault, forwardNotice, leaveVault, onAnyEvent } from "../state/kernel";
import { apply, exportArtifacts, exportNotes, mountActivity, nameJob, noticeOf, labelOf, queuedJob, remember, showActivity, PAST_LIMIT, type JobRow, type Past } from "./activity";
import { api } from "../host/ipc";
import { emit, enterVaultVisit, state } from "../state/store";
import samples from "../__fixtures__/mirror-samples.json";
import { ARTIFACT_JOB } from "../ui/shell-ids.generated";
import { clearHistory, recentNotices } from "../ui/notify";
import { t } from "../i18n/strings";
import centres from "../theme/scrittoio/skin/centres.css?raw";

function notice(event: KernelEvent): KernelNotice {
  return { event, origin: { actor: { kind: "kernel" }, batch: null } };
}

const STARTED = notice({ type: "job_started", id: "7", job: "export" });

function step(id: string, done: number, total: number | null = 3, label: string | null = null) {
  return notice({ type: "job_progress", id, progress: { done, total, label } });
}

describe("l'elenco dei lavori in corso", () => {
  it("una riga compare quando il lavoro è accettato", () => {
    const { jobs, reconcile } = apply([], STARTED);
    expect(jobs).toEqual([{ id: "7", job: "export", progress: null }]);
    expect(reconcile).toBe(false);
  });

  it("il progresso sposta la riga, non ne aggiunge una", () => {
    const after = apply(apply([], STARTED).jobs, step("7", 2, 3, "nota 2"));
    expect(after.jobs).toHaveLength(1);
    expect(after.jobs[0].progress).toEqual({ done: 2, total: 3, label: "nota 2" });
    expect(labelOf(after.jobs[0]), "l'etichetta la dà il job quando c'è").toBe("nota 2");
  });

  it("finito vuol dire sparito", () => {
    const activeJobs = apply([], STARTED).jobs;
    const { jobs } = apply(activeJobs, notice({ type: "job_done", id: "7", job: "export", result: null }));
    expect(jobs).toEqual([]);
  });

  it("un progresso per un lavoro che non conosciamo fa **richiedere** l'elenco", () => {
    // È il caso che i freni del canale rendono possibile: `job_started` è
    // recuperabile, quindi si può essere perso. Inventare una riga col solo id
    // mostrerebbe un nome che non esiste.
    const { jobs, reconcile } = apply([], step("9", 1));
    expect(jobs).toEqual([]);
    expect(reconcile).toBe(true);
  });

  it("un overflow non svuota l'elenco: lo fa richiedere", () => {
    const activeJobs = apply([], STARTED).jobs;
    const { jobs, reconcile } = apply(activeJobs, notice({ type: "overflow", dropped: 300 }));
    expect(jobs, "buttare le righe direbbe che i lavori sono finiti").toEqual(activeJobs);
    expect(reconcile).toBe(true);
  });

  it("chiudere un vault porta via i suoi lavori, aprirne uno li fa richiedere", () => {
    const activeJobs = apply([], STARTED).jobs;
    expect(apply(activeJobs, notice({ type: "vault_closed", root: "/v" }))).toEqual({
      jobs: [],
      reconcile: false,
    });
    expect(apply(activeJobs, notice({ type: "vault_opened", root: "/v" }))).toEqual({
      jobs: [],
      reconcile: true,
    });
  });

  it("un avvio ripetuto non duplica la riga", () => {
    const oneStart = apply([], STARTED).jobs;
    expect(apply(oneStart, STARTED).jobs).toEqual(oneStart);
  });

  it("gli altri eventi non la riguardano", () => {
    const activeJobs = apply([], STARTED).jobs;
    const unchanged = apply(activeJobs, notice({ type: "index_updated" }));
    expect(unchanged).toEqual({ jobs: activeJobs, reconcile: false });
  });

  it("senza etichetta si mostra il nome dell'entry point", () => {
    const job: JobRow = { id: "1", job: "reindex", progress: { done: 4, total: null, label: null } };
    expect(labelOf(job)).toBe("reindex");
  });
});

describe("l'esito di un lavoro lungo", () => {
  it("si annuncia anche quando è andato bene", () => {
    const noticeResult = noticeOf(
      notice({ type: "job_done", id: "7", job: "export", result: { Ok: null } }),
    );
    expect(noticeResult).toMatchObject({ text: "export: finito.", tone: "info" });
  });

  it("un lavoro annullato non si dice finito", () => {
    const notice: KernelNotice = {
      event: { type: "job_done", id: "1", job: "export", result: { Err: { kind: "cancelled", message: "" } } },
    } as unknown as KernelNotice;
    expect(noticeOf(notice)).toMatchObject({ text: "export: annullato.", tone: "info" });
  });

  it("l'indice all'apertura del vault finisce in silenzio nello storico, ma un suo fallimento si dice", () => {
    const rows: JobRow[] = [{ id: "3", job: "vault.index", progress: { done: 22, total: 22, label: "Disegni/Disegno.svg" } }];
    const done = noticeOf(notice({ type: "job_done", id: "3", job: "vault.index", result: { Ok: null } }), rows);
    expect(done?.text).toBe("Indice aggiornato: 22 file");
    expect(done?.quiet).toBe(true);
    expect(noticeOf(notice({ type: "job_done", id: "4", job: "vault.index", result: { Ok: null } }), [])?.text).toBe("Indice aggiornato");
    const failed = noticeOf(notice({ type: "job_done", id: "3", job: "vault.index", result: { Err: { Io: "disco pieno" } } }), rows);
    expect(failed?.text).toBe("Apertura del vault: non riuscito. disco pieno");
  });

  it("nomina il lavoro con ciò che ha detto di sé, non col suo entry point", () => {
    const rows: JobRow[] = [{ id: "7", job: "export", progress: { done: 3, total: 3, label: "Esporta «Diario» in PDF" } }];
    const noticeResult = noticeOf(
      notice({ type: "job_done", id: "7", job: "export", result: { Ok: null } }),
      rows,
    );
    expect(noticeResult?.text).toBe("Esporta «Diario» in PDF: finito.");
  });

  it("quando fallisce dice **perché**, e con un altro tono", () => {
    const noticeResult = noticeOf(
      notice({
        type: "job_done",
        id: "7",
        job: "export",
        result: { Err: { Io: "disco pieno" } },
      }),
    );
    expect(noticeResult?.tone).toBe("guasto");
    expect(noticeResult?.text).toContain("disco pieno");
  });

  it("un errore senza dettaglio nomina almeno la sua specie", () => {
    const noticeResult = noticeOf(
      notice({ type: "job_done", id: "7", job: "export", result: { Err: { Cancelled: "" } } }),
    );
    expect(noticeResult?.text).toContain("Cancelled");
  });

  // IMP-130: una chiave che nessuno ha risolto si leggeva come la sigla
  // «bad_args». Il motivo lo risolve il kernel; se una chiave scappa lo
  // stesso, resta la frase della specie, mai la sigla né la chiave.
  it("un errore con una chiave non risolta dice la sua specie a parole", () => {
    const noticeResult = noticeOf(notice({
      type: "job_done", id: "7", job: "export",
      result: { Err: { kind: "bad_args", message: { key: "e_annotated_pdf_missing", args: [] } } },
    }));
    expect(noticeResult?.tone).toBe("guasto");
    expect(noticeResult?.text).toBe(`export: non riuscito. ${t("error.kind.bad_args")}`);
    expect(noticeResult?.text).not.toContain("bad_args");
    const empty = noticeOf(notice({
      type: "job_done", id: "7", job: "export", result: { Err: { kind: "bad_args", message: " " } },
    }));
    expect(empty?.text).toBe(`export: non riuscito. ${t("error.kind.bad_args")}`);
  });

  it("gli altri eventi non sono avvisi", () => {
    expect(noticeOf(STARTED)).toBeNull();
    expect(noticeOf(step("7", 1))).toBeNull();
  });
});

// Il job dei trasferimenti non sa in che lingua parla chi guarda: la sigla
// «import.transfer» e la frase «export» arrivavano così al centro attività.
describe("il nome di un lavoro di import o export", () => {
  const PANEL = `
    <button id="activity-button"></button>
    <section id="activity-panel" hidden><ul id="activity-list"></ul></section>
  `;
  const queued = (id: string) => ({
    notify: "export.run queued", undo: null, partial: null,
    effect: { kind: "custom", ns: "fub.transfer.queued", payload: { job_id: id, op: "export" } },
  }) as Parameters<typeof queuedJob>[0];
  const labels = () => [...document.querySelectorAll<HTMLElement>("#activity-list .activity-label")].map((el) => el.textContent);

  it("senza un nome dato, è quello del job nella lingua dell'interfaccia, mai la sigla", () => {
    const row: JobRow = { id: "9", job: ARTIFACT_JOB, progress: { done: 0, total: 2, label: "export" } };
    expect(labelOf(row)).toBe(t("activity.job.transfer"));
    expect(labelOf(row)).toBe("Importazione o esportazione");
    const done = noticeOf(notice({ type: "job_done", id: "9", job: ARTIFACT_JOB, result: { Ok: null } }));
    expect(done?.text).toBe("Importazione o esportazione: finito.");
    expect(done?.text).not.toContain(ARTIFACT_JOB);
  });

  it("col nome che gli dà chi l'ha chiesto, nella riga, nel suggerimento e nell'esito", () => {
    document.body.innerHTML = PANEL;
    vi.spyOn(api, "queryIndex").mockResolvedValue({ kind: "jobs", value: [] });
    const lifetime = openLifetime();
    try {
      mountActivity(lifetime);
      document.getElementById("activity-button")!.click();
      forwardNotice(notice({ type: "job_started", id: "11", job: ARTIFACT_JOB }));
      forwardNotice(notice({ type: "job_progress", id: "11", progress: { done: 0, total: 2, label: null } }));
      expect(labels()).toEqual(["Importazione o esportazione"]);
      expect(queuedJob(queued("11"))).toBe("11");
      nameJob("11", () => t("activity.job.export", { doc: "Rossi", what: "PDF" }));
      expect(labels()).toEqual(["Esportazione di «Rossi» come PDF"]);
      const label = document.querySelector<HTMLElement>("#activity-list .activity-label")!;
      expect(label.outerHTML).not.toContain(ARTIFACT_JOB);
      forwardNotice(notice({ type: "job_done", id: "11", job: ARTIFACT_JOB, result: { Ok: null } }));
      expect(labels()).toEqual(["Esportazione di «Rossi» come PDF: finito."]);
      expect(recentNotices().some((item) => item.text === "Esportazione di «Rossi» come PDF: finito.")).toBe(true);
    } finally {
      lifetime.close();
    }
  });

  it("un nome che arriva dopo l'esito ridice l'esito ricordato", () => {
    document.body.innerHTML = PANEL;
    vi.spyOn(api, "queryIndex").mockResolvedValue({ kind: "jobs", value: [] });
    const lifetime = openLifetime();
    try {
      mountActivity(lifetime);
      document.getElementById("activity-button")!.click();
      forwardNotice(notice({
        type: "job_done", id: "12", job: ARTIFACT_JOB,
        result: { Err: { kind: "bad_args", message: "Il PDF «a.pdf» non è nel vault." } },
      }));
      expect(labels()).toEqual(["Importazione o esportazione: non riuscito. Il PDF «a.pdf» non è nel vault."]);
      nameJob("12", () => t("activity.job.import", { name: "Diario.enex" }));
      expect(labels()).toEqual(["Importazione di «Diario.enex»: non riuscito. Il PDF «a.pdf» non è nel vault."]);
    } finally {
      lifetime.close();
    }
  });

  it("chi dice la fine del lavoro la dice a parole sue, coi suoi gesti, al posto dell'avviso generico", () => {
    document.body.innerHTML = PANEL;
    vi.spyOn(api, "queryIndex").mockResolvedValue({ kind: "jobs", value: [] });
    const lifetime = openLifetime();
    try {
      mountActivity(lifetime);
      clearHistory();
      const shown = vi.fn();
      nameJob("13", () => "PDF «Dune.pdf»", (end) => ({
        text: end.ok ? "salvato Dune.pdf" : `no: ${end.reason}`,
        tone: end.ok ? "info" : "guasto",
        actions: [{ label: "Mostra nella cartella", run: shown }],
      }));
      forwardNotice(notice({ type: "job_done", id: "13", job: "pdf.write_pages", result: { Ok: { path: "Dune.pdf" } } }));
      expect(recentNotices()[0]?.text).toBe("salvato Dune.pdf");
      expect(recentNotices().some((item) => item.text.includes("finito"))).toBe(false);
      const button = [...document.querySelectorAll<HTMLButtonElement>(".toast button")].find((node) => node.textContent === "Mostra nella cartella");
      button?.click();
      expect(shown).toHaveBeenCalledTimes(1);
      document.getElementById("activity-button")!.click();
      expect(labels()).toEqual(["salvato Dune.pdf"]);
    } finally {
      lifetime.close();
    }
  });

  it("un lavoro finito prima che si sappia il suo id ha lo stesso la fine detta da chi l'ha chiesto", () => {
    document.body.innerHTML = PANEL;
    vi.spyOn(api, "queryIndex").mockResolvedValue({ kind: "jobs", value: [] });
    const lifetime = openLifetime();
    try {
      mountActivity(lifetime);
      document.getElementById("activity-button")!.click();
      forwardNotice(notice({ type: "job_done", id: "14", job: "pdf.write_pages", result: { Err: { kind: "io", message: "disco pieno" } } }));
      nameJob("14", () => "PDF «Dune.pdf»", (end) => ({ text: `non scritto: ${end.reason}`, tone: "guasto" }));
      expect(recentNotices()[0]?.text).toBe("non scritto: disco pieno");
      expect(labels()).toEqual(["non scritto: disco pieno"]);
    } finally {
      lifetime.close();
    }
  });

  it("la fine ricordata per chi dà il nome dopo tiene l'esito, non i byte che il lavoro ha reso", () => {
    // Il reso di un export sono i byte del file: sedici fini ricordate
    // potevano tenere centinaia di MiB finché la pagina restava aperta.
    document.body.innerHTML = PANEL;
    vi.spyOn(api, "queryIndex").mockResolvedValue({ kind: "jobs", value: [] });
    const lifetime = openLifetime();
    try {
      mountActivity(lifetime);
      const bytes = new Array(1024).fill(7);
      forwardNotice(notice({ type: "job_done", id: "15", job: "pdf.write_pages", result: { Ok: { bytes } } }));
      let seen: unknown = null;
      nameJob("15", () => "PDF «Dune.pdf»", (end) => {
        seen = end;
        return { text: "salvato Dune.pdf", tone: "info" };
      });
      expect(seen).toEqual({ ok: true, cancelled: false, reason: "" });
      expect(recentNotices()[0]?.text).toBe("salvato Dune.pdf");
      // Gli avvisi del lavoro, invece, arrivano a chi ne dice la fine.
      const warnings = [{ avviso: "immagine_mancante", file: "mare.jpg" }];
      forwardNotice(notice({ type: "job_done", id: "16", job: "pdf.write_pages", result: { Ok: { bytes: 9, warnings } } }));
      nameJob("16", () => "PDF «Mare.pdf»", (end) => {
        seen = end;
        return null;
      });
      expect(seen).toEqual({ ok: true, cancelled: false, reason: "", warnings });
    } finally {
      lifetime.close();
    }
  });
});

describe("durata degli ascolti del centro attività", () => {
  it("smonta la sola registrazione generica rimossa, anche con lo stesso callback", () => {
    const seen: KernelNotice[] = [];
    const handler = (value: KernelNotice) => seen.push(value);
    const first = onAnyEvent(handler);
    const second = onAnyEvent(handler);

    second();
    forwardNotice(STARTED);
    expect(seen).toEqual([STARTED]);

    first();
    forwardNotice(STARTED);
    expect(seen).toEqual([STARTED]);
  });
});

describe("rimontaggio del centro attività", () => {
  it("dopo dispose e remount una notifica torna una sola volta", () => {
    document.body.innerHTML = `
      <button id="activity-button"></button>
      <section id="activity-panel" hidden><ul id="activity-list"></ul></section>
    `;

    const first = openLifetime();
    mountActivity(first);
    first.close();

    const second = openLifetime();
    mountActivity(second);
    forwardNotice(STARTED);

    expect(document.getElementById("activity-button")?.classList.contains("in-corso")).toBe(true);
    second.close();
  });
});

describe("lo storico del centro attività", () => {
  const item = (text: string): Past => ({ text, tone: "info", when: 1 });

  it("ricorda dal più recente e tiene solo gli ultimi", () => {
    let past: Past[] = [];
    for (let i = 0; i < PAST_LIMIT + 3; i += 1) past = remember(past, item(`lavoro ${i}`));
    expect(past).toHaveLength(PAST_LIMIT);
    expect(past[0]!.text).toBe(`lavoro ${PAST_LIMIT + 2}`);
  });

  it("un lavoro finito resta nell'elenco con il suo esito, fallito o riuscito", () => {
    document.body.innerHTML = `
      <button id="activity-button"></button>
      <section id="activity-panel" hidden><ul id="activity-list"></ul></section>
    `;
    vi.spyOn(api, "queryIndex").mockResolvedValue({ kind: "jobs", value: [] });
    const lifetime = openLifetime();
    try {
      mountActivity(lifetime);
      forwardNotice(notice({ type: "job_done", id: "1", job: "export", result: { Ok: null } }));
      forwardNotice(notice({
        type: "job_done", id: "2", job: "import",
        result: { Err: { kind: "io", message: "Disco pieno" } },
      }));
      document.getElementById("activity-button")!.click();
      const rows = [...document.querySelectorAll<HTMLElement>("#activity-list > li[data-tone]")];
      expect(rows.map((row) => row.dataset["tone"])).toEqual(["guasto", "info"]);
      expect(rows[0]!.textContent).toContain("Disco pieno");
    } finally {
      lifetime.close();
    }
  });
});

describe("la lista dopo una riconciliazione fallita (#237 R05)", () => {
  const PANEL = `
    <button id="activity-button"></button>
    <section id="activity-panel" hidden><ul id="activity-list"></ul></section>
  `;
  const FAILURE = { kind: "io", message: "Vault non raggiungibile" };
  const staleText = () => t("activity.stale", { reason: FAILURE.message });
  const listText = () => document.getElementById("activity-list")!.textContent ?? "";
  const retryButton = () =>
    [...document.querySelectorAll<HTMLButtonElement>("#activity-list button")]
      .find((button) => button.textContent === t("activity.retry"));

  it("senza una lista buona non dice «nessun lavoro»: dice che non lo sa", async () => {
    document.body.innerHTML = PANEL;
    const query = vi.spyOn(api, "queryIndex").mockRejectedValue(FAILURE);
    const lifetime = openLifetime();
    try {
      mountActivity(lifetime);
      // Il vault di un test prima non lascia lavori: si parte da una lista vuota.
      forwardNotice(notice({ type: "vault_closed", root: "/vecchio" }));
      document.getElementById("activity-button")!.click();
      await vi.waitFor(() => expect(listText()).toContain(staleText()));
      expect(listText()).not.toContain(t("activity.none"));
      expect(retryButton()).toBeDefined();
    } finally {
      lifetime.close();
      query.mockRestore();
    }
  });

  it("tiene la lista di prima, lo dice, e Riprova la richiede", async () => {
    document.body.innerHTML = PANEL;
    const query = vi.spyOn(api, "queryIndex").mockResolvedValue({
      kind: "jobs",
      value: [{ id: "7", job: "export", progress: null }],
    } as never);
    const lifetime = openLifetime();
    try {
      mountActivity(lifetime);
      forwardNotice(notice({ type: "vault_closed", root: "/vecchio" }));
      document.getElementById("activity-button")!.click();
      await vi.waitFor(() => expect(document.querySelectorAll("#activity-list .activity-row")).toHaveLength(1));

      // Un overflow chiede di riconciliare, e la domanda fallisce.
      query.mockRejectedValue(FAILURE);
      forwardNotice(notice({ type: "overflow", dropped: 3 }));
      await vi.waitFor(() => expect(listText()).toContain(staleText()));
      expect(document.querySelectorAll("#activity-list .activity-row")).toHaveLength(1);
      expect(listText()).toContain("export");

      // Riprova: la domanda va, e lo stato «non aggiornato» se ne va con lei.
      query.mockResolvedValue({ kind: "jobs", value: [] } as never);
      retryButton()!.click();
      await vi.waitFor(() => expect(listText()).not.toContain(staleText()));
      expect(document.querySelectorAll("#activity-list .activity-row")).toHaveLength(0);
      expect(listText()).toContain(t("activity.none"));
    } finally {
      lifetime.close();
      query.mockRestore();
    }
  });
});

describe("export artifacts from completed transfer jobs", () => {
  const complete = (artifact: unknown): KernelNotice =>
    notice({ type: "job_done", id: "9007199254740993", job: ARTIFACT_JOB,
      result: { Ok: { artifacts: [artifact], log: [] } } });
  it("reads the report exactly as Rust serializes it, and only from the transfer job", () => {
    const [report] = (samples as unknown as Record<string, unknown[]>).ExportReport;
    const done = (job: string) => notice({ type: "job_done", id: "3", job, result: { Ok: report } });
    expect(exportArtifacts(done(ARTIFACT_JOB))?.map((a) => a.content.kind)).toEqual(["bytes", "delivered"]);
    expect(exportArtifacts(done("export.run"))).toBeNull();
  });
  it("an export whose artifacts fail validation is reported, an import result is not", () => {
    document.body.innerHTML = `
      <button id="activity-button"></button>
      <section id="activity-panel" hidden><ul id="activity-list"></ul></section>
    `;
    vi.spyOn(api, "queryIndex").mockResolvedValue({ kind: "jobs", value: [] });
    const lifetime = openLifetime();
    mountActivity(lifetime);
    const invalid = () => recentNotices().filter((n) => n.text === t("activity.artifact_invalid")).length;
    clearHistory();
    forwardNotice(notice({ type: "job_done", id: "4", job: ARTIFACT_JOB,
      result: { Ok: { receipt: "r", log: [] } } }));
    expect(invalid()).toBe(0);
    forwardNotice(complete({ path: "../fuori.csv", media_type: "text/csv", content: { kind: "bytes", value: [1] } }));
    expect(invalid()).toBe(1);
    lifetime.close();
  });
  it("accepts only bounded byte artifacts and decimal-string delivered receipts", () => {
    expect(exportArtifacts(complete({
      path: "nested/export.csv", media_type: "text/csv",
      content: { kind: "bytes", value: [0, 255] },
    }))).toEqual([{ path: "nested/export.csv", media_type: "text/csv",
      content: { kind: "bytes", value: [0, 255] } }]);
    expect(exportArtifacts(complete({
      path: "nested/export.csv", media_type: "text/csv",
      content: { kind: "delivered", value: "9007199254740993" },
    }))?.[0]?.content).toEqual({ kind: "delivered", value: "9007199254740993" });
    expect(exportArtifacts(complete({
      path: "../outside.csv", media_type: "text/csv",
      content: { kind: "bytes", value: [1] },
    }))).toBeNull();
    expect(exportArtifacts(complete({
      path: "out.csv", media_type: "text/csv",
      content: { kind: "delivered", value: 9007199254740993 },
    }))).toBeNull();
  });

  it("offers Save only for bytes; native cancellation leaves bytes available and no success claim", async () => {
    document.body.innerHTML = `
      <button id="activity-button"></button>
      <section id="activity-panel" hidden><ul id="activity-list"></ul></section>
    `;
    const query = vi.spyOn(api, "queryIndex").mockResolvedValue({ kind: "jobs", value: [] });
    const save = vi.spyOn(api, "saveArtifact")
      .mockResolvedValueOnce({ status: "cancelled" })
      .mockResolvedValueOnce({ status: "saved", path: "/chosen/out.csv" });
    const lifetime = openLifetime();
    mountActivity(lifetime);
    forwardNotice(complete({
      path: "nested/out.csv", media_type: "text/csv",
      content: { kind: "bytes", value: [65, 66] },
    }));
    document.getElementById("activity-button")!.click();
    const saveButton = () => [...document.querySelectorAll<HTMLButtonElement>("#activity-list button")]
      .find((button) => button.textContent === "Salva…");
    saveButton()!.click();
    await vi.waitFor(() => expect(document.getElementById("activity-list")?.textContent).toContain("Salvataggio annullato"));
    expect(save).toHaveBeenCalledWith("out.csv", "text/csv", new Uint8Array([65, 66]));
    expect(document.getElementById("activity-list")?.textContent).not.toContain("Salvato:");
    saveButton()!.click();
    await vi.waitFor(() => expect(document.getElementById("activity-list")?.textContent).toContain("Salvato: /chosen/out.csv"));
    expect(saveButton()).toBeUndefined();
    lifetime.close();
    save.mockRestore();
    query.mockRestore();
  });

  it("la terza esportazione toglie prima quella già salvata, poi dice quale file non è stato salvato", async () => {
    document.body.innerHTML = `
      <button id="activity-button"></button>
      <section id="activity-panel" hidden><ul id="activity-list"></ul></section>
    `;
    const query = vi.spyOn(api, "queryIndex").mockResolvedValue({ kind: "jobs", value: [] });
    let saved: () => void = () => {};
    const save = vi.spyOn(api, "saveArtifact")
      .mockResolvedValueOnce({ status: "saved", path: "/scelta/due.csv" })
      .mockImplementationOnce(() => new Promise((resolve) => {
        saved = () => resolve({ status: "saved", path: "/scelta/uno.csv" });
      }));
    const lifetime = openLifetime();
    mountActivity(lifetime);
    clearHistory();
    const finish = (id: string, name: string) => forwardNotice(notice({ type: "job_done", id, job: ARTIFACT_JOB,
      result: { Ok: { artifacts: [{ path: name, media_type: "text/csv", content: { kind: "bytes", value: [1] } }], log: [] } } }));
    const text = () => document.getElementById("activity-list")!.textContent!;
    const saveButtons = () => [...document.querySelectorAll<HTMLButtonElement>("#activity-list button")]
      .filter((button) => button.textContent === "Salva…");
    const lost = () => recentNotices().map((each) => each.text).filter((each) => each.includes("non è stato salvato"));
    finish("21", "uno.csv");
    finish("22", "due.csv");
    document.getElementById("activity-button")!.click();
    await vi.waitFor(() => expect(saveButtons()).toHaveLength(2));
    const second = saveButtons().find((button) => button.closest("li")!.textContent!.includes("due.csv"))!;
    second.click();
    await vi.waitFor(() => expect(text()).toContain("/scelta/due.csv"));

    // «due» è salvata: va via lei, anche se «uno» è più vecchia.
    finish("23", "tre.csv");
    await vi.waitFor(() => expect(text()).toContain("tre.csv"));
    expect(text()).toContain("uno.csv");
    expect(text()).not.toContain("due.csv");
    expect(lost()).toEqual([]);

    // «uno» si sta salvando: resta, e di «tre» si dice che non è salvata.
    saveButtons().find((button) => button.closest("li")!.textContent!.includes("uno.csv"))!.click();
    finish("24", "quattro.csv");
    await vi.waitFor(() => expect(text()).toContain("quattro.csv"));
    expect(text()).not.toContain("tre.csv");
    expect(lost()).toHaveLength(1);
    expect(lost()[0]).toContain("tre.csv");
    saved();
    await vi.waitFor(() => expect(text()).toContain("/scelta/uno.csv"));

    // Con due esportazioni che si salvano insieme se ne tengono tre; alla fine
    // del salvataggio si torna a due, via quella appena salvata.
    let quattro: () => void = () => {};
    save.mockImplementationOnce(() => new Promise((resolve) => {
      quattro = () => resolve({ status: "saved", path: "/scelta/quattro.csv" });
    })).mockImplementationOnce(() => new Promise(() => {}));
    const pulsante = (file: string) => saveButtons().find((button) => button.closest("li")!.textContent!.includes(file))!;
    finish("25", "cinque.csv");
    await vi.waitFor(() => expect(text()).toContain("cinque.csv"));
    pulsante("quattro.csv").click();
    pulsante("cinque.csv").click();
    finish("26", "sei.csv");
    await vi.waitFor(() => expect(text()).toContain("sei.csv"));
    expect(text()).toContain("quattro.csv");
    quattro();
    await vi.waitFor(() => expect(text()).not.toContain("quattro.csv"));
    expect(text()).toContain("cinque.csv");
    expect(lost()).toHaveLength(1);
    lifetime.close();
    save.mockRestore();
    query.mockRestore();
  });

  it("offers Print for a PDF only: the system viewer opens it, and the bytes stay to be saved", async () => {
    document.body.innerHTML = `
      <button id="activity-button"></button>
      <section id="activity-panel" hidden><ul id="activity-list"></ul></section>
    `;
    const query = vi.spyOn(api, "queryIndex").mockResolvedValue({ kind: "jobs", value: [] });
    let opened: () => void = () => {};
    const print = vi.spyOn(api, "printArtifact")
      .mockImplementationOnce(() => new Promise((resolve) => { opened = () => resolve({ status: "opened" }); }))
      .mockResolvedValueOnce({ status: "no_viewer" })
      .mockResolvedValueOnce({ status: "unwritable", reason: "No space left on device" })
      .mockRejectedValueOnce({ kind: "bad_args", message: "invalid artifact media type" });
    const lifetime = openLifetime();
    mountActivity(lifetime);
    forwardNotice(notice({ type: "job_done", id: "11", job: ARTIFACT_JOB, result: { Ok: { artifacts: [
      { path: "disegni/Casa.pdf", media_type: "application/pdf", content: { kind: "bytes", value: [37, 80, 68, 70] } },
      { path: "disegni/Casa.png", media_type: "image/png", content: { kind: "bytes", value: [1] } },
    ], log: [] } } }));
    document.getElementById("activity-button")!.click();
    const list = () => document.getElementById("activity-list")!;
    const buttons = (label: string) => [...list().querySelectorAll<HTMLButtonElement>("button")].filter((button) => button.textContent === label);
    expect(buttons("Stampa…"), "soltanto il PDF").toHaveLength(1);
    expect(buttons("Salva…")).toHaveLength(2);
    buttons("Stampa…")[0]!.click();
    await vi.waitFor(() => expect(list().textContent).toContain("Apro il PDF nel lettore del sistema…"));
    expect(buttons("Stampa…")[0]!.disabled).toBe(true);
    expect(buttons("Salva…")[0]!.disabled, "niente salvataggio mentre si apre").toBe(true);
    expect(print).toHaveBeenCalledWith("Casa.pdf", "application/pdf", new Uint8Array([37, 80, 68, 70]));
    opened();
    await vi.waitFor(() => expect(list().textContent).toContain("Aperto nel lettore di PDF del sistema: stampalo da lì."));
    expect(buttons("Salva…")[0]!.disabled, "i byte restano").toBe(false);
    buttons("Stampa…")[0]!.click();
    await vi.waitFor(() => expect(list().textContent).toContain("Nessun programma del sistema apre i PDF: salvalo e stampalo da un lettore di PDF."));
    buttons("Stampa…")[0]!.click();
    await vi.waitFor(() => expect(list().textContent).toContain("Il PDF da stampare non si scrive nella cartella temporanea: No space left on device"));
    buttons("Stampa…")[0]!.click();
    await vi.waitFor(() => expect(list().textContent).toContain("Non aperto per la stampa: invalid artifact media type"));
    expect(buttons("Stampa…")[0]!.disabled).toBe(false);
    lifetime.close();
    print.mockRestore();
    query.mockRestore();
  });

  // IMP-129: «Salva…» e «Stampa…» erano due figli della riga nello stesso
  // posto della griglia (la colonna dell'azione), uno sopra l'altro, e il
  // clic su «Salva…» arrivava a «Stampa…». Ora stanno in un gruppo in fila,
  // che occupa da solo il posto delle azioni.
  it("keeps Save and Print side by side in one group, each doing its own action", async () => {
    document.body.innerHTML = `
      <button id="activity-button"></button>
      <section id="activity-panel" hidden><ul id="activity-list"></ul></section>
    `;
    const query = vi.spyOn(api, "queryIndex").mockResolvedValue({ kind: "jobs", value: [] });
    const save = vi.spyOn(api, "saveArtifact").mockResolvedValue({ status: "cancelled" });
    const print = vi.spyOn(api, "printArtifact").mockResolvedValue({ status: "opened" });
    const lifetime = openLifetime();
    mountActivity(lifetime);
    forwardNotice(complete({
      path: "atti/Lungo (annotated).pdf", media_type: "application/pdf",
      content: { kind: "bytes", value: [37, 80, 68, 70] },
    }));
    document.getElementById("activity-button")!.click();
    const row = document.querySelector<HTMLElement>("#activity-list > .activity-row")!;
    expect(row.querySelectorAll(":scope > .link-button"), "nessun pulsante nel posto dell'azione dei lavori").toHaveLength(0);
    const group = row.querySelector<HTMLElement>(":scope > .activity-actions")!;
    expect([...group.children].map((child) => child.textContent)).toEqual(["Salva…", "Stampa…"]);
    (group.children[0] as HTMLButtonElement).click();
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(print, "il clic su «Salva…» non stampa").not.toHaveBeenCalled();
    lifetime.close();
    save.mockRestore();
    print.mockRestore();
    query.mockRestore();
  });

  it("the skin gives the group the whole place of the actions, in a row", () => {
    const actions = declarations(centres, ".activity-actions");
    expect(actions["grid-column"]).toBe("2 / -1");
    expect(actions["grid-row"]).toBe("1");
    expect(actions.display).toBe("flex");
    // Il posto dell'azione dei lavori in corso resta uno: chi ci mettesse due
    // pulsanti li rimetterebbe uno sopra l'altro.
    expect(declarations(centres, ".activity-row > .link-button")["grid-column"]).toBe("3");
  });
});

/// Le dichiarazioni della regola il cui selettore è esattamente `selector`.
function declarations(css: string, selector: string): Record<string, string> {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const out: Record<string, string> = {};
  for (const rule of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!rule[1]!.split(",").some((each) => each.trim() === selector)) continue;
    for (const line of rule[2]!.split(";")) {
      const [name, ...value] = line.split(":");
      if (name && value.length > 0) out[name.trim()] = value.join(":").trim();
    }
  }
  return out;
}

describe("the notes of an export report", () => {
  const PNG = { path: "casa.png", media_type: "image/png", content: { kind: "bytes", value: [1] } };
  const done = (id: string, artifacts: unknown[], log: unknown): KernelNotice =>
    notice({ type: "job_done", id, job: ARTIFACT_JOB, result: { Ok: { artifacts, log } } });

  it("keeps the notes that read as notes, trimmed and bounded", () => {
    const long = "x".repeat(400);
    expect(exportNotes(done("1", [PNG], [
      { level: "warning", message: "  La misura esce ridotta.  ", entry: "casa.svg" },
      { level: "info", message: "ok", entry: null },
      { level: "debug", message: "no" },
      { level: "error", message: "   " },
      { level: "error", message: 3 },
      null,
      { level: "error", message: long, entry: 7 },
    ]))).toEqual([
      { level: "warning", message: "La misura esce ridotta.", entry: "casa.svg" },
      { level: "info", message: "ok", entry: null },
      { level: "error", message: `${"x".repeat(299)}…`, entry: null },
    ]);
    const many = Array.from({ length: 20 }, (_, index) => ({ level: "info", message: `nota ${index}`, entry: null }));
    expect(exportNotes(done("2", [PNG], many))).toHaveLength(8);
    expect(exportNotes(done("3", [PNG], "rotto"))).toEqual([]);
    expect(exportNotes(notice({ type: "job_done", id: "4", job: "export.run", result: { Ok: { artifacts: [], log: many } } }))).toEqual([]);
  });

  /// La frase arriva come chiave con i suoi argomenti: senza, il pannello
  /// mostrava il ripiego inglese anche con l'interfaccia in italiano.
  const LIMIT = { key: "transfer.limit.reached", args: [{ name: "limit", value: { kind: "int", value: 2 } }] };

  it("keeps the phrase of a note, and drops one that is not a phrase", () => {
    const said = (text: unknown) =>
      exportNotes(done("7", [PNG], [{ level: "warning", message: "fallback", entry: null, text }]))[0]!;
    expect(said(LIMIT).text).toEqual(LIMIT);
    expect(said({ key: "a.b" }).text).toEqual({ key: "a.b", args: [] });
    for (const broken of [
      null, "a.b", { key: 3 }, { key: "" }, { key: "k".repeat(201) },
      { key: "a.b", args: "no" },
      { key: "a.b", args: [null] },
      { key: "a.b", args: [{ name: 1, value: { kind: "int", value: 2 } }] },
      { key: "a.b", args: [{ name: "n", value: { kind: "html", value: "x" } }] },
      { key: "a.b", args: [{ name: "n", value: { kind: "text", value: {} } }] },
      { key: "a.b", args: Array.from({ length: 33 }, () => LIMIT.args[0]) },
    ]) {
      expect(said(broken), JSON.stringify(broken)).toEqual({ level: "warning", message: "fallback", entry: null });
    }
  });

  it("says a note in the language of the interface, and keeps it short", () => {
    document.body.innerHTML = `
      <button id="activity-button"></button>
      <section id="activity-panel" hidden><ul id="activity-list"></ul></section>
    `;
    const query = vi.spyOn(api, "queryIndex").mockResolvedValue({ kind: "jobs", value: [] });
    const lifetime = openLifetime();
    mountActivity(lifetime);
    const long = { ...LIMIT, args: [{ name: "limit", value: { kind: "text", value: "9".repeat(900) } }] };
    forwardNotice(done("8", [PNG], [
      { level: "warning", message: "The import stopped", entry: null, text: LIMIT },
      { level: "info", message: "The import stopped", entry: null, text: long },
    ]));
    document.getElementById("activity-button")!.click();
    const texts = [...document.querySelectorAll("#activity-list li")].map((row) => row.textContent ?? "");
    expect(texts.filter((text) => text.includes("The import stopped"))).toEqual([]);
    expect(texts.some((text) => /^Attenzione: .*\b2\b/.test(text))).toBe(true);
    const cut = texts.find((text) => text.includes("999"))!;
    expect(cut).toHaveLength(300);
    expect(cut.endsWith("…")).toBe(true);
    lifetime.close();
    query.mockRestore();
  });

  it("shows them under the files, warnings and errors in words too, even with no file", () => {
    document.body.innerHTML = `
      <button id="activity-button"></button>
      <section id="activity-panel" hidden><ul id="activity-list"></ul></section>
    `;
    const query = vi.spyOn(api, "queryIndex").mockResolvedValue({ kind: "jobs", value: [] });
    const lifetime = openLifetime();
    mountActivity(lifetime);
    forwardNotice(done("5", [PNG], [
      { level: "info", message: "Due pagine.", entry: null },
      { level: "warning", message: "Il carattere Comic Sans manca: esce in Inter.", entry: null },
    ]));
    forwardNotice(done("6", [], [{ level: "error", message: "La tavola b9 non c'è.", entry: null }]));
    document.getElementById("activity-button")!.click();
    const rows = [...document.querySelectorAll<HTMLLIElement>("#activity-list li")];
    const texts = rows.map((row) => row.textContent ?? "");
    const info = texts.indexOf("Due pagine.");
    expect(info).toBeGreaterThan(texts.findIndex((text) => text.includes("casa.png")));
    expect(rows[info]!.className).toBe("muted");
    expect(texts).toContain("Attenzione: Il carattere Comic Sans manca: esce in Inter.");
    expect(texts).toContain("Errore: La tavola b9 non c'è.");
    lifetime.close();
    query.mockRestore();
  });
});

describe("fermare un lavoro (FUB-001)", () => {
  /// Il job gira nel vault in cui è nato, e `cancel_job` senza il nome cerca fra
  /// i lavori del vault **corrente**: dopo aver aperto un altro vault «Ferma»
  /// direbbe di non conoscerlo, o fermerebbe un lavoro omonimo. La richiesta
  /// nomina il vault aperto dalla shell.
  it("cancelJob nomina il vault aperto", async () => {
    document.body.innerHTML = `
      <button id="activity-button"></button>
      <section id="activity-panel" hidden><ul id="activity-list"></ul></section>
    `;
    state.vaultRoot = "/a";
    const cancel = vi.spyOn(api, "cancelJob").mockResolvedValue();
    vi.spyOn(api, "queryIndex").mockResolvedValue({
      kind: "jobs",
      value: [{ id: "7", job: "export", progress: null }],
    } as never);
    const lifetime = openLifetime();
    mountActivity(lifetime);
    forwardNotice(STARTED);
    document.getElementById("activity-button")!.click();
    await vi.waitFor(() =>
      expect(document.querySelector("#activity-list .link-button")).not.toBeNull(),
    );

    document.querySelector<HTMLButtonElement>("#activity-list .link-button")!.click();
    await vi.waitFor(() => expect(cancel).toHaveBeenCalledTimes(1));
    expect(cancel).toHaveBeenCalledWith("7", "/a");

    state.vaultRoot = "";
    lifetime.close();
  });
});

describe("fermare un lavoro (FUB-001)", () => {
  /// Il job gira nel vault in cui è nato, e `cancel_job` senza il nome cerca fra
  /// i lavori del vault **corrente**: dopo aver aperto un altro vault «Ferma»
  /// direbbe di non conoscerlo, o fermerebbe un lavoro omonimo. La richiesta
  /// nomina il vault aperto dalla shell.
  it("cancelJob nomina il vault aperto", async () => {
    document.body.innerHTML = `
      <button id="activity-button"></button>
      <section id="activity-panel" hidden><ul id="activity-list"></ul></section>
    `;
    state.vaultRoot = "/a";
    const cancel = vi.spyOn(api, "cancelJob").mockResolvedValue();
    vi.spyOn(api, "queryIndex").mockResolvedValue({
      kind: "jobs",
      value: [{ id: "7", job: "export", progress: null }],
    } as never);
    const lifetime = openLifetime();
    mountActivity(lifetime);
    forwardNotice(STARTED);
    document.getElementById("activity-button")!.click();
    await vi.waitFor(() =>
      expect(document.querySelector("#activity-list .link-button")).not.toBeNull(),
    );

    document.querySelector<HTMLButtonElement>("#activity-list .link-button")!.click();
    await vi.waitFor(() => expect(cancel).toHaveBeenCalledTimes(1));
    expect(cancel).toHaveBeenCalledWith("7", "/a");

    state.vaultRoot = "";
    lifetime.close();
  });
});

// UX-202, UX-206: come il centro avvisi, il centro attività chiuso con Esc
// rende il fuoco a chi l'ha aperto: il pulsante da tastiera, il testo dove si
// scriveva se lo si è aperto col clic.
describe("il ritorno del fuoco dal centro attività", () => {
  function open(how: "puntatore" | "tastiera") {
    document.body.innerHTML = `
      <div id="testo" tabindex="0" contenteditable="true"></div>
      <button id="activity-button"></button>
      <section id="activity-panel" hidden><button id="activity-close"></button><ul id="activity-list"></ul></section>
    `;
    const query = vi.spyOn(api, "queryIndex").mockResolvedValue({ kind: "jobs", value: [] } as never);
    const lifetime = openLifetime();
    mountActivity(lifetime);
    const text = document.getElementById("testo")!;
    const button = document.getElementById("activity-button")!;
    text.focus();
    button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    // Il browser dà il fuoco al pulsante premuto prima del clic.
    button.focus();
    if (how === "tastiera") button.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    button.click();
    const panel = document.getElementById("activity-panel")!;
    expect(panel.contains(document.activeElement), "aperto, il fuoco è nel pannello").toBe(true);
    (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    return { text, button, done: () => (lifetime.close(), query.mockRestore()) };
  }

  it("aperto da tastiera, Esc torna al pulsante", () => {
    const { button, done } = open("tastiera");
    expect(document.activeElement).toBe(button);
    done();
  });

  it("aperto col puntatore, Esc torna dove si scriveva", () => {
    const { text, done } = open("puntatore");
    expect(document.activeElement).toBe(text);
    done();
  });

  it("un totale di zero è una misura che manca: la barra della riga gira, senza «0 / 0»", async () => {
    document.body.innerHTML = `<button id="activity-button"></button><section id="activity-panel" hidden><ul id="activity-list"></ul></section>`;
    const query = vi.spyOn(api, "queryIndex").mockResolvedValue({ kind: "jobs", value: [] });
    const lifetime = openLifetime();
    mountActivity(lifetime);
    showActivity();
    await new Promise((done) => setTimeout(done, 0));
    forwardNotice(notice({ type: "job_started", id: "j0", job: "index.rebuild" }));
    forwardNotice(notice({ type: "job_progress", id: "j0", progress: { done: 0, total: 0, label: null } }));
    const row = document.querySelector("#activity-list .activity-row")!;
    expect(row.querySelector("progress")!.hasAttribute("value")).toBe(false);
    expect(row.textContent).not.toContain("0 / 0");
    lifetime.close();
    query.mockRestore();
  });

  it("l'anello della campanella segue i lavori con misura e gira per quelli senza misura (T13)", () => {
    document.body.innerHTML = `<button id="notify-button" class="titlebar-btn status-notice" data-n="0"></button><section id="notify-panel" hidden><ul id="notify-list"></ul></section>`;
    const query = vi.spyOn(api, "queryIndex").mockResolvedValue({ kind: "jobs", value: [] });
    const lifetime = openLifetime();
    mountActivity(lifetime);
    const bell = document.getElementById("notify-button")!;
    // Lavoro senza misura: anello indeterminato (`data-at="ind"`).
    forwardNotice(notice({ type: "job_started", id: "j1", job: "index.rebuild" }));
    expect(bell.dataset.at).toBe("ind");
    expect(bell.querySelector(".at-ring .at-bar")).not.toBeNull();
    // Arriva il progresso con totale: anello determinato (`data-at="det"`).
    forwardNotice(notice({ type: "job_progress", id: "j1", progress: { done: 50, total: 100, label: null } }));
    expect(bell.dataset.at).toBe("det");
    expect(bell.querySelector<SVGElement>(".at-ring .at-bar")?.style.strokeDasharray).toBe("50.0 100");
    // Finito il lavoro: l'anello sparisce.
    forwardNotice(notice({ type: "job_done", id: "j1", job: "index.rebuild", result: { Ok: {} } }));
    expect(bell.dataset.at).toBeUndefined();
    expect(bell.querySelector(".at-ring")).toBeNull();
    lifetime.close();
    query.mockRestore();
  });
});

describe("riconciliazione e cambio vault del centro attività", () => {
  const PANEL = `
    <button id="activity-button"></button>
    <section id="activity-panel" hidden><ul id="activity-list"></ul></section>
  `;
  const FAILURE = { kind: "io", message: "Vault non raggiungibile" };
  const staleText = () => t("activity.stale", { reason: FAILURE.message });
  const listText = () => document.getElementById("activity-list")!.textContent ?? "";
  // Solo le righe dei lavori in corso: lo storico porta `data-tone`.
  const activeLabels = () =>
    [...document.querySelectorAll<HTMLElement>("#activity-list > .activity-row:not([data-tone]) .activity-label")]
      .map((el) => el.textContent);
  const retryButton = () =>
    [...document.querySelectorAll<HTMLButtonElement>("#activity-list button")]
      .find((button) => button.textContent === t("activity.retry"));
  const job = (id: string, name: string, progress: JobProgress | null = null): JobStatus => ({
    id,
    job: name,
    plugin: "core",
    since: 0,
    progress,
  });
  const jobsResult = (value: JobStatus[]): IndexResult => ({ kind: "jobs", value });

  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

  it("vault_closed di un altro vault non svuota i lavori del vault aperto", () => {
    document.body.innerHTML = PANEL;
    const query = vi.spyOn(api, "queryIndex").mockImplementation(() => deferred<IndexResult>().promise);
    const previousVault = state.vaultRoot;
    state.vaultRoot = "/B";
    const lifetime = openLifetime();
    try {
      mountActivity(lifetime);
      document.getElementById("activity-button")!.click();
      forwardNotice(notice({ type: "job_started", id: "1", job: "index.b" }));
      expect(activeLabels()).toEqual(["index.b"]);

      forwardNotice(notice({ type: "vault_closed", root: "/A" }));
      expect(activeLabels()).toEqual(["index.b"]);

      forwardNotice(notice({ type: "vault_closed", root: "/B" }));
      expect(activeLabels()).toEqual([]);
    } finally {
      state.vaultRoot = previousVault;
      lifetime.close();
      query.mockRestore();
    }
  });

  it("passando ad altro vault, la chiusura di quello lasciato non svuota i lavori del nuovo, e l'elenco è il suo", async () => {
    document.body.innerHTML = PANEL;
    const previousVault = state.vaultRoot;
    state.vaultRoot = "/A";
    const query = vi.spyOn(api, "queryIndex").mockImplementation(async () =>
      jobsResult(state.vaultRoot === "/A" ? [job("9", "export.a")] : [job("1", "index.b")]));
    const lifetime = openLifetime();
    try {
      mountActivity(lifetime);
      document.getElementById("activity-button")!.click();
      await flush();
      expect(activeLabels()).toEqual(["export.a"]);
      // L'ordine vero di un cambio: B si apre, parte il suo indice, la finestra
      // lascia A, A si chiude, e solo allora la finestra è in B.
      enterVault("/B");
      forwardNotice(notice({ type: "vault_opened", root: "/B" }));
      forwardNotice(notice({ type: "job_started", id: "1", job: "index.b" }));
      leaveVault("/A");
      forwardNotice(notice({ type: "vault_closed", root: "/A" }));
      expect(activeLabels()).toContain("index.b");
      await flush();
      enterVaultVisit("/B");
      emit("vault", "/B");
      await flush();
      expect(activeLabels()).toEqual(["index.b"]);
    } finally {
      enterVault("/A");
      state.vaultRoot = previousVault;
      lifetime.close();
      query.mockRestore();
    }
  });

  it("entrando in un vault di cui non si è ancora saputa l'apertura, l'elenco lo chiede solo l'annuncio", async () => {
    document.body.innerHTML = PANEL;
    const previousVault = state.vaultRoot;
    state.vaultRoot = "";
    const query = vi.spyOn(api, "queryIndex").mockImplementation(async () => jobsResult([job("1", "index.b")]));
    const lifetime = openLifetime();
    try {
      mountActivity(lifetime);
      enterVaultVisit("/B");
      emit("vault", "/B");
      await flush();
      expect(query).not.toHaveBeenCalled();
      forwardNotice(notice({ type: "vault_opened", root: "/B" }));
      await flush();
      expect(query).toHaveBeenCalledTimes(1);
    } finally {
      state.vaultRoot = previousVault;
      lifetime.close();
      query.mockRestore();
    }
  });

  it("una risposta tardiva dopo vault_closed del vault aperto non riporta i suoi lavori", async () => {
    document.body.innerHTML = PANEL;
    const pending = deferred<IndexResult>();
    const query = vi.spyOn(api, "queryIndex").mockImplementation(() => pending.promise);
    const previousVault = state.vaultRoot;
    state.vaultRoot = "/B";
    const lifetime = openLifetime();
    try {
      mountActivity(lifetime);
      document.getElementById("activity-button")!.click();
      forwardNotice(notice({ type: "vault_closed", root: "/B" }));

      pending.resolve(jobsResult([job("7", "export")]));
      await flush();

      expect(activeLabels()).toEqual([]);
      expect(listText()).toContain(t("activity.none"));
    } finally {
      state.vaultRoot = previousVault;
      lifetime.close();
      query.mockRestore();
    }
  });

  it("un rifiuto tardivo dopo vault_closed del vault aperto non mostra l'avviso non aggiornato", async () => {
    document.body.innerHTML = PANEL;
    const pending = deferred<IndexResult>();
    const query = vi.spyOn(api, "queryIndex").mockImplementation(() => pending.promise);
    const previousVault = state.vaultRoot;
    state.vaultRoot = "/B";
    const lifetime = openLifetime();
    try {
      mountActivity(lifetime);
      document.getElementById("activity-button")!.click();
      forwardNotice(notice({ type: "vault_closed", root: "/B" }));

      pending.reject(FAILURE);
      await flush();

      expect(listText()).not.toContain(staleText());
      expect(retryButton()).toBeUndefined();
      expect(listText()).toContain(t("activity.none"));
    } finally {
      state.vaultRoot = previousVault;
      lifetime.close();
      query.mockRestore();
    }
  });

  it("risposta o rifiuto tardivo dopo lo smontaggio non lascia lavori né avvisi", async () => {
    document.body.innerHTML = PANEL;
    const firstPending = deferred<IndexResult>();
    const secondPending = deferred<IndexResult>();
    const thirdPending = deferred<IndexResult>();
    const query = vi.spyOn(api, "queryIndex")
      .mockImplementationOnce(() => firstPending.promise)
      .mockImplementationOnce(() => secondPending.promise)
      .mockImplementationOnce(() => thirdPending.promise);
    const first = openLifetime();
    const second = openLifetime();
    const third = openLifetime();
    try {
      mountActivity(first);
      document.getElementById("activity-button")!.click();
      first.close();

      firstPending.resolve(jobsResult([job("7", "export")]));
      await flush();
      expect(document.getElementById("activity-button")!.classList.contains("in-corso")).toBe(false);

      // Rimontare con la nuova query ancora in attesa non eredita la vecchia risposta.
      mountActivity(second);
      document.getElementById("activity-button")!.click();
      expect(activeLabels()).toEqual([]);
      expect(listText()).not.toContain(staleText());
      second.close();

      secondPending.reject(FAILURE);
      await flush();

      mountActivity(third);
      document.getElementById("activity-button")!.click();
      expect(listText()).not.toContain(staleText());
      expect(retryButton()).toBeUndefined();
    } finally {
      first.close();
      second.close();
      third.close();
      query.mockRestore();
    }
  });

  it("un job_done arrivato durante la query toglie quel lavoro dalla risposta", async () => {
    document.body.innerHTML = PANEL;
    const pending = deferred<IndexResult>();
    const query = vi.spyOn(api, "queryIndex").mockImplementation(() => pending.promise);
    const lifetime = openLifetime();
    try {
      mountActivity(lifetime);
      document.getElementById("activity-button")!.click();
      forwardNotice(notice({ type: "job_done", id: "7", job: "export", result: { Ok: null } }));

      pending.resolve(jobsResult([job("7", "export"), job("8", "import")]));
      await flush();

      expect(activeLabels()).toEqual(["import"]);
    } finally {
      lifetime.close();
      query.mockRestore();
    }
  });

  it("un job_started arrivato durante la query resta una volta anche se manca nella risposta", async () => {
    document.body.innerHTML = PANEL;
    const pending = deferred<IndexResult>();
    const query = vi.spyOn(api, "queryIndex").mockImplementation(() => pending.promise);
    const lifetime = openLifetime();
    try {
      mountActivity(lifetime);
      document.getElementById("activity-button")!.click();
      forwardNotice(notice({ type: "job_started", id: "9", job: "nuovo" }));

      pending.resolve(jobsResult([job("8", "vecchio")]));
      await flush();

      expect(activeLabels()).toEqual(["vecchio", "nuovo"]);
    } finally {
      lifetime.close();
      query.mockRestore();
    }
  });

  it("un lavoro sia negli eventi in attesa sia nella risposta non si duplica e tiene l'avanzamento dell'evento", async () => {
    document.body.innerHTML = PANEL;
    const pending = deferred<IndexResult>();
    const query = vi.spyOn(api, "queryIndex").mockImplementation(() => pending.promise);
    const lifetime = openLifetime();
    try {
      mountActivity(lifetime);
      document.getElementById("activity-button")!.click();
      forwardNotice(notice({ type: "job_started", id: "9", job: "export" }));
      forwardNotice(step("9", 3, 4, "pagina 3"));

      pending.resolve(jobsResult([job("9", "export", { done: 1, total: 4, label: "pagina 1" })]));
      await flush();

      expect(activeLabels()).toEqual(["pagina 3"]);
      const progress = document.querySelector<HTMLProgressElement>("#activity-list > .activity-row:not([data-tone]) progress");
      expect(progress?.value).toBe(3);
      expect(progress?.max).toBe(4);
    } finally {
      lifetime.close();
      query.mockRestore();
    }
  });

  it("un evento generico non cancella l'avviso non aggiornato: sparisce solo quando Riprova riesce", async () => {
    document.body.innerHTML = PANEL;
    const query = vi.spyOn(api, "queryIndex").mockRejectedValueOnce(FAILURE);
    const lifetime = openLifetime();
    try {
      mountActivity(lifetime);
      document.getElementById("activity-button")!.click();
      await vi.waitFor(() => expect(listText()).toContain(staleText()));
      expect(retryButton()).toBeDefined();

      forwardNotice(notice({ type: "index_updated" }));
      expect(listText()).toContain(staleText());
      expect(retryButton()).toBeDefined();

      const retry = deferred<IndexResult>();
      query.mockImplementationOnce(() => retry.promise);
      retryButton()!.click();
      expect(listText()).toContain(staleText());

      retry.resolve(jobsResult([]));
      await vi.waitFor(() => expect(listText()).not.toContain(staleText()));
      expect(retryButton()).toBeUndefined();
      expect(listText()).toContain(t("activity.none"));
    } finally {
      lifetime.close();
      query.mockRestore();
    }
  });
});
