// **L'accessibilità resa**: `axe-core` su ogni scena, in tutte e due le luci
// (§31.1), più i gesti che un browser compie davvero quando si usa la tastiera.
//
//     node bench/a11y.mjs
//     node bench/a11y.mjs --light=dark    # una luce sola, come la CI in due job
//     node bench/a11y.mjs --scene=a,b     # solo le scene nominate, per provarle
//     node bench/a11y.mjs --workers=4     # più pagine in parallelo nello stesso browser
//     node bench/a11y.mjs --parte=1/2     # una scena ogni due, come i job della CI
//     node bench/a11y.mjs --aree=foglio   # le scene di quelle aree (`aree.mjs`)
//
// Una scansione strutturale non basta: il nome può esserci ma il fuoco non
// arrivare mai, un controllo può avere un ruolo valido ma non reagire a Invio,
// e un `aria-disabled` può continuare ad attivare l'azione. Questo banco usa
// axe per tutte le regole applicabili e il browser per il percorso osservabile.
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { findHeld, HELD, inspectHeld } from "./a11y-held.mjs";
import { editorFrameRingGap, modalComboboxGap } from "./a11y-rules.mjs";
import { areeDagliArgomenti, nelleAree } from "./aree.mjs";
import { SCENE, LIGHTS, sceneUrl } from "./scene.mjs";
import { openStage, openPage, prepareScene, assertCsp, OUTPUT, WINDOW } from "./stage.mjs";
import { DEBT, debtExpected, debtKey } from "./a11y-debito.mjs";

/// Le luci da esaminare: tutte e due, o quella che `--light=` nomina.
const ONLY = process.argv.find((arg) => arg.startsWith("--light="))?.slice("--light=".length);
if (ONLY !== undefined && !LIGHTS.includes(ONLY)) {
  throw new Error(`--light=${ONLY}: le luci sono ${LIGHTS.join(" e ")}`);
}
const RUN_LIGHTS = ONLY === undefined ? LIGHTS : [ONLY];

/// Le scene da esaminare: tutte, o quelle che `--scene=` nomina (separate da
/// virgole). Un nome che non è una scena è un errore, non un elenco più corto:
/// altrimenti un refuso darebbe un verde su niente.
const NAMED = process.argv.find((arg) => arg.startsWith("--scene="))?.slice("--scene=".length).split(",");
const unknown = NAMED?.filter((id) => !SCENE.some((s) => s.id === id)) ?? [];
if (unknown.length > 0) throw new Error(`--scene=: ${unknown.join(", ")} non sono scene`);

const workersArg = process.argv.find((arg) => arg.startsWith("--workers="))?.slice("--workers=".length);
const WORKERS = workersArg === undefined ? 1 : Number(workersArg);
if (!Number.isInteger(WORKERS) || WORKERS < 1) {
  throw new Error(`--workers=${workersArg}: vuole un intero >= 1`);
}

/// Una parte delle scene, `--parte=k/n`: la k-esima di n, a scene alterne
/// nell'ordine dell'elenco (una scena ogni n), così le famiglie pesanti si
/// dividono fra le parti. In CI ogni luce gira in più job; il debito non
/// visto si controlla dopo, sulle parti riunite (`a11y-riunisci.mjs`).
const partArg = process.argv.find((arg) => arg.startsWith("--parte="))?.slice("--parte=".length);
const PART = partArg === undefined ? null : (() => {
  const m = /^(\d+)\/(\d+)$/.exec(partArg);
  const k = m ? Number(m[1]) : NaN;
  const n = m ? Number(m[2]) : NaN;
  if (!(n >= 1 && k >= 1 && k <= n)) throw new Error(`--parte=${partArg}: vuole k/n, con 1 <= k <= n`);
  return { k, n };
})();
const inPart = (index) => PART === null || index % PART.n === PART.k - 1;

/// Le aree chieste con `--aree=a,b` (`aree.mjs`): su una PR, quelle che la PR
/// tocca. Si filtra prima di dividere in parti, così le parti restano pari.
const AREAS = areeDagliArgomenti(process.argv);

/// Che cosa si esamina, e dove va il referto.
const SET = {
  scenes: SCENE.filter((s) => nelleAree(s, AREAS)).filter(
    (s, index) => inPart(index) && (NAMED === undefined || NAMED.includes(s.id)),
  ),
  report: join(OUTPUT, "accessibilita"),
};

const REPORT = SET.report;
const require = createRequire(import.meta.url);

const OUTCOMES = {
  clean: "pulita",
  violations: "violazioni",
  opaque: "muta",
  unstable: "instabile",
};

async function main() {
  await rm(REPORT, { recursive: true, force: true });
  await mkdir(REPORT, { recursive: true });

  const axeSource = await readFile(require.resolve("axe-core/axe.min.js"), "utf8");
  if (AREAS) console.log(`Le aree chieste: ${AREAS.join(", ") || "nessuna, niente da guardare"}.`);
  const stage = await openStage();
  const jobs = [];
  for (const light of RUN_LIGHTS) {
    for (const scene of SET.scenes) {
      jobs.push({ light, scene, index: jobs.length });
    }
  }
  const report = new Array(jobs.length);

  try {
    let cursor = 0;
    const worker = async () => {
      let currentLight = null;
      let page = null;
      let size = WINDOW;
      try {
        while (cursor < jobs.length) {
          const job = jobs[cursor++];
          if (job.light !== currentLight) {
            if (page) await page.context().close();
            currentLight = job.light;
            page = await openPage(stage.browser, currentLight);
            size = WINDOW;
          }
          // La finestra è della scena, e chi ne chiede una stretta non la lascia
          // in eredità a quella dopo. Si tocca solo quando cambia: un elenco che
          // non ne dichiara nessuna gira come ha sempre girato.
          const wanted = job.scene.viewport ?? WINDOW;
          if (wanted.width !== size.width || wanted.height !== size.height) {
            await page.setViewportSize(wanted);
            size = wanted;
          }
          report[job.index] = await aScene(page, job.scene, job.light, stage.base, axeSource);
        }
      } finally {
        if (page) await page.context().close();
      }
    };
    await Promise.all(Array.from({ length: Math.min(WORKERS, jobs.length) }, worker));
  } finally {
    await stage.close();
  }

  await writeFile(
    join(REPORT, "accessibilita.json"),
    `${JSON.stringify(
      report.map((r) => ({ ...r, scene: r.scene.id })),
      null,
      2,
    )}\n`,
  );
  return await summary(report);
}

async function aScene(page, scene, light, base, axeSource) {
  const row = {
    scene,
    light,
    examined: 0,
    failures: [],
    declared: [],
    incompletes: [],
    keyboard: [],
  };

  try {
    await prepareScene(page, scene, light, base, sceneUrl);
  } catch (e) {
    row.outcome = OUTCOMES.unstable;
    // Di un'attesa scaduta conta anche che cosa aspettava: la prima riga
    // («Timeout 30000ms exceeded») non lo dice, il registro di Playwright sì.
    const lines = e.message.split("\n");
    const waited = lines.find((line) => /^\s*- waiting for /.test(line));
    row.reason = waited ? `${lines[0]} — ${waited.trim().slice(2)}` : lines[0];
    console.error(`✗ ${scene.id} (${light}): ${row.reason}`);
    return row;
  }

  // Lo script resta nella pagina fra una scena e l'altra, ma non si usa mai
  // una configurazione precedente: ogni passata parte dal documento corrente.
  const hasAxe = await page.evaluate(() => Boolean(window.axe));
  // Valutato come espressione e non con `addScriptTag`: un `<script>` in linea
  // la CSP del banco (quella dell'app) lo rifiuta.
  if (!hasAxe) await page.evaluate(axeSource);

  await paperUnderText(page);
  // Anche ciò che il banco aggiunge per misurare passa dalla CSP: un rifiuto
  // qui cambierebbe la misura senza dirlo.
  try {
    await assertCsp(page);
  } catch (e) {
    await removePaper(page);
    row.outcome = OUTCOMES.unstable;
    row.reason = e.message.replace(/:?\n\s*/g, " — ");
    console.error(`✗ ${scene.id} (${light}): ${row.reason}`);
    return row;
  }
  // Nessuna selezione manuale: una nuova regola axe applicabile deve diventare
  // senza che questo file debba essere aggiornato a mano.
  const outcome = await page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const axe = window.axe;
    const result = await axe.run(document, {
      // Gli iframe sono web_view del catalogo e portano `about:blank`: il
      // documento figlio non appartiene alla superficie che si sta provando.
      iframes: false,
    });
    // `aria-required-children` scende nei figli del DOM, e non sa che un
    // figlio dichiarato da un altro elemento con `aria-owns` sta, per il
    // browser, sotto quell'elemento: la cella aperta della griglia vive nel
    // livello dei segni (sopra le celle) e la sua cella la dichiara sua. La
    // stessa visita di axe, con i suoi giudizi di ruolo, visibilità e fuoco,
    // ma senza i sottoalberi dichiarati altrove: se non resta niente fuori
    // posto il rilievo cade; se resta, resta com'è.
    const ownedElsewhere = (element, root) => {
      for (let node = element; node && node !== root; node = node.parentElement) {
        if (!node.id) continue;
        const owner = document.querySelector(`[aria-owns~="${CSS.escape(node.id)}"]`);
        if (owner && root.contains(owner) && !node.contains(owner)) return true;
      }
      return false;
    };
    const misplaced = (root) => {
      const required = ["row", "rowgroup"];
      const globals = axe.commons.standards.getGlobalAriaAttrs();
      const queue = [...root.children];
      const found = [];
      for (let element; (element = queue.shift()); ) {
        if (ownedElsewhere(element, root)) continue;
        const vNode = axe.utils.getNodeFromTree(element);
        if (!vNode || !axe.commons.dom.isVisibleToScreenReaders(vNode)) continue;
        const role = axe.commons.aria.getRole(vNode, { noPresentational: true });
        const global = globals.some((name) => vNode.hasAttr(name)) || axe.commons.dom.isFocusable(vNode);
        if ((!role && !global) || role === "rowgroup") queue.push(...element.children);
        else if (!required.includes(role)) found.push(element);
      }
      return found;
    };
    const rule = result.violations.find((each) => each.id === "aria-required-children");
    if (rule) {
      // L'albero virtuale di axe vive solo durante una sua visita.
      axe.setup(document);
      try {
        rule.nodes = rule.nodes.filter((node) => {
          const target = typeof node.target[0] === "string" ? document.querySelector(node.target[0]) : null;
          return !(target?.getAttribute("role") === "grid" && misplaced(target).length === 0);
        });
      } finally {
        axe.teardown();
      }
    }
    result.violations = result.violations.filter((rule) => rule.nodes.length > 0);
    return result;
  });

  await removePaper(page);

  const count = (group) => group.reduce((n, r) => n + r.nodes.length, 0);
  row.examined =
    count(outcome.passes) + count(outcome.violations) + count(outcome.incomplete);

  for (const rule of outcome.violations) {
    for (const node of rule.nodes) {
      const issue = describe(rule, node);
      // Il debito dichiarato non attenua le altre violazioni: ogni rilievo
      // non corrispondente a una voce esplicita resta bloccante.
      const declared = issue.rule === "color-contrast"
        ? DEBT.find(
            (d) => d.light === light && d.front === issue.front && d.behind === issue.behind,
          )
        : undefined;
      if (declared) {
        declared.seen = true;
        row.declared.push(issue);
      } else {
        row.failures.push(issue);
      }
    }
  }
  for (const rule of outcome.incomplete) {
    for (const node of rule.nodes) row.incompletes.push(describe(rule, node));
  }

  // axe non può osservare l'ordine del Tab né la sintesi degli eventi
  // d'interazione. Queste prove sono sul DOM reso della stessa scena.
  const semanticFailures = await inspectSemantics(page);
  row.keyboard = await inspectKeyboard(page);
  row.failures.push(...semanticFailures, ...row.keyboard);

  if (row.failures.length > 0) row.outcome = OUTCOMES.violations;
  else if (row.examined === 0) row.outcome = OUTCOMES.opaque;
  else row.outcome = OUTCOMES.clean;

  print(row);
  return row;
}

/// La carta di un foglio è uno pseudo-elemento del riquadro (`.pane::before`),
/// perché è lei a muoversi quando la disposizione cambia (`stage-motion.ts`).
/// axe non legge il colore di uno pseudo-elemento dietro il testo e lascia
/// indeciso il contrasto di tutto ciò che sta sul foglio. Per la sola misura, a
/// scena ferma, la carta passa dallo pseudo-elemento ai fratelli che le stanno
/// sopra, col colore che ha davvero: ciò che si vede non cambia, e axe confronta
/// il testo con la carta vera invece di arrendersi.
async function paperUnderText(page) {
  await removePaper(page);
  await page.evaluate(() => {
    const rules = [".pane::before, .pane::after { background: transparent !important; }"];
    document.querySelectorAll(".pane").forEach((pane, index) => {
      const paper = getComputedStyle(pane, "::before").backgroundColor;
      if (!paper || paper === "rgba(0, 0, 0, 0)" || paper === "transparent") return;
      pane.dataset.benchCarta = String(index);
      rules.push(`.pane[data-bench-carta="${index}"] > :not(.pane-tabs):not(.pane-head) { background-color: ${paper} !important; }`);
    });
    // Un foglio costruito, non un `<style>`: senza il nonce della pagina la
    // CSP del banco lo rifiuterebbe in silenzio, e axe tornerebbe a vedere lo
    // pseudo-elemento invece della carta (e a tacere sul contrasto del foglio).
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(rules.join("\n"));
    Object.defineProperty(window, "__benchCarta", { value: sheet, configurable: true });
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  });
}

/// Toglie la carta messa da `paperUnderText`.
async function removePaper(page) {
  await page.evaluate(() => {
    const sheet = window.__benchCarta;
    if (sheet !== undefined) {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((existing) => existing !== sheet);
      delete window.__benchCarta;
    }
    document.querySelectorAll("[data-bench-carta]").forEach((pane) => delete pane.dataset.benchCarta);
  });
}

/// Un rilievo axe, ridotto a regola e indicazioni che permettono di ripararlo.
function describe(rule, node) {
  const checks = [...(node.any ?? []), ...(node.all ?? []), ...(node.none ?? [])];
  const check = checks.find((c) => c.message || c.data) ?? {};
  const data = check.data ?? {};
  return {
    source: "axe",
    rule: rule.id,
    impact: rule.impact ?? null,
    where: node.target.join(" "),
    text: (node.html ?? "").replace(/\s+/g, " ").slice(0, 120),
    help: rule.help ?? null,
    helpUrl: rule.helpUrl ?? null,
    reason: check.message ?? node.failureSummary ?? null,
    measured: data.contrastRatio ?? null,
    expected: data.expectedContrastRatio ?? null,
    front: data.fgColor ?? null,
    behind: data.bgColor ?? null,
  };
}

/// Cose che il browser può portare al fuoco. Il valore restituito è intenzionale:
/// usa il tabIndex calcolato e non un elenco di classi della shell.
async function inspectSemantics(page) {
  return page.evaluate(() => {
    const issues = [];
    const nativeRole = (el) => {
      const tag = el.tagName.toLowerCase();
      if (tag === "a" && el.hasAttribute("href")) return "link";
      if (tag === "button" || tag === "summary") return "button";
      if (tag === "select") return el.multiple ? "listbox" : "combobox";
      if (tag === "textarea") return "textbox";
      if (tag === "table") return "table";
      if (tag === "input") {
        const type = (el.getAttribute("type") ?? "text").toLowerCase();
        if (["submit", "reset", "button", "image", "file"].includes(type)) return "button";
        return {
          checkbox: "checkbox",
          radio: "radio",
          range: "slider",
          number: "spinbutton",
          search: "searchbox",
        }[type] ?? (type === "hidden" ? null : "textbox");
      }
      // `isContentEditable` è ereditato: i figli di `.cm-content` non sono
      // textbox separati. Consideriamo solo il nodo che dichiara l'attributo.
      const editable = el.getAttribute("contenteditable")?.toLowerCase();
      if (editable && editable !== "false") return "textbox";
      return null;
    };
    const hidden = (el) => {
      // I discendenti di details chiusi conservano talvolta un rettangolo
      // di layout, ma non sono renderizzati né raggiungibili col focus.
      if (!el.checkVisibility()) return true;
      for (let n = el; n; n = n.parentElement) {
        if (n.hidden || n.inert || n.getAttribute("aria-hidden") === "true") return true;
        const style = getComputedStyle(n);
        if (style.display === "none" || style.visibility === "hidden") return true;
      }
      const rect = el.getBoundingClientRect();
      return rect.width === 0 || rect.height === 0;
    };
    const name = (el) => {
      const labelled = el.getAttribute("aria-labelledby");
      if (labelled) {
        const text = labelled
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? "")
          .join(" ")
          .trim();
        if (text) return text;
      }
      for (const attr of ["aria-label", "alt", "title"]) {
        const text = el.getAttribute(attr)?.trim();
        if (text) return text;
      }
      const label = el.closest("label") ??
        (el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null);
      if (label?.textContent?.trim()) return label.textContent.trim();
      if (["INPUT", "TEXTAREA"].includes(el.tagName) &&
          ["submit", "reset", "button"].includes((el.getAttribute("type") ?? "").toLowerCase())) {
        return el.getAttribute("value")?.trim() ?? "";
      }
      return el.textContent?.replace(/\s+/g, " ").trim() ?? "";
    };
    const where = (el) => {
      const id = el.id ? `#${el.id}` : "";
      return `${el.tagName.toLowerCase()}${id}${el.dataset.a11yProbe ? `[${el.dataset.a11yProbe}]` : ""}`;
    };
    const namedRoles = new Set([
      "application", "button", "checkbox", "combobox", "grid", "link", "listbox",
      "menuitem", "option", "radio", "searchbox", "slider", "spinbutton", "switch",
      "tab", "textbox", "treeitem",
    ]);
    const controls = [...document.querySelectorAll("*")].filter((el) => {
      const disabled = el.matches(":disabled");
      const focusable = el.tabIndex >= 0;
      const role = el.getAttribute("role") || nativeRole(el);
      return !hidden(el) && (focusable || role || disabled);
    });

    for (const el of controls) {
      const role = el.getAttribute("role") || nativeRole(el);
      if (!role && el.tabIndex >= 0) {
        issues.push({
          source: "browser",
          rule: "name-role-value",
          where: where(el),
          reason: "un elemento raggiungibile da tastiera non espone un ruolo",
        });
      }
      if (role && namedRoles.has(role) && !name(el)) {
        issues.push({
          source: "browser",
          rule: "accessible-name",
          where: where(el),
          reason: `il controllo ${role} non ha un nome accessibile`,
        });
      }

      const attr = (key) => el.getAttribute(key);
      const validBoolean = (key) => attr(key) === "true" || attr(key) === "false";
      // ARIA ammette «mixed» solo sulla casella (la «Seleziona tutto» di un
      // elenco scelto a metà), non sul pulsante radio né sull'interruttore.
      const validChecked = () => validBoolean("aria-checked") || (role === "checkbox" && attr("aria-checked") === "mixed");
      if (["checkbox", "radio", "switch"].includes(role) &&
          !["INPUT"].includes(el.tagName) && !validChecked()) {
        issues.push({
          source: "browser",
          rule: "aria-value",
          where: where(el),
          reason: `${role} deve esporre aria-checked true/false`,
        });
      }
      if (role === "tab" && !validBoolean("aria-selected")) {
        issues.push({
          source: "browser",
          rule: "aria-value",
          where: where(el),
          reason: "tab deve esporre aria-selected true/false",
        });
      }
      if (role === "combobox" && el.getAttribute("role") && !validBoolean("aria-expanded")) {
        issues.push({
          source: "browser",
          rule: "aria-value",
          where: where(el),
          reason: "combobox deve esporre aria-expanded true/false",
        });
      }
      if (["slider", "spinbutton"].includes(role) &&
          el.tagName !== "INPUT" && !attr("aria-valuenow")) {
        issues.push({
          source: "browser",
          rule: "aria-value",
          where: where(el),
          reason: `${role} deve esporre aria-valuenow`,
        });
      }
    }

    for (const el of document.querySelectorAll("button, input, select, textarea, [role]")) {
      if (hidden(el) || !el.matches(":disabled") || el.hasAttribute("aria-disabled")) continue;
      const tabindex = el.getAttribute("tabindex");
      if (tabindex !== null && Number(tabindex) >= 0) {
        issues.push({
          source: "browser",
          rule: "disabled",
          where: where(el),
          reason: "un controllo disabled non può appartenere all'ordine del Tab",
        });
      }
    }
    return issues;
  });
}

/// Verifica l'ordine effettivo del Tab, il fuoco visibile e l'attivazione
/// prodotta da Invio/Spazio. I click vengono fermati in cattura: si osserva
/// l'evento browser senza aprire modali, cambiare note o mutare la scena.
async function inspectKeyboard(page) {
  const refreshProbes = () => page.evaluate(async (held) => {
    // Lo scroll può montare o smontare controlli virtualizzati.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const hidden = (el) => {
      if (!el.checkVisibility()) return true;
      for (let n = el; n; n = n.parentElement) {
        if (n.hidden || n.inert || n.getAttribute("aria-hidden") === "true") return true;
        const style = getComputedStyle(n);
        if (style.display === "none" || style.visibility === "hidden") return true;
      }
      const rect = el.getBoundingClientRect();
      return rect.width === 0 || rect.height === 0;
    };
    // Un menu dentro una superficie modale (il menu della maniglia: un
    // dialogo col campo della ricerca e, sotto, il menu delle voci) ne è una
    // parte: il giro del Tab è quello della superficie, campo compreso. Lo
    // dice la superficie stessa, che dà il suo nome al menu delle voci. Un
    // menu aperto *da* un dialogo modale (il menu dei profili dello spazio
    // «Esporta in PDF») sta nel suo DOM perché fuori sarebbe inerte, ma ha il
    // suo nome e la sua trappola: il giro del Tab è il suo.
    const ownMenu = (el) => {
      const surface = el.parentElement?.closest("[aria-modal=\"true\"]");
      if (!surface) return false;
      return Boolean(surface.id) && (el.getAttribute("aria-labelledby") ?? "").split(/\s+/).includes(surface.id);
    };
    const modal = [...document.querySelectorAll("[aria-modal=\"true\"], [role=\"menu\"]")]
      .filter((el) => !hidden(el))
      .filter((el) => el.getAttribute("role") !== "menu" || !ownMenu(el))
      .at(-1);
    // Un riquadro che tiene del testo riprende il fuoco: il giro è il suo
    // (`a11y-held.mjs`).
    const scope = modal ?? document.querySelector(`[${held}]`) ?? document;
    const nodes = [...scope.querySelectorAll("*")].filter(
      (el) => !hidden(el) && !el.matches(":disabled") && el.tabIndex >= 0,
    );
    const ordered = nodes
      .map((el, index) => ({ el, index, tabIndex: el.tabIndex }))
      .sort((a, b) => {
        const ap = a.tabIndex > 0;
        const bp = b.tabIndex > 0;
        if (ap !== bp) return ap ? -1 : 1;
        if (ap && a.tabIndex !== b.tabIndex) return a.tabIndex - b.tabIndex;
        return a.index - b.index;
      });
    // Un controllo che nel frattempo si è nascosto (l'editor di una cella che
    // si chiude quando il fuoco esce) terrebbe il numero vecchio, che ora è
    // anche di un altro: `querySelector` troverebbe lui, e il tasto si
    // conterebbe sul controllo sbagliato.
    for (const stale of document.querySelectorAll("[data-a11y-probe]")) delete stale.dataset.a11yProbe;
    ordered.forEach(({ el }, index) => {
      el.dataset.a11yProbe = String(index);
    });
    const describe = (el) => {
      const name = (el.getAttribute("aria-label") || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40);
      const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
      return `${el.tagName.toLowerCase()}${cls ? `.${cls}` : ""}${name ? ` «${name}»` : ""}`;
    };
    return ordered.map(({ el }, index) => ({
      probe: String(index),
      who: describe(el),
      role: el.getAttribute("role"),
      tag: el.tagName,
      disabled: el.getAttribute("aria-disabled") === "true",
      command: ["BUTTON", "SUMMARY"].includes(el.tagName) ||
        ["button", "menuitem", "tab", "checkbox", "radio", "switch"].includes(el.getAttribute("role")),
      link: el.tagName === "A" && el.hasAttribute("href"),
    }));
  }, HELD);
  const failures = [];

  try {
    // Le lettere di Alt di una barra tengono i tasti, come in Office: il
    // primo Tab le chiude e non sposta il fuoco. axe ha già esaminato la
    // scena con le lettere; il percorso del Tab parte dalla barra a riposo,
    // e Esc ce la riporta.
    if (await page.locator("[data-keytips=\"true\"]").count() > 0) await page.keyboard.press("Escape");
    await page.evaluate(() => {
      const active = document.activeElement;
      if (active instanceof HTMLElement) active.blur();
      window.scrollTo(0, 0);
    });
    // Chi perde il fuoco reagisce dopo (l'editor di una cella si conferma e si
    // smonta in un microtask): si aspetta che la pagina si assesti, così il
    // punto di partenza qui sotto non lo sposta il suo smontaggio.
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.evaluate(() => {
      // `blur()` lascia Chromium con il punto di partenza della navigazione
      // precedente. Mettere a fuoco temporaneamente il body riallinea il
      // primo Tab con il primo candidato del documento.
      const body = document.body;
      const previousTabIndex = body.getAttribute("tabindex");
      body.setAttribute("tabindex", "-1");
      body.focus({ preventScroll: true });
      if (previousTabIndex === null) body.removeAttribute("tabindex");
      else body.setAttribute("tabindex", previousTabIndex);
    });
    const held = await findHeld(page);
    await page.evaluate(() => {
      window.__a11yKeyboardProbe = { active: false, target: null, clicks: 0 };
      window.__a11yKeyboardListener = (event) => {
        const probe = window.__a11yKeyboardProbe;
        if (!probe?.active || event.target !== probe.target) return;
        probe.clicks += 1;
        event.preventDefault();
        event.stopImmediatePropagation();
      };
      document.addEventListener("click", window.__a11yKeyboardListener, true);
    });
    // Un composito (la griglia: una sola fermata del Tab, il discendente
    // attivo avanza dentro con `aria-activedescendant`) trattiene il fuoco
    // mentre il Tab interno avanza. Senza questa distinzione ogni Tab interno
    // sembrerebbe un ordine sbagliato; con un'eccezione per scena si
    // nasconderebbe invece una trappola vera. Rilevato l'avanzamento interno,
    // si salta in fondo al composito (Ctrl+End, il gesto che la griglia
    // dichiara) e si esce con un Tab: si verifica l'uscita senza attraversare
    // le celle una alla volta. Se non avanza né il fuoco né il discendente,
    // resta il rilievo di prima.
    let previousProbe = null;
    let previousDescendant = null;
    // L'applicazione che contiene il fuoco di prima (lei stessa o un figlio).
    let previousApp = null;
    // Il combobox di una finestra modale mostra il fuoco col cursore e la
    // riga attiva, non con un anello: i fatti si raccolgono qui nella
    // pagina, il giudizio (stretto, con i suoi casi) sta in
    // `a11y-rules.mjs`, `modalComboboxGap`.
    const readActual = async () => {
      const actual = await readFocused();
      if (actual?.combobox) {
        if (!actual.indicator && modalComboboxGap(actual.combobox) === null) actual.indicator = true;
        delete actual.combobox;
      }
      if (actual?.editorFrame) {
        if (!actual.indicator && editorFrameRingGap(actual.editorFrame) === null) actual.indicator = true;
        delete actual.editorFrame;
      }
      return actual;
    };
    const readFocused = () => page.evaluate(() => {
        const el = document.activeElement;
        // Anche un SVG prende il fuoco: la mappa della base e i suoi segnaposto.
        if (!(el instanceof HTMLElement || el instanceof SVGElement)) return null;
        const hasIndicator = (style, pseudo, after) =>
          style.outlineStyle !== "none" ||
          style.boxShadow !== "none" ||
          pseudo.outlineStyle !== "none" ||
          pseudo.boxShadow !== "none" ||
          after.outlineStyle !== "none" ||
          after.boxShadow !== "none";
        const style = getComputedStyle(el);
        const pseudo = getComputedStyle(el, "::before");
        const after = getComputedStyle(el, "::after");
        // Il fuoco di un iframe è nel documento figlio: Chromium non attiva
        // `:focus-visible` sull'host, ma il suo involucro può osservarlo con
        // `:focus-within` e dipingere lo stesso anello.
        const frameShell = el.tagName === "IFRAME" ? el.parentElement : null;
        // Un Tab verso un iframe fa perdere il focus della finestra ospite,
        // quindi il monitor della shell aggiunge una classe esplicita; il
        // ramo `:focus-within` copre invece il focus programmatico.
        const shellFocused =
          frameShell?.classList.contains("ui-webview-frame--keyboard") ||
          frameShell?.matches(":focus-within");
        const shellIndicator =
          shellFocused &&
          hasIndicator(
            getComputedStyle(frameShell),
            getComputedStyle(frameShell, "::before"),
            getComputedStyle(frameShell, "::after"),
          );
        // Un `treeitem` contiene il suo sottoalbero: un anello attorno a lui
        // cingerebbe la cartella aperta intera, e la pelle lo disegna sulla
        // riga, la sua prima figlia. Solo la prima: una figlia qualunque col
        // suo anello non dice niente del fuoco del padre.
        const row = el.getAttribute("role") === "treeitem" ? el.firstElementChild : null;
        const rowIndicator =
          row !== null &&
          hasIndicator(getComputedStyle(row), getComputedStyle(row, "::before"), getComputedStyle(row, "::after"));
        // Il campo numerico del kit è un `input` dentro la sua scatola, con
        // l'unità e le frecce: l'anello lo dipinge la scatola, con
        // `:has(> input:focus-visible)`, attorno a tutto il campo.
        // Lo stesso per un campo dentro la sua etichetta (`.gfilter` del
        // grafo, la lente e il campo): l'anello è dell'etichetta, `:focus-within`.
        // E per il numero del campo a passi (`.setting-step`, meno e più ai
        // lati): l'anello è del passo intero, `:focus-within`.
        const wrapper = el.parentElement;
        const box =
          wrapper &&
          (wrapper.classList.contains("kit-number-box") ||
            (wrapper.classList.contains("setting-step") && el.tagName === "INPUT") ||
            (wrapper.tagName === "LABEL" && el.tagName === "INPUT"))
            ? wrapper
            : null;
        const boxIndicator =
          box !== null &&
          hasIndicator(getComputedStyle(box), getComputedStyle(box, "::before"), getComputedStyle(box, "::after"));
        // Il campo della data a parole (promemoria, proprietà) ha un filo anche
        // a riposo: conta solo se col fuoco dentro il filo cambia, a confronto
        // con una copia vuota della sua scatola.
        const dateIndicator = (() => {
          if (el.tagName !== "INPUT" || !wrapper?.classList.contains("cm-fub-prop-date-field")) return false;
          const rest = wrapper.cloneNode(false);
          wrapper.after(rest);
          const shadow = getComputedStyle(rest).boxShadow;
          rest.remove();
          return getComputedStyle(wrapper).boxShadow !== "none" && getComputedStyle(wrapper).boxShadow !== shadow;
        })();
        // Un cursore (`input[type=range]`) disegna l'anello sulla sua manopola,
        // `::-webkit-slider-thumb`, che `getComputedStyle` non sa leggere:
        // conta una regola della pelle che dà un'ombra o un contorno alla
        // manopola di questo cursore quando ha il fuoco.
        const thumbIndicator =
          el.tagName === "INPUT" &&
          el.type === "range" &&
          [...document.styleSheets, ...document.adoptedStyleSheets].some((sheet) => {
            let rules;
            try {
              rules = sheet.cssRules;
            } catch {
              return false;
            }
            const walk = (list) =>
              [...list].some((rule) => {
                if (rule.cssRules && !rule.selectorText) return walk(rule.cssRules);
                if (!rule.selectorText || !/box-shadow|outline/.test(rule.style?.cssText ?? "")) return false;
                return rule.selectorText.split(",").some((part) => {
                  const at = part.indexOf("::-webkit-slider-thumb");
                  if (at < 0 || !part.includes(":focus")) return false;
                  try {
                    return el.matches(part.slice(0, at).trim());
                  } catch {
                    return false;
                  }
                });
              });
            return walk(rules);
          });
        // Un nodo SVG non ha anello: il fuoco lo disegna il tratto di un suo
        // pezzo (`.lgv-n:focus-visible .lgv-d` nel grafo locale). Conta una
        // regola `:focus-visible <pezzo>` che combacia con l'elemento, con un
        // pezzo presente dentro di lui e un tratto, un anello o un'ombra.
        const svgPartIndicator =
          el instanceof SVGElement &&
          [...document.styleSheets, ...document.adoptedStyleSheets].some((sheet) => {
            let rules;
            try {
              rules = sheet.cssRules;
            } catch {
              return false;
            }
            const walk = (list) =>
              [...list].some((rule) => {
                if (rule.cssRules && !rule.selectorText) return walk(rule.cssRules);
                if (!rule.selectorText || !/(^|[\s;])(stroke|outline|box-shadow)/.test(rule.style?.cssText ?? "")) return false;
                return rule.selectorText.split(",").some((part) => {
                  const at = part.indexOf(":focus-visible ");
                  if (at < 0) return false;
                  try {
                    const head = part.slice(0, at + ":focus-visible".length).trim();
                    const tail = part.slice(at + ":focus-visible ".length).trim();
                    return el.matches(head) && tail !== "" && el.querySelector(tail) !== null;
                  } catch {
                    return false;
                  }
                });
              });
            return walk(rules);
          });
        const descendantId = el.getAttribute("aria-activedescendant");
        const descendant = descendantId ? document.getElementById(descendantId) : null;
        // Un composito col discendente attivo mostra il fuoco su di lui (la
        // griglia: il bordo della cella attiva), non con un anello attorno a
        // tutto il riquadro.
        const descendantIndicator =
          descendant !== null &&
          hasIndicator(getComputedStyle(descendant), getComputedStyle(descendant, "::before"), getComputedStyle(descendant, "::after"));
        // La griglia dei fogli disegna il fuoco coi pezzi del motore dei segni
        // (`editors/grid/grid-motion.ts`): l'anello della cella attiva, o il
        // rettangolo della selezione quando è la cella sola, sono elementi a
        // parte sopra la cella, non un'ombra della cella. Conta un pezzo che
        // si vede e tocca il bordo della cella attiva.
        const markIndicator =
          descendant !== null &&
          el.classList.contains("grid-viewport") &&
          (() => {
            const cell = descendant.getBoundingClientRect();
            return [...el.querySelectorAll(".grid-mark-ring, .grid-mark-edge")].some((mark) => {
              if (mark.hidden) return false;
              const look = getComputedStyle(mark);
              const box = mark.getBoundingClientRect();
              return look.visibility === "visible" && Number(look.opacity) > 0 && box.width > 0 && box.height > 0 &&
                box.right >= cell.left - 2 && box.left <= cell.right + 2 && box.bottom >= cell.top - 2 && box.top <= cell.bottom + 2;
            });
          })();
        const indicator =
          (el.matches(":focus-visible") && (hasIndicator(style, pseudo, after) || rowIndicator || boxIndicator || dateIndicator || thumbIndicator || svgPartIndicator || descendantIndicator || markIndicator)) ||
          (el.tagName === "IFRAME" && shellIndicator);
        // I fatti del combobox, per l'eccezione della finestra modale: solo
        // per un campo combobox senza un indicatore suo.
        const lookOf = (node) => {
          const s = getComputedStyle(node);
          const sides = ["Top", "Right", "Bottom", "Left"];
          const drawn = sides.filter((side) => s[`border${side}Style`] !== "none" && parseFloat(s[`border${side}Width`]) > 0);
          return {
            background: s.backgroundColor,
            backgroundImage: s.backgroundImage,
            border: drawn.length === 0 ? "none" : sides.map((side) => `${s[`border${side}Width`]} ${s[`border${side}Style`]} ${s[`border${side}Color`]}`).join(", "),
            outline: s.outlineStyle === "none" ? "none" : `${s.outlineWidth} ${s.outlineStyle} ${s.outlineColor}`,
            boxShadow: s.boxShadow,
          };
        };
        let combobox = null;
        if (!indicator && el.tagName === "INPUT" && el.getAttribute("role") === "combobox") {
          const controlsId = el.getAttribute("aria-controls");
          const list = controlsId ? document.getElementById(controlsId) : null;
          const dialog = el.closest('[role="dialog"]');
          const rect = el.getBoundingClientRect();
          let activeFacts = null;
          if (descendantId) {
            if (descendant === null) activeFacts = { exists: false };
            else {
              const owner = descendant.closest('[role="listbox"]');
              const other = owner
                ? [...owner.querySelectorAll('[role="option"]')].find((one) => one !== descendant && !one.matches(":hover")) ??
                  [...owner.querySelectorAll('[role="option"]')].find((one) => one !== descendant) ??
                  null
                : null;
              const highlight = owner?.querySelector(":scope > .kit-list-highlight") ?? null;
              activeFacts = {
                exists: true,
                look: lookOf(descendant),
                otherLook: other ? lookOf(other) : null,
                highlight: highlight
                  ? {
                      hidden: highlight.hidden || getComputedStyle(highlight).display === "none" || getComputedStyle(highlight).visibility !== "visible",
                      look: lookOf(highlight),
                      sameSize:
                        Math.abs(highlight.offsetWidth - descendant.offsetWidth) <= 1 &&
                        Math.abs(highlight.offsetHeight - descendant.offsetHeight) <= 1 &&
                        descendant.offsetWidth > 0 &&
                        descendant.offsetHeight > 0,
                    }
                  : null,
              };
            }
          }
          combobox = {
            tag: el.tagName,
            role: el.getAttribute("role"),
            focusVisible: el.matches(":focus-visible"),
            readOnly: el.readOnly,
            disabled: el.disabled,
            caretColor: style.caretColor,
            color: style.color,
            width: rect.width,
            height: rect.height,
            visibility: style.visibility,
            controls: list?.getAttribute("role") ?? null,
            dialog: dialog ? { modal: dialog.getAttribute("aria-modal") } : null,
            descendant: activeFacts,
          };
        }
        // I fatti dello scroller dell'editor di testo, per l'anello che
        // disegna l'editor: solo per un `.cm-scroller` senza un anello suo.
        let editorFrame = null;
        if (!indicator && el.classList.contains("cm-scroller")) {
          const frame = el.parentElement;
          const veil = frame ? getComputedStyle(frame, "::after") : null;
          editorFrame = {
            focusVisible: el.matches(":focus-visible"),
            frame: frame?.classList.contains("cm-editor") ?? false,
            after: veil
              ? {
                  content: veil.content,
                  display: veil.display,
                  position: veil.position,
                  top: veil.top,
                  right: veil.right,
                  bottom: veil.bottom,
                  left: veil.left,
                  outlineStyle: veil.outlineStyle,
                  outlineWidth: veil.outlineWidth,
                  boxShadow: veil.boxShadow,
                }
              : null,
          };
        }
        return {
          combobox,
          editorFrame,
          probe: el.dataset.a11yProbe ?? null,
          indicator,
          descendant: descendant
            ? `${descendantId}:${descendant.getAttribute("aria-rowindex")}:${descendant.getAttribute("aria-colindex")}`
            : null,
          composite: el.getAttribute("role") === "grid" && descendant !== null,
          // Un'applicazione tiene i suoi tasti, Tab compreso: il foglio del
          // disegno percorre gli oggetti con Tab, ed esce dopo l'ultimo, che
          // Fine raggiunge.
          application: el.getAttribute("role") === "application",
          // L'applicazione che contiene il fuoco, lui compreso: la lavagna
          // porta il Tab sulle sue schede, figlie della tela.
          app: el.closest('[role="application"]')?.dataset.a11yProbe ?? null,
          // Il testo di un documento Word tiene il Tab (rientra, come in una
          // nota) e lo lascia uscire dopo Esc (`editors/core/tab-exit.ts`).
          textExit: el.matches("textarea.dx-ime"),
          // Un campo dell'ora o del giorno del browser ha più parti, e il Tab
          // le passa una alla volta senza cambiare controllo.
          parts: el.matches('input:is([type="time"], [type="date"], [type="datetime-local"], [type="month"], [type="week"])'),
        };
      });
    let candidates = await refreshProbes();
    for (let index = 0, visited = 0; index < candidates.length; visited += 1) {
      if (visited >= 10_000) {
        failures.push({ source: "browser", rule: "tab-order", where: "document", reason: "Il percorso Tab non termina" });
        break;
      }
      let expected = candidates[index];
      await page.keyboard.press("Tab");
      let actual = await readActual();
      // La testata della pagina viene prima del testo
      // (`editors/text/tab-exit.ts`): Tab dalla sua ultima voce torna nel
      // testo, che non è una fermata a sé (il fuoco sta sul contenuto,
      // l'anello sullo scroller). Dal testo si esce come chi scrive: Esc, poi
      // Tab, verso il primo controllo che nel documento segue l'editor; se
      // davanti c'è un pannello aperto («/», colori, guida o blocco in mano),
      // i primi Esc chiudono quelli prima di armare l'uscita.
      if (actual?.probe === null && previousProbe !== null) {
        const backToText = await page.evaluate((probe) => {
          const content = document.activeElement?.closest(".cm-content");
          const editor = content?.closest(".cm-editor");
          const before = document.querySelector(`[data-a11y-probe="${probe}"]`);
          const header = content?.querySelector(":scope > .cm-fub-page");
          if (!editor || !header?.contains(before)) return false;
          editor.setAttribute("data-a11y-uscita", "");
          return true;
        }, previousProbe);
        if (backToText) {
          let hadOverlay = false;
          let wasFocused = false;
          for (let esc = 0; esc < 4; esc += 1) {
            const state = await page.evaluate(() => {
              const editor = document.querySelector("[data-a11y-uscita]");
              const inside = Boolean(editor && document.activeElement?.closest(".cm-editor") === editor);
              const armed = Boolean(editor?.querySelector(":scope > .cm-announced > .cm-fub-tab-exit"));
              const overlay = Boolean(document.querySelector(".slash-panel, .kit-popover, .cm-fub-block-lift, .cm-fub-ghost, .cm-tooltip-autocomplete"));
              const focused = Boolean(document.getElementById("app")?.hasAttribute("data-focus-mode"));
              return { inside, armed, overlay, focused };
            });
            if (!state.inside || state.armed) break;
            if (esc === 0) wasFocused = state.focused;
            else if (wasFocused || !hadOverlay) break;
            hadOverlay = state.overlay;
            await page.keyboard.press("Escape");
          }
          await page.keyboard.press("Tab");
          candidates = await refreshProbes();
          const after = await page.evaluate(() => {
            const editor = document.querySelector("[data-a11y-uscita]");
            if (!editor) return null;
            editor.removeAttribute("data-a11y-uscita");
            for (const one of document.querySelectorAll("[data-a11y-probe]")) {
              if (!editor.contains(one) && (editor.compareDocumentPosition(one) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0) return one.dataset.a11yProbe;
            }
            return "";
          });
          actual = await readActual();
          // L'editor era l'ultima fermata: il percorso è finito.
          if (after === "") break;
          const next = candidates.find((one) => one.probe === after);
          if (next) expected = next;
        }
      }
      if (actual?.probe === null) {
        await refreshProbes();
        actual = await readActual();
      }
      // Anno, mese, giorno, ore, minuti, metà del giorno e il calendario: di più
      // non ce n'è, e un campo che tiene ancora il Tab resta rosso.
      for (let part = 0; part < 7 && actual?.parts && actual.probe === previousProbe; part += 1) {
        await page.keyboard.press("Tab");
        actual = await readActual();
      }
      if (
        actual?.composite &&
        actual.probe !== expected.probe &&
        actual.probe === previousProbe &&
        actual.descendant !== previousDescendant
      ) {
        // L'ultima cella la sa il motore, e la griglia lo aspetta: le risposte
        // che la scena tiene ferme per la foto si lasciano andare qui, e il
        // Tab parte quando la cella attiva si è spostata e resta la stessa per
        // due fotogrammi di fila. Se non si sposta (è già l'ultima, o Ctrl+End
        // non risponde) si preme lo stesso: dall'ultima cella esce, da ogni
        // altra resta il rilievo.
        await page.keyboard.press("Control+End");
        await page.evaluate(() => {
          window.__a11yLastCell = null;
          window.bench?.releaseAll?.();
        });
        await page.waitForFunction((before) => {
          const id = document.activeElement?.getAttribute("aria-activedescendant");
          const cell = id ? document.getElementById(id) : null;
          const now = cell && `${id}:${cell.getAttribute("aria-rowindex")}:${cell.getAttribute("aria-colindex")}`;
          const still = now !== null && now !== before && now === window.__a11yLastCell;
          window.__a11yLastCell = now;
          return still;
        }, actual.descendant, { timeout: 5_000 }).catch((error) => {
          if (error?.name !== "TimeoutError") throw error;
          console.log("  nota: Ctrl+End non ha spostato la cella attiva");
        });
        // Le risposte arrivate possono accendere o spegnere controlli: i numeri
        // si rifanno, e l'uscita attesa è la fermata che ora segue il foglio.
        candidates = await refreshProbes();
        const sheet = await readActual();
        if (sheet?.composite && sheet.probe !== null) expected = candidates[Number(sheet.probe) + 1] ?? expected;
        await page.keyboard.press("Tab");
        actual = await readActual();
        if (actual?.probe === null) {
          await refreshProbes();
          actual = await readActual();
        }
      }
      if ((actual?.application || actual?.textExit) && actual.probe !== expected.probe && actual.probe === previousProbe) {
        // Il Tab trattenuto può cambiare la scena: sul foglio del disegno
        // nasconde barra e colonna, come in VectorCraft. I numeri si rifanno
        // allora sui controlli rimasti, e l'uscita attesa è il primo
        // controllo che nel documento segue l'applicazione, fuori da lei.
        await page.evaluate(() => {
          const el = document.activeElement;
          (el?.closest('[role="application"]') ?? (el?.matches("textarea.dx-ime") ? el : null))?.setAttribute("data-a11y-uscita", "");
        });
        // Un gesto in corso sulla pagina (il lazo, un oggetto in mano) o l'intestazione aperta prendono il
        // primo Esc, come i pannelli qui sopra: è il secondo a concedere l'uscita.
        if (actual.textExit && (await page.locator(".dx[data-drag], .dx-hf[data-on]").count()) > 0) await page.keyboard.press("Escape");
        await page.keyboard.press(actual.textExit ? "Escape" : "End");
        await page.keyboard.press("Tab");
        candidates = await refreshProbes();
        const after = await page.evaluate(() => {
          const app = document.querySelector("[data-a11y-uscita]");
          if (!app) return null;
          app.removeAttribute("data-a11y-uscita");
          for (const one of document.querySelectorAll("[data-a11y-probe]")) {
            if (!app.contains(one) && (app.compareDocumentPosition(one) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0) return one.dataset.a11yProbe;
          }
          return "";
        });
        actual = await readActual();
        // L'applicazione era l'ultima fermata: il percorso è finito.
        if (after === "") break;
        const next = candidates.find((one) => one.probe === after);
        if (next) {
          expected = next;
          previousApp = null;
        }
      }
      // Un'applicazione che porta il Tab sui suoi figli in un ordine suo (la
      // lavagna: le schede in ordine di lettura, non del documento) si
      // percorre fino all'uscita, guardando l'anello di ogni fermata; uscita,
      // il Tab deve arrivare sul primo controllo dopo di lei. Un fuoco che
      // non esce mai finisce nel limite delle visite, come una trappola.
      if (actual && actual.probe !== expected.probe && previousApp !== null) {
        while (actual?.app === previousApp && visited < 10_000) {
          if (!actual.indicator) {
            failures.push({
              source: "browser",
              rule: "focus-visible",
              where: `[${actual.probe}]`,
              reason: "il fuoco da tastiera non ha un indicatore visibile",
            });
          }
          await page.keyboard.press("Tab");
          visited += 1;
          actual = await readActual();
          if (actual?.probe === null) {
            candidates = await refreshProbes();
            actual = await readActual();
          }
        }
        if (visited >= 10_000) {
          failures.push({ source: "browser", rule: "tab-order", where: "document", reason: "Il percorso Tab non esce dall'applicazione" });
          break;
        }
        const after = await page.evaluate((probe) => {
          const app = document.querySelector(`[data-a11y-probe="${probe}"]`);
          if (!app) return null;
          let last = Number(probe);
          for (const inner of app.querySelectorAll("[data-a11y-probe]")) last = Math.max(last, Number(inner.dataset.a11yProbe));
          return String(last + 1);
        }, previousApp);
        const next = candidates.find((one) => one.probe === after);
        // L'applicazione era l'ultima fermata: il percorso è finito.
        if (!next) break;
        expected = next;
      }
      // La fermata attesa non c'è più: un controllo di passaggio (un avviso
      // che si chiude da sé dopo qualche secondo) era nell'elenco quando lo
      // si è fatto, e su un runner lento se n'è andato prima del Tab. Non è
      // un ordine sbagliato: si rifà l'elenco e si controlla che il fuoco sia
      // sulla fermata che ora segue la precedente, o sul nulla se non ne
      // segue nessuna.
      if ((!actual || actual.probe !== expected.probe) && previousProbe !== null) {
        const gone = await page.evaluate(([before, wanted]) => {
          if (document.querySelector(`[data-a11y-probe="${wanted}"]`)) return false;
          document.querySelector(`[data-a11y-probe="${before}"]`)?.setAttribute("data-a11y-prima", "");
          return true;
        }, [previousProbe, expected.probe]);
        if (gone) {
          console.log(`  nota: [${expected.probe}] ${expected.who} è sparito durante il giro del Tab; rifaccio l'elenco`);
          candidates = await refreshProbes();
          const before = await page.evaluate(() => {
            const el = document.querySelector("[data-a11y-prima]");
            el?.removeAttribute("data-a11y-prima");
            return el?.dataset.a11yProbe ?? null;
          });
          actual = await readActual();
          if (before !== null) {
            previousProbe = before;
            const next = candidates.find((one) => one.probe === String(Number(before) + 1));
            if (!next && actual?.probe == null) break;
            if (next) expected = next;
          }
        }
      }
      if (!actual || actual.probe !== expected.probe) {
        // Chi erano la fermata di prima, quella attesa e il fuoco di adesso:
        // un fuoco finito sul nulla di solito è un controllo rifatto dalla
        // vista, e senza i nomi la ripetizione su un runner lento non si
        // capisce.
        const who = await page.evaluate(([before, wanted]) => {
          const describe = (el) => {
            if (!el) return "sparito dal DOM";
            const name = (el.getAttribute("aria-label") || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40);
            const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
            return `${el.tagName.toLowerCase()}${cls ? `.${cls}` : ""}${name ? ` «${name}»` : ""}`;
          };
          return {
            before: before === null ? "nessuna" : describe(document.querySelector(`[data-a11y-probe="${before}"]`)),
            wanted: describe(document.querySelector(`[data-a11y-probe="${wanted}"]`)),
            now: document.activeElement && document.activeElement !== document.body ? describe(document.activeElement) : "body",
          };
        }, [previousProbe, expected.probe]);
        failures.push({
          source: "browser",
          rule: "tab-order",
          where: actual?.probe ? `[${actual.probe}]` : "document",
          reason:
            `Tab atteso su [${expected.probe}], arrivato su ${actual?.probe ?? "nessun elemento"}` +
            ` (prima [${previousProbe}] ${who.before}; atteso ${who.wanted}; fuoco su ${who.now})`,
        });
        break;
      }
      if (!actual.indicator) {
        // Chi è la fermata senza anello, e dentro che cosa: col solo numero
        // un rosso della CI non si ritrova senza rifare il giro.
        const who = await page.evaluate((probe) => {
          const describe = (el) => {
            if (!el) return "sparito dal DOM";
            const name = (el.getAttribute("aria-label") || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40);
            const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
            return `${el.tagName.toLowerCase()}${cls ? `.${cls}` : ""}${name ? ` «${name}»` : ""}`;
          };
          const el = document.querySelector(`[data-a11y-probe="${probe}"]`);
          return `${describe(el)} dentro ${describe(el?.parentElement ?? null)}`;
        }, expected.probe);
        failures.push({
          source: "browser",
          rule: "focus-visible",
          where: `[${expected.probe}]`,
          reason: `il fuoco da tastiera non ha un indicatore visibile (${who})`,
        });
      }
      const candidate = expected;
      const keys = candidate.link ? ["Enter"] : candidate.command ? ["Enter", "Space"] : [];
      for (const key of keys) {
        // Una visita sola per mettere il fuoco e rileggerlo: chi lo riceve può
        // spostarlo in un compito dopo, e lo si legge dopo quel compito, come
        // quando le visite erano due (una per ogni tasto di ogni comando, il
        // grosso del giro della tastiera).
        const focused = await page.evaluate(async (probe) => {
          const target = document.querySelector(`[data-a11y-probe="${probe}"]`);
          if (!(target instanceof HTMLElement || target instanceof SVGElement)) return false;
          target.focus({ preventScroll: true });
          window.__a11yKeyboardProbe = { active: true, target, clicks: 0 };
          await new Promise((resolve) => setTimeout(resolve, 0));
          return document.activeElement?.dataset.a11yProbe === probe;
        }, candidate.probe);
        if (!focused) {
          failures.push({
            source: "browser",
            rule: "keyboard-focus",
            where: `[${candidate.probe}]`,
            reason: "il controllo dichiarato raggiungibile non riceve il fuoco",
          });
          continue;
        }
        await page.keyboard.press(key);
        const clicks = await page.evaluate(() => {
          const probe = window.__a11yKeyboardProbe;
          if (probe) probe.active = false;
          return probe?.clicks ?? 0;
        });
        if (candidate.disabled ? clicks > 0 : clicks !== 1) {
          failures.push({
            source: "browser",
            rule: candidate.disabled ? "disabled" : "keyboard-activation",
            where: `[${candidate.probe}]`,
            reason: candidate.disabled
              ? `${key === "Space" ? "Spazio" : "Invio"} attiva un controllo aria-disabled`
              : `${key === "Space" ? "Spazio" : "Invio"} non produce esattamente un click osservabile`,
          });
        }
      }
      candidates = await refreshProbes();
      const focused = await readActual();
      if (focused?.probe == null) {
        failures.push({ source: "browser", rule: "keyboard-focus", where: "document", reason: "Il controllo perde il fuoco dopo l'attivazione" });
        break;
      }
      previousProbe = focused.probe;
      previousDescendant = focused.descendant;
      previousApp = focused.app;
      index = Number(focused.probe) + 1;
    }
    if (held) failures.push(...await inspectHeld(page));
  } finally {
    await page.evaluate(() => {
      if (window.__a11yKeyboardListener) {
        document.removeEventListener("click", window.__a11yKeyboardListener, true);
      }
      delete window.__a11yKeyboardListener;
      delete window.__a11yKeyboardProbe;
      document.querySelectorAll("[data-a11y-probe]").forEach((el) => delete el.dataset.a11yProbe);
    });
  }
  // Dopo il percorso, perché questa prova tocca la scena (apre e chiude un
  // menu) e il percorso deve vederla com'era.
  failures.push(...await inspectToolbarStops(page), ...await inspectModeMenu(page));
  return failures;
}

/// Le barre in una fila del documento (la barra di formato del riquadro, la
/// barra del PDF) sono **un** punto di Tab ciascuna: dentro si va con le
/// frecce (`kit/toolbar-keys.ts`). Si contano i candidati del Tab con la
/// stessa regola del percorso — visibile, acceso, `tabIndex >= 0` — perché
/// una barra con un pulsante in più nell'ordine passerebbe il percorso
/// (l'ordine resta giusto) e costerebbe un Tab in più a ogni passaggio.
async function inspectToolbarStops(page) {
  return page.evaluate(() => {
    const BARS = [
      [".pane .format-bar.kit-bar", "la barra di formato"],
      [".pdv-bar", "la barra del PDF"],
    ];
    const hidden = (el) => {
      if (!el.checkVisibility()) return true;
      for (let n = el; n; n = n.parentElement) {
        if (n.hidden || n.inert || n.getAttribute("aria-hidden") === "true") return true;
        const style = getComputedStyle(n);
        if (style.display === "none" || style.visibility === "hidden") return true;
      }
      const rect = el.getBoundingClientRect();
      return rect.width === 0 || rect.height === 0;
    };
    const issues = [];
    for (const [selector, name] of BARS) {
      for (const bar of document.querySelectorAll(selector)) {
        if (hidden(bar)) continue;
        const buttons = [...bar.querySelectorAll("button, [role=button]")].filter((el) => !hidden(el));
        if (buttons.length === 0) continue;
        const stops = [bar, ...bar.querySelectorAll("*")].filter(
          (el) => !hidden(el) && !el.matches(":disabled") && el.tabIndex >= 0,
        );
        if (stops.length !== 1) {
          issues.push({
            source: "browser",
            rule: "toolbar-tab-stop",
            where: selector,
            reason: `${name} ha ${stops.length} punti di Tab invece di uno: dentro la barra si va con le frecce`,
          });
        }
      }
    }
    return issues;
  });
}

/// La figura della modalità nella testata del foglio (`.mode-btn`, anche sul
/// telefono) è un bottone che apre un menu: con
/// Invio il menu si apre, con Esc si chiude e il fuoco torna sul bottone, non
/// sul documento né sul corpo della pagina. Dove il bottone non c'è (una
/// superficie con un modo solo) o è spento (una versione di prima, in
/// anteprima, come nel simulatore) la prova non ha niente da
/// guardare. Se la scena ha già il menu aperto (`banda-modalita`) si prova
/// prima l'Esc, poi di nuovo l'Invio; se ha aperto un'altra superficie (un
/// menu, un dialogo) la prova la lascia stare: Invio andrebbe a lei.
async function inspectModeMenu(page) {
  const read = () => page.evaluate(() => {
    const button = document.querySelector(".pane.focus .mode-btn");
    const shown = (el) => el !== null && el.checkVisibility() && !el.closest("[hidden], [inert], [aria-hidden=\"true\"]");
    const menu = document.getElementById("context-menu");
    // Un blocco in mano (il puntatore è giù) è un gesto aperto: Esc è suo,
    // e lo riporta al posto. La copia in mano è nascosta ai lettori, perciò
    // conta che ci sia, non che si veda.
    const other = [...document.querySelectorAll("[role=\"menu\"], [role=\"dialog\"], [aria-modal=\"true\"]")]
      .some((el) => shown(el) && !(menu?.contains(el))) || document.querySelector(".cm-fub-block-lift") !== null;
    return {
      present: shown(button) && !button.disabled && button.getAttribute("aria-disabled") !== "true",
      expanded: button?.getAttribute("aria-expanded") === "true",
      menu: shown(menu),
      other,
      focused: document.activeElement === button,
      inside: menu !== null && menu.contains(document.activeElement),
    };
  });
  const issue = (reason) => ({ source: "browser", rule: "mode-menu", where: ".pane.focus .mode-btn", reason });
  const reached = (want, timeout) => page.waitForFunction(
    (open) => {
      const button = document.querySelector(".pane.focus .mode-btn");
      const menu = document.getElementById("context-menu");
      const shown = menu !== null && menu.checkVisibility();
      return (button?.getAttribute("aria-expanded") === "true") === open && shown === open;
    },
    want,
    { timeout },
  ).then(() => true, () => false);
  // Due secondi bastano sempre in locale; sul server di GitHub, con le scene
  // da migliaia di celle e due parti in parallelo su quattro core, il menu si
  // è aperto (e chiuso) a volte più tardi. Un menu che risponde tardi non è
  // un difetto della tastiera: si segnala con ⚠ e la prova va avanti; resta
  // rosso solo un menu che in dieci secondi non risponde affatto.
  const settled = async (want) => {
    if (await reached(want, 2_000)) return true;
    const started = Date.now();
    if (!(await reached(want, 8_000))) return false;
    console.error(`⚠ mode-menu: il menu delle modalità si è ${want ? "aperto" : "chiuso"} dopo ${2_000 + Date.now() - started} ms`);
    return true;
  };

  let now = await read();
  if (!now.present) return [];
  const failures = [];
  const escape = async () => {
    await page.keyboard.press("Escape");
    if (!(await settled(false))) return issue("Esc non chiude il menu delle modalità");
    now = await read();
    if (!now.focused) return issue("chiuso il menu delle modalità con Esc, il fuoco non torna sulla figura della modalità");
    return null;
  };

  if (now.expanded || now.menu) {
    if (!now.expanded) return [];
    const failed = await escape();
    if (failed) return [failed];
  } else if (now.other) {
    return [];
  } else {
    await page.locator(".pane.focus .mode-btn").first().focus();
  }
  await page.keyboard.press("Enter");
  if (!(await settled(true))) return [issue("Invio sulla figura della modalità non apre il menu")];
  now = await read();
  if (!now.inside) failures.push(issue("aperto con Invio, il menu delle modalità non prende il fuoco"));
  const failed = await escape();
  if (failed) failures.push(failed);
  return failures;
}

function print(row) {
  const name = `${row.scene.id} (${row.light})`;
  if (row.outcome === OUTCOMES.opaque) {
    console.error(`✗ ${name}: nessun elemento esaminato — la pagina non è quella attesa`);
    return;
  }
  if (row.outcome === OUTCOMES.violations) {
    console.error(`✗ ${name}: ${row.failures.length} violazioni`);
    for (const issue of row.failures) {
      console.error(`    [${issue.rule ?? "browser"}] ${issue.where} — ${issue.reason ?? issue.help ?? "senza dettaglio"}`);
      if (issue.helpUrl) console.error(`      ${issue.helpUrl}`);
      if (issue.measured) {
        console.error(`      ${issue.measured}:1 invece di ${issue.expected}:1 — ${issue.front ?? "?"} su ${issue.behind ?? "?"}`);
      }
      if (issue.text) console.error(`      ${issue.text}`);
    }
    return;
  }
  const debt = row.declared.length > 0 ? `, ${row.declared.length} nel debito` : "";
  console.log(`· ${name}: ${row.examined} elementi${debt}, tastiera verificata`);
}

async function summary(report) {
  const count = (outcome) => report.filter((r) => r.outcome === outcome).length;
  const incompletes = report.flatMap((r) => r.incompletes.map((i) => ({ ...i, row: r })));

  if (incompletes.length > 0) {
    console.log(`\n${incompletes.length} indecisi: axe non è riuscito a determinare una regola.`);
    for (const i of incompletes) {
      console.log(`    ${i.row.scene.id} (${i.row.light}) [${i.rule}] ${i.where} — ${i.reason ?? "senza motivo"}`);
    }
  }

  // Una voce del debito di una luce che non si è esaminata non è riparata, e
  // nemmeno una che le scene scelte con `--scene=` o `--aree=` non mostrano; in
  // una parte il controllo lo fa chi riunisce le parti, con le voci viste
  // scritte qui.
  const fixed = NAMED === undefined && PART === null
    ? RUN_LIGHTS.flatMap((light) => debtExpected(light, AREAS)).filter((d) => !d.seen)
    : [];
  if (fixed.length > 0) {
    console.error(`\n${fixed.length} voci del debito non si vedono più:`);
    for (const d of fixed) {
      console.error(`    ${d.front} su ${d.behind} (${d.light}) — ${d.cosa.split(".")[0]}`);
    }
    console.error("  Se sono riparate, si tolgono da DEBITO: è la metà del presidio.");
  }

  const declared = report.reduce((n, r) => n + r.declared.length, 0);
  if (declared > 0) {
    console.log(`\n${declared} rilievi nel debito dichiarato, su ${DEBT.length} coppie:`);
    for (const d of DEBT) console.log(`    ${d.front} su ${d.behind} — §${d.voce}`);
  }

  const red =
    count(OUTCOMES.violations) + count(OUTCOMES.opaque) + count(OUTCOMES.unstable) + fixed.length;
  const examined = report.reduce((n, r) => n + r.examined, 0);
  const redScenes =
    count(OUTCOMES.violations) + count(OUTCOMES.opaque) + count(OUTCOMES.unstable);
  console.log(`\n${report.length - redScenes}/${report.length} scene pulite, ${examined} elementi esaminati`);
  console.log(`Il referto: ${join(REPORT, "accessibilita.json")}`);
  if (PART !== null) {
    await writeFile(
      join(REPORT, "parte.json"),
      `${JSON.stringify({
        parte: PART,
        luci: RUN_LIGHTS,
        aree: AREAS,
        scene: report.length,
        verde: red === 0,
        debitoVisto: DEBT.filter((d) => d.seen).map(debtKey),
      }, null, 2)}\n`,
    );
    console.log(`Parte ${PART.k}/${PART.n}: il debito non visto lo controlla a11y-riunisci.mjs sulle parti riunite.`);
  }

  if (red === 0) return 0;
  if (fixed.length > 0) return 1;
  return 1;
}

process.exitCode = await main();
