// Il correttore (T31), col dizionario del vault aperto.
import type { DocumentiPart } from "./types";

export const proof: DocumentiPart = async ({ notify }) => {
  const [part, { proofPorts }, { openVaultRoot }] = await Promise.all([
    import("../../documenti/proof"),
    import("../proof-host"),
    import("../../../state/store"),
  ]);
  return {
    name: "proof",
    mount: (ctx) => part.mount(ctx, { ports: proofPorts(openVaultRoot()), ...(notify ? { notify } : {}) }),
  };
};
