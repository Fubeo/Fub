// I documenti del banco dell'editor dei documenti (piano dell'editor Word,
// T20): i file che `crates/fub-format-rich/tests/corpus_banco.rs` scrive in
// `tests/corpus/banco/`, serviti come li serve l'host. Una scena chiede il suo
// con `?documento=<nome>`; il vault del banco lo mostra in `Documenti/` e le
// letture e le scritture del pacchetto passano da qui.
//
// Le regole (la revisione, il conflitto, la sola lettura, i tetti) sono quelle
// del finto di `host/fake-document-package.ts`, che qui si riusa: questo file
// dice soltanto quali byte e quali metadati ha ogni documento. I byte si
// caricano alla prima lettura, con un `fetch` dell'indirizzo che Vite dà al
// file; i metadati sono quelli che l'host scriverebbe (`meta.json`, scritto
// dallo stesso test con le funzioni dell'host).

import {
  createFakeDocumentPackageState,
  fakeDocumentPackageApi,
  type FakeDocumentPackageState,
} from "../src/host/fake-document-package";
import type {
  DocumentPackagePort,
  DocumentWriteHeader,
  PackageFormat,
  ReadOnlyReason,
  ReadPackage,
} from "../src/host/contract-documents";
import META from "../../../crates/fub-format-rich/tests/corpus/banco/meta.json";

export type BancoDocumentName =
  | "lettera"
  | "verbale"
  | "vecchio"
  | "rotto"
  | "commenti"
  | "revisioni"
  | "info"
  | "inchiostro"
  | "lunga";

export interface BancoDocument {
  readonly name: BancoDocumentName;
  /// L'id nel vault del banco: il nome del simulatore, dove c'è.
  readonly doc: string;
  /// Il file del corpus.
  readonly file: string;
  readonly format: PackageFormat;
  /// Il file del corpus i cui byte sono il pacchetto: il file stesso per un
  /// `.docx`, la conversione dell'importatore per `.odt` e `.rtf`. Il file
  /// rotto non ne ha: non si apre, come sull'host.
  readonly package: string | null;
}

const docx = (name: BancoDocumentName, doc: string): BancoDocument => ({
  name,
  doc: `Documenti/${doc}.docx`,
  file: `${name}.docx`,
  format: "docx",
  package: `${name}.docx`,
});

export const BANCO_DOCUMENTS: readonly BancoDocument[] = [
  docx("lettera", "Lettera di prestito"),
  {
    name: "verbale",
    doc: "Documenti/Verbale di consegna.odt",
    file: "verbale.odt",
    format: "odt",
    package: "convertiti/verbale.docx",
  },
  {
    name: "vecchio",
    doc: "Documenti/Elenco delle opere 2019.rtf",
    file: "vecchio.rtf",
    format: "rtf",
    package: "convertiti/vecchio.docx",
  },
  { ...docx("rotto", "Preventivo allestimento"), package: null },
  docx("commenti", "Programma della mostra"),
  docx("revisioni", "Comunicato stampa"),
  docx("info", "Scheda Le barche"),
  docx("inchiostro", "Sopralluogo"),
  docx("lunga", "Il fondo antico"),
];

/// Il documento di `?documento=<nome>`, se il nome è uno del banco.
export function bancoDocument(name: string | null): BancoDocument | null {
  return BANCO_DOCUMENTS.find((document) => document.name === name) ?? null;
}

/// Ciò che l'host dice del pacchetto di un file.
interface HostMeta {
  readonly readonly: ReadOnlyReason | null;
  readonly missing: readonly string[];
  readonly lang: string | null;
  readonly body_only: boolean;
}

const HOST_META = META as Readonly<Record<string, HostMeta>>;

const CORPUS = "../../../crates/fub-format-rich/tests/corpus/banco/";
const URLS = import.meta.glob("../../../crates/fub-format-rich/tests/corpus/banco/**/*.{docx,odt,rtf}", {
  eager: true,
  query: "?url",
  import: "default",
}) as Readonly<Record<string, string>>;

/// I file del corpus del banco che Vite vede, col percorso da `banco/`.
export const BANCO_FILES: readonly string[] = Object.keys(URLS).map((path) => path.slice(CORPUS.length));

/// Chi dà i byte di un file del corpus (`file` è il percorso da `banco/`).
export type BancoLoader = (file: string) => Promise<Uint8Array>;

/// I byte di un file del corpus, dall'indirizzo che Vite gli dà.
export const fetchBancoFile: BancoLoader = async (file) => {
  const url = URLS[`${CORPUS}${file}`];
  if (url === undefined) throw new Error(`il banco non ha ${file}`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${file}: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
};

export interface BancoDocumentStore extends DocumentPackagePort {
  /// Lo stato del finto, per i test e per chi guarda le scritture.
  readonly state: FakeDocumentPackageState;
}

/// Le porte del pacchetto per i documenti del banco: alla prima lettura o
/// scrittura di uno di loro ne carica i byte, con revisione 1; poi è il finto
/// di sempre. Un id che non è del banco, o un'altra cassaforte, va dritto al
/// finto (che non lo conosce: `unreadable_package`).
///
/// `home` è la radice del vault del banco: la sessione del documento passa il
/// vault aperto a ogni chiamata, come con l'host vero, e quel vault è il
/// banco stesso, non un'altra cassaforte.
export function createBancoDocumentStore(
  load: BancoLoader = fetchBancoFile,
  state: FakeDocumentPackageState = createFakeDocumentPackageState(),
  home: string | null = null,
): BancoDocumentStore {
  const api = fakeDocumentPackageApi(state);
  const loading = new Map<string, Promise<void>>();
  /// Il vault come lo conosce il finto: niente per quello del banco.
  const other = (vault?: string | null): string | undefined => (vault && vault !== home ? vault : undefined);

  const ensure = (id: string, vault?: string | null): Promise<void> => {
    const document = BANCO_DOCUMENTS.find((candidate) => candidate.doc === id);
    if (vault || !document || document.package === null) return Promise.resolve();
    const known = loading.get(id);
    if (known) return known;
    const meta = HOST_META[document.file];
    const pending = load(document.package).then(
      (bytes) => {
        state.files.set(id, {
          format: document.format,
          bytes,
          revision: 1,
          readonly: meta?.readonly ?? null,
          missing: [...(meta?.missing ?? [])],
          lang: meta?.lang ?? null,
          body_only: meta?.body_only ?? false,
        });
      },
      (error: unknown) => {
        // Un caricamento fallito si riprova alla lettura dopo.
        loading.delete(id);
        throw error;
      },
    );
    loading.set(id, pending);
    return pending;
  };

  return {
    state,
    async readPackage(id: string, open: string, vault?: string): Promise<ReadPackage> {
      await ensure(id, other(vault));
      return api.readPackage(id, open, other(vault));
    },
    async writePackage(header: DocumentWriteHeader, bytes: Uint8Array): Promise<{ revision: string }> {
      const { vault, ...rest } = header;
      const at = other(vault);
      await ensure(header.id, at);
      return api.writePackage(at === undefined ? rest : { ...rest, vault: at }, bytes);
    },
    saveDraft: (id, base, bytes, vault) => api.saveDraft(id, base, bytes, other(vault)),
    readDraftPackage: (id, vault) => api.readDraftPackage(id, other(vault)),
  };
}

/// Gli stati messi in scena. `conservate`: un documento che si scrive e ha
/// parti che Fub non mostra; oggi l'host dà `missing` solo coi documenti in
/// sola lettura, il contratto ammette tutti e due. `attesa`: la lettura non
/// finisce mai, per il caricamento che dura.
const STAGES = {
  conservate: async (read: Promise<ReadPackage>): Promise<ReadPackage> => {
    const file = await read;
    return { ...file, meta: { ...file.meta, missing: ["text_box:6", "outside"] } };
  },
  attesa: (_read: Promise<ReadPackage>): Promise<ReadPackage> => new Promise(() => {}),
} as const;

/// Ciò che `fake-ipc.ts` aggiunge per `?documento=<nome>`: il file nel vault
/// del banco (il testo di un documento non conta: l'editor ne legge il
/// pacchetto) e la lettura e la scrittura del pacchetto. `null` senza la
/// query o con un nome che il banco non ha. Le bozze restano quelle del finto
/// di sempre: sull'api `saveDraft` è la bozza di testo di ogni documento.
///
/// `stage` (`?pacchetto=`) mette il pacchetto in uno stato che nessun file del
/// corpus ha, per guardare la sua scena: vedi `STAGES`.
export function bancoRoute(name: string | null, home: string | null = null, stage: string | null = null, load: BancoLoader = fetchBancoFile): {
  readonly files: Readonly<Record<string, string>>;
  readonly port: Pick<DocumentPackagePort, "readPackage" | "writePackage">;
} | null {
  const document = bancoDocument(name);
  if (document === null) return null;
  const store = createBancoDocumentStore(load, createFakeDocumentPackageState(), home);
  const staged = stage !== null && Object.prototype.hasOwnProperty.call(STAGES, stage) ? STAGES[stage as keyof typeof STAGES] : null;
  return {
    files: { [document.doc]: "" },
    port: {
      readPackage: staged === null ? store.readPackage : (id, open, vault) => staged(store.readPackage(id, open, vault)),
      writePackage: store.writePackage,
    },
  };
}
