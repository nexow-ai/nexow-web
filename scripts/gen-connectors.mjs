#!/usr/bin/env node
// Regenerates src/data/connectors.ts from the Nexow app's connector catalog.
//
//   node scripts/gen-connectors.mjs <path-to-nexow>/app/assets/connections
//
// Reads connections_venues.json (+ logos/) from that folder. Entries already on
// the site keep their curated category, kind and URL; new ones are placed with
// the app-kind → site-kind table below (plus a few hand-placed venues). Status and
// BETA come from the app; a venue's icon and banner are copied into
// public/connectors/ only when the site does not ship one yet.

import fs from 'node:fs';
import path from 'node:path';

const appDir = process.argv[2];
if (!appDir) {
  console.error('usage: node scripts/gen-connectors.mjs <nexow>/app/assets/connections');
  process.exit(1);
}
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const OUT = path.join(root, 'src/data/connectors.ts');
const PUB = path.join(root, 'public/connectors');

const app = JSON.parse(fs.readFileSync(path.join(appDir, 'connections_venues.json'), 'utf8')).venues;
const src = fs.readFileSync(OUT, 'utf8');
const header = src.slice(0, src.indexOf('export const CONNECTORS'));
const current = JSON.parse(src.slice(src.indexOf('= [') + 2, src.indexOf('\n];') + 2));
const onSite = new Map(current.map((c) => [c.id, c]));

/** `${app kind}|${venue_type}` → [site category, site kind]. */
const BY_APP_KIND = {
  'market|broker': ['finance', 'broker'],
  'market|exchange': ['finance', 'exchange'],
  'market|aggregator': ['finance', 'aggregator'],
  'market|dex': ['finance', 'dex'],
  'market|prediction_exchange': ['finance', 'prediction'],
  'market|payments': ['finance', 'payments'],
  'market|data_provider': ['data', 'data'],
  'db|spreadsheet': ['data', 'sheet'],
  'db|analytics': ['data', 'analytics'],
  'ai|llm_provider': ['ai', 'llm'],
  'ai|model_router': ['ai', 'model_router'],
  'ai|generative_media': ['ai', 'generative_media'],
  'wallet|wallet': ['wallets', 'wallet'],
  'service|browser_service': ['services', 'browser'],
  'service|scraping_service': ['services', 'scraping'],
  'service|search_service': ['services', 'search'],
  'service|weather_service': ['services', 'weather'],
  'service|geo_service': ['services', 'geo'],
  'service|open_data': ['services', 'open_data'],
  'service|knowledge_service': ['services', 'knowledge'],
  'service|news_service': ['services', 'news'],
  'service|observability': ['services', 'observability'],
  'service|data_service': ['data', 'analytics'],
  // API connectors (app #461): one site kind per app provider type.
  'ai|ai_service': ['ai', 'ai_services'],
  'service|accounting_service': ['services', 'accounting'],
  'service|ai_service': ['ai', 'ai_services'],
  'service|cloud_service': ['services', 'cloud'],
  'service|commerce_service': ['services', 'commerce'],
  'service|communication_service': ['services', 'communication'],
  'service|company_data': ['services', 'company'],
  'service|content_service': ['services', 'content'],
  'service|crm_service': ['services', 'crm'],
  'service|culture_data': ['services', 'culture'],
  'service|developer_tools': ['services', 'developer'],
  'service|entertainment': ['services', 'entertainment'],
  'service|finance_data': ['data', 'data'],
  'service|health_data': ['services', 'health'],
  'service|hr_service': ['services', 'hr'],
  'service|jobs_service': ['services', 'jobs'],
  'service|language_service': ['services', 'language'],
  'service|marketing_service': ['services', 'marketing'],
  'service|project_management': ['services', 'projects'],
  'service|science_data': ['services', 'science'],
  'service|sports_data': ['services', 'sports'],
  'service|travel_data': ['services', 'travel'],
  'social|social_network': ['socials', 'social'],
  'social|community': ['socials', 'community'],
  'social|messaging': ['socials', 'messaging'],
  'social|video_platform': ['socials', 'video'],
  'social|music_platform': ['socials', 'music'],
  'social|fitness_platform': ['socials', 'fitness'],
};
const DB_KIND = { sql: 'sql', nosql: 'nosql', vector: 'vector' };

/** New venues whose app kind is too generic for the site's filters. */
const PLACED = {
  custom_api: ['services', 'custom_api'],
  shopify: ['services', 'commerce'],
  woocommerce: ['services', 'commerce'],
  ebay: ['services', 'commerce'],
  etsy: ['services', 'commerce'],
  duffel: ['services', 'travel'],
  flightaware: ['services', 'travel'],
  football_data: ['services', 'sports'],
  home_assistant: ['services', 'smart_home'],
  google_calendar: ['services', 'productivity'],
  google_docs: ['services', 'productivity'],
  google_slides: ['services', 'productivity'],
  google_tasks: ['services', 'productivity'],
  google_contacts: ['services', 'productivity'],
  github: ['services', 'productivity'],
  airtable: ['services', 'productivity'],
  hubspot: ['services', 'productivity'],
  microsoft365: ['services', 'productivity'],
  coingecko: ['data', 'data'],
  defillama: ['data', 'data'],
};

function place(v) {
  if (PLACED[v.id]) return PLACED[v.id];
  const kind = v.kind ?? 'market';
  if (kind === 'db' && v.venue_type === 'database') return ['data', DB_KIND[v.dbType] ?? 'warehouse'];
  const hit = BY_APP_KIND[`${kind}|${v.venue_type}`];
  if (!hit) throw new Error(`no site category for ${v.id} (${kind}|${v.venue_type}); add it to PLACED`);
  return hit;
}

/** Copy an app logo into public/connectors[/sub] unless the site already has one. */
function siteAsset(id, appRel, sub) {
  const dir = sub ? path.join(PUB, sub) : PUB;
  const existing = fs.readdirSync(dir).find((f) => f.replace(/\.[^.]+$/, '') === id);
  const web = (f) => `/connectors/${sub ? `${sub}/` : ''}${f}`;
  if (existing) return web(existing);
  if (!appRel) return '';
  const from = path.join(appDir, 'logos', appRel);
  if (!fs.existsSync(from)) return '';
  const file = `${id}${path.extname(from)}`;
  fs.copyFileSync(from, path.join(dir, file));
  return web(file);
}

// Venues the app lists without a website link: the homepage the card links to.
const HOMEPAGE = {
  custom_api: 'https://nexow.ai/',
  gmail: 'https://mail.google.com/',
  google_analytics: 'https://analytics.google.com/',
  google_calendar: 'https://calendar.google.com/',
  google_contacts: 'https://contacts.google.com/',
  google_docs: 'https://docs.google.com/',
  google_search_console: 'https://search.google.com/search-console',
  google_slides: 'https://slides.google.com/',
  google_tasks: 'https://tasks.google.com/',
  whatsapp: 'https://business.whatsapp.com/',
  youtube_studio: 'https://studio.youtube.com/',
};

const out = app.map((v) => {
  const prev = onSite.get(v.id);
  const [category, kind] = prev ? [prev.category, prev.kind] : place(v);
  const live = v.status === 'available';
  return {
    id: v.id,
    name: v.name,
    category,
    kind,
    status: live ? 'live' : 'soon',
    beta: live && v.beta === true,
    trading: v.trading === true,
    assets: v.asset_classes ?? [],
    url: v.links?.website?.url || prev?.url || HOMEPAGE[v.id] || '',
    logo: siteAsset(v.id, v.logo, ''),
    banner: siteAsset(v.id, v.bannerLogo, 'banners'),
    logoFit: v.logoFit ?? prev?.logoFit ?? 'contain',
    notes: (v.notes ?? prev?.notes ?? '').trim(),
  };
});

// Live first (the render order), then by name.
out.sort((a, b) => (a.status === b.status ? a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) : a.status === 'live' ? -1 : 1));

const missingLogo = out.filter((c) => !c.logo).map((c) => c.id);
if (missingLogo.length) throw new Error(`no logo for: ${missingLogo.join(', ')}`);

fs.writeFileSync(
  OUT,
  `${header}export const CONNECTORS: Connector[] = ${JSON.stringify(out, null, 2)};\n\nexport const CONNECTOR_COUNT = CONNECTORS.length;\nexport const CONNECTOR_LIVE_COUNT = CONNECTORS.filter((c) => c.status === 'live').length;\n`,
);
console.log(`${out.length} connectors, ${out.filter((c) => c.status === 'live').length} live, ${out.filter((c) => c.beta).length} beta`);
