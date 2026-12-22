// @vitest-environment happy-dom

// Il primo documento si apre mentre la shell comune si avvia, prima che la
// cornice si monti: le figure che le sue superfici disegnano una volta sola
// (il «+» di «Aggiungi una proprietà», gli occhi della maniglia) devono
// esserci già allora.
import { beforeEach, expect, it, vi } from "vitest";
import html from "../../../index.html?raw";

// La shell comune che si sta ancora avviando.
vi.mock("../../desktop-shell", () => ({ startup: new Promise(() => {}) }));

const NAMES = ["plus", "grip-eyes", "grip-eyes-held"];

beforeEach(() => {
  vi.resetModules();
  document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;
});

async function missing(): Promise<string[]> {
  const { icon } = await import("../../ui/icons");
  return NAMES.filter((name) => icon(name) === "");
}

it("al computer le icone della cornice ci sono prima che la shell comune finisca di avviarsi", async () => {
  await import("./bootstrap");
  expect(await missing()).toEqual([]);
}, 60_000);

it("e anche al telefono", async () => {
  const { composeScrittoioMobile } = await import("./mobile/compose");
  void composeScrittoioMobile();
  expect(await missing()).toEqual([]);
}, 60_000);
