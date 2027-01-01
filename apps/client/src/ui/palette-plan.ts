// Il piano di un comando della palette: quando serve simularlo prima
// (`needsPlan`), se si può applicare (`planApplies`), il testo del pulsante di
// conferma (`confirmLabel`), e l'elenco leggibile delle note coinvolte
// (`planLines`, `planList`).
import type { CommandPlan, CommandSpec } from "../host/contract";
import { t } from "../i18n/strings";
import { createsSomething } from "./commands";
import { identifier } from "./a11y";
import { pageName } from "../rules/organizer";

/// Un comando che scrive su più di una nota, o che non si può annullare,
/// passa prima dalla simulazione (`dry_run`) e poi dall'approvazione.
///
/// La regola sta qui e non nel kernel perché è una politica di chi invoca, e
/// una shell diversa (o una CLI in uno script) può averne un'altra. Il dato su
/// cui si decide invece è del contratto: il raggio dichiarato.
export function needsPlan(spec: CommandSpec): boolean {
  if (!spec.scope.writes) return false;
  // Ciò da cui non si torna indietro si guarda sempre prima, anche su una nota
  // sola.
  if (!spec.scope.reversible) return true;
  return spec.scope.reach !== "document";
}

/// Il pulsante che conferma il modulo di un comando: «Anteprima…» quando il
/// piano va mostrato prima, «Crea» per un comando che fa nascere un file o una
/// cartella (come le altre finestre di creazione), e «Esegui» solo come ripiego.
export function confirmLabel(spec: CommandSpec): string {
  if (needsPlan(spec)) return t("palette.preview");
  return t(createsSomething(spec.id) ? "app.create" : "app.run");
}

/// Il piano si può applicare?
///
/// Per un comando che tocca note, un piano senza note è «niente da fare»: una
/// sostituzione senza occorrenze non merita un pulsante. Per chi agisce sul
/// vault, sulle impostazioni o sulla sessione — una cartella nuova, un
/// collegamento esterno, un valore di configurazione — l'elenco delle note è
/// vuoto per natura, e ciò che si approva è il sommario.
export function planApplies(spec: CommandSpec, plan: CommandPlan): boolean {
  if (plan.docs.length > 0) return true;
  return spec.scope.reach !== "document" && spec.scope.reach !== "documents";
}

/// Che cosa si approva, in una riga. Un piano senza una frase sua (la
/// manutenzione del vault) lo dice con la descrizione del comando.
export function planSummary(spec: CommandSpec, plan: CommandPlan): string {
  return plan.summary || spec.description;
}

/// Il piano in righe leggibili: il riassunto, poi una riga per nota.
///
/// Una riga dice il nome della pagina. Quando due note del piano hanno lo
/// stesso nome — «Progetti.md» che diventa «Progetti/_index.md», due «Idee» in
/// due cartelle — il nome non le distingue più, e ogni riga dice il percorso
/// nel vault (UX-711).
export function planLines(plan: CommandPlan): string[] {
  const changes = new Map<string, number>();
  for (const p of plan.edits) {
    changes.set(p.doc, (changes.get(p.doc) ?? 0) + p.edit.edits.length);
  }
  const names = plan.docs.map((doc) => pageName(doc));
  const ambiguous = new Set(names).size < names.length;
  return plan.docs.map((doc, i) => {
    const n = changes.get(doc);
    const name = ambiguous ? doc : names[i]!;
    if (n === undefined) return name;
    return t("palette.plan_edits", { doc: name, count: n });
  });
}

/// L'elenco del piano con la sua didascalia, o niente per un piano senza note
/// (una copia, una cartella nuova): il sommario basta, e un riquadro vuoto
/// sotto non direbbe niente. La didascalia dice che cosa sono quei nomi, e
/// dà il nome all'elenco per chi legge con lo screen reader.
export function planList(plan: CommandPlan): HTMLElement[] {
  const lines = planLines(plan);
  if (lines.length === 0) return [];
  const caption = document.createElement("div");
  caption.className = "palette-plan-caption";
  caption.id = identifier("palette-plan-caption");
  caption.textContent = t("palette.plan_caption");
  const list = document.createElement("ul");
  list.className = "plain-list palette-plan";
  list.setAttribute("aria-labelledby", caption.id);
  for (const line of lines) {
    const row = document.createElement("li");
    row.textContent = line;
    list.append(row);
  }
  return [caption, list];
}
