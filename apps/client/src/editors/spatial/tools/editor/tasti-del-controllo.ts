// I tasti che un controllo di sistema dentro l'editor tiene per sé. In un elenco a
// discesa le frecce e le lettere scelgono la voce, in un cursore a scorrimento e fra
// i bottoni di una scelta le frecce cambiano il valore: lì non spostano la selezione
// del foglio, e una lettera non sceglie uno strumento né fa partire un comando.

const CHE_MUOVONO: ReadonlySet<string> = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"]);

/// `event` è del controllo che ha il fuoco. Con Ctrl o ⌘ non lo è mai; con Alt solo la
/// freccia che apre e chiude un elenco.
export function tastoDelControllo(event: KeyboardEvent): boolean {
  if (event.ctrlKey || event.metaKey) return false;
  const { target, key } = event;
  if (target instanceof HTMLSelectElement) {
    if (event.altKey) return key === "ArrowUp" || key === "ArrowDown";
    return CHE_MUOVONO.has(key) || key === "Enter" || key.length === 1;
  }
  return target instanceof HTMLInputElement && (target.type === "range" || target.type === "radio") && !event.altKey && CHE_MUOVONO.has(key);
}
