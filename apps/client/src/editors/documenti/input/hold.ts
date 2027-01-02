// Un modulo chiesto da tastiera (un commento, un link) si apre dopo i comandi in fila e dopo ciò che c'è da
// leggere: ciò che si scrive intanto è per lui, e nel documento prenderebbe il posto del testo scelto.
import { composingKey } from "../../../kit/ime";
import { openLifetime } from "../../../ui/lifetime";
import { isTab } from "../../../kit/sign-key";

export interface HeldTyping {
  /** Un Esc o un clic, intanto: il modulo non si apre più. */
  cancelled(): boolean;
  /** I tasti tornano al documento. Ciò che si è scritto va nel campo col fuoco dentro `form`, e si dà comunque. */
  end(form: HTMLElement | null): string;
}

/** Il testo dove sta il cursore del campo, come se lo si scrivesse lì. */
function typeInto(form: HTMLElement | null, text: string): void {
  const field = form?.ownerDocument.activeElement;
  if (!form || text === "" || !form.contains(field ?? null)) return;
  if (!(field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement)) return;
  field.setRangeText(text, field.selectionStart ?? field.value.length, field.selectionEnd ?? field.value.length, "end");
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Da adesso a `end` i tasti premuti in `ime` non arrivano al documento. */
export function holdTyping(ime: HTMLTextAreaElement): HeldTyping {
  let text = "";
  let cancelled = false;
  let composing = false;
  let ended = false;
  let form: HTMLElement | null = null;
  const held = openLifetime();
  const word = openLifetime();
  const swallow = (event: Event): void => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  // Al campo si ascolta prima di chi scrive nel documento.
  const first = { capture: true };
  held.listen(ime, "keydown", (event) => {
    if (composingKey(event)) return event.stopImmediatePropagation();
    const letter = event.key.length === 1 && (event.getModifierState("AltGraph") || !(event.ctrlKey || event.metaKey || event.altKey));
    // Una lettera (o un tasto morto) arriva con `beforeinput`: qui passa, ma non è di nessun altro.
    if (letter || event.key === "Dead" || (event.key === "Unidentified" && !isTab(event))) return event.stopImmediatePropagation();
    if (event.key === "Backspace") text = [...text].slice(0, -1).join("");
    if (event.key === "Escape") cancelled = true;
    swallow(event);
  }, first);
  held.listen(ime, "beforeinput", (event) => {
    if (composing) return event.stopImmediatePropagation();
    if (/^insert(Text|ReplacementText|FromDictation)$/.test(event.inputType)) text += event.data ?? event.dataTransfer?.getData("text/plain") ?? "";
    swallow(event);
  }, first);
  for (const type of ["paste", "cut", "copy"] as const) held.listen(ime, type, swallow, first);
  held.listen(ime.ownerDocument, "pointerdown", () => {
    cancelled = true;
  }, first);
  // Una parola che si sta componendo si chiude quando il fuoco va al modulo, a volte dopo `end`.
  word.listen(ime, "compositionstart", (event) => {
    if (ended) return word.close();
    composing = true;
    event.stopImmediatePropagation();
  }, first);
  word.listen(ime, "compositionupdate", (event) => {
    if (composing) event.stopImmediatePropagation();
  }, first);
  word.listen(ime, "compositionend", (event) => {
    if (!composing) return;
    composing = false;
    event.stopImmediatePropagation();
    ime.value = "";
    if (!ended) text += event.data;
    else {
      word.close();
      typeInto(form, event.data);
    }
  }, first);
  return {
    cancelled: () => cancelled,
    end(to) {
      ended = true;
      form = to;
      held.close();
      if (!composing) word.close();
      typeInto(to, text);
      return text;
    },
  };
}
