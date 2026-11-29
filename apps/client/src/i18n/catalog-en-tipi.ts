// FILE GENERATO — non modificare a mano.
//
// I nomi dei tipi di proprietà in inglese, per il catalogo della shell,
// emessi da `fub_features::property_kinds`
// (crates/fub-features/tests/ts_property_kinds.rs). È la stessa tavola che
// dà i nomi al dialogo «Dichiara tipo proprietà»: un tipo ha un nome solo
// in tutta l'interfaccia. La prosa sulla scelta dei nomi sta in
// `crates/fub-features/src/property_kinds.rs`.
//
// Rigenera con: UPDATE_MIRROR=1 cargo test -p fub-features --test ts_property_kinds

import type { IT_TIPI } from "./catalog-it-tipi";

export const EN_TIPI: Record<keyof typeof IT_TIPI, string> = {
  "property.kind.text": "Text",
  "property.kind.number": "Number",
  "property.kind.select": "Select",
  "property.kind.status": "Status",
  "property.kind.checkbox": "Checkbox",
  "property.kind.date": "Date",
  "property.kind.date_time": "Date and time",
  "property.kind.list": "List",
  "property.kind.tags": "Tags",
  "property.kind.people": "People",
  "property.kind.relation": "Relation",
  "property.kind.url": "URL",
};
