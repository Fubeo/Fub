// Pannello «Proprietà del file» del documento (Piano 7 T29, portato da `PLAN-ui/src/docx-side.js` 126–131).

import { docSideText } from "./strings";

export interface DocPropertiesData {
  readonly title: string;
  readonly author: string;
  readonly pages: number | null;
  readonly words: number;
  readonly chars: number;
  readonly paper: string;
  readonly margins: string;
  readonly revisions: number;
  readonly comments: number;
  readonly inkStrokes: number;
  readonly folder: string;
}

export function renderDocPropertiesPanel(container: HTMLElement, data: DocPropertiesData): void {
  const doc = container.ownerDocument;
  container.textContent = "";

  const rows: readonly [string, string][] = [
    [docSideText("title"), data.title],
    [docSideText("author"), data.author.trim() || docSideText("anonymous")],
    [docSideText("pages"), data.pages !== null ? String(data.pages) : "—"],
    [docSideText("words"), String(data.words)],
    [docSideText("chars"), String(data.chars)],
    [docSideText("paper"), data.paper],
    [docSideText("margins"), data.margins || "—"],
    [docSideText("revisions"), String(data.revisions)],
    [docSideText("comments"), String(data.comments)],
    [docSideText("inkStrokes"), String(data.inkStrokes)],
    [docSideText("folder"), data.folder],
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
