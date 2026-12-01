// UX-003: la stessa superficie aveva tre nomi. Il campo della barra diceva
// «Cerca o esegui un comando», il suo suggerimento «Apri il lanciatore», il
// comando e il menu Modifica «Palette dei comandi». Ora ha un nome solo, quello
// che si legge nel campo, e il suo modo dei comandi quello del suo segnaposto.
import { describe, expect, it } from "vitest";
import { catalogFor } from "./strings";

describe.each(["it", "en"])("i nomi del campo centrale (%s)", (language) => {
  const text = catalogFor(language);

  it("il campo, il suo suggerimento e la superficie che apre si chiamano allo stesso modo", () => {
    expect(text["frame.pill.hint"]).toBe(text["frame.pill"]);
    expect(text["launcher.label"]).toBe(text["frame.pill"]);
    expect(text["frame.pill.empty"]).toBe(`${text["frame.pill"]}…`);
  });

  it("il modo dei comandi ha il nome del suo segnaposto, nel comando e nel menu", () => {
    const commands = text["launcher.placeholder.commands"]!.replace(/…$/, "");
    expect(text["commands.palette"]).toBe(commands);
    expect(text["menu.edit.palette"]).toBe(`${commands}…`);
  });

  it("nessun nome di dentro arriva a chi legge", () => {
    for (const key of ["frame.pill.hint", "launcher.label", "launcher.modes", "commands.palette", "menu.edit.palette"]) {
      expect(text[key], key).not.toMatch(/lanciatore|launcher|palette/i);
    }
  });
});
