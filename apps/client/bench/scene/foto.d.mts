// La forma di `foto.mjs` dal lato dei tipi: la legge `scene.test.ts`.
import type { Light, Scene } from "../scene.mjs";

export declare const LIGHTS: readonly Light[];
export declare const DUE_LUCI: ReadonlySet<string>;
export declare const STRETTE: ReadonlySet<string>;
export declare function photoLights(scene: Pick<Scene, "id" | "page">): readonly Light[];
