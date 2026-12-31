import { languages } from "@codemirror/language-data";
import { foldService, syntaxTree } from "@codemirror/language";
import { Prec, RangeSetBuilder, type Extension } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  keymap,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import type { SyntaxForm } from "../../../../host/contract";
import { markdownEditingExtensions } from "./commands";
import { markdownCompletions, type CompletionSources } from "./completions";
import { embedAnchor } from "./embed-anchor";
import { linkDialog } from "./link-dialog";
import { livePreview, type LivePreviewCallbacks } from "./livepreview";
import { cursorElements } from "./cursor-elements";
import { markdownPaste } from "./paste";
import { formulaPaste } from "./math/paste";
import { openLinkKeymap } from "./open-link";
import { markdownSupport } from "./grammar";
import { bareBrackets } from "./bare-brackets";
import { cardNote } from "./card-rows";
import { frontmatterRange } from "./render";
import { blockIdMarks } from "./block-id";
import { transformKeymap } from "./blocks/transform";
import { commentSource } from "./comments/source";
import type { NoteFactsExtensions } from "./note-facts";
import { italianTypography } from "./typography";
import { taskRecurrence, type NextOccurrence } from "./task-toggle";

/// Il profilo dice di sé con una classe sull'editor: il corpo di lettura
/// (carattere, misura, interlinea) glielo dà la pelle sotto
/// `.cm-fub-markdown .cm-content` (`theme/scrittoio/skin/document.css`), come
/// ogni altro colore e carattere del documento (issue #242).
const typography = EditorView.editorAttributes.of({ class: "cm-fub-markdown" });

/// Il codice resta monospaziato in Sorgente e in Live: il corpo di lettura
/// vale per la prosa, non per l'indentazione di un blocco di codice.
const codeLine = Decoration.line({ class: "cm-fub-code-line" });

function codeLines(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const tree = syntaxTree(view.state);
  let last = -1;
  for (const { from, to } of view.visibleRanges) {
    tree.iterate({
      from,
      to,
      enter(node) {
        if (node.name !== "FencedCode" && node.name !== "CodeBlock") return;
        const doc = view.state.doc;
        for (let line = doc.lineAt(Math.max(node.from, from)); ; line = doc.line(line.number + 1)) {
          if (line.from > last) {
            builder.add(line.from, line.from, codeLine);
            last = line.from;
          }
          if (line.to >= Math.min(node.to, to) || line.number >= doc.lines) break;
        }
        return false;
      },
    });
  }
  return builder.finish();
}

const monospaceCode: Extension = [
  ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = codeLines(view);
      }
      update(update: ViewUpdate): void {
        if (update.docChanged || update.viewportChanged || syntaxTree(update.state) !== syntaxTree(update.startState)) {
          this.decorations = codeLines(update.view);
        }
      }
    },
    { decorations: (plugin) => plugin.decorations },
  ),
  // La misura sta qui, il carattere e l'interlinea nella pelle
  // (`document.css`).
  Prec.high(EditorView.theme({
    ".cm-fub-code-line": { fontSize: "0.9em" },
  })),
];

/// Il frontmatter YAML resta YAML: il parser Markdown di CodeMirror non lo
/// conosce, e senza questa riga `---` diventa una riga orizzontale e la
/// chiave sopra il secondo `---` un titolo Setext. La regola che lo riconosce
/// è la stessa della resa (`detectFrontmatter`).
const frontmatterLine = Decoration.line({ class: "cm-fub-frontmatter" });

function frontmatterLines(view: EditorView): DecorationSet {
  const range = frontmatterRange(view.state.doc);
  if (!range) return Decoration.none;
  const builder = new RangeSetBuilder<Decoration>();
  const doc = view.state.doc;
  for (let line = doc.lineAt(range.from); ; line = doc.line(line.number + 1)) {
    builder.add(line.from, line.from, frontmatterLine);
    if (line.to + 1 >= range.to || line.number >= doc.lines) break;
  }
  return builder.finish();
}

/// Il frontmatter si piega dalla sua prima riga fino al `---` che lo chiude.
const frontmatterFold = foldService.of((state, lineStart, lineEnd) => {
  if (lineStart !== 0) return null;
  const range = frontmatterRange(state.doc);
  if (!range) return null;
  const end = state.doc.lineAt(Math.max(range.to - 1, 0)).to;
  return end > lineEnd ? { from: lineEnd, to: end } : null;
});

const frontmatter: Extension = [
  frontmatterFold,
  ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = frontmatterLines(view);
      }
      update(update: ViewUpdate): void {
        if (update.docChanged) this.decorations = frontmatterLines(update.view);
      }
    },
    { decorations: (plugin) => plugin.decorations },
  ),
  // La misura sta qui; carattere, interlinea, inchiostro e fondo nella pelle
  // (`document.css`).
  Prec.highest(EditorView.theme({
    ".cm-fub-frontmatter": { fontSize: "0.85em" },
    ".cm-fub-frontmatter *": {
      fontWeight: "inherit !important",
      fontSize: "inherit !important",
      color: "inherit !important",
      textDecoration: "none !important",
    },
  })),
];

export interface MarkdownProfileOptions {
  readonly callbacks: LivePreviewCallbacks;
  readonly completions: CompletionSources;
  /// La riga dei dati sotto il titolo: in Scrittura (coi Blocchi la mette
  /// la testata), mai in Sorgente. Senza, la riga non c'è.
  readonly noteFacts?: NoteFactsExtensions;
  /// La regola della ricorrenza dei compiti (`task-toggle.ts`): senza, la
  /// spunta di un compito `🔁` non fa nascere il successivo.
  readonly nextOccurrence?: NextOccurrence;
  /// La nota si scrive in una scheda della lavagna: in Scrittura le righe
  /// stanno dove le mette la scheda letta (`card-rows.ts`).
  readonly inCard?: boolean;
}

export interface MarkdownProfile {
  /// Produces the complete Markdown extension for the TextEngine profile seam.
  extensions(): Extension;
  /// Changes whether live-preview decorations are mounted on the next reconfigure.
  setLivePreview(on: boolean): void;
  /// I Blocchi (H1), dentro Scrittura: `null` spenti; altrimenti le loro
  /// estensioni, sopra la resa viva, con la rivelazione dei segni di
  /// `editor.live-reveal` come il resto della resa.
  setBlocks(extension: Extension | null): void;
  /// Replaces the syntax declaration used by live preview on the next reconfigure.
  setSyntaxForms(forms: readonly SyntaxForm[]): void;
  /// Mounts the proofing extension (`./proof`) on the next reconfigure. It is
  /// loaded after the surface, so it arrives here instead of in the options.
  setProof(extension: Extension): void;
}

/// Owns Markdown-specific CodeMirror configuration while leaving document,
/// selection, and history to TextEngine. Callers update the profile and then
/// invoke the engine's generic `reconfigure()` seam.
export function createMarkdownProfile(options: MarkdownProfileOptions): MarkdownProfile {
  let previewOn = true;
  let blocks: Extension | null = null;
  let syntaxForms: readonly SyntaxForm[] | undefined;
  // Un'estensione sola per la vita del profilo: un `reconfigure` (Live ↔
  // Sorgente) tiene la stessa istanza del plugin, e con lei le parole
  // ignorate in questa sessione.
  let proof: Extension = [];
  // La tipografia italiana (`editor.typography`), in Sorgente e in Scrittura:
  // un'istanza sola, che tiene l'impostazione letta fra un `reconfigure` e
  // l'altro.
  const quotes = italianTypography({ forms: () => syntaxForms });

  return {
    extensions() {
      return [
        typography,
        monospaceCode,
        frontmatter,
        markdownEditingExtensions(),
        // Le formule incollate coi loro delimitatori (T65), prima dell'incolla
        // del Markdown.
        formulaPaste,
        markdownPaste,
        quotes,
        openLinkKeymap(options.callbacks),
        markdownSupport(languages),
        // `[parole]` senza collegamento resta testo anche nei colori (UX-612).
        bareBrackets,
        cursorElements,
        // «Trasforma in» da tastiera (Mod-Alt-0…8) vale in Scrittura.
        previewOn ? [livePreview(options.callbacks, syntaxForms), embedAnchor, linkDialog(options.completions.searchNotes), blockIdMarks, Prec.high(keymap.of(transformKeymap))] : commentSource(syntaxForms),
        // I Blocchi stanno dentro Scrittura, sopra la resa viva; la
        // rivelazione dei segni resta quella di `editor.live-reveal`.
        previewOn && blocks !== null ? blocks : [],
        previewOn && options.inCard ? cardNote() : [],
        previewOn && options.noteFacts ? [options.noteFacts.field, blocks === null ? options.noteFacts.live : []] : [],
        markdownCompletions(options.completions),
        options.nextOccurrence ? taskRecurrence.of(options.nextOccurrence) : [],
        proof,
      ];
    },
    setLivePreview(on) {
      previewOn = on;
    },
    setBlocks(extension) {
      blocks = extension;
    },
    setSyntaxForms(forms) {
      syntaxForms = forms;
    },
    setProof(extension) {
      proof = extension;
    },
  };
}
