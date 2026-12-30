// Il fuoco che resta dov'era quando un pezzo del pannello si rifà: chi usa la
// tastiera ritrova il controllo di prima, o il titolo della sua sezione. Con
// `bozzaIn` ritrova anche ciò che stava scrivendo e non aveva confermato.
import { composingKey } from "../../../kit/ime";
import type { Lifetime } from "../../../ui/lifetime";

/// L'attributo di chi mostra una cosa sola (la tavola scelta): il suo id. Un testo a metà torna solo
/// in un campo della stessa cosa.
export const DI_CHI = "data-di-chi";

/// Il testo scritto in un campo e non ancora confermato.
export interface Bozza {
  /// Il testo a metà di `campo`, o `null` se non ne ha.
  di(campo: HTMLElement): string | null;
  /// Scrive `testo` in `campo`, rifatto al posto di quello dove era cominciato.
  riporta(campo: HTMLInputElement, testo: string): void;
}

/// Segue ciò che si scrive nei campi di `host`, finché vive `life`. Un testo finisce di essere a metà
/// quando il campo lo conferma o torna al valore di prima.
export function bozzaIn(host: HTMLElement, life: Lifetime): Bozza {
  let aperta: { readonly campo: HTMLInputElement; readonly testo: string; readonly riportata: boolean } | null = null;
  const confermata = (): void => {
    const questa = aperta;
    aperta = null;
    // Un testo riportato non l'ha scritto la tastiera in questo campo: il browser non dà `change`
    // quando si conferma, e un campo che aspetta quello non lo saprebbe.
    if (questa?.riportata === true && questa.campo.value === questa.testo) questa.campo.dispatchEvent(new Event("change", { bubbles: true }));
  };
  life.listen(host, "input", (event) => {
    const campo = event.target;
    if (campo instanceof HTMLInputElement && campo.type === "text") aperta = { campo, testo: campo.value, riportata: false };
  });
  life.listen(host, "change", (event) => {
    if (aperta?.campo === event.target) aperta = null;
  });
  life.listen(host, "focusout", (event) => {
    if (aperta?.campo === event.target) confermata();
  });
  life.listen(host, "keydown", (event) => {
    if (event.key !== "Enter" || composingKey(event) || aperta?.campo !== event.target) return;
    // Rifiutato: resta scritto, col suo errore.
    if (aperta?.campo.getAttribute("aria-invalid") !== "true") confermata();
  });
  return {
    di: (campo) => (aperta !== null && aperta.campo === campo && aperta.campo.value === aperta.testo ? aperta.testo : null),
    riporta(campo, testo) {
      campo.value = testo;
      aperta = { campo, testo, riportata: true };
    },
  };
}

/// Le parti di `dentro` che prendono il fuoco, nell'ordine in cui stanno.
const conFuoco = (dentro: Element): HTMLElement[] => [...dentro.querySelectorAll<HTMLElement>("button, input, select, textarea, [tabindex]")];

const etichetta = (uno: HTMLElement): string | null | undefined =>
  uno instanceof HTMLInputElement || uno instanceof HTMLSelectElement ? uno.labels?.[0]?.textContent : null;

const nome = (uno: HTMLElement): string => `${uno.tagName} ${uno.getAttribute("aria-label") ?? etichetta(uno) ?? uno.textContent ?? ""}`;

const diChi = (uno: HTMLElement): string | null => uno.closest(`[${DI_CHI}]`)?.getAttribute(DI_CHI) ?? null;

/// Il fuoco che sta dentro `host`, da rimettere dopo un giro. Torna sullo stesso elemento, o su
/// quello rifatto con lo stesso nome (il più vicino al posto di prima: una lista può essersi
/// allungata); se non c'è più o è spento, sul titolo della sua sezione. Con `bozza` il campo rifatto
/// riprende anche il testo a metà.
export function fuocoDi(host: HTMLElement, bozza?: Bozza): () => void {
  const prima = document.activeElement;
  if (!(prima instanceof HTMLElement) || prima === host || !host.contains(prima)) return () => undefined;
  const sezione = prima.closest<HTMLElement>("[data-section]");
  const dentro = sezione ?? host;
  const posto = conFuoco(dentro).indexOf(prima);
  const suo = nome(prima);
  const chi = diChi(prima);
  const testo = bozza?.di(prima) ?? null;
  const caret = prima instanceof HTMLInputElement ? prima.selectionStart : null;
  return () => {
    if (document.activeElement === prima) return;
    // Un altro ha preso il fuoco durante il giro (una finestra che si apre): è suo.
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    if (!dentro.isConnected) return;
    let dove: HTMLElement | null = prima.isConnected ? prima : null;
    if (dove === null) {
      let distanza = Infinity;
      conFuoco(dentro).forEach((uno, i) => {
        if (nome(uno) !== suo || Math.abs(i - posto) >= distanza) return;
        distanza = Math.abs(i - posto);
        dove = uno;
      });
    }
    dove?.focus({ preventScroll: true });
    if (dove !== null && document.activeElement === dove) {
      if (testo !== null && dove !== prima && dove instanceof HTMLInputElement && !dove.readOnly && diChi(dove) === chi) bozza?.riporta(dove, testo);
      if (dove !== prima && caret !== null && dove instanceof HTMLInputElement) dove.setSelectionRange(caret, caret);
      return;
    }
    sezione?.querySelector<HTMLElement>(".draw-properties-toggle")?.focus({ preventScroll: true });
  };
}
