// Gli strumenti del Semplice che passano dal motore del disegno (Piano 8 T4):
// la tabella spostata da `gesti.ts`, le tre forme nuove del Semplice
// (`roundedRect`, `polygon`, `star`) e la preparazione della loro famiglia
// nel motore senza importare nulla da `completo/`.

import { DRAWING_COMMAND_FAMILY_PREPARE, type DrawingTool, type DrawingToolState } from "../../../host/contract";
import { shapesOf, type ShapeOptions } from "../preferences";
import type { ToolId } from "../tools/registry";
import type { MotoreDelDisegno } from "./gesti";

/// Quanto la preparazione della famiglia nel Semplice aspetta l'apertura del motore.
const ATTESA_APERTURA_SEMPLICE_MS = 2_000;

/// Gli strumenti del disegno che passano dal motore, col loro nome nel contratto.
export const STRUMENTI_DEL_MOTORE: ReadonlyMap<ToolId, DrawingTool> = new Map<ToolId, DrawingTool>([
  ["select", "select"],
  ["rect", "rect"],
  ["roundedRect", { engine: { id: "roundedRectangle" } }],
  ["ellipse", "ellipse"],
  ["polygon", { engine: { id: "polygon" } }],
  ["star", { engine: { id: "star" } }],
  ["line", "line"],
  ["arrow", "arrow"],
  ["text", "text"],
]);

export type FormaSempliceId = "roundedRect" | "polygon" | "star";

export interface FormaSempliceSpec {
  readonly toolId: FormaSempliceId;
  readonly engineId: "roundedRectangle" | "polygon" | "star";
  readonly family: "forme";
  readonly optionKey: "cornerRadius" | "sides" | "points";
  readonly prefKey: keyof ShapeOptions;
}

export const FORME_SEMPLICE: Readonly<Record<FormaSempliceId, FormaSempliceSpec>> = {
  roundedRect: { toolId: "roundedRect", engineId: "roundedRectangle", family: "forme", optionKey: "cornerRadius", prefKey: "radius" },
  polygon: { toolId: "polygon", engineId: "polygon", family: "forme", optionKey: "sides", prefKey: "sides" },
  star: { toolId: "star", engineId: "star", family: "forme", optionKey: "points", prefKey: "points" },
};

export function formaSempliceSpec(id: ToolId): FormaSempliceSpec | null {
  return id === "roundedRect" || id === "polygon" || id === "star" ? FORME_SEMPLICE[id] : null;
}

/// Vero per gli strumenti del Semplice che esistono soltanto col motore del disegno.
export function strumentoRichiedeMotore(id: ToolId): boolean {
  return formaSempliceSpec(id) !== null;
}

/// Vero se lo strumento del Semplice può essere usato con lo stato attuale del motore.
export function strumentoSempliceDisponibile(id: ToolId, motore: MotoreDelDisegno | undefined): boolean {
  if (!strumentoRichiedeMotore(id)) return true;
  if (!motore) return false;
  return motore.adesso() !== null;
}

export type EsitoPreparaSemplice = "pronta" | { readonly errore: "no-memory" | "motore" } | null;

/// Prepara la famiglia nel motore (`disegno.famiglia.prepara`) per uno strumento del Semplice.
export async function preparaStrumentoSemplice(
  motore: MotoreDelDisegno | undefined,
  id: ToolId,
): Promise<EsitoPreparaSemplice> {
  const spec = formaSempliceSpec(id);
  if (!spec) return "pronta";
  if (!motore) return { errore: "motore" };
  const sessione = await motore.pronta(ATTESA_APERTURA_SEMPLICE_MS);
  if (!sessione) return { errore: "motore" };
  const esito = await sessione.comando({
    id: DRAWING_COMMAND_FAMILY_PREPARE,
    selection: [],
    value: { famiglia: spec.family },
  });
  if (esito === null) return null;
  if ("kind" in esito) return { errore: "motore" };
  if (esito.refused === "no_memory") return { errore: "no-memory" };
  if (esito.refused !== null) return { errore: "motore" };
  const stato = (esito.reading as { stato?: unknown } | null | undefined)?.stato;
  return stato === "pronta" || stato === "in-corso" ? "pronta" : { errore: "motore" };
}

/// Invia al motore l'opzione di partenza (raggio, lati o punte) della forma semplice scelta.
export function inviaOpzioneFormaSemplice(
  opzioneMotore: (id: string, chiave: string, valore: unknown) => void,
  id: ToolId,
  shapes: ShapeOptions,
): boolean {
  const spec = formaSempliceSpec(id);
  if (!spec) return false;
  opzioneMotore(spec.engineId, spec.optionKey, shapes[spec.prefKey]);
  return true;
}

/// Se il motore ha rifiutato o adattato un'opzione, allinea le preferenze al valore tenuto dal motore.
export function allineaFormaDaStatoMotore(
  id: ToolId,
  state: DrawingToolState | null | undefined,
  current: ShapeOptions,
): ShapeOptions | null {
  const spec = formaSempliceSpec(id);
  if (!spec || !state || !state.options) return null;
  const raw = (state.options as Record<string, unknown>)[spec.optionKey];
  if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
  const next = shapesOf({ ...current, [spec.prefKey]: raw });
  return next[spec.prefKey] === current[spec.prefKey] ? null : next;
}
