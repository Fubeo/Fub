/* ——— v25: gli script JavaScript dei vault di Obsidian (DataviewJS, Templater con <%* %>, tp.user, require) ———
   Nell'app gira QuickJS dentro Rust (PROMPT, sezione 8); qui la scatola è un Web Worker, uno per esecuzione: niente
   pagina, niente DOM, e fetch, XMLHttpRequest, WebSocket, importScripts e compagni tolti prima che parta il codice.
   Il codice non passa da eval: il sorgente del Worker è fatto di pezzi (gli aiutanti delle date, il motore qui sotto,
   gli script personali, il codice della nota dentro una funzione) e si carica da un Blob.
   La scatola non vede Fub: riceve una fotografia del vault all'avvio e restituisce, alla fine, l'elenco di ciò che
   vuole cambiare. Fub lo applica tutto insieme, con un solo «Annulla». Le domande (tp.system.prompt), internet e i
   programmi passano da un ponte di messaggi, e Fub decide con il gradino scelto in Impostazioni › Script.
   Il simulatore è un esempio: un Worker del browser non è un confine di sicurezza come QuickJS, e i programmi e
   internet sono finti (sc-prog qui sotto, scNetBody). */

/* ——— dentro la scatola: questo corpo diventa testo (toString) e gira nel Worker ——— */
function scWorkerRT() {
  const post = self.postMessage.bind(self), addL = self.addEventListener.bind(self);
  const BLOCK = ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebTransport', 'importScripts', 'EventSource', 'Worker', 'SharedWorker', 'indexedDB', 'caches', 'BroadcastChannel', 'postMessage', 'addEventListener', 'onmessage'];
  let G = null, MAIN = null, K = 0, R = null, app = null;
  const wait = new Map(), MODS = new Map(), MODX = new Map(), INC = new Map(), VIEWS = new Map();
  const PIECES = [], W = [], FSW = {}, DIRW = [], READS = new Set(), OPENS = [], CONSOLE = [], HOOKS = [], ONCE = new Set();
  let NS, BYPATH, BYNAME, FS, DIRS, SCANNED = false, NEWK = 0;
  const PFY = Symbol('promisify');
  const LV = ['off', 'vault', 'net', 'all'], LV_NAME = { vault: 'Solo il vault', net: 'Vault e internet', all: 'Tutto il computer' };

  addL('message', (ev) => {
    const m = ev.data;
    if (m.t === 'go') { G = m.g; if (MAIN) start(); }
    else if (m.t === 'ans') { const w = wait.get(m.k); if (!w) return; wait.delete(m.k); if (m.ok) w[0](m.v); else w[1](Object.assign(new Error(m.err), { cancel: !!m.cancel, level: m.level || null })); }
  });
  addL('unhandledrejection', (e) => { e.preventDefault(); fail(e.reason); });
  for (const k of BLOCK) try { Object.defineProperty(self, k, { value: undefined, writable: false, configurable: false }); } catch { /* già tolto */ }

  const ask = (op, data) => { const k = ++K; post({ t: 'ask', k, op, data }); return new Promise((res, rej) => wait.set(k, [res, rej])); };
  const log = (what, text, ok = true) => post({ t: 'log', e: { what, text, ok } });
  const lvlErr = (l, what) => Object.assign(new Error(`Lo script vuole ${what}: serve il gradino «${LV_NAME[l]}» in Impostazioni › Script.`), { level: l });
  const need = (l, what) => { if (LV.indexOf(G.level) < LV.indexOf(l)) throw lvlErr(l, what); };
  const missing = (who) => (t) => new Proxy(t, { get(o, k) { if (k in o || typeof k === 'symbol' || k === 'then' || k === 'toJSON') return o[k]; throw new Error(`${who}.${String(k)} non c'è in Fub`); } });

  /* ——— il vault della fotografia: le note, i percorsi, i nomi ——— */
  function load() {
    NS = new Map(); FS = { ...G.fs }; DIRS = new Set(G.dirs);
    for (const n of G.notes) {
      if (n.dv) { n.dv = revive(n.dv, true); Object.defineProperty(n.dv, '$id', { value: n.id }); for (const t of arr(n.dv.file.tasks)) Object.setPrototypeOf(t, n.dv); }   /* un compito vede i campi della sua pagina, come in Dataview */
      NS.set(n.id, n);
    }
    reindex();
  }
  function reindex() {
    BYPATH = new Map(); BYNAME = new Map();
    for (const n of NS.values()) if (!n.gone) { BYPATH.set(n.path.toLowerCase(), n.id); const nm = n.name.toLowerCase(); if (!BYNAME.has(nm)) BYNAME.set(nm, n.id); }
  }
  const nt = (id) => { const n = NS.get(id); if (!n || n.gone) throw new Error('il file non c\'è più'); return n; };
  function res(link) {
    if (link && link.$id) return link.$id;
    const t = String(link).replace(/^!?\[\[|\]\]$/g, '').split('|')[0].split('#')[0].trim().replace(/^\//, '');
    const k = t.toLowerCase(); return BYPATH.get(k) || BYPATH.get(k + '.md') || BYNAME.get(k.replace(/\.md$/, '')) || null;
  }
  const idOf = (f) => { if (f && f.$id) return f.$id; const id = res(f); if (!id) throw new Error(`non trovo il file «${f && f.path ? f.path : f}»`); return id; };
  const readMd = (id) => { READS.add(id); return nt(id).md; };
  const ms = (iso) => new Date(`${iso}T${G.time}:00`).getTime();
  const split = (p) => { const s = p.split('/'), file = s.pop(); return { folder: s.join('/'), file, name: file.replace(/\.[^.]+$/, ''), ext: (/\.([^.]+)$/.exec(file) || [])[1] || '' }; };

  class TAbstractFile {}
  class TFile extends TAbstractFile {
    constructor(id) { super(); Object.defineProperty(this, '$id', { value: id }); }
    get path() { return nt(this.$id).path; }
    get name() { return split(this.path).file; }
    get basename() { return split(this.path).name; }
    get extension() { return split(this.path).ext; }
    get parent() { return new TFolder(split(this.path).folder); }
    get stat() { const n = nt(this.$id); return { ctime: ms(n.ctime), mtime: ms(n.mtime), size: n.md.length }; }
    get vault() { return app.vault; }
  }
  class TFolder extends TAbstractFile {
    constructor(p) { super(); this.path = p; this.name = p.split('/').pop() || ''; }
    isRoot() { return !this.path; }
    get children() { return [...NS.values()].filter((n) => !n.gone && n.folder === this.path).map((n) => tf(n.id)); }
  }
  const TFS = new Map();
  const tf = (id) => { if (!TFS.has(id)) TFS.set(id, new TFile(id)); return TFS.get(id); };

  /* ——— cambiare il vault: si scrive nella fotografia, Fub applica alla fine ——— */
  function wModify(id, md) {
    const n = nt(id); md = String(md); if (n.md === md) return;
    n.md = md; n.mtime = G.today;
    if (!n.isNew && !W.some((w) => w.op === 'modify' && w.id === id)) W.push({ op: 'modify', id });
  }
  function wCreate(path, md) {
    path = String(path).replace(/^\/+/, ''); if (!/\.[^./]+$/.test(path)) path += '.md';
    if (BYPATH.has(path.toLowerCase())) throw new Error(`Il file esiste già: ${path}`);
    const s = split(path), id = `sc-new-${++NEWK}`;
    NS.set(id, { id, path, name: s.name, folder: s.folder, ext: s.ext, md: String(md ?? ''), fm: {}, tags: [], links: [], heads: [], isNew: true, ctime: G.today, mtime: G.today, dv: null });
    W.push({ op: 'create', id }); reindex(); return tf(id);
  }
  function wRename(id, to) {
    const n = nt(id); to = String(to).replace(/^\/+/, ''); if (!/\.[^./]+$/.test(to)) to += '.' + (n.ext || 'md');
    if (to.toLowerCase() !== n.path.toLowerCase() && BYPATH.has(to.toLowerCase())) throw new Error(`Il file esiste già: ${to}`);
    const s = split(to); Object.assign(n, { path: to, name: s.name, folder: s.folder });
    if (!n.isNew && !W.some((w) => w.op === 'rename' && w.id === id)) W.push({ op: 'rename', id });
    reindex();
  }
  function wDelete(id) { const n = nt(id); n.gone = true; if (!n.isNew) W.push({ op: 'delete', id }); reindex(); }
  const writes = () => W.flatMap((w) => {
    const n = NS.get(w.id);
    if (w.op === 'delete') return [{ op: 'delete', id: w.id }];
    if (n.gone) return [];
    if (w.op === 'modify') return [{ op: 'modify', id: w.id, md: n.md }];
    if (w.op === 'create') return [{ op: 'create', path: n.path, md: n.md, open: OPENS.includes(w.id) }];
    return [{ op: 'rename', id: w.id, to: n.path }];
  });

  /* ——— il frontmatter: si legge dalla fotografia, si riscrive in YAML semplice ——— */
  const yS = (v) => {
    if (v == null) return ''; if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    if (v instanceof DvDate) return v.iso; const s = String(v);
    return /^[\p{L}\p{N}][\p{L}\p{N} _.,'’()\/-]*$/u.test(s) && !/^(true|false|null|yes|no|~|-?\d+(\.\d+)?)$/i.test(s) ? s : JSON.stringify(s);
  };
  const yDump = (o) => Object.entries(o).map(([k, v]) => (Array.isArray(v) ? (v.length ? `${k}:\n${v.map((x) => `  - ${yS(x)}`).join('\n')}` : `${k}: []`) : v && typeof v === 'object' && !(v instanceof DvDate) ? `${k}: ${JSON.stringify(v)}` : `${k}: ${yS(v)}`.trimEnd())).join('\n');
  function fmWrite(md, o) {
    const m = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/.exec(md), blk = Object.keys(o).length ? `---\n${yDump(o)}\n---\n` : '';
    return m ? blk + md.slice(m[0].length) : blk + md;
  }
  const plain = (v) => (v instanceof DvDate ? v.iso : v instanceof DvLink ? `[[${v.raw}]]` : isDA(v) ? v.values.map(plain) : Array.isArray(v) ? v.map(plain) : v);

  /* ——— le date, i collegamenti e le durate di Dataview ——— */
  class DvDate {
    constructor(iso) { this.iso = iso; }
    get year() { return dateOf(this.iso).getFullYear(); }
    get month() { return dateOf(this.iso).getMonth() + 1; }
    get day() { return dateOf(this.iso).getDate(); }
    get weekday() { return dow(this.iso) + 1; }
    get weekNumber() { return obIsoWeek(this.iso); }
    get hour() { return +G.time.slice(0, 2); }
    get minute() { return +G.time.slice(3); }
    get ts() { return ms(this.iso); }
    valueOf() { return this.ts; } toMillis() { return this.ts; }
    toISODate() { return this.iso; } toISO() { return `${this.iso}T${G.time}:00.000+01:00`; }
    toString() { return this.iso; } toJSON() { return this.iso; }
    toJSDate() { return dateOf(this.iso); }
    toFormat(f) { return dvLuxon(this.iso, String(f).replace(/LLLL/g, 'MMMM').replace(/LLL/g, 'MMM').replace(/LL/g, 'MM')); }
    toLocaleString() { const d = dateOf(this.iso); return `${d.getDate()} ${MESI[d.getMonth()]} ${d.getFullYear()}`; }
    toRelative() { const n = Math.round((this.ts - ms(G.today)) / 864e5); return n === 0 ? 'oggi' : n > 0 ? `fra ${n} giorni` : `${-n} giorni fa`; }
    plus(o) { return this.$move(o, 1); } minus(o) { return this.$move(o, -1); }
    $move(o, sg) {
      if (o instanceof DvDur) o = { days: o.days }; if (typeof o === 'number') o = { milliseconds: o };
      let iso = this.iso; const g = (k) => sg * (+(o[k] ?? o[k + 's']) || 0);
      if (g('year') || g('month')) iso = tkAddMonths(iso, g('year') * 12 + g('month'));
      return new DvDate(addDays(iso, g('week') * 7 + g('day') + Math.trunc(g('millisecond') / 864e5)));
    }
    startOf(u) { const d = dateOf(this.iso); return new DvDate(/week/.test(u) ? addDays(this.iso, -dow(this.iso)) : /month/.test(u) ? isoOf(new Date(d.getFullYear(), d.getMonth(), 1)) : /year/.test(u) ? `${d.getFullYear()}-01-01` : this.iso); }
    endOf(u) { const d = dateOf(this.iso); return new DvDate(/week/.test(u) ? addDays(this.iso, 6 - dow(this.iso)) : /month/.test(u) ? isoOf(new Date(d.getFullYear(), d.getMonth() + 1, 0)) : /year/.test(u) ? `${d.getFullYear()}-12-31` : this.iso); }
    diff(b, u = 'days') { return new DvDur(Math.round((this.ts - asDate(b).ts) / 864e5), u); }
    hasSame(b, u) { const x = asDate(b); return /year/.test(u) ? this.year === x.year : /month/.test(u) ? this.iso.slice(0, 7) === x.iso.slice(0, 7) : /week/.test(u) ? this.startOf('week').iso === x.startOf('week').iso : this.iso === x.iso; }
    equals(b) { return b instanceof DvDate && b.iso === this.iso; }
  }
  class DvDur {
    constructor(days, u) { this.days = days; this.$u = u; }
    as(u) { return /week/.test(u) ? this.days / 7 : /month/.test(u) ? this.days / 30 : /year/.test(u) ? this.days / 365 : /hour/.test(u) ? this.days * 24 : this.days; }
    get weeks() { return this.days / 7; }
    toFormat() { return `${this.days} ${Math.abs(this.days) === 1 ? 'giorno' : 'giorni'}`; }
    toString() { return this.toFormat(); } valueOf() { return this.days * 864e5; }
  }
  class DvLink {
    constructor(o) { this.$l = o.$l ?? null; this.raw = o.raw; this.display = o.label || undefined; this.embed = !!o.embed; this.type = 'file'; this.subpath = (String(o.raw).split('#')[1]) || undefined; }
    get path() { const n = this.$l && NS.get(this.$l); return n ? n.path : String(this.raw).split('#')[0] + '.md'; }
    withDisplay(d) { return new DvLink({ $l: this.$l, raw: this.raw, label: d }); }
    toEmbed() { return Object.assign(new DvLink({ $l: this.$l, raw: this.raw, label: this.display }), { embed: true }); }
    markdown() { return this.toString(); } obsidianLink() { return this.toString(); } fileName() { return split(this.path).name; }
    toString() { return `${this.embed ? '!' : ''}[[${this.raw}${this.display ? '|' + this.display : ''}]]`; }
    equals(o) { return o instanceof DvLink && o.path === this.path; }
  }
  const asDate = (v) => (v instanceof DvDate ? v : v && v.$m ? new DvDate(v.$m) : v instanceof Date ? new DvDate(isoOf(v)) : dvDateOf(String(v)));
  function dvDateOf(s) {
    s = String(s).trim(); const t = G.today;
    const k = { today: t, now: t, tomorrow: addDays(t, 1), yesterday: addDays(t, -1), sow: addDays(t, -dow(t)), eow: addDays(t, 6 - dow(t)) }[s];
    if (k) return new DvDate(k);
    if (s === 'som' || s === 'eom' || s === 'soy' || s === 'eoy') { const d = dateOf(t); return new DvDate(s === 'som' ? isoOf(new Date(d.getFullYear(), d.getMonth(), 1)) : s === 'eom' ? isoOf(new Date(d.getFullYear(), d.getMonth() + 1, 0)) : s === 'soy' ? `${d.getFullYear()}-01-01` : `${d.getFullYear()}-12-31`); }
    const m = /^(\d{4}-\d{2}(?:-\d{2})?)/.exec(s); return m ? new DvDate(m[1].length === 7 ? m[1] + '-01' : m[1]) : null;
  }
  /* dalla fotografia: {$d}, {$l}, {$dur} tornano oggetti; nelle pagine gli elenchi diventano DataArray */
  function revive(v, page) {
    if (v == null || typeof v !== 'object') return v;
    if (Array.isArray(v)) { const a = v.map((x) => revive(x, page)); return page ? da(a) : a; }
    if (v.$d) return new DvDate(v.$d);
    if (v.$l !== undefined) return new DvLink(v);
    if (v.$dur !== undefined) return new DvDur(v.$dur);
    const o = {}; for (const [k, x] of Object.entries(v)) o[k] = k === '$task' ? x : revive(x, page); return o;
  }
  /* verso Fub: le stesse forme che Dataview disegna già (dvShow) */
  function wire(v, d = 0) {
    if (d > 6) return '…';
    if (v == null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return v ?? null;
    if (v instanceof DvDate) return { $d: v.iso };
    if (v instanceof DvLink) return { $l: v.$l, raw: v.raw, label: v.display || '' };
    if (v instanceof DvDur) return { $dur: v.days };
    if (v instanceof TFile) return { $l: v.$id, raw: v.basename, label: '' };
    if (v && v.$m) return v.$m;
    if (v instanceof Date) return { $d: isoOf(v) };
    if (isDA(v)) return v.values.map((x) => wire(x, d + 1));
    if (Array.isArray(v)) return v.map((x) => wire(x, d + 1));
    if (v.$task) return { $task: true, text: v.text, ref: v.$task };
    if (v.$id) return { $l: v.$id, raw: NS.get(v.$id).name, label: '' };
    if (v.$el) return v.text;
    if (typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = wire(x, d + 1); return o; }
    return String(v);
  }

  /* ——— DataArray: l'elenco di Dataview, con where, sort, groupBy e lo «swizzle» (pagine.file.name) ——— */
  const DA_P = {
    where(f) { return da(this.values.filter((v, i) => f(v, i))); }, filter(f) { return this.where(f); },
    map(f) { return da(this.values.map((v, i) => f(v, i))); }, flatMap(f) { return da(this.values.flatMap((v, i) => { const r = f(v, i); return isDA(r) ? r.values : r; })); },
    mutate(f) { this.values.forEach((v, i) => f(v, i)); return this; }, forEach(f) { this.values.forEach((v, i) => f(v, i)); },
    limit(n) { return da(this.values.slice(0, n)); }, slice(a, b) { return da(this.values.slice(a, b)); },
    concat(o) { return da(this.values.concat(isDA(o) ? o.values : o)); },
    indexOf(x) { return this.values.indexOf(x); }, includes(x) { return this.values.includes(x); },
    find(f) { return this.values.find(f); }, findIndex(f) { return this.values.findIndex(f); },
    first() { return this.values[0]; }, last() { return this.values[this.values.length - 1]; },
    every(f) { return this.values.every(f); }, some(f) { return this.values.some(f); }, none(f) { return !this.values.some(f); }, all(f) { return this.values.every(f); },
    join(s = ', ') { return this.values.map((x) => (x == null ? '' : String(x))).join(s); },
    sort(key, dir = 'asc', cmp) { const k = typeof key === 'function' ? key : key == null ? (x) => x : (x) => x[key], sg = dir === 'desc' ? -1 : 1; return da(this.values.map((v, i) => [v, i]).sort(([a, i], [b, j]) => ((cmp || dvc)(k(a), k(b)) * sg) || i - j).map(([v]) => v)); },
    groupBy(key, cmp) {
      const k = typeof key === 'function' ? key : (x) => x[key], m = new Map();
      for (const v of this.values) { const g = k(v), s = g instanceof DvLink ? g.path : g instanceof DvDate ? g.iso : String(g); if (!m.has(s)) m.set(s, { key: g, rows: [] }); m.get(s).rows.push(v); }
      return da([...m.values()].sort((a, b) => (cmp || dvc)(a.key, b.key)).map((g) => ({ key: g.key, rows: da(g.rows) })));
    },
    distinct(key, cmp) { const k = typeof key === 'function' ? key : (x) => x, seen = []; return da(this.values.filter((v) => { const x = k(v); if (seen.some((y) => (cmp || dvc)(x, y) === 0)) return false; seen.push(x); return true; })); },
    to(key) { return da(this.values.flatMap((v) => { const x = v == null ? undefined : v[key]; return isDA(x) ? x.values : Array.isArray(x) ? x : x === undefined ? [] : [x]; })); },
    into(key) { return this.to(key); },
    array() { return [...this.values]; }, toArray() { return [...this.values]; }, toJSON() { return this.values; },
    toString() { return this.join(); },
    [Symbol.iterator]() { return this.values[Symbol.iterator](); },
  };
  Object.defineProperty(DA_P, 'length', { get() { return this.values.length; } });
  const DA_MARK = Symbol('da');
  function da(arr) {
    if (isDA(arr)) return arr; const o = Object.create(DA_P); o.values = [...(arr || [])]; o[DA_MARK] = true;
    return new Proxy(o, { get(t, k) { if (typeof k === 'string' && /^\d+$/.test(k)) return t.values[k]; if (k in t || typeof k === 'symbol' || k === 'then') return t[k]; return t.to(k); } });
  }
  const isDA = (x) => !!(x && x[DA_MARK]);
  const arr = (x) => (isDA(x) ? x.values : Array.isArray(x) ? x : x == null ? [] : typeof x[Symbol.iterator] === 'function' && typeof x !== 'string' ? [...x] : [x]);
  function dvc(a, b) {
    if (a == null || b == null) return a == null && b == null ? 0 : a == null ? 1 : -1;
    if (a instanceof DvLink && b instanceof DvLink) return a.path.localeCompare(b.path, 'it');
    if (a instanceof DvDate || b instanceof DvDate || typeof a === 'number' || typeof b === 'number' || typeof a === 'boolean') return (+a > +b) - (+a < +b);
    return String(a).localeCompare(String(b), 'it');
  }

  /* ——— le pagine di Dataview: tutte, o quelle di una cartella, di un'etichetta, di un collegamento ——— */
  function pageOf(id) { READS.add(id); const n = NS.get(id); return n && !n.gone ? n.dv || null : null; }
  function srcFilter(src) {
    const T = []; const re = /\s*(?:("[^"]*")|(#[^\s()]+)|(outgoing\(\s*\[\[[^\]]*\]\]\s*\))|(\[\[[^\]]*\]\])|\b(and|or)\b|(-|!|\(|\)))/y; let m;
    while (re.lastIndex < src.length) { const at = re.lastIndex; m = re.exec(src); if (!m) { if (/^\s*$/.test(src.slice(at))) break; throw new Error(`dv.pages: non capisco «${src.slice(at).trim().slice(0, 24)}»`); } T.push(m.slice(1)); }
    let i = 0;
    const atom = () => {
      const t = T[i++]; if (!t) throw new Error('dv.pages: la sorgente finisce a metà');
      if (t[5] === '-' || t[5] === '!') { const f = atom(); return (n) => !f(n); }
      if (t[5] === '(') { const f = or(); i++; return f; }
      if (t[0]) { const f = t[0].slice(1, -1).replace(/\/$/, ''); return (n) => n.folder === f || n.folder.startsWith(f + '/') || n.path === f + '.md'; }
      if (t[1]) { const g = t[1].slice(1).toLowerCase(); return (n) => n.tags.some((x) => x.toLowerCase() === g || x.toLowerCase().startsWith(g + '/')); }
      if (t[2]) { const to = res(/\[\[([^\]]*)\]\]/.exec(t[2])[1]); return (n) => !!to && NS.get(to).links.includes(n.id); }
      if (t[3]) { const to = res(t[3]); return (n) => !!to && n.links.includes(to); }
      throw new Error(`dv.pages: non capisco «${t.find(Boolean)}»`);
    };
    const and = () => { let f = atom(); while (T[i] && T[i][4] === 'and') { i++; const a = f, b = atom(); f = (n) => a(n) && b(n); } return f; };
    const or = () => { let f = and(); while (T[i] && T[i][4] === 'or') { i++; const a = f, b = and(); f = (n) => a(n) || b(n); } return f; };
    const f = or(); if (i < T.length) throw new Error('dv.pages: troppe parole nella sorgente'); return f;
  }
  function pages(src) {
    SCANNED = true;
    let l = [...NS.values()].filter((n) => !n.gone && n.ext === 'md' && !n.tpl && n.dv);
    if (src && String(src).trim()) { const f = srcFilter(String(src)); l = l.filter(f); }
    return da(l.sort((a, b) => a.path.localeCompare(b.path, 'it')).map((n) => pageOf(n.id)));
  }

  /* ——— dv: l'API di DataviewJS ——— */
  const out = (p) => { PIECES.push(p); };
  function elStub(tag, text, cls) {
    const e = { $el: true, tag, text: text == null ? '' : String(text), cls: cls || '' };
    e.createEl = (t, o = {}) => { out({ k: 'el', tag: t, v: wire(o.text ?? ''), cls: o.cls || '' }); return elStub(t, o.text, o.cls); };
    e.createDiv = (o = {}) => e.createEl('div', typeof o === 'string' ? { cls: o } : o); e.createSpan = (o = {}) => e.createEl('span', typeof o === 'string' ? { cls: o } : o);
    e.appendChild = () => e; e.append = () => e; e.addClass = () => e; e.setText = (s) => { out({ k: 'p', v: String(s) }); return e; };
    e.empty = () => e; e.setAttr = () => e; e.style = {}; e.classList = { add() {}, remove() {}, toggle() {} };
    Object.defineProperty(e, 'innerHTML', { set(h) { out({ k: 'p', v: String(h).replace(/<[^>]*>/g, '') }); }, get() { return ''; } });
    Object.defineProperty(e, 'textContent', { set(h) { out({ k: 'p', v: String(h) }); }, get() { return e.text; } });
    return e;
  }
  let DVI = null;
  const dvApi = () => DVI || (DVI = mkDv());   /* un solo dv per esecuzione: lo stesso per il blocco e per app.plugins */
  function mkDv() {
    const dv = {
      pages: (s) => pages(s), pagePaths: (s) => pages(s).map((p) => p.file.path),
      page: (p) => { const id = res(p); return id ? pageOf(id) : undefined; },
      current: () => (G.thisId ? pageOf(G.thisId) : undefined),
      table: (h, rows) => { out({ k: 'table', head: arr(h).map(String), rows: arr(rows).map((r) => arr(r).map((x) => wire(x))) }); },
      list: (items) => { out({ k: 'list', items: arr(items).map((x) => wire(x)) }); },
      taskList: (tasks, group = true) => { out({ k: 'tasks', items: arr(tasks).filter((t) => t && t.$task).map((t) => t.$task), group: !!group }); },
      paragraph: (t) => { out({ k: 'p', v: wire(t) }); }, span: (t) => { out({ k: 'span', v: wire(t) }); },
      header: (l, t) => { out({ k: 'h', l: Math.min(6, Math.max(1, +l || 2)), v: String(t) }); },
      el: (tag, t, o = {}) => { out({ k: 'el', tag: String(tag), v: wire(t), cls: o.cls || '' }); return elStub(tag, t, o.cls); },
      execute: (q) => { out({ k: 'dql', src: String(q) }); },
      executeJs: () => { throw new Error('dv.executeJs: scrivi il codice in un blocco dataviewjs'); },
      view: async (p, input) => { const f = VIEWS.get(String(p).replace(/\.js$/, '').replace(/\/view$/, '').toLowerCase()); if (!f) throw new Error(`dv.view: non trovo «${p}.js» nel vault (o non era scritto per intero fra virgolette)`); return f(dv, input); },
      markdownTable: (h, rows) => { const H = arr(h).map(String), L = arr(rows).map((r) => arr(r).map((x) => String(x ?? '').replace(/\|/g, '\\|'))); return [`| ${H.join(' | ')} |`, `| ${H.map(() => '---').join(' | ')} |`, ...L.map((r) => `| ${r.join(' | ')} |`)].join('\n'); },
      markdownList: (items) => arr(items).map((x) => `- ${x}`).join('\n'),
      markdownTaskList: (tasks) => arr(tasks).map((t) => `- [${t.completed ? 'x' : ' '}] ${t.text}`).join('\n'),
      date: (s) => (s == null ? null : asDate(s)), duration: (s) => { const m = /(-?\d+(?:\.\d+)?)\s*(d|w|m|y)/i.exec(String(s)); return m ? new DvDur(+m[1] * ({ d: 1, w: 7, m: 30, y: 365 }[m[2].toLowerCase()])) : null; },
      fileLink: (p, embed = false, display) => { const id = res(p); return new DvLink({ $l: id, raw: id ? NS.get(id).name : String(p).replace(/\.md$/, ''), label: display, embed }); },
      sectionLink: (p, s, embed = false, display) => { const id = res(p); return new DvLink({ $l: id, raw: `${id ? NS.get(id).name : p}#${s}`, label: display, embed }); },
      array: (x) => da(arr(x)), isArray: (x) => Array.isArray(x) || isDA(x), compare: (a, b) => dvc(a, b), equal: (a, b) => dvc(a, b) === 0,
      clone: (x) => revive(wire(x)), parse: (s) => { const d = dvDateOf(s); return d || s; },
      io: { load: async (p) => { const id = res(p); if (!id) throw new Error(`dv.io.load: non trovo «${p}»`); return readMd(id); }, normalize: (p) => String(p).replace(/^\//, ''), csv: async () => { throw new Error('dv.io.csv non c\'è ancora in Fub'); } },
      luxon: { DateTime: { now: () => new DvDate(G.today), local: () => new DvDate(G.today), fromISO: (s) => asDate(s), fromJSDate: (d) => asDate(d) }, Duration: { fromObject: (o) => new DvDur((+o.days || 0) + 7 * (+o.weeks || 0)) } },
      container: elStub('div', ''), settings: { ...G.dvcfg }, func: {},
      get app() { return app; },
    };
    return missing('dv')(dv);
  }

  /* ——— app: il pezzo dell'API di Obsidian che serve agli script dei vault ——— */
  function mkApp() {
    const vault = {
      getName: () => G.vname, configDir: '.obsidian',
      getRoot: () => new TFolder(''),
      getMarkdownFiles: () => [...NS.values()].filter((n) => !n.gone && n.ext === 'md').map((n) => tf(n.id)),
      getFiles: () => [...NS.values()].filter((n) => !n.gone).map((n) => tf(n.id)),
      getAllLoadedFiles: () => vault.getFiles(),
      getAbstractFileByPath: (p) => { const id = BYPATH.get(String(p).replace(/^\//, '').toLowerCase()); if (id) return tf(id); const f = String(p).replace(/^\/|\/$/g, ''); return [...NS.values()].some((n) => !n.gone && (n.folder === f || n.folder.startsWith(f + '/'))) ? new TFolder(f) : null; },
      getFileByPath: (p) => { const id = BYPATH.get(String(p).replace(/^\//, '').toLowerCase()); return id ? tf(id) : null; },
      read: async (f) => readMd(idOf(f)), cachedRead: async (f) => readMd(idOf(f)),
      modify: async (f, d) => { wModify(idOf(f), d); }, append: async (f, d) => { const id = idOf(f); wModify(id, readMd(id) + d); },
      process: async (f, fn) => { const id = idOf(f), v = fn(readMd(id)); wModify(id, v); return v; },
      create: async (p, d) => wCreate(p, d), createFolder: async (p) => new TFolder(String(p)),
      rename: async (f, p) => { wRename(idOf(f), p); }, delete: async (f) => { wDelete(idOf(f)); }, trash: async (f) => { wDelete(idOf(f)); },
      copy: async (f, p) => wCreate(p, readMd(idOf(f))),
      on: () => ({}), off: () => {},
      adapter: missing('app.vault.adapter')({
        basePath: G.vroot, getBasePath: () => G.vroot, getName: () => G.vname,
        exists: async (p) => !!BYPATH.get(String(p).replace(/^\//, '').toLowerCase()),
        read: async (p) => readMd(idOf(p)), write: async (p, d) => { const id = res(p); if (id) wModify(id, d); else wCreate(p, d); },
        list: async (p) => { const f = String(p).replace(/^\/|\/$/g, ''), l = [...NS.values()].filter((n) => !n.gone && n.folder === f); return { files: l.map((n) => n.path), folders: [...new Set([...NS.values()].filter((n) => !n.gone && n.folder.startsWith(f ? f + '/' : '') && n.folder !== f).map((n) => n.folder.split('/').slice(0, (f ? f.split('/').length : 0) + 1).join('/')))] }; },
      }),
    };
    const cache = (id) => { const n = nt(id); READS.add(id); return { frontmatter: n.fm && Object.keys(n.fm).length ? JSON.parse(JSON.stringify(n.fm)) : undefined, tags: n.tags.map((t) => ({ tag: '#' + t })), links: n.links.map((l) => { const nm = NS.get(l) ? NS.get(l).name : l; return { link: nm, original: `[[${nm}]]`, displayText: nm }; }), headings: n.heads.map((h) => ({ heading: h.t, level: h.level })) }; };
    const metadataCache = {
      getFileCache: (f) => cache(idOf(f)), getCache: (p) => { const id = res(p); return id ? cache(id) : null; },
      getFirstLinkpathDest: (lp) => { const id = res(lp); return id ? tf(id) : null; },
      get resolvedLinks() { SCANNED = true; const o = {}; for (const n of NS.values()) if (!n.gone) { o[n.path] = {}; for (const l of n.links) if (NS.get(l)) o[n.path][NS.get(l).path] = 1; } return o; },
      get unresolvedLinks() { return {}; },
      fileToLinktext: (f) => f.basename, on: () => ({}), off: () => {},
    };
    const workspace = {
      getActiveFile: () => (G.thisId && NS.get(G.thisId) ? tf(G.thisId) : null),
      openLinkText: async (l) => { const id = res(l); if (id) OPENS.push(id); },
      getLeaf: () => ({ openFile: async (f) => { OPENS.push(idOf(f)); } }),
      getActiveViewOfType: () => null, on: () => ({}), off: () => {}, onLayoutReady: (f) => f(),
    };
    const fileManager = {
      processFrontMatter: async (f, fn) => { const id = idOf(f), n = nt(id), o = JSON.parse(JSON.stringify(n.fm || {})); fn(o); for (const k of Object.keys(o)) o[k] = plain(o[k]); n.fm = o; wModify(id, fmWrite(readMd(id), o)); },
      renameFile: async (f, p) => { wRename(idOf(f), p); },
      generateMarkdownLink: (f) => `[[${f.basename}]]`, getNewFileParent: () => new TFolder(''),
      trashFile: async (f) => { wDelete(idOf(f)); },
    };
    const dvPlug = () => ({ api: dvApi(), settings: { ...G.dvcfg } });
    const plugins = { plugins: { get dataview() { return dvPlug(); } }, getPlugin: (k) => (k === 'dataview' ? dvPlug() : null), enabledPlugins: new Set(['dataview', 'templater-obsidian']) };
    const a = { vault: missing('app.vault')(vault), metadataCache: missing('app.metadataCache')(metadataCache), workspace: missing('app.workspace')(workspace), fileManager: missing('app.fileManager')(fileManager), plugins };
    return missing('app')(a);
  }

  /* ——— internet: finto, e solo col gradino giusto (decide Fub) ——— */
  async function net(url, method = 'GET', what) { const r = await ask('net', { url: String(url), method: String(method).toUpperCase(), what }); return r; }
  async function fetchShim(url, o = {}) {
    const r = await net(url && url.url ? url.url : url, o.method);
    return { ok: r.status < 400, status: r.status, url: String(url), headers: { get: (h) => (/content-type/i.test(h) ? r.type : null) }, text: async () => r.body, json: async () => JSON.parse(r.body) };
  }
  async function requestUrl(o) { const r = await net(typeof o === 'string' ? o : o.url, typeof o === 'string' ? 'GET' : o.method); return { status: r.status, text: r.body, get json() { return JSON.parse(r.body); }, headers: { 'content-type': r.type } }; }

  /* ——— i programmi: chiede Fub (gradino e permesso), poi qui gira il programma finto ——— */
  function argv(line) {
    if (/[|&;<>`]|\$\(/.test(String(line).replace(/"[^"]*"|'[^']*'/g, ''))) throw new Error('Nel simulatore un comando è un programma solo: niente |, >, && o $(…)');
    /* come la shell: $HOME si espande fuori dagli apici singoli, ~ solo all'inizio di una parola senza apici */
    const env = (s) => s.replace(/\$\{HOME\}|\$HOME\b/g, G.home);
    const a = []; String(line).replace(/"([^"]*)"|'([^']*)'|(\S+)/g, (m, x, y, z) => { a.push(x != null ? env(x) : y != null ? y : env(z).replace(/^~(?=\/|$)/, G.home)); return m; }); return a;
  }
  const shown = (a) => a.map((x) => (/[\s"']/.test(x) ? `"${x}"` : x)).join(' ');
  async function launch(a, cwd) { const r = await ask('run', { prog: a[0], line: shown(a) }); if (r && r.once) ONCE.add(a[0]); return prog(a, cwd); }
  /* un programma parte nella cartella del vault, se lo script non ne dà un'altra (cwd) */
  function prog(a, cwd) { const r = PROG(a, cwd ? abs(cwd) : G.vroot); log('prog', shown(a), r.code === 0); return r; }
  const abs = (p, cwd = G.vroot, raw) => { let s = String(p); if (!raw) s = s.replace(/^~(?=\/|$)/, G.home); if (!s.startsWith('/')) s = cwd + '/' + s; const o = []; for (const x of s.split('/')) { if (!x || x === '.') continue; if (x === '..') o.pop(); else o.push(x); } return '/' + o.join('/'); };
  const inVault = (a) => a === G.vroot || a.startsWith(G.vroot + '/');
  const vrel = (a) => a.slice(G.vroot.length + 1);
  const isDir = (a) => DIRS.has(a) || Object.keys(FS).some((k) => k.startsWith(a + '/')) || (inVault(a) && (a === G.vroot || [...NS.values()].some((n) => !n.gone && (n.folder === vrel(a) || n.folder.startsWith(vrel(a) + '/')))));
  function lsOf(a) {
    if (inVault(a)) { const f = a === G.vroot ? '' : vrel(a), s = new Set(); for (const n of NS.values()) if (!n.gone && (f ? n.folder === f || n.folder.startsWith(f + '/') : true)) { const rest = (f ? n.path.slice(f.length + 1) : n.path).split('/'); s.add(rest[0]); } return [...s].sort((x, y) => x.localeCompare(y, 'it')); }
    const s = new Set(); for (const k of [...Object.keys(FS), ...DIRS]) if (k.startsWith(a + '/')) s.add(k.slice(a.length + 1).split('/')[0]); return [...s].filter(Boolean).sort();
  }
  const GIT = [['3f9c2a1', 'Le schede dei libri letti a novembre'], ['b71e04d', 'Note del giorno della settimana 47'], ['9a0d6c3', 'Verbale della riunione per la mostra'], ['e25f8b7', 'Riordinate le etichette dei progetti'], ['c4d13a9', 'Bacheca della mostra: nuove colonne'], ['17be2f0', 'Il percorso della mostra, prima stesura'], ['8d6a5e2', 'Modelli: scheda libro e verbale'], ['0f3b9c4', 'Il vault arriva da Obsidian']];
  function PROG(a, cwd) {
    const at = (q) => abs(q, cwd, true);   /* un programma riceve ~ così com'è: lo espande la shell, non lui */
    const [p, ...x] = a, ok = (o) => ({ code: 0, out: o, err: '' }), ko = (c, e) => ({ code: c, out: '', err: e });
    if (p === 'echo') return ok(x.join(' ') + '\n');
    if (p === 'date') {
      const d = dateOf(G.today), Z = { Y: d.getFullYear(), m: String(d.getMonth() + 1).padStart(2, '0'), d: String(d.getDate()).padStart(2, '0'), H: G.time.slice(0, 2), M: G.time.slice(3), S: '00', A: OB_GG[d.getDay()], B: MESI[d.getMonth()], F: G.today, '%': '%' };
      if (x[0] && x[0][0] === '+') return ok(x[0].slice(1).replace(/%(.)/g, (m, c) => (c in Z ? Z[c] : m)) + '\n');
      return ok(`${OB_GG[d.getDay()].slice(0, 3)} ${d.getDate()} ${MESI[d.getMonth()].slice(0, 3)} ${d.getFullYear()}, ${G.time}:00, CET\n`);
    }
    if (p === 'git') {
      if (x[0] === 'log') { const n = +((x.find((y) => /^-\d+$/.test(y)) || '').slice(1) || x[x.indexOf('-n') + 1] || 10) || 10, one = x.includes('--oneline'); return ok(GIT.slice(0, n).map(([h, m], i) => (one ? `${h} ${m}` : `commit ${h}${'0'.repeat(33)}\nAuthor: Utente\nDate:   ${addDays(G.today, -i)}\n\n    ${m}\n`)).join('\n') + '\n'); }
      if (x[0] === 'status') { const ch = W.filter((w) => w.op !== 'create').map((w) => NS.get(w.id).path); return ok(`Sul branch main\n${ch.length ? `Modifiche non nell'area di staging:\n${ch.map((c) => `\tmodificato: ${c}`).join('\n')}\n` : 'Niente da committare, l\'albero di lavoro è pulito\n'}`); }
      if (x[0] === '--version') return ok('git version 2.47.2\n');
      return ko(1, `git: «${x[0] || ''}» non c'è nel git del simulatore (ci sono log e status)\n`);
    }
    if (p === 'ls') { const t = at(x.find((y) => !y.startsWith('-')) || '.'); if (!isDir(t)) return ko(2, `ls: impossibile accedere a '${t}': File o directory non esistente\n`); return ok(lsOf(t).join('\n') + '\n'); }
    if (p === 'pandoc') {
      const o = x.indexOf('-o') >= 0 ? x[x.indexOf('-o') + 1] : null, ins = x.filter((y, i) => !y.startsWith('-') && x[i - 1] !== '-o' && x[i - 1] !== '-f' && x[i - 1] !== '-t');
      if (!ins.length) return ko(1, 'pandoc: manca il file da convertire\n');
      const src = at(ins[0]); let text;
      if (inVault(src)) { const id = BYPATH.get(vrel(src).toLowerCase()); if (!id) return ko(1, `pandoc: ${ins[0]}: openBinaryFile: does not exist (No such file or directory)\n`); text = readMd(id); }
      else if (src in FS) text = FS[src]; else return ko(1, `pandoc: ${ins[0]}: openBinaryFile: does not exist (No such file or directory)\n`);
      if (!o) return ok(text.replace(/^# (.*)$/m, '<h1>$1</h1>') + '\n');
      const dst = at(o), dir = dst.split('/').slice(0, -1).join('/');
      if (!isDir(dir)) return ko(1, `pandoc: ${o}: withBinaryFile: does not exist (No such file or directory)\n`);
      if (inVault(dst)) return ko(1, 'pandoc: nel simulatore scrive solo fuori dal vault\n');
      FS[dst] = FSW[dst] = `%PDF-1.7\n% PDF finto del simulatore, da ${ins[0]} (${text.length} caratteri)\n`;
      return ok('');
    }
    if (p === 'which') return x[0] && ['git', 'date', 'echo', 'ls', 'pandoc'].includes(x[0]) ? ok(`/usr/bin/${x[0]}\n`) : ko(1, '');
    return ko(127, `${p}: programma non trovato (nel simulatore ci sono git, date, echo, ls e pandoc)\n`);
  }
  const pErr = (r) => Object.assign(new Error((r.err || `uscito con il codice ${r.code}`).trim()), { code: r.code, status: r.code, stdout: r.out, stderr: r.err });
  function mkChild() {
    const run = (a, cb, cwd) => { launch(a, cwd).then((r) => { if (cb) cb(r.code ? pErr(r) : null, r.out, r.err); }, (e) => { if (cb) cb(e, '', e.message); else fail(e); }); return { pid: 0, on() { return this; }, kill() {}, stdout: { on() {} }, stderr: { on() {} } }; };
    const cwdOf = (o) => (o && typeof o === 'object' && o.cwd ? String(o.cwd) : null);
    const exec = (cmd, o, cb) => run(argv(cmd), typeof o === 'function' ? o : cb, cwdOf(o));
    const execFile = (f, a, o, cb) => { if (typeof a === 'function') { cb = a; a = []; o = null; } else if (typeof o === 'function') { cb = o; o = null; } if (a && !Array.isArray(a)) { o = a; a = []; } return run([f, ...(a || [])], cb, cwdOf(o)); };
    const pr = (a, cwd) => launch(a, cwd).then((r) => { if (r.code) throw pErr(r); return { stdout: r.out, stderr: r.err }; });
    exec[PFY] = (cmd, o) => pr(argv(cmd), cwdOf(o)); execFile[PFY] = (f, a = [], o) => (Array.isArray(a) ? pr([f, ...a], cwdOf(o)) : pr([f], cwdOf(a)));
    const sync = (a, cwd) => {
      need('all', `avviare un programma (${a[0]})`);
      if (G.ask && !G.allowed.includes(a[0]) && !ONCE.has(a[0])) throw new Error(`execSync non può fermarsi a chiedere il permesso: usa exec, oppure aggiungi «${a[0]}» ai Programmi permessi in Impostazioni › Script`);
      const r = prog(a, cwd); if (r.code) throw pErr(r); return r.out;
    };
    const no = (n) => () => { throw new Error(`${n} non c'è nel simulatore: usa exec o execFile`); };
    return { exec, execFile, execSync: (c, o) => sync(argv(c), cwdOf(o)), execFileSync: (f, a = [], o) => (Array.isArray(a) ? sync([f, ...a], cwdOf(o)) : sync([f], cwdOf(a))), spawn: no('spawn'), spawnSync: no('spawnSync'), fork: no('fork') };
  }

  /* ——— fs, path, os, util: i file del computer (finti) e quelli del vault, che sono note ——— */
  const enoent = (a) => Object.assign(new Error(`ENOENT: no such file or directory, '${a}'`), { code: 'ENOENT' });
  function mkFs() {
    const rd = (p) => { const a = abs(p); if (inVault(a)) { const id = BYPATH.get(vrel(a).toLowerCase()); if (!id) throw enoent(a); return readMd(id); } need('all', 'leggere un file fuori dal vault'); if (!(a in FS)) throw enoent(a); log('fs', `legge ${a}`); return FS[a]; };
    const wr = (p, d, add) => { const a = abs(p); if (inVault(a)) { const id = BYPATH.get(vrel(a).toLowerCase()); if (id) wModify(id, add ? readMd(id) + d : d); else wCreate(vrel(a), d); return; } need('all', 'scrivere un file fuori dal vault'); const dir = a.split('/').slice(0, -1).join('/'); if (!isDir(dir)) throw enoent(a); FS[a] = FSW[a] = (add && a in FS ? FS[a] : '') + String(d); log('fs', `${add ? 'aggiunge a' : 'scrive'} ${a}`); };
    const ex = (p) => { const a = abs(p); if (inVault(a)) return !!BYPATH.get(vrel(a).toLowerCase()) || isDir(a); need('all', 'guardare fuori dal vault'); return a in FS || isDir(a); };
    const ls = (p) => { const a = abs(p); if (!inVault(a)) need('all', 'guardare fuori dal vault'); if (!isDir(a)) throw enoent(a); return lsOf(a); };
    const md = (p) => { const a = abs(p); if (inVault(a)) throw new Error('le cartelle del vault nascono con le note: crea la nota dentro'); need('all', 'creare una cartella fuori dal vault'); DIRS.add(a); DIRW.push(a); log('fs', `crea la cartella ${a}`); };
    const st = (p) => { const a = abs(p); if (!ex(p)) throw enoent(a); const dir = isDir(a) && !(a in FS) && !BYPATH.get(inVault(a) ? vrel(a).toLowerCase() : ''); const size = dir ? 4096 : (inVault(a) ? readMd(BYPATH.get(vrel(a).toLowerCase())) : FS[a]).length; return { isFile: () => !dir, isDirectory: () => dir, size, mtime: new Date(ms(G.today)), mtimeMs: ms(G.today) }; };
    const rm = (p) => { const a = abs(p); if (inVault(a)) { const id = BYPATH.get(vrel(a).toLowerCase()); if (!id) throw enoent(a); wDelete(id); return; } need('all', 'cancellare un file fuori dal vault'); if (!(a in FS)) throw enoent(a); delete FS[a]; FSW[a] = null; log('fs', `cancella ${a}`); };
    const cb = (f) => (...a) => { const k = a.pop(); try { const v = f(...a); if (typeof k === 'function') k(null, v); } catch (e) { if (typeof k === 'function') k(e); } };
    const P = (f) => async (...a) => f(...a);
    return {
      readFileSync: (p) => rd(p), writeFileSync: (p, d) => wr(p, d), appendFileSync: (p, d) => wr(p, d, true), existsSync: ex, readdirSync: ls, mkdirSync: md, statSync: st, unlinkSync: rm,
      readFile: cb(rd), writeFile: cb(wr), readdir: cb(ls), mkdir: cb(md), stat: cb(st), unlink: cb(rm), exists: (p, k) => k(ex(p)),
      promises: { readFile: P(rd), writeFile: P(wr), appendFile: P((p, d) => wr(p, d, true)), readdir: P(ls), mkdir: P(md), stat: P(st), unlink: P(rm), access: P((p) => { if (!ex(p)) throw enoent(abs(p)); }) },
    };
  }
  const pathM = {
    sep: '/', delimiter: ':',
    normalize: (p) => { const r = abs(p, '/'); return String(p).startsWith('/') ? r : r.slice(1) || '.'; },
    join: (...p) => pathM.normalize(p.filter((x) => x !== '').join('/')),
    resolve: (...p) => p.reduce((acc, x) => abs(x, acc), G.vroot),
    basename: (p, e) => { const b = String(p).replace(/\/+$/, '').split('/').pop(); return e && b.endsWith(e) ? b.slice(0, -e.length) : b; },
    dirname: (p) => { const s = String(p).replace(/\/+$/, '').split('/'); s.pop(); return s.join('/') || (String(p).startsWith('/') ? '/' : '.'); },
    extname: (p) => { const b = pathM.basename(p), i = b.lastIndexOf('.'); return i > 0 ? b.slice(i) : ''; },
    isAbsolute: (p) => String(p).startsWith('/'),
    relative: (a, b) => { const A = abs(a).split('/').filter(Boolean), B = abs(b).split('/').filter(Boolean); let i = 0; while (i < A.length && A[i] === B[i]) i++; return [...A.slice(i).map(() => '..'), ...B.slice(i)].join('/'); },
  };
  pathM.posix = pathM;
  const osM = { homedir: () => G.home, tmpdir: () => '/tmp', platform: () => 'linux', type: () => 'Linux', hostname: () => 'scrivania', EOL: '\n', userInfo: () => ({ username: 'utente', homedir: G.home }), cpus: () => [], arch: () => 'x64' };
  const utilM = { promisify: (f) => f[PFY] || ((...a) => new Promise((ok, ko) => f(...a, (e, v) => (e ? ko(e) : ok(v))))), format: (...a) => a.map(String).join(' '), inspect: (x) => { try { return JSON.stringify(wire(x)); } catch { return String(x); } } };

  class Notice { constructor(m) { this.m = String(m ?? ''); post({ t: 'notice', msg: this.m }); } setMessage(m) { this.m = String(m); post({ t: 'notice', msg: this.m }); return this; } hide() {} }
  function moment(s, f) {
    const iso = s == null ? G.today : s instanceof DvDate ? s.iso : s instanceof Date ? isoOf(s) : s.$m ? s.$m : obMomentParse(String(s), f) || G.today;
    const o = obMomentObj(iso);
    for (const k of ['add', 'subtract', 'startOf', 'endOf', 'weekday', 'day']) { const g = o[k]; o[k] = (...a) => { const r = g(...a); return r && r.$m ? moment(r.$m) : r; }; }
    o.format = (fm = 'YYYY-MM-DDTHH:mm:ssZ') => obMoment(iso, fm, G.time);
    o.clone = () => moment(iso); o.toDate = () => dateOf(iso); o.valueOf = () => ms(iso); o.toISOString = () => `${iso}T${G.time}:00.000Z`;
    o.year = () => dateOf(iso).getFullYear(); o.month = () => dateOf(iso).getMonth(); o.date = () => dateOf(iso).getDate(); o.isoWeek = () => obIsoWeek(iso); o.week = o.isoWeek;
    o.isBefore = (b) => iso < moment(b).$m; o.isAfter = (b) => iso > moment(b).$m; o.isSame = (b) => iso === moment(b).$m;
    o.diff = (b, u = 'days') => { const d = Math.round((ms(iso) - ms(moment(b).$m)) / 864e5); return /week/.test(u) ? Math.trunc(d / 7) : /month/.test(u) ? Math.trunc(d / 30) : /year/.test(u) ? Math.trunc(d / 365) : d; };
    o.locale = () => 'it';
    return o;
  }
  moment.locale = () => 'it'; moment.isMoment = (x) => !!(x && x.$m);
  const obsidianM = () => ({ moment, Notice, normalizePath: (p) => String(p).replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/|\/$/g, ''), requestUrl, request: async (o) => (await requestUrl(o)).text, TFile, TFolder, TAbstractFile, Platform: { isDesktop: true, isDesktopApp: true, isMobile: false, isLinux: true, isMacOS: false, isWin: false }, stringifyYaml: (o) => yDump(o) + '\n', getAllTags: (c) => (c && c.tags ? c.tags.map((t) => t.tag) : []), htmlToMarkdown: (h) => String(h).replace(/<[^>]*>/g, ''), Modal: class { open() { throw new Error('Modal: le finestre dei plugin non ci sono in Fub; per chiedere qualcosa usa tp.system.prompt o tp.system.suggester'); } }, MarkdownView: class {} });
  const cons = { log: (...a) => { CONSOLE.push(a.map((x) => (typeof x === 'string' ? x : utilM.inspect(x))).join(' ')); } };
  cons.info = cons.log; cons.debug = cons.log; cons.warn = cons.log; cons.error = cons.log; cons.table = cons.log;
  function req(name) {
    const n = String(name);
    if (n === 'obsidian') return obsidianM();
    if (n === 'child_process') { need('all', 'avviare programmi (child_process)'); return mkChild(); }
    if (n === 'fs' || n === 'node:fs') return mkFs();
    if (n === 'fs/promises') return mkFs().promises;
    if (n === 'path' || n === 'node:path') return pathM;
    if (n === 'os' || n === 'node:os') return osM;
    if (n === 'util' || n === 'node:util') return utilM;
    const k = n.replace(/^\.\//, '').replace(/\.js$/, '').split('/').pop().toLowerCase();
    if (MODS.has(k)) return mod(k);
    throw new Error(`Il modulo «${n}» non c'è nella scatola di Fub`);
  }
  function mod(k) {
    if (!MODX.has(k)) { const m = { exports: {} }; MODX.set(k, m); MODS.get(k)(m, m.exports, req, app, moment, Notice, cons, fetchShim, requestUrl); }
    return MODX.get(k).exports;
  }

  /* ——— tp: Templater dentro la scatola (le stesse cose di tpModule, più quelle che solo il codice sa fare) ——— */
  function mkTp() {
    const fmtDef = 'YYYY-MM-DD', ref = (r, rf) => (r ? obMomentParse(String(r), rf || fmtDef) || R.date : R.date);
    const tg = () => ({ get basename() { return R.title; }, get name() { return R.title + '.md'; }, get path() { return [...R.path, R.title + '.md'].join('/'); }, extension: 'md' });
    const user = {};
    for (const k of G.userNames) user[k] = (...a) => { const f = mod(k.toLowerCase()); if (typeof f !== 'function') throw new Error(`tp.user.${k}: lo script non esporta una funzione (module.exports = function …)`); return f(...a); };
    for (const [k, cmd] of G.pairs) user[k] = async (o) => { need('all', `avviare un programma (${String(cmd).split(' ')[0]})`); let line = String(cmd); if (o && typeof o === 'object') for (const [a, b] of Object.entries(o)) line = line.split('$' + a).join(String(b)); const r = await launch(argv(line)); if (r.code) throw pErr(r); return r.out.replace(/\n$/, ''); };
    const tp = {
      date: {
        now: (f = fmtDef, off, r, rf) => obMoment(obShift(ref(r, rf), off), f, G.time),
        tomorrow: (f = fmtDef) => obMoment(addDays(R.date, 1), f, G.time), yesterday: (f = fmtDef) => obMoment(addDays(R.date, -1), f, G.time),
        weekday: (f = fmtDef, wd = 0, r, rf) => { const b = ref(r, rf); return obMoment(addDays(b, wd - dow(b)), f, G.time); },
      },
      file: missing('tp.file')({
        get title() { return R.title; }, get content() { return R.content || ''; }, get tags() { return R.tags || []; },
        cursor: (n) => { const k = n == null ? 0 : +n; R.cursors.push(k); return `\uE010${k}\uE011`; }, cursor_append: () => '',
        rename: async (s) => { if (s == null || s === '') return; R.title = String(s).replace(/[\\/:]/g, '-').trim(); },
        move: async (p) => { const s = String(p).replace(/^\//, '').replace(/\.md$/, '').split('/'); R.title = s.pop() || R.title; R.path = s.filter(Boolean); },
        creation_date: (f = 'YYYY-MM-DD HH:mm') => obMoment(R.date, f, G.time), last_modified_date: (f = 'YYYY-MM-DD HH:mm') => obMoment(R.date, f, G.time),
        folder: (rel = false) => (rel ? R.path.join('/') : R.path[R.path.length - 1] || ''),
        path: (rel = false) => (rel ? '' : G.vroot + '/') + [...R.path, R.title + '.md'].join('/'),
        selection: () => R.selection || '', exists: async (p) => !!res(String(p)), find_tfile: (nm) => { const id = res(nm); return id ? tf(id) : null; },
        include: async (l) => { const nm = String(l && l.$id ? NS.get(l.$id).name : l).replace(/^\[\[|\]\]$/g, '').split('|')[0].trim(), f = INC.get(nm.toLowerCase()); if (f) return f(tp, app, moment, Notice, req, cons, fetchShim, requestUrl); const id = res(nm); if (!id) throw new Error(`tp.file.include: non trovo ${l}`); return readMd(id); },
        create_new: async (t, name, open = false, folder) => { const body = typeof t === 'string' ? t : t && t.$id ? readMd(t.$id) : ''; const dir = folder == null ? R.path.join('/') : typeof folder === 'string' ? folder : folder.path; const f = wCreate(`${dir ? dir + '/' : ''}${name || 'Senza titolo'}.md`, body); if (open) OPENS.push(f.$id); return f; },
      }),
      frontmatter: R.fm || {},
      system: {
        prompt: (text, def = '', thr = false, multi = false) => ask('prompt', { text: String(text ?? ''), def: def == null ? '' : String(def), thr: !!thr, multi: !!multi }),
        suggester: async (labels, items, thr = false, ph = '', limit) => { const it = arr(items), l = typeof labels === 'function' ? await Promise.all(it.map((x) => labels(x))) : arr(labels); const k = await ask('pick', { labels: l.map(String), thr: !!thr, ph: String(ph || ''), limit }); return k == null ? null : it[k]; },
        clipboard: async () => '',
      },
      config: { template_file: R.tplId && NS.get(R.tplId) ? tf(R.tplId) : null, target_file: tg(), run_mode: R.mode === 'append' ? 1 : 0, active_file: G.thisId && NS.get(G.thisId) ? tf(G.thisId) : null },
      web: {
        /* gli indirizzi sono quelli che usa Templater: il registro mostra il sito vero */
        daily_quote: async () => { const r = await net('https://raw.githubusercontent.com/Zachatoo/quotes-database/refs/heads/main/quotes.json', 'GET', 'una citazione'), q = JSON.parse(r.body); return `> [!quote] ${q.quote}\n> — ${q.author}`; },
        random_picture: async (size = '1600x900', query = '') => { await net(`https://templater-unsplash-2.fly.dev/?q=${encodeURIComponent(query)}`, 'GET', 'una foto'); return `![foto](https://foto.example/${encodeURIComponent(query || 'paesaggio')}-${size}.jpg)`; },
        request: async (url, path) => { const r = await net(url), j = JSON.parse(r.body); return path ? String(path).split('.').reduce((o, k) => (o == null ? o : o[k]), j) : j; },
      },
      user: missing('tp.user')(user),
      get obsidian() { return obsidianM(); }, get app() { return app; },
      hooks: { on_all_templates_executed: (f) => { HOOKS.push(f); } },
    };
    return missing('tp')(tp);
  }

  /* ——— l'esecuzione ——— */
  /* le righe del sorgente del Worker nella pila dell'errore: Fub le riporta al file e alla riga dove l'utente le ha scritte */
  const linesOf = (e) => [...String((e && e.stack) || '').matchAll(/blob:[^\s)]*?:(\d+):\d+/g)].map((m) => +m[1]);
  let over = false;
  function fail(e) {
    if (over) return; over = true;
    post({ t: 'fail', msg: e && e.message ? e.message : String(e), lines: linesOf(e), cancel: !!(e && e.cancel), level: (e && e.level) || null, logs: CONSOLE.slice(-20) });
  }
  async function start() {
    try {
      load();
      R = { date: G.today, title: '', path: [], cursors: [], fm: {}, ...(G.tp || {}) };
      app = mkApp();
      const dv = G.kind === 'tpl' ? missing('dv')({}) : dvApi();
      const tp = G.kind === 'tpl' ? mkTp() : missing('tp')({});
      const m = { exports: {} };
      const ret = await MAIN(dv, app, tp, moment, Notice, req, m, m.exports, cons, G.input, fetchShim, requestUrl, (v) => (v == null ? String(v) : typeof v === 'object' && v.$m ? v.$m : String(v)));
      for (const h of HOOKS) await h();
      for (let i = 0; wait.size && i < 600; i++) await new Promise((r) => setTimeout(r, 25));
      await new Promise((r) => setTimeout(r, 0));
      if (over) return; over = true;
      post({ t: 'done', out: G.kind === 'tpl' ? String(ret ?? '') : null, ret: G.kind === 'inline' ? wire(ret) : null, pieces: PIECES, writes: writes(), fsw: FSW, dirs: DIRW, reads: [...READS], scanned: SCANNED, opens: OPENS.filter((id) => !String(id).startsWith('sc-new-')), title: R.title, path: R.path, cursors: R.cursors, logs: CONSOLE.slice(-20) });
    } catch (e) { fail(e); }
  }
  return {
    ready(f) { MAIN = f; if (G) start(); },
    mod(k, f) { MODS.set(k, f); },
    inc(k, f) { INC.set(k, f); },
    view(k, f) { VIEWS.set(k, (dv, input) => f(dv, input, app, moment, Notice, req, cons, fetchShim, requestUrl)); },
  };
}
