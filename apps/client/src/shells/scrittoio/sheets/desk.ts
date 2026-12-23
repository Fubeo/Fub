// La scrivania: ciò che offre un foglio vuoto.
//
// Quando un riquadro non ha linguette la vista ci scrive una frase e due gesti
// (`.pane-empty`). Qui quel vuoto diventa il posto da cui si ricomincia: i gesti
// per cominciare (nuova nota, nota del giorno, apri), le note da riprendere, le
// appuntate, e le bozze che aspettano una scelta.
//
// # Solo ciò che c'è già
//
// Nessun comando e nessun dato nuovo. I gesti sono comandi del registro
// (`allCommands`), avviati dalla strada di tutti (`startCommand`): uno che il
// registro non ha non compare. Le note recenti le ricorda `state/recent.ts`, le
// appuntate sono nell'organizzazione del vault, le bozze le dice l'indice
// (`drafts`) e le giudica `state/drafts.ts`. Un gruppo senza righe non c'è.
//
// # Il vuoto è della vista
//
// La vista rifà da capo il contenuto del riquadro vuoto a ogni ridisegno
// (`replaceChildren`), e un ridisegno arriva anche soltanto perché il riquadro
// ha preso il fuoco: basta entrarci con Tab, o premerci il mouse. La scrivania
// è quindi **un nodo solo**, che dopo ogni ridisegno torna al suo posto
// com'era, e si difende in due modi:
//
//   - chi era su una riga con la tastiera ritrova il fuoco sulla stessa riga;
//   - una pressione del mouse su un suo bottone non arriva al riquadro finché
//     non è diventata un clic. Un nodo staccato fra la pressione e il rilascio
//     perde il clic, e il primo gesto in un riquadro senza fuoco andrebbe a
//     vuoto. Il fuoco al riquadro lo dà il gesto stesso, prima di agire.
//
// I due gesti della vista restano nel DOM ma cedono il posto (`sheets.css`):
// rifatti a ogni giro, non hanno nessuna delle due difese.
//
// Il titolo resta quello della vista, ed è l'unico: i gruppi hanno un'etichetta,
// non un altro titolo.
//
// # Una risposta vecchia non scrive
//
// Le tre domande partono insieme e conta solo l'ultimo giro (`Race`): una
// risposta arrivata dopo che il vault è cambiato, o dopo lo smontaggio, non
// disegna niente. Senza una scrivania a schermo non si chiede niente.
import "./sheets.css";

import type { DraftInfo } from "../../../host/contract";
import { errorText } from "../../../host/errors";
import { existingDocuments, unsavedDrafts, vaultHealth } from "../../../host/query";
import { onLanguage, plural, t, type Key } from "../../../i18n/strings";
import { pageName } from "../../../rules/mirrored";
import { openDocument, openDocumentBeside } from "../../../state/document-controller";
import { documentSessions } from "../../../state/document-session";
import { CASE_KEY, caseOf, toRecover } from "../../../state/drafts";
import { focusPane, layout, openViewIn } from "../../../state/layout";
import { leaving } from "../../../state/leave-pane";
import { paletteHost } from "../../../state/palette-host";
import { existingRecentNotes } from "../../../state/recent";
import { on, state } from "../../../state/store";
import { identifier } from "../../../ui/a11y";
import { allCommands, displayBinding, type CommandEntry } from "../../../ui/commands";
import { iconEl, registerIcon } from "../../../ui/icons";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { noteFigure, followNoteFigures } from "../../../ui/note-figure";
import { notify } from "../../../ui/notify";
import { startCommand } from "../../../ui/palette";
import { primaryView } from "../../../ui/primary-views";
import { Race } from "../../../ui/race";
import { TEMPLATE_COMMAND } from "../launcher/sources";
import { paneIdOf, watchParts } from "./panes";

const NEW_NOTE = "shell.note.new";
const DAILY_NOTE = "note.daily";
const OPEN_NOTE = "shell.switcher";

/// Quante note da sistemare si elencano: la scrivania accenna, non fa il
/// rapporto della salute del vault.
const HEALTH = 5;

/// Quanti problemi si chiedono all'indice per trovare quelle note.
const HEALTH_WINDOW = 200;

/// Quante note da riprendere e quante appuntate nel foglio vuoto della cornice.
const RECENT = 5;
const PINNED = 4;

let deskIconReady = false;
export function ensureEmptyDeskIcon(): void {
  if (deskIconReady) return;
  deskIconReady = true;
  try {
    registerIcon("desk", ["M7.25 4.5h2.5a2.75 2.75 0 0 1 2.75 2.75v2.5a2.75 2.75 0 0 1-2.75 2.75h-2.5A2.75 2.75 0 0 1 4.5 9.75v-2.5A2.75 2.75 0 0 1 7.25 4.5z", "M16 4.5h1.75a1.75 1.75 0 0 1 1.75 1.75v1a1.75 1.75 0 0 1-1.75 1.75H16a1.75 1.75 0 0 1-1.75-1.75v-1A1.75 1.75 0 0 1 16 4.5z", "M15.5 12.5h1.25a2.75 2.75 0 0 1 2.75 2.75v1.5a2.75 2.75 0 0 1-2.75 2.75h-1.5a2.75 2.75 0 0 1-2.75-2.75v-1.25", "M6.25 15.5h2a1.75 1.75 0 0 1 1.75 1.75v.5a1.75 1.75 0 0 1-1.75 1.75h-2a1.75 1.75 0 0 1-1.75-1.75v-.5A1.75 1.75 0 0 1 6.25 15.5z"]);
  } catch {
    // Già registrata.
  }
}

/// I gesti per cominciare, nell'ordine in cui si leggono.
const ACTIONS: readonly { id: string; label: Key; icon: string; primary?: boolean }[] = [
  { id: NEW_NOTE, label: "scrivania.acts.new", icon: "compose", primary: true },
  { id: DAILY_NOTE, label: "scrivania.acts.daily", icon: "calendar" },
  { id: TEMPLATE_COMMAND, label: "scrivania.acts.template", icon: "template" },
  { id: OPEN_NOTE, label: "scrivania.acts.open", icon: "search" },
];

interface Facts {
  recent: string[];
  pinned: string[];
  drafts: DraftInfo[];
  /// Le note con collegamenti rotti, una riga ciascuna.
  health: { doc: string; note: string }[];
}

interface Desk {
  /// Il riquadro vuoto della vista a cui questa scrivania appartiene.
  part: HTMLElement;
  root: HTMLElement;
  /// La vita della scrivania: finisce col suo riquadro.
  own: Lifetime;
  /// La vita di ciò che è disegnato adesso: si chiude a ogni ridisegno.
  life: Lifetime | null;
  /// Che cosa è disegnato: non si rifà ciò che non è cambiato.
  drawn: string | null;
  /// La riga che ha il fuoco, per ridarglielo quando la vista stacca il nodo.
  held: string | null;
  /// Il mouse è premuto su un bottone e non è ancora stato rilasciato.
  pressing: boolean;
}

const NONE: Facts = { recent: [], pinned: [], drafts: [], health: [] };

/// La cartella di una nota, per distinguere due note con lo stesso nome.
function folderOf(doc: string): string {
  const slash = doc.lastIndexOf("/");
  return slash === -1 ? "" : doc.slice(0, slash);
}

/// Le note con collegamenti rotti, nell'ordine dell'indice, con la frase che
/// dice quanti e, se è uno solo, dove puntava.
async function brokenLinks(): Promise<Facts["health"]> {
  const found = await vaultHealth("broken_links", { offset: 0, limit: HEALTH_WINDOW });
  const byDoc = new Map<string, string[]>();
  for (const issue of found.items) {
    const list = byDoc.get(issue.doc) ?? [];
    list.push(issue.detail ?? "");
    byDoc.set(issue.doc, list);
  }
  return [...byDoc]
    .slice(0, HEALTH)
    .map(([doc, targets]) => ({
      doc,
      note:
        targets.length === 1 && targets[0] !== ""
          ? t("sheet.desk.health_one", { dest: targets[0]! })
          : plural(targets.length, "sheet.desk.health_many.one", "sheet.desk.health_many"),
    }));
}

export function mountDesk(lifetime: Lifetime): void {
  const desks = new Map<HTMLElement, Desk>();
  const race = new Race();
  let facts: Facts = NONE;
  let asked = false;

  const command = (id: string): CommandEntry | null =>
    allCommands().find((entry) => entry.id === id) ?? null;

  const shown = (): Desk[] => [...desks.values()].filter((desk) => !desk.part.hidden && desk.root.isConnected);

  const keyOf = (node: EventTarget | null): string | null =>
    node instanceof Element ? node.closest<HTMLElement>("[data-key]")?.dataset.key ?? null : null;
  const byKey = (desk: Desk, key: string): HTMLElement | null =>
    [...desk.root.querySelectorAll<HTMLElement>("[data-key]")].find((each) => each.dataset.key === key) ?? null;
  const focusLost = (): boolean =>
    document.activeElement === null || document.activeElement === document.body;

  /// Porta il fuoco sul riquadro della scrivania prima di agire: ogni gesto
  /// della shell lavora sul riquadro col fuoco.
  const here = (desk: Desk): boolean => {
    const pane = paneIdOf(desk.part);
    if (pane === null || lifetime.closed) return false;
    focusPane(pane);
    return true;
  };

  const run = (desk: Desk, id: string): void => {
    const entry = command(id);
    if (!entry || !here(desk)) return;
    startCommand(entry, paletteHost);
  };

  const open = (desk: Desk, doc: string, beside = false): void => {
    if (!here(desk)) return;
    const call = beside ? openDocumentBeside(doc, "row") : openDocument(doc);
    call.catch((error: unknown) => {
      if (!lifetime.closed) notify(t("preview.open_failed", { page: doc, reason: errorText(error) }), "guasto");
    });
  };

  // --- il disegno -----------------------------------------------------------

  const formatTodayEyebrow = (): string => {
    const now = new Date();
    const dow = (now.getDay() + 6) % 7;
    const dayName = t(`calendario.giorno.${dow}` as Key);
    const monthName = t(`calendario.mese.${now.getMonth() + 1}` as Key);
    const cap = dayName ? dayName.charAt(0).toUpperCase() + dayName.slice(1) : dayName;
    return `${cap} ${now.getDate()} ${monthName}`;
  };

  const actions = (): { id: string; label: string; icon: string; primary: boolean; chord: string | null }[] => {
    const found: { id: string; label: string; icon: string; primary: boolean; chord: string | null }[] = [];
    for (const action of ACTIONS) {
      const entry = command(action.id);
      if (!entry) continue;
      found.push({
        id: action.id,
        label: t(action.label),
        icon: action.icon,
        primary: Boolean(action.primary),
        // La scorciatoia la dice solo «Apri una nota», come nel prototipo (`deskActs`).
        chord: action.id === OPEN_NOTE ? displayBinding(entry.binding ?? null) : null,
      });
    }
    return found;
  };

  const row = (desk: Desk, life: Lifetime, kind: string, doc: string, note: string): HTMLElement => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "d-row";
    button.dataset.key = `${kind}:${doc}`;
    const name = document.createElement("span");
    name.className = "d-name";
    name.textContent = pageName(doc);
    button.append(noteFigure(doc), name);
    if (note !== "") {
      const more = document.createElement("small");
      more.textContent = note;
      button.append(more);
    }
    life.listen(button, "click", (event) => open(desk, doc, event.ctrlKey || event.metaKey));
    return button;
  };

  const group = (kind: string, label: string, rows: HTMLElement[]): HTMLElement | null => {
    if (rows.length === 0) return null;
    const box = document.createElement("section");
    box.className = "e-group";
    box.dataset.kind = kind;
    const heading = document.createElement("h2");
    heading.id = identifier("sheet-desk-label");
    heading.textContent = label;
    box.setAttribute("aria-labelledby", heading.id);
    box.append(heading, ...rows);
    return box;
  };

  const paint = (desk: Desk): void => {
    ensureEmptyDeskIcon();
    const gestures = actions();
    const drafts = facts.drafts.map((draft) => ({ doc: draft.doc, note: t(CASE_KEY[caseOf(draft)]) }));
    const hasDeskView = Boolean(primaryView("desk"));
    const eyebrowText = formatTodayEyebrow();
    const signature = JSON.stringify([
      eyebrowText,
      gestures,
      hasDeskView,
      t("scrivania.sheet_empty.title"),
      t("scrivania.acts.group"),
      t("scrivania.sheet_empty.drafts"),
      t("scrivania.sheet_empty.recent"),
      t("scrivania.sheet_empty.pinned"),
      t("scrivania.sheet_empty.health"),
      t("scrivania.sheet_empty.open_desk"),
      facts.health,
      facts.recent,
      facts.pinned,
      drafts,
    ]);
    if (desk.drawn === signature) return;
    desk.drawn = signature;

    const inside = desk.root.contains(document.activeElement);
    const key = inside ? keyOf(document.activeElement) : null;
    desk.life?.close();
    const life = openLifetime();
    desk.life = life;

    const scroller = document.createElement("div");
    scroller.className = "d-scroll";
    const page = document.createElement("article");
    page.className = "e-page";
    page.dataset.flip = "";

    const eyebrow = document.createElement("p");
    eyebrow.className = "d-eyebrow";
    eyebrow.textContent = eyebrowText;

    const titleEl = document.createElement("h1");
    titleEl.className = "e-title";
    titleEl.textContent = t("scrivania.sheet_empty.title");
    page.append(eyebrow, titleEl);

    if (gestures.length > 0) {
      const bar = document.createElement("div");
      bar.className = "d-acts";
      bar.setAttribute("role", "group");
      bar.setAttribute("aria-label", t("scrivania.acts.group"));
      for (const gesture of gestures) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = gesture.primary ? "d-act primary" : "d-act";
        button.dataset.key = `command:${gesture.id}`;
        button.append(iconEl(gesture.icon) ?? "", document.createTextNode(gesture.label));
        if (gesture.chord) {
          const kbd = document.createElement("kbd");
          kbd.textContent = gesture.chord;
          button.append(kbd);
        }
        life.listen(button, "click", () => run(desk, gesture.id));
        bar.append(button);
      }
      page.append(bar);
    }

    const groups = [
      group(
        "draft",
        t("scrivania.sheet_empty.drafts"),
        drafts.map((draft) => row(desk, life, "draft", draft.doc, draft.note)),
      ),
      group(
        "recent",
        t("scrivania.sheet_empty.recent"),
        facts.recent.map((doc) => row(desk, life, "recent", doc, folderOf(doc) || t("scrivania.vault"))),
      ),
      group(
        "pinned",
        t("scrivania.sheet_empty.pinned"),
        facts.pinned.map((doc) => row(desk, life, "pinned", doc, folderOf(doc) || t("scrivania.vault"))),
      ),
      group(
        "health",
        t("scrivania.sheet_empty.health"),
        facts.health.map((issue) => row(desk, life, "health", issue.doc, issue.note)),
      ),
    ].filter((each): each is HTMLElement => each !== null);

    if (groups.length > 0) {
      const shelf = document.createElement("div");
      shelf.className = "e-groups";
      shelf.append(...groups);
      page.append(shelf);
    }

    if (hasDeskView) {
      const openDeskBtn = document.createElement("button");
      openDeskBtn.type = "button";
      openDeskBtn.className = "d-link e-desk";
      openDeskBtn.dataset.key = "view:desk";
      openDeskBtn.append(iconEl("desk") ?? "", document.createTextNode(t("scrivania.sheet_empty.open_desk")));
      life.listen(openDeskBtn, "click", () => {
        if (!here(desk)) return;
        const paneId = paneIdOf(desk.part);
        if (paneId) void leaving((l) => openViewIn(paneId, "desk", l));
      });
      page.append(openDeskBtn);
    }

    scroller.append(page);
    desk.root.replaceChildren(scroller);
    if (desk.root.hidden) desk.root.hidden = false;

    // Chi era dentro con la tastiera ci resta: sulla stessa riga se c'è ancora,
    // altrimenti sulla prima cosa che si può premere.
    if (inside) {
      const next = (key ? byKey(desk, key) : null) ?? desk.root.querySelector<HTMLElement>("button");
      next?.focus({ preventScroll: true });
    }
  };

  // --- i dati ---------------------------------------------------------------

  const load = async (): Promise<void> => {
    asked = false;
    if (lifetime.closed || shown().length === 0) return;
    const vault = state.vaultRoot;
    const pinned = [...state.meta.pinned];
    await race.last(async (expected) => {
      const [recent, existing, drafts, health] = await expected(
        Promise.all([
          existingRecentNotes().catch((): string[] => []),
          existingDocuments(pinned).catch(() => new Set<string>()),
          unsavedDrafts().catch((): DraftInfo[] => []),
          // Un indice che non risponde non è un vault sano né uno malato: il
          // gruppo semplicemente non c'è.
          brokenLinks().catch((): Facts["health"] => []),
        ]),
      );
      if (lifetime.closed || state.vaultRoot !== vault) return;
      facts = {
        recent: recent.slice(0, RECENT),
        pinned: pinned.filter((doc) => existing.has(doc)).slice(0, PINNED),
        // Una bozza si recupera aprendo la sua nota: lì il testo è già rientrato
        // nel buffer (`recoverDrafts`), ed è per questo che il buffer è sporco.
        // Una bozza che non è rientrata non ha niente da mostrare aprendola.
        drafts: toRecover(drafts).filter((draft) => documentSessions.get(draft.doc)?.dirty === true),
        health,
      };
      for (const desk of shown()) paint(desk);
    });
  };

  /// Chiede i dati una volta sola per giro di segnali.
  const ask = (): void => {
    if (asked || lifetime.closed) return;
    asked = true;
    void Promise.resolve().then(load);
  };

  // --- il posto nella vista -------------------------------------------------

  const title = (part: HTMLElement): void => {
    const heading = part.querySelector<HTMLElement>(":scope > .pane-empty-title");
    if (!heading) return;
    if (heading.getAttribute("role") !== "heading") heading.setAttribute("role", "heading");
    if (heading.getAttribute("aria-level") !== "2") heading.setAttribute("aria-level", "2");
  };

  const make = (part: HTMLElement): Desk => {
    const root = document.createElement("div");
    root.className = "sheet-desk desk-view empty";
    const own = openLifetime();
    const desk: Desk = { part, root, own, life: null, drawn: null, held: null, pressing: false };
    // Il riquadro prende il fuoco appena lo si tocca, e ridisegna il vuoto:
    // finché il mouse è giù su un bottone, non deve saperlo.
    own.listen(root, "mousedown", (event) => {
      if (!(event.target instanceof Element) || !event.target.closest("button")) return;
      desk.pressing = true;
      event.stopPropagation();
    });
    own.listen(root, "focusin", (event) => {
      desk.held = keyOf(event.target);
      if (desk.pressing) event.stopPropagation();
    });
    // Il fuoco che se ne va perché la vista sta staccando il nodo non è un
    // addio. Nel momento dell'evento i due casi sono uguali (il nodo è ancora
    // nel documento): si distinguono un attimo dopo, quando il nodo staccato
    // non c'è più e quello lasciato per davvero è ancora al suo posto.
    own.listen(root, "focusout", () => {
      void Promise.resolve().then(() => {
        if (root.isConnected && !root.contains(document.activeElement)) desk.held = null;
      });
    });
    // Le frecce scorrono tutto ciò che si può premere, dall'alto in basso.
    own.listen(root, "keydown", (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const buttons = [...root.querySelectorAll<HTMLElement>("button")];
      const at = buttons.indexOf(event.target as HTMLElement);
      if (at === -1) return;
      const to =
        event.key === "ArrowDown" ? at + 1
        : event.key === "ArrowUp" ? at - 1
        : event.key === "Home" ? 0
        : event.key === "End" ? buttons.length - 1
        : -1;
      if (to < 0 || to >= buttons.length || to === at) return;
      event.preventDefault();
      buttons[to]!.focus({ preventScroll: true });
    });
    followNoteFigures(root, own);
    desks.set(part, desk);
    return desk;
  };

  const drop = (desk: Desk): void => {
    desks.delete(desk.part);
    desk.life?.close();
    desk.own.close();
    desk.root.remove();
  };

  const react = (part: HTMLElement): void => {
    for (const desk of [...desks.values()]) if (!desk.part.isConnected) drop(desk);
    // Un riquadro tolto dal layout può ancora mutare (gli si toglie la sua
    // scrivania, appunto): non è più un posto in cui rimetterla.
    if (!part.isConnected || part.hidden) return;
    const desk = desks.get(part) ?? make(part);
    title(part);
    const back = desk.root.parentElement !== part;
    if (back || part.lastElementChild !== desk.root) part.append(desk.root);
    paint(desk);
    if (back) {
      // La vista ha rifatto il vuoto: la scrivania è tornata, e con lei il
      // fuoco di chi c'era dentro — se il riquadro è ancora quello col fuoco:
      // a chi sta andando in un altro riquadro non lo si riprende.
      if (desk.held !== null && focusLost() && layout.focus === paneIdOf(part)) {
        byKey(desk, desk.held)?.focus({ preventScroll: true });
      }
      // I dati possono essere invecchiati.
      ask();
    }
  };

  const watch = watchParts(
    lifetime,
    ".pane-empty",
    { childList: true, attributes: true, attributeFilter: ["hidden"] },
    react,
  );
  if (!watch) return;

  const repaint = (): void => {
    for (const desk of shown()) paint(desk);
  };

  // Il rilascio chiude la pressione ovunque avvenga, anche fuori dal bottone.
  lifetime.listen(
    window,
    "mouseup",
    () => {
      for (const desk of desks.values()) desk.pressing = false;
    },
    { capture: true },
  );

  lifetime.add(on("active-doc", ask));
  lifetime.add(on("documents", ask));
  lifetime.add(on("organization", ask));
  lifetime.add(on("commands", repaint));
  lifetime.add(
    on("vault", () => {
      // Le righe di un altro vault non restano a schermo nemmeno un momento.
      race.cancel();
      facts = NONE;
      repaint();
      ask();
    }),
  );
  /// Una bozza elencata che viene salvata non è più da recuperare.
  const settled = (event: { kind: string; id: string }): void => {
    if (event.kind === "saved" && facts.drafts.some((draft) => draft.doc === event.id)) ask();
  };
  lifetime.add(documentSessions.subscribe(settled));
  lifetime.add(onLanguage(repaint));

  lifetime.add(() => {
    race.cancel();
    for (const desk of [...desks.values()]) drop(desk);
    for (const part of watch.parts()) {
      const heading = part.querySelector<HTMLElement>(":scope > .pane-empty-title");
      heading?.removeAttribute("role");
      heading?.removeAttribute("aria-level");
    }
  });
}
