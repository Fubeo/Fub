// La porta del banco (`fake-ipc.ts`): i disegni di Excalidraw (`?excalidraw=1`).
// Due note che il simulatore apre come disegno: una per la fine del nome
// (`.excalidraw.md`) e una per l'intestazione (`excalidraw-plugin`), con lo
// stesso disegno salvato senza compressione. Solo quella scena le ha: l'albero
// e i conteggi delle altre restano quelli delle loro baseline.

import { params } from "./fake-ipc-casi";

const scene = {
  type: "excalidraw",
  version: 2,
  source: "https://github.com/zsviczian/obsidian-excalidraw-plugin",
  elements: [
    { id: "r1", type: "rectangle", x: 40, y: 40, width: 220, height: 120, strokeColor: "#1e1e1e", backgroundColor: "#a5d8ff", fillStyle: "solid", strokeWidth: 2, roughness: 1, opacity: 100, angle: 0, seed: 1 },
    { id: "e1", type: "ellipse", x: 320, y: 60, width: 160, height: 100, strokeColor: "#1e1e1e", backgroundColor: "#ffec99", fillStyle: "hachure", strokeWidth: 2, roughness: 1, opacity: 100, angle: 0, seed: 2 },
    { id: "a1", type: "arrow", x: 262, y: 100, width: 56, height: 8, points: [[0, 0], [56, 8]], strokeColor: "#1e1e1e", strokeWidth: 2, roughness: 1, opacity: 100, angle: 0, seed: 3, startArrowhead: null, endArrowhead: "arrow" },
    { id: "t0000001", type: "text", x: 80, y: 86, width: 140, height: 25, text: "Idea", fontSize: 20, fontFamily: 1, strokeColor: "#1e1e1e", opacity: 100, angle: 0, seed: 4 },
  ],
  appState: { viewBackgroundColor: "#ffffff", gridSize: null },
  files: {},
};

const body = (head: string): string =>
  `---\n\n${head}\n\n---\n==⚠  Switch to EXCALIDRAW VIEW in the MORE OPTIONS menu of this document. ⚠==\n\n# Excalidraw Data\n\n## Text Elements\nIdea ^t0000001\n\n%%\n## Drawing\n\`\`\`json\n${JSON.stringify(scene, null, "\t")}\n\`\`\`\n%%\n`;

export const EXCALIDRAW: Readonly<Record<string, string>> = params.get("excalidraw") === "1"
  ? {
      "Disegni/Mappa.excalidraw.md": body("excalidraw-plugin: parsed\ntags: [excalidraw]"),
      "Disegni/Schizzo.md": body("excalidraw-plugin: parsed"),
    }
  : {};
