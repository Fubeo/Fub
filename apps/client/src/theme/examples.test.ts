// @vitest-environment happy-dom
//
// **Gli esempi per chi scrive un tema** (`theme/author/examples/`): la pelle
// sopra la serie e i soli colori passano dal cancello della cartella e si
// montano, in ogni luce e a ogni contrasto. Ciò che non nominano resta di
// serie. L'installazione delle stesse cartelle si prova nell'host
// (`crates/fub-host/tests/themes/esempi.rs`).
import { beforeEach, describe, expect, it } from "vitest";

import colorsManifest from "../../theme/author/examples/colors/manifest.json";
import colorsDark from "../../theme/author/examples/colors/sheet-dark.css?raw";
import colorsLight from "../../theme/author/examples/colors/sheet-light.css?raw";
import skinManifest from "../../theme/author/examples/skin/manifest.json";
import skinCss from "../../theme/author/examples/skin/skin.css?raw";
import type { ThemeFolderCheck } from "../host/contract";
import { mountedCss, mountedLayers, mountThemeBundle, validateThemeBundle, type ThemeBundleManifest } from "./loader";
import { SCRITTOIO_SERIES } from "./scrittoio/series";
import { vetThemeFolder } from "./theme";

const LIGHTS = ["light", "dark"] as const;
const CONTRASTS = ["normal", "high"] as const;
const SKIN = { ...skinManifest, motion: ["opacity", "transform"] } as ThemeBundleManifest;
const COLORS = { ...colorsManifest, motion: ["opacity", "transform"] } as ThemeBundleManifest;
const SHEETS = { light: colorsLight, dark: colorsDark };
const inherited = { skin: SCRITTOIO_SERIES.skin };

type Ready = Extract<ThemeFolderCheck, { outcome: "ready" }>;

/** La cartella come la consegna l'host. */
function folder(manifest: ThemeBundleManifest, skin: string | null, sheets: Partial<Record<"light" | "dark", string>>): Ready {
  return {
    outcome: "ready",
    folder: "/temi/esempio",
    manifest: manifest as Ready["manifest"],
    skin,
    assets: {},
    lights: LIGHTS.map((light) => ({ light, sheet: sheets[light] ?? null, named: [] })),
    digest: "sha256:aa",
  };
}

beforeEach(() => {
  document.adoptedStyleSheets = [];
  document.body.innerHTML = "";
});

describe("gli esempi per chi scrive un tema", () => {
  it("passano dal cancello della cartella", () => {
    expect(vetThemeFolder(folder(SKIN, skinCss, {}))).toEqual([]);
    expect(vetThemeFolder(folder(COLORS, null, SHEETS))).toEqual([]);
  });

  it("la pelle è di circa cento righe, e sta sopra quella di serie a ogni luce e contrasto", () => {
    expect(skinCss.trimEnd().split("\n").length).toBeLessThanOrEqual(110);
    for (const light of LIGHTS) {
      for (const contrast of CONTRASTS) {
        const sheet = SCRITTOIO_SERIES.sheet(light, contrast);
        expect(mountThemeBundle({ manifest: SKIN, sheet, skin: skinCss, assets: {}, inherited }, light)).toEqual({ mounted: true });
        expect(mountedLayers()).toEqual(["foglio", "pelle", "pelle-tema"]);
        expect(mountedCss("pelle")).toBe(SCRITTOIO_SERIES.skin);
      }
    }
  });

  it("la pelle cambia ciò che nomina, e ciò che non nomina resta di serie", () => {
    const sheet = SCRITTOIO_SERIES.sheet("light", "normal");
    const html = '<button class="kit-button">a</button><div class="tree-row">b</div><div class="kit-switch">c</div>';
    const look = (selector: string) => {
      const style = getComputedStyle(document.body.querySelector(selector)!);
      return { radius: style.borderTopLeftRadius, display: style.display, width: style.width, background: style.backgroundColor };
    };
    document.body.innerHTML = html;
    mountThemeBundle({ manifest: SCRITTOIO_SERIES.manifest, sheet, skin: SCRITTOIO_SERIES.skin, assets: {} }, "light");
    const before = { button: look(".kit-button"), row: look(".tree-row"), other: look(".kit-switch") };

    mountThemeBundle({ manifest: SKIN, sheet, skin: skinCss, assets: {}, inherited }, "light");
    expect(look(".kit-button").radius).toBe("0px");
    expect(look(".tree-row").radius).toBe("0px");
    expect(before.button.radius).not.toBe("0px");
    expect(look(".kit-button").display).toBe(before.button.display);
    expect(look(".kit-switch")).toEqual(before.other);
  });

  it("i soli colori montano il loro foglio e lasciano la pelle alla serie", () => {
    for (const light of LIGHTS) {
      expect(mountThemeBundle({ manifest: COLORS, sheet: SHEETS[light], assets: {}, inherited }, light)).toEqual({ mounted: true });
      expect(mountedLayers()).toEqual(["foglio", "pelle"]);
      expect(mountedCss("foglio")).toBe(SHEETS[light]);
      expect(SHEETS[light]).not.toBe(SCRITTOIO_SERIES.sheet(light, "normal"));
    }
  });

  it("i soli colori portano anche il contrasto alto, e il cancello lo misura", () => {
    const at = colorsLight.indexOf('[data-contrast="high"]');
    expect(at).toBeGreaterThan(0);
    const faded = colorsLight.slice(0, at) + colorsLight.slice(at).replace(/--muted: [^;]+;/, "--muted: #ffffff;");
    expect(validateThemeBundle({ manifest: COLORS, sheet: faded, assets: {}, inherited }, "light")).toContainEqual(
      expect.stringContaining("contrasto: --muted"),
    );
  });
});

describe("un nome sbagliato nella pelle", () => {
  const reasons = (skin: string) =>
    validateThemeBundle({ manifest: SKIN, sheet: SCRITTOIO_SERIES.sheet("light", "normal"), skin, assets: {}, inherited }, "light");

  it("dice riga, nome e quello vicino che esiste", () => {
    expect(reasons(".pill {}\n.kit-buton { color: inherit; }")).toEqual([
      "pelle: selector-hook (2:1): hook .kit-buton non dichiarato, forse .kit-button",
    ]);
  });

  it("senza un nome vicino resta la sola frase", () => {
    expect(reasons(".scritta-mia { color: inherit; }")).toEqual([
      "pelle: selector-hook (1:1): hook .scritta-mia non dichiarato",
    ]);
  });
});
