// Pannello workspace nominati (F22): elenco, salva/carica/aggiorna/
// rinomina/elimina con fallback esplicito. Si popola da
// `state/workspaces.ts` (versionato, futuro/corrrotto mai riscritti).
// Il ripristino applica il layout reale con teardown corretto
// (`applyShellLayout`: release unwatched con flush, mai perdita dirty) e
// mostra il report (doc mancanti, view non dichiarate, history potata).
// Chiude in sé: `currentWorkspaceId` è l’ultimo applicato in questa
// sessione, non una verità persistita.
import { confirm } from "../platform/confirm";
import { promptText } from "../ui/dialogs";
import { layout } from "./layout";
import { state } from "./store";
import {
  applyWorkspace,
  workspaceLoadSnapshot,
  deleteWorkspace,
  loadWorkspaces,
  renameInWorkspaces,
  renameWorkspace,
  saveWorkspace,
  type WorkspaceEntry,
} from "./workspaces";
import { applyWorkspaceById } from "./shell-commands";
import { notify } from "../ui/notify";
import { t } from "../i18n/strings";
import { showContextMenu } from "../ui/menu";
import { on } from "./store";
import { onEvent } from "./kernel";
import { openLifetime, type Lifetime, type Teardown } from "../ui/lifetime";
import { refreshOn, registerPanel, unregisterPanel, type Panel } from "../ui/panel-host";
import { primaryView } from "../ui/views";
import { captureShellGeometry } from "./shell-geometry";
import { showInSidePanel, toggleInSidePanel } from "../ui/side-panels";

let currentId: string | null = null;
let lastLoadedId: string | null = null;

/// L'id del pannello nel registro (`ui/panel-host.ts`).
const PANEL_ID = "shell:workspaces";

export function currentWorkspaceId(): string | null {
  return currentId;
}

export function lastLoadedWorkspaceId(): string | null {
  return lastLoadedId;
}

export function setCurrentWorkspace(id: string | null): void {
  currentId = id;
  if (id) lastLoadedId = id;
}

export function clearCurrentWorkspace(): void {
  currentId = null;
}

function panel(): HTMLElement | null {
  return document.getElementById("workspaces-panel");
}

function ensurePanel(): HTMLElement {
  let el = panel();
  if (el) return el;
  const sidebar = document.getElementById("sidebar");
  el = document.createElement("section");
  el.id = "workspaces-panel";
  el.className = "workspaces-panel";
  el.setAttribute("aria-label", t("workspaces.title"));
  el.hidden = true;
  sidebar?.appendChild(el);
  return el;
}

export async function refreshWorkspacesPanel(): Promise<void> {
  const el = ensurePanel();
  if (el.hidden) return;
  // Non letto: guardarlo è il momento di riprovare.
  if (workspaceLoadSnapshot().kind === "failed") await loadWorkspaces();
  const status = workspaceLoadSnapshot();
  el.replaceChildren();
  const head = document.createElement("div");
  head.className = "panel-title";
  const title = document.createElement("span");
  title.textContent = t("workspaces.title");
  head.appendChild(title);
  const save = document.createElement("button");
  save.type = "button";
  save.textContent = t("workspaces.save");
  save.addEventListener("click", () => void saveWorkspaceFlow().then(() => refreshWorkspacesPanel()));
  head.appendChild(save);
  el.appendChild(head);
  if (status.kind === "future") {
    const warn = document.createElement("p");
    warn.className = "palette-desc";
    warn.textContent = t("workspaces.future", { version: status.version });
    el.appendChild(warn);
    return;
  }
  if (status.kind === "corrupt" || status.kind === "failed") {
    const warn = document.createElement("p");
    warn.className = "palette-desc";
    warn.textContent = t(status.kind === "corrupt" ? "workspaces.corrupt" : "workspaces.unread");
    el.appendChild(warn);
    return;
  }
  if (status.kind === "empty" || status.store.workspaces.length === 0) {
    const empty = document.createElement("p");
    empty.className = "palette-desc";
    empty.textContent = t("workspaces.empty");
    el.appendChild(empty);
    return;
  }
  const list = document.createElement("ul");
  list.className = "plain-list";
  for (const w of status.store.workspaces) {
    const li = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "search-result";
    const name = document.createElement("span");
    name.className = "palette-title";
    name.textContent = w.name;
    if (currentId === w.id) button.setAttribute("aria-current", "true");
    const meta = document.createElement("span");
    meta.className = "palette-desc";
    meta.textContent = t("workspaces.summary", { panes: w.panes, tabs: w.tabs });
    button.append(name, meta);
    button.addEventListener("click", () => void applyWorkspaceById(w.id));
    button.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      showContextMenu(e, [
        { label: t("workspaces.load"), run: () => void applyWorkspaceById(w.id) },
        { label: t("workspaces.update"), run: () => void updateWorkspaceFlow(w.id) },
        { separator: true, label: t("workspaces.rename"), run: async () => {
          const next = await promptText({ title: t("workspaces.rename"), label: t("workspaces.rename_title"), value: w.name });
          if (next === null) return;
          if (renameWorkspace(w.id, next)) void refreshWorkspacesPanel();
          else notify(t("workspaces.rename_failed"), "guasto");
        } },
        { separator: true, label: t("workspaces.delete"), danger: true, run: async () => {
          const ok = await confirm(t("workspaces.delete_confirm", { name: w.name }), {
            title: t("workspaces.delete"),
            okLabel: t("workspaces.delete"),
            danger: true,
          });
          if (!ok) return;
          if (deleteWorkspace(w.id)) {
            if (currentId === w.id) currentId = null;
            void refreshWorkspacesPanel();
          } else notify(t("workspaces.delete_failed"), "guasto");
        } },
      ]);
    });
    li.appendChild(button);
    list.appendChild(li);
  }
  el.appendChild(list);
}

export async function saveWorkspaceFlow(): Promise<WorkspaceEntry | null> {
  const name = await promptText({ title: t("commands.workspace.save"), label: t("workspaces.save_title") });
  if (name === null) return null;
  if (workspaceLoadSnapshot().kind === "failed") await loadWorkspaces();
  const entry = saveWorkspace(name, layout, [...state.expanded], state.activeSpace, captureShellGeometry());
  if (!entry) {
    notify(t(workspaceLoadSnapshot().kind === "failed" ? "workspaces.unread" : "workspaces.save_failed"), "guasto");
    return null;
  }
  setCurrentWorkspace(entry.id);
  notify(t("workspaces.saved"), "info");
  return entry;
}

export function loadWorkspaceFlow(): void {
  showInSidePanel("sidebar", ensurePanel());
  void refreshWorkspacesPanel();
}

async function updateWorkspaceFlow(id: string): Promise<void> {
  const { updateWorkspace } = await import("./workspaces");
  const entry = updateWorkspace(id, layout, [...state.expanded], state.activeSpace, captureShellGeometry());
  if (!entry) notify(t("workspaces.update_failed"), "guasto");
  else {
    setCurrentWorkspace(id);
    notify(t("workspaces.updated"), "info");
    void refreshWorkspacesPanel();
  }
}

export async function previewWorkspaceReport(id: string): Promise<string> {
  const computed = await applyWorkspace(id, layout, (view) => primaryView(view) !== undefined);
  if (!computed) return t("workspaces.missing");
  const parts: string[] = [];
  parts.push(`${computed.report.panes} riquadri · ${computed.report.tabs} tab`);
  if (computed.report.missingDocs.length > 0) {
    parts.push(t("workspaces.report_missing", { docs: computed.report.missingDocs.join(", ") }));
  }
  if (computed.report.undeclaredViews.length > 0) {
    parts.push(t("workspaces.report_views", { views: computed.report.undeclaredViews.join(", ") }));
  }
  return parts.join(" · ");
}

/// Mostra o nasconde il pannello (`shell.workspace.toggle`). Si vede quando il
/// suo elemento non è nascosto e la barra laterale che lo contiene si vede:
/// nessun flag accanto al DOM che possa divergere. Sta nella barra, quindi
/// mostrarlo apre anche lei, che a finestra stretta e sul telefono è un
/// cassetto chiuso.
export function toggleWorkspacesPanel(): void {
  if (toggleInSidePanel("sidebar", ensurePanel())) void refreshWorkspacesPanel();
}

/// Ascolta gli eventi di ciclo di vita dei workspace (rinomine di note e cambio
/// vault) anche senza il pannello laterale (T17).
export function mountWorkspacesEvents(parent: Lifetime): Teardown {
  const life = openLifetime();
  const dispose = () => {
    if (life.closed) return;
    life.close();
    currentId = null;
    lastLoadedId = null;
  };
  parent.add(dispose);
  life.add(onEvent("document_renamed", (e) => {
    renameInWorkspaces(e.from, e.to);
  }));
  life.add(on("vault", () => {
    currentId = null;
    void loadWorkspaces();
  }));
  void loadWorkspaces();
  return dispose;
}

/// Monta il pannello dei workspace **nel registro dei pannelli**. I workspace
/// vivono nella macchina e non nel vault, e il pannello ne mostra nomi e
/// conteggi: nessun evento del kernel lo fa invecchiare, la maschera è vuota, e
/// l'host lo ridisegna soltanto quando riconcilia tutto (una coda troncata) e
/// soltanto se si vede. Il vault che cambia resta un segnale della shell,
/// perché azzera il workspace corrente. Una rinomina invece cambia i dati
/// salvati, non il disegno: gli id migrano in `renameInWorkspaces`.
export function mountWorkspacesPanel(parent: Lifetime): Teardown {
  const life = openLifetime();
  const registration: Panel = {
    id: PANEL_ID,
    title: "Workspace",
    placement: "left_sidebar",
    refresh: refreshOn(),
    visible: () => panel()?.hidden === false,
    render: () => refreshWorkspacesPanel(),
  };
  registerPanel(registration);
  const dispose = () => {
    if (life.closed) return;
    life.close();
    unregisterPanel(PANEL_ID);
    panel()?.remove();
    currentId = null;
    lastLoadedId = null;
  };
  parent.add(dispose);
  life.add(onEvent("document_renamed", (e) => {
    renameInWorkspaces(e.from, e.to);
  }));
  life.add(on("vault", () => {
    currentId = null;
    void loadWorkspaces().then(() => { if (!life.closed) void refreshWorkspacesPanel(); });
  }));
  void loadWorkspaces().then(() => { if (!life.closed) void refreshWorkspacesPanel(); });
  return dispose;
}
