// Generate the social share image public/og.png (1200×630): the headline on the left and a real
// dashboard in a browser window on the right, on the site's ember → indigo glow.
import sharp from 'sharp';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const pub = fileURLToPath(new URL('../public/', import.meta.url));
/** The same live workspace the home page opens on. */
const SHOT = fileURLToPath(new URL('../src/assets/dashboards/crypto-market.jpeg', import.meta.url));
const W = 1200;
const H = 630;

/**
 * Live connector count, read from the catalog rather than typed into the card —
 * the previous hard-coded "28+" was three months and 60 connectors stale by the
 * time anyone noticed. The catalog is TypeScript, so parse rather than import.
 */
export function liveConnectorCount(
  source = readFileSync(fileURLToPath(new URL('../src/data/connectors.ts', import.meta.url)), 'utf8'),
) {
  return (source.match(/"status":\s*"live"/g) ?? []).length;
}

const LIVE = liveConnectorCount();

/** The browser window on the right; the screenshot sits under its title bar. */
export const WINDOW = { x: 568, y: 150, w: 600, bar: 28, shotH: 294 };
export const LOGO = { x: 64, width: 170 };

const sans = `font-family="'DejaVu Sans','Liberation Sans',Arial,sans-serif"`;
const mono = `font-family="'DejaVu Sans Mono','Liberation Mono',monospace"`;
const { x, y, w, bar, shotH } = WINDOW;

const card = `
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0b0d13"/>
      <stop offset="1" stop-color="#08090d"/>
    </linearGradient>
    <radialGradient id="ember" cx="18%" cy="12%" r="55%">
      <stop offset="0" stop-color="#ff4d14" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#ff4d14" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="indigo" cx="88%" cy="92%" r="60%">
      <stop offset="0" stop-color="#4f46e5" stop-opacity="0.32"/>
      <stop offset="100%" stop-color="#4f46e5" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="hairline" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#ff4d14"/>
      <stop offset="0.5" stop-color="#d946ef"/>
      <stop offset="1" stop-color="#4f46e5"/>
    </linearGradient>
    <pattern id="grid" width="48" height="48" patternUnits="userSpaceOnUse">
      <path d="M48 0H0V48" fill="none" stroke="#ffffff" stroke-opacity="0.04" stroke-width="1"/>
    </pattern>
    <filter id="shadow" x="-20%" y="-20%" width="140%" height="160%">
      <feGaussianBlur stdDeviation="18"/>
    </filter>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  <rect width="${W}" height="${H}" fill="url(#grid)"/>
  <rect width="${W}" height="${H}" fill="url(#ember)"/>
  <rect width="${W}" height="${H}" fill="url(#indigo)"/>
  <rect x="0" y="0" width="${W}" height="4" fill="url(#hairline)"/>

  <text x="64" y="212" ${mono} font-size="15" letter-spacing="3" fill="#ff9466">WEB · DESKTOP · iOS · ANDROID</text>
  <text x="64" y="276" ${sans} font-weight="bold" font-size="46" fill="#ffffff">Describe it.</text>
  <text x="64" y="332" ${sans} font-weight="bold" font-size="46" fill="#ffffff">Nexow builds it.</text>
  <text x="64" y="388" ${sans} font-size="21" fill="#9aa3b5">Live widgets, dashboards and AI agents</text>
  <text x="64" y="418" ${sans} font-size="21" fill="#9aa3b5">from one sentence.</text>
  <text x="64" y="480" ${sans} font-size="19" fill="#d0d5df">${LIVE} live connectors · Free to start</text>
  <text x="64" y="566" ${mono} font-size="18" fill="#6b7280">nexow.ai</text>

  <rect x="${x}" y="${y + 18}" width="${w}" height="${bar + shotH}" rx="14" fill="#000000" opacity="0.6" filter="url(#shadow)"/>
  <rect x="${x}" y="${y}" width="${w}" height="${bar + shotH}" rx="14" fill="#12141b" stroke="#ffffff" stroke-opacity="0.14"/>
  <circle cx="${x + 18}" cy="${y + 14}" r="5" fill="#f43f5e" fill-opacity="0.85"/>
  <circle cx="${x + 34}" cy="${y + 14}" r="5" fill="#f59e0b" fill-opacity="0.85"/>
  <circle cx="${x + 50}" cy="${y + 14}" r="5" fill="#10b981" fill-opacity="0.85"/>
  <text x="${x + 68}" y="${y + 19}" ${mono} font-size="13" fill="#6b7280">x.nexow.ai</text>
</svg>`;

/** Rounds the screenshot's lower corners to match the window. */
const shotMask = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${shotH}">
  <path d="M0 0H${w}V${shotH - 14}Q${w} ${shotH} ${w - 14} ${shotH}H14Q0 ${shotH} 0 ${shotH - 14}Z" fill="#fff"/>
</svg>`;

async function main() {
  const logo = await sharp(path.join(pub, 'logo-white.png')).resize({ width: LOGO.width }).toBuffer();
  const { height: lh = 106 } = await sharp(logo).metadata();

  const shot = await sharp(SHOT)
    .resize({ width: w, height: shotH, fit: 'cover', position: 'top' })
    .composite([{ input: Buffer.from(shotMask), blend: 'dest-in' }])
    .png()
    .toBuffer();

  await sharp(Buffer.from(card))
    .composite([
      { input: logo, top: Math.round(100 - lh / 2), left: LOGO.x },
      { input: shot, top: y + bar, left: x },
    ])
    .png()
    .toFile(path.join(pub, 'og.png'));

  console.log('og.png generated');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
