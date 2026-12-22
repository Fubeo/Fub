// Il motore della griglia: gli aiuti di chi scrive una formula (Piano 7 T39).
// Le funzioni e i fogli del completamento, e la prova prima di confermare: ciò
// che si preme mentre la prova viaggia sta nella coda dei salti
// (`engine-leap.ts`). Metodi della classe `GridEngine`, montati sul suo
// prototipo da `engine.ts` (`editors/core/mix-methods.ts`).
import { isErrorKind } from "../../host/errors";
import type { FormulaCompletionSources, FormulaProfile } from "../text/profiles/formula";
import { SET_VALUES, type EditingState } from "./engine-parts";
import { functionLabel, functionTexts } from "./funzioni";
import { createFormulaAidSession, shakeField, type FormulaAidSession, type FormulaFunctionSpec } from "./formula-aiuti";
import { cellA1 } from "./merges";
import type { HeldGesture } from "./engine-leap";
import type { GridEngine } from "./engine";

const FUNCTIONS = "formulas.functions";
const EVALUATE = "formulas.evaluate";

/// Una formula che il motore sta provando.
export interface FormulaChecking {
  readonly owner: EditingState["owner"];
  readonly draft: string;
  /// La cella si è chiusa prima della risposta: vero se confermata lo stesso
  /// (`_finishEditing`).
  entered: boolean;
  /// Quando la prova ha risposto e la cella si è confermata: falso se la
  /// formula non è entrata (non si legge, il suo testo è cambiato, la cella
  /// non si scrive più, si è rinunciato). Ciò che si è premuto dopo partiva da
  /// lì, e non si fa.
  done: Promise<boolean>;
}

const printable = (event: KeyboardEvent): boolean => [...event.key].length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;

export const formulaMethods = {
  _createFormulaAid(this: GridEngine): FormulaAidSession {
    return createFormulaAidSession({
      loadFunctions: async () => {
        const { result } = await this._ask(FUNCTIONS, "{}");
        if (result === null) throw new Error("formulas.functions");
        const [{ functionInfos }, { readResult }] = await Promise.all([import("./dialogs/function"), import("./dialogs/result")]);
        return functionInfos(readResult(result)) as readonly FormulaFunctionSpec[];
      },
      evaluateFormula: async (formula, cell) => {
        const { result, error } = await this._ask(EVALUATE, JSON.stringify({ formula, cell }));
        if (result !== null) return { ok: true };
        // Solo il rifiuto della formula la ferma, non una lettura andata male.
        if (isErrorKind(error, "bad_args")) return { ok: false };
        throw error ?? new Error(EVALUATE);
      },
    });
  },

  _formulaSources(this: GridEngine): FormulaCompletionSources {
    return {
      functions: async () => {
        if (!this._serves(FUNCTIONS) || this._functionsFailed) return [];
        try {
          const [functions, texts] = await Promise.all([this._formulaAid.getFunctions(), functionTexts()]);
          // Chi scrive in italiano trova `SOMMA`, e anche `SUM`: il nome della
          // sua lingua e quello del file valgono lo stesso.
          return functions.flatMap((spec) =>
            [...new Set([functionLabel(spec.name), spec.name])].map((label) => ({
              label,
              signature: texts.signature(spec, label),
              detail: texts.description(spec),
            })));
        } catch {
          // Si riprova alla prossima cella aperta, non a ogni tasto.
          this._functionsFailed = true;
          return [];
        }
      },
      sheets: () => this.sheetNames(),
    };
  },

  /// Se `editing` è una formula nuova da provare. Dove le formule non si
  /// scrivono non c'è niente da provare: lo dice la scrittura.
  _needsTrial(this: GridEngine, { draft, original }: EditingState): boolean {
    return draft.startsWith("=") && draft.length > 1 && draft !== original
      && this._bytes !== null && this._serves(EVALUATE) && this._serves(SET_VALUES);
  },

  /// Per i gesti che chiudono la cella aperta e poi fanno altro (un comando,
  /// un clic, un altro foglio): vero se la formula aperta si prova prima, e
  /// allora `run`, il gesto intero, si fa quando è entrata. Una che l'host non
  /// accetta resta aperta col suo testo, e il gesto si lascia: confermata
  /// senza provarla se ne andrebbe con la risposta dell'host. Senza una
  /// formula da provare è falso, e la cella la chiude chi chiama.
  _triedFirst(this: GridEngine, run: () => void, rest: Omit<HeldGesture, "run"> = {}): boolean {
    const editing = this._editing;
    if (!editing || !this._needsTrial(editing)) return false;
    const leap = this._leaping;
    if (leap && !leap.inside) return this._afterLeap(run, rest);
    this._confirmChecked(editing, () => this._finishEditing(true, "input", false));
    // Rifatto dalla coda, il gesto torna in testa: gli altri vengono dopo.
    if (leap) leap.next.unshift({ run, ...rest });
    else this._afterLeap(run, rest);
    return true;
  },

  /// Conferma la cella aperta con `done`: una formula si prova prima, e una
  /// che non si legge resta aperta e dice perché. Tutto il resto si conferma
  /// subito.
  _confirmChecked(this: GridEngine, editing: EditingState, done: (editing: EditingState) => void): void {
    const { draft, owner } = editing;
    if (!this._needsTrial(editing)) {
      done(editing);
      return;
    }
    const checking: FormulaChecking = { owner, draft, entered: false, done: Promise.resolve(true) };
    this._checking = checking;
    checking.done = this._formulaAid.validateOnCommit(draft, cellA1(editing.position), this._decimal).then(async (check) => {
      // La cartella si riapre (dopo un salvataggio): la formula resta nella
      // sua cella finché non c'è dove scriverla.
      while (this._bytesOpening && this._checking === checking) await this._providerCommitTail;
      if (this._checking !== checking) return checking.entered;
      this._checking = null;
      const now = this._editing;
      // Il testo è cambiato: la risposta non parla più di ciò che c'è.
      if (this._destroyed || now?.owner !== owner || now.draft !== draft) return false;
      if (!check.allowCommit) {
        this._formulaProfiles[owner]?.showError(check.error);
        shakeField(owner === "cell" ? this._cellEditorHost : this._formulaHost);
        return false;
      }
      const refusal = this._writeRefusal(now.position);
      if (refusal) {
        this._refuse(refusal);
        return false;
      }
      now.draft = check.formula;
      this._inLeap(() => done(now));
      return true;
    }).catch((error: unknown) => {
      console.error(error);
      return true;
    });
    this._awaitFormula();
  },

  /// Rifà un tasto tenuto dalla coda, come battuto adesso.
  _replayKey(this: GridEngine, event: KeyboardEvent): void {
    if (this._destroyed) return;
    if (printable(event)) {
      if (this._editing) this._typeText(event.key);
      else this._beginEditing("cell", this._active(), event.key);
      return;
    }
    const field = this._editing && (this._editing.owner === "cell" ? this._cellEditorField : this._formulaHost);
    const target = field ? field.querySelector<HTMLElement>(".cm-content") : this._viewport;
    target?.dispatchEvent(new KeyboardEvent("keydown", {
      key: event.key,
      code: event.code,
      shiftKey: event.shiftKey,
      ctrlKey: event.ctrlKey,
      altKey: event.altKey,
      metaKey: event.metaKey,
      bubbles: true,
      cancelable: true,
    }));
  },

  /// ✗: lascia la cella com'era. Una formula confermata che si prova è già
  /// data per scritta: ✗ aspetta il suo turno e toglie ciò che si è aperto
  /// dopo di lei, come Esc (`_leapKey`).
  _cancelInPlace(this: GridEngine): void {
    if (!this._afterFormula(() => this._cancelInPlace())) this._finishEditing(false, "input");
  },

  /// Il fuoco entra nella barra della formula: chi ci entra scrive nella cella
  /// che lei mostra adesso. Mentre una formula si prova la cella sarà quella
  /// dopo: il fuoco torna al foglio, e la barra si apre al suo turno.
  _enterFormulaBar(this: GridEngine): void {
    // In sola lettura la barra si legge e si copia: entrarci non è un
    // tentativo di cambiare, e non dice niente (`beforeinput` sì).
    if (this._readOnly) return;
    if (this._afterFormula(() => this._openFormulaBar())) {
      this._viewport.focus({ preventScroll: true });
      return;
    }
    this._dropLeap();
    this._openFormulaBar();
  },

  _openFormulaBar(this: GridEngine): void {
    // Il fuoco che ci torna (`_leaveLeap`) ritrova la bozza.
    if (this._editing?.owner === "formula") return;
    // Dalla cella aperta alla barra la bozza passa con lei.
    const draft = this._editing?.draft;
    if (draft !== undefined) this._finishEditing(false, "input", false);
    this._beginEditing("formula", this._active(), draft, "edit");
  },

  /// ✓: conferma senza spostarsi.
  _confirmInPlace(this: GridEngine): void {
    if (this._afterLeap(() => this._confirmInPlace(), { moves: true })) return;
    const editing = this._editing;
    if (editing && !this._checking) this._confirmChecked(editing, () => this._finishEditing(true, "input"));
  },

  /// «Inserisci funzione»: l'elenco di chi ospita la griglia, che scrive nella
  /// cella aperta; senza, la finestra.
  _insertFunction(this: GridEngine, anchor: HTMLElement): void {
    if (this._readOnly || this._options.onInsertFunction?.(anchor)) return;
    this.openDialog("insertFunction");
  },

  /// I tasti della griglia intera, prima di chi li riceve.
  _captureKey(this: GridEngine, event: KeyboardEvent): void {
    // Mentre un salto o una formula aspettano c'è una coda sola: ogni tasto
    // dato al foglio va in fondo, anche dal campo di una composizione, dalla
    // cella aperta o dalla barra della formula.
    if (
      this._leaping && this._workbook && !event.defaultPrevented
      && event.target instanceof Element && (this._viewport.contains(event.target) || this._formulaHost.contains(event.target))
      && !event.target.closest(".grid-object-text-editor") && this._leapKey(event)
    ) {
      event.stopPropagation();
    } else if (this._editing && event.code === "F3" && event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && !this._fxButton.hidden) {
      event.preventDefault();
      event.stopPropagation();
      this._insertFunction(this._fxButton);
    }
  },
};
export type FormulaMethods = typeof formulaMethods;
export type FormulaProfiles = Partial<Record<EditingState["owner"], FormulaProfile>>;
