// L'indice delle sezioni della pagina di impostazioni (`settings-toc`):
// costruito sulle `.settings-section` del corpo, segue il filtro e la posizione
// di scorrimento.
import { plural } from "../i18n/strings";
import { reducedMotion } from "../theme/reduced-motion";
import { setTooltip } from "../ui/tooltip";

export interface TocState {
  readonly bodyEl: HTMLElement;
  readonly scrollEl: HTMLElement;
  readonly tocEl: HTMLElement | null;
  readonly tocListEl: HTMLElement | null;
  chosenSection: string | null;
}

/// Le sezioni del disegno corrente, nell'ordine in cui si leggono.
export function sectionsOf(bodyEl: HTMLElement): HTMLElement[] {
  return [...bodyEl.children].filter(
    (child): child is HTMLElement => child instanceof HTMLElement && child.classList.contains("settings-section"),
  );
}

export function tocItem(section: HTMLElement): HTMLLIElement {
  const item = document.createElement("li");
  const link = document.createElement("button");
  link.type = "button";
  link.className = "settings-toc-link";
  link.dataset.target = section.id;
  const name = document.createElement("span");
  name.className = "settings-toc-name";
  name.textContent = section.querySelector(".settings-section-title")?.textContent ?? "";
  link.append(name);
  const count = Number(section.dataset.modifiedCount ?? "0");
  if (count > 0) {
    const badge = document.createElement("span");
    badge.className = "settings-toc-badge";
    badge.textContent = String(count);
    badge.setAttribute("aria-hidden", "true");
    link.append(badge);
    setTooltip(link, plural(count, "settings.group.modified.one", "settings.group.modified"));
  }
  item.append(link);
  return item;
}

/// Una voce per sezione, col numero delle modificate quando ce ne sono. Sotto
/// le due sezioni l'indice non serve: si vede già tutto.
export function buildToc(state: TocState): void {
  if (!state.tocEl || !state.tocListEl) return;
  const all = sectionsOf(state.bodyEl);
  state.tocListEl.replaceChildren(...all.map(tocItem));
  state.tocEl.hidden = all.length < 2;
}

/// Le voci seguono il filtro: una sezione nascosta non ha voce.
export function syncTocEntries(state: TocState): void {
  if (!state.tocListEl || !state.tocEl) return;
  let visible = 0;
  for (const link of state.tocListEl.querySelectorAll<HTMLButtonElement>("button[data-target]")) {
    const target = link.dataset.target ? document.getElementById(link.dataset.target) : null;
    const item = link.closest("li");
    const shown = target !== null && !target.hidden;
    if (item) item.hidden = !shown;
    if (shown) visible++;
  }
  state.tocEl.hidden = state.tocListEl.childElementCount < 2 || visible === 0;
  updateTocCurrent(state);
}

/// La sezione in lettura: quella scelta nell'indice, finché chi legge non
/// scorre di suo; sennò l'ultima il cui titolo è salito oltre il bordo alto.
export function updateTocCurrent(state: TocState): void {
  if (!state.tocListEl || !state.tocEl || state.tocEl.hidden) return;
  const visible = sectionsOf(state.bodyEl).filter((section) => !section.hidden);
  if (visible.length === 0) return;
  const top = state.scrollEl.getBoundingClientRect().top;
  let current = visible[0]!;
  const chosen = state.chosenSection === null ? undefined : visible.find((section) => section.id === state.chosenSection);
  if (state.chosenSection !== null && !chosen) state.chosenSection = null;
  const atEnd =
    state.scrollEl.scrollTop > 0 &&
    state.scrollEl.scrollTop + state.scrollEl.clientHeight >= state.scrollEl.scrollHeight - 2;
  if (chosen) current = chosen;
  else if (atEnd) current = visible[visible.length - 1]!;
  else {
    for (const section of visible) {
      if (section.getBoundingClientRect().top - top <= 32) current = section;
      else break;
    }
  }
  for (const link of state.tocListEl.querySelectorAll<HTMLButtonElement>("button[data-target]")) {
    if (link.dataset.target === current.id) link.setAttribute("aria-current", "true");
    else link.removeAttribute("aria-current");
  }
}

/// Porta a una sezione: la scorre in cima e le dà il fuoco.
export function jumpToSection(state: TocState, id: string): void {
  const section = document.getElementById(id);
  if (!section || !state.bodyEl.contains(section)) return;
  state.chosenSection = id;
  section.scrollIntoView?.({ block: "start", behavior: reducedMotion() ? "auto" : "smooth" });
  section.querySelector<HTMLElement>(".settings-section-title")?.focus({ preventScroll: true });
  for (const link of state.tocListEl?.querySelectorAll<HTMLButtonElement>("button[data-target]") ?? []) {
    if (link.dataset.target === id) link.setAttribute("aria-current", "true");
    else link.removeAttribute("aria-current");
  }
}
