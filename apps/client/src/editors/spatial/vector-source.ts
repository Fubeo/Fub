// La modalità «Sorgente» di un disegno: il testo del file, nel riquadro stesso,
// come nel simulatore (`svg-src.js`). La superficie del disegno resta montata
// accanto, nascosta, con la sua cronologia; l'editor del testo è quello SVG che
// c'è già (`text/profiles/svg.ts`), caricato al primo ingresso.
//
// Una sola regola dice quale delle due ha il testo di adesso (`active`): la
// sorgente in Sorgente, il disegno altrove. Il buffer, la ricerca, i rimandi e
// le selezioni passano tutti da lì, perché un `getDoc` letto dalla superficie
// sbagliata farebbe salvare un testo vecchio. Al cambio di modalità l'altra si
// riallinea con un solo `syncDoc`: un disegno nascosto non si ricostruisce a
// ogni battuta.

import { errorText } from "../../host/errors";
import { onLanguage, t } from "../../i18n/strings";
import { icon } from "../../ui/icons";
import { notify } from "../../ui/notify";
import type { EditorSurface, SurfaceLocation, SurfaceMountContext } from "../core/registry";
import type { EditorChange } from "../core/text-operation";
import type { Theme } from "../../theme/theme";
import { VECTOR_SOURCE_MODE } from "./modes";
import { openHintSource } from "../core/hints";
import { drawingHints } from "./hints";
import type { SvgSurface } from "../text/profiles/svg";

export type SvgSourceModule = Pick<typeof import("../text/profiles/svg"), "mountSvgSurface" | "checkSvg" | "problemText" | "SVG_PREVIEW_MS">;

export interface SourceModeOptions {
  onChange(change: EditorChange): void;
  onSelectionChange(): void;
}

const SOURCE = VECTOR_SOURCE_MODE.id;

/// Il nome con cui la shell chiama il documento negli avvisi: il file senza
/// estensione.
export function docTitle(id: string): string {
  const base = id.split("/").pop() || id;
  const point = base.lastIndexOf(".");
  return point > 0 ? base.slice(0, point) : base;
}

/// L'offset in byte UTF-8 dell'inizio della riga `line` (da 1), alla colonna
/// `column` (da 1, in caratteri): dove «Vai alla riga» porta il cursore.
export function byteOfLine(text: string, line: number, column: number): number {
  let start = 0;
  for (let current = 1; current < line; current++) {
    const next = text.indexOf("\n", start);
    if (next < 0) break;
    start = next + 1;
  }
  const end = text.indexOf("\n", start);
  const lineEnd = end < 0 ? text.length : end;
  const at = Math.min(start + Math.max(0, column - 1), lineEnd);
  return new TextEncoder().encode(text.slice(0, at)).length;
}

/// Aggiunge «Sorgente» a una superficie vettoriale. `mountInner` monta il
/// disegno nell'host che riceve; `load` dà l'editor SVG, al primo ingresso.
export function withSourceMode(
  context: SurfaceMountContext,
  mountInner: (context: SurfaceMountContext) => EditorSurface,
  options: SourceModeOptions,
  load: () => Promise<SvgSourceModule> = () => import("../text/profiles/svg"),
): EditorSurface {
  const vectorHost = document.createElement("div");
  vectorHost.className = "vector-host";
  const sourceHost = document.createElement("div");
  sourceHost.className = "vector-source";
  sourceHost.hidden = true;
  // La riga dei suggerimenti in Sorgente (E6): il disegno ha la sua, che
  // tace finché il fuoco è qui.
  const hints = openHintSource(() => (
    !sourceHost.hidden && sourceHost.contains(document.activeElement)
      ? drawingHints({ mode: "source", workspace: "simple", engineTool: null, busy: false, selected: false })
      : null
  ));
  sourceHost.addEventListener("focusin", () => hints.changed(true));
  sourceHost.addEventListener("focusout", () => hints.changed());
  // La barra dell'errore, sotto il testo (`.svs-err` del simulatore): cortese,
  // perché mentre si scrive un tag il testo è rotto a ogni battuta.
  const errorBar = document.createElement("div");
  errorBar.className = "vector-source-error";
  errorBar.setAttribute("role", "status");
  errorBar.hidden = true;
  const errorIcon = document.createElement("span");
  errorIcon.className = "vector-source-error-icon";
  errorIcon.innerHTML = icon("code");
  const errorLine = document.createElement("span");
  errorLine.className = "vector-source-error-text";
  const goButton = document.createElement("button");
  goButton.type = "button";
  goButton.className = "of-btn";
  errorBar.append(errorIcon, errorLine, goButton);
  context.parent.append(vectorHost, sourceHost);

  const inner = mountInner({ ...context, parent: vectorHost });
  const modes = [...inner.modes, VECTOR_SOURCE_MODE];

  let mode = inner.defaultMode ?? inner.modes[0]!.id;
  let source: SvgSurface | null = null;
  let module: SvgSourceModule | null = null;
  let loading: Promise<void> | null = null;
  let destroyed = false;
  let readOnly = false;
  let theme: Theme | null = null;
  let focusWanted = false;
  /// Un rimando arrivato mentre l'editor SVG carica: lo si porta appena c'è,
  /// non al disegno nascosto (che risponderebbe «non raggiungibile»).
  let revealWanted: SurfaceLocation | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /// Il byte dove sta l'errore di adesso, per «Vai alla riga».
  let errorAt: number | null = null;
  /// Se il testo si è letto almeno una volta: allora il disegno ha un'ultima
  /// versione buona da tenere.
  let hadGood = false;

  const inSource = (): boolean => mode === SOURCE && source !== null;
  const active = (): EditorSurface => (inSource() ? source! : inner);

  const cancel = (): void => {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
  };

  /// Guarda il testo della sorgente e dice, sotto, se il disegno si legge.
  /// Con `deliver` falso ridice soltanto: fuori da Sorgente il testo della
  /// sorgente è quello di quando se n'è usciti, e rimandarlo al disegno
  /// cancellerebbe ciò che si è disegnato dopo.
  const judge = (deliver = true): void => {
    cancel();
    if (source === null || module === null) return;
    const text = source.buffer!.getDoc();
    const check = module.checkSvg(text);
    if (check.ok) {
      hadGood = true;
      // Il disegno riceve subito il testo buono (già a 150 ms dall'ultima
      // battuta, non a ogni battuta): così «resta all'ultima versione buona»
      // è vero, e l'esportazione e la banda vedono ciò che si è scritto.
      if (deliver && inner.buffer!.getDoc() !== text) inner.buffer!.syncDoc(text);
      errorAt = null;
      source.markError(null);
      errorBar.hidden = true;
      errorLine.textContent = "";
      return;
    }
    const problem = check.problem;
    // Come il simulatore (`svsGutter`): «Riga N: motivo», senza la colonna.
    // Il motivo resta quello del browser: tradurlo è un lavoro a parte.
    const said = (problem.kind === "parse" && problem.line !== null
      ? t("vector.source.error_line", { line: problem.line, reason: problem.reason })
      : module.problemText(problem)).replace(/[.\s]+$/, "");
    errorLine.textContent = hadGood ? t("vector.source.error_bar", { problem: said }) : `${said}.`;
    errorAt = problem.kind === "parse" && problem.line !== null ? byteOfLine(text, problem.line, problem.column ?? 1) : null;
    source.markError(problem.kind === "parse" ? problem.line : null);
    goButton.textContent = t("vector.source.go_line");
    goButton.hidden = errorAt === null;
    errorBar.hidden = false;
  };

  // La riga d'errore segue la lingua, come il resto del disegno.
  const stopLanguage = onLanguage(() => {
    if (source !== null) judge(inSource());
  });

  const schedule = (): void => {
    if (module === null) return;
    cancel();
    timer = setTimeout(() => {
      timer = null;
      judge();
    }, module.SVG_PREVIEW_MS);
  };

  /// Porta il cursore sull'errore, come «Vai alla riga».
  const toError = (): void => {
    if (errorAt === null || source === null) return;
    source.reveal?.({ span: { start: errorAt, end: errorAt } });
  };

  goButton.addEventListener("click", () => {
    toError();
    source?.focus?.();
  });

  /// Porta nella sorgente il testo del disegno, se è un altro.
  const syncSource = (): void => {
    if (source === null) return;
    const text = inner.buffer!.getDoc();
    if (source.buffer!.getDoc() !== text) source.buffer!.syncDoc(text);
    judge();
  };

  /// Riporta nel disegno ciò che si è scritto. Con un testo che non si legge
  /// il disegno resta all'ultima versione buona, con l'avviso (`surface.ts`).
  const leaveSource = (): void => {
    if (source !== null) {
      const text = source.buffer!.getDoc();
      if (inner.buffer!.getDoc() !== text) inner.buffer!.syncDoc(text);
    }
    cancel();
    sourceHost.hidden = true;
    vectorHost.hidden = false;
    hints.changed();
  };

  const unavailable = (error: unknown): void => {
    // Un caricamento fallito si riprova al prossimo ingresso in Sorgente.
    loading = null;
    if (destroyed) return;
    const notice = document.createElement("p");
    notice.className = "vector-notice";
    notice.setAttribute("role", "status");
    notice.textContent = t("vector.source.unavailable");
    sourceHost.replaceChildren(notice);
    notify(errorText(error), "guasto");
  };

  const ensureSource = (): void => {
    loading ??= load().then((loaded) => {
      if (destroyed) return;
      const mounted = loaded.mountSvgSurface({ ...context, parent: sourceHost }, {
        onChange: (change) => {
          options.onChange(change);
          schedule();
        },
        onSelectionChange: () => options.onSelectionChange(),
      });
      // Prima la modalità, poi il testo: in Sorgente l'editor SVG non disegna
      // l'anteprima, che qui è il disegno stesso.
      try {
        mounted.setMode("source");
        const text = inner.buffer!.getDoc();
        hadGood = loaded.checkSvg(text).ok;
        mounted.buffer!.setDoc(text);
        mounted.setReadOnly?.(readOnly);
        if (theme !== null) mounted.setTheme?.(theme);
      } catch (error) {
        mounted.destroy();
        throw error;
      }
      module = loaded;
      sourceHost.append(errorBar);
      source = mounted;
      judge();
      const wanted = revealWanted;
      revealWanted = null;
      if (wanted !== null && mode === SOURCE && mounted.reveal?.(wanted) !== true) notify(t("document.reveal_unavailable", { doc: docTitle(context.documentId) }), "info");
      else if (wanted === null && mode === SOURCE) toError();
      // Il fuoco solo se è ancora qui: nel frattempo si può essere andati
      // altrove (l'albero, la palette).
      const here = document.activeElement === null || document.activeElement === document.body || context.parent.contains(document.activeElement);
      if (mode === SOURCE && focusWanted && here) mounted.focus?.();
      focusWanted = false;
      options.onSelectionChange();
    }).catch(unavailable);
  };

  return {
    family: inner.family,
    profile: inner.profile,
    surfaceId: inner.surfaceId,
    modes,
    defaultMode: inner.defaultMode,
    exports: inner.exports,
    exportWindow: inner.exportWindow,
    setMode(next) {
      if (next !== SOURCE) {
        if (!inner.modes.some((known) => known.id === next)) throw new RangeError(`surface mode ${next} is not supported`);
        if (mode === SOURCE) leaveSource();
        mode = next;
        inner.setMode(next);
        return;
      }
      if (mode === SOURCE) return;
      mode = SOURCE;
      // Visualizzazione spegne l'editor, le schede, la banda e il foglio live.
      inner.setMode("read");
      vectorHost.hidden = true;
      sourceHost.hidden = false;
      // Con un testo rotto si entra per correggerlo: il cursore va sull'errore,
      // come fa «Mostra» nel simulatore (`svsShowError`).
      if (source !== null) {
        syncSource();
        toError();
      } else ensureSource();
      options.onSelectionChange();
    },
    buffer: {
      setDoc(text) {
        inner.buffer!.setDoc(text);
        if (source !== null) {
          source.buffer!.setDoc(text);
          hadGood = module!.checkSvg(text).ok;
          judge();
        }
      },
      syncDoc(update) {
        active().buffer!.syncDoc(update);
        if (inSource()) schedule();
      },
      getDoc: () => active().buffer!.getDoc(),
    },
    focus() {
      if (mode !== SOURCE) return inner.focus?.();
      if (source !== null) source.focus?.();
      else focusWanted = true;
    },
    find: () => (inSource() ? source!.find?.() ?? false : false),
    reveal(location) {
      if (mode === SOURCE && source === null) {
        revealWanted = location;
        return true;
      }
      return active().reveal?.(location) ?? false;
    },
    panels: inner.panels,
    status: inner.status,
    standing: inner.standing,
    get workspace() {
      return inner.workspace;
    },
    selections: () => (mode === SOURCE ? source?.selections?.() : inner.selections?.()),
    selectedText: () => (mode === SOURCE ? null : inner.selectedText?.() ?? null),
    setReadOnly(next) {
      readOnly = next;
      inner.setReadOnly?.(next);
      source?.setReadOnly?.(next);
    },
    setTheme(next) {
      theme = next;
      inner.setTheme?.(next);
      source?.setTheme?.(next);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      hints.close();
      cancel();
      stopLanguage();
      source?.destroy();
      source = null;
      inner.destroy();
      vectorHost.remove();
      sourceHost.remove();
    },
  };
}
