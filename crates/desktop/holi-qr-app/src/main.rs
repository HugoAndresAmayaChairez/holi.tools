#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod code;
mod screen;

fn main() {
    let app = holi_ui::App {
        title: "Holi QR",
        size: (820.0, 460.0),
        min_size: (320.0, 460.0),
        icon: screen::icon,
    };
    let mut qr = screen::Qr::default();
    if let Err(e) = holi_ui::run(app, move |ui| qr.draw(ui)) {
        eprintln!("Holi QR: {e}");
        std::process::exit(1);
    }
}
