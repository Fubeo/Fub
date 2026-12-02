// @vitest-environment happy-dom
//
// UX-002: i due centri della barra (Attività e Notifiche) si aprivano in modo
// diverso: Notifiche sotto il suo bottone, Attività sospeso a sinistra, lontano
// dal suo. Ora ciascuno allinea il bordo destro a quello del suo bottone, e ne
// sta aperto uno alla volta, perché ancorati a due bottoni vicini si
// coprirebbero.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../host/ipc";
import { mountActivity } from "../panels/activity";
import { openLifetime, type Lifetime } from "./lifetime";
import { clearHistory, mountNotifications } from "./notify";
import centres from "../theme/scrittoio/skin/centres.css?raw";

const BAR = `
  <button id="activity-button" aria-controls="activity-panel"></button>
  <button id="notify-button" aria-controls="notify-panel"></button>
  <section id="activity-panel" class="dock-panel dock-panel--activity" hidden><button id="activity-close"></button><ul id="activity-list"></ul></section>
  <section id="notify-panel" class="dock-panel dock-panel--notify" hidden><button id="notify-close"></button><ul id="notify-list"></ul></section>
`;

function placeAt(id: string, left: number, width: number): void {
  const el = document.getElementById(id)!;
  el.getBoundingClientRect = () => ({ left, right: left + width, top: 0, bottom: 28, width, height: 28, x: left, y: 0, toJSON: () => ({}) }) as DOMRect;
}

const panel = (id: string): HTMLElement => document.getElementById(id)!;

describe("i centri della barra", () => {
  let lifetime: Lifetime;

  beforeEach(() => {
    document.body.innerHTML = BAR;
    vi.spyOn(api, "queryIndex").mockResolvedValue({ kind: "jobs", value: [] });
    window.innerWidth = 1440;
    placeAt("activity-button", 1198, 28);
    placeAt("notify-button", 1230, 28);
    lifetime = openLifetime();
    mountActivity(lifetime);
    mountNotifications(lifetime);
  });

  afterEach(() => {
    lifetime.close();
    clearHistory();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("ciascuno allinea il bordo destro a quello del suo bottone", () => {
    document.getElementById("activity-button")!.click();
    expect(panel("activity-panel").hidden).toBe(false);
    expect(panel("activity-panel").style.getPropertyValue("--dock-right")).toBe(`${1440 - 1226}px`);
    document.getElementById("notify-button")!.click();
    expect(panel("notify-panel").style.getPropertyValue("--dock-right")).toBe(`${1440 - 1258}px`);
  });

  it("aprirne uno chiude l'altro, e il suo bottone torna chiuso", () => {
    document.getElementById("activity-button")!.click();
    document.getElementById("notify-button")!.click();
    expect(panel("notify-panel").hidden).toBe(false);
    expect(panel("activity-panel").hidden).toBe(true);
    expect(document.getElementById("activity-button")!.getAttribute("aria-expanded")).toBe("false");
    // Il fuoco è nel centro appena aperto, non tornato al bottone dell'altro.
    expect(panel("notify-panel").contains(document.activeElement)).toBe(true);

    document.getElementById("activity-button")!.click();
    expect(panel("activity-panel").hidden).toBe(false);
    expect(panel("notify-panel").hidden).toBe(true);
    // Il bottone delle notifiche lo riapre al primo clic: il suo stato è chiuso.
    document.getElementById("notify-button")!.click();
    expect(panel("notify-panel").hidden).toBe(false);
  });

  it("la finestra che cambia larghezza riancora il centro aperto", () => {
    document.getElementById("notify-button")!.click();
    window.innerWidth = 1000;
    placeAt("notify-button", 790, 28);
    window.dispatchEvent(new Event("resize"));
    expect(panel("notify-panel").style.getPropertyValue("--dock-right")).toBe(`${1000 - 818}px`);
  });

  it("la pelle dà a tutti e due la stessa regola, dentro la finestra", () => {
    const text = centres.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(text).toMatch(/\.dock-panel--notify,\s*\.dock-panel--activity\s*\{[^}]*right:\s*clamp\(var\(--space-5\), var\(--dock-right/);
    // Nessun'altra regola dà a uno dei due un posto suo.
    expect(text.match(/\.dock-panel--(activity|notify)/g)).toHaveLength(2);
  });
});
