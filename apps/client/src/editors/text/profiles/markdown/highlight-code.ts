import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import type { Parser } from "@lezer/common";
import { classHighlighter, highlightTree } from "@lezer/highlight";
import { Race } from "../../../../ui/race";
import type { Teardown } from "../../../../ui/lifetime";

/** The editing and rendered surfaces load the same language descriptions. */
export function highlightMarkdownCode(container: HTMLElement): Teardown {
  const race = new Race();
  void race.last(async (expected) => {
    await expected(Promise.all(Array.from(container.querySelectorAll<HTMLElement>("pre > code")).map(async (code) => {
      if (code.closest("[data-ui-slot]")) return;
      const languageName = Array.from(code.classList).find((name) => name.startsWith("language-"))?.slice(9);
      if (!languageName || languageName.toLowerCase() === "mermaid") return;
      const description = LanguageDescription.matchLanguageName(languages, languageName, true);
      if (!description) return;
      const support = await expected(description.load().catch(() => null));
      // A missing optional language chunk leaves readable, unmodified code.
      if (!support) return;
      paintCode(code, support.language.parser);
      container.dispatchEvent(new Event("markdown-resize", { bubbles: true }));
    })));
  });
  return () => race.cancel();
}

/// Colora il testo di `code` con le classi `tok-*` del parser dato: le stesse
/// della Lettura delle note, così la pelle ha una tavolozza sola.
export function paintCode(code: HTMLElement, parser: Parser): void {
  const source = code.textContent ?? "";
  const fragment = document.createDocumentFragment();
  let previous = 0;
  highlightTree(parser.parse(source), classHighlighter, (from, to, classes) => {
    if (from > previous) fragment.append(document.createTextNode(source.slice(previous, from)));
    const span = document.createElement("span");
    span.className = classes;
    span.textContent = source.slice(from, to);
    fragment.append(span);
    previous = to;
  });
  if (previous < source.length) fragment.append(document.createTextNode(source.slice(previous)));
  code.replaceChildren(fragment);
}
