// Fa i PDF di prova del simulatore con Chromium senza schermo (`page.pdf`, non la finestra di stampa):
//   node genera.mjs lunga      → out/prova-lunga.pdf   (240 pagine, misure miste, sommario)
//   node genera.mjs modulo     → out/modulo-pdf.pdf    (da pdf/modulo.html: diagnosi, strategia, astuccio)
// Nessun file del vault vero: il testo è scritto qui, i caratteri sono quelli pubblici dell'app (letti e basta).
import { createRequire } from 'node:module';
import fs from 'node:fs';
const W = (process.env.FUB_CLIENT || new URL('../apps/client/', import.meta.url).pathname).replace(/\/?$/, '/');
const { chromium } = createRequire(W)('playwright');
const S = new URL('..', import.meta.url).pathname, which = process.argv[2] || 'lunga';
const fontDir = `${W}public/fonts/`, have = fs.readdirSync(fontDir).filter((f) => f.endsWith('.woff2'));
const b64 = (f) => fs.readFileSync(fontDir + f).toString('base64');
const faces = [['Hanken Grotesk', 'hanken-grotesk-latin-wght-normal.woff2', '100 900', 'normal'], ['Hanken Grotesk', 'hanken-grotesk-latin-wght-italic.woff2', '100 900', 'italic'], ['Newsreader', 'newsreader-latin-opsz-normal.woff2', '200 800', 'normal'], ['Newsreader', 'newsreader-latin-opsz-italic.woff2', '200 800', 'italic'], ['IBM Plex Mono', 'ibm-plex-mono-latin-400-normal.woff2', '400', 'normal'], ['IBM Plex Mono', 'ibm-plex-mono-latin-500-normal.woff2', '500', 'normal']]
  .filter((x) => x[1]).map(([fam, f, w, st]) => `@font-face{font-family:"${fam}";src:url(data:font/woff2;base64,${b64(f)}) format("woff2");font-weight:${w};font-style:${st}}`).join('\n');
if (process.argv.includes('--fonts')) { console.log(have.join('\n')); process.exit(0); }

function lunga() {
  const N = 240, per = 12;
  const temi = ['Lo scorrimento', 'Le miniature', 'Lo zoom', 'Le tessere', 'La coda delle rese', 'Il testo', 'La ricerca', 'La notte', 'Le annotazioni', 'Il tratto', 'La gomma', 'Le forme', 'La memoria', 'Due fogli', 'Il foglio stretto', 'I tasti', 'Il sommario', 'La didascalia', 'Il motore', 'La fine'];
  const frasi = [
    'Questa pagina esiste per essere attraversata: la rotella la porta via senza scatti, e quella dopo è già pronta.',
    'Nel documento ci sono duecentoquaranta pagine, ma nella finestra ne vivono quattro o cinque per volta: le altre sono solo una misura.',
    'Una pagina che esce dallo schermo lascia la sua tela a quella che entra; se torni indietro subito, la ritrovi com\'era.',
    'Il disegno si fa fuori dal filo principale: mentre il motore lavora, lo scorrimento resta del compositore.',
    'Ingrandendo, l\'immagine di prima si allarga subito e resta al suo posto finché quella nitida non è arrivata.',
    'Sopra una certa misura la pagina non si ridisegna intera: arrivano soltanto le tessere che si vedono.',
    'Il testo di questa pagina si può selezionare e cercare; lo strato che lo regge si costruisce quando la pagina è ferma.',
    'Un segno a penna è un tracciato in punti della pagina: lo zoom lo scala, non lo ricostruisce.',
    'La cifra grande in alto dice dove sei anche quando scorri in fretta, prima che il testo sia nitido.',
    'Le pagine larghe e quelle piccole stanno nella stessa colonna, centrate, ognuna con la sua misura vera.',
  ];
  let h = '';
  for (let i = 1; i <= N; i++) {
    const cap = Math.ceil(i / per), first = (i - 1) % per === 0, kind = i % 30 === 0 ? 'larga' : i % 47 === 0 ? 'piccola' : '';
    const bars = Array.from({ length: 14 }, (_, k) => { const v = 18 + ((i * 37 + k * 53) % 71); return `<rect x="${8 + k * 21}" y="${96 - v}" width="13" height="${v}" rx="2.5" fill="${k === i % 14 ? '#006e46' : '#c9d8cf'}"/>`; }).join('');
    const wave = Array.from({ length: 40 }, (_, k) => `${k ? 'L' : 'M'}${(8 + k * 7.4).toFixed(1)} ${(50 + 30 * Math.sin((k + i) / 3.1) * Math.cos(k / (5 + (i % 7)))).toFixed(1)}`).join('');
    h += `<section class="pg ${kind}">
<header><span>Prova lunga</span><span>${temi[(cap - 1) % temi.length]}</span></header>
<div class="num">${i}</div>
${first ? `<h1>${cap}. ${temi[(cap - 1) % temi.length]}</h1>` : i % 4 === 0 ? `<h2>${cap}.${((i - 1) % per) + 1} Pagina ${i}</h2>` : `<div class="h3">Pagina ${i}</div>`}
<p>${frasi[i % frasi.length]} ${frasi[(i * 3 + 1) % frasi.length]}</p>
<p>${frasi[(i * 7 + 2) % frasi.length]} <em>${frasi[(i + 5) % frasi.length]}</em></p>
<figure><svg viewBox="0 0 310 104" width="100%">${i % 2 ? bars : `<path d="${wave}" fill="none" stroke="#006e46" stroke-width="2" stroke-linecap="round"/><path d="M8 96H302" stroke="#c9d8cf"/>`}</svg><figcaption>Figura ${i}. Un disegno vettoriale diverso per ogni pagina: serve a vedere che la resa è proprio di questa.</figcaption></figure>
<p>${frasi[(i * 5 + 3) % frasi.length]} ${frasi[(i * 2 + 7) % frasi.length]} ${frasi[(i + 8) % frasi.length]}</p>
<p class="mono">pagina ${String(i).padStart(3, '0')} · capitolo ${String(cap).padStart(2, '0')} · ${kind || 'A4'}</p>
<footer>${i} / ${N}</footer></section>`;
  }
  return `<!doctype html><html lang="it"><meta charset="utf-8"><title>Prova lunga</title><style>${faces}
@page { size: A4; margin: 0 } @page larga { size: A4 landscape; margin: 0 } @page piccola { size: A5; margin: 0 }
* { box-sizing: border-box } body { margin: 0; font: 11.5pt/1.55 "Newsreader", Georgia, serif; color: #17221b }
.pg { position: relative; height: 297mm; padding: 26mm 24mm 22mm; break-after: page; overflow: hidden }
.pg.larga { page: larga; height: 210mm; padding: 22mm 30mm } .pg.piccola { page: piccola; height: 210mm; padding: 18mm 15mm; font-size: 10pt }
header { position: absolute; inset: 12mm 24mm auto; display: flex; justify-content: space-between; font: 500 8.5pt "Hanken Grotesk", sans-serif; letter-spacing: .06em; text-transform: uppercase; color: #57625b }
.piccola header, .piccola footer { inset-inline: 15mm } .larga header, .larga footer { inset-inline: 30mm }
footer { position: absolute; inset: auto 24mm 11mm; text-align: center; font: 500 8.5pt "Hanken Grotesk", sans-serif; color: #57625b }
.num { font: 600 76pt/1 "Hanken Grotesk", sans-serif; letter-spacing: -.04em; color: #dfe9e3; margin: 0 0 4mm -1mm } .piccola .num { font-size: 52pt }
h1 { font: 600 24pt/1.15 "Newsreader", serif; margin: 0 0 5mm; letter-spacing: -.012em } h2 { font: 600 15pt/1.2 "Newsreader", serif; margin: 0 0 4mm } .h3 { font: 600 11pt/1.2 "Hanken Grotesk", sans-serif; margin: 0 0 4mm; color: #006e46 }
p { margin: 0 0 3.6mm; text-align: justify; hyphens: auto } figure { margin: 6mm 0; padding: 4mm; border: .6pt solid #d1dad4; border-radius: 3mm } figcaption { font: 8.5pt/1.4 "Hanken Grotesk", sans-serif; color: #57625b; margin-top: 2mm }
.mono { font: 8.5pt "IBM Plex Mono", monospace; color: #57625b; text-align: left }
</style><body>${h}</body></html>`;
}

const html = which === 'lunga' ? lunga() : fs.readFileSync(`${S}pdf/modulo.html`, 'utf8').replace('/*@FACES@*/', faces);
const out = which === 'lunga' ? 'prova-lunga.pdf' : 'modulo-pdf.pdf';
const b = await chromium.launch(), p = await b.newPage();
await p.setContent(html, { waitUntil: 'load' }); await p.evaluate(() => document.fonts.ready);
const pdf = await p.pdf({ preferCSSPageSize: true, printBackground: true, outline: true, tagged: true });
fs.writeFileSync(`${S}out/${out}`, pdf); await b.close();
console.log(out, (pdf.length / 1024).toFixed(0) + ' KB');
