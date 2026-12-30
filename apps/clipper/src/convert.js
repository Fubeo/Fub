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
  // Livelli di citazione oltre i quali il testo non rientra più (gemella di
  // MAX_QUOTE_DEPTH in Rust): il segno si ripete per livello su ogni riga.
  var MAX_QUOTE_DEPTH = 16;
  // Tetto di `start` su `<ol>`: il Markdown accetta al più nove cifre
  // (`1234567890.` non è una voce di elenco). Gemella di `MAX_LIST_START` in
  // `html.rs`.
  var MAX_LIST_START = 999999999;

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

  // Una pagina che mostra `&lt;b&gt;` porta qui quel testo già sciolto: senza
  // la barra davanti alla `&` il Markdown lo leggerebbe `<b>`. Gemella di
  // `esc_text` in html.rs.
  function escText(s) {
    return String(s).replace(/\\/g, "\\\\").replace(/&(?=(?:#[xX][0-9a-fA-F]{1,30}|#[0-9]{1,31}|[a-zA-Z][a-zA-Z0-9]{0,31});)/g, "\\&").replace(/\*/g, "\\*").replace(/_/g, "\\_").replace(/`/g, "\\`").replace(/[[\]]/g, "\\$&").replace(/</g, "&lt;");
  }

  var DROPPED_TAGS = {
    script: true, style: true, noscript: true, template: true,
    iframe: true, object: true, embed: true
  };
  var RE_END_SCRIPT = /<\/script[\t\n\f\r />]/gi;
  var RE_END_STYLE = /<\/style[\t\n\f\r />]/gi;

  function isAsciiLetter(code) {
    return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
  }

  function isAsciiSpace(code) {
    return code === 32 || code === 9 || code === 10 || code === 12 || code === 13;
  }

  function isAttrNameChar(code) {
    return isAsciiLetter(code) || (code >= 48 && code <= 57) || code === 58 || code === 95 || code === 45 || code === 46;
  }

  function opensTagOrComment(html, pos) {
    if (pos + 1 >= html.length) return false;
    var c = html.charCodeAt(pos + 1);
    return isAsciiLetter(c) || c === 33 || c === 63 || c === 47;
  }

  // Un tag si chiude su sé stesso se finisce con `/>` preceduto da uno spazio
  // ASCII, da una virgoletta o dal solo nome del tag senza attributi. Uno `/`
  // in fondo a un valore senza virgolette (`<iframe src=http://a.it/>`) fa
  // parte del valore, non chiude il tag.
  function isSelfClosing(tag) {
    if (tag.length < 4 || tag.charAt(0) !== "<" || tag.charAt(1) === "/" || tag.slice(-2) !== "/>") {
      return false;
    }
    var before = tag.charCodeAt(tag.length - 3);
    if (isAsciiSpace(before) || before === 34 || before === 39) return true;
    return /^<[a-zA-Z][^\t\n\f\r "'=\/>]*\/>$/.test(tag);
  }

  // Posizione subito dopo il `>` che chiude il tag iniziato a `i`.
  // Una virgoletta apre un valore solo quando l'ultimo carattere non bianco
  // prima di lei è `=`; se la pagina ha virgolette rotte fino in fondo,
  // imposta `state.quotesBroken` e ripiega sul primo `>` dopo `i`.
  function tagEnd(html, i, state) {
    if (state.quotesBroken) {
      var gt = html.indexOf(">", i + 1);
      return gt === -1 ? -1 : gt + 1;
    }
    var quote = 0;
    var lastNonWs = 0;
    var firstGt = -1;
    for (var j = i + 1; j < html.length; j++) {
      var c = html.charCodeAt(j);
      if (quote !== 0) {
        if (c === quote) {
          quote = 0;
          lastNonWs = c;
        } else if (c === 62 && firstGt === -1) {
          firstGt = j;
        }
      } else if (c === 62) {
        return j + 1;
      } else if ((c === 34 || c === 39) && lastNonWs === 61) {
        quote = c;
      } else if (!isAsciiSpace(c)) {
        lastNonWs = c;
      }
    }
    if (quote !== 0) {
      state.quotesBroken = true;
      return firstGt === -1 ? -1 : firstGt + 1;
    }
    return -1;
  }

  function rawTextTag(tok) {
    if (tok.length < 7 || tok.charAt(1) === "/" || isSelfClosing(tok)) return null;
    var name = tagName(tok);
    return name === "script" || name === "style" ? name : null;
  }

  function findRawTextEnd(html, from, name) {
    var re = name === "script" ? RE_END_SCRIPT : RE_END_STYLE;
    re.lastIndex = from;
    var m = re.exec(html);
    return m ? m.index : -1;
  }

  // Tokenizer lineare (gemello di `tokenize` in html.rs): divide in tag e
  // testo, scarta i commenti e salta il contenuto grezzo di script e style.
  function tokenize(html) {
    var tokens = [];
    var len = html.length;
    var i = 0;
    var noCommentEnd = false;
    var state = { quotesBroken: false };
    while (i < len) {
      if (html.charCodeAt(i) === 60) {
        if (!noCommentEnd && html.slice(i, i + 4) === "<!--") {
          var commentEnd = html.indexOf("-->", i + 4);
          if (commentEnd !== -1) {
            i = commentEnd + 3;
            continue;
          }
          noCommentEnd = true;
        }
        var hasNext = i + 1 < len;
        var next = hasNext ? html.charCodeAt(i + 1) : 0;
        var isNamedTag = hasNext && (
          isAsciiLetter(next) || (next === 47 && i + 2 < len && isAsciiLetter(html.charCodeAt(i + 2)))
        );
        if (isNamedTag) {
          var end = tagEnd(html, i, state);
          if (end !== -1) {
            var tok = html.slice(i, end);
            tokens.push({ tag: true, raw: tok });
            i = end;
            var raw = rawTextTag(tok);
            if (raw) {
              var closeAt = findRawTextEnd(html, i, raw);
              if (closeAt === -1) break;
              i = closeAt;
            }
            continue;
          }
          tokens.push({ tag: false, raw: html.slice(i) });
          break;
        }
        if (hasNext && (next === 33 || next === 63 || next === 47)) {
          var gt = html.indexOf(">", i + 1);
          if (gt !== -1) {
            tokens.push({ tag: true, raw: html.slice(i, gt + 1) });
            i = gt + 1;
            continue;
          }
          tokens.push({ tag: false, raw: html.slice(i) });
          break;
        }
      }
      var start = i;
      var scan = html.charCodeAt(i) === 60 ? i + 1 : i;
      while (true) {
        var pos = html.indexOf("<", scan);
        if (pos === -1) {
          tokens.push({ tag: false, raw: html.slice(start) });
          i = len;
          break;
        }
        if (opensTagOrComment(html, pos)) {
          tokens.push({ tag: false, raw: html.slice(start, pos) });
          i = pos;
          break;
        }
        scan = pos + 1;
      }
    }
    return tokens;
  }

  // Legge gli attributi di un tag in un solo passaggio (gemella di `parse_attrs`
  // in html.rs): tiene il primo valore per ogni nome e scarta quelli senza `=`.
  function parseAttrs(tag) {
    var attrs = Object.create(null);
    var len = tag.length;
    var i = 0;
    // Salta `<` o `</` e il nome del tag.
    if (i < len && tag.charCodeAt(i) === 60) i++;
    if (i < len && tag.charCodeAt(i) === 47) i++;
    while (i < len) {
      var c = tag.charCodeAt(i);
      if (isAsciiSpace(c) || c === 62 || c === 47) break;
      i++;
    }
    while (i < len) {
      while (i < len) {
        var sp = tag.charCodeAt(i);
        if (!isAsciiSpace(sp) && sp !== 47) break;
        i++;
      }
      if (i >= len || tag.charCodeAt(i) === 62) break;
      var ns = i;
      while (i < len && isAttrNameChar(tag.charCodeAt(i))) i++;
      if (ns === i) {
        i++;
        continue;
      }
      var name = tag.slice(ns, i).toLowerCase();
      while (i < len && isAsciiSpace(tag.charCodeAt(i))) i++;
      if (i >= len || tag.charCodeAt(i) !== 61) continue;
      i++;
      while (i < len && isAsciiSpace(tag.charCodeAt(i))) i++;
      if (i >= len) break;
      var val;
      var next;
      var q = tag.charCodeAt(i);
      if (q === 34 || q === 39) {
        var vs = i + 1;
        var ve = vs;
        while (ve < len && tag.charCodeAt(ve) !== q) ve++;
        val = tag.slice(vs, ve);
        next = ve + 1;
      } else {
        var uvs = i;
        var uve = uvs;
        while (uve < len) {
          var uc = tag.charCodeAt(uve);
          if (isAsciiSpace(uc) || uc === 62) break;
          uve++;
        }
        val = tag.slice(uvs, uve);
        next = uve;
      }
      if (!(name in attrs)) attrs[name] = val;
      i = next;
      if (i > len) break;
    }
    return attrs;
  }

  function tagName(tag) {
    var m = /^<\/?([^\t\n\f\r \/>]+)/.exec(tag);
    return m ? m[1].replace(/[A-Z]+/g, function (s) { return s.toLowerCase(); }) : "";
  }

  function isHttpImg(src) {
    return typeof src === "string" && /^https?:\/\/[^\s"<>]+$/i.test(src);
  }

  // An href/src as the browser reads it: no control characters or spaces at
  // the ends, no tab or newline inside, so `java\tscript:` is `javascript:`.
  // Mirror of `browser_href` in html.rs.
  function browserHref(raw) {
    var s = String(raw || "");
    var start = 0;
    var end = s.length;
    while (start < end && s.charCodeAt(start) <= 32) start++;
    while (end > start && s.charCodeAt(end - 1) <= 32) end--;
    return s.slice(start, end).replace(/[\t\n\r]/g, "");
  }

  // Scioglie i riferimenti a carattere in un solo passaggio da sinistra a
  // destra: i numerici (decimali ed esadecimali) e i nomi della tabella; i
  // nomi sconosciuti restano com'è. Condiviso tra testo, <pre>, attrText e
  // markdownDestination. La tabella è corta perché la pagina arriva già letta
  // dal browser, che scrive come nomi solo questi; un file importato li ha
  // tutti, e li scioglie `html/entities.rs`.
  var DEST_ENTITIES = { amp: "&", colon: ":", sol: "/", quest: "?", num: "#", lt: "<", gt: ">", quot: '"', apos: "'", Tab: "\t", NewLine: "\n" };
  var TEXT_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: "\u00a0", apos: "'" };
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
    return decodeEntities(value, TEXT_ENTITIES);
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

  // Pulisce un tratto di Markdown fuori dai blocchi di codice in tempo lineare:
  // toglie spazi e tab in fondo a ogni riga camminando indietro dalla fine,
  // lascia al più una riga vuota di seguito e scarta le righe vuote in testa e
  // in coda al tratto, tenendo il rientro iniziale delle righe non vuote.
  // Gemella di `clean_stretch` in `crates/fub-importers/src/html.rs`.
  function cleanStretch(stretch) {
    var lines = stretch.split("\n");
    var kept = [];
    var pendingBlank = false;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var end = line.length;
      while (end > 0) {
        var code = line.charCodeAt(end - 1);
        if (code !== 32 && code !== 9) break;
        end--;
      }
      if (end === 0) {
        if (kept.length > 0) pendingBlank = true;
        continue;
      }
      if (pendingBlank) {
        kept.push("");
        pendingBlank = false;
      }
      kept.push(end === line.length ? line : line.slice(0, end));
    }
    return kept.join("\n");
  }

  // Il testo di una cella su una riga sola: gli a capo diventano `<br />`, come
  // li scrive l'editor delle tabelle, e le barre non dividono la cella.
  // Gemella di `cell_text` in `crates/fub-importers/src/html/blocks.rs`.
  function cellText(raw) {
    return raw.split("\n")
      .map(function (line) { return line.trim(); })
      .filter(function (line) { return line !== ""; })
      .join("<br />")
      .replace(/\|/g, "\\|");
  }

  // Converte il sottoinsieme HTML comune in Markdown (gemella di
  // `html_to_markdown` in `crates/fub-importers/src/html.rs`): i tag
  // sconosciuti lasciano il loro testo, i costrutti ostili vengono scartati
  // con una nota. Nei blocchi di codice (`<pre>`) porta solo `\r\n` e `\r`
  // isolati a `\n` senza toccare altro; la pulizia finale (spazi e tab in
  // fondo a ogni riga, al più una riga vuota di seguito, nessuna riga vuota ai
  // bordi) passa solo sui tratti fra un blocco di codice e l'altro, che
  // vengono poi uniti ai blocchi di codice con una riga vuota.
  function htmlToMarkdown(html, opts, assets, notes) {
    opts = opts || {};
    assets = assets || [];
    notes = notes || [];
    var out = [];
    var codeBlocks = [];
    var quotes = []; // {at, depth}: cambi di livello delle citazioni
    var quoteDepth = 0;
    var freshItem = -1; // lunghezza di `out` subito dopo il segno di una voce
    var loneBox = false; // la voce fresca è una casella sola: finisce col suo blocco
    var tables = []; // {start, rows, cell, layout}
    var pendingSpace = false;
    var markerDepth = [0, 0, 0, 0];
    var pending = [];
    var opened = [];
    var closers = 0;
    var closersEnd = 0;
    var codeDepth = 0;
    var codeText = "";
    var lastCodeText = "";
    var lastCodePiece = "";
    var lastCodeEnd = 0;
    var listStack = []; // {type:'ul'|'ol', n:number}
    var linkStack = [];
    var preDepth = 0;
    var preText = [];
    var skipName = null;
    var skipDepth = 0;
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
    var lastClose = Object.create(null);
    for (var li = 0; li < tokens.length; li++) {
      if (tokens[li].tag && tokens[li].raw.charAt(1) === "/") {
        var closeName = tagName(tokens[li].raw);
        if (Object.prototype.hasOwnProperty.call(DROPPED_TAGS, closeName)) {
          lastClose[closeName] = li;
        }
      }
    }
    // Struttura a blocchi: gemella di `Blocks` in
    // `crates/fub-importers/src/html/blocks.rs`.
    var blank = function () {
      if (out.length && out[out.length - 1] !== "\n\n") out.push("\n\n");
    };
    // Il primo blocco di una voce di elenco resta sulla riga del segno, e un
    // blocco vuoto non stacca la sua voce.
    var openBlock = function () { if (out.length !== freshItem) blank(); };
    var closeBlock = function () {
      if (out.length === freshItem && !loneBox) return;
      closeItem();
      out.push("\n\n");
    };
    var item = function (marker) { out.push(marker); freshItem = out.length; loneBox = false; };
    // Dopo una voce rimasta vuota il blocco seguente non è suo.
    var closeItem = function () { freshItem = -1; loneBox = false; };
    // Una casella da spuntare: in testa a una voce ne prende il segno, a
    // inizio riga apre una voce sua, in mezzo al testo resta fra quadre.
    var checkbox = function (checked) {
      var mark = checked ? "[x] " : "[ ] ";
      if (out.length === freshItem) {
        item(mark);
      } else if (!out.length || /\n$/.test(out[out.length - 1])) {
        block();
        item("- " + mark);
        loneBox = true;
      } else {
        inline(mark.trim());
        pendingSpace = true;
      }
    };
    var notACell = function () {
      if (tables.length) tables[tables.length - 1].layout = true;
    };
    // Un blocco che non sta sulla riga di una voce né in una cella.
    var standalone = function () { blank(); notACell(); };
    // Chiude la cella aperta, se c'è. Prima va chiamata `block`, che chiude
    // l'enfasi dentro la cella.
    var closeCell = function () {
      var table = tables[tables.length - 1];
      if (table && table.cell !== -1) {
        if (!table.rows.length) table.rows.push([]);
        table.rows[table.rows.length - 1].push([table.cell, out.length]);
        table.cell = -1;
      }
      blank();
    };
    // Chiude la tabella più interna: con almeno due celle e senza blocchi che
    // una cella non porta diventa una tabella Markdown con la prima riga per
    // testata, larga quanto la riga più lunga (le celle in più di una riga
    // sparirebbero). Il testo fuori dalle celle, come la didascalia, va prima.
    // Le altre restano un seguito di paragrafi.
    var closeTable = function () {
      closeCell();
      var table = tables.pop();
      if (!table || table.layout) return;
      var count = 0;
      for (var i = 0; i < table.rows.length; i++) count += table.rows[i].length;
      if (count < 2) return;
      var outside = "";
      var rows = [];
      var width = 0;
      var at = table.start;
      for (var ri = 0; ri < table.rows.length; ri++) {
        var cells = [];
        var filled = false;
        for (var ci = 0; ci < table.rows[ri].length; ci++) {
          var range = table.rows[ri][ci];
          outside += out.slice(at, range[0]).join("");
          var cell = cellText(out.slice(range[0], range[1]).join(""));
          if (cell !== "") filled = true;
          cells.push(cell);
          at = range[1];
        }
        if (filled) {
          rows.push(cells);
          width = Math.max(width, cells.length);
        }
      }
      outside = cleanStretch(outside + out.slice(at).join(""));
      out.length = table.start;
      closers = 0;
      closersEnd = -1;
      lastCodeEnd = -1;
      freshItem = -1;
      if (outside !== "") out.push(outside, "\n\n");
      if (width === 0) return;
      while (rows[0].length < width) rows[0].push("");
      var lines = rows.map(function (row) { return "| " + row.join(" | ") + " |\n"; });
      lines.splice(1, 0, "|" + " --- |".repeat(width) + "\n");
      out.push(lines.join(""), "\n\n");
    };
    // Chiude un blocco `<pre>`: porta `\r\n` e `\r` isolati a `\n` senza
    // toccare altro del corpo, spinge il blocco recinto in `out` e segna il
    // suo indice in `codeBlocks` così la pulizia finale lo lascia intatto.
    var closePre = function () {
      block();
      var body = preText.join("");
      preText = [];
      if (body.indexOf("\r") !== -1) {
        body = body.replace(/\r\n?/g, "\n");
      }
      if (body.charCodeAt(0) === 10) body = body.slice(1);
      var end = body.length;
      while (end > 0 && body.charCodeAt(end - 1) === 10) {
        end--;
      }
      if (end < body.length) body = body.slice(0, end);
      if (body.trim() === "") return;
      var fenceLen = 3;
      var run = 0;
      for (var i = 0; i < body.length; i++) {
        if (body.charCodeAt(i) === 96) {
          run++;
          if (run >= fenceLen) fenceLen = run + 1;
        } else {
          run = 0;
        }
      }
      var fence = "`".repeat(fenceLen);
      codeBlocks.push(out.length);
      out.push(fence + "\n" + body + "\n" + fence);
      out.push("\n\n");
    };
    // Stato degli spazi, dei segni di enfasi pendenti e del codice in linea
    // (gemello di `InlineState` in `crates/fub-importers/src/html.rs`).
    var markerSlot = function (marker) {
      if (marker === "**") return 0;
      if (marker === "_") return 1;
      if (marker === "~~") return 2;
      if (marker === "==") return 3;
      throw new Error("segno di enfasi sconosciuto: " + marker);
    };
    // Scrive le chiusure di `markers` in ordine inverso prima di eventuali a
    // capo forzati (`"  \n"`) in coda a `out`. Quando le accoda in fondo
    // aggiorna `closers` e `closersEnd`; quando le inserisce prima di un a
    // capo azzera il conteggio.
    var writeClosers = function (markers) {
      if (markers.length === 0) return;
      var at = out.length;
      while (at > 0 && out[at - 1] === "  \n") at--;
      var marks = [];
      for (var i = markers.length - 1; i >= 0; i--) marks.push(markers[i]);
      if (at === out.length) {
        if (out.length === closersEnd) closers += markers.length;
        else closers = markers.length;
        for (var j = 0; j < marks.length; j++) out.push(marks[j]);
        closersEnd = out.length;
      } else {
        Array.prototype.splice.apply(out, [at, 0].concat(marks));
        closers = 0;
      }
    };
    // Emette il codice in linea raccolto in `codeText`, spostando fuori gli
    // spazi ai bordi e scegliendo un recinto più lungo di ogni serie di
    // backtick nel testo. Se il pezzo precedente in coda a `out` è l'ultimo
    // tratto di codice scritto, li fonde in un tratto solo.
    var emitCode = function () {
      if (codeText === "") return;
      var raw = codeText;
      codeText = "";
      var startsSpace = raw.charAt(0) === " ";
      var endsSpace = raw.charAt(raw.length - 1) === " ";
      var code = raw.replace(/^ +| +$/g, "");
      if (code === "") {
        pendingSpace = true;
        return;
      }
      if (startsSpace) pendingSpace = true;
      flush();
      if (out.length === lastCodeEnd && out.length > 0 && out[out.length - 1] === lastCodePiece) {
        out.pop();
        code = lastCodeText + code;
      }
      var maxRun = 0;
      var run = 0;
      for (var i = 0; i < code.length; i++) {
        if (code.charCodeAt(i) === 96) {
          run++;
          if (run > maxRun) maxRun = run;
        } else {
          run = 0;
        }
      }
      var fence = "`".repeat(maxRun + 1);
      var pad = (code.charCodeAt(0) === 96 || code.charCodeAt(code.length - 1) === 96) ? " " : "";
      var piece = fence + pad + code + pad + fence;
      out.push(piece);
      lastCodeText = code;
      lastCodePiece = piece;
      lastCodeEnd = out.length;
      pendingSpace = endsSpace;
    };
    // Scarica l'eventuale spazio in sospeso e i segni pendenti; se un segno
    // riapre subito una chiusura appena scritta in coda a `out`, la rimuove
    // invece di scrivere segni doppi.
    var flush = function () {
      emitCode();
      if (pendingSpace && out.length > 0 && !/\s$/.test(out[out.length - 1])) {
        out.push(" ");
      }
      pendingSpace = false;
      for (var i = 0; i < pending.length; i++) {
        var marker = pending[i];
        if (closers > 0 && out.length === closersEnd && out[out.length - 1] === marker) {
          out.pop();
          closers--;
          closersEnd--;
        } else {
          out.push(marker);
        }
        opened.push(marker);
      }
      pending.length = 0;
    };
    var text = function (decoded) {
      if (codeDepth > 0) {
        var collapsed = decoded.replace(/\s+/g, " ");
        if (codeText.charAt(codeText.length - 1) === " " && collapsed.charAt(0) === " ") {
          collapsed = collapsed.slice(1);
        }
        codeText += collapsed;
        return;
      }
      emitCode();
      if (/^\s*$/.test(decoded)) { pendingSpace = true; return; }
      if (/^\s/.test(decoded)) pendingSpace = true;
      flush();
      out.push(escText(decoded.trim().replace(/\s+/g, " ")));
      pendingSpace = /\s$/.test(decoded);
    };
    var open = function (marker) {
      if (codeDepth > 0) return;
      var slot = markerSlot(marker);
      if (markerDepth[slot] === 0) emitCode();
      markerDepth[slot]++;
      if (markerDepth[slot] === 1) pending.push(marker);
    };
    var close = function (marker) {
      if (codeDepth > 0) return;
      var slot = markerSlot(marker);
      if (markerDepth[slot] === 0) return;
      markerDepth[slot]--;
      if (markerDepth[slot] > 0) return;
      emitCode();
      var at = pending.indexOf(marker);
      if (at !== -1) {
        pending.splice(at, 1);
      } else {
        at = opened.indexOf(marker);
        if (at !== -1) {
          writeClosers(opened.slice(at));
          var above = opened.splice(at + 1);
          opened.pop();
          pending = above.concat(pending);
        }
      }
    };
    var inline = function (piece) {
      flush();
      out.push(piece);
    };
    var block = function () {
      emitCode();
      if (opened.length > 0) {
        writeClosers(opened);
        pending = opened.concat(pending);
        opened.length = 0;
      }
      pendingSpace = false;
    };

    for (var ti = 0; ti < tokens.length; ti++) {
      var token = tokens[ti];
      if (!token.tag) {
        if (skipName === null) {
          var decoded = decodeEntities(token.raw, TEXT_ENTITIES);
          if (preDepth > 0) preText.push(decoded.replace(/\u00a0/g, " "));
          else text(decoded);
        }
        continue;
      }
      var tok = token.raw;
      var name = tagName(tok);
      var closing = tok.charAt(1) === "/";

      if (skipName !== null) {
        if (name === skipName) {
          if (!closing) {
            if (!isSelfClosing(tok)) skipDepth++;
          } else {
            skipDepth--;
            if (skipDepth <= 0 || lastClose[skipName] === ti) {
              skipName = null;
              skipDepth = 0;
            }
          }
        }
        continue;
      }
      if (Object.prototype.hasOwnProperty.call(DROPPED_TAGS, name)) {
        if (!closing) {
          notes.push({ level: "info", message: "dropped <" + name + "> content", entry: name });
          if (name !== "embed" && !isSelfClosing(tok) && lastClose[name] !== undefined && lastClose[name] > ti) {
            skipName = name;
            skipDepth = 1;
          }
        }
        continue;
      }
      var attrs = (!closing && name) ? parseAttrs(tok) : {};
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
        if (name === "a" && codeDepth === 0) { if (!closing) linkStack.push(null); else linkStack.pop(); }
        continue;
      }

      switch (name) {
        case "h1": case "h2": case "h3": case "h4": case "h5": case "h6": {
          block();
          notACell();
          if (!closing) { openBlock(); out.push("#".repeat(Number(name.charAt(1))) + " "); }
          else out.push("\n\n");
          break;
        }
        case "p": case "div": case "section": case "article": case "header": case "footer": case "main":
          block();
          if (!closing) openBlock(); else closeBlock();
          break;
        case "br":
          if (codeDepth > 0) {
            text(" ");
          } else {
            emitCode();
            if (out.length > 0 && out[out.length - 1] === "  \n") block();
            pendingSpace = false;
            out.push("  \n");
          }
          break;
        case "hr": block(); standalone(); out.push("---\n\n"); break;
        case "strong": case "b": if (!closing) open("**"); else close("**"); break;
        case "em": case "i": if (!closing) open("_"); else close("_"); break;
        case "s": case "strike": case "del": if (!closing) open("~~"); else close("~~"); break;
        case "code":
          if (!closing) codeDepth++;
          else if (codeDepth > 0) codeDepth--;
          break;
        case "pre":
          block();
          if (!closing) { standalone(); preText = []; preDepth = 1; }
          break;
        case "blockquote":
          block();
          standalone();
          if (!closing) quotes.push({ at: out.length, depth: ++quoteDepth });
          else if (quoteDepth > 0) quotes.push({ at: out.length, depth: --quoteDepth });
          break;
        case "a":
          if (codeDepth === 0) {
            if (!closing) {
              // Un link con destinazione non usabile non apre nemmeno la `[`:
              // il testo resta testo semplice (senza quadre che una definizione
              // `[etichetta]: …` farebbe tornare link) e lo stack tiene un
              // segnaposto così `</a>` chiude il link giusto.
              var dest = browserHref(attrs.href || "");
              if (isHttpImg(dest)) {
                inline("[");
                linkStack.push(dest);
              } else if (dest) {
                if (safeDestination(dest)) {
                  inline("[");
                  linkStack.push(dest);
                } else {
                  linkStack.push(null);
                  notes.push({ level: "info", message: "kept non-http link as text", entry: "a" });
                }
              } else {
                linkStack.push(null);
              }
            } else {
              var link = linkStack.pop();
              if (link != null) {
                emitCode();
                out.push("](" + mdUrl(link) + ")");
              }
            }
          }
          break;
        case "img": {
          if (codeDepth > 0) {
            if (!closing && attrs.alt) text(attrText(attrs.alt));
          } else {
            var src = browserHref(attrs.src || "");
            var decodedSrc = attrText(src);
            var alt = attrText(attrs.alt || "").replace(/[ \t\n\f\r]+/g, " ").replace(/^ | $/g, "") || "image";
            if (isHttpImg(decodedSrc)) {
              pushAsset(decodedSrc, "img");
              inline("![" + escText(Array.from(alt).slice(0, 120).join("")) + "](" + mdUrl(src) + ")");
            } else if (src) {
              notes.push({ level: "info", message: "non-http image kept as alt text (data:/blob: never fetched)", entry: "img" });
              inline(escText(alt));
            }
          }
          break;
        }
        case "ul":
          block();
          if (!closing) { openBlock(); listStack.push({ type: "ul", n: 0 }); }
          else { listStack.pop(); out.push("\n"); }
          break;
        case "ol":
          block();
          if (!closing) {
            openBlock();
            var start = typeof attrs.start === "string" && /^[0-9]+$/.test(attrs.start) ? Number(attrs.start) : 1;
            if (!Number.isSafeInteger(start) || start > MAX_LIST_START) start = 1;
            listStack.push({ type: "ol", n: start });
          } else { listStack.pop(); out.push("\n"); }
          break;
        case "li":
          block();
          if (!closing) {
            var depth = Math.max(listStack.length - 1, 0);
            if (depth > MAX_LIST_INDENT && !flattened) {
              flattened = true;
              notes.push({ level: "warn", message: "list nesting deeper than " + MAX_LIST_INDENT + " levels kept at that level", entry: "li" });
            }
            var indent = "  ".repeat(Math.min(depth, MAX_LIST_INDENT));
            var top = listStack[listStack.length - 1];
            var marker = "- ";
            if (top && top.type === "ol") {
              marker = top.n + ". ";
              top.n = Math.min(top.n + 1, MAX_LIST_START);
            }
            item("\n" + indent + marker);
            // Le liste di cose da fare di Evernote dopo la 10.
            var checked = /--en-checked:\s*(true)?/.exec(attrs.style || "");
            if (checked) checkbox(checked[1] !== undefined);
          } else closeItem();
          break;
        case "mark": if (!closing) open("=="); else close("=="); break; // highlights survive as ==text==
        case "en-todo":
          if (!closing && codeDepth === 0) {
            emitCode();
            checkbox(attrs.checked === "true");
          }
          break;
        case "table":
          block();
          if (closing) closeTable();
          else { standalone(); tables.push({ start: out.length, rows: [], cell: -1, layout: false }); }
          break;
        case "tr":
          block();
          closeCell();
          if (!closing && tables.length) tables[tables.length - 1].rows.push([]);
          break;
        case "th": case "td":
          block();
          closeCell();
          if (!closing && tables.length) tables[tables.length - 1].cell = out.length;
          break;
        default:
          // unknown/presentational tags degrade to nothing; text flows through
          break;
      }
    }
    if (preDepth > 0) { preDepth = 0; closePre(); }
    block();
    while (tables.length) closeTable();
    // Pulisce solo i tratti fra i blocchi di codice, che entrano così come
    // sono, e mette i segni di citazione sulle righe del solo testo citato. La
    // riga vuota fra due tratti porta il livello più basso visto in mezzo, così
    // due citazioni vicine non diventano una sola.
    var parts = [];
    var depth = 0;
    var gap = 0;
    var join = function (part) {
      if (part === "") return;
      if (parts.length) parts.push("\n" + "> ".repeat(gap) + "\n");
      var prefix = "> ".repeat(depth);
      parts.push(prefix === "" ? part : prefix + part.split("\n").join("\n" + prefix));
      gap = depth;
    };
    var from = 0;
    var qi = 0;
    for (var bi = 0; bi <= codeBlocks.length; bi++) {
      var idx = bi < codeBlocks.length ? codeBlocks[bi] : out.length;
      for (; qi < quotes.length && quotes[qi].at <= idx; qi++) {
        join(cleanStretch(out.slice(from, quotes[qi].at).join("")));
        depth = Math.min(quotes[qi].depth, MAX_QUOTE_DEPTH);
        gap = Math.min(gap, depth);
        from = quotes[qi].at;
      }
      join(cleanStretch(out.slice(from, idx).join("")));
      if (idx < out.length) join(out[idx]);
      from = idx + 1;
    }
    return parts.join("");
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
    var title = Array.from(String(opts.title || "Untitled clip")).slice(0, 512).join("") || "Untitled clip";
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
