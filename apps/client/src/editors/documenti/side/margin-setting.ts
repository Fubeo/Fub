// L'impostazione «Commenti a margine nei documenti» (`editor.rich-comment-margin`).
import { settings } from "../../../host/query";
import { onEvent } from "../../../state/kernel";

/** L'impostazione che mostra i commenti a margine (`editor_specs.rs`): accesa se non si legge. */
export const RICH_COMMENT_MARGIN_KEY = "editor.rich-comment-margin";

/**
 * Segue l'impostazione dei commenti a margine: `apply` ora e a ogni cambio,
 * finché non si chiama il disposer. Un'impostazione che non si legge lascia i
 * commenti accesi, come il loro valore di partenza.
 */
export function followCommentMargin(apply: (on: boolean) => void): () => void {
  let generation = 0;
  let stopped = false;
  const load = async () => {
    const mine = ++generation;
    let on = true;
    try {
      const entries = await settings();
      on = entries.find((entry) => entry.spec.key === RICH_COMMENT_MARGIN_KEY)?.value !== false;
    } catch {
      on = true;
    }
    if (!stopped && mine === generation) apply(on);
  };
  const stop = onEvent("setting_changed", (event) => {
    if (event.key === RICH_COMMENT_MARGIN_KEY) void load();
  });
  void load();
  return () => {
    stopped = true;
    stop();
  };
}
