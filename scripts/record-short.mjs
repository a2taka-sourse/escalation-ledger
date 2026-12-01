// Automated 9:16 (1080x1920) Shorts gameplay recorder for Escalation Ledger.
// Usage: node scripts/record-short.mjs [--url https://escalation-ledger.onrender.com/?shorts=1#play] [--game sweeper|underwriter|oracle] [--out out/short.mp4]
// Requires `playwright` (and optionally `playwright-recorder-plus` for direct H.264 MP4 output). Not listed in package.json to keep server deploys minimal.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const args = Object.fromEntries(process.argv.slice(2).map((a, i, arr) => a.startsWith("--") ? [a.slice(2), arr[i + 1] && !arr[i + 1].startsWith("--") ? arr[i + 1] : "true"] : null).filter(Boolean));
const url = args.url || "https://escalation-ledger.onrender.com/?shorts=1#play";
const game = args.game || "sweeper";
const outPath = args.out || `out/${game}-short.mp4`;
const sfxOut = outPath.replace(/\.[^.]+$/, "") + "-sfx.json";

let chromium, RecorderPlus = null;
try { ({ chromium } = await import("playwright")); }
catch {
  console.error("Missing `playwright`. Install in your recording environment:\n  npm i -D playwright playwright-recorder-plus && npx playwright install chromium");
  process.exit(1);
}
try { ({ default: RecorderPlus } = await import("playwright-recorder-plus")); } catch {}

mkdirSync(dirname(outPath), { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 540, height: 960 },
  deviceScaleFactor: 2,
  ...(RecorderPlus ? {} : { recordVideo: { dir: dirname(outPath), size: { width: 1080, height: 1920 } } }),
});
const page = await context.newPage();
const rec = RecorderPlus ? new RecorderPlus(page, { path: outPath, preset: "youtube" }) : null;
if (rec) await rec.start();

await page.goto(url, { waitUntil: "networkidle" });
await page.waitForTimeout(800);

if (game === "underwriter") {
  await page.click('[data-g="underwriter"]');
  await page.waitForTimeout(700);
  for (let i = 0; i < 3; i++) {
    await page.click(i === 2 ? "#uw-skip" : "#uw-insure");
    await page.waitForTimeout(1100);
  }
} else if (game === "oracle") {
  await page.click('[data-g="oracle"]');
  await page.waitForTimeout(700);
  await page.click("#or-probe"); await page.waitForTimeout(900);
  await page.click('[data-lever="J2"]'); await page.click("#or-probe"); await page.waitForTimeout(900);
  await page.click('[data-lever="J8"]'); await page.click("#or-probe"); await page.waitForTimeout(900);
  await page.click('[data-ans="J2"]'); await page.waitForTimeout(1000);
} else {
  // Default: 3x3 Sweeper
  for (let i = 0; i < 4; i++) {
    const tile = page.locator("[data-sw]").nth(i);
    await tile.click();
    await page.waitForTimeout(950);
    if (await page.locator("#sig-form").count()) break;
  }
}

if (await page.locator("#sig-form").count()) {
  await page.fill("#sig-handle", "a2taka");
  await page.check("#sig-agree");
  await page.click('#sig-form button[type="submit"]');
  await page.waitForTimeout(1800);
}

const sfxLog = await page.evaluate(() => window.__sfxLog || []);
writeFileSync(sfxOut, JSON.stringify({ url, game, sfxLog }, null, 2));

if (rec) await rec.stop();
await context.close();
await browser.close();
console.log(`Recorded ${game} -> ${outPath} (SFX timestamps: ${sfxOut}, ${sfxLog.length} events)`);
