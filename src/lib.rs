use std::{fs, path::Path};
use zed_extension_api::{self as zed, settings::LspSettings};

struct Blood;

fn version(tag: &str) -> Option<[u32; 3]> {
    let mut parts = tag.trim_start_matches('v').split('.');
    let result = [
        parts.next()?.parse().ok()?,
        parts.next()?.parse().ok()?,
        parts.next()?.parse().ok()?,
    ];
    parts.next().is_none().then_some(result)
}

fn ready(dir: &str) -> bool {
    Path::new(dir).join("blood").is_file() && Path::new(dir).join("std-store/sysroot.k2").is_file()
}

fn cached() -> Option<String> {
    fs::read_dir(".")
        .ok()?
        .flatten()
        .filter_map(|entry| {
            let dir = entry.file_name().into_string().ok()?;
            let key = version(dir.strip_prefix("blood-")?)?;
            ready(&dir).then_some((key, dir))
        })
        .max()
        .map(|(_, dir)| dir)
}

fn download(id: &zed::LanguageServerId) -> zed::Result<String> {
    use zed::{Architecture::*, LanguageServerInstallationStatus as Status, Os::*};
    let host = match zed::current_platform() {
        (Linux, X8664) => "linux-x86_64",
        (Linux, Aarch64) => "linux-arm64",
        (Mac, Aarch64) => "macos-arm64",
        _ => return Err("Install Blood and set lsp.blood.binary.path for this platform.".into()),
    };
    zed::set_language_server_installation_status(id, &Status::CheckingForUpdate);
    let release = zed::latest_github_release(
        "anomalyco/blood",
        zed::GithubReleaseOptions {
            require_assets: true,
            pre_release: false,
        },
    )?;
    let [a, b, c] = version(&release.version).ok_or("Unexpected Blood release tag")?;
    let dir = format!("blood-{a}.{b}.{c}");
    if !ready(&dir) {
        let name = format!("{dir}-{host}.tar.gz");
        let asset = release
            .assets
            .iter()
            .find(|item| item.name == name)
            .ok_or_else(|| format!("No {name} available. Set lsp.blood.binary.path."))?;
        zed::set_language_server_installation_status(id, &Status::Downloading);
        zed::download_file(&asset.download_url, &dir, zed::DownloadedFileType::GzipTar)?;
        zed::make_file_executable(&format!("{dir}/blood"))?;
        if !ready(&dir) {
            return Err("Incomplete Blood toolchain download".into());
        }
    }
    Ok(dir)
}

impl zed::Extension for Blood {
    fn new() -> Self {
        Self
    }

    fn language_server_command(
        &mut self,
        id: &zed::LanguageServerId,
        worktree: &zed::Worktree,
    ) -> zed::Result<zed::Command> {
        let mut env = worktree.shell_env();
        let settings = LspSettings::for_worktree("blood", worktree)?;
        let binary = settings.binary.unwrap_or(zed::settings::CommandSettings {
            path: None,
            arguments: None,
            env: None,
        });
        if let Some(overrides) = binary.env {
            env.retain(|(key, _)| !overrides.contains_key(key));
            env.extend(overrides);
        }
        let config = settings.settings.as_ref();
        if let Some(enabled) = config.and_then(|s| s["analyzer"].as_bool()) {
            env.retain(|(key, _)| key != "BLOOD_ANALYZER");
            env.push((
                "BLOOD_ANALYZER".into(),
                if enabled { "1" } else { "0" }.into(),
            ));
        }
        if config.and_then(|s| s["autoDownload"].as_bool()) == Some(false) {
            env.retain(|(key, _)| key != "BLOOD_AUTO_DOWNLOAD");
            env.push(("BLOOD_AUTO_DOWNLOAD".into(), "0".into()));
        }
        let helper = id.as_ref() == "blood-tools";
        let windows = matches!(zed::current_platform(), (zed::Os::Windows, _));
        let analyzer = env.iter().any(|(k, v)| k == "BLOOD_ANALYZER" && v == "1");
        if helper || windows || analyzer {
            if let Some(path) = binary.path {
                env.retain(|(key, _)| key != "BLOOD_EXECUTABLE");
                env.push(("BLOOD_EXECUTABLE".into(), path));
            }
            let script = if helper {
                include_str!(concat!(env!("OUT_DIR"), "/tools.js"))
            } else {
                include_str!(concat!(env!("OUT_DIR"), "/compiler.js"))
            };
            return Ok(zed::Command {
                command: worktree
                    .which("node")
                    .map(Ok)
                    .unwrap_or_else(zed::node_binary_path)?,
                args: vec!["-e".into(), script.into()],
                env,
            });
        }
        if let Some(command) = env
            .iter()
            .find(|(k, _)| k == "BLOOD_SHARIFHSN_LSP")
            .map(|(_, v)| v)
            .filter(|v| Path::new(v).is_absolute())
            .and_then(|v| worktree.which(v))
        {
            return Ok(zed::Command {
                command,
                args: vec!["lsp".into()],
                env,
            });
        }
        let get = |key: &str| {
            env.iter()
                .find(|(k, v)| k == key && !v.is_empty())
                .map(|(_, v)| v.as_str())
        };
        let home = get("HOME").or_else(|| get("USERPROFILE"));
        let explicit = binary
            .path
            .or_else(|| get("BLOOD_EXECUTABLE").map(String::from));
        let local = explicit
            .map(|path| match (home, path.strip_prefix("~/")) {
                (Some(h), Some(rest)) => format!("{h}/{rest}"),
                _ => path,
            })
            .or_else(|| worktree.which("blood"))
            .or_else(|| worktree.which(&format!("{}/bin/blood", get("BLOOD_HOME")?)))
            .or_else(|| {
                let home = home?;
                [".blood/bin", ".blood/default", ".local/blood", ".local/bin"]
                    .iter()
                    .find_map(|dir| worktree.which(&format!("{home}/{dir}/blood")))
            });
        let command = if let Some(path) = local {
            path
        } else {
            let offline = settings
                .settings
                .as_ref()
                .and_then(|s| s["autoDownload"].as_bool())
                == Some(false)
                || get("BLOOD_AUTO_DOWNLOAD") == Some("0")
                || matches!(get("BLOOD_OFFLINE"), Some("1" | "true"));
            let dir = if offline {
                cached().ok_or(
                    "Install Blood on PATH or set lsp.blood.binary.path. Downloads are disabled.",
                )?
            } else {
                download(id).or_else(|err| cached().ok_or(err))?
            };
            fs::write("active.txt", &dir).map_err(|e| e.to_string())?;
            format!("{dir}/blood")
        };
        Ok(zed::Command {
            command,
            args: binary.arguments.unwrap_or_else(|| vec!["lsp".into()]),
            env,
        })
    }
}

zed::register_extension!(Blood);
