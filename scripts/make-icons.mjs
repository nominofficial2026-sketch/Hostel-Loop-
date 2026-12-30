// Makes the PNG app icons that Android, the Play Store and iPhones need from public/icon.svg.
// Phones require a solid background behind a home-screen icon, so these get the page's off-white.
// Run after changing the logo: node scripts/make-icons.mjs
import { readFile } from "node:fs/promises";
import sharp from "sharp";

const logo = (await readFile("public/icon.svg", "utf8")).replace(/<style>.*?<\/style>/s, "");

/** share: how much of the square the logo fills */
async function icon(file, size, share) {
  const inner = Math.round(size * share);
  const drawing = await sharp(Buffer.from(logo), { density: 600 }).resize(inner, inner).png().toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: "#faf9f6" } })
    .composite([{ input: drawing, gravity: "centre" }])
    .png()
    .toFile(`public/${file}`);
}

await icon("icon-192.png", 192, 0.66);
await icon("icon-512.png", 512, 0.66);
await icon("icon-maskable-512.png", 512, 0.52); // Android may crop this one to a circle
