/* ——— v24: leggere il Markdown di Obsidian ———
   Il testo del file è la verità. Da lì si ricavano, una volta per revisione (OBX[id].md === N[id].md), le proprietà,
   i campi in riga di Dataview, i compiti di Tasks, i collegamenti e i tag; da lì si rifà la pagina coi blocchi
   dell'editor (le stesse classi, gli stessi colori). Nell'app è il lavoro di un modulo Rust in fub-features:
   un indice incrementale che rilegge solo il file cambiato (PROMPT-agente-v24-obsidian.md). */
const OBX = {};
const obLines = (s) => s.split(/\r?\n/);
const obIsTpl = (id) => { const n = N[id]; return !!(n && n.ob && n.path && n.path.join('/') === (OBS.cfg['templater-obsidian'].templates_folder || OBS.cfg.templates.folder)); };

/* ——— le proprietà: il pezzo di YAML che Obsidian scrive (chiave: valore, liste in riga o a trattini) ——— */
function obYv(v) {
  v = v.trim();
  if (v === '' || v === '~' || v === 'null') return null;
  if (/^\[\[[^\]]*\]\]$/.test(v)) return v;   /* un collegamento senza virgolette: Obsidian lo mostra come collegamento */
  if (v[0] === '[' && v.endsWith(']')) return v.slice(1, -1).split(',').map((x) => x.trim()).filter(Boolean).map(obYv);
  if (/^".*"$/.test(v)) return v.slice(1, -1).replace(/\\"/g, '"');
  if (/^'.*'$/.test(v)) return v.slice(1, -1).replace(/''/g, "'");
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  if (v === 'true' || v === 'false') return v === 'true';
  return v;
}
function obYaml(lines) {
  const data = {}; let key = null;
  for (const raw of lines) {
    if (!raw.trim() || /^\s*#/.test(raw)) continue;
    let m = /^([^\s:#-][^:]*?):(?:[ \t]+(.*?))?[ \t]*$/.exec(raw);
    if (m) { key = m[1].trim(); data[key] = m[2] === undefined ? null : obYv(m[2]); continue; }
    m = /^\s*-\s+(.*)$/.exec(raw);
    if (m && key) { if (!Array.isArray(data[key])) data[key] = []; data[key].push(obYv(m[1])); }
  }
  return data;
}
/* il frontmatter sta tra due righe «---», dalla prima riga del file */
function obFm(md) {
  const L = obLines(md);
  if (L[0] !== '---') return { data: {}, fm: null, from: 0, L };
  let j = 1; while (j < L.length && L[j].trimEnd() !== '---') j++;
  if (j >= L.length) return { data: {}, fm: null, from: 0, L };
  return { data: obYaml(L.slice(1, j)), fm: [0, j], from: j + 1, L };
}

/* ——— i collegamenti: per nome del file, come Obsidian («shortest»), poi col percorso ——— */
let OB_NAMES = null, OB_NCOUNT = -1;
const obName = (id) => (N[id].file ? N[id].file.replace(/\.md$/i, '') : N[id].t);
function obResolve(target) {
  const t = String(target).split('|')[0].split('#')[0].trim().replace(/\.md$/i, '');
  if (!t) return null;
  const keys = Object.keys(N);
  if (!OB_NAMES || keys.length !== OB_NCOUNT) {
    OB_NAMES = new Map(); OB_NCOUNT = keys.length;
    for (const id of keys) { const n = N[id]; if (n.gone || n.view) continue; const k = obName(id).toLowerCase(); if (!OB_NAMES.has(k) || n.ob) OB_NAMES.set(k, id); const full = [...(n.path || []), obName(id)].join('/').toLowerCase(); OB_NAMES.set(full, id); }
  }
  return OB_NAMES.get(t.toLowerCase()) || OB_NAMES.get(t.split('/').pop().toLowerCase()) || null;
}
const obAlias = (raw) => { const [tg, al] = raw.split('|'); if (al !== undefined) return al.trim(); const [f, h] = tg.split('#'); return h ? `${f.trim() || ''}${f.trim() ? ' › ' : ''}${h.replace(/^\^/, '')}` : f.trim(); };
function obLink(raw) {
  const id = obResolve(raw), label = esc(obAlias(raw));
  return id ? `<a class="lnk" data-go="${id}">${label}</a>` : `<span class="ob-miss" data-ob-new="${esc(raw.split('|')[0].split('#')[0].trim())}" data-tip="Non esiste ancora: clic per crearla">${label}</span>`;
}

/* ——— il testo in riga ——— */
const OB_TAG = /(^|[\s(])#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/gu;
function obInline(text, id, o = {}) {
  const keep = [], put = (h) => `\u0000${keep.push(h) - 1}\u0000`;
  let s = String(text)
    .replace(/%%.*?%%/g, '')                                                        /* i commenti di Obsidian non si vedono */
    .replace(/(`+)(.+?)\1/g, (m, q, c) => c.startsWith('$=') && !o.noDv ? put(scDvInline(c.slice(2).trim(), id)) : c.startsWith('= ') && !o.noDv ? put(obDvInline(c.slice(2), id)) : put(`<code class="ob-code">${esc(c)}</code>`))
    .replace(/!\[\[([^\]]+)\]\]/g, (m, t) => put(`<span class="ob-embed-in">${ic('link', 13)}${esc(obAlias(t))}</span>`))
    .replace(/\[\[([^\]]+)\]\]/g, (m, t) => put(obLink(t)))
    .replace(/\[([^\]\[]+?)::\s*([^\]]*)\]/g, (m, k, v) => put(`<span class="ob-field"><b>${esc(k.trim())}</b>${esc(v.trim())}</span>`))
    .replace(/\(([^()\[\]]+?)::\s*([^)]*)\)/g, (m, k, v) => put(esc(v.trim())))
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, (m, t, u) => put(`<a class="ob-ext" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t)}</a>`))
    .replace(OB_TAG, (m, pre, t) => pre + put(`<a class="ob-tag" data-search="#${esc(t)}">#${esc(t)}</a>`))
    .replace(/ \^[A-Za-z0-9-]+$/, '');                                                /* l'ancora di un blocco resta nel file */
  s = esc(s)
    .replace(/\*\*(.+?)\*\*|__(.+?)__/g, (m, a, b) => `<b>${a || b}</b>`)
    .replace(/(^|[^*\w])\*(?!\s)(.+?)\*(?!\w)/g, '$1<i>$2</i>').replace(/(^|[^_\w])_(?!\s)(.+?)_(?!\w)/g, '$1<i>$2</i>')
    .replace(/==(.+?)==/g, '<mark class="ob-mark">$1</mark>').replace(/~~(.+?)~~/g, '<s>$1</s>');
  for (let k = 0; k < 4 && s.includes('\u0000'); k++) s = s.replace(/\u0000(\d+)\u0000/g, (m, i) => keep[i]);   /* un campo può contenere un collegamento */
  return s;
}

/* ——— i richiami: i tipi di Obsidian coi loro sinonimi, nei colori dell'editor ——— */
const OB_CALLOUT = (() => {
  const T = { note: ['blue', '✏️'], abstract: ['blue', '📋'], info: ['blue', 'ℹ️'], todo: ['blue', '☑️'], tip: ['green', '💡'], success: ['green', '✅'], question: ['yellow', '❓'], warning: ['orange', '⚠️'], failure: ['red', '❌'], danger: ['red', '⚡'], bug: ['red', '🐞'], example: ['purple', '📑'], quote: ['gray', '❝'] };
  const A = { summary: 'abstract', tldr: 'abstract', hint: 'tip', important: 'tip', check: 'success', done: 'success', help: 'question', faq: 'question', caution: 'warning', attention: 'warning', fail: 'failure', missing: 'failure', error: 'danger', cite: 'quote' };
  return (t) => { const k = A[t.toLowerCase()] || t.toLowerCase(); return [k, ...(T[k] || T.note)]; };
})();
const obCap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
function obCallout(type, title, fold, inner, line) {
  const [k, c, e] = OB_CALLOUT(type), shut = fold === '-';
  const head = esc(title) || obCap(k === type.toLowerCase() ? k : type.toLowerCase());
  return `<div class="blk ob-co" data-t="callout" data-ob-line="${line}"><div class="callout" style="--acc:var(--c-${c});--acc-ink:var(--c-${c})"><span class="callout-i" aria-hidden="true">${e}</span><div style="flex:1;min-width:0"><div class="callout-t">${fold ? `<button type="button" class="ob-fold" data-ob-fold aria-expanded="${!shut}">${head}${use('chev-d')}</button>` : head}</div><div class="bc ob-co-b"${shut ? ' hidden' : ''}>${inner}</div></div></div></div>`;
}

/* ——— i blocchi: si legge riga per riga, ogni blocco ricorda la sua riga nel file (data-ob-line) ——— */
function obRender(L, base, id, ctx) {
  const out = []; let i = 0;
  const para = []; let paraAt = 0;
  const flush = () => { if (!para.length) return; out.push(`<div class="blk" data-t="p" data-ob-line="${paraAt}"><div class="bc">${para.map((x) => { const f = /^([^:\[\]()`#>|]+?)::\s*(.*)$/.exec(x); return f ? `<span class="ob-field ob-field-l"><b>${esc(f[1].trim())}</b>${obInline(f[2], id)}</span>` : obInline(x, id); }).join('<br>')}</div></div>`); para.length = 0; };
  while (i < L.length) {
    const ln = L[i], at = base + i;
    /* i commenti su più righe */
    if (ln.trim().startsWith('%%')) { flush(); let j = i; if (!ln.trim().slice(2).includes('%%')) { j++; while (j < L.length && !L[j].includes('%%')) j++; } i = j + 1; continue; }
    /* i recinti di codice: tasks, dataview, dataviewjs, ad-*, gli altri */
    let m = /^(\s*)(`{3,}|~{3,})\s*([\w-]*)\s*$/.exec(ln);
    if (m) {
      flush(); const fence = m[2]; let j = i + 1; while (j < L.length && !L[j].trim().startsWith(fence)) j++;
      const body = L.slice(i + 1, j), lang = m[3].toLowerCase();
      out.push(obFence(lang, body, at, id, ctx)); i = j + 1; continue;
    }
    if (!ln.trim()) { flush(); i++; continue; }
    /* i titoli: il primo H1 uguale al titolo sta già in testa alla pagina */
    m = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(ln);
    if (m) {
      flush(); const lvl = m[1].length, t = m[2];
      if (!(lvl === 1 && !ctx.h1 && t.trim() === N[id].t)) out.push(`<div class="blk" data-t="${lvl <= 2 ? 'h2' : 'h3'}" data-ob-line="${at}" data-ob-h="${esc(t)}"><div class="bc">${obInline(t, id)}</div></div>`);
      ctx.h1 = true; ctx.head = t; i++; continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(ln)) { flush(); out.push(`<div class="blk ob-hr" data-t="hr" data-ob-line="${at}"><hr></div>`); i++; continue; }
    /* citazioni e richiami */
    if (/^\s*>/.test(ln)) {
      flush(); let j = i; while (j < L.length && /^\s*>/.test(L[j])) j++;
      const q = L.slice(i, j).map((x) => x.replace(/^\s*> ?/, '')), c = /^\[!([\w-]+)\]([+-]?)\s*(.*)$/.exec(q[0]);
      if (c) out.push(obCallout(c[1], c[3], c[2], obRender(q.slice(1), at + 1, id, { ...ctx, h1: true, inner: true }), at));
      else out.push(`<div class="blk" data-t="quote" data-ob-line="${at}"><div class="bc">${q.map((x) => obInline(x, id)).join('<br>')}</div></div>`);
      i = j; continue;
    }
    /* compiti (Tasks li legge e li riscrive) ed elenchi */
    m = /^([\s\t]*)([-*+]|\d+[.)]) +\[(.)\] *(.*)$/u.exec(ln);
    if (m) { flush(); out.push(tkBlock(id, at, ln, ctx)); i++; continue; }
    m = /^([\s\t]*)([-*+]|\d+[.)])\s+(.*)$/.exec(ln);
    if (m) { flush(); const lvl = Math.floor(m[1].replace(/\t/g, '    ').length / 2); out.push(`<div class="blk ob-li${/\d/.test(m[2]) ? ' ob-ol' : ''}" data-t="li" data-ob-line="${at}"${lvl ? ` style="margin-left:${lvl * 22}px"` : ''}${/\d/.test(m[2]) ? ` data-n="${esc(m[2])}"` : ''}><div class="bc">${obInline(m[3], id)}</div></div>`); i++; continue; }
    /* le tabelle */
    if (/^\s*\|.*\|\s*$/.test(ln) && i + 1 < L.length && /^\s*\|?\s*:?-{3,}/.test(L[i + 1])) {
      flush(); let j = i + 2; while (j < L.length && /^\s*\|/.test(L[j])) j++;
      const cells = (x) => x.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = cells(ln), rows = L.slice(i + 2, j).map(cells);
      out.push(obTable(head.map((h) => obInline(h, id)), rows.map((r) => head.map((_, k) => obInline(r[k] || '', id))), at));
      i = j; continue;
    }
    /* un incorporamento da solo sulla riga: un disegno, un'altra nota */
    m = /^!\[\[([^\]]+)\]\]\s*$/.exec(ln.trim());
    if (m) { flush(); out.push(obEmbed(m[1], at, id, ctx)); i++; continue; }
    if (!para.length) paraAt = at;
    para.push(ln); i++;
  }
  flush();
  return out.join('');
}
/* una tabella coi colori delle tabelle di Fub; le colonne si dividono lo spazio */
function obTable(head, rows, line, cls = '') {
  return `<div class="blk ob-tbl ${cls}" data-t="table"${line != null ? ` data-ob-line="${line}"` : ''}><div class="ob-grid" style="--cols:${head.length}" role="table"><div class="ob-gh" role="row">${head.map((h) => `<span role="columnheader">${h}</span>`).join('')}</div>${rows.map((r) => `<div class="ob-gr" role="row">${r.map((c) => `<span role="cell">${c}</span>`).join('')}</div>`).join('')}</div></div>`;
}
/* i recinti: ciascun plugin ha il suo; gli altri restano codice */
function obFence(lang, body, at, id, ctx) {
  if (lang === 'tasks') return tkQueryBlock(id, at, body);
  if (lang === 'dataview') return dvBlock(id, at, body);
  if (lang === 'dataviewjs') return dvJsBlock(id, at, body);
  if (lang.startsWith('ad-')) {   /* Admonition: le prime righe «chiave: valore» sono le sue opzioni */
    const opt = {}; let k = 0; while (k < body.length && /^(title|collapse|icon|color):\s*/.test(body[k])) { const [, a, b] = /^(\w+):\s*(.*)$/.exec(body[k]); opt[a] = b; k++; }
    const fold = opt.collapse === 'closed' || opt.collapse === 'close' ? '-' : opt.collapse === 'open' ? '+' : '';
    return obCallout(lang.slice(3), opt.title ?? '', fold, obRender(body.slice(k), at + 1 + k, id, { ...ctx, h1: true, inner: true }), at);
  }
  return `<div class="blk ob-cb" data-t="code" data-ob-line="${at}"><div class="codeb"><div class="codeb-h"><span>${esc(lang || 'testo')}</span><span class="sp"></span></div><pre>${esc(body.join('\n'))}</pre></div></div>`;
}
/* un incorporamento: un disegno di Excalidraw si vede disegnato, una nota mostra il suo inizio */
function obEmbed(raw, at, id, ctx) {
  const [tg, size] = raw.split('|'), to = obResolve(tg);
  if (to && N[to].ob && obIndex(to).data['excalidraw-plugin']) return `<div class="blk ob-emb ob-emb-ex" data-t="embed" data-ob-line="${at}"><div class="ob-emb-c" data-exv-emb="${to}|${at}" style="max-width:${/^\d+$/.test(size || '') ? size + 'px' : '100%'}">${exSvg(to)}</div><a class="lnk ob-emb-cap" data-go="${to}">${ic('pencil', 13)}${esc(obName(to))}</a><button type="button" class="of-btn exv-here" data-exv-card="${to}|${at}">${ic('pencil', 13)}Disegna qui</button></div>`;
  if (to && N[to].ob && !ctx.inner) { const x = obIndex(to); return `<div class="blk ob-emb" data-t="embed" data-ob-line="${at}"><a class="lnk ob-emb-cap" data-go="${to}">${ic('link', 13)}${esc(N[to].t)}</a><div class="ob-emb-b">${obRender(x.L.slice(x.from, x.from + 12), x.from, to, { h1: false, inner: true, embed: true })}</div></div>`; }
  return `<div class="blk" data-t="p" data-ob-line="${at}"><div class="bc">${obInline(`![[${raw}]]`, id)}</div></div>`;
}

/* ——— l'indice di una nota, rifatto solo se il testo è cambiato ——— */
function obIndex(id) {
  const n = N[id], x0 = OBX[id];
  if (!n) { delete OBX[id]; for (let k = LINKS.length - 1; k >= 0; k--) if (LINKS[k][0] === id || LINKS[k][1] === id) LINKS.splice(k, 1); return null; }   /* un file tolto esce dall'indice */
  if (x0 && x0.md === n.md) return x0;
  if (n.base || n.js || n.canvas) {   /* un .base, un .js o una Lavagna non sono Markdown: niente titoletti, tag né compiti */
    for (let k = LINKS.length - 1; k >= 0; k--) if (LINKS[k][0] === id) LINKS.splice(k, 1);
    n.tags = []; n.w = 0;
    /* la Lavagna sa a quali file punta (le sue schede): stanno nell'indice ma non nel grafo, che disegna le note */
    return (OBX[id] = { md: n.md, data: {}, fm: null, from: 0, L: obLines(n.md || ''), fields: {}, links: n.canvas ? cvLinksOf(n.md) : [], tags: [], tasks: [], heads: [], rev: (x0 ? x0.rev : 0) + 1 });
  }
  const f = obFm(n.md || ''), L = f.L, fields = {}, links = new Set(), tags = new Set(), tasks = [], heads = [];
  let head = '', inCode = false;
  for (let i = f.from; i < L.length; i++) {
    const ln = L[i];
    if (/^\s*(`{3,}|~{3,})/.test(ln)) { inCode = !inCode; continue; }
    if (inCode) continue;
    const h = /^(#{1,6})\s+(.*?)\s*$/.exec(ln); if (h) { head = h[2]; if (!(h[1].length === 1 && !heads.length && h[2] === n.t)) heads.push({ t: h[2], d: h[1].length > 2 ? 1 : 0, line: i }); continue; }
    const t = tkParse(ln); if (t) { t.id = id; t.line = i; t.head = head; tasks.push(t); }
    const fl = /^([^:\[\]()`#>|]+?)::\s*(.*)$/.exec(ln.replace(/^\s*[-*+]\s+(\[.\]\s*)?/, '')); if (fl) obField(fields, fl[1], fl[2]);
    for (const m of ln.matchAll(/[\[(]([^\[\]()]+?)::\s*([^\])]*)[\])]/g)) obField(fields, m[1], m[2]);
    for (const m of ln.matchAll(/\[\[([^\]]+)\]\]/g)) { const to = obResolve(m[1]); if (to && to !== id) links.add(to); }
    for (const m of ln.replace(/%%.*?%%|`[^`]*`/g, '').matchAll(OB_TAG)) tags.add(m[2]);
  }
  for (const v of Object.values(f.data)) for (const s of [].concat(v)) if (typeof s === 'string') for (const m of s.matchAll(/\[\[([^\]]+)\]\]/g)) { const to = obResolve(m[1]); if (to && to !== id) links.add(to); }
  for (const t of [].concat(f.data.tags || f.data.tag || [])) if (t) tags.add(String(t).replace(/^#/, ''));
  const x = OBX[id] = { md: n.md, data: f.data, fm: f.fm, from: f.from, L, fields, links: [...links], tags: [...tags], tasks, heads, rev: (x0 ? x0.rev : 0) + 1 };
  /* quello che il resto del simulatore legge di una nota: tag, parole, collegamenti */
  n.tags = x.tags.filter((t) => !/^excalidraw$/.test(t));
  n.w = (n.md || '').replace(/^---[\s\S]*?\n---/, '').split(/\s+/).filter((w) => /\p{L}/u.test(w)).length;
  for (let k = LINKS.length - 1; k >= 0; k--) if (LINKS[k][0] === id) LINKS.splice(k, 1);
  for (const to of x.links) LINKS.push([id, to]);
  return x;
}
function obField(fields, k, v) {
  const key = k.trim(), val = v.trim();
  for (const kk of new Set([key, dvKey(key)])) { if (kk in fields) fields[kk] = [].concat(fields[kk], val); else fields[kk] = val; }
}

/* ——— la pagina ——— */
function obsPage(id) {
  const n = N[id];
  if (n.view === 'obarrivo') return obArrivoPage();
  if (n.base) return bfPage(id);
  if (n.js) return scJsPage(id);
  if (obIsTpl(id)) return tpPage(id);
  const x = obIndex(id);
  if (x.data['kanban-plugin']) return kbPage(id);
  return obPageShell(id, obProps(x.data), obRender(x.L.slice(x.from), x.from, id, { h1: false }));
}
const OB_STATI = { letto: 'green', 'in lettura': 'orange', 'da leggere': 'gray', fatto: 'green', 'in corso': 'orange', bozza: 'gray' };
function obPropVal(k, v) {
  if (v === null || v === '' || (Array.isArray(v) && !v.length)) return '<span class="ob-nil">vuoto</span>';
  if (Array.isArray(v)) return v.map((x) => obPropVal(k, x)).join('<span class="ob-sep">, </span>');
  if (typeof v === 'number') return `<span class="ob-num">${String(v).replace('.', ',')}</span>`;
  if (typeof v === 'boolean') return v ? 'sì' : 'no';
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) { const d = dateOf(v); return `${d.getDate()} ${MESI[d.getMonth()]} ${d.getFullYear()}`; }
  if (/^\[\[.*\]\]$/.test(v)) return obLink(v.slice(2, -2));
  if (/^(stato|status)$/i.test(k) && !v.includes('<%')) return `<span class="opt st k-${OB_STATI[v.toLowerCase()] || 'blue'}">${esc(v)}</span>`;
  return obInline(v, null, { noDv: true });
}
function obPropIco(k, v) {
  const s = Array.isArray(v) ? v[0] : v;
  if (/^(stato|status)$/i.test(k)) return 'status';
  if (typeof s === 'number') return 'hash';
  if (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s)) return 'cal';
  if (typeof s === 'string' && /^\[\[/.test(s)) return 'link';
  if (/data|date|iniziato|finito/i.test(k)) return 'cal';
  return Array.isArray(v) ? 'list' : 'text';
}
function obProps(data) {
  const ks = Object.keys(data).filter((k) => !/^(tags?|aliases|cssclass(es)?|kanban-plugin|excalidraw-plugin)$/i.test(k));
  return ks.length ? `<div class="props ob-props">${ks.map((k) => `<div class="pk">${use(obPropIco(k, data[k]))}<span>${esc(k)}</span></div><div class="pv">${obPropVal(k, data[k])}</div>`).join('')}</div>` : '';
}
function obPageShell(id, props, blocks, o = {}) {
  const n = N[id], x = OBX[id], inn = linksIn(id).length;
  const facts = `<div class="facts"><button type="button" class="ob-fact" data-ob-arrivo data-tip="Che cosa Fub ha letto di Obsidian">${ic('owl', 14)}${o.what || 'Scritta con Obsidian'}</button>${inn ? `<button type="button" data-open-sec="legami">${use('link')}${inn} in entrata</button>` : ''}${(x ? x.tags : []).filter((t) => t !== 'excalidraw').map((t) => `<button type="button" class="tag" data-search="#${esc(t)}">#${esc(t)}</button>`).join('')}</div>`;
  return `<article class="page ob-page${o.cls ? ' ' + o.cls : ''}" data-ob="${id}"><div class="phead" style="padding-top:52px"><button type="button" class="picon" style="margin-top:0" tabindex="-1" aria-hidden="true">${n.e}</button><div class="ptools"></div><div class="ptitle">${esc(n.t)}</div>${props}${facts}</div>${o.lead || ''}<div class="blocks">${blocks}</div></article>`;
}

/* ——— il sorgente, coi colori del sorgente dell'editor (i tag di Templater col colore del codice) ——— */
function obsSrc(id) {
  if (N[id].base) return bfSrc(N[id].md || '');
  if (N[id].js) return scJsHi(N[id].md || '', ['sk', 'y', 'cm']);   /* coi colori del sorgente dell'editor */
  const md = N[id].md || '', L = obLines(md), f = obFm(md); let code = false;
  return L.map((ln, i) => {
    let h = esc(ln);
    if (f.fm && i <= f.fm[1]) return `<span class="y">${h}</span>`;
    if (/^\s*(`{3,}|~{3,})/.test(ln)) { code = !code; return `<span class="y">${h}</span>`; }
    if (code) return h;
    h = h.replace(/&lt;%[\s\S]*?%&gt;/g, (m) => `<span class="sk">${m}</span>`).replace(/%%.*?%%|%%.*$/g, (m) => `<span class="cm">${m}</span>`).replace(/!?\[\[[^\]]*\]\]/g, (m) => `<span class="l">${m}</span>`);
    if (/^#{1,6}\s/.test(ln)) h = `<span class="h">${h}</span>`;
    return h;
  }).join('\n');
}

/* ——— dopo una modifica: l'indice, l'agenda e le pagine aperte ——— */
function obChanged(id, o = {}) {
  obIndex(id); OBS.wrote.add(id); obSyncTodo(); obRefresh(o.except);
  /* ogni scrittura di Fub è una versione nella Cronologia (se la cronologia della nota è già nata; se no nasce dopo, dal file d'arrivo) */
  const H = HIST[id]; if (!o.noHist && H && H.v) { const last = H.v.get(H.head); if (!last || last.snap.md !== N[id].md) { H.head = addVersion(H, H.head, obSnap(id), 0, o.note || ''); renderStack(); } }
}
function obRefresh(except) {
  for (const p of PANES) {
    if (p.kind === 'ex') { if (p !== except) exvRefresh(p); continue; }
    if (p.kind === 'canvas') { if (p !== except) cvRefresh(p); continue; }
    if (p === except || p.kind !== 'static' || !N[p.active] || !(N[p.active].ob || N[p.active].view === 'obarrivo')) continue;
    if (p.winB.dataset.mode === 'sorgente') { if (document.activeElement !== p.src) p.src.innerHTML = obsSrc(p.active); continue; }
    const top = p.scroll.scrollTop, old = $('.page', p.scroll), key = old && obFocusKey(old); if (old) old.remove();
    p.scroll.insertAdjacentHTML('afterbegin', obsPage(p.active)); p.scroll.scrollTop = top; p.fade(); exCardRemount(p);
    if (key) { const el = $(`.page [${key[0]}="${CSS.escape(key[1])}"]`, p.scroll); if (el) el.focus({ preventScroll: true }); }
  }
}
/* il fuoco sopravvive al ridisegno: si ricorda l'attributo che identifica il controllo, non il nodo */
const OB_FOCUS_ATTRS = ['data-ob-tk', 'data-ob-tkedit', 'data-ob-bq', 'data-ob-bv', 'data-ob-bfind', 'data-ob-bmore', 'data-ob-sortcol', 'data-ob-cal', 'data-ob-cell', 'data-kb-card', 'data-kb-add', 'data-kb-lmenu', 'data-kb-lane-name', 'data-kb-newlane', 'data-kb-archive', 'data-ob-fold', 'data-exv-card', 'data-go'];
function obFocusKey(old) {
  const a = document.activeElement; if (!a || !old.contains(a)) return null;
  for (const k of OB_FOCUS_ATTRS) { const el = a.closest(`[${k}]`); if (el && old.contains(el)) return [k, el.getAttribute(k)]; }
  return null;
}
/* scrivere una riga, o alcune, nel file di una nota */
function obSetLines(id, from, count, lines) {
  const L = obLines(N[id].md); L.splice(from, count, ...lines); N[id].md = L.join('\n');
}
/* il sorgente di un file di Obsidian si scrive: il testo è il file. Indice e agenda dopo una pausa; i colori quando si esce */
let OB_SRC_T = 0;
const obSrcText = (el) => { const s = el.innerText; return s.endsWith('\n') && !el.textContent.endsWith('\n') ? s.slice(0, -1) : s; };
document.addEventListener('input', (e) => {
  const el = e.target; if (!(el instanceof HTMLElement) || !el.matches('pre.src[data-ob]')) return;
  const id = el.dataset.ob; if (!N[id] || !N[id].ob) return;
  N[id].md = obSrcText(el); OBS.wrote.add(id);
  clearTimeout(OB_SRC_T); OB_SRC_T = setTimeout(() => { obIndex(id); obSyncTodo(); obRefresh(PANES.find((p) => p.src === el)); }, 400);
});
document.addEventListener('focusout', (e) => {
  const el = e.target; if (!(el instanceof HTMLElement) || !el.matches('pre.src[data-ob]')) return;
  const id = el.dataset.ob; if (!N[id] || !N[id].ob) return;
  clearTimeout(OB_SRC_T); N[id].md = obSrcText(el); obChanged(id); el.innerHTML = obsSrc(id);
});

/* ——— la Cronologia di una nota di Obsidian ———
   Obsidian non tiene versioni: la storia comincia dal file com'era all'arrivo (o com'è nato da un modello). Ogni
   scrittura di Fub (una spunta, una carta spostata, una forma, il sorgente) è una versione; tornare a una versione
   riscrive il file, che resta leggibile da Obsidian. I blocchi hanno per chiave il testo della riga, così una riga
   spostata o aggiunta non fa sembrare cambiato tutto quello che viene dopo. */
function obSnap(id, md = N[id].md) {
  const f = obFm(md || ''), seen = new Map(), blocks = [];
  for (let i = f.from; i < f.L.length; i++) {
    const ln = f.L[i]; if (!ln.trim()) continue;
    const n = (seen.get(ln) || 0) + 1; seen.set(ln, n);
    const h = /^(#{1,6})\s+(.*?)\s*$/.exec(ln), t = /^\s*[-*+] \[(.)\] (.*)$/.exec(ln), k = `${ln}#${n}`;
    blocks.push(h ? { k, t: h[1].length <= 2 ? 'h2' : 'h3', d: false, x: h[2], h: esc(h[2]) } : t ? { k, t: 'task', d: t[1] !== ' ', x: t[2], h: esc(t[2]) } : { k, t: 'p', d: false, x: ln, h: esc(ln) });
  }
  return { title: N[id].t, blocks, md };
}
function seedOb(id) {
  const n = N[id], H = HIST[id] = { v: new Map(), seq: 0, head: null, alias: null, open: false };
  const tpl = typeof n.fromTpl === 'string' && N[n.fromTpl] ? N[n.fromTpl].t : '';
  const first = OBS.orig[id] ?? n.md;
  H.head = addVersion(H, null, obSnap(id, first), n.fromTpl ? 1 : 25, n.fromTpl ? `Dal modello «${tpl || 'del vault'}»` : 'All\u2019arrivo da Obsidian');
  if (first !== n.md) H.head = addVersion(H, H.head, obSnap(id), 0);
  return H;
}
