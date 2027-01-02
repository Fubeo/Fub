import { describe, expect, it, vi } from "vitest";

import type { TauriInvoke } from "../editors/media/transport";
import { ARTIFACT_HEADER, printArtifact, saveArtifact } from "./artifact-transport";

describe("un artefatto verso il sistema", () => {
  it("manda i byte come corpo, il nome e il tipo nell'intestazione", async () => {
    const invoke = vi.fn(async () => ({ status: "cancelled" }));
    const bytes = new Uint8Array([0, 255, 37]);
    await expect(saveArtifact(invoke as unknown as TauriInvoke, "Città 1.pdf", "application/pdf", bytes))
      .resolves.toEqual({ status: "cancelled" });
    const [command, body, options] = invoke.mock.calls[0] as unknown as [string, unknown, { headers: Record<string, string> }];
    expect(command).toBe("save_artifact");
    expect(body).toBe(bytes);
    await printArtifact(invoke as unknown as TauriInvoke, "Città 1.pdf", "application/pdf", bytes);
    expect(invoke.mock.calls[1]).toEqual(["print_artifact", bytes, options]);
    const raw = options.headers[ARTIFACT_HEADER]!;
    expect(raw).toMatch(/^[\x21-\x7e]+$/);
    expect(JSON.parse(decodeURIComponent(raw))).toEqual({ suggested_name: "Città 1.pdf", media_type: "application/pdf" });
  });
});
