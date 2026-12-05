// Il nome giusto per una formula che mostra `#NAME?`.
//
// Il provider traduce i nomi italiani delle funzioni nella forma del file
// quando una formula entra (`fub-format-xlsx/src/nomi_italiani.rs`); un nome
// che non è né una funzione del motore né un nome italiano della tabella
// entra com'è scritto, e la cella mostra `#NAME?`. Qui si cerca quel nome nel
// testo della formula e, se ce n'è uno vicino, lo si suggerisce. I nomi
// vengono dal motore (`funzioni.generated.json`), così il suggerimento non
// propone mai una funzione che il motore non calcola.
//
// È soltanto un aiuto a leggere: non cambia la formula né il file.
import funzioni from "./funzioni.generated.json";

const DATA = funzioni as { readonly funzioni: readonly string[]; readonly italiano: Readonly<Record<string, string>> };
const CANONICAL: ReadonlySet<string> = new Set(DATA.funzioni);
const ITALIAN: ReadonlySet<string> = new Set(Object.keys(DATA.italiano));
const CANDIDATES: readonly string[] = [...DATA.funzioni, ...ITALIAN];

/// Testi fra virgolette e nomi di foglio fra apici: dentro non ci sono
/// chiamate.
const QUOTED = /"(?:[^"]|"")*"|'(?:[^']|'')*'/gu;
/// Un nome subito seguito da `(`, non attaccato a ciò che lo precede.
const CALL = /(?<![\p{L}\p{N}_.$\\])([\p{L}_\\][\p{L}\p{N}_.]*)\(/gu;
const PREFIX = /^(?:_XLFN\.|_XLWS\.)+/u;

export interface UnknownFunction {
  /// Il nome come è scritto nella formula.
  readonly name: string;
  /// Il nome vicino che il motore conosce, se ce n'è uno.
  readonly suggestion: string | null;
}

/// Se il nome `name` è una funzione del motore o un suo nome italiano.
export function isKnownFunction(name: string): boolean {
  const upper = name.toUpperCase().replace(PREFIX, "");
  return CANONICAL.has(upper) || ITALIAN.has(upper) || name.toUpperCase().startsWith("_XLUDF.");
}

/// La prima funzione che la formula `input` chiama e che il motore non
/// conosce, con il nome vicino da suggerire; `null` se non ce n'è.
export function unknownFunction(input: string): UnknownFunction | null {
  if (!input.startsWith("=")) return null;
  const body = input.slice(1).replace(QUOTED, (quoted) => " ".repeat(quoted.length));
  for (const match of body.matchAll(CALL)) {
    const name = match[1]!;
    if (isKnownFunction(name)) continue;
    return { name, suggestion: closest(name.toUpperCase()) };
  }
  return null;
}

/// Il nome più vicino a `name`: al più una lettera diversa per i nomi
/// corti, due per gli altri. A pari distanza vince il più corto, poi
/// l'ordine alfabetico.
function closest(name: string): string | null {
  const limit = name.length <= 4 ? 1 : 2;
  let best: string | null = null;
  let bestDistance = limit + 1;
  for (const candidate of CANDIDATES) {
    if (Math.abs(candidate.length - name.length) > limit) continue;
    const distance = editDistance(name, candidate, limit);
    if (
      distance < bestDistance
      || (distance === bestDistance && best !== null
        && (candidate.length < best.length || (candidate.length === best.length && candidate < best)))
    ) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return bestDistance <= limit ? best : null;
}

/// La distanza di Damerau-Levenshtein (con lo scambio di due lettere
/// vicine), fermata oltre `limit`.
function editDistance(a: string, b: string, limit: number): number {
  const left = [...a];
  const right = [...b];
  let before: number[] = [];
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i += 1) {
    const current = [i];
    let rowBest = i;
    for (let j = 1; j <= right.length; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      let value = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + cost);
      if (i > 1 && j > 1 && left[i - 1] === right[j - 2] && left[i - 2] === right[j - 1]) {
        value = Math.min(value, before[j - 2]! + 1);
      }
      current.push(value);
      rowBest = Math.min(rowBest, value);
    }
    if (rowBest > limit) return limit + 1;
    before = previous;
    previous = current;
  }
  return previous[right.length]!;
}
