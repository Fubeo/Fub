// La riga «Trova e sostituisci» (T27).
import type { DocumentiPart } from "./types";

export const find: DocumentiPart = async () => {
  const part = await import("../../documenti/bar/find");
  return { name: "find", mount: (ctx) => part.mount(ctx) };
};
