// Il campo di un nome nei pannelli del disegno: Invio scrive, Esc lascia, e
// uscire dal campo scrive. Passare a un'altra finestra non scrive, e al ritorno
// il campo è ancora lì: perciò si dichiara a chi porta via la pagina
// (`state/open-fields.ts`), che può arrivare mentre la finestra non è attiva.
import { composingKey } from "../../../kit/ime";
import { declareField } from "../../../state/open-fields";
import type { Lifetime } from "../../../ui/lifetime";

export interface NameField {
  /// Il campo è aperto e il suo testo non è quello di prima.
  changed(): boolean;
  /// Chiude il campo; con `write` il testo vale, con `refocus` il fuoco torna
  /// alla riga.
  finish(write: boolean, refocus: boolean): void;
}

export function wireNameField(field: HTMLInputElement, { changed, finish }: NameField, life: Lifetime): void {
  life.listen(field, "keydown", (event) => {
    if ((event.key !== "Enter" && event.key !== "Escape") || composingKey(event)) return;
    event.preventDefault();
    event.stopPropagation();
    finish(event.key === "Enter", true);
  });
  life.listen(field, "blur", () => {
    if (typeof document.hasFocus === "function" && !document.hasFocus()) return;
    finish(true, false);
  });
  life.add(declareField({
    name: () => field.getAttribute("aria-label") ?? "",
    at: () => field,
    holds: () => field.isConnected && changed(),
    text: () => field.value,
    commit: () => finish(true, false),
  }));
}
