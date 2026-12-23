// Gli aiuti delle prove sulle cancellazioni accanto ai segni nascosti: una nota
// scritta coi cursori dentro, i tasti che cancellano, e che cosa non si vede.
import { EditorSelection, Prec } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import {
  deleteCharBackward, deleteCharForward, deleteGroupBackward, deleteGroupForward, deleteToLineEnd, deleteToLineStart,
} from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { markdownGrammar } from "./grammar";
import { createTextEngine } from "../../engine";
import { liveReveal, type RevealPolicy } from "../../live-reveal";
import { blockIdMarks } from "./block-id";
import { livePreview } from "./livepreview";
import { parsedView } from "./test-support";

/// Una nota coi cursori dove stanno i `|`; `⟦` e `⟧` sono i capi di una scelta.
export function mount(spec: string, policy?: RevealPolicy) {
  const parent = document.createElement("div");
  document.body.append(parent);
  const engine = createTextEngine(parent, {
    onChange() {},
    onSelectionChange() {},
    extensions: () => [
      markdown({ base: markdownGrammar }),
      ...(policy ? [Prec.highest(liveReveal.of(policy))] : []),
      livePreview({ openWikilink() {}, searchTag() {} }),
      blockIdMarks,
    ],
  });
  const heads: { from: number; to: number }[] = [];
  let doc = "";
  for (const letter of spec) {
    if (letter === "|") heads.push({ from: doc.length, to: doc.length });
    else if (letter === "⟦") heads.push({ from: doc.length, to: doc.length });
    else if (letter === "⟧") heads[heads.length - 1]!.to = doc.length;
    else doc += letter;
  }
  engine.setDoc(doc);
  const view = parsedView(parent);
  const select = (ranges: typeof heads) => view.dispatch({ selection: EditorSelection.create(ranges.map(({ from, to }) => EditorSelection.range(from, to))) });
  if (heads.length) select(heads);
  return {
    view, select,
    key(name: keyof typeof KEYS) {
      const { key, ctrlKey, command } = KEYS[name];
      if (!key || !runScopeHandlers(view, new KeyboardEvent("keydown", { key, ctrlKey }), "editor")) command(view);
      parsedView(view);
    },
    text: () => {
      let out = view.state.doc.toString();
      for (const { head } of [...view.state.selection.ranges].reverse()) out = `${out.slice(0, head)}|${out.slice(head)}`;
      return out;
    },
    done: () => { engine.destroy(); parent.remove(); },
  };
}

export const KEYS = {
  back: { key: "Backspace", ctrlKey: false, command: deleteCharBackward },
  canc: { key: "Delete", ctrlKey: false, command: deleteCharForward },
  wordBack: { key: "Backspace", ctrlKey: true, command: deleteGroupBackward },
  wordCanc: { key: "Delete", ctrlKey: true, command: deleteGroupForward },
  lineBack: { key: "", ctrlKey: false, command: deleteToLineStart },
  lineCanc: { key: "", ctrlKey: false, command: deleteToLineEnd },
} as const;

export function after(spec: string, key: keyof typeof KEYS, policy?: RevealPolicy): string {
  const m = mount(spec, policy);
  try {
    m.key(key);
    return m.text();
  } finally { m.done(); }
}

/// I tratti che la vista non mostra: sostituiti da niente o, con `widgets`,
/// anche da un segno suo (la freccia al posto dell'indirizzo di un collegamento).
export function unseen(view: EditorView, widgets = false): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  for (const source of view.state.facet(EditorView.decorations)) {
    const set = typeof source === "function" ? source(view) : source;
    set.between(0, view.state.doc.length, (from, to, value) => {
      if (from < to && value.point && (widgets || !value.spec.widget)) out.push({ from, to });
    });
  }
  return out;
}
