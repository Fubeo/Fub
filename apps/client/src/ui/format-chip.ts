// Il chip di formato della testata a riga unica: la sigla e la chiave dei
// colori. Sta qui, fuori da `panels/document-head.ts`, perché lo usa anche la
// finestra documento separata, che non carica la finestra principale.
import { formatTagOf } from "./format-kind";

/// Sigla e attributo `data-f` del chip di formato nella testata nuova
/// (`PLAN-ui/src/panes.js` 76–77). Per formati sconosciuti il chip resta grigio.
export function formatChipOf(path: string): { label: string; key: string } | null {
  const lower = path.toLowerCase();
  if (lower.endsWith(".excalidraw.md")) return { label: "EX", key: "ex" };
  const base = path.split("#")[0]!.split("/").pop() ?? "";
  const dot = base.lastIndexOf(".");
  const ext = dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
  if (ext === "md" || ext === "markdown") return { label: "MD", key: "md" };
  if (ext === "pdf") return { label: "PDF", key: "pdf" };
  if (ext === "svg") return { label: "SVG", key: "svg" };
  if (ext === "docx") return { label: "DOCX", key: "docx" };
  if (ext === "xlsx") return { label: "XLSX", key: "xlsx" };
  if (ext === "base") return { label: "BASE", key: "base" };
  if (ext === "canvas") return { label: "CANVAS", key: "canvas" };
  if (ext === "jpg" || ext === "jpeg") return { label: "JPG", key: "jpg" };
  if (ext === "png") return { label: "PNG", key: "png" };
  if (ext === "heic") return { label: "HEIC", key: "heic" };
  const tag = formatTagOf(path);
  if (tag) return { label: tag, key: ext || tag.toLowerCase() };
  if (ext) return { label: ext.toUpperCase(), key: ext };
  return null;
}
