/* Fub Clipper — convert.js
 * 1:1 mirror of `crates/fub-importers/src/clipper.rs` (TransferOwner, single
 * source of truth). Pure: HTML string in, stable JSON out. No network, no
 * HostApi, no fs. UMD (extension classic script + node require).
 *
 * Input:  clipHtml(html, { url?, selectionOnly?, title?, clippedAt? })
 * Output: { markdown, assets, notes }
 *   markdown: YAML frontmatter (title, source_url?, clipped_at) + body
 *   assets:   [{ orig_url, suggested_name }] — remote URLs are references,
 *             not downloaded bytes. Only an explicit capped download yields
 *             a content SHA-256 (images.js, via platform WebCrypto).
 *   notes:    [{ level: 'info'|'warn', message, entry }] — entry is a CSS-ish
 *             selector or URL pointing at the source construct.
 */
(function (root, factory) {
  if (typeof module !== "undefined" && module.exports) module.exports = factory();
  else root.FubConvert = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var MAX_INPUT = 2 * 1024 * 1024; // 2 MiB HTML in; markdown capped by capture.js (1 MiB)
  var MAX_ASSETS = 50;
  // Livelli di lista oltre i quali una voce non rientra più (come
  // MAX_LIST_INDENT in Rust): il rientro costa due spazi per livello per ogni
  // voce, e senza tetto una lista annidata centomila volte diventava decine di
  // GB di Markdown.
  var MAX_LIST_INDENT = 16;

  function templateVars() {
    return ["source_url", "title", "clipped_at", "excerpt"];
  }

  // An asset's orig_url is its correlation key before download. A remote
  // reference has no content hash; never label a URL-derived id as sha256.

  function yamlScalar(s) {
    function quote(v) {
      return JSON.stringify(v).replace(/[\u007f-\u009f\u2028\u2029]/g, function (c) {
        return "\\u" + ("0000" + c.charCodeAt(0).toString(16)).slice(-4);
      });
    }
    s = String(s == null ? "" : s);
    if (s === "" || /[:#\[\]{},&*!|>'"%@`\n\r]/.test(s.charAt(0)) || /[:\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(s) || /^\s|\s$/.test(s) || /\s#/.test(s)) {
      return quote(s);
    }
    if (/^([-?]([ \t]|$)|(---|\.\.\.)([ \t]|$))/.test(s)) return quote(s);
    if (/^(y|n|yes|no|on|off|true|false|null)$/i.test(s)) return quote(s);
    if (s === "~" || s === "=" || s === "<<" || /^[+-]?(\.(inf|nan)|0x_*[0-9a-f][0-9a-f_]*|0o_*[0-7][0-7_]*|0b_*[01][01_]*|[0-9][0-9_.\-+e]*|\.[0-9][0-9_.\-+e]*)$/i.test(s)) {
      return quote(s);
    }
    return s;
  }

  function suggestedName(url) {
    try {
      var u = new URL(url);
      var base = u.pathname.split("/").filter(Boolean).pop() || "image";
      base = base.split("?")[0].split("#")[0].slice(0, 80) || "image";
      if (!/\.[a-z0-9]{2,5}$/i.test(base)) base += ".img";
      return base.replace(/[^a-zA-Z0-9._-]+/g, "-");
    } catch (e) {
      return "image.img";
    }
  }

  function escText(s) {
    return String(s).replace(/\\/g, "\\\\").replace(/\*/g, "\\*").replace(/_/g, "\\_").replace(/`/g, "\\`").replace(/\[/g, "\\[").replace(/</g, "&lt;");
  }

  // Very small tag tokenizer: splits into tags/text, drops hostile constructs.
  function tokenize(html, notes) {
    var tokens = [];
    var re = /<!--[\s\S]*?-->|<[^>]*>|[^<]+/g;
    var m;
    while ((m = re.exec(html)) !== null) {
      var t = m[0];
      if (t.indexOf("<!--") === 0) continue; // strip comments silently
      tokens.push(t);
    }
    return tokens;
  }

  function parseAttrs(tag) {
    var attrs = {};
    var re = /([a-zA-Z_:][a-zA-Z0-9:._-]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g;
    var m;
    while ((m = re.exec(tag)) !== null) {
      var name = m[1].toLowerCase();
      var val = m[3] !== undefined ? m[3] : (m[4] !== undefined ? m[4] : m[5]);
      attrs[name] = val;
    }
    return attrs;
  }

  function tagName(tag) {
    var m = /^<\/?([a-zA-Z0-9]+)/.exec(tag);
    return m ? m[1].toLowerCase() : "";
  }

  function isHttpImg(src) {
    return typeof src === "string" && /^https?:\/\/[^\s"<>]+$/i.test(src);
  }

  // An href/src as the browser reads it: no control characters or spaces at
  // the ends, no tab or newline inside, so `java\tscript:` is `javascript:`.
  // Mirror of `browser_href` in html.rs.
  function browserHref(raw) {
    return String(raw || "").replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, "").replace(/[\t\n\r]/g, "");
  }

  // Scioglie i riferimenti a carattere in un solo passaggio da sinistra a
  // destra: i numerici (decimali ed esadecimali) e i nomi della tabella; i
  // nomi sconosciuti restano com'è. Condiviso tra attrText e markdownDestination.
  var DEST_ENTITIES = { amp: "&", colon: ":", sol: "/", quest: "?", num: "#", lt: "<", gt: ">", quot: '"', apos: "'", Tab: "\t", NewLine: "\n" };
  var ATTR_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: "\u00a0" };
  function decodeEntities(s, named) {
    return String(s == null ? "" : s).replace(/&(#[xX][0-9a-fA-F]{1,6}|#[0-9]{1,7}|[A-Za-z][A-Za-z0-9]{1,31});/g, function (whole, body) {
      if (body.charAt(0) === "#") {
        var code = body.charAt(1) === "x" || body.charAt(1) === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
        return code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff) ? "�" : String.fromCodePoint(code);
      }
      return Object.prototype.hasOwnProperty.call(named, body) ? named[body] : whole;
    });
  }

  function attrText(value) {
    return decodeEntities(value, ATTR_ENTITIES);
  }

  // The entities and backslash escapes that Markdown resolves in a link
  // destination, enough to see the scheme it will carry: numeric references,
  // and the named ones that write ASCII punctuation or a tab. Unknown names
  // stay as they are. Mirror of `markdown_destination` in html.rs.
  function markdownDestination(d) {
    return decodeEntities(d.replace(/\\([!-/:-@[-`{-~])/g, "$1"), DEST_ENTITIES);
  }

  // A non-http link destination the Markdown can carry as it is. The scheme
  // is judged on the address Markdown will resolve (entities and escapes
  // decoded, then read as the browser reads it): javascript:, vbscript: and
  // data:, also masked as `javascript&colon;` or `javascript\:`, drop the
  // link. Other schemes stay, as an importer carries its own (`evernote://`)
  // and rendering filters them again; a relative `a&amp;b.html` stays.
  // Mirror of `safe_destination` in html.rs.
  function safeDestination(d) {
    if (/[\s\x00-\x1f\x7f-\x9f"<>]/.test(d)) return false;
    var head = browserHref(markdownDestination(d)).split(/[/?#]/)[0];
    var colon = head.indexOf(":");
    return colon === -1 || !/^(javascript|vbscript|data)$/i.test(head.slice(0, colon));
  }

  function mdUrl(u) {
    var s = String(u);
    // URLs reaching here passed safeDestination (no spaces); wrap in <>
    // when a paren slipped through from page markup.
    if (/[()]/.test(s)) return "<" + s.replace(/[<>]/g, "") + ">";
    return s;
  }

  // HTML -> Markdown. Handles the everyday subset; unknown tags degrade to
  // their text content. Hostile constructs are dropped with a note.
  function htmlToMarkdown(html, opts, assets, notes) {
    opts = opts || {};
    assets = assets || [];
    notes = notes || [];
    var out = [];
    var listStack = []; // {type:'ul'|'ol', n:number}
    var linkStack = [];
    var preDepth = 0;
    var preText = [];
    var PRE = Object.assign({ apos: "'" }, ATTR_ENTITIES);
    var skipDepth = 0; // inside script/style/noscript/template
    var blockquoteDepth = 0;
    var tableCell = 0;
    var flattened = false;
    var pushAsset = function (url, entry) {
      if (assets.length >= MAX_ASSETS) {
        notes.push({ level: "warn", message: "asset limit reached, extra images kept as URLs", entry: entry || "img" });
        return -1;
      }
      var a = { orig_url: url, suggested_name: suggestedName(url) };
      assets.push(a);
      return assets.length - 1;
    };

    var tokens = tokenize(String(html));
    var needBlank = function () {
      if (out.length && out[out.length - 1] !== "\n\n") out.push("\n\n");
    };
    var closePre = function () {
      var body = preText.join("");
      preText = [];
      if (body.charAt(0) === "\n") body = body.slice(1);
      else if (body.charAt(0) === "\r" && body.charAt(1) === "\n") body = body.slice(2);
      var end = body.length;
      while (end > 0 && body.charAt(end - 1) === "\n") {
        end--;
        if (end > 0 && body.charAt(end - 1) === "\r") end--;
      }
      body = body.slice(0, end);
      if (/^\s*$/.test(body)) return;
      var ticks = body.match(/`+/g);
      var fenceLen = 3;
      if (ticks) {
        for (var i = 0; i < ticks.length; i++) {
          if (ticks[i].length >= fenceLen) fenceLen = ticks[i].length + 1;
        }
      }
      var fence = "`".repeat(fenceLen);
      out.push(fence + "\n" + body + "\n" + fence + "\n\n");
    };
    var text = function (s) {
      if (preDepth > 0) { preText.push(decodeEntities(s, PRE).replace(/\u00a0/g, " ")); return; }
      var decoded = s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
      if (/^\s*$/.test(decoded)) { out.push(" "); return; }
      out.push(escText(decoded.replace(/\s+/g, " ")));
    };

    for (var ti = 0; ti < tokens.length; ti++) {
      var tok = tokens[ti];
      if (tok.charAt(0) !== "<") { if (!skipDepth) text(tok); continue; }
      var name = tagName(tok);
      var closing = tok.charAt(1) === "/";
      var attrs = (!closing && name) ? parseAttrs(tok) : {};

      if (name === "script" || name === "style" || name === "noscript" || name === "template" || name === "iframe" || name === "object" || name === "embed") {
        if (!closing) { skipDepth++; notes.push({ level: "info", message: "dropped <" + name + "> content", entry: name }); }
        else if (skipDepth > 0) skipDepth--;
        continue;
      }
      if (skipDepth) continue;
      if (preDepth > 0) {
        if (name === "pre") {
          if (!closing) preDepth++;
          else if (--preDepth === 0) closePre();
        } else if (name === "br") {
          preText.push("\n");
        } else if (closing && (name === "div" || name === "p" || name === "li" || name === "tr")) {
          var tail = preText.length ? preText[preText.length - 1] : "";
          if (tail && tail.charAt(tail.length - 1) !== "\n") preText.push("\n");
        } else if (!closing && name === "img" && attrs.alt) {
          preText.push(attrText(attrs.alt));
        }
        continue;
      }
      if (attrs && (attrs.onclick !== undefined || attrs.onload !== undefined || attrs.onerror !== undefined)) {
        notes.push({ level: "info", message: "dropped event handler attribute", entry: name });
      }
      var href = browserHref(attrs.href || attrs.src || "");
      if (/^javascript:/i.test(href)) {
        notes.push({ level: "warn", message: "dropped javascript: URL", entry: name });
        if (name === "a") { if (!closing) linkStack.push(null); else linkStack.pop(); }
        continue;
      }

      switch (name) {
        case "h1": case "h2": case "h3": case "h4": case "h5": case "h6": {
          if (!closing) { needBlank(); out.push("#".repeat(Number(name.charAt(1))) + " "); }
          else out.push("\n\n");
          break;
        }
        case "p": case "div": case "section": case "article": case "header": case "footer": case "main":
          if (!closing) needBlank(); else out.push("\n\n");
          break;
        case "br": out.push("  \n"); break;
        case "hr": needBlank(); out.push("---\n\n"); break;
        case "strong": case "b": out.push("**"); break;
        case "em": case "i": out.push("_"); break;
        case "s": case "strike": case "del": out.push("~~"); break;
        case "code": out.push("`"); break;
        case "pre":
          if (!closing) { needBlank(); preText = []; preDepth = 1; }
          break;
        case "blockquote":
          if (!closing) { needBlank(); blockquoteDepth++; }
          else { if (blockquoteDepth > 0) blockquoteDepth--; out.push("\n\n"); }
          break;
        case "a":
          if (!closing) {
            linkStack.push({ dest: browserHref(attrs.href || ""), at: out.length });
            out.push("[");
          } else {
            // A link that drops leaves its label as plain text, without the
            // brackets a `[label]: …` definition would turn back into a
            // link. A dropped javascript: link wrote no "[" at all.
            var open = linkStack.pop();
            var dest = open ? open.dest : "";
            if (open === null) { /* nothing to close */ }
            else if (dest && isHttpImg(dest)) out.push("](" + mdUrl(dest) + ")");
            else if (!open) out.push("]");
            else {
              if (dest && safeDestination(dest)) out.push("](" + mdUrl(dest) + ")");
              else out[open.at] = "";
              if (dest) notes.push({ level: "info", message: "kept non-http link as text", entry: "a" });
            }
          }
          break;
        case "img": {
          var src = attrs.src || "";
          var decodedSrc = attrText(src);
          var alt = attrText(attrs.alt || "image");
          if (isHttpImg(decodedSrc)) {
            pushAsset(decodedSrc, "img");
            out.push("![" + escText(alt).slice(0, 120) + "](" + mdUrl(src) + ")");
          } else if (src) {
            notes.push({ level: "info", message: "non-http image kept as alt text (data:/blob: never fetched)", entry: "img" });
            out.push(escText(alt));
          }
          break;
        }
        case "ul":
          if (!closing) { needBlank(); listStack.push({ type: "ul", n: 0 }); }
          else { listStack.pop(); out.push("\n"); }
          break;
        case "ol":
          if (!closing) { needBlank(); listStack.push({ type: "ol", n: Number(attrs.start) || 1 }); }
          else { listStack.pop(); out.push("\n"); }
          break;
        case "li":
          if (!closing) {
            var depth = Math.max(listStack.length - 1, 0);
            if (depth > MAX_LIST_INDENT && !flattened) {
              flattened = true;
              notes.push({ level: "warn", message: "list nesting deeper than " + MAX_LIST_INDENT + " levels kept at that level", entry: "li" });
            }
            var indent = "  ".repeat(Math.min(depth, MAX_LIST_INDENT));
            var top = listStack[listStack.length - 1];
            out.push("\n" + indent + (top && top.type === "ol" ? (top.n++) + ". " : "- "));
          }
          break;
        case "mark": out.push("=="); break; // highlights survive as ==text==
        case "table": if (!closing) needBlank(); else out.push("\n\n"); break;
        case "tr": if (!closing) out.push("\n| "); tableCell = 0; break;
        case "th": case "td":
          if (!closing) { if (tableCell++ > 0) out.push(" | "); }
          break;
        default:
          // unknown/presentational tags degrade to nothing; text flows through
          break;
      }
      void tableCell;
    }
    if (preDepth > 0) { preDepth = 0; closePre(); }
    var md = out.join("").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    if (blockquoteDepth > 0) {
      md = md.split("\n").map(function (l) { return "> " + l; }).join("\n");
    }
    return md;
  }

  function clipHtml(html, opts) {
    opts = opts || {};
    if (typeof html !== "string") { var e = new Error("bad_args: html must be a string"); e.code = "bad_args"; throw e; }
    // No character-count fallback: modern supported browsers provide
    // TextEncoder, and a missing encoder must not weaken a byte limit.
    if (typeof TextEncoder === "undefined" || !TextEncoder.prototype.encodeInto) {
      var unavailable = new Error("unavailable: UTF-8 encoder required"); unavailable.code = "unavailable"; throw unavailable;
    }
    var encoder = new TextEncoder();
    var inBytes = html.length > MAX_INPUT ? html.length : encoder.encode(html).length;
    if (inBytes > MAX_INPUT) { var e2 = new Error("bad_args: html exceeds 2 MiB"); e2.code = "bad_args"; throw e2; }
    var assets = [];
    var notes = [];
    var body = htmlToMarkdown(html, opts, assets, notes);
    if (opts.selectionOnly) notes.push({ level: "info", message: "converted from selection only", entry: "selection" });
    var title = String(opts.title || "Untitled clip").slice(0, 512) || "Untitled clip";
    var clippedAt = opts.clippedAt || new Date().toISOString();
    var fm = ["---", "title: " + yamlScalar(title)];
    if (opts.url) fm.push("source_url: " + yamlScalar(opts.url));
    fm.push("clipped_at: " + yamlScalar(clippedAt));
    fm.push("---", "");
    var head = fm.join("\n") + "\n";
    // The capture ceiling (1 MiB, enforced by capture.js and the app) applies
    // to top.markdown: truncate the BODY to fit, never the frontmatter, and
    // say so in notes so the truncation is visible, not silent.
    var room = 1048576 - encoder.encode(head).length;
    var tail = body || "(empty capture)";
    var marker = "\n\n…[truncated to fit the 1 MiB capture limit]";
    var markerBytes = encoder.encode(marker).length;
    if (room < markerBytes) {
      var e3 = new Error("bad_args: frontmatter exceeds capture limit"); e3.code = "bad_args"; throw e3;
    }
    if (encoder.encode(tail).length > room) {
      var prefix = new Uint8Array(room - markerBytes);
      tail = tail.slice(0, encoder.encodeInto(tail, prefix).read) + marker;
      notes.push({ level: "warn", message: "body truncated to fit the 1 MiB capture limit", entry: "clip" });
    }
    return { markdown: head + tail, assets: assets, notes: notes };
  }

  function markdownForSelection(html, opts) {
    var o = Object.assign({}, opts, { selectionOnly: true });
    return clipHtml(html, o).markdown;
  }

  return {
    MAX_INPUT: MAX_INPUT,
    MAX_ASSETS: MAX_ASSETS,
    MAX_LIST_INDENT: MAX_LIST_INDENT,
    templateVars: templateVars,
    htmlToMarkdown: htmlToMarkdown,
    clipHtml: clipHtml,
    markdownForSelection: markdownForSelection
  };
});
