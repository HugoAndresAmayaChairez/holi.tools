//! The calculator itself, with no knowledge of windows or drawing.

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Error {
    DivisionByZero,
    TooLarge,
}

#[derive(Default)]
pub struct Calc {
    /// What is being typed, using `+ - * / % ( ) .` and digits.
    pub input: String,
    /// The finished operation shown above its result.
    pub done: Option<String>,
    pub error: Option<Error>,
    pub history: Vec<(String, String)>,
}

const MAX_INPUT: usize = 120;

impl Calc {
    pub fn press(&mut self, c: char) {
        match c {
            'C' => (self.input, self.done, self.error) = Default::default(),
            '<' => self.backspace(),
            '=' => self.equals(),
            _ => self.insert(c),
        }
    }

    fn backspace(&mut self) {
        // After "=", erasing one digit of a finished result makes no sense.
        if self.done.take().is_some() || self.error.take().is_some() {
            self.input.clear();
        } else {
            self.input.pop();
        }
    }

    fn insert(&mut self, c: char) {
        if self.error.take().is_some() {
            self.done = None;
            self.input.clear();
        }
        // After "=", an operator continues from the result and a number starts over.
        if self.done.take().is_some() && !matches!(c, '+' | '-' | '*' | '/' | '%') {
            self.input.clear();
        }
        if self.input.len() >= MAX_INPUT {
            return;
        }
        let last = self.input.chars().last();
        let after_value = matches!(last, Some('0'..='9' | '.' | ')' | '%'));
        let open = self.input.matches('(').count() > self.input.matches(')').count();
        match c {
            '0'..='9' => {
                if matches!(last, Some(')' | '%')) {
                    self.input.push('*');
                }
                if self.number() == "0" {
                    self.input.pop();
                }
                self.input.push(c);
            }
            '.' => {
                if self.number().contains('.') {
                    return;
                }
                if matches!(last, Some(')' | '%')) {
                    self.input.push('*');
                }
                if self.number().is_empty() {
                    self.input.push('0');
                }
                self.input.push('.');
            }
            '(' => {
                if after_value {
                    self.input.push('*');
                }
                self.input.push('(');
            }
            ')' if open && after_value => self.input.push(')'),
            // The single parenthesis key opens or closes, whichever fits.
            'p' => self.insert(if open && after_value { ')' } else { '(' }),
            '%' if after_value && last != Some('%') => self.input.push('%'),
            '-' if matches!(last, None | Some('(' | '*' | '/')) => self.input.push('-'),
            '+' | '-' | '*' | '/' => {
                while matches!(self.input.chars().last(), Some('+' | '-' | '*' | '/')) {
                    self.input.pop();
                }
                if !self.input.is_empty() && !self.input.ends_with('(') {
                    self.input.push(c);
                }
            }
            _ => {}
        }
    }

    /// The number at the end of the input.
    fn number(&self) -> &str {
        let digits = |c: char| c.is_ascii_digit() || c == '.';
        &self.input[self.input.trim_end_matches(digits).len()..]
    }

    fn equals(&mut self) {
        if self.done.is_some() || self.input.is_empty() {
            return;
        }
        match evaluate(&self.input) {
            Some(Ok(v)) => {
                let closed = close(&self.input);
                let result = plain(v);
                if closed != result {
                    self.history.push((closed.clone(), result.clone()));
                    if self.history.len() > 50 {
                        self.history.remove(0);
                    }
                }
                self.done = Some(closed);
                self.input = result;
            }
            Some(Err(e)) => {
                self.error = Some(e);
                self.done = Some(close(&self.input));
            }
            None => {}
        }
    }

    /// The result so far, when there is an operation to preview.
    pub fn preview(&self) -> Option<String> {
        let operation =
            self.input[1.min(self.input.len())..].contains(['+', '-', '*', '/', '%', '(']);
        match evaluate(&self.input) {
            Some(Ok(v)) if operation && self.done.is_none() => Some(plain(v)),
            _ => None,
        }
    }

    /// Accepts numbers and operations copied from elsewhere, such as "$1,250.50".
    pub fn paste(&mut self, text: &str) {
        for c in text.chars().take(MAX_INPUT) {
            match c {
                '×' | 'x' => self.press('*'),
                '÷' => self.press('/'),
                '−' | '–' => self.press('-'),
                '0'..='9' | '.' | '+' | '-' | '*' | '/' | '(' | ')' | '%' => self.press(c),
                _ => {}
            }
        }
    }
}

/// Drops a trailing operator and closes open parentheses.
fn close(input: &str) -> String {
    let mut s = input
        .trim_end_matches(['+', '-', '*', '/', '('])
        .to_string();
    let missing = s
        .matches('(')
        .count()
        .saturating_sub(s.matches(')').count());
    s.extend(std::iter::repeat_n(')', missing));
    s
}

/// `None` means that there is nothing to calculate yet.
pub fn evaluate(input: &str) -> Option<Result<f64, Error>> {
    let s = close(input);
    let mut p = Parser {
        s: s.as_bytes(),
        i: 0,
        error: None,
    };
    let v = p.sum()?;
    if p.i != s.len() {
        return None;
    }
    Some(match p.error {
        Some(e) => Err(e),
        None if !v.is_finite() => Err(Error::TooLarge),
        None => Ok(v),
    })
}

struct Parser<'a> {
    s: &'a [u8],
    i: usize,
    error: Option<Error>,
}

impl Parser<'_> {
    fn peek(&self) -> Option<u8> {
        self.s.get(self.i).copied()
    }

    fn sum(&mut self) -> Option<f64> {
        let mut v = self.product()?.0;
        while let Some(op @ (b'+' | b'-')) = self.peek() {
            self.i += 1;
            let (mut r, percent) = self.product()?;
            // 200 + 10% means 200 plus 10% of 200, as on any pocket calculator.
            if percent {
                r *= v;
            }
            v = if op == b'+' { v + r } else { v - r };
        }
        Some(v)
    }

    /// The flag reports a lone percentage, such as `10%`.
    fn product(&mut self) -> Option<(f64, bool)> {
        let (mut v, mut percent) = self.value()?;
        while let Some(op @ (b'*' | b'/')) = self.peek() {
            self.i += 1;
            let r = self.value()?.0;
            percent = false;
            if op == b'/' && r == 0.0 {
                self.error.get_or_insert(Error::DivisionByZero);
            }
            v = if op == b'*' { v * r } else { v / r };
        }
        Some((v, percent))
    }

    fn value(&mut self) -> Option<(f64, bool)> {
        let negative = self.peek() == Some(b'-');
        if negative {
            self.i += 1;
        }
        let mut v = if self.peek() == Some(b'(') {
            self.i += 1;
            let v = self.sum()?;
            if self.peek() != Some(b')') {
                return None;
            }
            self.i += 1;
            v
        } else {
            let start = self.i;
            while matches!(self.peek(), Some(b'0'..=b'9' | b'.')) {
                self.i += 1;
            }
            // A finished result can carry an exponent, such as 1e+20.
            if self.i > start && self.peek() == Some(b'e') {
                self.i += 2;
                while matches!(self.peek(), Some(b'0'..=b'9')) {
                    self.i += 1;
                }
            }
            std::str::from_utf8(&self.s[start..self.i])
                .ok()?
                .parse()
                .ok()?
        };
        let percent = self.peek() == Some(b'%');
        if percent {
            self.i += 1;
            v /= 100.0;
        }
        Some((if negative { -v } else { v }, percent))
    }
}

/// Writes a number with up to 12 significant digits, which hides binary noise such as
/// 0.1 + 0.2 = 0.30000000000000004.
fn plain(v: f64) -> String {
    if v == 0.0 {
        return "0".into();
    }
    let sci = format!("{v:.11e}");
    let (mantissa, exp) = sci
        .split_once('e')
        .expect("scientific format has an exponent");
    let exp: i32 = exp.parse().expect("the exponent is a number");
    if (-9..15).contains(&exp) {
        let s = format!(
            "{:.*}",
            (11 - exp).max(0) as usize,
            sci.parse::<f64>().unwrap_or(v)
        );
        if s.contains('.') {
            s.trim_end_matches('0').trim_end_matches('.').into()
        } else {
            s
        }
    } else {
        let m = mantissa.trim_end_matches('0').trim_end_matches('.');
        format!("{m}e{exp:+}")
    }
}

/// Adds thousands separators and the usual math signs for display.
pub fn pretty(input: &str) -> String {
    let mut out = String::new();
    let mut rest = input;
    while let Some(c) = rest.chars().next() {
        if c.is_ascii_digit() {
            let n = rest
                .find(|c: char| !c.is_ascii_digit())
                .unwrap_or(rest.len());
            let decimals = out.ends_with('.');
            for (i, d) in rest[..n].chars().enumerate() {
                if i > 0 && (n - i) % 3 == 0 && !decimals {
                    out.push(',');
                }
                out.push(d);
            }
            rest = &rest[n..];
            continue;
        }
        let exponent = out.ends_with('e');
        let unary = matches!(out.chars().last(), None | Some('(' | ' '));
        match c {
            '*' => out.push_str(" × "),
            '/' => out.push_str(" ÷ "),
            '-' if unary || exponent => out.push('−'),
            '-' => out.push_str(" − "),
            '+' if !exponent => out.push_str(" + "),
            _ => out.push(c),
        }
        rest = &rest[c.len_utf8()..];
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn typed(keys: &str) -> Calc {
        let mut c = Calc::default();
        keys.chars().for_each(|k| c.press(k));
        c
    }

    #[test]
    fn calculates() {
        for (keys, want) in [
            ("7+8=", "15"),
            ("2+3*4=", "14"),
            ("p2+3p*4=", "20"),
            (".1+.2=", "0.3"),
            ("200+10%=", "220"),
            ("200*10%=", "20"),
            ("50%=", "0.5"),
            ("-5*-2=", "10"),
            ("2p3+4=", "14"),
            ("10/4=", "2.5"),
            ("1/3=", "0.333333333333"),
            ("7+8=*2=", "30"),
            ("7+8=4", "4"),
            ("5+*3=", "15"),
            ("5+=", "5"),
            ("007", "7"),
            ("1..5", "1.5"),
            ("99999999*99999999*99999999=", "9.9999997e+23"),
            ("99999999*99999999*99999999=/99999999=", "9999999800000000"),
        ] {
            let c = typed(keys);
            let same = c.input == want || c.input.parse::<f64>().ok() == want.parse().ok();
            assert!(same, "{keys} gave {} instead of {want}", c.input);
        }
    }

    #[test]
    fn reports_errors_and_recovers() {
        let mut c = typed("5/0=");
        assert_eq!(c.error, Some(Error::DivisionByZero));
        c.press('8');
        assert_eq!((c.input.as_str(), c.error), ("8", None));
    }

    #[test]
    fn previews_only_operations() {
        assert_eq!(typed("45").preview(), None);
        assert_eq!(typed("45+").preview().as_deref(), Some("45"));
        assert_eq!(typed("45+5").preview().as_deref(), Some("50"));
    }

    #[test]
    fn formats_for_display() {
        assert_eq!(pretty("1234567.12345"), "1,234,567.12345");
        assert_eq!(pretty("-5*(2-3)"), "−5 × (2 − 3)");
        assert_eq!(pretty("1e+20"), "1e+20");
    }

    #[test]
    fn pastes_prices() {
        let mut c = Calc::default();
        c.paste("$1,250.50 × 2");
        c.press('=');
        assert_eq!(c.input, "2501");
    }

    #[test]
    fn random_typing_never_panics() {
        let keys = b"0123456789.+-*/%()p<=C";
        let mut c = Calc::default();
        let mut seed = 7u32;
        for _ in 0..200_000 {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            c.press(keys[(seed >> 16) as usize % keys.len()] as char);
            let _ = (c.preview(), pretty(&c.input));
        }
    }
}
