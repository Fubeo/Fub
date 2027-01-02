// Il valore di una proprietà letto dall'indice, detto come sta scritto in una
// nota.
//
// L'indice risponde con un `PropertyValue` del contratto (`fub_abi::model::
// property`): `{ kind, value }`, con le date scomposte e i link già letti. Chi
// lo mostra (l'icona nell'albero, la scheda di un link, il frontespizio del
// PDF, gli alias del lanciatore) lavora invece su testi, numeri e liste: qui
// si passa dagli uni agli altri, in un posto solo.

const two = (n: number): string => String(n).padStart(2, "0");
const whole = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n);

function dateText(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const { year, month, day, time } = value as Record<string, unknown>;
  if (!whole(year) || !whole(month) || !whole(day)) return null;
  const date = `${String(year).padStart(4, "0")}-${two(month)}-${two(day)}`;
  if (!time || typeof time !== "object") return date;
  const { hour, minute, second, offset_minutes: offset } = time as Record<string, unknown>;
  if (!whole(hour) || !whole(minute)) return date;
  const size = whole(offset) ? Math.abs(offset) : 0;
  const zone = !whole(offset) ? "" : offset === 0 ? "Z" : `${offset < 0 ? "-" : "+"}${two(Math.floor(size / 60))}:${two(size % 60)}`;
  return `${date}T${two(hour)}:${two(minute)}${whole(second) && second > 0 ? `:${two(second)}` : ""}${zone}`;
}

function linkText(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const target = value as { kind?: unknown; value?: unknown };
  if (target.kind !== "wiki") return typeof target.value === "string" ? target.value : null;
  if (!target.value || typeof target.value !== "object") return null;
  const { page, heading, block } = target.value as Record<string, unknown>;
  if (typeof page !== "string") return null;
  const place = typeof block === "string" && block ? `#^${block}` : typeof heading === "string" && heading ? `#${heading}` : "";
  return `[[${page}${place}]]`;
}

/// Il valore semplice di una proprietà: un testo, un numero, un booleano, una
/// lista di questi, o `null` se è vuota. Una data torna in ISO-8601, un link
/// torna `[[Pagina]]`. Ciò che l'indice non ha normalizzato resta com'è, e un
/// valore già semplice passa intatto.
export function plainProperty(read: unknown): unknown {
  if (read === undefined) return null;
  if (!read || typeof read !== "object" || Array.isArray(read)) return read;
  const { kind, value } = read as { kind?: unknown; value?: unknown };
  switch (kind) {
    case "text":
    case "number":
    case "bool":
    case "unknown":
      return value;
    case "empty":
      return null;
    case "date":
      return dateText(value);
    case "link":
      return linkText(value);
    case "list":
      return Array.isArray(value) ? value.map(plainProperty) : null;
    default:
      return read;
  }
}

/// Le proprietà nell'ordine in cui la nota le scrive: l'indice le tiene per
/// nome, ma «le prime quattro» sono le prime del file. Una chiave che il
/// sorgente non mostra a prima vista resta in coda, nell'ordine dell'indice.
export function propertiesInFileOrder<T extends { readonly key: string }>(properties: readonly T[], source: string): T[] {
  const lines = source.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/);
  if (lines[0]?.trimEnd() !== "---") return [...properties];
  const place = new Map<string, number>();
  for (let i = 1; i < lines.length && !/^(?:---|\.\.\.)\s*$/.test(lines[i]!); i++) {
    const key = /^(?:"([^"]+)"|'([^']+)'|([^\s#'"\-][^:]*?|-[^\s:][^:]*?))\s*:(?:\s|$)/.exec(lines[i]!);
    const name = key?.[1] ?? key?.[2] ?? key?.[3];
    if (name !== undefined && !place.has(name)) place.set(name, i);
  }
  const at = (key: string) => place.get(key) ?? Infinity;
  return [...properties].sort((a, b) => (at(a.key) === at(b.key) ? 0 : at(a.key) - at(b.key)));
}
