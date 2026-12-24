// @vitest-environment happy-dom
// I segnalibri che aspettano un nome: il vault è quello di quando si è chiesto,
// e se intanto la finestra ne ha aperto un altro non si salva niente in lui.
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  written: [] as unknown[][],
  notices: [] as string[],
  during: (): void => {},
  menu: [] as { label?: string; run?: () => unknown }[],
}));
vi.mock("../host/ipc", () => ({ api: {
  viewState: async () => null,
  setViewState: async (...args: unknown[]) => void world.written.push(args),
} }));
vi.mock("../ui/dialogs", () => ({
  promptText: async () => (world.during(), "Nome"),
  pickFromList: async () => null,
}));
vi.mock("../ui/menu", () => ({ showContextMenu: (_event: unknown, items: typeof world.menu) => { world.menu = items; } }));
vi.mock("../ui/notify", () => ({ notify: (text: string) => void world.notices.push(text) }));
vi.mock("./shell-commands", () => ({ openBookmarkTarget: () => {} }));
vi.mock("./workspaces-ui", () => ({ currentWorkspaceId: () => null }));

import { t } from "../i18n/strings";
import { openLifetime, type Lifetime } from "../ui/lifetime";
import { mountBookmarksPanel, newBookmarkGroup, openBookmarksPanel } from "./bookmarks-ui";
import { layout, openIn } from "./layout";
import { settleStateWrites, state } from "./store";

let life: Lifetime;
const press = (text: string): void =>
  [...document.querySelectorAll<HTMLButtonElement>("#bookmarks-panel button")].find((b) => b.textContent === text)!.click();
const bookmarksWritten = (): unknown[][] => world.written.filter(([key]) => key === "bookmarks");

beforeEach(async () => {
  document.body.innerHTML = '<aside id="sidebar"></aside>';
  state.vaultRoot = "/A";
  world.during = () => {};
  life = openLifetime();
  mountBookmarksPanel(life);
  openBookmarksPanel();
  await vi.waitFor(() => expect(document.querySelector("#bookmarks-panel .panel-title")).not.toBeNull());
  openIn(layout.focus, "nota.md");
  await settleStateWrites("/A");
  world.written.length = world.notices.length = 0;
  world.menu = [];
});
afterEach(() => {
  life.close();
  state.vaultRoot = "";
});

const gestures: [string, () => void][] = [
  ["le schede aperte", () => press(t("bookmarks.save_tabs"))],
  ["la nota di adesso", () => {
    press(t("bookmarks.add"));
    void world.menu.find((item) => item.label === t("bookmarks.type.file"))!.run!();
  }],
  ["un gruppo nuovo", () => void newBookmarkGroup()],
];

it.each(gestures)("%s: nel vault in cui si è chiesto", async (_name, gesture) => {
  gesture();
  await vi.waitFor(() => expect(bookmarksWritten()).toHaveLength(1));
  expect(bookmarksWritten()[0]![2]).toBe("/A");
  expect(world.notices).toEqual([]);
});

it.each(gestures)("%s: a vault cambiato non si salva nell'altro, e lo si dice", async (_name, gesture) => {
  world.during = () => { state.vaultRoot = "/B"; };
  gesture();
  await vi.waitFor(() => expect(world.notices).toEqual([t("bookmarks.vault_changed")]));
  await settleStateWrites("/B");
  expect(bookmarksWritten()).toEqual([]);
});
