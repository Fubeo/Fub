// Il presidio del catalogo del disegno. La metà che il compilatore non vede,
// come per il catalogo della shell (`i18n/strings.test.ts`): gli stessi nomi
// fra graffe in ogni lingua, nessuna voce vuota. In più, le chiavi del
// disegno non sono anche della shell: una chiave in due cataloghi si
// tradurrebbe due volte, e una delle due copie sarebbe morta.
import { describe, expect, it } from "vitest";
import { catalogFor as shellCatalogFor } from "../../i18n/strings";
import { drawStrings, plural, t } from "./strings";
import { ARRANGE_IT } from "./strings/arrange";
import { CHROME_IT } from "./strings/chrome";
import { COLONNA_IT, COMPLETO_IT, TEMI_IT } from "./strings/completo";
import { RISORSE_IT } from "./strings/risorse";
import { DESCRIBE_IT } from "./strings/describe";
import { EXPORT_IT } from "./strings/export";
import { LAYERS_IT } from "./strings/layers";
import { PROPERTIES_IT } from "./strings/properties";
import { SELECTION_IT } from "./strings/selection";
import { TOOLS_IT } from "./strings/tools";
import { OPZIONI_CORNICE_IT } from "./strings/cornice/opzioni";
import { SPOSTA_IT } from "./strings/cornice/sposta";
import { VASSOIO_IT } from "./strings/cornice/vassoio";
import { BANDA_IT } from "./strings/cornice/banda";
import { ASTUCCIO_IT } from "./strings/cornice/astuccio";
import { FOGLI_IT } from "./strings/cornice/fogli";
import { MENU_IT } from "./strings/cornice/menu";
import { BARRETTA_IT } from "./strings/cornice/barretta";
import { INVITI_IT } from "./strings/cornice/inviti";
import { BARRA_IT } from "./strings/cornice/barra";
import { COLORE_IT } from "./strings/cornice/colore";
import { RADIALE_IT } from "./strings/cornice/radiale";
import { CARTA_IT } from "./strings/cornice/carta";
import { DESIGN_IT } from "./strings/cornice/design";
import { CASSETTO_IT } from "./strings/cornice/cassetto";

const IT = drawStrings.catalogFor("it");
const EN = drawStrings.catalogFor("en");

/// I nomi fra graffe di un modello, come in `i18n/strings.test.ts`.
function templateArguments(template: string): string[] {
  return [...template.matchAll(/\{\{|\}\}|\{(\w+)\}/g)]
    .map((m) => m[1])
    .filter((n): n is string => n !== undefined)
    .sort();
}

describe("il catalogo del disegno", () => {
  it("ha un inglese suo", () => {
    expect(EN).not.toBe(IT);
    expect(IT["draw.toolbar"]).toBe("Strumenti di disegno");
    expect(EN["draw.toolbar"]).toBe("Drawing tools");
  });

  it("chiede gli stessi argomenti in ogni lingua, chiave per chiave", () => {
    for (const key of Object.keys(IT)) {
      expect(templateArguments(EN[key]!), `«${key}» chiede argomenti diversi in inglese`).toEqual(templateArguments(IT[key]!));
    }
  });

  it("non ha voci vuote", () => {
    for (const key of Object.keys(IT)) {
      expect(IT[key]!.trim(), `«${key}» è vuota in italiano`).not.toBe("");
      expect(EN[key]!.trim(), `«${key}» è vuota in inglese`).not.toBe("");
    }
  });

  it("ha chiavi sue, che la shell non ha", () => {
    const shell = shellCatalogFor("it");
    for (const key of Object.keys(IT)) {
      expect(key.startsWith("draw."), `«${key}» non comincia con draw.`).toBe(true);
      expect(shell[key], `«${key}» sta anche nel catalogo della shell`).toBeUndefined();
    }
  });

  it("non ripete una chiave in due aree di `strings/`", () => {
    // Nel letterale unico il compilatore rifiutava una chiave doppia; con le
    // aree ricomposte per spread l'ultima vincerebbe in silenzio.
    const areas = [
      TOOLS_IT, DESCRIBE_IT, PROPERTIES_IT, EXPORT_IT, ARRANGE_IT, LAYERS_IT, SELECTION_IT, CHROME_IT, COMPLETO_IT, RISORSE_IT, TEMI_IT, COLONNA_IT,
      OPZIONI_CORNICE_IT, SPOSTA_IT, VASSOIO_IT, BANDA_IT, ASTUCCIO_IT, FOGLI_IT, MENU_IT, BARRETTA_IT, INVITI_IT, BARRA_IT, COLORE_IT, RADIALE_IT, CARTA_IT, DESIGN_IT, CASSETTO_IT,
    ];
    const count = areas.reduce((sum: number, area) => sum + Object.keys(area).length, 0);
    expect(count).toBe(Object.keys(IT).length);
  });

  it("risponde con `t` e `plural`", () => {
    expect(t("draw.grouped", { count: 3 })).toBe("Gruppo di 3 oggetti.");
    expect(plural(1, "draw.duplicated.one", "draw.duplicated.other")).not.toContain("{");
  });
});
