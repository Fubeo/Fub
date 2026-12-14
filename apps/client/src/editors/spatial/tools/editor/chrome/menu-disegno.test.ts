// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MenuItem } from "../../../../../ui/menu";
import { openLifetime } from "../../../../../ui/lifetime";
import { countMenuLeaves, groupSections, groupShown, openDrawMenu, type DrawMenuOptions } from "./menu-disegno";

const NOTE = { text: "Per trovare un comando al volo:", key: "Ctrl /" };

function anchor(): HTMLButtonElement {
  const button = document.createElement("button");
  button.textContent = "≡";
  document.body.append(button);
  return button;
}

function open(items: readonly MenuItem[], extra: Partial<DrawMenuOptions> = {}) {
  const life = openLifetime();
  const at = extra.anchor ?? anchor();
  const handle = openDrawMenu({ anchor: at, items, note: NOTE, lifetime: life, ...extra });
  return { handle, life, at };
}

const surface = (): HTMLElement => document.querySelector<HTMLElement>(".draw-menu-foglio, .draw-menu-gruppo")!;
const rows = (): HTMLButtonElement[] => [...surface().querySelectorAll<HTMLButtonElement>('button[role^="menuitem"]')];
const names = (): string[] => rows().map((row) => row.querySelector("span")!.textContent!);
const key = (target: Element, name: string): void => {
  target.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }));
};
const settle = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

function oggetto(run = vi.fn()): MenuItem {
  return {
    label: "Oggetto",
    items: [
      { label: "Duplica", hint: "Ctrl+D", run: vi.fn() },
      { label: "Blocca", disabled: true, description: "scegli qualcosa", run: vi.fn() },
      {
        label: "Disponi",
        items: [
          { label: "In primo piano", run: vi.fn() },
          { label: "Allinea", items: [{ label: "A sinistra", run }] },
        ],
      },
    ],
  };
}

describe("il menu ≡ del disegno a due piani (Piano 8 T12)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("conta le voci di un gruppo a ogni profondità, senza le note; un gruppo vuoto non si mostra", () => {
    expect(countMenuLeaves(oggetto())).toBe(4);
    expect(countMenuLeaves({ label: "Con nota", items: [{ label: "nota", note: true }, { label: "Una", run: vi.fn() }] })).toBe(1);
    expect(groupShown({ label: "Vuoto", items: [] })).toBe(false);
    expect(groupShown({ label: "Pigro", items: async () => [] })).toBe(true);
  });

  it("fa le sezioni come il simulatore: le voci dirette insieme, i sottomenu col nome, i livelli profondi per esteso", () => {
    const sections = groupSections(oggetto().items as MenuItem[]);
    expect(sections.map((section) => section.title)).toEqual([null, "Disponi"]);
    expect(sections[0]!.rows.map((row) => row.label)).toEqual(["Duplica", "Blocca"]);
    expect(sections[1]!.rows.map((row) => row.label)).toEqual(["In primo piano", "Allinea › A sinistra"]);
  });

  it("il primo piano ha i gruppi con «N ›», le voci dirette col tasto e la nota col tasto della ricerca", () => {
    const { at } = open([oggetto(), { label: "Vuoto", items: [] }, { label: "Esporta…", hint: "Ctrl+E", run: vi.fn() }]);
    expect(surface().classList.contains("draw-menu-foglio")).toBe(true);
    expect(surface().getAttribute("role")).toBe("menu");
    expect(names()).toEqual(["Oggetto", "Esporta…"]);
    expect(rows()[0]!.querySelector(".svz-sub")!.textContent).toBe("4 ›");
    expect(rows()[0]!.getAttribute("aria-haspopup")).toBe("menu");
    expect(rows()[1]!.querySelector("kbd")).not.toBeNull();
    const note = surface().querySelector(".menu-note")!;
    expect(note.textContent).toBe("Per trovare un comando al volo: Ctrl /");
    expect(at.getAttribute("aria-expanded")).toBe("true");
  });

  it("col mouse entra nel gruppo, esegue una voce profonda e chiude", async () => {
    const run = vi.fn();
    const closed = vi.fn();
    const { handle, at } = open([oggetto(run)], { onClose: closed });
    rows()[0]!.click();
    await settle();
    expect(surface().classList.contains("draw-menu-gruppo")).toBe(true);
    const head = surface().querySelector(".sec")!;
    expect(head.firstChild!.textContent).toBe("Oggetto");
    expect(head.querySelector("span")!.textContent).toBe("4");
    expect(names()).toEqual(["Menu", "Duplica", "Blocca", "In primo piano", "Allinea › A sinistra"]);
    rows().find((row) => row.textContent!.includes("A sinistra"))!.click();
    expect(run).toHaveBeenCalledTimes(1);
    expect(handle.closed).toBe(true);
    // Chiuso da una voce, non da un gesto fuori: il ≡ si riapre subito.
    expect(closed).toHaveBeenCalledExactlyOnceWith(false);
    expect(document.querySelector(".draw-menu-gruppo")).toBeNull();
    expect(at.getAttribute("aria-expanded")).toBe("false");
  });

  it("con la tastiera: → apre il gruppo, ← torna col fuoco sul gruppo di prima, Backspace anche", async () => {
    const vista: MenuItem = { label: "Vista", items: [{ label: "Adatta", run: vi.fn() }] };
    open([oggetto(), vista]);
    const second = rows()[1]!;
    second.focus();
    key(second, "ArrowRight");
    await settle();
    expect(surface().classList.contains("draw-menu-gruppo")).toBe(true);
    expect(document.activeElement!.textContent).toContain("Adatta");
    key(document.activeElement!, "ArrowLeft");
    expect(surface().classList.contains("draw-menu-foglio")).toBe(true);
    expect(document.activeElement).toBe(rows()[1]);
    key(document.activeElement!, "ArrowRight");
    await settle();
    key(document.activeElement!, "Backspace");
    expect(document.activeElement).toBe(rows()[1]);
  });

  it("il primo fuoco del secondo piano salta «‹ Menu» e le voci spente", async () => {
    open([{ label: "Oggetto", items: [{ label: "Spenta", disabled: true, run: vi.fn() }, { label: "Accesa", run: vi.fn() }] }]);
    rows()[0]!.click();
    await settle();
    expect(document.activeElement!.textContent).toContain("Accesa");
  });

  it("una voce spenta dice il perché e non si esegue", async () => {
    const off = vi.fn();
    open([{ label: "Oggetto", items: [{ label: "Blocca", disabled: true, description: "scegli qualcosa", run: off }] }]);
    rows()[0]!.click();
    await settle();
    const blocked = rows().find((row) => row.textContent!.includes("Blocca"))!;
    expect(blocked.getAttribute("aria-disabled")).toBe("true");
    expect(blocked.querySelector(".svz-why")!.textContent).toBe("scegli qualcosa");
    blocked.click();
    expect(off).not.toHaveBeenCalled();
  });

  it("una spunta che resta aperta cambia, e torna com'era se il gesto non riesce", async () => {
    const ok = vi.fn(() => true);
    const ko = vi.fn(() => false);
    const { handle } = open([
      {
        label: "Vista",
        items: [
          { label: "Griglia", choice: "checkbox", checked: false, keep: true, run: ok },
          { label: "Righello", choice: "checkbox", checked: false, keep: true, run: ko },
        ],
      },
    ]);
    rows()[0]!.click();
    await settle();
    const [grid, ruler] = rows().slice(1);
    grid!.click();
    await settle();
    expect(grid!.getAttribute("aria-checked")).toBe("true");
    ruler!.click();
    await settle();
    expect(ko).toHaveBeenCalledTimes(1);
    expect(ruler!.getAttribute("aria-checked")).toBe("false");
    expect(handle.closed).toBe(false);
  });

  it("Esc chiude e rende il fuoco al ≡", () => {
    const closed = vi.fn();
    const { at } = open([oggetto()], { onClose: closed });
    key(document.activeElement!, "Escape");
    expect(document.querySelector(".draw-menu-foglio")).toBeNull();
    expect(closed).toHaveBeenCalledExactlyOnceWith(false);
    expect(document.activeElement).toBe(at);
  });

  it("un gesto fuori chiude e lo dice a chi l'ha aperto", () => {
    const closed = vi.fn();
    open([oggetto()], { onClose: closed });
    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(document.querySelector(".draw-menu-foglio")).toBeNull();
    expect(closed).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("un gruppo che prepara le voci quando serve mostra «›» e le voci arrivano all'apertura", async () => {
    open([{ label: "Pigro", items: async () => [{ label: "Arrivata", run: vi.fn() }] }]);
    expect(rows()[0]!.querySelector(".svz-sub")!.textContent).toBe("›");
    rows()[0]!.click();
    await settle();
    expect(names()).toContain("Arrivata");
  });

  it("il secondo piano non è più alto della tavola meno 24 px", async () => {
    open([oggetto()], { maxHeight: () => 200 });
    rows()[0]!.click();
    await settle();
    expect(surface().style.maxHeight).toBe("200px");
  });

  it("chiudere la vita di chi l'ha aperto chiude il foglio", () => {
    const { handle, life } = open([oggetto()]);
    life.close();
    expect(handle.closed).toBe(true);
    expect(document.querySelector(".draw-menu-foglio")).toBeNull();
  });

  it("300 voci si aprono con una riga di DOM ciascuna e nient'altro", async () => {
    const many: MenuItem[] = Array.from({ length: 10 }, (_, g) => ({
      label: `Gruppo ${g}`,
      items: Array.from({ length: 30 }, (_, i) => ({ label: `Voce ${g}.${i}`, run: vi.fn() })),
    }));
    open(many);
    expect(rows().map((row) => row.querySelector(".svz-sub")!.textContent)).toEqual(Array(10).fill("30 ›"));
    rows()[3]!.click();
    await settle();
    expect(rows()).toHaveLength(31);
  });
});
