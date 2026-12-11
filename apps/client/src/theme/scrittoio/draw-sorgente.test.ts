// La Sorgente del disegno veste il testo come `.svs` del simulatore: foglio e
// margine su `--sheet-2`, 12.5px su 20px, la riga dell'errore accesa, l'icona
// di 14 px. Il sanitizzatore del caricamento scarta in silenzio una regola con
// una classe non dichiarata: questo test fa cadere la regola se succede.
import { describe, expect, it } from "vitest";
import { sanitizeThemeCss, type ThemeCssPolicy } from "../../ui/sanitize-css";
import { THEME_2_PROFILE } from "./profile";
import skin from "./skin.css?raw";
import structure from "./structure.css?raw";

const POLICY: ThemeCssPolicy = {
  kind: "skin",
  assetNamespace: "",
  allowedHooks: THEME_2_PROFILE.hooks,
  requiredRoles: THEME_2_PROFILE.requiredRoles,
  vocabulary: THEME_2_PROFILE.vocabulary,
  gate: THEME_2_PROFILE.gate,
};

describe("la Sorgente del disegno passa il sanitizzatore della pelle", () => {
  const sanificato = sanitizeThemeCss(skin, POLICY);

  it("il foglio della Sorgente è --sheet-2, margine compreso", () => {
    expect(sanificato).toMatch(/\.vector-source \.cm-editor\s*\{[^}]*background-color:\s*transparent/);
    expect(sanificato).toMatch(/\.vector-source \.cm-editor \.cm-scroller \.cm-gutters\s*\{[^}]*background-color:\s*var\(--sheet-2\)/);
  });

  it("testo e numeri hanno 12.5px su 20px, come .svs-hl", () => {
    expect(sanificato).toMatch(/\.vector-source \.cm-editor \.cm-content\s*\{[^}]*font-size:\s*12\.5px;[^}]*line-height:\s*20px/);
    expect(sanificato).toMatch(/\.vector-source \.cm-editor \.cm-scroller \.cm-gutters\s*\{[^}]*font-size:\s*12\.5px;[^}]*line-height:\s*20px/);
  });

  it("la riga dell'errore è accesa nel testo e nel margine", () => {
    expect(sanificato).toMatch(/\.fub-src-error-line\s*\{[^}]*var\(--del-wash\)/);
    expect(sanificato).toMatch(/\.cm-gutterElement\.fub-src-error\s*\{[^}]*color:\s*var\(--danger\);[^}]*font-weight:\s*600/);
  });

  it("i colori della sintassi SVG restano", () => {
    expect(sanificato).toMatch(/\.fub-syn-xml-tag\s*\{[^}]*var\(--g2\)/);
    expect(sanificato).toMatch(/\.fub-syn-xml-invalid\s*\{[^}]*var\(--danger\)/);
  });

  it("l'icona della riga d'errore è di 14 px", () => {
    expect(sanificato).toMatch(/\.vector-source-error-icon > svg\s*\{[^}]*width:\s*14px;[^}]*height:\s*14px/);
    expect(structure).toMatch(/\.vector-source-error-icon\s*\{[^}]*display:\s*flex/);
  });

  it("senza vassoio il riquadro si stacca di 6 px dalla banda", () => {
    expect(sanificato).toMatch(/\.vector-source\s*\{[^}]*margin:\s*6px 12px 12px/);
  });
});
