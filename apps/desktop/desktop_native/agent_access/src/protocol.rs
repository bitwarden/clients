//! Local wire protocol: one JSON line in, one out, then the connection closes.
//!
//! Payloads mirror Agent Access §5 (`ap_client::CredentialQuery` / `CredentialData`), so a local
//! request can be forwarded over AAP unchanged. Only Noise, pairing and the relay are absent.
//!
//! ```text
//! -> {"v":1,"type":"credential-request","requestId":"r1","query":{"domain":"github.com"},"purpose":{"command":"gh pr list","env":{"GH_TOKEN":"password"}}}
//! <- {"v":1,"type":"credential-response","requestId":"r1","status":"approved","credential":{...}}
//!
//! -> {"v":1,"type":"operation","requestId":"r2","op":"status","args":{}}
//! <- {"v":1,"type":"operation-response","requestId":"r2","status":"approved","result":"{...}"}
//! ```

use std::{collections::BTreeMap, fmt};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

pub const PROTOCOL_VERSION: u32 = 1;

/// Bounds a request line so a client cannot make the agent buffer without limit.
pub const MAX_REQUEST_LEN: usize = 64 * 1024;

/// Bounds an operation result. A larger one is answered with `Status::Error` and no result,
/// because cutting JSON text short would leave the client with something it cannot parse and
/// `Approved` would hide that the result was lost.
pub const MAX_RESULT_LEN: usize = 256 * 1024;

/// Longest operation name; they are short snake_case identifiers.
const MAX_OP_LEN: usize = 64;

/// The operations this build accepts. The desktop app maps each to a handler; the transport only
/// checks the name, never the arguments.
pub const OPERATIONS: &[&str] = &[
    "status",
    "lock",
    "sync",
    "unlock",
    "list",
    "get",
    "generate",
    "create_folder",
    "edit_folder",
    "create_item",
    "edit_item",
    "delete",
    "restore",
    "move",
    "edit_item_collections",
    "list_send",
    "get_send",
    "create_text_send",
    "edit_send",
    "remove_send_password",
    "delete_send",
];

/// What a desktop app answers to a request it cannot parse, which includes a request kind that
/// only a newer app knows.
pub const MALFORMED: &str = "malformed request";

/// A login's password and code go only into the environment of a command that `bw-access run`
/// starts and scrubs. A request that names no variable to set would hand them to the requester.
pub const RUN_ONLY: &str =
    "a login can only be used through bw-access run: the request must name the environment variables to set";

#[derive(Debug, Deserialize)]
pub struct Envelope {
    pub v: u32,
    #[serde(flatten)]
    pub request: Request,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(tag = "type", rename_all = "kebab-case")]
pub enum Request {
    CredentialRequest {
        #[serde(rename = "requestId")]
        request_id: String,
        query: CredentialQuery,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        purpose: Option<Purpose>,
    },
    /// A vault operation by name. The desktop app validates `args` for that operation.
    Operation {
        #[serde(rename = "requestId")]
        request_id: String,
        op: String,
        #[serde(default)]
        args: Arguments,
    },
}

impl Request {
    pub fn request_id(&self) -> &str {
        match self {
            Self::CredentialRequest { request_id, .. } | Self::Operation { request_id, .. } => {
                request_id
            }
        }
    }
}

/// The arguments object of an operation. It can hold values a model supplied (a new password,
/// say), so `Debug` shows the keys only.
#[derive(Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Arguments(Map<String, Value>);

impl Arguments {
    pub fn into_map(self) -> Map<String, Value> {
        self.0
    }
}

impl From<Map<String, Value>> for Arguments {
    fn from(map: Map<String, Value>) -> Self {
        Self(map)
    }
}

impl fmt::Debug for Arguments {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_list().entries(self.0.keys()).finish()
    }
}

/// Wire-identical to `ap_client::CredentialQuery`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CredentialQuery {
    Domain(String),
    Id(String),
    Search(String),
}

impl CredentialQuery {
    fn value(&self) -> &str {
        match self {
            Self::Domain(value) | Self::Id(value) | Self::Search(value) => value,
        }
    }
}

/// Client-reported; shown to the user and only ever used to release less, never for trust. A
/// credential request must carry one with at least one `env` entry.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Purpose {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub command: Option<String>,
    /// Environment variable → credential field, as `bw-access run --env` will set them.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub env: BTreeMap<String, String>,
    /// The login fields the client will use (`username`, `password`, `totp`). The desktop app
    /// releases only these, so a client can narrow what it gets but never widen it. Empty means
    /// every field.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub fields: Vec<String>,
}

/// Wire-identical to `ap_client::CredentialData`; `notes` is never sent locally.
#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CredentialData {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub username: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub password: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub totp: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub uri: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub credential_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub domain: Option<String>,
}

impl fmt::Debug for CredentialData {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("CredentialData")
            .field("credential_id", &self.credential_id)
            .field("domain", &self.domain)
            .field("username", &"<redacted>")
            .field("password", &"<redacted>")
            .field("totp", &"<redacted>")
            .finish()
    }
}

/// The structured outcome AAP §5.4 leaves open; sent on every response.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Status {
    Approved,
    Denied,
    NotFound,
    Locked,
    Timeout,
    Error,
    /// The user turned off what this operation needs in the desktop app's settings.
    Disabled,
    /// The requester may not receive what it asked for, whatever the user says: a login's secrets
    /// go only to the `bw-access` shipped with the desktop app, for `run`.
    Refused,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "kebab-case")]
pub enum Response {
    CredentialResponse {
        #[serde(rename = "requestId")]
        request_id: String,
        status: Status,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        credential: Option<CredentialData>,
        /// Never contains vault data.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        error: Option<String>,
    },
    OperationResponse {
        #[serde(rename = "requestId")]
        request_id: String,
        status: Status,
        /// JSON text of at most [`MAX_RESULT_LEN`] bytes. Never carries a secret value.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        result: Option<String>,
        /// Never contains vault data.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        error: Option<String>,
    },
    /// The request could not be parsed, so its kind and id are unknown.
    Error { status: Status, error: String },
}

#[derive(Serialize)]
pub(crate) struct Versioned<'a> {
    pub v: u32,
    #[serde(flatten)]
    pub response: &'a Response,
}

/// Errors are fixed strings so nothing from the request is echoed back.
pub(crate) fn parse_request(line: &str) -> Result<Request, &'static str> {
    #[derive(Deserialize)]
    struct Version {
        v: u32,
    }

    let Version { v } = serde_json::from_str(line).map_err(|_| MALFORMED)?;
    if v != PROTOCOL_VERSION {
        return Err("unsupported protocol version; expected v1");
    }

    let Envelope { request, .. } = serde_json::from_str(line).map_err(|_| MALFORMED)?;
    match &request {
        Request::CredentialRequest { query, purpose, .. } => {
            if query.value().trim().is_empty() {
                return Err("the query must not be empty");
            }
            if purpose
                .as_ref()
                .is_none_or(|purpose| purpose.env.is_empty())
            {
                return Err(RUN_ONLY);
            }
        }
        Request::Operation { op, .. } => {
            let well_formed = !op.is_empty()
                && op.len() <= MAX_OP_LEN
                && op
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_');
            if !well_formed {
                return Err("invalid operation name");
            }
            if !OPERATIONS.contains(&op.as_str()) {
                return Err("unknown operation");
            }
        }
    }
    Ok(request)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parses_credential_request() {
        let raw = r#"{"v":1,"type":"credential-request","requestId":"r1","query":{"domain":"github.com"}}"#;

        let envelope: Envelope = serde_json::from_str(raw).unwrap();

        assert_eq!(envelope.v, PROTOCOL_VERSION);
        let Request::CredentialRequest {
            request_id, query, ..
        } = envelope.request
        else {
            panic!("expected a credential request");
        };
        assert_eq!(request_id, "r1");
        assert_eq!(query, CredentialQuery::Domain("github.com".into()));
    }

    #[test]
    fn test_query_matches_aap_external_tagging() {
        // AAP §5.1 serializes CredentialQuery externally tagged.
        for (query, json) in [
            (
                CredentialQuery::Domain("a.com".into()),
                r#"{"domain":"a.com"}"#,
            ),
            (CredentialQuery::Id("1".into()), r#"{"id":"1"}"#),
            (CredentialQuery::Search("x".into()), r#"{"search":"x"}"#),
        ] {
            assert_eq!(serde_json::to_string(&query).unwrap(), json);
        }
    }

    #[test]
    fn test_parses_purpose() {
        let raw = r#"{"v":1,"type":"credential-request","requestId":"r1","query":{"id":"x"},"purpose":{"command":"gh pr create","env":{"GH_TOKEN":"password"},"fields":["password"]}}"#;

        let Request::CredentialRequest { purpose, .. } = parse_request(raw).unwrap() else {
            panic!("expected a credential request");
        };

        let purpose = purpose.unwrap();
        assert_eq!(purpose.command.as_deref(), Some("gh pr create"));
        assert_eq!(
            purpose.env.get("GH_TOKEN").map(String::as_str),
            Some("password")
        );
        assert_eq!(purpose.fields, ["password"]);
    }

    #[test]
    fn test_rejects_bad_requests_with_fixed_messages() {
        for (raw, error) in [
            ("not json", "malformed request"),
            (
                r#"{"v":2,"type":"future"}"#,
                "unsupported protocol version; expected v1",
            ),
            (
                r#"{"v":1,"type":"nope","requestId":"r"}"#,
                "malformed request",
            ),
            (
                r#"{"v":1,"type":"credential-request","requestId":"r","query":{"domain":" "}}"#,
                "the query must not be empty",
            ),
        ] {
            assert_eq!(parse_request(raw).unwrap_err(), error, "for {raw}");
        }
    }

    #[test]
    fn test_a_credential_request_must_name_a_variable_to_set() {
        for purpose in [
            "",
            r#","purpose":{}"#,
            r#","purpose":{"command":"gh","fields":["password"]}"#,
            r#","purpose":{"env":{}}"#,
        ] {
            let raw = format!(
                r#"{{"v":1,"type":"credential-request","requestId":"r","query":{{"id":"x"}}{purpose}}}"#
            );

            assert_eq!(parse_request(&raw).unwrap_err(), RUN_ONLY, "for {raw}");
        }
    }

    #[test]
    fn test_parses_operation() {
        let raw = r#"{"v":1,"type":"operation","requestId":"r1","op":"status","args":{"a":1}}"#;

        let Request::Operation {
            request_id,
            op,
            args,
        } = parse_request(raw).unwrap()
        else {
            panic!("expected an operation");
        };

        assert_eq!((request_id.as_str(), op.as_str()), ("r1", "status"));
        assert_eq!(args.into_map()["a"], 1);
    }

    #[test]
    fn test_operation_args_default_to_empty() {
        let raw = r#"{"v":1,"type":"operation","requestId":"r1","op":"status"}"#;

        let Request::Operation { args, .. } = parse_request(raw).unwrap() else {
            panic!("expected an operation");
        };

        assert!(args.into_map().is_empty());
    }

    #[test]
    fn test_rejects_bad_operations_with_fixed_messages() {
        let long = "a".repeat(65);
        for (op, error) in [
            ("\"\"", "invalid operation name"),
            ("\"Status\"", "invalid operation name"),
            ("\"sta tus\"", "invalid operation name"),
            ("\"status\\u0000\"", "invalid operation name"),
            (&format!("\"{long}\""), "invalid operation name"),
            ("\"rm_rf\"", "unknown operation"),
        ] {
            let raw = format!(r#"{{"v":1,"type":"operation","requestId":"r","op":{op}}}"#);

            assert_eq!(parse_request(&raw).unwrap_err(), error, "for {raw}");
        }
        for raw in [
            r#"{"v":1,"type":"operation","requestId":"r","op":"status","args":[]}"#,
            r#"{"v":1,"type":"operation","requestId":"r","op":"status","args":"x"}"#,
            r#"{"v":1,"type":"operation","requestId":"r","op":7}"#,
            r#"{"v":1,"type":"operation","op":"status"}"#,
        ] {
            assert_eq!(parse_request(raw).unwrap_err(), MALFORMED, "for {raw}");
        }
    }

    #[test]
    fn test_every_listed_operation_has_a_valid_name() {
        for op in OPERATIONS {
            let raw = format!(r#"{{"v":1,"type":"operation","requestId":"r","op":"{op}"}}"#);

            assert!(parse_request(&raw).is_ok(), "{op}");
        }
    }

    #[test]
    fn test_operation_response_serialization() {
        let response = Response::OperationResponse {
            request_id: "r1".into(),
            status: Status::Disabled,
            result: None,
            error: None,
        };
        let json = serde_json::to_string(&Versioned {
            v: PROTOCOL_VERSION,
            response: &response,
        })
        .unwrap();
        assert_eq!(
            json,
            r#"{"v":1,"type":"operation-response","requestId":"r1","status":"disabled"}"#
        );

        let response = Response::OperationResponse {
            request_id: "r1".into(),
            status: Status::Approved,
            result: Some(r#"{"locked":false}"#.into()),
            error: None,
        };
        let json = serde_json::to_string(&Versioned {
            v: PROTOCOL_VERSION,
            response: &response,
        })
        .unwrap();
        assert_eq!(
            json,
            r#"{"v":1,"type":"operation-response","requestId":"r1","status":"approved","result":"{\"locked\":false}"}"#
        );
    }

    #[test]
    fn test_ignores_unknown_fields() {
        let raw = r#"{"v":1,"type":"credential-request","requestId":"r","query":{"domain":"a.com"},"purpose":{"env":{"A":"password"}},"x":1,"client":"y"}"#;

        assert!(parse_request(raw).is_ok());
    }

    #[test]
    fn test_response_carries_version_and_status() {
        let response = Response::CredentialResponse {
            request_id: "r1".into(),
            status: Status::Denied,
            credential: None,
            error: None,
        };

        let json = serde_json::to_string(&Versioned {
            v: PROTOCOL_VERSION,
            response: &response,
        })
        .unwrap();

        assert_eq!(
            json,
            r#"{"v":1,"type":"credential-response","requestId":"r1","status":"denied"}"#
        );
    }

    #[test]
    fn test_arguments_debug_shows_keys_only() {
        let raw = r#"{"v":1,"type":"operation","requestId":"r","op":"status","args":{"password":"hunter2"}}"#;

        let request = parse_request(raw).unwrap();

        let debug = format!("{request:?}");
        assert!(
            debug.contains("password") && !debug.contains("hunter2"),
            "{debug}"
        );
    }

    #[test]
    fn test_debug_redacts_secrets() {
        let credential = CredentialData {
            password: Some("hunter2".into()),
            ..Default::default()
        };

        assert!(!format!("{credential:?}").contains("hunter2"));
    }
}
