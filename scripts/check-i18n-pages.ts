/**
 * Checks a locale's home, features and community copy against English.
 * Usage: bun scripts/check-i18n-pages.ts [lang...]   (no args = every locale)
 * Exits 1 when a key is missing/extra, a non-text field differs, a placeholder is lost,
 * or a string is still identical to English (brand names and loanwords are allowed below).
 */
import { content } from '../src/i18n/content';
import { languages, type Lang } from '../src/i18n/config';

// Strings that may stay identical to English: brand names anywhere, loanwords only in Latin-script locales.
const BRAND = new Set(['macOS', 'Windows', 'Linux', 'iOS', 'Android', 'Chrome', 'MCP', 'DAO', 'FAQ', 'NXW', 'Kwami', 'Copilot', 'Nexow', 'x.nexow.ai', '⌘K', 'you@email.com']);
const LOANWORD = new Set([
  'Web', 'Desktop', 'Widgets', 'Bots', 'Marketplace', 'Community', 'Community — Nexow', '{n} votes', 'Board', 'dashboard',
  'Dashboards', 'Agents', 'Roadmap', 'Governance', 'Feed', 'Chat', 'Chats', 'Live', 'Sandbox', 'Canvas', 'Hub', 'Blog', 'Cookies', 'Newsletter',
]);
// Words spelled the same as English in that language.
const SAME: Partial<Record<Lang, string[]>> = {
  es: ['Legal'], pt: ['Legal'], de: ['Pause', 'Whiteboard', 'Themes'], fr: ['Plans', 'Mobile', 'Pause', 'Contact'],
  it: ['Home', 'Mobile', 'Social', 'Privacy'], nl: ['Home', 'Product', 'Help', 'Contact', 'Privacy', 'Whiteboard'],
};
const LATIN = new Set(['es', 'fr', 'it', 'pt', 'de', 'nl', 'ms', 'tr', 'pl']);
// Leaf keys that are data, not copy: they must equal English exactly.
const DATA = /(^|\.)(id|icon|still|isNew|href|at\.\d|t|platforms\.\d|pct|votes|n)$/;
const PLACEHOLDER = /\{[a-zA-Z]+\}|\n/g;

function leaves(o: unknown, p = ''): [string, unknown][] {
  if (o === null || o === undefined) return [];
  if (typeof o !== 'object') return [[p, o]];
  return Object.entries(o as object).flatMap(([k, v]) => leaves(v, p ? `${p}.${k}` : k));
}

const langs = (process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(languages).filter((l) => l !== 'en')) as Lang[];
const BLOCKS = ['nav', 'footer', 'home', 'landing', 'features', 'communityPage'] as const;
let bad = 0;
for (const lang of langs) {
  const problems: string[] = [];
  for (const b of BLOCKS) {
    const en = new Map(leaves(content.en[b]));
    const loc = new Map(leaves((content[lang] as any)[b]));
    for (const [k, v] of en) {
      const key = `${b}.${k}`;
      if (!loc.has(k)) { problems.push(`missing ${key}`); continue; }
      const lv = loc.get(k);
      if (DATA.test(k)) { if (lv !== v) problems.push(`data changed ${key}: ${JSON.stringify(lv)} ≠ ${JSON.stringify(v)}`); continue; }
      if (typeof v !== 'string') continue;
      if (lv === v && /[a-z]{3}/i.test(v) && !BRAND.has(v) && !(LATIN.has(lang) && LOANWORD.has(v)) && !SAME[lang]?.includes(v)) problems.push(`untranslated ${key}: ${JSON.stringify(v)}`);
      const ph = (s: string) => (s.match(PLACEHOLDER) ?? []).sort().join();
      if (typeof lv === 'string' && ph(lv) !== ph(v)) problems.push(`placeholder mismatch ${key}`);
    }
    for (const k of loc.keys()) if (!en.has(k)) problems.push(`extra ${b}.${k}`);
  }
  if (problems.length) { bad++; console.log(`✗ ${lang} (${problems.length})\n  ${problems.join('\n  ')}`); }
  else console.log(`✓ ${lang}`);
}
process.exit(bad ? 1 : 0);
