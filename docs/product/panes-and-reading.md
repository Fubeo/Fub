# Riquadri e lettura

> **Per chi:** chi legge note lunghe o documenti e vuole riprendere da dove
> aveva lasciato, oppure scegliere di ripartire sempre dall'inizio.
> **Risultato:** capire come Fub ricorda il punto di lettura per ogni file del
> vault e quali preferenze governano la ripresa.
> **Fonte autorevole:** `apps/client/src/state/resume.ts`,
> `crates/fub-host/src/settings/legato_specs.rs` e
> `crates/fub-host/tests/legato_settings.rs`.

## Riprendere da dove eri

Quando chiudi o cambi una nota o un documento, Fub salva il punto di lettura
(`SurfaceScrollPoint`) nello stato di vista del vault (`resume.spots`, fino a
400 file più recenti). Alla riapertura:

- con **Riapri un file** (`files.resume`, preferenza di macchina) impostata su
  **Dove l'avevi lasciato** (`spot`, predefinita), il riquadro torna al punto
  salvato;
- con **Dall'inizio** (`top`), una superficie montata da capo parte sempre in
  cima (le schede già aperte e parcheggiate restano dove le avevi lasciate);
- un'apertura con pagina esplicita (`#page=N`) o un salto a un titolo/blocco
  (`reveal`) vince sempre sulla ripresa.

L'impostazione **Dillo quando riprende** (`files.resume-note`, predefinita
accesa) controlla il breve avviso sul fondo del foglio quando la ripresa sposta
la vista, con il comando per tornare in cima.
