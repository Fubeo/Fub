// I segnalibri eterogenei (P06/F20): file, cartelle, ricerche, viste (grafo
// incluso), heading, blocchi, pagine web e gruppi, più il salvataggio di più
// tab. Le note appuntate restano nel sidecar del kernel; i vault preferiti e
// recenti restano nel registro di macchina: queste tre memorie non si
// mescolano, perché rispondono a tre domande diverse.
//
// Persistenza versionata nello stato di vista della shell (chiave
// `bookmarks`, per vault su questa macchina, come `history` e `palette`):
// envelope `{v, bookmarks, groups}` + ignoto preservato. Severa come
// `parseLayout`: un valore che non regge la forma vale come assente, futuro
// (`v > 1`) = sola lettura con fallback esplicito, mai riscrittura
// automatica. Nessuna rete, nessun provider chiamato, nessun lock tenuto.
//
// **L'autorità è il disco, non la copia in memoria.** Ogni modifica legge
// l'elenco del vault in cui è stata chiesta, ci si posa sopra, lo scrive e
// aspetta l'esito; solo allora cambia ciò che si vede. Una lettura che non
// riesce ferma la modifica: scrivere senza aver letto cancellerebbe l'elenco.
import { emptyFilter, matchesPath, parsePathFilter } from "./path-filter";
import type { Tab } from "./layout";
import { inStateTurn, openVaultRoot, readStateStrict, writeStateStrict } from "./store";
import { t } from "../i18n/strings";
import { notify } from "../ui/notify";
import { asRecord } from "./guard";
import { isFolderPage } from "../rules/mirrored";

/// Versione dello schema scritto da questa shell.
export const BOOKMARKS_VERSION = 1;
/// Chiave dello stato di vista. Il vault lo nomina ogni chiamata.
export const BOOKMARKS_KEY = "bookmarks";

/// Dove porta un segnalibro. Riusa identità esistenti: DocId per i doc,
/// path senza slash finale per le cartelle, id di `ViewSpec` per le viste,
/// span in byte per heading/blocco (come `openWikilink`), query così come è
/// stata scritta per le ricerche, URL per le pagine web, `Tab[]` per il
/// salvataggio di più tab.
export type BookmarkTarget =
  | { k: "doc"; doc: string; heading?: string | null; block?: string | null }
  | { k: "folder"; path: string }
  | { k: "search"; query: string }
  | { k: "view"; view: string; params?: unknown }
  | { k: "web"; url: string }
  | { k: "tabs"; tabs: Tab[]; label?: string | null }
  | { k: "workspace"; workspace: string };

export interface Bookmark {
  id: string;
  title: string;
  target: BookmarkTarget;
  created: number;
  [k: string]: unknown;
}

export interface BookmarkGroup {
  id: string;
  title: string;
  bookmarkIds: string[];
  [k: string]: unknown;
}

export interface BookmarkStoreV1 {
  v: 1;
  bookmarks: Bookmark[];
  groups: BookmarkGroup[];
  quarantine?: { bookmarks: unknown[]; groups: unknown[] };
  [k: string]: unknown;
}

export type BookmarkLoad =
  | { kind: "ok"; store: BookmarkStoreV1 }
  | { kind: "empty" }
  | { kind: "corrupt"; raw: unknown }
  /// Il disco non ha risposto: cosa c'è non si sa, e non si scrive.
  | { kind: "failed" }
  | { kind: "future"; version: number; raw: unknown };

/// L'ultimo elenco letto o scritto, e di quale vault è: è ciò che si mostra.
let shown: { vault: string | undefined; load: BookmarkLoad } = { vault: undefined, load: { kind: "empty" } };

function cleanString(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v : null;
}

/// Da JSON a target, o `null`. Severa: un doc vuoto, una tab rotta o una
/// specie sconosciuta valgono come voce rovinata, non come «apri niente».
/// Le viste restano opache (`params` qualunque): la validità la decide chi
/// le monta, che conosce le `ViewSpec` dichiarate.
export function parseBookmarkTarget(v: unknown): BookmarkTarget | null {
  const o = asRecord(v);
  if (!o) return null;
  if (o.k === "doc") {
    const doc = cleanString(o.doc);
    if (!doc) return null;
    const heading = o.heading === undefined || o.heading === null
      ? undefined
      : typeof o.heading === "string"
        ? o.heading
        : null;
    if (heading === null) return null;
    const block = o.block === undefined || o.block === null
      ? undefined
      : typeof o.block === "string"
        ? o.block
        : null;
    if (block === null) return null;
    return { k: "doc", doc, ...(heading ? { heading } : {}), ...(block ? { block } : {}) };
  }
  if (o.k === "folder") {
    const path = typeof o.path === "string" ? o.path : null;
    if (path === null) return null;
    return { k: "folder", path };
  }
  if (o.k === "search") {
    const query = cleanString(o.query);
    if (!query) return null;
    return { k: "search", query };
  }
  if (o.k === "view") {
    const view = cleanString(o.view);
    if (!view) return null;
    return { k: "view", view, ...(o.params === undefined ? {} : { params: o.params }) };
  }
  if (o.k === "web") {
    const url = cleanString(o.url);
    if (!url || !/^https?:\/\//i.test(url)) return null;
    return { k: "web", url };
  }
  if (o.k === "workspace") {
    const workspace = cleanString(o.workspace);
    return workspace ? { k: "workspace", workspace } : null;
  }
  if (o.k === "tabs") {
    if (!Array.isArray(o.tabs) || o.tabs.length === 0) return null;
    const tabs: Tab[] = [];
    for (const t of o.tabs) {
      const tab = parseTabRef(t);
      if (!tab) return null;
      tabs.push(tab);
    }
    const label = o.label === undefined || o.label === null
      ? undefined
      : typeof o.label === "string" && o.label.trim() !== ""
        ? o.label.trim()
        : null;
    if (label === null) return null;
    return { k: "tabs", tabs, ...(label ? { label } : {}) };
  }
  return null;
}

function parseTabRef(v: unknown): Tab | null {
  if (typeof v === "string") return v ? { k: "doc", doc: v } : null;
  const o = asRecord(v);
  if (!o) return null;
  const pinned = o.pinned === undefined || o.pinned === false
    ? {}
    : o.pinned === true
      ? { pinned: true as const }
      : null;
  if (!pinned) return null;
  const stack = o.stack === undefined
    ? {}
    : typeof o.stack === "string" && o.stack.trim() !== ""
      ? { stack: o.stack.trim() }
      : null;
  if (!stack) return null;
  if (o.k === "doc") {
    return typeof o.doc === "string" && o.doc ? { k: "doc", doc: o.doc, ...pinned, ...stack } : null;
  }
  if (o.k === "view") {
    // Gli argomenti dicono cosa mostra la vista: senza, riapre un'altra cosa.
    const params = o.params === undefined || o.params === null ? {} : { params: o.params };
    return typeof o.view === "string" && o.view ? { k: "view", view: o.view, ...params, ...pinned, ...stack } : null;
  }
  return null;
}

function parseBookmark(v: unknown): Bookmark | null {
  const o = asRecord(v);
  if (!o) return null;
  const id = cleanString(o.id);
  const title = cleanString(o.title);
  const target = parseBookmarkTarget(o.target);
  if (!id || !title || !target) return null;
  const created = typeof o.created === "number" && Number.isFinite(o.created) ? o.created : Date.now();
  const { id: _i, title: _t, target: _g, created: _c, ...rest } = o;
  return { ...rest, id, title, target: { ...(o.target as Record<string, unknown>), ...target }, created };
}

function parseGroup(v: unknown): BookmarkGroup | null {
  const o = asRecord(v);
  if (!o) return null;
  const id = cleanString(o.id);
  const title = cleanString(o.title);
  if (!id || !title) return null;
  if (!Array.isArray(o.bookmarkIds)) return null;
  const ids = o.bookmarkIds.filter((e): e is string => typeof e === "string" && e !== "");
  if (ids.length !== o.bookmarkIds.length) return null;
  const { id: _i, title: _t, bookmarkIds: _b, ...rest } = o;
  return { id, title, bookmarkIds: ids, ...rest };
}

/// Da JSON allo store versionato, o `null`. `v > 1` non è un errore di
/// forma: è un futuro che questa shell non capisce, e va detto (`future`),
/// non migrato in silenzio.
export function parseBookmarkStore(v: unknown): BookmarkStoreV1 | null {
  const o = asRecord(v);
  if (!o) return null;
  if (o.v !== 1) return null;
  if (!Array.isArray(o.bookmarks) || !Array.isArray(o.groups)) return null;
  const bookmarks: Bookmark[] = [];
  const quarantine = {
    bookmarks: [] as unknown[],
    groups: [] as unknown[],
  };
  const old = asRecord(o.quarantine);
  if (Array.isArray(old?.bookmarks)) quarantine.bookmarks.push(...old.bookmarks);
  if (Array.isArray(old?.groups)) quarantine.groups.push(...old.groups);
  const bookmarkIds = new Set<string>();
  for (const b of o.bookmarks) {
    const parsed = parseBookmark(b);
    if (parsed && !bookmarkIds.has(parsed.id)) {
      bookmarkIds.add(parsed.id);
      bookmarks.push(parsed);
    } else quarantine.bookmarks.push(b);
  }
  const groups: BookmarkGroup[] = [];
  const groupIds = new Set<string>();
  for (const g of o.groups) {
    const parsed = parseGroup(g);
    if (parsed && !groupIds.has(parsed.id)) {
      groupIds.add(parsed.id);
      groups.push(parsed);
    } else quarantine.groups.push(g);
  }
  const { v: _v, bookmarks: _b, groups: _g, quarantine: _q, ...rest } = o;
  return { ...rest, v: 1, bookmarks, groups,
    ...(quarantine.bookmarks.length || quarantine.groups.length ? { quarantine } : {}) };
}

function emptyStore(): BookmarkStoreV1 {
  return { v: 1, bookmarks: [], groups: [] };
}

/// Se `vault`, quello in cui il gesto è cominciato, è ancora aperto. Un nome o una
/// conferma si aspettano, e intanto la finestra può aprirne un altro: lì non si
/// scrive, e nel primo l'host, che lo ha chiuso, di solito rifiuterebbe. Allora
/// non si fa niente, e lo si dice.
export function stillInVault(
  vault: string | undefined,
  message: "bookmarks.vault_changed" | "intent.import_stopped" = "bookmarks.vault_changed",
): boolean {
  if (vault === openVaultRoot()) return true;
  notify(t(message), "guasto");
  return false;
}

/// Che cosa dice il disco. Assente = `empty`, futuro = `future` (sola
/// lettura), rotto = `corrupt`, non letto = `failed`.
async function readStore(vault: string): Promise<BookmarkLoad> {
  let saved: unknown;
  try {
    saved = await readStateStrict<unknown>(BOOKMARKS_KEY, vault);
  } catch {
    return { kind: "failed" };
  }
  if (saved === null || saved === undefined) return { kind: "empty" };
  const obj = asRecord(saved);
  if (obj && typeof obj.v === "number" && obj.v > BOOKMARKS_VERSION) {
    return { kind: "future", version: obj.v, raw: saved };
  }
  const store = parseBookmarkStore(saved);
  return store ? { kind: "ok", store } : { kind: "corrupt", raw: saved };
}

/// Le rinomine che l'elenco di un vault non ha ancora sul disco: la lettura
/// dopo porta i percorsi di prima, e chi la fa le applica e le scrive.
const renames = new Map<string, Array<readonly [string, string]>>();

/// Mostra `load`, se il suo vault è ancora quello aperto.
function show(vault: string, load: BookmarkLoad): void {
  if (openVaultRoot() === vault) shown = { vault, load };
}

/// Aggiorna i segnalibri che nominano `from` al percorso `to`, senza toccare
/// ordine, identità, gruppi, quarantena o campi ignoti. Il titolo segue solo
/// quando è ancora quello automatico di `from`.
function applyRename(store: BookmarkStoreV1, from: string, to: string): boolean {
  if (from === to) return false;
  let changed = false;
  const oldTitle = bookmarkTitle(from);
  const newTitle = bookmarkTitle(to);
  for (const bookmark of store.bookmarks) {
    const target = bookmark.target;
    if (target.k === "doc") {
      if (target.doc !== from) continue;
      changed = true;
      bookmark.target = { ...target, doc: to };
      if (bookmark.title === oldTitle) bookmark.title = newTitle;
    } else if (target.k === "tabs") {
      let touched = false;
      const tabs = target.tabs.map((tab) => {
        if (tab.k !== "doc" || tab.doc !== from) return tab;
        touched = true;
        return { ...tab, doc: to };
      });
      if (touched) {
        changed = true;
        bookmark.target = { ...target, tabs };
      }
    }
  }
  return changed;
}

/// Un turno sull'elenco di `vault`: legge dal disco, applica le rinomine in
/// coda, poi `change`, e scrive solo se qualcosa è cambiato. Le rinomine
/// escono dalla coda soltanto dopo che la scrittura è riuscita.
function inTurn<T>(
  vault: string,
  change: (store: BookmarkStoreV1, renamed: boolean) => T | null,
): Promise<{ load: BookmarkLoad; result: T | null }> {
  return inStateTurn(BOOKMARKS_KEY, vault, async () => {
    const load = await readStore(vault);
    if (load.kind !== "ok" && load.kind !== "empty") {
      show(vault, load);
      return { load, result: null };
    }
    const store = load.kind === "ok" ? copyStore(load.store) : emptyStore();
    const waiting = renames.get(vault) ?? [];
    const applied = waiting.length;
    let renamed = false;
    for (const [from, to] of waiting) {
      renamed = applyRename(store, from, to) || renamed;
    }
    const result = change(store, renamed);
    const empty = store.bookmarks.length === 0 && store.groups.length === 0
      && !store.quarantine?.bookmarks.length && !store.quarantine?.groups.length;
    if (result !== null || renamed) {
      try {
        await writeStateStrict(BOOKMARKS_KEY, empty ? null : store, vault);
      } catch {
        return { load, result: null };
      }
    }
    waiting.splice(0, applied);
    const next: BookmarkLoad = empty ? { kind: "empty" } : { kind: "ok", store };
    show(vault, next);
    return { load: next, result };
  });
}

/// Rilegge dal disco. Riscrive solo per le rinomine che aspettavano una lettura,
/// mai un elenco futuro o rotto.
export async function loadBookmarks(): Promise<BookmarkLoad> {
  const vault = openVaultRoot();
  if (vault === undefined) return { kind: "empty" };
  const { load } = await inTurn(vault, () => null);
  return copyOf(load);
}

/// L'ultimo elenco letto del vault aperto, per chi disegna senza rileggere.
export function bookmarkLoadSnapshot(): BookmarkLoad {
  return shown.vault === openVaultRoot() ? copyOf(shown.load) : { kind: "empty" };
}

function copyOf(load: BookmarkLoad): BookmarkLoad {
  return load.kind === "ok" ? { kind: "ok", store: copyStore(load.store) } : load;
}

function copyStore(store: BookmarkStoreV1): BookmarkStoreV1 {
  return {
    ...store,
    bookmarks: store.bookmarks.map((b) => ({ ...b, target: cloneTarget(b.target) })),
    groups: store.groups.map((g) => ({ ...g, bookmarkIds: [...g.bookmarkIds] })),
  };
}

function cloneTarget(t: BookmarkTarget): BookmarkTarget {
  if (t.k === "tabs") return { ...t, tabs: t.tabs.map((tab) => ({ ...tab })) };
  return { ...t } as BookmarkTarget;
}

/// Una modifica dell'elenco: `change` riceve ciò che il disco ha detto, lo
/// ritocca e rende l'esito, o `null` se non c'è niente da cambiare.
///
/// Rende `null` anche quando la modifica **non è sul disco**: nessun vault
/// aperto, elenco non letto, futuro o rotto, scrittura fallita. Chi l'ha chiesta
/// dice «salvato» solo davanti a un esito.
export async function editBookmarks<T>(change: (store: BookmarkStoreV1) => T | null): Promise<T | null> {
  const vault = openVaultRoot();
  if (vault === undefined) return null;
  return (await inTurn(vault, (store) => change(store))).result;
}

/// Una nota o un file rinominato segue nei segnalibri e nelle schede salvate,
/// con una scrittura sola per tutte le rinomine arrivate insieme. Rende se
/// qualcosa è cambiato sul disco.
export async function renameInBookmarks(from: string, to: string): Promise<boolean> {
  const vault = openVaultRoot();
  if (vault === undefined) return false;
  const waiting = renames.get(vault) ?? [];
  renames.set(vault, waiting);
  waiting.push([from, to]);
  return await inStateTurn(`${BOOKMARKS_KEY}.renames`, vault, async () =>
    // Le ha già portate chi è passato prima.
    waiting.length === 0 ? null : (await inTurn(vault, (_store, renamed) => renamed || null)).result) === true;
}

/// Una modifica che riesce o no, senza altro da rendere.
async function edited(change: (store: BookmarkStoreV1) => boolean): Promise<boolean> {
  return await editBookmarks((store) => change(store) || null) === true;
}

/// Uno spostamento: `false` se non c'era dove andare, `null` se non è arrivato sul
/// disco. Solo il secondo è un guasto.
async function stepped(change: (store: BookmarkStoreV1) => boolean): Promise<boolean | null> {
  let still = false;
  const done = await editBookmarks((store) => {
    still = !change(store);
    return still ? null : true;
  });
  return still ? false : done;
}

function makeId(prefix: string): string {
  const rand = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID().slice(0, 8)
    : Math.floor(Math.random() * 0xffffff).toString(36);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

/// Lo stato dell'ultima lettura, per chi disegna senza rileggere.
export function bookmarkStatus(): BookmarkLoad["kind"] {
  return bookmarkLoadSnapshot().kind;
}

function shownStore(): BookmarkStoreV1 {
  const load = bookmarkLoadSnapshot();
  return load.kind === "ok" ? load.store : emptyStore();
}

export function listBookmarks(): Bookmark[] {
  return shownStore().bookmarks;
}

export function listGroups(): BookmarkGroup[] {
  return shownStore().groups;
}

/// Il nome di serie del segnalibro di un percorso: il nome del file, e per la
/// pagina di una cartella (`X/_index.md`) il nome della cartella, come
/// nell'albero.
export function bookmarkTitle(path: string): string {
  const parts = path.split("/").filter(Boolean);
  if (parts.length > 1 && isFolderPage(parts.join("/"))) return parts[parts.length - 2]!;
  return parts.pop() ?? path;
}

/// Aggiunge a `store` un segnalibro, o `null` senza un nome.
export function putBookmark(store: BookmarkStoreV1, title: string, target: BookmarkTarget): Bookmark | null {
  const clean = title.trim();
  if (!clean) return null;
  const bookmark: Bookmark = { id: makeId("b"), title: clean, target: cloneTarget(target), created: Date.now() };
  store.bookmarks.push(bookmark);
  return bookmark;
}

/// Aggiunge a `store` un gruppo vuoto, o `null` senza un nome.
export function putGroup(store: BookmarkStoreV1, title: string): BookmarkGroup | null {
  const clean = title.trim();
  if (!clean) return null;
  const group: BookmarkGroup = { id: makeId("g"), title: clean, bookmarkIds: [] };
  store.groups.push(group);
  return group;
}

export async function addBookmark(title: string, target: BookmarkTarget): Promise<Bookmark | null> {
  return editBookmarks((store) => putBookmark(store, title, target));
}

/// Salva le tab aperte come un segnalibro solo (F20): il gruppo resta dove
/// sta, le sessioni restano uniche — qui si ricordano identità, non testi.
/// Nemmeno viste: la superficie scelta per una linguetta (un disegno guardato
/// come sorgente) resta della linguetta, e il segnalibro riapre il documento
/// sulla sua superficie. Si toglie qui, apposta, e non per caso alla rilettura.
export async function saveTabsAsBookmark(title: string, tabs: Tab[]): Promise<Bookmark | null> {
  const clean = tabs.filter((t) =>
    (t.k === "doc" && t.doc) || (t.k === "view" && t.view),
  );
  if (clean.length === 0) return null;
  return addBookmark(title, { k: "tabs", tabs: clean.map(withoutOverride) });
}

function withoutOverride(tab: Tab): Tab {
  if (tab.k !== "doc") return { ...tab };
  return { k: "doc", doc: tab.doc, ...(tab.pinned ? { pinned: true } : {}), ...(tab.stack ? { stack: tab.stack } : {}) };
}

export async function removeBookmark(id: string): Promise<boolean> {
  return edited((store) => {
    if (!store.bookmarks.some((b) => b.id === id)) return false;
    store.bookmarks = store.bookmarks.filter((b) => b.id !== id);
    for (const g of store.groups) g.bookmarkIds = g.bookmarkIds.filter((b) => b !== id);
    return true;
  });
}

export async function renameBookmark(id: string, title: string): Promise<boolean> {
  return edited((store) => retitle(store.bookmarks, id, title));
}

function retitle(entries: { id: string; title: string }[], id: string, title: string): boolean {
  const entry = entries.find((e) => e.id === id);
  const clean = title.trim();
  if (!entry || !clean) return false;
  entry.title = clean;
  return true;
}

function swap<T>(list: T[], from: number, to: number): void {
  [list[from], list[to]] = [list[to]!, list[from]!];
}

/// Un passo su (`-1`) o giù (`1`) fra i segnalibri che si vedono insieme:
/// quelli del suo gruppo, nell'ordine del gruppo, o quelli senza gruppo. Lo
/// spostamento nell'elenco intero non basta: un gruppo disegna i suoi in
/// `bookmarkIds`, e un vicino nell'elenco può stare in un altro gruppo.
export async function stepBookmark(id: string, step: -1 | 1): Promise<boolean | null> {
  return stepped((store) => {
    if (!store.bookmarks.some((b) => b.id === id)) return false;
    const known = new Set(store.bookmarks.map((b) => b.id));
    const ids = store.groups.find((g) => g.bookmarkIds.includes(id))?.bookmarkIds;
    if (ids) {
      const from = ids.indexOf(id);
      let to = from + step;
      while (to >= 0 && to < ids.length && !known.has(ids[to]!)) to += step;
      if (to < 0 || to >= ids.length) return false;
      swap(ids, from, to);
      return true;
    }
    const grouped = new Set(store.groups.flatMap((g) => g.bookmarkIds));
    const loose = store.bookmarks.filter((b) => !grouped.has(b.id)).map((b) => b.id);
    const neighbour = loose[loose.indexOf(id) + step];
    if (neighbour === undefined) return false;
    swap(store.bookmarks, store.bookmarks.findIndex((b) => b.id === id), store.bookmarks.findIndex((b) => b.id === neighbour));
    return true;
  });
}

/// Un passo su o giù per un gruppo, fra i gruppi.
export async function stepGroup(id: string, step: -1 | 1): Promise<boolean | null> {
  return stepped((store) => {
    const from = store.groups.findIndex((g) => g.id === id);
    const to = from + step;
    if (from < 0 || to < 0 || to >= store.groups.length) return false;
    swap(store.groups, from, to);
    return true;
  });
}

export async function addGroup(title: string): Promise<BookmarkGroup | null> {
  return editBookmarks((store) => putGroup(store, title));
}

export async function removeGroup(id: string): Promise<boolean> {
  return edited((store) => {
    if (!store.groups.some((g) => g.id === id)) return false;
    store.groups = store.groups.filter((g) => g.id !== id);
    return true;
  });
}

export async function renameGroup(id: string, title: string): Promise<boolean> {
  return edited((store) => retitle(store.groups, id, title));
}

export async function setBookmarkGroup(bookmarkId: string, groupId: string | null): Promise<boolean> {
  return edited((store) => {
    if (!store.bookmarks.some((b) => b.id === bookmarkId)) return false;
    if (groupId !== null && !store.groups.some((g) => g.id === groupId)) return false;
    for (const g of store.groups) {
      if (g.id !== groupId) g.bookmarkIds = g.bookmarkIds.filter((b) => b !== bookmarkId);
      else if (!g.bookmarkIds.includes(bookmarkId)) g.bookmarkIds.push(bookmarkId);
    }
    return true;
  });
}

// Un segnalibro resta col filtro se il titolo o la destinazione lo
// contengono, senza badare alle maiuscole.
export function bookmarkMatches(title: string, where: string, query: string): boolean {
  // La regola dell'esplora (`path-filter.ts`): ogni parola sta nel nome o nel
  // percorso, e una parola col meno toglie il segnalibro se la contiene il
  // nome o un pezzo del percorso.
  const filter = parsePathFilter(query);
  if (emptyFilter(filter)) return true;
  const name = title.toLocaleLowerCase();
  const text = `${name}\n${where.toLocaleLowerCase()}`;
  if (!filter.include.every((word) => text.includes(word))) return false;
  return (
    !filter.exclude.some((word) => name.includes(word)) &&
    matchesPath({ include: [], exclude: filter.exclude }, where)
  );
}

// Le voci lasciate cadere sul pannello, ognuna un segnalibro col suo nome, con
// una scrittura sola: quante sono entrate.
export async function bookmarkDropped(ids: readonly string[]): Promise<number> {
  const added = await editBookmarks((store) =>
    ids.filter((id) => putBookmark(store, bookmarkTitle(id), { k: "doc", doc: id })).length || null);
  return added ?? 0;
}
