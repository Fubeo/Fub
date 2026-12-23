// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { SETTINGS_PAGES } from "../../../../panels/settings-layout";
import { themeSeries } from "../../../../theme/theme";
import { cardFigure, paintFigures } from "./figure";

vi.mock("../../../../state/locale", async (original) => ({
  ...(await original<typeof import("../../../../state/locale")>()),
  systemFirstDayFor: () => "sunday",
  systemHourCycleFor: () => "h12",
}));

/// Le scelte che l'host offre per ogni voce a card (`crates/fub-host/src/settings/`).
const CHOICES: Readonly<Record<string, readonly string[]>> = {
  "appearance.theme": ["", "light", "dark"],
  "appearance.contrast": ["", "normal", "high"],
  "appearance.diagram-style": ["armonia", "acquerello", "aurora", "blueprint", "inchiostro"],
  "appearance.content-look": ["auto", "file", "adattato"],
  "appearance.font": Object.keys(themeSeries().readingFonts),
  "appearance.font-ui": Object.keys(themeSeries().uiFonts!),
  "appearance.font-mono": Object.keys(themeSeries().monoFonts!),
  "appearance.bars": ["light", "marked"],
  "editor.default-mode": ["live_preview", "source", "reading"],
  "editor.live-reveal": ["mai", "elemento", "riga"],
  "editor.properties": ["visible", "hidden", "source"],
  "editor.toolbar": ["compatta", "completa", "nascosta"],
  "editor.link-click": ["apri", "sbircia"],
  "files.startup": ["", "daily", "new", "note"],
  "files.link-style": ["wiki", "markdown"],
  "files.link-format": ["shortest", "relative", "absolute"],
  "properties.date-format": ["iso", "dmy", "mdy", "ymd"],
  "locale.first-day-of-week": ["", "monday", "saturday", "sunday"],
  "locale.hour-cycle": ["", "h23", "h12"],
  "chrome.frame": ["system", "custom"],
};
const CARDS = SETTINGS_PAGES.flatMap((page) => page.sections.flatMap((section) => section.items)).filter((item) => item.form === "cards");
const itemOf = (key: string) => CARDS.find((item) => item.key === key)!;
const draw = (key: string, value: string) => cardFigure(key, itemOf(key).art, itemOf(key).face, value)!;
/// Ciò che si vede di una figura: il disegno e ciò che la pelle legge.
function look(figure: HTMLElement): string {
  return `${figure.className} ${figure.dataset.choice} ${figure.innerHTML}`;
}

describe("le figure delle card", () => {
  it("ogni voce a card della mappa ha una figura piena per ogni scelta", () => {
    expect(CARDS.map((item) => item.key).sort()).toEqual(Object.keys(CHOICES).sort());
    for (const { key } of CARDS) {
      const figures = CHOICES[key]!.map((value) => draw(key, value));
      for (const figure of figures) expect(figure.childElementCount, key).toBeGreaterThan(0);
      expect(new Set(figures.map(look)).size, key).toBe(figures.length);
    }
  });

  it("una voce senza figura non ha neppure il riquadro", () => {
    expect(cardFigure("x", undefined, undefined, "a")).toBeNull();
    expect(cardFigure("x", "tx", "sconosciuta", "a")).toBeNull();
  });

  it("il campione di un carattere è scritto in quel carattere", () => {
    for (const [key, line, fonts] of [
      ["appearance.font", "Le luci arrivano", themeSeries().readingFonts],
      ["appearance.font-ui", "Apri accanto", themeSeries().uiFonts!],
      ["appearance.font-mono", "fn(x) → 0", themeSeries().monoFonts!],
    ] as const) {
      expect(Object.keys(fonts).length).toBeGreaterThan(1);
      for (const [value, family] of Object.entries(fonts)) {
        const figure = draw(key, value);
        expect(figure.textContent).toBe(`Ag${line}`);
        expect(family).not.toBe("");
        expect(figure.style.fontFamily.replace(/["']/g, "")).toBe(family.replace(/["']/g, ""));
      }
    }
  });

  it("la settimana comincia dal giorno scelto, e «come il sistema» da quello del sistema", () => {
    const week = (value: string) => [...draw("locale.first-day-of-week", value).children].map((day) => day.textContent).join("");
    expect(week("monday")).toBe("LMMGVSD");
    expect(week("saturday")).toBe("SDLMMGV");
    expect(week("")).toBe(week("sunday"));
    expect(draw("locale.hour-cycle", "").textContent).toBe("6:30 PM");
    expect(draw("locale.hour-cycle", "h23").textContent).toBe("18:30");
  });

  it("una finestrina mostra la sua scelta, col resto com'è adesso", () => {
    const root = document.createElement("div");
    const values: Record<string, unknown> = { "appearance.theme": "dark", "appearance.contrast": "normal", "appearance.bars": "light" };
    const light = draw("appearance.theme", "light");
    const system = draw("appearance.theme", "");
    const contrast = draw("appearance.contrast", "");
    const bars = draw("appearance.bars", "marked");
    root.append(light, system, contrast, bars);
    paintFigures(root, (key) => values[key]);
    const windows = (figure: HTMLElement) => [...figure.querySelectorAll<HTMLElement>(".pw")].map((win) => `${win.dataset.l} ${win.dataset.c} ${win.dataset.bars}`);
    expect(windows(light)).toEqual(["light normal light"]);
    expect(windows(system)).toEqual(["light normal light", "dark normal light"]);
    expect(windows(contrast)).toEqual(["dark normal light", "dark high light"]);
    expect(windows(bars)).toEqual(["dark normal marked"]);
    values["appearance.bars"] = "marked";
    paintFigures(root, (key) => values[key]);
    expect(windows(light)).toEqual(["light normal marked"]);
  });

  it("il percorso di un link segue il modo di scriverlo", () => {
    const root = document.createElement("div");
    root.append(draw("files.link-format", "absolute"));
    paintFigures(root, () => "wiki");
    expect(root.textContent).toBe("[[Persone/Anna]]");
    paintFigures(root, () => "markdown");
    expect(root.textContent).toBe("[Anna](/Persone/Anna.md)");
  });
});
