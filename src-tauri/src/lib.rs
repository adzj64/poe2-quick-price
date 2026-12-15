use std::collections::HashMap;

use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
struct HttpReq {
    url: String,
    method: String,
    headers: HashMap<String, String>,
    body: Option<String>,
}

#[derive(Serialize)]
struct HttpRes {
    status: u16,
    headers: HashMap<String, String>,
    body: String,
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
    let response = builder.send().await.map_err(|err| err.to_string())?;
    let status = response.status().as_u16();
    let mut headers = HashMap::new();
    for (key, value) in response.headers() {
        if let Ok(text) = value.to_str() {
            headers.insert(key.as_str().to_string(), text.to_string());
        }
    }
    let body = response.text().await.map_err(|err| err.to_string())?;
    Ok(HttpRes { status, headers, body })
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
        .invoke_handler(tauri::generate_handler![http_request, cursor_position])
        .run(tauri::generate_context!())
        .expect("error while running QUICK PRICE");
}
