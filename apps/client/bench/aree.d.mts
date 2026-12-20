// La forma di `aree.mjs` dal lato dei tipi: la legge `aree.test.ts`.

export declare const AREE: readonly string[];
export declare function areeDellaScena(scene: { id: string }): string[] | null;
export declare function areeDelFile(percorso: string): "tutte" | "elenco" | string[];
export declare function areeDeiFile(percorsi: readonly string[]): string;
export declare function areeDagliArgomenti(argomenti: readonly string[]): string[] | null;
export declare function nelleAree(scene: { id: string }, chieste: readonly string[] | null): boolean;
