// **Il centro attività** (§10.3): cosa sta girando, a che punto è, e come si
// ferma.
//
// Il lavoro lungo aveva tutto tranne il posto in cui si vede. Un job si chiede
// (`spawn_job`), qualcuno lo esegue (il pool della [decisione 0032]), si può
// annullare (`Host::cancel_job`, che finora usavano solo i presidi) e adesso
// racconta a che punto è (la [decisione 0035]) — ma per l'utente un export di
// duemila note era indistinguibile da un'app ferma, e il pulsante per fermarlo
// non esisteva da nessuna parte.
//
// # Due strade per la stessa verità, e non è un doppione
//
// Le righe le muovono gli **eventi** — `job_started` le fa comparire,
// `job_progress` le sposta, `job_done` le toglie — e questa è la strada normale:
// costa niente e arriva subito. La **query** (`lavoriInCorso`) è l'altra, e
// serve quando il filo si è interrotto: all'apertura del vault (i job possono
// essere partiti prima che questa finestra esistesse) e dopo un `overflow`, che
// nel contratto vuol dire esattamente *richiedi*.
//
// Senza la seconda, la prima non potrebbe esistere così com'è: `job_started` e
// `job_progress` sono **recuperabili** per contratto, cioè i freni del canale
// (decisione 0034) li possono buttare — ed è quello che rende frenabile il
// canale più fitto che il contratto abbia. Un centro attività che non sapesse
// riconciliare trasformerebbe quel freno in una riga che resta lì per sempre.
//
// [decisione 0032]: ../../../docs/decisions/0183-composizione-host-kernel.md
// [decisione 0035]: ../../../docs/decisions/0184-eventi-accodati-e-job.md
import { shortText } from "../rules/short-text";
import { api } from "../host/ipc";
import { activeJobs } from "../host/query";
import { on, openVaultRoot, vaultArg } from "../state/store";
import type { CommandOutcome, ExportArtifact, JobProgress, JobStatus, KernelNotice, TransferNote } from "../host/contract";
import type { TransferNoteArg } from "../host/contract-settings";
import { ARTIFACT_JOB, INDEX_JOB } from "../ui/shell-ids.generated";
import { isLeftVault, onAnyEvent } from "../state/kernel";
import { notify, registerBellJobs, registerDock, showPanel, syncBellRing } from "../ui/notify";
import type { NoticeAction, Tone } from "../ui/notify";
import { asPluginError, errorText } from "../host/errors";
import { onLanguage, plural, t } from "../i18n/strings";
import type { Lifetime } from "../ui/lifetime";
import { setTooltip } from "../ui/tooltip";
import { exactTime, relativeTime } from "../ui/when";
import { drawCountButton } from "../ui/icons";
import { focusableElements, focusBeforePress } from "../ui/a11y";
import { transferNoteText } from "../ui/transfer-notes";

/// Una riga del centro attività. È `JobStatus` senza i campi che una riga non
/// disegna: chi arriva da un evento non conosce né il plugin né l'istante, e
/// inventarli per far tornare un tipo vorrebbe dire mostrarli.
export interface JobRow {
  id: string;
  job: string;
  progress: JobProgress | null;
}

/// Cosa un evento fa all'elenco: come è rimasto, e se **va richiesto da capo**.
///
/// Il secondo campo è la metà che non si può dedurre guardando il primo: un
/// progresso per un job che non conosciamo e un `overflow` lasciano l'elenco in
/// uno stato che sembra buono e non lo è.
export interface Result {
  jobs: JobRow[];
  reconcile: boolean;
}

/// La regola del centro attività, e l'unica cosa che qui vale la pena provare:
/// **come un evento cambia l'elenco**. Pura, perché il resto di questo modulo è
/// DOM e perché una regola che si prova solo aprendo l'app non la prova nessuno.
export function apply(jobs: JobRow[], notice: KernelNotice): Result {
  const unchanged = { jobs, reconcile: false };
  switch (notice.event.type) {
    case "job_started": {
      const { id, job } = notice.event;
      if (jobs.some((l) => l.id === id)) return unchanged;
      return { jobs: [...jobs, { id, job, progress: null }], reconcile: false };
    }
    case "job_progress": {
      const { id, progress } = notice.event;
      const inside = jobs.some((l) => l.id === id);
      // Un progresso per un lavoro che non abbiamo: l'avvio è stato buttato da
      // uno dei due freni, oppure questa finestra è arrivata dopo. Il nome del
      // job questo evento non lo porta — e inventarne uno («lavoro 7») sarebbe
      // una riga che mente — quindi la si chiede.
      if (!inside) return { jobs, reconcile: true };
      return {
        jobs: jobs.map((l) => (l.id === id ? { ...l, progress } : l)),
        reconcile: false,
      };
    }
    case "job_done": {
      const { id } = notice.event;
      return { jobs: jobs.filter((l) => l.id !== id), reconcile: false };
    }
    // «Riconcilia da zero», che per questo elenco vuol dire richiederlo: è la
    // ragione per cui la query esiste.
    case "overflow":
      return { jobs, reconcile: true };
    // Un vault che si apre o si chiude porta via i suoi lavori: sono di quel
    // vault, e questa shell ne guarda uno alla volta. Il dubbio della query
    // fallita è del vault di prima: col vault nuovo non si eredita né lista
    // né stale (I04/R07-R08) — la verità la ridà la query sull'apertura.
    case "vault_opened":
    case "vault_closed":
      return { jobs: [], reconcile: notice.event.type === "vault_opened" };
    default:
      return unchanged;
  }
}

/// I nomi dei lavori che questa shell ha chiesto, per id: li dà chi ha
/// accodato il lavoro, che sa che cosa sta facendo («Esportazione di
/// «Rossi» come PDF»). Sono funzioni e non frasi, così una lingua che cambia
/// mentre il lavoro gira rinomina anche la riga.
const named = new Map<string, () => string>();

/// I job della shell che hanno un nome loro anche quando nessuno l'ha dato:
/// l'id del job è stabile (lo specchio di `fub_host::shell`), la sua frase
/// d'avanzamento no — la scrive il job, che una lingua non ce l'ha.
const KNOWN_JOBS: Readonly<Record<string, "activity.job.transfer" | "activity.job.index">> = {
  [ARTIFACT_JOB]: "activity.job.transfer",
  // Il job racconta l'ultimo file letto: come nome della riga, e poi
  // dell'esito, quel percorso non diceva che cosa stava succedendo.
  [INDEX_JOB]: "activity.job.index",
};

/// I job che nessuno ha chiesto con un gesto: la loro fine riuscita è un fatto
/// di casa, che va solo nello storico della campanella senza toast né numero
/// (all'avvio diceva «Disegni/Disegno.svg: finito.»); un fallimento si dice
/// come gli altri. Come `ntLog(…, quiet)` del simulatore.
const QUIET_JOBS: ReadonlySet<string> = new Set([INDEX_JOB]);

/// Cosa mostra la riga di un lavoro: il nome che gli ha dato chi l'ha chiesto;
/// se no quello del job, quando la shell lo conosce; se no ciò che il job
/// racconta di sé, e il nome del suo entry point finché non racconta niente.
export function labelOf(job: JobRow): string {
  const name = named.get(job.id);
  if (name) return name();
  const known = KNOWN_JOBS[job.job];
  if (known) return t(known);
  return job.progress?.label ?? job.job;
}

/// L'id del job che un comando di transfer ha accodato, dall'esito tipizzato.
export function queuedJob(outcome: CommandOutcome): string | null {
  const effect = outcome.effect;
  if (effect.kind !== "custom" || effect.ns !== "fub.transfer.queued") return null;
  const id = (effect.payload as { job_id?: unknown } | null)?.job_id;
  return typeof id === "string" ? id : null;
}

/// Dà un nome al lavoro `id`, appena chi l'ha accodato ne conosce l'id.
///
/// L'id arriva con la risposta del comando, e un lavoro veloce può essere già
/// finito: allora il nome va all'esito che il centro ricorda, che lo diceva
/// col nome generico. L'avviso già mostrato resta com'era.
///
/// `tell`, se c'è, dice la fine del lavoro al posto dell'avviso generico, con
/// le parole e i gesti di chi l'ha chiesto («PDF salvato in …», «Mostra nella
/// cartella»).
export function nameJob(id: string, name: () => string, tell?: JobTeller): void {
  const done = past.some((item) => item.id === id);
  if (done) past = past.map((item) => (item.id === id && item.retell ? { ...item, text: item.retell(name()) } : item));
  else named.set(id, name);
  if (tell) {
    // Un lavoro veloce può essere finito prima che chi l'ha accodato ne sapesse
    // l'id: l'avviso generico è già uscito, quello di chi l'ha chiesto esce
    // adesso, coi suoi gesti.
    const ended = done ? endings.get(id) : undefined;
    const told = ended ? tell(ended) : null;
    if (told) {
      past = past.map((item) => (item.id === id ? { text: told.text, tone: told.tone, when: item.when, id } : item));
      notify(told.text, told.tone, told.actions ?? []);
    } else if (!done) tellers.set(id, tell);
  }
  redraw();
}

/// La fine di un lavoro, come la legge chi l'ha chiesto: riuscito o no, e il
/// motivo in una riga (vuoto se è riuscito).
///
/// Senza ciò che il lavoro ha reso: il centro ricorda le ultime fini per chi
/// dà il nome dopo (`nameJob`), e il reso di un export sono i byte del file,
/// fino a centinaia di MiB per sedici lavori. Chi ha bisogno del reso lo legge
/// dal suo `job_done` (`exportArtifacts`, il controllo degli aggiornamenti).
/// Gli avvisi invece si tengono: chi dice «salvato» dice anche che cosa manca.
export interface JobEnd {
  readonly ok: boolean;
  /// Fermato perché lo si è chiesto: né riuscito né fallito.
  readonly cancelled: boolean;
  readonly reason: string;
  /// Gli avvisi di un lavoro riuscito (`warnings` nel suo reso), se ne ha.
  readonly warnings?: readonly unknown[];
}

/// L'avviso con cui chi ha chiesto un lavoro ne dice la fine: una frase sua
/// («PDF salvato in …») e i gesti che servono dopo («Mostra nella cartella»).
export interface JobNotice {
  readonly text: string;
  readonly tone: Tone;
  readonly actions?: readonly NoticeAction[];
}

/// Chi dice la fine di un lavoro al posto dell'avviso generico; `null` lascia
/// quello generico (per esempio un lavoro annullato).
export type JobTeller = (end: JobEnd) => JobNotice | null;

/// Chi dice la fine dei lavori della shell, per id; si consuma alla fine.
const tellers = new Map<string, JobTeller>();
/// Le fini degli ultimi lavori, per chi ne dà il nome dopo (vedi `nameJob`).
const endings = new Map<string, JobEnd>();
const ENDINGS_LIMIT = 16;

/// La fine di un lavoro dall'evento `job_done`, o `null` per gli altri eventi.
export function jobEndOf(notice: KernelNotice): JobEnd | null {
  if (notice.event.type !== "job_done") return null;
  const result = notice.event.result as { Ok?: unknown; Err?: unknown } | null;
  const error = result?.Err;
  if (error === undefined) {
    const warnings = (result?.Ok as { warnings?: unknown } | null | undefined)?.warnings;
    return { ok: true, cancelled: false, reason: "", ...(Array.isArray(warnings) && warnings.length > 0 ? { warnings } : {}) };
  }
  const cancelled = asPluginError(error)?.kind === "cancelled";
  return { ok: false, cancelled, reason: cancelled ? "" : describeOutcome(error) };
}

/// L'avviso di chi ha chiesto il lavoro, se c'è e se dice qualcosa: lo
/// consuma, e ricorda la fine per chi ne dà il nome dopo.
function toldOf(notice: KernelNotice): JobNotice | null {
  const end = jobEndOf(notice);
  if (!end || notice.event.type !== "job_done") return null;
  const { id } = notice.event;
  endings.set(id, end);
  if (endings.size > ENDINGS_LIMIT) endings.delete(endings.keys().next().value!);
  const tell = tellers.get(id);
  tellers.delete(id);
  return tell ? tell(end) : null;
}

/// Cosa dire all'utente quando un lavoro finisce, o `null` se non c'è niente da
/// dire.
///
/// **L'esito si annuncia**, riuscito o no, e la ragione è che la riga che
/// sparisce non è un messaggio: chi ha chiesto un export e ha guardato altrove
/// non avrebbe modo di sapere che è finito, né tantomeno che non è finito.
/// Fanno eccezione i `QUIET_JOBS`, che nessuno ha chiesto (l'indice
/// all'apertura del vault): la loro fine riuscita è `quiet`, solo nello
/// storico; un fallimento si dice come gli altri.
export function noticeOf(notice: KernelNotice, rows: readonly JobRow[] = []): Outcome | null {
  if (notice.event.type !== "job_done") return null;
  const { id, result } = notice.event;
  // Il nome che la riga aveva, o che avrebbe avuto: quello di un lavoro
  // finito prima che la lista lo vedesse si cerca allo stesso modo.
  const row = rows.find((candidate) => candidate.id === id) ?? { id, job: notice.event.job, progress: null };
  const job = labelOf(row);
  // `result` attraversa l'IPC come un `Result` serializzato da serde: `Ok` è
  // ciò che il job ha reso, `Err` è un `PluginError` col `kind` del §12.2 —
  // che resta l'unica domanda su cui ramificare, mai una sottostringa.
  // L'esito annullato è un esito finale come gli altri: il job si è fermato
  // perché lo si è chiesto, e la riga che sparisce lo dice — non resta appesa.
  const error = (result as { Err?: unknown } | null)?.Err;
  const cancelled = asPluginError(error)?.kind === "cancelled";
  if (error === undefined && QUIET_JOBS.has(notice.event.job)) {
    // «Indice aggiornato: 22 file», come il simulatore (che dice «note»: qui
    // l'indice legge ogni file del vault, non solo le note).
    const total = row.progress?.total;
    const text = typeof total === "number" && total > 0
      ? plural(total, "activity.index_done.one", "activity.index_done.other")
      : t("activity.index_done.bare");
    return { text, tone: "info", retell: () => text, quiet: true };
  }
  const retell = error === undefined
    ? (name: string) => t("activity.finished", { job: name })
    : cancelled
      ? (name: string) => t("activity.cancelled", { job: name })
      : (name: string) => t("activity.failed", { job: name, reason: describeOutcome(error) });
  return { text: retell(job), tone: error === undefined || cancelled ? "info" : "guasto", retell };
}

/// L'esito di un lavoro in una riga, e come ridirlo con un altro nome: il
/// nome può arrivare dopo l'esito (vedi `nameJob`).
export interface Outcome {
  text: string;
  tone: Tone;
  retell: (job: string) => string;
  /// Un fatto di casa: nello storico, senza toast né numero sulla campanella.
  quiet?: boolean;
}

/// Un esito fallito in una riga: il `message` del `PluginError` quando c'è, la
/// specie del `kind` quando il messaggio è vuoto, mai una chiave nuda. Gli esiti
/// storici fuori contratto (la vecchia forma `{Nome: dettaglio}`, una stringa
/// nuda, un valore qualunque) restano leggibili per non perdere il fatto, ma
/// sono il ripiego di un formato che non esiste più — non il ramo che decide.
function describeOutcome(error: unknown): string {
  const plugin = asPluginError(error);
  if (plugin) return plugin.message.trim() !== "" ? plugin.message : errorText(plugin, "specie");
  if (typeof error === "string") return error;
  // Un errore del contratto con una chiave che nessuno ha risolto (IMP-130:
  // «bad_args» al posto del motivo): la frase della sua specie, nella lingua
  // di chi legge, mai la sigla.
  if (error && typeof error === "object" && typeof (error as { kind?: unknown }).kind === "string") {
    return errorText(error);
  }
  if (error && typeof error === "object") {
    const entries = Object.entries(error as Record<string, unknown>);
    const [name, detail] = entries[0] ?? [t("activity.unknown_error"), undefined];
    return typeof detail === "string" && detail.length > 0 ? detail : name;
  }
  return String(error);
}

/** The successful result of the transfer job when it is an export: the one
 * that carries `artifacts`. An import result through the same job has none. */
function exportReport(notice: KernelNotice): { artifacts: unknown } | null {
  if (notice.event.type !== "job_done" || notice.event.job !== ARTIFACT_JOB) return null;
  const result = notice.event.result;
  if (!result || typeof result !== "object" || !("Ok" in result)) return null;
  const report = result.Ok;
  if (!report || typeof report !== "object" || !("artifacts" in report)) return null;
  return report;
}

/** Only typed successful transfer results can offer a native Save action.
 * Delivered content is a receipt, never a second promise to write bytes. */
export function exportArtifacts(notice: KernelNotice): ExportArtifact[] | null {
  const report = exportReport(notice);
  if (!report) return null;
  const artifacts = report.artifacts;
  if (!Array.isArray(artifacts) || artifacts.length > 128) return null;
  let total = 0;
  const parsed: ExportArtifact[] = [];
  for (const artifact of artifacts) {
    if (!artifact || typeof artifact !== "object") return null;
    const value = artifact as Record<string, unknown>;
    const content = value.content;
    if (typeof value.path !== "string" || !value.path ||
        value.path.startsWith("/") || value.path.includes("\\") ||
        value.path.split("/").some((segment) => !segment || segment === "." || segment === "..") ||
        typeof value.media_type !== "string" ||
        !/^[a-zA-Z0-9.+-]+\/[a-zA-Z0-9.+-]+$/.test(value.media_type) ||
        !content || typeof content !== "object") return null;
    const body = content as Record<string, unknown>;
    if (body.kind === "bytes" && Array.isArray(body.value) &&
        body.value.every((byte: unknown) => Number.isInteger(byte) && (byte as number) >= 0 && (byte as number) <= 255)) {
      total += body.value.length;
      if (total > 32 * 1024 * 1024) return null;
      parsed.push({ path: value.path, media_type: value.media_type, content: { kind: "bytes", value: body.value } });
    } else if (body.kind === "delivered" && typeof body.value === "string" && /^(0|[1-9][0-9]*)$/.test(body.value)) {
      parsed.push({ path: value.path, media_type: value.media_type, content: { kind: "delivered", value: body.value } });
    } else return null;
  }
  return parsed;
}

/** How many notes of one export the panel shows, and how long each may be:
 * the report comes from a plugin, and the panel stays readable whatever it
 * says. */
const NOTES_MAX = 8;
const NOTE_CHARS = 300;
/** The bounds of a note's phrase: a longer key or a longer list of arguments
 * is no phrase of a catalogue. */
const NOTE_KEY_CHARS = 200;
const NOTE_ARGS = 32;
const ARG_KINDS: ReadonlySet<unknown> = new Set(["text", "int", "float", "timestamp"]);

function clipNote(text: string): string {
  return shortText(text, NOTE_CHARS);
}

/** The phrase of a note, a key with its arguments, when it reads as one: it is
 * what lets the panel say the note in the language of the interface. Without
 * it the note keeps its English `message`. */
function notePhrase(value: unknown): TransferNote["text"] {
  if (!value || typeof value !== "object") return undefined;
  const { key, args = [] } = value as Record<string, unknown>;
  if (typeof key !== "string" || key === "" || key.length > NOTE_KEY_CHARS) return undefined;
  if (!Array.isArray(args) || args.length > NOTE_ARGS) return undefined;
  const kept: TransferNoteArg[] = [];
  for (const arg of args as unknown[]) {
    const { name, value: held } = (arg ?? {}) as Record<string, unknown>;
    if (typeof name !== "string" || !held || typeof held !== "object") return undefined;
    const { kind, value: said } = held as Record<string, unknown>;
    if (!ARG_KINDS.has(kind) || (typeof said !== "string" && typeof said !== "number")) return undefined;
    kept.push({ name, value: { kind: kind as TransferNoteArg["value"]["kind"], value: said } });
  }
  return { key, args: kept };
}

/** The notes of an export report that read as notes, bounded: what the export
 * wants the user to know about the files (a size reduced to the limits, a
 * missing font). */
export function exportNotes(notice: KernelNotice): TransferNote[] {
  const log = (exportReport(notice) as { log?: unknown } | null)?.log;
  if (!Array.isArray(log)) return [];
  const notes: TransferNote[] = [];
  for (const note of log as unknown[]) {
    if (notes.length === NOTES_MAX) break;
    if (!note || typeof note !== "object") continue;
    const { level, message, entry, text: said } = note as Record<string, unknown>;
    if ((level !== "info" && level !== "warning" && level !== "error") || typeof message !== "string") continue;
    const text = message.trim();
    if (text === "") continue;
    const phrase = notePhrase(said);
    notes.push({
      level,
      message: clipNote(text),
      entry: typeof entry === "string" ? entry : null,
      ...(phrase ? { text: phrase } : {}),
    });
  }
  return notes;
}

interface FinishedArtifact extends ExportArtifact {
  state: "ready" | "saving" | "printing" | "saved" | "failed";
  detail: string;
}
interface FinishedExport {
  id: string;
  artifacts: FinishedArtifact[];
  notes: TransferNote[];
}
// --- da qui in giù è disegno ------------------------------------------------

let jobs: JobRow[] = [];
let open = false;
/// `true` = l'ultima query `jobs` è fallita: la lista sotto è quella di prima
/// e va letta come non aggiornata, mai come «non gira niente».
let stale = false;
/// Causa dell'ultimo fallimento, per lo stale esplicito (U64).
let staleReason = "";
/// Quante `request()` sono partite: vince l'ultima arrivata, le vecchie non
/// toccano né lista né stale — una risposta vecchia non può riaprire né
/// svuotare ciò che una nuova ha già detto (I04).
let generation = 0;
/// Il vault a cui si è chiesto l'elenco per ultimo; `null` se non si è ancora
/// chiesto niente.
let askedOf: string | undefined | null = null;
/// Chi ha aperto per ultimo il pannello, per riportargli il fuoco (C04).
let opener: HTMLElement | null = null;
let finished: FinishedExport[] = [];
let activityEpoch = 0;
/// Eventi sui lavori arrivati mentre una `request()` aspetta risposta: la query
/// può aver fotografato il kernel un attimo prima, e questi fatti vincono su
/// quella foto.
interface WaitDelta {
  done: Set<string>;
  started: Map<string, JobRow>;
  progress: Map<string, JobProgress>;
}
let waiting: WaitDelta | null = null;

/// Un lavoro finito, come lo ricorda il centro: la frase del suo esito e quando.
export interface Past {
  text: string;
  tone: Tone;
  when: number;
  /// Il lavoro, e come ridirne l'esito quando il suo nome arriva tardi.
  id?: string;
  retell?: (job: string) => string;
}
/// Quanti lavori finiti si ricordano. Il centro dice **che cosa è successo**,
/// non tiene il registro della sessione: dieci bastano a rispondere a «è
/// finito, quel lavoro?» e a leggere perché no.
export const PAST_LIMIT = 10;

/// Aggiunge un esito alla memoria, il più recente in cima. Funzione pura: è la
/// regola del limite, e si prova senza un DOM.
export function remember(past: readonly Past[], item: Past): Past[] {
  return [item, ...past].slice(0, PAST_LIMIT);
}
/// Gli esiti degli ultimi lavori, dal più recente. Si svuotano col vault: sono
/// di quello di prima.
let past: Past[] = [];

/// Testi di stato con chiavi dedicate (U64): `activity.stale` non riusa
/// `activity.none` — «nessun lavoro» e «lista non aggiornata» sono due fatti
/// diversi, e comporli dalla stessa chiave li confonderebbe.
type P8Key = "activity.stale" | "activity.retry" | "activity.status" | "activity.progress";
function activityText(key: P8Key, args: Record<string, string | number> = {}): string {
  switch (key) {
    case "activity.stale":
      return t("activity.stale", { reason: String(args["reason"] ?? t("activity.title")) });
    case "activity.retry":
      return t("activity.retry", args);
    case "activity.status":
      return typeof args["state"] === "number" && args["state"] > 0
        ? t("activity.count", { count: args["state"] })
        : t("activity.title", args);
    case "activity.progress":
      return t("activity.progress", { done: args["done"] ?? 0, total: args["total"] ?? 0 });
  }
}
export function mountActivity(lifetime: Lifetime): void {
  const epoch = ++activityEpoch;
  lifetime.add(() => {
    if (epoch !== activityEpoch) return;
    activityEpoch++;
    // Invalida ogni `request()` in volo, così una risposta tardiva non riporta
    // lavori né avvisi di un pannello smontato.
    generation++;
    askedOf = null;
    waiting = null;
    jobs = [];
    stale = false;
    staleReason = "";
    opener = null;
    finished = [];
    past = [];
    named.clear();
    tellers.clear();
    endings.clear();
    open = false;
  });
  const activityButton = document.getElementById("activity-button");
  if (activityButton) {
    // Aperto col puntatore, il fuoco torna dove si stava lavorando, non sul
    // pulsante che il clic ha toccato (UX-202).
    const returnTo = focusBeforePress(activityButton, lifetime);
    lifetime.listen(activityButton, "click", () => {
      const from = returnTo();
      if (open) closeActivity();
      else {
        opener = from;
        open = true;
        // Aprire è il secondo momento in cui conviene riconciliare: costa una query
        // e toglie di mezzo ogni deriva accumulata mentre nessuno guardava.
        void request();
        redraw();
        panelFirstFocusable()?.focus();
      }
    });
  }
  lifetime.add(registerBellJobs((list) => {
    if (jobs.length === 0) return false;
    for (const job of jobs) {
      const item = document.createElement("li");
      item.className = "at-job";
      item.dataset.job = job.id;
      const head = document.createElement("div");
      head.className = "at-l";
      const title = document.createElement("b");
      title.textContent = labelOf(job);
      const stop = document.createElement("button");
      stop.type = "button";
      stop.className = "av-a";
      stop.textContent = t("app.cancel");
      stop.addEventListener("click", () => void cancel(job));
      head.append(title, stop);
      const bar = document.createElement("progress");
      if (job.progress && job.progress.total !== null && job.progress.total > 0) {
        bar.max = job.progress.total;
        bar.value = job.progress.done;
      }
      const meta = document.createElement("span");
      meta.className = "at-s";
      meta.textContent = job.progress && job.progress.total !== null && job.progress.total > 0
        ? `${job.progress.done} / ${job.progress.total}`
        : t("finestra.bell.running");
      item.append(head, bar, meta);
      list.append(item);
    }
    return true;
  }));
  lifetime.add(() => syncBellRing({ mode: "none" }));
  const close = document.getElementById("activity-close");
  if (close) {
    lifetime.listen(close, "click", () => closeActivity());
  }
  const panel = document.getElementById("activity-panel");
  if (panel) {
    // Chi apre le notifiche chiude questo (UX-002): il fuoco torna al bottone
    // solo se stava qui dentro.
    lifetime.add(
      registerDock(panel, () => {
        if (!open) return;
        const held = panel.contains(document.activeElement);
        const back = opener;
        open = false;
        opener = null;
        redraw();
        if (held && back?.isConnected) back.focus();
      }),
    );
    lifetime.listen(panel, "keydown", (e: KeyboardEvent) => {
      // C03: Escape chiude il pannello; nessun trap parallelo — il pannello è un
      // drawer non modale, quindi non intrappola il tab (trapFocus resta alle
      // modali: palette, ricerca, impostazioni). C04: il fuoco torna al trigger.
      if (e.key === "Escape") {
        e.preventDefault();
        closeActivity();
      }
    });
  }

  // Si ascolta **tutto** e si sceglie dentro `applica`: la regola sta in una
  // funzione sola, e questo pannello non si iscrive a cinque tipi che poi
  // qualcuno dimentica di allineare al contratto.
  lifetime.add(
    onAnyEvent((eventNotice) => {
      // Nel cambio da vault A a vault B, A si chiude dopo che B è già aperto:
      // il `vault_closed` di un altro vault non deve toccare lo stato di questo.
      // Quello di A arriva quando la finestra lo ha lasciato e nomina ancora
      // lui: i lavori già partiti, l'indice per primo, sono di B.
      if (eventNotice.event.type === "vault_closed") {
        const current = openVaultRoot();
        if (isLeftVault(eventNotice.event.root)) return;
        if (current !== undefined && eventNotice.event.root !== current) return;
      }
      // Il dubbio della query fallita è del vault di prima: cambio vault non
      // eredita né lista né stale (I04/R07-R08) — la verità la ridà la query.
      if (eventNotice.event.type === "vault_opened" || eventNotice.event.type === "vault_closed") {
        // Invalida le `request()` partite per il vault di prima.
        generation++;
        waiting = null;
        stale = false;
        staleReason = "";
        finished = [];
        past = [];
        named.clear();
        tellers.clear();
        endings.clear();
      }
      if (waiting) recordWhileWaiting(waiting, eventNotice);
      const told = toldOf(eventNotice);
      const resultNotice = noticeOf(eventNotice, jobs);
      if (resultNotice && eventNotice.event.type === "job_done") {
        // L'esito che chi ha chiesto il lavoro ha detto a parole sue resta così
        // anche nella memoria del centro: un nome che arriva dopo non lo rifà.
        const item = told ? { text: told.text, tone: told.tone } : resultNotice;
        past = remember(past, { ...item, when: Date.now(), id: eventNotice.event.id });
      }
      const result = apply(jobs, eventNotice);
      jobs = result.jobs;
      const completed = eventNotice.event;
      if (completed.type === "job_done") {
        named.delete(completed.id);
        const artifacts = exportArtifacts(eventNotice);
        const notes = artifacts === null ? [] : exportNotes(eventNotice);
        if (artifacts && (artifacts.length > 0 || notes.length > 0) &&
            !finished.some((report) => report.id === completed.id)) {
          finished.push({
            id: completed.id,
            artifacts: artifacts.map((artifact) => ({ ...artifact, state: "ready", detail: "" })),
            notes,
          });
          // Keep at most two completed exports; byte-bearing reports are
          // bounded by the producer's 32 MiB cap and released on vault close.
          dropOldExports();
        } else if (artifacts === null && exportReport(eventNotice)) {
          // Un export riuscito i cui artefatti non passano la validazione:
          // tacere vorrebbe dire un file promesso che non arriva mai.
          notify(t("activity.artifact_invalid"), "guasto");
        }
      }
      // Gli altri eventi non sostituiscono una query fallita: `stale` torna
      // falso solo quando una `request()` riesce o quando il vault cambia.
      if (result.reconcile) {
        redraw();
        void request();
      } else {
        redraw();
      }
      // L'esito di un lavoro lungo è l'unico dei tre eventi del ciclo che l'utente
      // deve **leggere**: gli altri due li racconta la riga.
      if (told) notify(told.text, told.tone, told.actions ?? []);
      else if (resultNotice) notify(resultNotice.text, resultNotice.tone, undefined, resultNotice.quiet ? { quiet: true } : {});
    }),
  );
  // L'apertura di un vault si annuncia prima che la finestra ci entri: l'elenco
  // chiesto allora era ancora del vault di prima. Se non si è chiesto niente
  // l'annuncio deve ancora arrivare, e chiederà lui.
  lifetime.add(on("vault", () => {
    if (askedOf !== null && openVaultRoot() !== askedOf) void request();
  }));
  // La lingua che cambia rifà il pulsante e le righe: il pulsante porta un
  // conteggio, quindi il testo fermo di `index.html` non lo può possedere.
  lifetime.add(onLanguage(redraw));

  redraw();
}

/// Apre il centro attività senza prendergli il fuoco: chi ha appena chiesto un
/// export ci vede il lavoro che gira e poi il file da salvare, e intanto resta
/// dove stava. Senza il pannello (una shell che non lo monta) non fa niente.
export function showActivity(): void {
  if (open || !document.getElementById("activity-panel")) return;
  open = true;
  void request();
  redraw();
}

function closeActivity(): void {
  open = false;
  redraw();
  if (opener?.isConnected) opener.focus();
  opener = null;
}

function panelFirstFocusable(): HTMLElement | null {
  const panel = document.getElementById("activity-panel");
  if (!panel) return null;
  return focusableElements(panel)[0] ?? panel;
}

function recordWhileWaiting(delta: WaitDelta, notice: KernelNotice): void {
  switch (notice.event.type) {
    case "job_started": {
      const { id, job } = notice.event;
      if (!delta.done.has(id) && !delta.started.has(id)) {
        delta.started.set(id, { id, job, progress: null });
      }
      break;
    }
    case "job_progress": {
      const { id, progress } = notice.event;
      if (!delta.done.has(id)) delta.progress.set(id, progress);
      break;
    }
    case "job_done": {
      const { id } = notice.event;
      delta.done.add(id);
      delta.started.delete(id);
      delta.progress.delete(id);
      break;
    }
  }
}

/// Fonde la risposta della query con gli eventi arrivati mentre aspettava:
/// toglie i lavori finiti intanto, aggiunge quelli partiti senza doppioni e
/// tiene l'avanzamento più recente arrivato dagli eventi.
function mergeJobs(fresh: readonly JobRow[], delta: WaitDelta): JobRow[] {
  const merged: JobRow[] = [];
  const seen = new Set<string>();
  for (const item of fresh) {
    if (delta.done.has(item.id) || seen.has(item.id)) continue;
    seen.add(item.id);
    const latest = delta.progress.get(item.id);
    merged.push(latest ? { ...item, progress: latest } : item);
  }
  for (const item of delta.started.values()) {
    if (delta.done.has(item.id) || seen.has(item.id)) continue;
    seen.add(item.id);
    const latest = delta.progress.get(item.id);
    merged.push(latest ? { ...item, progress: latest } : item);
  }
  return merged;
}

/// Richiede l'elenco al kernel. Un vault che non c'è o che non risponde lascia
/// l'elenco com'era: un centro attività vuoto per un errore direbbe «non sta
/// girando niente», che è la bugia peggiore che questo pannello possa dire.
/// La lista conservata si segnala come non aggiornata con retry (R05/U64/S17):
/// il recupero sta sull'evento/overflow che la richiama, o sul Riprova.
async function request(): Promise<void> {
  const mine = ++generation;
  askedOf = openVaultRoot();
  // Ogni richiesta riparte pulita: ciò che è arrivato prima che partisse è già
  // nello stato vivo che `activeJobs()` legge nel kernel.
  const delta: WaitDelta = { done: new Set(), started: new Map(), progress: new Map() };
  waiting = delta;
  try {
    const fresh = (await activeJobs()).map(fromStatus);
    if (mine !== generation) return;
    waiting = null;
    jobs = mergeJobs(fresh, delta);
    stale = false;
    staleReason = "";
  } catch (e) {
    if (mine !== generation) return;
    waiting = null;
    // Conserva la lista precedente e alza stale: la riconciliazione riparte al
    // prossimo evento/overflow o al Riprova — mai un retry loop nuovo.
    stale = true;
    staleReason = errorText(e);
  }
  redraw();
}

function fromStatus(status: JobStatus): JobRow {
  return { id: status.id, job: status.job, progress: status.progress };
}

function redraw(): void {
  if (jobs.length === 0) {
    syncBellRing({ mode: "none" });
  } else {
    const det = jobs.filter((job) => job.progress && job.progress.total !== null && job.progress.total > 0);
    if (det.length > 0) {
      const avg = det.reduce((sum, job) => sum + job.progress!.done / job.progress!.total!, 0) / det.length;
      syncBellRing({ mode: "det", fraction: avg });
    } else {
      syncBellRing({ mode: "ind" });
    }
  }
  const button = document.getElementById("activity-button");
  if (button) {
    // U64: titolo/stato reale — il conteggio quando c'è, mai uno stato inventato
    // quando la lista è non aggiornata: quello lo dice il banner nel pannello.
    const label = activityText("activity.status", { state: jobs.length });
    drawCountButton(button, "activity", label, jobs.length);
    button.classList.toggle("in-corso", jobs.length > 0);
    button.setAttribute("aria-expanded", String(open));
    setTooltip(button, label);
  }

  const panel = document.getElementById("activity-panel");
  if (!panel) return;
  showPanel(panel, open);
  if (!open) return;

  const list = panel.querySelector("#activity-list");
  if (!(list instanceof HTMLElement)) return;
  list.replaceChildren();
  // R05/U64/S17: query fallita = lista precedente + stale esplicito con retry.
  // Nessun-job e lista-non-aggiornata restano due righe diverse: la prima dice
  // che non gira niente, la seconda che non lo si sa più — e non stanno mai
  // insieme: sotto una lista non aggiornata «nessun lavoro» sarebbe proprio la
  // bugia che lo stato esplicito serve a evitare.
  if (stale) list.appendChild(staleNote());
  if (!stale && jobs.length === 0 && finished.length === 0 && past.length === 0) {
    const empty = document.createElement("li");
    empty.className = "muted";
    empty.textContent = t("activity.none");
    list.appendChild(empty);
  }
  for (const job of jobs) list.appendChild(row(job));
  for (const report of finished) {
    for (const artifact of report.artifacts) {
      const item = document.createElement("li");
      item.className = "activity-row";
      const label = document.createElement("span");
      label.className = "activity-label";
      label.textContent = artifact.path;
      item.append(label);
      const status = document.createElement("span");
      status.setAttribute("role", "status");
      if (artifact.state === "saved") {
        status.textContent = t("activity.artifact_saved", { path: artifact.detail });
      } else if (artifact.content.kind === "delivered") {
        status.textContent = t("activity.artifact_delivered", { size: artifact.content.value });
      } else {
        status.textContent = artifact.state === "saving" ? t("activity.artifact_saving") :
          artifact.state === "printing" ? t("activity.artifact_printing") :
            artifact.state === "failed" ? t("activity.artifact_failed", { reason: artifact.detail }) :
              artifact.detail || t("activity.artifact_ready");
        const busy = artifact.state === "saving" || artifact.state === "printing";
        // Le azioni del file stanno in un gruppo solo, in fila: la griglia
        // della riga ha un posto per un'azione (quello di «Annulla» nei
        // lavori in corso), e due pulsanti in quel posto finivano uno sopra
        // l'altro, col clic su «Salva…» che arrivava a «Stampa…» (IMP-129).
        const actions = document.createElement("span");
        actions.className = "activity-actions";
        const save = document.createElement("button");
        save.type = "button";
        save.className = "link-button";
        save.textContent = t("activity.artifact_save");
        save.disabled = busy;
        save.addEventListener("click", () => void persistArtifact(report, artifact));
        actions.append(save);
        // Un PDF si stampa anche: passa al lettore del sistema, e i byte
        // restano per salvarlo.
        if (artifact.media_type === "application/pdf") {
          const print = document.createElement("button");
          print.type = "button";
          print.className = "link-button";
          print.textContent = t("activity.artifact_print");
          print.disabled = busy;
          print.addEventListener("click", () => void printArtifact(report, artifact));
          actions.append(print);
        }
        item.append(actions);
      }
      item.append(status);
      list.append(item);
    }
    // Le note dell'export, sotto i suoi file: un'informazione è tenue, un
    // avviso e un errore no, e lo dicono anche a parole.
    for (const note of report.notes) {
      const item = document.createElement("li");
      item.className = note.level === "info" ? "muted" : "activity-row";
      const message = clipNote(transferNoteText(note));
      item.textContent = note.level === "info" ? message : t(`activity.note.${note.level}`, { message });
      list.append(item);
    }
  }
  if (past.length > 0) {
    // Con un lavoro in corso la sezione dice che quelli sotto sono finiti; da
    // sola non serve, e il titolo sarebbe una parola in più sopra niente.
    if (jobs.length > 0) {
      const title = document.createElement("li");
      title.className = "muted";
      title.textContent = t("activity.recent");
      list.append(title);
    }
    for (const item of past) list.append(pastRow(item));
  }
}

/// Una riga dello storico: l'esito e l'ora, nella lingua della shell. Il tono
/// lo porta l'attributo, come nel centro notifiche: un lavoro fallito non si
/// legge come uno riuscito.
function pastRow(item: Past): HTMLLIElement {
  const el = document.createElement("li");
  el.className = "activity-row";
  el.dataset.tone = item.tone;
  const text = document.createElement("span");
  text.className = "activity-label";
  text.textContent = item.text;
  // Un esito fallito può essere lungo: la riga lo ellissa, il suggerimento lo
  // ridice intero.
  setTooltip(text, item.text);
  const time = document.createElement("span");
  time.className = "muted";
  time.textContent = relativeTime(item.when);
  setTooltip(time, exactTime(item.when));
  el.append(text, time);
  return el;
}

/// Oltre due esportazioni finite se ne va una: prima chi non ha più file da
/// salvare, poi la più vecchia, e in quel caso lo si dice. Quella che si sta
/// salvando o stampando aspetta la fine.
function dropOldExports(): void {
  while (finished.length > 2) {
    const older = finished.slice(0, -1);
    const busy = (report: FinishedExport): boolean =>
      report.artifacts.some((each) => each.state === "saving" || each.state === "printing");
    const unsaved = (report: FinishedExport): FinishedArtifact[] =>
      report.artifacts.filter((each) => each.content.kind === "bytes");
    const gone = older.find((report) => unsaved(report).length === 0) ?? older.find((report) => !busy(report));
    if (!gone) return;
    finished = finished.filter((report) => report !== gone);
    const lost = unsaved(gone);
    if (lost.length > 0) {
      notify(plural(lost.length, "activity.artifact_dropped.one", "activity.artifact_dropped.other", { file: lost[0]!.path }), "guasto");
    }
  }
}

async function persistArtifact(report: FinishedExport, artifact: FinishedArtifact): Promise<void> {
  if (artifact.state === "saving" || artifact.state === "printing" || artifact.content.kind !== "bytes" ||
      !finished.includes(report)) return;
  const bytes = artifact.content.value;
  const epoch = activityEpoch;
  artifact.state = "saving";
  artifact.detail = "";
  redraw();
  try {
    const basename = artifact.path.slice(artifact.path.lastIndexOf("/") + 1);
    const outcome = await api.saveArtifact(basename, artifact.media_type, Uint8Array.from(bytes));
    if (epoch !== activityEpoch || !finished.includes(report)) return;
    if (outcome.status === "saved") {
      artifact.state = "saved";
      artifact.detail = outcome.path;
      artifact.content = { kind: "delivered", value: String(bytes.length) };
    } else {
      artifact.state = "ready";
      artifact.detail = t("activity.artifact_cancelled");
    }
  } catch (error) {
    if (epoch !== activityEpoch || !finished.includes(report)) return;
    artifact.state = "failed";
    artifact.detail = errorText(error);
  }
  // Mentre si salvava non poteva andarsene.
  dropOldExports();
  redraw();
}

/// «Stampa…» su un PDF: l'host lo apre nel programma che il sistema usa per i
/// PDF, e da lì si stampa con la finestra di stampa del sistema. I byte
/// restano: il PDF si può ancora salvare.
async function printArtifact(report: FinishedExport, artifact: FinishedArtifact): Promise<void> {
  if (artifact.state === "saving" || artifact.state === "printing" || artifact.content.kind !== "bytes" ||
      !finished.includes(report)) return;
  const bytes = artifact.content.value;
  const epoch = activityEpoch;
  artifact.state = "printing";
  artifact.detail = "";
  redraw();
  try {
    const basename = artifact.path.slice(artifact.path.lastIndexOf("/") + 1);
    const outcome = await api.printArtifact(basename, artifact.media_type, Uint8Array.from(bytes));
    if (epoch !== activityEpoch || !finished.includes(report)) return;
    artifact.detail = outcome.status === "opened" ? t("activity.artifact_printed") :
      outcome.status === "no_viewer" ? t("activity.artifact_print_no_viewer") :
        t("activity.artifact_print_unwritable", { reason: outcome.reason });
  } catch (error) {
    if (epoch !== activityEpoch || !finished.includes(report)) return;
    artifact.detail = t("activity.artifact_print_failed", { reason: errorText(error) });
  }
  artifact.state = "ready";
  dropOldExports();
  redraw();
}

/// La riga «non aggiornata»: testo + tooltip sullo stesso fatto, azione Riprova
/// che richiama la query — su evento/overflow, non in loop. Solo hook esistenti
/// (`muted`, `link-button`): nessuna nuova classe senza P8 (ownership sua).
function staleNote(): HTMLLIElement {
  const note = document.createElement("li");
  note.className = "muted";
  const label = document.createElement("span");
  const text = activityText("activity.stale", { reason: staleReason || t("activity.title") });
  label.textContent = text;
  setTooltip(label, text);
  const retry = document.createElement("button");
  retry.type = "button";
  retry.className = "link-button";
  retry.textContent = activityText("activity.retry");
  retry.addEventListener("click", () => void request());
  note.append(label, document.createTextNode(" "), retry);
  return note;
}

function row(job: JobRow): HTMLLIElement {
  const el = document.createElement("li");
  el.className = "activity-row";

  const text = document.createElement("span");
  text.className = "activity-label";
  const label = labelOf(job);
  text.textContent = label;
  // Il nome intero, che la riga può ellissare: l'id del job e il suo numero
  // non dicono niente a chi legge.
  setTooltip(text, label);

  // U64: progresso reale o indeterminato — mai una barra a metà inventata, mai
  // una percentuale composta da testo (l'età del job non è un dato mostrato).
  // Indeterminato = `progress` nativo senza valore: il browser disegna l'attesa.
  const bar = document.createElement("progress");
  if (job.progress && job.progress.total !== null && job.progress.total > 0) {
    bar.max = job.progress.total;
    bar.value = job.progress.done;
    const state = document.createElement("span");
    state.className = "muted";
    state.textContent = activityText("activity.progress", {
      done: job.progress.done,
      total: job.progress.total,
    });
    setTooltip(state, activityText("activity.progress", {
      done: job.progress.done,
      total: job.progress.total,
    }));
    el.append(text, bar, state, stopButton(job));
  } else {
    el.append(text, bar, stopButton(job));
  }
  return el;
}

// U64: annullamento solo se supportato. Il contratto non distingue i job
// annullabili — `cancel_job` accetta qualunque id e risponde di sì anche per
// un job appena finito — quindi il pulsante c'è sempre, e il «non
// supportato» si legge nell'esito: `unknown_job` è il job che non c'è più,
// e la riga la toglie il `job_done` che arriva, non questo errore.
function stopButton(job: JobRow): HTMLButtonElement {
  const stop = document.createElement("button");
  stop.type = "button";
  stop.className = "link-button";
  stop.textContent = t("app.cancel");
  setTooltip(stop, t("activity.stop"));
  stop.addEventListener("click", () => void cancel(job));
  return stop;
}
/// Fermare è alzare una bandiera, e da lì in poi l'host del job gli dice di no
/// (decisione 0032). La riga **non** si toglie qui: la toglie il `job_done` che
/// arriva, perché un lavoro annullato ha comunque un esito — e toglierla prima
/// racconterebbe che si è fermato, quando invece si sta fermando.
async function cancel(job: JobRow): Promise<void> {
  try {
    await api.cancelJob(job.id, ...vaultArg(openVaultRoot()));
  } catch (e) {
    // C06: l'errore resta tipizzato fino alla presentazione — `kind` sceglie il
    // ramo, `message` la frase. `unknown_job` non toglie la riga: il job che non
    // c'è più sparisce col suo `job_done`, e un errore qui non è la prova che
    // sia finito.
    const plugin = asPluginError(e);
    if (plugin?.kind === "unknown_job") return;
    notify(t("activity.stop_failed", { job: labelOf(job), reason: errorText(e) }), "guasto");
  }
}
