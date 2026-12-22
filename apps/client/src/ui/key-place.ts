// Il posto dei tasti: quando una scorciatoia si riconosce dal tasto fisico
// (`KeyboardEvent.code`) e non dal segno che scrive.
//
// Con Maiusc una cifra scrive un segno, e quale lo decide la tastiera: sul tasto
// 8 «*» quella americana, «(» quella italiana. Chi dichiara `Mod-Shift-8` vuole
// quel tasto, chi dichiara `Mod-/` vuole quel segno, che in italiano è Maiusc+7.
// La regola è una, per le scorciatoie dell'app (`commands.ts`) e per i tasti
// della lavagna (`editors/canvas/chrome/commands.ts`): **prima il segno, poi il
// posto**.
import type { Chord, KeyChord } from "./commands";

/// Il tasto fisico di ogni cifra della fila in alto. Il tastierino non c'è: i
/// suoi tasti scrivono sempre la cifra, o un tasto con un nome.
export const DIGIT_CODES: Readonly<Record<string, string>> =
  Object.fromEntries([..."0123456789"].map((digit) => [digit, `Digit${digit}`]));

/// Un segno: un carattere solo che non è una lettera né una cifra. Secondo la
/// tastiera si scrive con o senza Maiusc.
export function isSign(key: string): boolean {
  return /^[^\p{L}\p{N}\s]$/u.test(key);
}

/// Ciò che il tasto ha scritto, `pressed`, e poi lo stesso segno senza contare
/// Maiusc, che su quella tastiera può servire a scriverlo (Ctrl+/ italiano).
export function signReadings(pressed: Chord): Chord[] {
  return pressed.shift && isSign(pressed.key) ? [pressed, { ...pressed, shift: false }] : [pressed];
}

/// Maiusc e la cifra del tasto fisico, se al suo posto il tasto scrive altro;
/// `null` per ogni altro tasto. Dove Maiusc scrive la cifra (la tastiera
/// francese) la dice già `key`. AltGr scrive un carattere, non una scorciatoia.
export function placedDigit(e: KeyChord, pressed: Chord): Chord | null {
  if (!e.shiftKey || !isSign(e.key) || e.getModifierState?.("AltGraph")) return null;
  const digit = Object.keys(DIGIT_CODES).find((one) => DIGIT_CODES[one] === e.code);
  return digit === undefined ? null : { ...pressed, key: digit, shift: true };
}

/// Maiusc e il tasto di «=», dove scrive «+» (la tastiera americana, la
/// francese): `Mod-Shift-=`. `pressed` lì è `Mod-=`, perché quel «+» è anche lo
/// zoom (`sameKeyOnEveryLayout` in `commands.ts`). Dove «+» ha un tasto suo
/// (l'italiana) è `null`.
export function placedEqual(e: KeyChord, pressed: Chord): Chord | null {
  if (!e.shiftKey || e.key !== "+" || e.code !== "Equal" || e.getModifierState?.("AltGraph")) return null;
  return { ...pressed, key: "=", shift: true };
}

/// Gli accordi che il tasto premuto può essere, da cercare in quest'ordine.
/// `Mod-Shift-=` viene prima del «+»: con Maiusc è la scorciatoia più precisa,
/// e se nessuno la vuole resta lo zoom.
export function readings(e: KeyChord, pressed: Chord): Chord[] {
  return [placedEqual(e, pressed), ...signReadings(pressed), placedDigit(e, pressed)]
    .filter((chord): chord is Chord => chord !== null);
}

/// Che cosa scrive Maiusc sulle cifre da 0 a 9: la tastiera italiana e
/// l'americana.
const SHIFTED_DIGITS = ["=!\"£$%&/()", ")!@#$%^&*("];

/// L'accordo come si batte, com'è scritto e poi su ogni tastiera di
/// `SHIFTED_DIGITS`: un segno che lì sta sopra una cifra è Maiusc e quella
/// cifra. Due scorciatoie che in una di queste forme sono uguali si battono
/// uguali, e chi le ha scritte non sa dove le premeranno.
export function typedForms(chords: readonly Chord[]): Chord[][] {
  return [
    [...chords],
    ...SHIFTED_DIGITS.map((signs) => chords.map((chord) => {
      const digit = isSign(chord.key) ? signs.indexOf(chord.key) : -1;
      return digit < 0 ? chord : { ...chord, key: String(digit), shift: true };
    })),
  ];
}
