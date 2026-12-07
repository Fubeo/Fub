// La pillola (usata sul telefono): a riposo dice dove sei — il documento del
// foglio a fuoco, la cartella in grafite, il titolo in inchiostro; senza
// documento resta l'invito. Premuta apre il lanciatore.
import { t } from "../../../i18n/strings";
import { pageName } from "../../../rules/mirrored";
import { on, state } from "../../../state/store";
import { icon } from "../../../ui/icons";
import type { Lifetime } from "../../../ui/lifetime";
import { readKeys } from "../../../ui/key-reading";
import { setTooltip } from "../../../ui/tooltip";
import { chordOf, keepLabelled, run } from "./commands";
import { byId } from "./dom";

/** Il comando che la pillola preme. */
export const PILL_COMMAND = "shell.switcher";
/** Senza un vault non c'è niente da aprire: restano i comandi. */
export const PILL_COMMAND_WITHOUT_VAULT = "shell.palette";

const SEPARATOR = " › ";

/** La cartella di un documento come la si legge: `a/b/Nota.md` → `a › b`. */
export function pillPath(doc: string): string {
  const parts = doc.split("/").filter(Boolean);
  parts.pop();
  return parts.join(SEPARATOR);
}

export function mountPill(lifetime: Lifetime): void {
  const pill = byId<HTMLButtonElement>("pill");
  if (!pill) return;
  const path = byId("pill-path");
  const title = byId("pill-title");
  const key = byId("pill-key");
  const glyph = byId("pill-icon");
  if (glyph) glyph.innerHTML = icon("search");

  const draw = (): void => {
    const doc = state.currentDoc;
    const folder = doc ? pillPath(doc) : "";
    if (path) {
      path.textContent = folder === "" ? "" : `${folder}${SEPARATOR}`;
      path.hidden = folder === "";
    }
    if (title) title.textContent = doc ? pageName(doc) : t("frame.pill.empty");
    pill.toggleAttribute("data-empty", !doc);
    // Il riquadro dei tasti si legge come nei menu, «Ctrl O» (UX-023); il
    // suggerimento resta col «+» come quelli di tutti gli altri bottoni.
    const chord = chordOf(PILL_COMMAND);
    if (key) {
      key.textContent = readKeys(chord);
      key.hidden = chord === "";
    }
    pill.setAttribute("aria-label", doc ? t("frame.pill.at", { title: pageName(doc) }) : t("frame.pill"));
    setTooltip(pill, chord ? `${t("frame.pill.hint")} (${chord})` : t("frame.pill.hint"));
  };
  keepLabelled(lifetime, draw);
  lifetime.add(on("active-doc", draw));
  lifetime.add(on("vault", draw));
  lifetime.add(on("documents", draw));

  lifetime.listen(pill, "click", (event) => {
    event.stopPropagation();
    run(state.vaultRoot ? PILL_COMMAND : PILL_COMMAND_WITHOUT_VAULT);
  });
}
