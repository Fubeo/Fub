//! I comandi del versioning: ripristinare una versione, conservare un testo
//! con una nota e svuotare la cronologia (`VersioningCommands`).

use super::store::changed_meanwhile;
use super::*;

/// Il comando del registro che riporta una nota a una sua versione.
///
/// Era `restore_version`, un comando Tauri: la §16.6 lo aveva già classificato —
/// *fa accadere qualcosa e risponde con un messaggio*, quindi è un comando del
/// registro — e il pannello cronologia era il suo unico chiamante. Migrandolo
/// col pannello, la palette lo eredita gratis.
///
/// Tutti e tre i comandi passano dallo store vivo, cioè da
/// [`VersioningCommands::over`]. Il ripristino mette in cronologia il testo che
/// sostituisce **prima** di scrivere, anche a versioning spento, e quel testo
/// deve finire nell'esemplare che gli altri salvataggi leggono. Lo svuotamento
/// toglierebbe la storia da sotto l'esemplare in memoria, che riscriverebbe
/// l'indice vecchio. Senza store, [`VERSION_RESTORE`] resta dichiarato ma non
/// si esegue; [`VERSION_CLEAR`] e [`VERSION_KEEP`] non ci sono proprio.
#[derive(Clone, Default)]
pub struct VersioningCommands {
    store: Option<VersionStore>,
}

impl VersioningCommands {
    /// I comandi con lo store di chi monta: i soli che si eseguono.
    pub fn over(store: VersionStore) -> Self {
        VersioningCommands { store: Some(store) }
    }

    fn clear(
        &self,
        mode: InvokeMode,
        host: &mut dyn HostApi,
    ) -> Result<CommandOutcome, PluginError> {
        let Some(store) = &self.store else {
            return Err(PluginError::UnknownCommand(
                VERSION_CLEAR.to_string().into(),
            ));
        };
        let counted = |key: &str, (notes, versions): (usize, usize)| {
            Text::message(
                key,
                vec![
                    Arg::int(VERSIONS, versions as i64),
                    Arg::int(NOTES, notes as i64),
                ],
            )
        };
        if mode.is_dry_run() {
            let (notes, versions) = store.census();
            let (stray_notes, stray_versions) = store.strays(host)?;
            let all = (notes + stray_notes, versions + stray_versions);
            let plan = CommandPlan::of_edits(counted(PLAN_CLEAR, all), Vec::new());
            return Ok(CommandOutcome::done().with_effect(CommandEffect::Plan(plan)));
        }
        let cleared = store.clear(host)?;
        Ok(CommandOutcome::notify(counted(DONE_CLEAR, cleared)))
    }

    /// `version.keep`: mette in salvo un testo nella cronologia di una nota,
    /// con una nota che dice perché.
    ///
    /// Chi lo chiama di solito sta per **scartare** quel testo («Usa la
    /// versione su disco»), e scarta solo se qui risponde `Ok`: per questo il
    /// documento si nomina sempre, senza ripiegare sulla nota attiva — un
    /// testo conservato sotto la nota sbagliata è un testo perso — e ogni
    /// rifiuto è un errore tipizzato, mai un esito vuoto.
    ///
    /// Non è annullabile, e non serve: aggiunge una versione e non cambia
    /// nient'altro. Non passa dall'interruttore del versioning: con il
    /// campionatore spento la cronologia c'è ancora, e chi scarta un testo ha
    /// bisogno di metterlo lì comunque.
    fn keep(
        &self,
        args: serde_json::Value,
        mode: InvokeMode,
        host: &mut dyn HostApi,
    ) -> Result<CommandOutcome, PluginError> {
        let Some(store) = &self.store else {
            return Err(PluginError::UnknownCommand(VERSION_KEEP.to_string().into()));
        };
        let args = Args::new(&args);
        let doc = args
            .document(DOC)
            .ok_or_else(|| PluginError::BadArgs(Text::key(E_NO_KEEP_DOC)))?;
        let text = args
            .text(TEXT)
            .ok_or_else(|| PluginError::BadArgs(Text::key(E_NO_TEXT_GIVEN)))?;
        let note = args.text(NOTE).unwrap_or_default();
        let sized = |key: &str| {
            Text::message(
                key,
                vec![
                    Arg::text(DOC, doc.as_str()),
                    Arg::int("size", text.len() as i64),
                ],
            )
        };
        if mode.is_dry_run() {
            // Il piano controlla ciò che si può controllare senza scrivere:
            // una nota rifiutata qui sarebbe rifiutata anche dopo.
            checked_note(note)?;
            let plan = CommandPlan::of_edits(sized(PLAN_KEEP), Vec::new()).with_doc(doc.clone());
            return Ok(CommandOutcome::done().with_effect(CommandEffect::Plan(plan)));
        }
        store.keep(&doc, text.as_bytes(), note, host)?;
        Ok(CommandOutcome::notify(sized(DONE_KEEP)))
    }
}

impl CommandProvider for VersioningCommands {
    fn commands(&self) -> Vec<CommandSpec> {
        let mut commands = vec![CommandSpec::new(VERSION_RESTORE, Text::key(RESTORE_TITLE))
            .describing(Text::key(RESTORE_DESC))
            .with_param(
                ParamSpec::new(DOC, Text::key(RESTORE_DOC_TITLE), ParamKind::Document)
                    .describing(Text::key(RESTORE_DOC_DESC)),
            )
            .with_param(
                ParamSpec::new(TS, Text::key(RESTORE_TS_TITLE), ParamKind::Number)
                    .describing(Text::key(RESTORE_TS_DESC))
                    .required(),
            )
            // Reversibile, e non per ottimismo: il testo sostituito è una
            // versione prima che la nota cambi, e l'`Undo` qui sotto la nomina.
            .with_scope(CommandScope::writing(CommandReach::Document))];
        if self.store.is_some() {
            commands.push(
                CommandSpec::new(VERSION_CLEAR, Text::key(CLEAR_TITLE))
                    .describing(Text::key(CLEAR_DESC))
                    // Scrive lo spazio dati, non le note; ma è la storia di
                    // tutto il vault, e non si torna indietro: la conferma
                    // rafforzata è la sua.
                    .with_scope(CommandScope::writing(CommandReach::Vault).irreversible()),
            );
            commands.push(
                CommandSpec::new(VERSION_KEEP, Text::key(KEEP_TITLE))
                    .describing(Text::key(KEEP_DESC))
                    .with_param(
                        ParamSpec::new(DOC, Text::key(KEEP_DOC_TITLE), ParamKind::Document)
                            .describing(Text::key(KEEP_DOC_DESC))
                            .required(),
                    )
                    .with_param(
                        ParamSpec::new(TEXT, Text::key(KEEP_TEXT_TITLE), ParamKind::Text)
                            .describing(Text::key(KEEP_TEXT_DESC))
                            .required(),
                    )
                    .with_param(
                        ParamSpec::new(NOTE, Text::key(KEEP_NOTE_TITLE), ParamKind::Text)
                            .describing(Text::key(KEEP_NOTE_DESC))
                            .required(),
                    )
                    // Scrive lo spazio dati della cronologia di una nota, e
                    // non la nota: aggiunge, non toglie niente.
                    .with_scope(CommandScope::writing(CommandReach::Document)),
            );
        }
        commands
    }

    fn invoke(
        &self,
        command: &str,
        args: serde_json::Value,
        mode: InvokeMode,
        host: &mut dyn HostApi,
    ) -> Result<CommandOutcome, PluginError> {
        if command == VERSION_CLEAR {
            return self.clear(mode, host);
        }
        if command == VERSION_KEEP {
            return self.keep(args, mode, host);
        }
        if command != VERSION_RESTORE {
            return Err(PluginError::UnknownCommand(command.to_string().into()));
        }
        let args = Args::new(&args);
        let doc = crate::formats::any_document(&args, DOC, &*host)?
            .or_else(|| host.active_context().and_then(|c| c.doc))
            .ok_or_else(|| PluginError::BadArgs(Text::key(AND_NO_NOTES_GIVEN)))?;
        let ts = args
            .number(TS)
            // Un istante è un intero: `1.5` o `-1` non ne nominano nessuno.
            .filter(|ts| *ts >= 0.0 && ts.fract() == 0.0)
            .ok_or_else(|| PluginError::BadArgs(Text::key(E_NO_TS_GIVEN)))? as u64;

        let when_for = |key: &str, when: u64| {
            Text::message(
                key,
                vec![Arg::text(DOC, doc.as_str()), Arg::timestamp(WHEN, when)],
            )
        };

        let docs = read_index(host)?;
        let entry = docs.get(doc.as_str()).ok_or_else(|| {
            PluginError::NotFound(Text::message(
                NO_VERSIONS,
                vec![Arg::text(DOC, doc.as_str())],
            ))
        })?;
        // La base del confronto si prende prima di leggere: una modifica che
        // arriva dopo fa fallire la scrittura, e non viene sovrascritta.
        let base = host.document_revision(&doc)?;
        // Oltre il tetto non si fotografa, e il ripristino perderebbe il testo
        // di adesso. L'anagrafe risponde senza aprire il file; la misura vera,
        // se il file è cresciuto da fuori, la danno i byte letti.
        let too_large = || {
            PluginError::Unserved(Text::message(
                RESTORE_TOO_LARGE,
                vec![Arg::text(DOC, doc.as_str()), cap_in_mib()],
            ))
        };
        if over_the_cap(&doc, None, host)? {
            return Err(too_large());
        }
        let source = version_source_doc(entry, &doc, ts, host)?;
        // Il piano passa dagli stessi rifiuti che si possono dare senza scrivere.
        if mode.is_dry_run() {
            let plan =
                CommandPlan::of_edits(when_for(PLAN_RESTORE, ts), Vec::new()).with_doc(doc.clone());
            return Ok(CommandOutcome::done().with_effect(CommandEffect::Plan(plan)));
        }
        let Some(store) = &self.store else {
            return Err(PluginError::UnknownCommand(
                VERSION_RESTORE.to_string().into(),
            ));
        };
        let current = host.read_document_bytes(&doc)?;
        if current.len() as u64 > MAX_VERSION_BYTES {
            return Err(too_large());
        }
        // Cambiata tra la base e la lettura: la scrittura fallirebbe comunque,
        // e un ripristino rifiutato non lascia niente in cronologia.
        if host.document_revision(&doc)? != base {
            return Err(changed_meanwhile(&doc));
        }
        // Il testo di adesso va in cronologia **qui**, e non nel gancio: il
        // gancio tace a versioning spento, e il ripristino sovrascriverebbe
        // l'unica copia. Se non si riesce a tenerlo, non si scrive niente.
        let before = store.preserve(&doc, &current, host).map_err(|error| {
            let reason = crate::refusal::reason(&error, &catalog(), &*host);
            PluginError::Unserved(Text::message(
                RESTORE_UNSAVED,
                vec![Arg::text(DOC, doc.as_str()), Arg::text(REASON, reason)],
            ))
        })?;
        host.write_document_bytes(&doc, &source, Some(base))?;

        // La testa va subito sulla versione ripristinata. La nota è già
        // scritta: un errore qui si segnala, e non fa fallire il ripristino.
        if let Err(error) = store.move_head(&doc, ts, host) {
            host.emit(Event::Trouble {
                severity: Severity::Warning,
                subject: Some(doc.clone()),
                error,
                gate: None,
            });
        }

        Ok(CommandOutcome::notify(when_for(DONE_RESTORE, ts)).undoable(
            fub_abi::command::Undo::by_command(
                when_for(UNDO_RESTORE, before),
                VERSION_RESTORE,
                serde_json::json!({ DOC: doc.as_str(), TS: before }),
            ),
        ))
    }
}
