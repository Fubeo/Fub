// I caratteri installati nel sistema, per le famiglie che un documento chiede
// e che né il documento né i gemelli metrici hanno (piano dell'editor Word,
// T19). Per ora nessuno: li darà l'host (T22), che li legge dove la finestra
// non arriva. Una famiglia può avere più file (i suoi stili).

export type SystemFonts = (family: string) => Promise<readonly Uint8Array[]>;

export const systemFonts: SystemFonts = async () => [];
