// La parte «states» del documento nuovo (Piano 7 T25): l'apertura che dura, il
// file che non si apre, le fasce di sola lettura e delle parti conservate, la
// copia `.docx`; l'intestazione e il piè di pagina in modifica, i margini che
// si mostrano quando la carta cambia. Ciò che il file è lo dice `ctx.file`: qui lo si mostra.
import { errorText } from "../../../host/errors";
import { notify as showNotice, type NoticeMessage, type Tone } from "../../../ui/notify";
import type { Disposer, DxPartContext } from "../context";
import { mountBands } from "./bands";
import { mountBroken } from "./broken";
import { mountGuides } from "./guides";
import { mountHeaderFooter } from "./header-footer";
import { mountLoading } from "./loading";
import { CopyNameError, saveCopy, type CreateCopy } from "./save-copy";
import { docStateText } from "./strings";

export interface StatesOptions {
  /** Crea la copia accanto all'originale. */
  readonly createCopy: CreateCopy;
  /** Apre la copia appena salvata. */
  readonly openCopy?: (id: string) => void | Promise<void>;
  /** Le fasce chiuse: una sola raccolta per tutti i riquadri. */
  readonly dismissed?: Set<string>;
  /** Per le prove. */
  readonly notify?: (message: NoticeMessage, tone?: Tone) => unknown;
}

export function mount(ctx: DxPartContext, options: StatesOptions): Disposer {
  const notify = options.notify ?? showNotice;
  const copy = async (): Promise<void> => {
    let saved: string;
    const editable = ctx.file.meta()?.readonly === "import";
    try {
      saved = await saveCopy(ctx.file.id(), await ctx.file.bytes(), options.createCopy);
    } catch (error) {
      console.warn("documenti: la copia non si è salvata", error);
      notify(docStateText("copyFailed", { reason: error instanceof CopyNameError ? error.message : errorText(error) }), "guasto");
      return;
    }
    notify(docStateText(editable ? "copySavedEditable" : "copySaved", { name: saved.slice(saved.lastIndexOf("/") + 1) }));
    // La copia c'è: se la scheda non si apre lo dice chi la apre.
    await Promise.resolve(options.openCopy?.(saved)).catch((error: unknown) => notify(errorText(error), "guasto"));
  };
  const parts = [mountLoading(ctx), mountBroken(ctx), mountHeaderFooter(ctx), mountGuides(ctx)];
  // Nella scheda di una nota la sola lettura la dice la scheda, nella sua riga.
  if (!ctx.compact) parts.push(mountBands(ctx, { saveCopy: copy, dismissed: options.dismissed ?? new Set() }));
  return () => {
    for (const off of parts.reverse()) off();
  };
}
