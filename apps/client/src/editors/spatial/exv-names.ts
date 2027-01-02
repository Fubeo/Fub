// Come si chiama un elemento di Excalidraw nella barra, nei passi e nei riquadri.
import { t } from "../../i18n/strings";
import { innerOf, type ById } from "./exv-geom";
import type { ExvElement } from "./exv-scene";

/** Il tipo di un elemento, detto a parole (`exvKindOf`). */
export const exvKindName = (e: ExvElement): string => (KIND[e.type] ? t(KIND[e.type]) : e.type);

/** Il nome di un elemento nella barra e nei passi (`exvName`). */
export function exvName(e: ExvElement, by: ById): string {
  const clean = (s: unknown): string => String(s ?? "").replace(/\s+/g, " ").trim();
  if (e.type === "text") return clean(e.originalText ?? e.text) || t("exv.kind.empty-text");
  const inner = innerOf(by, e)[0];
  if (inner) return clean(inner.originalText ?? inner.text);
  if (typeof e["name"] === "string" && e["name"]) return e["name"];
  return exvKindName(e);
}
const KIND: Readonly<Record<string, Parameters<typeof t>[0]>> = {
  rectangle: "exv.kind.rectangle",
  diamond: "exv.kind.diamond",
  ellipse: "exv.kind.ellipse",
  arrow: "exv.kind.arrow",
  line: "exv.kind.line",
  freedraw: "exv.kind.freedraw",
  text: "exv.kind.text",
  image: "exv.image",
  frame: "exv.frame",
  magicframe: "exv.frame",
  embeddable: "exv.embed",
  iframe: "exv.embed",
};
