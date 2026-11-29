// Le scene della v22: `node t.mjs vg1,vg2 [light|dark] [larghezza] [dsf] [rm]`
// vg1 il grafo locale nella barra destra: profondità, versi, passaggio, segue la nota, tastiera.
// vg2 la strada più corta: nel grafo grande, nella scheda (linea di metro), «nessuna strada», il lanciatore.
export default ({ p, app, shot, clip, w, S, scheme }) => {
  const F = (fn, ...a) => p.evaluate(fn, ...a);
  const sfx = scheme === 'dark' ? '-d' : '';
  const box = (sel) => F((sel) => { const m = document.querySelector(sel).getBoundingClientRect(), a = document.querySelector('#app').getBoundingClientRect(); return { x: m.x - a.x, y: m.y - a.y, w: m.width, h: m.height }; }, sel);
  const clipEl = async (n, sel, pad = 8) => { const b = await box(sel); await clip(n + sfx, Math.max(0, b.x - pad), Math.max(0, b.y - pad), b.w + 2 * pad, b.h + 2 * pad); };
  const reset = () => F(() => { const f = window.__fub; f.gpClear(); while (f.PANES.length > 1) f.closePane(f.PANES[f.PANES.length - 1]); f.show('benvenuto'); });
  const tab = async () => { await p.click('#right-pane .mtab[aria-label="Grafo"]'); await w(500); };
  /* che cosa mostra la scheda: il conto, i nodi, le etichette accese, la riga in fondo */
  const lg = () => F(() => { const r = document.querySelector('.lgv'); if (!r || !r.isConnected) return 'scheda assente'; const n = [...r.querySelectorAll('.lgv-n')], l = [...r.querySelectorAll('.lgv-l.on')].map((t) => [...t.querySelectorAll('tspan')].map((x) => x.textContent).join(' ') || t.textContent); return `conto ${document.querySelector('.box[data-box="vicini"] .box-n').textContent} · nodi ${n.length} · archi ${r.querySelectorAll('.lgv-e').length} · etichette [${l.join(', ')}] · «${r.querySelector('.lgv-say').textContent}»`; });
  const noOverlap = () => F(() => { const ls = [...document.querySelectorAll('.lgv-l.on')].map((t) => { const r = t.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; }); let k = 0; for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) { const a = ls[i], b = ls[j]; if (a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y) k++; } const st = document.querySelector('.lgv-stage').getBoundingClientRect(), out = [...document.querySelectorAll('.lgv-l.on')].filter((t) => { const r = t.getBoundingClientRect(); return r.left < st.left - 1 || r.right > st.right + 1 || r.top < st.top - 1 || r.bottom > st.bottom + 1; }).length; return `sovrapposte ${k} · fuori dal palco ${out}`; });
  return {
    async vg1() {
      await reset(); await F(() => window.__fub.show('mostra')); await w(600); await tab();
      console.log('mostra, profondità 1 →', await lg(), '·', await noOverlap());
      await clipEl('vg1-scheda', '#right-pane', 0);
      for (const d of ['2', '3']) {
        await p.click(`.lgv-depth button[data-v="${d}"]`); await w(140);
        if (d === '2') await clipEl('vg1-in-volo', '.lgv-stage', 2);
        await w(400); console.log(`profondità ${d} →`, await lg(), '·', await noOverlap());
        await clipEl(`vg1-p${d}`, '.lgv', 4);
      }
      await p.click('.lgv-dir button[data-v="out"]'); await w(500); console.log('in uscita →', await lg());
      await p.click('.lgv-dir button[data-v="in"]'); await w(500); console.log('in entrata →', await lg());
      await clipEl('vg1-entrata', '.lgv', 4);
      await p.click('.lgv-dir button[data-v="both"]'); await p.click('.lgv-depth button[data-v="1"]'); await w(500);
      console.log('memoria:', await F(() => localStorage.getItem('fub-sim-vicini')));
      /* il passaggio: il nome intero e due parole in fondo */
      const lab = await F(() => [...document.querySelectorAll('.lgv-n')].find((g) => !g.classList.contains('lgv-c') && ![...document.querySelectorAll('.lgv-l.on')].some((t) => t.textContent === window.__fub.N[g.dataset.lgvId].t))?.dataset.lgvId || null);
      if (lab) { await p.hover(`.lgv-n[data-lgv-id="${lab}"]`); await w(300); console.log('passaggio su', lab, '→', await lg()); console.log('  il piede sta nel riquadro?', await F(() => { const f = document.querySelector('.lgv-foot').getBoundingClientRect(), b = document.querySelector('.box[data-box="vicini"]').getBoundingClientRect(); const rp = document.querySelector('#right-pane').getBoundingClientRect(), bb = document.querySelector('.box[data-box="vicini"] .box-b'), ap = document.querySelector('#app').getBoundingClientRect(); return `piede ${Math.round(f.bottom)} · riquadro ${Math.round(b.top)}–${Math.round(b.bottom)} · barra ${Math.round(rp.top)}–${Math.round(rp.bottom)} · app ${Math.round(ap.top)}–${Math.round(ap.bottom)} · corpo ${bb.scrollHeight}/${bb.clientHeight} · alto ${Math.round(f.height)}`; })); await clipEl('vg1-passaggio', '.lgv', 4); }
      await p.mouse.move(5, 5); await w(200);
      /* segue la nota a fuoco */
      await F(() => window.__fub.show('prestiti')); await w(700); console.log('apro «prestiti» →', await lg(), '·', await noOverlap());
      await clipEl('vg1-segue', '.lgv', 4);
      await F(() => window.__fub.show('sintassi')); await w(700); console.log('apro «sintassi» →', await lg());
      await F(() => window.__fub.show('benvenuto')); await w(700); console.log('apro «benvenuto» →', await lg());
      /* la tastiera: il centro prende il fuoco, le frecce vanno al vicino, Invio apre */
      await F(() => document.querySelector('.lgv-n[tabindex="0"]').focus()); await w(150);
      const fk = () => F(() => document.activeElement.getAttribute('aria-label'));
      console.log('fuoco →', await fk());
      for (const k of ['ArrowRight', 'ArrowDown', 'ArrowLeft']) { await p.keyboard.press(k); await w(120); console.log(k, '→', await fk()); }
      await clipEl('vg1-tastiera', '.lgv', 4);
      await p.keyboard.press('Enter'); await w(700);
      console.log('Invio → nota aperta', await F(() => window.__fub.focus().active), '·', await lg());
      /* una nota senza collegamenti, e il grafo grande a fuoco: la scheda segue il nodo scelto */
      await F(() => window.__fub.show('idee')); await w(500); await p.click('.lgv-dir button[data-v="out"]'); await w(400); console.log('«idee» in uscita →', await lg());
      await p.click('.lgv-dir button[data-v="in"]'); await w(400); console.log('«idee» in entrata →', await lg()); await clipEl('vg1-vuoto', '.lgv', 4);
      await p.click('.lgv-dir button[data-v="both"]'); await w(300);
      await reset();
    },
    async vg2() {
      await reset(); await F(() => window.__fub.show('barche')); await w(600); await tab();
      console.log('strada barche → riunione:', await F(() => JSON.stringify(window.__fub.gpFind('barche', 'riunione'))));
      console.log('strada mostra → sintassi:', await F(() => JSON.stringify(window.__fub.gpFind('mostra', 'sintassi'))));
      await F(() => window.__fub.gpSet('barche', 'riunione', { show: true })); await w(250);
      await shot('vg2-cresce' + sfx);
      await w(1600);
      console.log('pillola:', await F(() => { const e = document.querySelector('.gp-pill'); return e ? e.textContent + ' · ' + e.getAttribute('aria-label') : 'assente'; }));
      console.log('grafo: portata', await F(() => window.__fub.G.scope), '· accesi', await F(() => { const P = window.__fub.gpIx(); return P ? [...P.set].map((i) => window.__fub.G.meta[i].id).join(',') + ' · archi ' + P.edges.map((l) => l.length).join(',') : 'nessuno'; }), '· zoom', await F(() => window.__fub.G.cam.k.toFixed(2)));
      await shot('vg2-grafo' + sfx);
      await clipEl('vg2-pillola', '.gp-pill', 10);
      await clipEl('vg2-metro', '#right-pane', 0);
      console.log('scheda:', await F(() => { const m = document.querySelector('.lgv-path'); return m && !m.hidden ? m.innerText.replace(/\s+/g, ' ') : 'niente metro'; }));
      /* Esc nel grafo toglie la strada */
      await F(() => document.querySelector('.gstage').focus()); await p.keyboard.press('Escape'); await w(400);
      console.log('Esc nel grafo → strada', await F(() => !!window.__fub.G.path), '· pillola', await F(() => !!document.querySelector('.gp-pill')));
      /* Maiusc sul nodo: da gpTo, come il clic */
      await F(() => window.__fub.gpTo(window.__fub.G.idx.get('anna'))); await w(1200);
      console.log('gpTo(anna) →', await F(() => window.__fub.G.path ? window.__fub.G.path.ids.join(' → ') : 'nessuna'));
      await F(() => window.__fub.gpTo(window.__fub.G.idx.get('barche'))); await w(300);
      console.log('gpTo(stessa nota) → avviso', await F(() => [...document.querySelectorAll('.toast-f')].map((t) => t.textContent).pop()));
      /* nessuna strada */
      console.log('mostra → sintassi:', await F(() => window.__fub.gpSet('mostra', 'sintassi')));
      await w(300); console.log('avviso:', await F(() => [...document.querySelectorAll('.toast-f')].map((t) => t.textContent).pop()));
      await clipEl('vg2-nessuna', '#toasts', 6);
      /* il lanciatore dalla scheda */
      await reset(); await F(() => window.__fub.show('barche')); await w(600);
      await p.click('.lgv-go'); await w(400);
      console.log('segnaposto:', await F(() => document.querySelector('#fk-q').placeholder));
      const rows = () => F(() => [...document.querySelectorAll('.k-i')].slice(0, 6).map((b) => b.innerText.replace(/\s+/g, ' ') + (b.getAttribute('aria-disabled') ? ' [spenta]' : '')).join(' | '));
      console.log('recenti:', await rows());
      await p.keyboard.type('sint'); await w(300); console.log('«sint»:', await rows(), '· piede', await F(() => document.querySelector('.k-foot, .k-kh, [class*="foot"]')?.innerText));
      await shot('vg2-lanciatore-spenta' + sfx);
      await p.keyboard.press('Enter'); await w(200); console.log('Invio su una riga spenta → lanciatore aperto?', await F(() => !!document.querySelector('.win-k')));
      await p.keyboard.press('Shift+Enter'); await w(200); console.log('Maiusc Invio (niente nuova nota) → aperto?', await F(() => !!document.querySelector('.win-k')), '· note', await F(() => window.__fub.notes().length));
      await p.fill('#fk-q', 'luc'); await w(300); console.log('«luc»:', await rows());
      await shot('vg2-lanciatore' + sfx);
      await p.keyboard.press('Enter'); await w(700);
      console.log('Invio → strada', await F(() => window.__fub.G.path ? window.__fub.G.path.ids.join(' → ') : 'nessuna'), '· pannelli', await F(() => window.__fub.PANES.length), '· fuoco', await F(() => document.activeElement.className + ' ' + (document.activeElement.innerText || '').replace(/\s+/g, ' ')));
      await clipEl('vg2-metro-scheda', '.lgv-path', 6);
      await p.click('.lgv-st:nth-child(2) button'); await w(700);
      console.log('clic sulla seconda stazione → nota', await F(() => window.__fub.focus().active), '·', await F(() => document.querySelector('.lgv-st.here')?.innerText.replace(/\s+/g, ' ')));
      await clipEl('vg2-metro-qui', '.lgv-path', 6);
      await p.click('.lgv-show'); await w(1500);
      console.log('«Mostra nel grafo» → pannelli', await F(() => window.__fub.PANES.map((q) => q.kind).join(',')), '· pillola', await F(() => document.querySelector('.gp-pill')?.textContent));
      await shot('vg2-mostra' + sfx);
      await p.click('.gp-pill button'); await w(400);
      console.log('× nella pillola → strada', await F(() => !!window.__fub.G.path), '· scheda', await lg());
      /* il comando del lanciatore apre il secondo; Esc riporta il fuoco dov'era */
      await reset(); await F(() => window.__fub.show('barche')); await w(500);
      const before = await F(() => document.activeElement.id || document.activeElement.className);
      await F(() => window.__fub.openPalette()); await w(300); await p.keyboard.type('strada verso'); await w(300);
      console.log('comando:', await rows()); await p.keyboard.press('Enter'); await w(400);
      console.log('secondo lanciatore:', await F(() => document.querySelector('#fk-q')?.placeholder));
      await p.keyboard.press('Escape'); await w(300);
      console.log('Esc → fuoco prima', before, '· dopo', await F(() => document.activeElement.id || document.activeElement.className));
      await reset();
    },
  };
};
