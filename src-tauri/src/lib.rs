use std::collections::HashMap;
use std::fs::{create_dir_all, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{Emitter, Manager};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

static TRADE_LOG: Mutex<()> = Mutex::new(());
static APP_LOG: Mutex<()> = Mutex::new(());
static HOTKEY_STATUS: Mutex<String> = Mutex::new(String::new());

const HOTKEY: &str = "Ctrl+D";

#[derive(Deserialize)]
struct HttpReq {
    url: String,
    method: String,
    headers: HashMap<String, String>,
    body: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HttpRes {
    status: u16,
    headers: HashMap<String, String>,
    body: String,
    log_path: Option<String>,
}

fn host_allowed(url: &str) -> bool {
    let Ok(parsed) = reqwest::Url::parse(url) else {
        return false;
    };
    matches!(
        parsed.host_str(),
        Some("www.pathofexile.com" | "web.poecdn.com" | "poe.ninja")
    )
}

#[tauri::command]
async fn http_request(req: HttpReq) -> Result<HttpRes, String> {
    if !host_allowed(&req.url) {
        return Err("Only the public trade and poe.ninja hosts are allowed.".into());
    }
    let method = reqwest::Method::from_bytes(req.method.as_bytes()).map_err(|err| err.to_string())?;
    let client = reqwest::Client::builder()
        .build()
        .map_err(|err| err.to_string())?;
    let mut builder = client.request(method, &req.url);
    for (key, value) in req.headers {
        builder = builder.header(key, value);
    }
    if let Some(body) = req.body {
        builder = builder.body(body);
    }
    let response = match builder.send().await {
        Ok(response) => response,
        Err(err) => {
            let log_path = write_trade_log(&req.method, &req.url, None, &HashMap::new(), &err.to_string());
            let where_logged = log_path
                .as_deref()
                .map(|path| format!(" Details were saved to {path}."))
                .unwrap_or_default();
            return Err(format!("Could not reach the trade site.{where_logged}"));
        }
    };
    let status = response.status().as_u16();
    let mut headers = HashMap::new();
    for (key, value) in response.headers() {
        if let Ok(text) = value.to_str() {
            headers.insert(key.as_str().to_string(), text.to_string());
        }
    }
    let body = response.text().await.map_err(|err| err.to_string())?;
    let note = if status >= 400 { &body } else { "" };
    let log_path = write_trade_log(&req.method, &req.url, Some(status), &headers, note);
    Ok(HttpRes {
        status,
        headers,
        body,
        log_path,
    })
}

fn trade_log_path() -> PathBuf {
    data_dir().join("trade.log")
}

fn is_trade_host(url: &str) -> bool {
    reqwest::Url::parse(url)
        .ok()
        .and_then(|parsed| parsed.host_str().map(|host| host.to_string()))
        .is_some_and(|host| host == "www.pathofexile.com" || host == "web.poecdn.com")
}

fn keep_header(name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    if name.contains("cookie") || name == "authorization" {
        return false;
    }
    matches!(
        name.as_str(),
        "server" | "content-type" | "cf-ray" | "cf-mitigated" | "retry-after" | "age" | "cache-control"
    ) || name.starts_with("x-rate-limit")
}

/// Append one trade response to `%LOCALAPPDATA%\quick-price\trade.log` (or the home directory).
fn write_trade_log(
    method: &str,
    url: &str,
    status: Option<u16>,
    headers: &HashMap<String, String>,
    note: &str,
) -> Option<String> {
    if !is_trade_host(url) {
        return None;
    }
    let path = trade_log_path();
    let _guard = TRADE_LOG.lock().ok()?;
    create_dir_all(path.parent()?).ok()?;
    let mut file = OpenOptions::new().create(true).append(true).open(&path).ok()?;
    let mut entry = format!("\n---\n{}\n{method} {url}\n", iso_now());
    if let Some(status) = status {
        entry.push_str(&format!("status: {status}\n"));
    }
    let mut names: Vec<&String> = headers.keys().filter(|name| keep_header(name)).collect();
    names.sort();
    for name in names {
        if let Some(value) = headers.get(name) {
            entry.push_str(name);
            entry.push_str(": ");
            entry.push_str(value);
            entry.push('\n');
        }
    }
    if !note.is_empty() {
        let snippet: String = note.chars().take(500).collect();
        entry.push_str("body: ");
        entry.push_str(&snippet.replace('\n', " "));
        entry.push('\n');
    }
    file.write_all(entry.as_bytes()).ok()?;
    Some(path.to_string_lossy().into_owned())
}

fn iso_now() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs() as i64)
        .unwrap_or(0);
    let days = secs.div_euclid(86400);
    let tod = secs.rem_euclid(86400) as u32;
    let (year, month, day) = civil_from_days(days);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}Z",
        tod / 3600,
        (tod / 60) % 60,
        tod % 60
    )
}

/// Days since the Unix epoch to a civil date. Howard Hinnant's `civil_from_days`.
fn civil_from_days(days: i64) -> (i32, u32, u32) {
    let z = days + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = (z - era * 146097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let year = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if month <= 2 { year + 1 } else { year };
    (year as i32, month as u32, day as u32)
}

fn data_dir() -> PathBuf {
    let base = std::env::var_os("LOCALAPPDATA")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join("quick-price")
}

fn append_app_log(line: &str) {
    let path = data_dir().join("app.log");
    let Ok(_guard) = APP_LOG.lock() else {
        return;
    };
    if create_dir_all(path.parent().unwrap_or(&path)).is_err() {
        return;
    }
    let Ok(mut file) = OpenOptions::new().create(true).append(true).open(&path) else {
        return;
    };
    let clean: String = line.chars().filter(|ch| *ch != '\n' && *ch != '\r').take(200).collect();
    let _ = writeln!(file, "{} {clean}", iso_now());
}

fn set_hotkey_status(status: &str) {
    if let Ok(mut guard) = HOTKEY_STATUS.lock() {
        *guard = status.to_string();
    }
}

fn reveal(app: &tauri::AppHandle, near_cursor: bool) {
    let Some(window) = app.get_webview_window("overlay") else {
        append_app_log("show failed: overlay window missing");
        return;
    };
    if near_cursor {
        let (x, y) = cursor_position();
        let _ = window.set_position(tauri::PhysicalPosition::new(x + 16, y + 16));
    }
    let _ = window.show();
    let _ = window.unminimize();
    let _ = window.set_focus();
}

fn request_price(app: &tauri::AppHandle, source: &str) {
    append_app_log(&format!("price requested via {source}"));
    let text = match app.clipboard().read_text() {
        Ok(text) => text,
        Err(err) => {
            append_app_log(&format!("clipboard read failed: {err}"));
            reveal(app, source == "hotkey");
            let _ = app.emit("price-request", "");
            return;
        }
    };
    let first = text.lines().next().unwrap_or("").chars().take(120).collect::<String>();
    append_app_log(&format!("clipboard first-line: {first}"));
    reveal(app, source == "hotkey");
    if let Err(err) = app.emit("price-request", text) {
        append_app_log(&format!("emit price-request failed: {err}"));
    }
}

fn install_tray(app: &tauri::AppHandle) -> tauri::Result<()> {
    let price = MenuItem::with_id(app, "price", "Price clipboard", true, None::<&str>)?;
    let show = MenuItem::with_id(app, "show", "Show", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&price, &show, &quit])?;
    let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/32x32.png"))?;
    TrayIconBuilder::with_id("quick-price")
        .tooltip("QUICK PRICE")
        .icon(icon)
        .menu(&menu)
        .on_menu_event(|app, event| match event.id.0.as_str() {
            "price" => request_price(app, "tray"),
            "show" => {
                append_app_log("tray show");
                reveal(app, false);
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .build(app)?;
    append_app_log("tray ready");
    Ok(())
}

fn install_hotkey(app: &tauri::AppHandle) {
    let registered = app.global_shortcut().on_shortcut(HOTKEY, |app, _shortcut, event| {
        if event.state == ShortcutState::Pressed {
            request_price(app, "hotkey");
        }
    });
    match registered {
        Ok(()) => {
            set_hotkey_status("hotkey registered Ctrl+D");
            append_app_log("hotkey registered Ctrl+D");
        }
        Err(err) => {
            let message = format!("hotkey failed: {err}");
            set_hotkey_status(&message);
            append_app_log(&message);
            reveal(app, false);
            let _ = app.emit("hotkey-failed", message);
        }
    }
}

#[tauri::command]
fn app_log(line: String) {
    append_app_log(&line);
}

#[tauri::command]
fn startup_status() -> String {
    HOTKEY_STATUS.lock().map(|status| status.clone()).unwrap_or_default()
}

#[tauri::command]
fn cursor_position() -> (i32, i32) {
    #[cfg(target_os = "windows")]
    {
        use windows_sys::Win32::Foundation::POINT;
        use windows_sys::Win32::UI::WindowsAndMessaging::GetCursorPos;
        let mut point = POINT { x: 0, y: 0 };
        unsafe {
            GetCursorPos(&mut point);
        }
        return (point.x, point.y);
    }
    #[cfg(not(target_os = "windows"))]
    {
        (120, 120)
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            http_request,
            cursor_position,
            app_log,
            startup_status
        ])
        .setup(|app| {
            append_app_log("startup");
            if let Err(err) = install_tray(app.handle()) {
                append_app_log(&format!("tray failed: {err}"));
            }
            install_hotkey(app.handle());
            if std::env::var("QUICK_PRICE_SHOW").ok().as_deref() == Some("1") {
                append_app_log("show requested by QUICK_PRICE_SHOW");
                reveal(app.handle(), false);
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running QUICK PRICE");
}
