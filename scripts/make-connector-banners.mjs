#!/usr/bin/env node
// Draws the 1024x256 modal header for connectors that have no banner yet, in
// the same layout as the existing ones: brand-colour field, two soft circles,
// the logo on a tile and the venue name. Writes public/connectors/banners/<id>.webp
// and never overwrites a banner that already exists (pass --force to redo these).
//
//   node scripts/make-connector-banners.mjs [--force] [id ...]
//
// Then run scripts/gen-connectors.mjs so the catalog points at the new files.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const pub = path.join(root, 'public');
const outDir = path.join(pub, 'connectors', 'banners');

// Brand colour per venue: one hex, or two for a diagonal gradient.
const BRAND = {
  acled: ['#1f2d4a'],
  airtable: ['#2d7ff9'],
  bluesky: ['#1185fe'],
  coingecko: ['#4f9a2a'],
  ctrader: ['#d7262b'],
  custom_api: ['#0f172a', '#134e4a'],
  defillama: ['#2172e5'],
  devto: ['#0a0a0a'],
  duffel: ['#1f1d2b'],
  dxtrade: ['#0b1f3a'],
  ebay: ['#0064d2'],
  etsy: ['#f1641e'],
  facebook: ['#1877f2'],
  flightaware: ['#002f5d'],
  football_data: ['#1b5e20'],
  gdelt: ['#2f3a45'],
  github: ['#24292f'],
  google_analytics: ['#e37400'],
  google_contacts: ['#1a73e8'],
  google_docs: ['#4285f4'],
  google_search_console: ['#3367d6'],
  google_sheets: ['#0f9d58'],
  google_slides: ['#f4b400'],
  google_tasks: ['#1967d2'],
  hackernews: ['#ff6600'],
  home_assistant: ['#18bcf2'],
  hubspot: ['#ff7a59'],
  instagram: ['#f58529', '#c13584'],
  lemmy: ['#14854f'],
  mastodon: ['#6364ff'],
  match_trader: ['#1c2b4a'],
  metaapi: ['#2a65f5'],
  microsoft365: ['#d83b01'],
  overpass: ['#4a7c3a'],
  reddit: ['#ff4500'],
  shopify: ['#5e8e3e'],
  topstepx: ['#111111'],
  tradelocker: ['#111827'],
  wikidata: ['#006699'],
  woocommerce: ['#7f54b3'],
  youtube_studio: ['#ff0000'],
};

const W = 1024;
const H = 256;
const TILE = 136;
const TILE_X = 103;
const TILE_Y = (H - TILE) / 2;

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function backdrop(name, colours) {
  const light = luminance(colours[0]) > 0.45;
  const ink = light ? '#111111' : '#ffffff';
  const fill =
    colours.length > 1
      ? `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${colours[0]}"/><stop offset="1" stop-color="${colours[1]}"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#g)"/>`
      : `<rect width="${W}" height="${H}" fill="${colours[0]}"/>`;
  const size = name.length > 22 ? 44 : name.length > 16 ? 52 : 60;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  ${fill}
  <circle cx="240" cy="128" r="222" fill="${ink}" fill-opacity="0.07"/>
  <circle cx="838" cy="300" r="185" fill="${ink}" fill-opacity="0.07"/>
  <rect x="${TILE_X}" y="${TILE_Y}" width="${TILE}" height="${TILE}" rx="26" fill="#ffffff"/>
  <text x="275" y="${H / 2}" dominant-baseline="central" font-family="Inter, 'Segoe UI', Arial, sans-serif" font-weight="700" font-size="${size}" fill="${ink}">${esc(name)}</text>
</svg>`);
}

async function logoTile(logoPath, fit) {
  // Cover logos are full-bleed artwork: fill the tile and round it off.
  // Contain logos are marks: inset them on the white tile.
  if (fit === 'cover') {
    const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${TILE}" height="${TILE}"><rect width="${TILE}" height="${TILE}" rx="26" fill="#fff"/></svg>`);
    return sharp(logoPath, { density: 400 })
      .resize(TILE, TILE, { fit: 'cover' })
      .composite([{ input: mask, blend: 'dest-in' }])
      .png()
      .toBuffer()
      .then((input) => ({ input, left: TILE_X, top: TILE_Y }));
  }
  const inner = 96;
  const input = await sharp(logoPath, { density: 400 })
    .resize(inner, inner, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  return { input, left: TILE_X + (TILE - inner) / 2, top: TILE_Y + (TILE - inner) / 2 };
}

const src = fs.readFileSync(path.join(root, 'src/data/connectors.ts'), 'utf8');
const catalog = JSON.parse(src.slice(src.indexOf('= [') + 2, src.indexOf('\n];') + 2));
const args = process.argv.slice(2);
const force = args.includes('--force');
const only = new Set(args.filter((a) => !a.startsWith('--')));

let made = 0;
for (const c of catalog) {
  if (only.size ? !only.has(c.id) : c.banner) continue;
  const colours = BRAND[c.id];
  if (!colours) {
    console.warn(`skip ${c.id}: no brand colour in BRAND`);
    continue;
  }
  const file = path.join(outDir, `${c.id}.webp`);
  if (fs.existsSync(file) && !force) continue;
  const tile = await logoTile(path.join(pub, c.logo), c.logoFit);
  await sharp(backdrop(c.name, colours)).composite([tile]).webp({ quality: 82 }).toFile(file);
  made += 1;
}
console.log(`${made} banners written to public/connectors/banners`);
