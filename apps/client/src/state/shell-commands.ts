// Azioni dei segnalibri e dei workspace come comandi di shell (P06/F20,F22):
// esclusivamente gli id approvati in `crates/fub-host/src/shell.rs`
// (generato `shell-keys.generated.ts`, default `None`, personalizzabili).
// Nessun id inventato: `ShellCommand` non compila senza riga nel registro
// Rust, che è il presidio contro alias superflui (il workflow riusa i
// comandi kernel). Ogni azione passa da tastiera+palette+menu con lo stesso
// `run`, per la regola del §18.2.
import { confirm } from "../platform/confirm";
import { promptText } from "../ui/dialogs";
import { activeDoc, layout } from "./layout";
import { applyWorkspace, deleteWorkspace, getWorkspace, renameWorkspace, updateWorkspace } from "./workspaces";
import { emit, state, vaultVisit } from "./store";
import { setCurrentWorkspace } from "./workspace-current";
import { registerShellCommand, settingRowsReachable, showComponent, showSetting } from "../ui/commands";
import { applyShellLayout } from "./shell-layout";
import { addBookmark, bookmarkTitle, type BookmarkTarget } from "./bookmarks";
import { openDocument } from "./document-controller";
import { searchFor } from "./search-port";
import { openViewIn } from "./layout";
import { leaving } from "./leave-pane";
import { notify } from "../ui/notify";
import { t } from "../i18n/strings";
import { resolvedReference } from "../host/query";
import { reveal } from "./document-controller";
import { captureShellGeometry, restoreShellGeometry } from "./shell-geometry";
import { applySurroundings } from "./workspace-surroundings";
import { errorText } from "../host/errors";

/// Apre un segnalibro eterogeneo con gli stessi verbi dell’app: doc via
/// `openDocument` (+ anchor via reveal quando il link lo nomina), cartella
/// via explorer (expanded+focus), ricerca via `searchFor`, view via
/// `openViewIn`, web via browser esterno (mai iframe nella shell fidata),
/// multi-tab via aperture in fila. Fallback non distruttivo: doc mancante
/// o view non dichiarata = avviso nominato, mai cancellazione.
export async function openBookmarkTarget(target: BookmarkTarget): Promise<void> {
  if (target.k === "doc") {
    try {
      const opened = await openDocument(target.doc);
      if (opened && (target.heading || target.block)) {
        const resolved = await resolvedReference(
          { kind: "wiki", value: { page: target.doc, heading: target.heading ?? null, block: target.block ?? null } },
          target.doc,
        );
        if (resolved?.at && resolved.doc === target.doc) await reveal(target.doc, { span: resolved.at.span });
      }
    } catch (e) {
      notify(t("preview.open_failed", { page: target.doc, reason: errorText(e) }), "guasto");
    }
    return;
  }
  if (target.k === "folder") {
    emit("reveal-folder", target.path);
    return;
  }
  if (target.k === "search") {
    searchFor(target.query);
    return;
  }
  if (target.k === "view") {
    const { view, params } = target;
    const pane = layout.focus;
    void leaving((l) => openViewIn(pane, view, l, params), undefined, { command: true });
    return;
  }
  if (target.k === "web") {
    // Mai iframe nella shell fidata: si apre nel browser esterno via
    // ancora con rel/opener chiuso; se il bridge manca, si mostra l’URL.
    // Chi legge i segnalibri ammette già solo http(s); qui la stessa regola
    // tiene fuori anche un bersaglio arrivato da un'altra strada.
    if (!/^https?:\/\//i.test(target.url)) return;
    const anchor = document.createElement("a");
    anchor.href = target.url;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    anchor.click();
    return;
  }
  if (target.k === "workspace") {
    await applyWorkspaceById(target.workspace);
    return;
  }
  for (const tab of target.tabs) {
    if (tab.k === "doc") {
      try {
        // Una scheda che tiene del testo è rimasta davanti, e l'ha detto: le
        // altre non si aprono, perché ognuna chiederebbe di nuovo.
        if (!await openDocument(tab.doc)) return;
      } catch {
        notify(t("preview.open_failed", { page: tab.doc, reason: target.label ?? "" }), "guasto");
      }
    } else if (tab.k === "view") {
      const pane = layout.focus;
      const opened = leaving((l) => { openViewIn(pane, tab.view, l, tab.params); return true; }, undefined, { queue: true, command: true });
      if (await opened === null) return;
    }
  }
}

function currentExpanded(): string[] {
  return [...state.expanded];
}

/// Registra i comandi approvati. Id, titoli e descrizioni seguono il
/// manifest mandato a Main/FrontendIntegration; gli accordi restano quelli
/// del generato (tutti `None`, personalizzabili, zero collisioni nuove).
export function mountShellOwnerCommands(): void {
  // Il correttore dalla palette: chi cerca «correttore» trova il
  // suo interruttore, con lo stato del dizionario, e la lingua del testo.
  registerShellCommand({
    id: "shell.proof.component",
    title: "commands.proof.component",
    description: "commands.proof.component.desc",
    layer: "global",
    available: settingRowsReachable,
    run: () => void showComponent("fub.proof"),
  });
  registerShellCommand({
    id: "shell.proof.language",
    title: "commands.proof.language",
    description: "commands.proof.language.desc",
    layer: "global",
    available: settingRowsReachable,
    run: () => void showSetting("proof.language"),
  });
  registerShellCommand({
    id: "shell.tab.pin",
    title: "commands.tab.pin",
    description: "commands.tab.pin.desc",
    layer: "document",
    run: () => {
      void import("./document-controller").then(({ pinCurrentTab }) => pinCurrentTab(true));
    },
  });
  registerShellCommand({
    id: "shell.tab.unpin",
    title: "commands.tab.unpin",
    description: "commands.tab.unpin.desc",
    layer: "document",
    run: () => {
      void import("./document-controller").then(({ pinCurrentTab }) => pinCurrentTab(false));
    },
  });
  registerShellCommand({
    id: "shell.tab.move.left",
    title: "commands.tab.move.left",
    description: "commands.tab.move.left.desc",
    layer: "document",
    run: () => {
      void import("./document-controller").then(({ moveCurrentTab }) => moveCurrentTab(-1));
    },
  });
  registerShellCommand({
    id: "shell.tab.move.right",
    title: "commands.tab.move.right",
    description: "commands.tab.move.right.desc",
    layer: "document",
    run: () => {
      void import("./document-controller").then(({ moveCurrentTab }) => moveCurrentTab(1));
    },
  });
  registerShellCommand({
    id: "shell.tab.move.pane.previous",
    title: "commands.tab.move.pane.previous",
    description: "commands.tab.move.pane.previous.desc",
    layer: "document",
    run: () => {
      void import("./document-controller").then(({ moveCurrentTabToPane }) => moveCurrentTabToPane(-1));
    },
  });
  registerShellCommand({
    id: "shell.tab.move.pane.next",
    title: "commands.tab.move.pane.next",
    description: "commands.tab.move.pane.next.desc",
    layer: "document",
    run: () => {
      void import("./document-controller").then(({ moveCurrentTabToPane }) => moveCurrentTabToPane(1));
    },
  });
  registerShellCommand({
    id: "shell.tab.close.others",
    title: "commands.tab.close.others",
    description: "commands.tab.close.others.desc",
    layer: "document",
    run: () => {
      void import("./document-controller").then(({ closeOtherTabs }) => closeOtherTabs());
    },
  });
  registerShellCommand({
    id: "shell.tab.close.unpinned",
    title: "commands.tab.close.unpinned",
    description: "commands.tab.close.unpinned.desc",
    layer: "document",
    run: () => {
      void import("./document-controller").then(({ closeUnpinnedTabs }) => closeUnpinnedTabs());
    },
  });
  registerShellCommand({
    id: "shell.pane.back",
    title: "commands.pane.back",
    description: "commands.pane.back.desc",
    layer: "pane",
    run: () => {
      void import("./document-controller").then(({ paneBack }) => paneBack());
    },
  });
  registerShellCommand({
    id: "shell.pane.forward",
    title: "commands.pane.forward",
    description: "commands.pane.forward.desc",
    layer: "pane",
    run: () => {
      void import("./document-controller").then(({ paneForward }) => paneForward());
    },
  });
  registerShellCommand({
    id: "shell.pane.link",
    title: "commands.pane.link",
    description: "commands.pane.link.desc",
    layer: "pane",
    run: () => {
      void import("./document-controller").then(({ linkCurrentPane }) => linkCurrentPane(true));
    },
  });
  registerShellCommand({
    id: "shell.pane.unlink",
    title: "commands.pane.unlink",
    description: "commands.pane.unlink.desc",
    layer: "pane",
    run: () => {
      void import("./document-controller").then(({ linkCurrentPane }) => linkCurrentPane(false));
    },
  });
  registerShellCommand({
    id: "shell.pane.reading.beside",
    title: "commands.pane.reading_beside",
    description: "commands.pane.reading_beside.desc",
    layer: "pane",
    run: () => {
      void import("./document-controller").then(({ showReadingBeside }) => showReadingBeside());
    },
  });
  registerShellCommand({
    id: "shell.bookmarks.toggle",
    title: "commands.bookmarks.toggle",
    description: "commands.bookmarks.toggle.desc",
    layer: "global",
    run: () => {
      void import("./bookmarks-ui").then(({ toggleBookmarksPanel }) => toggleBookmarksPanel());
    },
  });
  registerShellCommand({
    id: "shell.bookmarks.save",
    title: "commands.bookmarks.save",
    description: "commands.bookmarks.save.desc",
    layer: "document",
    run: async () => {
      const doc = activeDoc();
      if (!doc) {
        notify(t("docsearch.no_doc"), "guasto");
        return;
      }
      if (await addBookmark(bookmarkTitle(doc), { k: "doc", doc })) notify(t("bookmarks.saved"), "info");
      else notify(t("bookmarks.save_failed"), "guasto");
    },
  });
  registerShellCommand({
    id: "shell.bookmarks.open",
    title: "commands.bookmarks.open",
    description: "commands.bookmarks.open.desc",
    layer: "global",
    run: () => {
      void import("./bookmarks-ui").then(({ openBookmarksPanel }) => openBookmarksPanel());
    },
  });
  registerShellCommand({
    id: "shell.bookmarks.group",
    title: "commands.bookmarks.group",
    description: "commands.bookmarks.group.desc",
    layer: "global",
    run: () => {
      void import("./bookmarks-ui").then(({ newBookmarkGroup }) => newBookmarkGroup());
    },
  });
  registerShellCommand({
    id: "shell.workspace.toggle",
    title: "commands.workspace.toggle",
    description: "commands.workspace.toggle.desc",
    layer: "global",
    run: () => {
      void import("./workspaces-ui").then(({ toggleWorkspacesPanel }) => toggleWorkspacesPanel());
    },
  });
  registerShellCommand({
    id: "shell.workspace.save",
    title: "commands.workspace.save",
    description: "commands.workspace.save.desc",
    layer: "global",
    run: () => {
      void import("./workspaces-ui").then(({ saveWorkspaceFlow }) => saveWorkspaceFlow());
    },
  });
  registerShellCommand({
    id: "shell.workspace.load",
    title: "commands.workspace.load",
    description: "commands.workspace.load.desc",
    layer: "global",
    run: () => {
      void import("./workspaces-ui").then(({ loadWorkspaceFlow }) => loadWorkspaceFlow());
    },
  });
  registerShellCommand({
    id: "shell.workspace.update",
    title: "commands.workspace.update",
    description: "commands.workspace.update.desc",
    layer: "global",
    run: async () => {
      const { currentWorkspaceId, loadWorkspaceFlow } = await import("./workspaces-ui");
      const id = currentWorkspaceId();
      if (!id) {
        loadWorkspaceFlow();
        return;
      }
      const updated = await updateWorkspace(id, layout, currentExpanded(), state.activeSpace, captureShellGeometry());
      notify(t(updated ? "workspaces.updated" : "workspaces.update_failed"), updated ? "info" : "guasto");
    },
  });
  registerShellCommand({
    id: "shell.workspace.rename",
    title: "commands.workspace.rename",
    description: "commands.workspace.rename.desc",
    layer: "global",
    run: async () => {
      const ui = await import("./workspaces-ui");
      const id = ui.currentWorkspaceId() ?? ui.lastLoadedWorkspaceId();
      const entry = id ? getWorkspace(id) : null;
      if (!entry) {
        ui.loadWorkspaceFlow();
        return;
      }
      const name = await promptText({ title: t("workspaces.rename"), label: t("workspaces.rename_title"), value: entry.name });
      if (name === null) return;
      if (!await renameWorkspace(entry.id, name)) notify(t("workspaces.rename_failed"), "guasto");
      else ui.refreshWorkspacesPanel();
    },
  });
  registerShellCommand({
    id: "shell.workspace.delete",
    title: "commands.workspace.delete",
    description: "commands.workspace.delete.desc",
    layer: "global",
    run: async () => {
      const ui = await import("./workspaces-ui");
      const id = ui.currentWorkspaceId() ?? ui.lastLoadedWorkspaceId();
      if (!id) {
        ui.loadWorkspaceFlow();
        return;
      }
      const entry = getWorkspace(id);
      const ok = await confirm(t("workspaces.delete_confirm", { name: entry?.name ?? id }), {
        title: t("workspaces.delete"),
        okLabel: t("workspaces.delete"),
        danger: true,
      });
      if (!ok) return;
      if (!await deleteWorkspace(id)) notify(t("workspaces.delete_failed"), "guasto");
      else {
        ui.clearCurrentWorkspace();
        ui.refreshWorkspacesPanel();
      }
    },
  });
  registerShellCommand({
    id: "shell.preview.show",
    title: "commands.preview.show",
    description: "commands.preview.show.desc",
    layer: "document",
    run: () => {
      void import("./preview").then(({ showPreviewForCurrent }) => showPreviewForCurrent(false));
    },
  });
  registerShellCommand({
    id: "shell.preview.hide",
    title: "commands.preview.hide",
    description: "commands.preview.hide.desc",
    layer: "document",
    run: () => {
      void import("./preview").then(({ hidePreview }) => hidePreview());
    },
  });
}

/// Applica un workspace salvato al live con teardown corretto: chiude le
/// sessioni non più guardate (flush+draft via `release`), smonta le view
/// uscite, poi disegna. Il dirty non si perde: `release` fa flush prima di
/// chiudere, e il layout corrente resta intatto se l’apply fallisce. Se intanto
/// si apre un altro vault, il workspace non è suo e non ne tocca niente.
export async function applyWorkspaceById(id: string): Promise<void> {
  const visit = vaultVisit();
  const { primaryView } = await import("../ui/views");
  const computed = await applyWorkspace(id, layout, (view) => primaryView(view) !== undefined);
  if (vaultVisit() !== visit) return;
  if (!computed) {
    notify(t("workspaces.missing"), "guasto");
    return;
  }
  if (!await applyShellLayout(computed.layout) || vaultVisit() !== visit) return;
  const entry = getWorkspace(id);
  if (entry) {
    applySurroundings({
      expanded: entry.expanded,
      activeSpace: entry.activeSpace,
      ...(computed.geometry ? { geometry: computed.geometry } : {}),
    });
  } else if (computed.geometry) {
    restoreShellGeometry(computed.geometry);
  }
  setCurrentWorkspace(id);
  if (computed.report.missingDocs.length > 0 || computed.report.undeclaredViews.length > 0) {
    notify(
      t("workspaces.applied_partial", {
        missing: computed.report.missingDocs.join(", ") || "—",
        views: computed.report.undeclaredViews.join(", ") || "—",
      }),
      "guasto",
    );
  } else {
    notify(t("workspaces.applied"), "info");
  }
}
