//! Le note da un template e la nota del giorno: il contesto della data,
//! l'espansione dei segnaposto, date e ore valide.

use super::*;

pub(super) fn from_template(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let template = args
        .text(TEMPLATE)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| PluginError::BadArgs(Text::key(E_NO_TEMPLATE)))?;
    let tpl = template_document(host, template)?;
    let title = args
        .text(NAME)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| file_name(&tpl));
    if title.is_empty() {
        return Err(PluginError::BadArgs(Text::message(
            E_EMPTY_TEMPLATE,
            vec![Arg::text("doc", tpl.as_str())],
        )));
    }
    let folder = folder_arg(args.text(FOLDER))?;
    // Un `name` con slash nomina già la cartella: `folder` la prepende solo
    // quando il nome è nudo. Mai una cartella inventata in silenzio.
    let wanted = match (folder, title.contains('/')) {
        (Some(folder), false) => format!("{folder}/{title}"),
        _ => title,
    };
    let id = new_note(host, &wanted)?;
    // Il modello si legge anche per l'anteprima: un modello che manca si dice
    // lì, accanto al campo, non dopo «Applica».
    let grezzo = read_template(host, &tpl)?;
    let summary = Text::message(P_FROM, vec![Arg::text(TEMPLATE, tpl.as_str())]);
    if mode.is_dry_run() {
        return Ok(plan(summary, id));
    }
    let ctx = context(host)?;
    let body = expand_full(&grezzo, &file_name(&id), &ctx, host)?;
    host.create_document(&id, &body)?;
    let failed = strip_marks(host, &id);
    Ok(created(
        Text::message(
            D_FROM,
            vec![
                Arg::text("doc", id.as_str()),
                Arg::text(TEMPLATE, tpl.as_str()),
            ],
        ),
        Text::message(U_FROM, vec![Arg::text("doc", id.as_str())]),
        id,
    )
    .partially(unmark_partial(failed)))
}

/// L'esito di [`strip_marks`] dentro quello della creazione: la nota c'è, e se
/// un segno di modello non si è tolto lo si dice, una proprietà per volta.
pub(super) fn unmark_partial(failed: Vec<Failure>) -> Option<Partial> {
    let attempted = failed.len() + 1;
    Partial::of(attempted, 1, failed)
}

/// Una nota nuova da un tipo di nota: in testa `tipo` col link al tipo e le
/// proprietà del tipo, vuote (falso per una casella, `[]` per un elenco);
/// sotto, il testo del tipo con le variabili `{{…}}` sostituite. Nasce nella
/// cartella `folder` se chi chiede ne dà una, se no in quella del tipo, se no
/// alla radice; il nome, se manca, è «Senza titolo». Un tipo che manca, che è
/// di più o che non si legge non crea niente. `expected_revision` è la
/// revisione del file del tipo letta da chi chiede: se il tipo è cambiato, si
/// ferma. L'annulla porta la nota nel cestino, come per un template.
pub(super) fn from_type(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let raw = args.text(TYPE).unwrap_or_default();
    let found = crate::note_types::find_type(host, raw)?;
    crate::note_types::check_revision(host, &found, args.text(EXPECTED_REVISION))?;
    let title = args
        .text(NAME)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| super::names::untitled(host));
    let folder = folder_arg(args.text(FOLDER))?.or_else(|| found.folder.clone());
    // Come `note.from_template`: un nome con `/` nomina già la cartella.
    let wanted = match (folder, title.contains('/')) {
        (Some(folder), false) => format!("{folder}/{title}"),
        _ => title,
    };
    let id = new_note(host, &wanted)?;
    crate::formats::require(host, &id, syntax::FRONTMATTER)?;
    let name = found.reference.name.clone();
    let summary = Text::message(P_FROM_TYPE, vec![Arg::text(TYPE, &name)]);
    if mode.is_dry_run() {
        return Ok(plan(summary, id));
    }
    let ctx = context(host)?;
    let body = expand_full(&found.template, &file_name(&id), &ctx, host)?;
    let registry = registry(host);
    let mut head = String::from("---\n");
    head.push_str(&crate::note_types::frontmatter_line(
        crate::note_types::TYPE_KEY,
        &serde_json::Value::String(found.reference.wikilink()),
    ));
    head.push('\n');
    for property in &found.properties {
        if property.key == crate::note_types::TYPE_KEY {
            continue;
        }
        head.push_str(&crate::note_types::frontmatter_line(
            &property.key,
            &property.empty_value(&registry),
        ));
        head.push('\n');
    }
    head.push_str("---\n");
    host.create_document(&id, &format!("{head}{body}"))?;
    Ok(created(
        Text::message(
            D_FROM_TYPE,
            vec![Arg::text("doc", id.as_str()), Arg::text(TYPE, &name)],
        ),
        Text::message(
            U_FROM_TYPE,
            vec![Arg::text("doc", id.as_str()), Arg::text(TYPE, &name)],
        ),
        id,
    ))
}

/// Il registro dei tipi di proprietà del vault, per scegliere con che valore
/// nasce una proprietà. Illeggibile o assente vale vuoto: decide il tipo.
fn registry(host: &dyn ReadApi) -> fub_abi::model::PropertyTypes {
    match host.setting(PROPERTY_TYPES_KEY) {
        Ok(fub_abi::settings::SettingValue::Text(raw)) => {
            serde_json::from_str(&raw).unwrap_or_default()
        }
        _ => fub_abi::model::PropertyTypes::default(),
    }
}

pub(super) fn daily(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let date = match args.text(DATE).map(str::trim).filter(|s| !s.is_empty()) {
        Some(raw) => valid_date(raw)?,
        None => today(host)?,
    };
    let folder = args
        .text(FOLDER)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(valid_folder)
        .transpose()?
        .unwrap_or_else(|| daily_folder(host));
    let template = args
        .text(TEMPLATE)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .map(|asked| (asked, true))
        .unwrap_or_else(|| daily_template(host));
    let (template, chosen) = template;
    let extension = crate::formats::new_note_extension(host)?;
    let fmt = daily_format(host);
    let lang = host.user_locale().language_base().to_string();
    let name = daily_name(&fmt, &date, &lang);
    let path = daily_path(&folder, &fmt, &date, &lang, &extension);
    if check_name(&path, Naming::New).is_err() {
        return Err(PluginError::BadArgs(Text::message(
            E_BAD_DAILY_FORMAT,
            vec![Arg::text(A_VALUE, &name)],
        )));
    }
    // Una nota nuova nasce col nome normalizzato, come la scrive il kernel; una
    // che c'è già si apre col nome che ha.
    //
    // «C'è già» lo dice l'elenco oppure il disco: subito dopo l'apertura del
    // vault l'elenco si sta ancora riempiendo, e una nota del giorno che non
    // vi compare si creerebbe sopra quella che c'è.
    let there = |host: &dyn HostApi, id: &DocId| -> Result<bool, PluginError> {
        if host.list_documents(None)?.items.iter().any(|d| d == id) {
            return Ok(true);
        }
        match host.document_revision(id) {
            Ok(_) => Ok(true),
            Err(PluginError::NotFound(_)) => Ok(false),
            Err(error) => Err(error),
        }
    };
    let mut id = DocId::new(normalized(&path));
    if id.as_str() != path {
        let asked = DocId::new(path);
        if there(host, &asked)? {
            id = asked;
        }
    }
    let title = name.rsplit('/').next().unwrap_or(&name).to_string();
    let summary = Text::message(P_DAILY, vec![Arg::text(DATE, &date)]);
    if mode.is_dry_run() {
        return Ok(plan(summary, id));
    }
    if there(host, &id)? {
        return Ok(CommandOutcome::notify(Text::message(
            D_DAILY_OPEN,
            vec![Arg::text(DATE, &date)],
        ))
        .with_effect(CommandEffect::Navigate { doc: id }));
    }
    let ctx = context_of(host, &date)?;
    let template = DocId::new(with_extension(host, &template)?);
    let (body, missing) = match read_template(host, &template) {
        Ok(grezzo) => (expand_full(&grezzo, &title, &ctx, host)?, None),
        Err(and @ PluginError::NotFound(_)) => (String::new(), Some(and)),
        Err(and) => return Err(and),
    };
    host.create_document(&id, &body)?;
    // Un modello scelto che non c'è più non ferma la nota del giorno, ma si
    // dice: nata vuota in silenzio, sembrerebbe un modello vuoto. Quello di
    // serie può mancare, e non è un guasto.
    let mut notify = Text::message(D_DAILY, vec![Arg::text(DATE, &date)]);
    let failed = match missing {
        None => strip_marks(host, &id),
        Some(and) if chosen => {
            notify = Text::message(
                D_DAILY_NO_TPL,
                vec![
                    Arg::text(DATE, &date),
                    Arg::text(TEMPLATE, template.as_str()),
                ],
            );
            vec![Failure::of(template, and)]
        }
        Some(_) => Vec::new(),
    };
    link_daily_property(host, &id, &date);
    Ok(created(
        notify,
        Text::message(U_DAILY, vec![Arg::text(DATE, &date)]),
        id,
    )
    .partially(unmark_partial(failed)))
}

/// Collega la proprietà `date` alla nota giornaliera corrispondente (P05.1):
/// se la nota ha già una proprietà `date` col valore di oggi, resta; se non
/// ce l'ha, la si scrive via comando — mai YAML diretto, PropertiesOwner resta
/// proprietario. Best-effort: un vault senza quella chiave o un comando che
/// rifiuta non fa fallire la creazione della nota.
///
/// Soltanto per `note.daily`: una nota da template generico non ha un giorno
/// a cui legarsi, e ricevere una proprietà che il template non ha ne
/// cambierebbe i metadati (difetto I22).
fn link_daily_property(host: &mut dyn HostApi, id: &DocId, date: &str) {
    let model = match host.read_model(id) {
        Ok(model) => model,
        Err(_) => return,
    };
    if model.frontmatter.get(DATE).is_some() {
        return;
    }
    let _ = host.run_command(
        PROP_SET,
        serde_json::json!({ DOC: id.as_str(), "key": DATE, "value": date }),
    );
}

pub(super) fn created(notify: Text, undo: Text, id: DocId) -> CommandOutcome {
    CommandOutcome::notify(notify)
        .undoable(Undo::by_command(
            undo,
            TRASH,
            serde_json::json!({ "doc": id.as_str() }),
        ))
        .with_effect(CommandEffect::Navigate { doc: id })
}

pub(super) fn plan(summary: Text, id: DocId) -> CommandOutcome {
    CommandOutcome::done().with_effect(CommandEffect::Plan(
        CommandPlan::of_edits(summary, Vec::new()).with_doc(id),
    ))
}

/// La nota nuova di nome `wanted`, libera e nominabile. Si dice qui, quindi
/// anche nell'anteprima, il nome che la creazione rifiuterebbe.
pub(super) fn new_note(host: &dyn HostApi, wanted: &str) -> Result<DocId, PluginError> {
    let path = with_extension(host, wanted)?;
    if check_name(&path, Naming::New).is_err() {
        return Err(PluginError::BadArgs(Text::message(
            E_BAD_NAME,
            vec![Arg::text(A_VALUE, wanted)],
        )));
    }
    Ok(host.free_name(&DocId::new(normalized(&path))))
}

/// Il contesto di espansione: data e ora **civili** dell'utente, dal suo fuso.
pub(super) struct Ctx {
    pub(super) date: String,
    pub(super) time: String,
    pub(super) datetime: String,
    pub(super) year: String,
    pub(super) month: String,
    pub(super) day: String,
    pub(super) hour: String,
    pub(super) minute: String,
}

/// Contesto di adesso, dall'orologio e dal fuso dell'host (deterministico nei
/// test via `MemoryHost`, mai `SystemTime` diretto).
pub(super) fn context(host: &dyn ReadApi) -> Result<Ctx, PluginError> {
    let locale = host.user_locale();
    context_at(host.now_unix_millis(), &locale)
}

/// Contesto per una data `YYYY-MM-DD` con l'ora di adesso: è ciò che una
fn context_of(host: &dyn ReadApi, date: &str) -> Result<Ctx, PluginError> {
    let locale = host.user_locale();
    let (_, _, _, hh, mm) = civil_parts(host.now_unix_millis(), &locale)?;
    let time = format_time(hh, mm, locale.hour_cycle);
    Ok(Ctx {
        date: date.to_string(),
        time: time.clone(),
        datetime: format!("{date} {time}"),
        year: date.get(..4).unwrap_or("").to_string(),
        month: date.get(5..7).unwrap_or("").to_string(),
        day: date.get(8..10).unwrap_or("").to_string(),
        hour: format!("{hh:02}"),
        minute: format!("{mm:02}"),
    })
}

/// La data civile di quell'istante, `YYYY-MM-DD`: quella che `note.daily` usa
/// quando non gliene si dà una. Chi risolve la giornaliera prima di scriverla la
/// passa a tutte e due le chiamate, così la mezzanotte non le separa.
pub fn civil_date(now_ms: u64, locale: &fub_abi::locale::Locale) -> Result<String, PluginError> {
    Ok(context_at(now_ms, locale)?.date)
}

pub(super) fn context_at(
    now_ms: u64,
    locale: &fub_abi::locale::Locale,
) -> Result<Ctx, PluginError> {
    let (y, m, d, hh, mm) = civil_parts(now_ms, locale)?;
    let date = format!("{y:04}-{m:02}-{d:02}");
    let time = format_time(hh, mm, locale.hour_cycle);
    Ok(Ctx {
        date: date.clone(),
        time: time.clone(),
        datetime: format!("{date} {time}"),
        year: format!("{y:04}"),
        month: format!("{m:02}"),
        day: format!("{d:02}"),
        hour: format!("{hh:02}"),
        minute: format!("{mm:02}"),
    })
}

/// An explicitly named zone owns its historical/DST offset; the host's
/// snapshot offset is used only when it supplied no named zone.
pub(super) fn civil_parts(
    now_ms: u64,
    locale: &fub_abi::locale::Locale,
) -> Result<(i64, u64, u64, u64, u64), PluginError> {
    let name = locale.timezone.trim();
    if !name.is_empty() {
        let zone = jiff::tz::TimeZone::get(name).map_err(|_| {
            PluginError::BadArgs(Text::message(E_BAD_ZONE, vec![Arg::text("zone", name)]))
        })?;
        let instant = i64::try_from(now_ms)
            .ok()
            .and_then(|ms| jiff::Timestamp::from_millisecond(ms).ok())
            .ok_or_else(|| PluginError::BadArgs(Text::key(E_BAD_INSTANT)))?;
        let civil = instant.to_zoned(zone);
        return Ok((
            civil.year() as i64,
            civil.month() as u64,
            civil.day() as u64,
            civil.hour() as u64,
            civil.minute() as u64,
        ));
    }
    let civil = locale.to_civil_millis(now_ms);
    let days = civil.div_euclid(86_400_000);
    let in_day = civil.rem_euclid(86_400_000) as u64;
    let (y, m, d) = civil_from_days(days);
    Ok((y, m, d, in_day / 3_600_000, (in_day % 3_600_000) / 60_000))
}

pub(super) fn format_time(hh: u64, mm: u64, cycle: HourCycle) -> String {
    match cycle {
        HourCycle::H23 => format!("{hh:02}:{mm:02}"),
        HourCycle::H12 => {
            let suffix = if hh < 12 { "AM" } else { "PM" };
            let h12 = match hh % 12 {
                0 => 12,
                h => h,
            };
            format!("{h12}:{mm:02} {suffix}")
        }
    }
}

/// Vocabolario **chiuso** delle variabili (P05.2): titolo, date/ore civili,
/// nome file e numero casuale per i nomi. Nessun callback, nessuno scripting:
/// ciò che non sta nel vocabolario resta testo identico, mai errore e mai
/// stringa vuota.
pub(super) fn expand_full(
    src: &str,
    title: &str,
    ctx: &Ctx,
    host: &dyn HostApi,
) -> Result<String, PluginError> {
    const KNOWN: &[&str] = &[
        "{{title}}",
        "{{name}}",
        "{{date}}",
        "{{time}}",
        "{{datetime}}",
        "{{year}}",
        "{{month}}",
        "{{day}}",
        "{{hour}}",
        "{{minute}}",
        "{{filename}}",
        "{{random}}",
    ];
    // A title can itself contain a placeholder expanded by the later pass.
    if !KNOWN.iter().any(|k| src.contains(*k)) {
        return Ok(src.to_string());
    }
    let random = if src.contains("{{random}}")
        || (title.contains("{{random}}")
            && (src.contains("{{title}}")
                || src.contains("{{name}}")
                || src.contains("{{filename}}")))
    {
        Some(random_suffix(host)?)
    } else {
        None
    };
    // Le `replace` a cascata restano per il caso pieno — una sostituzione può
    // contenere un segnaposto successivo, e una passata sola non lo
    // riprodurrebbe. Una variabile ignota resta testo: non si tocca.
    Ok(src
        .replace("{{title}}", title)
        .replace("{{name}}", title)
        .replace("{{filename}}", title)
        .replace("{{datetime}}", &ctx.datetime)
        .replace("{{date}}", &ctx.date)
        .replace("{{time}}", &ctx.time)
        .replace("{{year}}", &ctx.year)
        .replace("{{month}}", &ctx.month)
        .replace("{{day}}", &ctx.day)
        .replace("{{hour}}", &ctx.hour)
        .replace("{{minute}}", &ctx.minute)
        .replace("{{random}}", random.as_deref().unwrap_or("{{random}}")))
}

/// Four readable hexadecimal digits from the host entropy capability. A
/// missing capability is an error, never a silently repeated identifier.
fn random_suffix(host: &dyn HostApi) -> Result<String, PluginError> {
    let bytes = host.random_bytes(2)?;
    Ok(format!("{:02X}{:02X}", bytes[0], bytes[1]))
}

pub(super) fn today(host: &dyn ReadApi) -> Result<String, PluginError> {
    Ok(context(host)?.date)
}

/// Il titolo di una nota: il nome del file senza l'estensione, qualunque sia.
pub(super) fn file_name(id: &DocId) -> String {
    id.page_name().to_string()
}

/// Il testo di un modello. Uno che il vault non ha è un `NotFound` che dice
/// **quale modello** manca, col nome relativo al vault (UX-6204): l'errore
/// nudo del documento è il solo percorso, e sotto il campo «Modello» si
/// leggeva come una riga senza spiegazione. Gli altri errori passano com'erano.
pub(super) fn read_template(
    host: &(impl fub_abi::traits::VaultRead + ?Sized),
    tpl: &DocId,
) -> Result<String, PluginError> {
    host.read_document(tpl).map_err(|error| match error {
        PluginError::NotFound(_) => PluginError::NotFound(Text::message(
            E_MISSING_TEMPLATE,
            vec![Arg::text(TEMPLATE, tpl.as_str())],
        )),
        other => other,
    })
}

/// Il documento che `note.from_template` legge per il template chiamato `name`.
/// Chi deve giudicarlo prima di chiedere la nota (una cattura limitata a una
/// cartella) giudica questo, non il nome com'è scritto.
pub fn template_document(
    host: &(impl fub_abi::traits::VaultRead + fub_abi::traits::SettingsRead + ?Sized),
    name: &str,
) -> Result<DocId, PluginError> {
    Ok(DocId::new(with_extension(host, name)?))
}

/// Un nome che non porta già un formato del vault riceve l'estensione delle
/// note nuove ([`crate::formats::with_extension`]).
pub(super) fn with_extension(
    host: &(impl fub_abi::traits::VaultRead + fub_abi::traits::SettingsRead + ?Sized),
    name: &str,
) -> Result<String, PluginError> {
    Ok(crate::formats::with_extension(
        host,
        name,
        &crate::formats::new_note_extension(host)?,
    ))
}

/// Una data `YYYY-MM-DD`, o il perché no. Il formato è stretto di proposito:
/// la giornaliera è un path, e un path tollerante (`5/7/2026`) è traversal o
/// ambiguità fra fusi — la lettura tollerante resta alle proprietà.
pub(super) fn valid_date(raw: &str) -> Result<String, PluginError> {
    let shaped = raw.len() == 10
        && raw.as_bytes()[4] == b'-'
        && raw.as_bytes()[7] == b'-'
        && raw[..4].chars().all(|c| c.is_ascii_digit())
        && raw[5..7].chars().all(|c| c.is_ascii_digit())
        && raw[8..].chars().all(|c| c.is_ascii_digit());
    let ok = shaped
        && valid_civil_date(
            raw[..4].parse::<i32>().unwrap_or_default(),
            raw[5..7].parse::<u8>().unwrap_or_default(),
            raw[8..].parse::<u8>().unwrap_or_default(),
        );
    if ok {
        Ok(raw.to_string())
    } else {
        Err(PluginError::BadArgs(Text::message(
            E_BAD_DATE,
            vec![Arg::text(A_VALUE, raw)],
        )))
    }
}

/// Un orario `HH:MM` 24h, o il perché no. Stretto come la data: un inserimento
/// tollerante scriverebbe nel testo ciò che nessuno ha chiesto.
pub(super) fn valid_time(raw: &str) -> Result<(u64, u64), PluginError> {
    let parts: Vec<&str> = raw.split(':').collect();
    let ok = parts.len() == 2
        && parts[0].len() == 2
        && parts[1].len() == 2
        && parts[0].chars().all(|c| c.is_ascii_digit())
        && parts[1].chars().all(|c| c.is_ascii_digit());
    let (h, m) = (
        parts
            .first()
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(99),
        parts
            .get(1)
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(99),
    );
    if ok && h < 24 && m < 60 {
        Ok((h, m))
    } else {
        Err(PluginError::BadArgs(Text::message(
            E_BAD_TIME,
            vec![Arg::text(A_VALUE, raw)],
        )))
    }
}
