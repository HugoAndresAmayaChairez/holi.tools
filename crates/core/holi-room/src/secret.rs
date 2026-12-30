//! Making the code and the password of a new room.
use crate::{CODE_LENGTH, LETTERS};

fn random<const N: usize>() -> [u8; N] {
    let mut bytes = [0; N];
    getrandom::getrandom(&mut bytes).expect("the system has a source of randomness");
    bytes
}

pub fn new_code() -> String {
    let mut code = String::new();
    // Skip the tail that would favour the first letters.
    let fair = 256 - 256 % LETTERS.len();
    while code.len() < CODE_LENGTH {
        let [byte] = random::<1>();
        if (byte as usize) < fair {
            code.push(LETTERS[byte as usize % LETTERS.len()] as char);
        }
    }
    code
}

/// Three words: 16.7 million options. Enough because every guess has to be
/// made live against someone in the room, who stops answering after a few.
pub fn new_password() -> String {
    random::<3>().map(|byte| WORDS[byte as usize]).join("-")
}

/// The same password however it was typed: capitals, accents and separators do not count.
pub fn read_password(text: &str) -> String {
    let plain: String = text
        .chars()
        .flat_map(char::to_lowercase)
        .map(|c| match c {
            '\u{e1}' => 'a',
            '\u{e9}' => 'e',
            '\u{ed}' => 'i',
            '\u{f3}' => 'o',
            '\u{fa}' | '\u{fc}' => 'u',
            c if c.is_alphanumeric() => c,
            _ => ' ',
        })
        .collect();
    plain.split_whitespace().collect::<Vec<_>>().join("-")
}

#[rustfmt::skip]
const WORDS: [&str; 256] = [
    "abanico", "abeja", "acero", "agua", "aguila", "ajedrez", "ajo", "alfombra", "alga", "almendra", "ancla", "anillo",
    "arbol", "ardilla", "arena", "arroz", "atun", "avena", "avion", "azul", "balsa", "bambu", "banco", "bandera",
    "barco", "barro", "bici", "bosque", "bota", "botella", "brisa", "broche", "bruja", "buho", "burro", "caballo",
    "cabra", "cacao", "cactus", "cafe", "caja", "calabaza", "calle", "cama", "camello", "campana", "canela", "canguro",
    "canoa", "capa", "carta", "casa", "cebra", "ceramica", "cereza", "cerro", "chile", "ciervo", "cine", "circo",
    "ciruela", "clavo", "cobre", "cohete", "colibri", "cometa", "conejo", "copa", "coral", "corcho", "corona", "cubo",
    "cuchara", "cuerda", "cueva", "dado", "danza", "delfin", "dragon", "dulce", "duna", "durazno", "eco", "elefante",
    "escoba", "espejo", "espiga", "estrella", "faro", "feria", "flauta", "flecha", "flor", "foca", "fresa", "fruta",
    "fuego", "galleta", "gallo", "ganso", "garza", "gato", "gelatina", "girasol", "globo", "goma", "gorra", "gota",
    "grillo", "guante", "guitarra", "hacha", "hada", "helado", "hielo", "hierba", "higo", "hoja", "hongo", "horno",
    "hueso", "huevo", "humo", "iglu", "iman", "isla", "jabon", "jade", "jardin", "jarra", "jirafa", "joya",
    "koala", "lago", "lana", "laurel", "leche", "lechuza", "lente", "leon", "libro", "lima", "limon", "lince",
    "linterna", "llave", "lluvia", "lobo", "loro", "luna", "luz", "maiz", "mango", "manta", "mapa", "mar",
    "marea", "marmol", "martillo", "mesa", "miel", "mono", "monte", "mora", "mosca", "muelle", "museo", "nave",
    "nido", "nieve", "nogal", "nopal", "nube", "nuez", "oasis", "oca", "oliva", "olla", "onda", "orca",
    "oro", "oveja", "pala", "palma", "pan", "panda", "papaya", "parque", "pato", "pelota", "pera", "pez",
    "piano", "piedra", "pino", "pinza", "planeta", "polen", "pozo", "prado", "puente", "puerta", "pulpo", "queso",
    "quinoa", "rama", "rana", "raton", "rayo", "red", "reloj", "remo", "rio", "risa", "roble", "robot",
    "roca", "rosa", "rubi", "rueda", "sabana", "sal", "salsa", "sandia", "sapo", "sello", "selva", "sirena",
    "sol", "sombra", "sombrero", "sopa", "taco", "tambor", "taza", "teja", "tigre", "tinta", "toro", "torre",
    "tortuga", "tren", "trompo", "trueno", "uva", "vaca", "valle", "vela", "venado", "ventana", "viola", "volcan",
    "yate", "yoyo", "zapato", "zorro",
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn new_secrets_read_back_the_same() {
        for _ in 0..200 {
            let code = new_code();
            assert_eq!(crate::read_code(&code), Some(code));
            let password = new_password();
            assert_eq!(read_password(&password), password);
            assert_eq!(password.split('-').count(), 3);
        }
    }
    #[test]
    fn typing_style_does_not_matter() {
        assert_eq!(read_password("  \u{c1}guila Taco,  LIM\u{d3}N "), "aguila-taco-limon");
        assert_eq!(read_password(" - "), "");
    }
    #[test]
    fn words_are_all_different() {
        let mut words = WORDS.to_vec();
        words.dedup();
        assert_eq!(words.len(), 256);
        assert!(words.iter().all(|word| read_password(word) == *word));
    }
}
