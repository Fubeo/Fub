/// La frase di un «Annulla» che non è riuscito, col nome del documento rimasto
/// com'era: chi intanto è passato a un'altra nota sa quale guardare.

import type { Undo, UndoStep } from "../host/contract";
import { errorText } from "../host/errors";
import { t } from "../i18n/strings";
import { pageName } from "../rules/mirrored";

/// Il documento di un passo: quello che riscrive, quello del comando, o quello
/// che torna dal cestino.
function docOf(step: UndoStep): string | null {
  if (step.kind === "edit") return step.value.doc;
  const args = (step.args ?? {}) as { doc?: unknown; entry?: unknown; to?: unknown };
  const doc = args.doc ?? (args.entry === undefined ? undefined : args.to);
  return typeof doc === "string" ? doc : null;
}

/// Il nome del solo documento che i passi toccano: `undefined` se sono di più,
/// o se un passo non ne dice uno.
function oneName(steps: readonly UndoStep[] | undefined): string | undefined {
  const docs = new Set((steps ?? []).map(docOf));
  const [doc] = docs;
  return docs.size === 1 && doc ? pageName(doc) : undefined;
}

/// La frase di `key` per l'annullamento `undo` finito con `error`. `name` è il
/// nome di ciò che si annullava, per chi lo sa meglio dei passi (una cartella).
export function undoFailed(
  key: "trash.undo_failed" | "commands.undo_failed",
  undo: Pick<Undo, "steps"> | null,
  error: unknown,
  name = oneName(undo?.steps),
): string {
  const reason = errorText(error);
  return name === undefined ? t(key, { reason }) : t(`${key}_doc`, { doc: name, reason });
}
