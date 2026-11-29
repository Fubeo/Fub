/* ——— le impostazioni: l'anteprima ———
   Un piccolo simulatore che resta sott'occhio mentre si sceglie. Tre cose:
     · la finestrina (.pw): Fub in miniatura, tutta in em. Fa da scena e da figura dentro le card.
     · le scene: { html(), paint(el, get) }. html() disegna una volta; paint() riallinea ai valori,
       dove get(k) dà il valore in prova, se il puntatore ne sta provando uno, o quello scelto.
     · le figure delle card (pvArt): un disegno per ogni scelta, fatto di HTML e CSS.
   Una scena nuova è una voce in PV_SCENES più i suoi stili in settings.css; una voce la chiede con `scene`. */
const PV = { el: null, stage: null, scene: null, focus: null, try: null, tick: 0, n: 0 };

/* —— il colore: da OKLCH a esadecimale, calando l'intensità finché sta nello schermo —— */
function oklchHex(L, C, h) {
  const rad = h * Math.PI / 180;
  for (let c = C; ; c -= 0.004) {
    const a = c * Math.cos(rad), b = c * Math.sin(rad);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
    const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s];
    if (c <= 0 || rgb.every((v) => v >= -0.0005 && v <= 1.0005)) return '#' + rgb.map((v) => { v = clamp(v, 0, 1); v = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055; return Math.round(v * 255).toString(16).padStart(2, '0'); }).join('');
  }
}
const hexA = (hex, a) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ')} / ${a})`;
/* la famiglia dell'accento per una tinta: chiarezza e intensità sono quelle misurate sul verde di serie (tinta 160), che resta il suo */
const PV_TINT = { 160: {
  day: { accent: '#006e46', soft: '#00603c', wash: '#cceeda', contrast: '#f9fdfb', ink: '#8fe0b5', edAcc: '#006e46', edInk: '#00573a', edWash: '#d8f0e3' },
  night: { accent: '#53c48e', soft: '#75d9a6', wash: '#033d26', contrast: '#021109', ink: '#006e46', edAcc: '#55c690', edInk: '#7fd8ad', edWash: '#0d3a26' } } };
function tintOf(h) {
  if (PV_TINT[h]) return PV_TINT[h];
  const x = (L, C) => oklchHex(L, C, h), a = x(0.475, 0.108);
  return (PV_TINT[h] = {
    day: { accent: a, soft: x(0.431, 0.099), wash: x(0.919, 0.045), contrast: x(0.99, 0.005), ink: x(0.843, 0.1), edAcc: a, edInk: x(0.404, 0.088), edWash: x(0.934, 0.031) },
    night: { accent: x(0.741, 0.131), soft: x(0.811, 0.12), wash: x(0.319, 0.07), contrast: x(0.159, 0.03), ink: a, edAcc: x(0.747, 0.131), edInk: x(0.814, 0.106), edWash: x(0.312, 0.061) } });
}
const sysDark = () => matchMedia('(prefers-color-scheme: dark)').matches;
const sysContrast = () => matchMedia('(prefers-contrast: more)').matches;

/* —— la finestrina —— */
const PW_RAIL = [['files', 'folder'], ['search', 'search'], ['graph', 'graph'], ['tags', 'tag'], ['calendar', 'calendar']];
const PW_PARTS = [['chrome.rail.visible', 'rail'], ['chrome.sidebar.visible', 'side'], ['chrome.inspector.visible', 'insp'], ['chrome.toolbar.visible', 'tools'], ['chrome.formatbar.visible', 'tray'], ['chrome.status.visible', 'status']];
function pwHTML() {
  return `<div class="pw"><div class="pw-in"><div class="pw-sys"><b></b><span></span><i></i><i></i><i></i></div><div class="pw-body">`
    + `<div class="pw-rail">${PW_RAIL.map(([id, i]) => `<i data-r="${id}">${ic(i, 12)}</i>`).join('')}<span></span><i>${ic('settings', 12)}</i></div>`
    + `<div class="pw-side"><div class="pw-tools"><i></i><i></i><span></span><i></i></div><u></u><u></u><u class="on"></u><u></u><u></u><u></u></div>`
    + `<div class="pw-main"><div class="pw-tabs"><b></b><b class="on"></b><b></b><b class="pw-st"></b><span></span><span class="pw-wc"><i></i><i></i><i></i></span></div>`
    + `<div class="pw-sheet"><div class="pw-tray"><i></i><i></i><i></i><s></s><i></i><i></i></div><div class="pw-page"><h6></h6><p></p><p class="lk"></p><p></p><p></p><p></p></div><div class="pw-status"><i></i><span></span><i></i></div></div></div>`
    + `<div class="pw-insp"><u></u><u></u><u></u><u></u></div></div></div></div>`;
}
/* o: { k: la voce che la figura sta mostrando (lì l'anteprima di un tema non si mette di mezzo) · theme, light: una card della galleria, che mostra quel tema in quella luce } */
function pwPaint(w, get, o = {}) {
  const d = w.dataset, th = get('appearance.theme'), c = get('appearance.contrast'), tried = o.k || (PV.try && PV.try[0]), put = (k, v) => v == null ? w.style.removeProperty(k) : w.style.setProperty(k, v);
  const dark = o.light ? o.light === 'dark' : tried !== 'appearance.theme' && thForced() ? isDark() : th === 'system' ? sysDark() : th === 'dark';
  /* il tema che monterebbe in quella luce: quello chiesto, se la offre, altrimenti Scrittoio */
  const T = thFor(thOf(o.theme || (SET.pre && tried !== 'appearance.theme-id' ? SET.pre.id : get('appearance.theme-id'))), dark ? 'dark' : 'light'), hue = get('appearance.accent');
  const a = tintOf(hue === 160 ? thHue(T) : hue)[dark ? 'night' : 'day'], high = c === 'system' ? sysContrast() : c === 'high', P = thPw(T, dark, high), N = T.id === TH_NOTTE;
  d.l = dark ? 'dark' : 'light'; d.c = high ? 'high' : 'normal';
  for (const n of TH_NAMES.p) put(n, P ? P[n] : null);
  put('--p-acc', a.accent); put('--p-sel', hexA(a.accent, dark ? 0.22 : 0.14)); put('--p-wash', a.wash);
  d.bars = get('appearance.bars'); d.dens = get('appearance.density'); d.frame = get('chrome.frame'); d.start = get('files.startup') || 'prev';
  put('--k', get('chrome.compactness')); put('--z', get('appearance.zoom'));
  for (const [k, n] of PW_PARTS) d[n] = get(k) ? 'on' : 'off';
  put('--p-r', N ? `${get(TH_NOTTE + ':raggio') * 0.075}em` : null);
  if (N) { d.filo = get(TH_NOTTE + ':bordi') ? 'on' : 'off'; d.trama = get(TH_NOTTE + ':trama'); } else { delete d.filo; delete d.trama; }
  const order = get('chrome.rail.order'), hide = get('chrome.rail.hidden');
  $$('.pw-rail [data-r]', w).forEach((el) => { const i = order.indexOf(el.dataset.r); el.style.order = i < 0 ? 9 : i; el.hidden = hide.includes(el.dataset.r); });
}
/* le finestrine dentro le card: ognuna mostra «che cosa succede se scelgo questa», col resto com'è adesso; «Come il sistema» ne affianca due */
function pvFigs(box = settingsRoot) {
  if (!box) return;
  $$('.fg-win[data-fk]', box).forEach((f) => { const k = f.dataset.fk, v = f.dataset.fv; $$('.pw', f).forEach((w, i) => pwPaint(w, (q) => q !== k ? setGet(q) : v !== 'system' ? v : k === 'appearance.theme' ? (i ? 'dark' : 'light') : (i ? 'high' : 'normal'), { k })); });
  $$('.fg-win[data-ft]', box).forEach((f) => { const T = thOf(f.dataset.ft); $$('.pw', f).forEach((w, i) => pwPaint(w, setGet, { theme: T.id, light: T.lights[i] })); });
  $$('.set-fig[data-dyn]', box).forEach((f) => { const el = f.closest('.set-item'), it = el && SET_IX[el.dataset.k]; if (it) f.innerHTML = pvArt(it, f.parentElement.dataset.opt); });
}

/* —— come si scrive un link nuovo: la nota aperta è Progetti/Concerto/Scaletta, il bersaglio Persone/Anna —— */
const pvLink = (style, format) => style === 'wiki' ? (format === 'shortest' ? '[[Anna]]' : '[[Persone/Anna]]') : format === 'absolute' ? '[Anna](Persone/Anna.md)' : '[Anna](../../Persone/Anna.md)';
const pvDate = (f) => ({ iso: '2026-11-26', dmy: '26/11/2026', mdy: '11/26/2026', ymd: '2026/11/26' })[f];
const pvHour = (f) => f === 'h12' ? '6:30 PM' : '18:30';
const PV_DAYS = ['D', 'L', 'M', 'M', 'G', 'V', 'S'];
const pvFirst = (v) => ({ mon: 1, sat: 6, sun: 0 })[v] ?? 1;

/* —— le figure delle card —— */
function pvArt(it, v) {
  const a = it.art, f = it.face, fg = (cls, inner, extra = '') => `<span class="set-art fg-${cls}" data-v="${esc(v)}"${extra}>${inner}</span>`;
  if (a === 'win') return `<span class="set-art fg-win" data-fk="${it.k}" data-fv="${esc(v)}">${pwHTML()}${v === 'system' && (it.k === 'appearance.theme' || it.k === 'appearance.contrast') ? pwHTML() : ''}</span>`;
  if (a === 'tx') {
    if (f === 'read' || f === 'ui' || f === 'mono') return fg('face', `<b>Ag</b><i>${f === 'mono' ? 'fn(x) → 0' : f === 'ui' ? 'Apri accanto' : 'Le luci arrivano'}</i>`, ` style="font-family:${esc(setFont(v, f))}"`);
    if (f === 'mode') return fg('mode', v === 'source' ? '<b># Scaletta</b><i>Le **luci** arrivano<u></u></i>' : `<b>Scaletta</b><i>Le <strong>luci</strong> arrivano${v === 'reading' ? '' : '<u></u>'}</i>`);
    if (f === 'reveal') { const e = v === 'mai' ? '' : '<em>**</em>', r = v === 'riga' ? ['<em>[[</em>', '<em>]]</em>'] : ['', '']; return fg('rev', `<i>Le ${e}<strong>lu<u></u>ci</strong>${e}</i><i>da ${r[0]}<a>Prestiti</a>${r[1]}</i>`); }
    if (f === 'link') return fg('code', `<code>${v === 'wiki' ? '[[Anna]]' : '[Anna](Anna.md)'}</code>`);
    if (f === 'path') return fg('code', `<code>${esc(pvLink(setGet('files.link-style'), v))}</code>`);
    if (f === 'date') return fg('code', `<code>${pvDate(v)}</code>`);
    if (f === 'clock') return fg('clock', `<b>${pvHour(v)}</b>`);
  }
  if (a === 'diagram') return fg('dia', '<i></i><s></s><i></i><s></s><i></i>');
  if (a === 'doc') return fg('doc', '<i><b></b><u></u><u></u><u></u></i>');
  if (a === 'bar') return fg('bar', `<span>${'<i></i>'.repeat(v === 'completa' ? 11 : v === 'compatta' ? 4 : 0)}</span><u></u><u class="s"></u><u></u>`);
  if (a === 'peek') return fg('peek', '<i><u></u><u class="l"></u><u></u></i><b><u></u><u></u></b>');
  if (a === 'props') return fg('props', v === 'source' ? '<code>---</code><code>stato: in corso</code><code>---</code><b></b>' : `${v === 'visible' ? '<i><u></u><u></u></i><i><u></u><u></u></i>' : ''}<b></b><s></s><s></s>`);
  if (a === 'week') { const d0 = pvFirst(v); return fg('week', Array.from({ length: 7 }, (_, i) => { const d = (d0 + i) % 7; return `<i${d === 0 || d === 6 ? ' class="we"' : ''}>${PV_DAYS[d]}</i>`; }).join('')); }
  return '';
}

/* —— le scene —— */
const PE_DOC = `<div class="pe-ln pe-t"><i class="pe-h"></i><span class="mk r"># </span>Scaletta del concerto</div>`
  + `<div class="pe-ln pe-cur"><i class="pe-h"></i>Le <span class="mk e">**</span><b>lu<i class="pe-a1"></i>ci</b><span class="mk e">**</span> arrivano da <a><span class="mk r">[[</span>Prestiti<span class="mk r">]]</span></a> giovedì<i class="pe-a2"></i>.<i class="pe-caret"></i></div>`
  + `<div class="pe-ln pe-long"><i class="pe-h"></i>Il palco si monta venerdì mattina, <mark>prima che arrivi</mark> il furgone degli strumenti.</div>`
  + `<div class="pe-ln"><i class="pe-h"></i>Prove con l'<span class="sp">orchesta</span> alle nove, <span class="mk o">**</span><b class="pe-open">puntuali</b><span class="pe-ghost">**</span></div>`;
const PE_SRC = [['---'], ['stato: in corso'], ['---'], ['# Scaletta del concerto', 0, 1], [''], ['- Le **luci** arrivano da [[Prestiti]]', 0, 1], ['- giovedì, col furgone', 1], ['- Il palco si monta venerdì']]
  .map(([t, lv, fold], i) => `<div class="sl"><i class="ln">${i + 1}</i><i class="fd${fold ? ' y' : ''}"></i>${lv ? '<i class="in"><i class="ig"></i></i>' : ''}<span>${esc(t)}</span></div>`).join('');
const PX_PATH = [[1, 1], [2, 1], [2, 2], [3, 2], [3, 1], [1, 2]];
const PV_SCENES = {
  /* Fub intero: luce, tinta, barre, spazio, ciò che si vede; `cam` stringe sull'angolo del foglio per le voci del tema */
  win: {
    html: () => `<div class="sc sc-win">${pwHTML()}</div>`,
    paint: (el, get) => { const w = $('.pw', el), it = PV.focus && SET_IX[PV.focus]; pwPaint(w, get); w.dataset.cam = (it && it.cam) || ''; },
  },
  /* un foglio vero, in scala: carattere, corpo, interlinea e misura sono quelli scelti */
  foglio: {
    html: () => `<div class="sc sc-foglio"><div class="pf-ui"><span class="on">Scaletta</span><span>Prestiti</span><i></i><b>Azione</b></div><div class="pf-clip"><div class="pf-paper"><div class="pf-ruler"><i></i><span></span></div><h4>Il foglio, così com'è</h4><p>Carattere, corpo, interlinea e giustezza sono quelli scelti qui sotto. Un <a>collegamento</a> prende il colore dell'accento, e una riga piena dice quanto è lunga la misura: l'occhio deve tornare a capo senza perdersi.</p><pre>fub apri "Scaletta del concerto"</pre><p>Le luci arrivano giovedì, col furgone dei prestiti; il palco si monta venerdì mattina, prima delle prove.</p></div></div></div>`,
    paint: (el, get) => {
      const paper = $('.pf-paper', el), clip = $('.pf-clip', el), put = (k, v) => el.style.setProperty(k, v);
      put('--ff', setFont(get('appearance.font'), 'read')); put('--fu', setFont(get('appearance.font-ui'))); put('--fm', setFont(get('appearance.font-mono'), 'mono'));
      paper.style.fontSize = `${get('appearance.body')}px`; paper.style.lineHeight = get('appearance.line-height'); paper.style.setProperty('--ms', get('appearance.measure'));
      $('.pf-ruler span', el).textContent = `${get('appearance.measure')} caratteri`;
      paper.style.transform = 'none'; const s = paper.offsetWidth ? Math.min(1, clip.clientWidth / paper.offsetWidth) : 1; paper.style.transform = `scale(${s.toFixed(4)})`;
      $('.pv-scale', PV.el).textContent = s > 0.995 ? 'Grandezza reale' : `In scala ${Math.round(s * 100)}%`;
    },
  },
  /* il foglio mentre si scrive: barra, proprietà, segni, cursore, menu; le voci del Sorgente lo voltano in Sorgente */
  scrittura: {
    html: () => `<div class="sc sc-pe"><div class="pe-bar">${'<i></i>'.repeat(4)}<s></s>${'<i class="x"></i>'.repeat(9)}<span></span><i></i></div>`
      + `<div class="pe-paper"><div class="pe-props"><span>stato</span><b>in corso</b><span>data</span><b>26 nov 2026</b></div><pre class="pe-yaml">---\nstato: in corso\ndata: 2026-11-26\n---</pre>`
      + `<div class="pe-doc">${PE_DOC}</div><div class="pe-src">${PE_SRC}</div><div class="pe-vim">-- NORMAL --</div>`
      + `<div class="pe-mini s" data-for="editor.minibar"><b>G</b><i>C</i><u>S</u><s></s><span></span><span></span></div>`
      + `<div class="pe-menu" data-for="editor.minibar"><div class="pe-mini c"><b>G</b><i>C</i><u>S</u><s></s><span></span></div><span>Taglia</span><span>Copia</span><span>Incolla</span><span>Commenta</span></div>`
      + `<div class="pe-slash" data-for="editor.slash editor.slash.sections editor.slash.hidden"><div class="pe-sl-l">/<i></i></div><div class="pe-sl-m"></div></div>`
      + `<div class="pe-peek" data-for="editor.link-click"><small></small><b>Prestiti</b><p></p><p></p><p></p></div>`
      + `<div class="pe-card" data-for="editor.link-preview-ctrl"><kbd>Ctrl</kbd><b>Prestiti</b><p></p><p></p></div></div>`
      + `<div class="pe-hint"><kbd>Esc</kbd> seleziona il blocco <kbd>/</kbd> un blocco <kbd>@</kbd> una persona</div></div>`,
    paint: (el, get) => {
      const d = el.dataset, f = PV.focus, it = f && SET_IX[f], on = (k) => get(k) ? 'on' : 'off', mb = get('editor.minibar');
      d.mode = it && it.src ? 'src' : f === 'editor.default-mode' ? { live_preview: 'live', source: 'src', reading: 'read' }[get(f)] : 'live';
      d.rev = get('editor.live-reveal'); d.props = get('editor.properties'); d.bar = get('editor.toolbar'); d.click = get('editor.link-click'); d.in = get('editor.indent');
      for (const [k, n] of [['editor.hints', 'hints'], ['editor.blocks', 'blocks'], ['editor.guide', 'guide'], ['editor.spellcheck', 'spell'], ['editor.wrap', 'wrap'], ['editor.rtl', 'rtl'], ['editor.typewriter', 'tw'], ['editor.cursor-blink', 'blink'], ['editor.cursor-smooth', 'smooth'], ['editor.line-numbers', 'ln'], ['editor.indent-guides', 'ig'], ['editor.fold-gutter', 'fd'], ['editor.vim', 'vim'], ['editor.slash', 'slash'], ['editor.link-preview-ctrl', 'ctrl']]) d[n] = on(k);
      d.sel = f === 'editor.minibar' ? 'on' : 'off'; d.minisel = mb === 'always' || (mb === 'auto' && d.bar !== 'completa') ? 'on' : 'off'; d.minictx = mb === 'off' ? 'off' : 'on';
      const hid = get('editor.slash.hidden');
      $('.pe-sl-m', el).innerHTML = `<small>Suggeriti</small>${get('editor.slash.sections').slice(0, 5).map((s, i) => `<span${i ? '' : ' class="on"'}>${esc(s)}</span>`).join('')}${hid.length ? `<small>${hid.length === 1 ? '1 voce nascosta' : hid.length + ' voci nascoste'}</small>` : ''}`;
      const line = $('.pe-cur', el), at = $(f === 'editor.cursor-smooth' && PV.n % 2 ? '.pe-a2' : '.pe-a1', el);
      if (line.offsetWidth) $('.pe-caret', el).style.left = `${(at.offsetLeft / line.offsetWidth * 100).toFixed(2)}%`;
    },
  },
  /* una formula: disegnata, o col suo LaTeX sotto e gli aiuti che si scelgono */
  formula: {
    html: () => `<div class="sc sc-fx"><div class="fx-paper"><p>L'intensità cala col quadrato della distanza:</p><div class="fx-math"><i>I</i> = <span class="fx-frac"><b><i>P</i></b><b>4π<i>r</i><sup>2</sup></b></span><u></u></div><div class="fx-src"><code>I = \\frac{P}{4\\pi r^2} \\a<u></u></code><div class="fx-pop"><span class="on">\\alpha</span><span>\\approx</span><span>\\angle</span></div><div class="fx-pal"><i>α</i><i>β</i><i>π</i><i>∑</i><i>∫</i><i>√</i><i>≤</i><i>→</i></div></div></div></div>`,
    paint: (el, get) => { el.dataset.src = get('editor.math.source') ? 'on' : 'off'; el.dataset.help = get('editor.math.help'); },
  },
  /* un foglio di calcolo: il segno sulle celle copiate e la selezione che va alla cella nuova */
  griglia: {
    html: () => `<div class="sc sc-gx"><div class="gx-grid">${['', 'A', 'B', 'C', 'D'].map((c) => `<b>${c}</b>`).join('')}${[['Voce', 'Ore', 'Costo', 'Chi'], ['Luci', '6', '240', 'Anna'], ['Palco', '9', '410', 'Leo'], ['Furgone', '3', '95', 'Ida']].map((r, i) => `<b>${i + 1}</b>${r.map((c) => `<span>${c}</span>`).join('')}`).join('')}<i class="gx-copy"></i><i class="gx-sel"></i></div></div>`,
    paint: (el, get) => {
      const [x, y] = PX_PATH[PV.n % PX_PATH.length], sel = $('.gx-sel', el), put = (k, v) => sel.style.setProperty(k, v);
      el.dataset.mark = get('editor.grid.copy-mark'); put('--x', x); put('--y', y); put('--ms', `${{ quick: 90, normal: 160, soft: 300, none: 0 }[get('editor.grid.selection-speed')]}ms`);
    },
  },
  /* il vault nell'esplora: dove nascono le note, che cosa si vede, come si scrive un link */
  vault: {
    html: () => `<div class="sc sc-pt"><div class="pt-tree">`
      + `<div class="pt-r"><i class="cv o"></i><span>Progetti</span></div><div class="pt-r d1"><i class="cv o"></i><span>Concerto</span></div>`
      + `<div class="pt-r d2 pt-idx"><i class="nt"></i><span>Concerto.md</span><em>pagina della cartella</em></div><div class="pt-r d2 pt-open"><i class="nt"></i><span>Scaletta</span></div>`
      + `<div class="pt-r d2 pt-thumb"><i class="th"></i><span>Palco.raw</span></div><div class="pt-r d2 pt-xmp"><i class="nt"></i><span>Palco.xmp</span></div>`
      + `<div class="pt-r pt-att"><i class="cv"></i><span></span><em>allegati</em></div><div class="pt-r pt-ppl"><i class="cv"></i><span></span><em>@ persone</em></div><div class="pt-r pt-typ"><i class="cv"></i><span></span><em>tipi</em></div>`
      + `<div class="pt-r pt-exc"><i class="cv"></i><span></span><em>esclusa</em></div><div class="pt-r pt-dot"><i class="cv"></i><span>.obsidian</span></div>`
      + `<div class="pt-r pt-new"><i class="nt"></i><span></span><em>nota nuova</em></div><div class="pt-r pt-trash"><i class="tr"></i><span>Cestino</span><em></em></div></div>`
      + `<div class="pt-link"><small>Trascini Anna nella Scaletta</small><code></code></div></div>`,
    paint: (el, get) => {
      const d = el.dataset, on = (k) => get(k) ? 'on' : 'off', name = (sel, v) => { const r = $(sel, el); r.hidden = !v; $('span', r).textContent = v; }, exc = get('files.excluded'), nf = get('files.new-folder');
      d.reveal = on('files.auto-reveal'); d.dot = on('files.show-hidden'); d.idx = on('files.legacy-folder-pages'); d.thumb = on('craft.tree-thumbnails'); d.xmp = on('craft.tree-show-xmp');
      name('.pt-att', get('files.attachments')); name('.pt-ppl', get('files.people-folder')); name('.pt-typ', get('files.types-folder')); name('.pt-exc', exc[exc.length - 1] || '');
      name('.pt-new', `${nf ? nf.replace(/\/+$/, '') + '/' : ''}Senza titolo.${get('files.new-ext') || 'md'}`);
      d.trash = get('files.trash'); $('.pt-trash em', el).textContent = d.trash === 'system' ? 'del sistema' : 'del vault';
      $('.pt-link code', el).textContent = pvLink(get('files.link-style'), get('files.link-format'));
    },
  },
  /* il calendario, l'orologio e una data scritta nelle proprietà */
  data: {
    html: () => `<div class="sc sc-pd"><div class="pd-cal"><b>novembre 2026</b><div class="pd-w"></div><div class="pd-g"></div></div><div class="pd-side"><div class="pd-clock"><b></b><small>sabato 21 novembre</small></div><div class="pd-prop"><span>data</span><b></b></div></div></div>`,
    paint: (el, get) => {
      const d0 = pvFirst(get('locale.first-day')), lead = (7 - d0) % 7;   // il primo novembre 2026 è domenica
      $('.pd-w', el).innerHTML = Array.from({ length: 7 }, (_, i) => `<i>${PV_DAYS[(d0 + i) % 7]}</i>`).join('');
      $('.pd-g', el).innerHTML = '<i></i>'.repeat(lead) + Array.from({ length: 30 }, (_, i) => `<i${i === 20 ? ' class="on"' : (i % 7 === 0 || i % 7 === 6) ? ' class="we"' : ''}>${i + 1}</i>`).join('');
      $('.pd-clock b', el).textContent = pvHour(get('locale.hour-cycle')); $('.pd-prop b', el).textContent = pvDate(get('properties.date-format'));
    },
  },
  /* un commento, con la firma che Fub ci scrive accanto */
  firma: {
    html: () => `<div class="sc sc-fm"><div class="fm-paper"><p>Le <mark>luci arrivano giovedì</mark>, col furgone dei prestiti.</p><p>Il palco si monta venerdì mattina.</p></div><div class="fm-note"><b></b><small>oggi, 18:30</small><p>Confermato con chi presta il furgone?</p></div></div>`,
    paint: (el, get) => {
      const name = get('profile.name').trim(), how = get('comments.author');
      const who = !name || how === 'none' ? 'Senza nome' : how === 'initials' ? name.split(/\s+/).map((w) => w[0].toUpperCase()).join('') : name;
      $('.fm-note b', el).textContent = who; el.dataset.anon = who === 'Senza nome' ? 'on' : 'off';
    },
  },
};

/* —— il pannello —— */
function pvMount(el) {
  PV.el = el;
  el.innerHTML = `<div class="pv-top"><span class="pv-tag">Anteprima</span><span class="pv-try" hidden>Prova</span><span class="grow"></span><span class="pv-scale"></span><button type="button" class="pv-play" hidden>${ic('play', 12)}Riproduci</button><button type="button" class="pv-fold" aria-expanded="true" aria-label="Ripiega l'anteprima" data-tip="Ripiega l'anteprima">${ic('caret-up', 14)}</button></div><div class="pv-stage" aria-hidden="true"></div><div class="pv-cap" aria-live="off"></div>`;
  PV.stage = $('.pv-stage', el);
  new ResizeObserver(() => { if (PV.scene === 'foglio' && el.isConnected) pvPaint(); }).observe(PV.stage);   /* il foglio in scala segue il riquadro */
  document.fonts.addEventListener('loadingdone', () => { if (el.isConnected) pvPaint(); });
}
const pvSceneOf = (it) => it && (it.scene || (SET_PAGES[it.page] || {}).scene);
function pvShow(name) {
  const pv = PV.el; if (!pv) return;
  pv.hidden = !name; settingsRoot.classList.toggle('has-pv', !!name);
  if (!name) { PV.scene = null; pvClock(); return; }
  if (name !== PV.scene) {
    PV.scene = name; PV.n = 0; pv.dataset.scene = name; PV.stage.innerHTML = PV_SCENES[name].html(); $('.pv-scale', pv).textContent = '';
    if (!reduced()) PV.stage.firstElementChild.animate([{ opacity: 0 }, { opacity: 1 }], 140);
  }
  pvPaint(); pvClock();
}
function pvPaint() {
  if (!PV.el || PV.el.hidden || !PV.scene) return;
  const it = PV.focus && SET_IX[PV.focus], st = PV.stage;
  $$('[data-for]', st).forEach((el) => { el.hidden = !PV.focus || !el.dataset.for.split(' ').includes(PV.focus); });
  PV_SCENES[PV.scene].paint(st.firstElementChild, setEff);
  $$('.pv-hl', st).forEach((el) => el.classList.remove('pv-hl'));
  if (it && it.hl && pvSceneOf(it) === PV.scene) $$(it.hl, st).forEach((el) => el.classList.add('pv-hl'));
  st.classList.toggle('idle', !!it && (pvSceneOf(it) || 'none') === 'none');
  $('.pv-play', PV.el).hidden = !(it && it.play);
  pvCap();
}
/* la didascalia: la voce sotto mano, il valore (o quello in prova), che cosa scrivi e che cosa ottieni */
function pvCap() {
  const it = PV.focus && SET_IX[PV.focus], cap = $('.pv-cap', PV.el), tag = $('.pv-try', PV.el);
  if (!it) { tag.hidden = true; cap.innerHTML = `<p class="pv-idle">Passa su una voce: qui vedi che cosa cambia.</p>`; return; }
  const v = setEff(it.k), trying = !!PV.try && PV.try[0] === it.k && !setSame(PV.try[1], setGet(it.k)); tag.hidden = !trying;
  const io = it.ex ? `<div class="pv-io"><span><small>Scrivi</small><code>${esc(it.ex[0])}</code></span><i>→</i><span><small>${it.exLabel || 'Ottieni'}</small><code>${esc(v ? it.ex[1] : it.exOff ?? it.ex[0])}</code></span></div>` : '';
  const note = it.live ? '<span class="pv-note live">Dal vivo: vale anche su questa finestra</span>' : it.restart ? '<span class="pv-note">Vale dal prossimo avvio</span>' : '';
  cap.innerHTML = `<b>${esc(it.t)}</b>${it.kind === 'act' ? '' : `<span class="pv-val">${esc(setLabel(it, v))}</span>`}${it.d ? `<p>${setMd(it.d)}</p>` : ''}${io}${setMod(it.k) && !trying ? `<span class="pv-note">Predefinito: ${esc(setLabel(it, it.def))}</span>` : ''}${note}`;
}
function pvFocus(k) {
  if (k === PV.focus) return;
  PV.focus = k; PV.n = 0; if (!PV.el || PV.el.hidden) return;
  const sc = pvSceneOf(SET_IX[k]);
  if (sc && sc !== 'none' && sc !== PV.scene) pvShow(sc); else { pvPaint(); pvClock(); }
}
function pvTry(k, v) {
  const t = v === undefined ? null : [k, v];
  if (!PV.try && !t) return; if (PV.try && t && PV.try[0] === k && setSame(PV.try[1], v)) return;
  PV.try = t; pvPaint();
}
/* il solo orologio dell'anteprima: batte finché c'è qualcosa che si muove da sé, e si ferma con la scheda */
function pvStop() { clearInterval(PV.tick); PV.tick = 0; }
function pvClock() {
  const need = !!PV.el && !PV.el.hidden && (PV.scene === 'griglia' || PV.focus === 'editor.cursor-smooth');
  if (!need) return pvStop();
  if (!PV.tick) PV.tick = setInterval(() => { if (!settingsRoot.isConnected) return pvStop(); PV.n++; pvPaint(); }, 1100);
}
/* «Riproduci»: il foglio che si apre, col passo scelto per le animazioni */
function pvPlay() {
  const sh = PV.stage && $('.pw-sheet', PV.stage); if (!sh) return;
  const m = setEff('appearance.motion'), none = m === 'reduced' || (m === 'system' && matchMedia('(prefers-reduced-motion: reduce)').matches), calm = m === 'calm';
  sh.getAnimations().forEach((a) => a.cancel());
  if (none) sh.animate([{ opacity: 0 }, { opacity: 0, offset: 0.98 }, { opacity: 1 }], { duration: 180 });
  else sh.animate([{ opacity: 0, transform: 'translateY(2.2em) scale(0.96)' }, { opacity: 1, transform: 'none' }], { duration: calm ? 260 : 480, easing: calm ? 'cubic-bezier(0.2, 0.7, 0.2, 1)' : 'cubic-bezier(0.34, 1.56, 0.64, 1)' });
}
