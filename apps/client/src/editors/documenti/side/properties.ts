// Pannello «Proprietà del file» del documento (Piano 7 T29, portato da `PLAN-ui/src/docx-side.js` 126–131).

import { resolvedLanguage } from "../../../i18n/strings";
import { docSideText } from "./strings";

// Le righe sono quelle che il motore sa (`file.info`): il prototipo dice anche
// caratteri, carta, margini, segni a mano e cartella, che il motore non dà.
export interface DocPropertiesData {
  readonly title: string;
  readonly author: string;
  readonly lastModifiedBy: string;
  /** Le date già scritte per chi legge; vuote se il file non le ha. */
  readonly created: string;
  readonly modified: string;
  readonly pages: number | null;
  readonly words: number;
  readonly paragraphs: number;
  readonly revisions: number;
  readonly comments: number;
}

export function renderDocPropertiesPanel(container: HTMLElement, data: DocPropertiesData): void {
  const doc = container.ownerDocument;
  container.textContent = "";

  const numbers = new Intl.NumberFormat(resolvedLanguage());
  const rows: readonly [string, string][] = [
    [docSideText("title"), data.title || "—"],
    [docSideText("author"), data.author.trim() || docSideText("anonymous")],
    [docSideText("pages"), data.pages !== null ? numbers.format(data.pages) : "—"],
    [docSideText("words"), numbers.format(data.words)],
    [docSideText("paragraphs"), numbers.format(data.paragraphs)],
    [docSideText("created"), data.created || "—"],
    [docSideText("modified"), data.modified || "—"],
    [docSideText("modifiedBy"), data.lastModifiedBy.trim() || "—"],
    [docSideText("revisions"), numbers.format(data.revisions)],
    [docSideText("comments"), numbers.format(data.comments)],
  ];

  for (const [label, value] of rows) {
    const row = doc.createElement("div");
    row.className = "tree-row";
    const name = doc.createElement("span");
    name.className = "row-name";
    name.textContent = label;
    const val = doc.createElement("span");
    val.className = "row-count";
    val.textContent = value;
    row.append(name, val);
    container.append(row);
  }
}
