import { confirm } from "../platform/confirm";
import { pickFromList, promptText } from "../ui/dialogs";
import { activeTab, documents, layout, pane } from "./layout";
import {
  addBookmark,
  bookmarkLoadSnapshot,
  addGroup,
  bookmarkDropped,
  bookmarkMatches,
  listBookmarks,
  listGroups,
  loadBookmarks,
  removeBookmark,
  removeGroup,
  renameBookmark,
  renameGroup,
  renameInBookmarks,
  saveTabsAsBookmark,
  setBookmarkGroup,
  stepBookmark,
  stepGroup,
  stillInVault,
  type Bookmark,
  type BookmarkTarget,
} from "./bookmarks";
import { on, openVaultRoot } from "./store";
import { onEvent } from "./kernel";
import { openLifetime, type Lifetime, type Teardown } from "../ui/lifetime";
import { refreshOn, registerPanel, unregisterPanel, type Panel } from "../ui/panel-host";
import { showContextMenu } from "../ui/menu";
import { notify } from "../ui/notify";
import { t } from "../i18n/strings";
import { setTooltip } from "../ui/tooltip";
import { showInSidePanel, toggleInSidePanel } from "../ui/side-panels";
import { draggedEntries, ENTRIES_DRAG_TYPE } from "../ui/drag-types";
import { openBookmarkTarget } from "./shell-commands";
import { state } from "./store";
import { currentWorkspaceId } from "./workspaces-ui";

let lifetime: Lifetime | null = null;
/// Il testo del filtro: resta fra un ridisegno e l'altro del pannello.
let filterText = "";

/// L'id del pannello nel registro (`ui/panel-host.ts`): `shell:` perché è di
/// questa shell.
const PANEL_ID = "shell:bookmarks";

function panel(): HTMLElement | null {
  return document.getElementById("bookmarks-panel");
}

function ensurePanel(): HTMLElement {
  let el = panel();
  if (el) return el;
  const sidebar = document.getElementById("sidebar");
  el = document.createElement("section");
  el.id = "bookmarks-panel";
  el.className = "bookmarks-panel";
  el.setAttribute("aria-label", t("bookmarks.title"));
  el.hidden = true;
  // Una nota o un file dall'albero, lasciati cadere qui, diventano segnalibri.
  el.addEventListener("dragover", (event) => {
    if (!event.dataTransfer?.types.includes(ENTRIES_DRAG_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  });
  el.addEventListener("drop", (event) => {
    const entries = draggedEntries(event.dataTransfer?.getData(ENTRIES_DRAG_TYPE));
    if (entries.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    void dropBookmarks(entries.map((each) => each.id));
  });
  sidebar?.appendChild(el);
  return el;
}

async function dropBookmarks(ids: string[]): Promise<void> {
  const added = await bookmarkDropped(ids);
  if (added < ids.length) notify(t("bookmarks.save_failed"), "guasto");
  else notify(t("bookmarks.saved"), "info");
  void refresh();
}

/// Dopo una modifica: se non è arrivata sul disco lo si dice, e il pannello si
/// ridisegna comunque, perché mostra ciò che il disco ha detto.
function settled(done: boolean): void {
  if (!done) notify(t("bookmarks.change_failed"), "guasto");
  void refresh();
}

/// Uno spostamento di un passo: il primo non sale e l'ultimo non scende, e non è
/// un guasto.
async function stepped(move: Promise<boolean | null>): Promise<void> {
  settled(await move !== null);
}

/// «Riprova» quando l'elenco non si è potuto leggere.
async function reload(): Promise<void> {
  await loadBookmarks();
  void refresh();
}

async function refresh(): Promise<void> {
  const el = ensurePanel();
  if (el.hidden) return;
  const status = bookmarkLoadSnapshot();
  el.replaceChildren();
  const head = document.createElement("div");
  head.className = "panel-title";
  const title = document.createElement("span");
  title.textContent = t("bookmarks.title");
  head.appendChild(title);
  const actions = document.createElement("div");
  const save = document.createElement("button");
  save.type = "button";
  save.textContent = t("bookmarks.save_tabs");
  setTooltip(save, t("bookmarks.save_tabs_hint"));
  save.addEventListener("click", async () => {
    const p = pane(layout.focus);
    if (!p) return;
    const vault = openVaultRoot();
    const tabs = [...p.tabs];
    const name = await promptText({ title: t("bookmarks.save_tabs"), label: t("bookmarks.name_title"), value: t("bookmarks.default_tabs") });
    if (name === null || !stillInVault(vault)) return;
    const created = await saveTabsAsBookmark(name, tabs);
    if (!created) notify(t("bookmarks.save_failed"), "guasto");
    void refresh();
  });
  const add = document.createElement("button");
  add.type = "button";
  add.textContent = t("bookmarks.add");
  add.setAttribute("aria-label", t("bookmarks.add_hint"));
  add.addEventListener("click", (event) => {
    const vault = openVaultRoot();
    const doc = activeTab();
    const options: Array<{ label: string; target: BookmarkTarget }> = [];
    if (doc?.k === "doc") {
      options.push({ label: t("bookmarks.type.file"), target: { k: "doc", doc: doc.doc } });
      options.push({ label: t("bookmarks.type.heading"), target: { k: "doc", doc: doc.doc, heading: "" } });
      options.push({ label: t("bookmarks.type.block"), target: { k: "doc", doc: doc.doc, block: "" } });
    }
    if (doc?.k === "view") options.push({ label: t("bookmarks.type.view"), target: { k: "view", view: doc.view, ...(doc.params == null ? {} : { params: doc.params }) } });
    const query = document.getElementById("search-input");
    if (query instanceof HTMLInputElement && query.value.trim())
      options.push({ label: t("bookmarks.type.search"), target: { k: "search", query: query.value.trim() } });
    if (state.activeSpace) options.push({ label: t("bookmarks.type.folder"), target: { k: "folder", path: state.activeSpace } });
    const workspaceId = currentWorkspaceId();
    if (workspaceId) options.push({ label: t("bookmarks.type.workspace"), target: { k: "workspace", workspace: workspaceId } });
    showContextMenu(event, options.map(({ label, target }) => ({
      label,
      run: async () => {
        if (target.k === "doc" && "heading" in target) {
          const heading = await promptText({ title: t("bookmarks.add"), label: t("bookmarks.type.heading") });
          if (!heading) return;
          target.heading = heading;
        }
        if (target.k === "doc" && "block" in target) {
          const block = await promptText({ title: t("bookmarks.add"), label: t("bookmarks.type.block") });
          if (!block) return;
          target.block = block;
        }
        const title = await promptText({ title: t("bookmarks.add"), label: t("bookmarks.name_title"), value: label });
        if (title === null || !stillInVault(vault)) return;
        if (!await addBookmark(title, target)) notify(t("bookmarks.save_failed"), "guasto");
        void refresh();
      },
    })));
  });
  const group = document.createElement("button");
  group.type = "button";
  group.textContent = t("bookmarks.new_group");
  group.addEventListener("click", () => void newBookmarkGroup().then(() => refresh()));
  actions.append(save, add, group);
  head.appendChild(actions);
  el.appendChild(head);
  if (status.kind === "future") {
    const warn = document.createElement("p");
    warn.className = "palette-desc";
    warn.textContent = t("bookmarks.future", { version: status.version });
    el.appendChild(warn);
    return;
  }
  if (status.kind === "corrupt") {
    const warn = document.createElement("p");
    warn.className = "palette-desc";
    warn.textContent = t("bookmarks.corrupt");
    el.appendChild(warn);
    return;
  }
  if (status.kind === "failed") {
    const warn = document.createElement("p");
    warn.className = "palette-desc";
    warn.setAttribute("role", "status");
    warn.textContent = t("bookmarks.unread");
    const retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = t("app.retry");
    retry.addEventListener("click", () => void reload());
    el.append(warn, retry);
    return;
  }
  const search = document.createElement("input");
  search.type = "search";
  search.id = "bookmarks-filter";
  search.className = "setting-input";
  search.value = filterText;
  search.placeholder = t("bookmarks.filter");
  const searchLabel = document.createElement("label");
  searchLabel.htmlFor = search.id;
  searchLabel.className = "sr-only";
  searchLabel.textContent = t("bookmarks.filter");
  const body = document.createElement("div");
  search.addEventListener("input", () => {
    filterText = search.value;
    drawLists(body);
  });
  el.append(searchLabel, search, body);
  drawLists(body);
}

/// Gli elenchi del pannello, ridisegnati da soli a ogni battuta nel filtro:
/// il campo resta quello, col fuoco e il cursore dove sono.
function drawLists(el: HTMLElement): void {
  el.replaceChildren();
  const query = filterText.trim().toLowerCase();
  const shown = (b: Bookmark) => bookmarkMatches(b.title, describeTarget(b), query);
  const groups = listGroups();
  const bookmarks = listBookmarks();
  if (groups.length > 0) {
    const glist = document.createElement("ul");
    glist.className = "plain-list";
    for (const g of groups) {
      // Un gruppo che corrisponde per nome si mostra intero; altrimenti
      // restano i segnalibri che corrispondono, e un gruppo vuoto sparisce.
      const whole = query !== "" && bookmarkMatches(g.title, "", query);
      const members = g.bookmarkIds
        .map((id) => bookmarks.find((x) => x.id === id))
        .filter((b): b is Bookmark => b !== undefined && (whole || shown(b)));
      if (query !== "" && members.length === 0) continue;
      const li = document.createElement("li");
      const row = document.createElement("div");
      row.className = "palette-row";
      const name = document.createElement("span");
      name.className = "palette-title";
      name.textContent = g.title;
      row.appendChild(name);
      const count = document.createElement("span");
      count.className = "palette-desc";
      count.textContent = String(g.bookmarkIds.length);
      row.appendChild(count);
      row.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        const vault = openVaultRoot();
        showContextMenu(e, [
          { label: t("bookmarks.rename"), run: async () => {
            const next = await promptText({ title: t("bookmarks.rename"), label: t("bookmarks.rename_title"), value: g.title });
            if (next === null || next.trim() === "" || !stillInVault(vault)) return;
            settled(await renameGroup(g.id, next));
          } },
          { separator: true, label: t("bookmarks.move_up"), run: () => stepped(stepGroup(g.id, -1)) },
          { label: t("bookmarks.move_down"), run: () => stepped(stepGroup(g.id, 1)) },
          { separator: true, label: t("bookmarks.delete"), danger: true, run: async () => {
            const ok = await confirm(t("bookmarks.delete_group_confirm", { title: g.title }), {
              title: t("bookmarks.delete"),
              okLabel: t("bookmarks.delete"),
              danger: true,
            });
            if (!ok || !stillInVault(vault)) return;
            settled(await removeGroup(g.id));
          } },
        ]);
      });
      li.appendChild(row);
      const memberList = document.createElement("ul");
      memberList.className = "plain-list";
      for (const b of members) memberList.appendChild(rowFor(b));
      li.appendChild(memberList);
      glist.appendChild(li);
    }
    el.appendChild(glist);
  }
  const ungrouped = bookmarks.filter((b) => !groups.some((g) => g.bookmarkIds.includes(b.id)) && shown(b));
  const list = document.createElement("ul");
  list.className = "plain-list";
  for (const b of ungrouped) list.appendChild(rowFor(b));
  el.appendChild(list);
  if (bookmarks.length === 0 || (query !== "" && el.querySelector("li") === null)) {
    const empty = document.createElement("p");
    empty.className = "palette-desc";
    empty.textContent = t(bookmarks.length === 0 ? "bookmarks.empty" : "bookmarks.no_match");
    el.appendChild(empty);
  }
}

function rowFor(b: Bookmark): HTMLElement {
  const li = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "search-result";
  const title = document.createElement("span");
  title.className = "palette-title";
  title.textContent = b.title;
  const where = document.createElement("span");
  where.className = "palette-desc";
  where.textContent = describeTarget(b);
  button.append(title, where);
  setTooltip(button, describeTarget(b));
  button.addEventListener("click", () => void openBookmarkTarget(b.target));
  button.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    const vault = openVaultRoot();
    showContextMenu(e, [
      { label: t("bookmarks.open"), run: () => void openBookmarkTarget(b.target) },
      { label: t("bookmarks.rename"), run: async () => {
        const next = await promptText({ title: t("bookmarks.rename"), label: t("bookmarks.rename_title"), value: b.title });
        if (next === null || next.trim() === "" || !stillInVault(vault)) return;
        settled(await renameBookmark(b.id, next));
      } },
      { separator: true, label: t("bookmarks.move_up"), run: () => stepped(stepBookmark(b.id, -1)) },
      { label: t("bookmarks.move_down"), run: () => stepped(stepBookmark(b.id, 1)) },
      { label: t("bookmarks.assign_group"), run: () => assignGroupFlow(b.id, vault) },
      { separator: true, label: t("bookmarks.delete"), danger: true, run: async () => {
        const ok = await confirm(t("bookmarks.delete_confirm", { title: b.title }), {
          title: t("bookmarks.delete"),
          okLabel: t("bookmarks.delete"),
          danger: true,
        });
        if (!ok || !stillInVault(vault)) return;
        settled(await removeBookmark(b.id));
      } },
    ]);
  });
  li.appendChild(button);
  return li;
}

function describeTarget(b: Bookmark): string {
  const target = b.target;
  if (target.k === "doc") return target.doc;
  if (target.k === "folder") return target.path === "" ? "/" : target.path;
  if (target.k === "search") return target.query;
  if (target.k === "view") return target.view;
  if (target.k === "workspace") return target.workspace;
  if (target.k === "web") return target.url;
  return t("bookmarks.tabs_count", { count: target.tabs.length });
}

async function assignGroupFlow(bookmarkId: string, vault: string | undefined): Promise<void> {
  const groups = listGroups();
  if (groups.length === 0) {
    const created = await newBookmarkGroup();
    if (created && stillInVault(vault)) settled(await setBookmarkGroup(bookmarkId, created.id));
    return;
  }
  const choice = await pickFromList<string>({
    title: t("bookmarks.assign_group"),
    placeholder: t("bookmarks.group_filter"),
    items: groups.map((g) => ({ label: g.title, detail: String(g.bookmarkIds.length), value: g.id })),
  });
  if (choice !== null && stillInVault(vault)) settled(await setBookmarkGroup(bookmarkId, choice));
}

export async function newBookmarkGroup(): Promise<{ id: string } | null> {
  const vault = openVaultRoot();
  const name = await promptText({ title: t("bookmarks.new_group"), label: t("bookmarks.group_title") });
  if (name === null || !stillInVault(vault)) return null;
  const group = await addGroup(name);
  if (!group) {
    notify(t("bookmarks.group_failed"), "guasto");
    return null;
  }
  return { id: group.id };
}

/// Il pannello si vede quando il suo elemento non è nascosto: una sola verità,
/// quella che legge anche chi guarda lo schermo.
function isShown(): boolean {
  return panel()?.hidden === false;
}

/// Il pannello sta nella barra laterale: aprirlo apre anche lei, che a
/// finestra stretta e sul telefono è un cassetto chiuso.
export function openBookmarksPanel(): void {
  showInSidePanel("sidebar", ensurePanel());
  void refresh();
}

export function toggleBookmarksPanel(): void {
  if (toggleInSidePanel("sidebar", ensurePanel())) void refresh();
}

/// Monta il pannello dei segnalibri **nel registro dei pannelli**: dichiara chi
/// è, dove sta e cosa lo fa invecchiare, e quando ridisegnarlo lo decide
/// l'host — una rinomina riscrive i segnalibri che puntano alla nota, una coda
/// troncata li riconcilia, e un pannello nascosto non si ridisegna. Restano suoi
/// soltanto i segnali della shell: il vault che cambia (i segnalibri si
/// rileggono) e l'elenco dei documenti (quali bersagli esistono ancora).
export function mountBookmarksPanel(parent: Lifetime): Teardown {
  lifetime?.close();
  const life = openLifetime();
  lifetime = life;
  const registration: Panel = {
    id: PANEL_ID,
    title: "Segnalibri",
    placement: "left_sidebar",
    refresh: refreshOn("document_renamed"),
    visible: isShown,
    render: () => refresh(),
  };
  registerPanel(registration);
  const dispose = () => {
    if (life.closed) return;
    life.close();
    if (lifetime === life) {
      lifetime = null;
      unregisterPanel(PANEL_ID);
      panel()?.remove();
    }
  };
  parent.add(dispose);
  life.add(on("vault", () => {
    void loadBookmarks().then(() => { if (!life.closed) void refresh(); });
  }));
  life.add(on("documents", () => void refresh()));
  const followRename = (event: { from: string; to: string }): void => {
    void renameInBookmarks(event.from, event.to).then((changed) => {
      if (changed && !life.closed) void refresh();
    });
  };
  // Riscrive i segnalibri anche a pannello nascosto: `refreshOn` salta i pannelli nascosti.
  life.add(onEvent("document_renamed", followRename));
  life.add(onEvent("entry_renamed", followRename));
  void loadBookmarks().then(() => { if (!life.closed) void refresh(); });
  return dispose;
}

export function currentOpenDocs(): string[] {
  const out: string[] = [];
  for (const id of Object.keys(layout.panes)) {
    const p = pane(id);
    if (!p) continue;
    for (const doc of documents(p)) {
      if (!out.includes(doc)) out.push(doc);
    }
  }
  return out;
}
