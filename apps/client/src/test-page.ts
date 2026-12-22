/// Svuota la pagina fra un montaggio della shell e l'altro, per le prove che la
/// rimontano a ogni caso. Si chiama a shell chiusa.
///
/// `document.body.innerHTML = ""` non basta, perché il `document` è lo stesso
/// per tutto il file e due cose gli restano addosso:
///
/// - la **selezione**: un browser la sposta quando il suo nodo se ne va,
///   happy-dom la lascia sul nodo tolto, e con lui resta viva la shell chiusa
///   (circa 50 MB, uno per volta);
/// - gli **stili di CodeMirror**: `style-mod` tiene un solo insieme per
///   `document` e vi aggiunge quelli di ogni `vi.resetModules()`. Il foglio
///   cresce di 70 KB a montaggio, e a ogni montaggio si riscrive e si rilegge
///   per intero. Nell'app i moduli si caricano una volta e non succede.
export function clearPage(): void {
  document.getSelection()?.removeAllRanges();
  document.body.innerHTML = "";
  for (const key of Object.getOwnPropertySymbols(document)) {
    if (key.description !== "styleSet") continue;
    const page = document as unknown as Record<symbol, { styleTag?: HTMLStyleElement } | undefined>;
    page[key]?.styleTag?.remove();
    delete page[key];
  }
}
