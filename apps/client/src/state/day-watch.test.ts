// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({ zone: "" }));
vi.mock("./dates", () => ({ vaultTimezone: () => world.zone }));

import { Lifetime } from "../ui/lifetime";
import { mountDayWatch } from "./day-watch";
import { on } from "./store";

let life: Lifetime;
let seen: number;

beforeEach(() => {
  world.zone = "";
  seen = 0;
  life = new Lifetime();
  life.add(on("today", () => { seen += 1; }));
  vi.useFakeTimers();
});
afterEach(() => {
  life.close();
  vi.useRealTimers();
});

it("a mezzanotte lo dice, una volta sola", () => {
  vi.setSystemTime(new Date(2026, 10, 15, 23, 58, 30));
  mountDayWatch(life);
  vi.advanceTimersByTime(89_000);
  expect(seen).toBe(0);
  vi.advanceTimersByTime(2_000);
  expect(seen).toBe(1);
  vi.advanceTimersByTime(3_600_000);
  expect(seen).toBe(1);
});

it("al risveglio dalla sospensione basta tornare alla finestra", () => {
  vi.setSystemTime(new Date(2026, 10, 15, 22, 0));
  mountDayWatch(life);
  // La macchina dorme: l'orologio va avanti e i timer no.
  vi.setSystemTime(new Date(2026, 10, 16, 8, 0));
  window.dispatchEvent(new Event("focus"));
  expect(seen).toBe(1);
  vi.setSystemTime(new Date(2026, 10, 17, 8, 0));
  document.dispatchEvent(new Event("visibilitychange"));
  expect(seen).toBe(2);
  // Una finestra rimasta a fuoco se ne accorge entro un minuto.
  vi.setSystemTime(new Date(2026, 10, 18, 8, 0));
  vi.advanceTimersByTime(60_001);
  expect(seen).toBe(3);
});

it("vale anche la mezzanotte del fuso scelto per il vault", () => {
  world.zone = "Asia/Tokyo";
  vi.setSystemTime(new Date("2026-11-15T14:59:30Z"));
  mountDayWatch(life);
  vi.advanceTimersByTime(31_000);
  expect(seen).toBeGreaterThan(0);
});

it("un fuso che il sistema non conosce non ferma quello della macchina", () => {
  world.zone = "Luna/Mare";
  vi.setSystemTime(new Date(2026, 10, 15, 23, 59, 30));
  mountDayWatch(life);
  vi.advanceTimersByTime(31_000);
  expect(seen).toBe(1);
});

it("chiusa la finestra non resta nessun timer", () => {
  mountDayWatch(life);
  expect(vi.getTimerCount()).toBe(1);
  life.close();
  expect(vi.getTimerCount()).toBe(0);
});
