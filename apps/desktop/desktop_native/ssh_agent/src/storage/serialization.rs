//! Serialization and deserialization of SSH key data.
//!
//! This module handles the conversion of [`SSHKeyData`] to and from binary format
//! for secure storage. It uses the `rkyv` crate for efficient zero-copy
//! serialization and deserialization.
//!
//! # Key Format
//!
//! Private keys are stored in OpenSSH PEM format with LF line endings.
//! The serialization process:
//!
//! 1. Converts [`PrivateKey`] to OpenSSH PEM string format
//! 2. Combines with [`PublicKey`], name, and cipher ID into [`SSHKeyDataSerializable`]
//! 3. Serializes to binary using `rkyv`
//!
//! Deserialization reverses this process and validates the key format.

use anyhow::{anyhow, Error};
use rkyv::{deserialize, rancor::Error as RancorError, Archive, Deserialize, Serialize};
use ssh_key::{private::KeypairData, LineEnding};

use super::keydata::SSHKeyData;
use crate::crypto::{PrivateKey, PublicKey};

#[derive(Archive, Serialize, Deserialize, PartialEq)]
struct SSHKeyDataSerializable {
    private_key: String,
    public_key: PublicKey,
    name: String,
    cipher_id: String,
    expires_at_ms: Option<u64>,
}

impl TryFrom<SSHKeyDataSerializable> for SSHKeyData {
    type Error = anyhow::Error;

    fn try_from(key_data: SSHKeyDataSerializable) -> Result<Self, Self::Error> {
        let private_key = parse_key(&key_data.private_key)?;
        let private_key = PrivateKey::try_from(private_key)?;

        Ok(Self {
            private_key,
            public_key: key_data.public_key,
            name: key_data.name,
            cipher_id: key_data.cipher_id,
            expires_at_ms: key_data.expires_at_ms,
        })
    }
}

fn parse_key(pem: &str) -> Result<ssh_key::PrivateKey, Error> {
    match ssh_key::private::PrivateKey::from_openssh(pem) {
        Ok(key) => match key.public_key().to_bytes() {
            Ok(_) => Ok(key),
            Err(e) => Err(anyhow!("Failed to parse public key: {e}")),
        },
        Err(e) => Err(anyhow!("Failed to parse key: {e}")),
    }
}

impl TryFrom<Vec<u8>> for SSHKeyData {
    type Error = anyhow::Error;

    fn try_from(bytes: Vec<u8>) -> Result<Self, Self::Error> {
        let archived = rkyv::access::<ArchivedSSHKeyDataSerializable, RancorError>(&bytes[..])?;
        let serializable = deserialize::<SSHKeyDataSerializable, RancorError>(archived)?;
        SSHKeyData::try_from(serializable)
    }
}

impl TryFrom<SSHKeyData> for Vec<u8> {
    type Error = anyhow::Error;

    fn try_from(key_data: SSHKeyData) -> Result<Self, Self::Error> {
        let private_key = String::try_from(key_data.private_key)?;

        let serializable = SSHKeyDataSerializable {
            private_key,
            public_key: key_data.public_key,
            name: key_data.name,
            cipher_id: key_data.cipher_id,
            expires_at_ms: key_data.expires_at_ms,
        };

        Ok(rkyv::to_bytes::<RancorError>(&serializable)?.to_vec())
    }
}

impl TryFrom<PrivateKey> for String {
    type Error = anyhow::Error;

    fn try_from(key: PrivateKey) -> Result<Self, Self::Error> {
        let keypair_data = match key {
            PrivateKey::Ed25519(kp) => KeypairData::Ed25519(kp),
            PrivateKey::Ecdsa(kp) => KeypairData::Ecdsa(kp),
            PrivateKey::Rsa(kp) => KeypairData::Rsa(kp),
            PrivateKey::MlDsa44Ed25519(kp) => KeypairData::MlDsa44Ed25519(kp),
            PrivateKey::MlDsa87P384(kp) => KeypairData::MlDsa87P384(kp),
        };
        let private_key = ssh_key::PrivateKey::new(keypair_data, "")?;
        Ok(private_key
            .to_openssh(LineEnding::LF)
            .map(|s| s.to_string())?)
    }
}

#[cfg(test)]
mod tests {
    use bitwarden_random::rng;
    use ssh_key::{
        private::{
            EcdsaKeypair, Ed25519Keypair, MlDsa44Ed25519Keypair, MlDsa87P384Keypair, RsaKeypair,
        },
        EcdsaCurve, LineEnding,
    };

    use super::*;
    use crate::crypto::QueryableKeyData;

    const INVALID_KEY: &str = "-----BEGIN OPENSSH PRIVATE KEY-----
invalid_base64_data!!!
-----END OPENSSH PRIVATE KEY-----";

    fn create_valid_ed25519_key_string() -> String {
        let ed25519_keypair = Ed25519Keypair::random(&mut rng());
        let ssh_key =
            ssh_key::PrivateKey::new(ssh_key::private::KeypairData::Ed25519(ed25519_keypair), "")
                .unwrap();
        ssh_key.to_openssh(LineEnding::LF).unwrap().to_string()
    }

    fn create_test_keydata_ed25519() -> SSHKeyData {
        let ed25519_keypair = Ed25519Keypair::random(&mut rng());
        let ssh_key = ssh_key::PrivateKey::new(
            ssh_key::private::KeypairData::Ed25519(ed25519_keypair.clone()),
            "",
        )
        .unwrap();
        let public_key_bytes = ssh_key.public_key().to_bytes().unwrap();

        SSHKeyData {
            private_key: PrivateKey::Ed25519(ed25519_keypair),
            public_key: PublicKey {
                alg: "ssh-ed25519".to_string(),
                blob: public_key_bytes,
            },
            name: "test-key".to_string(),
            cipher_id: "test-cipher-123".to_string(),
            expires_at_ms: None,
        }
    }

    fn create_test_keydata_rsa() -> SSHKeyData {
        let rsa_keypair = RsaKeypair::random(&mut rng(), 2048).unwrap();
        let ssh_key =
            ssh_key::PrivateKey::new(ssh_key::private::KeypairData::Rsa(rsa_keypair.clone()), "")
                .unwrap();
        let public_key_bytes = ssh_key.public_key().to_bytes().unwrap();

        SSHKeyData {
            private_key: PrivateKey::Rsa(rsa_keypair),
            public_key: PublicKey {
                alg: "ssh-rsa".to_string(),
                blob: public_key_bytes,
            },
            name: "test-rsa-key".to_string(),
            cipher_id: "test-cipher-456".to_string(),
            expires_at_ms: None,
        }
    }

    fn create_test_keydata_ecdsa_p256() -> SSHKeyData {
        let keypair = EcdsaKeypair::random(&mut rng(), EcdsaCurve::NistP256).unwrap();
        let ssh_key =
            ssh_key::PrivateKey::new(ssh_key::private::KeypairData::Ecdsa(keypair.clone()), "")
                .unwrap();
        let public_key_bytes = ssh_key.public_key().to_bytes().unwrap();

        SSHKeyData {
            private_key: PrivateKey::Ecdsa(keypair),
            public_key: PublicKey {
                alg: "ecdsa-sha2-nistp256".to_string(),
                blob: public_key_bytes,
            },
            name: "test-ecdsa-p256-key".to_string(),
            cipher_id: "test-cipher-ecdsa".to_string(),
            expires_at_ms: None,
        }
    }

    fn create_test_keydata_mldsa44_ed25519() -> SSHKeyData {
        let keypair = MlDsa44Ed25519Keypair::random(&mut rng()).unwrap();
        let ssh_key = ssh_key::PrivateKey::from(keypair.clone());
        let public_key_bytes = ssh_key.public_key().to_bytes().unwrap();

        SSHKeyData {
            private_key: PrivateKey::MlDsa44Ed25519(keypair),
            public_key: PublicKey {
                alg: "ssh-mldsa44-ed25519".to_string(),
                blob: public_key_bytes,
            },
            name: "test-mldsa44-ed25519-key".to_string(),
            cipher_id: "test-cipher-mldsa44-ed25519".to_string(),
            expires_at_ms: None,
        }
    }

    fn create_test_keydata_mldsa87_p384() -> SSHKeyData {
        let keypair = MlDsa87P384Keypair::random(&mut rng());
        let ssh_key = ssh_key::PrivateKey::from(keypair.clone());
        let public_key_bytes = ssh_key.public_key().to_bytes().unwrap();

        SSHKeyData {
            private_key: PrivateKey::MlDsa87P384(keypair),
            public_key: PublicKey {
                alg: "ssh-mldsa87-p384".to_string(),
                blob: public_key_bytes,
            },
            name: "test-mldsa87-p384-key".to_string(),
            cipher_id: "test-cipher-mldsa87-p384".to_string(),
            expires_at_ms: None,
        }
    }

    #[test]
    fn test_parse_key_valid_ed25519() {
        let key_string = create_valid_ed25519_key_string();
        let result = parse_key(&key_string);
        assert!(result.is_ok());

        let key = result.unwrap();
        assert_eq!(key.algorithm(), ssh_key::Algorithm::Ed25519);
    }

    #[test]
    fn test_parse_key_valid_rsa() {
        let rsa_keypair = RsaKeypair::random(&mut rng(), 2048).unwrap();
        let ssh_key =
            ssh_key::PrivateKey::new(ssh_key::private::KeypairData::Rsa(rsa_keypair), "").unwrap();
        let pem = ssh_key.to_openssh(LineEnding::LF).unwrap().to_string();

        let result = parse_key(&pem);
        assert!(result.is_ok());
    }

    #[test]
    #[should_panic(expected = "Failed to parse key")]
    fn test_parse_key_invalid_key() {
        parse_key(INVALID_KEY).unwrap();
    }

    #[test]
    #[should_panic(expected = "Failed to parse key")]
    fn test_parse_key_empty_string() {
        parse_key("").unwrap();
    }

    #[test]
    fn test_privatekey_ed25519_to_string() {
        let ed25519_keypair = Ed25519Keypair::random(&mut rng());
        let private_key = PrivateKey::Ed25519(ed25519_keypair);

        let pem = String::try_from(private_key).unwrap();
        assert!(pem.contains("BEGIN OPENSSH PRIVATE KEY"));
        assert!(pem.contains("END OPENSSH PRIVATE KEY"));
    }

    #[test]
    fn test_privatekey_rsa_to_string() {
        let rsa_keypair = RsaKeypair::random(&mut rng(), 2048).unwrap();
        let private_key = PrivateKey::Rsa(rsa_keypair);

        let pem = String::try_from(private_key).unwrap();
        assert!(pem.contains("BEGIN OPENSSH PRIVATE KEY"));
        assert!(pem.contains("END OPENSSH PRIVATE KEY"));
    }

    #[test]
    fn test_privatekey_to_string_uses_lf_line_ending() {
        let ed25519_keypair = Ed25519Keypair::random(&mut rng());
        let private_key = PrivateKey::Ed25519(ed25519_keypair);

        let pem = String::try_from(private_key).unwrap();
        // Should use LF (\n), not CRLF (\r\n)
        assert!(!pem.contains("\r\n"));
    }

    #[test]
    fn test_keydataserializable_to_keydata_valid() {
        let key_string = create_valid_ed25519_key_string();
        let serializable = SSHKeyDataSerializable {
            private_key: key_string,
            public_key: PublicKey {
                alg: "ssh-ed25519".to_string(),
                blob: vec![1, 2, 3, 4],
            },
            name: "test".to_string(),
            cipher_id: "cipher-123".to_string(),
            expires_at_ms: None,
        };

        let result = SSHKeyData::try_from(serializable);
        assert!(result.is_ok());
    }

    #[test]
    #[should_panic(expected = "Failed to parse key")]
    fn test_keydataserializable_to_keydata_invalid_key() {
        let serializable = SSHKeyDataSerializable {
            private_key: INVALID_KEY.to_string(),
            public_key: PublicKey {
                alg: "ssh-ed25519".to_string(),
                blob: vec![1, 2, 3, 4],
            },
            name: "test".to_string(),
            cipher_id: "cipher-123".to_string(),
            expires_at_ms: None,
        };

        SSHKeyData::try_from(serializable).unwrap();
    }

    #[test]
    #[should_panic(expected = "subtree pointer overran range")]
    fn test_keydata_from_corrupted_bytes() {
        let corrupted_bytes = vec![0u8, 1, 2, 3, 4, 5];
        SSHKeyData::try_from(corrupted_bytes).unwrap();
    }

    #[test]
    #[should_panic(expected = "subtree pointer overran range")]
    fn test_keydata_from_empty_bytes() {
        let empty_bytes: Vec<u8> = vec![];
        SSHKeyData::try_from(empty_bytes).unwrap();
    }

    #[test]
    fn test_keydata_ed25519_to_from_bytes() {
        let original = create_test_keydata_ed25519();

        let bytes: Vec<u8> = original.clone().try_into().unwrap();
        let restored: SSHKeyData = bytes.try_into().unwrap();

        assert_eq!(restored.name(), original.name());
        assert_eq!(restored.cipher_id(), original.cipher_id());
        assert_eq!(restored.public_key(), original.public_key());
        assert_eq!(restored.private_key(), original.private_key());
    }

    #[test]
    fn test_keydata_expiry_survives_to_from_bytes() {
        let original = create_test_keydata_ed25519().with_expiry(Some(1_234));

        let bytes: Vec<u8> = original.try_into().unwrap();
        let restored: SSHKeyData = bytes.try_into().unwrap();

        assert_eq!(restored.expires_at_ms(), Some(1_234));
    }

    #[test]
    fn test_keydata_rsa_to_from_bytes() {
        let original = create_test_keydata_rsa();

        let bytes: Vec<u8> = original.clone().try_into().unwrap();
        let restored: SSHKeyData = bytes.try_into().unwrap();

        assert_eq!(restored.name(), original.name());
        assert_eq!(restored.cipher_id(), original.cipher_id());
        assert_eq!(restored.public_key(), original.public_key());
        assert_eq!(restored.private_key(), original.private_key());
    }

    #[test]
    fn test_privatekey_ecdsa_to_string() {
        let keypair = EcdsaKeypair::random(&mut rng(), EcdsaCurve::NistP256).unwrap();
        let private_key = PrivateKey::Ecdsa(keypair);

        let pem = String::try_from(private_key).unwrap();
        assert!(pem.contains("BEGIN OPENSSH PRIVATE KEY"));
        assert!(pem.contains("END OPENSSH PRIVATE KEY"));
    }

    #[test]
    fn test_keydata_ecdsa_to_from_bytes() {
        let original = create_test_keydata_ecdsa_p256();

        let bytes: Vec<u8> = original.clone().try_into().unwrap();
        let restored: SSHKeyData = bytes.try_into().unwrap();

        assert_eq!(restored.name(), original.name());
        assert_eq!(restored.cipher_id(), original.cipher_id());
        assert_eq!(restored.public_key(), original.public_key());
        assert_eq!(restored.private_key(), original.private_key());
    }

    #[test]
    fn test_privatekey_mldsa44_ed25519_to_string() {
        let keypair = MlDsa44Ed25519Keypair::random(&mut rng()).unwrap();
        let private_key = PrivateKey::MlDsa44Ed25519(keypair);

        let pem = String::try_from(private_key).unwrap();
        assert!(pem.contains("BEGIN OPENSSH PRIVATE KEY"));
        assert!(pem.contains("END OPENSSH PRIVATE KEY"));
    }

    #[test]
    fn test_keydata_mldsa44_ed25519_to_from_bytes() {
        let original = create_test_keydata_mldsa44_ed25519();

        let bytes: Vec<u8> = original.clone().try_into().unwrap();
        let restored: SSHKeyData = bytes.try_into().unwrap();

        assert_eq!(restored.name(), original.name());
        assert_eq!(restored.cipher_id(), original.cipher_id());
        assert_eq!(restored.public_key(), original.public_key());
        assert_eq!(restored.private_key(), original.private_key());
    }

    #[test]
    fn test_privatekey_mldsa87_p384_to_string() {
        let keypair = MlDsa87P384Keypair::random(&mut rng());
        let private_key = PrivateKey::MlDsa87P384(keypair);

        let pem = String::try_from(private_key).unwrap();
        assert!(pem.contains("BEGIN OPENSSH PRIVATE KEY"));
        assert!(pem.contains("END OPENSSH PRIVATE KEY"));
    }

    #[test]
    fn test_keydata_mldsa87_p384_to_from_bytes() {
        let original = create_test_keydata_mldsa87_p384();

        let bytes: Vec<u8> = original.clone().try_into().unwrap();
        let restored: SSHKeyData = bytes.try_into().unwrap();

        assert_eq!(restored.name(), original.name());
        assert_eq!(restored.cipher_id(), original.cipher_id());
        assert_eq!(restored.public_key(), original.public_key());
        assert_eq!(restored.private_key(), original.private_key());
    }
}
