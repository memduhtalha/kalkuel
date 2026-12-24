//! Neue Versionen: nachsehen, laden, Echtheit prüfen, die eigene EXE austauschen.
//! Ins Netz geht nur das hier, und nur zu den Veröffentlichungen auf GitHub.
use std::{fs, io::Read, path::{Path, PathBuf}, time::Duration};

use base64::Engine;
use minisign_verify::{PublicKey, Signature};
use semver::Version;
use serde::{Deserialize, Serialize};
use tauri::{ipc::Channel, AppHandle};

const PAGE: &str = "https://github.com/memduhtalha/kalkuel";
/// Zum Testen lässt sich beim Bauen eine andere Quelle samt Schlüssel einsetzen, im fertigen Programm nicht mehr.
const TEST_API: Option<&str> = option_env!("KALKUEL_UPDATE_API");
const API: &str = match TEST_API { Some(url) => url, None => "https://api.github.com/repos/memduhtalha/kalkuel/releases/latest" };
/// Öffentlicher Schlüssel aus `tauri signer generate`. Solange er leer ist, führt das Update auf die Webseite.
const KEY: &str = match option_env!("KALKUEL_UPDATE_KEY") { Some(key) => key, None => include_str!("../update.pub") };
const LIMIT: u64 = 200 << 20;

#[derive(Deserialize)]
struct Asset { name: String, browser_download_url: String, size: u64 }
#[derive(Deserialize)]
struct Release { tag_name: String, assets: Vec<Asset> }
#[derive(Serialize)]
pub struct Found { version: String, installable: bool }

fn agent() -> ureq::Agent {
    use ureq::tls::{RootCerts, TlsConfig, TlsProvider};
    ureq::Agent::config_builder()
        .https_only(TEST_API.is_none())
        .user_agent("kalkuel")
        .timeout_connect(Some(Duration::from_secs(10)))
        .timeout_global(Some(Duration::from_secs(600)))
        .tls_config(TlsConfig::builder().provider(TlsProvider::NativeTls).root_certs(RootCerts::PlatformVerifier).build())
        .build()
        .into()
}

/// None: Die laufende Version ist die neueste oder es gibt noch keine Veröffentlichung.
fn newest(app: &AppHandle) -> Result<Option<(Version, Release)>, String> {
    let mut answer = match agent().get(API).call() {
        Ok(answer) => answer,
        Err(ureq::Error::StatusCode(404)) => return Ok(None),
        Err(e) => return Err(e.to_string()),
    };
    let text = answer.body_mut().read_to_string().map_err(|e| e.to_string())?;
    let release: Release = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let version = newer(&release.tag_name, &app.package_info().version.to_string());
    Ok(version.map(|v| (v, release)))
}
fn newer(tag: &str, own: &str) -> Option<Version> {
    let version = Version::parse(tag.trim_start_matches('v')).ok()?;
    (version > Version::parse(own).ok()?).then_some(version)
}
fn file_name(version: &Version) -> String { format!("kalkuel-{version}-x64.exe") }
fn asset<'a>(release: &'a Release, name: &str) -> Option<&'a Asset> { release.assets.iter().find(|a| a.name == name) }

fn unwrap64(text: &str) -> Result<String, String> {
    let bytes = base64::engine::general_purpose::STANDARD.decode(text.trim()).map_err(|e| e.to_string())?;
    String::from_utf8(bytes).map_err(|e| e.to_string())
}
/// Die Unterschrift muss von uns sein und genau diese Datei meinen, sonst ließe sich eine alte Version als neue ausgeben.
fn genuine(data: &[u8], signature: &str, key: &str, name: &str) -> Result<(), String> {
    let key = PublicKey::decode(&unwrap64(key)?).map_err(|e| e.to_string())?;
    let signature = Signature::decode(&unwrap64(signature)?).map_err(|e| e.to_string())?;
    key.verify(data, &signature, false).map_err(|e| e.to_string())?;
    let same = signature.trusted_comment().split('\t').any(|part| part.strip_prefix("file:") == Some(name));
    if same { Ok(()) } else { Err("signature belongs to another file".into()) }
}

fn beside(exe: &Path, ending: &str) -> PathBuf {
    let mut name = exe.file_name().unwrap_or_default().to_os_string();
    name.push(ending);
    exe.with_file_name(name)
}
/// Eine laufende EXE lässt sich umbenennen, aber nicht überschreiben.
fn swap(exe: &Path, fresh: &Path) -> std::io::Result<()> {
    let old = beside(exe, ".alt");
    let _ = fs::remove_file(&old);
    fs::rename(exe, &old)?;
    fs::rename(fresh, exe).inspect_err(|_| { let _ = fs::rename(&old, exe); })
}
/// Räumt nach dem Neustart die alte EXE weg, sobald sie wirklich beendet ist.
pub fn tidy() {
    std::thread::spawn(|| {
        let Ok(exe) = std::env::current_exe() else { return };
        let old = beside(&exe, ".alt");
        for _ in 0..20 {
            if !old.exists() || fs::remove_file(&old).is_ok() { return }
            std::thread::sleep(Duration::from_millis(500));
        }
    });
}

#[tauri::command(async)]
pub fn update_check(app: AppHandle) -> Result<Option<Found>, String> {
    Ok(newest(&app)?.map(|(version, release)| {
        let name = file_name(&version);
        let installable = !KEY.trim().is_empty() && asset(&release, &name).is_some() && asset(&release, &format!("{name}.sig")).is_some();
        Found { version: version.to_string(), installable }
    }))
}

#[tauri::command(async)]
pub fn update_install(app: AppHandle, progress: Channel<u8>) -> Result<(), String> {
    let (version, release) = newest(&app)?.ok_or("no update")?;
    let name = file_name(&version);
    let program = asset(&release, &name).ok_or("file missing")?;
    let signature = asset(&release, &format!("{name}.sig")).ok_or("signature missing")?;
    let agent = agent();
    let signature = agent.get(&signature.browser_download_url).call().and_then(|mut a| a.body_mut().read_to_string()).map_err(|e| e.to_string())?;
    let mut answer = agent.get(&program.browser_download_url).call().map_err(|e| e.to_string())?;
    let mut reader = answer.body_mut().with_config().limit(LIMIT).reader();
    let mut data = Vec::new();
    let mut part = vec![0; 1 << 16];
    let mut shown = 0;
    loop {
        let n = reader.read(&mut part).map_err(|e| e.to_string())?;
        if n == 0 { break }
        data.extend_from_slice(&part[..n]);
        let percent = (data.len() as u64 * 100 / program.size.max(1)).min(100) as u8;
        if percent > shown { shown = percent; let _ = progress.send(percent); }
    }
    genuine(&data, &signature, KEY, &name)?;
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let fresh = beside(&exe, ".neu");
    fs::write(&fresh, &data).and_then(|()| swap(&exe, &fresh)).map_err(|e| { let _ = fs::remove_file(&fresh); e.to_string() })?;
    app.restart()
}

/// Öffnet die Projektseite im Browser. Die Adresse steht fest, die Oberfläche kann keine andere vorgeben.
#[tauri::command]
pub fn open_page(downloads: bool) -> Result<(), String> {
    let url = if downloads { format!("{PAGE}/releases/latest") } else { PAGE.into() };
    std::process::Command::new("explorer.exe").arg(url).spawn().map(|_| ()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nur_eine_hoehere_version_zaehlt() {
        assert_eq!(newer("v0.10.0", "0.9.0").map(|v| v.to_string()), Some("0.10.0".into()));
        assert!(newer("v0.9.0", "0.9.0").is_none());
        assert!(newer("v0.8.9", "0.9.0").is_none());
        assert!(newer("unsinn", "0.9.0").is_none());
    }
    #[test]
    fn unterschrift_muss_echt_sein_und_zur_datei_passen() {
        let (key, sig) = (include_str!("../tests/test.pub"), include_str!("../tests/kalkuel-9.9.9-x64.exe.sig"));
        let data = include_bytes!("../tests/kalkuel-9.9.9-x64.exe");
        assert_eq!(genuine(data, sig, key, "kalkuel-9.9.9-x64.exe"), Ok(()));
        assert!(genuine(b"anderes", sig, key, "kalkuel-9.9.9-x64.exe").is_err());
        assert!(genuine(data, sig, key, "kalkuel-9.9.10-x64.exe").is_err());
        assert!(genuine(data, sig, "", "kalkuel-9.9.9-x64.exe").is_err());
    }
    #[test]
    fn austausch_behaelt_die_alte_datei_bis_zum_neustart() {
        let dir = std::env::temp_dir().join(format!("kalkuel-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let (exe, fresh) = (dir.join("K.exe"), dir.join("K.exe.neu"));
        fs::write(&exe, "alt").unwrap();
        assert!(swap(&exe, &fresh).is_err());
        assert_eq!(fs::read_to_string(&exe).unwrap(), "alt");
        fs::write(&fresh, "neu").unwrap();
        swap(&exe, &fresh).unwrap();
        assert_eq!(fs::read_to_string(&exe).unwrap(), "neu");
        assert_eq!(fs::read_to_string(dir.join("K.exe.alt")).unwrap(), "alt");
        fs::remove_dir_all(&dir).unwrap();
    }
}
