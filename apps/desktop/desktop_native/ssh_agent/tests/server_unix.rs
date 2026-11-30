#![cfg(unix)]

use std::{
    os::unix::fs::PermissionsExt,
    path::PathBuf,
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc,
    },
};

use serial_test::serial;
use tokio::{io::AsyncWriteExt, net::UnixStream};

mod common;
use common::{
    agent_with_keys, always_approving_agent, always_denying_agent, counting_approving_agent,
    framed_invalid_session_bind_extension, framed_request_identities,
    framed_session_bind_extension, framed_session_bind_extension_with_key, framed_sign_request,
    framed_unsupported_host_key_session_bind_extension, init_tracing, parse_first_key_name,
    parse_sign_response_algorithm, parse_sign_response_signature, random_ecdsa_host_key,
    read_framed_response, read_framed_response_or_eof, test_ecdsa_p256_key,
    test_ecdsa_p256_key_blob, test_ecdsa_p384_key, test_ecdsa_p384_key_blob, test_ecdsa_p521_key,
    test_ecdsa_p521_key_blob, test_ed25519_key, test_ed25519_key_blob, test_mldsa44_ed25519_key,
    test_mldsa44_ed25519_key_blob, test_mldsa44_ed25519_public_key, test_mldsa87_p384_key,
    test_mldsa87_p384_key_blob, test_mldsa87_p384_public_key, test_rsa_key, test_rsa_key_blob,
    unsupported_dsa_key_blob, MockApprovalRequester,
};
use ssh_agent::{BitwardenSSHAgent, InMemoryEncryptedKeyStore, StartErrorKind};

fn test_socket_path() -> PathBuf {
    std::env::temp_dir().join("bw-ssh-agent-test.sock")
}

fn set_socket_path() {
    // SAFETY: tests are serialized with #[serial]
    unsafe {
        std::env::set_var("BITWARDEN_SSH_AUTH_SOCK", test_socket_path());
    }
}

fn setup() {
    init_tracing();
    set_socket_path();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_start_creates_socket() {
    setup();
    let mut agent = always_approving_agent();

    agent.start().unwrap();

    assert!(std::fs::exists(test_socket_path()).unwrap());
    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_client_can_connect() {
    setup();
    let mut agent = always_approving_agent();
    agent.start().unwrap();

    // The socket is bound synchronously before start_server() returns,
    // so no sleep is needed — the OS queues the connection until accepted.
    let result = UnixStream::connect(test_socket_path()).await;

    assert!(
        result.is_ok(),
        "client connection to unix socket should succeed"
    );
    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_stop_clears_running_state() {
    setup();
    let mut agent = always_approving_agent();
    agent.start().unwrap();

    agent.stop();

    assert!(!agent.is_running());
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_socket_has_user_only_permissions() {
    setup();
    let mut agent = always_approving_agent();
    agent.start().unwrap();

    let permissions = std::fs::metadata(test_socket_path())
        .unwrap()
        .permissions()
        .mode();
    // Socket files have type bits 0o140000; combined with 0o600 permissions (which we set
    // explicitly) yields 0o140600
    assert_eq!(permissions, 0o140_600);

    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_server_can_restart() {
    setup();
    let mut agent = always_approving_agent();

    agent.start().unwrap();
    agent.stop();
    agent.start().unwrap();

    assert!(agent.is_running());
    assert!(std::fs::exists(test_socket_path()).unwrap());
    agent.stop();
}

/// Removes whatever a previous test left at the test socket path (normally our own stale
/// socket) so a test can place its own fixture there.
fn clear_test_socket_path() {
    let _ = std::fs::remove_file(test_socket_path());
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_start_while_running_returns_error_and_keeps_socket() {
    setup();
    let mut agent = always_approving_agent();
    agent.start().unwrap();

    let error = agent.start().unwrap_err();

    assert_eq!(error.kind(), StartErrorKind::Unknown);
    assert!(agent.is_running());
    assert!(UnixStream::connect(test_socket_path()).await.is_ok());
    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_start_fails_address_in_use_when_other_agent_listening() {
    setup();
    clear_test_socket_path();
    let _other_agent = std::os::unix::net::UnixListener::bind(test_socket_path()).unwrap();
    let mut agent = always_approving_agent();

    let error = agent.start().unwrap_err();

    assert_eq!(error.kind(), StartErrorKind::AddressInUse);
    assert_eq!(error.code(), "address-in-use");
    assert!(!agent.is_running());
    // The other agent's socket must still be in place and reachable.
    assert!(UnixStream::connect(test_socket_path()).await.is_ok());
    clear_test_socket_path();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_start_error_text_never_contains_path() {
    setup();
    clear_test_socket_path();
    let _other_agent = std::os::unix::net::UnixListener::bind(test_socket_path()).unwrap();
    let mut agent = always_approving_agent();

    let error = agent.start().unwrap_err();

    let path = test_socket_path();
    let path = path.to_str().unwrap();
    assert!(!error.to_string().contains(path));
    assert!(!format!("{error:?}").contains(path));
    clear_test_socket_path();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_start_refuses_to_remove_regular_file() {
    setup();
    clear_test_socket_path();
    std::fs::write(test_socket_path(), "user data").unwrap();
    let mut agent = always_approving_agent();

    let error = agent.start().unwrap_err();

    assert_eq!(error.kind(), StartErrorKind::AddressInUse);
    assert_eq!(
        std::fs::read_to_string(test_socket_path()).unwrap(),
        "user data"
    );
    clear_test_socket_path();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_start_replaces_stale_socket() {
    setup();
    clear_test_socket_path();
    // A socket file nobody listens on, e.g. left behind by a crashed agent.
    drop(std::os::unix::net::UnixListener::bind(test_socket_path()).unwrap());
    let mut agent = always_approving_agent();

    agent.start().unwrap();

    assert!(UnixStream::connect(test_socket_path()).await.is_ok());
    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_socket_address_matches_bound_socket() {
    setup();

    let address = ssh_agent::socket_address().unwrap();

    assert_eq!(PathBuf::from(&address), test_socket_path());
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_probe_address_reports_running_agent() {
    setup();
    let address = ssh_agent::socket_address().unwrap();
    let mut agent = always_approving_agent();
    agent.start().unwrap();

    assert!(ssh_agent::probe_address(&address).await);

    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_probe_address_does_not_send_agent_requests() {
    setup();
    // An uninitialized keystore asks for list approval on any list request, which in the app
    // shows a prompt. Count every approval request the agent makes during a probe.
    let approvals = Arc::new(AtomicUsize::new(0));
    let mut requester = MockApprovalRequester::new();
    let list_count = approvals.clone();
    requester.expect_request_list_approval().returning(move || {
        list_count.fetch_add(1, Ordering::SeqCst);
        Ok(true)
    });
    let sign_count = approvals.clone();
    requester
        .expect_request_sign_approval()
        .returning(move |_| {
            sign_count.fetch_add(1, Ordering::SeqCst);
            Ok(true)
        });
    let mut agent = BitwardenSSHAgent::new(InMemoryEncryptedKeyStore::new(), requester);
    agent.start().unwrap();

    assert!(ssh_agent::probe_address(&ssh_agent::socket_address().unwrap()).await);
    // Give the connection handler time to observe EOF.
    tokio::time::sleep(std::time::Duration::from_millis(100)).await;

    assert_eq!(approvals.load(Ordering::SeqCst), 0);
    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_probe_address_false_when_nothing_listens() {
    setup();
    let missing = std::env::temp_dir().join("bw-ssh-agent-test-missing.sock");
    let _ = std::fs::remove_file(&missing);

    assert!(!ssh_agent::probe_address(missing.to_str().unwrap()).await);
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_list_keys_returns_empty_when_no_keys_set() {
    setup();
    let mut agent = always_approving_agent();
    agent.start().unwrap();

    let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();
    stream
        .write_all(&framed_request_identities())
        .await
        .unwrap();
    let response = read_framed_response(&mut stream).await;

    assert_eq!(response[0], 12, "expected IDENTITIES_ANSWER type byte");
    assert_eq!(
        u32::from_be_bytes(response[1..5].try_into().unwrap()),
        0,
        "expected zero keys"
    );

    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_list_keys_returns_keys_after_replace() {
    setup();
    let mut agent = agent_with_keys(vec![test_ed25519_key()]);
    agent.start().unwrap();

    let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();
    stream
        .write_all(&framed_request_identities())
        .await
        .unwrap();
    let response = read_framed_response(&mut stream).await;

    assert_eq!(response[0], 12, "expected IDENTITIES_ANSWER type byte");
    let count = u32::from_be_bytes(response[1..5].try_into().unwrap());
    assert_eq!(count, 1, "expected one key");
    assert_eq!(parse_first_key_name(&response), "Test Key");

    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_list_keys_updates_after_replace() {
    setup();
    let mut agent = always_approving_agent();
    agent.start().unwrap();

    // Initially no keys
    let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();
    stream
        .write_all(&framed_request_identities())
        .await
        .unwrap();
    let response = read_framed_response(&mut stream).await;
    assert_eq!(u32::from_be_bytes(response[1..5].try_into().unwrap()), 0);

    // Add a key
    agent.replace(vec![test_ed25519_key()]).unwrap();

    // New connection sees the key
    let mut stream2 = UnixStream::connect(test_socket_path()).await.unwrap();
    stream2
        .write_all(&framed_request_identities())
        .await
        .unwrap();
    let response2 = read_framed_response(&mut stream2).await;
    assert_eq!(u32::from_be_bytes(response2[1..5].try_into().unwrap()), 1);
    assert_eq!(parse_first_key_name(&response2), "Test Key");

    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_list_keys_multiple_connections_see_same_keys() {
    setup();
    let mut agent = agent_with_keys(vec![test_ed25519_key()]);
    agent.start().unwrap();

    for _ in 0..3 {
        let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();
        stream
            .write_all(&framed_request_identities())
            .await
            .unwrap();
        let response = read_framed_response(&mut stream).await;
        assert_eq!(u32::from_be_bytes(response[1..5].try_into().unwrap()), 1);
    }

    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_sign_request_returns_sign_response() {
    setup();
    let mut agent = agent_with_keys(vec![test_ed25519_key()]);
    agent.start().unwrap();

    let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();
    stream
        .write_all(&framed_sign_request(
            &test_ed25519_key_blob(),
            b"test data",
            0,
        ))
        .await
        .unwrap();
    let response = read_framed_response(&mut stream).await;

    assert_eq!(response[0], 14, "expected SIGN_RESPONSE type byte");

    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_sign_request_denied_returns_failure() {
    setup();
    let mut agent = always_denying_agent();
    agent.replace(vec![test_ed25519_key()]).unwrap();
    agent.start().unwrap();

    let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();
    stream
        .write_all(&framed_sign_request(
            &test_ed25519_key_blob(),
            b"test data",
            0,
        ))
        .await
        .unwrap();
    let response = read_framed_response(&mut stream).await;

    assert_eq!(response[0], 5, "expected FAILURE type byte");

    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_sign_request_unknown_key_returns_failure() {
    setup();
    let mut agent = always_approving_agent();
    agent.start().unwrap();

    let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();
    stream
        .write_all(&framed_sign_request(
            &test_ed25519_key_blob(),
            b"test data",
            0,
        ))
        .await
        .unwrap();
    let response = read_framed_response(&mut stream).await;

    assert_eq!(response[0], 5, "expected FAILURE type byte");

    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_sign_request_rsa_sha512_flag_produces_sha512_signature() {
    setup();
    let mut agent = agent_with_keys(vec![test_rsa_key()]);
    agent.start().unwrap();

    let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();
    stream
        .write_all(&framed_sign_request(&test_rsa_key_blob(), b"test data", 4))
        .await
        .unwrap();
    let response = read_framed_response(&mut stream).await;

    assert_eq!(response[0], 14, "expected SIGN_RESPONSE type byte");
    assert_eq!(
        parse_sign_response_algorithm(&response),
        "rsa-sha2-512",
        "expected SHA-512 algorithm when flags=4"
    );

    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_sign_request_rsa_sha256_flag_produces_sha256_signature() {
    setup();
    let mut agent = agent_with_keys(vec![test_rsa_key()]);
    agent.start().unwrap();

    let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();
    stream
        .write_all(&framed_sign_request(&test_rsa_key_blob(), b"test data", 2))
        .await
        .unwrap();
    let response = read_framed_response(&mut stream).await;

    assert_eq!(response[0], 14, "expected SIGN_RESPONSE type byte");
    assert_eq!(
        parse_sign_response_algorithm(&response),
        "rsa-sha2-256",
        "expected SHA-256 algorithm when flags=2"
    );

    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_sign_request_ecdsa_p256_produces_p256_signature() {
    setup();
    let mut agent = agent_with_keys(vec![test_ecdsa_p256_key()]);
    agent.start().unwrap();

    let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();
    stream
        .write_all(&framed_sign_request(
            &test_ecdsa_p256_key_blob(),
            b"test data",
            0,
        ))
        .await
        .unwrap();
    let response = read_framed_response(&mut stream).await;

    assert_eq!(response[0], 14, "expected SIGN_RESPONSE type byte");
    assert_eq!(
        parse_sign_response_algorithm(&response),
        "ecdsa-sha2-nistp256",
        "expected P-256 algorithm in response"
    );

    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_sign_request_ecdsa_p384_produces_p384_signature() {
    setup();
    let mut agent = agent_with_keys(vec![test_ecdsa_p384_key()]);
    agent.start().unwrap();

    let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();
    stream
        .write_all(&framed_sign_request(
            &test_ecdsa_p384_key_blob(),
            b"test data",
            0,
        ))
        .await
        .unwrap();
    let response = read_framed_response(&mut stream).await;

    assert_eq!(response[0], 14, "expected SIGN_RESPONSE type byte");
    assert_eq!(
        parse_sign_response_algorithm(&response),
        "ecdsa-sha2-nistp384",
        "expected P-384 algorithm in response"
    );

    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_sign_request_ecdsa_p521_produces_p521_signature() {
    setup();
    let mut agent = agent_with_keys(vec![test_ecdsa_p521_key()]);
    agent.start().unwrap();

    let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();
    stream
        .write_all(&framed_sign_request(
            &test_ecdsa_p521_key_blob(),
            b"test data",
            0,
        ))
        .await
        .unwrap();
    let response = read_framed_response(&mut stream).await;

    assert_eq!(response[0], 14, "expected SIGN_RESPONSE type byte");
    assert_eq!(
        parse_sign_response_algorithm(&response),
        "ecdsa-sha2-nistp521",
        "expected P-521 algorithm in response"
    );

    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_sign_request_unsupported_key_type_returns_failure() {
    setup();
    // Agent has valid keys loaded; the sign request references a DSA key, which is
    // unsupported and can never be stored, so the agent must return FAILURE.
    let mut agent = agent_with_keys(vec![test_ed25519_key()]);
    agent.start().unwrap();

    let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();
    stream
        .write_all(&framed_sign_request(
            &unsupported_dsa_key_blob(),
            b"test data",
            0,
        ))
        .await
        .unwrap();
    let response = read_framed_response(&mut stream).await;

    assert_eq!(response[0], 5, "expected FAILURE for unsupported key type");

    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_session_bind_valid_returns_success() {
    setup();
    let mut agent = always_approving_agent();
    agent.start().unwrap();

    let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();
    stream
        .write_all(&framed_session_bind_extension(false))
        .await
        .unwrap();
    let response = read_framed_response(&mut stream).await;

    assert_eq!(
        response[0], 6,
        "expected SSH_AGENT_SUCCESS for valid session-bind"
    );

    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_session_bind_forwarding_returns_success() {
    setup();
    let mut agent = always_approving_agent();
    agent.start().unwrap();

    let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();
    stream
        .write_all(&framed_session_bind_extension(true))
        .await
        .unwrap();
    let response = read_framed_response(&mut stream).await;

    assert_eq!(
        response[0], 6,
        "expected SSH_AGENT_SUCCESS for forwarding session-bind"
    );

    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_session_bind_invalid_signature_returns_failure() {
    setup();
    let mut agent = always_approving_agent();
    agent.start().unwrap();

    let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();
    stream
        .write_all(&framed_invalid_session_bind_extension())
        .await
        .unwrap();
    let response = read_framed_response(&mut stream).await;

    assert_eq!(
        response[0], 5,
        "expected FAILURE for invalid session-bind payload"
    );
    assert_eq!(
        read_framed_response_or_eof(&mut stream).await,
        None,
        "connection must be closed after a failed session-bind"
    );

    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_session_bind_is_forwarding_reaches_approval_layer() {
    setup();

    let mut requester = MockApprovalRequester::new();
    requester
        .expect_request_sign_approval()
        .once()
        .withf(|req| {
            req.sign_request
                .connection
                .session_bind
                .as_ref()
                .is_some_and(|s| s.is_forwarding)
        })
        .returning(|_| Ok(true));

    let mut agent = BitwardenSSHAgent::new(InMemoryEncryptedKeyStore::new(), requester);
    agent.replace(vec![test_ed25519_key()]).unwrap();
    agent.start().unwrap();

    let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();

    stream
        .write_all(&framed_session_bind_extension(true))
        .await
        .unwrap();
    let bind_response = read_framed_response(&mut stream).await;
    assert_eq!(bind_response[0], 6, "session-bind should succeed");

    stream
        .write_all(&framed_sign_request(
            &test_ed25519_key_blob(),
            b"test data",
            0,
        ))
        .await
        .unwrap();
    let sign_response = read_framed_response(&mut stream).await;
    assert_eq!(sign_response[0], 14, "expected SIGN_RESPONSE");

    agent.stop();
}

async fn assert_ecdsa_session_bind_reaches_approval_layer(
    curve: ssh_key::EcdsaCurve,
) -> anyhow::Result<()> {
    let host_key = random_ecdsa_host_key(curve);
    let expected_fingerprint = host_key
        .public_key()
        .fingerprint(ssh_key::HashAlg::Sha256)
        .to_string();

    let mut requester = MockApprovalRequester::new();
    requester
        .expect_request_sign_approval()
        .once()
        .withf(move |req| {
            req.sign_request
                .connection
                .session_bind
                .as_ref()
                .is_some_and(|s| s.is_forwarding && s.host_fingerprint == expected_fingerprint)
        })
        .returning(|_| Ok(true));

    let mut agent = BitwardenSSHAgent::new(InMemoryEncryptedKeyStore::new(), requester);
    agent.replace(vec![test_ed25519_key()])?;
    agent.start()?;

    let mut stream = UnixStream::connect(test_socket_path()).await?;

    stream
        .write_all(&framed_session_bind_extension_with_key(&host_key, true))
        .await?;
    let bind_response = read_framed_response(&mut stream).await;
    assert_eq!(bind_response[0], 6, "{curve:?} session-bind should succeed");

    stream
        .write_all(&framed_sign_request(
            &test_ed25519_key_blob(),
            b"test data",
            0,
        ))
        .await?;
    let sign_response = read_framed_response(&mut stream).await;
    assert_eq!(sign_response[0], 14, "expected SIGN_RESPONSE");

    agent.stop();
    Ok(())
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_session_bind_ecdsa_p256_forwarding_reaches_approval_layer() {
    setup();
    assert_ecdsa_session_bind_reaches_approval_layer(ssh_key::EcdsaCurve::NistP256)
        .await
        .unwrap();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_session_bind_ecdsa_p384_forwarding_reaches_approval_layer() {
    setup();
    assert_ecdsa_session_bind_reaches_approval_layer(ssh_key::EcdsaCurve::NistP384)
        .await
        .unwrap();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_session_bind_ecdsa_p521_forwarding_reaches_approval_layer() {
    setup();
    assert_ecdsa_session_bind_reaches_approval_layer(ssh_key::EcdsaCurve::NistP521)
        .await
        .unwrap();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_unsupported_session_bind_closes_connection() {
    setup();
    let (mut agent, approvals) = counting_approving_agent(vec![test_ed25519_key()]);
    agent.start().unwrap();

    let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();
    stream
        .write_all(&framed_unsupported_host_key_session_bind_extension())
        .await
        .unwrap();

    assert_eq!(
        read_framed_response_or_eof(&mut stream).await,
        Some(vec![5u8]),
        "expected FAILURE for unsupported session-bind host key"
    );
    assert_eq!(
        read_framed_response_or_eof(&mut stream).await,
        None,
        "connection must be closed after an unsupported session-bind"
    );
    assert_eq!(approvals.load(std::sync::atomic::Ordering::SeqCst), 0);

    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_sign_after_failed_session_bind_never_reaches_approval() {
    setup();
    let (mut agent, approvals) = counting_approving_agent(vec![test_ed25519_key()]);
    agent.start().unwrap();

    let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();

    // The failing bind and the sign/list requests are queued in a single write.
    let mut batch = framed_unsupported_host_key_session_bind_extension();
    batch.extend(framed_sign_request(
        &test_ed25519_key_blob(),
        b"test data",
        0,
    ));
    batch.extend(framed_request_identities());
    stream.write_all(&batch).await.unwrap();

    assert_eq!(
        read_framed_response_or_eof(&mut stream).await,
        Some(vec![5u8]),
        "expected FAILURE for the session-bind"
    );
    assert_eq!(
        read_framed_response_or_eof(&mut stream).await,
        None,
        "queued requests must not be answered after a failed session-bind"
    );
    assert_eq!(
        approvals.load(std::sync::atomic::Ordering::SeqCst),
        0,
        "queued requests must never reach approval"
    );

    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_valid_then_failed_rebind_closes_connection() {
    setup();
    let (mut agent, approvals) = counting_approving_agent(vec![test_ed25519_key()]);
    agent.start().unwrap();

    let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();

    stream
        .write_all(&framed_session_bind_extension(true))
        .await
        .unwrap();
    assert_eq!(
        read_framed_response_or_eof(&mut stream).await,
        Some(vec![6u8]),
        "first-hop session-bind should succeed"
    );

    let mut batch = framed_unsupported_host_key_session_bind_extension();
    batch.extend(framed_sign_request(
        &test_ed25519_key_blob(),
        b"test data",
        0,
    ));
    stream.write_all(&batch).await.unwrap();

    assert_eq!(
        read_framed_response_or_eof(&mut stream).await,
        Some(vec![5u8]),
        "expected FAILURE for the second session-bind"
    );
    assert_eq!(
        read_framed_response_or_eof(&mut stream).await,
        None,
        "connection must be closed; the sign must not reuse the first hop's binding"
    );
    assert_eq!(approvals.load(std::sync::atomic::Ordering::SeqCst), 0);

    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_new_connection_served_after_failed_session_bind() {
    setup();
    let (mut agent, _approvals) = counting_approving_agent(vec![test_ed25519_key()]);
    agent.start().unwrap();

    let mut failed = UnixStream::connect(test_socket_path()).await.unwrap();
    failed
        .write_all(&framed_invalid_session_bind_extension())
        .await
        .unwrap();
    assert_eq!(
        read_framed_response_or_eof(&mut failed).await,
        Some(vec![5u8])
    );
    assert_eq!(read_framed_response_or_eof(&mut failed).await, None);
    drop(failed);

    // A local request on a fresh connection is unaffected.
    let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();
    stream
        .write_all(&framed_sign_request(
            &test_ed25519_key_blob(),
            b"test data",
            0,
        ))
        .await
        .unwrap();
    let response = read_framed_response(&mut stream).await;
    assert_eq!(
        response[0], 14,
        "expected SIGN_RESPONSE on a new connection"
    );

    agent.stop();
}

// The three tests below exercise the is_initialized() gating logic end-to-end through a real
// socket connection. BitwardenSSHAgent::new() wires up BitwardenAuthPolicy internally, so passing
// a MockApprovalRequester is sufficient — no manual policy construction is needed.

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_list_request_initialized_keystore_skips_callback() {
    setup();

    // No expectation set for request_list_approval — mockall panics if it is called.
    let mut requester = MockApprovalRequester::new();
    requester
        .expect_request_sign_approval()
        .returning(|_| Ok(true));

    let mut agent = BitwardenSSHAgent::new(InMemoryEncryptedKeyStore::new(), requester);
    // replace() marks the keystore as initialized; the callback must not fire.
    agent.replace(vec![test_ed25519_key()]).unwrap();
    agent.start().unwrap();

    let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();
    stream
        .write_all(&framed_request_identities())
        .await
        .unwrap();
    let response = read_framed_response(&mut stream).await;

    assert_eq!(response[0], 12, "expected IDENTITIES_ANSWER");
    assert_eq!(
        u32::from_be_bytes(response[1..5].try_into().unwrap()),
        1,
        "key should be listed without triggering the list callback"
    );

    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_list_request_uninitialized_keystore_calls_callback_once() {
    setup();

    let mut requester = MockApprovalRequester::new();
    requester
        .expect_request_sign_approval()
        .returning(|_| Ok(true));
    // .once() — mockall fails on drop if the callback is not called exactly once.
    requester
        .expect_request_list_approval()
        .once()
        .returning(|| Ok(true));

    // No replace() called — keystore is uninitialized; the callback must fire exactly once.
    let mut agent = BitwardenSSHAgent::new(InMemoryEncryptedKeyStore::new(), requester);
    agent.start().unwrap();

    let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();
    stream
        .write_all(&framed_request_identities())
        .await
        .unwrap();
    let response = read_framed_response(&mut stream).await;

    assert_eq!(
        response[0], 12,
        "expected IDENTITIES_ANSWER after approved callback"
    );
    assert_eq!(
        u32::from_be_bytes(response[1..5].try_into().unwrap()),
        0,
        "no keys loaded during callback, so list must be empty"
    );

    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_list_request_uninitialized_keystore_denied_returns_failure() {
    setup();

    let mut requester = MockApprovalRequester::new();
    requester
        .expect_request_sign_approval()
        .returning(|_| Ok(true));
    requester
        .expect_request_list_approval()
        .once()
        .returning(|| Ok(false));

    // No replace() called — keystore is uninitialized; the denied callback must yield FAILURE.
    let mut agent = BitwardenSSHAgent::new(InMemoryEncryptedKeyStore::new(), requester);
    agent.start().unwrap();

    let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();
    stream
        .write_all(&framed_request_identities())
        .await
        .unwrap();
    let response = read_framed_response(&mut stream).await;

    assert_eq!(
        response[0], 5,
        "expected FAILURE when list callback is denied"
    );

    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_list_keys_includes_mldsa44_ed25519_key() {
    setup();
    let mut agent = agent_with_keys(vec![test_mldsa44_ed25519_key()]);
    agent.start().unwrap();

    let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();
    stream
        .write_all(&framed_request_identities())
        .await
        .unwrap();
    let response = read_framed_response(&mut stream).await;

    assert_eq!(response[0], 12, "expected IDENTITIES_ANSWER type byte");
    assert_eq!(
        u32::from_be_bytes(response[1..5].try_into().unwrap()),
        1,
        "expected the composite key to be listed"
    );
    assert_eq!(
        parse_first_key_name(&response),
        "Test ML-DSA-44 + Ed25519 Key"
    );

    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_sign_request_mldsa44_ed25519_produces_verifiable_signature() {
    use signature::Verifier as _;

    const TEST_DATA: &[u8] = b"test data";

    setup();
    let mut agent = agent_with_keys(vec![test_mldsa44_ed25519_key()]);
    agent.start().unwrap();

    let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();
    stream
        .write_all(&framed_sign_request(
            &test_mldsa44_ed25519_key_blob(),
            TEST_DATA,
            0,
        ))
        .await
        .unwrap();
    let response = read_framed_response(&mut stream).await;

    assert_eq!(response[0], 14, "expected SIGN_RESPONSE type byte");
    assert_eq!(
        parse_sign_response_algorithm(&response),
        "ssh-mldsa44-ed25519",
        "expected composite algorithm in response"
    );

    let signature = ssh_key::Signature::new(
        ssh_key::Algorithm::MlDsa44Ed25519,
        parse_sign_response_signature(&response),
    )
    .expect("agent signature should be well-formed");
    test_mldsa44_ed25519_public_key()
        .verify(TEST_DATA, &signature)
        .expect("agent signature should verify against the composite public key");

    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_list_keys_includes_mldsa87_p384_key() {
    setup();
    let mut agent = agent_with_keys(vec![test_mldsa87_p384_key()]);
    agent.start().unwrap();

    let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();
    stream
        .write_all(&framed_request_identities())
        .await
        .unwrap();
    let response = read_framed_response(&mut stream).await;

    assert_eq!(response[0], 12, "expected IDENTITIES_ANSWER type byte");
    assert_eq!(
        u32::from_be_bytes(response[1..5].try_into().unwrap()),
        1,
        "expected the composite key to be listed"
    );
    assert_eq!(
        parse_first_key_name(&response),
        "Test ML-DSA-87 + P-384 Key"
    );

    agent.stop();
}

#[serial]
#[tokio::test(flavor = "multi_thread")]
async fn test_sign_request_mldsa87_p384_produces_verifiable_signature() {
    use signature::Verifier as _;

    const TEST_DATA: &[u8] = b"test data";

    setup();
    let mut agent = agent_with_keys(vec![test_mldsa87_p384_key()]);
    agent.start().unwrap();

    let mut stream = UnixStream::connect(test_socket_path()).await.unwrap();
    stream
        .write_all(&framed_sign_request(
            &test_mldsa87_p384_key_blob(),
            TEST_DATA,
            0,
        ))
        .await
        .unwrap();
    let response = read_framed_response(&mut stream).await;

    assert_eq!(response[0], 14, "expected SIGN_RESPONSE type byte");
    assert_eq!(
        parse_sign_response_algorithm(&response),
        "ssh-mldsa87-p384",
        "expected composite algorithm in response"
    );

    let signature = ssh_key::Signature::new(
        ssh_key::Algorithm::MlDsa87P384,
        parse_sign_response_signature(&response),
    )
    .expect("agent signature should be well-formed");
    test_mldsa87_p384_public_key()
        .verify(TEST_DATA, &signature)
        .expect("agent signature should verify against the composite public key");

    agent.stop();
}
