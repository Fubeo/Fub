// Il bottone e il menu dello spazio di lavoro nella banda (piano K6, T7). Sono
// due funzioni pure sul DOM e sulla superficie: la banda (`status-band.ts`) le
// chiama, e il test le prova senza la pagina intera.
import type { SurfaceWorkspace } from "../../../editors/core/registry";
import { t } from "../../../i18n/strings";
import { iconEl } from "../../../ui/icons";

/// Il bottone dello spazio di lavoro del disegno a fuoco (T7), prima della
/// modalità: la figura, il nome dello spazio in uso e la freccia, come la
/// modalità. Senza una superficie che lo offre, il bottone sparisce.
export function drawWorkspaceButton(button: HTMLElement, space: SurfaceWorkspace | null): void {
  if (!space) {
    button.hidden = true;
    if (button.firstChild) button.replaceChildren();
    button.removeAttribute("aria-label");
    return;
  }
  const current = space.current();
  if (!button.querySelector(":scope > .status-workspace-name")) {
    const glyph = iconEl("draw-workspace");
    const name = document.createElement("span");
    name.className = "status-workspace-name";
    const arrow = document.createElement("span");
    arrow.className = "status-workspace-arrow";
    arrow.setAttribute("aria-hidden", "true");
    const chevron = iconEl("chevron-up");
    if (chevron) arrow.append(chevron);
    button.replaceChildren(...(glyph ? [glyph] : []), name, arrow);
  }
  const name = button.querySelector<HTMLElement>(":scope > .status-workspace-name")!;
  if (name.textContent !== current.name) name.textContent = current.name;
  button.setAttribute("aria-label", t("frame.workspace.current", { name: current.name }));
  button.hidden = false;
}

/// Le voci del menu stanno col contratto (`editors/core/workspace-menu.ts`):
/// le chiede anche la banda del disegno, che non conosce la shell.
export { workspaceMenuItems } from "../../../editors/core/workspace-menu";
