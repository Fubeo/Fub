// I moduli del documento (stili ed equazioni) sulla pagina del kit: li porta
// T11 del piano `piano/cornice-office`, nei contenitori `stili`, `stile` ed
// `equazione`. Fino ad allora la pagina non mostra niente.
import type { Lifetime } from "../../src/ui/lifetime";

export function renderDocumentForms(_lifetime: Lifetime, _section: (title: string, column: "left" | "right", ...content: Node[]) => void): void {}
