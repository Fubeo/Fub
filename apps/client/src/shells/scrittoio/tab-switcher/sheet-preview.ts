// L'anteprima dei fogli di calcolo nel commutatore dei file aperti (T45 del
// piano `piano/cornice-office`): l'angolo in alto del foglio, letto dal
// provider con la miniatura di `editors/grid/thumb.ts`, e sotto la cartella,
// quanti fogli ha e dove si vede. Di un file rotto, protetto o che non c'è più
// restano le righe, senza miniatura.
import type { ReadOnlyGridPort } from "../../../editors/grid/sola-lettura";
import { t } from "../../../i18n/strings";
import type { Lifetime } from "../../../ui/lifetime";
import { appendMeta, registerSwitcherPreview, type SwitcherPreviewContext } from "./preview";

/// Le estensioni che l'editor dei fogli apre (`editors/core/component-surfaces.ts`).
const KINDS = ["xlsx", "xlsm", "xltx", "xltm"] as const;

export function mountSheetPreview(lifetime: Lifetime, port: ReadOnlyGridPort): void {
  const render = async (ctx: SwitcherPreviewContext): Promise<void> => {
    const { tab } = ctx;
    if (tab.k !== "doc") return;
    // Caricata alla prima anteprima di un foglio: chi non ne ha non la paga.
    const thumb = await import("../../../editors/grid/thumb")
      .then(({ gridThumb }) => gridThumb(tab.doc, port, ctx.signal))
      .catch(() => null);
    if (ctx.signal.aborted) return;
    if (thumb) ctx.host.append(thumb.element);
    appendMeta(ctx.host, [
      { icon: "folder", text: ctx.folder || t("finestra.switcher.vault") },
      ...(thumb ? [{ icon: "f-xlsx", text: thumb.info }] : []),
      { icon: "eye", text: ctx.where },
    ]);
  };
  for (const kind of KINDS) lifetime.add(registerSwitcherPreview(kind, render));
}
