// Elenco raggruppato degli stili (paragrafo, carattere, tabella) con anteprima
// tipografica (`PLAN-ui/src/docx-cmd.js:80-88`, Piano 7 T11).
import type { Lifetime } from "../../../ui/lifetime";
import { formText } from "./strings";

export type DocStyleKind = "paragraph" | "character" | "table";

export interface DocStyleSummary {
  readonly id: string;
  readonly name: string;
  readonly kind: DocStyleKind;
  readonly fontFamily?: string;
  readonly fontSizePt?: number;
  readonly bold?: boolean;
  readonly italic?: boolean;
  readonly caps?: boolean;
  readonly color?: string;
}

export interface DocStyleListOptions {
  readonly styles: readonly DocStyleSummary[];
  readonly currentId: string;
  readonly onSelect: (styleId: string) => void;
  readonly onEditCurrent: (styleId: string) => void;
  readonly onCreateNew: () => void;
  readonly lifetime: Lifetime;
}

const GROUP_ORDER: readonly DocStyleKind[] = ["paragraph", "character", "table"];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function createStyleList(opts: DocStyleListOptions): HTMLElement {
  const doc = document;
  const root = doc.createElement("div");
  root.className = "of-list dx-stl";
  root.setAttribute("role", "listbox");
  root.setAttribute("aria-label", formText("stylesTitle"));

  const current = opts.styles.find((s) => s.id === opts.currentId) ?? opts.styles[0];

  for (const kind of GROUP_ORDER) {
    const group = opts.styles.filter((s) => s.kind === kind);
    if (group.length === 0) continue;

    const heading = doc.createElement("div");
    heading.className = "sec";
    heading.textContent = formText(
      kind === "paragraph"
        ? "groupParagraph"
        : kind === "character"
          ? "groupCharacter"
          : "groupTable",
    );
    root.append(heading);

    for (const style of group) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "of-opt";
      btn.setAttribute("role", "option");
      btn.dataset.styleId = style.id;
      btn.setAttribute("aria-selected", String(style.id === opts.currentId));

      const preview = doc.createElement("span");
      preview.className = "of-ot";
      preview.textContent = style.name;
      if (style.fontFamily) preview.style.setProperty("font-family", style.fontFamily);
      if (style.fontSizePt) {
        const px = clamp(style.fontSizePt * 1.1, 11, 19);
        preview.style.setProperty("font-size", `${px.toFixed(1)}px`);
      }
      if (style.bold) preview.style.setProperty("font-weight", "700");
      if (style.italic) preview.style.setProperty("font-style", "italic");
      if (style.caps) preview.style.setProperty("text-transform", "uppercase");
      if (style.color) preview.style.setProperty("color", style.color);

      btn.append(preview);
      opts.lifetime.listen(btn, "click", () => opts.onSelect(style.id));
      root.append(btn);
    }
  }

  const rule = doc.createElement("hr");
  root.append(rule);

  if (current) {
    const editBtn = doc.createElement("button");
    editBtn.type = "button";
    editBtn.className = "of-opt dx-stl-x";
    editBtn.dataset.styleAction = "edit";
    editBtn.textContent = formText("editStyle", { name: current.name });
    opts.lifetime.listen(editBtn, "click", () => opts.onEditCurrent(current.id));
    root.append(editBtn);
  }

  const newBtn = doc.createElement("button");
  newBtn.type = "button";
  newBtn.className = "of-opt dx-stl-x";
  newBtn.dataset.styleAction = "new";
  newBtn.textContent = formText("newStyle");
  opts.lifetime.listen(newBtn, "click", () => opts.onCreateNew());
  root.append(newBtn);

  return root;
}
