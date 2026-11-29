// v31: gli stati del documento di testo che le altre scene non toccano: il caricamento, gli altri formati (.odt che si
// cambia, .rtf che si legge soltanto, il file rotto), le parti conservate, l'intestazione, il lazo e i suoi comandi, la
// scrittura con IME, l'equazione e il modulo di uno stile.
export default ({ p, shot, clip, w, scheme }) => {
  const F = (fn, ...a) => p.evaluate(fn, ...a);
  const D = 'docx-lettera';
  const open = async (id = D, ms = 900) => { await F((id) => window.__fub.show(id), id); await w(ms); };
  const sec = async (id) => { await p.locator(`.pane[data-focus] .of-tab[data-sec="${id}"]`).click(); await w(450); };
  const cmd = async (c) => {
    const b = p.locator(`.pane[data-focus] [data-c="${c}"]`).first();
    if (await b.isVisible()) await b.click();
    else { const name = await b.getAttribute('aria-label'); await p.locator('.pane[data-focus] [data-more]:visible').first().click(); await w(250); await p.locator('.context-menu button', { hasText: name }).first().click(); }
    await w(350);
  };
  const pick = (txt, at = false, id = D) => F(([txt, at, id]) => {
    const d = window.__fub.DX[id], A = window.__fub.dxApi;
    for (let i = 0; i < d.S.body.length; i++) {
      const par = d.S.body[i]; if (par.k !== 'p') continue; const o = A.dxPText(par).indexOf(txt);
      if (o >= 0) { A.dxSetSel(d, { s: 'body', p: i, o }, { s: 'body', p: i, o: at ? o : o + txt.length }); A.dxFocus(d); return true; }
    }
    return false;
  }, [txt, at, id]);
  const at = async () => { const b = await p.locator('.pane[data-focus] .dx-stage').boundingBox(), u = await F(() => window.__fub.DX['docx-lettera'].u); return (x, y) => [b.x + x * u, b.y + y * u]; };
  /* i segni e le forme libere (il lazo prende entrambi; la forma automatica nasce forma, `k: 'sh'`) */
  const ink = () => F(() => { const d = window.__fub.DX['docx-lettera']; return Object.keys(d.objs).filter((id) => d.L.objs[id] && (d.objs[id].k === 'ink' || (d.objs[id].k === 'sh' && d.objs[id].wrap !== 'inline'))).map((id) => { const o = d.objs[id]; return o.k === 'sh' ? `forma:${o.shape || (o.sh && o.sh.k)}` : `${o.pen}${o.poly ? '/poly' : ''}`; }); });
  return {
    /* la prima apertura: le pagine si annunciano mentre il motore impagina (380 ms); poi i fogli salgono al loro posto */
    async dx31carica() {
      await F(() => window.__fub.show('docx-verbale')); await w(120);
      console.log('subito →', JSON.stringify(await F(() => { const d = window.__fub.DX['docx-verbale']; return { carica: d && d.el.dataset.loading !== undefined, pagine: d && d.pages }; })));
      await shot(`dx31-carica-${scheme}`); await w(800);
      console.log('dopo →', JSON.stringify(await F(() => { const d = window.__fub.DX['docx-verbale']; return { carica: d.el.dataset.loading !== undefined, pagine: d.pages, ro: !!d.ro, fmt: d.fmt }; })));
      await shot(`dx31-odt-${scheme}`);
      await pick('', true, 'docx-verbale'); await p.keyboard.type('Visto. '); await w(400);
      console.log('.odt si scrive →', JSON.stringify(await F(() => { const d = window.__fub.DX['docx-verbale']; return { prima: window.__fub.dxApi.dxPText(d.S.body[0]).slice(0, 40), passi: d.hi }; })));
      await p.keyboard.press('Control+z'); await w(300);
    },
    /* l'.rtf si legge soltanto: la fascia offre la copia .docx; il file rotto mostra il riquadro e recupera il testo */
    async dx31formati() {
      await open('docx-vecchio'); await shot(`dx31-rtf-${scheme}`);
      console.log('.rtf →', JSON.stringify(await F(() => { const d = window.__fub.DX['docx-vecchio']; return { ro: !!d.ro, fmt: d.fmt, fascia: d.bands.textContent.trim().slice(0, 90), spenti: [...document.querySelectorAll('.pane[data-focus] .of-bar [data-c]')].filter((b) => b.disabled || b.getAttribute('aria-disabled') === 'true').length }; })));
      await p.keyboard.press('Control+h'); await w(400); console.log('.rtf, Ctrl H →', JSON.stringify(await F(() => { const f = document.querySelector('.pane[data-focus] .of-find'); return f ? { bottone: !f.querySelector('[data-f="rep"]').hidden, riga: !f.querySelector('.of-fr2').hidden, vista: getComputedStyle(f.querySelector('.of-fr2')).display } : 'nessuna ricerca'; }))); await shot(`dx31-rtf-cerca-${scheme}`); await p.keyboard.press('Escape'); await w(300);
      const t0 = await F(() => window.__fub.dxApi.dxPlain(window.__fub.DX['docx-vecchio']).length);
      await pick('', true, 'docx-vecchio'); await p.keyboard.type('xyz'); await w(300);
      console.log('scrivere nell\'.rtf →', await F(() => window.__fub.dxApi.dxPlain(window.__fub.DX['docx-vecchio']).length) - t0, await F(() => document.querySelector('#toasts .toast-f:last-child') && document.querySelector('#toasts .toast-f:last-child').textContent.slice(0, 90)));
      await p.locator('.pane[data-focus] [data-dx-copy]').click(); await w(1100);
      console.log('copia →', JSON.stringify(await F(() => { const f = window.__fub.focus(), id = f && f.active, d = window.__fub.DX[id]; return { id, titolo: id && window.__fub.N[id].t, ro: d && !!d.ro, fmt: d && d.fmt }; })));
      await shot(`dx31-copia-${scheme}`);
      await open('docx-rotto'); await shot(`dx31-rotto-${scheme}`);
      console.log('barra del file rotto →', JSON.stringify(await F(() => { const bs = [...document.querySelectorAll('.pane[data-focus] .of-bar [data-c]')].filter((b) => b.offsetParent); return { tutti: bs.length, accesi: bs.filter((b) => b.getAttribute('aria-disabled') !== 'true' && !b.hasAttribute('data-off')).map((b) => b.dataset.c), premuti: bs.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset.c), valori: [...document.querySelectorAll('.pane[data-focus] .of-bar .of-fv')].map((v) => v.textContent) }; })));
      console.log('rotto →', JSON.stringify(await F(() => ({ riquadro: !!document.querySelector('.pane[data-focus] .dx-err'), stato: document.querySelector('.status-words').textContent }))));
      await p.locator('.pane[data-focus] [data-dx-rescue]').click(); await w(1100);
      console.log('recupero →', JSON.stringify(await F(() => { const f = window.__fub.focus(), d = f && window.__fub.DX[f.active]; return { id: f && f.active, titolo: f && window.__fub.N[f.active].t, par: d && d.S.body.length, ultimo: d && window.__fub.dxApi.dxPText(d.S.body[d.S.body.length - 1]) }; })));
      await shot(`dx31-recupero-${scheme}`);
    },
    /* «Quali?»: le parti che Fub non sa mostrare, salvate identiche */
    async dx31quali() {
      await open(); await p.locator('.pane[data-focus] [data-dx-kept]').click(); await w(400); await shot(`dx31-quali-${scheme}`);
      console.log('quali →', JSON.stringify(await F(() => [...document.querySelectorAll('.dx-kept li b')].map((b) => b.textContent))));
      await p.keyboard.press('Escape'); await w(250);
      await p.locator('.pane[data-focus] [data-dx-band-off]').click(); await w(400);
      console.log('fascia chiusa →', await F(() => window.__fub.DX['docx-lettera'].bands.hidden));
    },
    /* l'intestazione: doppio clic sopra il corpo, si scrive, un clic nel corpo la chiude */
    async dx31testa() {
      await open(); await pick('Gentile', true);
      const hl = await F(() => { const d = window.__fub.DX['docx-lettera'], l = d.L.pages[0].lines.find((l) => l.s !== 'body' && l.s.startsWith('hdr')); return l && { x: 300, y: d.top[0] + l.y + l.h / 2, s: l.s }; });
      console.log('riga dell\'intestazione →', JSON.stringify(hl));
      const P = await at(); await p.mouse.dblclick(...P(hl.x, hl.y)); await w(450);
      await p.keyboard.press('End'); await p.keyboard.type(' · Verona'); await w(400);
      console.log('intestazione →', JSON.stringify(await F(() => { const d = window.__fub.DX['docx-lettera']; return { hf: !!d.hf, testo: window.__fub.dxApi.dxPText(d.S[d.sel.f.s][0]), sezione: d.sel.f.s }; })));
      await shot(`dx31-testa-${scheme}`);
      await p.mouse.click(...P(200, 330)); await w(400);
      console.log('fuori →', JSON.stringify(await F(() => { const d = window.__fub.DX['docx-lettera']; return { hf: !!d.hf, sezione: d.sel.f.s }; })));
      await p.keyboard.press('Control+z'); await w(300);
    },
    /* il lazo: la forma automatica (penna ferma alla fine), i segni presi, Trasforma in forma, Riproduci, Nascondi, Canc */
    async dx31lazo() {
      await open(); await sec('draw');
      /* rientrando in Disegna l'attrezzo è già la penna: un secondo clic aprirebbe il suo menu */
      if (await F(() => window.__fub.DX['docx-lettera'].tool !== 'pen')) { await p.locator('.pane[data-focus] [data-dxk="pen"]').click(); await w(150); }
      /* il foglio scorre perché i gesti cadano sopra l'astuccio: a 100% il punto (400, 520) è sotto il bordo dello schermo */
      await F(() => { const d = window.__fub.DX['docx-lettera']; d.scroll.scrollTop = Math.round(400 * d.u); }); await w(250);
      const P = await at();
      /* un cerchio tremolante, poi la penna ferma: diventa un'ellisse prima di alzarla */
      await p.mouse.move(...P(430, 520)); await p.mouse.down();
      for (let i = 1; i <= 36; i++) { const a = (i / 36) * Math.PI * 2; await p.mouse.move(...P(400 + Math.cos(a) * 30 + Math.sin(i) * 1.5, 520 + Math.sin(a) * 22)); }
      await w(700); await clip(`dx31-forma-viva-${scheme}`, 0, 0, 1280, 800); await p.mouse.up();   /* a tasto premuto la foto dell'elemento farebbe scorrere la pagina: si ritaglia */ await w(350);
      console.log('penna ferma →', JSON.stringify(await ink()));
      /* Forma automatica spenta: lo stesso gesto resta un tratto; poi un rettangolo storto, che diventa forma col comando */
      await cmd('k-auto'); console.log('automatica →', await F(() => window.__fub.dxApi && document.querySelector('.pane[data-focus] [data-c="k-auto"]').getAttribute('aria-pressed')));
      await p.mouse.move(...P(110, 560)); await p.mouse.down();
      for (const [x, y] of [[230, 562], [231, 600], [111, 601], [110, 563]]) await p.mouse.move(...P(x, y), { steps: 8 });
      await w(700); await p.mouse.up(); await w(300);
      await cmd('k-auto');
      console.log('rettangolo a mano →', JSON.stringify(await ink()));
      await p.locator('.pane[data-focus] [data-dxk="lasso"]').click(); await w(150);
      await p.mouse.move(...P(90, 545)); await p.mouse.down();
      for (const [x, y] of [[460, 545], [460, 615], [90, 615], [90, 547]]) await p.mouse.move(...P(x, y), { steps: 6 }); await p.mouse.up(); await w(500);
      console.log('lazo →', JSON.stringify(await F(() => { const d = window.__fub.DX['docx-lettera']; return { presi: d.inkSel && d.inkSel.ids.map((id) => d.objs[id].pen + (d.objs[id].poly ? '/' + d.objs[id].poly : '')), bottoni: d.inkBar && [...d.inkBar.querySelectorAll('[data-ink]')].map((b) => `${b.dataset.ink}${b.disabled ? '×' : ''}`) }; })));
      await shot(`dx31-lazo-${scheme}`);
      await p.locator('.ink-sel [data-ink="shape"]').click(); await w(500);
      console.log('Trasforma in forma →', JSON.stringify(await ink())); await shot(`dx31-forme-${scheme}`);
      await p.locator('.ink-sel [data-ink="color"]').click(); await w(300); await shot(`dx31-lazo-colore-${scheme}`); await p.keyboard.press('Escape'); await w(200);
      await p.keyboard.press('Escape'); await w(200);
      await cmd('k-play'); await w(500); await shot(`dx31-riproduci-${scheme}`);
      console.log('riproduci →', JSON.stringify(await F(() => { const d = window.__fub.DX['docx-lettera']; return { suona: !!d.inkPlay, premuto: document.querySelector('.pane[data-focus] [data-c="k-play"]').getAttribute('aria-pressed') }; })));
      await w(3500);
      console.log('finito →', await F(() => !!window.__fub.DX['docx-lettera'].inkPlay));
      await cmd('k-hide'); await shot(`dx31-nascondi-${scheme}`);
      console.log('nascondi →', JSON.stringify(await F(() => { const d = window.__fub.DX['docx-lettera']; return { nascosto: !!d.inkHide, astuccio: !d.k.dock.hidden }; })));
      await cmd('k-hide');
      await p.locator('.pane[data-focus] [data-dxk="lasso"]').click(); await w(150);
      await p.mouse.move(...P(90, 545)); await p.mouse.down();
      for (const [x, y] of [[460, 545], [460, 615], [90, 615], [90, 547]]) await p.mouse.move(...P(x, y), { steps: 6 }); await p.mouse.up(); await w(400);
      await p.keyboard.press('Delete'); await w(400); console.log('Canc →', JSON.stringify(await ink()));
      await p.locator('.pane[data-focus] [data-dxk="undo"]').click(); await w(300); console.log('Annulla →', JSON.stringify(await ink()));
    },
    /* l'IME: la parola in composizione si vede nel suo riquadro, e si scrive alla fine (un passo solo) */
    async dx31ime() {
      await open(); await pick('Gentile', true); await w(200);
      const c = await p.context().newCDPSession(p), h0 = await F(() => window.__fub.DX['docx-lettera'].hi);
      await c.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 }); await w(120);
      await c.send('Input.imeSetComposition', { text: 'にほん', selectionStart: 3, selectionEnd: 3 }); await w(350);
      console.log('composizione →', JSON.stringify(await F(() => { const d = window.__fub.DX['docx-lettera']; return { pre: !d.pre.hidden, testo: d.pre.textContent, modello: window.__fub.dxApi.dxPText(d.S.body[d.sel.f.p]).slice(0, 12) }; })));
      await shot(`dx31-ime-${scheme}`);
      await c.send('Input.insertText', { text: '日本 ' }); await w(400);
      console.log('scritto →', JSON.stringify(await F(([h0]) => { const d = window.__fub.DX['docx-lettera']; return { pre: !d.pre.hidden, modello: window.__fub.dxApi.dxPText(d.S.body[d.sel.f.p]).slice(0, 14), passi: d.hi - h0 }; }, [h0])));
      await p.keyboard.press('Control+z'); await w(300);
      console.log('annulla →', await F(() => { const d = window.__fub.DX['docx-lettera']; return window.__fub.dxApi.dxPText(d.S.body[d.sel.f.p]).slice(0, 12); }));
      await c.detach();
    },
    /* l'equazione: scelta, Invio apre il modulo, si scrive e si vede cambiare */
    async dx31eq() {
      await open();
      await F(() => { const d = window.__fub.DX['docx-lettera'], A = window.__fub.dxApi; A.dxObjPick(d, 'eq1'); A.dxFocus(d); });
      await w(300); await p.locator('.pane[data-focus] .dx-frame').scrollIntoViewIfNeeded(); await w(400);
      await p.keyboard.press('Enter'); await w(500);
      await p.locator('.dx-eqf textarea').press('End'); await p.keyboard.type(' + \\frac{1}{2}'); await w(400);
      /* il tasto Frazione con un pezzo scelto: il pezzo va sopra la linea, resta scelto il denominatore da scrivere */
      await F(() => { const ta = document.querySelector('.dx-eqf textarea'), o = ta.value.indexOf('9 200'); ta.setSelectionRange(o, o + 5); });
      await p.locator('.dx-eqf [aria-label="Frazione"]').click(); await w(200);
      console.log('tasto Frazione →', JSON.stringify(await F(() => { const ta = document.querySelector('.dx-eqf textarea'); return ta.value.slice(ta.selectionStart, ta.selectionEnd); })));
      await p.keyboard.type('3'); await w(500); await shot(`dx31-eq-${scheme}`);
      console.log('frazioni dipinte →', await F(() => { const d = window.__fub.DX['docx-lettera']; for (const ln of d.L.flow) for (const f of ln.frags) if (f.eq) return f.eq.items.filter((q) => q.bar).length; return -1; }));
      console.log('equazione →', JSON.stringify(await F(() => window.__fub.DX['docx-lettera'].objs.eq1.src)));
      await p.keyboard.press('Enter'); await w(400);
      console.log('chiusa →', JSON.stringify(await F(() => ({ modulo: !!document.querySelector('.dx-eqf'), fuoco: document.activeElement.className }))));
      await p.keyboard.press('Control+z'); await w(300); console.log('annulla →', await F(() => window.__fub.DX['docx-lettera'].objs.eq1.src));
    },
    /* il modulo di uno stile: «Modifica lo stile …» dal menu degli stili */
    async dx31stile() {
      await open(); await sec('home'); await pick('olio su tela'); await cmd('style');
      await p.locator('.dx-stl-x').first().click(); await w(500); await shot(`dx31-stile-${scheme}`);
      console.log('modulo →', JSON.stringify(await F(() => { const f = document.querySelector('.dx-stf'); return f && { campi: f.querySelectorAll('input, select').length, prova: f.querySelector('.dx-stf-pv').textContent }; })));
      await p.keyboard.press('Escape'); await w(300);
    },
  };
};
