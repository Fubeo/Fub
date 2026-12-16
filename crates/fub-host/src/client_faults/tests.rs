use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use fub_abi::settings::SettingValue;

use super::*;

/// Un orologio che va avanti solo quando lo si sposta.
#[derive(Default)]
struct Hand(AtomicU64);

impl fub_kernel::time::Clock for Hand {
    fn now_unix_millis(&self) -> u64 {
        self.0.load(Ordering::SeqCst)
    }
}

fn host() -> (Host, Arc<Hand>) {
    let hand = Arc::new(Hand::default());
    (Host::new().with_clock(hand.clone()), hand)
}

fn fault(message: &str) -> ClientFault {
    ClientFault {
        kind: ClientFaultKind::Rejection,
        message: message.to_string(),
        source: None,
        stack: None,
    }
}

#[test]
fn a_fault_becomes_one_line_of_the_client_target() {
    let (host, _) = host();
    let (outcome, lines) = fub_kernel::log::captured_default(|| {
        host.log_client_fault(ClientFault {
            kind: ClientFaultKind::Error,
            message: "x is undefined".into(),
            source: Some("app.js:10:4".into()),
            stack: Some("at f (app.js:10:4)".into()),
        })
    });
    assert_eq!(outcome.unwrap(), ClientFaultOutcome::Written);
    assert_eq!(lines.len(), 1, "{lines:?}");
    let line = &lines[0];
    assert!(
        line.contains(" ERROR fub.client eccezione nella pagina: \"x is undefined\""),
        "{line}"
    );
    assert!(line.contains("source=\"app.js:10:4\""), "{line}");
    assert!(line.contains("stack=\"at f (app.js:10:4)\""), "{line}");
}

#[test]
fn a_newline_in_the_page_text_cannot_forge_another_log_line() {
    let (host, _) = host();
    let (_, lines) = fub_kernel::log::captured_default(|| {
        host.log_client_fault(ClientFault {
            kind: ClientFaultKind::Rejection,
            message: "uno\n2026-12-16T00:00:00.000Z INFO  fub.kernel finto".into(),
            source: None,
            stack: Some("a\r\nb\u{1b}[31m".into()),
        })
    });
    assert_eq!(lines.len(), 1);
    let line = &lines[0];
    assert!(
        !line.contains('\n') && !line.contains('\r') && !line.contains('\u{1b}'),
        "{line:?}"
    );
    assert!(line.contains("uno\\n2026"), "{line}");
}

#[test]
fn message_stack_and_source_are_capped_on_a_whole_character() {
    let (host, _) = host();
    // «è» è di due byte: il taglio a 2000 cadrebbe nel mezzo dell'ultima.
    let long = format!("a{}", "è".repeat(3_000));
    let (_, lines) = fub_kernel::log::captured_default(|| {
        host.log_client_fault(ClientFault {
            kind: ClientFaultKind::Error,
            message: long.clone(),
            source: Some("s".repeat(1_000)),
            stack: Some("p".repeat(10_000)),
        })
    });
    let line = &lines[0];
    assert!(
        line.len() < MESSAGE_MAX + STACK_MAX + SOURCE_MAX + 200,
        "{}",
        line.len()
    );
    assert!(
        line.contains(&format!("a{}…", "è".repeat((MESSAGE_MAX - 1) / 2))),
        "il messaggio si taglia sull'ultima «è» intera"
    );
    assert!(line.contains(&format!("{}…", "p".repeat(STACK_MAX))));
    assert!(line.contains(&format!("{}…", "s".repeat(SOURCE_MAX))));
    assert_eq!(capped("breve", 10), "breve");
}

#[test]
fn the_same_fault_again_is_counted_and_told_with_the_next_line() {
    let (host, _) = host();
    let (outcomes, lines) = fub_kernel::log::captured_default(|| {
        [fault("uno"), fault("uno"), fault("uno"), fault("due")]
            .into_iter()
            .map(|each| host.log_client_fault(each).unwrap())
            .collect::<Vec<_>>()
    });
    use ClientFaultOutcome::*;
    assert_eq!(outcomes, [Written, Repeated, Repeated, Written]);
    assert_eq!(lines.len(), 3, "{lines:?}");
    assert!(
        lines[1].contains("2 guasti della pagina taciuti"),
        "{}",
        lines[1]
    );
    assert!(lines[2].contains("\"due\""));
}

#[test]
fn no_more_than_the_limit_in_a_minute_and_the_count_starts_again_after() {
    let (host, hand) = host();
    let (_, lines) = fub_kernel::log::captured_default(|| {
        for n in 0..(PER_MINUTE + 5) {
            host.log_client_fault(fault(&format!("guasto {n}")))
                .unwrap();
        }
        assert_eq!(
            host.log_client_fault(fault("ancora")).unwrap(),
            ClientFaultOutcome::OverLimit
        );
        hand.0.store(MINUTE_MS, Ordering::SeqCst);
        assert_eq!(
            host.log_client_fault(fault("dopo un minuto")).unwrap(),
            ClientFaultOutcome::Written
        );
    });
    // I primi venti, poi la riga dei taciuti e quella del minuto nuovo.
    assert_eq!(lines.len(), PER_MINUTE as usize + 2, "{lines:?}");
    assert!(lines[PER_MINUTE as usize].contains("6 guasti della pagina taciuti"));
    assert!(lines.last().unwrap().contains("dopo un minuto"));
}

#[test]
fn switched_off_nothing_is_written() {
    let (host, _) = host();
    host.machine
        .set(LOG_CLIENT_ERRORS, SettingValue::Toggle(false))
        .unwrap();
    let (outcome, lines) =
        fub_kernel::log::captured_default(|| host.log_client_fault(fault("uno")));
    assert_eq!(outcome.unwrap(), ClientFaultOutcome::Off);
    assert!(lines.is_empty(), "{lines:?}");
    host.machine
        .set(LOG_CLIENT_ERRORS, SettingValue::Toggle(true))
        .unwrap();
    let (outcome, _) = fub_kernel::log::captured_default(|| host.log_client_fault(fault("uno")));
    assert_eq!(outcome.unwrap(), ClientFaultOutcome::Written);
}

#[test]
fn the_page_sends_kind_message_source_and_stack_in_snake_case() {
    let fault: ClientFault = serde_json::from_str(r#"{"kind":"rejection","message":"m"}"#).unwrap();
    assert_eq!(fault.kind, ClientFaultKind::Rejection);
    assert_eq!(fault.source, None);
    assert_eq!(fault.stack, None);
    assert!(serde_json::from_str::<ClientFault>(r#"{"kind":"altro","message":"m"}"#).is_err());
}
