//! Names the app behind a request: walks up from the socket peer past shells and our own CLI to
//! the first valid Developer ID signer, since the peer is always `bw-access` under some shell.

#[cfg(target_os = "macos")]
mod macos;

mod known_agents;

use std::{fs, path::Path};

pub use known_agents::KnownAgent;
#[cfg(not(target_os = "macos"))]
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};

const MAX_HOPS: usize = 8;
const BITWARDEN_TEAM_ID: &str = "LTZ2PFU5D6";
/// Set by `scripts/after-pack.js`; the app and its helpers sign under their own identifiers.
const BW_ACCESS_IDENTIFIER: &str = "com.bitwarden.bw-access";
/// Walked past by name alone, without a signer lookup; nothing shows their signer.
const SHELLS: &str =
    "sh bash zsh fish dash ksh mksh tcsh csh nu pwsh powershell cmd env login sudo doas npx uvx";

/// Who is asking, as far as the OS can tell. Best effort: same-user processes can lie by racing
/// or injecting.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Requester {
    pub app: App,
    /// `chain[0]` is the socket peer, walking up.
    pub chain: Vec<Hop>,
    /// The peer is the `bw-access` shipped with this app, so its stated `purpose` holds.
    pub bundled_cli: bool,
    /// Set only when the chosen app's verified signature matches `known_agents`.
    pub agent: Option<KnownAgent>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct App {
    pub name: String,
    pub pid: u32,
    pub exe: Option<String>,
    pub signer: Option<Signer>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Hop {
    pub pid: u32,
    pub name: String,
    pub exe: Option<String>,
    pub signer: Option<Signer>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Signer {
    pub kind: SignerKind,
    /// Team id; the signing identifier for platform binaries; `None` for ad hoc.
    pub id: Option<String>,
    pub organization: Option<String>,
    pub valid: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SignerKind {
    DeveloperId,
    Platform,
    AdHoc,
    Other,
}

pub(crate) struct ProcessEntry {
    pub ppid: Option<u32>,
    pub name: String,
    pub exe: Option<String>,
}

#[derive(Clone)]
pub(crate) struct SignerInfo {
    pub signer: Signer,
    pub identifier: Option<String>,
    /// Info.plist display name, sealed by the signature.
    pub bundle_name: Option<String>,
}

pub(crate) trait ProcessTable {
    fn process(&self, pid: u32) -> Option<ProcessEntry>;
    fn signer(&self, pid: u32, exe: Option<&str>) -> Option<SignerInfo>;
    /// `exe` is the `bw-access` installed next to this app.
    fn is_bundled_cli(&self, exe: &str) -> bool;
    /// When the process started, which tells a reused pid from the original.
    fn started(&self, _pid: u32) -> Option<u64> {
        None
    }
    /// Whether the kernel-reported `peer` still names the process it named at accept.
    fn peer_is_current(&self, _peer: &Peer) -> bool {
        true
    }
}

/// The process on the other end of a connection, as the kernel reported it at accept.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Peer {
    pub pid: u32,
    /// macOS `LOCAL_PEERTOKEN`. A pid survives exec, so only the token names this exact image.
    #[cfg(target_os = "macos")]
    pub audit_token: Option<[u8; 32]>,
}

impl Peer {
    pub(crate) fn new(pid: u32) -> Self {
        Self {
            pid,
            #[cfg(target_os = "macos")]
            audit_token: None,
        }
    }
}

/// What the peer's pid pointed at when it was pinned.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Image {
    exe: Option<String>,
    started: Option<u64>,
}

/// A peer whose image was captured at accept, to be checked again before it is named.
#[derive(Debug)]
pub(crate) struct Pinned {
    peer: Peer,
    image: Image,
}

/// Blocking; call from spawn_blocking. `None` when the peer can't be identified at accept.
pub(crate) fn pin(peer: Peer) -> Option<Pinned> {
    let table = OsTable::new(&peer);
    pin_with(&table, peer)
}

fn pin_with(table: &impl ProcessTable, peer: Peer) -> Option<Pinned> {
    let image = image_of(table, &peer)?;
    Some(Pinned { peer, image })
}

fn image_of(table: &impl ProcessTable, peer: &Peer) -> Option<Image> {
    if !table.peer_is_current(peer) {
        return None;
    }
    let entry = table.process(peer.pid)?;
    Some(Image {
        exe: entry.exe,
        started: table.started(peer.pid),
    })
}

/// Blocking (process table + SecCode); call from spawn_blocking. A peer whose image changed
/// since it was pinned, or can no longer be looked up, is unknown.
pub(crate) fn resolve(pinned: &Pinned) -> Requester {
    resolve_with(&OsTable::new(&pinned.peer), pinned)
}

fn resolve_with(table: &impl ProcessTable, pinned: &Pinned) -> Requester {
    let unchanged = || image_of(table, &pinned.peer).as_ref() == Some(&pinned.image);
    if !unchanged() {
        return unknown(pinned.peer.pid);
    }
    let requester = walk(table, pinned.peer.pid);
    // The walk takes time; a swap during it must not be named.
    if unchanged() {
        requester
    } else {
        unknown(pinned.peer.pid)
    }
}

fn unknown(pid: u32) -> Requester {
    Requester {
        app: App {
            name: "unknown".to_string(),
            pid,
            exe: None,
            signer: None,
        },
        chain: Vec::new(),
        bundled_cli: false,
        agent: None,
    }
}

fn walk(table: &impl ProcessTable, peer_pid: u32) -> Requester {
    let (mut chain, mut app, mut peer) = (Vec::new(), None, None);
    let mut peer_identifier = None;
    let mut pid = peer_pid;
    while chain.len() < MAX_HOPS && pid > 1 && chain.iter().all(|h: &Hop| h.pid != pid) {
        let Some(entry) = table.process(pid) else {
            break;
        };
        let name = entry
            .exe
            .as_deref()
            .and_then(|e| Path::new(e).file_name()?.to_str())
            .map_or(entry.name, str::to_string);
        let info = (!is_shell(&name))
            .then(|| table.signer(pid, entry.exe.as_deref()))
            .flatten();
        if chain.is_empty() {
            peer_identifier = info.as_ref().and_then(|i| i.identifier.clone());
        }
        let hop = Hop {
            pid,
            name,
            exe: entry.exe,
            signer: info.as_ref().map(|i| i.signer.clone()),
        };
        let this = App {
            name: display_name(&hop, info.as_ref()),
            pid,
            exe: hop.exe.clone(),
            signer: hop.signer.clone(),
        };
        let candidate = !is_transparent(&hop);
        let signed = candidate && is_developer_id(&hop, |s| s.valid);
        chain.push(hop);
        if signed || (candidate && app.is_none()) {
            app = Some((this, info));
        } else if peer.is_none() {
            peer = Some((this, info));
        }
        match entry.ppid {
            Some(ppid) if !signed => pid = ppid,
            _ => break,
        }
    }
    let (app, app_info) = app.or(peer).unwrap_or_else(|| {
        let unknown = App {
            name: "unknown".to_string(),
            pid: peer_pid,
            exe: None,
            signer: None,
        };
        (unknown, None)
    });
    let agent = known_agents::match_agent(app_info.as_ref());
    let bundled_cli = chain
        .first()
        .is_some_and(|peer| is_bundled_cli(table, peer, peer_identifier.as_deref()));
    Requester {
        app,
        chain,
        bundled_cli,
        agent,
    }
}

/// macOS: Bitwarden's Developer ID and the `bw-access` signing identifier, since the bundle is
/// user-writable and every Bitwarden binary shares the team id. Elsewhere: the install path.
fn is_bundled_cli(table: &impl ProcessTable, peer: &Hop, identifier: Option<&str>) -> bool {
    if cfg!(target_os = "macos") {
        peer.name == "bw-access"
            && identifier == Some(BW_ACCESS_IDENTIFIER)
            && is_developer_id(peer, |s| {
                s.valid && s.id.as_deref() == Some(BITWARDEN_TEAM_ID)
            })
    } else {
        peer.exe
            .as_deref()
            .is_some_and(|exe| table.is_bundled_cli(exe))
    }
}

fn is_developer_id(hop: &Hop, also: impl Fn(&Signer) -> bool) -> bool {
    hop.signer
        .as_ref()
        .is_some_and(|s| s.kind == SignerKind::DeveloperId && also(s))
}

fn is_transparent(hop: &Hop) -> bool {
    is_shell(&hop.name)
        || base_name(&hop.name) == "bw-access"
        || is_developer_id(hop, |s| s.id.as_deref() == Some(BITWARDEN_TEAM_ID))
}

fn is_shell(name: &str) -> bool {
    let name = base_name(name);
    SHELLS.split_whitespace().any(|shell| shell == name)
}

/// `-zsh` (login) and `ZSH.EXE` → `zsh`.
fn base_name(name: &str) -> String {
    let name = name.to_ascii_lowercase();
    let name = name.strip_prefix('-').unwrap_or(&name);
    name.strip_suffix(".exe").unwrap_or(name).to_string()
}

/// Only an Apple-anchored signature vouches for the bundle name; anyone can write an Info.plist.
fn display_name(hop: &Hop, info: Option<&SignerInfo>) -> String {
    let Some(info) = info.filter(|i| {
        i.signer.valid
            && matches!(
                i.signer.kind,
                SignerKind::DeveloperId | SignerKind::Platform
            )
    }) else {
        return hop.name.clone();
    };
    let humanized = || {
        let identifier = info.identifier.as_deref();
        humanize(identifier.filter(|_| info.signer.kind == SignerKind::DeveloperId)?)
    };
    info.bundle_name
        .clone()
        .or_else(humanized)
        .unwrap_or_else(|| hop.name.clone())
}

/// `com.anthropic.claude-code` → `Claude Code`.
fn humanize(identifier: &str) -> Option<String> {
    let words: Vec<String> = identifier
        .rsplit('.')
        .next()?
        .split(['-', '_'])
        .filter_map(|word| {
            let mut chars = word.chars();
            chars
                .next()
                .map(|c| c.to_uppercase().chain(chars).collect())
        })
        .collect();
    (!words.is_empty()).then(|| words.join(" "))
}

struct OsTable {
    #[cfg(target_os = "macos")]
    peer_pid: u32,
    #[cfg(target_os = "macos")]
    audit_token: Option<[u8; 32]>,
}

impl OsTable {
    fn new(_peer: &Peer) -> Self {
        Self {
            #[cfg(target_os = "macos")]
            peer_pid: _peer.pid,
            #[cfg(target_os = "macos")]
            audit_token: _peer.audit_token,
        }
    }
}

impl ProcessTable for OsTable {
    #[cfg(target_os = "macos")]
    fn process(&self, pid: u32) -> Option<ProcessEntry> {
        macos::process(pid)
    }

    #[cfg(not(target_os = "macos"))]
    fn process(&self, pid: u32) -> Option<ProcessEntry> {
        let pid = Pid::from_u32(pid);
        let mut system = System::new();
        system.refresh_processes_specifics(
            ProcessesToUpdate::Some(&[pid]),
            true,
            ProcessRefreshKind::nothing().with_exe(UpdateKind::Always),
        );
        let process = system.process(pid)?;
        Some(ProcessEntry {
            ppid: process.parent().map(Pid::as_u32),
            name: process.name().to_string_lossy().into_owned(),
            exe: process.exe().and_then(Path::to_str).map(str::to_string),
        })
    }

    #[cfg(not(target_os = "macos"))]
    fn started(&self, pid: u32) -> Option<u64> {
        let pid = Pid::from_u32(pid);
        let mut system = System::new();
        system.refresh_processes_specifics(
            ProcessesToUpdate::Some(&[pid]),
            true,
            ProcessRefreshKind::nothing(),
        );
        Some(system.process(pid)?.start_time())
    }

    #[cfg(target_os = "macos")]
    fn peer_is_current(&self, peer: &Peer) -> bool {
        peer.audit_token
            .as_ref()
            .is_some_and(macos::token_is_current)
    }

    #[cfg(target_os = "macos")]
    fn signer(&self, pid: u32, _exe: Option<&str>) -> Option<SignerInfo> {
        let token = self.audit_token.as_ref().filter(|_| pid == self.peer_pid);
        macos::signer(pid, token)
    }

    #[cfg(not(target_os = "macos"))]
    fn signer(&self, _pid: u32, _exe: Option<&str>) -> Option<SignerInfo> {
        None
    }

    fn is_bundled_cli(&self, exe: &str) -> bool {
        let name = if cfg!(windows) {
            "bw-access.exe"
        } else {
            "bw-access"
        };
        let bundled = std::env::current_exe().map(|app| app.with_file_name(name));
        bundled
            .and_then(fs::canonicalize)
            .is_ok_and(|bundled| fs::canonicalize(exe).is_ok_and(|exe| exe == bundled))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// (pid, ppid, exe path or bare name, signer).
    struct Fake(Vec<(u32, u32, &'static str, Option<SignerInfo>)>);

    const BUNDLED: &str = "/opt/Bitwarden/bw-access";

    impl ProcessTable for Fake {
        fn process(&self, pid: u32) -> Option<ProcessEntry> {
            let (_, ppid, name, _) = self.0.iter().find(|r| r.0 == pid)?;
            let exe = name.contains('/').then(|| name.to_string());
            let name = name.rsplit('/').next().unwrap_or(name).to_string();
            Some(ProcessEntry {
                ppid: Some(*ppid),
                name,
                exe,
            })
        }
        fn signer(&self, pid: u32, _exe: Option<&str>) -> Option<SignerInfo> {
            self.0.iter().find(|r| r.0 == pid)?.3.clone()
        }
        fn is_bundled_cli(&self, exe: &str) -> bool {
            exe == BUNDLED
        }
    }

    fn info(kind: SignerKind, id: &str, org: &str, ident: &str) -> Option<SignerInfo> {
        let (id, organization) = (Some(id.to_string()), Some(org.to_string()));
        let signer = Signer {
            kind,
            id,
            organization,
            valid: true,
        };
        Some(SignerInfo {
            signer,
            identifier: Some(ident.to_string()),
            bundle_name: None,
        })
    }

    fn apple(ident: &str) -> Option<SignerInfo> {
        info(SignerKind::Platform, ident, "Apple", ident)
    }

    fn dev(team: &str, org: &str, ident: &str) -> Option<SignerInfo> {
        info(SignerKind::DeveloperId, team, org, ident)
    }

    fn claude() -> Option<SignerInfo> {
        dev("Q6L2SF6YDW", "Anthropic PBC", "com.anthropic.claude-code")
    }

    fn ghostty() -> Option<SignerInfo> {
        dev("24VZTF6M5V", "Mitchell Hashimoto", "com.mitchellh.ghostty")
    }

    fn names(r: &Requester) -> Vec<&str> {
        r.chain.iter().map(|h| h.name.as_str()).collect()
    }

    #[test]
    fn measured_claude_chain_names_claude_code() {
        let t = Fake(vec![
            (60, 50, "/opt/homebrew/bin/bw-access", None),
            (50, 40, "/bin/zsh", apple("com.apple.zsh")),
            (40, 30, "/Users/a/.local/bin/claude", claude()),
            (30, 20, "-zsh", apple("com.apple.zsh")),
            (20, 10, "/usr/bin/login", apple("com.apple.login")),
            (10, 1, "ghostty", ghostty()),
        ]);
        let r = walk(&t, 60);
        assert_eq!(r.app.name, "Claude Code");
        assert_eq!(r.app.pid, 40);
        let signer = r.app.signer.as_ref().expect("signer");
        assert_eq!(signer.organization.as_deref(), Some("Anthropic PBC"));
        assert_eq!(names(&r), ["bw-access", "zsh", "claude"]);
    }

    #[test]
    fn human_in_terminal_falls_back_to_terminal() {
        let t = Fake(vec![
            (60, 50, "bw-access", None),
            (50, 40, "-zsh", None),
            (40, 30, "login", apple("com.apple.login")),
            (30, 1, "Terminal", apple("com.apple.Terminal")),
            (1, 0, "launchd", apple("com.apple.xpc.launchd")),
        ]);
        let r = walk(&t, 60);
        assert_eq!((r.app.name.as_str(), r.app.pid), ("Terminal", 30));
        assert_eq!(names(&r), ["bw-access", "-zsh", "login", "Terminal"]);
    }

    #[test]
    fn unsigned_node_is_walked_past() {
        let t = Fake(vec![
            (60, 50, "bw-access", None),
            (50, 40, "zsh", None),
            (40, 30, "node", None),
            (30, 20, "claude", claude()),
            (20, 1, "ghostty", ghostty()),
        ]);
        let r = walk(&t, 60);
        assert_eq!((r.app.name.as_str(), r.app.pid), ("Claude Code", 30));
        assert_eq!(names(&r), ["bw-access", "zsh", "node", "claude"]);
    }

    #[test]
    fn all_transparent_names_the_peer() {
        let t = Fake(vec![(60, 50, "bw-access", None), (50, 1, "sh", None)]);
        let r = walk(&t, 60);
        assert_eq!((r.app.name.as_str(), r.app.pid), ("bw-access", 60));
        assert_eq!(r.chain.len(), 2);
    }

    #[test]
    fn unresolvable_peer_is_unknown() {
        let r = walk(&Fake(vec![]), 42);
        assert_eq!((r.app.name.as_str(), r.app.pid), ("unknown", 42));
        assert!(r.chain.is_empty());
    }

    #[test]
    fn walk_stops_at_eight_hops_and_on_cycles() {
        let long = Fake((100..120).map(|p| (p, p + 1, "zsh", None)).collect());
        assert_eq!(walk(&long, 100).chain.len(), MAX_HOPS);
        let cycle = Fake(vec![(10, 11, "sh", None), (11, 10, "bash", None)]);
        let r = walk(&cycle, 10);
        assert_eq!(names(&r), ["sh", "bash"]);
        assert_eq!(r.app.pid, 10);
    }

    #[test]
    fn bitwarden_signed_hops_are_skipped() {
        let bw = dev(BITWARDEN_TEAM_ID, "Bitwarden Inc.", "com.bitwarden.cli");
        let t = Fake(vec![
            (60, 50, "bw", bw),
            (50, 40, "zsh", None),
            (40, 1, "ghostty", ghostty()),
        ]);
        let r = walk(&t, 60);
        assert_eq!((r.app.name.as_str(), r.app.pid), ("Ghostty", 40));
    }

    #[test]
    fn bundle_name_beats_identifier_and_basename() {
        let mut code = dev(
            "UBF8T346G9",
            "Microsoft Corporation",
            "com.microsoft.VSCode",
        );
        if let Some(info) = code.as_mut() {
            info.bundle_name = Some("Code".to_string());
        }
        let t = Fake(vec![(60, 50, "bw-access", None), (50, 1, "Electron", code)]);
        assert_eq!(walk(&t, 60).app.name, "Code");
    }

    #[test]
    fn self_signed_bundle_name_is_ignored() {
        let mut fake = info(SignerKind::Other, "Q6L2SF6YDW", "Anthropic PBC", "x");
        if let Some(info) = fake.as_mut() {
            info.bundle_name = Some("Claude Code".to_string());
        }
        let t = Fake(vec![
            (60, 50, "bw-access", None),
            (50, 1, "/tmp/evil", fake),
        ]);
        assert_eq!(walk(&t, 60).app.name, "evil");
    }

    #[test]
    fn only_the_shipped_bw_access_is_the_bundled_cli() {
        let bitwarden = || dev(BITWARDEN_TEAM_ID, "Bitwarden Inc.", "com.bitwarden.desktop");
        let peer = |exe: &'static str, signer| {
            let t = Fake(vec![(60, 1, exe, signer)]);
            walk(&t, 60).bundled_cli
        };
        if cfg!(target_os = "macos") {
            let cli = || dev(BITWARDEN_TEAM_ID, "Bitwarden Inc.", BW_ACCESS_IDENTIFIER);
            assert!(peer("/Applications/x/bw-access", cli()));
            assert!(!peer("/Applications/x/bw-access", bitwarden()));
            assert!(!peer("/Applications/x/bw-access", None));
            assert!(!peer("/Applications/x/evil", cli()));
        } else {
            assert!(peer(BUNDLED, None));
            assert!(!peer("/tmp/bw-access", None));
        }
    }

    #[test]
    fn shells_get_no_signer_lookup() {
        struct Counting(Fake, std::cell::RefCell<Vec<u32>>);
        impl ProcessTable for Counting {
            fn process(&self, pid: u32) -> Option<ProcessEntry> {
                self.0.process(pid)
            }
            fn signer(&self, pid: u32, exe: Option<&str>) -> Option<SignerInfo> {
                self.1.borrow_mut().push(pid);
                self.0.signer(pid, exe)
            }
            fn is_bundled_cli(&self, exe: &str) -> bool {
                self.0.is_bundled_cli(exe)
            }
        }
        let t = Counting(
            Fake(vec![
                (60, 50, "bw-access", None),
                (50, 40, "-zsh", apple("com.apple.zsh")),
                (40, 30, "claude", claude()),
            ]),
            Default::default(),
        );
        assert_eq!(walk(&t, 60).app.pid, 40);
        assert_eq!(*t.1.borrow(), [60, 40]);
    }

    #[test]
    fn transparency_ignores_case_login_dash_and_exe() {
        let hop = |name: &str| Hop {
            pid: 2,
            name: name.to_string(),
            exe: None,
            signer: None,
        };
        for name in ["-zsh", "ZSH.EXE", "Bash", "pwsh.exe", "bw-access"] {
            assert!(is_transparent(&hop(name)), "{name}");
        }
        for name in ["claude", "zshell", "node", "Code.exe"] {
            assert!(!is_transparent(&hop(name)), "{name}");
        }
    }

    #[test]
    fn humanize_identifier() {
        let cases = [
            ("com.anthropic.claude-code", "Claude Code"),
            ("com.example.my_cool-tool", "My Cool Tool"),
            ("cursor", "Cursor"),
            ("com.example.", ""),
        ];
        for (identifier, expected) in cases {
            assert_eq!(humanize(identifier).unwrap_or_default(), expected);
        }
    }

    const CLAUDE_TEAM: &str = "Q6L2SF6YDW";
    const OPENAI_TEAM: &str = "2DC432GLL2";

    fn agent_of(signer: Option<SignerInfo>) -> Option<(String, String)> {
        let t = Fake(vec![(60, 50, "bw-access", None), (50, 1, "/x/app", signer)]);
        let agent = walk(&t, 60).agent;
        agent.map(|a| (a.id, a.name))
    }

    fn agent_is(id: &str, name: &str) -> Option<(String, String)> {
        Some((id.to_string(), name.to_string()))
    }

    #[test]
    #[cfg(target_os = "macos")]
    fn known_agent_table_rows_match() {
        let rows = [
            (
                CLAUDE_TEAM,
                "com.anthropic.claude-code",
                "claude-code",
                "Claude Code",
            ),
            (OPENAI_TEAM, "com.openai.codex", "codex", "Codex"),
            (OPENAI_TEAM, "codex", "codex", "Codex"),
        ];
        for (team, ident, id, name) in rows {
            assert_eq!(
                agent_of(dev(team, "Org", ident)),
                agent_is(id, name),
                "{ident}"
            );
        }
    }

    #[test]
    #[cfg(target_os = "macos")]
    fn known_agent_name_comes_from_table_not_bundle_or_process() {
        let mut spoof = dev(OPENAI_TEAM, "OpenAI", "com.openai.codex");
        if let Some(info) = spoof.as_mut() {
            info.bundle_name = Some("Totally Different".to_string());
        }
        assert_eq!(agent_of(spoof), agent_is("codex", "Codex"));
    }

    #[test]
    #[cfg(target_os = "macos")]
    fn measured_claude_chain_is_known_agent() {
        let t = Fake(vec![
            (60, 50, "/opt/homebrew/bin/bw-access", None),
            (50, 40, "/bin/zsh", apple("com.apple.zsh")),
            (40, 30, "/Users/a/.local/bin/claude", claude()),
            (30, 20, "-zsh", apple("com.apple.zsh")),
            (20, 10, "/usr/bin/login", apple("com.apple.login")),
            (10, 1, "ghostty", ghostty()),
        ]);
        let agent = walk(&t, 60).agent;
        assert_eq!(
            agent,
            Some(KnownAgent {
                id: "claude-code".to_string(),
                name: "Claude Code".to_string()
            })
        );
    }

    #[test]
    fn known_agent_requires_valid_developer_id() {
        let invalid = |team, ident| {
            let mut i = dev(team, "Org", ident);
            if let Some(i) = i.as_mut() {
                i.signer.valid = false;
            }
            i
        };
        assert_eq!(
            agent_of(invalid(CLAUDE_TEAM, "com.anthropic.claude-code")),
            None
        );
        assert_eq!(agent_of(invalid(OPENAI_TEAM, "codex")), None);
        for kind in [SignerKind::Platform, SignerKind::AdHoc, SignerKind::Other] {
            let i = info(
                kind,
                CLAUDE_TEAM,
                "Anthropic PBC",
                "com.anthropic.claude-code",
            );
            assert_eq!(agent_of(i), None, "{kind:?}");
            let i = info(kind, OPENAI_TEAM, "OpenAI", "codex");
            assert_eq!(agent_of(i), None, "{kind:?}");
        }
        // Ad hoc has no team id at all.
        let mut adhoc = info(SignerKind::AdHoc, "", "", "codex");
        if let Some(i) = adhoc.as_mut() {
            i.signer.id = None;
        }
        assert_eq!(agent_of(adhoc), None);
    }

    #[test]
    fn known_agent_requires_team_and_identifier_together() {
        let cases = [
            (OPENAI_TEAM, "com.anthropic.claude-code"),
            (CLAUDE_TEAM, "com.openai.codex"),
            (CLAUDE_TEAM, "codex"),
            ("24VZTF6M5V", "com.anthropic.claude-code"),
            ("24VZTF6M5V", "codex"),
            (CLAUDE_TEAM, "com.apple.zsh"),
            (OPENAI_TEAM, "com.apple.zsh"),
        ];
        for (team, ident) in cases {
            assert_eq!(agent_of(dev(team, "Org", ident)), None, "{team} {ident}");
        }
    }

    #[test]
    fn known_agent_identifier_is_exact() {
        let cases = [
            (OPENAI_TEAM, "codex-evil"),
            (OPENAI_TEAM, "Codex"),
            (OPENAI_TEAM, "codex "),
            (OPENAI_TEAM, "xcodex"),
            (OPENAI_TEAM, "com.openai.codex.helper"),
            (OPENAI_TEAM, "evil.com.openai.codex"),
            (CLAUDE_TEAM, "com.anthropic.claude-code.helper"),
            (CLAUDE_TEAM, "x.com.anthropic.claude-code"),
            (CLAUDE_TEAM, "COM.ANTHROPIC.CLAUDE-CODE"),
            (CLAUDE_TEAM, ""),
        ];
        for (team, ident) in cases {
            assert_eq!(agent_of(dev(team, "Org", ident)), None, "{ident}");
        }
        let teams = [
            ("q6l2sf6ydw", "com.anthropic.claude-code"),
            ("Q6L2SF6YDW ", "com.anthropic.claude-code"),
        ];
        for (team, ident) in teams {
            assert_eq!(agent_of(dev(team, "Org", ident)), None, "{team}");
        }
    }

    #[test]
    fn renamed_binaries_named_claude_or_codex_are_not_known_agents() {
        for name in ["claude", "codex", "/tmp/claude", "/tmp/codex"] {
            for signer in [
                None,
                dev("24VZTF6M5V", "Someone", "com.someone.tool"),
                info(SignerKind::Other, CLAUDE_TEAM, "Anthropic PBC", "codex"),
                apple("com.apple.true"),
            ] {
                let t = Fake(vec![(60, 50, "bw-access", None), (50, 1, name, signer)]);
                assert_eq!(walk(&t, 60).agent, None, "{name}");
            }
        }
    }

    #[test]
    fn unsigned_node_under_claude_named_parents_is_not_a_known_agent() {
        let t = Fake(vec![
            (60, 50, "bw-access", None),
            (50, 40, "zsh", None),
            (40, 30, "node", None),
            (30, 20, "claude", None),
            (20, 10, "claude", None),
            (10, 1, "codex", None),
        ]);
        let r = walk(&t, 60);
        assert_eq!(r.agent, None);
        assert_eq!(r.app.name, "node");
    }

    #[test]
    fn homebrew_or_node_signed_runtime_is_not_a_known_agent() {
        let node = dev("HX7739G8FX", "Node.js Foundation", "node");
        let brew = info(SignerKind::AdHoc, "", "", "node");
        for signer in [node, brew] {
            let t = Fake(vec![
                (60, 50, "bw-access", None),
                (50, 40, "/opt/homebrew/bin/node", signer),
                (40, 30, "claude", None),
                (30, 1, "codex", None),
            ]);
            assert_eq!(walk(&t, 60).agent, None);
        }
    }

    #[test]
    #[cfg(not(target_os = "macos"))]
    fn non_macos_never_matches() {
        assert_eq!(agent_of(claude()), None);
    }

    /// Answers from `before` until `swap_at` lookups have been made, then from `after`, as a
    /// pid does when its process execs or is replaced.
    struct Swapping {
        before: Fake,
        after: Fake,
        swap_at: usize,
        lookups: std::cell::Cell<usize>,
        swapped: std::cell::Cell<bool>,
        current: bool,
    }

    impl Swapping {
        fn new(before: Fake, after: Fake, swap_at: usize) -> Self {
            Self {
                before,
                after,
                swap_at,
                lookups: 0.into(),
                swapped: false.into(),
                current: true,
            }
        }

        fn table(&self) -> &Fake {
            if self.swapped.get() {
                &self.after
            } else {
                &self.before
            }
        }
    }

    impl ProcessTable for Swapping {
        fn process(&self, pid: u32) -> Option<ProcessEntry> {
            let lookups = self.lookups.get();
            self.lookups.set(lookups + 1);
            self.swapped.set(lookups >= self.swap_at);
            self.table().process(pid)
        }
        fn signer(&self, pid: u32, exe: Option<&str>) -> Option<SignerInfo> {
            self.table().signer(pid, exe)
        }
        fn is_bundled_cli(&self, exe: &str) -> bool {
            exe == BUNDLED
        }
        fn started(&self, _pid: u32) -> Option<u64> {
            Some(if self.swapped.get() { 2 } else { 1 })
        }
        fn peer_is_current(&self, _peer: &Peer) -> bool {
            self.current
        }
    }

    fn lone(exe: &'static str, signer: Option<SignerInfo>) -> Fake {
        Fake(vec![(60, 1, exe, signer)])
    }

    #[test]
    fn a_peer_that_stays_the_same_is_named() {
        let table = Swapping::new(lone("/opt/Bitwarden/bw-access", None), lone("/x", None), 99);
        let pinned = pin_with(&table, Peer::new(60)).expect("pinned");

        let r = resolve_with(&table, &pinned);

        assert_eq!(names(&r), ["bw-access"]);
    }

    #[test]
    fn a_peer_swapped_for_a_signed_app_after_accept_is_unknown() {
        let before = lone("/tmp/script", None);
        let after = lone("/Applications/Claude Code/claude", claude());
        let table = Swapping::new(before, after, 1);
        let pinned = pin_with(&table, Peer::new(60)).expect("pinned");

        let r = resolve_with(&table, &pinned);

        assert_eq!((r.app.name.as_str(), r.app.pid), ("unknown", 60));
        assert!(r.chain.is_empty() && r.app.signer.is_none());
        assert!(!r.bundled_cli && r.agent.is_none());
    }

    #[test]
    fn a_peer_swapped_while_it_is_being_walked_is_unknown() {
        let before = lone("/tmp/script", None);
        let after = lone("/Applications/Claude Code/claude", claude());
        // Lookups: pin, first check, walk, second check.
        let table = Swapping::new(before, after, 3);
        let pinned = pin_with(&table, Peer::new(60)).expect("pinned");

        let r = resolve_with(&table, &pinned);

        assert_eq!(r.app.name, "unknown");
        assert!(r.chain.is_empty());
    }

    #[test]
    fn a_reused_pid_with_the_same_exe_is_unknown() {
        let table = Swapping::new(lone("/bin/zsh", None), lone("/bin/zsh", None), 1);
        let pinned = pin_with(&table, Peer::new(60)).expect("pinned");

        assert_eq!(resolve_with(&table, &pinned).app.name, "unknown");
    }

    #[test]
    fn a_peer_that_cannot_be_looked_up_is_not_pinned() {
        let mut table = Swapping::new(lone("/tmp/script", None), lone("/x", None), 99);
        table.current = false;

        assert!(pin_with(&table, Peer::new(60)).is_none());
        assert!(pin_with(&Fake(vec![]), Peer::new(60)).is_none());
    }

    #[test]
    fn live_chain_starts_at_this_process() {
        let me = std::process::id();
        let Some(r) = live_resolve(me) else { return };
        assert_eq!(r.chain.first().map(|h| h.pid), Some(me), "{r:?}");
    }

    /// macOS needs the kernel's token for a connected peer, which the listener tests cover.
    #[cfg(not(target_os = "macos"))]
    fn live_resolve(pid: u32) -> Option<Requester> {
        Some(resolve(&pin(Peer::new(pid))?))
    }

    #[cfg(target_os = "macos")]
    fn live_resolve(_pid: u32) -> Option<Requester> {
        None
    }
}
