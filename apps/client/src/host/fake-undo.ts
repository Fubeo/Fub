// Il registro degli annullamenti dell'host finto, come quello del kernel:
// ogni esito applicato che porta un `undo` entra in cima, e `vault.undo`
// toglie l'ultimo. Se i suoi passi sono comandi, li esegue (lo spostamento di
// una nota o di una cartella torna indietro); se non lo sono, lascia la
// richiesta a chi la sa servire (i tipi di nota, col loro testo di prima).
// Con `undoes`, i passi dell'esito da cui si annulla, rifiuta se in cima c'è
// un'altra operazione.
import type { CommandOutcome, InvokeMode, PluginError, UndoStep } from "./contract";

type Run<T> = (id: string, args: Record<string, unknown> | null, mode: InvokeMode) => T;
type JournaledRun<T> = (...call: [...Parameters<Run<T>>, undoes?: readonly UndoStep[]]) => T;

// Generico sul ritorno: chi lo avvolge resta con il tipo del suo `command`.
export function fakeUndoJournal<T>(run: Run<T>): JournaledRun<T> {
  const journal: CommandOutcome["undo"][] = [];
  return (id, args, mode, undoes) => {
    if (id === "vault.undo" && mode === "apply") {
      if (undoes && JSON.stringify(journal[journal.length - 1]?.steps) !== JSON.stringify(undoes)) {
        throw { kind: "conflict", message: "host fake: non è più l'ultima operazione del vault" } satisfies PluginError;
      }
      const last = journal.pop();
      const steps = last?.steps.filter((step) => step.kind === "command") ?? [];
      if (steps.length === 0) return run(id, args, mode);
      for (const step of steps) {
        if (step.kind === "command") run(step.command, step.args as Record<string, unknown> | null, "apply");
      }
      const done: CommandOutcome = { notify: null, effect: { kind: "done" }, undo: null, partial: null };
      return done as T;
    }
    const outcome = run(id, args, mode);
    const undo = (outcome as Partial<CommandOutcome> | undefined)?.undo;
    if (mode === "apply" && undo) journal.push(undo);
    return outcome;
  };
}
