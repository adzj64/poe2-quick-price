"""Draw priced slot badges and the Whole Stash panel on Adam's currency screenshot."""
from PIL import Image, ImageDraw, ImageFont
import json
import subprocess
import urllib.request

scan = subprocess.check_output(
    ["npx", "tsx", "-e", """
import { readFileSync } from "node:fs";
import jpeg from "jpeg-js";
import { layoutById } from "./src/stash/layouts.ts";
import { scanLayout } from "./src/stash/scan.ts";
const raw = jpeg.decode(readFileSync("fixtures/stash/currency.jpg"), { formatAsRGBA: false });
const image = { width: raw.width, height: raw.height, data: raw.data };
console.log(JSON.stringify(scanLayout(image, layoutById("currency")!)));
"""],
    text=True,
)
slots = json.loads(scan.strip().splitlines()[-1])

req = urllib.request.Request(
    "https://poe.ninja/poe2/api/economy/exchange/current/overview?league=Conquerors%20of%20Wraeclast&type=Currency",
    headers={"User-Agent": "QuickPrice/0.1 (contact: github.com/adzj64)", "X-Requested-With": "XMLHttpRequest"},
)
payload = json.load(urllib.request.urlopen(req, timeout=30))
names = {item["id"]: item["name"] for item in payload.get("items", [])}
prices = {}
exalted_per_div = payload.get("core", {}).get("rates", {}).get("exalted") or 1
for line in payload.get("lines", []):
    name = names.get(line.get("id"))
    if name and line.get("primaryValue") is not None:
        prices[name] = float(line["primaryValue"])

def trim(value):
    if abs(value) >= 100:
        return str(round(value))
    if abs(value) >= 10:
        return str(round(value * 10) / 10)
    return str(round(value * 100) / 100)

def badge(divine):
    if divine >= 0.01:
        return f"{trim(divine)} div"
    return f"{trim(divine * exalted_per_div)} ex"

priced = []
for slot in slots:
    unit = prices.get(slot["name"])
    if not slot["name"] or unit is None:
        continue
    divine = unit * slot["count"]
    priced.append({**slot, "divine": divine, "label": badge(divine)})

im = Image.open("fixtures/stash/currency.jpg").convert("RGBA")
overlay = Image.new("RGBA", im.size, (0, 0, 0, 0))
draw = ImageDraw.Draw(overlay)
try:
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 13)
    title = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 15)
    body = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 13)
except OSError:
    font = title = body = ImageFont.load_default()

for slot in priced:
    label = slot["label"]
    box = draw.textbbox((0, 0), label, font=font)
    tw, th = box[2] - box[0], box[3] - box[1]
    cx = slot["x"] + slot["w"] / 2
    top = slot["y"] + slot["h"] - 18
    draw.rounded_rectangle((cx - tw / 2 - 5, top - 1, cx + tw / 2 + 5, top + th + 3), radius=7, fill=(12, 10, 8, 230))
    draw.text((cx - tw / 2, top), label, fill=(243, 230, 196, 255), font=font)

# Whole Stash panel beside the currency panel.
panel_x = 1288
panel = Image.new("RGBA", (320, 520), (20, 17, 13, 245))
pd = ImageDraw.Draw(panel)
pd.rounded_rectangle((0, 0, 319, 519), radius=10, outline=(198, 161, 90, 255), width=2)
pd.text((14, 12), "WHOLE STASH", fill=(244, 234, 212, 255), font=title)
tabs = [
    ("Currency", True),
    ("Fragments", False),
    ("Runes", False),
    ("Kalguuran", False),
    ("Ancient", False),
    ("Idols", False),
    ("Soul Cores", False),
    ("Ritual", False),
    ("Abyss", False),
    ("Expedition", False),
    ("Delirium", False),
    ("Breach", False),
    ("Essence", False),
]
total = sum(slot["divine"] for slot in priced)
y = 40
for label, scanned in tabs:
    pd.text((14, y), label, fill=(244, 234, 212, 255), font=body)
    value = badge(total) if scanned else "?"
    pd.text((230, y), value, fill=(231, 197, 106, 255), font=body)
    y += 18
pd.text((14, y + 4), "Total", fill=(244, 234, 212, 255), font=title)
pd.text((200, y + 4), badge(total), fill=(231, 197, 106, 255), font=title)
pd.text((14, y + 24), f"{round(total * exalted_per_div)} ex", fill=(183, 170, 144, 255), font=body)
pd.text((14, y + 48), "YOUR BIGGEST STACKS", fill=(198, 161, 90, 255), font=body)
priced.sort(key=lambda slot: slot["divine"], reverse=True)
yy = y + 68
for slot in priced[:8]:
    line = f"{slot['count']} × {slot['name']} — {slot['label']}"
    pd.text((14, yy), line[:42], fill=(244, 234, 212, 255), font=body)
    yy += 16
if len(priced) > 8:
    pd.text((14, yy), f"and {len(priced) - 8} more", fill=(183, 170, 144, 255), font=body)

canvas = Image.new("RGBA", (im.width + 340, max(im.height, 540)), (8, 8, 8, 255))
canvas.paste(im, (0, 0))
canvas.alpha_composite(overlay, (0, 0))
canvas.paste(panel, (im.width + 12, 80), panel)
out = canvas.convert("RGB")
out.save("/opt/cursor/artifacts/stash_currency_badges_whole_stash.png")
out.save("docs/stash-currency-badges.png")
print("badges", len(priced), "total", badge(total))
