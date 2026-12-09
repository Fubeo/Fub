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

/// Nell'ordine del simulatore: Script, poi Sorgente.
export const SCRIPT_MODES: readonly SurfaceMode[] = [
  { id: "reading", label: () => t("script.mode.script"), description: () => t("script.mode.script.desc"), icon: "code", presentation: "rendered", contextMode: "reading", looks: ["tema"] },
  { id: "source", label: () => t("mode.source"), description: () => t("script.mode.source.desc"), icon: "pencil", presentation: "surface", contextMode: "source", looks: ["tema"] },
];

type ScriptMode = "reading" | "source";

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

/// Quante righe ha il testo, contate come il simulatore (`split("\n")`).
export function scriptLines(text: string): number {
  return text.split("\n").length;
}

export interface ScriptSurfaceOptions {
  onChange(change: EditorChange): void;
  onSelectionChange(): void;
}

export function mountScriptSurface(context: SurfaceMountContext, options: ScriptSurfaceOptions): EditorSurface {
  const { parent } = context;
  const life = openLifetime();
  let mode: ScriptMode = "reading";
  /// Il testo cambiato dopo l'ultima pagina disegnata.
  let stale = true;
  let paintRun = 0;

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
  const title = document.createElement("h1");
  title.className = "cm-fub-page-title";
  const facts = document.createElement("div");
  facts.className = "note-facts";
  const kind = document.createElement("span");
  kind.className = "note-fact";
  facts.append(kind);
  head.append(title, facts);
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
  }

  function draw(): void {
    if (life.closed || mode !== "reading" || !stale) return;
    stale = false;
    const text = engine.getDoc();
    const lines = scriptLines(text);
    meta.textContent = lines === 1 ? t("script.page.lines_one") : t("script.page.lines_many", { n: String(lines) });
    code.textContent = text;
    const run = ++paintRun;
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
    draw();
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
        stale = true;
        draw();
      },
      getDoc: () => engine.getDoc(),
    },
    focus: () => {
      if (mode === "reading") page.focus({ preventScroll: true });
      else engine.focus();
    },
    find: () => mode === "source" && engine.openFind(),
    reveal: ({ span }) => {
      if (mode !== "source") return false;
      engine.revealByteOffset(span.start);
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
      page.remove();
      engine.destroy();
      delete parent.dataset.scriptMode;
    },
  };
}
