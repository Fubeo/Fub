// I registratori aperti nei riquadri, per chi lascia il vault o chiude Fub:
// l'ultimo pezzo di una registrazione arriva soltanto dopo averla fermata, e
// va scritto finché l'host riceve ancora le scritture di quel vault.

/// Chiude un registratore; si risolve quando il suo ultimo pezzo è scritto.
type Close = () => Promise<void>;

const open = new Set<Close>();

/// Tiene il conto di un registratore appena montato. Rende chi lo toglie.
export function recorderOpened(close: Close): () => void {
  open.add(close);
  return () => void open.delete(close);
}

/// Ferma ogni registrazione in corso e aspetta l'ultimo pezzo di ognuna. Ciò
/// che si è registrato resta nel deposito, e il registratore lo offre a chi lo
/// riapre.
export async function closeRecorders(): Promise<void> {
  await Promise.allSettled([...open].map((close) => close()));
}
