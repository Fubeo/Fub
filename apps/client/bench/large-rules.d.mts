// **La forma delle regole dei passi ripetuti, dal lato dei tipi.**
//
// Come `motion-rules.d.mts`: `large-rules.mjs` gira in Node, il suo presidio
// (`large-rules.test.ts`) è un `.ts`, e da questo lato del confine la forma va
// dichiarata.

export declare const REPEATS: number;

export declare function median(values: readonly number[]): number;

export interface Judged {
  medianMs: number;
  samplesMs: number[];
  limitsMs: number[];
  pass: boolean;
}

export declare function worst(values: readonly number[]): number;

export declare function judgeSamples(samples: readonly number[], limits: number | readonly number[]): Judged;

export declare const CONFIRM_REPEATS: number;

export declare function needsConfirm(samples: readonly number[], limit: number): boolean;

export declare function judgeConfirmed(samples: readonly number[], extra: readonly number[], limit: number): Judged;

export declare const OPEN_BASE: number;

export declare const OPEN_SCALE: ReadonlyMap<number, { ratio: number; capMs: number }>;

export interface OpenLimit {
  limitMs: number;
  scaled: boolean;
  ratio?: number;
}

export declare function openLimit(elements: number, fixedMs: number, baseMs: number | null | undefined): OpenLimit;
