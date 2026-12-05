// Un tipo di proprietà ha un nome solo in tutta l'interfaccia (UX-615): il
// pannello Proprietà e il menu Tipo della testata (`typeName`), il menu Tipo
// della colonna di una Base e il catalogo della shell dicono lo stesso nome,
// quello della tavola del core (`fub_features::property_kinds`), che arriva
// qui generato (`catalog-{it,en}-tipi.ts`). Il dialogo «Dichiara tipo
// proprietà» prende i nomi dalla stessa tavola, in Rust: lo prova
// `crates/fub-features/tests/property_kind_names.rs`, e il file generato
// stantio fa rosso `crates/fub-features/tests/ts_property_kinds.rs`.
import { describe, expect, it, vi } from "vitest";
import type { PropertyType } from "../host/enums.generated";
import { columnKind, columnMenu, type ColumnEntry, type ColumnMenuModel } from "../editors/base/column-menu";
import type { BasePlan } from "../editors/base/data";
import { MENU_TYPES } from "../editors/text/profiles/markdown/page/properties/kind";
import { typeName } from "../editors/text/profiles/markdown/page/properties/values";
import { EN_TIPI } from "./catalog-en-tipi";
import { IT_TIPI } from "./catalog-it-tipi";
import { catalogFor, t } from "./strings";

/// Ogni tipo del contratto: il `Record` non compila se ne manca uno.
const EVERY: Record<PropertyType, true> = {
  text: true, number: true, select: true, status: true, checkbox: true, date: true,
  date_time: true, list: true, tags: true, people: true, relation: true, url: true,
};
const KINDS = Object.keys(EVERY) as PropertyType[];

/// I nomi del prototipo approvato della cornice (`TYPES` nell'editor); «Data e
/// ora» ed «Elenco», che il prototipo non nomina, sono quelli della testata.
const PROTOTYPE: Record<PropertyType, string> = {
  text: "Testo", number: "Numero", select: "Selezione", status: "Stato", checkbox: "Casella",
  date: "Data", date_time: "Data e ora", list: "Elenco", tags: "Etichette", people: "Persone",
  relation: "Relazione", url: "URL",
};

const plan: BasePlan = {
  view: "Tabella", viewType: "table", columns: ["valore"], columnLabels: {},
  requiredProps: [], allProperties: false, group: null, limit: null, map: null, createDefaults: {}, createFolder: null,
  filters: "all", sort: [], order: ["valore"], summaries: [], dateKey: null, startKey: null, endKey: null,
  relations: [], linkedProps: [],
};

/// Il nome che il menu Tipo della colonna di una Base dà a `kind`.
function baseName(kind: PropertyType): string {
  const model: ColumnMenuModel = {
    plan, column: "valore", label: "valore", kind: columnKind([], "valore"),
    grouping: null, regroupable: true, lock: null, busy: false, readOnly: false,
  };
  const entries = columnMenu(model, { write: vi.fn(), rename: vi.fn(), setType: vi.fn(), copy: vi.fn() });
  const types: readonly ColumnEntry[] = entries.find((entry) => entry.id === "base.column.type")?.items ?? [];
  const entry = types.find((each) => each.id === `base.column.type.${kind}`);
  if (!entry) throw new Error(`il menu della colonna non offre ${kind}`);
  return entry.label;
}

describe("un tipo di proprietà ha un nome solo", () => {
  it.each(KINDS)("%s: lo stesso nome nel pannello, nella testata, nella Base e nel catalogo", (kind) => {
    const name = PROTOTYPE[kind];
    expect(IT_TIPI[`property.kind.${kind}`]).toBe(name);
    expect(t(`property.kind.${kind}`)).toBe(name);
    expect(typeName(kind)).toBe(name);
    expect(baseName(kind)).toBe(name);
  });

  it("l'inglese del catalogo è quello della tavola, per ogni tipo", () => {
    const en = catalogFor("en");
    for (const kind of KINDS) {
      expect(EN_TIPI[`property.kind.${kind}`], kind).toBeTruthy();
      expect(en[`property.kind.${kind}`], kind).toBe(EN_TIPI[`property.kind.${kind}`]);
    }
  });

  it("il menu Tipo della testata offre ogni tipo, una volta", () => {
    expect([...MENU_TYPES].sort()).toEqual([...KINDS].sort());
  });

  it("nessun nome è l'id scritto nel file", () => {
    for (const kind of KINDS) {
      expect(typeName(kind)).not.toBe(kind);
      expect(typeName(kind)).not.toContain("_");
    }
  });
});
