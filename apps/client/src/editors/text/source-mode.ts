// Il Sorgente come modalità di una superficie che non è di testo: accanto alla
// vista della superficie (la Tabella della Base) un editor di testo sullo
// stesso documento, come nel simulatore (`setStaticMode`, `bfSrc`). Una sola
// delle due si vede; il testo scritto nel Sorgente va alla sessione del
// documento come le battute di una nota, e la vista lo riceve quando torna
// davanti. Il modello è il profilo SVG (`editors/text/profiles/svg.ts`).

import { Compartment, type Extension } from "@codemirror/state";
import { ViewPlugin } from "@codemirror/view";
import { LanguageDescription, type LanguageSupport } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { currentTheme } from "../../theme/theme";
import { createTextEngine } from "./engine";
import type { EditorSurface, SurfaceMode, SurfaceMountContext } from "../core/registry";
import type { EditorChange } from "../core/text-operation";

export interface TextSourceOptions {
  /// La modalità del Sorgente, che si aggiunge a quelle della superficie.
  readonly mode: SurfaceMode;
  /// Il nome del linguaggio in `@codemirror/language-data` («YAML»): i colori
  /// arrivano col pezzo pigro, e intanto il testo resta semplice.
  readonly language?: string;
  onChange(change: EditorChange): void;
  onSelectionChange(): void;
}

const loaded = new Map<string, Promise<LanguageSupport | null>>();

function loadLanguage(name: string): Promise<LanguageSupport | null> {
  let loading = loaded.get(name);
  if (!loading) {
    loading = (LanguageDescription.matchLanguageName(languages, name, true)?.load() ?? Promise.resolve(null)).catch(() => null);
    loaded.set(name, loading);
  }
  return loading;
}

/// L'evidenziazione come estensione che si completa da sola quando il pezzo
/// del linguaggio arriva, come `svgLanguage`.
function languageExtension(name: string): Extension {
  const slot = new Compartment();
  return [
    slot.of([]),
    ViewPlugin.define((view) => {
      let alive = true;
      void loadLanguage(name).then((support) => {
        if (alive && support) view.dispatch({ effects: slot.reconfigure(support) });
      });
      return { destroy: () => { alive = false; } };
    }),
  ];
}

/// Monta la superficie con `mount` e le aggiunge la modalità Sorgente. La
/// struttura (`structure/sheets.css`, `data-text-source`) mostra l'una o
/// l'altra: gli elementi che `mount` ha messo nel riquadro hanno
/// `data-source-twin`, e nient'altro del riquadro si nasconde.
export function withTextSource(
  context: SurfaceMountContext,
  mount: (context: SurfaceMountContext) => EditorSurface,
  options: TextSourceOptions,
): EditorSurface {
  // Una scheda (compatta) o una superficie ospitata non ha un riquadro suo:
  // «Sorgente» cambierebbe la modalità di chi la ospita, come per il disegno
  // (`spatial/lazy.ts`).
  if (context.compact === true || context.hosted === true) return mount(context);
  const { parent } = context;
  const before = new Set(parent.children);
  const inner = mount(context);
  const twins = [...parent.children].filter((child) => !before.has(child)) as HTMLElement[];
  for (const twin of twins) twin.dataset.sourceTwin = "";
  const sourceId = options.mode.id;
  let showing = false;
  // Il Sorgente ha scritto qualcosa che la vista non ha ancora ricevuto.
  let behind = false;
  const unmark = (): void => {
    for (const twin of twins) delete twin.dataset.sourceTwin;
    delete parent.dataset.textSource;
  };
  let engine: ReturnType<typeof createTextEngine>;
  try {
    engine = createTextEngine(parent, {
      onChange: (change) => {
        behind = true;
        options.onChange(change);
      },
      onSelectionChange: () => options.onSelectionChange(),
      theme: currentTheme(),
      ...(options.language ? { extensions: () => languageExtension(options.language!) } : {}),
    });
  } catch (error) {
    // Senza il Sorgente non resta montata a metà nemmeno la vista.
    try {
      inner.destroy();
    } finally {
      unmark();
    }
    throw error;
  }
  parent.dataset.textSource = "off";
  // Chi ascolta la selezione di celle della vista: col Sorgente davanti le
  // celle non si vedono, e la banda di stato non ne mostra la somma.
  const shown = new Set<() => void>();
  const cellSelection = inner.cellSelection
    ? {
        read: () => (showing ? null : inner.cellSelection!.read()),
        subscribe: (listener: () => void) => {
          shown.add(listener);
          const stop = inner.cellSelection!.subscribe(listener);
          return () => {
            shown.delete(listener);
            stop();
          };
        },
      }
    : undefined;
  const modes = [...inner.modes, options.mode];
  const catchUp = (): void => {
    if (!behind) return;
    behind = false;
    inner.buffer?.syncDoc(engine.getDoc());
  };
  return {
    ...inner,
    modes,
    // Il Sorgente di un file vale per quel file: la Base accanto si apre
    // ancora in Tabella, come `MODE[id]` del simulatore.
    modePerDocument: true,
    ...(cellSelection ? { cellSelection } : {}),
    setMode(mode) {
      if (!modes.some((candidate) => candidate.id === mode)) throw new RangeError(`surface mode ${mode} is not supported`);
      const was = showing;
      showing = mode === sourceId;
      parent.dataset.textSource = showing ? "on" : "off";
      if (was !== showing) for (const listener of [...shown]) listener();
      if (showing) return;
      catchUp();
      inner.setMode(mode);
    },
    buffer: {
      setDoc: (text) => {
        behind = false;
        engine.setDoc(text);
        inner.buffer?.setDoc(text);
      },
      // Un testo arrivato da fuori (il disco, un altro riquadro, una scrittura
      // della Base stessa) va a tutte e due, fuori dalla history locale del
      // Sorgente, anche col Sorgente davanti: un gesto della Base aspetta il
      // file riscritto per finire («Aggiungi vista», `WRITE_SETTLE_MS`). È il
      // testo intero della sessione, battute del Sorgente comprese: la vista
      // rimasta indietro lo prende tutto, non solo la modifica.
      syncDoc: (update) => {
        engine.syncDoc(update);
        if (!behind) {
          inner.buffer?.syncDoc(update);
          return;
        }
        behind = false;
        inner.buffer?.syncDoc(engine.getDoc());
      },
      getDoc: () => engine.getDoc(),
    },
    focus: () => (showing ? engine.focus() : inner.focus?.()),
    find: () => (showing ? engine.openFind() : inner.find?.() ?? false),
    // Nel Sorgente la storia è quella del suo editor; nella vista quella della
    // vista, e `null` se non ne ha una: il tasto passa, come senza Sorgente.
    history: (step) => {
      if (showing) return step === "undo" ? engine.undo() : engine.redo();
      return inner.history ? inner.history(step) : null;
    },
    // Dalla Tabella un rimando a un punto del testo non arriva: la tabella
    // non ha righe di testo, e passare al Sorgente da qui scavalcherebbe la
    // modalità del riquadro (il menu, la memoria). Lo si apre dal menu.
    reveal: (location) => {
      if (!showing) return inner.reveal?.(location) ?? false;
      engine.revealByteOffset(location.span.start);
      return true;
    },
    selections: () => (showing ? engine.selections() : inner.selections?.()),
    contextMenu: (at) => (showing ? null : inner.contextMenu?.(at) ?? null),
    setReadOnly: (readOnly) => {
      engine.setReadOnly(readOnly);
      inner.setReadOnly?.(readOnly);
    },
    setTheme: (theme) => {
      engine.setTheme(theme);
      inner.setTheme?.(theme);
    },
    destroy: () => {
      // Prima la superficie, che consegna le sue scritture in sospeso; il
      // riquadro torna pulito anche se una delle due si rompe.
      try {
        inner.destroy();
      } finally {
        try {
          engine.destroy();
        } finally {
          unmark();
        }
      }
    },
  };
}
