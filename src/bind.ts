/** A price bind: optional Ctrl/Alt/Shift plus one key or mouse button. */
export interface Bind {
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  key: string;
}

export interface BindSettings {
  hotkey: string;
  paused: boolean;
}

const MODIFIERS = new Set(["CTRL", "CONTROL", "ALT", "SHIFT"]);
const MOUSE = new Set(["MOUSE4", "MOUSE5", "MIDDLECLICK"]);
const NAMED = new Set([
  "SPACE",
  "TAB",
  "ENTER",
  "BACKSPACE",
  "DELETE",
  "INSERT",
  "HOME",
  "END",
  "PAGEUP",
  "PAGEDOWN",
  "UP",
  "DOWN",
  "LEFT",
  "RIGHT",
  "MINUS",
  "EQUAL",
]);

const CODE_KEYS: Record<string, string> = {
  Space: "Space",
  Tab: "Tab",
  Enter: "Enter",
  Backspace: "Backspace",
  Delete: "Delete",
  Insert: "Insert",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  Minus: "Minus",
  Equal: "Equal",
};

/** Parse a saved bind. Old settings such as `Ctrl+D` stay valid. */
export function parseBind(raw: string): Bind | null {
  const tokens = raw
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean);
  if (tokens.length === 0) return null;
  const bind: Bind = { ctrl: false, alt: false, shift: false, key: "" };
  for (const token of tokens) {
    const upper = token.toUpperCase();
    if (upper === "CTRL" || upper === "CONTROL") bind.ctrl = true;
    else if (upper === "ALT") bind.alt = true;
    else if (upper === "SHIFT") bind.shift = true;
    else if (bind.key) return null;
    else bind.key = canonicalKey(token);
  }
  if (!bind.key || !allowedKey(bind.key)) return null;
  return bind;
}

export function formatBind(bind: Bind): string {
  const parts: string[] = [];
  if (bind.ctrl) parts.push("Ctrl");
  if (bind.alt) parts.push("Alt");
  if (bind.shift) parts.push("Shift");
  parts.push(bind.key);
  return parts.join("+");
}

/** Canonical string, or null when the bind is not allowed. */
export function normalizeBind(raw: string): string | null {
  const bind = parseBind(raw);
  return bind ? formatBind(bind) : null;
}

export function isMouseBind(raw: string): boolean {
  const bind = parseBind(raw);
  return !!bind && MOUSE.has(bind.key.toUpperCase());
}

/** Bare left and right click are refused so a bind cannot block clicking. */
export function mouseButtonName(button: number): string | null {
  if (button === 1) return "MiddleClick";
  if (button === 3) return "Mouse4";
  if (button === 4) return "Mouse5";
  return null;
}

export function keyFromCode(code: string): string | null {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
  if (/^Numpad[0-9]$/.test(code)) return `Num${code.slice(6)}`;
  return CODE_KEYS[code] ?? null;
}

export function isModifierKey(key: string): boolean {
  return MODIFIERS.has(key.toUpperCase()) || key === "Control" || key === "Alt" || key === "Shift" || key === "Meta";
}

export function bindFromInput(input: {
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  key: string;
}): string | null {
  return normalizeBind(formatBind({ ...input, key: canonicalKey(input.key) }));
}

/** Read settings.json. A missing or unknown hotkey falls back to Ctrl+D. */
export function readBindSettings(text: string): BindSettings {
  try {
    const parsed = JSON.parse(text) as { hotkey?: unknown; paused?: unknown };
    const hotkey = typeof parsed.hotkey === "string" ? normalizeBind(parsed.hotkey) : null;
    return { hotkey: hotkey ?? "Ctrl+D", paused: parsed.paused === true };
  } catch {
    return { hotkey: "Ctrl+D", paused: false };
  }
}

export function writeBindSettings(settings: BindSettings): string {
  const hotkey = normalizeBind(settings.hotkey) ?? "Ctrl+D";
  return `${JSON.stringify({ hotkey, paused: settings.paused }, null, 2)}\n`;
}

function canonicalKey(token: string): string {
  const upper = token.toUpperCase();
  if (upper === "MOUSE4" || upper === "XBUTTON1") return "Mouse4";
  if (upper === "MOUSE5" || upper === "XBUTTON2") return "Mouse5";
  if (upper === "MIDDLECLICK" || upper === "MBUTTON" || upper === "MIDDLE") return "MiddleClick";
  if (upper === "CONTROL" || upper === "CTRL" || upper === "ALT" || upper === "SHIFT") return "";
  if (/^[A-Z]$/.test(upper) || /^[0-9]$/.test(upper)) return upper;
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(upper)) return upper;
  if (/^NUM[0-9]$/.test(upper)) return `Num${upper.slice(3)}`;
  const named = [...NAMED].find((name) => name === upper);
  if (!named) return token;
  if (named === "PAGEUP") return "PageUp";
  if (named === "PAGEDOWN") return "PageDown";
  if (named === "BACKSPACE") return "Backspace";
  return named.charAt(0) + named.slice(1).toLowerCase();
}

function allowedKey(key: string): boolean {
  const upper = key.toUpperCase();
  if (MOUSE.has(upper)) return true;
  if (/^[A-Z0-9]$/.test(upper)) return true;
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(upper)) return true;
  if (/^NUM[0-9]$/.test(upper)) return true;
  return NAMED.has(upper);
}
