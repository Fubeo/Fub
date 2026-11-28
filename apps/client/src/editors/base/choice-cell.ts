// **La cella di una Selezione o di uno Stato** nella tabella della Base, come
// `[data-cyc]` del prototipo (`PLAN-ui/editor.html`): il valore è la pastiglia
// del suo colore (`.opt.st k-<colore>`, qui `cm-fub-prop-opt`, la stessa delle
// proprietà della pagina e delle corsie della bacheca), e un clic apre il menu
// delle opzioni del registro dei tipi, con la spunta su quella di adesso. La
// scelta scrive la proprietà nella nota, con la revisione letta, e un avviso
// dice che cosa è stato scritto e dove.
//
// Una colonna che il registro non dichiara Selezione o Stato, o un valore che
// non è un testo (una lista, un numero), resta la cella di sempre: `null`.
import { t } from "../../i18n/strings";
import { showContextMenu, type MenuItem } from "../../ui/menu";
import { notify } from "../../ui/notify";
import type { PropertyTypes } from "../text/profiles/markdown/page/properties/kind";
import { cellText, choiceLanes, type BaseCellValue } from "./data";

export interface ChoiceCellInput {
  readonly types: PropertyTypes;
  /// La proprietà della nota dietro la colonna (`columnProperty`), o `null`
  /// per una colonna che non è una proprietà (il nome, una formula).
  readonly property: string | null;
  readonly value: BaseCellValue | undefined;
  readonly doc: string;
  /// La nota si può riscrivere: senza, la pastiglia si vede e non apre niente.
  readonly writable: boolean;
  /// Il nome della cella per chi ascolta.
  readonly label: string;
  /// Scrive il valore scelto; `true` se la nota l'ha preso.
  readonly write: (name: string) => Promise<boolean>;
}

/// La pastiglia della cella, o `null` se la colonna non è una scelta.
export function choiceCell(input: ChoiceCellInput): HTMLButtonElement | null {
  const { property, value } = input;
  if (property === null || (value !== undefined && value.kind !== "empty" && value.kind !== "text")) return null;
  const current = cellText(value);
  const choice = choiceLanes(input.types, property, current === "" ? [] : [current]);
  if (choice === null) return null;
  const option = choice.lanes.find((lane) => lane.name === current)?.option ?? null;
  const pill = document.createElement("button");
  pill.type = "button";
  pill.className = current === "" ? "cm-fub-prop-opt base-cell-opt base-cell-opt-empty" : "cm-fub-prop-opt base-cell-opt";
  if (option !== null) pill.dataset.color = option.color;
  if (choice.kind === "status" && current !== "") pill.dataset.status = "";
  pill.textContent = current === "" ? t("base.cell.option_empty") : current;
  pill.setAttribute("aria-label", input.label);
  pill.setAttribute("aria-haspopup", "menu");
  pill.setAttribute("aria-expanded", "false");
  pill.disabled = !input.writable;
  const pick = async (name: string): Promise<void> => {
    if (name === current) return;
    if (await input.write(name)) notify(t("base.cell.option_written", { doc: input.doc, key: property, value: name }));
  };
  pill.addEventListener("click", (event) => {
    event.stopPropagation();
    if (!input.writable) return;
    const items: MenuItem[] = choice.lanes.map((lane) => ({
      label: lane.name,
      choice: "radio",
      checked: lane.name === current,
      // Il colore dell'opzione come il pallino della pastiglia: il menu non
      // disegna HTML, quindi la pastiglia intera del prototipo diventa il
      // suo pallino accanto al nome.
      ...(lane.option ? { sample: { text: "", css: { width: "7px", height: "7px", background: `var(--doc-color-${lane.option.color})`, "border-radius": "50%", "box-shadow": "none" } } } : {}),
      run: () => void pick(lane.name),
    }));
    pill.setAttribute("aria-expanded", "true");
    showContextMenu(pill, items, { label: property, onClose: () => pill.setAttribute("aria-expanded", "false") });
  });
  return pill;
}

/// L'avviso dopo uno spostamento sulla bacheca: la scheda ha cambiato corsia e
/// la nota ha la proprietà nuova, scritta con la revisione letta.
export async function announceMove(written: Promise<boolean>, doc: string, key: string, value: string): Promise<void> {
  if (await written) notify(t("base.kanban.moved_written", { doc, key, value }));
}
