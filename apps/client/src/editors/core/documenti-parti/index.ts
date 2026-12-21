// Le parti dell'editor dei documenti, una per file e una per riga, nell'ordine in cui si montano: un lavoro
// nuovo aggiunge il suo file e le sue due righe. Due rami che le aggiungono insieme si uniscono da soli
// (`merge=union` in `.gitattributes`).
import { bar } from "./bar";
import { find } from "./find";
import { ink } from "./ink";
import { input } from "./input";
import { objects } from "./objects";
import { proof } from "./proof";
import { side } from "./side";
import { states } from "./states";
import type { DocumentiPart } from "./types";
import { views } from "./views";

export const PARTS: readonly DocumentiPart[] = [
  input,
  bar,
  find,
  side,
  objects,
  proof,
  views,
  ink,
  states,
];
