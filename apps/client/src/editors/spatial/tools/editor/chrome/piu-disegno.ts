// Il foglio «Spazio di lavoro, griglia e guide» del disegno aperto (`piu.ts`)
// legato allo stato dell'editor: lo aprono la banda («Passo della griglia e
// altro…») e il cassetto della colonna («Griglia e guide»), come nel prototipo
// (`svxMorePop` dalla banda e da `svzDrawer`).

import type { PopoverAnchor } from "../../../../../kit/popover";
import type { Lifetime } from "../../../../../ui/lifetime";
import type { LatoStrumenti } from "../foglio-vuoto";
import type { EditorContext } from "../context";
import { openPiuSheet } from "./piu";
import type { FloatingSheetHandle } from "./fogli";

export function apriPiuDelDisegno(ctx: EditorContext, anchor: PopoverAnchor, side: LatoStrumenti, lifetime: Lifetime): FloatingSheetHandle {
  return openPiuSheet({
    anchor,
    side,
    state: () => {
      const { locked, hidden } = ctx.flaggedCounts();
      return {
        workspace: ctx.workspace,
        gridShown: ctx.grid.shown,
        snap: ctx.grid.snap,
        guides: ctx.grid.smartGuidesOff !== true,
        outline: ctx.outline,
        step: ctx.grid.step,
        lockedCount: locked,
        hiddenCount: hidden,
      };
    },
    onWorkspace: (ws) => ctx.setSpace(ws),
    onToggleGrid: (on) => ctx.changeGrid({ ...ctx.grid, shown: on }),
    onToggleSnap: (on) => ctx.changeGrid({ ...ctx.grid, snap: on }),
    onToggleGuides: (on) => ctx.changeGrid({ ...ctx.grid, smartGuidesOff: !on }),
    onToggleOutline: (on) => ctx.setOutline(on),
    onStep: (step) => ctx.changeGrid({ ...ctx.grid, step }),
    onUnlockAll: () => ctx.unflagAll("locked"),
    onShowAll: () => ctx.unflagAll("hidden"),
    lifetime,
  });
}
