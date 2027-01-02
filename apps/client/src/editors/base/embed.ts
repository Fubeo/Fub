// La Base incorporata in una nota: la superficie di `surface.ts` con le porte
// di chi la ospita, e il suo file riletto quando cambia.
import { api } from "../../host/ipc";
import { errorText } from "../../host/errors";
import type { CustomRenderContext } from "../../ui/custom";
import { onEvent } from "../../state/kernel";
import { vaultArg } from "../../state/vault";
import { BASE_RENDERER_NS, parseBaseEmbed, type BaseDocumentWrites } from "./data";
import { appMapTiles } from "./map-view";
import { mountBaseSurface, vaultPropertyTypes } from "./surface";

/// Una Base incorporata in una nota: un `![[Nome.base]]` (payload con `base`)
/// ha la superficie, le porte e i gesti di un `.base` aperto e scrive nel file;
/// un blocco ```` ```base ```` resta da leggere. La monta `renderer.ts` col
/// modulo arrivato; `vault` è quello in cui la resa è partita (FUB-001). Torna
/// come smontarla, o niente se il payload non è una Base.
export function mountBaseEmbed(host: HTMLElement, payload: unknown, context: CustomRenderContext, vault: string | undefined, onOpenDocument: (doc: string) => void | Promise<void>, documentWrites?: BaseDocumentWrites): (() => void) | undefined {
  const parsed = parseBaseEmbed({ node: "custom", ns: BASE_RENDERER_NS, payload, fallback: [] });
  if (!parsed) return;
  // Una base incorporata deriva `file.*` dalla nota che la contiene, non dal
  // suo path `.base`: la nota la dice chi monta la resa.
  const embed = { ...parsed, container: context.container ?? parsed.container };
  let disposed = false;
  // La revisione del file `.base` letto: i gesti della barra la confrontano.
  let revision: string | null = null;
  const surface = mountBaseSurface("base", {
    paneId: `base:embed:${crypto.randomUUID()}`,
    documentId: embed.base ?? embed.container ?? "",
    parent: host,
  }, {
    queryIndex: (query) => api.queryIndex(query, ...vaultArg(vault)),
    invokeCommand: (command, args, mode, undoes) => api.invokeCommand(command, args, mode, vault, undoes),
    viewState: (key) => api.viewState(key, ...vaultArg(vault)),
    setViewState: (key, value) => api.setViewState(key, value, ...vaultArg(vault)),
    onOpenDocument,
    revision: () => revision,
    documentWrites,
    propertyTypes: vaultPropertyTypes,
    mapTiles: appMapTiles(),
  }, { view: embed.view, persistSelection: false, container: embed.container ?? embed.base ?? null, sourceInNote: embed.source !== undefined, figure: context.figure });
  // La scatola della Base dentro una nota sta in colonna col testo (la pelle).
  host.querySelector<HTMLElement>(":scope > .base-surface")?.setAttribute("data-embedded", "true");
  if (embed.source !== undefined) {
    surface.buffer.setDoc(embed.source);
    return () => { disposed = true; surface.destroy(); };
  }
  // Una Base da file si rilegge quando il file cambia: un gesto della sua
  // barra, un'altra finestra, il sorgente. Una lettura vecchia che arriva
  // dopo una nuova non la sovrascrive.
  let reading = 0;
  let loaded = false;
  const read = (): void => {
    const ticket = ++reading;
    api.readDocument(embed.base!, vault).then((document) => {
      if (disposed || ticket !== reading) return;
      revision = document.revision;
      if (!loaded) { loaded = true; surface.buffer.setDoc(document.text); }
      else surface.buffer.syncDoc(document.text);
    }, (error: unknown) => {
      if (disposed || ticket !== reading || loaded) return;
      disposed = true;
      stopChanges();
      surface.destroy();
      host.textContent = errorText(error);
    });
  };
  const stopChanges = onEvent("document_changed", (event) => { if (event.id === embed.base) read(); });
  read();
  return () => { disposed = true; stopChanges(); surface.destroy(); };
}
