// Il menu del tasto destro su un blocco di codice: niente formato, la copia e
// il linguaggio, e in fondo «Togli il blocco, tieni il testo».
import type { EditorState, TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { t } from "../../../../i18n/strings";
import { MENU_RULE, type SurfaceMenu, type SurfaceMenuClipboard, type SurfaceMenuItem } from "../../../core/editor-menu";
import { MENU_CODE_LANGUAGES as CODE_LANGUAGES } from "./block-groups";
import { type CodeFence, codeFenceAt, setLanguage, unwrapFence } from "./code-fence";
import type { codeBlockAt } from "./menu";

/// Ciò che il menu chiede alla superficie.
export interface CodeMenuHost {
  readonly docId: string;
  readonly writable: boolean;
  copy(text: string): void;
  /// «Incolla», con le parole che ha negli altri menu della nota.
  paste(): SurfaceMenuItem;
  /// La barra degli appunti, quando c'è del codice scelto: «Incolla» è lì.
  readonly clipboard?: SurfaceMenuClipboard;
  placeCursor(at: number): void;
  command(run: (view: EditorView) => boolean): void;
}

export function codeMenu(code: NonNullable<ReturnType<typeof codeBlockAt>>, host: CodeMenuHost): SurfaceMenu {
  const edit = (change: (state: EditorState, fence: CodeFence) => TransactionSpec): void => host.command((view) => {
    const fence = codeFenceAt(view.state, code.from);
    if (fence) view.dispatch(change(view.state, fence));
    return fence !== null;
  });
  const current = code.language.toLowerCase();
  const language = (value: string, label: string): SurfaceMenuItem => ({
    id: `markdown.code.language.${value || "text"}`,
    label,
    radio: true,
    checked: current === value,
    run: () => edit((state, fence) => setLanguage(state, fence, value)),
  });
  const known = CODE_LANGUAGES.some(([value]) => value === current);
  return {
    target: { kind: "code", name: code.language || undefined },
    ...(host.clipboard ? { clipboard: host.clipboard } : {}),
    context: [
      { id: "markdown.code.copy", label: t("editor_menu.code.copy"), icon: "copy", run: () => host.copy(code.code) },
      ...(host.writable ? [
        {
          id: "markdown.code.language",
          label: t("editor_menu.code.language"),
          items: [
            ...(known || code.language === "" ? [] : [{ id: "markdown.code.language.current", label: code.language, radio: true, checked: true }]),
            ...CODE_LANGUAGES.map(([value, label]) => language(value, label)),
            language("", t("editor_menu.code.plain")),
            MENU_RULE,
            { id: "markdown.code.language.other", label: t("editor_menu.code.other"), run: () => host.placeCursor(code.info.to) },
          ],
        },
        MENU_RULE,
        ...(host.clipboard ? [] : [host.paste()]),
        MENU_RULE,
        { id: "markdown.code.unwrap", label: t("editor_menu.code.unwrap"), icon: "trash", run: () => edit(unwrapFence) },
      ] : []),
    ],
    note: { kind: "note", id: host.docId },
  };
}
