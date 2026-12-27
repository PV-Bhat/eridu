// Compare final encoded pixels, including the alpha plane, without relighting.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const viewer = new URL("../../viewer/", import.meta.url);
const sharp = createRequire(new URL("package.json", viewer))("sharp");
const root = fileURLToPath(new URL("public/textures/", viewer));
const out = join(root, "roman-baked");
const { materials } = JSON.parse(readFileSync(join(out, "manifest.json")));
const rows = [
  ["travertine_ashlar", "Travertine ashlar", "Lime joints"],
  ["harbor_quay_ashlar", "Harbor quay", "Salt and moss"],
  ["coastal_rock", "Coastal rock", "Fractured strata"],
  ["roman_brick", "Roman brick", "Opus latericium"],
  ["roman_flagstone", "Flagstone", "Worn basalt setts"],
  ["stucco_plaster", "Lime plaster", "Trowel marks"],
];
const side = 288, gap = 14, left = 250, top = 174;
const width = left + 4 * (side + gap) + 18, height = top + rows.length * (side + gap) + 56;
const ink = "#f4ead7", accent = "#ebac7a", muted = "#b9c4c6";
const items = [];
let svg = '<svg width="' + width + '" height="' + height + '" xmlns="http://www.w3.org/2000/svg">';
function label(x, y, value, size, color = ink, bold = false) {
  svg += '<text x="' + x + '" y="' + y + '" fill="' + color + '" font-family="Arial, sans-serif" font-size="' +
    size + '" font-weight="' + (bold ? "bold" : "normal") + '">' + value + '</text>';
}
label(32, 40, "OPEN ERiDU     /     MATERIAL STUDIES                                      01 — 06", 17, accent, true);
label(30, 95, "Roman masonry and coastal stone", 46, ink, true);
label(width - 354, 90, "1024 px master   /   512 px hero", 20, muted);
["Old albedo", "Matsynth albedo", "Matsynth normal", "Matsynth roughness"].forEach((v, i) =>
  label(left + i * (side + gap), 151, v, 23, i ? ink : muted, true));
for (const [i, [id, title, caption]] of rows.entries()) {
  const y = top + i * (side + gap);
  const { tileMeters, hero } = materials[id];
  label(32, y + 85, "0" + (i + 1), 18, accent, true);
  label(32, y + 125, title, 24, ink, true);
  label(32, y + 161, caption, 19, muted);
  label(32, y + 193, Number(tileMeters.toFixed(2)) + " m tile", 18, muted);
  const normal = join(out, hero.normal_roughness.avif.file);
  const maps = [
    sharp(join(root, "roman", id + "_albedo.webp")),
    sharp(join(out, hero.albedo.avif.file)),
    sharp(normal).removeAlpha(),
    sharp(normal).extractChannel(3),
  ];
  for (const [col, map] of maps.entries()) {
    // Separate data channels before resizing so opacity cannot weight RGB.
    const input = await sharp(await map.png().toBuffer()).resize(side, side).png().toBuffer();
    items.push({ input, left: left + col * (side + gap), top: y });
  }
}
label(32, height - 23, "Original WebP and delivered AVIF   /   OpenGL normals   /   Physical roughness from alpha, black = smooth and white = rough", 19, muted);
items.unshift({ input: Buffer.from(svg + "</svg>"), left: 0, top: 0 });
const result = await sharp({ create: { width, height, channels: 3, background: "#142126" } })
  .composite(items).png().toBuffer();
for (let quality = 92; quality >= 50; quality -= 3) {
  const jpeg = await sharp(result).jpeg({ quality, mozjpeg: true, chromaSubsampling: "4:4:4" }).toBuffer();
  if (jpeg.length >= 450000) continue;
  writeFileSync(process.argv[2], jpeg);
  console.log(process.argv[2], width, height, jpeg.length, "bytes", quality);
  process.exit(0);
}
throw new Error("Cannot meet JPEG size limit");
