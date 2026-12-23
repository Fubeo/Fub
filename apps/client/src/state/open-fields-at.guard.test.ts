// Il presidio di `at` (`open-fields.ts`): un campo che tiene del testo dice dove
// sta. Chi non lo dice non ferma la chiusura della sua scheda, e il testo si
// perderebbe in silenzio. I sorgenti si leggono con `import.meta.glob` di Vite e
// si analizzano col compilatore TypeScript.
import ts from "typescript";
import { expect, it } from "vitest";

const SOURCES = import.meta.glob<string>(["../**/*.ts", "!../**/*.test.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
});

/// Le Impostazioni tengono il testo fuori dalla pagina, anche a linguetta chiusa.
const KEEPS_ITS_TEXT = "../panels/settings-held.ts";

/// Le dichiarazioni di `source` senza `at`, per riga.
function without(name: string, source: string): string[] {
  if (!source.includes("declareField(")) return [];
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
  const missing: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "declareField") {
      const field = node.arguments[0];
      const says = field && ts.isObjectLiteralExpression(field) && field.properties.some((each) => each.name?.getText(file) === "at");
      if (!says) missing.push(`${name}:${file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return missing;
}

it("ogni campo dichiarato dice dove sta, tranne le Impostazioni", () => {
  const missing = Object.entries(SOURCES).flatMap(([name, source]) => without(name, source));
  expect(missing.filter((each) => !each.startsWith(KEEPS_ITS_TEXT))).toEqual([]);
  expect(without("prova.ts", "declareField({ name: () => '', holds: () => true })")).toEqual(["prova.ts:1"]);
});
