import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../../../../ui/lifetime";
import indiceGenerato from "../../../completo/indice.generated.json";
import { t } from "../../../strings";
import type { EditorContext } from "../context";
import { eseguiVoceClient } from "./commands";
import { apriPannello, vocePannello, VOCI_PANNELLI } from "./pannelli";
import { voceClienteCompleto } from "./status";

function fingi(scelti = 0) {
  return {
    disposed: false,
    life: openLifetime(),
    motoreTool: null as string | null,
    options: {},
    selection: [],
    grid: {},
    engine: { model: null },
    camera: { scale: 1, angle: 0, tx: 0, ty: 0 },
    boardsNow: () => [],
    currentBoard: () => null,
    has: () => true,
    editable: () => true,
    croppingImage: () => false,
    insertsImages: () => true,
    selectedUnits: () => Array.from({ length: scelti }, () => ({ role: "rect" })),
    showPanel: vi.fn(),
    showResources: vi.fn(),
    sceltaMotore: vi.fn(),
    refuse: vi.fn(),
    portaSezione: vi.fn(() => true),
  };
}
const come = (ctx: ReturnType<typeof fingi>) => ctx as unknown as EditorContext;

afterEach(() => void vi.unstubAllGlobals());

describe("le voci dei pannelli", () => {
  it("quelle sempre presenti si aprono; le altre dicono che cosa manca", () => {
    const vuoto = come(fingi());
    const conUno = come(fingi(1));
    for (const id of ["align", "color", "stroke", "gradient", "transform", "swatches", "color_themes", "magic_wand"]) {
      expect(vocePannello(vuoto, id), id).toBeNull();
    }
    for (const id of ["pathfinder", "blend"]) {
      expect(vocePannello(vuoto, id), id).toBe(t("draw.disabled.no_selection"));
      expect(vocePannello(conUno, id), id).toBeNull();
    }
    expect(vocePannello(conUno, "character")).toBe(t("draw.disabled.needs_text"));
    expect(vocePannello(vuoto, "artboards")).toBeNull();
    expect(vocePannello(conUno, "artboards")).toBe(t("draw.disabled.needs_nothing"));
    expect(vocePannello(vuoto, "toString")).toBeUndefined();
  });

  it("apre la scheda giusta e aspetta che la sezione si monti", () => {
    const fotogrammi: (() => void)[] = [];
    vi.stubGlobal("requestAnimationFrame", (f: () => void) => fotogrammi.push(f));
    const ctx = fingi();
    ctx.portaSezione.mockReturnValueOnce(false);
    eseguiVoceClient(come(ctx), "swatches");
    expect(ctx.showResources).toHaveBeenCalledWith(true, false);
    expect(ctx.showPanel).not.toHaveBeenCalled();
    fotogrammi.shift()!();
    expect(ctx.portaSezione).toHaveBeenLastCalledWith("risorse", "swatches");
    expect(fotogrammi).toHaveLength(0);
    expect(ctx.refuse).not.toHaveBeenCalled();
  });

  it("se la sezione non arriva lo dice, e non aspetta per sempre", () => {
    const fotogrammi: (() => void)[] = [];
    vi.stubGlobal("requestAnimationFrame", (f: () => void) => fotogrammi.push(f));
    const ctx = fingi();
    ctx.portaSezione.mockReturnValue(false);
    apriPannello(come(ctx), "blend");
    for (let i = 0; i < 50 && fotogrammi.length > 0; i++) fotogrammi.shift()!();
    expect(fotogrammi).toHaveLength(0);
    expect(ctx.refuse).toHaveBeenCalledExactlyOnceWith(t("draw.disabled.no_selection"));
  });

  it("chiuso il disegno, non aspetta più", () => {
    const annulla = vi.fn();
    vi.stubGlobal("requestAnimationFrame", () => 7);
    vi.stubGlobal("cancelAnimationFrame", annulla);
    const ctx = fingi();
    ctx.portaSezione.mockReturnValue(false);
    apriPannello(come(ctx), "blend");
    ctx.life.close();
    expect(annulla).toHaveBeenCalledExactlyOnceWith(7);
  });

  it("la bacchetta magica sceglie lo strumento, e non lo toglie se c'è già", () => {
    const ctx = fingi();
    eseguiVoceClient(come(ctx), "magic_wand");
    expect(ctx.sceltaMotore).toHaveBeenCalledExactlyOnceWith("magicWand");
    ctx.motoreTool = "magicWand";
    eseguiVoceClient(come(ctx), "magic_wand");
    expect(ctx.sceltaMotore).toHaveBeenCalledTimes(1);
  });
});

/// Le voci del client che l'editor non fa: le prime le fa il Completo (`vociDelCompleto`), le altre
/// nessuno, e il menu e la ricerca non le mostrano. Una voce nuova dell'indice fa fallire la
/// prova: va collegata, o messa qui.
const DEL_COMPLETO: readonly string[] = [
  "effect.applyLast", "effect.last", "pathfinder.repeat", "type.alignCenter", "type.alignLeft",
  "type.alignRight", "type.bold", "type.findFont", "type.italic", "type.underline",
  "ui.colorPicker", "ui.corners", "ui.newColorGroup", "ui.newSwatch", "ui.recolorDialog",
  "ui.swatchOptions", "window.swatchLibrary",
];
const DI_NESSUNO: readonly string[] = [
  "effect.dialog", "tool.options", "tool.select", "tool.setOption", "ui.blendOptions",
  "ui.colorBalanceDialog", "ui.colorGuideLimit", "ui.colorGuideOptions", "ui.expandDialog", "ui.livePaintGapOptions",
  "ui.newArtboard", "ui.saturateDialog",
];

describe("ogni voce del client dell'indice", () => {
  it("la fa l'editor, il Completo, o è fra quelle che non si mostrano", () => {
    const ctx = come(fingi());
    const voci = (indiceGenerato as unknown as { voci: { chiamata: { client?: string } }[] }).voci;
    const ids = voci.flatMap((voce) => (voce.chiamata.client === undefined ? [] : [voce.chiamata.client]));
    const fuori = ids.filter((id) => voceClienteCompleto(ctx, id) === undefined).sort();
    expect(fuori).toEqual([...DEL_COMPLETO, ...DI_NESSUNO].sort());
    for (const id of VOCI_PANNELLI.keys()) expect(ids).toContain(id);
  });
});
