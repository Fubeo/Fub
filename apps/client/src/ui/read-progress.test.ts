// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  _resetReadProgressForTest,
  _setReadProgressEnabledForTest,
  loadReadProgress,
  readProgressPercent,
  recordReadPage,
  updateReadProgressHead,
} from "./read-progress";

let stored: unknown = null;
vi.mock("../host/ipc", () => ({
  api: {
    viewState: vi.fn(async () => stored),
    setViewState: vi.fn(async (_key: string, val: unknown) => {
      stored = val;
    }),
  },
}));

describe("read-progress (T18)", () => {
  afterEach(() => {
    stored = null;
    _resetReadProgressForTest();
    document.body.innerHTML = "";
  });

  it("ignores PDFs under 12 pages, computes >=1% and 100%, and never moves backwards", () => {
    recordReadPage("short.pdf", 11, 11);
    expect(readProgressPercent("short.pdf", 11)).toBe(0);

    recordReadPage("long.pdf", 1, 12);
    expect(readProgressPercent("long.pdf", 12)).toBe(8);

    recordReadPage("long.pdf", 12, 12);
    expect(readProgressPercent("long.pdf", 12)).toBe(100);

    // Tornare indietro a pagina 3 non abbassa il massimo raggiunto (12).
    recordReadPage("long.pdf", 3, 12);
    expect(readProgressPercent("long.pdf", 12)).toBe(100);
  });

  it("renders .rp-bar inside .ph-doc and removes it immediately when disabled", () => {
    const phDoc = document.createElement("button");
    phDoc.className = "ph-doc";
    document.body.append(phDoc);

    recordReadPage("manual.pdf", 6, 20);
    updateReadProgressHead(phDoc, "manual.pdf", "Manuale");
    const bar = phDoc.querySelector<HTMLElement>(".rp-bar");
    expect(bar).not.toBeNull();
    expect(bar!.style.getPropertyValue("--rp")).toBe("30%");

    _setReadProgressEnabledForTest(false);
    updateReadProgressHead(phDoc, "manual.pdf", "Manuale");
    expect(phDoc.querySelector(".rp-bar")).toBeNull();
  });

  it("ignores malformed or v:2 resume.read payloads", async () => {
    stored = { v: 2, max: [["x.pdf", 10]] };
    await loadReadProgress();
    expect(readProgressPercent("x.pdf", 20)).toBe(0);
  });
});
