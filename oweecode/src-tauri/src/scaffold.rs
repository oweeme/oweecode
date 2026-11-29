// "Create project": which language versions this machine has (system, mise, pyenv, uv, nvm, fnm, asdf, rustup…)
// and writing a new project's folders and files. The templates themselves live in the frontend
// (src/composables/projectTemplates.ts); this side only finds interpreters/compilers and writes files.

use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::{Path, PathBuf};

#[derive(Serialize, Clone, Debug)]
pub struct ToolVersion {
    /// "3.12.3", "22.11.0", "1.27.3", "stable"…
    pub version: String,
    /// the interpreter / compiler (for rustup: the toolchain name)
    pub path: String,
    /// where it comes from: system, mise, pyenv, uv, nvm, fnm, asdf, rustup, sdk
    pub source: String,
    /// Python only: `python -m venv` works (Debian/Ubuntu need python3-venv)
    pub venv: bool,
    /// the one a plain `python3` / `node` / `go` / `php` (or rustup's default) runs today
    pub active: bool,
    /// Python only: `import tkinter` works (Ubuntu/Debian need python3-tk)
    pub tk: bool,
}

#[derive(Serialize, Clone, Debug)]
pub struct Toolchain {
    pub lang: String,
    pub versions: Vec<ToolVersion>,
    /// helpers found: uv, pip, npm, pnpm, yarn, bun, composer, cargo, mise, pyenv, nvm, fnm, rustup, git
    pub tools: Vec<String>,
}

fn home() -> PathBuf {
    std::env::var("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("/"))
}

fn is_exec(p: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        p.is_file()
            && std::fs::metadata(p)
                .map(|m| m.permissions().mode() & 0o111 != 0)
                .unwrap_or(false)
    }
    #[cfg(not(unix))]
    {
        p.is_file()
    }
}

/// `<base>/*/<rel>` for every subfolder of base (version managers keep one folder per version).
fn per_version(base: &Path, rel: &str) -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Ok(rd) = std::fs::read_dir(base) {
        for e in rd.flatten() {
            let p = e.path().join(rel);
            if is_exec(&p) {
                out.push(p);
            }
        }
    }
    out.sort();
    out
}

/// The first x.y[.z] in a `--version` text.
pub fn parse_version(text: &str) -> Option<String> {
    let re = regex::Regex::new(r"(\d+\.\d+(?:\.\d+)?)").ok()?;
    re.captures(text).map(|c| c[1].to_string())
}

async fn login_path() -> String {
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    if let Some(p) = crate::util::resolve_login_shell_path().await {
        return p.trim().to_string();
    }
    std::env::var("PATH").unwrap_or_default()
}

async fn run_out(bin: &Path, args: &[&str], path: &str) -> Option<(bool, String)> {
    let out = tokio::time::timeout(
        std::time::Duration::from_secs(6),
        tokio::process::Command::new(bin)
            .args(args)
            .env("PATH", path)
            .stdin(std::process::Stdio::null())
            .output(),
    )
    .await
    .ok()?
    .ok()?;
    Some((
        out.status.success(),
        format!(
            "{}{}",
            String::from_utf8_lossy(&out.stdout),
            String::from_utf8_lossy(&out.stderr)
        ),
    ))
}

fn in_path(path: &str, bin: &str) -> Option<PathBuf> {
    path.split(':')
        .map(|d| Path::new(d).join(bin))
        .find(|p| is_exec(p))
}

/// Every executable in PATH whose name matches `re` (python3.12, php8.3…).
fn in_path_matching(path: &str, re: &regex::Regex) -> Vec<PathBuf> {
    let mut out = Vec::new();
    for d in path.split(':') {
        if let Ok(rd) = std::fs::read_dir(d) {
            for e in rd.flatten() {
                let n = e.file_name().to_string_lossy().to_string();
                if re.is_match(&n) && is_exec(&e.path()) {
                    out.push(e.path());
                }
            }
        }
    }
    out
}

fn source_of(p: &Path) -> &'static str {
    let s = p.to_string_lossy();
    if s.contains("/mise/") {
        "mise"
    } else if s.contains("/.pyenv/") {
        "pyenv"
    } else if s.contains("/uv/python/") {
        "uv"
    } else if s.contains("/.nvm/") {
        "nvm"
    } else if s.contains("/fnm/") {
        "fnm"
    } else if s.contains("/.asdf/") {
        "asdf"
    } else if s.contains("/sdk/go") {
        "sdk"
    } else if s.contains("/.cargo/") || s.contains("/.rustup/") {
        "rustup"
    } else {
        "system"
    }
}

/// Runs each candidate once (same real file only once) and keeps the ones that answer with a version.
async fn versions_of(
    cands: Vec<PathBuf>,
    args: &[&str],
    path: &str,
    python: bool,
    bin: &str,
) -> Vec<ToolVersion> {
    let active_real = in_path(path, bin).and_then(|p| std::fs::canonicalize(p).ok());
    let mut seen = HashSet::new();
    let mut out: Vec<ToolVersion> = Vec::new();
    for c in cands {
        let real = std::fs::canonicalize(&c).unwrap_or_else(|_| c.clone());
        // shims (pyenv/asdf/mise shims) resolve to the active version at run time: skip them, the real ones are listed
        let active = active_real.as_ref() == Some(&real);
        if c.to_string_lossy().contains("/shims/") || !seen.insert(real) {
            continue;
        }
        let Some((_, text)) = run_out(&c, args, path).await else {
            continue;
        };
        let Some(version) = parse_version(&text) else {
            continue;
        };
        let venv = if python {
            run_out(&c, &["-c", "import venv, ensurepip"], path)
                .await
                .map(|r| r.0)
                .unwrap_or(false)
        } else {
            false
        };
        let tk = if python {
            run_out(&c, &["-c", "import tkinter"], path)
                .await
                .map(|r| r.0)
                .unwrap_or(false)
        } else {
            false
        };
        if out
            .iter()
            .any(|v| v.version == version && v.source == source_of(&c))
        {
            continue;
        }
        out.push(ToolVersion {
            version,
            path: c.to_string_lossy().to_string(),
            source: source_of(&c).into(),
            venv,
            active,
            tk,
        });
    }
    // newest first
    out.sort_by_key(|a| std::cmp::Reverse(version_key(&a.version)));
    out
}

fn version_key(v: &str) -> Vec<u32> {
    v.split('.').map(|x| x.parse().unwrap_or(0)).collect()
}

fn tools(path: &str, names: &[&str]) -> Vec<String> {
    names
        .iter()
        .filter(|n| in_path(path, n).is_some())
        .map(|n| n.to_string())
        .collect()
}

/// The language versions installed on this machine, for the "Create project" window.
#[tauri::command]
pub async fn detect_toolchains() -> Vec<Toolchain> {
    let path = login_path().await;
    let h = home();
    let mise = h.join(".local/share/mise/installs");
    let asdf = h.join(".asdf/installs");
    let mut out = Vec::new();

    // Python
    let mut c: Vec<PathBuf> = Vec::new();
    c.extend(in_path(&path, "python3"));
    c.extend(in_path_matching(
        &path,
        &regex::Regex::new(r"^python3\.\d+$").unwrap(),
    ));
    c.extend(per_version(&h.join(".pyenv/versions"), "bin/python3"));
    c.extend(per_version(
        &h.join(".local/share/uv/python"),
        "bin/python3",
    ));
    c.extend(per_version(&mise.join("python"), "bin/python3"));
    c.extend(per_version(&asdf.join("python"), "bin/python3"));
    out.push(Toolchain {
        lang: "python".into(),
        versions: versions_of(c, &["--version"], &path, true, "python3").await,
        tools: tools(&path, &["uv", "pip3", "pyenv", "mise", "poetry"]),
    });

    // Node
    let mut c: Vec<PathBuf> = Vec::new();
    c.extend(in_path(&path, "node"));
    c.extend(per_version(&h.join(".nvm/versions/node"), "bin/node"));
    c.extend(per_version(
        &h.join(".local/share/fnm/node-versions"),
        "installation/bin/node",
    ));
    c.extend(per_version(&mise.join("node"), "bin/node"));
    c.extend(per_version(&asdf.join("nodejs"), "bin/node"));
    let mut node_tools = tools(&path, &["npm", "pnpm", "yarn", "bun", "mise", "fnm"]);
    if h.join(".nvm/nvm.sh").exists() {
        node_tools.push("nvm".into());
    }
    out.push(Toolchain {
        lang: "node".into(),
        versions: versions_of(c, &["--version"], &path, false, "node").await,
        tools: node_tools,
    });

    // Go
    let mut c: Vec<PathBuf> = Vec::new();
    c.extend(in_path(&path, "go"));
    c.extend(per_version(&mise.join("go"), "bin/go"));
    c.extend(per_version(&mise.join("go"), "go/bin/go"));
    c.extend(per_version(&asdf.join("golang"), "go/bin/go"));
    c.extend(per_version(&h.join("sdk"), "bin/go"));
    if is_exec(Path::new("/usr/local/go/bin/go")) {
        c.push("/usr/local/go/bin/go".into());
    }
    c.extend(
        per_version(Path::new("/usr/lib"), "bin/go")
            .into_iter()
            .filter(|p| p.to_string_lossy().contains("/usr/lib/go")),
    );
    out.push(Toolchain {
        lang: "go".into(),
        versions: versions_of(c, &["version"], &path, false, "go").await,
        tools: tools(&path, &["mise", "gopls"]),
    });

    // Rust: rustup toolchains (stable, nightly, 1.82…) are what rust-toolchain.toml picks
    let mut rust: Vec<ToolVersion> = Vec::new();
    if let Some(rustup) = in_path(&path, "rustup")
        .or_else(|| Some(h.join(".cargo/bin/rustup")).filter(|p| is_exec(p)))
    {
        if let Some((true, text)) = run_out(&rustup, &["toolchain", "list"], &path).await {
            for line in text.lines() {
                let name = line.split_whitespace().next().unwrap_or("");
                if name.is_empty() || name.starts_with("no ") {
                    continue;
                }
                let channel = short_toolchain(name);
                let rustc = h.join(".rustup/toolchains").join(name).join("bin/rustc");
                let version = if is_exec(&rustc) {
                    run_out(&rustc, &["--version"], &path)
                        .await
                        .and_then(|r| parse_version(&r.1))
                        .unwrap_or_default()
                } else {
                    String::new()
                };
                let label = if version.is_empty() || channel == version {
                    channel.clone()
                } else {
                    format!("{channel} ({version})")
                };
                rust.push(ToolVersion {
                    version: label,
                    path: channel,
                    source: "rustup".into(),
                    venv: false,
                    active: line.contains("default"),
                    tk: false,
                });
            }
        }
    }
    if rust.is_empty() {
        if let Some(rustc) = in_path(&path, "rustc") {
            rust = versions_of(vec![rustc], &["--version"], &path, false, "rustc").await;
        }
    }
    // the default toolchain first
    rust.sort_by_key(|v| !v.active);
    out.push(Toolchain {
        lang: "rust".into(),
        versions: rust,
        tools: tools(&path, &["cargo", "rustup", "cargo-watch"]),
    });

    // PHP
    let mut c: Vec<PathBuf> = Vec::new();
    c.extend(in_path(&path, "php"));
    c.extend(in_path_matching(
        &path,
        &regex::Regex::new(r"^php\d+(\.\d+)?$").unwrap(),
    ));
    c.extend(per_version(&mise.join("php"), "bin/php"));
    c.extend(per_version(&asdf.join("php"), "bin/php"));
    out.push(Toolchain {
        lang: "php".into(),
        versions: versions_of(c, &["--version"], &path, false, "php").await,
        tools: tools(&path, &["composer", "mise"]),
    });

    out.push(Toolchain {
        lang: "web".into(),
        versions: Vec::new(),
        tools: tools(&path, &["git", "python3", "php", "npx"]),
    });
    out
}

/// "stable-x86_64-unknown-linux-gnu" -> "stable", "1.82.0-x86_64-…" -> "1.82.0", "nightly-2024-05-01-x86_64…" -> "nightly-2024-05-01"
pub fn short_toolchain(name: &str) -> String {
    for host in ["-x86_64-", "-aarch64-", "-i686-", "-armv7-", "-riscv64"] {
        if let Some(i) = name.find(host) {
            return name[..i].to_string();
        }
    }
    name.to_string()
}

// ───────────────────────── containers (Podman / Docker) ─────────────────────────

#[derive(Serialize, Clone, Debug, Default)]
pub struct ContainerTools {
    /// "podman", "docker" or "" when neither is installed
    pub engine: String,
    pub version: String,
    /// how to run compose: "podman compose", "podman-compose", "docker compose", "docker-compose" or ""
    pub compose: String,
    /// images already downloaded ("docker.io/library/python:3.13-slim"…)
    pub images: Vec<String>,
}

/// `podman compose` with the docker-compose provider talks to Podman's API socket. systemd keeps
/// `podman.socket` "listening" even when its file was removed (e.g. /run/user/UID/podman recreated),
/// and then every compose command fails with "failed to connect to the docker API". This puts it back:
/// returns "" when the socket is fine (or not needed), or what went wrong.
#[tauri::command]
pub async fn podman_socket_ensure() -> String {
    let path = login_path().await;
    let Some(podman) = in_path(&path, "podman") else {
        return String::new();
    };
    let Some((true, out)) = run_out(
        &podman,
        &["info", "--format", "{{.Host.RemoteSocket.Path}}"],
        &path,
    )
    .await
    else {
        return String::new();
    };
    let sock = out.trim().trim_start_matches("unix://").to_string();
    if sock.is_empty() || Path::new(&sock).exists() {
        return String::new();
    }
    if let Some(systemctl) = in_path(&path, "systemctl") {
        let _ = run_out(&systemctl, &["--user", "restart", "podman.socket"], &path).await;
        for _ in 0..20 {
            if Path::new(&sock).exists() {
                return String::new();
            }
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        }
    }
    format!("El socket de Podman ({sock}) no está activo: ejecuta  systemctl --user enable --now podman.socket")
}

/// Which container engine and compose this machine has, for the "Container" mode of Create project.
#[tauri::command]
pub async fn container_tools() -> ContainerTools {
    let path = login_path().await;
    let mut t = ContainerTools::default();
    // compose through Podman needs its API socket: bring it back if it vanished
    let _ = podman_socket_ensure().await;
    for engine in ["podman", "docker"] {
        let Some(bin) = in_path(&path, engine) else {
            continue;
        };
        let Some((true, text)) = run_out(&bin, &["--version"], &path).await else {
            continue;
        };
        t.engine = engine.into();
        t.version = parse_version(&text).unwrap_or_default();
        // `podman compose` / `docker compose` need a provider; try them for real
        let compose_ok = run_out(&bin, &["compose", "version"], &path)
            .await
            .map(|r| r.0)
            .unwrap_or(false);
        if compose_ok {
            t.compose = format!("{engine} compose");
        } else {
            let alt = if engine == "podman" {
                "podman-compose"
            } else {
                "docker-compose"
            };
            if let Some(b) = in_path(&path, alt) {
                if run_out(&b, &["version"], &path)
                    .await
                    .map(|r| r.0)
                    .unwrap_or(false)
                {
                    t.compose = alt.into();
                }
            }
        }
        if let Some((true, list)) = run_out(
            &bin,
            &["images", "--format", "{{.Repository}}:{{.Tag}}"],
            &path,
        )
        .await
        {
            t.images = list
                .lines()
                .map(|l| l.trim().to_string())
                .filter(|l| !l.is_empty() && !l.contains("<none>"))
                .collect();
        }
        break;
    }
    t
}

/// Version tags of an official image on Docker Hub that match `pattern` (e.g. `^\d+\.\d+-slim$`), newest first.
/// Empty when offline: the window then offers its own list.
#[tauri::command]
pub async fn container_image_tags(repo: String, pattern: String) -> Vec<String> {
    let Ok(re) = regex::Regex::new(&pattern) else {
        return Vec::new();
    };
    if !repo
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Vec::new();
    }
    let client = match reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .build()
    {
        Ok(c) => c,
        Err(_) => return Vec::new(),
    };
    let mut tags: Vec<String> = Vec::new();
    let mut url = format!("https://hub.docker.com/v2/repositories/library/{repo}/tags?page_size=100&ordering=last_updated");
    for _ in 0..3 {
        let Ok(resp) = client.get(&url).send().await else {
            break;
        };
        let Ok(v) = resp.json::<serde_json::Value>().await else {
            break;
        };
        for r in v
            .get("results")
            .and_then(|x| x.as_array())
            .into_iter()
            .flatten()
        {
            if let Some(n) = r.get("name").and_then(|x| x.as_str()) {
                if re.is_match(n) && !tags.iter().any(|t| t == n) {
                    tags.push(n.to_string());
                }
            }
        }
        match v.get("next").and_then(|x| x.as_str()) {
            Some(n) if tags.len() < 12 => url = n.to_string(),
            _ => break,
        }
    }
    tags.sort_by_key(|t| std::cmp::Reverse(version_key(parse_version(t).as_deref().unwrap_or(t))));
    tags.truncate(10);
    tags
}

// ───────────────────────── writing the project ─────────────────────────

#[derive(Deserialize, Debug)]
pub struct NewFile {
    pub path: String,
    pub content: String,
    #[serde(default)]
    pub exec: bool,
}

/// Creates `dir` with the given files. Refuses an existing folder that already has files, and any path
/// that would leave `dir`. Returns the folder's absolute path.
#[tauri::command]
pub fn scaffold_project(dir: String, files: Vec<NewFile>) -> Result<String, String> {
    write_project(Path::new(&dir), &files)
}

pub fn write_project(dir: &Path, files: &[NewFile]) -> Result<String, String> {
    if dir.as_os_str().is_empty() || !dir.is_absolute() {
        return Err("La carpeta del proyecto debe ser una ruta completa".into());
    }
    if dir.exists() {
        if !dir.is_dir() {
            return Err(format!("{} ya existe y no es una carpeta", dir.display()));
        }
        let used = std::fs::read_dir(dir)
            .map(|mut r| r.next().is_some())
            .unwrap_or(true);
        if used {
            return Err(format!(
                "La carpeta {} ya existe y no está vacía",
                dir.display()
            ));
        }
    }
    // check every path before writing anything
    for f in files {
        let rel = Path::new(&f.path);
        if f.path.is_empty()
            || rel.is_absolute()
            || rel
                .components()
                .any(|c| !matches!(c, std::path::Component::Normal(_)))
        {
            return Err(format!("Ruta no válida en la plantilla: {}", f.path));
        }
    }
    std::fs::create_dir_all(dir).map_err(|e| format!("No pude crear {}: {e}", dir.display()))?;
    for f in files {
        let p = dir.join(&f.path);
        // a path ending in "/" is an empty folder (assets/, migrations/…)
        if f.path.ends_with('/') {
            std::fs::create_dir_all(&p).map_err(|e| e.to_string())?;
            continue;
        }
        if let Some(parent) = p.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        std::fs::write(&p, &f.content).map_err(|e| format!("{}: {e}", f.path))?;
        #[cfg(unix)]
        if f.exec {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755));
        }
    }
    Ok(dir.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_and_toolchains() {
        assert_eq!(parse_version("Python 3.12.3").as_deref(), Some("3.12.3"));
        assert_eq!(
            parse_version("go version go1.27.3 linux/amd64").as_deref(),
            Some("1.27.3")
        );
        assert_eq!(parse_version("v22.11.0").as_deref(), Some("22.11.0"));
        assert_eq!(
            parse_version("PHP 8.3.6 (cli) (built: …)").as_deref(),
            Some("8.3.6")
        );
        assert_eq!(short_toolchain("stable-x86_64-unknown-linux-gnu"), "stable");
        assert_eq!(
            short_toolchain("nightly-2024-05-01-x86_64-unknown-linux-gnu"),
            "nightly-2024-05-01"
        );
        assert_eq!(short_toolchain("1.82.0-aarch64-apple-darwin"), "1.82.0");
        assert!(version_key("3.13.1") > version_key("3.9.20"));
    }

    #[test]
    fn writes_and_refuses() {
        let base = std::env::temp_dir().join("owee_scaffold_test");
        let _ = std::fs::remove_dir_all(&base);
        let f = |p: &str, c: &str| NewFile {
            path: p.into(),
            content: c.into(),
            exec: false,
        };
        let dir = base.join("demo");
        let r = write_project(
            &dir,
            &[
                f("src/main.py", "print(1)"),
                f("assets/", ""),
                f("README.md", "# demo"),
            ],
        );
        assert!(r.is_ok(), "{r:?}");
        assert_eq!(
            std::fs::read_to_string(dir.join("src/main.py")).unwrap(),
            "print(1)"
        );
        assert!(dir.join("assets").is_dir());
        // not empty any more
        assert!(write_project(&dir, &[f("x", "")]).is_err());
        // escapes
        assert!(write_project(&base.join("b"), &[f("../evil", "")]).is_err());
        assert!(write_project(&base.join("c"), &[f("/etc/x", "")]).is_err());
        assert!(!base.join("b").exists());
        assert!(write_project(Path::new("rel/dir"), &[]).is_err());
        let _ = std::fs::remove_dir_all(&base);
    }

    #[tokio::test]
    #[ignore]
    async fn adhoc_containers() {
        println!("{:?}", container_tools().await);
        for (r, p) in [
            ("python", r"^\d+\.\d+-slim$"),
            ("node", r"^\d+-slim$"),
            ("golang", r"^\d+\.\d+$"),
            ("rust", r"^\d+\.\d+-slim$"),
            ("php", r"^\d+\.\d+-cli$"),
        ] {
            println!("{r}: {:?}", container_image_tags(r.into(), p.into()).await);
        }
    }

    #[tokio::test]
    #[ignore]
    async fn adhoc_detect() {
        for t in detect_toolchains().await {
            println!(
                "{} {:?} {:?}",
                t.lang,
                t.versions
                    .iter()
                    .map(|v| format!(
                        "{} [{}] {} venv={} active={}",
                        v.version, v.source, v.path, v.venv, v.active
                    ))
                    .collect::<Vec<_>>(),
                t.tools
            );
        }
    }
}

#[cfg(test)]
mod socket_adhoc {
    #[tokio::test]
    #[ignore]
    async fn repairs_socket() {
        println!("ensure -> {:?}", super::podman_socket_ensure().await);
    }
}
