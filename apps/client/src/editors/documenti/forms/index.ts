// Punto d'ingresso dei moduli stili, equazioni e interruttore del documento (`PLAN.md` T11).
export { formText } from "./strings";
export { createDocToggle, type DocToggleHandle, type DocToggleOptions } from "./toggle";
export {
  createStyleList,
  type DocStyleKind,
  type DocStyleListOptions,
  type DocStyleSummary,
} from "./style-list";
export {
  MAX_STYLE_PT,
  MIN_STYLE_PT,
  createStyleForm,
  validateStyleDraft,
  type DocStyleAlign,
  type DocStyleDraft,
  type DocStyleFormOptions,
} from "./style-form";
export {
  DX_EQ_KEYS,
  createEquationForm,
  type DocEquationFormOptions,
  type DocEquationKey,
} from "./equation-form";
