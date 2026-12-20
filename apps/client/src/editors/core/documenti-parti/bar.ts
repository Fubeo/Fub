// Il vassoio (T27).
import type { DocumentiPart } from "./types";

export const bar: DocumentiPart = async () => {
  const part = await import("../../documenti/bar");
  return { name: "bar", mount: (ctx) => part.mount(ctx) };
};
