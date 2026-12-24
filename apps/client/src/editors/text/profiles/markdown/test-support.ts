import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorState, Prec, StateEffect } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { vi } from "vitest";
import { liveReveal } from "../../live-reveal";

// Il parser di CodeMirror lavora a tempo: 20 ms quando nasce uno stato e a
// ogni transazione, e solo fino a 3000 caratteri quando lo stato nasce. Il
// resto lo fa in sottofondo, e lo consegna a `syntaxTree(state)` con la
// transazione successiva. `ensureSyntaxTree` finisce l'analisi nel contesto
// condiviso ma non cambia l'albero che lo stato già espone: chi confronta
// decorazioni o nodi su quello stesso stato vede l'albero a metà, che sotto
// carico si ferma prima (issue #529).

/// Finisce l'analisi e la consegna a `syntaxTree` con una transazione vuota,
/// come fa l'editor vero quando il parser in sottofondo avanza. Fallisce se
/// l'albero, anche dopo 60 s di lavoro, non arriva in fondo al documento, o
/// se la transazione vuota cambia testo o selezione (un filtro o un
/// estensore che reagisce anche a lei): il test partirebbe da un altro stato.
/// Conta la lunghezza e non `syntaxTreeAvailable`: un blocco di codice in una
/// lingua caricata in modo asincrono resta da analizzare anche ad albero
/// completo.
export function parsed(state: EditorState): EditorState {
  ensureSyntaxTree(state, state.doc.length, 60_000);
  const next = state.update({}).state;
  sameStart(state, next);
  return next;
}

/// Lo stesso per una vista, o per la vista montata in `parent`: la
/// transazione vuota passa dalla vista, così anche le decorazioni si rifanno
/// sull'albero intero.
export function parsedView(target: EditorView | HTMLElement): EditorView {
  const view = target instanceof EditorView ? target : EditorView.findFromDOM(target);
  if (!view) throw new Error("l'editor non è montato");
  const before = view.state;
  ensureSyntaxTree(before, before.doc.length, 60_000);
  view.dispatch({});
  sameStart(before, view.state);
  return view;
}

function sameStart(before: EditorState, after: EditorState): void {
  if (syntaxTree(after).length < after.doc.length) throw new Error("l'albero sintattico non copre tutto il documento");
  if (!after.doc.eq(before.doc)) throw new Error("la transazione vuota ha cambiato il testo");
  if (!after.selection.eq(before.selection)) throw new Error("la transazione vuota ha cambiato la selezione");
}

/// Esegue `create` con il parser a corto di tempo, come su un PC molto
/// carico: ogni lettura dell'orologio salta avanti di `step` ms, così ogni
/// lavoro a tempo del parser si ferma dopo un solo passo. Serve a provare
/// che un test non dipende da quanto il parser riesce a fare da solo.
export function withStarvedParser<T>(create: () => T, step = 1000): T {
  let now = Date.now();
  const clock = vi.spyOn(Date, "now").mockImplementation(() => (now += step));
  try {
    return create();
  } finally {
    clock.mockRestore();
  }
}

/// Esegue `create` con il parser che, in ogni suo lavoro a tempo da 20 ms (la
/// nascita di uno stato, una transazione), fa esattamente `steps` passi e poi
/// si ferma, qualunque sia il carico vero: ogni lettura dell'orologio salta
/// avanti di 20 ms / `steps`. Con `steps` diversi un test ferma l'albero in
/// punti diversi, gli stessi a ogni corsa. Un lavoro con un tempo lungo
/// (`ensureSyntaxTree` da 60 s) va lanciato fuori: qui farebbe 3000 × `steps`
/// passi e basta.
export function withParserSteps<T>(steps: number, create: () => T): T {
  if (!Number.isInteger(steps) || steps < 1) throw new Error(`passi del parser non validi: ${steps}`);
  // Un soffio sopra 20 / steps, e un orologio che parte da zero: con i
  // millisecondi veri (1,7 × 10¹²) l'arrotondamento mangerebbe il soffio e
  // regalerebbe o toglierebbe un passo.
  const jump = 20 / steps + 1e-6;
  let now = 0;
  const clock = vi.spyOn(Date, "now").mockImplementation(() => (now += jump));
  try {
    return create();
  } finally {
    clock.mockRestore();
  }
}

/// Esegue `run` con l'orologio fermo: ogni lavoro a tempo del parser arriva
/// in fondo a quello che gli è chiesto, anche su un PC carico.
export function withStoppedClock<T>(run: () => T): T {
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now());
  try {
    return run();
  } finally {
    clock.mockRestore();
  }
}

/// Esegue `run` con ogni stato nuovo nato col parser a corto di tempo: vale
/// per gli stati che il codice crea da sé (una nota letta dal disco), che un
/// test non può avvolgere uno per uno. Solo la nascita è affamata: chi poi
/// finisce l'albero con `ensureSyntaxTree` ha l'orologio vero.
export function withStarvedBirths<T>(run: () => T): T {
  const create = EditorState.create.bind(EditorState);
  const spy = vi.spyOn(EditorState, "create").mockImplementation((config) => withStarvedParser(() => create(config)));
  try {
    return run();
  } finally {
    spy.mockRestore();
  }
}

/// La vista coi segni sempre nascosti (`editor.live-reveal` a `mai`).
export function hideSigns(view: EditorView): void {
  view.dispatch({ effects: StateEffect.appendConfig.of(Prec.highest(liveReveal.of("mai"))) });
}
