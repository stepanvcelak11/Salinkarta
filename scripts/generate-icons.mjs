/**
 * Vygeneruje PNG ikony PWA z public/icons/icon.svg pomocí Playwright (Chromium).
 * Spuštění: npm run icons   (vyžaduje nainstalovaný balíček playwright)
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const root = process.cwd();
const svg = await readFile(path.join(root, "public/icons/icon.svg"), "utf8");
const targets = [
  { file: "icon-192.png", size: 192, pad: 0 },
  { file: "icon-512.png", size: 512, pad: 0 },
  { file: "maskable-512.png", size: 512, pad: 0.12, bg: "#C8141F" },
  { file: "apple-touch-icon.png", size: 180, pad: 0.06, bg: "#C8141F" },
  { file: "favicon-32.png", size: 32, pad: 0 },
];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const t of targets) {
  const inner = Math.round(t.size * (1 - t.pad * 2));
  await page.setViewportSize({ width: t.size, height: t.size });
  await page.setContent(
    `<html><body style="margin:0;background:${t.bg ?? "transparent"};display:grid;place-items:center;width:${t.size}px;height:${t.size}px">
      <div style="width:${inner}px;height:${inner}px">${svg.replace("<svg ", `<svg width="${inner}" height="${inner}" `)}</div></body></html>`,
  );
  await page.screenshot({ path: path.join(root, "public/icons", t.file), omitBackground: !t.bg });
  console.log("✓", t.file);
}
await browser.close();
