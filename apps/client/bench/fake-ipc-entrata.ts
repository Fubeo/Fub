// La porta del banco (`fake-ipc.ts`): i collegamenti in entrata della Struttura.

/// Chi punta a una nota, nella scenografia: le righe di «In entrata» sotto la
/// Struttura. Il provider le legge dai backlink dell'indice; il finto non li
/// tiene, e le dichiara qui per le note che le foto mostrano (per Sintassi di
/// Fub le stesse dei Collegamenti).
export const OUTLINE_INCOMING: Readonly<Record<string, readonly string[]>> = {
  "Benvenuto.md": ["Guida/Sintassi di Fub.md", "Progetti/Il banco che vede.md", "Diario/2026-08-19.md"],
  "Guida/Sintassi di Fub.md": ["Benvenuto.md", "Progetti/Il banco che vede.md"],
};
