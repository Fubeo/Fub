import { describe, expect, it } from "vitest";
import { RangeSurface, type RangeSessionPort } from "./range-surface";
import { operationFromText } from "./text-operation";

/// Una sessione che tiene il testo coi suoi terminatori e accetta tutto.
function session(text: string): { port: RangeSessionPort; text: () => string } {
  let current = text;
  return {
    text: () => current,
    port: {
      text: () => current,
      attachSurface: () => () => undefined,
      acceptSurfaceChange: (_id, change) => {
        current = change.text;
        return { kind: "accepted" };
      },
    },
  };
}

function write(source: string, change: (slice: string) => string): string {
  const doc = session(source);
  const surface = RangeSurface.open(doc.port, { id: "r", anchor: { kind: "heading", heading: "B" } })!;
  const before = surface.text();
  const after = change(before);
  expect(surface.write({ text: after, operation: operationFromText(before, after) })).toEqual({ kind: "accepted" });
  return doc.text();
}

describe("una battuta in un tratto lascia i terminatori della nota", () => {
  it("con le righe CRLF, anche dove si toglie o si aggiunge un a capo", () => {
    const source = "# A\r\n\r\nUno.\r\n\r\n# B\r\n\r\nDue.\r\nTre.\r\n\r\n# C\r\n\r\nFine.\r\n";
    expect(write(source, (slice) => slice.replace("Tre", "Tré"))).toBe(source.replace("Tre", "Tré"));
    expect(write(source, (slice) => slice.replace("Due.\n", "Due. "))).toBe(source.replace("Due.\r\n", "Due. "));
    expect(write(source, (slice) => slice.replace("Due.", "Due.\nPoi."))).toBe(source.replace("Due.", "Due.\r\nPoi."));
  });

  it("con terminatori misti tocca soltanto il punto scritto", () => {
    const source = "# A\r\n\nUno.\r\n# B\n\r\nDue.\rTre.\r\n\r\n# C\n";
    expect(write(source, (slice) => slice.replace("Tre", "Tré"))).toBe(source.replace("Tre", "Tré"));
  });
});
