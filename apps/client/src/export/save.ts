// «Esporta» dello spazio scrive il PDF nel vault (segnalazione del collaudo
// UX-720): prima chiede dove, con il nome della nota e la cartella della nota
// (o l'ultima scelta in questa sessione), poi manda le pagine dello spazio a
// `pdf.write_pages`, che accoda il lavoro del core. Il lavoro scrive il file
// una volta sola, alla fine, con la scrittura atomica dello storage: un disco
// pieno o una cartella in sola lettura sono un errore che l'avviso dice, e il
// PDF di prima, se si sostituiva, resta com'era.
//
// Il modulo non conosce l'host: chi lo usa (`state/document-controller-export.ts`)
// gli dà il comando, il dialogo, gli avvisi e il centro attività; così la
// strada intera si prova senza l'app.

import type { CommandOutcome, InvokeMode } from "../host/contract";
import { asPluginError, errorText } from "../host/errors";
import { plural, t } from "../i18n/strings";
import { platformSupports } from "../platform/capabilities";
import type { JobTeller } from "../panels/activity";
import type { NoticeAction, Tone } from "../ui/notify";
import { WRITE_COMMAND } from "./headless";
import type { PageListOut } from "./page-list";

/// Ciò che lo spazio consegna quando le pagine sono pronte: l'elenco delle
/// pagine e le scelte della sezione «Uscita».
export interface PdfToWrite {
  readonly pages: PageListOut;
  readonly images: "full" | "light";
  readonly accessible: boolean;
  readonly pdfa: boolean;
}

/// Dove va il PDF: una cartella del vault (`""` è la cartella principale) e
/// il nome del file, che finisce in `.pdf`.
export interface PdfTarget {
  readonly folder: string;
  readonly name: string;
}

/// Ciò che il dialogo mostra: il nome e la cartella proposti, le cartelle fra
/// cui scegliere, e il problema da dire subito (un nome che il core rifiuta).
export interface SaveRequest {
  readonly name: string;
  readonly folder: string;
  readonly folders: readonly string[];
  /// Le cartelle del vault rimaste fuori dall'elenco.
  readonly more: number;
  readonly problem: string | null;
}

export interface SavePdfDeps {
  /// La nota esportata: il PDF prende il suo nome e, la prima volta, la sua
  /// cartella; il core ne legge titolo, autore e lingua.
  readonly doc: string;
  /// Il nome della nota, senza estensione.
  readonly title: string;
  /// Le cartelle del vault per il dialogo; un errore lascia la cartella
  /// principale e quella proposta.
  readonly folders: () => Promise<{ readonly items: readonly string[]; readonly more: number }>;
  /// Il dialogo «Salva il PDF»: `null` se si annulla.
  readonly ask: (request: SaveRequest) => Promise<PdfTarget | null>;
  /// «Il PDF c'è già: lo sostituisci?».
  readonly confirmReplace: (path: string) => Promise<boolean>;
  readonly invoke: (command: string, args: Record<string, unknown>, mode: InvokeMode) => Promise<CommandOutcome>;
  /// Un avviso; quello che rende si ritira quando il fatto è passato.
  readonly notify: (message: string, tone: Tone, actions?: readonly NoticeAction[]) => { withdraw(): void } | void;
  /// Dà un nome al lavoro nel centro attività e chi ne dice la fine.
  readonly follow: (jobId: string, name: () => string, tell: JobTeller) => void;
  /// Mostra il file nella cartella del sistema (`open`: lo apre).
  readonly reveal: (path: string, open: boolean) => void;
  /// L'ultima cartella scelta, per la volta dopo.
  readonly lastFolder: { get(): string | null; set(folder: string): void };
}

/// Il nome del file da quello scritto: gli spazi ai bordi via, `.pdf` in
/// fondo una volta sola. La cartella si sceglie a parte, quindi una barra nel
/// nome è un errore e non una sottocartella nascosta.
export function pdfFileName(typed: string): { readonly name: string } | { readonly problem: string } {
  const base = typed.trim().replace(/\.pdf$/i, "").trim();
  if (base === "") return { problem: t("pdf_export.save.name_empty") };
  if (/[/\\]/.test(base)) return { problem: t("pdf_export.save.name_slash") };
  return { name: `${base}.pdf` };
}

/// Il percorso nel vault di un PDF.
export function pdfPath(target: PdfTarget): string {
  return target.folder === "" ? target.name : `${target.folder}/${target.name}`;
}

/// La cartella di una nota (`""` per la cartella principale).
export function folderOf(doc: string): string {
  const slash = doc.lastIndexOf("/");
  return slash < 0 ? "" : doc.slice(0, slash);
}

/// L'id del lavoro accodato e il percorso che il core ha scritto davvero
/// (normalizzato), dall'effetto `fub.pdf.queued`.
function queuedOf(outcome: CommandOutcome): { readonly job: string; readonly path: string | null } | null {
  const effect = outcome.effect;
  if (effect.kind !== "custom" || effect.ns !== "fub.pdf.queued") return null;
  const payload = effect.payload as { job_id?: unknown; path?: unknown } | null;
  if (typeof payload?.job_id !== "string") return null;
  return { job: payload.job_id, path: typeof payload.path === "string" ? payload.path : null };
}

/// Chiede dove, poi scrive il PDF delle pagine che `build` prepara. `build` si
/// chiama una volta sola, dopo la prima risposta del dialogo: un nome da
/// cambiare o un file da sostituire non rifanno le pagine. Ogni esito ha il
/// suo avviso: annullare non dice niente.
export async function savePdf(build: () => Promise<PdfToWrite | null>, deps: SavePdfDeps): Promise<void> {
  const listed = await deps.folders().catch(() => ({ items: [] as readonly string[], more: 0 }));
  const own = folderOf(deps.doc);
  const last = deps.lastFolder.get();
  const known = (folder: string) => folder === "" || folder === own || listed.items.includes(folder);
  let target: PdfTarget = { folder: last !== null && known(last) ? last : own, name: `${deps.title}.pdf` };
  const folders = [...new Set([own, ...listed.items])].filter((folder) => folder !== "");
  let problem: string | null = null;
  let written: PdfToWrite | null = null;

  for (;;) {
    const chosen = await deps.ask({ name: target.name, folder: target.folder, folders, more: listed.more, problem });
    if (chosen === null) return;
    target = chosen;
    problem = null;
    written ??= await build();
    if (written === null) return;
    const path = pdfPath(target);
    let replace = false;
    for (;;) {
      try {
        const outcome = await deps.invoke(WRITE_COMMAND, {
          pages: JSON.stringify(written.pages),
          target: path,
          replace,
          note: deps.doc,
          images: written.images,
          accessible: written.accessible,
          pdfa: written.pdfa,
        }, "apply");
        deps.lastFolder.set(target.folder);
        queued(outcome, path, replace, deps);
        return;
      } catch (error) {
        const kind = asPluginError(error)?.kind;
        if (kind === "already_exists" && !replace) {
          if (await deps.confirmReplace(path)) {
            replace = true;
            continue;
          }
          // Non si sostituisce: si torna al dialogo, per un altro nome.
          break;
        }
        if (kind === "bad_args") {
          // Un nome che il core non accetta: il dialogo torna e lo dice.
          problem = errorText(error);
          break;
        }
        deps.notify(t("pdf_export.save.not_started", { reason: errorText(error) }), "guasto");
        return;
      }
    }
  }
}

/// La fine di un PDF scritto: dove sta e, se il core ha dovuto lasciare fuori
/// qualcosa che le pagine mostrano, che cosa. Gli altri avvisi (una tabella
/// senza intestazione, un collegamento che il PDF non apre) non tolgono niente
/// di ciò che si legge, e qui tacciono.
export function savedText(path: string, warnings: readonly unknown[] = []): string {
  const fields = (kind: string, field: string) =>
    warnings.flatMap((raw) => {
      const warning = raw as Record<string, unknown> | null;
      return warning?.["avviso"] === kind ? [String(warning[field] ?? "")] : [];
    });
  const images = [...fields("immagine_mancante", "file"), ...fields("immagine_troppo_grande", "file")];
  const drawings = fields("vettore_illeggibile", "motivo").length;
  const letters = [...new Set(fields("lettere_mancanti", "lettere").join(""))];
  const fonts = [...new Set(["mancante", "illeggibile", "non_incorporabile"].flatMap((why) => fields(`carattere_${why}`, "famiglia")))];
  const lost = [
    ...(images.length > 0 ? [plural(images.length, "pdf_export.save.lost.image.one", "pdf_export.save.lost.image.other", { files: listed(images) })] : []),
    ...(drawings > 0 ? [plural(drawings, "pdf_export.save.lost.drawing.one", "pdf_export.save.lost.drawing.other")] : []),
    ...(letters.length > 0 ? [t("pdf_export.save.lost.letters", { letters: listed(letters, " ") })] : []),
    ...(fonts.length > 0 ? [t("pdf_export.save.lost.fonts", { fonts: listed(fonts) })] : []),
    ...(fields("struttura_mancante", "avviso").length > 0 ? [t("pdf_export.save.lost.structure")] : []),
  ];
  if (lost.length === 0) return t("pdf_export.save.done", { path });
  return t("pdf_export.save.done_lost", { path, lost: lost.join("; ") });
}

/// I primi nomi di un elenco, e «…» se ce ne sono altri.
function listed(names: readonly string[], between = ", "): string {
  const shown = names.slice(0, 3).join(between);
  return names.length > 3 ? `${shown}…` : shown;
}

/// Il lavoro è accodato: il centro attività lo mostra col nome del file, e la
/// sua fine si dice con le parole di chi l'ha chiesto.
function queued(outcome: CommandOutcome, asked: string, replace: boolean, deps: SavePdfDeps): void {
  const job = queuedOf(outcome);
  if (job === null) {
    deps.notify(t("pdf_export.save.not_started", { reason: t("pdf_export.save.no_job") }), "guasto");
    return;
  }
  const path = job.path ?? asked;
  // «Fub scrive…» resta finché il lavoro va; la fine lo sostituisce.
  const started = deps.notify(t("pdf_export.save.started", { path }), "info");
  deps.follow(job.job, () => t("pdf_export.save.job", { path }), (end) => {
    started?.withdraw();
    if (end.cancelled) return null;
    if (!end.ok) {
      const key = replace ? "pdf_export.save.failed_kept" : "pdf_export.save.failed";
      return { text: t(key, { path, reason: end.reason }), tone: "guasto" };
    }
    return {
      text: savedText(path, end.warnings),
      tone: "info",
      actions: [
        // «Mostra nella cartella» solo dove c'è un file manager da aprire:
        // sul telefono l'avviso offre soltanto di aprire il PDF.
        ...(platformSupports("fileManager")
          ? [{ label: t("pdf_export.save.reveal"), hint: t("pdf_export.save.reveal_hint"), run: () => deps.reveal(path, false) }]
          : []),
        { label: t("pdf_export.save.open"), hint: t("pdf_export.save.open_hint"), run: () => deps.reveal(path, true) },
      ],
    };
  });
}
