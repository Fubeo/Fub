/* ——— la pagina della cartella ———
   In Fub la pagina di una cartella è `Cartella/_index.md` (decisione 0229): una nota come le altre, che si chiama come la
   cartella e si apre dal suo nome nell'albero. Questo è vero, e sta in vault.js, tree.js, sheet.js.
   Qui c'è la proposta: gli «strumenti della cartella», blocchi vivi che quella nota può ospitare e che parlano dei file
   che la cartella contiene. Si inseriscono dal tasto nella testata della pagina, da «Inserisci», o dal consiglio in
   fondo alla pagina (che c'è finché non ce n'è nessuno, e si spegne in Impostazioni › File e link).
   Sul disco ogni strumento è un recinto ```cartella di poche righe: fuori da Fub resta un blocco di codice innocuo.

   Per aggiungerne uno: una riga in CART_KINDS, un ramo in cartInner (il suo HTML) e uno in cartCount (il numero accanto
   al nome). Lo stato di ogni strumento è il suo oggetto in `N[id].fx` (aspetto, ordine, cartelle chiuse). */
const CART_KINDS = [
  ['index', 'Indice dei file', 'Note, documenti e sottocartelle: si aggiorna da solo', 'dir-index'],
  ['glance', 'Colpo d\'occhio', 'Quanti file, quante parole, l\'ultima modifica', 'gauge'],
  ['recent', 'Ultime modifiche', 'I file toccati più di recente', 'clock'],
  ['todo', 'Da fare qui dentro', 'Le cose da fare scritte nelle note della cartella', 'task'],
  ['status', 'Stati', 'A che punto sono le note, secondo la proprietà Stato', 'dir-status'],
];
const CART_DEF = { index: { look: 'list', deep: true, sort: 'name' }, recent: { n: 4 } };
const CART_LOOKS = [['list', 'Elenco', 'list-b', 'elenco'], ['cards', 'Schede', 'grid', 'schede'], ['table', 'Tabella', 'table', 'tabella']];
const CART_SORTS = [['name', 'Nome', 'nome'], ['mod', 'Ultima modifica', 'modifica'], ['kind', 'Tipo', 'tipo']];
const CART_MD = { index: 'indice', glance: 'colpo d\'occhio', recent: 'ultime modifiche', todo: 'da fare', status: 'stati' };
/* da quanti giorni un file non si tocca (dimostrativo: nel simulatore i file non hanno una data vera) */
const CART_MOD = { allestimento: 0, prestiti: 1, barche: 3, ritratto: 8, veduta: 12, biblioteca: 2, fornitori: 6, glossario: 19, letture: 33, 'pdf-modulo': 1, 'pdf-lungo': 9, 'svg-pianta': 4, 'docx-lettera': 0, 'xlsx-conti': 2, 'c-mostra': 1, 'c-risorse': 15 };
const CART_SIZE = { 'pdf-modulo': '612 KB', 'pdf-lungo': '2,0 MB' };
const cartKind = (k) => CART_KINDS.find((x) => x[0] === k);
const cartDir = (id) => findDir(N[id].dirPage);
const cartFiles = (dir, deep = true) => dir[2].flatMap((x) => isDir(x) ? (deep ? cartFiles(x, true) : []) : inTree(x) ? [x] : []);
const cartSubs = (dir) => dir[2].filter(isDir).reduce((n, s) => n + 1 + cartSubs(s), 0);
const cartDays = (id) => { const n = N[id]; if (id in CART_MOD) return CART_MOD[id]; if (n.date) return Math.max(0, dayDiff(TODAY, n.date)); if (/^(nuova|pagina)\d/.test(id)) return 0; let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 997; return 2 + h % 40; };
const cartWhen = (d) => { if (d === 0) return 'oggi'; if (d === 1) return 'ieri'; if (d < 7) return `${d} giorni fa`; const t = dateOf(TODAY); t.setDate(t.getDate() - d); return `${t.getDate()} ${MESI[t.getMonth()].slice(0, 3)}`; };
const cartNum = (n) => n.toLocaleString('it-IT');
const cartWords = (id) => N[id].view ? 0 : N[id].live ? liveWords() : N[id].w || 0;
const cartFact = (id) => { const n = N[id]; if (n.canvas) { const x = cvParse(n.md), k = x.ok ? x.doc.nodes.length : -1; return k < 0 ? 'Non si legge' : k === 1 ? '1 scheda' : `${cartNum(k)} schede`; } return !n.view ? `${cartNum(cartWords(id))} parole` : n.info || CART_SIZE[id] || fmtOf(id); };
const cartKindName = (id) => { const n = N[id]; return n.view === 'pdf' ? 'PDF' : n.view === 'svg' ? 'Disegno' : n.view === 'docx' ? 'Documento' : n.view === 'xlsx' ? 'Foglio di calcolo' : n.view === 'canvas' ? 'Lavagna' : n.view === 'img' ? (n.av === 'audio' ? 'Audio' : n.av === 'video' ? 'Video' : 'Immagine') : n.type || 'Nota'; };
const cartSort = (l, s) => [...l].sort((a, b) => (s === 'mod' ? cartDays(a) - cartDays(b) : s === 'kind' ? cartKindName(a).localeCompare(cartKindName(b), 'it') : 0) || N[a].t.localeCompare(N[b].t, 'it'));
const cartFilesN = (n) => (n === 1 ? '1 file' : `${n} file`);
const cartStato = (id) => (N[id].s ? `<span class="opt st k-${N[id].s[1]}">${esc(N[id].s[0])}</span>` : '');
const cartOpen = (b, key) => (b.deep ? !(b.shut && b.shut[key]) : !!(b.open && b.open[key]));

/* —— che cosa mostra ogni strumento —— */
const cartFileRow = (id, d, fact) => `<a class="cart-row" role="link" tabindex="-1" style="--d:${d}" data-cart-go="${id}">${rowIcon(id)}<span class="cart-n">${esc(N[id].t)}</span><span class="cart-f">${fact === undefined ? cartFact(id) : fact}</span><span class="cart-w">${cartWhen(cartDays(id))}</span></a>`;
function cartList(dir, path, b, d) {
  let h = '';
  for (const s of dir[2].filter(isDir)) {
    const key = dirKey([...path, s[0]]), pg = pageOfDir(key), open = cartOpen(b, key);
    h += `<div class="cart-row is-dir" role="button" tabindex="-1" style="--d:${d}" data-cart-dir="${esc(key)}" aria-expanded="${open}"><i class="twist" aria-hidden="true"></i><span class="cart-n">${esc(s[0])}</span>${pg ? `<span class="cart-pg" data-cart-go="${pg}" data-tip="Apri la pagina della cartella">${ic('dir-page', 14)}</span>` : ''}<span class="cart-w">${cartFilesN(cartFiles(s).length)}</span></div>`;
    if (open) h += cartList(s, [...path, s[0]], b, d + 1);
  }
  for (const id of cartSort(dir[2].filter((x) => !isDir(x) && inTree(x)), b.sort)) h += cartFileRow(id, d);
  return h;
}
function cartCards(dir, path, b) {
  const text = (id) => { const n = N[id]; return n.view ? `${cartKindName(id)}${n.info ? ` · ${n.info}` : ''}` : esc(((n.p || [])[0] || n.h || '').replace(/<[^>]+>/g, '')); };
  const dirs = dir[2].filter(isDir).map((s) => { const key = dirKey([...path, s[0]]), pg = pageOfDir(key), l = cartFiles(s); return `<a class="cart-card is-dir" role="link" tabindex="-1" ${pg ? `data-cart-go="${pg}"` : `data-cart-reveal="${esc(key)}"`}><span class="cart-card-h">${ic('folder')}<b>${esc(s[0])}</b></span><span class="cart-card-p">${l.slice(0, 3).map((x) => esc(N[x].t)).join(', ')}${l.length > 3 ? '…' : ''}</span><span class="cart-card-f">${cartFilesN(l.length)}</span></a>`; });
  const files = cartSort(dir[2].filter((x) => !isDir(x) && inTree(x)), b.sort).map((id) => `<a class="cart-card" role="link" tabindex="-1" data-cart-go="${id}"><span class="cart-card-h">${rowIcon(id)}<b>${esc(N[id].t)}</b></span><span class="cart-card-p">${text(id)}</span><span class="cart-card-f">${cartStato(id)}<span>${cartWhen(cartDays(id))}</span></span></a>`);
  return `<div class="cart-cards">${dirs.join('')}${files.join('')}</div>`;
}
function cartTable(dir, path, b) {
  const depth = path.length, l = cartSort(cartFiles(dir, !!b.deep), b.sort);
  const th = (k, t) => `<button type="button" tabindex="-1" data-cart-sort="${k}" aria-pressed="${b.sort === k}">${t}${b.sort === k ? ic('caret-down', 12) : ''}</button>`;
  return `<div class="cart-table"><div class="cart-tr cart-th">${th('name', 'Nome')}${th('kind', 'Tipo')}<span>Stato</span>${th('mod', 'Modificata')}</div>${l.map((id) => { const sub = (N[id].path || []).slice(depth).join(' / '); return `<a class="cart-tr" role="link" tabindex="-1" data-cart-go="${id}"><span class="cart-td-n">${rowIcon(id)}<span>${esc(N[id].t)}</span>${sub ? `<em>${esc(sub)}</em>` : ''}</span><span>${cartKindName(id)}</span><span>${cartStato(id) || '<span class="cart-none">—</span>'}</span><span>${cartWhen(cartDays(id))}</span></a>`; }).join('')}</div>`;
}
function cartGlance(id) {
  const dir = cartDir(id), l = cartFiles(dir), subs = cartSubs(dir), words = l.reduce((n, x) => n + cartWords(x), 0), last = cartSort(l, 'mod')[0];
  const g = new Map(); for (const x of l) { const k = N[x].view ? fmtOf(x) : N[x].type || 'Nota'; g.set(k, (g.get(k) || 0) + 1); }
  const groups = [...g].sort((a, b) => b[1] - a[1]), name = (k, n) => (N[l.find((x) => !N[x].view && (N[x].type || 'Nota') === k)] ? (k === 'Nota' ? (n === 1 ? 'nota' : 'note') : n === 1 ? k : (TYPES.find((t) => t[0] === k) || [k, k])[1]) : k);
  const num = (v, t) => `<div class="cart-num"><b>${v}</b><span>${t}</span></div>`;
  if (!l.length) return '<div class="cart-empty">La cartella è ancora vuota.</div>';
  return `<div class="cart-glance"><div class="cart-nums">${num(l.length, 'file')}${subs ? num(subs, subs === 1 ? 'sottocartella' : 'sottocartelle') : ''}${words ? num(cartNum(words), 'parole') : ''}${num(cartWhen(cartDays(last)), `ultima modifica · <span class="cart-a" data-cart-go="${last}">${esc(N[last].t)}</span>`)}</div>${groups.length > 1 ? `<div class="cart-bar" aria-hidden="true">${groups.map(([, n], i) => `<i class="cart-seg" style="--n:${n};--i:${i}"></i>`).join('')}</div><div class="cart-leg">${groups.map(([k, n], i) => `<span><i class="cart-seg" style="--i:${i}"></i>${n} ${esc(name(k, n))}</span>`).join('')}</div>` : ''}</div>`;
}
function cartRecent(id, b) {
  const dir = cartDir(id), depth = N[id].path.length, l = cartSort(cartFiles(dir), 'mod').slice(0, b.n || 4);
  return l.length ? `<div class="cart-rows">${l.map((x) => cartFileRow(x, 0, esc((N[x].path || []).slice(depth).join(' / ')))).join('')}</div>` : '<div class="cart-empty">Ancora nessun file qui dentro.</div>';
}
const cartTodos = (id) => { const set = new Set([...cartFiles(cartDir(id)), id]); return TODO.map((x, i) => [x, i]).filter(([x]) => set.has(x.from) && !N[x.from].gone); };
function cartTodo(id) {
  const l = cartTodos(id);
  return l.length ? `<div class="cart-rows">${l.map(([x, i]) => { const on = doneTodo.has(i), late = !on && x.due < TODAY; return `<div class="cart-row cart-todo" role="checkbox" aria-checked="${on}" tabindex="-1" style="--d:0" data-cart-todo="${i}"${on ? ' data-done' : ''}><i class="row-box"${on ? ' data-on' : ''}>${ic('check', 12)}</i><span class="cart-n">${esc(x.t)}</span><span class="cart-f"><span class="cart-a" data-cart-go="${x.from}">${esc(N[x.from].t)}</span></span><span class="cart-w${late ? ' late' : ''}">${dueLabel(x.due)}</span></div>`; }).join('')}</div>` : '<div class="cart-empty">Niente da fare, in questa cartella.</div>';
}
const cartStates = (id) => { const m = new Map(); for (const x of cartFiles(cartDir(id))) if (!N[x].view) { const s = N[x].s || ['Senza stato', 'gray']; if (!m.has(s[0])) m.set(s[0], [s[1], []]); m.get(s[0])[1].push(x); } return [...m].sort((a, b) => (a[0] === 'Senza stato') - (b[0] === 'Senza stato') || b[1][1].length - a[1][1].length); };
function cartStatus(id) {
  const g = cartStates(id);
  return g.length ? `<div class="cart-st"><div class="cart-bar" aria-hidden="true">${g.map(([, [c, l]]) => `<i class="cart-seg k-${c}" style="--n:${l.length}"></i>`).join('')}</div>${g.map(([t, [c, l]]) => `<div class="cart-st-row"><span class="opt st k-${c}">${esc(t)}</span><b>${l.length}</b><span class="cart-st-n">${l.map((x) => `<span class="cart-a" data-cart-go="${x}">${esc(N[x].t)}</span>`).join(', ')}</span></div>`).join('')}</div>` : '<div class="cart-empty">Qui dentro non ci sono note.</div>';
}
function cartInner(id, b) {
  const dir = cartDir(id), path = N[id].path;
  if (b.k === 'index') return !cartFiles(dir).length && !cartSubs(dir) ? '<div class="cart-empty">La cartella è ancora vuota: i file compariranno qui.</div>' : b.look === 'cards' ? cartCards(dir, path, b) : b.look === 'table' ? cartTable(dir, path, b) : `<div class="cart-rows">${cartList(dir, path, b, 0)}</div>`;
  return b.k === 'glance' ? cartGlance(id) : b.k === 'recent' ? cartRecent(id, b) : b.k === 'todo' ? cartTodo(id) : cartStatus(id);
}
const cartCount = (id, b) => { if (b.k === 'index') return cartFiles(cartDir(id)).length; if (b.k === 'todo') { const l = cartTodos(id), open = l.filter(([, i]) => !doneTodo.has(i)).length; return l.length ? `${open} di ${l.length}` : ''; } if (b.k === 'status') return cartFiles(cartDir(id)).filter((x) => !N[x].view).length || ''; return ''; };

/* —— lo strumento nella pagina: un'intestazione quieta (nome, numero, i comandi quando ci passi sopra) e il suo corpo —— */
function cartBlock(id, b, i) {
  const [, t, , icon] = cartKind(b.k);
  const looks = b.k === 'index' ? `${CART_LOOKS.map(([v, l, g]) => `<button type="button" tabindex="-1" data-cart-look="${v}" aria-pressed="${b.look === v}" aria-label="${l}" data-tip="${l}">${ic(g)}</button>`).join('')}<i class="cart-sep" aria-hidden="true"></i>` : '';
  return `<div class="blk cart-blk" data-t="cart" data-cart="${i}"><section class="cart" data-k="${b.k}" aria-label="${t}"><header class="cart-h"><span class="cart-t">${ic(icon, 14)}${t}</span><span class="cart-c">${cartCount(id, b)}</span><span class="cart-tools">${looks}<button type="button" tabindex="-1" data-cart-more aria-label="Opzioni: ${t}" aria-haspopup="menu" data-tip="Opzioni">${ic('more')}</button></span></header><div class="cart-b">${cartInner(id, b)}</div></section></div>`;
}
/* il testo della pagina: una nota come le altre (una pagina appena creata è vuota, e lo dice) */
function cartText(id) {
  const n = N[id], p = (n.p || []).filter(Boolean);
  return n.h || p.length ? `${n.h ? blk('h2', esc(n.h)) : ''}${p.map((x) => blk('p', x)).join('')}` : '<div class="blk" data-t="p"><div class="bc cart-ph">Scrivi qui: è una nota come le altre.</div></div>';
}
const cartHintOn = (id) => !N[id].fx.length && !N[id].fxHide && setGet('files.folder-page-hint') !== false;
function cartHint(id) {
  if (!cartHintOn(id)) return '';
  const n = cartFiles(cartDir(id)).length, name = N[id].path[N[id].path.length - 1];
  return `<div class="cart-hint" role="note">${ic('dir-page')}<span><b>${esc(name)}</b> ${n ? `contiene ${cartFilesN(n)}.` : 'è ancora vuota.'}</span><button type="button" tabindex="-1" class="cart-go" data-cart-add="index">${ic('plus', 14)}Indice dei file</button><button type="button" tabindex="-1" class="cart-alt" data-cart-menu aria-haspopup="menu">Altri strumenti${ic('caret-down', 12)}</button><button type="button" tabindex="-1" class="cart-x" data-cart-hide aria-label="Nascondi il consiglio" data-tip="Nascondi il consiglio">${ic('close', 14)}</button></div>`;
}
/* i link che restano quando un indice viene «fermato»: testo della nota, non si aggiornano più */
const cartFrozen = (b) => b.ids.filter((x) => N[x] && !N[x].gone).map((x) => blk('li', wl(x))).join('');
const cartBody = (id) => `${N[id].fx.map((b, i) => (b.k === 'frozen' ? cartFrozen(b) : cartBlock(id, b, i))).join('')}${cartHint(id)}`;
const cartTools = (id) => `<button type="button" tabindex="-1" data-cart-menu aria-haspopup="menu">${ic('dir-index', 14)}Strumenti della cartella</button><button type="button" tabindex="-1" data-cart-sub>${ic('plus', 14)}Nuova sottopagina</button>`;
/* com'è sul disco */
const cartMd = (id) => N[id].fx.map((b) => (b.k === 'frozen' ? b.ids.filter((x) => N[x] && !N[x].gone).map((x) => `- <span class="l">[[${esc(N[x].t)}]]</span>`).join('\n')
  : `<span class="c">\`\`\`cartella\n${[CART_MD[b.k], ...(b.k === 'index' ? [...(b.look === 'list' ? [] : [`aspetto: ${CART_LOOKS.find((x) => x[0] === b.look)[3]}`]), ...(b.sort === 'name' ? [] : [`ordine: ${CART_SORTS.find((x) => x[0] === b.sort)[2]}`]), ...(b.deep ? [] : ['sottocartelle: chiuse'])] : b.k === 'recent' ? [`quanti: ${b.n || 4}`] : [])].join('\n')}\n\`\`\`</span>`));

/* —— ridisegnare —— */
const cartPanes = (id) => PANES.filter((q) => q.active === id && q.kind === 'static' && !q.view);
function cartRedraw(id, o = {}) {
  for (const q of cartPanes(id)) {
    const top = q.scroll.scrollTop; staticBack(q); q.scroll.scrollTop = top;
    const el = o.show === undefined ? null : $(`.blk[data-cart="${o.show}"]`, q.scroll);
    if (el) { el.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' }); if (o.fresh) cartEnter(el); else { el.classList.add('fub-flash'); setTimeout(() => el.classList.remove('fub-flash'), 1200); } }
    q.fade(); setWords(q, false);
  }
  spy(); renderStack(true);
}
/* uno strumento che arriva: il riquadro sale, le sue righe lo seguono una dopo l'altra */
function cartEnter(el) { enter(el, 10); $$('.cart-row, .cart-card, .cart-tr, .cart-num, .cart-st-row', el).slice(0, 14).forEach((r, j) => enter(r, 5, 50 + j * 24)); }
/* una sua opzione cambia: si ridisegna solo il corpo, la pagina resta ferma sotto il puntatore */
function cartUpdate(id, i, animate) {
  const b = N[id].fx[i];
  for (const q of cartPanes(id)) {
    const el = $(`.blk[data-cart="${i}"]`, q.scroll); if (!el) continue;
    const body = $('.cart-b', el), h = cartInner(id, b); body.innerHTML = h; body._h = h; $('.cart-c', el).textContent = cartCount(id, b);
    $$('[data-cart-look]', el).forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.cartLook === b.look)));
    if (animate) $$('.cart-row, .cart-card, .cart-tr', body).slice(0, 14).forEach((r, j) => enter(r, 4, j * 18));
    q.fade();
  }
}
/* l'albero è cambiato (una nota nuova, un nome, una cosa fatta): gli strumenti in vista si rileggono */
function cartRefresh() {
  for (const el of document.querySelectorAll('.blk[data-cart]')) {
    const q = paneOf(el); if (!q || !isDirPage(q.active)) continue;
    const b = N[q.active].fx[Number(el.dataset.cart)], body = el.querySelector('.cart-b'); if (!b || b.k === 'frozen' || !body) continue;
    const h = cartInner(q.active, b); if (body._h === h) continue;
    if (body._h !== undefined || body.innerHTML !== h) body.innerHTML = h;
    body._h = h; el.querySelector('.cart-c').textContent = cartCount(q.active, b);
  }
}

/* —— i gesti —— */
function cartAdd(id, k) { const n = N[id]; n.fx.push({ k, ...(CART_DEF[k] || {}) }); cartRedraw(id, { show: n.fx.length - 1, fresh: true }); }
function cartRemove(id, i) {
  const go = () => { N[id].fx.splice(i, 1); cartRedraw(id); };
  const els = cartPanes(id).map((q) => $(`.blk[data-cart="${i}"]`, q.scroll)).filter(Boolean);
  if (reduced() || !els.length) return go();
  els.forEach((el, j) => { const a = tween(el, [{ opacity: 1, height: `${el.offsetHeight}px`, marginBottom: getComputedStyle(el).marginBottom }, { opacity: 0, height: '0px', marginBottom: '0px' }], 180, undefined, { fill: 'forwards' }); el.style.overflow = 'hidden'; if (!j) done(a, go); });
}
function cartMove(id, i, by) { const l = N[id].fx, j = i + by; if (j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; cartRedraw(id, { show: j }); }
function cartFreeze(id, i) {
  const b = N[id].fx[i], ids = cartSort(cartFiles(cartDir(id), !!b.deep), b.sort);
  N[id].fx[i] = { k: 'frozen', ids }; cartRedraw(id);
  toast(`L'indice è diventato un elenco di ${ids.length} link scritto nella nota: non si aggiorna più.`, { action: 'Annulla', run: () => { N[id].fx[i] = b; cartRedraw(id, { show: i }); }, valid: ((now) => () => N[id].fx[i] === now)(N[id].fx[i]) });
}
function cartMenu(id) {
  const n = N[id], hint = setGet('files.folder-page-hint') !== false;
  return [{ h: 'Strumenti della cartella' }, ...CART_KINDS.map(([k, t, d, i]) => { const at = n.fx.findIndex((b) => b.k === k); return { t, d, i, ...(at >= 0 ? { check: true } : {}), run: () => (at >= 0 ? cartRedraw(id, { show: at }) : cartAdd(id, k)) }; }),
    '-', { t: 'Consiglia gli strumenti', d: 'In fondo alle pagine senza indice', check: hint, keep: true, run: () => setPut('files.folder-page-hint', !hint) },
    { note: n.fx.some((b) => b.k !== 'frozen') ? 'Quelli col segno sono già nella pagina: un clic te li mostra.' : 'Sono blocchi della nota: stanno nel testo, e si tolgono come gli altri.' }];
}
function cartBlockMenu(id, i) {
  const l = N[id].fx, b = l[i], set = (o) => { Object.assign(b, o); cartUpdate(id, i, true); }, it = [];
  if (b.k === 'index') it.push({ h: 'Ordina per' }, ...CART_SORTS.map(([v, t]) => ({ t, check: b.sort === v, keep: true, run: () => set({ sort: v }) })), '-',
    ...(b.look === 'cards' ? [] : [{ t: b.look === 'table' ? 'Anche i file delle sottocartelle' : 'Sottocartelle aperte', check: !!b.deep, keep: true, run: () => set({ deep: !b.deep, shut: {}, open: {} }) }, '-']), { t: 'Ferma com\'è', d: 'Diventa un elenco di link, scritto nella nota', i: 'pin', run: () => cartFreeze(id, i) });
  if (b.k === 'recent') it.push({ h: 'Quanti file' }, ...[3, 4, 6].map((v) => ({ t: String(v), check: (b.n || 4) === v, keep: true, run: () => set({ n: v }) })), '-');
  if (l.length > 1) it.push({ t: 'Sposta su', i: 'caret-up', off: i === 0, run: () => cartMove(id, i, -1) }, { t: 'Sposta giù', i: 'caret-down', off: i === l.length - 1, run: () => cartMove(id, i, 1) }, '-');
  it.push( { t: 'Togli dalla pagina', i: 'trash', danger: true, run: () => cartRemove(id, i) });
  return it;
}
/* la pagina di una cartella che non ce l'ha: nasce vuota, col nome della cartella */
function cartCreate(key) {
  const d = findDir(key); if (!d || pageOfDir(key)) return;
  const id = `pagina${++S.untitled}`, path = key.split('/');
  N[id] = { t: d[0], e: '📁', w: 0, path, dir: path[0], dirPage: key, h: '', p: ['', ''], fx: [] }; d[3] = id;
  S.open[key] = true; show(id); renderSide(true);
  toast(`Creata <b>${esc(key)}/_index.md</b>: è la pagina della cartella, e si chiama come lei.`);
}
/* «Usa come pagina della cartella» (il comando c'è in Fub): la nota prende il nome della cartella, e non sta più tra i figli */
const cartCanAdopt = (id) => { const n = N[id]; return isNote(id) && !n.live && !n.dirPage && !n.kind && !n.date && !!(n.path && n.path.length) && !pageOfDir(dirKey(n.path)); };
function cartAdopt(id) {
  const n = N[id], key = dirKey(n.path), d = findDir(key), at = d ? d[2].indexOf(id) : -1; if (at < 0 || pageOfDir(key)) return;
  const was = n.t, hadFx = n.fx;
  const turn = (on) => { if (on) { d[2].splice(at, 1); d[3] = id; n.dirPage = key; n.fx = n.fx || []; } else { d[2].splice(at, 0, id); d.length = 3; delete n.dirPage; n.fx = hadFx; } retitle(id, on ? d[0] : was); for (const q of cartPanes(id)) staticBack(q); renderSide(true); renderStack(true); };
  turn(true);
  toast(`«${esc(was)}» è ora la pagina della cartella <b>${esc(d[0])}</b>: sul disco si chiama _index.md, e i link la seguono.`, { action: 'Annulla', run: () => turn(false), valid: () => n.dirPage === key && !n.gone });
}
function dirMenu(row, o) {
  const key = row.dataset.dir, pg = pageOfDir(key), path = key.split('/'); focusKey = row.dataset.k;
  openMenu(row, () => [pg ? { t: 'Apri la pagina della cartella', i: 'dir-page', run: () => show(pg) } : { t: 'Crea la pagina della cartella', d: `${key}/_index.md`, i: 'dir-page', run: () => cartCreate(key) },
    ...(pg ? [{ t: 'Apri accanto', i: 'panel-r', hint: 'Ctrl ↵', run: () => openBeside(pg) }] : []), '-',
    { t: 'Nuova nota qui', i: 'compose', run: () => newNote('', { path }) }, { t: 'Nuovo disegno qui', i: 'layers', run: () => svgNew({ path }) }, { t: 'Importa note qui…', i: 'import', run: () => dlgImport(key) }, { t: 'Esporta la cartella…', i: 'export', run: () => dlgExport(key) }, { t: S.open[key] ? 'Chiudi la cartella' : 'Apri la cartella', i: 'folder', run: () => { toggleDir(key); renderSide(true); } }], { ...o, mark: true, label: `Azioni per la cartella ${path[path.length - 1]}` });
}
app.addEventListener('click', (e) => {
  const t = e.target; if (!t.closest || inEditor(t)) return;
  const q = paneOf(t); if (!q || q.kind !== 'static' || q.view || !isDirPage(q.active)) return;
  const id = q.active, kb = e.detail === 0, blkOf = (el) => Number(el.closest('.blk[data-cart]').dataset.cart); let el;
  if ((el = t.closest('.fbar .ins'))) { openMenu(el, () => cartMenu(id), { keyboard: kb, label: 'Strumenti della cartella' }); return; }
  if ((el = t.closest('[data-cart-go]'))) { e.preventDefault(); const to = el.dataset.cartGo; if (e.altKey) peek(to, q); else if (e.ctrlKey || e.metaKey) openBeside(to, q); else show(to, { pane: q }); return; }
  if ((el = t.closest('[data-cart-reveal]'))) { reveal(el.dataset.cartReveal); return; }
  if ((el = t.closest('[data-cart-todo]'))) { const i = Number(el.dataset.cartTodo); if (TODO[i] && TODO[i].ob) { obTodoClick(i); return; } if (doneTodo.has(i)) doneTodo.delete(i); else doneTodo.add(i); renderSide(true); renderStack(true); deskRefresh(); return; }
  if ((el = t.closest('[data-cart-dir]'))) { const i = blkOf(el), b = N[id].fx[i], k = el.dataset.cartDir, m = b.deep ? (b.shut = b.shut || {}) : (b.open = b.open || {}); m[k] = !m[k]; cartUpdate(id, i, false); return; }
  if ((el = t.closest('[data-cart-look]'))) { const i = blkOf(el); if (N[id].fx[i].look !== el.dataset.cartLook) { N[id].fx[i].look = el.dataset.cartLook; cartUpdate(id, i, true); } return; }
  if ((el = t.closest('[data-cart-sort]'))) { const i = blkOf(el); N[id].fx[i].sort = el.dataset.cartSort; cartUpdate(id, i, false); return; }
  if ((el = t.closest('[data-cart-more]'))) { const i = blkOf(el); openMenu(el, () => cartBlockMenu(id, i), { keyboard: kb, label: el.getAttribute('aria-label') }); return; }
  if ((el = t.closest('[data-cart-add]'))) { cartAdd(id, el.dataset.cartAdd); return; }
  if ((el = t.closest('[data-cart-menu]'))) { openMenu(el, () => cartMenu(id), { keyboard: kb, label: 'Strumenti della cartella' }); return; }
  if (t.closest('[data-cart-hide]')) { N[id].fxHide = true; cartRedraw(id); toast('Consiglio nascosto in questa pagina. Gli strumenti restano in «Inserisci».', { action: 'Non consigliare più', run: () => setPut('files.folder-page-hint', false), valid: () => setGet('files.folder-page-hint') !== false }); return; }
  if (t.closest('[data-cart-sub]')) { const nid = newNote('', { path: N[id].path }); toast(`Sottopagina nuova nella cartella <b>${esc(N[id].t)}</b>.`, { action: 'Mostra', run: () => reveal(nid), valid: () => isNote(nid) }); }
});
