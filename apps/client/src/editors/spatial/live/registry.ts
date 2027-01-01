// Il punto d'incontro della sessione live di un disegno: ciò che la shell, la
// superficie e la sessione si devono dire senza che il codice della sessione
// sia caricato.
//
// La sessione (`session.ts` e i suoi moduli) arriva con un `import()` alla
// prima «Avvia sessione live»: chi non la usa non la scarica. Questo modulo
// invece è piccolo e sta con la shell, perché lo leggono tutti e tre:
//
// - **i comandi**, per sapere se un disegno ha già una sessione;
// - **la superficie**, che offre il suo foglio (`offerStage`) e annota
//   l'operazione di ogni gesto (`noteSceneChange`);
// - **la sessione**, che disegna sui fogli offerti e manda allo scrittore le
//   operazioni nate sul PC.

import { registerDocumentCache } from "../../../state/document-caches";
import type { Op } from "../scene/ops";
import type { DrawStage } from "../tools/editor";

/// Un foglio del disegno montato in un riquadro.
export interface LiveStage {
  /// La superficie del disegno, dove la sessione mette il suo indicatore.
  readonly root: HTMLElement;
  readonly stage: DrawStage;
  /// Il foglio si vede: Disegno, e non Lettura.
  visible(): boolean;
  /// Il disegno è di Fub e si modifica: né un SVG estraneo né la sola lettura.
  editable(): boolean;
}

/// Una sessione live aperta, vista da fuori.
export interface LiveHandle {
  /// Il documento, adesso: segue le rinomine.
  readonly doc: string;
  /// Apre il pannello della sessione.
  show(): void;
  /// «Termina»: risponde ai commit rimasti e chiude.
  stop(): Promise<void>;
}

/// I fogli offerti, col documento che mostrano adesso.
const stages = new Map<LiveStage, string>();
let renames: (() => void) | null = null;
const listeners = new Set<() => void>();
const sessions = new Set<LiveHandle>();
let noted: { readonly text: string; readonly op: Op | null } | null = null;

function changed(): void {
  for (const listener of [...listeners]) listener();
}

/// Il riquadro può restare montato mentre il file cambia nome: il foglio segue
/// il documento, come la sessione. L'iscrizione dura quanto la shell.
///
/// Sta in una funzione sua, e non dentro `offerStage`, per una ragione di
/// memoria: V8 dà a tutte le closure nate in una chiamata lo stesso contesto.
/// Se nascessero lì, la cache iscritta per sempre terrebbe vivo il contesto
/// della prima `offerStage` e con lui il suo `stage` — il primo editor del
/// disegno aperto, con tutto il suo DOM, anche dopo la chiusura.
function followRenames(): void {
  renames ??= registerDocumentCache({
    invalidate: () => {},
    rename: (from, to) => {
      for (const [offered, shown] of stages) if (shown === from) stages.set(offered, to);
    },
  });
}

/// Offre il foglio di un editor montato sul documento `doc`. Il ritorno lo
/// ritira.
export function offerStage(doc: string, stage: LiveStage): () => void {
  followRenames();
  stages.set(stage, doc);
  changed();
  return () => {
    if (stages.delete(stage)) changed();
  };
}

/// I fogli montati sul documento `doc`.
export function stagesOf(doc: string): LiveStage[] {
  return [...stages].filter(([, shown]) => shown === doc).map(([stage]) => stage);
}

/// Se il documento `doc` è montato come disegno di Fub che si modifica: solo
/// lì si avvia una sessione. Vale anche in Lettura e nel sorgente.
export function editableHere(doc: string): boolean {
  return stagesOf(doc).some((stage) => stage.editable());
}

/// Avvisa quando un foglio arriva o se ne va. Il ritorno smette.
export function onStages(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/// Annota l'operazione che ha portato il disegno a `text`. La superficie la
/// scrive prima di consegnare il gesto alla `DocumentSession`, e la sessione
/// live la ritrova nella diffusione che segue, nello stesso giro.
export function noteSceneChange(text: string, op: Op | null): void {
  noted = { text, op };
}

/// L'operazione annotata per `text`, una volta sola.
export function takeSceneChange(text: string): Op | null {
  const found = noted;
  noted = null;
  return found !== null && found.text === text ? found.op : null;
}

export function addLive(handle: LiveHandle): void {
  sessions.add(handle);
  changed();
}

export function removeLive(handle: LiveHandle): void {
  if (sessions.delete(handle)) changed();
}

/// La sessione del documento `doc`, se c'è.
export function liveFor(doc: string): LiveHandle | null {
  for (const handle of sessions) if (handle.doc === doc) return handle;
  return null;
}

/// Le sessioni aperte, nell'ordine in cui sono partite.
export function liveSessions(): readonly LiveHandle[] {
  return [...sessions];
}
