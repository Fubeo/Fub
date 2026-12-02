// Le importazioni nel vault finto: i comandi `import.*` del pacchetto degli
// importer, con le stesse forme dell'host vero (`fub-importers`,
// `transfer_commands.rs`, e `offer_import_jobs` in `fub-host`): l'importazione
// si sceglie da un elenco, la prova a vuoto di chi accoda un lavoro dà un
// piano, «Stato» ed «Esempio» rispondono con una frase e i dati in un effetto,
// un'anteprima che non c'è più è un errore che dice cosa fare.
//
// Le frasi non si scrivono qui: arrivano dal catalogo dell'importatore,
// generato in `import-commands.generated.json`
// (`UPDATE_MIRROR=1 cargo test -p fub-importers --test ts_import_commands`), e
// si compongono nella lingua dell'interfaccia, come le compone l'host vero col
// catalogo del plugin. Una chiave che il catalogo non ha non compila.
//
// La regola vera (quali importazioni prende ogni comando, che cosa ricontrolla
// il commit) è del plugin e dei suoi test: qui c'è quanto serve al banco per
// vedere piani ed esiti. Senza importazioni date (`Options.imports`) i comandi
// non ci sono, e il finto li rifiuta come prima.
import { catalogLanguage, expand, languageCurrent } from "../i18n/strings";
import type { Choice, CommandOutcome, CommandSpec, InvokeMode, ParamSpec } from "./contract-commands";
import type { KernelEvent, PluginError } from "./contract";
import phrases from "./import-commands.generated.json";

/// Una chiave del catalogo dei comandi d'importazione.
export type ImportKey = keyof typeof phrases.testi;

/// Una frase del catalogo coi suoi argomenti, ancora da comporre.
export interface ImportText {
  key: ImportKey;
  args?: Record<string, string | number>;
}

/// Un'importazione che il vault finto conosce.
export interface FakeImportJob {
  /// L'id, il valore della scelta.
  job: string;
  /// Il nome della sorgente («Diario.enex»); vuoto vale l'id, come `label()`.
  name: string;
  state: "staged" | "committed" | "interrupted";
  /// Quando è stata preparata, in millisecondi UTC; `null` se l'anteprima non
  /// c'è più (l'elenco la mostra senza data, «Stato» ed «Esempio» la rifiutano).
  stagedAt: number | null;
  /// Le note che l'anteprima crea o sostituisce.
  notes: readonly string[];
  /// Perdite e avvisi del giornale, contati come nel dialogo d'importazione.
  problems: number;
  /// Come finisce il lavoro accodato da questa importazione: senza, parte e non
  /// finisce; con, finisce in errore (`conflict`) con questa frase, come un
  /// commit che non è riuscito a tornare indietro da solo.
  failure?: ImportText;
}

/// Un lavoro accodato e mai finito, come lo elenca la porta `jobs`.
export interface FakeLiveJob {
  id: string;
  job: string;
  plugin: string;
  since: number;
  progress: null;
}

/// Ciò che il modulo vuole dal vault finto.
export interface FakeImportVault {
  /// I lavori vivi del finto: un lavoro accodato ci entra, uno finito ne esce.
  live: FakeLiveJob[];
  /// L'id del prossimo lavoro.
  nextId(): string;
  emit(event: KernelEvent): void;
}

const IMPORTERS = "fub.importers";
const TRANSFER_JOB = "import.transfer";
const QUEUED_NS = "fub.transfer.queued";
/// I comandi che accodano un lavoro: un piano a vuoto, poi l'avviso.
const QUEUED_OPS = ["prepare", "commit", "cancel", "rollback", "abandon"] as const;
/// I comandi coi loro titoli e descrizioni nel catalogo.
type Named = (typeof QUEUED_OPS)[number] | "sample" | "status";

/// La frase nella lingua dell'interfaccia, come la compone l'host col
/// catalogo del plugin.
export function importText(text: ImportText): string {
  const phrase = phrases.testi[text.key];
  return expand(catalogLanguage(languageCurrent()) === "en" ? phrase.en : phrase.it, text.args ?? {});
}

/// Un istante come lo scrive `Locale::format_timestamp` a 24 ore.
function when(utcMillis: number): string {
  const at = new Date(utcMillis);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}`;
}

/// Quali importazioni prende un comando: `accepts` del plugin.
function accepts(command: string, job: FakeImportJob): boolean {
  const previewed = job.stagedAt !== null;
  switch (command) {
    case "import.sample":
    case "import.status":
      return previewed;
    case "import.commit":
    case "import.cancel":
      return previewed && job.state === "staged";
    case "import.rollback":
      return job.state !== "staged";
    case "import.abandon":
      return job.state === "interrupted";
    default:
      return false;
  }
}

/// Il nome di un'importazione nell'elenco: `job_title` del plugin.
function jobTitle(job: FakeImportJob): string {
  const name = job.name.trim() || job.job;
  if (job.state === "staged" || job.stagedAt !== null) {
    const key: ImportKey = job.state === "staged" ? "importers.job.staged" : job.state === "committed" ? "importers.job.committed" : "importers.job.interrupted";
    return importText({ key, args: { name, when: job.stagedAt === null ? "" : when(job.stagedAt) } });
  }
  return importText({ key: job.state === "committed" ? "importers.job.committed.undated" : "importers.job.interrupted.undated", args: { name } });
}

/// I comandi d'importazione di un vault con queste importazioni.
export function fakeImports(jobs: readonly FakeImportJob[] | undefined, vault: FakeImportVault) {
  const known = jobs ?? [];
  const label = (job: FakeImportJob) => job.name.trim() || job.job;

  /// Accoda un lavoro degli importer, come `spawn_job`: la porta `jobs` lo
  /// vede finché non finisce. Lo usa anche `export.run` del finto.
  function spawn(): string {
    const id = vault.nextId();
    vault.live.push({ id, job: TRANSFER_JOB, plugin: IMPORTERS, since: Date.now(), progress: null });
    vault.emit({ type: "job_started", id, job: TRANSFER_JOB });
    return id;
  }

  /// Chiude il lavoro `id` con l'esito `result` (`{ Ok }` o `{ Err }`).
  function finish(id: string, result: unknown) {
    const at = vault.live.findIndex((job) => job.id === id);
    if (at >= 0) vault.live.splice(at, 1);
    vault.emit({ type: "job_done", id, job: TRANSFER_JOB, result });
  }

  function param(name: string, title: ImportKey, kind: ParamSpec["kind"] = { kind: "text" }, required = true): ParamSpec {
    return { name, title: importText({ key: title }), description: "", kind, required };
  }

  /// Il campo `job` come lo offre l'host: le importazioni che il comando
  /// prende, le più recenti per prime.
  function jobParam(command: string): ParamSpec {
    const value: Choice[] = known
      .filter((job) => accepts(command, job))
      .sort((a, b) => (b.stagedAt ?? 0) - (a.stagedAt ?? 0) || a.job.localeCompare(b.job))
      .map((job) => ({ value: job.job, title: jobTitle(job) }));
    return param("job", "importers.param.job", { kind: "choice", value });
  }

  function spec(id: string, name: Named, writes: boolean, params: ParamSpec[]): CommandSpec {
    return {
      id,
      title: importText({ key: `importers.${name}.title` }),
      description: importText({ key: `importers.${name}.desc` }),
      keybinding: null,
      params,
      scope: writes ? { writes: true, reach: "vault", reversible: true } : { writes: false, reach: "session", reversible: true },
      surfaces: [],
    };
  }

  /// I comandi, come li elenca l'host: niente senza importazioni date.
  function specs(): CommandSpec[] {
    if (jobs === undefined) return [];
    return [
      spec("import.prepare", "prepare", true, [
        param("job", "importers.param.new_job"),
        param("source_json", "importers.param.source_json"),
        param("request_json", "importers.param.request_json", { kind: "text" }, false),
      ]),
      spec("import.sample", "sample", false, [jobParam("import.sample"), param("count", "importers.param.count", { kind: "number" }, false)]),
      spec("import.status", "status", false, [jobParam("import.status")]),
      ...(["commit", "cancel", "rollback", "abandon"] as const).map((op) => spec(`import.${op}`, op, true, [jobParam(`import.${op}`)])),
    ];
  }

  /// L'importazione `job` con la sua anteprima, o l'errore del plugin.
  function previewed(job: string): FakeImportJob {
    const found = known.find((candidate) => candidate.job === job);
    if (!found || found.stagedAt === null) {
      throw { kind: "bad_args", message: importText({ key: "importers.error.no_preview", args: { name: job } }) } satisfies PluginError;
    }
    return found;
  }

  /// La risposta a un comando `import.*`; `undefined` per gli altri.
  function command(id: string, args: Record<string, unknown> | null, mode: InvokeMode): CommandOutcome | undefined {
    if (jobs === undefined || !id.startsWith("import.") || !specs().some((spec) => spec.id === id)) return undefined;
    const job = String(args?.job ?? "");
    if (id === "import.status") {
      const found = previewed(job);
      const key: ImportKey = found.state === "committed" ? "importers.status.committed" : found.state === "interrupted" ? "importers.status.interrupted" : "importers.status.staged";
      const status = found.state === "committed" ? "committed" : found.state === "interrupted" ? "recovery_required" : "staged";
      return {
        notify: importText({ key, args: { name: label(found), when: when(found.stagedAt!), notes: found.notes.length, problems: found.problems } }),
        effect: { kind: "custom", ns: "fub.import.status", payload: { manifest: { job: found.job, source_name: found.name, staged_at: found.stagedAt }, status } },
        undo: null,
        partial: null,
      };
    }
    if (id === "import.sample") {
      const count = args?.count ?? 10;
      if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > 20) {
        throw { kind: "bad_args", message: importText({ key: "importers.error.sample_count" }) } satisfies PluginError;
      }
      const found = previewed(job);
      const first = found.notes.slice(0, count);
      const notify = found.notes.length === 0
        ? importText({ key: "importers.sample.empty", args: { name: label(found), problems: found.problems } })
        : importText({ key: "importers.sample.result", args: { name: label(found), notes: found.notes.length, list: first.join(", "), problems: found.problems } });
      return {
        notify,
        effect: { kind: "custom", ns: "fub.import.sample", payload: { documents: first.map((doc) => ({ doc, outcome: "Created" })), log: [] } },
        undo: null,
        partial: null,
      };
    }
    // Chi accoda un lavoro: a vuoto il piano, poi l'avviso e il lavoro.
    const op = QUEUED_OPS.find((candidate) => id === `import.${candidate}`);
    if (op === undefined) return undefined;
    const found = op === "prepare" ? undefined : known.find((candidate) => candidate.job === job);
    // Come `queued_text`: la sorgente che si deposita, o quella dell'anteprima;
    // senza anteprima l'id, e nessuna nota.
    const name = op === "prepare" ? (sourceName(args) ?? job) : found && found.stagedAt !== null ? label(found) : job;
    const said = { name, notes: found && found.stagedAt !== null ? found.notes.length : 0 };
    if (mode === "dry_run") {
      return {
        notify: null,
        effect: { kind: "plan", summary: importText({ key: `importers.plan.${op}`, args: said }), docs: [], edits: [] },
        undo: null,
        partial: null,
      };
    }
    const started = spawn();
    if (found?.failure) {
      // Dopo la risposta, come un lavoro vero che finisce subito.
      const failure = found.failure;
      void Promise.resolve().then(() =>
        finish(started, { Err: { kind: "conflict", message: importText(failure) } satisfies PluginError }));
    }
    return {
      notify: importText({ key: `importers.queued.${op}`, args: said }),
      effect: { kind: "custom", ns: QUEUED_NS, payload: { job_id: started, op } },
      undo: null,
      partial: null,
    };
  }

  return { specs, command, spawn };
}

/// Il nome della sorgente di `import.prepare`, se `source_json` lo dice.
function sourceName(args: Record<string, unknown> | null): string | null {
  try {
    const source = JSON.parse(String(args?.source_json ?? "")) as { name?: unknown };
    return typeof source.name === "string" && source.name.trim() !== "" ? source.name : null;
  } catch {
    return null;
  }
}
