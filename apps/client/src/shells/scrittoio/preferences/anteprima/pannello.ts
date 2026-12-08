// Il pannello dell'anteprima dal vivo (`piano/cornice-impostazioni`, T9):
// mostra la scena della pagina o della voce sotto mano, si ridipinge coi valori
// della pagina (comprese le bozze) ed evidenzia `item.hl` al passaggio/fuoco.
import { t } from "../../../../i18n/strings";
import { getScene, type PreviewValues } from "./scene";
import "./scena-win";
import "../scene/index";

export interface PreviewPanelHandle {
  readonly element: HTMLElement;
  show(sceneId: string, values: PreviewValues): void;
  highlight(selector: string | null): void;
}

export function createPreviewPanel(initialScene: string, initialValues: PreviewValues): PreviewPanelHandle {
  // Un `div`: l'anteprima è un'immagine sola (`role="img"`), e un `aside`
  // non può prendere quel ruolo (axe, `aria-allowed-role`).
  const panel = document.createElement("div");
  panel.className = "pv-panel";
  panel.setAttribute("role", "img");
  panel.setAttribute("aria-label", t("settings.preview.label"));

  const stage = document.createElement("div");
  stage.className = "pv-stage";
  panel.append(stage);

  let currentId = "";
  let sceneRoot: HTMLElement | null = null;

  const show = (sceneId: string, values: PreviewValues): void => {
    const target = getScene(sceneId) ?? getScene("win");
    if (!target) return;
    if (currentId !== target.id || !sceneRoot) {
      currentId = target.id;
      sceneRoot = target.render();
      stage.replaceChildren(sceneRoot);
    }
    target.paint(sceneRoot, values);
  };

  const highlight = (selector: string | null): void => {
    for (const old of stage.querySelectorAll<HTMLElement>("[data-pv-hl]")) {
      delete old.dataset.pvHl;
    }
    if (!selector) return;
    for (const target of stage.querySelectorAll<HTMLElement>(selector)) {
      target.dataset.pvHl = "true";
    }
  };

  show(initialScene, initialValues);
  return { element: panel, show, highlight };
}
