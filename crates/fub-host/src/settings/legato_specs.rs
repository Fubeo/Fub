//! Le impostazioni del gruppo «Riquadri e lettura» (`piano/cornice-margine`, T9).

use super::*;

pub(super) fn legato_settings() -> Vec<SettingSpec> {
    vec![
        SettingSpec::new(
            FILES_RESUME,
            Text::key(C_FILES_RESUME),
            SettingKind::Choice {
                default: FILES_RESUME_SPOT.into(),
                options: vec![
                    UiOption::new(FILES_RESUME_SPOT, Text::key(C_FILES_RESUME_SPOT)),
                    UiOption::new(FILES_RESUME_TOP, Text::key(C_FILES_RESUME_TOP)),
                ],
            },
        )
        .describing(Text::key(C_FILES_RESUME_DESC))
        .grouped(Text::key(C_GROUP_PANES_READING))
        .for_machine(),
        SettingSpec::toggle(FILES_RESUME_NOTE, Text::key(C_FILES_RESUME_NOTE), true)
            .describing(Text::key(C_FILES_RESUME_NOTE_DESC))
            .grouped(Text::key(C_GROUP_PANES_READING))
            .for_machine(),
    ]
}
