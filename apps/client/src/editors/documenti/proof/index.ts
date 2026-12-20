// La parte «proof» del documento nuovo: il correttore (T31). Il controllo (`proof.ts`), i segni sulla
// carta (`marks.ts`) e le voci del menu (`menu.ts`). Le porte verso l'app le dà chi monta la superficie
// (`editors/core/documenti-parti/proof.ts`), come per le note.
import { ProofClient, type ProofPorts } from "../../core/proof";
import { openLifetime } from "../../../ui/lifetime";
import type { Disposer, DxPartContext } from "../context";
import { mountMarks } from "./marks";
import { mountProofMenu } from "./menu";
import { createDocProof, type ProofChecker } from "./proof";

export interface DocProofOptions {
  readonly ports: ProofPorts;
  /** L'avviso di un comando del correttore (la parola aggiunta, o il suo errore). */
  readonly notify?: (message: string) => void;
}

export function mount(ctx: DxPartContext, options: DocProofOptions): Disposer {
  const client = new ProofClient(options.ports);
  const stop = mountProof(ctx, client, options.notify);
  return () => {
    stop();
    client.dispose();
  };
}

/** Come `mount`, col client già fatto: le prove ne danno uno finto. */
export function mountProof(ctx: DxPartContext, client: ProofChecker, notify?: (message: string) => void): Disposer {
  const marks = mountMarks(ctx);
  const proof = createDocProof(ctx, client, marks.paint);
  const life = openLifetime();
  life.add(marks.dispose);
  life.add(proof.dispose);
  life.add(ctx.pane.subscribe(marks.relay));
  life.add(mountProofMenu(ctx, proof, marks, notify));
  return () => life.close();
}
