// @vitest-environment happy-dom
//
// **I nomi che un tema può ridisegnare** (PA T40). Un tema ridisegna per nome
// le icone che ci sono: la serie di `ui/icons.ts` e quelle che i moduli
// registrano quando si montano. L'elenco sta in
// `theme/author/icon-names.json`, e il README del kit autore lo riporta
// (`npm run theme:generate`). Questa prova monta ogni registrazione, chiede i
// nomi a `iconNames()` e pretende che l'elenco sia quello: un'icona nuova, o
// rinominata, non cambia in silenzio ciò che i temi possono ridisegnare.
import { afterEach, describe, expect, it } from "vitest";

import names from "../../theme/author/icon-names.json";
import { iconNames } from "./icons";
import { openLifetime } from "./lifetime";
import { THEME_ICON_LIMITS, themeIconFault } from "../rules/mirrored";
import { mountFrameIcons } from "../shells/scrittoio/icons";
import { ensureDrawIcons } from "../editors/spatial/icons";
import { ensureCanvasIcons } from "../editors/canvas/chrome/icons";
import { useRichIcons } from "../editors/rich/icons";
import { useMediaIcons } from "../editors/media/icons";
import { usePdfIcons } from "../editors/pdf/icons";
import { usePenCaseIcons } from "../kit/pen-case/icons";
import { useGrafoIcons } from "../grafo/icons";
import { useBaseIcons } from "../editors/base/icons";
import { useRibbonIcons } from "../editors/grid/comandi/icons";
import { ensureGridSideIcons } from "../editors/grid/riquadri/pannelli";
import { registerFormatIcons } from "../panels/format-bar";
import { createMiniBar } from "../panels/mini-bar";
import { commentIcons } from "../editors/text/profiles/markdown/comments/thread";
import { transclusionIcons } from "../editors/text/profiles/markdown/transclusion";
import { registerMoveIcon } from "../editors/text/profiles/markdown/blocks/move-to";
import { registerBoardIcon } from "../editors/text/profiles/markdown/blocks/to-board";
import { registerDiagramIcons } from "./diagram-menu";
import { registerExportSpaceIcons } from "../export/space";
import { registerExportToolbarIcons } from "../export/toolbar";
import { createColorPicker, type ColorPickerText } from "../kit/color/picker";
import { ensureCalendarIcons } from "./calendar";
import { ensureDeskIcons } from "./desk-board";
import { ensureMarginIcons } from "./margin/render";
import { ensureFloatingBarIcons } from "../kit/floating-bar/icons";
import { mountMarginIcons } from "./margin/icons";
import { registerHistoryIcons } from "./history-icons";
import { useSettingsIcons } from "../panels/settings-icons";
import { ensureOfficeIcons } from "../kit/office-bar/icons";

/// I moduli che chiamano `registerIcon`, e la prova li monta tutti qui sopra.
/// Un modulo nuovo che registra icone va aggiunto alla prova e all'elenco.
const REGISTRARS = [
  "../shells/scrittoio/icons.ts",
  "../shells/scrittoio/sheets/desk.ts",
  "./calendar.ts",
  "./desk-board.ts",
  "./margin/render.ts",
  "./margin/icons.ts",
  "../editors/spatial/icons.ts",
  "../editors/canvas/chrome/icons.ts",
  "../editors/rich/icons.ts",
  "../editors/media/icons.ts",
  "../editors/pdf/icons.ts",
  "../kit/pen-case/icons.ts",
  "../grafo/icons.ts",
  "../editors/base/icons.ts",
  "../editors/grid/comandi/icons.ts",
  "../editors/grid/riquadri/pannelli.ts",
  "../editors/text/profiles/markdown/comments/thread.ts",
  "../editors/text/profiles/markdown/transclusion.ts",
  "../editors/text/profiles/markdown/blocks/move-to.ts",
  "../editors/text/profiles/markdown/blocks/to-board.ts",
  "../editors/text/profiles/markdown/live-cards.ts",
  "../panels/format-bar.ts",
  "../panels/document-head.ts",
  "../panels/mini-bar.ts",
  "../kit/color/picker.ts",
  "../export/space.ts",
  "../export/toolbar.ts",
  "./diagram-menu.ts",
  "./history-icons.ts",
  "../panels/settings-icons.ts",
  "../kit/floating-bar/icons.ts",
  "../kit/office-bar/icons.ts",
];

const sources = import.meta.glob("../**/*.ts", { query: "?raw", import: "default", eager: true }) as Record<
  string,
  string
>;

const TEXT: ColorPickerText = {
  area: "area",
  areaValue: () => "area",
  hue: "hue",
  alpha: "alpha",
  format: "format",
  formats: { hex: "hex", rgb: "rgb", hsl: "hsl", oklch: "oklch" },
  code: "code",
  invalid: "invalid",
  eyedropper: "eyedropper",
  recommended: "recommended",
  documentColors: "documentColors",
  recent: "recent",
  theme: "theme",
  none: "none",
};

const life = openLifetime();
afterEach(() => document.body.replaceChildren());

describe("i nomi che un tema può ridisegnare", () => {
  it("sono quelli dell'elenco del kit autore, con ogni registrazione montata", () => {
    mountFrameIcons(life);
    ensureDrawIcons();
    ensureCanvasIcons();
    life.add(useRichIcons());
    life.add(useMediaIcons());
    life.add(usePdfIcons());
    life.add(usePenCaseIcons());
    life.add(useGrafoIcons());
    life.add(useBaseIcons());
    life.add(useRibbonIcons());
    ensureGridSideIcons();
    life.add(registerFormatIcons());
    life.add(registerHistoryIcons());
    life.add(useSettingsIcons());
    commentIcons();
    createMiniBar({ surface: () => null, writing: () => true, focusPane: () => {}, runCommand: () => {} }).destroy();
    transclusionIcons();
    registerMoveIcon();
    registerBoardIcon();
    registerDiagramIcons();
    registerExportSpaceIcons();
    registerExportToolbarIcons();
    ensureCalendarIcons();
    ensureDeskIcons();
    ensureMarginIcons();
    ensureFloatingBarIcons();
    ensureOfficeIcons();
    mountMarginIcons(life);
    createColorPicker({
      value: "#000000",
      text: TEXT,
      eyedropper: async () => null,
      onChange: () => {},
      lifetime: life,
    });

    const drawn = [...new Set(iconNames())].sort();
    expect(
      drawn,
      `aggiorna theme/author/icon-names.json, poi npm run theme:generate:\n${JSON.stringify(drawn, null, 2)}`,
    ).toEqual(names);
    life.close();
  });

  it("ogni nome si può ridisegnare, e ci stanno tutti in un set", () => {
    for (const name of names) expect(themeIconFault(name, ["M0 0h1"]), name).toBeNull();
    expect(names.length).toBeLessThanOrEqual(THEME_ICON_LIMITS.icons);
  });

  it("chi registra icone è fra i moduli che la prova monta", () => {
    const callers = Object.entries(sources)
      .filter(([path]) => path !== "./icons.ts" && !/\.test\.ts$/.test(path))
      .filter(([, text]) => /\bregisterIcon\(/.test(text))
      .map(([path]) => path)
      .sort();
    expect(callers).toEqual([...REGISTRARS].sort());
  });
});
