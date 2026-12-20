// I modi, lo zoom e la notte della carta (T28).
import type { DocumentiPart } from "./types";

export const views: DocumentiPart = async () => {
  const part = await import("../../documenti/views");
  return { name: "views", mount: (ctx) => part.mount(ctx) };
};
