// I pannelli dell'ispettore (T29).
import type { DocumentiPart } from "./types";

export const side: DocumentiPart = async () => {
  const part = await import("../../documenti/side");
  return { name: "side", paneOnly: true, mount: (ctx) => part.mount(ctx) };
};
