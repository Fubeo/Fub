// La barra delle opzioni del kit: una riga di controlli che cambia con lo
// strumento e la selezione. Quando non c'è posto, i controlli meno importanti
// vanno in «…», un popover che li tiene tali e quali: sono gli stessi
// elementi, spostati, così ascolti e stato restano dove sono.
//
// - **Chi esce prima.** La priorità più bassa; a pari priorità, il più a
//   destra. La regola pura è `overflowing`, che il banco prova senza DOM.
// - **La misura.** Un `ResizeObserver` con owner, sulla barra e su ogni
//   controllo, rifà il conto al più una volta per fotogramma; anche
//   `setItems` lo rifà. Un controllo che il suo owner nasconde va in un
//   involucro: la barra mostra e nasconde l'involucro, non lui. Un
//   `MutationObserver` rifà il conto quando l'owner nasconde o mostra un
//   pezzo dentro un involucro già nascosto, che il `ResizeObserver` vede
//   largo zero.
// - **La tastiera.** È una `toolbar` orizzontale: Tab entra e esce, i
//   controlli tengono i loro tasti; chi vuole le frecce nella riga ci mette
//   `toolbar-keys.ts` e rimette il punto di tabulazione in `onFit`. Nel
//   popover Su e Giù passano da un controllo all'altro, Esc lo chiude e
//   riporta il fuoco su «…».
//
// Il kit non ha testo suo: il nome della barra e quello di «…» arrivano da
// chi la crea.

import type { Lifetime } from "../ui/lifetime";
import { attachTooltip } from "../ui/tooltip";
import { openPopover, type PopoverHandle } from "./popover";

export interface OptionItem {
  readonly id: string;
  readonly element: HTMLElement;
  /// Chi ha di più resta di più. Di serie 0.
  readonly priority?: number;
}

export interface OptionsBarOptions {
  label: string;
  /// Il nome di «…»: «Altre opzioni».
  moreLabel: string;
  items?: readonly OptionItem[];
  lifetime: Lifetime;
  /// Dopo ogni conto: chi tiene il punto di tabulazione della barra lo rimette
  /// su un controllo che si vede.
  onFit?: () => void;
}

/// I controlli che il Tab e le frecce raggiungono.
const CONTROLS = "button, input, select, textarea";

export interface OptionsBar {
  readonly element: HTMLElement;
  setItems(items: readonly OptionItem[]): void;
  /// Gli id dei controlli che stanno in «…».
  overflow(): readonly string[];
  /// Rifà il conto subito.
  fit(): void;
}

/// Gli indici che escono perché `widths` stia in `available`, contando che
/// «…» prende `more` quando serve.
export function overflowing(
  widths: readonly number[],
  priorities: readonly number[],
  available: number,
  more: number,
): Set<number> {
  const out = new Set<number>();
  let total = widths.reduce((sum, width) => sum + width, 0);
  if (total <= available) return out;
  const order = widths.map((_, index) => index).sort((a, b) => (priorities[a] ?? 0) - (priorities[b] ?? 0) || b - a);
  for (const index of order) {
    if (total + more <= available) break;
    out.add(index);
    total -= widths[index]!;
  }
  return out;
}

export function createOptionsBar(options: OptionsBarOptions): OptionsBar {
  const { lifetime } = options;
  let items: readonly OptionItem[] = [];
  let hidden = new Set<number>();
  let popover: PopoverHandle | null = null;
  let frame: number | null = null;
  /// La larghezza di «…», misurata la prima volta che serve.
  let moreWidth: number | null = null;

  const element = document.createElement("div");
  element.className = "kit-options";
  element.setAttribute("role", "toolbar");
  element.setAttribute("aria-orientation", "horizontal");
  element.setAttribute("aria-label", options.label);
  const row = document.createElement("div");
  row.className = "kit-options-row";
  const more = document.createElement("button");
  more.type = "button";
  more.className = "kit-options-more";
  more.textContent = "…";
  more.hidden = true;
  more.setAttribute("aria-label", options.moreLabel);
  more.setAttribute("aria-haspopup", "dialog");
  more.setAttribute("aria-expanded", "false");
  lifetime.add(attachTooltip(more, options.moreLabel));
  element.append(row, more);

  const box = document.createElement("div");
  box.className = "kit-options-overflow";

  const close = (): void => popover?.close();

  /// Rimette ogni controllo nella riga, al suo posto. Quelli già al loro
  /// posto non li tocca: staccarli e riattaccarli farebbe cadere il fuoco del
  /// controllo appena premuto, e il conto si rifà anche mentre lo si usa
  /// (anche quando chi crea la barra cambia gli altri controlli e tiene quello
  /// col fuoco, come la barra dei comandi della lavagna).
  const restore = (): void => {
    const wanted = new Set<Element>(items.map((item) => item.element));
    for (const child of [...row.children]) if (!wanted.has(child)) child.remove();
    items.forEach((item, index) => {
      const at = row.children[index] ?? null;
      if (at !== item.element) row.insertBefore(item.element, at);
    });
    for (const item of items) item.element.hidden = false;
  };

  const fit = (): void => {
    if (popover) return;
    // Il conto nasconde «…» per misurare la riga, e un elemento nascosto
    // perde il fuoco: «…» lo ritrova alla fine (nella lavagna, Esc nel
    // popover lasciava il fuoco al `body`).
    const focused = document.activeElement;
    restore();
    more.hidden = true;
    // Tutte le misure in una lettura sola, dopo le scritture: ogni lettura
    // dopo una scrittura ricalcola lo stile, e in un disegno di 50.000
    // oggetti un ricalcolo costa più di 10 ms anche per un pulsante solo.
    const widths = items.map((item) => item.element.getBoundingClientRect().width);
    const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
    const spaced = widths.map((width, index) => width + (index > 0 ? gap : 0));
    // La riga sta dentro il riempimento della barra: conta solo lo spazio
    // fra i due bordi interni.
    const style = getComputedStyle(element);
    const padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
    const available = element.clientWidth - padding;
    // «…» serve solo se qualcosa non ci sta, e si misura una volta: dopo,
    // la sua larghezza la tiene aggiornata il `ResizeObserver`.
    if (moreWidth === null && spaced.reduce((sum, width) => sum + width, 0) > available) {
      more.hidden = false;
      const measured = more.getBoundingClientRect().width;
      more.hidden = true;
      if (measured > 0) moreWidth = measured;
    }
    hidden = overflowing(
      spaced,
      items.map((item) => item.priority ?? 0),
      available,
      (moreWidth ?? 0) + gap,
    );
    items.forEach((item, index) => (item.element.hidden = hidden.has(index)));
    more.hidden = hidden.size === 0;
    // Il fuoco non resta su un controllo che non si vede.
    const focus = document.activeElement;
    if (focus instanceof HTMLElement && focus.closest("[hidden]") && row.contains(focus)) more.focus();
    else if (focused === more && (focus !== more || more.hidden)) {
      // Tutto sta nella riga e «…» non c'è più: il fuoco va all'ultimo controllo.
      const last = more.hidden ? [...row.querySelectorAll<HTMLElement>(CONTROLS)].filter((control) => !control.closest("[hidden]")).pop() : more;
      last?.focus({ preventScroll: true });
    }
    options.onFit?.();
  };

  const schedule = (): void => {
    if (frame !== null || lifetime.closed) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      fit();
    });
  };
  lifetime.add(() => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
  });

  const open = (): void => {
    if (popover || hidden.size === 0) return;
    const moved = items.filter((_, index) => hidden.has(index));
    for (const item of moved) item.element.hidden = false;
    box.replaceChildren(...moved.map((item) => item.element));
    // Una barra con le frecce (`toolbar-keys.ts`) lascia -1 ai controlli che
    // non hanno il punto di tabulazione: nel popover il Tab e il primo fuoco
    // devono raggiungerli tutti. Alla chiusura tornano come erano.
    const lifted = [...box.querySelectorAll<HTMLElement>(CONTROLS)].filter((control) => control.tabIndex === -1);
    for (const control of lifted) control.tabIndex = 0;
    more.setAttribute("aria-expanded", "true");
    popover = openPopover({
      anchor: more,
      content: box,
      label: options.moreLabel,
      placement: "bottom",
      align: "end",
      className: "kit-options-popover",
      lifetime,
      onClose: () => {
        for (const control of lifted) control.tabIndex = -1;
        more.setAttribute("aria-expanded", "false");
        popover = null;
        fit();
      },
    });
  };
  // Nel popover i controlli stanno in colonna: Su e Giù passano dall'uno
  // all'altro e girano ai capi. Un elenco o un campo di testo tiene le sue
  // frecce.
  lifetime.listen(box, "keydown", (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.target instanceof HTMLSelectElement || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
    const controls = [...box.querySelectorAll<HTMLElement>(CONTROLS)].filter((control) => !control.closest("[hidden]") && !(control as HTMLButtonElement).disabled);
    const at = controls.findIndex((control) => control === event.target || control.contains(event.target as Node));
    if (at < 0) return;
    event.preventDefault();
    const step = event.key === "ArrowDown" ? 1 : -1;
    controls[(at + step + controls.length) % controls.length]!.focus();
  });
  lifetime.listen(more, "click", () => (popover ? close() : open()));

  // La barra e ogni controllo: un controllo che il suo owner nasconde o
  // allarga rifà il conto come la barra che cambia misura.
  // «…» è osservato per la sua larghezza: quando si vede e cambia misura (il
  // testo più grande nelle Impostazioni) il conto la riprende da qui, senza
  // una lettura in più; nascosto misura zero, e non conta.
  let observer: ResizeObserver | null = null;
  if (typeof ResizeObserver !== "undefined") {
    observer = new ResizeObserver((entries) => {
      let again = false;
      for (const entry of entries) {
        if (entry.target !== more) {
          again = true;
          continue;
        }
        const width = entry.borderBoxSize?.[0]?.inlineSize ?? entry.contentRect.width;
        if (width > 0 && width !== moreWidth) {
          moreWidth = width;
          again = true;
        }
      }
      if (again) schedule();
    });
  }
  observer?.observe(element);
  observer?.observe(more);
  lifetime.add(() => observer?.disconnect());

  // Un involucro che la barra ha nascosto misura zero qualunque cosa faccia
  // il suo controllo: se intanto l'owner ne nasconde o mostra un pezzo, il
  // `ResizeObserver` non se ne accorge e la riga resta col conto vecchio (nel
  // disegno i gruppi della selezione restavano in «…» con mezza barra vuota,
  // quando il primo conto arrivava prima che il disegno nascondesse i gruppi
  // che non servono). Rifà il conto solo `hidden` scritto dall'owner dentro
  // un involucro nascosto: ciò che cambia in un controllo visibile lo vede già
  // il `ResizeObserver`, `hidden` sugli involucri lo scrive la barra stessa, e
  // il testo che cambia a ogni passo (la percentuale dello zoom) non deve
  // costare un conto e un layout per fotogramma. Conta solo `hidden` che
  // cambia davvero: chi lo riscrive uguale a ogni movimento della vista (il
  // pulsante della rotazione nel disegno) lascia comunque una mutazione, e
  // ogni conto forza un layout di tutta la pagina.
  const insideHidden = (node: Node): boolean =>
    items.some((item, index) => hidden.has(index) && item.element !== node && item.element.contains(node));
  const changed = (record: MutationRecord): boolean =>
    record.target instanceof Element && record.oldValue !== record.target.getAttribute("hidden");
  let mutations: MutationObserver | null = null;
  if (typeof MutationObserver !== "undefined") {
    mutations = new MutationObserver((records) => {
      if (hidden.size > 0 && records.some((record) => changed(record) && insideHidden(record.target))) schedule();
    });
    mutations.observe(row, { subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ["hidden"] });
  }
  lifetime.add(() => mutations?.disconnect());

  const setItems = (next: readonly OptionItem[]): void => {
    close();
    for (const item of items) observer?.unobserve(item.element);
    for (const item of next) observer?.observe(item.element);
    items = next;
    hidden = new Set();
    restore();
    fit();
  };
  setItems(options.items ?? []);

  return {
    element,
    setItems,
    overflow: () => items.filter((_, index) => hidden.has(index)).map((item) => item.id),
    fit,
  };
}
