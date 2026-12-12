// @vitest-environment happy-dom
// La barra destra di immagini, audio e video: «Proprietà del file» dice ciò
// che la superficie sa, e si ridisegna quando ne sa di più; «Nelle note»
// elenca le note che citano il file, le riapre al clic e si rilegge quando
// cambiano dei link.
import { describe, expect, it, vi } from "vitest";
import { clock, createMediaPanels, MEDIA_INFO_PANEL_ID, MEDIA_NOTES_PANEL_ID, shotRows, type MediaFacts, type MediaNotesPort } from "./panels";

function source(initial: MediaFacts | null, notes?: MediaNotesPort) {
  let facts = initial;
  const listeners = new Set<() => void>();
  return {
    src: {
      documentId: "Viaggi/Lisbona/tram.jpg",
      facts: () => facts,
      onFacts(l: () => void) {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      ...(notes ? { notes } : {}),
    },
    set(next: MediaFacts) {
      facts = next;
      for (const l of listeners) l();
    },
  };
}

function mount(panels: ReturnType<typeof createMediaPanels>, id: string) {
  const box = document.createElement("div");
  box.className = "box";
  box.innerHTML = `<div class="box-h"><span class="box-n"></span></div>`;
  const host = document.createElement("div");
  box.append(host);
  document.body.append(box);
  const panel = panels.list().find((p) => p.id === id)!;
  const teardown = panel.mount(host);
  return { host, box, teardown };
}

const rows = (host: HTMLElement) =>
  [...host.querySelectorAll(".imv-kv")].map((r) => `${r.querySelector(".row-name")!.textContent}=${r.querySelector(".row-count")!.textContent}`);

describe("Proprietà del file", () => {
  it("mostra File e Scatto, e si aggiorna quando arrivano le misure", () => {
    const s = source({ kind: "image", format: "JPEG", bytes: 2048, shot: { make: "FUJIFILM", model: "X-T5", fNumber: 8, exposure: [1, 60], iso: 200 } });
    const { host, teardown } = mount(createMediaPanels(s.src), MEDIA_INFO_PANEL_ID);
    expect(host.classList.contains("imv-side")).toBe(true);
    expect(rows(host)).toContain("Formato=JPEG");
    expect(rows(host).some((r) => r.startsWith("Cartella=Viaggi › Lisbona"))).toBe(true);
    expect(rows(host)).toContain("Macchina=FUJIFILM X-T5");
    expect(rows(host)).toContain("Esposizione=f/8 · 1/60 s · ISO 200");
    expect(rows(host).some((r) => r.startsWith("Misure="))).toBe(false);
    s.set({ ...s.src.facts()!, width: 4000, height: 3000 });
    expect(rows(host)).toContain("Misure=4000 × 3000 px · 12 MP");
    teardown();
    expect(host.childElementCount).toBe(0);
    expect(host.classList.contains("imv-side")).toBe(false);
  });

  it("una foto senza EXIF lo dice; un video dà durata e niente Scatto", () => {
    const s = source({ kind: "image", format: "PNG", bytes: 10, shot: null });
    const { host } = mount(createMediaPanels(s.src), MEDIA_INFO_PANEL_ID);
    expect(host.querySelector(".vuoto b")?.textContent).toBe("Nessun dato di scatto.");
    s.set({ kind: "video", format: "MP4", bytes: 10, duration: 65.4, width: 1920, height: 1080 });
    expect(rows(host)).toContain("Durata=1:05");
    expect(rows(host)).toContain("Misure=1920 × 1080");
    expect(host.querySelector('[data-k="img-info-h-scatto"]')).toBeNull();
    s.set({ kind: "audio", format: "OGG", bytes: 10, failed: true });
    expect(host.querySelector(".imv-side-note")).not.toBeNull();
  });
});

describe("Nelle note", () => {
  it("elenca le note, conta, apre al clic e si rilegge quando cambiano dei link", async () => {
    let found = [{ source: "Diario/12 maggio.md", title: "12 maggio", context: "Il tram 28 sale" }];
    let changed: ((docs: readonly string[] | null) => void) | null = null;
    const stop = vi.fn();
    const notes: MediaNotesPort = {
      citing: vi.fn(async () => found),
      open: vi.fn(),
      watch: (cb) => {
        changed = cb;
        return stop;
      },
    };
    const s = source({ kind: "image", format: "JPEG", bytes: 1 }, notes);
    const { host, box, teardown } = mount(createMediaPanels(s.src), MEDIA_NOTES_PANEL_ID);
    await vi.waitFor(() => expect(host.querySelectorAll(".tree-row.two")).toHaveLength(1));
    expect(host.querySelector(".row-two b")?.textContent).toBe("12 maggio");
    expect(host.querySelector(".row-two small")?.textContent).toBe("Il tram 28 sale");
    expect(box.querySelector(".box-n")?.textContent).toBe("1");
    host.querySelector<HTMLElement>(".tree-row.two")!.click();
    expect(notes.open).toHaveBeenCalledWith("Diario/12 maggio.md");
    found = [];
    changed!(null);
    await vi.waitFor(() => expect(host.querySelector(".vuoto b")?.textContent).toBe("Ancora in nessuna nota."));
    expect(host.querySelector(".vuoto code")?.textContent).toBe("![[tram.jpg]]");
    expect(box.querySelector(".box-n")?.textContent).toBe("");
    teardown();
    expect(stop).toHaveBeenCalled();
  });

  it("una risposta vecchia non copre quella nuova", async () => {
    const answers: Array<(v: { source: string; title: string; context: null }[]) => void> = [];
    const notes: MediaNotesPort = {
      citing: () => new Promise((resolve) => answers.push(resolve)),
      open: () => {},
      watch: (cb) => {
        queueMicrotask(() => cb(["x.md"]));
        return () => {};
      },
    };
    const s = source({ kind: "image", format: "JPEG", bytes: 1 }, notes);
    const { host } = mount(createMediaPanels(s.src), MEDIA_NOTES_PANEL_ID);
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]!([{ source: "nuova.md", title: "nuova", context: null }]);
    await vi.waitFor(() => expect(host.querySelector(".row-two b")?.textContent).toBe("nuova"));
    answers[0]!([{ source: "vecchia.md", title: "vecchia", context: null }]);
    await Promise.resolve();
    expect(host.querySelector(".row-two b")?.textContent).toBe("nuova");
    expect(host.querySelector(".row-two small")?.textContent).toBe("Nel testo");
  });
});

describe("le righe", () => {
  it("non ripete la marca e scrive i tempi lunghi in secondi", () => {
    expect(shotRows({ make: "Canon", model: "Canon EOS R6", exposure: [2, 1] })).toEqual([
      ["media.side.camera", "Canon EOS R6"],
      ["media.side.exposure", "2 s"],
    ]);
    expect(shotRows(null)).toEqual([]);
    expect(clock(3725)).toBe("1:02:05");
  });
});
