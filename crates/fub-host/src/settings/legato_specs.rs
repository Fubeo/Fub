//! Le impostazioni del gruppo «Riquadri e lettura» (`piano/cornice-margine`, T9).

use super::*;

pub(super) fn legato_settings() -> Vec<SettingSpec> {
    vec![
        SettingSpec::new(
            PANES_LINK,
            Text::key(C_PANES_LINK),
            SettingKind::Choice {
                default: PANES_LINK_CHAIN.into(),
                options: vec![
                    UiOption::new(PANES_LINK_CHAIN, Text::key(C_PANES_LINK_CHAIN)),
                    UiOption::new(PANES_LINK_AUTO, Text::key(C_PANES_LINK_AUTO)),
                ],
            },
        )
        .describing(Text::key(C_PANES_LINK_DESC))
        .grouped(Text::key(C_GROUP_PANES_READING))
        .for_machine(),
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
        SettingSpec::toggle(FILES_READ_PROGRESS, Text::key(C_FILES_READ_PROGRESS), true)
            .describing(Text::key(C_FILES_READ_PROGRESS_DESC))
            .grouped(Text::key(C_GROUP_PANES_READING))
            .for_machine(),
    ]
}
