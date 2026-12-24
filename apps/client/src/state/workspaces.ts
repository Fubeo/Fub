// I workspace nominati versionati (P06/F22): save/load/update/rename/delete
// di assetti reali della shell — albero riquadri, tab con pin/stack,
// cronologia avanti/indietro, link fra riquadri, modi, expanded, spazio
// attivo — con fallback esplicito per riferimenti mancanti e plugin
// disabilitati. Il layout anonimo «com'era la finestra» resta in
// `state/layout.ts` (chiave `layout`, macchina); i workspace nominati sono
// un’altra cosa: hanno un nome, una versione, e si scelgono.
//
// Persistenza versionata nello stato di vista (chiave `workspaces`, per
// vault su questa macchina): envelope `{v, workspaces}` + ignoto preservato.
// L'envelope incomprensibile è sola lettura; gli elementi danneggiati invece
// vanno in `quarantine` senza nascondere i workspace e i riquadri sani.
// Ogni tab ripristinata si verifica contro i documenti esistenti e le view
// dichiarate. Nessuna rete, nessun lock tenuto.
//
// **L'autorità è il disco, non la copia in memoria**, come per i segnalibri: ogni
// modifica legge l'elenco del vault in cui è stata chiesta, ci si posa sopra, lo
// scrive e aspetta l'esito; solo allora cambia ciò che si vede.
import type { Layout, PaneHistory, Tab } from "./layout";
import { HISTORY_LIMIT, parseLayout, persistableLayout, renameInLayout } from "./layout";
import { existingDocuments } from "../host/query";
import { inStateTurn, openVaultRoot, readStateStrict, writeStateStrict } from "./store";
import { asRecord } from "./guard";
import { parseShellGeometry, type ShellGeometry } from "./shell-geometry";

/// Versione dello schema scritto da questa shell.
export const WORKSPACES_VERSION = 1;
/// Chiave dello stato di vista. Il vault lo mette lo store da sé.
export const WORKSPACES_KEY = "workspaces";

export interface WorkspaceEntry {
  id: string;
  name: string;
  layout: Layout;
  expanded: string[];
  activeSpace: string | null;
  geometry?: ShellGeometry;
  updated: number;
  [k: string]: unknown;
}

export interface WorkspaceStoreV1 {
  v: 1;
  workspaces: WorkspaceEntry[];
  // Invalid entries and fields stay available for repair and survive writes.
  quarantine?: unknown[];
  [k: string]: unknown;
}

export type WorkspaceLoad =
  | { kind: "ok"; store: WorkspaceListSnapshot }
  | { kind: "empty" }
  /// Non si è (ancora) letto: non si sa che cosa c'è, e non si scrive.
  | { kind: "failed" }
  | { kind: "corrupt"; raw: unknown }
  | { kind: "future"; version: number; raw: unknown };

/// Come `WorkspaceLoad`, con l'elenco intero.
type ListLoad = Exclude<WorkspaceLoad, { kind: "ok" }> | { kind: "ok"; store: WorkspaceStoreV1 };

export interface WorkspaceListSnapshot {
  workspaces: Array<Pick<WorkspaceEntry, "id" | "name" | "expanded" | "activeSpace" | "updated"> & { tabs: number; panes: number }>;
}

export interface WorkspaceApplyReport {
  id: string;
  name: string;
  /// Tab documento scartate perché il doc non esiste più.
  missingDocs: string[];
  /// Tab view tenute ma senza provider dichiarato (fallback per id).
  undeclaredViews: string[];
  /// Cronologia potata per gli stessi motivi.
  prunedHistory: number;
  panes: number;
  tabs: number;
}

function cloneLayout(l: Layout): Layout {
  return JSON.parse(JSON.stringify(l)) as Layout;
}

function cleanName(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v.trim().slice(0, 80) : null;
}

function cleanId(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v : null;
}
// A malformed tab, history item or split does not cost the other panes.
// Probe each piece with the canonical layout parser rather than maintaining
// another tab grammar here; retain rejected source fragments for repair.
function salvageLayout(raw: unknown, workspace: string, rejected: unknown[]): Layout | null {
  const original = asRecord(raw);
  const rawPanes = asRecord(original?.panes);
  if (!rawPanes) return null;
  const panes: Layout["panes"] = {};
  for (const [paneId, value] of Object.entries(rawPanes)) {
    const source = asRecord(value);
    const tabs = Array.isArray(source?.tabs) ? source.tabs : Array.isArray(source?.docs) ? source.docs : null;
    if (!tabs) {
      rejected.push({ workspace, pane: paneId, invalid: value });
      continue;
    }
    const probe = (tab: unknown): Tab | null => {
      const parsed = parseLayout({
        tree: { k: "leaf", pane: paneId },
        panes: { [paneId]: { tabs: [tab], active: 0, modes: source?.modes, mode: source?.mode } },
        focus: paneId,
      });
      return parsed?.panes[paneId]?.tabs[0] ?? null;
    };
    const good: Tab[] = [];
    let active = -1;
    for (const [index, tab] of tabs.entries()) {
      const valid = probe(tab);
      if (!valid) rejected.push({ workspace, pane: paneId, tab });
      else {
        if (index === source?.active) active = good.length;
        good.push(valid);
      }
    }
    let history: PaneHistory | undefined;
    const sourceHistory = asRecord(source?.history);
    if (source?.history !== undefined) {
      if (!sourceHistory || !Array.isArray(sourceHistory.past) || !Array.isArray(sourceHistory.future)) {
        rejected.push({ workspace, pane: paneId, history: source?.history });
      } else {
        const past: Tab[] = [];
        const future: Tab[] = [];
        for (const [where, out] of [["past", past], ["future", future]] as const) {
          for (const item of sourceHistory[where] as unknown[]) {
            const valid = probe(item);
            if (valid) out.push(valid);
            else rejected.push({ workspace, pane: paneId, history: { [where]: item } });
          }
        }
        history = { past: past.slice(-HISTORY_LIMIT), future: future.slice(-HISTORY_LIMIT) };
      }
    }
    const candidate = {
      tabs: good,
      active: good.length === 0 ? -1 : active >= 0 ? active : 0,
      modes: source?.modes,
      mode: source?.mode,
      ...(history ? { history } : {}),
      ...(source?.link !== undefined ? { link: source.link } : {}),
    };
    let parsed = parseLayout({ tree: { k: "leaf", pane: paneId }, panes: { [paneId]: candidate }, focus: paneId });
    if (!parsed && source?.link !== undefined) {
      rejected.push({ workspace, pane: paneId, link: source.link });
      delete candidate.link;
      parsed = parseLayout({ tree: { k: "leaf", pane: paneId }, panes: { [paneId]: candidate }, focus: paneId });
    }
    if (parsed) panes[paneId] = parsed.panes[paneId]!;
    else rejected.push({ workspace, pane: paneId, invalid: value });
  }
  const seen = new Set<string>();
  const prune = (value: unknown): Layout["tree"] | null => {
    const node = asRecord(value);
    if (node?.k === "leaf" && typeof node.pane === "string" && panes[node.pane] && !seen.has(node.pane)) {
      seen.add(node.pane);
      return { k: "leaf", pane: node.pane };
    }
    if (node?.k === "split" && (node.dir === "row" || node.dir === "col") && Array.isArray(node.children)) {
      const children = node.children.map(prune).filter((child): child is Layout["tree"] => child !== null);
      if (children.length > 1) return { k: "split", dir: node.dir, children };
      if (children.length === 1) return children[0]!;
    }
    rejected.push({ workspace, tree: value });
    return null;
  };
  const tree = prune(original?.tree);
  const remaining = Object.keys(panes).filter((id) => !seen.has(id));
  if (tree && remaining.length) rejected.push({ workspace, tree: original?.tree });
  const children: Layout["tree"][] = [
    ...(tree ? [tree] : []),
    ...remaining.map((pane): Layout["tree"] => ({ k: "leaf", pane })),
  ];
  const recovered: Layout["tree"] | null = children.length > 1
    ? { k: "split", dir: "row", children }
    : children[0] ?? null;
  if (!recovered) return null;
  const ids = [...seen, ...remaining];
  const validPanes = Object.fromEntries(ids.map((id) => [id, panes[id]!]));
  const focus = typeof original?.focus === "string" && ids.includes(original.focus) ? original.focus : ids[0]!;
  if (focus !== original?.focus) rejected.push({ workspace, focus: original?.focus });
  return parseLayout({ tree: recovered, panes: validPanes, focus });
}


function parseEntry(v: unknown): { entry: WorkspaceEntry; rejected: unknown[] } | null {
  const o = asRecord(v);
  if (!o) return null;
  const id = cleanId(o.id);
  const name = typeof o.name === "string" && o.name.trim() !== "" ? o.name : null;
  if (!id || !name) return null;
  const rejected: unknown[] = [];
  const layout = parseLayout(o.layout) ?? salvageLayout(o.layout, id, rejected);
  if (!layout) return null;
  const expanded = Array.isArray(o.expanded)
    ? o.expanded.filter((e): e is string => typeof e === "string")
    : [];
  if (!Array.isArray(o.expanded) || expanded.length !== o.expanded.length)
    rejected.push({ workspace: id, expanded: o.expanded });
  const activeSpace = o.activeSpace === null || o.activeSpace === undefined
    ? null
    : typeof o.activeSpace === "string" ? o.activeSpace : null;
  if (o.activeSpace !== null && o.activeSpace !== undefined && typeof o.activeSpace !== "string")
    rejected.push({ workspace: id, activeSpace: o.activeSpace });
  const updated = typeof o.updated === "number" && Number.isFinite(o.updated) ? o.updated : Date.now();
  if (updated !== o.updated) rejected.push({ workspace: id, updated: o.updated });
  const { geometry, rejected: badGeometry } = o.geometry === undefined
    ? { geometry: undefined, rejected: {} }
    : parseShellGeometry(o.geometry);
  if (Object.keys(badGeometry).length) rejected.push({ workspace: id, geometry: badGeometry });
  const { id: _i, name: _n, layout: _l, expanded: _e, activeSpace: _a, updated: _u, geometry: _g, ...rest } = o;
  return {
    entry: {
      ...rest, id, name, layout: cloneLayout(layout), expanded: [...expanded],
      activeSpace: activeSpace === "" ? null : activeSpace, updated,
      ...(geometry ? { geometry } : {}),
    },
    rejected,
  };
}


/// Da JSON allo store versionato, o `null`. Mantiene l’ignoto per-chiave
/// (`...rest`) per migrazioni future: ciò che non si capisce si conserva,
// non si riscrive né si butta.
export function parseWorkspaceStore(v: unknown): WorkspaceStoreV1 | null {
  const o = asRecord(v);
  if (!o || o.v !== 1 || !Array.isArray(o.workspaces)) return null;
  const workspaces: WorkspaceEntry[] = [];
  const quarantine: unknown[] = Array.isArray(o.quarantine) ? [...o.quarantine]
    : o.quarantine === undefined ? [] : [{ quarantine: o.quarantine }];
  const seen = new Set<string>();
  for (const e of o.workspaces) {
    const parsed = parseEntry(e);
    if (!parsed || seen.has(parsed.entry.id)) {
      quarantine.push(e);
      continue;
    }
    seen.add(parsed.entry.id);
    workspaces.push(parsed.entry);
    quarantine.push(...parsed.rejected);
  }
  const { v: _v, workspaces: _w, quarantine: _q, ...rest } = o;
  return { ...rest, v: 1, workspaces, ...(quarantine.length ? { quarantine } : {}) };
}

/// L'ultimo elenco letto o scritto, e di quale vault è: è ciò che si mostra.
let shown: { vault: string | undefined; load: ListLoad } = { vault: undefined, load: { kind: "empty" } };

/// Le rinomine che l'elenco di un vault non ha ancora sul disco: la lettura dopo
/// porta gli id di prima, e chi la fa le applica e le scrive.
const renames = new Map<string | undefined, Array<readonly [string, string]>>();

function snapshotList(store: WorkspaceStoreV1): WorkspaceListSnapshot {
  return {
    workspaces: store.workspaces.map((w) => ({
      id: w.id,
      name: w.name,
      expanded: [...w.expanded],
      activeSpace: w.activeSpace,
      updated: w.updated,
      tabs: Object.values(w.layout.panes).reduce((n, p) => n + p.tabs.length, 0),
      panes: Object.keys(w.layout.panes).length,
    })),
  };
}

function makeId(prefix: string): string {
  const rand = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID().slice(0, 8)
    : Math.floor(Math.random() * 0xffffff).toString(36);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

/// Che cosa dice il disco. Assente = `empty`, futuro = `future` (sola
/// lettura), rotto = `corrupt`, non letto = `failed`.
async function readStore(vault: string | undefined): Promise<ListLoad> {
  let saved: unknown;
  try {
    saved = await readStateStrict<unknown>(WORKSPACES_KEY, vault);
  } catch {
    return { kind: "failed" };
  }
  if (saved === null || saved === undefined) return { kind: "empty" };
  const obj = asRecord(saved);
  if (obj && typeof obj.v === "number" && obj.v > WORKSPACES_VERSION) {
    return { kind: "future", version: obj.v, raw: saved };
  }
  const store = parseWorkspaceStore(saved);
  return store ? { kind: "ok", store } : { kind: "corrupt", raw: saved };
}

/// Mostra `load`, se il suo vault è ancora quello aperto. Una lettura mancata non
/// copre ciò che di quel vault si sapeva.
function show(vault: string | undefined, load: ListLoad): void {
  if (openVaultRoot() !== vault || (load.kind === "failed" && shown.vault === vault)) return;
  shown = { vault, load };
}

/// Ciò che si sa del vault aperto: `failed` finché non si è letto.
function current(): ListLoad {
  return shown.vault === openVaultRoot() ? shown.load : { kind: "failed" };
}

function told(load: ListLoad): WorkspaceLoad {
  return load.kind === "ok" ? { kind: "ok", store: snapshotList(load.store) } : load;
}

/// Un'operazione sull'elenco di `vault`: lo legge, ci applica le rinomine che
/// aspettavano, poi `change`, e scrive se qualcosa è cambiato. `change` rende
/// l'esito, o `null` (senza aver toccato niente) se non c'è niente da cambiare.
///
/// Rende `null` anche quando la modifica **non è sul disco**: elenco non letto,
/// futuro o rotto, scrittura fallita. Chi l'ha chiesta dice «salvato» solo
/// davanti a un esito.
function inTurn<T>(vault: string | undefined, change: (store: WorkspaceStoreV1, renamed: boolean) => T | null): Promise<T | null> {
  return inStateTurn(WORKSPACES_KEY, vault, async () => {
    const load = await readStore(vault);
    if (load.kind !== "ok" && load.kind !== "empty") {
      show(vault, load);
      return null;
    }
    const store: WorkspaceStoreV1 = load.kind === "ok" ? load.store : { v: 1, workspaces: [] };
    const waiting = renames.get(vault) ?? [];
    const applied = waiting.length;
    let renamed = false;
    for (const [from, to] of waiting) {
      for (const workspace of store.workspaces) renamed = renameInLayout(from, to, workspace.layout) || renamed;
    }
    const result = change(store, renamed);
    const empty = store.workspaces.length === 0 && !store.quarantine?.length;
    if (result !== null || renamed) {
      try {
        await writeStateStrict(WORKSPACES_KEY, empty ? null : store, vault);
      } catch {
        return null;
      }
    }
    waiting.splice(0, applied);
    show(vault, empty ? { kind: "empty" } : { kind: "ok", store });
    return result;
  });
}

/// Rilegge dal disco. Riscrive solo per le rinomine che aspettavano una lettura,
/// mai un elenco futuro o rotto.
export async function loadWorkspaces(): Promise<WorkspaceLoad> {
  await inTurn(openVaultRoot(), () => null);
  return workspaceLoadSnapshot();
}

/// Una nota rinominata segue anche nei workspace salvati, con la regola del
/// layout vivo: schede e cronologia che la nominavano nominano il nuovo id.
/// Senza, ripristinare il workspace scarterebbe la scheda come mancante mentre
/// la nota c'è (ADR 0188: una rinomina aggiorna chi tiene stato per documento).
/// Una scrittura sola per tutti i workspace toccati, e per le rinomine arrivate
/// insieme; `updated` resta quello dell'utente, perché l'assetto non l'ha cambiato
/// lui. Rende se con questa è cambiato qualcosa.
export async function renameInWorkspaces(from: string, to: string): Promise<boolean> {
  const vault = openVaultRoot();
  const waiting = renames.get(vault) ?? [];
  renames.set(vault, waiting);
  waiting.push([from, to]);
  return await inStateTurn(`${WORKSPACES_KEY}.renames`, vault, async () =>
    // Le ha già portate chi è passato prima.
    waiting.length === 0 ? null : inTurn(vault, (_store, renamed) => renamed || null)) === true;
}

export function workspaceLoadSnapshot(): WorkspaceLoad {
  return told(current());
}

export function getWorkspace(id: string): WorkspaceEntry | null {
  const load = current();
  const found = load.kind === "ok" ? load.store.workspaces.find((w) => w.id === id) : undefined;
  return found ? copyEntry(found) : null;
}

function copyEntry(entry: WorkspaceEntry): WorkspaceEntry {
  return { ...entry, layout: cloneLayout(entry.layout), expanded: [...entry.expanded],
    ...(entry.geometry ? { geometry: structuredClone(entry.geometry) } : {}) };
}

/// L'assetto com'è quando lo si chiede: la scrittura arriva dopo, e intanto i
/// riquadri veri cambiano.
function captured(layout: Layout, expanded: string[], activeSpace: string | null, geometry?: ShellGeometry) {
  return {
    layout: cloneLayout(persistableLayout(layout)),
    expanded: [...expanded],
    activeSpace,
    ...(geometry ? { geometry: structuredClone(geometry) } : {}),
    updated: Date.now(),
  };
}

/// Salva l’assetto corrente con un nome (F22): il layout reale, non un
/// riassunto. Nomi duplicati: l’ultimo vince sull’id più vecchio con lo
/// stesso nome? No — i nomi possono ripetersi, gli id no: la scelta avviene
/// per nome+data, mai per sovrascrittura silenziosa. `null` se non è sul disco.
export async function saveWorkspace(
  name: string,
  layout: Layout,
  expanded: string[],
  activeSpace: string | null,
  geometry?: ShellGeometry,
): Promise<WorkspaceEntry | null> {
  const [entry] = await saveWorkspaces([{ name, layout, expanded, activeSpace, ...(geometry ? { geometry } : {}) }]) ?? [];
  return entry ?? null;
}

/// Salva più assetti con una scrittura sola. `null` se non sono sul disco.
export async function saveWorkspaces(
  wanted: readonly { name: string; layout: Layout; expanded: string[]; activeSpace: string | null; geometry?: ShellGeometry }[],
): Promise<WorkspaceEntry[] | null> {
  const entries = wanted.flatMap((w): WorkspaceEntry[] => {
    const name = cleanName(w.name);
    return name ? [{ id: makeId("w"), name, ...captured(w.layout, w.expanded, w.activeSpace, w.geometry) }] : [];
  });
  if (entries.length === 0) return null;
  return inTurn(openVaultRoot(), (store) => {
    store.workspaces.push(...entries);
    return entries.map(copyEntry);
  });
}

/// Aggiorna i dati di un workspace esistente con l’assetto corrente.
export async function updateWorkspace(
  id: string,
  layout: Layout,
  expanded: string[],
  activeSpace: string | null,
  geometry?: ShellGeometry,
): Promise<WorkspaceEntry | null> {
  const now = captured(layout, expanded, activeSpace, geometry);
  return inTurn(openVaultRoot(), (store) => {
    const entry = store.workspaces.find((w) => w.id === id);
    return entry ? copyEntry(Object.assign(entry, now)) : null;
  });
}

export async function renameWorkspace(id: string, name: string): Promise<boolean> {
  const clean = cleanName(name);
  if (!clean) return false;
  return await inTurn(openVaultRoot(), (store) => {
    const entry = store.workspaces.find((w) => w.id === id);
    return entry ? !!Object.assign(entry, { name: clean, updated: Date.now() }) : null;
  }) === true;
}

export async function deleteWorkspace(id: string): Promise<boolean> {
  return await inTurn(openVaultRoot(), (store) => {
    const rest = store.workspaces.filter((w) => w.id !== id);
    if (rest.length === store.workspaces.length) return null;
    store.workspaces = rest;
    return true;
  }) === true;
}

/// Applica un workspace al layout live con fallback esplicito: i doc che
/// non esistono più escono dalle tab (e dalla history), le view senza
/// provider restano come fallback per id (brutte, non bugiarde). Il layout
/// corrente non si tocca finché il report non è pronto: chi chiama decide
/// se applicare o mostrare prima il conto. `declareView` dice quali view
/// sono montabili adesso; assente = nessuna è dichiarata.
export async function applyWorkspace(
  id: string,
  _live: Layout,
  declareView?: (view: string) => boolean,
): Promise<{ layout: Layout; geometry?: ShellGeometry; report: WorkspaceApplyReport } | null> {
  const entry = getWorkspace(id);
  if (!entry) return null;
  const docs = new Set<string>();
  for (const pane of Object.values(entry.layout.panes)) {
    for (const tab of pane.tabs) {
      if (tab.k === "doc") docs.add(tab.doc);
    }
    for (const past of pane.history?.past ?? []) {
      if (past.k === "doc") docs.add(past.doc);
    }
    for (const future of pane.history?.future ?? []) {
      if (future.k === "doc") docs.add(future.doc);
    }
  }
  const existing = docs.size > 0 ? await existingDocuments([...docs]) : new Set<string>();
  const missingDocs: string[] = [];
  const undeclaredViews: string[] = [];
  let prunedHistory = 0;
  const keepTab = (t: Tab): Tab | null => {
    if (t.k === "doc") {
      if (!existing.has(t.doc)) {
        missingDocs.push(t.doc);
        return null;
      }
      return t;
    }
    if (t.k === "shell") return null;
    if (declareView && !declareView(t.view) && !undeclaredViews.includes(t.view)) {
      undeclaredViews.push(t.view);
    }
    return t;
  };
  const layout: Layout = cloneLayout(entry.layout);
  let tabs = 0;
  for (const pane of Object.values(layout.panes)) {
    const previous = pane.tabs;
    const kept: Tab[] = [];
    let activeIndex = -1;
    for (const [index, tab] of previous.entries()) {
      const next = keepTab(tab);
      if (next) {
        if (index === pane.active) activeIndex = kept.length;
        kept.push(next);
      }
    }
    pane.tabs = kept;
    pane.active = kept.length === 0 ? -1 : activeIndex >= 0 ? activeIndex : 0;
    if (pane.history) {
      const past: Tab[] = [];
      for (const t of pane.history.past) {
        const next = keepTab(t);
        if (next) past.push(next);
        else prunedHistory += 1;
      }
      const future: Tab[] = [];
      for (const t of pane.history.future) {
        const next = keepTab(t);
        if (next) future.push(next);
        else prunedHistory += 1;
      }
      pane.history = { past, future } as PaneHistory;
    }
    tabs += kept.length;
  }
  // A saved workspace replaces the live layout only after every reference has
  // been checked; callers keep the live layout unchanged on failure.
  return {
    layout,
    ...(entry.geometry ? { geometry: entry.geometry } : {}),
    report: {
      id: entry.id,
      name: entry.name,
      missingDocs: [...new Set(missingDocs)],
      undeclaredViews,
      prunedHistory,
      panes: Object.keys(layout.panes).length,
      tabs,
    },
  };
}
