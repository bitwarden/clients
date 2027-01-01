//! Shared helpers for integration tests

use std::sync::OnceLock;

use bitwarden_random::rng;
use ssh_agent::{
    ApprovalError, ApprovalRequester, BitwardenSSHAgent, InMemoryEncryptedKeyStore, SSHKeyData,
    SignApprovalRequest,
};

// Unencrypted Ed25519 test key for testing only
const TEST_ED25519_PEM: &str = "-----BEGIN OPENSSH PRIVATE KEY-----
b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW
QyNTUxOQAAACAOYor3+kyAsXYs2sGikmUuhpxmVf2hAGd2TK7KwN4N9gAAAJj79ujB+/bo
wQAAAAtzc2gtZWQyNTUxOQAAACAOYor3+kyAsXYs2sGikmUuhpxmVf2hAGd2TK7KwN4N9g
AAAEAgAQkLDKjON00XO+Y09BoIBuQsAXAx6HUhQoTEodVzig5iivf6TICxdizawaKSZS6G
nGZV/aEAZ3ZMrsrA3g32AAAAEHRlc3RAZXhhbXBsZS5jb20BAgMEBQ==
-----END OPENSSH PRIVATE KEY-----";

// Unencrypted P-256 ECDSA test key for testing only
const TEST_ECDSA_P256_PEM: &str = "-----BEGIN OPENSSH PRIVATE KEY-----
b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAaAAAABNlY2RzYS
1zaGEyLW5pc3RwMjU2AAAACG5pc3RwMjU2AAAAQQTxTFl3YbkQx1hDBpxzYXjxtxbWALAX
l0J/uTOH7xp26qd/ZGDhXRyA9rev8RSYWUOHCeXWM1UfBD+/O6Q//Bg1AAAAsMdG2sXHRt
rFAAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBPFMWXdhuRDHWEMG
nHNhePG3FtYAsBeXQn+5M4fvGnbqp39kYOFdHID2t6/xFJhZQ4cJ5dYzVR8EP787pD/8GD
UAAAAhAKXjTrT6GTWhZjcgIDXAqy+WfYZfcPn7qN2+KvztRxwhAAAAEHRlc3RAZXhhbXBs
ZS5jb20BAgMEBQYH
-----END OPENSSH PRIVATE KEY-----";

// Unencrypted P-384 ECDSA test key for testing only
const TEST_ECDSA_P384_PEM: &str = "-----BEGIN OPENSSH PRIVATE KEY-----
b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAiAAAABNlY2RzYS
1zaGEyLW5pc3RwMzg0AAAACG5pc3RwMzg0AAAAYQT/SPsICrjmTLm23gbxFnlXVWHssN+u
l/xsmWByfXe69mFpZ51JZBixP+D/3RIHY8BGJtI63WTGT5ufZrA3WoqQxanfz1uloieBuD
mQaCa63p0BnXiN1LeEXIn2KV8pzfUAAADgFQsp3BULKdwAAAATZWNkc2Etc2hhMi1uaXN0
cDM4NAAAAAhuaXN0cDM4NAAAAGEE/0j7CAq45ky5tt4G8RZ5V1Vh7LDfrpf8bJlgcn13uv
ZhaWedSWQYsT/g/90SB2PARibSOt1kxk+bn2awN1qKkMWp389bpaIngbg5kGgmut6dAZ14
jdS3hFyJ9ilfKc31AAAAMQCG/ISb7T9VU6GgQcX1Rgg7W8vTe8gOV7GC7eN+99fb0hkAHM
PVZD+gsWkn/amWSqYAAAAQdGVzdEBleGFtcGxlLmNvbQECAwQFBgc=
-----END OPENSSH PRIVATE KEY-----";

// Unencrypted P-521 ECDSA test key for testing only
const TEST_ECDSA_P521_PEM: &str = "-----BEGIN OPENSSH PRIVATE KEY-----
b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAArAAAABNlY2RzYS
1zaGEyLW5pc3RwNTIxAAAACG5pc3RwNTIxAAAAhQQAryIPEoVINPnTwKClFZzKsQZL1zSN
L2Ym0RCgCLynP3/HHWm83bGJZSduxxbaZWWqLsbkqZC5Vol5IvlaY7afJMIB4d7g8kx+VA
GWTPdaIE212/5MzpLSeO+CZfmx0stYR2mJvlcAoJEAVdHHrluGQHbQOCr9m4y/TgCLrgMU
DUaw5J0AAAEQuqcPQ7qnD0MAAAATZWNkc2Etc2hhMi1uaXN0cDUyMQAAAAhuaXN0cDUyMQ
AAAIUEAK8iDxKFSDT508CgpRWcyrEGS9c0jS9mJtEQoAi8pz9/xx1pvN2xiWUnbscW2mVl
qi7G5KmQuVaJeSL5WmO2nyTCAeHe4PJMflQBlkz3WiBNtdv+TM6S0njvgmX5sdLLWEdpib
5XAKCRAFXRx65bhkB20Dgq/ZuMv04Ai64DFA1GsOSdAAAAQgE5o4px5ogVApLd4CId9HoD
q0pHQsJZqdLrnH8xAUB24nkyl0y5VBN+vSiK0gXbkKl++pWdihdvcmOWLVxJrbpBvAAAAB
B0ZXN0QGV4YW1wbGUuY29tAQI=
-----END OPENSSH PRIVATE KEY-----";

// Unencrypted 2048-bit RSA test key for testing only
const TEST_RSA_PEM: &str = "-----BEGIN OPENSSH PRIVATE KEY-----
b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAABFwAAAAdzc2gtcn
NhAAAAAwEAAQAAAQEA8nnAt1NQAzh5C6lybBVgdfmhxL96Jddpl0Z4vlb7iysdW5oj7b09
rWUpQmPrW+Qpc+pJWVF++FQvjyEtTQwV/FHJsqYMZIpS98dQVWC1IZeQbPdsa3Ey5YmM3S
/tf9UpqCcKG5J2ZJYeayVSerfRZFKgMhu8wmLaGxPk153Z5lj6RkBFE28j058ivN55IZcX
hd0qvbDIpvCV9W1Qo4x/ia7es3se3kJc+IwXu/rkE5KM0RDVzLmuZ5R1wOMXcTZ4ceG9by
viJXvSIb6CYE1zGMt5gFvLtNHTyzExqtpsLe3DfufzSl5wN1HcRDcLyU949Lvf6XxHqWfc
aWm26q3nYQAAA8j0V6qC9FeqggAAAAdzc2gtcnNhAAABAQDyecC3U1ADOHkLqXJsFWB1+a
HEv3ol12mXRni+VvuLKx1bmiPtvT2tZSlCY+tb5Clz6klZUX74VC+PIS1NDBX8Ucmypgxk
ilL3x1BVYLUhl5Bs92xrcTLliYzdL+1/1SmoJwobknZklh5rJVJ6t9FkUqAyG7zCYtobE+
TXndnmWPpGQEUTbyPTnyK83nkhlxeF3Sq9sMim8JX1bVCjjH+Jrt6zex7eQlz4jBe7+uQT
kozRENXMua5nlHXA4xdxNnhx4b1vK+Ile9IhvoJgTXMYy3mAW8u00dPLMTGq2mwt7cN+5/
NKXnA3UdxENwvJT3j0u9/pfEepZ9xpabbqredhAAAAAwEAAQAAAQBQ/yLFGmtr5/1nS98R
A8MJJa5IDr46zc5T3hKPYnb8chaIduDxlXl45oX1y3Lfa0P9mJGP6I1FXrnUUfzT8+mUM6
3wo08YdqxoYIgRPRDEe+CexbfN3C5oRp5rdIsdXJNhvEjAFRi/WPYoTHtUyvqDTKZ+lo1j
UaoRyX90FyKmswPR9dcG130M4MrKYWA8rz7XtnMaR1IbLb3AnlfOhfMKsOWklgNPBpDAoH
HMeYVBhva+LN2+VpRVnLaZ2yM747UEMJymLR6gvVN+uAyOMZscOJ8wNKhnf59UfEZummA1
k1Q+H+bkCoOcpx8MqT7mad+5dMCvU5oyGnjhZ00srEzBAAAAgDVKPCR0n4IC/wUCaPmniw
x+H5HxG4NPRxdKQegRxCZjpZxxNFFbO3Kxfu/kppkAR9kI3y7OEszYJvDnnz69h+S2UBww
Bdnv6VzEtAysx98X70KyoA4fUa8l1D6wNwwjC1Mfty6vsJ7fH8NylzlhkpiBt2ZmqvD4fz
rJoMCqGE2PAAAAgQD7Vx7zZ+1xr+fzdmVEA5/NVFXLd7BmSDndUeUmOX1dlc1MH93PYtC6
eoByaz9J/bibbJtExyBPq2J7yQbx/6tp4BJ1WkJNhNKfc1gNYiY0mhbV5/TOZOu33IcOk+
USl3hJCuja+cL5O+txPUoxp+5CWx0yb69jTbYdjiz5eCj7dQAAAIEA9viPLqCgGdXoNXWS
8y/XETvN4EVFg2kleUcabSb2jrJ9hEr6ERJ1bRWtIbnwHC2QUNjXF+41MYBbjpbf+BVEsl
SP5DsnXG3RJCI4fE9sUM81avDnDXKbDH7IgbqRc8hHnhQnE2d2wBnpiDedVu4m6BKTGWKM
vt8T5DsruwPs+r0AAAAQdGVzdEBleGFtcGxlLmNvbQECAw==
-----END OPENSSH PRIVATE KEY-----";

pub fn init_tracing() {
    let _ = tracing_subscriber::fmt().with_test_writer().try_init();
}

pub fn always_approving_agent(
) -> BitwardenSSHAgent<InMemoryEncryptedKeyStore, MockApprovalRequester> {
    let mut requester = MockApprovalRequester::new();
    requester
        .expect_request_sign_approval()
        .returning(|_| Ok(true));
    requester
        .expect_request_list_approval()
        .returning(|| Ok(true));
    BitwardenSSHAgent::new(InMemoryEncryptedKeyStore::new(), requester)
}

pub fn agent_with_keys(
    keys: Vec<SSHKeyData>,
) -> BitwardenSSHAgent<InMemoryEncryptedKeyStore, MockApprovalRequester> {
    let agent = always_approving_agent();
    agent.replace(keys).expect("failed to replace test keys");
    agent
}

pub fn test_ed25519_key() -> SSHKeyData {
    SSHKeyData::from_private_key_pem(
        TEST_ED25519_PEM,
        "Test Key".to_string(),
        "cipher-test-1".to_string(),
    )
    .expect("test PEM should be valid")
}

/// Returns the SSH wire-format public key blob for the test Ed25519 key.
pub fn test_ed25519_key_blob() -> Vec<u8> {
    ssh_key::PrivateKey::from_openssh(TEST_ED25519_PEM)
        .expect("test PEM should be valid")
        .public_key()
        .to_bytes()
        .expect("ed25519 public key encoding should succeed")
}

pub fn test_rsa_key() -> SSHKeyData {
    SSHKeyData::from_private_key_pem(
        TEST_RSA_PEM,
        "Test RSA Key".to_string(),
        "cipher-rsa-1".to_string(),
    )
    .expect("test RSA PEM should be valid")
}

/// Returns the SSH wire-format public key blob for the test RSA key.
pub fn test_rsa_key_blob() -> Vec<u8> {
    ssh_key::PrivateKey::from_openssh(TEST_RSA_PEM)
        .expect("test RSA PEM should be valid")
        .public_key()
        .to_bytes()
        .expect("RSA public key encoding should succeed")
}

/// Seed for the `ssh-mldsa44-ed25519` test key.
///
/// Both halves of a composite private key are seeds, so a fixed 64-byte value yields a stable
/// test key without a multi-kilobyte PEM literal.
const TEST_MLDSA44_ED25519_SEED: &[u8; 64] = &[0x2a; 64];

fn test_mldsa44_ed25519_private_key() -> ssh_key::PrivateKey {
    let keypair = ssh_key::private::MlDsa44Ed25519Keypair::from_seed(TEST_MLDSA44_ED25519_SEED);
    ssh_key::PrivateKey::from(keypair)
}

pub fn test_mldsa44_ed25519_key() -> SSHKeyData {
    let pem = test_mldsa44_ed25519_private_key()
        .to_openssh(ssh_key::LineEnding::LF)
        .expect("composite key should encode to OpenSSH")
        .to_string();

    SSHKeyData::from_private_key_pem(
        &pem,
        "Test ML-DSA-44 + Ed25519 Key".to_string(),
        "cipher-mldsa44-ed25519".to_string(),
    )
    .expect("composite test key should be importable")
}

/// Returns the SSH wire-format public key blob for the test composite key.
pub fn test_mldsa44_ed25519_key_blob() -> Vec<u8> {
    test_mldsa44_ed25519_private_key()
        .public_key()
        .to_bytes()
        .expect("composite public key encoding should succeed")
}

/// Returns the public key of the test composite key, for verifying agent signatures.
pub fn test_mldsa44_ed25519_public_key() -> ssh_key::public::MlDsa44Ed25519PublicKey {
    test_mldsa44_ed25519_private_key()
        .key_data()
        .mldsa44_ed25519()
        .expect("composite key data")
        .into()
}

/// Key for the `ssh-mldsa87-p384` tests, generated once per test binary.
///
/// The composite private key has no seed constructor, so one random key is shared by the key,
/// blob and public key helpers.
fn test_mldsa87_p384_private_key() -> &'static ssh_key::PrivateKey {
    use ssh_key::Generate;

    static KEY: OnceLock<ssh_key::PrivateKey> = OnceLock::new();

    KEY.get_or_init(|| {
        ssh_key::PrivateKey::from(ssh_key::private::MlDsa87P384Keypair::generate_from_rng(
            &mut rng(),
        ))
    })
}

pub fn test_mldsa87_p384_key() -> SSHKeyData {
    let pem = test_mldsa87_p384_private_key()
        .to_openssh(ssh_key::LineEnding::LF)
        .expect("composite key should encode to OpenSSH")
        .to_string();

    SSHKeyData::from_private_key_pem(
        &pem,
        "Test ML-DSA-87 + P-384 Key".to_string(),
        "cipher-mldsa87-p384".to_string(),
    )
    .expect("composite test key should be importable")
}

/// Returns the SSH wire-format public key blob for the test ML-DSA-87 + P-384 key.
pub fn test_mldsa87_p384_key_blob() -> Vec<u8> {
    test_mldsa87_p384_private_key()
        .public_key()
        .to_bytes()
        .expect("composite public key encoding should succeed")
}

/// Returns the public key of the test ML-DSA-87 + P-384 key, for verifying agent signatures.
pub fn test_mldsa87_p384_public_key() -> ssh_key::public::MlDsa87P384PublicKey {
    test_mldsa87_p384_private_key()
        .key_data()
        .mldsa87_p384()
        .expect("composite key data")
        .into()
}

pub fn test_ecdsa_p256_key() -> SSHKeyData {
    SSHKeyData::from_private_key_pem(
        TEST_ECDSA_P256_PEM,
        "Test ECDSA P-256 Key".to_string(),
        "cipher-ecdsa-p256".to_string(),
    )
    .expect("test ECDSA P-256 PEM should be valid")
}

/// Returns the SSH wire-format public key blob for the test ECDSA P-256 key.
pub fn test_ecdsa_p256_key_blob() -> Vec<u8> {
    ssh_key::PrivateKey::from_openssh(TEST_ECDSA_P256_PEM)
        .expect("test ECDSA P-256 PEM should be valid")
        .public_key()
        .to_bytes()
        .expect("ECDSA P-256 public key encoding should succeed")
}

pub fn test_ecdsa_p384_key() -> SSHKeyData {
    SSHKeyData::from_private_key_pem(
        TEST_ECDSA_P384_PEM,
        "Test ECDSA P-384 Key".to_string(),
        "cipher-ecdsa-p384".to_string(),
    )
    .expect("test ECDSA P-384 PEM should be valid")
}

/// Returns the SSH wire-format public key blob for the test ECDSA P-384 key.
pub fn test_ecdsa_p384_key_blob() -> Vec<u8> {
    ssh_key::PrivateKey::from_openssh(TEST_ECDSA_P384_PEM)
        .expect("test ECDSA P-384 PEM should be valid")
        .public_key()
        .to_bytes()
        .expect("ECDSA P-384 public key encoding should succeed")
}

pub fn test_ecdsa_p521_key() -> SSHKeyData {
    SSHKeyData::from_private_key_pem(
        TEST_ECDSA_P521_PEM,
        "Test ECDSA P-521 Key".to_string(),
        "cipher-ecdsa-p521".to_string(),
    )
    .expect("test ECDSA P-521 PEM should be valid")
}

/// Returns the SSH wire-format public key blob for the test ECDSA P-521 key.
pub fn test_ecdsa_p521_key_blob() -> Vec<u8> {
    ssh_key::PrivateKey::from_openssh(TEST_ECDSA_P521_PEM)
        .expect("test ECDSA P-521 PEM should be valid")
        .public_key()
        .to_bytes()
        .expect("ECDSA P-521 public key encoding should succeed")
}

/// Returns a public key blob with an unsupported algorithm (DSA).
// The blob only needs the algorithm-name prefix to trigger a keystore lookup; no valid DSA key
// material is required because the agent returns FAILURE as soon as it cannot find the key.
pub fn unsupported_dsa_key_blob() -> Vec<u8> {
    let alg = b"ssh-dss";
    let mut blob = Vec::new();
    blob.extend_from_slice(&(alg.len() as u32).to_be_bytes());
    blob.extend_from_slice(alg);
    blob
}

/// Builds a framed SSH REQUEST_IDENTITIES message (type byte 11).
pub fn framed_request_identities() -> Vec<u8> {
    let mut frame = 1u32.to_be_bytes().to_vec();
    frame.push(11u8);
    frame
}

/// Builds a framed SSH SIGN_REQUEST message (type byte 13).
pub fn framed_sign_request(blob: &[u8], data: &[u8], flags: u32) -> Vec<u8> {
    let mut body = vec![13u8]; // SSH2_AGENTC_SIGN_REQUEST
    body.extend_from_slice(&(blob.len() as u32).to_be_bytes());
    body.extend_from_slice(blob);
    body.extend_from_slice(&(data.len() as u32).to_be_bytes());
    body.extend_from_slice(data);
    body.extend_from_slice(&flags.to_be_bytes());

    let mut framed = (body.len() as u32).to_be_bytes().to_vec();
    framed.extend(body);
    framed
}

/// Extracts the algorithm name string from a SIGN_RESPONSE body.
///
/// SIGN_RESPONSE layout (after `read_framed_response`):
/// - byte 0:   type (14)
/// - bytes 1–4: outer signature string length
/// - bytes 5–8: algorithm name length
/// - bytes 9..: algorithm name
pub fn parse_sign_response_algorithm(response: &[u8]) -> String {
    let alg_len = u32::from_be_bytes(response[5..9].try_into().expect("4-byte slice")) as usize;
    String::from_utf8(response[9..9 + alg_len].to_vec()).expect("valid UTF-8 algorithm name")
}

/// Extracts the raw signature bytes from a `SIGN_RESPONSE` message.
pub fn parse_sign_response_signature(response: &[u8]) -> Vec<u8> {
    let alg_len = u32::from_be_bytes(response[5..9].try_into().expect("4-byte slice")) as usize;
    let sig_len_offset = 9 + alg_len;
    let sig_len = u32::from_be_bytes(
        response[sig_len_offset..sig_len_offset + 4]
            .try_into()
            .expect("4-byte slice"),
    ) as usize;

    response[sig_len_offset + 4..sig_len_offset + 4 + sig_len].to_vec()
}

/// Creates an agent whose approval handler always denies sign requests.
pub fn always_denying_agent() -> BitwardenSSHAgent<InMemoryEncryptedKeyStore, MockApprovalRequester>
{
    let mut requester = MockApprovalRequester::new();
    requester
        .expect_request_sign_approval()
        .returning(|_| Ok(false));
    requester
        .expect_request_list_approval()
        .returning(|| Ok(false));
    BitwardenSSHAgent::new(InMemoryEncryptedKeyStore::new(), requester)
}

/// Reads a single length-prefixed response frame from any async reader.
pub async fn read_framed_response<R>(reader: &mut R) -> Vec<u8>
where
    R: tokio::io::AsyncRead + Unpin,
{
    use tokio::io::AsyncReadExt;
    let mut len_buf = [0u8; 4];
    reader
        .read_exact(&mut len_buf)
        .await
        .expect("failed to read response length");
    let len = u32::from_be_bytes(len_buf) as usize;
    let mut body = vec![0u8; len];
    reader
        .read_exact(&mut body)
        .await
        .expect("failed to read response body");
    body
}

/// Parses the human-readable name of the first key from an IDENTITIES_ANSWER body.
pub fn parse_first_key_name(response: &[u8]) -> String {
    // byte 0: type; bytes 1-4: count; then for each key: [4-byte blob_len][blob][4-byte
    // name_len][name]
    let blob_len = u32::from_be_bytes(response[5..9].try_into().expect("4-byte slice")) as usize;
    let name_offset = 9 + blob_len;
    let name_len = u32::from_be_bytes(
        response[name_offset..name_offset + 4]
            .try_into()
            .expect("4-byte slice"),
    ) as usize;
    String::from_utf8(response[name_offset + 4..name_offset + 4 + name_len].to_vec())
        .expect("valid UTF-8 key name")
}

mockall::mock! {
    pub ApprovalRequester {}

    #[async_trait::async_trait]
    impl ApprovalRequester for ApprovalRequester {
        async fn request_sign_approval(
            &self,
            request: SignApprovalRequest,
        ) -> Result<bool, ApprovalError>;

        async fn request_list_approval(&self) -> Result<bool, ApprovalError>;
    }
}

fn write_ssh_string(buf: &mut Vec<u8>, data: &[u8]) {
    buf.extend_from_slice(&(data.len() as u32).to_be_bytes());
    buf.extend_from_slice(data);
}

/// Builds a session-bind payload signed by `host_key` (any key type `ssh-key` can sign with).
fn make_session_bind_payload(
    host_key: &ssh_key::PrivateKey,
    session_id: &[u8],
    is_forwarding: bool,
) -> Vec<u8> {
    let hostkey_bytes = host_key
        .public_key()
        .to_bytes()
        .expect("conversion to bytes not to fail.");
    // `PrivateKey` has an inherent SSHSIG `sign`, so call the raw `Signer` impl explicitly.
    let sig: ssh_key::Signature = signature::Signer::sign(host_key.key_data(), session_id);

    let mut sig_outer = Vec::new();
    write_ssh_string(&mut sig_outer, sig.algorithm().as_str().as_bytes());
    write_ssh_string(&mut sig_outer, sig.as_bytes());

    let mut payload = Vec::new();
    write_ssh_string(&mut payload, &hostkey_bytes);
    write_ssh_string(&mut payload, session_id);
    write_ssh_string(&mut payload, &sig_outer);
    payload.push(u8::from(is_forwarding));
    payload
}

/// Wraps a raw session-bind payload in a framed EXTENSION message.
fn framed_session_bind_payload(bind_payload: &[u8]) -> Vec<u8> {
    let name = b"session-bind@openssh.com";
    let mut msg = vec![27u8]; // SSH2_AGENTC_EXTENSION
    write_ssh_string(&mut msg, name);
    msg.extend_from_slice(bind_payload);

    let mut framed = (msg.len() as u32).to_be_bytes().to_vec();
    framed.extend(msg);
    framed
}

/// Builds a framed EXTENSION message containing a valid Ed25519 session-bind payload.
pub fn framed_session_bind_extension(is_forwarding: bool) -> Vec<u8> {
    use bitwarden_random::rng;
    use ssh_key::Algorithm;

    let host_key = ssh_key::PrivateKey::random(&mut rng(), Algorithm::Ed25519)
        .expect("key generation not to fail.");
    framed_session_bind_extension_with_key(&host_key, is_forwarding)
}

/// Builds a framed EXTENSION message containing a valid session-bind payload signed by
/// `host_key`.
pub fn framed_session_bind_extension_with_key(
    host_key: &ssh_key::PrivateKey,
    is_forwarding: bool,
) -> Vec<u8> {
    framed_session_bind_payload(&make_session_bind_payload(
        host_key,
        &[0x42u8; 32],
        is_forwarding,
    ))
}

/// Generates a random ECDSA host key on `curve`.
pub fn random_ecdsa_host_key(curve: ssh_key::EcdsaCurve) -> ssh_key::PrivateKey {
    use bitwarden_random::rng;
    use ssh_key::Algorithm;

    ssh_key::PrivateKey::random(&mut rng(), Algorithm::Ecdsa { curve })
        .expect("key generation not to fail.")
}

/// Builds a framed session-bind EXTENSION whose host key (`sk-ssh-ed25519@openssh.com`) is
/// well-formed but not a supported session-bind host key type.
pub fn framed_unsupported_host_key_session_bind_extension() -> Vec<u8> {
    const SK_ED25519: &[u8] = b"sk-ssh-ed25519@openssh.com";
    let mut hostkey_bytes = Vec::new();
    write_ssh_string(&mut hostkey_bytes, SK_ED25519);
    write_ssh_string(&mut hostkey_bytes, &[0x01u8; 32]);
    write_ssh_string(&mut hostkey_bytes, b"ssh:");

    let mut sig_outer = Vec::new();
    write_ssh_string(&mut sig_outer, SK_ED25519);
    write_ssh_string(&mut sig_outer, &[0u8; 64]);

    let mut payload = Vec::new();
    write_ssh_string(&mut payload, &hostkey_bytes);
    write_ssh_string(&mut payload, &[0x42u8; 32]);
    write_ssh_string(&mut payload, &sig_outer);
    payload.push(1u8);
    framed_session_bind_payload(&payload)
}

/// Reads a single length-prefixed response frame, or returns `None` if the server closed the
/// connection.
pub async fn read_framed_response_or_eof<R>(reader: &mut R) -> Option<Vec<u8>>
where
    R: tokio::io::AsyncRead + Unpin,
{
    use tokio::io::AsyncReadExt;
    let mut len_buf = [0u8; 4];
    tokio::time::timeout(
        std::time::Duration::from_secs(5),
        reader.read_exact(&mut len_buf),
    )
    .await
    .expect("timed out waiting for the agent")
    .ok()?;
    let mut body = vec![0u8; u32::from_be_bytes(len_buf) as usize];
    reader.read_exact(&mut body).await.ok()?;
    Some(body)
}

/// Creates an agent with `keys` that approves every request and counts approval calls.
///
/// Approving (rather than panicking on an unexpected call) matters: a panic inside the agent's
/// connection task would close the connection and look like the expected fail-closed behavior.
pub fn counting_approving_agent(
    keys: Vec<SSHKeyData>,
) -> (
    BitwardenSSHAgent<InMemoryEncryptedKeyStore, MockApprovalRequester>,
    std::sync::Arc<std::sync::atomic::AtomicUsize>,
) {
    use std::sync::{
        atomic::{AtomicUsize, Ordering},
        Arc,
    };

    let calls = Arc::new(AtomicUsize::new(0));
    let mut requester = MockApprovalRequester::new();
    let sign_calls = calls.clone();
    requester
        .expect_request_sign_approval()
        .returning(move |_| {
            sign_calls.fetch_add(1, Ordering::SeqCst);
            Ok(true)
        });
    let list_calls = calls.clone();
    requester.expect_request_list_approval().returning(move || {
        list_calls.fetch_add(1, Ordering::SeqCst);
        Ok(true)
    });
    let agent = BitwardenSSHAgent::new(InMemoryEncryptedKeyStore::new(), requester);
    agent.replace(keys).expect("failed to replace test keys");
    (agent, calls)
}

/// Builds a framed EXTENSION message with the session-bind name but a garbage payload.
pub fn framed_invalid_session_bind_extension() -> Vec<u8> {
    let name = b"session-bind@openssh.com";
    let garbage = [0xDE, 0xAD, 0xBE, 0xEF];
    let mut msg = vec![27u8]; // SSH2_AGENTC_EXTENSION
    write_ssh_string(&mut msg, name);
    msg.extend_from_slice(&garbage);

    let mut framed = (msg.len() as u32).to_be_bytes().to_vec();
    framed.extend(msg);
    framed
}
