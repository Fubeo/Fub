// I comandi d'importazione dell'host finto: le forme dell'host vero (piano,
// stato, esempio, errori, lavoro che finisce in errore) con le frasi del
// catalogo generato dal Rust, nella lingua dell'interfaccia.

import { afterEach, describe, expect, it, vi } from "vitest";
import type { KernelEvent } from "./contract";
import { createFakeHost } from "./fake";
import type { FakeImportJob } from "./fake-import";
import phrases from "./import-commands.generated.json";

const STAGED_AT = Date.UTC(2026, 10, 29, 9, 14);

const JOBS: FakeImportJob[] = [
  { job: "diario", name: "Diario.enex", state: "staged", stagedAt: STAGED_AT, notes: ["Diario/Lunedì.md", "Diario/Martedì.md"], problems: 1 },
  {
    job: "notion", name: "Notion.zip", state: "staged", stagedAt: STAGED_AT - 3_600_000, notes: ["Notion/Spesa.md"], problems: 0,
    failure: { key: "importers.error.needs_recovery.changed_after", args: { name: "Notion.zip", doc: "Notion/Spesa.md" } },
  },
  { job: "vecchia", name: "Vecchia.json", state: "interrupted", stagedAt: null, notes: [], problems: 0 },
];

function speaking(language: string) {
  vi.stubGlobal("navigator", { language });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

async function failure(call: Promise<unknown>): Promise<{ kind: string; message: string }> {
  try {
    await call;
  } catch (error) {
    return error as { kind: string; message: string };
  }
  throw new Error("la chiamata doveva fallire");
}

describe("i comandi d'importazione del finto", () => {
  it("senza importazioni date i comandi non ci sono", async () => {
    const { api } = createFakeHost({}).module;
    expect((await api.listCommands()).some((spec) => spec.id.startsWith("import."))).toBe(false);
    await expect(api.invokeCommand("import.status", { job: "diario" })).rejects.toThrow(/non esiste/);
  });

  it("l'importazione si sceglie per nome, e ogni comando vede le sue", async () => {
    speaking("it-IT");
    const { api } = createFakeHost({ imports: JOBS }).module;
    const specs = await api.listCommands();
    const choices = (id: string) => {
      const kind = specs.find((spec) => spec.id === id)?.params.find((param) => param.name === "job")?.kind;
      return kind?.kind === "choice" ? kind.value.map((choice) => choice.value) : null;
    };
    expect(specs.find((spec) => spec.id === "import.commit")?.title).toBe("Completa un'importazione in anteprima");
    expect(choices("import.commit")).toEqual(["diario", "notion"]);
    expect(choices("import.abandon")).toEqual(["vecchia"]);
    const rollback = specs.find((spec) => spec.id === "import.rollback")?.params[0]?.kind;
    expect(rollback).toEqual({ kind: "choice", value: [{ value: "vecchia", title: "Vecchia.json — interrotta" }] });
  });

  it("a vuoto un piano, poi l'avviso e il lavoro, in italiano e in inglese", async () => {
    for (const [language, plan, queued] of [
      ["it-IT", "Importa «Diario.enex» nel vault · Note: 2", "Importazione di «Diario.enex» avviata: la segui nel centro attività."],
      ["en-US", "Imports «Diario.enex» into the vault · Notes: 2", "Import of «Diario.enex» started: follow it in the activity center."],
    ] as const) {
      speaking(language);
      const host = createFakeHost({ imports: JOBS });
      const { api } = host.module;
      const dry = await api.invokeCommand("import.commit", { job: "diario" }, "dry_run");
      expect(dry.effect).toEqual({ kind: "plan", summary: plan, docs: [], edits: [] });
      const applied = await api.invokeCommand("import.commit", { job: "diario" }, "apply");
      expect(applied.notify).toBe(queued);
      expect(applied.effect).toMatchObject({ kind: "custom", ns: "fub.transfer.queued", payload: { op: "commit" } });
    }
  });

  it("stato ed esempio rispondono con una frase, e i dati restano nell'effetto", async () => {
    speaking("it-IT");
    const { api } = createFakeHost({ imports: JOBS }).module;
    const status = await api.invokeCommand("import.status", { job: "diario" });
    expect(status.notify).toMatch(/^L'importazione di «Diario\.enex» è in anteprima dal 2026-11-29 \d\d:14 · Note da importare: 2 · Problemi: 1$/);
    expect(status.effect).toMatchObject({ kind: "custom", ns: "fub.import.status", payload: { status: "staged" } });
    const sample = await api.invokeCommand("import.sample", { job: "diario", count: 1 });
    expect(sample.notify).toBe("«Diario.enex» · Note: 2 · Le prime: Diario/Lunedì.md · Problemi: 1");
    expect(sample.effect).toMatchObject({ kind: "custom", ns: "fub.import.sample" });
  });

  it("un'anteprima che non c'è più è un errore che dice cosa fare", async () => {
    speaking("en-US");
    const { api } = createFakeHost({ imports: JOBS }).module;
    expect(await failure(api.invokeCommand("import.status", { job: "vecchia" }))).toEqual({
      kind: "bad_args",
      message: "The import «vecchia» has no preview any more: prepare it again.",
    });
    expect((await failure(api.invokeCommand("import.sample", { job: "diario", count: 99 }))).message)
      .toBe(phrases.testi["importers.error.sample_count"].en);
  });

  it("un lavoro che non torna indietro da solo finisce in errore, con la frase della sua lingua", async () => {
    speaking("en-US");
    const host = createFakeHost({ imports: JOBS });
    const events: KernelEvent[] = [];
    await host.module.onKernelEvent((notice) => events.push(notice.event));
    const applied = await host.module.api.invokeCommand("import.commit", { job: "notion" }, "apply");
    await Promise.resolve();
    const id = (applied.effect as { payload: { job_id: string } }).payload.job_id;
    expect(events.find((event) => event.type === "job_done")).toEqual({
      type: "job_done",
      id,
      job: "import.transfer",
      result: {
        Err: {
          kind: "conflict",
          message: "The import of «Notion.zip» stopped halfway and did not undo itself: «Notion/Spesa.md» was edited in the meantime, and your edits are never erased. Roll it back, or leave it as it is; the notes as they were are kept.",
        },
      },
    });
    expect((await host.module.api.queryIndex({ kind: "jobs" }) as { value: unknown[] }).value).toEqual([]);
  });
});
