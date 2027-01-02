// @vitest-environment happy-dom
// L'anteprima per specie nel commutatore (T16): registrazione esterna,
// nota/vista predefinita e annullamento asincrono via AbortSignal.
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../i18n/strings", () => ({
  t: (key: string) => key,
}));

vi.mock("../../../ui/icons", () => ({
  iconEl: () => null,
}));

import {
  registerSwitcherPreview,
  renderSwitcherPreview,
  resetSwitcherPreviews,
} from "./preview";

afterEach(() => {
  resetSwitcherPreviews();
});

describe("tab-switcher preview (T16)", () => {
  it("disegna la nota Markdown predefinita con titolo, paragrafi e metadati", async () => {
    const host = document.createElement("aside");
    const ac = new AbortController();
    await renderSwitcherPreview({
      tab: { k: "doc", doc: "Progetti/Mostra.md" },
      label: "Mostra",
      folder: "Progetti",
      where: "è quello che vedi",
      text: "# Titolo\n\nPrimo paragrafo della nota.\n\nSecondo paragrafo.",
      host,
      signal: ac.signal,
    });
    expect(host.querySelector(".sw-page h4")?.textContent).toBe("Mostra");
    expect([...host.querySelectorAll(".sw-page p")].map((p) => p.textContent)).toEqual([
      "Titolo",
      "Primo paragrafo della nota.",
    ]);
    expect(host.querySelector(".sw-meta")?.textContent).toContain("Progetti");
  });

  it("dalla nota toglie le proprietà, e non il testo fra due divisori", async () => {
    const read = async (text: string) => {
      const host = document.createElement("aside");
      await renderSwitcherPreview({ tab: { k: "doc", doc: "A.md" }, label: "A", folder: "", where: "", text, host, signal: new AbortController().signal });
      return [...host.querySelectorAll(".sw-page p")].map((p) => p.textContent);
    };
    expect(await read("---\ntitle: uno --- due\n---\nPrimo.")).toEqual(["Primo."]);
    expect(await read("---\n\nPrimo.\n\n---\n\nSecondo.")).toEqual(["---", "Primo."]);
  });

  it("di un PDF dice le pagine e, accanto, quanto se n'è letto (T18 del margine)", async () => {
    const draw = async (reading: { pages: number; pct: number } | null) => {
      const host = document.createElement("aside");
      const signal = new AbortController().signal;
      await renderSwitcherPreview({ tab: { k: "doc", doc: "Libri/x.pdf" }, label: "x", folder: "Libri", where: "", reading, host, signal });
      return host;
    };
    const read = await draw({ pages: 240, pct: 16 });
    expect(read.querySelector(".sw-meta .sw-read")?.textContent).toBe("legato.read.switcher");
    expect(read.querySelector(".sw-read")?.parentElement?.textContent).toBe("legato.read.pages · legato.read.switcher");
    expect((await draw({ pages: 11, pct: 0 })).querySelector(".sw-read")).toBeNull();
    expect((await draw(null)).querySelector(".sw-meta")?.textContent).toBe("Libri");
  });

  it("disegna la vista predefinita per le linguette view e shell", async () => {
    const host = document.createElement("aside");
    const ac = new AbortController();
    await renderSwitcherPreview({
      tab: { k: "shell", shell: "settings" },
      label: "Impostazioni",
      folder: "",
      where: "è quello che vedi",
      host,
      signal: ac.signal,
    });
    expect(host.querySelector(".sw-view h4")?.textContent).toBe("Impostazioni");
  });

  it("usa un renderer esterno registrato per specie e annulla la resa asincrona al cambio riga", async () => {
    let resolveSlow!: () => void;
    const slow = new Promise<void>((r) => {
      resolveSlow = r;
    });
    const dispose = registerSwitcherPreview("xlsx", async ({ host, signal }) => {
      await slow;
      if (signal.aborted) return;
      const el = document.createElement("div");
      el.className = "xl-th";
      el.textContent = "Foglio 1";
      host.append(el);
    });

    const host = document.createElement("aside");
    const first = new AbortController();
    const firstPromise = renderSwitcherPreview({
      tab: { k: "doc", doc: "Conti.xlsx" },
      label: "Conti",
      folder: "Vault",
      where: "aperto",
      host,
      signal: first.signal,
    });

    // Prima che arrivi la risposta, l'utente cambia riga -> abort!
    first.abort();
    const second = new AbortController();
    await renderSwitcherPreview({
      tab: { k: "doc", doc: "Altra.md" },
      label: "Altra",
      folder: "Vault",
      where: "aperto",
      text: "Nuova nota",
      host,
      signal: second.signal,
    });
    resolveSlow();
    await firstPromise;

    // Nessun dato vecchio (.xl-th) deve entrare in host.
    expect(host.querySelector(".xl-th")).toBeNull();
    expect(host.querySelector(".sw-page h4")?.textContent).toBe("Altra");

    dispose();
  });
});
