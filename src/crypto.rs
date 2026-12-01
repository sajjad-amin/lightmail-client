use aes_gcm::{
    Aes256Gcm, Nonce,
    aead::{Aead, KeyInit},
};
use base64::Engine;
use sha2::{Digest, Sha256};

use crate::error::AppError;

const NONCE_LEN: usize = 12;

/// Encrypts `plaintext` with AES-256-GCM using a fresh random 96-bit nonce.
/// Output format: `[12-byte nonce || ciphertext+tag]`.
pub fn encrypt_secret(key: &[u8; 32], plaintext: &[u8]) -> Result<Vec<u8>, AppError> {
    let cipher = Aes256Gcm::new_from_slice(key)
        .map_err(|e| AppError::Internal(format!("cipher init failed: {e}")))?;

    let mut nonce_bytes = [0u8; NONCE_LEN];
    rand::fill(&mut nonce_bytes);
    let nonce = Nonce::from(nonce_bytes);

    let ciphertext = cipher
        .encrypt(&nonce, plaintext)
        .map_err(|e| AppError::Internal(format!("encryption failed: {e}")))?;

    let mut out = Vec::with_capacity(NONCE_LEN + ciphertext.len());
    out.extend_from_slice(&nonce_bytes);
    out.extend_from_slice(&ciphertext);
    Ok(out)
}

/// Decrypts `[12-byte nonce || ciphertext+tag]` produced by `encrypt_secret`.
pub fn decrypt_secret(key: &[u8; 32], blob: &[u8]) -> Result<Vec<u8>, AppError> {
    if blob.len() <= NONCE_LEN {
        return Err(AppError::Internal("corrupted encrypted secret".into()));
    }
    let (nonce_bytes, ciphertext) = blob.split_at(NONCE_LEN);
    let cipher = Aes256Gcm::new_from_slice(key)
        .map_err(|e| AppError::Internal(format!("cipher init failed: {e}")))?;
    let nonce = Nonce::try_from(nonce_bytes)
        .map_err(|_| AppError::Internal("invalid nonce length".into()))?;

    cipher
        .decrypt(&nonce, ciphertext)
        .map_err(|_| AppError::Internal("failed to decrypt stored credential".into()))
}

/// Generates a 256-bit cryptographically random URL-safe token for browser cookies.
pub fn generate_session_token() -> String {
    let mut bytes = [0u8; 32];
    rand::fill(&mut bytes);
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

/// Computes the hex-encoded SHA-256 hash of a raw session token for SQLite storage.
pub fn hash_session_token(token: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(token.as_bytes());
    hex::encode(hasher.finalize())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aes_gcm_roundtrip_and_tamper_detection() {
        let key = [42u8; 32];
        let secret = b"super-secret-jmap-password";

        let encrypted = encrypt_secret(&key, secret).unwrap();
        assert_ne!(&encrypted[NONCE_LEN..], secret);

        let decrypted = decrypt_secret(&key, &encrypted).unwrap();
        assert_eq!(decrypted, secret);

        // Tamper with ciphertext
        let mut tampered = encrypted.clone();
        let last = tampered.len() - 1;
        tampered[last] ^= 0xFF;
        assert!(decrypt_secret(&key, &tampered).is_err());

        // Wrong key
        let wrong_key = [99u8; 32];
        assert!(decrypt_secret(&wrong_key, &encrypted).is_err());
    }

    #[test]
    fn token_hashing_is_deterministic_and_non_empty() {
        let tok = generate_session_token();
        assert!(tok.len() >= 40);
        let h1 = hash_session_token(&tok);
        let h2 = hash_session_token(&tok);
        assert_eq!(h1, h2);
        assert_eq!(h1.len(), 64);
    }
}
