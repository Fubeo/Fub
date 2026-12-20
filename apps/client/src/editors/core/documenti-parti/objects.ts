// Le immagini e le tabelle (T26).
import type { DocumentiPart } from "./types";

export const objects: DocumentiPart = async ({ notify }) => {
  const part = await import("../../documenti/objects");
  return { name: "objects", mount: (ctx) => part.mount(ctx, { notify: (message, tone) => notify?.(message, tone) }) };
};
