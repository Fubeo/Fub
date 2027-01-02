// La ricerca Ctrl+/ del disegno nella cornice (Piano 8 T10, `svzSearch` di `svg-v27.js`):
// un foglio che galleggia in mezzo alla tavola (`draw-ricerca`, 440 px) col campo, le
// pastiglie che filtrano per tipo (solo con una ricerca scritta) e i risultati in sezioni.
// A ricerca vuota: «Per questa scelta» o «Per cominciare», poi «Di recente».
//
// Il foglio non sa da dove vengono le voci: `voci()` le dà (il catalogo del Semplice o
// l'indice del Completo, che arriva dopo), `rank` le ordina con la ricerca di
// `command-search.ts`. Le voci spente si vedono col perché e le frecce le saltano.

import type { PopoverCloseReason } from "../../../../../kit/popover";
import { iconEl } from "../../../../../ui/icons";
import { identifier } from "../../../../../ui/a11y";
import { openLifetime, type Lifetime } from "../../../../../ui/lifetime";
import { setTooltip } from "../../../../../ui/tooltip";
import { t } from "../../../strings";
import { openFloatingSheet, type FloatingSheetHandle } from "./fogli";

/// Il tipo di una voce: le pastiglie la filtrano per questo.
export type TipoVoce = "strumento" | "comando" | "design";

/// Una voce della ricerca come il foglio la mostra.
export interface VoceRicercata {
  readonly key: string;
  readonly label: string;
  readonly path: string;
  readonly hint?: string;
  readonly icon?: string;
  readonly tipo: TipoVoce;
  readonly disabled: boolean;
  readonly description?: string;
}

/// Una sezione dei risultati: il titolo e le sue voci.
export interface SezioneRicerca<V extends VoceRicercata> {
  readonly titolo: string;
  readonly voci: readonly V[];
}

export interface RicercaOptions<V extends VoceRicercata> {
  /// L'area su cui il foglio sta in mezzo (la tavola).
  readonly area: HTMLElement;
  /// Il Completo: la pastiglia «Design» e il segnaposto lungo.
  readonly completo: boolean;
  /// Le sezioni a ricerca vuota.
  readonly vuota: () => readonly SezioneRicerca<V>[];
  /// Le voci che corrispondono a `query`, già ordinate.
  readonly trova: (query: string) => readonly V[];
  /// Una voce scelta: il foglio è già chiuso.
  readonly esegui: (voce: V) => void;
  /// Il foglio chiuso, col perché (`outside`: un gesto o il fuoco altrove).
  readonly chiusa?: (motivo: PopoverCloseReason) => void;
  readonly lifetime?: Lifetime;
}

export interface RicercaHandle {
  readonly element: HTMLElement;
  readonly input: HTMLInputElement;
  /// Rifà i risultati: le voci sono cambiate (l'indice è arrivato).
  ridisegna(): void;
  /// Un messaggio al posto dei risultati (l'indice che carica o che non arriva).
  messaggio(testo: string, azione?: { readonly label: string; readonly run: () => void }): void;
  close(): void;
}

/// Quante voci mostra una ricerca scritta, come il prototipo.
const MASSIMO = 80;

const ORDINE: readonly TipoVoce[] = ["strumento", "comando", "design"];
const PASTIGLIA: Readonly<Record<TipoVoce | "tutto", Parameters<typeof t>[0]>> = {
  tutto: "draw.cornice.ricerca.kind.all",
  strumento: "draw.cornice.ricerca.kind.tool",
  comando: "draw.cornice.ricerca.kind.cmd",
  design: "draw.cornice.ricerca.kind.design",
};

/// Il testo per il confronto: senza maiuscole né accenti, della stessa lunghezza
/// per le lettere accentate di una sola unità.
export function piega(testo: string): string {
  return [...testo].map((c) => c.toLocaleLowerCase().normalize("NFD").replace(/\p{M}/gu, "")).join("");
}

/// Il nome con la parte trovata in `<mark>`, come il prototipo.
function nomeSegnato(nome: string, query: string): DocumentFragment {
  const out = document.createDocumentFragment();
  const q = piega(query.trim());
  const at = q === "" ? -1 : piega(nome).indexOf(q);
  if (at < 0 || piega(nome).length !== nome.length) {
    out.append(nome);
    return out;
  }
  const mark = document.createElement("mark");
  mark.textContent = nome.slice(at, at + q.length);
  out.append(nome.slice(0, at), mark, nome.slice(at + q.length));
  return out;
}

/// Apre la ricerca in mezzo alla tavola, col fuoco nel campo.
export function apriRicerca<V extends VoceRicercata>(opts: RicercaOptions<V>): RicercaHandle {
  const life = opts.lifetime?.child() ?? openLifetime();
  let tipo: TipoVoce | "tutto" = "tutto";
  let mostrate: V[] = [];
  let attiva = -1;
  const idRighe = identifier("draw-ricerca-riga");

  const body = document.createElement("div");
  const campo = document.createElement("div");
  campo.className = "svz-sr";
  const lente = iconEl("search");
  if (lente !== null) campo.append(lente);
  const input = document.createElement("input");
  input.type = "text";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.placeholder = t(opts.completo ? "draw.cornice.ricerca.placeholder.full" : "draw.cornice.ricerca.placeholder.simple");
  input.setAttribute("aria-label", t("draw.cornice.ricerca.field"));
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-expanded", "true");
  input.setAttribute("aria-autocomplete", "list");
  const esc = document.createElement("kbd");
  esc.textContent = "Esc";
  campo.append(input, esc);

  const chips = document.createElement("div");
  chips.className = "svz-chips";
  chips.setAttribute("role", "group");
  chips.setAttribute("aria-label", t("draw.cornice.ricerca.kinds"));
  const res = document.createElement("div");
  res.className = "svz-res";
  res.setAttribute("role", "listbox");
  res.setAttribute("aria-label", t("draw.cornice.ricerca.results"));
  res.id = identifier("draw-ricerca-risultati");
  input.setAttribute("aria-controls", res.id);
  const nota = document.createElement("div");
  nota.className = "svz-allx";
  const aiuto = iconEl("help");
  if (aiuto !== null) nota.append(aiuto);
  const notaTesto = document.createElement("span");
  notaTesto.textContent = t("draw.cornice.ricerca.note");
  nota.append(notaTesto);
  body.append(campo, chips, res, nota);

  /// In mezzo alla tavola, a poco meno di un terzo dell'altezza libera (`svzPlace`, «center»).
  const ancora = {
    getBoundingClientRect(): DOMRect {
      const box = opts.area.getBoundingClientRect();
      const alto = sheet?.element.getBoundingClientRect().height ?? 0;
      const y = box.top + Math.max(8, (box.height - alto) * 0.28);
      return new DOMRect(box.left + box.width / 2, y, 0, 0);
    },
  };
  let sheet: FloatingSheetHandle | null = null;
  sheet = openFloatingSheet({
    anchor: ancora,
    content: body,
    placement: "bottom",
    className: "draw-ricerca",
    role: "dialog",
    label: t("draw.cornice.ricerca.label"),
    lifetime: life,
    onClose: (motivo) => {
      life.close();
      opts.chiusa?.(motivo);
    },
  });
  const element = sheet.element;
  element.style.marginTop = "-8px";

  const righe = (): HTMLButtonElement[] => [...res.querySelectorAll<HTMLButtonElement>("button[role=option]")];
  const accendi = (indice: number): void => {
    const tutte = righe();
    tutte.forEach((riga, i) => {
      riga.classList.toggle("svz-on", i === indice);
      riga.setAttribute("aria-selected", String(i === indice));
    });
    attiva = indice;
    const riga = tutte[indice];
    if (riga === undefined) {
      input.removeAttribute("aria-activedescendant");
      return;
    }
    input.setAttribute("aria-activedescendant", riga.id);
    riga.scrollIntoView?.({ block: "nearest" });
  };
  const accese = (): number[] => mostrate.flatMap((voce, i) => (voce.disabled ? [] : [i]));

  const pastiglie = (conti: Readonly<Record<TipoVoce | "tutto", number>>): void => {
    chips.replaceChildren();
    const tipi: (TipoVoce | "tutto")[] = ["tutto", "strumento", "comando", ...(opts.completo ? (["design"] as const) : [])];
    for (const quale of tipi) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.dataset.tipo = quale;
      chip.setAttribute("aria-pressed", String(tipo === quale));
      if (tipo === quale) chip.className = "svz-go";
      chip.append(t(PASTIGLIA[quale]));
      const conto = document.createElement("b");
      conto.textContent = String(conti[quale]);
      chip.append(conto);
      chips.append(chip);
    }
  };

  const riga = (voce: V, i: number, query: string): HTMLButtonElement => {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("role", "option");
    button.id = `${idRighe}-${i}`;
    button.dataset.riga = String(i);
    button.tabIndex = -1;
    if (voce.disabled) button.setAttribute("aria-disabled", "true");
    if (voce.tipo === "strumento" && voce.icon !== undefined) {
      const icona = iconEl(voce.icon);
      if (icona !== null) button.append(icona);
    }
    const nome = document.createElement("span");
    nome.append(nomeSegnato(voce.label, query));
    button.append(nome);
    if (voce.disabled && voce.description !== undefined) {
      const why = document.createElement("i");
      why.className = "svz-why";
      why.textContent = voce.description;
      // Un perché lungo finisce coi puntini: intero lo dice il suggerimento.
      setTooltip(why, voce.description);
      button.append(why);
    } else {
      const where = document.createElement("span");
      where.className = "svz-where";
      where.textContent = voce.path;
      button.append(where);
    }
    if (voce.hint !== undefined && voce.hint !== "") {
      const kbd = document.createElement("kbd");
      kbd.textContent = voce.hint;
      button.append(kbd);
    }
    return button;
  };

  const ridisegna = (): void => {
    const query = input.value.trim();
    let sezioni: SezioneRicerca<V>[];
    if (query === "") {
      chips.replaceChildren();
      sezioni = opts.vuota().filter((sezione) => sezione.voci.length > 0).map((sezione) => ({ ...sezione }));
    } else {
      const trovate = opts.trova(query);
      const conti = { tutto: trovate.length, strumento: 0, comando: 0, design: 0 };
      for (const voce of trovate) conti[voce.tipo] += 1;
      pastiglie(conti);
      const scelte = trovate.filter((voce) => tipo === "tutto" || voce.tipo === tipo).slice(0, MASSIMO);
      if (tipo === "tutto") scelte.sort((a, b) => ORDINE.indexOf(a.tipo) - ORDINE.indexOf(b.tipo));
      sezioni = ORDINE.map((quale) => ({ titolo: t(PASTIGLIA[quale]), voci: scelte.filter((voce) => voce.tipo === quale) })).filter((sezione) => sezione.voci.length > 0);
    }
    res.replaceChildren();
    mostrate = [];
    for (const sezione of sezioni) {
      const sec = document.createElement("p");
      sec.className = "sec";
      sec.setAttribute("role", "presentation");
      sec.append(sezione.titolo);
      const conto = document.createElement("span");
      conto.textContent = String(sezione.voci.length);
      sec.append(conto);
      res.append(sec);
      for (const voce of sezione.voci) {
        res.append(riga(voce, mostrate.length, query));
        mostrate.push(voce);
      }
    }
    if (mostrate.length === 0 && query !== "") {
      const vuoto = document.createElement("p");
      vuoto.className = "menu-note";
      vuoto.setAttribute("role", "status");
      vuoto.textContent = t(opts.completo ? "draw.cornice.ricerca.none" : "draw.cornice.ricerca.none.simple", { query });
      res.append(vuoto);
    }
    accendi(accese()[0] ?? -1);
    sheet?.popover.reposition();
  };

  const esegui = (indice: number): void => {
    const voce = mostrate[indice];
    if (voce === undefined || voce.disabled) return;
    handle.close();
    opts.esegui(voce);
  };

  life.listen(input, "input", () => {
    tipo = "tutto";
    ridisegna();
  });
  life.listen(input, "keydown", (event) => {
    const key = (event as KeyboardEvent).key;
    if (key === "ArrowDown" || key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      const ok = accese();
      if (ok.length === 0) return;
      const at = ok.indexOf(attiva);
      const prossima = at < 0 ? 0 : Math.min(Math.max(at + (key === "ArrowDown" ? 1 : -1), 0), ok.length - 1);
      accendi(ok[prossima]!);
    } else if (key === "Enter") {
      event.preventDefault();
      esegui(attiva);
    }
  });
  life.listen(chips, "click", (event) => {
    const chip = (event.target as Element).closest<HTMLElement>("[data-tipo]");
    if (chip === null) return;
    tipo = chip.dataset.tipo as TipoVoce | "tutto";
    ridisegna();
    input.focus();
  });
  life.listen(res, "click", (event) => {
    const button = (event.target as Element).closest<HTMLElement>("[data-riga]");
    if (button !== null) esegui(Number(button.dataset.riga));
  });
  // Il mouse non ruba il fuoco al campo: le righe si scelgono col clic.
  life.listen(res, "mousedown", (event) => event.preventDefault());

  const handle: RicercaHandle = {
    element,
    input,
    ridisegna,
    messaggio(testo, azione) {
      res.replaceChildren();
      mostrate = [];
      attiva = -1;
      input.removeAttribute("aria-activedescendant");
      const p = document.createElement("p");
      p.className = "menu-note";
      p.setAttribute("role", "status");
      p.textContent = testo;
      res.append(p);
      if (azione !== undefined) {
        const retry = document.createElement("button");
        retry.type = "button";
        retry.className = "draw-ricerca-riprova";
        retry.textContent = azione.label;
        retry.addEventListener("click", azione.run);
        res.append(retry);
      }
    },
    close() {
      sheet?.close();
    },
  };
  ridisegna();
  input.focus({ preventScroll: true });
  return handle;
}
