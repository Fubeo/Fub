// @vitest-environment happy-dom
//
// Il menu dei blocchi da inserire («+ Inserisci»), come il `.m` del prototipo:
// i titoli delle sezioni, la spiegazione sotto il nome anche accanto alla
// sintassi, e la nota del piede che dice da dove vengono le voci.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeContextMenu, showContextMenu, type MenuItem } from "./menu";

const items: MenuItem[] = [
  { label: "Testo", icon: "type", description: "Un paragrafo.", group: "Testo", heading: true, run: () => {} },
  { label: "Titolo 1", icon: "type", description: "Il titolo più grande.", hint: "#", group: "Testo", run: () => {} },
  { label: "Elenco puntato", icon: "list", description: "Un elenco.", hint: "-", group: "Elenchi", heading: true, run: () => {} },
];

function open(options: Parameters<typeof showContextMenu>[2]): HTMLElement {
  const trigger = document.createElement("button");
  document.body.append(trigger);
  showContextMenu(trigger, items, options);
  return document.getElementById("context-menu")!;
}

describe("il menu dei blocchi", () => {
  beforeEach(() => document.body.replaceChildren());
  afterEach(() => closeContextMenu());

  it("mostra i titoli, la spiegazione accanto alla sintassi e la nota del piede", () => {
    const menu = open({ field: "Cerca un blocco…", tiles: true, note: "Gli stessi blocchi del «/»." });
    expect(menu.classList.contains("menu-tiles")).toBe(true);
    expect([...menu.querySelectorAll(".menu-group-label")].map((n) => n.textContent)).toEqual(["Testo", "Elenchi"]);
    const notes = [...menu.querySelectorAll(".menu-description")];
    expect(notes).toHaveLength(3);
    // Nessuna spiegazione è nascosta a chi guarda, nemmeno quella con la sintassi.
    expect(notes.filter((n) => n.classList.contains("menu-quiet"))).toHaveLength(0);
    expect(notes.every((n) => n.parentElement?.classList.contains("menu-text"))).toBe(true);
    const foot = menu.querySelector(".menu-foot")!;
    expect(foot.textContent).toBe("Gli stessi blocchi del «/».");
    // La nota si sente anche ascoltando.
    expect(foot.getAttribute("aria-hidden")).toBeNull();
  });

  it("senza `tiles` la spiegazione accanto a una scorciatoia resta per chi ascolta", () => {
    const menu = open({ field: "Cerca" });
    expect(menu.classList.contains("menu-tiles")).toBe(false);
    expect(menu.querySelectorAll(".menu-description.menu-quiet")).toHaveLength(2);
    expect(menu.querySelector(".menu-foot")).toBeNull();
  });
});
