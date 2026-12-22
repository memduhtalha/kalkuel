// Kein Konsolenfenster neben dem Programm.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    kalkuel_lib::run()
}
