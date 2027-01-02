// @vitest-environment happy-dom
//
// I motivi per cui un tema è rifiutato si leggono nella lingua dell'interfaccia:
// manifest, caratteri, contrasto, foglio e pelle. La lingua qui è quella vera
// del catalogo (il sistema in inglese), senza sostituire `t()`.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { validateThemeBundle, type ThemeBundleManifest } from "./loader";
import { THEME_CONTRAST_PAIRS } from "./contrast-fixture";
import { placeInEnglish } from "./contrast-places";
import { THEME_2_CONTRAST_PAIRS, THEME_2_OPTIONAL_PAIRS } from "./scrittoio/profile";
import { SCRITTOIO_SERIES } from "./scrittoio/series";
import sheetLight from "./scrittoio/sheet-light.css?raw";
import skin from "./scrittoio/skin.css?raw";

let system = "en-US";

beforeEach(() => {
  system = "en-US";
  vi.spyOn(navigator, "language", "get").mockImplementation(() => system);
});
afterEach(() => vi.restoreAllMocks());

const manifest: ThemeBundleManifest = SCRITTOIO_SERIES.manifest;

function reasons(sheet: string, skinText = skin, declared: unknown = manifest): string {
  return validateThemeBundle(
    { manifest: declared as ThemeBundleManifest, sheet, skin: skinText, assets: {} },
    "light",
  ).join("\n");
}

describe("i motivi del rifiuto in inglese", () => {
  it("il manifest e i caratteri", () => {
    expect(reasons(sheetLight, skin, { ...manifest, version: "" })).toContain("manifest: missing version");
    expect(reasons(sheetLight, skin, { ...manifest, fonts: "Carta" })).toContain("fonts: the list of fonts is not a list");
  });

  it("un ruolo che manca e una classe che la pelle non può usare", () => {
    expect(reasons(sheetLight.replace(/--muted: [^;]+;/, ""))).toContain("missing role --muted");
    expect(reasons(sheetLight, `${skin}\n.ui-estraneo { color: var(--text); }`)).toMatch(
      /^skin: selector-hook \(\d+:\d+\): undeclared hook \.ui-estraneo/m,
    );
  });

  it("il contrasto dice dove accade, e perché un colore non si misura", () => {
    const low = reasons(sheetLight.replace(/--muted: [^;]+;/, "--muted: #d4d4da;"));
    expect(low).toMatch(/^contrast: --muted on --sheet is [\d.]+:1, below 4\.5:1 \(the path in the sheet's header\)$/m);
    const alpha = reasons(sheetLight.replace(/--muted: [^;]+;/, "--muted: rgb(1 2 3 / 0.5);"));
    expect(alpha).toContain("has an alpha: compose it on a background first");
    for (const text of [low, alpha]) expect(text).not.toMatch(/contrasto|misurabile|sotto/);
  });

  it("cambiata la lingua, la stessa pelle non ripete i motivi di prima", () => {
    const wrong = `${skin}\n.ui-due-lingue { color: var(--text); }`;
    expect(reasons(sheetLight, wrong)).toContain("undeclared hook .ui-due-lingue");
    system = "it-IT";
    expect(reasons(sheetLight, wrong)).toContain("hook .ui-due-lingue non dichiarato");
  });
});

it("ogni coppia di contrasto ha il suo inglese", () => {
  const all = [...THEME_CONTRAST_PAIRS, ...THEME_2_CONTRAST_PAIRS, ...THEME_2_OPTIONAL_PAIRS];
  expect(all.map(([, , , where]) => where).filter((where) => placeInEnglish(where) === null)).toEqual([]);
});
