/* ——— la plancia del grafo: la modalità «Modifica» ———
   Nell'app è physics-panel.ts: un ingranaggio, una finestrella sopra il disegno, diciassette cursori in fila coi nomi
   del motore. Qui è una plancia accanto al disegno, che non lo copre, a due livelli.
   Subito in vista, per chiunque: i preset (sei, ognuno col suo piccolo grafo vivo: forze e aspetto insieme) e quattro
   comandi detti a parole — Distanza, Legami, Agitazione, Etichette.
   Sotto «Regolazioni avanzate», chiuso finché non lo apri: tutte le manopole, in sezioni che dicono in testa che cosa
   vale adesso, col loro «Reimposta». Ogni manopola porta la tacca del valore del preset; un doppio clic ce la riporta.
   In fondo il tempo (pausa, un passo, più piano, più svelto) col polso del grafo: l'energia che scende fino alla quiete.
   Non ci sono «stati della materia» da scegliere: solido, liquido e gas vengono fuori da soli muovendo agitazione,
   attrito, legami, repulsione e richiamo al centro. Una figura piccola accanto all'agitazione dice come si sta comportando. */
const pct = (v) => `${Math.round(v * 100)}%`, times = (v) => `×${String(Number(v.toFixed(2))).replace('.', ',')}`, pxs = (v) => `${Math.round(v)} px/s`;
const word = (...steps) => (v) => { for (let i = 0; i < steps.length - 1; i += 2) if (v < steps[i]) return steps[i + 1]; return steps[steps.length - 1]; };
/* i quattro comandi in vista: una parola al posto del numero, e ai due capi che cosa vuol dire andare di là */
const MAINS = { spread: ['vicine', 'lontane'], springStiffness: ['sciolti', 'rigidi'], temperature: ['ferma', 'in tempesta'], labelDensity: ['nessuna', 'tutte'] };
const KNOBS = {
  spread: { g: 'physics', label: 'Distanza', min: 0.5, max: 2.5, step: 0.01, fmt: word(0.68, 'strette', 0.92, 'raccolte', 1.12, 'comode', 1.6, 'ariose', 'larghe'), tip: 'Allarga o stringe tutta la disposizione, tenendo le proporzioni' },
  springStiffness: { g: 'physics', label: 'Legami', min: 0.002, max: 1, step: 0.01, log: true, fmt: word(0.008, 'sciolti', 0.05, 'molli', 0.22, 'morbidi', 0.55, 'tesi', 'rigidi'), tip: 'Rigidità dei legami: da sciolti (ogni nota per conto suo) a rigidi come aste' },
  temperature: { g: 'physics', label: 'Agitazione', min: 0, max: 900, step: 5, pow: 2, fmt: word(1, 'ferma', 40, 'un respiro', 160, 'mossa', 420, 'vivace', 'in tempesta'), tip: 'Energia che entra nei nodi: a zero il grafo va a posto e si ferma' },
  labelDensity: { g: 'graphics', label: 'Etichette', min: 0, max: 1, step: 0.01, fmt: word(0.02, 'nessuna', 0.3, 'solo gli snodi', 0.65, 'le principali', 0.9, 'molte', 'tutte') },
  repulsion: { g: 'physics', label: 'Repulsione', min: 100, max: 20000, step: 100, log: true, tip: 'Quanto i nodi si tengono lontani l\'uno dall\'altro' },
  baseLength: { g: 'physics', label: 'Lunghezza dei legami', min: 30, max: 400, step: 2, fmt: (v) => `${Math.round(v)} px` },
  gravity: { g: 'physics', label: 'Richiamo al centro', min: 0, max: 0.2, step: 0.002, tip: 'Tiene insieme il grafo e le note isolate; un filo c\'è sempre, così niente si perde' },
  swirl: { g: 'physics', label: 'Vortice', min: -2, max: 2, step: 0.05, fmt: (v) => (v ? `${v > 0 ? 'orario' : 'antiorario'} ${String(Math.abs(Number(v.toFixed(2)))).replace('.', ',')}` : 'fermo'), tip: 'Tutto gira attorno al centro' },
  springDamping: { g: 'physics', label: 'Smorzamento dei legami', min: 0, max: 1, step: 0.01, fmt: pct, tip: 'A zero i legami oscillano a lungo, a cento non oscillano mai' },
  degreeWeight: { g: 'physics', label: 'Peso degli snodi', min: 0, max: 3, step: 0.05, tip: 'Chi ha molti legami pesa di più e si muove piano' },
  bounce: { g: 'physics', label: 'Rimbalzo', min: 0, max: 1, step: 0.01, fmt: pct, tip: 'Quanto rimbalzano due nodi che si urtano' },
  friction: { g: 'physics', label: 'Attrito', min: 0.5, max: 0.999, step: 0.001, flip: true, fmt: word(0.9, 'melassa', 0.94, 'forte', 0.97, 'medio', 0.99, 'leggero', 'ghiaccio'), tip: 'Quanta velocità si perde a ogni passo: con poco attrito i nodi scivolano a lungo' },
  maxSpeed: { g: 'physics', label: 'Velocità massima', min: 100, max: 4000, step: 100, fmt: pxs },
  cooling: { g: 'physics', label: 'Quiete', min: 0.9, max: 0.999, step: 0.001, fmt: (v) => `in ${(Math.log(0.02) / Math.log(v) / 60).toFixed(1).replace('.', ',')} s`, tip: 'In quanto tempo una disposizione si raffredda e si ferma' },
  nodeSize: { g: 'graphics', label: 'Grandezza', min: 0.5, max: 2.5, step: 0.05, fmt: times },
  sizeByDegree: { g: 'graphics', label: 'Risalto degli snodi', min: 0, max: 2, step: 0.05, fmt: word(0.05, 'tutti uguali', 0.8, 'poco', 1.25, 'di serie', 'molto'), tip: 'Quanto cresce un nodo col numero dei suoi legami' },
  wobble: { g: 'graphics', label: 'Gelatina', min: 0, max: 1, step: 0.01, fmt: pct, tip: 'I nodi che corrono si allungano e oscillano; la disposizione non cambia' },
  edgeWidth: { g: 'graphics', label: 'Spessore', min: 0.5, max: 3, step: 0.05, fmt: times },
  edgeOpacity: { g: 'graphics', label: 'Presenza', min: 0.15, max: 1, step: 0.01, fmt: pct, tip: 'Quanto si vedono i legami rispetto ai nodi' },
  edgeCurvature: { g: 'graphics', label: 'Curvatura', min: 0, max: 1, step: 0.01, fmt: word(0.03, 'dritti', 0.45, 'appena', 0.8, 'curvi', 'molto curvi') },
  labelSize: { g: 'graphics', label: 'Grandezza del testo', min: 0.85, max: 1.4, step: 0.01, fmt: times },
  jitter: { g: 'physics', label: 'Disordine della semina', min: 0, max: 1, step: 0.01, fmt: pct, tip: 'Quanto serpeggiano i rami alla partenza: vale da «Riordina»' },
  theta: { g: 'physics', label: 'Precisione del calcolo', min: 0.5, max: 1.4, step: 0.01, tip: 'Apertura di Barnes–Hut: conta sopra i 400 nodi. Più alta, più svelto e meno preciso' },
};
const TOGS = { collisions: ['physics', 'Urti fra i nodi', 'I dischi non si sovrappongono'], pulse: ['graphics', 'Le note aperte pulsano'], grid: ['graphics', 'Griglia di puntini'], trail: ['graphics', 'Scie del movimento'] };
const ARROWS = [['never', 'Mai'], ['hover', 'Al passaggio'], ['always', 'Sempre']];
const GSECS = [['forze', 'Forze', ['repulsion', 'baseLength', 'gravity', 'swirl']], ['legami', 'Legami e urti', ['springDamping', 'degreeWeight', 'bounce'], ['collisions']], ['moto', 'Movimento', ['friction', 'maxSpeed', 'cooling']],
  ['nodi', 'Nodi', ['nodeSize', 'sizeByDegree', 'wobble'], ['pulse']], ['archi', 'Archi e frecce', ['edgeWidth', 'edgeOpacity', 'edgeCurvature']], ['scena', 'Testo e sfondo', ['labelSize'], ['grid', 'trail']], ['strumenti', 'Strumenti'], ['motore', 'Motore e prova di carico', ['jitter', 'theta']]];
const LOADS = [[0, 'Il vault'], [400, '400'], [2000, '2 000'], [6000, '6 000'], [20000, '20 000']];
const BENCH = { adv: false, open: {}, raf: 0, minis: null, put: null, meterT: 0 };
const confOf = (g) => (g === 'physics' ? G.conf.physics : G.conf.graphics), baseOf = (g) => (g === 'physics' ? PRESETS[G.conf.base]() : lookOf(G.conf.base));
const knobSpec = (k) => { const o = KNOBS[k], v = confOf(o.g)[k], def = baseOf(o.g)[k]; return { ...o, k, v: o.log ? Math.max(o.min, v) : v, def: o.log ? Math.max(o.min, def) : def }; };
/* che cosa è stato mosso rispetto al preset: serve a dire «personalizzato», a contare, e a segnare le sezioni */
function changed(keys) { const bp = PRESETS[G.conf.base](), bg = lookOf(G.conf.base), out = []; for (const [k, v] of Object.entries(G.conf.physics)) if (bp[k] !== v) out.push(k); for (const [k, v] of Object.entries(G.conf.graphics)) if (bg[k] !== v) out.push(k); return keys ? out.filter((k) => keys.includes(k)) : out; }
const secKeys = ([id, , knobs = [], togs = []]) => [...knobs, ...togs, ...(id === 'archi' ? ['arrows'] : [])];
const secSays = (id) => {
  const P = G.conf.physics, X = G.conf.graphics;
  if (id === 'forze') return P.repulsion < 2500 ? 'strette' : P.repulsion < 6000 ? 'equilibrate' : 'larghe';
  if (id === 'legami') return P.springDamping > 0.5 ? 'fermi' : P.springDamping < 0.1 ? 'elastici' : 'morbidi';
  if (id === 'moto') return KNOBS.friction.fmt(P.friction);
  if (id === 'nodi') return nodeStyle().name;
  if (id === 'archi') return `${KNOBS.edgeCurvature.fmt(X.edgeCurvature)} · frecce ${ARROWS.find((a) => a[0] === X.arrows)[1].toLowerCase()}`;
  if (id === 'scena') return [X.grid ? 'griglia' : '', X.trail ? 'scie' : ''].filter(Boolean).join(' · ') || 'pulito';
  if (id === 'strumenti') return TOOLS[G.tool][0];
  if (id === 'motore') return G.load ? `${G.load.toLocaleString('it-IT')} note di prova` : 'il vault';
  return '';
};
function nodeCard() {
  const m = G.meta[G.sel]; if (!m) return '';
  return `<div class="gcard"><div class="gcard-t">${ic(m.kind === 'note' ? 'note' : m.kind === 'tag' ? 'tag' : 'folder')}<b>${esc(m.t || 'Nota di prova')}</b></div><small>${esc(nodeSays(G.sel).split(' · ').slice(1).join(' · '))}</small><div class="gcard-a"><button type="button" class="gbtn" data-gact="pin" aria-pressed="${!!G.w.fixed[G.sel]}">${ic('pin')}${G.w.fixed[G.sel] ? 'Lascia libero' : 'Ferma qui'}</button>${m.kind === 'note' && !m.fake ? `<button type="button" class="gbtn" data-gact="open">Apri</button><button type="button" class="gbtn" data-gact="beside">Accanto</button>` : ''}</div></div>`;
}
const stylePick = (cls) => `<div class="${cls}" role="radiogroup" aria-label="Stile dei nodi">${STYLE_KEYS.map((k) => `<button type="button" role="radio" class="style-c" data-style="${k}" aria-checked="${PREF.nodeStyle === k}" data-tip="${NODE_STYLES[k].name}: ${esc(NODE_STYLES[k].desc)}"><canvas data-mini="${k}" aria-hidden="true"></canvas><b>${NODE_STYLES[k].name}</b></button>`).join('')}</div>`;
const mainHTML = (k) => knobHTML(knobSpec(k)).replace('class="knob"', 'class="knob big"').replace('</span><output>', `${k === 'temperature' ? '<i class="phase" data-phase hidden></i>' : ''}</span><output>`).replace(/<\/label>$/, `<span class="knob-ends" aria-hidden="true"><span>${MAINS[k][0]}</span><span>${MAINS[k][1]}</span></span></label>`);
const tog = (k) => togHTML(k, TOGS[k][1], confOf(TOGS[k][0])[k], TOGS[k][2]);
function benchRender() {
  const bench = $('.gbench', graphRoot); if (!bench || bench.hidden) return;
  segms.forEach((x) => { if (!x.el.isConnected || bench.contains(x.el)) segms.delete(x); });   /* i controlli a segmenti della plancia si rifanno con lei */
  const sec = (s) => {
    const [id, name, knobs = [], togs = []] = s, open = !!BENCH.open[id]; let body = '';
    if (open) {
      body = (id === 'nodi' ? `<div class="gsub">Stile</div>${stylePick('styles')}` : '') + knobs.map((k) => knobHTML(knobSpec(k))).join('')
        + (id === 'archi' ? `<div class="gsub pad">Frecce</div><div class="segm wide3" role="radiogroup" aria-label="Quando mostrare le frecce" data-arrows>${ARROWS.map(([v, t]) => `<button type="button" role="radio" data-v="${v}">${t}</button>`).join('')}</div>` : '')
        + (togs.length ? `<div class="togs">${togs.map(tog).join('')}</div>` : '')
        + (id === 'strumenti' ? `<div class="tools" role="radiogroup" aria-label="Strumento del puntatore">${Object.keys(TOOLS).map((k) => `<button type="button" role="radio" class="tool-c" data-tool="${k}" aria-checked="false" data-tip="${esc(TOOLS[k][2])}">${ic(TOOLS[k][1])}<b>${TOOLS[k][0]}</b></button>`).join('')}</div><p class="gsay" data-toolsay></p>` : '')
        + (id === 'motore' ? `<div class="gsub pad">Prova di carico</div><p class="gsay">Aggiunge note finte, per vedere quanto regge. Sopra i 400 nodi la repulsione passa all'albero di Barnes–Hut; se un passo costa troppo il motore va a risparmio da solo.</p><div class="segm loads" role="radiogroup" aria-label="Quante note" data-loads>${LOADS.map(([v, t]) => `<button type="button" role="radio" data-v="${v}">${t}</button>`).join('')}</div>` : '');
    }
    return `<section class="gsec" data-gsec="${id}"${open ? ' data-open' : ''}><button type="button" class="gsec-h" aria-expanded="${open}"><span>${name}</span><i class="gdot" hidden></i><em></em><i class="twist" aria-hidden="true"></i></button>${open ? `<div class="gsec-b">${body}</div>` : ''}</section>`;
  };
  const top = $('.gb-scroll', bench) ? $('.gb-scroll', bench).scrollTop : 0;
  bench.innerHTML = `<div class="gb-scroll"><header class="deck-h"><b>Plancia</b><span class="deck-state" data-state><i></i><em></em></span></header><div class="gb-node">${nodeCard()}</div>
<div class="deck-l">Preset</div><div class="pers" role="radiogroup" aria-label="Preset">${Object.keys(PRESETS).map((k) => `<button type="button" role="radio" class="pers-c" data-preset="${k}" aria-checked="false" data-tip="${esc(PRESET_INFO[k][1])}"><canvas data-sim="${k}" aria-hidden="true"></canvas><b>${PRESET_INFO[k][0]}</b></button>`).join('')}</div>
<p class="gnote" data-custom hidden><span></span> <button type="button" data-gact="reset"></button></p>
<div class="mains">${Object.keys(MAINS).map(mainHTML).join('')}</div>
<div class="adv"${BENCH.adv ? ' data-open' : ''}><div class="adv-h"><button type="button" class="adv-t" data-gact="adv" aria-expanded="${BENCH.adv}"><i class="twist" aria-hidden="true"></i><span>Regolazioni avanzate</span></button><button type="button" class="gbtn" data-gact="reset" data-reset>${ic('restore', 14)}Reimposta</button></div>${BENCH.adv ? `<div class="adv-b">${GSECS.map(sec).join('')}</div>` : ''}</div></div>
<div class="gb-time"><button type="button" class="gbtn icon" data-gact="pause" aria-pressed="false"></button><button type="button" class="gbtn icon" data-gact="step" aria-label="Un passo" data-tip="Avanti di un passo">${ic('step')}</button><canvas class="gpulse" aria-hidden="true" data-tip="Il polso del grafo: l'energia che c'è adesso"></canvas><div class="segm speeds" role="radiogroup" aria-label="Velocità del tempo" data-speeds><button type="button" role="radio" data-v="0.25">¼×</button><button type="button" role="radio" data-v="1">1×</button><button type="button" role="radio" data-v="2">2×</button></div></div>
<div class="gb-foot"><button type="button" class="gbtn" data-gact="warm" data-tip="Rimette in moto il grafo">${ic('heat')}Riscalda</button><button type="button" class="gbtn" data-gact="unpin" data-tip="Lascia liberi i nodi fermati">${ic('pin')}Libera<span class="unpin-n"></span></button><span class="grow"></span><button type="button" class="gbtn" data-gact="shuffle" data-tip="Ridispone tutto da capo">${ic('restore')}Riordina</button></div>`;
  $('.gb-scroll', bench).scrollTop = top;
  const seg = (sel, val, fn) => { const el = $(sel, bench); if (el) segm(el, String(val), fn); };
  seg('[data-speeds]', G.speed, (v) => { G.speed = Number(v); graphKick(0); });
  seg('[data-arrows]', G.conf.graphics.arrows, (v) => { G.conf.graphics.arrows = v; graphKick(0); benchSync(); });
  seg('[data-loads]', G.load, (v) => { G.load = Number(v); G.follow = true; G.ready = false; graphRebuild(0.8); if (G.load) toast(`${G.load.toLocaleString('it-IT')} note di prova nel grafo: le misure sono in basso a destra, sul disegno.`); });
  benchSync(); benchPhase(); benchPaint(); benchLoop();
  requestAnimationFrame(() => segms.forEach((x) => x.place(false)));
}
/* ciò che cambia spesso si aggiorna sul posto, senza rifare la plancia sotto le dita */
function benchSync() {
  const bench = graphRoot && $('.gbench', graphRoot); if (!bench || bench.hidden || !bench.firstChild) return;
  const moved = changed(); G.conf.preset = moved.length ? 'custom' : G.conf.base;
  $$('.gsec', bench).forEach((s) => { $('em', s).textContent = secSays(s.dataset.gsec); $('.gdot', s).hidden = !changed(secKeys(GSECS.find((x) => x[0] === s.dataset.gsec))).length; });
  $$('[data-preset]', bench).forEach((b) => { b.setAttribute('aria-checked', String(G.conf.base === b.dataset.preset)); b.toggleAttribute('data-moved', G.conf.base === b.dataset.preset && moved.length > 0); });
  $$('[data-tool]', bench).forEach((b) => b.setAttribute('aria-checked', String(G.tool === b.dataset.tool)));
  $$('[data-style]', bench).forEach((b) => b.setAttribute('aria-checked', String(PREF.nodeStyle === b.dataset.style)));
  $$('[data-tog]', bench).forEach((b) => b.setAttribute('aria-checked', String(!!confOf(TOGS[b.dataset.tog][0])[b.dataset.tog])));
  const say = $('[data-toolsay]', bench); if (say) say.textContent = G.tool === 'hand' ? 'Un nodo trascinato resta dove lo lasci; un clic lo sceglie, due lo liberano.' : `${TOOLS[G.tool][2]}. Maiusc, o il tasto di mezzo, sposta la vista.`;
  const c = $('[data-custom]', bench); c.hidden = !moved.length; $('span', c).textContent = `${moved.length === 1 ? 'Una regolazione tua' : moved.length + ' regolazioni tue'} su «${PRESET_INFO[G.conf.base][0]}».`; $('button', c).textContent = 'Torna al preset';
  $('[data-reset]', bench).disabled = !moved.length;
  const pb = $('[data-gact="pause"]', bench); pb.innerHTML = ic(G.paused ? 'play' : 'pause'); pb.setAttribute('aria-pressed', String(G.paused)); pb.setAttribute('aria-label', G.paused ? 'Riprendi' : 'Pausa'); pb.dataset.tip = G.paused ? 'Riprendi' : 'Ferma il tempo'; $('[data-gact="step"]', bench).disabled = !G.paused;
  const n = G.pins.size, u = $('[data-gact="unpin"]', bench); $('.unpin-n', u).textContent = n || ''; u.disabled = !n; u.dataset.tip = n ? `Lascia ${n === 1 ? 'libero il nodo fermato' : 'liberi i ' + n + ' nodi fermati'}` : 'Nessun nodo è fermo: con la Mano, un nodo trascinato resta dov\'è';
  const card = $('.gb-node', bench), html = nodeCard(); if (card.innerHTML !== html) { const was = !!card.firstChild; card.innerHTML = html; if (!was && html) enter(card.firstChild, -6); }
  graphRoot.dataset.cur = G.mode === 'modifica' ? G.tool : 'hand';
}
/* l'uovo di Pasqua: una figura accanto all'agitazione dice come si sta comportando il grafo (lo misura la vista, phaseMeasure) */
const PHASES = { solido: ['snow', 'Si comporta come un solido: ogni nota vibra attorno al suo posto'], liquido: ['drop', 'Si comporta come un liquido: le note scorrono le une fra le altre'], gas: ['cloud', 'Si comporta come un gas: ogni nota va per conto suo'] };
function benchPhase() { const el = graphRoot && $('[data-phase]', graphRoot); if (!el) return; const p = PHASES[G.phase]; el.hidden = !p; if (p) { el.innerHTML = ic(p[0], 14); el.dataset.tip = p[1]; if (!reduced()) tween(el, [{ opacity: 0, transform: 'scale(0.6)' }, { opacity: 1, transform: 'none' }], 260, 'cubic-bezier(0.3, 1.4, 0.5, 1)'); } }
function benchKnobs() { if (BENCH.put) for (const k of Object.keys(KNOBS)) BENCH.put(k, knobSpec(k).v); const bench = graphRoot && $('.gbench', graphRoot), a = bench && $('[data-arrows]', bench); if (a) segms.forEach((x) => { if (x.el === a) x.set(G.conf.graphics.arrows, true); }); }
/* le misure, sul disegno: quanti nodi, quanto costa un passo, a quanti fotogrammi si va; e in testa alla plancia se il grafo è fermo */
function benchMeter(now) {
  if (now - BENCH.meterT < 250 || !graphRoot) return; BENCH.meterT = now;
  const m = $('.gmeter', graphRoot), show = G.mode === 'modifica' || G.load > 0; m.hidden = !show; if (!show) return;
  const w = G.w, ms = G.asleep ? 0 : G.ms;
  m.textContent = `${w.n.toLocaleString('it-IT')} nodi · ${w.m.toLocaleString('it-IT')} legami · ${G.asleep ? 'fermo' : `${ms < 1 ? ms.toFixed(2).replace('.', ',') : ms.toFixed(1).replace('.', ',')} ms a passo · ${Math.round(Math.min(G.fps, 240))} fot/s`}${w.eco && !G.asleep ? ` · risparmio ${w.eco}` : ''}${G.paused ? ' · in pausa' : ''}`;
  const s = $('[data-state]', graphRoot); if (s) { const t = G.paused ? 'in pausa' : G.asleep ? 'fermo' : alive(G.conf.physics) ? 'vivo' : 'si assesta'; if ($('em', s).textContent !== t) { $('em', s).textContent = t; s.dataset.state = G.paused ? 'pausa' : G.asleep ? 'fermo' : 'moto'; } }
}
/* i campioni: gli stili dei nodi, fermi; i preset, vivi (lo stesso piccolo grafo, con le forze e l'aspetto di ognuno, mosso ogni tanto) */
function benchPaint() { const C = G.C || themeColors(); $$('canvas[data-mini]', app).forEach((cv) => paintMini(cv, cv.dataset.mini, C)); }
function miniWorld(k) {
  const pts = [[0, 0], [110, -40], [-100, -60], [-70, 90], [80, 100], [200, -90], [230, 30], [300, -120], [-170, -10]], ed = [[0, 1], [0, 2], [0, 3], [0, 4], [1, 5], [5, 6], [5, 7], [2, 8]], w = worldMake(pts.length, ed.length), P = PRESETS[k](), X = lookOf(k);
  ed.forEach(([a, b], e) => { w.ea[e] = a; w.eb[e] = b; }); worldPrep(w, P);
  pts.forEach(([x, y], i) => { w.x[i] = x; w.y[i] = y; w.r[i] = baseR('note', w.deg[i], X.sizeByDegree); });
  worldPrep(w, P); worldSettle(w, P, 240, 30); w.P = P; w.X = X; w.next = 0; w.still = true; return w;
}
function benchLoop() {
  if (BENCH.raf) return;
  const tick = (now) => {
    BENCH.raf = 0; const bench = graphRoot && $('.gbench', graphRoot); if (!bench || bench.hidden || !graphShown()) return;
    BENCH.minis = BENCH.minis || {}; const C = G.C, dpr = Math.min(2, devicePixelRatio || 1), still = reduced();
    for (const cv of $$('canvas[data-sim]', bench)) {
      const k = cv.dataset.sim, w = BENCH.minis[k] || (BENCH.minis[k] = miniWorld(k)), X = w.X, W = cv.clientWidth, H = cv.clientHeight; if (!W) continue;
      if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
      /* ogni tanto una spinta, così si vede come risponde: a turno, mai tutti insieme */
      if (!still && now > w.next) { w.next = now + 2600 + (seedOf(k) % 900); const i = 1 + (Math.floor(now / 1000) % 4); w.vx[i] += 900; w.vy[i] -= 500; worldWake(w, 0.6); w.still = false; }
      if (!still && !w.still) { if (w.land > 0 || worldCanRest(w, w.P)) { if (worldLand(w)) w.still = true; } else worldStep(w, w.P); }
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (let i = 0; i < w.n; i++) { x0 = Math.min(x0, w.x[i]); x1 = Math.max(x1, w.x[i]); y0 = Math.min(y0, w.y[i]); y1 = Math.max(y1, w.y[i]); }
      w.cx = w.cx === undefined ? (x0 + x1) / 2 : w.cx + ((x0 + x1) / 2 - w.cx) * 0.08; w.cy = w.cy === undefined ? (y0 + y1) / 2 : w.cy + ((y0 + y1) / 2 - w.cy) * 0.08;
      const c = cv.getContext('2d'), s = 0.105, X_ = (i) => W / 2 + (w.x[i] - w.cx) * s, Y_ = (i) => H / 2 + (w.y[i] - w.cy) * s; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
      c.strokeStyle = C.edge; c.lineWidth = Math.max(0.75, X.edgeWidth); c.globalAlpha = Math.min(1, X.edgeOpacity + 0.2); c.lineCap = 'round'; c.beginPath();
      for (let e = 0; e < w.m; e++) { const ax = X_(w.ea[e]), ay = Y_(w.ea[e]), bx = X_(w.eb[e]), by = Y_(w.eb[e]), len = Math.hypot(bx - ax, by - ay) || 1, bend = len * 0.12 * X.edgeCurvature; c.moveTo(ax, ay); c.quadraticCurveTo((ax + bx) / 2 - (by - ay) / len * bend, (ay + by) / 2 + (bx - ax) / len * bend, bx, by); } c.stroke(); c.globalAlpha = 1;
      for (let i = 0; i < w.n; i++) { c.beginPath(); c.arc(X_(i), Y_(i), Math.max(1.6, w.r[i] * 0.34 * X.nodeSize), 0, TAU); c.fillStyle = i ? C.g[(i + 1) % 6] : C.accent; c.fill(); }
    }
    /* il polso: l'energia degli ultimi secondi, da sinistra (prima) a destra (adesso); a grafo fermo è una riga */
    const pc = $('.gpulse', bench), PW = pc.clientWidth, PH = pc.clientHeight;
    if (PW) { if (pc.width !== Math.round(PW * dpr)) { pc.width = Math.round(PW * dpr); pc.height = Math.round(PH * dpr); } const c = pc.getContext('2d'), L = G.pulse.length; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, PW, PH); c.lineWidth = 1.5; c.lineJoin = 'round'; c.lineCap = 'round'; c.strokeStyle = G.asleep ? C.line : C.accent; c.beginPath(); for (let q = 0; q < L; q++) { const v = G.pulse[(G.pulseAt + q) % L], x = 1 + (PW - 2) * q / (L - 1), y = PH - 2.5 - (PH - 5) * v; if (q) c.lineTo(x, y); else c.moveTo(x, y); } c.stroke(); }
    if (!still) BENCH.raf = requestAnimationFrame(tick);
  };
  BENCH.raf = requestAnimationFrame(tick);
}
/* un preset porta forze e aspetto insieme; le posizioni restano, e il grafo ci arriva da dov'è */
function setPreset(name) {
  const w = G.w; G.conf.physics = PRESETS[name](); G.conf.graphics = lookOf(name); G.conf.preset = G.conf.base = name;
  graphSizes(); w.eco = 0; G.follow = true; graphFit(true); benchKnobs(); benchSync(); graphKick(0.8);
}
function graphMode(m) {
  if (G.mode === m || !graphRoot) return; G.mode = m; graphRoot.dataset.mode = m;
  const bench = $('.gbench', graphRoot), st = $('.gstage', graphRoot), open = m === 'modifica';
  bench.getAnimations().forEach((a) => a.cancel());
  if (open) { bench.hidden = false; benchRender(); spring(bench, 'wide', (v) => ({ transform: `translateX(${28 * (1 - v)}px)`, opacity: o01(v * 1.6) })); }
  else { G.sel = -1; G.tool = 'hand'; G.toolAt = null; G.w.tool = null; if (G.paused) { G.paused = false; } done(tween(bench, [{ opacity: 1 }, { opacity: 0 }], 140, undefined, { fill: 'forwards' }), () => { if (G.mode !== 'modifica') { bench.hidden = true; bench.getAnimations().forEach((a) => a.cancel()); } }); graphRoot.dataset.cur = 'hand'; }
  st.style.cursor = ''; requestAnimationFrame(() => { graphResize(); if (G.follow) graphFit(true); graphKick(0); });
  if (G.pane) { drawMode(G.pane); if (FOCUS === G.pane) renderStack(true); }
}
function benchWire() {
  const bench = $('.gbench', graphRoot);
  BENCH.put = wireKnobs(bench, knobSpec, (k, v) => {
    const o = KNOBS[k];
    if (o.g === 'physics') { G.conf.physics[k] = v; if (k === 'degreeWeight') worldPrep(G.w, G.conf.physics); if (k === 'spread' || k === 'repulsion' || k === 'baseLength' || k === 'gravity') G.follow = true; graphKick(k === 'jitter' || k === 'theta' ? 0 : 0.3); }
    else { G.conf.graphics[k] = v; if (k === 'nodeSize') G.sprites.clear(); if (k === 'sizeByDegree') graphSizes(); graphKick(k === 'wobble' ? 0.15 : k === 'sizeByDegree' ? 0.3 : 0); }
    benchSync();
  });
  bench.addEventListener('click', (e) => {
    const t = e.target; let el;
    if ((el = t.closest('.gsec-h'))) { const id = el.parentElement.dataset.gsec; BENCH.open[id] = !BENCH.open[id]; benchRender(); const b = $(`[data-gsec="${id}"] .gsec-b`, bench); if (b) enter(b, -6); $(`[data-gsec="${id}"] .gsec-h`, bench).focus({ preventScroll: true }); return; }
    if ((el = t.closest('[data-preset]'))) { setPreset(el.dataset.preset); return; }
    if ((el = t.closest('[data-tool]'))) { G.tool = el.dataset.tool; G.toolAt = null; G.w.tool = null; benchSync(); graphKick(0); return; }
    if ((el = t.closest('[data-style]'))) { G.try = null; setPref('nodeStyle', el.dataset.style); return; }
    if ((el = t.closest('[data-tog]'))) { const k = el.dataset.tog, c = confOf(TOGS[k][0]); c[k] = !c[k]; graphKick(k === 'grid' ? 0 : 0.3); benchSync(); return; }
    if ((el = t.closest('[data-gact]'))) {
      const a = el.dataset.gact, sel = G.sel;
      if (a === 'adv') { BENCH.adv = !BENCH.adv; benchRender(); const b = $('.adv-b', bench); if (b) { enter(b, -6); $('.adv', bench).scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' }); } $('.adv-t', bench).focus({ preventScroll: true }); }
      else if (a === 'warm') { if (alive(G.conf.physics)) worldShake(G.w, 600); graphKick(1); }
      else if (a === 'pause') { G.paused = !G.paused; G.acc = 0; benchSync(); graphKick(0); }
      else if (a === 'step') { if (G.paused) { worldStep(G.w, G.conf.physics); G.labDirty = true; graphKick(0); } }
      else if (a === 'unpin') { const was = [...G.pins]; G.pins.clear(); G.w.fixed.fill(0); graphKick(0.5); benchSync(); toast(`${was.length === 1 ? 'Un nodo è tornato libero' : was.length + ' nodi sono tornati liberi'}.`, { valid: () => !G.pins.size, action: 'Annulla', run: () => { was.forEach((id) => { G.pins.add(id); const i = G.idx.get(id); if (i !== undefined) G.w.fixed[i] = 1; }); graphKick(0.2); benchSync(); } }); }
      else if (a === 'reset') { const old = JSON.stringify(G.conf), name = PRESET_INFO[G.conf.base][0]; setPreset(G.conf.base); toast(`Tornato a «${name}».`, { valid: ((now) => () => JSON.stringify(G.conf) === now)(JSON.stringify(G.conf)), action: 'Annulla', run: () => { const c = JSON.parse(old); G.conf.physics = c.physics; G.conf.graphics = c.graphics; graphSizes(); benchKnobs(); benchSync(); graphKick(0.5); } }); }
      else if (a === 'shuffle') graphShuffle();
      else if (a === 'pin' && sel >= 0) graphPin(sel);
      else if (a === 'open' && sel >= 0) graphPick(sel, false);
      else if (a === 'beside' && sel >= 0) graphPick(sel, true);
    }
  });
  /* passare su uno stile lo mostra subito sul grafo, prima di sceglierlo */
  bench.addEventListener('pointerover', (e) => { const el = e.target.closest('[data-style]'); const k = el ? el.dataset.style : null; if (k !== G.try) { G.try = k; graphKick(0); } });
  bench.addEventListener('pointerleave', () => { if (G.try) { G.try = null; graphKick(0); } });
  roving(bench, '.pers-c', {}); roving(bench, '.style-c', {}); roving(bench, '.tool-c', {});
}
