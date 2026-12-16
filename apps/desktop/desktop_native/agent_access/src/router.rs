//! Every ingress hands its request to the [`Router`], which asks one [`Answerer`] under one
//! timeout budget. Ingresses set the requester; answerers never trust the wire for it.

use std::{
    fmt,
    sync::Arc,
    time::{Duration, SystemTime},
};

use async_trait::async_trait;
use tokio::time::timeout;

use crate::{
    protocol::{Arguments, CredentialData, CredentialQuery, Purpose},
    requester::Requester,
};

/// Covers unlocking, reading the dialog and answering it, for every request kind.
///
/// An operation has no budget of its own. Approval dominates its time, and executing one is a
/// local vault read or one server call. The desktop app begins a write only while enough of the
/// request's `deadline` remains for that call, and otherwise answers `Timeout` having written
/// nothing, so a `Timeout` means the write did not start. Only a server call slower than that
/// reserve can still finish after the router has answered, and its result is dropped. Edits
/// and restores converge when repeated. Creates, moves and deletes do not (`bw-access` marks them
/// `idempotent: false`), so a client that gets a `Timeout` for one should check the vault before
/// repeating it.
pub const BUDGET: Duration = Duration::from_secs(60);

#[derive(Debug, Clone)]
pub enum RequestKind {
    Credential {
        query: CredentialQuery,
        purpose: Option<Purpose>,
    },
    Operation {
        /// Already checked against [`crate::protocol::OPERATIONS`].
        op: String,
        args: Arguments,
    },
}

#[derive(Debug, Clone)]
pub struct AgentRequest {
    /// The client's `requestId`; not unique across clients.
    pub request_id: String,
    pub kind: RequestKind,
    pub requester: Requester,
    /// When the router stops waiting; answerers should close their UI by then.
    pub deadline: SystemTime,
}

pub enum Outcome {
    /// Carries the released credential.
    Approved(Option<CredentialData>),
    /// The JSON text an approved operation produced. Never carries a secret value.
    Result(String),
    Denied,
    NotFound,
    Locked,
    Timeout,
    Error,
    /// What the operation needs is turned off in the desktop app's settings.
    Disabled,
    /// The requester may not have what it asked for, whatever the user would say.
    Refused,
}

impl fmt::Debug for Outcome {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Approved(credential) => f.debug_tuple("Approved").field(credential).finish(),
            Self::Result(_) => f.debug_tuple("Result").field(&"<redacted>").finish(),
            Self::Denied => f.write_str("Denied"),
            Self::NotFound => f.write_str("NotFound"),
            Self::Locked => f.write_str("Locked"),
            Self::Timeout => f.write_str("Timeout"),
            Self::Error => f.write_str("Error"),
            Self::Disabled => f.write_str("Disabled"),
            Self::Refused => f.write_str("Refused"),
        }
    }
}

#[async_trait]
pub trait Answerer: Send + Sync + 'static {
    async fn answer(&self, request: AgentRequest) -> Outcome;
}

pub struct Router {
    desktop: Arc<dyn Answerer>,
    budget: Duration,
}

impl Router {
    pub fn new(desktop: Arc<dyn Answerer>) -> Self {
        Self {
            desktop,
            budget: BUDGET,
        }
    }

    pub async fn route(
        &self,
        request_id: String,
        kind: RequestKind,
        requester: Requester,
    ) -> Outcome {
        let request = AgentRequest {
            request_id,
            kind,
            requester,
            deadline: SystemTime::now() + self.budget,
        };

        timeout(self.budget, self.desktop.answer(request))
            .await
            .unwrap_or(Outcome::Timeout)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::requester::{App, Requester};

    struct Fixed(fn() -> Outcome);

    #[async_trait]
    impl Answerer for Fixed {
        async fn answer(&self, _request: AgentRequest) -> Outcome {
            (self.0)()
        }
    }

    struct Never;

    #[async_trait]
    impl Answerer for Never {
        async fn answer(&self, _request: AgentRequest) -> Outcome {
            std::future::pending().await
        }
    }

    fn requester() -> Requester {
        Requester {
            app: App {
                name: "test".into(),
                pid: 1,
                exe: None,
                signer: None,
            },
            chain: vec![],
            bundled_cli: false,
            agent: None,
        }
    }

    async fn route(router: &Router) -> Outcome {
        let kind = RequestKind::Credential {
            query: CredentialQuery::Domain("example.com".into()),
            purpose: None,
        };
        router.route("r".into(), kind, requester()).await
    }

    #[tokio::test]
    async fn test_returns_the_desktop_answer() {
        let router = Router::new(Arc::new(Fixed(|| Outcome::Denied)));

        assert!(matches!(route(&router).await, Outcome::Denied));
    }

    #[tokio::test]
    async fn test_routes_an_operation() {
        let router = Router::new(Arc::new(Fixed(|| Outcome::Result("{}".into()))));
        let kind = RequestKind::Operation {
            op: "status".into(),
            args: Arguments::default(),
        };

        let outcome = router.route("r".into(), kind, requester()).await;

        assert!(matches!(outcome, Outcome::Result(result) if result == "{}"));
    }

    #[tokio::test]
    async fn test_the_deadline_is_the_end_of_the_budget() {
        struct Records(std::sync::Mutex<Option<SystemTime>>);

        #[async_trait]
        impl Answerer for Records {
            async fn answer(&self, request: AgentRequest) -> Outcome {
                *self.0.lock().unwrap() = Some(request.deadline);
                Outcome::Denied
            }
        }

        let recorder = Arc::new(Records(std::sync::Mutex::new(None)));
        let router = Router::new(recorder.clone());
        let before = SystemTime::now();

        route(&router).await;

        let deadline = recorder.0.lock().unwrap().expect("the answerer ran");
        let budget = deadline.duration_since(before).unwrap();
        assert!(budget >= BUDGET && budget < BUDGET + Duration::from_secs(5));
    }

    #[tokio::test]
    async fn test_times_out_after_the_budget() {
        let router = Router {
            budget: Duration::from_millis(10),
            ..Router::new(Arc::new(Never))
        };

        assert!(matches!(route(&router).await, Outcome::Timeout));
    }
}
