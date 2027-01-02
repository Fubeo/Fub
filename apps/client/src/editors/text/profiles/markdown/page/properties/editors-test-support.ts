import { markdown } from "@codemirror/lang-markdown";
import { history } from "@codemirror/commands";
import { EditorState, Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { expect, vi } from "vitest";
import { markdownGrammar } from "../../grammar";
import { livePreview } from "../../livepreview";
import { liveReveal } from "../../../../live-reveal";
import { propertiesDisplay } from "../../../../properties-display";
import { blocksMode } from "../../blocks/index";
import type { BlocksOptions } from "../../blocks/handles";
import { plainText } from "../../../../../../ui/notify";
import { parsedView } from "../../test-support";

// La nota montata e i gesti che le prove degli editor delle proprietà hanno in
// comune (`editors*.dom.test.ts`).

const views: EditorView[] = [];

/// Prima di ogni prova: in italiano, venerdì 20 marzo 2026.
export function openDay(): void {
  vi.stubGlobal("navigator", { language: "it" });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 2, 20, 10, 0));
}

/// Dopo ogni prova: nessuna vista, nessun riquadro, l'ora vera.
export function closeDay(): void {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
}

export interface Mounted {
  view: EditorView;
  notices: string[];
}

export function mount(doc: string, options: Partial<BlocksOptions> & { readOnly?: boolean } = {}): Mounted {
  const notices: string[] = [];
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      extensions: [
        history(),
        markdown({ base: markdownGrammar }),
        livePreview({ openWikilink() {}, searchTag() {} }),
        Prec.highest(liveReveal.of("mai")),
        propertiesDisplay.of("visible"),
        EditorState.readOnly.of(options.readOnly ?? false),
        blocksMode({ page: () => "Nota", notify: (message) => notices.push(plainText(message)), ...options }),
      ],
    }),
  });
  parsedView(view);
  views.push(view);
  return { view, notices };
}

export const text = (view: EditorView) => view.state.doc.toString();
export const row = (view: EditorView, key: string) => view.dom.querySelector<HTMLElement>(`.cm-fub-page-prop[data-key="${key}"]`)!;
export const valueOf = (view: EditorView, key: string) => row(view, key).querySelector<HTMLElement>(".cm-fub-page-prop-value")!;
export const popover = () => document.querySelector<HTMLElement>(".cm-fub-prop-popover")!;
export const key = (target: Element, name: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};
export const type = (input: HTMLInputElement, value: string) => {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
};
/// Il fuoco sul valore con ↓ dal titolo, come chi usa la tastiera, poi
/// Invio (il clic che il browser fa su un pulsante).
export function byKeyboard(view: EditorView, name: string): HTMLElement {
  const title = view.dom.querySelector<HTMLTextAreaElement>("textarea.cm-fub-page-title")!;
  title.focus();
  let at: HTMLElement = title;
  for (let i = 0; i < 20 && at !== valueOf(view, name); i++) {
    key(at, "ArrowDown");
    at = document.activeElement as HTMLElement;
  }
  expect(document.activeElement).toBe(valueOf(view, name));
  (document.activeElement as HTMLElement).click();
  return valueOf(view, name);
}

/// Lascia arrivare le risposte già pronte.
export const settle = async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); };
