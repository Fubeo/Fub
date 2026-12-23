// Il modulo di «Intestazione» e «Piè di pagina» in Layout: `dxRunning` di
// `PLAN-ui/src/docx-cmd.js` (righe 480-505), con le classi `of-form`, `tog`,
// `of-in`, `of-note`, `of-row` e `of-btn` che il tema ha già.
//
// Differenze dal simulatore, ognuna perché l'app la vuole:
// - il modulo si fa con `createElement` e non con `innerHTML`: il testo
//   dell'intestazione viene dal documento, che non è fidato;
// - il simulatore teneva l'intestazione spenta senza toglierla; in un .docx
//   spenta vuol dire tolta (`insert.removeHeader` del motore), e riaccenderla
//   la rifà col testo del campo; Annulla la riporta com'era;
// - il campo c'è solo se il testo è semplice per il motore (un paragrafo
//   senza formato suo né oggetti, `crates/fub-docx-wasm/src/running.rs`):
//   `insert.header` riscrive il paragrafo e un formato lo perderebbe;
// - ciò che si scrive va al motore a ogni pausa breve e non a ogni tasto,
//   tutto in un passo solo di Annulla, come il «done» del simulatore;
// - «Modifica sulla pagina» c'è solo nel modo Pagina, l'unico che mostra le
//   intestazioni; negli altri la nota lo dice.
import { composingKey } from "../../../kit/ime";
import { officePop, officePopOff } from "../../../kit/office-bar";
import { declareField } from "../../../state/open-fields";
import type { DocBandState } from "../engine/protocol";
import { barText as t } from "./strings";

export type Band = "head" | "foot";

/** La pausa dopo l'ultimo tasto prima che il testo vada al motore. */
export const BAND_TYPING_MS = 160;

export interface BandFormOptions {
  readonly which: Band;
  /** L'intestazione (o il piè) di adesso, come la dà lo stato del motore. */
  readonly band: DocBandState | null;
  /** Quante sezioni ha il documento: con più d'una il testo è di questa sezione. */
  readonly sections: number;
  /** Si può andare a scrivere sulla pagina (il modo Pagina). */
  readonly paged: boolean;
  /** Dove nasce il riquadro; di solito il documento. */
  readonly host?: HTMLElement;
  /** Accende (col testo del campo) o spegne. */
  toggle(on: boolean, text: string): void;
  /** Il testo scritto nel campo; `join` lo mette nel passo di Annulla di prima. */
  write(text: string, join: boolean): void;
  /** Porta il cursore a scrivere nell'intestazione sulla pagina. */
  page(): void;
  back(): void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};

/** Apre il modulo sotto il pulsante; lo stesso pulsante lo richiude. */
export function openBandForm(anchor: HTMLElement, o: BandFormOptions): void {
  const head = o.which === "head";
  const simple = o.band === null || o.band.text !== null;
  let on = o.band !== null;
  /** Dopo il primo testo mandato, gli altri stanno nel suo passo di Annulla. */
  let joined = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let input: HTMLInputElement | null = null;

  const flush = (): void => {
    if (timer === undefined || !input) return;
    clearTimeout(timer);
    timer = undefined;
    o.write(input.value, joined);
    joined = true;
  };

  officePop(
    anchor,
    (root, own) => {
      // La pausa di chi scrive: chi porta via la pagina manda subito il testo.
      own.add(declareField({
        name: () => t(o.which),
        at: () => root,
        holds: () => timer !== undefined,
        text: () => input?.value ?? null,
        commit: flush,
      }));
      root.classList.add("of-form");
      // L'interruttore di `togHTML` del simulatore (`core.js`).
      const tog = el("button", "tog");
      tog.type = "button";
      tog.setAttribute("role", "switch");
      tog.setAttribute("aria-checked", String(on));
      tog.dataset.tog = "on";
      tog.append(el("span", undefined, t(head ? "band.on.head" : "band.on.foot")), el("i"));
      root.append(tog);

      if (simple) {
        const label = el("label", undefined, t(o.sections > 1 ? "band.text.section" : "band.text"));
        input = el("input", "of-in");
        input.type = "text";
        input.value = o.band?.text ?? "";
        input.spellcheck = false;
        label.append(input);
        root.append(label);
      }

      const note = t(head ? "band.note.head" : "band.note.foot") + (simple ? "" : t("band.own")) + (o.paged ? "" : t("band.page.off"));
      root.append(el("p", "of-note", note));

      const row = el("div", "of-row");
      const go = el("button", "of-btn", t("band.page"));
      go.type = "button";
      go.dataset.x = "page";
      go.disabled = !o.paged;
      row.append(el("span", "grow"), go);
      root.append(row);

      tog.addEventListener("click", () => {
        if (timer !== undefined) clearTimeout(timer);
        timer = undefined;
        on = !on;
        joined = false;
        tog.setAttribute("aria-checked", String(on));
        o.toggle(on, input?.value ?? "");
      });
      go.addEventListener("click", () => {
        flush();
        officePopOff();
        o.page();
      });
      input?.addEventListener("input", () => {
        if (!on) {
          // Scrivere accende, come nel simulatore.
          on = true;
          tog.setAttribute("aria-checked", "true");
        }
        if (timer !== undefined) clearTimeout(timer);
        timer = setTimeout(flush, BAND_TYPING_MS);
      });
      input?.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || composingKey(e)) return;
        e.preventDefault();
        officePopOff(true);
      });
    },
    {
      label: t(o.which),
      focus: simple ? "input" : '[data-tog="on"]',
      back: o.back,
      done: () => flush(),
      ...(o.host ? { host: o.host } : {}),
    },
  );
}
