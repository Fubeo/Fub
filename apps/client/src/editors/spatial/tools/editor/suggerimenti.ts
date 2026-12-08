// L'editor del disegno: la riga dei suggerimenti. Un pezzo di createDrawEditor
// (`../editor.ts`): lavora sul contesto che i pezzi condividono.
//
// Col fuoco nel disegno la riga della banda (`shells/scrittoio/frame/
// hints-row.ts`, porta `editors/core/hints.ts`) dice i tasti che servono
// adesso, come il simulatore (`svxHints`):
//
// - un tracciato aperto con la Penna del motore: come finirlo, togliere
//   l'ultimo punto, chiuderlo;
// - la Selezione diretta (i punti): come toglierne uno e spostarli;
// - altrimenti i tasti di tutti i giorni. Coi tasti di VectorCraft (il motore
//   del Completo c'è e il suo indice è arrivato) Selezione, punti, penna, Ctrl
//   senza agganci e Ctrl+Y contorni; senza, quelli di Fub: scegli, rettangolo,
//   gomma, griglia, e il comando che torna a guardare.
//
// Ogni voce c'è solo se il suo tasto fa davvero quella cosa adesso: la
// lettera di uno strumento solo se lo strumento c'è (di Fub, o pronto nel
// motore), un tasto del tracciato solo se lo strumento lo prende. Avvisare
// costa un contatore: la riga rilegge dopo la pausa.

import { openHintSource, type HintItem } from "../../../core/hints";
import { A_PIU_CLIC } from "../../motore/tracciati";
import { t } from "../../strings";
import { toolsOf, type ToolId } from "../registry";
import type { EditorContext } from "./context";

/// Ciò che i suggerimenti danno agli altri pezzi dell'editor.
export interface SuggerimentiContext {
  /// Qualcosa che la riga dice può essere cambiato (lo strumento, la sola
  /// lettura): la riga rilegge dopo la pausa.
  /// Manca finché il pezzo non è montato: `syncControls` gira anche prima.
  suggerimentiCambiati?: () => void;
}

/// Un campo dove si scrive: lì i tasti del disegno non partono, e la riga
/// lascia la parola a chi li prende.
function scrive(el: Element | null): boolean {
  if (el === null) return false;
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
  if (el instanceof HTMLInputElement) return !["button", "checkbox", "radio", "range", "color"].includes(el.type);
  return el instanceof HTMLElement && el.isContentEditable;
}

/// Le voci di adesso: `null` senza il fuoco nel disegno o in sola lettura.
export function vociDelDisegno(ctx: EditorContext): readonly HintItem[] | null {
  const doc = ctx.root.ownerDocument;
  const attivo = doc.activeElement;
  if (attivo === null || !ctx.root.contains(attivo) || scrive(attivo)) return null;
  if (!ctx.editable()) return null;

  const motore = ctx.motoreTool;
  const stato = motore === null ? null : ctx.statoStrumento(motore);
  const prende = new Set(stato?.claims_keys ?? []);
  if (motore !== null && A_PIU_CLIC.has(motore) && stato?.busy === true) {
    return [
      ...(prende.has("Enter") ? [{ keys: ["Enter"], say: t("draw.hint.path.finish") }] : []),
      ...(prende.has("Backspace") ? [{ keys: ["Backspace"], say: t("draw.hint.path.back") }] : []),
      { keys: [], say: t("draw.hint.path.close") },
    ];
  }
  if (motore === "directSelection") {
    const punti = (stato?.anchors?.length ?? 0) > 0;
    return [
      ...(prende.has("Enter") ? [{ keys: ["Enter"], say: t("draw.hint.points.done") }] : []),
      ...(punti ? [{ keys: ["Delete"], say: t("draw.hint.points.delete") }] : []),
      { keys: [], say: t("draw.hint.points.drag") },
      // Alt su una maniglia la sposta da sola (`independent` in `direct.rs`).
      { keys: ["Alt"], say: t("draw.hint.points.handle") },
    ];
  }

  const completo = ctx.completoMotore?.() ?? null;
  if (completo?.conMotore?.() === true) {
    // La lettera vale se sceglie uno strumento pronto del motore.
    const lettera = (key: string, say: string): HintItem[] =>
      completo.strumentoDelTasto?.({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }) != null
        ? [{ keys: [key], say }]
        : [];
    return [
      ...lettera("v", t("draw.hint.selection")),
      ...lettera("a", t("draw.hint.points")),
      ...lettera("p", t("draw.hint.pen")),
      { keys: ["Mod"], say: t("draw.hint.free") },
      { keys: ["Mod-y"], say: t("draw.hint.outlines") },
    ];
  }

  // I tasti di Fub: la lettera dello strumento, se lo strumento c'è qui.
  const strumenti = toolsOf(ctx.features);
  const strumento = (id: ToolId, say: string): HintItem[] => {
    const spec = strumenti.find((each) => each.id === id);
    return spec === undefined || spec.shortcut === "" ? [] : [{ keys: [spec.shortcut], say }];
  };
  return [
    ...strumento("select", t("draw.hint.choose")),
    ...strumento("rect", t("draw.hint.rect")),
    ...strumento("eraser", t("draw.hint.eraser")),
    ...(ctx.features.has("grid") ? [{ keys: ["#"], say: t("draw.hint.grid") }] : []),
    { command: "shell.mode.reading", say: t("draw.hint.reading") },
  ];
}

/// Monta i suggerimenti: una fonte che parla solo col fuoco nel disegno.
export function installSuggerimenti(ctx: EditorContext): void {
  const fonte = openHintSource(() => {
    const items = vociDelDisegno(ctx);
    return items === null ? null : { id: "disegno", items };
  });
  ctx.life.add(() => fonte.close());
  ctx.suggerimentiCambiati = () => fonte.changed();
  // Chi prende il fuoco va in cima; chi lo perde lascia la riga a chi l'ha preso.
  ctx.life.listen(ctx.root, "focusin", () => fonte.changed(true));
  ctx.life.listen(ctx.root, "focusout", () => fonte.changed());
  // Lo spazio, il motore che arriva, la selezione: la banda di stato li segue già.
  ctx.life.add(ctx.status.subscribe(() => fonte.changed()));
  ctx.life.add(ctx.ascoltaStrumentoMotore(() => fonte.changed()));
  ctx.life.add(ctx.ascoltaStati(() => fonte.changed()));
}
