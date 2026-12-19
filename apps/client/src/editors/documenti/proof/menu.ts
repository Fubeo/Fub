// Le voci del correttore nel menu del documento (T31): i suggerimenti, poi il dizionario e «Ignora». Il
// menu lo disegna la shell; le voci di ciò che sta sotto (il testo, la tabella) vengono dopo queste.
import { errorText } from "../../../host/errors";
import { t } from "../../../i18n/strings";
import { MENU_RULE, menuBelow, type SurfaceMenu, type SurfaceMenuItem } from "../../core/editor-menu";
import type { SurfacePoint } from "../../core/registry";
import type { Disposer, DxPartContext } from "../context";
import type { ProofMarks } from "./marks";
import type { DocProof, ProofMark } from "./proof";

/** Sopra il testo (come `POINTER_PRIORITY.text`, 10), sotto l'oggetto (30). */
export const PROOF_MENU_PRIORITY = 20;
/** Quanti suggerimenti diventano voci del menu, come nelle note. */
const SUGGESTED = 4;

export function mountProofMenu(ctx: DxPartContext, proof: DocProof, marks: ProofMarks, notify?: (message: string) => void): Disposer {
  const warn = (error: unknown): void => console.warn("documenti: la correzione non è riuscita", error);
  const editable = (): boolean => {
    const s = ctx.state.get();
    return !s.readonly && s.mode !== "lettura";
  };

  /** Il segno sotto il cursore: il menu aperto da tastiera. */
  const atCaret = (): ProofMark | null => {
    const focus = ctx.pane.caret()?.selection.focus ?? ctx.pane.selection()?.focus;
    if (!focus || focus.story !== "body") return null;
    const path = focus.path.join(".");
    return proof.marks().find((mark) => mark.path.join(".") === path && focus.off >= mark.start && focus.off <= mark.end) ?? null;
  };

  const menu = (at: SurfacePoint | null): SurfaceMenu | null => {
    // In Lettura i segni non si vedono: nemmeno le loro voci.
    if (ctx.state.get().mode === "lettura") return null;
    const mark = at ? marks.at(at) : atCaret();
    if (!mark) return null;
    const { issue } = mark;
    const suggestions: SurfaceMenuItem[] = editable()
      ? issue.suggestions.slice(0, SUGGESTED).map((label, i) => ({
          id: `proof.suggestion.${i}`,
          label,
          run: () => void proof.replace(mark, label).then(() => ctx.layers.ime.focus({ preventScroll: true }), warn),
        }))
      : [];
    const own: SurfaceMenuItem[] = [{ id: "proof.ignore", label: t("proof.ignore"), run: () => proof.ignore(mark) }];
    if (issue.kind === "spelling") {
      own.unshift({
        id: "proof.add_word",
        label: t("proof.add_word"),
        run: () => void proof.addWord(mark).then(
          (message) => {
            if (message) notify?.(message);
          },
          (error: unknown) => notify?.(t("proof.add_word_failed", { word: mark.text, reason: errorText(error, "specie") })),
        ),
      });
    }
    return {
      target: { kind: "spelling", ...(issue.kind === "grammar" ? { label: t("editor_menu.head.grammar") } : {}), name: mark.text },
      ...(at ? {} : { at: menuBelow(marks.box(mark)) }),
      context: [
        // Senza suggerimenti il menu dice almeno che cosa non va.
        ...(suggestions.length > 0 ? suggestions : [{ id: "proof.message", label: issue.message, enabled: false }]),
        MENU_RULE,
        ...own,
      ],
    };
  };
  return ctx.offer.menu({ priority: PROOF_MENU_PRIORITY, menu });
}
