// I campi delle corsie di una Bacheca, detti a chi porta via la pagina
// (`state/open-fields.ts`). Il nome di una corsia che si rinomina si scrive con
// Invio o con un clic fuori, e chiudendo Fub pure; quello di una corsia nuova
// aspetta Invio, e chiudendo ci si ferma.
import { t } from "../../i18n/strings";
import { composingKey } from "../../kit/ime";
import { declareField, declareUnsent } from "../../state/open-fields";

/// Una scrittura: `null` se è riuscita, sennò la ragione. Non rigetta.
type Written = Promise<string | null>;

export interface LanePorts {
  /// La Base di cui si parla nell'avviso.
  name(): string;
  /// La superficie della Base.
  at(): Node;
  /// Tiene il conto di una scrittura in volo (`declareCells`).
  track(write: Written): Promise<void>;
  say(text: string): void;
  draw(): void;
}

export interface LaneRename {
  /// Il nome è di un'altra corsia, o non si può usare.
  taken(next: string): boolean;
  write(next: string): Written;
}

export interface LaneFields {
  /// Il campo al posto del nome della corsia `name`.
  rename(name: string, lane: LaneRename): HTMLInputElement;
  /// Il campo in fondo alla Bacheca `board` (la vista e la sua proprietà), col
  /// testo che aveva prima di un ridisegno. `add` rende la scrittura, se ne
  /// parte una, falso se il nome non va, o la frase che dice perché no.
  adding(board: string, add: (name: string) => Written | boolean | string): HTMLInputElement;
  /// Prima di un ridisegno: rende chi ridà il fuoco al campo nuovo, se l'aveva.
  keepFocus(): () => void;
  stop(): void;
}

export function laneFields(ports: LanePorts): LaneFields {
  let renaming: { readonly input: HTMLInputElement; readonly name: string; readonly lane: LaneRename; finish(): Written | null } | null = null;
  /// L'ultima rinomina partita: la stessa che tengono le celle (`track`).
  let sending: Written | null = null;
  let fresh: HTMLInputElement | null = null;
  /// Il nome della corsia nuova è già partito.
  let sent = false;
  /// Il testo del campo, che un ridisegno rifà, e di quale Bacheca è.
  let kept = { board: "", text: "" };

  const stopRename = declareField({
    name: ports.name,
    at: ports.at,
    holds: () => {
      const next = renaming?.input.value.trim();
      return renaming !== null && renaming.input.isConnected && next !== "" && next !== renaming.name;
    },
    text: () => renaming?.input.value ?? null,
    mark: () => sending,
    // Il campo non c'è più: la ragione dice già quale rinomina non è andata.
    explained: () => renaming === null,
    commit: async () => {
      if (!renaming) return;
      if (renaming.lane.taken(renaming.input.value.trim())) {
        renaming.input.focus({ preventScroll: true });
        throw new Error(t("base.lane.taken"));
      }
      const failed = await renaming.finish();
      if (failed) throw new Error(failed);
    },
  });
  const stopFresh = declareUnsent({
    name: () => t("base.lane.add"),
    field: () => fresh,
    holds: () => !sent && fresh?.value.trim() !== "",
    gesture: "confirm",
  });

  return {
    rename(name, lane) {
      const input = document.createElement("input");
      input.value = name;
      // Quello che il campo mostra: di un nome su più righe butta gli a capo, e
      // uscire senza scrivere non deve rinominare la colonna.
      const shown = input.value;
      input.setAttribute("aria-label", t("base.lane.rename_named", { name }));
      let finished = false;
      const finish = (): Written | null => {
        if (finished) return null;
        finished = true;
        renaming = null;
        const next = input.value.trim();
        if (!next || next === name || input.value === shown) { ports.draw(); return null; }
        if (lane.taken(next)) { ports.draw(); ports.say(t("base.lane.taken")); return null; }
        const write = lane.write(next);
        sending = write;
        void ports.track(write);
        return write;
      };
      input.addEventListener("keydown", (event) => {
        if (composingKey(event)) return;
        if (event.key === "Enter") finish();
        else if (event.key === "Escape") { finished = true; renaming = null; ports.draw(); }
      });
      input.addEventListener("blur", () => { if (input.isConnected) finish(); });
      renaming = { input, name, lane, finish };
      return input;
    },
    adding(board, add) {
      if (kept.board !== board) kept = { board, text: "" };
      const input = document.createElement("input");
      input.value = sent ? "" : kept.text;
      input.placeholder = t("base.lane.add_placeholder");
      input.setAttribute("aria-label", t("base.lane.add"));
      input.addEventListener("input", () => { sent = false; kept.text = input.value; });
      input.addEventListener("keydown", (event) => {
        if (composingKey(event)) return;
        if (event.key === "Escape" && input.value !== "") {
          event.preventDefault();
          event.stopPropagation();
          input.value = "";
          kept.text = "";
        }
        if (event.key !== "Enter") return;
        const typed = input.value;
        // Una corsia fatta ridisegna la Bacheca: il campo nuovo è vuoto.
        kept.text = "";
        const write = add(typed.trim());
        if (write === false || typeof write === "string") { kept.text = typed; ports.say(write || t("base.lane.taken")); return; }
        if (write === true) return;
        sent = true;
        kept.text = typed;
        void ports.track(write.then((failed) => {
          // Si è scritto altro intanto: quel testo resta.
          if (!sent) return failed;
          sent = false;
          if (failed === null) kept.text = "";
          if (fresh) fresh.value = kept.text;
          return failed;
        }));
      });
      fresh = input;
      return input;
    },
    keepFocus() {
      const old = fresh;
      if (!old || document.activeElement !== old) return () => {};
      const { selectionStart, selectionEnd } = old;
      return () => {
        if (!fresh?.isConnected || fresh === old || document.activeElement !== document.body) return;
        fresh.focus({ preventScroll: true });
        fresh.setSelectionRange(selectionStart, selectionEnd);
      };
    },
    stop() {
      stopRename();
      stopFresh();
    },
  };
}
