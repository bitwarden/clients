//! Accepts local clients and serves one wire v1 exchange per connection.

pub(crate) mod listener;

use std::{sync::Arc, time::Duration};

use serde::de::IgnoredAny;
use tokio::{
    io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader},
    sync::{OwnedSemaphorePermit, Semaphore},
    time::timeout,
};
use tokio_util::sync::CancellationToken;
use tracing::{debug, error, info, warn};

use crate::{
    protocol::{
        parse_request, Request, Response, Status, Versioned, MAX_REQUEST_LEN, MAX_RESULT_LEN,
        PROTOCOL_VERSION,
    },
    requester::{self, Pinned},
    router::{Outcome, RequestKind, Router},
    server::listener::{Connection, Listener},
};

/// A request line must arrive promptly; approval time is not counted here. Kept short so a
/// connection can't be parked while its process is swapped for another.
const READ_TIMEOUT: Duration = Duration::from_secs(2);

/// Requests waiting on the user at once; more are refused rather than queued as dialogs.
const MAX_IN_FLIGHT: usize = 8;

/// Open connections at once, counted from accept so idle or stalled clients can't exhaust file
/// descriptors; extra connections are dropped without being read.
const MAX_CONNECTIONS: usize = 32;

/// A client that stops reading must not hold its connection open after an answer exists.
const WRITE_TIMEOUT: Duration = Duration::from_secs(5);

/// Some accept errors persist (EMFILE); don't spin on them.
const ACCEPT_BACKOFF: Duration = Duration::from_millis(100);

pub(crate) async fn serve<L: Listener>(
    mut listener: L,
    router: Arc<Router>,
    token: CancellationToken,
) {
    let in_flight = Arc::new(Semaphore::new(MAX_IN_FLIGHT));
    let connections = Arc::new(Semaphore::new(MAX_CONNECTIONS));
    loop {
        let accepted = tokio::select! {
            () = token.cancelled() => {
                debug!("agent listener cancelled");
                return;
            }
            accepted = listener.accept() => accepted,
        };
        match accepted {
            Ok(connection) => match connections.clone().try_acquire_owned() {
                Ok(permit) => spawn_connection(connection, permit, &router, &token, &in_flight),
                Err(_) => warn!("too many open agent connections, dropping one"),
            },
            Err(error) => {
                error!(%error, "agent accept failed");
                tokio::time::sleep(ACCEPT_BACKOFF).await;
            }
        }
    }
}

/// Serves one connection on its own task, dropping it when the listener is cancelled.
fn spawn_connection<S>(
    connection: Connection<S>,
    permit: OwnedSemaphorePermit,
    router: &Arc<Router>,
    token: &CancellationToken,
    in_flight: &Arc<Semaphore>,
) where
    S: AsyncRead + AsyncWrite + Send + Unpin + 'static,
{
    let (router, token, in_flight) = (router.clone(), token.clone(), in_flight.clone());
    tokio::spawn(async move {
        let _permit = permit;
        tokio::select! {
            () = token.cancelled() => {}
            () = handle_connection(connection, &router, &in_flight) => {}
        }
    });
}

/// One exchange per connection, so an approved connection can't be reused for a second request.
async fn handle_connection<S>(connection: Connection<S>, router: &Router, in_flight: &Semaphore)
where
    S: AsyncRead + AsyncWrite + Send + Unpin,
{
    let Connection { stream, peer } = connection;
    let pinned = match peer {
        Some(peer) => tokio::task::spawn_blocking(move || requester::pin(peer))
            .await
            .unwrap_or_else(|error| {
                error!(%error, "requester pinning panicked");
                None
            }),
        None => None,
    };
    let mut stream = BufReader::new(stream);

    let mut line = String::new();
    let mut bounded = (&mut stream).take(MAX_REQUEST_LEN as u64);
    match timeout(READ_TIMEOUT, bounded.read_line(&mut line)).await {
        Ok(Ok(0)) => return,
        Ok(Ok(_)) => {}
        Ok(Err(error)) => return warn!(%error, "failed to read an agent request"),
        Err(_) => return debug!("agent client sent no request in time"),
    }

    let response = match parse_request(&line) {
        Err(error) => Response::Error {
            status: Status::Error,
            error: error.into(),
        },
        Ok(request) => match in_flight.try_acquire() {
            Ok(_permit) => process(request, pinned, router).await,
            Err(_) => answer(&request, Outcome::Error, Some("too many pending requests")),
        },
    };

    match timeout(WRITE_TIMEOUT, write_response(stream.get_mut(), &response)).await {
        Ok(Ok(())) => {}
        Ok(Err(error)) => warn!(%error, "failed to write an agent response"),
        Err(_) => warn!("timed out writing an agent response"),
    }
}

async fn process(request: Request, pinned: Option<Pinned>, router: &Router) -> Response {
    let Some(pinned) = pinned else {
        return answer(
            &request,
            Outcome::Error,
            Some("could not identify the requesting process"),
        );
    };
    let requester = match tokio::task::spawn_blocking(move || requester::resolve(&pinned)).await {
        Ok(requester) => requester,
        Err(error) => {
            error!(%error, "requester lookup panicked");
            return answer(&request, Outcome::Error, None);
        }
    };

    let (request_id, kind) = match request.clone() {
        Request::CredentialRequest {
            request_id,
            query,
            purpose,
        } => (request_id, RequestKind::Credential { query, purpose }),
        Request::Operation {
            request_id,
            op,
            args,
        } => (request_id, RequestKind::Operation { op, args }),
    };

    info!(
        app = %loggable(&requester.app.name),
        pid = requester.app.pid,
        exe = %requester.app.exe.as_deref().map(loggable).unwrap_or_default(),
        signer = %requester.app.signer.as_ref().map(describe_signer).unwrap_or_default(),
        chain = %requester
            .chain
            .iter()
            .map(|hop| format!("{}:{}", hop.pid, loggable(&hop.name)))
            .collect::<Vec<_>>()
            .join(" < "),
        "agent request"
    );
    let outcome = router.route(request_id, kind, requester).await;
    answer(&request, outcome, None)
}

const MAX_LOGGED_LEN: usize = 128;

/// The name and path come from the requesting process, so they can carry newlines or escape
/// sequences meant to forge log lines.
fn loggable(value: &str) -> String {
    let escaped: String = value
        .chars()
        .take(MAX_LOGGED_LEN)
        .flat_map(char::escape_debug)
        .collect();
    if value.chars().count() > MAX_LOGGED_LEN {
        format!("{escaped}...")
    } else {
        escaped
    }
}

fn describe_signer(signer: &requester::Signer) -> String {
    format!(
        "{:?}/{}/{}",
        signer.kind,
        signer.id.as_deref().map(loggable).unwrap_or_default(),
        if signer.valid { "valid" } else { "invalid" }
    )
}

fn answer(request: &Request, outcome: Outcome, error: Option<&str>) -> Response {
    let request_id = request.request_id().to_owned();
    let mut error = error.map(str::to_owned);

    // The outcomes that carry a payload are valid for one request kind only.
    let (status, credential, result) = match (request, outcome) {
        (Request::CredentialRequest { .. }, Outcome::Approved(credential)) => {
            (Status::Approved, credential, None)
        }
        (Request::Operation { .. }, Outcome::Result(result)) => {
            (Status::Approved, None, Some(result))
        }
        (_, Outcome::Approved(_) | Outcome::Result(_)) => {
            error!("an approved request carried a payload of the wrong kind");
            (Status::Error, None, None)
        }
        (_, Outcome::Denied) => (Status::Denied, None, None),
        (_, Outcome::NotFound) => (Status::NotFound, None, None),
        (_, Outcome::Locked) => (Status::Locked, None, None),
        (_, Outcome::Timeout) => (Status::Timeout, None, None),
        (_, Outcome::Error) => (Status::Error, None, None),
        (_, Outcome::Disabled) => (Status::Disabled, None, None),
        (_, Outcome::Refused) => {
            error = Some(REFUSED_ERROR.to_owned());
            (Status::Refused, None, None)
        }
    };

    match request {
        Request::CredentialRequest { .. } => {
            if status == Status::Approved && credential.is_none() {
                error!("an approved credential request carried no credential");
                return Response::CredentialResponse {
                    request_id,
                    status: Status::Error,
                    credential: None,
                    error,
                };
            }
            Response::CredentialResponse {
                request_id,
                status,
                credential,
                error,
            }
        }
        Request::Operation { .. } => {
            let (status, result) = match result {
                Some(result) if serde_json::from_str::<IgnoredAny>(&result).is_err() => {
                    error!("an operation result was not JSON");
                    (Status::Error, None)
                }
                Some(result) if result.len() > MAX_RESULT_LEN => {
                    error!("an operation result was too large to return");
                    error = Some(OVERSIZED_RESULT_ERROR.to_owned());
                    (Status::Error, None)
                }
                Some(result) => (status, Some(result)),
                None if status == Status::Approved => {
                    error!("an approved operation carried no result");
                    (Status::Error, None)
                }
                None => (status, None),
            };
            Response::OperationResponse {
                request_id,
                status,
                result,
                error,
            }
        }
    }
}

/// Sent with `Status::Refused`, the one refusal the user did not make, so the client can say why.
const REFUSED_ERROR: &str =
    "Bitwarden only gives a login's password or verification code to a command started with the bw-access that ships with the desktop app.";

/// The operation already ran, so the client must not report it as failed or repeat it blindly.
const OVERSIZED_RESULT_ERROR: &str =
    "The operation ran, but its result was too large to return. Check the vault before repeating it.";

async fn write_response<S: AsyncWrite + Unpin>(
    stream: &mut S,
    response: &Response,
) -> anyhow::Result<()> {
    let mut encoded = serde_json::to_vec(&Versioned {
        v: PROTOCOL_VERSION,
        response,
    })?;
    encoded.push(b'\n');

    stream.write_all(&encoded).await?;
    stream.flush().await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::protocol::{CredentialData, CredentialQuery};

    fn credential_request() -> Request {
        Request::CredentialRequest {
            request_id: "r".into(),
            query: CredentialQuery::Id("x".into()),
            purpose: None,
        }
    }

    fn operation_request() -> Request {
        Request::Operation {
            request_id: "r".into(),
            op: "status".into(),
            args: Default::default(),
        }
    }

    fn operation(outcome: Outcome) -> (Status, Option<String>) {
        match answer(&operation_request(), outcome, None) {
            Response::OperationResponse { status, result, .. } => (status, result),
            other => panic!("expected an operation response, got {other:?}"),
        }
    }

    #[test]
    fn test_a_result_answers_an_operation() {
        let (status, result) = operation(Outcome::Result(r#"{"locked":false}"#.into()));

        assert_eq!(status, Status::Approved);
        assert_eq!(result.as_deref(), Some(r#"{"locked":false}"#));
    }

    #[test]
    fn test_the_statuses_map_for_operations() {
        for (outcome, expected) in [
            (Outcome::Denied, Status::Denied),
            (Outcome::NotFound, Status::NotFound),
            (Outcome::Locked, Status::Locked),
            (Outcome::Timeout, Status::Timeout),
            (Outcome::Error, Status::Error),
            (Outcome::Disabled, Status::Disabled),
            (Outcome::Refused, Status::Refused),
        ] {
            assert_eq!(operation(outcome), (expected, None));
        }
    }

    #[test]
    fn test_payloads_of_the_wrong_kind_are_errors() {
        let credential = Outcome::Approved(Some(CredentialData::default()));
        assert_eq!(operation(credential), (Status::Error, None));
        assert_eq!(operation(Outcome::Approved(None)), (Status::Error, None));

        let response = answer(&credential_request(), Outcome::Result("{}".into()), None);
        assert!(matches!(
            response,
            Response::CredentialResponse {
                status: Status::Error,
                credential: None,
                ..
            }
        ));
    }

    #[test]
    fn test_an_oversized_result_is_an_error_not_an_approval() {
        let big = format!(r#"{{"x":"{}"}}"#, "a".repeat(MAX_RESULT_LEN));

        let (status, result) = operation(Outcome::Result(big));

        assert_eq!(status, Status::Error);
        assert_eq!(result, None);
    }

    #[test]
    fn test_a_result_at_the_limit_is_kept() {
        let padding = "a".repeat(MAX_RESULT_LEN - r#"{"x":""}"#.len());
        let exact = format!(r#"{{"x":"{padding}"}}"#);
        assert_eq!(exact.len(), MAX_RESULT_LEN);

        let (_, result) = operation(Outcome::Result(exact.clone()));

        assert_eq!(result, Some(exact));
    }

    #[test]
    fn test_a_result_that_is_not_json_is_an_error() {
        for result in ["", "not json", "{\"a\":"] {
            assert_eq!(
                operation(Outcome::Result(result.into())),
                (Status::Error, None),
                "for {result:?}"
            );
        }
    }

    #[test]
    fn test_debug_hides_a_result() {
        let outcome = Outcome::Result(r#"{"name":"hunter2"}"#.into());

        assert!(!format!("{outcome:?}").contains("hunter2"));
    }
}
