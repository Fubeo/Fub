/* ——— le impostazioni: il tema ———
   Ciò che si vede di Fub lo disegna un tema, e il tema si cambia. Qui stanno: le tavolozze dei temi d'esempio,
   ricavate da quella di Scrittoio; il montaggio (un foglio di regole, sotto quello delle regolazioni di chi usa
   Fub); l'anteprima, che prova un tema senza salvarlo; la galleria, gli strati, i frammenti CSS.
     · chiesto (thWant) è il tema scelto, o quello in anteprima; montato (SET.on) è quello che disegna davvero:
       se il tema chiesto non offre la luce in uso, monta Scrittoio, come fa l'app
     · SET.pre = { id } è l'anteprima: temporanea, mai in SETV. Se il tema non offre la luce salvata la finestra
       passa alla sua senza salvarla (thForced); «Annulla anteprima» riporta tema e luce alla scelta salvata.
       Finché c'è, in fondo a ogni pagina sta la fascia con «Applica tema» (thDock); uscendo dalle impostazioni
       l'anteprima cade da sé, come nell'app (thLeave)
     · le regole di un tema sono scritte solo per le luci che offre: è il foglio stesso a far tornare Scrittoio
   Un tema nuovo si aggiunge in SET_THEMES (settings-data.js); se ha forme sue, le sue regole stanno in thShape. */
const TH_NOTTE = 'com.acme.notte';

/* —— la tavolozza: i neutri di Scrittoio, letti dai suoi token, e ritinti a parità di chiarezza —— */
const TH_NAMES = {
  f: ['--page', '--bg', '--bg-hover', '--bg-active', '--sheet', '--sheet-2', '--bg-elev', '--chip', '--text', '--muted', '--border', '--border-strong', '--slip', '--ink-bg', '--ink-fg', '--graph-node'],
  e: ['--desk', '--sheet', '--tray', '--tray-2', '--ink', '--ink-2', '--muted', '--faint', '--line', '--line-2'],
  p: ['--p-bg', '--p-bar', '--p-sheet', '--p-tray', '--p-line', '--p-mute', '--p-ink'],
};
let TH_B = null;
/* fd, fn: la cornice di giorno e di notte · e1, e2: l'editor · pd, pn: la finestrina dell'anteprima · hd, hn: il suo contrasto alto */
function thBase() {
  if (TH_B) return TH_B;
  const read = (sel, names) => {
    for (const sh of document.styleSheets) { let rules; try { rules = sh.cssRules; } catch (e) { continue; }
      for (const r of rules) if (r.selectorText === sel && r.style.getPropertyValue(names[0])) return Object.fromEntries(names.map((n) => [n, r.style.getPropertyValue(n).trim()]).filter((x) => x[1])); }
    return {};
  };
  const hi = ['--p-line', '--p-mute'];
  return (TH_B = { fd: read(':root', TH_NAMES.f), fn: read(':root[data-theme="dark"]', TH_NAMES.f), e1: read('.win', TH_NAMES.e), e2: read('.win[data-light="notte"]', TH_NAMES.e),
    pd: read('.pw', TH_NAMES.p), pn: read('.pw[data-l="dark"]', TH_NAMES.p), hd: read('.pw[data-c="high"]', hi), hn: read('.pw[data-l="dark"][data-c="high"]', hi) });
}
function hexLch(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s)];
}
/* un colore di Scrittoio nel tema: stessa chiarezza, la tinta del tema, il colore di serie per k più m */
function thHex(p, hex) { const memo = p.memo || (p.memo = {}); if (!memo[hex]) { const [L, C] = hexLch(hex); memo[hex] = oklchHex(L, C * p.k + p.m, p.h); } return memo[hex]; }
const thMap = (T, v) => T.pal ? String(v).replace(/#[0-9a-f]{6}\b/gi, (x) => thHex(T.pal, x.toLowerCase())) : v;
const thDecl = (T, o) => Object.entries(o).map(([n, v]) => `${n}:${thMap(T, v)};`).join('');

/* —— chi disegna —— */
const thOf = (id) => SET_THEMES.find((t) => t.id === id) || SET_THEMES[0];
const thWant = () => thOf(SET.pre ? SET.pre.id : setGet('appearance.theme-id'));
const thFor = (T, light) => T.lights.includes(light) ? T : SET_THEMES[0];
const thLight = () => isDark() ? 'dark' : 'light';
const thSaved = () => { const s = setGet('appearance.theme'); return s === 'system' ? (sysDark() ? 'dark' : 'light') : s; };
const thOn = () => thFor(thWant(), thLight());
const thForced = () => !!SET.pre && thLight() !== thSaved();
const thShown = (it) => !it.theme || it.theme === SET.on;
const thLuce = (l) => l === 'dark' ? 'scura' : 'chiara';
const thHue = (T) => T.pal ? T.pal.a : 160;   /* la tinta d'accento del tema: vale finché chi usa Fub non ne sceglie una */
const thBg = (light) => thMap(thFor(thWant(), light), thBase()[light === 'dark' ? 'fn' : 'fd']['--bg'] || (light === 'dark' ? '#08110b' : '#e7efe9'));

/* —— il foglio di regole —— */
const thFr = (t, n) => `--accent:${t.accent};--accent-soft:${t.soft};--accent-wash:${t.wash};--accent-contrast:${t.contrast};--ink-accent:${t.ink};--sel:${hexA(t.accent, n ? 0.15 : 0.1)};--block:${hexA(t.accent, n ? 0.06 : 0.045)};--guide:${hexA(t.accent, n ? 0.2 : 0.16)};`;
const thEd = (t, n) => `--acc:${t.edAcc};--acc-ink:${t.edInk};--acc-wash:${t.edWash};--acc-soft:${hexA(t.edAcc, n ? 0.13 : 0.1)};--sel:${hexA(t.edAcc, n ? 0.17 : 0.13)};`;
/* quattro gruppi di token: la cornice di giorno e di notte, l'editor di giorno e di notte */
const thFour = (fd, fn, e1, e2) => (fd ? `:root:root{${fd}}` : '') + (fn ? `@media (prefers-color-scheme: dark){:root:root:not([data-theme="light"]){${fn}}}:root:root[data-theme="dark"]{${fn}}` : '') + (e1 ? `.win.win{${e1}}` : '') + (e2 ? `.win.win[data-light="notte"]{${e2}}` : '');
/* una regola del tema, valida solo nelle luci che il tema offre */
function thScope(T, sels, body) {
  const d = T.lights.includes('light'), n = T.lights.includes('dark'), on = (pre) => `${sels.map((s) => `${pre} ${s}`).join(',')}{${body}}`;
  return d && n ? on(':root') : n ? `@media (prefers-color-scheme: dark){${on(':root:not([data-theme="light"])')}}${on(':root[data-theme="dark"]')}` : `@media (prefers-color-scheme: light){${on(':root:not([data-theme="dark"])')}}${on(':root[data-theme="light"]')}`;
}
/* le forme di un tema, e le voci che dichiara. Notte: il filo attorno ai fogli, il raggio degli angoli, la trama della scrivania */
function thShape(T) {
  if (T.id !== TH_NOTTE) return { tok: '', rules: '' };
  const g = (n) => setGet(`${TH_NOTTE}:${n}`), r = g('raggio'), big = g('trama') === 'grossa', step = big ? 22 : 13;
  const dot = hexA(thMap(T, thBase().fn['--border-strong'] || '#3f4b43'), 0.95);
  return {
    tok: g('bordi') ? '--shadow-sheet:0 0 0 1px var(--border-strong);--shadow-tongue:0 0 0 1px var(--border-strong);--sheet-ring:var(--border-strong);--raise-ring:var(--border-strong);' : '',
    rules: thScope(T, ['.pane::before', '.sheet-view.lev-in', '.sheet-view.lev-out', '.sheet-view.lev-ghost', '.pane-drop > .row'], `border-radius:calc(var(--tl, 12px) * ${+(r / 12).toFixed(4)}) ${r}px ${r}px ${r}px`)
      + thScope(T, ['.pane-ghost'], `border-radius:${r}px`)
      + thScope(T, ['.app'], `background-image:radial-gradient(circle, ${dot} ${big ? 1.3 : 0.8}px, transparent ${big ? 1.9 : 1.3}px);background-size:${step}px ${step}px`),
  };
}
function thCss() {
  const T = thWant(); if (!T.pal) return '';
  const B = thBase(), A = tintOf(T.pal.a), day = T.lights.includes('light'), night = T.lights.includes('dark'), S = thShape(T);
  const ov = (o, a, b) => { const x = thMap(T, o['--text'] || '#17221b'); return `--overlay-hover:${hexA(x, a)};--overlay-active:${hexA(x, b)};`; };
  return thFour(day ? thDecl(T, B.fd) + ov(B.fd, 0.05, 0.09) + thFr(A.day) + S.tok : '', night ? thDecl(T, B.fn) + ov(B.fn, 0.07, 0.12) + thFr(A.night, 1) + S.tok : '',
    day ? thDecl(T, B.e1) + thEd(A.day) : '', night ? thDecl(T, B.e2) + thEd(A.night, 1) : '') + S.rules;
}
/* il foglio del tema sta prima di quello delle regolazioni (#set-live): a parità di forza, vince chi usa Fub */
function thMount(quiet) {
  let st = $('#set-theme'); if (!st) { st = document.createElement('style'); st.id = 'set-theme'; const live = $('#set-live'); if (live) live.before(st); else document.body.append(st); }
  const css = thCss(); if (st.textContent !== css) st.textContent = css;
  setLive(true); thSync();
  if (!quiet) themeWatch.forEach((f) => f());
}
/* chi è montato adesso; vero se è cambiato */
function thSync() {
  const on = thOn().id, ch = on !== SET.on; SET.on = on;
  const h = settingsRoot && $('[data-th-head]', settingsRoot); if (h) h.textContent = `Tema · ${thOf(on).name}`;
  return ch;
}
/* i colori della finestrina per un tema: null per Scrittoio, che ha i suoi negli stili */
function thPw(T, dark, high) {
  if (!T.pal) return null;
  const B = thBase(); return Object.fromEntries(Object.entries({ ...(dark ? B.pn : B.pd), ...(high ? (dark ? B.hn : B.hd) : {}) }).map(([n, v]) => [n, thMap(T, v)]));
}
function thSw(T, light) {
  const B = thBase()[light === 'dark' ? 'fn' : 'fd'], hue = setGet('appearance.accent'), a = tintOf(hue === 160 ? thHue(T) : hue)[light === 'dark' ? 'night' : 'day'].accent;
  return `<span class="th-sw" aria-hidden="true">${[thMap(T, B['--bg']), thMap(T, B['--sheet']), a].map((c) => `<i style="background:${c}"></i>`).join('')}</span>`;
}

/* —— l'anteprima: si prova, poi si applica o si annulla —— */
const thSwap = (fn) => { if (document.startViewTransition && !reduced()) document.startViewTransition(fn); else fn(); };
/* porta la finestra a ciò che lo stato chiede: prima la luce, se il tema non offre quella salvata, poi il tema */
function thGo(el) {
  const s = setGet('appearance.theme'), base = thSaved(), W = thWant(), to = SET.pre && !W.lights.includes(base) ? W.lights[0] : base;
  const put = () => {
    if (to !== base) { root.dataset.theme = to; paintLight(to); } else if (s === 'system') lightAuto(); else if (root.dataset.theme !== s) { root.dataset.theme = s; paintLight(s); }
    thMount(); setRedraw();
  };
  if (to !== thLight()) { light(to, el, put); setRedraw(); } else thSwap(put);
}
function thPick(id, el) {
  const saved = setGet('appearance.theme-id');
  if (id === (SET.pre ? SET.pre.id : saved)) return;
  SET.pre = id === saved ? null : { id }; thGo(el);
}
function thCancel(el) { if (!SET.pre) return; SET.pre = null; thGo(el); }
/* «Applica tema» salva il tema; la luce la salva soltanto se il tema non offre quella scelta */
function thApply() {
  const p = SET.pre; if (!p) return; const T = thOf(p.id), cur = thLight();
  SET.pre = null; setPut('appearance.theme-id', p.id, { quiet: true, bulk: true });
  const to = !T.lights.includes(cur) ? T.lights[0] : cur !== thSaved() ? cur : '';
  if (to) writeLight(to);
  thMount(); setRedraw();
  if (to) toast(`«${esc(T.name)}» offre soltanto la luce ${thLuce(to)}: «Luce» ora è «${to === 'dark' ? 'Scuro' : 'Chiaro'}».`);
}

/* la fascia dell'anteprima: sta in fondo alle impostazioni, su ogni pagina, finché l'anteprima è attiva */
function thDock() {
  if (!settingsRoot) return;
  let d = $('.th-dock', settingsRoot); if (!d) { d = document.createElement('div'); d.className = 'th-dock'; $('.set-frame', settingsRoot).append(d); }
  const pre = SET.pre && thOf(SET.pre.id);
  d.innerHTML = pre ? `${thSw(pre, thLight())}<span role="status">Anteprima attiva: ${esc(pre.name)}. La scelta salvata non è cambiata.</span><span class="th-bar-b"><button type="button" class="set-btn" data-th-cancel>Annulla anteprima</button><button type="button" class="set-btn prim" data-th-apply>Applica tema</button></span>` : '';
  d.hidden = !pre;
}
/* uscendo dalle impostazioni le anteprime cadono: così fa l'app (panels/settings.ts, close e changeTab) */
function thLeave() {
  const s = SET.snip; if (s.pre) { s.pre = null; s.draft = null; s.msg = ''; s.bad = false; }
  if (!SET.pre) return; const n = thOf(SET.pre.id).name;
  SET.pre = null; thGo(); toast(`Anteprima di «${esc(n)}» annullata: sei uscito dalle impostazioni.`);
}

/* —— la galleria —— */
function thGalleryHTML(it) {
  const saved = setGet(it.k), pre = SET.pre && SET.pre.id, cur = pre || saved, W = thOf(cur), on = thOn(), light = thLight();
  const card = (T) => {
    /* col ripiego il tema scelto non è quello che disegna: i due cartellini lo dicono */
    const back = on.id !== W.id, st = T.id === pre ? 'Anteprima' : back && T.id === on.id ? 'Ripiego' : T.id === saved ? (back && !pre ? 'Scelto' : 'In uso') : '';
    return `<button type="button" class="th-card" role="radio" aria-checked="${T.id === cur}" tabindex="${T.id === cur ? 0 : -1}" data-th="${T.id}"><span class="set-fig"><span class="set-art fg-win" data-ft="${T.id}">${T.lights.map(() => pwHTML()).join('')}</span></span>`
      + `<span class="th-name"><b>${esc(T.name)}</b>${st ? `<i class="th-flag${T.id === pre ? ' pre' : st === 'Ripiego' ? ' back' : ''}">${st}</i>` : ''}</span><small>${esc(T.d)}</small><span class="th-tags"><span class="th-tr"><span>${SET_TRUST[T.trust]}</span>${T.demo ? '<i class="demo">esempio</i>' : ''}</span><span class="th-li" role="img" aria-label="Luci: ${T.lights.map((l) => SET_LIGHTS[l]).join(' e ')}" data-tip="Luci: ${T.lights.map((l) => SET_LIGHTS[l]).join(' e ')}">${['light', 'dark'].filter((l) => T.lights.includes(l)).map((l) => ic(l === 'light' ? 'sun' : 'moon', 13)).join('')}</span></span></button>`;
  };
  const miss = on.id !== W.id ? `<div class="th-bar warn">${ic('bell', 14)}<span role="status">${esc(W.name)} non offre la luce ${thLuce(light)}: finché la luce è questa, Fub disegna ${esc(on.name)}.</span><span class="th-bar-b"><button type="button" class="set-btn" data-th-light="${W.lights[0]}">Passa alla luce ${thLuce(W.lights[0])}</button></span></div>` : '';
  const say = 'Nel simulatore non si installa nulla: i temi sono i tre che vedi.';
  const dev = setGet('developer.mode')
    ? `<div class="set-acts">${[['folder', 'Installa da cartella…'], ['link', 'Collega una cartella…'], ['grid', 'Tutti i componenti']].map(([i, t]) => `<button type="button" class="set-btn" data-set-say="${say}">${ic(i, 14)}${t}</button>`).join('')}</div>`
    : `<p class="th-note">La modalità sviluppatore è spenta: accendila nel gruppo «Sviluppo» per installare da una cartella. <button type="button" class="set-from" data-set-jump="developer.mode">Sviluppo${ic('caret-right', 12)}</button></p>`;
  return `<div class="th-grid" role="radiogroup" aria-label="${esc(it.t)}">${SET_THEMES.map(card).join('')}</div>${miss}<p class="th-note">Seppia e Notte sono temi d'esempio di questo simulatore: oggi Fub porta il solo Scrittoio.</p>${dev}`;
}

/* —— gli strati: chi disegna che cosa, e dove si regola —— */
function thLayersHTML() {
  const on = thOn(), n = {}; for (const k in SETV) if (thShown(SET_IX[k])) n[SET_IX[k].page] = (n[SET_IX[k].page] || 0) + 1;
  const chip = (id) => `<button type="button" class="set-chip go" data-set-page="${id}">${ic(SET_PAGES[id].ico, 12)}${esc(SET_PAGES[id].t)}${n[id] ? `<i class="n">${n[id]}</i>` : ''}</button>`;
  const sn = snipDoc(setGet('appearance.css-snippets')).snippets.filter((x) => x.enabled).length;
  const row = (num, t, d, extra, cur) => `<li${cur ? ' data-on' : ''}><span class="th-n" aria-hidden="true">${num}</span><span class="th-l-t"><b>${t}</b><small>${d}</small></span>${extra ? `<span class="th-l-c">${extra}</span>` : ''}</li>`;
  return `<ol class="th-layers" reversed>`
    + row(4, 'I tuoi frammenti CSS', `Ritocchi scritti a mano, in cima a tutto. ${sn ? (sn === 1 ? 'Uno attivo.' : sn + ' attivi.') : 'Nessuno attivo.'}`, `<button type="button" class="set-chip go" data-set-jump="appearance.css-snippets">${ic('code', 12)}Frammenti CSS</button>`)
    + row(3, 'Le tue regolazioni', 'Luce, accento, caratteri, spazio. Stanno sopra il tema, e restano quando lo cambi.', ['colore', 'testo', 'spazio'].map(chip).join(''))
    + row(2, `Il tema: ${esc(on.name)}`, 'Colori, superfici e forme. È la parte che si sostituisce, qui sopra.', thSw(on, thLight()), true)
    + row(1, 'Fub', 'La struttura: pannelli, fogli, comandi. Un tema non la tocca.', chip('finestra')) + `</ol>`;
}
/* in testa alle pagine che regolano il tema: quale tema si sta regolando */
function thStripHTML() {
  const W = thWant(), on = thOn(), pre = !!SET.pre;
  const t = on.id !== W.id ? `<b>${esc(W.name)}</b> non offre la luce ${thLuce(thLight())}: ora disegna <b>${esc(on.name)}</b>.` : pre ? `Stai provando <b>${esc(on.name)}</b>. Ciò che regoli qui vale con qualunque tema.` : `Regoli sopra il tema <b>${esc(on.name)}</b>: ciò che scegli qui resta anche se lo cambi.`;
  return `<div class="th-strip">${thSw(on, thLight())}<span>${t}</span><button type="button" class="set-from" data-set-page="temi">Cambia tema${ic('caret-right', 12)}</button></div>`;
}

/* —— i frammenti CSS: un documento JSON, con l'anteprima e il salvataggio (forma e rifiuti di theme/snippets.ts) —— */
const SNIP_K = 'appearance.css-snippets';
const SNIP_EX = JSON.stringify({ version: 1, snippets: [{ id: 'note-larghe', css: '.fub-note--wide { max-width: 80ch; }', enabled: true }, { id: 'titoli-sobri', css: '.fub-note--minimal h1 { font-weight: 500; }', enabled: false }] }, null, 2);
function snipRead(text) {
  let v; try { v = JSON.parse(text); } catch (e) { throw new Error('il testo non è un JSON valido'); }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('il documento dei frammenti deve essere un oggetto');
  if (v.version !== 1) throw new Error('versione del documento dei frammenti non supportata');
  if (!Array.isArray(v.snippets) || v.snippets.length > 32) throw new Error('l\'elenco dei frammenti non è valido (al più 32)');
  const ids = new Set(), out = [];
  for (const s of v.snippets) {
    if (!s || typeof s !== 'object' || Array.isArray(s)) throw new Error('un frammento non è valido');
    if (typeof s.id !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(s.id) || ids.has(s.id)) throw new Error('l\'id di un frammento non è valido o è ripetuto');
    if (typeof s.css !== 'string' || typeof s.enabled !== 'boolean') throw new Error(`il frammento ${s.id} non è valido: servono css (testo) ed enabled (vero o falso)`);
    if (/@import|url\(/i.test(s.css)) throw new Error(`${s.id}: nessuna rete o importazione CSS`);
    ids.add(s.id); out.push({ id: s.id, css: s.css, enabled: s.enabled });
  }
  return { version: 1, snippets: out };
}
const snipDoc = (text) => { try { return snipRead(text); } catch (e) { return { version: 1, snippets: [] }; } };
const snipText = (doc) => doc.snippets.length ? JSON.stringify(doc, null, 2) : JSON.stringify(doc);
function thSnipHTML(it) {
  const s = SET.snip, doc = snipDoc(s.pre || setGet(it.k)), text = s.draft != null ? s.draft : snipText(doc);
  const msg = s.msg || (s.pre ? 'Anteprima attiva. Salva o annulla prima di lasciare le impostazioni.' : 'Fiducia: utente locale. L\'anteprima non viene mai salvata da sola.');
  const rows = doc.snippets.map((x) => `<li${x.enabled ? ' data-on' : ''}><span><code>${esc(x.id)}</code> · ${x.enabled ? 'attivo' : 'spento'} · fiducia: utente locale</span>${x.enabled ? `<button type="button" class="set-btn quiet" data-snip="off" data-id="${esc(x.id)}">Spegni ${esc(x.id)}</button>` : ''}</li>`).join('');
  return `<div class="th-snip"><textarea class="set-in mono" rows="7" data-snip-text spellcheck="false" autocomplete="off" aria-label="${esc(it.t)}">${esc(text)}</textarea>`
    + `<div class="set-acts"><button type="button" class="set-btn" data-snip="preview">Anteprima del CSS sanitizzato</button><button type="button" class="set-btn" data-snip="cancel"${s.pre ? '' : ' disabled'}>Annulla l'anteprima</button><button type="button" class="set-btn" data-snip="save">Salva il CSS sanitizzato</button><button type="button" class="set-btn quiet" data-snip="example" data-tip="Un esempio di questo simulatore, da provare">Metti un esempio</button></div>`
    + `<p class="th-snip-st" role="status"${s.bad ? ' data-bad' : ''}>${esc(msg)}</p>${rows ? `<ul class="th-snip-l">${rows}</ul>` : ''}<p class="th-note">Nel simulatore i frammenti si provano e si salvano, ma non dipingono: i loro agganci sono quelli dell'app.</p></div>`;
}
function thSnip(act, b) {
  const s = SET.snip, area = $('textarea', b.closest('.th-snip')), say = (m, bad) => { s.msg = m || ''; s.bad = !!bad; };
  const off = (text) => { const d = snipDoc(text); d.snippets.forEach((x) => { if (x.id === b.dataset.id) x.enabled = false; }); return JSON.stringify(d); };
  if (act === 'example') { s.draft = SNIP_EX; say(); }
  else if (act === 'cancel') { s.pre = null; s.draft = null; say('Anteprima annullata; ripristinato il CSS salvato.'); }
  else if (act === 'off') { setPut(SNIP_K, off(setGet(SNIP_K)), { bulk: true }); if (s.pre) s.pre = off(s.pre); s.draft = null; say(); }
  else {
    let doc = null; try { doc = snipRead(area.value); } catch (e) { s.draft = area.value; say(`${act === 'save' ? 'CSS non salvato' : 'CSS rifiutato'}: ${e.message}`, true); }
    if (doc && act === 'preview') { s.pre = JSON.stringify(doc); s.draft = null; say(); }
    else if (doc) { s.pre = null; s.draft = null; setPut(SNIP_K, JSON.stringify(doc), { bulk: true }); say(); }
  }
  setRedraw();
}

/* una voce del tema che non sta in una riga: a tutta sezione nella sua pagina, in breve altrove (ricerca, «Solo modificate») */
function thItemHTML(it, lay, at, undo) {
  if (lay === 'bare') return `<div class="set-item block bare k-${it.kind}" ${at}><div class="set-c">${it.kind === 'theme' ? thGalleryHTML(it) : thSnipHTML(it)}</div></div>`;
  return `<div class="set-item k-${it.kind}" ${at}><div class="set-l"><div class="set-t"><b>${esc(it.t)}</b>${undo()}</div><small>${setMd(it.d)}</small></div><div class="set-c row"><span class="set-val">${esc(setLabel(it, setGet(it.k)))}</span><button type="button" class="set-btn" data-set-jump="${esc(it.k)}">${ic('layers', 14)}Apri in Temi</button></div></div>`;
}
