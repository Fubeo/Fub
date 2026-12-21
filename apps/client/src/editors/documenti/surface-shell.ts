// Ciò che la shell chiede alla superficie del documento e che non è una parte:
// il documento che la superficie tiene da sé, il testo scelto, il giro di F6.
import type { SelectedText, SurfaceHolding } from "../core/registry";
import type { PackageMeta } from "../../host/contract-documents";
import type { PackageLease } from "../../state/document-session-package";
import { focusZone } from "../../ui/a11y";
import type { DxFile, PaneState } from "./context";
import type { DocEngine } from "./engine/shared";
import { isCollapsed } from "./input/selection";
import { docStateText } from "./states/strings";

/** Perché il file non si scrive, con le parole delle fasce (`states/bands.ts`); `null` se si scrive. */
export function readOnlyWhy(meta: PackageMeta | null, name: string): string | null {
  if (!meta || meta.readonly === null) return null;
  if (meta.readonly === "import") return docStateText("readonlyImport", { name, format: `.${meta.format}` });
  return docStateText(meta.readonly === "protected" ? "readonlyProtected" : "readonlyLossy", { name });
}

/** Il documento tenuto dalla superficie: una scheda chiede qui ciò che altrove chiede alla sessione di testo. */
export function createHolding(lease: Pick<PackageLease<DocEngine>, "id" | "gone" | "meta">, file: Pick<DxFile, "name" | "subscribe">): SurfaceHolding {
  return {
    id: () => lease.id(),
    closed: () => lease.gone(),
    readOnlyWhy: () => readOnlyWhy(lease.meta(), file.name()),
    subscribe: (listener) => file.subscribe(listener),
  };
}

export interface SelectedTextFeed {
  read(): SelectedText | null;
  /** Il documento è cambiato: sotto la stessa selezione può esserci altro testo. */
  refresh(): void;
  close(): void;
}

/**
 * Il testo scelto nel riquadro. Lo sa il motore, che risponde dopo, e la shell
 * lo legge subito: qui sta l'ultima risposta. Per una selezione nuova `read`
 * dà `null` finché il motore non ha risposto, mai il testo di quella di prima.
 * Una domanda alla volta: durante un trascinamento conta solo l'ultima.
 */
export function createSelectedText(pane: Pick<PaneState, "selection" | "subscribe">, ask: (selection: NonNullable<ReturnType<PaneState["selection"]>>) => Promise<string | null>, changed: () => void): SelectedTextFeed {
  let text: string | null = null;
  let of = pane.selection();
  let asking = false;
  let stale = false;
  let closed = false;

  const put = (next: string | null): void => {
    if (next === text) return;
    text = next;
    changed();
  };
  const refresh = (): void => {
    const selection = pane.selection();
    if (selection === null || isCollapsed(selection)) return put(null);
    if (asking) {
      stale = true;
      return;
    }
    asking = true;
    stale = false;
    void ask(selection)
      // Un motore che si chiude o si riapre non ha un testo da dire.
      .catch(() => null)
      .then((answer) => {
        asking = false;
        if (closed) return;
        if (stale || pane.selection() !== selection) refresh();
        else put(answer || null);
      });
  };
  const stop = pane.subscribe(() => {
    if (pane.selection() === of) return;
    of = pane.selection();
    text = null;
    if (of === null || isCollapsed(of)) changed();
    refresh();
  });
  return {
    read: () => (text === null ? null : { primary: text, secondary: [] }),
    refresh,
    close() {
      closed = true;
      stop();
    },
  };
}

/**
 * F6 nel documento: le zone delle parti (il vassoio, la riga «Trova»), poi la
 * pagina. `false` quando da questo lato non ce ne sono più, e la shell passa
 * alle sue.
 */
export function stepZone(step: 1 | -1, offered: readonly HTMLElement[], page: HTMLElement, ime: HTMLElement): boolean {
  const zones = [...offered.filter((zone) => zone.isConnected && !zone.hidden), page];
  const at = zones.findIndex((zone) => zone.contains(document.activeElement));
  const target = zones[at < 0 ? (step > 0 ? 0 : zones.length - 1) : at + step];
  if (!target) return false;
  if (target !== page) {
    focusZone(target);
    return true;
  }
  // Un documento che non si scrive può non prendere il fuoco nel testo: lo
  // prende la pagina, o il giro si fermerebbe qui.
  ime.focus({ preventScroll: true });
  if (!page.contains(document.activeElement)) focusZone(page);
  return true;
}
