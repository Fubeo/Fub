// I campi aperti che scrivono **fuori** dal testo della loro superficie: il
// foglietto di un PDF, la cella di una Base, il titolo e le proprietà di una
// nota. La sessione del documento non sa che tengono del testo, perché ciò che
// scrivono è un altro documento, un comando o il nome del file, e scrivono
// quando si chiudono (Invio, il fuoco che se ne va). Qui si dichiarano a chi
// porta via la pagina: la chiusura, il vault, la ricarica.
import { t } from "../i18n/strings";
import { belongsTo, openLayers } from "../kit/layers";
import { declareTyped, setKeeper, typedForms, type TypedForm } from "../kit/typed";
import type { Teardown } from "../ui/lifetime";
import { notify, showBesideField } from "../ui/notify";
import { HELD_WAIT_MS, heldReason, inTime, LEAVE_WAIT_MS, stillSilent, withExit, type Closing, type HeldRefusal } from "./document-session-held";

export interface OpenField {
  /// Di che cosa si parla nell'avviso: il documento, o la proprietà.
  name(): string;
  /// Tiene del testo non ancora scritto, o la sua scrittura è in volo.
  holds(): boolean;
  /// Il testo che scriverebbe adesso, per non scriverlo due volte; `null` se è
  /// già partito e si aspetta soltanto.
  text(): string | null;
  /// La scrittura partita per ultima, che la distingue da quelle di prima: un
  /// host che tace su una non vale per la prossima. Di serie il campo.
  mark?(): object | null;
  /// Lo scrive adesso, e aspetta che sia scritto. Se non si può rifiuta con la
  /// ragione, e il testo resta dov'è.
  commit(): void | Promise<void>;
  /// Il rifiuto dice già come uscirne (una scelta da fare). Di serie si dice che
  /// Esc nel campo lascia il testo di prima: chi si dichiara deve farlo.
  explained?(): boolean;
  /// Dove sta, per chi chiude soltanto una parte della pagina (una scheda, un
  /// riquadro): il campo o la sua superficie, `null` se non sta da nessuna parte
  /// (una scrittura in volo). Senza `at` il campo non è di nessuna scheda: è di
  /// chi tiene il testo da sé anche quando la sua pagina se ne va, e lo rimette o
  /// lo dice (le Impostazioni). Lì si ferma solo chi porta via la pagina intera.
  at?(): Node | null;
}

const fields = new Set<OpenField>();

/// Dichiara un campo, finché non si chiama il disposer.
export function declareField(field: OpenField): Teardown {
  fields.add(field);
  return () => fields.delete(field);
}

/// Un campo che un clic fuori **non** scrive: serve un gesto (inviare,
/// confermare), e chi porta via la pagina non lo fa al posto di chi scrive.
export interface UnsentField {
  name(): string;
  /// Il controllo che tiene il testo adesso, a cui torna il fuoco. Fuori dalla
  /// pagina non tiene più niente.
  field(): HTMLElement | null;
  /// Il testo è diverso da quello di prima, e nessuno l'ha confermato.
  holds(): boolean;
  /// Il gesto che lo scrive, da dire nell'avviso.
  readonly gesture: "send" | "confirm";
  /// Una scelta da fare prima (il valore è cambiato sotto), se c'è.
  conflict?(): string | null;
}

/// Dichiara un campo che aspetta un gesto: finché tiene del testo ci si ferma, a
/// ogni chiusura, col testo e il fuoco nel campo e l'avviso che dice come
/// uscirne. Esc deve lasciare il testo, come per ogni campo dichiarato.
export function declareUnsent(unsent: UnsentField): Teardown {
  return declareTyped({
    name: () => unsent.name(),
    field: () => unsent.field(),
    holds: () => unsent.field()?.isConnected === true && unsent.holds(),
    gesture: unsent.gesture,
    conflict: () => unsent.conflict?.() ?? null,
  });
}

function unsentField(unsent: TypedForm): OpenField {
  return {
    name: () => unsent.name(),
    holds: () => unsent.field()?.isConnected === true && unsent.holds(),
    text: () => null,
    commit: () => {
      unsent.field()?.focus({ preventScroll: true });
      const conflict = unsent.conflict?.() ?? null;
      if (conflict !== null) throw new Error(withExit(conflict));
      throw new Error(t(unsent.gesture === "send" ? "document.held_unsent" : "document.held_unconfirmed"));
    },
    explained: () => true,
    at: () => unsent.field(),
  };
}

/// Un testo non inviato il cui campo si è chiuso senza che chi scriveva lo
/// lasciasse: lo tiene ancora chi lo dichiara.
export interface KeptText {
  name(): string;
  holds(): boolean;
  /// La superficie a cui appartiene, come `OpenField.at`.
  at(): Node | null;
  /// Riapre il campo col testo dentro, e gli dà il fuoco.
  reopen(): void;
}

/// Dichiara un testo tenuto da parte: vale come un campo di `declareUnsent`, che
/// chi porta via la pagina riapre per mostrarlo. Non sopra un altro riquadro col
/// suo testo a metà, che si contenderebbe il fuoco: lì torna la volta dopo.
export function declareKept(kept: KeptText): Teardown {
  return declareField({
    name: () => kept.name(),
    holds: () => kept.holds(),
    text: () => null,
    commit: () => {
      if (openLayers() === 0 || !typedForms().some((form) => form.holds())) kept.reopen();
      throw new Error(t("document.held_unsent"));
    },
    explained: () => true,
    at: () => kept.at(),
  });
}

// Un clic fuori che non chiude (`kit/held-outside.ts`) dice ciò che direbbe la
// chiusura. Nessuno ha perso niente: è un'informazione, non un guasto.
setKeeper((form) => {
  try {
    void unsentField(form).commit();
  } catch (error) {
    notify(t("document.kept_open", { doc: form.name(), reason: heldReason(error) }).replace(/^: /, ""), "info");
    showBesideField();
  }
});

/// Se `field` sta in ciò che si chiude. Una superficie di cui non si sa da dove
/// è nata conta: meglio una chiusura fermata in più che un testo perso.
function inside(field: OpenField, area: Element): boolean {
  return field.at !== undefined && belongsTo(field.at(), area, true);
}

/// I campi dichiarati, e le finestre e i riquadri in cui si è scritto senza
/// confermare: quelli li conta il kit (`kit/typed.ts`), che non conosce questo
/// stato. Con `closing` non conta ciò che quel giro lascia indietro; con `area`
/// conta soltanto ciò che sta lì.
const holding = (closing?: Closing, area?: Element): OpenField[] => [
  ...fields,
  ...typedForms().map(unsentField),
].filter((field) => field.holds() && !(closing && sameIn(closing.fields, field)) && (!area || inside(field, area)));

/// Le scritture che una chiusura ha aspettato invano, dicendolo, col testo che il
/// campo teneva: la prossima le aspetta poco, e poi le lascia.
const silent = new WeakMap<object, string | null>();

const markOf = (field: OpenField): object => field.mark?.() ?? field;

function sameIn(marks: Pick<WeakMap<object, string | null>, "has" | "get">, field: OpenField): boolean {
  const mark = markOf(field);
  return marks.has(mark) && marks.get(mark) === field.text();
}

/// Di che cosa parlano i campi che tengono del testo.
export function heldFields(): string[] {
  return holding().map((field) => field.name());
}

/// Se la pagina sparisse adesso si perderebbe il testo di un campo.
export function fieldsHold(closing?: Closing, area?: Element): boolean {
  return holding(closing, area).length > 0;
}

/// Mette il fuoco nel campo di `area` che tiene ancora del testo, se il fuoco non
/// è già lì.
export function focusHeld(area: Element): void {
  const at = holding(undefined, area)[0]?.at?.();
  if (at instanceof HTMLElement && !at.contains(document.activeElement)) at.focus({ preventScroll: true });
}

/// Se chi ricarica la pagina va fermato: la ricarica non aspetta nessuna
/// promessa. `unsafe` dice se le superfici hanno testo senza una copia.
///
/// Un campo che scrive quando perde il fuoco non si dichiara, e nella ricarica
/// il fuoco non lo perde: glielo si toglie qui, come con un clic fuori, e si
/// guarda di nuovo che cosa resta da mettere in salvo. Poi il fuoco torna.
/// Non si toglie a chi tiene già (`keep`) o a chi si ferma comunque.
export function asksBeforeLeaving(unsafe: () => boolean, keep: () => boolean = () => false): boolean {
  if (unsafe() || fieldsHold()) return true;
  const field = focusedField();
  if (!field || keep()) return false;
  field.blur();
  const asks = unsafe() || fieldsHold();
  if (field.isConnected && document.activeElement === document.body) field.focus({ preventScroll: true });
  return asks;
}

/// Il campo in cui si scrive adesso, se ce n'è uno.
export function focusedField(): HTMLElement | null {
  const at = document.activeElement as HTMLElement | null;
  return at && (at.isContentEditable || at.matches("input, textarea, select")) ? at : null;
}

/// Un testo già scritto in una chiusura, e il campo che l'ha scritto.
export interface WrittenText {
  readonly field: OpenField;
  readonly name: string;
  readonly text: string;
  /// I campi che c'erano già prima della scrittura: nessuno di loro è quello
  /// ridisegnato al posto suo.
  readonly others: ReadonlySet<OpenField>;
}

/// Se `field` è quello che ha già scritto `text`, anche ridisegnato: lo stesso
/// campo, uno con lo stesso nome, o uno che ha preso il posto di chi non c'è più.
/// Un altro campo con lo stesso testo («sì» in due proprietà), che c'era già
/// quando il primo ha scritto, no.
function alreadyWrote(written: ReadonlySet<WrittenText>, field: OpenField, name: string, text: string): boolean {
  return [...written].some((each) => each.text === text
    && (each.field === field || (!each.others.has(field) && (each.name === name || !fields.has(each.field)))));
}

/// Fa scrivere i campi che tengono del testo, e dice quali non ci sono
/// riusciti. Un campo in cui si scrive intanto ne tiene ancora: chi chiama
/// ricontrolla `fieldsHold`, e richiama con lo stesso `written`: i testi già
/// scritti in questa chiusura. Un campo che dopo una scrittura riuscita tiene
/// ancora lo stesso testo **non si riscrive**: la scrittura può essere un gesto
/// che ripetuto fa altro (una rinomina), e non finirebbe mai (`alreadyWrote`).
///
/// Un host che tace non tiene la finestra aperta per sempre, come per le
/// superfici (`HeldText.record`): con `closing` la prima chiusura lo dice, e la
/// seconda aspetta poco e lascia ciò che tace ancora. Una scrittura partita
/// durante l'attesa ha la sua.
///
/// Con `area` riguarda soltanto i campi che stanno lì (`state/leave-pane.ts`).
export async function commitFields(ms = HELD_WAIT_MS, written = new Set<WrittenText>(), closing?: Closing, area?: Element): Promise<HeldRefusal[]> {
  const held = holding(closing, area).map((field) => {
    const text = field.text();
    const name = field.name();
    return { field, name, text, again: text !== null && alreadyWrote(written, field, name, text) };
  });
  const refused = await Promise.all(held.map(async ({ field, name, text, again }): Promise<HeldRefusal | null> => {
    if (again) return { doc: name, reason: withExit(t("document.held_again")) };
    const told = closing !== undefined && sameIn(silent, field);
    const others = new Set(fields);
    let started = markOf(field);
    try {
      const done = field.commit();
      started = markOf(field);
      if (done) await inTime(done, told ? Math.min(ms, LEAVE_WAIT_MS) : ms);
      // Ha risposto: lo stesso testo riscritto più tardi si aspetta di nuovo per intero.
      silent.delete(started);
      if (text !== null) written.add({ field, name, text, others });
      return null;
    } catch (error) {
      const reason = heldReason(error) || t("document.held_refused");
      if (closing && stillSilent(reason) && markOf(field) === started) {
        if (told && sameIn(silent, field)) {
          closing.fields.set(started, field.text());
          return null;
        }
        silent.set(started, field.text());
        return { doc: name, reason: t("document.held_leave", { reason }) };
      }
      // Anche un rifiuto è una risposta.
      if (!stillSilent(reason)) silent.delete(started);
      return { doc: name, reason: field.explained?.() ? reason : withExit(reason) };
    }
  }));
  return refused.filter((each) => each !== null);
}
