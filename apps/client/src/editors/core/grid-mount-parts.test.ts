// @vitest-environment happy-dom
// Le parti del foglio che arrivano dopo (barra e finestre, riquadri, comandi):
// se non si caricano lo si dice, una volta sola, e si possono richiedere.

import { afterEach, describe, expect, it, vi } from "vitest";

const parts = vi.hoisted(() => ({ broken: true }));
const notices = vi.hoisted(() => [] as { text: string; retry?: () => void; withdrawn: boolean }[]);
vi.mock("../../ui/notify", async (original) => ({
  ...(await original<typeof import("../../ui/notify")>()),
  notify: (text: string, _tone: string, action?: { run: () => void }) => {
    const notice = { text, retry: action?.run, withdrawn: false };
    notices.push(notice);
    return { withdraw: () => { notice.withdrawn = true; }, rewrite: () => {} };
  },
}));
const opened = vi.hoisted(() => [] as string[]);
vi.mock("../grid/dialogs/host", () => {
  if (parts.broken) throw new Error("rete assente");
  return { mountGridDialogs: () => ({ open: (dialog: { id: string }) => opened.push(dialog.id), destroy: () => {} }) };
});

import fixture from "../../__fixtures__/xlsx-grid.json";
import { t } from "../../i18n/strings";
import { settle, workbookHost } from "../grid/test-support";
import { COMPONENT_EDITORS, type SurfaceBootstrapOptions } from "./bootstrap";
import { GRID_PROFILE, UI_GRID } from "./component-surfaces";
import type { EditorSurface, LazySurfaceFactory } from "./registry";

let surface: EditorSurface | null = null;

afterEach(() => {
  surface?.destroy();
  surface = null;
  notices.splice(0);
  opened.splice(0);
  parts.broken = true;
  document.body.replaceChildren();
});

async function mountSheet(compact = false) {
  const registration = COMPONENT_EDITORS[UI_GRID]![0]!.registration({
    gridHost: workbookHost().host,
    onChange: () => {},
    onSelectionChange: () => {},
  } as unknown as SurfaceBootstrapOptions);
  const factory = await (registration.factory as LazySurfaceFactory).load();
  const host = document.createElement("div");
  document.body.append(host);
  surface = factory.mount(GRID_PROFILE, {
    paneId: "pane:1",
    documentId: "conti.xlsx",
    parent: host,
    formatId: "xlsx",
    revision: fixture.document_revision,
    compact,
  });
  const viewport = host.querySelector<HTMLElement>(".grid-viewport")!;
  Object.defineProperties(viewport, {
    clientWidth: { configurable: true, value: 900 },
    clientHeight: { configurable: true, value: 400 },
  });
  surface.buffer!.setDoc("");
  await settle();
  return viewport;
}

const formatCells = (viewport: HTMLElement) =>
  viewport.dispatchEvent(new KeyboardEvent("keydown", { key: "1", code: "Digit1", ctrlKey: true, bubbles: true, cancelable: true }));

// Un modulo caricato resta caricato: la prova che lo riporta è l'ultima.
describe("le parti del foglio che non si caricano", () => {
  it("la scheda della lavagna non le chiede, e chiudendo il foglio l'avviso va via", async () => {
    await mountSheet(true);
    await settle();
    expect(notices).toEqual([]);
    surface!.destroy();
    await mountSheet();
    await vi.waitFor(() => expect(notices).toHaveLength(1));
    surface!.destroy();
    surface = null;
    expect(notices[0]!.withdrawn).toBe(true);
  });

  it("lo dice una volta; una finestra chiesta le richiede, e con «Riprova» si apre", async () => {
    const viewport = await mountSheet();
    await vi.waitFor(() => expect(notices).toHaveLength(1));
    expect(notices[0]!.text).toBe(t("grid.parts.failed"));
    expect(document.querySelector(".grid-view-say")).not.toBeNull();
    formatCells(viewport);
    await vi.waitFor(() => expect(notices).toHaveLength(2));
    expect(notices[0]!.withdrawn).toBe(true);
    expect(opened).toEqual([]);
    parts.broken = false;
    notices[1]!.retry!();
    await vi.waitFor(() => expect(opened).toHaveLength(1));
    expect(document.querySelector(".grid-view-say")).toBeNull();
    expect(notices).toHaveLength(2);
    expect(notices[1]!.withdrawn).toBe(true);
  });
});
