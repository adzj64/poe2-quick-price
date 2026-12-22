import "./badges.css";

interface Badge {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
}

function render(badges: Badge[]) {
  const root = document.querySelector("#badges")!;
  root.innerHTML = badges
    .filter((badge) => badge.label)
    .map((badge) => {
      const left = badge.x + badge.w / 2;
      const top = badge.y + badge.h - 16;
      return `<div class="pill" style="left:${left}px;top:${top}px">${badge.label}</div>`;
    })
    .join("");
}

async function boot() {
  if (!("__TAURI_INTERNALS__" in window)) return;
  const { listen } = await import("@tauri-apps/api/event");
  await listen<Badge[]>("stash-badges", (event) => render(event.payload ?? []));
}

void boot();
