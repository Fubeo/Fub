// Scrivere e scegliere (T24).
import type { DocumentiPart } from "./types";

export const input: DocumentiPart = async ({ ports }) => {
  const part = await import("../../documenti/input");
  return { name: "input", mount: (ctx) => part.mount(ctx, ports) };
};
