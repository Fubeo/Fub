/* ——— v48: «Riprova» nei blocchi Mermaid ———
   Le differenze dall'app, ognuna col suo perché:
   · Dove sta nell'app: ui/mermaid.ts (createMermaidView, fail, render, diagramProblem), editors/text/profiles/markdown/
     diagram-live.ts (modifica affiancata con disegno precedente attenuato .is-stale e .cm-fub-diagram-notice),
     theme/scrittoio/skin/diagrams.css.
   · Oggi nell'app non c'è un bottone «Riprova»: per un caricamento fallito (mermaid.problem.unavailable) la frase dice
     «il disegno dei diagrammi non si è caricato: chiudi e riapri la nota», anche se le promise dei moduli vengono già
     azzerate al fallimento. Qui aggiungiamo il bottone «Riprova» proprio accanto al messaggio d'errore: è primario
     quando il guasto è del motore o dell'immagine (ritentabile subito), secondario sugli errori di sintassi (dove
     ridisegna dopo aver corretto il sorgente).
   · Il motore Mermaid non è incluso nel simulatore offline: un parser leggero verifica i problemi reali di diagramProblem
     (vuoto, tipo sconosciuto, freccia doppia/sintassi, parentesi non chiusa) e disegna un SVG pulito con i colori di Fub.
   · In caso di errore di sintassi, il sorgente dentro <details open> è modificabile direttamente nel blocco per provare
     la correzione e il ritorno allo stato «ready». */

const MM = { hold: false, failEngine: false, instances: new Map() };

/* parser leggero dei casi di diagramProblem (ui/mermaid.ts:665-696) */
const MM_KINDS = new Set(['flowchart', 'graph', 'sequenceDiagram', 'stateDiagram', 'stateDiagram-v2', 'classDiagram', 'erDiagram', 'gantt', 'pie', 'mindmap']);
function mmCheck(src) {
  const lines = String(src || '').split('\n');
  const firstIdx = lines.findIndex((l) => l.trim() && !l.trim().startsWith('%%'));
  if (firstIdx < 0) return { ok: false, kind: 'syntax', line: null, text: 'il diagramma è vuoto: la prima riga dice di che tipo è, per esempio «flowchart TD».' };
  const head = lines[firstIdx].trim().split(/\s+/)[0];
  if (!MM_KINDS.has(head)) {
    if (/^[A-Za-z][\w-]*$/.test(head)) return { ok: false, kind: 'syntax', line: firstIdx + 1, text: `«${head}» non è un tipo di diagramma: la prima riga dice quale, per esempio «flowchart TD».` };
    return { ok: false, kind: 'syntax', line: firstIdx + 1, text: 'manca il tipo del diagramma: la prima riga dice quale, per esempio «flowchart TD».' };
  }
  const nodes = [], edges = [], map = new Map();
  const addNode = (id, label) => {
    if (!map.has(id)) { const n = { id, label: label || id }; map.set(id, n); nodes.push(n); }
    else if (label) map.get(id).label = label;
  };
  for (let i = firstIdx + 1; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith('%%')) continue;
    if (/-->\s*-->|---\s*---/.test(raw)) return { ok: false, kind: 'syntax', line: i + 1, text: 'questa riga non è un nodo né un collegamento.' };
    if ((raw.match(/\[/g) || []).length !== (raw.match(/\]/g) || []).length) return { ok: false, kind: 'syntax', line: i + 1, text: 'il diagramma finisce prima del tempo: manca una chiusura, come «end» o una parentesi.' };
    const m = /^([A-Za-z0-9_]+)(?:\[([^\]]+)\])?\s*(?:-->|---)\s*(?:\|([^|]+)\|\s*)?([A-Za-z0-9_]+)(?:\[([^\]]+)\])?$/.exec(raw);
    if (!m) return { ok: false, kind: 'syntax', line: i + 1, text: 'questa riga non è un nodo né un collegamento.' };
    addNode(m[1], m[2]); addNode(m[4], m[5]);
    edges.push({ from: m[1], to: m[4], label: m[3] || '' });
  }
  if (!nodes.length) return { ok: false, kind: 'syntax', line: null, text: 'il diagramma non ha ancora nodi da disegnare.' };
  return { ok: true, nodes, edges };
}

/* disegno SVG del flowchart coi gettoni di Fub (segue chiaro e scuro) */
function mmRenderSvg(parsed, title) {
  const n = parsed.nodes.length, gap = 42, bw = 118, bh = 40, pad = 20;
  const W = Math.max(360, pad * 2 + n * bw + Math.max(0, n - 1) * gap), H = 104;
  const pos = new Map();
  parsed.nodes.forEach((nd, i) => { pos.set(nd.id, { x: pad + i * (bw + gap), y: 32 }); });
  const edgesSvg = parsed.edges.map((e) => {
    const a = pos.get(e.from), b = pos.get(e.to); if (!a || !b) return '';
    const x1 = a.x + bw, y1 = a.y + bh / 2, x2 = b.x - 6, y2 = b.y + bh / 2;
    const mid = (x1 + x2) / 2;
    return `<path d="M${x1} ${y1}H${x2}" fill="none" stroke="var(--border-strong)" stroke-width="1.6"/>`
      + `<path d="M${x2 - 5} ${y2 - 4}L${x2 + 2} ${y2}L${x2 - 5} ${y2 + 4}" fill="none" stroke="var(--border-strong)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`
      + (e.label ? `<text x="${mid}" y="${y1 - 7}" text-anchor="middle" fill="var(--muted)" font-size="11" font-family="var(--font-ui)">${esc(e.label)}</text>` : '');
  }).join('');
  const nodesSvg = parsed.nodes.map((nd, i) => {
    const p = pos.get(nd.id), acc = i === 0 || i === n - 1;
    return `<g transform="translate(${p.x}, ${p.y})">`
      + `<rect width="${bw}" height="${bh}" rx="9" fill="${acc ? 'var(--accent-wash)' : 'var(--sheet)'}" stroke="${acc ? 'var(--accent)' : 'var(--border-strong)'}" stroke-width="1.25"/>`
      + `<text x="${bw / 2}" y="${bh / 2 + 4.5}" text-anchor="middle" fill="var(--text)" font-size="12.5" font-weight="500" font-family="var(--font-ui)">${esc(nd.label)}</text>`
      + `</g>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(title || 'Diagramma Mermaid')}">${edgesSvg}${nodesSvg}</svg>`;
}

/* stato iniziale dei blocchi Mermaid d'esempio nella nota «Frammenti di codice» */
const MM_EXAMPLES = {
  'mm-motore': {
    id: 'mm-motore',
    caption: 'Percorso di un\'opera in prestito',
    src: 'flowchart LR\nA[Richiesta] --> B[Assicurazione]\nB --> C[Trasporto]\nC --> D[Sala]',
    initState: 'unavailable',   /* simula il motore Mermaid non caricato al primo tentativo */
    live: false,
  },
  'mm-sintassi': {
    id: 'mm-sintassi',
    caption: 'Verifica delle luci in sala',
    src: 'flowchart LR\nA[Luxmetro] --> --> B[Registro]\nB --> C[Ok]',
    initState: 'syntax',
    live: false,
  },
  'mm-live': {
    id: 'mm-live',
    caption: 'Modifica dal vivo con disegno precedente',
    goodSrc: 'flowchart LR\nA[Bozza] --> B[Revisione]\nB --> C[Stampa]',
    src: 'flowchart LR\nA[Bozza] --> --> B[Revisione]\nB --> C[Stampa]',
    initState: 'stale',
    live: true,
  },
};

function mmStateOf(id) {
  let s = MM.instances.get(id);
  if (!s) {
    const ex = MM_EXAMPLES[id];
    s = {
      id, caption: ex.caption, src: ex.src, goodSrc: ex.goodSrc || '', live: ex.live,
      phase: ex.initState === 'unavailable' ? 'error' : ex.initState === 'syntax' ? 'error' : ex.initState === 'stale' ? 'stale' : 'ready',
      errKind: ex.initState === 'unavailable' ? 'unavailable' : ex.initState === 'syntax' ? 'syntax' : ex.initState === 'stale' ? 'syntax' : '',
      errLine: ex.initState === 'syntax' || ex.initState === 'stale' ? 2 : null,
      errText: ex.initState === 'unavailable' ? 'Il disegno dei diagrammi non si è caricato.' : 'questa riga non è un nodo né un collegamento.',
      tries: 0, timer: 0,
    };
    MM.instances.set(id, s);
  }
  return s;
}

function mmSentence(s) {
  if (s.errLine) return `<b>Riga ${s.errLine}</b>: ${esc(s.errText)}`;
  return esc(s.errText);
}

function mmFigureHTML(s) {
  if (s.live) {
    const good = mmCheck(s.goodSrc || s.src);
    const svg = good.ok ? mmRenderSvg(good, s.caption) : '';
    const stale = s.phase === 'stale';
    const showNotice = stale || s.phase === 'error';
    const msg = s.errKind === 'unavailable'
      ? `<span>${esc(s.errText)} Resta il disegno di prima.</span>`
      : `<span>${mmSentence(s)} Resta il disegno di prima.</span>`;
    return `<div class="cm-fub-diagram-live" data-mm="${esc(s.id)}" data-state="${esc(s.phase)}">`
      + `<figure class="mermaid-diagram${stale ? ' is-stale' : ''}" contenteditable="false" aria-label="Diagramma Mermaid" data-state="${stale ? 'ready' : esc(s.phase)}">`
      + `<div class="mermaid-diagram-view">${svg}</div>`
      + `<figcaption class="mermaid-diagram-caption">${esc(s.caption)}</figcaption>`
      + `</figure>`
      + `<div class="mm-live-src"><textarea rows="3" spellcheck="false" aria-label="Sorgente del diagramma" data-mm-src="${esc(s.id)}">${esc(s.src)}</textarea></div>`
      + `<div class="cm-fub-diagram-notice" role="status"${showNotice ? '' : ' hidden'}>${msg}`
      + `<button type="button" class="mm-retry" data-mm-retry="${esc(s.id)}"${s.errKind === 'unavailable' ? ' data-pri=""' : ''} aria-label="Riprova a disegnare il diagramma">${ic('rotate', 14)}Riprova</button>`
      + `</div></div>`;
  }
  const err = s.phase === 'error', load = s.phase === 'loading', ready = s.phase === 'ready';
  const pri = s.errKind === 'unavailable' || s.errKind === 'image';
  const parsed = ready ? mmCheck(s.src) : null;
  const svg = parsed && parsed.ok ? mmRenderSvg(parsed, s.caption) : '';
  const statusHTML = load ? 'Disegno del diagramma…' : err ? mmSentence(s) : '';
  const openSrc = err && s.errKind === 'syntax';
  return `<figure class="mermaid-diagram" data-mm="${esc(s.id)}" contenteditable="false" aria-label="Diagramma Mermaid" aria-busy="${load ? 'true' : 'false'}" data-state="${esc(s.phase)}">`
    + `<div class="mm-head"${ready ? ' hidden' : ''}>`
    + `<div class="mm-msg">${ic('warn', 16)}<i class="mm-spin" aria-hidden="true"></i><p role="status">${statusHTML}</p></div>`
    + (err ? `<button type="button" class="mm-retry" data-mm-retry="${esc(s.id)}"${pri ? ' data-pri=""' : ''} aria-label="Riprova a disegnare il diagramma">${ic('rotate', 14)}Riprova</button>` : '')
    + `</div>`
    + `<div class="mermaid-diagram-view">${svg}</div>`
    + `<figcaption class="mermaid-diagram-caption"${s.caption ? '' : ' data-empty=""'}>${esc(s.caption || '')}</figcaption>`
    + `<details${openSrc ? ' open' : ''}><summary>Sorgente del diagramma</summary>`
    + (s.errKind === 'syntax' || openSrc
      ? `<textarea class="mm-edit" rows="4" spellcheck="false" aria-label="Sorgente del diagramma" data-mm-src="${esc(s.id)}">${esc(s.src)}</textarea>`
      : `<pre tabindex="0" aria-label="Sorgente del diagramma"><code>${esc(s.src)}</code></pre>`)
    + `</details></figure>`;
}

function mmBlocksHTML(ids) {
  return ids.map((id) => {
    const s = mmStateOf(id);
    const title = id === 'mm-motore' ? 'Motore non caricato (Riprova)' : id === 'mm-sintassi' ? 'Errore nel sorgente' : 'Modifica dal vivo (disegno precedente attenuato)';
    return blk('h3', esc(title)) + `<div class="blk" data-t="diagram"><div class="bc">${mmFigureHTML(s)}</div></div>`;
  }).join('');
}

function mmRepaint(id, refocus) {
  const s = mmStateOf(id); if (!s) return;
  for (const el of $$(`[data-mm="${id}"]`)) {
    const tmp = document.createElement('div');
    tmp.innerHTML = mmFigureHTML(s);
    const next = tmp.firstElementChild;
    el.replaceWith(next);
    if (refocus) {
      const btn = $(`[data-mm-retry="${id}"]`, next);
      if (btn) btn.focus({ preventScroll: true });
    }
  }
}

function mmRetry(id) {
  const s = mmStateOf(id); if (!s) return;
  clearTimeout(s.timer);
  s.tries++;
  const wasUnavailable = s.errKind === 'unavailable';
  if (!s.live) { s.phase = 'loading'; mmRepaint(id, false); }
  const finish = () => {
    s.timer = 0;
    if (wasUnavailable && MM.failEngine) {
      s.phase = 'error'; s.errKind = 'unavailable'; s.errLine = null;
      s.errText = 'Il disegno dei diagrammi ancora non si carica: riprova fra un momento.';
      mmRepaint(id, true);
      return;
    }
    const res = mmCheck(s.src);
    if (!res.ok) {
      s.phase = s.live ? 'stale' : 'error';
      s.errKind = 'syntax'; s.errLine = res.line; s.errText = res.text;
      mmRepaint(id, true);
      return;
    }
    s.phase = 'ready'; s.errKind = ''; s.errLine = null; s.errText = '';
    if (s.live) s.goodSrc = s.src;
    mmRepaint(id, false);
  };
  if (MM.hold) { s._finish = finish; return; }
  s.timer = setTimeout(finish, 320 * SLOW);
}

/* ascoltatori delegati per «Riprova» e modifica del sorgente */
document.addEventListener('click', (e) => {
  const btn = e.target.closest && e.target.closest('button[data-mm-retry]');
  if (!btn || btn.disabled) return;
  e.preventDefault(); e.stopPropagation();
  mmRetry(btn.dataset.mmRetry);
});
document.addEventListener('input', (e) => {
  const ta = e.target.closest && e.target.closest('textarea[data-mm-src]');
  if (!ta) return;
  const id = ta.dataset.mmSrc, s = mmStateOf(id); if (!s) return;
  s.src = ta.value;
});

function mmApi() {
  return {
    retry: (id) => mmRetry(id),
    setSrc: (id, src) => { const s = mmStateOf(id); s.src = src; mmRepaint(id, false); },
    hold: (x = true) => { MM.hold = !!x; },
    finish: (id) => { const s = MM.instances.get(id); if (s && s._finish) { const f = s._finish; s._finish = null; f(); } },
    failEngine: (x = true) => { MM.failEngine = !!x; },
    state: (id) => { const s = MM.instances.get(id); return s ? { phase: s.phase, errKind: s.errKind, errLine: s.errLine, tries: s.tries } : null; },
    reset: () => {
      MM.hold = false; MM.failEngine = false;
      for (const s of MM.instances.values()) clearTimeout(s.timer);
      MM.instances.clear();
      for (const el of $$('[data-mm]')) mmRepaint(el.dataset.mm, false);
    },
  };
}
