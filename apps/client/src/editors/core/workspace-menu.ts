// Le voci del menu dello spazio di lavoro di una superficie (piano K6, T7):
// le stesse per il bottone della riga della finestra (`shells/scrittoio/
// frame/workspace-button.ts`) e per «Spazio» nella banda del disegno, che le
// legge dal contratto `SurfaceWorkspace` senza conoscere la shell.
import { t } from "../../i18n/strings";
import type { MenuItem } from "../../ui/menu";
import type { SurfaceWorkspace } from "./registry";

/// Le voci del menu dello spazio: prima gli spazi (con una riga fra i gruppi),
/// poi le azioni, dopo una riga. Uno spazio spento dice il perché, al posto
/// della descrizione.
export function workspaceMenuItems(space: SurfaceWorkspace): MenuItem[] {
  const current = space.current();
  const groups: Record<string, string> = {
    completo: t("frame.workspace.group.completo"),
    salvato: t("frame.workspace.group.salvati"),
  };
  const items: MenuItem[] = [];
  let previous: string | null = null;
  for (const choice of space.choices()) {
    const group = choice.group === "base" ? undefined : groups[choice.group];
    const separator = previous !== null && choice.group !== previous;
    previous = choice.group;
    const description = choice.enabled ? choice.description : choice.reason;
    items.push({
      label: choice.name,
      ...(description ? { description } : {}),
      choice: "radio",
      checked: choice.id === current.id,
      selected: choice.id === current.id,
      disabled: !choice.enabled,
      ...(group !== undefined ? { group } : {}),
      ...(separator ? { separator: true } : {}),
      run: () => space.choose(choice.id),
    });
  }
  space.actions().forEach((action, index) => {
    items.push({
      label: action.label,
      ...(action.description ? { description: action.description } : {}),
      disabled: !action.enabled,
      ...(index === 0 && items.length > 0 ? { separator: true } : {}),
      run: action.run,
    });
  });
  return items;
}
