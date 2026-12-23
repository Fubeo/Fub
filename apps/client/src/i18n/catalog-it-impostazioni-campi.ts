// Le stringhe italiane dei campi delle impostazioni (`piano/cornice-impostazioni`, T1/T7).

export const IT_IMPOSTAZIONI_CAMPI = {
  "settings.step.decrease": "Diminuisci {label}",
  "settings.step.increase": "Aumenta {label}",
  "settings.dep.requires": "Richiede «{name}»",
  // Il testo non salvato quando le impostazioni si chiudono (`settings-held.ts`).
  "settings.draft.held": "«{label}»: {reason}",
  "settings.draft.left": "«{label}»: {reason}. Avevi scritto «{text}»",
  "settings.draft.unread": "il valore scritto non si legge",
  "settings.draft.no_field": "il suo campo non c'è più",
  "settings.draft.vault_closed": "il vault si è chiuso",
} as const;
