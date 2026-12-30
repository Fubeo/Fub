// Le view che il backend **dichiara**: scoprirle, ritagliargli un contenitore,
// disegnarle e rimandare le azioni al provider.
//
// È il punto in cui questa shell smette di sapere cosa esiste: nessun id
// cablato, nessun titolo scritto qui. Una view di plugin comparirà da sola, sulla
// superficie che dichiara, col titolo che dichiara — e i quattro ViewProvider
// ufficiali passano esattamente di qui, che è il modo in cui si scopre se il
// protocollo regge.
//
// **Quando** ridisegnare non si decide qui: una view dichiarata è un `Panel`
// come gli altri (`ui/panel-host.ts`), e la sua `refresh` è la stessa maschera
// che il `ViewSpec` porta. Questo file resta l'adattatore fra le due forme — un
// `ViewSpec` del contratto e un `Panel` della shell — più le due cose che dalla
// seduta 2 sono sue soltanto: **quale istanza** sta guardando (§2.3) e
// l'**invito a ridisegnare** che arriva da un provider (§2.5).
//
// # Le superfici che questa shell ospita, e quelle che no
//
// Il contratto ne nomina dieci (§2.2). Questa shell ne ospita **nove** — le tre
// sidebar/basso di prima, più barra di stato, ribbon, modale, la scheda di
// impostazioni (§11.1), l'**area principale** e, dalla scocca custom, il
// **menu applicativo** — e l'unica che dichiara **non ospitata** è il menu
// contestuale estendibile. Una view che lo chiede riceve un avviso che lo
// nomina, e dal §20.4 quell'avviso arriva a chi guarda lo schermo invece che a
// una console che nessuno apre.
//
// # `main` è ospitata, e in un modo diverso da tutte le altre
//
// Le altre otto hanno un contenitore in `index.html`: c'è, è uno, e una view
// che le dichiara ci finisce dentro da sola all'avvio. L'area principale no —
// di riquadri ce ne sono N, si dividono e si chiudono, e un riquadro non è un
// posto che si riempie da solo: è un posto in cui **qualcuno mette qualcosa**.
//
// Quindi una view di `main` non si monta all'avvio. Si dichiara e aspetta, e
// quando un riquadro apre la sua linguetta è `panels/document.ts` a chiedere che venga
// montata **lì**, con l'esemplare che è l'id del riquadro. È il punto in cui i
// due registri del §1.2 si incontrano, che `ui/panel-host.ts` diceva sarebbe
// arrivato con questa voce e non prima.
import { keepingScroll } from "./keep-scroll";
import { api } from "../host/ipc";
import { Race } from "./race";
import type { ActionRef, FieldValue, UiNode, ViewSpec, ViewSurface } from "../host/contract";
import { $ } from "./dom";
import { activatable, stableIdentifier, trapFocus } from "./a11y";
import { applyIntent } from "./intents";
import { mountTree, patchTree, unmountTree } from "./node";
import { onEvent } from "../state/kernel";
import { expectDocumentWrite, flushPendingSave } from "../state/document-session";
import { openVaultRoot, vaultArg } from "../state/store";
import { refreshPanel, registerPanel, unregisterPanel } from "./panel-host";
import { notify } from "./notify";
import { t } from "../i18n/strings";
import { iconEl } from "./icons";
import { enterSurface } from "./motion";
import { setTooltip } from "./tooltip";
import { tabIndexForKey } from "./tab-keys";
import { createInspectorBar, inspectorGroup, orderByGroup } from "./inspector-tabs";
import { openLifetime, type Lifetime, type Teardown } from "./lifetime";
import { primaryView, setPrimaryViews, setSidePanelViews } from "./primary-views";
import { setContextMenuViews } from "./context-views";
import { activeDoc } from "../state/layout";
import { on } from "../state/store";
import { pageName } from "../rules/mirrored";
import { embeddedViewsDiscovered, setEmbeddedViewHost } from "./embedded-views";
import { dropOffersChanged, offerDropTargets, type SurfaceDropDocument, type SurfaceDropOffer, type SurfaceRect } from "../editors/core/registry";
import { registerDeskRenderer } from "./desk";
import { registerHistoryTreeRenderer } from "./history-tree";
import { revealSidePanel } from "./side-panels";
import { isVersionPreviewOpen, versionPreviewPort } from "../state/document-controller-ports";
import { registerDeskBoardRenderer } from "./desk-board";
import { registerCalendarRenderer } from "./calendar";
import { platformSupports } from "../platform/capabilities";
import { buildMargin } from "./margin/render";

// I riquadri della Scrivania si trascinano e si spostano da tastiera: la riga
// di comandi che la view dichiara (`fub:desk-tile`) la disegna `ui/desk.ts`.
registerDeskRenderer();
// L'albero delle versioni nel pannello Cronologia (`fub:history-tree`, Piano 4 T9).
registerHistoryTreeRenderer({
  previewPort: () => versionPreviewPort(),
  onRevealHistory: () => {
    revealSidePanel("inspector");
    selectInspectorTab("history");
  },
});
// La Scrivania a due colonne della cornice (`fub:desk`) la disegna `ui/desk-board.ts`.
registerDeskBoardRenderer();
// Il calendario della cornice (`fub:calendar`) lo disegna `ui/calendar.ts`.
registerCalendarRenderer();

const viewsLeftEl = $("#views-left");
const viewsRightEl = $("#views-right");
const viewsBottomEl = $("#views-bottom");
let stagedStatusHost: HTMLElement | null = null;
const viewsStatusHost = (): HTMLElement | null => {
  const live =
    document.getElementById("views-status") ??
    document.querySelector<HTMLElement>("footer.pane-status .status-words");
  if (live) {
    if (stagedStatusHost && stagedStatusHost !== live) {
      while (stagedStatusHost.firstChild) live.append(stagedStatusHost.firstChild);
      stagedStatusHost = null;
    }
    return live;
  }
  if (!stagedStatusHost) {
    stagedStatusHost = document.createElement("span");
    stagedStatusHost.id = "views-status";
    stagedStatusHost.className = "status-words";
  }
  return stagedStatusHost;
};

/// Adotta nella riga di stato del riquadro (T11) eventuali viste `status_bar`
/// montate prima che `footer.pane-status` entrasse nel DOM.
export function adoptViewsStatusHost(target: HTMLElement): void {
  if (!stagedStatusHost || stagedStatusHost === target) return;
  while (stagedStatusHost.firstChild) target.append(stagedStatusHost.firstChild);
  stagedStatusHost = null;
}
const viewsRibbonEl = $("#views-ribbon");
const viewsModalEl = $("#views-modal");
const viewsSettingsEl = $("#views-settings");
const viewsMenuExtraEl = $("#app-menu-extra");

/// Un esemplare montato: dove disegnarlo, e con che identità e parametri
/// chiederlo al kernel.
interface Mounted {
  /// Quale view è, cioè l'id della `ViewSpec`. Non coincide più con la chiave
  /// della mappa: dalla §3.3 la stessa view può essere montata in due riquadri,
  /// e allora gli esemplari sono due e la view una.
  view: string;
  container: HTMLElement;
  instance: string;
  params: unknown;
  /// Epoch dell'istanza: cambia quando l'istanza viene smontata, così un
  /// risultato che ha attraversato un `await` non può riapparire sul suo
  /// contenitore se nel frattempo il pannello è stato ricreato.
  epoch: number;
  /// I ridisegni di questo pannello, di cui conta solo l'ultimo (0134). Sta
  /// dentro la `Montata` e non in una mappa accanto perché è **della stessa
  /// cosa**: quando la montata se ne va, i suoi giri in volo se ne vanno con
  /// lei, e non c'è una seconda mappa da ricordarsi di ripulire.
  race: Race;
  /// Il vault in cui la view è stata montata (FUB-001). Le sue letture e le sue
  /// azioni lo nominano: un'azione può scrivere, e senza il nome l'host la
  /// manderebbe al vault **corrente**, che cambia aprendone un altro mentre
  /// la view è ancora sullo schermo.
  vault: string | undefined;
  /// Un albero arrivato mentre la view era nascosta — la risposta a una
  /// richiesta partita quando si vedeva, o il `replace` di un'azione: lo
  /// disegna `drawOpenedTab` quando la view torna in vista, se nel frattempo
  /// non è invecchiata (`stale`).
  pending: UiNode | null;
  /// La view è invecchiata mentre nessuno la guardava (#518): un invito a
  /// ridisegnare arrivato a scheda chiusa, o a ispettore chiuso, non chiede
  /// niente al kernel e si segna qui. La view che torna in vista chiede
  /// l'albero una volta sola, anche dopo N inviti: è ciò che toglie le view
  /// nascoste dal lavoro di ogni salvataggio automatico.
  stale: boolean;
}

/// Le istanze montate, per **id di pannello**: il registro dei pannelli sa
/// **quando** ridisegnarle, questo sa **dove** e **quale**.
///
/// La chiave era l'id della view, ed era la stessa cosa finché di esemplari ce
/// n'era uno per view. Con l'area principale non lo è più — il grafo aperto in
/// due riquadri è un pannello per riquadro — quindi la chiave è quella del
/// pannello, e chi cerca «tutte le istanze di questa view» filtra su `view`.
/// Numero monotono delle istanze: non si riusa un'epoca fra due montaggi dello
/// stesso pannello, anche quando il contenitore DOM viene riutilizzato.
let mountedEpoch = 0;
const mounted = new Map<string, Mounted>();

/// Quanto resta l'annuncio di una scrittura dopo la risposta di un'azione di
/// view. L'evento della scrittura parte mentre il comando scrive, prima della
/// risposta, ma attraversa un altro canale: questa è l'attesa per lui. Oltre,
/// l'annuncio si ritira, perché l'azione forse non ha scritto niente (un
/// filtro, un'apertura) e un annuncio rimasto zittirebbe un cambio vero.
/// Uguale all'attesa di «Annulla» della Base (`editors/base/surface.ts`).
const VIEW_WRITE_GRACE_MS = 1500;

/// Annuncia alla sessione della nota a fuoco che un'azione di view sta per
/// riscriverla (`expectDocumentWrite`), e torna come ritirare l'annuncio.
/// La nota a fuoco è quella che l'ispettore segue: le sue view scrivono lì.
/// Il ritiro accorcia la scadenza dell'annuncio a `VIEW_WRITE_GRACE_MS`: la
/// scadenza la tiene la sessione, e qui non resta nessun timer da spegnere.
function announceViewWrite(): () => void {
  const doc = activeDoc();
  if (doc === null) return () => {};
  const withdraw = expectDocumentWrite(doc);
  return () => withdraw(VIEW_WRITE_GRACE_MS);
}

// # Le righe che nominano un posto di un documento
//
// Una riga d'albero la cui azione porta nel payload un documento e un
// intervallo (`{doc, start, end}`, byte UTF-8 della sorgente disegnata: il
// salto a un titolo della Struttura) nomina un posto di quel documento. La
// riga lo dice con tre attributi, e la shell la offre come posto dove far
// cadere un blocco portato fuori dalla colonna del testo (`offerDropTargets`
// di `editors/core/registry.ts`): l'editor decide che cosa fa il rilascio,
// qui si sa soltanto dove sta la riga e come si chiama.

/// Il posto che un'azione nomina, se il suo payload ne porta uno.
function placeOf(action: ActionRef | null): { doc: string; start: number; end: number } | null {
  const payload = action?.payload;
  if (!payload || typeof payload !== "object") return null;
  const { doc, start, end } = payload as Record<string, unknown>;
  const offset = (value: unknown): number | null => {
    const n = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
    return typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : null;
  };
  const from = offset(start);
  const to = offset(end);
  if (typeof doc !== "string" || doc === "" || from === null || to === null || to < from) return null;
  return { doc, start: from, end: to };
}

/// Le righe d'albero di `node`, in ordine di disegno (in profondità, prima il
/// padre): è l'ordine in cui `node.ts` mette i loro elementi.
function treeItemActions(node: UiNode, out: (ActionRef | null)[]): void {
  if (node.node === "tree_item") out.push(node.action);
  for (const value of Object.values(node)) {
    if (!Array.isArray(value)) continue;
    for (const child of value) {
      if (child && typeof child === "object" && typeof (child as { node?: unknown }).node === "string") {
        treeItemActions(child as UiNode, out);
      }
    }
  }
}

/// Scrive sulle righe d'albero disegnate da `node` dentro `root` il posto che
/// nominano. Se le righe nel DOM non sono quante quelle dell'albero (un
/// disegno che non si capisce) non segna niente: meglio nessun posto che uno
/// sbagliato.
function markPlaces(root: HTMLElement, node: UiNode): void {
  const actions: (ActionRef | null)[] = [];
  treeItemActions(node, actions);
  const items = [
    ...(root.matches(".ui-tree-item") ? [root] : []),
    ...Array.from(root.querySelectorAll<HTMLElement>(".ui-tree-item")),
  ];
  const rows = items.map((item) => item.querySelector<HTMLElement>(":scope > .ui-tree-label"));
  const fits = rows.length === actions.length;
  rows.forEach((row, i) => {
    if (!row) return;
    const place = fits ? placeOf(actions[i]!) : null;
    if (!place) {
      delete row.dataset.placeDoc;
      delete row.dataset.placeStart;
      delete row.dataset.placeEnd;
      delete row.dataset.dropHot;
      return;
    }
    row.dataset.placeDoc = place.doc;
    row.dataset.placeStart = String(place.start);
    row.dataset.placeEnd = String(place.end);
  });
  // Righe ridisegnate: un blocco già fuori dalla colonna rimisura i posti.
  dropOffersChanged();
}

/// La parte di `el` che si vede: il suo rettangolo tagliato da ogni antenato
/// che taglia ciò che sborda e dalla finestra. `null` se non se ne vede niente.
export function visibleRect(el: HTMLElement): SurfaceRect | null {
  const rect = el.getBoundingClientRect();
  let left = rect.left;
  let top = rect.top;
  let right = rect.right;
  let bottom = rect.bottom;
  for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
    if (up.hidden) return null;
    const style = getComputedStyle(up);
    if (style.overflowX === "visible" && style.overflowY === "visible") continue;
    const clip = up.getBoundingClientRect();
    left = Math.max(left, clip.left);
    top = Math.max(top, clip.top);
    right = Math.min(right, clip.right);
    bottom = Math.min(bottom, clip.bottom);
  }
  right = Math.min(right, window.innerWidth);
  bottom = Math.min(bottom, window.innerHeight);
  left = Math.max(left, 0);
  top = Math.max(top, 0);
  return right > left && bottom > top ? { left, top, right, bottom } : null;
}

/// I posti di `document` che le view montate mostrano adesso: soltanto quelle
/// montate nel suo stesso vault (FUB-001), perché lo stesso percorso in un
/// altro vault è un'altra nota.
function placesOn(document: SurfaceDropDocument): SurfaceDropOffer[] {
  const out: SurfaceDropOffer[] = [];
  for (const mountedView of mounted.values()) {
    const container = mountedView.container;
    if (!container.isConnected || mountedView.vault !== document.vault) continue;
    for (const row of Array.from(container.querySelectorAll<HTMLElement>(".ui-tree-label[data-place-doc]"))) {
      if (row.dataset.placeDoc !== document.documentId) continue;
      const rect = visibleRect(row);
      if (!rect) continue;
      out.push({
        kind: "place",
        document,
        span: { start: Number(row.dataset.placeStart), end: Number(row.dataset.placeEnd) },
        title: row.textContent?.trim() ?? "",
        rect,
        hover: (on) => {
          if (on) row.dataset.dropHot = "true";
          else delete row.dataset.dropHot;
        },
      });
    }
  }
  return out;
}

offerDropTargets({ offers: placesOn });

// Le view che dichiarano la superficie principale non sono montate: sono
// **disponibili**. Chi apre una linguetta di view le cerca in
// `primary-views.ts`, e il titolo che ne legge è quello che finisce sulla
// linguetta. Questo modulo ne riempie l'elenco a ogni giro di discovery.
export { primaryView, primaryViews } from "./primary-views";

/// L'id del pannello di una view montata in un riquadro.
///
/// Composto, e non l'id della view: due riquadri sullo stesso grafo sono due
/// pannelli, che invecchiano e si ridisegnano ognuno per conto suo.
function panePanel(view: string, pane: string): string {
  return `${view}@${pane}`;
}

/// Smonta un esemplare e invalida prima i suoi ridisegni in volo.
///
/// L'identità della `Mounted` è parte del contratto locale: il callback di un
/// render può conservare l'oggetto oltre la sua rimozione dalla mappa. Cancellare
/// la corsa prima di togliere il nodo chiude quel giro; il controllo identitario
/// in `renderDeclaredView` resta comunque necessario per la risposta che abbia
/// già oltrepassato il cancello della `Race`.
function unmountMounted(id: string, mountedView: Mounted): void {
  // Anche una chiamata ritardata deve invalidare il suo render; se però la
  // mappa contiene già un'altra istanza, non deve disiscriverla né svuotare il
  // contenitore che quella nuova istanza potrebbe avere riutilizzato.
  mountedView.race.cancel();
  mountedView.epoch++;
  if (mounted.get(id) !== mountedView) return;
  mounted.delete(id);
  unregisterPanel(id);
  unmountTree(mountedView.container);
  // Le sue righe non sono più posti: chi ne tiene di prima li rimisura.
  dropOffersChanged();
}

/// Monta (o rimonta) una view dichiarata dentro il riquadro `pane`.
///
/// **Idempotente**: chiamarla di nuovo sullo stesso contenitore ridisegna e
/// basta. È ciò che permette a chi disegna i riquadri di chiamarla a ogni giro
/// senza tenere il conto di cosa ha già montato — e ciò che rimette in piedi le
/// view dei riquadri dopo un cambio di vault, quando `mountDeclaredViews`
/// azzera tutto.
export async function mountViewInPane(
  view: string,
  pane: string,
  container: HTMLElement,
  params: unknown = null,
): Promise<void> {
  const spec = primaryView(view);
  if (!spec) return;
  const id = panePanel(view, pane);
  const already = mounted.get(id);
  if (!already || already.container !== container) {
    if (already) unmountMounted(id, already);
    // Quale view il contenitore mostra, come `.declared-view` nelle barre: la
    // pelle ci appende ciò che una view sola vuole (lo scorrere e il margine
    // della Scrivania).
    container.dataset.viewId = view;
    // L'esemplare **è il riquadro**: è la stessa identità che il `ViewContext`
    // porta di là dal confine (`pane`), quindi lo stato di vista di una view
    // aperta in due riquadri si separa esattamente dove l'utente vede due cose.
    mounted.set(id, {
      view,
      container,
      instance: pane,
      params,
      epoch: ++mountedEpoch,
      race: new Race(),
      vault: openVaultRoot(),
      pending: null,
      stale: false,
    });
    registerPanel({
      id,
      title: spec.title,
      placement: spec.surface,
      refresh: spec.refresh,
      // Chi il kernel dichiara invecchiato è la **view**; questo pannello è uno
      // dei suoi esemplari, e senza questa riga `stale-views` non lo troverebbe.
      view,
      render: () => renderDeclaredView(id),
    });
  } else if (already.params !== params) {
    already.race.cancel();
    already.epoch++;
    already.params = params;
  }
  await refreshPanel(id);
}

/// Il riquadro ha smesso di mostrare questa view.
export function unmountViewFromPane(view: string, pane: string): void {
  const id = panePanel(view, pane);
  const mountedView = mounted.get(id);
  if (!mountedView) return;
  unmountMounted(id, mountedView);
  if (mountedView.container.dataset.viewId === view) delete mountedView.container.dataset.viewId;
}

// Una view dell'area principale si monta anche dentro un documento (il recinto
// ```tasks```): l'esemplare è il recinto invece del riquadro, e il resto è lo
// stesso giro — ridisegno a maschera, azioni, corse. Vedi `embedded-views.ts`.
setEmbeddedViewHost({
  known: (view) => primaryView(view) !== undefined,
  mount: mountViewInPane,
  unmount: unmountViewFromPane,
});

/// La superficie di una view → il contenitore che la ospita, o `null` se questa
/// shell non ce l'ha ancora.
function surfaceContainer(surface: ViewSurface): HTMLElement | null {
  switch (surface) {
    case "left_sidebar":
      return viewsLeftEl;
    case "right_sidebar":
      return viewsRightEl;
    case "bottom":
      return viewsBottomEl;
    case "status_bar":
      return viewsStatusHost();
    case "ribbon":
      return viewsRibbonEl;
    case "modal":
      return viewsModalEl;
    // La scheda di impostazioni (§11.1): il pannello adesso c'è, e questa è la
    // sua area per le view dichiarate. Non è una scheda **per view** — quello
    // vuole il modello di layout (§1.2) — è la superficie che il contratto
    // nomina, ospitata dove ha senso.
    case "settings_tab":
      return viewsSettingsEl;
    // L'area principale è ospitata, ma non da qui: il suo contenitore è un
    // riquadro, e quale riquadro lo decide chi apre la tab. Vedi
    // `primary-views.ts` — `null` qui significa «non all'avvio», non
    // «non si può».
    case "main":
      return null;
    case "menu":
      return viewsMenuExtraEl;
    case "context_menu":
      return null;
  }
}

/// Perché una superficie non è ospitata. Sta scritto qui e non in un commento
/// perché è ciò che l'avviso dice a chi ha scritto la view: senza, il messaggio
/// sarebbe «non supportato», che non aiuta nessuno a capire cosa aspettare.
const NOT_HOSTED: Record<string, string> = {};

/// Scopre le view dal backend e le monta sulla superficie che dichiarano.
///
/// Si riparte da zero a ogni vault aperto: i provider registrati possono essere
/// altri, e una view rimasta nel registro sarebbe un pannello che chiede di
/// ridisegnarsi a un provider che non c'è più.
/// I rimontaggi, di cui conta solo l'ultimo: due aperture di vault ravvicinate
/// smontano e rimontano tutto due volte, e senza un padrone la prima
/// finirebbe di montare dentro un mondo che la seconda ha appena svuotato.
const mountRun = new Race();

/// Svuota ogni stato posseduto dalle view dichiarate.
///
/// Questo è anche il teardown della finestra: prima si fanno scadere le
/// risposte dei provider, poi si tolgono pannelli e alberi. `unmountTree`
/// percorre gli elementi custom e invoca i loro disposer, quindi nessun
/// renderer può restare vivo dopo la chiusura del parent.
function clearMountedViews(): void {
  mountRun.cancel();
  stopFollowing();
  selectTab = () => false;
  for (const [id, mountedView] of mounted) {
    unmountMounted(id, mountedView);
  }
  mounted.clear();
  setPrimaryViews([]);
  setSidePanelViews([]);
  setContextMenuViews([]);
  const statusHost = viewsStatusHost();
  for (const el of [
    viewsLeftEl,
    viewsRightEl,
    viewsBottomEl,
    statusHost,
    viewsModalEl,
    viewsSettingsEl,
    viewsMenuExtraEl,
  ]) {
    el?.replaceChildren();
  }
  // La rail non si svuota tutta: `#rail-shell` (le icone della shell) resta,
  // e si tolgono solo le view dichiarate che il giro precedente aveva
  // appoggiato dopo di lui.
  for (const viewBtn of viewsRibbonEl.querySelectorAll(".rail-btn-view")) {
    viewBtn.remove();
  }
  releaseModalTrap();
  viewsModalEl.removeAttribute("aria-labelledby");
  viewsBottomEl.hidden = true;
  if (statusHost) statusHost.hidden = true;
  viewsModalEl.hidden = true;
}

function registerParentTeardown(parent: Lifetime | undefined): void {
  if (!parent) return;
  // Registrarlo prima della query è importante: una chiusura mentre
  // `list_views` è in volo deve cancellare anche quella Race, non solo ciò che
  // è già comparso nel DOM.
  parent.add(clearMountedViews);
}

export async function mountDeclaredViews(parent?: Lifetime): Promise<void> {
  if (parent?.closed) return;
  registerParentTeardown(parent);

  // prima buttava giù tutto — pannelli, alberi, le due mappe, i sette
  // contenitori, il nome della superficie modale — e *poi* chiedeva l'elenco.
  // Se la domanda falliva, e basta un vault che si apre male o un kernel che si
  // sta riavviando, non c'era nessun `catch` da nessuna parte: la shell restava
  // vuota, `primaryViews()` tornava una lista vuota, e quindi nemmeno un
  // riquadro poteva più riaprire una view principale. Nessuna concorrenza,
  // nessun token: un solo rigetto, e non c'era niente da cui tornare indietro.
  //
  // Chiedere prima toglie il caso alla radice invece di ripararlo: se la
  // domanda non risponde, ciò che c'è sullo schermo è vecchio ma **vivo**, che
  // è la peggiore delle due cose che si possono avere e la migliore delle due
  // che si possono scegliere.
  const specs = await mountRun.last(
    async (expected) => await expected(api.listViews(...vaultArg(openVaultRoot()))),
  );
  // Il giro è scaduto: un rimontaggio più nuovo sta già lavorando, e questo non
  // deve smontare ciò che quello ha montato. Una finestra chiusa non può
  // adottare una risposta arrivata tardi: il suo DOM appartiene già al mondo
  // che si sta smontando.
  if (!specs || parent?.closed) return;

  // R08 lato view: `synchronize()` di `panels/document.ts` rimonta le view dei
  // riquadri con `mountViewInPane` (idempotente: stesso contenitore = solo
  // ridisegno). Qui restano vive le istanze di riquadro: smontare il loro
  // contenitore — che non è nostro — lascerebbe un pannello registrato senza
  // superficie e, al giro dopo, un canvas orfano. Si smonta solo ciò che questa
  // funzione ha montato (le superfici della shell); i riquadri seguono al
  // `synchronize()` che l'apertura chiama dopo. Le istanze di riquadro la cui
  // view non è più dichiarata (U42) si smontano invece qui: senza, resterebbero
  // pannelli che chiedono al kernel una view che non c'è.
  const freshIds = new Set(specs.filter((s) => s.surface === "main").map((s) => s.id));
  for (const [id, mountedView] of [...mounted]) {
    if (id.includes("@") && !freshIds.has(mountedView.view)) {
      unmountMounted(id, mountedView);
    } else if (!id.includes("@")) {
      unmountMounted(id, mountedView);
    }
  }
  const mains: ViewSpec[] = [];
  const lefts: ViewSpec[] = [];
  const contextSpecs: ViewSpec[] = [];
  const statusHost = viewsStatusHost();
  for (const el of [
    viewsLeftEl,
    viewsRightEl,
    viewsBottomEl,
    statusHost,
    viewsModalEl,
    viewsSettingsEl,
    viewsMenuExtraEl,
  ]) {
    el?.replaceChildren();
  }
  // La rail non si svuota tutta: `#rail-shell` (le icone della shell) resta,
  // e si tolgono solo le view dichiarate che il giro precedente aveva
  // appoggiato dopo di lui.
  for (const viewBtn of viewsRibbonEl.querySelectorAll(".rail-btn-view")) {
    viewBtn.remove();
  }
  // Il nome della superficie modale se ne va coi titoli che lo componevano: un
  // `aria-labelledby` che sopravvive a ciò a cui punta è la regola *riferimento
  // nel vuoto* del presidio, ed è il modo più silenzioso di perdere un nome —
  // l'attributo c'è, sembra a posto, e non nomina nessuno. Tolto lui, resta
  // l'`aria-label` di ripiego che `index.html` porta di suo.
  viewsModalEl.removeAttribute("aria-labelledby");

  // L'ordine fra le view di una stessa superficie lo dichiara la view (§2.6);
  // i pari merito restano nell'ordine di registrazione, che è ciò che
  // `sort` stabile garantisce.
  for (const spec of [...specs].sort((a, b) => a.order - b.order)) {
    // L'area principale si dichiara e aspetta un riquadro: non è un avviso, è
    // il suo modo di essere ospitata.
    if (spec.surface === "main") {
      mains.push(spec);
      continue;
    }
    // Il menu contestuale non ha un contenitore: le sue voci si chiedono alla
    // view a ogni apertura, col bersaglio del clic (`ui/context-views.ts`).
    if (spec.surface === "context_menu") {
      contextSpecs.push(spec);
      continue;
    }
    const host = surfaceContainer(spec.surface);
    if (!host) {
      notify(
        t("views.surface_missing", {
          view: spec.id,
          surface: spec.surface,
          reason: NOT_HOSTED[spec.surface] ?? "superficie sconosciuta",
        }),
        "info",
      );
      continue;
    }
    mountSpec(spec, host);
    if (spec.surface === "left_sidebar") lefts.push(spec);
  }

  setPrimaryViews(mains);
  setSidePanelViews(lefts);
  setContextMenuViews(contextSpecs);
  embeddedViewsDiscovered();

  viewsBottomEl.hidden = viewsBottomEl.childElementCount === 0;
  if (statusHost) statusHost.hidden = statusHost.childElementCount === 0;
  const modalWasHidden = viewsModalEl.hidden;
  viewsModalEl.hidden = viewsModalEl.childElementCount === 0;
  if (modalWasHidden && !viewsModalEl.hidden) enterSurface(viewsModalEl);
  // L'inspector a tab: per le view `right_sidebar` costruisce un tablist in
  // cima. Va dopo il montaggio, perché legge i pannelli già nati, e dopo i
  // pannelli del documento, che seguono le view.
  viewsRightEl.append(...surfacePanels);
  buildInspector();
  modalTrap(parent);
  await Promise.all([...mounted.keys()].map((id) => refreshPanel(id)));
}

/// Come si scioglie la trappola del fuoco della superficie modale.
let releaseModal: Teardown | null = null;

function releaseModalTrap(): void {
  const release = releaseModal;
  releaseModal = null;
  release?.();
}

/// Tiene il fuoco dentro `#views-modal` finché ci sta dentro qualcosa (§12.4).
///
/// La superficie modale non si «apre» e non si «chiude» come le altre modali
/// della shell: **esiste** finché una view dichiarata la occupa, e sparisce
/// quando nessuno la chiede più. Quindi la trappola segue lo stesso segnale che
/// decide se è visibile — `hidden` — invece di un `apri()`/`chiudi()` che qui
/// non esistono.
///
/// Escape la chiude togliendole ciò che contiene: è l'unica cosa che questa
/// shell possa fare senza inventarsi un modo per dire a un provider «l'utente
/// ha rinunciato», che è roba del contratto e non di questa voce. La view
/// ricompare al prossimo `mountDeclaredViews`, che è quanto basta perché
/// Escape non sia una via d'uscita definitiva da qualcosa che serviva.
function modalTrap(parent?: Lifetime): void {
  releaseModalTrap();
  if (viewsModalEl.hidden) return;
  const release = trapFocus(viewsModalEl, () => {
    viewsModalEl.hidden = true;
    releaseModalTrap();
  });
  releaseModal = release;
  // La trappola è una risorsa della finestra, non della singola risposta a
  // `list_views`: il parent la chiude anche quando la pagina viene smontata
  // senza un nuovo giro di discovery.
  parent?.add(() => {
    if (releaseModal === release) releaseModal = null;
    release();
  });
}

function mountSpec(spec: ViewSpec, host: HTMLElement): void {
  const panel = document.createElement("div");
  panel.className = "declared-view-panel";
  // L'id sta sul pannello, non solo sul contenitore interno: la rail e
  // l'inspector a tab lo cercano da qui (`dataset.viewId`). Senza, i bottoni
  // della rail non nascevano e i tab persistivano `view-0` invece dell'id vero.
  panel.dataset.viewId = spec.id;
  // Da che cosa invecchia: l'ispettore dice a chi guarda quale nota segue.
  if (spec.follows.length > 0) panel.dataset.follows = spec.follows.join(" ");
  panel.id = `view-panel-${spec.id.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
  const title = document.createElement("div");
  title.className = "panel-title";
  if (spec.icon) title.dataset.icon = spec.icon;
  title.textContent = spec.title;
  // Il titolo di un pannello è un titolo: darglielo mette le view dichiarate
  // nell'indice che un lettore di schermo costruisce per saltare da una
  // sezione all'altra. Senza, un pannello si trova solo scorrendolo tutto.
  title.setAttribute("role", "heading");
  title.setAttribute("aria-level", "2");
  const container = document.createElement("div");
  container.className = "declared-view";
  container.dataset.viewId = spec.id;
  // `open_by_default` decide come nasce; da lì in poi decide chi clicca — e
  // solo se la view si lascia chiudere.
  //
  // Chiuso è `hidden` sul contenuto, e non più una classe `collapsed` sul
  // pannello con una regola della pelle che la traduce in `display: none`.
  // Erano due scritture della stessa cosa e **divergevano**: aprire un
  // pannello dalla rail (`panels/sidebar.ts`) toglieva la classe e lasciava
  // `aria-expanded="false"` sul titolo, cioè la pelle lo mostrava aperto
  // mentre chi lo ascoltava lo sentiva ancora chiuso. `hidden` è già il modo
  // con cui questa shell nasconde le cose, ed è già accessibile: la pelle non
  // ha più niente da dire in proposito.
  container.hidden = !spec.open_by_default;

  if (spec.closable) {
    title.classList.add("clickable");
    title.addEventListener("click", () => {
      container.hidden = !container.hidden;
      title.setAttribute("aria-expanded", String(!container.hidden));
    });
    // Un titolo cliccabile è un titolo **e** un comando. `aria-expanded` sta
    // sul titolo e non sul pannello perché è il titolo che si preme, ed è di
    // ciò che si preme che serve sapere in che stato mette le cose.
    activatable(title);
    // `activatable` metterebbe `role="button"` a chi non ha ruolo; qui il ruolo
    // c'è già ed è quello giusto, quindi resta titolo. Il tabindex sì.
    title.setAttribute("aria-expanded", String(spec.open_by_default));
  }
  // La dimensione preferita vale alla prima apertura: da lì in poi comanda ciò
  // che l'utente ha trascinato — quando ci sarà qualcosa da trascinare.
  if (spec.preferred_size !== null) {
    const dimension = spec.surface === "bottom" ? "height" : "width";
    container.style[dimension] = `${spec.preferred_size}px`;
  }

  // La superficie modale è un `role="dialog"`, e un dialogo senza nome si
  // annuncia «finestra di dialogo» e nient'altro: chi ci finisce dentro deve
  // leggerselo per sapere dove è finito. Il nome è il titolo della view che lo
  // occupa — l'unica cosa che questa shell sappia di lui, visto che il
  // contenuto lo decide un provider. Se ne occupano due, il nome sono
  // entrambi, in ordine: `aria-labelledby` prende una lista apposta, e
  // sceglierne uno a caso sarebbe peggio che dirli tutti e due.
  if (host === viewsModalEl) {
    title.id = `views-modal-title-${spec.id}`;
    const names = host.getAttribute("aria-labelledby");
    host.setAttribute("aria-labelledby", names ? `${names} ${title.id}` : title.id);
  }

  panel.append(title, container);
  host.appendChild(panel);
  // L'istanza che la shell monta da sé è l'esemplare unico: si chiama come la
  // sua specie e non ha parametri (§2.3). Le istanze multiple arrivano con chi
  // le apre — `CommandEffect::OpenView` — e con il modello di layout che dà
  // loro dove stare.
  mounted.set(spec.id, {
    view: spec.id,
    container,
    instance: spec.id,
    params: null,
    epoch: ++mountedEpoch,
    race: new Race(),
    vault: openVaultRoot(),
    pending: null,
    stale: false,
  });

  registerPanel({
    id: spec.id,
    view: spec.id,
    title: spec.title,
    placement: spec.surface,
    // Dal §22.3 questa maschera è quella dell'**esemplare**, non della specie:
    // il kernel la risolve chiedendola al provider prima di mettere la spec
    // nell'elenco, per l'esemplare che la shell monta da sé. La shell non fa un
    // secondo giro per riaverla — la domanda ha già una risposta qui dentro.
    refresh: spec.refresh,
    // `follows` non si traduce in `followsDoc`: chi legge il `ViewSpec` e
    // decide quali view sono invecchiate è il **kernel**, che risponde col
    // segnale `stale-views` — la shell non rifà quel conto per conto suo.
    render: () => renderDeclaredView(spec.id),
  });
}

/// `id` è quello del **pannello**, che per una view di riquadro non è quello
/// della view: al kernel si chiede `montata.view`.
///
/// La distinzione è nata con la §3.3 e va detta perché è invisibile finché i due
/// coincidono — cioè per le sette superfici di prima, dove un pannello *è* una
/// view. Chiedere al kernel di disegnare «graph@main» significa nominare una
/// view che non esiste, e la risposta è un errore che `refreshPanel` scrive in
/// console: un riquadro vuoto, e niente che dica perché.
async function renderDeclaredView(id: string): Promise<void> {
  const mountedView = mounted.get(id);
  if (!mountedView) return;
  const container = mountedView.container;
  const epoch = mountedView.epoch;
  // La corsa è **del pannello montato**, non del modulo: le view dichiarate si
  // ridisegnano tutte insieme (un `stale-views`, un `batch_ended`), e un
  // contatore unico le farebbe annullare a vicenda lasciando disegnata solo
  // l'ultima che risponde.
  //
  // Il difetto misurato nominava il ripiego da `patch` — `patchTree` fallisce e
  // si ridisegna l'albero intero — ma la finestra non è là: è **qui**, in
  // `renderDeclaredView` e basta, e il ripiego è solo il chiamante più
  // evidentemente concorrente. Riparandola al posto nominato sarebbero rimasti
  // scoperti il ramo `replace` e ogni ridisegno che arriva da un evento, che
  // sono i più frequenti.
  //
  // Una view che nessuno vede non chiede l'albero (#518): si segna invecchiata
  // e lo chiede `drawOpenedTab` quando torna in vista. Un giro già in volo non
  // si annulla: se risponde a view nascosta, `draw` lo mette da parte.
  if (!viewShown(mountedView)) {
    mountedView.stale = true;
    return;
  }
  mountedView.stale = false;
  await mountedView.race.last(async (expected) => {
    const tree = await expected(
      api.renderView(
        mountedView.view,
        mountedView.instance,
        mountedView.params,
        ...vaultArg(mountedView.vault),
      ),
    );
    // La risposta ha attraversato un confine asincrono: nel frattempo il
    // pannello può essere stato smontato e rimontato nello stesso contenitore.
    // Servono tutti e tre i controlli: la mappa per l'identità, il contenitore
    // per il bersaglio reale, l'epoca per l'istanza che ha chiesto il render.
    if (
      mounted.get(id) !== mountedView ||
      mountedView.container !== container ||
      mountedView.epoch !== epoch
    ) {
      return;
    }
    draw(id, mountedView, tree);
  });
}

/// Vero se la scheda che ospita `mountedView` è quella accesa. Fuori
/// dall'ispettore è sempre vero: le altre superfici non hanno schede, e la loro
/// visibilità la decide chi le apre. Dentro l'ispettore, una scheda chiusa è un
/// pannello con `hidden` (vedi `activateTab`).
///
/// Con l'ispettore chiuso non basta: lo dice `viewShown`.
function inspectorTabOpen(mountedView: Mounted): boolean {
  const panel = mountedView.container.parentElement;
  if (panel === null || panel.parentElement !== viewsRightEl) return true;
  return !panel.hidden;
}

/// Vero se l'ispettore si vede: aperto (`hidden` è la preferenza, e un
/// cassetto aperto lo toglie), oppure chiuso ma affacciato dal bordo
/// (`peek-inspector` su `#layout`, vedi `frame/peek.ts`). La concentrazione lo
/// ritira anche aperto. Senza `#right-pane` attorno conta solo la scheda.
function inspectorShown(): boolean {
  const pane = viewsRightEl.closest<HTMLElement>("#right-pane");
  if (pane === null) return true;
  if (pane.closest("#app")?.hasAttribute("data-focus-mode")) return false;
  if (!pane.hidden) return true;
  return pane.parentElement?.classList.contains("peek-inspector") ?? false;
}

/// Vero se qualcuno può vedere `mountedView`: le view fuori dall'ispettore
/// sempre (la loro visibilità la decide chi le apre), quelle dell'ispettore
/// solo con la loro scheda accesa e l'ispettore in vista.
function viewShown(mountedView: Mounted): boolean {
  if (mountedView.view === "history" && isVersionPreviewOpen()) return true;
  return inspectorTabOpen(mountedView) && (!inRightSidebar(mountedView) || inspectorShown());
}

function inRightSidebar(mountedView: Mounted): boolean {
  return mountedView.container.parentElement?.parentElement === viewsRightEl;
}

/// Porta in pari la view che torna in vista: chiede l'albero se è invecchiata
/// mentre era nascosta, altrimenti disegna quello arrivato nel frattempo.
/// Chiamata da `activateTab`, dopo che il pannello è diventato visibile, e
/// quando l'ispettore stesso torna in vista (`watchInspectorShown`).
function drawOpenedTab(panel: HTMLElement): void {
  const id = panel.dataset.viewId;
  if (id === undefined) return;
  const mountedView = mounted.get(id);
  if (!mountedView) return;
  if (mountedView.container.parentElement !== panel) return;
  if (!viewShown(mountedView)) return;
  if (mountedView.stale) {
    // Passa dal registro come ogni ridisegno: un guasto si dice una volta.
    void refreshPanel(id);
    return;
  }
  if (mountedView.pending === null) return;
  draw(id, mountedView, mountedView.pending);
}

/// Osserva i tre interruttori di `inspectorShown` e, quando l'ispettore torna
/// in vista, porta in pari i pannelli accesi (una scheda o la pila del margine).
/// Torna il disposer.
function watchInspectorShown(current: () => HTMLElement | readonly HTMLElement[] | undefined): Teardown {
  const pane = viewsRightEl.closest<HTMLElement>("#right-pane");
  if (pane === null || typeof MutationObserver === "undefined") return () => {};
  let shown = inspectorShown();
  const observer = new MutationObserver(() => {
    const now = inspectorShown();
    if (now === shown) return;
    shown = now;
    if (!now) return;
    const found = current();
    if (!found) return;
    const list = Array.isArray(found) ? found : [found];
    for (const panel of list) drawOpenedTab(panel);
  });
  observer.observe(pane, { attributes: true, attributeFilter: ["hidden"] });
  if (pane.parentElement) observer.observe(pane.parentElement, { attributes: true, attributeFilter: ["class"] });
  const app = pane.closest("#app");
  if (app) observer.observe(app, { attributes: true, attributeFilter: ["data-focus-mode"] });
  return () => observer.disconnect();
}

/// Disegna un albero nel contenitore della sua istanza e chiude il giro
/// azione→`ViewUpdate`: un click torna al provider via `view_action` con le sue
/// due metà, e la risposta si interpreta qui.
///
/// Una view nascosta (scheda chiusa, ispettore chiuso) non si disegna: un
/// albero che le arriva lo stesso — una risposta partita quando si vedeva — resta
/// in `pending` e si disegna quando torna in vista, se nel frattempo un invito
/// non l'ha invecchiata (allora si chiede di nuovo, vedi `drawOpenedTab`).
/// Un'azione parte da una scheda aperta, ma la risposta può arrivare a scheda
/// chiusa: un `patch` allora segna la view da ridisegnare (vedi sotto), un
/// `replace` va in attesa come gli altri.
function draw(id: string, mountedView: Mounted, tree: UiNode): void {
  if (!viewShown(mountedView)) {
    mountedView.pending = tree;
    return;
  }
  mountedView.pending = null;
  mountTree(mountedView.container, tree, async (action: ActionRef, fields: FieldValue[]) => {
    const actionContainer = mountedView.container;
    const actionEpoch = mountedView.epoch;
    const isAuthoritative = (): boolean =>
      mounted.get(id) === mountedView &&
      mountedView.container === actionContainer &&
      mountedView.epoch === actionEpoch;

    // **Il buffer esce prima.** Un'azione di view può finire in una scrittura
    // del vault — la cronologia che ripristina una versione, il cestino che
    // ripristina una nota — e la riscrittura del kernel finirebbe altrimenti
    // sotto la copia più vecchia che l'autosave ha ancora in coda. La shell non
    // sa quali azioni scrivono e quali no, quindi mette in salvo prima di tutte:
    // costa zero quando il buffer è pulito, che è il caso di ogni battuta di
    // tasto in un filtro.
    //
    // Non è **la** riparazione: quella è la revisione nella firma di
    // `write_document` (§18.1), che toglie la corsa invece di ordinarla. Questa
    // toglie l'unico caso in cui la corsa la perdeva sempre lo stesso.
    await flushPendingSave();
    if (!isAuthoritative()) return;
    // **La scrittura si annuncia.** Un'azione di view che riscrive la nota
    // aperta — una proprietà cambiata dall'ispettore, una versione ripristinata
    // — è un gesto di chi la guarda, non un cambio da fuori: senza annuncio la
    // sessione la diceva con «è cambiato su disco ed è stato ricaricato»
    // (IMP-109). Annunciata prima, perché l'evento parte mentre il comando
    // scrive; ritirata poco dopo la risposta, perché qui non si sa se l'azione
    // ha scritto, e un annuncio rimasto zittirebbe un cambio vero.
    const withdraw = announceViewWrite();
    // **Qui non c'è un `catch`, ed è deliberato.** Un'azione che va storta la dice
    // la `Port` di `ui/node.ts` — l'unica strada che un'azione ha per uscire da
    // un albero montato — e scriverne uno anche qui vorrebbe dire due frasi per
    // lo stesso guasto, o una qui e nessuna per il prossimo `mountTree`. Il
    // difetto misurato nominava questa riga: era il testimone, non l'autore.
    // Il `finally` ritira l'annuncio anche quando l'azione fallisce; non
    // cattura niente.
    let update: Awaited<ReturnType<typeof api.viewAction>>;
    try {
      update = await api.viewAction(
        // La view, non il pannello: vedi la nota su `renderDeclaredView`.
        mountedView.view,
        mountedView.instance,
        mountedView.params,
        action.action,
        action.payload,
        fields,
        ...vaultArg(mountedView.vault),
      );
    } finally {
      withdraw();
    }
    if (!isAuthoritative()) return;
    if (update.kind === "replace") {
      draw(id, mountedView, update.root);
      return;
    }
    if (update.kind === "patch") {
      // Una chiave che non c'è più non è un errore: è una view cambiata sotto,
      // e la si ridisegna intera invece di lasciarla stantia. Una scheda chiusa
      // non ha un DOM da ritoccare, e il suo albero in attesa sarebbe rimasto
      // indietro: si chiede di nuovo, come per una chiave perduta.
      if (!viewShown(mountedView) || !patchTree(actionContainer, update.key, update.node)) {
        if (!isAuthoritative()) return;
        await renderDeclaredView(id);
        return;
      }
      const patched = Array.from(actionContainer.querySelectorAll<HTMLElement>("[data-key]")).find((el) => el.dataset.key === update.key);
      if (patched) markPlaces(patched, update.node);
      return;
    }
    if (!isAuthoritative()) return;
    await applyIntent(update);
  });
  markPlaces(mountedView.container, tree);
}


/// L'inspector a tab: per le view `right_sidebar`, una tab per view.
///
/// Le view dichiarate con `right_sidebar` si montano in `#views-right` come
/// pannelli (`.declared-view-panel`), tutti visibili insieme fin qui. La
/// shell vuole invece un inspector a tab — uno alla volta, come Obsidian —
/// e questa funzione lo costruisce: un tablist in cima, un tab per view, e
/// tutti i pannelli nascosti tranne quello attivo.
///
/// La scelta si persiste con `api.setViewState("inspector.tab", id)` e si
/// ripristina al rimontaggio: chi aveva aperto Backlink ritrova Backlink.
/// Il default è la prima view `open_by_default`, o la prima in assoluto.
/// Smette di seguire il riquadro col fuoco: la riga «segue» dell'ispettore si
/// ridisegnava a ogni cambio, e finché c'è un ispettore costruito c'è chi ascolta.
let stopFollowing: Teardown = () => {};

/// La scheda che chi guarda ha scelto, o che si è ripresa da ciò che si era
/// salvato. Resta anche quando sparisce per un giro, come le schede di un
/// documento passando a una nota: tornati sul documento, si ritrova.
let chosenTab: string | null = null;

/// I pannelli che porta il documento a fuoco (`EditorSurface.panels`). Li
/// costruisce e li possiede chi segue il riquadro (`shells/scrittoio/frame/
/// document-panels.ts`); qui stanno dopo le view dichiarate, anche quando
/// queste si rimontano.
let surfacePanels: readonly HTMLElement[] = [];

/// Le view dichiarate che il documento a fuoco lascia fuori dall'ispettore
/// (`SurfacePanels.covers`): restano montate, senza scheda.
let coveredViews: ReadonlySet<string> = new Set();

/// Mette nell'ispettore i pannelli del documento al posto di quelli di prima,
/// senza le view dichiarate che `covers` nomina.
export function showSurfacePanels(
  panels: readonly HTMLElement[],
  covers: readonly string[] = [],
  options: { readonly rebuild?: boolean } = {},
): void {
  // Gli stessi pannelli (un'altra nota con le stesse schede): l'ispettore
  // costruito resta buono, e la barra destra segue il documento da sé
  // (`active-doc`). Rifarlo costava un giro intero della barra a ogni cambio.
  const same =
    panels.length === surfacePanels.length &&
    panels.every((el, i) => el === surfacePanels[i]) &&
    covers.length === coveredViews.size &&
    covers.every((id) => coveredViews.has(id));
  if (same && options.rebuild !== true && panels.every((el) => el.parentNode === viewsRightEl)) return;
  for (const el of surfacePanels) if (!panels.includes(el)) el.remove();
  surfacePanels = panels;
  coveredViews = new Set(covers);
  // Solo i pannelli nuovi entrano, ciascuno dopo il suo precedente; quelli
  // già al loro posto restano attaccati. Un `append` di tutti li staccava e
  // rimetteva a ogni giro (ogni pannello del disegno che arriva in ritardo),
  // e il riquadro perdeva fuoco e scorrimento.
  let prev: HTMLElement | null = null;
  for (const el of panels) {
    const inPlace =
      el.parentNode === viewsRightEl &&
      (prev === null || (prev.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
    if (!inPlace) {
      const at = prev;
      keepingScroll(el, () => {
        if (at) at.after(el);
        else viewsRightEl.append(el);
      });
    }
    prev = el;
  }
  buildInspector();
}

/// Sceglie la scheda dell'ispettore costruito adesso, come un clic.
let selectTab: (viewId: string) => boolean = () => false;
let focusMarginHandle: () => boolean = () => false;

/// Porta in vista la scheda `viewId`, se l'ispettore ce l'ha; `false` se no.
export function selectInspectorTab(viewId: string): boolean {
  return selectTab(viewId);
}

/// Porta il fuoco sulla scheda scelta del margine (desktop); `false` sul telefono.
export function focusMargin(): boolean {
  return focusMarginHandle();
}

/// Ogni giro dell'ispettore ha il suo numero: una lettura arrivata tardi non
/// sceglie fra le schede di un giro che non c'è più.
let inspectorRound = 0;

function buildInspector(): void {
  const round = (inspectorRound += 1);
  stopFollowing();
  stopFollowing = () => {};
  focusMarginHandle = () => false;
  const all = [...viewsRightEl.querySelectorAll<HTMLElement>(".declared-view-panel")];
  // Prima le schede della nota, poi quelle del vault (`inspector-tabs.ts`).
  const panels = orderByGroup(all.filter((p) => surfacePanels.includes(p) || !coveredViews.has(p.dataset.viewId ?? "")));
  // Una view lasciata fuori dal documento a fuoco non ha scheda: nascosta, e
  // non più pannello di una scheda che non c'è.
  for (const p of all) {
    if (panels.includes(p)) continue;
    p.hidden = true;
    p.removeAttribute("role");
    p.removeAttribute("aria-labelledby");
  }
  const rightPane = document.getElementById("right-pane");
  if (platformSupports("finePointer") && rightPane && rightPane.contains(viewsRightEl)) {
    const handle = buildMargin({
      pane: rightPane,
      stack: viewsRightEl,
      panels,
      surfacePanels,
      onShown: (panel) => {
        const content = panel.querySelector<HTMLElement>(":scope > .declared-view");
        if (content) content.hidden = false;
        drawOpenedTab(panel);
      },
    });
    const stopShown = watchInspectorShown(() => panels.filter((p) => !p.hidden));
    selectTab = handle.open;
    focusMarginHandle = handle.focus;
    stopFollowing = () => {
      stopShown();
      handle.teardown();
    };
    return;
  }
  if (rightPane?.dataset.margin) {
    delete rightPane.dataset.margin;
    rightPane.dataset.i18nLabel = "inspector.region";
    rightPane.setAttribute("aria-label", t("inspector.region"));
  }
  // Rimuove tablist e titolo del giro precedente, se ci sono.
  viewsRightEl.querySelector(".inspector-tabs")?.remove();
  viewsRightEl.querySelector(".inspector-title")?.remove();
  // U42: senza viste (nessun provider, tutto rimosso) l'ispettore lo dice in
  // chiaro invece di restare una colonna vuota: il titolo resta e nomina lo
  // stato vuoto, con ruolo di stato come i `pending` del protocollo.
  // Il titolo sta sopra la tablist — fuori da `role=tablist`, che ammette solo
  // tab — così resta dov'è a ogni scelta e il DOM dei tab non si riordina.
  const header = document.createElement("div");
  header.className = "inspector-title";
  viewsRightEl.prepend(header);
  selectTab = () => false;
  if (panels.length === 0) {
    header.setAttribute("role", "status");
    header.textContent = t("inspector.empty");
    return;
  }
  header.setAttribute("role", "presentation");
  const headerText = document.createElement("span");
  header.appendChild(headerText);
  // «Segue: nota»: una vista che invecchia col documento dice **quale**, e dice
  // quando non ce n'è nessuno (un grafo o una scrivania non hanno una nota).
  const follows = document.createElement("span");
  follows.className = "inspector-follows";
  follows.hidden = true;
  header.appendChild(follows);
  // Il tablist: un bottone per view, con ruolo `tab`. L'aria-selected segue
  // quale è attivo, e le frecce lo spostano — la navigazione da tastiera
  // che un tablist ARIA richiede.
  // U38: il nome della vista in corso, come titolo testuale preso dal registro
  // (mai un elenco scritto qui).
  // Il pozzetto porta il `tablist` e, accanto, il bottone «altre», che non è
  // una scheda: il `tablist` non si vede (`display: contents`) e le schede
  // stanno nel pozzetto come prima.
  const tray = document.createElement("div");
  tray.className = "inspector-tabs";
  const tablist = document.createElement("div");
  tablist.className = "inspector-tablist";
  tablist.setAttribute("role", "tablist");
  tablist.setAttribute("aria-label", t("inspector.region"));
  tray.append(tablist);

  // Quale tab è attivo? La scelta persistita, o la prima open_by_default,
  // o la prima in assoluto. La si scopre dopo aver costruito i tab, perché
  // la persistenza è async e il default è sincrono.
  let active = 0;
  const tabs: HTMLButtonElement[] = [];
  const names: string[] = [];
  const icons: string[] = [];
  // Ciò che sceglie chi guarda si ricorda; una scheda presa perché quella
  // scelta non c'è non si salva al suo posto.
  const pick = (index: number, focus: boolean) => {
    activateTab(index, focus);
    const viewId = panels[active]?.dataset.viewId;
    if (!viewId) return;
    chosenTab = viewId;
    void api.setViewState("inspector.tab", viewId, ...vaultArg(openVaultRoot()));
  };
  selectTab = (viewId) => {
    const index = panels.findIndex((p) => p.dataset.viewId === viewId);
    if (index < 0) return false;
    pick(index, false);
    return true;
  };
  for (let i = 0; i < panels.length; i++) {
    const panel = panels[i]!;
    const viewId = panel.dataset.viewId ?? `view-${i}`;
    const title = panel.querySelector<HTMLElement>(".panel-title");
    const name = title?.textContent ?? viewId;
    const icon = title?.dataset.icon ?? "outline";
    const panelId = panel.id || stableIdentifier("inspector-panel", viewId);
    const tabId = stableIdentifier("inspector-tab", viewId);

    // Il pannello è il contenuto della tab, non solo un contenitore visivo:
    // il ruolo, l'id e il legame col titolo devono vivere sullo stesso nodo.
    panel.id = panelId;
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", tabId);

    const tab = document.createElement("button");
    tab.type = "button";
    tab.className = "inspector-tab";
    tab.id = tabId;
    tab.setAttribute("role", "tab");
    tab.dataset.viewId = viewId;
    tab.tabIndex = -1;
    tab.setAttribute("aria-selected", "false");
    tab.setAttribute("aria-controls", panelId);
    setTooltip(tab, name);
    // L'icona: se la view ne dichiara una la si usa, altrimenti il fallback.
    const svg = iconEl(icon) ?? iconEl("view");
    if (svg) tab.append(svg);
    // Sempre la sola icona, con il nome come tooltip e aria-label: il nome
    // della vista aperta lo dice il titolo sopra. Un'etichetta che compare e
    // sparisce secondo lo spazio misurato faceva cambiare veste alla barra a
    // ogni scelta, perché la misura cambiava con la veste stessa.
    tab.setAttribute("aria-label", name);

    tab.addEventListener("click", () => pick(i, false));
    // Le frecce passano per tutte le schede che il contesto ammette, anche
    // quelle nel menu «altre»: la scheda accesa torna sempre in vista.
    tab.addEventListener("keydown", (e) => {
      const allowed = bar.available();
      const next = tabIndexForKey(Math.max(allowed.indexOf(i), 0), e.key, allowed.length);
      if (next === null) return;
      e.preventDefault();
      pick(allowed[next]!, true);
    });

    names.push(name);
    icons.push(icon);
    tabs.push(tab);
    tablist.append(tab);
  }
  const bar = createInspectorBar({
    tray,
    list: tablist,
    tabs,
    groups: panels.map(inspectorGroup),
    names,
    icons,
    active: () => active,
    hasNote: () => activeDoc() !== null,
    onPick: (index) => pick(index, true),
  });
  // La scheda da accendere fra quelle che il contesto ammette: la scelta di
  // chi guarda, quella che nasce aperta, la prima.
  const preferred = (): number => {
    const allowed = bar.available();
    const chosen = panels.findIndex((p) => p.dataset.viewId === chosenTab);
    if (allowed.includes(chosen)) return chosen;
    const open = panels.findIndex((p, i) => allowed.includes(i) && !p.querySelector<HTMLElement>(":scope > .declared-view")?.hidden);
    return open >= 0 ? open : (allowed[0] ?? 0);
  };
  // Una nota aperta o chiusa cambia le schede ammesse: la scheda accesa che
  // esce dal contesto lascia il posto senza che il cambio si ricordi, e la
  // scelta di chi guarda torna quando torna la sua nota.
  const syncContext = (): void => {
    const next = preferred();
    if (next !== active) activateTab(next, false);
    else bar.refresh();
    drawFollows();
  };

  // Mostra solo il pannello attivo, nasconde gli altri. `aria-selected`,
  // `tabIndex` e `hidden` seguono la stessa scelta, ed è ciò che li tiene
  // coerenti per mouse, tastiera e lettore di schermo.
  // U42: scheda sparita (provider rimosso) => vista valida + fuoco prevedibile:
  // se il fuoco stava sul tab sparito, va sul tab attivo — non nel vuoto.
  function activateTab(index: number, focus: boolean): void {
    if (panels.length === 0) return;
    const safe = Math.min(Math.max(index, 0), panels.length - 1);
    const focusedView = tablist.contains(document.activeElement)
      ? (document.activeElement as HTMLElement).dataset.viewId
      : null;
    active = safe;
    bar.refresh();
    for (let i = 0; i < panels.length; i++) {
      const panel = panels[i]!;
      const tab = tabs[i]!;
      const selected = i === safe;
      panel.hidden = !selected;
      // Nell'ispettore `open_by_default` sceglie solo la scheda di partenza:
      // la scheda scelta mostra sempre il suo contenuto, anche quello di una
      // view nata chiusa (la Cronologia, per esempio).
      const content = panel.querySelector<HTMLElement>(":scope > .declared-view");
      if (selected && content) content.hidden = false;
      panel.setAttribute("aria-hidden", String(!selected));
      tab.tabIndex = selected ? 0 : -1;
      tab.setAttribute("aria-selected", String(selected));
    }
    const current = panels[safe];
    // La scheda che si apre disegna ciò che ha ricevuto mentre era chiusa.
    if (current) drawOpenedTab(current);
    const titleEl = current?.querySelector<HTMLElement>(".panel-title");
    // Il titolo testuale è quello dichiarato dalla view: il registro, non un
    // elenco scritto qui. Sparito il pannello, resta l'id onesto — brutto e
    // cercabile, come la scala della 0040 chiede ai ripieghi.
    headerText.textContent = titleEl?.textContent ?? current?.dataset.viewId ?? "";
    drawFollows();
    if (focus) tabs[safe]?.focus();
    if (focusedView !== null && tabs.every((tab) => tab.hidden || tab.dataset.viewId !== focusedView)) {
      tabs[safe]?.focus();
    }
  }

  function drawFollows(): void {
    const current = panels[active];
    const onDocument = current?.dataset.follows?.split(" ").includes("document") ?? false;
    follows.hidden = !onDocument;
    if (!onDocument) return;
    const doc = activeDoc();
    // «Segue la nota», a voce bassa: quale nota lo dice il suggerimento, così
    // un nome lungo non spinge via il titolo della vista.
    follows.textContent = doc ? t("inspector.follows_doc") : t("inspector.follows_none");
    setTooltip(follows, doc ? t("inspector.follows", { doc: pageName(doc) }) : "");
    follows.dataset.state = doc ? "doc" : "none";
  }
  const offLayout = on("layout", syncContext);
  const offDoc = on("active-doc", syncContext);
  const offShown = watchInspectorShown(() => panels[active]);
  stopFollowing = () => {
    offLayout();
    offDoc();
    offShown();
    bar.dispose();
  };

  // Il tablist va in cima, prima dei pannelli — e il titolo sopra di lui.
  header.after(tray);

  // «Quella che nasce aperta» si legge dal contenuto che non è nascosto: era
  // una classe `collapsed` sul pannello, ed era la stessa cosa scritta due
  // volte (§31.4).
  activateTab(preferred(), false);
  if (chosenTab !== null) return;

  // Ripristina la scelta persistita senza rubare il fuoco a chi ha già
  // iniziato a usare l'inspector.
  void api.viewState<string>("inspector.tab", ...vaultArg(openVaultRoot())).then((saved) => {
    if (!saved || chosenTab !== null || round !== inspectorRound) return;
    chosenTab = saved;
    const idx = preferred();
    if (idx !== active) activateTab(idx, false);
  });
}

/// Attacca l'invito a ridisegnare che arriva da un provider (§2.5).
///
/// Il freno è qui e non nel kernel per la ragione scritta accanto a
/// `Event::ViewInvalidated`: **venti inviti in un giro sono un ridisegno**, e a
/// saperlo è chi disegna. La finestra è un microtask — cioè "quando questo giro
/// di eventi è finito" — che è la grana giusta: un job che chiude e un evento
/// del vault che arrivano insieme non producono due giri di query.
export function mountViewInvalidation(parent?: Lifetime): Teardown {
  invalidationTeardown?.();
  const lifetime = openLifetime();
  const teardown = () => lifetime.close();
  invalidationTeardown = teardown;
  if (parent?.closed) {
    lifetime.close();
    return teardown;
  }
  parent?.add(teardown);

  const staleViews = new Set<string>();
  let scheduled = false;
  lifetime.add(() => staleViews.clear());
  const stop = onEvent("view_invalidated", (event) => {
    // `instance` assente = tutte le istanze di quella view. Con una sola
    // istanza per view le due cose coincidono, e la distinzione conta il giorno
    // che le istanze saranno N: chi ne ha invecchiata una non deve pagare il
    // ridisegno delle sorelle.
    // Tutti gli esemplari di quella view, che dalla §3.3 possono essere N: uno
    // per sidebar e uno per riquadro che la tiene aperta.
    const matched = [...mounted].filter(
      ([, m]) => m.view === event.view && (event.instance === null || event.instance === m.instance),
    );
    if (matched.length === 0) return;
    for (const [id] of matched) staleViews.add(id);
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (lifetime.closed) {
        staleViews.clear();
        return;
      }
      const from = [...staleViews];
      staleViews.clear();
      for (const id of from) void refreshPanel(id);
    });
  });
  if (typeof stop === "function") lifetime.add(stop);
  return teardown;
}

let invalidationTeardown: Teardown | null = null;
