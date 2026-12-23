// I fogli dello Scrittoio: ciò che la shell aggiunge alla vista dei riquadri.
//
// La vista (`panels/document.ts`) disegna linguette, testata e contenuto, e il
// controllore (`state/document-controller.ts`) ne possiede lo stato. Qui sta
// solo ciò che è di questa cornice — il movimento delle linguette, il «+» — e
// si appoggia al DOM che la vista scrive, senza possederlo.
import type { Lifetime } from "../../ui/lifetime";
import { mountDesk } from "./sheets/desk";
import { mountHeadingThread } from "./sheets/heading-thread";
import { mountLinkButton } from "./sheets/link-button";
import { mountLinkCards } from "./sheets/link-card";
import { mountLinkDrag } from "./sheets/link-drag";
import { mountPaneDrag } from "./sheets/pane-drag";
import { mountSaveState } from "./sheets/save-state";
import { mountTabDrop } from "./sheets/tab-drop";
import { mountTabStrips } from "./sheets/tab-strip";
import { mountTitleRename } from "./sheets/title-rename";
import { mountResume } from "../../state/resume";
import { mountResumePill } from "../../ui/resume-pill";
import { mountReadProgress } from "../../ui/read-progress";

export function mountSheets(lifetime: Lifetime): void {
  mountTabStrips(lifetime);
  mountTabDrop(lifetime);
  mountSaveState(lifetime);
  mountTitleRename(lifetime);
  mountDesk(lifetime);
  mountHeadingThread(lifetime);
  mountLinkCards(lifetime);
  mountLinkDrag(lifetime);
  mountPaneDrag(lifetime);
  mountLinkButton(lifetime);
  mountResume(lifetime);
  mountResumePill(lifetime);
  mountReadProgress(lifetime);
}
