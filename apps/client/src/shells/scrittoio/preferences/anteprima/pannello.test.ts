// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SettingEntry, SettingValue } from "../../../../host/contract";
import { placeOf } from "../../../../panels/settings-layout";
import { Lifetime } from "../../../../ui/lifetime";
import { firstDay, previewDate, previewHour, previewLink } from "../scene/index";
import { bindPreview, createPreviewPanel, previewIn, replaceBody } from "./pannello";
import { registeredSceneIds } from "./scene";

function entry(key: string, value: SettingValue, options: string[] = []): SettingEntry {
  const kind = options.length
    ? { kind: "choice" as const, default: options[0]!, options: options.map((id) => ({ value: id, label: id })) }
    : typeof value === "boolean"
      ? { kind: "toggle" as const, default: false }
      : typeof value === "number"
        ? { kind: "number" as const, default: 0, min: null, max: null }
        : Array.isArray(value)
          ? { kind: "list" as const, default: [] }
          : { kind: "text" as const, default: "" };
  return {
    spec: { key, label: key, description: "", group: "", scope: "user", kind, program_writable: true },
    value,
    source: "user",
  } as unknown as SettingEntry;
}

const ENTRIES = [
  entry("appearance.bars", "marked", ["flat", "marked"]),
  entry("appearance.density", "compact", ["compact", "normal", "relaxed"]),
  entry("appearance.zoom", 1.2),
  entry("files.link-style", "wiki", ["wiki", "markdown"]),
  entry("files.link-format", "shortest", ["shortest", "relative", "absolute"]),
  entry("editor.grid.selection-speed", "normal", ["quick", "normal", "soft", "none"]),
  entry("comments.author", "iniziali", ["nome", "iniziali", "niente"]),
  entry("profile.name", "Anna Rossi"),
];

const handles: Array<{ dispose(): void }> = [];
afterEach(() => {
  for (const handle of handles.splice(0)) handle.dispose();
  document.body.replaceChildren();
  vi.useRealTimers();
});

function mount(scene: string, entries = ENTRIES) {
  const body = document.createElement("div");
  const handle = createPreviewPanel(scene, entries);
  handles.push(handle);
  body.append(handle.element);
  document.body.append(body);
  return { body, handle, panel: handle.element };
}

describe("anteprima dal vivo: le scene", () => {
  it("registra la finestrina e le sette scene del simulatore", () => {
    expect(registeredSceneIds().sort()).toEqual(["data", "firma", "foglio", "formula", "griglia", "scrittura", "vault", "win"]);
  });

  it("scrive i link, le date, le ore e il primo giorno come la voce chiede", () => {
    expect(previewLink("wiki", "shortest")).toBe("[[Anna]]");
    expect(previewLink("wiki", "relative")).toBe("[[Persone/Anna]]");
    expect(previewLink("markdown", "absolute")).toBe("[Anna](Persone/Anna.md)");
    expect(previewLink("markdown", "relative")).toBe("[Anna](../../Persone/Anna.md)");
    expect(previewDate("dmy")).toBe("26/11/2026");
    expect(previewDate("YYYY.MM.DD")).toBe("2026.11.26");
    expect(previewDate("sconosciuto")).toBe("2026-11-26");
    expect(previewHour("h12")).toBe("6:30 PM");
    expect(previewHour("h23")).toBe("18:30");
    expect(firstDay("sunday")).toBe(0);
    expect(firstDay("monday")).toBe(1);
    expect(firstDay("")).toBe(1);
  });
});

describe("anteprima dal vivo: il pannello", () => {
  it("disegna la scena della pagina coi valori di adesso", () => {
    const { panel } = mount("win");
    expect(panel.dataset.scene).toBe("win");
    const win = panel.querySelector<HTMLElement>(".pv-stage .pw")!;
    expect(win.dataset.bars).toBe("marked");
    expect(win.dataset.dens).toBe("compact");
    expect(win.style.getPropertyValue("--z")).toBe("1.2");
    expect(panel.querySelector(".pv-cap .pv-idle")).not.toBeNull();
  });

  it("una scena che non c'è ricade sulla finestrina", () => {
    const { panel } = mount("inesistente");
    expect(panel.dataset.scene).toBe("win");
  });

  it("la voce sotto mano evidenzia la sua parte, e la toglie quando se ne va", () => {
    const { panel, handle } = mount("win");
    const hl = placeOf("appearance.bars")!.item.hl!;
    handle.focus("appearance.bars");
    const lit = [...panel.querySelectorAll(hl)];
    expect(lit.length).toBeGreaterThan(0);
    for (const el of lit) expect(el.classList.contains("pv-hl")).toBe(true);
    expect(panel.querySelector(".pv-cap .pv-val")!.textContent).toBe("marked");
    handle.focus(null);
    expect(panel.querySelector(".pv-hl")).toBeNull();
  });

  it("una voce di un'altra scena cambia scena", () => {
    const { panel, handle } = mount("win");
    expect(placeOf("files.link-style")!.item.hl).toBe(".pt-link");
    handle.focus("files.link-style");
    expect(panel.dataset.scene).toBe(placeOf("files.link-style")!.item.scene ?? "vault");
    expect(panel.querySelector(".pt-link code")!.textContent).toBe("[[Anna]]");
  });

  it("un valore in prova si vede col segno «Prova», e se ne va togliendolo", () => {
    const { panel, handle } = mount("win");
    handle.focus("appearance.bars");
    handle.tryValue("appearance.bars", "flat");
    const win = panel.querySelector<HTMLElement>(".pw")!;
    expect(win.dataset.bars).toBe("flat");
    expect(panel.querySelector<HTMLElement>(".pv-try")!.hidden).toBe(false);
    handle.tryValue("appearance.bars", undefined);
    expect(win.dataset.bars).toBe("marked");
    expect(panel.querySelector<HTMLElement>(".pv-try")!.hidden).toBe(true);
  });

  it("i valori nuovi dopo una scrittura ridipingono la scena", () => {
    const { panel, handle } = mount("win");
    handle.update(ENTRIES.map((e) => (e.spec.key === "appearance.density" ? { ...e, value: "relaxed" } : e)));
    expect(panel.querySelector<HTMLElement>(".pw")!.dataset.dens).toBe("relaxed");
  });

  it("la griglia si muove con l'orologio, e si ferma quando il pannello si chiude", () => {
    vi.useFakeTimers();
    const { panel, handle } = mount("win");
    handle.focus("editor.grid.selection-speed");
    expect(panel.dataset.scene).toBe("griglia");
    const sel = panel.querySelector<HTMLElement>(".gx-sel")!;
    const first = sel.style.getPropertyValue("--x") + sel.style.getPropertyValue("--y");
    vi.advanceTimersByTime(1100);
    expect(sel.style.getPropertyValue("--x") + sel.style.getPropertyValue("--y")).not.toBe(first);
    handle.dispose();
    const after = sel.style.getPropertyValue("--x") + sel.style.getPropertyValue("--y");
    vi.advanceTimersByTime(3300);
    expect(sel.style.getPropertyValue("--x") + sel.style.getPropertyValue("--y")).toBe(after);
  });

  it("ripiegata nasconde la scena e lo dice al bottone", () => {
    const { panel } = mount("win");
    const fold = panel.querySelector<HTMLButtonElement>(".pv-fold")!;
    fold.click();
    expect(panel.classList.contains("pv-folded")).toBe(true);
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    fold.click();
    expect(panel.classList.contains("pv-folded")).toBe(false);
  });
});

describe("anteprima dal vivo: puntatore e fuoco", () => {
  it("il puntatore su una riga la porta nell'anteprima, su una scelta la prova", () => {
    vi.useFakeTimers();
    const { body, panel } = mount("win");
    const lifetime = new Lifetime();
    bindPreview(body, lifetime, (key) => ENTRIES.find((e) => e.spec.key === key));
    const row = document.createElement("div");
    row.className = "setting-row";
    row.dataset.settingKey = "appearance.bars";
    const card = document.createElement("button");
    card.dataset.choice = "flat";
    row.append(card);
    body.append(row);
    expect(previewIn(body)?.element).toBe(panel);

    card.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    expect(panel.querySelector(".pv-val")).toBeNull();
    vi.advanceTimersByTime(90);
    expect(panel.querySelector<HTMLElement>(".pw")!.dataset.bars).toBe("flat");
    expect(panel.querySelector<HTMLElement>(".pv-try")!.hidden).toBe(false);

    body.dispatchEvent(new PointerEvent("pointerleave"));
    expect(panel.querySelector<HTMLElement>(".pw")!.dataset.bars).toBe("marked");
    lifetime.close();
  });
});

describe("anteprima dal vivo: il corpo della pagina", () => {
  it("il corpo sa da una classe se la pagina ha l'anteprima, e la vecchia si chiude", () => {
    const body = document.createElement("div");
    document.body.append(body);
    const first = createPreviewPanel("win", ENTRIES);
    handles.push(first);
    const dispose = vi.spyOn(first, "dispose");
    const section = document.createElement("section");
    replaceBody(body, [first.element, section]);
    expect(body.classList.contains("pv-host")).toBe(true);
    expect(previewIn(body)).toBe(first);

    replaceBody(body, [document.createElement("section")]);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(body.classList.contains("pv-host")).toBe(false);
    expect(previewIn(body)).toBeUndefined();
  });
});
