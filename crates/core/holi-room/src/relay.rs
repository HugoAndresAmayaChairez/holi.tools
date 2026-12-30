//! What a device and the relay say to each other, as JSON.
use serde::{Deserialize, Serialize};

pub const MAX_PEOPLE: usize = 8;
pub const MAX_MESSAGE: usize = 32 * 1024;
pub const MAX_MINUTES: u32 = 24 * 60;

pub fn is_key(text: &str) -> bool {
    text.len() == 32 && text.bytes().all(|b| b.is_ascii_hexdigit())
}

#[derive(Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "t", rename_all = "lowercase")]
pub enum FromDevice {
    /// `key` is a secret of the creator's; whoever holds it leads the room.
    Create { key: String, minutes: u32 },
    Join {
        #[serde(default)]
        key: Option<String>,
    },
    /// Pass `data` on to one device. The relay cannot read it.
    To { id: u32, data: String },
    Kick { id: u32 },
    /// Hand the lead to someone else.
    Lead { id: u32 },
    Close,
}

#[derive(Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "t", rename_all = "lowercase")]
pub enum FromRelay {
    /// `kicks` counts the people removed so far. The password changes with each one.
    Welcome { you: u32, people: Vec<u32>, lead: Option<u32>, until: u64, kicks: u32 },
    In { id: u32 },
    Out { id: u32, kicked: bool, kicks: u32 },
    From { id: u32, data: String },
    /// `key` is only sent to the new leader.
    Lead {
        id: u32,
        #[serde(skip_serializing_if = "Option::is_none")]
        key: Option<String>,
    },
    No { why: Why },
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Why {
    Taken,
    Missing,
    Full,
}

/// WebSocket close codes with a meaning for the person.
pub mod bye {
    pub const CLOSED: u16 = 4001;
    pub const EXPIRED: u16 = 4002;
    pub const KICKED: u16 = 4003;
    pub const REFUSED: u16 = 4004;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn messages_have_the_shape_the_web_expects() {
        let text = |m: &FromRelay| serde_json::to_string(m).unwrap();
        assert_eq!(text(&FromRelay::Lead { id: 2, key: None }), r#"{"t":"lead","id":2}"#);
        assert_eq!(text(&FromRelay::Out { id: 2, kicked: true, kicks: 1 }), r#"{"t":"out","id":2,"kicked":true,"kicks":1}"#);
        assert_eq!(text(&FromRelay::No { why: Why::Missing }), r#"{"t":"no","why":"missing"}"#);
        assert_eq!(serde_json::from_str::<FromDevice>(r#"{"t":"join"}"#).unwrap(), FromDevice::Join { key: None });
        assert!(serde_json::from_str::<FromDevice>(r#"{"t":"to","id":-1,"data":""}"#).is_err());
    }
}
