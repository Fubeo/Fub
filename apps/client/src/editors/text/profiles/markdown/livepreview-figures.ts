// Le figure delle pagine accanto ai wikilink, in Live.
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { figureMask, PAGE_FIGURES } from "../../../../ui/page-mark";

/// Le figure del set accanto ai wikilink: una regola per figura, con la sua
/// maschera. Si fanno quando si monta un editor e non al caricamento del
/// modulo, perché una figura può essere registrata da un modulo che si monta
/// dopo (la stella della cornice); si rifanno solo se le figure disegnate sono
/// cambiate. Una figura che nessuno disegna non ha regola, e non mostra niente.
let figureMarks: { key: string; theme: Extension } | null = null;

export function figureTheme(): Extension {
  const masks = PAGE_FIGURES.map((name) => [name, figureMask(name)] as const).filter(([, mask]) => mask !== "");
  const key = masks.map(([name, mask]) => `${name}=${mask}`).join(" ");
  if (figureMarks?.key === key) return figureMarks.theme;
  const theme = EditorView.baseTheme(Object.fromEntries(masks.map(([name, mask]) => [
    // La forma dalla maschera, il colore dal testo del link, grande quanto
    // una lettera.
    `.cm-fub-wikilink[data-page-figure="${name}"]::before`,
    {
      content: "\"\"",
      width: "1em",
      height: "1em",
      marginInlineEnd: "0.2em",
      display: "inline-block",
      verticalAlign: "-0.15em",
      backgroundColor: "currentColor",
      maskImage: mask,
      maskRepeat: "no-repeat",
      maskSize: "100% 100%",
      WebkitMaskImage: mask,
      WebkitMaskRepeat: "no-repeat",
      WebkitMaskSize: "100% 100%",
    },
  ])));
  figureMarks = { key, theme };
  return theme;
}
