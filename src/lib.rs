use zed_extension_api::{self as zed, settings::LspSettings};

struct Blood;

impl zed::Extension for Blood {
    fn new() -> Self {
        Self
    }

    fn language_server_command(
        &mut self,
        id: &zed::LanguageServerId,
        worktree: &zed::Worktree,
    ) -> zed::Result<zed::Command> {
        let binary = LspSettings::for_worktree(id.as_ref(), worktree)?
            .binary
            .unwrap_or(zed::settings::CommandSettings {
                path: None,
                arguments: None,
                env: None,
            });
        let command = binary.path.or_else(|| worktree.which("blood")).ok_or(
            "Install Blood on PATH or set lsp.blood.binary.path in Zed to the Blood executable.",
        )?;
        let mut env = worktree.shell_env();
        if let Some(overrides) = binary.env {
            env.retain(|(key, _)| !overrides.contains_key(key));
            env.extend(overrides);
        }
        Ok(zed::Command {
            command,
            args: binary.arguments.unwrap_or_else(|| vec!["lsp".into()]),
            env,
        })
    }
}

zed::register_extension!(Blood);
