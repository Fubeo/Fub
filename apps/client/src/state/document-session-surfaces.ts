// Le superfici di una sessione: chi è attaccato, chi se ne va e ha ancora
// qualcosa da scrivere, e la diffusione del testo autorevole a tutte.
import type { DetachSurface, DocumentSurface, DocumentSurfaceUpdate } from "./document-session-contract";
import { commitLeaving, HeldText } from "./document-session-held";

/// È ownership di ciclo di vita, non un registro di famiglie: chi si toglie
/// chiude, la chiusura della sessione chiude tutti.
///
/// Una superficie che si stacca con del testo che la sessione non ha (la
/// formula che l'host sta provando, una scrittura in viaggio) **resta contata**
/// finché non si è svuotata: chi salva, chiude o ricarica la aspetta come
/// quelle in vista, e il testo autorevole continua ad arrivarle, perché
/// scriverebbe altrimenti su un testo vecchio.
export class SessionSurfaces implements Iterable<DocumentSurface> {
  /// Le superfici attaccate, per identità di registrazione.
  readonly #attached = new Map<string, DocumentSurface>();
  /// Quelle staccate che non si sono ancora svuotate. La loro identità può
  /// essere già di un'altra: la superficie montata al loro posto.
  readonly #leaving = new Set<DocumentSurface>();
  /// Il testo che le superfici tengono ancora per sé.
  readonly held: HeldText;

  constructor(onHeld: () => void) {
    this.held = new HeldText(this, onHeld);
  }

  *[Symbol.iterator](): Iterator<DocumentSurface> {
    yield* this.#attached.values();
    yield* this.#leaving;
  }

  /// Attacca, o riattacca, una superficie; una con la stessa identità la
  /// rimpiazza.
  ///
  /// Chi stacca con `wait` riceve una promessa se la superficie ha ancora da
  /// scrivere, e non la smonta finché non si compie; senza promessa, subito. Chi
  /// non sa aspettare stacca senza, e la superficie non conta più da allora.
  attach(surface: DocumentSurface): DetachSurface {
    const replaced = this.#attached.get(surface.id);
    this.#leaving.delete(surface);
    this.#attached.set(surface.id, surface);
    if (replaced && replaced !== surface) this.held.unwatch(replaced);
    this.held.watch(surface);
    this.held.wake();
    return (wait) => {
      // Chi aspettava e ora la smonta comunque: non conta più.
      if (!wait && this.#leaving.delete(surface)) {
        this.held.unwatch(surface);
        return;
      }
      if (this.#attached.get(surface.id) !== surface) return;
      if (!wait) {
        this.#attached.delete(surface.id);
        this.held.unwatch(surface);
        return;
      }
      // Prima registra ciò che tiene, da attaccata: ciò che passa subito è già
      // della sessione quando si stacca.
      void commitLeaving(surface);
      if (this.#attached.get(surface.id) !== surface) return;
      this.#attached.delete(surface.id);
      return this.#leave(surface);
    };
  }

  #leave(surface: DocumentSurface): Promise<void> | undefined {
    if (!this.held.has(surface)) {
      this.held.unwatch(surface);
      return undefined;
    }
    this.#leaving.add(surface);
    return this.held.emptied(surface, () => !this.#leaving.has(surface)).then(() => {
      if (this.#leaving.delete(surface)) this.held.unwatch(surface);
    });
  }

  /// Se la superficie `id` ha ancora qualcosa da scrivere, in vista o staccata.
  awaits(id: string): boolean {
    return [...this].some((surface) => surface.id === id && this.held.awaits(surface));
  }

  /// Se la superficie `id`, attaccata o ancora a scrivere, segue il file quando
  /// cambia nome: finché non sa di quello nuovo scrive col nome di prima.
  follows(id: string): boolean {
    return [...this].some((surface) => surface.id === id && !surface.fixedName);
  }

  /// Diffonde un dato autorevole, esclusa l'eventuale sorgente. Una diffusione
  /// per dato accettato: chi riceve non ri-entra nella sessione (il motore
  /// marca il cambio come remoto).
  ///
  /// Se la sorgente divide l'identità con una superficie che se ne va non si sa
  /// quale delle due ha scritto: ricevono entrambe, e chi ha già quel testo non
  /// fa niente.
  fanOut(update: DocumentSurfaceUpdate, except?: string): void {
    const all = [...this];
    const source = all.filter((surface) => surface.id === except);
    // Ogni superficie riceve il dato anche se una prima di lei ha fallito:
    // l'errore di una è suo, e le altre non devono restare indietro.
    for (const surface of all) {
      if (source.length === 1 && surface === source[0]) continue;
      try {
        surface.sync(update);
      } catch (error) {
        console.error(error);
      }
    }
  }

  /// Il file ha un nome nuovo: lo sente chi deve ridirlo fuori da questa pagina.
  renamed(id: string): void {
    for (const surface of [...this]) {
      try {
        surface.renamed?.(id);
      } catch (error) {
        console.error(error);
      }
    }
  }

  /// La sessione finisce: nessuna superficie resta sottoscritta a chi non
  /// esiste più.
  close(): void {
    const surfaces = [...this];
    this.#attached.clear();
    this.#leaving.clear();
    this.held.clear();
    for (const surface of surfaces) this.held.unwatch(surface);
    for (const surface of surfaces) {
      try {
        surface.closed?.();
      } catch (error) {
        console.error(error);
      }
    }
  }
}
