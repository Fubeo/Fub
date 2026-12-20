// Gli stati del file (T25): l'apertura, il file rovinato, la sola lettura, le parti conservate.
import type { DocumentiPart } from "./types";

export const states: DocumentiPart = async ({ openDocument }, { sessions }) => {
  const part = await import("../../documenti/states");
  // Le fasce delle parti conservate già lette, per tutti i riquadri.
  const dismissed = new Set<string>();
  return {
    name: "states",
    mount: (ctx) => part.mount(ctx, { createCopy: (id, bytes) => sessions.createCopy(id, bytes), dismissed, ...(openDocument ? { openCopy: openDocument } : {}) }),
  };
};
