// Modello vivo della Cronologia per il banco visivo e la conformità (T8).
import type { ActionRef, UiNode, ViewUpdate } from "../src/host/contract";
import {
  HISTORY_TREE_NS,
  type HistoryTreePayload,
  type HistoryTreePreview,
  type HistoryTreeRow,
} from "../src/host/contract-history";

interface FakeVersion {
  ts: number;
  parent?: number;
  note?: string;
  text: string;
  add: number;
  del: number;
}

interface FakeDocHistory {
  versions: FakeVersion[];
  head?: number;
  previewTs?: number;
  compare: boolean;
  undo?: { ts: number; previousHead: number };
}

export interface FakeHistoryModel {
  render(docId: string): UiNode;
  action(docId: string, actionId: string, payload: unknown): ViewUpdate;
  commit(docId: string, text: string, ts?: number): void;
}

function countWords(text: string): number {
  const m = text.match(/[\p{L}\p{N}]+/gu);
  return m ? m.length : 0;
}

function wordDelta(oldText: string, newText: string): { add: number; del: number } {
  const count = (s: string) => {
    const map = new Map<string, number>();
    for (const w of s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
      map.set(w, (map.get(w) ?? 0) + 1);
    }
    return map;
  };
  const a = count(oldText);
  const b = count(newText);
  let add = 0;
  let del = 0;
  for (const [w, n] of b) {
    const prev = a.get(w) ?? 0;
    if (n > prev) add += n - prev;
  }
  for (const [w, n] of a) {
    const next = b.get(w) ?? 0;
    if (n > next) del += n - next;
  }
  return { add, del };
}

function seedDoc(): FakeDocHistory {
  const base = Date.UTC(2026, 7, 19, 9, 12, 0);
  const t1 = base - 7 * 86_400_000;
  const t2 = base - 3 * 86_400_000;
  const t3 = base - 2 * 86_400_000;
  const t4 = base - 86_400_000;
  const t5 = base - 3_600_000;
  const t6 = base;

  const s1 = "# Note di progetto\n\nPrima bozza con gli appunti di apertura.";
  const s2 = "# Note di progetto\n\nPrima bozza con gli appunti di apertura e il piano iniziale.";
  const s3 = "# Note di progetto\n\nRamo alternativo con scaletta breve e note di margine.";
  const s4 = "# Note di progetto\n\nPrima bozza con gli appunti di apertura, il piano iniziale e la cronologia.";
  const s5 = "# Note di progetto\n\nTesto scartato durante la revisione del capitolo.";
  const s6 = "# Note di progetto\n\nVersione corrente con **grassetto**, *corsivo* e cronologia ad albero.";

  const d2 = wordDelta(s1, s2);
  const d3 = wordDelta(s1, s3);
  const d4 = wordDelta(s2, s4);
  const d5 = wordDelta(s4, s5);
  const d6 = wordDelta(s4, s6);

  return {
    versions: [
      { ts: t1, text: s1, add: countWords(s1), del: 0 },
      { ts: t2, parent: t1, text: s2, ...d2 },
      { ts: t3, parent: t1, text: s3, ...d3 },
      { ts: t4, parent: t2, text: s4, ...d4 },
      { ts: t5, parent: t4, note: "Testo scartato nel conflitto", text: s5, ...d5 },
      { ts: t6, parent: t4, text: s6, ...d6 },
    ],
    head: t6,
    compare: false,
  };
}

function docTs(doc: string, ts: number): Record<string, unknown> {
  return { doc, ts };
}

function act(action: string, payload: unknown): ActionRef {
  return { action, payload };
}

export function createFakeHistoryModel(mode?: string): FakeHistoryModel {
  const docs = new Map<string, FakeDocHistory>();

  function stateOf(docId: string): FakeDocHistory {
    let s = docs.get(docId);
    if (!s) {
      s = seedDoc();
      docs.set(docId, s);
    }
    return s;
  }

  function render(docId: string): UiNode {
    if (mode === "vuota") {
      return {
        node: "empty_state",
        title: "Nessuna versione.",
        detail: "La prima nasce quando salvi una modifica a questa nota, e poi una a ogni salvataggio.",
        action: null,
      };
    }
    if (mode === "spenta") {
      return {
        node: "stack",
        dir: "column",
        gap: 2,
        children: [
          {
            node: "empty_state",
            title: "Il versioning è spento.",
            detail: "Finché è spento non nasce nessuna versione. Si riaccende in Impostazioni › Vault, alla voce «Versioning».",
            action: null,
          },
          {
            node: "button",
            key: "open_settings",
            label: "Apri le Impostazioni",
            intent: "neutral",
            action: { action: "open_settings", payload: null },
          },
        ],
      };
    }

    const s = stateOf(docId);
    const ordered = [...s.versions].sort((a, b) => b.ts - a.ts);
    const rows: HistoryTreeRow[] = ordered.map((v) => ({
      ts: v.ts,
      ...(v.parent !== undefined ? { parent: v.parent } : {}),
      ...(v.note !== undefined ? { note: v.note } : {}),
      add: v.add,
      del: v.del,
      open: act("preview", docTs(docId, v.ts)),
      ...(v.ts !== s.head ? { restore: act("restore_now", docTs(docId, v.ts)) } : {}),
    }));

    let preview: HistoryTreePreview | undefined;
    if (s.previewTs !== undefined && s.previewTs !== s.head) {
      const v = s.versions.find((x) => x.ts === s.previewTs);
      if (v) {
        const cur = s.versions.find((x) => x.ts === s.head)?.text ?? v.text;
        const cmp = s.compare ? wordDelta(v.text, cur) : undefined;
        preview = {
          ts: v.ts,
          ...(v.note !== undefined ? { note: v.note } : {}),
          kind: "text",
          text: v.text,
          ...(s.compare ? { current: cur, added: cmp?.add ?? 0, removed: cmp?.del ?? 0 } : {}),
          words: countWords(v.text),
          compare: s.compare,
          close: act("close_preview", { doc: docId }),
          toggle: act(s.compare ? "show_text" : "compare", docTs(docId, v.ts)),
          restore: act("restore_now", docTs(docId, v.ts)),
          copy: act("copy", docTs(docId, v.ts)),
        };
      }
    }

    const payload: HistoryTreePayload = {
      doc: docId,
      ...(s.head !== undefined ? { head: s.head } : {}),
      versions: rows,
      ...(preview ? { preview } : {}),
      ...(s.undo ? { undo: { ts: s.undo.ts, action: act("undo_restore", { doc: docId }) } } : {}),
    };

    const fallback: UiNode = {
      node: "stack",
      dir: "column",
      gap: 1,
      children: [{ node: "text", content: `Versioni: ${rows.length}` }],
    };

    return {
      node: "custom",
      ns: HISTORY_TREE_NS,
      payload,
      fallback: [fallback],
    };
  }

  function extractTs(payload: unknown): number | undefined {
    if (typeof payload === "number" && Number.isFinite(payload)) return payload;
    if (typeof payload === "object" && payload !== null && "ts" in payload) {
      const ts = (payload as { ts: unknown }).ts;
      if (typeof ts === "number" && Number.isFinite(ts)) return ts;
    }
    return undefined;
  }

  function action(docId: string, actionId: string, payload: unknown): ViewUpdate {
    if (actionId === "open_settings") {
      return { kind: "custom", ns: "fub.settings.open", payload: { key: "versioning.enabled" } };
    }
    const s = stateOf(docId);
    const ts = extractTs(payload);
    switch (actionId) {
      case "preview":
        if (ts !== undefined && s.versions.some((v) => v.ts === ts)) {
          s.previewTs = ts;
          s.compare = false;
        }
        break;
      case "compare":
      case "show_text":
        if (ts !== undefined && s.versions.some((v) => v.ts === ts)) {
          s.previewTs = ts;
          s.compare = actionId === "compare";
        }
        break;
      case "close_preview":
        s.previewTs = undefined;
        s.compare = false;
        break;
      case "copy": {
        const v = ts !== undefined ? s.versions.find((x) => x.ts === ts) : undefined;
        if (v) return { kind: "custom", ns: "fub.clipboard.text", payload: { text: v.text } };
        break;
      }
      case "restore_now":
        if (ts !== undefined && s.versions.some((v) => v.ts === ts)) {
          const prev = s.head;
          s.head = ts;
          s.previewTs = undefined;
          s.compare = false;
          s.undo = prev !== undefined && prev !== ts ? { ts, previousHead: prev } : undefined;
        }
        break;
      case "undo_restore":
        if (s.undo) {
          s.head = s.undo.previousHead;
          s.undo = undefined;
        }
        break;
      default:
        break;
    }
    return { kind: "replace", root: render(docId) };
  }

  function commit(docId: string, text: string, ts?: number): void {
    const s = stateOf(docId);
    const current = s.versions.find((v) => v.ts === s.head);
    if (current && current.text === text) return;
    const existing = [...s.versions].reverse().find((v) => v.text === text);
    if (existing) {
      s.head = existing.ts;
      s.undo = undefined;
      return;
    }
    const nextTs = ts ?? (Math.max(0, ...s.versions.map((v) => v.ts)) + 60_000);
    const delta = current ? wordDelta(current.text, text) : { add: countWords(text), del: 0 };
    s.versions.push({
      ts: nextTs,
      parent: s.head,
      text,
      ...delta,
    });
    s.head = nextTs;
    s.undo = undefined;
  }

  return { render, action, commit };
}
