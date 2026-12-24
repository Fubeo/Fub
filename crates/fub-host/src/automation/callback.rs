//! I segreti che un indirizzo di ritorno non deve portare.
//!
//! Si guardano i **nomi** dei parametri, mai i valori: nella query, nel
//! frammento, e nella query e nel frammento di un indirizzo dato come valore, a
//! un livello solo. Un segreto scritto nel percorso, o sotto un nome che non lo
//! dice, passa.

use super::decode_param;

/// I nomi che portano di certo un segreto, nella forma di [`plain`]. Il
/// confronto è sul nome intero: `keyword`, `author` e `session` restano nomi
/// come gli altri.
const SECRET_NAMES: &[&str] = &[
    "accesskey",
    "accesstoken",
    "apikey",
    "apisecret",
    "apitoken",
    "auth",
    "authorization",
    "authtoken",
    "bearer",
    "bearertoken",
    "clientsecret",
    "credential",
    "credentials",
    "idtoken",
    "jwt",
    "key",
    "passphrase",
    "passwd",
    "password",
    "privatekey",
    "pwd",
    "refreshtoken",
    "secret",
    "secretkey",
    "sessiontoken",
    "sig",
    "signature",
    "token",
];

/// Quante volte si toglie la codifica percentuale da un nome o da un valore.
const DECODE_ROUNDS: usize = 5;

/// L'indirizzo ha un parametro col nome di un segreto?
pub(super) fn carries_a_secret(address: &str) -> bool {
    parameters(address).any(|(name, value)| {
        is_secret(name)
            || value.is_some_and(|value| {
                // Un valore che dopo tanti giri è ancora codificato si guarda
                // com'è: qui si cercano nomi, e il nome più fuori è già a posto.
                let value = decoded(value).unwrap_or_else(|last| last);
                nested(&value) && parameters(&value).any(|(name, _)| is_secret(name))
            })
    })
}

/// I parametri della query e del frammento, che può avere una query sua
/// (`#/pagina?x=1`). Un'ancora senza `=` non è un parametro.
fn parameters(address: &str) -> impl Iterator<Item = (&str, Option<&str>)> {
    let (before, fragment) = address.split_once('#').unwrap_or((address, ""));
    let query = before.split_once('?').map_or("", |(_, query)| query);
    let split = |part: &'static [char]| move |text| str::split(text, part);
    let query = split(&['&', ';', '?'])(query).map(|p| match p.split_once('=') {
        Some((name, value)) => (name, Some(value)),
        None => (p, None),
    });
    let fragment = split(&['&', ';', '?', '#'])(fragment)
        .filter_map(|p| p.split_once('='))
        .map(|(name, value)| (name, Some(value)));
    query.chain(fragment)
}

/// Il valore è un indirizzo, intero o relativo, e non una frase con un `?`?
fn nested(value: &str) -> bool {
    value
        .split_once(['?', '#'])
        .is_some_and(|(head, _)| head.contains([':', '/']))
}

/// Il nome è di un segreto, in qualunque grafia? Contano anche le parti fra
/// quadre (`utente[password]`), e un nome ancora codificato dopo
/// [`DECODE_ROUNDS`] giri vale come un segreto: nessuno lo scrive così per caso.
fn is_secret(name: &str) -> bool {
    let Ok(name) = decoded(name) else {
        return true;
    };
    SECRET_NAMES.contains(&plain(&name).as_str())
        || name
            .split(['[', ']'])
            .any(|part| SECRET_NAMES.contains(&plain(part).as_str()))
}

/// La forma in cui un nome si confronta: senza spazi ai bordi, maiuscole,
/// trattini, `_` e quadre.
fn plain(name: &str) -> String {
    name.trim()
        .chars()
        .filter(|c| !matches!(c, '-' | '_' | '[' | ']'))
        .flat_map(char::to_lowercase)
        .collect()
}

/// `text` senza codifica percentuale, quante volte sia stata messa; `Err` con
/// l'ultima forma se dopo [`DECODE_ROUNDS`] giri cambia ancora.
fn decoded(text: &str) -> Result<String, String> {
    let mut text = decode_param(text);
    for _ in 1..DECODE_ROUNDS {
        let next = decode_param(&text);
        if next == text {
            return Ok(text);
        }
        text = next;
    }
    if decode_param(&text) == text {
        Ok(text)
    } else {
        Err(text)
    }
}
