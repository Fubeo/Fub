// Le sezioni dei documenti sulla pagina del kit (`kit.html?documenti`, scena
// `kit-documenti`): il vassoio d'ufficio in tutti i suoi stati e, con T11, i
// moduli di stili ed equazioni. Ogni stato sta in un `[data-kit-of=…]`, che
// la mappa di conformità dei documenti confronta col simulatore.
import type { Lifetime } from "../src/ui/lifetime";
import { renderDocumentForms } from "./kit-documenti/moduli";
import { renderOfficeTray } from "./kit-documenti/ufficio";

export function renderDocumentKit(lifetime: Lifetime, section: (title: string, column: "left" | "right", ...content: Node[]) => void): void {
  renderOfficeTray(lifetime, section);
  renderDocumentForms(lifetime, section);
}
