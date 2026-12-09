// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SettingEntry } from "../host/contract";
import type { SurfaceMode } from "../editors/core/registry";

// I riquadri e la modalità li tiene il controller: qui un doppio che ne ha
// soltanto le tre domande che il menu fa, e che si segna in quale riquadro
// `setMode` cambia, leggendo `layout.focus` come il vero.
const fake = vi.hoisted(() => ({
  panes: new Map<string, { id: string; surface?: { modes: readonly SurfaceMode[] }; mode?: string }>(),
  calls: [] as [string, string][],
}));
vi.mock("./document-controller", async () => {
  const layout = await import("./layout");
  const { modeById } = await import("../editors/core/surface-modes");
  return {
    paneOf: (id: string) => fake.panes.get(id),
    // Come il vero: anche un id di prima (`formerIds`) nomina la sua modalità.
    selectedMode: (r: { surface?: { modes: readonly SurfaceMode[] }; mode?: string } | undefined) =>
      (r?.surface ? modeById(r.surface.modes, r.mode) : undefined) ?? r?.surface?.modes[0],
    setMode: async (mode: string) => {
      fake.calls.push([layout.layout.focus, mode]);
    },
  };
});

/// Le scorciatoie cambiate dalla persona arrivano dalle impostazioni.
const fromBackend = vi.fn(async (): Promise<SettingEntry[]> => []);
vi.mock("../host/query", async (original) => ({
  ...(await original<typeof import("../host/query")>()),
  settings: () => fromBackend(),
}));

import { MARKDOWN_MODES } from "../editors/text/profiles/markdown/surface";
import { SVG_MODES } from "../editors/text/profiles/svg";
import { RICH_MODES } from "../editors/rich/surface";
import { useRichIcons } from "../editors/rich/icons";
import { PDF_MODES, VECTOR_MODES, VECTOR_PANE_MODES } from "../editors/spatial/modes";
import { CANVAS_MODES } from "../editors/canvas/surface";
import { loadKeyOverrides, registerShellCommand, resetShellCommands } from "../ui/commands";
import { icon, registerIcon } from "../ui/icons";
import { closeContextMenu } from "../ui/menu";
import { closePane, defaultLayout, layout, setLayout, split } from "./layout";
import { emit } from "./store";
import { graphModeSummary, modeIcon, modeMenuItems, openModeMenu } from "./mode-menu";
import { registerGraphPane, type GraphMode } from "../panels/graph-pane";

function settingEntry(key: string, value: string): SettingEntry {
  return {
    spec: {
      key,
      label: key,
      description: "",
      group: "",
      scope: "machine",
      kind: { kind: "text", default: "" },
      program_writable: false,
    },
    value,
    source: "machine",
  } as SettingEntry;
}

/// I quattro comandi delle modalità, con gli accordi della tabella generata.
/// I veri li registra il controller, che qui è un doppio.
function registerModeCommands(): void {
  for (const id of ["shell.mode.reading", "shell.mode.live", "shell.mode.source", "shell.mode.blocks"] as const) {
    registerShellCommand({ id, title: "commands.mode.live", description: "commands.mode.live.desc", layer: "profile", run: () => {} });
  }
}

function paneWith(id: string, modes: readonly SurfaceMode[], mode?: string): void {
  fake.panes.set(id, { id, surface: { modes }, mode });
}

const labels = (paneId: string) => modeMenuItems(paneId).map((item) => item.label);
const separators = (paneId: string) => modeMenuItems(paneId).flatMap((item, index) => (item.separator ? [index] : []));

beforeEach(async () => {
  fake.panes.clear();
  fake.calls.length = 0;
  setLayout(defaultLayout());
  resetShellCommands();
  registerModeCommands();
  fromBackend.mockResolvedValue([]);
  await loadKeyOverrides();
  document.body.innerHTML = "";
});

afterEach(() => {
  closeContextMenu();
});

describe("l'ordine del menu delle modalità", () => {
  it("Markdown: Scrittura, Sorgente, Lettura, senza righe come nel simulatore", () => {
    paneWith(layout.focus, MARKDOWN_MODES);
    expect(labels(layout.focus)).toEqual(["Scrittura", "Sorgente", "Lettura"]);
    expect(separators(layout.focus)).toEqual([]);
  });

  it("Markdown: accanto a ogni modalità una frase dice che cosa è, come nel simulatore", () => {
    paneWith(layout.focus, MARKDOWN_MODES);
    expect(modeMenuItems(layout.focus).map((item) => item.description)).toEqual([
      "Si scrive sulla pagina, coi blocchi",
      "Il Markdown com'è sul disco",
      "La nota com'è, senza cursore",
    ]);
  });

  it("un riquadro salvato nei Blocchi di prima segna Scrittura, e i Blocchi non sono una voce", () => {
    paneWith(layout.focus, MARKDOWN_MODES, "blocks");
    const items = modeMenuItems(layout.focus);
    expect(items.map((item) => item.label)).toEqual(["Scrittura", "Sorgente", "Lettura"]);
    expect(items.filter((item) => item.checked).map((item) => item.label)).toEqual(["Scrittura"]);
  });

  it("SVG: Diviso, Sorgente, Anteprima", () => {
    paneWith(layout.focus, SVG_MODES);
    expect(labels(layout.focus)).toEqual(["Diviso", "Sorgente", "Anteprima"]);
    expect(separators(layout.focus)).toEqual([]);
  });

  it("il documento: Pagina, Scrittura, Lettura", () => {
    paneWith(layout.focus, RICH_MODES);
    expect(labels(layout.focus)).toEqual(["Pagina", "Scrittura", "Lettura"]);
    expect(separators(layout.focus)).toEqual([]);
  });

  it("il disegno e le annotazioni, come nel simulatore: Visualizzazione in cima, poi Modifica, con le loro frasi", () => {
    paneWith(layout.focus, VECTOR_MODES);
    expect(labels(layout.focus)).toEqual(["Visualizzazione", "Modifica"]);
    expect(separators(layout.focus)).toEqual([]);
    expect(modeMenuItems(layout.focus).map((item) => item.description)).toEqual([
      "Si guarda: si sposta e si ingrandisce, niente cambia",
      "Compare l'astuccio: si sceglie, si disegna, si ritocca",
    ]);
    paneWith(layout.focus, PDF_MODES);
    expect(labels(layout.focus)).toEqual(["Visualizzazione", "Modifica"]);
  });

  it("il disegno in un riquadro ha anche Sorgente, in fondo, con l'icona del codice", () => {
    paneWith(layout.focus, VECTOR_PANE_MODES);
    expect(labels(layout.focus)).toEqual(["Visualizzazione", "Modifica", "Sorgente"]);
    expect(modeMenuItems(layout.focus).map((item) => item.icon)).toEqual(["owl", "pencil", "code"]);
    expect(modeMenuItems(layout.focus)[2]!.description).toBe("Il testo del file: ciò che scrivi cambia il disegno");
  });

  it("senza lettura non c'è nessuna riga", () => {
    paneWith(layout.focus, MARKDOWN_MODES.filter((mode) => mode.contextMode !== "reading"));
    expect(labels(layout.focus)).toEqual(["Scrittura", "Sorgente"]);
    expect(separators(layout.focus)).toEqual([]);
  });

  it("una modalità sola, o nessun riquadro: nessuna voce", () => {
    paneWith(layout.focus, [MARKDOWN_MODES[0]!]);
    expect(modeMenuItems(layout.focus)).toEqual([]);
    expect(modeMenuItems("nessuno")).toEqual([]);
  });

  it("la voce accesa è scelta e segnata, le altre no; ognuna è una scelta fra alternative", () => {
    paneWith(layout.focus, MARKDOWN_MODES, "source");
    const items = modeMenuItems(layout.focus);
    expect(items.every((item) => item.choice === "radio")).toBe(true);
    expect(items.filter((item) => item.checked).map((item) => item.label)).toEqual(["Sorgente"]);
    expect(items.filter((item) => item.selected).map((item) => item.label)).toEqual(["Sorgente"]);
  });
});

describe("le icone delle modalità", () => {
  it("le dichiarate, e per le altre quella del ruolo", () => {
    paneWith(layout.focus, MARKDOWN_MODES);
    expect(modeMenuItems(layout.focus).map((item) => item.icon)).toEqual(["pencil", "code", "owl"]);
    paneWith(layout.focus, VECTOR_MODES);
    expect(modeMenuItems(layout.focus).map((item) => item.icon), "la civetta e la matita, sempre caricate").toEqual(["owl", "pencil"]);
  });

  it("il Diviso dell'SVG ha `split`, che disegna la cornice; senza la cornice, la penna del suo ruolo", () => {
    paneWith(layout.focus, SVG_MODES);
    expect(modeMenuItems(layout.focus).map((item) => item.icon)).toEqual(["pen", "code", "owl"]);
    const retire = registerIcon("split", ["M5 4h14v16H5z", "M12 4v16"]);
    try {
      expect(modeMenuItems(layout.focus).map((item) => item.icon)).toEqual(["split", "code", "owl"]);
    } finally {
      retire();
    }
  });

  it("il documento ha le sue, quando il documento le ha registrate", () => {
    paneWith(layout.focus, RICH_MODES);
    const retire = useRichIcons();
    try {
      expect(modeMenuItems(layout.focus).map((item) => item.icon)).toEqual(["page", "pencil", "owl"]);
    } finally {
      retire();
    }
  });

  it("la lavagna, come nel simulatore: Modifica con la matita e la sorgente col ruolo, senza la riga", () => {
    paneWith(layout.focus, CANVAS_MODES);
    const items = modeMenuItems(layout.focus);
    expect(items.map((item) => item.label)).toEqual(["Modifica", "Sorgente"]);
    expect(items.map((item) => item.icon)).toEqual(["pencil", "code"]);
    expect(icon("pencil")).not.toBe("");
    expect(separators(layout.focus)).toEqual([]);
    // La lavagna aperta sulla sorgente ha le stesse voci e le stesse figure.
    paneWith(layout.focus, CANVAS_MODES, "source");
    expect(modeMenuItems(layout.focus).map((item) => [item.label, item.icon, item.checked])).toEqual([
      ["Modifica", "pencil", false],
      ["Sorgente", "code", true],
    ]);
  });

  it("un'icona che il set non sa disegnare vale quella del ruolo", () => {
    const byId = (id: string) => MARKDOWN_MODES.find((mode) => mode.id === id)!;
    const mode: SurfaceMode = { ...byId("live_preview"), icon: "nessuna-figura" };
    expect(modeIcon(mode)).toBe("pen");
    expect(modeIcon({ ...byId("source"), icon: undefined })).toBe("code");
  });

  it("ogni icona di serie delle modalità e del cassetto si disegna", () => {
    for (const name of ["pen", "blocks", "code", "eye", "owl", "pencil", "compose", "sort", "clock", "chevron-up"]) {
      expect(icon(name), name).not.toBe("");
    }
  });
});

describe("le scorciatoie delle modalità", () => {
  it("sono quelle dei comandi: Lettura ha un tasto, Scrittura e Sorgente no", () => {
    paneWith(layout.focus, MARKDOWN_MODES);
    const hints = Object.fromEntries(modeMenuItems(layout.focus).map((item) => [item.label, item.hint]));
    expect(hints).toEqual({ Scrittura: undefined, Sorgente: undefined, Lettura: "Ctrl+E" });
  });

  it("una scorciatoia cambiata dalla persona compare al posto della dichiarata", async () => {
    fromBackend.mockResolvedValue([settingEntry("keys.shell.mode.source", "Mod-Alt-s"), settingEntry("keys.shell.mode.reading", "")]);
    await loadKeyOverrides();
    paneWith(layout.focus, MARKDOWN_MODES);
    const hints = Object.fromEntries(modeMenuItems(layout.focus).map((item) => [item.label, item.hint]));
    expect(hints).toEqual({ Scrittura: undefined, Sorgente: "Ctrl+Alt+S", Lettura: undefined });
  });

  it("del documento solo la prima scrittura porta il tasto della Live, e Lettura non ha Ctrl+E", async () => {
    // In un documento `Mod-e` centra, come in Word e nel simulatore (`docx-cmd.js`).
    fromBackend.mockResolvedValue([settingEntry("keys.shell.mode.live", "Mod-Alt-l")]);
    await loadKeyOverrides();
    paneWith(layout.focus, RICH_MODES);
    expect(modeMenuItems(layout.focus).map((item) => item.hint)).toEqual(["Ctrl+Alt+L", undefined, undefined]);
  });
});

describe("la scelta cambia il riquadro del menu", () => {
  it("il riquadro senza fuoco, col bottone che non prende il fuoco: cambia lui e non l'altro", () => {
    const left = layout.focus;
    const right = split(left, "row")!;
    paneWith(left, MARKDOWN_MODES);
    paneWith(right, MARKDOWN_MODES);
    expect(layout.focus).toBe(right);
    const anchor = document.createElement("button");
    document.body.append(anchor);
    openModeMenu(anchor, left);
    expect(layout.focus).toBe(left);
    expect(anchor.getAttribute("aria-expanded")).toBe("true");
    // Il menu, chiudendosi, rende il fuoco all'editor dell'altro riquadro.
    const sorgente = [...document.querySelectorAll<HTMLElement>("#context-menu [role=menuitemradio]")]
      .find((item) => item.querySelector(".menu-label")?.textContent === "Sorgente")!;
    layout.focus = right;
    sorgente.click();
    expect(fake.calls).toEqual([[left, "source"]]);
    expect(anchor.getAttribute("aria-expanded")).toBe("false");
  });

  it("il riquadro chiuso col menu aperto: la voce non fa niente e non lancia", () => {
    const left = layout.focus;
    paneWith(left, MARKDOWN_MODES);
    const items = modeMenuItems(left);
    fake.panes.delete(left);
    expect(() => items[2]!.run!()).not.toThrow();
    expect(fake.calls).toEqual([]);
  });

  it("chiuso senza scegliere, l'ancora torna chiusa e `onClose` lo sa", () => {
    paneWith(layout.focus, MARKDOWN_MODES);
    const anchor = document.createElement("button");
    document.body.append(anchor);
    const onClose = vi.fn();
    openModeMenu(anchor, layout.focus, { onClose });
    closeContextMenu();
    expect(anchor.getAttribute("aria-expanded")).toBe("false");
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(fake.calls).toEqual([]);
  });

  it("il riquadro che si chiude col menu aperto chiude anche il menu", () => {
    const left = layout.focus;
    const right = split(left, "row")!;
    paneWith(right, MARKDOWN_MODES);
    const anchor = document.createElement("button");
    document.body.append(anchor);
    openModeMenu(anchor, right);
    expect(document.querySelector("#context-menu [role=menuitemradio]")).not.toBeNull();
    // Un cambio di layout che lascia il riquadro non chiude niente.
    emit("layout");
    expect(anchor.getAttribute("aria-expanded")).toBe("true");
    closePane(right);
    emit("layout");
    expect(anchor.getAttribute("aria-expanded")).toBe("false");
  });
});

describe("le modalità del grafo nel selettore del riquadro (T24)", () => {
  it("con un grafo in «esplora» rende Esplora spuntato e Modifica, e la scelta chiama setGraphMode", () => {
    const left = layout.focus;
    const right = split(left, "row")!;
    paneWith(right, MARKDOWN_MODES);

    const paneEl = document.createElement("section");
    paneEl.dataset.pane = left;
    const host = document.createElement("div");
    paneEl.append(host);
    document.body.append(paneEl);

    const setModeSpy = vi.fn();
    const gp = registerGraphPane(host, {
      setMode: (mode: GraphMode) => {
        setModeSpy(mode);
        gp.update({ mode });
      },
      note: () => null,
    });

    try {
      expect(graphModeSummary(left)).toEqual({ icon: "owl", label: "Esplora" });
      const items = modeMenuItems(left);
      expect(items.map((item) => [item.label, item.icon, item.choice, item.checked, item.selected])).toEqual([
        ["Esplora", "owl", "radio", true, true],
        ["Modifica", "pencil", "radio", false, false],
      ]);
      expect(items.map((item) => item.description)).toEqual([
        "Si guarda e si naviga: un clic apre la nota",
        "Si dispongono i nodi, si regolano aspetto e forze",
      ]);

      // Scegliere «Modifica» sposta il fuoco sul riquadro del grafo e chiama setGraphMode.
      expect(layout.focus).toBe(right);
      items[1]!.run!();
      expect(layout.focus).toBe(left);
      expect(setModeSpy).toHaveBeenCalledWith("modifica");
      expect(graphModeSummary(left)).toEqual({ icon: "pencil", label: "Modifica" });
    } finally {
      gp.dispose();
    }
  });
});
