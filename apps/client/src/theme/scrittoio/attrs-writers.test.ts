// Gli attributi che la pelle veste sugli editor d'ufficio hanno chi li scrive:
// una regola su un attributo che nessuno mette è uno stato che non si vede mai.
import { describe, expect, it } from "vitest";
import { DX_ATTR } from "../../editors/documenti/attrs";
import { XL_ATTR } from "../../editors/grid/attrs-xlsx";

/// Gli attributi della barra d'ufficio, che la pelle veste (`data-*`).
const OF_ATTR = { ctx: 1, tight: 1, slim: 1, off: 1, nocol: 1, quiet: 1, on: 1, none: 1, gone: 1 };

/// Il codice di produzione delle tre cartelle, senza i file che dichiarano gli
/// attributi.
const SOURCES = import.meta.glob<string>(
  [
    "../../kit/office-bar/**/*.ts",
    "../../editors/documenti/**/*.ts",
    "../../editors/grid/**/*.ts",
    "!**/*.test.ts",
    "!**/attrs.ts",
    "!**/attrs-xlsx.ts",
  ],
  { query: "?raw", import: "default", eager: true },
);

function sources(dir: string): string {
  const files = Object.entries(SOURCES).filter(([path]) => path.startsWith(`../../${dir}/`));
  expect(files.length).toBeGreaterThan(0);
  return files.map(([, text]) => text).join("\n");
}

const kebab = (name: string): string => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

describe("gli attributi della pelle d'ufficio", () => {
  it.each([
    ["OF_ATTR", OF_ATTR, "kit/office-bar"],
    ["DX_ATTR", DX_ATTR, "editors/documenti"],
    ["XL_ATTR", XL_ATTR, "editors/grid"],
  ] as const)("%s: ognuno ha chi lo scrive", (constant, attrs, dir) => {
    const text = sources(dir);
    const unwritten = Object.keys(attrs).filter((key) =>
      !new RegExp(`\\b${constant}\\.${key}\\b|dataset\\.${key}\\b|data-${kebab(key)}\\b`).test(text));
    expect(unwritten).toEqual([]);
  });
});
