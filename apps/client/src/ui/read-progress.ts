// Avanzamento di lettura nei PDF lunghi (`piano/cornice-margine`, T18): da 12
// pagine in su ricorda per ogni file la pagina più lontana a cui ci si è
// fermati, nello stato di vista `resume.read` (per vault, al più 400 voci), e
// disegna `.rp-bar` sotto il nome del file nella testata del riquadro.
import { pdfIdWithoutFragment } from "../editors/media/pdf-ids";
import type { PdfSurfacePages } from "../editors/pdf/surface";
import { api } from "../host/ipc";
import { settings } from "../host/query";
import { t } from "../i18n/strings";
import { panes, type Pane } from "../state/document-controller-state";
import { FileNames } from "../state/file-names";
import { onEvent } from "../state/kernel";
import { settingTouches } from "../state/setting-change";
import { openVaultRoot, state, trackStateWrite, vaultArg } from "../state/store";
import { allCommands, readBinding } from "./commands";
import { openLifetime, type Lifetime } from "./lifetime";
import { setTooltip } from "./tooltip";

export const RP_LONG = 12;
export const RESUME_READ_KEY = "resume.read";
const MAX_ENTRIES = 400;
/// Fermarsi è non muoversi per questo tempo, lo stesso della ripresa: le pagine
/// attraversate scorrendo non contano come lette.
const REST_MS = 160;
const SAVE_DEBOUNCE_MS = 2000;
const SETTING_KEY = "files.read-progress";

/// La testata di un riquadro che mostra un documento, e la superficie seguita.
interface Head {
  readonly pane: Pane;
  readonly el: HTMLElement;
  readonly doc: string;
  /// Il percorso intero, che è il suggerimento della testata senza la riga.
  readonly path: string;
  name: string;
  readonly pages: PdfSurfacePages | null;
  readonly life: Lifetime;
  rest: ReturnType<typeof setTimeout> | null;
}

const maxPageByDoc = new Map<string, number>();
const pageCountByDoc = new Map<string, number>();
const heads = new Map<string, Head>();

let enabled = true;
let dirty = false;
/// Finché lo stato del vault non è stato letto bene non si scrive: un guasto di
/// lettura non deve costare le pagine già ricordate.
let writable = false;
let generation = 0;
let saveLife: Lifetime | null = null;
let writing: Promise<void> = Promise.resolve();

function cancelSave(): void {
  saveLife?.close();
  saveLife = null;
}

function scheduleSave(): void {
  if (saveLife) return;
  const life = openLifetime();
  saveLife = life;
  const id = setTimeout(() => {
    if (saveLife === life) saveLife = null;
    life.close();
    void save().catch(() => {});
  }, SAVE_DEBOUNCE_MS);
  life.add(() => clearTimeout(id));
}

/// Le scritture vanno in fila: una lenta non rimette il valore di prima.
function save(): Promise<void> {
  cancelSave();
  const mine = generation;
  const waits = dirty && writable;
  const next = writing.catch(() => {}).then(async () => {
    if (!dirty || !writable || mine !== generation) return;
    dirty = false;
    try {
      // Il vault per nome: mentre se ne apre un altro il corrente dell'host è già quello.
      await api.setViewState(RESUME_READ_KEY, { v: 1, max: [...maxPageByDoc] }, ...vaultArg(state.vaultRoot));
    } catch (error) {
      if (mine === generation) dirty = true;
      throw error;
    }
  });
  writing = next;
  return waits ? trackStateWrite(openVaultRoot(), next) : next;
}

/// Salva subito, con la pagina su cui ci si trova adesso: si chiama prima di
/// chiudere il vault o la finestra.
export async function flushReadProgress(): Promise<void> {
  for (const head of [...heads.values()]) if (head.rest !== null) settle(head);
  await save();
}

function dropOldest(): void {
  while (maxPageByDoc.size > MAX_ENTRIES) {
    const oldest = maxPageByDoc.keys().next().value;
    if (oldest === undefined) return;
    maxPageByDoc.delete(oldest);
  }
}

function readStored(raw: unknown): void {
  if (!raw || typeof raw !== "object") return;
  const { v, max } = raw as { v?: unknown; max?: unknown };
  if (v !== 1 || !Array.isArray(max)) return;
  for (const entry of max as unknown[]) {
    if (!Array.isArray(entry)) continue;
    const [doc, page] = entry as unknown[];
    if (typeof doc !== "string" || !doc || typeof page !== "number" || !Number.isFinite(page) || page < 1) continue;
    maxPageByDoc.set(doc, Math.floor(page));
  }
  dropOldest();
}

/// Legge le pagine del vault appena aperto. Lo chiama l'apertura del vault
/// prima di disegnare i riquadri, come per la ripresa (`loadSpots`).
export async function loadReadProgress(): Promise<void> {
  const mine = ++generation;
  cancelSave();
  // I riquadri a schermo sono ancora quelli del vault di prima: non devono
  // scrivere le loro pagine in quello nuovo. Il disegno li riaggancia.
  for (const id of [...heads.keys()]) forget(id);
  maxPageByDoc.clear();
  pageCountByDoc.clear();
  dirty = false;
  writable = false;
  names.reading();
  const [stored] = await Promise.all([
    api.viewState(RESUME_READ_KEY, ...vaultArg(openVaultRoot())).then(
      (value) => ({ value: value as unknown }),
      () => null,
    ),
    rereadSetting(),
  ]);
  if (mine !== generation) return;
  if (stored) {
    writable = true;
    readStored(stored.value);
  }
  names.read();
  paintAll();
}

async function rereadSetting(): Promise<void> {
  try {
    const entry = (await settings()).find((e) => e.spec.key === SETTING_KEY);
    if (!entry) return;
    enabled = entry.value !== false;
    paintAll();
  } catch {
    // Mantiene l'ultimo valore letto.
  }
}

/// Ci si è fermati a `farPage`: la pagina ricordata va solo in avanti.
export function recordReadPage(doc: string, farPage: number, pageCount: number): void {
  if (!Number.isFinite(farPage) || !Number.isFinite(pageCount) || pageCount <= 0) return;
  pageCountByDoc.set(doc, Math.floor(pageCount));
  const far = Math.floor(farPage);
  // I PDF corti non hanno la riga: non tolgono il posto a quelli lunghi.
  if (far > 0 && pageCount >= RP_LONG) {
    const known = maxPageByDoc.get(doc) ?? 0;
    // In fondo va anche chi non avanza: è il file letto più di recente.
    maxPageByDoc.delete(doc);
    maxPageByDoc.set(doc, Math.max(known, far));
    dropOldest();
    if (far > known) {
      dirty = true;
      scheduleSave();
    }
  }
  paintAll();
}

/// Percentuale letta di un PDF lungo (`0` sotto 12 pagine, mai letto o spento).
export function readProgressPercent(doc: string, pageCount: number): number {
  if (!enabled || pageCount < RP_LONG) return 0;
  const far = maxPageByDoc.get(doc) ?? 0;
  if (far <= 0) return 0;
  return Math.max(1, Math.round(Math.min(1, far / pageCount) * 100));
}

/// Quante pagine ha un PDF e quanto se n'è letto, per la tavola dei file
/// aperti. `null` finché il file non è stato aperto in questa sessione: il
/// numero delle pagine lo sa solo il lettore.
export function readingOf(path: string): { readonly pages: number; readonly pct: number } | null {
  const doc = pdfIdWithoutFragment(path);
  const pages = pageCountByDoc.get(doc);
  return pages === undefined ? null : { pages, pct: readProgressPercent(doc, pages) };
}

function paint({ el, doc, path, name }: Head): void {
  const pct = readProgressPercent(doc, pageCountByDoc.get(doc) ?? 0);
  if (pct <= 0) {
    if (clearBar(el)) setTooltip(el, path);
    return;
  }
  let bar = el.querySelector<HTMLElement>(":scope > .rp-bar");
  if (!bar) {
    bar = document.createElement("i");
    bar.className = "rp-bar";
    bar.setAttribute("aria-hidden", "true");
    el.append(bar);
  }
  bar.style.setProperty("--rp", `${pct}%`);
  // Un `div` senza ruolo non può avere un nome.
  el.setAttribute("role", "group");
  el.setAttribute("aria-label", t("legato.read.label", { title: name, pct }));
  const keys = readBinding(allCommands().find((entry) => entry.id === "shell.tab.recent")?.binding);
  setTooltip(el, t("legato.read.tip", { pct }), { tasti: keys || undefined, lunga: path });
}

function clearBar(el: HTMLElement): boolean {
  const bar = el.querySelector(":scope > .rp-bar");
  if (!bar) return false;
  bar.remove();
  el.removeAttribute("role");
  el.removeAttribute("aria-label");
  return true;
}

function paintAll(): void {
  for (const [id, head] of [...heads]) {
    if (panes.get(id) === head.pane) paint(head);
    else forget(id);
  }
}

function forget(id: string): void {
  heads.get(id)?.life.close();
  heads.delete(id);
}

/// Ci si è fermati: vale la pagina che si vede adesso.
function settle(head: Head): void {
  if (head.rest !== null) clearTimeout(head.rest);
  head.rest = null;
  const { pane, pages, doc } = head;
  if (!pages || panes.get(pane.id) !== pane || heads.get(pane.id) !== head) return;
  recordReadPage(doc, pages.furthest(), pages.total());
}

function pagesOf(pane: Pane, path: string): PdfSurfacePages | null {
  // Durante un cambio di file la testata è già del nuovo e la superficie no.
  if (pane.shown?.k !== "doc" || pane.shown.doc !== path) return null;
  return (pane.surface as { pages?: PdfSurfacePages } | null)?.pages ?? null;
}

/// Disegna la riga nella testata di `pane` e segue le pagine del suo PDF. La
/// chiama ogni disegno della testata; `path` è `null` per ciò che non è un file.
export function drawReadProgress(pane: Pane, el: HTMLElement, path: string | null, name: string): void {
  if (path === null || !pdfIdWithoutFragment(path).toLowerCase().endsWith(".pdf")) {
    forget(pane.id);
    clearBar(el);
    return;
  }
  const pages = pagesOf(pane, path);
  const known = heads.get(pane.id);
  if (known && known.pane === pane && known.el === el && known.path === path && known.pages === pages) {
    known.name = name;
    paint(known);
    return;
  }
  forget(pane.id);
  const life = openLifetime();
  const head: Head = { pane, el, doc: pdfIdWithoutFragment(path), path, name, pages, life, rest: null };
  heads.set(pane.id, head);
  if (pages) {
    const moved = (): void => {
      const total = pages.total();
      if (total <= 0) return;
      if (pageCountByDoc.get(head.doc) !== total) {
        pageCountByDoc.set(head.doc, total);
        paintAll();
      }
      if (head.rest !== null) clearTimeout(head.rest);
      head.rest = setTimeout(() => settle(head), REST_MS);
    };
    life.add(pages.subscribe(moved));
    life.add(() => {
      if (head.rest !== null) clearTimeout(head.rest);
      head.rest = null;
    });
    moved();
  }
  paint(head);
}

/// Il PDF ha cambiato nome o cartella: la pagina lo segue.
function moveEntry(from: string, to: string): void {
  const page = maxPageByDoc.get(from);
  const count = pageCountByDoc.get(from);
  if (count !== undefined) {
    pageCountByDoc.delete(from);
    pageCountByDoc.set(to, count);
  }
  if (page === undefined) return;
  maxPageByDoc.delete(from);
  maxPageByDoc.set(to, Math.max(page, maxPageByDoc.get(to) ?? 0));
  dirty = true;
  scheduleSave();
  paintAll();
}

// Un'eliminazione invece non toglie la voce: un file ripristinato, o riscritto da
// un altro programma, ritrova la sua pagina; il tetto fa il resto.
const names = new FileNames({ moved: moveEntry });

export function mountReadProgress(lifetime: Lifetime): void {
  lifetime.add(
    onEvent("setting_changed", ({ key }) => {
      if (settingTouches(key, (k) => k === SETTING_KEY)) void rereadSetting();
    }),
  );
  names.mount(lifetime);
  lifetime.add(() => {
    for (const id of [...heads.keys()]) forget(id);
    cancelSave();
  });
}

/** Solo per i test: come una finestra appena aperta. */
export function _resetReadProgressForTest(): void {
  cancelSave();
  for (const id of [...heads.keys()]) forget(id);
  generation++;
  enabled = true;
  dirty = false;
  writable = false;
  writing = Promise.resolve();
  maxPageByDoc.clear();
  pageCountByDoc.clear();
}
