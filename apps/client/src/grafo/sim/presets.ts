// Preset di fisica del grafo (portati da `PLAN-ui/graph-sim.js` righe 26–35 e 49).

export interface PhysicsConfig {
  repulsion: number;
  baseLength: number;
  spread: number;
  springStiffness: number;
  springDamping: number;
  gravity: number;
  friction: number;
  maxSpeed: number;
  degreeWeight: number;
  collisions: boolean;
  theta: number;
  jitter: number;
  cooling: number;
  bounce: number;
  temperature: number;
  swirl: number;
}

export const PRESET_IDS = ["lettura", "organico", "compatto", "densa", "arioso", "elastico"] as const;
export type PresetId = (typeof PRESET_IDS)[number];

export const organic = (): PhysicsConfig => ({
  repulsion: 3600,
  baseLength: 120,
  spread: 1,
  springStiffness: 0.12,
  springDamping: 0.18,
  gravity: 0.008,
  friction: 0.955,
  maxSpeed: 2400,
  degreeWeight: 0.8,
  collisions: true,
  theta: 0.9,
  jitter: 0.35,
  cooling: 0.985,
  bounce: 0.3,
  temperature: 0,
  swirl: 0,
});

/* i preset: le forze di ognuno (l'aspetto che porta con sé sta nella vista, in LOOKS). Vanno a posto e si fermano. */
export const PRESETS: Record<PresetId, () => PhysicsConfig> = {
  lettura: () => ({ ...organic(), spread: 1.22, springStiffness: 0.16, springDamping: 0.6, friction: 0.9, bounce: 0, jitter: 0.15 }),
  organico: organic,
  compatto: () => ({ ...organic(), spread: 0.74, gravity: 0.03, friction: 0.93, bounce: 0.2 }),
  densa: () => ({ ...organic(), spread: 0.84, gravity: 0.014, springDamping: 0.4, friction: 0.93, theta: 1.1, bounce: 0.1 }),
  arioso: () => ({ ...organic(), repulsion: 9000, springStiffness: 0.04, springDamping: 0.3, gravity: 0.004, friction: 0.96, bounce: 0.2 }),
  elastico: () => ({ ...organic(), springStiffness: 0.18, springDamping: 0.06, friction: 0.975, maxSpeed: 3000, bounce: 0.7 }),
};

/* la vita propria: con l'agitazione o il vortice i nodi non devono fermarsi, e la ricottura non vale */
export const alive = (P: PhysicsConfig): boolean => P.temperature > 0 || P.swirl !== 0;
