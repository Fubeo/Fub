// Una frase tradotta con dei nomi in grassetto, come «Apro <b>Lettera.docx</b>…».
// I nomi arrivano dal vault: si scrivono come testo, mai come HTML.

/** Scrive in `target` la frase di `template`, con ogni nome in un `<b>`. */
export function writeNamed(target: HTMLElement, template: (...markers: string[]) => string, ...names: readonly string[]): void {
  const said = template(...names.map((_, i) => `\u0000${i}\u0000`));
  target.replaceChildren(...said.split("\u0000").map((piece, i) => {
    if (i % 2 === 0) return piece;
    const bold = target.ownerDocument.createElement("b");
    bold.textContent = names[Number(piece)] ?? "";
    return bold;
  }));
}
