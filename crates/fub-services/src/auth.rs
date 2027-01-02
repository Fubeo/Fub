//! # Account: registrazione, password, sessioni, dispositivi (P16.3)
//!
//! Password con PBKDF2-HMAC-SHA256 versionata ([`crypto::KdfParams`]); token di
//! sessione opachi 32 B base64url via `Authorization: Bearer` (mai in argv/log).
//! Cancellazione remota = revoca lato server; la copia locale resta (P16.3).

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use base64::engine::general_purpose::URL_SAFE_NO_PAD as B64U;
use base64::Engine;
use serde::{Deserialize, Serialize};
use subtle::ConstantTimeEq;

use crate::crypto::{derive_kek, KdfParams};
use crate::mfa::TotpState;
use crate::schema::{accounts_path, atomic_write, now_ms, read_if_present};

/// Perché un bearer non vale. Lo status HTTP si sceglie sulla variante, mai
/// sul testo del messaggio (I73): [`TokenRejection::status`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TokenRejection {
    /// Nessun token, o un header vuoto.
    Missing,
    /// Un token che non corrisponde a nessuna sessione.
    Bad,
    /// La sessione c'era, ed è scaduta.
    Expired,
    /// La sessione nomina un account che non c'è più.
    UnknownAccount,
    /// L'account è stato cancellato.
    AccountDeleted,
}

impl TokenRejection {
    /// Il codice nel corpo della risposta (`{"error": …}`).
    pub fn code(self) -> &'static str {
        match self {
            TokenRejection::Missing => "missing credentials",
            TokenRejection::Bad => "bad token",
            TokenRejection::Expired => "token expired",
            TokenRejection::UnknownAccount => "unknown account",
            TokenRejection::AccountDeleted => "account deleted",
        }
    }

    /// `401` quando basta autenticarsi di nuovo, `403` quando l'account
    /// stesso non è più servibile.
    pub fn status(self) -> u16 {
        match self {
            TokenRejection::Missing | TokenRejection::Bad | TokenRejection::Expired => 401,
            TokenRejection::UnknownAccount | TokenRejection::AccountDeleted => 403,
        }
    }
}

impl std::fmt::Display for TokenRejection {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.code())
    }
}

/// Il nome d'account più lungo, in byte dopo il `trim`. Un login con un nome
/// più lungo non nomina nessuno, e si rifiuta prima di verificarlo.
pub const MAX_ACCOUNT_NAME: usize = 128;
/// Sessioni vive per account. Ogni login ne emette una e ogni emissione
/// riscrive il registro: senza tetto, login ripetuti con credenziali giuste
/// lo gonfiavano per 30 giorni. Oltre il tetto cade la più vecchia.
pub const MAX_SESSIONS_PER_ACCOUNT: usize = 64;

/// Hash persistito della password account (mai la chiave dati).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PasswordHash {
    pub kdf: KdfParams,
    pub hash_b64: String,
}

/// Dispositivo registrato (P16.3: dispositivi multipli per account).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Device {
    pub id: String,
    pub name: String,
    pub created_ms: u64,
}

/// Account persistito.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Account {
    pub id: String,
    pub name: String,
    pub pw: PasswordHash,
    pub devices: Vec<Device>,
    pub created_ms: u64,
    /// Cancellato remoto: sessioni revocate, copie locali altrui intatte.
    pub deleted: bool,
    /// Il secondo fattore: vive qui perché sopravviva al riavvio, e con lui il
    /// contatore che impedisce di rigiocare un codice.
    #[serde(default, skip_serializing_if = "TotpState::is_empty")]
    pub totp: TotpState,
}

/// Sessione opaca (token 32 B casuali, scadenza 30 giorni).
///
/// Il registro conserva soltanto il digest SHA-256 del bearer (STR-01): chi
/// legge `accounts.json` non ottiene una sessione utilizzabile. `token_b64` è
/// il campo dei registri scritti prima, che [`AccountStore::load`] converte in
/// digest e non riscrive mai più.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct SessionToken {
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub token_b64: String,
    #[serde(default)]
    pub digest_b64: String,
    pub account_id: String,
    pub created_ms: u64,
    pub expires_ms: u64,
}

/// Registro account persistito in `<data>/accounts.json` (scrittura atomica).
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct AccountStore {
    pub accounts: BTreeMap<String, Account>,
    pub by_name: BTreeMap<String, String>,
    /// Sessioni per digest del bearer ([`token_digest`]), mai per bearer.
    pub sessions: BTreeMap<String, SessionToken>,
    #[serde(skip)]
    pub path: PathBuf,
}

/// Il digest con cui il registro conosce un bearer: SHA-256 in base64url.
pub fn token_digest(token: &str) -> String {
    B64U.encode(ring::digest::digest(
        &ring::digest::SHA256,
        token.as_bytes(),
    ))
}

impl AccountStore {
    /// Carica (o crea vuoto) dalla data dir. Un registro con bearer in chiaro
    /// (scritto prima dei digest) si converte e si riscrive subito.
    pub fn load(data_dir: &Path) -> Result<Self, String> {
        let path = accounts_path(data_dir);
        let Some(bytes) = read_if_present(&path).map_err(|e| format!("accounts read: {e}"))? else {
            return Ok(Self {
                path,
                ..Default::default()
            });
        };
        let mut store: AccountStore =
            serde_json::from_slice(&bytes).map_err(|e| format!("accounts parse: {e}"))?;
        store.path = path;
        let legacy = store.sessions.values().any(|s| !s.token_b64.is_empty());
        if legacy {
            store.sessions = std::mem::take(&mut store.sessions)
                .into_values()
                .map(|mut session| {
                    if !session.token_b64.is_empty() {
                        session.digest_b64 = token_digest(&session.token_b64);
                        session.token_b64.clear();
                    }
                    (session.digest_b64.clone(), session)
                })
                .collect();
            store.save()?;
        }
        Ok(store)
    }

    /// Applica `change` a una copia, la rende durevole e soltanto allora la
    /// sostituisce allo stato vivo (STR-03). Se la scrittura fallisce lo stato
    /// in memoria resta quello di prima: un errore non concede niente.
    fn commit<T>(
        &mut self,
        change: impl FnOnce(&mut Self) -> Result<T, String>,
    ) -> Result<T, String> {
        let mut next = self.clone();
        let out = change(&mut next)?;
        next.save()?;
        *self = next;
        Ok(out)
    }

    fn save(&self) -> Result<(), String> {
        let bytes = serde_json::to_vec_pretty(self).map_err(|e| format!("accounts encode: {e}"))?;
        atomic_write(&self.path, &bytes).map_err(|e| format!("accounts write: {e}"))?;
        Ok(())
    }

    fn hash_password(password: &str) -> Result<PasswordHash, String> {
        let kdf = KdfParams::fresh()?;
        let kek = derive_kek(password, &kdf)?;
        Ok(PasswordHash {
            kdf,
            hash_b64: B64U.encode(kek),
        })
    }

    fn check_password(password: &str, pw: &PasswordHash) -> Result<bool, String> {
        let kek = derive_kek(password, &pw.kdf)?;
        let expected = B64U
            .decode(&pw.hash_b64)
            .map_err(|_| "bad password hash".to_string())?;
        if expected.len() != kek.len() {
            return Ok(false);
        }
        Ok(bool::from(kek.as_slice().ct_eq(expected.as_slice())))
    }

    fn random_token() -> Result<String, String> {
        use ring::rand::{SecureRandom, SystemRandom};
        let rng = SystemRandom::new();
        let mut raw = [0u8; 32];
        rng.fill(&mut raw)
            .map_err(|_| "rng unavailable".to_string())?;
        Ok(B64U.encode(raw))
    }

    /// Crea un account (`POST /v1/account/register {name,password}`).
    pub fn create_account(&mut self, name: &str, password: &str) -> Result<String, String> {
        let name = name.trim().to_string();
        if name.is_empty() || name.len() > MAX_ACCOUNT_NAME {
            return Err("bad account name".to_string());
        }
        if password.len() < 8 {
            return Err("password too short (min 8)".to_string());
        }
        if self.by_name.contains_key(&name) {
            return Err("account exists".to_string());
        }
        let pw = Self::hash_password(password)?;
        self.insert_prepared(&name, pw)
    }

    /// Inserisce un account con hash già calcolato (fuori dal lock): il
    /// chiamante valida nome/duplicati in un primo lock breve, calcola la KDF
    /// senza lock, poi inserisce qui in un secondo lock breve.
    pub fn insert_prepared(&mut self, name: &str, pw: PasswordHash) -> Result<String, String> {
        let name = name.trim().to_string();
        if name.is_empty() || name.len() > MAX_ACCOUNT_NAME {
            return Err("bad account name".to_string());
        }
        if self.by_name.contains_key(&name) {
            return Err("account exists".to_string());
        }
        let id = crate::schema::new_id();
        let now = now_ms();
        self.commit(|next| {
            next.accounts.insert(
                id.clone(),
                Account {
                    id: id.clone(),
                    name: name.clone(),
                    pw,
                    devices: Vec::new(),
                    created_ms: now,
                    deleted: false,
                    totp: TotpState::default(),
                },
            );
            next.by_name.insert(name, id.clone());
            Ok(id)
        })
    }

    /// Snapshot del solo hash per il calcolo PBKDF2 fuori dal lock globale:
    /// `verify_password` resta il percorso semplice, `password_hash_of` +
    /// `check_hash` sono il percorso che non blocca sync/publish durante la
    /// derivazione (il lock copre solo lookup/emissione, mai la KDF).
    pub fn password_hash_of(&self, name: &str) -> Result<(String, PasswordHash), String> {
        let id = self
            .by_name
            .get(name.trim())
            .ok_or_else(|| "unknown account".to_string())?;
        let acc = self
            .accounts
            .get(id)
            .ok_or_else(|| "unknown account".to_string())?;
        if acc.deleted {
            return Err("account deleted".to_string());
        }
        Ok((acc.id.clone(), acc.pw.clone()))
    }

    /// Verifica una password contro uno snapshot di hash (fuori dal lock).
    pub fn check_hash(password: &str, pw: &PasswordHash) -> Result<bool, String> {
        Self::check_password(password, pw)
    }

    /// Prepara un hash da una password in chiaro (fuori dal lock): la KDF
    /// gira sul worker prima di prendere il lock per l'inserimento.
    pub fn prepare_hash(password: &str) -> Result<PasswordHash, String> {
        Self::hash_password(password)
    }

    pub fn verify_password(&self, name: &str, password: &str) -> Result<String, String> {
        let id = self
            .by_name
            .get(name.trim())
            .ok_or_else(|| "unknown account".to_string())?;
        let acc = self
            .accounts
            .get(id)
            .ok_or_else(|| "unknown account".to_string())?;
        if acc.deleted {
            return Err("account deleted".to_string());
        }
        if Self::check_password(password, &acc.pw)? {
            Ok(acc.id.clone())
        } else {
            Err("bad password".to_string())
        }
    }

    /// Emette un token di sessione opaco per `account_id`.
    pub fn issue_session_token(&mut self, account_id: &str) -> Result<String, String> {
        if !self.accounts.contains_key(account_id) {
            return Err("unknown account".to_string());
        }
        let token = Self::random_token()?;
        let digest = token_digest(&token);
        let now = now_ms();
        self.commit(|next| {
            // Una sessione scaduta non vale più niente: si toglie quando se ne
            // emette una nuova, o il registro crescerebbe di un token per login.
            next.sessions.retain(|_, session| session.expires_ms >= now);
            let mut own: Vec<(u64, String)> = next
                .sessions
                .iter()
                .filter(|(_, session)| session.account_id == account_id)
                .map(|(key, session)| (session.created_ms, key.clone()))
                .collect();
            if own.len() >= MAX_SESSIONS_PER_ACCOUNT {
                own.sort_unstable();
                for (_, oldest) in &own[..=own.len() - MAX_SESSIONS_PER_ACCOUNT] {
                    next.sessions.remove(oldest);
                }
            }
            next.sessions.insert(
                digest.clone(),
                SessionToken {
                    token_b64: String::new(),
                    digest_b64: digest,
                    account_id: account_id.to_string(),
                    created_ms: now,
                    expires_ms: now + 30 * 24 * 3600 * 1000,
                },
            );
            Ok(())
        })?;
        Ok(token)
    }

    /// Verifica `Authorization: Bearer <token>` (accetta anche il token nudo):
    /// torna l'`account_id` o un errore tipizzato (mai il segreto nei log).
    pub fn verify_session_token(&self, auth: Option<&str>) -> Result<String, TokenRejection> {
        let raw = auth.ok_or(TokenRejection::Missing)?;
        let token = raw
            .strip_prefix("Bearer ")
            .or_else(|| raw.strip_prefix("bearer "))
            .unwrap_or(raw)
            .trim();
        if token.is_empty() {
            return Err(TokenRejection::Missing);
        }
        let sess = self
            .sessions
            .get(&token_digest(token))
            .ok_or(TokenRejection::Bad)?;
        if now_ms() > sess.expires_ms {
            return Err(TokenRejection::Expired);
        }
        let acc = self
            .accounts
            .get(&sess.account_id)
            .ok_or(TokenRejection::UnknownAccount)?;
        if acc.deleted {
            return Err(TokenRejection::AccountDeleted);
        }
        Ok(acc.id.clone())
    }

    /// Il secondo fattore dell'account (vuoto se non c'è o l'account non esiste).
    pub fn totp(&self, account_id: &str) -> TotpState {
        self.accounts
            .get(account_id)
            .map(|account| account.totp.clone())
            .unwrap_or_default()
    }

    /// Cambia il secondo fattore e lo rende persistente. Se la scrittura
    /// fallisce resta quello di prima, anche in memoria: il chiamante che
    /// riceve l'errore non concede niente.
    pub fn update_totp(
        &mut self,
        account_id: &str,
        change: impl FnOnce(&mut TotpState),
    ) -> Result<(), String> {
        self.commit(|next| {
            let account = next
                .accounts
                .get_mut(account_id)
                .ok_or_else(|| "unknown account".to_string())?;
            change(&mut account.totp);
            Ok(())
        })
    }

    /// Registra un dispositivo per l'account.
    pub fn register_device(&mut self, account_id: &str, name: &str) -> Result<Device, String> {
        let dev = Device {
            id: crate::schema::new_id(),
            name: name.chars().take(128).collect(),
            created_ms: now_ms(),
        };
        self.commit(|next| {
            next.accounts
                .get_mut(account_id)
                .ok_or_else(|| "unknown account".to_string())?
                .devices
                .push(dev.clone());
            Ok(dev)
        })
    }

    /// Cancellazione remota (P16.3): revoca le sessioni, marca eliminato.
    /// La copia locale del vault resta al suo posto (mai cancellata da qui).
    pub fn delete_account(&mut self, account_id: &str) -> Result<(), String> {
        self.commit(|next| {
            next.accounts
                .get_mut(account_id)
                .ok_or_else(|| "unknown account".to_string())?
                .deleted = true;
            next.sessions.retain(|_, s| s.account_id != account_id);
            Ok(())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// La password di un account si verifica coi parametri salvati, ma solo se
    /// sono una coppia nota: un `accounts.json` con iterazioni gonfiate o una
    /// versione inventata non fa derivare niente.
    #[test]
    fn a_stored_hash_with_unknown_kdf_parameters_is_refused() {
        let good = AccountStore::hash_password("correct-horse-99").unwrap();
        assert!(AccountStore::check_password("correct-horse-99", &good).unwrap());
        let mut v1 = good.clone();
        v1.kdf.ver = 1;
        v1.kdf.iterations = crate::crypto::KDF_ITERATIONS_V1;
        let kek = derive_kek("correct-horse-99", &v1.kdf).unwrap();
        v1.hash_b64 = B64U.encode(kek);
        assert!(AccountStore::check_password("correct-horse-99", &v1).unwrap());
        for (ver, iterations) in [
            (2, u32::MAX),
            (1, crate::crypto::KDF_ITERATIONS_V2),
            (9, 1_000),
        ] {
            let mut odd = good.clone();
            odd.kdf.ver = ver;
            odd.kdf.iterations = iterations;
            assert!(
                AccountStore::check_password("correct-horse-99", &odd).is_err(),
                "{ver}/{iterations}"
            );
        }
    }

    #[test]
    fn an_expired_session_goes_when_a_new_one_is_issued() {
        let dir = std::env::temp_dir().join(format!("fub-services-auth-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut store = AccountStore::load(&dir).unwrap();
        let account = store
            .create_account("scadenze", "correct-horse-99")
            .unwrap();
        let old = store.issue_session_token(&account).unwrap();
        store
            .sessions
            .get_mut(&token_digest(&old))
            .unwrap()
            .expires_ms = 0;
        let new = store.issue_session_token(&account).unwrap();
        assert!(!store.sessions.contains_key(&token_digest(&old)));
        assert_eq!(
            store.verify_session_token(Some(&format!("Bearer {new}"))),
            Ok(account)
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn repeated_logins_keep_a_bounded_number_of_sessions() {
        let dir = std::env::temp_dir().join(format!("fub-services-auth-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut store = AccountStore::load(&dir).unwrap();
        let account = store.create_account("assiduo", "correct-horse-99").unwrap();
        let other = store.create_account("altro", "correct-horse-99").unwrap();
        let kept = store.issue_session_token(&other).unwrap();
        let first = store.issue_session_token(&account).unwrap();
        store
            .sessions
            .get_mut(&token_digest(&first))
            .unwrap()
            .created_ms = 0;
        for _ in 0..MAX_SESSIONS_PER_ACCOUNT {
            store.issue_session_token(&account).unwrap();
        }
        let own = store
            .sessions
            .values()
            .filter(|session| session.account_id == account)
            .count();
        assert_eq!(own, MAX_SESSIONS_PER_ACCOUNT);
        assert!(
            !store.sessions.contains_key(&token_digest(&first)),
            "the oldest goes"
        );
        assert_eq!(
            store.verify_session_token(Some(&format!("Bearer {kept}"))),
            Ok(other),
            "another account's session is not its to lose"
        );
        let reloaded = AccountStore::load(&dir).unwrap();
        assert_eq!(reloaded.sessions.len(), MAX_SESSIONS_PER_ACCOUNT + 1);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Un registro che il disco non sa dire non è un registro vuoto: caricato
    /// vuoto, il primo salvataggio avrebbe riscritto `accounts.json` senza
    /// nessun account.
    #[cfg(unix)]
    #[test]
    fn an_unreachable_account_store_is_an_error_not_an_empty_one() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("fub-services-auth-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut store = AccountStore::load(&dir).unwrap();
        store.create_account("resta", "correct-horse-99").unwrap();
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o600)).unwrap();
        let reachable = std::fs::metadata(accounts_path(&dir)).is_ok();
        let loaded = AccountStore::load(&dir);
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700)).unwrap();
        // Da root la cartella si attraversa lo stesso: non c'è niente da provare.
        if !reachable {
            assert!(loaded.is_err(), "{:?}", loaded.map(|s| s.accounts.len()));
        }
        assert_eq!(AccountStore::load(&dir).unwrap().accounts.len(), 1);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_registry_keeps_digests_and_converts_legacy_bearers() {
        let dir = std::env::temp_dir().join(format!("fub-services-auth-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut store = AccountStore::load(&dir).unwrap();
        let account = store.create_account("digest", "correct-horse-99").unwrap();
        let token = store.issue_session_token(&account).unwrap();
        let on_disk = std::fs::read_to_string(accounts_path(&dir)).unwrap();
        assert!(
            !on_disk.contains(&token),
            "the bearer never reaches the disk"
        );

        // Un registro di prima: il bearer in chiaro come chiave e campo.
        let mut legacy: serde_json::Value = serde_json::from_str(&on_disk).unwrap();
        let old = "vecchio-bearer-in-chiaro";
        legacy["sessions"] = serde_json::json!({ old: {
            "token_b64": old, "account_id": account,
            "created_ms": 1, "expires_ms": u64::MAX,
        }});
        std::fs::write(accounts_path(&dir), serde_json::to_vec(&legacy).unwrap()).unwrap();
        let store = AccountStore::load(&dir).unwrap();
        assert_eq!(
            store.verify_session_token(Some(&format!("Bearer {old}"))),
            Ok(account)
        );
        let migrated = std::fs::read_to_string(accounts_path(&dir)).unwrap();
        assert!(
            !migrated.contains(old),
            "the migration rewrites the registry"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// STR-03: ogni mutatore pubblica soltanto ciò che è durevole. Con il
    /// registro non scrivibile, l'errore lascia la memoria uguale al disco.
    #[cfg(unix)]
    #[test]
    fn a_failed_save_leaves_memory_equal_to_the_reloaded_registry() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("fub-services-auth-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut store = AccountStore::load(&dir).unwrap();
        let account = store.create_account("fermo", "correct-horse-99").unwrap();
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o500)).unwrap();
        let probe = dir.join(".probe");
        let writable = std::fs::write(&probe, b"").is_ok();
        let _ = std::fs::remove_file(&probe);
        if !writable {
            let before = serde_json::to_value(&store).unwrap();
            assert!(store.issue_session_token(&account).is_err());
            assert!(store.register_device(&account, "telefono").is_err());
            assert!(store.delete_account(&account).is_err());
            assert!(store
                .update_totp(&account, |t| *t = TotpState::default())
                .is_err());
            let pw = AccountStore::prepare_hash("correct-horse-99").unwrap();
            assert!(store.insert_prepared("nuovo", pw).is_err());
            assert_eq!(serde_json::to_value(&store).unwrap(), before);
        }
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700)).unwrap();
        let reloaded = AccountStore::load(&dir).unwrap();
        assert_eq!(
            serde_json::to_value(&reloaded).unwrap(),
            serde_json::to_value(&store).unwrap()
        );
        let _ = std::fs::remove_dir_all(&dir);
    }
}
