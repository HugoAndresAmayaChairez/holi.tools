//! Holi Drop rooms. The code finds the room and the relay sees it. The password
//! proves who belongs and never leaves the devices, not even hashed.

pub mod relay;

#[cfg(feature = "crypto")]
pub mod handshake;
#[cfg(feature = "crypto")]
pub mod secret;

/// No 0/O, 1/I/L or U: codes are read aloud and typed on phones.
pub const LETTERS: &[u8] = b"23456789ABCDEFGHJKMNPQRSTVWXYZ";
pub const CODE_LENGTH: usize = 6;

/// A room code from what someone typed, or `None` when it is not one.
pub fn read_code(text: &str) -> Option<String> {
    let code: String = text
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '-')
        .take(CODE_LENGTH + 1)
        .flat_map(char::to_uppercase)
        .collect();
    (code.len() == CODE_LENGTH && code.bytes().all(|b| LETTERS.contains(&b))).then_some(code)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_codes_as_people_write_them() {
        assert_eq!(read_code(" k7p-m4x ").as_deref(), Some("K7PM4X"));
        for bad in ["", "K7PM4", "K7PM4XX", "K7PM40", "K7PM4ñ", "K7P/M4X"] {
            assert_eq!(read_code(bad), None, "{bad}");
        }
    }
}
