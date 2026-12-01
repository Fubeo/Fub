/* ——— le impostazioni: la pagina ———
   Una scheda come le altre, a tutto foglio. A sinistra le sezioni, con la ricerca; al centro le voci, ognuna col
   controllo che le somiglia (card con figura, scelte brevi, interruttori a tessera, corse, elenchi); a destra
   l'anteprima, che resta sott'occhio mentre la pagina scorre.
     · l'inventario delle voci sta in settings-data.js, l'anteprima in settings-preview.js, il tema (galleria,
       anteprima, strati, frammenti) in settings-themes.js, gli stili in settings.css
     · SETV tiene soltanto i valori diversi dal predefinito: «modificata» vuol dire «sta in SETV»
     · setPut(k, v) è l'unica porta: scrive, applica alla finestra vera ciò che la finestra sa fare (SET_FX),
       ridipinge la voce, i conteggi e l'anteprima
   Una voce nuova si aggiunge in settings-data.js; se deve valere sulla finestra vera, le si dà una riga in SET_FX. */
/* i tasti che non sono comandi: valgono dove stanno, e non si cambiano */
const KEYS_FIXED = [['Ctrl ↵', 'su una nota: la apre accanto'], ['F2', 'nell\'albero: rinomina'], ['Canc', 'nell\'albero: sposta nel cestino'], ['Esc', 'chiude ciò che è aperto, dal più vicino']];
/* ciò che il lanciatore ricorda con «?»: i comandi che qui si eseguono, con la combinazione che hanno adesso */
const KEYS_SAY = { 'shell.switcher': 'cerca una nota o un\'impostazione, o esegue un comando', 'shell.pane.split.right': 'divide il foglio in due, o lo riunisce', 'shell.pane.back': 'indietro, nel foglio a fuoco', 'shell.pane.forward': 'avanti, nel foglio a fuoco', 'shell.doc.save': 'salva (si salva anche da solo)', 'shell.settings': 'apre le impostazioni' };
const shortNow = () => [...Object.entries(KEYS_SAY).filter(([id]) => kbTip(id)).map(([id, d]) => [kbTip(id), d]), ...KEYS_FIXED];

let settingsRoot = null;
const SET = { page: 'temi', pre: null, on: 'fub.serie', snip: { draft: null, pre: null, msg: '', bad: false }, q: '', kq: '', glide: null, knob: null, comp: null, hue: false, mod: [], prof: 'Predefinito', profs: { Predefinito: null }, extra: {}, drag: null, hoverT: 0, raf: 0 };
const SETV = {};
const SET_IX = {};
for (const [id, pg] of Object.entries(SET_PAGES)) for (const s of pg.secs) for (const it of s.items) SET_IX[it.k] = Object.assign(it, { page: id });
for (const c of SET_COMPS) for (const it of c.items) SET_IX[it.k] = Object.assign(it, { page: 'componenti', comp: c.id });
const SET_ON = Object.fromEntries(SET_COMPS.map((c) => [c.id, c.on]));
const SET_CONSENT = Object.fromEntries(SET_COMPS.filter((c) => c.consent).map((c) => [c.id, c.consent]));

/* —— i valori —— */
const setGet = (k) => k in SETV ? SETV[k] : SET_IX[k].def;
const setEff = (k) => PV.try && PV.try[0] === k ? PV.try[1] : setGet(k);
root.dataset.keys = setGet('chrome.keys'); root.dataset.tabs = setGet('chrome.tabs');
const setSame = (a, b) => Array.isArray(a) ? Array.isArray(b) && a.join('\n') === b.join('\n') : a === b;
const setMod = (k) => k in SETV;
const setOff = (it) => !!it.dep && setGet(it.dep[0]) !== it.dep[1];
const setFmt = (it, v) => it.fmt ? it.fmt(v) : knobFmt({}, v * (it.scale || 1)) + (it.unit || '');
const setMd = (d) => esc(d).replace(/`([^`]+)`/g, '<code>$1</code>');
const setNorm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const setName = (it, x) => (it.names && it.names[x]) || (it.choices && (it.choices.find((c) => c[0] === x) || [])[1]) || x;
const setItems = (page) => Object.values(SET_IX).filter((it) => it.page === page);
const setElsOf = (k) => settingsRoot ? $$('.set-item', settingsRoot).filter((el) => el.dataset.k === k) : [];
function setLabel(it, v) {
  if (it.kind === 'tog') return v ? 'Acceso' : 'Spento';
  if (it.kind === 'hue') { const h = SET_HUES.find((x) => x[0] === v); return h ? (v === 160 && thHue(thOn()) !== 160 ? 'Del tema' : h[1]) : `Su misura, ${v}°`; }
  if (it.kind === 'range') return setFmt(it, v);
  if (it.kind === 'key') return kbTip(it.cmd) || 'nessuna';
  if (it.kind === 'list') { const s = v.map((x) => setName(it, x)).join(', '); return !v.length ? 'nessuna voce' : s.length <= 46 ? s : `${v.length} voci`; }
  if (it.kind === 'text') return v || it.empty || 'vuoto';
  if (it.kind === 'theme') return thOf(v).name;
  if (it.kind === 'snip') { const l = snipDoc(v).snippets, on = l.filter((x) => x.enabled).length; return !l.length ? 'nessun frammento' : `${l.length === 1 ? 'un frammento' : l.length + ' frammenti'}, ${on === 1 ? 'uno attivo' : on ? on + ' attivi' : 'nessuno attivo'}`; }
  const o = (it.opts || []).find((x) => x[0] === v); return o ? o[1] : String(v);
}
function setValid(it, v) {
  if (it.kind === 'tog') return typeof v === 'boolean';
  if (it.kind === 'range') return typeof v === 'number' && v >= it.min && v <= it.max;
  if (it.kind === 'hue') return Number.isInteger(v) && v >= 0 && v < 360;
  if (it.kind === 'list') return Array.isArray(v) && v.every((x) => typeof x === 'string');
  if (it.kind === 'text') return typeof v === 'string';
  if (it.kind === 'snip') { try { snipRead(v); return true; } catch (e) { return false; } }
  return !!it.opts && it.opts.some((o) => o[0] === v);
}

/* —— ciò che vale sulla finestra vera ——
   Colore, contrasto, caratteri e passo della pagina diventano regole in fondo al documento, sopra i token della
   cornice e dell'editor, e sopra il foglio del tema (settings-themes.js). Ai valori di serie non si scrive nessuna
   regola: resta ciò che disegna il tema. Il contrasto alto prende la tinta del tema che vale in ciascuna luce. */
const SET_HIGH = { fd: '--border:#8d9a91;--border-strong:#5f6b63;--muted:#2f3a33;', fn: '--border:#55625a;--border-strong:#7d8a82;--muted:#cdd5d0;', ed: '--line:#aab6ad;--line-2:#8d9a91;--muted:#3a463f;', en: '--line:#46524a;--line-2:#5d6a62;--muted:#c3ccc6;' };
function setLive(quiet) {
  let st = $('#set-live'); if (!st) { st = document.createElement('style'); st.id = 'set-live'; document.body.append(st); }
  const g = setGet, hue = g('appearance.accent'), T = hue === 160 ? null : tintOf(hue), con = g('appearance.contrast'), four = thFour, fr = thFr, ed = thEd;
  const W = thWant(), D = thFor(W, 'light'), N = thFor(W, 'dark'), H = { fd: thMap(D, SET_HIGH.fd), fn: thMap(N, SET_HIGH.fn), ed: thMap(D, SET_HIGH.ed), en: thMap(N, SET_HIGH.en) };
  let fd = '', fn = '', e1 = '', e2 = '';
  if (T) { fd += fr(T.day); fn += fr(T.night, 1); e1 += ed(T.day); e2 += ed(T.night, 1); }
  if (con === 'high') { fd += H.fd; fn += H.fn; e1 += H.ed; e2 += H.en; }
  for (const [k, kind, frame, editor] of [['appearance.font', 'read', '--font-reading', '--f-read'], ['appearance.font-ui', 'ui', '--font-ui', '--f-ui'], ['appearance.font-mono', 'mono', '--font-mono', '--f-mono']]) if (setMod(k)) { const f = setFont(g(k), kind); fd += `${frame}:${f};`; e1 += `${editor}:${f};`; }
  if (setMod('appearance.body')) e1 += `--read:${g('appearance.body')}px;`;
  if (setMod('appearance.line-height')) e1 += `--read-lh:${g('appearance.line-height')};`;
  let css = four(fd, fn, e1, e2);
  if (con === 'system') css += `@media (prefers-contrast: more){${four(H.fd, H.fn, H.ed, H.en)}}`;
  if (setMod('appearance.measure')) css += `.win.win:not([data-wide="on"]) .page{max-width:calc(${g('appearance.measure')}ch + 200px)}`;
  if (st.textContent !== css) { st.textContent = css; if (!quiet) themeWatch.forEach((f) => f()); }
}
const SET_FX = {
  'appearance.theme': (v, el) => { if (v === 'system') lightAuto(); else if (v === (isDark() ? 'dark' : 'light')) writeLight(v); else light(v, el); },
  /* il tema scelto da fuori della galleria (un profilo, «Azzera»): l'anteprima cade, e si monta quello */
  'appearance.theme-id': (v, el) => { SET.pre = null; thGo(el); },
  'appearance.motion': (v) => { const m = v === 'reduced' ? 'ridotto' : 'pieno'; setPref('motion', m); edOpt('motion', m); },
  'editor.toolbar': (v) => { win.dataset.toolbar = v; },
  'editor.hints': (v) => { win.dataset.hints = v ? 'on' : 'off'; },
  'files.folder-page-hint': () => { for (const q of PANES) if (isDirPage(q.active)) cartRedraw(q.active); },   /* il consiglio in fondo alle pagine di cartella (cartella.js) */
  'chrome.tabs': (v) => { root.dataset.tabs = v; PANES.forEach((p) => { delete p.pills; }); drawHeads(); },   /* le pillole: al clic sul numero, o sempre in vista (tabs.js, tabs.css) */
  'chrome.keys': (v) => { root.dataset.keys = v; },
  'panes.link': () => { LK_OFF.clear(); drawHeads(); },   /* la catena e i riquadri legati da sé (legato.js) */
  'files.resume-note': (v) => { if (!v) PANES.forEach(rpPillOff); },
  'files.read-progress': () => drawHeads(),   /* le righe di tasti in fondo alle tavole: «min» le toglie (switcher.css, overlays.css) */
  /* i blocchi li accende l'editor, dal suo menu della pagina: se non risponde, la voce torna com'era */
  'editor.blocks': (v) => {
    const now = () => win.dataset.blocks === 'on'; if (now() === v) return;
    if (!edMenu('#page-menu', 'Blocchi: maniglie e selezione') || now() !== v) { toast('I blocchi si accendono dal menu della nota viva: aprila in un foglio e riprova.'); setTimeout(() => setPut('editor.blocks', now(), { quiet: true }), 0); }
  },
};
for (const k of ['appearance.accent', 'appearance.contrast', 'appearance.font', 'appearance.font-ui', 'appearance.font-mono', 'appearance.body', 'appearance.line-height', 'appearance.measure']) SET_FX[k] = () => setLive();
for (const n of ['bordi', 'raggio', 'trama']) SET_FX[`${TH_NOTTE}:${n}`] = () => thMount();   /* le voci che Notte dichiara */

/* o: { quiet: non tocca la finestra (la scelta viene da lì) · el: da dove parte la scena · from: il controllo che ha già l'aspetto giusto · bulk: si ridisegna dopo, tutto insieme } */
function setPut(k, v, o = {}) {
  const it = SET_IX[k]; if (!it || setSame(setGet(k), v)) return;
  if (setSame(v, it.def)) delete SETV[k]; else SETV[k] = v;
  if (!o.quiet && SET_FX[k]) SET_FX[k](v, o.el);
  if (settingsRoot && !o.bulk) { setPaintItem(k, o.from); setMarks(); pvFigs(); pvPaint(); }
}
const settingsSync = (k, v) => setPut(k, v, { quiet: true });
/* ciò che si è cambiato altrove (il bottone della luce, la palette, il menu dell'editor) torna qui */
function setPull() {
  if (!thForced()) settingsSync('appearance.theme', root.dataset.theme || 'system');   /* la luce di un'anteprima non si salva */
  settingsSync('editor.toolbar', win.dataset.toolbar || 'compatta');
  settingsSync('editor.blocks', win.dataset.blocks === 'on');
  settingsSync('editor.hints', hintsOn());
  const m = setGet('appearance.motion'); settingsSync('appearance.motion', PREF.motion === 'ridotto' ? 'reduced' : m === 'reduced' ? 'system' : m);
}
/* molte voci in un colpo (un profilo, un ripristino): si scrive tutto, poi si ridisegna una volta */
function setLoad(vals, keys) {
  for (const k of keys || new Set([...Object.keys(SETV), ...Object.keys(vals)])) if (SET_IX[k]) setPut(k, k in vals ? vals[k] : SET_IX[k].def, { bulk: true });
  if (settingsRoot) { setDrawBody({ keep: true }); setMarks(); }
}

/* —— i controlli —— */
/* —— il campo a passi: meno, il valore, più. Sta al posto dei cursori: il valore si legge, si cambia di un passo, si scrive a mano —— */
const stepSpec = (k) => k === '~hue' ? { k, t: 'Tinta su misura', min: 0, max: 359, step: 1, def: 160, unit: '°' } : SET_IX[k];
const stepNum = (it, v) => knobFmt({}, v * (it.scale || 1));   /* il numero nudo: così sta nel campo mentre lo si scrive */
const stepVal = (box) => box.dataset.setStep === '~hue' ? setGet('appearance.accent') : setGet(box.dataset.setStep);
function setStep(k, v) {
  const it = stepSpec(k), t = esc(it.t);
  return `<div class="set-step" data-set-step="${esc(k)}" data-tip="Da ${stepNum(it, it.min)} a ${stepNum(it, it.max)}${esc(it.unit || '')}"><button type="button" class="st-b" data-step="-1" tabindex="-1" aria-label="Diminuisci: ${t}"${v <= it.min ? ' disabled' : ''}>${ic('minus', 14)}</button><input type="text" class="st-v" inputmode="decimal" role="spinbutton" autocomplete="off" spellcheck="false" aria-label="${t}" aria-valuemin="${it.min}" aria-valuemax="${it.max}" aria-valuenow="${v}" aria-valuetext="${esc(setFmt(it, v))}" value="${esc(setFmt(it, v))}"><button type="button" class="st-b" data-step="1" tabindex="-1" aria-label="Aumenta: ${t}"${v >= it.max ? ' disabled' : ''}>${ic('plus', 14)}</button></div><small class="set-err" role="alert" hidden></small>`;
}
function setStepPaint(box, v) {
  if (!box) return; const it = stepSpec(box.dataset.setStep), i = $('.st-v', box);
  i.value = document.activeElement === i ? stepNum(it, v) : setFmt(it, v);
  i.setAttribute('aria-valuenow', v); i.setAttribute('aria-valuetext', setFmt(it, v));
  $('[data-step="-1"]', box).disabled = v <= it.min; $('[data-step="1"]', box).disabled = v >= it.max;
}
function stepErr(box, msg) { const e = $('.set-err', box.parentElement); if (e) { e.hidden = !msg; e.textContent = msg; } box.toggleAttribute('data-bad', !!msg); $('.st-v', box).toggleAttribute('aria-invalid', !!msg); }
function stepPut(box, v) {
  const k = box.dataset.setStep; stepErr(box, '');
  if (k === '~hue') { SET.hue = true; setPut('appearance.accent', v, { from: 'step' }); } else setPut(k, v, { from: 'step' });
  setStepPaint(box, stepVal(box));
}
function stepBy(box, n) { const it = stepSpec(box.dataset.setStep); stepPut(box, clamp(Number((Math.round((stepVal(box) + n * it.step) / it.step) * it.step).toFixed(6)), it.min, it.max)); }
/* ciò che si è scritto: un numero dentro l'intervallo, oppure perché non cambia niente (con le parole di Fub) */
function stepRead(box) {
  const it = stepSpec(box.dataset.setStep), s = $('.st-v', box).value.trim().replace(/\s*[^\d.,+-]+$/, ''), no = (r) => ({ bad: `Impostazione non cambiata: ${r}.` });
  if (!s) return no('scrivi un numero: un campo vuoto non cambia l\'impostazione');
  if (!/^[+-]?\d+([.,]\d+)?$/.test(s)) return no('non è un numero. Scrivi solo cifre, con la virgola o il punto per i decimali');
  const v = Number(s.replace(',', '.')) / (it.scale || 1);
  if (v < it.min) return no(`il valore più piccolo ammesso è ${stepNum(it, it.min)}`);
  if (v > it.max) return no(`il valore più grande ammesso è ${stepNum(it, it.max)}`);
  return { v: Number.isInteger(it.step) ? Math.round(v) : Number(v.toFixed(4)) };
}
function stepCommit(box) { const r = stepRead(box); if (r.bad) { stepErr(box, r.bad); return false; } stepPut(box, r.v); return true; }
/* i piccoli segni dentro una scelta a segmenti: tre righe più o meno fitte, un foglio con più o meno cornice intorno */
function setGlyph(g, i) {
  if (g === 'dens') { const d = [3, 4.5, 6][i]; return `<svg class="sg" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 ${8 - d}h10M3 8h10M3 ${8 + d}h10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`; }
  const a = [5.2, 4.3, 3.4, 2.5, 1.6][i], b = [4.6, 3.9, 3.2, 2.5, 1.8][i];
  return `<svg class="sg" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><rect x="1.6" y="2.1" width="12.8" height="11.8" rx="2.4" fill="none" stroke="currentColor" stroke-width="1.2"/><rect x="${1.6 + a}" y="${2.1 + b}" width="${11.6 - a}" height="${10.6 - b}" rx="1" fill="currentColor" opacity="0.5"/></svg>`;
}
/* il valore di una scelta, com'è nell'elenco (un numero resta un numero) */
const setOptV = (it, s) => { const o = (it.opts || []).find((x) => String(x[0]) === s); return o ? o[0] : s; };
/* —— la combinazione di un comando: i tasti, e al clic il campo per riscriverla —— */
const keyCaps = (it, v) => kbHTML(v, it.def) || '<span class="sk-none">Nessuna</span>';
function setKeyCtl(it, v) {
  return `<div class="set-key" data-set-key="${esc(it.k)}"><button type="button" class="sk-show" aria-label="Cambia la scorciatoia: ${esc(it.t)}" data-tip="Cambia la scorciatoia">${keyCaps(it, v)}</button><input type="text" class="set-in mono sk-in" hidden value="${esc(v)}" placeholder="Mod-Shift-f" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="Scorciatoia di «${esc(it.t)}», scritta come Mod-Shift-f"></div>`;
}
function keyEdit(box, on) {
  const i = $('.sk-in', box), b = $('.sk-show', box), it = SET_IX[box.dataset.setKey];
  i.hidden = !on; b.hidden = on;
  if (on) { i.value = setGet(it.k); i.focus({ preventScroll: true }); i.select(); } else b.innerHTML = keyCaps(it, setGet(it.k));
  setKeysPaint();
}
/* una combinazione scritta male non si salva: Invio la lascia lì con la sua ragione, uscire dal campo la dimentica */
function keyCommit(box, leave) {
  const i = $('.sk-in', box), it = SET_IX[box.dataset.setKey], p = kbParse(i.value, it.def);
  if (!p.ok) { if (leave) keyEdit(box, false); return false; }
  setPut(it.k, p.norm, { from: 'key' }); keyEdit(box, false); return true;
}
/* ciò che non torna, riga per riga: una combinazione doppia riguarda due comandi, quindi si guardano tutte */
function setKeysPaint() {
  if (!settingsRoot) return;
  for (const el of $$('.set-item.k-key', settingsRoot)) {
    const it = SET_IX[el.dataset.k], i = $('.sk-in', el), out = $('.set-issue', el), msg = kbIssues(it.cmd, i.hidden ? setGet(it.k) : i.value);
    if (out.textContent !== msg) out.textContent = msg; out.hidden = !msg; el.toggleAttribute('data-issue', !!msg);
    i.toggleAttribute('aria-invalid', !i.hidden && !kbParse(i.value, it.def).ok);
  }
}
/* il filtro della scheda: per titolo, id del comando o tasto */
function setKeysFilter() {
  const f = setNorm(SET.kq.trim()), secs = $('.set-secs', settingsRoot); let n = 0;
  for (const sec of $$('.set-sec', secs)) {
    const rows = $$('.set-item.k-key', sec); if (!rows.length) continue; let m = 0;
    for (const el of rows) { const it = SET_IX[el.dataset.k], hit = !f || setNorm(`${it.cmd} ${it.t} ${setGet(it.k)} ${kbTip(it.cmd)}`).includes(f); el.hidden = !hit; if (hit) m++; }
    sec.hidden = !m; n += m;
  }
  const out = $('.set-keys-out', secs); if (out) out.innerHTML = setKeysHTML(n);
}
/* (i cursori restano nel banco del grafo: core.js, knobHTML) */
function setChips(it, v) {
  return v.map((x, i) => { const n = setName(it, x); return `<span class="set-chip${it.mono ? ' mono' : ''}${SET.drag === x ? ' drag' : ''}" data-k="${esc(x)}"${it.order ? ` tabindex="0" role="listitem" aria-label="${esc(n)}, ${i + 1} di ${v.length}"` : ''}>${it.order ? '<i class="grip" aria-hidden="true"></i>' : ''}<span>${esc(n)}</span>${it.ph ? `<button type="button" data-chip-x aria-label="Togli ${esc(n)}">${ic('close', 12)}</button>` : ''}</span>`; }).join('');
}
function setCtl(it) {
  const k = esc(it.k), v = setGet(it.k), a = `aria-label="${esc(it.t)}"`;
  if (it.kind === 'cards') return `<div class="set-cards" role="radiogroup" ${a} data-n="${it.opts.length}" style="--w:${it.w || 148}px">${it.opts.map(([o, t, n]) => `<button type="button" class="set-card" role="radio" aria-checked="${o === v}" tabindex="${o === v ? 0 : -1}" data-opt="${esc(o)}"><span class="set-fig"${it.face === 'path' ? ' data-dyn' : ''}>${pvArt(it, o)}</span><b>${esc(t)}</b>${n ? `<small>${esc(n)}</small>` : ''}</button>`).join('')}</div>`;
  if (it.kind === 'hue') {
    const any = SET.hue || !SET_HUES.some((h) => h[0] === v);
    const own = thHue(thOn());   /* senza una tinta scelta vale quella del tema: il primo campione è il suo */
    return `<div class="set-hues" role="radiogroup" ${a}>${SET_HUES.map(([h, n]) => { const on = !any && h === v, t = tintOf(h === 160 ? own : h); if (h === 160 && own !== 160) n = 'Del tema'; return `<button type="button" class="set-hue" role="radio" aria-checked="${on}" tabindex="${on ? 0 : -1}" data-opt="${h}" style="--c:${t.day.accent};--cn:${t.night.accent}"><i></i><span>${n}</span></button>`; }).join('')}<button type="button" class="set-hue any" role="radio" aria-checked="${any}" tabindex="${any ? 0 : -1}" data-opt="~"><i></i><span>Su misura</span></button></div><div class="set-hue-any"${any ? '' : ' hidden'}><div class="hue-strip" role="group" aria-label="Tinte, a passi di 15 gradi">${Array.from({ length: 24 }, (_, i) => i * 15).map((h) => { const t = tintOf(h); return `<button type="button" class="hue-sw" data-opt="${h}" tabindex="-1" aria-label="${h}°" aria-pressed="${h === v}" style="--c:${t.day.accent};--cn:${t.night.accent}"></button>`; }).join('')}</div><div class="hue-num">${setStep('~hue', v)}</div></div>`;
  }
  if (it.kind === 'seg') return `<div class="segm" role="radiogroup" ${a} data-set-seg="${k}">${it.opts.map(([o, t], i) => `<button type="button" role="radio" data-v="${esc(o)}">${it.glyph ? setGlyph(it.glyph, i) : ''}${esc(t)}</button>`).join('')}</div>`;
  if (it.kind === 'pick') return `<button type="button" class="set-pick" data-set-pick="${k}" aria-haspopup="menu"><span class="sr">${esc(it.t)}: </span><span class="v">${esc(setLabel(it, v))}</span>${ic('caret-down', 14)}</button>`;
  if (it.kind === 'tog') return `<button type="button" class="tog set-sw" role="switch" aria-checked="${!!v}" data-tog="${k}" ${a}><i></i></button>`;
  if (it.kind === 'range') return it.num ? `<input type="number" class="set-in mono short" data-set-num="${k}" min="${it.min}" max="${it.max}" step="${it.step}" value="${v || ''}" placeholder="${esc(setFmt(it, 0))}" ${a}>` : setStep(it.k, v);
  if (it.kind === 'key') return setKeyCtl(it, v);
  if (it.kind === 'text') return `<input type="text" class="set-in${it.mono ? ' mono' : ''}${it.short ? ' short' : ''}" data-set-text="${k}" value="${esc(v)}" placeholder="${esc(it.ph || '')}" spellcheck="false" autocomplete="off" ${a}><small class="set-err" role="alert" hidden></small>`;
  if (it.kind === 'list') {
    if (it.choices) return `<div class="set-list" data-set-list="${k}"><div class="set-chips">${it.choices.map(([c, t]) => `<button type="button" class="set-chip pick" role="checkbox" aria-checked="${v.includes(c)}" data-choice="${esc(c)}">${ic('check', 12)}${esc(t)}</button>`).join('')}</div></div>`;
    return `<div class="set-list${it.order ? ' order' : ''}" data-set-list="${k}"><div class="set-chips"${it.order ? ' role="list"' : ''}>${setChips(it, v)}</div>${it.ph ? `<span class="set-add"><input type="text" class="set-in${it.mono ? ' mono' : ''}" data-set-add="${k}" placeholder="${esc(it.ph)}" spellcheck="false" autocomplete="off" aria-label="Aggiungi a: ${esc(it.t)}"><button type="button" class="set-btn" data-set-addb>${ic('plus', 14)}Aggiungi</button></span><small class="set-err" role="alert" hidden></small>` : ''}${it.order ? `<small class="set-hint">Trascina per riordinare, oppure Ctrl Maiusc ← →.</small>` : ''}</div>`;
  }
  if (it.kind === 'act') return `<button type="button" class="set-btn" data-set-say="${esc(it.say)}">${ic(it.ico, 14)}${esc(it.label)}</button>`;
  return '';
}
/* una voce: riga (titolo e descrizione a sinistra, controllo a destra o sotto), tessera (gli interruttori in griglia) o manopola grande */
function setItemHTML(it, lay) {
  const k = esc(it.k), mod = setMod(it.k), off = setOff(it), at = `data-k="${k}"${mod ? ' data-mod' : ''}${off ? ' data-off' : ''}`;
  const undo = (short) => it.kind === 'act' ? '' : `<button type="button" class="set-undo" data-set-undo="${k}" aria-label="Azzera: ${esc(it.t)}" data-tip="Dimentica questa scelta: torna a valere il valore predefinito"${mod ? '' : ' hidden'}>${ic('restore', 12)}${short ? '' : 'Azzera'}</button>`;
  const live = (it.live ? `<i class="set-live" data-tip="Dal vivo: vale anche su questa finestra">${ic('bolt', 12)}</i>` : '') + (it.prop ? '<i class="set-prop" data-tip="Proposta del simulatore: oggi l\'app non ha questa voce">proposta</i>' : '');
  if (it.kind === 'theme' || it.kind === 'snip') return thItemHTML(it, lay, at, undo);
  if (lay === 'togs' && it.kind === 'tog') return `<div class="set-item set-tile" ${at}><button type="button" class="set-tg" role="switch" aria-checked="${!!setGet(it.k)}" data-tog="${k}"><span class="set-l"><b>${esc(it.t)}${live}</b>${it.d ? `<small>${setMd(it.d)}</small>` : ''}</span><i></i></button>${undo(true)}</div>`;
  /* (le manopole grandi non ci sono più: un numero è una riga col suo campo a passi) */
  if (it.kind === 'key') return `<div class="set-item k-key" ${at}><div class="set-l"><div class="set-t"><b${it.d ? ` data-tip="${esc(it.d)}"` : ''}>${esc(it.t)}${live}</b>${undo()}</div><small class="set-issue" role="status" hidden></small></div><div class="set-c">${setCtl(it)}</div></div>`;
  const block = ['cards', 'hue', 'list'].includes(it.kind) || it.stack;
  return `<div class="set-item k-${it.kind}${block ? ' block' : ''}" ${at}><div class="set-l"><div class="set-t"><b>${esc(it.t)}${live}</b>${undo()}</div>${it.d ? `<small>${setMd(it.d)}</small>` : ''}</div><div class="set-c"${off ? ' inert' : ''}>${setCtl(it)}</div></div>`;
}
/* dopo una scelta: la voce prende l'aspetto del valore nuovo, senza ridisegnare la pagina */
function setPaintItem(k, from) {
  const it = SET_IX[k], v = setGet(k), mod = setMod(k);
  for (const el of setElsOf(k)) {
    el.toggleAttribute('data-mod', mod); const u = $('.set-undo', el); if (u) u.hidden = !mod;
    if (it.kind === 'cards') $$('.set-card', el).forEach((b) => { const on = b.dataset.opt === v; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
    else if (it.kind === 'hue') {
      const any = SET.hue || !SET_HUES.some((h) => h[0] === v);
      $$('.set-hue', el).forEach((b) => { const on = b.dataset.opt === '~' ? any : !any && Number(b.dataset.opt) === v; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
      $('.set-hue-any', el).hidden = !any; $$('.hue-sw', el).forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.opt) === v))); setStepPaint($('.set-hue-any .set-step', el), v);
    }
    else if (it.kind === 'seg') { const sg = $('.segm', el); if (from !== 'seg') segms.forEach((x) => { if (x.el === sg) x.set(String(v), true); }); }
    else if (it.kind === 'pick') $('.set-pick .v', el).textContent = setLabel(it, v);
    else if (it.kind === 'tog') $('[data-tog]', el).setAttribute('aria-checked', String(!!v));
    else if (it.kind === 'range') { const n = $('[data-set-num]', el); if (n) { if (document.activeElement !== n) n.value = v || ''; } else setStepPaint($('.set-step', el), v); }
    else if (it.kind === 'key') { const box = $('.set-key', el); if ($('.sk-in', box).hidden) $('.sk-show', box).innerHTML = keyCaps(it, v); setKeysPaint(); }
    else if (it.kind === 'text') { const i = $('[data-set-text]', el); if (from !== 'text') i.value = v; setErr(el, ''); }
    else if (it.kind === 'list') { if (it.choices) $$('[data-choice]', el).forEach((b) => b.setAttribute('aria-checked', String(v.includes(b.dataset.choice)))); else flipList($('.set-chips', el), setChips(it, v), true); }
    else if (it.kind === 'theme' || it.kind === 'snip') { const x = $('.set-val', el); if (x) x.textContent = setLabel(it, v); }
  }
  setDeps();
}
/* una voce che dipende da un'altra resta in vista, spenta: si capisce che c'è e che cosa la accende */
function setDeps() { $$('.set-item', settingsRoot).forEach((el) => { const it = SET_IX[el.dataset.k]; if (!it || !it.dep) return; const off = setOff(it), c = $('.set-c', el); el.toggleAttribute('data-off', off); if (c) c.inert = off; }); }
function setErr(el, msg) { const e = $('.set-err', el), i = $('.set-in', el); if (e) { e.hidden = !msg; e.textContent = msg; } if (i) i.toggleAttribute('aria-invalid', !!msg); }

/* —— le pagine fatte a mano —— */
const setKbd = (k) => k.split(/\s{2,}/).map((c) => c.split(' ').map((x) => `<kbd>${esc(x)}</kbd>`).join('')).join('<i>·</i>');
function setKeysHTML(n = 1) {
  const f = setNorm(SET.kq.trim()), rows = (l) => l.filter(([k, d]) => !f || setNorm(k + ' ' + d).includes(f));
  const group = (h, l, none, sd) => { const r = rows(l); return !r.length && f && l.length ? '' : `<section class="set-sec"><h3>${h}</h3>${sd ? `<p class="set-sd">${sd}</p>` : ''}${r.length ? `<dl class="set-keys">${r.map(([k, d]) => `<div><dt>${setKbd(k)}</dt><dd>${esc(d)}</dd></div>`).join('')}</dl>` : `<p class="set-none">${none}</p>`}</section>`; };
  const out = (f ? '' : group('Comandi dei componenti', [], 'Nessun comando dichiarato.')) + group('Mentre scrivi', ED.HELP, '', 'I tasti dell\'editor li monta lui: non sono comandi, e da qui non si cambiano.') + group('Tasti fissi', KEYS_FIXED);
  return out || (n ? '' : `<p class="set-none">Nessuna scorciatoia corrisponde a «${esc(SET.kq.trim())}».</p>`);
}
function setCompsHTML() {
  const card = (c) => {
    const on = SET_ON[c.id], open = SET.comp === c.id && c.items.length, n = c.items.length;
    return `<div class="set-comp${open ? ' open' : ''}" data-comp="${c.id}" data-on="${on}"><div class="set-comp-h"><span class="set-comp-i">${ic(c.ico, 18)}</span><span class="set-comp-t"><b>${esc(c.t)}</b><small>${esc(c.d)}</small></span><button type="button" class="tog set-sw" role="switch" aria-checked="${on}" data-comp-tog aria-label="${esc(c.t)}: attivo in questo vault"><i></i></button></div>`
      + `<div class="set-comp-f"><span class="set-state">${on ? 'Attivo in questo vault' : 'Non attivo'}</span>${c.consent ? `<button type="button" class="set-pick sm" data-comp-consent aria-haspopup="menu"><span class="sr">Consenso all'esecuzione: </span><span class="v">${esc(SET_CONSENT[c.id])}</span>${ic('caret-down', 12)}</button>` : ''}<span class="grow"></span>${n ? `<button type="button" class="set-more" data-comp-open aria-expanded="${!!open}">${n === 1 ? '1 impostazione' : n + ' impostazioni'}${ic('caret-down', 12)}</button>` : ''}</div>`
      + (open ? `<div class="set-items">${c.items.map((it) => setItemHTML(it)).join('')}</div>` : '') + `</div>`;
  };
  return `<section class="set-sec"><div class="set-comps">${SET_COMPS.map(card).join('')}</div></section>`
    + `<section class="set-sec"><h3>Installa un componente</h3><p class="set-sd">Un componente è un file firmato: Fub lo controlla, lo installa su questa macchina e chiede il consenso prima di farlo girare.</p><div class="set-acts"><button type="button" class="set-btn" data-set-say="Nel simulatore non si installa nulla: ci sono i componenti di serie.">${ic('box-add', 14)}Scegli file…</button></div></section>`;
}
function setAboutHTML() {
  const live = Object.values(SET_IX).filter((it) => it.live && it.kind !== 'key' && thShown(it));
  return `<section class="set-sec set-about"><div class="set-brand"><span class="set-logo"></span><span><b>Fub</b><small>Versione 0.1.0</small></span></div><p class="set-sd">Software libero, con licenza MIT o Apache-2.0.</p><div class="set-acts"><button type="button" class="set-btn" data-set-say="Nell'app apre la pagina del codice sorgente.">${ic('code', 14)}Codice sorgente</button></div></section>`
    + `<section class="set-sec"><h3>Aggiornamenti</h3><p class="set-sd">Fub chiede a GitHub l'ultima versione soltanto quando premi il pulsante: nessun controllo in sottofondo.</p><div class="set-acts"><button type="button" class="set-btn" data-set-say="Il simulatore non esce in rete: nell'app, qui compare l'ultima versione.">${ic('restore', 14)}Controlla aggiornamenti</button></div></section>`
    + `<section class="set-sec"><h3>Questo simulatore</h3><p class="set-sd">Questo è il simulatore della cornice di Fub: ciò che sta intorno all'editor è nuovo, l'editor è quello del suo piano, senza ritocchi al suo codice.</p>`
    + `<div class="set-duo"><button type="button" class="set-go-card" data-act="plan">${ic('book', 18)}<span><b>Il piano dell'editor</b><small>Il prototipo com'era, col suo giro guidato, le specifiche e le scelte.</small></span></button><button type="button" class="set-go-card" data-act="tour">${ic('tour', 18)}<span><b>Il giro dell'editor</b><small>Trenta passi, uno alla volta, dentro questa cornice.</small></span></button></div>`
    + `<h3>Che cosa vale dal vivo</h3><p class="set-sd">Queste voci cambiano davvero la finestra che hai davanti; tutte le altre vivono nell'anteprima, che mostra che cosa farebbero nell'app.</p><div class="set-chips">${live.map((it) => `<button type="button" class="set-chip go" data-set-jump="${esc(it.k)}">${ic('bolt', 12)}${esc(it.t)}</button>`).join('')}</div></section>`;
}
function setProfHTML() {
  return `<div class="set-prof"><div class="set-chips" role="radiogroup" aria-label="Cambia profilo">${Object.keys(SET.profs).map((n) => `<button type="button" class="set-chip pick" role="radio" aria-checked="${n === SET.prof}" data-prof-go="${esc(n)}">${ic('check', 12)}${esc(n)}</button>`).join('')}</div>`
    + `<p class="set-sd">Attivo: ${esc(SET.prof)}</p><div class="set-acts"><span class="set-add"><input type="text" class="set-in" data-prof-name placeholder="Nome del nuovo profilo" aria-label="Nome del nuovo profilo" spellcheck="false" autocomplete="off"><button type="button" class="set-btn" data-prof="new">${ic('plus', 14)}Crea</button></span></div>`
    + `<div class="set-acts"><button type="button" class="set-btn" data-prof="dup" data-tip="Duplica il profilo scelto">Duplica</button><button type="button" class="set-btn" data-prof="export" data-tip="Esporta il profilo scelto come JSON">Esporta</button><button type="button" class="set-btn" data-prof="import">Importa…</button><button type="button" class="set-btn danger" data-prof="reset" data-tip="Azzera il profilo scelto">Azzera</button></div>`
    + `<div class="set-prof-io" hidden><textarea class="set-in mono" rows="6" spellcheck="false" aria-label="JSON del profilo" placeholder='{ "settings": { … } }'></textarea><div class="set-acts"><button type="button" class="set-btn" data-prof="read">Importa il JSON incollato</button><button type="button" class="set-btn" data-prof="close">Chiudi</button></div></div></div>`;
}
function setProf(act, box) {
  const io = $('.set-prof-io', box), area = $('textarea', io), say = (t, o) => toast(esc(t), o), keep = () => { SET.profs[SET.prof] = { ...SETV }; };
  if (act === 'new' || act === 'dup') {
    const inp = $('[data-prof-name]', box); let n = act === 'dup' ? `${SET.prof} (copia)` : inp.value.trim().slice(0, 40);
    if (!n) { inp.focus(); return; } while (n in SET.profs) n += ' 2';
    const from = act === 'dup' ? { ...SETV } : {}; keep(); SET.profs[n] = null; SET.prof = n; setLoad(from); say(act === 'dup' ? `Profilo duplicato in «${n}».` : `Profilo «${n}» creato: parte dai valori predefiniti.`);
  } else if (act === 'export') {
    const json = JSON.stringify({ profile: SET.prof, settings: { ...SET.extra, ...SETV } }, null, 2), show = () => { io.hidden = false; area.value = json; area.focus(); area.select(); };
    try { navigator.clipboard.writeText(json).then(() => say(`Profilo «${SET.prof}» copiato negli appunti come JSON.`), show); } catch (e) { show(); }
  } else if (act === 'import') { io.hidden = false; area.value = ''; area.focus(); }
  else if (act === 'close') io.hidden = true;
  else if (act === 'read') {
    let obj = null; try { obj = JSON.parse(area.value); } catch (e) { obj = null; }
    const src = obj && typeof obj === 'object' && !Array.isArray(obj) ? (obj.settings && typeof obj.settings === 'object' ? obj.settings : obj) : null;
    if (!src) { say('Non è un JSON di profilo: serve un oggetto con le impostazioni.'); return; }
    const vals = {}; let unknown = 0;
    for (const [k, v] of Object.entries(src)) { const it = SET_IX[k]; if (it && setValid(it, v)) { if (!setSame(v, it.def)) vals[k] = v; } else if (!it) { SET.extra[k] = v; unknown++; } }
    setLoad(vals); say(`Importate ${Object.keys(vals).length} impostazioni${unknown ? `; ${unknown === 1 ? 'una chiave sconosciuta è conservata' : unknown + ' chiavi sconosciute sono conservate'} così com'${unknown === 1 ? 'è' : 'erano'}` : ''}.`);
  } else if (act === 'reset') { const old = { ...SETV }, n = Object.keys(old).length; if (!n) { say('Il profilo è già ai valori predefiniti.'); return; } setLoad({}); say(`Profilo «${SET.prof}» azzerato: ${n === 1 ? 'una impostazione' : n + ' impostazioni'}.`, { action: 'Annulla', run: () => setLoad(old) }); }
}
function setProfGo(n) { if (n === SET.prof || !(n in SET.profs)) return; SET.profs[SET.prof] = { ...SETV }; const to = SET.profs[n] || {}; SET.profs[n] = null; SET.prof = n; setLoad(to); }

/* —— la ricerca: nome, descrizione, nomi delle scelte; accenti e maiuscole non contano —— */
function setFind(q) {
  const words = setNorm(q).split(/\s+/).filter(Boolean);
  const hit = Object.values(SET_IX).filter((it) => { if (!thShown(it)) return false; if (!it.hay) it.hay = setNorm([it.t, it.d, SET_PAGES[it.page].t, ...(it.opts || it.choices || []).map((o) => o[1]), it.comp ? SET_COMPS.find((c) => c.id === it.comp).t : ''].join(' ')); return words.every((w) => it.hay.includes(w)); });
  return [...hit.filter((it) => it.kind !== 'key'), ...hit.filter((it) => it.kind === 'key')];   /* le scorciatoie dopo le voci: hanno la loro scheda e il suo filtro */
}
/* voci di pagine diverse, in fila sotto il nome della pagina da cui vengono */
function setGroups(items) {
  return Object.keys(SET_PAGES).map((id) => { const l = items.filter((it) => it.page === id); return l.length ? `<section class="set-sec"><h3><button type="button" class="set-from" data-set-page="${id}">${ic(SET_PAGES[id].ico, 14)}${esc(SET_PAGES[id].t)}${ic('caret-right', 12)}</button></h3><div class="set-items">${l.map((it) => setItemHTML(it)).join('')}</div></section>` : ''; }).join('');
}

/* —— il disegno —— */
function setDrawNav() {
  const row = (id, ico, t) => `<button type="button" class="tree-row" data-set-page="${id}" aria-current="false">${ic(ico)}<span class="row-name">${esc(t)}</span><span class="row-count"></span></button>`;
  $('.set-nav-list', settingsRoot).innerHTML = `<i class="sel-glide small" id="set-glide"></i>${SET_GROUPS.map(([g, ids], i) => `<div class="sec"${i ? '' : ' data-th-head'}>${i ? g : `Tema · ${esc(thOf(SET.on).name)}`}</div>${ids.map((id) => row(id, SET_PAGES[id].ico, SET_PAGES[id].t)).join('')}`).join('')}<div class="sec"></div>${row('~mod', 'filter', 'Solo modificate')}`;
  SET.glide = glider($('#set-glide', settingsRoot), 'y', true);
}
function setGlide(animate) {
  const cur = SET.q.trim() ? null : $(`[data-set-page="${SET.page}"]`, $('.set-nav-list', settingsRoot));
  $$('.set-nav .tree-row', settingsRoot).forEach((b) => b.setAttribute('aria-current', String(b === cur)));
  if (cur && cur.offsetHeight) SET.glide({ a: cur.offsetTop }, animate); else if (!cur) SET.glide(null);
}
/* i conteggi: quante voci modificate per pagina, e i bottoni che ne dipendono */
function setMarks() {
  const n = {}; let all = 0; for (const k in SETV) if (thShown(SET_IX[k])) { n[SET_IX[k].page] = (n[SET_IX[k].page] || 0) + 1; all++; }   /* le voci di un tema non montato non contano */
  $$('.set-nav [data-set-page]', settingsRoot).forEach((b) => { const id = b.dataset.setPage, c = id === '~mod' ? all : n[id] || 0; $('.row-count', b).textContent = c || ''; b.setAttribute('aria-label', `${$('.row-name', b).textContent}${c ? `, ${c === 1 ? 'una modificata' : c + ' modificate'}` : ''}`); });
  const r = $('[data-set-reset]', settingsRoot); if (r) r.hidden = !n[SET.page];
}
function setDrawBody(o = {}) {
  const body = $('.set-body', settingsRoot), head = $('.set-head', body), secs = $('.set-secs', body), q = SET.q.trim(), top = body.scrollTop;
  segms.forEach((x) => { if (settingsRoot.contains(x.el)) segms.delete(x); });
  let items = [], h = '', s = '';
  if (q) {
    items = setFind(q); const n = items.length;
    h = `<h2>${n ? `${n} ${n === 1 ? 'impostazione' : 'impostazioni'}` : 'Nessun risultato'}</h2><p class="set-lead">${n ? `Corrispondono a «${esc(q)}».` : `Nessuna impostazione corrisponde a «${esc(q)}».`}</p>${n ? '' : `<div class="set-acts"><button type="button" class="set-btn" data-set-clear>Azzera ricerca</button></div>`}`;
    s = setGroups(items);
  } else if (SET.page === '~mod') {
    items = SET.mod.map((k) => SET_IX[k]).filter(thShown); const n = items.length;
    h = `<h2>Solo modificate</h2><p class="set-lead">${n ? `${n === 1 ? 'Una impostazione ha' : n + ' impostazioni hanno'} un valore scelto da te. «Azzera» la riporta al predefinito.` : 'Nessuna impostazione ha un valore scelto.'}</p>`;
    s = setGroups(items);
  } else {
    const pg = SET_PAGES[SET.page]; items = setItems(SET.page);
    h = `<div class="set-head-t"><h2>${esc(pg.t)}</h2><button type="button" class="set-btn quiet" data-set-reset hidden>${ic('restore', 14)}Ripristina gruppo</button></div>${pg.lead ? `<p class="set-lead">${esc(pg.lead)}</p>` : ''}${pg.strip ? thStripHTML() : ''}`;
    if (pg.custom === 'keys') s += `<label class="set-find wide">${ic('search', 14)}<input type="search" data-set-kq value="${esc(SET.kq)}" placeholder="Filtra le scorciatoie per comando o tasto" aria-label="Filtra le scorciatoie per comando o tasto" autocomplete="off" spellcheck="false"></label><p class="set-sd set-keys-how">Si scrive come <code>Mod-Shift-f</code>: <code>Mod</code> è Ctrl (Cmd sul Mac), e i modificatori sono <code>Mod</code>, <code>Shift</code> e <code>Alt</code>. Uno spazio separa due tasti premuti uno dopo l'altro (<code>Mod-k d</code>), <code>||</code> due alternative. Un campo vuoto vuol dire nessuna scorciatoia.</p>`;
    if (pg.custom === 'components') s += cpPageHTML();
    if (pg.custom === 'about') s += setAboutHTML();
    if (pg.custom === 'script') s += scLvHTML();   /* il gradino di adesso, detto per esteso (obs-script-ui.js) */
    /* la sezione delle voci di un tema c'è soltanto finché quel tema è montato, e porta il suo nome */
    s += pg.secs.map((sec) => { if (sec.theme && sec.theme !== SET.on) return ''; const hh = sec.theme ? `Impostazioni di ${thOf(sec.theme).name}` : sec.h; return `<section class="set-sec">${hh ? `<h3>${esc(hh)}</h3>` : ''}${sec.d ? `<p class="set-sd">${esc(sec.d)}</p>` : ''}${sec.custom === 'profiles' ? setProfHTML() : sec.custom === 'layers' ? thLayersHTML() : `<div class="set-items${sec.lay ? ' ' + sec.lay : ''}">${sec.items.map((it) => setItemHTML(it, sec.lay)).join('')}</div>`}</section>`; }).join('');
    if (pg.custom === 'keys') s += `<div class="set-keys-out">${setKeysHTML()}</div>`;
    if (pg.custom === 'script') s += scLogHTML();   /* il registro, dopo le voci */   /* dopo i comandi che si cambiano, i tasti fissi */
  }
  settingsRoot.dataset.page = q ? '~find' : SET.page;
  head.innerHTML = h; secs.innerHTML = s; thDock();
  const logo = $('.set-logo', secs), mark = $('.brand-mark .marcuzzo'); if (logo && mark) logo.append(mark.cloneNode(true));
  $$('[data-set-seg]', secs).forEach((el) => { const k = el.dataset.setSeg; segm(el, String(setGet(k)), (v, b) => setPut(k, setOptV(SET_IX[k], v), { el: b, from: 'seg' })); });
  setDeps(); setMarks(); pvFigs();
  if (!q && SET.page === 'scorciatoie' && SET.kq) setKeysFilter();
  setKeysPaint();
  PV.focus = null; PV.try = null;
  const scene = !q && SET.page !== '~mod' ? SET_PAGES[SET.page].scene : items.map(pvSceneOf).find((x) => x && x !== 'none');
  pvShow(scene || null);
  body.scrollTop = o.keep ? top : 0;
  const sp = PANES.find((p) => p.kind === 'settings'); if (sp && sp.bar.ask) sp.bar.ask();
}
/* ridisegna la pagina dov'è, e rimette il fuoco sul controllo che lo aveva */
function setRedraw() {
  if (!settingsRoot) return;
  const a = document.activeElement, item = a && settingsRoot.contains(a) && a.closest('.set-item'), k = item && item.dataset.k, sel = 'button, input, textarea', i = item ? $$(sel, item).indexOf(a) : -1;
  setDrawBody({ keep: true });
  if (i < 0) return; const el = setElsOf(k)[0], f = el && ($$(sel, el)[i] || {}); if (f && !f.disabled && f.focus) f.focus({ preventScroll: true }); else if (el) { const c = $('[aria-checked="true"]', el); if (c) c.focus({ preventScroll: true }); }
}
function setGo(id, o = {}) {
  const find = $('[data-set-find]', settingsRoot); if (SET.q) { SET.q = ''; find.value = ''; $('.set-find [data-set-clear]', settingsRoot).hidden = true; }
  if (id === '~mod') SET.mod = Object.keys(SETV).filter((k) => thShown(SET_IX[k]));
  if (id !== 'componenti') SET.comp = null;
  SET.page = id; setGlide(true); setDrawBody();
  enter($('.set-secs', settingsRoot), 6);
  if (o.focus !== false) { const b = $(`.set-nav [data-set-page="${id}"]`, settingsRoot); if (b) b.focus({ preventScroll: true }); }
}
/* porta a una voce: la sua pagina, la sua scheda se è di un componente, e un lampo perché l'occhio la trovi */
function setJump(k) {
  const it = SET_IX[k]; if (!it) return;
  SET.comp = it.comp || null; setGo(it.page, { focus: false });
  const el = setElsOf(k)[0]; if (!el) return;
  el.scrollIntoView({ block: 'center' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1400);
  const f = $('button, input', el); if (f) f.focus({ preventScroll: true });
  pvFocus(k);
}

/* —— i gesti —— */
function setText(inp, commit) {
  const el = inp.closest('.set-item'), it = SET_IX[el.dataset.k], v = inp.value.trim();
  let bad = '';
  if (v && it.tz) { try { new Intl.DateTimeFormat('it', { timeZone: v }); } catch (e) { bad = `«${v}» non è un fuso orario conosciuto. Scrivi un nome IANA come Europe/Rome, oppure lascia vuoto per usare quello del sistema.`; } }
  if (v && it.url) { let u = null; try { u = new URL(v); } catch (e) { u = null; } if (!u || !(u.protocol === 'https:' || (u.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(u.hostname)))) bad = `«${v}» non è un indirizzo di server valido. Scrivi un indirizzo https://, oppure http:// solo verso 127.0.0.1, ::1 o localhost; vuoto vuol dire nessun server.`; }
  if (!commit) { if (!bad) { setErr(el, ''); pvTry(it.k, v); } return; }
  pvTry(it.k); setErr(el, bad); if (!bad) { inp.value = v; setPut(it.k, v, { from: 'text' }); }
}
function setAdd(inp) {
  const el = inp.closest('.set-item'), it = SET_IX[el.dataset.k], v = inp.value.trim().replace(/["\\]/g, ''), cur = setGet(it.k);
  if (!v) { inp.focus(); return; }
  if (it.host && !/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i.test(v)) { setErr(el, `«${v}» non è un nome di host. Scrivi soltanto il nome, per esempio tile.openstreetmap.org: senza https://, porta o percorso.`); return; }
  setErr(el, ''); inp.value = ''; if (!cur.includes(v)) setPut(it.k, [...cur, v]);
}
function setMove(k, x, by) {
  const v = setGet(k).slice(), i = v.indexOf(x), j = i + by; if (i < 0 || j < 0 || j >= v.length) return;
  v.splice(i, 1); v.splice(j, 0, x); setPut(k, v);
}
/* i chip di un elenco ordinato si trascinano: quello in mano prende il posto di quello che supera, gli altri scivolano */
function setSort(e) {
  const chip = e.target.closest('.set-list.order .set-chip'); if (!chip || e.button || e.target.closest('button')) return;
  const item = chip.closest('.set-item'), k = item.dataset.k, x = chip.dataset.k, x0 = e.clientX, y0 = e.clientY; let live = false, cool = 0;
  const mine = () => $$('.set-chip', item).find((c) => c.dataset.k === x);
  const move = (ev) => {
    if (!live) { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return; live = true; SET.drag = x; item.classList.add('sorting'); const m = mine(); if (m) m.classList.add('drag'); }
    const now = performance.now(), over = document.elementFromPoint(ev.clientX, ev.clientY), tg = over && over.closest('.set-chip'), me = mine();
    if (now < cool || !tg || !me || tg === me || tg.closest('.set-item') !== item) return;
    const v = setGet(k), i = v.indexOf(x), j = v.indexOf(tg.dataset.k), r = tg.getBoundingClientRect(), mr = me.getBoundingClientRect(), mid = r.left + r.width / 2;
    if (j < 0 || (Math.abs(r.top - mr.top) < r.height / 2 && (j > i ? ev.clientX < mid : ev.clientX > mid))) return;
    cool = now + 170; setMove(k, x, j - i);
  };
  const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); if (!live) return; SET.drag = null; item.classList.remove('sorting'); const m = mine(); if (m) { m.classList.remove('drag'); m.focus({ preventScroll: true }); } };
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
}
function setClick(e) {
  const at = (sel) => e.target.closest(sel), item = at('.set-item'), k = item && item.dataset.k, it = k && SET_IX[k]; let b;
  if ((b = at('[data-set-clear]'))) { const f = $('[data-set-find]', settingsRoot); f.value = ''; SET.q = ''; $('.set-find [data-set-clear]', settingsRoot).hidden = true; setGlide(false); setDrawBody(); f.focus(); return; }
  if ((b = at('[data-set-page]'))) { if (b.dataset.setPage !== SET.page || SET.q) setGo(b.dataset.setPage, { focus: !!b.closest('.set-nav') }); return; }
  if ((b = at('[data-set-jump]'))) { setJump(b.dataset.setJump); return; }
  if ((b = at('[data-set-say]'))) { toast(esc(b.dataset.setSay)); return; }
  if ((b = at('[data-set-reset]'))) {
    const keys = Object.keys(SETV).filter((x) => SET_IX[x].page === SET.page && thShown(SET_IX[x])), old = Object.fromEntries(keys.map((x) => [x, SETV[x]])), n = keys.length, t = SET_PAGES[SET.page].t;
    setLoad({}, keys); toast(`${n === 1 ? 'Ripristinata una impostazione' : `Ripristinate ${n} impostazioni`} di «${esc(t)}».`, { action: 'Annulla', run: () => setLoad(old, keys), valid: ((now) => () => JSON.stringify(keys.map((x) => SETV[x])) === now)(JSON.stringify(keys.map((x) => SETV[x]))) }); return;
  }
  if ((b = at('.pv-play'))) { pvPlay(); return; }
  if ((b = at('.pv-fold'))) { const f = PV.el.classList.toggle('folded'); b.setAttribute('aria-expanded', String(!f)); b.setAttribute('aria-label', f ? 'Apri l\'anteprima' : 'Ripiega l\'anteprima'); b.dataset.tip = f ? 'Apri l\'anteprima' : 'Ripiega l\'anteprima'; if (!f) pvPaint(); return; }
  if ((b = at('[data-prof]'))) { setProf(b.dataset.prof, b.closest('.set-prof')); return; }
  if ((b = at('[data-prof-go]'))) { setProfGo(b.dataset.profGo); return; }
  if ((b = at('[data-comp-tog]'))) { const c = b.closest('.set-comp'), id = c.dataset.comp; SET_ON[id] = !SET_ON[id]; b.setAttribute('aria-checked', String(SET_ON[id])); c.dataset.on = SET_ON[id]; $('.set-state', c).textContent = SET_ON[id] ? 'Attivo in questo vault' : 'Non attivo'; return; }
  if ((b = at('[data-comp-open]'))) { const id = b.closest('.set-comp').dataset.comp; SET.comp = SET.comp === id ? null : id; setDrawBody({ keep: true }); const nb = $(`.set-comp[data-comp="${id}"] [data-comp-open]`, settingsRoot); if (nb) { nb.focus({ preventScroll: true }); if (SET.comp) nb.closest('.set-comp').scrollIntoView({ block: 'nearest' }); } return; }
  if ((b = at('[data-comp-consent]'))) { const id = b.closest('.set-comp').dataset.comp; openMenu(b, () => ['Da decidere', 'Negato', 'Concesso'].map((t) => ({ t, check: SET_CONSENT[id] === t, run: () => { const ok = () => { SET_CONSENT[id] = t; $('.v', b).textContent = t; }; if (t === 'Concesso' && SET_CONSENT[id] !== t) dlgConsent(id, ok); else ok(); } })), { label: 'Consenso all\'esecuzione' }); return; }
  if ((b = at('[data-th]'))) { thPick(b.dataset.th, b); return; }
  if ((b = at('[data-th-apply]'))) { thApply(); return; }
  if ((b = at('[data-th-cancel]'))) { thCancel(b); return; }
  if ((b = at('[data-th-light]'))) { setPut('appearance.theme', b.dataset.thLight, { el: b }); return; }
  if ((b = at('[data-snip]'))) { thSnip(b.dataset.snip, b); return; }
  if (!it) return;
  if ((b = at('[data-set-undo]'))) { const c = $('.set-c button:not([hidden]):not(.st-b), .set-c input, .set-tg', item); SET.hue = false; setPut(k, it.def); if (c) c.focus({ preventScroll: true }); return; }
  if ((b = at('.st-b'))) { const box = b.closest('.set-step'); if (box._held) box._held = false; else stepBy(box, Number(b.dataset.step)); return; }
  if ((b = at('.hue-sw'))) { SET.hue = true; if (!setSame(setGet(k), Number(b.dataset.opt))) setPut(k, Number(b.dataset.opt)); return; }
  if ((b = at('.sk-show'))) { keyEdit(b.closest('.set-key'), true); return; }
  if ((b = at('.set-card[data-opt]'))) { setPut(k, b.dataset.opt, { el: b }); return; }
  if ((b = at('.set-hue[data-opt]'))) { SET.hue = b.dataset.opt === '~'; if (SET.hue) { setPaintItem(k); const r = $('.set-hue-any input', item); if (r) r.focus({ preventScroll: true }); } else if (setSame(setGet(k), Number(b.dataset.opt))) setPaintItem(k); else setPut(k, Number(b.dataset.opt)); return; }
  if ((b = at('[data-tog]'))) { setPut(k, !setGet(k)); return; }
  if ((b = at('[data-set-pick]'))) { openMenu(b, () => it.opts.map(([o, t]) => ({ t, check: setGet(k) === o, run: () => setPut(k, o) })), { label: it.t }); return; }
  if ((b = at('[data-choice]'))) { const c = b.dataset.choice, v = setGet(k); setPut(k, v.includes(c) ? v.filter((x) => x !== c) : it.choices.map((x) => x[0]).filter((x) => x === c || v.includes(x))); return; }
  if ((b = at('[data-chip-x]'))) { const x = b.closest('.set-chip').dataset.k; setPut(k, setGet(k).filter((y) => y !== x)); const f = $('[data-set-add]', item); if (f) f.focus({ preventScroll: true }); return; }
  if ((b = at('[data-set-addb]'))) { setAdd($('[data-set-add]', item)); return; }
}
function setKey(e) {
  const t = e.target, item = t.closest('.set-item'), k = item && item.dataset.k;
  if (t.matches('[data-set-find]')) { if (e.key === 'Escape' && t.value) { e.preventDefault(); e.stopPropagation(); t.value = ''; SET.q = ''; $('.set-find [data-set-clear]', settingsRoot).hidden = true; setGlide(false); setDrawBody(); } return; }
  if (t.matches('[data-prof-name]') && e.key === 'Enter') { e.preventDefault(); setProf('new', t.closest('.set-prof')); return; }
  if (t.matches('.st-v')) {
    const box = t.closest('.set-step'), n = { ArrowUp: 1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (n) { e.preventDefault(); const r = stepRead(box); if (!r.bad && r.v !== stepVal(box)) stepPut(box, r.v); stepBy(box, n); t.select(); }
    else if (e.key === 'Enter') { e.preventDefault(); if (stepCommit(box)) t.select(); }
    else if (e.key === 'Escape' && t.value !== stepNum(stepSpec(box.dataset.setStep), stepVal(box))) { e.preventDefault(); e.stopPropagation(); stepErr(box, ''); setStepPaint(box, stepVal(box)); t.select(); }
    return;
  }
  if (t.matches('.sk-in')) {
    const box = t.closest('.set-key');
    if (e.key === 'Enter') { e.preventDefault(); if (keyCommit(box)) $('.sk-show', box).focus({ preventScroll: true }); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); keyEdit(box, false); $('.sk-show', box).focus({ preventScroll: true }); }
    return;
  }
  if (t.matches('[data-set-text], [data-set-num]') && e.key === 'Enter') { e.preventDefault(); t.blur(); t.focus({ preventScroll: true }); return; }
  if (t.matches('[data-set-add]') && e.key === 'Enter') { e.preventDefault(); setAdd(t); return; }
  /* le card e i campioni sono un gruppo di scelte: le frecce passano alla vicina e la scelgono */
  if (t.matches('.set-card, .set-hue, .th-card') && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
    const l = $$('[role="radio"]', t.parentElement), i = l.indexOf(t), n = l[e.key === 'Home' ? 0 : e.key === 'End' ? l.length - 1 : (i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : l.length - 1)) % l.length];
    e.preventDefault(); e.stopPropagation(); n.focus(); n.click(); return;
  }
  if (t.matches('.set-list.order .set-chip') && k) {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); e.stopPropagation(); setMove(k, t.dataset.k, e.key === 'ArrowRight' ? 1 : -1); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && SET_IX[k].ph) { e.preventDefault(); setPut(k, setGet(k).filter((y) => y !== t.dataset.k)); const f = $('[data-set-add]', item); if (f) f.focus({ preventScroll: true }); }
  }
}
/* il puntatore su una voce la porta nell'anteprima; su una scelta, la prova senza sceglierla */
function setHover(e) {
  const item = e.target.closest('.set-item'), k = item && item.dataset.k, it = k && SET_IX[k];
  const o = it && e.target.closest('.set-card[data-opt], .set-hue[data-opt], .hue-sw[data-opt], .segm > button[data-v], .th-card[data-th]');
  const v = !o || o.dataset.opt === '~' ? undefined : it.kind === 'hue' ? Number(o.dataset.opt) : o.dataset.opt !== undefined ? o.dataset.opt : o.dataset.th || setOptV(it, o.dataset.v);
  clearTimeout(SET.hoverT);
  if (!it) { if (PV.try) pvTry(PV.try[0]); return; }
  const go = () => { pvFocus(k); if (v !== undefined) pvTry(k, v); else if (PV.try) pvTry(PV.try[0]); };
  if (PV.focus === k) go(); else SET.hoverT = setTimeout(go, 90);
}

/* —— il montaggio —— */
function settingsMount() {
  if (settingsRoot) return settingsRoot;
  settingsRoot = document.createElement('div'); settingsRoot.className = 'settings';
  settingsRoot.innerHTML = `<div class="set-frame"><nav class="set-nav" aria-label="Sezioni delle impostazioni"><label class="set-find">${ic('search', 14)}<input type="search" data-set-find placeholder="Cerca nelle impostazioni" aria-label="Cerca nelle impostazioni" autocomplete="off" spellcheck="false"><button type="button" data-set-clear aria-label="Azzera ricerca" data-tip="Azzera ricerca" hidden>${ic('close', 12)}</button></label><div class="set-nav-list"></div></nav>`
    + `<div class="set-body" tabindex="-1"><header class="set-head"></header><aside class="set-pv" aria-label="Anteprima dell'aspetto"></aside><div class="set-secs"></div></div></div>`;
  SET.on = thOn().id; pvMount($('.set-pv', settingsRoot)); setDrawNav();
  /* il campo a passi: entrando mostra il numero nudo, uscendo lo prende; tenendo premuto meno o più si va avanti */
  settingsRoot.addEventListener('focusin', (e) => { const t = e.target; if (t.matches('.st-v')) { const box = t.closest('.set-step'); t.value = stepNum(stepSpec(box.dataset.setStep), stepVal(box)); t.select(); } });
  settingsRoot.addEventListener('focusout', (e) => {
    const t = e.target;
    if (t.matches('.st-v')) { const box = t.closest('.set-step'); if (t.value.trim() !== stepNum(stepSpec(box.dataset.setStep), stepVal(box))) stepCommit(box); else stepErr(box, ''); setStepPaint(box, stepVal(box)); }
    else if (t.matches('.sk-in') && !t.hidden) keyCommit(t.closest('.set-key'), true);
  });
  let hold = null; const holdEnd = () => { if (hold) { clearTimeout(hold.t); clearInterval(hold.i); hold = null; } };
  settingsRoot.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('.st-b'); if (!b || b.disabled || e.button) return; const box = b.closest('.set-step'), n = Number(b.dataset.step), h = {}; holdEnd(); hold = h;
    h.t = setTimeout(() => { box._held = true; h.i = setInterval(() => { if (b.disabled || !b.isConnected) holdEnd(); else stepBy(box, n); }, 70); }, 420);
  });
  for (const ev of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(ev, holdEnd);
  settingsRoot.addEventListener('click', setClick);
  settingsRoot.addEventListener('keydown', setKey);
  settingsRoot.addEventListener('pointerdown', setSort);
  settingsRoot.addEventListener('pointerover', setHover);
  settingsRoot.addEventListener('pointerleave', () => { clearTimeout(SET.hoverT); if (PV.try) pvTry(PV.try[0]); });
  settingsRoot.addEventListener('focusin', (e) => { const item = e.target.closest('.set-item'); if (item && SET_IX[item.dataset.k]) { clearTimeout(SET.hoverT); pvFocus(item.dataset.k); } });
  settingsRoot.addEventListener('input', (e) => {
    const t = e.target;
    if (t.matches('[data-set-find]')) { SET.q = t.value; $('.set-find [data-set-clear]', settingsRoot).hidden = !t.value; setGlide(false); setDrawBody(); }
    else if (t.matches('[data-set-kq]')) { SET.kq = t.value; setKeysFilter(); }
    else if (t.matches('.sk-in')) setKeysPaint();
    else if (t.matches('[data-set-text]')) setText(t, false);
    else if (t.matches('[data-snip-text]')) SET.snip.draft = t.value;
  });
  settingsRoot.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-set-text]')) setText(t, true);
    else if (t.matches('[data-set-num]')) { const it = SET_IX[t.dataset.setNum], v = clamp(Math.round(Number(t.value) || 0), it.min, it.max); t.value = v || ''; setPut(it.k, v); }
  });
  roving(settingsRoot, '.set-nav .tree-row', { vertical: true });
  /* ciò che cambia fuori di qui: la luce e il contrasto del sistema, i comandi dell'editor, la larghezza del foglio */
  themeWatch.push(() => { if (thSync()) setRedraw(); else if (settingsRoot.offsetWidth) { pvFigs(); pvPaint(); } });   /* cambiata la luce può cambiare chi è montato */
  matchMedia('(prefers-contrast: more)').addEventListener('change', () => { pvFigs(); pvPaint(); });
  new MutationObserver(setPull).observe(win, { attributes: true, attributeFilter: ['data-toolbar', 'data-hints', 'data-blocks'] });
  prefWatch.push((k) => { if (k === 'motion') setPull(); });
  new ResizeObserver(() => { cancelAnimationFrame(SET.raf); SET.raf = requestAnimationFrame(() => { if (!settingsRoot.offsetWidth) { thLeave(); return; } segms.forEach((x) => { if (settingsRoot.contains(x.el)) x.place(false); }); setGlide(false); pvPaint(); }); }).observe(settingsRoot);
  setDrawBody();
  return settingsRoot;
}
function settingsOpen() {
  setPull();
  const sp = PANES.find((p) => p.kind === 'settings'); if (sp) sp.bar.bind($('.set-body', settingsRoot));
  requestAnimationFrame(() => { segms.forEach((x) => { if (settingsRoot.contains(x.el)) x.place(false); }); setGlide(false); pvFigs(); pvPaint(); pvClock(); });
}
