// Il correttore legato all'host vero: le porte di `fub.proof` per un vault, il
// nome di una lingua negli avvisi, e lo stato del dizionario per chi non
// scrive (la pagina «Componenti»).
//
// Il client (`./proof`) non si importa qui in cima: si carica soltanto quando
// serve, come per le superfici, e chi compone le superfici importa questo
// modulo subito.
import { api } from "../../host/ipc";
import { onLanguage, resolvedLanguage, t } from "../../i18n/strings";
import { onEvent } from "../../state/kernel";
import { openVaultRoot, vaultArg } from "../../state/store";
import { notify } from "../../ui/notify";
import { PROOF_NS, type ProofPorts } from "./proof-ports";

/// Le porte del correttore legate al vault in cui la superficie nasce: le
/// impostazioni e il dizionario personale sono di quel vault.
export function proofPorts(vault: string | null | undefined): ProofPorts {
  return {
    queryIndex: (query) => api.queryIndex(query, ...vaultArg(vault)),
    invokeCommand: (command, args) => api.invokeCommand(command, args, undefined, ...vaultArg(vault)),
    settings: async () => {
      const response = await api.queryIndex({ kind: "settings", plugin: PROOF_NS }, ...vaultArg(vault));
      return response.kind === "settings" ? response.value : [];
    },
    interfaceLanguage: resolvedLanguage,
    watch: (changed) => {
      const stops = [
        onEvent("setting_changed", ({ key }) => {
          if (key.startsWith("proof.") || key === "locale.language") changed();
        }),
        onEvent("vault_opened", changed),
        onLanguage(changed),
      ];
      return () => stops.forEach((stop) => stop());
    },
    missingDictionary: (dictionary, language) => notify(t("proof.missing_dictionary", { language: languageName(language), dictionary }), "info"),
  };
}

/// Il nome di una lingua nella lingua dell'interfaccia, come un valore che
/// comincia con la maiuscola: `it` → «Italiano».
export function languageName(code: string): string {
  let name = code;
  try {
    name = new Intl.DisplayNames([resolvedLanguage()], { type: "language" }).of(code) ?? code;
  } catch {
    // Un codice che `Intl` non conosce resta il codice.
  }
  return name.charAt(0).toLocaleUpperCase(resolvedLanguage()) + name.slice(1);
}

/// La lingua di serie del correttore senza il suo dizionario sulla macchina.
export interface ProofDictionaryGap {
  /// Il codice della lingua (`it`).
  readonly language: string;
  /// Il suo nome nella lingua dell'interfaccia («Italiano»).
  readonly name: string;
  /// Il dizionario Hunspell da installare (`it_IT`).
  readonly dictionary: string;
}

/// Se al correttore del vault aperto manca il dizionario della sua lingua di
/// serie: allora segna la grammatica ma non i refusi, e chi guarda il
/// componente deve saperlo. `null` quando il dizionario c'è, quando il
/// correttore è spento o quando la domanda non riesce: lo stato si mostra
/// solo quando è certo.
export async function proofDictionaryGap(): Promise<ProofDictionaryGap | null> {
  try {
    const { ProofClient } = await import("./proof");
    // Un client a parte, senza cache: la risposta viene dal motore adesso.
    const client = new ProofClient({ ...proofPorts(openVaultRoot()), watch: () => () => {} });
    try {
      const support = await client.languageSupport();
      if (!support?.missingDictionary) return null;
      return { language: support.code, name: languageName(support.code), dictionary: support.missingDictionary };
    } finally {
      client.dispose();
    }
  } catch {
    return null;
  }
}
