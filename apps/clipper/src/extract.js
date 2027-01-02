/* Fub Clipper — extract.js
 * Content-script extraction: article / selection / highlights, reader mode,
 * metadata, Markdown preview. Runs in the ISOLATED world: never exposes
 * anything to page JS (no window.* API), captured content is data only.
 * Pure helpers are UMD (node-requireable for the prepared limit tests);
 * the `mountContentScript` bootstrap wires chrome.runtime messaging.
 */
(function (root, factory) {
  if (typeof module !== "undefined" && module.exports) module.exports = factory();
  else root.FubExtract = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function metaContent(doc, selectors) {
    for (var i = 0; i < selectors.length; i++) {
      var el = null;
      try { el = doc.querySelector(selectors[i]); } catch (e) { continue; }
      if (el) {
        var c = el.getAttribute("content") || el.textContent;
        if (c && String(c).trim()) return String(c).trim();
      }
    }
    return "";
  }

  function getMetadata(doc, loc) {
    loc = loc || (typeof location !== "undefined" ? location : { href: "" });
    var title =
      metaContent(doc, ['meta[property="og:title"]']) ||
      (doc.title || "") ||
      "";
    var author =
      metaContent(doc, ['meta[name="author"]', 'meta[property="article:author"]', '[rel="author"]']) || "";
    var published =
      metaContent(doc, ['meta[property="article:published_time"]', 'meta[name="date"]', "time[datetime]"]) ||
      (function () {
        try {
          var t = doc.querySelector("time[datetime]");
          return t ? t.getAttribute("datetime") : "";
        } catch (e) { return ""; }
      })();
    var description =
      metaContent(doc, ['meta[name="description"]', 'meta[property="og:description"]']) || "";
    var siteName = metaContent(doc, ['meta[property="og:site_name"]']) || "";
    var pageUrl = String((loc && loc.href) || "");
    var canonical = "";
    try {
      var link = doc.querySelector('link[rel="canonical"]');
      var href = String((link && link.getAttribute("href")) || "").trim();
      if (href) {
        var base = (doc && doc.baseURI) || pageUrl;
        var resolved = base ? new URL(href, base) : new URL(href);
        if ((resolved.protocol === "http:" || resolved.protocol === "https:") && resolved.href.length <= 2048) {
          canonical = resolved.href;
        }
      }
    } catch (e) { /* keep empty */ }
    return {
      title: String(title).slice(0, 512),
      author: String(author).slice(0, 256),
      published: String(published).slice(0, 64),
      description: String(description).slice(0, 1024),
      site_name: String(siteName).slice(0, 256),
      url: canonical || pageUrl
    };
  }

  function textOf(el) {
    return (el && el.textContent ? el.textContent : "").replace(/\s+/g, " ").trim();
  }

  // Reader-mode heuristic: prefer <article>, then [role=main], then the
  // container with the most paragraph text. Returns { root, score }.
  function findArticleRoot(doc) {
    var candidates = [];
    try {
      var arts = doc.querySelectorAll("article");
      for (var i = 0; i < arts.length; i++) candidates.push(arts[i]);
      var mains = doc.querySelectorAll('[role="main"], main');
      for (var j = 0; j < mains.length; j++) candidates.push(mains[j]);
    } catch (e) { /* query failed: fall through */ }
    var best = null, bestScore = 0;
    for (var k = 0; k < candidates.length; k++) {
      var s = textOf(candidates[k]).length;
      if (s > bestScore) { bestScore = s; best = candidates[k]; }
    }
    if (best && bestScore >= 280) return { root: best, score: bestScore, kind: "semantic" };
    // Fallback: largest <p> container among parents of long paragraphs.
    var seen = [];
    try {
      var ps = doc.querySelectorAll("p");
      for (var p = 0; p < ps.length; p++) {
        var t = textOf(ps[p]);
        if (t.length < 140) continue;
        var parent = ps[p].parentElement;
        if (parent && seen.indexOf(parent) === -1) seen.push(parent);
      }
    } catch (e2) { /* ignore */ }
    for (var q = 0; q < seen.length; q++) {
      var s2 = textOf(seen[q]).length;
      if (s2 > bestScore) { bestScore = s2; best = seen[q]; }
    }
    return { root: best || doc.body || doc.documentElement, score: bestScore, kind: best ? "heuristic" : "body" };
  }

  function summarize(text, maxSentences) {
    maxSentences = maxSentences || 3;
    var parts = String(text || "").replace(/\s+/g, " ").match(/[^.!?…]+[.!?…]+["»”)]?|\S[^.!?…]*$/g) || [];
    return parts.slice(0, maxSentences).join(" ").trim().slice(0, 1200);
  }

  function selectionInfo(win) {
    try {
      var sel = win.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return { text: "", html: "" };
      var text = String(sel.toString() || "");
      var html = "";
      try {
        var div = win.document.createElement("div");
        for (var i = 0; i < sel.rangeCount; i++) div.appendChild(sel.getRangeAt(i).cloneContents());
        html = div.innerHTML;
      } catch (e) { /* text-only fallback */ }
      return { text: text, html: html };
    } catch (e) {
      return { text: "", html: "" };
    }
  }

  // Quanto testo porta un'evidenziazione, e quante ne porta una cattura. Lo
  // stesso tetto vale per quelle salvate (`cleanMarks` in popup.js): un testo
  // salvato a metà, al ritorno, segnerebbe solo la sua prima parte.
  var MAX_HIGHLIGHT_TEXT = 20000;
  var MAX_HIGHLIGHTS = 200;
  var MAX_SELECTION_TEXT = 200000;

  // Marks are ephemeral unless the popup explicitly stores their text for
  // this page. Reapplication is only on the user's next popup gesture.
  function collectHighlights(doc) {
    var out = [];
    try {
      var marks = doc.querySelectorAll("mark[data-fub-highlight]");
      for (var i = 0; i < marks.length; i++) {
        out.push({ id: marks[i].getAttribute("data-fub-highlight") || String(i), text: textOf(marks[i]).slice(0, MAX_HIGHLIGHT_TEXT + 1) });
      }
    } catch (e) { /* ignore */ }
    return out;
  }

  // Trasforma ogni sequenza di spazi/a capo (\s+) in `separator` (di serie
  // uno spazio; con "" la elimina) e conserva per ogni carattere il primo
  // indice nel testo grezzo di origine.
  function collapseWhitespace(raw, separator) {
    var sep = separator === undefined ? " " : String(separator);
    var s = String(raw || "");
    var parts = [];
    var map = [];
    var re = /\s+/g;
    var pos = 0;
    var m;
    while ((m = re.exec(s)) !== null) {
      if (m.index > pos) {
        parts.push(s.slice(pos, m.index));
        for (var i = pos; i < m.index; i++) map.push(i);
      }
      if (sep) {
        parts.push(sep);
        for (var k = 0; k < sep.length; k++) map.push(m.index);
      }
      pos = m.index + m[0].length;
    }
    if (pos < s.length) {
      parts.push(s.slice(pos));
      for (var j = pos; j < s.length; j++) map.push(j);
    }
    return { text: parts.join(""), map: map };
  }

  var FORBIDDEN_RANGE = "script,style,noscript,template,textarea,svg,mark[data-fub-highlight],iframe,object,embed,[contenteditable]";

  // Reapply quoted marks conservatively: only unique text in eligible nodes
  // can be anchored. Ambiguous matches are skipped rather than marking an
  // unrelated passage after a dynamic page changed. No page-world script or
  // network request is involved.
  function restoreHighlights(doc, records) {
    if (!Array.isArray(records) || records.length > 100 || !doc.body || !doc.createTreeWalker) return { restored: 0, skipped: 0 };
    var nodes = [], parts = [], length = 0, walker = doc.createTreeWalker(doc.body, 4 /* text nodes */);
    var node;
    while ((node = walker.nextNode()) && nodes.length < 4000 && length < 2 * 1024 * 1024) {
      var parent = node.parentElement;
      if (!parent || parent.closest("script,style,noscript,template,textarea,svg,mark[data-fub-highlight],[contenteditable]")) continue;
      if (!node.nodeValue) continue;
      var slice = node.nodeValue.slice(0, 2 * 1024 * 1024 - length);
      nodes.push({ node: node, start: length, end: length + slice.length });
      parts.push(slice);
      length += slice.length;
    }
    var rawFull = parts.join("");
    var full = collapseWhitespace(rawFull), compact = null, restored = 0, skipped = 0, candidates = [];
    records.forEach(function (record) {
      var text = record && record.text, id = record && record.id;
      if (typeof text !== "string" || !text || text.length > MAX_HIGHLIGHT_TEXT ||
          typeof id !== "string" || !/^h-[a-z0-9-]{1,80}$/i.test(id)) { skipped++; return; }
      if (doc.querySelector('mark[data-fub-highlight="' + id + '"]')) return;
      var needle = collapseWhitespace(text).text.trim();
      if (!needle) { skipped++; return; }
      var source = full;
      var matchAt = full.text.indexOf(needle);
      if (matchAt < 0) {
        if (!compact) compact = collapseWhitespace(rawFull, "");
        needle = collapseWhitespace(text, "").text;
        source = compact;
        matchAt = compact.text.indexOf(needle);
      }
      if (matchAt < 0 || source.text.indexOf(needle, matchAt + 1) !== -1) { skipped++; return; }
      var at = source.map[matchAt];
      var last = source.map[matchAt + needle.length - 1];
      var start = nodes.find(function (n) { return n.start <= at && n.end > at; });
      var end = nodes.find(function (n) { return n.start <= last && n.end > last; });
      if (!start || !end || start.node.parentElement.closest("mark") || end.node.parentElement.closest("mark")) { skipped++; return; }
      candidates.push({ id: id, at: at, last: last, start: start, end: end });
    });
    // Later ranges first: splitting a node cannot invalidate earlier
    // offsets. Overlapping quotes are skipped instead of nested ambiguously.
    candidates.sort(function (a, b) { return b.at - a.at; });
    var previousStart = Infinity;
    candidates.forEach(function (candidate) {
      if (candidate.last >= previousStart) { skipped++; return; }
      try {
        var range = doc.createRange();
        range.setStart(candidate.start.node, candidate.at - candidate.start.start);
        range.setEnd(candidate.end.node, candidate.last + 1 - candidate.end.start);
        if (candidate.start.node !== candidate.end.node) {
          var ancestor = range.commonAncestorContainer;
          if (ancestor && ancestor.nodeType !== 1) ancestor = ancestor.parentElement;
          if (!ancestor || (typeof ancestor.closest === "function" && ancestor.closest(FORBIDDEN_RANGE))) {
            skipped++; return;
          }
          var blocked = ancestor.querySelectorAll(FORBIDDEN_RANGE);
          for (var b = 0; b < blocked.length; b++) {
            if (range.intersectsNode(blocked[b])) { skipped++; return; }
          }
        }
        var mark = doc.createElement("mark");
        mark.setAttribute("data-fub-highlight", candidate.id);
        mark.appendChild(range.extractContents());
        range.insertNode(mark);
        previousStart = candidate.at;
        restored++;
      } catch (e) { skipped++; }
    });
    return { restored: restored, skipped: skipped };
  }

  function clearHighlights(doc) {
    var marks = doc.querySelectorAll("mark[data-fub-highlight]");
    for (var i = 0; i < marks.length; i++) {
      var mark = marks[i], parent = mark.parentNode;
      if (!parent) continue;
      while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
      parent.removeChild(mark);
      parent.normalize();
    }
    return { cleared: marks.length };
  }

  var MAX_ARTICLE_ELEMENTS = 4000;
  var MAX_ARTICLE_HTML = 2 * 1024 * 1024;

  // Dice se sotto `root` ci sono più di `limit` elementi, senza ricorsione.
  function hasMoreThanElements(doc, root, limit) {
    if (doc && doc.createTreeWalker) {
      var walker = doc.createTreeWalker(root, 1 /* elements */);
      var seen = 0;
      while (walker.nextNode()) {
        if (++seen > limit) return true;
      }
      return false;
    }
    var stack = [root];
    var count = 0;
    while (stack.length > 0) {
      var cur = stack.pop();
      var children = cur.childNodes;
      if (!children) continue;
      for (var i = children.length - 1; i >= 0; i--) {
        if (children[i].nodeType === 1) {
          if (++count > limit) return true;
          stack.push(children[i]);
        }
      }
    }
    return false;
  }

  // Copia i primi `maxElements` elementi (e i nodi di testo incontrati prima)
  // in un documento inerte, in ordine di documento e in modo iterativo, poi
  // serializza con innerHTML: così le pagine lunghe conservano la
  // formattazione e non ricaricano immagini o script.
  function boundedInnerHtml(doc, root, maxElements) {
    var inert = (doc && doc.implementation && doc.implementation.createHTMLDocument)
      ? doc.implementation.createHTMLDocument("")
      : null;
    var clone = (inert && inert.importNode)
      ? function (n) { return inert.importNode(n, false); }
      : function (n) { return n.cloneNode(false); };
    var copyRoot = clone(root);
    var copied = 0;
    var stack = [{ src: root, dst: copyRoot, i: 0 }];
    while (stack.length > 0) {
      var frame = stack[stack.length - 1];
      var children = frame.src.childNodes;
      if (!children || frame.i >= children.length) {
        stack.pop();
        continue;
      }
      var child = children[frame.i++];
      if (child.nodeType === 1) {
        if (copied >= maxElements) break;
        copied++;
        var elCopy = clone(child);
        frame.dst.appendChild(elCopy);
        if (child.childNodes && child.childNodes.length > 0) {
          stack.push({ src: child, dst: elCopy, i: 0 });
        }
      } else if (child.nodeType === 3) {
        frame.dst.appendChild(clone(child));
      }
    }
    return copyRoot.innerHTML || "";
  }

  // Trova l'inizio dell'ultimo tag o commento lasciato aperto leggendo in
  // avanti in tempo lineare; restituisce `html.length` se la fine è integra.
  function brokenEnd(html) {
    var len = html.length;
    var pos = 0;
    while (pos < len) {
      var lt = html.indexOf("<", pos);
      if (lt === -1) return len;
      if (lt === len - 1) return lt;
      if (html.startsWith("<!--", lt)) {
        var end = html.indexOf("-->", lt + 4);
        if (end === -1) return lt;
        pos = end + 3;
        continue;
      }
      var next = html.charCodeAt(lt + 1);
      var isTagStart =
        (next >= 65 && next <= 90) ||
        (next >= 97 && next <= 122) ||
        next === 47 || next === 33 || next === 63;
      if (!isTagStart) {
        pos = lt + 1;
        continue;
      }
      var quote = 0;
      var lastNonSpace = next;
      var i = lt + 2;
      for (; i < len; i++) {
        var c = html.charCodeAt(i);
        if (quote) {
          if (c === quote) {
            quote = 0;
            lastNonSpace = c;
          }
        } else if ((c === 34 || c === 39) && lastNonSpace === 61) {
          quote = c;
        } else if (c === 62) {
          break;
        } else if (c !== 32 && c !== 9 && c !== 10 && c !== 13 && c !== 12) {
          lastNonSpace = c;
        }
      }
      if (i >= len) return lt;
      pos = i + 1;
    }
    return len;
  }

  // Taglia l'HTML al tetto di `maxBytes` byte UTF-8 senza spezzare caratteri
  // multi-byte, coppie surrogate, commenti, tag o entità lasciati aperti.
  function cutHtmlToBytes(html, maxBytes) {
    var s = String(html == null ? "" : html);
    var cap = maxBytes > 0 ? Math.floor(maxBytes) : 0;
    if (s.length * 3 <= cap) return { html: s, cut: false };
    var out;
    if (typeof TextEncoder !== "undefined" && TextEncoder.prototype && typeof TextEncoder.prototype.encodeInto === "function") {
      var res = new TextEncoder().encodeInto(s, new Uint8Array(cap));
      if (res.read === s.length) return { html: s, cut: false };
      out = s.slice(0, res.read);
    } else {
      var limit = Math.floor(cap / 3);
      if (s.length <= limit) return { html: s, cut: false };
      out = s.slice(0, limit);
    }
    var cleanEnd = brokenEnd(out);
    if (cleanEnd < out.length) {
      out = out.slice(0, cleanEnd);
    } else {
      out = out.replace(/&#?[a-zA-Z0-9]{0,31}$/, "");
    }
    return { html: out, cut: true };
  }

  function extractAll(win, opts) {
    opts = opts || {};
    var doc = win.document;
    var metadata = getMetadata(doc, win.location);
    var found = findArticleRoot(doc);
    var articleHtml = "";
    var truncated = false;
    try {
      var root = found.root || null;
      // Oltre 4000 elementi costruisce una copia limitata in un documento
      // inerte (primi 4000 elementi e nodi di testo, in ordine di documento) e
      // la serializza con innerHTML, senza ricaricare immagini o script.
      if (root) {
        if (hasMoreThanElements(doc, root, MAX_ARTICLE_ELEMENTS)) {
          truncated = true;
          articleHtml = boundedInnerHtml(doc, root, MAX_ARTICLE_ELEMENTS);
        } else {
          articleHtml = root.innerHTML || "";
        }
      }
    } catch (e) { articleHtml = ""; }
    var rawHtml = String(articleHtml);
    var clipped = cutHtmlToBytes(rawHtml, MAX_ARTICLE_HTML);
    if (clipped.cut) {
      truncated = true;
      rawHtml = clipped.html;
    }
    var sel = selectionInfo(win);
    var selHtml = cutHtmlToBytes(sel.html, MAX_ARTICLE_HTML);
    var marked = collectHighlights(doc);
    var highlights = marked.slice(0, MAX_HIGHLIGHTS).map(function (h) {
      return { id: h.id, text: h.text.slice(0, MAX_HIGHLIGHT_TEXT) };
    });
    // Ciò che non ci sta si dice: il popup lo scrive nelle note di acquisizione.
    var cut = {
      selection: selHtml.cut || sel.text.length > MAX_SELECTION_TEXT,
      highlights: marked.length > MAX_HIGHLIGHTS || marked.some(function (h) { return h.text.length > MAX_HIGHLIGHT_TEXT; })
    };
    var articleText = found.root ? textOf(found.root) : "";
    // Custom selectors (options page, max 16) + structured-data inventory.
    // Both read data already in the page; no new requests, bounded output.
    var custom = [];
    var struct = { kinds: [], records: [] };
    try {
      var FubSel = (typeof FubSelectors !== "undefined") ? FubSelectors : null;
      var wanted = (opts && opts.selectors) || [];
      if (FubSel && wanted.length) custom = FubSel.collectBySelectors(doc, wanted);
      if (FubSel) struct = FubSel.structuredData(doc);
    } catch (e2) { /* selectors optional; core capture unaffected */ }
    return {
      metadata: metadata,
      reader: { kind: found.kind, chars: articleText.length, summary: summarize(articleText, 3) },
      articleHtml: rawHtml,
      truncated: truncated,
      selection: { text: String(sel.text).slice(0, MAX_SELECTION_TEXT), html: selHtml.html },
      highlights: highlights,
      cut: cut,
      custom: custom,
      struct: struct
    };
  }

  // --- content-script bootstrap (browser only) ------------------------------
  // Auto-mounts when loaded as an injected content script (classic script in
  // the ISOLATED world): answers only our own extension (sender.id must equal
  // runtime.id). Page-world posts cannot reach runtime messaging without an
  // externally_connectable entry, which this extension does not declare.
  var __mounted = false;
  function mountContentScript(ctx) {
    if (__mounted) return function () {};
    // Il popup inietta questo file a ogni apertura e ogni iniezione è un modulo
    // nuovo: chi c'era prima, nello stesso mondo isolato, lascia il posto.
    var place = typeof window !== "undefined" ? window : null;
    try { if (place && typeof place.__fubClipperUnmount === "function") place.__fubClipperUnmount(); } catch (e) { /* ignore */ }
    var bn = (ctx && ctx.browserNs) || (typeof browser !== "undefined" ? browser : null) || (typeof chrome !== "undefined" ? chrome : null);
    if (!bn || !bn.runtime || !bn.runtime.onMessage || !bn.runtime.onMessage.addListener) return function () {};
    var selfId = null;
    try { selfId = bn.runtime.id || null; } catch (e) { selfId = null; }
    var listener = function (msg, sender, sendResponse) {
      if (!msg || typeof msg !== "object") return false;
      // Answer our own extension pages and content scripts (matching
      // sender.id). When runtime.id is unavailable (test harness), fall back
      // to shape-gating: extension senders have .tab undefined (pages) or an
      // object .tab (content scripts); anything else is refused.
      if (selfId) { if (!sender || sender.id !== selfId) return false; }
      else if (!sender || (sender.tab !== undefined && (typeof sender.tab !== "object" || sender.tab === null))) return false;
      try {
        if (msg.type === "fub:extract") {
          var data = extractAll(typeof window !== "undefined" ? window : this, msg.opts);
          sendResponse({ ok: true, data: data });
          return true;
        }
        if (msg.type === "fub:highlight-selection") {
          var r = highlightSelection();
          sendResponse({ ok: true, data: r });
          return true;
        }
        if (msg.type === "fub:restore-highlights") {
          sendResponse({ ok: true, data: restoreHighlights(document, msg.records) });
          return true;
        }
        if (msg.type === "fub:clear-highlights") {
          sendResponse({ ok: true, data: clearHighlights(document) });
          return true;
        }
      } catch (e) {
        sendResponse({ ok: false, error: String((e && e.message) || e) });
        return true;
      }
      return false;
    };
    bn.runtime.onMessage.addListener(listener);
    __mounted = true;
    function unmount() {
      try { bn.runtime.onMessage.removeListener(listener); } catch (e) { /* ignore */ }
      __mounted = false;
      if (place && place.__fubClipperUnmount === unmount) place.__fubClipperUnmount = undefined;
    }
    if (place) place.__fubClipperUnmount = unmount;
    return unmount;
  }
  try {
    if (typeof window !== "undefined" && window.document && (typeof browser !== "undefined" || typeof chrome !== "undefined")) {
      mountContentScript({});
    }
  } catch (e) { /* node/test context: stay unmounted */ }

  function highlightSelection() {
    try {
      var sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return { created: 0 };
      var id = "h-" + Date.now().toString(36) + "-" + Math.floor(Math.random() * 0xffff).toString(16);
      var range = sel.getRangeAt(0);
      var mark = document.createElement("mark");
      mark.setAttribute("data-fub-highlight", id);
      try {
        range.surroundContents(mark);
      } catch (e) {
        // Overlapping ranges: wrap the text fallback instead of failing.
        mark.textContent = sel.toString();
        range.deleteContents();
        range.insertNode(mark);
      }
      sel.removeAllRanges();
      return { created: 1, id: id, text: textOf(mark).slice(0, MAX_HIGHLIGHT_TEXT) };
    } catch (e) {
      return { created: 0, error: String((e && e.message) || e) };
    }
  }

  return {
    getMetadata: getMetadata,
    findArticleRoot: findArticleRoot,
    summarize: summarize,
    selectionInfo: selectionInfo,
    collectHighlights: collectHighlights,
    collapseWhitespace: collapseWhitespace,
    restoreHighlights: restoreHighlights,
    clearHighlights: clearHighlights,
    cutHtmlToBytes: cutHtmlToBytes,
    extractAll: extractAll,
    highlightSelection: highlightSelection,
    mountContentScript: mountContentScript
  };
});
