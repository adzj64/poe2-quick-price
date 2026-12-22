import { describe, expect, it } from "vitest";
import {
  bindFromInput,
  formatBind,
  isMouseBind,
  keyFromCode,
  mouseButtonName,
  normalizeBind,
  parseBind,
  readBindSettings,
  writeBindSettings,
} from "../src/bind";

describe("price binds", () => {
  it("keeps the old Ctrl+D setting and formats keyboard combos", () => {
    expect(normalizeBind("Ctrl+D")).toBe("Ctrl+D");
    expect(normalizeBind("ctrl+shift+d")).toBe("Ctrl+Shift+D");
    expect(normalizeBind("Alt+Q")).toBe("Alt+Q");
    expect(normalizeBind("F2")).toBe("F2");
    expect(formatBind(parseBind("Shift+Alt+Ctrl+F8")!)).toBe("Ctrl+Alt+Shift+F8");
    expect(isMouseBind("Ctrl+D")).toBe(false);
  });

  it("accepts mouse buttons with or without modifiers", () => {
    expect(normalizeBind("Mouse4")).toBe("Mouse4");
    expect(normalizeBind("Mouse5")).toBe("Mouse5");
    expect(normalizeBind("MiddleClick")).toBe("MiddleClick");
    expect(normalizeBind("Ctrl+Mouse4")).toBe("Ctrl+Mouse4");
    expect(normalizeBind("Alt+Shift+Mouse5")).toBe("Alt+Shift+Mouse5");
    expect(isMouseBind("Ctrl+Mouse4")).toBe(true);
    expect(mouseButtonName(1)).toBe("MiddleClick");
    expect(mouseButtonName(3)).toBe("Mouse4");
    expect(mouseButtonName(4)).toBe("Mouse5");
  });

  it("rejects bare left and right click, and modifier-only presses", () => {
    expect(mouseButtonName(0)).toBeNull();
    expect(mouseButtonName(2)).toBeNull();
    expect(normalizeBind("LeftClick")).toBeNull();
    expect(normalizeBind("RightClick")).toBeNull();
    expect(normalizeBind("Ctrl")).toBeNull();
    expect(normalizeBind("Ctrl+Shift")).toBeNull();
    expect(bindFromInput({ ctrl: true, alt: false, shift: false, key: "Control" })).toBeNull();
  });

  it("maps a captured key code and round-trips settings.json", () => {
    expect(keyFromCode("KeyQ")).toBe("Q");
    expect(keyFromCode("F2")).toBe("F2");
    expect(bindFromInput({ ctrl: true, alt: false, shift: false, key: "Mouse4" })).toBe("Ctrl+Mouse4");
    const saved = writeBindSettings({ hotkey: "ctrl+mouse4", paused: false });
    expect(JSON.parse(saved)).toEqual({ hotkey: "Ctrl+Mouse4", paused: false });
    expect(readBindSettings(saved)).toEqual({ hotkey: "Ctrl+Mouse4", paused: false });
    expect(readBindSettings('{"hotkey":"Ctrl+D","paused":true}')).toEqual({ hotkey: "Ctrl+D", paused: true });
    expect(readBindSettings('{"hotkey":"Mouse4"}')).toEqual({ hotkey: "Mouse4", paused: false });
    expect(readBindSettings("not json")).toEqual({ hotkey: "Ctrl+D", paused: false });
    expect(readBindSettings('{"hotkey":"RightClick","paused":false}')).toEqual({ hotkey: "Ctrl+D", paused: false });
  });
});
