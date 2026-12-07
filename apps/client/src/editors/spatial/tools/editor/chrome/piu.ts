// Il foglio «Spazio di lavoro, griglia e guide» (`svxMorePop` di `svg-modi.js`, Piano 8 T10):
// controllo a segmenti `.segm` Semplice/Completo, interruttori Griglia/Aggancia/Guide/Contorni,
// passo della griglia e azioni «Sblocca tutto N» / «Mostra tutto N».

import { createSegm } from "../../../../../kit/segm";
import type { PopoverAnchor } from "../../../../../kit/popover";
import { openLifetime, type Lifetime } from "../../../../../ui/lifetime";
import { t } from "../../../strings";
import type { Workspace } from "../../registry";
import type { LatoStrumenti } from "../foglio-vuoto";
import { openFloatingSheet, type FloatingSheetHandle } from "./fogli";

export const GRID_STEPS: readonly number[] = [4, 8, 10, 16, 20, 25, 32, 40, 50, 100];

export interface PiuSheetState {
  readonly workspace: Workspace;
  readonly gridShown: boolean;
  readonly snap: boolean;
  readonly guides: boolean;
  readonly outline: boolean;
  readonly step: number;
  readonly lockedCount: number;
  readonly hiddenCount: number;
}

export interface PiuSheetOptions {
  readonly anchor: PopoverAnchor;
  readonly side?: LatoStrumenti;
  readonly state: () => PiuSheetState;
  readonly onWorkspace: (ws: Workspace) => void;
  readonly onToggleGrid: (on: boolean) => void;
  readonly onToggleSnap: (on: boolean) => void;
  readonly onToggleGuides: (on: boolean) => void;
  readonly onToggleOutline: (on: boolean) => void;
  readonly onStep: (step: number) => void;
  readonly onUnlockAll?: () => void;
  readonly onShowAll?: () => void;
  readonly lifetime?: Lifetime;
}

export function nextGridStep(current: number, dir: -1 | 1): number {
  let idx = GRID_STEPS.findIndex((s) => s >= current);
  if (idx < 0) idx = GRID_STEPS.length - 1;
  if (dir < 0 && GRID_STEPS[idx]! > current) return GRID_STEPS[Math.max(0, idx - 1)]!;
  return GRID_STEPS[Math.max(0, Math.min(GRID_STEPS.length - 1, idx + dir))]!;
}

export function openPiuSheet(opts: PiuSheetOptions): FloatingSheetHandle {
  const life = openLifetime();
  opts.lifetime?.add(() => life.close());
  const doc = document;
  const wrap = doc.createElement("div");
  wrap.className = "draw-piu";

  const st0 = opts.state();

  // Spazio di lavoro
  const wsHeading = doc.createElement("p");
  wsHeading.className = "draw-piu-h";
  wsHeading.textContent = t("draw.cornice.piu.workspace");

  const wsNote = doc.createElement("p");
  wsNote.className = "draw-piu-note";
  const updateNote = (ws: Workspace) => {
    wsNote.textContent = t(ws === "simple" ? "draw.cornice.piu.workspace.simple_note" : "draw.cornice.piu.workspace.full_note");
  };
  updateNote(st0.workspace);

  const segm = createSegm({
    label: t("draw.cornice.piu.workspace"),
    choices: [
      { value: "simple", label: t("draw.cornice.band.space.simple") },
      { value: "full", label: t("draw.cornice.band.space.full") },
    ],
    value: st0.workspace,
    lifetime: life,
    onChange: (val) => {
      const ws: Workspace = val === "simple" ? "simple" : "full";
      updateNote(ws);
      outlineRow.hidden = ws !== "full";
      opts.onWorkspace(ws);
    },
  });
  segm.element.classList.add("draw-piu-seg");

  // Griglia e guide
  const ggHeading = doc.createElement("p");
  ggHeading.className = "draw-piu-h";
  ggHeading.textContent = t("draw.cornice.piu.grid_guides");

  const makeSwitch = (label: string, keyText: string | null, initial: boolean, onToggle: (on: boolean) => void): HTMLLabelElement => {
    const row = doc.createElement("label");
    row.className = "draw-piu-row";
    const textWrap = doc.createElement("span");
    textWrap.className = "draw-piu-label";
    textWrap.append(doc.createTextNode(label));
    if (keyText) {
      const kbd = doc.createElement("kbd");
      kbd.textContent = keyText;
      textWrap.append(kbd);
    }
    const input = doc.createElement("input");
    input.type = "checkbox";
    input.className = "setting-switch";
    input.setAttribute("role", "switch");
    input.checked = initial;
    life.listen(input, "change", () => onToggle(input.checked));
    row.append(textWrap, input);
    return row;
  };

  const gridRow = makeSwitch(t("draw.cornice.band.grid"), "#", st0.gridShown, opts.onToggleGrid);
  const snapRow = makeSwitch(t("draw.cornice.band.snap_grid"), "%", st0.snap, opts.onToggleSnap);
  const guidesRow = makeSwitch(t("draw.cornice.band.guides"), null, st0.guides, opts.onToggleGuides);
  const outlineRow = makeSwitch(t("draw.cornice.band.outline"), "Ctrl Y", st0.outline, opts.onToggleOutline);
  outlineRow.hidden = st0.workspace !== "full";

  // Passo griglia
  const stepRow = doc.createElement("div");
  stepRow.className = "draw-piu-row";
  const stepLabel = doc.createElement("span");
  stepLabel.textContent = t("draw.cornice.piu.grid_step");
  const stepBox = doc.createElement("span");
  stepBox.className = "draw-piu-step";
  let curStep = st0.step;
  const minus = doc.createElement("button");
  minus.type = "button";
  minus.className = "draw-piu-step-b";
  minus.textContent = "−";
  minus.setAttribute("aria-label", `${t("draw.cornice.piu.grid_step")} −`);
  const valEl = doc.createElement("span");
  valEl.className = "draw-piu-step-v";
  valEl.textContent = `${curStep} px`;
  const plus = doc.createElement("button");
  plus.type = "button";
  plus.className = "draw-piu-step-b";
  plus.textContent = "+";
  plus.setAttribute("aria-label", `${t("draw.cornice.piu.grid_step")} +`);

  const setStep = (next: number) => {
    curStep = next;
    valEl.textContent = `${curStep} px`;
    minus.disabled = curStep <= GRID_STEPS[0]!;
    plus.disabled = curStep >= GRID_STEPS[GRID_STEPS.length - 1]!;
    opts.onStep(curStep);
  };
  minus.disabled = curStep <= GRID_STEPS[0]!;
  plus.disabled = curStep >= GRID_STEPS[GRID_STEPS.length - 1]!;
  life.listen(minus, "click", () => setStep(nextGridStep(curStep, -1)));
  life.listen(plus, "click", () => setStep(nextGridStep(curStep, 1)));
  stepBox.append(minus, valEl, plus);
  stepRow.append(stepLabel, stepBox);

  wrap.append(wsHeading, segm.element, wsNote, ggHeading, gridRow, snapRow, guidesRow, outlineRow, stepRow);

  if (st0.lockedCount > 0 && opts.onUnlockAll) {
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.className = "draw-piu-act";
    const lbl = doc.createElement("span");
    lbl.textContent = t("draw.cornice.piu.unlock_all");
    const cnt = doc.createElement("b");
    cnt.textContent = String(st0.lockedCount);
    btn.append(lbl, cnt);
    life.listen(btn, "click", () => {
      opts.onUnlockAll?.();
      sheet.close();
    });
    wrap.append(btn);
  }

  if (st0.hiddenCount > 0 && opts.onShowAll) {
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.className = "draw-piu-act";
    const lbl = doc.createElement("span");
    lbl.textContent = t("draw.cornice.piu.show_all");
    const cnt = doc.createElement("b");
    cnt.textContent = String(st0.hiddenCount);
    btn.append(lbl, cnt);
    life.listen(btn, "click", () => {
      opts.onShowAll?.();
      sheet.close();
    });
    wrap.append(btn);
  }

  const sheet = openFloatingSheet({
    anchor: opts.anchor,
    side: opts.side,
    content: wrap,
    label: t("draw.cornice.piu.title"),
    className: "draw-piu-foglio",
    lifetime: life,
  });
  return sheet;
}
