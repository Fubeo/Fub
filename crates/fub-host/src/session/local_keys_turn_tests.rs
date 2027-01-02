use super::*;

/// Azzerare la cartella collegata dalla porta delle impostazioni aspetta un
/// cambio di profilo a metà, come «Scollega»: se no il ripristino delle chiavi
/// locali rimetterebbe la cartella appena tolta.
#[test]
fn resetting_the_linked_folder_waits_for_a_profile_change() {
    let dir = tempfile::tempdir().unwrap();
    let config = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).unwrap();
    let host = Host::without_watcher().with_config_dir(&config);
    let changing = host.local_keys_turn.lock().unwrap();
    std::thread::scope(|threads| {
        let (done, reset) = std::sync::mpsc::channel();
        let host = &host;
        threads.spawn(move || {
            let outcome =
                host.reset_setting_for_user(None, crate::settings::DEVELOPER_THEME_FOLDER);
            done.send(outcome).unwrap();
        });
        let early = reset.recv_timeout(std::time::Duration::from_millis(300));
        drop(changing);
        assert!(early.is_err(), "the reset did not wait for its turn");
        reset
            .recv_timeout(std::time::Duration::from_secs(10))
            .expect("the reset ends")
            .expect("and it is allowed");
    });
}
