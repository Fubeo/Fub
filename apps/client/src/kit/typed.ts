// Ciò che si è scritto in una finestra o in un riquadro e nessuno ha ancora
// confermato. Chi porta via la pagina (la chiusura, il vault, la ricarica) lo
// legge da `state/open-fields.ts` e si ferma, invece di buttarlo.
//
// Sta nel componente comune e non in ogni modulo: una finestra nuova è coperta
// da quando si apre. Conta solo ciò che si è **battuto** (l'evento `input`),
// non i valori messi dal programma né le scelte da un elenco.
//
// Lo legge anche chi chiude una finestra o un riquadro con un clic fuori
// (`kit/held-outside.ts`): per questo qui si registrano pure i campi che si
// dichiarano da soli (`declareUnsent`).
import type { Teardown } from "../ui/lifetime";
import { belongsTo } from "./layers";

/// Un modulo aperto, visto da chi porta via la pagina.
export interface TypedForm {
  name(): string;
  /// Il campo a cui torna il fuoco.
  field(): HTMLElement | null;
  /// Tiene del testo battuto, diverso da quello di prima e non confermato.
  holds(): boolean;
  /// Il gesto che lo prende, da dire nell'avviso. Di serie `confirm`.
  readonly gesture?: "send" | "confirm";
  /// Una scelta da fare prima (il valore è cambiato sotto), se c'è.
  conflict?(): string | null;
}

export interface TypedWatch {
  /// Ciò che è scritto adesso è stato preso: il modulo resta aperto senza
  /// tenere più niente.
  taken(): void;
  readonly stop: Teardown;
}

/// Come si tiene il conto: `false` per un modulo che non ha niente da perdere
/// (una ricerca), una funzione per chi lo sa meglio dei suoi campi.
export type TypedRule = false | (() => boolean);

type TextControl = HTMLInputElement | HTMLTextAreaElement;

const forms = new Set<TypedForm>();

/// I moduli aperti adesso.
export function typedForms(): readonly TypedForm[] {
  return [...forms];
}

/// Registra un modulo che sa da sé che cosa tiene.
export function declareTyped(form: TypedForm): Teardown {
  forms.add(form);
  return () => forms.delete(form);
}

/// Il modulo che tiene del testo in `root`, o in una superficie nata da lì.
export function heldIn(root: Element): TypedForm | null {
  return [...forms].find((form) => form.holds() && belongsTo(form.field(), root)) ?? null;
}

/// Chi mette il fuoco nel campo e dice come uscirne: le parole sono quelle della
/// chiusura, che stanno in `state/open-fields.ts`.
let keeper = (form: TypedForm): void => form.field()?.focus({ preventScroll: true });

export function setKeeper(keep: (form: TypedForm) => void): void {
  keeper = keep;
}

/// Il testo resta: il fuoco torna nel campo, con l'avviso.
export function keepTyped(form: TypedForm): void {
  keeper(form);
}

/// I tipi in cui non si scrive, e la password, che non è un lavoro da perdere.
const NOT_TEXT = new Set([
  "button", "checkbox", "radio", "submit", "reset", "image", "file", "hidden", "range", "color", "search", "password",
]);

function textControl(node: EventTarget | null): TextControl | null {
  if (node instanceof HTMLTextAreaElement) return node;
  if (!(node instanceof HTMLInputElement) || NOT_TEXT.has(node.type)) return null;
  // Un campo che filtra un elenco: si sceglie dall'elenco, il testo è una ricerca.
  return ["combobox", "searchbox"].includes(node.getAttribute("role") ?? "") ? null : node;
}

/// Il nome di un campo, e quale è fra quelli con lo stesso nome: dice, dopo un
/// ridisegno, quale campo ne sostituisce un altro. `null` senza un nome.
function placeOf(root: HTMLElement, control: TextControl): string | null {
  const name = (each: TextControl): string =>
    each.dataset.key ?? (each.name || each.getAttribute("aria-label") || each.labels?.[0]?.textContent || "");
  const own = name(control);
  if (own === "") return null;
  const alike = [...root.querySelectorAll<TextControl>("input, textarea")].filter((each) => textControl(each) && name(each) === own);
  return `${alike.indexOf(control)} ${own}`;
}

/// Tiene il conto di ciò che si scrive in `root`, finché non si chiama `stop`.
///
/// Il valore di partenza è quello che il campo ha quando prende il fuoco. Un
/// campo in cui si è scritto e che un ridisegno ha tolto conta ancora: il suo
/// testo lo tiene il modulo, che è aperto. Se il ridisegno ne ha messo un altro
/// al suo posto vale quello, col valore di partenza del primo.
export function watchTyped(root: HTMLElement, name: () => string, rule?: TypedRule): TypedWatch {
  if (rule === false) return { taken: () => {}, stop: () => {} };
  const before = new WeakMap<TextControl, string>();
  const typed = new Set<TextControl>();
  const places = new WeakMap<TextControl, string | null>();
  /// I campi già in vista all'ultimo gesto: non sono il rifacimento di nessuno.
  const met = new WeakSet<TextControl>();
  const meet = (): void => {
    for (const control of root.querySelectorAll<TextControl>("input, textarea")) met.add(control);
  };
  /// I campi rifatti prendono il posto di quelli che non ci sono più.
  const follow = (): void => {
    const gone = [...typed].filter((control) => !root.contains(control) && places.get(control));
    if (gone.length === 0) return;
    const here = new Map([...root.querySelectorAll<TextControl>("input, textarea")]
      .filter((control) => textControl(control)).map((control) => [placeOf(root, control), control]));
    for (const old of gone) {
      const place = places.get(old) ?? null;
      const now = here.get(place);
      if (!now) continue;
      typed.delete(old);
      // C'era già: il campo di prima è stato tolto con la sua riga, e questo è
      // salito al suo posto.
      if (met.has(now)) continue;
      typed.add(now);
      before.set(now, before.get(old) ?? "");
      places.set(now, place);
    }
    // Da qui anche i campi rifatti si conoscono: tolta poi la riga di uno, quello
    // che sale al suo posto non è il suo rifacimento.
    meet();
  };
  const onFocus = (event: Event): void => {
    const control = textControl(event.target);
    follow();
    meet();
    if (control && !typed.has(control)) before.set(control, control.value);
  };
  const onInput = (event: Event): void => {
    const control = textControl(event.target);
    if (!control) return;
    follow();
    meet();
    if (!before.has(control)) before.set(control, control.defaultValue);
    // Tornato com'era non tiene più niente: un valore che il programma vi
    // scrive dopo non è testo di chi scrive.
    if (control.value === before.get(control)) {
      typed.delete(control);
      return;
    }
    typed.add(control);
    places.set(control, placeOf(root, control));
  };
  const changed = (): TextControl[] => {
    follow();
    return [...typed].filter((control) => control.value.trim() !== (before.get(control) ?? "").trim());
  };
  root.addEventListener("focusin", onFocus, true);
  root.addEventListener("input", onInput, true);
  const form: TypedForm = {
    name,
    field: () => {
      const here = changed().filter((control) => root.contains(control));
      const at = root.ownerDocument.activeElement;
      const fields = [...root.querySelectorAll<TextControl>("input, textarea")].filter((node) => !NOT_TEXT.has(node.type));
      return here.find((control) => control === at) ?? here[0] ?? fields.find((control) => control === at) ?? fields[0] ?? root;
    },
    holds: () => root.isConnected && (rule ? rule() : changed().length > 0),
  };
  const undeclare = declareTyped(form);
  return {
    taken: () => {
      for (const control of typed) before.set(control, control.value);
      typed.clear();
    },
    stop: () => {
      undeclare();
      root.removeEventListener("focusin", onFocus, true);
      root.removeEventListener("input", onInput, true);
    },
  };
}
