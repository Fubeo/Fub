// Contratto del nodo Custom `fub:history-tree` (`crates/fub-features/src/versioning/view_tree.rs`).
import type { ActionRef } from "./contract-ui";

export const HISTORY_TREE_NS = "fub:history-tree";

export interface HistoryTreeRow {
  ts: number;
  parent?: number;
  note?: string;
  add?: number;
  del?: number;
  open: ActionRef;
  restore?: ActionRef;
}

export type HistoryPreviewKind = "text" | "binary" | "too_large";

export interface HistoryTreePreview {
  ts: number;
  note?: string;
  kind: HistoryPreviewKind;
  text?: string;
  current?: string;
  words?: number;
  compare: boolean;
  added?: number;
  removed?: number;
  close: ActionRef;
  toggle?: ActionRef;
  restore: ActionRef;
  copy?: ActionRef;
}

export interface HistoryTreeUndo {
  ts: number;
  action: ActionRef;
}

export interface HistoryTreePayload {
  doc: string;
  head?: number;
  versions: HistoryTreeRow[];
  preview?: HistoryTreePreview;
  undo?: HistoryTreeUndo;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function isOptNum(v: unknown): boolean {
  return v === undefined || isFiniteNum(v);
}

function isOptStr(v: unknown): boolean {
  return v === undefined || typeof v === "string";
}

function isActionRef(v: unknown): v is ActionRef {
  return isRecord(v) && typeof v.action === "string" && v.action.length > 0 && "payload" in v;
}

function isRow(v: unknown): v is HistoryTreeRow {
  if (!isRecord(v)) return false;
  return (
    isFiniteNum(v.ts) &&
    isOptNum(v.parent) &&
    isOptStr(v.note) &&
    isOptNum(v.add) &&
    isOptNum(v.del) &&
    isActionRef(v.open) &&
    (v.restore === undefined || isActionRef(v.restore))
  );
}

function isPreview(v: unknown): v is HistoryTreePreview {
  if (!isRecord(v)) return false;
  const kindOk = v.kind === "text" || v.kind === "binary" || v.kind === "too_large";
  return (
    isFiniteNum(v.ts) &&
    isOptStr(v.note) &&
    kindOk &&
    isOptStr(v.text) &&
    isOptStr(v.current) &&
    isOptNum(v.words) &&
    typeof v.compare === "boolean" &&
    isOptNum(v.added) &&
    isOptNum(v.removed) &&
    isActionRef(v.close) &&
    (v.toggle === undefined || isActionRef(v.toggle)) &&
    isActionRef(v.restore) &&
    (v.copy === undefined || isActionRef(v.copy))
  );
}

function isUndo(v: unknown): v is HistoryTreeUndo {
  return isRecord(v) && isFiniteNum(v.ts) && isActionRef(v.action);
}

/** Verifica a runtime che il payload di `fub:history-tree` rispetti il contratto. */
export function acceptsHistoryTree(payload: unknown): payload is HistoryTreePayload {
  if (!isRecord(payload)) return false;
  if (typeof payload.doc !== "string" || payload.doc.length === 0) return false;
  if (!isOptNum(payload.head)) return false;
  if (!Array.isArray(payload.versions) || !payload.versions.every(isRow)) return false;
  if (payload.preview !== undefined && !isPreview(payload.preview)) return false;
  if (payload.undo !== undefined && !isUndo(payload.undo)) return false;
  return true;
}
