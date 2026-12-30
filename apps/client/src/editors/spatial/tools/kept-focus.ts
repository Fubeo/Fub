// Il fuoco che resta dov'era quando un pezzo del pannello si rifà: chi usa la
// tastiera ritrova il controllo di prima, o il titolo della sua sezione.

/// Le parti di `dentro` che prendono il fuoco, nell'ordine in cui stanno.
const conFuoco = (dentro: Element): HTMLElement[] => [...dentro.querySelectorAll<HTMLElement>("button, input, select, textarea, [tabindex]")];

const nome = (uno: HTMLElement): string => `${uno.tagName} ${uno.getAttribute("aria-label") ?? uno.textContent ?? ""}`;

/// Il fuoco che sta dentro `host`, da rimettere dopo un giro. Torna sullo stesso elemento, o su
/// quello rifatto con lo stesso nome (il più vicino al posto di prima: una lista può essersi
/// allungata); se non c'è più o è spento, sul titolo della sua sezione.
export function fuocoDi(host: HTMLElement): () => void {
  const prima = document.activeElement;
  if (!(prima instanceof HTMLElement) || prima === host || !host.contains(prima)) return () => undefined;
  const sezione = prima.closest<HTMLElement>("[data-section]");
  const dentro = sezione ?? host;
  const posto = conFuoco(dentro).indexOf(prima);
  const suo = nome(prima);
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
      if (dove !== prima && caret !== null && dove instanceof HTMLInputElement) dove.setSelectionRange(caret, caret);
      return;
    }
    sezione?.querySelector<HTMLElement>(".draw-properties-toggle")?.focus({ preventScroll: true });
  };
}
