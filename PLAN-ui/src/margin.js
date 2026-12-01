/* ——— la barra destra: due gruppi di schede di riquadri ———
   Ogni vista della barra destra è un riquadro: sta in colonna con gli altri, ha l'altezza che gli dà chi usa (tanti
   pixel, «quanto il contenuto», «a filo»), si prende dalla testata e si posa altrove, il bordo in basso si trascina.
   I riquadri stanno in schede; le schede sono di due specie, e non si mescolano:
     · del Vault: sempre le stesse, sempre nello stesso posto (a destra), qualunque file si guardi. I loro riquadri non
       seguono niente (nel codice: le view con `follows` vuoto: Tag, Compiti, Calendario, Query, Dashboard, Backup);
     · del file: cambiano col tipo del file del pannello a fuoco (nota, PDF, disegno, documento). Ogni tipo ha le sue
       schede e ricorda l'ultima che si guardava.
   Passare da un pannello all'altro non sposta mai chi guarda una scheda del Vault; chi guarda una scheda del file
   passa a quella ricordata per il tipo nuovo. Senza un file a fuoco il gruppo del file è vuoto e lo dice.
   Per la nota viva i dati sono quelli dell'editor (`harvest` in editor.js); per le altre, quelli del vault di prova. */
/* le viste: [id, titolo, figura, gruppo, che cosa mostra, da dove viene] */
const MVIEWS = [
  ['struttura', 'Struttura', 'outline', 'nota', 'I titoli della nota: un clic porta al punto', 'fub.outline'],
  ['legami', 'Collegamenti', 'link', 'nota', 'Chi cita questa nota, e chi è citato qui', 'fub.backlinks'],
  ['cronologia', 'Cronologia', 'branch', 'nota', 'Le versioni della nota, ad albero', 'fub.versioning'],
  ['proprieta', 'Proprietà', 'properties', 'nota', 'I campi in testa alla nota', 'fub.properties'],
  ['commenti', 'Commenti', 'comment', 'nota', 'I commenti lasciati nel testo', 'fub.markdown'],
  ['piede', 'Note a piè di pagina', 'footnote', 'nota', 'Le note in fondo alla pagina', 'fub.outline'],
  ['vicini', 'Grafo locale', 'graph', 'nota', 'Le note vicine a questa, fino a tre salti, e la strada verso un\'altra', 'fub.graph'],
  ['pdf-indice', 'Indice', 'outline', 'pdf', 'Il sommario del documento: un clic porta alla pagina', 'proposta'],
  ['pdf-note', 'Annotazioni', 'highlighter', 'pdf', 'Segni, forme e foglietti, pagina per pagina', 'proposta'],
  ['pdf-info', 'Proprietà del documento', 'properties', 'pdf', 'Pagine, formato, file', 'proposta'],
  ['svg-livelli', 'Livelli', 'layers', 'svg', 'I livelli del disegno, dal più alto', 'editors/spatial'],
  ['svg-design', 'Design', 'drop', 'svg', 'Riempimento, contorno e misure di ciò che è scelto', 'editors/spatial'],
  ['svg-storia', 'Cronologia del disegno', 'history', 'svg', 'I passi fatti, da disfare uno per uno', 'editors/spatial'],
  ['svg-a11y', 'Accessibilità', 'eye', 'svg', 'Titolo e descrizione per chi non vede il disegno', 'editors/spatial'],
  ['ex-livelli', 'Livelli', 'layers', 'ex', 'Gli elementi del disegno, dal più alto', 'proposta'],
  ['ex-design', 'Design', 'drop', 'ex', 'Colori, tratto, testo e misure di ciò che è scelto', 'proposta'],
  ['ex-storia', 'Cronologia del disegno', 'history', 'ex', 'I passi fatti, da disfare uno per uno', 'proposta'],
  ['lv-schede', 'Schede', 'grid', 'canvas', 'Le schede della lavagna: un clic la porta lì', 'proposta'],
  ['docx-revisioni', 'Revisioni', 'compare', 'docx', 'Le modifiche tracciate, da accettare o rifiutare', 'editors/rich'],
  ['docx-commenti', 'Commenti', 'comment', 'docx', 'I commenti a margine del documento', 'editors/rich'],
  ['docx-info', 'Proprietà del documento', 'properties', 'docx', 'Titolo, autore, conteggi', 'editors/rich'],
  ['xlsx-cella', 'Cella', 'fx', 'xlsx', 'Valore, formula e formato della cella scelta', 'proposta'],
  ['xlsx-commenti', 'Commenti', 'comment', 'xlsx', 'I commenti sulle celle del foglio', 'proposta'],
  ['xlsx-info', 'Proprietà del file', 'properties', 'xlsx', 'Fogli, celle usate, formule', 'proposta'],
  ['img-info', 'Proprietà del file', 'properties', 'img', 'Formato, misure, durata, dati di scatto, tag e sottotitoli', 'proposta'],
  ['img-dove', 'Nelle note', 'link', 'img', 'Le note che mostrano il file o citano un suo istante: un clic apre la nota', 'proposta'],
  ['compiti', 'Compiti', 'task', 'vault', 'I compiti aperti del vault, per scadenza', 'fub.tasks'],
  ['calendario', 'Calendario', 'calendar', 'vault', 'Il mese e le note del giorno', 'fub.template'],
  ['etichette', 'Tag', 'tag', 'vault', 'I tag del vault', 'fub.tags'],
  ['ricerche', 'Query', 'search', 'vault', 'Le ricerche salvate', 'fub.queries'],
  ['cruscotto', 'Dashboard', 'gauge', 'vault', 'I numeri del vault', 'fub.dashboard'],
  ['prop-vault', 'Proprietà del vault', 'vault', 'vault', 'I campi usati nelle note', 'fub.properties'],
  ['copie', 'Backup', 'cloud', 'vault', 'Le copie di sicurezza', 'fub.backup'],
];
const TAB_ICONS = [['outline', 'Elenco'], ['note', 'Foglio'], ['link', 'Anello'], ['branch', 'Rami'], ['task', 'Spunta'], ['calendar', 'Calendario'], ['tag', 'Cartellino'], ['properties', 'Campi'], ['comment', 'Fumetto'], ['search', 'Lente'], ['gauge', 'Quadrante'], ['bookmark', 'Segnalibro'],
  ['pin', 'Puntina'], ['clock', 'Orologio'], ['book', 'Libro'], ['folder', 'Cartella'], ['user', 'Persona'], ['flag', 'Bandiera'], ['eye', 'Occhio'], ['pencil', 'Matita'], ['graph', 'Grafo'], ['nodes', 'Nodi'], ['cloud', 'Nuvola'], ['bell', 'Campana'], ['layers', 'Livelli'], ['highlighter', 'Evidenziatore'], ['compare', 'Confronto'], ['pdf', 'Documento'], ['type', 'Testo'], ['drop', 'Goccia']];
const mview = (v) => MVIEWS.find((x) => x[0] === v);
const M = S.margin, BOX_MIN = 76;
for (const t of M.tabs) t.boxes = t.boxes.filter((b) => { const s = mview(b.v); return s && s[3] === t.g; });   /* un riquadro sta solo nelle schede del suo gruppo */
/* i tipi di file che hanno le loro schede: [sigla, come li chiama un menu] */
const KIND = { nota: ['MD', 'le note'], pdf: ['PDF', 'i PDF'], svg: ['SVG', 'i disegni'], docx: ['DOCX', 'i documenti'], xlsx: ['XLSX', 'i fogli di calcolo'], ex: ['EX', 'i disegni di Excalidraw'], canvas: ['CANVAS', 'le lavagne'], img: ['IMG', 'le immagini'] };
/* di che tipo è il file del pannello a fuoco; null se non è un file (scrivania, impostazioni, foglio vuoto, grafo senza un nodo scelto) */
function ctxKind() { const p = FOCUS; if (!p || !N[p.active]) return null; if (p.kind === 'graph') return graphNote() ? 'nota' : null; const id = p.active, w = N[id].view; return w === 'canvas' ? 'canvas' : exIs(id) ? 'ex' : isPdf(id) ? 'pdf' : w === 'svg' ? 'svg' : w === 'docx' ? 'docx' : w === 'xlsx' ? 'xlsx' : w === 'img' ? 'img' : isNote(id) ? 'nota' : null; }
const tabIx = (id) => M.tabs.findIndex((t) => t.id === id);
/* la scheda corrente di un gruppo: quella ricordata, o la prima */
function groupIx(g) { const i = tabIx(g === 'vault' ? M.vtab : M.last[g]); return i >= 0 && M.tabs[i].g === g ? i : M.tabs.findIndex((t) => t.g === g); }
/* quale scheda si vede: dal lato del Vault quella scelta lì; dal lato del file quella del suo tipo. −1: nessun file a fuoco */
function curIx() { if (M.side === 'vault') return groupIx('vault'); const k = ctxKind(); return k ? groupIx(k) : -1; }
const mtab = () => M.tabs[curIx()] || null;
const boxShown = (v) => { const t = mtab(); return !!t && t.boxes.some((b) => b.v === v); };
const stackBox = $('#stack-box'), stackEl = $('#stack'), mtabsEl = $('#mtabs'), mguide = $('#mguide');
stackEl.classList.add('outl');   /* l'editor cerca qui i titoli su cui lasciar cadere un blocco: `.outl .row[data-goto]` */
const isLive = () => FOCUS && FOCUS.kind === 'live' && !FOCUS.view;
const boxesEl = () => $$(':scope > .box', stackEl);
const boxOf = (v) => $(`:scope > .box[data-box="${v}"]`, stackEl);
const saveMargin = () => { try { localStorage.setItem(MARGIN_KEY, JSON.stringify(M)); } catch (e) { /* senza memoria va bene lo stesso */ } };
/* di quale nota parlano i riquadri «della nota»: quella del foglio a fuoco; nel grafo, quella del nodo scelto */
const marginNote = () => { const p = FOCUS; if (!p) return null; if (p.kind === 'graph') return graphNote(); return isNote(p.active) ? p.active : null; };
const openFromMargin = (id) => { if (FOCUS.kind === 'graph' && PANES.length > 1) showIn(otherPane(FOCUS), id); else show(id); };

/* ——— che cosa c'è dentro ogni riquadro ——— */
const qrow = (id, k, t, d = 0, icon, c = '', cls = '', attr = '') => `<div class="tree-row quiet ${cls}" data-k="${id}-${k}" style="--d:${d}" ${attr}>${icon ? ic(icon) : ''}<span class="row-name">${esc(t)}</span>${c !== '' ? `<span class="row-count">${esc(String(c))}</span>` : ''}</div>`;
const subHead = (id, k, t, n) => `<div class="sub" data-k="${id}-h-${k}">${esc(t)}${n !== undefined ? ` <span>${n}</span>` : ''}</div>`;
function headsOf(nid, here) {
  const of = (list) => list.map((b) => ({ t: b.textContent.trim(), d: b.dataset.t === 'h3' ? 1 : 0, id: b.dataset.id || '' }));
  if (here) return of(heads(FOCUS));
  const n = N[nid]; if (n.live) return of($$('.blocks > .blk[data-t="h2"], .blocks > .blk[data-t="h3"]', win).filter((b) => b.textContent.trim()));
  if (n.hv) return n.hv.blocks.filter((e) => e.t === 'h2' || e.t === 'h3').map((e) => ({ t: String(e.h).replace(/<[^>]+>/g, ''), d: e.t === 'h3' ? 1 : 0, id: '' }));
  if (n.ob) return obIndex(nid).heads.map((h) => ({ t: h.t, d: h.d, id: '' }));
  return [{ t: n.h || n.t, d: 0, id: '' }, { t: n.kind ? `Le note di tipo ${n.kind}` : 'Da fare', d: 0, id: '' }];
}
const taskRow = (k, i) => { const x = TODO[i], on = doneTodo.has(i), late = !on && x.due < TODAY; return `<div class="tree-row two" data-k="${k}-${i}" data-todo="${i}" role="checkbox" aria-checked="${on}" tabindex="0"${on ? ' data-done' : ''}><i class="row-box"${on ? ' data-on' : ''}>${ic('check', 12)}</i><span class="row-two"><b>${esc(x.t)}</b><small><span${late ? ' class="late"' : ''}>${dueLabel(x.due)}</span> · ${esc(N[x.from] ? N[x.from].t : '')}</small></span></div>`; };
function boxBody(v, nid) {
  const p = FOCUS, n = nid ? N[nid] : null, here = !!n && p.active === nid && p.kind !== 'graph', live = here && isLive(), r = (k, t, d, icon, c, cls, attr) => qrow(v, k, t, d, icon, c, cls, attr);
  const g = mview(v)[3];
  if (g === 'pdf') return pdfBoxBody(v, p);
  if (g === 'svg') return svgBoxBody(v, p);   /* svg-side.js */
  if (g === 'ex') return exBoxBody(v, p);   /* obs-exv-side.js */
  if (g === 'canvas') return cvBoxBody(v, p);   /* obs-canvas.js */
  if (g === 'img') return imgBoxBody(v, p);   /* media.js */
  if (g === 'docx') return dxBoxBody(v, p.active);
  if (g === 'xlsx') return xlBoxBody(v, p.active);
  if (g === 'nota' && !n) return ['', vuoto(`${v}-0`, 'Nessuna nota a fuoco.', 'Apri una nota: questo riquadro la segue.')];
  if (v === 'struttura') {
    const h = headsOf(nid, here), drop = live ? ' row' : '';
    return [h.length, `<div class="tree-row lead${drop}" data-k="struttura-top" data-go-h="-1"${live ? ' data-goto="top"' : ''} style="--d:0" role="link" tabindex="0"><span class="row-name">${esc(live ? $('#ptitle').textContent.trim() || n.t : n.t)}</span></div>` + (h.length ? h.map((b, i) => `<div class="tree-row${drop}" data-k="struttura-${i}" data-go-h="${i}"${live && b.id ? ` data-goto="${b.id}"` : ''} style="--d:${b.d}" role="link" tabindex="0"${here && i === p.cur ? ' aria-current="true"' : ''}><span class="row-name">${esc(b.t)}</span></div>`).join('') : vuoto('struttura-0', 'Nessun titolo.', 'I titoli della nota compaiono qui, e portano al punto.'))];
  }
  if (v === 'legami') {
    /* chi cita questa nota, con la frase in cui lo fa; poi, più piano, chi è citato qui; in fondo chi la nomina senza collegarla */
    const li = linksIn(nid), few = S.linksAll ? li : li.slice(0, 3), out = live ? HARV.out : linksOut(nid).map((x) => ({ id: x, t: N[x].t })), men = live ? HARV.mentions : [];
    const outRow = (x, i) => x.id ? `<div class="tree-row" data-k="legami-o-${x.id}" data-nid="${x.id}" role="link" tabindex="0" aria-label="Citata qui: ${esc(N[x.id].t)}">${ic('arrow-right')}<span class="row-name">${esc(N[x.id].t)}</span></div>` : r('o-x' + i, x.t, 0, 'arrow-right', 'non c\'è');
    return [li.length + out.length, li.length + out.length ? few.map((x) => `<div class="tree-row two" data-k="legami-i-${x}" data-nid="${x}" role="link" tabindex="0">${rowIcon(x)}<span class="row-two"><b>${esc(N[x].t)}</b><small>${esc(snippet(x, nid))}</small></span></div>`).join('')
      + (li.length > few.length ? `<div class="tree-row" data-k="legami-more" data-links-all role="button" tabindex="0"><span class="row-name">Altre ${li.length - few.length} che citano questa nota</span></div>` : '')
      + (out.length ? subHead(v, 'out', 'Uscenti', out.length) + out.map(outRow).join('') : '')
      + (men.length ? subHead(v, 'men', 'Menzioni senza link', men.length) + men.map((m, i) => `<div class="note-card" data-k="legami-m-${i}"><p>${m.html}</p><button type="button" class="card-act" data-mention="${i}">Collega</button><small>${esc(m.from)}</small></div>`).join('') : '') : vuoto('legami-0', 'Nessun collegamento.', 'Scrivi [[ in una nota per collegarne un\'altra.')];
  }
  if (v === 'cronologia') return histRows(nid, here ? p.view : null);
  if (v === 'compiti') {
    /* i compiti aperti del vault, per scadenza: è un riquadro del Vault, e non cambia col file a fuoco */
    const all = TODO.map((x, i) => i), open = all.filter((i) => !doneTodo.has(i)), wk = addDays(TODAY, 7);
    const grp = [['Scaduti', open.filter((i) => TODO[i].due < TODAY)], ['Oggi', open.filter((i) => TODO[i].due === TODAY)], ['Questa settimana', open.filter((i) => TODO[i].due > TODAY && TODO[i].due <= wk)], ['Più avanti', open.filter((i) => TODO[i].due > wk)], ['Fatti', all.filter((i) => doneTodo.has(i))]];
    return [open.length, grp.filter(([, l]) => l.length).map(([g, l]) => subHead(v, g, g, l.length) + l.map((i) => taskRow('compiti', i)).join('')).join('') || vuoto('compiti-0', 'Niente da fare.', 'I compiti delle note compaiono qui col loro giorno.')];
  }
  if (v === 'commenti') {
    if (!live) return [0, vuoto('commenti-0', 'Nessun commento.', 'Scegli del testo nella nota e premi Ctrl Alt M: il commento resta nel file.')];
    const c = HARV.comments;
    return [c.open.length, (c.open.length ? c.open.map((x) => `<div class="note-card click" data-k="commenti-${x.th}" data-thread="${x.th}" role="button" tabindex="0"><q>${esc(x.q)}</q><div><b>${esc(x.who)}</b><time>${esc(x.when)}</time></div><p>${esc(x.t)}</p>${x.more ? `<small>${esc(x.more)}</small>` : ''}</div>`).join('') : vuoto('commenti-0', 'Nessun commento aperto.', 'Scegli del testo e premi Ctrl Alt M.'))
      + (c.done.length ? subHead(v, 'ris', 'Risolti', c.done.length) + c.done.map((x, i) => `<div class="note-card" data-k="commenti-r-${i}"><q>${esc(x.q)}</q><p>${esc(x.t)}</p></div>`).join('') : '')];
  }
  if (v === 'proprieta') {
    if (live) { const pr = HARV.props; return [pr.length, pr.map(([k, val], i) => r(i, k, 0, null, val)).join('')]; }
    return [4, r(0, 'Tipo', 0, null, n.type || 'Nota') + r(1, 'Stato', 0, null, (n.s || ['In corso'])[0]) + r(2, 'Scadenza', 0, null, '28 novembre 2026') + r(3, 'Tag', 0, null, (n.tags || []).length)];
  }
  if (v === 'piede') return [2, r(0, '1 · Catalogo della mostra, 2019') + r(1, '2 · Verbale del 4 novembre')];
  if (v === 'etichette') {
    const all = tagsAll(), row = (x, c, k) => `<div class="tree-row" data-k="etichette-${k}-${x}" data-search="#${x}" role="link" tabindex="0">${ic('tag')}<span class="row-name">#${x}</span><span class="row-count">${c}</span></div>`;
    return [all.length, all.map(([x, c]) => row(x, c, 'v')).join('')];
  }
  if (v === 'calendario') return [MESI[CAL.m].slice(0, 3), calendarHTML('cal') + agendaHTML()];
  if (v === 'ricerche') return [3, r(0, 'Scadono questa settimana', 0, 'search', 3) + r(1, 'Senza tag', 0, 'search', 7) + r(2, 'Modificate oggi', 0, 'search', 2)];
  if (v === 'cruscotto') return ['', r(0, 'Note', 0, null, notes().length) + r(1, 'Compiti aperti', 0, null, TODO.length - doneTodo.size) + r(2, 'Collegamenti', 0, null, LINKS.length) + r(3, 'Tag', 0, null, tagsAll().length)];
  if (v === 'prop-vault') return [3, r(0, 'Stato', 0, null, '9 note') + r(1, 'Scadenza', 0, null, '4 note') + r(2, 'Persone', 0, null, '3 note')];
  return [2, r(0, 'Oggi, 07:00', 0, 'cloud', '12 MB') + r(1, 'Ieri, 07:00', 0, 'cloud', '12 MB')];
}

/* i riquadri di un PDF: l'indice, le annotazioni fatte nel foglio, i dati del file. Nel codice vero il PDF non dichiara
   schede né coperture (editors/spatial/pdf/surface.ts): queste sono la proposta. I dati sono quelli del documento aperto. */
const PDF_ANN = { pen: ['nib', 'Penna'], hi: ['highlighter', 'Evidenziatore'], rect: ['rect', 'Rettangolo'], ellipse: ['ellipse', 'Ellisse'], line: ['line', 'Linea'], arrow: ['arrow-up-right', 'Freccia'], cover: ['cover', 'Copertura'], note: ['sticky', 'Foglietto'] };
function pdfBoxBody(v, p) {
  const d = p.pdf ? p.pdf.d : null;
  if (v === 'pdf-indice') return pdfOutlineBox(p);
  if (!d || d.state !== 'ready') return ['', vuoto(`${v}-0`, d && d.state === 'failed' ? 'Il documento non si è aperto.' : 'Apro il documento…', 'Quando è pronto, questo riquadro lo segue.')];
  if (v === 'pdf-note') {
    const pages = [...d.ann.keys()].filter((i) => pdfAnn(d, i).length).sort((a, b) => a - b), tot = pdfAnnCount(d);
    const row = (i, it) => { const [icon, name] = PDF_ANN[it.k] || ['pencil', 'Segno']; return `<div class="tree-row" data-k="${v}-${it.id}" data-pdf-go="${i}" data-pdf-y="${Math.round(pdfBox(it)[1])}" role="link" tabindex="0">${ic(icon)}<span class="row-name">${esc(it.k === 'note' && it.text ? it.text : name)}</span></div>`; };
    return [tot || '', tot ? pages.map((i) => subHead(v, i, `Pagina ${i + 1}`, pdfAnn(d, i).length) + pdfAnn(d, i).map((it) => row(i, it)).join('')).join('') : vuoto(`${v}-0`, 'Nessuna annotazione.', 'Passa a Modifica e prendi una penna dall\'astuccio: ciò che segni compare qui, pagina per pagina.')];
  }
  const w = d.sizes[0], h = d.sizes[1], mm = (x) => Math.round(x * 25.4 / 72), a4 = Math.abs(mm(w) - 210) < 2 && Math.abs(mm(h) - 297) < 2;
  return ['', [['Pagine', d.n], ['Formato', `${mm(w)} × ${mm(h)} mm${a4 ? ' · A4' : ''}`], ['Annotazioni', pdfAnnCount(d)], ['File', N[p.active].src], ['Cartella', (N[p.active].path || []).join(' / ') || 'Vault']].map(([k, val], i) => qrow(v, i, k, 0, null, val)).join('')];
}

/* ——— i riquadri ——— */
function makeBox(v) {
  const s = mview(v), el = document.createElement('section'); el.className = 'box'; el.dataset.box = v; el.setAttribute('aria-label', s[1]);
  el.innerHTML = `<header class="box-h"><button type="button" class="box-grip" aria-label="Sposta «${s[1]}»: trascina, oppure Ctrl Maiusc e le frecce. Un clic apre il menu" aria-keyshortcuts="Control+Shift+ArrowUp Control+Shift+ArrowDown" aria-haspopup="menu" data-tip="Trascina per spostare · clic: menu">${ic(s[2])}${gripEyes()}</button><b class="box-t">${s[1]}</b><span class="box-n"></span><span class="grow"></span><button type="button" class="titlebar-btn box-more" data-box-menu aria-haspopup="menu" aria-expanded="false" aria-label="Azioni per «${s[1]}»" data-tip="Altezza, posto, scheda">${ic('more')}</button></header><div class="box-b"><i class="sel-glide small"></i><div class="box-rows"></div></div><i class="box-size" role="separator" aria-orientation="horizontal" tabindex="0" aria-label="Altezza di «${s[1]}»: le frecce la cambiano, Fine la porta al contenuto" data-tip="Trascina per l'altezza · doppio clic: quanto il contenuto"></i>`;
  el._glide = glider($('.sel-glide', el), 'y', true);
  const body = $('.box-b', el), ro = new ResizeObserver(() => boxEdges(el));
  body.addEventListener('scroll', () => boxEdges(el), { passive: true }); ro.observe(body); ro.observe($('.box-rows', el));
  return el;
}
/* se c'è altro sopra o sotto, il contenuto sfuma verso quel bordo */
function boxEdges(el) { const b = $('.box-b', el); el.toggleAttribute('data-up', b.scrollTop > 1); el.toggleAttribute('data-down', b.scrollTop + b.clientHeight < b.scrollHeight - 1); }
function setBoxHeight(el, h) { el.dataset.h = typeof h === 'number' ? 'px' : h; if (typeof h === 'number') el.style.setProperty('--h', `${h}px`); else el.style.removeProperty('--h'); }
const boxFit = (el) => { const b = $('.box-b', el), cs = getComputedStyle(b); return Math.ceil(el.offsetHeight - b.clientHeight + $('.box-rows', el).offsetHeight + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom)); };   /* l'altezza che mostra tutto, né più né meno */
const boxData = (v) => { const t = mtab(); return t ? t.boxes.find((b) => b.v === v) : null; };
function placeOutline(animate, reveal) {
  const el = boxOf('struttura') || boxOf('pdf-indice'); if (!el) return;
  const row = $('[data-go-h][aria-current="true"]', el), body = $('.box-b', el); el._glide(row ? { a: layTop(row, $('.box-rows', el)) } : null, animate);
  /* il sommario di un PDF può essere più alto del margine: allora a scorrere è la pila intera, non il riquadro */
  const pile = reveal && row && body.scrollHeight <= body.clientHeight + 1 ? el.closest('.insp-stack') : null;
  if (pile) { const a = row.getBoundingClientRect(), b = pile.getBoundingClientRect(); if (a.top < b.top + 40 || a.bottom > b.bottom - 16) pile.scrollTo({ top: Math.max(0, pile.scrollTop + a.top - b.top - pile.clientHeight / 2 + 13), behavior: !animate || reduced() ? 'auto' : 'smooth' }); }
  else if (row && (animate || reveal)) { const t = layTop(row, $('.box-rows', el)); if (t < body.scrollTop + 4 || t + 26 > body.scrollTop + body.clientHeight - 4) body.scrollTo({ top: Math.max(0, t - body.clientHeight / 2 + 13), behavior: !animate || reduced() ? 'auto' : 'smooth' }); }
}
function renderStack(animate) {
  if (!FOCUS) return;
  const changed = syncTabs(animate), tab = mtab(), nid = marginNote(); if (isLive()) harvest();
  const have = new Map(boxesEl().map((el) => [el.dataset.box, el])); let prev = null;
  for (const b of svxBoxes(tab)) {
    let el = have.get(b.v); const fresh = !el; if (fresh) el = makeBox(b.v); have.delete(b.v);
    if (prev ? prev.nextElementSibling !== el : stackEl.firstElementChild !== el) { if (prev) prev.after(el); else stackEl.prepend(el); }
    prev = el; setBoxHeight(el, b.h);
    const lg = b.v === 'vicini' && nid, [c, html] = lg ? [lgvCount(nid), ''] : boxBody(b.v, nid); $('.box-n', el).textContent = c;
    if (lg) lgvRender($('.box-rows', el), nid, animate && !fresh); else { if (b.v === 'vicini') lgvPark(); flipList($('.box-rows', el), html, animate && !fresh); } boxEdges(el);
  }
  for (const el of have.values()) el.remove();
  /* senza un file a fuoco il gruppo del file non ha schede: lo dice, e indica quelle del Vault */
  const se = $('#stack-empty'), kind = ctxKind(); se.hidden = !!tab && tab.boxes.length > 0;
  if (!se.hidden) { const h = tab ? '<b>Questa scheda è vuota.</b>Aggiungi un riquadro dal bottone qui sopra, a destra.' : '<b>Nessun file a fuoco.</b>Queste schede seguono il file del pannello a fuoco: una nota, un PDF, un disegno, un documento. Le schede del Vault, qui sopra a destra, restano dove sono.'; if (se._h !== h) { se.innerHTML = h; se._h = h; } }
  $('[data-act="box-add"]').disabled = !tab;
  if (changed && animate && !reduced()) [...boxesEl(), se].forEach((el) => { if (!el.hidden) fadeIn(el); });
  placeOutline(animate, FOCUS.kind === 'pdf');   /* in un PDF lungo la voce corrente può stare duecento righe più giù */
}
/* un'altezza che cambia non salta: il riquadro cresce o si stringe, e gli altri gli vanno dietro */
function setH(v, h) {
  const t = mtab(), b = boxData(v), el = boxOf(v); if (!t || !b || !el) return;
  const all = boxesEl(), was = all.map((x) => x.offsetHeight);
  if (h === 'fill') for (const o of t.boxes) if (o !== b && o.h === 'fill') o.h = Math.round(boxOf(o.v).offsetHeight);   /* a filo ce n'è uno solo per scheda */
  b.h = h; for (const o of t.boxes) setBoxHeight(boxOf(o.v), o.h); saveMargin();
  if (!reduced()) all.forEach((x, i) => { const h1 = x.offsetHeight; if (Math.abs(h1 - was[i]) > 0.5) spring(x, 'soft', (k) => ({ height: `${was[i] + (h1 - was[i]) * k}px`, flex: '0 0 auto' })); });
  all.forEach(boxEdges);
}
function stepBox(v, dir) {
  const t = mtab(); if (!t) return; const i = t.boxes.findIndex((b) => b.v === v), j = i + dir; if (i < 0 || j < 0 || j >= t.boxes.length) return;
  const had = document.activeElement && document.activeElement.closest('.box') === boxOf(v) ? document.activeElement.className : '';
  liftStep(boxesEl(), () => { const [b] = t.boxes.splice(i, 1); t.boxes.splice(j, 0, b); const el = boxOf(v), o = boxOf(t.boxes[dir > 0 ? j - 1 : j + 1].v); if (dir > 0) o.after(el); else o.before(el); });
  saveMargin(); const f = had && $('.' + had.split(' ')[0], boxOf(v)); if (f) f.focus({ preventScroll: true }); boxOf(v).scrollIntoView({ block: 'nearest' });
}
function addBox(v, at) {
  const t = mtab(); if (!t || mview(v)[3] !== t.g || t.boxes.some((b) => b.v === v)) return;
  t.boxes.splice(at === undefined ? t.boxes.length : at, 0, { v, h: 'fit' }); renderStack(false);
  const el = boxOf(v), b = boxData(v), h = el.offsetHeight;
  if (h > 280) { b.h = 240; setBoxHeight(el, 240); boxEdges(el); }   /* un riquadro lungo nasce a un'altezza comoda: il resto si scorre */
  saveMargin();
  if (!reduced()) { const h1 = el.offsetHeight; spring(el, 'soft', (k) => ({ height: `${h1 * o01(k)}px`, flex: '0 0 auto', opacity: o01(k * 1.4), overflow: 'hidden' })); }
  requestAnimationFrame(() => el.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' }));
}
function removeBox(v, quiet) {
  const t = mtab(); if (!t) return; const i = t.boxes.findIndex((b) => b.v === v), el = boxOf(v); if (i < 0) return;
  const [old] = t.boxes.splice(i, 1), tid = t.id; saveMargin();
  const after = () => renderStack(false);
  if (el && !reduced()) { const h0 = el.offsetHeight; el.style.pointerEvents = 'none'; done(spring(el, 'soft', (x) => ({ height: `${h0 * (1 - o01(x))}px`, marginBottom: `${-8 * o01(x)}px`, flex: '0 0 auto', opacity: 1 - o01(x * 1.6), overflow: 'hidden' }), { fill: 'forwards' }), after); } else after();
  if (!quiet) toast(`«${mview(v)[1]}» non è più in questa scheda.`, { valid: () => { const tt = M.tabs[tabIx(tid)]; return !!tt && !tt.boxes.some((b) => b.v === v); }, action: 'Annulla', run: () => { const tt = M.tabs[tabIx(tid)]; if (tt && !tt.boxes.some((b) => b.v === v)) { tt.boxes.splice(Math.min(i, tt.boxes.length), 0, old); saveMargin(); renderStack(true); } } });
  return old;
}
function moveBox(v, to) {
  const from = curIx(), dst = M.tabs[to]; if (!dst || to === from || dst.g !== mview(v)[3]) return;
  const old = removeBox(v, true); if (!old) return;
  const had = dst.boxes.some((b) => b.v === v);
  if (!had) dst.boxes.push({ v, h: old.h === 'fill' && dst.boxes.some((b) => b.h === 'fill') ? 220 : old.h });
  saveMargin(); const tb = $(`.mtab[data-mtab="${to}"]`, mtabsEl); if (tb) tween(tb, [{ color: 'var(--accent)' }, { color: 'var(--accent)', offset: 0.6 }, {}], 900);
  toast(had ? `«${mview(v)[1]}» c'era già nella scheda «${esc(dst.name)}».` : `«${mview(v)[1]}» è nella scheda «${esc(dst.name)}».`, { action: 'Mostra', run: () => setTab(to) });
}
function boxMenu(el, anchor, kb) {
  const v = el.dataset.box, t = mtab(), cur = curIx(), i = t.boxes.findIndex((b) => b.v === v), b = t.boxes[i], s = mview(v), sibs = M.tabs.map((x, k) => [x, k]).filter(([x, k]) => x.g === t.g && k !== cur);
  openMenu(anchor, () => [{ h: 'Altezza' }, { t: 'Quanto il contenuto', check: b.h === 'fit', run: () => setH(v, 'fit') }, { t: 'A filo del fondo', d: 'prende lo spazio che avanza', check: b.h === 'fill', run: () => setH(v, 'fill') }, { t: 'Metà della barra', run: () => setH(v, Math.round((stackBox.clientHeight - 8) / 2)) }, '-',
    { t: 'Sposta su', i: 'caret-up', hint: 'Ctrl ⇧ ↑', off: i === 0, run: () => stepBox(v, -1) }, { t: 'Sposta giù', i: 'caret-down', hint: 'Ctrl ⇧ ↓', off: i === t.boxes.length - 1, run: () => stepBox(v, 1) },
    ...(sibs.length ? [{ h: 'Sposta nella scheda' }, ...sibs.map(([x, k]) => ({ t: x.name, i: x.icon, run: () => moveBox(v, k) }))] : []), '-',
    { t: 'Togli da questa scheda', i: 'close', danger: true, run: () => removeBox(v) }], { keyboard: kb, mark: true, label: `Azioni per ${s[1]}` });
}
/* i riquadri che una scheda può avere sono quelli del suo gruppo: in una scheda del Vault non entra la Struttura di una nota */
const addMenu = () => {
  const t = mtab(), k = ctxKind(); if (!t) return [{ note: 'Nessun file a fuoco: le schede del file compaiono quando ne guardi uno.' }, '-', { t: 'Nuova scheda del Vault…', i: 'plus', run: () => newTab('vault') }];
  const it = (s) => ({ t: s[1], d: s[4], i: s[2], check: t.boxes.some((b) => b.v === s[0]), keep: true, run: () => { if (boxShown(s[0])) removeBox(s[0], true); else addBox(s[0]); } });
  return [{ h: t.g === 'vault' ? 'Riquadri del Vault' : `Riquadri per ${KIND[t.g][1]}` }, ...MVIEWS.filter((s) => s[3] === t.g).map(it), '-',
    ...(k ? [{ t: `Nuova scheda per ${KIND[k][1]}…`, i: 'plus', run: () => newTab(k) }] : []), { t: 'Nuova scheda del Vault…', i: 'plus', run: () => newTab('vault') }];
};
function openSection(v) {
  if (app.dataset.inspector !== 'open') drawer('inspector', true);
  const g = mview(v)[3]; if (g !== 'vault' && g !== ctxKind()) { toast(`«${esc(mview(v)[1])}» è un riquadro per ${KIND[g][1]}: compare quando ne guardi ${g === 'nota' ? 'una' : 'uno'}.`); return; }
  if (!boxShown(v)) { let k = M.tabs.findIndex((t) => t.g === g && t.boxes.some((b) => b.v === v)); if (k < 0) k = groupIx(g); setTab(k); if (!boxShown(v)) addBox(v); }
  const el = boxOf(v); if (el) { el.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' }); tween($('.box-t', el), [{ color: 'var(--accent)' }, { color: 'var(--accent)', offset: 0.5 }, {}], 900); }
}

/* ——— l'altezza: il bordo in basso si trascina, e le guide dicono dove si incastra ———
   Le guide: tutto il contenuto, l'altezza di un altro riquadro della scheda, un terzo / metà / due terzi della barra,
   il fondo della barra (a filo). Si incastra a 7 px; con Alt non si incastra. */
/* la guida: una riga dell'accento dove il bordo si incastra, col nome di ciò a cui si incastra */
function guideShow(g, y, say) { if (y === null) { g.hidden = true; return; } const r = g.parentElement.getBoundingClientRect(); g.hidden = false; g.style.top = `${y - r.top}px`; $('span', g).textContent = say; }
function boxResize(e, el) {
  const v = el.dataset.box, t = mtab(), b = boxData(v), h0 = el.offsetHeight, top = el.getBoundingClientRect().top, vp = stackBox.getBoundingClientRect();
  const cs = getComputedStyle(stackEl), kids = [...stackEl.children].filter((x) => x.offsetParent !== null), rest = kids.filter((x) => x !== el).reduce((s, x) => s + x.offsetHeight, 0) + parseFloat(cs.rowGap || 0) * (kids.length - 1) + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  const fillElse = t.boxes.some((o) => o !== b && o.h === 'fill'), cand = [];
  if (!fillElse && stackBox.clientHeight - rest >= BOX_MIN) cand.push({ h: stackBox.clientHeight - rest, say: 'a filo del fondo', mode: 'fill' });
  cand.push({ h: boxFit(el), say: 'tutto il contenuto', mode: 'fit' });
  for (const o of boxesEl()) if (o !== el && !(fillElse && boxData(o.dataset.box).h === 'fill')) cand.push({ h: o.offsetHeight, say: `come «${mview(o.dataset.box)[1]}»` });
  for (const [f, say] of [[1 / 3, 'un terzo della barra'], [1 / 2, 'metà della barra'], [2 / 3, 'due terzi della barra']]) { const h = vp.top + vp.height * f - top; if (h >= BOX_MIN) cand.push({ h, say }); }
  b.h = h0; setBoxHeight(el, h0);
  edgeDrag(e, { el, min: BOX_MIN, cands: cand, apply: (h) => { b.h = h; setBoxHeight(el, h); boxEdges(el); }, guide: (y, say) => guideShow(mguide, y, say),
    done: (h, snap) => { if (snap && snap.mode) { b.h = snap.mode; setBoxHeight(el, b.h); } saveMargin(); boxesEl().forEach(boxEdges); } });
}
stackEl.addEventListener('pointerdown', (e) => {
  if (e.button) return; const el = e.target.closest('.box'); if (!el) return;
  if (e.target.closest('.box-size')) { e.preventDefault(); boxResize(e, el); return; }
  const head = e.target.closest('.box-h'); if (!head || e.target.closest('.box-more')) return;
  const grip = e.target.closest('.box-grip'), v = el.dataset.box; e.preventDefault(); if (grip) grip.focus({ preventScroll: true });
  liftDrag(e, { item: el, items: boxesEl, box: stackEl, scroller: stackBox, name: mview(v)[1],
    targets: () => $$('.mtab[data-mtab]:not(.over)', mtabsEl).filter((x) => { const k = Number(x.dataset.mtab); return k !== curIx() && M.tabs[k].g === mview(v)[3]; }).map((x) => ({ el: x, say: `Sposta in «${M.tabs[Number(x.dataset.mtab)].name}»` })),
    freeze: () => { const all = boxesEl(), hs = all.map((x) => x.offsetHeight); all.forEach((x, i) => { x.style.height = `${hs[i]}px`; x.style.flex = '0 0 auto'; }); },
    thaw: () => { for (const x of boxesEl()) { x.style.height = ''; x.style.flex = ''; } },
    drop: (s) => { const t = mtab(), i = t.boxes.findIndex((b) => b.v === v), [b] = t.boxes.splice(i, 1); t.boxes.splice(s, 0, b); saveMargin(); },
    dropOn: (tabEl) => moveBox(v, Number(tabEl.dataset.mtab)),
    click: grip ? () => boxMenu(el, grip, false) : null });
});
stackEl.addEventListener('dblclick', (e) => { const s = e.target.closest('.box-size'); if (s) setH(s.closest('.box').dataset.box, 'fit'); });
stackEl.addEventListener('keydown', (e) => {
  const el = e.target.closest('.box'); if (!el) return; const v = el.dataset.box;
  if (e.ctrlKey && e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.target.closest('input, textarea, [contenteditable="true"]')) { e.preventDefault(); e.stopPropagation(); stepBox(v, e.key === 'ArrowUp' ? -1 : 1); return; }
  if (e.target.matches('.box-grip') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopPropagation(); boxMenu(el, e.target, true); return; }
  if (!e.target.matches('.box-size')) return;
  const step = e.shiftKey ? 64 : 16, h = el.offsetHeight;
  if (e.key === 'ArrowDown') setH(v, Math.min(1600, h + step)); else if (e.key === 'ArrowUp') setH(v, Math.max(BOX_MIN, h - step)); else if (e.key === 'Home') setH(v, BOX_MIN); else if (e.key === 'End') setH(v, 'fit'); else if (e.key === 'Enter' || e.key === ' ') boxMenu(el, e.target, true); else return;
  e.preventDefault(); e.stopPropagation();
});

/* ——— le schede: cartelle di riquadri, col nome e la figura che si vogliono ———
   A sinistra quelle del file a fuoco (il suo tipo si vede già sul foglio: qui niente sigla); a destra quelle del Vault, che mostrano solo la figura
   e quindi non cambiano mai larghezza né posto. */
let mthumb = null, pickEl = null, tabSig = '';
const tabsSig = () => `${ctxKind()}|${curIx()}|${M.tabs.map((t) => t.id + t.g + t.icon + t.name).join()}`;
const placeTabs = (animate) => { const b = $('.mtab[aria-selected="true"]', mtabsEl); if (mthumb) mthumb(b && b.offsetWidth ? { a: b.offsetLeft, b: b.offsetWidth } : null, animate); };
function renderTabs() {
  const k = ctxKind(), cur = curIx();
  const btn = (t, i) => `<button type="button" class="mtab" role="tab" data-mtab="${i}" aria-selected="${i === cur}" tabindex="${i === cur ? 0 : -1}" aria-label="${esc(t.name)}${t.g === 'vault' ? ', scheda del Vault' : ''}" data-tip="${i === cur && t.g !== 'vault' ? 'Un altro clic: nome e figura' : esc(t.name) + (t.g === 'vault' ? ' · Vault' : '')}">${ic(t.icon)}<span>${esc(t.name)}</span></button>`;
  const list = (g) => M.tabs.map((t, i) => (t.g === g ? btn(t, i) : '')).join('');
  const more = (g) => `<button type="button" class="mtab mmore" data-more="${g}" tabindex="-1" aria-haspopup="menu" aria-expanded="false" hidden>${ic('more')}<b></b></button>`;
  mtabsEl.innerHTML = `<i class="thumb"></i><span class="mgroup" data-g="ctx" role="presentation">${k ? list(k) + more('ctx') : '<span class="mnone" data-tip="Le schede del file compaiono quando un pannello ne mostra uno">Nessun file</span>'}</span><span class="grow" role="presentation"></span><span class="mgroup" data-g="vault" role="presentation" aria-label="Schede del Vault">${list('vault')}${more('vault')}</span>`;
  mthumb = glider($('.thumb', mtabsEl), 'x'); fitTabs(); placeTabs(false); tabSig = tabsSig();
}
/* ——— quando le schede non ci stanno ———
   Prima si accorcia il nome della scheda scelta (fino a TAB_NAME_MIN, lo stesso valore del CSS); poi le ultime della
   fila vanno nel «⋯N» in fondo al loro gruppo, un po' da un gruppo e un po' dall'altro, cominciando da quello che ne
   mostra di più (a parità, dal Vault). La scheda ricordata di ogni gruppo (quella che si vede, o che si vedrà passando a quel gruppo) resta
   sempre in fila. Se nemmeno così c'è posto, la scheda scelta mostra solo la figura. Niente si taglia, niente si accavalla. */
const TAB_NAME_MIN = 68;
function fitTabs() {
  const groups = $$('.mgroup', mtabsEl).map((el) => ({ el, g: el.dataset.g === 'vault' ? 'vault' : ctxKind(), more: $('.mmore', el), tabs: $$(':scope > .mtab[data-mtab]', el) })).filter((G) => G.more);
  mtabsEl.classList.remove('tight');
  const ed = $('.mtab.editing .mtab-in', mtabsEl); if (ed) ed.style.maxWidth = '';   /* il nome che si sta scrivendo */
  for (const G of groups) { G.tabs.forEach((t) => t.classList.remove('over')); G.more.hidden = true; }
  /* le misure a riposo: niente si stringe, il nome della scelta è intero */
  mtabsEl.classList.add('fit');
  const tw = new Map(), last = $$('.mgroup', mtabsEl).pop();
  groups.forEach((G) => G.tabs.forEach((t) => tw.set(t, t.offsetWidth))); const edW = ed ? ed.offsetWidth : 0;
  let excess = last ? last.getBoundingClientRect().right - mtabsEl.getBoundingClientRect().right : 0, moreW = 0;   /* di quanto la fila esce a destra */
  if (groups.length) { const b = groups[0].more; b.hidden = false; $('b', b).textContent = '9'; moreW = b.offsetWidth + 2; b.hidden = true; $('b', b).textContent = ''; }
  mtabsEl.classList.remove('fit');
  const sel = $('.mgroup[data-g="ctx"] .mtab[aria-selected="true"]:not(.editing)', mtabsEl), give = sel ? Math.max(0, tw.get(sel) - TAB_NAME_MIN) : 0;
  excess -= give; if (excess <= 0) return;
  const pinned = (G) => G.tabs.find((t) => Number(t.dataset.mtab) === groupIx(G.g));
  const out = (G) => G.tabs.filter((t) => !t.classList.contains('over') && t !== pinned(G));
  while (excess > 0) {
    const G = groups.filter((x) => out(x).length).sort((a, b) => out(b).length - out(a).length || (a.g === 'vault' ? -1 : 1))[0]; if (!G) break;   /* a parità cede il Vault: le schede del file si usano di più */
    const l = out(G), t = l[l.length - 1];
    if (G.more.hidden) { G.more.hidden = false; excess += moreW; }
    t.classList.add('over'); excess -= tw.get(t) + 2;
  }
  for (const G of groups) {
    const n = G.tabs.filter((t) => t.classList.contains('over')).length; G.more.hidden = !n; if (!n) continue;
    $('b', G.more).textContent = n; G.more.setAttribute('aria-label', `Altre ${n} schede ${G.g === 'vault' ? 'del Vault' : `per ${KIND[G.g][1]}`}`);
    G.more.dataset.tip = n === 1 ? 'Un\'altra scheda' : `Altre ${n} schede`;
  }
  if (excess > 0 && ed) { const c = Math.max(34, edW - excess); excess -= edW - c; ed.style.maxWidth = `${c}px`; }   /* un nome lungo scorre dentro il suo campo, la fila non si taglia */
  if (excess > 0) mtabsEl.classList.add('tight');
}
/* il «⋯N»: le schede che non ci stanno, nell'ordine della fila; una scelta torna in fila al posto dell'ultima */
function moreMenu(btn, keyboard) {
  const hid = $$('.mtab.over[data-mtab]', btn.closest('.mgroup')).map((x) => Number(x.dataset.mtab));
  openMenu(btn, () => hid.map((i) => ({ t: M.tabs[i].name, i: M.tabs[i].icon, run: () => { setTab(i); if (keyboard) { const b = $(`.mtab[data-mtab="${i}"]`, mtabsEl); if (b) b.focus({ preventScroll: true }); } } })), { keyboard, label: btn.getAttribute('aria-label') });
}
/* le schede si ridisegnano solo se è cambiato qualcosa: il tipo del file a fuoco, la scheda che si vede, l'elenco */
function syncTabs(animate) {
  if (tabsSig() === tabSig || $('.mtab.editing', mtabsEl)) return false;
  const was = tabSig.split('|')[0]; renderTabs();
  if (animate && !reduced() && was !== String(ctxKind())) fadeIn($('.mgroup[data-g="ctx"]', mtabsEl));
  return true;
}
function setTab(i) {
  const t = M.tabs[i], was = curIx(); if (!t || i === was || (t.g !== 'vault' && t.g !== ctxKind())) return;
  const dir = Math.sign(i - was) || 1, tabs = $$('.mtab[data-mtab]', mtabsEl), w0 = tabs.map((x) => x.offsetWidth);
  if (t.g === 'vault') { M.side = 'vault'; M.vtab = t.id; } else { M.side = 'ctx'; M.last[t.g] = t.id; }
  saveMargin();
  tabs.forEach((x) => { const k = Number(x.dataset.mtab), on = k === i, v = M.tabs[k].g === 'vault'; x.setAttribute('aria-selected', String(on)); x.tabIndex = on ? 0 : -1; x.dataset.tip = on && !v ? 'Un altro clic: nome e figura' : M.tabs[k].name + (v ? ' · Vault' : ''); });
  fitTabs();
  const sel = tabs.find((x) => Number(x.dataset.mtab) === i), w1 = tabs.map((x) => x.offsetWidth), to = sel ? { a: sel.offsetLeft, b: sel.offsetWidth } : null;   /* le misure d'arrivo, prima che le larghezze si mettano a correre */
  if (!reduced()) tabs.forEach((x, k) => { if (w0[k] && w1[k] && Math.abs(w1[k] - w0[k]) > 0.5) spring(x, 'soft', (v) => ({ width: `${w0[k] + (w1[k] - w0[k]) * v}px` })); });
  mthumb(to, true); tabSig = tabsSig();
  renderStack(false);
  if (!reduced()) [...boxesEl(), $('#stack-empty')].forEach((el, k) => { if (!el.hidden) spring(el, 'soft', (v) => ({ opacity: o01(v), transform: `translateX(${dir * 14 * (1 - v)}px)` }), { delay: Math.min(k, 5) * 24, fill: 'backwards' }); });
  stackBox.scrollTop = 0;
}
function closePick() { if (pickEl) { pickEl.remove(); pickEl = null; } }
function iconPick(anchor, cur, pick) {
  closePick(); const m = document.createElement('div'); m.className = 'context-menu icon-pick'; m.setAttribute('role', 'listbox'); m.setAttribute('aria-label', 'Figura della scheda');
  m.innerHTML = TAB_ICONS.map(([k, l]) => `<button type="button" role="option" aria-selected="${k === cur}" data-icon="${k}" aria-label="${l}" data-tip="${l}">${ic(k, 18)}</button>`).join('');
  app.append(m); const a = app.getBoundingClientRect(), b = anchor.getBoundingClientRect();
  m.style.left = `${clamp(b.left - a.left - 6, 6, a.width - m.offsetWidth - 6)}px`; m.style.top = `${b.bottom - a.top + 6}px`; pickEl = m; tween(m, [{ opacity: 0 }, { opacity: 1 }], 90);
  m.addEventListener('mousedown', (e) => e.preventDefault());   /* il fuoco resta nel campo del nome */
  m.addEventListener('click', (e) => { const x = e.target.closest('[data-icon]'); if (x) { pick(x.dataset.icon); $$('[data-icon]', m).forEach((y) => y.setAttribute('aria-selected', String(y === x))); } });
}
/* la scheda si modifica dov'è: la figura diventa un bottone che apre le figure, il nome un campo */
function editTab(i) {
  const t = M.tabs[i], b = $(`.mtab[data-mtab="${i}"]`, mtabsEl); if (!b || b.classList.contains('editing')) return;
  const box = document.createElement('span'); box.className = 'mtab editing'; box.dataset.mtab = i; box.setAttribute('aria-selected', 'true');
  box.innerHTML = `<button type="button" class="mtab-ico" aria-label="Cambia figura" aria-haspopup="listbox" data-tip="Cambia figura">${ic(t.icon)}</button><input class="mtab-in" value="${esc(t.name)}" maxlength="20" aria-label="Nome della scheda" spellcheck="false" autocomplete="off">`;
  b.replaceWith(box); hideTip(); const input = $('input', box), icoB = $('.mtab-ico', box); input.focus(); input.select(); placeTabs(true);
  let over = false, icon = t.icon;
  const away = (e) => { if (!box.contains(e.target) && !(pickEl && pickEl.contains(e.target))) end(true); };
  const end = (ok) => { if (over) return; over = true; removeEventListener('pointerdown', away, true); closePick(); const name = input.value.trim(); if (ok) { if (name) t.name = name; t.icon = icon; saveMargin(); } renderTabs(); const nb = $(`.mtab[data-mtab="${i}"]`, mtabsEl); if (nb && ok !== null) nb.focus({ preventScroll: true }); };
  box.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && e.target === input) { e.preventDefault(); end(true); } else if (e.key === 'Escape') { e.preventDefault(); end(false); } });   /* senza preventDefault l'Invio arriverebbe anche alla scheda appena ridisegnata, e la riaprirebbe */
  input.addEventListener('input', () => { fitTabs(); placeTabs(false); });
  box.addEventListener('focusout', () => setTimeout(() => { if (!box.contains(document.activeElement)) end(true); }, 0));
  icoB.addEventListener('click', () => { if (pickEl) { closePick(); input.focus(); return; } iconPick(icoB, icon, (k) => { icon = k; icoB.innerHTML = ic(k); closePick(); input.focus(); }); });
  addEventListener('pointerdown', away, true);   /* un gesto altrove conferma, come uscire dal campo */
}
const pickTab = (t) => { if (t.g === 'vault') { M.side = 'vault'; M.vtab = t.id; } else { M.side = 'ctx'; M.last[t.g] = t.id; } };
function newTab(g) {
  const cur = mtab(); g = g || (cur ? cur.g : 'vault'); if (g !== 'vault' && g !== ctxKind()) return;
  const t = { id: `m${++M.seq}`, g, name: 'Nuova scheda', icon: g === 'vault' ? 'vault' : 'note', boxes: [] };
  M.tabs.push(t); pickTab(t); saveMargin(); renderTabs(); renderStack(false); editTab(M.tabs.length - 1);
}
const groupSize = (g) => M.tabs.filter((t) => t.g === g).length;
function deleteTab(i) {
  const old = M.tabs[i]; if (!old || groupSize(old.g) < 2) return;   /* a ogni gruppo resta almeno una scheda */
  M.tabs.splice(i, 1); saveMargin(); renderTabs(); renderStack(true);
  toast(`Scheda «${esc(old.name)}» eliminata${old.boxes.length ? `, coi suoi ${old.boxes.length === 1 ? 'riquadro' : old.boxes.length + ' riquadri'}` : ''}.`, { valid: () => !M.tabs.includes(old), action: 'Annulla', run: () => { M.tabs.splice(Math.min(i, M.tabs.length), 0, old); if (old.g === 'vault' || old.g === ctxKind()) pickTab(old); saveMargin(); renderTabs(); renderStack(true); } });
}
/* una scheda si sposta fra le sue vicine dello stesso gruppo */
const tabNext = (i, dir) => { for (let j = i + dir; j >= 0 && j < M.tabs.length; j += dir) if (M.tabs[j].g === M.tabs[i].g) return j; return -1; };
function moveTab(i, dir) { const j = tabNext(i, dir); if (j < 0) return; const t = M.tabs[i]; M.tabs[i] = M.tabs[j]; M.tabs[j] = t; saveMargin(); renderTabs(); const b = $(`.mtab[data-mtab="${j}"]`, mtabsEl); if (b) b.focus({ preventScroll: true }); }
const tabMenuM = (i) => () => { const g = M.tabs[i].g; return [{ t: 'Nome e figura…', i: 'pencil', hint: 'F2', run: () => { if (i !== curIx()) setTab(i); editTab(i); } }, { t: 'Aggiungi un riquadro…', i: 'plus', run: () => { if (i !== curIx()) setTab(i); requestAnimationFrame(() => openMenu($('[data-act="box-add"]'), addMenu, { label: 'Riquadri' })); } },
  { t: g === 'vault' ? 'Nuova scheda del Vault…' : `Nuova scheda per ${KIND[g][1]}…`, i: 'plus', run: () => newTab(g) }, '-',
  { t: 'Sposta a sinistra', i: 'arrow-left', off: tabNext(i, -1) < 0, run: () => moveTab(i, -1) }, { t: 'Sposta a destra', i: 'arrow-right', off: tabNext(i, 1) < 0, run: () => moveTab(i, 1) }, '-',
  { t: 'Rimetti le schede di serie', i: 'restore', run: () => { const old = JSON.stringify(M); Object.assign(M, marginDefault()); saveMargin(); renderTabs(); renderStack(true); toast('Le schede della barra destra sono quelle di serie.', { valid: ((now) => () => JSON.stringify(M) === now)(JSON.stringify(M)), action: 'Annulla', run: () => { Object.assign(M, JSON.parse(old)); saveMargin(); renderTabs(); renderStack(true); } }); } },
  { t: 'Elimina la scheda', i: 'trash', danger: true, off: groupSize(g) < 2, run: () => deleteTab(i) }]; };
mtabsEl.addEventListener('click', (e) => {
  const mo = e.target.closest('.mmore'); if (mo) { moreMenu(mo, e.detail === 0); return; }
  const b = e.target.closest('.mtab[data-mtab]'); if (!b || b.classList.contains('editing')) return; const i = Number(b.dataset.mtab);
  if (i === curIx()) editTab(i); else setTab(i);
});
mtabsEl.addEventListener('contextmenu', (e) => { const b = e.target.closest('.mtab[data-mtab]'); if (!b || b.classList.contains('editing')) return; e.preventDefault(); openMenu(b, tabMenuM(Number(b.dataset.mtab)), { at: { x: e.clientX, y: e.clientY }, mark: true, label: `Scheda ${M.tabs[Number(b.dataset.mtab)].name}` }); });
mtabsEl.addEventListener('keydown', (e) => {
  const b = e.target.closest('button.mtab[data-mtab]'); if (!b) return; const i = Number(b.dataset.mtab), l = $$('button.mtab[data-mtab]', mtabsEl), at = l.indexOf(b), go = (n) => { if (n) { setTab(Number(n.dataset.mtab)); n.focus(); } };   /* anche una scheda nel «⋯N»: setTab la rimette in fila, poi prende il fuoco */
  if (e.ctrlKey && e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) moveTab(i, e.key === 'ArrowLeft' ? -1 : 1);
  else if (e.key === 'ArrowRight') go(l[at + 1]); else if (e.key === 'ArrowLeft') go(l[at - 1]); else if (e.key === 'Home') go(l[0]); else if (e.key === 'End') go(l[l.length - 1]);
  else if (e.key === 'F2') editTab(i); else if (e.key === 'Delete') deleteTab(i);
  else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) openMenu(b, tabMenuM(i), { keyboard: true, mark: true, label: `Scheda ${M.tabs[i].name}` });
  else return;
  e.preventDefault(); e.stopPropagation();
});
/* la rotella sulle schede: un passo per scatto nel gruppo sotto il puntatore, anche fra quelle nel «⋯N»; ai capi si ferma
   (come sulle pillole dei pannelli). Sopra l'altro gruppo, il primo scatto porta alla sua scheda ricordata. */
const MT_WHEEL = { acc: 0, at: 0 };
mtabsEl.addEventListener('wheel', (e) => {
  const grp = e.target.closest('.mgroup'); if (!grp || $('.mtab.editing', mtabsEl)) return;
  const g = grp.dataset.g === 'vault' ? 'vault' : ctxKind(); if (!g) return;
  e.preventDefault(); const W = MT_WHEEL, d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
  if (e.timeStamp - W.at > 350) W.acc = 0;
  W.acc += d; if (Math.abs(W.acc) < 50 || e.timeStamp - W.at < 70) return;
  const ids = M.tabs.map((t, i) => (t.g === g ? i : -1)).filter((i) => i >= 0), here = groupIx(g);
  const j = ids.includes(curIx()) ? ids[clamp(ids.indexOf(here) + Math.sign(W.acc), 0, ids.length - 1)] : here;
  W.acc = 0; W.at = e.timeStamp; if (j !== curIx()) { closeMenu(); setTab(j); }
}, { passive: false });
/* le schede del Vault sono ancorate a destra: se la barra cambia larghezza, la fila si rimisura e il segno della scheda scelta la segue subito, senza corsa */
new ResizeObserver(() => { if (!$('.mtab.editing', mtabsEl)) fitTabs(); placeTabs(false); }).observe(mtabsEl);
/* un'annotazione del PDF, nella barra destra: un clic porta alla pagina, al punto */
stackEl.addEventListener('click', (e) => { const r = e.target.closest('[data-pdf-go]'); if (r && FOCUS.pdf) pdvGo(FOCUS.pdf, Number(r.dataset.pdfGo), Number(r.dataset.pdfY) || 0, { off: 60 }); });
renderTabs();
