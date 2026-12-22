// Le scene del documento di testo (v31: la pagina è dipinta, come farà WordCraft; il testo non è nel DOM, quindi le scene
// scelgono e leggono dal modello con window.__fub.dxApi, e fanno i gesti veri con il mouse e la tastiera).
export default ({ p, shot, clip, w, scheme }) => {
  const F = (fn, ...a) => p.evaluate(fn, ...a);
  const D = 'docx-lettera';
  const open = async (id = D) => { await F((id) => window.__fub.show(id), id); await w(900); };
  const sec = async (id) => { await p.locator(`.pane[data-focus] .of-tab[data-sec="${id}"]`).click(); await w(450); };
  /* un comando della barra; se a questa larghezza sta nel menu «…», ci si arriva da lì, come la persona */
  const cmd = async (c) => {
    const b = p.locator(`.pane[data-focus] [data-c="${c}"]`).first();
    if (await b.isVisible()) await b.click();
    else { const name = await b.getAttribute('aria-label'); await p.locator('.pane[data-focus] [data-more]:visible').first().click(); await w(250); await p.locator('.context-menu button', { hasText: name }).first().click(); }
    await w(350);
  };
  /* sceglie un passo nel modello (o mette il cursore al suo inizio, `at`) e dà il fuoco al campo della tastiera */
  const pick = (txt, at = false, id = D) => F(([txt, at, id]) => {
    const d = window.__fub.DX[id], A = window.__fub.dxApi;
    for (let i = 0; i < d.S.body.length; i++) {
      const par = d.S.body[i]; if (par.k !== 'p') continue; const o = A.dxPText(par).indexOf(txt);
      if (o >= 0) { A.dxSetSel(d, { s: 'body', p: i, o }, { s: 'body', p: i, o: at ? o : o + txt.length }); A.dxFocus(d); return true; }
    }
    return false;
  }, [txt, at, id]);
  /* lo stesso passo, ma scelto trascinando il mouse sopra: come la persona (la barretta del formato nasce dal gesto) */
  const drag = async (txt) => {
    await pick(txt); await w(120);
    const r = await F(() => { const s = [...document.querySelectorAll('.pane[data-focus] .dx-sels > .dx-r')].map((e) => e.getBoundingClientRect()); return s.length ? { x0: s[0].left + 1, y0: s[0].top + s[0].height / 2, x1: s[s.length - 1].right - 1, y1: s[s.length - 1].top + s[s.length - 1].height / 2 } : null; });
    if (!r) return console.log('drag: nessun riquadro della scelta');
    await p.mouse.move(r.x0, r.y0); await p.mouse.down(); await p.mouse.move(r.x1, r.y1, { steps: 8 }); await p.mouse.up(); await w(450);
  };
  const st = (id = D) => F((id) => {
    const d = window.__fub.DX[id], s = d.st || {};
    return { pagine: d.pages, z: +d.z.toFixed(3), parole: d.words, rev: d.revN, scelte: s.sel, b: s.b, stile: s.styleName, cella: !!s.cell, passi: d.hi, ogg: d.obj, attrezzo: d.tool, segni: s.inkN, sez: d.bar.section, barretta: !!d.mini, stato: document.querySelector('.status-words').textContent };
  }, id);
  const stage = () => p.locator('.pane[data-focus] .dx-stage').boundingBox();
  const u = () => F(() => window.__fub.DX['docx-lettera'].u);
  return {

    async dx() { await open(); await pick('Gentile', true); await w(300); console.log(JSON.stringify(await st())); await shot(`dx-${scheme}`); },
    async dxsez() {
      await open(); for (const s of ['home', 'insert', 'draw', 'layout', 'review']) { await sec(s); await clip(`dx-sez-${s}-${scheme}`, 296, 60, 830, 44); }
      /* le sezioni del contesto: l'oggetto scelto */
      await F(() => { const d = window.__fub.DX['docx-lettera'], id = Object.keys(d.objs).find((k) => d.objs[k].k === 'img'); window.__fub.dxApi.dxObjPick(d, id); }); await w(450);
      console.log('oggetto →', JSON.stringify(await st())); await clip(`dx-sez-obj-${scheme}`, 296, 60, 830, 44);
    },
    async dxsel() { await open(); await drag('olio su tela'); console.log(JSON.stringify(await st()), await F(() => { const r = document.querySelector('.pane[data-focus] .dx-sels > .dx-r'); return [document.activeElement.className, r && getComputedStyle(r).backgroundColor]; })); await shot(`dx-sel-${scheme}`); },
    async dxfind() { await open(); await pick('Gentile', true); await p.keyboard.press('Control+h'); await w(300); await p.keyboard.type('marzo'); await w(500); await shot(`dx-find-${scheme}`); },
    /* i comandi: formato, stile, tabella, annulla */
    async dxcmd() {
      await open(); await sec('home');
      await pick('olio su tela'); await p.keyboard.press('Control+b'); await w(250); console.log('grassetto', JSON.stringify(await st()));
      await cmd('style'); await shot(`dx-stili-${scheme}`);
      await p.locator('.of-opt', { hasText: 'Titolo 2' }).first().click(); await w(450); console.log('stile', JSON.stringify(await st()));
      await p.keyboard.press('Control+z'); await w(300); console.log('annulla', JSON.stringify(await st()));
      await sec('insert'); await pick('Gentile dottoressa,'); await p.keyboard.press('End'); await cmd('table'); await shot(`dx-tabella-${scheme}`);
      await p.locator('.of-tgg i').nth(10).click(); await w(500); console.log('tabella', JSON.stringify(await st()));
      await p.keyboard.type('Uno'); await p.keyboard.press('Tab'); await p.keyboard.type('Due'); await w(700); await shot(`dx-tabella2-${scheme}`); console.log('scritta', JSON.stringify(await st()));
    },
    /* Registra modifiche, un commento nuovo, accetta dalla barra destra */
    async dxrev() {
      await open(); await sec('review'); await cmd('track');
      await pick('Gentile'); await p.keyboard.type('Egregia'); await w(800);
      await pick('verbale di consegna'); await p.keyboard.press('Control+Alt+m'); await w(400); await p.keyboard.type('Serve anche il condition report.'); await shot(`dx-commento-${scheme}`); await p.keyboard.press('Enter'); await w(900);
      console.log(JSON.stringify(await F(() => { const d = window.__fub.DX['docx-lettera']; return { rev: d.revN, cm: d.comments.length, bolle: d.marks.children.length, schede: document.querySelectorAll('.dx-card').length }; })));
      await shot(`dx-rev-${scheme}`);
      /* largo: Accetta sulla scheda della barra destra; stretto (la barra è chiusa): dal nastro, «Revisione successiva» e «Accetta» */
      if (await p.locator('[data-dx-acc]').first().isVisible()) await p.locator('[data-dx-acc]').first().click();
      else {
        const r0 = (await st()).rev; await pick('Gentile', true); await cmd('rv-n');
        await p.locator('.pane[data-focus] .of-bar [data-more]').click(); await w(300); await shot(`dx-rev-stretto-${scheme}`);
        await p.locator('.context-menu button').filter({ hasText: /^Accetta/ }).first().click(); await w(400);
        console.log('stretto: «…» → Accetta', r0, '→', (await st()).rev);
      }
      await w(900);
      console.log('accettata', JSON.stringify(await st()));
      await p.locator('.dx-bub').first().click(); await w(450); await shot(`dx-filo-${scheme}`);
    },
    /* le tre viste, lo zoom e la carta adattata */
    async dxviste() {
      await open(); await F(() => window.__fub.setMode(window.__fub.focus(), 'scrittura')); await w(700); await shot(`dx-scrittura-${scheme}`);
      await F(() => window.__fub.setMode(window.__fub.focus(), 'lettura')); await w(700); await shot(`dx-lettura-${scheme}`);
      /* in Lettura si cerca e basta: Ctrl H apre la ricerca senza «Sostituisci»; tornati in Pagina, il bottone torna */
      await p.keyboard.press('Control+h'); await w(400); console.log('Lettura, Ctrl H →', JSON.stringify(await F(() => { const f = document.querySelector('.pane[data-focus] .of-find'); return f ? { bottone: !f.querySelector('[data-f="rep"]').hidden, riga: !f.querySelector('.of-fr2').hidden, vista: getComputedStyle(f.querySelector('.of-fr2')).display } : 'nessuna ricerca'; })));
      await shot(`dx-lettura-cerca-${scheme}`);
      await F(() => window.__fub.setMode(window.__fub.focus(), 'pagina')); await w(500); console.log('Pagina →', JSON.stringify(await F(() => { const f = document.querySelector('.pane[data-focus] .of-find'); return f ? { bottone: !f.querySelector('[data-f="rep"]').hidden, riga: !f.querySelector('.of-fr2').hidden, vista: getComputedStyle(f.querySelector('.of-fr2')).display } : 'nessuna ricerca'; })));
      await p.keyboard.press('Escape'); await w(300);
      await F(() => window.__fub.setMode(window.__fub.focus(), 'pagina')); await w(700); await cmd('zoom'); await shot(`dx-zoom-${scheme}`);
      await p.locator('[data-zm="page"]').click(); await w(900); await shot(`dx-zoom-pagina-${scheme}`);
      const zb = async () => { if (!(await p.locator('[data-adapt]').isVisible())) await cmd('zoom'); };
      await zb(); await p.locator('[data-adapt]').click(); await w(500); await shot(`dx-carta-box-${scheme}`); await p.keyboard.press('Escape'); await w(300); await shot(`dx-carta-${scheme}`);
      await zb(); await p.locator('[data-adapt]').click(); await w(300); await p.locator('[data-zm="auto"]').click(); await w(500); await p.keyboard.press('Escape'); await w(300);
      console.log('zoom di nuovo automatico', JSON.stringify(await st()));
    },
    /* la pagina: margini; il disegno, le forme, la casella e il testo attorno */
    async dxlayout() {
      await open(); await sec('layout'); await cmd('marg'); await shot(`dx-margini-${scheme}`);
      await p.locator('.context-menu button').nth(3).click(); await w(700); await shot(`dx-larghi-${scheme}`);
      console.log(JSON.stringify(await F(() => { const d = window.__fub.DX['docx-lettera']; return { marg: d.marg, pagine: d.pages }; })));
      await p.keyboard.press('Control+z'); await w(500);
      await sec('insert'); await pick('Gentile', true); await cmd('draw'); await p.locator('.context-menu button').first().click(); await w(900); await shot(`dx-oggetto-${scheme}`);
      await cmd('ow-square'); await w(500); await shot(`dx-oggetto-q-${scheme}`);
      console.log(JSON.stringify(await F(() => { const d = window.__fub.DX['docx-lettera']; return { sez: d.bar.section, ogg: d.obj, wrap: d.obj && d.objs[d.obj].wrap, pagine: d.pages }; })));
      await pick('Restiamo', true); await sec('insert'); await cmd('shape'); await shot(`dx-forme-${scheme}`);
      await p.locator('.context-menu button').nth(5).click(); await w(700); await shot(`dx-stella-${scheme}`);
      await pick("L'opera viaggerebbe", true); await sec('insert'); await cmd('box'); await w(500); await p.keyboard.type('Nota per il trasporto'); await w(400); await shot(`dx-casella-${scheme}`);
      console.log('forma e casella', JSON.stringify(await F(() => { const d = window.__fub.DX['docx-lettera']; return Object.values(d.objs).map((o) => `${o.k}:${o.shape || ''}:${o.wrap}`); })));
    },
    /* la penna, l'evidenziatore e il lazo sul foglio (gli attrezzi sono nell'astuccio, dxk*) */
    async dxpenna() {
      await open(); await sec('draw'); await w(200);
      const b = await stage(), k = await u();
      await p.mouse.move(b.x + 110 * k, b.y + 470 * k); await p.mouse.down(); for (let i = 1; i <= 24; i++) await p.mouse.move(b.x + (110 + i * 9) * k, b.y + (470 + Math.sin(i / 2.2) * 7) * k); await p.mouse.up(); await w(300);
      await p.locator('.pane[data-focus] [data-dxk="hi"]').click(); await p.mouse.move(b.x + 96 * k, b.y + 405 * k); await p.mouse.down(); await p.mouse.move(b.x + 330 * k, b.y + 406 * k, { steps: 10 }); await p.mouse.up(); await w(300);
      console.log(JSON.stringify(await st())); await shot(`dx-penna-${scheme}`);
      await p.locator('.pane[data-focus] [data-dxk="lasso"]').click(); await w(150);
      await p.mouse.move(b.x + 100 * k, b.y + 450 * k); await p.mouse.down(); for (const [x, y] of [[360, 450], [360, 495], [100, 495], [100, 452]]) await p.mouse.move(b.x + x * k, b.y + y * k, { steps: 6 }); await p.mouse.up(); await w(500);
      console.log('lazo', JSON.stringify(await F(() => { const d = window.__fub.DX['docx-lettera']; return { presi: d.inkSel && d.inkSel.ids.length, barretta: !!d.inkBar }; }))); await shot(`dx-lazo-${scheme}`);
    },
    /* stretto: due e tre pannelli */
    async dxstretto() {
      await open(); await F(() => window.__fub.splitFrom(window.__fub.focus(), 'right')); await w(900); await F(() => window.__fub.show('docx-lettera')); await w(900); await shot(`dx-due-${scheme}`);
      await F(() => window.__fub.splitFrom(window.__fub.focus(), 'right')); await w(900); await F(() => window.__fub.show('docx-lettera')); await w(900); await shot(`dx-tre-${scheme}`);
    },
    async dxfondo() { await open(); await F(() => { const d = window.__fub.DX['docx-lettera']; d.scroll.scrollTop = d.scroll.scrollHeight; }); await w(400); await shot(`dx-fondo-${scheme}`); },
  };
};
