import "./settings.css";

const root = document.querySelector("#settings")!;

interface Snapshot {
  hotkey: string;
  paused: boolean;
  league: string;
  stashOverlay: boolean;
  version: string;
  updateReady: boolean;
}

const PRESETS = ["Ctrl+D", "Mouse4", "Mouse5", "Ctrl+Shift+D", "Alt+D"];

async function boot() {
  if (!("__TAURI_INTERNALS__" in window)) {
    root.textContent = "Settings are available in the desktop app.";
    return;
  }
  const { invoke } = await import("@tauri-apps/api/core");
  const { listen } = await import("@tauri-apps/api/event");
  let snap = await invoke<Snapshot>("settings_snapshot");
  let leagues: string[] = [];
  try {
    const response = await invoke<{ status: number; body: string }>("http_request", {
      req: { url: "https://poe.ninja/poe2/api/economy/leagues", method: "GET", headers: { Accept: "application/json" }, body: null },
    });
    const payload = JSON.parse(response.body) as { id?: string; name?: string }[] | { leagues?: { id?: string; name?: string }[] };
    const rows = Array.isArray(payload) ? payload : payload.leagues ?? [];
    leagues = rows.map((row) => row.id || row.name || "").filter(Boolean);
  } catch {
    leagues = snap.league ? [snap.league] : [];
  }

  const render = () => {
    const options = leagues
      .map((league) => `<option value="${league}" ${league === snap.league ? "selected" : ""}>${league}</option>`)
      .join("");
    root.innerHTML = `<h1>SETTINGS</h1>
      <section>
        <h2>Price check</h2>
        <div>Current bind: <b>${snap.hotkey}</b></div>
        <div class="row">
          <button type="button" id="bind">Bind key / mouse...</button>
          <button type="button" id="pause">${snap.paused ? "Resume hotkey" : "Pause hotkey"}</button>
        </div>
        <div class="row">${PRESETS.map((preset) => `<button type="button" data-preset="${preset}">${preset}</button>`).join("")}</div>
      </section>
      <section>
        <h2>League</h2>
        <select id="league">${options || `<option>${snap.league || "League"}</option>`}</select>
      </section>
      <section>
        <h2>Stash overlay</h2>
        <div class="muted">Hotkey Ctrl+Shift+S. The panel stays up after you turn it on, even if the tray click took focus.</div>
        <div class="row">
          <button type="button" id="stash-toggle">${snap.stashOverlay ? "Disable" : "Enable"}</button>
          <button type="button" id="stash-show">Show</button>
          <button type="button" id="stash-hide">Hide</button>
          <button type="button" id="scan">Scan now</button>
        </div>
      </section>
      <section>
        <h2>App</h2>
        <div>Version ${snap.version}</div>
        <div class="muted">${snap.updateReady ? "Update ready. Restart to install." : "No update is waiting."}</div>
        <div class="row">
          <button type="button" id="update">Check for updates</button>
          ${snap.updateReady ? `<button type="button" id="restart">Restart to update</button>` : ""}
          <button type="button" id="logs">Open logs folder</button>
        </div>
      </section>`;
    bind();
  };

  const refresh = async () => {
    snap = await invoke<Snapshot>("settings_snapshot");
    render();
  };

  function bind() {
    document.querySelector("#bind")?.addEventListener("click", () => {
      void invoke("start_bind");
    });
    document.querySelector("#pause")?.addEventListener("click", () => {
      void invoke("toggle_pause_hotkey").then(refresh);
    });
    document.querySelectorAll<HTMLButtonElement>("[data-preset]").forEach((button) => {
      button.addEventListener("click", () => {
        void invoke("set_hotkey_bind", { hotkey: button.dataset.preset }).then(refresh);
      });
    });
    document.querySelector("#league")?.addEventListener("change", (event) => {
      const league = (event.target as HTMLSelectElement).value;
      void invoke("set_league", { league }).then(refresh);
    });
    document.querySelector("#stash-toggle")?.addEventListener("click", () => {
      void invoke("set_stash_overlay", { visible: !snap.stashOverlay }).then(refresh);
    });
    document.querySelector("#stash-show")?.addEventListener("click", () => {
      void invoke("set_stash_overlay", { visible: true }).then(refresh);
    });
    document.querySelector("#stash-hide")?.addEventListener("click", () => {
      void invoke("hide_stash_overlay").then(refresh);
    });
    document.querySelector("#scan")?.addEventListener("click", () => {
      void invoke("request_stash_scan");
    });
    document.querySelector("#update")?.addEventListener("click", () => {
      void invoke("check_updates").then(() => window.setTimeout(() => void refresh(), 1500));
    });
    document.querySelector("#restart")?.addEventListener("click", () => {
      void invoke("install_update");
    });
    document.querySelector("#logs")?.addEventListener("click", () => {
      void invoke("open_logs");
    });
  }

  await listen("hotkey-changed", () => {
    void refresh();
  });
  await listen("update-ready", () => {
    void refresh();
  });
  render();
}

void boot();
