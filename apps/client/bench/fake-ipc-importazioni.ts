// La porta del banco (`fake-ipc.ts`): le importazioni in corso.
import type { FakeImportJob } from "../src/host/fake-import";
import { params } from "./fake-ipc-casi";

/// Le importazioni in corso (`?importazioni=1`): i comandi `import.*` del
/// finto rispondono con le frasi del catalogo degli importer; «Notion.zip»,
/// completata, finisce col ritorno indietro che non riesce.
export const IMPORTS: readonly FakeImportJob[] = params.get("importazioni") !== "1" ? [] : [
  { job: "diario", name: "Diario.enex", state: "staged", stagedAt: Date.now() - 600_000, notes: ["Diario/Lunedì.md", "Diario/Martedì.md"], problems: 1 },
  {
    job: "notion", name: "Notion.zip", state: "staged", stagedAt: Date.now() - 3_600_000, notes: ["Notion/Spesa.md"], problems: 0,
    failure: { key: "importers.error.needs_recovery.changed_after", args: { name: "Notion.zip", doc: "Notion/Spesa.md" } },
  },
];
