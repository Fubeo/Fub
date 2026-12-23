// @vitest-environment happy-dom
// La figura di una nota: la stessa dell'albero, il calendario per le note del
// giorno, il foglio per le altre, e chi la cambia la vede cambiare.
import { afterEach, expect, it, vi } from "vitest";
import { emit, state } from "../state/store";
import { FORMAT_ICON } from "./format-kind";
import { iconEl } from "./icons";
import { openLifetime } from "./lifetime";
import { followNoteFigures, noteFigure } from "./note-figure";

const page = vi.hoisted(() => ({ icons: {} as Record<string, string>, daily: "Daily/" }));
vi.mock("../state/dates", async (original) => ({
  ...(await original<typeof import("../state/dates")>()),
  dailyDate: (doc: string) => (doc.startsWith(page.daily) ? "2026-11-12" : null),
}));

afterEach(() => {
  state.meta.icons = {};
  page.daily = "Daily/";
});

const html = (doc: string): string => {
  const el = noteFigure(doc) as Element;
  el.removeAttribute("data-figure");
  return el.outerHTML;
};

it("l'icona scelta (la regola dell'albero, `chosenIcon`) vince su tutto; una figura sconosciuta vale come nessuna", () => {
  state.meta.icons = { "a.md": "🔭", "b.md": "fub:book", "c.md": "fub:di-domani", "Daily/x.md": "🌱" };
  expect(html("a.md")).toBe('<span class="emo" aria-hidden="true">🔭</span>');
  expect(html("b.md")).toBe(iconEl("book")!.outerHTML);
  expect(html("c.md")).toBe(html("nuda.md"));
  expect(html("Daily/x.md")).toContain("🌱");
  // Ciò che non è una nota dice il suo formato, come nell'albero.
  expect(html("d.docx")).toBe(iconEl(FORMAT_ICON.word)!.outerHTML);
});

it("una nota del giorno ha il calendario, le altre il foglio", () => {
  expect(html("Daily/2026-11-12.md")).toBe(iconEl("calendar")!.outerHTML);
  expect(html("nuda.md")).toMatch(/^<svg/);
  expect(html("nuda.md")).not.toBe(html("Daily/2026-11-12.md"));
});

it("chi cambia un'icona la vede cambiare al suo posto; chiusa la vita, più niente", () => {
  const root = document.createElement("div");
  root.append(noteFigure("a.md"), noteFigure("b.md"));
  const [first, second] = [...root.children];
  const lifetime = openLifetime();
  followNoteFigures(root, lifetime);
  state.meta.icons = { "a.md": "🔭" };
  emit("organization");
  expect(root.children[0]!.textContent).toBe("🔭");
  expect(root.children[0]).not.toBe(first);
  expect(root.children[1]).toBe(second);
  page.daily = "b";
  emit("dates");
  expect(root.children[1]).not.toBe(second);
  lifetime.close();
  state.meta.icons = {};
  emit("organization");
  expect(root.children[0]!.textContent).toBe("🔭");
});
