// «Esporta» scrive il PDF nel vault (collaudo UX-720): prima chiede dove, col
// nome e la cartella della nota, poi accoda `pdf.write_pages`; un file che
// c'è già si sostituisce solo se lo si conferma, un errore di scrittura dice
// che cosa è successo e, sostituendo, che il file di prima è rimasto.

import { describe, expect, it, vi } from "vitest";
import type { CommandOutcome } from "../host/contract";
import type { JobEnd, JobNotice, JobTeller } from "../panels/activity";
import { WRITE_COMMAND } from "./headless";
import type { PageListOut } from "./page-list";
import { activeShell, declareShell } from "../platform/capabilities";
import { MOBILE_SHELL } from "../shells/mobile";
import { folderOf, pdfFileName, pdfPath, savedText, savePdf, type PdfTarget, type PdfToWrite, type SaveRequest, type SavePdfDeps } from "./save";

const PAGES: PageListOut = {
  versione: 1, larghezza: 595, altezza: 842, titolo: "Dune", autore: "", lingua: "",
  facce: [], pagine: [{ pezzi: [] }], segnalibri: [],
};
const WRITTEN: PdfToWrite = { pages: PAGES, images: "full", accessible: true, pdfa: false };

function queued(job: string, path: string): CommandOutcome {
  return { notify: null, undo: null, partial: null, effect: { kind: "custom", ns: "fub.pdf.queued", payload: { job_id: job, path } } } as unknown as CommandOutcome;
}

interface Harness {
  readonly deps: SavePdfDeps;
  readonly asked: SaveRequest[];
  readonly calls: Record<string, unknown>[];
  readonly notices: { text: string; tone: string; actions: readonly { label: string; run: () => void }[] }[];
  readonly reveal: ReturnType<typeof vi.fn>;
  readonly withdrawn: ReturnType<typeof vi.fn>;
  readonly tellers: Map<string, JobTeller>;
  readonly remembered: { folder: string | null };
}

/// Le risposte del dialogo, una per volta; e quelle del comando.
function harness(options: {
  answers: (PdfTarget | null)[];
  outcomes: (CommandOutcome | { error: unknown })[];
  replace?: boolean[];
  last?: string | null;
  folders?: readonly string[];
}): Harness {
  const asked: SaveRequest[] = [];
  const calls: Record<string, unknown>[] = [];
  const notices: Harness["notices"] = [];
  const tellers = new Map<string, JobTeller>();
  const remembered = { folder: options.last ?? null };
  const reveal = vi.fn();
  const withdrawn = vi.fn();
  const deps: SavePdfDeps = {
    doc: "Libri/Dune.md",
    title: "Dune",
    folders: async () => ({ items: options.folders ?? ["Libri", "Uscite"], more: 0 }),
    ask: async (request) => {
      asked.push(request);
      return options.answers.shift() ?? null;
    },
    confirmReplace: async () => options.replace?.shift() ?? false,
    invoke: async (command, args) => {
      expect(command).toBe(WRITE_COMMAND);
      calls.push(args);
      const next = options.outcomes.shift();
      if (!next) throw new Error("nessuna risposta");
      if ("error" in next) throw next.error;
      return next;
    },
    notify: (text, tone, actions) => {
      notices.push({ text, tone, actions: actions ?? [] });
      return { withdraw: withdrawn };
    },
    follow: (id, _name, tell) => tellers.set(id, tell),
    reveal,
    lastFolder: { get: () => remembered.folder, set: (folder) => (remembered.folder = folder) },
  };
  return { deps, asked, calls, notices, reveal, withdrawn, tellers, remembered };
}

const ok = (): JobEnd => ({ ok: true, cancelled: false, reason: "" });
const failed = (reason: string): JobEnd => ({ ok: false, cancelled: false, reason });

describe("il nome del file", () => {
  it("toglie gli spazi ai bordi e mette .pdf una volta sola", () => {
    expect(pdfFileName("  Dune ")).toEqual({ name: "Dune.pdf" });
    expect(pdfFileName("Dune.PDF")).toEqual({ name: "Dune.pdf" });
    expect(pdfFileName("Dune.pdf.pdf")).toEqual({ name: "Dune.pdf.pdf" });
  });

  it("vuoto o con una barra è un problema detto a parole", () => {
    expect(pdfFileName("  .pdf")).toEqual({ problem: "Scrivi un nome per il file." });
    expect(pdfFileName("a/b")).toHaveProperty("problem");
    expect(pdfFileName("a\\b")).toHaveProperty("problem");
  });

  it("il percorso nel vault e la cartella di una nota", () => {
    expect(pdfPath({ folder: "", name: "a.pdf" })).toBe("a.pdf");
    expect(pdfPath({ folder: "Libri", name: "a.pdf" })).toBe("Libri/a.pdf");
    expect(folderOf("Libri/Dune.md")).toBe("Libri");
    expect(folderOf("Dune.md")).toBe("");
  });
});

describe("Esporta scrive il PDF nel vault", () => {
  it("chiede dove col nome e la cartella della nota, poi scrive senza passare dalla stampa", async () => {
    const h = harness({ answers: [{ folder: "Libri", name: "Dune.pdf" }], outcomes: [queued("7", "Libri/Dune.pdf")] });
    const build = vi.fn(async () => WRITTEN);
    await savePdf(build, h.deps);
    expect(h.asked).toEqual([{ name: "Dune.pdf", folder: "Libri", folders: ["Libri", "Uscite"], more: 0, problem: null }]);
    expect(build).toHaveBeenCalledTimes(1);
    expect(h.calls).toEqual([{
      pages: JSON.stringify(PAGES), target: "Libri/Dune.pdf", replace: false, note: "Libri/Dune.md",
      images: "full", accessible: true, pdfa: false,
    }]);
    expect(h.notices.map((n) => n.text)).toEqual(["Fub scrive «Libri/Dune.pdf»: lo segui nel centro attività"]);
    expect(h.notices.some((n) => n.text.includes("stampa"))).toBe(false);
    expect(h.remembered.folder).toBe("Libri");
    // La fine del lavoro: il file c'è, e si può mostrare o aprire.
    expect(h.withdrawn).not.toHaveBeenCalled();
    const told = h.tellers.get("7")!(ok()) as JobNotice;
    expect(h.withdrawn, "«Fub scrive…» se ne va con la fine").toHaveBeenCalledOnce();
    expect(told.text).toBe("PDF salvato in «Libri/Dune.pdf»");
    expect(told.actions?.map((a) => a.label)).toEqual(["Mostra nella cartella", "Apri"]);
    told.actions![0]!.run();
    expect(h.reveal).toHaveBeenCalledWith("Libri/Dune.pdf", false);
  });

  it("la fine dice che cosa il PDF non ha, coi nomi, e tace il resto", async () => {
    const h = harness({ answers: [{ folder: "Libri", name: "Dune.pdf" }], outcomes: [queued("7", "Libri/Dune.pdf")] });
    await savePdf(async () => WRITTEN, h.deps);
    const warnings = [
      { avviso: "immagine_mancante", file: "Foto/mare.jpg" },
      { avviso: "immagine_troppo_grande", file: "Foto/cielo.png", byte: 99 },
      { avviso: "lettere_mancanti", famiglia: "Inter", lettere: "𓀀𓀁" },
      { avviso: "lettere_mancanti", famiglia: "Literata", lettere: "𓀀" },
      { avviso: "collegamento_scartato", url: "obsidian://x" },
    ];
    const told = h.tellers.get("7")!({ ...ok(), warnings }) as JobNotice;
    expect(told.text).toBe(
      "PDF salvato in «Libri/Dune.pdf», ma diverso dalle pagine: mancano 2 immagini (Foto/mare.jpg, Foto/cielo.png); nessun carattere ha le lettere 𓀀 𓀁",
    );
    expect(savedText("a.pdf", [warnings[4]])).toBe("PDF salvato in «a.pdf»");
  });

  it("sul telefono, senza un file manager, la fine offre solo di aprire il PDF", async () => {
    const desktop = activeShell();
    declareShell(MOBILE_SHELL);
    try {
      const h = harness({ answers: [{ folder: "Libri", name: "Dune.pdf" }], outcomes: [queued("7", "Libri/Dune.pdf")] });
      await savePdf(vi.fn(async () => WRITTEN), h.deps);
      const told = h.tellers.get("7")!(ok()) as JobNotice;
      expect(told.actions?.map((a) => a.label)).toEqual(["Apri"]);
      told.actions![0]!.run();
      expect(h.reveal).toHaveBeenCalledWith("Libri/Dune.pdf", true);
    } finally {
      declareShell(desktop);
    }
  });

  it("la volta dopo propone l'ultima cartella scelta, se c'è ancora", async () => {
    const h = harness({ answers: [null], outcomes: [], last: "Uscite" });
    await savePdf(async () => WRITTEN, h.deps);
    expect(h.asked[0]?.folder).toBe("Uscite");
    const gone = harness({ answers: [null], outcomes: [], last: "Sparita" });
    await savePdf(async () => WRITTEN, gone.deps);
    expect(gone.asked[0]?.folder).toBe("Libri");
  });

  it("annullare non prepara le pagine, non scrive e non dice niente", async () => {
    const h = harness({ answers: [null], outcomes: [] });
    const build = vi.fn(async () => WRITTEN);
    await savePdf(build, h.deps);
    expect(build).not.toHaveBeenCalled();
    expect(h.calls).toEqual([]);
    expect(h.notices).toEqual([]);
  });

  it("un PDF che c'è già si sostituisce solo se lo si conferma", async () => {
    const taken = { error: { kind: "already_exists", message: "Libri/Dune.pdf esiste già" } };
    const h = harness({ answers: [{ folder: "Libri", name: "Dune.pdf" }], outcomes: [taken, queued("8", "Libri/Dune.pdf")], replace: [true] });
    await savePdf(async () => WRITTEN, h.deps);
    expect(h.calls.map((c) => c["replace"])).toEqual([false, true]);
    // Il lavoro non riesce: il motivo, e il file di prima è rimasto.
    const told = h.tellers.get("8")!(failed("Permesso negato")) as JobNotice;
    expect(told.tone).toBe("guasto");
    expect(told.text).toBe("Il PDF «Libri/Dune.pdf» non è stato scritto: Permesso negato. Il file di prima è rimasto com'era");
  });

  it("senza conferma si torna al dialogo, e le pagine non si rifanno", async () => {
    const taken = { error: { kind: "already_exists", message: "esiste" } };
    const h = harness({
      answers: [{ folder: "Libri", name: "Dune.pdf" }, { folder: "Libri", name: "Dune 2.pdf" }],
      outcomes: [taken, queued("9", "Libri/Dune 2.pdf")],
      replace: [false],
    });
    const build = vi.fn(async () => WRITTEN);
    await savePdf(build, h.deps);
    expect(h.asked).toHaveLength(2);
    expect(h.asked[1]).toMatchObject({ name: "Dune.pdf", folder: "Libri", problem: null });
    expect(h.calls.map((c) => [c["target"], c["replace"]])).toEqual([["Libri/Dune.pdf", false], ["Libri/Dune 2.pdf", false]]);
    expect(build).toHaveBeenCalledTimes(1);
  });

  it("un nome che il core rifiuta torna al dialogo, detto sotto il campo", async () => {
    const bad = { error: { kind: "bad_args", message: "Il nome «:» non va bene per un file." } };
    const h = harness({ answers: [{ folder: "", name: ":.pdf" }, null], outcomes: [bad] });
    await savePdf(async () => WRITTEN, h.deps);
    expect(h.asked[1]).toMatchObject({ name: ":.pdf", folder: "", problem: "Il nome «:» non va bene per un file." });
    expect(h.notices).toEqual([]);
  });

  it("un errore di scrittura dice che cosa è successo, e un PDF nuovo non promette un file di prima", async () => {
    const h = harness({ answers: [{ folder: "Uscite", name: "Dune.pdf" }], outcomes: [queued("10", "Uscite/Dune.pdf")] });
    await savePdf(async () => WRITTEN, h.deps);
    const told = h.tellers.get("10")!(failed("Spazio su disco esaurito")) as JobNotice;
    expect(told.text).toBe("Il PDF «Uscite/Dune.pdf» non è stato scritto: Spazio su disco esaurito");
    expect(told.actions).toBeUndefined();
    // Annullato dal centro attività: resta l'avviso generico.
    expect(h.tellers.get("10")!({ ok: false, cancelled: true, reason: "" })).toBeNull();
  });

  it("un comando che non parte lo dice col suo motivo", async () => {
    const h = harness({ answers: [{ folder: "", name: "Dune.pdf" }], outcomes: [{ error: { kind: "io", message: "Vault in sola lettura" } }] });
    await savePdf(async () => WRITTEN, h.deps);
    expect(h.notices).toEqual([{ text: "Non riesco a scrivere il PDF: Vault in sola lettura", tone: "guasto", actions: [] }]);
    expect(h.remembered.folder).toBeNull();
  });

  it("pagine che non si possono preparare fermano tutto senza scrivere", async () => {
    const h = harness({ answers: [{ folder: "", name: "Dune.pdf" }], outcomes: [] });
    await savePdf(async () => null, h.deps);
    expect(h.calls).toEqual([]);
  });

  it("le cartelle che non arrivano lasciano quella della nota e la principale", async () => {
    const h = harness({ answers: [null], outcomes: [] });
    await savePdf(async () => WRITTEN, { ...h.deps, folders: () => Promise.reject(new Error("indice")) });
    expect(h.asked[0]).toMatchObject({ folder: "Libri", folders: ["Libri"] });
  });
});
