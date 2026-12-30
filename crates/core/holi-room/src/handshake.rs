//! Two devices prove to each other that they know the password and agree on
//! keys, through a relay that learns nothing it could test guesses against.
//!
//! SPAKE2 does the key agreement. Then each side proves it reached the same
//! key, the newcomer first, so every guess at a password costs one visible,
//! countable failure. The keys encrypt the WebRTC introductions, which carry
//! the certificates' fingerprints: the relay cannot put itself in the middle.
use chacha20poly1305::{aead::Aead, ChaCha20Poly1305, KeyInit, Nonce};
use hkdf::Hkdf;
use hmac::{Hmac, Mac};
use sha2::{Digest, Sha256};
use spake2::{Ed25519Group, Identity, Password, Spake2};

#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Role {
    /// Arrived later and starts the exchange.
    Newcomer,
    Host,
}

pub struct Handshake {
    role: Role,
    state: Spake2<Ed25519Group>,
    sent: Vec<u8>,
    context: String,
}

impl Handshake {
    /// `newcomer` and `host` are the numbers the relay gave each device.
    pub fn start(role: Role, code: &str, password: &str, newcomer: u32, host: u32) -> Self {
        let a = Identity::new(format!("holi-room/1 {code} newcomer {newcomer}").as_bytes());
        let b = Identity::new(format!("holi-room/1 {code} host {host}").as_bytes());
        let secret = Password::new(password.as_bytes());
        let (state, sent) = match role {
            Role::Newcomer => Spake2::start_a(&secret, &a, &b),
            Role::Host => Spake2::start_b(&secret, &a, &b),
        };
        Self { role, state, sent, context: format!("{code} {newcomer} {host}") }
    }
    pub fn message(&self) -> &[u8] {
        &self.sent
    }
    /// `None` when the other side's message is malformed.
    pub fn finish(self, received: &[u8]) -> Option<Keys> {
        let shared = self.state.finish(received).ok()?;
        let (first, second) = match self.role {
            Role::Newcomer => (self.sent.as_slice(), received),
            Role::Host => (received, self.sent.as_slice()),
        };
        let mut transcript = Sha256::new();
        for part in [self.context.as_bytes(), first, second] {
            transcript.update((part.len() as u32).to_be_bytes());
            transcript.update(part);
        }
        let hkdf = Hkdf::<Sha256>::new(Some(&transcript.finalize()), &shared);
        let key = |label: &str| {
            let mut out = [0u8; 32];
            hkdf.expand(label.as_bytes(), &mut out).expect("32 bytes is a valid length");
            out
        };
        let (mine, theirs) = match self.role {
            Role::Newcomer => ("newcomer", "host"),
            Role::Host => ("host", "newcomer"),
        };
        Some(Keys {
            my_proof: proof(&key(&format!("{mine} proof"))),
            their_proof: key(&format!("{theirs} proof")),
            seal: ChaCha20Poly1305::new(&key(&format!("{mine} seal")).into()),
            open: ChaCha20Poly1305::new(&key(&format!("{theirs} seal")).into()),
            sealed: 0,
            opened: 0,
        })
    }
}

fn proof(key: &[u8; 32]) -> Vec<u8> {
    mac(key).finalize().into_bytes().to_vec()
}
fn mac(key: &[u8; 32]) -> Hmac<Sha256> {
    let mut mac = <Hmac<Sha256> as Mac>::new_from_slice(key).expect("any length works");
    mac.update(b"holi-room/1 same password");
    mac
}

pub struct Keys {
    my_proof: Vec<u8>,
    their_proof: [u8; 32],
    seal: ChaCha20Poly1305,
    open: ChaCha20Poly1305,
    sealed: u64,
    opened: u64,
}

fn nonce(count: u64) -> Nonce {
    let mut bytes = [0u8; 12];
    bytes[4..].copy_from_slice(&count.to_be_bytes());
    bytes.into()
}

impl Keys {
    pub fn proof(&self) -> &[u8] {
        &self.my_proof
    }
    /// Whether the other side used the same password. Constant time.
    pub fn check(&self, proof: &[u8]) -> bool {
        mac(&self.their_proof).verify_slice(proof).is_ok()
    }
    pub fn seal(&mut self, text: &[u8]) -> Vec<u8> {
        let out = self.seal.encrypt(&nonce(self.sealed), text).expect("messages are short");
        self.sealed += 1;
        out
    }
    /// Messages open once and in order; anything replayed, dropped or altered fails.
    pub fn open(&mut self, sealed: &[u8]) -> Option<Vec<u8>> {
        let text = self.open.decrypt(&nonce(self.opened), sealed).ok()?;
        self.opened += 1;
        Some(text)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pair(one: &str, two: &str) -> (Keys, Keys) {
        let n = Handshake::start(Role::Newcomer, "K7PM4X", one, 2, 1);
        let h = Handshake::start(Role::Host, "K7PM4X", two, 2, 1);
        let (to_h, to_n) = (n.message().to_vec(), h.message().to_vec());
        (n.finish(&to_n).unwrap(), h.finish(&to_h).unwrap())
    }

    #[test]
    fn same_password_agrees_and_talks_both_ways() {
        let (mut n, mut h) = pair("luna-taco-pino", "luna-taco-pino");
        assert!(h.check(n.proof()) && n.check(h.proof()));
        for text in [b"uno".as_slice(), b"", b"tres"] {
            let sealed = n.seal(text);
            assert_eq!(h.open(&sealed).unwrap(), text);
            let sealed = h.seal(text);
            assert_eq!(n.open(&sealed).unwrap(), text);
        }
    }
    #[test]
    fn another_password_is_noticed_and_reads_nothing() {
        let (mut n, mut h) = pair("luna-taco-pino", "luna-taco-pina");
        assert!(!h.check(n.proof()) && !n.check(h.proof()));
        let sealed = n.seal(b"hola");
        assert!(h.open(&sealed).is_none());
    }
    #[test]
    fn a_proof_sent_back_to_its_author_is_worthless() {
        let (n, h) = pair("a", "a");
        assert!(!n.check(n.proof()) && !h.check(h.proof()));
    }
    #[test]
    fn replays_and_changes_are_refused() {
        let (mut n, mut h) = pair("a", "a");
        let first = n.seal(b"1");
        let mut second = n.seal(b"2");
        assert!(h.open(&second).is_none());
        assert!(h.open(&first).is_some());
        assert!(h.open(&first).is_none());
        second[0] ^= 1;
        assert!(h.open(&second).is_none());
    }
    #[test]
    fn a_swapped_identity_breaks_the_agreement() {
        let n = Handshake::start(Role::Newcomer, "K7PM4X", "a", 2, 1);
        let h = Handshake::start(Role::Host, "K7PM4X", "a", 3, 1);
        let (to_h, to_n) = (n.message().to_vec(), h.message().to_vec());
        assert!(!h.finish(&to_h).unwrap().check(n.finish(&to_n).unwrap().proof()));
    }
    #[test]
    fn garbage_is_not_a_key() {
        for bad in [&[][..], &[0; 5], &[255; 33]] {
            assert!(Handshake::start(Role::Host, "K7PM4X", "a", 2, 1).finish(bad).is_none());
        }
    }
}
