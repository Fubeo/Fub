#!/usr/bin/env node
// Ogni listener su un target globale e ogni primitiva asincrona con una
// cancellazione devono dichiarare un proprietario. La guardia legge i sorgenti
// del client unificato e lascia liberi i test, che costruiscono casi negativi.
//
// Limiti noti, senza un parser vero (#509):
// - un globale che arriva da una funzione (`const mq = ensureMedia()`) o da
//   un parametro non è riconosciuto;
// - gli alias si raccolgono per nome in tutto il file, senza ambito: un
//   parametro o un nome locale che si chiama come un alias
//   (`const doc = document` qui, `(doc) => doc.addEventListener(…)` là) dà
//   un falso rosso;
// - un disposer nominato conta come usato se il nome torna nel file, anche
//   dove non lo chiama nessuno: un altro `stop` locale omonimo lo fa
//   sembrare usato;
// - un timer conta come cancellato se il suo nome compare in un `clear…`,
//   senza guardare se quel ramo gira;
// - un `addEventListener` nudo (il globale implicito) conta solo col nome
//   dell'evento scritto come letterale: un nome in una variabile
//   (`addEventListener(type, f)`) è indistinguibile dalla firma di
//   un'interfaccia.

import fs from "node:fs";
import path from "node:path";
import { codeOnly, selfTestCode } from "./ts-code.mjs";

const GATE = "apps/client/src/ui/lifetime.ts";
const SOURCES = "apps/client/src";
const GLOBAL_TARGETS = [
  "document",
  "window",
  "globalThis",
  "self",
  "document.body",
  "document.documentElement",
];

const ALLOWED_TIMER_FILES = new Set([
  // Il toast è un oggetto one-shot: il callback verifica ancora l'identità
  // prima di rimuoversi, quindi non esiste un timer da cancellare altrove.
  "apps/client/src/ui/notify.ts",
  // Il supporto dei test della griglia, che soltanto i test importano:
  // `settle` aspetta un giro di macrotask perché le promesse in volo finiscano,
  // e il timer muore con la promessa che risolve.
  "apps/client/src/editors/grid/test-support.ts",
  // Le attese dei banchi, che soltanto i test importano: ogni giro di
  // `waiter` aspetta un timer che muore con la promessa che risolve.
  "apps/client/src/test-wait.ts",
  // Il supporto delle prove dell'editor del disegno, che soltanto i test
  // importano: aspetta un giro di macrotask con un timer che muore con la
  // promessa che risolve (prima stava nel file di prova, escluso dal controllo).
  "apps/client/src/editors/spatial/tools/editor-test-support.ts",
  // Il supporto delle prove della shell intera, che soltanto i test
  // importano: `settle` aspetta un giro di macrotask con un timer che muore
  // con la promessa che risolve; il risponditore delle conferme ha il suo
  // `clearInterval` (prima stava in `shell.e2e.test.ts`, escluso dal controllo).
  "apps/client/src/shell-e2e-support.ts",
  // Prima di chiudere si toglie il fuoco al campo e si aspetta un giro, perché
  // la scrittura che ne parte cominci: il timer muore con la promessa che
  // risolve, e chi chiude la attende (`leaveField`).
  "apps/client/src/state/hold-surfaces.ts",
  // Una scrittura del disegno finita resta in viaggio per un giro, il tempo che
  // chi l'ha chiesta la metta nel documento: il timer di zero muore con la
  // promessa che risolve, e chi chiude la attende. Cancellarlo allo smontaggio
  // lascerebbe chi chiude ad aspettare una promessa che non si risolve più.
  "apps/client/src/editors/spatial/motore/in-viaggio.ts",
]);

/// I file in cui un ascoltatore sul globale non ha bisogno di una `Lifetime`.
const ALLOWED_GLOBAL_FILES = new Set([
  // L'ingresso del worker dei PDF: il globale è quello del worker, e il suo
  // ascoltatore dei messaggi vive quanto il worker, che il cliente chiude con
  // `terminate()` (`pdf-render-client.ts`).
  "apps/client/src/editors/media/pdf-render-worker.ts",
  // L'ingresso del worker dei documenti, per la stessa ragione: il suo
  // ascoltatore vive quanto il worker, che `engine/load.ts` chiude con
  // `terminate()`.
  "apps/client/src/editors/documenti/engine/worker.ts",
]);

/// `const nome = <un globale>`: la finestra, il documento e i loro figli
/// fissi, il documento o la finestra di un nodo, una `matchMedia(…)`. Anche
/// con gli idiomi di TypeScript dopo il valore: l'asserzione non nulla
/// (`window.visualViewport!`) e `as Tipo` (`el.ownerDocument as Document`),
/// che prima facevano sfuggire l'alias (revisione di GUARDIE-1).
const GLOBAL_ALIAS = new RegExp(
  String.raw`(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;\n]+)?=\s*` +
    String.raw`(?:(?:window|document|globalThis|self)(?:\s*\??\.\s*(?:body|documentElement|defaultView|visualViewport))?` +
    String.raw`|[\w$.#?]*\.\s*(?:ownerDocument|defaultView)(?:\s*\??\.\s*defaultView)?` +
    String.raw`|(?:(?:window|globalThis|self)\s*\??\.\s*)?matchMedia\s*(?:\?\.\s*)?\([^()]*\)(?:\s*\?\?\s*(?:null|undefined))?)` +
    String.raw`(?:\s*!(?!=))?(?:\s+as\s+[\w$.<>[\]|&\s]+?)?\s*[;,\n)]`,
  "g",
);

/// `const { body } = document`, `const { visualViewport: vv } = window`: i
/// figli fissi di un globale presi per destrutturazione. Solo questi nomi:
/// `const { source } = document` è quasi sempre un `document` locale.
const DESTRUCTURED_ALIAS = /(?:const|let|var)\s*\{([^{}]*)\}\s*(?::[^=;\n]+)?=\s*(?:window|document|globalThis|self)\s*[;,\n)]/g;
const FIXED_CHILDREN = new Set(["body", "documentElement", "defaultView", "visualViewport"]);

function destructuredAliases(source) {
  const names = [];
  for (const match of source.matchAll(DESTRUCTURED_ALIAS)) {
    for (const item of match[1].split(",")) {
      const binding = /^\s*([A-Za-z_$][\w$]*)\s*(?::\s*([A-Za-z_$][\w$]*))?\s*(?:=[^,]*)?$/.exec(item);
      if (binding && FIXED_CHILDREN.has(binding[1])) names.push(binding[2] ?? binding[1]);
    }
  }
  return names;
}

function quoted(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/// Le righe logiche del codice: una catena spezzata da Prettier
/// (`window` a capo `.addEventListener(…)`) torna una riga sola, col numero
/// della riga dove comincia. Una riga che comincia con `...` (uno spread) non
/// è una catena: resta una riga sua, come ogni altro argomento a capo. Le
/// righe vuote (anche quelle lasciate da un commento tolto) non spezzano la
/// catena.
function logicalLines(code) {
  const lines = [];
  for (const [index, line] of code.split("\n").entries()) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (lines.length && /^(?:\?\.|\.(?!\.\.))/.test(trimmed)) {
      lines[lines.length - 1].code += trimmed;
    } else {
      lines.push({ line: index + 1, code: trimmed });
    }
  }
  return lines;
}

/// Il tipo scritto fra il nome e il suo `=`: `: number`, `: () => void`.
const ANNOTATION = String.raw`:(?:[^=;]|=>)+`;

/// Il nome di chi chiude una sottoscrizione: assegnato, o dichiarato col suo
/// tipo. Come per i timer, i due punti sono di un tipo solo dopo `const`,
/// `let` o `var`.
const DISPOSER = String.raw`(#?\w*(?:stop|dispose|unsubscribe)\w*)\s*`;
const SUBSCRIBED = String.raw`=(?![=>])\s*[\s\S]*\.\s*subscribe\s*\($`;
const ASSIGNED_DISPOSER = new RegExp(String.raw`(?<![\w$])${DISPOSER}${SUBSCRIBED}`, "i");
const TYPED_DISPOSER = new RegExp(String.raw`\b(?:const|let|var)\s+${DISPOSER}${ANNOTATION}${SUBSCRIBED}`, "i");

const TIMER_CALL = String.raw`(?:[A-Za-z_$][\w$]*\s*\.\s*)?(?:setTimeout|setInterval|requestAnimationFrame|requestIdleCallback)\s*\($`;
/// Il nome a cui va un timer: assegnato, o dichiarato col suo tipo. Il tipo
/// vale solo dopo `const`, `let` o `var`: altrove i due punti sono di un
/// `case`, di un ternario o di una chiave.
const ASSIGNED_TIMER = new RegExp(String.raw`([A-Za-z_$][\w$]*(?:\.#[\w$]+|\.[\w$]+)?)\s*=\s*${TIMER_CALL}`);
const TYPED_TIMER = new RegExp(String.raw`\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*${ANNOTATION}=\s*${TIMER_CALL}`);

const OBSERVER_NEW = String.raw`new\s+(?:(?:window|globalThis|self)\s*\.\s*)?(?:MutationObserver|ResizeObserver|IntersectionObserver|PerformanceObserver)\s*\($`;
/// Il nome a cui va un osservatore, con la stessa regola dei timer.
const ASSIGNED_OBSERVER = new RegExp(String.raw`([A-Za-z_$][\w$]*(?:\.#[\w$]+|\.[\w$]+)?)\s*=\s*${OBSERVER_NEW}`);
const TYPED_OBSERVER = new RegExp(String.raw`\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*${ANNOTATION}=\s*${OBSERVER_NEW}`);

/// Ogni riscontro di `pattern` in `code`, col pezzo dell'istruzione che lo
/// precede, riscontro compreso: chi possiede il secondo primitivo di una riga
/// si cerca nella sua istruzione, non in quella del primo.
function occurrences(code, pattern) {
  return [...code.matchAll(new RegExp(pattern.source, `${pattern.flags}g`))].map((match) => {
    const start = code.lastIndexOf(";", match.index) + 1;
    return { before: code.slice(start, match.index + match[0].length), from: code.slice(match.index) };
  });
}

/// `ownerText` è il testo in cui si cerca chi chiude ciò che il file apre: il
/// file stesso, o tutti i pezzi della classe a cui appartiene (i motori divisi
/// in `engine*.ts`, dove un timer si apre in un pezzo e si chiude in un altro).
export function violations(text, relative, ownerText = text) {
  const names = GLOBAL_TARGETS.map((target) => target.replace(".", "\\s*\\??\\.\\s*")).join("|");
  const globalListener = new RegExp(
    String.raw`(?<![.\w])(${names})\s*\??\.\s*addEventListener\b`,
  );
  const mediaListener = /matchMedia[\s\S]*?\??\.\s*(?:addEventListener|addListener)\b/;
  // Un globale raggiunto per una catena di proprietà (`window.visualViewport`,
  // `document.fonts`), o il documento e la finestra di un nodo
  // (`el.ownerDocument`, `doc.defaultView`): sfuggivano (#509).
  const deepGlobal = /(?<![.\w$])(?:window|document|globalThis|self)(?:\s*\??\.\s*[A-Za-z_$][\w$]*)+?\s*\??\.\s*addEventListener\b/;
  // I globali che si usano senza `window.` davanti: `visualViewport`,
  // `screen.orientation`, `navigator.serviceWorker`. E l'`addEventListener`
  // nudo, che nella pagina è quello della finestra. Sfuggivano (#509).
  const bareGlobal = /(?<![.\w$#])(?:visualViewport|screen|navigator)(?:\s*\??\.\s*[A-Za-z_$][\w$]*)*?\s*\??\.\s*addEventListener\b/;
  const implicitGlobal = /(?<![.\w$#])addEventListener\s*\(\s*["'`]/;
  const nodeGlobal = /\.\s*(?:ownerDocument|defaultView)(?:\s*\??\.\s*[A-Za-z_$][\w$]*)*?\s*\??\.\s*addEventListener\b/;
  const subscription = /\??\.\s*subscribe\s*\(/;
  // `requestIdleCallback` sfuggiva (#509): si cancella con `cancelIdleCallback`.
  const timer = /\b(?:window\s*\.\s*)?(?:setTimeout|setInterval|requestAnimationFrame|requestIdleCallback)\s*\(/;
  // Anche costruito dal globale (`new window.ResizeObserver(f)`), che
  // sfuggiva (#509).
  const observer = /\bnew\s+(?:(?:window|globalThis|self)\s*\.\s*)?(?:MutationObserver|ResizeObserver|IntersectionObserver|PerformanceObserver)\s*\(/;
  const found = [];
  // Commenti e letterali svuotati (`ts-code.mjs`): un commento descrive il
  // primitivo sorvegliato e non è una violazione, ma non deve nemmeno
  // nascondere il codice accanto (`/* … */ window.addEventListener(…)`), e un
  // `clearTimeout(id)` scritto in un commento non rende proprietario nessuno.
  const source = codeOnly(text);
  const owners = ownerText === text ? source : codeOnly(ownerText);
  const original = text.split("\n");
  // I nomi locali dati a un globale o a una `MediaQueryList`
  // (`const doc = document`, `const mq = matchMedia(q)`): un ascoltatore
  // attaccato al nome è un ascoltatore globale (#509). Un globale che arriva
  // da una funzione (`const mq = ensureMedia()`) resta fuori: senza un
  // parser la guardia non sa che cosa torna.
  const aliases = [...[...source.matchAll(GLOBAL_ALIAS)].map((match) => match[1]), ...destructuredAliases(source)];
  const aliasListener = aliases.length
    ? new RegExp(String.raw`(?<![.\w$])(?:${aliases.map(quoted).join("|")})\s*\??\.\s*(?:addEventListener|addListener)\b`)
    : null;
  // Un gestore scritto come proprietà di un globale (`window.onresize = f`):
  // è un ascoltatore come gli altri, e nessuno lo toglie allo smontaggio.
  // Rimetterlo a `null` (o `undefined`) è la sua chiusura, non un ascoltatore.
  const handlerTargets = [...GLOBAL_TARGETS.map((target) => target.replace(".", "\\s*\\.\\s*")), ...aliases.map(quoted)];
  const handlerProperty = new RegExp(
    String.raw`(?<![.\w$])(?:${handlerTargets.join("|")})\s*\.\s*on[a-z]+\s*=(?![=>])(?!\s*(?:null|undefined)\b)`,
  );
  for (const { line: number, code } of logicalLines(source)) {
    const index = number - 1;
    const line = original[index];

    if (
      !ALLOWED_GLOBAL_FILES.has(relative) &&
      (globalListener.test(code) || mediaListener.test(code) || deepGlobal.test(code) || nodeGlobal.test(code) ||
        bareGlobal.test(code) || implicitGlobal.test(code) || handlerProperty.test(code) || aliasListener?.test(code))
    ) {
      found.push({ line: index + 1, kind: "global listener", text: line.trim() });
    }

    for (const { before } of occurrences(code, subscription)) {
      // Un disposer nominato e assegnato è la forma strutturale minima di
      // ownership: una sottoscrizione anonima non ha una porta di uscita.
      // Il nome deve servire a qualcosa: un `const stop = bus.subscribe(f)`
      // che nessuno chiama, passa o restituisce era verde (#509). Basta che
      // il nome torni altrove nel file; che la chiamata arrivi davvero lo
      // dicono i test del modulo.
      const named = TYPED_DISPOSER.exec(before) ?? ASSIGNED_DISPOSER.exec(before);
      const used = named !== null &&
        (owners.match(new RegExp(String.raw`(?<![\w$])${quoted(named[1])}(?![\w$])`, "g"))?.length ?? 0) > 1;
      const owned = used ||
        // Il disposer consegnato a un `Lifetime` che lo chiude allo smontaggio.
        /\b(?:this\s*\.\s*#?)?\w*life\w*\s*\.\s*add\s*\(\s*[\w$.#]+\.subscribe\s*\($/i.test(before) ||
        // Un metodo che inoltra la sottoscrizione ne restituisce il disposer a
        // chi chiama, che ne diventa il proprietario.
        /\bsubscribe\s*:\s*\(?\s*\w*\s*\)?\s*=>\s*[\w$.#]+\.subscribe\s*\($/.test(before);
      if (!owned) found.push({ line: index + 1, kind: "subscription", text: line.trim() });
    }

    for (const { before, from } of occurrences(code, timer)) {
      const assignment = TYPED_TIMER.exec(before) ?? ASSIGNED_TIMER.exec(before);
      // Un timer che non fa altro che registrare su una `Lifetime`
      // (`setTimeout(() => lifetime.listen(…))`): su una vita chiusa quella
      // riga non fa niente. Prima bastava che `lifetime.listen` stesse sulla
      // stessa riga, anche col timer dentro l'ascoltatore, che scatta a vita
      // chiusa (#509). La Vita può stare su un oggetto (`this.lifetime`,
      // `this.#lifetime`) o avere un altro nome (`drag.listen`); un secondo
      // timer sulla stessa riga risponde per sé.
      const ownedByLifetime =
        /^(?:window\s*\.\s*)?(?:setTimeout|requestAnimationFrame|requestIdleCallback)\s*\(\s*\(\s*\)\s*=>\s*\{?\s*(?:this\s*\.\s*)?#?[A-Za-z_$][\w$]*\s*\.\s*listen\s*\(/.test(from);
      const ownedBySchedule = /\boptions\s*\.\s*schedule\b/.test(before);
      let owned = ownedByLifetime || ownedBySchedule || ALLOWED_TIMER_FILES.has(relative);
      if (assignment) {
        const id = quoted(assignment[1]);
        owned ||= new RegExp(
          String.raw`\b(?:clearTimeout|clearInterval|cancelAnimationFrame|cancelIdleCallback)\s*(?:\?\.\s*)?\(\s*${id}\s*\)`,
        ).test(owners);
        // Il timeout di un'attesa conservato nel suo record (`{ …, timer }`) e
        // cancellato da chi consuma quel record (`clearTimeout(x.timer)`).
        owned ||= assignment[1] === "timer" &&
          /\{[^}]*\btimer\s*\}/.test(owners) &&
          /\b(?:clearTimeout|clearInterval)\s*\(\s*[\w$.]+\.timer\s*\)/.test(owners);
      }
      if (!owned) found.push({ line: index + 1, kind: "timer", text: line.trim() });
    }

    for (const { before } of occurrences(code, observer)) {
      // `PerformanceObserver` mancava qui, e il suo `disconnect` non contava.
      const assignment = TYPED_OBSERVER.exec(before) ?? ASSIGNED_OBSERVER.exec(before);
      const owned = assignment &&
        new RegExp(String.raw`\b${quoted(assignment[1])}\s*(?:\?\s*)?\.\s*disconnect\s*\(`).test(owners);
      if (!owned) found.push({ line: index + 1, kind: "observer", text: line.trim() });
    }
  }
  return found;
}

function sourceFiles(directory, found = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const candidate = path.join(directory, entry.name);
    if (entry.isDirectory()) sourceFiles(candidate, found);
    else if (/\.(?:ts|tsx|mts)$/.test(entry.name) && !/\.test\.(?:ts|tsx|mts)$/.test(entry.name)) {
      found.push(candidate);
    }
  }
  return found;
}

/// I casi che la guardia deve vedere e quelli che deve lasciare. Le righe
/// segnate «sfuggiva» passavano verdi con la lettura riga per riga di prima
/// (audit del 20/11, P-25).
function selfTest() {
  const cases = [
    ["un listener globale", 'window.addEventListener("x", f);', 1],
    ["la catena spezzata da Prettier (sfuggiva)", 'window\n  .addEventListener("x", f);', 1],
    ["un commento a blocco prima del codice (sfuggiva)", '/* nota */ window.addEventListener("x", f);', 1],
    ["la catena opzionale (sfuggiva)", 'window?.addEventListener("x", f);', 1],
    ["una URL prima del timer (sfuggiva)", 'const u = "http://x"; setTimeout(f, 1);', 1],
    ["il clear scritto solo in un commento (sfuggiva)", "const t = setTimeout(f, 1);\n// clearTimeout(t)", 1],
    ["il listener in un commento", "// window.addEventListener(…)", 0],
    ["il listener in una stringa", 'const s = "window.addEventListener(";', 0],
    ["il listener di una Vita", 'lifetime.listen(window, "x", f);', 0],
    ["il timer col suo clear", "const t = setTimeout(f, 1);\nclearTimeout(t);", 0],
    ["una sottoscrizione anonima", "bus.subscribe(f);", 1],
    ["una sottoscrizione col disposer", "const stop = bus.subscribe(f);\nlife.add(stop);", 0],
    ["un osservatore senza disconnect", "new ResizeObserver(f);", 1],
    ["un osservatore col disconnect", "const o = new ResizeObserver(f);\no.disconnect();", 0],
    // Uno spread a capo è un argomento come gli altri, non una catena da
    // incollare alla riga prima (revisione #528): incollato, prendeva il
    // disposer nominato là e la sua sottoscrizione anonima spariva.
    ["un argomento a capo", "const stop = merge(\n  parts.map((p) => p.subscribe(f)),\n);", 1],
    ["uno spread a capo (sfuggiva)", "const stop = merge(\n  ...parts.map((p) => p.subscribe(f)),\n);", 1],
    ["la catena opzionale a capo", "const stop = bus\n  ?.subscribe(f);\nstop();", 0],
    ["la catena a capo", "const stop = bus\n  .subscribe(f);\nstop();", 0],
    // Il giro di #509: forme che passavano ancora.
    ["il documento di un nodo (sfuggiva)", 'el.ownerDocument.addEventListener("x", f);', 1],
    ["la finestra di un documento (sfuggiva)", 'doc.defaultView?.addEventListener("x", f);', 1],
    ["un figlio fisso della finestra (sfuggiva)", 'window.visualViewport?.addEventListener("resize", f);', 1],
    ["i caratteri del documento (sfuggiva)", 'document.fonts.addEventListener("loadingdone", f);', 1],
    ["un elemento trovato nel documento", 'document.getElementById("a").addEventListener("x", f);', 0],
    ["la finestra in un nome locale (sfuggiva)", 'const w = window;\nw.addEventListener("x", f);', 1],
    ["il documento di un nodo in un nome locale (sfuggiva)", 'const doc = el.ownerDocument;\ndoc.addEventListener("x", f);', 1],
    ["una matchMedia in un nome locale (sfuggiva)", 'const mq = window.matchMedia(q);\nmq.addEventListener("change", f);', 1],
    ["una matchMedia chiamata con ?. (sfuggiva)", 'const mq = window.matchMedia?.(q);\nmq?.addEventListener("change", f);', 1],
    ["una matchMedia di una finestra con ?. (sfuggiva)", 'const mq = window?.matchMedia(q);\nmq?.addEventListener("change", f);', 1],
    ["una matchMedia di globalThis, o null (sfuggiva)", 'const mq = globalThis.matchMedia?.(q) ?? null;\nmq?.addEventListener("change", f);', 1],
    ["solo il valore di una matchMedia", 'const dark = window.matchMedia?.(q).matches;\ndark.addEventListener("x", f);', 0],
    ["il vecchio addListener (sfuggiva)", "matchMedia(q).addListener(f);", 1],
    ["il nome locale passato a una Vita", 'const mq = matchMedia(q);\nlifetime.listen(mq, "change", f);', 0],
    ["un nome locale per altro", 'const doc = document;\nconst p = doc.createElement("p");', 0],
    ["un disposer che nessuno usa (sfuggiva)", "const stop = bus.subscribe(f);", 1],
    ["un disposer privato usato", "this.#stopBus = bus.subscribe(f);\nthis.#stopBus();", 0],
    ["requestIdleCallback senza cancel (sfuggiva)", "const h = requestIdleCallback(f);", 1],
    ["requestIdleCallback col cancel opzionale", "const h = scope.requestIdleCallback(f);\nscope.cancelIdleCallback?.(h);", 0],
    ["un timer dentro un ascoltatore di una Vita (sfuggiva)", 'lifetime.listen(el, "x", () => setTimeout(f, 100));', 1],
    ["un timer che registra su una Vita", 'setTimeout(() => lifetime.listen(document, "click", f), 0);', 0],
    ["un PerformanceObserver senza disconnect (sfuggiva)", "new PerformanceObserver(f).observe(o);", 1],
    // La revisione di GUARDIE-1: gli idiomi TypeScript dell'alias e i
    // proprietari della Vita che il timer di prima accettava.
    ["un alias con l'asserzione non nulla (sfuggiva)", 'const vv = window.visualViewport!;\nvv.addEventListener("resize", f);', 1],
    ["un alias con `as` (sfuggiva)", 'const doc = el.ownerDocument as Document;\ndoc.addEventListener("x", f);', 1],
    ["un alias con `as` a un tipo generico (sfuggiva)", 'const w = el.ownerDocument.defaultView as Window | null;\nw?.addEventListener("x", f);', 1],
    ["un alias con la catena opzionale (sfuggiva)", 'const doc = el?.ownerDocument;\ndoc?.addEventListener("x", f);', 1],
    ["un alias della finestra con la catena opzionale (sfuggiva)", 'const vv = window?.visualViewport;\nvv?.addEventListener("resize", f);', 1],
    ["un timer che registra sulla Vita dell'oggetto", 'setTimeout(() => this.lifetime.listen(document, "x", f), 0);', 0],
    ["un timer che registra sulla Vita privata", 'setTimeout(() => this.#lifetime.listen(document, "x", f), 0);', 0],
    ["un timer che registra su una Vita con un altro nome", 'setTimeout(() => drag.listen(document, "x", f), 0);', 0],
    ["un'attesa del thread libero che registra su una Vita", 'requestIdleCallback(() => lifetime.listen(document, "x", f));', 0],
    // Il terzo giro di #509: i globali senza `window.`, l'ascoltatore nudo,
    // i gestori come proprietà, l'alias di `self` e per destrutturazione, gli
    // osservatori costruiti dal globale.
    ["il visualViewport senza window (sfuggiva)", 'visualViewport?.addEventListener("resize", f);', 1],
    ["l'orientamento dello schermo (sfuggiva)", 'screen.orientation.addEventListener("change", f);', 1],
    ["il service worker del navigatore (sfuggiva)", 'navigator.serviceWorker.addEventListener("message", f);', 1],
    ["un addEventListener nudo (sfuggiva)", 'addEventListener("resize", f);', 1],
    ["la firma di un'interfaccia", 'interface W { addEventListener(type: "message", l: L): void; }', 0],
    ["il metodo di un altro oggetto", 'el.addEventListener("x", f);\nthis.#addEventListener("y", g);', 0],
    ["un gestore come proprietà della finestra (sfuggiva)", "window.onresize = f;", 1],
    ["un gestore come proprietà del documento (sfuggiva)", "document.onkeydown = (e) => go(e);", 1],
    ["un gestore come proprietà di un alias (sfuggiva)", "const w = window;\nw.onresize = f;", 1],
    ["il gestore della finestra tolto", "window.onresize = null;\ndocument.onkeydown = undefined;", 0],
    ["un confronto col gestore", "if (window.onresize === f) go();", 0],
    ["il gestore di un elemento", "el.onclick = f;", 0],
    ["self in un nome locale (sfuggiva)", 'const scope = self as unknown as WorkerSelf;\nscope.addEventListener("message", f);', 1],
    ["self con una catena (sfuggiva)", 'self.navigator.connection.addEventListener("change", f);', 1],
    ["il body per destrutturazione (sfuggiva)", 'const { body } = document;\nbody.addEventListener("x", f);', 1],
    ["il visualViewport rinominato (sfuggiva)", 'const { visualViewport: vv } = window;\nvv?.addEventListener("resize", f);', 1],
    ["una destrutturazione di un document locale", 'const { source } = document;\nsource.addEventListener("x", f);', 0],
    ["un osservatore dalla finestra (sfuggiva)", "new window.ResizeObserver(f).observe(el);", 1],
    ["un osservatore da globalThis (sfuggiva)", "new globalThis.MutationObserver(f).observe(el);", 1],
    ["un osservatore dalla finestra col disconnect", "const o = new window.ResizeObserver(f);\no.disconnect();", 0],
    ["un PerformanceObserver col disconnect (falso rosso)", "const o = new PerformanceObserver(f);\no.disconnect();", 0],
    ["un osservatore tipato col disconnect", "const o: ResizeObserver = new ResizeObserver(f);\no.disconnect();", 0],
    ["un timer che registra e poi fa altro", 'setTimeout(() => { lifetime.listen(document, "x", f); setTimeout(g, 9); }, 0);', 1],
    // Le righe vuote in mezzo, i tipi scritti e la seconda violazione.
    ["la catena spezzata da un commento (sfuggiva)", 'window\n  // nota\n  .addEventListener("x", f);', 1],
    ["la catena spezzata da una riga vuota", "bus\n\n  .subscribe(f);", 1],
    ["un timer tipato col suo clear (falso rosso)", "const t: number = setTimeout(f, 1);\nclearTimeout(t);", 0],
    ["un timer tipato col tipo del timer (falso rosso)", "let t: ReturnType<typeof setTimeout> = setTimeout(f, 1);\nclearTimeout(t);", 0],
    ["un timer tipato senza clear", "const t: number = setTimeout(f, 1);", 1],
    ["un timer in un `case`", "case a: t = setTimeout(f, 1);\nclearTimeout(t);", 0],
    ["un osservatore in un `case`", "case a: o = new ResizeObserver(f);\no.disconnect();", 0],
    ["un osservatore lasciato in un `case` col nome di uno chiuso (sfuggiva)", "const a = new ResizeObserver(f);\na.disconnect();\ncase a: o = new ResizeObserver(g);", 1],
    ["un disposer in un `case`", "case Mode.stop: dispose = bus.subscribe(f);\ndispose();", 0],
    ["una sottoscrizione lasciata in un `case stop` (sfuggiva)", "const stop = 1;\ncase stop: x = bus.subscribe(f);", 1],
    ["un disposer tipato (falso rosso)", "const stop: () => void = bus.subscribe(f);\nstop();", 0],
    ["un disposer tipato che nessuno usa", "const stop: () => void = bus.subscribe(f);", 1],
    ["due timer, il secondo senza clear (sfuggiva)", "const t = setTimeout(f, 1); setTimeout(g, 2);\nclearTimeout(t);", 1],
    ["due timer col loro clear", "const t = setTimeout(f, 1); const u = setTimeout(g, 2);\nclearTimeout(t); clearTimeout(u);", 0],
    ["due sottoscrizioni, la seconda anonima (sfuggiva)", "const stop = a.subscribe(f); b.subscribe(g);\nstop();", 1],
    ["due osservatori, il secondo senza disconnect (sfuggiva)", "const o = new ResizeObserver(f); new ResizeObserver(g);\no.disconnect();", 1],
    ["un ascoltatore e un timer sulla stessa riga (sfuggiva)", 'window.addEventListener("x", f); setTimeout(g, 1);', 2],
  ];
  const failures = [];
  try {
    selfTestCode();
  } catch (error) {
    failures.push(error.message);
  }
  for (const [label, source, count] of cases) {
    const found = violations(source, "apps/client/src/caso.ts").length;
    if (found !== count) failures.push(`${label}: attese ${count} violazioni, trovate ${found}`);
  }
  if (failures.length) {
    console.error("Autoprova di check-listeners fallita:");
    for (const failure of failures) console.error(`- ${failure}`);
    process.exit(1);
  }
  console.log(`Autoprova di check-listeners riuscita (${cases.length} casi).`);
}

// L'autoprova gira anche prima di ogni controllo vero: costa pochi
// millisecondi, e così la CI e `scripts/check.sh` la eseguono senza un passo
// in più.
selfTest();
if (process.argv.includes("--self-test")) process.exit(0);

const root = process.argv.slice(2).find((arg) => !arg.startsWith("--")) ?? ".";
const sourceRoot = path.join(root, SOURCES);
if (!fs.existsSync(sourceRoot)) {
  console.error(`cannot find ${sourceRoot}: pass the repo root as an argument.`);
  process.exit(2);
}

let problems = 0;
let inspected = 0;
/// I pezzi di una classe divisa a pacchetti (`editors/canvas/engine*.ts`,
/// `editors/grid/engine*.ts`): per la proprietà sono un file solo.
const CLASS_PARTS = /^apps\/client\/src\/editors\/(?:canvas|grid)\/engine[^/]*\.ts$/;
function ownerTextOf(file, relative, text) {
  if (!CLASS_PARTS.test(relative)) return text;
  const dir = path.dirname(file);
  return fs.readdirSync(dir)
    .filter((name) => /^engine[^/]*\.ts$/.test(name) && !/\.test\.ts$/.test(name))
    .sort()
    .map((name) => fs.readFileSync(path.join(dir, name), "utf8"))
    .join("\n");
}

for (const file of sourceFiles(sourceRoot).sort()) {
  const relative = path.relative(root, file).split(path.sep).join("/");
  if (relative === GATE) continue;
  inspected++;
  const text = fs.readFileSync(file, "utf8");
  for (const violation of violations(text, relative, ownerTextOf(file, relative, text))) {
    problems++;
    console.error(`${relative}:${violation.line}: ${violation.kind} without explicit ownership`);
    console.error(`  ${violation.text}`);
  }
}
if (problems > 0) {
  console.error("");
  console.error(`${problems} unowned listeners, subscriptions, timers, or observers.`);
  console.error("Use an owning Lifetime/disposer, or add a narrowly justified allowlist entry.");
  process.exit(1);
}

console.log(`${inspected} sources: every listener, subscription, timer, and observer has explicit ownership.`);
