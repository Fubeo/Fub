// Avanzamento di lettura nei PDF lunghi (`piano/cornice-margine`, T18):
// dai 12 pagine in su ricorda la pagina più lontana raggiunta per ogni file
// nello stato di vista `resume.read` (LRU 400 voci) e disegna `.rp-bar` sotto
// il nome del file in `.ph-doc`.
import { api } from "../host/ipc";
import { settings } from "../host/query";
import { t } from "../i18n/strings";
import { onEvent } from "../state/kernel";
import { settingTouches } from "../state/setting-change";
import { on } from "../state/store";
import { openLifetime, type Lifetime } from "./lifetime";
import { setTooltip } from "./tooltip";

export const RP_LONG = 12;
export const RESUME_READ_KEY = "resume.read";
const MAX_ENTRIES = 400;
const SAVE_DEBOUNCE_MS = 2000;
const SETTING_KEY = "files.read-progress";

const maxPageByDoc = new Map<string, number>();
const pageCountByDoc = new Map<string, number>();

let enabled = true;
let dirty = false;
let generation = 0;
let saveLife: Lifetime | null = null;
let refreshHeads: (() => void) | null = null;

function scheduleSave(): void {
  if (saveLife) return;
  const life = openLifetime();
  saveLife = life;
  const id = setTimeout(() => {
    if (saveLife === life) saveLife = null;
    life.close();
    void flushReadProgress().catch(() => {});
  }, SAVE_DEBOUNCE_MS);
  life.add(() => clearTimeout(id));
}

export async function flushReadProgress(): Promise<void> {
  saveLife?.close();
  saveLife = null;
  if (!dirty) return;
  dirty = false;
  await api.setViewState(RESUME_READ_KEY, {
    v: 1,
    max: [...maxPageByDoc.entries()],
  });
}

export async function loadReadProgress(): Promise<void> {
  const token = ++generation;
  saveLife?.close();
  saveLife = null;
  dirty = false;
  maxPageByDoc.clear();
  try {
    const raw = await api.viewState(RESUME_READ_KEY);
    if (token !== generation) return;
    if (raw && typeof raw === "object") {
      const parsed = raw as { v?: unknown; max?: unknown };
      if (parsed.v === 1 && Array.isArray(parsed.max)) {
        for (const entry of parsed.max) {
          if (
            Array.isArray(entry) &&
            typeof entry[0] === "string" &&
            typeof entry[1] === "number" &&
            Number.isFinite(entry[1]) &&
            entry[1] > 0
          ) {
            maxPageByDoc.set(entry[0], Math.floor(entry[1]));
          }
        }
      }
    }
  } catch {
    // Ignora errori di lettura stato di vista.
  }
  refreshHeads?.();
}

async function rereadSetting(): Promise<void> {
  try {
    const entry = (await settings()).find((e) => e.spec.key === SETTING_KEY);
    if (!entry) return;
    const next = entry.value !== false;
    if (next !== enabled) {
      enabled = next;
      refreshHeads?.();
    }
  } catch {
    // Mantiene l'ultimo valore letto.
  }
}

/// Aggiorna la pagina più lontana raggiunta per un documento (solo in avanti).
export function recordReadPage(doc: string, farPage: number, pageCount: number): void {
  if (!Number.isFinite(farPage) || !Number.isFinite(pageCount) || pageCount <= 0) return;
  pageCountByDoc.set(doc, Math.floor(pageCount));
  const far = Math.floor(farPage);
  if (far <= 0) return;
  const prev = maxPageByDoc.get(doc) ?? 0;
  if (far > prev) {
    maxPageByDoc.delete(doc);
    maxPageByDoc.set(doc, far);
    while (maxPageByDoc.size > MAX_ENTRIES) {
      const oldest = maxPageByDoc.keys().next().value;
      if (oldest === undefined) break;
      maxPageByDoc.delete(oldest);
    }
    dirty = true;
    scheduleSave();
  }
  refreshHeads?.();
}

/// Percentuale letta di un PDF lungo (`0` se sotto 12 pagine, mai letto o spento).
export function readProgressPercent(doc: string, pageCount: number): number {
  if (!enabled || pageCount < RP_LONG) return 0;
  const far = maxPageByDoc.get(doc) ?? 0;
  if (far <= 0) return 0;
  return Math.max(1, Math.round(Math.min(1, far / pageCount) * 100));
}

/// Percentuale letta usando il conteggio pagine noto per `doc` (per il commutatore `.sw-read`).
export function readProgressForDoc(doc: string): number {
  return readProgressPercent(doc, pageCountByDoc.get(doc) ?? 0);
}

/// Applica o rimuove `.rp-bar` dentro `.ph-doc` per un documento.
export function updateReadProgressHead(phDoc: HTMLElement, doc: string, title: string): void {
  const count = pageCountByDoc.get(doc) ?? 0;
  const pct = readProgressPercent(doc, count);
  let bar = phDoc.querySelector<HTMLElement>(":scope > .rp-bar");
  if (pct <= 0) {
    if (bar) bar.remove();
    if (phDoc.dataset.rpOrigLabel !== undefined) {
      if (phDoc.dataset.rpOrigLabel === "") phDoc.removeAttribute("aria-label");
      else phDoc.setAttribute("aria-label", phDoc.dataset.rpOrigLabel);
      delete phDoc.dataset.rpOrigLabel;
    }
    return;
  }
  if (phDoc.dataset.rpOrigLabel === undefined) {
    phDoc.dataset.rpOrigLabel = phDoc.getAttribute("aria-label") ?? "";
  }
  if (!bar) {
    bar = document.createElement("i");
    bar.className = "rp-bar";
    bar.setAttribute("aria-hidden", "true");
    phDoc.append(bar);
  }
  bar.style.setProperty("--rp", `${pct}%`);
  phDoc.setAttribute("aria-label", t("legato.read.label", { title, pct }));
  setTooltip(phDoc, t("legato.read.tip", { pct }));
}

export function mountReadProgress(lifetime: Lifetime, root: ParentNode = document): void {
  const syncAll = (): void => {
    for (const phDoc of root.querySelectorAll<HTMLElement>(".ph-doc[data-doc]")) {
      const doc = phDoc.dataset.doc;
      if (!doc) continue;
      const title = phDoc.dataset.title ?? doc;
      updateReadProgressHead(phDoc, doc, title);
    }
  };
  refreshHeads = syncAll;

  lifetime.add(on("vault", () => void loadReadProgress()));
  lifetime.add(on("layout", syncAll));
  lifetime.add(
    onEvent("setting_changed", ({ key }) => {
      if (settingTouches(key, (k) => k === SETTING_KEY)) {
        void rereadSetting();
      }
    }),
  );
  lifetime.add(() => {
    if (refreshHeads === syncAll) refreshHeads = null;
  });
  void rereadSetting();
  void loadReadProgress();
}

export function _setReadProgressEnabledForTest(value: boolean): void {
  enabled = value;
  refreshHeads?.();
}

export function _resetReadProgressForTest(): void {
  saveLife?.close();
  saveLife = null;
  dirty = false;
  generation++;
  enabled = true;
  maxPageByDoc.clear();
  pageCountByDoc.clear();
  refreshHeads = null;
}
