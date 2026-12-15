// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../../../../ui/lifetime";
import { ZOOM_STEP } from "../constants";
import type { EditorContext } from "../context";
import { t } from "../../../strings";
import { comandoDiFub, installStatus, voceClienteBanda, voceClienteCompleto, type DrawStatusItem, type StatusFrame } from "./status";
import { COMANDO_ZOOM_SCELTA } from "./visualizza";

/// Un fotogramma finto: le richieste si accumulano, e `avanza` le esegue. Annullare
/// una richiesta la toglie, come fa il browser.
function fotogramma() {
  const richieste: Array<(() => void) | null> = [];
  const frame: StatusFrame = {
    request: vi.fn((richiesta: () => void) => {
      richieste.push(richiesta);
      return richieste.length;
    }),
    cancel: vi.fn((handle: number) => {
      richieste[handle - 1] = null;
    }),
  };
  const avanza = (): void => {
    const pendenti = richieste.splice(0);
    for (const richiesta of pendenti) richiesta?.();
  };
  return { frame, avanza };
}

/// Un editor finto con una camera, una selezione e una misura che si conta.
function fingi(opzioni: { readonly spazio?: string; readonly completo?: boolean } = {}) {
  const root = document.createElement("div");
  document.body.append(root);
  const life = openLifetime();
  const camera = { scale: 1, angle: 0, tx: 0, ty: 0 };
  let scelti: string[] = [];
  const { frame, avanza } = fotogramma();
  const frameOf = vi.fn(() => ({ matrix: [1, 0, 0, 1, 0, 0] as const, box: { min: [0, 0] as const, max: [30, 40] as const } }));
  const ctx = {
    disposed: false,
    root,
    life,
    camera,
    space: opzioni.spazio ?? "simple",
    completoVoci: opzioni.completo === true ? () => ({}) : () => null,
    statusPointer: null,
    outline: false,
    zoomText: () => `${Math.round(camera.scale * 100)} %`,
    zoomBy: vi.fn((factor: number) => {
      camera.scale *= factor;
    }),
    turnText: (angle: number) => String(angle),
    turnView: vi.fn(),
    setOutline: vi.fn(),
    coordText: (value: number) => String(Math.round(value)),
    lengthText: (value: number) => String(Math.round(value)),
    selectedUnits: () => scelti,
    frameOf,
    currentIndex: () => ({ units: [{}, {}, {}] }),
    fit: vi.fn(),
    announce: vi.fn(),
    navigator: false,
    setNavigator: vi.fn(),
  } as unknown as EditorContext;
  installStatus(ctx, frame);
  const voci = (): readonly DrawStatusItem[] => ctx.status.items();
  const voce = (id: string): DrawStatusItem | undefined => voci().find((item) => item.id === id);
  return {
    ctx,
    life,
    camera,
    frameOf,
    voce,
    avanza,
    frame,
    seleziona: (ids: string[]) => {
      scelti = ids;
    },
  };
}

describe("la banda di stato del disegno", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("il puntatore e la misura della selezione sono una voce sola, accanto", () => {
    const { ctx, voce, avanza, seleziona } = fingi();
    seleziona(["a"]);
    ctx.statusPointer = [10, 20];
    ctx.statusChanged();
    avanza();
    expect(voce("info")?.text).toBe("X 10  Y 20 · 30 × 40");
    expect(voce("pointer")).toBeUndefined();
    expect(voce("size")).toBeUndefined();
  });

  it("senza selezione dice solo il puntatore, e fuori dal foglio solo la selezione", () => {
    const { ctx, voce, avanza, seleziona } = fingi();
    ctx.statusPointer = [10, 20];
    ctx.statusChanged();
    avanza();
    expect(voce("info")?.text).toBe("X 10  Y 20");
    seleziona(["a"]);
    ctx.statusPointer = null;
    ctx.statusChanged();
    avanza();
    expect(voce("info")?.text).toBe("30 × 40");
  });

  it("le misure si leggono al più una volta per fotogramma, anche con molti movimenti", () => {
    const { ctx, frame, frameOf, avanza, seleziona } = fingi();
    seleziona(["a", "b"]);
    for (let i = 0; i < 100; i += 1) {
      ctx.statusPointer = [i, i];
      ctx.statusChanged();
    }
    expect(frame.request).toHaveBeenCalledTimes(1);
    avanza();
    expect(frameOf).toHaveBeenCalledTimes(1);
  });

  it("una lettura di un disegno cambiato prima del fotogramma si butta, e non si mostra", () => {
    const { ctx, voce, avanza, seleziona, frameOf } = fingi();
    seleziona(["a"]);
    ctx.statusChanged();
    avanza();
    expect(voce("info")?.text).toBe("30 × 40");
    seleziona(["a", "b"]);
    ctx.statusChanged();
    // Prima del fotogramma la lettura è di un'altra versione: la misura non c'è.
    expect(voce("info")).toBeUndefined();
    avanza();
    expect(frameOf).toHaveBeenCalledTimes(2);
    expect(voce("info")?.text).toBe("30 × 40");
  });

  it("chiudere il disegno annulla il fotogramma in attesa", () => {
    const { ctx, life, frame, frameOf, avanza, seleziona } = fingi();
    seleziona(["a"]);
    ctx.statusChanged();
    life.close();
    expect(frame.cancel).toHaveBeenCalledWith(1);
    avanza();
    expect(frameOf).not.toHaveBeenCalled();
  });

  it("negli altri spazi la voce dello zoom torna al 100 % sul posto, come prima", () => {
    const { ctx, camera, voce } = fingi({ spazio: "simple" });
    const zoom = voce("zoom")!;
    expect(zoom.inPlace).toBe(true);
    camera.scale = 2;
    zoom.open?.();
    expect(ctx.zoomBy).toHaveBeenCalledWith(0.5);
    expect(camera.scale).toBeCloseTo(1);
    expect(document.querySelector(".draw-zoom-popover")).toBeNull();
  });

  it("nel Disegno completo la voce dello zoom apre il suo menu, e non agisce sul posto", () => {
    const { ctx, voce } = fingi({ spazio: "full", completo: true });
    const zoom = voce("zoom")!;
    expect(zoom.inPlace).toBeUndefined();
    expect(zoom.hint).toBe("100 %: scegli lo zoom");
    zoom.open?.();
    expect(ctx.zoomBy).not.toHaveBeenCalled();
    expect(document.querySelectorAll(".draw-zoom-popover [role='menuitem']")).toHaveLength(5);
  });

  it("il Completo senza il suo spazio «Completo» resta come negli altri spazi", () => {
    const { voce } = fingi({ spazio: "full", completo: false });
    expect(voce("zoom")?.inPlace).toBe(true);
  });

  it("le voci del client della banda: lo zoom si fa, il navigatore si fa, le misure si vedono già", () => {
    expect(voceClienteBanda("view.zoomIn")).toBeNull();
    expect(voceClienteBanda("view.setZoom")).toBeNull();
    expect(voceClienteBanda("navigator")).toBeNull();
    expect(voceClienteBanda("info")).toBe("Si vede già nella banda di stato");
    expect(voceClienteBanda("tool.select")).toBeUndefined();
  });

  it("nel Disegno completo la banda ha il navigatore, che accende e spegne la panoramica", () => {
    const { ctx, voce } = fingi({ spazio: "full", completo: true });
    const navigatore = voce("navigator")!;
    expect(navigatore.text).toBe("Navigatore: spento");
    expect(navigatore.inPlace).toBe(true);
    navigatore.open?.();
    expect(ctx.setNavigator).toHaveBeenCalledWith(true);
  });

  it("negli altri spazi la banda non ha il navigatore: resta com'era", () => {
    const { voce } = fingi({ spazio: "simple" });
    expect(voce("navigator")).toBeUndefined();
  });

  it("con la banda in fondo al foglio la riga non ripete niente del disegno, solo i contorni accesi", () => {
    const { ctx, voce } = fingi({ spazio: "full", completo: true });
    Object.assign(ctx, { drawBanda: { element: { hidden: false } } });
    expect(voce("zoom")).toBeUndefined();
    expect(voce("navigator")).toBeUndefined();
    expect(voce("objects")).toBeUndefined();
    Object.assign(ctx, { outline: true });
    expect(voce("outline")).toBeDefined();
    // La banda nascosta (sola lettura): le voci tornano.
    Object.assign(ctx, { drawBanda: { element: { hidden: true } } });
    expect(voce("zoom")).toBeDefined();
  });

  it("comandoVista fa lo zoom del comando", () => {
    const { ctx, camera } = fingi();
    ctx.comandoVista("view.zoomIn");
    expect(ctx.zoomBy).toHaveBeenCalledWith(ZOOM_STEP);
    expect(camera.scale).toBeCloseTo(ZOOM_STEP);
  });

  it("Zoom sulla selezione dal Completo: con un oggetto scelto la voce è fitSelection, e basta", () => {
    const { ctx, camera } = fingi({ completo: true });
    const fitSelection = vi.fn();
    Object.assign(ctx, { selection: ["o1a2b3c4d"], fitSelection });
    expect(voceClienteCompleto(ctx, COMANDO_ZOOM_SCELTA)).toBeNull();
    ctx.comandoVista(COMANDO_ZOOM_SCELTA);
    expect(fitSelection).toHaveBeenCalledTimes(1);
    // Niente zoom del comando e niente contorno: la vista la fa l'editor (`fitSelection`).
    expect(ctx.zoomBy).not.toHaveBeenCalled();
    expect(camera.scale).toBe(1);
    expect(ctx.setOutline).not.toHaveBeenCalled();
  });

  it("Zoom sulla selezione dal Completo: senza niente di scelto la voce è spenta, con la frase in italiano", () => {
    const { ctx } = fingi({ completo: true });
    const fitSelection = vi.fn();
    Object.assign(ctx, { selection: [], fitSelection });
    expect(voceClienteCompleto(ctx, COMANDO_ZOOM_SCELTA)).toBe(t("draw.selection.empty"));
    expect(fitSelection).not.toHaveBeenCalled();
  });
});

describe("i comandi del motore che il Completo fa con la regola di Fub", () => {
  it("Sblocca tutto e Mostra tutto passano da unflagAll; gli altri vanno al motore", () => {
    const unflagAll = vi.fn();
    const ctx = { unflagAll } as unknown as EditorContext;
    expect(comandoDiFub(ctx, "disegno.object.unlockAll")).toBe(true);
    expect(comandoDiFub(ctx, "disegno.object.showAll")).toBe(true);
    expect(unflagAll.mock.calls).toEqual([["locked"], ["hidden"]]);
    expect(comandoDiFub(ctx, "disegno.object.lock")).toBe(false);
    expect(unflagAll).toHaveBeenCalledTimes(2);
  });

  it("Blocca guide è della vista: il client accende e spegne il blocco delle sue guide", () => {
    const setGuidesLocked = vi.fn();
    const ctx = { guidesLocked: false, setGuidesLocked } as unknown as EditorContext;
    expect(comandoDiFub(ctx, "disegno.view.guides.lock")).toBe(true);
    expect(setGuidesLocked).toHaveBeenLastCalledWith(true);
    (ctx as { guidesLocked: boolean }).guidesLocked = true;
    comandoDiFub(ctx, "disegno.view.guides.lock");
    expect(setGuidesLocked).toHaveBeenLastCalledWith(false);
    // Le altre voci delle guide cambiano il file: vanno al motore.
    expect(comandoDiFub(ctx, "disegno.view.guides.clear")).toBe(false);
  });
});
