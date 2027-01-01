// Quando è successo, detto come lo direbbe una persona: «adesso», «2 min fa»,
// poi l'ora senza secondi, la data quando non è oggi e l'anno quando non è
// quello in corso (un «18 nov» di due anni fa sembrerebbe di questi giorni).
// I secondi stanno nel suggerimento (`exactTime`), per chi li cerca.
import { resolvedLanguage, t } from "../i18n/strings";

/// Sotto questa distanza è «adesso».
const NOW_MS = 45_000;
const HOUR_MS = 3_600_000;

export function relativeTime(when: number, now: number = Date.now()): string {
  const language = resolvedLanguage();
  const ago = now - when;
  if (ago < NOW_MS) return t("time.now");
  if (ago < HOUR_MS) {
    const minutes = Math.max(1, Math.round(ago / 60_000));
    return new Intl.RelativeTimeFormat(language, { style: "short" }).format(-minutes, "minute");
  }
  const at = new Date(when);
  const current = new Date(now);
  if (current.toDateString() === at.toDateString()) {
    return at.toLocaleString(language, { hour: "2-digit", minute: "2-digit" });
  }
  const otherYear = current.getFullYear() !== at.getFullYear();
  return at.toLocaleString(language, {
    day: "numeric",
    month: "short",
    ...(otherYear ? { year: "numeric" } : {}),
    hour: "2-digit",
    minute: "2-digit",
  });
}

/// Fra quanti millisecondi [`relativeTime`] di `when` dirà un'altra cosa: chi
/// resta sullo schermo si riscrive allora. `null`: fino a fine anno resta così.
export function relativeTimeLasts(when: number, now: number = Date.now()): number | null {
  const ago = now - when;
  if (ago < NOW_MS) return NOW_MS - ago;
  // I minuti si arrotondano: cambiano a metà, e all'ora intera finiscono.
  if (ago < HOUR_MS) {
    const minutes = Math.max(1, Math.round(ago / 60_000));
    return Math.min((minutes + 0.5) * 60_000, HOUR_MS) - ago;
  }
  // L'ora sola vale fino a mezzanotte, poi serve la data.
  const current = new Date(now);
  if (current.toDateString() !== new Date(when).toDateString()) return null;
  return new Date(current.getFullYear(), current.getMonth(), current.getDate() + 1).getTime() - now;
}

/// L'istante intero, secondi compresi: il suggerimento dell'ora relativa.
export function exactTime(when: number): string {
  return new Date(when).toLocaleString(resolvedLanguage());
}
