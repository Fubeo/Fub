// L'inchiostro nel documento (T30).
import type { DocumentiPart } from "./types";

export const ink: DocumentiPart = async ({ notify }) => {
  const part = await import("../../documenti/ink");
  return { name: "ink", mount: (ctx) => part.mount(ctx, { notify: (message, tone) => notify?.(message, tone) }) };
};
