// La barretta del Semplice sopra la scelta (Piano 8 T13):
// decide in modo puro (senza DOM) quali pulsanti mostrare dalla scelta e dallo
// strumento, fedele a `PLAN-ui/sorgenti/svg-modi.js` 559–574 (`svxBarPaint`).

export type BarrettaButtonId =
  | "nodes"
  | "text"
  | "dup"
  | "rot"
  | "lock"
  | "unlock"
  | "del"
  | "more"
  | "smooth"
  | "corner"
  | "rem"
  | "done";

export interface BarrettaButton {
  readonly id: BarrettaButtonId;
  readonly icon: string;
  readonly label: string;
  readonly textButton?: true;
  readonly disabled?: boolean;
  readonly disabledReason?: string;
  readonly hasMenu?: true;
}

export type BarrettaEntry = BarrettaButton | "|";

export interface BarrettaInput {
  readonly workspace: "simple" | "full";
  readonly mode: "draw" | "read";
  readonly tool: string;
  readonly healthy: boolean;
  readonly dragging: boolean;
  readonly selectionCount: number;
  readonly singleEditableShape: boolean;
  readonly singleText: boolean;
  readonly locked: boolean;
  readonly readOnly: boolean;
  readonly nodesMode: boolean;
  readonly selectedNodesCount?: number;
  readonly activeNodeKind?: "corner" | "smooth" | null;
}

export function barrettaVisible(input: BarrettaInput): boolean {
  if (input.workspace !== "simple" || input.mode !== "draw" || !input.healthy || input.dragging) return false;
  if (input.selectionCount < 1) return false;
  return input.tool === "select" || input.nodesMode;
}

export function barrettaEntries(input: BarrettaInput): readonly BarrettaEntry[] {
  if (!barrettaVisible(input)) return [];

  if (input.nodesMode) {
    const none = (input.selectedNodesCount ?? 0) === 0 || input.readOnly;
    const isCorner = input.activeNodeKind !== "smooth";
    return [
      {
        id: isCorner ? "smooth" : "corner",
        icon: isCorner ? "svx-smooth" : "svx-corner",
        label: isCorner ? "Rendi curvo" : "Rendi spigolo",
        disabled: none,
      },
      {
        id: "rem",
        icon: "minus",
        label: "Togli il punto",
        disabled: none,
      },
      "|",
      {
        id: "done",
        icon: "check",
        label: "Fine",
        textButton: true,
      },
    ];
  }

  const out: BarrettaEntry[] = [];
  const mutDisabled = input.readOnly || input.locked;
  const mutReason = input.readOnly ? "read-only" : input.locked ? "locked" : undefined;

  if (input.selectionCount === 1 && input.singleEditableShape && !input.locked) {
    out.push({ id: "nodes", icon: "svx-direct", label: "Punti", disabled: input.readOnly, disabledReason: input.readOnly ? "read-only" : undefined });
  }
  if (input.selectionCount === 1 && input.singleText && !input.locked) {
    out.push({ id: "text", icon: "text", label: "Scrivi", disabled: input.readOnly, disabledReason: input.readOnly ? "read-only" : undefined });
  }

  out.push(
    { id: "dup", icon: "svx-dup", label: "Duplica", disabled: mutDisabled, disabledReason: mutReason },
    { id: "rot", icon: "svx-rot", label: "Ruota di 90°", disabled: mutDisabled, disabledReason: mutReason },
    input.locked
      ? { id: "unlock", icon: "unlock", label: "Sblocca", disabled: input.readOnly, disabledReason: input.readOnly ? "read-only" : undefined }
      : { id: "lock", icon: "lock", label: "Blocca", disabled: input.readOnly, disabledReason: input.readOnly ? "read-only" : undefined },
    { id: "del", icon: "trash", label: "Elimina", disabled: mutDisabled, disabledReason: mutReason },
    "|",
    { id: "more", icon: "more", label: "Altro", hasMenu: true },
  );
  return out;
}
