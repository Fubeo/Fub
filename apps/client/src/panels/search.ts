// Il pannello della ricerca: la barra, il debounce, i risultati.
import type { DocumentMatch } from "../host/contract";
import { entryTimes, matchingDocuments, SearchSyntaxError, searchExpression, vaultStatus } from "../host/query";
import { pageName } from "../rules/organizer";
import { rowsToShow, SEARCH_SORTS, sortHits, type SearchSort } from "../rules/results";
import { occurrenceContext } from "../rules/search-context";
import { api } from "../host/ipc";
import { $ } from "../ui/dom";
import { highlighted } from "../ui/highlight";
import { setTooltip } from "../ui/tooltip";
import { showContextMenu, type MenuItem } from "../ui/menu";
import { refreshOn, registerPanel, unregisterPanel } from "../ui/panel-host";
import { openDocument, reveal } from "../state/document-controller";
import { isPanelVisible, showPanel } from "./sidebar";
import { errorText } from "../host/errors";
import { t } from "../i18n/strings";
import { searchedName } from "../rules/searched-name";
import { leavesFor } from "../state/leave-pane";
import { rememberSearch } from "../state/recent";
import { createNote } from "../state/vault";
import { notify } from "../ui/notify";
import { Race } from "../ui/race";
import { applyOptions, queryText, replaceableText } from "../rules/search-options";
import { mountSearchTools, type Replacement, type SearchTools } from "./search-tools";
import { on } from "../state/store";
import { PerVault } from "../state/per-vault";
import type { Lifetime } from "../ui/lifetime";
import { ClipboardUnavailable, writeClipboardText } from "../platform/clipboard";
import { offerNote } from "../ui/drag-types";
import { offerOutside } from "../ui/vault-transfer";
import { openVaultRoot } from "../state/store";
import { skeleton, SKELETON_DELAY_MS } from "../ui/skeleton";
import { composingKey } from "../kit/ime";

const searchInputEl = $<HTMLInputElement>("#search-input");
const searchSummaryEl = $("#search-summary");
const searchResultsEl = $("#search-results");
/// Finestra del disegno: quante righe si chiedono al kernel per volta. La forma
/// delle righe resta in `rules/results.ts`; qui si decide solo il tetto.
const SEARCH_PAGE = 50;
/// Con un ordine che non è la rilevanza il kernel non può dare "i migliori
/// cinquanta": si carica una finestra più larga e si ordina quella. Se il totale
/// la supera, il riepilogo lo dice (N di M).
const SORT_PAGE = 500;
let sortMode: SearchSort = "relevance";
let collapsedResults = false;
/// «Più contesto»: sotto ogni occorrenza le righe attorno, lette dalla nota.
let widerContext = false;
/// «Sintassi»: gli operatori restano in vista finché non si chiudono dal menu,
/// anche quando la lista si rifà perché si scrive o il vault cambia.
let syntaxOpen = false;
const excluded = new Set<string>();
const excludedFolders = new Set<string>();
let shownHits: DocumentMatch[] = [];
/// La domanda (e l'ordine) di `shownHits`: rifatta la stessa, la lista resta
/// lunga com'era.
let shownQuestion = "";
let searchTimer: number | undefined;
/// Una risposta lenta di una query vecchia non deve sovrascrivere i risultati di
/// una più recente. Il contatore scritto a mano che stava qui è diventato il
/// tipo di `ui/race.ts` (decisione 0134), che questo pannello usava già in
/// tutt'e tre i modi: un giro per ricerca, il controllo anche nel ramo
/// d'errore, e l'annullamento a mani vuote.
const race = new Race();
/// L'ultima ricerca partita: vero quando ha disegnato le **sue** righe, falso
/// se una più nuova l'ha superata o se la sintassi è a metà, e in lista
/// restano le righe di prima.
let answered: Promise<boolean> = Promise.resolve(true);
/// Le opzioni e la sostituzione, create da `mountSearch` e sciolte con lei.
let searchTools: SearchTools | null = null;
/// La query del vault **di questa sessione**: aprire un risultato non la azzera
/// (U17) e cambiarla non tocca quella di un altro vault (R07: ogni vault ha la
/// sua, in `queryByVault`).
export function mountSearch(lifetime: Lifetime): void {
  // Le esclusioni restano mentre si affina la query: si vedono come etichette
  // sopra i risultati e si tolgono una per una (o tutte con Esc).
  searchTools = mountSearchTools(lifetime, {
    input: searchInputEl,
    rerun: () => void runSearch(),
    replacement: currentReplacement,
  });
  lifetime.add(() => {
    searchTools = null;
  });
  lifetime.listen(searchInputEl, "input", () => {
    searchTools?.invalidate();
    // Il pannello lo porta avanti chi cerca (qui e in `searchFor`), mai una
    // risposta: arriva dopo, anche da sola quando il vault cambia, e si
    // riprendeva la barra da chi intanto era passato ai file.
    if (searchInputEl.value.trim() !== "") showPanel("search");
    scheduleSearch();
  });
  lifetime.listen(searchInputEl, "keydown", (e) => {
    // La casella ha i suoi tasti, e sono questi: Invio apre il primo risultato,
    // Escape pulisce l'input e resta nel campo. La navigazione completa della
    // lista (Frecce/Enter/Esc) vive sulla lista, che è una listbox.
    if (composingKey(e)) return;
    if (e.key === "Enter") {
      e.preventDefault();
      // Si apre il primo risultato del testo che c'è, mai quello della query di
      // prima: una battuta ancora nel debounce si cerca adesso, una ricerca in
      // volo si aspetta.
      if (searchTimer !== undefined) void runSearch();
      void answered.then((own) => {
        if (own) openFirstResult();
      });
    } else if (e.key === "Escape") {
      searchInputEl.value = "";
      changeExclusions(() => {
        excluded.clear();
        excludedFolders.clear();
      });
    }
  });
  wireSearchListKeys(lifetime);
  // Risultati aperti su un vault che è cambiato: rifarli, non lasciarli
  // invecchiare sotto gli occhi di chi legge. Dentro un lotto (decisione 0011)
  // `index_updated` non arriva — arriva `batch_ended` — e chi reagisce
  // a uno deve reagire a entrambi, o dopo una rinomina con backlink la
  // ricerca resta ferma. `overflow` non si dichiara: lo tratta l'host,
  // riconciliando tutti i pannelli da zero.
  registerPanel({
    id: "shell:search",
    get title() { return t("search.results"); },
    placement: "left_sidebar",
    refresh: refreshOn("index_updated", "batch_ended"),
    visible: () => isPanelVisible("search"),
    render: scheduleSearch,
  });
  // Cambio vault (R07): la query non si eredita — il vault che entra ritrova la
  // sua, se ci si era già stati, e parte vuoto altrimenti. Il pannello mostrato
  // lo decide `enterVaultPanel`, non questa casella.
  lifetime.add(on("vault", enterVaultSearch));
  lifetime.add(() => {
    window.clearTimeout(searchTimer);
    race.cancel();
    searchResultsEl.replaceChildren();
    shownHits = [];
    unregisterPanel("shell:search");
  });
}

function scheduleSearch(): void {
  window.clearTimeout(searchTimer);
  searchTimer = window.setTimeout(() => {
    searchTimer = undefined;
    void runSearch();
  }, 180);
}

/// La ricerca scritta di ogni vault visto in questa sessione (R07).
const queryByVault = new PerVault<string>("");

/// Si entra in un vault: la casella prende la query che quel vault aveva, o
/// resta vuota. I risultati, le esclusioni e la risposta in volo erano del
/// vault di prima e se ne vanno comunque: la query ritrovata si rifà sul vault
/// che c'è adesso.
function enterVaultSearch(root: string): void {
  const written = queryByVault.enter(root, searchInputEl.value);
  clearSearchState();
  if (written === "") return;
  searchInputEl.value = written;
  scheduleSearch();
}

/// Azzera input e risultati senza toccare il pannello mostrato.
function clearSearchState(): void {
  window.clearTimeout(searchTimer);
  searchTools?.reset();
  searchInputEl.value = "";
  excluded.clear();
  excludedFolders.clear();
  // A casella vuota la ricerca svuota la lista e toglie etichette e attesa.
  void runSearch();
}

/// Cambia le esclusioni e rifà la ricerca. Il piano di «Sostituisci» era stato
/// letto con quelle di prima: «Applica» scriverebbe in una nota appena esclusa.
function changeExclusions(change: () => void): void {
  change();
  searchTools?.invalidate();
  void runSearch();
}

/// Avvia una ricerca da fuori (il click su un tag, `ViewUpdate::RunSearch`, un
/// `CommandEffect::RunSearch`): riempie la barra e usa lo stesso giro
/// dell'utente, invece di una seconda strada che diverge.
export function searchFor(query: string): void {
  // Chi chiama scrive nella sintassi della barra: con l'espressione regolare
  // accesa `tag:casa` diventerebbe un modello. E il piano di «Sostituisci»
  // letto per la ricerca di prima non vale per questa.
  searchTools?.readBarSyntax();
  excluded.clear();
  excludedFolders.clear();
  searchInputEl.value = query;
  showPanel("search");
  void runSearch();
}

/// Il tetto delle note che una sostituzione nomina: oltre, l'anteprima sarebbe
/// una lista che nessuno legge, e si chiede di restringere la ricerca.
const REPLACE_LIMIT = 500;

/// La domanda che la casella fa adesso, opzioni ed esclusioni comprese. La
/// fanno uguale la prima finestra, le successive e «Sostituisci».
function currentExpression(query: string, exclusions = true): ReturnType<typeof searchExpression> {
  const options = searchTools?.options();
  const expression = searchExpression(
    options ? queryText(query, options) : query,
    exclusions ? [...excluded] : [],
    exclusions ? [...excludedFolders] : [],
  );
  return options ? applyOptions(expression, options) : expression;
}

/// Che cosa sostituirebbe la ricerca di adesso: la stringa, e le note **che i
/// risultati mostrano** (esclusioni comprese), non il vault intero.
async function currentReplacement(): Promise<Replacement> {
  const raw = searchInputEl.value.trim();
  const options = searchTools?.options();
  if (raw === "" || !options) return { reason: "empty" };
  const expression = currentExpression(raw);
  // Le esclusioni scelgono le note, non la stringa: si legge ciò che è scritto.
  const find = replaceableText(currentExpression(raw, false), options);
  if (find === null) return { reason: "not_text" };
  const docs: string[] = [];
  for (;;) {
    const page = await matchingDocuments(expression, { offset: docs.length, limit: 200 });
    docs.push(...page.items.map((hit) => hit.doc));
    if (docs.length > REPLACE_LIMIT) return { reason: "too_many" };
    if (page.items.length === 0 || docs.length >= page.total) break;
  }
  return { find, docs, wholeWord: options.wholeWord };
}

/// Stati distinti (U15): iniziale (casella vuota), caricamento (solo se la
/// risposta tarda), risultati, zero risultati, indicizzazione, errore — mai
/// l'errore travestito da zero risultati. Le risposte obsolete le scarta `Race`.
/// Conteggi limitati con `search.count_limited` {shown, total} e `search.more`.
type ChiaveP8 = "search.loading" | "search.count_limited" | "search.more";
function testoP8(chiave: ChiaveP8, mostrati = 0, totale = 0): string {
  switch (chiave) {
    case "search.loading":
      return t("search.loading");
    case "search.count_limited":
      return t("search.count_limited", { shown: mostrati, total: totale });
    case "search.more":
      return t("search.more", { shown: mostrati, total: totale });
  }
}
/// Le righe dello scheletro dei risultati.
const SKELETON_ROWS = 4;

/// Toglie i segni dell'attesa: la sagoma, se c'è, e `aria-busy`.
function stopWaiting(): void {
  searchResultsEl.removeAttribute("aria-busy");
  searchResultsEl.querySelector(":scope > .skeleton")?.remove();
}

function runSearch(): Promise<boolean> {
  window.clearTimeout(searchTimer);
  searchTimer = undefined;
  answered = drawSearch();
  return answered;
}

/// Una sintassi a metà si dice nel riepilogo; i risultati restano dove sono.
function showIncomplete(error: SearchSyntaxError): void {
  race.cancel();
  stopWaiting();
  searchSummaryEl.textContent = t("search.syntax_incomplete", { reason: error.message });
  setTooltip(searchSummaryEl, "");
}

/// Il giro di `runSearch`: vero se in lista ci sono le righe di questa ricerca.
async function drawSearch(): Promise<boolean> {
  const query = searchInputEl.value.trim();
  drawExclusions();
  if (!query) {
    race.cancel();
    stopWaiting();
    shownHits = [];
    searchResultsEl.innerHTML = "";
    searchSummaryEl.textContent = "";
    setTooltip(searchSummaryEl, "");
    return true;
  }
  // Una sintassi a metà (`tag:` senza valore, una virgoletta aperta) è lo
  // stato normale di chi sta scrivendo, non un guasto: lo si dice nel
  // riepilogo e i risultati di prima restano dove sono.
  let expression: ReturnType<typeof searchExpression>;
  try {
    expression = currentExpression(query);
  } catch (error) {
    if (error instanceof SearchSyntaxError) {
      showIncomplete(error);
      return false;
    }
    showSearchResults([], errorText(error, "specie"), false, 0);
    return true;
  }
  const question = questionOf(expression);
  const rows = question === shownQuestion ? shownHits.length : 0;
  // Caricamento: si mostra solo se il giro è ancora l'ultimo dopo
  // `SKELETON_DELAY_MS`, così una risposta rapida non lampeggia. Un elenco
  // ancora vuoto mostra la sagoma dei risultati; uno pieno resta dov'è.
  const slow = window.setTimeout(() => {
    if (searchInputEl.value.trim() === query) {
      searchSummaryEl.textContent = testoP8("search.loading");
      searchResultsEl.setAttribute("aria-busy", "true");
      if (searchResultsEl.childElementCount === 0) searchResultsEl.append(skeleton(SKELETON_ROWS, "li"));
    }
  }, SKELETON_DELAY_MS);
  const drawn = await race.last(async (expected) => {
    try {
      // Ciò che l'utente digita è **testo cercato**, non una sintassi: la stringa
      // è il campo di una foglia, e non c'è più un parser di terzi che possa
      // rifiutarla a metà parola (§5.3).
      //
      // E l'ultimo termine è **incompleto**: questa casella cerca mentre si
      // digita, quindi `arch` deve trovare *architettura* prima che la parola sia
      // finita (§21.2). Lo dice la query, non un `*` appeso qui: la lingua è una
      // sola per la casella, la CLI, l'API locale e le automazioni.
      //
      // **L'errore diventa un valore prima del cancello.** Resta il caso in cui
      // nessuno serve la ricerca — un vault aperto senza indice full-text — ed è
      // una mancanza, non zero risultati, quindi va detta; ma dirla è una
      // scrittura come le altre, e passa dallo stesso `atteso` dei risultati
      // invece di essere un secondo posto in cui ricordarsi il controllo. Un
      // `try` attorno all'`atteso` ingoierebbe la scadenza insieme all'errore.
      type SearchPage = { items: DocumentMatch[]; total: number };
      type SearchFailure = { error: string };
      const isFailure = (v: SearchPage | SearchFailure): v is SearchFailure => "error" in v;
      const indexing = stillIndexing();
      const page = await expected(
        Promise.resolve()
          .then(() => loadHits(expression, rows))
          .catch((e: unknown): SearchFailure => ({ error: errorText(e, "specie") })),
      );
      if (isFailure(page)) {
        showSearchResults([], page.error, false, 0);
        return true;
      }
      const hits: DocumentMatch[] = page.items;
      const total = page.total;

      const unfinished = await expected(indexing);
      shownQuestion = question;
      showSearchResults(hits, null, unfinished, total);
      return true;
    } finally {
      window.clearTimeout(slow);
    }
  });
  return drawn ?? false;
}

/// **Una risposta data mentre il vault indicizza non è intera** (§15.7). Un
/// vault si apre in due tempi: appena scansionato è utilizzabile, e la ricerca
/// si popola dopo. Nei primi secondi di un vault grande zero risultati vuol
/// dire *non lo so ancora*, e pochi risultati *finora*: il riassunto lo dice.
///
/// È una rifinitura del messaggio: se lo stato non si riesce a chiedere, non
/// toglie a nessuno i risultati che ha.
function stillIndexing(): Promise<boolean> {
  return vaultStatus().then((s) => s.indexing === "running").catch(() => false);
}

function questionOf(expression: ReturnType<typeof searchExpression>): string {
  return `${sortMode} ${JSON.stringify(expression)}`;
}

/// Quante note si chiedono per volta, nell'ordine scelto.
const pageSize = (): number => (sortMode === "relevance" ? SEARCH_PAGE : SORT_PAGE);

/// Carica i risultati nell'ordine scelto. Per rilevanza è la finestra del
/// kernel, almeno `rows` righe; per nome o data, una finestra larga che si
/// ordina qui, con le date chieste al vault solo quando servono.
async function loadHits(
  expression: ReturnType<typeof searchExpression>,
  rows: number,
): Promise<{ items: DocumentMatch[]; total: number }> {
  const loaded = await matchingDocuments(expression, { offset: 0, limit: Math.max(rows, pageSize()) });
  if (sortMode === "relevance") return loaded;
  const times = sortMode.startsWith("modified") ? await entryTimes() : {};
  return { items: sortHits(loaded.items, sortMode, times), total: loaded.total };
}

const SORT_LABELS = {
  relevance: "search.sort.relevance",
  "name-asc": "search.sort.name_asc",
  "name-desc": "search.sort.name_desc",
  "modified-new": "search.sort.modified_new",
  "modified-old": "search.sort.modified_old",
} as const satisfies Record<SearchSort, string>;

function showSearchResults(
  hits: DocumentMatch[],
  error: string | null,
  indexing = false,
  total = hits.length,
): void {
  stopWaiting();
  const refocus = focusInList();
  // Il conteggio è un **argomento**, non una parola declinata: «1 risultato»
  // e «2 risultati» erano due rami di un ternario, che è la forma che una
  // lingua con tre plurali non può scrivere. Vale qui come vale in Rust, dove
  // il motore dei template non sceglie una forma plurale (§12.4).
  //
  // L'errore non è mai zero risultati (U15): ha testo suo e azione Riprova.
  // Il totale oltre la finestra non si tace (U12): si dice quante restano.
  // Il motivo sta anche nel suggerimento, e se ne va con l'errore: una ricerca
  // riuscita dopo non porta quello di prima.
  setTooltip(searchSummaryEl, error ?? "");
  if (error) {
    searchSummaryEl.textContent = t("search.unavailable");
    searchResultsEl.innerHTML = "";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "search-result";
    retry.textContent = `${error} · ${t("app.retry")}`;
    retry.addEventListener("click", () => void runSearch());
    const li = document.createElement("li");
    li.appendChild(retry);
    searchResultsEl.appendChild(li);
    refocus();
    return;
  }
  const counted = total > hits.length
    ? testoP8("search.count_limited", hits.length, total)
    : t("search.count", { count: hits.length });
  searchSummaryEl.textContent =
    hits.length === 0
      ? t(indexing ? "search.indexing" : "search.empty")
      : indexing
        ? `${counted} · ${t("search.indexing")}`
        : counted;

  searchResultsEl.innerHTML = "";
  shownHits = hits;
  const tools = document.createElement("li");
  tools.className = "search-tools";
  // In vista resta l'ordine, che cambia ciò che si legge; le altre quattro
  // azioni stanno nel menu «⋯», ognuna col suo nome e, se è un interruttore,
  // col suo stato.
  if (hits.length > 0) {
    const order = document.createElement("select");
    order.className = "search-action";
    order.setAttribute("aria-label", t("search.sort"));
    for (const mode of SEARCH_SORTS) {
      const option = document.createElement("option");
      option.value = mode;
      option.textContent = t(SORT_LABELS[mode]);
      option.selected = mode === sortMode;
      order.append(option);
    }
    order.addEventListener("change", () => {
      sortMode = SEARCH_SORTS.find((mode) => mode === order.value) ?? "relevance";
      void runSearch();
    });
    tools.append(order);
  }
  const more = document.createElement("button");
  more.type = "button";
  more.className = "search-action search-more";
  more.textContent = "⋯";
  more.setAttribute("aria-label", t("search.more_actions"));
  more.setAttribute("aria-haspopup", "menu");
  more.setAttribute("aria-expanded", "false");
  setTooltip(more, t("search.more_actions"));
  // Gli operatori della barra, detti a parole: la sintassi c'è ed è ricca, ma
  // da un segnaposto non si scopre.
  const toggleSyntax = (): void => {
    syntaxOpen = !syntaxOpen;
    if (syntaxOpen) tools.append(syntaxHelp());
    else tools.querySelector(".search-syntax")?.remove();
  };
  more.addEventListener("click", () => {
    const items: MenuItem[] = [];
    if (hits.length > 0) {
      items.push({
        label: t("search.copy_visible"),
        run: () => {
          void writeClipboardText(shownHits.map((hit) => hit.doc).join("\n"))
            .catch((err: unknown) => notify(
              err instanceof ClipboardUnavailable ? t("search.clipboard_unavailable") : errorText(err, "specie"),
              "guasto",
            ));
        },
      });
    }
    items.push({
      label: t("search.syntax_help"),
      choice: "checkbox",
      checked: syntaxOpen,
      run: toggleSyntax,
    });
    if (hits.length > 0) {
      items.push({
        label: t("search.collapse_results"),
        separator: true,
        choice: "checkbox",
        checked: collapsedResults,
        run: () => {
          collapsedResults = !collapsedResults;
          showSearchResults(hits, error, indexing, total);
        },
      });
      if (!collapsedResults) {
        items.push({
          label: t("search.more_context"),
          choice: "checkbox",
          checked: widerContext,
          run: () => {
            widerContext = !widerContext;
            showSearchResults(hits, error, indexing, total);
          },
        });
      }
    }
    more.setAttribute("aria-expanded", "true");
    showContextMenu(more, items, { onClose: () => more.setAttribute("aria-expanded", "false") });
  });
  tools.append(more);
  if (syntaxOpen) tools.append(syntaxHelp());
  searchResultsEl.append(tools);
  // Le righe si montano **fuori dal documento** e si attaccano in una volta
  // sola. Non è cosmetica: una pagina di cinquanta note con le loro occorrenze
  // sono qualche migliaio di `<li>`, e attaccarli uno per uno a una lista che è
  // già nella pagina vuol dire chiedere al motore di rifare i conti del layout
  // qualche migliaio di volte — a ogni tasto premuto, perché questo pannello si
  // ridisegna mentre si scrive.
  const newItems = document.createDocumentFragment();
  // Il sorgente di ogni nota si legge una volta sola per disegno, e solo con
  // «più contesto» acceso.
  const sources = new Map<string, Promise<Uint8Array>>();
  const sourceOf = (doc: string) => {
    let source = sources.get(doc);
    if (!source) {
      source = api.readDocument(doc).then(({ text }) => new TextEncoder().encode(text));
      sources.set(doc, source);
    }
    return source;
  };
  for (const row of rowsToShow(hits, collapsedResults)) {
    const li = document.createElement("li");
    setTooltip(li, row.doc);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "search-result";
    if (row.occurrence === undefined) {
      const title = document.createElement("span");
      title.className = "hit-title";
      // Omonimi disambiguati (U14): titolo + percorso secondario, mai solo il
      // nome. Lo snippet solo se il provider l'ha fornito.
      title.textContent = pageName(row.doc);
      button.append(title);
      const path = document.createElement("span");
      path.className = "hit-path";
      path.textContent = row.doc;
      button.append(path);
      if (row.snippet !== undefined && row.snippet !== "" && !(widerContext && row.byteEnd !== undefined)) {
        const snippet = document.createElement("span");
        snippet.className = "hit-snippet";
        snippet.appendChild(highlighted(row.snippet, row.highlights ?? []));
        button.append(snippet);
      }
      // Il risultato si trascina come una nota dell'albero: dentro l'app è
      // la nota, fuori il file vero.
      button.draggable = true;
      const doc = row.doc;
      button.addEventListener("dragstart", (event) => {
        if (!event.dataTransfer) return;
        offerOutside(event.dataTransfer, openVaultRoot(), [doc]);
        offerNote(event.dataTransfer, doc);
      });
    } else {
      button.classList.add("hit-occurrence");
      button.textContent = t("search.occurrence", { n: row.occurrence });
    }
    if (widerContext && row.byteOffset !== undefined && row.byteEnd !== undefined) {
      const context = document.createElement("span");
      context.className = "hit-context";
      button.append(context);
      const [start, end] = [row.byteOffset, row.byteEnd];
      // Una nota che non si lascia leggere resta senza contesto: la riga
      // porta comunque all'occorrenza.
      void sourceOf(row.doc).then((source) => {
        const around = occurrenceContext(source, start, end);
        context.replaceChildren(highlighted(around.text, [around.highlight]));
      }, () => context.remove());
    }
    openAt(button, row.doc, row.byteOffset);
    li.appendChild(button);
    if (row.occurrence === undefined) {
      // Le azioni della riga compaiono col puntatore o col fuoco sulla riga:
      // fuori dal giro del Tab, che resta una fermata per risultato, e
      // raggiungibili con → dal risultato (← o Esc per tornare).
      button.setAttribute("aria-keyshortcuts", "ArrowRight");
      const omit = document.createElement("button");
      omit.type = "button";
      omit.tabIndex = -1;
      omit.className = "search-action";
      omit.textContent = t("search.exclude");
      omit.setAttribute("aria-label", t("search.exclude_doc", { doc: row.doc }));
      omit.addEventListener("click", () => {
        changeExclusions(() => excluded.add(row.doc));
      });
      li.appendChild(omit);
      const slash = row.doc.lastIndexOf("/");
      if (slash >= 0) {
        const folder = row.doc.slice(0, slash);
        const omitFolder = document.createElement("button");
        omitFolder.type = "button";
        omitFolder.tabIndex = -1;
        omitFolder.className = "search-action";
        omitFolder.textContent = t("search.exclude_folder", { folder });
        omitFolder.setAttribute("aria-label", t("search.exclude_folder", { folder }));
        omitFolder.addEventListener("click", () => {
          changeExclusions(() => excludedFolders.add(folder));
        });
        li.appendChild(omitFolder);
      }
    }
    newItems.appendChild(li);
  }
  if (total > hits.length) {
    const li = document.createElement("li");
    const more = document.createElement("button");
    more.type = "button";
    more.className = "search-result";
    more.textContent = testoP8("search.more", hits.length, total);
    more.addEventListener("click", () => void runSearchMore());
    li.appendChild(more);
    newItems.appendChild(li);
  }
  // **Non l'ho trovata, creala** (§21.7): il gesto che chiude il giro in
  // omnisearch. Solo a mani davvero vuote — non mentre il vault indicizza, dove
  // la risposta è *non lo so ancora*, e non su un errore, dove non si è cercato
  // affatto — e solo se dal testo esce un nome di nota: `nomeDaCercato` risponde
  // `null` a chi ha scritto solo spazi o solo caratteri che in un nome non ci
  // possono stare, e allora il gesto non si offre.
  //
  // Il nome non è la query così com'è, e la ragione sta in
  // `rules/nome-cercato.ts`: `note.create` prende un **path**, quindi uno slash
  // cercato creerebbe una cartella che nessuno ha chiesto.
  if (!error && hits.length === 0 && !indexing && !searchInputEl.value.trim().startsWith('{"any"')) {
    const name = searchedName(searchInputEl.value);
    if (name) newItems.appendChild(createRow(name));
  }
  // Niente vicoli ciechi: se a togliere i risultati sono le esclusioni, la
  // via d'uscita sta nella lista stessa e non solo nelle etichette sopra.
  const exclusions = excluded.size + excludedFolders.size;
  if (!error && hits.length === 0 && !indexing && exclusions > 0) {
    const li = document.createElement("li");
    li.className = "hit-no-exclusions";
    const clear = document.createElement("button");
    clear.type = "button";
    clear.className = "search-result";
    clear.textContent = t("search.exclusions_clear", { count: exclusions });
    clear.addEventListener("click", () => changeExclusions(() => {
      excluded.clear();
      excludedFolders.clear();
    }));
    li.appendChild(clear);
    newItems.appendChild(li);
  }
  searchResultsEl.appendChild(newItems);
  wireSearchListSelection();
  refocus();
}

/// Ridisegnare la lista butta il pulsante che ha il fuoco. Rende chi lo rimette,
/// a lista nuova: sulla stessa riga se c'è ancora, se no su quella che ha preso
/// il suo posto; dal menu dell'ordine, sul menu.
function focusInList(): () => void {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || !searchResultsEl.contains(focused)) return () => {};
  const rows = (): HTMLElement[] => [...searchResultsEl.querySelectorAll<HTMLElement>(".search-result")];
  const own = focused.closest("li")?.querySelector<HTMLElement>(".search-result");
  if (!own) {
    const control = focused.tagName.toLowerCase();
    return () => (searchResultsEl.querySelector<HTMLElement>(`.search-tools ${control}`) ?? searchInputEl).focus();
  }
  const before = rows();
  const at = before.indexOf(own);
  const text = own.textContent;
  // La stessa nota può avere più righe «Occorrenza 2»: la riga è la sua nota
  // (il titolo più vicino sopra) e il suo testo.
  const note = (all: HTMLElement[], index: number): string => {
    for (let i = index; i >= 0; i--) {
      const path = all[i]!.querySelector(".hit-path")?.textContent;
      if (path) return path;
    }
    return "";
  };
  const doc = note(before, at);
  return () => {
    const after = rows();
    const same = after.findIndex((row, index) => row.textContent === text && note(after, index) === doc);
    (after[same] ?? after[Math.min(at, after.length - 1)] ?? searchInputEl).focus();
  };
}

/// Gli operatori della barra, uno per riga: cosa si scrive e cosa fa.
const SYNTAX = [
  "tag", "folder", "path", "file", "heading", "line", "section", "task", "due",
  "phrase", "regex", "property", "or", "not", "group",
] as const;

function syntaxHelp(): HTMLElement {
  const list = document.createElement("dl");
  list.className = "search-syntax";
  for (const name of SYNTAX) {
    const term = document.createElement("dt");
    const code = document.createElement("code");
    code.textContent = t(`search.syntax.${name}.example`);
    term.append(code);
    const detail = document.createElement("dd");
    detail.textContent = t(`search.syntax.${name}`);
    list.append(term, detail);
  }
  return list;
}

/// Le esclusioni in corso, come etichette che si tolgono con un clic.
function drawExclusions(): void {
  let bar = document.getElementById("search-exclusions");
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "search-exclusions";
    bar.className = "search-exclusions";
    searchSummaryEl.after(bar);
  }
  // Togliendo un'etichetta dalla tastiera il fuoco passa a quella dopo, e
  // dall'ultima alla casella.
  const focused = [...bar.children].indexOf(document.activeElement as Element);
  bar.replaceChildren();
  const chips: [string, () => void][] = [
    ...[...excluded].map((doc): [string, () => void] => [pageName(doc), () => excluded.delete(doc)]),
    ...[...excludedFolders].map((folder): [string, () => void] => [`${folder}/`, () => excludedFolders.delete(folder)]),
  ];
  bar.hidden = chips.length === 0;
  for (const [label, remove] of chips) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "search-chip";
    chip.textContent = `− ${label} ×`;
    chip.setAttribute("aria-label", t("search.exclusion_remove", { name: label }));
    chip.addEventListener("click", () => changeExclusions(remove));
    bar.append(chip);
  }
  if (focused >= 0) {
    ((bar.children[Math.min(focused, chips.length - 1)] as HTMLElement | undefined) ?? searchInputEl).focus();
  }
}

/// La riga «crea questa nota».
///
/// Non si controlla se il nome sia **libero**: lo sa solo il vault, e il comando
/// glielo chiede già — `note.create` usa `create_document`, che su un path
/// occupato fallisce invece di sovrascrivere. È un caso possibile anche a
function createRow(name: string): HTMLElement {
  const li = document.createElement("li");
  li.className = "hit-create";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "search-result";
  const title = document.createElement("span");
  title.className = "hit-title";
  title.textContent = name;
  const desc = document.createElement("span");
  desc.className = "hit-snippet";
  desc.textContent = t("search.create");
  button.append(title, desc);
  button.addEventListener("click", () => {
    rememberSearch(searchInputEl.value);
    // Prima di creare: se la scheda che si vede tiene del testo, resta lei.
    void Promise.resolve(leavesFor(null))
      .then((may) => (may ? createNote(name) : null))
      .then((doc) => {
        if (doc) void openDocument(doc, { gesture: true });
      })
      .catch((e: unknown) => notify(t("search.create_failed", { name, reason: errorText(e, "specie") }), "guasto"));
  });
  li.appendChild(button);
  return li;
}

/// Cliccare (o attivare da tastiera) apre il documento e, se c'è un punto, ci
/// porta il cursore.
///
/// L'offset è in **byte UTF-8** — la valuta di ogni span del modello — e la
/// conversione a posizione della vista la fa `reveal`, la stessa che
/// usano l'outline e `ViewUpdate::Reveal`: la ricerca era l'unico cliente
/// naturale di quel giro e non aveva le coordinate da passargli.
///
/// Aprire non azzera la query (U17): la casella resta per affinare, i
/// risultati restano per tornarci.
function openAt(el: HTMLElement, doc: string, byteOffset?: number): void {
  el.addEventListener("click", () => {
    // La ricerca si ricorda **qui**, non a ogni tasto: questa casella interroga
    // mentre si digita, e una cronologia alimentata da lì si riempirebbe di
    // «r», «ri», «riu». Ciò che vale la pena ricordare è il testo che ha
    // prodotto un'apertura, cioè una ricerca **conclusa** (0086).
    rememberSearch(searchInputEl.value);
    void openDocument(doc, { gesture: true }).then((opened) => {
      if (opened && byteOffset !== undefined) return reveal(doc, { span: { start: byteOffset, end: byteOffset } });
    });
  });
}


/// Pagina successiva della stessa query: oltre-200 trovabile (R06) senza
/// caricare tutto il vault.
async function runSearchMore(): Promise<void> {
  const query = searchInputEl.value.trim();
  if (!query) return;
  const rows = shownHits.length + pageSize();
  let expression: ReturnType<typeof searchExpression>;
  try {
    expression = currentExpression(query);
  } catch (error) {
    if (error instanceof SearchSyntaxError) showIncomplete(error);
    else showSearchResults([], errorText(error, "specie"));
    return;
  }
  const question = questionOf(expression);
  await race.last(async (expected) => {
    type SearchPage = { items: DocumentMatch[]; total: number };
    const indexing = stillIndexing();
    const page: SearchPage | { error: string } = await expected(
      Promise.resolve()
        .then(() => loadHits(expression, rows))
        .catch((e: unknown) => ({ error: errorText(e, "specie") })),
    );
    if ("error" in page) {
      showSearchResults([], page.error);
      return;
    }
    const unfinished = await expected(indexing);
    shownQuestion = question;
    showSearchResults(page.items, null, unfinished, page.total);
  });
}

/// Invio nella casella apre il primo risultato; la lista è una listbox con
/// selezione a frecce (U16): il focus resta nel campo, le frecce muovono la
/// selezione senza spostarlo.
function openFirstResult(): void {
  const first = searchResultsEl.querySelector<HTMLButtonElement>(".search-result");
  // A mani vuote la prima riga è «Crea questa nota» o «Togli le esclusioni»:
  // sono gesti da fare apposta, non un risultato da aprire.
  if (first && !first.closest(".hit-create, .hit-no-exclusions")) first.click();
}

/// Risultati come lista di comandi, non listbox: le righe aprono documenti o
/// eseguono azioni, non selezionano opzioni. Le frecce spostano il focus fra
/// i pulsanti nativi; Esc riporta al campo.
function wireSearchListKeys(lifetime: Lifetime): void {
  searchResultsEl.setAttribute("aria-label", t("search.results"));
  searchResultsEl.tabIndex = -1;
  lifetime.listen(searchResultsEl, "keydown", (e) => {
    const items = [...searchResultsEl.querySelectorAll<HTMLButtonElement>(".search-result")];
    if (items.length === 0) return;
    const current = document.activeElement;
    const at = current instanceof HTMLButtonElement ? items.indexOf(current) : -1;
    // Un'azione di riga (fuori dal Tab): ← ed Esc riportano al suo risultato,
    // → passa all'azione dopo.
    if (current instanceof HTMLButtonElement && current.classList.contains("search-action") &&
        !current.closest(".search-tools")) {
      const row = current.closest("li");
      const actions = [...(row?.querySelectorAll<HTMLButtonElement>(".search-action") ?? [])];
      if (e.key === "ArrowLeft" || e.key === "Escape") {
        e.preventDefault();
        const index = actions.indexOf(current);
        (index > 0 && e.key === "ArrowLeft" ? actions[index - 1] : row?.querySelector<HTMLButtonElement>(".search-result"))?.focus();
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        actions[actions.indexOf(current) + 1]?.focus();
        return;
      }
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = e.key === "ArrowDown" ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
      items[next]?.focus();
    } else if (e.key === "ArrowRight" && at >= 0) {
      const action = items[at]?.closest("li")?.querySelector<HTMLButtonElement>(".search-action");
      if (action) {
        e.preventDefault();
        action.focus();
      }
    } else if (e.key === "Enter" && current instanceof HTMLButtonElement) {
      e.preventDefault();
      current.click();
    } else if (e.key === "Escape") {
      searchInputEl.focus();
    }
  });
}

/// Dopo ogni disegno la prima riga è selezionabile da tastiera senza rubare il
/// focus: il campo resta dov'è (U16), la lista si naviga con Tab/frecce.
function wireSearchListSelection(): void {
  const first = searchResultsEl.querySelector<HTMLButtonElement>(".search-result");
  if (first) first.tabIndex = 0;
}
