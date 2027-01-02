// Il giorno che cambia con una nota aperta: le pastiglie delle scadenze e dei
// promemoria si vestono secondo «oggi», e a mezzanotte nessuna battuta le
// rifarebbe (`state/day-watch.ts`).

import type { Extension } from "@codemirror/state";
import { ViewPlugin, type EditorView } from "@codemirror/view";
import { on } from "../../../../state/store";
import { pageIconsChanged } from "./livepreview-model";
import { dueLook, localDay, projectedDue, readingProjection, taskDueClass } from "./task-due";

/// Nella Live le decorazioni in riga si rifanno, come quando cambia l'icona di
/// una pagina.
export function dayTurn(): Extension {
  return ViewPlugin.fromClass(class {
    private readonly off: () => void;
    constructor(view: EditorView) {
      this.off = on("today", () => view.dispatch({ effects: pageIconsChanged.of(null) }));
    }
    destroy(): void {
      this.off();
    }
  });
}

/// In Lettura cambia soltanto la veste delle pastiglie già segnate: la pagina
/// resta ferma.
export function refreshTaskDues(container: HTMLElement, today: string = localDay()): void {
  for (const pill of container.querySelectorAll<HTMLElement>("li.task .task-due")) {
    if (pill.closest("[data-ui-slot]")) continue;
    const item = pill.closest<HTMLElement>("li.task")!;
    const due = projectedDue(readingProjection(item).projection);
    if (!due) continue;
    const done = item.querySelector<HTMLInputElement>(":scope > input[type=checkbox], :scope > p > input[type=checkbox]")?.checked === true;
    pill.className = taskDueClass(dueLook(due, done, today));
  }
}
