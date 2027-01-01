// Riprendere da dove eri (`piano/cornice-margine`, T9): ricorda per ogni file
// del vault il punto di lettura (`SurfaceScrollPoint`, LRU di al più 400 voci)
// e riporta lì una superficie montata da capo quando `files.resume === "spot"`.
import type { SurfaceScrollPoint } from "../editors/core/registry";
import { api } from "../host/ipc";
import { FileNames } from "./file-names";
import { onEvent } from "./kernel";
import { settings } from "../host/query";
import { settingTouches } from "./setting-change";
import { openLifetime, type Lifetime } from "../ui/lifetime";
import { panes } from "./document-controller-state";
import type { Tab } from "./layout";
import { openVaultRoot, state, trackStateWrite, vaultArg } from "./store";

export const RESUME_SPOTS_KEY = "resume.spots";
export const RESUME_MAX_SPOTS = 400;
const RESUME_SETTING_KEY = "files.resume";
const SCROLL_DEBOUNCE_MS = 160;
const SAVE_DEBOUNCE_MS = 2000;
const MAX_ARRIVE_FRAMES = 10;

export interface ResumedSpot {
  readonly paneId: string;
  readonly doc: string;
  readonly point: SurfaceScrollPoint;
  readonly pdfPage?: number | null;
}

type ResumeMode = "spot" | "top";

const spots = new Map<string, SurfaceScrollPoint>();
/// La ripresa che un riquadro aspetta: resta finché il fotogramma non la porta a
/// termine, così un altro giro del disegno non la perde e un salto la ferma.
const pendingArrival = new Map<string, string>();
/// I nomi lasciati da un file rinominato o cancellato, col punto di chi è stato
/// cancellato: il riquadro che se ne va lo leggerebbe ancora, e il punto
/// tornerebbe sotto un nome che non è più suo. Vale finché il nome non è di nuovo
/// di un file che si apre.
const gone = new Map<string, SurfaceScrollPoint | null>();
const listeners = new Set<(spot: ResumedSpot) => void>();
const droppedListeners = new Set<(paneId: string) => void>();

let resumeMode: ResumeMode = "spot";
let dirty = false;
/// I punti del vault sul disco si sono letti: finché non è così non si scrive, o
/// i pochi di questa sessione coprirebbero tutti gli altri.
let known = true;
/// I nomi cambiati prima di aver letto (`null` se il file è sparito).
let unseen: [from: string, to: string | null][] = [];
let generation = 0;
let watchLife: Lifetime | null = null;
let saveLife: Lifetime | null = null;
let settingHooked = false;

function isValidPoint(raw: unknown): raw is SurfaceScrollPoint {
  if (!raw || typeof raw !== "object") return false;
  const p = raw as Partial<SurfaceScrollPoint>;
  return (
    typeof p.offset === "number" &&
    Number.isFinite(p.offset) &&
    typeof p.top === "number" &&
    Number.isFinite(p.top)
  );
}

function recordSpot(doc: string, point: SurfaceScrollPoint): void {
  if (!isValidPoint(point) || gone.has(doc)) return;
  const prev = spots.get(doc);
  if (prev && prev.offset === point.offset && prev.top === point.top) return;
  spots.delete(doc);
  spots.set(doc, { offset: point.offset, top: point.top });
  dropOldest(spots);
  touched();
}

function dropOldest(map: Map<string, unknown>): void {
  while (map.size > RESUME_MAX_SPOTS) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

function touched(): void {
  dirty = true;
  scheduleSave();
}

function leaveName(doc: string, point: SurfaceScrollPoint | null): void {
  gone.delete(doc);
  gone.set(doc, point);
  dropOldest(gone);
}

const names = new FileNames({
  // Il nome nuovo era libero: un punto che portasse già è di un file di prima.
  moved(from, to) {
    if (!known) unseen.push([from, to]);
    // Il ripristino dal cestino è una rinomina da `.trash/`, dove il file ha un
    // altro nome: il punto è quello che aveva quando è stato cancellato.
    const restored = from.startsWith(".trash/") ? gone.get(to) : undefined;
    const point = spots.get(from) ?? restored;
    const had = spots.delete(from);
    const stale = spots.delete(to);
    if (point) spots.set(to, point);
    leaveName(from, null);
    gone.delete(to);
    for (const [paneId, doc] of pendingArrival) if (doc === from) pendingArrival.set(paneId, to);
    if (had || stale || point || !known) touched();
  },
  removed(id) {
    if (!known) unseen.push([id, null]);
    leaveName(id, spots.get(id) ?? null);
    if (spots.delete(id) || !known) touched();
  },
});

/// Il punto segue il file: va montato prima di aprire un vault.
export function mountResume(lifetime: Lifetime): void {
  names.mount(lifetime);
}

function scheduleSave(): void {
  if (saveLife) return;
  const life = openLifetime();
  saveLife = life;
  const id = setTimeout(() => {
    if (saveLife === life) saveLife = null;
    life.close();
    void flushSpots().catch(() => {});
  }, SAVE_DEBOUNCE_MS);
  life.add(() => clearTimeout(id));
}

function cancelSaveTimer(): void {
  saveLife?.close();
  saveLife = null;
}

async function rereadResumeSetting(): Promise<void> {
  try {
    const entry = (await settings()).find((e) => e.spec.key === RESUME_SETTING_KEY);
    if (!entry) return;
    resumeMode = entry.value === "top" ? "top" : "spot";
  } catch {
    // Mantiene l'ultimo valore letto.
  }
}

function ensureSettingSubscription(): void {
  if (settingHooked) return;
  settingHooked = true;
  const life = openLifetime();
  life.add(
    onEvent("setting_changed", ({ key }) => {
      if (settingTouches(key, (k) => k === RESUME_SETTING_KEY)) {
        void rereadResumeSetting();
      }
    }),
  );
}

/**
 * La pagina (da 1) a cui è arrivata una superficie a pagine, come il lettore
 * PDF (`PdfEditorSurface.pages`): la pillola dice «Ripreso a pagina N» come
 * il simulatore (`legato.js`, `rpPill`). `null` per le altre superfici.
 */
function pagedCurrent(surface: object): number | null {
  const pages = (surface as { pages?: { current?: unknown } }).pages;
  if (!pages || typeof pages.current !== "function") return null;
  const page: unknown = pages.current();
  return typeof page === "number" && Number.isFinite(page) ? page : null;
}

export function onResumed(listener: (spot: ResumedSpot) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/// Il punto di ogni riquadro con un documento, o solo di quelli per cui
/// `leaving` dice che il documento sta per andarsene. Leggere il punto forza
/// il layout: chi resta non ne ha bisogno, perché lo scorrimento si registra
/// già da sé (`arriveSpots`) e lo si legge comunque quando se ne va.
export function captureOpenSpots(leaving?: (paneId: string, shown: Tab) => boolean): void {
  for (const r of panes.values()) {
    if (r.shown?.k !== "doc" || !r.surface?.scrollLink) continue;
    if (leaving && !leaving(r.id, r.shown)) continue;
    const pt = r.surface.scrollLink.point();
    if (pt) recordSpot(r.shown.doc, pt);
  }
}

export async function flushSpots(): Promise<void> {
  cancelSaveTimer();
  if (!dirty) return;
  dirty = false;
  // Il vault per nome: mentre se ne apre un altro il corrente dell'host è già quello.
  const vault = state.vaultRoot;
  const mine = generation;
  try {
    if (known) await trackStateWrite(openVaultRoot(), write(vault));
    else await trackStateWrite(openVaultRoot(), readLate(vault).then((read) => (read ? write(vault) : undefined)));
  } catch (error) {
    // Non scritti: il prossimo salvataggio ci riprova, nello stesso vault.
    if (mine === generation) dirty = true;
    throw error;
  }
}

function write(vault: string): Promise<void> {
  const payload = {
    v: 1,
    spots: [...spots.entries()].map(([doc, pt]) => [doc, { offset: pt.offset, top: pt.top }]),
  };
  return api.setViewState(RESUME_SPOTS_KEY, payload, ...vaultArg(vault));
}

/// Riprova la lettura che all'apertura non è riuscita, e unisce ciò che trova ai
/// punti di questa sessione. Falso se non si può ancora scrivere.
async function readLate(vault: string): Promise<boolean> {
  const mine = generation;
  let raw: unknown;
  try {
    raw = await api.viewState(RESUME_SPOTS_KEY, ...vaultArg(vault));
  } catch {
    if (mine === generation) dirty = true;
    return false;
  }
  if (mine !== generation) return false;
  if (known) return true;
  const session = [...spots];
  spots.clear();
  readStored(raw);
  for (const [from, to] of unseen) {
    const point = spots.get(from);
    spots.delete(from);
    if (to === null) continue;
    spots.delete(to);
    if (point) spots.set(to, point);
  }
  for (const [doc, point] of session) {
    spots.delete(doc);
    spots.set(doc, point);
  }
  dropOldest(spots);
  known = true;
  unseen = [];
  return true;
}

export async function loadSpots(): Promise<void> {
  ensureSettingSubscription();
  const mine = ++generation;
  const vault = state.vaultRoot;
  cancelSaveTimer();
  watchLife?.close();
  watchLife = null;
  spots.clear();
  pendingArrival.clear();
  gone.clear();
  dirty = false;
  names.reading();

  await rereadResumeSetting();
  let raw: unknown = null;
  let read = true;
  try {
    raw = await api.viewState(RESUME_SPOTS_KEY, ...vaultArg(vault));
  } catch {
    read = false;
  }
  if (mine !== generation) return;
  known = read;
  unseen = [];
  readStored(raw);
  names.read();
}

function readStored(raw: unknown): void {
  if (!raw || typeof raw !== "object") return;
  const obj = raw as { v?: unknown; spots?: unknown };
  if (obj.v !== 1 || !Array.isArray(obj.spots)) return;
  for (const entry of obj.spots) {
    if (!Array.isArray(entry) || entry.length < 2) continue;
    const [doc, pt] = entry as [unknown, unknown];
    if (typeof doc !== "string" || doc.length === 0 || !isValidPoint(pt)) continue;
    spots.delete(doc);
    spots.set(doc, { offset: pt.offset, top: pt.top });
    dropOldest(spots);
  }
}

export function expectArrival(
  paneId: string,
  doc: string,
  explicitPage: number | null,
): void {
  // Un file si apre sotto questo nome: il punto, da qui, è suo.
  gone.delete(doc);
  if (explicitPage !== null) {
    pendingArrival.delete(paneId);
    return;
  }
  pendingArrival.set(paneId, doc);
}

/// Un salto esplicito porta altrove questo riquadro: la ripresa non arriva più, e
/// chi la stava dicendo smette.
export function dropPendingResume(paneId: string): void {
  pendingArrival.delete(paneId);
  for (const fn of droppedListeners) fn(paneId);
}

export function onResumeDropped(listener: (paneId: string) => void): () => void {
  droppedListeners.add(listener);
  return () => {
    droppedListeners.delete(listener);
  };
}

export function arriveSpots(): void {
  watchLife?.close();
  const life = openLifetime();
  watchLife = life;

  for (const [paneId, r] of panes.entries()) {
    if (r.shown?.k !== "doc" || !r.surface?.scrollLink) continue;
    const doc = r.shown.doc;
    const link = r.surface.scrollLink;
    const surface = r.surface;
    let debounceLife: Lifetime | null = null;
    life.add(() => {
      debounceLife?.close();
      debounceLife = null;
    });

    life.add(
      link.onScroll(() => {
        debounceLife?.close();
        const dl = openLifetime();
        debounceLife = dl;
        const tid = setTimeout(() => {
          if (debounceLife === dl) debounceLife = null;
          dl.close();
          if (r.shown?.k !== "doc" || r.shown.doc !== doc || r.surface !== surface) return;
          const pt = link.point();
          if (pt) recordSpot(doc, pt);
        }, SCROLL_DEBOUNCE_MS);
        dl.add(() => clearTimeout(tid));
      }),
    );

    const expectedDoc = pendingArrival.get(paneId);
    if (expectedDoc !== doc) continue;
    const target = resumeMode === "spot" ? spots.get(doc) : undefined;
    if (!target || (target.offset === 0 && target.top === 0)) {
      pendingArrival.delete(paneId);
      continue;
    }

    let tries = 0;
    let cancelled = false;
    let rafId = 0;
    life.add(() => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
    });
    const attempt = (): void => {
      rafId = 0;
      if (cancelled) return;
      if (pendingArrival.get(paneId) !== doc) return;
      if (r.shown?.k !== "doc" || r.shown.doc !== doc || r.surface !== surface) return;
      if (!link.point() && tries < MAX_ARRIVE_FRAMES) {
        tries += 1;
        rafId = requestAnimationFrame(attempt);
        return;
      }
      pendingArrival.delete(paneId);
      link.follow(target);
      const pdfPage = pagedCurrent(surface);
      for (const fn of listeners) {
        fn({ paneId, doc, point: target, pdfPage });
      }
    };
    rafId = requestAnimationFrame(attempt);
  }
}

/** Solo per i test: azzera lo stato interno del modulo. */
export function _resetResumeForTest(mode: ResumeMode = "spot"): void {
  cancelSaveTimer();
  watchLife?.close();
  watchLife = null;
  spots.clear();
  pendingArrival.clear();
  gone.clear();
  names.read();
  listeners.clear();
  droppedListeners.clear();
  resumeMode = mode;
  dirty = false;
  known = true;
  unseen = [];
  generation += 1;
}

/** Solo per i test: legge il punto memorizzato per `doc`. */
export function _spotForTest(doc: string): SurfaceScrollPoint | undefined {
  return spots.get(doc);
}
