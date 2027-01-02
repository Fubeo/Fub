// Il canale dati visto dalla shell: si costruisce una `IndexQuery`, si legge
// una `IndexResult`.
//
// Sta accanto a `ipc.ts` e non dentro i pannelli perché la risposta è un
// `variant`, e lo `switch` che ne estrae il caso giusto scritto in ogni
// chiamante è il moltiplicatore che il §16.6 conta: tre righe qui, invece di
// tre `match` con tre messaggi d'errore diversi là.
//
// I pannelli usano le funzioni tipizzate di questo modulo; `queryIndex` resta
// confinata al bordo host e agli helper che aprono le sue risposte.
// Anche le domande di rendering passano da questo modulo, così la risposta
// viene aperta e gli errori di variante hanno una sola forma.
import { api } from "./ipc";
import { openVaultRoot, vaultArg } from "../state/store";
import type {
  DraftInfo,
  HealthIssue,
  EmbedContent,
  RenderedDocument,
  Organization,
  DocumentMatch,
  EntryKind,
  Excerpts,
  FolderScope,
  Heading,
  IndexQuery,
  JobStatus,
  SettingEntry,
  SyntaxForm,
  IndexResult,
  LinkDirection,
  LinkTarget,
  NeighborRef,
  Page,
  Paged,
  QueryExpr,
  ResolvedRef,
  TagCount,
  VaultEntry,
  VaultFolder,
  VaultStatus,
} from "./contract";
import type { HealthCheck } from "./enums.generated";
import { EVERY_DOCUMENT, nameQuery, theseDocuments, type BacklinkRef } from "./contract";
import { parseSearch, type SearchFault, type SearchFaultKind } from "../rules/search-syntax";
import { plainProperty, propertiesInFileOrder } from "../rules/property-value";
import { t, type Key } from "../i18n/strings";

/// Apre la risposta, o dice **cosa** è arrivato invece.
///
/// Un errore qui non è un caso da gestire: è il kernel che ha risposto fuori
/// tema, cioè un difetto. Nominarlo serve a chi lo legge in console, non a chi
/// disegna.
type PayloadOf = {
  [K in IndexResult["kind"]]: Extract<IndexResult, { kind: K }>["value"];
};

/// **Chiedere tutto è una risposta, non un'omissione** (§2.9).
///
/// Fino a ieri la finestra di queste domande era un parametro *opzionale*:
/// ometterlo voleva dire «tutto il vault», e ometterlo è la cosa che si fa
/// senza deciderlo. Il risultato misurato era che il pannello dei comandi
/// chiedeva l'anagrafe intera per riempire un `<datalist>`, il menu degli spazi
/// ogni cartella a ogni profondità, e un livello d'albero tutte le note della
/// cartella — tre superfici che nessuno aveva deciso fossero illimitate.
///
/// Adesso la finestra è il **primo** argomento e non ha default: la prima
/// domanda da farsi non è cosa si chiede ma quanto. Chi vuole davvero tutto lo
/// scrive — è la stessa forma della 0092, dove scrivere ciechi ha smesso di
/// succedere omettendo ed è diventato un caso da nominare.
///
/// # Perché un simbolo e non la stringa che era
///
/// Le domande aperte si contano da fuori (`conteggi.mjs`, `finestre-aperte`:
/// oggi due [conta: finestre-aperte]), e un conto che legge il sorgente vale
/// quanto vale il modo di aggirarlo. Con una costante di stringa il tipo era
/// `"senza-finestra"`, e **scrivere quel letterale al posto della costante
/// compilava**: una domanda aperta in più senza una riga in più per il conto,
/// cioè la trappola che questo repo ha già incontrato dodici volte in un giro
/// solo. Un `unique symbol` non si scrive: si nomina. Il conto e il
/// compilatore stanno d'accordo per costruzione, e non per attenzione.
export const WITHOUT_PAGE = Symbol("senza-finestra");

/// Quanto si vuole di una risposta: una finestra, o tutto avendolo detto.
export type PageWindow = Page | typeof WITHOUT_PAGE;

function pageOf(f: PageWindow): Page | null {
  return f === WITHOUT_PAGE ? null : f;
}

type QueryKind = IndexQuery["kind"];

type PayloadForQuery<K extends QueryKind> =
  K extends "resolve" ? PayloadOf["resolved"] :
  K extends keyof PayloadOf ? PayloadOf[K] :
  never;

function open<K extends keyof PayloadOf>(result: IndexResult, kind: K): PayloadOf[K] {
  if (result.kind !== kind) {
    throw new Error(t("errors.query.wrong_kind", { got: result.kind, want: kind }));
  }
  // Il `kind` combacia, quindi il payload è quello del suo caso: TypeScript non
  // sa restringere un generico su un discriminante, e il cast è l'unico punto
  // in cui glielo si dice.
  const value: unknown = result.value;
  return value as PayloadOf[K];
}

type QueryOf<K extends QueryKind> = Extract<IndexQuery, { kind: K }>;

async function runQuery<K extends QueryKind>(
  request: QueryOf<K>,
  vault: string | undefined = openVaultRoot(),
): Promise<PayloadForQuery<K>> {
  // Il vault è quello aperto quando parte la domanda: l'host risponde con il
  // corrente soltanto se non lo si dice, e «corrente» cambia aprendone un altro
  // (FUB-001).
  const result = await api.queryIndex(request, ...vaultArg(vault));
  const expected = (request.kind === "resolve" ? "resolved" : request.kind) as keyof PayloadOf;
  return open(result, expected) as PayloadForQuery<K>;
}

/// Rende il documento richiesto dalla superficie di lettura.
export async function renderPreview(doc: string): Promise<RenderedDocument> {
  return runQuery({ kind: "render_preview", doc });
}

/// Chiede la proiezione con bersaglio di stampa, non l'anteprima a schermo.
export async function renderPrint(doc: string): Promise<RenderedDocument> {
  return runQuery({ kind: "render_print", doc });
}

/// Rende un ritaglio per un embed, mantenendo l'ancora eventualmente indicata.
export async function renderEmbed(
  page: string,
  heading?: string | null,
  block?: string | null,
): Promise<EmbedContent> {
  return runQuery({ kind: "render_embed", page, heading: heading ?? null, block: block ?? null });
}

/// I documenti che combaciano.
///
/// `excerpts` omesso = `attach`, cioè una risposta completa: è il default del
/// contratto e la cosa giusta per chi mostra dei risultati. Chi mostra dei
/// **nomi** passa `omit` e non fa generare un estratto per riga — sul banco
/// della seduta (`una_ricerca.rs`, fase 5) è la differenza fra 3 e 5 ms su un
/// vault da duemila note, e per una superficie che parte a ogni battuta è la
/// metà del budget spesa per del testo che nessuno disegna.
export async function matchingDocuments(
  matching: QueryExpr,
  window: PageWindow,
  excerpts?: Excerpts,
): Promise<Paged<DocumentMatch>> {
  const query: Extract<IndexQuery, { kind: "documents" }> = {
    kind: "documents",
    matching,
    sort: null,
    select: { kind: "none" },
    page: pageOf(window),
    excerpts,
  };
  return runQuery(query);
}

/// Il testo libero resta testo: soltanto un'espressione JSON con `any`
/// esplicito attraversa il planner come albero. RunSearch dei tag usa questa
/// stessa forma; non si introduce una grammatica `tags:` privata della shell.
/// Una riga che non è una ricerca: la frase dice cosa manca e in che colonna.
export class SearchSyntaxError extends Error {
  constructor(readonly fault: SearchFault) {
    super(t("search.fault", { reason: t(SEARCH_FAULTS[fault.kind]), column: fault.at + 1 }));
    this.name = "SearchSyntaxError";
  }
}

const SEARCH_FAULTS: Record<SearchFaultKind, Key> = {
  "unclosed-quote": "search.fault.unclosed_quote",
  "unclosed-regex": "search.fault.unclosed_regex",
  "unclosed-property": "search.fault.unclosed_property",
  "unclosed-group": "search.fault.unclosed_group",
  "unexpected-close": "search.fault.unexpected_close",
  "dangling-or": "search.fault.dangling_or",
  "empty-value": "search.fault.empty_value",
  "bad-value": "search.fault.bad_value",
  "negated-group": "search.fault.negated_group",
  "too-complex": "search.fault.too_complex",
};

export function searchExpression(input: string, excluded: readonly string[] = [], excludedFolders: readonly string[] = []): QueryExpr {
  const raw = input.trim();
  let expr: QueryExpr;
  if (raw.startsWith('{"any"') || raw.startsWith('{ "any"')) {
    if (raw.length > 32_768) throw new Error(t("errors.query.too_large"));
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !("any" in parsed)
      || !Array.isArray(parsed.any) || parsed.any.length > 32
      || !parsed.any.every((clause: unknown) =>
        !!clause && typeof clause === "object" && "all" in clause
        && Array.isArray(clause.all) && clause.all.length <= 32)) {
      throw new Error(t("errors.query.invalid"));
    }
    expr = parsed as QueryExpr;
  } else {
    // La sintassi della barra (operatori, OR, gruppi, proprietà): la stessa
    // regola del contratto, gemella di `fub_abi::rules::search_syntax`.
    const parsed = parseSearch(raw, true);
    if ("fault" in parsed) throw new SearchSyntaxError(parsed.fault);
    expr = parsed.ok;
  }
  if (excluded.length === 0 && excludedFolders.length === 0) return expr;
  const clauses = expr.any.length === 0 ? [{ all: [] }] : expr.any;
  return {
    any: clauses.map((clause) => ({
      all: [
        ...clause.all,
        ...(excluded.length ? [{ negated: true, predicate: { kind: "docs" as const, docs: [...excluded] } }] : []),
        ...excludedFolders.map((path) => ({
          negated: true,
          predicate: { kind: "folder" as const, path, descendants: true },
        })),
      ],
    })),
  };
}

/// Quante note propone chi propone dei nomi.
///
/// Venti, e il numero è la finestra di ciò che si **guarda**, non di ciò che si
/// cerca: nessuno legge la ventunesima riga di un elenco che si ridisegna
/// mentre si scrive, e la finestra è ciò che tiene il giro per battuta lontano
/// dal costo per risultato misurato dal banco.
const MAX_NAMES = 20;

/// **Le note il cui nome combacia**, dalla più pertinente: il giro per battuta
/// del quick switcher e dell'autocompletamento dei wikilink (§21.5).
///
/// È una funzione sola per le due superfici perché è **una** domanda: se
/// domani il ranking dei nomi cambia — la tolleranza ai refusi della §21.1, i
/// pesi regolabili della §21.6 — cambia qui, e le due superfici lo scoprono
/// insieme invece che una alla volta (0082, 0083).
///
/// L'ordine che torna è quello del kernel, ed è ciò che chi disegna deve
/// **rispettare**: un secondo ordinamento nella shell — il fuzzy di CodeMirror,
/// un `sort` per nome — rimescolerebbe una rilevanza calcolata dove ci sono i
/// dati per calcolarla, e le due ricerche tornerebbero due.
export async function notesByName(text: string, count = MAX_NAMES): Promise<string[]> {
  const written = text.trim();
  // La query vuota non si manda: il provider risponderebbe «nessun predicato
  // di testo», cioè tutto il vault, e sarebbe l'elenco intero rientrato dalla
  // finestra. Chi ha bisogno di mostrare qualcosa a mani vuote lo decide da sé.
  if (!written) return [];
  const page = await matchingDocuments(
    nameQuery(written),
    { offset: 0, limit: count },
    "omit",
  );
  return page.items.map((m) => m.doc);
}

/// L'estensione che un nome di file scritto porta in coda: `Esami.base` →
/// `base`. Le stesse regole che il kernel chiede al predicato `file` (niente
/// punti né barre, al più 32 caratteri), più niente spazi: `Report v1. 2` non
/// è un'estensione.
const WRITTEN_EXTENSION = /^(.+?)\.([^./\\\s]{1,32})$/u;

/// **I documenti il cui file si chiama proprio così**, estensione compresa:
/// `Esami.base`, `Spese e voti.xlsx`, `Archivio/Idea.md`. Con una barra il
/// testo è la coda del path (`Esami/Esami.base`), senza è il nome del file in
/// qualunque cartella; maiuscole e minuscole non contano.
///
/// [`notesByName`] non li trova: il campo `name` dell'indice è il nome della
/// pagina, senza estensione, e il termine `base` non c'è. Qui la domanda al
/// kernel è il nome senza estensione **e** il predicato `file` sull'estensione;
/// il confronto esatto col testo si fa poi sugli id che tornano. Un testo senza
/// estensione non domanda niente. I file che non sono documenti (un PDF,
/// un'immagine) l'indice non li conosce: li dà l'anagrafe dei file.
export async function documentsByFileName(text: string, count = MAX_NAMES): Promise<string[]> {
  const written = text.trim().replace(/^\/+/, "");
  const file = written.split("/").pop() ?? "";
  const parts = WRITTEN_EXTENSION.exec(file);
  const stem = parts?.[1]?.trim();
  if (!parts || !stem) return [];
  const query = nameQuery(stem, false);
  query.any[0]!.all.push({ negated: false, predicate: { kind: "file", extension: parts[2]! } });
  const page = await matchingDocuments(query, { offset: 0, limit: count }, "omit");
  const wanted = written.toLocaleLowerCase();
  return page.items
    .map((m) => m.doc)
    .filter((doc) => {
      const id = doc.toLocaleLowerCase();
      return id === wanted || id.endsWith(`/${wanted}`);
    });
}

/// Le note dentro `folder` (e le sue sottocartelle) il cui nome combacia con
/// `text`, dalla più pertinente; con `text` vuoto, le prime della cartella.
/// È la domanda di `@` per le persone (K5): [`notesByName`] ristretta a una
/// cartella, che la finestra dei venti più pertinenti del vault taglierebbe.
export async function notesInFolder(folder: string, text: string, count = MAX_NAMES): Promise<string[]> {
  const written = text.trim();
  const inFolder = { negated: false, predicate: { kind: "folder" as const, path: folder, descendants: true } };
  const matching: QueryExpr = written
    ? { any: nameQuery(written).any.map((clause) => ({ all: [...clause.all, inFolder] })) }
    : { any: [{ all: [inFolder] }] };
  const page = await matchingDocuments(matching, { offset: 0, limit: count }, "omit");
  return page.items.map((m) => m.doc);
}

/// Le note che hanno la proprietà `key` e il cui nome combacia con `text`
/// (con `text` vuoto, le prime), ognuna col valore indicizzato di `key`. È la
/// domanda dell'editor della Relazione ristretta a un tipo (T35): chi chiede
/// sceglie fra queste con la regola del core, senza rifarla.
export async function notesWithProperty(key: string, text: string, count: number): Promise<{ doc: string; value: unknown }[]> {
  const written = text.trim();
  const has = { negated: false, predicate: { kind: "property" as const, filter: { key, test: { op: "exists" } } } };
  const matching: QueryExpr = written
    ? { any: nameQuery(written).any.map((clause) => ({ all: [...clause.all, has] })) }
    : { any: [{ all: [has] }] };
  const page = await runQuery({
    kind: "documents",
    matching,
    sort: null,
    select: { kind: "keys", keys: [key] },
    page: { offset: 0, limit: count },
    excerpts: "omit",
  });
  return page.items.map((m) => ({ doc: m.doc, value: m.properties?.find((p) => p.key === key)?.value }));
}

/// Le note di [`notesByName`], ognuna con i suoi alias del frontmatter.
///
/// L'indice cerca il nome **e** gli alias nello stesso campo, quindi una nota
/// può tornare per un alias senza che il suo nome contenga ciò che si è scritto:
/// gli alias servono a chi la mostra per dire perché è lì. Stessa domanda,
/// stesso ordine; in più soltanto le due chiavi `aliases` e `alias`.
export async function notesByNameWithAliases(
  text: string,
  count = MAX_NAMES,
): Promise<{ doc: string; aliases: string[] }[]> {
  const written = text.trim();
  if (!written) return [];
  const page = await runQuery({
    kind: "documents",
    matching: nameQuery(written),
    sort: null,
    select: { kind: "keys", keys: ["aliases", "alias"] },
    page: { offset: 0, limit: count },
    excerpts: "omit",
  });
  return page.items.map((m) => ({ doc: m.doc, aliases: aliasesOf(m.properties) }));
}

function aliasesOf(properties: DocumentMatch["properties"]): string[] {
  const value = plainProperty(properties?.find((p) => p.key === "aliases")?.value)
    ?? plainProperty(properties?.find((p) => p.key === "alias")?.value);
  const list = Array.isArray(value) ? value : [value];
  // Un alias scritto come un numero (`aliases: [1984]`) è un nome come gli altri.
  return list
    .map((alias: unknown) => (typeof alias === "number" ? String(alias) : alias))
    .filter((alias): alias is string => typeof alias === "string" && alias.trim() !== "");
}

/// Quali di questi documenti **esistono**, in una domanda sola.
///
/// La foglia `docs` la valuta chi ha i metadati in cache, e la restringe a ciò
/// che conosce: la risposta è l'intersezione. Serve a chi tiene dei path
/// scritti da qualche altra parte — le note appuntate nel sidecar, la folder
/// note che una cartella *potrebbe* avere — e prima si faceva cercandoli dentro
/// l'elenco intero del vault, che è il giro che il §14.4 esiste per togliere.
///
/// `WITHOUT_PAGE` qui non è una rinuncia: la risposta è **già limitata
/// dall'ingresso** — non può contenere più di `docs.length` righe — e una
/// finestra su una lista che il chiamante ha in mano taglierebbe la sua
/// domanda, non la risposta del vault.
export async function existingDocuments(docs: string[]): Promise<Set<string>> {
  if (docs.length === 0) return new Set();
  const page = await matchingDocuments(theseDocuments(docs), WITHOUT_PAGE);
  return new Set(page.items.map((m) => m.doc));
}

/// Le proprietà del frontmatter di una nota come le ha lette l'indice, coi
/// valori semplici di `plainProperty` e nell'ordine del file (il frontespizio
/// e le proprietà dell'esportazione in PDF, T73). Una nota che l'indice non
/// conosce, o senza frontmatter, risponde con l'elenco vuoto; se il sorgente
/// non si legge resta l'ordine dell'indice.
export async function noteProperties(doc: string): Promise<{ key: string; value: unknown }[]> {
  const page = await runQuery({
    kind: "documents",
    matching: theseDocuments([doc]),
    sort: null,
    select: { kind: "all" },
    page: { offset: 0, limit: 1 },
    excerpts: "omit",
  });
  const read = (page.items.find((item) => item.doc === doc)?.properties ?? [])
    .map(({ key, value }) => ({ key, value: plainProperty(value) }));
  if (read.length < 2) return read;
  const source = await api.readDocument(doc, ...vaultArg(openVaultRoot())).then((found) => found.text, () => "");
  return propertiesInFileOrder(read, source);
}

/// I titoli di un documento come li ha letti l'indice, in ordine di sorgente.
///
/// Un id che non è un documento risponde con l'elenco vuoto, come un documento
/// senza titoli: chi deve distinguere i due casi lo chiede a
/// [`existingDocuments`].
export async function documentOutline(doc: string): Promise<Heading[]> {
  return runQuery({ kind: "outline", doc });
}

/// I tag del vault con la loro frequenza.
export async function vaultTags(window: PageWindow): Promise<TagCount[]> {
  const query: Extract<IndexQuery, { kind: "tags" }> = {
    kind: "tags",
    matching: EVERY_DOCUMENT,
    page: pageOf(window),
  };
  return runQuery(query).then((page) => page.items);
}

/// Quante etichette di una nota sola si leggono al più: una nota con più di
/// così ne mostra le prime, e la riga dei dati non diventa un elenco.
const NOTE_TAGS_PAGE: Page = { offset: 0, limit: 200 };

/// Le etichette di una nota, coi nomi come li dà l'indice (senza `#`): la
/// stessa domanda di [`vaultTags`], ristretta a quel documento. Un id che non
/// è nell'indice risponde con l'elenco vuoto.
export async function noteTags(doc: string): Promise<string[]> {
  const query: Extract<IndexQuery, { kind: "tags" }> = {
    kind: "tags",
    matching: theseDocuments([doc]),
    page: NOTE_TAGS_PAGE,
  };
  return runQuery(query).then((page) => page.items.map((tag) => tag.name));
}

/// Quanti collegamenti citano `doc`: il `total` dei backlink, chiedendone uno solo.
/// Dice quante, non quali: l'elenco è della scheda Collegamenti.
export async function backlinkCount(doc: string): Promise<number> {
  return runQuery({ kind: "backlinks", target: doc, page: { offset: 0, limit: 1 } }).then((page) => page.total);
}

/// Le prime `limit` citazioni di `doc`, ciascuna con la frase dove sta: la
/// usa «Nelle note» nella barra destra di un'immagine o di un video.
export async function backlinkRefs(doc: string, limit: number): Promise<readonly BacklinkRef[]> {
  const page = await runQuery({ kind: "backlinks", target: doc, page: { offset: 0, limit } });
  return page.items;
}

/// Quanti collegamenti citano `doc` e, se sono al più `limit` citazioni, quali
/// (`null` se la finestra non le ha prese tutte). Una domanda sola, come
/// [`backlinkCount`]: la usa la testata della lavagna per sapere quali conti
/// un cambio di link può toccare.
export async function backlinkSources(doc: string, limit: number): Promise<{ total: number; sources: string[] | null }> {
  const page = await runQuery({ kind: "backlinks", target: doc, page: { offset: 0, limit } });
  const sources = page.items.length >= page.total ? page.items.map((ref) => ref.source) : null;
  return { total: page.total, sources };
}

/// Lo spazio della foglia dei link nelle proprietà
/// (`fub_abi::query::PROPERTY_LINK_PREDICATE_NS`).
export const PROPERTY_LINK_PREDICATE_NS = "fub:property-link";

/// Le note che legano `doc` nella proprietà `key` (foglia `fub:property-link`),
/// ordinate per id come le dà l'indice, nella finestra `window`; `total` le
/// conta tutte. La chiave passa così com'è, byte per byte: il payload ha solo
/// `targets` e `key` (`PropertyLinkPredicate`, `deny_unknown_fields`). La usa
/// «Collegata da» (`state/relation-linkers.ts`).
export async function relationLinkers(doc: string, key: string, window: Page): Promise<Paged<DocumentMatch>> {
  const matching: QueryExpr = {
    any: [{
      all: [{ negated: false, predicate: { kind: "custom", ns: PROPERTY_LINK_PREDICATE_NS, predicate: { targets: [doc], key } } }],
    }],
  };
  return matchingDocuments(matching, window, "omit");
}

/// I documenti di `among` che `doc` cita adesso (i suoi link uscenti), in una
/// domanda sola. L'indice risponde solo per i documenti che conosce: chi deve
/// sapere degli altri li chiede a [`existingDocuments`].
export async function linkedFrom(doc: string, among: string[]): Promise<Set<string>> {
  if (among.length === 0) return new Set();
  const matching: QueryExpr = {
    any: [{
      all: [
        { negated: false, predicate: { kind: "linked", doc, direction: "outbound" } },
        { negated: false, predicate: { kind: "docs", docs: among } },
      ],
    }],
  };
  const page = await matchingDocuments(matching, WITHOUT_PAGE, "omit");
  return new Set(page.items.map((match) => match.doc));
}

/// I vicini raggiungibili dai `seeds` in `direction` entro `depth` passi (1..=255).
export async function neighbors(
  seeds: readonly string[],
  direction: LinkDirection,
  depth: number,
  window: PageWindow,
): Promise<Paged<NeighborRef>> {
  if (seeds.length === 0) return { items: [], offset: 0, total: 0 };
  const clamped = Math.max(1, Math.min(255, Math.floor(depth)));
  const expr: QueryExpr = {
    any: [{ all: [{ negated: false, predicate: { kind: "docs", docs: [...seeds] } }] }],
  };
  return runQuery({ kind: "neighbors", seeds: expr, direction, depth: clamped, page: pageOf(window) });
}

// `archiDelVault` stava qui: gli archi del grafo in una domanda sola, senza
// finestra. **Non lo chiamava nessuno** — il grafo è un `ViewProvider` dalla
// 0079 (`fub-features/src/graph.rs`) e li chiede da dentro il kernel, dove non
// attraversano il ponte. Una funzione che chiede l'intero vault e che nessuno
// esercita non è codice inerte: è un esempio, e il prossimo pannello lo avrebbe
// copiato perché era il più comodo da copiare. Chi ne avrà bisogno la riscrive
// con la sua finestra, ed è una riga.

/// I lavori lunghi **vivi**, dal più vecchio: quelli che stanno girando e
/// quelli che aspettano un thread libero (§10.3).
///
/// È la **riconciliazione** del centro attività, non il suo canale normale: le
/// righe le muovono gli eventi (`job_started`, `job_progress`, `job_done`), e
/// questa domanda serve quando quel filo si è interrotto — all'apertura del
/// pannello, e dopo un `overflow`, che vuol dire esattamente *richiedi*.
export async function activeJobs(): Promise<JobStatus[]> {
  return runQuery({ kind: "jobs" });
}

/// **Cosa è rimasto non salvato** (§15.2): le bozze che il buffer di crash ha
/// lasciato sul disco.
///
/// Dal canale dati come tutto il resto qui dentro, e non da una porta sua:
/// leggere non è cambiare. Scriverne una invece ha una porta (`saveDraft`),
/// perché quella è una capacità che non esiste e non deve esistere — il testo
/// non salvato è il dato più privato di un vault. `vault` nomina quello di chi
/// ha perso la nota, se intanto se n'è aperto un altro.
export async function unsavedDrafts(vault?: string): Promise<DraftInfo[]> {
  return runQuery({ kind: "drafts" }, vault).then((page) => page.items);
}

/// I problemi che un controllo di salute trova nel vault (§7.2): una riga per
/// problema, sul documento che lo porta. Si legge e basta — correggere è
/// scrivere, e passa dai comandi.
export async function vaultHealth(check: HealthCheck, window: PageWindow): Promise<Paged<HealthIssue>> {
  return runQuery({ kind: "vault_health", check, page: pageOf(window) });
}

/// Com'è configurato questo vault (§11.1): schema, valore che vale adesso, e
/// livello da cui viene, in ordine di chiave.
///
/// È la stessa domanda che fa un plugin, e la fa dallo stesso canale: il
/// pannello delle impostazioni non ha un comando privilegiato che una feature
/// non avrebbe.
export async function settings(plugin?: string): Promise<SettingEntry[]> {
  return runQuery({ kind: "settings", plugin: plugin ?? null });
}

/// Le forme sintattiche effettive di un documento, lette dal montaggio runtime.
export async function syntaxForms(doc: string): Promise<SyntaxForm[]> {
  return runQuery({ kind: "syntax_forms", doc });
}

/// Com'è organizzato questo vault (§11.3): icone, note appuntate, ordinamenti
/// scelti a mano, spazi.
///
/// Dal canale dati e non da un comando suo, come tutto il resto qui dentro:
/// prima era un comando IPC che restituiva il blob intero, cioè una cosa che la
/// shell sapeva chiedere e un provider no.
export async function organizationQuery(): Promise<Organization> {
  return runQuery({ kind: "organization" });
}

/// Cosa nomina questo riferimento, adesso (§13.1): il documento del vault e —
/// quando il riferimento porta un punto — **dove dentro**; oppure `null`.
///
/// `from` è il documento **dentro cui** il riferimento è scritto, e serve ai
/// `path`, che sono relativi alla cartella di chi li ospita; per un wikilink
/// non cambia niente. `null` non è un errore: un link rotto, un URL esterno e
/// una nota rinominata via da sotto danno tutti e tre `null`, e chi ha chiesto
/// decide cosa proporre.
///
/// `at` è la metà di risposta che prima non aveva dove stare (§21.10): un
/// `[[Nota#Sezione]]` o un `[[Nota#^blocco]]` è sempre stato parsato per
/// intero, ma la risposta sapeva dire solo *quale documento* — quindi chi
/// risolveva scartava il resto e il link apriva la nota in cima, in silenzio.
///
/// Prima era `resolve_link`, un comando IPC scritto apposta — cioè la sola
/// risposta sul vault che questa shell sapeva chiedere e un provider no.
export async function resolvedReference(
  target: LinkTarget,
  from?: string,
): Promise<ResolvedRef | null> {
  return runQuery({ kind: "resolve", target, from: from ?? null });
}

/// Cosa c'è nel vault (§14.1, §14.2): l'anagrafe, in ordine di path.
///
/// `of_kind` assente = tutte le specie, allegati e sconosciuti compresi — ed è
/// la ragione per cui questa domanda non è `documents` con un filtro: risponde
/// anche su ciò che nessun provider sa parsare, e un PNG nel vault prima di
/// questa voce semplicemente non esisteva.
///
/// La finestra c'è dal primo giorno ed è la stessa `Page` di ogni altra
/// risposta paginata. Quello che è cambiato col §2.9 è che **non si omette**:
/// chiedere tutto è `WITHOUT_PAGE`, e passare un limite grande resta la cosa
/// sbagliata (un tetto travestito da finestra non dice a nessuno cosa ha
/// lasciato fuori).
export async function vaultEntries(
  window: PageWindow,
  of_kind?: EntryKind,
  within?: FolderScope,
): Promise<Paged<VaultEntry>> {
  const query: Extract<IndexQuery, { kind: "entries" }> = {
    kind: "entries",
    of_kind: of_kind ?? null,
    within: within ?? null,
    page: pageOf(window),
  };
  return runQuery(query);
}

/// Ultima modifica (ms unix) di ogni voce del vault, per id: serve a ordinare
/// risultati che portano solo il nome. Una domanda sola a tutto il vault, quindi
/// si chiede soltanto quando l'ordine per data è davvero scelto.
export async function entryTimes(): Promise<Record<string, number>> {
  const page = await vaultEntries(WITHOUT_PAGE);
  return Object.fromEntries(page.items.map((e) => [e.id, e.mtime]));
}

/// Le cartelle (§14.3), in ordine di path.
///
/// `under` assente = ogni cartella del vault, a ogni profondità: è l'elenco da
/// cui si sceglie (uno spazio, una destinazione). Con `{ path, descendants:
/// false }` è **un level solo**, cioè ciò che serve ad aprire un nodo
/// dell'albero senza chiedere il resto del vault.
///
/// Le cartelle arrivano dal kernel e non si deducono più dai path delle note:
/// una cartella vuota c'è, e una che è rimasta vuota non sparisce.
export async function vaultFolders(
  window: PageWindow,
  under?: FolderScope,
): Promise<Paged<VaultFolder>> {
  const query: Extract<IndexQuery, { kind: "folders" }> = {
    kind: "folders",
    under: under ?? null,
    page: pageOf(window),
  };
  return runQuery(query);
}

/// I figli diretti di una cartella: le sottocartelle e le note, in **una sola
/// coppia di domande** (§14.3, §14.4).
///
/// È la forma che disegna un livello di albero, e le due domande partono
/// insieme perché sono indipendenti: aspettare la prima per fare la seconda
/// raddoppierebbe l'attesa di ogni cartella che si apre.
///
/// **La finestra vale per ciascuna delle due**, e ciò che resta fuori si conta:
/// `altre` non è un dettaglio di disegno, è ciò che permette a chi disegna di
/// dirlo. Un livello troncato in silenzio è una cartella che sembra avere
/// quindici note quando ne ha tremila — cioè il difetto che questa finestra
/// esiste per non introdurre.
export interface FolderContent {
  folders: VaultFolder[];
  notes: string[];
  files: string[];
  otherFolders: number;
  otherNote: number;
  /// Ultima modifica (ms unix) di ogni voce diretta, per l'ordine per data.
  mtimes: Record<string, number>;
}

/// Un livello dell'albero: sottocartelle e **ogni** voce dell'anagrafe, note,
/// allegati e sconosciuti in una finestra sola. Una domanda per specie
/// darebbe tre finestre da allargare separatamente per la stessa cartella.
export async function folderContent(
  path: string,
  window: PageWindow,
): Promise<FolderContent> {
  const scope: FolderScope = { path, descendants: false };
  const [folders, entries] = await Promise.all([
    vaultFolders(window, scope),
    vaultEntries(window, undefined, scope),
  ]);
  return {
    folders: folders.items,
    notes: entries.items.filter((e) => e.kind === "document").map((e) => e.id),
    files: entries.items.filter((e) => e.kind !== "document").map((e) => e.id),
    otherFolders: Math.max(0, folders.total - folders.offset - folders.items.length),
    otherNote: Math.max(0, entries.total - entries.offset - entries.items.length),
    mtimes: Object.fromEntries(entries.items.map((e) => [e.id, e.mtime])),
  };
}

/// Che rapporto ha questo vault con il disco (§9.7): Fub saprebbe che è
/// cambiato da fuori, e cosa non è già riuscito a leggere.
///
/// Passa dal canale dati e non da un comando suo perché la stessa risposta
/// dev'essere visibile a una feature, che di comandi IPC non ne ha nessuno.
export async function vaultStatus(): Promise<VaultStatus> {
  return runQuery({ kind: "vault_status" });
}
