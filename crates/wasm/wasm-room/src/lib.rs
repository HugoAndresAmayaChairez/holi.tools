//! Thin browser adapter over `holi-room`.
use holi_room::handshake::{Handshake as Core, Keys as CoreKeys, Role};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn new_code() -> String {
    holi_room::secret::new_code()
}
#[wasm_bindgen]
pub fn new_password() -> String {
    holi_room::secret::new_password()
}
/// The code, or an empty text when it is not one.
#[wasm_bindgen]
pub fn read_code(text: &str) -> String {
    holi_room::read_code(text).unwrap_or_default()
}
#[wasm_bindgen]
pub fn read_password(text: &str) -> String {
    holi_room::secret::read_password(text)
}

#[wasm_bindgen]
pub struct Handshake(Core);
#[wasm_bindgen]
impl Handshake {
    #[wasm_bindgen(constructor)]
    pub fn new(newcomer: bool, code: &str, password: &str, newcomer_id: u32, host_id: u32) -> Handshake {
        let role = if newcomer { Role::Newcomer } else { Role::Host };
        Handshake(Core::start(role, code, password, newcomer_id, host_id))
    }
    pub fn message(&self) -> Vec<u8> {
        self.0.message().to_vec()
    }
    /// Uses up the handshake.
    pub fn finish(self, received: &[u8]) -> Option<Keys> {
        self.0.finish(received).map(Keys)
    }
}

#[wasm_bindgen]
pub struct Keys(CoreKeys);
#[wasm_bindgen]
impl Keys {
    pub fn proof(&self) -> Vec<u8> {
        self.0.proof().to_vec()
    }
    pub fn check(&self, proof: &[u8]) -> bool {
        self.0.check(proof)
    }
    pub fn seal(&mut self, text: &[u8]) -> Vec<u8> {
        self.0.seal(text)
    }
    pub fn open(&mut self, sealed: &[u8]) -> Option<Vec<u8>> {
        self.0.open(sealed)
    }
}
