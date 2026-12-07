// Le etichette di «Salta» (`piano/cornice-impostazioni`, T5):
// prima la riga di casa, poi quella sopra, poi quella sotto; nessuna etichetta
// è mai prefisso di un'altra (si batte senza aspettare).

export const JUMP_ALPHABET = "asdfghjklqwertyuiopzxcvbnm";

export function alphabetWithout(ownLetter: string | null | undefined): string {
  const own = (ownLetter ?? "").toLowerCase();
  if (!own || own.length !== 1) return JUMP_ALPHABET;
  return [...JUMP_ALPHABET].filter((c) => c !== own).join("");
}

/// Genera `count` etichette senza prefissi dall'alfabeto `abc`.
export function buildJumpLabels(count: number, abc: string = JUMP_ALPHABET): string[] {
  if (count <= 0) return [];
  const L = abc.length;
  if (L === 0) return [];
  if (count <= L) return [...abc].slice(0, count);
  let k = 1;
  while (k < L && L - k + k * L < count) k++;
  const singles = [...abc].slice(0, L - k);
  const out = [...singles];
  for (const p of [...abc].slice(L - k)) {
    for (const c of abc) {
      out.push(p + c);
      if (out.length >= count) return out;
    }
  }
  return out.slice(0, count);
}
