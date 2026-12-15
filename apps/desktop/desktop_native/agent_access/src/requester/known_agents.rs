//! Known-agent table.
//!
//! Trust rule: an agent is named only from the verified code signature of the hop the walk chose
//! as the app: a valid Developer ID signer, with its team id and signing identifier both equal to
//! a row below. Process name, exe path, bundle name, argv and env are attacker-controlled and are
//! never consulted, and the shown name comes from this table, not from the process.
//!
//! Adding an agent requires a confirmed team id and signing identifier, read from a real signed
//! build (`codesign -dv`). Never guess them.

use super::{SignerInfo, SignerKind};

/// Ids match the ids in `models/agent-client-setup.ts` (`apps/desktop/src/autofill`). Keep the two
/// in step: the renderer picks the logo by id.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KnownAgent {
    pub id: String,
    pub name: String,
}

struct Row {
    id: &'static str,
    name: &'static str,
    team_id: &'static str,
    /// Any one of these, compared exactly.
    identifiers: &'static [&'static str],
}

const TABLE: &[Row] = &[
    Row {
        id: "claude-code",
        name: "Claude Code",
        team_id: "Q6L2SF6YDW",
        identifiers: &["com.anthropic.claude-code"],
    },
    Row {
        id: "codex",
        name: "Codex",
        team_id: "2DC432GLL2",
        // The desktop app, and the CLI binary signed as `codex`.
        identifiers: &["com.openai.codex", "codex"],
    },
];

/// Exact equality on kind, validity, team id and signing identifier; macOS only.
pub(crate) fn match_agent(info: Option<&SignerInfo>) -> Option<KnownAgent> {
    if !cfg!(target_os = "macos") {
        return None;
    }
    let info = info?;
    let signer = &info.signer;
    if signer.kind != SignerKind::DeveloperId || !signer.valid {
        return None;
    }
    let (team, identifier) = (signer.id.as_deref()?, info.identifier.as_deref()?);
    TABLE
        .iter()
        .find(|row| row.team_id == team && row.identifiers.contains(&identifier))
        .map(|row| KnownAgent {
            id: row.id.to_string(),
            name: row.name.to_string(),
        })
}

#[cfg(test)]
mod tests {
    use super::TABLE;

    /// The ids must match the ids in `apps/desktop/src/autofill/models/agent-client-setup.ts`.
    #[test]
    fn table_ids_match_the_client_setup_ids() {
        let ids: Vec<&str> = TABLE.iter().map(|r| r.id).collect();
        assert_eq!(ids, ["claude-code", "codex"]);
    }
}
