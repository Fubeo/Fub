/* ——— primo disegno ——— */
function settle() { placeTree(false); markRail(false); segms.forEach((x) => x.place(false)); placeOutline(false); graphResize(); }
$$('[data-ic]').forEach((el) => el.insertAdjacentHTML('afterbegin', ic(el.dataset.ic, Number(el.dataset.icSize) || 16)));
$('.vault-chip').insertAdjacentHTML('beforeend', ic('caret-down', 12));
win.dataset.hints = 'off';   /* i suggerimenti di tasti sotto il foglio: spenti, finché non li si accende */
if (win.dataset.width !== 'piena') edOpt('width', 'piena');
luce = segm($('#luce'), isDark() ? 'dark' : 'light', (v, b) => light(v, b));
segm($('#passo'), '1', (v) => { SLOW = Number(v); root.style.setProperty('--state', `${90 * SLOW}ms`); });
winSeg = segm($('#finestra'), 'piena', (v) => { if (v === 'phone') { mbMode(true); return; } if (MB.on) mbMode(false); winTo(v === 'piena' ? null : Number(v)); });
{ const sw = segm($('#cambio'), PREF.tabSwitch, (v) => setPref('tabSwitch', v)); prefWatch.push((k, v) => { if (k === 'tabSwitch') sw.set(v, true); }); }
if (isDark()) { const lb = $('[data-act="light"]'); lb.innerHTML = ic('sun'); lb.dataset.tip = 'Passa al giorno'; } else $('[data-act="light"]').dataset.tip = 'Passa alla notte';
drawNotices();
/* il primo pannello: l'editor è nato nel suo posto provvisorio, a misura di foglio, e ora ci entra */
{
  const p = makePane(); LAY = { k: 'leaf', p }; PANES.push(p); rebuild(); p.vLive.append(win); $('#win-home').remove();
  FOCUS = p; p.stamp = ++focusSeq; p.el.dataset.focus = ''; p.kind = 'live'; p.el.dataset.kind = 'live';
  BUF.push(LIVE_ID, 'allestimento', 'pdf-modulo', 'svg-pianta', 'benvenuto');   /* i file aperti all'avvio, dal più recente */
  p.active = LIVE_ID; p.hist = [LIVE_ID]; p.hi = 0;
  $('#page').dataset.flip = '';
  histOf(LIVE_ID);
  renderSide(false); caption(p, false); drawMode(p); spy(); renderStack(false); syncKeys(); drawHeads();
}
divider($('#div-left'), '--side-w', 200, 380, 248, 1);
divider($('#div-right'), '--insp-w', 240, 420, 284, -1);
palcoInit(); settle(); fitRail(); obBoot();
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { settle(); renderStack(false); fitRail(); });
new ResizeObserver(() => fitRail()).observe(ribbon);
new ResizeObserver(() => { if (app.dataset.moving === undefined) { placeTree(false); placeOutline(false); segms.forEach((x) => x.place(false)); } fitFrame(); }).observe(app);
addEventListener('resize', () => { if (WIN.w !== null && WIN.w > deskW()) setWin(Math.max(720, deskW())); settle(); });
listenEditor();
pdfListen();
if (location.hash === '#piano-editor') openPlan(); else if (location.hash === '#piani-craft') openCraftPlans();

setLive(true);   /* il contrasto del sistema vale dall'avvio */

window.__fub = { toast, drawer, setModeOf: (m) => setMode(FOCUS, m), XL, HIST, S, G, N, PANES, PREF, HARV, DESK, doneTodo, commit, snapLive, hashOf, touch, show, showIn, openBeside, splitPane, splitFrom, closePane, closeBuf, swapPanes, movePane, equalize, BUF, openSwitcher, closeSwitcher, swState: () => SW, lay: () => LAY, layRects, M: () => M, graphMode, setPref, winTo, SETV, SET, setPut, setGet, setGo, setJump, PV, thPick, thApply, thCancel, PDFS, PDF_HAND, SVG_HAND, SVG_DOCS, pdfDoc, setMode, modeOf, pdkTool, DX, CITE, citeOpen, WS, wsApply, wsSave, wsCapture, wsCur: () => WS_CUR, openPalette, focus: () => FOCUS, trashNote, notes, NT, ntItems, SPOT, READ, LK_OFF, lkBeside, lkToggle, lkLink, lkAt, rpPct, LGV, gpSet, gpClear, gpTo, gpIx, pathAsk, lgvWalk, gpFind, JMP, jmpTargets, jmpLabels, jmpClose,
  OBS, obIndex, obsSrc, obChanged, obSetLines, obResolve, kbBoardParse, kbToMd, kbMove, exParse, exToMd, exMove, exRetext, lzCompress, lzDecompress,
  tkParse, tkFormat, tkApply, tkPatchLine, tkToggle, tkNextOccurrence, tkNextDate, tkRule, restoreVersion, histOf, tkRun, tkQuery, dvQuery, dvParse, tpRender, obNewFromTemplate, obNewDaily, obFolderTpl, obArrivoPage, obCounts, TODO, doneTodo, newDaily, newNote, tplMenu,
  exNewInNote, exCardOpen, exCardClose, exvLive, EX_HAND, exkTool, exvUndo, exvHist, MODE, bfFromDv, bfRun, bfYaml, bfMenuItem, bfCreate, bfHeadOf, fmtOf,
  SC, scRun, scRunCmd, scSource, scSetAllowed, obRefresh, cvParse, cvFileId, cvLinksOf, cvOf, isCanvas, obDlgClose: () => document.querySelectorAll('.ob-dlg-back').forEach((x) => x.remove()) };   /* per il banco di prova */
/* v31: la pagina del documento è dipinta, il testo non è nel DOM: le scene scelgono e comandano dal modello */
window.__fub.welcome = WELCOME;
window.__fub.img = { IMG, IMV_HOLD, imgRelease, imgLightbox, imgLbClose, lb: () => IMV_LB, live: () => [...imvLive].map((v) => ({ id: v.id, status: v.status, scale: +v.s.scale.toFixed(3), rot: v.s.rotation, lb: !!v.o.lb })) };
window.__fub.av = { AV, AVS, AV_HOLD, avRelease, avPlay, avPause, avSeek, live: () => [...avLive].map((v) => ({ id: v.id, status: v.status })), st: (id) => ({ ...avS(id) }), fs: () => !!AV_FS,
  rec: (k) => { if (k === 'ok') REC_SIM = null; else if (k) REC_SIM = k; return { st: REC.st, t: Math.round(recNow()), marks: REC.marks.slice() }; }, recLost };
window.__fub.at = atApi();
window.__fub.dlg = dlgApi();
window.__fub.pdfx = pdfApi();
window.__fub.trova = ctApi();
window.__fub.presenta = prApi();
window.__fub.web = webApi();
window.__fub.anteprima = lpApi();
window.__fub.mermaid = mmApi();
window.__fub.componenti = cpApi();
window.__fub.mobile = mbApi();
window.__fub.palco = palcoApi();
window.__fub.astuccio = podApi();
window.__fub.svgBarra = svbApi();
window.__fub.barre = fbApi();
window.__fub.dxApi = { dxSetSel, dxFocus, dxPText, dxPlain, dxRevs, dxTool, dxObjPick, dxUndo, dxCaretRect, dxGo, dxInkIds, dxRange };
