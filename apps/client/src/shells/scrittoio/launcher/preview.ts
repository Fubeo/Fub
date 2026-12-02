// L'anteprima del lanciatore: la nota della riga attiva, resa accanto all'elenco.
// Per ciò che non è una nota (un comando, un blocco, un'etichetta) c'è un
// quadro: che cos'è, che cosa fa, il tasto o la sintassi. Il quadro lo compone
// chi monta (`launcher.ts`) coi dati della riga; qui c'è solo il disegno.
//
// La strada è quella delle altre anteprime della shell: la resa si chiede al
// canale dati (`render_preview`, la stessa proiezione della Lettura), passa
// dall'unico varco dell'HTML (`setSanitizedHtml`) e non tocca né sessioni né
// buffer. Non si usa la scheda di `state/preview.ts` perché quella è una sola
// per tutta la shell, e la contenderebbero il passaggio su un wikilink e
// `shell.preview.show`.
//
// È uno sguardo, non una regione: segue la riga attiva a ogni freccia, non si
// può raggiungere (il fuoco resta nel campo, Tab cambia modo) e ciò che dice
// la riga basta a scegliere. Per questo è inerte e fuori dall'albero
// dell'accessibilità: i collegamenti resi dentro non diventano fermate del Tab,
// e chi ascolta non sente una pagina che cambia sotto ogni freccia.
import { mediaKindOfId } from "../../../editors/media/media-types";
import { renderPreview } from "../../../host/query";
import { t } from "../../../i18n/strings";
import { modifiedFromEntries } from "../../../state/note-facts";
import { formatKindOf } from "../../../ui/format-kind";
import { iconEl } from "../../../ui/icons";
import { inlineProse } from "../../../ui/inline-prose";
import type { Lifetime } from "../../../ui/lifetime";
import { Race } from "../../../ui/race";
import { setSanitizedHtml } from "../../../ui/sanitize";
import { skeleton, SKELETON_DELAY_MS } from "../../../ui/skeleton";
import { relativeTime } from "../../../ui/when";

/// Quanto la riga attiva deve restare ferma prima che si chieda la sua resa
/// (ms): chi scorre l'elenco non fa partire una domanda per riga.
export const PREVIEW_DELAY_MS = 90;
/// Dopo quanto una resa che non arriva si dice (ms): attenua quella di prima,
/// o se non ce n'è una mostra lo scheletro di una pagina.
export const PREVIEW_SLOW_MS = SKELETON_DELAY_MS;
/// Le righe dello scheletro della pagina.
const SKELETON_LINES = 6;

export interface Preview {
  /// Il riquadro, da posare accanto all'elenco.
  readonly element: HTMLElement;
  /// La nota da mostrare; `null` svuota il riquadro. Chiedere quella che già
  /// si mostra, o che si sta aspettando, non fa niente.
  follow(doc: string | null): void;
  /// Il quadro di una riga che non è una nota (un comando, un blocco,
  /// un'etichetta); `null` lo toglie. Lo stesso `key` di quello che si vede
  /// non lo ridisegna.
  describe(card: PreviewCard | null): void;
}

/// Una riga dei dati sotto il quadro: l'icona e le parole, con un tasto
/// (`{ key }`) dove la frase lo nomina.
export interface PreviewFact {
  readonly icon: string;
  readonly parts: readonly (string | { readonly key: string })[];
}

/// Il quadro di ciò che non è una nota: un quadratino d'accento con l'icona
/// (o un segno scritto, come `#`), il nome, che cosa fa, e sotto i dati.
export interface PreviewCard {
  /// Chi è, per non ridisegnare lo stesso quadro a ogni freccia.
  readonly key: string;
  readonly icon?: string;
  readonly glyph?: string;
  readonly title: string;
  readonly text: string;
  readonly facts: readonly PreviewFact[];
}

/// Un file che non è un documento (un PDF, un'immagine, un audio): il canale
/// dati non ha una resa da dargli, e chiederla vorrebbe dire un guasto per
/// riga. Lo dice il riquadro, senza domanda.
function mediaFile(doc: string): boolean {
  return formatKindOf(doc) === null && mediaKindOfId(doc) !== "other";
}

/// La cartella di un documento, letta come una strada: «Progetti › Mostra».
/// Vuota per un documento in cima al vault.
export function folderOf(doc: string): string {
  return doc.split("/").filter(Boolean).slice(0, -1).join(" › ");
}

/// Una riga dei dati sotto il foglio: l'icona e le parole.
interface Fact {
  readonly row: HTMLElement;
  readonly words: HTMLElement;
}

/// Ciò che si vede e non è testo: una resa fatta solo di questo non è vuota.
const NOT_TEXT = "img, svg, video, audio, table, hr, canvas, iframe";

export function createPreview(lifetime: Lifetime): Preview {
  const element = document.createElement("div");
  element.className = "launcher-preview";
  element.setAttribute("aria-hidden", "true");
  element.setAttribute("inert", "");
  // La resa è quella della Lettura: stesse classi, stessi stili.
  const page = document.createElement("div");
  page.className = "launcher-preview-page markdown-rendered";
  const note = document.createElement("p");
  note.className = "launcher-preview-note";
  note.hidden = true;
  // La resa sta su un foglio rialzato dentro il riquadro: è una pagina vista
  // da lontano, non testo steso sul fondo. La frase sta fuori dal foglio.
  const sheet = document.createElement("div");
  sheet.className = "launcher-preview-sheet";
  sheet.append(page);
  /// Un foglio senza niente dentro non si vede (`launcher.css`): lo dice
  /// `data-empty`, scritto dopo ogni cambio della pagina e solo quando lo stato
  /// cambia. Non un `:has(> .launcher-preview-page:empty)`, che WebKit
  /// ricontrollerebbe a ogni testo cambiato nella finestra
  /// (`docs/product/performance-webview.md`).
  const mark = (): void => {
    const bare = page.firstChild === null;
    if (sheet.hasAttribute("data-empty") !== bare) sheet.toggleAttribute("data-empty", bare);
  };
  mark();
  // Sotto il foglio, i dati della nota: dove sta e quando è cambiata l'ultima
  // volta. La cartella si legge dal nome; la data si chiede all'anagrafe
  // della sua cartella (`modifiedFromEntries`, la stessa della riga dei dati
  // nell'editor), una volta per nota finché il lanciatore resta aperto.
  const meta = document.createElement("div");
  meta.className = "launcher-preview-meta";
  meta.hidden = true;
  const fact = (icon: string): Fact => {
    const row = document.createElement("div");
    row.className = "launcher-preview-fact";
    row.hidden = true;
    const glyph = iconEl(icon);
    if (glyph) row.append(glyph);
    const words = document.createElement("span");
    row.append(words);
    meta.append(row);
    return { row, words };
  };
  const place = fact("folder");
  const age = fact("clock");
  // Il quadro di ciò che non è una nota: il quadratino, il nome, che cosa fa,
  // e sotto i suoi dati (il tasto, la sintassi), nello stesso vestito di quelli
  // della nota. Si disegna intero a ogni riga nuova: sono pochi nodi.
  const card = document.createElement("div");
  card.className = "launcher-preview-card";
  card.hidden = true;
  const cardMeta = document.createElement("div");
  cardMeta.className = "launcher-preview-meta";
  cardMeta.hidden = true;
  let described: string | null = null;
  element.append(sheet, note, meta, card, cardMeta);
  /// Un dato vuoto non c'è, e senza dati non c'è la riga.
  const show = (line: Fact, words: string): void => {
    line.words.textContent = words;
    line.row.hidden = words === "";
    meta.hidden = place.row.hidden && age.row.hidden;
  };
  /// L'ultima modifica, per documento: quella già saputa non si richiede.
  /// `null` = l'anagrafe non ha la nota (o non ne ha il tempo). Un guasto non
  /// entra: quando la nota torna attiva si richiede.
  const modified = new Map<string, number | null>();
  const showModified = (when: number | null | undefined): void => {
    show(age, when == null ? "" : t("launcher.preview.modified", { when: relativeTime(when) }));
  };

  const race = new Race();
  // La data ha una gara sua: arriva quando arriva, non aspetta la resa e non
  // la fa aspettare. Una data superata da una riga più nuova non si scrive.
  const clock = new Race();
  let wanted: string | null = null;
  let delay: number | undefined;
  let slow: number | undefined;

  const settle = (): void => {
    window.clearTimeout(delay);
    window.clearTimeout(slow);
    delay = undefined;
    slow = undefined;
    element.removeAttribute("data-waiting");
  };
  const say = (words: string | null): void => {
    note.hidden = words === null;
    note.textContent = words ?? "";
  };

  const ask = (doc: string): void => {
    delay = undefined;
    // Nello stesso momento della resa, e solo per la nota che si mostra: le
    // righe passate sotto le frecce senza fermarsi non chiedono niente.
    if (!modified.has(doc)) {
      void clock.last(async (expected) => {
        const when = await expected(modifiedFromEntries(doc).then(
          (value) => ({ value }),
          () => null,
        ));
        if (when === null) return;
        modified.set(doc, when.value);
        showModified(when.value);
      });
    }
    slow = window.setTimeout(() => {
      element.setAttribute("data-waiting", "");
      if (page.childElementCount === 0) {
        say(null);
        page.append(skeleton(SKELETON_LINES));
        mark();
      }
    }, PREVIEW_SLOW_MS);
    // Una resa superata da una riga più nuova non arriva a disegnarsi; il
    // guasto diventa un valore prima del cancello, e passa dallo stesso.
    void race.last(async (expected) => {
      const outcome = await expected(
        renderPreview(doc).then(
          (rendered) => ({ html: rendered.html }),
          () => null,
        ),
      );
      settle();
      if (outcome === null) {
        page.replaceChildren();
        mark();
        say(t("launcher.preview.failed"));
        return;
      }
      setSanitizedHtml(page, outcome.html);
      mark();
      const empty = (page.textContent ?? "").trim() === "" && page.querySelector(NOT_TEXT) === null;
      say(empty ? t("launcher.preview.empty") : null);
    });
  };

  lifetime.add(() => {
    settle();
    race.cancel();
    clock.cancel();
  });

  const drawCard = (shown: PreviewCard): void => {
    const tile = document.createElement("span");
    tile.className = "launcher-preview-tile";
    const drawn = shown.icon ? iconEl(shown.icon) : null;
    if (drawn) tile.append(drawn);
    else tile.textContent = shown.glyph ?? "";
    const title = document.createElement("p");
    title.className = "launcher-preview-title";
    title.textContent = shown.title;
    card.replaceChildren(tile, title);
    if (shown.text) {
      const text = document.createElement("p");
      text.className = "launcher-preview-text";
      // Le descrizioni dei comandi segnano un termine con `**…**` o una
      // sintassi fra apici inversi: si vedono come grassetto e codice.
      text.append(...inlineProse(shown.text));
      card.append(text);
    }
    cardMeta.replaceChildren(...shown.facts.map((each) => {
      const row = document.createElement("div");
      row.className = "launcher-preview-fact";
      const glyph = iconEl(each.icon);
      if (glyph) row.append(glyph);
      const words = document.createElement("span");
      for (const part of each.parts) {
        if (typeof part === "string") {
          words.append(part);
          continue;
        }
        const key = document.createElement("kbd");
        key.className = "launcher-preview-key";
        key.textContent = part.key;
        words.append(key);
      }
      row.append(words);
      return row;
    }));
  };

  return {
    element,
    describe(shown) {
      if (lifetime.closed) return;
      const key = shown?.key ?? null;
      if (key === described) return;
      described = key;
      card.hidden = shown === null;
      cardMeta.hidden = shown === null || shown.facts.length === 0;
      if (shown === null) {
        card.replaceChildren();
        cardMeta.replaceChildren();
        return;
      }
      drawCard(shown);
    },
    follow(doc) {
      if (lifetime.closed || doc === wanted) return;
      wanted = doc;
      settle();
      race.cancel();
      clock.cancel();
      show(place, doc === null ? "" : folderOf(doc));
      showModified(doc === null ? null : modified.get(doc));
      if (doc === null || mediaFile(doc)) {
        page.replaceChildren();
        mark();
        say(doc === null ? null : t("launcher.preview.file"));
        return;
      }
      // Ciò che si vedeva resta finché arriva il resto: il riquadro non
      // lampeggia a ogni freccia.
      delay = window.setTimeout(() => ask(doc), PREVIEW_DELAY_MS);
    },
  };
}
