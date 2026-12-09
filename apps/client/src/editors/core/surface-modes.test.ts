import { describe, expect, it } from "vitest";
import type { PaneMode } from "../../host/contract";
import type { SurfaceMode } from "./registry";
import { modeForContext, modeToggleTarget, offersContext, opensInReading, offersModeToggle, offersReadingToggle, readingToggleTarget, toggleCounterpart } from "./surface-modes";

function mode(id: string, contextMode: PaneMode, presentation: SurfaceMode["presentation"] = "surface"): SurfaceMode {
  return { id, label: () => id, presentation, contextMode, looks: ["tema"] };
}

// Le modalità che le superfici della shell dichiarano davvero, più una
// superficie finta che chiama le sue due «draw» e «read»: i comandi devono
// trovarle dal ruolo, senza conoscerne il nome.
const MARKDOWN = [mode("source", "source"), mode("live_preview", "live_preview"), mode("reading", "reading", "rendered")];
const SVG = [mode("source", "source"), mode("live_preview", "live_preview"), mode("reading", "reading", "rendered")];
const PLAIN = [mode("source", "source")];
const CANVAS = [mode("canvas", "live_preview"), mode("source", "source")];
const GRID = [mode("sheet", "live_preview")];
const BASE = [mode("base", "live_preview")];
const MEDIA = [mode("view", "reading", "rendered")];
const ERROR = [mode("error", "reading", "rendered")];
const DRAW = [mode("draw", "live_preview"), mode("read", "reading", "rendered")];

describe("modalità per ruolo", () => {
  it("offre un comando di ruolo solo dove porterebbe a qualcosa", () => {
    const offered = (modes: readonly SurfaceMode[]) => ({
      reading: offersReadingToggle(modes),
      live: offersContext(modes, "live_preview"),
      source: offersContext(modes, "source"),
    });
    expect(offered(MARKDOWN)).toEqual({ reading: true, live: true, source: true });
    expect(offered(SVG)).toEqual({ reading: true, live: true, source: true });
    expect(offered(CANVAS)).toEqual({ reading: false, live: true, source: true });
    expect(offered(DRAW)).toEqual({ reading: true, live: true, source: false });
    // Una modalità sola: nessuno dei tre comandi, nemmeno quello del suo ruolo.
    for (const modes of [PLAIN, GRID, BASE, MEDIA, ERROR]) {
      expect(offered(modes)).toEqual({ reading: false, live: false, source: false });
    }
  });

  it("raggiunge la modalità dal ruolo dichiarato, non dall'id", () => {
    expect(modeForContext(CANVAS, "source", "live_preview")?.id).toBe("canvas");
    expect(modeForContext(CANVAS, "canvas", "source")?.id).toBe("source");
    expect(modeForContext(DRAW, "read", "live_preview")?.id).toBe("draw");
    expect(modeForContext(MARKDOWN, "reading", "source")?.id).toBe("source");
    expect(modeForContext(DRAW, "draw", "source")).toBeUndefined();
  });

  it("resta sulla modalità corrente quando ha già il ruolo chiesto", () => {
    const twoWritings = [mode("draw", "live_preview"), mode("ink", "live_preview"), mode("read", "reading", "rendered")];
    expect(modeForContext(twoWritings, "ink", "live_preview")?.id).toBe("ink");
    expect(modeForContext(twoWritings, "read", "live_preview")?.id).toBe("draw");
  });

  it("dalla scrittura il toggle porta alla prima lettura dichiarata", () => {
    expect(readingToggleTarget(MARKDOWN, "source", undefined, "live_preview")?.id).toBe("reading");
    expect(readingToggleTarget(DRAW, "draw", undefined, undefined)?.id).toBe("read");
  });

  it("dalla lettura il toggle torna alla scrittura ricordata", () => {
    expect(readingToggleTarget(MARKDOWN, "reading", "source", "live_preview")?.id).toBe("source");
    expect(readingToggleTarget(DRAW, "read", "draw", undefined)?.id).toBe("draw");
  });

  it("una scrittura ricordata che la superficie non dichiara ricade sulla predefinita, poi sulla prima scrittura", () => {
    // Markdown e SVG tornano a Live, la loro predefinita: è il comportamento
    // di prima, quando il ritorno era scritto qui come «live_preview».
    expect(readingToggleTarget(MARKDOWN, "reading", "canvas", "live_preview")?.id).toBe("live_preview");
    expect(readingToggleTarget(MARKDOWN, "reading", undefined, "live_preview")?.id).toBe("live_preview");
    // La superficie finta non ha una «live_preview»: il ritorno è la sua prima
    // scrittura, mai un id che non dichiara.
    expect(readingToggleTarget(DRAW, "read", "live_preview", undefined)?.id).toBe("draw");
    // Una predefinita di lettura non è un ritorno dalla lettura.
    const readFirst = [mode("read", "reading", "rendered"), mode("draw", "live_preview")];
    expect(readingToggleTarget(readFirst, "read", "reading", "read")?.id).toBe("draw");
    // Una ricordata che è una lettura non vale come scrittura.
    expect(readingToggleTarget(MARKDOWN, "reading", "reading", undefined)?.id).toBe("source");
  });

  it("non porta da nessuna parte su una superficie senza alternativa", () => {
    for (const modes of [PLAIN, CANVAS, GRID, MEDIA, ERROR]) {
      expect(readingToggleTarget(modes, modes[0]!.id, undefined, undefined)).toBeUndefined();
    }
  });
});

describe("Mod-e: la compagna di quella d'apertura", () => {
  // Come i disegni: Visualizzazione prima, Modifica dopo, e si aprono in lettura.
  const VECTOR = [mode("read", "reading", "rendered"), mode("draw", "live_preview")];
  const EXV = [mode("read", "reading", "rendered"), mode("draw", "live_preview"), mode("source", "source")];
  const NOTE = [mode("live_preview", "live_preview"), mode("source", "source"), mode("reading", "reading", "rendered")];
  const go = (modes: readonly SurfaceMode[], current: string, defaultMode: string, remembered?: string) =>
    modeToggleTarget(modes, current, remembered, defaultMode)?.id;

  it("la nota: dalla scrittura alla Lettura, e indietro alla scrittura di prima", () => {
    expect(toggleCounterpart(NOTE, "live_preview")?.id).toBe("reading");
    expect(go(NOTE, "live_preview", "live_preview")).toBe("reading");
    expect(go(NOTE, "source", "live_preview")).toBe("reading");
    expect(go(NOTE, "reading", "live_preview", "source")).toBe("source");
  });

  it("il disegno aperto in Visualizzazione: Mod-e porta in Modifica e torna", () => {
    expect(toggleCounterpart(VECTOR, "read")?.id).toBe("draw");
    expect(go(VECTOR, "read", "read")).toBe("draw");
    expect(go(VECTOR, "draw", "read")).toBe("read");
  });

  it("Excalidraw: anche dal Sorgente porta in Modifica", () => {
    expect(go(EXV, "source", "read")).toBe("draw");
    expect(go(EXV, "draw", "read")).toBe("read");
  });

  it("la lavagna, senza lettura: Mod-e porta al Sorgente e torna a Modifica", () => {
    expect(offersReadingToggle(CANVAS)).toBe(false);
    expect(offersModeToggle(CANVAS, "canvas")).toBe(true);
    expect(go(CANVAS, "canvas", "canvas")).toBe("source");
    expect(go(CANVAS, "source", "canvas")).toBe("canvas");
  });

  it("si apre in lettura chi ha per predefinita una lettura: è lui a ricordarla per documento", () => {
    expect(opensInReading(VECTOR, "read")).toBe(true);
    expect(opensInReading(EXV, "read")).toBe(true);
    expect(opensInReading(NOTE, "live_preview")).toBe(false);
    expect(opensInReading(CANVAS, "canvas")).toBe(false);
    expect(opensInReading(MEDIA, undefined)).toBe(false);
  });

  it("una superficie con una modalità sola non ha compagna", () => {
    for (const modes of [PLAIN, GRID, BASE, MEDIA, ERROR]) {
      expect(offersModeToggle(modes, modes[0]!.id)).toBe(false);
    }
  });
});
