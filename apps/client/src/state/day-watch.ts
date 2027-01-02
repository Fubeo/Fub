// Il giorno che cambia mentre la finestra è aperta. Il kernel calcola «oggi» a
// ogni disegno e nessun evento dice che è passata mezzanotte: lo dice questo
// modulo, con `today` sul bus.

import type { Lifetime } from "../ui/lifetime";
import { vaultTimezone } from "./dates";
import { emit } from "./store";

const MINUTE_MS = 60_000;

/// Il giorno della macchina e quello del fuso scelto per il vault: le view
/// dichiarate seguono il secondo, le Basi il primo.
function days(now: Date): string {
  const own = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  const timeZone = vaultTimezone();
  if (timeZone === "") return own;
  try {
    return `${own} ${new Intl.DateTimeFormat("en-CA", { timeZone, dateStyle: "short" }).format(now)}`;
  } catch {
    // Un fuso che questo sistema non conosce: resta il giorno della macchina.
    return own;
  }
}

/// Emette `today` quando cambia il giorno, finché `lifetime` è vivo. Si guarda
/// l'orologio a ogni minuto, invece di puntare un timer solo sulla mezzanotte:
/// mentre la macchina dorme i timer si fermano e l'orologio no. Chi torna alla
/// finestra non aspetta il minuto.
export function mountDayWatch(lifetime: Lifetime): void {
  if (lifetime.closed) return;
  let seen = days(new Date());
  let timer: ReturnType<typeof setTimeout> | undefined;
  const look = (): void => {
    const now = days(new Date());
    if (now === seen) return;
    seen = now;
    emit("today");
  };
  const tick = (): void => {
    timer = setTimeout(() => {
      tick();
      look();
    }, MINUTE_MS - (Date.now() % MINUTE_MS));
  };
  tick();
  lifetime.listen(window, "focus", look);
  lifetime.listen(document, "visibilitychange", look);
  lifetime.add(() => clearTimeout(timer));
}
