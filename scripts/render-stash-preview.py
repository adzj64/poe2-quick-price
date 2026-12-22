"""Draw stack-count badges on the currency fixture for a visual alignment check."""
from PIL import Image, ImageDraw, ImageFont
import json
import subprocess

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
im = Image.open("fixtures/stash/currency.jpg").convert("RGB")
draw = ImageDraw.Draw(im)
try:
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 16)
except OSError:
    font = ImageFont.load_default()
for slot in slots:
    label = str(slot["count"])
    x = int(slot["x"] + 4)
    y = int(slot["y"] + slot["h"] - 22)
    box = draw.textbbox((x, y), label, font=font)
    draw.rectangle((box[0] - 3, box[1] - 2, box[2] + 3, box[3] + 2), fill=(16, 12, 8))
    draw.text((x, y), label, fill=(232, 214, 170), font=font)
im.save("/opt/cursor/artifacts/stash-currency-badges.jpg", quality=88)
im.save("docs/stash-currency-badges.jpg", quality=88)
print("badges", len(slots))
