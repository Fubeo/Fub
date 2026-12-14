// Il cassetto «Tutti gli strumenti» della colonna del Disegno completo (Piano 8 T10,
// `svzDrawer` di `PLAN-ui/sorgenti/svg-v27.js` 455–495; `docs/product/drawing.md`,
// «La colonna»): un foglio della cornice (`draw-foglio draw-cassetto`) con la testata
// (titolo, quanti sono, il filtro, «Griglia e guide», lo spazio, «Modifica la
// colonna…»), le famiglie che scorrono alla loro sezione e le colonne di strumenti.
//
// Il cassetto non sceglie niente da sé: `scegli` riceve l'id dello strumento e lo
// usa (come la casella della colonna). Chiuso il cassetto, il fuoco torna a chi l'ha
// aperto (il foglio del kit). Sta nel chunk del Completo: lo chiama
// `completo/index.ts` con `import()`, e il chrome principale non lo importa.
//
// Differenze volute dal simulatore, ognuna col suo perché:
// - le famiglie sono un gruppo di pulsanti con `aria-current`, non `role="tablist"`:
//   scorrono a una sezione e non cambiano pannello, e un tablist senza pannelli è
//   una promessa falsa per chi usa un lettore di schermo;
// - niente «Fissa»: i fissati sono dell'astuccio, che nell'app non c'è (T9 è
//   sostituito dalla barra fluttuante); la colonna si cambia con «Modifica la colonna…»;
// - si apre accanto alla colonna e non al centro della tavola: la colonna è a lato,
//   e il foglio resta vicino alla casella che lo apre.

import { iconEl } from "../../../../../ui/icons";
import type { Lifetime } from "../../../../../ui/lifetime";
import { t } from "../../../strings";
import { openFloatingSheet, type FloatingSheetHandle } from "./fogli";

/// Una famiglia del cassetto: il suo id e il nome che si legge.
export interface FamigliaCassetto {
  readonly id: string;
  readonly nome: string;
}

/// Uno strumento nel cassetto: il suo nome, la sua figura, il suo tasto.
export interface StrumentoCassetto {
  readonly id: string;
  readonly nome: string;
  /// Un nome di `ui/icons.ts`.
  readonly icon: string;
  /// Il tasto come si legge, «V» o «Maiusc+L»; vuoto se non ne ha.
  readonly keys: string;
  /// L'id della sua famiglia, in `famiglie`.
  readonly famiglia: string;
  /// Altri nomi che il filtro trova (il nome originale del motore, l'altra lingua).
  readonly altri?: readonly string[];
}

export interface CassettoOptions {
  /// La casella che apre il cassetto.
  readonly anchor: HTMLElement;
  /// Le famiglie, nell'ordine in cui si leggono.
  readonly famiglie: readonly FamigliaCassetto[];
  readonly strumenti: readonly StrumentoCassetto[];
  /// Lo strumento in uso: è segnato.
  readonly corrente: string | null;
  /// Sceglie uno strumento: il cassetto si chiude.
  readonly scegli: (id: string) => void;
  /// «Griglia e guide»: il cassetto si chiude e si apre il foglio dello spazio e della griglia.
  readonly griglia?: (anchor: HTMLElement) => void;
  /// «Passa al Semplice»: il cassetto si chiude e lo spazio cambia.
  readonly semplice?: () => void;
  /// «Modifica la colonna…»: il cassetto si chiude e si apre la colonna.
  readonly modifica?: () => void;
  readonly lifetime: Lifetime;
}

/// Il testo di ricerca di un nome, senza maiuscole né accenti: così «penna»
/// trova «Penna».
export function piega(testo: string): string {
  return testo.toLocaleLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

/// Quante colonne per la larghezza del foglio (`svzDrawer`: 4 sopra 760 px, 3
/// sopra 560, 2 sotto).
export function colonnePer(larghezza: number): number {
  return larghezza > 760 ? 4 : larghezza > 560 ? 3 : 2;
}

/// Distribuisce le famiglie nelle colonne: ognuna va nella colonna più corta
/// (il conto di `svzDrawer`: le righe più 1,4 per il titoletto).
export function distribuisci<T extends { readonly righe: number }>(gruppi: readonly T[], colonne: number): T[][] {
  const altezze = Array.from({ length: colonne }, () => 0);
  const fuori: T[][] = Array.from({ length: colonne }, () => []);
  for (const gruppo of gruppi) {
    let dove = 0;
    for (let at = 1; at < colonne; at++) if (altezze[at]! < altezze[dove]!) dove = at;
    altezze[dove]! += gruppo.righe + 1.4;
    fuori[dove]!.push(gruppo);
  }
  return fuori;
}

function pulsante(classe: string, testo: string, icona?: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = classe;
  if (icona !== undefined) {
    const svg = iconEl(icona);
    if (svg !== null) {
      svg.classList.add("ico");
      button.append(svg);
    }
  }
  button.append(document.createTextNode(testo));
  return button;
}

/// Apre il cassetto. Il ritorno lo chiude.
export function apriCassetto(options: CassettoOptions): FloatingSheetHandle {
  const { lifetime, famiglie } = options;
  const root = document.createElement("div");
  root.className = "draw-cassetto-corpo";

  // La testata: il titolo, quanti sono, il filtro e i pulsanti.
  const head = document.createElement("div");
  head.className = "svz-dh";
  const titolo = document.createElement("b");
  titolo.textContent = t("draw.chrome.drawer.title");
  const quanti = document.createElement("span");
  quanti.textContent = String(options.strumenti.length);
  const campo = document.createElement("div");
  campo.className = "svz-sr";
  const lente = iconEl("search");
  if (lente !== null) {
    lente.classList.add("ico");
    campo.append(lente);
  }
  const input = document.createElement("input");
  input.type = "text";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.placeholder = t("draw.chrome.drawer.filter");
  input.setAttribute("aria-label", t("draw.chrome.drawer.filter_label"));
  campo.append(input);
  head.append(titolo, quanti, campo);
  let sheet: FloatingSheetHandle | null = null;
  const chiudi = (): void => sheet?.close();
  if (options.griglia !== undefined) {
    const griglia = options.griglia;
    const button = pulsante("settings-btn", t("draw.chrome.drawer.grid"), "grid");
    button.dataset.cassetto = "griglia";
    button.addEventListener("click", () => {
      chiudi();
      griglia(options.anchor);
    });
    head.append(button);
  }
  if (options.semplice !== undefined) {
    const semplice = options.semplice;
    const button = pulsante("settings-btn", t("draw.chrome.drawer.to_simple"));
    button.dataset.cassetto = "spazio";
    button.addEventListener("click", () => {
      chiudi();
      semplice();
    });
    head.append(button);
  }
  if (options.modifica !== undefined) {
    const modifica = options.modifica;
    const button = pulsante("settings-btn", t("draw.chrome.drawer.edit"));
    button.dataset.cassetto = "modifica";
    button.addEventListener("click", () => {
      chiudi();
      modifica();
    });
    head.append(button);
  }
  root.append(head);

  // Le famiglie, quando sono più di una: un clic scorre alla sua sezione.
  const per = new Map<string, StrumentoCassetto[]>(famiglie.map((famiglia) => [famiglia.id, []]));
  for (const strumento of options.strumenti) per.get(strumento.famiglia)?.push(strumento);
  const presenti = famiglie.filter((famiglia) => (per.get(famiglia.id)?.length ?? 0) > 0);
  const nav = document.createElement("div");
  const navButtons: HTMLButtonElement[] = [];
  if (presenti.length > 1) {
    nav.className = "svz-famnav";
    nav.setAttribute("role", "group");
    nav.setAttribute("aria-label", t("draw.chrome.drawer.families"));
    presenti.forEach((famiglia, at) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.famiglia = famiglia.id;
      button.setAttribute("aria-current", String(at === 0));
      const conto = document.createElement("span");
      conto.textContent = String(per.get(famiglia.id)!.length);
      button.append(document.createTextNode(famiglia.nome), conto);
      button.addEventListener("click", () => {
        for (const each of navButtons) each.setAttribute("aria-current", String(each === button));
        cols.querySelector<HTMLElement>(`[data-famiglia="${CSS.escape(famiglia.id)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      });
      navButtons.push(button);
      nav.append(button);
    });
    root.append(nav);
  }

  const cols = document.createElement("div");
  cols.className = "svz-cols";
  cols.setAttribute("role", "menu");
  cols.setAttribute("aria-label", t("draw.chrome.drawer.title"));
  root.append(cols);

  const dipingi = (): void => {
    const query = piega(input.value.trim());
    const gruppi = presenti
      .map((famiglia) => {
        const tutti = per.get(famiglia.id)!;
        const trovati = query === "" ? tutti : tutti.filter((strumento) => [strumento.nome, ...(strumento.altri ?? [])].some((nome) => piega(nome).includes(query)));
        return { famiglia, strumenti: trovati, righe: trovati.length };
      })
      .filter((gruppo) => gruppo.righe > 0);
    const larghezza = sheet?.element.offsetWidth ?? 0;
    const n = presenti.length > 1 ? colonnePer(larghezza) : 2;
    cols.style.setProperty("--n", String(n));
    cols.replaceChildren();
    if (gruppi.length === 0) {
      // Un menu senza voci non è un menu: la nota si annuncia da sola.
      cols.removeAttribute("role");
      cols.removeAttribute("aria-label");
      const nota = document.createElement("p");
      nota.className = "menu-note";
      nota.setAttribute("role", "status");
      nota.textContent = t("draw.chrome.drawer.none", { query: input.value });
      cols.append(nota);
      return;
    }
    cols.setAttribute("role", "menu");
    cols.setAttribute("aria-label", t("draw.chrome.drawer.title"));
    for (const colonna of distribuisci(gruppi, n)) {
      const col = document.createElement("div");
      col.className = "svz-col";
      for (const { famiglia, strumenti } of colonna) {
        const fam = document.createElement("div");
        fam.className = "svz-fam";
        fam.dataset.famiglia = famiglia.id;
        fam.setAttribute("role", "group");
        const sec = document.createElement("p");
        sec.className = "sec";
        sec.id = `draw-cassetto-${famiglia.id}`;
        const conto = document.createElement("span");
        conto.textContent = String(strumenti.length);
        sec.append(document.createTextNode(famiglia.nome), conto);
        fam.setAttribute("aria-labelledby", sec.id);
        fam.append(sec);
        for (const strumento of strumenti) {
          const button = document.createElement("button");
          button.type = "button";
          button.setAttribute("role", "menuitem");
          button.dataset.tool = strumento.id;
          if (strumento.id === options.corrente) {
            button.classList.add("svz-cur");
            button.setAttribute("aria-current", "true");
          }
          const svg = iconEl(strumento.icon);
          if (svg !== null) {
            svg.classList.add("ico");
            button.append(svg);
          }
          const nome = document.createElement("span");
          nome.textContent = strumento.nome;
          button.append(nome);
          if (strumento.keys !== "") {
            const kbd = document.createElement("kbd");
            kbd.textContent = strumento.keys;
            button.append(kbd);
          }
          button.addEventListener("click", () => {
            chiudi();
            options.scegli(strumento.id);
          });
          fam.append(button);
        }
        col.append(fam);
      }
      cols.append(col);
    }
  };

  sheet = openFloatingSheet({
    anchor: options.anchor,
    content: root,
    placement: "right",
    label: t("draw.chrome.drawer.title"),
    className: "draw-cassetto",
    lifetime,
  });
  input.addEventListener("input", dipingi);
  dipingi();
  input.focus({ preventScroll: true });
  return sheet;
}
