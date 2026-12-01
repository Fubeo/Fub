/* ——— v24: «Trasforma in Base» e i file .base ———
   Una TABLE di Dataview semplice diventa un file `.base` nel formato vero di Fub (crates/fub-format-base: `version`,
   `filters` con and/or/not e `condition {property|file|tag, op, value}`, `properties` con `display_name`, `views` con
   `order`, `sort`, `limit`). Il blocco di Dataview resta nella nota com'era: la Base è un file nuovo, accanto.
   Prima di proporlo Fub esegue la Base con le regole del motore delle Basi (crates/fub-features/src/base.rs: i tag
   solo dalla proprietà `tags`, `has_tag` esatto, `file.name` con l'estensione, le note senza valore in fondo in tutti e
   due i versi, i campi in riga non letti) e la confronta con Dataview: se non trova le stesse note, nello stesso ordine
   e con gli stessi valori, la voce resta spenta e dice perché. */

/* ——— dalla interrogazione al file ——— */
const BF_OP = { '=': 'is', '!=': 'is_not', '>': 'greater_than', '>=': 'greater_than_or_equal', '<': 'less_than', '<=': 'less_than_or_equal' };
const BF_FLIP = { '=': '=', '!=': '!=', '>': '<', '>=': '<=', '<': '>', '<=': '>=' };
class BfNo extends Error {}
const bfNo = (why) => new BfNo(why);
/* il FROM come albero (dvSource lo valuta e basta) */
function bfSource(T, k) {
  const op = (v) => T[k.i] && T[k.i].t === 'op' && T[k.i].v === v;
  const atom = () => {
    const t = T[k.i++];
    if (t.t === 'op' && (t.v === '-' || t.v === '!')) return { not: atom() };
    if (t.t === 'op' && t.v === '(') { const s = or(); if (op(')')) k.i++; return s; }
    if (t.t === 'tag') return { cond: { tag: t.v.slice(1), op: 'has_tag' } };
    if (t.t === 'lit' && typeof t.v === 'string') return { cond: { file: 'path', op: 'in_folder', value: t.v.replace(/\/+$/, '') } };
    throw bfNo('un FROM con un collegamento: le Basi non filtrano per collegamenti');
  };
  const and = () => { const l = [atom()]; while (T[k.i] && T[k.i].k === 'AND') { k.i++; l.push(atom()); } return bfJoin('and', l); };
  const or = () => { const l = [and()]; while (T[k.i] && T[k.i].k === 'OR') { k.i++; l.push(and()); } return bfJoin('or', l); };
  return or();
}
const bfJoin = (w, l) => (l.length === 1 ? l[0] : { [w]: l.flatMap((x) => (x[w] ? x[w] : [x])) });
/* il nome vero della proprietà nel frontmatter (Dataview scrive anche «data-inizio» per «Data inizio») */
function bfKey(name) {
  for (const id of dvPages()) {
    const x = obIndex(id);
    if (name in x.fields) throw bfNo(`«${name}» è un campo in riga: le Basi leggono solo le proprietà`);
    const k = Object.keys(x.data).find((kk) => kk === name || dvKey(kk) === name);
    if (k) return k;
  }
  return name;
}
/* di chi si parla: una proprietà del frontmatter, oppure il percorso, la cartella o l'estensione del file (in Dataview e
   nelle Basi valgono uguale); il nome no, nei filtri: Dataview lo legge senza «.md», le Basi con l'estensione */
function bfSubj(e, where) {
  if (e[0] === 'id' && e[1] !== 'this' && e[1] !== 'file') return { property: bfKey(e[1]) };
  if (e[0] === 'mem' && e[1][0] === 'id' && e[1][1] === 'file') {
    if (e[2] === 'name' || e[2] === 'link') { if (!where) return { file: 'name' }; throw bfNo(`file.${e[2]} in un filtro: Dataview legge il nome senza «.md», le Basi con l'estensione`); }
    if (['path', 'folder', 'ext'].includes(e[2])) return { file: e[2] };
    throw bfNo(`file.${e[2]}: del file le Basi leggono solo il nome, il percorso, la cartella e l'estensione`);
  }
  throw bfNo(where ? 'un confronto con un calcolo: le Basi confrontano una proprietà con un valore' : 'una colonna calcolata: le Basi mostrano le proprietà');
}
const bfOrderKey = (s) => (s.file ? 'file.' + s.file : 'prop.' + s.property);
function bfLit(v) {
  if (v == null || typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') return v;
  if (v.$d) return v.$d;
  throw bfNo(v.$l !== undefined ? 'un confronto con un collegamento' : 'un valore che le Basi non scrivono');
}
/* WHERE: proprietà OP valore, contains, !, vuoto e non vuoto, and/or */
function bfWhere(e) {
  if (e[0] === 'bin' && (e[1] === 'and' || e[1] === '&')) return bfJoin('and', [bfWhere(e[2]), bfWhere(e[3])]);
  if (e[0] === 'bin' && (e[1] === 'or' || e[1] === '|')) return bfJoin('or', [bfWhere(e[2]), bfWhere(e[3])]);
  if (e[0] === 'un' && e[1] === '!') {
    const a = e[2];
    if (a[0] === 'id') return { cond: { ...bfSubj(a, true), op: 'is_empty' } };
    if (a[0] === 'call' && a[1] === 'contains') { const c = bfWhere(a); c.cond.op = 'not_contains'; return c; }
    if (a[0] === 'bin' && (a[1] === '=' || a[1] === '!=')) { const c = bfWhere(['bin', a[1] === '=' ? '!=' : '=', a[2], a[3]]); return c; }
    return { not: bfWhere(a) };
  }
  if (e[0] === 'id') return { cond: { ...bfSubj(e, true), op: 'is_not_empty' } };
  if (e[0] === 'call' && e[1] === 'contains' && e[2].length === 2 && e[2][1][0] === 'lit') return { cond: { ...bfSubj(e[2][0], true), op: 'contains', value: bfLit(e[2][1][1]) } };
  if (e[0] === 'bin' && BF_OP[e[1]]) {
    let [o, a, b] = [e[1], e[2], e[3]];
    if (a[0] === 'lit' && b[0] !== 'lit') { [a, b] = [b, a]; o = BF_FLIP[o]; }
    if (b[0] !== 'lit') throw bfNo('un confronto fra due proprietà: le Basi confrontano una proprietà con un valore');
    const s = bfSubj(a, true), v = bfLit(b[1]);
    if (v === null) { if (o === '=') return { cond: { ...s, op: 'is_empty' } }; if (o === '!=') return { cond: { ...s, op: 'is_not_empty' } }; throw bfNo('un confronto con null'); }
    return { cond: { ...s, op: BF_OP[o], value: v } };
  }
  throw bfNo(e[0] === 'call' ? `la funzione ${e[1]}(): le Basi non ce l'hanno` : 'una condizione che le Basi non sanno scrivere');
}
/* il testo YAML: chiavi semplici nude, il resto fra virgolette (le date sempre, come nelle prove del formato) */
const bfQ = (v) => (typeof v === 'number' || typeof v === 'boolean' ? String(v) : /^[\p{L}_][\p{L}\p{N}_ .'’-]*$/u.test(v) && !/\s$/.test(v) && !/^(true|false|null|yes|no|on|off)$/i.test(v) ? v : JSON.stringify(v));
const bfNode = (f) => {
  if (f.cond) return ['condition:', ...Object.entries(f.cond).filter(([, v]) => v !== undefined).map(([k, v]) => `  ${k}: ${bfQ(v)}`)];
  if (f.not) return ['not:', ...bfNode(f.not).map((l) => '  ' + l)];
  const w = f.and ? 'and' : 'or';
  return [`${w}:`, ...f[w].flatMap((c) => bfNode(c).map((l, i) => (i ? '    ' : '  - ') + l))];
};
/* il titoletto sotto cui sta il blocco: dà il nome alla vista e al file */
const bfHeadOf = (nid, at) => { const h = obIndex(nid).heads.filter((x) => x.line < at).pop(); return h ? h.t.replace(/[*_`]/g, '').trim() : ''; };
function bfFromDv(src, nid, head) {
  try {
    const clean = src.replace(/\/\/[^\n]*/g, '');
    if (/date\(\s*(today|now|tomorrow|yesterday|sow|eow|som|eom|soy|eoy)\s*\)/i.test(clean)) throw bfNo("una data che si muove («today» e simili): le Basi non ce l'hanno");
    if (/\bdur\s*\(/i.test(clean)) throw bfNo("una durata: le Basi non ce l'hanno");
    if (/\bthis\s*\./.test(clean)) throw bfNo('«this»: una Base non sa da quale nota la guardi');
    const q0 = dvParse(clean);
    if (q0.kind !== 'TABLE') throw bfNo(`le Basi fanno tabelle: questo è un ${q0.kind}`);
    if (q0.steps.some((s) => s[0] === 'group')) throw bfNo('GROUP BY: i gruppi di Dataview non diventano ancora una Base');
    if (q0.steps.some((s) => s[0] === 'flatten')) throw bfNo('FLATTEN: le Basi non aprono le liste in righe');
    /* di nuovo, ma col FROM come albero */
    const T = dvLex(clean), k = { i: 0 }, cols = [], wheres = [], sorts = [];
    let from = null, limit = null;
    k.i = 1; if (T[k.i] && T[k.i].k === 'WITHOUT' && T[k.i + 1] && T[k.i + 1].k === 'ID') k.i += 2;
    while (T[k.i] && !(T[k.i].t === 'id' && DV_KW.includes(T[k.i].k))) {
      const e = dvExpr(T, k); let as = null;
      if (T[k.i] && T[k.i].k === 'AS') { k.i++; const t = T[k.i++]; as = t.t === 'lit' ? String(t.v) : t.v; }
      const s = bfSubj(e, false); cols.push({ e, key: bfOrderKey(s), pkey: s.property ?? 'file.' + s.file, as });
      if (T[k.i] && T[k.i].t === 'op' && T[k.i].v === ',') k.i++;
    }
    while (k.i < T.length) {
      const t = T[k.i++];
      if (limit != null) throw bfNo('LIMIT prima di un altro passo: le Basi tagliano solo alla fine');
      if (t.k === 'FROM') from = bfSource(T, k);
      else if (t.k === 'WHERE') wheres.push(bfWhere(dvExpr(T, k)));
      else if (t.k === 'LIMIT') limit = T[k.i++].v;
      else if (t.k === 'SORT') {
        const keys = [];
        do { if (T[k.i] && T[k.i].v === ',') k.i++; const e = dvExpr(T, k); let desc = false; if (T[k.i] && /^(ASC|ASCENDING|DESC|DESCENDING)$/.test(T[k.i].k || '')) desc = T[k.i++].k.startsWith('DESC'); keys.push({ key: bfOrderKey(bfSubj(e, false)), desc }); } while (T[k.i] && T[k.i].v === ',');
        sorts.unshift(keys);   /* un SORT dopo l'altro: l'ultimo comanda, i primi restano a parità */
      }
    }
    const order = [...(q0.noId ? [] : ['file.name']), ...cols.map((c) => c.key)].filter((x, i, a) => a.indexOf(x) === i);
    if (!order.length) throw bfNo('una tabella senza colonne');
    const parts = [...(from ? [from] : []), ...wheres], filter = parts.length ? bfJoin('and', parts) : null;
    const sort = sorts.flat().filter((s, i, a) => a.findIndex((x) => x.key === s.key) === i);
    const props = cols.filter((c) => c.as && c.key !== 'file.name' && c.as !== c.pkey);
    const name = head || 'Tabella', title = (head ? `${N[nid].t} - ${head}` : N[nid].t).replace(/[*"\\/<>:|?#^[\]]/g, ' ').replace(/\s+/g, ' ').trim();
    const y = [`# Da «${N[nid].t}», la tabella di Dataview${head ? ` sotto «${head}»` : ''}: il blocco resta nella nota.`, 'version: 1'];
    if (filter) y.push('filters:', ...bfNode(filter).map((l) => '  ' + l));
    if (props.length) y.push('properties:', ...props.flatMap((c) => [`  - key: ${bfQ(c.pkey)}`, `    display_name: ${bfQ(c.as)}`]));
    y.push('views:', `  - name: ${bfQ(name)}`, '    type: table', `    order: [${order.map(bfQ).join(', ')}]`);
    if (sort.length) y.push('    sort:', ...sort.flatMap((s) => [`      - key: ${bfQ(s.key)}`, `        descending: ${s.desc}`]));
    if (limit != null) y.push(`    limit: ${limit}`);
    const yaml = y.join('\n') + '\n';
    return { ok: true, yaml, def: bfYaml(yaml), title, cols };
  } catch (e) {
    if (e instanceof BfNo) return { ok: false, why: e.message };
    return { ok: false, why: `Dataview: ${e.message}` };
  }
}

/* ——— leggere il file: un YAML piccolo (mappe, liste con «- », liste [a, b], valori, commenti) ——— */
function bfStrip(s) {
  let q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === q && s[i - 1] !== '\\') q = null; continue; }
    if (c === '"' || c === "'") { if (i === 0 || /[\s:\[,-]/.test(s[i - 1])) q = c; continue; }
    if (c === '#' && (i === 0 || /\s/.test(s[i - 1]))) return s.slice(0, i).replace(/\s+$/, '');
  }
  return s.replace(/\s+$/, '');
}
function bfScalar(s) {
  s = s.trim();
  if (/^".*"$/.test(s)) return JSON.parse(s);
  if (/^'.*'$/.test(s)) return s.slice(1, -1).replace(/''/g, "'");
  if (/^\[.*\]$/.test(s)) { const b = s.slice(1, -1).trim(); return b ? b.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(bfScalar) : []; }
  if (/^\{.*\}$/.test(s)) throw new Error(`«${s}»: le mappe fra graffe Fub qui non le legge`);
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  if (s === 'true' || s === 'false') return s === 'true';
  if (s === 'null' || s === '~' || s === '') return null;
  return s;
}
function bfYaml(text) {
  const L = [];
  text.split('\n').forEach((raw, n) => { const s = bfStrip(raw.replace(/\t/g, '  ')); if (s.trim()) L.push({ ind: s.length - s.trimStart().length, s: s.trim(), n: n + 1 }); });
  let i = 0;
  const isItem = (l) => l.s === '-' || l.s.startsWith('- ');
  const block = (ind) => (isItem(L[i]) ? seq(ind) : map(ind));
  const map = (ind) => {
    const o = {};
    while (i < L.length && L[i].ind === ind && !isItem(L[i])) {
      const m = /^("[^"]*"|'[^']*'|[^:]+?)\s*:(?:\s+(.*))?$/.exec(L[i].s); if (!m) throw new Error(`riga ${L[i].n}: manca «:» dopo la chiave`);
      const key = String(bfScalar(m[1])); if (key in o) throw new Error(`riga ${L[i].n}: la chiave «${key}» c'è due volte`);
      i++;
      if (m[2] != null && m[2].trim() !== '') o[key] = bfScalar(m[2]);
      else if (i < L.length && L[i].ind > ind) o[key] = block(L[i].ind);
      else if (i < L.length && L[i].ind === ind && isItem(L[i])) o[key] = seq(ind);
      else o[key] = null;
    }
    if (i < L.length && L[i].ind > ind) throw new Error(`riga ${L[i].n}: rientro che non torna`);
    return o;
  };
  const seq = (ind) => {
    const a = [];
    while (i < L.length && L[i].ind === ind && isItem(L[i])) {
      const rest = L[i].s.slice(1).trimStart();
      if (!rest) { i++; a.push(i < L.length && L[i].ind > ind ? block(L[i].ind) : null); continue; }
      if (/^("[^"]*"|'[^']*'|[^"'\[{][^:]*?)\s*:(\s|$)/.test(rest)) { const inner = ind + L[i].s.length - rest.length; L[i] = { ...L[i], ind: inner, s: rest }; a.push(map(inner)); }
      else { i++; a.push(bfScalar(rest)); }
    }
    return a;
  };
  if (!L.length) return {};
  const out = block(L[0].ind);
  if (i < L.length) throw new Error(`riga ${L[i].n}: rientro che non torna`);
  return out;
}
const BF_TYPES = ['table', 'cards', 'list', 'kanban', 'map', 'calendar', 'timeline'];
function bfCheck(def) {
  if (!def || typeof def !== 'object' || Array.isArray(def)) throw new Error('il file non è una mappa di chiavi');
  if (def.version !== 1) throw new Error('version: esiste solo la 1');
  if (!Array.isArray(def.views) || !def.views.length) throw new Error('views: serve almeno una vista');
  const seen = new Set();
  for (const v of def.views) {
    if (!v || typeof v.name !== 'string' || !v.name) throw new Error('ogni vista vuole un nome (name)');
    if (seen.has(v.name)) throw new Error(`due viste si chiamano «${v.name}»`); seen.add(v.name);
    if (!BF_TYPES.includes(v.type)) throw new Error(`«${v.type}»: un tipo di vista che Fub non conosce`);
  }
  return def;
}

/* ——— eseguire la Base: le regole di crates/fub-features/src/base.rs ——— */
const BF_E = { t: 'e' };
function bfVal(v) {
  if (v == null || v === '') return BF_E;
  if (Array.isArray(v)) return { t: 'list', v: v.map(bfVal) };
  if (typeof v === 'number') return { t: 'n', v };
  if (typeof v === 'boolean') return { t: 'b', v };
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return { t: 'd', v: s };
  if (/^\[\[[^\]]+\]\]$/.test(s)) return { t: 'l', v: s.slice(2, -2) };
  return { t: 's', v: s };
}
const bfFile = (id) => { const p = tkPath({ id }), i = p.lastIndexOf('/'), name = p.slice(i + 1); return { path: p, name, folder: i < 0 ? '' : p.slice(0, i), ext: name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : '' }; };
/* un campo: «prop.x», «file.x», «formula.x»; senza prefisso prima le proprietà, poi il file */
function bfField(key, id) {
  const data = obIndex(id).data;
  if (key.startsWith('prop.')) return bfVal(data[key.slice(5)]);
  if (key.startsWith('file.')) { const f = bfFile(id)[key.slice(5)]; return f == null ? BF_E : { t: 's', v: f }; }
  if (key.startsWith('formula.')) return BF_E;
  if (key in data) return bfVal(data[key]);
  const f = bfFile(id)[key]; return f == null ? BF_E : { t: 's', v: f };
}
const bfAlign = (l, r) => (r.t === 's' && l.t === 'd' && /^\d{4}-\d{2}-\d{2}/.test(r.v) ? { t: 'd', v: r.v.slice(0, 10) } : r.t === 's' && l.t === 'n' && /^-?\d+(\.\d+)?$/.test(r.v.trim()) ? { t: 'n', v: Number(r.v) } : r);
const bfEq = (a, b) => a.t === b.t && (a.t === 'e' || (a.t === 'list' ? a.v.length === b.v.length && a.v.every((x, i) => bfEq(x, b.v[i])) : a.v === b.v));
const bfEmpty = (v) => v.t === 'e' || (v.t === 's' && v.v === '') || (v.t === 'list' && !v.v.length);
function bfCmpSame(a, b) { if (a.t !== b.t || !['n', 'd', 's', 'b'].includes(a.t)) return null; return a.v === b.v ? 0 : a.v < b.v ? -1 : 1; }
function bfCond(c, id) {
  if (!c || typeof c !== 'object') throw new Error('una condizione vuota');
  let l;
  if (c.tag != null) l = bfField('tags', id);
  else if (c.property != null) l = bfField('prop.' + String(c.property).replace(/^prop\./, ''), id);
  else if (c.file != null) l = bfField('file.' + c.file, id);
  else return false;   /* le formule non sono nel simulatore */
  const r0 = c.tag != null ? { t: 's', v: String(c.tag) } : bfVal(c.value), r = bfAlign(l, r0);
  switch (c.op || 'is') {
    case 'is': return bfEq(l, r);
    case 'is_not': return !bfEq(l, r);
    case 'contains': case 'not_contains': {
      const has = l.t === 's' && r.t === 's' ? l.v.toLowerCase().includes(r.v.toLowerCase()) : l.t === 'list' ? l.v.some((x) => bfEq(x, bfAlign(x, r0))) : bfEq(l, r);
      return c.op === 'contains' ? has : !has;
    }
    case 'has_tag': { const t = r.t === 's' ? r.v : ''; return l.t === 'list' ? l.v.some((x) => x.t === 's' && x.v === t) : l.t === 's' ? l.v.split(',').map((x) => x.trim()).includes(t) : false; }
    case 'greater_than': { const k = bfCmpSame(l, r); return k != null && k > 0; }
    case 'greater_than_or_equal': { const k = bfCmpSame(l, r); return k != null && k >= 0; }
    case 'less_than': { const k = bfCmpSame(l, r); return k != null && k < 0; }
    case 'less_than_or_equal': { const k = bfCmpSame(l, r); return k != null && k <= 0; }
    case 'is_empty': return bfEmpty(l);
    case 'is_not_empty': return !bfEmpty(l);
    case 'in_folder': { const f = String(c.value ?? '').replace(/^\/+|\/+$/g, ''), p = bfFile(id).folder; return !f || p === f || p.startsWith(f + '/'); }
  }
  throw new Error(`«${c.op}»: un operatore che il formato non ha`);
}
function bfTest(f, id) {
  if (f == null || f === 'all') return true;
  if (typeof f !== 'object' || Array.isArray(f)) throw new Error('un filtro che Fub non capisce');
  if ('and' in f) return [].concat(f.and || []).every((x) => bfTest(x, id));
  if ('or' in f) return [].concat(f.or || []).some((x) => bfTest(x, id));
  if ('not' in f) return !bfTest(f.not, id);
  if ('condition' in f) return bfCond(f.condition, id);
  throw new Error(`«${Object.keys(f)[0]}»: un filtro che il formato non ha`);
}
/* l'ordine: le note senza valore in fondo nei due versi; poi numeri, date, sì/no fra loro; poi il tipo; poi il testo byte per byte; a parità il percorso */
const BF_RANK = { n: 0, d: 1, b: 2, s: 3, l: 4, list: 5, e: 7 };
const bfText = (v) => (v.t === 'list' ? v.v.map(bfText).join(', ') : v.t === 'e' ? '' : String(v.v));
function bfKeyCmp(a, b) {
  const same = a.t === b.t && ['n', 'd', 'b'].includes(a.t) ? bfCmpSame(a, b) : null; if (same != null) return same;
  if (BF_RANK[a.t] !== BF_RANK[b.t]) return BF_RANK[a.t] - BF_RANK[b.t];
  const x = bfText(a), y = bfText(b); return x < y ? -1 : x > y ? 1 : 0;
}
function bfRun(def, vi = 0) {
  const v = def.views[vi], sort = [].concat(v.sort || []).filter((s) => s && s.key);
  const ids = obNoteIds().filter((id) => bfTest(def.filters, id) && bfTest(v.filters, id));
  const rows = ids.map((id) => ({ id, path: tkPath({ id }), keys: sort.map((s) => bfField(String(s.key), id)) }));
  rows.sort((a, b) => {
    for (let j = 0; j < sort.length; j++) {
      const x = a.keys[j], y = b.keys[j];
      const o = x.t === 'e' && y.t === 'e' ? 0 : x.t === 'e' ? 1 : y.t === 'e' ? -1 : bfKeyCmp(x, y) * (sort[j].descending ? -1 : 1);
      if (o) return o;
    }
    return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
  });
  return (Number.isInteger(v.limit) ? rows.slice(0, v.limit) : rows).map((r) => r.id);
}

/* ——— il confronto prima di proporlo: stesse note, stesso ordine, stessi valori ——— */
function bfSame(nid, src, r) {
  let dv; try { dv = dvQuery(src, nid); } catch (e) { return `Dataview: ${e.message}`; }
  const a = dv.rows.map((x) => x.$id), b = bfRun(r.def), nm = (x) => `«${N[x].t}»`;
  const miss = a.filter((x) => !b.includes(x)), more = b.filter((x) => !a.includes(x));
  if (miss.length || more.length) return [miss.length ? `la Base non troverebbe ${nm(miss[0])}${miss.length > 1 ? ` e altre ${miss.length - 1}` : ''}` : '', more.length ? `la Base troverebbe anche ${nm(more[0])}${more.length > 1 ? ` e altre ${more.length - 1}` : ''}` : ''].filter(Boolean).join('; ');
  if (a.some((x, i) => x !== b[i])) return 'la Base troverebbe le stesse note in un altro ordine';
  for (const id of a) for (const c of r.cols) {
    if (c.key === 'file.name') continue;
    let x; try { x = dvEval(c.e, dvPage(id), dv.ctx); } catch { x = null; }
    const mine = c.key.startsWith('file.') ? bfFile(id)[c.key.slice(5)] : dvVal(obIndex(id).data[c.pkey] ?? null);
    if (dvStr(x) !== dvStr(mine)) return `la colonna «${c.as || c.key}» non mostrerebbe lo stesso valore in ${nm(id)}`;
  }
  return null;
}
/* la voce del menu «Altro» di un blocco di Dataview */
function bfMenuItem(nid, at, body) {
  const src = body.join('\n'), r = bfFromDv(src, nid, bfHeadOf(nid, at)), why = r.ok ? bfSame(nid, src, r) : r.why;
  if (why) return { t: 'Trasforma in Base', d: why, i: 'table', off: true };
  const n = bfRun(r.def).length;
  return { t: 'Trasforma in Base', d: `un file .base accanto, ${n === 0 ? 'vuoto come la tabella' : n === 1 ? 'con la stessa nota' : `con le stesse ${n} note`}`, i: 'table', run: () => bfCreate(nid, r, n) };
}
function bfCreate(nid, r, n) {
  const path = [...(N[nid].path || [])], title = obUnique(r.title, path), id = `ob-n${++OB_SEQ}`;
  N[id] = { t: title, file: `${title}.base`, e: '🗃️', w: 0, ob: true, base: true, md: r.yaml, path, dir: path[0] || '', ctime: TODAY, from: nid }; OBS.orig[id] = '';
  const d = path.length && findDir(path.join('/')); if (d) d[2].push(id); else ROOT.push(id);
  obChanged(id);
  openBeside(id, PANES.find((q) => q.active === nid) || FOCUS); renderSide(true);
  toast(`<b>${esc(title)}.base</b> è nata accanto a <b>${esc(N[nid].t)}</b> e trova ${n === 0 ? 'nessuna nota, come Dataview' : n === 1 ? 'la stessa nota' : `le stesse ${n} note, nello stesso ordine`}. Il blocco di Dataview resta nella nota, com'era.`, { action: 'Mostra', run: () => reveal(id), valid: () => isNote(id) });
  return id;
}

/* ——— la pagina di un file .base: la superficie delle Basi, la tabella con la colonna della nota ——— */
function bfPage(id) {
  const n = N[id], key = `bf:${id}`;
  let def, body, err = null;
  try { def = bfCheck(bfYaml(n.md || '')); } catch (e) { err = e.message; }
  const from = n.from && isNote(n.from) ? `<span class="ob-fact is-static">Da <a class="lnk" data-go="${n.from}">${esc(N[n.from].t)}</a></span>` : '';
  const head = `<div class="phead" style="padding-top:52px"><button type="button" class="picon" style="margin-top:0" tabindex="-1" aria-hidden="true">${n.e}</button><div class="ptools"></div><div class="ptitle">${esc(n.t)}</div><div class="facts"><span class="ob-fact is-static">${ic('table', 14)}Base di Fub</span>${from}</div></div>`;
  if (err) {
    body = `<div class="blk ob-err" data-t="base"><div class="ob-err-h">${ic('warn', 15)}<b>Fub non riesce a leggere questo file come Base</b></div><div>${esc(err)}</div><div class="ob-err-f">Il testo resta com'è: si corregge in Sorgente.</div></div>`;
  } else {
    const st = obBv(key, '0'), vi = Math.min(+st.view || 0, def.views.length - 1), v = def.views[vi];
    OB_BASE_MORE[key] = () => [{ t: 'Vedi il testo', d: 'il file .base in Sorgente', i: 'code', run: () => { const p = PANES.find((x) => x.kind === 'static' && x.active === id); if (p) setMode(p, 'sorgente'); } }];
    let ids, runErr = null; try { ids = bfRun(def, vi); } catch (e) { runErr = e.message; ids = []; }
    const names = {}; for (const p of [].concat(def.properties || [])) if (p && p.key) names[String(p.key).replace(/^prop\./, '')] = p.display_name;
    const keys = [].concat(v.order || []).map(String).filter((k) => k !== 'file.name');
    const bare = (k) => k.replace(/^prop\./, '');
    const sample = (k) => { for (const x of ids) { const d = obIndex(x).data[bare(k)]; if (d != null && d !== '') return d; } return null; };
    const cols = [{ name: 'Nota', icon: 'file' }, ...keys.map((k) => ({ name: names[bare(k)] || bare(k), icon: k.startsWith('file.') ? 'file' : obPropIco(bare(k), sample(k)) }))];
    const cell = (x, k) => (k.startsWith('file.') ? esc(bfFile(x)[k.slice(5)] ?? '') : k.startsWith('formula.') ? '<span class="ob-nil">formula</span>' : obPropVal(bare(k), obIndex(x).data[bare(k)] ?? null));
    const edit = (x, k) => {
      if (k.startsWith('file.') || k.startsWith('formula.')) return null;
      const o = obIndex(x), kk = bare(k); if (!o.fm || !(kk in o.data) || kk in o.fields) return null;
      const val = o.data[kk]; return val != null && typeof val !== 'string' && typeof val !== 'number' ? null : typeof val === 'string' && /^\[\[/.test(val) ? null : `${x}|${kk}`;
    };
    let rows = ids.map((x) => ({ cells: [`<a class="lnk" data-go="${x}">${esc(N[x].t)}</a>`, ...keys.map((k) => cell(x, k))], sort: [{ t: 's', v: N[x].t }, ...keys.map((k) => bfField(k, x))], edit: [null, ...keys.map((k) => edit(x, k))] }));
    const chips = [];
    if (st.sort && cols[st.sort[0]]) { const [c, d] = st.sort; rows = rows.map((r, i) => [r, i]).sort(([a, i], [b, j]) => { const x = a.sort[c], y = b.sort[c]; const o = x.t === 'e' && y.t === 'e' ? 0 : x.t === 'e' ? 1 : y.t === 'e' ? -1 : bfKeyCmp(x, y) * d; return o || i - j; }).map(([r]) => r); chips.push(obSortChip(cols[c].name, d)); } else st.sort = null;
    if (v.type !== 'table') chips.push(`<span class="fchip" data-tip="Nell'app questa vista si disegna come ${esc(v.type)}">${use('table')}Qui si vede come tabella</span>`);
    const out = runErr ? `<div class="ob-q-none">${esc(runErr)}</div>` : ids.length ? obBTable({ key, cols, rows }) : '<div class="ob-q-none">Nessuna nota</div>';
    body = obBase({ key, cls: 'ob-bf', label: '.base', labelTip: 'Un file .base di Fub: il testo è il file, la tabella si rifà da lì', views: def.views.map((x, i) => [String(i), x.name, 'table']), body: out, chips, foot: ids.length === 1 ? '1 nota' : `${ids.length} note`, more: true });
  }
  return `<article class="page ob-page ob-bfpage" data-ob="${id}">${head}<div class="blocks">${body}</div></article>`;
}
/* il sorgente: le chiavi col colore del frontmatter, i commenti col loro */
const bfSrc = (md) => obLines(md).map((ln) => { const s = bfStrip(ln), h = esc(s).replace(/^(\s*(?:-\s+)?)([^:]+?:)(?=\s|$)/, '$1<span class="y">$2</span>'); return h + (s.length < ln.length ? `<span class="ob-ycm">${esc(ln.slice(s.length))}</span>` : ''); }).join('\n');
