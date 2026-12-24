// Il modo `|` del lanciatore: i workspace salvati (`piano/cornice-finestra`, T17,
// `PLAN-ui/src/workspaces.js`, `ws.css`).
//
// - Prima riga: «Salva la disposizione di adesso» (`workspace-save`).
// - Poi i workspace salvati con conteggio di riquadri/schede, mappa dei riquadri
//   (`layoutRects`) e badge «corrente».
// - Caricamento con «Annulla» (D5): prima di caricare memorizza
//   `persistableLayout(layout)`; dopo mostra un avviso con l'azione «Annulla»
//   (T13) che ripristina la disposizione precedente finché l'utente non cambia
//   di nuovo la disposizione.
import { t } from "../../../i18n/strings";
import { layout, persistableLayout, type Layout } from "../../../state/layout";
import { on } from "../../../state/store";
import {
  applyWorkspace,
  getWorkspace,
  renameWorkspace,
  workspaceLoadSnapshot,
  type WorkspaceEntry,
} from "../../../state/workspaces";
import { notify } from "../../../ui/notify";
import { layoutRects } from "../tab-switcher/pane-map";

let activeWorkspaceId: string | null = null;

export type WorkspaceRow =
  | { readonly kind: "workspace-save"; readonly key: string }
  | {
      readonly kind: "workspace";
      readonly key: string;
      readonly id: string;
      readonly name: string;
      readonly panes: number;
      readonly tabs: number;
      readonly current: boolean;
    };

export interface WorkspaceLoadResult {
  readonly ok: boolean;
  readonly missingDocs: readonly string[];
  readonly undeclaredViews: readonly string[];
}

let undoSnapshot: Layout | null = null;
let undoStop: (() => void) | null = null;

function clearUndo(): void {
  undoSnapshot = null;
  undoStop?.();
  undoStop = null;
}

/// Ripristina la disposizione salvata prima dell'ultimo caricamento workspace,
/// se l'utente non l'ha già cambiata di nuovo.
export async function undoLastWorkspaceLoad(): Promise<boolean> {
  const saved = undoSnapshot;
  if (!saved) return false;
  const { applyShellLayout } = await import("../../../state/shell-layout");
  // Se una scheda resta per il suo testo l'annullo vale ancora.
  if (!await applyShellLayout(saved)) return false;
  clearUndo();
  activeWorkspaceId = null;
  const ui = await import("../../../state/workspaces-ui");
  ui.setCurrentWorkspace(null);
  return true;
}

/// Carica il workspace `id`, memorizza la disposizione corrente (`persistableLayout`)
/// e mostra l'avviso con l'azione «Annulla» (T13). Se il workspace ha file
/// mancanti, apre il resto e lo dice nell'avviso.
export async function loadWorkspaceWithUndo(id: string): Promise<WorkspaceLoadResult> {
  const before = structuredClone(persistableLayout(layout));
  const { primaryView } = await import("../../../ui/views");
  const computed = await applyWorkspace(id, layout, (view) => primaryView(view) !== undefined);
  if (!computed) {
    notify(t("workspaces.missing"), "guasto");
    return { ok: false, missingDocs: [], undeclaredViews: [] };
  }
  const { applyShellLayout } = await import("../../../state/shell-layout");
  if (!await applyShellLayout(computed.layout)) return { ok: false, missingDocs: [], undeclaredViews: [] };
  clearUndo();
  activeWorkspaceId = id;
  const ui = await import("../../../state/workspaces-ui");
  ui.setCurrentWorkspace(id);

  undoSnapshot = before;
  // L'annullo vale finché l'utente non cambia di nuovo la disposizione.
  undoStop = on("layout", () => clearUndo());

  const entry = getWorkspace(id);
  const name = entry?.name ?? id;
  const missing = computed.report.missingDocs;
  const message =
    missing.length > 0
      ? t("finestra.workspaces.loaded_missing", { name, count: String(missing.length) })
      : t("finestra.workspaces.loaded", { name });

  notify(message, "info", {
    label: t("finestra.workspaces.undo"),
    run: () => void undoLastWorkspaceLoad(),
  });

  return {
    ok: true,
    missingDocs: missing,
    undeclaredViews: computed.report.undeclaredViews,
  };
}

/// Rinomina un workspace sul posto.
export async function renameWorkspaceById(id: string, nextName: string): Promise<boolean> {
  const clean = nextName.trim();
  if (!clean) return false;
  return renameWorkspace(id, clean);
}

/// Righe del modo `|` nel lanciatore: «Salva la disposizione di adesso» per prima,
/// poi i workspace salvati filtrati per nome.
export function workspaceRows(query: string): WorkspaceRow[] {
  const rows: WorkspaceRow[] = [{ kind: "workspace-save", key: "ws:save" }];
  const snap = workspaceLoadSnapshot();
  if (snap.kind !== "ok") return rows;
  const q = query.trim().toLowerCase();
  const curId = activeWorkspaceId;
  const list = snap.store.workspaces;
  for (const w of list) {
    if (q && !w.name.toLowerCase().includes(q)) continue;
    rows.push({
      kind: "workspace",
      key: `ws:${w.id}`,
      id: w.id,
      name: w.name,
      panes: w.panes,
      tabs: w.tabs,
      current: w.id === curId,
    });
  }
  return rows;
}

/// Esegue la riga scelta nel modo `|`.
export async function runWorkspaceRow(row: WorkspaceRow): Promise<void> {
  if (row.kind === "workspace-save") {
    const ui = await import("../../../state/workspaces-ui");
    const entry = await ui.saveWorkspaceFlow();
    if (entry) activeWorkspaceId = entry.id;
    return;
  }
  await loadWorkspaceWithUndo(row.id);
}

/// Disegna la scheda `.wsv-card` di anteprima di un workspace (`ws.css` 14–35).
export function renderWorkspaceCard(entry: WorkspaceEntry): HTMLElement {
  const card = document.createElement("div");
  card.className = "wsv-card";
  const map = document.createElement("div");
  map.className = "wsv-map";
  const rects = layoutRects(entry.layout.tree);
  for (const r of rects) {
    const pane = entry.layout.panes[r.paneId];
    const pEl = document.createElement("div");
    pEl.className = "wsv-p";
    pEl.style.left = `${(r.x * 100).toFixed(2)}%`;
    pEl.style.top = `${(r.y * 100).toFixed(2)}%`;
    pEl.style.width = `${(r.w * 100).toFixed(2)}%`;
    pEl.style.height = `${(r.h * 100).toFixed(2)}%`;
    if (r.paneId === entry.layout.focus) pEl.dataset.on = "";

    const head = document.createElement("div");
    head.className = "wsv-h";
    const name = document.createElement("span");
    name.className = "wsv-n";
    const active = pane && pane.active >= 0 ? pane.tabs[pane.active] : pane?.tabs[0];
    if (active?.k === "doc") {
      const leaf = active.doc.split("/").pop() ?? active.doc;
      name.textContent = leaf.endsWith(".md") ? leaf.slice(0, -3) : leaf;
    } else if (active?.k === "view") {
      name.textContent = active.view;
    } else {
      name.className = "wsv-n wsv-0";
      name.textContent = "—";
    }
    head.append(name);
    if (pane && pane.tabs.length > 1) {
      const more = document.createElement("span");
      more.className = "wsv-more";
      more.textContent = `+${pane.tabs.length - 1}`;
      head.append(more);
    }
    pEl.append(head);

    const l1 = document.createElement("i");
    l1.className = "wsv-l";
    const l2 = document.createElement("i");
    l2.className = "wsv-l s";
    pEl.append(l1, l2);
    map.append(pEl);
  }
  card.append(map);
  return card;
}

/// Resetta lo stato interno dell'annullo (per i test).
export function resetWorkspaceUndo(): void {
  clearUndo();
}
