import { createRequire } from "node:module";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// The avatar source carries its AGPL attribution; the other artwork below is
// independently generated to replace legacy Notra raster assets and badges.
const require = createRequire(process.env.KOLARIA_SHARP_RESOLVE_FROM || import.meta.url);
const sharp = require("sharp");
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const mark = await readFile(join(root, "apps/web/public/logo.svg"));
if (!mark.includes("bible-strong-avatar-lab")) {
  throw new Error("Expected the licensed Kolaria avatar source");
}
const media = join(root, "apps/web/public/marketing");
const badges = join(root, "apps/dashboard/public/badges");
await mkdir(media, { recursive: true });
await mkdir(badges, { recursive: true });

const raster = async (size) => sharp(mark).resize(size, size, { fit: "contain" }).png().toBuffer();
const icons = new Map();
for (const size of [32, 48, 96, 180, 192, 512]) {
  icons.set(size, await raster(size));
}
function ico(bytes, size) {
  const header = Buffer.alloc(22);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);
  header[6] = size;
  header[7] = size;
  header.writeUInt16LE(1, 10);
  header.writeUInt16LE(32, 12);
  header.writeUInt32LE(bytes.length, 14);
  header.writeUInt32LE(22, 18);
  return Buffer.concat([header, bytes]);
}
for (const app of ["web", "dashboard"]) {
  const base = join(root, "apps", app);
  for (const [file, size] of [["public/web-app-manifest-192x192.png", 192], ["public/web-app-manifest-512x512.png", 512], ["src/app/apple-icon.png", 180], ["src/app/icon1.png", app === "web" ? 96 : 32]]) {
    await writeFile(join(base, file), icons.get(size));
  }
  await writeFile(join(base, "src/app/favicon.ico"), ico(icons.get(48), 48));
  await writeFile(join(base, "src/app/icon0.svg"), mark);
}
await writeFile(join(media, "kolaria-mark.svg"), mark);
await writeFile(join(media, "kolaria-mark.png"), icons.get(192));
const avatar = `data:image/png;base64,${icons.get(192).toString("base64")}`;
for (const [suffix, ink] of [["", "#142c32"], ["-dark", "#ffffff"]]) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="440" height="120" viewBox="0 0 440 120" role="img" aria-label="Kolaria"><image href="${avatar}" xlink:href="${avatar}" x="8" y="8" width="104" height="104"/><text x="128" y="81" font-family="sans-serif" font-size="64" font-weight="700" fill="${ink}">Kolaria</text></svg>`;
  await writeFile(join(media, `kolaria-wordmark${suffix}.svg`), svg);
  await sharp(Buffer.from(svg)).png().toFile(join(media, `kolaria-wordmark${suffix}.png`));
}
for (const [suffix, bg, ink, border] of [["light", "#ffffff", "#142c32", "#b5ced3"], ["dark", "#142c32", "#ffffff", "#3d626b"]]) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="42" viewBox="0 0 180 42" role="img" aria-label="Open in Kolaria"><rect x="0.5" y="0.5" width="179" height="41" rx="8" fill="${bg}" stroke="${border}"/><circle cx="21" cy="21" r="6" fill="#009eb0"/><text x="36" y="26" font-family="sans-serif" font-size="14" font-weight="600" fill="${ink}">Open in Kolaria</text></svg>`;
  await writeFile(join(badges, `open-in-kolaria-${suffix}.svg`), svg);
}
