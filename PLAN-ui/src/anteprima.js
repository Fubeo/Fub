/* ——— v47: anteprima dei link ———
   Le differenze dall'app, ognuna col suo perché:
   · Dove sta nell'app: ui/link-preview.ts (ascoltatore, ritardo, posizionamento), state/preview.ts (scheda .doc-preview
     e anteprima piccola dei PDF/documenti T31), theme/scrittoio/skin/document.css:3147-3200, e la voce «Anteprima» nel
     menu del tasto destro sul link (editors/text/profiles/markdown/surface.ts:1900).
   · Larghezza 340 px: oggi document.css:3152 usa 480 px. Qui la scheda è larga 340 px (min(340px, 100% - 16px)): resta
     un cartellino leggero accanto al testo che non copre la colonna e si distingue subito dalla Sbirciata.
   · Posizionata dentro #app (position: absolute) invece che fixed su body: nel simulatore #app è la finestra dentro
     la pagina, e la scheda deve stare dentro i bordi della finestra di Fub.
   · Testata compatta (.lp-head) con titolo e cartella della nota: nell'app renderEmbed mostra solo il corpo, quindi
     nelle note senza titolo H1 interno non si riconosceva subito la nota aperta.
   · Anteprima piccola dei PDF (T31): nell'app la fornisce l'host da cache (previewOf(doc, "small"), senza mai avviare
     un'app); qui il simulatore genera una prima pagina SVG leggera per i PDF d'esempio, istantanea e offline. */

const LP = { HOVER: 350, LEAVE: 250, el: null, link: null, target: null, hoverT: 0, leaveT: 0, seq: 0, place: 'below' };

/* prima pagina piccola di un PDF (T31) per i PDF del vault di prova: resa come data-URL SVG nitida */
const LP_PDF_THUMBS = new Map();
function lpPdfThumb(id) {
  if (LP_PDF_THUMBS.has(id)) return LP_PDF_THUMBS.get(id);
  const n = N[id]; if (!n) return '';
  const title = (n.t || '').replace(/\.pdf$/i, '');
  const sub = id === 'pdf-modulo' ? 'Architettura, resa a tessere e annotazioni' : 'Documento di prova · 240 pagine';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 280" width="210" height="280">`
    + `<rect width="210" height="280" fill="#ffffff"/>`
    + `<rect x="20" y="22" width="44" height="6" rx="2" fill="#006e46" fill-opacity="0.28"/>`
    + `<text x="20" y="50" font-family="Georgia,serif" font-size="13.5" font-weight="700" fill="#17221b">${esc(title.slice(0, 26))}</text>`
    + `<text x="20" y="66" font-family="system-ui,sans-serif" font-size="8.5" fill="#57625b">${esc(sub)}</text>`
    + `<line x1="20" y1="78" x2="190" y2="78" stroke="#d1dad4" stroke-width="1"/>`
    + `<rect x="20" y="92" width="166" height="5" rx="2" fill="#cfd7d2"/><rect x="20" y="103" width="154" height="5" rx="2" fill="#cfd7d2"/>`
    + `<rect x="20" y="114" width="162" height="5" rx="2" fill="#cfd7d2"/><rect x="20" y="125" width="118" height="5" rx="2" fill="#cfd7d2"/>`
    + `<rect x="20" y="144" width="170" height="54" rx="4" fill="#f3f7f4" stroke="#d1dad4" stroke-width="1"/>`
    + `<rect x="30" y="156" width="46" height="28" rx="3" fill="#cceeda" stroke="#006e46" stroke-opacity="0.4"/>`
    + `<rect x="86" y="156" width="46" height="28" rx="3" fill="#e7efe9" stroke="#57625b" stroke-opacity="0.35"/>`
    + `<rect x="142" y="156" width="38" height="28" rx="3" fill="#e7efe9" stroke="#57625b" stroke-opacity="0.35"/>`
    + `<rect x="20" y="212" width="164" height="5" rx="2" fill="#cfd7d2"/><rect x="20" y="223" width="148" height="5" rx="2" fill="#cfd7d2"/>`
    + `<rect x="20" y="234" width="128" height="5" rx="2" fill="#cfd7d2"/>`
    + `<text x="190" y="264" text-anchor="end" font-family="system-ui,sans-serif" font-size="8" fill="#7d8a81">1</text>`
    + `</svg>`;
  const uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  LP_PDF_THUMBS.set(id, uri);
  return uri;
}

/* riconosce un wikilink e dice se si trova in un'area editabile (Live) o di sola lettura */
function lpTarget(el) {
  if (!el || !el.closest) return null;
  if (el.closest('.link-preview, .wv-page')) return null;
  const link = el.closest('a.lnk[data-go], a.lnk[data-note]');
  if (!link || link.classList.contains('web-ext') || link.classList.contains('av-at')) return null;
  const id = link.dataset.go || fromEditor(link.dataset.note);
  if (!id || !N[id] || N[id].gone) return null;
  const pane = paneOf(link);
  const inLive = !!link.closest('#win');
  const mode = pane ? modeOf(pane) : (inLive ? win.dataset.mode : 'lettura');
  const editable = link.closest('[contenteditable]');
  const live = editable ? editable.getAttribute('contenteditable') !== 'false' : (mode === 'scrittura');
  return { link, id, pane, live };
}
function lpCanPreview(id) {
  const n = N[id];
  if (!n || n.gone) return false;
  if (isPdf(id)) return true;   /* T31: PDF con anteprima piccola */
  return isNote(id);
}

/* il contenuto della scheda .doc-preview */
function lpBodyHTML(id) {
  const n = N[id];
  if (isPdf(id)) {
    return `<div class="embed embed-media" data-craft-doc="${esc(n.t)}" data-vault-media="loaded">`
      + `<figure class="craft-figure">`
      + `<img class="craft-figure-image craft-figure-page" alt="${esc(`Anteprima di ${n.t}`)}" decoding="async" src="${lpPdfThumb(id)}" width="210" height="280">`
      + `<figcaption>${esc(n.t)}</figcaption>`
      + `</figure></div>`;
  }
  const path = (n.path || []).join(' / ') || 'Vault';
  let blocks = '';
  if (n.live) {
    blocks = $$('#blocks > .blk[data-t="h2"], #blocks > .blk[data-t="p"]').slice(0, 6).map((b) => {
      const txt = (b.querySelector('.bc') || b).textContent.trim();
      return txt ? (b.dataset.t === 'h2' ? `<h2>${esc(txt)}</h2>` : `<p>${esc(txt)}</p>`) : '';
    }).join('');
  } else if (n.hv && n.hv.blocks) {
    blocks = n.hv.blocks.slice(0, 6).map((b) => {
      const txt = String(b.h || '').replace(/<[^>]+>/g, '').trim();
      return txt ? (b.t === 'h2' ? `<h2>${esc(txt)}</h2>` : `<p>${esc(txt)}</p>`) : '';
    }).join('');
  } else if (n.ob) {
    const idx = obIndex(id), lines = (idx && idx.L ? idx.L.slice(idx.from || 0) : []).filter((l) => l.trim() && !/^---/.test(l)).slice(0, 6);
    blocks = lines.map((l) => /^#+\s/.test(l) ? `<h2>${esc(l.replace(/^#+\s*/, ''))}</h2>` : `<p>${esc(l.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, a, b) => b || a))}</p>`).join('');
  } else {
    const h = n.h ? `<h2>${esc(n.h)}</h2>` : '';
    const ps = (n.p || []).filter(Boolean).map((p) => `<p>${esc(String(p).replace(/<[^>]+>/g, ''))}</p>`).join('');
    blocks = h + ps;
  }
  const tags = (n.tags || []).length ? `<div class="lp-tags">${n.tags.map((t) => `<span class="lp-tag">#${esc(t)}</span>`).join('')}</div>` : '';
  return `<div class="lp-head"><span class="lp-emo" aria-hidden="true">${n.e || '📄'}</span><span class="lp-meta"><span class="lp-title">${esc(n.t)}</span><span class="lp-path">${esc(path)}</span></span></div>${blocks || '<p>Nota vuota.</p>'}${tags}`;
}

/* posizionamento sotto il link, oppure sopra se sotto non c'è posto (soglia 300 px come link-preview.ts:154) */
function lpPlace(box, link) {
  const a = app.getBoundingClientRect(), r = link.getBoundingClientRect();
  const w = Math.min(340, Math.max(200, a.width - 16));
  const left = clamp(r.left - a.left, 8, Math.max(8, a.width - w - 8));
  box.style.setProperty('left', `${Math.round(left)}px`);
  const need = Math.max(Math.min(320, box.offsetHeight || 0), 300);
  const spaceBelow = a.bottom - r.bottom - 14;
  const spaceAbove = r.top - a.top - 14;
  if (spaceBelow < need && spaceAbove > spaceBelow) {
    LP.place = 'above';
    box.style.removeProperty('top');
    box.style.setProperty('bottom', `${Math.round(a.bottom - r.top + 6)}px`);
  } else {
    LP.place = 'below';
    box.style.removeProperty('bottom');
    box.style.setProperty('top', `${Math.round(r.bottom - a.top + 6)}px`);
  }
}

function lpCancelTimers() { clearTimeout(LP.hoverT); clearTimeout(LP.leaveT); LP.hoverT = 0; LP.leaveT = 0; }
function lpClose(now) {
  lpCancelTimers();
  LP.seq++;
  const el = LP.el;
  LP.el = null; LP.link = null; LP.target = null;
  if (!el) return;
  if (now || reduced()) { el.remove(); return; }
  el.style.setProperty('pointer-events', 'none');
  done(tween(el, [{ opacity: 1 }, { opacity: 0 }], 110, 'cubic-bezier(0.32,0,0.67,0)', { fill: 'forwards' }), () => el.remove());
}
function lpLeaveSoon() {
  clearTimeout(LP.hoverT); LP.hoverT = 0;
  clearTimeout(LP.leaveT);
  LP.leaveT = setTimeout(() => lpClose(), LP.LEAVE * SLOW);
}

function lpShow(hit) {
  if (!hit || !lpCanPreview(hit.id)) return false;
  lpCancelTimers();
  if (LP.el) LP.el.remove();
  const box = document.createElement('div');
  box.className = 'link-preview';
  box.innerHTML = `<div class="doc-preview markdown-rendered" role="document" tabindex="0" data-preview="true" aria-label="${esc(N[hit.id].t)}">${lpBodyHTML(hit.id)}</div>`;
  app.append(box);
  LP.el = box; LP.link = hit.link; LP.target = hit.id;
  lpPlace(box, hit.link);
  box.addEventListener('pointerenter', () => { clearTimeout(LP.leaveT); LP.leaveT = 0; });
  box.addEventListener('pointerleave', () => lpLeaveSoon());
  const dy = LP.place === 'above' ? 6 : -6;
  spring(box, 'snap', (t) => ({ opacity: o01(t), transform: `translateY(${dy * (1 - t)}px)` }));
  return true;
}

function lpSchedule(hit, immediate) {
  if (!hit || !lpCanPreview(hit.id)) return;
  if (LP.el && LP.link === hit.link) { clearTimeout(LP.leaveT); LP.leaveT = 0; return; }
  lpCancelTimers();
  const seq = ++LP.seq;
  if (immediate) { lpShow(hit); return; }
  LP.hoverT = setTimeout(() => {
    if (seq !== LP.seq || !hit.link.isConnected) return;
    lpShow(hit);
  }, LP.HOVER * SLOW);
}

/* ascoltatori globali: passaggio, uscita, Esc, clic fuori, scorrimento */
document.addEventListener('pointerover', (e) => {
  if (e.pointerType === 'touch') return;
  const hit = lpTarget(e.target);
  if (!hit) return;
  clearTimeout(LP.leaveT); LP.leaveT = 0;
  const mod = e.ctrlKey || e.metaKey;
  const needMod = hit.live || !!setGet('editor.preview-modifier');
  if (needMod && !mod) return;
  lpSchedule(hit, mod);
});
document.addEventListener('pointerout', (e) => {
  const hit = lpTarget(e.target);
  if (!hit) return;
  const to = e.relatedTarget;
  if (to && (hit.link.contains(to) || (LP.el && LP.el.contains(to)))) return;
  lpLeaveSoon();
});
document.addEventListener('pointerdown', (e) => {
  if (LP.el && !LP.el.contains(e.target)) lpClose(true);
}, true);
app.addEventListener('scroll', (e) => {
  if (LP.el && (!e.target || !LP.el.contains(e.target))) lpClose(true);
}, { capture: true, passive: true });
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && LP.el) { e.preventDefault(); e.stopPropagation(); lpClose(); }
}, true);

/* menu del tasto destro sui wikilink: Sbircia, Apri, Apri a lato, Anteprima, Copia il link */
app.addEventListener('contextmenu', (e) => {
  const hit = lpTarget(e.target);
  if (!hit) return;
  e.preventDefault(); e.stopPropagation();
  lpClose(true);
  const id = hit.id, n = N[id], pane = hit.pane || FOCUS;
  const items = [];
  if (isNote(id)) items.push({ t: 'Sbircia', i: 'eye', hint: 'Alt Invio', run: () => peek(id, pane) });
  items.push(
    { t: 'Apri', i: 'note', run: () => show(id, { pane }) },
    { t: 'Apri a lato', i: 'split', run: () => openBeside(id, pane) },
  );
  if (lpCanPreview(id)) {
    items.push({ t: 'Anteprima', i: 'search', run: () => lpShow(hit) });
  }
  items.push('-', { t: 'Copia il link', i: 'link', run: () => toast(`Copiato: <b>[[${esc(n.t)}]]</b>`) });
  openMenu(null, () => items, { at: { x: e.clientX, y: e.clientY }, label: `Link a ${n.t}` });
}, true);

/* API per il banco */
function lpApi() {
  return {
    open: (sel) => { const el = typeof sel === 'string' ? $(sel) : sel; const hit = lpTarget(el); return hit ? lpShow(hit) : false; },
    close: () => lpClose(true),
    state: () => ({
      open: !!LP.el,
      target: LP.target,
      place: LP.place,
      width: LP.el ? Math.round(LP.el.getBoundingClientRect().width) : 0,
      hasPdf: !!(LP.el && $('.craft-figure-page', LP.el)),
      modifierOnly: !!setGet('editor.preview-modifier'),
    }),
  };
}
