/** Gli attributi che `skin/ufficio.css` veste sul vassoio comune: chi li scrive usa queste costanti. */
export const OF_ATTR = {
  ctx: "ctx",
  tight: "tight",
  slim: "slim",
  off: "off",
  nocol: "nocol",
  quiet: "quiet",
  on: "on",
  none: "none",
  gone: "gone",
} as const;

export type OfAttrName = (typeof OF_ATTR)[keyof typeof OF_ATTR];
