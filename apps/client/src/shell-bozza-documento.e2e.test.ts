// @vitest-environment happy-dom
// La bozza di un documento di testo che non c'è più: il documento intero sta
// lì, e la shell offre di farne un file nuovo. Prima la bozza restava sul disco
// senza che nessuno lo dicesse, e un file rinato sotto quel nome la riscriveva.
import { describe, expect, it, vi } from "vitest";
import type { FakeHost } from "./host/fake";
import type { KnownVault } from "./host/contract";
import { FIRST_IMPORT_MS } from "./test-wait";
import { settle, start, typeInDocument, useShellHarness, VAULT, waitFor } from "./shell-e2e-support";

// Perché la scatola e i mock stanno qui: `shell-e2e-support.ts`, «Come si usa».
const box = vi.hoisted(() => ({
  host: null as FakeHost | null,
  confirm: true,
  asked: 0,
  known: [] as KnownVault[],
}));

vi.mock("./host/ipc", () => {
  const now = () => {
    if (!box.host) throw new Error("l'host finto non è stato montato");
    return box.host.module;
  };
  return {
    api: new Proxy(
      {},
      {
        get: (_t, name: string) => (...args: unknown[]) =>
          (now().api as unknown as Record<string, (...a: unknown[]) => unknown>)[name](...args),
      },
    ),
    onKernelEvent: (handler: (n: unknown) => void) =>
      now().onKernelEvent(handler as never),
    onClose: (first: () => Promise<boolean>, onFailure: (reason: unknown) => void) => now().onClose(first, onFailure),
    // `finestra` è il manico della titlebar custom (§Fase 1): in test non
    // tocchiamo finestre vere, e i metodi sono tutti no-op o ritornano
    // valori neutri.
    window: {
      minimize: async () => {},
      toggleMaximize: async () => {},
      close: async () => {},
      isMaximized: async () => false,
      setTitle: async () => {},
      onResize: async () => async () => {},
    },
  };
});

vi.mock("./host/dialog", () => ({
  confirm: () => {
    box.asked++;
    return Promise.resolve(box.confirm);
  },
  pickFolder: () => Promise.resolve("/vault"),
  pickFile: () => Promise.resolve(null),
}));

// Il motore dei documenti senza il modulo WebAssembly: il documento è il suo testo.
vi.mock("./editors/documenti/engine/load", async () => {
  const { createFakeDocWorker } = await import("./editors/documenti/engine/fake-worker");
  return { createDocWorkerPort: () => createFakeDocWorker() };
});

useShellHarness(box);

const DOC = "Lettera.docx";
/// Il motore finto legge i byte come testo: l'inizio di uno zip li fa sembrare
/// un pacchetto vero anche in bozza.
const ZIP = "PK\u0003\u0004";
const enc = (text: string) => new TextEncoder().encode(text);
const written = (host: FakeHost, id: string): string | null => {
  const file = host.packages.files.get(id);
  return file ? new TextDecoder().decode(file.bytes) : null;
};
const actions = (label: string) => [...document.querySelectorAll<HTMLButtonElement>(".toast .toast-action")]
  .filter((button) => button.textContent === label);
const toastOffers = () => actions("Ricrea il documento");
const paneOffers = () => [...document.querySelectorAll<HTMLButtonElement>('.sheet-notice[data-notice="removed"] button')]
  .filter((button) => button.textContent === "Ricrea il documento");
const toastText = () => [...document.querySelectorAll(".toast")].map((toast) => toast.textContent).join("\n");

/// La domanda delle bozze, com'è sul disco: il pacchetto in base64 dopo la sua
/// intestazione, e se il documento c'è ancora.
function answerDrafts(host: FakeHost, header = "fub-docx-pacchetto 1"): void {
  const { api } = host.module;
  const { queryIndex, discardDraft } = api;
  api.discardDraft = async (doc, vault) => {
    await discardDraft(doc, vault);
    host.packages.drafts.delete(doc);
    host.packages.drafts.delete(`/vault::${doc}`);
  };
  api.queryIndex = async (query, vault) => {
    const answer = await queryIndex(query, vault);
    if (query.kind !== "drafts") return answer;
    const items = [...host.packages.drafts].map(([key, draft]) => {
      const doc = key.slice(key.lastIndexOf(":") + 1);
      return {
        doc, at: 0, base: null, exists: host.packages.files.has(doc), current: null,
        text: `${header}\n${btoa(String.fromCharCode(...draft.bytes))}`,
      };
    });
    return { kind: "drafts", value: { items, offset: 0, total: items.length } };
  };
}
const packageOf = (bytes: Uint8Array) =>
  ({ format: "docx" as const, bytes: new Uint8Array(bytes), revision: 1, readonly: null, missing: [], lang: null, body_only: false });
/// La porta che crea, senza il freno che tiene fermi i salvataggi.
function creates(host: FakeHost): void {
  host.module.api.writePackage = async (header, bytes) => {
    host.packages.files.set(header.id, packageOf(bytes));
    return { revision: "1" };
  };
}
/// Il rifiuto di un nome occupato, con la classe della shell appena montata:
/// quella dell'host finto è del montaggio prima (`vi.resetModules`).
async function refusesTaken(host: FakeHost): Promise<void> {
  const { DocumentPackageFailure } = await import("./host/contract-documents");
  const { api } = host.module;
  const { writePackage } = api;
  api.writePackage = async (header, bytes) => {
    if (header.create && host.packages.files.has(header.id)) throw new DocumentPackageFailure({ kind: "exists" });
    return await writePackage(header, bytes);
  };
}
const recover = async (): Promise<void> => {
  const { recoverDrafts } = await import("./state/document-controller-save");
  await recoverDrafts();
  await settle();
};
/// Un vault aperto dove è rimasta la bozza di un documento che non c'è.
async function leftBehind(header?: string, text = `${ZIP}lavoro`): Promise<FakeHost> {
  const host = await start(VAULT);
  host.packages.drafts.set(DOC, { base: "1", at: "0", bytes: enc(text) });
  answerDrafts(host, header);
  await recover();
  return host;
}

describe("la bozza di un documento che non c'è più", { timeout: 20_000 }, () => {
  it("all'apertura del vault si offre, e «Ricrea il documento» ne fa un file e toglie la bozza", async () => {
    const host = await leftBehind();
    await waitFor("l'offerta compare", () => toastOffers().length === 1, FIRST_IMPORT_MS);
    expect(toastText()).toContain("«Lettera» non c'è più");
    toastOffers()[0]!.click();
    await waitFor("il documento torna", () => written(host, DOC) === `${ZIP}lavoro`);
    await waitFor("la bozza se ne va", () => host.packages.drafts.size === 0);
    expect(toastOffers()).toHaveLength(0);
  });

  it("chiesta due volte nella stessa apertura, si offre una volta", async () => {
    await leftBehind();
    await waitFor("l'offerta compare", () => toastOffers().length === 1, FIRST_IMPORT_MS);
    await recover();
    expect(toastOffers()).toHaveLength(1);
  });

  it("con un file rinato sotto quel nome fa una copia accanto, e il rinato resta com'è", async () => {
    const host = await leftBehind();
    await waitFor("l'offerta compare", () => toastOffers().length === 1, FIRST_IMPORT_MS);
    host.packages.files.set(DOC, packageOf(enc("rinato")));
    await refusesTaken(host);
    toastOffers()[0]!.click();
    await waitFor("la copia c'è", () => written(host, "Lettera (2).docx") === `${ZIP}lavoro`);
    expect(written(host, DOC)).toBe("rinato");
    await waitFor("dice dov'è", () => toastText().includes("Lettera (2)"));
  });

  it("se il disco rifiuta, la bozza e l'offerta restano, e si riprova", async () => {
    const host = await leftBehind();
    await waitFor("l'offerta compare", () => toastOffers().length === 1, FIRST_IMPORT_MS);
    const repair = host.fault("writePackage", "disco pieno");
    toastOffers()[0]!.click();
    await waitFor("lo dice", () => toastText().includes("disco pieno"));
    expect(host.packages.drafts.size).toBe(1);
    repair();
    toastOffers()[0]!.click();
    await waitFor("il documento torna", () => written(host, DOC) === `${ZIP}lavoro`);
  });

  /// Le bozze non si leggono, finché non si chiama ciò che rende.
  const unreadable = (host: FakeHost): (() => void) => {
    const { api } = host.module;
    const { queryIndex } = api;
    api.queryIndex = async (query, vault) => {
      if (query.kind === "drafts") throw new Error("bozze illeggibili");
      return await queryIndex(query, vault);
    };
    return () => void (api.queryIndex = queryIndex);
  };

  it("«Butta le modifiche» con le bozze che non si leggono lo dice, e l'offerta resta", async () => {
    const host = await leftBehind();
    await waitFor("l'offerta compare", () => toastOffers().length === 1, FIRST_IMPORT_MS);
    const repair = unreadable(host);
    actions("Butta le modifiche")[0]!.click();
    await waitFor("lo dice", () => toastText().includes("bozze illeggibili"));
    expect(toastOffers()).toHaveLength(1);
    repair();
    actions("Butta le modifiche")[0]!.click();
    await waitFor("la bozza se ne va", () => host.packages.drafts.size === 0);
    expect(toastOffers()).toHaveLength(0);
  });

  it("col vault lasciato e le bozze che non si leggono non dice che il lavoro sta solo lì", async () => {
    const host = await leftBehind();
    await waitFor("l'offerta compare", () => toastOffers().length === 1, FIRST_IMPORT_MS);
    unreadable(host);
    const { leaveVaultVisit } = await import("./state/store");
    leaveVaultVisit();
    toastOffers()[0]!.click();
    await waitFor("lo dice", () => toastText().includes("non è più aperto"));
    expect(toastText()).toContain("Se era in bozza");
  });

  it("«Butta le modifiche» chiede conferma: un no le lascia, un sì le toglie", async () => {
    const host = await leftBehind();
    await waitFor("l'offerta compare", () => toastOffers().length === 1, FIRST_IMPORT_MS);
    box.confirm = false;
    try {
      actions("Butta le modifiche")[0]!.click();
      await settle(20);
      expect(host.packages.drafts.size).toBe(1);
      expect(toastOffers()).toHaveLength(1);
    } finally {
      box.confirm = true;
    }
    actions("Butta le modifiche")[0]!.click();
    await waitFor("la bozza se ne va", () => host.packages.drafts.size === 0);
    expect(toastOffers()).toHaveLength(0);
    expect(written(host, DOC)).toBeNull();
  });

  for (const [what, header, text] of [
    ["scritta da un Fub più nuovo", "fub-docx-pacchetto 2", `${ZIP}lavoro`],
    ["che non è un pacchetto", undefined, "rovinata"],
  ] as const) {
    it(`una bozza ${what} non si offre e non si tocca`, async () => {
      const host = await leftBehind(header, text);
      await settle(20);
      expect(toastOffers()).toHaveLength(0);
      expect(host.packages.drafts.size).toBe(1);
    });
  }
});

describe("un documento cancellato da fuori con modifiche non salvate", { timeout: 20_000 }, () => {
  /// Il documento aperto e modificato, col salvataggio fermo, e poi tolto.
  async function orphaned(): Promise<FakeHost> {
    const host = await start({ ...VAULT, [DOC]: `${ZIP.slice(1)}ciao` });
    answerDrafts(host);
    const row = () => document.querySelector<HTMLElement>(`#file-list li[data-path="${DOC}"] > .tree-row`);
    await waitFor("il documento è nell'albero", () => !!row());
    row()!.click();
    await waitFor("il documento è aperto", () => document.querySelector(".pane.focus .dx")?.hasAttribute("data-loading") === false, FIRST_IMPORT_MS);
    await settle();
    host.throttle("writePackage");
    document.querySelector<HTMLTextAreaElement>(".pane.focus .dx-ime")!.focus();
    // La battuta entra in cima: il pacchetto si riconosce dalla sua prima lettera.
    typeInDocument(ZIP[0]!);
    await settle();
    host.removeFromOutside(DOC);
    await waitFor("il riquadro offre di ricrearlo", () => paneOffers().length === 1);
    return host;
  }

  it("la scheda si chiude, e il riquadro offre di ricrearlo col lavoro dentro", async () => {
    const host = await orphaned();
    expect([...document.querySelectorAll(".tab-name")].map((tab) => tab.textContent)).not.toContain("Lettera");
    expect(toastOffers()).toHaveLength(1);
    creates(host);
    paneOffers()[0]!.click();
    await waitFor("il documento torna col lavoro", () => written(host, DOC) === `${ZIP}ciao`);
    await waitFor("gli avvisi si ritirano", () => paneOffers().length + toastOffers().length === 0);
  });

  it("col vault lasciato mentre si legge la bozza non offre niente ai riquadri di adesso", async () => {
    const host = await start({ ...VAULT, [DOC]: `${ZIP.slice(1)}ciao` });
    host.packages.drafts.set(DOC, { base: "1", at: "0", bytes: enc(`${ZIP}lavoro`) });
    answerDrafts(host);
    const { documentSessions } = await import("./state/document-session");
    const { leaveVaultVisit } = await import("./state/store");
    vi.spyOn(documentSessions, "handleExternalRemoval").mockReturnValue({ kind: "removed", dirty: true, package: true });
    const { api } = host.module;
    const { queryIndex } = api;
    let asked = false;
    api.queryIndex = async (query, vault) => {
      if (query.kind === "drafts") {
        asked = true;
        leaveVaultVisit();
      }
      return await queryIndex(query, vault);
    };
    host.removeFromOutside(DOC);
    await waitFor("la bozza si legge", () => asked);
    await settle(20);
    expect(paneOffers().length + toastOffers().length).toBe(0);
  });
});
