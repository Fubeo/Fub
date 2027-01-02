/* Fub Clipper — popup.js (classic script). Works fully without any
 * assistant: extraction -> convert -> template -> capture-v1 -> app channel.
 */
(function () {
  "use strict";
  var bn = (typeof browser !== "undefined" ? browser : null) || (typeof chrome !== "undefined" ? chrome : null);

  function $(id) { return document.getElementById(id); }
  function setError(s) { $("error").textContent = s || ""; }
  function appendError(s) {
    if (!s) return;
    var cur = $("error").textContent;
    setError(cur ? cur + "\n" + s : s);
  }
  function setStatus(s) { $("status").textContent = s || ""; }
  function store() {
    if (bn && bn.storage && bn.storage.local) return bn.storage.local;
    return null;
  }
  function storeGet(keys) {
    var st = store();
    if (!st) return Promise.resolve({});
    try {
      var p = st.get(keys);
      if (p && p.then) return p;
      return new Promise(function (res) { st.get(keys, res); });
    } catch (e) { return Promise.resolve({}); }
  }
  function storeSet(value) {
    var st = store();
    if (!st) return Promise.reject(new Error("extension storage unavailable"));
    try {
      var p = st.set(value);
      if (p && p.then) return p;
      return new Promise(function (res, rej) {
        st.set(value, function () {
          var e = bn.runtime && bn.runtime.lastError;
          if (e) rej(new Error(e.message)); else res();
        });
      });
    } catch (e) { return Promise.reject(e); }
  }
  var HIGHLIGHTS_KEY = "fub-highlights-v1";
  // Gemello di `MAX_HIGHLIGHT_TEXT` in extract.js, che le rimette nella pagina.
  var MAX_HIGHLIGHT_TEXT = 20000;
  var highlightsStore = {};
  var currentUrl = "";
  // Coda unica per lettura iniziale e azioni sulle evidenziazioni: una sola
  // operazione per volta, senza bloccare le successive in caso di errore.
  var highlightQueue = Promise.resolve();
  var optInTurn = 0;
  function inOrder(work) {
    function run() { return work(); }
    highlightQueue = highlightQueue.then(run, run).catch(function () {});
    return highlightQueue;
  }
  function pageKey(tab) {
    var url = tab && FubCapture.withoutCredentials(tab.url);
    return typeof url === "string" && /^https?:\/\//i.test(url) && url.length <= 2048 ? url : "";
  }
  function savedFor(url) {
    var rec = url && highlightsStore[url];
    return rec && rec.enabled === true && Array.isArray(rec.marks) ? rec.marks : [];
  }
  function cleanMarks(marks) {
    return (marks || []).filter(function (m) {
      return m && /^h-[a-z0-9-]{1,80}$/i.test(m.id) && typeof m.text === "string" && m.text.length > 0;
    }).map(function (m) { return { id: m.id, text: m.text.slice(0, MAX_HIGHLIGHT_TEXT) }; });
  }
  function highlightError(e) {
    if (e && e.code === "highlights-limit") {
      return t("popup.highlights.limit", "At most 100 highlights are saved per page: new ones stay marked here, but are not saved.");
    }
    return t("popup.highlights.failed", "Could not save or clear highlights in extension storage.");
  }
  function persistMarks(marks) {
    if (!currentUrl || !$("persistHighlights").checked) return Promise.resolve();
    var seen = Object.create(null);
    var records = [];
    // Conserva le evidenziazioni già salvate per questa pagina nell'ordine
    // originale (mantenendo il testo salvato se lo stesso id riappare nella
    // pagina), poi accoda quelle nuove.
    cleanMarks(savedFor(currentUrl)).concat(cleanMarks(marks)).forEach(function (m) {
      if (seen[m.id]) return;
      seen[m.id] = true;
      records.push(m);
    });
    if (records.length > 100) {
      var limitErr = new Error("highlights limit");
      limitErr.code = "highlights-limit";
      return Promise.reject(limitErr);
    }
    // A bounded local cache. Drop the oldest page if the user exceeds 50;
    // disabling or clearing the current page never touches another page.
    var previous = Object.assign({}, highlightsStore);
    delete highlightsStore[currentUrl];
    highlightsStore[currentUrl] = { enabled: true, marks: records };
    var urls = Object.keys(highlightsStore);
    if (urls.length > 50) delete highlightsStore[urls[0]];
    return storeSet({ [HIGHLIGHTS_KEY]: highlightsStore }).catch(function (e) {
      highlightsStore = previous;
      throw e;
    });
  }
  function saveHighlightOptIn() {
    var want = $("persistHighlights").checked;
    var turn = ++optInTurn;
    return inOrder(function () {
      if (turn !== optInTurn) return;
      $("persistHighlights").checked = want;
      if (!currentUrl) { $("persistHighlights").checked = false; return; }
      if (want) {
        return activeTab().then(function (tab) {
          if (!tab || pageKey(tab) !== currentUrl) throw new Error("page changed");
          return savedSelectors().then(function (selectors) {
            return injectExtract(tab.id).then(function () {
              return askContent(tab.id, { type: "fub:extract", opts: { selectors: selectors } });
            });
          });
        }).then(function (reply) {
          if (!reply || !reply.ok || !reply.data) throw new Error("page unavailable");
          takeReading(reply.data);
          if (turn !== optInTurn) return;
          return persistMarks(reply.data.highlights);
        }).then(function () {
          if (turn !== optInTurn) return;
          setStatus(t("popup.highlights.saved", "Highlights saved locally for this page."));
          refresh();
        }, function (e) {
          if (turn === optInTurn) $("persistHighlights").checked = false;
          setError(highlightError(e));
        });
      } else {
        var previous = highlightsStore[currentUrl];
        delete highlightsStore[currentUrl];
        return storeSet({ [HIGHLIGHTS_KEY]: highlightsStore }).then(function () {
          skippedHighlights = 0;
          refresh();
          setStatus(t("popup.highlights.removed", "Saved highlights removed for this page."));
        }, function () {
          if (previous) highlightsStore[currentUrl] = previous;
          if (turn === optInTurn) $("persistHighlights").checked = true;
          setError(t("popup.highlights.failed", "Could not save or clear highlights in extension storage."));
        });
      }
    });
  }
  function clearHighlights() {
    if (!currentUrl) return Promise.resolve();
    var remove = function () {
      var previous = highlightsStore[currentUrl];
      delete highlightsStore[currentUrl];
      return storeSet({ [HIGHLIGHTS_KEY]: highlightsStore }).then(function () {
        setStatus(t("popup.highlights.cleared", "Highlights cleared for this page."));
        return load(false);
      }, function () {
        if (previous) highlightsStore[currentUrl] = previous;
        setError(t("popup.highlights.failed", "Could not save or clear highlights in extension storage."));
      });
    };
    return activeTab().then(function (tab) {
      if (tab && pageKey(tab) === currentUrl) {
        return injectExtract(tab.id).then(function () { return askContent(tab.id, { type: "fub:clear-highlights" }); }).then(remove);
      }
      return remove();
    });
  }
  var exportHighlightUrl = null;
  function exportHighlights() {
    // Export only user-opted-in records; never export the current live DOM
    // or infer text from tabs that were not explicitly persisted.
    var pages = Object.keys(highlightsStore).filter(function (url) {
      return /^https?:\/\//i.test(url) && highlightsStore[url] && highlightsStore[url].enabled === true;
    }).map(function (url) { return { url: url, highlights: savedFor(url) }; });
    if (exportHighlightUrl) URL.revokeObjectURL(exportHighlightUrl);
    exportHighlightUrl = URL.createObjectURL(new Blob([JSON.stringify({ v: 1, pages: pages }, null, 2)], { type: "application/json" }));
    var link = document.createElement("a");
    link.href = exportHighlightUrl;
    link.download = "fub-highlights.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  var current = null; // { metadata, reader, articleHtml, selection, highlights }
  var skippedHighlights = 0;
  var converted = null; // { markdown, assets, notes }
  var lastArtifact = null;
  var lastPayloadJson = null;
  var aiSettings = FubInterpreter.DEFAULTS;
  var aiGrants = { provider: [], images: [] };
  var downloadDisposers = new Set();
  var manualUrls = [];
  var pageGone = false;
  var downloadGeneration = 0;
  var sending = false;
  var sendAborter = null;
  function disposeDownloads() {
    downloadDisposers.forEach(function (fn) { try { fn(); } catch (e) { /* popup closing */ } });
    downloadDisposers.clear();
  }
  function clearManualUrls() {
    manualUrls.forEach(function (url) { URL.revokeObjectURL(url); });
    manualUrls = [];
  }
  // Extension i18n (apps/clipper/src/i18n.js, IT/EN): static markup via
  // data-i18n + applyStatic, runtime strings via t(key, enFallback).
  function t(key, en) {
    try {
      if (typeof FubI18n !== "undefined" && FubI18n.t) return FubI18n.t(key, en);
    } catch (e) { /* fall through */ }
    return en;
  }
  function errLabel(code) {
    return t("errors." + code, code);
  }
  // Che cosa non va, nella lingua di chi legge: un campo della cattura
  // (`details` di FubCapture) o il motivo dell'assistente (`reason`). Ciò che
  // non si riconosce resta com'è.
  function explain(e) {
    if (e && e.reason) {
      return t("popup.ai.error." + e.reason, e.message).replace(/\{status\}/g, String(e.httpStatus || ""));
    }
    if (!e || !Array.isArray(e.details)) return e && e.message ? e.message : "";
    return e.details.map(function (d) {
      var field = /^(?:target\.)?(vault|folder|note|title|markdown|properties)\b/.exec(d);
      if (!field) return d;
      if (field[1] === "markdown" && !(converted && converted.markdown)) return t("popup.invalid.empty", d);
      var property = /^properties\.(.+): /.exec(d);
      return t("popup.invalid." + field[1], d) + (property ? " (" + property[1] + ")" : "");
    }).filter(function (line, i, all) { return all.indexOf(line) === i; }).join("\n");
  }
  function problem(e) {
    var why = explain(e);
    return errLabel((e && e.code) || "bad_args") + (why ? ": " + why : "");
  }
  // Le note di conversione nascono in inglese, uguali a quelle
  // dell'importatore gemello: qui si traducono.
  function noteText(n) {
    var kind = /^(asset limit|dropped <|dropped event|dropped javascript|kept non-http|non-http image|list nesting|converted from selection|body truncated)/.exec(n.message);
    if (!kind) return n.message;
    return t("popup.note." + kind[1].replace(/[^a-z]+/g, "_").replace(/_$/, ""), n.message)
      .replace(/\{name\}/g, String(n.entry || ""));
  }

  function activeTab() {
    if (bn && bn.tabs && bn.tabs.query) {
      try {
        var p = bn.tabs.query({ active: true, currentWindow: true });
        if (p && p.then) return p.then(function (t) { return t[0]; });
        return new Promise(function (res) { bn.tabs.query({ active: true, currentWindow: true }, function (t) { res(t[0]); }); });
      } catch (e) { return Promise.resolve(null); }
    }
    return Promise.resolve(null);
  }

  // No content_scripts in the manifest (minimal permissions): inject
  // src/extract.js (+ selectors.js for struct inventory) on demand after the
  // user opened the popup (activeTab), then ask the isolated world for the
  // capture. MV3 scripting first, MV2 tabs.executeScript (Firefox/ESR) as
  // fallback.
  function injectExtract(tabId) {
    var files = ["src/selectors.js", "src/extract.js"];
    try {
      if (bn && bn.scripting && bn.scripting.executeScript) {
        return bn.scripting.executeScript({ target: { tabId: tabId }, files: files }).then(function () { return true; }, function () { return false; });
      }
    } catch (e) { /* fall through to MV2 API */ }
    return new Promise(function (resolve) {
      var step = function (i) {
        if (i >= files.length) { resolve(true); return; }
        try {
          if (bn && bn.tabs && bn.tabs.executeScript) bn.tabs.executeScript(tabId, { file: files[i] }, function () { step(i + 1); });
          else resolve(false);
        } catch (e2) { resolve(false); }
      };
      step(0);
    });
  }

  function askContent(tabId, msg) {
    return new Promise(function (resolve) {
      try {
        var p = bn.tabs.sendMessage(tabId, msg);
        if (p && p.then) { p.then(resolve, function () { resolve(null); }); return; }
        bn.tabs.sendMessage(tabId, msg, function (r) { resolve(r || null); });
      } catch (e) { resolve(null); }
    });
  }

  function savedSelectors() {
    return storeGet(["fub-selectors"]).then(function (got) { return got["fub-selectors"] || []; });
  }

  function extractFromTab(tab) {
    currentUrl = pageKey(tab);
    skippedHighlights = 0;
    $("persistHighlights").disabled = !currentUrl;
    $("persistHighlights").checked = savedFor(currentUrl).length > 0 || !!(highlightsStore[currentUrl] && highlightsStore[currentUrl].enabled === true);
    return savedSelectors().then(function (selectors) {
      return injectExtract(tab.id).then(function () {
        var marks = savedFor(currentUrl);
        var restore = marks.length ? askContent(tab.id, { type: "fub:restore-highlights", records: marks }) : Promise.resolve(null);
        return restore.then(function (reply) {
          skippedHighlights = (reply && reply.ok && reply.data && typeof reply.data.skipped === "number" && reply.data.skipped > 0)
            ? reply.data.skipped : 0;
          return askContent(tab.id, { type: "fub:extract", opts: { selectors: selectors } });
        });
      });
    }).then(function (resp) { return resp && resp.ok ? resp.data : null; });
  }

  function highlightInTab(tab) {
    return injectExtract(tab.id).then(function () { return askContent(tab.id, { type: "fub:highlight-selection" }); });
  }

  function load(saveNew) {
    setError("");
    // A context-menu action may have stored a pending kind + source tab
    // (background keeps the tab id because openPopup is not guaranteed).
    var pending = null;
    var pendingTab = null;
    try {
      var raw = localStorage.getItem("fub-pending-kind");
      if (raw) { pending = raw; localStorage.removeItem("fub-pending-kind"); }
      var rawt = localStorage.getItem("fub-pending-tab");
      if (rawt !== null && rawt !== "") { pendingTab = Number(rawt); localStorage.removeItem("fub-pending-tab"); }
    } catch (e) { /* storage may be unavailable; default kind */ }
    var st = (bn && bn.storage && bn.storage.local) || null;
    var takePending = function () {
      if (!st) return Promise.resolve({ kind: pending, tabId: pendingTab });
      try {
        var p = st.get(["fub-pending-kind", "fub-pending-tab"]);
        if (p && p.then) return p.then(function (got) {
          try { st.remove(["fub-pending-kind", "fub-pending-tab"]); } catch (e0) { /* ignore */ }
          return { kind: (got && got["fub-pending-kind"]) || pending, tabId: (got && got["fub-pending-tab"] !== undefined) ? got["fub-pending-tab"] : pendingTab };
        }, function () { return { kind: pending, tabId: pendingTab }; });
        return new Promise(function (res) {
          st.get(["fub-pending-kind", "fub-pending-tab"], function (got) {
            try { st.remove(["fub-pending-kind", "fub-pending-tab"]); } catch (e2) { /* ignore */ }
            res({ kind: (got && got["fub-pending-kind"]) || pending, tabId: (got && got["fub-pending-tab"] !== undefined) ? got["fub-pending-tab"] : pendingTab });
          });
        });
      } catch (e3) { return Promise.resolve({ kind: pending, tabId: pendingTab }); }
    };
    return Promise.all([takePending(), activeTab().catch(function () { return null; })]).then(function (both) {
      var saved = both[0], tab = both[1];
      // La richiesta del menu vale per la sua scheda. Se il popup allora non si
      // aprì, chi lo apre poi su un'altra pagina vuole questa, non quella.
      var kind = saved.tabId === null || saved.tabId === undefined || (tab && tab.id === saved.tabId) ? saved.kind : null;
      if (kind === "highlight") {
        // Highlight ran in-page from the context menu; jump straight to the
        // highlights capture so the user can Send/Copy immediately.
        try { $("kind").value = "highlights"; } catch (e4) { /* ignore */ }
      } else if (kind === "selection" || kind === "article") {
        try { $("kind").value = kind; } catch (e5) { /* ignore */ }
      }
      if (!tab || tab.id === undefined || tab.id === null) {
        current = null;
        clearCapture();
        setError(errLabel("unavailable") + ": " + t("popup.tab.none", "no active tab"));
        return undefined;
      }
      return extractFromTab(tab).then(function (data) {
        if (data) return onData(data, tab, saveNew);
        current = null;
        clearCapture();
        setError(errLabel("unavailable") + ": " + t("popup.read.blocked", "could not read this page (the content script is blocked here)"));
      }, function () {
        current = null;
        clearCapture();
        setError(errLabel("unavailable") + ": " + t("popup.read.blocked", "could not read this page (the content script is blocked here)"));
      });
    }).catch(function () {});
  }

  function takeReading(data) {
    // Credentials in the page address never reach the note, the templates
    // or the capture.
    if (data && data.metadata && data.metadata.url) {
      data.metadata.url = FubCapture.withoutCredentials(data.metadata.url);
    }
    current = data;
  }

  function onData(data, tab, saveNew) {
    takeReading(data);
    var meta = data.metadata || {};
    var reader = data.reader || {};
    var head = (meta.title || (tab && tab.title) || t("popup.untitled", "Untitled")) +
      (meta.author ? " — " + meta.author : "") +
      (meta.url ? "\n" + meta.url : "") +
      (reader.kind ? "\n" + t("popup.reader", "reader") + ": " + reader.kind + (reader.chars ? " (" + reader.chars + " " + t("popup.chars", "chars") + ")" : "") : "");
    $("pageMeta").textContent = head + (reader.summary ? "\n" + reader.summary : "");
    if (!$("title").value) $("title").value = (meta.title || (tab && tab.title) || t("popup.untitled", "Untitled")).slice(0, 512);
    if (chosenEarly) useTemplateTarget();
    refresh();
    if (saveNew && $("persistHighlights").checked) {
      return persistMarks(data.highlights).then(function () {
        setStatus(t("popup.highlight.persisted", "Highlight saved locally when this page reloads."));
      }, function (e) {
        setStatus("");
        appendError(highlightError(e));
      });
    }
    return Promise.resolve();
  }

  function chosenFromArticle() {
    if (!current) return false;
    var kind = $("kind").value;
    if (kind === "selection" && current.selection && current.selection.html) return false;
    if (kind === "highlights" && current.highlights && current.highlights.length) return false;
    return true;
  }

  function chosenHtml() {
    if (!current) return "";
    if (chosenFromArticle()) return current.articleHtml || "";
    if ($("kind").value === "selection") return current.selection.html;
    return "<ul>" + current.highlights.map(function (h) {
      return "<li><mark>" + h.text.replace(/&/g, "&amp;").replace(/</g, "&lt;") + "</mark></li>";
    }).join("") + "</ul>";
  }

  function baseContext() {
    var meta = (current && current.metadata) || {};
    var bodyMarkdown = FubConvert.htmlToMarkdown(chosenHtml(), {}, [], []);
    var flatText = bodyMarkdown.replace(/\s+/g, " ");
    var ctx = {
      source_url: meta.url || "",
      title: $("title").value || meta.title || "Untitled clip",
      clipped_at: new Date().toISOString(),
      excerpt: flatText.slice(0, 280),
      body: bodyMarkdown,
      metadata: meta,
      highlights: (current && current.highlights) || [],
      selectionText: (current && current.selection && current.selection.text) || "",
      articleText: flatText
    };
    // Custom selector captures (bounded upstream) join the template scope.
    try {
      ((current && current.custom) || []).forEach(function (c) {
        if (c && c.name) ctx["sel_" + String(c.name).replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 64)] = (c.nodes || []).join("\n");
      });
    } catch (e) { /* context stays core-only */ }
    return ctx;
  }

  function currentTemplate() {
    var id = $("template").value;
    if (id === "default" || !id) return FubTemplates.DEFAULT_TEMPLATE;
    try {
      var raw = localStorage.getItem("fub-template-" + id);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* fall through */ }
    return FubTemplates.DEFAULT_TEMPLATE;
  }

  // Prima che la pagina sia letta non si sa: il modello vale, e la lettura
  // rifà la domanda.
  var chosenEarly = false;
  function templateFits(template) {
    if (!current || typeof FubTemplates.matchTrigger !== "function") return true;
    var kinds = (current.struct && current.struct.kinds) || [];
    try {
      return FubTemplates.matchTrigger(template, (current.metadata && current.metadata.url) || "", kinds);
    } catch (e) {
      return false;
    }
  }

  // Il modello scelto porta la sua destinazione nei campi. Un campo cambiato a
  // mano dopo resta com'è: si riscrive solo ciò che aveva messo il modello di
  // prima, o ciò che era vuoto.
  var fromTemplate = { mode: "create", folder: "", note: "" };
  function useTemplateTarget() {
    var template = currentTemplate();
    chosenEarly = !current;
    // Su una pagina che non è la sua il modello non si applica, e nemmeno la
    // sua destinazione: il ritaglio grezzo finirebbe in coda alla nota sbagliata.
    var wanted = (templateFits(template) && template.target) || {};
    ["mode", "folder", "note"].forEach(function (id) {
      var next = typeof wanted[id] === "string" ? wanted[id] : (id === "mode" ? "create" : "");
      var now = $(id).value;
      if (now !== "" && now !== fromTemplate[id]) return;
      $(id).value = next;
      fromTemplate[id] = next;
    });
  }

  function clearCapture() {
    converted = null;
    assetBoxes = [];
    $("preview").textContent = "";
    $("assetList").innerHTML = "";
    $("assetList").textContent = "";
  }

  var assetBoxes = [];
  function chosenAssets() {
    return assetBoxes.filter(function (c) { return c.checked; }).map(function (c) { return c.value; });
  }

  function refresh() {
    downloadGeneration++;
    disposeDownloads();
    clearManualUrls();
    setError("");
    if (!current) { clearCapture(); return; }
    var meta = current.metadata || {};
    var html = chosenHtml();
    // Senza selezione o evidenziazioni si ritaglia l'articolo intero: lo si
    // dice, e la nota non passa per un ritaglio della sola selezione.
    var whole = chosenFromArticle();
    var selOnly = !whole;
    var clip;
    try {
      clip = FubConvert.clipHtml(html || "<p></p>", {
        url: meta.url || "",
        title: $("title").value || meta.title || "Untitled clip",
        selectionOnly: selOnly
      });
    } catch (e) {
      clearCapture();
      setError(errLabel("bad_args") + ": " + (e && e.message ? e.message : t("popup.convert.invalid", "invalid conversion")));
      return;
    }
    // Template render over structured context (bounded; filtered-out keeps
    // raw). Non-matching triggers keep the raw capture with a hint.
    var body = clip.markdown, properties, templateCut = false;
    try {
      var tmpl = currentTemplate();
      var kinds = (current && current.struct && current.struct.kinds) || [];
      if (typeof FubTemplates.matchTrigger === "function" && !FubTemplates.matchTrigger(tmpl, meta.url || "", kinds)) {
        setStatus(t("popup.trigger.nomatch", "Template trigger does not match this page — showing raw capture."));
      } else {
        var rendered = FubTemplates.renderAll(tmpl, baseContext());
        body = rendered.body;
        properties = rendered.properties;
        templateCut = rendered.cut;
      }
    } catch (e) {
      if (e && e.code === "rendered-too-large") {
        setError(t("popup.template.too_long", "The note is too long for this template (over 1 MiB) — showing raw capture."));
      } else if (!(e && e.code === "filtered-out")) {
        setError(t("popup.template.invalid", "invalid template") + ": " + (e && e.message ? e.message : ""));
      }
    }
    converted = { markdown: body, assets: clip.assets, notes: clip.notes, properties: properties };
    var extra = (clip.notes || []).map(function (n) { return "• " + noteText(n); }).join("\n");
    var customLines = ((current && current.custom) || []).map(function (c) {
      return "@" + (c.name || c.selector) + ": " + (c.error ? t("options.selectors.invalid", "invalid CSS selector")
        : (c.nodes || []).length + " " + t("popup.nodes", "node(s)") + (c.cut ? " (" + t("popup.nodes.cut", "only the first part was captured") + ")" : ""));
    }).join("\n");
    var structLine = (current && current.struct && current.struct.kinds && current.struct.kinds.length)
      ? t("popup.structured", "structured") + ": " + current.struct.kinds.join(", ") : "";
    var skippedLine = skippedHighlights > 0
      ? t(skippedHighlights === 1 ? "popup.highlights.skipped.one" : "popup.highlights.skipped.many",
          skippedHighlights === 1
            ? "1 saved highlight was not found in this page (it stays saved)."
            : "{n} saved highlights were not found in this page (they stay saved).")
          .replace(/\{n\}/g, String(skippedHighlights))
      : "";
    var truncatedLine = (chosenFromArticle() && current.truncated === true)
      ? t("popup.article.truncated", "The page is very long: only its first part was captured.")
      : !chosenFromArticle() && current.cut && current.cut[$("kind").value] === true
        ? ($("kind").value === "selection"
          ? t("popup.selection.cut", "The selection is very long: only its first part was captured.")
          : t("popup.highlights.cut", "Too many highlights, or one is very long: only the first part was captured."))
        : "";
    var templateLine = templateCut
      ? t("popup.template.cut", "The template took only the first part of the data: lists stop at 50 items, a text at 20,000 characters.")
      : "";
    var wholeLine = !whole || $("kind").value === "article" ? ""
      : $("kind").value === "selection"
        ? t("popup.selection.none", "Nothing is selected on the page: the whole article is captured.")
        : t("popup.highlights.none", "This page has no highlights: the whole article is captured.");
    var tail = [wholeLine, extra, customLines, structLine, skippedLine, truncatedLine, templateLine].filter(function (s) { return s; }).join("\n");
    $("preview").textContent = body.slice(0, 20000) + (tail ? "\n\n--- " + t("popup.notes", "capture notes") + " ---\n" + tail : "");
    // Assets checklist: explicit opt-in per image, nothing auto-downloaded.
    // Una spunta già messa resta se l'immagine c'è ancora.
    var kept = chosenAssets();
    assetBoxes = [];
    var list = $("assetList");
    list.innerHTML = "";
    if (!clip.assets.length) {
      list.textContent = t("popup.images.none", "No images found.");
    } else {
      clip.assets.forEach(function (a, i) {
        var label = document.createElement("label");
        var cb = document.createElement("input");
        cb.type = "checkbox"; cb.value = a.orig_url; cb.id = "asset-" + i;
        // Due immagini con lo stesso indirizzo hanno ciascuna la sua spunta.
        var at = kept.indexOf(a.orig_url);
        cb.checked = at !== -1;
        if (at !== -1) kept.splice(at, 1);
        assetBoxes.push(cb);
        label.appendChild(cb);
        label.appendChild(document.createTextNode(" " + a.suggested_name + " (" + a.orig_url.slice(0, 60) + ")"));
        list.appendChild(label);
        list.appendChild(document.createElement("br"));
      });
    }
  }

  function target() {
    var t = { mode: $("mode").value };
    if ($("vault").value.trim()) t.vault = $("vault").value.trim();
    if ($("folder").value.trim()) t.folder = $("folder").value.trim();
    if ($("note").value.trim()) t.note = $("note").value.trim();
    return t;
  }
  // The install and pairing commands name this extension's real id, so the
  // user can paste them as they are.
  function withId(text) {
    return text.replace(/\{id\}/g, runtimeExtensionId() || "<id>");
  }
  function nativeSetup() {
    return withId(t("popup.native.setup", "For authenticated delivery install the native host: `fub-cli native-install --extension-id {id} --yes`, then `fub-cli pair pair --extension-id {id}`."));
  }
  function runtimeExtensionId() {
    try {
      if (bn && bn.runtime && bn.runtime.id) return String(bn.runtime.id);
    } catch (e) { /* ignore */ }
    return undefined;
  }
  function buildArtifact() {
    if (!converted) { var e = new Error(t("popup.capture.empty", "nothing captured yet")); e.code = "bad_args"; throw e; }
    var payload = {
      v: 1,
      title: $("title").value || t("popup.untitled", "Untitled"),
      markdown: converted.markdown,
      source_url: (current && current.metadata && current.metadata.url) || undefined,
      target: target(),
      properties: converted.properties
    };
    // Confronta il payload passato a FubCapture.buildArtifact: quello in uscita
    // è una copia con ordine delle chiavi diverso (target prima di source_url).
    var payloadJson = JSON.stringify(payload);
    if (lastArtifact && payloadJson === lastPayloadJson) return lastArtifact;
    var artifact = FubCapture.buildArtifact(payload, { extensionId: runtimeExtensionId() });
    lastArtifact = artifact;
    lastPayloadJson = payloadJson;
    return artifact;
  }

  function send() {
    if (sending) return;
    setError(""); setStatus("");
    var artifact;
    try {
      artifact = buildArtifact();
    } catch (e) {
      setError(problem(e));
      return;
    }
    sending = true;
    $("send").disabled = true;
    var generation = ++downloadGeneration;
    disposeDownloads();
    clearManualUrls();
    Array.prototype.slice.call($("assetList").querySelectorAll("a.manual-image-download")).forEach(function (a) { a.remove(); });
    var checked = chosenAssets();
    var assets = converted.assets;
    var attachRequested = $("attachImages").checked;
    var aborter = new AbortController();
    var abortDownload = function () { aborter.abort(); };
    // Durante l'invio dell'acquisizione solo la chiusura del popup può annullare.
    sendAborter = abortDownload;
    // NM-first (authenticated, paired); URI/file imports are the fallback and
    // always UNAUTHENTICATED with explicit per-capture app approval.
    FubChannel.sendArtifact(artifact, { browserNs: bn, persistent: attachRequested && checked.length > 0, signal: aborter.signal }).then(function (r) {
      sending = false;
      $("send").disabled = false;
      sendAborter = null;
      if (pageGone) {
        if (r.session) r.session.close();
        return;
      }
      if (r.transport && r.transport.kind === "native") {
        var res = r.result || { ok: false, kind: "unavailable" };
        if (res.ok) setStatus(t("popup.transport.native.ok", "Sent via paired native host. Same nonce, safe to retry."));
        else if (res.needs_pairing === true) {
          setError(t("errors.needs_pairing", "Needs pairing") + ": " + withId(t("popup.pairing.required", "Needs pairing: run `fub-cli pair pair --extension-id {id}` first, then retry with the same nonce.")));
        } else {
          setError(errLabel(res.kind || "unavailable") + (res.message ? ": " + res.message : ""));
        }
      } else if (r.delivered) setStatus((r.transport.kind === "uri"
        ? t("popup.transport.uri", "UNAUTHENTICATED import: Fub app opened — confirm vault + destination there. Same nonce, safe to retry.")
        : t("popup.transport.file", "Saved — run `fub-cli capture --file <it>`. Same nonce, safe to retry.")) + " " + nativeSetup());
      else if (r.reason === "manual-save") setError(t("popup.transport.manual", "Not saved: the browser did not write the file. Use Copy file JSON, save it to a file, then `fub-cli capture --file <it>`."));
      else setError(t("popup.transport.not_delivered", "Did not reach Fub: the browser did not open the app. Use Copy file JSON, then `fub-cli capture --file <it>`."));
      if (generation !== downloadGeneration) {
        if (checked.length || attachRequested) {
          appendError(t("popup.images.changed", "Images were not downloaded: the capture changed while it was being sent."));
        }
        if (r.session) r.session.close();
        return;
      }
      if (checked.length) downloadDisposers.add(abortDownload);
      if (r.session) downloadDisposers.add(r.session.close);
      // Explicit image downloads for checked assets only (granted origins).
      // fetch is passed explicitly: the cap needs real bytes on every path,
      // including the browser downloads path (staged blob, never raw URL).
      // The popup owns running fetches and staged URLs until download
      // completion (or cancellation on pagehide). No time-based revocation.
      if (attachRequested && !(r.transport && r.transport.kind === "native" && r.result && r.result.ok === true)) {
        appendError(t("popup.images.attach.needs_native", "Images were not fetched or attached: a paired native capture must succeed first."));
        downloadDisposers.delete(abortDownload);
        return;
      }
      if (checked.length) {
        var plan = FubImages.planDownloads(assets, checked);
        if (plan.skipped.over) {
          appendError(t("popup.images.over", "{n} images were left out: at most {max} at a time.")
            .replace(/\{n\}/g, String(plan.skipped.over)).replace(/\{max\}/g, String(FubImages.MAX_DOWNLOADS)));
        }
        var unusable = plan.skipped.badUrl + plan.skipped.unlisted;
        if (unusable) appendError(t("popup.images.unusable", "{n} images have an address that cannot be downloaded.").replace(/\{n\}/g, String(unusable)));
        // The capture and all attachments share a single persistent native
        // port. A one-shot message per image would lose host transfer state.
        var ctx = {
          browserNs: bn, grants: aiGrants, fetchFn: typeof fetch !== "undefined" ? fetch : undefined,
          signal: aborter.signal,
          onDispose: function (fn) {
            if (pageGone) { fn(); return function () {}; }
            downloadDisposers.add(fn);
            return function () { downloadDisposers.delete(fn); };
          }
        };
        if (attachRequested) {
          ctx.nativeHandoff = function (record) {
            if (pageGone || generation !== downloadGeneration) {
              var closed = new Error("popup closed"); closed.code = "unavailable"; throw closed;
            }
            return FubChannel.sendAttachment(record, artifact, { browserNs: bn, captureLib: FubCapture, signal: aborter.signal, session: r.session });
          };
        }
        FubImages.downloadChosen(plan.chosen, ctx).then(function (done) {
          if (pageGone || generation !== downloadGeneration) return;
          var completed = done.filter(function (d) { return d.status === "completed"; }).length;
          var manual = done.filter(function (d) { return d.status === "manual"; }).length;
          var failed = done.filter(function (d) { return d.status === "failed"; }).length;
          var attached = done.filter(function (d) { return d.status === "attached"; }).length;
          var curStatus = $("status").textContent;
          setStatus((curStatus ? curStatus + "\n" : "") + attached + " " + t("popup.images.attached", "attached") +
            ", " + completed + " " + t("popup.images.files", "file(s)") +
            " " + t("popup.images.completed", "downloaded") + ", " + manual + " " +
            t("popup.images.manual", "ready to save") + (failed ? ", " + failed + " " + t("popup.images.failed", "not downloaded") : "") + ".");
          done.filter(function (d) { return d.status === "manual" && d.bytesView; }).forEach(function (d, mi) {
            try {
              var a = document.createElement("a");
              var url = URL.createObjectURL(new Blob([d.bytesView], { type: "application/octet-stream" }));
              manualUrls.push(url);
              a.href = url;
              a.download = "fub-clip/" + (d.suggested_name || ("image-" + mi));
              a.className = "manual-image-download";
              a.textContent = t("popup.images.save", "Save") + " " + (d.suggested_name || ("image-" + mi));
              $("assetList").appendChild(a);
              $("assetList").appendChild(document.createElement("br"));
            } catch (e3) { appendError(errLabel("unavailable")); }
          });
        }, function (e) { if (!pageGone && generation === downloadGeneration) appendError(errLabel((e && e.code) || "unavailable")); })
          .finally(function () {
            downloadDisposers.delete(abortDownload);
            if (r.session) { downloadDisposers.delete(r.session.close); r.session.close(); }
          });
      }
      else {
        downloadDisposers.delete(abortDownload);
        if (r.session) { downloadDisposers.delete(r.session.close); r.session.close(); }
      }
    }, function (e) {
      sending = false;
      $("send").disabled = false;
      sendAborter = null;
      if (!pageGone) setError(problem(e));
    });
  }

  function copyJson() {
    setError(""); setStatus("");
    try {
      var artifact = buildArtifact();
      var json = FubCapture.artifactJson(artifact);
      var done = function () { setStatus(t("popup.copied", "Copied .fubcapture.json") + " (" + json.length + " " + t("popup.chars", "chars") + ")."); };
      var refused = function () { setError(errLabel("unavailable") + ": " + t("popup.clipboard.refused", "clipboard refused")); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(json).then(done, refused);
      else {
        var ta = document.createElement("textarea");
        ta.value = json;
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand("copy"); done(); } catch (e) { refused(); }
        document.body.removeChild(ta);
      }
    } catch (e) {
      setError(problem(e));
    }
  }

  function highlight() {
    var persist = $("persistHighlights").checked;
    setError("");
    return activeTab().then(function (tab) {
      if (!tab || tab.id === undefined || tab.id === null) { setError(errLabel("unavailable") + ": " + t("popup.tab.none", "no active tab")); return; }
      return highlightInTab(tab).then(function (r) {
        if (r && r.ok && r.data && r.data.created) {
          if (persist) return load(true);
          setStatus(t("popup.highlight.marked", "Highlight marked in this page (lost on reload — capture it with Send or Copy now)."));
          return load(false);
        }
        if (r && r.ok) setStatus(t("popup.highlight.none", "No selection to highlight."));
        else setError(errLabel("unavailable") + ": " + t("popup.highlight.blocked", "cannot highlight on this page"));
      });
    });
  }

  // --- assistant (opt-in only) -------------------------------------------
  function refreshAi() {
    var on = aiSettings.enabled === true;
    $("aiState").textContent = on
      ? ((aiSettings.provider === "remote" ? t("popup.ai.remote", "Remote") : t("popup.ai.local", "Local")) + ", " + t("popup.ai.context", "context sent") + ": " + (aiSettings.context === "custom" ? t("options.ai.context.custom", "Custom")
           : t("popup.capture." + aiSettings.context, aiSettings.context)) +
         ". " + (aiSettings.provider === "remote" ? t("popup.ai.leaves", "Context WILL leave the device on Ask — preview shows exactly what.") : t("popup.ai.stays", "Stays on localhost. Preview first, then Ask.")))
      : t("popup.ai.disabled", "Assistant disabled. Enable it in Options; nothing is sent anywhere until you preview and press Ask.");
    $("aiAsk").disabled = !on;
  }

  function aiPreview() {
    setError("");
    try {
      var req = FubInterpreter.buildRequest(aiSettings, baseContext(), $("aiPrompt").value || "Summarise", "");
      $("aiRequest").value = JSON.stringify(req, null, 2);
      return req;
    } catch (e) {
      setError(problem(e));
      return null;
    }
  }

  function aiAsk() {
    setError("");
    var req = aiPreview();
    if (!req) return;
    // fetch is only reached after an explicit Ask click. The key is read
    // from keystore.js (storage.session first, storage.local only when the
    // user chose Remember) for this call only and never kept in the popup.
    var keyFor = req.auth === "bearer-key" ? FubKeyStore.read(bn) : Promise.resolve(null);
    keyFor.then(function (key) {
      if (req.auth === "bearer-key" && !key) {
        setError(errLabel("bad_args") + ": " + t("options.key.missing", "The remote assistant key is missing: enter it in Options (unless Remember is on, enter it again after each browser restart)."));
        return;
      }
      var ctx = { apiKey: key || undefined, grants: aiGrants };
      key = null;
      return FubInterpreter.sendRequest(aiSettings, req, ctx).then(function (r) {
        $("aiResult").value = r.text;
      });
    }).then(null, function (e) {
      setError(problem(e));
    });
  }

  window.addEventListener("pagehide", function () {
    pageGone = true;
    if (sendAborter) { try { sendAborter(); } catch (e) { /* chiusura popup */ } sendAborter = null; }
    disposeDownloads();
    clearManualUrls();
    if (exportHighlightUrl) URL.revokeObjectURL(exportHighlightUrl);
  });
  document.addEventListener("DOMContentLoaded", function () {
    // La destinazione si legge all'invio: cambiarla non rifà l'anteprima e
    // non ferma le immagini che si stanno scaricando.
    ["kind", "title"].forEach(function (id) {
      $(id).addEventListener("input", refresh);
      $(id).addEventListener("change", refresh);
    });
    $("template").addEventListener("change", function () { useTemplateTarget(); refresh(); });
    $("send").addEventListener("click", send);
    $("copy").addEventListener("click", copyJson);
    $("highlight").addEventListener("click", function () { inOrder(highlight); });
    $("persistHighlights").addEventListener("change", saveHighlightOptIn);
    $("clearHighlights").addEventListener("click", function () { inOrder(clearHighlights); });
    $("exportHighlights").addEventListener("click", exportHighlights);
    $("aiPreview").addEventListener("click", aiPreview);
    $("aiAsk").addEventListener("click", aiAsk);
    // Templates + assistant settings + origin grants from extension storage.
    inOrder(function () {
      return storeGet(["fub-templates", "fub-ai", "fub-origins", HIGHLIGHTS_KEY]).then(function (got) {
        var sel = $("template");
        (got["fub-templates"] || []).forEach(function (t) {
          if (!t || !t.name) return;
          var o = document.createElement("option");
          o.value = t.name; o.textContent = t.name;
          sel.appendChild(o);
          try { localStorage.setItem("fub-template-" + t.name, JSON.stringify(t)); } catch (e) { /* ignore */ }
        });
        if (got["fub-ai"]) aiSettings = FubInterpreter.sanitizeSettings(got["fub-ai"]);
        aiGrants = FubInterpreter.sanitizeGrants(got["fub-origins"] || {});
        var saved = got[HIGHLIGHTS_KEY];
        highlightsStore = saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
        try { if (typeof FubI18n !== "undefined" && FubI18n.applyStatic) FubI18n.applyStatic(); } catch (e2) { /* ignore */ }
        refreshAi();
        return load(false);
      });
    });
  });
})();
