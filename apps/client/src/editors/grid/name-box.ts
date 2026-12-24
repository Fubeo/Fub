// La casella del nome, a sinistra della barra della formula: come in Excel e
// in LibreOffice mostra la cella attiva, e ci si scrive per andare altrove.
//
// - Invio chiede al provider `edit.goTo` col testo scritto: la stessa regola
//   della finestra di Ctrl+G/F5 (`go-to.ts`), quindi una cella («B12»), un
//   intervallo («B2:C5», «Foglio2!A1:C3»), un nome o una tabella. Riuscito, il
//   fuoco torna alla griglia, sulla selezione nuova.
// - Un riferimento che il provider non conosce si dice sotto la casella,
//   col suo perché (il foglio o il nome che non c'è, fuori dal foglio…),
//   legato a lei (`aria-describedby`, `aria-invalid`), e il fuoco resta lì
//   col testo scelto: si corregge e si riprova.
// - Esc rimette il nome della cella attiva e torna alla griglia senza
//   cambiare niente; uscire col mouse o con Tab lo rimette e basta.
//
// Mentre la casella ha il fuoco, la griglia che si ridisegna non le riscrive
// il testo sotto le dita: il nome nuovo arriva quando la si lascia.
import { t } from "../../i18n/strings";
import { composingKey } from "../../kit/ime";
import type { GridRun } from "./engine-host";
import { goToParams, goToReference, goToRefusalText } from "./go-to";

export interface NameBoxPort {
  /// Dà `edit.goTo` con questi parametri (JSON) e dice com'è andata.
  go(params: string): Promise<GridRun>;
  /// Riporta il fuoco alla griglia.
  back(): void;
}

let counter = 0;

export class NameBox {
  /// Il campo: `.grid-cell-name`, il nome della cella attiva.
  readonly input: HTMLInputElement;
  /// Il perché di un riferimento rifiutato, sotto la casella.
  readonly error: HTMLElement;
  private _shown = "";
  /// Il biglietto dell'ultimo Invio: una risposta più vecchia non scrive.
  private _ticket = 0;

  constructor(private readonly port: NameBoxPort, signal: AbortSignal) {
    const id = `grid-cell-name-error-${++counter}`;
    this.input = document.createElement("input");
    this.input.type = "text";
    this.input.className = "grid-cell-name grid-name-box";
    this.input.autocomplete = "off";
    this.input.spellcheck = false;
    this.input.setAttribute("autocapitalize", "characters");
    this.input.setAttribute("aria-describedby", id);
    this.error = document.createElement("p");
    this.error.className = "grid-cell-name-error";
    this.error.id = id;
    this.error.setAttribute("role", "alert");
    this.error.hidden = true;
    this.relabel();

    // Entrando si sceglie tutto il nome: si scrive sopra, come in Excel.
    this.input.addEventListener("focus", () => this.input.select(), { signal });
    this.input.addEventListener("input", () => {
      // Si scrive già altro: la risposta di prima non prende il fuoco.
      this._ticket += 1;
      this._clearError();
    }, { signal });
    this.input.addEventListener("blur", () => {
      this._ticket += 1;
      this._clearError();
      this.input.value = this._shown;
    }, { signal });
    this.input.addEventListener("keydown", (event) => {
      if (composingKey(event)) return;
      if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        void this._go();
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        this._ticket += 1;
        this._clearError();
        this.input.value = this._shown;
        this.port.back();
      }
    }, { signal });
  }

  /// Il nome della cella attiva. Non riscrive ciò che si sta scrivendo.
  show(label: string): void {
    this._shown = label;
    if (document.activeElement !== this.input && this.input.value !== label) this.input.value = label;
  }

  /// Le parole della casella, nella lingua di adesso.
  relabel(): void {
    this.input.setAttribute("aria-label", t("grid.name_box.label"));
    this.input.title = t("grid.name_box.hint");
  }

  private async _go(): Promise<void> {
    const reference = goToReference(this.input.value);
    // Niente scritto: come Esc, si torna alla griglia dov'era.
    if (!reference) {
      this.input.value = this._shown;
      this.port.back();
      return;
    }
    const ticket = ++this._ticket;
    const run = await this.port.go(JSON.stringify(goToParams(reference)));
    if (ticket !== this._ticket) return;
    if (run.ok) {
      this._clearError();
      this.port.back();
      return;
    }
    // La stessa frase della finestra di «Vai a» (`go-to.ts`).
    this._showError(goToRefusalText(run, reference));
    this.input.select();
  }

  private _showError(text: string): void {
    this.error.textContent = text;
    this.error.hidden = false;
    this.input.setAttribute("aria-invalid", "true");
  }

  private _clearError(): void {
    if (this.error.hidden) return;
    this.error.hidden = true;
    this.error.textContent = "";
    this.input.removeAttribute("aria-invalid");
  }
}
