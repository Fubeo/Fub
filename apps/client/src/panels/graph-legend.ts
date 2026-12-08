// La legenda interattiva dei gruppi del grafo (`PLAN.md` Piano 5 T18).
// Porting tipato di `graphLegend` (`PLAN-ui/src/graph.js` 422–426, 553).

import { GROUP_TOKENS } from "../grafo/paint/styles";
import { onLanguage, resolvedLanguage, t } from "../i18n/strings";
import { openLifetime, type Lifetime } from "../ui/lifetime";

export interface GraphLegend {
  readonly element: HTMLElement;
  render(names: readonly string[], counts: readonly number[], only: number | null): void;
  dispose(): void;
}

export function createGraphLegend(
  onToggle: (index: number) => void,
  lifetime: Lifetime,
): GraphLegend {
  const life = openLifetime();
  lifetime.add(() => life.close());

  const element = document.createElement("div");
  element.className = "glegend";
  element.setAttribute("role", "group");
  element.setAttribute("aria-label", t("grafo.legend.label"));
  element.hidden = true;

  let lastNames: readonly string[] = [];
  let lastCounts: readonly number[] = [];
  let lastOnly: number | null = null;

  const paint = (
    names: readonly string[],
    counts: readonly number[],
    only: number | null,
  ): void => {
    // Gli stessi gruppi con gli stessi numeri: si aggiorna solo chi è premuto.
    // Ridisegnare toglierebbe di mezzo il pulsante che ha il fuoco (quello
    // appena premuto da tastiera) e lo lascerebbe cadere sul corpo.
    const same =
      element.childElementCount > 0 &&
      names.length === lastNames.length &&
      names.every((name, i) => name === lastNames[i] && (counts[i] ?? 0) === (lastCounts[i] ?? 0));
    lastNames = names;
    lastCounts = counts;
    lastOnly = only;
    element.setAttribute("aria-label", t("grafo.legend.label"));
    if (same) {
      for (const btn of element.querySelectorAll<HTMLButtonElement>("button[data-leg]")) {
        const i = Number(btn.dataset.leg);
        btn.setAttribute("aria-pressed", String(only === i));
        btn.toggleAttribute("data-dim", only !== null && only !== i);
      }
      return;
    }

    const fmt = new Intl.NumberFormat(resolvedLanguage());
    const buttons: HTMLButtonElement[] = [];

    for (let i = 0; i < names.length; i++) {
      const count = counts[i] ?? 0;
      if (count <= 0) continue;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.leg = String(i);
      const pressed = only === i;
      btn.setAttribute("aria-pressed", String(pressed));
      if (only !== null && only !== i) {
        btn.dataset.dim = "";
      }

      const fallbackToken = GROUP_TOKENS[i] ?? "--accent";
      btn.style.setProperty("--c", `var(--g${i + 1}, var(${fallbackToken}, var(--accent)))`);

      const dot = document.createElement("i");
      dot.setAttribute("aria-hidden", "true");

      const text = document.createTextNode(names[i] || "/");

      const small = document.createElement("small");
      small.textContent = fmt.format(count);

      btn.append(dot, text, small);
      buttons.push(btn);
    }

    if (buttons.length === 0) {
      element.replaceChildren();
      element.hidden = true;
      return;
    }

    element.hidden = false;
    element.replaceChildren(...buttons);
  };

  life.listen(element, "click", (ev) => {
    const btn = ev.target instanceof Element ? ev.target.closest<HTMLButtonElement>("button[data-leg]") : null;
    if (!btn) return;
    const idx = Number(btn.dataset.leg);
    if (Number.isInteger(idx)) onToggle(idx);
  });

  life.add(
    onLanguage(() => {
      if (!life.closed && lastNames.length > 0) {
        // I numeri si scrivono nella lingua nuova: si ridisegna da capo.
        element.replaceChildren();
        paint(lastNames, lastCounts, lastOnly);
      } else if (!life.closed) {
        element.setAttribute("aria-label", t("grafo.legend.label"));
      }
    }),
  );

  life.add(() => {
    element.replaceChildren();
    element.remove();
  });

  return {
    element,
    render: paint,
    dispose: () => life.close(),
  };
}
