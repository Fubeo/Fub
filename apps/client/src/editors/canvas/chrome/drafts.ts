// Ciò che si è scritto nell'ispettore e non è ancora nella lavagna. Vale come
// il testo in sospeso di una scheda: la sessione lo sa, entra nella bozza, e
// chi salva o ferma la superficie lo fa registrare prima.
//
// Una parte che lascia i suoi elementi lo consegna qui, legato alle loro id: si
// scrive subito, o in un microtask se la lavagna sta consegnando un testo (la
// sessione non ha ancora finito coi pari, e una modifica in mezzo li
// lascerebbe indietro).

import { t } from "../../../i18n/strings";
import type { CanvasDocument, CanvasEdge, CanvasNode } from "../model";
import { upsertEdgePatch, upsertNodePatch, type CanvasPatch } from "../operation";

/** Un valore scritto, legato agli elementi che si guardavano. Una stringa dice perché non si legge. */
export type Draft =
  | { readonly kind: "node"; readonly ids: readonly string[]; readonly change: (node: CanvasNode) => CanvasNode | string }
  | { readonly kind: "edge"; readonly ids: readonly string[]; readonly change: (edge: CanvasEdge) => CanvasEdge | string };

/** Ciò che serve della porta di modifica dell'ispettore. */
export interface DraftPort {
  doc(): CanvasDocument | null;
  commit(patches: readonly CanvasPatch[]): boolean;
  notice?(text: string): void;
  readOnly(): boolean;
}

/** Una parte montata che può tenere valori scritti. */
export interface DraftView {
  /** I valori scritti e non registrati; nessuno se non si può scrivere. */
  drafts?(): Draft[];
  /** Li dimentica: il documento è un altro. */
  forget?(): void;
}

function changed<T extends { readonly id: string }>(items: readonly T[], ids: readonly string[], change: (item: T) => T | string): T[] | string | null {
  let found = false;
  let problem: string | null = null;
  const next = items.map((item) => {
    if (problem !== null || !ids.includes(item.id)) return item;
    found = true;
    const made = change({ ...item });
    if (typeof made !== "string") return made;
    problem = made;
    return item;
  });
  return problem ?? (found ? next : null);
}

/** La lavagna con `draft` dentro; la ragione se non si legge, `null` se i suoi elementi non ci sono più. */
function withDraft(doc: CanvasDocument, draft: Draft): CanvasDocument | string | null {
  if (draft.kind === "node") {
    const nodes = changed(doc.nodes, draft.ids, draft.change);
    return Array.isArray(nodes) ? { ...doc, nodes } : nodes;
  }
  const edges = changed(doc.edges, draft.ids, draft.change);
  return Array.isArray(edges) ? { ...doc, edges } : edges;
}

/** Le toppe che portano `from` a `to`, che ha gli stessi elementi o qualcuno in più. */
export function patchesBetween(from: CanvasDocument, to: CanvasDocument): CanvasPatch[] {
  const nodes = to.nodes.map((node, at) => (node === from.nodes[at] ? null : upsertNodePatch(from, node)));
  const edges = to.edges.map((edge, at) => (edge === from.edges[at] ? null : upsertEdgePatch(from, edge)));
  return [...nodes, ...edges].filter((patch) => patch !== null);
}

/**
 * Scrive `drafts` in un commit solo, sulla lavagna com'è adesso; se rifiuta
 * l'insieme, uno per volta. Rende le parole di ciò che non si è potuto scrivere
 * (del rifiuto della lavagna l'avviso lo dà lei).
 */
function writeDrafts(port: DraftPort, drafts: readonly Draft[]): string[] {
  const doc = port.doc();
  if (doc === null || port.readOnly()) return [];
  const problems = new Set<string>();
  const good: Draft[] = [];
  let next = doc;
  for (const draft of drafts) {
    const made = withDraft(next, draft);
    if (made === null) problems.add(t("canvas.inspector.typed_gone"));
    else if (typeof made === "string") problems.add(made);
    else {
      next = made;
      good.push(draft);
    }
  }
  const patches = patchesBetween(doc, next);
  if (patches.length > 0 && !port.commit(patches) && good.length > 1) for (const draft of good) writeDrafts(port, [draft]);
  return [...problems];
}

/** Il testo che l'ispettore tiene, per la superficie e per le sue parti. */
export interface HeldDrafts {
  /** Una parte lascia i suoi elementi: `drafts` vanno a loro. */
  settle(drafts: readonly Draft[]): void;
  /** Fa `work` mentre la lavagna consegna un testo: ciò che si lascia intanto si scrive dopo. */
  delivering(work: () => void): void;
  /** Scrive adesso ciò che aspetta. */
  flush(): void;
  /** Dimentica tutto: il documento è un altro. */
  forget(): void;
  /** Se c'è qualcosa di scritto che la lavagna non ha. */
  holding(): boolean;
  /** Mette in una lavagna ciò che si è scritto e si legge; `null` se non ce n'è. */
  typed(): ((doc: CanvasDocument) => CanvasDocument) | null;
}

export function heldDrafts(port: DraftPort, views: ReadonlySet<DraftView>, settled: () => void): HeldDrafts {
  let waiting: (readonly Draft[])[] = [];
  let depth = 0;
  const write = (drafts: readonly Draft[]): void => {
    const problems = writeDrafts(port, drafts);
    if (problems.length > 0) port.notice?.(problems.join(" "));
  };
  const flush = (): void => {
    if (waiting.length === 0) return;
    const now = waiting;
    waiting = [];
    for (const drafts of now) write(drafts);
    settled();
  };
  const all = (): Draft[] => [...waiting.flat(), ...[...views].flatMap((view) => view.drafts?.() ?? [])];
  const put = (doc: CanvasDocument): CanvasDocument => all().reduce((now, draft) => {
    const made = withDraft(now, draft);
    return made === null || typeof made === "string" ? now : made;
  }, doc);
  return {
    settle(drafts) {
      if (drafts.length === 0) return;
      if (depth === 0) {
        write(drafts);
        return;
      }
      waiting.push(drafts);
      if (waiting.length === 1) queueMicrotask(flush);
    },
    delivering(work) {
      depth++;
      try {
        work();
      } finally {
        depth--;
      }
    },
    flush,
    forget() {
      waiting = [];
      for (const view of views) view.forget?.();
    },
    holding: () => all().length > 0,
    typed() {
      const doc = port.doc();
      if (doc === null) return null;
      const readable = all().some((draft) => {
        const made = withDraft(doc, draft);
        return made !== null && typeof made !== "string";
      });
      return readable ? put : null;
    },
  };
}
