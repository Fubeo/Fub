/// Il TeX come entra nella nota, fra i suoi dollari. Gli spazi ai bordi se ne
/// vanno: uno prima del dollaro di chiusura farebbe del TeX testo (`$x $`). Una
/// `\` da sola in fondo pure: è un comando cominciato, o lo spazio di `\ ` ormai
/// tolto, e proteggerebbe il dollaro di chiusura (`$x\$`), così la formula si
/// prenderebbe il testo dopo.
export function writtenTex(tex: string): string {
  let text = tex.trim();
  while (/\\*$/.exec(text)![0].length % 2 === 1) text = text.slice(0, -1).trimEnd();
  return text;
}
