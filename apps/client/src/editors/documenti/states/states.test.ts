// @vitest-environment happy-dom
// Gli stati del documento (T25): la copia, l'elenco delle parti, il
// caricamento che dura, il file che non si apre e le fasce, sopra un file
// finto. Il giro con la superficie e la sessione vere sta in `surface.test.ts`.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentPackageFailure, type PackageMeta } from "../../../host/contract-documents";
import { createFakeDocumentPackageState, fakeDocumentPackageApi } from "../../../host/fake-document-package";
import { officePopOff } from "../../../kit/office-bar/popover";
import type { DxFileStatus, DxPartContext } from "../context";
import { mount, type StatesOptions } from "./index";
import { SLOW_MS } from "./loading";
import { missingCount, missingRows } from "./missing";
import { CopyNameError, copyId, saveCopy } from "./save-copy";

const META: PackageMeta = { v: 1, format: "docx", readonly: null, missing: [], lang: "it-IT", body_only: false, size: 0 };
const BYTES = new Uint8Array([80, 75, 3, 4]);

function rig(over: Partial<PackageMeta> = {}, options: Partial<StatesOptions> = {}, status: DxFileStatus = "open") {
  const root = document.createElement("div");
  const bands = document.createElement("div");
  const chrome = document.createElement("div");
  const loading = document.createElement("span");
  const ime = document.createElement("textarea");
  bands.hidden = true;
  chrome.append(loading, ime);
  root.append(bands, chrome);
  document.body.append(root);
  const listeners = new Set<() => void>();
  const now = { id: "Documenti/Elenco.rtf", meta: { ...META, ...over } as PackageMeta | null, status, error: null as unknown };
  const file = {
    id: () => now.id,
    name: () => now.id.slice(now.id.lastIndexOf("/") + 1),
    meta: () => now.meta,
    status: () => now.status,
    error: () => now.error,
    retry: vi.fn(async () => {}),
    bytes: vi.fn(async () => BYTES),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const notify = vi.fn();
  const createCopy = vi.fn(async () => {});
  const content = document.createElement("div");
  // L'intestazione e i margini hanno le loro prove: qui il riquadro non dice niente.
  const pane = { subscribe: () => () => {} };
  const ctx = { file, pane, layers: { root, bands, chrome, loading, ime, content } } as unknown as DxPartContext;
  const off = mount(ctx, { createCopy, notify, ...options });
  const tell = (next: Partial<typeof now> = {}): void => {
    Object.assign(now, next);
    for (const listener of [...listeners]) listener();
  };
  const button = (label: string) => [...root.querySelectorAll("button")].find((el) => (el.getAttribute("aria-label") ?? el.textContent) === label);
  return { root, bands, loading, ime, file, notify, createCopy, off, tell, button, listeners };
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  officePopOff();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("il nome della copia", () => {
  it("sta accanto all'originale, con .docx al posto dell'estensione", () => {
    expect(copyId("Archivio/Elenco 2019.rtf", 1)).toBe("Archivio/Elenco 2019.docx");
    expect(copyId("Archivio/Elenco 2019.rtf", 3)).toBe("Archivio/Elenco 2019 (3).docx");
    expect(copyId("v1.2/Nota.bozza.odt", 1)).toBe("v1.2/Nota.bozza.docx");
  });

  it("un nome lunghissimo si accorcia senza spezzare un carattere", () => {
    const name = copyId(`${"😀".repeat(62)}é.rtf`, 12);
    expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(255);
    expect(name.endsWith(" (12).docx")).toBe(true);
    expect([...name].every((char) => !/^[\uD800-\uDFFF]$/.test(char))).toBe(true);
  });

  it("un nome che non si può usare lo dice invece di provarci", async () => {
    const create = vi.fn(async () => {});
    await expect(saveCopy("CON.rtf", BYTES, create)).rejects.toBeInstanceOf(CopyNameError);
    expect(create).not.toHaveBeenCalled();
  });
});

describe("salvare la copia", () => {
  it("non sovrascrive mai: con il file già lì prende (2), e gli altri restano com'erano", async () => {
    const state = createFakeDocumentPackageState();
    const api = fakeDocumentPackageApi(state);
    const create = async (id: string, bytes: Uint8Array): Promise<void> => {
      await api.writePackage({ id, base: "0", open: "prova", create: true }, bytes);
    };
    expect(await saveCopy("Elenco.rtf", BYTES, create)).toBe("Elenco.docx");
    expect(await saveCopy("Elenco.rtf", new Uint8Array([1]), create)).toBe("Elenco (2).docx");
    expect([...state.files.get("Elenco.docx")!.bytes]).toEqual([...BYTES]);
    expect([...state.files.get("Elenco (2).docx")!.bytes]).toEqual([1]);
  });

  it("un altro errore si ferma subito", async () => {
    const create = vi.fn(async () => Promise.reject(new Error("cartella in sola lettura")));
    await expect(saveCopy("Elenco.rtf", BYTES, create)).rejects.toThrow("sola lettura");
    expect(create).toHaveBeenCalledTimes(1);
  });
});

describe("le parti che mancano", () => {
  it("una riga per specie, coi blocchi contati da uno", () => {
    const rows = missingRows(["format:4", "format:1", "header"]);
    expect(rows.map((row) => row.place)).toEqual(["blocchi 2, 5 del testo", null]);
    expect(missingRows(["changed:0"])[0]!.place).toBe("blocco 1 del testo");
  });

  it("molti blocchi si contano, e ciò che non si conosce va con le altre", () => {
    const many = Array.from({ length: 9 }, (_, i) => `format:${i}`);
    expect(missingRows(many)[0]!.place).toBe("blocchi 1, 2, 3, 4, 5, 6 del testo, e altri 3");
    const rows = missingRows(["toString", "header", "…"]);
    expect(rows).toHaveLength(2);
    expect(rows[1]!.what).toBe("e altre parti");
    expect(missingCount(["header", "…"])).toEqual({ count: 1, more: true });
  });
});

describe("il caricamento", () => {
  it("dopo due secondi dice che ci vuole più del solito, e non dopo l'apertura", () => {
    vi.useFakeTimers();
    const r = rig({}, {}, "opening");
    vi.advanceTimersByTime(SLOW_MS - 1);
    expect(r.loading.textContent).toBe("");
    vi.advanceTimersByTime(1);
    expect(r.loading.textContent).toContain("più del solito");
    expect(r.loading.querySelector("b")?.textContent).toBe("Elenco.rtf");
    r.loading.textContent = "";
    r.tell({ status: "open" });
    r.tell({ status: "opening" });
    r.tell({ status: "open" });
    vi.advanceTimersByTime(SLOW_MS * 2);
    expect(r.loading.textContent).toBe("");
  });
});

describe("il file che non si apre", () => {
  const broken = (error: unknown) => {
    const r = rig();
    r.tell({ status: "failed", error });
    return r;
  };

  it("la carta dice che cosa è successo; riaperto, se ne va", () => {
    const r = broken(new DocumentPackageFailure({ kind: "unreadable_package" }));
    const card = r.root.querySelector(".dx-err")!;
    expect(card.getAttribute("role")).toBe("alert");
    expect(card.querySelector("p")!.textContent).toContain("Elenco.rtf è rovinato o incompleto");
    expect(r.root.hasAttribute("data-broken")).toBe(true);
    expect(r.bands.hidden).toBe(true);
    r.button("Riprova")!.click();
    expect(r.file.retry).toHaveBeenCalledTimes(1);
    r.tell({ status: "opening" });
    r.tell({ status: "open", error: null });
    expect(r.root.querySelector(".dx-err")).toBeNull();
    expect(r.root.hasAttribute("data-broken")).toBe(false);
    expect(document.activeElement).toBe(r.ime);
  });

  it("se non si apre ancora il fuoco torna su «Riprova»", () => {
    const r = broken(new Error("io"));
    r.button("Riprova")!.focus();
    r.button("Riprova")!.click();
    r.tell({ status: "opening" });
    r.tell({ status: "failed" });
    expect(document.activeElement).toBe(r.button("Riprova"));
  });

  it("un file troppo grande dice il limite", () => {
    const r = broken(new DocumentPackageFailure({ kind: "too_large", limit: 64 * 1024 * 1024 }));
    expect(r.root.querySelector(".dx-err p")!.textContent).toContain("64 MB");
  });

  it("il nome del file è testo, mai HTML", () => {
    const r = rig();
    r.tell({ id: "<img src=x>.docx", status: "failed", error: new Error("io") });
    expect(r.root.querySelector(".dx-err img")).toBeNull();
    expect(r.root.querySelector(".dx-err p b")!.textContent).toBe("<img src=x>.docx");
  });
});

describe("le fasce", () => {
  it("niente fascia per un documento che si scrive e si vede tutto, né mentre si apre", () => {
    expect(rig().bands.hidden).toBe(true);
    expect(rig({ readonly: "import", format: "rtf" }, {}, "opening").bands.hidden).toBe(true);
  });

  it("un formato che non si riscrive offre la copia, che si apre", async () => {
    const openCopy = vi.fn();
    const r = rig({ readonly: "import", format: "rtf" }, { openCopy });
    expect(r.bands.querySelector("span")!.textContent).toContain("non riscrive i file .rtf");
    const copy = r.button("Salva una copia .docx")!;
    copy.click();
    copy.click();
    await vi.waitFor(() => expect(openCopy).toHaveBeenCalledWith("Documenti/Elenco.docx"));
    expect(r.createCopy).toHaveBeenCalledTimes(1);
    expect(r.createCopy).toHaveBeenCalledWith("Documenti/Elenco.docx", BYTES);
    expect(r.notify.mock.calls[0]![0]).toContain("questa copia si può cambiare");
  });

  it("una copia che non si scrive lo dice, e si può riprovare", async () => {
    const openCopy = vi.fn();
    const r = rig({ readonly: "import", format: "odt" }, { openCopy, createCopy: async () => Promise.reject(new Error("disco pieno")) });
    const copy = r.button("Salva una copia .docx")!;
    copy.click();
    await vi.waitFor(() => expect(r.notify).toHaveBeenCalledWith(expect.stringContaining("Non ho potuto salvare la copia"), "guasto"));
    await vi.waitFor(() => expect(copy.hasAttribute("aria-disabled")).toBe(false));
    expect(openCopy).not.toHaveBeenCalled();
  });

  it("un documento protetto non offre copie; uno che si perderebbe dice che cosa, se si sa", () => {
    expect(rig({ readonly: "protected" }).bands.querySelectorAll("button")).toHaveLength(0);
    expect(rig({ readonly: "lossy" }).bands.querySelectorAll("button")).toHaveLength(0);
    // Protetto e in più non riscrivibile: la protezione viene per prima, e le parti si possono leggere.
    const only = rig({ readonly: "protected" }).bands.textContent!;
    expect(only).toContain("lo ha protetto");
    expect(only).not.toContain("senza perdere qualcosa");
    const both = rig({ readonly: "protected", missing: ["format:1"] }).bands;
    expect(both.textContent!.indexOf("lo ha protetto")).toBeLessThan(both.textContent!.indexOf("senza perdere qualcosa"));
    expect(both.textContent).toContain("lo ha protetto");
    expect(both.querySelectorAll("button")).toHaveLength(1);
    const r = rig({ readonly: "lossy", missing: ["format:1"] });
    r.button("Quali?")!.click();
    const pop = document.querySelector(".dx-kept-pop")!;
    expect(pop.querySelector("li small")!.textContent).toBe("blocco 2 del testo");
    expect(pop.textContent).not.toContain("byte per byte");
    r.off();
    expect(document.querySelector(".dx-kept-pop")).toBeNull();
    expect(r.listeners.size).toBe(0);
  });

  it("la fascia delle parti conservate si chiude per tutti i riquadri, e torna con parti nuove", async () => {
    const dismissed = new Set<string>();
    const r = rig({ missing: ["header", "footer"] }, { dismissed });
    expect(r.bands.querySelector("span")!.textContent).toContain("2 parti del file");
    r.button("Ho capito")!.click();
    await vi.waitFor(() => expect(r.bands.hidden).toBe(true));
    expect(rig({ missing: ["header", "footer"] }, { dismissed }).bands.hidden).toBe(true);
    r.tell({ meta: { ...META, missing: ["header", "footer", "note"] } });
    expect(r.bands.hidden).toBe(false);
  });

  it("un cambio di nome si legge nella fascia", () => {
    const r = rig({ readonly: "protected" });
    r.tell({ id: "Documenti/Nuovo.docx" });
    expect(r.bands.querySelector("b")!.textContent).toBe("Nuovo.docx");
  });
});
