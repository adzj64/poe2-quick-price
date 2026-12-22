use std::collections::HashMap;
use std::fs::{create_dir_all, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU16, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::menu::{CheckMenuItem, Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{Emitter, Manager};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tauri_plugin_updater::{Update, UpdaterExt};

static TRADE_LOG: Mutex<()> = Mutex::new(());
static APP_LOG: Mutex<()> = Mutex::new(());
static HOTKEY_STATUS: Mutex<String> = Mutex::new(String::new());
static COPY_BUSY: AtomicBool = AtomicBool::new(false);
static UPDATE_ITEM: Mutex<Option<tauri::menu::MenuItem<tauri::Wry>>> = Mutex::new(None);
static SETTINGS: Mutex<Settings> = Mutex::new(Settings {
    hotkey: String::new(),
    paused: false,
    league: String::new(),
    stash_overlay: false,
});
static HOTKEY_CHECKS: Mutex<Vec<(String, CheckMenuItem<tauri::Wry>)>> = Mutex::new(Vec::new());
static PAUSE_ITEM: Mutex<Option<MenuItem<tauri::Wry>>> = Mutex::new(None);
static STASH_ITEM: Mutex<Option<MenuItem<tauri::Wry>>> = Mutex::new(None);
static APP: OnceLock<tauri::AppHandle> = OnceLock::new();
static BOUND_VK: AtomicU16 = AtomicU16::new(0);
static STASH_ON: AtomicBool = AtomicBool::new(false);
static STASH_HIDDEN: AtomicBool = AtomicBool::new(false);
const STASH_HOTKEY: &str = "Ctrl+Shift+S";

const HOTKEY_PRESETS: [&str; 7] = ["Ctrl+D", "Ctrl+Shift+D", "Alt+D", "Ctrl+E", "F2", "Mouse4", "Mouse5"];

#[derive(Clone, Serialize, Deserialize)]
struct Settings {
    hotkey: String,
    paused: bool,
    #[serde(default)]
    league: String,
    #[serde(default)]
    stash_overlay: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            hotkey: "Ctrl+D".into(),
            paused: false,
            league: String::new(),
            stash_overlay: false,
        }
    }
}

struct PendingUpdate {
    update: Update,
    bytes: Vec<u8>,
}

static PENDING_UPDATE: Mutex<Option<PendingUpdate>> = Mutex::new(None);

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

async fn wait_for_cancel(started: u64) {
    loop {
        if HTTP_GEN.load(std::sync::atomic::Ordering::SeqCst) != started {
            return;
        }
        tokio::time::sleep(std::time::Duration::from_millis(15)).await;
    }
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

static HTTP_GEN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

#[tauri::command]
fn cancel_http() {
    HTTP_GEN.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
}

#[tauri::command]
fn trade_log_line(line: String) {
    let path = trade_log_path();
    let Ok(_guard) = TRADE_LOG.lock() else { return };
    let Some(parent) = path.parent() else { return };
    let _ = create_dir_all(parent);
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(&path) {
        let _ = writeln!(file, "{} {line}", iso_now());
    }
}

#[tauri::command]
async fn http_request(req: HttpReq) -> Result<HttpRes, String> {
    if !host_allowed(&req.url) {
        return Err("Only the public trade and poe.ninja hosts are allowed.".into());
    }
    let started = HTTP_GEN.load(std::sync::atomic::Ordering::SeqCst);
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
    let response = match tokio::select! {
        response = builder.send() => response,
        _ = wait_for_cancel(started) => return Err("Price check cancelled.".into()),
    } {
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
    let note = if status >= 400 || body.len() <= 500 { body.as_str() } else { "" };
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

fn reveal(app: &tauri::AppHandle) {
    let Some(window) = app.get_webview_window("overlay") else {
        append_app_log("show failed: overlay window missing");
        return;
    };
    let game = game_window();
    center_on_game_monitor(&window);
    let _ = window.show();
    let _ = window.unminimize();
    // Showing the overlay must not take focus. The next Ctrl+D only copies while the game is focused.
    restore_game_focus(game);
}

fn request_price(app: &tauri::AppHandle, source: &str) {
    let _busy = if source == "hotkey" {
        if COPY_BUSY.swap(true, Ordering::SeqCst) {
            append_app_log("ignored repeat Ctrl+D while a copy is in progress");
            return;
        }
        Some(CopyBusy)
    } else {
        None
    };
    append_app_log(&format!("price requested via {source}"));
    let text = if source == "hotkey" {
        copy_hovered_item(app)
    } else {
        app.clipboard().read_text().unwrap_or_default()
    };
    let first = text.lines().next().unwrap_or("").chars().take(120).collect::<String>();
    append_app_log(&format!("clipboard first-line: {first}"));
    reveal(app);
    if let Err(err) = app.emit("price-request", text) {
        append_app_log(&format!("emit price-request failed: {err}"));
    }
}

struct CopyBusy;

impl Drop for CopyBusy {
    fn drop(&mut self) {
        COPY_BUSY.store(false, Ordering::SeqCst);
    }
}

/// One Ctrl+Alt+C while Path of Exile is focused, then the new clipboard text.
/// The previous clipboard is put back. No second keystroke.
fn copy_hovered_item(app: &tauri::AppHandle) -> String {
    if !game_is_focused() {
        append_app_log("game not focused; not sending a key");
        return app.clipboard().read_text().unwrap_or_default();
    }
    let previous = app.clipboard().read_text().unwrap_or_default();
    if !send_advanced_copy() {
        append_app_log("advanced copy keystroke failed");
        return previous;
    }
    let mut copied = String::new();
    let deadline = std::time::Instant::now() + std::time::Duration::from_millis(800);
    loop {
        if let Ok(text) = app.clipboard().read_text() {
            if text != previous && text.contains("Rarity:") {
                copied = text;
                break;
            }
        }
        if std::time::Instant::now() >= deadline {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
    let _ = app.clipboard().write_text(&previous);
    if copied.contains("Rarity:") {
        let kind = if copied.contains("{ ") { "advanced" } else { "basic" };
        append_app_log(&format!("copied {kind} item text"));
        return copied;
    }
    if previous.contains("Rarity:") {
        append_app_log("advanced copy missed; using clipboard item text");
        return previous;
    }
    append_app_log("copy produced no item");
    String::new()
}

fn settings_path() -> PathBuf {
    data_dir().join("settings.json")
}

fn normalize_settings(mut settings: Settings) -> Settings {
    settings.hotkey = normalize_bind(&settings.hotkey).unwrap_or_else(|| "Ctrl+D".into());
    settings
}

/// Canonical bind string. Old settings such as `Ctrl+D` stay valid.
/// Mouse binds are `Mouse4`, `Mouse5`, `MiddleClick`, with optional Ctrl/Alt/Shift.
fn normalize_bind(raw: &str) -> Option<String> {
    let mut ctrl = false;
    let mut alt = false;
    let mut shift = false;
    let mut key = String::new();
    for token in raw.split('+').map(str::trim).filter(|part| !part.is_empty()) {
        let upper = token.to_ascii_uppercase();
        match upper.as_str() {
            "CTRL" | "CONTROL" => ctrl = true,
            "ALT" => alt = true,
            "SHIFT" => shift = true,
            _ if !key.is_empty() => return None,
            _ => key = canonical_key(&upper)?,
        }
    }
    if key.is_empty() {
        return None;
    }
    let mut parts = Vec::new();
    if ctrl {
        parts.push("Ctrl".to_string());
    }
    if alt {
        parts.push("Alt".to_string());
    }
    if shift {
        parts.push("Shift".to_string());
    }
    parts.push(key);
    Some(parts.join("+"))
}

fn canonical_key(upper: &str) -> Option<String> {
    match upper {
        "MOUSE4" | "XBUTTON1" => return Some("Mouse4".into()),
        "MOUSE5" | "XBUTTON2" => return Some("Mouse5".into()),
        "MIDDLECLICK" | "MBUTTON" | "MIDDLE" => return Some("MiddleClick".into()),
        "LEFTCLICK" | "RIGHTCLICK" | "LBUTTON" | "RBUTTON" => return None,
        _ => {}
    }
    if upper.len() == 1 && upper.chars().all(|ch| ch.is_ascii_alphanumeric()) {
        return Some(upper.to_string());
    }
    if let Some(num) = upper.strip_prefix('F') {
        if let Ok(n) = num.parse::<u8>() {
            if (1..=24).contains(&n) {
                return Some(format!("F{n}"));
            }
        }
    }
    if let Some(num) = upper.strip_prefix("NUM") {
        if num.len() == 1 && num.chars().all(|ch| ch.is_ascii_digit()) {
            return Some(format!("Num{num}"));
        }
    }
    let named = match upper {
        "SPACE" => "Space",
        "TAB" => "Tab",
        "ENTER" => "Enter",
        "BACKSPACE" => "Backspace",
        "DELETE" => "Delete",
        "INSERT" => "Insert",
        "HOME" => "Home",
        "END" => "End",
        "PAGEUP" => "PageUp",
        "PAGEDOWN" => "PageDown",
        "UP" | "ARROWUP" => "Up",
        "DOWN" | "ARROWDOWN" => "Down",
        "LEFT" | "ARROWLEFT" => "Left",
        "RIGHT" | "ARROWRIGHT" => "Right",
        "MINUS" => "Minus",
        "EQUAL" => "Equal",
        _ => return None,
    };
    Some(named.into())
}

fn is_mouse_bind(bind: &str) -> bool {
    bind.ends_with("Mouse4") || bind.ends_with("Mouse5") || bind.ends_with("MiddleClick")
}

fn keyboard_vk(bind: &str) -> u16 {
    let key = bind.rsplit('+').next().unwrap_or("");
    if key.len() == 1 {
        return key.chars().next().unwrap_or('\0') as u16;
    }
    if let Some(num) = key.strip_prefix('F') {
        if let Ok(n) = num.parse::<u16>() {
            if (1..=24).contains(&n) {
                return 0x70 + n - 1;
            }
        }
    }
    0
}

fn load_settings() -> Settings {
    let settings = std::fs::read_to_string(settings_path())
        .ok()
        .and_then(|text| serde_json::from_str::<Settings>(&text).ok())
        .map(normalize_settings)
        .unwrap_or_default();
    save_settings(&settings);
    settings
}

fn save_settings(settings: &Settings) {
    if create_dir_all(data_dir()).is_err() {
        return;
    }
    if let Ok(text) = serde_json::to_string_pretty(settings) {
        if let Err(err) = std::fs::write(settings_path(), text) {
            append_app_log(&format!("settings save failed: {err}"));
        }
    }
}

fn current_settings() -> Settings {
    SETTINGS.lock().map(|settings| settings.clone()).unwrap_or_default()
}

fn hotkey_caption(settings: &Settings) -> String {
    if settings.paused {
        "Paused".into()
    } else {
        settings.hotkey.clone()
    }
}

fn tray_tooltip(settings: &Settings) -> String {
    if settings.paused {
        "QUICK PRICE (Paused)".into()
    } else {
        format!("QUICK PRICE ({})", settings.hotkey)
    }
}

fn refresh_tray(app: &tauri::AppHandle) {
    let settings = current_settings();
    if let Some(tray) = app.tray_by_id("quick-price") {
        let _ = tray.set_tooltip(Some(tray_tooltip(&settings)));
    }
    if let Ok(checks) = HOTKEY_CHECKS.lock() {
        for (preset, item) in checks.iter() {
            let _ = item.set_checked(!settings.paused && preset == &settings.hotkey);
        }
    }
    if let Ok(slot) = PAUSE_ITEM.lock() {
        if let Some(item) = slot.as_ref() {
            let _ = item.set_text(if settings.paused { "Resume hotkey" } else { "Pause hotkey" });
        }
    }
    if let Ok(slot) = STASH_ITEM.lock() {
        if let Some(item) = slot.as_ref() {
            let _ = item.set_text(stash_menu_label());
        }
    }
    let _ = app.emit("hotkey-changed", hotkey_caption(&settings));
}

fn register_stash_hotkey(app: &tauri::AppHandle) {
    if let Err(err) = app.global_shortcut().on_shortcut(STASH_HOTKEY, |app, _shortcut, event| {
        if event.state == ShortcutState::Pressed {
            toggle_stash_overlay(app);
        }
    }) {
        append_app_log(&format!("stash hotkey failed: {err}"));
    }
}

fn stash_menu_label() -> &'static str {
    if STASH_ON.load(Ordering::SeqCst) && !STASH_HIDDEN.load(Ordering::SeqCst) {
        "Stash overlay: Hide"
    } else {
        "Stash overlay: Show"
    }
}

fn open_settings_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("settings") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn toggle_stash_overlay(app: &tauri::AppHandle) {
    if STASH_ON.load(Ordering::SeqCst) && !STASH_HIDDEN.load(Ordering::SeqCst) {
        hide_stash_panel(app);
        return;
    }
    set_stash_visible(app, true);
}

fn hide_stash_panel(app: &tauri::AppHandle) {
    STASH_HIDDEN.store(true, Ordering::SeqCst);
    for label in ["badges", "stash"] {
        if let Some(window) = app.get_webview_window(label) {
            let _ = window.hide();
        }
    }
    refresh_tray(app);
    append_app_log("stash overlay hidden");
}

fn set_stash_visible(app: &tauri::AppHandle, visible: bool) {
    STASH_ON.store(visible, Ordering::SeqCst);
    STASH_HIDDEN.store(!visible, Ordering::SeqCst);
    if let Ok(mut slot) = SETTINGS.lock() {
        slot.stash_overlay = visible;
    }
    save_settings(&current_settings());
    // Show immediately. A tray click leaves Path of Exile unfocused, and waiting
    // for focus made the menu item look like it did nothing.
    for label in ["badges", "stash"] {
        if let Some(window) = app.get_webview_window(label) {
            if visible {
                let _ = window.show();
            } else {
                let _ = window.hide();
            }
        }
    }
    let _ = app.emit("stash-overlay", visible);
    refresh_tray(app);
    append_app_log(if visible { "stash overlay on" } else { "stash overlay off" });
}

fn spawn_stash_focus_watch(app: &tauri::AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_millis(300));
        if !STASH_ON.load(Ordering::SeqCst) {
            continue;
        }
        let focused = game_is_focused();
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            if !STASH_ON.load(Ordering::SeqCst) || STASH_HIDDEN.load(Ordering::SeqCst) {
                return;
            }
            if let Some(panel) = handle.get_webview_window("stash") {
                let _ = panel.show();
            }
            if let Some(badges) = handle.get_webview_window("badges") {
                if focused {
                    let _ = badges.show();
                } else {
                    let _ = badges.hide();
                }
            }
        });
    });
}

fn register_hotkey(app: &tauri::AppHandle, hotkey: &str) -> Result<(), String> {
    app.global_shortcut()
        .on_shortcut(hotkey, |app, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                request_price(app, "hotkey");
            }
        })
        .map_err(|err| err.to_string())
}

fn sync_hotkey(app: &tauri::AppHandle, previous: Option<&str>, startup: bool) {
    let settings = current_settings();
    BOUND_VK.store(keyboard_vk(&settings.hotkey), Ordering::SeqCst);
    stop_mouse_watch();
    if let Err(err) = app.global_shortcut().unregister_all() {
        append_app_log(&format!("hotkey unregister failed: {err}"));
    }
    register_stash_hotkey(app);
    if settings.paused {
        set_hotkey_status("hotkey paused");
        append_app_log("hotkey paused");
        refresh_tray(app);
        return;
    }
    if is_mouse_bind(&settings.hotkey) {
        match start_mouse_watch(&settings.hotkey) {
            Ok(()) => {
                let status = format!("hotkey registered {}", settings.hotkey);
                set_hotkey_status(&status);
                append_app_log(&status);
            }
            Err(err) => {
                let message = format!("hotkey failed: {err}");
                set_hotkey_status(&message);
                append_app_log(&message);
                if let Some(prev) = previous {
                    if prev != settings.hotkey {
                        if let Ok(mut slot) = SETTINGS.lock() {
                            slot.hotkey = prev.to_string();
                        }
                        save_settings(&current_settings());
                        append_app_log(&format!("hotkey restored {prev}"));
                        sync_hotkey(app, None, false);
                        return;
                    }
                }
                if startup {
                    reveal(app);
                    let _ = app.emit("hotkey-failed", message);
                }
            }
        }
        refresh_tray(app);
        return;
    }
    match register_hotkey(app, &settings.hotkey) {
        Ok(()) => {
            let status = format!("hotkey registered {}", settings.hotkey);
            set_hotkey_status(&status);
            append_app_log(&status);
        }
        Err(err) => {
            let message = format!("hotkey failed: {err}");
            set_hotkey_status(&message);
            append_app_log(&message);
            if let Some(prev) = previous {
                if prev != settings.hotkey {
                    if let Ok(mut slot) = SETTINGS.lock() {
                        slot.hotkey = prev.to_string();
                    }
                    save_settings(&current_settings());
                    if register_hotkey(app, prev).is_ok() {
                        let status = format!("hotkey registered {prev}");
                        set_hotkey_status(&status);
                        append_app_log(&format!("hotkey restored {prev}"));
                    }
                }
            }
            if startup {
                reveal(app);
                let _ = app.emit("hotkey-failed", message);
            }
        }
    }
    refresh_tray(app);
}

fn set_hotkey(app: &tauri::AppHandle, hotkey: &str) -> Result<String, String> {
    let Some(bind) = normalize_bind(hotkey) else {
        append_app_log(&format!("ignored unknown hotkey {hotkey}"));
        return Err("That key cannot be used. Left click and right click are not binds.".into());
    };
    let previous = current_settings().hotkey;
    if let Ok(mut slot) = SETTINGS.lock() {
        slot.hotkey = bind.clone();
        slot.paused = false;
    }
    save_settings(&current_settings());
    append_app_log(&format!("hotkey set {bind}"));
    sync_hotkey(app, Some(&previous), false);
    let status = HOTKEY_STATUS.lock().map(|status| status.clone()).unwrap_or_default();
    if status.starts_with("hotkey failed") {
        return Err(status);
    }
    Ok(bind)
}

fn begin_bind_capture(app: &tauri::AppHandle) {
    let Some(window) = app.get_webview_window("overlay") else {
        return;
    };
    center_on_game_monitor(&window);
    let _ = window.show();
    let _ = window.unminimize();
    let _ = window.set_focus();
    let _ = app.emit("bind-start", ());
    append_app_log("bind capture started");
}

fn stop_mouse_watch() {
    #[cfg(windows)]
    windows::stop_mouse_watch();
}

fn start_mouse_watch(bind: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        return windows::start_mouse_watch(bind);
    }
    #[cfg(not(windows))]
    {
        let _ = bind;
        Err("mouse binds are Windows-only".into())
    }
}

fn toggle_pause(app: &tauri::AppHandle) {
    if let Ok(mut slot) = SETTINGS.lock() {
        slot.paused = !slot.paused;
    }
    let settings = current_settings();
    save_settings(&settings);
    append_app_log(if settings.paused { "hotkey pause" } else { "hotkey resume" });
    sync_hotkey(app, None, false);
}

fn install_tray(app: &tauri::AppHandle) -> tauri::Result<()> {
    let settings = current_settings();
    let settings_item = MenuItem::with_id(app, "settings", "Settings...", true, None::<&str>)?;
    let stash_overlay = MenuItem::with_id(app, "stash-overlay", stash_menu_label(), true, None::<&str>)?;
    if let Ok(mut slot) = STASH_ITEM.lock() {
        *slot = Some(stash_overlay.clone());
    }
    let pause = MenuItem::with_id(
        app,
        "pause",
        if settings.paused { "Resume hotkey" } else { "Pause hotkey" },
        true,
        None::<&str>,
    )?;
    if let Ok(mut slot) = PAUSE_ITEM.lock() {
        *slot = Some(pause.clone());
    }
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&settings_item, &pause, &stash_overlay, &quit])?;
    let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/32x32.png"))?;
    TrayIconBuilder::with_id("quick-price")
        .tooltip(tray_tooltip(&settings))
        .icon(icon)
        .menu(&menu)
        .on_menu_event(|app, event| {
            let id = event.id.0.as_str();
            if let Some(hotkey) = id.strip_prefix("hotkey:") {
                let _ = set_hotkey(app, hotkey);
                return;
            }
            match id {
                "settings" => open_settings_window(app),
                "stash-overlay" => toggle_stash_overlay(app),
                "pause" => toggle_pause(app),
                "quit" => app.exit(0),
                _ => {}
            }
        })
        .build(app)?;
    append_app_log("tray ready");
    Ok(())
}

fn install_hotkey(app: &tauri::AppHandle) {
    sync_hotkey(app, None, true);
}

#[tauri::command]
fn app_log(line: String) {
    append_app_log(&line);
}

#[derive(Clone, serde::Serialize)]
struct UpdateReady {
    current: String,
    version: String,
}

fn spawn_update_checks(app: &tauri::AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            look_for_update(app.clone()).await;
            tokio::time::sleep(std::time::Duration::from_secs(3 * 60 * 60)).await;
        }
    });
}

async fn look_for_update(app: tauri::AppHandle) {
    let updater = match app.updater() {
        Ok(updater) => updater,
        Err(err) => {
            append_app_log(&format!("updater check: {err}"));
            return;
        }
    };
    match updater.check().await {
        Ok(Some(update)) => match update.download(|_, _| {}, || {}).await {
            Ok(bytes) => {
                let current = update.current_version.clone();
                let version = update.version.clone();
                if let Ok(mut slot) = PENDING_UPDATE.lock() {
                    *slot = Some(PendingUpdate { update, bytes });
                }
                mark_update_ready(&app, &current, &version);
                append_app_log(&format!("updater check: update {version}"));
            }
            Err(err) => append_app_log(&format!("updater check: download failed: {err}")),
        },
        Ok(None) => append_app_log("updater check: no update"),
        Err(err) => append_app_log(&format!("updater check: {err}")),
    }
}

fn mark_update_ready(app: &tauri::AppHandle, current: &str, version: &str) {
    let current = current.to_string();
    let version = version.to_string();
    let app = app.clone();
    let _ = app.clone().run_on_main_thread(move || {
        if let Ok(slot) = UPDATE_ITEM.lock() {
            if let Some(item) = slot.as_ref() {
                let _ = item.set_enabled(true);
                let _ = item.set_text("Update ready — restart");
            }
        }
        let _ = app.emit("update-ready", UpdateReady { current, version });
    });
}

fn install_pending(restart: bool) {
    let pending = PENDING_UPDATE.lock().ok().and_then(|mut slot| slot.take());
    let Some(pending) = pending else {
        append_app_log("updater install: nothing ready");
        return;
    };
    append_app_log("updater install requested");
    let update = pending.update.restart_after_install(restart);
    if let Err(err) = update.install(&pending.bytes) {
        append_app_log(&format!("updater install failed: {err}"));
        if let Ok(mut slot) = PENDING_UPDATE.lock() {
            *slot = Some(PendingUpdate { update, bytes: pending.bytes });
        }
    }
}

#[tauri::command]
fn install_update() {
    install_pending(true);
}

#[tauri::command]
fn startup_status() -> String {
    HOTKEY_STATUS.lock().map(|status| status.clone()).unwrap_or_default()
}

#[tauri::command]
fn hotkey_label() -> String {
    hotkey_caption(&current_settings())
}

#[tauri::command]
fn set_hotkey_bind(app: tauri::AppHandle, hotkey: String) -> Result<String, String> {
    set_hotkey(&app, &hotkey)
}

#[tauri::command]
fn start_bind(app: tauri::AppHandle) {
    begin_bind_capture(&app);
}

#[derive(Serialize)]
struct CapturedFrame {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    rgb: Vec<u8>,
}

#[tauri::command]
fn read_stash_cache() -> String {
    std::fs::read_to_string(data_dir().join("stash-cache.json")).unwrap_or_default()
}

#[tauri::command]
fn write_stash_cache(text: String) -> Result<(), String> {
    if text.len() > 2_000_000 {
        return Err("Stash cache is too large.".into());
    }
    create_dir_all(data_dir()).map_err(|err| err.to_string())?;
    std::fs::write(data_dir().join("stash-cache.json"), text).map_err(|err| err.to_string())
}

#[tauri::command]
fn set_stash_overlay(app: tauri::AppHandle, visible: bool) {
    set_stash_visible(&app, visible);
}

#[tauri::command]
fn hide_stash_overlay(app: tauri::AppHandle) {
    hide_stash_panel(&app);
}

#[tauri::command]
fn open_settings(app: tauri::AppHandle) {
    open_settings_window(&app);
}

#[tauri::command]
fn toggle_pause_hotkey(app: tauri::AppHandle) {
    toggle_pause(&app);
}

#[tauri::command]
fn request_stash_scan(app: tauri::AppHandle) {
    set_stash_visible(&app, true);
    let _ = app.emit("stash-scan", ());
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SettingsSnapshot {
    hotkey: String,
    paused: bool,
    league: String,
    stash_overlay: bool,
    version: String,
    update_ready: bool,
}

#[tauri::command]
fn settings_snapshot(app: tauri::AppHandle) -> SettingsSnapshot {
    let settings = current_settings();
    SettingsSnapshot {
        hotkey: hotkey_caption(&settings),
        paused: settings.paused,
        league: settings.league,
        stash_overlay: settings.stash_overlay,
        version: app.package_info().version.to_string(),
        update_ready: PENDING_UPDATE.lock().ok().is_some_and(|slot| slot.is_some()),
    }
}

#[tauri::command]
fn set_league(app: tauri::AppHandle, league: String) {
    if let Ok(mut slot) = SETTINGS.lock() {
        slot.league = league.clone();
    }
    save_settings(&current_settings());
    let _ = app.emit("league-changed", league);
}

#[tauri::command]
fn open_logs(app: tauri::AppHandle) -> Result<(), String> {
    let path = data_dir();
    create_dir_all(&path).map_err(|err| err.to_string())?;
    tauri_plugin_opener::OpenerExt::opener(&app)
        .open_path(path.to_string_lossy().to_string(), None::<&str>)
        .map_err(|err| err.to_string())
}

#[tauri::command]
fn check_updates(app: tauri::AppHandle) {
    tauri::async_runtime::spawn(async move {
        look_for_update(app).await;
    });
}

#[tauri::command]
fn app_version(app: tauri::AppHandle) -> String {
    app.package_info().version.to_string()
}

#[tauri::command]
fn place_stash_overlay(app: tauri::AppHandle, x: i32, y: i32, width: u32, height: u32) {
    if let Some(badges) = app.get_webview_window("badges") {
        let _ = badges.set_position(tauri::PhysicalPosition::new(x, y));
        let _ = badges.set_size(tauri::PhysicalSize::new(width.max(1), height.max(1)));
        let _ = badges.set_ignore_cursor_events(true);
    }
    if let Some(panel) = app.get_webview_window("stash") {
        let panel_w = 300;
        let left = x + width as i32 + 8;
        let _ = panel.set_position(tauri::PhysicalPosition::new(left, y));
        let _ = panel.set_size(tauri::PhysicalSize::new(panel_w, 640));
    }
}

#[tauri::command]
fn capture_game() -> Result<CapturedFrame, String> {
    #[cfg(windows)]
    {
        let (x, y, width, height, rgb) = windows::capture_poe_rgb()?;
        append_app_log(&format!("stash capture {width}x{height}"));
        return Ok(CapturedFrame { x, y, width, height, rgb });
    }
    #[cfg(not(windows))]
    {
        Err("Stash capture is Windows-only.".into())
    }
}

#[tauri::command]
fn finish_bind() {
    restore_game_focus(game_window());
    append_app_log("bind capture finished");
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

fn game_window() -> isize {
    #[cfg(windows)]
    {
        return windows::poe_hwnd();
    }
    #[cfg(not(windows))]
    {
        0
    }
}

fn restore_game_focus(hwnd: isize) {
    #[cfg(windows)]
    {
        if hwnd != 0 {
            windows::focus_hwnd(hwnd);
        }
    }
    #[cfg(not(windows))]
    {
        let _ = hwnd;
    }
}

fn game_is_focused() -> bool {
    #[cfg(windows)]
    {
        return windows::poe_focused();
    }
    #[cfg(not(windows))]
    {
        false
    }
}

fn send_advanced_copy() -> bool {
    #[cfg(windows)]
    {
        return windows::send_ctrl_alt_c();
    }
    #[cfg(not(windows))]
    {
        false
    }
}

fn center_on_game_monitor(window: &tauri::WebviewWindow) {
    #[cfg(windows)]
    {
        if let Some((x, y)) = windows::game_monitor_center() {
            let size = window.outer_size().unwrap_or(tauri::PhysicalSize::new(400, 560));
            let left = x - size.width as i32 / 2;
            let top = y - size.height as i32 / 2;
            let _ = window.set_position(tauri::PhysicalPosition::new(left, top));
            append_app_log(&format!("centered on monitor {x},{y}"));
        }
    }
    #[cfg(not(windows))]
    {
        let _ = window;
    }
}

#[cfg(windows)]
mod windows {
    use std::mem::size_of;

    use windows_sys::Win32::Foundation::{CloseHandle, HWND, LPARAM, LRESULT, RECT, WPARAM};
    use windows_sys::Win32::Graphics::Gdi::{
        BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits,
        GetMonitorInfoW, MonitorFromWindow, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
        DIB_RGB_COLORS, MONITORINFO, MONITOR_DEFAULTTONEAREST, SRCCOPY,
    };
    use windows_sys::Win32::System::Threading::{
        GetCurrentThreadId, OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_CONTROL,
        VK_F2, VK_LSHIFT, VK_MENU, VK_RSHIFT, VK_SHIFT,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, DispatchMessageW, EnumWindows, GetDesktopWindow, GetForegroundWindow, GetMessageW,
        GetWindowRect, GetWindowTextW, GetWindowThreadProcessId, IsWindowVisible, PeekMessageW, PostThreadMessageW,
        SetForegroundWindow, SetWindowsHookExW, TranslateMessage, UnhookWindowsHookEx, HC_ACTION, MSG,
        MSLLHOOKSTRUCT, PM_NOREMOVE, WH_MOUSE_LL, WM_MBUTTONDOWN, WM_QUIT, WM_XBUTTONDOWN, XBUTTON1, XBUTTON2,
    };

    static MOUSE_BIND: std::sync::Mutex<String> = std::sync::Mutex::new(String::new());
    static HOOK_THREAD: std::sync::Mutex<u32> = std::sync::Mutex::new(0);
    static HOOK_JOIN: std::sync::Mutex<Option<std::thread::JoinHandle<()>>> = std::sync::Mutex::new(None);
    static HOOK_READY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

    pub fn start_mouse_watch(bind: &str) -> Result<(), String> {
        if let Ok(mut slot) = MOUSE_BIND.lock() {
            *slot = bind.to_string();
        }
        if HOOK_READY.load(std::sync::atomic::Ordering::SeqCst) {
            return Ok(());
        }
        let join = std::thread::Builder::new()
            .name("quick-price-mouse".into())
            .spawn(mouse_thread)
            .map_err(|err| err.to_string())?;
        if let Ok(mut slot) = HOOK_JOIN.lock() {
            *slot = Some(join);
        }
        for _ in 0..50 {
            if HOOK_READY.load(std::sync::atomic::Ordering::SeqCst) {
                return Ok(());
            }
            let finished = HOOK_JOIN
                .lock()
                .ok()
                .and_then(|slot| slot.as_ref().map(|join| join.is_finished()))
                .unwrap_or(true);
            if finished {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        stop_mouse_watch();
        Err("Windows did not install the mouse hook.".into())
    }

    pub fn stop_mouse_watch() {
        if let Ok(mut slot) = MOUSE_BIND.lock() {
            slot.clear();
        }
        let thread_id = HOOK_THREAD.lock().map(|id| *id).unwrap_or(0);
        if thread_id != 0 {
            unsafe {
                PostThreadMessageW(thread_id, WM_QUIT, 0, 0);
            }
        }
        if let Ok(mut slot) = HOOK_JOIN.lock() {
            if let Some(join) = slot.take() {
                let _ = join.join();
            }
        }
        if let Ok(mut slot) = HOOK_THREAD.lock() {
            *slot = 0;
        }
        HOOK_READY.store(false, std::sync::atomic::Ordering::SeqCst);
    }

    fn mouse_thread() {
        unsafe {
            let mut msg = std::mem::zeroed::<MSG>();
            PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_NOREMOVE);
            if let Ok(mut slot) = HOOK_THREAD.lock() {
                *slot = GetCurrentThreadId();
            }
            let hook = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_proc), std::ptr::null_mut(), 0);
            if hook.is_null() {
                super::append_app_log("mouse hook failed");
                if let Ok(mut slot) = HOOK_THREAD.lock() {
                    *slot = 0;
                }
                return;
            }
            HOOK_READY.store(true, std::sync::atomic::Ordering::SeqCst);
            super::append_app_log("mouse hook ready");
            while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
            UnhookWindowsHookEx(hook);
            HOOK_READY.store(false, std::sync::atomic::Ordering::SeqCst);
            super::append_app_log("mouse hook stopped");
        }
    }

    unsafe extern "system" fn mouse_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
        if code == HC_ACTION as i32 && lparam != 0 {
            let info = &*(lparam as *const MSLLHOOKSTRUCT);
            if mouse_matches(wparam as u32, info.mouseData) && poe_focused() {
                if let Some(app) = super::APP.get().cloned() {
                    std::thread::spawn(move || super::request_price(&app, "hotkey"));
                }
            }
        }
        CallNextHookEx(std::ptr::null_mut(), code, wparam, lparam)
    }

    fn mouse_matches(message: u32, mouse_data: u32) -> bool {
        let bind = MOUSE_BIND.lock().map(|slot| slot.clone()).unwrap_or_default();
        if bind.is_empty() {
            return false;
        }
        let button = if message == WM_MBUTTONDOWN {
            "MiddleClick"
        } else if message == WM_XBUTTONDOWN {
            match ((mouse_data >> 16) & 0xffff) as u16 {
                XBUTTON1 => "Mouse4",
                XBUTTON2 => "Mouse5",
                _ => return false,
            }
        } else {
            return false;
        };
        if !bind.ends_with(button) {
            return false;
        }
        let want_ctrl = bind.split('+').any(|part| part == "Ctrl");
        let want_alt = bind.split('+').any(|part| part == "Alt");
        let want_shift = bind.split('+').any(|part| part == "Shift");
        unsafe {
            key_down(VK_CONTROL) == want_ctrl && key_down(VK_MENU) == want_alt && key_down(VK_SHIFT) == want_shift
        }
    }

    unsafe fn key_down(vk: u16) -> bool {
        GetAsyncKeyState(vk as i32) < 0
    }

    /// Read-only capture of the Path of Exile client. Returns window origin, size, and RGB bytes.
    pub fn capture_poe_rgb() -> Result<(i32, i32, u32, u32, Vec<u8>), String> {
        unsafe {
            let hwnd = find_poe_window();
            if hwnd.is_null() {
                return Err("Path of Exile is not open.".into());
            }
            let mut rect = RECT { left: 0, top: 0, right: 0, bottom: 0 };
            if GetWindowRect(hwnd, &mut rect) == 0 {
                return Err("Could not read the game window.".into());
            }
            let width = (rect.right - rect.left).max(1);
            let height = (rect.bottom - rect.top).max(1);
            let hdc = GetDC(hwnd);
            if hdc.is_null() {
                return Err("Could not read the game window pixels.".into());
            }
            let mem = CreateCompatibleDC(hdc);
            let bitmap = CreateCompatibleBitmap(hdc, width, height);
            let old = SelectObject(mem, bitmap as _);
            let copied = BitBlt(mem, 0, 0, width, height, hdc, 0, 0, SRCCOPY);
            let mut info = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: width,
                    biHeight: -height,
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB,
                    biSizeImage: 0,
                    biXPelsPerMeter: 0,
                    biYPelsPerMeter: 0,
                    biClrUsed: 0,
                    biClrImportant: 0,
                },
                bmiColors: [std::mem::zeroed()],
            };
            let mut bgra = vec![0u8; (width * height * 4) as usize];
            let lines = GetDIBits(
                mem,
                bitmap,
                0,
                height as u32,
                bgra.as_mut_ptr() as *mut _,
                &mut info,
                DIB_RGB_COLORS,
            );
            SelectObject(mem, old);
            DeleteObject(bitmap as _);
            DeleteDC(mem);
            ReleaseDC(hwnd, hdc);
            if copied == 0 || lines == 0 {
                return Err("Screen capture failed.".into());
            }
            let mut rgb = Vec::with_capacity((width * height * 3) as usize);
            for pixel in bgra.chunks_exact(4) {
                rgb.push(pixel[2]);
                rgb.push(pixel[1]);
                rgb.push(pixel[0]);
            }
            Ok((rect.left, rect.top, width as u32, height as u32, rgb))
        }
    }

    pub fn poe_focused() -> bool {
        unsafe {
            let hwnd = GetForegroundWindow();
            !hwnd.is_null() && poe_window(hwnd)
        }
    }

    pub fn poe_hwnd() -> isize {
        unsafe {
            let hwnd = GetForegroundWindow();
            if hwnd.is_null() || !poe_window(hwnd) {
                return 0;
            }
            hwnd as isize
        }
    }

    pub fn focus_hwnd(hwnd: isize) {
        unsafe {
            let window = hwnd as HWND;
            if !window.is_null() {
                SetForegroundWindow(window);
            }
        }
    }

    fn process_name(hwnd: HWND) -> String {
        unsafe {
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, &mut pid);
            if pid == 0 {
                return String::new();
            }
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if handle.is_null() {
                return String::new();
            }
            let mut buffer = [0u16; 512];
            let mut length = buffer.len() as u32;
            let ok = QueryFullProcessImageNameW(handle, 0, buffer.as_mut_ptr(), &mut length);
            CloseHandle(handle);
            if ok == 0 {
                return String::new();
            }
            String::from_utf16_lossy(&buffer[..length as usize])
        }
    }

    /// One chord: Ctrl+Alt+C. That is the game's advanced item copy.
    /// The price hotkey may still be held (Ctrl+Shift+D, Alt+D, Ctrl+E, F2).
    /// Shift left down turns the chord into Ctrl+Shift+Alt+C, which the game ignores.
    pub fn send_ctrl_alt_c() -> bool {
        unsafe {
            let release = [
                key_input(VK_SHIFT, KEYEVENTF_KEYUP),
                key_input(VK_LSHIFT, KEYEVENTF_KEYUP),
                key_input(VK_RSHIFT, KEYEVENTF_KEYUP),
                key_input(0x44u16, KEYEVENTF_KEYUP),
                key_input(0x45u16, KEYEVENTF_KEYUP),
                key_input(VK_F2, KEYEVENTF_KEYUP),
            ];
            let released = SendInput(release.len() as u32, release.as_ptr(), size_of::<INPUT>() as i32);
            if released != release.len() as u32 {
                return false;
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
            let bound = super::BOUND_VK.load(std::sync::atomic::Ordering::SeqCst);
            if bound != 0 {
                let release_key = [key_input(bound, KEYEVENTF_KEYUP)];
                let _ = SendInput(1, release_key.as_ptr(), size_of::<INPUT>() as i32);
            }
            let inputs = [
                key_input(VK_CONTROL, 0),
                key_input(VK_MENU, 0),
                key_input(0x43u16, 0),
                key_input(0x43u16, KEYEVENTF_KEYUP),
                key_input(VK_MENU, KEYEVENTF_KEYUP),
                key_input(VK_CONTROL, KEYEVENTF_KEYUP),
            ];
            let sent = SendInput(inputs.len() as u32, inputs.as_ptr(), size_of::<INPUT>() as i32);
            sent == inputs.len() as u32
        }
    }

    fn key_input(vk: u16, flags: u32) -> INPUT {
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk,
                    wScan: 0,
                    dwFlags: flags,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        }
    }

    fn find_poe_window() -> HWND {
        unsafe {
            let mut found: HWND = std::ptr::null_mut();
            EnumWindows(Some(enum_poe), &mut found as *mut HWND as LPARAM);
            found
        }
    }

    unsafe extern "system" fn enum_poe(hwnd: HWND, lparam: LPARAM) -> i32 {
        if IsWindowVisible(hwnd) == 0 {
            return 1;
        }
        if poe_window(hwnd) {
            let found = &mut *(lparam as *mut HWND);
            *found = hwnd;
            return 0;
        }
        1
    }

    fn poe_window(hwnd: HWND) -> bool {
        unsafe {
            if process_name(hwnd).to_lowercase().contains("pathofexile") {
                return true;
            }
            let mut title = [0u16; 256];
            let len = GetWindowTextW(hwnd, title.as_mut_ptr(), title.len() as i32);
            if len <= 0 {
                return false;
            }
            String::from_utf16_lossy(&title[..len as usize])
                .to_lowercase()
                .contains("path of exile")
        }
    }

    pub fn game_monitor_center() -> Option<(i32, i32)> {
        unsafe {
            let poe = find_poe_window();
            let hwnd = if !poe.is_null() {
                poe
            } else {
                let foreground = GetForegroundWindow();
                if foreground.is_null() { GetDesktopWindow() } else { foreground }
            };
            let monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
            if monitor.is_null() {
                return None;
            }
            let mut info = MONITORINFO {
                cbSize: size_of::<MONITORINFO>() as u32,
                rcMonitor: RECT { left: 0, top: 0, right: 0, bottom: 0 },
                rcWork: RECT { left: 0, top: 0, right: 0, bottom: 0 },
                dwFlags: 0,
            };
            if GetMonitorInfoW(monitor, &mut info) == 0 {
                return None;
            }
            let work = info.rcWork;
            Some(((work.left + work.right) / 2, (work.top + work.bottom) / 2))
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            http_request,
            cancel_http,
            trade_log_line,
            cursor_position,
            app_log,
            startup_status,
            hotkey_label,
            set_hotkey_bind,
            start_bind,
            finish_bind,
            capture_game,
            read_stash_cache,
            write_stash_cache,
            set_stash_overlay,
            hide_stash_overlay,
            place_stash_overlay,
            install_update,
            open_settings,
            toggle_pause_hotkey,
            request_stash_scan,
            settings_snapshot,
            set_league,
            open_logs,
            check_updates,
            app_version
        ])
        .setup(|app| {
            append_app_log("startup");
            let _ = APP.set(app.handle().clone());
            let settings = load_settings();
            if settings.stash_overlay {
                STASH_ON.store(true, Ordering::SeqCst);
            }
            if let Ok(mut slot) = SETTINGS.lock() {
                *slot = settings;
            }
            if let Err(err) = install_tray(app.handle()) {
                append_app_log(&format!("tray failed: {err}"));
            }
            install_hotkey(app.handle());
            if let Some(badges) = app.get_webview_window("badges") {
                let _ = badges.set_ignore_cursor_events(true);
            }
            spawn_stash_focus_watch(app.handle());
            spawn_update_checks(app.handle());
            if std::env::var("QUICK_PRICE_SHOW").ok().as_deref() == Some("1") {
                append_app_log("show requested by QUICK_PRICE_SHOW");
                reveal(app.handle());
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while running QUICK PRICE")
        .run(|_app, event| {
            if let tauri::RunEvent::ExitRequested { .. } = event {
                install_pending(false);
            }
        });
}
