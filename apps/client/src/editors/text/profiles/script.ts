// Il profilo Script della famiglia di testo: un file `.js` del vault, che
// nessun formato serve, con due modalità come nel simulatore (`sheet.js`,
// `MODES.js`): Script, la pagina che dice che cosa è con il codice colorato, e
// Sorgente, il testo del file.
//
// La pagina non esegue niente: il codice si colora col parser di
// `language-data` (`paintCode`), mai con `eval` o `Function`. «Esegui», il
// ruolo dello script e «Lo usano» del simulatore chiedono un motore di script
// con i suoi permessi, che Fub non ha: qui restano fuori.
//
// Si apre in Script: con una lettura come modalità d'apertura la scelta si
// ricorda per documento (`opensInReading`), e mettere un `.js` in Sorgente non
// porta in Sorgente la nota che si apre dopo nello stesso riquadro.
import { Compartment, type Extension } from "@codemirror/state";
import { ViewPlugin } from "@codemirror/view";
import { LanguageDescription, type LanguageSupport } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { onLanguage, t } from "../../../i18n/strings";
import { currentTheme } from "../../../theme/theme";
import { icon } from "../../../ui/icons";
import { openLifetime } from "../../../ui/lifetime";
import type { EditorSurface, SurfaceMode, SurfaceMountContext } from "../../core/registry";
import type { EditorChange } from "../../core/text-operation";
import { createTextEngine } from "../engine";
import { paintCode } from "./markdown/highlight-code";

export const SCRIPT_PROFILE = "script";

/// Le estensioni che si aprono come script.
const SCRIPT_EXTENSIONS = /\.(?:js|mjs|cjs)$/i;

export function isScriptDocument(documentId: string): boolean {
  return SCRIPT_EXTENSIONS.test(documentId);
}

/// Nell'ordine del simulatore: Script, poi Sorgente, senza «Ctrl E»
/// (`MODES.js`): al Sorgente si va dal selettore.
export const SCRIPT_MODES: readonly SurfaceMode[] = [
  { id: "reading", label: () => t("script.mode.script"), description: () => t("script.mode.script.desc"), icon: "code", presentation: "rendered", contextMode: "reading", looks: ["tema"] },
  { id: "source", label: () => t("mode.source"), description: () => t("script.mode.source.desc"), icon: "pencil", presentation: "surface", contextMode: "source", looks: ["tema"], toggle: false },
];

export type ScriptMode = "reading" | "source";

function isScriptMode(mode: string): mode is ScriptMode {
  return SCRIPT_MODES.some((candidate) => candidate.id === mode);
}

// --- il linguaggio -----------------------------------------------------------

let jsSupport: LanguageSupport | null = null;
let jsLoading: Promise<LanguageSupport | null> | null = null;

/// Il pezzo JavaScript di `language-data`, lo stesso dei blocchi di codice
/// delle note: caricato una volta, alla prima richiesta.
function loadJavaScript(): Promise<LanguageSupport | null> {
  jsLoading ??= (LanguageDescription.matchFilename(languages, "script.js")?.load() ?? Promise.resolve(null))
    .then((support) => (jsSupport = support), () => null);
  return jsLoading;
}

/// L'evidenziazione del Sorgente, che si completa da sola quando il pezzo pigro
/// arriva: vale nel riquadro come nella finestra staccata.
export function scriptLanguage(): Extension {
  if (jsSupport) return jsSupport;
  const slot = new Compartment();
  return [
    slot.of([]),
    ViewPlugin.define((view) => {
      let alive = true;
      void loadJavaScript().then((support) => {
        if (alive && support) view.dispatch({ effects: slot.reconfigure(support) });
      });
      return { destroy: () => { alive = false; } };
    }),
  ];
}

// --- la pagina -----------------------------------------------------------------

function fileName(id: string): string {
  return id.split("/").pop() || id;
}

/// Il nome dello script senza l'estensione, come il titolo del simulatore.
export function scriptTitle(id: string): string {
  return fileName(id).replace(SCRIPT_EXTENSIONS, "");
}

/// Oltre questa misura la pagina mostra il codice senza colori: colorarlo è
/// un'analisi intera sul filo principale, e un file minificato o di terzi
/// fermerebbe l'interfaccia mentre si apre.
const PAINT_LIMIT = 200_000;

/// Quanto aspetta la pagina, a ogni cambio che arriva da un altro riquadro,
/// prima di ridisegnarsi: come l'anteprima del disegno (`SVG_PREVIEW_MS`), così
/// non si rianalizza tutto il file a ogni tasto battuto nel Sorgente accanto.
const REDRAW_MS = 150;

/// La riga (da 0) che contiene il byte `offset` del testo in UTF-8.
export function lineAtByte(text: string, offset: number): number {
  const bytes = new TextEncoder().encode(text);
  const end = Math.min(Math.max(0, offset), bytes.length);
  let line = 0;
  for (let index = 0; index < end; index += 1) if (bytes[index] === 0x0a) line += 1;
  return line;
}

/// Quante righe ha il testo, contate come il simulatore (`split("\n")`).
export function scriptLines(text: string): number {
  return text.split("\n").length;
}

export interface ScriptSurfaceOptions {
  onChange(change: EditorChange): void;
  onSelectionChange(): void;
  /// Chiede all'ospite di passare il riquadro a un'altra modalità: Ctrl+F
  /// dalla pagina porta al Sorgente, che ha la barra di ricerca.
  requestMode?(mode: ScriptMode): void;
}

export function mountScriptSurface(context: SurfaceMountContext, options: ScriptSurfaceOptions): EditorSurface {
  const { parent } = context;
  const life = openLifetime();
  let mode: ScriptMode = "reading";
  /// Il testo cambiato dopo l'ultima pagina disegnata.
  let stale = true;
  let paintRun = 0;
  let redraw: ReturnType<typeof setTimeout> | null = null;
  /// Ctrl+F dalla pagina ha chiesto il Sorgente: la barra si apre appena c'è.
  let findAsked = false;

  const engine = createTextEngine(parent, {
    onChange: (change) => {
      options.onChange(change);
      stale = true;
    },
    onSelectionChange: () => options.onSelectionChange(),
    theme: currentTheme(),
    extensions: () => scriptLanguage(),
  });

  const page = document.createElement("div");
  page.className = "pane-preview script-page";
  page.tabIndex = -1;
  page.setAttribute("role", "document");
  const head = document.createElement("div");
  head.className = "cm-fub-page";
  // L'icona della pagina, come `picon` del simulatore (📜 per gli script).
  const pageIcon = document.createElement("span");
  pageIcon.className = "cm-fub-page-icon";
  pageIcon.setAttribute("aria-hidden", "true");
  pageIcon.textContent = "📜";
  const title = document.createElement("h1");
  title.className = "cm-fub-page-title";
  const facts = document.createElement("div");
  facts.className = "note-facts";
  const kind = document.createElement("span");
  kind.className = "note-fact";
  facts.append(kind);
  head.append(pageIcon, title, facts);
  const file = document.createElement("figure");
  file.className = "script-file";
  const fileHead = document.createElement("figcaption");
  fileHead.className = "script-file-head";
  const path = document.createElement("span");
  path.className = "script-file-path";
  const meta = document.createElement("span");
  meta.className = "script-meta";
  fileHead.append(path, meta);
  const pre = document.createElement("pre");
  pre.className = "script-code";
  pre.tabIndex = 0;
  pre.setAttribute("role", "region");
  const code = document.createElement("code");
  pre.append(code);
  file.append(fileHead, pre);
  page.append(head, file);
  parent.append(page);
  parent.dataset.scriptMode = mode;

  function label(): void {
    const name = fileName(context.documentId);
    page.setAttribute("aria-label", t("script.page.label", { name }));
    title.textContent = scriptTitle(context.documentId);
    kind.innerHTML = icon("owl");
    kind.append(t("script.page.kind"));
    path.textContent = context.documentId;
    pre.setAttribute("aria-label", t("script.page.code", { name }));
  }

  function draw(): void {
    if (life.closed || mode !== "reading" || !stale) return;
    stale = false;
    const text = engine.getDoc();
    const lines = scriptLines(text);
    meta.textContent = lines === 1 ? t("script.page.lines_one") : t("script.page.lines_many", { n: String(lines) });
    code.textContent = text;
    const run = ++paintRun;
    if (text.length > PAINT_LIMIT) return;
    void loadJavaScript().then((support) => {
      // Il testo è cambiato o la superficie se n'è andata: la pagina nuova
      // si colora da sé.
      if (!support || run !== paintRun || life.closed) return;
      paintCode(code, support.language.parser);
    });
  }

  function setMode(next: ScriptMode): void {
    mode = next;
    parent.dataset.scriptMode = next;
    // Nascosta davvero, non solo dal CSS: la barra di scorrimento del
    // riquadro segue la prima `.pane-preview` visibile (`pane-bar.ts`).
    page.hidden = next !== "reading";
    draw();
    if (next !== "source") findAsked = false;
    else if (findAsked) {
      findAsked = false;
      // Dopo il fuoco che l'ospite dà alla superficie appena cambiata
      // (`setMode` del controller), che toglierebbe il cursore dal campo.
      queueMicrotask(() => {
        if (!life.closed && mode === "source") engine.openFind();
      });
    }
  }

  function later(): void {
    stale = true;
    if (redraw !== null) clearTimeout(redraw);
    redraw = setTimeout(() => {
      redraw = null;
      draw();
    }, REDRAW_MS);
  }

  /// Porta alla riga del byte `offset` nella pagina: il codice è un solo
  /// blocco, e le sue righe sono alte uguali.
  function revealLine(offset: number): void {
    draw();
    const line = lineAtByte(engine.getDoc(), offset);
    const height = parseFloat(getComputedStyle(pre).lineHeight) || 20;
    const top = code.getBoundingClientRect().top - page.getBoundingClientRect().top + page.scrollTop;
    page.scrollTop = Math.max(0, top + line * height - page.clientHeight / 3);
  }

  label();
  life.add(onLanguage(() => {
    label();
    stale = true;
    draw();
  }));

  return {
    family: "text",
    profile: SCRIPT_PROFILE,
    surfaceId: context.paneId,
    modes: SCRIPT_MODES,
    defaultMode: "reading",
    // Si tiene da parte come una nota: tornare allo script non lo rimonta.
    parking: { weight: 1 },
    setMode(next) {
      if (!isScriptMode(next)) throw new RangeError(`surface mode ${next} is not supported`);
      setMode(next);
    },
    buffer: {
      setDoc: (text) => {
        engine.setDoc(text);
        stale = true;
        draw();
      },
      syncDoc: (update) => {
        engine.syncDoc(update);
        later();
      },
      getDoc: () => engine.getDoc(),
    },
    focus: () => {
      if (mode === "reading") page.focus({ preventScroll: true });
      else engine.focus();
    },
    // La pagina non ha una barra sua, e la ricerca nella nota non serve:
    // cerca nell'indice, che di un file senza formato non ha il testo. Il
    // Sorgente è lo stesso testo, con la barra intera di CodeMirror.
    find: () => {
      if (mode === "source") return engine.openFind();
      if (!options.requestMode) return false;
      findAsked = true;
      options.requestMode("source");
      return true;
    },
    reveal: ({ span }) => {
      if (mode === "source") engine.revealByteOffset(span.start);
      else revealLine(span.start);
      return true;
    },
    // La pagina Script non cambia niente: la storia è del Sorgente.
    history: (step) => (mode !== "source" ? null : step === "undo" ? engine.undo() : engine.redo()),
    selections: () => engine.selections(),
    setReadOnly: (readOnly) => engine.setReadOnly(readOnly),
    setTheme: (theme) => engine.setTheme(theme),
    destroy: () => {
      life.close();
      paintRun += 1;
      if (redraw !== null) clearTimeout(redraw);
      page.remove();
      engine.destroy();
      delete parent.dataset.scriptMode;
    },
  };
}
