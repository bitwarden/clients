//! Agent access napi: starts the local listener and answers every routed request through one
//! Electron callback.

#[napi]
pub mod agent_access {
    use std::{collections::BTreeMap, sync::Arc, time::UNIX_EPOCH};

    use agent_access::{
        protocol, requester, AgentRequest as RoutedRequest, Answerer, BitwardenCredentialAgent,
        Outcome, RequestKind, Router,
    };
    use async_trait::async_trait;
    use napi::{bindgen_prelude::Promise, threadsafe_function::ThreadsafeFunction};
    use tracing::{error, warn};

    #[napi(object)]
    pub struct AgentRequest {
        pub kind: AgentRequestKind,
        pub requester: Requester,
        /// Epoch ms after which nobody waits for the answer.
        pub deadline: f64,
    }

    #[napi(discriminant = "type", discriminant_case = "camelCase")]
    pub enum AgentRequestKind {
        Credential {
            query: CredentialQuery,
            purpose: Option<Purpose>,
        },
        /// A vault operation. The renderer validates `args_json` for `op`.
        Operation { op: String, args_json: String },
    }

    /// Exactly one field is set, as on the wire.
    #[napi(object)]
    pub struct CredentialQuery {
        pub domain: Option<String>,
        pub id: Option<String>,
        pub search: Option<String>,
    }

    /// Client-reported. `fields` only narrows what is released; empty means every field.
    #[napi(object)]
    pub struct Purpose {
        pub command: Option<String>,
        pub env: BTreeMap<String, String>,
        pub fields: Vec<String>,
    }

    #[napi(object)]
    pub struct Requester {
        pub app: RequesterApp,
        /// From the socket peer upwards.
        pub chain: Vec<ProcessHop>,
        /// The peer is the `bw-access` shipped with this app.
        pub bundled_cli: bool,
        /// Set only when the app's verified signature matches a known agent (macOS).
        pub agent: Option<KnownAgent>,
    }

    #[napi(object)]
    pub struct KnownAgent {
        /// Matches the ids in `models/agent-client-setup.ts` in the desktop client.
        pub id: String,
        pub name: String,
    }

    #[napi(object)]
    pub struct RequesterApp {
        pub name: String,
        pub pid: u32,
        pub exe: Option<String>,
        pub signer: Option<Signer>,
    }

    #[napi(object)]
    pub struct ProcessHop {
        pub pid: u32,
        pub name: String,
        pub exe: Option<String>,
        pub signer: Option<Signer>,
    }

    #[napi(object)]
    pub struct Signer {
        pub kind: SignerKind,
        pub id: Option<String>,
        pub organization: Option<String>,
        pub valid: bool,
    }

    #[napi(string_enum = "camelCase")]
    pub enum SignerKind {
        DeveloperId,
        Platform,
        AdHoc,
        Other,
    }

    #[napi(object)]
    pub struct AgentOutcome {
        pub status: OutcomeStatus,
        /// Only for an approved credential request.
        pub credential: Option<Credential>,
        /// Only for an approved operation: JSON text that carries no secret value.
        pub result_json: Option<String>,
    }

    #[napi(string_enum = "camelCase")]
    pub enum OutcomeStatus {
        Approved,
        Denied,
        NotFound,
        Locked,
        Timeout,
        Error,
        Disabled,
        Refused,
    }

    #[napi(object)]
    pub struct Credential {
        pub username: Option<String>,
        pub password: Option<String>,
        pub totp: Option<String>,
        pub credential_id: Option<String>,
    }

    /// The desktop answerer; the router owns the timeout, so this waits as long as it is polled.
    pub(crate) struct ElectronAnswerer {
        pub(crate) callback: ThreadsafeFunction<AgentRequest, Promise<AgentOutcome>>,
    }

    #[async_trait]
    impl Answerer for ElectronAnswerer {
        async fn answer(&self, request: RoutedRequest) -> Outcome {
            let promise = match self.callback.call_async(Ok(request.into())).await {
                Ok(promise) => promise,
                Err(error) => {
                    error!(%error, "agent callback failed");
                    return Outcome::Error;
                }
            };
            match promise.await {
                Ok(outcome) => outcome.into(),
                Err(error) => {
                    warn!(%error, "agent callback rejected");
                    Outcome::Error
                }
            }
        }
    }

    #[napi]
    pub struct AgentAccessState {
        agent: BitwardenCredentialAgent,
    }

    #[napi]
    impl AgentAccessState {
        /// Starts the listener; every request is answered through `callback`.
        #[napi(factory)]
        #[allow(clippy::unused_async)]
        pub async fn serve(
            callback: ThreadsafeFunction<AgentRequest, Promise<AgentOutcome>>,
        ) -> napi::Result<Self> {
            let router = Router::new(Arc::new(ElectronAnswerer { callback }));
            let mut agent = BitwardenCredentialAgent::new(Arc::new(router));

            agent.start().map_err(|error| {
                error!(%error, "Failed to start the agent listener.");
                napi::Error::from_reason(error.to_string())
            })?;

            Ok(Self { agent })
        }

        #[napi]
        pub fn stop(&mut self) {
            self.agent.stop();
        }

        #[napi]
        pub fn is_running(&self) -> bool {
            self.agent.is_running()
        }
    }

    impl From<RoutedRequest> for AgentRequest {
        fn from(request: RoutedRequest) -> Self {
            let kind = match request.kind {
                RequestKind::Credential { query, purpose } => AgentRequestKind::Credential {
                    query: query.into(),
                    purpose: purpose.map(|p| Purpose {
                        command: p.command,
                        env: p.env,
                        fields: p.fields,
                    }),
                },
                RequestKind::Operation { op, args } => AgentRequestKind::Operation {
                    op,
                    // A map of JSON values always serializes.
                    args_json: serde_json::Value::Object(args.into_map()).to_string(),
                },
            };
            let deadline = request
                .deadline
                .duration_since(UNIX_EPOCH)
                .map_or(0.0, |d| d.as_millis() as f64);

            Self {
                kind,
                requester: request.requester.into(),
                deadline,
            }
        }
    }

    impl From<protocol::CredentialQuery> for CredentialQuery {
        fn from(query: protocol::CredentialQuery) -> Self {
            let (mut domain, mut id, mut search) = (None, None, None);
            match query {
                protocol::CredentialQuery::Domain(value) => domain = Some(value),
                protocol::CredentialQuery::Id(value) => id = Some(value),
                protocol::CredentialQuery::Search(value) => search = Some(value),
            }
            Self { domain, id, search }
        }
    }

    impl From<requester::Requester> for Requester {
        fn from(requester: requester::Requester) -> Self {
            let app = requester.app;
            Self {
                app: RequesterApp {
                    name: app.name,
                    pid: app.pid,
                    exe: app.exe,
                    signer: app.signer.map(Into::into),
                },
                chain: requester
                    .chain
                    .into_iter()
                    .map(|hop| ProcessHop {
                        pid: hop.pid,
                        name: hop.name,
                        exe: hop.exe,
                        signer: hop.signer.map(Into::into),
                    })
                    .collect(),
                bundled_cli: requester.bundled_cli,
                agent: requester.agent.map(|a| KnownAgent {
                    id: a.id,
                    name: a.name,
                }),
            }
        }
    }

    impl From<requester::Signer> for Signer {
        fn from(signer: requester::Signer) -> Self {
            Self {
                kind: match signer.kind {
                    requester::SignerKind::DeveloperId => SignerKind::DeveloperId,
                    requester::SignerKind::Platform => SignerKind::Platform,
                    requester::SignerKind::AdHoc => SignerKind::AdHoc,
                    requester::SignerKind::Other => SignerKind::Other,
                },
                id: signer.id,
                organization: signer.organization,
                valid: signer.valid,
            }
        }
    }

    impl From<AgentOutcome> for Outcome {
        fn from(outcome: AgentOutcome) -> Self {
            match outcome.status {
                OutcomeStatus::Approved => match outcome.result_json {
                    Some(result) => Outcome::Result(result),
                    None => {
                        Outcome::Approved(outcome.credential.map(|c| protocol::CredentialData {
                            username: c.username,
                            password: c.password,
                            totp: c.totp,
                            uri: None,
                            credential_id: c.credential_id,
                            domain: None,
                        }))
                    }
                },
                OutcomeStatus::Denied => Outcome::Denied,
                OutcomeStatus::NotFound => Outcome::NotFound,
                OutcomeStatus::Locked => Outcome::Locked,
                OutcomeStatus::Timeout => Outcome::Timeout,
                OutcomeStatus::Error => Outcome::Error,
                OutcomeStatus::Disabled => Outcome::Disabled,
                OutcomeStatus::Refused => Outcome::Refused,
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use agent_access::{requester, AgentRequest as RoutedRequest, Outcome, RequestKind};

    use super::agent_access::*;

    fn outcome(status: OutcomeStatus, result_json: Option<&str>) -> AgentOutcome {
        AgentOutcome {
            status,
            credential: None,
            result_json: result_json.map(str::to_owned),
        }
    }

    #[test]
    fn test_an_approved_result_becomes_a_result_outcome() {
        let converted: Outcome = outcome(OutcomeStatus::Approved, Some("{}")).into();

        assert!(matches!(converted, Outcome::Result(result) if result == "{}"));
    }

    #[test]
    fn test_a_refusal_drops_any_result() {
        let converted: Outcome = outcome(OutcomeStatus::Denied, Some("{}")).into();

        assert!(matches!(converted, Outcome::Denied));
    }

    #[test]
    fn test_disabled_converts() {
        let converted: Outcome = outcome(OutcomeStatus::Disabled, None).into();

        assert!(matches!(converted, Outcome::Disabled));
    }

    #[test]
    fn test_refused_converts() {
        let converted: Outcome = outcome(OutcomeStatus::Refused, None).into();

        assert!(matches!(converted, Outcome::Refused));
    }

    #[test]
    fn test_an_approved_credential_still_converts() {
        let mut approved = outcome(OutcomeStatus::Approved, None);
        approved.credential = Some(Credential {
            username: Some("me".into()),
            password: None,
            totp: None,
            credential_id: Some("id".into()),
        });

        let converted: Outcome = approved.into();

        assert!(
            matches!(converted, Outcome::Approved(Some(c)) if c.credential_id.as_deref() == Some("id"))
        );
    }

    #[test]
    fn test_an_operation_request_carries_its_arguments_as_json() {
        let args = serde_json::json!({ "a": [1] })
            .as_object()
            .cloned()
            .unwrap();
        let routed = RoutedRequest {
            request_id: "r".into(),
            kind: RequestKind::Operation {
                op: "status".into(),
                args: args.into(),
            },
            requester: requester::Requester {
                app: requester::App {
                    name: "t".into(),
                    pid: 1,
                    exe: None,
                    signer: None,
                },
                chain: vec![],
                bundled_cli: false,
                agent: None,
            },
            deadline: std::time::SystemTime::now(),
        };

        let AgentRequestKind::Operation { op, args_json } = AgentRequest::from(routed).kind else {
            panic!("expected an operation");
        };

        assert_eq!(op, "status");
        assert_eq!(args_json, r#"{"a":[1]}"#);
    }
}
