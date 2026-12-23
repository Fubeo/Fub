// Che cosa si perderebbe spegnendo un componente: chi lo usa per tenere del
// lavoro ancora aperto (il tracciato e il testo che il motore vettoriale non ha
// ancora chiuso) lo registra prima. Chi spegne lo chiede qui, senza conoscere
// chi è: dopo la scelta l'host ha già chiuso tutto, ed è tardi.
import { errorText } from "../host/errors";
import type { Teardown } from "../ui/lifetime";
import type { HeldRefusal } from "./document-session-held";

/// Registra ciò che resterebbe fuori; ciò che non entra torna con la ragione.
type Record = () => Promise<readonly HeldRefusal[]>;

const users = new Set<{ readonly component: string; readonly record: Record }>();

/// `record` si chiama prima di spegnere `component`, finché non si chiama il
/// disposer.
export function beforeSwitchOff(component: string, record: Record): Teardown {
  const user = { component, record };
  users.add(user);
  return () => users.delete(user);
}

/// Fa registrare chi usa i componenti `off`. Una lista non vuota: qualcosa non è
/// entrato, e non si spegne.
export async function recordBeforeSwitchOff(off: readonly string[]): Promise<HeldRefusal[]> {
  const asked = [...users].filter(({ component }) => off.includes(component));
  const refused = await Promise.all(asked.map(({ component, record }) =>
    record().catch((error: unknown) => [{ doc: component, reason: errorText(error) }])));
  // Due riquadri sullo stesso documento dicono la stessa cosa.
  return refused.flat().filter((each, i, all) => all.findIndex((other) => other.doc === each.doc && other.reason === each.reason) === i);
}
