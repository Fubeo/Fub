// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ActionRef } from "../host/contract";
import { customRenderer, registerCustomRenderer } from "./custom";
import {
  DESK_NS,
  registerDeskBoardRenderer,
  renderDeskBoard,
  type DeskBoardPayload,
} from "./desk-board";

const setViewState = vi.fn(async (_key: string, _value: unknown) => {});
const viewState = vi.fn(async (_key: string) => null);

vi.mock("../host/ipc", () => ({
  api: {
    viewState: (key: string) => viewState(key),
    setViewState: (key: string, value: unknown) => setViewState(key, value),
  },
}));

function makePayload(overrides: Partial<DeskBoardPayload> = {}): DeskBoardPayload {
  const act = (action: string, payload?: unknown): ActionRef => ({
    action,
    payload: payload ?? null,
  });
  return {
    v: 1,
    desk: "main",
    head: {
      today: "2026-11-12",
      week: 46,
      daily: { doc: "Daily/2026-11-12.md", title: "2026-11-12" },
      daily_action: act("desk.day", { date: "2026-11-12" }),
      late: 2,
      today_open: 1,
    },
    cols: [
      [
        {
          tile: "pinned",
          hide: act("desk.hide", { tile: "pinned" }),
          drop: [
            [act("desk.move", { tile: "pinned", col: 0, to: 0 })],
            [
              act("desk.move", { tile: "pinned", col: 1, to: 0 }),
              act("desk.move", { tile: "pinned", col: 1, to: 1 }),
            ],
          ],
          n: 1,
          data: {
            items: [
              {
                doc: "a.md",
                title: "<b>Sicuro</b>",
                excerpt: "Nota importante",
                folder: "Lavoro",
                open: act("desk.open", { doc: "a.md" }),
              },
            ],
            more: 0,
          },
        },
        {
          tile: "tasks",
          hide: act("desk.hide", { tile: "tasks" }),
          drop: [
            [
              act("desk.move", { tile: "tasks", col: 0, to: 0 }),
              act("desk.move", { tile: "tasks", col: 0, to: 1 }),
            ],
            [act("desk.move", { tile: "tasks", col: 1, to: 0 })],
          ],
          n: 3,
          data: {
            late: [
              {
                text: "Scaduto",
                doc: "t.md",
                title: "Todo",
                at: 1,
                day: "2026-11-10",
                late: true,
                done: false,
                toggle: act("desk.toggle", { doc: "t.md", at: 1 }),
                open: act("desk.open", { doc: "t.md" }),
              },
            ],
            today: [],
            more: 0,
            unread: 0,
            unserved: false,
            failed: false,
          },
        },
      ],
      [
        {
          tile: "base",
          hide: act("desk.hide", { tile: "base" }),
          drop: [
            [act("desk.move", { tile: "base", col: 0, to: 0 })],
            [act("desk.move", { tile: "base", col: 1, to: 0 })],
          ],
          n: null,
          data: {
            chosen: { doc: "Libri.base", title: "Libri" },
            missing: null,
            no_files: false,
            choices: [{ doc: "Libri.base", title: "Libri" }],
            set: act("desk.base"),
            open: act("desk.open", { doc: "Libri.base" }),
          },
        },
      ],
    ],
    hidden: [
      {
        tile: "recent",
        show: [
          act("desk.show", { tile: "recent", col: 0 }),
          act("desk.show", { tile: "recent", col: 1 }),
        ],
      },
    ],
    ...overrides,
  };
}

describe("desk-board (T12)", () => {
  afterEach(() => {
    vi.useRealTimers();
    setViewState.mockClear();
    viewState.mockClear();
    document.body.innerHTML = "";
  });

  it("rejects v !== 1 payloads so customRenderer falls back", () => {
    registerDeskBoardRenderer();
    expect(customRenderer(DESK_NS, { v: 2, desk: "x", cols: [[], []], hidden: [] })).toBeUndefined();
    expect(customRenderer(DESK_NS, makePayload())).toBeDefined();
  });

  it("renders head summary, escapes HTML titles, toggles tasks, moves tile with Ctrl+Shift+Right, mounts/tears down fub:base, and restores hidden tile", () => {
    const baseTeardown = vi.fn();
    registerCustomRenderer(
      "fub:base",
      (host) => {
        const el = document.createElement("div");
        el.className = "fake-base-view";
        host.append(el);
        return baseTeardown;
      },
      () => true,
    );

    const actions: ActionRef[] = [];
    const onAction = (ref: ActionRef) => actions.push(ref);
    const { element, teardown } = renderDeskBoard(makePayload(), onAction);
    document.body.append(element);

    // Testata: 1 compito per oggi · 2 in ritardo · la nota di oggi c'è già
    const lead = element.querySelector(".d-lead")!.textContent!;
    expect(lead).toContain("1 compito per oggi");
    expect(lead).toContain("2 in ritardo");
    expect(lead).toContain("la nota di oggi c'è già");

    // Titolo con <b> resta testo puro (nessun tag <b> figlio del titolo)
    const cardTitle = element.querySelector(".d-card-h b")!;
    expect(cardTitle.textContent).toBe("<b>Sicuro</b>");
    expect(cardTitle.querySelector("b")).toBeNull();

    // Click su .d-task invoca desk.toggle
    element.querySelector<HTMLElement>(".d-task")!.click();
    expect(actions.some((a) => a.action === "desk.toggle")).toBe(true);

    // Ctrl+Shift+ArrowRight su pinned invoca drop[1][0]
    const pinnedGrip = element.querySelector<HTMLElement>('.tile[data-tile="pinned"] .box-grip')!;
    pinnedGrip.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowRight",
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
      }),
    );
    expect(actions.some((a) => a.action === "desk.move" && (a.payload as { col: number }).col === 1)).toBe(true);

    // Base vera montata e smontata al teardown
    expect(element.querySelector(".fake-base-view")).not.toBeNull();

    // Rimetti sceglie la colonna più corta (entrambe 0px in happy-dom → col 0)
    element.querySelector<HTMLButtonElement>('[data-desk-show="recent"]')!.click();
    expect(actions.some((a) => a.action === "desk.show")).toBe(true);

    teardown();
    expect(baseTeardown).toHaveBeenCalledTimes(1);
  });
});
