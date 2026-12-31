// Le proprietà di una nota come le manda l'indice, nel vault finto: ogni valore
// è un `PropertyValue` del contratto (`fub_abi::model::property`), `{ kind,
// value }`, e le chiavi vanno per nome. Chi legge `m.properties` prova così la
// forma vera, e non una più comoda.
import type { DocumentMatch, PropertyFilter, PropertySelect } from "./contract-query";
import { fakeFrontmatter } from "./fake-note-types";

type Read = { kind: string; value?: unknown };

function textValue(text: string): Read {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (date) return { kind: "date", value: { year: Number(date[1]), month: Number(date[2]), day: Number(date[3]), time: null } };
  const link = /^\[\[([^\[\]#|]*)(?:#(\^)?([^\[\]|]+))?(?:\|[^\[\]]*)?\]\]$/.exec(text);
  if (!link) return { kind: "text", value: text };
  const place = link[3] ?? null;
  const page = { page: link[1]!, heading: link[2] ? null : place, block: link[2] ? place : null };
  return { kind: "link", value: { kind: "wiki", value: page } };
}

function indexValue(value: unknown): Read {
  if (value === null) return { kind: "empty" };
  if (typeof value === "string") return textValue(value);
  if (typeof value === "number") return { kind: "number", value };
  if (typeof value === "boolean") return { kind: "bool", value };
  if (Array.isArray(value)) return { kind: "list", value: value.map(indexValue) };
  return { kind: "unknown", value: value instanceof Map ? Object.fromEntries(value) : value };
}

/// La riga di `doc` nella risposta: con le proprietà chieste, o senza il campo
/// quando non ce n'è nessuna, come lo omette il contratto.
export function fakeDocumentMatch(doc: string, text: string, select: PropertySelect | undefined): DocumentMatch {
  if (!select || select.kind === "none") return { doc };
  const properties = [...fakeFrontmatter(text).fields]
    .filter(([key]) => select.kind === "all" || select.keys.includes(key))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => ({ key, value: indexValue(value) }));
  return properties.length > 0 ? { doc, properties } : { doc };
}

/// Il predicato `property`, per la sola domanda che la shell fa al vault finto:
/// c'è. Le altre lanciano, come ogni foglia che il finto non sa leggere.
export function fakePropertyLeaf(text: string, filter: PropertyFilter): boolean {
  const { op } = filter.test as { op?: string };
  if (op !== "exists") throw new Error(`host fake: non so leggere il confronto ${op}`);
  return fakeFrontmatter(text).fields.has(filter.key);
}
