// **Le note che cambiano giorno**: una nota trascinata su un altro giorno del
// calendario, una barra spostata o allungata sulla linea del tempo. Ogni data
// si scrive con `note.property.set`: il valore letto fa da confronto (una nota
// cambiata nel frattempo non si sovrascrive), la data resta nella sua forma
// (l'ora resta), e «Annulla» la rimette allo stesso modo.
//
// Una scrittura chiesta va fino in fondo anche a Base chiusa (#484): l'avviso
// è della shell.
import { errorText, isErrorKind } from "../../host/errors";
import { resolvedLanguage, t } from "../../i18n/strings";
import { notify } from "../../ui/notify";
import { movedDateValue, type IsoDay } from "./calendar";
import { expectedProperty, type BaseExpected, type BaseMutation, type BasePlan, type BaseRow, type BaseSurfaceDeps } from "./data";
import type { TimelineRow } from "./timeline";

interface DateEdit { doc: string; key: string; expected: BaseExpected; value: string }
type Outcome = ReturnType<BaseSurfaceDeps["invokeCommand"]>;
type Prepare = (edits: DateEdit[]) => Promise<BaseMutation[]>;

export interface DateMovePorts {
  /// Il piano letto, `null` se non c'è o la Base è chiusa.
  plan(): BasePlan | null;
  /// Chi prepara le scritture sul file e sulla vista di adesso: il gesto li
  /// tiene fino alla fine, anche se intanto si sceglie un'altra vista.
  preparing(): Prepare;
  write(mutation: BaseMutation): Outcome;
  title(doc: string): string;
  closed(): boolean;
  started(): void;
  /// Il gesto non ha scritto: lo dice dove si vede. `day` è dov'era la nota.
  unwritten(message: string, day?: IsoDay | null): void;
  finished(): Promise<void>;
}

export interface DateMoves {
  /// Una nota in viaggio: niente altri gesti finché la scrittura non è finita.
  readonly busy: boolean;
  note(row: BaseRow, day: IsoDay): Promise<void>;
  span(row: TimelineRow, dates: { start?: IsoDay; end?: IsoDay }): Promise<void>;
}

const dateFormat = (day: IsoDay): string => new Intl.DateTimeFormat(resolvedLanguage(), { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
  .format(new Date(`${day}T00:00:00Z`));

/// L'inverso di `edit`: rimette la data di prima solo se nella nota c'è ancora
/// quella scritta da qui. `null` se il valore letto non è una data.
function inverse(edit: DateEdit): DateEdit | null {
  if (edit.expected.kind !== "value") return null;
  const read = edit.expected.value as { kind: string; value: { year: number; month: number; day: number } };
  const { year, month, day } = read.value;
  const two = (n: number): string => String(n).padStart(2, "0");
  const before = movedDateValue(read, `${String(year).padStart(4, "0")}-${two(month)}-${two(day)}`);
  if (before === null) return null;
  const [y, m, d] = (JSON.parse(edit.value) as string).slice(0, 10).split("-").map(Number);
  return { ...edit, expected: { kind: "value", value: { ...read, value: { ...read.value, year: y, month: m, day: d } } }, value: JSON.stringify(before) };
}

export function dateMoves(ports: DateMovePorts): DateMoves {
  let moving = false;

  // Ciò che è già scritto si rimette, anche a Base chiusa, perché la barra non
  // resti a metà. Non con l'annulla del vault, che disfa l'ultima operazione di
  // chiunque: si riscrive la data di prima, e solo sopra la nostra. Falso se
  // non si può.
  const putBack = async (written: DateEdit[], prepare: Prepare): Promise<boolean> => {
    if (written.length === 0) return true;
    try {
      const back = written.map(inverse).filter((edit) => edit !== null);
      if (back.length < written.length) return false;
      for (const mutation of await prepare(back)) await ports.write(mutation);
      return true;
    } catch { return false; }
  };

  // «Annulla» di uno spostamento: le date di prima, solo sopra quelle scritte
  // da qui. Se una è cambiata intanto non si tocca niente: quella già rimessa
  // torna com'era.
  const undoMove = async (edits: DateEdit[], prepare: Prepare, name: string): Promise<void> => {
    const back = edits.map(inverse).filter((edit) => edit !== null);
    let done = 0;
    try {
      for (const mutation of await prepare(back)) { await ports.write(mutation); done++; }
      notify(t("base.date.undone", { note: name }), "info");
    } catch (failure) {
      const whole = await putBack(back.slice(0, done), prepare);
      notify(!whole ? t("base.timeline.half", { note: name, reason: errorText(failure) })
        : isErrorKind(failure, "conflict") ? t("base.date.undo_conflict", { note: name })
          : t("commands.undo_failed_doc", { doc: name, reason: errorText(failure) }), "guasto");
    } finally { await ports.finished(); }
  };

  const note = async (row: BaseRow, day: IsoDay): Promise<void> => {
    const key = ports.plan()?.dateKey;
    if (!key || moving) return;
    const value = movedDateValue(row.properties[key], day);
    if (value === null) return;
    const name = ports.title(row.doc);
    const prepare = ports.preparing();
    moving = true;
    ports.started();
    try {
      const edits: DateEdit[] = [{ doc: row.doc, key, expected: expectedProperty(row, key), value: JSON.stringify(value) }];
      const mutations = await prepare(edits);
      let outcome: Awaited<Outcome> | undefined;
      for (const mutation of mutations) outcome = await ports.write(mutation);
      const undo = outcome?.undo;
      notify(t("base.calendar.moved", { note: name, date: dateFormat(day) }), "info", undo
        ? { label: t("app.undo"), hint: typeof undo.label === "string" ? undo.label : undefined, run: () => void undoMove(edits, prepare, name) }
        : undefined);
    } catch (failure) {
      // Niente è stato scritto: la nota resta dov'era, e il calendario la
      // rilegge com'è ora. A Base chiusa non c'è un calendario che la
      // mostri: l'avviso dice il motivo.
      const message = isErrorKind(failure, "conflict") && !ports.closed() ? t("base.calendar.conflict", { note: name }) : t("base.calendar.failed", { note: name, reason: errorText(failure) });
      ports.unwritten(message, row.day);
    } finally {
      moving = false;
      await ports.finished();
    }
  };

  // Le date di una barra spostata: una `note.property.set` per proprietà. Se
  // la seconda non passa, la prima si rimette. Una sola «Annulla» disfa tutte
  // e due.
  const span = async (row: TimelineRow, dates: { start?: IsoDay; end?: IsoDay }): Promise<void> => {
    const plan = ports.plan();
    if (!plan || moving) return;
    const keys = { start: plan.startKey, end: plan.endKey };
    const edits: DateEdit[] = [];
    for (const edge of ["start", "end"] as const) {
      const day = dates[edge];
      const key = keys[edge];
      if (day === undefined) continue;
      if (!key) return;
      // Inizio e fine sulla stessa proprietà: una data sola.
      if (edits.some((edit) => edit.key === key)) continue;
      const value = movedDateValue(row.properties[key], day);
      if (value === null) return;
      edits.push({ doc: row.doc, key, expected: expectedProperty(row, key), value: JSON.stringify(value) });
    }
    if (edits.length === 0) return;
    const name = ports.title(row.doc);
    const both = row.span.start !== null && row.span.end !== null;
    const start = dates.start ?? row.span.start, end = dates.end ?? row.span.end;
    const said = !both ? t("base.timeline.moved_point", { note: name, date: dateFormat((dates.start ?? dates.end)!) })
      : dates.start !== undefined && dates.end !== undefined ? t("base.timeline.moved_span", { note: name, start: dateFormat(start!), end: dateFormat(end!) })
        : dates.start !== undefined ? t("base.timeline.moved_start", { note: name, date: dateFormat(start!) })
          : t("base.timeline.moved_end", { note: name, date: dateFormat(end!) });
    const prepare = ports.preparing();
    moving = true;
    ports.started();
    let written = 0;
    let undoable = true;
    let hint: string | undefined;
    try {
      for (const mutation of await prepare(edits)) {
        const outcome = await ports.write(mutation);
        written++;
        if (!outcome?.undo) undoable = false;
        else if (typeof outcome.undo.label === "string") hint ??= outcome.undo.label;
      }
      notify(said, "info", undoable ? { label: t("app.undo"), hint, run: () => void undoMove(edits, prepare, name) } : undefined);
    } catch (failure) {
      const half = !(await putBack(edits.slice(0, written), prepare));
      const message = half ? t("base.timeline.half", { note: name, reason: errorText(failure) })
        : isErrorKind(failure, "conflict") && !ports.closed() ? t("base.timeline.conflict", { note: name })
          : t("base.timeline.failed", { note: name, reason: errorText(failure) });
      ports.unwritten(message);
    } finally {
      moving = false;
      await ports.finished();
    }
  };

  return { get busy() { return moving; }, note, span };
}
