// La banda di stato: a sinistra ciò che sta succedendo al vault, a destra la
// modalità del foglio a fuoco (un bottone che apre la scelta) e lo zoom. Fra
// le due, le view che dichiarano `ViewSurface::StatusBar` (le monta
// `ui/views.ts` in `#views-status`).
//
// Ogni voce si vede solo quando ha qualcosa da dire: una banda che ripete
// «tutto bene» in sei modi è rumore.
//
// Il documento a fuoco può portare le sue voci (`EditorSurface.status`: il
// foglio, le parole, la lingua). Se conta lui le parole, il conteggio della
// view dichiarata si fa da parte: lo stesso numero da due fonti non si dice.
//
// Con due o più celle numeriche scelte (una tabella della nota, una Base) la
// banda dice la somma al posto del conto delle parole (`selection-sum.ts`):
// la superficie a fuoco dà le celle (`EditorSurface.cellSelection`), il conto
// si fa qui.
//
// Al centro la riga dei suggerimenti (`hints-row.ts`): i tasti utili per ciò
// che fa chi ha il fuoco.
//
// «Si scrive», lo stato normale del documento a fuoco, lo dice la banda a voce
// bassa, subito prima della modalità; premuto apre la spiegazione del chip
// della testata (`panels/standing.ts`). Gli altri stati restano nel chip.
import type { SurfaceCellSelectionSource, SurfacePaperFit, SurfaceStanding, SurfaceStatus, SurfaceWorkspace } from "../../../editors/core/registry";
import type { JobProgress } from "../../../host/contract";
import { activeJobs, settings, vaultStatus } from "../../../host/query";
import { onLanguage, resolvedLanguage, t } from "../../../i18n/strings";
import { INDEX_JOB } from "../../../ui/shell-ids.generated";
import { paneOf } from "../../../state/document-controller";
import { documentSessions } from "../../../state/document-session";
import { saveStateKey, type SaveState } from "../../../state/saving";
import { onEvent } from "../../../state/kernel";
import { activeTab, layout } from "../../../state/layout";
import { emit, on, state } from "../../../state/store";
import { zoomBy } from "../../../state/zoom";
import { keepFocusOnPress } from "../../../kit/keep-focus";
import type { Lifetime } from "../../../ui/lifetime";
import { closeContextMenu, showContextMenu } from "../../../ui/menu";
import { Race } from "../../../ui/race";
import { setTooltip } from "../../../ui/tooltip";
import { animate, DURATION, prepareExit } from "../../../moto";
import { byId, follow } from "./dom";
import { mountHintsRow } from "./hints-row";
import { BandSum, summarizeSelection } from "./selection-sum";
import { drawWorkspaceButton, workspaceMenuItems } from "./workspace-button";

/// Il colore del pallino del salvataggio: verde a riposo, accento mentre
/// aspetta o scrive, avviso quando c'è da fare qualcosa.
const SAVING_TONE = {
  salvato: "ok",
  non_salvato: "busy",
  in_corso: "busy",
  fallito: "warn",
  conflitto: "warn",
} as const satisfies Record<SaveState, string>;

/// Da quanto piccolo entra un segno che si accende: la molla elastica lo porta
/// oltre la misura, una volta, e lo posa.
const BEAT_SCALE = 0.8;

/// Scrive la voce solo dove cambia: ogni evento di una sessione (ogni tratto
/// della penna, ogni salvataggio) ridice il salvataggio, e una scrittura
/// uguale costerebbe lo stesso un ricalcolo della banda.
function show(el: HTMLElement | null, text: string, tone?: string): void {
  if (!el) return;
  const hidden = text === "";
  if (el.hidden !== hidden) el.hidden = hidden;
  if (el.textContent !== text) el.textContent = text;
  if (tone) {
    if (el.dataset.tone !== tone) el.dataset.tone = tone;
  } else if (el.dataset.tone !== undefined) delete el.dataset.tone;
}

/// La voce dell'indicizzazione: la frase e, quando il job sa quanti file ha
/// davanti, il conto e una barra (come la barra di stato di Obsidian). `show`
/// scrive solo testo; qui c'è anche la barra, che resta un figlio stabile così
/// un avanzamento sposta una larghezza e non rifà la voce.
function showIndexing(el: HTMLElement | null, progress: JobProgress | null): void {
  if (!el) return;
  const total = progress?.total ?? 0;
  if (!progress || total <= 0) {
    show(el, t("frame.status.indexing"), "busy");
    return;
  }
  const done = Math.min(progress.done, total);
  const fmt = new Intl.NumberFormat(resolvedLanguage());
  const text = t("frame.status.indexing_count", { done: fmt.format(done), total: fmt.format(total) });
  let label = el.querySelector<HTMLElement>(":scope > .status-index-text");
  let bar = el.querySelector<HTMLElement>(":scope > .status-progress");
  if (!label || !bar) {
    label = document.createElement("span");
    label.className = "status-index-text";
    bar = document.createElement("span");
    bar.className = "status-progress";
    bar.setAttribute("role", "progressbar");
    bar.setAttribute("aria-valuemin", "0");
    bar.append(document.createElement("span"));
    el.replaceChildren(label, bar);
  }
  if (el.hidden) el.hidden = false;
  if (el.dataset.tone !== "busy") el.dataset.tone = "busy";
  if (label.textContent !== text) label.textContent = text;
  bar.setAttribute("aria-label", t("frame.status.indexing"));
  bar.setAttribute("aria-valuemax", String(total));
  bar.setAttribute("aria-valuenow", String(done));
  bar.setAttribute("aria-valuetext", text);
  bar.style.setProperty("--status-progress", String(done / total));
}

/// Il bottone di «Si scrive», subito prima di `anchor`: il pallino e la parola.
/// Nasce nascosto; lo accende `drawStanding`.
function createStandingItem(anchor: HTMLElement): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.id = "status-standing";
  button.className = "status-item status-item--button status-standing";
  button.dataset.surfaceItem = "standing";
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-label", t("document.standing.name"));
  button.hidden = true;
  const mark = document.createElement("span");
  mark.className = "status-standing-mark";
  mark.setAttribute("aria-hidden", "true");
  const word = document.createElement("span");
  word.className = "status-standing-text";
  button.append(mark, word);
  anchor.before(button);
  return button;
}

export function mountStatusBand(lifetime: Lifetime): void {
  const band = byId("status-band");
  if (!band) return;
  const index = byId("status-index");
  const saving = byId("status-saving");
  const zoom = byId<HTMLButtonElement>("status-zoom");
  const fits = [
    { fit: "width", button: byId<HTMLButtonElement>("status-fit-width"), label: "frame.status.fit.width" },
    { fit: "page", button: byId<HTMLButtonElement>("status-fit-page"), label: "frame.status.fit.page" },
  ] as const;

  // Il nome del vault non si ripete qui: lo dice già il chip nella barra del
  // titolo, che c'è sempre.
  // L'indice e la sorveglianza del disco: si dicono solo quando non sono a posto.
  // *Se* sta indicizzando lo dice lo stato del vault, o un job `vault.index`
  // vivo: lo apre l'apertura, e la sorveglianza del disco quando digerisce
  // molti file creati fuori da Fub a vault pronto. *Quanto* manca lo dice
  // quel job con i suoi `job_progress`: lo stato non porta numeri apposta,
  // perché due sorgenti per la stessa barra divergerebbero. `job_progress` non porta il nome del job, quindi l'id si
  // impara da `job_started` o, per una finestra arrivata dopo, dai lavori in
  // corso.
  const reads = new Race();
  const jobReads = new Race();
  lifetime.add(() => reads.cancel());
  lifetime.add(() => jobReads.cancel());
  let indexing = false;
  let indexJob: string | null = null;
  let indexProgress: JobProgress | null = null;
  // Una domanda sola in volo: il montaggio e il primo stato «sta
  // indicizzando» chiederebbero la stessa cosa due volte. Chi annulla la
  // domanda la dimentica, così la prossima parte.
  let asking: object | null = null;
  const stopAsking = (): void => {
    jobReads.cancel();
    asking = null;
  };
  const forgetJob = (): void => {
    stopAsking();
    indexJob = null;
    indexProgress = null;
  };
  const learnJob = (): void => {
    if (asking) return;
    const mine = {};
    asking = mine;
    void jobReads.last(async (expected) => {
      // La risposta si legge e la domanda si chiude nello stesso giro: tra le
      // due nessun «sta indicizzando» deve poterne far partire un'altra. Una
      // corsa scaduta la chiude chi l'ha annullata (`stopAsking`).
      const jobs = await expected(activeJobs().catch(() => null));
      if (asking === mine) asking = null;
      if (lifetime.closed || !jobs || indexJob) return;
      const job = jobs.find((row) => row.job === INDEX_JOB);
      if (!job) return;
      indexJob = job.id;
      indexProgress = job.progress;
      showIndexing(index, indexProgress);
    });
  };
  const drawIndex = (): void => {
    if (!state.vaultRoot) {
      // Una lettura partita col vault di prima non deve scrivere su questo vuoto.
      reads.cancel();
      forgetJob();
      indexing = false;
      show(index, "");
      return;
    }
    void reads.last(async (expected) => {
      const status = await expected(vaultStatus().catch(() => null));
      if (lifetime.closed) return;
      indexing = status?.indexing === "running";
      if (!status) show(index, "");
      else if (indexing || indexJob) {
        showIndexing(index, indexProgress);
        if (!indexJob) learnJob();
      } else if (!status.watching) show(index, t("frame.status.unwatched"), "warn");
      else show(index, "");
    });
  };
  drawIndex();
  // Il job può essere della sorveglianza del disco, a vault già pronto: si
  // cerca anche quando lo stato non dice «sta indicizzando».
  if (state.vaultRoot) learnJob();
  lifetime.add(on("vault", () => {
    forgetJob();
    drawIndex();
    if (state.vaultRoot) learnJob();
  }));
  lifetime.add(on("documents", drawIndex));
  lifetime.add(onEvent("job_started", ({ id, job }) => {
    if (job !== INDEX_JOB || !state.vaultRoot) return;
    stopAsking();
    indexJob = id;
    indexProgress = null;
    showIndexing(index, null);
  }));
  lifetime.add(onEvent("job_progress", ({ id, progress }) => {
    if (id !== indexJob) return;
    indexProgress = progress;
    showIndexing(index, progress);
  }));
  lifetime.add(onEvent("job_done", ({ id }) => {
    if (id !== indexJob) return;
    forgetJob();
    drawIndex();
  }));

  // Il salvataggio di tutto ciò che è aperto, non solo del foglio a fuoco. Le
  // parole sono quelle della testata (`saveStateKey`), che dice lo stesso
  // fatto del documento a fuoco: «Non salvato» in alto e in basso, mai due
  // nomi per una cosa (UX-022, UX-041). A riposo «Tutto salvato», come il
  // prototipo: parla di tutti i documenti, non di uno.
  const drawSaving = (): void => {
    if (!state.vaultRoot) {
      show(saving, "");
      return;
    }
    const summary = documentSessions.saveSummary();
    if (summary.state === "salvato") {
      show(saving, t("frame.status.saved"), "ok");
      return;
    }
    const word = t(saveStateKey(summary.state));
    show(saving, summary.count > 1 ? t("frame.status.many", { state: word, count: summary.count }) : word, SAVING_TONE[summary.state]);
  };

  // Il documento a fuoco: la modalità, che è quella effettiva del controllore —
  // la ricordata dal riquadro, o la predefinita della superficie — col nome che
  // la superficie le dà. Una superficie con una modalità sola non ha niente da
  // dire. Parole e tempo di lettura li dichiara una view di stato
  // (`#views-status`): contarle anche qui sarebbe dirle due volte.
  // «Si scrive»: nasce qui, prima della modalità, e si vede solo quando il
  // documento a fuoco si scrive tutto. Il testo è quello del chip.
  const fitWidth = byId("status-fit-width");
  const standing = fitWidth?.parentElement ? createStandingItem(fitWidth) : null;
  if (standing) {
    lifetime.listen(standing, "click", () => emit("standing-open", standing));
    lifetime.add(() => standing.remove());
  }
  let heard: SurfaceStanding | null = null;
  let stopHearing: (() => void) | null = null;
  lifetime.add(() => stopHearing?.());
  function drawStanding(): void {
    if (!standing) return;
    const tab = state.vaultRoot ? activeTab() : null;
    const source = tab?.k === "doc" ? paneOf(layout.focus)?.surface?.standing ?? null : null;
    if (source !== heard) {
      stopHearing?.();
      heard = source;
      stopHearing = source?.subscribe(drawStanding) ?? null;
    }
    const now = source?.current() ?? null;
    standing.hidden = now?.kind !== "writes";
    if (!now || standing.hidden) return;
    const word = standing.querySelector<HTMLElement>(":scope > .status-standing-text")!;
    if (word.textContent !== now.text) word.textContent = now.text;
    standing.setAttribute("aria-label", t("document.standing.label", { state: now.text }));
    setTooltip(standing, now.title);
  }
  // Lo spazio di lavoro del disegno a fuoco (T7). Il bottone si apre col clic e
  // con la freccia su, come la modalità; chi ascolta lo spazio si ridisegna da
  // sé, e cambiando superficie si smette di ascoltare la vecchia.
  const workspaceButton = byId<HTMLButtonElement>("status-workspace");
  let workspaceMenuFor: string | null = null;
  let heardWorkspace: SurfaceWorkspace | null = null;
  let stopHearingWorkspace: (() => void) | null = null;
  lifetime.add(() => stopHearingWorkspace?.());
  const focusedWorkspace = (): SurfaceWorkspace | null => {
    const tab = state.vaultRoot ? activeTab() : null;
    return tab?.k === "doc" ? paneOf(layout.focus)?.surface?.workspace ?? null : null;
  };
  function drawWorkspaceItem(): void {
    const source = focusedWorkspace();
    if (source !== heardWorkspace) {
      stopHearingWorkspace?.();
      heardWorkspace = source;
      stopHearingWorkspace = source?.subscribe(drawWorkspaceItem) ?? null;
    }
    if (workspaceButton) drawWorkspaceButton(workspaceButton, source);
    if (workspaceMenuFor !== null && !paneOf(workspaceMenuFor)) closeContextMenu();
  }
  const openWorkspaceMenu = (): void => {
    const source = focusedWorkspace();
    if (!workspaceButton || !source || workspaceButton.hidden) return;
    const paneId = layout.focus;
    workspaceMenuFor = paneId;
    workspaceButton.setAttribute("aria-expanded", "true");
    showContextMenu(workspaceButton, workspaceMenuItems(source), {
      label: t("frame.workspace.open"),
      onClose: () => {
        workspaceMenuFor = null;
        workspaceButton.setAttribute("aria-expanded", "false");
        // Come la modalità: il fuoco torna al bottone, anche dove il clic non
        // glielo aveva dato.
        if (!lifetime.closed && workspaceButton.isConnected && !workspaceButton.hidden) workspaceButton.focus({ preventScroll: true });
      },
    });
  };
  if (workspaceButton) {
    lifetime.listen(workspaceButton, "click", openWorkspaceMenu);
    lifetime.listen(workspaceButton, "keydown", (event) => {
      if (event.key !== "ArrowUp" || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      openWorkspaceMenu();
    });
    lifetime.add(() => {
      if (workspaceMenuFor !== null) closeContextMenu();
    });
  }

  const drawMode = (): void => {
    drawWorkspaceItem();
    drawStanding();
    drawFit();
    drawSurface();
    drawSum();
  };
  // Le voci della superficie a fuoco, prima della modalità. Un elemento per
  // voce, che resta finché la voce c'è: il fuoco su un pulsante non si perde
  // a ogni battuta.
  const end = fitWidth?.parentElement ?? null;
  const items = new Map<string, HTMLElement>();
  let told: SurfaceStatus | null = null;
  let stopTelling: (() => void) | null = null;
  lifetime.add(() => {
    stopTelling?.();
    for (const el of items.values()) el.remove();
    items.clear();
  });
  const statusOf = () => {
    const tab = state.vaultRoot ? activeTab() : null;
    return tab?.k === "doc" ? paneOf(layout.focus)?.surface?.status ?? null : null;
  };
  // La superficie dice che le sue voci sono cambiate: il motore è arrivato, e
  // con lui può essere arrivata la figura della modalità, che un editor
  // registra quando si monta.
  function onStatus(): void {
    // Lo spazio di lavoro arriva con la superficie: se la superficie si monta
    // dopo l'ultimo giro della banda, il bottone si accende qui.
    drawWorkspaceItem();
    drawSurface();
  }
  function drawSurface(): void {
    const status = statusOf();
    // Un segno che si accende batte solo se il documento è lo stesso di prima:
    // passare a un documento che registra già non è un'accensione.
    const same = status !== null && status === told;
    if (status !== told) {
      stopTelling?.();
      told = status;
      stopTelling = status?.subscribe(onStatus) ?? null;
    }
    if (status?.counts) band!.dataset.surfaceCounts = "";
    else delete band!.dataset.surfaceCounts;
    const list = status?.items() ?? [];
    const beats: HTMLElement[] = [];
    const ids = new Set(list.map((item) => item.id));
    for (const [id, el] of items) {
      if (ids.has(id)) continue;
      // Il segno che si spegne nello stesso documento se ne va come immagine:
      // a metà del battito, l'immagine prosegue da dov'era.
      const ghost = same && el.dataset.beat !== undefined ? prepareExit(el) : null;
      el.remove();
      items.delete(id);
      ghost?.play({ duration: DURATION.state });
    }
    for (const item of list) {
      let el = items.get(item.id);
      const button = item.open !== undefined;
      if (!el || (el instanceof HTMLButtonElement) !== button) {
        el?.remove();
        el = document.createElement(button ? "button" : "span");
        el.className = button ? "status-item status-item--button" : "status-item";
        el.dataset.surfaceItem = item.id;
        if (el instanceof HTMLButtonElement) {
          el.type = "button";
          const id = item.id;
          el.addEventListener("click", () => statusOf()?.items().find((each) => each.id === id)?.open?.());
          // Una voce che agisce sul posto (lo zoom al 100%) lascia il fuoco al
          // documento; una che apre qualcosa lo dà a ciò che apre.
          keepFocusOnPress(el, { when: () => statusOf()?.items().find((each) => each.id === id)?.inPlace === true });
        }
        items.set(item.id, el);
        if (item.beat && same) beats.push(el);
      }
      if (item.beat) el.dataset.beat = "";
      else delete el.dataset.beat;
      if (el.textContent !== item.text) el.textContent = item.text;
      if (item.hint) setTooltip(el, item.hint);
    }
    // Al loro posto, prima di «Si scrive» e della modalità; un elemento che
    // c'è già non si sposta, che perderebbe il fuoco.
    let next: Element | null = standing ?? fitWidth;
    for (const item of [...list].reverse()) {
      const el = items.get(item.id)!;
      if (end && el.nextElementSibling !== next) end.insertBefore(el, next);
      next = el;
    }
    // Un battito solo, con la molla elastica: niente lampeggio.
    for (const el of beats) animate(el, { from: { scale: BEAT_SCALE }, spring: "elastic", whenReduced: "none", lifetime });
  }
  // La somma delle celle scelte, dove stanno le parole: subito dopo le view di
  // stato, che si fanno da parte finché la somma c'è.
  const sum = new BandSum(lifetime);
  const declared = byId("views-status");
  if (declared?.parentElement === band) declared.after(sum.element);
  else band.append(sum.element);
  sum.element.after(sum.voice);
  // La riga dei suggerimenti, al centro, fra la somma e il lato destro
  // (`hints-row.ts`): prende lo spazio che resta, e cede alla somma.
  mountHintsRow(lifetime, band, byId("status-end"));
  let counted: SurfaceCellSelectionSource | null = null;
  let stopCounting: (() => void) | null = null;
  lifetime.add(() => stopCounting?.());
  lifetime.add(() => delete band.dataset.selectionSum);
  function drawSum(): void {
    const tab = state.vaultRoot ? activeTab() : null;
    const source = tab?.k === "doc" ? paneOf(layout.focus)?.surface?.cellSelection ?? null : null;
    if (source !== counted) {
      stopCounting?.();
      counted = source;
      stopCounting = source?.subscribe(drawSum) ?? null;
    }
    // Un giro sui valori per cambio di selezione: la superficie avvisa solo
    // quando la selezione o le celle scelte cambiano, mai per battuta.
    const selection = source?.read() ?? null;
    const summary = selection ? summarizeSelection(selection) : null;
    sum.show(summary);
    if (summary) band!.dataset.selectionSum = "";
    else delete band!.dataset.selectionSum;
  }

  // L'adattamento della carta: soltanto dove la superficie lo offre adesso
  // (un documento in Pagina). Premuto, un altro clic torna alla carta vera.
  const fitOf = () => {
    const tab = state.vaultRoot ? activeTab() : null;
    return tab?.k === "doc" ? paneOf(layout.focus)?.surface?.paperFit ?? null : null;
  };
  // Il motore arriva dopo la superficie, e la modalità cambia: la superficie
  // a fuoco dice quando ridisegnare.
  let watched: SurfacePaperFit | null = null;
  let stopWatching: (() => void) | null = null;
  lifetime.add(() => stopWatching?.());
  const drawFit = (): void => {
    const paper = fitOf();
    if (paper !== watched) {
      stopWatching?.();
      watched = paper;
      stopWatching = paper?.subscribe(drawFit) ?? null;
    }
    const offers = paper?.offers() ?? [];
    for (const { fit, button, label } of fits) {
      if (!button) continue;
      button.hidden = !offers.includes(fit);
      button.textContent = t(label);
      button.setAttribute("aria-pressed", String(paper?.current() === fit));
      setTooltip(button, t("frame.status.fit.hint"));
    }
  };
  for (const { fit, button } of fits) {
    if (!button) continue;
    // Adattare la carta è un comando sul posto: il fuoco resta al documento.
    keepFocusOnPress(button, { lifetime });
    lifetime.listen(button, "click", () => {
      const paper = fitOf();
      if (!paper) return;
      paper.set(paper.current() === fit ? null : fit);
      drawFit();
    });
  }
  const drawDocument = (): void => {
    drawMode();
    drawSaving();
  };
  drawDocument();
  lifetime.add(on("active-doc", drawDocument));
  lifetime.add(on("layout", drawDocument));
  lifetime.add(on("vault", drawDocument));
  lifetime.add(documentSessions.subscribe(() => drawSaving()));
  // La superficie si monta dopo che il layout ha già detto la sua: il
  // controllore scrive la modalità effettiva sul riquadro (`data-mode`) quando
  // c'è, e la banda la rilegge allora.
  const panes = byId("panes");
  if (panes) follow(lifetime, panes, drawMode, { attributes: ["data-mode"], subtree: true });

  // Lo zoom: si vede quando non è al 100%, e un clic ce lo riporta.
  let percent = 100;
  const zoomReads = new Race();
  lifetime.add(() => zoomReads.cancel());
  const drawZoom = (): void => {
    if (!zoom) return;
    zoom.hidden = percent === 100;
    zoom.textContent = `${percent}%`;
    zoom.setAttribute("aria-label", t("frame.status.zoom", { percent }));
    setTooltip(zoom, t("frame.status.zoom.hint"));
  };
  const readZoom = (): void => {
    void zoomReads.last(async (expected) => {
      const entries = await expected(settings().catch(() => null));
      if (lifetime.closed || !entries) return;
      const value = entries.find((entry) => entry.spec.key === "appearance.zoom")?.value;
      percent = Math.round((typeof value === "number" ? value : 1) * 100);
      drawZoom();
    });
  };
  readZoom();
  lifetime.add(onEvent("setting_changed", ({ key }) => {
    if (key === "appearance.zoom") readZoom();
  }));
  if (zoom) {
    lifetime.listen(zoom, "click", () => void zoomBy(0));
    // Lo zoom torna al 100% sul posto: chi scriveva continua a scrivere.
    keepFocusOnPress(zoom, { lifetime });
  }

  lifetime.add(
    onLanguage(() => {
      drawIndex();
      drawDocument();
      drawZoom();
    }),
  );
}
