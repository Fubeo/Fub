// I campi dell'ispettore con un valore che non si prende: un numero che non si
// legge, un colore che non c'è. Escono dal fuoco e tengono ciò che si è scritto,
// con l'errore accanto: chi chiude lo sa da qui (`state/open-fields.ts`), e il
// campo riprende il fuoco. Esc rimette il valore di prima.
import { declareField } from "../../../state/open-fields";
import type { Lifetime } from "../../../ui/lifetime";
import { t } from "../../../i18n/strings";

type Campo = HTMLInputElement | HTMLTextAreaElement;

/// Dichiara, finché vive `life`, il primo campo rifiutato di ogni pannello. Uno
/// che non si vede non conta: lì non lo si potrebbe correggere.
export function dichiaraRifiutati(pannelli: readonly HTMLElement[], life: Lifetime): void {
  for (const pannello of pannelli) {
    const campo = (): Campo | null => pannello.isConnected
      ? [...pannello.querySelectorAll<Campo>('input[aria-invalid="true"], textarea[aria-invalid="true"]')].find((each) => each.closest("[hidden]") === null) ?? null
      : null;
    life.add(declareField({
      name: () => {
        const at = campo();
        return at?.getAttribute("aria-label") ?? at?.labels?.[0]?.textContent ?? "";
      },
      at: campo,
      holds: () => campo() !== null,
      text: () => campo()?.value ?? null,
      commit: () => {
        const at = campo();
        if (at === null) return;
        at.focus({ preventScroll: true });
        const errori = (at.getAttribute("aria-describedby") ?? "").split(" ").map((id) => (id === "" ? null : document.getElementById(id)));
        const motivo = errori.filter((each) => each !== null && !each.hidden && /error/.test(each.className)).map((each) => each!.textContent).join(" ");
        throw new Error(motivo.trim() || t("document.held_refused"));
      },
    }));
  }
}
