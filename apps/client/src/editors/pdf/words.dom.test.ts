// @vitest-environment happy-dom
// La lingua cambiata a PDF aperto: le parole già in vista la seguono.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PdfDoc, PdfDocState, PdfTileHandle } from "./doc";
import { setHandTool } from "./hand";
import { mountPdfView } from "./view";

const heard = vi.hoisted(() => new Set<() => void>());
vi.mock("../../i18n/strings", async (real) => ({
  ...(await real<typeof import("../../i18n/strings")>()),
  onLanguage: (listener: () => void) => {
    heard.add(listener);
    return () => heard.delete(listener);
  },
}));

function speak(language: string): void {
  vi.stubGlobal("navigator", { language });
  for (const listener of [...heard]) listener();
}

function open(state: PdfDocState, openExternal: (() => void) | null = null) {
  const doc: PdfDoc = {
    key: "x.pdf",
    state,
    error: "",
    pageCount: 2,
    pages: [[595, 842], [595, 842]],
    maxW: 595,
    outline: async () => [],
    text: async () => [],
    tile: (): PdfTileHandle => ({ promise: Promise.resolve(null), cancel: () => {} }),
    subscribe: () => () => {},
    release: () => {},
  };
  const host = document.createElement("div");
  document.body.append(host);
  return mountPdfView(host, { title: "x.pdf", documentId: "x.pdf", doc, annotations: null, openExternal, retry: () => {} });
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("la lingua cambia a PDF aperto", () => {
  it("barra, ricerca, miniature e astuccio dicono le parole nuove, e chiudendo nessuno ascolta più", async () => {
    vi.stubGlobal("navigator", { language: "it-IT" });
    const view = open("ready");
    const { root, bar, findIn, hitsEl, thumbs } = view.state.els;
    view.setMode("edit");
    setHandTool("pen");
    root.querySelector<HTMLButtonElement>('[data-pdv="thumbs"]')!.click();
    findIn.value = "nulla";
    findIn.dispatchEvent(new Event("input"));
    findIn.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await vi.waitFor(() => expect(hitsEl.textContent).not.toBe("…"));
    const words = (): (string | null)[] => [
      bar.getAttribute("aria-label"),
      root.querySelector('[data-pdv="in"]')!.getAttribute("aria-label"),
      findIn.placeholder,
      hitsEl.textContent,
      thumbs.querySelector(".pdv-th")!.getAttribute("aria-label"),
      root.querySelector(".pdk")!.getAttribute("aria-label"),
      root.querySelector('[data-pdk="pen"]')!.getAttribute("aria-label"),
    ];
    const italian = words();
    const page = root.querySelector(".pdv-page");

    speak("en-US");
    words().forEach((word, i) => expect(word, `parola ${i}`).not.toBe(italian[i]));
    expect(findIn.value).toBe("nulla");
    expect(root.querySelector(".pdv-page")).toBe(page);

    speak("it-IT");
    expect(words()).toEqual(italian);
    view.destroy();
    expect(heard.size).toBe(0);
  });

  it("la scatola dell'errore si riscrive e il fuoco resta sul suo pulsante", () => {
    vi.stubGlobal("navigator", { language: "it-IT" });
    const view = open("failed", () => {});
    const button = () => view.state.els.stateEl.querySelector<HTMLButtonElement>('[data-pdv="external"]')!;
    const before = button().textContent;
    button().focus();
    speak("en-US");
    expect(button().textContent).not.toBe(before);
    expect(document.activeElement).toBe(button());
    view.destroy();
  });
});
