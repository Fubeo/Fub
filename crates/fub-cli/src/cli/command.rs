//! `parse_command`: un comando e i suoi argomenti, dopo le opzioni globali.
//! È una sola `match` sul nome del comando.

use super::*;

pub(super) fn parse_command(
    head: &str,
    parser: &mut Parser,
    global: &mut GlobalArgs,
) -> Result<CliCommand, String> {
    match head {
        "repl" | "interactive" | "shell" => {
            if parser.peek().is_some() {
                return Err("repl non prende argomenti".to_string());
            }
            Ok(CliCommand::Repl)
        }
        "completion" => {
            let shell = parser
                .next()
                .ok_or_else(|| "completion vuole una shell (bash|zsh|fish)".to_string())?;
            if parser.peek().is_some() {
                return Err("completion prende una sola shell".to_string());
            }
            Ok(CliCommand::Completion {
                shell: shell.to_string(),
            })
        }
        "vault" => parse_vault(parser),
        "mcp" => {
            let mut args = McpArgs {
                read_roots: Vec::new(),
                write_roots: Vec::new(),
            };
            parser.options(vec![
                Opt::each(&["automation-read-root"], "un valore", |v| {
                    args.read_roots.push(root("--automation-read-root", v)?);
                    Ok(())
                })
                .name(),
                Opt::each(&["automation-write-root"], "un valore", |v| {
                    args.write_roots.push(root("--automation-write-root", v)?);
                    Ok(())
                })
                .name(),
            ])?;
            Ok(CliCommand::Mcp(args))
        }
        "read" => {
            let doc = parser.required("read vuole un documento")?.to_string();
            let mut args = ReadArgs {
                doc,
                revision: false,
                model: false,
            };
            parser.options(vec![
                Opt::flag(&["revision"], &mut args.revision),
                Opt::flag(&["model"], &mut args.model),
            ])?;
            Ok(CliCommand::Read(args))
        }
        "write" => {
            let doc = parser.required("write vuole un documento")?.to_string();
            let mut args = WriteArgs {
                doc,
                base: None,
                force: false,
                stdin: false,
                text: None,
                file: None,
            };
            parser.options(vec![
                Opt::value(&["base"], "un valore", &mut args.base).name(),
                Opt::flag(&["force"], &mut args.force),
                Opt::flag(&["stdin"], &mut args.stdin),
                Opt::text(&["text"], &mut args.text),
                Opt::value(&["file"], "un valore", &mut args.file).name(),
            ])?;
            Ok(CliCommand::Write(args))
        }
        "create" => {
            let mut args = CreateArgs {
                name: None,
                stdin: false,
                text: None,
                file: None,
                template: None,
                title: None,
            };
            parser.options(vec![
                Opt::argument(&mut args.name),
                Opt::flag(&["stdin"], &mut args.stdin),
                Opt::text(&["text"], &mut args.text),
                Opt::value(&["file"], "un valore", &mut args.file).name(),
                Opt::value(&["template"], "un valore", &mut args.template).name(),
                Opt::text(&["title"], &mut args.title).name(),
            ])?;
            Ok(CliCommand::Create(args))
        }
        "exec" | "edit" | "invoke" => {
            let command = parser
                .required("edit vuole un comando del registro")?
                .to_string();
            let mut args_json = None;
            parser.options(vec![Opt::value(&["args"], "un valore", &mut args_json)])?;
            let mut args_json = args_json.unwrap_or_else(|| "{}".to_string());
            if let Some(rest) = parser.peek() {
                if !rest.starts_with('-') {
                    // Argomento posizionale JSON senza flag: `exec note.create '{"name":"x"}'`.
                    args_json = parser.next().unwrap_or("{}").to_string();
                }
            }
            Ok(CliCommand::Edit(EditArgs { command, args_json }))
        }
        "files" | "ls" => {
            let mut args = FilesArgs {
                folder: None,
                kind: None,
                recursive: false,
            };
            parser.options(vec![
                Opt::argument(&mut args.folder),
                Opt::text(&["kind"], &mut args.kind).name(),
                Opt::flag(&["recursive", "r"], &mut args.recursive),
            ])?;
            Ok(CliCommand::Files(args))
        }
        "query" => {
            let mut args = QueryArgs {
                query_json: None,
                text: None,
                tag: None,
                folder: None,
                property: Vec::new(),
                backlinks: None,
                neighbors: None,
                resolve: None,
            };
            parser.options(vec![
                Opt::argument(&mut args.query_json),
                Opt::value(&["text"], "un valore", &mut args.text),
                Opt::value(&["tag"], "un valore", &mut args.tag).name(),
                Opt::value(&["folder"], "un valore", &mut args.folder).name(),
                Opt::value(&["backlinks"], "un valore", &mut args.backlinks).name(),
                Opt::value(&["neighbors"], "un valore", &mut args.neighbors).name(),
                Opt::value(&["resolve"], "un valore", &mut args.resolve).name(),
                Opt::values(&["property", "prop"], "un valore", &mut args.property),
            ])?;
            Ok(CliCommand::Query(args))
        }
        "search" => {
            let query = parser.required_query("search vuole una query")?.to_string();
            let mut args = SearchArgs {
                query,
                field: Vec::new(),
                phrase: false,
                tag: None,
                folder: None,
                select: Vec::new(),
            };
            parser.options(vec![
                Opt::texts(&["field"], &mut args.field).name(),
                Opt::flag(&["phrase"], &mut args.phrase),
                Opt::text(&["tag"], &mut args.tag).name(),
                Opt::text(&["folder"], &mut args.folder).name(),
                Opt::texts(&["select"], &mut args.select).name(),
            ])?;
            Ok(CliCommand::Search(args))
        }
        "command" | "cmd" => {
            let mut args = CommandArgs {
                list: false,
                name: None,
                args_json: None,
                show_plan: false,
            };
            parser.options(vec![
                Opt::flag(&["list"], &mut args.list),
                Opt::argument(&mut args.name),
                Opt::text(&["args"], &mut args.args_json),
                Opt::flag(&["plan"], &mut args.show_plan),
            ])?;
            Ok(CliCommand::Command(args))
        }
        "properties" | "prop" => {
            let mut args = PropertiesArgs {
                doc: None,
                list: false,
                set: Vec::new(),
                remove: Vec::new(),
                key: None,
            };
            parser.options(vec![
                Opt::argument(&mut args.doc),
                Opt::flag(&["list"], &mut args.list),
                Opt::values(&["set"], "chiave=valore", &mut args.set),
                Opt::values(&["remove"], "un valore", &mut args.remove).name(),
                Opt::text(&["key"], &mut args.key).name(),
            ])?;
            Ok(CliCommand::Properties(args))
        }
        "tasks" | "task" => {
            let doc = parser.required("tasks vuole un documento")?.to_string();
            let mut args = TasksArgs {
                doc,
                list: false,
                toggle_at: Vec::new(),
            };
            parser.options(vec![
                Opt::flag(&["list"], &mut args.list),
                Opt::number(&["toggle", "at"], |raw| {
                    let raw = raw.unwrap_or("");
                    if raw.is_empty() {
                        return Err("--toggle vuole offset".to_string());
                    }
                    for part in raw.split(',') {
                        args.toggle_at.push(
                            part.trim()
                                .parse()
                                .map_err(|_| "--toggle vuole interi".to_string())?,
                        );
                    }
                    Ok(())
                }),
            ])?;
            Ok(CliCommand::Tasks(args))
        }
        "templates" | "template" => {
            let mut args = TemplatesArgs {
                list: false,
                from: None,
                name: None,
                daily: false,
                date: None,
            };
            parser.options(vec![
                Opt::flag(&["list"], &mut args.list),
                Opt::value(&["from"], "un valore", &mut args.from).name(),
                Opt::text(&["name"], &mut args.name).name(),
                Opt::flag(&["daily"], &mut args.daily),
                Opt::text(&["date"], &mut args.date).name(),
            ])?;
            Ok(CliCommand::Templates(args))
        }
        "daily" => {
            let mut date = None;
            let (mut path, mut read) = (0, 0);
            let (mut append, mut prepend) = (Vec::new(), Vec::new());
            parser.options(vec![
                Opt::count(&["path"], &mut path),
                Opt::count(&["read"], &mut read),
                Opt::each(&["append"], "un testo", |v| {
                    append.push(DailyAction::Append(line("--append", v)?));
                    Ok(())
                }),
                Opt::each(&["prepend"], "un testo", |v| {
                    prepend.push(DailyAction::Prepend(line("--prepend", v)?));
                    Ok(())
                }),
                Opt::value(&["date"], "AAAA-MM-GG", &mut date).name(),
            ])?;
            if path + read + append.len() + prepend.len() > 1 {
                return Err(
                    "daily: un'azione sola fra --path, --read, --append e --prepend".to_string(),
                );
            }
            let written = append.pop().or_else(|| prepend.pop());
            let action = match written {
                Some(action) => action,
                None if read > 0 => DailyAction::Read,
                None => DailyAction::Path,
            };
            Ok(CliCommand::Daily(DailyArgs { date, action }))
        }
        "outline" | "wordcount" => {
            let doc = parser
                .required(&format!("{head} vuole un documento"))?
                .to_string();
            let args = DocArgs { doc };
            Ok(if head == "outline" {
                CliCommand::Outline(args)
            } else {
                CliCommand::Wordcount(args)
            })
        }
        "random" => {
            if parser.peek().is_some_and(|arg| split_flag(arg).is_none()) {
                return Err("random non prende argomenti".to_string());
            }
            Ok(CliCommand::Random)
        }
        "bookmarks" => {
            if parser.peek().is_some_and(|arg| split_flag(arg).is_none()) {
                return Err("bookmarks non prende argomenti".to_string());
            }
            Ok(CliCommand::Bookmarks)
        }
        "views" | "view" => {
            let mut args = ViewsArgs {
                list: false,
                render: None,
                instance: None,
                params_json: None,
                action: None,
                payload_json: None,
            };
            parser.options(vec![
                Opt::argument(&mut args.render),
                Opt::flag(&["list"], &mut args.list),
                Opt::text(&["instance"], &mut args.instance).name(),
                Opt::text(&["params"], &mut args.params_json),
                Opt::value(&["action"], "un valore", &mut args.action).name(),
                Opt::text(&["payload"], &mut args.payload_json),
            ])?;
            Ok(CliCommand::Views(args))
        }
        "plugin" => {
            let mut args = PluginArgs {
                list: false,
                enable: None,
                disable: None,
            };
            parser.options(vec![
                Opt::flag(&["list"], &mut args.list),
                Opt::value(&["enable"], "un id", &mut args.enable).name(),
                Opt::value(&["disable"], "un id", &mut args.disable).name(),
            ])?;
            Ok(CliCommand::Plugin(args))
        }
        "componenti" => parse_componenti(parser, global),
        "theme" => {
            let mut args = ThemeArgs {
                list: false,
                show: None,
                light: None,
            };
            parser.options(vec![
                Opt::argument(&mut args.show),
                Opt::flag(&["list"], &mut args.list),
                Opt::text(&["light"], &mut args.light).name(),
            ])?;
            Ok(CliCommand::Theme(args))
        }
        "diagnostics" | "diag" | "doctor" => {
            let mut args = DiagnosticsArgs {
                startup: false,
                session: false,
                jobs: false,
                health: None,
                status: false,
            };
            parser.options(vec![
                Opt::flag(&["startup"], &mut args.startup),
                Opt::flag(&["session"], &mut args.session),
                Opt::flag(&["jobs"], &mut args.jobs),
                Opt::value(&["health"], "un controllo", &mut args.health).name(),
                Opt::flag(&["status"], &mut args.status),
            ])?;
            // Senza flag = tutto il locale disponibile.
            let any = args.startup || args.session || args.jobs || args.status;
            if !any && args.health.is_none() {
                args.startup = true;
                args.session = true;
                args.jobs = true;
                args.status = true;
            }
            Ok(CliCommand::Diagnostics(args))
        }
        "capture" => {
            let mut args = CaptureArgs {
                file: None,
                payload_json: None,
                title: None,
                text: None,
                text_file: None,
                source_url: None,
                folder: None,
                note: None,
                mode: None,
                vault: None,
                prop: Vec::new(),
            };
            parser.options(vec![
                Opt::value(&["file"], "un valore", &mut args.file).name(),
                Opt::value(&["json", "payload"], "un valore", &mut args.payload_json),
                Opt::value(&["title"], "un valore", &mut args.title),
                Opt::text(&["text"], &mut args.text),
                Opt::value(&["text-file"], "un valore", &mut args.text_file).name(),
                Opt::value(&["source-url", "url"], "un valore", &mut args.source_url),
                Opt::value(&["folder"], "un valore", &mut args.folder).name(),
                Opt::value(&["note"], "un valore", &mut args.note).name(),
                Opt::value(&["mode"], "un valore", &mut args.mode).name(),
                Opt::value(&["vault"], "un valore", &mut args.vault).name(),
                Opt::values(&["prop", "property"], "chiave=valore", &mut args.prop),
            ])?;
            Ok(CliCommand::Capture(args))
        }
        "uri" => {
            let uri = parser.required("uri vuole un fub://…")?.to_string();
            let mut execute = false;
            parser.options(vec![Opt::flag(&["execute", "apply"], &mut execute)])?;
            Ok(CliCommand::Uri { uri, execute })
        }
        "callback" => {
            let verb = parser.next().unwrap_or("list");
            let action = match verb {
                "list" => CallbackAction::List,
                "allow" => CallbackAction::Allow(
                    parser
                        .required("callback allow vuole uno schema")?
                        .to_string(),
                ),
                "revoke" => CallbackAction::Revoke(
                    parser
                        .required("callback revoke vuole uno schema")?
                        .to_string(),
                ),
                _ => return Err("callback vuole list|allow|revoke".to_string()),
            };
            Ok(CliCommand::Callback { action })
        }
        "login" => {
            let mut args = LoginArgs {
                user: None,
                password_file: None,
                code_file: None,
                enroll: false,
            };
            parser.options(vec![
                Opt::argument(&mut args.user),
                Opt::value(&["password-file"], "un path", &mut args.password_file).name(),
                Opt::value(&["code-file"], "un path", &mut args.code_file).name(),
                Opt::flag(&["enroll"], &mut args.enroll),
            ])?;
            Ok(CliCommand::Login(args))
        }
        "config" => {
            let mut args = ConfigArgs {
                list: false,
                get: None,
                set: Vec::new(),
                reset: None,
            };
            parser.options(vec![
                Opt::flag(&["list"], &mut args.list),
                Opt::value(&["get"], "una chiave", &mut args.get).name(),
                Opt::values(&["set"], "chiave=valore", &mut args.set),
                Opt::value(&["reset"], "una chiave", &mut args.reset).name(),
            ])?;
            if !args.list && args.get.is_none() && args.set.is_empty() && args.reset.is_none() {
                args.list = true;
            }
            Ok(CliCommand::Config(args))
        }
        "sync" => {
            let verb = parser
                .next()
                .ok_or_else(|| "sync vuole status|once|watch".to_string())?;
            let action = match verb {
                "status" => SyncAction::Status,
                "once" => SyncAction::Once,
                "watch" => {
                    let mut interval: u64 = 30;
                    parser.options(vec![Opt::number(&["interval"], |raw| {
                        if raw.unwrap_or("").is_empty() {
                            return Err("--interval vuole secondi".to_string());
                        }
                        interval = seconds(raw)?;
                        Ok(())
                    })])?;
                    SyncAction::Watch {
                        interval_secs: interval,
                    }
                }
                other => return Err(format!("sync: verbo sconosciuto `{other}`")),
            };
            Ok(CliCommand::Sync(SyncArgs { action }))
        }
        "publish" => {
            let verb = parser.next().ok_or_else(|| {
                "publish vuole status|dry-run|commit|watch|unpublish|rollback".to_string()
            })?;
            let mut site: Option<String> = None;
            let mut version: Option<u64> = None;
            let mut to_version: Option<u64> = None;
            let mut interval: u64 = 30;
            let mut over_remote = false;
            let mut table = vec![
                Opt::value(&["site"], "un valore", &mut site)
                    .name()
                    .or_argument(),
                Opt::number(&["version"], |raw| {
                    version = Some(remote_version("--version", raw)?);
                    Ok(())
                }),
                Opt::number(&["to-version"], |raw| {
                    to_version = Some(remote_version("--to-version", raw)?);
                    Ok(())
                }),
            ];
            if verb == "watch" {
                table.push(Opt::number(&["interval"], |raw| {
                    interval = seconds(raw)?;
                    Ok(())
                }));
                table.push(Opt::flag(&["over-remote"], &mut over_remote));
            }
            parser.options(table)?;
            let site = site
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| "publish vuole un site (posizionale o --site)".to_string())?;
            let action = match verb {
                "status" => PublishAction::Status { site },
                "dry-run" => PublishAction::DryRun { site },
                "commit" => PublishAction::Commit { site, version },
                "watch" => PublishAction::Watch {
                    site,
                    over_remote,
                    interval_secs: interval,
                },
                "unpublish" => PublishAction::Unpublish { site },
                "rollback" => PublishAction::Rollback { site, to_version },
                other => return Err(format!("publish: verbo sconosciuto `{other}`")),
            };
            Ok(CliCommand::Publish(PublishArgs { action }))
        }
        "native-install" => {
            let mut extension_id: Option<String> = None;
            let mut browsers = Vec::new();
            let mut uninstall = false;
            parser.options(vec![
                Opt::value(&["extension-id"], "un valore", &mut extension_id).name(),
                Opt::values(&["browser"], "un valore", &mut browsers).name(),
                Opt::flag(&["uninstall"], &mut uninstall),
            ])?;
            let Some(extension_id) = extension_id else {
                return Err("native-install vuole --extension-id".to_string());
            };
            Ok(CliCommand::NativeInstall {
                extension_id,
                browsers,
                uninstall,
            })
        }
        "pair" => {
            let verb = parser
                .next()
                .ok_or_else(|| "pair vuole pair|pairs|unpair".to_string())?;
            match verb {
                "pair" => {
                    let mut extension_id: Option<String> = None;
                    let mut vault: Option<String> = None;
                    let mut folder: Option<String> = None;
                    parser.options(vec![
                        Opt::value(&["extension-id"], "un valore", &mut extension_id).name(),
                        Opt::value(&["vault"], "un valore", &mut vault).name(),
                        Opt::value(&["folder"], "un valore", &mut folder).name(),
                    ])?;
                    let Some(extension_id) = extension_id else {
                        return Err("pair vuole --extension-id".to_string());
                    };
                    Ok(CliCommand::Pair {
                        action: PairAction::Add {
                            extension_id,
                            vault,
                            folder,
                        },
                    })
                }
                "pairs" => Ok(CliCommand::Pair {
                    action: PairAction::List,
                }),
                "unpair" => {
                    let mut extension_id: Option<String> = None;
                    parser.options(vec![Opt::value(
                        &["extension-id"],
                        "un valore",
                        &mut extension_id,
                    )
                    .name()])?;
                    let Some(extension_id) = extension_id else {
                        return Err("unpair vuole --extension-id".to_string());
                    };
                    Ok(CliCommand::Pair {
                        action: PairAction::Remove { extension_id },
                    })
                }
                other => Err(format!("pair: verbo sconosciuto `{other}`")),
            }
        }
        "mfa" => {
            let mut args = MfaArgs {
                code_file: None,
                enroll: false,
            };
            parser.options(vec![
                Opt::value(&["code-file"], "un path", &mut args.code_file).name(),
                Opt::flag(&["enroll"], &mut args.enroll),
            ])?;
            Ok(CliCommand::Mfa(args))
        }
        other => Err(format!("comando sconosciuto `{other}`")),
    }
}

/// Una radice dell'automazione di `mcp`.
fn root(flag: &str, value: &str) -> Result<String, String> {
    if value.trim().is_empty() {
        return Err(format!("{flag} vuota"));
    }
    Ok(value.to_string())
}

/// La riga che `daily` scrive nella giornaliera.
fn line(flag: &str, value: &str) -> Result<String, String> {
    if value.trim().is_empty() {
        return Err(format!("{flag} vuole un testo"));
    }
    Ok(value.to_string())
}

/// I secondi di `--interval`.
fn seconds(raw: Option<&str>) -> Result<u64, String> {
    raw.and_then(|raw| raw.parse().ok())
        .filter(|seconds| *seconds > 0)
        .ok_or_else(|| "--interval vuole secondi > 0".to_string())
}

/// Una versione pubblicata, per `publish`.
fn remote_version(flag: &str, raw: Option<&str>) -> Result<u64, String> {
    raw.and_then(|raw| raw.parse().ok())
        .ok_or_else(|| format!("{flag} vuole un numero"))
}
