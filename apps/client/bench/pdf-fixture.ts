// Il PDF lungo del banco (piano `piano/cornice-pdf` T1): lo stesso documento
// di `prova-lunga.pdf` del prototipo, con le regole di `lunga()` in
// `PLAN-ui/genera-pdf.mjs`, scritto a mano come `contractPdf()` di
// `craft-fixture.ts`. Il prototipo lo stampa da Chromium coi suoi caratteri;
// qui servono solo i caratteri standard del PDF (`/Helvetica`,
// `/Helvetica-Bold`, `/Times-Roman`, nessun carattere incorporato) e i flussi
// senza compressione: le pagine, le misure, i titoli, le frasi e il sommario
// sono gli stessi, il disegno della pagina no.

/// Quante pagine, e ogni quante comincia un capitolo.
export const LONG_PDF_PAGES = 240;
const PER_CHAPTER = 12;

/// Le misure delle pagine in punti: A4, A4 orizzontale, A5.
export const A4: readonly [number, number] = [595, 842];
export const A4_WIDE: readonly [number, number] = [842, 595];
export const A5: readonly [number, number] = [420, 595];

const THEMES = [
  "Lo scorrimento", "Le miniature", "Lo zoom", "Le tessere", "La coda delle rese", "Il testo", "La ricerca", "La notte",
  "Le annotazioni", "Il tratto", "La gomma", "Le forme", "La memoria", "Due fogli", "Il foglio stretto", "I tasti",
  "Il sommario", "La didascalia", "Il motore", "La fine",
];

const SENTENCES = [
  "Questa pagina esiste per essere attraversata: la rotella la porta via senza scatti, e quella dopo è già pronta.",
  "Nel documento ci sono duecentoquaranta pagine, ma nella finestra ne vivono quattro o cinque per volta: le altre sono solo una misura.",
  "Una pagina che esce dallo schermo lascia la sua tela a quella che entra; se torni indietro subito, la ritrovi com'era.",
  "Il disegno si fa fuori dal filo principale: mentre il motore lavora, lo scorrimento resta del compositore.",
  "Ingrandendo, l'immagine di prima si allarga subito e resta al suo posto finché quella nitida non è arrivata.",
  "Sopra una certa misura la pagina non si ridisegna intera: arrivano soltanto le tessere che si vedono.",
  "Il testo di questa pagina si può selezionare e cercare; lo strato che lo regge si costruisce quando la pagina è ferma.",
  "Un segno a penna è un tracciato in punti della pagina: lo zoom lo scala, non lo ricostruisce.",
  "La cifra grande in alto dice dove sei anche quando scorri in fretta, prima che il testo sia nitido.",
  "Le pagine larghe e quelle piccole stanno nella stessa colonna, centrate, ognuna con la sua misura vera.",
];

/// La misura della pagina `i` (da 1), come le classi `larga` e `piccola` del
/// prototipo: orizzontale ogni 30 pagine, A5 ogni 47 (la larga vince).
export function longPdfPageSize(i: number): readonly [number, number] {
  if (i % 30 === 0) return A4_WIDE;
  if (i % 47 === 0) return A5;
  return A4;
}

/// Il capitolo della pagina `i` e il suo tema.
function chapterOf(i: number): { readonly chapter: number; readonly theme: string } {
  const chapter = Math.ceil(i / PER_CHAPTER);
  return { chapter, theme: THEMES[(chapter - 1) % THEMES.length]! };
}

/// Il titolo della pagina `i`: il capitolo nella sua prima pagina, un
/// sottotitolo ogni quattro pagine, altrimenti «Pagina i».
function titleOf(i: number): { readonly text: string; readonly size: number } {
  const { chapter, theme } = chapterOf(i);
  if ((i - 1) % PER_CHAPTER === 0) return { text: `${chapter}. ${theme}`, size: 24 };
  if (i % 4 === 0) return { text: `${chapter}.${((i - 1) % PER_CHAPTER) + 1} Pagina ${i}`, size: 15 };
  return { text: `Pagina ${i}`, size: 11 };
}

/// Una stringa letterale del PDF: le parentesi e la barra rovescia escapate.
/// Il testo resta in Latin-1, che `/WinAnsiEncoding` legge uguale per le
/// lettere che il documento usa (à, è, é, ò, ù, ·).
function literal(text: string): string {
  return `(${text.replace(/[\\()]/g, (c) => `\\${c}`)})`;
}

/// Le righe di `text` larghe al più `width` punti a corpo `size`: la larghezza
/// di un carattere è stimata (mezzo corpo), basta a non uscire dalla pagina.
function wrap(text: string, width: number, size: number): string[] {
  const perLine = Math.max(10, Math.floor(width / (size * 0.48)));
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line !== "" && line.length + 1 + word.length > perLine) {
      lines.push(line);
      line = word;
    } else line = line === "" ? word : `${line} ${word}`;
  }
  if (line !== "") lines.push(line);
  return lines;
}

/// Il flusso dei contenuti della pagina `i`: intestazione, cifra grande,
/// titolo, le due frasi, la riga in fondo.
function pageContent(i: number): string {
  const [width, height] = longPdfPageSize(i);
  const small = width === A5[0];
  const margin = small ? 42 : width === A4_WIDE[0] ? 85 : 68;
  const text = (font: string, size: number, x: number, y: number, s: string, gray: number): string =>
    `${gray} g BT /${font} ${size} Tf ${x} ${y.toFixed(1)} Td ${literal(s)} Tj ET`;
  const { theme } = chapterOf(i);
  const out: string[] = [];
  out.push(text("F1", 8.5, margin, height - 40, `Prova lunga · ${theme}`, 0.34));
  let y = height - (small ? 110 : 140);
  out.push(text("F2", small ? 52 : 76, margin, y, String(i), 0.87));
  y -= small ? 40 : 48;
  const title = titleOf(i);
  out.push(text(title.size === 11 ? "F2" : "F3", title.size, margin, y, title.text, title.size === 11 ? 0.0 : 0.09));
  y -= title.size + 14;
  const body = small ? 10 : 11.5;
  const lead = body * 1.55;
  const paragraph = `${SENTENCES[i % SENTENCES.length]} ${SENTENCES[(i * 3 + 1) % SENTENCES.length]}`;
  for (const line of wrap(paragraph, width - 2 * margin, body)) {
    out.push(text("F3", body, margin, y, line, 0.09));
    y -= lead;
  }
  const footer = `${i} / ${LONG_PDF_PAGES}`;
  out.push(text("F1", 8.5, width / 2 - footer.length * 2.1, 32, footer, 0.34));
  return out.join("\n");
}

/// Le byte di una stringa Latin-1 (ogni carattere sotto 256).
function latin1(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let k = 0; k < text.length; k += 1) {
    const code = text.charCodeAt(k);
    if (code > 0xff) throw new Error(`carattere fuori da Latin-1 nel PDF lungo: ${text[k]}`);
    bytes[k] = code;
  }
  return bytes;
}

/// Il PDF lungo: 240 pagine A4 con le larghe e le piccole, il testo che
/// pdf.js trova, e il sommario (`/Outlines`) coi 20 capitoli.
export function longPdf(): Uint8Array {
  // Gli oggetti: 1 catalogo, 2 pagine, 3 sommario, 4–6 caratteri, poi per
  // ogni pagina la pagina e il suo flusso, poi le voci del sommario.
  const objects: string[] = [];
  const firstPage = 7;
  const pageRef = (i: number): number => firstPage + (i - 1) * 2;
  const chapters = Math.ceil(LONG_PDF_PAGES / PER_CHAPTER);
  const firstItem = firstPage + LONG_PDF_PAGES * 2;
  const kids = Array.from({ length: LONG_PDF_PAGES }, (_, k) => `${pageRef(k + 1)} 0 R`).join(" ");
  objects.push("<< /Type /Catalog /Pages 2 0 R /Outlines 3 0 R /PageMode /UseOutlines >>");
  objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${LONG_PDF_PAGES} >>`);
  objects.push(`<< /Type /Outlines /First ${firstItem} 0 R /Last ${firstItem + chapters - 1} 0 R /Count ${chapters} >>`);
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding >>");
  for (let i = 1; i <= LONG_PDF_PAGES; i += 1) {
    const [width, height] = longPdfPageSize(i);
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] ` +
        `/Resources << /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R >> >> /Contents ${pageRef(i) + 1} 0 R >>`,
    );
    const content = pageContent(i);
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  }
  for (let c = 1; c <= chapters; c += 1) {
    const page = (c - 1) * PER_CHAPTER + 1;
    const links = [
      c > 1 ? `/Prev ${firstItem + c - 2} 0 R` : "",
      c < chapters ? `/Next ${firstItem + c} 0 R` : "",
    ].filter((x) => x !== "").join(" ");
    objects.push(`<< /Title ${literal(`${c}. ${THEMES[(c - 1) % THEMES.length]}`)} /Parent 3 0 R ${links} /Dest [${pageRef(page)} 0 R /XYZ null null null] >>`);
  }
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, k) => {
    offsets.push(pdf.length);
    pdf += `${k + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return latin1(pdf);
}
