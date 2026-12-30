#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod calc;
mod screen;

fn main() {
    let app = holi_ui::App {
        title: "Holi Calculadora",
        size: (340.0, 560.0),
        min_size: (280.0, 420.0),
        icon: screen::icon,
    };
    let mut calc = calc::Calc::default();
    if let Err(e) = holi_ui::run(app, move |ui| screen::draw(ui, &mut calc)) {
        eprintln!("Holi Calculadora: {e}");
        std::process::exit(1);
    }
}
