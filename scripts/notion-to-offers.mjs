// Turns an export of the Notion "🏢 CRM Sponsors & Affiliates" database into src/data/offers.json
// (the "Oferta del momento" banner on the Descuentos section).
//
// Usage: node scripts/notion-to-offers.mjs <rows.json>
//
// Input = JSON from the Notion MCP SQL query (object with "results" or a bare array) with columns:
//   url, Company, "Link oferta", "Affiliate link", "Discount code", "Show on website",
//   "Oferta especial", "Código oferta", "date:Oferta hasta:start", "Oferta arriba" (ticked = shown first)
//
// Only rows with "Oferta especial" filled, "Oferta hasta" set and not yet past (Madrid time) are kept.
// Logo, category and link come from src/data/discounts.json when the brand is there.
// The page also hides expired offers in the browser, so a stale build never shows an old offer.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(root, 'src/data/offers.json');
const discounts = JSON.parse(fs.readFileSync(path.join(root, 'src/data/discounts.json'), 'utf8'));

const file = process.argv[2];
if (!file) {
  console.error('Usage: node scripts/notion-to-offers.mjs <rows.json>');
  process.exit(1);
}
const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
const rows = Array.isArray(raw) ? raw : raw.results ?? [];

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());

function findDiscount(company) {
  const c = norm(company);
  return discounts.find((d) => norm(d.id) === c || norm(d.name) === c || c.startsWith(norm(d.id)) || norm(d.name).startsWith(c));
}

const offers = [];
const skipped = [];
for (const r of rows) {
  const title = (r['Oferta especial'] ?? '').trim();
  const until = (r['date:Oferta hasta:start'] ?? '').slice(0, 10);
  if (!title) continue;
  if (!until) { skipped.push({ company: r.Company, reason: 'sin fecha "Oferta hasta"' }); continue; }
  if (until < today) { skipped.push({ company: r.Company, reason: 'caducada' }); continue; }
  const d = findDiscount(r.Company);
  const url = r['Link oferta'] || r['Affiliate link'] || d?.url;
  if (!url) { skipped.push({ company: r.Company, reason: 'sin link' }); continue; }
  offers.push({
    id: d?.id ?? norm(r.Company),
    name: d?.name ?? r.Company,
    title,
    code: (r['Código oferta'] ?? '').trim() || r['Discount code'] || d?.code || null,
    url,
    until,
    logo: d?.logo ?? null,
    pinned: r['Oferta arriba'] === '__YES__',
    notion: r.url,
  });
}
offers.sort((a, b) => (b.pinned - a.pinned) || a.until.localeCompare(b.until) || a.name.localeCompare(b.name));

const before = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '[]';
const after = JSON.stringify(offers, null, 2) + '\n';
fs.writeFileSync(OUT, after);
// "added" = offers that are new or changed (title, code, date or link) vs. the previous file.
// Offers that only expired are not counted: the page already hides them by itself, so they
// don't justify a new deploy.
const key = (o) => [o.id, o.title, o.code, o.until, o.url].join('|');
const prevKeys = new Set(JSON.parse(before).map(key));
const added = offers.filter((o) => !prevKeys.has(key(o))).map((o) => `${o.name} → ${o.until}`);
console.log(JSON.stringify({ today, total: offers.length, changed: before !== after, added, offers: offers.map((o) => `${o.name} → ${o.until}`), skipped }, null, 2));
