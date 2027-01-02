// La strada più corta fra due note, dall'indice (portata da `PLAN-ui/vicini.js` righe 291–316 e 401–416, T4).
import { plural, t } from "../i18n/strings";
import { pageName } from "../rules/mirrored";
import { openVaultRoot } from "../state/vault";
import { pickFromList } from "../ui/dialogs";
import type { Teardown } from "../ui/lifetime";
import { notify } from "../ui/notify";
import { Race } from "../ui/race";
import { assetDocs, linkPairs, reach } from "./data";

export type PathDir = "→" | "←" | "↔";

export interface GraphPath {
  readonly from: string;
  readonly to: string;
  readonly ids: readonly string[];
  readonly dirs: readonly PathDir[];
  readonly root: string;
}

export type PathMiss = { readonly miss: "none" | "same" | "not-note" };

export type PathAsk = (
  from: string,
  reachable: ReadonlyMap<string, number>,
) => Promise<string | null>;

/// Una nota che ha cambiato nome.
export interface PathRename {
  readonly from: string;
  readonly to: string;
}

/// Con `renamed` la strada è la stessa di prima: al più un suo nome è nuovo.
type Listener = (path: GraphPath | null, renamed?: PathRename) => void;

const race = new Race();
const listeners = new Set<Listener>();
/// Strade già disegnate (o già segnalate assenti): non riportano il grafo su
/// «Tutto».
export const shown = new WeakSet<GraphPath>();
let active: GraphPath | null = null;
let customAsk: PathAsk | null = null;

function vaultRootNow(): string {
  return openVaultRoot() ?? "";
}

function emit(renamed?: PathRename): void {
  const cur = currentPath();
  for (const fn of [...listeners]) fn(cur, renamed);
}

export function currentPath(): GraphPath | null {
  if (!active) return null;
  if (active.root !== vaultRootNow()) {
    active = null;
    return null;
  }
  return active;
}

export function setPath(p: GraphPath | null): void {
  active = p;
  emit();
}

export function clearPath(): void {
  race.cancel();
  if (!active) return;
  active = null;
  emit();
}

/// Una nota rinominata resta sulla sua strada col nome nuovo. Chi disegna lo
/// sente per ogni nota: il suo grafo la conosce ancora col nome di prima.
export function pathNoteRenamed(from: string, to: string): void {
  const now = (id: string): string => (id === from ? to : id);
  const path = currentPath();
  if (path?.ids.includes(from)) {
    active = { ...path, from: now(path.from), to: now(path.to), ids: path.ids.map(now) };
    if (shown.has(path)) shown.add(active);
  }
  emit({ from, to });
}

/// Senza una delle sue note la strada non c'è più.
export function pathNoteRemoved(id: string): void {
  if (currentPath()?.ids.includes(id)) clearPath();
}

export function onPathChange(fn: Listener): Teardown {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function registerPathAsk(ask: PathAsk): Teardown {
  customAsk = ask;
  return () => {
    if (customAsk === ask) customAsk = null;
  };
}

/// Note raggiungibili da `from`, senza allegati, con la loro distanza in passi.
export async function pathDistances(from: string): Promise<Map<string, number>> {
  const [walk, assets] = await Promise.all([reach(from, "both", 255), assetDocs()]);
  const out = new Map<string, number>();
  for (const [doc, dist] of walk.d) {
    if (doc === from || dist <= 0 || assets.has(doc)) continue;
    out.set(doc, dist);
  }
  return out;
}

/// Trova la strada più corta fra `from` e `to` tramite l'indice (`reach` + `linkPairs`).
export async function findPath(from: string, to: string): Promise<GraphPath | PathMiss> {
  if (!from || !to) return { miss: "not-note" };
  if (from === to) return { miss: "same" };
  const [walk, assets] = await Promise.all([reach(from, "both", 255), assetDocs()]);
  if (assets.has(from) || assets.has(to)) return { miss: "not-note" };
  if (!walk.d.has(to)) return { miss: "none" };

  // Risalita lungo `via` (l'ordine e i pari restano quelli del kernel).
  const ids: string[] = [];
  const seen = new Set<string>();
  let cur: string | undefined = to;
  while (cur !== undefined) {
    if (seen.has(cur)) return { miss: "none" };
    seen.add(cur);
    ids.push(cur);
    if (cur === from) break;
    cur = walk.via.get(cur);
  }
  if (ids[ids.length - 1] !== from) return { miss: "none" };
  ids.reverse();

  const pairs = await linkPairs(ids);
  const dirs: PathDir[] = [];
  for (let i = 0; i < ids.length - 1; i++) {
    const a = ids[i]!;
    const b = ids[i + 1]!;
    const fw = pairs.has(`${a}\u0000${b}`);
    const bw = pairs.has(`${b}\u0000${a}`);
    dirs.push(fw && bw ? "↔" : fw ? "→" : "←");
  }
  return { from, to, ids, dirs, root: vaultRootNow() };
}

function defaultAsk(from: string, reachable: ReadonlyMap<string, number>): Promise<string | null> {
  const items = [...reachable.entries()]
    .sort((a, b) => a[1] - b[1] || pageName(a[0]).localeCompare(pageName(b[0])))
    .map(([doc, dist]) => ({
      label: pageName(doc),
      detail: plural(dist, "grafo.path.steps.one", "grafo.path.steps.other"),
      value: doc,
    }));
  return pickFromList({
    title: t("grafo.path.pick.title"),
    placeholder: t("grafo.path.placeholder", { from: pageName(from) }),
    items,
  });
}

function notifyMiss(miss: PathMiss["miss"], from: string, to: string): void {
  if (miss === "same") {
    notify(t("grafo.path.same_note", { title: pageName(from) }));
  } else if (miss === "not-note") {
    notify(t("grafo.path.only_notes"));
  } else {
    notify(t("grafo.path.none_between", { from: pageName(from), to: pageName(to) }));
  }
}

/// Chiede la nota di arrivo a partire da `from`, calcola la strada e la accende.
export async function askPath(from: string | null): Promise<GraphPath | null> {
  if (!from) {
    notify(t("grafo.path.open_first"));
    return null;
  }
  const root = vaultRootNow();
  const result = await race.last(async (expected) => {
    const reachable = await expected(pathDistances(from).catch(() => null));
    if (!reachable) {
      notify(t("grafo.state.error"), "guasto");
      return null;
    }
    if (vaultRootNow() !== root) return null;
    if (reachable.size === 0) {
      notify(t("grafo.path.none_from", { from: pageName(from) }));
      return null;
    }
    const ask = customAsk ?? defaultAsk;
    const to = await expected(ask(from, reachable));
    if (!to || vaultRootNow() !== root) return null;

    const found = await expected(findPath(from, to).catch(() => null));
    if (!found) {
      notify(t("grafo.state.error"), "guasto");
      return null;
    }
    if (vaultRootNow() !== root) return null;
    if ("miss" in found) {
      notifyMiss(found.miss, from, to);
      return null;
    }
    setPath(found);
    return found;
  });
  return result ?? null;
}

/// Accende direttamente la strada fra due note (es. Maiusc+clic su un nodo).
export async function selectPath(from: string, to: string): Promise<GraphPath | null> {
  const root = vaultRootNow();
  const result = await race.last(async (expected) => {
    const found = await expected(findPath(from, to).catch(() => null));
    if (!found) {
      notify(t("grafo.state.error"), "guasto");
      return null;
    }
    if (vaultRootNow() !== root) return null;
    if ("miss" in found) {
      notifyMiss(found.miss, from, to);
      return null;
    }
    setPath(found);
    return found;
  });
  return result ?? null;
}
