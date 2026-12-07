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

/// Storia di partenza con la struttura di `seedLive` (`PLAN-ui/history.js`):
/// linea viva con piega (tre versioni consecutive tranquille), due rami
/// laterali (uno con testo conservato «Scaletta alternativa», uno a due passi)
/// e contenuti Markdown ricchi per l'anteprima in pagina e il confronto a blocchi.
function seedDoc(): FakeDocHistory {
  const MIN = 60_000;
  const base = Date.UTC(2026, 7, 19, 14, 30, 0);

  const pIntro = "Ogni nota resta un file di testo leggibile fuori dal programma, con le versioni accanto.";
  const pAlbero = "Quando torni indietro e riprendi a scrivere, il percorso precedente non sparisce: resta in un ramo.";
  const pBozze = "La prima stesura raccoglie gli appunti sciolti prima della revisione editoriale.";
  const pRamoA = "Scaletta alternativa: partire dagli esempi visivi, poi spiegare i rami e il formato su disco.";
  const pRamoB1 = "Versione compatta senza i compiti secondari, pensata per la lettura breve.";
  const pRamoB2 = "Aggiunta una nota di chiusura sul recupero dei testi conservati nei conflitti.";
  const pRimossa = "Nota provvisoria sulla prima bozza, tolta prima della versione definitiva.";
  const pFinale = "Con **Confronta con adesso** i blocchi aggiunti, modificati e rimossi si vedono direttamente sulla carta.";

  const s1 = `# Fub\n\n${pIntro}`;
  const s2 = `${s1}\n\n## Appunti\n\n${pBozze}`;
  const s3 = `${s2}\n\n${pAlbero}`;
  const s4 = `${s3}\n\n## Da verificare\n\n- [ ] Rileggere la scaletta iniziale\n- [ ] Controllare il formato dei rami`;
  const s5 = `${s4}\n- [ ] Provare il ripristino con Annulla`;
  const sSwap = `# Fub\n\n## Appunti\n\n${pRamoA}\n\n${pIntro}`;
  const s6 = `${s5}\n\n## Anteprima in pagina\n\nLa versione scelta si apre al posto del foglio, in sola lettura.`;
  const sB1 = `# Fub\n\n${pIntro}\n\n${pRimossa}\n\n${pAlbero}\n\n## Anteprima in pagina\n\n${pRamoB1}`;
  const sB2 = `${sB1}\n\n${pRamoB2}`;
  const s7 = `${s6}\n\n## Confronto\n\nI blocchi nuovi e cambiati portano un segno sul margine sinistro.`;
  const s8 = `# Fub\n\n${pIntro}\n\n${pAlbero}\n\n## Da verificare\n\n- [x] Rileggere la scaletta iniziale\n- [ ] Controllare il formato dei rami\n\n## Anteprima in pagina\n\nLa versione scelta si apre al posto del foglio, in sola lettura.\n\n## Confronto\n\n${pFinale}`;

  const t1 = base - 4320 * MIN;
  const t2 = base - 4290 * MIN;
  const t3 = base - 4262 * MIN;
  const t4 = base - 2880 * MIN;
  const t5 = base - 2490 * MIN;
  const tSwap = base - 2458 * MIN;
  const t6 = base - 1500 * MIN;
  const tB1 = base - 1000 * MIN;
  const tB2 = base - 975 * MIN;
  const t7 = base - 300 * MIN;
  const t8 = base - 118 * MIN;

  const mk = (ts: number, text: string, parent?: { ts: number; text: string }, note?: string): FakeVersion => ({
    ts,
    ...(parent ? { parent: parent.ts } : {}),
    ...(note ? { note } : {}),
    text,
    ...(parent ? wordDelta(parent.text, text) : { add: countWords(text), del: 0 }),
  });

  const v1 = mk(t1, s1);
  const v2 = mk(t2, s2, v1);
  const v3 = mk(t3, s3, v2);
  const v4 = mk(t4, s4, v3);
  const v5 = mk(t5, s5, v4);
  const vSwap = mk(tSwap, sSwap, v5, "Scaletta alternativa");
  const v6 = mk(t6, s6, v5);
  const vB1 = mk(tB1, sB1, v6);
  const vB2 = mk(tB2, sB2, vB1);
  const v7 = mk(t7, s7, v6);
  const v8 = mk(t8, s8, v7);

  return {
    versions: [v1, v2, v3, v4, v5, vSwap, v6, vB1, vB2, v7, v8],
    head: t8,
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
        if (mode === "binario") {
          preview = {
            ts: v.ts,
            ...(v.note !== undefined ? { note: v.note } : {}),
            kind: "binary",
            compare: false,
            close: act("close_preview", { doc: docId }),
            restore: act("restore_now", docTs(docId, v.ts)),
          };
        } else {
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
    const nextTs = ts ?? Math.max(0, ...s.versions.map((v) => v.ts)) + 60_000;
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
