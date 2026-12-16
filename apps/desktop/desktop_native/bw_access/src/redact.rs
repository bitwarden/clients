//! Streaming scrubber: replaces secrets in a byte stream, including ones split across chunks.
//!
//! Best-effort: besides the literal value it matches the reversed, spaced, base64, hex
//! and percent-encoded forms, so a command that merely re-encodes a secret is still caught. Anything
//! else a command can compute (a hash, a cipher, a slice) is not.

const PLACEHOLDER: &[u8] = b"[redacted]";
/// A derived form this short would match ordinary text.
const MIN_DERIVED_LEN: usize = 6;
const BASE64_STD: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const BASE64_URL: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

pub struct Redactor {
    /// Longest first, so a secret that extends a shorter one is caught whole.
    secrets: Vec<Vec<u8>>,
    pending: Vec<u8>,
}

enum Matched {
    /// Bytes of the input consumed, line breaks inside the match included.
    Full(usize),
    /// The input ended while still matching.
    Partial,
    No,
}

/// Line breaks inside a match are skipped, so output wrapped by `fold` or `base64` is caught.
fn match_at(rest: &[u8], secret: &[u8]) -> Matched {
    let (mut taken, mut matched) = (0, 0);
    while taken < rest.len() {
        if rest[taken] == secret[matched] {
            matched += 1;
            taken += 1;
            if matched == secret.len() {
                return Matched::Full(taken);
            }
        } else if matched > 0 && matches!(rest[taken], b'\n' | b'\r') {
            taken += 1;
        } else {
            return Matched::No;
        }
    }
    Matched::Partial
}

/// Encodes `secret` as it would appear inside a longer encoded stream at byte offset `shift`
/// (mod 3), without the characters that depend on the bytes around it.
fn base64_forms(secret: &[u8], alphabet: &[u8; 64]) -> Vec<Vec<u8>> {
    (0..3)
        .map(|shift| {
            let mut input = vec![0; shift];
            input.extend_from_slice(secret);
            let mut out = Vec::with_capacity(input.len() / 3 * 4 + 4);
            for group in input.chunks(3) {
                let bits = group.iter().enumerate().fold(0u32, |bits, (i, byte)| {
                    bits | u32::from(*byte) << (16 - 8 * i)
                });
                for i in 0..=group.len() {
                    out.push(alphabet[(bits >> (18 - 6 * i) & 63) as usize]);
                }
            }
            let leading = (8 * shift).div_ceil(6);
            if input.len() % 3 != 0 {
                out.pop();
            }
            out.split_off(leading.min(out.len()))
        })
        .collect()
}

fn percent_form(secret: &[u8], upper: bool, plus_for_space: bool) -> Vec<u8> {
    let mut out = Vec::with_capacity(secret.len() * 3);
    for &byte in secret {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => out.push(byte),
            b' ' if plus_for_space => out.push(b'+'),
            _ => out.extend(
                if upper {
                    format!("%{byte:02X}")
                } else {
                    format!("%{byte:02x}")
                }
                .bytes(),
            ),
        }
    }
    out
}

fn hex_form(secret: &[u8], upper: bool) -> Vec<u8> {
    secret
        .iter()
        .flat_map(|byte| {
            if upper {
                format!("{byte:02X}")
            } else {
                format!("{byte:02x}")
            }
            .into_bytes()
        })
        .collect()
}

fn spaced_form(secret: &str, separator: char) -> Vec<u8> {
    let mut out = String::new();
    for (i, ch) in secret.chars().enumerate() {
        if i > 0 {
            out.push(separator);
        }
        out.push(ch);
    }
    out.into_bytes()
}

fn variants(secret: String) -> Vec<Vec<u8>> {
    let reversed: String = secret.chars().rev().collect();
    let mut forms = vec![secret.clone().into_bytes()];
    let mut derived = vec![
        reversed.clone().into_bytes(),
        secret.bytes().rev().collect(),
        hex_form(secret.as_bytes(), false),
        hex_form(secret.as_bytes(), true),
        spaced_form(&secret, ' '),
        spaced_form(&reversed, ' '),
    ];
    for text in [&secret, &reversed] {
        derived.extend(base64_forms(text.as_bytes(), BASE64_STD));
        derived.extend(base64_forms(text.as_bytes(), BASE64_URL));
        for (upper, plus) in [(true, false), (false, false), (true, true), (false, true)] {
            derived.push(percent_form(text.as_bytes(), upper, plus));
        }
    }
    forms.extend(
        derived
            .into_iter()
            .filter(|form| form.len() >= MIN_DERIVED_LEN),
    );
    forms
}

impl Redactor {
    pub fn new(secrets: impl IntoIterator<Item = String>) -> Self {
        let mut secrets: Vec<Vec<u8>> = secrets
            .into_iter()
            .filter(|secret| !secret.is_empty())
            .flat_map(variants)
            .collect();
        secrets.sort_by_key(|secret| std::cmp::Reverse(secret.len()));
        secrets.dedup();
        Self {
            secrets,
            pending: Vec::new(),
        }
    }

    /// Holds back only a tail that could still become a secret, so prompts are not delayed.
    pub fn push(&mut self, chunk: &[u8]) -> Vec<u8> {
        self.pending.extend_from_slice(chunk);
        self.drain(false)
    }

    /// Call once at EOF.
    pub fn finish(&mut self) -> Vec<u8> {
        self.drain(true)
    }

    fn drain(&mut self, eof: bool) -> Vec<u8> {
        let mut out = Vec::with_capacity(self.pending.len());
        let mut i = 0;
        while i < self.pending.len() {
            let rest = &self.pending[i..];
            let mut full = None;
            let mut partial = false;
            for secret in &self.secrets {
                match match_at(rest, secret) {
                    Matched::Full(taken) if full.is_none() => full = Some(taken),
                    Matched::Partial => partial = true,
                    _ => {}
                }
            }
            if !eof && partial {
                break;
            }
            match full {
                Some(taken) => {
                    out.extend_from_slice(PLACEHOLDER);
                    i += taken;
                }
                None => {
                    out.push(rest[0]);
                    i += 1;
                }
            }
        }
        self.pending.drain(..i);
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scrub(secrets: &[&str], chunks: &[&str]) -> String {
        let mut redactor = Redactor::new(secrets.iter().map(|s| (*s).to_owned()));
        let mut out: Vec<u8> = chunks
            .iter()
            .flat_map(|chunk| redactor.push(chunk.as_bytes()))
            .collect();
        out.extend(redactor.finish());
        String::from_utf8(out).unwrap()
    }

    #[test]
    fn test_redacts_within_a_chunk() {
        assert_eq!(scrub(&["hunter2"], &["pw=hunter2 ok"]), "pw=[redacted] ok");
    }

    #[test]
    fn test_redacts_across_chunk_boundaries() {
        assert_eq!(
            scrub(&["hunter2"], &["pw=hun", "ter2 ok"]),
            "pw=[redacted] ok"
        );
        assert_eq!(
            scrub(&["hunter2"], &["h", "u", "n", "t", "e", "r", "2"]),
            "[redacted]"
        );
    }

    #[test]
    fn test_prefers_the_longest_secret() {
        assert_eq!(
            scrub(&["abc", "abc123"], &["x=abc", "123!"]),
            "x=[redacted]!"
        );
        assert_eq!(scrub(&["abc", "abc123"], &["x=abc", "!"]), "x=[redacted]!");
    }

    #[test]
    fn test_redacts_every_secret_and_occurrence() {
        assert_eq!(
            scrub(&["hunter2", "123456"], &["hunter2 123456 hunter2"]),
            "[redacted] [redacted] [redacted]"
        );
    }

    #[test]
    fn test_releases_an_unfinished_prefix_at_eof() {
        assert_eq!(scrub(&["hunter2"], &["pw=hunt"]), "pw=hunt");
    }

    #[test]
    fn test_holds_back_only_a_possible_prefix() {
        let mut redactor = Redactor::new(["hunter2".to_owned()]);

        assert_eq!(redactor.push(b"Continue? [y/N] "), b"Continue? [y/N] ");
        assert_eq!(redactor.push(b"ok hun"), b"ok ");
    }

    fn b64(bytes: &[u8], alphabet: &[u8; 64]) -> String {
        let mut out = String::new();
        for group in bytes.chunks(3) {
            let bits = group.iter().enumerate().fold(0u32, |bits, (i, byte)| {
                bits | u32::from(*byte) << (16 - 8 * i)
            });
            for i in 0..=group.len() {
                out.push(alphabet[(bits >> (18 - 6 * i) & 63) as usize] as char);
            }
            out.extend(std::iter::repeat_n('=', 3 - group.len()));
        }
        out
    }

    #[test]
    fn test_redacts_a_reversed_secret() {
        assert_eq!(scrub(&["hunter2!"], &["!2retnuh\n"]), "[redacted]\n");
    }

    #[test]
    fn test_redacts_base64_at_every_alignment() {
        let secret = "p@ss/w0rd?~long";
        for alphabet in [BASE64_STD, BASE64_URL] {
            for prefix in ["", "a", "ab", "abc"] {
                for suffix in ["", "x", "xy"] {
                    let line = b64(format!("{prefix}{secret}{suffix}").as_bytes(), alphabet);
                    let scrubbed = scrub(&[secret], &[&line]);
                    assert!(
                        scrubbed.contains("[redacted]"),
                        "{prefix}|{suffix}: {scrubbed}"
                    );
                }
            }
        }
    }

    #[test]
    fn test_redacts_the_output_of_rev_and_base64() {
        let secret = "correct-horse-battery";
        let encoded = b64(secret.as_bytes(), BASE64_STD);
        let reversed: String = secret.chars().rev().collect();
        assert_eq!(
            scrub(&[secret], &[&format!("{reversed}\n{encoded}\n")]),
            "[redacted]\n[redacted]\n"
        );
    }

    #[test]
    fn test_redacts_hex_and_percent_encoding() {
        assert_eq!(
            scrub(&["hunter2!"], &["x=68756e7465723221"]),
            "x=[redacted]"
        );
        assert_eq!(
            scrub(&["hunter2!"], &["x=68756E7465723221"]),
            "x=[redacted]"
        );
        assert_eq!(
            scrub(&["a b/c&d=e"], &["q=a%20b%2Fc%26d%3De"]),
            "q=[redacted]"
        );
        assert_eq!(
            scrub(&["a b/c&d=e"], &["q=a+b%2fc%26d%3de"]),
            "q=[redacted]"
        );
    }

    #[test]
    fn test_redacts_across_line_breaks_and_chunks() {
        let secret = "correct-horse-battery-stapl";
        let encoded = b64(secret.as_bytes(), BASE64_STD);
        let (head, tail) = encoded.split_at(12);
        assert_eq!(
            scrub(&[secret], &[&format!("{head}\n"), tail, "\n"]),
            "[redacted]\n"
        );
        assert_eq!(
            scrub(&[secret], &["correct-horse-\r\nbattery-stapl"]),
            "[redacted]"
        );
    }

    #[test]
    fn test_redacts_a_spaced_secret() {
        assert_eq!(scrub(&["hunter2!"], &["h u n t e r 2 !"]), "[redacted]");
        assert_eq!(scrub(&["hunter2!"], &["! 2 r e t n u h"]), "[redacted]");
    }

    #[test]
    fn test_does_not_redact_other_transformations() {
        let secret = "hunter2!";
        for output in [
            "hunter",
            "unter2!",
            "h-u-n-t-e-r-2-!",
            "HUNTER2!",
            "a8f5f167f44f4964e6c998dee827110c",
            "xvhagre2!",
        ] {
            assert_eq!(scrub(&[secret], &[output]), output);
        }
    }

    #[test]
    fn test_short_secrets_do_not_redact_their_encodings() {
        assert_eq!(scrub(&["ab"], &["6162 YWI"]), "6162 YWI");
    }

    #[test]
    fn test_ignores_empty_secrets() {
        assert_eq!(scrub(&["", "hunter2"], &["a hunter2"]), "a [redacted]");
    }
}
