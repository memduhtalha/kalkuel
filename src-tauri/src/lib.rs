mod update;

use tauri::Manager;
use tauri_plugin_window_state::StateFlags;

pub fn run() {
    tauri::Builder::default()
        // Ein zweiter Start holt das offene Fenster nach vorn.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        // Größe und Platz merken; sichtbar wird das Fenster erst, wenn die Oberfläche gezeichnet ist.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::SIZE | StateFlags::POSITION)
                .build(),
        )
        .invoke_handler(tauri::generate_handler![update::update_check, update::update_install, update::open_page])
        .setup(|_| {
            update::tidy();
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Das Programmfenster konnte nicht geöffnet werden");
}
