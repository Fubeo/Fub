// @vitest-environment happy-dom
// Il titolo grande che va a capo: un nome lungo, o un `title:` che è una
// frase, si legge tutto su più righe, come il titolo del prototipo
// (`.ptitle`), invece di tagliarsi in un campo di una riga. Gli a capo veri
// non entrano mai nel nome né in `title:`.
import { afterEach, describe, expect, it, vi } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { history, undo } from "@codemirror/commands";
import { EditorState, Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdownGrammar } from "../grammar";
import { livePreview } from "../livepreview";
import { liveReveal } from "../../../live-reveal";
import { blocksMode, type BlocksOptions } from "../blocks/index";
import { focusTitleForNaming, oneLineTitle } from "./header";
import "../../../../../i18n/strings";
import { parsedView } from "../test-support";

const views: EditorView[] = [];
const restores: (() => void)[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  for (const restore of restores.splice(0)) restore();
  document.body.replaceChildren();
});

function mount(doc: string, options: BlocksOptions = {}): EditorView {
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      extensions: [
        history(),
        markdown({ base: markdownGrammar }),
        livePreview({ openWikilink() {}, searchTag() {} }),
        Prec.highest(liveReveal.of("mai")),
        blocksMode({ page: () => "Nota", ...options }),
      ],
    }),
  });
  parsedView(view);
  views.push(view);
  return view;
}

/// Il motore di prova non impagina: il campo largo `width` px tiene un
/// carattere ogni 20 px, e ogni riga è alta 46 px, come un titolo che va a
/// capo. L'osservatore delle misure scatta con `layout()`, come al primo
/// disegno e a ogni cambio di larghezza del browser.
function fakeLayout(initial: number) {
  let width = initial;
  const lines = (field: HTMLTextAreaElement) => Math.max(1, Math.ceil(field.value.length / Math.floor(width / 20)));
  const owner = HTMLTextAreaElement.prototype;
  for (const [name, get] of [
    ["scrollHeight", function (this: HTMLTextAreaElement) { return lines(this) * 46; }],
    ["clientWidth", () => width],
  ] as const) {
    const before = Object.getOwnPropertyDescriptor(owner, name);
    Object.defineProperty(owner, name, { configurable: true, get });
    restores.push(() => {
      if (before) Object.defineProperty(owner, name, before);
      else delete (owner as unknown as Record<string, unknown>)[name];
    });
  }
  const original = globalThis.ResizeObserver;
  const watched: Array<{ callback: ResizeObserverCallback; target: Element; observer: ResizeObserver }> = [];
  class LayoutObserver {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(target: Element): void {
      watched.push({ callback: this.callback, target, observer: this as unknown as ResizeObserver });
    }
    unobserve(): void {}
    disconnect(): void {
      for (let i = watched.length - 1; i >= 0; i -= 1) if (watched[i]!.observer === (this as unknown as ResizeObserver)) watched.splice(i, 1);
    }
  }
  globalThis.ResizeObserver = LayoutObserver as unknown as typeof ResizeObserver;
  restores.push(() => {
    globalThis.ResizeObserver = original;
  });
  return {
    height: (field: HTMLTextAreaElement) => `${lines(field) * 46}px`,
    layout: (next = width) => {
      width = next;
      for (const { callback, target, observer } of [...watched]) {
        if (target.isConnected) callback([{ target } as ResizeObserverEntry], observer);
      }
    },
  };
}

const title = (view: EditorView) => view.dom.querySelector<HTMLTextAreaElement>(".cm-fub-page-title")!;
const key = (target: HTMLElement, name: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};
/// Ciò che fa il browser quando si incolla `text` al posto della selezione.
function paste(field: HTMLTextAreaElement, text: string): void {
  const start = field.selectionStart;
  field.value = field.value.slice(0, start) + text + field.value.slice(field.selectionEnd);
  field.setSelectionRange(start + text.length, start + text.length);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const LONG = "Una nota col nome lunghissimo che non sta su una riga sola della testata";

describe("il titolo lungo va a capo", () => {
  it("è un campo di più righe, alto quanto le sue righe, e chi ospita lo rimisura", () => {
    const layout = fakeLayout(640);
    const measure = vi.spyOn(EditorView.prototype, "requestMeasure");
    const view = mount("Testo", { page: () => LONG, rename: async () => null });
    const field = title(view);
    // Un `input` taglia il nome lungo: il titolo è un `textarea` di una riga
    // che va a capo.
    expect(field.tagName).toBe("TEXTAREA");
    expect(field.getAttribute("rows")).toBe("1");
    expect(field.value).toBe(LONG);
    // Al primo disegno prende l'altezza delle sue righe: tre, a 640 px.
    layout.layout();
    expect(field.style.height).toBe("138px");
    // Più stretto (il riquadro a 700 px), più righe; e chi ospita rimisura.
    measure.mockClear();
    layout.layout(320);
    expect(field.style.height).toBe(layout.height(field));
    expect(field.style.height).toBe("230px");
    expect(measure).toHaveBeenCalled();
    // Mentre si scrive l'altezza segue: più testo, più righe.
    measure.mockClear();
    field.focus();
    field.value = `${LONG}, e ancora di più per un'altra riga intera`;
    field.dispatchEvent(new Event("input", { bubbles: true }));
    expect(field.style.height).toBe(layout.height(field));
    expect(field.style.height).toBe("368px");
    expect(measure).toHaveBeenCalled();
    // Esc torna al nome di prima, e all'altezza sua.
    key(field, "Escape");
    expect(field.value).toBe(LONG);
    expect(field.style.height).toBe("230px");
    measure.mockRestore();
  });

  it("un a capo incollato diventa uno spazio, e Invio rinomina con una riga sola", async () => {
    const rename = vi.fn(async () => null);
    const view = mount("Testo", { rename });
    const field = title(view);
    field.focus();
    field.setSelectionRange(0, field.value.length);
    paste(field, "Riunione  \r\n\n  del lunedì\nmattina");
    expect(field.value).toBe("Riunione del lunedì mattina");
    expect(field.value).not.toMatch(/[\r\n]/);
    // Il cursore resta dopo il testo incollato.
    expect(field.selectionStart).toBe(field.value.length);
    key(field, "Enter");
    await settle();
    expect(rename).toHaveBeenCalledWith("Riunione del lunedì mattina");
    expect(view.state.doc.lineAt(view.state.selection.main.head).text).toBe("Testo");
  });

  it("un a capo in mezzo tiene il cursore al suo posto", () => {
    const view = mount("Testo", { rename: async () => null });
    const field = title(view);
    field.focus();
    field.setSelectionRange(2, 2);
    paste(field, "a\nb");
    expect(field.value).toBe("Noa bta");
    expect(field.selectionStart).toBe(5);
  });

  it("Invio e Maiusc+Invio non scrivono un a capo", () => {
    const view = mount("Testo", { rename: async () => null });
    const field = title(view);
    field.focus();
    expect(key(field, "Enter").defaultPrevented).toBe(true);
    field.focus();
    expect(key(field, "Enter", { shiftKey: true }).defaultPrevented).toBe(true);
    expect(title(view).value).toBe("Nota");
  });

  it("`title:` lungo resta una riga sola nel frontmatter, con un passo d'annullamento", () => {
    const view = mount("---\ntitle: Breve\n---\nTesto", { rename: async () => null });
    const field = title(view);
    field.focus();
    field.setSelectionRange(0, field.value.length);
    paste(field, `${LONG}\nseconda riga`);
    key(field, "Enter");
    expect(view.state.doc.toString()).toBe(`---\ntitle: ${LONG} seconda riga\n---\nTesto`);
    undo(view);
    expect(view.state.doc.toString()).toBe("---\ntitle: Breve\n---\nTesto");
  });

  it("la nota appena nata ha ancora il nome scelto nel campo che va a capo", () => {
    const view = mount("Testo", { page: () => LONG, rename: async () => null });
    expect(focusTitleForNaming(view.dom.querySelector(".cm-fub-page")!)).toBe(true);
    const field = title(view);
    expect(document.activeElement).toBe(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, LONG.length]);
  });

  it("oneLineTitle toglie ogni a capo con gli spazi attorno, e lascia gli altri spazi", () => {
    expect(oneLineTitle("a\nb")).toBe("a b");
    expect(oneLineTitle("a \r\n\t b")).toBe("a b");
    expect(oneLineTitle("a  b")).toBe("a  b");
    expect(oneLineTitle("\nab\n")).toBe(" ab ");
  });
});
